import { CheckCircle2, FileCheck2, ShieldAlert, ShieldCheck } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { EtecSpaceLogo } from '@/components/etecspace-logo';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import {
  DOC_TYPE_LABELS_RU,
  extractSignatureInfo,
  type SignedDocumentPayload,
} from '@/lib/document-signing';
import { prisma } from '@/lib/prisma';
import { buildPageMetadata } from '@/lib/seo';

function maskIinLast4(iin: string | null | undefined): string {
  const digits = String(iin || '').replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `•••• •••• ${digits.slice(-4)}`;
}

function formatShortFio(fullName: string | null | undefined): string {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || '';
  const [last, first, patronymic] = parts;
  const f = first ? `${first[0].toUpperCase()}.` : '';
  const p = patronymic ? ` ${patronymic[0].toUpperCase()}.` : '';
  return `${last} ${f}${p}`.trim();
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ code: string }>;
}): Promise<Metadata> {
  const { code } = await params;
  return buildPageMetadata({
    path: `/verify/${encodeURIComponent(code)}`,
    title: 'Проверка справки в реестре колледжа',
    description: 'Проверка справки ЕТЭК в реестре колледжа по QR-коду.',
    noIndex: true,
  });
}

const PURPOSE_RU: Record<string, string> = {
  PSC: 'Для предъявления в ЦОН (НАО «Правительство для граждан»)',
  MILITARY: 'Для предъявления в военкомат',
  SOCIAL: 'Для предъявления в органы соцзащиты',
  GENERAL: 'По месту требования',
};

