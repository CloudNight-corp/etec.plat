import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { buildContentDisposition, buildPortalFileName, formatSemesterPeriod } from '@/lib/file-name';
import type { ExcludedStipendStudentItem } from '@/lib/list-reconciler';
import { isStatementInTargetSemester } from '@/lib/semester-resolution';
import { extractContingentMeta } from '@/lib/contingent-meta';
import { compareKzRu } from '@/lib/kz-sort';
import { notifyStaffUser } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';
import {
  evaluateGroupRupReadiness,
  GRADING_ROUND_SETTING_KEY,
  parseRupReadinessRules,
  RUP_READINESS_RULES_SETTING_KEY,
  type RupReadinessRulesConfig,
  type StreamForReadiness,
} from '@/lib/rup-readiness';
import { isStatusPublished } from '@/lib/statement-visibility';
import {
  auditContingentStipendAnomalies,
  calculateStudentStipend,
  parseStipendRules,
  STIPEND_RULES_SETTING_KEY,
  type DisabilityKind,
  type StipendRulesConfig,
  type StudentStipendDecision,
  type StudentSubjectScoreInput,
} from '@/lib/stipend-calc';
import {
  detectPostFreezeChanges,
  generateStipendExcelBuffer,
  generateStipendOrderDocxBuffer,
  generateStipendPdfBuffer,
  type FrozenStipendSnapshotPayload,
  type FrozenStipendStudentRecord,
  type PostFreezeChangeAlert,
} from '@/lib/stipend-export';

