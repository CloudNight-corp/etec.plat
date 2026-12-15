export type SpecialCategoryCode =
  | 'ORPHAN'
  | 'DISABILITY'
  | 'LARGE_FAMILY'
  | 'ASP'
  | 'SURVIVOR_LOSS'
  | 'SPECIAL_CHILD_FAMILY'
  | 'HOT_MEALS'
  | 'NON_RESIDENT'
  | 'DISTANCE_LEARNING'
  | 'FREE_ATTENDANCE'
  | 'ATTENDANCE_RISK'
  | 'MISSING_DOCS'
  | 'DISCOUNT'
  | 'GRANT_TRANSFER'
  | 'GROUP_TRANSFER'
  | 'REINSTATED'
  | 'NO_SCHOLARSHIP'
  | 'ELEVATED_15'
  | 'ELEVATED_30'
  | 'ELEVATED_75'
  | 'PAYMENT_NOTICE'
  | 'PAYMENT_UNPAID'
  | 'PAYMENT_NO_ANSWER'
  | 'PAYMENT_CONFIRMED';

export type ContingentPaymentStatus =
  | 'GRANT'
  | 'STANDARD'
  | 'PAID'
  | 'UNPAID'
  | 'NOTICE_SENT'
  | 'NO_ANSWER';

export interface ContingentMeta {
  specialCategories: SpecialCategoryCode[];
  discountPercent?: number;
  stipendTier?: string;
  paymentStatus?: ContingentPaymentStatus;
  paymentNote?: string;
  curatorName?: string;
  previousGroup?: string;
  expulsionReason?: string;
  notes?: string[];
  source?: string;
}

export const SPECIAL_CATEGORY_LABELS: Record<
  SpecialCategoryCode,
  { label: string; short: string; tone: 'red' | 'amber' | 'emerald' | 'blue' | 'purple' | 'slate' }
> = {
  ORPHAN: { label: 'Сирота / ОБПР', short: 'Сирота', tone: 'purple' },
  DISABILITY: { label: 'Инвалидность', short: 'Инвалид', tone: 'purple' },
  LARGE_FAMILY: { label: 'Многодетная семья', short: 'Многодетная', tone: 'blue' },
  ASP: { label: 'Получатель АСП', short: 'АСП', tone: 'blue' },
  SURVIVOR_LOSS: { label: 'Потеря кормильца', short: 'Потеря корм.', tone: 'purple' },
  SPECIAL_CHILD_FAMILY: { label: 'Особый ребёнок в семье / квота', short: 'Квота семьи', tone: 'purple' },
  HOT_MEALS: { label: 'Горячее питание', short: 'Питание', tone: 'emerald' },
  NON_RESIDENT: { label: 'Иногородний', short: 'Иногородний', tone: 'slate' },
  DISTANCE_LEARNING: { label: 'Дистанционное обучение (ДО)', short: 'ДО', tone: 'blue' },
  FREE_ATTENDANCE: { label: 'Свободное посещение', short: 'Своб. посещ.', tone: 'amber' },
  ATTENDANCE_RISK: { label: 'Контроль посещаемости', short: 'Пропуски', tone: 'red' },
  MISSING_DOCS: { label: 'Нет документов / личного дела', short: 'Нет док.', tone: 'amber' },
  DISCOUNT: { label: 'Скидка на обучение', short: 'Скидка', tone: 'emerald' },
  GRANT_TRANSFER: { label: 'Перевод на грант', short: 'Перевод на грант', tone: 'emerald' },
  GROUP_TRANSFER: { label: 'Перевод группы / спец.', short: 'Перевод', tone: 'blue' },
  REINSTATED: { label: 'Восстановлен', short: 'Восстановлен', tone: 'blue' },
  NO_SCHOLARSHIP: { label: 'Без стипендии', short: 'Без стип.', tone: 'amber' },
  ELEVATED_15: { label: 'Повышенная стипендия +15%', short: '+15% стип.', tone: 'emerald' },
  ELEVATED_30: { label: 'Повышенная стипендия +30%', short: '+30% стип.', tone: 'emerald' },
  ELEVATED_75: { label: 'Повышенная стипендия +75%', short: '+75% стип.', tone: 'emerald' },
  PAYMENT_NOTICE: { label: 'Уведомление об оплате', short: 'Уведомление', tone: 'red' },
  PAYMENT_UNPAID: { label: 'Нет оплаты', short: 'Нет оплаты', tone: 'red' },
  PAYMENT_NO_ANSWER: { label: 'Не отвечает по оплате', short: 'Не отвечает', tone: 'red' },
  PAYMENT_CONFIRMED: { label: 'Оплата подтверждена', short: 'Оплачено', tone: 'emerald' },
};

export function extractContingentMeta(widgetConfigJson: unknown): ContingentMeta | null {
  if (!widgetConfigJson || typeof widgetConfigJson !== 'object' || Array.isArray(widgetConfigJson)) {
    return null;
  }
  const obj = widgetConfigJson as Record<string, unknown>;
  const raw = obj.contingentMeta;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const m = raw as Record<string, unknown>;
  return {
    specialCategories: Array.isArray(m.specialCategories)
      ? (m.specialCategories.filter((x): x is SpecialCategoryCode => typeof x === 'string') as SpecialCategoryCode[])
      : [],
    discountPercent: typeof m.discountPercent === 'number' ? m.discountPercent : undefined,
    stipendTier: typeof m.stipendTier === 'string' ? m.stipendTier : undefined,
    paymentStatus: typeof m.paymentStatus === 'string' ? (m.paymentStatus as ContingentPaymentStatus) : undefined,
    paymentNote: typeof m.paymentNote === 'string' ? m.paymentNote : undefined,
    curatorName: typeof m.curatorName === 'string' ? m.curatorName : undefined,
    previousGroup: typeof m.previousGroup === 'string' ? m.previousGroup : undefined,
    expulsionReason: typeof m.expulsionReason === 'string' ? m.expulsionReason : undefined,
    notes: Array.isArray(m.notes) ? m.notes.filter((x): x is string => typeof x === 'string') : [],
    source: typeof m.source === 'string' ? m.source : undefined,
  };
}

export function mergeWidgetConfigWithMeta(
  existing: unknown,
  meta: ContingentMeta
): Record<string, unknown> {
  const base =
    existing && typeof existing === 'object' && !Array.isArray(existing)
      ? { ...(existing as Record<string, unknown>) }
      : {};
  return {
    ...base,
    contingentMeta: meta,
  };
}
