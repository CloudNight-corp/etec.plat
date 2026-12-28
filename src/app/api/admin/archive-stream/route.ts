import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import {
  getRupRequirementsForGroup,
  isPeTitle,
  normalizeGroupNameKey,
} from '@/lib/rup-readiness';

/**
 * Block Б-43: «Убрать в архив с проверкой связей»
 * Safe, reversible archiving / merging / semester-moving of streams with full relation audit.
 * NEVER hard-deletes streams or loses grades/lessons/statements.
 * Access: ADMIN only (verified server-side).
 */

function stripPrefixes(name: string): string {
  return cleanSubjectDisplayName(name)
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/^(?:(?:жмм|оом|бм|км|пм)\s*0?\d+\.?\s*[,;:\-–·]*\s*)+/i, '')
    .replace(/^(?:(?:о\.?\s*н\.?|р\.?\s*о\.?)\s*\d+(?:\.\d+)?\.?\s*[,;:\-–·/]*\s*)+/i, '')
    .replace(/пердпринимательск/gi, 'предпринимательск')
    .replace(/[^a-zа-яәіңғүұқөһ0-9]+/gi, ' ')
    .trim();
}

function resolveRupKeyForStream(
  groupName: string,
  semester: number,
  titleRu: string,
  titleKk: string
): string | null {
  const reqs = getRupRequirementsForGroup(groupName, semester);
  if (reqs.length === 0) return null;
  const combined = `${titleRu} ${titleKk}`;
  const pe = isPeTitle(combined);
  if (pe) {
    const peReq = reqs.find((r) => r.isPe);
    return peReq ? peReq.subjectCode : '__PE__';
  }
  const nRu = stripPrefixes(titleRu);
  const nKk = stripPrefixes(titleKk);
  let best: { code: string; score: number } | null = null;
  for (const r of reqs) {
    if (r.isPe) continue;
    const rnRu = stripPrefixes(r.nameRu);
    const rnKk = stripPrefixes(r.nameKk);
    let score = 0;
    if ((rnRu && (nRu === rnRu || nKk === rnRu)) || (rnKk && (nKk === rnKk || nRu === rnKk))) {
      score = 100;
    } else if (
      (rnRu && rnRu.length >= 6 && (nRu.includes(rnRu) || rnRu.includes(nRu))) ||
      (rnKk && rnKk.length >= 6 && (nKk.includes(rnKk) || rnKk.includes(nKk)))
    ) {
      score = 80;
    } else {
      const rw = new Set(`${rnRu} ${rnKk}`.split(/\s+/).filter((w) => w.length >= 4));
      const sw = new Set(`${nRu} ${nKk}`.split(/\s+/).filter((w) => w.length >= 4));
      let hits = 0;
      for (const w of rw) if (sw.has(w)) hits++;
      if (hits >= 2) score = hits * 22;
      else if (hits === 1 && rw.size <= 2) score = 40;
    }
    if (score >= 40 && (!best || score > best.score)) {
      best = { code: r.subjectCode, score };
    }
  }
  return best?.code ?? null;
}

