/**
 * Block Б-48: «Политика паролей, логинов и защита входа»
 * - Strong password validation (Stage 3.2 #3)
 * - Kazakh + Russian Cyrillic -> Latin login transliteration (Part A, A1 #1–3)
 * - Brute-force rate limiter: 5 failed attempts -> 15 min block per login AND per IP (Stage 3.1 #7)
 */

const WEAK_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  'qwerty123',
  'qwerty1234',
  'password1',
  'password123',
  'admin123',
  'admin1234',
  'etec2026!',
  'etec2026',
  '11111111',
  '00000000',
  'a1234567',
]);

export interface PasswordChecks {
  minLength: boolean;
  hasLetterAndDigit: boolean;
  noForbiddenWords: boolean;
  notCommonWeak: boolean;
  valid: boolean;
  error: string | null;
}

export function validateNewPassword(
  password: string,
  context: { iin?: string | null; fullName?: string | null; login?: string | null } = {}
): PasswordChecks {
  const pwd = String(password || '');
  const lower = pwd.toLowerCase();

  const minLength = pwd.length >= 8;
  const hasLetter = /[a-zA-Zа-яА-ЯәіңғүұқөһӘІҢҒҮҰҚӨҺ]/.test(pwd);
  const hasDigit = /\d/.test(pwd);
  const hasLetterAndDigit = hasLetter && hasDigit;

  const surname = String(context.fullName || '')
    .replace(/\([^)]*\)/g, ' ')
    .trim()
    .split(/\s+/)[0]
    ?.toLowerCase();
  const login = String(context.login || '').trim().toLowerCase();
  const iin = String(context.iin || '').replace(/\D/g, '');

  const containsEtec = lower.includes('etec');
  const containsIin = iin.length >= 6 && pwd.includes(iin);
  const containsSurname = Boolean(surname && surname.length >= 3 && lower.includes(surname));
  const containsLogin = Boolean(login && login.length >= 3 && lower.includes(login));
  const noForbiddenWords = !containsEtec && !containsIin && !containsSurname && !containsLogin;

  const notCommonWeak = !WEAK_PASSWORDS.has(lower);

  let error: string | null = null;
  if (!minLength) error = 'Пароль должен содержать не менее 8 символов.';
  else if (!hasLetterAndDigit) error = 'Пароль должен содержать и буквы, и цифры.';
  else if (!noForbiddenWords) error = 'Пароль не должен содержать ИИН, фамилию, логин или слово Etec.';
  else if (!notCommonWeak) error = 'Слишком простой пароль — придумайте более надёжный.';

  return {
    minLength,
    hasLetterAndDigit,
    noForbiddenWords,
    notCommonWeak,
    valid: minLength && hasLetterAndDigit && noForbiddenWords && notCommonWeak,
    error,
  };
}

// Single canonical Kazakh + Russian -> Latin transliteration table (Part A, A1 #3)
const KZ_RU_LATIN: Record<string, string> = {
  а: 'a', ә: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ё: 'e',
  ж: 'zh', з: 'z', и: 'i', і: 'i', й: 'y', к: 'k', қ: 'k', л: 'l', м: 'm',
  н: 'n', ң: 'n', о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
  ұ: 'u', ү: 'u', ф: 'f', х: 'kh', һ: 'h', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

export function translitKzRuToLatin(text: string): string {
  return String(text || '')
    .toLowerCase()
    .split('')
    .map((ch) => (KZ_RU_LATIN[ch] !== undefined ? KZ_RU_LATIN[ch] : /[a-z0-9]/.test(ch) ? ch : ''))
    .join('');
}

export function makeStudentBaseLogin(fullName: string): string {
  const clean = String(fullName || '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const parts = clean.split(' ').filter(Boolean);
  const last = translitKzRuToLatin(parts[0] || 'student') || 'student';
  const firstInitial = translitKzRuToLatin((parts[1] || 'x')[0] || 'x')[0] || 'x';
  return `${last}.${firstInitial}`;
}

// In-memory brute-force rate limiter: 5 failed attempts -> 15 min block (per login AND per IP)
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;

interface AttemptRecord {
  count: number;
  lockedUntil: number | null;
  lastAttempt: number;
}

const attemptStore = new Map<string, AttemptRecord>();

export function checkLoginRateLimit(keys: string[]): { blocked: boolean; retryAfterSec: number } {
  const now = Date.now();
  let maxWait = 0;
  for (const key of keys) {
    const rec = attemptStore.get(key);
    if (!rec) continue;
    if (rec.lockedUntil && rec.lockedUntil > now) {
      maxWait = Math.max(maxWait, Math.ceil((rec.lockedUntil - now) / 1000));
    } else if (rec.lockedUntil && rec.lockedUntil <= now) {
      attemptStore.delete(key);
    }
  }
  return { blocked: maxWait > 0, retryAfterSec: maxWait };
}

export function recordFailedLogin(keys: string[]): { locked: boolean } {
  const now = Date.now();
  let locked = false;
  for (const key of keys) {
    const prev = attemptStore.get(key);
    const count = prev && now - prev.lastAttempt < LOCKOUT_MS ? prev.count + 1 : 1;
    const lockedUntil = count >= MAX_FAILED_ATTEMPTS ? now + LOCKOUT_MS : null;
    if (lockedUntil) locked = true;
    attemptStore.set(key, { count, lockedUntil, lastAttempt: now });
  }
  return { locked };
}

export function clearLoginRateLimit(keys: string[]): void {
  for (const key of keys) attemptStore.delete(key);
}
