'use client';

import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Eye,
  FileCheck,
  Inbox,
  KeyRound,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  XCircle,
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
  docCategory?: string;
  canSignThis?: boolean;
  validationError?: string | null;
  desiredFio?: string | null;
  verificationCode?: string | null;
  signatureType?: string | null;
  signerName?: string | null;
  revoked?: boolean;
  revokedReason?: string | null;
  replacedByRequestNumber?: string | null;
  replacedByCode?: string | null;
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

function getStatusBadge(r: ServiceItem): {
  label: string;
  variant: 'default' | 'secondary' | 'success' | 'destructive';
} {
  if (r.revoked) {
    return { label: 'Аннулирована', variant: 'destructive' };
  }
  if (r.docCategory === 'PROFILE_FIO') {
    if (r.status === 'NEW' || r.status === 'IN_PROGRESS') {
      return { label: 'На рассмотрении', variant: 'default' };
    }
    if (r.status === 'READY') return { label: 'Одобрено', variant: 'success' };
    return { label: 'Отклонено', variant: 'destructive' };
  }
  if (r.docCategory === 'DUPLICATE_CARD') {
    if (r.status === 'NEW') return { label: 'Новая заявка', variant: 'default' };
    if (r.status === 'IN_PROGRESS') return { label: 'В работе', variant: 'secondary' };
    if (r.status === 'READY') {
      return {
        label: r.resultNote?.startsWith('Выдан') ? 'Выдан' : 'Готов к выдаче',
        variant: 'success',
      };
    }
    return { label: 'Отклонено', variant: 'destructive' };
  }
  const map: Record<
    ServiceItem['status'],
    { label: string; variant: 'default' | 'secondary' | 'success' | 'destructive' }
  > = {
    NEW: { label: 'Ожидает проверки', variant: 'default' },
    IN_PROGRESS: { label: 'В обработке', variant: 'secondary' },
    READY: { label: 'Готово (QR)', variant: 'success' },
    REJECTED: { label: 'Отклонено', variant: 'destructive' },
  };
  return map[r.status];
}

