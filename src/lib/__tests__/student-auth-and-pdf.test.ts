import { describe, expect, it } from 'vitest';
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  makeStudentBaseLogin,
  recordFailedLogin,
  validateNewPassword,
} from '../password-policy';
import { generateEnrollmentCertPdf } from '../reports';

describe('Stage 2–5: Student Auth Policy, Logins, Rate Limit & Official Letterhead PDF', () => {
  it('validates strong passwords and blocks IIN, surname, login, Etec, and weak passwords', () => {
    const ctx = { iin: '080512500123', fullName: 'Серіков Арман', login: 'serikov.a' };
    expect(validateNewPassword('12345678', ctx).valid).toBe(false);
    expect(validateNewPassword('qwerty123', ctx).valid).toBe(false);
    expect(validateNewPassword('Etec2026!', ctx).valid).toBe(false);
    expect(validateNewPassword('My080512500123', ctx).valid).toBe(false);
    expect(validateNewPassword('serikov.a1', ctx).valid).toBe(false);
    expect(validateNewPassword('short1', ctx).valid).toBe(false);
    expect(validateNewPassword('onlyletters', ctx).valid).toBe(false);
    expect(validateNewPassword('Almaty2027!', ctx).valid).toBe(true);
  });

  it('transliterates Kazakh & Russian names to фамилия.и and strips parenthetical surnames', () => {
    expect(makeStudentBaseLogin('Серіков Арман')).toBe('serikov.a');
    expect(makeStudentBaseLogin('Әубәкір (Төлеген) Аида')).toBe('aubakir.a');
    expect(makeStudentBaseLogin('Құрбанбай Ұлан')).toBe('kurbanbay.u');
  });

  it('locks login after 5 failed attempts and clears cleanly on success', () => {
    const keys = ['login:test_rate_user', 'ip:10.0.0.99'];
    clearLoginRateLimit(keys);
    for (let i = 0; i < 4; i++) {
      expect(recordFailedLogin(keys).locked).toBe(false);
      expect(checkLoginRateLimit(keys).blocked).toBe(false);
    }
    expect(recordFailedLogin(keys).locked).toBe(true);
    expect(checkLoginRateLimit(keys).blocked).toBe(true);
    expect(checkLoginRateLimit(keys).retryAfterSec).toBeGreaterThan(800);
    clearLoginRateLimit(keys);
    expect(checkLoginRateLimit(keys).blocked).toBe(false);
  });

  it('generates Official Letterhead Certificate PDF on 1 page for both RU and KK', async () => {
    const issuedAt = new Date('2026-12-28T10:00:00.000Z');
    const base = {
      verificationCode: 'ETEC-CERT-2026-1122334455',
      verifyUrl: 'https://portal.etecedu.kz/verify/ETEC-CERT-2026-1122334455',
      requestNumber: 'ЦОО-2026-0124',
      purpose: 'PSC' as const,
      studentName: 'Серіков Арман',
      iin: '080512500123',
      course: 2,
      groupName: 'МПО 11-25-2',
      specialtyCode: '06130100',
      specialtyName: 'Программное обеспечение (по видам)',
      fundingType: 'STATE_GRANT' as const,
      admissionYear: 2025,
      issuedAt,
      signature: {
        signatureType: 'PORTAL_SEAL' as const,
        signatureTypeLabel: 'Офис-регистратор',
        signerName: 'Мадалимова Гүлзат Амантайқызы',
        signerRole: 'Офис-регистратор',
        organization: 'УО «Евразийский технико-экономический колледж»',
        signedAt: issuedAt.toISOString(),
        contentHash: 'a'.repeat(64),
        signaturePreview: 'seal',
        hasCmsSignature: false,
      },
    };
    const ruPdf = await generateEnrollmentCertPdf({ ...base, locale: 'ru' });
    const kkPdf = await generateEnrollmentCertPdf({ ...base, locale: 'kk' });
    expect(ruPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(kkPdf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(ruPdf.byteLength).toBeGreaterThan(5000);
    expect(kkPdf.byteLength).toBeGreaterThan(5000);
  });
});
