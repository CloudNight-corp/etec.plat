/**
 * Б-57: Идентичность сотрудника, должность (РУС/ҚАЗ), ФИО (ҚАЗ) и связь учётных записей одного человека.
 *
 * Хранится в User.widgetConfigJson.personIdentity без разрушающих миграций схемы.
 * Используется для:
 * - отображения должности в шапке (например, «Заместитель директора по IT») при сохранении роли в профиле;
 * - связи двух учётных записей одного человека (`admin` и `ramazanov.e`) без объединения и удаления;
 * - исключения дублей в списке сотрудников и удвоения часов/ставок;
 * - подписи роли в истории изменений («Рамазанов Е. Е. (администратор)» / «(преподаватель)»);
 * - серверного запрета утверждения собственной ведомости даже со второй связанной учётной записи.
 */

import type { UserRole } from '@prisma/client';

export interface PersonIdentityMeta {
  /** Общий идентификатор человека для связанных учётных записей (например, "person:ramazanov-esimkhan") */
  personGroupId?: string | null;
  /** Если false — это дополнительная (административная) учётная запись того же человека; не дублировать в списке сотрудников/тарификации */
  isPrimaryStaffRecord?: boolean;
  /** ФИО на казахском */
  fullNameKk?: string | null;
  /** Должность на русском (например, «заместитель директора по IT») */
  positionRu?: string | null;
  /** Должность на казахском (например, «директордың IT жөніндегі орынбасары») */
  positionKk?: string | null;
  /** Метка роли в истории изменений для связанных аккаунтов («администратор», «преподаватель») */
  accountRoleTag?: string | null;
}

export function extractPersonIdentity(widgetConfigJson: unknown): PersonIdentityMeta {
  if (!widgetConfigJson || typeof widgetConfigJson !== 'object' || Array.isArray(widgetConfigJson)) {
    return {};
  }
  const rec = widgetConfigJson as Record<string, unknown>;
  const pi = rec.personIdentity;
  if (!pi || typeof pi !== 'object' || Array.isArray(pi)) {
    return {};
  }
  const obj = pi as Record<string, unknown>;
  return {
    personGroupId: typeof obj.personGroupId === 'string' && obj.personGroupId.trim() ? obj.personGroupId.trim() : null,
    isPrimaryStaffRecord: obj.isPrimaryStaffRecord !== false,
    fullNameKk: typeof obj.fullNameKk === 'string' && obj.fullNameKk.trim() ? obj.fullNameKk.trim() : null,
    positionRu: typeof obj.positionRu === 'string' && obj.positionRu.trim() ? obj.positionRu.trim() : null,
    positionKk: typeof obj.positionKk === 'string' && obj.positionKk.trim() ? obj.positionKk.trim() : null,
    accountRoleTag: typeof obj.accountRoleTag === 'string' && obj.accountRoleTag.trim() ? obj.accountRoleTag.trim() : null,
  };
}

/** Проверяет, принадлежат ли две учётные записи одному и тому же человеку */
export function areSamePerson(
  userA: { id: string; widgetConfigJson?: unknown } | null | undefined,
  userB: { id: string; widgetConfigJson?: unknown } | null | undefined
): boolean {
  if (!userA || !userB) return false;
  if (userA.id === userB.id) return true;
  const idA = extractPersonIdentity(userA.widgetConfigJson).personGroupId;
  const idB = extractPersonIdentity(userB.widgetConfigJson).personGroupId;
  return Boolean(idA && idB && idA === idB);
}

/** True если это дополнительная (связанная) учётная запись, которую нужно скрывать в списке штата/нагрузки, чтобы не удваивать человека */
export function isSecondaryLinkedAccount(widgetConfigJson: unknown): boolean {
  const pi = extractPersonIdentity(widgetConfigJson);
  return Boolean(pi.personGroupId && pi.isPrimaryStaffRecord === false);
}

/** Короткое ФИО: «Рамазанов Есімхан Ермекұлы» → «Рамазанов Е. Е.» */
export function formatShortFio(fullName: string): string {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || '';
  const [last, first, patronymic] = parts;
  const f = first ? `${first[0].toUpperCase()}.` : '';
  const p = patronymic ? ` ${patronymic[0].toUpperCase()}.` : '';
  return `${last} ${f}${p}`.trim();
}

const ROLE_AUDIT_TAG_RU: Record<UserRole, string> = {
  ADMIN: 'администратор',
  DIRECTOR: 'директор',
  REGISTRAR: 'офис-регистратор',
  DEPT_HEAD: 'зав. отделением',
  ACCOUNTANT: 'бухгалтер',
  DISPATCHER: 'диспетчер',
  TEACHER: 'преподаватель',
  CURATOR: 'куратор',
  STUDENT: 'студент',
  PARENT: 'родитель',
};

/**
 * Форматирует имя исполнителя для истории изменений.
 * Если у человека две связанные учётные записи (например, admin и ramazanov.e),
 * добавляет роль в скобках: «Рамазанов Е. Е. (администратор)» или «Рамазанов Е. Е. (преподаватель)».
 */
export function formatAuditActorLabel(user: {
  fullName: string;
  role: UserRole;
  widgetConfigJson?: unknown;
}): string {
  const short = formatShortFio(user.fullName);
  const pi = extractPersonIdentity(user.widgetConfigJson);
  if (pi.personGroupId || pi.accountRoleTag) {
    const tag = pi.accountRoleTag || ROLE_AUDIT_TAG_RU[user.role] || user.role.toLowerCase();
    return `${short} (${tag})`;
  }
  return user.fullName;
}

/** Возвращает отображаемую должность для шапки/справок с учётом языка (с заглавной буквы для шапки) */
export function getDisplayPosition(
  widgetConfigJson: unknown,
  locale: 'ru' | 'kk' | 'en' = 'ru',
  capitalizeFirst = false
): string | null {
  const pi = extractPersonIdentity(widgetConfigJson);
  const raw = locale === 'kk' ? pi.positionKk || pi.positionRu : pi.positionRu || pi.positionKk;
  if (!raw) return null;
  if (!capitalizeFirst) return raw;
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

/** Маскирует ИИН для списков заявок: видны только последние 4 цифры */
export function maskIinLast4(iin: string | null | undefined): string {
  const digits = String(iin || '').replace(/\D/g, '');
  if (digits.length < 4) return '—';
  return `••••••••${digits.slice(-4)}`;
}
