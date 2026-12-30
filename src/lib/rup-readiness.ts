import rupStipendData from './rup-stipend-requirements.json';
import { calculateExamFinal6040 } from './grade-scale';
import { isStatusPublished } from './statement-visibility';
import { isStatementInTargetSemester } from './semester-resolution';

/**
 * Block Б-40: «Готовность группы по РУП»
 * Determines exact required subjects & statement types (CREDIT / EXAM) for a group & semester
 * strictly from RUP (ignoring duplicate/extra portal streams), detects integrity blockers
 * (empty exam scores, exam without credit, 60/40 mismatches, duplicate PE statements on same subgroup),
 * and supports admin rules/overrides with full audit trail.
 */

export const RUP_READINESS_RULES_SETTING_KEY = 'rup_readiness_rules_json';
export const GRADING_ROUND_SETTING_KEY = 'grading_round_before_grade5';

export interface RupSubjectRequirement {
  key: string;
  subjectCode: string;
  group: string;
  lang: 'kk' | 'ru';
  semester: number;
  module: string;
  ro: string;
  nameRu: string;
  nameKk: string;
  hours: number;
  isPe: boolean;
  subgroups: number;
  requiresExam: boolean;
  defaultNoExamReason?: string;
  controlRaw: string;
}

export interface OverrideNote {
  reason: string;
  actorId?: string;
  actorName: string;
  at: string;
}

export interface DuplicateChoiceRecord {
  chosenStatementId: string;
  chosenNumber: string;
  archivedStatementIds: string[];
  archivedNumbers: string[];
  reason?: string;
  actorId?: string;
  actorName: string;
  at: string;
}

export interface RupReadinessRulesConfig {
  /** Rule 1.5: PE never has an exam, credit only even if RUP lists exam. */
  peNeverHasExam: boolean;
  /** Admin overrides marking a RUP subject as "в этом семестре не вели" (keyed by req.key). */
  notTaughtOverrides: Record<string, OverrideNote>;
  /** Admin overrides marking a RUP subject as "экзамена не будет" (keyed by req.key). */
  noExamOverrides: Record<string, OverrideNote>;
  /** Admin resolution for 2+ credit/exam statements on the same subgroup (keyed by conflictKey). */
  duplicateChoices: Record<string, DuplicateChoiceRecord>;
}

export const DEFAULT_RUP_READINESS_RULES: RupReadinessRulesConfig = {
  peNeverHasExam: true,
  notTaughtOverrides: {},
  noExamOverrides: {},
  duplicateChoices: {},
};

export function parseRupReadinessRules(raw: string | null | undefined): RupReadinessRulesConfig {
  if (!raw) return { ...DEFAULT_RUP_READINESS_RULES, notTaughtOverrides: {}, noExamOverrides: {}, duplicateChoices: {} };
  try {
    const parsed = JSON.parse(raw) as Partial<RupReadinessRulesConfig>;
    return {
      peNeverHasExam: parsed.peNeverHasExam !== false,
      notTaughtOverrides: parsed.notTaughtOverrides || {},
      noExamOverrides: parsed.noExamOverrides || {},
      duplicateChoices: parsed.duplicateChoices || {},
    };
  } catch {
    return { ...DEFAULT_RUP_READINESS_RULES, notTaughtOverrides: {}, noExamOverrides: {}, duplicateChoices: {} };
  }
}

export function normalizeGroupNameKey(name: string): string {
  return String(name || '')
    .trim()
    .toUpperCase()
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, '');
}

export function isPeTitle(text: string): boolean {
  return /(?:физ\.?\s*культ|физическ[а-яё]*\s+(?:культ|качеств)|дене\s+шынықт|дене\s+қасиет)/i.test(
    text || ''
  );
}

function normalizeMatchText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\b(?:оо?м|жмм|пм|км|бм|р\.?\s*о\.?|о\.?\s*н\.?)\s*\d+(?:\.\d+)?\.?/gi, ' ')
    .replace(/[^a-zа-яәіңғүұқөһ0-9]+/gi, ' ')
    .trim();
}

function extractRoNums(text: string): string[] {
  const out = new Set<string>();
  const re = /\b(\d+\.\d+)\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(text || ''))) !== null) {
    out.add(m[1]);
  }
  return Array.from(out);
}

