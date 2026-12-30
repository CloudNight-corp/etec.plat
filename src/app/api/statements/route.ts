import crypto from 'node:crypto';
import { ControlForm, StatementStatus, StatementType } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { areSamePerson } from '@/lib/person-identity';
import { compareKzRu } from '@/lib/kz-sort';
import { extractContingentMeta } from '@/lib/contingent-meta';
import { calculateExamFinal6040 } from '@/lib/grade-scale';
import { calculateStatementRowScores, calculateStreamSummary, round2, scoreToGradeMeta } from '@/lib/grading';
import { isPeTitle } from '@/lib/rup-readiness';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { notifyRoleGroup } from '@/lib/notifications';
import { isMixedPracticeControl } from '@/lib/practices';
import { prisma } from '@/lib/prisma';
import {
  canUserViewStatement,
  isStatusPublished,
} from '@/lib/statement-visibility';
import {
  getAllowedActiveStudentsForStream,
  isStudentAllowedInStream,
} from '@/lib/subgroups-db';
import { resolveOutcomesForStatement } from '@/lib/rup-outcomes';
import {
  getBindingForStatement,
  getRupOutcomesCatalog,
  saveStreamRoBinding,
} from '@/lib/rup-outcomes-db';
import {
  createEditRequestId,
  getActiveIndividualGrant,
  getStatementEditRequests,
  saveStatementEditRequests,
  type StatementEditRequest,
} from '@/lib/statement-edit-requests';

const ALLOWED_VIEW_ROLES = [
  'TEACHER',
  'REGISTRAR',
  'DISPATCHER',
  'DEPT_HEAD',
  'DIRECTOR',
  'CURATOR',
  'ADMIN',
];

const EDITOR_ROLES = ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'];

async function getPoliciesAndDeadlines() {
  const [thresholdSetting, blockSetting, creditDlSetting, examDlSetting] =
    await Promise.all([
      prisma.systemSetting.findUnique({ where: { key: 'debt_block_threshold_kzt' } }),
      prisma.systemSetting.findUnique({ where: { key: 'debt_hard_block_exam' } }),
      prisma.systemSetting.findUnique({ where: { key: 'credit_statement_deadline' } }),
      prisma.systemSetting.findUnique({ where: { key: 'exam_statement_deadline' } }),
    ]);
  return {
    debtThreshold: Number(thresholdSetting?.value || 100000),
    debtHardBlock: blockSetting?.value === 'true',
    deadlines: {
      creditDefault: creditDlSetting?.value || null,
      examDefault: examDlSetting?.value || null,
    },
  };
}

/**
 * Allocates the next guaranteed-free statement number using a Postgres transaction-scoped
 * advisory lock so two concurrent creates can never receive the same number (section 1.7).
 */
