import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { compareKzRu } from '@/lib/kz-sort';
import { calculateStreamSummary } from '@/lib/grading';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import {
  resolveOutcomesForStatement,
  type ResolvedStatementOutcomes,
} from '@/lib/rup-outcomes';
import { getAllStreamRoBindings, getRupOutcomesCatalog } from '@/lib/rup-outcomes-db';
import { isStatusPublished } from '@/lib/statement-visibility';
import {
  computeSubjectCardTotals,
  courseAndTermToRupSemester,
  getOfficialPeSemesterHours,
  type StoredSubjectCatalogRecord,
} from '@/lib/subject-catalog-types';
import {
  evaluateStudentSummary,
  generateGroupSummaryXlsx,
  scoreToTraditionalNumeric,
  SUMMARY_PERIOD_LABELS,
  SummaryPeriod,
} from '@/lib/statements-export';

const VALID_PERIODS: SummaryPeriod[] = [
  'SEM1',
  'SEM2',
  'YEAR_1',
  'YEARS_3',
  'YEARS_4',
  'ALL',
];

function parsePeriod(rawPeriod: string | null, rawSemester: string | null): SummaryPeriod {
  if (rawPeriod && VALID_PERIODS.includes(rawPeriod as SummaryPeriod)) {
    return rawPeriod as SummaryPeriod;
  }
  if (rawSemester === '2') return 'SEM2';
  return 'SEM1';
}

function parseRequestMeta(comment: string | null): { period?: string; groupId?: string } {
  if (!comment) return {};
  try {
    return JSON.parse(comment) as { period?: string; groupId?: string };
  } catch {
    return {};
  }
}

function isKazakhText(text: string): boolean {
  // Strip leading module/RO prefixes first — Russian groups often have "КМ 7 Программирование C#"
  // where "КМ" is a module code, NOT a Kazakh discipline name!
  const body = text
    .trim()
    .replace(/^(?:(?:жмм|оом|бм|км|пм)\s*0?\d+\.?\s*[,;:\-–·]*\s*)+/i, '')
    .replace(/^(?:(?:о\.?\s*н\.?|р\.?\s*о\.?)\s*\d+(?:\.\d+)?\.?\s*[,;:\-–·/]*\s*)+/i, '')
    .trim();
  if (!body) {
    return /^(?:жмм|он)\s+\d/i.test(text.trim());
  }
  return (
    /[әіңғүұқөһ]/i.test(body) ||
    /\b(?:мен|және|негіздері|басқару|жүйелері|қорғау|оқыту|тәжірибе|сызу|дене\s+шынықтыру|кәсіпкерлік|экономикасы|тану|машиналары|трансформаторлар|технологиялар|қауіпсіздік|өндірісті|ұйымдастыру|құру|пайдалану|жөндеу|бағдарламалау|құрылымы|қызметі|талдау|есептеу)\b/i.test(
      body
    )
  );
}

function isPeSubject(text: string): boolean {
  return /(?:физ\.?\s*культ|физическ[а-яё]*\s+(?:культ|качеств)|дене\s+шынықт|дене\s+қасиет)/i.test(text);
}

function splitBilingualHalf(raw: string, preferKk: boolean): string {
  const cleaned = cleanSubjectDisplayName(raw)
    .replace(/\s+[12]\s*подгр\.?/gi, '')
    .replace(/\s+не\s+дил\.?/gi, '')
    .trim();
  if (!cleaned.includes('/')) return cleaned;
  const parts = cleaned
    .split(/\s*\/\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length < 2) return cleaned;

  const kkParts = parts.filter((p) => isKazakhText(p));
  const ruParts = parts.filter((p) => !isKazakhText(p));
  if (preferKk && kkParts.length > 0) return kkParts[0];
  if (!preferKk && ruParts.length > 0) return ruParts[0];
  return preferKk ? parts[0] : parts[parts.length - 1];
}

function normalizeTextKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/^(?:(?:жмм|оом|бм|км|пм)\s*0?\d+\.?\s*[,;:\-–·]*\s*)+/i, '')
    .replace(/^(?:(?:о\.?\s*н\.?|р\.?\s*о\.?)\s*\d+(?:\.\d+)?\.?\s*[,;:\-–·/]*\s*)+/i, '')
    .replace(/[^a-zа-яәіңғүұқөһ0-9]+/gi, ' ')
    .trim();
}

function formatModuleCodeForLang(
  module: { kind?: string; num?: number; code?: string; altCode?: string },
  preferKk: boolean
): string {
  if (module.kind === 'BASIC' && module.num) {
    return preferKk ? `ЖММ ${module.num}` : `ООМ ${module.num}`;
  }
  if (module.kind === 'PRO' && module.num) {
    return preferKk ? `КМ ${module.num}` : `ПМ ${module.num}`;
  }
  const raw = preferKk ? module.altCode || module.code || '' : module.code || '';
  if (preferKk) {
    return raw.replace(/\bПМ\b/gi, 'КМ').replace(/\bООМ\b/gi, 'ЖММ');
  }
  return raw.replace(/\bКМ\b/gi, 'ПМ').replace(/\bЖММ\b/gi, 'ООМ');
}

