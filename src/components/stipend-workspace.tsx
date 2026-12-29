'use client';

import {
  AlertTriangle,
  Award,
  Bell,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Lock,
  RefreshCw,
  Scale,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { StipendMonthlyPanel } from '@/components/stipend-monthly-panel';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { GroupRupReadinessResult, RupReadinessRulesConfig } from '@/lib/rup-readiness';
import type {
  ContingentStipendAnomaly,
  DisabilityKind,
  StipendRulesConfig,
  StudentStipendOverride,
} from '@/lib/stipend-calc';
import type { PostFreezeChangeAlert } from '@/lib/stipend-export';

interface GroupStipendSummary {
  groupId: string;
  groupName: string;
  course: number;
  language: string;
  specialtyCode: string;
  specialtyName: string;
  grantStudentsCount: number;
  effectiveStatus: 'READY' | 'NEEDS_REVIEW' | 'EARLY';
  readiness: GroupRupReadinessResult;
  counts: {
    enhanced: number;
    standard: number;
    none: number;
    review: number;
    awaitingRetake: number;
  };
  totalAmountKzt: number;
  latestSnapshot: {
    id: string;
    version: number;
    createdAt: string;
    createdByName: string;
    totalAmount: number;
  } | null;
  postFreezeAlerts: PostFreezeChangeAlert[];
}

interface StudentRowItem {
  studentId: string;
  fullName: string;
  groupId: string;
  groupName: string;
  specialtyCode: string;
  specialtyName: string;
  status: string;
  decision: string;
  decisionLabelRu: string;
  preliminaryDecision: string;
  preliminaryLabelRu: string;
  why: string;
  legalRef: string;
  categoryLabel: string;
  baseAmountKzt: number;
  markupPercent: number;
  finalAmountKzt: number;
  previousDisplay: string;
  previousAmountKzt: number;
  count5: number;
  count4: number;
  count3: number;
  count2: number;
  needsReview: boolean;
  reviewReasons: string[];
  specialCategories: string[];
  override: StudentStipendOverride | null;
}

interface SnapshotListItem {
  id: string;
  academicYear: string;
  semester: number;
  groupId: string | null;
  groupName: string | null;
  version: number;
  title: string;
  studentsCount: number;
  totalAmount: number;
  createdByName: string;
  note: string | null;
  createdAt: string;
}

interface StipendApiPayload {
  academicYear: string;
  semester: number;
  roundFirst: boolean;
  canEdit: boolean;
  viewerRole: string;
  readinessRules: RupReadinessRulesConfig;
  stipendRules: StipendRulesConfig;
  groups: GroupStipendSummary[];
  students: StudentRowItem[];
  contingentAnomalies: ContingentStipendAnomaly[];
  snapshots: SnapshotListItem[];
  postFreezeAlerts: PostFreezeChangeAlert[];
  summaryStats: {
    totalGrantGroups: number;
    readyGroups: number;
    reviewGroups: number;
    earlyGroups: number;
    totalGrantStudents: number;
    enhancedStudents: number;
    standardStudents: number;
    noneStudents: number;
    reviewStudents: number;
    earlyStudents: number;
    totalMonthlyAmountKzt: number;
  };
}

function statusMeta(status: 'READY' | 'NEEDS_REVIEW' | 'EARLY') {
  if (status === 'READY') {
    return {
      label: 'Можно считать',
      bg: 'bg-emerald-50 border-emerald-200',
      badge: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    };
  }
  if (status === 'NEEDS_REVIEW') {
    return {
      label: 'Есть вопросы',
      bg: 'bg-amber-50 border-amber-200',
      badge: 'bg-amber-100 text-amber-900 border-amber-300',
    };
  }
  return {
    label: 'Рано',
    bg: 'bg-slate-50 border-slate-200',
    badge: 'bg-slate-200 text-slate-700 border-slate-300',
  };
}

export function StipendWorkspace() {
  const [semester, setSemester] = React.useState<1 | 2>(1);
  const [academicYear] = React.useState('2026-2027');
  const [data, setData] = React.useState<StipendApiPayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const [selectedGroupId, setSelectedGroupId] = React.useState<string | null>(null);
  const [studentSearch, setStudentSearch] = React.useState('');
  const [studentGroupFilter, setStudentGroupFilter] = React.useState<string>('ALL');
  const [studentDecisionFilter, setStudentDecisionFilter] = React.useState<string>('ALL');
  const [showPreliminaryCol, setShowPreliminaryCol] = React.useState(false);

  // Modals
  const [editingStudent, setEditingStudent] = React.useState<StudentRowItem | null>(null);
  const [ovDisability, setOvDisability] = React.useState<DisabilityKind>('UNSPECIFIED');
  const [ovSocialDoc, setOvSocialDoc] = React.useState(false);
  const [ovRetakeDate, setOvRetakeDate] = React.useState('');
  const [ovRetakeReason, setOvRetakeReason] = React.useState('');
  const [ovMarkupDecision, setOvMarkupDecision] = React.useState<string>('');
  const [ovNote, setOvNote] = React.useState('');

  // Rule editor state (strictly text inputs — NO type="number"!)
  const [baseWorkerStr, setBaseWorkerStr] = React.useState('43574');
  const [baseSpecialistStr, setBaseSpecialistStr] = React.useState('41896');
  const [enhancedPctStr, setEnhancedPctStr] = React.useState('15');
  const [orphanPctStr, setOrphanPctStr] = React.useState('30');
  const [disabilityPctStr, setDisabilityPctStr] = React.useState('75');
  const [workerCodesStr, setWorkerCodesStr] = React.useState('07161300, 07130700');
  const [peNeverExam, setPeNeverExam] = React.useState(true);
  const [accountingConfirmed, setAccountingConfirmed] = React.useState(false);

  // Freeze modal note
  const [freezeGroupId, setFreezeGroupId] = React.useState<string>('');
  const [freezeNote, setFreezeNote] = React.useState('');

  const loadData = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/stipend?academicYear=${encodeURIComponent(academicYear)}&semester=${semester}`,
        { cache: 'no-store' }
      );
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Не удалось загрузить данные по стипендии.');
        setData(null);
      } else {
        const p = json as StipendApiPayload;
        setData(p);
        setBaseWorkerStr(String(p.stipendRules.baseWorkerKzt));
        setBaseSpecialistStr(String(p.stipendRules.baseSpecialistKzt));
        setEnhancedPctStr(String(p.stipendRules.enhancedPercent));
        setOrphanPctStr(String(p.stipendRules.orphanPercent));
        setDisabilityPctStr(String(p.stipendRules.disabilityVisionHearingPercent));
        setWorkerCodesStr(p.stipendRules.workerSpecialtyCodes.join(', '));
        setPeNeverExam(p.readinessRules.peNeverHasExam);
        setAccountingConfirmed(p.stipendRules.confirmedByAccounting);
      }
    } catch {
      setError('Ошибка сети при загрузке раздела «Стипендия».');
    } finally {
      setLoading(false);
    }
  }, [academicYear, semester]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  async function postAction(payload: Record<string, unknown>, successMsg?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch('/api/stipend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok) {
        const detail = Array.isArray(json.blockers)
          ? `${json.error} (${json.blockers.slice(0, 4).join('; ')})`
          : json.error || 'Не удалось выполнить действие.';
        setError(detail);
        return false;
      }
      setNotice(json.message || successMsg || 'Сохранено.');
      await loadData();
      return true;
    } catch {
      setError('Ошибка сети при сохранении.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function openStudentOverrideModal(st: StudentRowItem) {
    setEditingStudent(st);
    setOvDisability(st.override?.disabilityKind || 'UNSPECIFIED');
    setOvSocialDoc(Boolean(st.override?.socialDocConfirmed));
    setOvRetakeDate(st.override?.excusedRetakeDeadline || '');
    setOvRetakeReason(st.override?.excusedRetakeReason || '');
    setOvMarkupDecision(st.override?.manualMarkupDecision || '');
    setOvNote(st.override?.manualNote || '');
  }

  const activeGroup = React.useMemo(() => {
    if (!data || !selectedGroupId) return null;
    return data.groups.find((g) => g.groupId === selectedGroupId) || null;
  }, [data, selectedGroupId]);

  const filteredStudents = React.useMemo(() => {
    if (!data) return [];
    const q = studentSearch.trim().toLowerCase();
    return data.students.filter((st) => {
      if (studentGroupFilter !== 'ALL' && st.groupId !== studentGroupFilter) return false;
      if (studentDecisionFilter === 'REVIEW') {
        if (!st.needsReview && st.decision !== 'REVIEW') return false;
      } else if (studentDecisionFilter !== 'ALL' && st.decision !== studentDecisionFilter) {
        return false;
      }
      if (
        q &&
        !st.fullName.toLowerCase().includes(q) &&
        !st.groupName.toLowerCase().includes(q) &&
        !st.why.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, studentSearch, studentGroupFilter, studentDecisionFilter]);

  if (loading && !data) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Загрузка расчёта стипендии по РУП и ПП РК № 116...
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-900">
        <p className="font-bold">{error}</p>
      </div>
    );
  }

  if (!data) return null;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-extrabold text-[#1B2A41] flex items-center gap-2">
              <Award className="h-6 w-6 text-[#C9511B]" />
              Стипендия (ПП РК № 116)
            </h1>
            {!data.canEdit && (
              <Badge variant="outline" className="border-slate-300 bg-slate-100 text-slate-700">
                Режим только просмотра
              </Badge>
            )}
            {!data.stipendRules.confirmedByAccounting && (
              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                Ожидает подтверждения бухгалтерии
              </Badge>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Только обучающиеся по госзаказу (гранту) · платное отделение сюда не попадает никогда ·{' '}
            {academicYear}, {semester} семестр
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 bg-white p-0.5">
            {([1, 2] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSemester(s)}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  semester === s
                    ? 'bg-[#1B2A41] text-white'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                {s} семестр
              </button>
            ))}
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void loadData()}
            disabled={loading}
          >
            <RefreshCw className={`h-3.5 w-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} />
            Обновить
          </Button>
        </div>
      </div>

      {/* Block Б-55 + Б-54: Помесячный выбор периода и выгрузка Excel на одном листе */}
      <StipendMonthlyPanel />

      {/* Red Post-Freeze Alerts (2.5 #5 / Б-10) */}
      {data.postFreezeAlerts.length > 0 && (
        <div className="rounded-2xl border-2 border-red-400 bg-red-50 p-4 space-y-2">
          <p className="text-sm font-extrabold text-red-900 flex items-center gap-2">
            <ShieldAlert className="h-5 w-5 text-red-600 shrink-0" />
            После фиксации снимка изменились оценки ({data.postFreezeAlerts.length}) — прежний снимок не пересчитан!
          </p>
          <div className="max-h-40 overflow-y-auto space-y-1 text-xs text-red-950">
            {data.postFreezeAlerts.map((al, i) => (
              <p key={i} className="rounded-lg bg-white/80 border border-red-200 px-3 py-1.5 font-semibold">
                {al.message}
              </p>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-900">
          {notice}
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="border-emerald-200 bg-emerald-50/40">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold text-emerald-800">Можно считать</p>
            <p className="text-2xl font-extrabold text-emerald-950 mt-0.5">
              {data.summaryStats.readyGroups}{' '}
              <span className="text-xs font-semibold text-slate-500">
                из {data.summaryStats.totalGrantGroups} гр.
              </span>
            </p>
          </CardContent>
        </Card>
        <Card className="border-amber-200 bg-amber-50/40">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold text-amber-800">Есть вопросы</p>
            <p className="text-2xl font-extrabold text-amber-950 mt-0.5">
              {data.summaryStats.reviewGroups} гр.{' '}
              <span className="text-xs font-semibold text-amber-800">
                ({data.summaryStats.reviewStudents} студ.)
              </span>
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200 bg-slate-50/60">
          <CardContent className="p-4">
            <p className="text-[11px] font-bold text-slate-600">Рано (не все закрыты)</p>
            <p className="text-2xl font-extrabold text-slate-900 mt-0.5">
              {data.summaryStats.earlyGroups} гр.
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-bold text-slate-500">На гранте (актив. + акад.)</p>
            <p className="text-2xl font-extrabold text-[#1B2A41] mt-0.5">
              {data.summaryStats.totalGrantStudents}
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              Повыш.: {data.summaryStats.enhancedStudents} · Обычн.: {data.summaryStats.standardStudents} · Нет: {data.summaryStats.noneStudents}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-[11px] font-bold text-slate-500">К выплате (готовые гр.)</p>
            <p className="text-xl font-extrabold text-[#C9511B] mt-0.5 tabular-nums">
              {data.summaryStats.totalMonthlyAmountKzt.toLocaleString('ru-RU')} ₸
            </p>
            <p className="text-[10px] text-slate-500 mt-0.5">
              Снимков: {data.snapshots.length}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Main Workspace Tabs */}
      <Tabs defaultValue="groups" className="space-y-4">
        <TabsList className="flex flex-wrap h-auto gap-1 bg-slate-100 p-1 rounded-xl">
          <TabsTrigger value="groups" className="text-xs font-bold">
            2.1 Готовность групп ({data.groups.length})
          </TabsTrigger>
          <TabsTrigger value="students" className="text-xs font-bold">
            2.2 Список на гранте ({data.students.length})
          </TabsTrigger>
          <TabsTrigger value="freeze" className="text-xs font-bold">
            2.5 Зафиксировать и выгрузить ({data.snapshots.length})
          </TabsTrigger>
          <TabsTrigger value="rules" className="text-xs font-bold">
            2.3–2.4 Правила ПП РК № 116 и сверка ({data.contingentAnomalies.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 2.1: GROUP READINESS */}
        <TabsContent value="groups" className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {data.groups.map((g) => {
              const st = statusMeta(g.effectiveStatus);
              const isSelected = selectedGroupId === g.groupId;
              const unresolvedDups = g.readiness.duplicateSubgroupConflicts.filter(
                (d) => !d.resolved
              ).length;
              return (
                <button
                  key={g.groupId}
                  type="button"
                  onClick={() =>
                    setSelectedGroupId(isSelected ? null : g.groupId)
                  }
                  className={`text-left rounded-2xl border p-4 transition hover:shadow-md ${
                    st.bg
                  } ${isSelected ? 'ring-2 ring-[#C9511B]' : ''}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-base font-extrabold text-[#1B2A41]">
                        {g.groupName}
                      </p>
                      <p className="text-[11px] text-slate-600">
                        {g.course} курс · {g.grantStudentsCount} на гранте
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center rounded-lg border px-2 py-0.5 text-[11px] font-bold ${st.badge}`}
                    >
                      {st.label}
                    </span>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-bold text-[#1B2A41]">
                      Закрыто {g.readiness.closedCount} из {g.readiness.requiredCount}
                    </span>
                    {g.counts.review > 0 && (
                      <span className="rounded bg-amber-200/80 px-1.5 py-0.5 text-[10px] font-bold text-amber-950">
                        Проверить: {g.counts.review} студ.
                      </span>
                    )}
                    {unresolvedDups > 0 && (
                      <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-900">
                        Дубль ведомости: {unresolvedDups}
                      </span>
                    )}
                    {g.readiness.mismatch6040.length > 0 && (
                      <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-bold text-red-900">
                        60/40: {g.readiness.mismatch6040.length}
                      </span>
                    )}
                  </div>

                  {g.readiness.missingStatements.length > 0 && (
                    <p className="mt-2 text-[11px] text-slate-600 line-clamp-2">
                      Не хватает: {g.readiness.missingStatements.slice(0, 2).map((m) => m.subjectName).join(', ')}
                      {g.readiness.missingStatements.length > 2
                        ? ` и ещё ${g.readiness.missingStatements.length - 2}`
                        : ''}
                    </p>
                  )}

                  {g.latestSnapshot && (
                    <p className="mt-2 text-[10px] font-bold text-emerald-800">
                      Зафиксировано v{g.latestSnapshot.version} (
                      {new Date(g.latestSnapshot.createdAt).toLocaleDateString('ru-RU')})
                    </p>
                  )}
                </button>
              );
            })}
          </div>

          {/* Selected Group Inspector Drawer / Panel */}
          {activeGroup && (
            <Card className="border-2 border-[#1B2A41]/20 shadow-lg">
              <CardHeader className="border-b border-slate-100 flex flex-row flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-lg font-extrabold text-[#1B2A41]">
                    Группа {activeGroup.groupName} — проверка готовности по РУП (Б-40)
                  </CardTitle>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Закрыто {activeGroup.readiness.closedCount} из{' '}
                    {activeGroup.readiness.requiredCount} предметов РУП ·{' '}
                    {activeGroup.specialtyCode} {activeGroup.specialtyName}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`/api/stipend?academicYear=${encodeURIComponent(academicYear)}&semester=${semester}&groupId=${activeGroup.groupId}&format=xlsx`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    Excel
                  </a>
                  <a
                    href={`/api/stipend?academicYear=${encodeURIComponent(academicYear)}&semester=${semester}&groupId=${activeGroup.groupId}&format=pdf`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    PDF
                  </a>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setSelectedGroupId(null)}
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </CardHeader>
              <CardContent className="p-4 space-y-4">
                {/* 1.4 Duplicate PE Statements Side-by-Side Picker */}
                {activeGroup.readiness.duplicateSubgroupConflicts.length > 0 && (
                  <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4 space-y-3">
                    <p className="text-xs font-extrabold text-amber-950 flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      Две зачётные ведомости на одну подгруппу (п. 1.4) — выберите основную:
                    </p>
                    {activeGroup.readiness.duplicateSubgroupConflicts.map((dup) => (
                      <div
                        key={dup.conflictKey}
                        className="rounded-xl border border-amber-200 bg-white p-3 space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-bold text-[#1B2A41]">
                            {dup.subjectName} (подгруппа {dup.subgroup}) — расхождений по оценкам:{' '}
                            <strong>{dup.diffCount}</strong>
                          </span>
                          {dup.resolved ? (
                            <Badge variant="success">Выбор сохранён</Badge>
                          ) : (
                            <Badge variant="destructive">Требуется выбор администратора</Badge>
                          )}
                        </div>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {dup.statements.map((st) => {
                            const isChosen = dup.chosenStatementId === st.statementId;
                            const others = dup.statements.filter(
                              (o) => o.statementId !== st.statementId
                            );
                            return (
                              <div
                                key={st.statementId}
                                className={`rounded-lg border p-3 text-xs space-y-1.5 ${
                                  isChosen
                                    ? 'border-emerald-400 bg-emerald-50/70'
                                    : dup.resolved
                                    ? 'border-slate-200 bg-slate-50 opacity-75'
                                    : 'border-slate-200 bg-white'
                                }`}
                              >
                                <div className="flex items-center justify-between">
                                  <span className="font-mono font-extrabold text-[#1B2A41]">
                                    {st.number}
                                  </span>
                                  {isChosen ? (
                                    <span className="rounded bg-emerald-200 px-1.5 py-0.5 text-[10px] font-bold text-emerald-950">
                                      Идёт в расчёт
                                    </span>
                                  ) : dup.resolved ? (
                                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                                      Архив (не учитывается)
                                    </span>
                                  ) : null}
                                </div>
                                <p className="text-slate-700 font-semibold">{st.teacherName}</p>
                                <p className="text-slate-500">
                                  Заполнено оценок: {st.filledRows} · Статус: {st.status}
                                </p>
                                {data.canEdit && !isChosen && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    disabled={busy}
                                    className="mt-1 h-7 text-[11px]"
                                    onClick={() =>
                                      void postAction(
                                        {
                                          action: 'RESOLVE_DUPLICATE_STATEMENT',
                                          conflictKey: dup.conflictKey,
                                          chosenStatementId: st.statementId,
                                          chosenNumber: st.number,
                                          archivedStatementIds: others.map((o) => o.statementId),
                                          archivedNumbers: others.map((o) => o.number),
                                        },
                                        `Ведомость ${st.number} выбрана основной; ${others.map((o) => o.number).join(', ')} перенесена в архив (не учитывается).`
                                      )
                                    }
                                  >
                                    Выбрать {st.number} в расчёт
                                  </Button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                        {dup.diffs.length > 0 && (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-[11px]">
                            <p className="font-bold text-slate-700 mb-1">
                              Разные оценки между {dup.statements[0]?.number} и{' '}
                              {dup.statements[1]?.number}:
                            </p>
                            <div className="grid gap-1 sm:grid-cols-2">
                              {dup.diffs.map((df) => (
                                <p key={df.studentId} className="text-slate-700">
                                  {df.studentName}:{' '}
                                  <strong className="text-[#1B2A41]">{df.score1}</strong> vs{' '}
                                  <strong className="text-[#C9511B]">{df.score2}</strong>
                                </p>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Missing Statements + Remind Teacher (2.1) */}
                {activeGroup.readiness.missingStatements.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-extrabold text-[#1B2A41]">
                      Недостающие ведомости ({activeGroup.readiness.missingStatements.length}):
                    </p>
                    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                      {activeGroup.readiness.missingStatements.map((m, idx) => (
                        <div
                          key={`${m.reqKey}-${m.missingType}-${idx}`}
                          className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                        >
                          <div>
                            <p className="font-bold text-red-900">{m.label}</p>
                            <p className="text-[11px] text-slate-500">
                              Преподаватель: {m.teacherName || 'не назначен'} ·{' '}
                              {m.state === 'DRAFT_ONLY'
                                ? 'Есть черновик, но не сдана'
                                : m.state === 'EXAM_EMPTY'
                                ? 'Баллы экзамена пустые'
                                : m.state === 'NO_CREDIT'
                                ? 'Есть экзамен без зачётной'
                                : 'Ведомость не создана'}
                            </p>
                          </div>
                          {data.canEdit && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {m.teacherId && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={busy}
                                  className="h-7 text-[11px] border-[#C9511B]/40 text-[#C9511B]"
                                  onClick={() =>
                                    void postAction({
                                      action: 'REMIND_TEACHER',
                                      teacherId: m.teacherId,
                                      groupName: activeGroup.groupName,
                                      subjectName: m.subjectName,
                                      missingType: m.missingType,
                                    })
                                  }
                                >
                                  <Bell className="h-3 w-3 mr-1" />
                                  Напомнить преподавателю
                                </Button>
                              )}
                              {m.missingType === 'EXAM' && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={busy}
                                  className="h-7 text-[11px]"
                                  onClick={() => {
                                    const reason = window.prompt(
                                      `Причина отмены экзамена по «${m.subjectName}» (запишется в историю):`,
                                      'По решению колледжа — только зачёт'
                                    );
                                    if (reason && reason.trim().length >= 3) {
                                      void postAction(
                                        { action: 'MARK_NO_EXAM', reqKey: m.reqKey, reason },
                                        'Отмечено «экзамена не будет».'
                                      );
                                    }
                                  }}
                                >
                                  Экзамена не будет
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={busy}
                                className="h-7 text-[11px] text-slate-600"
                                onClick={() => {
                                  const reason = window.prompt(
                                    `Причина исключения «${m.subjectName}» в этом семестре (запишется в историю):`,
                                    'В этом семестре не вели'
                                  );
                                  if (reason && reason.trim().length >= 3) {
                                    void postAction(
                                      { action: 'MARK_NOT_TAUGHT', reqKey: m.reqKey, reason },
                                      'Отмечено «в этом семестре не вели».'
                                    );
                                  }
                                }}
                              >
                                Не вели в семестре
                              </Button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Full RUP Subject Checklist for this group */}
                <div className="space-y-1.5">
                  <p className="text-xs font-extrabold text-[#1B2A41]">
                    Предметы по РУП ({activeGroup.readiness.subjects.length}):
                  </p>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {activeGroup.readiness.subjects.map((sub) => (
                      <div
                        key={sub.reqKey}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-[#1B2A41] truncate">{sub.displayName}</p>
                          <p className="text-[10px] text-slate-500">
                            {sub.requiresExam ? 'Зачёт + Экзамен' : 'Только зачёт'}
                            {sub.noExamReason ? ` · ${sub.noExamReason}` : ''}
                            {sub.notTaughtReason ? ` · Не вели: ${sub.notTaughtReason}` : ''}
                          </p>
                        </div>
                        {sub.notTaughtReason ? (
                          data.canEdit ? (
                            <button
                              type="button"
                              onClick={() =>
                                void postAction(
                                  { action: 'CLEAR_NOT_TAUGHT', reqKey: sub.reqKey },
                                  'Предмет возвращён в расчёт.'
                                )
                              }
                              className="text-[10px] font-bold text-slate-500 underline shrink-0"
                            >
                              Вернуть
                            </button>
                          ) : (
                            <Badge variant="outline">Не вели</Badge>
                          )
                        ) : sub.isClosed ? (
                          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                        ) : (
                          <Clock className="h-4 w-4 text-amber-500 shrink-0" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          )}
        </TabsContent>

        {/* TAB 2.2: GRANT STUDENTS TABLE */}
        <TabsContent value="students" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <Input
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
                placeholder="Поиск по ФИО, группе или причине..."
                className="pl-9 h-9 bg-white text-xs"
              />
            </div>
            <select
              value={studentGroupFilter}
              onChange={(e) => setStudentGroupFilter(e.target.value)}
              className="h-9 rounded-lg border border-input bg-white px-2.5 text-xs font-semibold"
            >
              <option value="ALL">Все группы с грантом ({data.groups.length})</option>
              {data.groups.map((g) => (
                <option key={g.groupId} value={g.groupId}>
                  {g.groupName} ({g.grantStudentsCount})
                </option>
              ))}
            </select>
            <select
              value={studentDecisionFilter}
              onChange={(e) => setStudentDecisionFilter(e.target.value)}
              className="h-9 rounded-lg border border-input bg-white px-2.5 text-xs font-semibold"
            >
              <option value="ALL">Все решения</option>
              <option value="ENHANCED">Повышенная / соц. надбавки</option>
              <option value="STANDARD">Обычная</option>
              <option value="NONE">Не назначена</option>
              <option value="REVIEW">Проверить ({data.summaryStats.reviewStudents})</option>
              <option value="AWAITING_RETAKE">Ждёт пересдачи</option>
              <option value="EARLY">Рано</option>
            </select>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={showPreliminaryCol ? 'border-indigo-400 bg-indigo-50 text-indigo-900' : ''}
              onClick={() => setShowPreliminaryCol((v) => !v)}
            >
              {showPreliminaryCol ? 'Скрыть предвар.' : 'Показать предварительно'}
            </Button>
          </div>

          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto max-h-[68vh]">
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 z-10 bg-[#1B2A41] text-white">
                  <tr>
                    <th className="px-3 py-2.5 text-left font-bold">ФИО / Группа / Спец.</th>
                    <th className="px-2 py-2.5 text-center font-bold whitespace-nowrap">
                      5 / 4 / 3 / 2
                    </th>
                    <th className="px-3 py-2.5 text-left font-bold">Решение</th>
                    <th className="px-3 py-2.5 text-left font-bold min-w-[230px]">
                      Почему (ведомость / норма)
                    </th>
                    <th className="px-3 py-2.5 text-left font-bold">Категория и надбавка</th>
                    <th className="px-3 py-2.5 text-right font-bold">Сумма</th>
                    <th className="px-3 py-2.5 text-left font-bold">Было в прошлом сем.</th>
                    {data.canEdit && <th className="px-2 py-2.5 text-center font-bold">Правка</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((st) => {
                    const rowBg =
                      st.decision === 'ENHANCED'
                        ? 'bg-emerald-50/50'
                        : st.decision === 'REVIEW' || st.needsReview
                        ? 'bg-amber-50/70'
                        : st.decision === 'NONE'
                        ? 'bg-orange-50/35'
                        : 'bg-white';
                    return (
                      <tr key={st.studentId} className={rowBg}>
                        <td className="px-3 py-2.5 align-top">
                          <p className="font-bold text-[#1B2A41]">{st.fullName}</p>
                          <p className="text-[11px] text-slate-500">
                            {st.groupName} · {st.specialtyCode}
                          </p>
                        </td>
                        <td className="px-2 py-2.5 text-center align-top tabular-nums whitespace-nowrap font-semibold">
                          <span className="text-emerald-700">{st.count5}</span> /{' '}
                          <span className="text-slate-700">{st.count4}</span> /{' '}
                          <span className={st.count3 > 0 ? 'text-amber-700 font-extrabold' : 'text-slate-400'}>
                            {st.count3}
                          </span>{' '}
                          /{' '}
                          <span className={st.count2 > 0 ? 'text-red-700 font-extrabold' : 'text-slate-400'}>
                            {st.count2}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 font-bold text-[11px] ${
                              st.decision === 'ENHANCED'
                                ? 'bg-emerald-100 text-emerald-900'
                                : st.decision === 'STANDARD'
                                ? 'bg-blue-100 text-blue-900'
                                : st.decision === 'NONE'
                                ? 'bg-amber-100 text-amber-950'
                                : st.decision === 'REVIEW'
                                ? 'bg-red-100 text-red-900'
                                : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {st.decisionLabelRu}
                          </span>
                          {showPreliminaryCol && st.decision === 'EARLY' && (
                            <p className="mt-1 text-[10px] font-bold text-indigo-800">
                              Предв.: {st.preliminaryLabelRu}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top text-slate-700">
                          <p>{st.why}</p>
                          <p className="text-[10px] text-slate-400 mt-0.5">{st.legalRef}</p>
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          {st.categoryLabel ? (
                            <p className="font-semibold text-purple-900">{st.categoryLabel}</p>
                          ) : st.markupPercent > 0 ? (
                            <p className="font-semibold text-emerald-800">+{st.markupPercent}%</p>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 align-top text-right font-extrabold tabular-nums text-[#1B2A41] whitespace-nowrap">
                          {st.finalAmountKzt > 0
                            ? `${st.finalAmountKzt.toLocaleString('ru-RU')} ₸`
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 align-top text-slate-600 whitespace-nowrap">
                          {st.previousDisplay}
                        </td>
                        {data.canEdit && (
                          <td className="px-2 py-2.5 align-top text-center">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-[11px]"
                              onClick={() => openStudentOverrideModal(st)}
                            >
                              Уточнить
                            </Button>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {filteredStudents.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-400">
                        Нет студентов по выбранному фильтру
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </TabsContent>

        {/* TAB 2.5: FREEZE & EXPORTS (Б-42) */}
        <TabsContent value="freeze" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-extrabold text-[#1B2A41] flex items-center gap-2">
                <Lock className="h-4 w-4 text-[#C9511B]" />
                Зафиксировать снимок (версии v1, v2, …) — Б-42
              </CardTitle>
              <p className="text-xs text-slate-500">
                Пока есть «Рано» или «Проверить», фиксация заблокирована. Новый снимок не стирает прежние версии.
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap items-end gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-600">Область фиксации</label>
                  <select
                    value={freezeGroupId}
                    onChange={(e) => setFreezeGroupId(e.target.value)}
                    className="h-9 rounded-lg border border-input bg-white px-3 text-xs font-semibold min-w-[240px]"
                  >
                    <option value="">Весь колледж (все {data.groups.length} групп)</option>
                    {data.groups.map((g) => (
                      <option key={g.groupId} value={g.groupId}>
                        {g.groupName} — {statusMeta(g.effectiveStatus).label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1 flex-1 min-w-[200px]">
                  <label className="text-[11px] font-bold text-slate-600">Комментарий к снимку</label>
                  <Input
                    value={freezeNote}
                    onChange={(e) => setFreezeNote(e.target.value)}
                    placeholder="Например: Итоги 1 семестра к приказу"
                    className="h-9 text-xs bg-white"
                  />
                </div>
                {data.canEdit && (
                  <Button
                    type="button"
                    disabled={busy}
                    className="h-9 bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                    onClick={() =>
                      void postAction(
                        {
                          action: 'FREEZE_SNAPSHOT',
                          academicYear,
                          semester,
                          groupId: freezeGroupId || null,
                          note: freezeNote,
                        },
                        'Снимок стипендии зафиксирован!'
                      )
                    }
                  >
                    <ShieldCheck className="h-4 w-4 mr-1.5" />
                    Зафиксировать
                  </Button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
                <span className="text-xs font-bold text-slate-600">Выгрузка текущего расчёта:</span>
                <a
                  href={`/api/stipend?academicYear=${encodeURIComponent(academicYear)}&semester=${semester}${freezeGroupId ? `&groupId=${freezeGroupId}` : ''}&format=xlsx`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  Excel (.xlsx)
                </a>
                <a
                  href={`/api/stipend?academicYear=${encodeURIComponent(academicYear)}&semester=${semester}${freezeGroupId ? `&groupId=${freezeGroupId}` : ''}&format=pdf`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                >
                  <Download className="h-3.5 w-3.5" />
                  PDF для печати
                </a>
                <a
                  href={`/api/stipend?academicYear=${encodeURIComponent(academicYear)}&semester=${semester}${freezeGroupId ? `&groupId=${freezeGroupId}` : ''}&format=docx`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-blue-900 hover:bg-blue-100"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Проект приказа Word (.docx)
                </a>
              </div>
            </CardContent>
          </Card>

          {/* Frozen Snapshots History */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-extrabold text-[#1B2A41]">
                История зафиксированных снимков ({data.snapshots.length})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {data.snapshots.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  Пока нет зафиксированных снимков за {academicYear} ({semester} сем.).
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {data.snapshots.map((sn) => (
                    <div
                      key={sn.id}
                      className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                    >
                      <div>
                        <p className="font-extrabold text-[#1B2A41]">
                          {sn.title}{' '}
                          <span className="font-normal text-slate-500">
                            · {sn.studentsCount} студ. · {sn.totalAmount.toLocaleString('ru-RU')} ₸
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Зафиксировал: {sn.createdByName} ·{' '}
                          {new Date(sn.createdAt).toLocaleString('ru-RU')}
                          {sn.note ? ` · ${sn.note}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <a
                          href={`/api/stipend?snapshotId=${sn.id}&format=xlsx`}
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-bold text-emerald-800"
                        >
                          Excel
                        </a>
                        <a
                          href={`/api/stipend?snapshotId=${sn.id}&format=pdf`}
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-bold text-slate-700"
                        >
                          PDF
                        </a>
                        <a
                          href={`/api/stipend?snapshotId=${sn.id}&format=docx`}
                          className="inline-flex h-7 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-[11px] font-bold text-blue-900"
                        >
                          Word (приказ)
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2.3 & 2.4: RULES & CONTINGENT ANOMALIES */}
        <TabsContent value="rules" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-extrabold text-[#1B2A41] flex items-center gap-2">
                <Settings className="h-4 w-4 text-[#C9511B]" />
                Настройки расчёта по ПП РК от 07.02.2008 № 116 (Б-41)
              </CardTitle>
              <p className="text-xs text-slate-500">
                Все суммы и проценты хранятся в настройках (не в коде). Перед включением в приказ подтверждает бухгалтерия.
              </p>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">
                    Базовая — специалисты среднего звена (₸, Прил. 1)
                  </label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    disabled={!data.canEdit}
                    value={baseSpecialistStr}
                    onChange={(e) => setBaseSpecialistStr(e.target.value.replace(/[^\d]/g, ''))}
                    className="h-9 bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">
                    Базовая — рабочие квалификации (₸, Прил. 1)
                  </label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    disabled={!data.canEdit}
                    value={baseWorkerStr}
                    onChange={(e) => setBaseWorkerStr(e.target.value.replace(/[^\d]/g, ''))}
                    className="h-9 bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">
                    Только «5» (%, п. 29, Прил. 2)
                  </label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    disabled={!data.canEdit}
                    value={enhancedPctStr}
                    onChange={(e) => setEnhancedPctStr(e.target.value.replace(/[^\d]/g, ''))}
                    className="h-9 bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">
                    Сироты / ОБПР (%, п. 15, Прил. 2)
                  </label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    disabled={!data.canEdit}
                    value={orphanPctStr}
                    onChange={(e) => setOrphanPctStr(e.target.value.replace(/[^\d]/g, ''))}
                    className="h-9 bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">
                    Инвалидность по зрению/слуху (%, п. 15, Прил. 2)
                  </label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    disabled={!data.canEdit}
                    value={disabilityPctStr}
                    onChange={(e) => setDisabilityPctStr(e.target.value.replace(/[^\d]/g, ''))}
                    className="h-9 bg-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">
                    Коды специальностей рабочих квалификаций (через запятую)
                  </label>
                  <Input
                    type="text"
                    disabled={!data.canEdit}
                    value={workerCodesStr}
                    onChange={(e) => setWorkerCodesStr(e.target.value)}
                    className="h-9 bg-white font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!data.canEdit}
                    checked={peNeverExam}
                    onChange={(e) => setPeNeverExam(e.target.checked)}
                    className="h-4 w-4 accent-[#C9511B]"
                  />
                  <span>Физкультура: экзамена нет никогда, только зачёт (п. 1.5)</span>
                </label>
                <label className="flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!data.canEdit}
                    checked={accountingConfirmed}
                    onChange={(e) => setAccountingConfirmed(e.target.checked)}
                    className="h-4 w-4 accent-emerald-600"
                  />
                  <span>Размеры и перечень рабочих квалификаций подтверждены бухгалтерией</span>
                </label>
              </div>

              {data.canEdit && (
                <Button
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void postAction(
                      {
                        action: 'UPDATE_STIPEND_RULES',
                        baseWorkerKzt: Number(baseWorkerStr) || 43574,
                        baseSpecialistKzt: Number(baseSpecialistStr) || 41896,
                        enhancedPercent: Number(enhancedPctStr) || 15,
                        orphanPercent: Number(orphanPctStr) || 30,
                        disabilityVisionHearingPercent: Number(disabilityPctStr) || 75,
                        workerSpecialtyCodes: workerCodesStr
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                        peNeverHasExam: peNeverExam,
                        confirmedByAccounting: accountingConfirmed,
                      },
                      'Настройки ПП РК № 116 сохранены.'
                    )
                  }
                >
                  Сохранить настройки
                </Button>
              )}
            </CardContent>
          </Card>

          {/* Section 2.4 Read-only Contingent Stipend Anomalies */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base font-extrabold text-[#1B2A41] flex items-center gap-2">
                <Scale className="h-4 w-4 text-amber-600" />
                Сверка сумм в контингенте (п. 2.4, только просмотр — без автоисправления)
              </CardTitle>
              <p className="text-xs text-slate-500">
                15% без надбавки:{' '}
                <strong>
                  {data.contingentAnomalies.filter((a) => a.kind === 'ELEVATED_15_NO_MARKUP').length}
                </strong>{' '}
                · 41 897 ₸ вместо 41 896 ₸:{' '}
                <strong>
                  {data.contingentAnomalies.filter((a) => a.kind === 'AMOUNT_41897').length}
                </strong>{' '}
                · 75% не сходится:{' '}
                <strong>
                  {data.contingentAnomalies.filter((a) => a.kind === 'ELEVATED_75_MISMATCH').length}
                </strong>
              </p>
            </CardHeader>
            <CardContent>
              <div className="max-h-96 overflow-y-auto rounded-xl border border-slate-200">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-slate-100 text-slate-700">
                    <tr>
                      <th className="px-3 py-2 text-left font-bold">Группа</th>
                      <th className="px-3 py-2 text-left font-bold">ФИО</th>
                      <th className="px-3 py-2 text-right font-bold">Сейчас</th>
                      <th className="px-3 py-2 text-right font-bold">По расчёту</th>
                      <th className="px-3 py-2 text-left font-bold">Расхождение</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {data.contingentAnomalies.map((an, i) => (
                      <tr key={`${an.studentId}-${an.kind}-${i}`}>
                        <td className="px-3 py-2 font-semibold">{an.groupName}</td>
                        <td className="px-3 py-2 font-bold text-[#1B2A41]">{an.fullName}</td>
                        <td className="px-3 py-2 text-right tabular-nums text-red-700 font-bold">
                          {an.currentAmountKzt.toLocaleString('ru-RU')} ₸
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums text-emerald-700 font-bold">
                          {an.expectedAmountKzt.toLocaleString('ru-RU')} ₸
                        </td>
                        <td className="px-3 py-2 text-slate-600">{an.explanation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Per-student Clarification Modal (Disability kind / Excused retake / 2-markup choice) */}
      {editingStudent &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
            onClick={() => setEditingStudent(null)}
          >
            <div
              className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4 text-xs"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between">
                <div>
                  <h3 className="text-base font-extrabold text-[#1B2A41]">
                    {editingStudent.fullName}
                  </h3>
                  <p className="text-slate-500">
                    {editingStudent.groupName} · уточнение оснований ПП РК № 116
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingStudent(null)}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <label className="font-bold text-slate-700">
                    Вид инвалидности (п. 15: +75% только при зрении/слухе)
                  </label>
                  <select
                    value={ovDisability}
                    onChange={(e) => setOvDisability(e.target.value as DisabilityKind)}
                    className="h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                  >
                    <option value="UNSPECIFIED">Не указан (ставит «Проверить»)</option>
                    <option value="VISION_HEARING">По зрению или слуху (+75%)</option>
                    <option value="OTHER">Иная инвалидность (без +75%)</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ovSocialDoc}
                    onChange={(e) => setOvSocialDoc(e.target.checked)}
                    className="h-4 w-4 accent-[#C9511B]"
                  />
                  <span>Подтверждающий документ проверен</span>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">
                      Индивидуальный срок пересдачи (п. 8)
                    </label>
                    <Input
                      type="date"
                      value={ovRetakeDate}
                      onChange={(e) => setOvRetakeDate(e.target.value)}
                      className="h-9 text-xs bg-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-slate-700">Причина переноса</label>
                    <Input
                      value={ovRetakeReason}
                      onChange={(e) => setOvRetakeReason(e.target.value)}
                      placeholder="Больничный лист №..."
                      className="h-9 text-xs bg-white"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-slate-700">
                    Если две надбавки одновременно (решение бухгалтерии)
                  </label>
                  <select
                    value={ovMarkupDecision}
                    onChange={(e) => setOvMarkupDecision(e.target.value)}
                    className="h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                  >
                    <option value="">Не задано (оставить «Проверить»)</option>
                    <option value="USE_HIGHEST">Применить наибольшую надбавку</option>
                    <option value="USE_SOCIAL_ONLY">Только социальную надбавку</option>
                    <option value="USE_ACADEMIC_ONLY">Только +15% за «5»</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="font-bold text-slate-700">Примечание в журнал аудита</label>
                  <Input
                    value={ovNote}
                    onChange={(e) => setOvNote(e.target.value)}
                    placeholder="Основание / реквизиты справки"
                    className="h-9 text-xs bg-white"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" size="sm" onClick={() => setEditingStudent(null)}>
                  Отмена
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await postAction(
                      {
                        action: 'UPDATE_STUDENT_OVERRIDE',
                        studentId: editingStudent.studentId,
                        disabilityKind: ovDisability,
                        socialDocConfirmed: ovSocialDoc,
                        excusedRetakeDeadline: ovRetakeDate || null,
                        excusedRetakeReason: ovRetakeReason || null,
                        manualMarkupDecision: ovMarkupDecision || null,
                        manualNote: ovNote || null,
                      },
                      `Уточнение по ${editingStudent.fullName} сохранено.`
                    );
                    if (ok) setEditingStudent(null);
                  }}
                >
                  Сохранить
                </Button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
