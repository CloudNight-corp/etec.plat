'use client';

import {
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileCheck,
  Inbox,
  KeyRound,
  Plus,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import * as React from 'react';
import {
  CertificatePreviewModal,
  CertificatePurpose,
} from '@/components/certificate-preview-modal';
import { StudentServicesMobile } from '@/components/student-services-mobile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { signTextWithNcaLayer } from '@/lib/ncalayer';

interface ServiceItem {
  id: string;
  requestNumber: string;
  category: string;
  serviceName: string;
  comment: string | null;
  status: 'NEW' | 'IN_PROGRESS' | 'READY' | 'REJECTED';
  resultNote: string | null;
  resultFileKey: string | null;
  resultFileName: string | null;
  verificationCode?: string | null;
  signatureType?: string | null;
  signerName?: string | null;
  plannedAt: string | null;
  createdAt: string;
  student?: {
    id: string;
    user: { fullName: string; iin: string };
    group: { name: string };
  };
}

const SERVICE_CATALOG = [
  { category: 'Справки', name: 'Справка с места учёбы (Приложение 4 / ЦОН)' },
  { category: 'Справки', name: 'Справка для военкомата / социальной защиты' },
  { category: 'Академические документы', name: 'Официальный академический транскрипт (RU/KK/EN)' },
  { category: 'Академические документы', name: 'Академическая справка для перевода' },
  { category: 'Документы', name: 'Дубликат студенческого билета / зачётной книжки' },
];

const STATUS_META: Record<
  ServiceItem['status'],
  { label: string; variant: 'default' | 'secondary' | 'success' | 'destructive' }
> = {
  NEW: { label: 'Ожидает подписи', variant: 'default' },
  IN_PROGRESS: { label: 'В обработке', variant: 'secondary' },
  READY: { label: 'Подписано (QR)', variant: 'success' },
  REJECTED: { label: 'Отклонено', variant: 'destructive' },
};

export default function ServicesPage() {
  const [role, setRole] = React.useState('');
  const [myStudentId, setMyStudentId] = React.useState('');
  const [requests, setRequests] = React.useState<ServiceItem[]>([]);
  const [selectedIdx, setSelectedIdx] = React.useState(0);
  const [comment, setComment] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');

  // Full certificate preview & signing modal state
  const [previewReq, setPreviewReq] = React.useState<ServiceItem | null>(null);
  const [previewMode, setPreviewMode] = React.useState<'ISSUE' | 'VIEW'>('VIEW');
  const [previewPurpose, setPreviewPurpose] = React.useState<CertificatePurpose>('PSC');
  const [issuing, setIssuing] = React.useState(false);
  const [signError, setSignError] = React.useState('');

  const load = React.useCallback(async () => {
    const res = await fetch('/api/services', { cache: 'no-store' });
    if (!res.ok) return;
    const j = await res.json();
    setRole(j.role || '');
    setMyStudentId(j.studentId || '');
    setRequests(j.requests || []);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function submitRequest(e: React.FormEvent) {
    e.preventDefault();
    setNotice('');
    setError('');
    const item = SERVICE_CATALOG[selectedIdx] ?? SERVICE_CATALOG[0];
    const res = await fetch('/api/services', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        category: item.category,
        serviceName: item.name,
        comment,
      }),
    });
    if (res.ok) {
      setNotice(
        'Заявка отправлена Офис-регистратору. После подписания ЭЦП документ с QR-кодом сразу откроется в этом разделе.'
      );
      setComment('');
      await load();
    } else {
      const j = await res.json().catch(() => ({}));
      setError(j.error || 'Не удалось подать заявку');
    }
  }

  function inferPurpose(serviceName: string): CertificatePurpose {
    const lower = serviceName.toLowerCase();
    if (lower.includes('военкомат')) return 'MILITARY';
    if (lower.includes('соц')) return 'SOCIAL';
    if (lower.includes('цон') || lower.includes('приложение 4')) return 'PSC';
    return 'GENERAL';
  }

  function openCertPreview(reqItem: ServiceItem, mode: 'ISSUE' | 'VIEW') {
    setSignError('');
    setPreviewReq(reqItem);
    setPreviewMode(mode);
    setPreviewPurpose(inferPurpose(reqItem.serviceName));
  }

  async function signAndIssueRequest(params: {
    id: string;
    status: ServiceItem['status'];
    attachAutoDoc?: 'CERTIFICATE' | 'TRANSCRIPT';
    purpose?: CertificatePurpose;
    useNcaLayer?: boolean;
  }) {
    setError('');
    setSignError('');
    setNotice('');
    setIssuing(true);
    try {
      let signatureType: 'NCALAYER_CMS' | 'PORTAL_SEAL' = 'PORTAL_SEAL';
      let docId: string | undefined;
      let signedAtIso: string | undefined;
      let canonicalText: string | undefined;
      let cmsSignature: string | undefined;

      if (params.useNcaLayer && params.attachAutoDoc) {
        // 1. Fetch canonical payload & reserved DOC ID from server
        const prepRes = await fetch(
          `/api/services?action=SIGN_PAYLOAD&id=${encodeURIComponent(
            params.id
          )}&docKind=${params.attachAutoDoc}&purpose=${params.purpose || 'PSC'}`,
          { cache: 'no-store' }
        );
        if (!prepRes.ok) {
          const pj = await prepRes.json().catch(() => ({}));
          const msg = pj.error || 'Не удалось подготовить документ к подписанию';
          setSignError(msg);
          setError(msg);
          return false;
        }
        const prep = await prepRes.json();
        docId = prep.docId;
        signedAtIso = prep.signedAtIso;
        canonicalText = prep.canonicalText;

        // 2. Sign canonical payload via local NCALayer (wss://127.0.0.1:13579/)
        const nca = await signTextWithNcaLayer(prep.canonicalText);
        if (!nca.ok) {
          setSignError(nca.error);
          if (!previewReq) setError(nca.error);
          return false;
        }
        signatureType = 'NCALAYER_CMS';
        cmsSignature = nca.cmsSignature;
      }

      const res = await fetch('/api/services', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: params.id,
          status: params.status,
          attachAutoDoc: params.attachAutoDoc ?? 'NONE',
          purpose: params.purpose,
          signatureType,
          docId,
          signedAtIso,
          canonicalText,
          cmsSignature,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = j.error || 'Ошибка подписания документа';
        setSignError(msg);
        setError(msg);
        return false;
      }
      setNotice(
        params.status === 'READY'
          ? signatureType === 'NCALAYER_CMS'
            ? `Документ подписан ЭЦП НУЦ РК (NCALayer) и выдан студенту! DOC ID: ${j.verificationCode || ''}`
            : `Документ подписан электронной подписью и выдан студенту с QR-кодом${j.verificationCode ? ` (${j.verificationCode})` : ''}.`
          : 'Статус заявки обновлён.'
      );
      await load();
      return true;
    } finally {
      setIssuing(false);
    }
  }

  const isStaff = ['REGISTRAR', 'ADMIN'].includes(role);
  const filtered = requests.filter((r) => !statusFilter || r.status === statusFilter);

  if (role === 'STUDENT') {
    return (
      <div className="max-w-2xl mx-auto">
        <StudentServicesMobile requests={requests} onSubmitted={load} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Inbox className="h-6 w-6 text-etec-600" />
            ЦОО — Справки и документы (ЭЦП + QR)
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {isStaff
              ? 'Подписание заявок студентов ЭЦП (NCALayer НУЦ РК или ЭП портала) с формированием QR-кода верификации'
              : 'Закажите справку или транскрипт — после подписания Офис-регистратором документ с QR-кодом откроется здесь'}
          </p>
        </div>
        {isStaff && (
          <Badge variant="outline" className="gap-1.5 bg-emerald-50 text-emerald-800 border-emerald-200 text-xs">
            <ShieldCheck className="h-3.5 w-3.5" />
            Поддержка ЭЦП NCALayer (НУЦ РК) + QR
          </Badge>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {role === 'STUDENT' && (
        <Card className="border-etec-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Подать заявку на справку / документ</CardTitle>
          </CardHeader>
          <CardContent className="min-w-0">
            <form onSubmit={submitRequest} className="grid grid-cols-1 gap-3 sm:grid-cols-3 min-w-0">
              <select
                value={selectedIdx}
                onChange={(e) => setSelectedIdx(Number(e.target.value))}
                className="min-h-[44px] w-full max-w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base sm:text-sm sm:col-span-2"
              >
                {SERVICE_CATALOG.map((s, idx) => (
                  <option key={s.name} value={idx}>
                    [{s.category}] {s.name}
                  </option>
                ))}
              </select>
              <Button type="submit" className="min-h-[44px] w-full">
                <Plus className="h-4 w-4 mr-1 shrink-0" />
                Подать заявку
              </Button>
              <Input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Примечание (язык документа, место предъявления...)"
                className="min-h-[44px] w-full max-w-full min-w-0 text-base sm:text-sm sm:col-span-3"
              />
            </form>
          </CardContent>
        </Card>
      )}

      {isStaff && (
        <div className="flex flex-wrap gap-2">
          {(['', 'NEW', 'IN_PROGRESS', 'READY', 'REJECTED'] as const).map((st) => (
            <Button
              key={st || 'ALL'}
              size="sm"
              variant={statusFilter === st ? 'default' : 'outline'}
              onClick={() => setStatusFilter(st)}
            >
              {st ? STATUS_META[st].label : `Все (${requests.length})`}
            </Button>
          ))}
        </div>
      )}

      <Card className="border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="p-3 text-left">№ Заявки</th>
                {isStaff && <th className="p-3 text-left">Обучающийся</th>}
                <th className="p-3 text-left">Наименование услуги</th>
                <th className="p-3 text-center">Дата / План</th>
                <th className="p-3 text-center">Статус / ЭЦП</th>
                <th className="p-3 text-left">Подписанный документ (QR) / Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500 text-xs">
                    Заявок пока нет.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id}>
                    <td className="p-3 font-mono text-xs font-bold text-slate-900">
                      {r.requestNumber}
                      {r.verificationCode && (
                        <span className="block text-[10px] font-normal text-slate-400 mt-0.5">
                          {r.verificationCode}
                        </span>
                      )}
                    </td>
                    {isStaff && (
                      <td className="p-3">
                        <p className="font-bold text-xs text-slate-900">
                          {r.student?.user.fullName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {r.student?.group.name} • {r.student?.user.iin}
                        </p>
                      </td>
                    )}
                    <td className="p-3">
                      <p className="font-semibold text-slate-900">{r.serviceName}</p>
                      {r.comment && (
                        <p className="text-xs text-slate-500 mt-0.5">{r.comment}</p>
                      )}
                      {r.resultNote && (
                        <p className="text-xs text-emerald-700 mt-0.5">{r.resultNote}</p>
                      )}
                    </td>
                    <td className="p-3 text-center text-xs text-slate-500">
                      <p>{new Date(r.createdAt).toLocaleDateString('ru-RU')}</p>
                      {r.plannedAt && (
                        <p className="text-[10px]">
                          до {new Date(r.plannedAt).toLocaleDateString('ru-RU')}
                        </p>
                      )}
                    </td>
                    <td className="p-3 text-center">
                      <div className="flex flex-col items-center gap-1">
                        <Badge variant={STATUS_META[r.status].variant}>
                          {STATUS_META[r.status].label}
                        </Badge>
                        {r.status === 'READY' && r.verificationCode && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                            <QrCode className="h-3 w-3" />
                            {r.signatureType === 'NCALAYER_CMS'
                              ? 'ЭЦП НУЦ РК'
                              : 'ЭП портала'}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {r.resultFileKey && (
                          <>
                            {r.resultFileKey.includes('/api/reports/certificate') && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-8 text-xs"
                                onClick={() => openCertPreview(r, 'VIEW')}
                              >
                                <Eye className="h-3.5 w-3.5 text-etec-600" />
                                Предпросмотр
                              </Button>
                            )}
                            <a
                              href={r.resultFileKey}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-50 border border-emerald-200 px-2.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                            >
                              <Download className="h-3.5 w-3.5" />
                              Скачать PDF (QR)
                            </a>
                            {r.verificationCode && (
                              <a
                                href={`/verify/${encodeURIComponent(r.verificationCode)}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                                title="Открыть публичную страницу проверки по QR-коду"
                              >
                                <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
                                Проверить QR
                              </a>
                            )}
                          </>
                        )}
                        {isStaff && r.status !== 'READY' && (
                          <>
                            {/транскрипт/i.test(r.serviceName) ? (
                              <>
                                <Button
                                  size="sm"
                                  className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white"
                                  disabled={issuing}
                                  onClick={() =>
                                    void signAndIssueRequest({
                                      id: r.id,
                                      status: 'READY',
                                      attachAutoDoc: 'TRANSCRIPT',
                                      useNcaLayer: true,
                                    })
                                  }
                                >
                                  <KeyRound className="h-3 w-3 mr-1" />
                                  Подписать ЭЦП (NCALayer)
                                </Button>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-[11px]"
                                  disabled={issuing}
                                  onClick={() =>
                                    void signAndIssueRequest({
                                      id: r.id,
                                      status: 'READY',
                                      attachAutoDoc: 'TRANSCRIPT',
                                      useNcaLayer: false,
                                    })
                                  }
                                >
                                  <CheckCircle2 className="h-3 w-3 mr-1" />
                                  Выдать (ЭП портала)
                                </Button>
                              </>
                            ) : /справк/i.test(r.serviceName) ? (
                              <Button
                                size="sm"
                                className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                onClick={() => openCertPreview(r, 'ISSUE')}
                              >
                                <FileCheck className="h-3.5 w-3.5 mr-1" />
                                Проверить и подписать ЭЦП
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px]"
                                disabled={issuing}
                                onClick={() =>
                                  void signAndIssueRequest({ id: r.id, status: 'READY' })
                                }
                              >
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                Отметить готовым
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 text-[11px] text-red-600"
                              disabled={issuing}
                              onClick={() =>
                                void signAndIssueRequest({ id: r.id, status: 'REJECTED' })
                              }
                            >
                              Отклонить
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <CertificatePreviewModal
        open={Boolean(previewReq)}
        onOpenChange={(o) => {
          if (!o) {
            setPreviewReq(null);
            setSignError('');
          }
        }}
        studentId={previewReq?.student?.id || myStudentId || null}
        verificationCode={previewMode === 'VIEW' ? previewReq?.verificationCode : null}
        purpose={previewPurpose}
        onPurposeChange={setPreviewPurpose}
        allowPurposeSelect={previewMode === 'ISSUE'}
        confirmLabel="Подписать ЭП портала и выдать"
        signError={signError}
        confirming={issuing}
        onConfirmIssue={
          previewMode === 'ISSUE' && previewReq
            ? async () => {
                const ok = await signAndIssueRequest({
                  id: previewReq.id,
                  status: 'READY',
                  attachAutoDoc: 'CERTIFICATE',
                  purpose: previewPurpose,
                  useNcaLayer: false,
                });
                if (ok) setPreviewReq(null);
              }
            : undefined
        }
        onSignWithNcaLayer={
          previewMode === 'ISSUE' && previewReq
            ? async () => {
                const ok = await signAndIssueRequest({
                  id: previewReq.id,
                  status: 'READY',
                  attachAutoDoc: 'CERTIFICATE',
                  purpose: previewPurpose,
                  useNcaLayer: true,
                });
                if (ok) setPreviewReq(null);
              }
            : undefined
        }
      />
    </div>
  );
}
