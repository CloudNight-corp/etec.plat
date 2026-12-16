'use client';

import { CheckCircle2, History, LockOpen, XCircle } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cleanSubjectDisplayName, labelGradeType } from '@/lib/labels';

interface UnlockRequestItem {
  id: string;
  oldScore: number | null;
  newScore: number | null;
  oldAttendance: string | null;
  newAttendance: string | null;
  reason: string;
  documentRef: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  reviewComment: string | null;
  createdAt: string;
  teacher: { fullName: string };
  reviewer: { fullName: string } | null;
  grade: {
    weekNumber: number;
    gradeType: string;
    student: {
      user: { fullName: string; iin: string };
      group: { name: string };
    };
    stream: {
      subject: { nameRu: string };
    };
  };
}

interface AuditEntry {
  id: string;
  action: string;
  oldValueJson: { score?: number; attendance?: string } | null;
  newValueJson: { score?: number; attendance?: string } | null;
  reason: string | null;
  documentRef: string | null;
  createdAt: string;
  actor: { fullName: string };
  approver: { fullName: string } | null;
}

export default function UnlockRequestsPage() {
  const [requests, setRequests] = React.useState<UnlockRequestItem[]>([]);
  const [auditLogs, setAuditLogs] = React.useState<AuditEntry[]>([]);
  const [role, setRole] = React.useState<string>('');
  const [loading, setLoading] = React.useState(true);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const [meRes, reqRes] = await Promise.all([
        fetch('/api/auth/me'),
        fetch('/api/unlock-requests', { cache: 'no-store' }),
      ]);
      if (meRes.ok) {
        const me = await meRes.json();
        setRole(me.user?.role || '');
      }
      if (reqRes.ok) {
        const data = await reqRes.json();
        setRequests(data.requests || []);
        setAuditLogs(data.auditLogs || []);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  async function decide(id: string, decision: 'APPROVED' | 'REJECTED') {
    await fetch('/api/unlock-requests', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, decision }),
    });
    await loadData();
  }

  const canReview = role === 'DEPT_HEAD' || role === 'ADMIN';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <LockOpen className="h-6 w-6 text-etec-600" />
          Заявки на разблокировку закрытых оценок (Grade-Lock)
        </h1>
        <p className="text-sm text-slate-600">
          Корректировка заблокированной оценки выполняется только после подтверждения заведующим отделением с записью в журнал аудита.
        </p>
      </div>

      {loading ? (
        <Card>
          <CardContent className="py-10 text-center text-slate-500">
            Загрузка заявок...
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {requests.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-slate-500">
                Заявок пока нет.
              </CardContent>
            </Card>
          ) : (
            requests.map((r) => (
              <Card key={r.id} className="border-etec-200">
                <CardContent className="p-5 flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge
                        variant={
                          r.status === 'APPROVED'
                            ? 'success'
                            : r.status === 'REJECTED'
                            ? 'destructive'
                            : 'warning'
                        }
                      >
                        {r.status === 'PENDING'
                          ? 'На рассмотрении'
                          : r.status === 'APPROVED'
                          ? 'Одобрено'
                          : 'Отклонено'}
                      </Badge>
                      <span className="text-xs font-bold text-slate-500">
                        Документ: {r.documentRef}
                      </span>
                      <span className="text-xs text-slate-400">
                        {new Date(r.createdAt).toLocaleString('ru-RU')}
                      </span>
                    </div>

                    <p className="text-base font-bold text-slate-900">
                      {r.grade.student.user.fullName} ({r.grade.student.group.name}) —{' '}
                      {cleanSubjectDisplayName(r.grade.stream.subject.nameRu)}
                    </p>
                    <p className="text-xs text-slate-600">
                      Преподаватель: <strong>{r.teacher.fullName}</strong> · Неделя{' '}
                      {r.grade.weekNumber} ({labelGradeType(r.grade.gradeType)}) · Изменение:{' '}
                      <span className="font-bold text-slate-800">
                        {r.oldScore ?? r.oldAttendance} → {r.newScore ?? r.newAttendance}
                      </span>
                    </p>
                    <p className="text-sm text-slate-700 bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                      {r.reason}
                    </p>
                    {r.reviewer && (
                      <p className="text-xs text-slate-500">
                        Проверил: {r.reviewer.fullName}
                      </p>
                    )}
                  </div>

                  {canReview && r.status === 'PENDING' && (
                    <div className="flex shrink-0 gap-2">
                      <Button
                        size="sm"
                        className="bg-emerald-600 hover:bg-emerald-700"
                        onClick={() => void decide(r.id, 'APPROVED')}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Одобрить
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => void decide(r.id, 'REJECTED')}
                      >
                        <XCircle className="h-4 w-4" />
                        Отклонить
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {auditLogs.length > 0 && (
        <Card className="border-slate-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <History className="h-5 w-5 text-etec-600" />
              Журнал аудита изменений оценок (Audit Trail)
            </CardTitle>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b bg-slate-50 text-left text-slate-600">
                  <th className="p-2.5">Дата</th>
                  <th className="p-2.5">Автор</th>
                  <th className="p-2.5">Подтвердил (DEPT_HEAD)</th>
                  <th className="p-2.5">Старое → Новое</th>
                  <th className="p-2.5">Документ и причина</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="p-2.5 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleString('ru-RU')}
                    </td>
                    <td className="p-2.5 font-semibold">{log.actor.fullName}</td>
                    <td className="p-2.5 font-semibold text-emerald-700">
                      {log.approver?.fullName || '—'}
                    </td>
                    <td className="p-2.5 font-bold">
                      {log.oldValueJson?.score ?? log.oldValueJson?.attendance ?? '—'} →{' '}
                      {log.newValueJson?.score ?? log.newValueJson?.attendance ?? '—'}
                    </td>
                    <td className="p-2.5">
                      <span className="font-semibold">{log.documentRef}</span>: {log.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
