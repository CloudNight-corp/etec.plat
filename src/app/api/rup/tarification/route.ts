import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import ExcelJS from 'exceljs';
import { ClassType, ControlForm, Prisma, ScheduleStatus, UserRole, WeekType } from '@prisma/client';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { cacheDel } from '@/lib/cache';
import { prisma } from '@/lib/prisma';
import {
  normalizeGroupNameFromTarification,
  normalizeTeacherNameKey,
  parseTarificationWorkbook,
  type ParsedTarificationTeacher,
} from '@/lib/tarification-import';
import {
  computeStavka,
  extractTarificationMeta,
  mergeWidgetConfigWithTarification,
  type TeacherTarificationMeta,
} from '@/lib/tarification-meta';
import { getConfiguredTimeSlots, resolveSlotTime } from '@/lib/time-slots';

const CYR_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ә: 'a', ғ: 'g', қ: 'k', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i',
};

function translitSlug(input: string): string {
  const lower = input.toLowerCase();
  let out = '';
  for (const ch of lower) {
    if (CYR_MAP[ch] !== undefined) out += CYR_MAP[ch];
    else if (/[a-z0-9]/.test(ch)) out += ch;
    else if (ch === ' ' || ch === '-' || ch === '_') out += '_';
  }
  return out.replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 28) || 'teacher';
}

function makeSyntheticTeacherIin(nameKey: string): string {
  const hash = crypto.createHash('sha256').update(`etec-teacher:${nameKey}`).digest('hex');
  // 12 digits starting with "8" (staff cohort 80..89)
  let digits = '8';
  for (const ch of hash) {
    const d = parseInt(ch, 16) % 10;
    digits += String(d);
    if (digits.length === 12) break;
  }
  return digits;
}

function makeSubjectCode(subjectName: string): string {
  const clean = subjectName.trim();
  const kmMatch = /^(КМ\s*\d+|ПМ\s*\d+|ОН\s*\d+|РО\s*\d+(?:\.\d+)?|БМ\s*\d+)/i.exec(clean);
  const shortHash = crypto
    .createHash('md5')
    .update(clean.toLowerCase())
    .digest('hex')
    .slice(0, 4)
    .toUpperCase();
  if (kmMatch) {
    const prefix = kmMatch[1].replace(/\s+/g, '').toUpperCase();
    return `${prefix}-${shortHash}`;
  }
  const letters = translitSlug(clean).replace(/_/g, '').slice(0, 6).toUpperCase() || 'SUB';
  return `${letters}-${shortHash}`;
}

