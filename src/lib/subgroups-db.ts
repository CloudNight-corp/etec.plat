import { prisma } from './prisma';
import {
  DEFAULT_PE_RULE_CONFIG,
  evaluateGroupEligibility,
  matchesSubgroupSubject,
  pickSmallestSubgroup,
  type SubgroupRuleConfig,
  type SubgroupSubjectMatcher,
} from './subgroups';

export const PE_SUBGROUP_THRESHOLD_KEY = 'pe_subgroup_min_students';

export async function getPeSubgroupThreshold(): Promise<number> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: PE_SUBGROUP_THRESHOLD_KEY },
  });
  const parsed = Number(row?.value);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 100) {
    return Math.floor(parsed);
  }
  return DEFAULT_PE_RULE_CONFIG.minStudentsExclusive;
}

export async function ensureDefaultPeSubgroupRule() {
  const threshold = await getPeSubgroupThreshold();
  const existing = await prisma.subgroupRule.findUnique({
    where: { code: DEFAULT_PE_RULE_CONFIG.code },
  });
  if (existing) {
    if (existing.minStudentsExclusive !== threshold) {
      return prisma.subgroupRule.update({
        where: { id: existing.id },
        data: { minStudentsExclusive: threshold },
      });
    }
    return existing;
  }
  return prisma.subgroupRule.create({
    data: {
      code: DEFAULT_PE_RULE_CONFIG.code,
      name: DEFAULT_PE_RULE_CONFIG.name,
      subjectMatcherJson: DEFAULT_PE_RULE_CONFIG.subjectMatcher as unknown as object,
      groupPrefix: DEFAULT_PE_RULE_CONFIG.groupPrefix,
      excludePrefixesJson: DEFAULT_PE_RULE_CONFIG.excludePrefixes,
      minStudentsExclusive: threshold,
      partsCount: DEFAULT_PE_RULE_CONFIG.partsCount,
      sortOrder: DEFAULT_PE_RULE_CONFIG.sortOrder,
      isActive: true,
    },
  });
}

export function ruleRowToConfig(row: {
  code: string;
  name: string;
  subjectMatcherJson: unknown;
  groupPrefix: string;
  excludePrefixesJson: unknown;
  minStudentsExclusive: number;
  partsCount: number;
  sortOrder: string;
}): SubgroupRuleConfig {
  const matcher =
    row.subjectMatcherJson && typeof row.subjectMatcherJson === 'object'
      ? (row.subjectMatcherJson as SubgroupSubjectMatcher)
      : ({ kind: 'PE_PRESET' } as SubgroupSubjectMatcher);
  const excludePrefixes = Array.isArray(row.excludePrefixesJson)
    ? row.excludePrefixesJson.map(String)
    : ['К'];
  return {
    code: row.code,
    name: row.name,
    subjectMatcher: matcher,
    groupPrefix: row.groupPrefix,
    excludePrefixes,
    minStudentsExclusive: row.minStudentsExclusive,
    partsCount: row.partsCount,
    sortOrder: 'KZ_RU_ALPHA',
  };
}

/**
 * Finds the active SubgroupRule matching a given subject (if any).
 */
export async function findMatchingSubgroupRule(subject: {
  id?: string;
  nameRu: string;
  nameKk?: string | null;
}) {
  await ensureDefaultPeSubgroupRule();
  const rules = await prisma.subgroupRule.findMany({
    where: { isActive: true },
    orderBy: { createdAt: 'asc' },
  });
  for (const r of rules) {
    const cfg = ruleRowToConfig(r);
    if (matchesSubgroupSubject(cfg.subjectMatcher, subject)) {
      return { row: r, config: cfg };
    }
  }
  return null;
}

/**
 * Server-side source of truth for which ACTIVE students belong to a Stream (Б-28).
 * - If stream.subgroup === 0 -> all active students in the group.
 * - If stream.subgroup > 0:
 *   - Looks up per-rule SubgroupAssignment rows first (so English > 24 and PE > 20 coexist cleanly!).
 *   - Falls back to `Student.subgroup` when no explicit rule assignments exist yet for that group.
 */
