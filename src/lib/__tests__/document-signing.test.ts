import { describe, expect, it } from 'vitest';
import {
  buildCanonicalSignText,
  computePortalHmacSeal,
  extractSignatureInfo,
  generateDocId,
  resolvePublicBaseUrl,
  sha256Hex,
} from '@/lib/document-signing';
import { generateEnrollmentCertPdf } from '@/lib/reports';

describe('Document Signing (EDS + QR Verification)', () => {
  it('resolves public portal.etecedu.kz origin from forwarded headers', () => {
    const req = new Request('http://127.0.0.1:3000/api/services', {
      headers: {
        'x-forwarded-host': 'portal.etecedu.kz',
        'x-forwarded-proto': 'https',
      },
    });
    expect(resolvePublicBaseUrl(req)).toBe('https://portal.etecedu.kz');
  });

  it('extracts NCALayer CMS and Portal Seal signatures cleanly', () => {
    const docId = generateDocId('CERT');
    expect(docId).toMatch(/^ETEC-CERT-\d{4}-[A-F0-9]{10}$/);

    const canonical = buildCanonicalSignText({
      docId,
      docType: 'ENROLLMENT_CERT',
      requestNumber: 'ЦОО-2026-0001',
      studentName: 'Тестов Студент',
      iin: '080101500001',
      groupName: 'МПО 9-25-1',
      specialtyCode: '06130100',
      purpose: 'PSC',
      signerName: 'Мадалимова Гүлзат Амантайқызы',
      signedAtIso: '2026-12-21T17:40:00.000Z',
    });

    const ncaSig = extractSignatureInfo(
      {
        signatureType: 'NCALAYER_CMS',
        signerName: 'Мадалимова Гүлзат Амантайқызы',
        signerRole: 'Офис-регистратор',
        signedAt: '2026-12-21T17:40:00.000Z',
        contentHash: sha256Hex(canonical),
        cmsSignature: 'MIIWSAYJKoZIhvcNAQcCoIIWOTCCFjUCAQExDzANBglghkgBZQMEAgEFADALBgkqhkiG9w0BBwE=',
      },
      'Fallback',
      new Date()
    );
    expect(ncaSig.hasCmsSignature).toBe(true);
    expect(ncaSig.signatureTypeLabel).toContain('ЭЦП НУЦ РК');
    expect(ncaSig.signaturePreview).toContain('MIIWSAYJ');

    const sealSig = extractSignatureInfo(
      {
        signatureType: 'PORTAL_SEAL',
        signerName: 'Мадалимова Гүлзат Амантайқызы',
        signerRole: 'Офис-регистратор',
        signedAt: '2026-12-21T17:40:00.000Z',
        contentHash: sha256Hex(canonical),
        portalSeal: computePortalHmacSeal(canonical),
      },
      'Fallback',
      new Date()
    );
    expect(sealSig.hasCmsSignature).toBe(false);
    expect(sealSig.signatureTypeLabel).toBe('Подтверждено в etecSpace');
    expect(sealSig.signatureTypeLabel).not.toContain('ЭЦП');
  });

  it('generates Documentolog-style Certificate PDF with QR and EDS table', async () => {
    const issuedAt = new Date('2026-12-21T17:40:00.000Z');
    const buf = await generateEnrollmentCertPdf({
      verificationCode: 'ETEC-CERT-2026-AABBCCDDEE',
      verifyUrl: 'https://portal.etecedu.kz/verify/ETEC-CERT-2026-AABBCCDDEE',
      requestNumber: 'ЦОО-2026-0042',
      purpose: 'PSC',
      studentName: 'Тестов Студент Тестович',
      iin: '080101500001',
      course: 2,
      groupName: 'МПО 9-25-1',
      specialtyCode: '06130100',
      specialtyName: 'Программное обеспечение',
      fundingType: 'STATE_GRANT',
      admissionYear: 2025,
      issuedAt,
      signature: {
        signatureType: 'NCALAYER_CMS',
        signatureTypeLabel: 'ЭЦП НУЦ РК (NCALayer)',
        signerName: 'Мадалимова Гүлзат Амантайқызы',
        signerRole: 'Офис-регистратор',
        organization: 'УО «Евразийский технико-экономический колледж» (ЕТЭК)',
        signedAt: issuedAt.toISOString(),
        contentHash: 'a'.repeat(64),
        signaturePreview: 'MIIWSAYJKoZIhv...6xk37aSM=',
        hasCmsSignature: true,
      },
    });
    expect(buf.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(buf.byteLength).toBeGreaterThan(5000);
  });
});
