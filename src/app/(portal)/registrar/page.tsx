'use client';

import { buildPortalFileName } from '@/lib/file-name';

import {
  Archive,
  Building2,
  Clock,
  Download,
  FileSpreadsheet,
  FolderTree,
  Pencil,
  Plus,
  RotateCcw,
  Upload,
  Users,
} from 'lucide-react';
import * as React from 'react';
import {
  type EditableStudentItem,
  StudentEditModal,
} from '@/components/student-edit-modal';
import { TimeSlotsEditor } from '@/components/time-slots-editor';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  type ContingentMeta,
  SPECIAL_CATEGORY_LABELS,
  type SpecialCategoryCode,
} from '@/lib/contingent-meta';

interface RegistrarStats {
  total: number;
  active: number;
  archiveTotal?: number;
  academicLeave: number;
  expelled: number;
  graduated: number;
  grantMb: number;
  grantRb: number;
  paid: number;
  debtors: number;
  specialCount: number;
  byCategory: Record<string, number>;
}

interface RegistrarData {
  role?: string;
  canEdit: boolean;
  canEditStudents?: boolean;
  departments: Array<{ id: string; code: string; nameRu: string; nameKk: string }>;
  specialties: Array<{
    id: string;
    code: string;
    nameRu: string;
    qualificationRu: string;
    department: { nameRu: string };
  }>;
  groups: Array<{
    id: string;
    name: string;
    course: number;
    admissionYear: number;
    language: string;
    specialty: { code: string; nameRu: string };
    curator: { fullName: string } | null;
    _count: { students: number };
  }>;
  students: Array<{
    id: string;
    course: number;
    subgroup: number;
    fundingType: string;
    fundingSource: string;
    studyLanguage: string;
    studyForm: string;
    status: string;
    gpa: number;
    isDualEducation: boolean;
    scholarshipAssigned: boolean;
    scholarshipAmount: number;
    tuitionFee: number;
    tuitionPaid: number;
    tuitionDebt: number;
    academicLeaveReason: string | null;
    enrollmentOrderNo: string | null;
    user: { fullName: string; iin: string; email: string; login: string; phone?: string | null };
    group: { id: string; name: string; curator?: { id: string; fullName: string } | null };
    specialty: { id: string; code: string; nameRu: string };
    contingentMeta: ContingentMeta | null;
    _count?: { orderItems: number };
  }>;
  curators: Array<{ id: string; fullName: string }>;
  stats?: RegistrarStats;
}

interface PreviewRow {
  rowNumber: number;
  iin: string;
  fullName: string;
  email: string;
  groupName: string;
  specialtyCode: string;
  course: number;
  fundingSource: string;
  studyLanguage: string;
  status: string;
  scholarshipAssigned: boolean;
  tuitionFee: number;
  tuitionDebt?: number;
  specialCategories?: string[];
  errors: string[];
}

interface ImportSummary {
  total: number;
  valid: number;
  errors: number;
  groupsCount: number;
  specialtiesCount: number;
  grantCount: number;
  paidCount: number;
  activeCount?: number;
  acadLeaveCount: number;
  expelledCount?: number;
  graduatedCount?: number;
  debtorsCount?: number;
  specialCategoriesCount?: number;
  ordersCount?: number;
}

const STATUS_META: Record<string, { label: string; className: string }> = {
  ACTIVE: { label: 'Обучается', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  ACADEMIC_LEAVE: { label: 'Академ. отпуск', className: 'bg-amber-50 text-amber-800 border-amber-200' },
  EXPELLED: { label: 'Отчислен', className: 'bg-red-50 text-red-700 border-red-200' },
  GRADUATED: { label: 'Выпускник', className: 'bg-blue-50 text-blue-700 border-blue-200' },
};

const TONE_CLASS: Record<string, string> = {
  red: 'bg-red-50 text-red-700 border-red-200',
  amber: 'bg-amber-50 text-amber-800 border-amber-200',
  emerald: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  blue: 'bg-blue-50 text-blue-700 border-blue-200',
  purple: 'bg-purple-50 text-purple-700 border-purple-200',
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
};

const CATEGORY_FILTER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Особая категория: все' },
  { value: '__ANY_SPECIAL__', label: 'Все с особыми отметками' },
  { value: '__DEBTORS__', label: 'Должники по оплате' },
  { value: 'ORPHAN', label: 'Сироты / ОБПР' },
  { value: 'DISABILITY', label: 'Инвалидность' },
  { value: 'LARGE_FAMILY', label: 'Многодетная семья' },
  { value: 'ASP', label: 'Получатель АСП' },
  { value: 'SURVIVOR_LOSS', label: 'Потеря кормильца' },
  { value: 'SPECIAL_CHILD_FAMILY', label: 'Особый ребёнок / квота' },
  { value: 'HOT_MEALS', label: 'Горячее питание' },
  { value: 'DISCOUNT', label: 'Скидка на обучение' },
  { value: 'DISTANCE_LEARNING', label: 'Дистанционное (ДО)' },
  { value: 'NON_RESIDENT', label: 'Иногородние' },
  { value: 'GRANT_TRANSFER', label: 'Перевод на грант' },
  { value: 'GROUP_TRANSFER', label: 'Перевод группы / спец.' },
  { value: 'REINSTATED', label: 'Восстановлен' },
  { value: 'ELEVATED_15', label: 'Повыш. стипендия +15%' },
  { value: 'ELEVATED_30', label: 'Повыш. стипендия +30%' },
  { value: 'ELEVATED_75', label: 'Повыш. стипендия +75%' },
  { value: 'NO_SCHOLARSHIP', label: 'Без стипендии (грант)' },
  { value: 'FREE_ATTENDANCE', label: 'Свободное посещение' },
  { value: 'ATTENDANCE_RISK', label: 'Контроль посещаемости' },
  { value: 'MISSING_DOCS', label: 'Нет документов' },
  { value: 'PAYMENT_NOTICE', label: 'Уведомление об оплате' },
  { value: 'PAYMENT_UNPAID', label: 'Нет оплаты' },
];

const PAGE_SIZE = 50;

