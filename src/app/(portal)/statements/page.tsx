'use client';

import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Save,
  Send,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface StatementListItem {
  id: string;
  number: string;
  type: 'EXAM' | 'CREDIT';
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED';
  examDate: string | null;
  stream: {
    id: string;
    code: string;
    semester: number;
    academicYear: string;
    subject: { code: string; nameRu: string };
    group: { id: string; name: string };
    teacher: { fullName: string };
  };
  _count: { rows: number };
}

interface StatementRowItem {
  id: string;
  admissionRating: number | null;
  ticketNumber: string | null;
  writtenScore: number | null;
  oralScore: number | null;
  examTotalScore: number | null;
  ro1: number | null;
  ro2: number | null;
  ro3: number | null;
  ro4: number | null;
  ro5: number | null;
  roAvg: number | null;
  creditScore: number | null;
  finalScore: number | null;
  letter: string | null;
  gpa: number | null;
  traditional: string | null;
  blockedByDebt: boolean;
  student: {
    id: string;
    fundingType: string;
    tuitionDebt: number;
    user: { fullName: string; iin: string };
  };
}

interface StatementDetail {
  id: string;
  number: string;
  type: 'EXAM' | 'CREDIT';
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED';
  examDate: string | null;
  writtenStart: string | null;
  writtenEnd: string | null;
  oralStart: string | null;
  oralEnd: string | null;
  stream: {
    code: string;
    semester: number;
    academicYear: string;
    subject: { code: string; nameRu: string };
    group: { name: string; course: number; specialty: { code: string; nameRu: string } };
    teacher: { fullName: string };
  };
  rows: StatementRowItem[];
}

interface SummaryData {
  academicYear: string;
  group: { id: string; name: string; course: number };
  semester: number;
  subjects: Array<{
    streamId: string;
    subjectCode: string;
    subjectName: string;
    hoursTotal: number;
    controlFormLabel: string;
  }>;
  students: Array<{
    index: number;
    studentId: string;
    fullName: string;
    fundingType: 'STATE_GRANT' | 'PAID';
    fundingSource: string;
    tuitionDebt: number;
    scoresByStream: Record<string, { score: number | null; letter: string | null; trad5: number | null }>;
    evaluation: {
      tier: string;
      labelRu: string;
      count5: number;
      count4: number;
      count3: number;
      passPercent: number;
      qualityPercent: number;
      avgScore: number | null;
      debtAlert: boolean;
    };
  }>;
  stats: {
    totalStudents: number;
    enhancedCount: number;
    standardCount: number;
    lostCount: number;
    paidDebtCount: number;
    debtThreshold: number;
  };
}

function tierRowClass(tier: string) {
  if (tier === 'ENHANCED') return 'bg-emerald-50/90';
  if (tier === 'LOST') return 'bg-amber-100/80';
  if (tier === 'PAID_DEBT') return 'bg-red-50/90';
  if (tier === 'PAID_OK') return 'bg-slate-50/50';
  return 'bg-white';
}