export async function getAllowedActiveStudentsForStream(stream: {
  groupId: string;
  subgroup: number;
  subject: { id?: string; nameRu: string; nameKk?: string | null };
}): Promise<{
  effectiveSubgroup: number;
  studentIds: string[];
  subgroupByStudentId: Map<string, number>;
}> {
  const activeStudents = await prisma.student.findMany({
    where: { groupId: stream.groupId, status: 'ACTIVE' },
    select: { id: true, subgroup: true },
  });

  const subgroupByStudentId = new Map<string, number>();
  for (const st of activeStudents) {
    subgroupByStudentId.set(st.id, st.subgroup);
  }

  if (stream.subgroup <= 0) {
    return {
      effectiveSubgroup: 0,
      studentIds: activeStudents.map((s) => s.id),
      subgroupByStudentId,
    };
  }

  const matchedRule = await findMatchingSubgroupRule(stream.subject);
  if (matchedRule) {
    const ruleAssignments = await prisma.subgroupAssignment.findMany({
      where: { ruleId: matchedRule.row.id, groupId: stream.groupId },
      select: { studentId: true, subgroup: true },
    });
    if (ruleAssignments.length > 0) {
      for (const a of ruleAssignments) {
        subgroupByStudentId.set(a.studentId, a.subgroup);
      }
    }
  }

  const allowedIds = activeStudents
    .filter((s) => (subgroupByStudentId.get(s.id) ?? s.subgroup) === stream.subgroup)
    .map((s) => s.id);

  return {
    effectiveSubgroup: stream.subgroup,
    studentIds: allowedIds,
    subgroupByStudentId,
  };
}

/**
 * Checks on the server whether `studentId` is allowed in `stream`.
 * Used by POST /api/journal and PUT /api/statements to enforce strict subgroup isolation (403 on violation).
 */
export async function isStudentAllowedInStream(
  stream: {
    groupId: string;
    subgroup: number;
    subject: { id?: string; nameRu: string; nameKk?: string | null };
  },
  studentId: string
): Promise<boolean> {
  if (stream.subgroup <= 0) {
    const st = await prisma.student.findUnique({
      where: { id: studentId },
      select: { groupId: true },
    });
    return st?.groupId === stream.groupId;
  }
  const { studentIds } = await getAllowedActiveStudentsForStream(stream);
  return studentIds.includes(studentId);
}

/**
 * When a new student is added to a group that is already split (or eligible under any active rule),
 * places them into the subgroup with the fewest active students WITHOUT reshuffling anyone else.
 */
export async function assignNewStudentToSmallestSubgroup(params: {
  studentId: string;
  groupId: string;
  actorId?: string | null;
}): Promise<number> {
  await ensureDefaultPeSubgroupRule();
  const [group, activePeers, rules] = await Promise.all([
    prisma.group.findUnique({
      where: { id: params.groupId },
      select: { id: true, name: true },
    }),
    prisma.student.findMany({
      where: {
        groupId: params.groupId,
        status: 'ACTIVE',
        id: { not: params.studentId },
      },
      select: { id: true, subgroup: true },
    }),
    prisma.subgroupRule.findMany({ where: { isActive: true } }),
  ]);

  if (!group) return 1;

  let chosenPeSubgroup: number | null = null;

  for (const r of rules) {
    const cfg = ruleRowToConfig(r);
    const existingRuleAssignments = await prisma.subgroupAssignment.findMany({
      where: {
        ruleId: r.id,
        groupId: params.groupId,
        studentId: { in: activePeers.map((p) => p.id) },
      },
      select: { studentId: true, subgroup: true },
    });

    const elig = evaluateGroupEligibility({
      groupName: group.name,
      activeStudentCount: activePeers.length + 1,
      rule: cfg,
    });

    // Only auto-assign into rule if group already has split assignments OR meets split eligibility
    if (existingRuleAssignments.length > 0 || elig.shouldSplit) {
      const peerSubs =
        existingRuleAssignments.length > 0
          ? existingRuleAssignments.map((a) => a.subgroup)
          : activePeers.map((p) => p.subgroup);
      const picked = pickSmallestSubgroup(peerSubs, cfg.partsCount);
      await prisma.subgroupAssignment.upsert({
        where: {
          ruleId_studentId: { ruleId: r.id, studentId: params.studentId },
        },
        update: { groupId: params.groupId, subgroup: picked, isManual: false, updatedBy: params.actorId || null },
        create: {
          ruleId: r.id,
          groupId: params.groupId,
          studentId: params.studentId,
          subgroup: picked,
          isManual: false,
          updatedBy: params.actorId || null,
        },
      });
      if (r.code === DEFAULT_PE_RULE_CONFIG.code) {
        chosenPeSubgroup = picked;
      }
    }
  }

  const finalSubgroup =
    chosenPeSubgroup ?? pickSmallestSubgroup(activePeers.map((p) => p.subgroup), 2);
  await prisma.student.update({
    where: { id: params.studentId },
    data: { subgroup: finalSubgroup },
  });
  return finalSubgroup;
}