export interface StreamForReadiness {
  id: string;
  code: string;
  semester: number;
  subgroup: number;
  isPractice?: boolean;
  isArchived?: boolean;
  customTitleRu?: string | null;
  customTitleKk?: string | null;
  subject: {
    id: string;
    code: string;
    nameRu: string;
    nameKk: string;
    controlForm: string;
  };
  teacher: {
    id: string;
    fullName: string;
  };
  statements: Array<{
    id: string;
    number: string;
    type: 'CREDIT' | 'EXAM';
    status: 'DRAFT' | 'SUBMITTED' | 'APPROVED';
    submittedBy?: string | null;
    approvedBy?: string | null;
    approvedAt?: Date | string | null;
    submittedAt?: Date | string | null;
    examDate?: Date | string | null;
    createdAt?: Date | string | null;
    rows: Array<{
      id: string;
      studentId: string;
      studentName?: string;
      admissionRating: number | null;
      writtenScore: number | null;
      oralScore: number | null;
      examTotalScore: number | null;
      finalScore: number | null;
      roAvg?: number | null;
      creditScore?: number | null;
      letter?: string | null;
    }>;
  }>;
}

export interface MissingRequirementItem {
  reqKey: string;
  subjectName: string;
  ro: string;
  missingType: 'CREDIT' | 'EXAM';
  label: string;
  state: 'NOT_FOUND' | 'DRAFT_ONLY' | 'EXAM_EMPTY' | 'NO_CREDIT';
  teacherName: string | null;
  teacherId: string | null;
  streamId: string | null;
  statementNumber?: string | null;
}

export interface DuplicateSubgroupConflict {
  conflictKey: string;
  groupName: string;
  subjectName: string;
  subgroup: number;
  statementType: 'CREDIT' | 'EXAM';
  resolved: boolean;
  chosenStatementId: string | null;
  statements: Array<{
    statementId: string;
    streamId: string;
    number: string;
    status: string;
    teacherName: string;
    subjectTitle: string;
    filledRows: number;
  }>;
  diffCount: number;
  diffs: Array<{
    studentId: string;
    studentName: string;
    score1: number | null;
    score2: number | null;
  }>;
}

export interface Mismatch6040Item {
  statementId: string;
  rowId: string;
  studentId: string;
  studentName: string;
  subjectName: string;
  creditNumber: string;
  creditScore: number;
  examNumber: string;
  examScore: number;
  actualFinal: number | null;
  expectedFinal: number;
}

export interface EmptyExamItem {
  statementId: string;
  streamId: string;
  number: string;
  status: string;
  subjectName: string;
  teacherName: string;
}

export interface ExamWithoutCreditItem {
  statementId: string;
  streamId: string;
  number: string;
  subjectName: string;
  teacherName: string;
}

export interface EvaluatedRupSubject {
  reqKey: string;
  subjectCode: string;
  module: string;
  ro: string;
  nameRu: string;
  nameKk: string;
  displayName: string;
  isPe: boolean;
  hours: number;
  requiresExam: boolean;
  noExamReason: string | null;
  notTaughtReason: string | null;
  matchedStreamIds: string[];
  hasApprovedCredit: boolean;
  hasApprovedExam: boolean;
  hasDraftCredit: boolean;
  hasDraftExam: boolean;
  isClosed: boolean;
  examEmptyNumber: string | null;
  examWithoutCreditNumber: string | null;
  teacherName: string | null;
  teacherId: string | null;
}

export interface GroupRupReadinessResult {
  groupName: string;
  semester: number;
  hasRupCatalog: boolean;
  requiredCount: number;
  closedCount: number;
  skippedNotTaughtCount: number;
  status: 'READY' | 'NEEDS_REVIEW' | 'EARLY';
  earlyLabel: string | null;
  subjects: EvaluatedRupSubject[];
  missingStatements: MissingRequirementItem[];
  emptyExamStatements: EmptyExamItem[];
  examWithoutCredit: ExamWithoutCreditItem[];
  mismatch6040: Mismatch6040Item[];
  duplicateSubgroupConflicts: DuplicateSubgroupConflict[];
  ignoredStatementIds: string[];
}

export function getRupRequirementsForGroup(
  groupName: string,
  semester: number
): RupSubjectRequirement[] {
  const map = (rupStipendData as { byGroupSem: Record<string, RupSubjectRequirement[]> }).byGroupSem;
  const direct = map[`${groupName}|${semester}`];
  if (direct) return direct;
  const normTarget = normalizeGroupNameKey(groupName);
  for (const [k, list] of Object.entries(map)) {
    const [g, s] = k.split('|');
    if (Number(s) === semester && normalizeGroupNameKey(g) === normTarget) {
      return list;
    }
  }
  return [];
}