export default async function VerifyDocumentPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;

  const doc = await prisma.documentVerification.findUnique({
    where: { code },
    include: {
      student: {
        include: {
          user: { select: { fullName: true, iin: true } },
          group: true,
          specialty: true,
        },
      },
      issuer: { select: { fullName: true, role: true } },
    },
  });

  const payload = (doc?.payloadJson && typeof doc.payloadJson === 'object'
    ? doc.payloadJson
    : {}) as SignedDocumentPayload;
  const sig = doc
    ? extractSignatureInfo(doc.payloadJson, doc.issuer.fullName, doc.issuedAt)
    : null;
  const docTypeLabel = doc ? DOC_TYPE_LABELS_RU[doc.docType] || doc.docType : '';

  return (
    <div className="min-h-screen bg-[#F3F5F8] flex items-center justify-center p-4 py-8">
      <Card className="w-full max-w-2xl border-slate-200/90 shadow-lg overflow-hidden">
        <CardHeader className="bg-[#182840] text-white py-5 px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <EtecSpaceLogo
              variant="dark"
              subtitle="Проверка справки в реестре колледжа · ЕТЭК, г. Алматы"
            />
            {doc && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 px-3 py-1 text-xs font-bold text-emerald-200">
                <ShieldCheck className="h-4 w-4" />
                Реестр ЕТЭК
              </span>
            )}
          </div>
        </CardHeader>

        <CardContent className="p-6 space-y-5">
          {doc && sig ? (
            <>
              {payload.revoked ? (
                <div className="flex items-start gap-3 rounded-xl bg-red-50 border border-red-200 p-4 text-red-900">
                  <ShieldAlert className="h-7 w-7 shrink-0 text-red-600 mt-0.5" />
                  <div className="space-y-1">
                    <p className="font-extrabold text-base">
                      Справка аннулирована
                      {payload.replacedByRequestNumber
                        ? `, выдана новая № ${payload.replacedByRequestNumber}`
                        : ''}
                    </p>
                    {payload.revokedReason && (
                      <p className="text-xs text-red-800">
                        Причина: <strong>{payload.revokedReason}</strong>
                      </p>
                    )}
                    {payload.revokedAt && (
                      <p className="text-xs text-red-700">
                        Дата аннулирования: {new Date(payload.revokedAt).toLocaleString('ru-RU')}
                      </p>
                    )}
                    {payload.replacedByCode && (
                      <p className="pt-1">
                        <Link
                          href={`/verify/${encodeURIComponent(payload.replacedByCode)}`}
                          className="inline-flex items-center gap-1 rounded-md bg-red-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-800"
                        >
                          Открыть новую справку № {payload.replacedByRequestNumber || payload.replacedByCode}
                        </Link>
                      </p>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-start gap-3 rounded-xl bg-emerald-50 border border-emerald-200 p-4 text-emerald-900">
                  <CheckCircle2 className="h-7 w-7 shrink-0 text-emerald-600 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-extrabold text-base">
                      {sig.hasCmsSignature
                        ? 'Подписано ЭЦП НУЦ РК · Действительна'
                        : 'Подтверждено в etecSpace · Действительна'}
                    </p>
                    <p className="text-xs text-emerald-800">
                      Номер: <strong className="font-mono">{payload.requestNumber || doc.code}</strong>
                    </p>
                  </div>
                </div>
              )}

              {/* Document Metadata Table (Documentolog style) */}
              <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                <div className="bg-slate-50 border-b border-slate-200 px-4 py-2.5 flex items-center gap-2">
                  <FileCheck2 className="h-4 w-4 text-etec-600" />
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700">
                    Сведения об электронном документе
                  </span>
                </div>
                <div className="divide-y divide-slate-100 text-sm">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-500">Тип документа</span>
                    <span className="sm:col-span-2 font-bold text-slate-900 flex flex-wrap items-center gap-2">
                      {docTypeLabel}
                      {payload.purpose && PURPOSE_RU[payload.purpose] && (
                        <Badge variant="outline" className="text-[11px] font-medium">
                          {PURPOSE_RU[payload.purpose]}
                        </Badge>
                      )}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-500">Номер и дата</span>
                    <span className="sm:col-span-2 font-mono text-xs font-bold text-slate-800">
                      № {doc.code} от {doc.issuedAt.toLocaleDateString('ru-RU')} г. (
                      {doc.issuedAt.toLocaleTimeString('ru-RU', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      )
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-500">Организация</span>
                    <span className="sm:col-span-2 font-semibold text-slate-900">
                      {sig.organization}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-500">Обучающийся</span>
                    <span className="sm:col-span-2">
                      <strong className="text-slate-900">
                        {formatShortFio(payload.studentName || doc.student.user.fullName)}
                      </strong>
                      <span className="block text-xs text-slate-500 font-mono">
                        ИИН: {maskIinLast4(payload.iin || doc.student.user.iin)}
                      </span>
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1 px-4 py-2.5">
                    <span className="text-xs font-semibold text-slate-500">Группа / Спец.</span>
                    <span className="sm:col-span-2 text-xs text-slate-800">
                      <strong>{payload.groupName || doc.student.group.name}</strong> (
                      {payload.course ?? doc.student.course} курс) ·{' '}
                      {payload.specialtyCode || doc.student.specialty.code}{' '}
                      {payload.specialtyName || doc.student.specialty.nameRu}
                    </span>
                  </div>
                </div>
              </div>

              {/* Issuer & Status Block (2.3 #11-12: clean registry confirmation, no fake ЭЦП) */}
              <div className="rounded-xl border border-slate-200 overflow-hidden bg-white">
                <div className="bg-slate-50 border-b border-slate-200 px-4 py-2.5 flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-700 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    Подтверждение выдачи
                  </span>
                  <Badge variant="success" className="text-[11px]">
                    Действительна
                  </Badge>
                </div>
                <div className="p-4 space-y-2.5 text-xs">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-lg bg-slate-50 border border-slate-100 p-3">
                      <p className="text-[11px] text-slate-500">Выдал документ</p>
                      <p className="font-bold text-sm text-slate-900 mt-0.5">{sig.signerName}</p>
                      <p className="text-[11px] text-slate-600">Офис-регистратор · ЕТЭК</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-100 p-3">
                      <p className="text-[11px] text-slate-500">Дата и время выдачи</p>
                      <p className="font-bold text-slate-900 mt-0.5">
                        {new Date(sig.signedAt).toLocaleString('ru-RU')}
                      </p>
                      <p className="text-[11px] font-semibold text-emerald-700 mt-0.5">
                        Зарегистрировано в реестре колледжа
                      </p>
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 font-mono text-[11px] text-slate-600 break-all">
                    <div>
                      <span className="font-sans font-semibold text-slate-500">Код проверки: </span>
                      {doc.code}
                    </div>
                    <div className="mt-0.5">
                      <span className="font-sans font-semibold text-slate-500">Контрольная сумма: </span>
                      {sig.contentHash}
                    </div>
                  </div>
                </div>
              </div>

              {/* Registry note (no false ЭЦП / legal equivalence claim per 2.3 #11-12) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-[11px] leading-relaxed text-slate-600">
                Справка зарегистрирована в официальном реестре Учреждения «Евразийский технико-экономический колледж» (г. Алматы).
              </div>
            </>
          ) : (
            <div className="flex items-center gap-3 rounded-xl bg-red-50 border border-red-200 p-4 text-red-700">
              <ShieldAlert className="h-7 w-7 shrink-0" />
              <div>
                <p className="font-bold">Документ не найден в реестре ЕТЭК</p>
                <p className="text-xs">Код {code} недействителен или был отозван.</p>
              </div>
            </div>
          )}

          <Link
            href="/login"
            className="block text-center text-xs font-semibold text-etec-600 hover:underline pt-1"
          >
            Перейти в портал etecSpace
          </Link>
        </CardContent>
      </Card>
    </div>
  );
}
