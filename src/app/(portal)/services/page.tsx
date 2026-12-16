'use client';

import { CheckCircle2, Download, Eye, FileCheck, Inbox, Plus } from 'lucide-react';
import * as React from 'react';
import {
  CertificatePreviewModal,
  CertificatePurpose,
} from '@/components/certificate-preview-modal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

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

const STATUS_META: Record<ServiceItem['status'], { label: string; variant: 'default' | 'secondary' | 'success' | 'destructive' }> = {
  NEW: { label: 'Новая', variant: 'default' },
  IN_PROGRESS: { label: 'В обработке', variant: 'secondary' },
  READY: { label: 'Готово', variant: 'success' },
  REJECTED: { label: 'Отклонено', variant: 'destructive' },
};

export default function ServicesPage() {
  const [role, setRole] = React.useState('');
  const [myStudentId, setMyStudentId] = React.useState('');
  const [requests, setRequests] = React.useState<ServiceItem[]>([]);
  const [selectedIdx, setSelectedIdx] = React.useState(0);
  const [comment, setComment] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');

  // Full certificate preview modal state (used both when issuing and when viewing ready certs)
  const [previewReq, setPreviewReq] = React.useState<ServiceItem | null>(null);
  const [previewMode, setPreviewMode] = React.useState<'ISSUE' | 'VIEW'>('VIEW');
  const [previewPurpose, setPreviewPurpose] = React.useState<CertificatePurpose>('PSC');
  const [issuing, setIssuing] = React.useState(false);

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
      const j = await res.json();
      setNotice(
        j.autoIssued
          ? 'Справка сформирована автоматически — вы можете сразу просмотреть и скачать PDF с QR-кодом.'
          : 'Заявка подана в ЦОО. После одобрения офис-регистратором документ появится в списке.'
      );
      setComment('');
      await load();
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
    setPreviewReq(reqItem);
    setPreviewMode(mode);
    setPreviewPurpose(inferPurpose(reqItem.serviceName));
  }

  async function processRequest(
    id: string,
    status: ServiceItem['status'],
    attachAutoDoc?: 'CERTIFICATE' | 'TRANSCRIPT',
    purpose?: CertificatePurpose
  ) {
    const res = await fetch('/api/services', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        status,
        attachAutoDoc: attachAutoDoc ?? 'NONE',
        purpose,
        resultNote:
          status === 'READY'
            ? 'Документ сформирован и подписан Офис-регистратором (с QR-верификацией).'
            : undefined,
      }),
    });
    if (res.ok) {
      setNotice('Статус заявки обновлён.');
      await load();
    }
  }

  const isStaff = ['REGISTRAR', 'ADMIN'].includes(role);
  const filtered = requests.filter((r) => !statusFilter || r.status === statusFilter);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <Inbox className="h-6 w-6 text-etec-600" />
          ЦОО — Личный кабинет заявок и справок
        </h1>
        <p className="text-sm text-slate-600">
          Центр обслуживания обучающихся: онлайн-заказ справок, транскриптов и отслеживание готовности
        </p>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {role === 'STUDENT' && (
        <Card className="border-etec-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Подать новую заявку в ЦОО</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={submitRequest} className="grid gap-3 sm:grid-cols-3">
              <select
                value={selectedIdx}
                onChange={(e) => setSelectedIdx(Number(e.target.value))}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm sm:col-span-2"
              >
                {SERVICE_CATALOG.map((s, idx) => (
                  <option key={s.name} value={idx}>
                    [{s.category}] {s.name}
                  </option>
                ))}
              </select>
              <Button type="submit">
                <Plus className="h-4 w-4 mr-1" />
                Подать заявку
              </Button>
              <Input
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Примечание (язык документа, место предъявления...)"
                className="sm:col-span-3"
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
                <th className="p-3 text-center">Статус</th>
                <th className="p-3 text-left">Готовый документ / Действия</th>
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
                      <Badge variant={STATUS_META[r.status].variant}>
                        {STATUS_META[r.status].label}
                      </Badge>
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
                          </>
                        )}
                        {isStaff && r.status !== 'READY' && (
                          <>
                            {/* TZ 5.2 & 7: Action buttons strictly match the requested service type */}
                            {/транскрипт/i.test(r.serviceName) ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px]"
                                onClick={() => void processRequest(r.id, 'READY', 'TRANSCRIPT')}
                              >
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                Выдать транскрипт (PDF)
                              </Button>
                            ) : /справк/i.test(r.serviceName) ? (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px]"
                                onClick={() => openCertPreview(r, 'ISSUE')}
                              >
                                <FileCheck className="h-3 w-3 mr-1" />
                                Предпросмотр и выдача справки
                              </Button>
                            ) : (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-[11px]"
                                onClick={() => void processRequest(r.id, 'READY')}
                              >
                                <CheckCircle2 className="h-3 w-3 mr-1" />
                                Отметить готовым
                              </Button>
                            )}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 text-[11px] text-red-600"
                              onClick={() => void processRequest(r.id, 'REJECTED')}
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
        onOpenChange={(o) => !o && setPreviewReq(null)}
        studentId={previewReq?.student?.id || myStudentId || null}
        purpose={previewPurpose}
        onPurposeChange={setPreviewPurpose}
        allowPurposeSelect={previewMode === 'ISSUE'}
        confirmLabel="Подтвердить и выдать справку"
        confirming={issuing}
        onConfirmIssue={
          previewMode === 'ISSUE' && previewReq
            ? async () => {
                setIssuing(true);
                try {
                  await processRequest(previewReq.id, 'READY', 'CERTIFICATE', previewPurpose);
                  setPreviewReq(null);
                } finally {
                  setIssuing(false);
                }
              }
            : undefined
        }
      />
    </div>
  );
}
