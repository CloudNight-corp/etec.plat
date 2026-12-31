import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { buildContentDisposition, buildPortalFileName, formatSemesterPeriod } from '@/lib/file-name';
import type { ExcludedStatementItem } from '@/lib/list-reconciler';
import {
  classifyExcludedStatementReason,
  detectTwoSemesterSubjects,
  isStatementInTargetSemester,
  normalizeSubjectKeyForTwoSemesters,
} from '@/lib/semester-resolution';
import { buildScoreBreakdown, type ScoreBreakdown } from '@/lib/grade-scale';
import { compareKzRu } from '@/lib/kz-sort';
import { calculateStreamSummary } from '@/lib/grading';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import {
  evaluateGroupRupReadiness,
  GRADING_ROUND_SETTING_KEY,
  parseRupReadinessRules,
  RUP_READINESS_RULES_SETTING_KEY,
  type StreamForReadiness,
} from '@/lib/rup-readiness';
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
  const chosen =
    preferKk && kkParts.length > 0
      ? kkParts[0]
      : !preferKk && ruParts.length > 0
        ? ruParts[0]
        : preferKk
          ? parts[0]
          : parts[parts.length - 1];
  return chosen.replace(/^[.,;:\-–·/\s]+/, '').trim();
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

function stripLeadingModuleAndRo(text: string): string {
  return String(text || '')
    .replace(/^(?:(?:жмм|оом|бм|км|пм)\s*0?\d+\.?\s*[,;:\-–·]*\s*)+/i, '')
    .replace(/^(?:(?:о\.?\s*н\.?|р\.?\s*о\.?)\s*\d+(?:\.\d+)?(?:\s*[–-]\s*\d+(?:\.\d+)?)?\.?\s*[,;:\-–·/]*\s*)+/i, '')
    .trim();
}

function isPracticeTitleText(text: string): boolean {
  return /(?:практик|тәжірибе)/i.test(text || '');
}

const RU_KK_SUBJECT_PAIRS: Array<[string, string]> = [
  ['производственная практика', 'Өндірістік тәжірибе'],
  ['учебная практика', 'Оқу тәжірибесі'],
  ['производственное обучение', 'Өндірістік оқыту'],
  ['основы культурологии', 'Мәдениеттану негіздері'],
  ['основы черчения', 'Сызу негіздері'],
  ['охрана труда и техника безопасности', 'Еңбекті қорғау және қауіпсіздік техникасы'],
  ['охрана труда и электробезопасность', 'Еңбекті қорғау және электр қауіпсіздігі'],
  ['основы стандартизации и метрологии', 'Стандарттау және метрология негіздері'],
  ['основы технической механики', 'Техникалық механика негіздері'],
  ['информационно коммуникационные и цифровые технологии', 'Ақпараттық-коммуникациялық және цифрлық технологиялар'],
  ['информационно коммуникацион ные и цифровые технологии', 'Ақпараттық-коммуникациялық және цифрлық технологиялар'],
  ['архитектура программного обеспечения i', 'Бағдарламалық қамтамасыз ету архитектурасы I'],
  ['архитектура программного обеспечения ii', 'Бағдарламалық қамтамасыз ету архитектурасы II'],
  ['информационная безопасность и защита информации', 'Ақпараттық қауіпсіздік және ақпаратты қорғау'],
  ['организация и управление производством', 'Өндірісті ұйымдастыру және басқару'],
  ['организация и технология пассажирских перевозок', 'Жолаушылар тасымалын ұйымдастыру және технологиясы'],
  ['организация и технология грузовых перевозок', 'Жүк тасымалын ұйымдастыру және технологиясы'],
  ['основы экономики', 'Экономика негіздері'],
  ['основы экономики и предпринимательства', 'Экономика және кәсіпкерлік негіздері'],
  ['экономика предприятия', 'Кәсіпорын экономикасы'],
  ['основы предпринимательской деятельности', 'Кәсіпкерлік қызмет негіздері'],
  ['основы права', 'Құқық негіздері'],
  ['основы философии', 'Философия негіздері'],
  ['основы политологии и социологии', 'Саясаттану және әлеуметтану негіздері'],
  ['основы антикоррупционной культуры', 'Сыбайлас жемқорлыққа қарсы мәдениет негіздері'],
  ['основы логистики', 'Логистика негіздері'],
];