export default function RegistrarPage() {
  const [data, setData] = React.useState<RegistrarData | null>(null);
  const [activeTab, setActiveTab] = React.useState('students');
  const [search, setSearch] = React.useState('');
  const [filterGroup, setFilterGroup] = React.useState('');
  const [filterSpec, setFilterSpec] = React.useState('');
  const [filterCourse, setFilterCourse] = React.useState('');
  const [filterFunding, setFilterFunding] = React.useState('');
  const [filterCategory, setFilterCategory] = React.useState('');
  const [archiveSearch, setArchiveSearch] = React.useState('');
  const [archiveStatus, setArchiveStatus] = React.useState<'ALL' | 'EXPELLED' | 'ACADEMIC_LEAVE' | 'GRADUATED'>('ALL');
  const [visibleLimit, setVisibleLimit] = React.useState(PAGE_SIZE);
  const [archiveLimit, setArchiveLimit] = React.useState(PAGE_SIZE);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');
  const [showSpecialFilters, setShowSpecialFilters] = React.useState(false);
  const [editingStudent, setEditingStudent] = React.useState<EditableStudentItem | null>(null);

  // Create student form
  const [iin, setIin] = React.useState('');
  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [login, setLogin] = React.useState('');
  const [groupId, setGroupId] = React.useState('');
  const [subgroup, setSubgroup] = React.useState(1);
  const [fundingType, setFundingType] = React.useState<'STATE_GRANT' | 'PAID'>('STATE_GRANT');
  const [restoreCandidate, setRestoreCandidate] = React.useState<{
    fullName: string;
    iin: string;
    groupName: string;
    statusLabel: string;
  } | null>(null);

  // Create group form
  const [gName, setGName] = React.useState('');
  const [gSpecId, setGSpecId] = React.useState('');
  const [gCourse, setGCourse] = React.useState(1);
  const [gCuratorId, setGCuratorId] = React.useState('');

  // NOBD CSV + ETEC Excel import
  const [importFile, setImportFile] = React.useState<File | null>(null);
  const [secondaryFile, setSecondaryFile] = React.useState<File | null>(null);
  const [previewRows, setPreviewRows] = React.useState<PreviewRow[]>([]);
  const [stagedRows, setStagedRows] = React.useState<unknown[]>([]);
  const [importSummary, setImportSummary] = React.useState<ImportSummary | null>(null);
  const [importFormat, setImportFormat] = React.useState('');
  const [importing, setImporting] = React.useState(false);
  const [importProgress, setImportProgress] = React.useState('');
  const [credentialsCsv, setCredentialsCsv] = React.useState('');

  const load = React.useCallback(async () => {
    const res = await fetch('/api/registrar', { cache: 'no-store' });
    if (res.ok) {
      const json: RegistrarData = await res.json();
      setData(json);
      if (!groupId && json.groups[0]) setGroupId(json.groups[0].id);
      if (!gSpecId && json.specialties[0]) setGSpecId(json.specialties[0].id);
    }
  }, [groupId, gSpecId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [search, filterGroup, filterSpec, filterCourse, filterFunding, filterCategory]);

  React.useEffect(() => {
    setArchiveLimit(PAGE_SIZE);
  }, [archiveSearch, archiveStatus]);

  function resetFilters() {
    setSearch('');
    setFilterGroup('');
    setFilterSpec('');
    setFilterCourse('');
    setFilterFunding('');
    setFilterCategory('');
  }

  async function createStudent(e?: React.FormEvent, restoreIfArchived = false) {
    if (e) e.preventDefault();
    setError('');
    setNotice('');
    setRestoreCandidate(null);
    const res = await fetch('/api/registrar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'CREATE_STUDENT',
        iin,
        fullName,
        email,
        login,
        groupId,
        subgroup,
        fundingType,
        restoreIfArchived,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      if (j.canRestore && j.existingStudent) {
        setRestoreCandidate(j.existingStudent);
      }
      setError(j.error || 'Ошибка создания студента');
      return;
    }
    setNotice(
      j.restored
        ? j.message || `Студент ${fullName} восстановлен из архива и зачислен.`
        : `Студент ${fullName} добавлен (пароль по умолчанию: Etec2026!).`
    );
    setIin('');
    setFullName('');
    setEmail('');
    setLogin('');
    setRestoreCandidate(null);
    await load();
  }

  async function createGroup(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const res = await fetch('/api/registrar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'CREATE_GROUP',
        specialtyId: gSpecId,
        name: gName,
        course: gCourse,
        admissionYear: 2026,
        language: 'ru',
        curatorId: gCuratorId || undefined,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка создания группы');
      return;
    }
    setNotice(`Группа ${gName} создана.`);
    setGName('');
    await load();
  }

  async function setStudentSubgroup(studentId: string, nextSub: 1 | 2) {
    await fetch('/api/registrar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'SET_SUBGROUP', studentId, subgroup: nextSub }),
    });
    await load();
  }

  async function analyzeImport() {
    if (!importFile) return;
    setError('');
    setNotice('');
    setImporting(true);
    setImportProgress('Анализ и сверка файлов...');
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      if (secondaryFile) fd.append('secondaryFile', secondaryFile);
      fd.append('commit', 'false');

      const res = await fetch('/api/registrar/import', { method: 'POST', body: fd });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка анализа файла');
        return;
      }
      setPreviewRows(j.preview || []);
      setStagedRows(j.validRows || []);
      setImportSummary(j.summary || null);
      setImportFormat(j.format || '');
    } finally {
      setImporting(false);
      setImportProgress('');
    }
  }

  async function commitChunkedImport() {
    if (stagedRows.length === 0) return;
    setError('');
    setNotice('');
    setImporting(true);
    const BATCH_SIZE = 40;
    let totalCreated = 0;
    let totalUpdated = 0;
    let totalGroups = 0;
    let totalSpecs = 0;
    let totalOrders = 0;
    let totalPayments = 0;
    const allCsvLines: string[] = [];

    try {
      const totalBatches = Math.ceil(stagedRows.length / BATCH_SIZE);
      for (let i = 0; i < totalBatches; i++) {
        const slice = stagedRows.slice(i * BATCH_SIZE, (i + 1) * BATCH_SIZE);
        setImportProgress(
          `Загрузка пакета ${i + 1} из ${totalBatches} (${Math.min(
            (i + 1) * BATCH_SIZE,
            stagedRows.length
          )} / ${stagedRows.length})...`
        );
        const res = await fetch('/api/registrar/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'COMMIT_BATCH',
            format: importFormat,
            rows: slice,
          }),
        });
        const j = await res.json();
        if (!res.ok) {
          setError(j.error || `Ошибка на пакете ${i + 1}`);
          return;
        }
        totalCreated += j.createdCount || 0;
        totalUpdated += j.updatedCount || 0;
        totalGroups += j.createdGroupsCount || 0;
        totalSpecs += j.createdSpecialtiesCount || 0;
        totalOrders += j.ordersLinkedCount || 0;
        totalPayments += j.paymentsRecordedCount || 0;
        if (j.credentialsCsv) {
          const lines = String(j.credentialsCsv).replace(/^\uFEFF/, '').split('\n');
          if (allCsvLines.length === 0 && lines[0]) allCsvLines.push(lines[0]);
          allCsvLines.push(...lines.slice(1).filter(Boolean));
        }
      }

      setPreviewRows([]);
      setStagedRows([]);
      setImportSummary(null);
      setImportFile(null);
      setSecondaryFile(null);
      setCredentialsCsv(allCsvLines.length > 0 ? '\uFEFF' + allCsvLines.join('\n') : '');
      setNotice(
        `Импорт завершён (${importFormat}): создано ${totalCreated}, обновлено ${totalUpdated}, групп: +${totalGroups}, спец.: +${totalSpecs}, приказов: ${totalOrders}, фин. операций: ${totalPayments}.`
      );
      await load();
    } finally {
      setImporting(false);
      setImportProgress('');
    }
  }

  function downloadCredentials() {
    if (!credentialsCsv) return;
    const blob = new Blob([credentialsCsv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildPortalFileName({
      kind: 'STUDENT_LOGINS',
      ext: 'csv',
      date: new Date(),
    });
    a.click();
    URL.revokeObjectURL(url);
  }

  const canEdit = data?.canEdit ?? false;
  const canEditStudents = data?.canEditStudents ?? canEdit;
  const stats = data?.stats;

  // Main contingent tab strictly displays ACTIVE students only — expelled/academic/graduated live in Archive
  const filteredStudents = (data?.students || []).filter((s) => {
    if (s.status !== 'ACTIVE') return false;
    const q = search.trim().toLowerCase();
    if (
      q &&
      !s.user.fullName.toLowerCase().includes(q) &&
      !s.user.iin.includes(q) &&
      !s.group.name.toLowerCase().includes(q) &&
      !(s.group.curator?.fullName || '').toLowerCase().includes(q) &&
      !(s.contingentMeta?.notes || []).join(' ').toLowerCase().includes(q)
    ) {
      return false;
    }
    if (filterGroup && s.group.id !== filterGroup) return false;
    if (filterSpec && s.specialty.id !== filterSpec) return false;
    if (filterCourse && String(s.course) !== filterCourse) return false;
    if (filterFunding === 'GRANT' && s.fundingType !== 'STATE_GRANT') return false;
    if (filterFunding === 'PAID' && s.fundingType !== 'PAID') return false;
    if (filterFunding && filterFunding !== 'GRANT' && filterFunding !== 'PAID' && s.fundingSource !== filterFunding) return false;
    if (filterCategory) {
      const cats = s.contingentMeta?.specialCategories || [];
      if (filterCategory === '__ANY_SPECIAL__') {
        if (cats.length === 0) return false;
      } else if (filterCategory === '__DEBTORS__') {
        if (s.tuitionDebt <= 100000) {
          return false;
        }
      } else if (!cats.includes(filterCategory as SpecialCategoryCode)) {
        return false;
      }
    }
    return true;
  });

  const archiveStudents = (data?.students || []).filter((s) => {
    if (s.status === 'ACTIVE') return false;
    if (archiveStatus !== 'ALL' && s.status !== archiveStatus) return false;
    const q = archiveSearch.trim().toLowerCase();
    if (
      q &&
      !s.user.fullName.toLowerCase().includes(q) &&
      !s.user.iin.includes(q) &&
      !s.group.name.toLowerCase().includes(q) &&
      !(s.contingentMeta?.expulsionReason || '').toLowerCase().includes(q) &&
      !(s.academicLeaveReason || '').toLowerCase().includes(q) &&
      !(s.contingentMeta?.notes || []).join(' ').toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const visibleStudents = filteredStudents.slice(0, visibleLimit);
  const visibleArchive = archiveStudents.slice(0, archiveLimit);
  const archiveCount = stats?.archiveTotal ?? ((stats?.expelled || 0) + (stats?.academicLeave || 0) + (stats?.graduated || 0));
  const hasActiveFilters = Boolean(
    search || filterGroup || filterSpec || filterCourse || filterFunding || filterCategory
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Users className="h-6 w-6 text-etec-600" />
            Контингент и импорт НОБД
          </h1>
          <p className="text-sm text-slate-600">
            Единая база обучающихся ЕТЭК: группы, кураторы, гранты/платное, должники, переводы, академические отпуска, отчисленные и особые категории
          </p>
        </div>
        {!canEdit && (
          <Badge variant="outline" className="text-xs">
            {canEditStudents
              ? 'Редактирование карточек студентов'
              : 'Режим просмотра (только чтение)'}
          </Badge>
        )}
      </div>

      {/* Clickable KPI breakdown bar — active contingent strictly separated from archive */}
      {stats && (
        <div className="grid gap-2.5 grid-cols-2 sm:grid-cols-4 lg:grid-cols-7">
          <button
            type="button"
            onClick={() => {
              resetFilters();
              setActiveTab('students');
            }}
            className={`rounded-xl border p-3 text-left transition ${
              activeTab === 'students' && !hasActiveFilters
                ? 'border-emerald-600 bg-emerald-50 ring-1 ring-emerald-600'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] text-emerald-700">Обучаются сейчас</p>
            <p className="text-xl font-extrabold text-emerald-800">{stats.active}</p>
          </button>
          <button
            type="button"
            onClick={() => {
              resetFilters();
              setFilterFunding('GRANT');
              setActiveTab('students');
            }}
            className={`rounded-xl border p-3 text-left transition ${
              activeTab === 'students' && filterFunding === 'GRANT'
                ? 'border-blue-600 bg-blue-50 ring-1 ring-blue-600'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] text-blue-700">Грант (МБ/РБ)</p>
            <p className="text-xl font-extrabold text-blue-800">
              {stats.grantMb + stats.grantRb}
            </p>
          </button>
          <button
            type="button"
            onClick={() => {
              resetFilters();
              setFilterFunding('PAID');
              setActiveTab('students');
            }}
            className={`rounded-xl border p-3 text-left transition ${
              activeTab === 'students' && filterFunding === 'PAID'
                ? 'border-slate-700 bg-slate-100 ring-1 ring-slate-700'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] text-slate-600">Платное</p>
            <p className="text-xl font-extrabold text-slate-900">{stats.paid}</p>
          </button>
          <button
            type="button"
            onClick={() => {
              resetFilters();
              setFilterCategory('__DEBTORS__');
              setActiveTab('students');
            }}
            className={`rounded-xl border p-3 text-left transition ${
              activeTab === 'students' && filterCategory === '__DEBTORS__'
                ? 'border-red-600 bg-red-50 ring-1 ring-red-600'
                : 'border-red-200 bg-red-50/40 hover:bg-red-50'
            }`}
          >
            <p className="text-[11px] text-red-700">Должники</p>
            <p className="text-xl font-extrabold text-red-800">{stats.debtors}</p>
          </button>
          <button
            type="button"
            onClick={() => {
              resetFilters();
              setFilterCategory('__ANY_SPECIAL__');
              setActiveTab('students');
            }}
            className={`rounded-xl border p-3 text-left transition ${
              activeTab === 'students' && filterCategory === '__ANY_SPECIAL__'
                ? 'border-purple-600 bg-purple-50 ring-1 ring-purple-600'
                : 'border-purple-200 bg-purple-50/40 hover:bg-purple-50'
            }`}
          >
            <p className="text-[11px] text-purple-700">Особые отм.</p>
            <p className="text-xl font-extrabold text-purple-800">{stats.specialCount}</p>
          </button>
          <button
            type="button"
            onClick={() => {
              setArchiveStatus('ACADEMIC_LEAVE');
              setActiveTab('archive');
            }}
            className={`rounded-xl border p-3 text-left transition ${
              activeTab === 'archive' && archiveStatus === 'ACADEMIC_LEAVE'
                ? 'border-amber-600 bg-amber-50 ring-1 ring-amber-600'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] text-amber-700">Академ. (архив)</p>
            <p className="text-xl font-extrabold text-amber-800">{stats.academicLeave}</p>
          </button>
          <button
            type="button"
            onClick={() => {
              setArchiveStatus('EXPELLED');
              setActiveTab('archive');
            }}
            className={`rounded-xl border p-3 text-left transition ${
              activeTab === 'archive' && archiveStatus === 'EXPELLED'
                ? 'border-red-600 bg-red-50 ring-1 ring-red-600'
                : 'border-slate-200 bg-white hover:bg-slate-50'
            }`}
          >
            <p className="text-[11px] text-red-700">Отчислены (архив)</p>
            <p className="text-xl font-extrabold text-red-800">{stats.expelled}</p>
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800 flex flex-wrap items-center justify-between gap-2">
          <span>{notice}</span>
          {credentialsCsv && (
            <Button size="sm" variant="outline" onClick={downloadCredentials}>
              <Download className="h-4 w-4 mr-1" />
              Скачать логины и пароли (.csv)
            </Button>
          )}
        </div>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="students">
            Контингент ({filteredStudents.length})
          </TabsTrigger>
          <TabsTrigger value="archive" className="inline-flex items-center gap-1.5">
            <Archive className="h-3.5 w-3.5" />
            Архив и движение ({archiveCount})
          </TabsTrigger>
          <TabsTrigger value="hierarchy">
            Отделения, специальности ({data?.specialties.length || 0}) и группы ({data?.groups.length || 0})
          </TabsTrigger>
          {canEdit && (
            <TabsTrigger value="import">Импорт НОБД + Excel (.csv / .xlsx)</TabsTrigger>
          )}
          {canEdit && (
            <TabsTrigger value="time-slots" className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              Время занятий (звонки)
            </TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="students" className="space-y-4">
          {/* Quick special-category chips — collapsed behind "Фильтры" for Director (TZ 5.1) */}
          {stats && (
            <div className="space-y-2">
              {!canEdit && (
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setShowSpecialFilters((v) => !v)}
                  >
                    {showSpecialFilters ? 'Скрыть фильтры категорий' : 'Фильтры (особые категории)'}
                  </Button>
                  {hasActiveFilters && (
                    <Button type="button" size="sm" variant="ghost" onClick={resetFilters}>
                      <RotateCcw className="h-3.5 w-3.5 mr-1" />
                      Сбросить
                    </Button>
                  )}
                </div>
              )}

              {(canEdit || showSpecialFilters) && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['ORPHAN', 'Сироты'],
                      ['DISABILITY', 'Инвалидность'],
                      ['LARGE_FAMILY', 'Многодетные'],
                      ['ASP', 'АСП'],
                      ['DISCOUNT', 'Скидки'],
                      ['DISTANCE_LEARNING', 'ДО'],
                      ['GRANT_TRANSFER', 'Перевод на грант'],
                      ['GROUP_TRANSFER', 'Перевод группы'],
                      ['ELEVATED_15', '+15% стип.'],
                      ['NO_SCHOLARSHIP', 'Без стип.'],
                      ['ATTENDANCE_RISK', 'Пропуски'],
                      ['FREE_ATTENDANCE', 'Своб. посещ.'],
                      ['PAYMENT_NOTICE', 'Уведомление'],
                    ] as const
                  ).map(([code, label]) => {
                    const count = stats.byCategory[code] || 0;
                    if (count === 0) return null;
                    const active = filterCategory === code;
                    return (
                      <button
                        key={code}
                        type="button"
                        onClick={() => setFilterCategory(active ? '' : code)}
                        className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition ${
                          active
                            ? 'border-navy-700 bg-navy-700 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {label} ({count})
                      </button>
                    );
                  })}
                  {canEdit && hasActiveFilters && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Сбросить
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Multi-filter bar */}
          <Card className="border-slate-200">
            <CardContent className="p-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-7">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по ФИО, ИИН, группе, куратору, примечанию..."
                className="lg:col-span-2"
              />
              <select
                value={filterSpec}
                onChange={(e) => setFilterSpec(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-2.5 text-xs font-medium"
              >
                <option value="">Все специальности</option>
                {data?.specialties.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} {s.nameRu.slice(0, 30)}
                  </option>
                ))}
              </select>
              <select
                value={filterGroup}
                onChange={(e) => setFilterGroup(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-2.5 text-xs font-medium"
              >
                <option value="">Все группы ({data?.groups.length || 0})</option>
                {data?.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name} ({g._count.students})
                  </option>
                ))}
              </select>
              <select
                value={filterFunding}
                onChange={(e) => setFilterFunding(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-2.5 text-xs font-medium"
              >
                <option value="">Финансирование: все</option>
                <option value="GRANT">Грант (все)</option>
                <option value="MB">МБ (Местный бюджет)</option>
                <option value="RB">РБ (Респ. бюджет)</option>
                <option value="PAID">Платное (самофин.)</option>
              </select>
              <select
                value={filterCategory}
                onChange={(e) => setFilterCategory(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-2.5 text-xs font-medium"
              >
                {CATEGORY_FILTER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
                <select
                  value={filterCourse}
                  onChange={(e) => setFilterCourse(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-white px-2.5 text-xs font-medium"
                >
                  <option value="">Все курсы</option>
                  <option value="1">1 курс</option>
                  <option value="2">2 курс</option>
                  <option value="3">3 курс</option>
                  <option value="4">4 курс</option>
                </select>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-slate-200">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="p-3 text-left">ФИО / ИИН</th>
                    <th className="p-3 text-left">Группа / Куратор / Спец.</th>
                    <th className="p-3 text-left">Особые категории и примечания</th>
                    <th className="p-3 text-center">Финансирование</th>
                    <th className="p-3 text-center">Стипендия / Оплата</th>
                    <th className="p-3 text-center">Статус / Подгр.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleStudents.map((s) => {
                    const meta = s.contingentMeta;
                    const cats = meta?.specialCategories || [];
                    const statusInfo = STATUS_META[s.status] || {
                      label: s.status,
                      className: 'bg-slate-100 text-slate-700 border-slate-200',
                    };
                    const reasonText =
                      s.status === 'EXPELLED'
                        ? meta?.expulsionReason
                        : s.status === 'ACADEMIC_LEAVE'
                        ? s.academicLeaveReason
                        : meta?.notes?.[0];

                    return (
                      <tr
                        key={s.id}
                        className={`hover:bg-slate-50/70 ${
                          s.tuitionDebt > 0
                            ? 'bg-red-50/30'
                            : s.status === 'EXPELLED'
                            ? 'bg-slate-50/50 text-slate-600'
                            : ''
                        }`}
                      >
                        <td className="p-3">
                          <p className="font-bold text-slate-900">{s.user.fullName}</p>
                          <p className="text-xs text-slate-500 font-mono">
                            ИИН: {s.user.iin}
                            {s.user.phone ? ` • ${s.user.phone}` : ''}
                          </p>
                        </td>
                        <td className="p-3">
                          <p className="font-semibold text-slate-900">
                            {s.group.name}{' '}
                            <span className="text-xs font-normal text-slate-500">
                              ({s.course} к., {s.studyLanguage.toUpperCase()})
                            </span>
                          </p>
                          <p className="text-xs text-slate-500">
                            {s.specialty.code} {s.specialty.nameRu.slice(0, 36)}
                          </p>
                          {(s.group.curator?.fullName || meta?.curatorName) && (
                            <p className="text-[11px] text-slate-500 mt-0.5">
                              Куратор: {s.group.curator?.fullName || meta?.curatorName}
                            </p>
                          )}
                        </td>
                        <td className="p-3 max-w-xs">
                          <div className="flex flex-wrap gap-1">
                            {cats.slice(0, 6).map((code) => {
                              const info = SPECIAL_CATEGORY_LABELS[code];
                              if (!info) return null;
                              return (
                                <span
                                  key={code}
                                  title={info.label}
                                  className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                    TONE_CLASS[info.tone] || TONE_CLASS.slate
                                  }`}
                                >
                                  {code === 'DISCOUNT' && meta?.discountPercent
                                    ? `Скидка ${meta.discountPercent}%`
                                    : info.short}
                                </span>
                              );
                            })}
                            {cats.length > 6 && (
                              <span className="text-[10px] text-slate-400 font-semibold">
                                +{cats.length - 6}
                              </span>
                            )}
                          </div>
                          {reasonText && (
                            <p
                              className="text-[11px] text-slate-500 mt-1 line-clamp-2"
                              title={reasonText}
                            >
                              {reasonText}
                            </p>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          <Badge
                            variant={s.fundingType === 'STATE_GRANT' ? 'default' : 'secondary'}
                          >
                            {s.fundingSource === 'MB'
                              ? 'Грант (МБ)'
                              : s.fundingSource === 'RB'
                              ? 'Грант (РБ)'
                              : 'Платное'}
                          </Badge>
                          {s.isDualEducation && (
                            <p className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                              Дуальное
                            </p>
                          )}
                          {meta?.discountPercent && (
                            <p className="text-[10px] text-emerald-700 font-semibold mt-0.5">
                              Скидка {meta.discountPercent}%
                            </p>
                          )}
                        </td>
                        <td className="p-3 text-center text-xs">
                          {s.fundingType === 'STATE_GRANT' ? (
                            s.scholarshipAssigned ? (
                              <div>
                                <span className="font-semibold text-emerald-700">
                                  {s.scholarshipAmount.toLocaleString('ru-RU')} ₸
                                </span>
                                {meta?.stipendTier && (
                                  <p className="text-[10px] text-emerald-600 font-semibold">
                                    {meta.stipendTier}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400">Без стипендии</span>
                            )
                          ) : s.tuitionDebt > 0 ? (
                            <div>
                              <Badge variant="destructive">
                                Долг: {s.tuitionDebt.toLocaleString('ru-RU')} ₸
                              </Badge>
                              {meta?.paymentNote && (
                                <p className="text-[10px] text-red-700 font-semibold mt-0.5">
                                  {meta.paymentNote}
                                </p>
                              )}
                            </div>
                          ) : (
                            <div>
                              <span className="text-emerald-700 font-semibold">
                                {s.tuitionFee > 0
                                  ? `${s.tuitionFee.toLocaleString('ru-RU')} ₸`
                                  : 'Оплачено'}
                              </span>
                              <p className="text-[10px] text-emerald-600">
                                {meta?.paymentStatus === 'PAID' ? 'Подтверждено' : 'Без долга'}
                              </p>
                            </div>
                          )}
                        </td>
                        <td className="p-3 text-center">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusInfo.className}`}
                          >
                            {statusInfo.label}
                          </span>
                          <div className="mt-1.5 flex items-center justify-center gap-1.5">
                            {canEditStudents ? (
                              <div className="inline-flex rounded-md border border-slate-200 overflow-hidden">
                                {[1, 2].map((num) => (
                                  <button
                                    key={num}
                                    type="button"
                                    onClick={() => setStudentSubgroup(s.id, num as 1 | 2)}
                                    className={`px-2 py-0.5 text-[10px] font-bold ${
                                      s.subgroup === num
                                        ? 'bg-navy-700 text-white'
                                        : 'bg-white text-slate-600 hover:bg-slate-50'
                                    }`}
                                  >
                                    П{num}
                                  </button>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[10px] text-slate-500">П{s.subgroup}</span>
                            )}
                            {canEditStudents && (
                              <button
                                type="button"
                                onClick={() => setEditingStudent(s)}
                                title="Редактировать данные студента"
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-etec-400 hover:bg-etec-50 hover:text-etec-700 transition"
                              >
                                <Pencil className="h-2.5 w-2.5" />
                                Изменить
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {visibleStudents.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-sm text-slate-500">
                        По заданным фильтрам студенты не найдены.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {filteredStudents.length > visibleLimit && (
              <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 flex items-center justify-between text-xs text-slate-600">
                <span>
                  Показано {visibleStudents.length} из {filteredStudents.length}
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                  >
                    Показать ещё {Math.min(PAGE_SIZE, filteredStudents.length - visibleLimit)}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setVisibleLimit(filteredStudents.length)}
                  >
                    Показать всех ({filteredStudents.length})
                  </Button>
                </div>
              </div>
            )}
          </Card>

          {canEdit && (
            <Card className="border-slate-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Регистрация нового студента вручную</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={createStudent}
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
                >
                  <Input
                    value={iin}
                    onChange={(e) => setIin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                    placeholder="ИИН (12 цифр)"
                    required
                  />
                  <Input
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="ФИО полностью"
                    required
                  />
                  <Input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="Email"
                    required
                  />
                  <Input
                    value={login}
                    onChange={(e) => setLogin(e.target.value)}
                    placeholder="Логин"
                    required
                  />
                  <select
                    value={groupId}
                    onChange={(e) => setGroupId(e.target.value)}
                    className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    {data?.groups.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name} ({g.specialty.code})
                      </option>
                    ))}
                  </select>
                  <select
                    value={subgroup}
                    onChange={(e) => setSubgroup(Number(e.target.value))}
                    className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    <option value={1}>Подгруппа 1</option>
                    <option value={2}>Подгруппа 2</option>
                  </select>
                  <select
                    value={fundingType}
                    onChange={(e) =>
                      setFundingType(e.target.value as 'STATE_GRANT' | 'PAID')
                    }
                    className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    <option value="STATE_GRANT">Госзаказ (МБ / РБ)</option>
                    <option value="PAID">Платная основа</option>
                  </select>
                  <Button type="submit">
                    <Plus className="h-4 w-4" />
                    Зачислить
                  </Button>
                </form>

                {error && !restoreCandidate && (
                  <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
                    {error}
                  </div>
                )}
                {notice && (
                  <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
                    {notice}
                  </div>
                )}
                {restoreCandidate && (
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
                    <div>
                      <p className="font-bold">
                        Найден в архиве: {restoreCandidate.fullName} (ИИН {restoreCandidate.iin})
                      </p>
                      <p className="text-amber-800 mt-0.5">
                        Прежняя группа: <strong>{restoreCandidate.groupName}</strong> • Статус:{' '}
                        <strong>{restoreCandidate.statusLabel}</strong>. При восстановлении ФИО, группа, подгруппа и форма оплаты обновятся из формы выше.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => void createStudent(undefined, true)}
                      className="bg-[#EA580C] hover:bg-[#D95B16] text-white shrink-0"
                    >
                      Восстановить и зачислить в выбранную группу
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="archive" className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-slate-900 flex items-center gap-2">
                <Archive className="h-4 w-4 text-slate-600" />
                Архив контингента (отчисленные, академический отпуск и выпускники)
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Хранятся отдельно и не включаются в численность действующего контингента ({stats?.active || 0} чел.)
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['ALL', `Все в архиве (${archiveCount})`],
                  ['EXPELLED', `Отчислены (${stats?.expelled || 0})`],
                  ['ACADEMIC_LEAVE', `Академ. отпуск (${stats?.academicLeave || 0})`],
                  ['GRADUATED', `Выпускники (${stats?.graduated || 0})`],
                ] as const
              ).map(([code, label]) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setArchiveStatus(code)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    archiveStatus === code
                      ? 'border-navy-700 bg-navy-700 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <Card className="border-slate-200">
            <CardContent className="p-3.5">
              <Input
                value={archiveSearch}
                onChange={(e) => setArchiveSearch(e.target.value)}
                placeholder="Поиск в архиве по ФИО, ИИН, группе или причине приказа..."
              />
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-slate-200">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="p-3 text-left">ФИО / ИИН</th>
                    <th className="p-3 text-left">Группа / Специальность</th>
                    <th className="p-3 text-center">Финансирование</th>
                    <th className="p-3 text-left">Основание / Примечание</th>
                    <th className="p-3 text-center">Статус</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleArchive.map((s) => {
                    const meta = s.contingentMeta;
                    const statusInfo = STATUS_META[s.status] || {
                      label: s.status,
                      className: 'bg-slate-100 text-slate-700 border-slate-200',
                    };
                    const reasonText =
                      s.status === 'EXPELLED'
                        ? meta?.expulsionReason || meta?.notes?.[0]
                        : s.status === 'ACADEMIC_LEAVE'
                        ? s.academicLeaveReason || meta?.notes?.[0]
                        : meta?.notes?.[0];
                    return (
                      <tr key={s.id} className="hover:bg-slate-50/70">
                        <td className="p-3">
                          <p className="font-semibold text-slate-900">{s.user.fullName}</p>
                          <p className="text-xs text-slate-500 font-mono">ИИН: {s.user.iin}</p>
                        </td>
                        <td className="p-3">
                          <p className="font-semibold text-slate-800">
                            {s.group.name} <span className="text-xs font-normal text-slate-500">({s.course} курс)</span>
                          </p>
                          <p className="text-xs text-slate-500">
                            {s.specialty.code} · {s.specialty.nameRu}
                          </p>
                        </td>
                        <td className="p-3 text-center">
                          <Badge variant={s.fundingType === 'STATE_GRANT' ? 'default' : 'secondary'}>
                            {s.fundingSource === 'MB'
                              ? 'Грант (МБ)'
                              : s.fundingSource === 'RB'
                              ? 'Грант (РБ)'
                              : 'Платное'}
                          </Badge>
                        </td>
                        <td className="p-3 text-xs text-slate-600 max-w-md">
                          {reasonText || '—'}
                        </td>
                        <td className="p-3 text-center">
                          <div className="flex flex-col items-center gap-1.5">
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-bold ${statusInfo.className}`}
                            >
                              {statusInfo.label}
                            </span>
                            {canEditStudents && (
                              <button
                                type="button"
                                onClick={() => setEditingStudent(s)}
                                title="Редактировать данные студента"
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700 hover:border-etec-400 hover:bg-etec-50 hover:text-etec-700 transition"
                              >
                                <Pencil className="h-2.5 w-2.5" />
                                Изменить
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {visibleArchive.length === 0 && (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-sm text-slate-500">
                        В архиве по заданным фильтрам записей не найдено.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {archiveStudents.length > archiveLimit && (
              <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 flex items-center justify-between text-xs text-slate-600">
                <span>
                  Показано {visibleArchive.length} из {archiveStudents.length}
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setArchiveLimit((prev) => prev + PAGE_SIZE)}
                  >
                    Показать ещё {Math.min(PAGE_SIZE, archiveStudents.length - archiveLimit)}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setArchiveLimit(archiveStudents.length)}
                  >
                    Показать всех ({archiveStudents.length})
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </TabsContent>

        <TabsContent value="hierarchy" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="border-slate-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-etec-600" />
                  Отделения ({data?.departments.length || 0})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">
                {data?.departments.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-xl border border-slate-100 bg-slate-50/60 p-3 text-sm"
                  >
                    <p className="font-bold text-slate-900">
                      [{d.code}] {d.nameRu}
                    </p>
                    <p className="text-xs text-slate-500">{d.nameKk}</p>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="border-slate-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <FolderTree className="h-5 w-5 text-etec-600" />
                  Специальности ЕТЭК ({data?.specialties.length || 0})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 max-h-72 overflow-y-auto">
                {data?.specialties.map((sp) => (
                  <div
                    key={sp.id}
                    className="rounded-xl border border-slate-100 bg-slate-50/60 p-2.5 text-xs"
                  >
                    <p className="font-bold text-slate-900">
                      {sp.code} — {sp.nameRu}
                    </p>
                    <p className="text-slate-500 mt-0.5">
                      Квалификация: {sp.qualificationRu}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          {canEdit && (
            <Card className="border-slate-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Создать учебную группу</CardTitle>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={createGroup}
                  className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
                >
                  <Input
                    value={gName}
                    onChange={(e) => setGName(e.target.value)}
                    placeholder="Код группы (напр. МПО 9-26-1)"
                    required
                  />
                  <select
                    value={gSpecId}
                    onChange={(e) => setGSpecId(e.target.value)}
                    className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    {data?.specialties.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.code} {s.nameRu.slice(0, 26)}
                      </option>
                    ))}
                  </select>
                  <select
                    value={gCourse}
                    onChange={(e) => setGCourse(Number(e.target.value))}
                    className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    {[1, 2, 3, 4].map((c) => (
                      <option key={c} value={c}>
                        {c} курс
                      </option>
                    ))}
                  </select>
                  <select
                    value={gCuratorId}
                    onChange={(e) => setGCuratorId(e.target.value)}
                    className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                  >
                    <option value="">Куратор (необязательно)</option>
                    {data?.curators.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName}
                      </option>
                    ))}
                  </select>
                  <Button type="submit">Создать группу</Button>
                </form>
              </CardContent>
            </Card>
          )}

          <Card className="border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b text-xs text-slate-600">
                  <tr>
                    <th className="p-3 text-left">Группа</th>
                    <th className="p-3 text-left">Специальность</th>
                    <th className="p-3 text-center">Курс / Язык</th>
                    <th className="p-3 text-left">Куратор</th>
                    <th className="p-3 text-center">Студентов</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data?.groups.map((g) => (
                    <tr key={g.id} className="hover:bg-slate-50/70">
                      <td className="p-3 font-bold text-slate-900">{g.name}</td>
                      <td className="p-3 text-xs text-slate-600">
                        {g.specialty.code} {g.specialty.nameRu}
                      </td>
                      <td className="p-3 text-center text-xs">
                        {g.course} курс • {g.language.toUpperCase()}
                      </td>
                      <td className="p-3 text-xs text-slate-700">
                        {g.curator?.fullName || '—'}
                      </td>
                      <td className="p-3 text-center font-bold">{g._count.students}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </TabsContent>

        {canEdit && (
          <TabsContent value="import" className="space-y-4">
            <Card className="border-slate-200">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <FileSpreadsheet className="h-5 w-5 text-etec-600" />
                  Импорт контингента: рабочий Excel ЕТЭК (.xlsx) + выгрузка НОБД (.csv)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-slate-600">
                  Загрузите рабочий файл контингента ЕТЭК (листы «26-27 для журналов прав», «01.09.26», «отчисл») и при необходимости добавьте выгрузку НОБД «Контингент.csv» — система объединит оба источника по ИИН/ФИО, автоматически распределит группы, кураторов, гранты/платное, должников, переводы, приказы и особые категории, и загрузит базу пакетами без таймаутов.
                </p>

                <div className="grid gap-3 md:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700">
                      Основной файл (.xlsx или .csv)
                    </label>
                    <Input
                      type="file"
                      accept=".csv,.tsv,.xlsx"
                      onChange={(e) => {
                        setImportFile(e.target.files?.[0] || null);
                        setPreviewRows([]);
                        setStagedRows([]);
                        setImportSummary(null);
                      }}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-700">
                      Второй файл для сверки (необязательно — НОБД .csv)
                    </label>
                    <Input
                      type="file"
                      accept=".csv,.tsv,.xlsx"
                      onChange={(e) => {
                        setSecondaryFile(e.target.files?.[0] || null);
                        setPreviewRows([]);
                        setStagedRows([]);
                        setImportSummary(null);
                      }}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!importFile || importing}
                    onClick={analyzeImport}
                  >
                    <Upload className="h-4 w-4 mr-1" />
                    {importing ? importProgress || 'Анализ...' : 'Проверить и сверить файлы'}
                  </Button>
                  <a
                    href="/api/registrar/import"
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-4 w-4" />
                    Шаблон XLSX
                  </a>
                </div>

                {importSummary && (
                  <div className="space-y-4 pt-2">
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-[11px] text-slate-500">Уникальных ({importFormat})</p>
                        <p className="text-lg font-extrabold text-slate-900">
                          {importSummary.valid} / {importSummary.total}
                        </p>
                      </div>
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                        <p className="text-[11px] text-emerald-700">Активные / Выпуск</p>
                        <p className="text-lg font-extrabold text-emerald-800">
                          {importSummary.activeCount ?? importSummary.valid} / {importSummary.graduatedCount ?? 0}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-[11px] text-slate-500">Групп / Спец.</p>
                        <p className="text-lg font-extrabold text-slate-900">
                          {importSummary.groupsCount} / {importSummary.specialtiesCount}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-[11px] text-slate-500">Грант / Платное</p>
                        <p className="text-lg font-extrabold text-slate-900">
                          {importSummary.grantCount} / {importSummary.paidCount}
                        </p>
                      </div>
                      <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-3">
                        <p className="text-[11px] text-amber-800">Академ / Отчислено</p>
                        <p className="text-lg font-extrabold text-amber-900">
                          {importSummary.acadLeaveCount} / {importSummary.expelledCount ?? 0}
                        </p>
                      </div>
                      <div className="rounded-xl border border-red-200 bg-red-50/60 p-3">
                        <p className="text-[11px] text-red-700">Должники / Приказы</p>
                        <p className="text-lg font-extrabold text-red-800">
                          {importSummary.debtorsCount ?? 0} / {importSummary.ordersCount ?? 0}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">
                        {importProgress ||
                          `Показаны первые ${previewRows.length} строк из ${importSummary.total}`}
                      </p>
                      <Button
                        type="button"
                        disabled={importing || stagedRows.length === 0}
                        onClick={commitChunkedImport}
                      >
                        {importing
                          ? importProgress || 'Выполняется загрузка...'
                          : `Подтвердить и загрузить (${stagedRows.length} студ.)`}
                      </Button>
                    </div>

                    <div className="overflow-x-auto max-h-80 border rounded-xl">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 border-b">
                          <tr>
                            <th className="p-2 text-left">ИИН</th>
                            <th className="p-2 text-left">ФИО</th>
                            <th className="p-2 text-left">Группа</th>
                            <th className="p-2 text-center">Фин.</th>
                            <th className="p-2 text-center">Статус</th>
                            <th className="p-2 text-left">Категории</th>
                            <th className="p-2 text-left">Проверка</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {previewRows.map((r) => (
                            <tr
                              key={`${r.rowNumber}-${r.iin}`}
                              className={r.errors.length ? 'bg-red-50/60' : ''}
                            >
                              <td className="p-2 font-mono">{r.iin}</td>
                              <td className="p-2 font-semibold">{r.fullName}</td>
                              <td className="p-2">{r.groupName}</td>
                              <td className="p-2 text-center">{r.fundingSource}</td>
                              <td className="p-2 text-center">{r.status}</td>
                              <td className="p-2">
                                {(r.specialCategories || []).slice(0, 3).join(', ') || '—'}
                              </td>
                              <td className="p-2">
                                {r.errors.length === 0 ? (
                                  <Badge variant="success">OK</Badge>
                                ) : (
                                  <span className="text-red-700 font-semibold">
                                    {r.errors.join('; ')}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>
        )}

        {canEdit && (
          <TabsContent value="time-slots" className="space-y-4">
            <TimeSlotsEditor />
          </TabsContent>
        )}
      </Tabs>

      {canEditStudents && (
        <StudentEditModal
          student={editingStudent}
          groups={data?.groups || []}
          role={data?.role || ''}
          onClose={() => setEditingStudent(null)}
          onSaved={async (msg) => {
            const savedY = typeof window !== 'undefined' ? window.scrollY : 0;
            setError('');
            setNotice(msg);
            await load();
            if (typeof window !== 'undefined') {
              requestAnimationFrame(() =>
                window.scrollTo({ top: savedY, behavior: 'instant' as ScrollBehavior })
              );
            }
          }}
        />
      )}
    </div>
  );
}
