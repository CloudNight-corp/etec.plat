/**
 * Б-70 «Электронная история» (неизменяемый аудит) и правила валидации Б-69 «Часы сотрудника».
 *
 * Правила:
 * 1. Каждое изменение часов пишется транзакционно вместе с самой операцией.
 * 2. Запись электронной истории нельзя изменить или удалить никому (даже ADMIN) —
 *    API жёстко возвращает 403. При ошибке делается новая запись «Отменить изменение».
 * 3. Причина изменения обязательна всегда.
 * 4. Нельзя уменьшить план часов ниже уже проведённых часов.
 * 5. Предупреждение при превышении 1.5 ставки или расхождении суммы часов по предмету с РУП.
 */

export const STAFF_HOURS_AUDIT_ENTITY = 'STAFF_HOURS_CHANGE';

export type StaffHoursActionType =
  | 'EDIT_HOURS'
  | 'TRANSFER_HOURS'
  | 'ADD_SUBJECT'
  | 'REMOVE_SUBJECT'
  | 'FIX_CONDUCTED_HOURS'
  | 'REVERT_CHANGE';

export interface StaffHoursChangeValidationInput {
  currentPlanHours: number;
  conductedHours: number;
  newPlanHours: number;
  teacherTotalAfterHours: number;
  hoursPerRate?: number;
  rupExpectedHours?: number | null;
  groupSubjectSumAfterHours?: number | null;
  reason: string;
  isSelfChangeByDispatcher?: boolean;
  isAdmin?: boolean;
}

export interface StaffHoursChangeValidationResult {
  allowed: boolean;
  errors: string[];
  warnings: string[];
  requiresAdminApproval: boolean;
}

export function validateStaffHoursChange(
  input: StaffHoursChangeValidationInput
): StaffHoursChangeValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const hoursPerRate = Math.max(1, input.hoursPerRate || 720);

  if (!input.reason || input.reason.trim().length < 3) {
    errors.push('Укажите причину изменения часов (обязательно).');
  }

  if (!Number.isFinite(input.newPlanHours) || input.newPlanHours < 0) {
    errors.push('Количество часов должно быть неотрицательным числом.');
  }

  if (input.newPlanHours < input.conductedHours) {
    errors.push(
      `Нельзя поставить ${input.newPlanHours} ч: преподаватель уже провёл ${input.conductedHours} ч.`
    );
  }

  const maxRateHours = Math.round(hoursPerRate * 1.5);
  if (input.teacherTotalAfterHours > maxRateHours) {
    const rate = Math.round((input.teacherTotalAfterHours / hoursPerRate) * 100) / 100;
    warnings.push(
      `Превышение 1.5 ставки: итоговая нагрузка ${input.teacherTotalAfterHours} ч (${rate} ставки при норме ${hoursPerRate} ч).`
    );
  }

  if (
    typeof input.rupExpectedHours === 'number' &&
    input.rupExpectedHours > 0 &&
    typeof input.groupSubjectSumAfterHours === 'number' &&
    input.groupSubjectSumAfterHours !== input.rupExpectedHours
  ) {
    warnings.push(
      `Сумма часов преподавателей по предмету (${input.groupSubjectSumAfterHours} ч) не сходится с РУП (${input.rupExpectedHours} ч).`
    );
  }

  const requiresAdminApproval = Boolean(input.isSelfChangeByDispatcher && !input.isAdmin);
  if (requiresAdminApproval) {
    warnings.push('Диспетчер меняет собственные часы — требуется подтверждение администратора.');
  }

  return {
    allowed: errors.length === 0,
    errors,
    warnings,
    requiresAdminApproval,
  };
}

/** Расчёт передачи часов другому преподавателю: проведённые остаются у прежнего, передаются только оставшиеся */
export function computeHoursTransferSplit(params: {
  sourcePlanHours: number;
  sourceConductedHours: number;
  transferHours: number;
}): {
  ok: boolean;
  error?: string;
  sourceNewPlanHours: number;
  transferredHours: number;
} {
  const remaining = Math.max(0, params.sourcePlanHours - params.sourceConductedHours);
  if (params.transferHours <= 0) {
    return {
      ok: false,
      error: 'Укажите положительное количество часов для передачи.',
      sourceNewPlanHours: params.sourcePlanHours,
      transferredHours: 0,
    };
  }
  if (params.transferHours > remaining) {
    return {
      ok: false,
      error: `Можно передать максимум ${remaining} ч (проведённые ${params.sourceConductedHours} ч остаются у прежнего преподавателя).`,
      sourceNewPlanHours: params.sourcePlanHours,
      transferredHours: 0,
    };
  }
  return {
    ok: true,
    sourceNewPlanHours: params.sourcePlanHours - params.transferHours,
    transferredHours: params.transferHours,
  };
}
