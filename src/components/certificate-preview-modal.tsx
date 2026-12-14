'use client';

import {
  CheckCircle2,
  Download,
  Eye,
  FileCheck,
  FileText,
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

export type CertificatePurpose = 'PSC' | 'MILITARY' | 'SOCIAL' | 'GENERAL';

interface CertificatePreviewData {
  verificationCode: string;
  verifyUrl: string;
  qrDataUrl: string;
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
  pdfPreviewUrl: string;
  pdfDownloadUrl: string;
}

export function CertificatePreviewModal({
  open,
  onOpenChange,
  studentId,
  purpose,
  onPurposeChange,
  allowPurposeSelect = false,
  confirmLabel,
  onConfirmIssue,
  confirming = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  studentId: string | null;
  purpose: CertificatePurpose;
  onPurposeChange?: (p: CertificatePurpose) => void;
  allowPurposeSelect?: boolean;
  confirmLabel?: string;
  onConfirmIssue?: () => Promise<void> | void;
  confirming?: boolean;
}) {
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState('');
  const [preview, setPreview] = React.useState<CertificatePreviewData | null>(null);
  const [tab, setTab] = React.useState<'DOCUMENT' | 'PDF'>('DOCUMENT');

  React.useEffect(() => {
    if (!open || !studentId) return;
    let active = true;
    setLoading(true);
    setError('');
    fetch(
      `/api/reports/certificate?format=preview&studentId=${encodeURIComponent(
        studentId
      )}&purpose=${encodeURIComponent(purpose)}`,
      { cache: 'no-store' }
    )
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
  }, [open, studentId, purpose]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[92vh] flex flex-col p-0 overflow-hidden">
        <DialogHeader className="border-b border-slate-100 bg-slate-50/80 px-6 py-4 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <DialogTitle className="flex items-center gap-2 text-base">
              <FileCheck className="h-5 w-5 text-etec-600" />
              Предпросмотр официальной справки ЕТЭК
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
            /* Full A4 Official Letterhead Sheet */
            <div className="mx-auto max-w-[680px] rounded-xl border border-slate-200 bg-white shadow-lg p-7 sm:p-10 text-slate-900 space-y-6">
              {/* Bilingual Official Header */}
              <div className="border-b-2 border-etec-600/80 pb-4 text-center space-y-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  БІЛІМ БЕРУ МЕКЕМЕСІ «ЕУРАЗИЯЛЫҚ ТЕХНИКАЛЫҚ-ЭКОНОМИКАЛЫҚ КОЛЛЕДЖ»
                </p>
                <p className="text-xs sm:text-sm font-extrabold uppercase tracking-wide text-etec-700">
                  УЧРЕЖДЕНИЕ ОБРАЗОВАНИЯ «ЕВРАЗИЙСКИЙ ТЕХНИКО-ЭКОНОМИЧЕСКИЙ КОЛЛЕДЖ»
                </p>
                <p className="text-[11px] text-slate-500">
                  Республика Казахстан, г. Алматы • АИС «ETEC Platonus»
                </p>
              </div>

              {/* Title + Reg No */}
              <div className="text-center space-y-1 pt-1">
                <p className="text-xs font-bold uppercase tracking-widest text-slate-400">
                  ОҚУ ОРНЫНАН АНЫҚТАМА
                </p>
                <h2 className="font-display text-xl font-extrabold tracking-tight text-slate-900">
                  СПРАВКА С МЕСТА УЧЁБЫ
                </h2>
                <p className="text-xs font-medium text-slate-500">
                  Регистрационный № <span className="font-mono font-bold text-slate-700">{preview.verificationCode}</span> от{' '}
                  {new Date(preview.issuedAt).toLocaleDateString('ru-RU')}
                </p>
              </div>

              {/* Official Body */}
              <div className="space-y-4 text-sm leading-7 text-slate-800 text-justify">
                <p>
                  Настоящая справка выдана обучающемуся{' '}
                  <strong className="text-slate-950">{preview.studentName}</strong> (ИИН:{' '}
                  <strong className="font-mono text-slate-950">{preview.iin}</strong>) в том, что он(а)
                  действительно обучается на <strong>{preview.course} курсе</strong> очной формы
                  обучения в Евразийском технико-экономическом колледже (группа{' '}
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

              {/* Structured Summary Table */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-slate-400 font-semibold">Группа</p>
                  <p className="font-bold text-slate-900 mt-0.5">{preview.groupName}</p>
                </div>
                <div>
                  <p className="text-slate-400 font-semibold">Курс / Набор</p>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {preview.course} курс ({preview.admissionYear})
                  </p>
                </div>
                <div>
                  <p className="text-slate-400 font-semibold">Форма оплаты</p>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {preview.fundingType === 'STATE_GRANT' ? 'Гос. грант' : 'Платная'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-400 font-semibold">Статус</p>
                  <p className="font-bold text-emerald-700 mt-0.5">Действительна</p>
                </div>
              </div>

              {/* Signature, Electronic Stamp & Real QR */}
              <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
                <div className="space-y-3 text-xs text-slate-700">
                  <div>
                    <p className="font-semibold text-slate-900">
                      Директор / Руководитель Офис-регистратора:
                    </p>
                    <p className="mt-3 text-slate-500">
                      _____________________________ / ЕТЭК
                    </p>
                  </div>

                  <div className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600" />
                    Подписано электронной печатью АИС «ETEC Platonus»
                  </div>

                  <p className="text-[11px] text-slate-400 break-all max-w-sm">
                    Проверка подлинности: {preview.verifyUrl}
                  </p>
                </div>

                <div className="flex flex-col items-center gap-1 shrink-0">
                  <div className="rounded-xl border border-slate-200 bg-white p-1.5 shadow-xs">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={preview.qrDataUrl}
                      alt="QR-код верификации"
                      className="h-28 w-28"
                    />
                  </div>
                  <span className="text-[10px] font-mono font-semibold text-slate-400">
                    QR-верификация
                  </span>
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
        <div className="border-t border-slate-200 bg-white px-6 py-3.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <p className="text-xs text-slate-500">
            При скачивании / выдаче присваивается уникальный QR-код в реестре верификации.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
            >
              Закрыть
            </Button>

            {preview && (
              <>
                <Button type="button" variant="outline" size="sm" asChild>
                  <a href={preview.pdfDownloadUrl} target="_blank" rel="noreferrer">
                    <Printer className="h-3.5 w-3.5" />
                    Открыть PDF / Печать
                  </a>
                </Button>
                <Button
                  type="button"
                  variant={onConfirmIssue ? 'outline' : 'default'}
                  size="sm"
                  asChild
                >
                  <a
                    href={preview.pdfDownloadUrl}
                    download={`Spravka_${preview.iin}.pdf`}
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
              <Button
                type="button"
                size="sm"
                disabled={confirming || loading}
                onClick={() => void onConfirmIssue()}
              >
                <CheckCircle2 className="h-4 w-4" />
                {confirming ? 'Выдача...' : confirmLabel || 'Подтвердить и выдать справку'}
              </Button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