export default function ServicesPage() {
  const [role, setRole] = React.useState('');
  const [myStudentId, setMyStudentId] = React.useState('');
  const [orderNumberMissing, setOrderNumberMissing] = React.useState(false);
  const [requests, setRequests] = React.useState<ServiceItem[]>([]);
  const [selectedIdx, setSelectedIdx] = React.useState(0);
  const [comment, setComment] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');

  // Preview & signing modal state (Б-59)
  const [previewReq, setPreviewReq] = React.useState<ServiceItem | null>(null);
  const [previewMode, setPreviewMode] = React.useState<'ISSUE' | 'VIEW'>('VIEW');
  const [previewPurpose, setPreviewPurpose] = React.useState<CertificatePurpose>('PSC');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [issuing, setIssuing] = React.useState(false);
  const [signError, setSignError] = React.useState('');

  // Batch signing: track selected IDs and previewed IDs (must preview each before batch confirm!)
  const [selectedBatchIds, setSelectedBatchIds] = React.useState<string[]>([]);
  const [viewedIds, setViewedIds] = React.useState<Record<string, boolean>>({});

  // Revoke & reissue modal state (Б-60)
  const [revokeReq, setRevokeReq] = React.useState<ServiceItem | null>(null);
  const [revokeReason, setRevokeReason] = React.useState('Неверно указан подписавший');

  const load = React.useCallback(async () => {
    const res = await fetch('/api/services', { cache: 'no-store' });
    if (!res.ok) return;
    const j = await res.json();
    setRole(j.role || '');
    setMyStudentId(j.studentId || '');
    setOrderNumberMissing(Boolean(j.orderNumberMissing));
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
        'Заявка отправлена в ЦОО. После проверки и подтверждения документ с QR-кодом сразу откроется в этом разделе.'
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
    setConfirmPassword('');
    setPreviewReq(reqItem);
    setPreviewMode(mode);
    setPreviewPurpose(inferPurpose(reqItem.serviceName));
    setViewedIds((prev) => ({ ...prev, [reqItem.id]: true }));
  }

  async function signAndIssueRequest(params: {
    id: string;
    status: ServiceItem['status'];
    attachAutoDoc?: 'CERTIFICATE' | 'TRANSCRIPT';
    purpose?: CertificatePurpose;
    useNcaLayer?: boolean;
    password?: string;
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
          ...(params.password ? { confirmPassword: params.password } : {}),
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = j.error || 'Ошибка обработки документа';
        setSignError(msg);
        setError(msg);
        return false;
      }
      setNotice(
        params.status === 'READY'
          ? signatureType === 'NCALAYER_CMS'
            ? `Документ подписан ЭЦП НУЦ РК (NCALayer) и выдан студенту! Номер проверки: ${j.verificationCode || ''}`
            : `Документ подтверждён в etecSpace и выдан студенту с QR-кодом${j.verificationCode ? ` (${j.verificationCode})` : ''}.`
          : 'Статус заявки обновлён.'
      );
      await load();
      return true;
    } finally {
      setIssuing(false);
    }
  }

  async function handleAction(payload: Record<string, unknown>, successMsg: string) {
    setError('');
    setNotice('');
    setIssuing(true);
    try {
      const res = await fetch('/api/services', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error || 'Ошибка выполнения действия');
        return false;
      }
      setNotice(successMsg);
      await load();
      return true;
    } finally {
      setIssuing(false);
    }
  }

  async function handleBatchConfirm() {
    const unviewed = selectedBatchIds.filter((id) => !viewedIds[id]);
    if (unviewed.length > 0) {
      setError(`Сначала просмотрите каждую выбранную справку (осталось просмотреть: ${unviewed.length}).`);
      return;
    }
    setError('');
    setNotice('');
    setIssuing(true);
    let okCount = 0;
    try {
      for (const id of selectedBatchIds) {
        const item = requests.find((r) => r.id === id);
        if (!item || !item.canSignThis || item.validationError) continue;
        const ok = await signAndIssueRequest({
          id: item.id,
          status: 'READY',
          attachAutoDoc: 'CERTIFICATE',
          purpose: inferPurpose(item.serviceName),
          useNcaLayer: false,
        });
        if (ok) okCount++;
      }
      setSelectedBatchIds([]);
      if (okCount > 0) {
        setNotice(`Подтверждено в etecSpace и выдано справок: ${okCount}.`);
      }
    } finally {
      setIssuing(false);
    }
  }

  const isStaff = ['REGISTRAR', 'ADMIN', 'DIRECTOR'].includes(role);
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Inbox className="h-6 w-6 text-etec-600" />
            ЦОО — Справки и заявки (QR)
          </h1>
          <p className="text-sm text-slate-500">
            Проверка, подтверждение на портале или подписание ЭЦП НУЦ РК (NCALayer), рассмотрение заявок студентов
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-bold text-emerald-800">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          NCALayer (ЭЦП НУЦ РК) или подтверждение в etecSpace + QR
        </div>
      </div>

      {orderNumberMissing && isStaff && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>
            Напоминание: у вашей учётной записи не указан номер приказа о праве подписи. Укажите его в разделе{' '}
            <strong>Администрирование → Настройки колледжа → Право подписи</strong>.
          </span>
        </div>
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900 font-medium">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 font-medium">
          {error}
        </div>
      )}

      {!isStaff && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Подать заявку на справку / документ</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={submitRequest} className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select
                value={selectedIdx}
                onChange={(e) => setSelectedIdx(Number(e.target.value))}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                {SERVICE_CATALOG.map((item, idx) => (
                  <option key={item.name} value={idx}>
                    {item.name}
                  </option>
                ))}
              </select>
              <Input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Комментарий (куда требуется, язык: РУС/ҚАЗ)"
              />
              <Button type="submit">
                <Plus className="h-4 w-4" /> Отправить заявку
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {[
            { k: '', l: 'Все' },
            { k: 'NEW', l: 'Новые' },
            { k: 'IN_PROGRESS', l: 'В работе' },
            { k: 'READY', l: 'Готовые' },
            { k: 'REJECTED', l: 'Отклонённые' },
          ].map((f) => (
            <Button
              key={f.k}
              size="sm"
              variant={statusFilter === f.k ? 'default' : 'outline'}
              onClick={() => setStatusFilter(f.k)}
            >
              {f.l}
            </Button>
          ))}
        </div>

        {isStaff && selectedBatchIds.length > 0 && (
          <Button
            size="sm"
            disabled={issuing}
            className="bg-[#182840] text-white"
            onClick={() => void handleBatchConfirm()}
          >
            <CheckCircle2 className="h-4 w-4 mr-1" />
            Подтвердить выбранные ({selectedBatchIds.length})
          </Button>
        )}
      </div>

      {/* Inline Revoke & Reissue confirmation bar (Б-60) */}
      {revokeReq && (
        <Card className="border-red-200 bg-red-50/60">
          <CardContent className="p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-extrabold text-red-900">
                  Аннулировать справку № {revokeReq.requestNumber} и выдать новую
                </p>
                <p className="text-xs text-red-800 mt-0.5">
                  Старая справка не изменится — по её QR будет показано «Справка аннулирована, выдана новая № …».
                  Студенту придёт уведомление.
                </p>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setRevokeReq(null)}>
                Отмена
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Причина аннулирования"
                className="max-w-md bg-white"
              />
              <Button
                size="sm"
                disabled={issuing || !revokeReason.trim()}
                className="bg-red-600 hover:bg-red-700 text-white"
                onClick={async () => {
                  const ok = await handleAction(
                    {
                      id: revokeReq.id,
                      action: 'REVOKE_AND_REISSUE',
                      reason: revokeReason.trim(),
                    },
                    `Справка № ${revokeReq.requestNumber} аннулирована, новая справка выдана студенту.`
                  );
                  if (ok) setRevokeReq(null);
                }}
              >
                <RefreshCw className="h-3.5 w-3.5 mr-1" />
                Аннулировать и выдать новую
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b text-xs uppercase text-slate-500">
              <tr>
                {isStaff && <th className="p-3 w-8" />}
                <th className="p-3 text-left">№ Заявки</th>
                {isStaff && <th className="p-3 text-left">Обучающийся</th>}
                <th className="p-3 text-left">Заявка / Детали</th>
                <th className="p-3 text-center">Дата / План</th>
                <th className="p-3 text-center">Статус</th>
                <th className="p-3 text-left">Документ (QR) / Действия</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={isStaff ? 7 : 5} className="p-6 text-center text-slate-500 text-xs">
                    Заявок пока нет.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const badge = getStatusBadge(r);
                  const isCertReq = Boolean(r.docCategory?.startsWith('CERTIFICATE_'));
                  const isFioReq = r.docCategory === 'PROFILE_FIO';
                  const isDupReq = r.docCategory === 'DUPLICATE_CARD';
                  const canBatchSelect = isStaff && isCertReq && r.status === 'NEW' && r.canSignThis && !r.validationError;

                  return (
                    <tr key={r.id} className={r.revoked ? 'bg-red-50/30' : undefined}>
                      {isStaff && (
                        <td className="p-3 text-center">
                          {canBatchSelect && (
                            <input
                              type="checkbox"
                              checked={selectedBatchIds.includes(r.id)}
                              onChange={(e) =>
                                setSelectedBatchIds((prev) =>
                                  e.target.checked
                                    ? [...prev, r.id]
                                    : prev.filter((x) => x !== r.id)
                                )
                              }
                              title={
                                viewedIds[r.id]
                                  ? 'Просмотрена — готова к пакетному подтверждению'
                                  : 'Для пакетного подтверждения сначала просмотрите справку'
                              }
                            />
                          )}
                        </td>
                      )}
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
                          <p className="text-[11px] text-slate-500 font-mono">
                            {r.student?.group.name} · ИИН {r.student?.user.iin}
                          </p>
                        </td>
                      )}
                      <td className="p-3">
                        <p className="font-semibold text-slate-900">{r.serviceName}</p>
                        {isFioReq && r.desiredFio && (
                          <div className="mt-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs space-y-0.5">
                            <p>
                              <span className="text-slate-500">Было:</span>{' '}
                              <span className="font-medium text-slate-800">{r.student?.user.fullName}</span>
                            </p>
                            <p>
                              <span className="text-slate-500">Станет:</span>{' '}
                              <span className="font-bold text-[#182840]">{r.desiredFio}</span>
                            </p>
                          </div>
                        )}
                        {r.comment && (
                          <p className="text-xs text-slate-500 mt-0.5">{r.comment}</p>
                        )}
                        {r.validationError && r.status !== 'READY' && (
                          <p className="text-xs font-semibold text-red-600 mt-1">
                            {r.validationError}
                          </p>
                        )}
                        {r.revoked && (
                          <p className="text-xs font-semibold text-red-700 mt-1">
                            Аннулирована ({r.revokedReason || 'причина не указана'})
                            {r.replacedByRequestNumber ? ` · Выдана новая № ${r.replacedByRequestNumber}` : ''}
                          </p>
                        )}
                        {r.resultNote && !r.revoked && (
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
                          <Badge variant={badge.variant}>{badge.label}</Badge>
                          {r.status === 'READY' && r.verificationCode && !r.revoked && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700">
                              <QrCode className="h-3 w-3" />
                              {r.signatureType === 'NCALAYER_CMS'
                                ? 'ЭЦП НУЦ РК'
                                : 'Подтверждено в etecSpace'}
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
                                >
                                  <ExternalLink className="h-3.5 w-3.5 text-slate-500" />
                                  Проверить QR
                                </a>
                              )}
                              {isStaff && r.canSignThis && !r.revoked && isCertReq && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 text-xs border-red-200 text-red-700 hover:bg-red-50"
                                  onClick={() => {
                                    setRevokeReason('Неверно указан подписавший');
                                    setRevokeReq(r);
                                  }}
                                >
                                  <RefreshCw className="h-3.5 w-3.5 mr-1" />
                                  Аннулировать и выдать новую
                                </Button>
                              )}
                            </>
                          )}

                          {/* Б-61: Смена ФИО — Одобрить / Отклонить */}
                          {isStaff && r.canSignThis && isFioReq && r.status !== 'READY' && r.status !== 'REJECTED' && (
                            <>
                              <Button
                                size="sm"
                                disabled={issuing}
                                className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                onClick={() =>
                                  void handleAction(
                                    { id: r.id, action: 'APPROVE_FIO_CHANGE' },
                                    `Смена ФИО по заявлению ${r.requestNumber} одобрена. Оценки и документы сохранены.`
                                  )
                                }
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                                Одобрить
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 text-xs text-red-600"
                                disabled={issuing}
                                onClick={() =>
                                  void handleAction(
                                    { id: r.id, action: 'REJECT_REQUEST', reason: 'Заявление на смену ФИО отклонено' },
                                    `Заявление ${r.requestNumber} отклонено.`
                                  )
                                }
                              >
                                <XCircle className="h-3.5 w-3.5 mr-1" />
                                Отклонить
                              </Button>
                            </>
                          )}

                          {/* Б-61: Дубликат студенческого билета — Отметить готовым / Выдан */}
                          {isStaff && r.canSignThis && isDupReq && r.status !== 'REJECTED' && (
                            <>
                              {r.status !== 'READY' && (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="h-8 text-xs"
                                  disabled={issuing}
                                  onClick={() =>
                                    void signAndIssueRequest({ id: r.id, status: 'READY' })
                                  }
                                >
                                  <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                                  Отметить готовым
                                </Button>
                              )}
                              {!r.resultNote?.startsWith('Выдан') && (
                                <Button
                                  size="sm"
                                  className="h-8 text-xs bg-[#182840] text-white"
                                  disabled={issuing}
                                  onClick={() =>
                                    void handleAction(
                                      { id: r.id, action: 'MARK_DUPLICATE_ISSUED' },
                                      `Дубликат по заявке ${r.requestNumber} отмечен как выданный.`
                                    )
                                  }
                                >
                                  Выдан
                                </Button>
                              )}
                            </>
                          )}

                          {/* Б-59: Справки / Транскрипты — только если есть право подписи */}
                          {isStaff && r.canSignThis && !isFioReq && !isDupReq && r.status !== 'READY' && r.status !== 'REJECTED' && (
                            <>
                              {/транскрипт/i.test(r.serviceName) ? (
                                <>
                                  <Button
                                    size="sm"
                                    className="h-7 text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white"
                                    disabled={issuing || Boolean(r.validationError)}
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
                                    disabled={issuing || Boolean(r.validationError)}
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
                                    Подтвердить на портале
                                  </Button>
                                </>
                              ) : (
                                <Button
                                  size="sm"
                                  className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                  onClick={() => openCertPreview(r, 'ISSUE')}
                                >
                                  <FileCheck className="h-3.5 w-3.5 mr-1" />
                                  Проверить и подписать
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 text-[11px] text-red-600"
                                disabled={issuing}
                                onClick={() =>
                                  void handleAction(
                                    { id: r.id, action: 'REJECT_REQUEST', reason: 'Заявка отклонена' },
                                    `Заявка ${r.requestNumber} отклонена.`
                                  )
                                }
                              >
                                Отклонить
                              </Button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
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
        confirmLabel="Подтвердить на портале"
        orderNumberMissing={orderNumberMissing}
        validationError={previewMode === 'ISSUE' ? previewReq?.validationError || null : null}
        confirmPassword={confirmPassword}
        onConfirmPasswordChange={setConfirmPassword}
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
                  password: confirmPassword || undefined,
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
                  password: confirmPassword || undefined,
                });
                if (ok) setPreviewReq(null);
              }
            : undefined
        }
      />
    </div>
  );
}
