/**
 * Б-58: Блок «Право подписи» (Настройки колледжа → Право подписи).
 *
 * Определяет, кто имеет право подписывать/утверждать документы на сервере:
 * - Справка с места учёбы / для военкомата / для соцзащиты: офис-регистратор или администратор
 * - Заявление на смену ФИО: администратор
 * - Дубликат студенческого билета: офис-регистратор
 *
 * Проверяется строго на сервере: нет права или истёк срок — кнопки нет, API возвращает 403.
 * Если у администратора не заполнен номер приказа — возвращается напоминание `orderNumberMissing: true`.
 */

import type { UserRole } from '@prisma/client';
import { getDisplayPosition } from '@/lib/person-identity';

export const SIGNING_RIGHTS_SETTING_KEY = 'signing_rights_json';

export type SignableDocCategory =
  | 'CERTIFICATE_STUDY'
  | 'CERTIFICATE_MILITARY'
  | 'CERTIFICATE_SOCIAL'
  | 'PROFILE_FIO'
  | 'DUPLICATE_CARD';

export const SIGNABLE_DOC_LABELS: Record<SignableDocCategory, string> = {
  CERTIFICATE_STUDY: 'Справка с места учёбы',
  CERTIFICATE_MILITARY: 'Справка для военкомата',
  CERTIFICATE_SOCIAL: 'Справка для соцзащиты',
  PROFILE_FIO: 'Заявление на смену ФИО',
  DUPLICATE_CARD: 'Дубликат студенческого билета',
};

export interface SigningRightRecord {
  id: string;
  userId: string;
  fullName: string;
  positionRu: string;
  positionKk?: string;
  role: UserRole;
  documentTypes: SignableDocCategory[];
  orderNumber: string;
  orderDate: string;
  validUntil: string | null;
  isActive: boolean;
}

export interface SigningPermissionResult {
  allowed: boolean;
  reason?: string;
  orderNumberMissing?: boolean;
  positionRu?: string;
  orderNumber?: string;
  orderDate?: string;
}

/** Определяет категорию документа для проверки права подписи по полям заявки ЦОО */
export function classifyServiceRequestCategory(req: {
  category?: string | null;
  serviceName?: string | null;
}): SignableDocCategory {
  const cat = String(req.category || '').toUpperCase();
  const name = String(req.serviceName || '').toLowerCase();

  if (cat === 'PROFILE_FIO' || name.includes('смену фио') || name.includes('смена фио')) {
    return 'PROFILE_FIO';
  }
  if (name.includes('дубликат') || name.includes('студенческого билета') || name.includes('зачётной книжки')) {
    return 'DUPLICATE_CARD';
  }
  if (name.includes('военкомат')) {
    return 'CERTIFICATE_MILITARY';
  }
  if (name.includes('соцзащит') || name.includes('социальной защиты')) {
    return 'CERTIFICATE_SOCIAL';
  }
  return 'CERTIFICATE_STUDY';
}

export function parseSigningRights(rawValue: string | null | undefined): SigningRightRecord[] {
  if (!rawValue) return [];
  try {
    const parsed = JSON.parse(rawValue);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item === 'object' && typeof item.userId === 'string')
      .map((item) => ({
        id: String(item.id || `sr_${item.userId}`),
        userId: String(item.userId),
        fullName: String(item.fullName || ''),
        positionRu: String(item.positionRu || ''),
        positionKk: typeof item.positionKk === 'string' ? item.positionKk : undefined,
        role: (item.role || 'REGISTRAR') as UserRole,
        documentTypes: Array.isArray(item.documentTypes)
          ? (item.documentTypes.filter((d: unknown) => typeof d === 'string') as SignableDocCategory[])
          : [],
        orderNumber: String(item.orderNumber || '').trim(),
        orderDate: String(item.orderDate || '').trim(),
        validUntil: typeof item.validUntil === 'string' && item.validUntil.trim() ? item.validUntil.trim() : null,
        isActive: item.isActive !== false,
      }));
  } catch {
    return [];
  }
}

function defaultAllowedByRole(role: UserRole, docCategory: SignableDocCategory): boolean {
  if (docCategory === 'PROFILE_FIO') {
    return role === 'ADMIN';
  }
  if (docCategory === 'DUPLICATE_CARD') {
    return role === 'REGISTRAR';
  }
  // CERTIFICATE_STUDY, CERTIFICATE_MILITARY, CERTIFICATE_SOCIAL
  return role === 'REGISTRAR' || role === 'ADMIN';
}

/**
 * Серверная проверка права подписи для конкретного пользователя и вида документа.
 */
export function checkSigningPermission(params: {
  user: {
    id: string;
    role: UserRole;
    widgetConfigJson?: unknown;
  };
  docCategory: SignableDocCategory;
  rights: SigningRightRecord[];
  now?: Date;
}): SigningPermissionResult {
  const { user, docCategory, rights } = params;
  const todayIso = (params.now || new Date()).toISOString().slice(0, 10);
  const profilePosition =
    getDisplayPosition(user.widgetConfigJson, 'ru', true) ||
    (user.role === 'REGISTRAR' ? 'Офис-регистратор' : user.role === 'ADMIN' ? 'Администратор' : '');

  const userRecords = rights.filter((r) => r.userId === user.id);

  if (userRecords.length > 0) {
    // User has explicit entry in «Право подписи»
    const activeMatching = userRecords.find((r) => {
      if (!r.isActive) return false;
      if (!r.documentTypes.includes(docCategory)) return false;
      if (r.validUntil && r.validUntil < todayIso) return false;
      return true;
    });

    if (!activeMatching) {
      const expired = userRecords.find(
        (r) => r.isActive && r.documentTypes.includes(docCategory) && r.validUntil && r.validUntil < todayIso
      );
      if (expired) {
        return {
          allowed: false,
          reason: `Срок действия права подписи истёк (${expired.validUntil}). Обновите запись в «Настройках колледжа → Право подписи».`,
        };
      }
      return {
        allowed: false,
        reason: `У вас нет права подписи для документа «${SIGNABLE_DOC_LABELS[docCategory]}».`,
      };
    }

    return {
      allowed: true,
      positionRu: activeMatching.positionRu || profilePosition,
      orderNumber: activeMatching.orderNumber,
      orderDate: activeMatching.orderDate,
      orderNumberMissing: user.role === 'ADMIN' && !activeMatching.orderNumber,
    };
  }

  // Fallback to default role matrix when no explicit record overrides this user
  if (!defaultAllowedByRole(user.role, docCategory)) {
    return {
      allowed: false,
      reason: `У вашей роли нет права подписи для документа «${SIGNABLE_DOC_LABELS[docCategory]}».`,
    };
  }

  return {
    allowed: true,
    positionRu: profilePosition,
    orderNumber: '',
    orderDate: '',
    orderNumberMissing: user.role === 'ADMIN',
  };
}

/** Проверяет, совпадает ли ФИО в сертификате ЭЦП НУЦ РК с ФИО в профиле сотрудника */
export function doesCertFioMatchProfile(certFio: string | null | undefined, profileFio: string): boolean {
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[^a-zа-яқғұүөәіһң\s]/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const a = normalize(certFio || '');
  const b = normalize(profileFio || '');
  if (!a || !b) return false;
  if (a === b) return true;

  // Match surname + first name even if patronymic order or Latin/Kazakh letters vary slightly
  const aParts = a.split(' ');
  const bParts = b.split(' ');
  if (aParts.length >= 2 && bParts.length >= 2) {
    return aParts[0] === bParts[0] && aParts[1] === bParts[1];
  }
  return false;
}
