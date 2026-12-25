import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { compareKzRu } from '@/lib/kz-sort';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import {
  cleanRupDisplayText,
  parseGroupMeta,
  resolveOutcomesForStatement,
  type RupPlan,
} from '@/lib/rup-outcomes';
import {
  getAllStreamRoBindings,
  getRupOutcomesCatalog,
  STREAM_RO_BINDINGS_SETTING_KEY,
} from '@/lib/rup-outcomes-db';
import {
  computeSubjectCardTotals,
  courseAndTermToRupSemester,
  formatSubjectDisplayByLang,
  getOfficialPeSemesterHours,
  rupSemesterToCourseAndTerm,
  type StoredSubjectCatalogRecord,
  type SubjectControlKind,
  type SubjectRupCardConfig,
  validateSubjectCard,
} from '@/lib/subject-catalog-types';

const SUBJECT_CATALOG_KEY = 'subject_catalog_configs_json';

async function loadStoredConfigs(): Promise<Record<string, StoredSubjectCatalogRecord>> {
  const row = await prisma.systemSetting.findUnique({ where: { key: SUBJECT_CATALOG_KEY } });
  if (!row?.value) return {};
  try {
    const parsed = JSON.parse(row.value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

async function saveStoredConfigs(map: Record<string, StoredSubjectCatalogRecord>) {
  await prisma.systemSetting.upsert({
    where: { key: SUBJECT_CATALOG_KEY },
    update: {
      value: JSON.stringify(map),
      description: 'Карточки справочника предметов по РУП (модули, РО/ОН, семестры, часы)',
    },
    create: {
      key: SUBJECT_CATALOG_KEY,
      value: JSON.stringify(map),
      description: 'Карточки справочника предметов по РУП (модули, РО/ОН, семестры, часы)',
    },
  });
}

function matchGroupToPlanId(
  plans: RupPlan[],
  group: { name: string; admissionYear: number | null; specialtyCode: string | null }
): string | null {
  const meta = parseGroupMeta(group.name, group.admissionYear);
  let bestId: string | null = null;
  let bestScore = -999;

  for (const plan of plans) {
    let score = 0;
    if (meta.cohort) {
      if (plan.cohort === meta.cohort) score += 75;
      else if (meta.cohort === '2023-2024' && plan.cohort === '2024-2025') score += 15;
      else score -= 10;
    }
    const pUpper = meta.prefix.toUpperCase();
    if (pUpper) {
      if (plan.groupPrefixes.includes(pUpper)) score += 120;
      else if (plan.groupPrefixes.some((gp) => pUpper.startsWith(gp) || gp.startsWith(pUpper))) {
        score += 75;
      }
    }
    const cleanSpec = (group.specialtyCode || '').replace(/\D/g, '');
    if (cleanSpec && plan.specialtyCode && plan.specialtyCode === cleanSpec) score += 55;
    if (meta.baseGrade !== null && plan.baseGrade !== null) {
      if (plan.baseGrade === meta.baseGrade) score += 35;
      else score -= 15;
    }
    if (score > bestScore) {
      bestScore = score;
      bestId = plan.id;
    }
  }

  return bestScore >= 30 ? bestId : null;
}

function normalizeForDuplicateKey(name: string): string {
  return cleanSubjectDisplayName(name)
    .toLowerCase()
    .replace(/^(?:(?:пм|км|оом|жмм|бм)\s*\d+\.?\s*)+/i, '')
    .replace(/^(?:(?:ро|он)\s*\d+\.\d+[,.\s]*)+/i, '')
    .replace(/[^a-zа-яәіңғүұқөһ0-9]+/gi, ' ')
    .trim();
}

function hasKazakhName(nameRu: string, nameKk: string): boolean {
  const kk = (nameKk || '').trim();
  if (!kk) return false;
  // If Kazakh name contains Kazakh-specific letters or differs from Russian name
  if (/[әіңғүұқөһ]/i.test(kk)) return true;
  if (kk.toLowerCase() !== (nameRu || '').trim().toLowerCase()) return true;
  return false;
}

function buildAutoPlanConfig(params: {
  subject: {
    id: string;
    nameRu: string;
    hoursTotal: number;
    controlForm: string;
  };
  plan: RupPlan;
  sampleGroupName: string;
  sampleCourse: number;
  sampleTerm: number;
  catalog: { version: number; updatedAt: string; plans: RupPlan[] };
}): SubjectRupCardConfig | null {
  const { subject, plan, sampleGroupName, sampleCourse, sampleTerm, catalog } = params;
  const resolved = resolveOutcomesForStatement({
    catalog: { ...catalog, plans: [plan] },
    groupName: sampleGroupName,
    specialtyCode: plan.specialtyCode,
    subjectName: cleanSubjectDisplayName(subject.nameRu),
  });

  if (!resolved.module) return null;

  const rupSem = courseAndTermToRupSemester(sampleCourse, sampleTerm);
  const selectedRoCodes = resolved.activeOutcomes.map((o) => o.code);
  const isPe = /(?:физ\.?\s*культ|физическ[а-яё]*\s+культ|дене\s+шынықт)/i.test(subject.nameRu);
  const totalHours = isPe
    ? getOfficialPeSemesterHours({
        baseGrade: plan.baseGrade,
        course: sampleCourse,
        term: sampleTerm,
      })
    : Math.max(1, Math.min(999, subject.hoursTotal || 36));

  const hoursByRoSem: Record<string, Record<number, number>> = {};
  if (selectedRoCodes.length > 0) {
    const perRo = Math.floor(totalHours / selectedRoCodes.length);
    const rem = totalHours - perRo * selectedRoCodes.length;
    selectedRoCodes.forEach((ro, idx) => {
      hoursByRoSem[ro] = { [rupSem]: perRo + (idx === 0 ? rem : 0) };
    });
  }

  const controlKind: SubjectControlKind =
    subject.controlForm === 'EXAM' ? 'EXAM' : 'CREDIT';

  return {
    planId: plan.id,
    moduleId: resolved.module.id,
    semesters: [rupSem],
    selectedRoCodes,
    hoursByRoSem,
    controlBySem: { [rupSem]: controlKind },
    isManualOverride: false,
    rupDefaultHours: totalHours,
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Справочник предметов доступен только суперадминистратору' },
      { status: 403 }
    );
  }

  const [rupCatalog, storedConfigs, subjectsRaw, groupsRaw] = await Promise.all([
    getRupOutcomesCatalog(),
    loadStoredConfigs(),
    prisma.subject.findMany({
      include: {
        streams: {
          include: {
            group: {
              select: {
                id: true,
                name: true,
                course: true,
                language: true,
                admissionYear: true,
                specialty: { select: { code: true } },
              },
            },
            _count: { select: { statements: true, grades: true } },
          },
        },
      },
    }),
    prisma.group.findMany({
      include: { specialty: { select: { code: true } } },
      orderBy: { name: 'asc' },
    }),
  ]);

  const plans = rupCatalog?.plans || [];

  // Map every group to its RUP plan & detect any group missing language
  const groupsByPlanId = new Map<
    string,
    {
      ru: Array<{ id: string; name: string; course: number }>;
      kk: Array<{ id: string; name: string; course: number }>;
      all: Array<{ id: string; name: string; course: number; language: string }>;
    }
  >();
  const groupsWithoutLanguage: Array<{ id: string; name: string }> = [];
  const groupPlanIdMap = new Map<string, string>();

  for (const g of groupsRaw) {
    const lang = (g.language || '').trim().toLowerCase();
    if (lang !== 'ru' && lang !== 'kk') {
      groupsWithoutLanguage.push({ id: g.id, name: g.name });
    }
    const planId = matchGroupToPlanId(plans, {
      name: g.name,
      admissionYear: g.admissionYear,
      specialtyCode: g.specialty?.code || null,
    });
    if (planId) {
      groupPlanIdMap.set(g.id, planId);
      if (!groupsByPlanId.has(planId)) {
        groupsByPlanId.set(planId, { ru: [], kk: [], all: [] });
      }
      const bucket = groupsByPlanId.get(planId)!;
      bucket.all.push({ id: g.id, name: g.name, course: g.course, language: lang || 'ru' });
      if (lang === 'kk') bucket.kk.push({ id: g.id, name: g.name, course: g.course });
      else bucket.ru.push({ id: g.id, name: g.name, course: g.course });
    }
  }

  // Count normalized names to detect possible duplicates
  const dupCounts = new Map<string, number>();
  for (const s of subjectsRaw) {
    const k = normalizeForDuplicateKey(s.nameRu);
    if (k.length >= 4) dupCounts.set(k, (dupCounts.get(k) || 0) + 1);
  }

  const serializedPlans = plans.map((p) => {
    const gMap = groupsByPlanId.get(p.id) || { ru: [], kk: [], all: [] };
    return {
      id: p.id,
      cohort: p.cohort,
      label: p.label,
      shortLabel: `${p.groupPrefixes[0] || p.specialtyCode}, ${p.baseGrade ?? 9} кл, ${p.cohort.slice(0, 4)}`,
      specialtyCode: p.specialtyCode,
      baseGrade: p.baseGrade,
      durationYears: p.durationYears,
      maxSemester: p.durationYears ? Math.min(8, p.durationYears * 2) : p.baseGrade === 11 ? 6 : 8,
      ruGroups: gMap.ru,
      kkGroups: gMap.kk,
      modules: p.modules.map((m) => ({
        id: m.id,
        code: m.code,
        altCode: m.altCode,
        kind: m.kind,
        num: m.num,
        titleRu: cleanRupDisplayText(m.titleRu),
        titleKk: cleanRupDisplayText(m.titleKk),
        outcomes: m.outcomes.map((o) => ({
          code: o.code,
          codeKk: o.codeKk,
          titleRu: cleanRupDisplayText(o.titleRu),
          titleKk: cleanRupDisplayText(o.titleKk),
        })),
      })),
    };
  });

  const sortedSubjects = [...subjectsRaw].sort((a, b) =>
    compareKzRu(cleanSubjectDisplayName(a.nameRu), cleanSubjectDisplayName(b.nameRu))
  );

  const items = sortedSubjects.map((s) => {
    const stored = storedConfigs[s.id];
    const cleanRu = stored?.nameRu || cleanSubjectDisplayName(s.nameRu);
    const cleanKk = stored?.nameKk ?? (s.nameKk ? cleanSubjectDisplayName(s.nameKk) : '');

    // Determine all RUP plans associated with this subject (via its streams + stored overrides)
    const relatedPlanIds = new Set<string>();
    const sampleByPlan = new Map<string, { groupName: string; course: number; term: number }>();

    for (const st of s.streams) {
      const pid = groupPlanIdMap.get(st.group.id);
      if (pid) {
        relatedPlanIds.add(pid);
        if (!sampleByPlan.has(pid)) {
          sampleByPlan.set(pid, {
            groupName: st.group.name,
            course: st.group.course,
            term: st.semester,
          });
        }
      }
    }
    if (stored?.byPlan) {
      for (const pid of Object.keys(stored.byPlan)) {
        relatedPlanIds.add(pid);
      }
    }

    const planEntries: Array<{
      planId: string;
      planLabel: string;
      config: SubjectRupCardConfig;
      rupDefault: SubjectRupCardConfig | null;
      totalHours: number;
      moduleLabel: string;
      roShort: string;
    }> = [];

    for (const pid of relatedPlanIds) {
      const plan = plans.find((p) => p.id === pid);
      if (!plan) continue;
      const sample = sampleByPlan.get(pid) || {
        groupName: `${plan.groupPrefixes[0] || 'МПО'} ${plan.baseGrade ?? 9}-${plan.cohort.slice(2, 4)}-1`,
        course: 2,
        term: 1,
      };
      const rupDefault = rupCatalog
        ? buildAutoPlanConfig({
            subject: s,
            plan,
            sampleGroupName: sample.groupName,
            sampleCourse: sample.course,
            sampleTerm: sample.term,
            catalog: rupCatalog,
          })
        : null;

      const activeCfg: SubjectRupCardConfig | null = stored?.byPlan?.[pid] || rupDefault;
      if (!activeCfg) continue;

      const mod = plan.modules.find((m) => m.id === activeCfg.moduleId);
      const totals = computeSubjectCardTotals(activeCfg);
      const modLabel = mod
        ? mod.kind === 'BASIC'
          ? `ООМ ${mod.num} / ЖММ ${mod.num}`
          : `ПМ ${mod.num} / КМ ${mod.num}`
        : '—';
      const roShort = activeCfg.selectedRoCodes
        .map((c) => c.replace(/^(?:РО|ОН)\s*/i, ''))
        .join(', ');

      planEntries.push({
        planId: pid,
        planLabel: `${plan.groupPrefixes[0] || plan.specialtyCode}, ${plan.baseGrade ?? 9} кл, ${plan.cohort.slice(0, 4)}`,
        config: activeCfg,
        rupDefault,
        totalHours: totals.grandTotal,
        moduleLabel: modLabel,
        roShort,
      });
    }

    const statementsCount = s.streams.reduce((acc, st) => acc + st._count.statements, 0);
    const gradesCount = s.streams.reduce((acc, st) => acc + st._count.grades, 0);
    const groupIds = Array.from(new Set(s.streams.map((st) => st.group.id)));
    const groupNames = Array.from(new Set(s.streams.map((st) => st.group.name)));

    const missingRo =
      planEntries.length === 0 ||
      planEntries.some((pe) => pe.config.selectedRoCodes.length === 0);
    const missingKk = !hasKazakhName(cleanRu, cleanKk);
    const dupKey = normalizeForDuplicateKey(cleanRu);
    const possibleDuplicate = dupKey.length >= 4 && (dupCounts.get(dupKey) || 0) > 1;
    const noStreams = s.streams.length === 0;
    const manualModified = planEntries.some((pe) => pe.config.isManualOverride);

    return {
      id: s.id,
      code: s.code,
      nameRu: cleanRu,
      nameKk: cleanKk,
      hoursTotal: s.hoursTotal,
      controlForm: s.controlForm,
      archived: Boolean(stored?.archived),
      streamsCount: s.streams.length,
      statementsCount,
      gradesCount,
      canArchiveOnly: statementsCount > 0 || gradesCount > 0,
      groupIds,
      groupNames,
      planEntries,
      flags: {
        missingRo,
        missingKk,
        possibleDuplicate,
        noStreams,
        manualModified,
      },
      updatedAt: stored?.updatedAt || '',
    };
  });

  return NextResponse.json({
    totalSubjects: items.filter((i) => !i.archived).length,
    archivedCount: items.filter((i) => i.archived).length,
    groupsWithoutLanguage,
    plans: serializedPlans,
    groups: groupsRaw.map((g) => ({
      id: g.id,
      name: g.name,
      course: g.course,
      language: g.language,
      planId: groupPlanIdMap.get(g.id) || null,
    })),
    subjects: items,
  });
}

const saveCardSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('SAVE_SUBJECT_CARD'),
    subjectId: z.string().min(1),
    nameRu: z.string().trim(),
    nameKk: z.string().trim().default(''),
    planId: z.string().min(1),
    moduleId: z.string().default(''),
    semesters: z.array(z.number().int().min(1).max(8)),
    selectedRoCodes: z.array(z.string()),
    hoursByRoSem: z.record(z.string(), z.record(z.string(), z.number().int().min(0).max(999))),
    controlBySem: z.record(z.string(), z.enum(['CREDIT', 'EXAM', 'NONE'])),
    isManualOverride: z.boolean().default(true),
    rupDefaultHours: z.number().optional(),
    expectedUpdatedAt: z.string().optional(),
    forceOverwrite: z.boolean().optional(),
    confirmRemoveGradedRo: z.boolean().optional(),
  }),
  z.object({
    action: z.literal('RESET_TO_RUP'),
    subjectId: z.string().min(1),
    planId: z.string().min(1),
  }),
  z.object({
    action: z.literal('SET_ARCHIVE'),
    subjectId: z.string().min(1),
    archived: z.boolean(),
  }),
]);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Изменять карточку предмета может только суперадминистратор' },
      { status: 403 }
    );
  }

  try {
    const parsed = saveCardSchema.parse(await req.json());
    const storedConfigs = await loadStoredConfigs();

    if (parsed.action === 'SET_ARCHIVE') {
      const subj = await prisma.subject.findUnique({
        where: { id: parsed.subjectId },
        select: { id: true, nameRu: true, nameKk: true },
      });
      if (!subj) return NextResponse.json({ error: 'Предмет не найден' }, { status: 404 });

      const cur = storedConfigs[subj.id] || {
        subjectId: subj.id,
        nameRu: cleanSubjectDisplayName(subj.nameRu),
        nameKk: subj.nameKk || '',
        byPlan: {},
        updatedAt: new Date().toISOString(),
      };
      storedConfigs[subj.id] = {
        ...cur,
        archived: parsed.archived,
        updatedAt: new Date().toISOString(),
        updatedBy: user.fullName,
      };
      await saveStoredConfigs(storedConfigs);
      await prisma.auditLog.create({
        data: {
          entityType: 'Subject',
          entityId: subj.id,
          action: parsed.archived
            ? `Предмет «${cur.nameRu}» перенесён в архив`
            : `Предмет «${cur.nameRu}» восстановлен из архива`,
          actorId: user.id,
        },
      });
      return NextResponse.json({
        ok: true,
        message: parsed.archived ? 'Предмет перенесён в архив.' : 'Предмет восстановлен.',
      });
    }

    if (parsed.action === 'RESET_TO_RUP') {
      const cur = storedConfigs[parsed.subjectId];
      if (cur?.byPlan?.[parsed.planId]) {
        delete cur.byPlan[parsed.planId];
        cur.updatedAt = new Date().toISOString();
        cur.updatedBy = user.fullName;
        await saveStoredConfigs(storedConfigs);
        await prisma.auditLog.create({
          data: {
            entityType: 'Subject',
            entityId: parsed.subjectId,
            action: `Сброшены ручные правки предмета к значениям РУП (${parsed.planId})`,
            actorId: user.id,
          },
        });
      }
      return NextResponse.json({ ok: true, message: 'Значения возвращены как в РУП.' });
    }

    // SAVE_SUBJECT_CARD
    const numericHoursByRoSem: Record<string, Record<number, number>> = {};
    for (const [ro, semObj] of Object.entries(parsed.hoursByRoSem)) {
      numericHoursByRoSem[ro] = {};
      for (const [semStr, hrs] of Object.entries(semObj)) {
        numericHoursByRoSem[ro][Number(semStr)] = Number(hrs);
      }
    }
    const numericControlBySem: Record<number, SubjectControlKind> = {};
    for (const [semStr, ctrl] of Object.entries(parsed.controlBySem)) {
      numericControlBySem[Number(semStr)] = ctrl;
    }

    const validation = validateSubjectCard({
      nameRu: parsed.nameRu,
      moduleId: parsed.moduleId,
      selectedRoCodes: parsed.selectedRoCodes,
      semesters: parsed.semesters,
      hoursByRoSem: numericHoursByRoSem,
      requireModuleAndRo: parsed.planId !== '__MANUAL__',
    });
    if (!validation.ok) {
      return NextResponse.json({ error: validation.error }, { status: 400 });
    }

    const subj = await prisma.subject.findUnique({
      where: { id: parsed.subjectId },
      include: {
        streams: {
          include: {
            group: {
              select: {
                id: true,
                name: true,
                course: true,
                language: true,
                admissionYear: true,
                specialty: { select: { code: true } },
              },
            },
            statements: {
              include: {
                rows: { select: { ro1: true, ro2: true, ro3: true, ro4: true, ro5: true } },
              },
            },
          },
        },
      },
    });
    if (!subj) return NextResponse.json({ error: 'Предмет не найден' }, { status: 404 });

    const existingRecord = storedConfigs[subj.id];
    if (
      parsed.expectedUpdatedAt &&
      !parsed.forceOverwrite &&
      existingRecord?.updatedAt &&
      existingRecord.updatedAt !== parsed.expectedUpdatedAt
    ) {
      return NextResponse.json(
        {
          conflict: true,
          error: `Карточку предмета одновременно изменил ${existingRecord.updatedBy || 'другой администратор'}. Обновите данные или подтвердите перезапись.`,
        },
        { status: 409 }
      );
    }

    const rupCatalog = await getRupOutcomesCatalog();
    const plans = rupCatalog?.plans || [];
    const targetPlan = plans.find((p) => p.id === parsed.planId) || null;
    const targetMod = targetPlan?.modules.find((m) => m.id === parsed.moduleId) || null;

    // Identify all streams of this subject belonging to groups of targetPlan (or all streams if __MANUAL__)
    const affectedStreams = subj.streams.filter((st) => {
      if (parsed.planId === '__MANUAL__') return true;
      const pid = matchGroupToPlanId(plans, {
        name: st.group.name,
        admissionYear: st.group.admissionYear,
        specialtyCode: st.group.specialty?.code || null,
      });
      return pid === parsed.planId;
    });

    // Check if removing/shrinking RO codes affects statements that already have grades in higher RO columns
    if (!parsed.confirmRemoveGradedRo && parsed.selectedRoCodes.length < 5) {
      const gradedRoConflicts: Array<{ number: string; group: string; status: string }> = [];
      for (const st of affectedStreams) {
        for (const sm of st.statements) {
          if (sm.type !== 'CREDIT') continue;
          const hasHigherGrades = sm.rows.some((r) => {
            const vals = [r.ro1, r.ro2, r.ro3, r.ro4, r.ro5];
            return vals.slice(parsed.selectedRoCodes.length).some((v) => v !== null);
          });
          if (hasHigherGrades) {
            gradedRoConflicts.push({
              number: sm.number,
              group: st.group.name,
              status: sm.status,
            });
          }
        }
      }
      if (gradedRoConflicts.length > 0) {
        return NextResponse.json(
          {
            gradedRoWarning: true,
            error:
              'В некоторых ведомостях уже стоят оценки по удаляемым РО. Оценки не будут удалены — подтвердите сохранение.',
            affectedStatements: gradedRoConflicts,
          },
          { status: 409 }
        );
      }
    }

    const totals = computeSubjectCardTotals({
      semesters: parsed.semesters,
      selectedRoCodes: parsed.selectedRoCodes,
      hoursByRoSem: numericHoursByRoSem,
    });

    // Primary semester hours for Subject.hoursTotal (first selected semester or total if single)
    const firstSem = [...parsed.semesters].sort((a, b) => a - b)[0];
    const primarySemHours = totals.bySem[firstSem] || totals.grandTotal;
    const hasAnyExam = parsed.semesters.some((s) => numericControlBySem[s] === 'EXAM');

    const nowIso = new Date().toISOString();
    const nextPlanCfg: SubjectRupCardConfig = {
      planId: parsed.planId,
      moduleId: parsed.moduleId,
      semesters: [...parsed.semesters].sort((a, b) => a - b),
      selectedRoCodes: parsed.selectedRoCodes,
      hoursByRoSem: numericHoursByRoSem,
      controlBySem: numericControlBySem,
      isManualOverride: parsed.isManualOverride,
      rupDefaultHours: parsed.rupDefaultHours,
      updatedAt: nowIso,
      updatedBy: user.fullName,
    };

    const nextRecord: StoredSubjectCatalogRecord = {
      subjectId: subj.id,
      nameRu: parsed.nameRu.trim(),
      nameKk: parsed.nameKk.trim() || parsed.nameRu.trim(),
      archived: existingRecord?.archived || false,
      byPlan: {
        ...(existingRecord?.byPlan || {}),
        [parsed.planId]: nextPlanCfg,
      },
      updatedAt: nowIso,
      updatedBy: user.fullName,
    };

    const allBindings = await getAllStreamRoBindings();
    const prevNameRu = subj.nameRu;
    const prevHours = subj.hoursTotal;
    let updatedStatementsCount = 0;

    // Atomic transaction: update Subject + stream/statement RO bindings (including APPROVED!) + AuditLog
    await prisma.$transaction(async (tx) => {
      await tx.subject.update({
        where: { id: subj.id },
        data: {
          nameRu: nextRecord.nameRu,
          nameKk: nextRecord.nameKk,
          hoursTotal: primarySemHours,
          controlForm: hasAnyExam ? 'EXAM' : 'DIFF_CREDIT',
        },
      });

      if (targetPlan && targetMod) {
        for (const st of affectedStreams) {
          const binding = {
            planId: targetPlan.id,
            moduleId: targetMod.id,
            selectedOutcomeCodes: parsed.selectedRoCodes.slice(0, 5),
            updatedBy: user.fullName,
            updatedAt: nowIso,
          };
          allBindings[`stream:${st.id}`] = binding;

          for (const sm of st.statements) {
            const prevBinding = allBindings[`stmt:${sm.id}`] || null;
            allBindings[`stmt:${sm.id}`] = binding;
            updatedStatementsCount++;

            // Log previous & new statement header snapshot (even for APPROVED statements!)
            const previewNew = formatSubjectDisplayByLang({
              moduleKind: targetMod.kind,
              moduleNum: targetMod.num,
              roCodes: parsed.selectedRoCodes,
              nameRu: nextRecord.nameRu,
              nameKk: nextRecord.nameKk,
              lang: st.group.language === 'kk' ? 'kk' : 'ru',
            });
            await tx.auditLog.create({
              data: {
                entityType: 'GradeStatement',
                entityId: sm.id,
                action: `Обновлён справочник предмета (${sm.status}): «${prevNameRu}» → «${previewNew}» (${prevHours}ч → ${primarySemHours}ч)`,
                reason: `РУП: ${targetPlan.label}. Оценки, даты, подписи и статус «${sm.status}» сохранены без изменений.`,
                documentRef: sm.number,
                oldValueJson: { nameRu: prevNameRu, hoursTotal: prevHours, binding: prevBinding } as object,
                newValueJson: { nameRu: nextRecord.nameRu, hoursTotal: primarySemHours, binding } as object,
                actorId: user.id,
              },
            });
          }
        }

        await tx.systemSetting.upsert({
          where: { key: STREAM_RO_BINDINGS_SETTING_KEY },
          update: { value: JSON.stringify(allBindings) },
          create: {
            key: STREAM_RO_BINDINGS_SETTING_KEY,
            value: JSON.stringify(allBindings),
            description: 'Привязка модулей РУП и результатов обучения (РО/ОН)',
          },
        });
      }

      storedConfigs[subj.id] = nextRecord;
      await tx.systemSetting.upsert({
        where: { key: SUBJECT_CATALOG_KEY },
        update: { value: JSON.stringify(storedConfigs) },
        create: {
          key: SUBJECT_CATALOG_KEY,
          value: JSON.stringify(storedConfigs),
          description: 'Карточки справочника предметов по РУП',
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: 'Subject',
          entityId: subj.id,
          action: `Карточка предмета «${nextRecord.nameRu}» сохранена (${targetPlan?.label || 'Вручную'}, ${totals.grandTotal} ч)`,
          reason: `Модуль: ${targetMod?.code || '—'}, РО: ${parsed.selectedRoCodes.join(', ')}, семестры: ${parsed.semesters.join(', ')}`,
          oldValueJson: { nameRu: prevNameRu, hoursTotal: prevHours } as object,
          newValueJson: {
            nameRu: nextRecord.nameRu,
            nameKk: nextRecord.nameKk,
            totalHours: totals.grandTotal,
            semesters: parsed.semesters,
          } as object,
          actorId: user.id,
        },
      });
    });

    // Suggest missing streams for newly added semesters (do NOT auto-create per Section 4.7!)
    const missingStreamSuggestions = parsed.semesters
      .map((sem) => rupSemesterToCourseAndTerm(sem))
      .filter(
        ({ term }) => !affectedStreams.some((st) => st.semester === term)
      )
      .map(({ course, term }) => `${course} курс, ${term} семестр`);

    return NextResponse.json({
      ok: true,
      updatedAt: nowIso,
      updatedStatementsCount,
      missingStreamSuggestions: Array.from(new Set(missingStreamSuggestions)),
      message: `Карточка предмета «${nextRecord.nameRu}» сохранена. Обновлено ведомостей (включая утверждённые): ${updatedStatementsCount}.`,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || 'Неверные данные карточки предмета' },
        { status: 400 }
      );
    }
    console.error('[Admin Subjects POST]', err);
    return NextResponse.json({ error: 'Ошибка сохранения карточки предмета' }, { status: 400 });
  }
}