function scoreStreamToRequirement(stream: StreamForReadiness, req: RupSubjectRequirement): number {
  const titleRu = stream.customTitleRu || stream.subject.nameRu || '';
  const titleKk = stream.customTitleKk || stream.subject.nameKk || '';
  const combined = `${titleRu} ${titleKk}`;
  if (/факультатив/i.test(combined) || stream.isPractice) return 0;

  const streamIsPe = isPeTitle(combined);
  if (req.isPe) {
    return streamIsPe ? 100 : 0;
  }
  if (streamIsPe) return 0;

  let score = 0;
  const nStreamRu = normalizeMatchText(titleRu);
  const nStreamKk = normalizeMatchText(titleKk);
  const nReqRu = normalizeMatchText(req.nameRu);
  const nReqKk = normalizeMatchText(req.nameKk);

  if (nReqRu && (nStreamRu === nReqRu || nStreamKk === nReqRu)) score += 100;
  else if (nReqKk && (nStreamKk === nReqKk || nStreamRu === nReqKk)) score += 100;
  else if (
    (nReqRu && nReqRu.length >= 6 && (nStreamRu.includes(nReqRu) || nReqRu.includes(nStreamRu))) ||
    (nReqKk && nReqKk.length >= 6 && (nStreamKk.includes(nReqKk) || nReqKk.includes(nStreamKk)))
  ) {
    score += 75;
  } else {
    // Word overlap
    const reqWords = new Set(
      `${nReqRu} ${nReqKk}`.split(/\s+/).filter((w) => w.length >= 4)
    );
    const streamWords = new Set(
      `${nStreamRu} ${nStreamKk}`.split(/\s+/).filter((w) => w.length >= 4)
    );
    let hits = 0;
    for (const w of reqWords) if (streamWords.has(w)) hits++;
    if (hits >= 2) score += hits * 20;
    else if (hits === 1 && reqWords.size <= 2) score += 35;
  }

  // RO number match bonus (only when same module or non-empty word overlap to avoid ОН 1.1 collision)
  const reqRos = extractRoNums(req.ro);
  const streamRos = extractRoNums(combined);
  const sharedRos = reqRos.filter((r) => streamRos.includes(r));
  if (sharedRos.length > 0 && score >= 20) {
    score += 40;
  } else if (sharedRos.length > 0 && reqRos.length > 0) {
    // Check module number too (e.g. КМ 11 / РО 11.1)
    const modNum = (req.module.match(/\d+/) || [])[0];
    if (modNum && Number(modNum) >= 5) {
      // High module numbers (ПМ 5..14) are unique per specialty
      score += 55;
    }
  }

  return score;
}

/**
 * Evaluates a group's RUP readiness and integrity checks for a given semester (Б-40).
 */
