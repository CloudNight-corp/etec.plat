import { NextResponse } from 'next/server';
import PDFDocument from 'pdfkit';
import fs from 'fs';
import path from 'path';
import { getCurrentUser } from '@/lib/auth';
import { applyApprovedMonthStudentEdit, type ApprovedMonthRecordEditable } from '@/lib/approved-month-editor';
import { buildContentDisposition, buildPortalFileName, formatMonthKeysPeriod } from '@/lib/file-name';
import {
  reconcileStipendWithSummary,
  sanitizeMonthlyStudentId,
  type ExcludedStipendStudentItem,
  type StipendCompareEntry,
} from '@/lib/list-reconciler';
import { formatAuditActorLabel } from '@/lib/person-identity';
import { isStatementInTargetSemester } from '@/lib/semester-resolution';
import { extractContingentMeta } from '@/lib/contingent-meta';
import { validateStudentIinBatch } from '@/lib/iin-validator';
import { compareKzRu } from '@/lib/kz-sort';
import { prisma } from '@/lib/prisma';
import {
  evaluateGroupRupReadiness,
  GRADING_ROUND_SETTING_KEY,
  parseRupReadinessRules,
  RUP_READINESS_RULES_SETTING_KEY,
  type StreamForReadiness,
} from '@/lib/rup-readiness';
import {
  COLLEGE_SIGNATORIES_SETTING_KEY,
  getSignatoriesForDate,
  parseSignatoryConfigs,
  type SignatoryPeriodConfig,
} from '@/lib/signatories';
import { isStatusPublished } from '@/lib/statement-visibility';
import {
  calculateStudentStipend,
  parseStipendRules,
  STIPEND_RULES_SETTING_KEY,
  type StudentSubjectScoreInput,
} from '@/lib/stipend-calc';
import {
  generateSemesterStipendExcel,
  type MonthlyStipendBlockInput,
  type MonthlyStipendRecipient,
} from '@/lib/stipend-semester-excel';
import {
  computeStipendAmount,
  getTariffForDate,
  inferGroupQualificationMeta,
  parsePeriodSessionRules,
  parseTariffVersions,
  resolveGroupTariff,
  STIPEND_PERIOD_SESSIONS_SETTING_KEY,
  STIPEND_TARIFFS_SETTING_KEY,
  type GroupQualificationMeta,
  type StipendKindRu,
  type StipendPeriodSessionRule,
  type StipendTariffCode,
  type StipendTariffVersion,
} from '@/lib/stipend-tariffs';

const STIPEND_MONTHLY_REGISTRY_KEY = 'stipend_monthly_registry_json';