function pickSubjectNameForGroupLang(params: {
  rawNames: string[];
  resolved: ResolvedStatementOutcomes | null;
  preferKk: boolean;
  isPe: boolean;
}): string {
  const { rawNames, resolved, preferKk, isPe } = params;
  if (isPe) {
    return preferKk ? 'Дене шынықтыру' : 'Физическая культура';
  }

  const candidates = rawNames.map((n) => splitBilingualHalf(n, preferKk)).filter(Boolean);

  // 1. Check if any stream name in this bucket already matches the group's language
  const directMatch = candidates.find((c) => (preferKk ? isKazakhText(c) : !isKazakhText(c)));
  if (directMatch) return directMatch;

  // 2. Use linked RUP outcome discipline names (bilingual KK + RU stored in catalog)
  if (resolved?.activeOutcomes?.length) {
    const rupDiscs = Array.from(
      new Set(resolved.activeOutcomes.flatMap((o) => o.disciplines || []))
    )
      .map((d) => splitBilingualHalf(d, preferKk))
      .filter(Boolean);
    const rupDiscMatch = rupDiscs.find((d) => (preferKk ? isKazakhText(d) : !isKazakhText(d)));
    if (rupDiscMatch) {
      const roPrefix = resolved.activeOutcomes
        .map((o) => (preferKk ? o.codeKk || o.code.replace(/^РО\b/i, 'ОН') : o.code.replace(/^ОН\b/i, 'РО')))
        .join(', ');
      return roPrefix ? `${roPrefix}. ${rupDiscMatch}` : rupDiscMatch;
    }
  }

  // 3. Fallback to RUP module title in the group's language (always using КМ/ЖММ for KK, ПМ/ООМ for RU)
  if (resolved?.module) {
    const modTitle = preferKk
      ? resolved.module.titleKk || resolved.module.titleRu
      : resolved.module.titleRu || resolved.module.titleKk;
    if (modTitle) {
      const modMatch = preferKk ? isKazakhText(modTitle) : !isKazakhText(modTitle);
      if (modMatch) {
        const modCode = formatModuleCodeForLang(resolved.module, preferKk);
        return `${modCode}. ${modTitle}`;
      }
    }
  }

  return candidates[0] || rawNames[0] || 'Дисциплина';
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  let groupId = searchParams.get('groupId') || '';
  const rawSemester = searchParams.get('semester');
  const requestedYear = searchParams.get('academicYear') || '2026-2027';
  const period = parsePeriod(searchParams.get('period'), rawSemester);
  const semester = period === 'SEM2' ? 2 : 1;
  const format = searchParams.get('format') || 'json';

  const isStaff = [
    'TEACHER',
    'REGISTRAR',
    'DEPT_HEAD',
    'DIRECTOR',
    'CURATOR',
    'ADMIN',
  ].includes(user.role);

  // Students MUST have Registrar-approved access request for Summary Statement!
  if (user.role === 'STUDENT') {
    if (!user.studentProfile) {
      return NextResponse.json({ error: 'Профиль обучающегося не найден' }, { status: 403 });
    }
    groupId = user.studentProfile.groupId;

    const approvedRequests = await prisma.serviceRequest.findMany({
      where: {
        studentId: user.studentProfile.id,
        category: 'SUMMARY_ACCESS',
        status: 'READY',
      },
    });

    const hasApprovedAccess = approvedRequests.some((reqItem) => {
      const meta = parseRequestMeta(reqItem.comment);
      return meta.period === period || meta.period === 'ALL';
    });

    if (!hasApprovedAccess) {
      return NextResponse.json(
        {
          error:
            'Доступ к сводной ведомости закрыт. Отправьте запрос Офис-регистратору и дождитесь одобрения.',
          code: 'ACCESS_APPROVAL_REQUIRED',
        },
        { status: 403 }
      );
    }
  } else if (!isStaff) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  if (!groupId) {
    return NextResponse.json({ error: 'groupId обязателен' }, { status: 400 });
  }

  const streamWhere = {
    isArchived: false,
    ...(period === 'SEM1'
      ? { semester: 1 }
      : period === 'SEM2'
      ? { semester: 2 }
      : period === 'YEAR_1'
      ? { academicYear: requestedYear }
      : {}),
  };

  const [group, thresholdSetting, rupCatalog, subjectCardsSetting, roBindings] = await Promise.all([
    prisma.group.findUnique({
      where: { id: groupId },
      include: {
        specialty: true,
        students: {
          where: { status: 'ACTIVE' },
          include: { user: { select: { fullName: true, iin: true } } },
          orderBy: { user: { fullName: 'asc' } },
        },
        streams: {
          where: streamWhere,
          include: {
            subject: true,
            teacher: { select: { id: true, fullName: true } },
            grades: true,
            statements: { include: { rows: true } },
          },
          orderBy: [
            { academicYear: 'asc' },
            { semester: 'asc' },
            { subject: { nameRu: 'asc' } },
          ],
        },
      },
    }),
    prisma.systemSetting.findUnique({ where: { key: 'debt_block_threshold_kzt' } }),
    getRupOutcomesCatalog(),
    prisma.systemSetting.findUnique({ where: { key: 'subject_catalog_configs_json' } }),
    getAllStreamRoBindings(),
  ]);

  if (!group) {
    return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });
  }

  let subjectCardConfigs: Record<string, StoredSubjectCatalogRecord> = {};
  try {
    if (subjectCardsSetting?.value) {
      subjectCardConfigs = JSON.parse(subjectCardsSetting.value);
    }
  } catch {
    subjectCardConfigs = {};
  }

  // Prefer explicit group.language from DB (fallback to naming suffix only when missing)
  const preferKk = group.language
    ? group.language.toLowerCase() === 'kk'
    : /-1\s*$/.test(group.name.trim());

  const debtThreshold = Number(thresholdSetting?.value || 100000);
  const years = Array.from(new Set(group.streams.map((s) => s.academicYear))).sort();
  const academicYear =
    years.length > 1
      ? `${years[0]} — ${years[years.length - 1]}`
      : years[0] || '2026-2027';
  const periodLabel = SUMMARY_PERIOD_LABELS[period];

  // Deduplicate streams representing the same subject (RU+KK pairs, PE subgroups 1 & 2,
  // or separate Credit + Exam streams) into ONE canonical column per subject with a single final grade.
  type GroupStream = (typeof group.streams)[number];
  interface MergedSubjectBucket {
    bucketKey: string;
    primaryStreamId: string;
    subjectCode: string;
    academicYear: string;
    semester: number;
    hoursTotal: number;
    isPe: boolean;
    streams: GroupStream[];
    rawNames: string[];
    resolved: ResolvedStatementOutcomes | null;
  }

  const bucketMap = new Map<string, MergedSubjectBucket>();

  for (const s of group.streams) {
    const rawStreamName = preferKk
      ? s.customTitleKk || s.subject.nameKk || s.subject.nameRu
      : s.customTitleRu || s.subject.nameRu;
    const cleanName = cleanSubjectDisplayName(rawStreamName);
    // Exclude elective (Факультатив) subjects from Summary Statement per ETEC regulation
    if (/факультатив/i.test(cleanName)) continue;

    const isPe = isPeSubject(cleanName);
    const streamStmtBinding =
      s.statements
        .map((sm) => roBindings[`stmt:${sm.id}`])
        .find((b) => Boolean(b)) ||
      roBindings[`stream:${s.id}`] ||
      null;
    let resolved = rupCatalog
      ? resolveOutcomesForStatement({
          catalog: rupCatalog,
          groupName: group.name,
          specialtyCode: group.specialty?.code,
          admissionYear: group.admissionYear,
          subjectName: cleanName,
          manualBinding: streamStmtBinding,
        })
      : null;
    // Never bind non-PE subjects (e.g. "ОН 1.1. Сызу негіздері") to ООМ 1 (PE)
    if (!isPe && resolved?.module?.kind === 'BASIC' && resolved.module.num === 1) {
      resolved = null;
    }

    const hasFilledOfficialStmt = s.statements.some(
      (sm) =>
        isStatusPublished(sm.status) &&
        sm.rows.some((r) => r.finalScore !== null)
    );

    const langHalf = splitBilingualHalf(cleanName, preferKk);
    const normDiscipline = normalizeTextKey(langHalf);

    let bucketKey: string;
    if (isPe) {
      bucketKey = `PE:${s.academicYear}:${s.semester}`;
    } else if (
      resolved?.module &&
      resolved.module.kind === 'BASIC' &&
      resolved.module.num === 2
    ) {
      // Single-discipline basic module (ООМ 2 / БМ 2 = ICT); OOM-1 is PE-only and handled by isPe above!
      bucketKey = `MOD:${s.academicYear}:${s.semester}:${resolved.module.id}`;
    } else {
      // Never collapse distinct disciplines that happen to belong to the same KM/PM module
      // (e.g. "КМ 7 Алгоритмизация", "КМ 7 Программирование C#", "КМ 7 Рефакторинг" are 3 separate subjects!).
      const baseKey = `RAW:${s.academicYear}:${s.semester}:${normDiscipline || s.id}`;
      const existingSameKey = bucketMap.get(baseKey);
      const existingHasOfficial = existingSameKey?.streams.some((es) =>
        es.statements.some(
          (sm) =>
            (sm.status === 'APPROVED' || sm.status === 'SUBMITTED') &&
            sm.rows.some((r) => r.finalScore !== null)
        )
      );
      // If two streams share a key AND both already have filled official statements (not PE/ICT),
      // keep both visible instead of silently swallowing one!
      bucketKey =
        existingSameKey && existingHasOfficial && hasFilledOfficialStmt
          ? `${baseKey}:${s.id}`
          : baseKey;
    }

    const existing = bucketMap.get(bucketKey);
    if (existing) {
      existing.streams.push(s);
      existing.rawNames.push(cleanName);
      if (!existing.resolved?.module && resolved?.module) {
        existing.resolved = resolved;
      }
    } else {
      bucketMap.set(bucketKey, {
        bucketKey,
        primaryStreamId: s.id,
        subjectCode: s.subject.code,
        academicYear: s.academicYear,
        semester: s.semester,
        hoursTotal: s.subject.hoursTotal,
        isPe,
        streams: [s],
        rawNames: [cleanName],
        resolved,
      });
    }
  }

  const mergedBuckets = Array.from(bucketMap.values());

  // Sort columns cleanly: Basic modules (ООМ/ЖММ) first -> Professional (ПМ/КМ) -> by module/RO number -> alphabetically
  mergedBuckets.sort((a, b) => {
    if (a.academicYear !== b.academicYear) return a.academicYear.localeCompare(b.academicYear);
    if (a.semester !== b.semester) return a.semester - b.semester;
    const rankKind = (bk: MergedSubjectBucket) => {
      if (bk.isPe) return 0;
      if (bk.resolved?.module?.kind === 'BASIC') return 1;
      if (bk.resolved?.module?.kind === 'PRO') return 2;
      return 3;
    };
    const ka = rankKind(a);
    const kb = rankKind(b);
    if (ka !== kb) return ka - kb;
    const ma = a.resolved?.module?.num ?? 999;
    const mb = b.resolved?.module?.num ?? 999;
    if (ma !== mb) return ma - mb;
    const nameA = a.rawNames[0] || '';
    const nameB = b.rawNames[0] || '';
    return compareKzRu(nameA, nameB);
  });

  // Compute exact RUP study hours excluding exam/attestation hours.
  // Priority: 1) Admin Subject Card per-semester hours, 2) Official RUP PE semester hours (48h in sem 3, not 120h!),
  // 3) Subject net hoursTotal excluding attestation (8h).
  function computeRupStudyHours(bucket: MergedSubjectBucket): number {
    // 0) Per-stream manual/explicit override (Б-29, e.g. МТОРАЭ 9-25-1 manual hours) always wins!
    for (const s of bucket.streams) {
      if (s.customHoursTotal !== null && s.customHoursTotal !== undefined && s.customHoursTotal > 0) {
        return s.customHoursTotal;
      }
    }

    const rupSem = courseAndTermToRupSemester(group!.course, bucket.semester);
    const planId = bucket.resolved?.plan?.id;

    if (planId) {
      for (const s of bucket.streams) {
        const card = subjectCardConfigs[s.subjectId];
        const planCfg = card?.byPlan?.[planId];
        if (planCfg && planCfg.semesters.includes(rupSem)) {
          const totals = computeSubjectCardTotals(planCfg);
          if ((totals.bySem[rupSem] || 0) > 0) {
            return totals.bySem[rupSem];
          }
        }
      }
    }

    if (bucket.isPe) {
      const baseGrade = bucket.resolved?.plan?.baseGrade ?? (/11-/.test(group!.name) ? 11 : 9);
      return getOfficialPeSemesterHours({
        baseGrade,
        course: group!.course,
        term: bucket.semester,
      });
    }

    const tarificationStreams = bucket.streams.filter((s) => !s.code.startsWith('SCH-'));
    const source = tarificationStreams.length > 0 ? tarificationStreams : bucket.streams;
    let best = 0;
    for (const s of source) {
      const att = s.subject.hoursAttestation ?? 0;
      const tot = s.subject.hoursTotal ?? 0;
      const net = att > 0 && att <= 16 && tot > att ? tot - att : tot;
      if (net > best) best = net;
    }
    return best || bucket.streams[0]?.subject.hoursTotal || 0;
  }

  const subjects = mergedBuckets.map((b) => {
    const allBucketStmts = b.streams.flatMap((s) => s.statements);
    const publishedBucketStmts = allBucketStmts.filter((sm) => isStatusPublished(sm.status));
    const approvedBucketStmts = allBucketStmts.filter((sm) => sm.status === 'APPROVED');
    const draftBucketStmts = allBucketStmts.filter((sm) => sm.status === 'DRAFT');

    const submissionStatus: 'APPROVED' | 'SUBMITTED' | 'DRAFT' | 'NOT_CREATED' =
      approvedBucketStmts.length > 0
        ? 'APPROVED'
        : publishedBucketStmts.length > 0
        ? 'SUBMITTED'
        : draftBucketStmts.length > 0
        ? 'DRAFT'
        : 'NOT_CREATED';

    const hasExamStmt = publishedBucketStmts.some((sm) => sm.type === 'EXAM') ||
      allBucketStmts.some((sm) => sm.type === 'EXAM');
    const hasCreditStmt = publishedBucketStmts.some((sm) => sm.type === 'CREDIT') ||
      allBucketStmts.some((sm) => sm.type === 'CREDIT');
    const tarificationStreams = b.streams.filter((s) => !s.code.startsWith('SCH-'));
    const hasExamAttestation = tarificationStreams.some(
      (s) => s.subject.hoursAttestation > 0 && s.subject.hoursAttestation <= 16
    );
    const hasExamControl =
      tarificationStreams.length > 0
        ? tarificationStreams.some((s) => s.subject.controlForm === 'EXAM')
        : !b.isPe && b.streams.some((s) => s.subject.controlForm === 'EXAM');
    const hasDiffCredit = b.streams.some((s) => s.subject.controlForm === 'DIFF_CREDIT');
    const isExam = b.isPe ? false : hasExamStmt || hasExamAttestation || hasExamControl;
    const studyHours = computeRupStudyHours(b);

    const langTitle = pickSubjectNameForGroupLang({
      rawNames: b.rawNames,
      resolved: b.resolved,
      preferKk,
      isPe: b.isPe,
    });

    const controlFormLabel = isExam
      ? 'Э'
      : hasCreditStmt
      ? preferKk
        ? 'Сынақ'
        : 'Зачёт'
      : hasDiffCredit
      ? preferKk
        ? 'Диф. сынақ'
        : 'Диф. зачёт'
      : preferKk
      ? 'Тәжірибе'
      : 'Практика';

    const courseworkStream = b.streams.find((s) => s.courseworkEnabled);
    const moduleCode = b.resolved?.module
      ? formatModuleCodeForLang(b.resolved.module, preferKk)
      : null;
    const roLabel =
      b.resolved?.activeOutcomes && b.resolved.activeOutcomes.length > 0
        ? b.resolved.activeOutcomes
            .map((o) =>
              preferKk ? o.codeKk || o.code.replace(/^РО\b/i, 'ОН') : o.code.replace(/^ОН\b/i, 'РО')
            )
            .join(', ')
        : null;

    return {
      streamId: b.primaryStreamId,
      subjectCode: b.subjectCode,
      subjectName:
        period === 'SEM1' || period === 'SEM2'
          ? langTitle
          : `${langTitle} (${b.academicYear}, ${b.semester} сем.)`,
      hoursTotal: studyHours,
      academicYear: b.academicYear,
      semester: b.semester,
      isExam,
      controlFormLabel,
      submissionStatus,
      statementNumbers: publishedBucketStmts.map((sm) => sm.number),
      teacherName: b.streams[0]?.teacher?.fullName || null,
      moduleCode,
      roLabel,
      courseworkEnabled: Boolean(courseworkStream),
      courseworkHours: courseworkStream?.courseworkHours ?? null,
    };
  });

  // Sort strictly into two blocks: Budget (STATE_GRANT) first A-Z (1..N), then Paid (PAID) A-Z (1..M)
  const orderedGroupStudents = [
    ...group.students
      .filter((s) => s.fundingType !== 'PAID')
      .sort((a, b) => compareKzRu(a.user.fullName, b.user.fullName)),
    ...group.students
      .filter((s) => s.fundingType === 'PAID')
      .sort((a, b) => compareKzRu(a.user.fullName, b.user.fullName)),
  ];

  let budgetCounter = 0;
  let paidCounter = 0;

  const students = orderedGroupStudents.map((st) => {
    const isPaid = st.fundingType === 'PAID';
    const blockIndex = isPaid ? ++paidCounter : ++budgetCounter;
    const isDistance = /дистанц/i.test(st.studyForm || '');
    const scoresByStream: Record<
      string,
      {
        score: number | null;
        letter: string | null;
        trad5: number | null;
        courseworkScore?: number | null;
        roScores?: Array<number | null>;
      }
    > = {};
    const scoresArray: Array<number | null> = [];

    for (const bucket of mergedBuckets) {
      // Strict single-final-grade priority across ALL merged streams in this subject bucket:
      // 1) EXAM statement finalScore (overall final grade when exam exists)
      // 2) CREDIT statement finalScore
      // 3) Live Journal calculation fallback
      let bestExam: {
        score: number;
        letter: string | null;
        courseworkScore?: number | null;
        roScores?: Array<number | null>;
      } | null = null;
      let bestCredit: {
        score: number;
        letter: string | null;
        courseworkScore?: number | null;
        roScores?: Array<number | null>;
      } | null = null;
      let bestJournal: { score: number; letter: string | null } | null = null;

      for (const stream of bucket.streams) {
        // Б-33 «Видимость по статусу»: ONLY SUBMITTED and APPROVED statements enter Summary!
        // DRAFT statements belong strictly to their author teacher and NEVER affect Summary/GPA/Scholarship.
        const publishedStmts = stream.statements.filter((sm) => isStatusPublished(sm.status));
        const examStmt = publishedStmts.find((sm) => sm.type === 'EXAM');
        const creditStmt = publishedStmts.find((sm) => sm.type === 'CREDIT');

        const examRow = examStmt?.rows.find(
          (r) => r.studentId === st.id && r.finalScore !== null
        );
        if (examRow && examRow.finalScore !== null) {
          if (!bestExam || examRow.finalScore > bestExam.score) {
            bestExam = {
              score: examRow.finalScore,
              letter: examRow.letter,
              courseworkScore: examRow.courseworkScore,
              roScores: [examRow.ro1, examRow.ro2, examRow.ro3, examRow.ro4, examRow.ro5],
            };
          }
        }

        const creditRow = creditStmt?.rows.find(
          (r) => r.studentId === st.id && r.finalScore !== null
        );
        if (creditRow && creditRow.finalScore !== null) {
          if (!bestCredit || creditRow.finalScore > bestCredit.score) {
            bestCredit = {
              score: creditRow.finalScore,
              letter: creditRow.letter,
              courseworkScore: creditRow.courseworkScore,
              roScores: [creditRow.ro1, creditRow.ro2, creditRow.ro3, creditRow.ro4, creditRow.ro5],
            };
          }
        }

        // Only fall back to journal grades if this stream has NO draft statement (so drafts never leak via journal)
        const hasDraftStmt = stream.statements.some((sm) => sm.status === 'DRAFT');
        if (!bestExam && !bestCredit && !hasDraftStmt && publishedStmts.length === 0) {
          const stGrades = stream.grades.filter((g) => g.studentId === st.id);
          if (stGrades.length > 0) {
            const calc = calculateStreamSummary(stGrades, stream.subject.controlForm);
            const jScore = calc.finalScore ?? calc.rd;
            if (jScore !== null && (!bestJournal || jScore > bestJournal.score)) {
              bestJournal = { score: jScore, letter: calc.letter };
            }
          }
        }
      }

      const chosen = bestExam ?? bestCredit ?? bestJournal;
      const score = chosen?.score ?? null;
      const letter = chosen?.letter ?? null;

      const trad5 = scoreToTraditionalNumeric(score);
      scoresByStream[bucket.primaryStreamId] = {
        score,
        letter,
        trad5,
        courseworkScore: bestCredit?.courseworkScore ?? bestExam?.courseworkScore ?? null,
        roScores: bestCredit?.roScores ?? bestExam?.roScores,
      };
      scoresArray.push(score);
    }

    const evaluation = evaluateStudentSummary({
      fundingType: st.fundingType,
      tuitionDebt: st.tuitionDebt,
      debtThreshold,
      scores: scoresArray,
    });

    return {
      index: blockIndex,
      studentId: st.id,
      fullName: st.user.fullName,
      fundingType: st.fundingType,
      fundingSource: st.fundingSource,
      tuitionDebt: st.tuitionDebt,
      isDistance,
      scoresByStream,
      evaluation,
    };
  });

  // Mark which subjects have at least 1 published score
  const subjectsWithActivity = subjects.map((sub) => ({
    ...sub,
    hasAnyScore: students.some(
      (st) => st.scoresByStream[sub.streamId]?.score !== null && st.scoresByStream[sub.streamId]?.score !== undefined
    ),
  }));

  // Б-35 Сверка «ничего не потеряно»: verify EVERY SUBMITTED/APPROVED statement of this group is represented in subjects
  const representedStatementNumbers = new Set(
    subjectsWithActivity.flatMap((s) => s.statementNumbers || [])
  );
  const allPublishedStatements = group.streams.flatMap((stream) =>
    stream.statements
      .filter((sm) => isStatusPublished(sm.status))
      .map((sm) => ({
        id: sm.id,
        number: sm.number,
        status: sm.status,
        type: sm.type,
        subjectName: cleanSubjectDisplayName(
          preferKk
            ? stream.customTitleKk || stream.subject.nameKk || stream.subject.nameRu
            : stream.customTitleRu || stream.subject.nameRu
        ),
      }))
  );
  const missingPublishedStatements = allPublishedStatements.filter(
    (sm) => !representedStatementNumbers.has(sm.number)
  );

  const approvedSubjectsCount = subjectsWithActivity.filter(
    (s) => s.submissionStatus === 'APPROVED'
  ).length;
  const submittedSubjectsCount = subjectsWithActivity.filter(
    (s) => s.submissionStatus === 'APPROVED' || s.submissionStatus === 'SUBMITTED'
  ).length;
  const draftSubjectsCount = subjectsWithActivity.filter(
    (s) => s.submissionStatus === 'DRAFT'
  ).length;
  const notCreatedSubjectsCount = subjectsWithActivity.filter(
    (s) => s.submissionStatus === 'NOT_CREATED'
  ).length;
  const isPreliminary =
    subjectsWithActivity.length > 0 && approvedSubjectsCount < subjectsWithActivity.length;

  const reconciliation = {
    totalSubjects: subjectsWithActivity.length,
    submittedCount: submittedSubjectsCount,
    approvedCount: approvedSubjectsCount,
    draftCount: draftSubjectsCount,
    notCreatedCount: notCreatedSubjectsCount,
    isPreliminary,
    publishedStatementsTotal: allPublishedStatements.length,
    publishedStatementsInSummary:
      allPublishedStatements.length - missingPublishedStatements.length,
    missingPublishedStatements,
  };

  if (format === 'xlsx') {
    const buffer = await generateGroupSummaryXlsx({
      academicYear,
      groupName: group.name,
      course: group.course,
      semester,
      periodLabel,
      isPreliminary,
      reconciliationSummary: isPreliminary
        ? `Предварительная сводная: сдано ${submittedSubjectsCount}, утверждено ${approvedSubjectsCount} из ${subjectsWithActivity.length} предметов`
        : undefined,
      subjects: subjectsWithActivity,
      students,
    });
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(
          `Svodnaya_vedomost_${group.name}_${period}.xlsx`
        )}`,
      },
    });
  }

  const budgetStudents = students.filter((s) => s.fundingType !== 'PAID');
  const paidStudents = students.filter((s) => s.fundingType === 'PAID');

  const stats = {
    totalStudents: students.length,
    budgetCount: budgetStudents.length,
    paidCount: paidStudents.length,
    enhancedCount: budgetStudents.filter((s) => s.evaluation.tier === 'ENHANCED').length,
    standardCount: budgetStudents.filter(
      (s) => s.evaluation.tier === 'STANDARD' || s.evaluation.tier === 'PENDING'
    ).length,
    lostCount: budgetStudents.filter((s) => s.evaluation.tier === 'LOST').length,
    paidDebtCount: paidStudents.filter((s) => s.evaluation.tier === 'PAID_DEBT').length,
    debtThreshold,
  };

  return NextResponse.json({
    academicYear,
    period,
    periodLabel,
    group: { id: group.id, name: group.name, course: group.course },
    semester,
    subjects: subjectsWithActivity,
    students,
    stats,
    reconciliation,
  });
}