function translateCommonSubjectTitle(title: string, preferKk: boolean): string | null {
  const norm = normalizeTextKey(title);
  if (!norm) return null;
  if (preferKk) {
    for (const [ru, kk] of RU_KK_SUBJECT_PAIRS) {
      if (norm === ru) return kk;
    }
  } else {
    for (const [ru, kk] of RU_KK_SUBJECT_PAIRS) {
      if (norm === normalizeTextKey(kk)) {
        return ru.charAt(0).toUpperCase() + ru.slice(1);
      }
    }
  }
  return null;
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

  const candidates = rawNames
    .map((n) => stripLeadingModuleAndRo(splitBilingualHalf(n, preferKk)).replace(/^[.,;:\-–·/\s]+/, '').trim())
    .filter(Boolean);
  const sourceIsPractice = candidates.some((c) => isPracticeTitleText(c));
  if (sourceIsPractice) {
    const isEdu = candidates.some((c) => /(?:учебн|оқу)/i.test(c));
    if (isEdu) return preferKk ? 'Оқу тәжірибесі' : 'Учебная практика';
    return preferKk ? 'Өндірістік тәжірибе' : 'Производственная практика';
  }

  // 1. Check if any stream name in this bucket already matches the group's language
  const directMatch = candidates.find((c) => (preferKk ? isKazakhText(c) : !isKazakhText(c)));
  if (directMatch) return directMatch;

  // 1b. Safe RU <-> KK dictionary for common college subjects (zero DB mutation)
  for (const c of candidates) {
    const translated = translateCommonSubjectTitle(c, preferKk);
    if (translated) return translated;
  }

  // 2. Use linked RUP outcome discipline names (never substitute a practice title for a theory discipline!)
  if (resolved?.activeOutcomes?.length) {
    const rupDiscs = Array.from(
      new Set(resolved.activeOutcomes.flatMap((o) => o.disciplines || []))
    )
      .map((d) => stripLeadingModuleAndRo(splitBilingualHalf(d, preferKk)))
      .filter((d) => Boolean(d) && (sourceIsPractice || !isPracticeTitleText(d)));
    const rupDiscMatch = rupDiscs.find((d) => (preferKk ? isKazakhText(d) : !isKazakhText(d)));
    if (rupDiscMatch) {
      return rupDiscMatch;
    }
  }

  // 3. Fallback to RUP module title in the group's language (only if not substituting practice for theory)
  if (resolved?.module) {
    const modTitle = stripLeadingModuleAndRo(
      preferKk
        ? resolved.module.titleKk || resolved.module.titleRu
        : resolved.module.titleRu || resolved.module.titleKk
    );
    if (modTitle && (sourceIsPractice || !isPracticeTitleText(modTitle))) {
      const modMatch = preferKk ? isKazakhText(modTitle) : !isKazakhText(modTitle);
      if (modMatch) {
        return modTitle;
      }
    }
  }

  return candidates[0] || stripLeadingModuleAndRo(rawNames[0] || '') || 'Дисциплина';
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
    ...(period === 'YEAR_1' ? { academicYear: requestedYear } : {}),
  };

  const [group, thresholdSetting, rupCatalog, subjectCardsSetting, roBindings, readinessRulesSetting, roundSetting] = await Promise.all([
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
    prisma.systemSetting.findUnique({ where: { key: RUP_READINESS_RULES_SETTING_KEY } }),
    prisma.systemSetting.findUnique({ where: { key: GRADING_ROUND_SETTING_KEY } }),
  ]);

  if (!group) {
    return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });
  }

  const targetSem: 1 | 2 = semester === 2 ? 2 : 1;

  // Б-64: Detect subjects taught in both semesters so 1st-semester columns show «продолжается»
  const twoSemesterSubjectKeys = detectTwoSemesterSubjects(
    group.streams.map((s) => ({
      semester: s.semester,
      subjectName: cleanSubjectDisplayName(s.customTitleRu || s.subject.nameRu),
    }))
  );

  // Б-62: Build accurate «Не вошли в сводную» across ALL group streams (not just semester=1)
  const canSeeExcluded = ['ADMIN', 'DEPT_HEAD', 'REGISTRAR'].includes(user.role);
  const excludedStatements: ExcludedStatementItem[] = [];
  if (canSeeExcluded && (period === 'SEM1' || period === 'SEM2')) {
    for (const s of group.streams) {
      const subjTitle = cleanSubjectDisplayName(s.customTitleRu || s.subject.nameRu);
      for (const sm of s.statements) {
        const reason = classifyExcludedStatementReason(sm, s.semester, targetSem);
        if (reason) {
          excludedStatements.push({
            statementId: sm.id,
            number: sm.number,
            type: sm.type,
            subjectName: subjTitle,
            teacherName: s.teacher.fullName,
            groupName: group.name,
            streamSemester: s.semester,
            status: sm.status,
            scoredRows: sm.rows.filter((r) => r.finalScore !== null).length,
            reason,
          });
        }
      }
    }
  }

  // Б-64: Include streams matching target semester OR having published statements submitted in target semester
  const periodStreams =
    period === 'SEM1' || period === 'SEM2'
      ? group.streams
          .map((s) => {
            const matchingStmts = s.statements.filter((sm) =>
              isStatementInTargetSemester(sm, s.semester, targetSem)
            );
            const hasPublishedInTarget = matchingStmts.some(
              (sm) => sm.status === 'APPROVED' || sm.status === 'SUBMITTED'
            );
            if (s.semester === targetSem) {
              return { ...s, statements: matchingStmts };
            }
            if (hasPublishedInTarget) {
              return { ...s, statements: matchingStmts };
            }
            return null;
          })
          .filter((x): x is NonNullable<typeof x> => x !== null)
      : group.streams;

  const readinessRules = parseRupReadinessRules(readinessRulesSetting?.value);
  const roundFirst = roundSetting?.value === 'true';
  const studentNamesById: Record<string, string> = Object.fromEntries(
    group.students.map((st) => [st.id, st.user.fullName])
  );
  const rupReadiness =
    period === 'SEM1' || period === 'SEM2'
      ? evaluateGroupRupReadiness({
          groupName: group.name,
          groupLanguage: group.language,
          semester,
          streams: periodStreams as unknown as StreamForReadiness[],
          rules: readinessRules,
          studentNamesById,
        })
      : null;
  const ignoredStatementIdSet = new Set(rupReadiness?.ignoredStatementIds || []);
  const emptyExamIdSet = new Set((rupReadiness?.emptyExamStatements || []).map((e) => e.statementId));
  const examNoCreditIdSet = new Set((rupReadiness?.examWithoutCredit || []).map((e) => e.statementId));
  const groupEarlyLabel = rupReadiness?.earlyLabel || null;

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

  for (const s of periodStreams) {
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

    const bucketSem = period === 'SEM1' || period === 'SEM2' ? targetSem : s.semester;
    let bucketKey: string;
    if (isPe) {
      bucketKey = `PE:${s.academicYear}:${bucketSem}`;
    } else if (
      resolved?.module &&
      resolved.module.kind === 'BASIC' &&
      resolved.module.num === 2
    ) {
      // Single-discipline basic module (ООМ 2 / БМ 2 = ICT); OOM-1 is PE-only and handled by isPe above!
      bucketKey = `MOD:${s.academicYear}:${bucketSem}:${resolved.module.id}`;
    } else {
      // Merge CREDIT + EXAM of the same subject (including cross-semester exam submitted in Dec, e.g. КПО 9-23-1 РО 11.1/11.2)
      // and collapse empty duplicate streams (e.g. КМН 9-25-2 Экономика предприятия ВЗ-2026-301) into ONE column!
      const baseKey = `RAW:${s.academicYear}:${bucketSem}:${normDiscipline || s.id}`;
      const existingSameKey = bucketMap.get(baseKey);
      const existingTypes = new Set(
        (existingSameKey?.streams || []).flatMap((es) =>
          es.statements
            .filter((sm) => (sm.status === 'APPROVED' || sm.status === 'SUBMITTED') && sm.rows.some((r) => r.finalScore !== null))
            .map((sm) => sm.type)
        )
      );
      const currentTypes = new Set(
        s.statements
          .filter((sm) => (sm.status === 'APPROVED' || sm.status === 'SUBMITTED') && sm.rows.some((r) => r.finalScore !== null))
          .map((sm) => sm.type)
      );
      const overlapsSameType =
        existingTypes.size > 0 &&
        currentTypes.size > 0 &&
        Array.from(currentTypes).some((t) => existingTypes.has(t));
      bucketKey =
        existingSameKey && overlapsSameType && hasFilledOfficialStmt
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
    const allBucketStmts = b.streams
      .flatMap((s) => s.statements)
      .filter((sm) => !ignoredStatementIdSet.has(sm.id));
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

    // Section 1.5: Accurate "Экзамен" vs "Зачёт" badge strictly from RUP / actual exam statement!
    // Never label a column "Экзамен" if only a Credit statement exists and RUP does not require Exam,
    // and PE NEVER has an exam!
    const validPublishedExamStmt = publishedBucketStmts.find(
      (sm) => sm.type === 'EXAM' && !emptyExamIdSet.has(sm.id)
    );
    const hasCreditStmt = publishedBucketStmts.some((sm) => sm.type === 'CREDIT');
    const bucketStreamIds = new Set(b.streams.map((s) => s.id));
    const rupSubjMatch = rupReadiness?.subjects.find((rs) =>
      rs.matchedStreamIds.some((id) => bucketStreamIds.has(id))
    );
    const rupRequiresExam = rupSubjMatch ? rupSubjMatch.requiresExam : false;
    const isExam = b.isPe ? false : Boolean(validPublishedExamStmt || rupRequiresExam);
    const missingRequiredExam = Boolean(rupRequiresExam && !validPublishedExamStmt);
    const studyHours = computeRupStudyHours(b);

    const langTitle = pickSubjectNameForGroupLang({
      rawNames: b.rawNames,
      resolved: b.resolved,
      preferKk,
      isPe: b.isPe,
    });

    const controlFormLabel = validPublishedExamStmt
      ? preferKk
        ? 'Емтихан'
        : 'Экзамен'
      : missingRequiredExam
      ? preferKk
        ? 'Емтихан (жоқ)'
        : 'Экзамен (нет ведомости)'
      : hasCreditStmt || b.isPe
      ? preferKk
        ? 'Сынақ'
        : 'Зачёт'
      : preferKk
      ? 'Сынақ'
      : 'Зачёт';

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
      missingRequiredExam,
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
        breakdown?: ScoreBreakdown;
      }
    > = {};
    const scoresArray: Array<number | null> = [];

    for (const bucket of mergedBuckets) {
      let bestExam: {
        score: number;
        letter: string | null;
        examScore: number | null;
        creditScore: number | null;
        examNumber: string;
        creditNumber: string | null;
        isEmptyExam: boolean;
        isNoCredit: boolean;
        courseworkScore?: number | null;
        roScores?: Array<number | null>;
      } | null = null;
      let bestCredit: {
        score: number;
        letter: string | null;
        creditNumber: string;
        courseworkScore?: number | null;
        roScores?: Array<number | null>;
      } | null = null;
      let bestJournal: { score: number; letter: string | null } | null = null;

      for (const stream of bucket.streams) {
        // Б-33 & 1.4: ONLY published statements NOT marked "не учитывается" enter Summary!
        const publishedStmts = stream.statements.filter(
          (sm) => isStatusPublished(sm.status) && !ignoredStatementIdSet.has(sm.id)
        );
        const examStmt = publishedStmts.find((sm) => sm.type === 'EXAM');
        const creditStmt = publishedStmts.find((sm) => sm.type === 'CREDIT');

        const creditRow = creditStmt?.rows.find(
          (r) => r.studentId === st.id && r.finalScore !== null
        );
        if (creditRow && creditRow.finalScore !== null) {
          if (!bestCredit || creditRow.finalScore > bestCredit.score) {
            bestCredit = {
              score: creditRow.finalScore,
              letter: creditRow.letter,
              creditNumber: creditStmt!.number,
              courseworkScore: creditRow.courseworkScore,
              roScores: [creditRow.ro1, creditRow.ro2, creditRow.ro3, creditRow.ro4, creditRow.ro5],
            };
          }
        }

        const examRow = examStmt?.rows.find(
          (r) => r.studentId === st.id && (r.finalScore !== null || r.examTotalScore !== null)
        );
        if (examRow && examStmt) {
          const isEmptyExam = emptyExamIdSet.has(examStmt.id) || (examRow.examTotalScore === null && examRow.writtenScore === null && examRow.oralScore === null);
          const isNoCredit = examNoCreditIdSet.has(examStmt.id) && !creditRow;
          const scVal = examRow.finalScore ?? examRow.examTotalScore ?? 0;
          if (!bestExam || scVal > bestExam.score) {
            bestExam = {
              score: scVal,
              letter: examRow.letter,
              examScore: examRow.examTotalScore,
              creditScore: creditRow?.finalScore ?? examRow.admissionRating ?? null,
              examNumber: examStmt.number,
              creditNumber: creditStmt?.number || null,
              isEmptyExam,
              isNoCredit,
              courseworkScore: examRow.courseworkScore,
              roScores: [examRow.ro1, examRow.ro2, examRow.ro3, examRow.ro4, examRow.ro5],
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

      let score: number | null = null;
      let letter: string | null = null;
      let breakdown: ScoreBreakdown | undefined;

      if (bestExam) {
        if (bestExam.isEmptyExam) {
          score = null;
          letter = null;
          breakdown = buildScoreBreakdown({
            source: 'EXAM_EMPTY',
            creditScore: bestExam.creditScore,
            creditNumber: bestExam.creditNumber,
            examNumber: bestExam.examNumber,
          });
        } else if (bestExam.isNoCredit && !bestCredit) {
          score = null;
          letter = null;
          breakdown = buildScoreBreakdown({
            source: 'EXAM_NO_CREDIT',
            examScore: bestExam.examScore,
            examNumber: bestExam.examNumber,
          });
        } else {
          score = bestExam.score;
          letter = bestExam.letter;
          breakdown = buildScoreBreakdown({
            source: 'EXAM_60_40',
            creditScore: bestExam.creditScore ?? bestCredit?.score ?? null,
            creditNumber: bestExam.creditNumber ?? bestCredit?.creditNumber ?? null,
            examScore: bestExam.examScore,
            examNumber: bestExam.examNumber,
            finalScore: bestExam.score,
          });
        }
      } else if (bestCredit) {
        score = bestCredit.score;
        letter = bestCredit.letter;
        breakdown = buildScoreBreakdown({
          source: 'CREDIT_ONLY',
          creditScore: bestCredit.score,
          creditNumber: bestCredit.creditNumber,
          finalScore: bestCredit.score,
        });
      } else if (bestJournal) {
        score = bestJournal.score;
        letter = bestJournal.letter;
        breakdown = buildScoreBreakdown({
          source: 'JOURNAL',
          finalScore: bestJournal.score,
        });
      }

      const trad5 = scoreToTraditionalNumeric(score, roundFirst);
      scoresByStream[bucket.primaryStreamId] = {
        score,
        letter,
        trad5,
        courseworkScore: bestCredit?.courseworkScore ?? bestExam?.courseworkScore ?? null,
        roScores: bestCredit?.roScores ?? bestExam?.roScores,
        breakdown,
      };
      scoresArray.push(score);
    }

    const evaluation = evaluateStudentSummary({
      fundingType: st.fundingType,
      tuitionDebt: st.tuitionDebt,
      debtThreshold,
      scores: scoresArray,
      groupEarlyLabel,
      roundFirst,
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
  const isPreliminary = rupReadiness?.hasRupCatalog
    ? rupReadiness.status !== 'READY'
    : subjectsWithActivity.length > 0 && approvedSubjectsCount < subjectsWithActivity.length;

  const reconciliation = {
    totalSubjects: rupReadiness?.hasRupCatalog ? rupReadiness.requiredCount : subjectsWithActivity.length,
    submittedCount: submittedSubjectsCount,
    approvedCount: rupReadiness?.hasRupCatalog ? rupReadiness.closedCount : approvedSubjectsCount,
    draftCount: draftSubjectsCount,
    notCreatedCount: notCreatedSubjectsCount,
    isPreliminary,
    publishedStatementsTotal: allPublishedStatements.length,
    publishedStatementsInSummary:
      allPublishedStatements.length - missingPublishedStatements.length,
    missingPublishedStatements,
  };

  if (format === 'xlsx') {
    const showEmpty = searchParams.get('showEmpty') === '1';
    const populatedSubjects = subjectsWithActivity.filter((s) => s.hasAnyScore);
    const excelSubjects =
      showEmpty || populatedSubjects.length === 0 ? subjectsWithActivity : populatedSubjects;
    const missingNames = rupReadiness?.missingStatements?.length
      ? Array.from(new Set(rupReadiness.missingStatements.map((m) => m.subjectName)))
      : subjectsWithActivity.filter((s) => !s.hasAnyScore).map((s) => s.subjectName);
    const missingSubjectsText =
      isPreliminary && missingNames.length > 0
        ? `Нет ведомости: ${missingNames.join(', ')}`
        : undefined;

    const buffer = await generateGroupSummaryXlsx({
      academicYear,
      groupName: group.name,
      course: group.course,
      semester,
      periodLabel,
      isPreliminary,
      reconciliationSummary: isPreliminary
        ? `Предварительная сводная: сдано ${submittedSubjectsCount}, утверждено ${reconciliation.approvedCount} из ${reconciliation.totalSubjects} предметов`
        : undefined,
      missingSubjectsText,
      subjects: excelSubjects,
      students,
    });
    const summaryFileName = buildPortalFileName({
      kind: 'SUMMARY_STATEMENT',
      ext: 'xlsx',
      groupName: group.name,
      period: formatSemesterPeriod(semester, academicYear) || periodLabel,
      statusTag: isPreliminary ? 'предварительная' : undefined,
    });
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': buildContentDisposition(summaryFileName, 'attachment'),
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
    subjects: subjectsWithActivity.map((s) => ({
      ...s,
      continuesNextSemester:
        period === 'SEM1' &&
        twoSemesterSubjectKeys.has(normalizeSubjectKeyForTwoSemesters(s.subjectName)),
    })),
    students,
    stats,
    reconciliation,
    rupReadiness,
    excludedStatements,
  });
}
