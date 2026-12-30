import crypto from 'node:crypto';
import { ControlForm, OrderType, StudentStatus, UserRole } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { formatAuditActorLabel, isSecondaryLinkedAccount } from '@/lib/person-identity';
import { compareKzRu } from '@/lib/kz-sort';
import { calculateStatementRowScores } from '@/lib/grading';
import { cleanSubjectDisplayName } from '@/lib/labels';
import {
  formatPracticeControlLabel,
  formatPracticeDateRange,
  formatPracticeDisplayTitle,
  isMixedPracticeControl,
} from '@/lib/practices';
import { prisma } from '@/lib/prisma';
import { sanitizeVerificationCode } from '@/lib/seo';
import { evaluateGroupEligibility } from '@/lib/subgroups';
import {
  ensureDefaultPeSubgroupRule,
  getPeSubgroupThreshold,
  PE_SUBGROUP_THRESHOLD_KEY,
} from '@/lib/subgroups-db';
import { getConfiguredTimeSlots } from '@/lib/time-slots';

const TRANSLIT_MAP: Record<string, string> = {
  а: 'a', ә: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ё: 'e',
  ж: 'zh', з: 'z', и: 'i', і: 'i', й: 'y', к: 'k', қ: 'k', л: 'l', м: 'm',
  н: 'n', ң: 'n', о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
  ұ: 'u', ү: 'u', ф: 'f', х: 'h', һ: 'h', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'sh', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

function translit(input: string): string {
  return input
    .toLowerCase()
    .split('')
    .map((ch) => TRANSLIT_MAP[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]/g, '');
}

function suggestLoginFromFullName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const last = translit(parts[0] || 'teacher');
  const firstInitial = parts[1] ? translit(parts[1]).slice(0, 1) : 't';
  return `${last || 'teacher'}.${firstInitial || 't'}`;
}

interface HrMeta {
  position?: string;
  category?: string;
  hrStatus?: 'WORKING' | 'VACATION' | 'FIRED';
  lastLoginAt?: string;
  hrOrderNo?: string;
  hrEffectiveDate?: string;
}

function extractHrMeta(widgetConfigJson: unknown, isActive: boolean, role: UserRole): HrMeta {
  const obj =
    widgetConfigJson && typeof widgetConfigJson === 'object' && !Array.isArray(widgetConfigJson)
      ? (widgetConfigJson as Record<string, unknown>)
      : {};
  const raw =
    obj.hrMeta && typeof obj.hrMeta === 'object' && !Array.isArray(obj.hrMeta)
      ? (obj.hrMeta as Record<string, unknown>)
      : {};
  const defaultPos =
    role === 'DIRECTOR'
      ? 'Директор'
      : role === 'DEPT_HEAD'
      ? 'Зав. отделением'
      : role === 'REGISTRAR'
      ? 'Офис-регистратор'
      : role === 'DISPATCHER'
      ? 'Диспетчер'
      : 'Преподаватель';
  const hrStatus =
    raw.hrStatus === 'VACATION' || raw.hrStatus === 'FIRED' || raw.hrStatus === 'WORKING'
      ? raw.hrStatus
      : isActive
      ? 'WORKING'
      : 'FIRED';
  return {
    position: typeof raw.position === 'string' && raw.position ? raw.position : defaultPos,
    category: typeof raw.category === 'string' && raw.category ? raw.category : 'Педагог',
    hrStatus,
    lastLoginAt: typeof obj.lastLoginAt === 'string' ? obj.lastLoginAt : undefined,
    hrOrderNo: typeof raw.hrOrderNo === 'string' ? raw.hrOrderNo : undefined,
    hrEffectiveDate: typeof raw.hrEffectiveDate === 'string' ? raw.hrEffectiveDate : undefined,
  };
}

function mergeWidgetConfig(existing: unknown, patch: Record<string, unknown>): Record<string, unknown> {
  const base =
    existing && typeof existing === 'object' && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : {};
  return { ...base, ...patch };
}

