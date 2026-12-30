'use client';

import { buildPortalFileName, shortPersonName } from '@/lib/file-name';

import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileCheck,
  FileText,
  KeyRound,
  Loader2,
  Printer,
  ShieldCheck,
} from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  KZ_EDS_LEGAL_TEXT,
  type SignedDocumentSignatureInfo,
} from '@/lib/document-signing-types';

export type CertificatePurpose = 'PSC' | 'MILITARY' | 'SOCIAL' | 'GENERAL';

interface CertificatePreviewData {
  verificationCode: string;
  verifyUrl: string;
  qrDataUrl: string;
  requestNumber?: string | null;
  purpose: CertificatePurpose;
  purposeText: string;
  studentId: string;
  studentName: string;
  iin: string;
  course: number;
  groupName: string;
  specialtyCode: string;
  specialtyNameRu: string;
  specialtyNameKk: string;
  fundingType: 'STATE_GRANT' | 'PAID';
  admissionYear: number;
  issuedAt: string;
  signed?: boolean;
  signature?: SignedDocumentSignatureInfo;
  pdfPreviewUrl: string;
  pdfDownloadUrl: string;
}

export function CertificatePreviewModal({
  open,
  onOpenChange,
  studentId,
  verificationCode,
  purpose,
  onPurposeChange,
  allowPurposeSelect = false,
  confirmLabel,
  onConfirmIssue,
  onSignWithNcaLayer,
  signError,
  confirming = false,
  orderNumberMissing = false,
  validationError = null,
  confirmPassword = '',
  onConfirmPasswordChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentId: string | null;
  verificationCode?: string | null;
  purpose: CertificatePurpose;
  onPurposeChange?: (p: CertificatePurpose) => void;
  allowPurposeSelect?: boolean;
  confirmLabel?: string;
  onConfirmIssue?: () => Promise<void> | void;
  onSignWithNcaLayer?: () => Promise<void> | void;
  signError?: string;
  confirming?: boolean;
  orderNumberMissing?: boolean;
  validationError?: string | null;
  confirmPassword?: string;
  onConfirmPasswordChange?: (v: string) => void;
}) {
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [preview, setPreview] = React.useState<CertificatePreviewData | null>(null);
  const [tab, setTab] = React.useState<'DOCUMENT' | 'PDF'>('DOCUMENT');

  React.useEffect(() => {
    if (!open) return;
    if (!verificationCode && !studentId) return;
    let active = true;
    setLoading(true);
    setError('');
    const url = verificationCode
      ? `/api/reports/certificate?format=preview&code=${encodeURIComponent(verificationCode)}`
      : `/api/reports/certificate?format=preview&studentId=${encodeURIComponent(
          studentId || ''
        )}&purpose=${encodeURIComponent(purpose)}`;

    fetch(url, { cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) {
          const j = await res.json().catch(() => ({}));
          throw new Error(j.error || 'Не удалось загрузить предпросмотр справки');
        }
        return res.json();
      })
      .then((data) => {
        if (active) setPreview(data.preview || null);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Ошибка загрузки');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, studentId, verificationCode, purpose]);

  const sig = preview?.signature;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="border-b border-slate-100 bg-slate-50/80 px-6 py-4 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <DialogTitle className="flex items-center gap-2 text-base">
              <FileCheck className="h-5 w-5 text-etec-600" />
              {preview?.signature?.hasCmsSignature
                ? 'Справка ЕТЭК (подписано ЭЦП НУЦ РК · QR)'
                : preview?.signed
                  ? 'Справка ЕТЭК (подтверждено в etecSpace · QR)'
                  : 'Предпросмотр и подписание справки ЕТЭК'}
            </DialogTitle>

            <div className="flex flex-wrap items-center gap-2">
              {allowPurposeSelect && onPurposeChange && (
                <select
                  value={purpose}
                  onChange={(e) => onPurposeChange(e.target.value as CertificatePurpose)}
                  className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700"
                >
                  <option value="PSC">В ЦОН</option>
                  <option value="MILITARY">В военкомат</option>
                  <option value="SOCIAL">В соцзащиту</option>
                  <option value="GENERAL">По месту требования</option>
                </select>
              )}

              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setTab('DOCUMENT')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    tab === 'DOCUMENT'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Бланк A4
                </button>
                <button
                  type="button"
                  onClick={() => setTab('PDF')}
                  className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-xs font-semibold transition ${
                    tab === 'PDF'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  PDF-документ
                </button>
              </div>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto bg-slate-100/80 p-4 sm:p-6">
          {signError && (
            <div className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs font-semibold text-amber-900">
              {signError}
            </div>
          )}

          {loading ? (
            <div className="flex flex-col items-center justify-center py-20 text-slate-500 gap-2">
              <Loader2 className="h-7 w-7 animate-spin text-etec-600" />
              <p className="text-sm font-medium">Формирование предпросмотра справки...</p>
            </div>
          ) : error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-700">
              {error}
            </div>
          ) : !preview ? null : tab === 'DOCUMENT' ? (
            /* Full A4 Official Letterhead Sheet + Documentolog-style EDS/QR Sheet */
            <div className="mx-auto max-w-[700px] rounded-xl border border-slate-200 bg-white shadow-lg p-6 sm:p-9 text-slate-900 space-y-5">
              {/* Bilingual Official Header */}
              <div className="border-b-2 border-etec-600/80 pb-3.5 text-center space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  БІЛІМ БЕРУ МЕКЕМЕСІ «ЕУРАЗИЯЛЫҚ ТЕХНИКАЛЫҚ-ЭКОНОМИКАЛЫҚ КОЛЛЕДЖ»
                </p>
                <p className="text-xs sm:text-sm font-extrabold uppercase tracking-wide text-etec-700">
                  УЧРЕЖДЕНИЕ ОБРАЗОВАНИЯ «ЕВРАЗИЙСКИЙ ТЕХНИКО-ЭКОНОМИЧЕСКИЙ КОЛЛЕДЖ»
                </p>
                <p className="text-[11px] text-slate-500">
                  Республика Казахстан, г. Алматы • Информационная система etecSpace
                </p>
              </div>

              {/* Title + Reg No */}
              <div className="text-center space-y-1">
                <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
                  ОҚУ ОРНЫНАН АНЫҚТАМА
                </p>
                <h2 className="font-display text-xl font-extrabold tracking-tight text-slate-900">
                  СПРАВКА С МЕСТА УЧЁБЫ
                </h2>
                <p className="text-xs font-medium text-slate-500">
                  Регистрационный №{' '}
                  <span className="font-mono font-bold text-slate-700">
                    {preview.verificationCode}
                  </span>{' '}
                  от {new Date(preview.issuedAt).toLocaleDateString('ru-RU')} г.
                </p>
              </div>

              {/* Official Body */}
              <div className="space-y-3 text-sm leading-6 text-slate-800 text-justify">
                <p>
                  Настоящая справка выдана обучающемуся{' '}
                  <strong className="text-slate-950">{preview.studentName}</strong> (ИИН:{' '}
                  <strong className="font-mono text-slate-950">{preview.iin}</strong>) в том, что он(а)
                  действительно обучается на <strong>{preview.course} курсе</strong> очной формы
                  обучения в Учреждении образования «Евразийский технико-экономический колледж» (группа{' '}
                  <strong>{preview.groupName}</strong>) по специальности{' '}
                  <strong>
                    {preview.specialtyCode} «{preview.specialtyNameRu}»
                  </strong>{' '}
                  {preview.fundingType === 'STATE_GRANT'
                    ? 'по государственному образовательному заказу (грант)'
                    : 'на платной основе'}
                  .
                </p>
                <p>
                  Год поступления: <strong>{preview.admissionYear} г.</strong> Срок обучения
                  соответствует рабочему учебному плану ТиПО Республики Казахстан.
                </p>
                <p className="font-semibold text-slate-900">
                  Справка выдана {preview.purposeText}.
                </p>
              </div>

              {/* Documentolog-Style Electronic Signature & QR Verification Sheet */}
              <div className="rounded-xl border border-slate-300 bg-slate-50/80 p-4 space-y-3.5 text-xs">
                <p className="text-[11px] leading-relaxed text-slate-600">
                  Данный электронный документ{' '}
                  <strong className="font-mono text-slate-900">
                    DOC ID {preview.verificationCode}
                  </strong>{' '}
                  {preview.signed
                    ? 'подписан с использованием электронной подписи в информационной системе ЕТЭК (etecSpace).'
                    : 'будет подписан Офис-регистратором с присвоением уникального DOC ID и QR-кода.'}{' '}
                  Проверка подлинности:{' '}
                  <a
                    href={preview.verifyUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-blue-700 underline break-all"
                  >
                    {preview.verifyUrl}
                  </a>
                </p>

                {/* Signature table */}
                <div className="rounded-lg border border-slate-200 overflow-hidden bg-white">
                  <div className="bg-slate-100 border-b border-slate-200 px-3 py-1.5 text-center text-[11px] font-extrabold text-slate-700">
                    Электронные цифровые подписи документа
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 text-[11px]">
                    <div className="p-2.5">
                      <p className="font-bold text-slate-900">УО «ЕТЭК»</p>
                      <p className="text-slate-500 mt-0.5">
                        {sig?.signerRole || 'Офис-регистратор'}
                      </p>
                    </div>
                    <div className="p-2.5 sm:col-span-1">
                      <p className="font-bold text-slate-900">
                        {preview.signed ? 'Подписано:' : 'Подписант:'} {sig?.signerName || 'Офис-регистратор'}
                      </p>
                      {sig?.signaturePreview && (
                        <p className="font-mono text-[10px] text-slate-500 mt-0.5 break-all">
                          {sig.signaturePreview}
                        </p>
                      )}
                    </div>
                    <div className="p-2.5">
                      <p className="font-bold text-emerald-700">
                        {sig?.hasCmsSignature ? 'Подписано ЭЦП НУЦ РК' : 'Подтверждено в etecSpace'}
                      </p>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {preview.signed ? 'Подпись проверена' : 'Ожидает подписи'}
                      </p>
                    </div>
                    <div className="p-2.5">
                      <p className="text-slate-500">Время подписи:</p>
                      <p className="font-semibold text-slate-800 mt-0.5">
                        {new Date(sig?.signedAt || preview.issuedAt).toLocaleString('ru-RU')}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Bottom QR + Legal Text */}
                <div className="flex flex-col sm:flex-row items-center sm:items-start gap-4 pt-1">
                  <div className="shrink-0 rounded-xl border border-slate-200 bg-white p-1.5 shadow-xs">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={preview.qrDataUrl}
                      alt="QR-код верификации"
                      className="h-24 w-24"
                    />
                  </div>
                  <div className="space-y-2 flex-1">
                    <p className="text-[11px] leading-relaxed text-slate-700 text-justify">
                      {KZ_EDS_LEGAL_TEXT}
                    </p>
                    <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-800">
                      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      {preview.signed
                        ? 'Положительный результат проверки подписи • QR активен'
                        : 'После подписания QR-код будет вести на страницу проверки портала'}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* Embedded Live PDF Viewer */
            <div className="mx-auto max-w-3xl h-[62vh] rounded-xl overflow-hidden border border-slate-200 bg-white shadow-sm">
              <iframe
                src={preview.pdfPreviewUrl}
                title="PDF предпросмотр справки"
                className="w-full h-full"
              />
            </div>
          )}
        </div>

        {/* Modal Footer Actions */}
        <div className="border-t border-slate-200 bg-white px-6 py-3.5 space-y-2.5 shrink-0">
          {onConfirmIssue && orderNumberMissing && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Напоминание: у вашей учётной записи ещё не указан номер приказа о праве подписи («Настройки колледжа → Право подписи»).
            </div>
          )}
          {onConfirmIssue && validationError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-800">
              {validationError}
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {onConfirmIssue && onConfirmPasswordChange ? (
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => onConfirmPasswordChange(e.target.value)}
                  placeholder="Пароль или PIN для подтверждения"
                  className="h-9 w-64 rounded-md border border-slate-300 px-3 text-xs focus:border-[#182840] focus:outline-none"
                />
              ) : (
                <p className="text-xs text-slate-500">
                  {onConfirmIssue
                    ? 'Выберите способ: «Подписать ЭЦП (NCALayer)» или «Подтвердить на портале».'
                    : 'Отсканируйте QR-код на документе для проверки в реестре колледжа.'}
                </p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onOpenChange(false)}
                disabled={confirming}
              >
                Закрыть
              </Button>

              {preview && !onConfirmIssue && (
                <>
                  <Button type="button" variant="outline" size="sm" asChild>
                    <a href={preview.verifyUrl} target="_blank" rel="noreferrer">
                      <ExternalLink className="h-3.5 w-3.5" />
                      Проверить QR
                    </a>
                  </Button>
                  <Button type="button" variant="outline" size="sm" asChild>
                    <a href={preview.pdfDownloadUrl} target="_blank" rel="noreferrer">
                      <Printer className="h-3.5 w-3.5" />
                      Печать
                    </a>
                  </Button>
                  <Button type="button" size="sm" asChild>
                    <a
                      href={preview.pdfDownloadUrl}
                      download={buildPortalFileName({
                        kind: 'CERTIFICATE',
                        ext: 'pdf',
                        personName: shortPersonName(preview.studentName),
                        docNumber: preview.requestNumber || undefined,
                      })}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Скачать PDF (QR)
                    </a>
                  </Button>
                </>
              )}

              {onConfirmIssue && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={confirming || loading || Boolean(validationError)}
                    onClick={() => void onConfirmIssue()}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {confirming ? 'Сохранение...' : confirmLabel || 'Подтвердить на портале'}
                  </Button>
                  {onSignWithNcaLayer && (
                    <Button
                      type="button"
                      size="sm"
                      disabled={confirming || loading || Boolean(validationError)}
                      onClick={() => void onSignWithNcaLayer()}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      <KeyRound className="h-4 w-4" />
                      {confirming ? 'Ожидание NCALayer...' : 'Подписать ЭЦП (NCALayer)'}
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
