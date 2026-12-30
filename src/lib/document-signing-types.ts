export type DocumentSignatureType = 'NCALAYER_CMS' | 'PORTAL_SEAL';

export const KZ_EDS_LEGAL_TEXT =
  'Согласно пункту 2 статьи 62 Цифрового кодекса Республики Казахстан и Закону РК «Об электронном документе и электронной цифровой подписи» настоящий электронный документ, удостоверенный электронной цифровой подписью уполномоченного лица, равнозначен документу на бумажном носителе, подписанному собственноручной подписью.';

export const DOC_TYPE_LABELS_RU: Record<string, string> = {
  ENROLLMENT_CERT: 'Справка с места учёбы',
  TRANSCRIPT: 'Академический транскрипт',
  STATEMENT: 'Учебная ведомость',
};

export interface SignedDocumentSignatureInfo {
  signatureType: DocumentSignatureType;
  signatureTypeLabel: string;
  signerName: string;
  signerRole: string;
  signerIin?: string;
  organization: string;
  signedAt: string;
  contentHash: string;
  signaturePreview: string;
  hasCmsSignature: boolean;
}

export interface SignedDocumentPayload {
  docId?: string;
  requestNumber?: string;
  serviceName?: string;
  purpose?: 'PSC' | 'MILITARY' | 'SOCIAL' | 'GENERAL';
  studentName?: string;
  iin?: string;
  groupName?: string;
  course?: number;
  specialtyCode?: string;
  specialtyName?: string;
  fundingType?: 'STATE_GRANT' | 'PAID';
  admissionYear?: number;
  cumulativeGpa?: number;
  signatureType?: DocumentSignatureType;
  signerName?: string;
  signerRole?: string;
  signerIin?: string;
  signedAt?: string;
  contentHash?: string;
  portalSeal?: string;
  cmsSignature?: string;
  cmsPreview?: string;
  certSubjectFio?: string;
  certValidTo?: string;
  revoked?: boolean;
  revokedAt?: string;
  revokedBy?: string;
  revokedByName?: string;
  revokedReason?: string;
  replacedByCode?: string;
  replacedByRequestNumber?: string;
}