const DEFAULT_ROLE_MATRIX: Record<string, Record<string, boolean>> = {
  hire_fire_staff: { DIRECTOR: true, DEPT_HEAD: false, REGISTRAR: false, DISPATCHER: false, TEACHER: false },
  transfer_hours: { DIRECTOR: false, DEPT_HEAD: true, REGISTRAR: false, DISPATCHER: true, TEACHER: false },
  reset_passwords: { DIRECTOR: false, DEPT_HEAD: false, REGISTRAR: true, DISPATCHER: false, TEACHER: false },
  student_orders: { DIRECTOR: false, DEPT_HEAD: false, REGISTRAR: true, DISPATCHER: false, TEACHER: false },
  edit_schedule: { DIRECTOR: false, DEPT_HEAD: false, REGISTRAR: false, DISPATCHER: true, TEACHER: false },
  grade_students: { DIRECTOR: false, DEPT_HEAD: false, REGISTRAR: false, DISPATCHER: false, TEACHER: true },
  unlock_grades: { DIRECTOR: false, DEPT_HEAD: true, REGISTRAR: false, DISPATCHER: false, TEACHER: false },
  approve_statements: { DIRECTOR: false, DEPT_HEAD: true, REGISTRAR: false, DISPATCHER: false, TEACHER: false },
  delete_statements: { DIRECTOR: false, DEPT_HEAD: false, REGISTRAR: false, DISPATCHER: false, TEACHER: false },
  view_finance: { DIRECTOR: true, DEPT_HEAD: true, REGISTRAR: true, DISPATCHER: false, TEACHER: false },
};

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const [
    staffRaw,
    groupsRaw,
    specialties,
    departments,
    subjectsRaw,
    streamsRaw,
    studentsRaw,
    allUsersRaw,
    auditLogs,
    settingsRaw,
    timeSlots,
    allSchedules,
    practicesRaw,
  ] = await Promise.all([
    prisma.user.findMany({
      where: {
        role: { in: ['TEACHER', 'CURATOR', 'DEPT_HEAD', 'DISPATCHER', 'REGISTRAR', 'DIRECTOR'] },
      },
      select: {
        id: true,
        fullName: true,
        login: true,
        email: true,
        phone: true,
        iin: true,
        role: true,
        isActive: true,
        widgetConfigJson: true,
        curatedGroups: { select: { id: true, name: true } },
        teachingStreams: {
          where: { isArchived: false },
          select: {
            id: true,
            semester: true,
            academicYear: true,
            isPractice: true,
            customHoursTotal: true,
            subject: { select: { hoursTotal: true, nameRu: true } },
            group: { select: { id: true, name: true } },
          },
        },
        _count: { select: { teachingStreams: true } },
      },
      orderBy: { fullName: 'asc' },
    }),
    prisma.group.findMany({
      include: {
        specialty: { select: { id: true, code: true, nameRu: true, departmentId: true } },
        curator: { select: { id: true, fullName: true } },
        _count: { select: { students: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.specialty.findMany({
      select: { id: true, code: true, nameRu: true, departmentId: true },
      orderBy: { nameRu: 'asc' },
    }),
    prisma.department.findMany({
      select: { id: true, code: true, nameRu: true, nameKk: true },
      orderBy: { nameRu: 'asc' },
    }),
    prisma.subject.findMany({
      include: { _count: { select: { streams: true } } },
      orderBy: { nameRu: 'asc' },
    }),
    prisma.stream.findMany({
      where: { isArchived: false },
      include: {
        subject: { select: { id: true, code: true, nameRu: true, nameKk: true, hoursTotal: true, controlForm: true } },
        group: { select: { id: true, name: true, course: true, language: true } },
        teacher: { select: { id: true, fullName: true, login: true } },
        schedules: { select: { dayOfWeek: true, pairNumber: true } },
        statements: {
          select: {
            id: true,
            number: true,
            type: true,
            status: true,
            rows: { select: { courseworkScore: true, finalScore: true } },
          },
        },
        _count: { select: { statements: true, grades: true, schedules: true } },
      },
      orderBy: [{ group: { name: 'asc' } }, { subject: { nameRu: 'asc' } }],
    }),
    prisma.student.findMany({
      include: {
        user: { select: { id: true, fullName: true, iin: true, login: true, isActive: true } },
        group: { select: { id: true, name: true } },
      },
      orderBy: [{ status: 'asc' }, { user: { fullName: 'asc' } }],
    }),
    prisma.user.findMany({
      select: {
        id: true,
        iin: true,
        login: true,
        email: true,
        role: true,
        fullName: true,
        isActive: true,
        updatedAt: true,
        widgetConfigJson: true,
        studentProfile: { select: { group: { select: { name: true } } } },
      },
      orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
    }),
    prisma.auditLog.findMany({
      include: {
        actor: { select: { fullName: true } },
        approver: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    }),
    prisma.systemSetting.findMany({ orderBy: { key: 'asc' } }),
    getConfiguredTimeSlots(prisma),
    prisma.schedule.findMany({
      select: { dayOfWeek: true, pairNumber: true, stream: { select: { teacherId: true } } },
    }),
    prisma.practiceRecord.findMany({
      include: {
        group: { select: { id: true, name: true, course: true, language: true } },
        teacher: { select: { id: true, fullName: true } },
      },
      orderBy: [{ group: { name: 'asc' } }, { semester: 'asc' }, { moduleNum: 'asc' }],
    }),
  ]);

  const settingsMap: Record<string, string> = {};
  for (const s of settingsRaw) settingsMap[s.key] = s.value;

  const hoursPerRate = Math.max(1, Number(settingsMap.hours_per_rate || 720));
  const peSubgroupMinStudents = await getPeSubgroupThreshold();

  // Teacher schedule occupancy map for conflict checks when transferring hours
  const teacherSlotsMap = new Map<string, string[]>();
  for (const sc of allSchedules) {
    const tid = sc.stream.teacherId;
    const key = `${sc.dayOfWeek}:${sc.pairNumber}`;
    if (!teacherSlotsMap.has(tid)) teacherSlotsMap.set(tid, []);
    const arr = teacherSlotsMap.get(tid)!;
    if (!arr.includes(key)) arr.push(key);
  }

  const teachers = [...staffRaw]
    .filter((t) => !isSecondaryLinkedAccount(t.widgetConfigJson))
    .sort((a, b) => compareKzRu(a.fullName, b.fullName))
    .map((t) => {
    const hr = extractHrMeta(t.widgetConfigJson, t.isActive, t.role);
    // Practice hours are displayed on a separate "Практика" line and NOT added to rate (ставка) per Б-37!
    const annualHours = t.teachingStreams
      .filter((st) => !st.isPractice)
      .reduce((acc, st) => acc + (st.customHoursTotal ?? st.subject.hoursTotal ?? 0), 0);
    const practiceHours = t.teachingStreams
      .filter((st) => st.isPractice)
      .reduce((acc, st) => acc + (st.customHoursTotal ?? st.subject.hoursTotal ?? 0), 0);
    const rate = Math.round((annualHours / hoursPerRate) * 100) / 100;
    return {
      id: t.id,
      fullName: t.fullName,
      login: t.login,
      email: t.email,
      phone: t.phone,
      iin: t.iin,
      role: t.role,
      isActive: t.isActive,
      position: hr.position || 'Преподаватель',
      category: hr.category || 'Педагог',
      hrStatus: hr.hrStatus || (t.isActive ? 'WORKING' : 'FIRED'),
      hrOrderNo: hr.hrOrderNo || '',
      hrEffectiveDate: hr.hrEffectiveDate || '',
      annualHours,
      practiceHours,
      rate,
      curatedGroups: t.curatedGroups,
      scheduleSlots: teacherSlotsMap.get(t.id) || [],
      _count: t._count,
    };
  });

  const practices = practicesRaw.map((p) => {
    const lang = (p.group.language || 'ru') as 'kk' | 'ru';
    const disp = formatPracticeDisplayTitle({
      titleKk: p.titleKk,
      titleRu: p.titleRu,
      moduleNum: p.moduleNum,
      kind: p.kind,
      roCodesText: p.roCodesText,
      groupLanguage: lang,
    });
    return {
      id: p.id,
      code: p.code,
      kind: p.kind,
      groupId: p.groupId,
      groupName: p.group.name,
      groupLanguage: lang,
      semester: p.semester,
      moduleNum: p.moduleNum,
      moduleCode: disp.moduleCode,
      title: disp.title,
      roLabel: disp.roLabel,
      hoursTotal: p.hoursTotal,
      controlRaw: p.controlRaw,
      controlLabel: formatPracticeControlLabel(p.controlRaw, lang),
      isMixedControl: isMixedPracticeControl(p.controlRaw),
      dateRange: formatPracticeDateRange({
        startDate: p.startDate,
        endDate: p.endDate,
        dateAccuracy: p.dateAccuracy,
      }),
      teacherId: p.teacherId,
      teacherName: p.teacher?.fullName || null,
      streamId: p.streamId,
    };
  });

  const subjects = subjectsRaw.map((s) => ({
    ...s,
    displayName: cleanSubjectDisplayName(s.nameRu),
  }));

  const streams = streamsRaw.map((st) => {
    const courseworkGradesCount = st.statements.reduce(
      (acc, stm) => acc + stm.rows.filter((r) => r.courseworkScore !== null).length,
      0
    );
    const effectiveHours = st.customHoursTotal ?? st.subject.hoursTotal;
    const rawName = st.group.language === 'kk'
      ? st.customTitleKk || st.subject.nameKk || st.subject.nameRu
      : st.customTitleRu || st.subject.nameRu;
    return {
      ...st,
      effectiveHours,
      courseworkGradesCount,
      statementsSummary: st.statements.map((stm) => ({
        id: stm.id,
        number: stm.number,
        type: stm.type,
        status: stm.status,
        filledCoursework: stm.rows.filter((r) => r.courseworkScore !== null).length,
        totalRows: stm.rows.length,
      })),
      subject: {
        ...st.subject,
        hoursTotal: effectiveHours,
        displayName: cleanSubjectDisplayName(rawName),
      },
    };
  });

  let rolePermissions = DEFAULT_ROLE_MATRIX;
  try {
    if (settingsMap.role_permissions_matrix_json) {
      rolePermissions = {
        ...DEFAULT_ROLE_MATRIX,
        ...(JSON.parse(settingsMap.role_permissions_matrix_json) as Record<
          string,
          Record<string, boolean>
        >),
      };
    }
  } catch {
    // fallback default
  }

  let supportTickets: Array<{
    id: string;
    number: number;
    category: string;
    description: string;
    allowSupportLogin: boolean;
    status: string;
    createdAt: string;
    createdBy: string;
  }> = [];
  try {
    if (settingsMap.support_tickets_json) {
      supportTickets = JSON.parse(settingsMap.support_tickets_json);
    }
  } catch {
    supportTickets = [];
  }

  return NextResponse.json({
    hoursPerRate,
    peSubgroupMinStudents,
    teachers,
    groups: groupsRaw.map((g) => {
      const elig = evaluateGroupEligibility({
        groupName: g.name,
        activeStudentCount: g._count.students,
        rule: {
          groupPrefix: 'М',
          excludePrefixes: ['К'],
          minStudentsExclusive: peSubgroupMinStudents,
        },
      });
      return {
        id: g.id,
        name: g.name,
        course: g.course,
        language: g.language,
        specialtyId: g.specialtyId,
        specialtyName: g.specialty.nameRu,
        curatorId: g.curatorId,
        curatorName: g.curator?.fullName || null,
        activeStudents: g._count.students,
        isCommercial: elig.status === 'EXCLUDED_PREFIX',
        allowPeSubgroups: elig.shouldSplit,
        peSubgroupStatus: elig.status,
        departmentId: g.specialty.departmentId,
      };
    }),
    specialties,
    departments,
    subjects,
    streams,
    practices,
    students: [...studentsRaw]
      .sort((a, b) => compareKzRu(a.user.fullName, b.user.fullName))
      .map((s) => ({
      id: s.id,
      userId: s.user.id,
      fullName: s.user.fullName,
      iin: s.user.iin,
      login: s.user.login,
      groupId: s.group.id,
      groupName: s.group.name,
      course: s.course,
      fundingType: s.fundingType,
      status: s.status,
      tuitionDebt: s.tuitionDebt,
    })),
    accounts: allUsersRaw.map((u) => {
      const hr = extractHrMeta(u.widgetConfigJson, u.isActive, u.role);
      return {
        id: u.id,
        fullName: u.fullName,
        login: u.login,
        iin: u.iin,
        email: u.email,
        role: u.role,
        groupName: u.studentProfile?.group?.name || null,
        isActive: u.isActive,
        lastLoginAt: hr.lastLoginAt || null,
      };
    }),
    auditLogs: auditLogs.map((a) => ({
      id: a.id,
      entityType: a.entityType,
      entityId: a.entityId,
      action: a.action,
      reason: a.reason,
      documentRef: a.documentRef,
      oldValueJson: a.oldValueJson,
      newValueJson: a.newValueJson,
      createdAt: a.createdAt.toISOString(),
      actorName: a.actor.fullName,
      approverName: a.approver?.fullName || null,
    })),
    settings: settingsMap,
    rolePermissions,
    supportTickets,
    timeSlots,
  });
}

const collegeActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('ADD_TEACHER'),
    fullName: z.string().trim().min(3, 'Введите ФИО сотрудника'),
    login: z.string().trim().optional(),
    email: z.string().trim().optional(),
    phone: z.string().trim().optional(),
    iin: z.string().trim().optional(),
    position: z.string().trim().optional(),
    category: z.string().trim().optional(),
    role: z.enum(['TEACHER', 'DEPT_HEAD', 'DISPATCHER', 'REGISTRAR', 'DIRECTOR']).default('TEACHER'),
    password: z.string().min(6).default('Etec2026!'),
  }),
  z.object({
    action: z.literal('UPDATE_EMPLOYEE_HR'),
    userId: z.string().min(1),
    position: z.string().trim().min(2),
    category: z.string().trim().min(2),
    orderNo: z.string().trim().optional(),
    effectiveDate: z.string().trim().optional(),
  }),
  z.object({
    action: z.literal('SET_EMPLOYEE_STATUS'),
    userId: z.string().min(1),
    hrStatus: z.enum(['WORKING', 'VACATION', 'FIRED']),
    orderNo: z.string().trim().optional(),
    effectiveDate: z.string().trim().optional(),
    curatorReassignments: z.array(z.object({ groupId: z.string(), newCuratorId: z.string().nullable() })).optional(),
  }),
  z.object({
    action: z.literal('TRANSFER_HOURS'),
    fromTeacherId: z.string().min(1),
    toTeacherId: z.string().min(1),
    streamIds: z.array(z.string().min(1)).min(1, 'Выберите хотя бы один предмет'),
    orderNo: z.string().trim().optional(),
    effectiveDate: z.string().trim().optional(),
  }),
  z.object({
    action: z.literal('ASSIGN_STREAM'),
    teacherId: z.string().min(1, 'Выберите преподавателя'),
    groupId: z.string().min(1, 'Выберите группу'),
    subjectId: z.string().optional(),
    newSubjectName: z.string().trim().optional(),
    newSubjectNameKk: z.string().trim().optional(),
    hoursTotal: z.number().int().min(1).max(1000).default(72),
    controlForm: z.enum(['EXAM', 'DIFF_CREDIT', 'PRACTICE']).default('DIFF_CREDIT'),
    subgroup: z.number().int().min(0).max(2).default(0),
    semester: z.number().int().min(1).max(2).default(1),
    academicYear: z.string().regex(/^\d{4}-\d{4}$/).default('2026-2027'),
  }),
  z.object({
    action: z.literal('UPDATE_STREAM'),
    streamId: z.string().min(1),
    teacherId: z.string().min(1).optional(),
    groupId: z.string().min(1).optional(),
    subgroup: z.number().int().min(0).max(2).optional(),
    semester: z.number().int().min(1).max(2).optional(),
    academicYear: z.string().regex(/^\d{4}-\d{4}$/).optional(),
    subjectNameRu: z.string().trim().min(2).optional(),
    subjectNameKk: z.string().trim().min(2).optional(),
  }),
  z.object({
    action: z.literal('DELETE_STREAM'),
    streamId: z.string().min(1),
    force: z.boolean().default(false),
  }),
  z.object({
    action: z.literal('SET_COURSEWORK'),
    streamId: z.string().min(1, 'Выберите предмет'),
    courseworkHours: z.number().int().min(1, 'Укажите часы курсовой (минимум 1)').max(500),
    labelRu: z.string().trim().max(80).optional(),
    labelKk: z.string().trim().max(80).optional(),
    labelEn: z.string().trim().max(80).optional(),
  }),
  z.object({
    action: z.literal('REMOVE_COURSEWORK'),
    streamId: z.string().min(1),
    reason: z.string().trim().optional(),
  }),
  z.object({
    action: z.literal('OPEN_COURSEWORK_GRADING'),
    streamId: z.string().min(1),
  }),
  z.object({
    action: z.literal('CREATE_SUBJECT'),
    nameRu: z.string().trim().min(2, 'Введите название предмета'),
    nameKk: z.string().trim().optional(),
    hoursTotal: z.number().int().min(1).max(1000).default(72),
    credits: z.number().int().min(1).max(30).default(3),
    controlForm: z.enum(['EXAM', 'DIFF_CREDIT', 'PRACTICE']).default('DIFF_CREDIT'),
  }),
  z.object({
    action: z.literal('UPDATE_SUBJECT'),
    subjectId: z.string().min(1),
    nameRu: z.string().trim().min(2, 'Введите название предмета'),
    nameKk: z.string().trim().optional(),
    hoursTotal: z.number().int().min(1).max(1000).optional(),
    controlForm: z.enum(['EXAM', 'DIFF_CREDIT', 'PRACTICE']).optional(),
  }),
  z.object({
    action: z.literal('DELETE_SUBJECT'),
    subjectId: z.string().min(1),
    force: z.boolean().default(false),
  }),
  z.object({
    action: z.literal('STUDENT_BULK_ORDER'),
    studentIds: z.array(z.string().min(1)).min(1, 'Отметьте хотя бы одного студента'),
    orderAction: z.enum(['GROUP_TRANSFER', 'COURSE_TRANSFER', 'ACADEMIC_LEAVE', 'EXPULSION', 'REINSTATEMENT']),
    targetGroupId: z.string().optional(),
    orderNo: z.string().trim().min(1, 'Укажите номер приказа'),
    orderDate: z.string().trim().optional(),
  }),
  z.object({
    action: z.literal('UPDATE_GROUP_CURATOR'),
    groupId: z.string().min(1),
    curatorId: z.string().nullable(),
  }),
  z.object({
    action: z.literal('PROMOTE_OR_GRADUATE_GROUP'),
    groupId: z.string().min(1),
    mode: z.enum(['PROMOTE', 'GRADUATE']),
  }),
  z.object({
    action: z.literal('CREATE_GROUP'),
    name: z.string().trim().min(3, 'Введите код группы (например МПО 9-26-1)'),
    specialtyId: z.string().optional(),
    course: z.number().int().min(1).max(4).default(1),
  }),
  z.object({
    action: z.literal('BULK_ACCOUNTS'),
    userIds: z.array(z.string().min(1)).min(1, 'Выберите хотя бы одну учётную запись'),
    accountAction: z.enum(['RESET_PASSWORD', 'LOGOUT_ALL', 'OPEN_ACCESS', 'CLOSE_ACCESS']),
    newPassword: z.string().min(6).default('Etec2026!'),
  }),
  z.object({
    action: z.literal('SAVE_ROLE_PERMISSIONS'),
    matrix: z.record(z.string(), z.record(z.string(), z.boolean())),
  }),
  z.object({
    action: z.literal('SAVE_COLLEGE_SETTINGS'),
    settings: z.record(z.string(), z.string()),
  }),
  z.object({
    action: z.literal('ADD_DEPARTMENT'),
    nameRu: z.string().trim().min(3, 'Введите название отделения'),
  }),
  z.object({
    action: z.literal('CREATE_SUPPORT_TICKET'),
    category: z.string().trim().min(2),
    description: z.string().trim().min(3, 'Опишите проблему'),
    allowSupportLogin: z.boolean().default(false),
  }),
]);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = collegeActionSchema.parse(await req.json());

    if (parsed.action === 'ADD_TEACHER') {
      const baseLogin = (parsed.login || '').trim().toLowerCase() || suggestLoginFromFullName(parsed.fullName);
      let candidateLogin = baseLogin;
      let suffix = 1;
      while (await prisma.user.findUnique({ where: { login: candidateLogin }, select: { id: true } })) {
        suffix++;
        candidateLogin = `${baseLogin}${suffix}`;
      }

      const rawIin = (parsed.iin || '').replace(/\D/g, '');
      let finalIin = rawIin.length === 12 ? rawIin : '';
      if (!finalIin) {
        for (let attempt = 0; attempt < 10; attempt++) {
          const rnd = `88${String(parseInt(crypto.randomBytes(5).toString('hex'), 16) % 10000000000).padStart(10, '0')}`;
          const exists = await prisma.user.findUnique({ where: { iin: rnd }, select: { id: true } });
          if (!exists) {
            finalIin = rnd;
            break;
          }
        }
      }

      let finalEmail = (parsed.email || '').trim().toLowerCase() || `${candidateLogin}@etec.edu.kz`;
      if (await prisma.user.findUnique({ where: { email: finalEmail }, select: { id: true } })) {
        finalEmail = `${candidateLogin}.${crypto.randomBytes(2).toString('hex')}@etec.edu.kz`;
      }

      const passwordHash = await hashPassword(parsed.password);
      const created = await prisma.user.create({
        data: {
          iin: finalIin,
          login: candidateLogin,
          email: finalEmail,
          phone: parsed.phone || null,
          fullName: parsed.fullName,
          role: parsed.role as UserRole,
          passwordHash,
          isActive: true,
          widgetConfigJson: {
            mustChangePassword: true,
            hrMeta: {
              position: parsed.position || 'Преподаватель',
              category: parsed.category || 'Педагог',
              hrStatus: 'WORKING',
            },
          },
        },
        select: { id: true, fullName: true, login: true, email: true, role: true },
      });

      await prisma.auditLog.create({
        data: {
          entityType: 'EMPLOYEE',
          entityId: created.id,
          action: `Принят сотрудник: ${created.fullName} (${parsed.position || 'Преподаватель'})`,
          actorId: user.id,
          reason: `Логин: ${created.login}`,
        },
      });

      return NextResponse.json(
        {
          ok: true,
          teacher: created,
          initialPassword: parsed.password,
          message: `Сотрудник ${created.fullName} принят. Логин: ${created.login}, стартовый пароль: ${parsed.password}.`,
        },
        { status: 201 }
      );
    }

    if (parsed.action === 'UPDATE_EMPLOYEE_HR') {
      const emp = await prisma.user.findUnique({
        where: { id: parsed.userId },
        select: { id: true, fullName: true, isActive: true, role: true, widgetConfigJson: true },
      });
      if (!emp) return NextResponse.json({ error: 'Сотрудник не найден' }, { status: 404 });
      const prev = extractHrMeta(emp.widgetConfigJson, emp.isActive, emp.role);
      const nextCfg = mergeWidgetConfig(emp.widgetConfigJson, {
        hrMeta: {
          ...prev,
          position: parsed.position,
          category: parsed.category,
          hrOrderNo: parsed.orderNo || prev.hrOrderNo,
          hrEffectiveDate: parsed.effectiveDate || prev.hrEffectiveDate,
        },
      });
      await prisma.user.update({ where: { id: emp.id }, data: { widgetConfigJson: nextCfg as object } });
      await prisma.auditLog.create({
        data: {
          entityType: 'EMPLOYEE',
          entityId: emp.id,
          action: `${emp.fullName} • Категория: ${prev.category} → ${parsed.category}, должность: ${parsed.position}`,
          actorId: user.id,
          documentRef: parsed.orderNo || null,
          reason: parsed.effectiveDate ? `Действует с ${parsed.effectiveDate}` : null,
        },
      });
      return NextResponse.json({ ok: true, message: `Должность и категория для ${emp.fullName} обновлены.` });
    }

    if (parsed.action === 'SET_EMPLOYEE_STATUS') {
      const emp = await prisma.user.findUnique({
        where: { id: parsed.userId },
        select: { id: true, fullName: true, isActive: true, role: true, widgetConfigJson: true },
      });
      if (!emp) return NextResponse.json({ error: 'Сотрудник не найден' }, { status: 404 });
      const prev = extractHrMeta(emp.widgetConfigJson, emp.isActive, emp.role);
      const statusLabels = { WORKING: 'Работает', VACATION: 'В отпуске', FIRED: 'Уволен' };
      const nextActive = parsed.hrStatus !== 'FIRED';

      await prisma.$transaction(async (tx) => {
        if (parsed.curatorReassignments?.length) {
          for (const cr of parsed.curatorReassignments) {
            await tx.group.update({
              where: { id: cr.groupId },
              data: { curatorId: cr.newCuratorId || null },
            });
          }
        }
        const nextCfg = mergeWidgetConfig(emp.widgetConfigJson, {
          hrMeta: {
            ...prev,
            hrStatus: parsed.hrStatus,
            hrOrderNo: parsed.orderNo || prev.hrOrderNo,
            hrEffectiveDate: parsed.effectiveDate || prev.hrEffectiveDate,
          },
        });
        await tx.user.update({
          where: { id: emp.id },
          data: { isActive: nextActive, widgetConfigJson: nextCfg as object },
        });
        await tx.auditLog.create({
          data: {
            entityType: 'EMPLOYEE',
            entityId: emp.id,
            action: `${emp.fullName} • Статус: ${statusLabels[prev.hrStatus || 'WORKING']} → ${statusLabels[parsed.hrStatus]}`,
            actorId: user.id,
            documentRef: parsed.orderNo || null,
            reason: parsed.effectiveDate ? `Дата: ${parsed.effectiveDate}` : null,
          },
        });
      });

      return NextResponse.json({
        ok: true,
        message: `Статус сотрудника ${emp.fullName}: ${statusLabels[parsed.hrStatus]}.`,
      });
    }

    if (parsed.action === 'TRANSFER_HOURS') {
      if (parsed.fromTeacherId === parsed.toTeacherId) {
        return NextResponse.json({ error: 'Выберите другого преподавателя для передачи часов' }, { status: 400 });
      }
      const [fromT, toT, targetStreams] = await Promise.all([
        prisma.user.findUnique({ where: { id: parsed.fromTeacherId }, select: { id: true, fullName: true } }),
        prisma.user.findUnique({ where: { id: parsed.toTeacherId }, select: { id: true, fullName: true } }),
        prisma.stream.findMany({
          where: { id: { in: parsed.streamIds } },
          include: { subject: { select: { nameRu: true, hoursTotal: true } }, group: { select: { name: true } } },
        }),
      ]);
      if (!fromT || !toT) return NextResponse.json({ error: 'Преподаватель не найден' }, { status: 404 });

      const totalHours = targetStreams.reduce((a, s) => a + (s.subject.hoursTotal || 0), 0);
      await prisma.$transaction(async (tx) => {
        await tx.stream.updateMany({
          where: { id: { in: parsed.streamIds } },
          data: { teacherId: toT.id },
        });
        const subjPreview = targetStreams
          .slice(0, 3)
          .map((s) => `«${cleanSubjectDisplayName(s.subject.nameRu)}» (${s.group.name})`)
          .join(', ');
        await tx.auditLog.create({
          data: {
            entityType: 'STREAM_TRANSFER',
            entityId: toT.id,
            action: `${toT.fullName} получил ${targetStreams.length} предм. (${totalHours} ч): ${subjPreview} от ${fromT.fullName}`,
            actorId: user.id,
            documentRef: parsed.orderNo || null,
            reason: parsed.effectiveDate ? `С даты ${parsed.effectiveDate}` : null,
          },
        });
      });

      return NextResponse.json({
        ok: true,
        message: `Передано ${targetStreams.length} предм. (${totalHours} ч) от ${fromT.fullName} → ${toT.fullName}.`,
      });
    }

    if (parsed.action === 'ASSIGN_STREAM') {
      const [teacher, group] = await Promise.all([
        prisma.user.findUnique({ where: { id: parsed.teacherId }, select: { id: true, fullName: true } }),
        prisma.group.findUnique({
          where: { id: parsed.groupId },
          include: {
            specialty: { select: { departmentId: true } },
            _count: { select: { students: { where: { status: 'ACTIVE' } } } },
          },
        }),
      ]);
      if (!teacher) return NextResponse.json({ error: 'Преподаватель не найден' }, { status: 404 });
      if (!group) return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });

      let targetSubjectId = parsed.subjectId || '';
      let targetSubjectName = '';

      if (!targetSubjectId) {
        const newName = (parsed.newSubjectName || '').trim();
        if (newName.length < 2) {
          return NextResponse.json(
            { error: 'Выберите существующий предмет или введите название нового предмета' },
            { status: 400 }
          );
        }
        const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
        const subj = await prisma.subject.create({
          data: {
            departmentId: group.specialty.departmentId,
            code: `ADM-${rand}`,
            nameRu: newName,
            nameKk: (parsed.newSubjectNameKk || '').trim() || newName,
            nameEn: newName,
            hoursTotal: parsed.hoursTotal,
            credits: Math.max(1, Math.round(parsed.hoursTotal / 24)),
            controlForm: parsed.controlForm as ControlForm,
          },
        });
        targetSubjectId = subj.id;
        targetSubjectName = subj.nameRu;
      } else {
        const existingSubj = await prisma.subject.findUnique({
          where: { id: targetSubjectId },
          select: { id: true, nameRu: true },
        });
        if (!existingSubj) {
          return NextResponse.json({ error: 'Выбранный предмет не найден' }, { status: 404 });
        }
        targetSubjectName = existingSubj.nameRu;
      }

      const peThreshold = await getPeSubgroupThreshold();
      const elig = evaluateGroupEligibility({
        groupName: group.name,
        activeStudentCount: group._count.students,
        rule: {
          groupPrefix: 'М',
          excludePrefixes: ['К'],
          minStudentsExclusive: peThreshold,
        },
      });
      const effectiveSubgroup = elig.shouldSplit ? parsed.subgroup : 0;

      const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
      const streamCode = `ADM-${group.name.replace(/\s+/g, '')}-${rand}`;
      const stream = await prisma.stream.create({
        data: {
          code: streamCode,
          subjectId: targetSubjectId,
          groupId: group.id,
          teacherId: teacher.id,
          subgroup: effectiveSubgroup,
          semester: parsed.semester,
          academicYear: parsed.academicYear,
        },
      });

      await prisma.auditLog.create({
        data: {
          entityType: 'STREAM',
          entityId: stream.id,
          action: `Назначен предмет «${targetSubjectName}» (${group.name}) → ${teacher.fullName}`,
          actorId: user.id,
        },
      });

      return NextResponse.json(
        {
          ok: true,
          streamId: stream.id,
          message: `Предмет «${targetSubjectName}» назначен преподавателю ${teacher.fullName} для группы ${group.name}.`,
        },
        { status: 201 }
      );
    }

    if (parsed.action === 'UPDATE_STREAM') {
      const stream = await prisma.stream.findUnique({
        where: { id: parsed.streamId },
        include: { subject: true, group: true },
      });
      if (!stream) return NextResponse.json({ error: 'Поток не найден' }, { status: 404 });

      await prisma.$transaction(async (tx) => {
        if (parsed.subjectNameRu || parsed.subjectNameKk) {
          const refs = await tx.stream.count({ where: { subjectId: stream.subjectId } });
          if (refs <= 1) {
            await tx.subject.update({
              where: { id: stream.subjectId },
              data: {
                ...(parsed.subjectNameRu ? { nameRu: parsed.subjectNameRu } : {}),
                ...(parsed.subjectNameKk
                  ? { nameKk: parsed.subjectNameKk }
                  : parsed.subjectNameRu
                  ? { nameKk: parsed.subjectNameRu }
                  : {}),
              },
            });
          } else {
            const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
            const cloned = await tx.subject.create({
              data: {
                departmentId: stream.subject.departmentId,
                code: `ADM-ED-${rand}`,
                nameRu: parsed.subjectNameRu || stream.subject.nameRu,
                nameKk: parsed.subjectNameKk || parsed.subjectNameRu || stream.subject.nameKk,
                nameEn: parsed.subjectNameRu || stream.subject.nameEn,
                credits: stream.subject.credits,
                hoursTotal: stream.subject.hoursTotal,
                controlForm: stream.subject.controlForm,
              },
            });
            await tx.stream.update({ where: { id: stream.id }, data: { subjectId: cloned.id } });
          }
        }

        const updates: Record<string, unknown> = {};
        if (parsed.teacherId) updates.teacherId = parsed.teacherId;
        if (parsed.groupId) updates.groupId = parsed.groupId;
        if (parsed.subgroup !== undefined) updates.subgroup = parsed.subgroup;
        if (parsed.semester !== undefined) updates.semester = parsed.semester;
        if (parsed.academicYear) updates.academicYear = parsed.academicYear;
        if (Object.keys(updates).length > 0) {
          await tx.stream.update({ where: { id: stream.id }, data: updates });
        }

        await tx.auditLog.create({
          data: {
            entityType: 'STREAM',
            entityId: stream.id,
            action: `Обновлён поток «${parsed.subjectNameRu || stream.subject.nameRu}» (${stream.group.name})`,
            actorId: user.id,
          },
        });
      });

      return NextResponse.json({ ok: true, message: 'Поток и предмет успешно обновлены.' });
    }

    if (parsed.action === 'DELETE_STREAM') {
      const stream = await prisma.stream.findUnique({
        where: { id: parsed.streamId },
        include: {
          subject: { select: { nameRu: true } },
          group: { select: { name: true } },
          _count: { select: { statements: true, grades: true } },
        },
      });
      if (!stream) return NextResponse.json({ error: 'Поток не найден' }, { status: 404 });

      if (!parsed.force && (stream._count.statements > 0 || stream._count.grades > 0)) {
        return NextResponse.json(
          {
            error: `У потока «${stream.subject.nameRu}» (${stream.group.name}) уже есть ведомостей: ${stream._count.statements}, оценок: ${stream._count.grades}. Подтвердите принудительное удаление.`,
            requiresForce: true,
          },
          { status: 409 }
        );
      }

      await prisma.stream.delete({ where: { id: stream.id } });
      await prisma.auditLog.create({
        data: {
          entityType: 'STREAM',
          entityId: stream.id,
          action: `Удалён поток «${stream.subject.nameRu}» (${stream.group.name})`,
          actorId: user.id,
        },
      });
      return NextResponse.json({
        ok: true,
        message: `Поток «${stream.subject.nameRu}» (${stream.group.name}) удалён.`,
      });
    }

    if (parsed.action === 'CREATE_SUBJECT') {
      const firstDept = await prisma.department.findFirst({ select: { id: true } });
      const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
      const subj = await prisma.subject.create({
        data: {
          departmentId: firstDept?.id || null,
          code: `SUBJ-${rand}`,
          nameRu: parsed.nameRu,
          nameKk: (parsed.nameKk || '').trim() || parsed.nameRu,
          nameEn: parsed.nameRu,
          hoursTotal: parsed.hoursTotal,
          credits: parsed.credits,
          controlForm: parsed.controlForm as ControlForm,
        },
      });
      return NextResponse.json(
        { ok: true, subject: subj, message: `Предмет «${subj.nameRu}» добавлен в справочник.` },
        { status: 201 }
      );
    }

    if (parsed.action === 'UPDATE_SUBJECT') {
      const updated = await prisma.subject.update({
        where: { id: parsed.subjectId },
        data: {
          nameRu: parsed.nameRu,
          ...(parsed.nameKk ? { nameKk: parsed.nameKk } : {}),
          ...(parsed.hoursTotal !== undefined ? { hoursTotal: parsed.hoursTotal } : {}),
          ...(parsed.controlForm ? { controlForm: parsed.controlForm as ControlForm } : {}),
        },
      });
      return NextResponse.json({ ok: true, subject: updated, message: `Предмет обновлён: «${updated.nameRu}».` });
    }

    if (parsed.action === 'DELETE_SUBJECT') {
      const subj = await prisma.subject.findUnique({
        where: { id: parsed.subjectId },
        include: { _count: { select: { streams: true } } },
      });
      if (!subj) return NextResponse.json({ error: 'Предмет не найден' }, { status: 404 });
      if (!parsed.force && subj._count.streams > 0) {
        return NextResponse.json(
          {
            error: `Предмет «${subj.nameRu}» используется в ${subj._count.streams} потоках. Подтвердите принудительное удаление.`,
            requiresForce: true,
          },
          { status: 409 }
        );
      }
      await prisma.$transaction(async (tx) => {
        await tx.stream.deleteMany({ where: { subjectId: subj.id } });
        await tx.rupItem.deleteMany({ where: { subjectId: subj.id } });
        await tx.subject.delete({ where: { id: subj.id } });
      });
      return NextResponse.json({ ok: true, message: `Предмет «${subj.nameRu}» удалён.` });
    }

    if (parsed.action === 'STUDENT_BULK_ORDER') {
      const students = await prisma.student.findMany({
        where: { id: { in: parsed.studentIds } },
        include: { user: { select: { fullName: true } }, group: { select: { id: true, name: true } } },
      });
      if (students.length === 0) {
        return NextResponse.json({ error: 'Студенты не найдены' }, { status: 404 });
      }
      if (parsed.orderAction === 'GROUP_TRANSFER' && !parsed.targetGroupId) {
        return NextResponse.json({ error: 'Выберите новую группу для перевода' }, { status: 400 });
      }
      const targetGroup = parsed.targetGroupId
        ? await prisma.group.findUnique({ where: { id: parsed.targetGroupId } })
        : null;

      const uniqueOrderNo = `${parsed.orderNo}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const orderDate = parsed.orderDate ? new Date(parsed.orderDate) : new Date();

      await prisma.$transaction(async (tx) => {
        const existingOrd = await tx.order.findUnique({ where: { number: parsed.orderNo } });
        const order = await tx.order.create({
          data: {
            number: existingOrd ? uniqueOrderNo : parsed.orderNo,
            date: orderDate,
            type: parsed.orderAction as OrderType,
            reason: `Массовый приказ администратора (${students.length} студ.)`,
            createdBy: user.id,
          },
        });

        for (const st of students) {
          const dataPatch: Record<string, unknown> = {};
          let toStatus: StudentStatus | null = null;
          let toCourse: number | null = null;
          let toGroupId: string | null = null;

          if (parsed.orderAction === 'GROUP_TRANSFER' && targetGroup) {
            dataPatch.groupId = targetGroup.id;
            dataPatch.specialtyId = targetGroup.specialtyId;
            dataPatch.course = targetGroup.course;
            toGroupId = targetGroup.id;
            toCourse = targetGroup.course;
          } else if (parsed.orderAction === 'COURSE_TRANSFER') {
            toCourse = Math.min(4, st.course + 1);
            dataPatch.course = toCourse;
          } else if (parsed.orderAction === 'ACADEMIC_LEAVE') {
            toStatus = 'ACADEMIC_LEAVE';
            dataPatch.status = toStatus;
          } else if (parsed.orderAction === 'EXPULSION') {
            toStatus = 'EXPELLED';
            dataPatch.status = toStatus;
          } else if (parsed.orderAction === 'REINSTATEMENT') {
            toStatus = 'ACTIVE';
            dataPatch.status = toStatus;
          }

          await tx.student.update({ where: { id: st.id }, data: dataPatch });
          await tx.orderItem.create({
            data: {
              orderId: order.id,
              studentId: st.id,
              fromGroupId: st.groupId,
              toGroupId,
              fromCourse: st.course,
              toCourse,
              fromStatus: st.status,
              toStatus,
            },
          });
        }

        const actionLabel =
          parsed.orderAction === 'GROUP_TRANSFER'
            ? `Перевод в группу ${targetGroup?.name || ''}`
            : parsed.orderAction === 'COURSE_TRANSFER'
            ? 'Перевод на следующий курс'
            : parsed.orderAction === 'ACADEMIC_LEAVE'
            ? 'Академ. отпуск'
            : parsed.orderAction === 'EXPULSION'
            ? 'Отчисление'
            : 'Восстановление';

        await tx.auditLog.create({
          data: {
            entityType: 'STUDENT_ORDER',
            entityId: order.id,
            action: `${actionLabel} (${students.map((s) => s.user.fullName).slice(0, 3).join(', ')}${students.length > 3 ? ` и ещё ${students.length - 3}` : ''})`,
            actorId: user.id,
            documentRef: parsed.orderNo,
          },
        });
      });

      return NextResponse.json({
        ok: true,
        message: `Приказ № ${parsed.orderNo} проведён для ${students.length} студ.`,
      });
    }

    if (parsed.action === 'UPDATE_GROUP_CURATOR') {
      const grp = await prisma.group.findUnique({ where: { id: parsed.groupId }, select: { id: true, name: true } });
      if (!grp) return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });
      const cur = parsed.curatorId
        ? await prisma.user.findUnique({ where: { id: parsed.curatorId }, select: { id: true, fullName: true } })
        : null;
      await prisma.group.update({
        where: { id: grp.id },
        data: { curatorId: cur?.id || null },
      });
      await prisma.auditLog.create({
        data: {
          entityType: 'GROUP',
          entityId: grp.id,
          action: `Группа ${grp.name} • Куратор: ${cur?.fullName || 'Не назначен'}`,
          actorId: user.id,
        },
      });
      return NextResponse.json({ ok: true, message: `Куратор группы ${grp.name} обновлён.` });
    }

    if (parsed.action === 'PROMOTE_OR_GRADUATE_GROUP') {
      const grp = await prisma.group.findUnique({
        where: { id: parsed.groupId },
        select: { id: true, name: true, course: true },
      });
      if (!grp) return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });

      if (parsed.mode === 'GRADUATE') {
        await prisma.$transaction(async (tx) => {
          await tx.student.updateMany({
            where: { groupId: grp.id, status: 'ACTIVE' },
            data: { status: 'GRADUATED' },
          });
          await tx.auditLog.create({
            data: {
              entityType: 'GROUP',
              entityId: grp.id,
              action: `Выпуск группы ${grp.name} (переведена в выпускники)`,
              actorId: user.id,
            },
          });
        });
        return NextResponse.json({ ok: true, message: `Группа ${grp.name} выпущена.` });
      }

      const nextCourse = Math.min(4, grp.course + 1);
      await prisma.$transaction(async (tx) => {
        await tx.group.update({ where: { id: grp.id }, data: { course: nextCourse } });
        await tx.student.updateMany({
          where: { groupId: grp.id, status: 'ACTIVE' },
          data: { course: nextCourse },
        });
        await tx.auditLog.create({
          data: {
            entityType: 'GROUP',
            entityId: grp.id,
            action: `Группа ${grp.name} переведена: ${grp.course} курс → ${nextCourse} курс`,
            actorId: user.id,
          },
        });
      });
      return NextResponse.json({ ok: true, message: `Группа ${grp.name} переведена на ${nextCourse} курс.` });
    }

    if (parsed.action === 'CREATE_GROUP') {
      const spec = parsed.specialtyId
        ? await prisma.specialty.findUnique({ where: { id: parsed.specialtyId } })
        : await prisma.specialty.findFirst();
      if (!spec) return NextResponse.json({ error: 'Специальность не найдена' }, { status: 404 });
      const lang = /-1\s*$/.test(parsed.name.trim()) ? 'kk' : 'ru';
      const created = await prisma.group.create({
        data: {
          name: parsed.name.trim(),
          specialtyId: spec.id,
          course: parsed.course,
          admissionYear: new Date().getFullYear(),
          language: lang,
        },
      });
      await prisma.auditLog.create({
        data: {
          entityType: 'GROUP',
          entityId: created.id,
          action: `Создана новая группа ${created.name} (${spec.nameRu})`,
          actorId: user.id,
        },
      });
      return NextResponse.json({ ok: true, group: created, message: `Группа ${created.name} создана.` }, { status: 201 });
    }

    if (parsed.action === 'BULK_ACCOUNTS') {
      const targets = await prisma.user.findMany({
        where: { id: { in: parsed.userIds } },
        select: { id: true, fullName: true, login: true, widgetConfigJson: true },
      });
      if (parsed.accountAction === 'RESET_PASSWORD') {
        const hash = await hashPassword(parsed.newPassword);
        for (const t of targets) {
          const nextCfg = mergeWidgetConfig(t.widgetConfigJson, { mustChangePassword: true });
          await prisma.user.update({
            where: { id: t.id },
            data: { passwordHash: hash, pinHash: null, isActive: true, widgetConfigJson: nextCfg as object },
          });
        }
      } else if (parsed.accountAction === 'OPEN_ACCESS') {
        await prisma.user.updateMany({ where: { id: { in: parsed.userIds } }, data: { isActive: true } });
      } else if (parsed.accountAction === 'CLOSE_ACCESS') {
        await prisma.user.updateMany({ where: { id: { in: parsed.userIds } }, data: { isActive: false } });
      } else if (parsed.accountAction === 'LOGOUT_ALL') {
        const stamp = new Date().toISOString();
        for (const t of targets) {
          const nextCfg = mergeWidgetConfig(t.widgetConfigJson, { forcedLogoutAt: stamp });
          await prisma.user.update({ where: { id: t.id }, data: { widgetConfigJson: nextCfg as object } });
        }
      }
      const actionMap = {
        RESET_PASSWORD: `Сброс пароля (${parsed.newPassword})`,
        LOGOUT_ALL: 'Выход на всех устройствах',
        OPEN_ACCESS: 'Открытие доступа',
        CLOSE_ACCESS: 'Закрытие доступа',
      };
      await prisma.auditLog.create({
        data: {
          entityType: 'ACCOUNTS',
          entityId: targets[0]?.id || user.id,
          action: `${actionMap[parsed.accountAction]} для ${targets.length} учётн. записей`,
          actorId: user.id,
        },
      });
      return NextResponse.json({
        ok: true,
        message: `${actionMap[parsed.accountAction]} выполнено для ${targets.length} пользователей.`,
      });
    }

    if (parsed.action === 'SAVE_ROLE_PERMISSIONS') {
      await prisma.systemSetting.upsert({
        where: { key: 'role_permissions_matrix_json' },
        update: { value: JSON.stringify(parsed.matrix) },
        create: {
          key: 'role_permissions_matrix_json',
          value: JSON.stringify(parsed.matrix),
          description: 'Матрица ролей и доступов колледжа',
        },
      });
      await prisma.auditLog.create({
        data: {
          entityType: 'SETTINGS',
          entityId: 'role_permissions',
          action: 'Обновлена матрица ролей и доступов',
          actorId: user.id,
        },
      });
      return NextResponse.json({ ok: true, message: 'Права ролей сохранены.' });
    }

    if (parsed.action === 'SET_COURSEWORK') {
      const stream = await prisma.stream.findUnique({
        where: { id: parsed.streamId },
        include: {
          subject: true,
          group: true,
          teacher: { select: { id: true, fullName: true } },
          statements: {
            include: { rows: { select: { id: true, courseworkScore: true } } },
          },
        },
      });
      if (!stream || stream.isArchived) {
        return NextResponse.json({ error: 'Предмет не найден' }, { status: 404 });
      }
      const totalHours = stream.customHoursTotal ?? stream.subject.hoursTotal;
      if (parsed.courseworkHours > totalHours) {
        return NextResponse.json(
          {
            error: `Часы курсовой (${parsed.courseworkHours} ч) не могут превышать часы предмета (${totalHours} ч).`,
          },
          { status: 400 }
        );
      }

      // Check duplicate streams for same group + semester + normalized subject name
      const normName = (raw: string) =>
        cleanSubjectDisplayName(raw)
          .toLowerCase()
          .replace(/^(?:(?:жмм|оом|бм|км|пм)\s*\d+\.?\s*[,;:\-–·]*\s*)+/i, '')
          .replace(/^(?:(?:о\.?\s*н\.?|р\.?\s*о\.?)\s*\d+(?:\.\d+)?\.?\s*[,;:\-–·/]*\s*)+/i, '')
          .replace(/[^a-zа-яәіңғүұқөһ0-9]+/gi, ' ')
          .trim();

      const peerStreams = await prisma.stream.findMany({
        where: {
          groupId: stream.groupId,
          semester: stream.semester,
          academicYear: stream.academicYear,
          isArchived: false,
          id: { not: stream.id },
        },
        include: { subject: { select: { id: true, nameRu: true, nameKk: true } } },
      });
      const targetNorm = normName(stream.customTitleRu || stream.subject.nameRu);
      const duplicatePeer = peerStreams.find(
        (p) =>
          p.subgroup === stream.subgroup &&
          (p.subjectId === stream.subjectId ||
            (targetNorm.length >= 4 && normName(p.customTitleRu || p.subject.nameRu) === targetNorm))
      );
      if (duplicatePeer) {
        return NextResponse.json(
          {
            error: `Есть дубль («${cleanSubjectDisplayName(duplicatePeer.subject.nameRu)}»), сначала объедините дубли, чтобы курсовая не попала в другую ведомость.`,
          },
          { status: 409 }
        );
      }

      // Enforce max 1 coursework per subject+group+semester
      const otherCoursework = peerStreams.find(
        (p) =>
          p.courseworkEnabled &&
          (p.subjectId === stream.subjectId ||
            (targetNorm.length >= 4 && normName(p.customTitleRu || p.subject.nameRu) === targetNorm))
      );
      if (otherCoursework) {
        return NextResponse.json(
          { error: 'У этого предмета группы в данном полугодии уже назначена курсовая работа.' },
          { status: 409 }
        );
      }

      const wasEnabled = stream.courseworkEnabled;
      const oldHours = stream.courseworkHours;

      await prisma.$transaction(async (tx) => {
        await tx.stream.update({
          where: { id: stream.id },
          data: {
            courseworkEnabled: true,
            courseworkHours: parsed.courseworkHours,
            ...(parsed.labelRu ? { courseworkLabelRu: parsed.labelRu } : {}),
            ...(parsed.labelKk ? { courseworkLabelKk: parsed.labelKk } : {}),
            ...(parsed.labelEn ? { courseworkLabelEn: parsed.labelEn } : {}),
          },
        });
        await tx.auditLog.create({
          data: {
            entityType: 'COURSEWORK',
            entityId: stream.id,
            action: wasEnabled
              ? `Изменена курсовая по «${cleanSubjectDisplayName(stream.subject.nameRu)}» (${stream.group.name}): ${oldHours ?? 0} ч → ${parsed.courseworkHours} ч`
              : `Добавлена курсовая (${parsed.courseworkHours} ч из ${totalHours} ч) по «${cleanSubjectDisplayName(stream.subject.nameRu)}» (${stream.group.name}, преп. ${stream.teacher.fullName})`,
            oldValueJson: { courseworkEnabled: wasEnabled, courseworkHours: oldHours },
            newValueJson: { courseworkEnabled: true, courseworkHours: parsed.courseworkHours },
            actorId: user.id,
          },
        });
      });

      const stmtStatuses = stream.statements.map((s) => `${s.number} (${s.status})`);
      return NextResponse.json({
        ok: true,
        message: wasEnabled
          ? `Часы курсовой обновлены (${parsed.courseworkHours} ч из ${totalHours} ч).`
          : `Курсовая (${parsed.courseworkHours} ч из ${totalHours} ч) добавлена к предмету. Новый предмет не создавался, нагрузка преподавателя не изменилась.${
              stmtStatuses.length > 0 ? ` Ведомости: ${stmtStatuses.join(', ')}.` : ''
            }`,
      });
    }

    if (parsed.action === 'REMOVE_COURSEWORK') {
      const stream = await prisma.stream.findUnique({
        where: { id: parsed.streamId },
        include: {
          subject: true,
          group: true,
          statements: {
            include: {
              rows: { include: { student: { include: { user: { select: { fullName: true } } } } } },
            },
          },
        },
      });
      if (!stream) return NextResponse.json({ error: 'Предмет не найден' }, { status: 404 });

      const gradedRows = stream.statements.flatMap((s) =>
        s.rows.filter((r) => r.courseworkScore !== null).map((r) => ({ statement: s, row: r }))
      );

      if (gradedRows.length > 0) {
        if (user.role !== 'ADMIN') {
          return NextResponse.json(
            { error: 'Убрать курсовую при наличии оценок может только суперадминистратор.' },
            { status: 403 }
          );
        }
        if (!parsed.reason || parsed.reason.trim().length < 3) {
          return NextResponse.json(
            { error: `У ${gradedRows.length} студентов уже есть оценки за курсовую. Укажите причину удаления.` },
            { status: 400 }
          );
        }
      }

      const oldHours = stream.courseworkHours;
      await prisma.$transaction(async (tx) => {
        for (const { statement, row } of gradedRows) {
          const recalculated = calculateStatementRowScores({
            statementType: statement.type === 'EXAM' ? 'EXAM' : 'CREDIT',
            roScores: [row.ro1, row.ro2, row.ro3, row.ro4, row.ro5],
            extraAssessmentEnabled: false,
            creditScore: row.creditScore,
            admissionRating: row.admissionRating,
            writtenScore: row.writtenScore,
            oralScore: row.oralScore,
            examTotalScore: row.examTotalScore,
          });
          await tx.gradeStatementRow.update({
            where: { id: row.id },
            data: {
              courseworkArchivedScore: row.courseworkScore,
              courseworkScore: null,
              roAvg: recalculated.roAvg,
              creditScore: recalculated.creditScore,
              finalScore: recalculated.finalScore,
              letter: recalculated.letter,
              gpa: recalculated.gpa,
              traditional: recalculated.traditional,
            },
          });
        }
        await tx.stream.update({
          where: { id: stream.id },
          data: {
            courseworkEnabled: false,
            courseworkHours: null,
            courseworkOpenForGrading: false,
          },
        });
        await tx.auditLog.create({
          data: {
            entityType: 'COURSEWORK',
            entityId: stream.id,
            action: `Убрана курсовая (${oldHours ?? 0} ч) по «${cleanSubjectDisplayName(stream.subject.nameRu)}» (${stream.group.name}). Архивных оценок: ${gradedRows.length}`,
            oldValueJson: {
              courseworkHours: oldHours,
              archivedScores: gradedRows.map((g) => ({
                student: g.row.student.user.fullName,
                courseworkScore: g.row.courseworkScore,
                oldFinal: g.row.finalScore,
              })),
            },
            newValueJson: { courseworkEnabled: false },
            reason: parsed.reason?.trim() || 'Убрана администратором (оценок не было)',
            actorId: user.id,
          },
        });
      });

      return NextResponse.json({
        ok: true,
        archivedCount: gradedRows.length,
        message:
          gradedRows.length > 0
            ? `Курсовая убрана. Оценки (${gradedRows.length}) перенесены в архив, итоги пересчитаны.`
            : 'Курсовая убрана с предмета.',
      });
    }

    if (parsed.action === 'OPEN_COURSEWORK_GRADING') {
      if (user.role !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Открыть утверждённую ведомость для курсовой может только суперадминистратор.' },
          { status: 403 }
        );
      }
      const stream = await prisma.stream.findUnique({
        where: { id: parsed.streamId },
        include: { subject: true, group: true },
      });
      if (!stream || !stream.courseworkEnabled) {
        return NextResponse.json({ error: 'У предмета не подключена курсовая работа.' }, { status: 400 });
      }
      await prisma.$transaction(async (tx) => {
        await tx.stream.update({
          where: { id: stream.id },
          data: { courseworkOpenForGrading: true },
        });
        await tx.auditLog.create({
          data: {
            entityType: 'COURSEWORK',
            entityId: stream.id,
            action: `Открыт столбец «Курсовая» для выставления оценок («${cleanSubjectDisplayName(stream.subject.nameRu)}», ${stream.group.name})`,
            actorId: user.id,
          },
        });
      });
      return NextResponse.json({
        ok: true,
        message: 'Открыт доступ только к столбцу «Курсовая» (оценки по РО остались закрыты).',
      });
    }

    if (parsed.action === 'SAVE_COLLEGE_SETTINGS') {
      for (const [key, rawValue] of Object.entries(parsed.settings)) {
        let value = rawValue;
        if (key === 'seo_google_verification') {
          value = sanitizeVerificationCode(rawValue, 'google') || '';
        } else if (key === 'seo_yandex_verification') {
          value = sanitizeVerificationCode(rawValue, 'yandex') || '';
        }
        await prisma.systemSetting.upsert({
          where: { key },
          update: { value },
          create: { key, value },
        });
      }
      if (parsed.settings[PE_SUBGROUP_THRESHOLD_KEY] !== undefined) {
        await ensureDefaultPeSubgroupRule();
      }
      await prisma.auditLog.create({
        data: {
          entityType: 'SETTINGS',
          entityId: 'college_settings',
          action: `Обновлены настройки колледжа (${Object.keys(parsed.settings).join(', ')})`,
          actorId: user.id,
        },
      });
      return NextResponse.json({ ok: true, message: 'Настройки колледжа сохранены.' });
    }

    if (parsed.action === 'ADD_DEPARTMENT') {
      const code = `DEPT-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
      const dep = await prisma.department.create({
        data: {
          code,
          nameRu: parsed.nameRu,
          nameKk: parsed.nameRu,
          nameEn: parsed.nameRu,
        },
      });
      return NextResponse.json({ ok: true, department: dep, message: `Отделение «${dep.nameRu}» добавлено.` }, { status: 201 });
    }

    if (parsed.action === 'CREATE_SUPPORT_TICKET') {
      const row = await prisma.systemSetting.findUnique({ where: { key: 'support_tickets_json' } });
      let list: Array<Record<string, unknown>> = [];
      try {
        if (row?.value) list = JSON.parse(row.value);
      } catch {
        list = [];
      }
      const nextNum = list.length > 0 ? Number(list[0].number || list.length) + 1 : 13;
      const ticket = {
        id: crypto.randomBytes(4).toString('hex'),
        number: nextNum,
        category: parsed.category,
        description: parsed.description,
        allowSupportLogin: parsed.allowSupportLogin,
        status: 'В работе',
        createdAt: new Date().toISOString(),
        createdBy: user.fullName,
      };
      list.unshift(ticket);
      await prisma.systemSetting.upsert({
        where: { key: 'support_tickets_json' },
        update: { value: JSON.stringify(list) },
        create: { key: 'support_tickets_json', value: JSON.stringify(list) },
      });
      return NextResponse.json({ ok: true, ticket, message: `Заявка № ${nextNum} отправлена в техподдержку.` }, { status: 201 });
    }

    return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || 'Проверьте заполненные поля' }, { status: 400 });
    }
    console.error('[Admin College POST]', err);
    return NextResponse.json({ error: 'Ошибка управления колледжем' }, { status: 400 });
  }
}
