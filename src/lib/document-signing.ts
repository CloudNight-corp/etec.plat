import crypto from 'node:crypto';
import type {
  DocumentSignatureType,
  SignedDocumentPayload,
  SignedDocumentSignatureInfo,
} from './document-signing-types';

export {
  DOC_TYPE_LABELS_RU,
  KZ_EDS_LEGAL_TEXT,
  type DocumentSignatureType,
  type SignedDocumentPayload,
  type SignedDocumentSignatureInfo,
} from './document-signing-types';

/**
 * Resolves the real public origin for QR verification links so scans always hit
 * `https://portal.etecedu.kz/verify/...` (or the live domain), never localhost or raw Docker internal host.
 */
export function resolvePublicBaseUrl(req: Request): string {
  const fwdHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = fwdHost || req.headers.get('host')?.trim() || '';
  const fwdProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();

  if (host && !/^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(host)) {
    const isRawIp = /^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/.test(host);
    const proto = fwdProto || (isRawIp ? 'http' : 'https');
    return `${proto}://${host}`;
  }

  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && !/localhost|127\.0\.0\.1/i.test(envUrl)) {
    return envUrl;
  }

  try {
    return new URL(req.url).origin;
  } catch {
    return envUrl || 'https://portal.etecedu.kz';
  }
}

export function generateDocId(prefix: 'CERT' | 'TR' | 'DOC'): string {
  const year = new Date().getFullYear();
  const hex = crypto.randomBytes(5).toString('hex').toUpperCase();
  return `ETEC-${prefix}-${year}-${hex}`;
}

export function buildCanonicalSignText(input: {
  docId: string;
  docType: string;
  requestNumber?: string;
  studentName: string;
  iin: string;
  groupName: string;
  specialtyCode?: string;
  purpose?: string;
  signerName: string;
  signedAtIso: string;
}): string {
  return JSON.stringify({
    system: 'etecSpace (ЕТЭК, г. Алматы)',
    docId: input.docId,
    docType: input.docType,
    requestNumber: input.requestNumber || null,
    studentName: input.studentName,
    iin: input.iin,
    groupName: input.groupName,
    specialtyCode: input.specialtyCode || null,
    purpose: input.purpose || null,
    signerName: input.signerName,
    signedAt: input.signedAtIso,
  });
}

export function sha256Hex(text: string): string {
  return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

export function computePortalHmacSeal(canonicalText: string): string {
  const secret = process.env.JWT_SECRET || 'etecspace-digital-seal-secret-v1';
  return crypto
    .createHmac('sha256', secret)
    .update(canonicalText, 'utf8')
    .digest('base64');
}

export function formatSignatureSnippet(raw: string): string {
  const cleaned = raw.replace(/\s+/g, '');
  if (cleaned.length <= 28) return cleaned;
  return `${cleaned.slice(0, 14)}...${cleaned.slice(-12)}`;
}

export function extractSignatureInfo(
  payloadJson: unknown,
  fallbackIssuerName: string,
  fallbackIssuedAt: Date
): SignedDocumentSignatureInfo {
  const p = (payloadJson && typeof payloadJson === 'object'
    ? payloadJson
    : {}) as SignedDocumentPayload;

  const isNca = p.signatureType === 'NCALAYER_CMS' && Boolean(p.cmsSignature || p.cmsPreview);
  const sigType: DocumentSignatureType = isNca ? 'NCALAYER_CMS' : 'PORTAL_SEAL';

  const rawPreview = isNca
    ? p.cmsPreview || formatSignatureSnippet(p.cmsSignature || '')
    : p.portalSeal
    ? formatSignatureSnippet(p.portalSeal)
    : p.contentHash
    ? formatSignatureSnippet(p.contentHash)
    : formatSignatureSnippet(
        sha256Hex(`${fallbackIssuerName}:${fallbackIssuedAt.toISOString()}`)
      );

  return {
    signatureType: sigType,
    signatureTypeLabel: isNca
      ? 'ЭЦП НУЦ РК (NCALayer)'
      : 'ЭП портала etecSpace (Офис-регистратор)',
    signerName: p.signerName || fallbackIssuerName,
    signerRole: p.signerRole || 'Офис-регистратор',
    signerIin: p.signerIin,
    organization: 'УО «Евразийский технико-экономический колледж» (ЕТЭК)',
    signedAt: p.signedAt || fallbackIssuedAt.toISOString(),
    contentHash: p.contentHash || sha256Hex(`${fallbackIssuerName}:${fallbackIssuedAt.toISOString()}`),
    signaturePreview: rawPreview,
    hasCmsSignature: isNca,
  };
}
