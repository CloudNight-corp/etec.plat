'use client';

import {
  AlertTriangle,
  ArrowUpDown,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FilePlus2,
  FileSpreadsheet,
  KeyRound,
  Lock,
  LockOpen,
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
  X,
  XCircle,
} from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import {
  AddStudentToStatementModal,
  AllGroupsModal,
  buildAcademicYearOptions,
  CreateManualStatementModal,
  type GroupOption,
  shiftAcademicYear,
  type TeacherOption,
} from '@/components/statement-editor-modals';
import {
  ExcelGrid,
  type ExcelGridBatchChange,
  type ExcelGridColumn,
  type GridEditSource,
  type GridSaveStatus,
} from '@/components/excel-grid';
import { StatementRoPanel } from '@/components/statement-ro-panel';
import {
  SummaryStatementView,
  type SummaryStatementPayload,
} from '@/components/summary-statement-view';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { calculateStatementRowScores } from '@/lib/grading';
import {
  buildStatementSubjectHeader,
  type ResolvedStatementOutcomes,
} from '@/lib/rup-outcomes';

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
  subgroup?: number;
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
  courseworkScore?: number | null;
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
    studyForm?: string;
    isDistance?: boolean;
    user: { fullName: string; iin: string };
  };
}

interface StatementDetail {
  id: string;
  number: string;
  type: 'EXAM' | 'CREDIT';
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED';
  updatedAt?: string;
  submittedAt?: string | null;
  approvedAt?: string | null;
  submitterName?: string | null;
  approverName?: string | null;
  submittedOnBehalfOfTeacher?: boolean;
  courseworkApplies?: boolean;
  missingCourseworkCount?: number;
  isSupportDraftView?: boolean;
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
    courseworkEnabled?: boolean;
    courseworkHours?: number | null;
    courseworkOpenForGrading?: boolean;
    courseworkLabelRu?: string | null;
    courseworkLabelKk?: string | null;
    courseworkLabelEn?: string | null;
    subject: { id: string; code: string; nameRu: string; hoursTotal?: number };
    group: { id: string; name: string; course: number; language?: string; specialty: { code: string; nameRu: string } };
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
    isExam?: boolean;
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

interface StatementEditRequestItem {
  id: string;
  statementId: string;
  statementNumber: string;
  statementType: 'CREDIT' | 'EXAM';
  groupName: string;
  subjectName: string;
  teacherId: string;
  teacherName: string;
  scope: 'FULL' | 'INDIVIDUAL';
  studentIds: string[];
  studentNames: string[];
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'COMPLETED';
  createdAt: string;
  decidedAt?: string | null;
  decidedByName?: string | null;
  decisionNote?: string | null;
}

interface UnsubmittedStreamItem {
  streamId: string;
  groupId: string;
  groupName: string;
  subjectName: string;
  teacherId: string;
  teacherName: string;
  academicYear: string;
  semester: number;
  deadline: string | null;
  draftState: 'DRAFT' | 'NOT_CREATED';
}

type SortByOption = 'GROUP_ASC' | 'UPDATED_DESC' | 'SUBJECT_ASC' | 'STATUS';

function tierRowClass(tier: string) {
  if (tier === 'ENHANCED') return 'bg-emerald-50';
  if (tier === 'LOST') return 'bg-amber-100';
  if (tier === 'PAID_DEBT') return 'bg-red-50';
  if (tier === 'PAID_OK') return 'bg-slate-50';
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
        <div className="max-h-[70vh] overflow-auto relative">
          <table className="w-full text-xs border-separate border-spacing-0">
            <thead className="text-slate-700">
              <tr>
                <th className="sticky top-0 left-0 z-30 bg-slate-100 border-b border-r border-slate-200 p-2.5 text-left w-[44px] min-w-[44px]">
                  №
                </th>
                <th className="sticky top-0 left-[44px] z-30 bg-slate-100 border-b border-r border-slate-300 p-2.5 text-left min-w-[200px] shadow-[2px_0_6px_-2px_rgba(15,23,42,0.12)]">
                  Білім алушының Т.А.Ә.
                </th>
                {summary.subjects.map((sub) => {
                  const isExamSubj = Boolean(sub.isExam) || sub.controlFormLabel === 'Э';
                  return (
                  <th
                    key={sub.streamId}
                    title={`${sub.subjectName} (${sub.hoursTotal}ч${isExamSubj ? ' • Экзамен' : ''})`}
                    className="sticky top-0 z-20 bg-slate-50 border-b border-r border-slate-200 p-2 text-center min-w-[110px] max-w-[165px]"
                  >
                    <p className="font-bold line-clamp-2 leading-snug">{sub.subjectName}</p>
                    <div className="mt-1 flex items-center justify-center gap-1.5 text-[10px] text-slate-500 font-normal">
                      <span>{sub.hoursTotal}ч</span>
                      {isExamSubj && (
                        <span
                          title="Экзамен"
                          className="inline-flex h-4 min-w-[18px] items-center justify-center rounded bg-yellow-300 px-1 text-[10px] font-black text-slate-900 border border-yellow-400"
                        >
                          Э
                        </span>
                      )}
                    </div>
                  </th>
                  );
                })}
                <th className="sticky top-0 z-20 border-b border-r border-slate-200 p-2 text-center bg-[#FBE3D6]">&quot;5&quot;</th>
                <th className="sticky top-0 z-20 border-b border-r border-slate-200 p-2 text-center bg-[#FBE3D6]">&quot;4&quot;</th>
                <th className="sticky top-0 z-20 border-b border-r border-slate-200 p-2 text-center bg-[#FBE3D6]">&quot;3&quot;</th>
                <th className="sticky top-0 z-20 border-b border-r border-slate-200 p-2 text-center bg-[#DCEAF7]">% Үлгер.</th>
                <th className="sticky top-0 z-20 border-b border-r border-slate-200 p-2 text-center bg-[#DCEAF7]">% Сапа</th>
                <th className="sticky top-0 z-20 border-b border-r border-slate-200 p-2 text-center bg-[#DCEAF7]">Ср. балл</th>
                <th className="sticky top-0 z-20 border-b border-slate-200 p-2.5 text-left min-w-[180px] bg-slate-50">
                  Стипендия / Оплата
                </th>
              </tr>
            </thead>
            <tbody>
              {summary.students.map((st) => {
                const rowBg = tierRowClass(st.evaluation.tier);
                return (
                <tr key={st.studentId} className={`group ${rowBg} hover:brightness-[0.97]`}>
                  <td className={`sticky left-0 z-10 ${rowBg} border-b border-r border-slate-200 p-2.5 w-[44px] min-w-[44px] font-semibold text-slate-500`}>
                    {st.index}
                  </td>
                  <td className={`sticky left-[44px] z-10 ${rowBg} border-b border-r border-slate-300 p-2.5 font-bold text-slate-900 min-w-[200px] shadow-[2px_0_6px_-2px_rgba(15,23,42,0.08)]`}>
                    {st.fullName}
                  </td>
                  {summary.subjects.map((sub) => {
                    const sc = st.scoresByStream[sub.streamId];
                    return (
                      <td
                        key={sub.streamId}
                        title={`${st.fullName} — ${sub.subjectName}`}
                        className="border-b border-r border-slate-200/70 p-2 text-center font-semibold"
                      >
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
                  <td className="border-b border-r border-slate-200/70 p-2 text-center font-bold">{st.evaluation.count5}</td>
                  <td className="border-b border-r border-slate-200/70 p-2 text-center font-bold">{st.evaluation.count4}</td>
                  <td className="border-b border-r border-slate-200/70 p-2 text-center font-bold">{st.evaluation.count3}</td>
                  <td className="border-b border-r border-slate-200/70 p-2 text-center">{st.evaluation.passPercent}%</td>
                  <td className="border-b border-r border-slate-200/70 p-2 text-center">{st.evaluation.qualityPercent}%</td>
                  <td className="border-b border-r border-slate-200/70 p-2 text-center font-bold">
                    {st.evaluation.avgScore ?? '—'}
                  </td>
                  <td className="border-b border-slate-200/70 p-2.5 font-bold text-xs">{st.evaluation.labelRu}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

export default function StatementsPage() {
  const [role, setRole] = React.useState('');
  const [currentUserId, setCurrentUserId] = React.useState('');
  const [loadingInit, setLoadingInit] = React.useState(true);
  // Controlled active tab so switching group/period in Summary NEVER jumps back to "sheets" (Ошибка Г)
  const [activeTab, setActiveTab] = React.useState('sheets');

  // Staff statements state
  const [statements, setStatements] = React.useState<StatementListItem[]>([]);
  const [unsubmittedStreams, setUnsubmittedStreams] = React.useState<UnsubmittedStreamItem[]>([]);
  const [unassignedPracticesCount, setUnassignedPracticesCount] = React.useState(0);
  const [showUnsubmitted, setShowUnsubmitted] = React.useState(false);
  const [remindingStreamId, setRemindingStreamId] = React.useState<string | null>(null);
  const [teacherDraftSummary, setTeacherDraftSummary] = React.useState<{
    draftCount: number;
    fullyFilledCount: number;
  }>({ draftCount: 0, fullyFilledCount: 0 });
  const [editRequests, setEditRequests] = React.useState<StatementEditRequestItem[]>([]);
  const [streams, setStreams] = React.useState<StreamItem[]>([]);
  const [groups, setGroups] = React.useState<GroupOption[]>([]);
  const [teachers, setTeachers] = React.useState<TeacherOption[]>([]);
  const [debtThreshold, setDebtThreshold] = React.useState(100000);
  const [debtHardBlock, setDebtHardBlock] = React.useState(false);
  const [deadlines, setDeadlines] = React.useState<{
    creditDefault: string | null;
    examDefault: string | null;
  }>({ creditDefault: null, examDefault: null });

  // Filters, sorting & Manual Statement Editor modals
  const [filterYear, setFilterYear] = React.useState<string>('ALL');
  const [filterGroupId, setFilterGroupId] = React.useState<string>('');
  const [sortBy, setSortBy] = React.useState<SortByOption>('GROUP_ASC');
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

  // Dept Head deadlines form (per-group or all groups)
  const [dlGroupId, setDlGroupId] = React.useState('ALL');
  const [dlCredit, setDlCredit] = React.useState('');
  const [dlExam, setDlExam] = React.useState('');
  const [dlSaving, setDlSaving] = React.useState(false);

  // Statement overlay modal state
  const [selectedStmt, setSelectedStmt] = React.useState<StatementDetail | null>(null);
  const [selectedOutcomes, setSelectedOutcomes] = React.useState<ResolvedStatementOutcomes | null>(null);
  const [activeIndividualGrant, setActiveIndividualGrant] =
    React.useState<StatementEditRequestItem | null>(null);
  const [showAllRowsInIndividual, setShowAllRowsInIndividual] = React.useState(false);
  const [showRequestEditForm, setShowRequestEditForm] = React.useState(false);
  const [reqEditScope, setReqEditScope] = React.useState<'INDIVIDUAL' | 'FULL'>('INDIVIDUAL');
  const [reqEditStudentIds, setReqEditStudentIds] = React.useState<string[]>([]);
  const [reqEditReason, setReqEditReason] = React.useState('');
  const [selectedDeadline, setSelectedDeadline] = React.useState<string | null>(null);
  const [editRows, setEditRows] = React.useState<StatementRowItem[]>([]);
  const [editExamDate, setEditExamDate] = React.useState('');
  const [editWrittenStart, setEditWrittenStart] = React.useState('');
  const [editWrittenEnd, setEditWrittenEnd] = React.useState('');
  const [editOralStart, setEditOralStart] = React.useState('');
  const [editOralEnd, setEditOralEnd] = React.useState('');
  const [saving, setSaving] = React.useState(false);
  const [gridSaveStatus, setGridSaveStatus] = React.useState<GridSaveStatus>({ state: 'idle' });
  const [lastEditSource, setLastEditSource] = React.useState<GridEditSource>('input');
  const [gridInvalidCount, setGridInvalidCount] = React.useState(0);
  const [saveConflicts, setSaveConflicts] = React.useState<
    Array<{
      studentName: string;
      field: string;
      serverValue: number | null;
      clientValue: number | null;
    }>
  >([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = React.useState(false);

  // Summary generator state (default: current semester SEM1 per spec)
  const [sumGroupId, setSumGroupId] = React.useState('');
  const [sumPeriod, setSumPeriod] = React.useState<SummaryPeriod>('SEM1');
  const [summary, setSummary] = React.useState<SummaryStatementPayload | null>(null);
  const [generatingSummary, setGeneratingSummary] = React.useState(false);
  const [autoRepeatRo, setAutoRepeatRo] = React.useState(false);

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
          setUnsubmittedStreams(j.unsubmittedStreams || []);
          setUnassignedPracticesCount(Number(j.unassignedPracticesCount || 0));
          setTeacherDraftSummary(j.teacherDraftSummary || { draftCount: 0, fullyFilledCount: 0 });
          setEditRequests(j.editRequests || []);
          if (j.userId) setCurrentUserId(j.userId);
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

  async function sendUnsubmittedReminder(streamId: string) {
    setRemindingStreamId(streamId);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/statements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'REMIND_UNSUBMITTED', streamId }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось отправить напоминание');
        return;
      }
      setNotice(`Напоминание отправлено преподавателю ${j.teacherName || ''}.`);
    } finally {
      setRemindingStreamId(null);
    }
  }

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
      setActiveIndividualGrant(j.activeIndividualGrant || null);
      setShowAllRowsInIndividual(false);
      setShowRequestEditForm(false);
      setReqEditScope('INDIVIDUAL');
      setReqEditStudentIds([]);
      setReqEditReason('');
      setSelectedDeadline(j.deadline || null);
      const serverRows: StatementRowItem[] = j.statement.rows || [];
      let restoredDraft = false;
      try {
        const draftRaw = localStorage.getItem(`etec_stmt_draft_${id}`);
        if (draftRaw && j.statement.status === 'DRAFT') {
          const parsedDraft = JSON.parse(draftRaw) as { updatedAt?: string; rows?: StatementRowItem[] };
          if (Array.isArray(parsedDraft.rows) && parsedDraft.rows.length > 0) {
            const draftById = new Map(parsedDraft.rows.map((dr) => [dr.id, dr]));
            setEditRows(serverRows.map((sr) => draftById.get(sr.id) || sr));
            restoredDraft = true;
          }
        }
      } catch {
        // ignore storage errors
      }
      if (!restoredDraft) {
        setEditRows(serverRows);
      }
      setSaveConflicts([]);
      setHasUnsavedChanges(restoredDraft);
      setGridSaveStatus(restoredDraft ? { state: 'dirty' } : { state: 'idle' });
      if (restoredDraft) {
        setNotice('Восстановлены несохранённые оценки из локального черновика — нажмите «Сохранить».');
      }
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

  React.useEffect(() => {
    if (!selectedStmt || !hasUnsavedChanges) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [selectedStmt, hasUnsavedChanges]);

  React.useEffect(() => {
    if (!selectedStmt) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !showAddStudentModal && !showAllGroupsModal && !showManualCreator) {
        // Don't close overlay if an input inside the ExcelGrid is currently focused
        const tag = (document.activeElement?.tagName || '').toUpperCase();
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        if (hasUnsavedChanges && !window.confirm('Есть несохранённые оценки. Закрыть ведомость без сохранения?')) {
          return;
        }
        setSelectedStmt(null);
        setShowMetaEditor(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedStmt, showAddStudentModal, showAllGroupsModal, showManualCreator, hasUnsavedChanges]);

  async function deleteStatementById(stmtId: string, label: string) {
    if (!window.confirm(`Удалить ведомость ${label}?`)) {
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
          statementId: stmtId,
          action: 'DELETE_STATEMENT',
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось удалить ведомость');
        return;
      }
      if (selectedStmt?.id === stmtId) {
        setSelectedStmt(null);
        setShowMetaEditor(false);
      }
      setNotice('Ведомость удалена.');
      await loadList({ silent: true });
    } finally {
      setSaving(false);
    }
  }

  async function deleteSelectedStatement() {
    if (!selectedStmt) return;
    await deleteStatementById(
      selectedStmt.id,
      `№ ${selectedStmt.number} (${selectedStmt.stream.group.name} — ${selectedStmt.stream.subject.nameRu})`
    );
  }

  async function submitEditRequest(e: React.FormEvent) {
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
          action: 'REQUEST_EDIT',
          scope: reqEditScope,
          studentIds: reqEditScope === 'INDIVIDUAL' ? reqEditStudentIds : [],
          reason: reqEditReason.trim(),
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось отправить заявление');
        return;
      }
      setShowRequestEditForm(false);
      setReqEditStudentIds([]);
      setReqEditReason('');
      setNotice(
        reqEditScope === 'INDIVIDUAL'
          ? 'Онлайн-заявление на индивидуальную ведомость отправлено Зав. отделению.'
          : 'Онлайн-заявление на редактирование всей ведомости отправлено Зав. отделению.'
      );
      await loadList({ silent: true });
      await openStatement(selectedStmt.id, { keepNotice: true });
    } finally {
      setSaving(false);
    }
  }

  async function decideEditRequest(requestId: string, decision: 'APPROVE' | 'REJECT') {
    setError('');
    setNotice('');
    setSaving(true);
    try {
      const res = await fetch('/api/statements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'DECIDE_EDIT_REQUEST',
          requestId,
          decision,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка обработки заявления');
        return;
      }
      setNotice(
        decision === 'APPROVE'
          ? 'Доступ открыт, преподаватель получил уведомление.'
          : 'Заявление отклонено.'
      );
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
          applyAllStreams: dlGroupId === 'ALL',
          groupId: dlGroupId === 'ALL' ? undefined : dlGroupId,
          creditDeadline: dlCredit || null,
          examDeadline: dlExam || null,
        }),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось сохранить дедлайны');
        return;
      }
      const targetName =
        dlGroupId === 'ALL'
          ? 'всех групп колледжа'
          : `группы ${groups.find((g) => g.id === dlGroupId)?.name || ''}`;
      setNotice(`Дедлайны Зачётной и Экзаменационной ведомостей для ${targetName} сохранены, преподаватели уведомлены.`);
      await loadList({ silent: true });
    } finally {
      setDlSaving(false);
    }
  }

  function applyRowCellUpdate(
    r: StatementRowItem,
    field: keyof StatementRowItem,
    raw: string
  ): StatementRowItem {
    if (field === 'ticketNumber') return { ...r, ticketNumber: raw };
    const norm = raw.trim().replace(',', '.');
    const parsedVal = norm === '' ? null : Number(norm);
    const num = parsedVal !== null && Number.isNaN(parsedVal) ? null : parsedVal;
    const next: StatementRowItem = { ...r, [field]: num };
    const cwApplies = Boolean(selectedStmt?.courseworkApplies);

    if (selectedStmt?.type === 'CREDIT') {
      const isRoField =
        field === 'ro1' ||
        field === 'ro2' ||
        field === 'ro3' ||
        field === 'ro4' ||
        field === 'ro5';
      const isAvgInputField = isRoField || field === 'courseworkScore';

      if (field === 'ro1' && autoRepeatRo && num !== null) {
        const activeCount = selectedOutcomes?.activeOutcomes?.length || 0;
        const roFields: Array<'ro1' | 'ro2' | 'ro3' | 'ro4' | 'ro5'> = [
          'ro1',
          'ro2',
          'ro3',
          'ro4',
          'ro5',
        ];
        const fillCount = activeCount > 1 ? Math.min(5, activeCount) : 2;
        for (let k = 1; k < fillCount; k++) {
          next[roFields[k]] = num;
        }
      }

      // Preserve manually entered creditScore; auto-fill only if empty or previously equal to roAvg
      const wasAutoCredit =
        r.creditScore === null ||
        (r.roAvg !== null && Math.abs(r.creditScore - r.roAvg) < 0.01);
      const creditInput = isAvgInputField && wasAutoCredit ? null : next.creditScore;

      const calc = calculateStatementRowScores({
        statementType: 'CREDIT',
        roScores: [next.ro1, next.ro2, next.ro3, next.ro4, next.ro5],
        extraAssessmentEnabled: cwApplies,
        extraAssessmentScore: next.courseworkScore ?? null,
        creditScore: creditInput,
        preserveExistingWhenMissingExtra:
          selectedStmt.status === 'SUBMITTED' || selectedStmt.status === 'APPROVED'
            ? {
                roAvg: r.roAvg,
                creditScore: r.creditScore,
                finalScore: r.finalScore,
                letter: r.letter,
                gpa: r.gpa,
                traditional: r.traditional,
              }
            : null,
      });

      next.roAvg = calc.roAvg;
      next.creditScore = calc.creditScore;
      next.finalScore = calc.finalScore;
      next.letter = calc.letter;
      next.gpa = calc.gpa;
      next.traditional = calc.traditional;
    } else if (selectedStmt?.type === 'EXAM') {
      const calc = calculateStatementRowScores({
        statementType: 'EXAM',
        roScores: [next.ro1, next.ro2, next.ro3, next.ro4, next.ro5],
        extraAssessmentEnabled: cwApplies,
        extraAssessmentScore: next.courseworkScore ?? null,
        admissionRating: next.admissionRating,
        writtenScore: next.writtenScore,
        oralScore: next.oralScore,
        examTotalScore: next.examTotalScore,
        preserveExistingWhenMissingExtra:
          selectedStmt.status === 'SUBMITTED' || selectedStmt.status === 'APPROVED'
            ? {
                roAvg: r.roAvg,
                creditScore: r.creditScore,
                finalScore: r.finalScore,
                letter: r.letter,
                gpa: r.gpa,
                traditional: r.traditional,
              }
            : null,
      });

      next.roAvg = calc.roAvg;
      next.examTotalScore = calc.examTotalScore;
      next.finalScore = calc.finalScore;
      next.letter = calc.letter;
      next.gpa = calc.gpa;
      next.traditional = calc.traditional;
    }

    return next;
  }

  function handleExcelBatchChange(changes: ExcelGridBatchChange[], source: GridEditSource) {
    if (changes.length === 0) return;
    setLastEditSource(source);
    setHasUnsavedChanges(true);
    setGridSaveStatus({ state: 'dirty' });

    setEditRows((prev) => {
      const byRow = new Map<string, ExcelGridBatchChange[]>();
      for (const ch of changes) {
        if (!byRow.has(ch.rowId)) byRow.set(ch.rowId, []);
        byRow.get(ch.rowId)!.push(ch);
      }
      const updated = prev.map((r) => {
        const list = byRow.get(r.id);
        if (!list) return r;
        let cur = r;
        for (const ch of list) {
          cur = applyRowCellUpdate(cur, ch.colKey as keyof StatementRowItem, ch.nextValue);
        }
        return cur;
      });
      if (selectedStmt) {
        try {
          localStorage.setItem(
            `etec_stmt_draft_${selectedStmt.id}`,
            JSON.stringify({ updatedAt: selectedStmt.updatedAt, rows: updated })
          );
        } catch {
          // ignore storage quota
        }
      }
      return updated;
    });
  }

  async function submitAction(
    action:
      | 'SAVE_ROWS'
      | 'SUBMIT'
      | 'APPROVE'
      | 'REOPEN'
      | 'COMPLETE_INDIVIDUAL_EDIT'
      | 'OPEN_COURSEWORK_GRADING',
    forceOverwrite = false
  ) {
    if (!selectedStmt) return;
    if (
      gridInvalidCount > 0 &&
      (action === 'SAVE_ROWS' || action === 'SUBMIT' || action === 'COMPLETE_INDIVIDUAL_EDIT')
    ) {
      setError(`Исправьте ошибки в ячейках (${gridInvalidCount}) перед сохранением.`);
      return;
    }
    setError('');
    setNotice('');
    setSaveConflicts([]);
    setSaving(true);
    setGridSaveStatus({ state: 'saving' });
    try {
      const res = await fetch('/api/statements', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          statementId: selectedStmt.id,
          action,
          expectedUpdatedAt: selectedStmt.updatedAt,
          forceOverwrite,
          editSource: lastEditSource,
          examDate: editExamDate || undefined,
          writtenStart: editWrittenStart || undefined,
          writtenEnd: editWrittenEnd || undefined,
          oralStart: editOralStart || undefined,
          oralEnd: editOralEnd || undefined,
          rows:
            action === 'SAVE_ROWS' ||
            action === 'SUBMIT' ||
            action === 'COMPLETE_INDIVIDUAL_EDIT'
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
                  courseworkScore: r.courseworkScore ?? null,
                  creditScore: r.creditScore,
                }))
              : undefined,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 409 && j.conflict) {
        setSaveConflicts(j.conflicts || []);
        setError(j.error || 'Ведомость изменена другим пользователем');
        setGridSaveStatus({ state: 'error', message: 'Конфликт версий' });
        return;
      }
      if (!res.ok) {
        setError(j.error || 'Ошибка сохранения');
        setGridSaveStatus({ state: 'error', message: j.error });
        return;
      }
      try {
        localStorage.removeItem(`etec_stmt_draft_${selectedStmt.id}`);
      } catch {
        // ignore
      }
      setHasUnsavedChanges(false);
      const hhmm = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
      setGridSaveStatus({ state: 'saved', at: hhmm });
      setNotice(
        action === 'APPROVE'
          ? 'Ведомость утверждена.'
          : action === 'SUBMIT'
          ? 'Ведомость сдана на проверку Зав. отделению и Офис-регистратору.'
          : action === 'REOPEN'
          ? 'Ведомость возвращена в черновик.'
          : action === 'COMPLETE_INDIVIDUAL_EDIT'
          ? 'Индивидуальная ведомость сохранена и закрыта. Зав. отделением уведомлён.'
          : `Данные ведомости сохранены в ${hhmm} и пересчитаны. Теперь можно скачать заполненный Excel!`
      );
      await loadList({ silent: true });
      await openStatement(selectedStmt.id, { keepNotice: true });
    } catch {
      setError('Нет связи с сервером — введённые оценки сохранены локально, повторите сохранение после восстановления сети.');
      setGridSaveStatus({ state: 'error', message: 'Нет связи' });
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
          <SummaryStatementView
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
  const isTeacherRole = role === 'TEACHER' || role === 'CURATOR';

  const individualStudentIdSet = new Set(activeIndividualGrant?.studentIds || []);

  const hasIndividualEditAccess = Boolean(
    selectedStmt &&
      selectedStmt.status === 'APPROVED' &&
      activeIndividualGrant &&
      individualStudentIdSet.size > 0
  );

  const courseworkApplies = Boolean(selectedStmt?.courseworkApplies);
  const courseworkOnlyUnlock = Boolean(
    courseworkApplies &&
      selectedStmt?.stream.courseworkOpenForGrading &&
      (selectedStmt.status === 'SUBMITTED' || selectedStmt.status === 'APPROVED')
  );
  const missingCourseworkLiveCount = courseworkApplies
    ? editRows.filter((r) => r.courseworkScore === null || r.courseworkScore === undefined).length
    : 0;

  const canEditRows = Boolean(
    canFill &&
      selectedStmt &&
      (selectedStmt.status === 'DRAFT' ||
        (selectedStmt.status === 'SUBMITTED' && canUseManualEditor) ||
        role === 'ADMIN' ||
        hasIndividualEditAccess ||
        courseworkOnlyUnlock)
  );

  const canDeleteCard = (st: StatementListItem) =>
    canUseManualEditor || (isTeacherRole && st.status === 'DRAFT');

  const canDeleteSelected = Boolean(
    selectedStmt &&
      (canUseManualEditor ||
        (isTeacherRole &&
          selectedStmt.status === 'DRAFT' &&
          (!currentUserId || selectedStmt.stream.teacher.id === currentUserId)))
  );

  const canRequestEditSelected = Boolean(
    isTeacherRole &&
      selectedStmt &&
      selectedStmt.status === 'APPROVED' &&
      !hasIndividualEditAccess
  );

  const displayedEditRows =
    hasIndividualEditAccess && !showAllRowsInIndividual
      ? editRows.filter((r) => individualStudentIdSet.has(r.student.id))
      : editRows;

  // Separate Distance Learning (ДО) students to bottom of statement UI + dual Excel export
  const regularEditRows = displayedEditRows.filter(
    (r) => !r.student.isDistance && !/дистанц/i.test(r.student.studyForm || '')
  );
  const distanceEditRows = displayedEditRows.filter(
    (r) => Boolean(r.student.isDistance) || /дистанц/i.test(r.student.studyForm || '')
  );
  const hasDistanceSplit =
    !(hasIndividualEditAccess && !showAllRowsInIndividual) &&
    distanceEditRows.length > 0 &&
    regularEditRows.length > 0;

  function triggerBrowserDownload(url: string) {
    const a = document.createElement('a');
    a.href = url;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => a.remove(), 1500);
  }

  function handleExcelDownload(statementId: string) {
    if (hasIndividualEditAccess && !showAllRowsInIndividual) {
      triggerBrowserDownload(
        `/api/statements/export?statementId=${statementId}&format=xlsx&studentIds=${encodeURIComponent(
          (activeIndividualGrant?.studentIds || []).join(',')
        )}`
      );
      return;
    }
    if (hasDistanceSplit) {
      // Download main statement (очная) AND separate distance-learning statement (ДО) automatically
      triggerBrowserDownload(
        `/api/statements/export?statementId=${statementId}&format=xlsx&scope=regular`
      );
      setTimeout(() => {
        triggerBrowserDownload(
          `/api/statements/export?statementId=${statementId}&format=xlsx&scope=distance`
        );
      }, 400);
      setNotice(
        `Скачиваются 2 ведомости: основная (${regularEditRows.length} очн.) и отдельная для ДО (${distanceEditRows.length} студ.).`
      );
      return;
    }
    triggerBrowserDownload(`/api/statements/export?statementId=${statementId}&format=xlsx`);
  }

  const pendingAccessCount = accessRequests.filter((r) => r.status === 'NEW').length;
  const pendingEditRequestsCount = editRequests.filter((r) => r.status === 'PENDING').length;

  const allYearOptions = Array.from(
    new Set([
      ...buildAcademicYearOptions(2026),
      ...statements.map((s) => s.stream.academicYear),
      ...(filterYear !== 'ALL' ? [filterYear] : []),
    ])
  ).sort();

  const activeFilterGroup = groups.find((g) => g.id === filterGroupId) || null;

  const STATUS_ORDER: Record<string, number> = { DRAFT: 0, SUBMITTED: 1, APPROVED: 2 };

  const filteredStatements = statements
    .filter((st) => {
      if (filterYear !== 'ALL' && st.stream.academicYear !== filterYear) return false;
      if (filterGroupId && st.stream.group.id !== filterGroupId) return false;
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (sortBy === 'GROUP_ASC') {
        const gCmp = a.stream.group.name.localeCompare(b.stream.group.name, 'ru');
        if (gCmp !== 0) return gCmp;
        return a.stream.subject.nameRu.localeCompare(b.stream.subject.nameRu, 'ru');
      }
      if (sortBy === 'SUBJECT_ASC') {
        return a.stream.subject.nameRu.localeCompare(b.stream.subject.nameRu, 'ru');
      }
      if (sortBy === 'STATUS') {
        const sCmp = (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
        if (sCmp !== 0) return sCmp;
        return a.stream.group.name.localeCompare(b.stream.group.name, 'ru');
      }
      return 0;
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

      {/* Dept Head Deadlines Management Panel (Per-Group) */}
      {canSetDeadlines && (() => {
        const groupDeadlinesMap = new Map<string, { credit: string | null; exam: string | null }>();
        for (const s of streams) {
          if (!groupDeadlinesMap.has(s.group.id)) {
            groupDeadlinesMap.set(s.group.id, {
              credit: s.creditDeadline ? s.creditDeadline.slice(0, 10) : null,
              exam: s.examDeadline ? s.examDeadline.slice(0, 10) : null,
            });
          }
        }
        const defaultCreditDay = deadlines.creditDefault ? deadlines.creditDefault.slice(0, 10) : '';
        const defaultExamDay = deadlines.examDefault ? deadlines.examDefault.slice(0, 10) : '';
        const customDeadlineGroups = groups.filter((g) => {
          const gd = groupDeadlinesMap.get(g.id);
          if (!gd) return false;
          return (
            (gd.credit && gd.credit !== defaultCreditDay) ||
            (gd.exam && gd.exam !== defaultExamDay)
          );
        });

        const handleDlGroupSelect = (nextGroupId: string) => {
          setDlGroupId(nextGroupId);
          if (nextGroupId === 'ALL') {
            setDlCredit(defaultCreditDay);
            setDlExam(defaultExamDay);
          } else {
            const gd = groupDeadlinesMap.get(nextGroupId);
            setDlCredit(gd?.credit || defaultCreditDay);
            setDlExam(gd?.exam || defaultExamDay);
          }
        };

        return (
        <Card className="border-amber-200/80 bg-amber-50/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-etec-600" />
              Управление дедлайнами ведомостей по группам (Зав. отделением)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <form
              onSubmit={saveDeadlines}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end"
            >
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Группа</label>
                <select
                  value={dlGroupId}
                  onChange={(e) => handleDlGroupSelect(e.target.value)}
                  className="h-10 w-full rounded-xl border border-input bg-white px-3 text-sm font-semibold"
                >
                  <option value="ALL">Все группы колледжа ({groups.length})</option>
                  {groups.map((g) => {
                    const gd = groupDeadlinesMap.get(g.id);
                    const cFmt = gd?.credit
                      ? new Date(gd.credit).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })
                      : '—';
                    const eFmt = gd?.exam
                      ? new Date(gd.exam).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })
                      : '—';
                    return (
                      <option key={g.id} value={g.id}>
                        {g.name} (Зач: {cFmt} / Экз: {eFmt})
                      </option>
                    );
                  })}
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

            {customDeadlineGroups.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[11px]">
                <span className="font-semibold text-slate-500">Индивидуальные дедлайны:</span>
                {customDeadlineGroups.map((g) => {
                  const gd = groupDeadlinesMap.get(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => handleDlGroupSelect(g.id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 py-0.5 font-bold text-[#182840] hover:bg-amber-50 transition"
                    >
                      <span>{g.name}</span>
                      <span className="font-normal text-slate-500">
                        {gd?.credit ? new Date(gd.credit).toLocaleDateString('ru-RU') : '—'} /{' '}
                        {gd?.exam ? new Date(gd.exam).toLocaleDateString('ru-RU') : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
        );
      })()}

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

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="sheets">
            1–2. Зачётные и Экзаменационные ({statements.length})
          </TabsTrigger>
          <TabsTrigger value="summary">
            3. Сводная ведомость (1 год / 3–4 года)
          </TabsTrigger>
          {(canUseManualEditor || editRequests.length > 0) && (
            <TabsTrigger value="edit-requests" className="gap-1.5">
              Заявления на редактирование
              {pendingEditRequestsCount > 0 && (
                <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#EA580C] px-1.5 text-[10px] font-black text-white">
                  {pendingEditRequestsCount}
                </span>
              )}
            </TabsTrigger>
          )}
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

                {/* Sort selector (including Sort by Group!) */}
                <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 h-9">
                  <ArrowUpDown className="h-3.5 w-3.5 text-slate-400" />
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortByOption)}
                    className="bg-transparent text-xs font-bold text-[#182840] focus:outline-none"
                    aria-label="Сортировка ведомостей"
                  >
                    <option value="GROUP_ASC">Сортировка: По группам (А–Я)</option>
                    <option value="UPDATED_DESC">Сортировка: По дате (новые)</option>
                    <option value="STATUS">Сортировка: По статусу</option>
                    <option value="SUBJECT_ASC">Сортировка: По предмету (А–Я)</option>
                  </select>
                </div>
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
                  Создать / открыть ведомость по учебному потоку
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <form
                  onSubmit={createOrSyncStatement}
                  className="flex flex-wrap items-center gap-3"
                >
                  <SearchableSelect
                    value={newStreamId}
                    onChange={setNewStreamId}
                    options={streams
                      .filter((s) => !filterGroupId || s.group.id === filterGroupId)
                      .map((s) => ({
                        value: s.id,
                        label: `${s.subject.nameRu}${
                          s.subgroup && s.subgroup > 0 && !/подгр/i.test(s.subject.nameRu)
                            ? ` (${s.subgroup} подгр.)`
                            : ''
                        }`,
                        group: `Группа ${s.group.name}`,
                        badge: `${s.semester} сем.`,
                        subtitle: `${s.group.name} • ${s.academicYear}`,
                        keywords: `${s.group.name} ${s.code}`,
                      }))}
                    placeholder="Выберите поток (группа + предмет)..."
                    searchPlaceholder="Поиск по группе, предмету, модулю..."
                    className="flex-1 min-w-[260px]"
                  />
                  <select
                    value={newType}
                    onChange={(e) => setNewType(e.target.value as 'CREDIT' | 'EXAM')}
                    className="h-10 rounded-xl border border-input bg-white px-3 text-sm font-semibold"
                  >
                    <option value="CREDIT">Зачётная ведомость (ОН / РО)</option>
                    <option value="EXAM">Экзаменационная ведомость</option>
                  </select>
                  <Button type="submit">
                    <Plus className="h-4 w-4 mr-1" />
                    Сформировать / Открыть
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          {/* Б-33 Teacher Draft Summary Alert */}
          {(role === 'TEACHER' || role === 'CURATOR') && teacherDraftSummary.draftCount > 0 && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="font-extrabold">
                    Не сдано ведомостей: {teacherDraftSummary.draftCount}
                    {teacherDraftSummary.fullyFilledCount > 0
                      ? ` (из них ${teacherDraftSummary.fullyFilledCount} полностью заполнены, но ещё не сданы!)`
                      : ''}
                  </p>
                  <p className="text-amber-900 mt-0.5">
                    Черновики видите только вы. Чтобы оценки попали в сводную и на проверку зав. отделением, откройте ведомость и нажмите «Сдать ведомость».
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Б-33 «Не сданы» block for Dept Head / Registrar / Director / Admin (NO scores, NO draft links!) */}
          {unsubmittedStreams.length > 0 && ['DEPT_HEAD', 'REGISTRAR', 'DIRECTOR', 'ADMIN'].includes(role) && (() => {
            const visibleUnsubmitted = unsubmittedStreams.filter(
              (u) =>
                (!filterGroupId || u.groupId === filterGroupId) &&
                (filterYear === 'ALL' || u.academicYear === filterYear)
            );
            if (visibleUnsubmitted.length === 0) return null;
            return (
              <Card className="border-amber-200 bg-amber-50/40">
                <CardHeader className="py-3 flex flex-row items-center justify-between gap-2">
                  <CardTitle className="text-sm font-extrabold text-[#182840] flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600" />
                    Не сданы ведомости ({visibleUnsubmitted.length})
                    <span className="text-[11px] font-normal text-slate-500">
                      — черновики преподавателей скрыты до сдачи
                      {unassignedPracticesCount > 0
                        ? ` · Практики без преподавателя: ${unassignedPracticesCount} (не считаются незакрытыми)`
                        : ''}
                    </span>
                  </CardTitle>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowUnsubmitted((v) => !v)}
                    className="h-8 text-xs"
                  >
                    {showUnsubmitted ? 'Свернуть' : `Показать список (${visibleUnsubmitted.length})`}
                  </Button>
                </CardHeader>
                {showUnsubmitted && (
                  <CardContent className="p-0 border-t border-amber-200/70 max-h-80 overflow-y-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-amber-100/60 text-slate-700 sticky top-0">
                        <tr>
                          <th className="px-3 py-2 text-left font-bold">Группа</th>
                          <th className="px-3 py-2 text-left font-bold">Предмет</th>
                          <th className="px-3 py-2 text-left font-bold">Преподаватель</th>
                          <th className="px-3 py-2 text-left font-bold">Дедлайн</th>
                          <th className="px-3 py-2 text-left font-bold">Состояние</th>
                          <th className="px-3 py-2 text-right font-bold">Действие</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-100 bg-white">
                        {visibleUnsubmitted.map((u) => (
                          <tr key={u.streamId} className="hover:bg-amber-50/40">
                            <td className="px-3 py-2 font-bold text-[#182840] whitespace-nowrap">
                              {u.groupName}
                            </td>
                            <td className="px-3 py-2 text-slate-800">{u.subjectName}</td>
                            <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                              {u.teacherName}
                            </td>
                            <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                              {u.deadline ? new Date(u.deadline).toLocaleDateString('ru-RU') : '—'}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <Badge variant={u.draftState === 'DRAFT' ? 'warning' : 'outline'} className="text-[10px]">
                                {u.draftState === 'DRAFT' ? 'В черновике' : 'Не создана'}
                              </Badge>
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                disabled={remindingStreamId === u.streamId}
                                onClick={() => void sendUnsubmittedReminder(u.streamId)}
                                className="h-7 px-2.5 text-[11px]"
                              >
                                <Send className="h-3 w-3 mr-1" />
                                {remindingStreamId === u.streamId ? 'Отправка...' : 'Напомнить'}
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </CardContent>
                )}
              </Card>
            );
          })()}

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
                            {st.type === 'CREDIT' ? 'Зачётная' : 'Экзамен'}
                          </Badge>
                          <Badge variant="outline" className="text-[10px] font-semibold bg-slate-50">
                            {st.stream.academicYear} • {st.stream.semester} сем.
                          </Badge>
                        </div>
                        <div className="flex items-center gap-1">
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
                          {canDeleteCard(st) && (
                            <button
                              type="button"
                              title="Удалить ведомость"
                              onClick={(e) => {
                                e.stopPropagation();
                                void deleteStatementById(
                                  st.id,
                                  `№ ${st.number} (${st.stream.group.name} — ${st.stream.subject.nameRu})`
                                );
                              }}
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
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

          {/* OVERLAY MODAL WINDOW FOR OPENED STATEMENT (rendered in document.body portal for true full-viewport centering) */}
          {selectedStmt &&
            typeof document !== 'undefined' &&
            createPortal(
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-[2px] p-2 sm:p-5"
                onClick={() => {
                  setSelectedStmt(null);
                  setShowMetaEditor(false);
                }}
              >
              <div
                className="w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden rounded-2xl bg-white shadow-2xl border border-slate-200"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Modal Top Header */}
                <div className="shrink-0 border-b border-slate-200 bg-white px-5 py-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <Badge variant={selectedStmt.type === 'CREDIT' ? 'secondary' : 'outline'}>
                          {selectedStmt.type === 'CREDIT'
                            ? 'Зачётная ведомость'
                            : 'Экзаменационная ведомость'}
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
                        <Badge
                          variant={
                            selectedStmt.status === 'APPROVED'
                              ? 'success'
                              : selectedStmt.status === 'SUBMITTED'
                              ? 'default'
                              : 'secondary'
                          }
                        >
                          {selectedStmt.status === 'APPROVED'
                            ? 'Утверждена'
                            : selectedStmt.status === 'SUBMITTED'
                            ? 'Сдана'
                            : 'Черновик'}
                        </Badge>
                      </div>
                      <h2 className="text-lg font-extrabold text-[#182840]">
                        № {selectedStmt.number}, группа {selectedStmt.stream.group.name}
                      </h2>
                      {(() => {
                        const subjHdr = buildStatementSubjectHeader({
                          subjectName: selectedStmt.stream.subject.nameRu,
                          module: selectedOutcomes?.module,
                          activeOutcomes: selectedOutcomes?.activeOutcomes,
                        });
                        return (
                          <div className="space-y-0.5 pt-0.5">
                            {subjHdr.prefix && (
                              <p className="text-xs font-extrabold text-[#EA580C]">
                                {subjHdr.prefix}
                              </p>
                            )}
                            <p className="text-sm font-bold text-[#182840] leading-snug">
                              {subjHdr.cleanTitle}
                            </p>
                            <p className="text-xs text-slate-500">
                              Преподаватель: {selectedStmt.stream.teacher.fullName}
                            </p>
                            {(selectedStmt.submitterName || selectedStmt.approverName) && (
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 pt-0.5 text-[11px] text-slate-600">
                                {selectedStmt.submitterName && (
                                  <span>
                                    <strong>Сдал:</strong>{' '}
                                    {selectedStmt.submittedOnBehalfOfTeacher
                                      ? `${selectedStmt.submitterName} за преподавателя ${selectedStmt.stream.teacher.fullName}`
                                      : selectedStmt.submitterName}
                                    {selectedStmt.submittedAt
                                      ? ` (${new Date(selectedStmt.submittedAt).toLocaleString('ru-RU')})`
                                      : ''}
                                  </span>
                                )}
                                {selectedStmt.approverName && (
                                  <span>
                                    <strong>Утвердил:</strong> {selectedStmt.approverName}
                                    {selectedStmt.approvedAt
                                      ? ` (${new Date(selectedStmt.approvedAt).toLocaleString('ru-RU')})`
                                      : ''}
                                  </span>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStmt(null);
                        setShowMetaEditor(false);
                      }}
                      title="Закрыть окно ведомости"
                      aria-label="Закрыть окно ведомости"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Б-33 Draft Status Banners inside opened statement */}
                  {selectedStmt.status === 'DRAFT' && (() => {
                    const filledCount = editRows.filter((r) => r.finalScore !== null).length;
                    const allFilled = editRows.length > 0 && filledCount >= editRows.length;
                    if (selectedStmt.isSupportDraftView) {
                      return (
                        <div className="rounded-xl border border-purple-200 bg-purple-50 px-3.5 py-2.5 text-xs text-purple-900 flex items-center gap-2">
                          <AlertTriangle className="h-4 w-4 text-purple-600 shrink-0" />
                          <span>
                            <strong>Режим поддержки (черновик преподавателя).</strong> Эта ведомость ещё не сдана преподавателем и не участвует в сводной, транскрипте и расчёте стипендии.
                          </span>
                        </div>
                      );
                    }
                    return (
                      <div className="space-y-2">
                        <div className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs text-slate-700">
                          <strong>Черновик.</strong> Оценки видите только вы — в сводную, транскрипт и на утверждение они попадут после нажатия <strong>«Сдать ведомость»</strong>.
                        </div>
                        {allFilled && (
                          <div className="rounded-xl border-2 border-amber-400 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
                            <span className="font-extrabold inline-flex items-center gap-2">
                              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                              Все оценки поставлены ({filledCount}/{editRows.length}), но ведомость не сдана!
                            </span>
                            <Button
                              size="sm"
                              disabled={saving}
                              onClick={() => void submitAction('SUBMIT')}
                              className="h-8 bg-[#EA580C] hover:bg-[#D95B16] text-white font-bold"
                            >
                              <Send className="h-3.5 w-3.5 mr-1" />
                              Сдать ведомость
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Action Buttons Row matching approved mockup */}
                  <div className="flex flex-wrap items-center gap-2">
                    {canUseManualEditor && canEditRows && (
                      <>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="border-[#EA580C]/50 text-[#EA580C] hover:bg-orange-50"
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
                    <button
                      type="button"
                      onClick={() => handleExcelDownload(selectedStmt.id)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-100 transition"
                    >
                      <Download className="h-3.5 w-3.5" />
                      {hasIndividualEditAccess && !showAllRowsInIndividual
                        ? 'Скачать индивидуальный Excel (№130)'
                        : hasDistanceSplit
                        ? `Скачать Excel (2 файла: очн. + ДО)`
                        : 'Скачать Excel (образец №130)'}
                    </button>
                    {hasDistanceSplit && (
                      <a
                        href={`/api/statements/export?statementId=${selectedStmt.id}&format=xlsx&scope=distance`}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-bold text-blue-800 hover:bg-blue-100 transition"
                        title="Скачать отдельную ведомость только для студентов дистанционного обучения"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Только ДО ({distanceEditRows.length})
                      </a>
                    )}
                    <a
                      href={`/api/statements/export?statementId=${selectedStmt.id}&format=pdf`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
                    >
                      <Download className="h-3.5 w-3.5" />
                      PDF
                    </a>

                    {hasIndividualEditAccess ? (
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
                          className="bg-emerald-600 hover:bg-emerald-700"
                          disabled={saving}
                          onClick={() => submitAction('COMPLETE_INDIVIDUAL_EDIT')}
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                          Сохранить и закрыть индивидуальную
                        </Button>
                      </>
                    ) : (
                      canEditRows && (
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
                          {selectedStmt.status === 'DRAFT' && (
                            <div className="inline-flex items-center gap-2 flex-wrap">
                              <Button
                                size="sm"
                                disabled={saving || (courseworkApplies && missingCourseworkLiveCount > 0)}
                                onClick={() => submitAction('SUBMIT')}
                              >
                                <Send className="h-3.5 w-3.5 mr-1" />
                                Сдать ведомость
                              </Button>
                              {courseworkApplies && missingCourseworkLiveCount > 0 && (
                                <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1">
                                  Нет оценки за курсовую у {missingCourseworkLiveCount} студ.
                                </span>
                              )}
                            </div>
                          )}
                          {courseworkApplies &&
                            (selectedStmt.status === 'SUBMITTED' || selectedStmt.status === 'APPROVED') &&
                            missingCourseworkLiveCount > 0 &&
                            role === 'ADMIN' &&
                            !selectedStmt.stream.courseworkOpenForGrading && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="border-[#C9511B] text-[#C9511B] hover:bg-orange-50 font-bold"
                                disabled={saving}
                                onClick={() => submitAction('OPEN_COURSEWORK_GRADING')}
                              >
                                <LockOpen className="h-3.5 w-3.5 mr-1" />
                                Открыть для курсовой
                              </Button>
                            )}
                        </>
                      )
                    )}

                    {canRequestEditSelected && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-[#EA580C] text-[#EA580C] hover:bg-orange-50 font-bold"
                        onClick={() => setShowRequestEditForm((v) => !v)}
                      >
                        <LockOpen className="h-3.5 w-3.5 mr-1" />
                        Редактировать (заявление Зав. отд.)
                      </Button>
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
                    {canDeleteSelected && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                        disabled={saving}
                        onClick={() => void deleteSelectedStatement()}
                      >
                        <Trash2 className="h-3.5 w-3.5 mr-1" />
                        Удалить ведомость
                      </Button>
                    )}
                  </div>
                </div>

                {/* Scrollable Modal Body */}
                <div className="flex-1 overflow-y-auto">
                  {/* Coursework header info bar (Б-32) */}
                  {courseworkApplies && (
                    <div className="border-b border-orange-200 bg-orange-50/70 px-5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#1B2A41]">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center rounded-md bg-[#C9511B] text-white px-2 py-0.5 text-[11px] font-bold">
                          {selectedStmt.type === 'EXAM'
                            ? 'Экзамен и курсовая работа'
                            : 'Зачёт и курсовая работа'}
                        </span>
                        <span className="font-bold">
                          {selectedStmt.stream.subject.hoursTotal || 0} ч, из них курсовая{' '}
                          {selectedStmt.stream.courseworkHours || 16} ч
                        </span>
                        <span className="text-slate-600">
                          · Сред. = (сумма РО + курсовая) : (число РО + 1)
                        </span>
                      </div>
                      {courseworkOnlyUnlock && (
                        <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                          Открыт только столбец «Курсовая» (РО заблокированы)
                        </span>
                      )}
                      {!courseworkOnlyUnlock &&
                        (selectedStmt.status === 'SUBMITTED' || selectedStmt.status === 'APPROVED') &&
                        missingCourseworkLiveCount > 0 && (
                          <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                            Нет оценки за курсовую ({missingCourseworkLiveCount} студ.) — прежний итог сохранён
                          </span>
                        )}
                    </div>
                  )}

                  {/* Active Individual Statement Banner (1-2 students unlocked by Dept Head) */}
                  {hasIndividualEditAccess && activeIndividualGrant && (
                    <div className="border-b border-emerald-200 bg-emerald-50/80 px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-950">
                      <div className="space-y-0.5">
                        <p className="font-extrabold flex items-center gap-1.5">
                          <LockOpen className="h-4 w-4 text-emerald-700" />
                          Открыта индивидуальная ведомость ({activeIndividualGrant.studentNames.length} студ.)
                        </p>
                        <p className="text-emerald-800">
                          Студенты: <strong>{activeIndividualGrant.studentNames.join(', ')}</strong> • Одобрено: {activeIndividualGrant.decidedByName || 'Зав. отделением'}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-8 bg-white text-xs"
                        onClick={() => setShowAllRowsInIndividual((v) => !v)}
                      >
                        {showAllRowsInIndividual
                          ? `Показать только индивидуальных (${activeIndividualGrant.studentNames.length})`
                          : `Показать всю группу (${editRows.length})`}
                      </Button>
                    </div>
                  )}

                  {/* Teacher Online Edit Request Form for APPROVED statement */}
                  {canRequestEditSelected && showRequestEditForm && (
                    <form
                      onSubmit={submitEditRequest}
                      className="border-b border-amber-200 bg-amber-50/60 px-5 py-4 space-y-3"
                    >
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-extrabold text-[#182840]">
                          Онлайн-заявление Зав. отделению на редактирование утверждённой ведомости
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setReqEditScope('INDIVIDUAL')}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                            reqEditScope === 'INDIVIDUAL'
                              ? 'border-[#EA580C] bg-[#EA580C] text-white'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          Индивидуальная ведомость (1–2 студента)
                        </button>
                        <button
                          type="button"
                          onClick={() => setReqEditScope('FULL')}
                          className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                            reqEditScope === 'FULL'
                              ? 'border-[#182840] bg-[#182840] text-white'
                              : 'border-slate-300 bg-white text-slate-700'
                          }`}
                        >
                          Открыть всю ведомость
                        </button>
                      </div>

                      {reqEditScope === 'INDIVIDUAL' && (
                        <div className="space-y-1.5">
                          <label className="block text-[11px] font-bold text-slate-600">
                            Выберите студентов (отмечено: {reqEditStudentIds.length}):
                          </label>
                          <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3 max-h-40 overflow-y-auto rounded-xl border border-amber-200 bg-white p-2.5">
                            {editRows.map((row) => {
                              const checked = reqEditStudentIds.includes(row.student.id);
                              return (
                                <button
                                  key={row.student.id}
                                  type="button"
                                  onClick={() =>
                                    setReqEditStudentIds((prev) =>
                                      prev.includes(row.student.id)
                                        ? prev.filter((id) => id !== row.student.id)
                                        : [...prev, row.student.id]
                                    )
                                  }
                                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs transition ${
                                    checked
                                      ? 'border-[#EA580C] bg-orange-50 font-bold text-[#182840]'
                                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <span
                                    className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                                      checked
                                        ? 'border-[#EA580C] bg-[#EA580C] text-white'
                                        : 'border-slate-300 bg-white'
                                    }`}
                                  >
                                    {checked && <Check className="h-3 w-3" />}
                                  </span>
                                  <span className="truncate">{row.student.user.fullName}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap gap-2 items-center">
                        <Input
                          value={reqEditReason}
                          onChange={(e) => setReqEditReason(e.target.value)}
                          placeholder="Причина заявления (например: пересдача по уважительной причине / техническая ошибка)"
                          className="h-9 flex-1 min-w-[260px] bg-white text-xs"
                          required
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setShowRequestEditForm(false)}
                        >
                          Отмена
                        </Button>
                        <Button
                          type="submit"
                          size="sm"
                          disabled={
                            saving ||
                            (reqEditScope === 'INDIVIDUAL' && reqEditStudentIds.length === 0)
                          }
                        >
                          <Send className="h-3.5 w-3.5 mr-1" />
                          Отправить Зав. отделению
                        </Button>
                      </div>
                    </form>
                  )}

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
                <>
                  <StatementRoPanel
                    statementId={selectedStmt.id}
                    resolved={selectedOutcomes}
                    canEdit={Boolean(canEditRows)}
                    onUpdated={async (msg) => {
                      setNotice(msg);
                      await openStatement(selectedStmt.id, { keepNotice: true });
                    }}
                  />
                  {canEditRows && (
                    <div className="border-b border-slate-100 bg-slate-50/70 px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-[#182840]">
                        <input
                          type="checkbox"
                          checked={autoRepeatRo}
                          onChange={(e) => setAutoRepeatRo(e.target.checked)}
                          className="h-4 w-4 rounded border-slate-300 accent-[#EA580C]"
                        />
                        <span>Авто-повтор оценки: при вводе в первый РО автоматически заполнять остальные РО</span>
                      </label>
                      <span className="text-[11px] text-slate-400">
                        Стрелки и скролл в ячейках отключены для защиты от случайного изменения оценки
                      </span>
                    </div>
                  )}
                </>
              )}

              <div className="p-4">
                {saveConflicts.length > 0 && (
                  <div className="mb-3 rounded-xl border border-amber-300 bg-[#FFF0B8] p-3.5 text-xs text-[#78350F] space-y-2">
                    <p className="font-extrabold">
                      Конфликт версий: ведомость была изменена другим пользователем
                    </p>
                    <div className="max-h-36 overflow-y-auto space-y-1 bg-white/80 rounded p-2 border border-amber-200">
                      {saveConflicts.map((cf, i) => (
                        <p key={i}>
                          <strong>{cf.studentName}</strong> ({cf.field}): на сервере{' '}
                          <strong>{cf.serverValue ?? '—'}</strong>, у вас{' '}
                          <strong>{cf.clientValue ?? '—'}</strong>
                        </p>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="bg-white"
                        onClick={() => {
                          try {
                            localStorage.removeItem(`etec_stmt_draft_${selectedStmt.id}`);
                          } catch {}
                          void openStatement(selectedStmt.id);
                        }}
                      >
                        Загрузить актуальные с сервера
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="bg-[#C9511B] text-white"
                        onClick={() => void submitAction('SAVE_ROWS', true)}
                      >
                        Перезаписать моими значениями
                      </Button>
                    </div>
                  </div>
                )}

                {displayedEditRows.length === 0 ? (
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
                ) : (() => {
                  const orderedRows = hasDistanceSplit
                    ? [...regularEditRows, ...distanceEditRows]
                    : displayedEditRows;
                  const firstDistIdx = hasDistanceSplit ? regularEditRows.length : -1;
                  const rowIsEditable = (row: StatementRowItem) =>
                    Boolean(
                      canEditRows &&
                        (!hasIndividualEditAccess || individualStudentIdSet.has(row.student.id))
                    );

                  const isExam = selectedStmt.type === 'EXAM';
                  const hasLinkedRo = (selectedOutcomes?.activeOutcomes?.length || 0) > 0;
                  const isKazakhGroup = selectedStmt.stream.group.language === 'kk';
                  const cwColLabel = isKazakhGroup
                    ? selectedStmt.stream.courseworkLabelKk || 'Курстық жұмыс'
                    : selectedStmt.stream.courseworkLabelRu || 'Курсовая';
                  const courseworkCol: ExcelGridColumn<StatementRowItem> = {
                    key: 'courseworkScore',
                    label: (
                      <div className="leading-tight">
                        <span className="block font-extrabold text-amber-200">{cwColLabel}</span>
                        <span className="block text-[9px] font-normal text-slate-300">
                          {selectedStmt.stream.courseworkHours || 16} ч
                        </span>
                      </div>
                    ),
                    ariaLabel: cwColLabel,
                    title: `${cwColLabel} (${selectedStmt.stream.courseworkHours || 16} ч — входит в среднее как дополнительный РО)`,
                    align: 'center',
                    widthClass: 'w-20',
                    editable: (r) => rowIsEditable(r),
                    validation: { min: 0, max: 100, allowDecimal: false, rangeErrorMessage: 'Оценка от 0 до 100' },
                    getValue: (r) =>
                      r.courseworkScore !== null && r.courseworkScore !== undefined
                        ? String(r.courseworkScore)
                        : '',
                    cellClassName: (r) =>
                      r.courseworkScore === null || r.courseworkScore === undefined
                        ? 'bg-orange-50/50'
                        : '',
                  };

                  const examCols: Array<ExcelGridColumn<StatementRowItem>> = [
                    {
                      key: '_num',
                      label: '№',
                      ariaLabel: 'Номер',
                      widthClass: 'w-10',
                      stickyLeft: true,
                      stickyLeftClass: 'left-0',
                      editable: false,
                      getValue: (_r, idx) =>
                        String(hasDistanceSplit && idx >= firstDistIdx ? idx - firstDistIdx + 1 : idx + 1),
                    },
                    {
                      key: '_fio',
                      label: 'ФИО обучающегося',
                      ariaLabel: 'ФИО обучающегося',
                      widthClass: 'min-w-[210px]',
                      stickyLeft: true,
                      stickyLeftClass: 'left-10',
                      editable: false,
                      getValue: (r) => r.student.user.fullName,
                      renderDisplay: (r) => {
                        const isDist =
                          Boolean(r.student.isDistance) || /дистанц/i.test(r.student.studyForm || '');
                        return (
                          <div>
                            <p className="font-bold text-[#1B2A41] flex items-center gap-1.5 flex-wrap">
                              <span>{r.student.user.fullName}</span>
                              {isDist && (
                                <span className="inline-flex items-center rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-bold text-blue-800">
                                  ДО
                                </span>
                              )}
                            </p>
                            {r.blockedByDebt && (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-red-700">
                                <AlertTriangle className="h-3 w-3" />
                                Долг: {r.student.tuitionDebt.toLocaleString('ru-RU')} ₸
                              </span>
                            )}
                          </div>
                        );
                      },
                    },
                    {
                      key: 'admissionRating',
                      label: 'РД',
                      ariaLabel: 'Рейтинг допуска',
                      title: 'Рейтинг допуска (из Зачётной ведомости)',
                      align: 'center',
                      widthClass: 'w-20',
                      editable: (r) => !courseworkOnlyUnlock && canUseManualEditor && rowIsEditable(r),
                      validation: { min: 0, max: 100, allowDecimal: true, rangeErrorMessage: 'Оценка от 0 до 100' },
                      getValue: (r) => (r.admissionRating !== null ? String(r.admissionRating) : ''),
                    },
                    ...(courseworkApplies ? [courseworkCol] : []),
                    {
                      key: 'ticketNumber',
                      label: '№ билета',
                      ariaLabel: 'Номер билета',
                      align: 'center',
                      widthClass: 'w-20',
                      editable: (r) => !courseworkOnlyUnlock && rowIsEditable(r),
                      validation: { min: 0, max: 9999, allowDecimal: false, rangeErrorMessage: 'Введите номер билета' },
                      getValue: (r) => r.ticketNumber ?? '',
                    },
                    {
                      key: 'writtenScore',
                      label: 'Письм.',
                      ariaLabel: 'Письменно',
                      align: 'center',
                      widthClass: 'w-20',
                      editable: (r) => !courseworkOnlyUnlock && rowIsEditable(r),
                      validation: { min: 0, max: 100, allowDecimal: false, rangeErrorMessage: 'Оценка от 0 до 100' },
                      getValue: (r) => (r.writtenScore !== null ? String(r.writtenScore) : ''),
                    },
                    {
                      key: 'oralScore',
                      label: 'Устно',
                      ariaLabel: 'Устно',
                      align: 'center',
                      widthClass: 'w-20',
                      editable: (r) => !courseworkOnlyUnlock && rowIsEditable(r),
                      validation: { min: 0, max: 100, allowDecimal: false, rangeErrorMessage: 'Оценка от 0 до 100' },
                      getValue: (r) => (r.oralScore !== null ? String(r.oralScore) : ''),
                    },
                    {
                      key: '_final',
                      label: 'Итого',
                      ariaLabel: 'Итоговый балл',
                      align: 'center',
                      widthClass: 'w-20',
                      editable: false,
                      getValue: (r) => (r.finalScore !== null ? r.finalScore.toFixed(1) : ''),
                      renderDisplay: (r) => (
                        <span className="font-extrabold text-[#C9511B] tabular-nums">
                          {r.finalScore !== null ? r.finalScore.toFixed(1) : '—'}
                        </span>
                      ),
                    },
                    {
                      key: '_letter',
                      label: 'Буква / GPA',
                      ariaLabel: 'Буква и GPA',
                      align: 'center',
                      widthClass: 'w-28',
                      editable: false,
                      getValue: (r) => (r.letter ? `${r.letter} (${r.gpa?.toFixed(2)})` : ''),
                    },
                  ];

                  const creditCols: Array<ExcelGridColumn<StatementRowItem>> = [
                    examCols[0],
                    examCols[1],
                    ...(['ro1', 'ro2', 'ro3', 'ro4', 'ro5'] as const).map((field, idx) => {
                      const lo = selectedOutcomes?.activeOutcomes?.[idx];
                      const isInactive = hasLinkedRo && !lo;
                      return {
                        key: field,
                        label: lo ? (
                          <div className="leading-tight">
                            <span className="block font-extrabold text-white">{lo.code}</span>
                            <span className="block text-[9px] font-normal text-slate-300">{lo.codeKk}</span>
                          </div>
                        ) : (
                          `ОН ${idx + 1}`
                        ),
                        ariaLabel: lo ? `${lo.code} (${lo.titleRu})` : `ОН ${idx + 1}`,
                        title: lo ? `${lo.code} / ${lo.codeKk}: ${lo.titleRu}` : `Результат обучения ${idx + 1}`,
                        align: 'center' as const,
                        widthClass: 'w-16',
                        editable: (r: StatementRowItem) => !courseworkOnlyUnlock && !isInactive && rowIsEditable(r),
                        validation: { min: 0, max: 100, allowDecimal: false, rangeErrorMessage: 'Оценка от 0 до 100' },
                        getValue: (r: StatementRowItem) => (r[field] !== null ? String(r[field]) : ''),
                        cellClassName: () => (isInactive ? 'bg-slate-100/70 text-slate-300' : ''),
                      };
                    }),
                    ...(courseworkApplies ? [courseworkCol] : []),
                    {
                      key: '_roAvg',
                      label: 'Сред.',
                      ariaLabel: 'Средний балл РО',
                      align: 'center',
                      widthClass: 'w-16',
                      editable: false,
                      getValue: (r) => (r.roAvg !== null ? r.roAvg.toFixed(1) : ''),
                    },
                    {
                      key: 'creditScore',
                      label: 'Зачёт',
                      ariaLabel: 'Зачёт',
                      align: 'center',
                      widthClass: 'w-20',
                      editable: (r) => !courseworkOnlyUnlock && rowIsEditable(r),
                      validation: { min: 0, max: 100, allowDecimal: true, rangeErrorMessage: 'Оценка от 0 до 100' },
                      getValue: (r) => (r.creditScore !== null ? String(r.creditScore) : ''),
                    },
                    {
                      key: '_final',
                      label: 'Итог',
                      ariaLabel: 'Итоговый балл',
                      align: 'center',
                      widthClass: 'w-16',
                      editable: false,
                      getValue: (r) => (r.finalScore !== null ? r.finalScore.toFixed(1) : ''),
                      renderDisplay: (r) => (
                        <span className="font-extrabold text-[#C9511B] tabular-nums">
                          {r.finalScore !== null ? r.finalScore.toFixed(1) : '—'}
                        </span>
                      ),
                    },
                    {
                      key: '_letter',
                      label: 'Буква / Трад.',
                      ariaLabel: 'Буква и традиционная оценка',
                      align: 'center',
                      widthClass: 'w-28',
                      editable: false,
                      getValue: (r) => (r.letter ? `${r.letter} • ${r.traditional ?? ''}` : ''),
                    },
                  ];

                  const baseCols = isExam ? examCols : creditCols;
                  if (canUseManualEditor && canEditRows) {
                    baseCols.push({
                      key: '_remove',
                      label: 'Убрать',
                      ariaLabel: 'Убрать студента',
                      align: 'center',
                      widthClass: 'w-12',
                      editable: false,
                      getValue: () => '',
                      renderDisplay: (r) => (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void removeStudentRow(r.id, r.student.user.fullName);
                          }}
                          title="Убрать студента из ведомости"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ),
                    });
                  }

                  return (
                    <ExcelGrid<StatementRowItem>
                      rows={orderedRows}
                      columns={baseCols}
                      readOnly={!canEditRows}
                      getRowLabel={(r) => r.student.user.fullName}
                      onBatchChange={handleExcelBatchChange}
                      onSave={() => void submitAction('SAVE_ROWS')}
                      saveStatus={gridSaveStatus}
                      onInvalidCountChange={setGridInvalidCount}
                      maxHeightClass="max-h-[60vh]"
                      rowClassName={(r) =>
                        r.blockedByDebt
                          ? '!bg-red-50/70'
                          : Boolean(r.student.isDistance) || /дистанц/i.test(r.student.studyForm || '')
                          ? 'bg-blue-50/35'
                          : ''
                      }
                      renderRowPrefix={(_r, idx) =>
                        hasDistanceSplit && idx === firstDistIdx ? (
                          <tr className="bg-blue-50 border-y-2 border-blue-200">
                            <td
                              colSpan={baseCols.length}
                              className="px-3 py-2 text-[11px] font-extrabold text-blue-900"
                            >
                              Дистанционное обучение (ДО — {distanceEditRows.length} студ.) • при скачивании выгружается отдельным Excel-файлом
                            </td>
                          </tr>
                        ) : null
                      }
                    />
                  );
                })()}
              </div>
                </div>
              </div>
            </div>,
              document.body
            )}
        </TabsContent>

        {/* TAB 2B: ONLINE STATEMENT EDIT & INDIVIDUAL STATEMENT REQUESTS */}
        {(canUseManualEditor || editRequests.length > 0) && (
          <TabsContent value="edit-requests" className="space-y-4">
            <Card className="border-slate-200 overflow-hidden">
              <CardHeader className="border-b border-slate-100 pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <LockOpen className="h-5 w-5 text-[#EA580C]" />
                  Онлайн-заявления на редактирование ведомостей и индивидуальные ведомости (1–2 студ.)
                </CardTitle>
              </CardHeader>
              <CardContent className="p-0">
                {editRequests.length === 0 ? (
                  <p className="p-8 text-center text-sm text-slate-500">
                    Заявлений от преподавателей на редактирование утверждённых ведомостей пока нет.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {editRequests.map((req) => (
                      <div
                        key={req.id}
                        className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <Badge variant="outline" className="font-mono text-[10px]">
                              № {req.statementNumber}
                            </Badge>
                            <Badge
                              variant={req.scope === 'INDIVIDUAL' ? 'default' : 'secondary'}
                              className="text-[10px]"
                            >
                              {req.scope === 'INDIVIDUAL'
                                ? `Индивидуальная ведомость (${req.studentNames.length} студ.)`
                                : 'Вся ведомость'}
                            </Badge>
                            <Badge
                              variant={
                                req.status === 'APPROVED' || req.status === 'COMPLETED'
                                  ? 'success'
                                  : req.status === 'REJECTED'
                                  ? 'destructive'
                                  : 'warning'
                              }
                            >
                              {req.status === 'PENDING'
                                ? 'Ожидает решения'
                                : req.status === 'APPROVED'
                                ? 'Доступ открыт'
                                : req.status === 'COMPLETED'
                                ? 'Заполнено и закрыто'
                                : 'Отклонено'}
                            </Badge>
                          </div>
                          <p className="text-sm font-bold text-[#182840]">
                            {req.groupName} — {req.subjectName}
                          </p>
                          <p className="text-xs text-slate-700">
                            Преподаватель: <strong>{req.teacherName}</strong>
                            {req.scope === 'INDIVIDUAL' && req.studentNames.length > 0 && (
                              <>
                                {' '}
                                • Студенты: <strong>{req.studentNames.join(', ')}</strong>
                              </>
                            )}
                          </p>
                          <p className="text-xs text-slate-600">
                            Причина: {req.reason}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            Подано: {new Date(req.createdAt).toLocaleString('ru-RU')}
                            {req.decidedByName ? ` • Решение: ${req.decidedByName}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void openStatement(req.statementId)}
                          >
                            <Eye className="h-3.5 w-3.5 mr-1" />
                            Открыть ведомость
                          </Button>
                          {canUseManualEditor && req.status === 'PENDING' && (
                            <>
                              <Button
                                size="sm"
                                className="bg-emerald-600 hover:bg-emerald-700"
                                disabled={saving}
                                onClick={() => void decideEditRequest(req.id, 'APPROVE')}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 mr-1" />
                                Открыть доступ
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                className="text-red-600 border-red-200 hover:bg-red-50"
                                disabled={saving}
                                onClick={() => void decideEditRequest(req.id, 'REJECT')}
                              >
                                <XCircle className="h-3.5 w-3.5 mr-1" />
                                Отклонить
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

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
                <SearchableSelect
                  value={sumGroupId}
                  onChange={(val) => setSumGroupId(val)}
                  options={groups.map((g) => ({
                    value: g.id,
                    label: `Группа ${g.name}`,
                    group: `${g.course} курс`,
                    badge: `${g.course} к.`,
                  }))}
                  groupOrder={['1 курс', '2 курс', '3 курс', '4 курс']}
                  placeholder="Выберите группу..."
                  searchPlaceholder="Поиск группы..."
                  className="w-60"
                />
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
            <SummaryStatementView
              summary={summary}
              downloadUrl={`/api/statements/summary?groupId=${encodeURIComponent(
                summary.group.id
              )}&period=${encodeURIComponent(summary.period)}&format=xlsx`}
              groups={groups}
              selectedGroupId={sumGroupId}
              onChangeGroup={(nextG) => {
                setSumGroupId(nextG);
                void generateSummary(nextG, sumPeriod);
              }}
              selectedPeriod={sumPeriod}
              onChangePeriod={(nextP) => {
                setSumPeriod(nextP);
                void generateSummary(sumGroupId || summary.group.id, nextP);
              }}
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