export default function StatementsPage() {
  const [role, setRole] = React.useState('');
  const [statements, setStatements] = React.useState<StatementListItem[]>([]);
  const [streams, setStreams] = React.useState<
    Array<{ id: string; code: string; subject: { nameRu: string }; group: { name: string } }>
  >([]);
  const [groups, setGroups] = React.useState<Array<{ id: string; name: string; course: number }>>([]);
  const [debtThreshold, setDebtThreshold] = React.useState(100000);
  const [debtHardBlock, setDebtHardBlock] = React.useState(false);

  const [newStreamId, setNewStreamId] = React.useState('');
  const [newType, setNewType] = React.useState<'EXAM' | 'CREDIT'>('EXAM');

  const [selectedStmt, setSelectedStmt] = React.useState<StatementDetail | null>(null);
  const [editRows, setEditRows] = React.useState<StatementRowItem[]>([]);
  const [saving, setSaving] = React.useState(false);

  // Summary tab state
  const [sumGroupId, setSumGroupId] = React.useState('');
  const [sumSemester, setSumSemester] = React.useState(1);
  const [summary, setSummary] = React.useState<SummaryData | null>(null);

  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const loadList = React.useCallback(async () => {
    const res = await fetch('/api/statements', { cache: 'no-store' });
    if (!res.ok) return;
    const j = await res.json();
    setRole(j.role || '');
    setStatements(j.statements || []);
    setStreams(j.streams || []);
    setGroups(j.groups || []);
    setDebtThreshold(j.debtThreshold || 100000);
    setDebtHardBlock(Boolean(j.debtHardBlock));
    if (!newStreamId && j.streams?.[0]) setNewStreamId(j.streams[0].id);
    if (!sumGroupId && j.groups?.[0]) setSumGroupId(j.groups[0].id);
  }, [newStreamId, sumGroupId]);

  React.useEffect(() => {
    void loadList();
  }, [loadList]);

  const loadSummary = React.useCallback(async (gId: string, sem: number) => {
    if (!gId) return;
    const res = await fetch(`/api/statements/summary?groupId=${gId}&semester=${sem}`, {
      cache: 'no-store',
    });
    if (res.ok) {
      setSummary(await res.json());
    }
  }, []);

  React.useEffect(() => {
    if (sumGroupId) void loadSummary(sumGroupId, sumSemester);
  }, [sumGroupId, sumSemester, loadSummary]);

  async function openStatement(id: string) {
    setError('');
    setNotice('');
    const res = await fetch(`/api/statements?id=${id}`, { cache: 'no-store' });
    if (res.ok) {
      const j = await res.json();
      setSelectedStmt(j.statement);
      setEditRows(j.statement.rows || []);
    }
  }

  async function createOrSyncStatement(e: React.FormEvent) {
    e.preventDefault();
    if (!newStreamId) return;
    setError('');
    setNotice('');
    const res = await fetch('/api/statements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ streamId: newStreamId, type: newType }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка создания ведомости');
      return;
    }
    setNotice('Ведомость синхронизирована с журналом.');
    await loadList();
    if (j.statementId) await openStatement(j.statementId);
  }

  function updateCell(rowId: string, field: keyof StatementRowItem, raw: string) {
    setEditRows((prev) =>
      prev.map((r) => {
        if (r.id !== rowId) return r;
        if (field === 'ticketNumber') return { ...r, ticketNumber: raw };
        const num = raw.trim() === '' ? null : Math.max(0, Math.min(100, Number(raw)));
        return { ...r, [field]: Number.isNaN(num as number) ? null : num };
      })
    );
  }

  async function submitAction(action: 'SAVE_ROWS' | 'SUBMIT' | 'APPROVE' | 'REOPEN') {
    if (!selectedStmt) return;
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const res = await fetch('/api/statements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          statementId: selectedStmt.id,
          action,
          rows:
            action === 'SAVE_ROWS' || action === 'SUBMIT'
              ? editRows.map((r) => ({
                  id: r.id,
                  ticketNumber: r.ticketNumber,
                  writtenScore: r.writtenScore,
                  oralScore: r.oralScore,
                  examTotalScore: r.examTotalScore,
                  ro1: r.ro1,
                  ro2: r.ro2,
                  ro3: r.ro3,
                  ro4: r.ro4,
                  ro5: r.ro5,
                  creditScore: r.creditScore,
                }))
              : undefined,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка сохранения');
        return;
      }
      setNotice(
        action === 'APPROVE'
          ? 'Ведомость утверждена Офис-регистратором.'
          : action === 'SUBMIT'
          ? 'Ведомость сдана на проверку Офис-регистратору.'
          : action === 'REOPEN'
          ? 'Ведомость возвращена в черновик.'
          : 'Данные ведомости сохранены и пересчитаны.'
      );
      await loadList();
      await openStatement(selectedStmt.id);
      if (sumGroupId) await loadSummary(sumGroupId, sumSemester);
    } finally {
      setSaving(false);
    }
  }

  const canCreate = ['TEACHER', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(role);
  const canApprove = ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(role);
  const canEditRows =
    canCreate &&
    selectedStmt &&
    (selectedStmt.status !== 'APPROVED' || role === 'ADMIN');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="h-6 w-6 text-etec-600" />
            Ведомости (Приказ МОН РК №130) и Сводная ведомость
          </h1>
          <p className="text-sm text-slate-600">
            Экзаменационная и зачётная (ОН 1–5) ведомости в связке с Журналом, автосборка Сводной ведомости, расчёт стипендий и контроль долга &gt; {debtThreshold.toLocaleString('ru-RU')} ₸
          </p>
        </div>
        {debtHardBlock && (
          <Badge variant="destructive" className="text-xs">
            Включена жёсткая блокировка экзамена при долге &gt; {debtThreshold.toLocaleString('ru-RU')} ₸
          </Badge>
        )}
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

      <Tabs defaultValue="sheets">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="sheets">
            Экзаменационные и зачётные ведомости ({statements.length})
          </TabsTrigger>
          <TabsTrigger value="summary">
            Сводная ведомость группы + Стипендии и долги
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: EXAM & CREDIT STATEMENTS */}
        <TabsContent value="sheets" className="space-y-4">
          {canCreate && (
            <Card className="border-slate-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Создать или синхронизировать ведомость из Журнала
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={createOrSyncStatement}
                  className="flex flex-wrap items-center gap-3"
                >
                  <select
                    value={newStreamId}
                    onChange={(e) => setNewStreamId(e.target.value)}
                    className="h-10 flex-1 min-w-[240px] rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    {streams.map((s) => (
                      <option key={s.id} value={s.id}>
                        [{s.group.name}] {s.subject.nameRu} ({s.code})
                      </option>
                    ))}
                  </select>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as 'EXAM' | 'CREDIT')}
                    className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    <option value="EXAM">Экзаменационная (Приказ №130)</option>
                    <option value="CREDIT">Зачётная / ОН 1–5 (Приказ №130)</option>
                  </select>
                  <Button type="submit">
                    <Plus className="h-4 w-4 mr-1" />
                    Сформировать / Синхронизировать
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {statements.map((st) => (
              <Card
                key={st.id}
                onClick={() => openStatement(st.id)}
                className={`cursor-pointer transition border ${
                  selectedStmt?.id === st.id
                    ? 'border-etec-500 ring-2 ring-etec-100'
                    : 'border-slate-200 hover:border-etec-300'
                }`}
              >
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant="outline" className="font-mono text-xs">
                      {st.number}
                    </Badge>
                    <Badge
                      variant={
                        st.status === 'APPROVED'
                          ? 'success'
                          : st.status === 'SUBMITTED'
                          ? 'default'
                          : 'secondary'
                      }
                    >
                      {st.status === 'APPROVED'
                        ? 'Утверждена'
                        : st.status === 'SUBMITTED'
                        ? 'Сдана'
                        : 'Черновик'}
                    </Badge>
                  </div>
                  <p className="font-bold text-sm text-slate-900 line-clamp-1">
                    {st.stream.subject.nameRu}
                  </p>
                  <p className="text-xs text-slate-600">
                    Группа: <strong>{st.stream.group.name}</strong> •{' '}
                    {st.type === 'EXAM' ? 'Экзаменационная' : 'Зачётная (ОН 1–5)'}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Преподаватель: {st.stream.teacher.fullName} • Строк: {st._count.rows}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>

          {selectedStmt && (
            <Card className="border-etec-200">
              <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <CardTitle className="text-base">
                    {selectedStmt.type === 'EXAM'
                      ? 'Экзаменационная ведомость'
                      : 'Зачётная ведомость (ОН 1–5)'}{' '}
                    № {selectedStmt.number} — {selectedStmt.stream.group.name}
                  </CardTitle>
                  <p className="text-xs text-slate-500 mt-1">
                    [{selectedStmt.stream.subject.code}] {selectedStmt.stream.subject.nameRu} •{' '}
                    {selectedStmt.stream.teacher.fullName}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/statements/export?statementId=${selectedStmt.id}&format=xlsx`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    <Download className="h-3.5 w-3.5" />
                    XLSX (Приказ №130)
                  </a>
                  <a
                    href={`/api/statements/export?statementId=${selectedStmt.id}&format=pdf`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    PDF
                  </a>
                  {canEditRows && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={saving}
                        onClick={() => submitAction('SAVE_ROWS')}
                      >
                        <Save className="h-3.5 w-3.5 mr-1" />
                        Сохранить
                      </Button>
                      <Button
                        size="sm"
                        disabled={saving}
                        onClick={() => submitAction('SUBMIT')}
                      >
                        <Send className="h-3.5 w-3.5 mr-1" />
                        Сдать ведомость
                      </Button>
                    </>
                  )}
                  {canApprove && selectedStmt.status !== 'APPROVED' && (
                    <Button
                      size="sm"
                      variant="default"
                      className="bg-emerald-600 hover:bg-emerald-700"
                      disabled={saving}
                      onClick={() => submitAction('APPROVE')}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                      Утвердить
                    </Button>
                  )}
                  {canApprove && selectedStmt.status === 'APPROVED' && (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={saving}
                      onClick={() => submitAction('REOPEN')}
                    >
                      <RefreshCw className="h-3.5 w-3.5 mr-1" />
                      Вернуть в черновик
                    </Button>
                  )}
                </div>
              </CardHeader>

              <CardContent className="p-0 overflow-x-auto">
                {selectedStmt.type === 'EXAM' ? (
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b text-slate-600">
                      <tr>
                        <th className="p-2.5 text-left">№</th>
                        <th className="p-2.5 text-left">ФИО обучающегося</th>
                        <th className="p-2.5 text-center">РД (из Журнала)</th>
                        <th className="p-2.5 text-center">№ билета</th>
                        <th className="p-2.5 text-center">Письменно</th>
                        <th className="p-2.5 text-center">Устно</th>
                        <th className="p-2.5 text-center">Итого балл</th>
                        <th className="p-2.5 text-center">Буква / GPA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {editRows.map((r, i) => (
                        <tr
                          key={r.id}
                          className={r.blockedByDebt ? 'bg-red-50/70' : ''}
                        >
                          <td className="p-2.5">{i + 1}</td>
                          <td className="p-2.5">
                            <p className="font-bold text-slate-900">{r.student.user.fullName}</p>
                            {r.blockedByDebt && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-700">
                                <AlertTriangle className="h-3 w-3" />
                                Финансовый долг: {r.student.tuitionDebt.toLocaleString('ru-RU')} ₸
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 text-center font-bold">
                            {r.admissionRating !== null ? r.admissionRating.toFixed(1) : '—'}
                          </td>
                          <td className="p-2.5 text-center">
                            <Input
                              value={r.ticketNumber ?? ''}
                              disabled={!canEditRows}
                              onChange={(e) => updateCell(r.id, 'ticketNumber', e.target.value)}
                              className="h-8 w-20 mx-auto text-center text-xs"
                              placeholder="Б-01"
                            />
                          </td>
                          <td className="p-2.5 text-center">
                            <Input
                              type="number"
                              min={0}
                              max={100}
                              value={r.writtenScore ?? ''}
                              disabled={!canEditRows}
                              onChange={(e) => updateCell(r.id, 'writtenScore', e.target.value)}
                              className="h-8 w-20 mx-auto text-center text-xs"
                            />
                          </td>
                          <td className="p-2.5 text-center">
                            <Input
                              type="number"
                              min={0}
                              max={100}
                              value={r.oralScore ?? ''}
                              disabled={!canEditRows}
                              onChange={(e) => updateCell(r.id, 'oralScore', e.target.value)}
                              className="h-8 w-20 mx-auto text-center text-xs"
                            />
                          </td>
                          <td className="p-2.5 text-center font-extrabold text-etec-700">
                            {r.finalScore !== null ? r.finalScore.toFixed(1) : '—'}
                          </td>
                          <td className="p-2.5 text-center font-bold">
                            {r.letter ? `${r.letter} (${r.gpa?.toFixed(2)})` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b text-slate-600">
                      <tr>
                        <th className="p-2 text-left">№</th>
                        <th className="p-2 text-left">ФИО обучающегося</th>
                        <th className="p-2 text-center">ОН 1</th>
                        <th className="p-2 text-center">ОН 2</th>
                        <th className="p-2 text-center">ОН 3</th>
                        <th className="p-2 text-center">ОН 4</th>
                        <th className="p-2 text-center">ОН 5</th>
                        <th className="p-2 text-center">Сред.</th>
                        <th className="p-2 text-center">Зачёт</th>
                        <th className="p-2 text-center">Итог</th>
                        <th className="p-2 text-center">Буква / Трад.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {editRows.map((r, i) => (
                        <tr
                          key={r.id}
                          className={r.blockedByDebt ? 'bg-red-50/70' : ''}
                        >
                          <td className="p-2">{i + 1}</td>
                          <td className="p-2">
                            <p className="font-bold text-slate-900">{r.student.user.fullName}</p>
                            {r.blockedByDebt && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-700">
                                <AlertTriangle className="h-3 w-3" />
                                Долг: {r.student.tuitionDebt.toLocaleString('ru-RU')} ₸
                              </span>
                            )}
                          </td>
                          {(['ro1', 'ro2', 'ro3', 'ro4', 'ro5'] as const).map((field) => (
                            <td key={field} className="p-1.5 text-center">
                              <Input
                                type="number"
                                min={0}
                                max={100}
                                value={r[field] ?? ''}
                                disabled={!canEditRows}
                                onChange={(e) => updateCell(r.id, field, e.target.value)}
                                className="h-8 w-14 mx-auto text-center text-xs px-1"
                              />
                            </td>
                          ))}
                          <td className="p-2 text-center font-semibold">
                            {r.roAvg !== null ? r.roAvg.toFixed(1) : '—'}
                          </td>
                          <td className="p-1.5 text-center">
                            <Input
                              type="number"
                              min={0}
                              max={100}
                              value={r.creditScore ?? ''}
                              disabled={!canEditRows}
                              onChange={(e) => updateCell(r.id, 'creditScore', e.target.value)}
                              className="h-8 w-16 mx-auto text-center text-xs px-1"
                            />
                          </td>
                          <td className="p-2 text-center font-extrabold text-etec-700">
                            {r.finalScore !== null ? r.finalScore.toFixed(1) : '—'}
                          </td>
                          <td className="p-2 text-center font-semibold">
                            {r.letter ? `${r.letter} • ${r.traditional ?? ''}` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* TAB 2: GROUP SUMMARY SHEET WITH SCHOLARSHIPS & DEBTS */}
        <TabsContent value="summary" className="space-y-4">
          <Card className="border-slate-200">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={sumGroupId}
                  onChange={(e) => setSumGroupId(e.target.value)}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm font-semibold"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      Группа {g.name} ({g.course} курс)
                    </option>
                  ))}
                </select>
                <select
                  value={sumSemester}
                  onChange={(e) => setSumSemester(Number(e.target.value))}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                >
                  <option value={1}>1 семестр</option>
                  <option value={2}>2 семестр</option>
                </select>
              </div>
              {sumGroupId && (
                <a
                  href={`/api/statements/summary?groupId=${sumGroupId}&semester=${sumSemester}&format=xlsx`}
                  className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-etec-600 px-4 text-xs font-bold text-white hover:bg-etec-700"
                >
                  <Download className="h-4 w-4" />
                  Скачать Сводную ведомость (.xlsx)
                </a>
              )}
            </CardContent>
          </Card>

          {summary && (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                  <p className="text-xs font-semibold text-emerald-800">
                    Повышенная стипендия (все «5»)
                  </p>
                  <p className="text-2xl font-extrabold text-emerald-900 mt-1">
                    {summary.stats.enhancedCount}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-xs font-semibold text-slate-600">
                    Обычная стипендия (без «3»)
                  </p>
                  <p className="text-2xl font-extrabold text-slate-900 mt-1">
                    {summary.stats.standardCount}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-300 bg-amber-100/70 p-3">
                  <p className="text-xs font-semibold text-amber-900">
                    Лишение стипендии (есть «3» / долг)
                  </p>
                  <p className="text-2xl font-extrabold text-amber-950 mt-1">
                    {summary.stats.lostCount}
                  </p>
                </div>
                <div className="rounded-xl border border-red-200 bg-red-50 p-3">
                  <p className="text-xs font-semibold text-red-800">
                    Платники с долгом &gt; {summary.stats.debtThreshold.toLocaleString('ru-RU')} ₸
                  </p>
                  <p className="text-2xl font-extrabold text-red-900 mt-1">
                    {summary.stats.paidDebtCount}
                  </p>
                </div>
              </div>

              <Card className="border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b text-slate-700">
                      <tr>
                        <th className="p-2.5 text-left">№</th>
                        <th className="p-2.5 text-left min-w-[180px]">Білім алушының Т.А.Ә.</th>
                        {summary.subjects.map((sub) => (
                          <th key={sub.streamId} className="p-2 text-center min-w-[95px]">
                            <p className="font-bold line-clamp-2">{sub.subjectName}</p>
                            <p className="text-[10px] text-slate-400 font-normal">
                              {sub.hoursTotal}ч • {sub.controlFormLabel}
                            </p>
                          </th>
                        ))}
                        <th className="p-2 text-center bg-orange-50/70">&quot;5&quot;</th>
                        <th className="p-2 text-center bg-orange-50/70">&quot;4&quot;</th>
                        <th className="p-2 text-center bg-orange-50/70">&quot;3&quot;</th>
                        <th className="p-2 text-center bg-amber-50/70">% Үлгер.</th>
                        <th className="p-2 text-center bg-amber-50/70">% Сапа</th>
                        <th className="p-2 text-center bg-amber-50/70">Ср. балл</th>
                        <th className="p-2.5 text-left min-w-[180px]">Стипендия / Оплата</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {summary.students.map((st) => (
                        <tr key={st.studentId} className={tierRowClass(st.evaluation.tier)}>
                          <td className="p-2.5">{st.index}</td>
                          <td className="p-2.5 font-bold text-slate-900">{st.fullName}</td>
                          {summary.subjects.map((sub) => {
                            const sc = st.scoresByStream[sub.streamId];
                            return (
                              <td key={sub.streamId} className="p-2 text-center font-semibold">
                                {sc && sc.score !== null ? (
                                  <span>
                                    {Math.round(sc.score)}{' '}
                                    <span className="text-slate-500">({sc.trad5})</span>
                                  </span>
                                ) : (
                                  '—'
                                )}
                              </td>
                            );
                          })}
                          <td className="p-2 text-center font-bold">{st.evaluation.count5}</td>
                          <td className="p-2 text-center font-bold">{st.evaluation.count4}</td>
                          <td className="p-2 text-center font-bold">{st.evaluation.count3}</td>
                          <td className="p-2 text-center">{st.evaluation.passPercent}%</td>
                          <td className="p-2 text-center">{st.evaluation.qualityPercent}%</td>
                          <td className="p-2 text-center font-bold">
                            {st.evaluation.avgScore ?? '—'}
                          </td>
                          <td className="p-2.5 font-bold text-xs">{st.evaluation.labelRu}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}
