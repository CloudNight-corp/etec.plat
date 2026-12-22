'use client';

import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import * as React from 'react';
import {
  AddStudentToStatementModal,
  AllGroupsModal,
  buildAcademicYearOptions,
  CreateManualStatementModal,
  type GroupOption,
  shiftAcademicYear,
  type TeacherOption,
} from '@/components/statement-editor-modals';
import { StatementRoPanel } from '@/components/statement-ro-panel';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { ResolvedStatementOutcomes } from '@/lib/rup-outcomes';

type SummaryPeriod = 'SEM1' | 'SEM2' | 'YEAR_1' | 'YEARS_3' | 'YEARS_4' | 'ALL';

const PERIOD_OPTIONS: Array<{ value: SummaryPeriod; label: string }> = [
  { value: 'SEM1', label: '1 семестр' },
  { value: 'SEM2', label: '2 семестр' },
  { value: 'YEAR_1', label: 'За 1 учебный год' },
  { value: 'YEARS_3', label: 'За 3 года обучения' },
  { value: 'YEARS_4', label: 'За 4 года обучения' },
  { value: 'ALL', label: 'За весь период обучения' },
];

interface StatementListItem {
  id: string;
  number: string;
  type: 'EXAM' | 'CREDIT';
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED';
  examDate: string | null;
  deadline: string | null;
  filledRowsCount: number;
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

interface StreamItem {
  id: string;
  code: string;
  semester: number;
  academicYear: string;
  subject: { nameRu: string };
  group: { id: string; name: string };
  creditDeadline: string | null;
  examDeadline: string | null;
  hasCreditStatement: boolean;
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
  totalDurationMinutes: number | null;
  stream: {
    id: string;
    code: string;
    semester: number;
    academicYear: string;
    subject: { id: string; code: string; nameRu: string; hoursTotal?: number };
    group: { id: string; name: string; course: number; specialty: { code: string; nameRu: string } };
    teacher: { id: string; fullName: string };
  };
  rows: StatementRowItem[];
}

interface SummaryData {
  academicYear: string;
  period: SummaryPeriod;
  periodLabel: string;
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
    scoresByStream: Record<
      string,
      { score: number | null; letter: string | null; trad5: number | null }
    >;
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

interface AccessRequestItem {
  id: string;
  requestNumber: string;
  period: SummaryPeriod;
  periodLabel: string;
  reason: string | null;
  status: 'NEW' | 'IN_PROGRESS' | 'READY' | 'REJECTED';
  resultNote: string | null;
  handlerName: string | null;
  createdAt: string;
  completedAt: string | null;
  student?: {
    id: string;
    fullName: string;
    iin: string;
    groupId: string;
    groupName: string;
  };
}

function tierRowClass(tier: string) {
  if (tier === 'ENHANCED') return 'bg-emerald-50/90';
  if (tier === 'LOST') return 'bg-amber-100/80';
  if (tier === 'PAID_DEBT') return 'bg-red-50/90';
  if (tier === 'PAID_OK') return 'bg-slate-50/50';
  return 'bg-white';
}

function formatDeadlineBadge(iso: string | null) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const diffDays = Math.ceil((d.getTime() - Date.now()) / (24 * 3600 * 1000));
  const formatted = d.toLocaleDateString('ru-RU');
  if (diffDays < 0) {
    return { label: `Дедлайн истёк (${formatted})`, variant: 'destructive' as const };
  }
  if (diffDays <= 5) {
    return { label: `Дедлайн: ${formatted} (${diffDays} дн.)`, variant: 'warning' as const };
  }
  return { label: `Дедлайн: ${formatted}`, variant: 'outline' as const };
}

function SummaryMatrixView({
  summary,
  downloadUrl,
}: {
  summary: SummaryData;
  downloadUrl: string;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <div>
          <p className="text-sm font-bold text-slate-900">
            Сводная ведомость — Группа {summary.group.name} ({summary.group.course} курс)
          </p>
          <p className="text-xs text-slate-500">
            Период: <strong>{summary.periodLabel}</strong> • Учебный год: {summary.academicYear} • Дисциплин: {summary.subjects.length}
          </p>
        </div>
        <a
          href={downloadUrl}
          className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-etec-600 px-4 text-xs font-bold text-white hover:bg-etec-700 transition"
        >
          <Download className="h-4 w-4" />
          Скачать Сводную ведомость (.xlsx)
        </a>
      </div>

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
                <th className="p-2 text-center bg-[#FBE3D6]/70">&quot;5&quot;</th>
                <th className="p-2 text-center bg-[#FBE3D6]/70">&quot;4&quot;</th>
                <th className="p-2 text-center bg-[#FBE3D6]/70">&quot;3&quot;</th>
                <th className="p-2 text-center bg-[#DCEAF7]/80">% Үлгер.</th>
                <th className="p-2 text-center bg-[#DCEAF7]/80">% Сапа</th>
                <th className="p-2 text-center bg-[#DCEAF7]/80">Ср. балл</th>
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
    </div>
  );
}

export default function StatementsPage() {
  const [role, setRole] = React.useState('');
  const [loadingInit, setLoadingInit] = React.useState(true);

  // Staff statements state
  const [statements, setStatements] = React.useState<StatementListItem[]>([]);
  const [streams, setStreams] = React.useState<StreamItem[]>([]);
  const [groups, setGroups] = React.useState<GroupOption[]>([]);
  const [teachers, setTeachers] = React.useState<TeacherOption[]>([]);
  const [debtThreshold, setDebtThreshold] = React.useState(100000);
  const [debtHardBlock, setDebtHardBlock] = React.useState(false);
  const [deadlines, setDeadlines] = React.useState<{
    creditDefault: string | null;
    examDefault: string | null;
  }>({ creditDefault: null, examDefault: null });

  // Filters & Manual Statement Editor modals (Registrar & Dept Head)
  const [filterYear, setFilterYear] = React.useState<string>('ALL');
  const [filterGroupId, setFilterGroupId] = React.useState<string>('');
  const [showAllGroupsModal, setShowAllGroupsModal] = React.useState(false);
  const [showManualCreator, setShowManualCreator] = React.useState(false);
  const [showAddStudentModal, setShowAddStudentModal] = React.useState(false);
  const [showMetaEditor, setShowMetaEditor] = React.useState(false);
  const [metaSubjectName, setMetaSubjectName] = React.useState('');
  const [metaYear, setMetaYear] = React.useState('2026-2027');
  const [metaSemester, setMetaSemester] = React.useState<1 | 2>(1);
  const [metaGroupId, setMetaGroupId] = React.useState('');
  const [metaTeacherId, setMetaTeacherId] = React.useState('');
  const [metaNumber, setMetaNumber] = React.useState('');

  // Create form (Step 1 CREDIT default!)
  const [newStreamId, setNewStreamId] = React.useState('');
  const [newType, setNewType] = React.useState<'CREDIT' | 'EXAM'>('CREDIT');

  // Dept Head deadlines form
  const [dlStreamId, setDlStreamId] = React.useState('ALL');
  const [dlCredit, setDlCredit] = React.useState('');
  const [dlExam, setDlExam] = React.useState('');
  const [dlSaving, setDlSaving] = React.useState(false);

  // Statement editor state
  const [selectedStmt, setSelectedStmt] = React.useState<StatementDetail | null>(null);
  const [selectedOutcomes, setSelectedOutcomes] = React.useState<ResolvedStatementOutcomes | null>(null);
  const [selectedDeadline, setSelectedDeadline] = React.useState<string | null>(null);
  const [editRows, setEditRows] = React.useState<StatementRowItem[]>([]);
  const [editExamDate, setEditExamDate] = React.useState('');
  const [editWrittenStart, setEditWrittenStart] = React.useState('');
  const [editWrittenEnd, setEditWrittenEnd] = React.useState('');
  const [editOralStart, setEditOralStart] = React.useState('');
  const [editOralEnd, setEditOralEnd] = React.useState('');
  const [saving, setSaving] = React.useState(false);

  // Summary generator state (on-demand!)
  const [sumGroupId, setSumGroupId] = React.useState('');
  const [sumPeriod, setSumPeriod] = React.useState<SummaryPeriod>('YEAR_1');
  const [summary, setSummary] = React.useState<SummaryData | null>(null);
  const [generatingSummary, setGeneratingSummary] = React.useState(false);

  // Student access request state & Registrar queue
  const [studentGroup, setStudentGroup] = React.useState<{
    id: string;
    name: string;
    course: number;
  } | null>(null);
  const [accessRequests, setAccessRequests] = React.useState<AccessRequestItem[]>([]);
  const [reqPeriod, setReqPeriod] = React.useState<SummaryPeriod>('YEAR_1');
  const [reqReason, setReqReason] = React.useState('');
  const [reqSubmitting, setReqSubmitting] = React.useState(false);

  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const loadAccessRequests = React.useCallback(async () => {
    const res = await fetch('/api/statements/access', { cache: 'no-store' });
    if (!res.ok) return;
    const j = await res.json();
    setAccessRequests(j.requests || []);
    if (j.group) setStudentGroup(j.group);
  }, []);

  const loadList = React.useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      if (!silent) setLoadingInit(true);
      try {
        const meRes = await fetch('/api/auth/me', { cache: 'no-store' });
        const meJson = meRes.ok ? await meRes.json() : null;
        const activeRole = meJson?.user?.role || '';
        setRole(activeRole);

        if (activeRole === 'STUDENT') {
          await loadAccessRequests();
          return;
        }

        const res = await fetch('/api/statements', { cache: 'no-store' });
        if (res.ok) {
          const j = await res.json();
          setStatements(j.statements || []);
          setStreams(j.streams || []);
          setGroups(j.groups || []);
          setTeachers(j.teachers || []);
          setDebtThreshold(j.debtThreshold || 100000);
          setDebtHardBlock(Boolean(j.debtHardBlock));
          const dls = j.deadlines || { creditDefault: null, examDefault: null };
          setDeadlines(dls);
          setDlCredit((prev) => prev || (dls.creditDefault ? dls.creditDefault.slice(0, 10) : ''));
          setDlExam((prev) => prev || (dls.examDefault ? dls.examDefault.slice(0, 10) : ''));
          if (!newStreamId && j.streams?.[0]) setNewStreamId(j.streams[0].id);
          if (!sumGroupId && j.groups?.[0]) setSumGroupId(j.groups[0].id);
        }

        if (['REGISTRAR', 'ADMIN', 'DEPT_HEAD', 'DIRECTOR'].includes(activeRole)) {
          await loadAccessRequests();
        }
      } finally {
        if (!silent) setLoadingInit(false);
      }
    },
    [loadAccessRequests, newStreamId, sumGroupId]
  );

  React.useEffect(() => {
    void loadList();
  }, [loadList]);

  async function generateSummary(targetGroupId: string, period: SummaryPeriod) {
    if (!targetGroupId) return;
    setError('');
    setGeneratingSummary(true);
    try {
      const res = await fetch(
        `/api/statements/summary?groupId=${encodeURIComponent(
          targetGroupId
        )}&period=${encodeURIComponent(period)}`,
        { cache: 'no-store' }
      );
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось сформировать сводную ведомость');
        setSummary(null);
        return;
      }
      setSummary(j);
    } finally {
      setGeneratingSummary(false);
    }
  }

  async function openStatement(id: string, options?: { keepNotice?: boolean }) {
    setError('');
    if (!options?.keepNotice) setNotice('');
    const res = await fetch(`/api/statements?id=${id}`, { cache: 'no-store' });
    if (res.ok) {
      const j = await res.json();
      setSelectedStmt(j.statement);
      setSelectedOutcomes(j.linkedOutcomes || null);
      setSelectedDeadline(j.deadline || null);
      setEditRows(j.statement.rows || []);
      setEditExamDate(j.statement.examDate ? j.statement.examDate.slice(0, 10) : '');
      setEditWrittenStart(j.statement.writtenStart || '');
      setEditWrittenEnd(j.statement.writtenEnd || '');
      setEditOralStart(j.statement.oralStart || '');
      setEditOralEnd(j.statement.oralEnd || '');
      setMetaSubjectName(j.statement.stream?.subject?.nameRu || '');
      setMetaYear(j.statement.stream?.academicYear || '2026-2027');
      setMetaSemester((j.statement.stream?.semester === 2 ? 2 : 1) as 1 | 2);
      setMetaGroupId(j.statement.stream?.group?.id || '');
      setMetaTeacherId(j.statement.stream?.teacher?.id || '');
      setMetaNumber(j.statement.number || '');
    }
  }

  async function saveStatementMeta(e: React.FormEvent) {
    e.preventDefault();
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
          action: 'UPDATE_META',
          subjectName: metaSubjectName.trim(),
          academicYear: metaYear,
          semester: metaSemester,
          groupId: metaGroupId || undefined,
          teacherId: metaTeacherId || undefined,
          statementNumber: metaNumber.trim() || undefined,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось обновить реквизиты');
        return;
      }
      setShowMetaEditor(false);
      setNotice('Реквизиты ведомости (предмет, год, группа, преподаватель) обновлены.');
      await loadList({ silent: true });
      await openStatement(selectedStmt.id, { keepNotice: true });
    } finally {
      setSaving(false);
    }
  }

  async function removeStudentRow(rowId: string, fullName: string) {
    if (!selectedStmt) return;
    setError('');
    setNotice('');
    const savedY = typeof window !== 'undefined' ? window.scrollY : 0;
    const res = await fetch('/api/statements', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        statementId: selectedStmt.id,
        action: 'REMOVE_STUDENT_ROW',
        rowId,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Не удалось убрать студента');
      return;
    }
    setNotice(`Студент ${fullName} убран из ведомости.`);
    await loadList({ silent: true });
    await openStatement(selectedStmt.id, { keepNotice: true });
    if (typeof window !== 'undefined') {
      requestAnimationFrame(() => window.scrollTo({ top: savedY, behavior: 'instant' as ScrollBehavior }));
    }
  }

  async function deleteSelectedStatement() {
    if (!selectedStmt) return;
    if (!window.confirm(`Удалить ведомость № ${selectedStmt.number} (${selectedStmt.stream.subject.nameRu})?`)) {
      return;
    }
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const res = await fetch('/api/statements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          statementId: selectedStmt.id,
          action: 'DELETE_STATEMENT',
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось удалить ведомость');
        return;
      }
      setSelectedStmt(null);
      setShowMetaEditor(false);
      setNotice('Ведомость удалена.');
      await loadList({ silent: true });
    } finally {
      setSaving(false);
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
    setNotice(
      newType === 'CREDIT'
        ? 'Зачётная ведомость (Шаг 1) сформирована. Заполните оценки и скачайте Excel.'
        : 'Экзаменационная ведомость (Шаг 2) сформирована с учётом рейтинга допуска.'
    );
    await loadList();
    if (j.statementId) await openStatement(j.statementId);
  }

  async function saveDeadlines(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setDlSaving(true);
    try {
      const res = await fetch('/api/statements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'SET_DEADLINES',
          applyAllStreams: dlStreamId === 'ALL',
          streamId: dlStreamId === 'ALL' ? undefined : dlStreamId,
          creditDeadline: dlCredit || null,
          examDeadline: dlExam || null,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось сохранить дедлайны');
        return;
      }
      setNotice('Дедлайны Зачётной и Экзаменационной ведомостей сохранены, преподаватели уведомлены.');
      await loadList();
    } finally {
      setDlSaving(false);
    }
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
    const savedY = typeof window !== 'undefined' ? window.scrollY : 0;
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
          examDate: editExamDate || undefined,
          writtenStart: editWrittenStart || undefined,
          writtenEnd: editWrittenEnd || undefined,
          oralStart: editOralStart || undefined,
          oralEnd: editOralEnd || undefined,
          rows:
            action === 'SAVE_ROWS' || action === 'SUBMIT'
              ? editRows.map((r) => ({
                  id: r.id,
                  admissionRating: r.admissionRating,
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
          ? 'Ведомость утверждена.'
          : action === 'SUBMIT'
          ? 'Ведомость сдана на проверку Офис-регистратору.'
          : action === 'REOPEN'
          ? 'Ведомость возвращена в черновик.'
          : 'Данные ведомости сохранены и пересчитаны. Теперь можно скачать заполненный Excel!'
      );
      await loadList({ silent: true });
      await openStatement(selectedStmt.id, { keepNotice: true });
      if (typeof window !== 'undefined') {
        requestAnimationFrame(() => window.scrollTo({ top: savedY, behavior: 'instant' as ScrollBehavior }));
      }
    } finally {
      setSaving(false);
    }
  }

  async function requestStudentAccess(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    setReqSubmitting(true);
    try {
      const res = await fetch('/api/statements/access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ period: reqPeriod, reason: reqReason }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось отправить запрос');
        return;
      }
      setReqReason('');
      setNotice(
        'Запрос отправлен Офис-регистратору. После одобрения вы сможете просмотреть и скачать Сводную ведомость здесь.'
      );
      await loadAccessRequests();
    } finally {
      setReqSubmitting(false);
    }
  }

  async function decideAccessRequest(id: string, decision: 'APPROVE' | 'REJECT') {
    setError('');
    setNotice('');
    const res = await fetch('/api/statements/access', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, decision }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка обработки запроса');
      return;
    }
    setNotice(
      decision === 'APPROVE'
        ? 'Доступ к Сводной ведомости одобрен, студенту отправлено уведомление.'
        : 'Запрос студента отклонён.'
    );
    await loadAccessRequests();
  }

  if (loadingInit) {
    return (
      <div className="py-16 text-center text-sm text-slate-500">
        Загрузка модуля ведомостей...
      </div>
    );
  }

  // =========================================================================
  // STUDENT VIEW — Access Request to Registrar for Summary Statement
  // =========================================================================
  if (role === 'STUDENT') {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <FileSpreadsheet className="h-6 w-6 text-etec-600" />
            Сводная ведомость (доступ по запросу)
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Для просмотра и скачивания сводной ведомости вашей группы{' '}
            {studentGroup ? <strong>{studentGroup.name}</strong> : ''} необходимо отправить запрос Офис-регистратору и дождаться одобрения.
          </p>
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

        <Card className="border-etec-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-etec-600" />
              Запросить доступ у Офис-регистратора
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={requestStudentAccess}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
            >
              <select
                value={reqPeriod}
                onChange={(e) => setReqPeriod(e.target.value as SummaryPeriod)}
                className="h-10 rounded-xl border border-input bg-white px-3 text-sm font-semibold"
              >
                {PERIOD_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
              <Input
                value={reqReason}
                onChange={(e) => setReqReason(e.target.value)}
                placeholder="Комментарий (необязательно: для сверки оценок / стипендии)"
                className="lg:col-span-2 bg-white"
              />
              <Button type="submit" disabled={reqSubmitting}>
                <Send className="h-4 w-4" />
                {reqSubmitting ? 'Отправка...' : 'Запросить доступ'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="border-slate-200 overflow-hidden">
          <CardHeader className="pb-3 border-b border-slate-100">
            <CardTitle className="text-base">Мои запросы на доступ к Сводной ведомости</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            {accessRequests.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <Lock className="h-8 w-8 text-slate-300 mx-auto" />
                <p className="text-sm font-semibold text-slate-700">
                  Доступ к сводной ведомости пока не открыт
                </p>
                <p className="text-xs text-slate-500">
                  Выберите нужный период выше и нажмите «Запросить доступ».
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {accessRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono text-xs font-bold text-slate-500">
                          {req.requestNumber}
                        </span>
                        <span className="font-bold text-sm text-slate-900">
                          {req.periodLabel}
                        </span>
                        <Badge
                          variant={
                            req.status === 'READY'
                              ? 'success'
                              : req.status === 'REJECTED'
                              ? 'destructive'
                              : 'warning'
                          }
                        >
                          {req.status === 'READY'
                            ? 'Доступ одобрен'
                            : req.status === 'REJECTED'
                            ? 'Отклонено'
                            : 'Ожидает Офис-регистратора'}
                        </Badge>
                      </div>
                      {req.resultNote && (
                        <p className="text-xs text-slate-600">{req.resultNote}</p>
                      )}
                      <p className="text-[11px] text-slate-400">
                        Запрос от {new Date(req.createdAt).toLocaleString('ru-RU')}
                      </p>
                    </div>

                    {req.status === 'READY' && studentGroup && (
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={generatingSummary}
                          onClick={() => void generateSummary(studentGroup.id, req.period)}
                        >
                          <Eye className="h-4 w-4 text-etec-600" />
                          Посмотреть ведомость
                        </Button>
                        <Button size="sm" asChild>
                          <a
                            href={`/api/statements/summary?groupId=${encodeURIComponent(
                              studentGroup.id
                            )}&period=${encodeURIComponent(req.period)}&format=xlsx`}
                          >
                            <Download className="h-4 w-4" />
                            Скачать Excel
                          </a>
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {summary && studentGroup && (
          <SummaryMatrixView
            summary={summary}
            downloadUrl={`/api/statements/summary?groupId=${encodeURIComponent(
              studentGroup.id
            )}&period=${encodeURIComponent(summary.period)}&format=xlsx`}
          />
        )}
      </div>
    );
  }

  // =========================================================================
  // DISPATCHER VIEW — Ведомость учёта часов по преподавателям (TZ 5.3)
  // =========================================================================
  if (role === 'DISPATCHER') {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
              <FileSpreadsheet className="h-6 w-6 text-[#EA580C]" />
              Ведомость учёта часов преподавателей
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
              Формируется по фактическому расписанию для преподавателей, у которых есть часы в сетке.
            </p>
          </div>
          <Button asChild size="sm">
            <a href="/workload-audit">Открыть вычитку и выгрузить ведомость</a>
          </Button>
        </div>

        <Card className="border-slate-200">
          <CardContent className="p-5 text-sm text-slate-600 space-y-2">
            <p>
              Детальная таблица учёта часов по дням недели, итогам за неделю и за месяц с выгрузкой в Excel/CSV доступна в модуле{' '}
              <a href="/workload-audit" className="font-semibold text-[#EA580C] underline">
                «Вычитка преподавателей»
              </a>
              .
            </p>
            <p className="text-xs text-slate-500">
              Примечание: форма справки учёта часов по индивидуальному шаблону колледжа будет подключена после утверждения бланка.
            </p>
          </CardContent>
        </Card>
      </div>
    );
  }

  // =========================================================================
  // STAFF VIEW — Role-specific Statements (TZ 5.1, 5.2, 5.4, 5.5, 6.1)
  // =========================================================================
  const canUseManualEditor = ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(role);
  const canCreate = ['TEACHER', 'CURATOR', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(role);
  const canFill = ['TEACHER', 'CURATOR', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(role);
  const canApprove = ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(role);
  const canSetDeadlines = ['DEPT_HEAD', 'ADMIN'].includes(role);
  const canApproveAccess = ['REGISTRAR', 'ADMIN'].includes(role);

  const selectedStreamObj = streams.find((s) => s.id === newStreamId);
  const examBlockedForStream =
    !canUseManualEditor &&
    newType === 'EXAM' &&
    selectedStreamObj &&
    !selectedStreamObj.hasCreditStatement;

  const canEditRows =
    canFill &&
    selectedStmt &&
    (selectedStmt.status !== 'APPROVED' || role === 'ADMIN');

  const pendingAccessCount = accessRequests.filter((r) => r.status === 'NEW').length;

  const allYearOptions = Array.from(
    new Set([
      ...buildAcademicYearOptions(2026),
      ...statements.map((s) => s.stream.academicYear),
      ...(filterYear !== 'ALL' ? [filterYear] : []),
    ])
  ).sort();

  const activeFilterGroup = groups.find((g) => g.id === filterGroupId) || null;

  const filteredStatements = statements.filter((st) => {
    if (filterYear !== 'ALL' && st.stream.academicYear !== filterYear) return false;
    if (filterGroupId && st.stream.group.id !== filterGroupId) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
            <FileSpreadsheet className="h-6 w-6 text-[#EA580C]" />
            {role === 'DIRECTOR' ? 'Утверждённые ведомости' : 'Ведомости'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            {role === 'DIRECTOR'
              ? 'Утверждённые зачётные и экзаменационные ведомости колледжа (режим просмотра)'
              : role === 'TEACHER'
              ? 'Формирование, заполнение и выгрузка зачётных, экзаменационных и сводных ведомостей по вашим предметам'
              : 'Зачётные, экзаменационные и сводные ведомости по учебным группам с выгрузкой PDF / XLSX'}
          </p>
        </div>
        {debtHardBlock && (
          <Badge variant="destructive" className="text-xs">
            Блокировка экзамена при долге &gt; {debtThreshold.toLocaleString('ru-RU')} ₸
          </Badge>
        )}
      </div>

      {/* Dept Head Deadlines Management Panel */}
      {canSetDeadlines && (
        <Card className="border-amber-200/80 bg-amber-50/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-etec-600" />
              Управление дедлайнами ведомостей (Зав. отделением)
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={saveDeadlines}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end"
            >
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Область применения</label>
                <select
                  value={dlStreamId}
                  onChange={(e) => setDlStreamId(e.target.value)}
                  className="h-10 w-full rounded-xl border border-input bg-white px-3 text-sm"
                >
                  <option value="ALL">Все потоки колледжа</option>
                  {streams.map((s) => (
                    <option key={s.id} value={s.id}>
                      [{s.group.name}] {s.subject.nameRu}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">
                  1. Дедлайн Зачётной ведомости
                </label>
                <Input
                  type="date"
                  value={dlCredit}
                  onChange={(e) => setDlCredit(e.target.value)}
                  className="bg-white"
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">
                  2. Дедлайн Экзаменационной ведомости
                </label>
                <Input
                  type="date"
                  value={dlExam}
                  onChange={(e) => setDlExam(e.target.value)}
                  className="bg-white"
                  required
                />
              </div>
              <Button type="submit" disabled={dlSaving}>
                <Save className="h-4 w-4" />
                {dlSaving ? 'Сохранение...' : 'Установить дедлайны'}
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3.5 text-sm font-semibold text-red-700">
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
          <span>{error}</span>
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
            1–2. Зачётные и Экзаменационные ({statements.length})
          </TabsTrigger>
          <TabsTrigger value="summary">
            3. Сводная ведомость (1 год / 3–4 года)
          </TabsTrigger>
          {['REGISTRAR', 'ADMIN', 'DEPT_HEAD', 'DIRECTOR'].includes(role) && (
            <TabsTrigger value="access" className="gap-1.5">
              Запросы студентов на доступ
              {pendingAccessCount > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1.5 text-[10px] font-black text-white">
                  {pendingAccessCount}
                </span>
              )}
            </TabsTrigger>
          )}
        </TabsList>

        {/* TAB 1: MANUAL STATEMENTS (1. CREDIT -> 2. EXAM) + FULL EDITOR */}
        <TabsContent value="sheets" className="space-y-4">
          {/* Statement Editor Filter & Quick-Actions Bar (Year -1/+1, All Groups, Create Manual Statement) */}
          <Card className="border-slate-200 bg-slate-50/50">
            <CardContent className="p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {/* Academic Year switcher (-1 year / +1 year) */}
                <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5">
                  <button
                    type="button"
                    title="Год назад"
                    onClick={() =>
                      setFilterYear((y) =>
                        y === 'ALL' ? '2025-2026' : shiftAcademicYear(y, -1)
                      )
                    }
                    className="inline-flex h-8 items-center gap-0.5 rounded-lg px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Год назад
                  </button>
                  <select
                    value={filterYear}
                    onChange={(e) => setFilterYear(e.target.value)}
                    className="h-8 bg-transparent px-2 text-xs font-extrabold text-[#182840] focus:outline-none"
                  >
                    <option value="ALL">Все учебные годы</option>
                    {allYearOptions.map((y) => (
                      <option key={y} value={y}>
                        {y} уч. год
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    title="Год вперёд"
                    onClick={() =>
                      setFilterYear((y) =>
                        y === 'ALL' ? '2027-2028' : shiftAcademicYear(y, 1)
                      )
                    }
                    className="inline-flex h-8 items-center gap-0.5 rounded-lg px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                  >
                    Год вперёд
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* All Groups button */}
                <Button
                  type="button"
                  size="sm"
                  variant={filterGroupId ? 'default' : 'outline'}
                  className="h-9"
                  onClick={() => setShowAllGroupsModal(true)}
                >
                  <Users className="h-4 w-4 mr-1.5" />
                  {activeFilterGroup
                    ? `Группа: ${activeFilterGroup.name}`
                    : `Все группы (${groups.length})`}
                </Button>
                {filterGroupId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-9 text-xs text-slate-500"
                    onClick={() => setFilterGroupId('')}
                  >
                    Сбросить группу
                  </Button>
                )}
              </div>

              {canUseManualEditor && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setShowManualCreator(true)}
                  className="h-9 bg-[#EA580C] hover:bg-[#D95B16] text-white font-bold shadow-xs"
                >
                  <FilePlus2 className="h-4 w-4 mr-1.5" />
                  Создать ведомость вручную (любой год)
                </Button>
              )}
            </CardContent>
          </Card>

          {canCreate && (
            <Card className="border-slate-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">
                  Создать / заполнить ведомость по учебному потоку (Шаг 1: Зачётная → Шаг 2: Экзаменационная)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <form
                  onSubmit={createOrSyncStatement}
                  className="flex flex-wrap items-center gap-3"
                >
                  <select
                    value={newStreamId}
                    onChange={(e) => setNewStreamId(e.target.value)}
                    className="h-10 flex-1 min-w-[240px] rounded-xl border border-input bg-white px-3 text-sm"
                  >
                    {streams
                      .filter((s) => !filterGroupId || s.group.id === filterGroupId)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          [{s.group.name}] {s.subject.nameRu} ({s.academicYear}, {s.semester} сем.){' '}
                          {s.hasCreditStatement ? '✓ Зачётная есть' : '• Нужна Зачётная'}
                        </option>
                      ))}
                  </select>
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as 'CREDIT' | 'EXAM')}
                    className="h-10 rounded-xl border border-input bg-white px-3 text-sm font-semibold"
                  >
                    <option value="CREDIT">1. Зачётная ведомость (ОН 1–5) — сначала</option>
                    <option value="EXAM">2. Экзаменационная ведомость — после зачётной</option>
                  </select>
                  <Button type="submit" disabled={Boolean(examBlockedForStream)}>
                    <Plus className="h-4 w-4 mr-1" />
                    Сформировать / Открыть
                  </Button>
                </form>

                {examBlockedForStream && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    <span className="flex items-center gap-2 font-medium">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                      По выбранному потоку ещё не заполнена <strong>Зачётная ведомость (Шаг 1)</strong>. Сначала создайте и заполните её, затем откроется Экзаменационная ведомость.
                    </span>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs shrink-0"
                      onClick={() => setNewType('CREDIT')}
                    >
                      Выбрать Зачётную
                      <ArrowRight className="h-3 w-3" />
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {filteredStatements.length === 0 ? (
            <Card className="border-dashed border-slate-300 bg-slate-50/50">
              <CardContent className="py-10 text-center space-y-2.5">
                <p className="text-sm font-semibold text-slate-600">
                  За выбранный период{activeFilterGroup ? ` и группу ${activeFilterGroup.name}` : ''} ведомостей пока нет.
                </p>
                {canUseManualEditor && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => setShowManualCreator(true)}
                    className="bg-[#EA580C] hover:bg-[#D95B16] text-white"
                  >
                    <FilePlus2 className="h-4 w-4 mr-1.5" />
                    Создать ведомость вручную за {filterYear === 'ALL' ? 'любой год' : filterYear}
                  </Button>
                )}
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {filteredStatements.map((st) => {
                const dl = formatDeadlineBadge(st.deadline);
                return (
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
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge
                            variant={st.type === 'CREDIT' ? 'secondary' : 'outline'}
                            className="text-[10px] font-bold"
                          >
                            {st.type === 'CREDIT' ? 'Шаг 1 • Зачётная' : 'Шаг 2 • Экзамен'}
                          </Badge>
                          <Badge variant="outline" className="text-[10px] font-semibold bg-slate-50">
                            {st.stream.academicYear} • {st.stream.semester} сем.
                          </Badge>
                        </div>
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
                        Группа: <strong>{st.stream.group.name}</strong> • № {st.number} • Заполнено:{' '}
                        <strong>
                          {st.filledRowsCount}/{st._count.rows}
                        </strong>
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Преподаватель: {st.stream.teacher.fullName}
                      </p>
                      {dl && (
                        <div className="pt-1">
                          <Badge variant={dl.variant} className="text-[10px]">
                            {dl.label}
                          </Badge>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}

          {selectedStmt && (
            <Card className="border-etec-200">
              <CardHeader className="flex flex-wrap flex-row items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant={selectedStmt.type === 'CREDIT' ? 'secondary' : 'outline'}>
                      {selectedStmt.type === 'CREDIT'
                        ? 'Шаг 1 • Зачётная ведомость (ОН 1–5)'
                        : 'Шаг 2 • Экзаменационная ведомость'}
                    </Badge>
                    <Badge variant="outline" className="bg-slate-50 font-bold">
                      {selectedStmt.stream.academicYear} • {selectedStmt.stream.semester} семестр
                    </Badge>
                    {selectedDeadline && (
                      <Badge
                        variant={formatDeadlineBadge(selectedDeadline)?.variant || 'outline'}
                      >
                        {formatDeadlineBadge(selectedDeadline)?.label}
                      </Badge>
                    )}
                  </div>
                  <CardTitle className="text-base mt-1.5">
                    № {selectedStmt.number} — Группа {selectedStmt.stream.group.name}
                  </CardTitle>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {selectedStmt.stream.subject.nameRu} •{' '}
                    {selectedStmt.stream.teacher.fullName}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {canUseManualEditor && canEditRows && (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-etec-300 text-etec-700 hover:bg-etec-50"
                        onClick={() => setShowAddStudentModal(true)}
                      >
                        <UserPlus className="h-3.5 w-3.5 mr-1" />
                        Добавить студента
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setShowMetaEditor((v) => !v)}
                      >
                        <Pencil className="h-3.5 w-3.5 mr-1" />
                        Реквизиты
                      </Button>
                    </>
                  )}
                  <a
                    href={`/api/statements/export?statementId=${selectedStmt.id}&format=xlsx`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Скачать Excel (образец №130)
                  </a>
                  <a
                    href={`/api/statements/export?statementId=${selectedStmt.id}&format=pdf`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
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
                  {canUseManualEditor && (selectedStmt.status !== 'APPROVED' || role === 'ADMIN') && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      disabled={saving}
                      onClick={() => void deleteSelectedStatement()}
                      title="Удалить ведомость"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </CardHeader>

              {/* Inline Metadata Editor (Manual Subject Name, Year -1/+1, Semester, Group, Teacher, Number) */}
              {canUseManualEditor && canEditRows && showMetaEditor && (
                <form
                  onSubmit={saveStatementMeta}
                  className="border-b border-etec-200 bg-etec-50/40 px-5 py-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-extrabold text-[#182840]">
                      Редактирование реквизитов ведомости (предмет, год, группа, преподаватель)
                    </p>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Название предмета (вручную)
                      </label>
                      <Input
                        value={metaSubjectName}
                        onChange={(e) => setMetaSubjectName(e.target.value)}
                        className="h-9 bg-white text-xs font-semibold"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Номер ведомости
                      </label>
                      <Input
                        value={metaNumber}
                        onChange={(e) => setMetaNumber(e.target.value)}
                        className="h-9 bg-white text-xs font-mono"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Учебный год (-1 / +1 год)
                      </label>
                      <div className="flex items-center gap-1">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-9 px-2"
                          onClick={() => setMetaYear((y) => shiftAcademicYear(y, -1))}
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </Button>
                        <select
                          value={metaYear}
                          onChange={(e) => setMetaYear(e.target.value)}
                          className="h-9 flex-1 rounded-lg border border-input bg-white px-2 text-xs font-bold"
                        >
                          {Array.from(new Set([...allYearOptions, metaYear]))
                            .sort()
                            .map((y) => (
                              <option key={y} value={y}>
                                {y}
                              </option>
                            ))}
                        </select>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-9 px-2"
                          onClick={() => setMetaYear((y) => shiftAcademicYear(y, 1))}
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Семестр
                        </label>
                        <select
                          value={metaSemester}
                          onChange={(e) => setMetaSemester(Number(e.target.value) as 1 | 2)}
                          className="h-9 w-full rounded-lg border border-input bg-white px-2 text-xs font-semibold"
                        >
                          <option value={1}>1 семестр</option>
                          <option value={2}>2 семестр</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                          Группа
                        </label>
                        <select
                          value={metaGroupId}
                          onChange={(e) => setMetaGroupId(e.target.value)}
                          className="h-9 w-full rounded-lg border border-input bg-white px-2 text-xs font-semibold"
                        >
                          {groups.map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                        Преподаватель
                      </label>
                      <select
                        value={metaTeacherId}
                        onChange={(e) => setMetaTeacherId(e.target.value)}
                        className="h-9 w-full rounded-lg border border-input bg-white px-2 text-xs"
                      >
                        {teachers.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setShowMetaEditor(false)}
                    >
                      Отмена
                    </Button>
                    <Button type="submit" size="sm" disabled={saving}>
                      <Save className="h-3.5 w-3.5 mr-1" />
                      Применить реквизиты
                    </Button>
                  </div>
                </form>
              )}

              {/* Metadata inputs (Exam / Credit Date & Exam Time slots for Excel template) */}
              {canEditRows && (
                <div className="border-b border-slate-100 bg-slate-50/60 px-5 py-3 flex flex-wrap items-end gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-slate-500">
                      {selectedStmt.type === 'CREDIT' ? 'Дата проведения зачёта' : 'Дата экзамена'}
                    </label>
                    <Input
                      type="date"
                      value={editExamDate}
                      onChange={(e) => setEditExamDate(e.target.value)}
                      className="h-8 w-40 bg-white text-xs"
                    />
                  </div>
                  {selectedStmt.type === 'EXAM' && (
                    <>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-500">
                          Письменно (с – до)
                        </label>
                        <div className="flex items-center gap-1">
                          <Input
                            type="time"
                            value={editWrittenStart}
                            onChange={(e) => setEditWrittenStart(e.target.value)}
                            className="h-8 w-28 bg-white text-xs"
                          />
                          <Input
                            type="time"
                            value={editWrittenEnd}
                            onChange={(e) => setEditWrittenEnd(e.target.value)}
                            className="h-8 w-28 bg-white text-xs"
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-slate-500">
                          Устно (с – до)
                        </label>
                        <div className="flex items-center gap-1">
                          <Input
                            type="time"
                            value={editOralStart}
                            onChange={(e) => setEditOralStart(e.target.value)}
                            className="h-8 w-28 bg-white text-xs"
                          />
                          <Input
                            type="time"
                            value={editOralEnd}
                            onChange={(e) => setEditOralEnd(e.target.value)}
                            className="h-8 w-28 bg-white text-xs"
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* RUP Module & Learning Outcomes (РО / ОН) Linking Bar for Credit Statements */}
              {selectedStmt.type === 'CREDIT' && (
                <StatementRoPanel
                  statementId={selectedStmt.id}
                  resolved={selectedOutcomes}
                  canEdit={Boolean(canEditRows)}
                  onUpdated={async (msg) => {
                    setNotice(msg);
                    await openStatement(selectedStmt.id, { keepNotice: true });
                  }}
                />
              )}

              <CardContent className="p-0 overflow-x-auto">
                {editRows.length === 0 ? (
                  <div className="py-10 text-center space-y-2.5">
                    <p className="text-sm text-slate-500">В этой ведомости пока нет студентов.</p>
                    {canUseManualEditor && canEditRows && (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setShowAddStudentModal(true)}
                      >
                        <UserPlus className="h-4 w-4 mr-1.5" />
                        Добавить студента
                      </Button>
                    )}
                  </div>
                ) : selectedStmt.type === 'EXAM' ? (
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b text-slate-600">
                      <tr>
                        <th className="p-2.5 text-left">№</th>
                        <th className="p-2.5 text-left">ФИО обучающегося</th>
                        <th className="p-2.5 text-center">РД (из Зачётной / вручную)</th>
                        <th className="p-2.5 text-center">№ билета</th>
                        <th className="p-2.5 text-center">Письменно</th>
                        <th className="p-2.5 text-center">Устно</th>
                        <th className="p-2.5 text-center">Итого балл</th>
                        <th className="p-2.5 text-center">Буква / GPA</th>
                        {canUseManualEditor && canEditRows && (
                          <th className="p-2.5 text-center w-12">Убрать</th>
                        )}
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
                            {canUseManualEditor && canEditRows ? (
                              <Input
                                type="number"
                                min={0}
                                max={100}
                                step={0.5}
                                value={r.admissionRating ?? ''}
                                onChange={(e) =>
                                  updateCell(r.id, 'admissionRating', e.target.value)
                                }
                                className="h-8 w-20 mx-auto text-center text-xs"
                                placeholder="РД"
                              />
                            ) : r.admissionRating !== null ? (
                              r.admissionRating.toFixed(1)
                            ) : (
                              '—'
                            )}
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
                          {canUseManualEditor && canEditRows && (
                            <td className="p-2 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  void removeStudentRow(r.id, r.student.user.fullName)
                                }
                                title="Убрать студента из ведомости"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          )}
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
                        {[0, 1, 2, 3, 4].map((idx) => {
                          const lo = selectedOutcomes?.activeOutcomes?.[idx];
                          const hasLinked = (selectedOutcomes?.activeOutcomes?.length || 0) > 0;
                          const isInactive = hasLinked && !lo;
                          return (
                            <th
                              key={idx}
                              title={
                                lo
                                  ? `${lo.code} / ${lo.codeKk}: ${lo.titleRu}${lo.titleKk && lo.titleKk !== lo.titleRu ? `\n${lo.titleKk}` : ''}`
                                  : `Результат обучения ${idx + 1}`
                              }
                              className={`p-2 text-center ${
                                lo
                                  ? 'bg-orange-50/70 text-[#182840]'
                                  : isInactive
                                  ? 'text-slate-400 font-normal'
                                  : ''
                              }`}
                            >
                              {lo ? (
                                <div className="leading-tight">
                                  <span className="block font-extrabold text-[#182840]">
                                    {lo.code}
                                  </span>
                                  <span className="block text-[9px] font-medium text-slate-500">
                                    {lo.codeKk}
                                  </span>
                                </div>
                              ) : (
                                `ОН ${idx + 1}`
                              )}
                            </th>
                          );
                        })}
                        <th className="p-2 text-center">Сред.</th>
                        <th className="p-2 text-center">Зачёт</th>
                        <th className="p-2 text-center">Итог</th>
                        <th className="p-2 text-center">Буква / Трад.</th>
                        {canUseManualEditor && canEditRows && (
                          <th className="p-2 text-center w-12">Убрать</th>
                        )}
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
                          {(['ro1', 'ro2', 'ro3', 'ro4', 'ro5'] as const).map((field, idx) => {
                            const lo = selectedOutcomes?.activeOutcomes?.[idx];
                            const hasLinked = (selectedOutcomes?.activeOutcomes?.length || 0) > 0;
                            const isInactive = hasLinked && !lo;
                            return (
                              <td
                                key={field}
                                className={`p-1.5 text-center ${isInactive ? 'bg-slate-50/60' : ''}`}
                                title={lo ? `${lo.code}: ${lo.titleRu}` : undefined}
                              >
                                <Input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={r[field] ?? ''}
                                  disabled={!canEditRows}
                                  onChange={(e) => updateCell(r.id, field, e.target.value)}
                                  placeholder={lo ? lo.code.replace(/^РО\s*/, '') : ''}
                                  className={`h-8 w-14 mx-auto text-center text-xs px-1 ${
                                    isInactive ? 'opacity-50' : ''
                                  }`}
                                />
                              </td>
                            );
                          })}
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
                          {canUseManualEditor && canEditRows && (
                            <td className="p-2 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  void removeStudentRow(r.id, r.student.user.fullName)
                                }
                                title="Убрать студента из ведомости"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* TAB 2: ON-DEMAND AUTOMATIC SUMMARY STATEMENT (1 YEAR / 3-4 YEARS) */}
        <TabsContent value="summary" className="space-y-4">
          <Card className="border-slate-200">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-etec-600" />
                Генерация Сводной ведомости по запросу (на основе Зачётной и Экзаменационной)
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={sumGroupId}
                  onChange={(e) => setSumGroupId(e.target.value)}
                  className="h-10 rounded-xl border border-input bg-white px-3 text-sm font-semibold"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      Группа {g.name} ({g.course} курс)
                    </option>
                  ))}
                </select>
                <select
                  value={sumPeriod}
                  onChange={(e) => setSumPeriod(e.target.value as SummaryPeriod)}
                  className="h-10 rounded-xl border border-input bg-white px-3 text-sm font-semibold"
                >
                  {PERIOD_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  disabled={!sumGroupId || generatingSummary}
                  onClick={() => void generateSummary(sumGroupId, sumPeriod)}
                >
                  <Sparkles className="h-4 w-4" />
                  {generatingSummary
                    ? 'Формирование...'
                    : 'Сгенерировать сводную ведомость'}
                </Button>
              </div>
            </CardContent>
          </Card>

          {!summary ? (
            <Card className="border-dashed border-slate-300 bg-slate-50/50">
              <CardContent className="py-12 text-center space-y-2">
                <FileSpreadsheet className="h-9 w-9 text-slate-300 mx-auto" />
                <p className="text-sm font-bold text-slate-700">
                  Выберите группу и период (семестр, 1 год, 3 года или 4 года)
                </p>
                <p className="text-xs text-slate-500">
                  Нажмите «Сгенерировать сводную ведомость» — система автоматически соберёт оценки из Зачётных и Экзаменационных ведомостей и подготовит Excel-файл по образцу ЕТЭК.
                </p>
              </CardContent>
            </Card>
          ) : (
            <SummaryMatrixView
              summary={summary}
              downloadUrl={`/api/statements/summary?groupId=${encodeURIComponent(
                summary.group.id
              )}&period=${encodeURIComponent(summary.period)}&format=xlsx`}
            />
          )}
        </TabsContent>

        {/* TAB 3: REGISTRAR APPROVAL QUEUE FOR STUDENT SUMMARY ACCESS */}
        {['REGISTRAR', 'ADMIN', 'DEPT_HEAD', 'DIRECTOR'].includes(role) && (
          <TabsContent value="access" className="space-y-4">
            <Card className="border-slate-200 overflow-hidden">
              <CardHeader className="border-b border-slate-100 pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-etec-600" />
                  Запросы студентов на просмотр и скачивание Сводной ведомости
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {accessRequests.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">
                    Запросов от студентов на доступ к Сводной ведомости пока нет.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {accessRequests.map((req) => (
                      <div
                        key={req.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-bold text-slate-500">
                              {req.requestNumber}
                            </span>
                            <span className="font-bold text-sm text-slate-900">
                              {req.student?.fullName}
                            </span>
                            <Badge variant="outline">{req.student?.groupName}</Badge>
                            <Badge
                              variant={
                                req.status === 'READY'
                                  ? 'success'
                                  : req.status === 'REJECTED'
                                  ? 'destructive'
                                  : 'warning'
                              }
                            >
                              {req.status === 'READY'
                                ? 'Одобрено'
                                : req.status === 'REJECTED'
                                ? 'Отклонено'
                                : 'Ожидает решения'}
                            </Badge>
                          </div>
                          <p className="text-xs text-slate-700">
                            Период: <strong>{req.periodLabel}</strong>
                            {req.reason ? ` • Причина: ${req.reason}` : ''}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            ИИН: {req.student?.iin} • Подано:{' '}
                            {new Date(req.createdAt).toLocaleString('ru-RU')}
                          </p>
                        </div>

                        {canApproveAccess && req.status === 'NEW' && (
                          <div className="flex items-center gap-2 shrink-0">
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700"
                              onClick={() => void decideAccessRequest(req.id, 'APPROVE')}
                            >
                              <CheckCircle2 className="h-4 w-4" />
                              Одобрить доступ
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="text-red-600 border-red-200 hover:bg-red-50"
                              onClick={() => void decideAccessRequest(req.id, 'REJECT')}
                            >
                              <XCircle className="h-4 w-4" />
                              Отклонить
                            </Button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>

      {/* Modals: All Groups Picker, Manual Statement Creator, Add Student to Statement */}
      <AllGroupsModal
        open={showAllGroupsModal}
        onClose={() => setShowAllGroupsModal(false)}
        groups={groups}
        selectedGroupId={filterGroupId}
        onSelectGroup={(gId) => {
          setFilterGroupId(gId);
          if (gId) {
            const firstMatch = streams.find((s) => s.group.id === gId);
            if (firstMatch) setNewStreamId(firstMatch.id);
          }
        }}
      />

      {canUseManualEditor && (
        <CreateManualStatementModal
          open={showManualCreator}
          onClose={() => setShowManualCreator(false)}
          groups={groups}
          teachers={teachers}
          defaultAcademicYear={filterYear}
          defaultGroupId={filterGroupId}
          onCreated={async (statementId) => {
            setNotice('Ведомость создана в редакторе. Заполняйте оценки, добавляйте или убирайте студентов.');
            await loadList({ silent: true });
            await openStatement(statementId, { keepNotice: true });
          }}
        />
      )}

      {canUseManualEditor && selectedStmt && (
        <AddStudentToStatementModal
          open={showAddStudentModal}
          onClose={() => setShowAddStudentModal(false)}
          statementId={selectedStmt.id}
          existingStudentIds={editRows.map((r) => r.student.id)}
          groups={groups}
          defaultGroupId={selectedStmt.stream.group.id}
          onAdded={async () => {
            await loadList({ silent: true });
            await openStatement(selectedStmt.id, { keepNotice: true });
          }}
        />
      )}
    </div>
  );
}