async function inspectStreamRelations(streamId: string) {
  const stream = await prisma.stream.findUnique({
    where: { id: streamId },
    include: {
      group: { select: { id: true, name: true, language: true } },
      subject: { select: { id: true, code: true, nameRu: true, nameKk: true, hoursTotal: true } },
      teacher: { select: { id: true, fullName: true } },
      statements: {
        include: {
          rows: { select: { id: true, finalScore: true } },
        },
      },
      _count: {
        select: {
          grades: true,
          assignments: true,
          umkMaterials: true,
          schedules: true,
          statements: true,
        },
      },
    },
  });
  if (!stream) return null;

  const approvedStatements = stream.statements.filter((s) => s.status === 'APPROVED');
  const submittedStatements = stream.statements.filter((s) => s.status === 'SUBMITTED');
  const nonEmptyDraftStatements = stream.statements.filter(
    (s) => s.status === 'DRAFT' && s.rows.some((r) => r.finalScore !== null)
  );
  const emptyDraftStatements = stream.statements.filter(
    (s) => s.status === 'DRAFT' && !s.rows.some((r) => r.finalScore !== null)
  );

  // Find potential merge targets in same group & semester
  const siblings = await prisma.stream.findMany({
    where: {
      groupId: stream.groupId,
      semester: stream.semester,
      academicYear: stream.academicYear,
      isArchived: false,
      isPractice: false,
      id: { not: stream.id },
    },
    include: {
      subject: { select: { code: true, nameRu: true, nameKk: true, hoursTotal: true } },
      teacher: { select: { fullName: true } },
      statements: { select: { id: true, number: true, type: true, status: true } },
      _count: { select: { grades: true, schedules: true, statements: true } },
    },
  });

  const myTitleRu = stream.customTitleRu || stream.subject.nameRu;
  const myTitleKk = stream.customTitleKk || stream.subject.nameKk;
  const myRupKey = resolveRupKeyForStream(stream.group.name, stream.semester, myTitleRu, myTitleKk);
  const myNorm = stripPrefixes(myTitleRu);
  const myIsPe = isPeTitle(`${myTitleRu} ${myTitleKk}`);

  const mergeCandidates = siblings
    .filter((sib) => {
      const sRu = sib.customTitleRu || sib.subject.nameRu;
      const sKk = sib.customTitleKk || sib.subject.nameKk;
      const sIsPe = isPeTitle(`${sRu} ${sKk}`);
      // PE subgroup 1 and subgroup 2 are NOT duplicates!
      if (myIsPe && sIsPe && stream.subgroup > 0 && sib.subgroup > 0 && stream.subgroup !== sib.subgroup) {
        return false;
      }
      return true;
    })
    .map((sib) => {
      const sRu = sib.customTitleRu || sib.subject.nameRu;
      const sKk = sib.customTitleKk || sib.subject.nameKk;
      const sRupKey = resolveRupKeyForStream(stream.group.name, stream.semester, sRu, sKk);
      const isStrongMatch =
        (myRupKey && sRupKey && myRupKey === sRupKey) ||
        stripPrefixes(sRu) === myNorm ||
        (myIsPe && isPeTitle(`${sRu} ${sKk}`));
      return {
        streamId: sib.id,
        subjectName: cleanSubjectDisplayName(sRu),
        teacherName: sib.teacher.fullName,
        hoursTotal: sib.customHoursTotal ?? sib.subject.hoursTotal,
        subgroup: sib.subgroup,
        gradesCount: sib._count.grades,
        schedulesCount: sib._count.schedules,
        statementsCount: sib._count.statements,
        statementNumbers: sib.statements.map((st) => `${st.number} (${st.status})`),
        isStrongMatch: Boolean(isStrongMatch),
      };
    })
    .sort((a, b) => Number(b.isStrongMatch) - Number(a.isStrongMatch) || b.statementsCount - a.statementsCount);

  const hasJournalOrLms =
    stream._count.grades > 0 || stream._count.assignments > 0 || stream._count.umkMaterials > 0;
  const hasProtectedStatements =
    approvedStatements.length > 0 ||
    submittedStatements.length > 0 ||
    nonEmptyDraftStatements.length > 0;
  const strongMatch = mergeCandidates.find((c) => c.isStrongMatch) || null;

  let recommendation: 'CAN_ARCHIVE' | 'MUST_MERGE' | 'BLOCKED_NO_TARGET' = 'CAN_ARCHIVE';
  let explanation = 'Связанных уроков, оценок и ведомостей нет — можно безопасно убрать в архив.';

  if (approvedStatements.length > 0) {
    recommendation = strongMatch ? 'MUST_MERGE' : 'BLOCKED_NO_TARGET';
    explanation = `Нельзя убрать в архив: есть утверждённые ведомости (${approvedStatements
      .map((s) => s.number)
      .join(', ')}).${
      strongMatch ? ` Можно объединить с «${strongMatch.subjectName}».` : ''
    }`;
  } else if (hasJournalOrLms || hasProtectedStatements) {
    const parts: string[] = [];
    if (stream._count.grades > 0) parts.push(`${stream._count.grades} записей в журнале`);
    if (stream._count.assignments > 0) parts.push(`${stream._count.assignments} заданий`);
    if (stream._count.umkMaterials > 0) parts.push(`${stream._count.umkMaterials} файлов УМКД`);
    if (submittedStatements.length + nonEmptyDraftStatements.length > 0) {
      parts.push(
        `${submittedStatements.length + nonEmptyDraftStatements.length} ведомостей с оценками`
      );
    }
    if (strongMatch) {
      recommendation = 'MUST_MERGE';
      explanation = `Нельзя убрать: ${parts.join(', ')}. Объедините с «${strongMatch.subjectName}».`;
    } else {
      recommendation = 'BLOCKED_NO_TARGET';
      explanation = `Нельзя убрать: ${parts.join(', ')}. Подходящего дубля в этой группе не найдено — выберите запись для объединения вручную или оставьте предмет.`;
    }
  } else if (stream._count.schedules > 0) {
    recommendation = 'CAN_ARCHIVE';
    explanation = `Оценок и ведомостей нет, но есть ${stream._count.schedules} занятий в расписании. При переносе в архив они также уйдут из расписания и нагрузки.`;
  }

  return {
    streamId: stream.id,
    code: stream.code,
    groupName: stream.group.name,
    groupKey: normalizeGroupNameKey(stream.group.name),
    semester: stream.semester,
    academicYear: stream.academicYear,
    subgroup: stream.subgroup,
    isArchived: stream.isArchived,
    subjectName: cleanSubjectDisplayName(myTitleRu),
    teacherName: stream.teacher.fullName,
    hoursTotal: stream.customHoursTotal ?? stream.subject.hoursTotal,
    counts: {
      grades: stream._count.grades,
      assignments: stream._count.assignments,
      umkMaterials: stream._count.umkMaterials,
      schedules: stream._count.schedules,
      approvedStatements: approvedStatements.length,
      submittedStatements: submittedStatements.length,
      nonEmptyDraftStatements: nonEmptyDraftStatements.length,
      emptyDraftStatements: emptyDraftStatements.length,
    },
    approvedStatementNumbers: approvedStatements.map((s) => s.number),
    canMoveSemester: !hasJournalOrLms && stream._count.statements === 0,
    recommendation,
    explanation,
    mergeCandidates,
  };
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Убирать и восстанавливать предметы может только администратор.' },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(req.url);
  const mode = searchParams.get('mode') || 'inspect';

  if (mode === 'archived') {
    const archived = await prisma.stream.findMany({
      where: { isArchived: true, isPractice: false },
      include: {
        group: { select: { name: true } },
        subject: { select: { nameRu: true, hoursTotal: true } },
        teacher: { select: { fullName: true } },
        _count: { select: { grades: true, statements: true, schedules: true } },
      },
      orderBy: [{ group: { name: 'asc' } }, { semester: 'asc' }],
    });
    return NextResponse.json({
      archived: archived.map((s) => ({
        streamId: s.id,
        groupName: s.group.name,
        semester: s.semester,
        academicYear: s.academicYear,
        subgroup: s.subgroup,
        subjectName: cleanSubjectDisplayName(s.customTitleRu || s.subject.nameRu),
        teacherName: s.teacher.fullName,
        hoursTotal: s.customHoursTotal ?? s.subject.hoursTotal,
        mergedIntoStreamId: s.mergedIntoStreamId,
        counts: s._count,
      })),
    });
  }

  const singleId = searchParams.get('streamId');
  const multiIds = (searchParams.get('streamIds') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  const ids = singleId ? [singleId] : multiIds;

  if (ids.length === 0) {
    return NextResponse.json({ error: 'Укажите streamId или streamIds' }, { status: 400 });
  }

  const inspections = (await Promise.all(ids.map((id) => inspectStreamRelations(id)))).filter(
    (x): x is NonNullable<typeof x> => Boolean(x)
  );

  return NextResponse.json({ items: inspections });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Недостаточно прав: действие доступно только администратору.' },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || '');
  const reason = String(body.reason || '').trim() || 'Уборка лишней записи предмета (Б-43)';

  if (action === 'ARCHIVE_STREAMS') {
    const streamIds = Array.isArray(body.streamIds)
      ? body.streamIds.map(String).filter(Boolean)
      : body.streamId
      ? [String(body.streamId)]
      : [];
    if (streamIds.length === 0) {
      return NextResponse.json({ error: 'Не выбраны предметы для архивации.' }, { status: 400 });
    }

    const inspections = (await Promise.all(streamIds.map((id) => inspectStreamRelations(id)))).filter(
      (x): x is NonNullable<typeof x> => Boolean(x)
    );

    const blocked = inspections.filter((i) => i.recommendation !== 'CAN_ARCHIVE');
    if (blocked.length > 0) {
      return NextResponse.json(
        {
          error: blocked.map((b) => `${b.subjectName} (${b.groupName}): ${b.explanation}`).join(' | '),
          blocked,
        },
        { status: 409 }
      );
    }

    let removedSchedules = 0;
    await prisma.$transaction(async (tx) => {
      for (const item of inspections) {
        if (item.counts.schedules > 0) {
          const del = await tx.schedule.deleteMany({ where: { streamId: item.streamId } });
          removedSchedules += del.count;
        }
        await tx.stream.update({
          where: { id: item.streamId },
          data: { isArchived: true },
        });
        await tx.auditLog.create({
          data: {
            entityType: 'Stream',
            entityId: item.streamId,
            action: 'ARCHIVE_STREAM',
            oldValueJson: {
              isArchived: false,
              subjectName: item.subjectName,
              groupName: item.groupName,
              schedulesCount: item.counts.schedules,
            },
            newValueJson: { isArchived: true, removedSchedules: item.counts.schedules },
            actorId: user.id,
            reason,
          },
        });
      }
    });

    return NextResponse.json({
      ok: true,
      archivedCount: inspections.length,
      removedSchedules,
      message: `Убрано в архив предметов: ${inspections.length}${
        removedSchedules > 0 ? ` (занятий из расписания: ${removedSchedules})` : ''
      }. Вернуть можно во вкладке «Убранные».`,
    });
  }

  if (action === 'MERGE_AND_ARCHIVE') {
    const duplicateStreamId = String(body.duplicateStreamId || '').trim();
    const primaryStreamId = String(body.primaryStreamId || '').trim();
    if (!duplicateStreamId || !primaryStreamId || duplicateStreamId === primaryStreamId) {
      return NextResponse.json({ error: 'Выберите корректную основную запись для объединения.' }, { status: 400 });
    }

    const [dupStream, priStream] = await Promise.all([
      prisma.stream.findUnique({
        where: { id: duplicateStreamId },
        include: {
          grades: { include: { student: { include: { user: { select: { fullName: true } } } } } },
          schedules: true,
          statements: { include: { rows: true } },
          assignments: { select: { id: true } },
          umkMaterials: { select: { id: true } },
          subject: { select: { nameRu: true } },
          group: { select: { name: true } },
        },
      }),
      prisma.stream.findUnique({
        where: { id: primaryStreamId },
        include: {
          grades: true,
          schedules: true,
          statements: { select: { id: true, type: true, number: true, status: true } },
          subject: { select: { nameRu: true } },
          group: { select: { name: true } },
        },
      }),
    ]);

    if (!dupStream || !priStream) {
      return NextResponse.json({ error: 'Одна из записей не найдена.' }, { status: 404 });
    }
    if (dupStream.groupId !== priStream.groupId) {
      return NextResponse.json({ error: 'Нельзя объединять предметы разных групп.' }, { status: 400 });
    }

    // Check grade conflicts (same student + week + gradeType with different score!)
    const priGradeMap = new Map(
      priStream.grades.map((g) => [`${g.studentId}|${g.weekNumber}|${g.gradeType}`, g])
    );
    const gradeConflicts: string[] = [];
    for (const g of dupStream.grades) {
      const existing = priGradeMap.get(`${g.studentId}|${g.weekNumber}|${g.gradeType}`);
      if (existing && existing.score !== g.score) {
        gradeConflicts.push(
          `${g.student.user.fullName} (нед. ${g.weekNumber}, ${g.gradeType}): ${g.score ?? '—'} vs ${existing.score ?? '—'}`
        );
      }
    }

    // Check schedule slot collisions (same dayOfWeek + pairNumber)
    const priSchedKeys = new Set(
      priStream.schedules.map((s) => `${s.dayOfWeek}|${s.pairNumber}`)
    );
    const schedConflicts: string[] = [];
    for (const s of dupStream.schedules) {
      if (priSchedKeys.has(`${s.dayOfWeek}|${s.pairNumber}`)) {
        schedConflicts.push(`День ${s.dayOfWeek}, пара ${s.pairNumber}`);
      }
    }

    // Check conflicting non-empty statements of the same type
    const priStmtTypes = new Set(priStream.statements.map((s) => s.type));
    const stmtConflicts: string[] = [];
    for (const st of dupStream.statements) {
      const hasScores = st.rows.some((r) => r.finalScore !== null);
      if (hasScores && priStmtTypes.has(st.type)) {
        stmtConflicts.push(`Обе записи имеют заполненную ведомость типа ${st.type} (${st.number})`);
      }
    }

    if (gradeConflicts.length > 0 || schedConflicts.length > 0 || stmtConflicts.length > 0) {
      return NextResponse.json(
        {
          error: 'Обнаружены конфликты при объединении — выберите вручную, ничего не изменено.',
          gradeConflicts,
          schedConflicts,
          stmtConflicts,
        },
        { status: 409 }
      );
    }

    let movedGrades = 0;
    let movedSchedules = 0;
    let movedStatements = 0;
    let movedAssignments = 0;
    let movedUmk = 0;

    await prisma.$transaction(async (tx) => {
      // Move non-duplicate grades
      for (const g of dupStream.grades) {
        const key = `${g.studentId}|${g.weekNumber}|${g.gradeType}`;
        if (!priGradeMap.has(key)) {
          await tx.grade.update({ where: { id: g.id }, data: { streamId: primaryStreamId } });
          movedGrades++;
        }
      }
      // Move schedules
      if (dupStream.schedules.length > 0) {
        const res = await tx.schedule.updateMany({
          where: { streamId: duplicateStreamId },
          data: { streamId: primaryStreamId },
        });
        movedSchedules = res.count;
      }
      // Move assignments & UMKD
      if (dupStream.assignments.length > 0) {
        const res = await tx.assignment.updateMany({
          where: { streamId: duplicateStreamId },
          data: { streamId: primaryStreamId },
        });
        movedAssignments = res.count;
      }
      if (dupStream.umkMaterials.length > 0) {
        const res = await tx.umkMaterial.updateMany({
          where: { streamId: duplicateStreamId },
          data: { streamId: primaryStreamId },
        });
        movedUmk = res.count;
      }
      // Move statements whose type is absent in primary (e.g., EXAM in dup + CREDIT in primary!)
      for (const st of dupStream.statements) {
        if (!priStmtTypes.has(st.type)) {
          await tx.gradeStatement.update({
            where: { id: st.id },
            data: { streamId: primaryStreamId },
          });
          movedStatements++;
        }
      }
      // Archive duplicate stream (never delete!)
      await tx.stream.update({
        where: { id: duplicateStreamId },
        data: { isArchived: true, mergedIntoStreamId: primaryStreamId },
      });
      await tx.auditLog.create({
        data: {
          entityType: 'Stream',
          entityId: duplicateStreamId,
          action: 'MERGE_AND_ARCHIVE_STREAM',
          oldValueJson: {
            duplicateStreamId,
            duplicateSubject: dupStream.subject.nameRu,
            primaryStreamId,
            primarySubject: priStream.subject.nameRu,
          },
          newValueJson: {
            movedGrades,
            movedSchedules,
            movedStatements,
            movedAssignments,
            movedUmk,
          },
          actorId: user.id,
          reason,
        },
      });
    });

    return NextResponse.json({
      ok: true,
      movedGrades,
      movedSchedules,
      movedStatements,
      movedAssignments,
      movedUmk,
      message: `Объединено с «${cleanSubjectDisplayName(priStream.customTitleRu || priStream.subject.nameRu)}»: перенесено ведомостей ${movedStatements}, оценок ${movedGrades}, уроков расписания ${movedSchedules}, заданий ${movedAssignments}, УМКД ${movedUmk}. Лишняя запись перенесена в архив.`,
    });
  }

  if (action === 'MOVE_SEMESTER') {
    const streamId = String(body.streamId || '').trim();
    const targetSemester = Number(body.targetSemester) === 2 ? 2 : 1;
    const info = await inspectStreamRelations(streamId);
    if (!info) return NextResponse.json({ error: 'Предмет не найден.' }, { status: 404 });
    if (!info.canMoveSemester) {
      return NextResponse.json(
        { error: 'Нельзя перенести в другой семестр: у предмета уже есть оценки, уроки или ведомости.' },
        { status: 409 }
      );
    }
    await prisma.stream.update({
      where: { id: streamId },
      data: { semester: targetSemester },
    });
    await prisma.auditLog.create({
      data: {
        entityType: 'Stream',
        entityId: streamId,
        action: 'MOVE_STREAM_SEMESTER',
        oldValueJson: { semester: info.semester },
        newValueJson: { semester: targetSemester },
        actorId: user.id,
        reason,
      },
    });
    return NextResponse.json({
      ok: true,
      message: `Предмет «${info.subjectName}» перенесён в ${targetSemester} семестр.`,
    });
  }

  if (action === 'RESTORE_STREAM') {
    const streamId = String(body.streamId || '').trim();
    const stream = await prisma.stream.findUnique({
      where: { id: streamId },
      include: { subject: { select: { nameRu: true } }, group: { select: { name: true } } },
    });
    if (!stream) return NextResponse.json({ error: 'Запись не найдена.' }, { status: 404 });
    await prisma.stream.update({
      where: { id: streamId },
      data: { isArchived: false, mergedIntoStreamId: null },
    });
    await prisma.auditLog.create({
      data: {
        entityType: 'Stream',
        entityId: streamId,
        action: 'RESTORE_STREAM',
        oldValueJson: { isArchived: true },
        newValueJson: { isArchived: false },
        actorId: user.id,
        reason: String(body.reason || 'Восстановление из архива (Б-43)'),
      },
    });
    return NextResponse.json({
      ok: true,
      message: `Предмет «${cleanSubjectDisplayName(stream.customTitleRu || stream.subject.nameRu)}» (${stream.group.name}) возвращён из архива.`,
    });
  }

  return NextResponse.json({ error: `Неизвестное действие: ${action}` }, { status: 400 });
}
