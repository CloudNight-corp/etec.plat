import { prisma } from './prisma';
import type { RupOutcomesCatalog, RupPlan, StreamRoBinding } from './rup-outcomes';

export const RUP_CATALOG_SETTING_KEY = 'rup_outcomes_catalog_json';
export const STREAM_RO_BINDINGS_SETTING_KEY = 'stream_ro_bindings_json';

export async function getRupOutcomesCatalog(): Promise<RupOutcomesCatalog | null> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: RUP_CATALOG_SETTING_KEY },
  });
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as RupOutcomesCatalog;
    if (!parsed || !Array.isArray(parsed.plans)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function saveRupOutcomesCatalog(
  plans: RupPlan[],
  mode: 'REPLACE' | 'MERGE' = 'MERGE'
): Promise<RupOutcomesCatalog> {
  let finalPlans = plans;

  if (mode === 'MERGE') {
    const existing = await getRupOutcomesCatalog();
    if (existing && existing.plans.length > 0) {
      const map = new Map<string, RupPlan>();
      for (const p of existing.plans) map.set(p.id, p);
      for (const p of plans) map.set(p.id, p);
      finalPlans = Array.from(map.values());
    }
  }

  finalPlans.sort((a, b) => {
    if (a.cohort !== b.cohort) return a.cohort.localeCompare(b.cohort);
    if (a.isDual !== b.isDual) return a.isDual ? 1 : -1;
    return a.label.localeCompare(b.label, 'ru');
  });

  const catalog: RupOutcomesCatalog = {
    version: 1,
    updatedAt: new Date().toISOString(),
    plans: finalPlans,
  };

  await prisma.systemSetting.upsert({
    where: { key: RUP_CATALOG_SETTING_KEY },
    update: {
      value: JSON.stringify(catalog),
      description: 'Каталог модулей (ООМ/КМ) и результатов обучения (ОН/РО) из официальных РУП ЕТЭК (24-25 / 25-26)',
    },
    create: {
      key: RUP_CATALOG_SETTING_KEY,
      value: JSON.stringify(catalog),
      description: 'Каталог модулей (ООМ/КМ) и результатов обучения (ОН/РО) из официальных РУП ЕТЭК (24-25 / 25-26)',
    },
  });

  return catalog;
}

export async function getAllStreamRoBindings(): Promise<Record<string, StreamRoBinding>> {
  const row = await prisma.systemSetting.findUnique({
    where: { key: STREAM_RO_BINDINGS_SETTING_KEY },
  });
  if (!row?.value) return {};
  try {
    const parsed = JSON.parse(row.value) as Record<string, StreamRoBinding>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function getBindingForStatement(
  statementId: string,
  streamId: string
): Promise<StreamRoBinding | null> {
  const all = await getAllStreamRoBindings();
  return all[`stmt:${statementId}`] || all[`stream:${streamId}`] || null;
}

export async function saveStreamRoBinding(params: {
  statementId: string;
  streamId: string;
  binding: StreamRoBinding | null;
}): Promise<void> {
  const all = await getAllStreamRoBindings();
  if (params.binding === null) {
    delete all[`stmt:${params.statementId}`];
    delete all[`stream:${params.streamId}`];
  } else {
    all[`stmt:${params.statementId}`] = params.binding;
    all[`stream:${params.streamId}`] = params.binding;
  }

  await prisma.systemSetting.upsert({
    where: { key: STREAM_RO_BINDINGS_SETTING_KEY },
    update: {
      value: JSON.stringify(all),
      description: 'Привязка модулей РУП и результатов обучения (РО/ОН) к учебным потокам и ведомостям',
    },
    create: {
      key: STREAM_RO_BINDINGS_SETTING_KEY,
      value: JSON.stringify(all),
      description: 'Привязка модулей РУП и результатов обучения (РО/ОН) к учебным потокам и ведомостям',
    },
  });
}
