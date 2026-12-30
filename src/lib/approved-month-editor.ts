/**
 * Б-65: Блок «Исправить утверждённый месяц» (только для администратора).
 *
 * Позволяет точечно добавить, убрать или сменить вид стипендии одного студента
 * в уже утверждённом месяце (например, сентябрь–декабрь 2026).
 * - Обязательна причина.
 * - Предыдущая версия сохраняется в истории (кто, когда, было/стало, причина).
 * - Пересчитывается сумма ТОЛЬКО у этого студента и общий итог месяца.
 */

import type { MonthlyStipendRecipient } from '@/lib/stipend-semester-excel';
import type { StipendTariffVersion } from '@/lib/stipend-tariffs';

export interface ApprovedMonthEditHistoryEntry {
  id: string;
  editedAt: string;
  actorId: string;
  actorName: string;
  action: 'ADD' | 'REMOVE' | 'CHANGE_KIND';
  studentId: string;
  fullName: string;
  groupName: string;
  reason: string;
  before: { kind: string; amount: number } | null;
  after: { kind: string; amount: number } | null;
  previousMonthTotalKzt: number;
  newMonthTotalKzt: number;
}

export interface ApprovedMonthRecordEditable {
  monthKey: string;
  docDate: string;
  status: 'APPROVED' | 'DRAFT';
  sourceLabel?: string;
  approvedAt?: string;
  approvedByName?: string;
  rates: StipendTariffVersion;
  recipients: MonthlyStipendRecipient[];
  editHistory?: ApprovedMonthEditHistoryEntry[];
}

export interface ApprovedMonthStudentEditInput {
  action: 'ADD' | 'REMOVE' | 'CHANGE_KIND';
  studentId: string;
  iin?: string;
  fullName?: string;
  groupName?: string;
  course?: number;
  tariff?: '4S' | '3W';
  newKind?: MonthlyStipendRecipient['kind'];
  reason: string;
}

function computeAmountAndMarkupForKind(
  kind: MonthlyStipendRecipient['kind'],
  tariff: '4S' | '3W',
  rates: StipendTariffVersion
): { amount: number; markupPct: number } {
  const base = tariff === '3W' ? rates.base3W : rates.base4S;
  if (kind === 'Повышенная') {
    return { amount: Math.round(base * (1 + rates.markupEnhancedPct / 100)), markupPct: rates.markupEnhancedPct };
  }
  if (kind === 'Сирота') {
    return { amount: Math.round(base * (1 + rates.markupOrphanPct / 100)), markupPct: rates.markupOrphanPct };
  }
  if (kind === 'Инвалид') {
    return { amount: Math.round(base * (1 + rates.markupDisabilityPct / 100)), markupPct: rates.markupDisabilityPct };
  }
  return { amount: Math.round(base), markupPct: rates.markupStandardPct };
}

export function applyApprovedMonthStudentEdit(params: {
  monthRecord: ApprovedMonthRecordEditable;
  edit: ApprovedMonthStudentEditInput;
  actorId: string;
  actorName: string;
  now?: Date;
}): {
  updatedRecord: ApprovedMonthRecordEditable;
  historyEntry: ApprovedMonthEditHistoryEntry;
} {
  const { monthRecord, edit, actorId, actorName } = params;
  const reason = String(edit.reason || '').trim();
  if (reason.length < 3) {
    throw new Error('Укажите причину правки утверждённого месяца (не менее 3 символов).');
  }

  const prevTotal = monthRecord.recipients.reduce((s, r) => s + r.amount, 0);
  const nextRecipients = monthRecord.recipients.map((r) => ({ ...r }));

  const findIndex = () =>
    nextRecipients.findIndex(
      (r) =>
        (edit.studentId && r.studentId === edit.studentId) ||
        (edit.iin && r.iin === edit.iin)
    );

  let before: { kind: string; amount: number } | null = null;
  let after: { kind: string; amount: number } | null = null;
  let targetFullName = edit.fullName || '';
  let targetGroupName = edit.groupName || '';
  let targetStudentId = edit.studentId;

  if (edit.action === 'REMOVE') {
    const idx = findIndex();
    if (idx < 0) {
      throw new Error('Студент не найден в этом месяце.');
    }
    const existing = nextRecipients[idx];
    before = { kind: existing.kind, amount: existing.amount };
    targetFullName = existing.fullName;
    targetGroupName = existing.groupName;
    targetStudentId = existing.studentId;
    nextRecipients.splice(idx, 1);
  } else if (edit.action === 'CHANGE_KIND') {
    const idx = findIndex();
    if (idx < 0) {
      throw new Error('Студент не найден в этом месяце.');
    }
    if (!edit.newKind) {
      throw new Error('Укажите новый вид стипендии.');
    }
    const existing = nextRecipients[idx];
    before = { kind: existing.kind, amount: existing.amount };
    const effectiveTariff: '4S' | '3W' = edit.tariff || '4S';
    const { amount: newAmount, markupPct } = computeAmountAndMarkupForKind(
      edit.newKind,
      effectiveTariff,
      monthRecord.rates
    );
    existing.kind = edit.newKind;
    existing.markupPct = markupPct;
    existing.amount = newAmount;
    after = { kind: existing.kind, amount: existing.amount };
    targetFullName = existing.fullName;
    targetGroupName = existing.groupName;
    targetStudentId = existing.studentId;
  } else if (edit.action === 'ADD') {
    if (findIndex() >= 0) {
      throw new Error('Этот студент уже есть в списке этого месяца. Используйте «Сменить вид».');
    }
    if (!edit.fullName || !edit.groupName || !edit.newKind) {
      throw new Error('Для добавления укажите ФИО, группу и вид стипендии.');
    }
    const tariff: '4S' | '3W' = edit.tariff === '3W' ? '3W' : '4S';
    const { amount, markupPct } = computeAmountAndMarkupForKind(edit.newKind, tariff, monthRecord.rates);
    const added: MonthlyStipendRecipient = {
      studentId: edit.studentId,
      iin: edit.iin || '',
      fullName: edit.fullName,
      groupName: edit.groupName,
      course: edit.course || 1,
      kind: edit.newKind,
      markupPct,
      amount,
    };
    nextRecipients.push(added);
    after = { kind: added.kind, amount: added.amount };
  }

  const newTotal = nextRecipients.reduce((s, r) => s + r.amount, 0);
  const historyEntry: ApprovedMonthEditHistoryEntry = {
    id: `mhe_${Date.now().toString(36)}`,
    editedAt: (params.now || new Date()).toISOString(),
    actorId,
    actorName,
    action: edit.action,
    studentId: targetStudentId,
    fullName: targetFullName,
    groupName: targetGroupName,
    reason,
    before,
    after,
    previousMonthTotalKzt: prevTotal,
    newMonthTotalKzt: newTotal,
  };

  const updatedRecord: ApprovedMonthRecordEditable = {
    ...monthRecord,
    recipients: nextRecipients,
    editHistory: [...(monthRecord.editHistory || []), historyEntry],
  };

  return { updatedRecord, historyEntry };
}