export function evaluateGroupRupReadiness(params: {
  groupName: string;
  groupLanguage: string | null | undefined;
  semester: number;
  streams: StreamForReadiness[];
  rules?: RupReadinessRulesConfig;
  studentNamesById?: Record<string, string>;
}): GroupRupReadinessResult {
  const rules = params.rules || DEFAULT_RUP_READINESS_RULES;
  const preferKk = (params.groupLanguage || 'ru').toLowerCase() === 'kk';
  const targetSem: 1 | 2 = params.semester === 2 ? 2 : 1;
  const activeStreams = params.streams.filter(
    (s) =>
      !s.isArchived &&
      !s.isPractice &&
      (s.semester === params.semester ||
        s.statements.some(
          (sm) => isStatusPublished(sm.status) && isStatementInTargetSemester(sm, s.semester, targetSem)
        ))
  );
  const requirements = getRupRequirementsForGroup(params.groupName, params.semester);

  const ignoredStatementIds = new Set<string>();
  const duplicateSubgroupConflicts: DuplicateSubgroupConflict[] = [];
  const emptyExamStatements: EmptyExamItem[] = [];
  const examWithoutCredit: ExamWithoutCreditItem[] = [];
  const mismatch6040: Mismatch6040Item[] = [];

  // 1. Detect duplicate published statements on the same PE subgroup (1.4)
  const peStreams = activeStreams.filter((s) =>
    isPeTitle(`${s.customTitleRu || ''} ${s.subject.nameRu} ${s.subject.nameKk}`)
  );
  const pePublishedCredit = peStreams.flatMap((s) =>
    s.statements
      .filter((sm) => sm.type === 'CREDIT' && isStatusPublished(sm.status))
      .map((sm) => ({ stream: s, stmt: sm }))
  );

  // Group PE credit statements by overlapping student set (catches sub=0 vs sub=1 duplicates like МОПУАТ 9-23-2 and МПО 9-23-2!)
  if (pePublishedCredit.length >= 2) {
    const visited = new Set<number>();
    for (let i = 0; i < pePublishedCredit.length; i++) {
      if (visited.has(i)) continue;
      const a = pePublishedCredit[i];
      const aIds = new Set(a.stmt.rows.filter((r) => r.finalScore !== null).map((r) => r.studentId));
      const cluster = [a];
      visited.add(i);
      for (let j = i + 1; j < pePublishedCredit.length; j++) {
        if (visited.has(j)) continue;
        const b = pePublishedCredit[j];
        const bIds = new Set(b.stmt.rows.filter((r) => r.finalScore !== null).map((r) => r.studentId));
        let overlap = 0;
        for (const id of aIds) if (bIds.has(id)) overlap++;
        // Significant student overlap (e.g. >= 5 students in both PE credit statements) => duplicate for same subgroup!
        if (overlap >= 5) {
          cluster.push(b);
          visited.add(j);
        }
      }

      if (cluster.length >= 2) {
        const subNum =
          cluster.find((c) => c.stream.subgroup > 0)?.stream.subgroup ?? 1;
        const sortedCluster = [...cluster].sort((x, y) =>
          x.stmt.number.localeCompare(y.stmt.number)
        );
        const conflictKey = `DUP:${normalizeGroupNameKey(params.groupName)}:${params.semester}:PE:sub${subNum}`;
        const resolution = rules.duplicateChoices[conflictKey];

        // Build differing student score list between first two statements
        const map1 = new Map(sortedCluster[0].stmt.rows.map((r) => [r.studentId, r]));
        const map2 = new Map(sortedCluster[1].stmt.rows.map((r) => [r.studentId, r]));
        const allStuIds = new Set([...map1.keys(), ...map2.keys()]);
        const diffs: DuplicateSubgroupConflict['diffs'] = [];
        for (const sid of allStuIds) {
          const r1 = map1.get(sid);
          const r2 = map2.get(sid);
          const s1 = r1?.finalScore ?? null;
          const s2 = r2?.finalScore ?? null;
          if (s1 !== null && s2 !== null && Math.abs(s1 - s2) > 0.05) {
            diffs.push({
              studentId: sid,
              studentName:
                r1?.studentName ||
                r2?.studentName ||
                params.studentNamesById?.[sid] ||
                sid,
              score1: s1,
              score2: s2,
            });
          }
        }

        const resolved = Boolean(
          resolution &&
            sortedCluster.some((c) => c.stmt.id === resolution.chosenStatementId)
        );
        if (resolved && resolution) {
          for (const c of sortedCluster) {
            if (c.stmt.id !== resolution.chosenStatementId) {
              ignoredStatementIds.add(c.stmt.id);
            }
          }
        }

        duplicateSubgroupConflicts.push({
          conflictKey,
          groupName: params.groupName,
          subjectName: preferKk ? 'Дене шынықтыру' : 'Физическая культура',
          subgroup: subNum,
          statementType: 'CREDIT',
          resolved,
          chosenStatementId: resolved ? resolution.chosenStatementId : null,
          statements: sortedCluster.map((c) => ({
            statementId: c.stmt.id,
            streamId: c.stream.id,
            number: c.stmt.number,
            status: c.stmt.status,
            teacherName: c.stream.teacher.fullName,
            subjectTitle: c.stream.customTitleRu || c.stream.subject.nameRu,
            filledRows: c.stmt.rows.filter((r) => r.finalScore !== null).length,
          })),
          diffCount: diffs.length,
          diffs,
        });
      }
    }
  }

  // 2. Scan active streams for empty exam statements, exam without credit, and 60/40 mismatches (1.3)
  for (const s of activeStreams) {
    const pub = s.statements.filter(
      (sm) => isStatusPublished(sm.status) && !ignoredStatementIds.has(sm.id)
    );
    const credit = pub.find((sm) => sm.type === 'CREDIT');
    const exam = pub.find((sm) => sm.type === 'EXAM');
    const subjTitle = s.customTitleRu || s.subject.nameRu;

    if (exam) {
      const hasAnyExamScore = exam.rows.some(
        (r) => r.examTotalScore !== null || r.writtenScore !== null || r.oralScore !== null
      );
      if (!hasAnyExamScore) {
        emptyExamStatements.push({
          statementId: exam.id,
          streamId: s.id,
          number: exam.number,
          status: exam.status,
          subjectName: subjTitle,
          teacherName: s.teacher.fullName,
        });
      }
      if (!credit) {
        examWithoutCredit.push({
          statementId: exam.id,
          streamId: s.id,
          number: exam.number,
          subjectName: subjTitle,
          teacherName: s.teacher.fullName,
        });
      }
      if (credit && hasAnyExamScore) {
        const cByStu = new Map(credit.rows.map((r) => [r.studentId, r]));
        for (const er of exam.rows) {
          const cr = cByStu.get(er.studentId);
          const cScore = cr?.finalScore ?? cr?.roAvg ?? er.admissionRating;
          const eScore = er.examTotalScore;
          if (cScore !== null && cScore !== undefined && eScore !== null && eScore !== undefined) {
            const expected = calculateExamFinal6040(cScore, eScore);
            if (
              expected !== null &&
              (er.finalScore === null || Math.abs(er.finalScore - expected) > 0.05)
            ) {
              mismatch6040.push({
                statementId: exam.id,
                rowId: er.id,
                studentId: er.studentId,
                studentName:
                  er.studentName || params.studentNamesById?.[er.studentId] || er.studentId,
                subjectName: subjTitle,
                creditNumber: credit.number,
                creditScore: cScore,
                examNumber: exam.number,
                examScore: eScore,
                actualFinal: er.finalScore,
                expectedFinal: expected,
              });
            }
          }
        }
      }
    }
  }

  // 3. Match each RUP requirement against active streams
  const evaluatedSubjects: EvaluatedRupSubject[] = [];
  const missingStatements: MissingRequirementItem[] = [];
  const emptyExamIdSet = new Set(emptyExamStatements.map((x) => x.statementId));

  let requiredCount = 0;
  let closedCount = 0;
  let skippedNotTaughtCount = 0;

  for (const req of requirements) {
    const notTaught = rules.notTaughtOverrides[req.key];
    const noExamManual = rules.noExamOverrides[req.key];
    const effectiveRequiresExam = req.isPe
      ? !rules.peNeverHasExam && req.requiresExam
      : Boolean(req.requiresExam && !noExamManual);
    const noExamReason = req.isPe
      ? 'Физкультура: только зачёт (правило колледжа)'
      : noExamManual?.reason || req.defaultNoExamReason || null;

    const displayName = preferKk ? req.nameKk || req.nameRu : req.nameRu || req.nameKk;

    if (notTaught) {
      skippedNotTaughtCount++;
      evaluatedSubjects.push({
        reqKey: req.key,
        subjectCode: req.subjectCode,
        module: req.module,
        ro: req.ro,
        nameRu: req.nameRu,
        nameKk: req.nameKk,
        displayName,
        isPe: req.isPe,
        hours: req.hours,
        requiresExam: false,
        noExamReason,
        notTaughtReason: notTaught.reason,
        matchedStreamIds: [],
        hasApprovedCredit: false,
        hasApprovedExam: false,
        hasDraftCredit: false,
        hasDraftExam: false,
        isClosed: true,
        examEmptyNumber: null,
        examWithoutCreditNumber: null,
        teacherName: null,
        teacherId: null,
      });
      continue;
    }

    requiredCount++;

    // Find all matching streams for this RUP subject
    const matchedStreams = activeStreams.filter((s) => scoreStreamToRequirement(s, req) >= 50);
    const allStmts = matchedStreams.flatMap((s) =>
      s.statements
        .filter((sm) => !ignoredStatementIds.has(sm.id))
        .map((sm) => ({ stream: s, stmt: sm }))
    );

    const approvedCredits = allStmts.filter(
      (x) => x.stmt.type === 'CREDIT' && x.stmt.status === 'APPROVED'
    );
    const publishedCredits = allStmts.filter(
      (x) => x.stmt.type === 'CREDIT' && isStatusPublished(x.stmt.status)
    );
    const draftCredits = allStmts.filter(
      (x) => x.stmt.type === 'CREDIT' && x.stmt.status === 'DRAFT'
    );

    const approvedExams = allStmts.filter(
      (x) => x.stmt.type === 'EXAM' && x.stmt.status === 'APPROVED' && !emptyExamIdSet.has(x.stmt.id)
    );
    const emptyExamMatch = allStmts.find(
      (x) => x.stmt.type === 'EXAM' && emptyExamIdSet.has(x.stmt.id)
    );
    const draftExams = allStmts.filter(
      (x) => x.stmt.type === 'EXAM' && x.stmt.status === 'DRAFT'
    );

    const hasApprovedCredit = approvedCredits.length > 0;
    const hasApprovedExam = approvedExams.length > 0;
    const hasAnyExamStmt = allStmts.some((x) => x.stmt.type === 'EXAM' && isStatusPublished(x.stmt.status));
    const examNoCredit = hasAnyExamStmt && publishedCredits.length === 0;
    const primaryStream = matchedStreams[0] || null;

    if (!hasApprovedCredit) {
      missingStatements.push({
        reqKey: req.key,
        subjectName: displayName,
        ro: req.ro,
        missingType: 'CREDIT',
        label: `Нет ведомости: ${displayName}, зачётная`,
        state: examNoCredit ? 'NO_CREDIT' : draftCredits.length > 0 ? 'DRAFT_ONLY' : 'NOT_FOUND',
        teacherName: primaryStream?.teacher.fullName || null,
        teacherId: primaryStream?.teacher.id || null,
        streamId: primaryStream?.id || null,
      });
    }

    if (effectiveRequiresExam && !hasApprovedExam) {
      missingStatements.push({
        reqKey: req.key,
        subjectName: displayName,
        ro: req.ro,
        missingType: 'EXAM',
        label: emptyExamMatch
          ? `Пустые баллы экзамена: ${displayName} (${emptyExamMatch.stmt.number})`
          : `Нет ведомости: ${displayName}, экзаменационная`,
        state: emptyExamMatch
          ? 'EXAM_EMPTY'
          : draftExams.length > 0
          ? 'DRAFT_ONLY'
          : 'NOT_FOUND',
        teacherName: primaryStream?.teacher.fullName || null,
        teacherId: primaryStream?.teacher.id || null,
        streamId: primaryStream?.id || null,
        statementNumber: emptyExamMatch?.stmt.number || null,
      });
    }

    const isClosed =
      hasApprovedCredit &&
      !examNoCredit &&
      !emptyExamMatch &&
      (!effectiveRequiresExam || hasApprovedExam);

    if (isClosed) closedCount++;

    evaluatedSubjects.push({
      reqKey: req.key,
      subjectCode: req.subjectCode,
      module: req.module,
      ro: req.ro,
      nameRu: req.nameRu,
      nameKk: req.nameKk,
      displayName,
      isPe: req.isPe,
      hours: req.hours,
      requiresExam: effectiveRequiresExam,
      noExamReason,
      notTaughtReason: null,
      matchedStreamIds: matchedStreams.map((s) => s.id),
      hasApprovedCredit,
      hasApprovedExam,
      hasDraftCredit: draftCredits.length > 0,
      hasDraftExam: draftExams.length > 0,
      isClosed,
      examEmptyNumber: emptyExamMatch?.stmt.number || null,
      examWithoutCreditNumber: examNoCredit
        ? allStmts.find((x) => x.stmt.type === 'EXAM')?.stmt.number || null
        : null,
      teacherName: primaryStream?.teacher.fullName || null,
      teacherId: primaryStream?.teacher.id || null,
    });
  }

  const unresolvedDuplicates = duplicateSubgroupConflicts.filter((d) => !d.resolved);
  const hasRupCatalog = requirements.length > 0;
  const isEarly = hasRupCatalog
    ? closedCount < requiredCount || missingStatements.length > 0
    : false;
  const hasReviewBlockers =
    unresolvedDuplicates.length > 0 ||
    mismatch6040.length > 0 ||
    emptyExamStatements.length > 0 ||
    examWithoutCredit.length > 0;

  const status: GroupRupReadinessResult['status'] = isEarly
    ? 'EARLY'
    : hasReviewBlockers
    ? 'NEEDS_REVIEW'
    : 'READY';

  return {
    groupName: params.groupName,
    semester: params.semester,
    hasRupCatalog,
    requiredCount,
    closedCount,
    skippedNotTaughtCount,
    status,
    earlyLabel: isEarly ? `Рано: закрыто ${closedCount} из ${requiredCount}` : null,
    subjects: evaluatedSubjects,
    missingStatements,
    emptyExamStatements,
    examWithoutCredit,
    mismatch6040,
    duplicateSubgroupConflicts,
    ignoredStatementIds: Array.from(ignoredStatementIds),
  };
}