const VIEW_ROLES = ['ADMIN', 'REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'ACCOUNTANT'] as const;
const EDIT_ROLES = ['ADMIN', 'REGISTRAR', 'DEPT_HEAD'] as const;

async function upsertSetting(key: string, value: string, description: string) {
  await prisma.systemSetting.upsert({
    where: { key },
    update: { value, description },
    create: { key, value, description },
  });
}

async function buildStipendWorkspaceData(params: {
  academicYear: string;
  semester: number;
  filterGroupId?: string | null;
}) {
  const { academicYear, semester, filterGroupId } = params;

  const [groups, readinessSetting, stipendRulesSetting, roundSetting, snapshots] =
    await Promise.all([
      prisma.group.findMany({
        where: {
          ...(filterGroupId ? { id: filterGroupId } : {}),
          students: {
            some: {
              fundingType: 'STATE_GRANT',
              status: { in: ['ACTIVE', 'ACADEMIC_LEAVE'] },
            },
          },
        },
        include: {
          specialty: { select: { code: true, nameRu: true } },
          students: {
            where: {
              fundingType: 'STATE_GRANT',
              status: { in: ['ACTIVE', 'ACADEMIC_LEAVE'] },
            },
            include: {
              user: {
                select: {
                  id: true,
                  fullName: true,
                  iin: true,
                  widgetConfigJson: true,
                },
              },
            },
          },
          streams: {
            where: {
              isArchived: false,
              academicYear,
            },
            include: {
              subject: {
                select: {
                  id: true,
                  code: true,
                  nameRu: true,
                  nameKk: true,
                  controlForm: true,
                },
              },
              teacher: { select: { id: true, fullName: true } },
              statements: {
                include: {
                  rows: true,
                },
              },
            },
          },
        },
        orderBy: [{ course: 'asc' }, { name: 'asc' }],
      }),
      prisma.systemSetting.findUnique({ where: { key: RUP_READINESS_RULES_SETTING_KEY } }),
      prisma.systemSetting.findUnique({ where: { key: STIPEND_RULES_SETTING_KEY } }),
      prisma.systemSetting.findUnique({ where: { key: GRADING_ROUND_SETTING_KEY } }),
      prisma.stipendSnapshot.findMany({
        where: { academicYear, semester },
        orderBy: [{ createdAt: 'desc' }, { version: 'desc' }],
        take: 40,
      }),
    ]);

  const readinessRules: RupReadinessRulesConfig = parseRupReadinessRules(
    readinessSetting?.value
  );
  const stipendRules: StipendRulesConfig = parseStipendRules(stipendRulesSetting?.value);
  const roundFirst = roundSetting?.value === 'true';

  const allStudentsOut: Array<
    FrozenStipendStudentRecord & {
      status: string;
      preliminaryDecision: StudentStipendDecision['preliminaryDecision'];
      preliminaryLabelRu: string;
      needsReview: boolean;
      reviewReasons: string[];
      specialCategories: string[];
      previousAmountKzt: number;
      override: StipendRulesConfig['studentOverrides'][string] | null;
    }
  > = [];

  const targetSem: 1 | 2 = semester === 2 ? 2 : 1;
  const excludedStudents: ExcludedStipendStudentItem[] = [];
  const groupsOut = [];
  const contingentAuditInputs: Array<{
    id: string;
    groupName: string;
    fullName: string;
    specialtyCode: string;
    scholarshipAmount: number;
    specialCategories: NonNullable<ReturnType<typeof extractContingentMeta>>['specialCategories'];
    stipendTier?: string;
  }> = [];

  for (const grp of groups) {
    const sortedGrantStudents = [...grp.students].sort((a, b) =>
      compareKzRu(a.user.fullName, b.user.fullName)
    );
    const studentNamesById: Record<string, string> = Object.fromEntries(
      sortedGrantStudents.map((s) => [s.id, s.user.fullName])
    );

    // Б-64: Keep streams matching targetSem OR having published statements submitted in targetSem (incl. practice!)
    const effectiveStreams = grp.streams
      .map((s) => {
        const matchingStmts = s.statements.filter((sm) =>
          isStatementInTargetSemester(sm, s.semester, targetSem)
        );
        const hasPub = matchingStmts.some((sm) => isStatusPublished(sm.status));
        if (s.semester === targetSem || hasPub) {
          return { ...s, statements: matchingStmts };
        }
        return null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const readiness = evaluateGroupRupReadiness({
      groupName: grp.name,
      groupLanguage: grp.language,
      semester,
      streams: effectiveStreams as unknown as StreamForReadiness[],
      rules: readinessRules,
      studentNamesById,
    });

    const ignoredSet = new Set(readiness.ignoredStatementIds);
    const emptyExamSet = new Set(readiness.emptyExamStatements.map((e) => e.statementId));
    const examNoCreditSet = new Set(readiness.examWithoutCredit.map((e) => e.statementId));
    const streamById = new Map(effectiveStreams.map((s) => [s.id, s]));
    const matchedStreamIdsSet = new Set(readiness.subjects.flatMap((rs) => rs.matchedStreamIds));

    let enhCount = 0;
    let stdCount = 0;
    let noneCount = 0;
    let reviewCount = 0;
    let awaitingRetakeCount = 0;
    let groupTotalAmount = 0;

    for (const st of sortedGrantStudents) {
      const meta = extractContingentMeta(st.user.widgetConfigJson);
      const specialCategories = meta?.specialCategories || [];
      contingentAuditInputs.push({
        id: st.id,
        groupName: grp.name,
        fullName: st.user.fullName,
        specialtyCode: grp.specialty?.code || '',
        scholarshipAmount: st.scholarshipAmount || 0,
        specialCategories,
        stipendTier: meta?.stipendTier,
      });

      const subjectScores: StudentSubjectScoreInput[] = [];

      if (readiness.hasRupCatalog) {
        for (const rSubj of readiness.subjects) {
          if (rSubj.notTaughtReason) continue;
          let bestScore: number | null = null;
          const refs: string[] = [];
          let examScoreVal: number | null = null;
          let creditScoreVal: number | null = null;
          const examRefs: string[] = [];
          const creditRefs: string[] = [];

          for (const sid of rSubj.matchedStreamIds) {
            const stream = streamById.get(sid);
            if (!stream) continue;
            const pubStmts = stream.statements.filter(
              (sm) => isStatusPublished(sm.status) && !ignoredSet.has(sm.id)
            );
            const creditStmt = pubStmts.find((sm) => sm.type === 'CREDIT');
            const examStmt = pubStmts.find(
              (sm) =>
                sm.type === 'EXAM' &&
                !emptyExamSet.has(sm.id) &&
                !examNoCreditSet.has(sm.id)
            );

            const cRow = creditStmt?.rows.find(
              (r) => r.studentId === st.id && r.finalScore !== null
            );
            if (cRow && cRow.finalScore !== null) {
              if (creditScoreVal === null || cRow.finalScore > creditScoreVal) {
                creditScoreVal = cRow.finalScore;
                creditRefs.length = 0;
                creditRefs.push(creditStmt!.number);
              }
            }

            const eRow = examStmt?.rows.find(
              (r) => r.studentId === st.id && r.finalScore !== null
            );
            if (eRow && eRow.finalScore !== null) {
              if (examScoreVal === null || eRow.finalScore > examScoreVal) {
                examScoreVal = eRow.finalScore;
                examRefs.length = 0;
                if (creditStmt) examRefs.push(creditStmt.number);
                examRefs.push(examStmt!.number);
              }
            }
          }

          if (examScoreVal !== null) {
            bestScore = examScoreVal;
            refs.push(...examRefs);
          } else if (creditScoreVal !== null) {
            bestScore = creditScoreVal;
            refs.push(...creditRefs);
          }

          subjectScores.push({
            subjectName: rSubj.displayName,
            score: bestScore,
            statementNumbers: Array.from(new Set(refs)),
          });
        }

        // Б-64: Include published practice streams (and any unmatched published streams) just like summary!
        for (const stream of effectiveStreams) {
          if (matchedStreamIdsSet.has(stream.id)) continue;
          const pubStmts = stream.statements.filter(
            (sm) => isStatusPublished(sm.status) && !ignoredSet.has(sm.id)
          );
          if (pubStmts.length === 0) continue;
          const creditStmt = pubStmts.find((sm) => sm.type === 'CREDIT');
          const examStmt = pubStmts.find(
            (sm) =>
              sm.type === 'EXAM' &&
              !emptyExamSet.has(sm.id) &&
              !examNoCreditSet.has(sm.id)
          );
          const eRow = examStmt?.rows.find((r) => r.studentId === st.id && r.finalScore !== null);
          const cRow = creditStmt?.rows.find((r) => r.studentId === st.id && r.finalScore !== null);
          const score = eRow?.finalScore ?? cRow?.finalScore ?? null;
          if (score === null && !stream.isPractice) continue;
          const refs = [creditStmt?.number, examStmt?.number].filter((x): x is string => Boolean(x));
          subjectScores.push({
            subjectName: stream.customTitleRu || stream.subject.nameRu,
            score,
            statementNumbers: refs,
          });
        }
      } else {
        // Fallback when group is outside the RUP Excel catalog
        for (const stream of effectiveStreams) {
          const pubStmts = stream.statements.filter(
            (sm) => isStatusPublished(sm.status) && !ignoredSet.has(sm.id)
          );
          if (pubStmts.length === 0) continue;
          const creditStmt = pubStmts.find((sm) => sm.type === 'CREDIT');
          const examStmt = pubStmts.find(
            (sm) =>
              sm.type === 'EXAM' &&
              !emptyExamSet.has(sm.id) &&
              !examNoCreditSet.has(sm.id)
          );
          const eRow = examStmt?.rows.find((r) => r.studentId === st.id && r.finalScore !== null);
          const cRow = creditStmt?.rows.find((r) => r.studentId === st.id && r.finalScore !== null);
          const score = eRow?.finalScore ?? cRow?.finalScore ?? null;
          const refs = [creditStmt?.number, examStmt?.number].filter((x): x is string => Boolean(x));
          subjectScores.push({
            subjectName: stream.customTitleRu || stream.subject.nameRu,
            score,
            statementNumbers: refs,
          });
        }
      }

      const calc = calculateStudentStipend({
        studentId: st.id,
        fullName: st.user.fullName,
        groupName: grp.name,
        specialtyCode: grp.specialty?.code || '',
        specialtyName: grp.specialty?.nameRu || '',
        fundingType: 'STATE_GRANT',
        status: st.status,
        specialCategories,
        previousAmountKzt: st.scholarshipAmount || 0,
        previousTierLabel: meta?.stipendTier || null,
        groupReadinessStatus: readiness.status,
        groupClosedCount: readiness.closedCount,
        groupRequiredCount: readiness.requiredCount,
        subjectScores,
        roundFirst,
        rules: stipendRules,
      });

      if (calc.decision === 'ENHANCED') enhCount++;
      else if (calc.decision === 'STANDARD') stdCount++;
      else if (calc.decision === 'NONE') noneCount++;
      else if (calc.decision === 'AWAITING_RETAKE') awaitingRetakeCount++;
      if (calc.needsReview || calc.decision === 'REVIEW') reviewCount++;
      if (calc.decision === 'ENHANCED' || calc.decision === 'STANDARD') {
        groupTotalAmount += calc.finalAmountKzt;
      }

      allStudentsOut.push({
        studentId: st.id,
        fullName: st.user.fullName,
        groupId: grp.id,
        groupName: grp.name,
        specialtyCode: grp.specialty?.code || '',
        specialtyName: grp.specialty?.nameRu || '',
        status: st.status,
        decision: calc.decision,
        decisionLabelRu: calc.decisionLabelRu,
        preliminaryDecision: calc.preliminaryDecision,
        preliminaryLabelRu: calc.preliminaryLabelRu,
        why: calc.why,
        legalRef: calc.legalRef,
        categoryLabel: calc.categoryLabel,
        baseAmountKzt: calc.baseAmountKzt,
        markupPercent: calc.markupPercent,
        finalAmountKzt:
          calc.decision === 'ENHANCED' || calc.decision === 'STANDARD'
            ? calc.finalAmountKzt
            : 0,
        previousDisplay: calc.previousDisplay,
        previousAmountKzt: st.scholarshipAmount || 0,
        count5: calc.count5,
        count4: calc.count4,
        count3: calc.count3,
        count2: calc.count2,
        needsReview: calc.needsReview,
        reviewReasons: calc.reviewReasons,
        specialCategories,
        override: stipendRules.studentOverrides[st.id] || null,
        subjects: subjectScores,
      });
    }

    const effectiveStatus: 'READY' | 'NEEDS_REVIEW' | 'EARLY' =
      readiness.status === 'EARLY'
        ? 'EARLY'
        : readiness.status === 'NEEDS_REVIEW' || reviewCount > 0
        ? 'NEEDS_REVIEW'
        : 'READY';

    const latestGroupSnap = snapshots.find((sn) => sn.groupId === grp.id) || null;
    let groupPostFreezeAlerts: PostFreezeChangeAlert[] = [];
    if (latestGroupSnap) {
      const snapPayload = latestGroupSnap.payloadJson as unknown as FrozenStipendSnapshotPayload;
      const groupLiveRecords = allStudentsOut.filter((s) => s.groupId === grp.id);
      groupPostFreezeAlerts = detectPostFreezeChanges(snapPayload, groupLiveRecords);
    }

    groupsOut.push({
      groupId: grp.id,
      groupName: grp.name,
      course: grp.course,
      language: grp.language,
      specialtyCode: grp.specialty?.code || '',
      specialtyName: grp.specialty?.nameRu || '',
      grantStudentsCount: sortedGrantStudents.length,
      effectiveStatus,
      readiness,
      counts: {
        enhanced: enhCount,
        standard: stdCount,
        none: noneCount,
        review: reviewCount,
        awaitingRetake: awaitingRetakeCount,
      },
      totalAmountKzt: groupTotalAmount,
      latestSnapshot: latestGroupSnap
        ? {
            id: latestGroupSnap.id,
            version: latestGroupSnap.version,
            createdAt: latestGroupSnap.createdAt.toISOString(),
            createdByName: latestGroupSnap.createdByName,
            totalAmount: latestGroupSnap.totalAmount,
          }
        : null,
      postFreezeAlerts: groupPostFreezeAlerts,
    });
  }

  // College-wide latest snapshot post-freeze alerts
  const latestRelevantSnap =
    (filterGroupId
      ? snapshots.find((s) => s.groupId === filterGroupId)
      : snapshots.find((s) => s.groupId === null)) || null;
  const globalPostFreezeAlerts: PostFreezeChangeAlert[] = latestRelevantSnap
    ? detectPostFreezeChanges(
        latestRelevantSnap.payloadJson as unknown as FrozenStipendSnapshotPayload,
        allStudentsOut
      )
    : [];

  const allPostFreezeAlerts: PostFreezeChangeAlert[] = [
    ...globalPostFreezeAlerts,
    ...groupsOut.flatMap((g) => g.postFreezeAlerts),
  ];

  // Section 2.4 read-only contingent anomalies
  const contingentAnomalies = auditContingentStipendAnomalies(
    contingentAuditInputs,
    stipendRules
  );

  return {
    academicYear,
    semester,
    roundFirst,
    readinessRules,
    stipendRules,
    groups: groupsOut,
    students: allStudentsOut,
    contingentAnomalies,
    snapshots: snapshots.map((s) => ({
      id: s.id,
      academicYear: s.academicYear,
      semester: s.semester,
      groupId: s.groupId,
      groupName: s.groupName,
      version: s.version,
      title: s.title,
      studentsCount: s.studentsCount,
      totalAmount: s.totalAmount,
      createdByName: s.createdByName,
      note: s.note,
      createdAt: s.createdAt.toISOString(),
    })),
    postFreezeAlerts: allPostFreezeAlerts,
    summaryStats: {
      totalGrantGroups: groupsOut.length,
      readyGroups: groupsOut.filter((g) => g.effectiveStatus === 'READY').length,
      reviewGroups: groupsOut.filter((g) => g.effectiveStatus === 'NEEDS_REVIEW').length,
      earlyGroups: groupsOut.filter((g) => g.effectiveStatus === 'EARLY').length,
      totalGrantStudents: allStudentsOut.length,
      enhancedStudents: allStudentsOut.filter((s) => s.decision === 'ENHANCED').length,
      standardStudents: allStudentsOut.filter((s) => s.decision === 'STANDARD').length,
      noneStudents: allStudentsOut.filter((s) => s.decision === 'NONE').length,
      reviewStudents: allStudentsOut.filter((s) => s.needsReview || s.decision === 'REVIEW').length,
      earlyStudents: allStudentsOut.filter((s) => s.decision === 'EARLY').length,
      totalMonthlyAmountKzt: allStudentsOut.reduce((a, s) => a + s.finalAmountKzt, 0),
    },
  };
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!VIEW_ROLES.includes(user.role as (typeof VIEW_ROLES)[number])) {
    return NextResponse.json(
      { error: 'Раздел «Стипендия» доступен только администрации, офис-регистратору, зав. отделениям и директору.' },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(req.url);
  const academicYear = searchParams.get('academicYear') || '2026-2027';
  const semester = Number(searchParams.get('semester') || 1) === 2 ? 2 : 1;
  const groupId = searchParams.get('groupId') || null;
  const format = (searchParams.get('format') || 'json').toLowerCase();
  const snapshotId = searchParams.get('snapshotId') || null;

  // Export directly from an immutable frozen snapshot if snapshotId is specified
  if (format === 'xlsx' || format === 'pdf' || format === 'docx') {
    let payload: FrozenStipendSnapshotPayload | null = null;

    if (snapshotId) {
      const snap = await prisma.stipendSnapshot.findUnique({ where: { id: snapshotId } });
      if (!snap) {
        return NextResponse.json({ error: 'Снимок стипендии не найден' }, { status: 404 });
      }
      payload = snap.payloadJson as unknown as FrozenStipendSnapshotPayload;
    } else {
      const ws = await buildStipendWorkspaceData({ academicYear, semester, filterGroupId: groupId });
      const targetGroup = groupId ? ws.groups.find((g) => g.groupId === groupId) : null;
      payload = {
        academicYear,
        semester,
        groupId: targetGroup?.groupId || null,
        groupName: targetGroup?.groupName || null,
        version: targetGroup?.latestSnapshot?.version || 0,
        frozenAt: new Date().toISOString(),
        frozenByName: user.fullName,
        rules: ws.stipendRules,
        students: ws.students,
      };
    }

    const periodText = formatSemesterPeriod(semester, academicYear);
    const isDraftStipend = !payload.version || payload.version === 0;

    if (format === 'xlsx') {
      const buf = await generateStipendExcelBuffer(payload);
      const fileName = buildPortalFileName({
        kind: 'STIPEND',
        ext: 'xlsx',
        groupName: payload.groupName,
        period: periodText,
        statusTag: isDraftStipend ? 'черновик' : undefined,
      });
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': buildContentDisposition(fileName, 'attachment'),
        },
      });
    }
    if (format === 'pdf') {
      const buf = await generateStipendPdfBuffer(payload);
      const fileName = buildPortalFileName({
        kind: 'STIPEND',
        ext: 'pdf',
        groupName: payload.groupName,
        period: periodText,
        statusTag: isDraftStipend ? 'черновик' : undefined,
      });
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': buildContentDisposition(fileName, 'attachment'),
        },
      });
    }
    const buf = generateStipendOrderDocxBuffer(payload);
    const docxFileName = buildPortalFileName({
      kind: 'STIPEND_ORDER_DRAFT',
      ext: 'docx',
      groupName: payload.groupName,
      period: periodText,
      statusTag: isDraftStipend ? 'черновик' : undefined,
    });
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': buildContentDisposition(docxFileName, 'attachment'),
      },
    });
  }

  const data = await buildStipendWorkspaceData({
    academicYear,
    semester,
    filterGroupId: groupId,
  });

  return NextResponse.json({
    ...data,
    canEdit: EDIT_ROLES.includes(user.role as (typeof EDIT_ROLES)[number]),
    viewerRole: user.role,
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!EDIT_ROLES.includes(user.role as (typeof EDIT_ROLES)[number])) {
    return NextResponse.json(
      { error: 'Недостаточно прав для изменений (для директора доступен только просмотр).' },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || '');

  // 1. Mark / Clear RUP subject "в этом семестре не вели" (1.2) or "экзамена не будет" (1.5)
  if (
    action === 'MARK_NOT_TAUGHT' ||
    action === 'CLEAR_NOT_TAUGHT' ||
    action === 'MARK_NO_EXAM' ||
    action === 'CLEAR_NO_EXAM' ||
    action === 'RESOLVE_DUPLICATE_STATEMENT'
  ) {
    const curSetting = await prisma.systemSetting.findUnique({
      where: { key: RUP_READINESS_RULES_SETTING_KEY },
    });
    const rules = parseRupReadinessRules(curSetting?.value);
    const oldCopy = JSON.parse(JSON.stringify(rules));

    if (action === 'MARK_NOT_TAUGHT' || action === 'MARK_NO_EXAM') {
      const reqKey = String(body.reqKey || '').trim();
      const reason = String(body.reason || '').trim();
      if (!reqKey || reason.length < 3) {
        return NextResponse.json(
          { error: 'Укажите предмет и причину (минимум 3 символа).' },
          { status: 400 }
        );
      }
      const note = {
        reason,
        actorId: user.id,
        actorName: user.fullName,
        at: new Date().toISOString(),
      };
      if (action === 'MARK_NOT_TAUGHT') rules.notTaughtOverrides[reqKey] = note;
      else rules.noExamOverrides[reqKey] = note;
    } else if (action === 'CLEAR_NOT_TAUGHT') {
      delete rules.notTaughtOverrides[String(body.reqKey || '')];
    } else if (action === 'CLEAR_NO_EXAM') {
      delete rules.noExamOverrides[String(body.reqKey || '')];
    } else if (action === 'RESOLVE_DUPLICATE_STATEMENT') {
      const conflictKey = String(body.conflictKey || '').trim();
      const chosenStatementId = String(body.chosenStatementId || '').trim();
      const chosenNumber = String(body.chosenNumber || '').trim();
      const archivedStatementIds = Array.isArray(body.archivedStatementIds)
        ? body.archivedStatementIds.map(String)
        : [];
      const archivedNumbers = Array.isArray(body.archivedNumbers)
        ? body.archivedNumbers.map(String)
        : [];
      if (!conflictKey || !chosenStatementId) {
        return NextResponse.json(
          { error: 'Выберите основную ведомость для расчёта.' },
          { status: 400 }
        );
      }
      rules.duplicateChoices[conflictKey] = {
        chosenStatementId,
        chosenNumber,
        archivedStatementIds,
        archivedNumbers,
        reason: String(body.reason || 'Выбор администратора (вторая ведомость в архиве — не учитывается)'),
        actorId: user.id,
        actorName: user.fullName,
        at: new Date().toISOString(),
      };
    }

    await upsertSetting(
      RUP_READINESS_RULES_SETTING_KEY,
      JSON.stringify(rules),
      'Б-40: правила готовности групп по РУП и решения администратора по дублям/исключениям'
    );
    await prisma.auditLog.create({
      data: {
        entityType: 'RupReadinessRules',
        entityId: RUP_READINESS_RULES_SETTING_KEY,
        action,
        oldValueJson: oldCopy,
        newValueJson: JSON.parse(JSON.stringify(rules)),
        actorId: user.id,
        reason: String(body.reason || action),
      },
    });

    return NextResponse.json({ ok: true, readinessRules: rules });
  }

  // 2. Remind teacher about missing statement (2.1, reuses Б-08 notifications)
  if (action === 'REMIND_TEACHER') {
    const teacherId = String(body.teacherId || '').trim();
    const groupName = String(body.groupName || '').trim();
    const subjectName = String(body.subjectName || '').trim();
    const missingType = body.missingType === 'EXAM' ? 'экзаменационную' : 'зачётную';

    if (!teacherId) {
      return NextResponse.json(
        { error: 'По этому предмету не назначен преподаватель в потоке — сначала привяжите преподавателя в Администрировании.' },
        { status: 400 }
      );
    }

    const sent = await notifyStaffUser({
      userId: teacherId,
      title: `Стипендия: сдайте ${missingType} ведомость (${groupName})`,
      body: `${user.fullName} напоминает: для расчёта стипендии по группе ${groupName} требуется утверждённая ${missingType} ведомость по предмету «${subjectName}».`,
      link: '/statements',
      type: 'STIPEND_REMINDER',
    });

    await prisma.auditLog.create({
      data: {
        entityType: 'StipendReminder',
        entityId: teacherId,
        action: 'REMIND_TEACHER',
        newValueJson: { teacherId, groupName, subjectName, missingType, sent },
        actorId: user.id,
        reason: `Напоминание преподавателю по ${groupName} / ${subjectName}`,
      },
    });

    return NextResponse.json({
      ok: true,
      message: sent
        ? `Уведомление отправлено преподавателю по предмету «${subjectName}».`
        : 'Преподаватель не найден или учётная запись неактивна.',
    });
  }

  // 3. Update Stipend Rules (ПП РК № 116 settings + PE no-exam toggle) (2.3, 1.5)
  if (action === 'UPDATE_STIPEND_RULES') {
    const curStipend = await prisma.systemSetting.findUnique({
      where: { key: STIPEND_RULES_SETTING_KEY },
    });
    const prevRules = parseStipendRules(curStipend?.value);

    const nextRules: StipendRulesConfig = {
      ...prevRules,
      baseWorkerKzt: Math.max(1000, Math.round(Number(body.baseWorkerKzt ?? prevRules.baseWorkerKzt))),
      baseSpecialistKzt: Math.max(1000, Math.round(Number(body.baseSpecialistKzt ?? prevRules.baseSpecialistKzt))),
      enhancedPercent: Math.max(0, Math.min(200, Number(body.enhancedPercent ?? prevRules.enhancedPercent))),
      orphanPercent: Math.max(0, Math.min(200, Number(body.orphanPercent ?? prevRules.orphanPercent))),
      disabilityVisionHearingPercent: Math.max(
        0,
        Math.min(200, Number(body.disabilityVisionHearingPercent ?? prevRules.disabilityVisionHearingPercent))
      ),
      workerSpecialtyCodes: Array.isArray(body.workerSpecialtyCodes)
        ? body.workerSpecialtyCodes.map((s) => String(s).trim()).filter(Boolean)
        : prevRules.workerSpecialtyCodes,
      confirmedByAccounting:
        body.confirmedByAccounting !== undefined
          ? Boolean(body.confirmedByAccounting)
          : prevRules.confirmedByAccounting,
      confirmedAt:
        body.confirmedByAccounting === true
          ? new Date().toISOString()
          : body.confirmedByAccounting === false
          ? null
          : prevRules.confirmedAt,
      confirmedByName:
        body.confirmedByAccounting === true
          ? user.fullName
          : body.confirmedByAccounting === false
          ? null
          : prevRules.confirmedByName,
    };

    await upsertSetting(
      STIPEND_RULES_SETTING_KEY,
      JSON.stringify(nextRules),
      'Б-41: правила и размеры стипендии по ПП РК № 116'
    );

    if (body.peNeverHasExam !== undefined) {
      const curReadiness = await prisma.systemSetting.findUnique({
        where: { key: RUP_READINESS_RULES_SETTING_KEY },
      });
      const rRules = parseRupReadinessRules(curReadiness?.value);
      rRules.peNeverHasExam = Boolean(body.peNeverHasExam);
      await upsertSetting(
        RUP_READINESS_RULES_SETTING_KEY,
        JSON.stringify(rRules),
        'Б-40: правила готовности групп по РУП и решения администратора по дублям/исключениям'
      );
    }

    await prisma.auditLog.create({
      data: {
        entityType: 'StipendRules',
        entityId: STIPEND_RULES_SETTING_KEY,
        action: 'UPDATE_STIPEND_RULES',
        oldValueJson: JSON.parse(JSON.stringify(prevRules)),
        newValueJson: JSON.parse(JSON.stringify(nextRules)),
        actorId: user.id,
        reason: 'Обновление настроек ПП РК № 116',
      },
    });

    return NextResponse.json({ ok: true, stipendRules: nextRules });
  }

  // 4. Per-student override (disability kind, excused retake deadline, 2-markup decision) (2.3)
  if (action === 'UPDATE_STUDENT_OVERRIDE') {
    const studentId = String(body.studentId || '').trim();
    if (!studentId) {
      return NextResponse.json({ error: 'studentId обязателен' }, { status: 400 });
    }
    const curStipend = await prisma.systemSetting.findUnique({
      where: { key: STIPEND_RULES_SETTING_KEY },
    });
    const rules = parseStipendRules(curStipend?.value);
    const oldOverride = rules.studentOverrides[studentId] || null;

    const validDisability: DisabilityKind[] = ['UNSPECIFIED', 'VISION_HEARING', 'OTHER'];
    const disabilityKind = validDisability.includes(body.disabilityKind as DisabilityKind)
      ? (body.disabilityKind as DisabilityKind)
      : oldOverride?.disabilityKind;

    const nextOverride = {
      disabilityKind,
      socialDocConfirmed:
        body.socialDocConfirmed !== undefined
          ? Boolean(body.socialDocConfirmed)
          : oldOverride?.socialDocConfirmed,
      excusedRetakeDeadline:
        body.excusedRetakeDeadline !== undefined
          ? String(body.excusedRetakeDeadline || '').trim() || null
          : oldOverride?.excusedRetakeDeadline ?? null,
      excusedRetakeReason:
        body.excusedRetakeReason !== undefined
          ? String(body.excusedRetakeReason || '').trim() || null
          : oldOverride?.excusedRetakeReason ?? null,
      manualMarkupDecision:
        body.manualMarkupDecision !== undefined
          ? (body.manualMarkupDecision as
              | 'USE_HIGHEST'
              | 'USE_SOCIAL_ONLY'
              | 'USE_ACADEMIC_ONLY'
              | null)
          : oldOverride?.manualMarkupDecision ?? null,
      manualNote:
        body.manualNote !== undefined
          ? String(body.manualNote || '').trim() || null
          : oldOverride?.manualNote ?? null,
    };

    rules.studentOverrides[studentId] = nextOverride;
    await upsertSetting(
      STIPEND_RULES_SETTING_KEY,
      JSON.stringify(rules),
      'Б-41: правила и размеры стипендии по ПП РК № 116'
    );
    await prisma.auditLog.create({
      data: {
        entityType: 'StudentStipendOverride',
        entityId: studentId,
        action: 'UPDATE_STUDENT_OVERRIDE',
        oldValueJson: oldOverride ? JSON.parse(JSON.stringify(oldOverride)) : undefined,
        newValueJson: JSON.parse(JSON.stringify(nextOverride)),
        actorId: user.id,
        reason: nextOverride.manualNote || 'Уточнение статуса стипендии обучающегося',
      },
    });

    return NextResponse.json({ ok: true, override: nextOverride });
  }

  // 5. Freeze immutable snapshot (version 1, version 2, ...) (2.5 #1, #2, #6)
  if (action === 'FREEZE_SNAPSHOT') {
    const academicYear = String(body.academicYear || '2026-2027');
    const semester = Number(body.semester || 1) === 2 ? 2 : 1;
    const groupId = body.groupId ? String(body.groupId) : null;
    const note = body.note ? String(body.note).trim() : null;

    const ws = await buildStipendWorkspaceData({
      academicYear,
      semester,
      filterGroupId: groupId,
    });

    if (ws.groups.length === 0) {
      return NextResponse.json(
        { error: 'Не найдено групп с обучающимися на гранте.' },
        { status: 400 }
      );
    }

    // Rule 2.5 #1: Cannot freeze while ANY target group is EARLY or has REVIEW blockers!
    const blockers: string[] = [];
    for (const g of ws.groups) {
      if (g.effectiveStatus === 'EARLY') {
        blockers.push(
          `${g.groupName}: ${g.readiness.earlyLabel || 'не все предметы РУП закрыты'}`
        );
      } else if (g.effectiveStatus === 'NEEDS_REVIEW') {
        const subReasons: string[] = [];
        if (g.readiness.duplicateSubgroupConflicts.some((d) => !d.resolved)) {
          subReasons.push('не выбрана основная ведомость из дублей');
        }
        if (g.readiness.mismatch6040.length > 0) {
          subReasons.push(`расхождение 60/40 (${g.readiness.mismatch6040.length})`);
        }
        if (g.readiness.emptyExamStatements.length > 0) {
          subReasons.push(`пустой экзамен (${g.readiness.emptyExamStatements.length})`);
        }
        if (g.readiness.examWithoutCredit.length > 0) {
          subReasons.push(`экзамен без зачёта (${g.readiness.examWithoutCredit.length})`);
        }
        if (g.counts.review > 0) {
          subReasons.push(`студенты «Проверить» (${g.counts.review})`);
        }
        blockers.push(`${g.groupName}: ${subReasons.join(', ') || 'есть нерешённые вопросы'}`);
      }
    }

    if (blockers.length > 0) {
      return NextResponse.json(
        {
          error:
            'Нельзя зафиксировать: есть незакрытые предметы («Рано») или нерешённые вопросы («Проверить»).',
          blockers,
        },
        { status: 400 }
      );
    }

    const latestExisting = await prisma.stipendSnapshot.findFirst({
      where: { academicYear, semester, groupId },
      orderBy: { version: 'desc' },
    });
    const nextVersion = (latestExisting?.version ?? 0) + 1;
    const targetGroupName = groupId ? ws.groups[0]?.groupName || null : null;
    const frozenAt = new Date().toISOString();

    const frozenRecords: FrozenStipendStudentRecord[] = ws.students.map((s) => ({
      studentId: s.studentId,
      fullName: s.fullName,
      groupId: s.groupId,
      groupName: s.groupName,
      specialtyCode: s.specialtyCode,
      specialtyName: s.specialtyName,
      decision: s.decision,
      decisionLabelRu: s.decisionLabelRu,
      why: s.why,
      legalRef: s.legalRef,
      categoryLabel: s.categoryLabel,
      baseAmountKzt: s.baseAmountKzt,
      markupPercent: s.markupPercent,
      finalAmountKzt: s.finalAmountKzt,
      previousDisplay: s.previousDisplay,
      count5: s.count5,
      count4: s.count4,
      count3: s.count3,
      count2: s.count2,
      subjects: s.subjects,
    }));

    const payload: FrozenStipendSnapshotPayload = {
      academicYear,
      semester,
      groupId,
      groupName: targetGroupName,
      version: nextVersion,
      frozenAt,
      frozenByName: user.fullName,
      rules: ws.stipendRules,
      students: frozenRecords,
    };

    const totalAmount = frozenRecords.reduce((a, s) => a + s.finalAmountKzt, 0);
    const title = targetGroupName
      ? `${targetGroupName} · v${nextVersion}`
      : `Весь колледж (${ws.groups.length} гр.) · v${nextVersion}`;

    const created = await prisma.stipendSnapshot.create({
      data: {
        academicYear,
        semester,
        groupId,
        groupName: targetGroupName,
        version: nextVersion,
        title,
        rulesJson: JSON.parse(JSON.stringify(ws.stipendRules)),
        payloadJson: JSON.parse(JSON.stringify(payload)),
        studentsCount: frozenRecords.length,
        totalAmount,
        createdBy: user.id,
        createdByName: user.fullName,
        note,
      },
    });

    await prisma.auditLog.create({
      data: {
        entityType: 'StipendSnapshot',
        entityId: created.id,
        action: 'FREEZE_SNAPSHOT',
        newValueJson: {
          version: nextVersion,
          groupId,
          groupName: targetGroupName,
          studentsCount: frozenRecords.length,
          totalAmount,
        },
        actorId: user.id,
        reason: note || `Фиксация снимка стипендии ${title}`,
      },
    });

    return NextResponse.json({ ok: true, snapshot: created });
  }

  return NextResponse.json({ error: `Неизвестное действие: ${action}` }, { status: 400 });
}
