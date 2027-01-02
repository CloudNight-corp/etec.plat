import ExcelJS from 'exceljs';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { buildContentDisposition, buildDocumentTitle, buildPortalFileName } from '@/lib/file-name';
import {
  computeHoursTransferSplit,
  STAFF_HOURS_AUDIT_ENTITY,
  validateStaffHoursChange,
} from '@/lib/immutable-audit';
import { compareKzRu } from '@/lib/kz-sort';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { notifyStaffUser } from '@/lib/notifications';
import { formatAuditActorLabel, isSecondaryLinkedAccount } from '@/lib/person-identity';
import { prisma } from '@/lib/prisma';

const HOURS_PER_PAIR = 2;

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const canViewAll = ['DISPATCHER', 'ADMIN', 'DIRECTOR', 'DEPT_HEAD'].includes(user.role);
  const canEdit = ['DISPATCHER', 'ADMIN'].includes(user.role);
  if (!canViewAll && !['TEACHER', 'CURATOR'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const exportFmt = searchParams.get('export');
  const academicYear = searchParams.get('academicYear') || '2026-2027';

  const [teachersRaw, streamsRaw, rateSetting, historyRaw] = await Promise.all([
    prisma.user.findMany({
      where: {
        role: { in: ['TEACHER', 'CURATOR', 'DEPT_HEAD', 'DISPATCHER', 'DIRECTOR', 'REGISTRAR'] },
        isActive: true,
        ...(canViewAll ? {} : { id: user.id }),
      },
      select: {
        id: true,
        fullName: true,
        login: true,
        role: true,
        widgetConfigJson: true,
      },
      orderBy: { fullName: 'asc' },
    }),
    prisma.stream.findMany({
      where: {
        isArchived: false,
        academicYear,
        ...(canViewAll ? {} : { teacherId: user.id }),
      },
      include: {
        subject: { select: { id: true, code: true, nameRu: true, hoursTotal: true } },
        group: { select: { id: true, name: true, course: true } },
        schedules: { select: { id: true, dayOfWeek: true, pairNumber: true } },
        _count: { select: { grades: true } },
      },
      orderBy: [{ semester: 'asc' }, { group: { name: 'asc' } }],
    }),
    prisma.systemSetting.findUnique({ where: { key: 'hours_per_rate' } }),
    prisma.auditLog.findMany({
      where: {
        entityType: STAFF_HOURS_AUDIT_ENTITY,
        ...(canViewAll ? {} : { entityId: user.id }),
      },
      include: { actor: { select: { fullName: true, role: true, widgetConfigJson: true } } },
      orderBy: { createdAt: 'desc' },
      take: 250,
    }),
  ]);

  const hoursPerRate = Math.max(1, Number(rateSetting?.value || 720));
  const uniqueTeachers = teachersRaw
    .filter((t) => !isSecondaryLinkedAccount(t.widgetConfigJson))
    .sort((a, b) => compareKzRu(a.fullName, b.fullName));

  // Export immutable electronic history to Excel (using Block Б-56!)
  if (exportFmt === 'history') {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'etecSpace';
    const fileName = buildPortalFileName({
      kind: 'AUDIT_HISTORY',
      customTypeLabel: 'История изменений часов сотрудников',
      date: new Date(),
      ext: 'xlsx',
    });
    wb.title = buildDocumentTitle(fileName);
    const ws = wb.addWorksheet('История изменений');
    ws.addRow(['Дата и время', 'Кто изменил', 'Преподаватель', 'Группа', 'Предмет', 'Семестр', 'Было (ч)', 'Стало (ч)', 'Причина', 'Документ']);
    ws.getRow(1).font = { bold: true };

    for (const h of historyRaw) {
      const nv = (h.newValueJson || {}) as Record<string, unknown>;
      const ov = (h.oldValueJson || {}) as Record<string, unknown>;
      ws.addRow([
        h.createdAt.toLocaleString('ru-RU'),
        formatAuditActorLabel(h.actor),
        String(nv.teacherName || ''),
        String(nv.groupName || ''),
        String(nv.subjectName || ''),
        nv.semester ? `${nv.semester} полугодие` : '',
        ov.hours ?? '',
        nv.hours ?? '',
        h.reason || String(nv.reason || ''),
        h.documentRef || '',
      ]);
    }
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': buildContentDisposition(fileName, 'attachment'),
      },
    });
  }

  const streamsByTeacher = new Map<string, typeof streamsRaw>();
  for (const s of streamsRaw) {
    if (!streamsByTeacher.has(s.teacherId)) streamsByTeacher.set(s.teacherId, []);
    streamsByTeacher.get(s.teacherId)!.push(s);
  }

  const teachers = uniqueTeachers.map((t) => {
    const tStreams = streamsByTeacher.get(t.id) || [];
    let sem1Plan = 0;
    let sem2Plan = 0;
    let scheduledTotal = 0;
    let conductedTotal = 0;
    let practiceHours = 0;

    const items = tStreams.map((s) => {
      const plan = s.customHoursTotal ?? s.subject.hoursTotal ?? 0;
      const weeklyPairs = s.schedules.length;
      const scheduled = Math.min(plan, weeklyPairs * HOURS_PER_PAIR * 15);
      // Conducted estimate from grade entries / scheduled pairs (capped at plan)
      const conducted = s._count.grades > 0 ? Math.min(plan, Math.max(HOURS_PER_PAIR, Math.round(scheduled * 0.5))) : 0;
      const remaining = Math.max(0, plan - conducted);

      if (s.isPractice) {
        practiceHours += plan;
      } else {
        if (s.semester === 2) sem2Plan += plan;
        else sem1Plan += plan;
        scheduledTotal += scheduled;
        conductedTotal += conducted;
      }

      return {
        streamId: s.id,
        groupId: s.group.id,
        groupName: s.group.name,
        course: s.group.course,
        subjectName: cleanSubjectDisplayName(s.customTitleRu || s.subject.nameRu),
        subgroup: s.subgroup,
        semester: s.semester,
        isPractice: s.isPractice,
        planHours: plan,
        scheduledHours: scheduled,
        conductedHours: conducted,
        remainingHours: remaining,
      };
    });

    const totalPlan = sem1Plan + sem2Plan;
    const rate = Math.round((totalPlan / hoursPerRate) * 100) / 100;

    return {
      teacherId: t.id,
      fullName: t.fullName,
      login: t.login,
      role: t.role,
      sem1PlanHours: sem1Plan,
      sem2PlanHours: sem2Plan,
      practiceHours,
      scheduledHours: scheduledTotal,
      conductedHours: conductedTotal,
      remainingHours: Math.max(0, totalPlan - conductedTotal),
      rate,
      streams: items,
    };
  });

  return NextResponse.json({
    academicYear,
    hoursPerRate,
    canEdit,
    canViewAll,
    teachers,
    history: historyRaw.map((h) => ({
      id: h.id,
      createdAt: h.createdAt.toISOString(),
      actorName: formatAuditActorLabel(h.actor),
      action: h.action,
      reason: h.reason || '',
      documentRef: h.documentRef || '',
      oldValue: h.oldValueJson,
      newValue: h.newValueJson,
    })),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'ADMIN'].includes(user.role)) {
    return NextResponse.json(
      { error: 'Изменять часы сотрудников может только диспетчер или администратор.' },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.action !== 'string') {
    return NextResponse.json({ error: 'Не указано действие (action).' }, { status: 400 });
  }

  const actorLabel = formatAuditActorLabel(user);
  const reason = String(body.reason || '').trim();
  const documentRef = String(body.documentRef || '').trim() || null;

  if (body.action === 'EDIT_HOURS') {
    const streamId = String(body.streamId || '');
    const newHours = Number(body.newHours);
    const conductedHours = Math.max(0, Number(body.conductedHours || 0));

    const stream = await prisma.stream.findUnique({
      where: { id: streamId },
      include: {
        teacher: { select: { id: true, fullName: true } },
        subject: { select: { nameRu: true, hoursTotal: true } },
        group: { select: { name: true } },
      },
    });
    if (!stream) {
      return NextResponse.json({ error: 'Учебный поток не найден.' }, { status: 404 });
    }

    const oldHours = stream.customHoursTotal ?? stream.subject.hoursTotal ?? 0;
    const validation = validateStaffHoursChange({
      currentPlanHours: oldHours,
      conductedHours,
      newPlanHours: newHours,
      teacherTotalAfterHours: newHours,
      reason,
      isSelfChangeByDispatcher: user.role === 'DISPATCHER' && stream.teacherId === user.id,
      isAdmin: user.role === 'ADMIN',
    });

    if (!validation.allowed) {
      return NextResponse.json({ error: validation.errors[0], errors: validation.errors }, { status: 400 });
    }
    if (validation.requiresAdminApproval) {
      return NextResponse.json(
        { error: 'Диспетчер не может самостоятельно менять собственные часы — требуется подтверждение администратора.' },
        { status: 403 }
      );
    }

    const subjName = cleanSubjectDisplayName(stream.customTitleRu || stream.subject.nameRu);

    // Atomic transaction: if audit log fails, hours are NOT updated!
    await prisma.$transaction([
      prisma.stream.update({
        where: { id: stream.id },
        data: { customHoursTotal: newHours },
      }),
      prisma.auditLog.create({
        data: {
          actorId: user.id,
          entityType: STAFF_HOURS_AUDIT_ENTITY,
          entityId: stream.teacherId,
          action: `Изменение часов (${actorLabel}): ${stream.teacher.fullName}, ${stream.group.name}, «${subjName}»: было ${oldHours} ч, стало ${newHours} ч`,
          reason,
          documentRef,
          oldValueJson: { streamId: stream.id, hours: oldHours },
          newValueJson: {
            actionType: 'EDIT_HOURS',
            streamId: stream.id,
            teacherId: stream.teacherId,
            teacherName: stream.teacher.fullName,
            groupName: stream.group.name,
            subjectName: subjName,
            semester: stream.semester,
            hours: newHours,
            reason,
          },
        },
      }),
    ]);

    await notifyStaffUser({
      userId: stream.teacherId,
      title: `Изменены учебные часы (${stream.group.name})`,
      body: `${subjName}: было ${oldHours} ч, стало ${newHours} ч. Причина: ${reason}.`,
      link: '/staff-hours',
      type: 'HOURS_CHANGE',
    });

    return NextResponse.json({ ok: true, oldHours, newHours, warnings: validation.warnings });
  }

  if (body.action === 'TRANSFER_HOURS') {
    const streamId = String(body.streamId || '');
    const targetTeacherId = String(body.targetTeacherId || '');
    const transferHours = Number(body.transferHours);
    const conductedHours = Math.max(0, Number(body.conductedHours || 0));

    if (reason.length < 3) {
      return NextResponse.json({ error: 'Укажите причину передачи часов (обязательно).' }, { status: 400 });
    }

    const [stream, targetTeacher] = await Promise.all([
      prisma.stream.findUnique({
        where: { id: streamId },
        include: {
          teacher: { select: { id: true, fullName: true } },
          subject: true,
          group: true,
        },
      }),
      prisma.user.findUnique({ where: { id: targetTeacherId }, select: { id: true, fullName: true } }),
    ]);

    if (!stream || !targetTeacher) {
      return NextResponse.json({ error: 'Поток или целевой преподаватель не найден.' }, { status: 404 });
    }

    const oldHours = stream.customHoursTotal ?? stream.subject.hoursTotal ?? 0;
    const split = computeHoursTransferSplit({
      sourcePlanHours: oldHours,
      sourceConductedHours: conductedHours,
      transferHours,
    });
    if (!split.ok) {
      return NextResponse.json({ error: split.error }, { status: 400 });
    }

    const subjName = cleanSubjectDisplayName(stream.customTitleRu || stream.subject.nameRu);

    await prisma.$transaction([
      // Conducted hours + existing grades stay on the original stream!
      prisma.stream.update({
        where: { id: stream.id },
        data: { customHoursTotal: split.sourceNewPlanHours },
      }),
      // New stream for the receiving teacher with ONLY remaining transferred hours
      prisma.stream.create({
        data: {
          code: `${stream.code}-TR-${Date.now().toString(36).slice(-4)}`,
          subjectId: stream.subjectId,
          groupId: stream.groupId,
          teacherId: targetTeacher.id,
          academicYear: stream.academicYear,
          semester: stream.semester,
          subgroup: stream.subgroup,
          isPractice: stream.isPractice,
          customTitleRu: stream.customTitleRu,
          customTitleKk: stream.customTitleKk,
          customHoursTotal: split.transferredHours,
        },
      }),
      prisma.auditLog.create({
        data: {
          actorId: user.id,
          entityType: STAFF_HOURS_AUDIT_ENTITY,
          entityId: stream.teacherId,
          action: `Передача часов (${actorLabel}): ${split.transferredHours} ч от ${stream.teacher.fullName} → ${targetTeacher.fullName} (${stream.group.name}, «${subjName}»)`,
          reason,
          documentRef,
          oldValueJson: { streamId: stream.id, hours: oldHours, conductedKept: conductedHours },
          newValueJson: {
            actionType: 'TRANSFER_HOURS',
            streamId: stream.id,
            teacherId: stream.teacherId,
            teacherName: stream.teacher.fullName,
            targetTeacherId: targetTeacher.id,
            targetTeacherName: targetTeacher.fullName,
            groupName: stream.group.name,
            subjectName: subjName,
            semester: stream.semester,
            hours: split.sourceNewPlanHours,
            transferredHours: split.transferredHours,
            reason,
          },
        },
      }),
    ]);

    return NextResponse.json({
      ok: true,
      sourceNewPlanHours: split.sourceNewPlanHours,
      transferredHours: split.transferredHours,
    });
  }

  if (body.action === 'REVERT_CHANGE') {
    const historyId = String(body.historyId || '');
    const entry = await prisma.auditLog.findUnique({ where: { id: historyId } });
    if (!entry || entry.entityType !== STAFF_HOURS_AUDIT_ENTITY) {
      return NextResponse.json({ error: 'Запись истории не найдена.' }, { status: 404 });
    }
    const ov = (entry.oldValueJson || {}) as Record<string, unknown>;
    const nv = (entry.newValueJson || {}) as Record<string, unknown>;
    const streamId = String(ov.streamId || nv.streamId || '');
    const restoreHours = Number(ov.hours);
    if (!streamId || !Number.isFinite(restoreHours)) {
      return NextResponse.json({ error: 'Эту запись нельзя автоматически отменить.' }, { status: 400 });
    }

    await prisma.$transaction([
      prisma.stream.update({
        where: { id: streamId },
        data: { customHoursTotal: restoreHours },
      }),
      prisma.auditLog.create({
        data: {
          actorId: user.id,
          entityType: STAFF_HOURS_AUDIT_ENTITY,
          entityId: entry.entityId,
          action: `Отмена изменения (${actorLabel}): возвращено ${restoreHours} ч (${String(nv.groupName || '')}, ${String(nv.subjectName || '')})`,
          reason: reason || `Отмена записи ${entry.id}`,
          oldValueJson: { streamId, hours: Number(nv.hours ?? 0) },
          newValueJson: {
            actionType: 'REVERT_CHANGE',
            revertedEntryId: entry.id,
            streamId,
            teacherName: String(nv.teacherName || ''),
            groupName: String(nv.groupName || ''),
            subjectName: String(nv.subjectName || ''),
            semester: Number(nv.semester || 1),
            hours: restoreHours,
          },
        },
      }),
    ]);

    return NextResponse.json({ ok: true, restoredHours: restoreHours });
  }

  return NextResponse.json({ error: `Неизвестное действие: ${body.action}` }, { status: 400 });
}

// Б-70: Immutable history — editing or deleting history records is FORBIDDEN even for ADMIN!
export async function PUT() {
  return NextResponse.json(
    { error: 'Запись электронной истории нельзя изменить никому (даже администратору). Сделайте новое изменение или нажмите «Отменить изменение».' },
    { status: 403 }
  );
}

export async function PATCH() {
  return NextResponse.json(
    { error: 'Запись электронной истории нельзя изменить никому (даже администратору).' },
    { status: 403 }
  );
}

export async function DELETE() {
  return NextResponse.json(
    { error: 'Запись электронной истории нельзя удалить никому (даже администратору).' },
    { status: 403 }
  );
}
