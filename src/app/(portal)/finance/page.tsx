'use client';

import { AlertTriangle, Plus, Printer, Wallet } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import type { ContingentMeta } from '@/lib/contingent-meta';
import {
  labelFundingType,
  labelStudentStatus,
  sanitizePaymentNote,
} from '@/lib/labels';

interface PaymentItem {
  id: string;
  type: string;
  direction: 'CHARGE' | 'PAYMENT';
  amount: number;
  description: string;
  receiptNo: string | null;
  paidAt: string;
  student?: { user: { fullName: string }; group: { name: string } };
}

interface StudentFinanceRow {
  id: string;
  status?: string;
  fundingType: 'STATE_GRANT' | 'PAID';
  fundingSource: string;
  scholarshipAssigned: boolean;
  scholarshipAmount: number;
  tuitionFee: number;
  tuitionPaid: number;
  tuitionDebt: number;
  user: { fullName: string; iin: string };
  group: { name: string };
  contingentMeta?: ContingentMeta | null;
  payments?: PaymentItem[];
}

export default function FinancePage() {
  const [mode, setMode] = React.useState<'STUDENT' | 'STAFF' | ''>('');
  const [canEdit, setCanEdit] = React.useState(false);
  const [debtThreshold, setDebtThreshold] = React.useState(100000);
  const [studentSelf, setStudentSelf] = React.useState<StudentFinanceRow | null>(null);
  const [students, setStudents] = React.useState<StudentFinanceRow[]>([]);
  const [payments, setPayments] = React.useState<PaymentItem[]>([]);
  const [totals, setTotals] = React.useState({
    totalFee: 0,
    totalPaid: 0,
    totalDebt: 0,
    debtorsAboveThreshold: 0,
    scholarshipRecipients: 0,
  });

  const [filterMode, setFilterMode] = React.useState<'ALL' | 'DEBTORS' | 'PAID' | 'GRANT' | 'DISCOUNT'>('ALL');
  const [filterGroup, setFilterGroup] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [visibleLimit, setVisibleLimit] = React.useState(60);

  // New payment form
  const [targetStudentId, setTargetStudentId] = React.useState('');
  const [direction, setDirection] = React.useState<'PAYMENT' | 'CHARGE'>('PAYMENT');
  const [amount, setAmount] = React.useState('');
  const [description, setDescription] = React.useState('Оплата обучения за семестр');
  const [receiptNo, setReceiptNo] = React.useState('');
  const [notice, setNotice] = React.useState('');

  const load = React.useCallback(async () => {
    const res = await fetch('/api/finance', { cache: 'no-store' });
    if (!res.ok) return;
    const j = await res.json();
    setMode(j.mode);
    setDebtThreshold(j.debtThreshold || 100000);
    if (j.mode === 'STUDENT') {
      setStudentSelf(j.student);
    } else {
      setCanEdit(Boolean(j.canEdit));
      setStudents(j.students || []);
      setPayments(j.recentPayments || []);
      setTotals(j.totals);
      if (!targetStudentId && j.students?.[0]) {
        const firstPaid = j.students.find((s: StudentFinanceRow) => s.fundingType === 'PAID');
        setTargetStudentId((firstPaid || j.students[0]).id);
      }
    }
  }, [targetStudentId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function submitOperation(e: React.FormEvent) {
    e.preventDefault();
    if (!targetStudentId || !amount) return;
    setNotice('');
    const res = await fetch('/api/finance', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        studentId: targetStudentId,
        direction,
        amount: Number(amount),
        description,
        receiptNo: receiptNo || undefined,
      }),
    });
    if (res.ok) {
      setNotice('Операция проведена, баланс и задолженность обновлены.');
      setAmount('');
      setReceiptNo('');
      await load();
    }
  }

  if (mode === 'STUDENT') {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
              <Wallet className="h-6 w-6 text-etec-600" />
              Оплата и задолженности
            </h1>
            <p className="text-sm text-slate-600">
              Баланс обучающегося, статус стипендии и выписка платежей
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4 mr-1" />
            Выписка (печать)
          </Button>
        </div>

        {studentSelf ? (
          <>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="border-slate-200">
                <CardContent className="p-4">
                  <p className="text-xs text-slate-500">Форма обучения</p>
                  <p className="text-lg font-extrabold text-slate-900 mt-1">
                    {studentSelf.fundingType === 'STATE_GRANT'
                      ? `Грант (${studentSelf.fundingSource})`
                      : 'Платная основа'}
                  </p>
                </CardContent>
              </Card>
              <Card className="border-slate-200">
                <CardContent className="p-4">
                  <p className="text-xs text-slate-500">Начислено за год</p>
                  <p className="text-2xl font-extrabold text-slate-900 mt-1">
                    {studentSelf.tuitionFee.toLocaleString('ru-RU')} ₸
                  </p>
                </CardContent>
              </Card>
              <Card className="border-slate-200">
                <CardContent className="p-4">
                  <p className="text-xs text-slate-500">Оплачено</p>
                  <p className="text-2xl font-extrabold text-emerald-700 mt-1">
                    {studentSelf.tuitionPaid.toLocaleString('ru-RU')} ₸
                  </p>
                </CardContent>
              </Card>
              <Card
                className={
                  studentSelf.tuitionDebt > debtThreshold
                    ? 'border-red-300 bg-red-50/60'
                    : 'border-slate-200'
                }
              >
                <CardContent className="p-4">
                  <p className="text-xs text-slate-500">
                    {studentSelf.fundingType === 'STATE_GRANT'
                      ? 'Стипендия (в мес.)'
                      : 'Текущая задолженность'}
                  </p>
                  <p
                    className={`text-2xl font-extrabold mt-1 ${
                      studentSelf.tuitionDebt > debtThreshold
                        ? 'text-red-700'
                        : 'text-slate-900'
                    }`}
                  >
                    {studentSelf.fundingType === 'STATE_GRANT'
                      ? `${studentSelf.scholarshipAmount.toLocaleString('ru-RU')} ₸`
                      : `${studentSelf.tuitionDebt.toLocaleString('ru-RU')} ₸`}
                  </p>
                </CardContent>
              </Card>
            </div>

            <Card className="border-slate-200 overflow-hidden">
              <CardHeader className="pb-3 border-b">
                <CardTitle className="text-base">Выписка операций по лицевому счёту</CardTitle>
              </CardHeader>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 border-b text-xs text-slate-600">
                    <tr>
                      <th className="p-3 text-left">Дата</th>
                      <th className="p-3 text-left">Операция / Назначение</th>
                      <th className="p-3 text-center">Квитанция</th>
                      <th className="p-3 text-right">Сумма</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {(studentSelf.payments || []).length === 0 ? (
                      <tr>
                        <td colSpan={4} className="p-6 text-center text-slate-500 text-xs">
                          Операций по лицевому счёту пока нет.
                        </td>
                      </tr>
                    ) : (
                      (studentSelf.payments || []).map((p) => (
                        <tr key={p.id}>
                          <td className="p-3 text-xs text-slate-500">
                            {new Date(p.paidAt).toLocaleDateString('ru-RU')}
                          </td>
                          <td className="p-3 font-medium text-slate-900">{p.description}</td>
                          <td className="p-3 text-center font-mono text-xs">
                            {p.receiptNo || '—'}
                          </td>
                          <td
                            className={`p-3 text-right font-bold ${
                              p.direction === 'PAYMENT' ? 'text-emerald-700' : 'text-red-700'
                            }`}
                          >
                            {p.direction === 'PAYMENT' ? '+' : '−'}
                            {p.amount.toLocaleString('ru-RU')} ₸
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        ) : (
          <Card>
            <CardContent className="py-10 text-center text-slate-500">
              Профиль обучающегося не найден.
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  const groupNames = Array.from(new Set(students.map((s) => s.group.name))).sort((a, b) =>
    a.localeCompare(b, 'ru')
  );

  const filteredStudents = students.filter((s) => {
    if (filterMode === 'DEBTORS' && s.tuitionDebt <= debtThreshold) return false;
    if (filterMode === 'PAID' && s.fundingType !== 'PAID') return false;
    if (filterMode === 'GRANT' && s.fundingType !== 'STATE_GRANT') return false;
    if (filterMode === 'DISCOUNT' && !s.contingentMeta?.discountPercent) return false;
    if (filterGroup && s.group.name !== filterGroup) return false;
    const q = search.trim().toLowerCase();
    if (
      q &&
      !s.user.fullName.toLowerCase().includes(q) &&
      !s.user.iin.includes(q) &&
      !s.group.name.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const visibleStudents = filteredStudents.slice(0, visibleLimit);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <Wallet className="h-6 w-6 text-etec-600" />
          Оплата, задолженности и стипендии
        </h1>
        <p className="text-sm text-slate-600">
          Контроль задолженности платных групп (порог: &gt; {debtThreshold.toLocaleString('ru-RU')} ₸) и учёт поступлений
        </p>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Общий долг по колледжу</p>
            <p className="text-2xl font-extrabold text-red-700 mt-1">
              {totals.totalDebt.toLocaleString('ru-RU')} ₸
            </p>
          </CardContent>
        </Card>
        <Card className="border-red-200 bg-red-50/40">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-red-700">
              Должники &gt; {debtThreshold.toLocaleString('ru-RU')} ₸
            </p>
            <p className="text-2xl font-extrabold text-red-800 mt-1">
              {totals.debtorsAboveThreshold}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Всего оплачено</p>
            <p className="text-2xl font-extrabold text-emerald-700 mt-1">
              {totals.totalPaid.toLocaleString('ru-RU')} ₸
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200">
          <CardContent className="p-4">
            <p className="text-xs text-slate-500">Получатели стипендии (грант)</p>
            <p className="text-2xl font-extrabold text-etec-700 mt-1">
              {totals.scholarshipRecipients}
            </p>
          </CardContent>
        </Card>
      </div>

      {canEdit && (
        <Card className="border-slate-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Провести оплату или начисление</CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={submitOperation}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6"
            >
              <select
                value={targetStudentId}
                onChange={(e) => setTargetStudentId(e.target.value)}
                className="h-10 lg:col-span-2 rounded-lg border border-input bg-white px-3 text-sm"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.user.fullName} ({s.group.name}) — долг {s.tuitionDebt.toLocaleString('ru-RU')} ₸
                  </option>
                ))}
              </select>
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as 'PAYMENT' | 'CHARGE')}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="PAYMENT">Оплата (+)</option>
                <option value="CHARGE">Начисление (−)</option>
              </select>
              <Input
                type="text"
                inputMode="numeric"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Сумма, ₸"
                required
              />
              <Input
                value={receiptNo}
                onChange={(e) => setReceiptNo(e.target.value)}
                placeholder="№ квитанции"
              />
              <Button type="submit">
                <Plus className="h-4 w-4 mr-1" />
                Провести
              </Button>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Комментарий / Назначение"
                className="sm:col-span-2 lg:col-span-6"
                required
              />
            </form>
          </CardContent>
        </Card>
      )}

      <Card className="border-slate-200 overflow-hidden">
        <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3 border-b pb-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ['ALL', `Все (${students.length})`],
                ['DEBTORS', `Долг > ${debtThreshold.toLocaleString('ru-RU')} ₸ (${totals.debtorsAboveThreshold})`],
                ['PAID', 'Платное'],
                ['GRANT', 'Грант / Стипендии'],
                ['DISCOUNT', 'Со скидкой'],
              ] as const
            ).map(([key, lbl]) => (
              <Button
                key={key}
                size="sm"
                variant={filterMode === key ? 'default' : 'outline'}
                onClick={() => {
                  setFilterMode(key);
                  setVisibleLimit(60);
                }}
                className="h-8 text-xs"
              >
                {lbl}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterGroup}
              onChange={(e) => {
                setFilterGroup(e.target.value);
                setVisibleLimit(60);
              }}
              className="h-9 rounded-lg border border-input bg-white px-2.5 text-xs font-medium"
            >
              <option value="">Все группы ({groupNames.length})</option>
              {groupNames.map((gn) => (
                <option key={gn} value={gn}>
                  {gn}
                </option>
              ))}
            </select>
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setVisibleLimit(60);
              }}
              placeholder="Поиск по ФИО, ИИН, группе..."
              className="w-56 h-9"
            />
          </div>
        </CardHeader>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="p-3 text-left">Студент / Группа</th>
                <th className="p-3 text-center">Форма / Примечание</th>
                <th className="p-3 text-right">Стоимость</th>
                <th className="p-3 text-right">Оплачено</th>
                <th className="p-3 text-right">Задолженность</th>
                <th className="p-3 text-center">Стипендия</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {visibleStudents.map((s) => {
                const overThreshold = s.tuitionDebt > debtThreshold;
                const meta = s.contingentMeta;
                return (
                  <tr key={s.id} className={overThreshold ? 'bg-red-50/70' : ''}>
                    <td className="p-3">
                      <p className="font-bold text-slate-900">{s.user.fullName}</p>
                      <p className="text-xs text-slate-500">
                        {s.group.name} • ИИН: {s.user.iin}
                        {s.status && s.status !== 'ACTIVE'
                          ? ` • ${labelStudentStatus(s.status)}`
                          : ''}
                      </p>
                    </td>
                    <td className="p-3 text-center">
                      <div className="flex flex-wrap items-center justify-center gap-1">
                        <Badge variant={s.fundingType === 'STATE_GRANT' ? 'default' : 'secondary'}>
                          {labelFundingType(s.fundingSource || s.fundingType)}
                        </Badge>
                        {meta?.discountPercent && (
                          <Badge variant="success">Скидка {meta.discountPercent}%</Badge>
                        )}
                        {meta?.paymentStatus === 'NOTICE_SENT' && (
                          <Badge variant="destructive">Уведомление</Badge>
                        )}
                      </div>
                      {(() => {
                        const cleanNote = sanitizePaymentNote(meta?.paymentNote);
                        if (!cleanNote) return null;
                        if (
                          meta?.paymentStatus === 'NOTICE_SENT' &&
                          /^уведомление$/i.test(cleanNote)
                        ) {
                          return null;
                        }
                        return (
                          <p className="text-[10px] text-slate-500 mt-0.5">{cleanNote}</p>
                        );
                      })()}
                    </td>
                    <td className="p-3 text-right text-xs">
                      {s.tuitionFee.toLocaleString('ru-RU')} ₸
                    </td>
                    <td className="p-3 text-right text-xs font-semibold text-emerald-700">
                      {s.tuitionPaid.toLocaleString('ru-RU')} ₸
                    </td>
                    <td className="p-3 text-right">
                      {overThreshold ? (
                        <Badge variant="destructive" className="gap-1">
                          <AlertTriangle className="h-3 w-3" />
                          {s.tuitionDebt.toLocaleString('ru-RU')} ₸
                        </Badge>
                      ) : (
                        <span className="text-xs font-semibold text-slate-600">
                          {s.tuitionDebt.toLocaleString('ru-RU')} ₸
                        </span>
                      )}
                    </td>
                    <td className="p-3 text-center text-xs">
                      {s.scholarshipAssigned ? (
                        <div>
                          <span className="font-semibold text-emerald-700">
                            {s.scholarshipAmount.toLocaleString('ru-RU')} ₸
                          </span>
                          {meta?.stipendTier && (
                            <p className="text-[10px] text-emerald-600">{meta.stipendTier}</p>
                          )}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {filteredStudents.length > visibleLimit && (
          <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 flex items-center justify-between text-xs text-slate-600">
            <span>
              Показано {visibleStudents.length} из {filteredStudents.length}
            </span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setVisibleLimit((prev) => prev + 60)}
            >
              Показать ещё 60
            </Button>
          </div>
        )}
      </Card>

      {payments.length > 0 && (
        <Card className="border-slate-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Последние финансовые операции</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {payments.slice(0, 8).map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 text-xs"
              >
                <div>
                  <p className="font-bold text-slate-900">
                    {p.student?.user.fullName} ({p.student?.group.name}) — {p.description}
                  </p>
                  <p className="text-slate-500">
                    {new Date(p.paidAt).toLocaleDateString('ru-RU')} • Квитанция:{' '}
                    {p.receiptNo || '—'}
                  </p>
                </div>
                <span
                  className={`font-extrabold ${
                    p.direction === 'PAYMENT' ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {p.direction === 'PAYMENT' ? '+' : '−'}
                  {p.amount.toLocaleString('ru-RU')} ₸
                </span>
              </div>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