async function allocateUniqueStatementNumber(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  type: 'CREDIT' | 'EXAM',
  yearPrefix: string
): Promise<string> {
  const prefix = type === 'EXAM' ? 'ВЭ' : 'ВЗ';
  const base = `${prefix}-${yearPrefix}-`;
  try {
    await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(7390261)');
  } catch {
    // Non-Postgres fallback (unit test mock)
  }
  const existing = await tx.gradeStatement.findMany({
    where: { number: { startsWith: base } },
    select: { number: true },
  });
  let maxSeq = 0;
  const used = new Set<string>();
  for (const row of existing) {
    used.add(row.number);
    const m = row.number.match(/(\d+)$/);
    if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
  }
  let candidate = `${base}${String(maxSeq + 1).padStart(3, '0')}`;
  let guard = 0;
  while (used.has(candidate) && guard < 1000) {
    maxSeq++;
    guard++;
    candidate = `${base}${String(maxSeq + 1).padStart(3, '0')}`;
  }
  return candidate;
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!ALLOWED_VIEW_ROLES.includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const action = searchParams.get('action');

  // Lightweight student search for Statement Editor ("+ Добавить студента")
  if (action === 'SEARCH_STUDENTS') {
    if (!EDITOR_ROLES.includes(user.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    const q = (searchParams.get('q') || '').trim();
    const filterGroupId = (searchParams.get('groupId') || '').trim();

    const students = await prisma.student.findMany({
      where: {
        ...(filterGroupId ? { groupId: filterGroupId } : {}),
        ...(q
          ? {
              OR: [
                { user: { fullName: { contains: q, mode: 'insensitive' } } },
                { user: { iin: { contains: q } } },
                { group: { name: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        user: { select: { fullName: true, iin: true } },
        group: { select: { id: true, name: true, course: true } },
      },
      orderBy: [{ status: 'asc' }, { user: { fullName: 'asc' } }],
      take: 40,
    });

    return NextResponse.json({
      students: students.map((s) => ({
        id: s.id,
        fullName: s.user.fullName,
        iin: s.user.iin,
        groupId: s.group.id,
        groupName: s.group.name,
        course: s.course,
        status: s.status,
      })),
    });
  }

  const statementId = searchParams.get('id');
  const policy = await getPoliciesAndDeadlines();

  if (statementId) {
    const statement = await prisma.gradeStatement.findUnique({
      where: { id: statementId },
      include: {
        submitter: { select: { id: true, fullName: true } },
        approver: { select: { id: true, fullName: true } },
        stream: {
          include: {
            subject: true,
            group: { include: { specialty: true } },
            teacher: { select: { id: true, fullName: true } },
          },
        },
        rows: {
          include: {
            student: {
              include: {
                user: { select: { fullName: true, iin: true, widgetConfigJson: true } },
                group: { select: { id: true, name: true } },
              },
            },
          },
          orderBy: { student: { user: { fullName: 'asc' } } },
        },
      },
    });
    if (!statement) {
      return NextResponse.json({ error: 'Ведомость не найдена' }, { status: 404 });
    }

    // Б-33 «Видимость по статусу»: server-enforced guard against viewing someone else's DRAFT by direct URL!
    const vis = canUserViewStatement({
      userId: user.id,
      userRole: user.role,
      statementStatus: statement.status,
      streamTeacherId: statement.stream.teacherId,
      isManualRegistrarDraft: statement.stream.code.startsWith('MAN-'),
    });
    if (!vis.allowed) {
      return NextResponse.json(
        { error: vis.reason || 'Ведомость ещё не сдана преподавателем' },
        { status: 403 }
      );
    }
    const deadline =
      statement.type === 'CREDIT'
        ? statement.stream.pk2Deadline?.toISOString() || policy.deadlines.creditDefault
        : statement.stream.examDeadline?.toISOString() || policy.deadlines.examDefault;

    const cleanSubjName = cleanSubjectDisplayName(
      statement.stream.group.language === 'kk'
        ? statement.stream.customTitleKk || statement.stream.subject.nameKk || statement.stream.subject.nameRu
        : statement.stream.customTitleRu || statement.stream.subject.nameRu
    );
    const effectiveHoursTotal =
      statement.stream.customHoursTotal ?? statement.stream.subject.hoursTotal;
    const siblingStatements = await prisma.gradeStatement.findMany({
      where: { streamId: statement.streamId },
      select: { id: true, type: true, status: true },
    });
    const hasCreditSibling = siblingStatements.some((s) => s.type === 'CREDIT');
    const courseworkApplies =
      statement.stream.courseworkEnabled &&
      (statement.type === 'CREDIT' || !hasCreditSibling);
    const missingCourseworkCount = courseworkApplies
      ? statement.rows.filter((r) => r.courseworkScore === null).length
      : 0;
    const [rupCatalog, manualBinding, allEditRequests, practiceRec] = await Promise.all([
      getRupOutcomesCatalog(),
      getBindingForStatement(statement.id, statement.streamId),
      getStatementEditRequests(),
      statement.stream.isPractice
        ? prisma.practiceRecord.findUnique({
            where: { streamId: statement.streamId },
            include: { outcomes: { orderBy: { roCode: 'asc' } } },
          })
        : Promise.resolve(null),
    ]);
    let linkedOutcomes = resolveOutcomesForStatement({
      catalog: rupCatalog,
      groupName: statement.stream.group.name,
      specialtyCode: statement.stream.group.specialty?.code,
      admissionYear: statement.stream.group.admissionYear,
      subjectName: cleanSubjName,
      manualBinding,
    });
    if (practiceRec) {
      const isKk = statement.stream.group.language === 'kk';
      linkedOutcomes = {
        ...linkedOutcomes,
        module: {
          id: `prac_${practiceRec.code}`,
          kind: 'PRO',
          num: practiceRec.moduleNum,
          code: isKk ? practiceRec.moduleCodeKk : practiceRec.moduleCodeRu,
          altCode: isKk ? practiceRec.moduleCodeRu : practiceRec.moduleCodeKk,
          titleRu: practiceRec.moduleTitleRu || practiceRec.titleRu,
          titleKk: practiceRec.moduleTitleKk || practiceRec.titleKk,
          disciplines: [practiceRec.titleRu, practiceRec.titleKk],
          outcomes: practiceRec.outcomes.map((o) => ({
            code: `РО ${o.roCode}`,
            codeKk: `ОН ${o.roCode}`,
            titleRu: o.textRu || o.textKk || '',
            titleKk: o.textKk || o.textRu || '',
            disciplines: [practiceRec.titleRu, practiceRec.titleKk],
          })),
        },
        activeOutcomes: practiceRec.outcomes.slice(0, 5).map((o) => ({
          code: `РО ${o.roCode}`,
          codeKk: `ОН ${o.roCode}`,
          titleRu: o.textRu || o.textKk || '',
          titleKk: o.textKk || o.textRu || '',
          disciplines: [practiceRec.titleRu, practiceRec.titleKk],
        })),
      };
    }

    const statementEditRequests = allEditRequests.filter(
      (r) => r.statementId === statement.id
    );
    const activeIndividualGrant =
      statementEditRequests.find(
        (r) =>
          r.scope === 'INDIVIDUAL' &&
          r.status === 'APPROVED' &&
          (r.teacherId === user.id || EDITOR_ROLES.includes(user.role))
      ) || null;

    return NextResponse.json({
      statement: {
        ...statement,
        submitterName: statement.submitter?.fullName || null,
        approverName: statement.approver?.fullName || null,
        submittedOnBehalfOfTeacher: Boolean(
          statement.submittedBy && statement.submittedBy !== statement.stream.teacherId
        ),
        courseworkApplies,
        missingCourseworkCount,
        isSupportDraftView: vis.isSupportDraftView,
        stream: {
          ...statement.stream,
          subject: {
            ...statement.stream.subject,
            nameRu: cleanSubjName,
            hoursTotal: effectiveHoursTotal,
          },
        },
        rows: [...statement.rows]
          .sort((a, b) => compareKzRu(a.student.user.fullName, b.student.user.fullName))
          .map((row) => {
          const meta = extractContingentMeta(row.student.user.widgetConfigJson);
          const isDistance =
            /дистанц/i.test(row.student.studyForm || '') ||
            Boolean(meta?.specialCategories.includes('DISTANCE_LEARNING'));
          return {
            ...row,
            student: {
              ...row.student,
              isDistance,
              user: {
                fullName: row.student.user.fullName,
                iin: row.student.user.iin,
              },
            },
          };
        }),
      },
      linkedOutcomes,
      activeIndividualGrant,
      statementEditRequests,
      deadline,
      ...policy,
    });
  }

  const isTeacher = user.role === 'TEACHER' || user.role === 'CURATOR';
  const isDirector = user.role === 'DIRECTOR';
  const isEditor = EDITOR_ROLES.includes(user.role);
  const streamWhere = isTeacher
    ? { teacherId: user.id, isArchived: false }
    : { isArchived: false };

  // Б-33 «Видимость по статусу»:
  // - Teachers see all their own statements (DRAFT, SUBMITTED, APPROVED).
  // - Director sees SUBMITTED + APPROVED.
  // - Dept Head & Registrar see SUBMITTED + APPROVED + only their own/manual MAN-* drafts.
  // - Admin sees SUBMITTED + APPROVED + can inspect drafts for support (marked as draft).
  const statementWhere = isTeacher
    ? { stream: { teacherId: user.id } }
    : isDirector
    ? { status: { in: ['SUBMITTED', 'APPROVED'] as StatementStatus[] } }
    : user.role === 'ADMIN'
    ? {}
    : {
        OR: [
          { status: { in: ['SUBMITTED', 'APPROVED'] as StatementStatus[] } },
          { stream: { teacherId: user.id } },
          { stream: { code: { startsWith: 'MAN-' } } },
        ],
      };

  const [statementsRaw, streamsRaw, groups, teachers, allEditRequests, allStreamStatuses, unassignedPracticesCount] = await Promise.all([
    prisma.gradeStatement.findMany({
      where: statementWhere,
      include: {
        stream: {
          include: {
            subject: true,
            group: true,
            teacher: { select: { id: true, fullName: true } },
          },
        },
        _count: { select: { rows: true } },
        rows: { select: { finalScore: true } },
      },
      orderBy: [{ updatedAt: 'desc' }],
    }),
    prisma.stream.findMany({
      where: streamWhere,
      include: {
        subject: true,
        group: true,
        teacher: { select: { id: true, fullName: true } },
      },
      orderBy: [{ academicYear: 'desc' }, { semester: 'asc' }, { code: 'asc' }],
    }),
    prisma.group.findMany({
      where: isTeacher
        ? {
            OR: [
              { curatorId: user.id },
              { streams: { some: { teacherId: user.id } } },
            ],
          }
        : undefined,
      include: {
        specialty: true,
        _count: { select: { students: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: { name: 'asc' },
    }),
    isEditor
      ? prisma.user.findMany({
          where: {
            isActive: true,
            role: { in: ['TEACHER', 'CURATOR', 'DISPATCHER', 'DEPT_HEAD', 'REGISTRAR'] },
          },
          select: { id: true, fullName: true, role: true },
          orderBy: { fullName: 'asc' },
        })
      : Promise.resolve([]),
    getStatementEditRequests(),
    // Lightweight status-only check for Б-33 «Не сданы» block (NO scores, NO draft content!)
    !isTeacher
      ? prisma.gradeStatement.findMany({
          select: { streamId: true, status: true, type: true },
        })
      : Promise.resolve([]),
    prisma.practiceRecord.count({ where: { teacherId: null } }),
  ]);

  const statements = statementsRaw.map((st) => ({
    ...st,
    stream: {
      ...st.stream,
      subject: {
        ...st.stream.subject,
        nameRu: cleanSubjectDisplayName(st.stream.subject.nameRu),
      },
    },
  }));
  const streams = streamsRaw.map((s) => ({
    ...s,
    subject: {
      ...s.subject,
      nameRu: cleanSubjectDisplayName(s.subject.nameRu),
    },
  }));

  // Build map of which streams already have a filled/submitted Credit Statement (Step 1 of hierarchy)
  const creditReadyByStream: Record<string, boolean> = {};
  for (const st of statements) {
    if (st.type === 'CREDIT') {
      const hasAnyScore = st.rows.some((r) => r.finalScore !== null);
      creditReadyByStream[st.streamId] =
        st.status === 'SUBMITTED' || st.status === 'APPROVED' || hasAnyScore;
    }
  }

  const enrichedStatements = statements.map(({ rows, ...st }) => {
    const deadline =
      st.type === 'CREDIT'
        ? st.stream.pk2Deadline?.toISOString() || policy.deadlines.creditDefault
        : st.stream.examDeadline?.toISOString() || policy.deadlines.examDefault;
    return {
      ...st,
      filledRowsCount: rows.filter((r) => r.finalScore !== null).length,
      deadline,
    };
  });

  const visibleEditRequests = isEditor
    ? allEditRequests
    : allEditRequests.filter((r) => r.teacherId === user.id);

  // Б-33 «Не сданы»: list of streams that do NOT yet have a SUBMITTED/APPROVED statement.
  // Strictly exposes ONLY subject, group, teacher, deadline, and status ('DRAFT' | 'NOT_CREATED') — NEVER draft scores or links!
  const publishedStreamIds = new Set(
    allStreamStatuses
      .filter((s) => s.status === 'SUBMITTED' || s.status === 'APPROVED')
      .map((s) => s.streamId)
  );
  const draftStreamIds = new Set(
    allStreamStatuses.filter((s) => s.status === 'DRAFT').map((s) => s.streamId)
  );
  const unsubmittedStreams = !isTeacher
    ? streams
        .filter((s) => !publishedStreamIds.has(s.id) && !/факультатив/i.test(s.subject.nameRu))
        .map((s) => ({
          streamId: s.id,
          groupId: s.group.id,
          groupName: s.group.name,
          subjectName: cleanSubjectDisplayName(
            s.group.language === 'kk'
              ? s.customTitleKk || s.subject.nameKk || s.subject.nameRu
              : s.customTitleRu || s.subject.nameRu
          ),
          teacherId: s.teacher.id,
          teacherName: s.teacher.fullName,
          academicYear: s.academicYear,
          semester: s.semester,
          deadline: s.pk2Deadline?.toISOString() || policy.deadlines.creditDefault,
          draftState: (draftStreamIds.has(s.id) ? 'DRAFT' : 'NOT_CREATED') as
            | 'DRAFT'
            | 'NOT_CREATED',
        }))
    : [];

  // Teacher draft summary («Не сдано: N» + fully filled drafts alert)
  const teacherDrafts = isTeacher
    ? enrichedStatements.filter((s) => s.status === 'DRAFT')
    : [];
  const teacherDraftSummary = {
    draftCount: teacherDrafts.length,
    fullyFilledCount: teacherDrafts.filter(
      (s) => s._count.rows > 0 && s.filledRowsCount >= s._count.rows
    ).length,
  };

  return NextResponse.json({
    role: user.role,
    userId: user.id,
    canUseManualEditor: isEditor,
    statements: enrichedStatements,
    editRequests: visibleEditRequests,
    unsubmittedStreams,
    unassignedPracticesCount,
    teacherDraftSummary,
    streams: streams.map((s) => ({
      ...s,
      creditDeadline: s.pk2Deadline?.toISOString() || policy.deadlines.creditDefault,
      examDeadline: s.examDeadline?.toISOString() || policy.deadlines.examDefault,
      hasCreditStatement: Boolean(creditReadyByStream[s.id]),
    })),
    groups,
    teachers,
    creditReadyByStream,
    ...policy,
  });
}

const createFromStreamSchema = z.object({
  mode: z.literal('STREAM').optional(),
  streamId: z.string().min(1),
  type: z.enum(['EXAM', 'CREDIT']),
  examDate: z.string().optional(),
});

const createManualStatementSchema = z.object({
  mode: z.literal('MANUAL'),
  type: z.enum(['EXAM', 'CREDIT']),
  academicYear: z.string().regex(/^\d{4}-\d{4}$/, 'Учебный год должен быть в формате ГГГГ-ГГГГ'),
  semester: z.number().int().min(1).max(2).default(1),
  groupId: z.string().min(1),
  subjectName: z.string().trim().min(2, 'Введите название предмета'),
  hoursTotal: z.number().int().min(1).max(1000).default(72),
  credits: z.number().int().min(1).max(30).default(3),
  teacherId: z.string().optional(),
  statementNumber: z.string().trim().optional(),
  examDate: z.string().optional(),
  preloadGroupStudents: z.boolean().default(true),
});

const createStatementSchema = z.union([
  createManualStatementSchema,
  createFromStreamSchema,
]);

/**
 * Creates Order #130 Statement either:
 * - Mode STREAM: synced from existing teaching stream (enforces Step 1 CREDIT -> Step 2 EXAM).
 * - Mode MANUAL (REGISTRAR / DEPT_HEAD / ADMIN): full archival/future manual statement editor
 *   for any academic year (past/present/future), any group, and manually entered subject name.
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['TEACHER', 'CURATOR', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = createStatementSchema.parse(await req.json());
    const policy = await getPoliciesAndDeadlines();

    // =========================================================================
    // MODE B: MANUAL / ARCHIVAL STATEMENT EDITOR (REGISTRAR / DEPT_HEAD / ADMIN)
    // =========================================================================
    if (parsed.mode === 'MANUAL') {
      if (!EDITOR_ROLES.includes(user.role)) {
        return NextResponse.json(
          {
            error:
              'Редактор ручных и архивных ведомостей доступен только Офис-регистратору и Зав. отделением',
          },
          { status: 403 }
        );
      }

      const group = await prisma.group.findUnique({
        where: { id: parsed.groupId },
        include: {
          specialty: true,
          students: {
            where: { status: 'ACTIVE' },
            include: { user: { select: { fullName: true } } },
            orderBy: { user: { fullName: 'asc' } },
          },
        },
      });
      if (!group) {
        return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });
      }

      const resolvedTeacherId = parsed.teacherId || group.curatorId || user.id;
      const teacherExists = await prisma.user.findUnique({
        where: { id: resolvedTeacherId },
        select: { id: true },
      });
      const finalTeacherId = teacherExists ? teacherExists.id : user.id;

      const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
      const startYear = parsed.academicYear.slice(0, 4);
      const subjectCode = `MAN-${startYear}-${rand}`;
      const streamCode = `MAN-${parsed.academicYear}-S${parsed.semester}-${group.name.replace(/\s+/g, '')}-${rand}`;

      const created = await prisma.$transaction(async (tx) => {
        let statementNumber: string;
        if (parsed.statementNumber && parsed.statementNumber.length > 0) {
          const dup = await tx.gradeStatement.findFirst({
            where: { number: parsed.statementNumber },
            select: { id: true },
          });
          if (dup) {
            throw new Error(`DUPLICATE_NUMBER:${parsed.statementNumber}`);
          }
          statementNumber = parsed.statementNumber;
        } else {
          statementNumber = await allocateUniqueStatementNumber(
            tx,
            parsed.type === 'EXAM' ? 'EXAM' : 'CREDIT',
            startYear
          );
        }

        const subject = await tx.subject.create({
          data: {
            departmentId: group.specialty.departmentId,
            code: subjectCode,
            nameRu: parsed.subjectName,
            nameKk: parsed.subjectName,
            nameEn: parsed.subjectName,
            credits: parsed.credits,
            hoursTotal: parsed.hoursTotal,
            controlForm:
              parsed.type === 'EXAM' ? ControlForm.EXAM : ControlForm.DIFF_CREDIT,
          },
        });

        const stream = await tx.stream.create({
          data: {
            code: streamCode,
            subjectId: subject.id,
            groupId: group.id,
            subgroup: 0,
            teacherId: finalTeacherId,
            semester: parsed.semester,
            academicYear: parsed.academicYear,
          },
        });

        const statement = await tx.gradeStatement.create({
          data: {
            number: statementNumber,
            streamId: stream.id,
            type: parsed.type as StatementType,
            status: 'DRAFT',
            examDate: parsed.examDate ? new Date(parsed.examDate) : new Date(),
          },
        });

        if (parsed.preloadGroupStudents && group.students.length > 0) {
          await tx.gradeStatementRow.createMany({
            data: group.students.map((st) => ({
              statementId: statement.id,
              studentId: st.id,
              blockedByDebt:
                st.fundingType === 'PAID' && st.tuitionDebt > policy.debtThreshold,
            })),
            skipDuplicates: true,
          });
        }

        return statement;
      });

      return NextResponse.json(
        { statementId: created.id, statement: created },
        { status: 201 }
      );
    }

    // =========================================================================
    // MODE A: STANDARD STREAM STATEMENT (Step 1 CREDIT -> Step 2 EXAM)
    // =========================================================================
    const stream = await prisma.stream.findUnique({
      where: { id: parsed.streamId },
      include: {
        subject: true,
        group: {
          include: {
            students: {
              where: { status: 'ACTIVE' },
              include: { user: { select: { fullName: true } } },
            },
          },
        },
        grades: true,
        statements: { include: { rows: true } },
      },
    });

    if (!stream) {
      return NextResponse.json({ error: 'Поток не найден' }, { status: 404 });
    }
    if (stream.isPractice) {
      const prac = await prisma.practiceRecord.findUnique({
        where: { streamId: stream.id },
        select: { code: true, controlRaw: true },
      });
      if (prac && isMixedPracticeControl(prac.controlRaw)) {
        return NextResponse.json(
          {
            error: `У практики ${prac.code} разный вид контроля по РО (${prac.controlRaw}). Автоматическое создание ведомости отключено — уточните вид контроля в карточке практики.`,
          },
          { status: 400 }
        );
      }
    }
    if (
      (user.role === 'TEACHER' || user.role === 'CURATOR') &&
      stream.teacherId !== user.id
    ) {
      return NextResponse.json({ error: 'Нет доступа к чужому потоку' }, { status: 403 });
    }

    // Flexible creation: teacher can create Credit and/or Exam statement independently
    // (if Credit statement already exists, its scores still prefill admissionRating below).
    const existingCredit = stream.statements.find((s) => s.type === 'CREDIT');
    const existingSameTypeOnStream = stream.statements.find((s) => s.type === parsed.type);

    // Section 1.4: Block creating a SECOND statement of the same type for the same
    // (group, subject/PE, subgroup, semester) on another duplicate stream!
    if (!existingSameTypeOnStream) {
      const sameGroupStreams = await prisma.stream.findMany({
        where: {
          groupId: stream.groupId,
          semester: stream.semester,
          academicYear: stream.academicYear,
          isArchived: false,
          id: { not: stream.id },
        },
        include: {
          subject: { select: { id: true, nameRu: true, nameKk: true } },
          statements: {
            where: { type: parsed.type as StatementType },
            select: { id: true, number: true, status: true },
          },
        },
      });
      const thisIsPe = isPeTitle(`${stream.customTitleRu || ''} ${stream.subject.nameRu} ${stream.subject.nameKk}`);
      const dupOther = sameGroupStreams.find((other) => {
        if (other.statements.length === 0) return false;
        const otherIsPe = isPeTitle(`${other.customTitleRu || ''} ${other.subject.nameRu} ${other.subject.nameKk}`);
        if (thisIsPe && otherIsPe) {
          // Same subgroup (or one covers whole group sub=0)
          return other.subgroup === stream.subgroup || other.subgroup === 0 || stream.subgroup === 0;
        }
        return other.subjectId === stream.subjectId && other.subgroup === stream.subgroup;
      });
      if (dupOther) {
        const existingNum = dupOther.statements[0].number;
        return NextResponse.json(
          {
            error: `Для этой группы, предмета и подгруппы в ${stream.semester} семестре уже существует ведомость того же вида (№ ${existingNum}). Вторую ведомость создать нельзя.`,
            existingStatementNumber: existingNum,
          },
          { status: 409 }
        );
      }
    }

    // PE & Subgroup Policy (Б-28): resolve active students on server using SubgroupRule / Student.subgroup
    const { studentIds: allowedStudentIds } = await getAllowedActiveStudentsForStream(stream);
    const allowedSet = new Set(allowedStudentIds);
    const students = stream.group.students.filter((s) => allowedSet.has(s.id));

    const yearPrefix = stream.academicYear.slice(0, 4) || String(new Date().getFullYear());

    const statement = await prisma.$transaction(async (tx) => {
      const already = await tx.gradeStatement.findUnique({
        where: {
          streamId_type: {
            streamId: stream.id,
            type: parsed.type as StatementType,
          },
        },
      });
      if (already) {
        return parsed.examDate
          ? tx.gradeStatement.update({
              where: { id: already.id },
              data: { examDate: new Date(parsed.examDate) },
            })
          : already;
      }
      const uniqueNumber = await allocateUniqueStatementNumber(
        tx,
        parsed.type === 'EXAM' ? 'EXAM' : 'CREDIT',
        yearPrefix
      );
      return tx.gradeStatement.create({
        data: {
          number: uniqueNumber,
          streamId: stream.id,
          type: parsed.type as StatementType,
          status: 'DRAFT',
          examDate: parsed.examDate ? new Date(parsed.examDate) : new Date(),
        },
      });
    });

    const creditRowByStudent = new Map(
      (existingCredit?.rows ?? []).map((r) => [r.studentId, r])
    );

    for (const st of students) {
      const stGrades = stream.grades.filter((g) => g.studentId === st.id);
      const summary = calculateStreamSummary(stGrades, stream.subject.controlForm);
      const creditRow = creditRowByStudent.get(st.id);
      const admissionRating =
        parsed.type === 'EXAM'
          ? creditRow?.finalScore ?? creditRow?.roAvg ?? summary.rd
          : summary.rd;

      const blockedByDebt =
        st.fundingType === 'PAID' && st.tuitionDebt > policy.debtThreshold;

      await prisma.gradeStatementRow.upsert({
        where: {
          statementId_studentId: {
            statementId: statement.id,
            studentId: st.id,
          },
        },
        update: {
          admissionRating,
          blockedByDebt,
        },
        create: {
          statementId: statement.id,
          studentId: st.id,
          admissionRating,
          examTotalScore: parsed.type === 'EXAM' ? summary.exam : null,
          creditScore: parsed.type === 'CREDIT' ? summary.rd ?? summary.exam : null,
          finalScore: summary.finalScore,
          letter: summary.letter,
          gpa: summary.gpa,
          traditional: summary.traditionalRu,
          blockedByDebt,
        },
      });
    }

    return NextResponse.json({ statementId: statement.id, statement }, { status: 201 });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('DUPLICATE_NUMBER:')) {
      const dupNum = err.message.slice('DUPLICATE_NUMBER:'.length);
      return NextResponse.json(
        { error: `Номер ведомости «${dupNum}» уже занят. Выберите свободный номер (п. 1.7).` },
        { status: 409 }
      );
    }
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || 'Проверьте заполненные поля ведомости' },
        { status: 400 }
      );
    }
    console.error('[Statements POST]', err);
    return NextResponse.json({ error: 'Ошибка создания ведомости' }, { status: 400 });
  }
}

const patchStatementSchema = z.object({
  statementId: z.string().optional(),
  action: z
    .enum([
      'SAVE_ROWS',
      'SUBMIT',
      'APPROVE',
      'REOPEN',
      'SET_DEADLINES',
      'ADD_STUDENT_ROW',
      'REMOVE_STUDENT_ROW',
      'UPDATE_META',
      'DELETE_STATEMENT',
      'BIND_RO_MODULE',
      'REQUEST_EDIT',
      'DECIDE_EDIT_REQUEST',
      'COMPLETE_INDIVIDUAL_EDIT',
      'OPEN_COURSEWORK_GRADING',
      'REMIND_UNSUBMITTED',
    ])
    .default('SAVE_ROWS'),
  // For REQUEST_EDIT / DECIDE_EDIT_REQUEST
  scope: z.enum(['FULL', 'INDIVIDUAL']).optional(),
  studentIds: z.array(z.string()).optional(),
  reason: z.string().trim().optional(),
  requestId: z.string().optional(),
  decision: z.enum(['APPROVE', 'REJECT']).optional(),
  decisionNote: z.string().trim().optional(),
  // For BIND_RO_MODULE (TEACHER / REGISTRAR / DEPT_HEAD / ADMIN)
  planId: z.string().optional(),
  moduleId: z.string().optional(),
  selectedOutcomeCodes: z.array(z.string()).max(5).optional(),
  reset: z.boolean().optional(),
  // For SET_DEADLINES (DEPT_HEAD / ADMIN)
  streamId: z.string().optional(),
  applyAllStreams: z.boolean().optional(),
  creditDeadline: z.string().nullable().optional(),
  examDeadline: z.string().nullable().optional(),
  // For ADD_STUDENT_ROW / REMOVE_STUDENT_ROW (REGISTRAR / DEPT_HEAD / ADMIN)
  studentId: z.string().optional(),
  manualFullName: z.string().trim().optional(),
  manualIin: z.string().trim().optional(),
  rowId: z.string().optional(),
  // For UPDATE_META (REGISTRAR / DEPT_HEAD / ADMIN)
  subjectName: z.string().trim().min(2).optional(),
  academicYear: z.string().regex(/^\d{4}-\d{4}$/).optional(),
  semester: z.number().int().min(1).max(2).optional(),
  teacherId: z.string().optional(),
  groupId: z.string().optional(),
  statementNumber: z.string().trim().min(1).optional(),
  hoursTotal: z.number().int().min(1).max(1000).optional(),
  // For statement editing + Excel grid concurrency & audit
  expectedUpdatedAt: z.string().optional(),
  forceOverwrite: z.boolean().optional(),
  editSource: z.enum(['input', 'fill', 'paste', 'clear', 'undo', 'redo']).optional(),
  examDate: z.string().optional(),
  writtenStart: z.string().optional(),
  writtenEnd: z.string().optional(),
  oralStart: z.string().optional(),
  oralEnd: z.string().optional(),
  totalDurationMinutes: z.number().int().nullable().optional(),
  rows: z
    .array(
      z.object({
        id: z.string().min(1),
        admissionRating: z.number().min(0).max(100).nullable().optional(),
        ticketNumber: z.string().nullable().optional(),
        writtenScore: z.number().min(0).max(100).nullable().optional(),
        oralScore: z.number().min(0).max(100).nullable().optional(),
        examTotalScore: z.number().min(0).max(100).nullable().optional(),
        ro1: z.number().min(0).max(100).nullable().optional(),
        ro2: z.number().min(0).max(100).nullable().optional(),
        ro3: z.number().min(0).max(100).nullable().optional(),
        ro4: z.number().min(0).max(100).nullable().optional(),
        ro5: z.number().min(0).max(100).nullable().optional(),
        courseworkScore: z.number().min(0).max(100).nullable().optional(),
        creditScore: z.number().min(0).max(100).nullable().optional(),
      })
    )
    .optional(),
});

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['TEACHER', 'CURATOR', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = patchStatementSchema.parse(await req.json());
    const policy = await getPoliciesAndDeadlines();
    const isEditor = EDITOR_ROLES.includes(user.role);

    // Dept Head sets deadlines for Credit & Exam statements
    if (parsed.action === 'SET_DEADLINES') {
      if (!['DEPT_HEAD', 'ADMIN'].includes(user.role)) {
        return NextResponse.json(
          { error: 'Устанавливать дедлайны ведомостей может только Зав. отделением' },
          { status: 403 }
        );
      }

      const creditDate = parsed.creditDeadline ? new Date(parsed.creditDeadline) : null;
      const examDate = parsed.examDeadline ? new Date(parsed.examDeadline) : null;

      if (creditDate && examDate && examDate < creditDate) {
        return NextResponse.json(
          {
            error:
              'Дедлайн Экзаменационной ведомости не может быть раньше дедлайна Зачётной ведомости.',
          },
          { status: 400 }
        );
      }

      let scopeLabel = 'Все группы колледжа';

      if (parsed.applyAllStreams || (!parsed.groupId && !parsed.streamId)) {
        if (parsed.creditDeadline !== undefined) {
          await prisma.systemSetting.upsert({
            where: { key: 'credit_statement_deadline' },
            update: { value: parsed.creditDeadline || '' },
            create: {
              key: 'credit_statement_deadline',
              value: parsed.creditDeadline || '',
              description: 'Дедлайн сдачи Зачётной ведомости (Зав. отделением)',
            },
          });
        }
        if (parsed.examDeadline !== undefined) {
          await prisma.systemSetting.upsert({
            where: { key: 'exam_statement_deadline' },
            update: { value: parsed.examDeadline || '' },
            create: {
              key: 'exam_statement_deadline',
              value: parsed.examDeadline || '',
              description: 'Дедлайн сдачи Экзаменационной ведомости (Зав. отделением)',
            },
          });
        }
        await prisma.stream.updateMany({
          data: {
            ...(parsed.creditDeadline !== undefined ? { pk2Deadline: creditDate } : {}),
            ...(parsed.examDeadline !== undefined ? { examDeadline: examDate } : {}),
          },
        });
      } else if (parsed.groupId) {
        const grp = await prisma.group.findUnique({
          where: { id: parsed.groupId },
          select: { id: true, name: true },
        });
        if (!grp) {
          return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });
        }
        scopeLabel = `Группа ${grp.name}`;
        await prisma.stream.updateMany({
          where: { groupId: grp.id },
          data: {
            ...(parsed.creditDeadline !== undefined ? { pk2Deadline: creditDate } : {}),
            ...(parsed.examDeadline !== undefined ? { examDeadline: examDate } : {}),
          },
        });
      } else if (parsed.streamId) {
        await prisma.stream.update({
          where: { id: parsed.streamId },
          data: {
            ...(parsed.creditDeadline !== undefined ? { pk2Deadline: creditDate } : {}),
            ...(parsed.examDeadline !== undefined ? { examDeadline: examDate } : {}),
          },
        });
      }

      await notifyRoleGroup(
        ['TEACHER'],
        `Установлены дедлайны ведомостей (${scopeLabel})`,
        `${scopeLabel} • Зачётная ведомость: ${
          creditDate ? creditDate.toLocaleDateString('ru-RU') : 'не задан'
        } • Экзаменационная ведомость: ${
          examDate ? examDate.toLocaleDateString('ru-RU') : 'не задан'
        }.`,
        '/statements',
        'STATEMENT_DEADLINE'
      );

      return NextResponse.json({ ok: true, scopeLabel });
    }

    if (parsed.action === 'DECIDE_EDIT_REQUEST') {
      if (!isEditor) {
        return NextResponse.json(
          { error: 'Одобрять заявления на редактирование может только Зав. отделением или Офис-регистратор' },
          { status: 403 }
        );
      }
      if (!parsed.requestId || !parsed.decision) {
        return NextResponse.json(
          { error: 'Укажите requestId и decision (APPROVE / REJECT)' },
          { status: 400 }
        );
      }
      const list = await getStatementEditRequests();
      const idx = list.findIndex((r) => r.id === parsed.requestId);
      if (idx === -1) {
        return NextResponse.json({ error: 'Заявление не найдено' }, { status: 404 });
      }
      const target = list[idx];
      target.status = parsed.decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
      target.decidedAt = new Date().toISOString();
      target.decidedByName = user.fullName;
      target.decisionNote = parsed.decisionNote || null;

      if (parsed.decision === 'APPROVE' && target.scope === 'FULL') {
        await prisma.gradeStatement.update({
          where: { id: target.statementId },
          data: { status: 'DRAFT' as StatementStatus },
        });
      }

      list[idx] = target;
      await saveStatementEditRequests(list);

      await prisma.notification.create({
        data: {
          userId: target.teacherId,
          type: 'STATEMENT_EDIT_DECISION',
          title:
            parsed.decision === 'APPROVE'
              ? target.scope === 'INDIVIDUAL'
                ? `Открыта индивидуальная ведомость № ${target.statementNumber}`
                : `Ведомость № ${target.statementNumber} открыта для редактирования`
              : `Отклонено заявление по ведомости № ${target.statementNumber}`,
          body:
            parsed.decision === 'APPROVE'
              ? target.scope === 'INDIVIDUAL'
                ? `Зав. отделением (${user.fullName}) открыл редактирование по студентам: ${target.studentNames.join(', ')}.`
                : `Зав. отделением (${user.fullName}) вернул ведомость в черновик для редактирования.`
              : `Причина отказа: ${parsed.decisionNote || 'не указана'}.`,
          link: '/statements',
        },
      });

      return NextResponse.json({ ok: true, request: target });
    }

    if (parsed.action === 'REMIND_UNSUBMITTED') {
      if (!['DEPT_HEAD', 'REGISTRAR', 'DIRECTOR', 'ADMIN'].includes(user.role)) {
        return NextResponse.json(
          { error: 'Напоминать преподавателям о сдаче ведомости могут только руководство и Офис-регистратор' },
          { status: 403 }
        );
      }
      if (!parsed.streamId) {
        return NextResponse.json({ error: 'streamId обязателен' }, { status: 400 });
      }
      const targetStream = await prisma.stream.findUnique({
        where: { id: parsed.streamId },
        include: {
          subject: true,
          group: true,
          teacher: { select: { id: true, fullName: true } },
        },
      });
      if (!targetStream) {
        return NextResponse.json({ error: 'Поток не найден' }, { status: 404 });
      }
      const subjLabel = cleanSubjectDisplayName(
        targetStream.group.language === 'kk'
          ? targetStream.customTitleKk || targetStream.subject.nameKk || targetStream.subject.nameRu
          : targetStream.customTitleRu || targetStream.subject.nameRu
      );
      await prisma.$transaction(async (tx) => {
        await tx.notification.create({
          data: {
            userId: targetStream.teacherId,
            type: 'STATEMENT_REMINDER',
            title: `Напоминание: сдайте ведомость (${targetStream.group.name})`,
            body: `${user.fullName} напоминает о сдаче ведомости по предмету «${subjLabel}» (группа ${targetStream.group.name}). Проверьте оценки и нажмите «Сдать ведомость».`,
            link: '/statements',
          },
        });
        await tx.auditLog.create({
          data: {
            entityType: 'STATEMENT_REMINDER',
            entityId: targetStream.id,
            action: `Отправлено напоминание преподавателю ${targetStream.teacher.fullName}: ${targetStream.group.name} — ${subjLabel}`,
            actorId: user.id,
          },
        });
      });
      return NextResponse.json({ ok: true, teacherName: targetStream.teacher.fullName });
    }

    if (!parsed.statementId) {
      return NextResponse.json({ error: 'statementId обязателен' }, { status: 400 });
    }

    const stmt = await prisma.gradeStatement.findUnique({
      where: { id: parsed.statementId },
      include: {
        stream: { include: { subject: true, group: true } },
        rows: { include: { student: { include: { user: { select: { fullName: true } } } } } },
      },
    });
    if (!stmt) {
      return NextResponse.json({ error: 'Ведомость не найдена' }, { status: 404 });
    }

    if (parsed.action === 'BIND_RO_MODULE') {
      if (
        (user.role === 'TEACHER' || user.role === 'CURATOR') &&
        stmt.stream.teacherId !== user.id
      ) {
        return NextResponse.json({ error: 'Нет доступа к чужой ведомости' }, { status: 403 });
      }
      if (parsed.reset) {
        await saveStreamRoBinding({
          statementId: stmt.id,
          streamId: stmt.streamId,
          binding: null,
        });
        return NextResponse.json({ ok: true, reset: true });
      }
      if (!parsed.planId || !parsed.moduleId) {
        return NextResponse.json(
          { error: 'Укажите РУП (planId) и модуль (moduleId)' },
          { status: 400 }
        );
      }
      await saveStreamRoBinding({
        statementId: stmt.id,
        streamId: stmt.streamId,
        binding: {
          planId: parsed.planId,
          moduleId: parsed.moduleId,
          selectedOutcomeCodes:
            parsed.selectedOutcomeCodes && parsed.selectedOutcomeCodes.length > 0
              ? parsed.selectedOutcomeCodes.slice(0, 5)
              : undefined,
          updatedBy: user.fullName,
          updatedAt: new Date().toISOString(),
        },
      });
      return NextResponse.json({ ok: true });
    }

    // =========================================================================
    // EDITOR ACTIONS: ADD STUDENT / REMOVE STUDENT / UPDATE META / DELETE
    // =========================================================================
    if (parsed.action === 'ADD_STUDENT_ROW') {
      if (!isEditor) {
        return NextResponse.json(
          { error: 'Добавлять студентов в ведомость может только Офис-регистратор или Зав. отделением' },
          { status: 403 }
        );
      }
      if (stmt.status === 'APPROVED' && user.role !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Сначала верните утверждённую ведомость в черновик' },
          { status: 403 }
        );
      }

      let targetStudentId = parsed.studentId || '';
      let blockedByDebt = false;

      if (targetStudentId) {
        const student = await prisma.student.findUnique({
          where: { id: targetStudentId },
          select: { id: true, fundingType: true, tuitionDebt: true },
        });
        if (!student) {
          return NextResponse.json({ error: 'Студент не найден' }, { status: 404 });
        }
        blockedByDebt =
          student.fundingType === 'PAID' && student.tuitionDebt > policy.debtThreshold;
      } else if (parsed.manualFullName && parsed.manualFullName.length >= 3) {
        // Create archival GRADUATED student record so active contingent (776) is NEVER affected!
        const cleanIin = (parsed.manualIin || '').replace(/\D/g, '');
        let existingByIin =
          cleanIin.length === 12
            ? await prisma.user.findUnique({
                where: { iin: cleanIin },
                include: { studentProfile: true },
              })
            : null;

        if (existingByIin?.studentProfile) {
          targetStudentId = existingByIin.studentProfile.id;
        } else {
          const randHex = crypto.randomBytes(4).toString('hex');
          const syntheticIin =
            cleanIin.length === 12
              ? cleanIin
              : `99${String(parseInt(randHex, 16) % 10000000000).padStart(10, '0')}`;
          const login = `arch_${randHex}`;
          const email = `${login}@archive.etec.edu.kz`;
          const passwordHash = await hashPassword(crypto.randomBytes(12).toString('hex'));

          const createdStudent = await prisma.$transaction(async (tx) => {
            const u = await tx.user.create({
              data: {
                iin: syntheticIin,
                login,
                email,
                passwordHash,
                role: 'STUDENT',
                fullName: parsed.manualFullName!,
                isActive: false,
                preferredLocale: stmt.stream.group.language || 'ru',
              },
            });
            return tx.student.create({
              data: {
                userId: u.id,
                groupId: stmt.stream.groupId,
                specialtyId: stmt.stream.group.specialtyId,
                course: stmt.stream.group.course,
                subgroup: 1,
                fundingType: 'STATE_GRANT',
                admissionYear: Number(stmt.stream.academicYear.slice(0, 4)) || stmt.stream.group.admissionYear,
                status: 'GRADUATED',
              },
            });
          });
          targetStudentId = createdStudent.id;
        }
      } else {
        return NextResponse.json(
          { error: 'Выберите студента из списка или введите ФИО (от 3 символов)' },
          { status: 400 }
        );
      }

      const alreadyInStmt = await prisma.gradeStatementRow.findUnique({
        where: {
          statementId_studentId: {
            statementId: stmt.id,
            studentId: targetStudentId,
          },
        },
      });
      if (alreadyInStmt) {
        return NextResponse.json(
          { error: 'Этот студент уже добавлен в данную ведомость' },
          { status: 409 }
        );
      }

      const row = await prisma.gradeStatementRow.create({
        data: {
          statementId: stmt.id,
          studentId: targetStudentId,
          blockedByDebt,
        },
      });
      return NextResponse.json({ ok: true, row }, { status: 201 });
    }

    if (parsed.action === 'REMOVE_STUDENT_ROW') {
      if (!isEditor) {
        return NextResponse.json(
          { error: 'Убирать студентов из ведомости может только Офис-регистратор или Зав. отделением' },
          { status: 403 }
        );
      }
      if (stmt.status === 'APPROVED' && user.role !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Сначала верните утверждённую ведомость в черновик' },
          { status: 403 }
        );
      }
      if (!parsed.rowId) {
        return NextResponse.json({ error: 'rowId обязателен' }, { status: 400 });
      }
      await prisma.gradeStatementRow.deleteMany({
        where: { id: parsed.rowId, statementId: stmt.id },
      });
      return NextResponse.json({ ok: true });
    }

    if (parsed.action === 'UPDATE_META') {
      if (!isEditor) {
        return NextResponse.json(
          { error: 'Изменять реквизиты ведомости может только Офис-регистратор или Зав. отделением' },
          { status: 403 }
        );
      }
      if (stmt.status === 'APPROVED' && user.role !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Сначала верните утверждённую ведомость в черновик' },
          { status: 403 }
        );
      }

      await prisma.$transaction(async (tx) => {
        if (parsed.statementNumber && parsed.statementNumber !== stmt.number) {
          const dup = await tx.gradeStatement.findFirst({
            where: { number: parsed.statementNumber, id: { not: stmt.id } },
            select: { id: true },
          });
          if (dup) {
            throw new Error(`DUPLICATE_NUMBER:${parsed.statementNumber}`);
          }
          await tx.gradeStatement.update({
            where: { id: stmt.id },
            data: { number: parsed.statementNumber },
          });
          await tx.auditLog.create({
            data: {
              entityType: 'StatementNumber',
              entityId: stmt.id,
              action: `Изменён номер ведомости: ${stmt.number} → ${parsed.statementNumber}`,
              documentRef: parsed.statementNumber,
              actorId: user.id,
            },
          });
        }

        // Update Subject name / hours safely: if subject is shared across multiple streams, clone a dedicated subject!
        if (parsed.subjectName || parsed.hoursTotal !== undefined) {
          const streamsUsingSubject = await tx.stream.count({
            where: { subjectId: stmt.stream.subjectId },
          });
          if (streamsUsingSubject <= 1) {
            await tx.subject.update({
              where: { id: stmt.stream.subjectId },
              data: {
                ...(parsed.subjectName
                  ? {
                      nameRu: parsed.subjectName,
                      nameKk: parsed.subjectName,
                      nameEn: parsed.subjectName,
                    }
                  : {}),
                ...(parsed.hoursTotal !== undefined ? { hoursTotal: parsed.hoursTotal } : {}),
              },
            });
          } else {
            const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
            const clonedSubject = await tx.subject.create({
              data: {
                departmentId: stmt.stream.subject.departmentId,
                code: `MAN-EDIT-${rand}`,
                nameRu: parsed.subjectName || stmt.stream.subject.nameRu,
                nameKk: parsed.subjectName || stmt.stream.subject.nameKk,
                nameEn: parsed.subjectName || stmt.stream.subject.nameEn,
                credits: stmt.stream.subject.credits,
                hoursTotal: parsed.hoursTotal ?? stmt.stream.subject.hoursTotal,
                controlForm: stmt.stream.subject.controlForm,
              },
            });
            await tx.stream.update({
              where: { id: stmt.streamId },
              data: { subjectId: clonedSubject.id },
            });
          }
        }

        const streamUpdates: Record<string, unknown> = {};
        if (parsed.academicYear) streamUpdates.academicYear = parsed.academicYear;
        if (parsed.semester) streamUpdates.semester = parsed.semester;
        if (parsed.teacherId) streamUpdates.teacherId = parsed.teacherId;
        if (parsed.groupId) streamUpdates.groupId = parsed.groupId;

        if (Object.keys(streamUpdates).length > 0) {
          await tx.stream.update({
            where: { id: stmt.streamId },
            data: streamUpdates,
          });
        }
      });

      return NextResponse.json({ ok: true });
    }

    if (parsed.action === 'REQUEST_EDIT') {
      const scope = parsed.scope || 'INDIVIDUAL';
      const reason = (parsed.reason || '').trim();
      if (reason.length < 3) {
        return NextResponse.json(
          { error: 'Укажите причину онлайн-заявления (минимум 3 символа)' },
          { status: 400 }
        );
      }

      let selectedStudentIds: string[] = [];
      let selectedStudentNames: string[] = [];
      if (scope === 'INDIVIDUAL') {
        const requestedIds = parsed.studentIds || [];
        const matchedRows = stmt.rows.filter((r) => requestedIds.includes(r.studentId));
        if (matchedRows.length === 0) {
          return NextResponse.json(
            { error: 'Выберите хотя бы 1 студента для индивидуальной ведомости' },
            { status: 400 }
          );
        }
        selectedStudentIds = matchedRows.map((r) => r.studentId);
        selectedStudentNames = matchedRows.map((r) => r.student.user.fullName);
      }

      const list = await getStatementEditRequests();
      const newReq: StatementEditRequest = {
        id: createEditRequestId(),
        statementId: stmt.id,
        statementNumber: stmt.number,
        statementType: stmt.type as 'CREDIT' | 'EXAM',
        groupName: stmt.stream.group.name,
        subjectName: cleanSubjectDisplayName(stmt.stream.subject.nameRu),
        teacherId: user.id,
        teacherName: user.fullName,
        scope,
        studentIds: selectedStudentIds,
        studentNames: selectedStudentNames,
        reason,
        status: 'PENDING',
        createdAt: new Date().toISOString(),
      };
      list.unshift(newReq);
      await saveStatementEditRequests(list);

      await notifyRoleGroup(
        ['DEPT_HEAD', 'REGISTRAR', 'ADMIN'],
        scope === 'INDIVIDUAL'
          ? `Заявление на индивидуальную ведомость № ${stmt.number}`
          : `Заявление на редактирование ведомости № ${stmt.number}`,
        `${user.fullName} • Группа ${stmt.stream.group.name} (${cleanSubjectDisplayName(
          stmt.stream.subject.nameRu
        )})${
          scope === 'INDIVIDUAL'
            ? ` • Студенты: ${selectedStudentNames.join(', ')}`
            : ' • Вся ведомость'
        }. Причина: ${reason}`,
        '/statements',
        'STATEMENT_EDIT_REQUEST'
      );

      return NextResponse.json({ ok: true, request: newReq }, { status: 201 });
    }

    if (parsed.action === 'DELETE_STATEMENT') {
      const isOwnDraftTeacher =
        (user.role === 'TEACHER' || user.role === 'CURATOR') &&
        stmt.stream.teacherId === user.id &&
        stmt.status === 'DRAFT';

      if (!isEditor && !isOwnDraftTeacher) {
        return NextResponse.json(
          {
            error:
              stmt.status === 'DRAFT'
                ? 'Удалять чужую ведомость может только Офис-регистратор или Зав. отделением'
                : 'Сданную или утверждённую ведомость может удалить только Зав. отделением или Офис-регистратор',
          },
          { status: 403 }
        );
      }

      await prisma.$transaction(async (tx) => {
        await tx.gradeStatement.delete({ where: { id: stmt.id } });
        if (stmt.stream.code.startsWith('MAN-')) {
          const [otherStmts, gradesCount, schedCount] = await Promise.all([
            tx.gradeStatement.count({ where: { streamId: stmt.streamId } }),
            tx.grade.count({ where: { streamId: stmt.streamId } }),
            tx.schedule.count({ where: { streamId: stmt.streamId } }),
          ]);
          if (otherStmts === 0 && gradesCount === 0 && schedCount === 0) {
            await tx.stream.delete({ where: { id: stmt.streamId } });
          }
        }
      });
      return NextResponse.json({ ok: true, deleted: true });
    }

    if (parsed.action === 'APPROVE') {
      if (!isEditor) {
        return NextResponse.json(
          { error: 'Утверждать ведомость может только Офис-регистратор или Зав. отделением' },
          { status: 403 }
        );
      }

      // Б-57: Block approving one's own statement (including across linked accounts, e.g. admin + ramazanov.e)
      const streamTeacher = await prisma.user.findUnique({
        where: { id: stmt.stream.teacherId },
        select: { id: true, widgetConfigJson: true },
      });
      if (
        areSamePerson(
          { id: user.id, widgetConfigJson: user.widgetConfigJson },
          streamTeacher
        )
      ) {
        return NextResponse.json(
          {
            error:
              'Свою ведомость утвердить нельзя, в том числе из второй связанной учётной записи. Её должен утвердить заведующий отделением.',
          },
          { status: 403 }
        );
      }

      // Section 1.9: If a staff member submitted on behalf of the teacher, ANOTHER person must approve!
      if (
        stmt.submittedBy &&
        stmt.submittedBy !== stmt.stream.teacherId &&
        stmt.submittedBy === user.id
      ) {
        return NextResponse.json(
          {
            error:
              'Ведомость сдал сотрудник вместо преподавателя — утвердить её должен другой сотрудник (разделение ролей, п. 1.9).',
          },
          { status: 403 }
        );
      }

      // Section 1.3: Block approving an EXAM statement with empty exam scores or missing CREDIT statement
      if (stmt.type === 'EXAM' && !stmt.stream.code.startsWith('MAN-')) {
        const hasAnyExamScore = stmt.rows.some(
          (r) => r.examTotalScore !== null || r.writtenScore !== null || r.oralScore !== null
        );
        if (!hasAnyExamScore) {
          return NextResponse.json(
            {
              error: `Нельзя утвердить экзаменационную ведомость № ${stmt.number}: баллы экзамена пустые (п. 1.3).`,
            },
            { status: 400 }
          );
        }
        const creditSibling = await prisma.gradeStatement.findFirst({
          where: { streamId: stmt.streamId, type: 'CREDIT' },
          select: { id: true, status: true },
        });
        if (!creditSibling) {
          return NextResponse.json(
            {
              error: `Нельзя утвердить экзаменационную ведомость № ${stmt.number}: нет зачётной ведомости, итог 60/40 невозможно рассчитать (п. 1.3).`,
            },
            { status: 400 }
          );
        }
      }

      await prisma.gradeStatement.update({
        where: { id: stmt.id },
        data: {
          status: 'APPROVED' as StatementStatus,
          approvedAt: new Date(),
          approvedBy: user.id,
        },
      });
      return NextResponse.json({ ok: true, status: 'APPROVED' });
    }

    if (parsed.action === 'REOPEN') {
      if (!isEditor) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      await prisma.gradeStatement.update({
        where: { id: stmt.id },
        data: { status: 'DRAFT' as StatementStatus },
      });
      return NextResponse.json({ ok: true, status: 'DRAFT' });
    }

    if (parsed.action === 'OPEN_COURSEWORK_GRADING') {
      if (user.role !== 'ADMIN') {
        return NextResponse.json(
          { error: 'Открыть утверждённую ведомость для курсовой может только суперадминистратор.' },
          { status: 403 }
        );
      }
      await prisma.$transaction(async (tx) => {
        await tx.stream.update({
          where: { id: stmt.streamId },
          data: { courseworkOpenForGrading: true },
        });
        await tx.auditLog.create({
          data: {
            entityType: 'COURSEWORK',
            entityId: stmt.id,
            action: `Открыт столбец «Курсовая» в ведомости ${stmt.number} (РО остались заблокированы)`,
            documentRef: stmt.number,
            actorId: user.id,
          },
        });
      });
      return NextResponse.json({ ok: true, courseworkOpenForGrading: true });
    }

    const isTeacherRole = user.role === 'TEACHER' || user.role === 'CURATOR';
    if (isTeacherRole && stmt.stream.teacherId !== user.id) {
      return NextResponse.json(
        { error: 'Нельзя изменять чужую ведомость' },
        { status: 403 }
      );
    }

    const siblingStmts = await prisma.gradeStatement.findMany({
      where: { streamId: stmt.streamId },
      select: { id: true, type: true },
    });
    const hasCreditSibling = siblingStmts.some((s) => s.type === 'CREDIT');
    const courseworkApplies =
      stmt.stream.courseworkEnabled &&
      (stmt.type === 'CREDIT' || !hasCreditSibling);
    const courseworkOnlyUnlock =
      courseworkApplies &&
      stmt.stream.courseworkOpenForGrading &&
      (stmt.status === 'SUBMITTED' || stmt.status === 'APPROVED');

    const individualGrant =
      stmt.status === 'APPROVED' && !isEditor
        ? await getActiveIndividualGrant(stmt.id, user.id)
        : null;

    if (stmt.status === 'SUBMITTED' && !isEditor && !courseworkOnlyUnlock) {
      return NextResponse.json(
        { error: 'Сданная ведомость закрыта для редактирования.' },
        { status: 403 }
      );
    }

    if (stmt.status === 'APPROVED' && !isEditor && !individualGrant && !courseworkOnlyUnlock) {
      return NextResponse.json(
        {
          error:
            'Утверждённая ведомость заблокирована. Отправьте онлайн-заявление Зав. отделению на редактирование или индивидуальную ведомость.',
        },
        { status: 403 }
      );
    }

    // Optimistic concurrency check: if another person saved newer changes, surface both values instead of silently overwriting
    if (
      parsed.expectedUpdatedAt &&
      !parsed.forceOverwrite &&
      stmt.updatedAt.toISOString() !== parsed.expectedUpdatedAt &&
      parsed.rows &&
      parsed.rows.length > 0
    ) {
      const rowMapCheck = new Map(stmt.rows.map((r) => [r.id, r]));
      const fieldLabels: Array<[keyof (typeof parsed.rows)[number], string]> = [
        ['ro1', 'ОН 1'],
        ['ro2', 'ОН 2'],
        ['ro3', 'ОН 3'],
        ['ro4', 'ОН 4'],
        ['ro5', 'ОН 5'],
        ['creditScore', 'Зачёт'],
        ['writtenScore', 'Письм.'],
        ['oralScore', 'Устн.'],
        ['admissionRating', 'РД'],
      ];
      const conflicts: Array<{
        studentName: string;
        field: string;
        serverValue: number | null;
        clientValue: number | null;
      }> = [];
      for (const r of parsed.rows) {
        const ex = rowMapCheck.get(r.id);
        if (!ex) continue;
        for (const [k, label] of fieldLabels) {
          const clientVal = (r[k] as number | null | undefined) ?? null;
          const serverVal = (ex[k as keyof typeof ex] as number | null | undefined) ?? null;
          if (clientVal !== serverVal) {
            conflicts.push({
              studentName: ex.student.user.fullName,
              field: label,
              serverValue: serverVal,
              clientValue: clientVal,
            });
          }
        }
      }
      if (conflicts.length > 0) {
        return NextResponse.json(
          {
            conflict: true,
            serverUpdatedAt: stmt.updatedAt.toISOString(),
            error:
              'Ведомость была изменена другим пользователем. Проверьте отличающиеся оценки перед перезаписью.',
            conflicts: conflicts.slice(0, 20),
          },
          { status: 409 }
        );
      }
    }

    const allowedIndividualIds = individualGrant
      ? new Set(individualGrant.studentIds)
      : null;

    const SOURCE_LABELS: Record<string, string> = {
      input: 'ввод',
      fill: 'протягивание',
      paste: 'вставка',
      clear: 'очистка',
      undo: 'отмена',
      redo: 'повтор',
    };
    const sourceLabel = SOURCE_LABELS[parsed.editSource || 'input'] || 'ввод';

    const rowUpdates: Array<{
      id: string;
      data: Record<string, unknown>;
      audits: Array<{ studentName: string; fieldLabel: string; oldVal: unknown; newVal: unknown }>;
    }> = [];

    if (parsed.rows && parsed.rows.length > 0) {
      // Server-side subgroup guard for teachers (Б-28)
      if (isTeacherRole && stmt.stream.subgroup > 0) {
        for (const r of parsed.rows) {
          const ex = stmt.rows.find((row) => row.id === r.id);
          if (!ex) continue;
          const allowed = await isStudentAllowedInStream(stmt.stream, ex.studentId);
          if (!allowed) {
            return NextResponse.json(
              { error: 'Доступ запрещён: студент относится к другой подгруппе.' },
              { status: 403 }
            );
          }
        }
      }

      const rowMap = new Map(stmt.rows.map((r) => [r.id, r]));
      for (const r of parsed.rows) {
        const existing = rowMap.get(r.id);
        if (!existing) continue;
        if (allowedIndividualIds && !allowedIndividualIds.has(existing.studentId)) {
          continue;
        }

        const isDebtBlocked =
          existing.student.fundingType === 'PAID' &&
          existing.student.tuitionDebt > policy.debtThreshold;

        if (
          policy.debtHardBlock &&
          isDebtBlocked &&
          (r.examTotalScore !== null || r.writtenScore !== null || r.oralScore !== null)
        ) {
          return NextResponse.json(
            {
              error: `Включена жёсткая блокировка: у студента долг свыше ${policy.debtThreshold.toLocaleString('ru-RU')} ₸. Ввод экзаменационной оценки запрещён.`,
            },
            { status: 403 }
          );
        }

        // In coursework-only unlock mode on APPROVED/SUBMITTED statement, ONLY courseworkScore may change — all RO/exam/credit inputs stay locked!
        const nextRo1 = courseworkOnlyUnlock ? existing.ro1 : (r.ro1 ?? null);
        const nextRo2 = courseworkOnlyUnlock ? existing.ro2 : (r.ro2 ?? null);
        const nextRo3 = courseworkOnlyUnlock ? existing.ro3 : (r.ro3 ?? null);
        const nextRo4 = courseworkOnlyUnlock ? existing.ro4 : (r.ro4 ?? null);
        const nextRo5 = courseworkOnlyUnlock ? existing.ro5 : (r.ro5 ?? null);
        const nextWritten = courseworkOnlyUnlock ? existing.writtenScore : (r.writtenScore ?? null);
        const nextOral = courseworkOnlyUnlock ? existing.oralScore : (r.oralScore ?? null);
        const nextExamTotal = courseworkOnlyUnlock ? existing.examTotalScore : (r.examTotalScore ?? null);
        const nextCoursework = courseworkApplies
          ? (r.courseworkScore !== undefined ? r.courseworkScore : existing.courseworkScore)
          : existing.courseworkScore;

        // Editors (Registrar / Dept Head / Admin) can manually edit admissionRating (РД) for archival statements
        const effectiveRd =
          !courseworkOnlyUnlock && isEditor && r.admissionRating !== undefined
            ? r.admissionRating
            : existing.admissionRating;

        // Preserve teacher's explicit manual creditScore unless auto-filled
        const rawCreditInput = courseworkOnlyUnlock
          ? (existing.creditScore !== existing.roAvg ? existing.creditScore : null)
          : (r.creditScore ?? null);

        const calc = calculateStatementRowScores({
          statementType: stmt.type === 'EXAM' ? 'EXAM' : 'CREDIT',
          roScores: [nextRo1, nextRo2, nextRo3, nextRo4, nextRo5],
          extraAssessmentEnabled: courseworkApplies,
          extraAssessmentScore: nextCoursework,
          creditScore: rawCreditInput,
          admissionRating: effectiveRd,
          writtenScore: nextWritten,
          oralScore: nextOral,
          examTotalScore: nextExamTotal,
          preserveExistingWhenMissingExtra:
            stmt.status === 'SUBMITTED' || stmt.status === 'APPROVED'
              ? {
                  roAvg: existing.roAvg,
                  creditScore: existing.creditScore,
                  finalScore: existing.finalScore,
                  letter: existing.letter,
                  gpa: existing.gpa,
                  traditional: existing.traditional,
                }
              : null,
        });

        const cwLabel = stmt.stream.courseworkLabelRu || 'Курсовая';

        // Track per-cell grade changes for AuditLog (including old -> new final score!)
        const audits: Array<{ studentName: string; fieldLabel: string; oldVal: unknown; newVal: unknown }> = [];
        const tracked: Array<[string, unknown, unknown]> =
          stmt.type === 'EXAM'
            ? [
                ['РД', existing.admissionRating, effectiveRd],
                ...(courseworkApplies ? [[cwLabel, existing.courseworkScore, nextCoursework] as [string, unknown, unknown]] : []),
                ['Письм.', existing.writtenScore, nextWritten],
                ['Устн.', existing.oralScore, nextOral],
                ...(existing.finalScore !== calc.finalScore ? [['Итог', existing.finalScore, calc.finalScore] as [string, unknown, unknown]] : []),
              ]
            : [
                ['ОН 1', existing.ro1, nextRo1],
                ['ОН 2', existing.ro2, nextRo2],
                ['ОН 3', existing.ro3, nextRo3],
                ['ОН 4', existing.ro4, nextRo4],
                ['ОН 5', existing.ro5, nextRo5],
                ...(courseworkApplies ? [[cwLabel, existing.courseworkScore, nextCoursework] as [string, unknown, unknown]] : []),
                ['Зачёт', existing.creditScore, calc.creditScore],
                ...(existing.finalScore !== calc.finalScore ? [['Итог', existing.finalScore, calc.finalScore] as [string, unknown, unknown]] : []),
              ];
        for (const [label, oldV, newV] of tracked) {
          if (oldV !== newV) {
            audits.push({
              studentName: existing.student.user.fullName,
              fieldLabel: label,
              oldVal: oldV,
              newVal: newV,
            });
          }
        }

        rowUpdates.push({
          id: existing.id,
          data: {
            admissionRating: effectiveRd,
            ticketNumber: courseworkOnlyUnlock ? existing.ticketNumber : (r.ticketNumber ?? null),
            writtenScore: nextWritten,
            oralScore: nextOral,
            examTotalScore: calc.examTotalScore,
            ro1: nextRo1,
            ro2: nextRo2,
            ro3: nextRo3,
            ro4: nextRo4,
            ro5: nextRo5,
            courseworkScore: nextCoursework,
            roAvg: calc.roAvg,
            creditScore: calc.creditScore,
            finalScore: calc.finalScore,
            letter: calc.letter,
            gpa: calc.gpa,
            traditional: calc.traditional,
            blockedByDebt: isDebtBlocked,
          },
          audits,
        });
      }
    }

    // Block SUBMIT if coursework applies and ANY student still has empty courseworkScore (0 is valid, null is missing!)
    if (parsed.action === 'SUBMIT' && courseworkApplies) {
      const updatedCwById = new Map(
        rowUpdates.map((u) => [u.id, u.data.courseworkScore as number | null])
      );
      const missingCount = stmt.rows.filter((row) => {
        const val = updatedCwById.has(row.id)
          ? updatedCwById.get(row.id)
          : row.courseworkScore;
        return val === null || val === undefined;
      }).length;
      if (missingCount > 0) {
        return NextResponse.json(
          {
            error: `Нельзя сдать ведомость: нет оценки за курсовую у ${missingCount} студентов.`,
            missingCourseworkCount: missingCount,
          },
          { status: 400 }
        );
      }
    }

    // Block SUBMIT of EXAM statement if exam scores are completely empty (section 1.3)
    if (parsed.action === 'SUBMIT' && stmt.type === 'EXAM' && !stmt.stream.code.startsWith('MAN-')) {
      const updatedByRowId = new Map(rowUpdates.map((u) => [u.id, u.data]));
      const anyExamScore = stmt.rows.some((row) => {
        const upd = updatedByRowId.get(row.id);
        const w = upd ? (upd.writtenScore as number | null) : row.writtenScore;
        const o = upd ? (upd.oralScore as number | null) : row.oralScore;
        const t = upd ? (upd.examTotalScore as number | null) : row.examTotalScore;
        return w !== null || o !== null || t !== null;
      });
      if (!anyExamScore) {
        return NextResponse.json(
          {
            error: `Нельзя сдать экзаменационную ведомость № ${stmt.number}: не заполнены баллы экзамена (п. 1.3).`,
          },
          { status: 400 }
        );
      }
    }

    const courseworkScoresChangedInUnlock =
      courseworkOnlyUnlock &&
      rowUpdates.some((u) => u.audits.some((a) => a.fieldLabel === (stmt.stream.courseworkLabelRu || 'Курсовая')));

    const updatedStmt = await prisma.$transaction(async (tx) => {
      for (const u of rowUpdates) {
        await tx.gradeStatementRow.update({
          where: { id: u.id },
          data: u.data,
        });
      }
      const auditCreates = rowUpdates.flatMap((u) =>
        u.audits.map((a) => ({
          entityType: 'StatementRow',
          entityId: u.id,
          action: `${a.studentName} · ${a.fieldLabel}: ${a.oldVal ?? '—'} → ${a.newVal ?? '—'}`,
          reason: `Способ: ${sourceLabel}`,
          documentRef: stmt.number,
          actorId: user.id,
        }))
      );
      if (auditCreates.length > 0) {
        await tx.auditLog.createMany({ data: auditCreates });
      }

      // Section 1.3: Whenever a CREDIT statement is updated, immediately recalculate sibling EXAM
      // statement rows (admissionRating + 60/40 finalScore + letter/GPA) and write old->new AuditLog!
      if (stmt.type === 'CREDIT' && rowUpdates.length > 0) {
        const siblingExam = await tx.gradeStatement.findFirst({
          where: { streamId: stmt.streamId, type: 'EXAM' },
          include: {
            rows: {
              include: { student: { include: { user: { select: { fullName: true } } } } },
            },
          },
        });
        if (siblingExam) {
          const updatedCreditByStudent = new Map<string, number | null>();
          const rowIdToStuId = new Map(stmt.rows.map((r) => [r.id, r.studentId]));
          for (const u of rowUpdates) {
            const sid = rowIdToStuId.get(u.id);
            if (sid) {
              updatedCreditByStudent.set(
                sid,
                (u.data.finalScore as number | null) ?? (u.data.roAvg as number | null) ?? null
              );
            }
          }
          const examRecalcAudits: Array<{
            entityType: string;
            entityId: string;
            action: string;
            reason: string;
            documentRef: string;
            actorId: string;
          }> = [];
          for (const er of siblingExam.rows) {
            if (!updatedCreditByStudent.has(er.studentId)) continue;
            const newCredit = updatedCreditByStudent.get(er.studentId);
            if (newCredit === null || newCredit === undefined) continue;
            const eScore = er.examTotalScore;
            if (eScore === null || eScore === undefined) continue;
            const newFinal = calculateExamFinal6040(newCredit, eScore);
            if (newFinal === null) continue;
            if (
              er.admissionRating !== newCredit ||
              er.finalScore === null ||
              Math.abs(er.finalScore - newFinal) > 0.05
            ) {
              const meta = scoreToGradeMeta(newFinal);
              await tx.gradeStatementRow.update({
                where: { id: er.id },
                data: {
                  admissionRating: newCredit,
                  finalScore: newFinal,
                  letter: meta.letter,
                  gpa: meta.gpa,
                  traditional: meta.traditionalRu,
                },
              });
              examRecalcAudits.push({
                entityType: 'StatementRow',
                entityId: er.id,
                action: `${er.student.user.fullName} · Итог 60/40: ${er.finalScore ?? '—'} → ${newFinal} (зачёт ${er.admissionRating ?? '—'} → ${newCredit}, экзамен ${eScore})`,
                reason: 'пересчёт 60/40 после изменения зачётной ведомости',
                documentRef: siblingExam.number,
                actorId: user.id,
              });
            }
          }
          if (examRecalcAudits.length > 0) {
            await tx.auditLog.createMany({ data: examRecalcAudits });
          }
        }
      }
      if (courseworkScoresChangedInUnlock) {
        await tx.stream.update({
          where: { id: stmt.streamId },
          data: { courseworkOpenForGrading: false },
        });
      }
      return tx.gradeStatement.update({
        where: { id: stmt.id },
        data: {
          ...(parsed.examDate ? { examDate: new Date(parsed.examDate) } : {}),
          ...(parsed.writtenStart !== undefined ? { writtenStart: parsed.writtenStart } : {}),
          ...(parsed.writtenEnd !== undefined ? { writtenEnd: parsed.writtenEnd } : {}),
          ...(parsed.oralStart !== undefined ? { oralStart: parsed.oralStart } : {}),
          ...(parsed.oralEnd !== undefined ? { oralEnd: parsed.oralEnd } : {}),
          ...(parsed.totalDurationMinutes !== undefined
            ? { totalDurationMinutes: parsed.totalDurationMinutes }
            : {}),
          ...(parsed.action === 'SUBMIT'
            ? {
                status: 'SUBMITTED' as StatementStatus,
                submittedAt: new Date(),
                submittedBy: user.id,
              }
            : courseworkScoresChangedInUnlock
            ? {
                // After coursework is entered on a previously APPROVED/SUBMITTED statement,
                // return to DRAFT so it is re-submitted & re-approved with updated final scores.
                status: 'DRAFT' as StatementStatus,
              }
            : {}),
        },
        select: { updatedAt: true, status: true },
      });
    });

    if (parsed.action === 'COMPLETE_INDIVIDUAL_EDIT' && individualGrant) {
      const list = await getStatementEditRequests();
      const idx = list.findIndex((r) => r.id === individualGrant.id);
      if (idx !== -1) {
        list[idx] = { ...list[idx], status: 'COMPLETED' };
        await saveStatementEditRequests(list);
      }
      await notifyRoleGroup(
        ['DEPT_HEAD', 'REGISTRAR'],
        `Заполнена индивидуальная ведомость № ${stmt.number}`,
        `${user.fullName} обновил оценки по индивидуальной ведомости (${individualGrant.studentNames.join(', ')}) — группа ${stmt.stream.group.name}.`,
        '/statements',
        'STATEMENT_INDIVIDUAL_COMPLETED'
      );
    }

    return NextResponse.json({
      ok: true,
      status: updatedStmt.status,
      updatedAt: updatedStmt.updatedAt.toISOString(),
    });
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('DUPLICATE_NUMBER:')) {
      const dupNum = err.message.slice('DUPLICATE_NUMBER:'.length);
      return NextResponse.json(
        { error: `Номер ведомости «${dupNum}» уже занят. Выберите свободный номер (п. 1.7).` },
        { status: 409 }
      );
    }
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || 'Некорректные данные ведомости' },
        { status: 400 }
      );
    }
    console.error('[Statements PATCH]', err);
    return NextResponse.json({ error: 'Ошибка обновления ведомости' }, { status: 400 });
  }
}