function normalizeGroupKey(name: string): string {
  return normalizeGroupNameFromTarification(name)
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[-–—]/g, '');
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const format = searchParams.get('format') || 'json';

  const allowedRoles: UserRole[] = [
    'DIRECTOR',
    'REGISTRAR',
    'DEPT_HEAD',
    'TEACHER',
    'CURATOR',
    'ADMIN',
  ];
  if (!allowedRoles.includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const canManage = ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role);
  const canViewAll = ['DIRECTOR', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role);

  const dbTeachers = await prisma.user.findMany({
    where: canViewAll
      ? { role: 'TEACHER', isActive: true }
      : { id: user.id },
    select: {
      id: true,
      fullName: true,
      login: true,
      email: true,
      widgetConfigJson: true,
      curatedGroups: {
        select: {
          id: true,
          name: true,
          course: true,
          _count: { select: { students: true } },
        },
        orderBy: { name: 'asc' },
      },
      _count: {
        select: { teachingStreams: true },
      },
    },
    orderBy: { fullName: 'asc' },
  });

  const teachers = dbTeachers.map((t) => {
    const tarification = extractTarificationMeta(t.widgetConfigJson);
    return {
      id: t.id,
      fullName: t.fullName,
      login: t.login,
      email: t.email,
      streamsCount: t._count.teachingStreams,
      curatedGroups: t.curatedGroups.map((g) => ({
        id: g.id,
        name: g.name,
        course: g.course,
        studentsCount: g._count.students,
      })),
      tarification,
    };
  });

  // Sort: tarified teachers by tarificationNo / totalHours desc, then non-tarified alphabetically
  teachers.sort((a, b) => {
    const ha = a.tarification?.totalHours ?? -1;
    const hb = b.tarification?.totalHours ?? -1;
    if (ha >= 0 && hb >= 0) {
      const na = a.tarification?.tarificationNo ?? 999;
      const nb = b.tarification?.tarificationNo ?? 999;
      if (na !== nb) return na - nb;
      return hb - ha;
    }
    if (ha >= 0) return -1;
    if (hb >= 0) return 1;
    return a.fullName.localeCompare(b.fullName, 'ru');
  });

  const tarified = teachers.filter((t) => t.tarification && t.tarification.totalHours > 0);
  const totalAnnualHours = tarified.reduce((s, t) => s + (t.tarification?.totalHours || 0), 0);
  const staffCount = tarified.filter(
    (t) => !/совмест|почасов|внештат/i.test(t.tarification?.employmentType || '')
  ).length;
  const partTimeCount = tarified.length - staffCount;
  const academicYear = tarified[0]?.tarification?.academicYear || '2026-2027';

  if (format === 'xlsx' && canViewAll) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'etecSpace';
    const ws = wb.addWorksheet('Тарификация педагогов');
    ws.mergeCells('A1:J1');
    ws.getCell('A1').value = `ЕТЭК — Тарификация педагогов (${academicYear} уч. год)`;
    ws.getCell('A1').font = { bold: true, size: 13, color: { argb: 'FF182840' } };

    const hdr = ws.addRow([
      '№',
      'ФИО преподавателя',
      'Профиль / Должность',
      'Статус',
      'Категория',
      'Пед. стаж',
      '1 сем. (ч)',
      '2 сем. (ч)',
      'Всего часов',
      'Ставка',
    ]);
    hdr.eachCell((cell) => {
      cell.font = { bold: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    });

    teachers.forEach((t, idx) => {
      const m = t.tarification;
      ws.addRow([
        idx + 1,
        t.fullName,
        m?.subjectProfile || m?.position || 'Преподаватель',
        m?.employmentType || 'штатный',
        m?.category || '—',
        m?.experiencePedYears ?? 0,
        m?.sem1Hours ?? 0,
        m?.sem2Hours ?? 0,
        m?.totalHours ?? 0,
        m?.stavka ?? 0,
      ]);
    });

    ws.columns = [
      { width: 5 },
      { width: 32 },
      { width: 28 },
      { width: 18 },
      { width: 20 },
      { width: 10 },
      { width: 11 },
      { width: 11 },
      { width: 13 },
      { width: 10 },
    ];

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(
          `Tarifikaciya_ETEC_${academicYear}.xlsx`
        )}`,
      },
    });
  }

  return NextResponse.json({
    canManage,
    canViewAll,
    myTeacherId: user.id,
    summary: {
      academicYear,
      totalTeachers: teachers.length,
      tarifiedTeachers: tarified.length,
      staffCount,
      partTimeCount,
      totalAnnualHours,
      totalStavki: computeStavka(totalAnnualHours),
      avgHours: tarified.length > 0 ? Math.round(totalAnnualHours / tarified.length) : 0,
    },
    teachers,
  });
}

async function mergeDuplicateUserIntoTarget(duplicateId: string, targetId: string) {
  if (duplicateId === targetId) return;

  await prisma.group.updateMany({
    where: { curatorId: duplicateId },
    data: { curatorId: targetId },
  });
  await prisma.stream.updateMany({
    where: { teacherId: duplicateId },
    data: { teacherId: targetId },
  });
  await prisma.schedule.updateMany({
    where: { substituteTeacherId: duplicateId },
    data: { substituteTeacherId: targetId },
  });
  await prisma.examSchedule.updateMany({
    where: { examinerId: duplicateId },
    data: { examinerId: targetId },
  });
  await prisma.assignment.updateMany({
    where: { createdBy: duplicateId },
    data: { createdBy: targetId },
  });
  await prisma.announcement.updateMany({
    where: { authorId: duplicateId },
    data: { authorId: targetId },
  });
  await prisma.academicCalendarEvent.updateMany({
    where: { createdBy: duplicateId },
    data: { createdBy: targetId },
  });
  await prisma.gradeUnlockRequest.updateMany({
    where: { teacherId: duplicateId },
    data: { teacherId: targetId },
  });

  // Deactivate & mark duplicate cleanly (safe against any remaining FK references)
  await prisma.user.update({
    where: { id: duplicateId },
    data: {
      isActive: false,
      login: `merged_${duplicateId.slice(-8)}`,
      email: `merged_${duplicateId.slice(-8)}@etec.local`,
    },
  });
}

async function commitTeachersBatch(params: {
  teachers: ParsedTarificationTeacher[];
  academicYear: string;
  createStreams: boolean;
  demoTeacherName?: string;
}) {
  const { teachers, academicYear, createStreams, demoTeacherName } = params;
  const demoKey = demoTeacherName ? normalizeTeacherNameKey(demoTeacherName) : '';
  const defaultPasswordHash = await bcrypt.hash('Etec2026!', 10);

  const [existingUsers, existingGroups, existingSubjects] = await Promise.all([
    prisma.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        fullName: true,
        login: true,
        email: true,
        iin: true,
        role: true,
        widgetConfigJson: true,
      },
    }),
    prisma.group.findMany({
      select: { id: true, name: true },
    }),
    prisma.subject.findMany({
      select: { id: true, code: true, nameRu: true },
    }),
  ]);

  const usersByNameKey = new Map<string, typeof existingUsers>();
  for (const u of existingUsers) {
    const k = normalizeTeacherNameKey(u.fullName);
    const list = usersByNameKey.get(k) || [];
    list.push(u);
    usersByNameKey.set(k, list);
  }
  const usedLogins = new Set(existingUsers.map((u) => u.login.toLowerCase()));
  const usedEmails = new Set(existingUsers.map((u) => u.email.toLowerCase()));
  const usedIins = new Set(existingUsers.map((u) => u.iin));

  const groupsByNormKey = new Map<string, { id: string; name: string }>();
  for (const g of existingGroups) {
    groupsByNormKey.set(normalizeGroupKey(g.name), g);
  }

  const subjectsByCode = new Map<string, { id: string; code: string; nameRu: string }>();
  const subjectsByNameLower = new Map<string, { id: string; code: string; nameRu: string }>();
  for (const s of existingSubjects) {
    subjectsByCode.set(s.code.toUpperCase(), s);
    subjectsByNameLower.set(s.nameRu.trim().toLowerCase(), s);
  }

  let createdUsers = 0;
  let updatedUsers = 0;
  let createdSubjects = 0;
  let createdStreams = 0;
  let demoTeacherBound = false;

  for (const t of teachers) {
    const nameKey = normalizeTeacherNameKey(t.fullName);
    const isDemoTarget = Boolean(demoKey && nameKey === demoKey);

    let targetUserId = '';
    let existingWidgetConfig: unknown = null;

    if (isDemoTarget) {
      const demoUser = await prisma.user.findUnique({
        where: { login: 'teacher1' },
        select: { id: true, widgetConfigJson: true },
      });
      if (demoUser) {
        targetUserId = demoUser.id;
        existingWidgetConfig = demoUser.widgetConfigJson;

        // Merge any duplicate active users matching the same real teacher name into teacher1
        const dupes = (usersByNameKey.get(nameKey) || []).filter((u) => u.id !== demoUser.id);
        for (const d of dupes) {
          await mergeDuplicateUserIntoTarget(d.id, demoUser.id);
        }

        const mergedConfig = mergeWidgetConfigWithTarification(existingWidgetConfig, {
          ...t.meta,
          academicYear: t.meta.academicYear || academicYear,
        });

        await prisma.user.update({
          where: { id: demoUser.id },
          data: {
            fullName: t.fullName,
            role: 'TEACHER',
            isActive: true,
            widgetConfigJson: mergedConfig as unknown as Prisma.InputJsonValue,
          },
        });

        await prisma.userRoleAssignment.upsert({
          where: { userId_role: { userId: demoUser.id, role: 'TEACHER' } },
          update: {},
          create: { userId: demoUser.id, role: 'TEACHER' },
        });
        await prisma.userRoleAssignment.upsert({
          where: { userId_role: { userId: demoUser.id, role: 'CURATOR' } },
          update: {},
          create: { userId: demoUser.id, role: 'CURATOR' },
        });

        updatedUsers++;
        demoTeacherBound = true;
      }
    }

    if (!targetUserId) {
      const matches = (usersByNameKey.get(nameKey) || []).filter(
        (u) => u.role === 'TEACHER' || u.role === 'CURATOR'
      );
      if (matches.length > 0) {
        const primary = matches[0];
        targetUserId = primary.id;
        existingWidgetConfig = primary.widgetConfigJson;

        // Merge extra duplicates if any
        for (let i = 1; i < matches.length; i++) {
          await mergeDuplicateUserIntoTarget(matches[i].id, primary.id);
        }

        const mergedConfig = mergeWidgetConfigWithTarification(existingWidgetConfig, {
          ...t.meta,
          academicYear: t.meta.academicYear || academicYear,
        });

        await prisma.user.update({
          where: { id: primary.id },
          data: {
            fullName: t.fullName,
            role: 'TEACHER',
            widgetConfigJson: mergedConfig as unknown as Prisma.InputJsonValue,
          },
        });

        await prisma.userRoleAssignment.upsert({
          where: { userId_role: { userId: primary.id, role: 'TEACHER' } },
          update: {},
          create: { userId: primary.id, role: 'TEACHER' },
        });

        updatedUsers++;
      } else {
        // Create new teacher account
        const baseSlug = `t_${translitSlug(t.fullName)}`;
        let login = baseSlug;
        let suffix = 1;
        while (usedLogins.has(login.toLowerCase())) {
          suffix++;
          login = `${baseSlug}_${suffix}`;
        }
        usedLogins.add(login.toLowerCase());

        let email = `${login}@etec.edu.kz`;
        let eSuffix = 1;
        while (usedEmails.has(email.toLowerCase())) {
          eSuffix++;
          email = `${login}_${eSuffix}@etec.edu.kz`;
        }
        usedEmails.add(email.toLowerCase());

        let iin = makeSyntheticTeacherIin(nameKey);
        let iSuffix = 0;
        while (usedIins.has(iin)) {
          iSuffix++;
          iin = makeSyntheticTeacherIin(`${nameKey}:${iSuffix}`);
        }
        usedIins.add(iin);

        const widgetConfig = mergeWidgetConfigWithTarification(null, {
          ...t.meta,
          academicYear: t.meta.academicYear || academicYear,
        });

        const created = await prisma.user.create({
          data: {
            iin,
            login,
            email,
            fullName: t.fullName,
            passwordHash: defaultPasswordHash,
            role: 'TEACHER',
            isActive: true,
            widgetConfigJson: widgetConfig as unknown as Prisma.InputJsonValue,
            roleAssignments: {
              create: [{ role: 'TEACHER' }],
            },
          },
        });
        targetUserId = created.id;
        createdUsers++;
      }
    }

    if (createStreams && targetUserId && t.meta.items.length > 0) {
      for (const item of t.meta.items) {
        if (!item.subjectName || !item.groupName) continue;
        const gKey = normalizeGroupKey(item.groupName);
        const group = groupsByNormKey.get(gKey);
        if (!group) continue;

        const cleanSubjectName = item.subjectName.trim();
        const subNameLower = cleanSubjectName.toLowerCase();
        let subject = subjectsByNameLower.get(subNameLower);

        if (!subject) {
          const code = makeSubjectCode(cleanSubjectName);
          subject = subjectsByCode.get(code.toUpperCase());
          if (!subject) {
            const totalH = Math.max(12, Math.round(item.totalHours));
            const theoryH = Math.round(item.sem1Theory + item.sem2Theory);
            const labH = Math.round(item.sem1Practice + item.sem2Practice);
            const srspH = Math.round(item.sem1Srsp + item.sem2Srsp);
            const examH = Math.round(item.sem1Exam + item.sem2Exam);
            const credits = Math.max(1, Math.min(12, Math.round(totalH / 24) || 2));
            const controlForm: ControlForm =
              examH > 0
                ? 'EXAM'
                : /практик/i.test(cleanSubjectName)
                ? 'PRACTICE'
                : 'DIFF_CREDIT';

            const createdSub = await prisma.subject.upsert({
              where: { code },
              update: {},
              create: {
                code,
                nameRu: cleanSubjectName,
                nameKk: cleanSubjectName,
                nameEn: cleanSubjectName,
                credits,
                hoursTotal: totalH,
                hoursTheory: theoryH,
                hoursLab: labH,
                hoursSro: srspH,
                hoursPractice: /практик/i.test(cleanSubjectName) ? labH : 0,
                hoursAttestation: examH,
                controlForm,
              },
            });
            subject = {
              id: createdSub.id,
              code: createdSub.code,
              nameRu: createdSub.nameRu,
            };
            subjectsByCode.set(subject.code.toUpperCase(), subject);
            subjectsByNameLower.set(subNameLower, subject);
            createdSubjects++;
          }
        }

        const semester = item.sem1Total > 0 ? 1 : 2;
        const streamKeyHash = crypto
          .createHash('md5')
          .update(`${group.id}:${subject.id}:${targetUserId}:${item.subgroup}:${semester}:${academicYear}`)
          .digest('hex')
          .slice(0, 5)
          .toUpperCase();
        const streamCode = `${group.name.replace(/\s+/g, '')}-${subject.code.split('-')[0]}-${streamKeyHash}`;

        const existingStream = await prisma.stream.findFirst({
          where: {
            groupId: group.id,
            subjectId: subject.id,
            teacherId: targetUserId,
            subgroup: item.subgroup || 0,
            semester,
            academicYear,
          },
          select: { id: true },
        });

        if (!existingStream) {
          await prisma.stream.upsert({
            where: { code: streamCode },
            update: { teacherId: targetUserId },
            create: {
              code: streamCode,
              subjectId: subject.id,
              groupId: group.id,
              subgroup: item.subgroup || 0,
              teacherId: targetUserId,
              semester,
              academicYear,
            },
          });
          createdStreams++;
        }
      }
    }
  }

  return {
    createdUsers,
    updatedUsers,
    createdSubjects,
    createdStreams,
    demoTeacherBound,
  };
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json(
      { error: 'Импорт тарификации доступен офис-регистратору, зав. отделением и администратору' },
      { status: 403 }
    );
  }

  const contentType = req.headers.get('content-type') || '';

  // 1. Multipart file upload (PREVIEW or COMMIT from UI)
  if (contentType.includes('multipart/form-data')) {
    try {
      const form = await req.formData();
      const file = form.get('file');
      const action = String(form.get('action') || 'PREVIEW').toUpperCase();
      const demoTeacherName = String(form.get('demoTeacherName') || '').trim() || undefined;

      if (!(file instanceof File)) {
        return NextResponse.json({ error: 'Выберите файл тарификации (.xlsx)' }, { status: 400 });
      }

      const buf = await file.arrayBuffer();
      const parsed = await parseTarificationWorkbook(buf);

      if (action === 'PREVIEW') {
        return NextResponse.json({
          academicYear: parsed.academicYear,
          sheetName: parsed.sheetName,
          summary: parsed.summary,
          teachers: parsed.teachers,
        });
      }

      const result = await commitTeachersBatch({
        teachers: parsed.teachers,
        academicYear: parsed.academicYear,
        createStreams: true,
        demoTeacherName,
      });

      await cacheDel('schedule:', true);

      return NextResponse.json({
        ok: true,
        academicYear: parsed.academicYear,
        summary: parsed.summary,
        ...result,
      });
    } catch (err) {
      console.error('[Tarification Multipart POST]', err);
      return NextResponse.json(
        { error: err instanceof Error ? err.message : 'Ошибка разбора файла тарификации' },
        { status: 400 }
      );
    }
  }

  // 2. JSON batch commit OR Demo Teacher weekly schedule setup
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || '').toUpperCase();

    if (action === 'COMMIT_BATCH') {
      const teachers = Array.isArray(body.teachers)
        ? (body.teachers as ParsedTarificationTeacher[])
        : [];
      const academicYear = String(body.academicYear || '2026-2027');
      const createStreams = body.createStreams !== false;
      const demoTeacherName = body.demoTeacherName
        ? String(body.demoTeacherName).trim()
        : undefined;

      const result = await commitTeachersBatch({
        teachers,
        academicYear,
        createStreams,
        demoTeacherName,
      });

      await cacheDel('schedule:', true);

      return NextResponse.json({ ok: true, ...result });
    }

    if (action === 'SETUP_DEMO_TEACHER_SCHEDULE') {
      const login = String(body.login || 'teacher1');
      const teacher = await prisma.user.findUnique({
        where: { login },
        select: { id: true, fullName: true },
      });
      if (!teacher) {
        return NextResponse.json({ error: `Пользователь ${login} не найден` }, { status: 404 });
      }

      const timeSlots = await getConfiguredTimeSlots(prisma);

      // Load teacher's real streams (prefer semester 1 + curated groups first!)
      const streams = await prisma.stream.findMany({
        where: { teacherId: teacher.id },
        include: { group: true, subject: true },
        orderBy: [{ semester: 'asc' }, { code: 'asc' }],
      });

      const realStreams = streams.filter(
        (s) => !['ИС-21-А', 'УА-21-А'].includes(s.group.name)
      );
      const activeStreams = realStreams.length > 0 ? realStreams : streams;

      if (activeStreams.length === 0) {
        return NextResponse.json(
          { error: 'У преподавателя пока нет закреплённых учебных потоков' },
          { status: 400 }
        );
      }

      // Clear previous schedules ONLY for this demo teacher's own streams so Mon-Sat is crisp & conflict-free
      await prisma.schedule.deleteMany({
        where: { stream: { teacherId: teacher.id } },
      });

      // Pick up to 14 diverse lessons across Mon (1) .. Sat (6) using Registrar time slots
      const weekPlan: Array<{
        dayOfWeek: number;
        slotNumber: number;
        room: string;
        building: string;
        classType: ClassType;
        weekType: WeekType;
      }> = [
        { dayOfWeek: 1, slotNumber: 1, room: '305-IT', building: 'Главный корпус', classType: 'LECTURE', weekType: 'ALL' },
        { dayOfWeek: 1, slotNumber: 2, room: '305-IT', building: 'Главный корпус', classType: 'LAB', weekType: 'ALL' },
        { dayOfWeek: 1, slotNumber: 4, room: '214-IT', building: 'Главный корпус', classType: 'PRACTICE', weekType: 'ALL' },
        { dayOfWeek: 2, slotNumber: 1, room: '210-IT', building: 'Главный корпус', classType: 'LECTURE', weekType: 'ALL' },
        { dayOfWeek: 2, slotNumber: 3, room: '210-IT', building: 'Главный корпус', classType: 'LAB', weekType: 'ALL' },
        { dayOfWeek: 3, slotNumber: 2, room: '305-IT', building: 'Главный корпус', classType: 'LECTURE', weekType: 'ALL' },
        { dayOfWeek: 3, slotNumber: 3, room: '214-IT', building: 'Главный корпус', classType: 'LAB', weekType: 'ALL' },
        { dayOfWeek: 4, slotNumber: 1, room: '308', building: 'Главный корпус', classType: 'LECTURE', weekType: 'ALL' },
        { dayOfWeek: 4, slotNumber: 2, room: '210-IT', building: 'Главный корпус', classType: 'PRACTICE', weekType: 'ALL' },
        { dayOfWeek: 4, slotNumber: 4, room: '305-IT', building: 'Главный корпус', classType: 'LAB', weekType: 'NUMERATOR' },
        { dayOfWeek: 5, slotNumber: 1, room: '214-IT', building: 'Главный корпус', classType: 'LECTURE', weekType: 'ALL' },
        { dayOfWeek: 5, slotNumber: 2, room: '214-IT', building: 'Главный корпус', classType: 'LAB', weekType: 'ALL' },
        { dayOfWeek: 6, slotNumber: 1, room: '305-IT', building: 'Главный корпус', classType: 'PRACTICE', weekType: 'ALL' },
      ];

      // Prioritize sem1 streams first, then sem2
      const sem1 = activeStreams.filter((s) => s.semester === 1);
      const sem2 = activeStreams.filter((s) => s.semester === 2);
      const orderedStreams = [...sem1, ...sem2];

      let createdCount = 0;
      for (let i = 0; i < weekPlan.length; i++) {
        const plan = weekPlan[i];
        const stream = orderedStreams[i % orderedStreams.length];
        const times = resolveSlotTime(timeSlots, plan.slotNumber);
        await prisma.schedule.create({
          data: {
            streamId: stream.id,
            dayOfWeek: plan.dayOfWeek,
            pairNumber: plan.slotNumber,
            startTime: times.start,
            endTime: times.end,
            building: plan.building,
            room: plan.room,
            classType: plan.classType,
            weekType: plan.weekType,
            status: ScheduleStatus.APPROVED,
            approvedBy: user.id,
          },
        });
        createdCount++;
      }

      // Sync all remaining schedules in DB to match the configured time slots too
      for (const ts of timeSlots) {
        await prisma.schedule.updateMany({
          where: { pairNumber: ts.slot },
          data: { startTime: ts.start, endTime: ts.end },
        });
      }

      await cacheDel('schedule:', true);

      return NextResponse.json({
        ok: true,
        teacherName: teacher.fullName,
        streamsCount: activeStreams.length,
        schedulesCreated: createdCount,
      });
    }

    return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 });
  } catch (err) {
    console.error('[Tarification JSON POST]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Ошибка сохранения тарификации' },
      { status: 400 }
    );
  }
}