const VIEW_ROLES = ['ADMIN', 'REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'ACCOUNTANT'] as const;
const EDIT_ROLES = ['ADMIN', 'REGISTRAR', 'DEPT_HEAD', 'ACCOUNTANT'] as const;

const ACADEMIC_YEAR_MONTHS = [
  { key: '2026-09', lower: 'сентябрь 2026', title: 'Сентябрь 2026', short: 'Сен 2026', half: 1, defaultDate: '08.09.2026' },
  { key: '2026-10', lower: 'октябрь 2026', title: 'Октябрь 2026', short: 'Окт 2026', half: 1, defaultDate: '30.09.2026' },
  { key: '2026-11', lower: 'ноябрь 2026', title: 'Ноябрь 2026', short: 'Ноя 2026', half: 1, defaultDate: '30.10.2026' },
  { key: '2026-12', lower: 'декабрь 2026', title: 'Декабрь 2026', short: 'Дек 2026', half: 1, defaultDate: '30.12.2026' },
  { key: '2027-01', lower: 'январь 2027', title: 'Январь 2027', short: 'Янв 2027', half: 2, defaultDate: '25.01.2027' },
  { key: '2027-02', lower: 'февраль 2027', title: 'Февраль 2027', short: 'Фев 2027', half: 2, defaultDate: '25.02.2027' },
  { key: '2027-03', lower: 'март 2027', title: 'Март 2027', short: 'Мар 2027', half: 2, defaultDate: '25.03.2027' },
  { key: '2027-04', lower: 'апрель 2027', title: 'Апрель 2027', short: 'Апр 2027', half: 2, defaultDate: '25.04.2027' },
  { key: '2027-05', lower: 'май 2027', title: 'Май 2027', short: 'Май 2027', half: 2, defaultDate: '25.05.2027' },
  { key: '2027-06', lower: 'июнь 2027', title: 'Июнь 2027', short: 'Июн 2027', half: 2, defaultDate: '25.06.2027' },
] as const;

interface StoredMonthlyStipendRecord {
  monthKey: string;
  docDate: string;
  status: 'APPROVED' | 'DRAFT';
  sourceLabel?: string; // e.g. "Загружено из Excel"
  approvedAt?: string;
  approvedByName?: string;
  rates: Pick<
    StipendTariffVersion,
    'base4S' | 'base3W' | 'markupStandardPct' | 'markupEnhancedPct' | 'markupOrphanPct' | 'markupDisabilityPct'
  >;
  rawSignatoryLines?: string[];
  recipients: MonthlyStipendRecipient[];
}

function parseMonthlyRegistry(raw: string | null | undefined): Record<string, StoredMonthlyStipendRecord> {
  if (!raw) return {};
  try {
    const obj = JSON.parse(raw);
    if (obj && typeof obj === 'object') return obj as Record<string, StoredMonthlyStipendRecord>;
  } catch {
    // ignore
  }
  return {};
}

async function upsertSetting(key: string, value: string, description: string) {
  await prisma.systemSetting.upsert({
    where: { key },
    update: { value, description },
    create: { key, value, description },
  });
}

/**
 * Computes live draft recipients for 2027-01..2027-06 from 1st semester 2026-2027 statements.
 * Strictly includes ONLY: STATE_GRANT + ACTIVE + assigned stipend (ENHANCED/STANDARD).
 * Excludes: PAID, ACADEMIC_LEAVE, EXPELLED, NONE.
 */
async function buildLiveDraftFromSemester1(params: {
  academicYear: string;
  tariffVersions: StipendTariffVersion[];
  monthKey: string;
}) {
  const { academicYear, tariffVersions, monthKey } = params;
  const [groups, readinessSetting, stipendRulesSetting, roundSetting] = await Promise.all([
    prisma.group.findMany({
      where: {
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
            user: { select: { id: true, fullName: true, iin: true, widgetConfigJson: true } },
          },
        },
        streams: {
          where: { isArchived: false, academicYear },
          include: {
            subject: { select: { id: true, code: true, nameRu: true, nameKk: true, controlForm: true } },
            teacher: { select: { id: true, fullName: true } },
            statements: { include: { rows: true } },
          },
        },
      },
      orderBy: [{ course: 'asc' }, { name: 'asc' }],
    }),
    prisma.systemSetting.findUnique({ where: { key: RUP_READINESS_RULES_SETTING_KEY } }),
    prisma.systemSetting.findUnique({ where: { key: STIPEND_RULES_SETTING_KEY } }),
    prisma.systemSetting.findUnique({ where: { key: GRADING_ROUND_SETTING_KEY } }),
  ]);

  const readinessRules = parseRupReadinessRules(readinessSetting?.value);
  const stipendRules = parseStipendRules(stipendRulesSetting?.value);
  const roundFirst = roundSetting?.value === 'true';
  const rates = getTariffForDate(tariffVersions, monthKey);

  const recipients: MonthlyStipendRecipient[] = [];
  const excludedStudents: ExcludedStipendStudentItem[] = [];
  const summaryCompareEntries: StipendCompareEntry[] = [];
  const unresolvedGroups: Array<{ groupName: string; reason: string }> = [];
  const groupsMeta: Record<string, GroupQualificationMeta & { course: number }> = {};

  for (const grp of groups) {
    const inferred = inferGroupQualificationMeta({
      groupName: grp.name,
      specialtyCode: grp.specialty?.code,
      specialtyName: grp.specialty?.nameRu,
      language: grp.language,
      qualificationCode: grp.qualificationCode,
      qualificationName: grp.qualificationName,
    });
    const resolvedTariff = resolveGroupTariff({
      groupName: grp.name,
      specialtyCode: grp.specialty?.code,
      qualificationCode: grp.qualificationCode || inferred.qualificationCode,
      useQualificationTariff: rates.useQualificationTariff,
      legacyWorkerSpecialtyCodes: stipendRules.workerSpecialtyCodes,
    });
    groupsMeta[grp.name] = { ...inferred, tariff: resolvedTariff, course: grp.course };

    const sortedStudents = [...grp.students].sort((a, b) => compareKzRu(a.user.fullName, b.user.fullName));
    const studentNamesById = Object.fromEntries(sortedStudents.map((s) => [s.id, s.user.fullName]));

    // Б-64: Include streams matching semester 1 OR having published statements submitted in semester 1 (incl. practice!)
    const effectiveStreams = grp.streams
      .map((s) => {
        const matchingStmts = s.statements.filter((sm) =>
          isStatementInTargetSemester(sm, s.semester, 1)
        );
        const hasPub = matchingStmts.some((sm) => isStatusPublished(sm.status));
        if (s.semester === 1 || hasPub) {
          return { ...s, statements: matchingStmts };
        }
        return null;
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const readiness = evaluateGroupRupReadiness({
      groupName: grp.name,
      groupLanguage: grp.language,
      semester: 1,
      streams: effectiveStreams as unknown as StreamForReadiness[],
      rules: readinessRules,
      studentNamesById,
    });

    if (readiness.status !== 'READY') {
      unresolvedGroups.push({
        groupName: grp.name,
        reason:
          readiness.status === 'EARLY'
            ? `Рано: закрыто ${readiness.closedCount} из ${readiness.requiredCount}`
            : 'Проверить: есть вопросы по ведомостям',
      });
    }

    const ignoredSet = new Set(readiness.ignoredStatementIds);
    const emptyExamSet = new Set(readiness.emptyExamStatements.map((e) => e.statementId));
    const examNoCreditSet = new Set(readiness.examWithoutCredit.map((e) => e.statementId));
    const streamById = new Map(effectiveStreams.map((s) => [s.id, s]));
    const matchedStreamIdsSet = new Set(readiness.subjects.flatMap((rs) => rs.matchedStreamIds));

    for (const st of sortedStudents) {
      // Б-62: Academic leave is NEVER in stipend list — explicitly shown in «Не вошли в список»
      if (st.status === 'ACADEMIC_LEAVE') {
        excludedStudents.push({
          studentId: st.id,
          fullName: st.user.fullName,
          groupName: grp.name,
          status: st.status,
          summaryKind: 'Академический отпуск',
          reason: 'Академический отпуск',
        });
        continue;
      }

      const meta = extractContingentMeta(st.user.widgetConfigJson);
      const specialCategories = meta?.specialCategories || [];
      const subjectScores: StudentSubjectScoreInput[] = [];
      const missingExamNumbers: string[] = [];

      if (readiness.hasRupCatalog) {
        for (const rSubj of readiness.subjects) {
          if (rSubj.notTaughtReason) continue;
          let examScoreVal: number | null = null;
          let creditScoreVal: number | null = null;
          const refs: string[] = [];
          for (const sid of rSubj.matchedStreamIds) {
            const stream = streamById.get(sid);
            if (!stream) continue;
            const pubStmts = stream.statements.filter((sm) => isStatusPublished(sm.status) && !ignoredSet.has(sm.id));
            const creditStmt = pubStmts.find((sm) => sm.type === 'CREDIT');
            const examStmt = pubStmts.find(
              (sm) => sm.type === 'EXAM' && !emptyExamSet.has(sm.id) && !examNoCreditSet.has(sm.id)
            );
            const cRow = creditStmt?.rows.find((r) => r.studentId === st.id && r.finalScore !== null);
            if (cRow?.finalScore !== null && cRow?.finalScore !== undefined) {
              if (creditScoreVal === null || cRow.finalScore > creditScoreVal) creditScoreVal = cRow.finalScore;
            }
            const rawERow = examStmt?.rows.find((r) => r.studentId === st.id);
            if (
              rawERow &&
              rawERow.examTotalScore === null &&
              rawERow.writtenScore === null &&
              rawERow.oralScore === null
            ) {
              missingExamNumbers.push(examStmt!.number);
            } else if (rawERow?.finalScore !== null && rawERow?.finalScore !== undefined) {
              if (examScoreVal === null || rawERow.finalScore > examScoreVal) examScoreVal = rawERow.finalScore;
            }
          }
          subjectScores.push({
            subjectName: rSubj.displayName,
            score: examScoreVal ?? creditScoreVal,
            statementNumbers: refs,
          });
        }

        // Б-64: Include published practice streams (and unmatched published streams) just like summary!
        for (const stream of effectiveStreams) {
          if (matchedStreamIdsSet.has(stream.id)) continue;
          const pubStmts = stream.statements.filter((sm) => isStatusPublished(sm.status) && !ignoredSet.has(sm.id));
          if (pubStmts.length === 0) continue;
          const creditStmt = pubStmts.find((sm) => sm.type === 'CREDIT');
          const examStmt = pubStmts.find(
            (sm) => sm.type === 'EXAM' && !emptyExamSet.has(sm.id) && !examNoCreditSet.has(sm.id)
          );
          const eRow = examStmt?.rows.find((r) => r.studentId === st.id && r.finalScore !== null);
          const cRow = creditStmt?.rows.find((r) => r.studentId === st.id && r.finalScore !== null);
          const score = eRow?.finalScore ?? cRow?.finalScore ?? null;
          if (score === null && !stream.isPractice) continue;
          subjectScores.push({
            subjectName: stream.customTitleRu || stream.subject.nameRu,
            score,
            statementNumbers: [creditStmt?.number, examStmt?.number].filter((x): x is string => Boolean(x)),
          });
        }
      }

      // Check missing exam score for individual student (e.g. Жұмабай Жасұлан in ВЭ-2026-132)
      if (missingExamNumbers.length > 0) {
        const nums = Array.from(new Set(missingExamNumbers)).join(', ');
        excludedStudents.push({
          studentId: st.id,
          fullName: st.user.fullName,
          groupName: grp.name,
          status: st.status,
          summaryKind: 'Рано',
          reason: `Рано: нет баллов экзамена (${nums})`,
        });
        summaryCompareEntries.push({
          studentId: st.id,
          iin: st.user.iin,
          fullName: st.user.fullName,
          groupName: grp.name,
          stipendKind: 'EARLY',
          stipendLabel: 'Рано',
        });
        continue;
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

      // Keep ambiguous-markup students in the list using preliminaryDecision (never silently drop!)
      const effectiveDecision =
        calc.decision === 'REVIEW' || readiness.status !== 'READY'
          ? calc.preliminaryDecision
          : calc.decision;

      summaryCompareEntries.push({
        studentId: st.id,
        iin: st.user.iin,
        fullName: st.user.fullName,
        groupName: grp.name,
        stipendKind: effectiveDecision,
        stipendLabel:
          effectiveDecision === 'ENHANCED'
            ? 'Повышенная'
            : effectiveDecision === 'STANDARD'
              ? 'Обычная'
              : 'Не назначена',
      });

      if (effectiveDecision !== 'ENHANCED' && effectiveDecision !== 'STANDARD') {
        excludedStudents.push({
          studentId: st.id,
          fullName: st.user.fullName,
          groupName: grp.name,
          status: st.status,
          summaryKind: 'Не назначена',
          reason: calc.reviewReasons[0] || 'Не назначена по оценкам сводной',
        });
        continue;
      }

      let kind: StipendKindRu = 'Обычная';
      if (calc.markupPercent >= 75) kind = 'Инвалид';
      else if (calc.markupPercent >= 30) kind = 'Сирота';
      else if (effectiveDecision === 'ENHANCED' || calc.markupPercent >= 15) kind = 'Повышенная';

      const computed = computeStipendAmount(resolvedTariff, kind, rates);
      recipients.push({
        studentId: st.id,
        fullName: st.user.fullName,
        iin: String(st.user.iin || '').trim(),
        groupName: grp.name,
        course: grp.course,
        kind,
        markupPct: computed.markupPct,
        amount: computed.amount,
      });
    }
  }

  return { recipients, excludedStudents, summaryCompareEntries, unresolvedGroups, groupsMeta, rates };
}

function applyFilters(
  recipients: MonthlyStipendRecipient[],
  groupsMeta: Record<string, GroupQualificationMeta & { course: number }>,
  filters: { course?: number | null; groupName?: string | null; kind?: string | null; tariff?: string | null }
): MonthlyStipendRecipient[] {
  return recipients.filter((r) => {
    if (filters.course && r.course !== filters.course) return false;
    if (filters.groupName && filters.groupName !== 'ALL' && r.groupName !== filters.groupName) return false;
    if (filters.kind && filters.kind !== 'ALL' && r.kind !== filters.kind) return false;
    if (filters.tariff && filters.tariff !== 'ALL') {
      const t = groupsMeta[r.groupName]?.tariff || '4S';
      if (t !== filters.tariff) return false;
    }
    return true;
  });
}

async function generateMonthlySummaryPdfBuffer(
  blocks: MonthlyStipendBlockInput[],
  groupsMeta: Record<string, GroupQualificationMeta & { course: number }>
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const fontCandidates = [
      path.join(process.cwd(), 'public', 'fonts', 'DejaVuSans.ttf'),
      'C:\\Windows\\Fonts\\arial.ttf',
      '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
    ];
    for (const fp of fontCandidates) {
      if (fs.existsSync(fp)) {
        doc.font(fp);
        break;
      }
    }

    const sorted = [...blocks].sort((a, b) => b.monthKey.localeCompare(a.monthKey));
    const hasDraft = sorted.some((m) => m.status === 'DRAFT');

    doc.fontSize(13).text('ЕВРАЗИЙСКИЙ ТЕХНИКО-ЭКОНОМИЧЕСКИЙ КОЛЛЕДЖ (ЕТЭК)', { align: 'center' });
    doc
      .fontSize(11)
      .fillColor(hasDraft ? '#b91c1c' : '#1f3a6e')
      .text(hasDraft ? 'ЧЕРНОВИК — Сводка по назначению стипендии' : 'Сводка по назначению стипендии', {
        align: 'center',
      });
    doc.fillColor('#000000').moveDown(0.8);

    let grandTotal = 0;
    for (const m of sorted) {
      const sum = m.recipients.reduce((a, r) => a + r.amount, 0);
      grandTotal += sum;
      const sum4S = m.recipients
        .filter((r) => (groupsMeta[r.groupName]?.tariff || '4S') === '4S')
        .reduce((a, r) => a + r.amount, 0);
      const sum3W = m.recipients
        .filter((r) => (groupsMeta[r.groupName]?.tariff || '4S') === '3W')
        .reduce((a, r) => a + r.amount, 0);

      doc.fontSize(11).text(`${m.monthLabelTitle} (${m.docDate}) — ${m.status === 'DRAFT' ? 'ЧЕРНОВИК' : 'Утверждён'}`);
      doc
        .fontSize(9.5)
        .text(
          `Студентов: ${m.recipients.length} | Обычная: ${m.recipients.filter((r) => r.kind === 'Обычная').length} | Повышенная: ${m.recipients.filter((r) => r.kind === 'Повышенная').length} | Сироты: ${m.recipients.filter((r) => r.kind === 'Сирота').length} | Инвалиды: ${m.recipients.filter((r) => r.kind === 'Инвалид').length}`
        );
      doc
        .fontSize(9.5)
        .text(
          `Сумма: ${sum.toLocaleString('ru-RU')} ₸ (4S: ${sum4S.toLocaleString('ru-RU')} ₸, 3W: ${sum3W.toLocaleString('ru-RU')} ₸)`
        );
      doc.moveDown(0.6);
    }

    doc.moveDown(0.4);
    doc.fontSize(12).text(`ИТОГО ЗА ПЕРИОД: ${grandTotal.toLocaleString('ru-RU')} ₸`);
    doc.end();
  });
}

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Необходима авторизация' }, { status: 401 });
  if (!VIEW_ROLES.includes(user.role as (typeof VIEW_ROLES)[number])) {
    return NextResponse.json(
      { error: 'Доступ к ИИН, суммам и выгрузкам стипендии запрещён для вашей роли.' },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(request.url);
  const academicYear = searchParams.get('academicYear') || '2026-2027';
  const monthsParam = searchParams.get('months') || '';
  const exportFmt = searchParams.get('export'); // 'excel' | 'pdf' | null
  const courseFilter = searchParams.get('course') ? Number(searchParams.get('course')) : null;
  const groupFilter = searchParams.get('group') || 'ALL';
  const kindFilter = searchParams.get('kind') || 'ALL';
  const tariffFilter = searchParams.get('tariff') || 'ALL';

  const [registrySetting, tariffsSetting, periodsSetting, sigsSetting, dbGroups, exportLogs] =
    await Promise.all([
      prisma.systemSetting.findUnique({ where: { key: STIPEND_MONTHLY_REGISTRY_KEY } }),
      prisma.systemSetting.findUnique({ where: { key: STIPEND_TARIFFS_SETTING_KEY } }),
      prisma.systemSetting.findUnique({ where: { key: STIPEND_PERIOD_SESSIONS_SETTING_KEY } }),
      prisma.systemSetting.findUnique({ where: { key: COLLEGE_SIGNATORIES_SETTING_KEY } }),
      prisma.group.findMany({
        include: { specialty: { select: { code: true, nameRu: true } } },
        orderBy: [{ course: 'asc' }, { name: 'asc' }],
      }),
      prisma.auditLog.findMany({
        where: { action: 'STIPEND_EXPORT' },
        include: { actor: { select: { fullName: true, role: true } } },
        orderBy: { createdAt: 'desc' },
        take: 30,
      }),
    ]);

  const registry = parseMonthlyRegistry(registrySetting?.value);
  const tariffVersions = parseTariffVersions(tariffsSetting?.value);
  const periodRules = parsePeriodSessionRules(periodsSetting?.value);
  const signatoryConfigs = parseSignatoryConfigs(sigsSetting?.value);
  const currentRates = getTariffForDate(tariffVersions, '2027-01-01');

  // Build group metadata catalog
  const groupsMeta: Record<string, GroupQualificationMeta & { course: number }> = {};
  for (const g of dbGroups) {
    const inferred = inferGroupQualificationMeta({
      groupName: g.name,
      specialtyCode: g.specialty?.code,
      specialtyName: g.specialty?.nameRu,
      language: g.language,
      qualificationCode: g.qualificationCode,
      qualificationName: g.qualificationName,
    });
    groupsMeta[g.name] = { ...inferred, course: g.course };
  }

  // Lazy-build live draft for 2027-01 (only if needed)
  let liveSem1Draft: Awaited<ReturnType<typeof buildLiveDraftFromSemester1>> | null = null;
  async function getLiveSem1() {
    if (!liveSem1Draft) {
      liveSem1Draft = await buildLiveDraftFromSemester1({
        academicYear,
        tariffVersions,
        monthKey: '2027-01',
      });
    }
    return liveSem1Draft;
  }

  // Build tile status for all 10 academic year months
  const tiles = [];
  for (const m of ACADEMIC_YEAR_MONTHS) {
    const stored = registry[m.key];
    if (stored) {
      const filtered = applyFilters(stored.recipients, groupsMeta, {
        course: courseFilter,
        groupName: groupFilter,
        kind: kindFilter,
        tariff: tariffFilter,
      });
      tiles.push({
        monthKey: m.key,
        labelTitle: m.title,
        labelLower: m.lower,
        labelShort: m.short,
        half: m.half,
        docDate: stored.docDate,
        status: stored.status, // 'APPROVED' | 'DRAFT'
        sourceLabel: stored.sourceLabel || null,
        studentsCount: filtered.length,
        totalAmount: filtered.reduce((a, r) => a + r.amount, 0),
        selectable: true,
      });
    } else if (m.key === '2027-01') {
      // Preliminary draft for January 2027 from 1st semester
      const draft = await getLiveSem1();
      const filtered = applyFilters(draft.recipients, draft.groupsMeta, {
        course: courseFilter,
        groupName: groupFilter,
        kind: kindFilter,
        tariff: tariffFilter,
      });
      tiles.push({
        monthKey: m.key,
        labelTitle: m.title,
        labelLower: m.lower,
        labelShort: m.short,
        half: m.half,
        docDate: m.defaultDate,
        status: 'DRAFT' as const,
        sourceLabel: 'Предварительно (1 полугодие)',
        studentsCount: filtered.length,
        totalAmount: filtered.reduce((a, r) => a + r.amount, 0),
        selectable: filtered.length > 0,
      });
    } else {
      tiles.push({
        monthKey: m.key,
        labelTitle: m.title,
        labelLower: m.lower,
        labelShort: m.short,
        half: m.half,
        docDate: m.defaultDate,
        status: 'NO_DATA' as const,
        sourceLabel: null,
        studentsCount: 0,
        totalAmount: 0,
        selectable: false,
      });
    }
  }

  const requestedMonths = monthsParam
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const selectedKeys =
    requestedMonths.length > 0
      ? requestedMonths
      : tiles.filter((t) => t.selectable && t.half === 1).map((t) => t.monthKey);

  // Assemble month blocks for selectedKeys
  const selectedBlocks: MonthlyStipendBlockInput[] = [];
  for (const mk of selectedKeys) {
    const metaM = ACADEMIC_YEAR_MONTHS.find((x) => x.key === mk);
    if (!metaM) continue;
    const stored = registry[mk];
    if (stored) {
      const filtered = applyFilters(stored.recipients, groupsMeta, {
        course: courseFilter,
        groupName: groupFilter,
        kind: kindFilter,
        tariff: tariffFilter,
      });
      selectedBlocks.push({
        monthKey: mk,
        monthLabelLower: metaM.lower,
        monthLabelTitle: metaM.title,
        docDate: stored.docDate,
        status: stored.status,
        sourceLabel: stored.sourceLabel,
        isPreliminary: !currentRates.confirmedByAccounting && stored.status === 'DRAFT',
        rates: stored.rates,
        signatories: getSignatoriesForDate(signatoryConfigs, stored.docDate),
        rawSignatoryLines: stored.rawSignatoryLines,
        recipients: filtered,
      });
    } else if (mk === '2027-01') {
      const draft = await getLiveSem1();
      const filtered = applyFilters(draft.recipients, draft.groupsMeta, {
        course: courseFilter,
        groupName: groupFilter,
        kind: kindFilter,
        tariff: tariffFilter,
      });
      selectedBlocks.push({
        monthKey: mk,
        monthLabelLower: metaM.lower,
        monthLabelTitle: metaM.title,
        docDate: metaM.defaultDate,
        status: 'DRAFT',
        sourceLabel: 'Предварительно',
        isPreliminary: true,
        unresolvedGroups: draft.unresolvedGroups,
        rates: draft.rates,
        signatories: getSignatoriesForDate(signatoryConfigs, metaM.defaultDate),
        recipients: filtered,
      });
    }
  }

  // Handle Excel / PDF export + mandatory AuditLog recording!
  if (exportFmt === 'excel' || exportFmt === 'pdf') {
    if (selectedBlocks.length === 0) {
      return NextResponse.json({ error: 'Выберите хотя бы один месяц с данными.' }, { status: 400 });
    }

    const filtersUsed = {
      course: courseFilter,
      groupName: groupFilter,
      kind: kindFilter,
      tariff: tariffFilter,
    };

    if (exportFmt === 'excel') {
      const { buffer, grandTotalKzt, monthTotals } = await generateSemesterStipendExcel({
        months: selectedBlocks,
        groupsMeta,
        showPreliminaryBanner: !currentRates.confirmedByAccounting && selectedBlocks.some((b) => b.status === 'DRAFT'),
      });

      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          action: 'STIPEND_EXPORT',
          entityType: 'StipendMonthly',
          entityId: selectedKeys.join(','),
          newValueJson: {
            format: 'excel',
            months: selectedKeys,
            filters: filtersUsed,
            grandTotalKzt,
            monthTotals,
          },
        },
      });

      const hasDraft = selectedBlocks.some((b) => b.status === 'DRAFT');
      const monthPeriod = formatMonthKeysPeriod(selectedKeys);
      const fname = buildPortalFileName({
        kind: 'STIPEND',
        ext: 'xlsx',
        groupName: groupFilter || undefined,
        period: monthPeriod,
        statusTag: hasDraft ? 'черновик' : undefined,
      });
      return new NextResponse(new Uint8Array(buffer), {
        status: 200,
        headers: {
          'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'Content-Disposition': buildContentDisposition(fname, 'attachment'),
          'Cache-Control': 'no-store',
        },
      });
    }

    // PDF export
    const pdfBuf = await generateMonthlySummaryPdfBuffer(selectedBlocks, groupsMeta);
    const grandTotalKzt = selectedBlocks.reduce(
      (a, b) => a + b.recipients.reduce((s, r) => s + r.amount, 0),
      0
    );
    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: 'STIPEND_EXPORT',
        entityType: 'StipendMonthly',
        entityId: selectedKeys.join(','),
        newValueJson: {
          format: 'pdf',
          months: selectedKeys,
          filters: filtersUsed,
          grandTotalKzt,
        },
      },
    });

    const hasDraftPdf = selectedBlocks.some((b) => b.status === 'DRAFT');
    const pdfFname = buildPortalFileName({
      kind: 'STIPEND',
      ext: 'pdf',
      groupName: groupFilter || undefined,
      period: formatMonthKeysPeriod(selectedKeys),
      statusTag: hasDraftPdf ? 'черновик' : undefined,
    });

    return new NextResponse(new Uint8Array(pdfBuf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': buildContentDisposition(pdfFname, 'attachment'),
        'Cache-Control': 'no-store',
      },
    });
  }

  // JSON response for PeriodSelector UI + preview table
  const selectedTotalKzt = selectedBlocks.reduce(
    (a, b) => a + b.recipients.reduce((s, r) => s + r.amount, 0),
    0
  );

  // Run IIN check on selected blocks
  const allRecipientsInSelected = selectedBlocks.flatMap((b) =>
    b.recipients.map((r) => ({
      studentId: r.studentId,
      fullName: r.fullName,
      groupName: r.groupName,
      iin: r.iin,
    }))
  );
  const uniqueByIinCheck = Array.from(
    new Map(allRecipientsInSelected.map((r) => [`${r.groupName}::${r.fullName}`, r])).values()
  );
  const iinReport = validateStudentIinBatch(uniqueByIinCheck);

  // Security: map IIN -> internal Student.id so studentId NEVER exposes IIN in API responses
  const allDbStudents = await prisma.student.findMany({
    select: { id: true, user: { select: { iin: true } } },
  });
  const dbStudentIdByIin = new Map<string, string>();
  for (const s of allDbStudents) {
    const clean = String(s.user.iin || '').replace(/\D/g, '');
    if (clean.length === 12) dbStudentIdByIin.set(clean, s.id);
  }
  const canViewIin = ['ADMIN', 'ACCOUNTANT', 'REGISTRAR', 'DIRECTOR'].includes(user.role);

  // Build reconciliation & excluded list against 1st semester summary
  const sem1Live = await getLiveSem1();
  const primaryPreviewBlock = selectedBlocks[0];
  const reconciliation = primaryPreviewBlock
    ? reconcileStipendWithSummary(
        sem1Live.summaryCompareEntries,
        primaryPreviewBlock.recipients.map((r) => ({
          studentId: sanitizeMonthlyStudentId(r.studentId, r.iin, dbStudentIdByIin),
          iin: r.iin,
          fullName: r.fullName,
          groupName: r.groupName,
          stipendKind:
            r.kind === 'Сирота'
              ? 'ORPHAN'
              : r.kind === 'Инвалид'
                ? 'DISABLED'
                : r.kind === 'Повышенная'
                  ? 'ENHANCED'
                  : 'STANDARD',
          stipendLabel: r.kind,
        }))
      )
    : null;

  return NextResponse.json({
    academicYear,
    viewerRole: user.role,
    canEdit: EDIT_ROLES.includes(user.role as (typeof EDIT_ROLES)[number]),
    canEditApprovedMonth: user.role === 'ADMIN',
    tiles,
    selectedKeys,
    selectedTotalKzt,
    tariffVersions,
    periodRules,
    signatoryConfigs,
    iinReport,
    summaryCounters: {
      totalGrantInSummary: sem1Live.summaryCompareEntries.length,
      inStipendList: sem1Live.recipients.length,
      excludedCount: sem1Live.excludedStudents.length,
    },
    excludedStudents: sem1Live.excludedStudents,
    reconciliation,
    groupsList: Object.values(groupsMeta).sort((a, b) => a.course - b.course || compareKzRu(a.groupName, b.groupName)),
    previewBlocks: selectedBlocks.map((b) => ({
      monthKey: b.monthKey,
      monthLabelTitle: b.monthLabelTitle,
      docDate: b.docDate,
      status: b.status,
      sourceLabel: b.sourceLabel || null,
      studentsCount: b.recipients.length,
      totalAmount: b.recipients.reduce((a, r) => a + r.amount, 0),
      byKind: {
        standard: b.recipients.filter((r) => r.kind === 'Обычная').length,
        enhanced: b.recipients.filter((r) => r.kind === 'Повышенная').length,
        orphan: b.recipients.filter((r) => r.kind === 'Сирота').length,
        disability: b.recipients.filter((r) => r.kind === 'Инвалид').length,
      },
      unresolvedGroups: b.unresolvedGroups || [],
      recipients: b.recipients.map((r) => ({
        ...r,
        studentId: sanitizeMonthlyStudentId(r.studentId, r.iin, dbStudentIdByIin),
        iin: canViewIin ? r.iin : '',
      })),
    })),
    exportHistory: exportLogs.map((l) => ({
      id: l.id,
      actorName: l.actor.fullName,
      actorRole: l.actor.role,
      createdAt: l.createdAt.toISOString(),
      details: l.newValueJson,
    })),
  });
}

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Необходима авторизация' }, { status: 401 });
  if (!EDIT_ROLES.includes(user.role as (typeof EDIT_ROLES)[number])) {
    return NextResponse.json({ error: 'Недостаточно прав для изменения настроек стипендии.' }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.action !== 'string') {
    return NextResponse.json({ error: 'Не указано действие (action).' }, { status: 400 });
  }

  if (body.action === 'save_tariffs') {
    const versions = body.versions as StipendTariffVersion[];
    if (!Array.isArray(versions) || versions.length === 0) {
      return NextResponse.json({ error: 'Некорректный список тарифов.' }, { status: 400 });
    }
    await upsertSetting(
      STIPEND_TARIFFS_SETTING_KEY,
      JSON.stringify(versions),
      'Б-52: Тарифы стипендии (4S/3W), надбавки и даты действия'
    );
    return NextResponse.json({ ok: true, versions });
  }

  if (body.action === 'save_signatories') {
    const configs = body.configs as SignatoryPeriodConfig[];
    if (!Array.isArray(configs) || configs.length === 0) {
      return NextResponse.json({ error: 'Некорректный список подписантов.' }, { status: 400 });
    }
    await upsertSetting(
      COLLEGE_SIGNATORIES_SETTING_KEY,
      JSON.stringify(configs),
      'Б-53: Подписи колледжа с датами действия'
    );
    return NextResponse.json({ ok: true, configs });
  }

  if (body.action === 'save_period_rules') {
    const rules = body.rules as StipendPeriodSessionRule[];
    if (!Array.isArray(rules) || rules.length === 0) {
      return NextResponse.json({ error: 'Некорректный список периодов.' }, { status: 400 });
    }
    await upsertSetting(
      STIPEND_PERIOD_SESSIONS_SETTING_KEY,
      JSON.stringify(rules),
      'Б-52: Соответствие месяцев выплаты стипендии сессиям'
    );
    return NextResponse.json({ ok: true, rules });
  }

  if (body.action === 'approve_month') {
    const monthKey = String(body.monthKey || '').trim();
    const docDate = String(body.docDate || '').trim();
    const academicYear = String(body.academicYear || '2026-2027');
    if (!/^\d{4}-\d{2}$/.test(monthKey)) {
      return NextResponse.json({ error: 'Некорректный месяц (ожидается YYYY-MM).' }, { status: 400 });
    }

    const [registrySetting, tariffsSetting] = await Promise.all([
      prisma.systemSetting.findUnique({ where: { key: STIPEND_MONTHLY_REGISTRY_KEY } }),
      prisma.systemSetting.findUnique({ where: { key: STIPEND_TARIFFS_SETTING_KEY } }),
    ]);
    const registry = parseMonthlyRegistry(registrySetting?.value);
    if (registry[monthKey]?.status === 'APPROVED') {
      return NextResponse.json(
        { error: `Месяц ${monthKey} уже утверждён и не может быть изменён.` },
        { status: 409 }
      );
    }

    const tariffVersions = parseTariffVersions(tariffsSetting?.value);
    const draft = await buildLiveDraftFromSemester1({ academicYear, tariffVersions, monthKey });

    if (draft.unresolvedGroups.length > 0) {
      return NextResponse.json(
        {
          error: 'Нельзя утвердить месяц: есть группы со статусом «Рано» или «Проверить».',
          blockers: draft.unresolvedGroups.map((g) => `${g.groupName}: ${g.reason}`),
        },
        { status: 400 }
      );
    }

    // Mandatory Block Б-51 IIN validation before approval!
    const iinCheck = validateStudentIinBatch(
      draft.recipients.map((r) => ({
        studentId: r.studentId,
        fullName: r.fullName,
        groupName: r.groupName,
        iin: r.iin,
      }))
    );
    if (!iinCheck.ok) {
      return NextResponse.json(
        {
          error: 'Нельзя утвердить месяц: обнаружены ошибки в ИИН студентов.',
          blockers: iinCheck.issues.map((i) => i.message),
        },
        { status: 400 }
      );
    }

    registry[monthKey] = {
      monthKey,
      docDate: docDate || new Date().toLocaleDateString('ru-RU'),
      status: 'APPROVED',
      sourceLabel: 'Утверждено на портале',
      approvedAt: new Date().toISOString(),
      approvedByName: user.fullName,
      rates: draft.rates,
      recipients: draft.recipients,
    };

    await upsertSetting(
      STIPEND_MONTHLY_REGISTRY_KEY,
      JSON.stringify(registry),
      'Реестр утверждённых и загруженных месяцев стипендии'
    );

    return NextResponse.json({
      ok: true,
      monthKey,
      studentsCount: draft.recipients.length,
      totalAmount: draft.recipients.reduce((a, r) => a + r.amount, 0),
    });
  }

  // Б-65: «Исправить утверждённый месяц» — только для ADMIN, с обязательной причиной и историей
  if (body.action === 'edit_approved_month_student') {
    if (user.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Исправлять утверждённый месяц может только администратор.' },
        { status: 403 }
      );
    }
    const monthKey = String(body.monthKey || '').trim();
    const editAction = String(body.editAction || '') as 'ADD' | 'REMOVE' | 'CHANGE_KIND';
    const reason = String(body.reason || '').trim();
    const studentId = String(body.studentId || '').trim();

    if (!monthKey || !['ADD', 'REMOVE', 'CHANGE_KIND'].includes(editAction)) {
      return NextResponse.json({ error: 'Некорректные параметры правки месяца.' }, { status: 400 });
    }

    const regSetting = await prisma.systemSetting.findUnique({ where: { key: STIPEND_MONTHLY_REGISTRY_KEY } });
    const registry: Record<string, ApprovedMonthRecordEditable> = regSetting?.value
      ? JSON.parse(regSetting.value)
      : {};
    const targetMonth = registry[monthKey];
    if (!targetMonth) {
      return NextResponse.json({ error: `Месяц ${monthKey} не найден в реестре.` }, { status: 404 });
    }

    try {
      const actorLabel = formatAuditActorLabel(user);
      const { updatedRecord, historyEntry } = applyApprovedMonthStudentEdit({
        monthRecord: targetMonth,
        edit: {
          action: editAction,
          studentId,
          iin: typeof body.iin === 'string' ? body.iin : undefined,
          fullName: typeof body.fullName === 'string' ? body.fullName : undefined,
          groupName: typeof body.groupName === 'string' ? body.groupName : undefined,
          course: typeof body.course === 'number' ? body.course : undefined,
          tariff: body.tariff === '3W' ? '3W' : '4S',
          newKind: typeof body.newKind === 'string' ? (body.newKind as MonthlyStipendRecipient['kind']) : undefined,
          reason,
        },
        actorId: user.id,
        actorName: actorLabel,
      });

      registry[monthKey] = updatedRecord;
      await upsertSetting(
        STIPEND_MONTHLY_REGISTRY_KEY,
        JSON.stringify(registry),
        'Реестр утверждённых и загруженных месяцев стипендии'
      );

      await prisma.auditLog.create({
        data: {
          actorId: user.id,
          action: `Исправлен утверждённый месяц ${monthKey} (${editAction}, ${historyEntry.fullName}, ${actorLabel}): ${reason}`,
          entityType: 'StipendMonthly',
          entityId: monthKey,
          oldValueJson: { before: historyEntry.before, totalKzt: historyEntry.previousMonthTotalKzt },
          newValueJson: { after: historyEntry.after, totalKzt: historyEntry.newMonthTotalKzt, reason },
        },
      });

      return NextResponse.json({
        ok: true,
        monthKey,
        historyEntry,
        newTotalKzt: historyEntry.newMonthTotalKzt,
      });
    } catch (e) {
      return NextResponse.json(
        { error: e instanceof Error ? e.message : 'Ошибка правки месяца' },
        { status: 400 }
      );
    }
  }

  return NextResponse.json({ error: `Неизвестное действие: ${body.action}` }, { status: 400 });
}
