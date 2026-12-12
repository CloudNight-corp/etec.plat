'use client';

import { CheckCircle2, Download, Plus, UserCheck, UserPlus } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface ApplicantItem {
  id: string;
  fullName: string;
  iin: string;
  birthDate: string | null;
  phone: string | null;
  applicationType: string;
  submissionMethod: string;
  studyLanguage: string;
  fundingType: string;
  status: 'SUBMITTED' | 'DOCS_ACCEPTED' | 'ENROLLED' | 'RETURNED';
  docsAcceptedAt: string | null;
  notes: string | null;
  createdAt: string;
  specialty: { id: string; code: string; nameRu: string };
}

const APP_STATUS: Record<ApplicantItem['status'], { label: string; variant: 'default' | 'secondary' | 'success' | 'destructive' }> = {
  SUBMITTED: { label: 'Подано', variant: 'secondary' },
  DOCS_ACCEPTED: { label: 'Документы приняты', variant: 'default' },
  ENROLLED: { label: 'Зачислен', variant: 'success' },
  RETURNED: { label: 'Возвращено', variant: 'destructive' },
};

export default function ApplicantsPage() {
  const [canEdit, setCanEdit] = React.useState(false);
  const [applicants, setApplicants] = React.useState<ApplicantItem[]>([]);
  const [specialties, setSpecialties] = React.useState<
    Array<{ id: string; code: string; nameRu: string }>
  >([]);
  const [groups, setGroups] = React.useState<Array<{ id: string; name: string }>>([]);
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [enrollGroupId, setEnrollGroupId] = React.useState('');

  // Form
  const [fullName, setFullName] = React.useState('');
  const [iin, setIin] = React.useState('');
  const [phone, setPhone] = React.useState('');
  const [specialtyId, setSpecialtyId] = React.useState('');
  const [fundingType, setFundingType] = React.useState<'STATE_GRANT' | 'PAID'>('STATE_GRANT');
  const [applicationType, setApplicationType] = React.useState('Очная форма на базе 9 кл.');
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const load = React.useCallback(async () => {
    const res = await fetch('/api/applicants', { cache: 'no-store' });
    if (!res.ok) return;
    const j = await res.json();
    setCanEdit(Boolean(j.canEdit));
    setApplicants(j.applicants || []);
    setSpecialties(j.specialties || []);
    setGroups(j.groups || []);
    if (!specialtyId && j.specialties?.[0]) setSpecialtyId(j.specialties[0].id);
    if (!enrollGroupId && j.groups?.[0]) setEnrollGroupId(j.groups[0].id);
  }, [specialtyId, enrollGroupId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function addApplicant(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const res = await fetch('/api/applicants', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName,
        iin,
        phone,
        specialtyId,
        fundingType,
        applicationType,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка добавления');
      return;
    }
    setNotice(`Абитуриент ${fullName} зарегистрирован.`);
    setFullName('');
    setIin('');
    setPhone('');
    await load();
  }

  async function doAction(id: string, action: 'ACCEPT_DOCS' | 'RETURN_DOCS' | 'ENROLL') {
    setError('');
    setNotice('');
    const res = await fetch('/api/applicants', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id,
        action,
        groupId: action === 'ENROLL' ? enrollGroupId : undefined,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка обработки');
      return;
    }
    setNotice(
      action === 'ENROLL'
        ? 'Абитуриент зачислен в контингент и добавлен в выбранную группу!'
        : 'Статус заявления обновлён.'
    );
    await load();
  }

  const filtered = applicants.filter((a) => {
    if (statusFilter && a.status !== statusFilter) return false;
    const q = search.trim().toLowerCase();
    if (q && !a.fullName.toLowerCase().includes(q) && !a.iin.includes(q)) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <UserPlus className="h-6 w-6 text-etec-600" />
            Абитуриенты (Приёмная комиссия)
          </h1>
          <p className="text-sm text-slate-600">
            Приём заявлений, учёт оригиналов документов, экспорт в MS Excel и зачисление в группу
          </p>
        </div>
        <a
          href="/api/applicants?format=xlsx"
          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
        >
          <Download className="h-4 w-4" />
          Экспорт в MS Excel (.xlsx)
        </a>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {canEdit && (
        <Card className="border-slate-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Регистрация заявления абитуриента</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={addApplicant}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <Input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="ФИО полностью"
                required
              />
              <Input
                value={iin}
                onChange={(e) => setIin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                placeholder="ИИН (12 цифр)"
                required
              />
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Телефон"
              />
              <select
                value={specialtyId}
                onChange={(e) => setSpecialtyId(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                {specialties.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} {s.nameRu.slice(0, 30)}
                  </option>
                ))}
              </select>
              <select
                value={applicationType}
                onChange={(e) => setApplicationType(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="Очная форма на базе 9 кл.">Очная на базе 9 кл.</option>
                <option value="Очная форма на базе 11 кл.">Очная на базе 11 кл.</option>
                <option value="Перевод из другого колледжа">Перевод из колледжа</option>
              </select>
              <select
                value={fundingType}
                onChange={(e) => setFundingType(e.target.value as 'STATE_GRANT' | 'PAID')}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="STATE_GRANT">Госзаказ (Грант)</option>
                <option value="PAID">Платная основа</option>
              </select>
              <Button type="submit" className="lg:col-span-2">
                <Plus className="h-4 w-4 mr-1" />
                Зарегистрировать заявление
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Введите Ф.И.О. или ИИН..."
            className="w-64 h-9"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-lg border border-input bg-white px-3 text-xs font-semibold"
          >
            <option value="">Все статусы</option>
            <option value="SUBMITTED">Подано</option>
            <option value="DOCS_ACCEPTED">Документы приняты</option>
            <option value="ENROLLED">Зачислен</option>
            <option value="RETURNED">Возвращено</option>
          </select>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500">Группа для зачисления:</span>
            <select
              value={enrollGroupId}
              onChange={(e) => setEnrollGroupId(e.target.value)}
              className="h-9 rounded-lg border border-etec-200 bg-etec-50 px-2.5 text-xs font-bold text-etec-900"
            >
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <Card className="border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="p-3 text-left">Полное имя / ИИН</th>
                <th className="p-3 text-left">Специальность / Тип</th>
                <th className="p-3 text-center">Дата подачи</th>
                <th className="p-3 text-center">Статус</th>
                {canEdit && <th className="p-3 text-left">Действия</th>}
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((a) => (
                <tr key={a.id}>
                  <td className="p-3">
                    <p className="font-bold text-slate-900">{a.fullName}</p>
                    <p className="text-xs text-slate-500">
                      ИИН: {a.iin} {a.phone ? `• ${a.phone}` : ''}
                    </p>
                  </td>
                  <td className="p-3 text-xs">
                    <p className="font-semibold text-slate-900">
                      {a.specialty.code} {a.specialty.nameRu}
                    </p>
                    <p className="text-slate-500">
                      {a.applicationType} • {a.fundingType === 'STATE_GRANT' ? 'Грант' : 'Платно'}
                    </p>
                  </td>
                  <td className="p-3 text-center text-xs text-slate-500">
                    {new Date(a.createdAt).toLocaleDateString('ru-RU')}
                  </td>
                  <td className="p-3 text-center">
                    <Badge variant={APP_STATUS[a.status].variant}>
                      {APP_STATUS[a.status].label}
                    </Badge>
                  </td>
                  {canEdit && (
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1.5">
                        {a.status === 'SUBMITTED' && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-[11px]"
                            onClick={() => void doAction(a.id, 'ACCEPT_DOCS')}
                          >
                            <CheckCircle2 className="h-3 w-3 mr-1" />
                            Принять док-ты
                          </Button>
                        )}
                        {a.status !== 'ENROLLED' && (
                          <Button
                            size="sm"
                            className="h-7 text-[11px]"
                            onClick={() => void doAction(a.id, 'ENROLL')}
                          >
                            <UserCheck className="h-3 w-3 mr-1" />
                            Зачислить в группу
                          </Button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
