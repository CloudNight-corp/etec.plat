'use client';

import { SigningRightsPanel } from '@/components/signing-rights-panel';

import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  Briefcase,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Database,
  Download,
  ExternalLink,
  GitBranch,
  GitMerge,
  Globe,
  History,
  KeyRound,
  LifeBuoy,
  Layers,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Shield,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import * as React from 'react';
import { AdminPracticesPanel } from '@/components/admin-practices-panel';
import { AdminRenameSubjects } from '@/components/admin-rename-subjects';
import { AdminSubjectCatalog } from '@/components/admin-subject-catalog';
import { StatementFixPanel } from '@/components/statement-fix-panel';
import { SubgroupSplitManager } from '@/components/subgroup-split-manager';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { SearchableSelect } from '@/components/ui/searchable-select';

type AdminSection =
  | 'STAFF'
  | 'SUBJECT_CATALOG'
  | 'RENAME_SUBJECTS'
  | 'PRACTICES'
  | 'SUBJECTS'
  | 'SUBGROUPS'
  | 'STATEMENT_FIX'
  | 'STUDENTS'
  | 'GROUPS'
  | 'ACCOUNTS'
  | 'ROLES'
  | 'SETTINGS'
  | 'HISTORY'
  | 'SUPPORT';

interface StaffRow {
  id: string;
  fullName: string;
  login: string;
  email: string;
  phone: string | null;
  iin: string;
  role: string;
  isActive: boolean;
  position: string;
  category: string;
  hrStatus: 'WORKING' | 'VACATION' | 'FIRED';
  hrOrderNo: string;
  hrEffectiveDate: string;
  annualHours: number;
  practiceHours?: number;
  rate: number;
  curatedGroups: Array<{ id: string; name: string }>;
  scheduleSlots: string[];
  _count: { teachingStreams: number };
}

interface GroupRow {
  id: string;
  name: string;
  course: number;
  language: string;
  specialtyId: string;
  specialtyName: string;
  curatorId: string | null;
  curatorName: string | null;
  activeStudents: number;
  isCommercial: boolean;
  allowPeSubgroups: boolean;
  departmentId: string;
}

interface StreamRow {
  id: string;
  code: string;
  subgroup: number;
  semester: number;
  academicYear: string;
  courseworkEnabled?: boolean;
  courseworkHours?: number | null;
  courseworkOpenForGrading?: boolean;
  courseworkGradesCount?: number;
  statementsSummary?: Array<{
    id: string;
    number: string;
    type: string;
    status: string;
    filledCoursework: number;
    totalRows: number;
  }>;
  subject: {
    id: string;
    code: string;
    nameRu: string;
    nameKk: string;
    displayName: string;
    hoursTotal: number;
    controlForm: string;
  };
  group: { id: string; name: string; course: number; language: string };
  teacher: { id: string; fullName: string; login: string };
  schedules: Array<{ dayOfWeek: number; pairNumber: number }>;
  _count: { statements: number; grades: number; schedules: number };
}

interface StudentRow {
  id: string;
  userId: string;
  fullName: string;
  iin: string;
  login: string;
  groupId: string;
  groupName: string;
  course: number;
  fundingType: string;
  status: string;
  tuitionDebt: number;
}

interface AccountRow {
  id: string;
  fullName: string;
  login: string;
  iin: string;
  email: string;
  role: string;
  groupName: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
}

interface AuditLogRow {
  id: string;
  entityType: string;
  entityId: string;
  action: string;
  reason: string | null;
  documentRef: string | null;
  createdAt: string;
  actorName: string;
  approverName: string | null;
}

interface SupportTicketRow {
  id: string;
  number: number;
  category: string;
  description: string;
  allowSupportLogin: boolean;
  status: string;
  createdAt: string;
  createdBy: string;
}

interface CollegePayload {
  hoursPerRate: number;
  teachers: StaffRow[];
  groups: GroupRow[];
  specialties: Array<{ id: string; code: string; nameRu: string; departmentId: string }>;
  departments: Array<{ id: string; code: string; nameRu: string; nameKk: string }>;
  subjects: Array<{
    id: string;
    code: string;
    nameRu: string;
    nameKk: string;
    displayName: string;
    hoursTotal: number;
    controlForm: string;
    _count: { streams: number };
  }>;
  streams: StreamRow[];
  practices?: Array<{
    id: string;
    code: string;
    kind: 'PRODUCTION' | 'EDUCATIONAL';
    groupId: string;
    groupName: string;
    groupLanguage: 'kk' | 'ru';
    semester: number;
    moduleNum: number;
    moduleCode: string;
    title: string;
    roLabel: string;
    hoursTotal: number;
    controlRaw: string | null;
    controlLabel: string;
    isMixedControl: boolean;
    dateRange: string;
    teacherId: string | null;
    teacherName: string | null;
    streamId: string | null;
  }>;
  students: StudentRow[];
  accounts: AccountRow[];
  auditLogs: AuditLogRow[];
  settings: Record<string, string>;
  rolePermissions: Record<string, Record<string, boolean>>;
  supportTickets: SupportTicketRow[];
  timeSlots: Array<{ slot: number; start: string; end: string }>;
}

const POSITIONS = [
  'Преподаватель',
  'Старший преподаватель',
  'Преподаватель спецдисциплин',
  'Мастер производственного обучения',
  'Зав. отделением',
  'Офис-регистратор',
  'Диспетчер',
  'Заместитель директора',
  'Директор',
];

const CATEGORIES = [
  'Педагог-мастер',
  'Педагог-исследователь',
  'Педагог-эксперт',
  'Педагог-модератор',
  'Педагог',
  'Без категории',
];

const ROLE_LABELS: Record<string, string> = {
  ADMIN: 'Администратор',
  DIRECTOR: 'Директор',
  DEPT_HEAD: 'Зав. отделением',
  REGISTRAR: 'Офис-регистратор',
  DISPATCHER: 'Диспетчер',
  TEACHER: 'Преподаватель',
  CURATOR: 'Куратор',
  STUDENT: 'Студент',
  PARENT: 'Родитель',
};

const ROLE_COLUMNS: Array<{ key: string; label: string }> = [
  { key: 'DIRECTOR', label: 'Директор' },
  { key: 'DEPT_HEAD', label: 'Зав. отделением' },
  { key: 'REGISTRAR', label: 'Офис-регистратор' },
  { key: 'DISPATCHER', label: 'Диспетчер' },
  { key: 'TEACHER', label: 'Преподаватель' },
];

const PERMISSION_ROWS: Array<{ key: string; label: string }> = [
  { key: 'hire_fire_staff', label: 'Принимать и увольнять сотрудников' },
  { key: 'transfer_hours', label: 'Передавать предметы и часы' },
  { key: 'reset_passwords', label: 'Сбрасывать пароли' },
  { key: 'student_orders', label: 'Переводить и отчислять студентов' },
  { key: 'edit_schedule', label: 'Редактировать расписание' },
  { key: 'grade_students', label: 'Выставлять оценки в журнале и ведомостях' },
  { key: 'unlock_grades', label: 'Разблокировать закрытые ведомости' },
  { key: 'approve_statements', label: 'Утверждать ведомости' },
  { key: 'delete_statements', label: 'Удалять ведомости' },
  { key: 'view_finance', label: 'Смотреть оплату и долги студентов' },
];

const DAY_SHORT: Record<number, string> = {
  1: 'Пн',
  2: 'Вт',
  3: 'Ср',
  4: 'Чт',
  5: 'Пт',
  6: 'Сб',
};

const STUDENT_STATUS_RU: Record<string, { label: string; cls: string }> = {
  ACTIVE: { label: 'Учится', cls: 'bg-[#DCF7E6] text-[#14532D]' },
  ACADEMIC_LEAVE: { label: 'Академ. отпуск', cls: 'bg-[#FFF0B8] text-[#78350F]' },
  EXPELLED: { label: 'Отчислен', cls: 'bg-[#FFDCDC] text-[#7F1D1D]' },
  GRADUATED: { label: 'Выпустился', cls: 'bg-[#ECEFF4] text-[#475569]' },
};

function formatDateRu(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ru-RU');
}

function formatDateTimeRu(iso: string | null | undefined): string {
  if (!iso) return 'Не входил';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminPortalWorkspace() {
  const [data, setData] = React.useState<CollegePayload | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  const [section, setSection] = React.useState<AdminSection>('STAFF');

  // Staff sub-views: list | card | transfer | fire
  const [staffStatusFilter, setStaffStatusFilter] = React.useState<'WORKING' | 'VACATION' | 'FIRED'>('WORKING');
  const [staffSearch, setStaffSearch] = React.useState('');
  const [selectedStaffId, setSelectedStaffId] = React.useState<string | null>(null);
  const [staffMode, setStaffMode] = React.useState<'CARD' | 'TRANSFER' | 'FIRE'>('CARD');

  // Staff card HR edit
  const [hrPosition, setHrPosition] = React.useState('Преподаватель');
  const [hrCategory, setHrCategory] = React.useState('Педагог');
  const [hrOrderNo, setHrOrderNo] = React.useState('');
  const [hrEffectiveDate, setHrEffectiveDate] = React.useState(new Date().toISOString().slice(0, 10));

  // Transfer hours state
  const [transferStreamIds, setTransferStreamIds] = React.useState<string[]>([]);
  const [transferTargetId, setTransferTargetId] = React.useState('');
  const [transferOrderNo, setTransferOrderNo] = React.useState('');
  const [transferDate, setTransferDate] = React.useState(new Date().toISOString().slice(0, 10));

  // Fire state
  const [fireOrderNo, setFireOrderNo] = React.useState('');
  const [fireDate, setFireDate] = React.useState(new Date().toISOString().slice(0, 10));
  const [fireCuratorMap, setFireCuratorMap] = React.useState<Record<string, string>>({});

  // Hire staff modal
  const [hireOpen, setHireOpen] = React.useState(false);
  const [hireName, setHireName] = React.useState('');
  const [hireLogin, setHireLogin] = React.useState('');
  const [hirePosition, setHirePosition] = React.useState('Преподаватель');
  const [hireCategory, setHireCategory] = React.useState('Педагог');
  const [hireRole, setHireRole] = React.useState<'TEACHER' | 'DEPT_HEAD' | 'DISPATCHER' | 'REGISTRAR' | 'DIRECTOR'>('TEACHER');
  const [hirePhone, setHirePhone] = React.useState('');
  const [hirePassword, setHirePassword] = React.useState('Etec2026!');

  // Assign stream / coursework modal (Б-31)
  const [assignOpen, setAssignOpen] = React.useState(false);
  const [assignMode, setAssignMode] = React.useState<'SUBJECT' | 'COURSEWORK'>('SUBJECT');
  const [assignTeacherLocked, setAssignTeacherLocked] = React.useState(false);
  const [assignTeacherId, setAssignTeacherId] = React.useState('');
  const [assignGroupId, setAssignGroupId] = React.useState('');
  const [assignSubjectId, setAssignSubjectId] = React.useState('');
  const [assignNewSubjectName, setAssignNewSubjectName] = React.useState('');
  const [assignHours, setAssignHours] = React.useState(72);
  const [assignSemester, setAssignSemester] = React.useState(1);
  const [assignControlForm, setAssignControlForm] = React.useState<'EXAM' | 'DIFF_CREDIT' | 'PRACTICE'>('DIFF_CREDIT');
  const [assignPracticeId, setAssignPracticeId] = React.useState('');
  const [assignShowAllCatalog, setAssignShowAllCatalog] = React.useState(false);
  const [cwStreamId, setCwStreamId] = React.useState('');
  const [cwHoursInput, setCwHoursInput] = React.useState('16');

  // Subjects & Workload section
  const [streamSearch, setStreamSearch] = React.useState('');
  const [onlyUnassignedStreams, setOnlyUnassignedStreams] = React.useState(false);
  const [editingStream, setEditingStream] = React.useState<StreamRow | null>(null);
  const [editStreamTeacherId, setEditStreamTeacherId] = React.useState('');
  const [editStreamSubjectName, setEditStreamSubjectName] = React.useState('');

  // Students bulk orders section
  const [studentSearch, setStudentSearch] = React.useState('');
  const [studentGroupFilter, setStudentGroupFilter] = React.useState('ALL');
  const [selectedStudentIds, setSelectedStudentIds] = React.useState<string[]>([]);
  const [studentOrderAction, setStudentOrderAction] = React.useState<
    'GROUP_TRANSFER' | 'COURSE_TRANSFER' | 'ACADEMIC_LEAVE' | 'EXPULSION' | 'REINSTATEMENT'
  >('GROUP_TRANSFER');
  const [studentTargetGroupId, setStudentTargetGroupId] = React.useState('');
  const [studentOrderNo, setStudentOrderNo] = React.useState('');
  const [studentOrderDate, setStudentOrderDate] = React.useState(new Date().toISOString().slice(0, 10));

  // Groups section
  const [newGroupName, setNewGroupName] = React.useState('');
  const [newGroupSpecialtyId, setNewGroupSpecialtyId] = React.useState('');
  const [newGroupCourse, setNewGroupCourse] = React.useState(1);

  // Accounts section
  const [accTab, setAccTab] = React.useState<'STAFF' | 'STUDENTS' | 'PARENTS'>('STAFF');
  const [accSearch, setAccSearch] = React.useState('');
  const [selectedAccountIds, setSelectedAccountIds] = React.useState<string[]>([]);

  // Roles matrix section
  const [roleMatrix, setRoleMatrix] = React.useState<Record<string, Record<string, boolean>>>({});

  // Settings section
  const [settingsDraft, setSettingsDraft] = React.useState<Record<string, string>>({});
  const [newDeptName, setNewDeptName] = React.useState('');
  const [yearDryRunReport, setYearDryRunReport] = React.useState<string | null>(null);

  // Support section
  const [ticketCategory, setTicketCategory] = React.useState('Ошибка на сайте');
  const [ticketDesc, setTicketDesc] = React.useState('');
  const [ticketAllowLogin, setTicketAllowLogin] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const res = await fetch('/api/admin/college', { cache: 'no-store' });
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        setError(j.error || 'Нет доступа к админ-панели');
        return;
      }
      const j: CollegePayload = await res.json();
      setData(j);
      setRoleMatrix(j.rolePermissions || {});
      setSettingsDraft({
        college_name_ru: j.settings.college_name_ru || 'Евразийский технико-экономический колледж',
        college_name_kk: j.settings.college_name_kk || 'Еуразиялық техникалық-экономикалық колледж',
        current_academic_year: j.settings.current_academic_year || '2026-2027',
        hours_per_rate: j.settings.hours_per_rate || '720',
        debt_threshold_kzt: j.settings.debt_threshold_kzt || '50000',
        temp_password_hours: j.settings.temp_password_hours || '24',
        grade_lock_hours: j.settings.grade_lock_hours || '48',
        pe_subgroup_min_students: j.settings.pe_subgroup_min_students || '20',
        seo_yandex_verification: j.settings.seo_yandex_verification || '',
        seo_google_verification: j.settings.seo_google_verification || '',
      });
      if (!newGroupSpecialtyId && j.specialties[0]) {
        setNewGroupSpecialtyId(j.specialties[0].id);
      }
      if (!studentTargetGroupId && j.groups[0]) {
        setStudentTargetGroupId(j.groups[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [newGroupSpecialtyId, studentTargetGroupId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function runAction(payload: Record<string, unknown>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await fetch('/api/admin/college', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error || 'Не удалось выполнить операцию');
        return null;
      }
      if (j.message) setNotice(j.message);
      await load();
      return j;
    } finally {
      setBusy(false);
    }
  }

  const hoursPerRate = data?.hoursPerRate || 720;

  const selectedStaff = React.useMemo(
    () => (selectedStaffId ? data?.teachers.find((t) => t.id === selectedStaffId) || null : null),
    [data?.teachers, selectedStaffId]
  );

  const selectedStaffStreams = React.useMemo(
    () => (selectedStaffId ? (data?.streams || []).filter((s) => s.teacher.id === selectedStaffId) : []),
    [data?.streams, selectedStaffId]
  );

  const selectedStaffHistory = React.useMemo(() => {
    if (!selectedStaff) return [];
    const nameLower = selectedStaff.fullName.toLowerCase();
    return (data?.auditLogs || []).filter(
      (a) => a.entityId === selectedStaff.id || a.action.toLowerCase().includes(nameLower)
    );
  }, [data?.auditLogs, selectedStaff]);

  function openStaffCard(emp: StaffRow) {
    setSelectedStaffId(emp.id);
    setStaffMode('CARD');
    setHrPosition(emp.position || 'Преподаватель');
    setHrCategory(emp.category || 'Педагог');
    setHrOrderNo(emp.hrOrderNo || '');
    setHrEffectiveDate(emp.hrEffectiveDate || new Date().toISOString().slice(0, 10));
    setNotice('');
    setError('');
  }

  function openTransferView(emp: StaffRow, preselectStreamIds?: string[]) {
    setSelectedStaffId(emp.id);
    setStaffMode('TRANSFER');
    const empStreams = (data?.streams || []).filter((s) => s.teacher.id === emp.id);
    setTransferStreamIds(
      preselectStreamIds && preselectStreamIds.length > 0
        ? preselectStreamIds
        : empStreams.slice(0, 1).map((s) => s.id)
    );
    const firstOther = (data?.teachers || []).find(
      (t) => t.id !== emp.id && t.hrStatus === 'WORKING'
    );
    setTransferTargetId(firstOther?.id || '');
    setTransferOrderNo('');
    setTransferDate(new Date().toISOString().slice(0, 10));
  }

  function openFireView(emp: StaffRow) {
    setSelectedStaffId(emp.id);
    setStaffMode('FIRE');
    setFireOrderNo('');
    setFireDate(new Date().toISOString().slice(0, 10));
    const map: Record<string, string> = {};
    for (const g of emp.curatedGroups) {
      map[g.id] = '';
    }
    setFireCuratorMap(map);
  }

  const workingCount = (data?.teachers || []).filter((t) => t.hrStatus === 'WORKING').length;
  const vacationCount = (data?.teachers || []).filter((t) => t.hrStatus === 'VACATION').length;
  const firedCount = (data?.teachers || []).filter((t) => t.hrStatus === 'FIRED').length;

  const filteredStaff = React.useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    return (data?.teachers || []).filter((t) => {
      if (t.hrStatus !== staffStatusFilter) return false;
      if (!q) return true;
      return (
        t.fullName.toLowerCase().includes(q) ||
        t.position.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.login.toLowerCase().includes(q) ||
        t.curatedGroups.some((g) => g.name.toLowerCase().includes(q))
      );
    });
  }, [data?.teachers, staffStatusFilter, staffSearch]);

  const unassignedStreamsCount = React.useMemo(() => {
    const teacherById = new Map((data?.teachers || []).map((t) => [t.id, t]));
    return (data?.streams || []).filter((st) => {
      const t = teacherById.get(st.teacher.id);
      return !t || t.hrStatus !== 'WORKING';
    }).length;
  }, [data?.streams, data?.teachers]);

  const filteredStreams = React.useMemo(() => {
    const q = streamSearch.trim().toLowerCase();
    const teacherById = new Map((data?.teachers || []).map((t) => [t.id, t]));
    return (data?.streams || []).filter((st) => {
      if (onlyUnassignedStreams) {
        const t = teacherById.get(st.teacher.id);
        if (t && t.hrStatus === 'WORKING') return false;
      }
      if (!q) return true;
      return (
        st.subject.displayName.toLowerCase().includes(q) ||
        st.group.name.toLowerCase().includes(q) ||
        st.teacher.fullName.toLowerCase().includes(q)
      );
    });
  }, [data?.streams, data?.teachers, streamSearch, onlyUnassignedStreams]);

  const filteredStudents = React.useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return (data?.students || []).filter((s) => {
      if (studentGroupFilter !== 'ALL' && s.groupId !== studentGroupFilter) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        s.groupName.toLowerCase().includes(q) ||
        s.iin.includes(q)
      );
    });
  }, [data?.students, studentGroupFilter, studentSearch]);

  const filteredAccounts = React.useMemo(() => {
    const q = accSearch.trim().toLowerCase();
    return (data?.accounts || []).filter((a) => {
      const isStudent = a.role === 'STUDENT';
      const isParent = a.role === 'PARENT';
      if (accTab === 'STUDENTS' && !isStudent) return false;
      if (accTab === 'PARENTS' && !isParent) return false;
      if (accTab === 'STAFF' && (isStudent || isParent)) return false;
      if (!q) return true;
      return (
        a.fullName.toLowerCase().includes(q) ||
        a.login.toLowerCase().includes(q) ||
        (a.groupName || '').toLowerCase().includes(q)
      );
    });
  }, [data?.accounts, accTab, accSearch]);

  // Transfer calculations
  const transferSelectedStreams = React.useMemo(
    () => selectedStaffStreams.filter((s) => transferStreamIds.includes(s.id)),
    [selectedStaffStreams, transferStreamIds]
  );
  const transferHoursSum = transferSelectedStreams.reduce((a, s) => a + (s.subject.hoursTotal || 0), 0);
  const transferSlotKeys = React.useMemo(() => {
    const set = new Set<string>();
    for (const s of transferSelectedStreams) {
      for (const sc of s.schedules || []) {
        set.add(`${sc.dayOfWeek}:${sc.pairNumber}`);
      }
    }
    return set;
  }, [transferSelectedStreams]);

  const navItems: Array<{
    key: AdminSection;
    group: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { key: 'STAFF', group: 'КАДРЫ И УЧЁБА', label: 'Сотрудники', icon: Users, badge: workingCount },
    { key: 'SUBJECT_CATALOG', group: 'КАДРЫ И УЧЁБА', label: 'Справочник предметов', icon: BookOpen, badge: data?.subjects.length },
    { key: 'RENAME_SUBJECTS', group: 'КАДРЫ И УЧЁБА', label: 'Названия в группах (Б-36)', icon: Pencil },
    { key: 'PRACTICES', group: 'КАДРЫ И УЧЁБА', label: 'Практики групп (Б-37)', icon: Briefcase, badge: data?.practices?.length },
    {
      key: 'SUBJECTS',
      group: 'КАДРЫ И УЧЁБА',
      label: 'Потоки и нагрузка',
      icon: Layers,
      badge: unassignedStreamsCount > 0 ? unassignedStreamsCount : undefined,
    },
    { key: 'SUBGROUPS', group: 'КАДРЫ И УЧЁБА', label: 'Подгруппы (Б-28)', icon: GitBranch },
    { key: 'STATEMENT_FIX', group: 'КАДРЫ И УЧЁБА', label: 'Дубли и правка (Б-29/30)', icon: GitMerge },
    { key: 'STUDENTS', group: 'КАДРЫ И УЧЁБА', label: 'Студенты', icon: UserCheck },
    { key: 'GROUPS', group: 'КАДРЫ И УЧЁБА', label: 'Группы', icon: Layers },
    { key: 'ACCOUNTS', group: 'ДОСТУП И КОНТРОЛЬ', label: 'Учётные записи', icon: KeyRound },
    { key: 'ROLES', group: 'ДОСТУП И КОНТРОЛЬ', label: 'Роли и доступы', icon: Shield },
    { key: 'SETTINGS', group: 'СИСТЕМА', label: 'Настройки колледжа', icon: Settings },
    { key: 'HISTORY', group: 'СИСТЕМА', label: 'История изменений', icon: History },
    { key: 'SUPPORT', group: 'СИСТЕМА', label: 'Техподдержка', icon: LifeBuoy },
  ];

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
        Загрузка панели администрирования ЕТЭК...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#1B2A41] flex items-center gap-2">
            <Shield className="h-6 w-6 text-[#C9511B]" />
            Администрирование ЕТЭК
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Кадры, ставки и передача часов, контингент, группы, права доступа, аудит приказов и настройки колледжа
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void load()}
          disabled={busy}
          className="h-9 border-slate-200 bg-white text-[#1B2A41]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
          Обновить данные
        </Button>
      </div>

      {/* Notices */}
      {error && (
        <div className="rounded-lg border border-red-200 bg-[#FFDCDC] px-4 py-3 text-xs font-semibold text-[#7F1D1D] flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-[#DCF7E6] px-4 py-3 text-xs font-semibold text-[#14532D] flex items-center justify-between gap-2">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Main Split Layout: Sub-sidebar + Content */}
      <div className="grid gap-5 lg:grid-cols-[235px_minmax(0,1fr)] items-start">
        {/* Admin Sub-Sidebar */}
        <aside className="rounded-xl border border-slate-200 bg-white p-3 space-y-4 lg:sticky lg:top-4">
          {['КАДРЫ И УЧЁБА', 'ДОСТУП И КОНТРОЛЬ', 'СИСТЕМА'].map((grp) => (
            <div key={grp} className="space-y-1">
              <p className="px-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {grp}
              </p>
              {navItems
                .filter((it) => it.group === grp)
                .map((it) => {
                  const Icon = it.icon;
                  const active = section === it.key;
                  return (
                    <button
                      key={it.key}
                      type="button"
                      onClick={() => {
                        setSection(it.key);
                        if (it.key === 'STAFF') {
                          setSelectedStaffId(null);
                          setStaffMode('CARD');
                        }
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold transition text-left ${
                        active
                          ? 'bg-[#FDF2EA] text-[#C9511B] border-l-[3px] border-[#C9511B]'
                          : 'text-[#1B2A41] hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-[#C9511B]' : 'text-slate-400'}`} />
                        <span className="truncate">{it.label}</span>
                      </span>
                      {it.badge !== undefined && (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                            it.key === 'SUBJECTS'
                              ? 'bg-[#FFF0B8] text-[#78350F]'
                              : active
                              ? 'bg-[#C9511B] text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {it.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
            </div>
          ))}
        </aside>

        {/* Active Section Workspace */}
        <div className="min-w-0 space-y-5">
          {/* =================================================================
              SECTION 1: СОТРУДНИКИ (Pages 1–4)
          ================================================================== */}
          {section === 'STAFF' && !selectedStaff && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-extrabold text-[#1B2A41]">Сотрудники</h2>
                  <p className="text-xs text-slate-500">
                    Кадровый состав, кураторство и нагрузка в часах ({hoursPerRate} ч = 1 ставка)
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={() => setHireOpen(true)}
                  className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                >
                  <UserPlus className="h-4 w-4" />
                  Принять сотрудника
                </Button>
              </div>

              {/* Filter pills + search */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 gap-1">
                  {(
                    [
                      { k: 'WORKING', label: `Работают (${workingCount})` },
                      { k: 'VACATION', label: `В отпуске (${vacationCount})` },
                      { k: 'FIRED', label: `Уволены (${firedCount})` },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.k}
                      type="button"
                      onClick={() => setStaffStatusFilter(tab.k)}
                      className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                        staffStatusFilter === tab.k
                          ? 'bg-[#1B2A41] text-white'
                          : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={staffSearch}
                    onChange={(e) => setStaffSearch(e.target.value)}
                    placeholder="Найти сотрудника..."
                    className="pl-9 bg-white h-9"
                  />
                </div>
              </div>

              {/* Staff Table */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="bg-[#1B2A41] text-white text-left text-xs">
                        <th className="px-4 py-3 font-semibold">ФИО</th>
                        <th className="px-3 py-3 font-semibold">Должность</th>
                        <th className="px-3 py-3 font-semibold">Категория</th>
                        <th className="px-3 py-3 font-semibold">Куратор</th>
                        <th className="px-3 py-3 font-semibold text-right">Часы в год</th>
                        <th className="px-3 py-3 font-semibold text-center">Ставка</th>
                        <th className="px-3 py-3 font-semibold">Статус</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredStaff.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="p-8 text-center text-xs text-slate-400">
                            Сотрудники по выбранному фильтру не найдены.
                          </td>
                        </tr>
                      ) : (
                        filteredStaff.map((emp) => {
                          const overload = emp.rate > 1.5;
                          const underload = emp.annualHours > 0 && emp.rate < 0.5;
                          return (
                            <tr
                              key={emp.id}
                              onClick={() => openStaffCard(emp)}
                              className="cursor-pointer hover:bg-[#F7F9FC] transition"
                            >
                              <td className="px-4 py-3">
                                <p className="font-bold text-[#1B2A41]">{emp.fullName}</p>
                                <p className="text-[11px] text-slate-400 font-mono">{emp.login}</p>
                              </td>
                              <td className="px-3 py-3 text-slate-700">{emp.position}</td>
                              <td className="px-3 py-3 text-slate-600">{emp.category}</td>
                              <td className="px-3 py-3 text-slate-600">
                                {emp.curatedGroups.length > 0
                                  ? emp.curatedGroups.map((g) => g.name).join(', ')
                                  : '—'}
                              </td>
                              <td className="px-3 py-3 text-right font-bold tabular-nums text-[#1B2A41]">
                                {emp.annualHours} ч
                              </td>
                              <td className="px-3 py-3 text-center">
                                <span
                                  className={`inline-block rounded-md px-2 py-0.5 text-xs font-bold tabular-nums ${
                                    overload
                                      ? 'bg-[#FFDCDC] text-[#7F1D1D]'
                                      : underload
                                      ? 'bg-[#FFF0B8] text-[#78350F]'
                                      : 'bg-slate-100 text-[#1B2A41]'
                                  }`}
                                >
                                  {emp.rate.toFixed(2)}
                                </span>
                              </td>
                              <td className="px-3 py-3">
                                <span
                                  className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                    emp.hrStatus === 'WORKING'
                                      ? 'bg-[#DCF7E6] text-[#14532D]'
                                      : emp.hrStatus === 'VACATION'
                                      ? 'bg-[#FFF0B8] text-[#78350F]'
                                      : 'bg-[#ECEFF4] text-[#475569]'
                                  }`}
                                >
                                  {emp.hrStatus === 'WORKING'
                                    ? 'Работает'
                                    : emp.hrStatus === 'VACATION'
                                    ? 'В отпуске'
                                    : 'Уволен'}
                                </span>
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="border-t border-slate-100 bg-[#F7F9FC] px-4 py-2.5 text-[11px] text-slate-500">
                  1 ставка = {hoursPerRate} часов. Красным отмечена перегрузка больше 1.5 ставки, жёлтым — меньше 0.5. Нажмите на строку, чтобы открыть карточку сотрудника.
                </div>
              </div>
            </div>
          )}

          {/* PAGE 2: КАРТОЧКА СОТРУДНИКА */}
          {section === 'STAFF' && selectedStaff && staffMode === 'CARD' && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => setSelectedStaffId(null)}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-[#1B2A41]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Назад к сотрудникам
              </button>

              <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-extrabold text-[#1B2A41]">{selectedStaff.fullName}</h2>
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                        selectedStaff.hrStatus === 'WORKING'
                          ? 'bg-[#DCF7E6] text-[#14532D]'
                          : selectedStaff.hrStatus === 'VACATION'
                          ? 'bg-[#FFF0B8] text-[#78350F]'
                          : 'bg-[#ECEFF4] text-[#475569]'
                      }`}
                    >
                      {selectedStaff.hrStatus === 'WORKING'
                        ? 'Работает'
                        : selectedStaff.hrStatus === 'VACATION'
                        ? 'В отпуске'
                        : 'Уволен'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {selectedStaff.position} · {selectedStaff.category} · Логин:{' '}
                    <span className="font-mono font-semibold text-[#1B2A41]">{selectedStaff.login}</span> · Нагрузка:{' '}
                    <strong className="text-[#1B2A41]">
                      {selectedStaff.annualHours} ч ({selectedStaff.rate.toFixed(2)} ставки)
                    </strong>
                    {(selectedStaff.practiceHours ?? 0) > 0 && (
                      <>
                        {' '}· Практика:{' '}
                        <strong className="text-[#C9511B]">
                          {selectedStaff.practiceHours} ч (отдельно от ставки)
                        </strong>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => openTransferView(selectedStaff)}
                    className="bg-[#C9511B] hover:bg-[#B24414] text-white"
                    disabled={selectedStaffStreams.length === 0}
                  >
                    Передать часы
                  </Button>
                  {selectedStaff.hrStatus === 'WORKING' ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void runAction({
                          action: 'SET_EMPLOYEE_STATUS',
                          userId: selectedStaff.id,
                          hrStatus: 'VACATION',
                        })
                      }
                      disabled={busy}
                    >
                      Оформить отпуск
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void runAction({
                          action: 'SET_EMPLOYEE_STATUS',
                          userId: selectedStaff.id,
                          hrStatus: 'WORKING',
                        })
                      }
                      disabled={busy}
                    >
                      {selectedStaff.hrStatus === 'VACATION' ? 'Вернуть из отпуска' : 'Восстановить сотрудника'}
                    </Button>
                  )}
                  {selectedStaff.hrStatus !== 'FIRED' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-red-300 text-red-700 hover:bg-red-50"
                      onClick={() => openFireView(selectedStaff)}
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                      Уволить
                    </Button>
                  )}
                </div>
              </div>

              {/* Повышение, должность и категория */}
              <Card className="border-slate-200">
                <CardHeader className="pb-3 border-b border-slate-100">
                  <CardTitle className="text-base text-[#1B2A41]">
                    Повышение, должность и категория
                  </CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void runAction({
                        action: 'UPDATE_EMPLOYEE_HR',
                        userId: selectedStaff.id,
                        position: hrPosition,
                        category: hrCategory,
                        orderNo: hrOrderNo,
                        effectiveDate: hrEffectiveDate,
                      });
                    }}
                    className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end"
                  >
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Должность</label>
                      <select
                        value={hrPosition}
                        onChange={(e) => setHrPosition(e.target.value)}
                        className="h-10 w-full rounded-lg border border-input bg-white px-3 text-xs"
                      >
                        {POSITIONS.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Категория</label>
                      <select
                        value={hrCategory}
                        onChange={(e) => setHrCategory(e.target.value)}
                        className="h-10 w-full rounded-lg border border-input bg-white px-3 text-xs"
                      >
                        {CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Приказ №</label>
                      <Input
                        value={hrOrderNo}
                        onChange={(e) => setHrOrderNo(e.target.value)}
                        placeholder="№ 145-к"
                        className="h-10"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Действует с</label>
                      <Input
                        type="date"
                        value={hrEffectiveDate}
                        onChange={(e) => setHrEffectiveDate(e.target.value)}
                        className="h-10"
                      />
                    </div>
                    <Button type="submit" disabled={busy} className="h-10 bg-[#1B2A41] text-white">
                      Сохранить
                    </Button>
                  </form>
                </CardContent>
              </Card>

              {/* Предметы и часы сотрудника */}
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-100">
                  <h3 className="text-sm font-extrabold text-[#1B2A41]">
                    Предметы и нагрузка ({selectedStaffStreams.length} потоков · {selectedStaff.annualHours} ч)
                  </h3>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const teacherStreams = (data?.streams || []).filter(
                        (s) => s.teacher.id === selectedStaff.id
                      );
                      const firstGrpId = teacherStreams[0]?.group.id || data?.groups[0]?.id || '';
                      setAssignMode('SUBJECT');
                      setAssignTeacherLocked(true);
                      setAssignTeacherId(selectedStaff.id);
                      setAssignGroupId(firstGrpId);
                      setAssignSubjectId(data?.subjects[0]?.id || '');
                      setAssignNewSubjectName('');
                      setCwStreamId(teacherStreams[0]?.id || '');
                      setCwHoursInput('16');
                      setAssignOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Добавить предмет / курсовую
                  </Button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="bg-[#1B2A41] text-white text-left text-xs">
                        <th className="px-4 py-2.5 font-semibold">Предмет</th>
                        <th className="px-3 py-2.5 font-semibold">Группа</th>
                        <th className="px-3 py-2.5 font-semibold">Семестр</th>
                        <th className="px-3 py-2.5 font-semibold text-right">Часы</th>
                        <th className="px-3 py-2.5 font-semibold text-right">Действие</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedStaffStreams.length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-6 text-center text-xs text-slate-400">
                            За сотрудником не закреплено учебных предметов.
                          </td>
                        </tr>
                      ) : (
                        selectedStaffStreams.map((st) => (
                          <tr key={st.id} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5 font-semibold text-[#1B2A41]">
                              <div>
                                {st.subject.displayName}
                                {st.subgroup > 0 && (
                                  <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                    Подгр. {st.subgroup}
                                  </span>
                                )}
                              </div>
                              {st.courseworkEnabled && (
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                                  <span className="inline-flex items-center rounded bg-orange-100 px-1.5 py-0.5 font-bold text-[#C9511B]">
                                    Курсовая {st.courseworkHours || 16} ч
                                  </span>
                                  <button
                                    type="button"
                                    className="font-semibold text-[#1B2A41] hover:underline"
                                    onClick={() => {
                                      setAssignMode('COURSEWORK');
                                      setAssignTeacherLocked(true);
                                      setAssignTeacherId(selectedStaff.id);
                                      setAssignGroupId(st.group.id);
                                      setCwStreamId(st.id);
                                      setCwHoursInput(String(st.courseworkHours || 16));
                                      setAssignOpen(true);
                                    }}
                                  >
                                    Изменить
                                  </button>
                                  <button
                                    type="button"
                                    className="font-semibold text-red-600 hover:underline"
                                    onClick={async () => {
                                      const gradedCnt = st.courseworkGradesCount || 0;
                                      let reason = '';
                                      if (gradedCnt > 0) {
                                        const r = prompt(
                                          `Внимание! Оценка за курсовую уже выставлена у ${gradedCnt} студентов — у них изменится итоговый балл (оценки будут перенесены в архив, а не удалены).\n\nУкажите причину удаления курсовой:`
                                        );
                                        if (!r || r.trim().length < 3) return;
                                        reason = r.trim();
                                      } else if (
                                        !confirm(
                                          `Убрать курсовую (${st.courseworkHours || 16} ч) у предмета «${st.subject.displayName}» (${st.group.name})?`
                                        )
                                      ) {
                                        return;
                                      }
                                      await runAction({
                                        action: 'REMOVE_COURSEWORK',
                                        streamId: st.id,
                                        reason,
                                      });
                                    }}
                                  >
                                    Убрать
                                  </button>
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2.5 font-medium">{st.group.name}</td>
                            <td className="px-3 py-2.5 text-slate-600">{st.semester} сем.</td>
                            <td className="px-3 py-2.5 text-right font-bold tabular-nums">
                              {st.subject.hoursTotal} ч
                            </td>
                            <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                              {!st.courseworkEnabled && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs border-[#C9511B]/40 text-[#C9511B] hover:bg-orange-50"
                                  onClick={() => {
                                    setAssignMode('COURSEWORK');
                                    setAssignTeacherLocked(true);
                                    setAssignTeacherId(selectedStaff.id);
                                    setAssignGroupId(st.group.id);
                                    setCwStreamId(st.id);
                                    setCwHoursInput('16');
                                    setAssignOpen(true);
                                  }}
                                >
                                  + Курсовая
                                </Button>
                              )}
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                onClick={() => openTransferView(selectedStaff, [st.id])}
                              >
                                Передать
                              </Button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* История по сотруднику */}
              <Card className="border-slate-200">
                <CardHeader className="pb-3 border-b border-slate-100">
                  <CardTitle className="text-sm font-extrabold text-[#1B2A41]">
                    История изменений по сотруднику
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-0">
                  {selectedStaffHistory.length === 0 ? (
                    <p className="p-5 text-xs text-slate-400">Записей в журнале аудита пока нет.</p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {selectedStaffHistory.slice(0, 15).map((a) => (
                        <div key={a.id} className="px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-[#1B2A41]">{a.action}</p>
                            {a.reason && <p className="text-slate-500 mt-0.5">{a.reason}</p>}
                          </div>
                          <div className="text-right text-[11px] text-slate-400">
                            <p>{formatDateTimeRu(a.createdAt)}</p>
                            {a.documentRef && <p className="font-mono text-[#1B2A41]">Приказ {a.documentRef}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          )}

          {/* PAGE 3: ПЕРЕДАТЬ ЧАСЫ */}
          {section === 'STAFF' && selectedStaff && staffMode === 'TRANSFER' && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => setStaffMode('CARD')}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-[#1B2A41]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Назад к карточке сотрудника
              </button>

              <div>
                <h2 className="text-xl font-extrabold text-[#1B2A41]">
                  Передать часы: {selectedStaff.fullName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Отметьте предметы слева и выберите принимающего преподавателя справа. Пересечения в расписании и перегрузка ставки рассчитываются автоматически.
                </p>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                {/* Left: Streams to transfer */}
                <Card className="border-slate-200">
                  <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between">
                    <CardTitle className="text-sm text-[#1B2A41]">
                      1. Что передать ({transferSelectedStreams.length} из {selectedStaffStreams.length})
                    </CardTitle>
                    <button
                      type="button"
                      onClick={() =>
                        setTransferStreamIds(
                          transferStreamIds.length === selectedStaffStreams.length
                            ? []
                            : selectedStaffStreams.map((s) => s.id)
                        )
                      }
                      className="text-xs font-bold text-[#C9511B] hover:underline"
                    >
                      {transferStreamIds.length === selectedStaffStreams.length ? 'Снять все' : 'Выбрать все'}
                    </button>
                  </CardHeader>
                  <CardContent className="p-3 space-y-2 max-h-[420px] overflow-y-auto">
                    {selectedStaffStreams.map((st) => {
                      const checked = transferStreamIds.includes(st.id);
                      return (
                        <label
                          key={st.id}
                          className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition ${
                            checked
                              ? 'border-[#C9511B] bg-[#FDF2EA]/60'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setTransferStreamIds((prev) =>
                                prev.includes(st.id)
                                  ? prev.filter((id) => id !== st.id)
                                  : [...prev, st.id]
                              )
                            }
                            className="mt-1 accent-[#C9511B]"
                          />
                          <div className="flex-1 min-w-0 text-xs">
                            <p className="font-bold text-[#1B2A41]">{st.subject.displayName}</p>
                            <p className="text-slate-500 mt-0.5">
                              Группа {st.group.name} · {st.semester} сем. ·{' '}
                              <strong className="text-[#1B2A41]">{st.subject.hoursTotal} ч</strong>
                            </p>
                          </div>
                        </label>
                      );
                    })}
                  </CardContent>
                  <div className="border-t border-slate-100 bg-[#F7F9FC] px-4 py-3 text-xs flex items-center justify-between">
                    <span className="text-slate-600">Ставка после передачи:</span>
                    <span className="font-extrabold text-[#1B2A41] tabular-nums">
                      {selectedStaff.rate.toFixed(2)} →{' '}
                      {Math.max(0, (selectedStaff.annualHours - transferHoursSum) / hoursPerRate).toFixed(2)} ставки
                    </span>
                  </div>
                </Card>

                {/* Right: Target Teacher */}
                <Card className="border-slate-200">
                  <CardHeader className="pb-3 border-b border-slate-100">
                    <CardTitle className="text-sm text-[#1B2A41]">
                      2. Кому передать ({transferHoursSum} ч)
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-3 space-y-2 max-h-[468px] overflow-y-auto">
                    {(data?.teachers || [])
                      .filter((t) => t.id !== selectedStaff.id && t.hrStatus === 'WORKING')
                      .map((cand) => {
                        const overlaps = cand.scheduleSlots.filter((sk) => transferSlotKeys.has(sk));
                        const nextRate = (cand.annualHours + transferHoursSum) / hoursPerRate;
                        const willOverload = nextRate > 1.5;
                        const active = transferTargetId === cand.id;
                        return (
                          <label
                            key={cand.id}
                            className={`flex items-start gap-2.5 rounded-lg border p-2.5 cursor-pointer transition ${
                              active
                                ? 'border-[#1B2A41] bg-[#F3F5F8]'
                                : 'border-slate-200 bg-white hover:bg-slate-50'
                            }`}
                          >
                            <input
                              type="radio"
                              name="transferTarget"
                              checked={active}
                              onChange={() => setTransferTargetId(cand.id)}
                              className="mt-1 accent-[#1B2A41]"
                            />
                            <div className="flex-1 min-w-0 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <p className="font-bold text-[#1B2A41]">{cand.fullName}</p>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[11px] font-bold tabular-nums ${
                                    willOverload
                                      ? 'bg-[#FFDCDC] text-[#7F1D1D]'
                                      : 'bg-slate-100 text-[#1B2A41]'
                                  }`}
                                >
                                  {cand.rate.toFixed(2)} → {nextRate.toFixed(2)}
                                  {willOverload ? ' · перегрузка' : ''}
                                </span>
                              </div>
                              {overlaps.length > 0 ? (
                                <p className="text-[11px] text-[#7F1D1D] font-semibold mt-1">
                                  Пересечение в расписании:{' '}
                                  {overlaps
                                    .slice(0, 3)
                                    .map((k) => {
                                      const [d, p] = k.split(':');
                                      return `${DAY_SHORT[Number(d)] || d} ${p} пара`;
                                    })
                                    .join(', ')}
                                </p>
                              ) : (
                                <p className="text-[11px] text-[#14532D] font-medium mt-1">
                                  Расписание свободно
                                </p>
                              )}
                            </div>
                          </label>
                        );
                      })}
                  </CardContent>
                </Card>
              </div>

              {/* Bottom confirmation bar */}
              <Card className="border-slate-200">
                <CardContent className="p-4 flex flex-wrap items-end justify-between gap-3">
                  <div className="flex flex-wrap gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Передать с даты</label>
                      <Input
                        type="date"
                        value={transferDate}
                        onChange={(e) => setTransferDate(e.target.value)}
                        className="h-9 w-40"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Приказ №</label>
                      <Input
                        value={transferOrderNo}
                        onChange={(e) => setTransferOrderNo(e.target.value)}
                        placeholder="№ 210-к"
                        className="h-9 w-40"
                      />
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" onClick={() => setStaffMode('CARD')}>
                      Отмена
                    </Button>
                    <Button
                      type="button"
                      disabled={busy || transferStreamIds.length === 0 || !transferTargetId}
                      className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                      onClick={async () => {
                        const res = await runAction({
                          action: 'TRANSFER_HOURS',
                          fromTeacherId: selectedStaff.id,
                          toTeacherId: transferTargetId,
                          streamIds: transferStreamIds,
                          orderNo: transferOrderNo,
                          effectiveDate: transferDate,
                        });
                        if (res) setStaffMode('CARD');
                      }}
                    >
                      Передать: {transferStreamIds.length} предм., {transferHoursSum} ч
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* PAGE 4: УВОЛЬНЕНИЕ */}
          {section === 'STAFF' && selectedStaff && staffMode === 'FIRE' && (
            <div className="space-y-4">
              <button
                type="button"
                onClick={() => setStaffMode('CARD')}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-[#1B2A41]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Назад к карточке сотрудника
              </button>

              <div>
                <h2 className="text-xl font-extrabold text-[#1B2A41]">
                  Увольнение: {selectedStaff.fullName}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Перед закрытием доступа передайте учебную нагрузку и кураторство групп. Оценки и ведомости сотрудника никогда не удаляются.
                </p>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {/* Checklist 1: Subjects & Hours */}
                <Card className="border-slate-200">
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-sm text-[#1B2A41]">1. Предметы и часы</p>
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                          selectedStaffStreams.length === 0
                            ? 'bg-[#DCF7E6] text-[#14532D]'
                            : 'bg-[#FFF0B8] text-[#78350F]'
                        }`}
                      >
                        {selectedStaffStreams.length === 0
                          ? 'Готово'
                          : `Осталось: ${selectedStaffStreams.length}`}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600">
                      {selectedStaffStreams.length === 0
                        ? 'У сотрудника нет активных учебных потоков.'
                        : `Закреплено ${selectedStaffStreams.length} предм. (${selectedStaff.annualHours} ч). Рекомендуется передать часы другому преподавателю.`}
                    </p>
                    {selectedStaffStreams.length > 0 && (
                      <Button
                        type="button"
                        size="sm"
                        className="bg-[#C9511B] hover:bg-[#B24414] text-white"
                        onClick={() => openTransferView(selectedStaff, selectedStaffStreams.map((s) => s.id))}
                      >
                        Передать часы
                      </Button>
                    )}
                  </CardContent>
                </Card>

                {/* Checklist 2: Curated groups */}
                <Card className="border-slate-200">
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-sm text-[#1B2A41]">2. Кураторство</p>
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-bold ${
                          selectedStaff.curatedGroups.length === 0
                            ? 'bg-[#DCF7E6] text-[#14532D]'
                            : 'bg-[#FFF0B8] text-[#78350F]'
                        }`}
                      >
                        {selectedStaff.curatedGroups.length === 0
                          ? 'Готово'
                          : `Групп: ${selectedStaff.curatedGroups.length}`}
                      </span>
                    </div>
                    {selectedStaff.curatedGroups.length === 0 ? (
                      <p className="text-xs text-slate-600">Кураторских групп нет.</p>
                    ) : (
                      <div className="space-y-2">
                        {selectedStaff.curatedGroups.map((g) => (
                          <div key={g.id} className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-bold text-[#1B2A41]">{g.name}</span>
                            <select
                              value={fireCuratorMap[g.id] || ''}
                              onChange={(e) =>
                                setFireCuratorMap((prev) => ({ ...prev, [g.id]: e.target.value }))
                              }
                              className="h-8 rounded-md border border-input bg-white px-2 text-xs max-w-[220px]"
                            >
                              <option value="">Снять куратора</option>
                              {(data?.teachers || [])
                                .filter((t) => t.id !== selectedStaff.id && t.hrStatus === 'WORKING')
                                .map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.fullName}
                                  </option>
                                ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    )}
                  </CardContent>
                </Card>
              </div>

              <Card className="border-slate-200">
                <CardContent className="p-4 space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Приказ об увольнении №</label>
                      <Input
                        value={fireOrderNo}
                        onChange={(e) => setFireOrderNo(e.target.value)}
                        placeholder="№ 312-к"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Последний рабочий день</label>
                      <Input
                        type="date"
                        value={fireDate}
                        onChange={(e) => setFireDate(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="rounded-lg bg-[#F7F9FC] border border-slate-200 px-3.5 py-2.5 text-xs text-slate-600">
                    Данные не удаляются: все ранее выставленные оценки, ведомости и журналы сохраняются в архиве. Сотрудника можно восстановить в любой момент во вкладке «Уволены».
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={() => setStaffMode('CARD')}>
                      Отмена
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      className="border-red-400 text-red-700 hover:bg-red-50 font-bold"
                      onClick={async () => {
                        const res = await runAction({
                          action: 'SET_EMPLOYEE_STATUS',
                          userId: selectedStaff.id,
                          hrStatus: 'FIRED',
                          orderNo: fireOrderNo,
                          effectiveDate: fireDate,
                          curatorReassignments: selectedStaff.curatedGroups.map((g) => ({
                            groupId: g.id,
                            newCuratorId: fireCuratorMap[g.id] || null,
                          })),
                        });
                        if (res) {
                          setSelectedStaffId(null);
                          setStaffMode('CARD');
                        }
                      }}
                    >
                      Уволить и закрыть доступ
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          )}

          {/* =================================================================
              SECTION 1B: СПРАВОЧНИК ПРЕДМЕТОВ И КАРТОЧКА ПРЕДМЕТА
          ================================================================== */}
          {section === 'SUBJECT_CATALOG' && <AdminSubjectCatalog />}

          {/* =================================================================
              SECTION 2: ПРЕДМЕТЫ И НАГРУЗКА (Page 5)
          ================================================================== */}
          {section === 'SUBJECTS' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-extrabold text-[#1B2A41]">Предметы и нагрузка</h2>
                  <p className="text-xs text-slate-500">
                    Все учебные потоки колледжа ({data?.streams.length || 0}). Можно быстро передать предмет или переименовать дисциплину.
                  </p>
                </div>
                <Button
                  type="button"
                  onClick={() => {
                    setAssignMode('SUBJECT');
                    setAssignTeacherLocked(false);
                    setAssignTeacherId(data?.teachers.find((t) => t.hrStatus === 'WORKING')?.id || '');
                    setAssignGroupId(data?.groups[0]?.id || '');
                    setAssignSubjectId(data?.subjects[0]?.id || '');
                    setAssignNewSubjectName('');
                    setCwStreamId('');
                    setCwHoursInput('16');
                    setAssignOpen(true);
                  }}
                  className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                >
                  <Plus className="h-4 w-4" />
                  Назначить / создать предмет
                </Button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full sm:w-80">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={streamSearch}
                    onChange={(e) => setStreamSearch(e.target.value)}
                    placeholder="Поиск по предмету, группе, преподавателю..."
                    className="pl-9 bg-white h-9"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-[#1B2A41] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={onlyUnassignedStreams}
                    onChange={(e) => setOnlyUnassignedStreams(e.target.checked)}
                    className="accent-[#C9511B]"
                  />
                  Только без активного преподавателя: {unassignedStreamsCount}
                </label>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto max-h-[620px] overflow-y-auto">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-[#1B2A41] text-white text-left text-xs">
                        <th className="px-4 py-3 font-semibold">Предмет</th>
                        <th className="px-3 py-3 font-semibold">Группа</th>
                        <th className="px-3 py-3 font-semibold">Сем.</th>
                        <th className="px-3 py-3 font-semibold text-right">Часы</th>
                        <th className="px-3 py-3 font-semibold">Преподаватель</th>
                        <th className="px-3 py-3 font-semibold text-right">Действие</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredStreams.slice(0, 200).map((st) => (
                        <tr key={st.id} className="hover:bg-[#F7F9FC]">
                          <td className="px-4 py-2.5 font-semibold text-[#1B2A41]">
                            {st.subject.displayName}
                            {st.subgroup > 0 && (
                              <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">
                                Подгр. {st.subgroup}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 font-medium whitespace-nowrap">{st.group.name}</td>
                          <td className="px-3 py-2.5 text-slate-600">{st.semester}</td>
                          <td className="px-3 py-2.5 text-right font-bold tabular-nums">
                            {st.subject.hoursTotal} ч
                          </td>
                          <td className="px-3 py-2.5 text-slate-700">{st.teacher.fullName}</td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap space-x-1">
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-7 px-2 text-xs"
                              onClick={() => {
                                setEditingStream(st);
                                setEditStreamTeacherId(st.teacher.id);
                                setEditStreamSubjectName(st.subject.displayName);
                              }}
                            >
                              <Pencil className="h-3 w-3" />
                              Изменить / передать
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              className="h-7 px-2 text-red-600 hover:bg-red-50"
                              onClick={async () => {
                                if (!confirm(`Удалить поток «${st.subject.displayName}» (${st.group.name})?`)) return;
                                await runAction({ action: 'DELETE_STREAM', streamId: st.id, force: false });
                              }}
                            >
                              <Trash2 className="h-3 w-3" />
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredStreams.length > 200 && (
                  <div className="border-t border-slate-100 bg-[#F7F9FC] px-4 py-2 text-[11px] text-slate-500">
                    Показаны первые 200 из {filteredStreams.length} потоков — уточните поиск.
                  </div>
                )}
              </div>
            </div>
          )}

          {/* SECTION 2B: ДЕЛЕНИЕ НА ПОДГРУППЫ (Б-28) */}
          {section === 'SUBGROUPS' && <SubgroupSplitManager canEditProp={true} />}

          {/* SECTION 2B2: БЕЗОПАСНОЕ ПЕРЕИМЕНОВАНИЕ ПРЕДМЕТОВ (Б-36) */}
          {section === 'RENAME_SUBJECTS' && <AdminRenameSubjects />}

          {/* SECTION 2B3: ПРАКТИКИ ГРУПП (Б-37) */}
          {section === 'PRACTICES' && (
            <AdminPracticesPanel onAssignedChange={() => void load()} />
          )}

          {/* SECTION 2C: ДУБЛИ И ПРАВКА ВЕДОМОСТЕЙ (Б-29 / Б-30) */}
          {section === 'STATEMENT_FIX' && <StatementFixPanel />}

          {/* =================================================================
              SECTION 3: СТУДЕНТЫ (Page 6)
          ================================================================== */}
          {section === 'STUDENTS' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-extrabold text-[#1B2A41]">Студенты и массовые приказы</h2>
                <p className="text-xs text-slate-500">
                  Отметьте одного или нескольких студентов для перевода в другую группу, на следующий курс, в академ. отпуск или отчисления по приказу.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[220px]">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Поиск по ФИО, группе или ИИН..."
                    className="pl-9 bg-white h-9"
                  />
                </div>
                <select
                  value={studentGroupFilter}
                  onChange={(e) => setStudentGroupFilter(e.target.value)}
                  className="h-9 rounded-lg border border-input bg-white px-3 text-xs font-semibold text-[#1B2A41]"
                >
                  <option value="ALL">Все группы ({data?.students.length || 0})</option>
                  {(data?.groups || []).map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name} ({g.activeStudents})
                    </option>
                  ))}
                </select>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    const visibleIds = filteredStudents.slice(0, 150).map((s) => s.id);
                    const allSelected = visibleIds.every((id) => selectedStudentIds.includes(id));
                    setSelectedStudentIds(allSelected ? [] : visibleIds);
                  }}
                >
                  Выбрать всех в фильтре
                </Button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-[#1B2A41] text-white text-left text-xs">
                        <th className="px-3 py-3 w-10">Выбор</th>
                        <th className="px-3 py-3 font-semibold">ФИО</th>
                        <th className="px-3 py-3 font-semibold">Группа</th>
                        <th className="px-3 py-3 font-semibold text-center">Курс</th>
                        <th className="px-3 py-3 font-semibold">Форма оплаты</th>
                        <th className="px-3 py-3 font-semibold">Статус</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredStudents.slice(0, 150).map((s) => {
                        const checked = selectedStudentIds.includes(s.id);
                        const st = STUDENT_STATUS_RU[s.status] || {
                          label: s.status,
                          cls: 'bg-slate-100 text-slate-700',
                        };
                        return (
                          <tr
                            key={s.id}
                            onClick={() =>
                              setSelectedStudentIds((prev) =>
                                prev.includes(s.id) ? prev.filter((id) => id !== s.id) : [...prev, s.id]
                              )
                            }
                            className={`cursor-pointer ${checked ? 'bg-[#FDF2EA]/60' : 'hover:bg-[#F7F9FC]'}`}
                          >
                            <td className="px-3 py-2.5 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => undefined}
                                className="accent-[#C9511B]"
                              />
                            </td>
                            <td className="px-3 py-2.5 font-semibold text-[#1B2A41]">{s.fullName}</td>
                            <td className="px-3 py-2.5 font-medium whitespace-nowrap">{s.groupName}</td>
                            <td className="px-3 py-2.5 text-center tabular-nums">{s.course}</td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {s.fundingType === 'PAID' ? 'Платное' : 'Грант (бюджет)'}
                            </td>
                            <td className="px-3 py-2.5">
                              <span className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${st.cls}`}>
                                {st.label}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Bulk order panel */}
              {selectedStudentIds.length > 0 && (
                <Card className="border-[#C9511B]/40 bg-[#FDF2EA]/40">
                  <CardContent className="p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-extrabold text-[#1B2A41]">
                        Выбрано студентов: {selectedStudentIds.length}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSelectedStudentIds([])}
                        className="text-xs font-semibold text-slate-500 hover:text-[#1B2A41]"
                      >
                        Сбросить выбор
                      </button>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-600">Действие</label>
                        <select
                          value={studentOrderAction}
                          onChange={(e) =>
                            setStudentOrderAction(e.target.value as typeof studentOrderAction)
                          }
                          className="h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                        >
                          <option value="GROUP_TRANSFER">Перевести в группу</option>
                          <option value="COURSE_TRANSFER">Перевести на следующий курс</option>
                          <option value="ACADEMIC_LEAVE">Академ. отпуск</option>
                          <option value="EXPULSION">Отчислить</option>
                          <option value="REINSTATEMENT">Восстановить</option>
                        </select>
                      </div>
                      {studentOrderAction === 'GROUP_TRANSFER' && (
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-600">Новая группа</label>
                          <select
                            value={studentTargetGroupId}
                            onChange={(e) => setStudentTargetGroupId(e.target.value)}
                            className="h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                          >
                            {(data?.groups || []).map((g) => (
                              <option key={g.id} value={g.id}>
                                {g.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-600">Приказ №</label>
                        <Input
                          value={studentOrderNo}
                          onChange={(e) => setStudentOrderNo(e.target.value)}
                          placeholder="№ 88-с"
                          className="h-9 bg-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-600">Дата</label>
                        <Input
                          type="date"
                          value={studentOrderDate}
                          onChange={(e) => setStudentOrderDate(e.target.value)}
                          className="h-9 bg-white"
                        />
                      </div>
                      <Button
                        type="button"
                        disabled={busy || !studentOrderNo.trim()}
                        className="h-9 bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                        onClick={async () => {
                          const res = await runAction({
                            action: 'STUDENT_BULK_ORDER',
                            studentIds: selectedStudentIds,
                            orderAction: studentOrderAction,
                            targetGroupId:
                              studentOrderAction === 'GROUP_TRANSFER' ? studentTargetGroupId : undefined,
                            orderNo: studentOrderNo.trim(),
                            orderDate: studentOrderDate,
                          });
                          if (res) {
                            setSelectedStudentIds([]);
                            setStudentOrderNo('');
                          }
                        }}
                      >
                        Провести приказ
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {/* =================================================================
              SECTION 4: ГРУППЫ (Page 9)
          ================================================================== */}
          {section === 'GROUPS' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-extrabold text-[#1B2A41]">Учебные группы</h2>
                <p className="text-xs text-slate-500">
                  Назначение кураторов (сохраняется сразу), перевод на следующий курс и выпуск групп.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="bg-[#1B2A41] text-white text-left text-xs">
                        <th className="px-4 py-3 font-semibold">Группа</th>
                        <th className="px-3 py-3 font-semibold">Специальность</th>
                        <th className="px-3 py-3 font-semibold text-center">Курс</th>
                        <th className="px-3 py-3 font-semibold text-center">Студентов</th>
                        <th className="px-3 py-3 font-semibold">Куратор</th>
                        <th className="px-3 py-3 font-semibold text-right">Действие</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(data?.groups || []).map((g) => (
                        <tr key={g.id} className="hover:bg-[#F7F9FC]">
                          <td className="px-4 py-2.5 font-extrabold text-[#1B2A41] whitespace-nowrap">
                            {g.name}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 text-xs">{g.specialtyName}</td>
                          <td className="px-3 py-2.5 text-center font-bold tabular-nums">{g.course}</td>
                          <td className="px-3 py-2.5 text-center tabular-nums">{g.activeStudents}</td>
                          <td className="px-3 py-2.5">
                            <select
                              value={g.curatorId || ''}
                              disabled={busy}
                              onChange={(e) =>
                                void runAction({
                                  action: 'UPDATE_GROUP_CURATOR',
                                  groupId: g.id,
                                  curatorId: e.target.value || null,
                                })
                              }
                              className="h-8 rounded-md border border-input bg-white px-2 text-xs max-w-[230px]"
                            >
                              <option value="">— Не назначен —</option>
                              {(data?.teachers || [])
                                .filter((t) => t.hrStatus !== 'FIRED')
                                .map((t) => (
                                  <option key={t.id} value={t.id}>
                                    {t.fullName}
                                  </option>
                                ))}
                            </select>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            {g.course < 4 ? (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                disabled={busy}
                                onClick={() => {
                                  if (!confirm(`Перевести группу ${g.name} и её студентов на ${g.course + 1} курс?`)) return;
                                  void runAction({
                                    action: 'PROMOTE_OR_GRADUATE_GROUP',
                                    groupId: g.id,
                                    mode: 'PROMOTE',
                                  });
                                }}
                              >
                                На {g.course + 1} курс
                              </Button>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs border-[#C9511B]/40 text-[#C9511B]"
                                disabled={busy}
                                onClick={() => {
                                  if (!confirm(`Выпустить группу ${g.name}? Все активные студенты получат статус «Выпустился».`)) return;
                                  void runAction({
                                    action: 'PROMOTE_OR_GRADUATE_GROUP',
                                    groupId: g.id,
                                    mode: 'GRADUATE',
                                  });
                                }}
                              >
                                Выпустить
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Create new group card */}
              <Card className="border-slate-200">
                <CardHeader className="pb-3 border-b border-slate-100">
                  <CardTitle className="text-sm font-extrabold text-[#1B2A41]">Создать новую группу</CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const res = await runAction({
                        action: 'CREATE_GROUP',
                        name: newGroupName.trim(),
                        specialtyId: newGroupSpecialtyId || undefined,
                        course: newGroupCourse,
                      });
                      if (res) setNewGroupName('');
                    }}
                    className="grid gap-3 sm:grid-cols-4 items-end"
                  >
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Код новой группы</label>
                      <Input
                        value={newGroupName}
                        onChange={(e) => setNewGroupName(e.target.value)}
                        placeholder="МПО 9-26-1"
                        required
                      />
                    </div>
                    <div className="space-y-1 sm:col-span-2">
                      <label className="text-xs font-semibold text-slate-600">Специальность</label>
                      <select
                        value={newGroupSpecialtyId}
                        onChange={(e) => setNewGroupSpecialtyId(e.target.value)}
                        className="h-10 w-full rounded-lg border border-input bg-white px-3 text-xs"
                      >
                        {(data?.specialties || []).map((sp) => (
                          <option key={sp.id} value={sp.id}>
                            {sp.code} · {sp.nameRu}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="flex gap-2">
                      <select
                        value={newGroupCourse}
                        onChange={(e) => setNewGroupCourse(Number(e.target.value))}
                        className="h-10 w-24 rounded-lg border border-input bg-white px-2 text-xs"
                      >
                        {[1, 2, 3, 4].map((c) => (
                          <option key={c} value={c}>
                            {c} курс
                          </option>
                        ))}
                      </select>
                      <Button type="submit" disabled={busy} className="h-10 flex-1 bg-[#C9511B] hover:bg-[#B24414] text-white">
                        Создать
                      </Button>
                    </div>
                  </form>
                </CardContent>
              </Card>
            </div>
          )}

          {/* =================================================================
              SECTION 5: УЧЁТНЫЕ ЗАПИСИ (Page 8)
          ================================================================== */}
          {section === 'ACCOUNTS' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-extrabold text-[#1B2A41]">Учётные записи</h2>
                <p className="text-xs text-slate-500">
                  Массовый сброс пароля на стартовый, завершение сессий и блокировка/разблокировка доступа.
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 gap-1">
                  {(
                    [
                      { k: 'STAFF', label: 'Сотрудники' },
                      { k: 'STUDENTS', label: 'Студенты' },
                      { k: 'PARENTS', label: 'Родители' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.k}
                      type="button"
                      onClick={() => {
                        setAccTab(t.k);
                        setSelectedAccountIds([]);
                      }}
                      className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                        accTab === t.k ? 'bg-[#1B2A41] text-white' : 'text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-64">
                    <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <Input
                      value={accSearch}
                      onChange={(e) => setAccSearch(e.target.value)}
                      placeholder="Найти по ФИО или логину..."
                      className="pl-9 bg-white h-9"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      const ids = filteredAccounts.slice(0, 150).map((a) => a.id);
                      const all = ids.every((id) => selectedAccountIds.includes(id));
                      setSelectedAccountIds(all ? [] : ids);
                    }}
                  >
                    Выбрать всех в списке
                  </Button>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto max-h-[480px] overflow-y-auto">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead className="sticky top-0 z-10">
                      <tr className="bg-[#1B2A41] text-white text-left text-xs">
                        <th className="px-3 py-3 w-10" />
                        <th className="px-3 py-3 font-semibold">ФИО</th>
                        <th className="px-3 py-3 font-semibold">Логин</th>
                        <th className="px-3 py-3 font-semibold">Роль или группа</th>
                        <th className="px-3 py-3 font-semibold">Последний вход</th>
                        <th className="px-3 py-3 font-semibold">Доступ</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredAccounts.slice(0, 150).map((a) => {
                        const checked = selectedAccountIds.includes(a.id);
                        return (
                          <tr
                            key={a.id}
                            onClick={() =>
                              setSelectedAccountIds((prev) =>
                                prev.includes(a.id) ? prev.filter((id) => id !== a.id) : [...prev, a.id]
                              )
                            }
                            className={`cursor-pointer ${checked ? 'bg-[#FDF2EA]/60' : 'hover:bg-[#F7F9FC]'}`}
                          >
                            <td className="px-3 py-2.5 text-center">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => undefined}
                                className="accent-[#C9511B]"
                              />
                            </td>
                            <td className="px-3 py-2.5 font-semibold text-[#1B2A41]">{a.fullName}</td>
                            <td className="px-3 py-2.5 font-mono text-xs text-slate-600">{a.login}</td>
                            <td className="px-3 py-2.5 text-slate-600">
                              {a.groupName || ROLE_LABELS[a.role] || a.role}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-slate-500">
                              {formatDateTimeRu(a.lastLoginAt)}
                            </td>
                            <td className="px-3 py-2.5">
                              <span
                                className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                  a.isActive
                                    ? 'bg-[#DCF7E6] text-[#14532D]'
                                    : 'bg-[#FFDCDC] text-[#7F1D1D]'
                                }`}
                              >
                                {a.isActive ? 'Открыт' : 'Закрыт'}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {selectedAccountIds.length > 0 && (
                <Card className="border-[#1B2A41]/25 bg-[#F7F9FC]">
                  <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-sm font-extrabold text-[#1B2A41]">
                      Выбрано: {selectedAccountIds.length}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={busy}
                        onClick={() => {
                          if (!confirm(`Сбросить пароль на Etec2026! для ${selectedAccountIds.length} учётных записей?`)) return;
                          void runAction({
                            action: 'BULK_ACCOUNTS',
                            userIds: selectedAccountIds,
                            accountAction: 'RESET_PASSWORD',
                            newPassword: 'Etec2026!',
                          });
                        }}
                      >
                        Сбросить пароль
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void runAction({
                            action: 'BULK_ACCOUNTS',
                            userIds: selectedAccountIds,
                            accountAction: 'LOGOUT_ALL',
                          })
                        }
                      >
                        Выйти на всех устройствах
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-emerald-300 text-emerald-800 hover:bg-emerald-50"
                        disabled={busy}
                        onClick={() =>
                          void runAction({
                            action: 'BULK_ACCOUNTS',
                            userIds: selectedAccountIds,
                            accountAction: 'OPEN_ACCESS',
                          })
                        }
                      >
                        Открыть доступ
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="border-red-300 text-red-700 hover:bg-red-50"
                        disabled={busy}
                        onClick={() =>
                          void runAction({
                            action: 'BULK_ACCOUNTS',
                            userIds: selectedAccountIds,
                            accountAction: 'CLOSE_ACCESS',
                          })
                        }
                      >
                        Закрыть доступ
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}

          {/* =================================================================
              SECTION 6: РОЛИ И ДОСТУПЫ (Page 10)
          ================================================================== */}
          {section === 'ROLES' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-extrabold text-[#1B2A41]">Роли и доступы</h2>
                  <p className="text-xs text-slate-500">
                    Матрица прав сотрудников колледжа по основным действиям на портале.
                  </p>
                </div>
                <Button
                  type="button"
                  disabled={busy}
                  className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                  onClick={() =>
                    void runAction({
                      action: 'SAVE_ROLE_PERMISSIONS',
                      matrix: roleMatrix,
                    })
                  }
                >
                  <Check className="h-4 w-4" />
                  Сохранить права
                </Button>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="bg-[#1B2A41] text-white text-xs">
                        <th className="px-4 py-3 text-left font-semibold">Действие</th>
                        {ROLE_COLUMNS.map((rc) => (
                          <th key={rc.key} className="px-3 py-3 text-center font-semibold">
                            {rc.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {PERMISSION_ROWS.map((row) => (
                        <tr key={row.key} className="hover:bg-[#F7F9FC]">
                          <td className="px-4 py-3 font-medium text-[#1B2A41]">{row.label}</td>
                          {ROLE_COLUMNS.map((rc) => {
                            const checked = Boolean(roleMatrix[row.key]?.[rc.key]);
                            return (
                              <td key={rc.key} className="px-3 py-3 text-center">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={(e) =>
                                    setRoleMatrix((prev) => ({
                                      ...prev,
                                      [row.key]: {
                                        ...(prev[row.key] || {}),
                                        [rc.key]: e.target.checked,
                                      },
                                    }))
                                  }
                                  className="h-4 w-4 accent-[#C9511B] cursor-pointer"
                                />
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 7: НАСТРОЙКИ КОЛЛЕДЖА (Page 11)
          ================================================================== */}
          {section === 'SETTINGS' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-extrabold text-[#1B2A41]">Настройки колледжа</h2>
          <SigningRightsPanel />
                <p className="text-xs text-slate-500">
                  Реквизиты ЕТЭК, норматив ставки, отделения, сетка звонков, резервное копирование БД и SEO-верификация.
                </p>
              </div>

              <div className="grid gap-5 lg:grid-cols-2 items-start">
                {/* Left Column: Данные ЕТЭК + Новый учебный год + Backup/SEO */}
                <div className="space-y-4">
                  <Card className="border-slate-200">
                    <CardHeader className="pb-3 border-b border-slate-100">
                      <CardTitle className="text-sm font-extrabold text-[#1B2A41]">Данные ЕТЭК</CardTitle>
                    </CardHeader>
                    <CardContent className="pt-4 space-y-3">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-600">Название на русском</label>
                        <Input
                          value={settingsDraft.college_name_ru || ''}
                          onChange={(e) =>
                            setSettingsDraft((p) => ({ ...p, college_name_ru: e.target.value }))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-600">Атауы қазақша</label>
                        <Input
                          value={settingsDraft.college_name_kk || ''}
                          onChange={(e) =>
                            setSettingsDraft((p) => ({ ...p, college_name_kk: e.target.value }))
                          }
                        />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-600">Учебный год</label>
                          <Input
                            value={settingsDraft.current_academic_year || ''}
                            onChange={(e) =>
                              setSettingsDraft((p) => ({ ...p, current_academic_year: e.target.value }))
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-600">Часов на 1 ставку</label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            value={settingsDraft.hours_per_rate || '720'}
                            onChange={(e) =>
                              setSettingsDraft((p) => ({ ...p, hours_per_rate: e.target.value }))
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-600">Порог долга, ₸</label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            value={settingsDraft.debt_threshold_kzt || '50000'}
                            onChange={(e) =>
                              setSettingsDraft((p) => ({ ...p, debt_threshold_kzt: e.target.value }))
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-600">Таймер Grade-Lock, ч</label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            value={settingsDraft.grade_lock_hours || '48'}
                            onChange={(e) =>
                              setSettingsDraft((p) => ({ ...p, grade_lock_hours: e.target.value }))
                            }
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-600">Временный пароль, часов</label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            value={settingsDraft.temp_password_hours || '24'}
                            onChange={(e) =>
                              setSettingsDraft((p) => ({ ...p, temp_password_hours: e.target.value }))
                            }
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-600">
                            Деление физкультуры («М», больше N студ.)
                          </label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            value={settingsDraft.pe_subgroup_min_students || '20'}
                            onChange={(e) =>
                              setSettingsDraft((p) => ({
                                ...p,
                                pe_subgroup_min_students: e.target.value.replace(/[^\d]/g, ''),
                              }))
                            }
                          />
                          <p className="text-[10px] text-slate-500">
                            Порог 20 = делить с 21 активного студента
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        disabled={busy}
                        className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                        onClick={() =>
                          void runAction({
                            action: 'SAVE_COLLEGE_SETTINGS',
                            settings: settingsDraft,
                          })
                        }
                      >
                        Сохранить настройки
                      </Button>
                    </CardContent>
                  </Card>

                  {/* Новый учебный год dry-run */}
                  <Card className="border-slate-200">
                    <CardHeader className="pb-3 border-b border-slate-100">
                      <CardTitle className="text-sm font-extrabold text-[#1B2A41]">Новый учебный год</CardTitle>
                    </CardHeader>
                    <CardContent className="pt-4 space-y-3">
                      <p className="text-xs text-slate-600">
                        Безопасная проверка перед переходом: посчитает выпускные группы 4 курса, переводимые группы 1–3 курсов и потоки без назначенного преподавателя.
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          const g4 = (data?.groups || []).filter((g) => g.course >= 4).length;
                          const g13 = (data?.groups || []).filter((g) => g.course < 4).length;
                          const activeSt = (data?.students || []).filter((s) => s.status === 'ACTIVE').length;
                          setYearDryRunReport(
                            `Проверка готова: активных студентов — ${activeSt}, групп на перевод (1–3 курс) — ${g13}, групп на выпуск (4 курс) — ${g4}, потоков без активного преподавателя — ${unassignedStreamsCount}.`
                          );
                        }}
                      >
                        Проверить перед переходом
                      </Button>
                      {yearDryRunReport && (
                        <div className="rounded-lg border border-emerald-200 bg-[#DCF7E6] p-3 text-xs text-[#14532D] font-medium">
                          {yearDryRunReport}
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  {/* DB Backup + SEO */}
                  <Card className="border-slate-200">
                    <CardHeader className="pb-3 border-b border-slate-100">
                      <CardTitle className="text-sm font-extrabold text-[#1B2A41] flex items-center gap-2">
                        <Database className="h-4 w-4 text-[#C9511B]" />
                        Резервная копия БД и SEO-верификация
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-4 space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#F7F9FC] p-3">
                        <div className="text-xs">
                          <p className="font-bold text-[#1B2A41]">Полный JSON-снимок базы данных</p>
                          <p className="text-slate-500">Контингент, ведомости, оценки, приказы, расписание</p>
                        </div>
                        <Button asChild size="sm" variant="outline">
                          <a href="/api/admin/backup" download>
                            <Download className="h-3.5 w-3.5" />
                            Скачать бэкап
                          </a>
                        </Button>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                            <Globe className="h-3.5 w-3.5" /> Яндекс Вебмастер
                          </label>
                          <Input
                            value={settingsDraft.seo_yandex_verification || ''}
                            onChange={(e) =>
                              setSettingsDraft((p) => ({ ...p, seo_yandex_verification: e.target.value }))
                            }
                            placeholder="content код"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="text-xs font-semibold text-slate-600 flex items-center gap-1">
                            <Globe className="h-3.5 w-3.5" /> Google Search Console
                          </label>
                          <Input
                            value={settingsDraft.seo_google_verification || ''}
                            onChange={(e) =>
                              setSettingsDraft((p) => ({ ...p, seo_google_verification: e.target.value }))
                            }
                            placeholder="content код"
                          />
                        </div>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() =>
                          void runAction({
                            action: 'SAVE_COLLEGE_SETTINGS',
                            settings: {
                              seo_yandex_verification: (settingsDraft.seo_yandex_verification || '').trim(),
                              seo_google_verification: (settingsDraft.seo_google_verification || '').trim(),
                            },
                          })
                        }
                      >
                        Сохранить SEO-коды
                      </Button>
                    </CardContent>
                  </Card>
                </div>

                {/* Right Column: Отделения + Звонки */}
                <div className="space-y-4">
                  <Card className="border-slate-200">
                    <CardHeader className="pb-3 border-b border-slate-100">
                      <CardTitle className="text-sm font-extrabold text-[#1B2A41] flex items-center gap-2">
                        <Building2 className="h-4 w-4 text-[#C9511B]" />
                        Отделения ({data?.departments.length || 0})
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-4 space-y-3">
                      <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                        {(data?.departments || []).map((d) => (
                          <div key={d.id} className="px-3 py-2.5 text-xs flex items-center justify-between">
                            <span className="font-semibold text-[#1B2A41]">{d.nameRu}</span>
                            <span className="font-mono text-[11px] text-slate-400">{d.code}</span>
                          </div>
                        ))}
                      </div>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          const res = await runAction({
                            action: 'ADD_DEPARTMENT',
                            nameRu: newDeptName.trim(),
                          });
                          if (res) setNewDeptName('');
                        }}
                        className="flex gap-2"
                      >
                        <Input
                          value={newDeptName}
                          onChange={(e) => setNewDeptName(e.target.value)}
                          placeholder="Название нового отделения..."
                          className="h-9"
                          required
                        />
                        <Button type="submit" size="sm" disabled={busy} className="h-9 bg-[#1B2A41] text-white">
                          Добавить
                        </Button>
                      </form>
                    </CardContent>
                  </Card>

                  <Card className="border-slate-200">
                    <CardHeader className="pb-3 border-b border-slate-100 flex flex-row items-center justify-between">
                      <CardTitle className="text-sm font-extrabold text-[#1B2A41] flex items-center gap-2">
                        <Clock className="h-4 w-4 text-[#C9511B]" />
                        Сетка звонков
                      </CardTitle>
                      <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                        <a href="/schedule">
                          Настроить <ExternalLink className="h-3 w-3 ml-1" />
                        </a>
                      </Button>
                    </CardHeader>
                    <CardContent className="pt-4">
                      <div className="grid grid-cols-2 gap-2 text-xs">
                        {(data?.timeSlots || []).map((ts) => (
                          <div
                            key={ts.slot}
                            className="flex items-center justify-between rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-2"
                          >
                            <span className="font-bold text-[#1B2A41]">{ts.slot} пара</span>
                            <span className="font-mono text-slate-600 tabular-nums">
                              {ts.start}–{ts.end}
                            </span>
                          </div>
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 8: ИСТОРИЯ ИЗМЕНЕНИЙ (Page 7)
          ================================================================== */}
          {section === 'HISTORY' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-extrabold text-[#1B2A41]">История изменений</h2>
                <p className="text-xs text-slate-500">
                  Неизменяемый журнал аудита (последние 100 операций: приказы, передачи часов, доступы, настройки).
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="bg-[#1B2A41] text-white text-left text-xs">
                        <th className="px-4 py-3 font-semibold">Дата</th>
                        <th className="px-3 py-3 font-semibold">Кто изменил</th>
                        <th className="px-3 py-3 font-semibold">Раздел</th>
                        <th className="px-3 py-3 font-semibold">Что изменено</th>
                        <th className="px-3 py-3 font-semibold">Приказ №</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(data?.auditLogs || []).length === 0 ? (
                        <tr>
                          <td colSpan={5} className="p-8 text-center text-xs text-slate-400">
                            Журнал аудита пуст.
                          </td>
                        </tr>
                      ) : (
                        (data?.auditLogs || []).map((a) => (
                          <tr key={a.id} className="hover:bg-[#F7F9FC]">
                            <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap tabular-nums">
                              {formatDateTimeRu(a.createdAt)}
                            </td>
                            <td className="px-3 py-2.5 font-semibold text-[#1B2A41] whitespace-nowrap">
                              {a.actorName}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-slate-500">{a.entityType}</td>
                            <td className="px-3 py-2.5 text-xs text-[#1B2A41]">
                              <p className="font-medium">{a.action}</p>
                              {a.reason && <p className="text-slate-500 mt-0.5">{a.reason}</p>}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">
                              {a.documentRef || '—'}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* =================================================================
              SECTION 9: ТЕХПОДДЕРЖКА (Page 12)
          ================================================================== */}
          {section === 'SUPPORT' && (
            <div className="space-y-4">
              <div>
                <h2 className="text-xl font-extrabold text-[#1B2A41]">Техподдержка etecSpace</h2>
                <p className="text-xs text-slate-500">
                  Обращения по работе портала, доступу преподавателей и выгрузкам ведомостей.
                </p>
              </div>

              <Card className="border-slate-200">
                <CardHeader className="pb-3 border-b border-slate-100">
                  <CardTitle className="text-sm font-extrabold text-[#1B2A41]">Новая заявка</CardTitle>
                </CardHeader>
                <CardContent className="pt-4">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      const res = await runAction({
                        action: 'CREATE_SUPPORT_TICKET',
                        category: ticketCategory,
                        description: ticketDesc.trim(),
                        allowSupportLogin: ticketAllowLogin,
                      });
                      if (res) {
                        setTicketDesc('');
                        setTicketAllowLogin(false);
                      }
                    }}
                    className="space-y-3"
                  >
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Что случилось</label>
                      <select
                        value={ticketCategory}
                        onChange={(e) => setTicketCategory(e.target.value)}
                        className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
                      >
                        <option value="Ошибка на сайте">Ошибка на сайте</option>
                        <option value="Вопрос по ведомостям и оценкам">Вопрос по ведомостям и оценкам</option>
                        <option value="Доступ и пароли сотрудников">Доступ и пароли сотрудников</option>
                        <option value="Импорт НОБД / контингент">Импорт НОБД / контингент</option>
                        <option value="Предложение по доработке">Предложение по доработке</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Описание</label>
                      <textarea
                        rows={3}
                        value={ticketDesc}
                        onChange={(e) => setTicketDesc(e.target.value)}
                        placeholder="Опишите проблему, укажите группу, фамилию или номер ведомости..."
                        required
                        className="w-full rounded-lg border border-input bg-white px-3 py-2 text-sm focus:outline-none focus:border-[#1B2A41]"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ticketAllowLogin}
                        onChange={(e) => setTicketAllowLogin(e.target.checked)}
                        className="accent-[#C9511B]"
                      />
                      Разрешить поддержке войти на портал на 24 часа для диагностики
                    </label>
                    <Button
                      type="submit"
                      disabled={busy || !ticketDesc.trim()}
                      className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                    >
                      Отправить заявку
                    </Button>
                  </form>
                </CardContent>
              </Card>

              <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm border-collapse">
                    <thead>
                      <tr className="bg-[#1B2A41] text-white text-left text-xs">
                        <th className="px-4 py-3 font-semibold">Заявка</th>
                        <th className="px-3 py-3 font-semibold">Дата</th>
                        <th className="px-3 py-3 font-semibold">Описание</th>
                        <th className="px-3 py-3 font-semibold">Статус</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(data?.supportTickets || []).length === 0 ? (
                        <tr>
                          <td colSpan={4} className="p-8 text-center text-xs text-slate-400">
                            Заявок в техподдержку пока нет.
                          </td>
                        </tr>
                      ) : (
                        (data?.supportTickets || []).map((tk) => (
                          <tr key={tk.id} className="hover:bg-[#F7F9FC]">
                            <td className="px-4 py-2.5 font-mono font-bold text-[#1B2A41]">
                              #{tk.number}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-slate-500 whitespace-nowrap">
                              {formatDateRu(tk.createdAt)}
                            </td>
                            <td className="px-3 py-2.5 text-xs text-[#1B2A41]">
                              <p className="font-bold">{tk.category}</p>
                              <p className="text-slate-600 mt-0.5">{tk.description}</p>
                            </td>
                            <td className="px-3 py-2.5">
                              <span className="inline-block rounded-md bg-[#FFF0B8] text-[#78350F] px-2 py-0.5 text-[11px] font-bold">
                                {tk.status}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* MODAL: ПРИНЯТЬ СОТРУДНИКА */}
      <Dialog open={hireOpen} onOpenChange={setHireOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[#1B2A41]">
              <UserPlus className="h-4.5 w-4.5 text-[#C9511B]" />
              Принять сотрудника
            </DialogTitle>
          </DialogHeader>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const res = await runAction({
                action: 'ADD_TEACHER',
                fullName: hireName.trim(),
                login: hireLogin.trim() || undefined,
                position: hirePosition,
                category: hireCategory,
                role: hireRole,
                phone: hirePhone.trim() || undefined,
                password: hirePassword,
              });
              if (res) {
                setHireOpen(false);
                setHireName('');
                setHireLogin('');
                setHirePhone('');
              }
            }}
            className="space-y-3"
          >
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600">ФИО сотрудника</label>
              <Input
                value={hireName}
                onChange={(e) => setHireName(e.target.value)}
                placeholder="Иванов Иван Иванович"
                required
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Роль в системе</label>
                <select
                  value={hireRole}
                  onChange={(e) => setHireRole(e.target.value as typeof hireRole)}
                  className="h-10 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                >
                  <option value="TEACHER">Преподаватель / Куратор</option>
                  <option value="DEPT_HEAD">Зав. отделением</option>
                  <option value="REGISTRAR">Офис-регистратор</option>
                  <option value="DISPATCHER">Диспетчер расписания</option>
                  <option value="DIRECTOR">Директор</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Логин (авто, если пусто)</label>
                <Input
                  value={hireLogin}
                  onChange={(e) => setHireLogin(e.target.value)}
                  placeholder="ivanov.i"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Должность</label>
                <select
                  value={hirePosition}
                  onChange={(e) => setHirePosition(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                >
                  {POSITIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Категория</label>
                <select
                  value={hireCategory}
                  onChange={(e) => setHireCategory(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Телефон</label>
                <Input
                  value={hirePhone}
                  onChange={(e) => setHirePhone(e.target.value)}
                  placeholder="+7 7..."
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Стартовый пароль</label>
                <Input
                  value={hirePassword}
                  onChange={(e) => setHirePassword(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setHireOpen(false)}>
                Отмена
              </Button>
              <Button
                type="submit"
                disabled={busy}
                className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
              >
                Принять сотрудника
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* MODAL: НАЗНАЧИТЬ ПРЕДМЕТ ИЛИ КУРСОВУЮ РАБОТУ (Б-31) */}
      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-[#1B2A41]">
              {assignMode === 'COURSEWORK'
                ? 'Добавить курсовую работу к предмету'
                : 'Назначить предмет преподавателю'}
            </DialogTitle>
          </DialogHeader>

          {/* Mode Switcher: Предмет | Курсовая работа */}
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-slate-200 bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setAssignMode('SUBJECT')}
              className={`rounded-lg py-2 text-xs font-bold transition ${
                assignMode === 'SUBJECT'
                  ? 'bg-[#1B2A41] text-white shadow-sm'
                  : 'text-slate-600 hover:text-[#1B2A41]'
              }`}
            >
              Предмет
            </button>
            <button
              type="button"
              onClick={() => {
                setAssignMode('COURSEWORK');
                const tStreams = (data?.streams || []).filter((s) => s.teacher.id === assignTeacherId);
                if (tStreams.length > 0) {
                  const inGrp = tStreams.find((s) => s.group.id === assignGroupId) || tStreams[0];
                  setAssignGroupId(inGrp.group.id);
                  setCwStreamId(inGrp.id);
                  setCwHoursInput(String(inGrp.courseworkHours || 16));
                } else {
                  setCwStreamId('');
                }
              }}
              className={`rounded-lg py-2 text-xs font-bold transition ${
                assignMode === 'COURSEWORK'
                  ? 'bg-[#C9511B] text-white shadow-sm'
                  : 'text-slate-600 hover:text-[#1B2A41]'
              }`}
            >
              Курсовая работа
            </button>
          </div>

          {assignMode === 'SUBJECT' ? (() => {
            const groupStreams = (data?.streams || []).filter((s) => s.group.id === assignGroupId);
            const groupPractices = (data?.practices || []).filter((p) => p.groupId === assignGroupId);
            const selectedPractice = groupPractices.find((p) => p.id === assignPracticeId) || null;
            const selectedValue = assignPracticeId
              ? `PRAC:${assignPracticeId}`
              : assignSubjectId
              ? `SUBJ:${assignSubjectId}`
              : '';

            // Build categorized searchable options strictly for the selected group (unless "Показать весь справочник" is toggled)
            const seenSubjIds = new Set<string>();
            const groupSubjectOpts = groupStreams
              .filter((s) => {
                if (seenSubjIds.has(s.subject.id)) return false;
                seenSubjIds.add(s.subject.id);
                return true;
              })
              .map((s) => ({
                value: `SUBJ:${s.subject.id}`,
                label: s.subject.displayName,
                group: 'Предметы группы',
                badge: `${s.subject.hoursTotal} ч`,
                subtitle: `${s.semester} сем. · ${s.teacher.fullName}`,
                keywords: `${s.subject.nameRu} ${s.subject.nameKk} ${s.teacher.fullName}`,
              }));

            const prodPracticeOpts = groupPractices
              .filter((p) => p.kind === 'PRODUCTION')
              .map((p) => ({
                value: `PRAC:${p.id}`,
                label: p.title,
                group: 'Производственная практика',
                badge: `${p.hoursTotal} ч · ${p.semester} сем.`,
                subtitle: `${p.roLabel || p.moduleCode}${p.dateRange ? ` · ${p.dateRange}` : ''} · ${
                  p.teacherName ? `Назначен: ${p.teacherName}` : 'Не назначен'
                }`,
                keywords: `практика производственная өндірістік тәжірибе ${p.code} ${p.moduleCode} ${p.roLabel} ${p.title}`,
              }));

            const eduPracticeOpts = groupPractices
              .filter((p) => p.kind === 'EDUCATIONAL')
              .map((p) => ({
                value: `PRAC:${p.id}`,
                label: p.title,
                group: 'Учебная практика',
                badge: `${p.hoursTotal} ч · ${p.semester} сем.`,
                subtitle: `${p.roLabel || p.moduleCode}${p.dateRange ? ` · ${p.dateRange}` : ''} · ${
                  p.teacherName ? `Назначен: ${p.teacherName}` : 'Не назначен'
                }`,
                keywords: `практика учебная оқу тәжірибе ${p.code} ${p.moduleCode} ${p.roLabel} ${p.title}`,
              }));

            const allCatalogOpts = assignShowAllCatalog
              ? (data?.subjects || [])
                  .filter((s) => !seenSubjIds.has(s.id))
                  .map((s) => ({
                    value: `SUBJ:${s.id}`,
                    label: s.displayName,
                    group: 'Весь справочник колледжа',
                    badge: `${s.hoursTotal} ч`,
                    keywords: `${s.nameRu} ${s.nameKk} ${s.code}`,
                  }))
              : [];

            const combinedOpts = [
              ...groupSubjectOpts,
              ...prodPracticeOpts,
              ...eduPracticeOpts,
              ...allCatalogOpts,
            ];

            const isPracticeTransfer = Boolean(
              selectedPractice?.teacherId && selectedPractice.teacherId !== assignTeacherId
            );
            const newNameLooksLikePractice = /(?:практик|тәжірибе)/i.test(assignNewSubjectName);

            return (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!assignNewSubjectName.trim() && selectedPractice) {
                  setBusy(true);
                  setError('');
                  try {
                    const res = await fetch('/api/admin/practices', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        action: 'ASSIGN_TEACHER',
                        practiceId: selectedPractice.id,
                        teacherId: assignTeacherId,
                        transfer: isPracticeTransfer,
                      }),
                    });
                    const j = await res.json();
                    if (!res.ok) {
                      setError(j.error || 'Не удалось назначить практику');
                      return;
                    }
                    setNotice(
                      `${isPracticeTransfer ? 'Практика передана' : 'Практика назначена'}: ${selectedPractice.title} (${selectedPractice.groupName}) → ${j.teacherName}`
                    );
                    setAssignPracticeId('');
                    setAssignOpen(false);
                    await load();
                  } finally {
                    setBusy(false);
                  }
                  return;
                }

                const res = await runAction({
                  action: 'ASSIGN_STREAM',
                  teacherId: assignTeacherId,
                  groupId: assignGroupId,
                  subjectId: assignNewSubjectName.trim() ? undefined : assignSubjectId,
                  newSubjectName: assignNewSubjectName.trim() || undefined,
                  hoursTotal: assignHours,
                  controlForm: assignControlForm,
                  semester: assignSemester,
                  academicYear: settingsDraft.current_academic_year || '2026-2027',
                });
                if (res) setAssignOpen(false);
              }}
              className="space-y-3"
            >
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Преподаватель</label>
                <select
                  value={assignTeacherId}
                  disabled={assignTeacherLocked}
                  onChange={(e) => setAssignTeacherId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-white px-2.5 text-xs disabled:bg-slate-50"
                  required
                >
                  {(data?.teachers || [])
                    .filter((t) => t.hrStatus !== 'FIRED')
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName} ({t.rate.toFixed(2)} ст.)
                      </option>
                    ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">1. Сначала выберите группу</label>
                <SearchableSelect
                  value={assignGroupId}
                  onChange={(val) => {
                    setAssignGroupId(val);
                    setAssignPracticeId('');
                    setAssignSubjectId('');
                  }}
                  options={(data?.groups || []).map((g) => ({
                    value: g.id,
                    label: g.name,
                    group: `${g.course} курс`,
                    badge: `${g.course} к.`,
                  }))}
                  groupOrder={['1 курс', '2 курс', '3 курс', '4 курс']}
                  placeholder="Выберите группу..."
                  searchPlaceholder="Поиск группы..."
                  buttonClassName="h-10 text-xs"
                />
              </div>
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-600">
                    2. Существующий предмет или практика группы
                  </label>
                  <button
                    type="button"
                    onClick={() => setAssignShowAllCatalog((v) => !v)}
                    className="text-[11px] font-semibold text-[#C9511B] hover:underline"
                  >
                    {assignShowAllCatalog ? 'Только предметы группы' : 'Показать весь справочник'}
                  </button>
                </div>
                <SearchableSelect
                  value={selectedValue}
                  disabled={Boolean(assignNewSubjectName.trim())}
                  onChange={(val) => {
                    if (val.startsWith('PRAC:')) {
                      const pid = val.slice(5);
                      setAssignPracticeId(pid);
                      setAssignSubjectId('');
                      const pr = groupPractices.find((x) => x.id === pid);
                      if (pr) {
                        setAssignHours(pr.hoursTotal);
                        setAssignSemester(pr.semester);
                        const low = (pr.controlRaw || '').toLowerCase();
                        setAssignControlForm(
                          low === 'экзамен'
                            ? 'EXAM'
                            : low === 'зачёт' || low === 'зачет'
                            ? 'DIFF_CREDIT'
                            : 'PRACTICE'
                        );
                      }
                    } else if (val.startsWith('SUBJ:')) {
                      const sid = val.slice(5);
                      setAssignPracticeId('');
                      setAssignSubjectId(sid);
                      const sb = (data?.subjects || []).find((x) => x.id === sid);
                      if (sb) {
                        setAssignHours(sb.hoursTotal);
                      }
                    }
                  }}
                  options={combinedOpts}
                  groupOrder={[
                    'Предметы группы',
                    'Производственная практика',
                    'Учебная практика',
                    'Весь справочник колледжа',
                  ]}
                  placeholder="Выберите предмет или практику..."
                  searchPlaceholder="Поиск: практика, тәжірибе, КМ 2, ОН 2.5..."
                  emptyText="В этой группе нет подходящих предметов — нажмите «Показать весь справочник»"
                  buttonClassName="h-10 text-xs"
                />
                {selectedPractice && (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] text-slate-700 space-y-0.5">
                    <p className="font-bold text-[#1B2A41]">
                      {selectedPractice.title} ({selectedPractice.code})
                    </p>
                    <p>
                      {selectedPractice.moduleCode}
                      {selectedPractice.roLabel ? ` · ${selectedPractice.roLabel}` : ''} ·{' '}
                      {selectedPractice.semester} сем. · <strong>{selectedPractice.hoursTotal} ч</strong> ·{' '}
                      {selectedPractice.controlLabel}
                      {selectedPractice.dateRange ? ` · ${selectedPractice.dateRange}` : ''}
                    </p>
                    <p className="text-slate-500">
                      Часы, семестр и контроль практики заполняются автоматически (менять их можно в разделе «Практики групп»).
                    </p>
                    {isPracticeTransfer && (
                      <p className="font-bold text-amber-800 pt-0.5">
                        Уже назначена преподавателю: {selectedPractice.teacherName}. Нажмите «Передать практику» — дубль не создастся.
                      </p>
                    )}
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">
                  Или создать новый предмет (если нет в списке)
                </label>
                <Input
                  value={assignNewSubjectName}
                  onChange={(e) => {
                    setAssignNewSubjectName(e.target.value);
                    if (e.target.value.trim()) setAssignPracticeId('');
                  }}
                  placeholder="Например: Базы данных и SQL"
                />
                {newNameLooksLikePractice && groupPractices.length > 0 && (
                  <p className="text-[11px] font-bold text-[#C9511B]">
                    Практики этой группы ({groupPractices.length}) уже есть в списке выше — выберите нужную из раздела «Производственная / Учебная практика».
                  </p>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Часы</label>
                  <Input
                    type="text"
                    inputMode="numeric"
                    disabled={Boolean(selectedPractice)}
                    value={assignHours}
                    onChange={(e) => setAssignHours(Number(e.target.value.replace(/[^\d]/g, '')) || 72)}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Семестр</label>
                  <select
                    value={assignSemester}
                    disabled={Boolean(selectedPractice)}
                    onChange={(e) => setAssignSemester(Number(e.target.value))}
                    className="h-10 w-full rounded-lg border border-input bg-white px-2 text-xs disabled:bg-slate-100"
                  >
                    <option value={1}>1 сем.</option>
                    <option value={2}>2 сем.</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Контроль</label>
                  <select
                    value={assignControlForm}
                    disabled={Boolean(selectedPractice)}
                    onChange={(e) => setAssignControlForm(e.target.value as typeof assignControlForm)}
                    className="h-10 w-full rounded-lg border border-input bg-white px-2 text-xs disabled:bg-slate-100"
                  >
                    <option value="DIFF_CREDIT">Зачёт</option>
                    <option value="EXAM">Экзамен</option>
                    <option value="PRACTICE">Практика</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setAssignOpen(false)}>
                  Отмена
                </Button>
                <Button
                  type="submit"
                  disabled={busy || (!assignNewSubjectName.trim() && !selectedPractice && !assignSubjectId)}
                  className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                >
                  {isPracticeTransfer ? 'Передать практику' : 'Назначить'}
                </Button>
              </div>
            </form>
            );
          })() : (() => {
            const teacherStreams = (data?.streams || []).filter((s) => s.teacher.id === assignTeacherId);
            const teacherGroupIds = Array.from(new Set(teacherStreams.map((s) => s.group.id)));
            const teacherGroups = (data?.groups || []).filter((g) => teacherGroupIds.includes(g.id));
            const activeGrpId = teacherGroupIds.includes(assignGroupId)
              ? assignGroupId
              : teacherGroups[0]?.id || '';
            const groupStreams = teacherStreams.filter((s) => s.group.id === activeGrpId);
            const selectedCwStream =
              groupStreams.find((s) => s.id === cwStreamId) || groupStreams[0] || null;
            const cwNum = Number(cwHoursInput) || 0;
            const totalH = selectedCwStream?.subject.hoursTotal || 0;
            const exceedsHours = selectedCwStream ? cwNum <= 0 || cwNum > totalH : true;
            const existingStmts = selectedCwStream?.statementsSummary || [];

            return (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!selectedCwStream || exceedsHours) return;
                  const res = await runAction({
                    action: 'SET_COURSEWORK',
                    streamId: selectedCwStream.id,
                    courseworkHours: cwNum,
                  });
                  if (res) setAssignOpen(false);
                }}
                className="space-y-3"
              >
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-600">Преподаватель</label>
                  <select
                    value={assignTeacherId}
                    disabled={assignTeacherLocked}
                    onChange={(e) => {
                      const nextTid = e.target.value;
                      setAssignTeacherId(nextTid);
                      const nextStreams = (data?.streams || []).filter((s) => s.teacher.id === nextTid);
                      setAssignGroupId(nextStreams[0]?.group.id || '');
                      setCwStreamId(nextStreams[0]?.id || '');
                    }}
                    className="h-10 w-full rounded-lg border border-input bg-white px-2.5 text-xs disabled:bg-slate-50"
                  >
                    {(data?.teachers || [])
                      .filter((t) => t.hrStatus !== 'FIRED')
                      .map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.fullName}
                        </option>
                      ))}
                  </select>
                </div>

                {teacherStreams.length === 0 ? (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950 font-semibold">
                    У этого преподавателя пока нет назначенных предметов. Сначала назначьте предмет преподавателю на вкладке «Предмет».
                  </div>
                ) : (
                  <>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">Группа</label>
                      <select
                        value={activeGrpId}
                        onChange={(e) => {
                          const gid = e.target.value;
                          setAssignGroupId(gid);
                          const first = teacherStreams.find((s) => s.group.id === gid);
                          setCwStreamId(first?.id || '');
                          setCwHoursInput(String(first?.courseworkHours || 16));
                        }}
                        className="h-10 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                      >
                        {teacherGroups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} ({g.course} курс)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600">
                        Предмет, к которому относится курсовая
                      </label>
                      <select
                        value={selectedCwStream?.id || ''}
                        onChange={(e) => {
                          setCwStreamId(e.target.value);
                          const found = groupStreams.find((s) => s.id === e.target.value);
                          setCwHoursInput(String(found?.courseworkHours || 16));
                        }}
                        className="h-10 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                      >
                        {groupStreams.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.subject.displayName} · {s.semester} полугодие · {s.subject.hoursTotal} ч
                            {s.courseworkEnabled ? ` [Курсовая ${s.courseworkHours} ч]` : ''}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-600">Часы курсовой</label>
                        <Input
                          type="text"
                          inputMode="numeric"
                          value={cwHoursInput}
                          onChange={(e) => setCwHoursInput(e.target.value.replace(/[^\d]/g, ''))}
                          placeholder="16"
                          required
                        />
                        {selectedCwStream && cwNum > totalH && (
                          <p className="text-[11px] font-bold text-red-600">
                            Не может превышать {totalH} ч предмета!
                          </p>
                        )}
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold text-slate-600">Полугодие (из предмета)</label>
                        <Input
                          value={selectedCwStream ? `${selectedCwStream.semester} полугодие` : '—'}
                          readOnly
                          disabled
                          className="bg-slate-50"
                        />
                      </div>
                    </div>

                    {selectedCwStream && (
                      <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] p-3 text-xs text-slate-700 space-y-1">
                        <p>
                          Новый предмет не создаётся. <strong>{cwNum || 0} ч</strong> входят в{' '}
                          <strong>{totalH} ч</strong> предмета, нагрузка преподавателя не изменится. В ведомости появится столбец «Курсовая», оценка войдёт в среднее вместе с РО.
                        </p>
                        {existingStmts.length > 0 && (
                          <p className="text-[11px] text-amber-800 font-semibold">
                            Статус ведомости:{' '}
                            {existingStmts
                              .map((s) =>
                                `${s.number} (${
                                  s.status === 'APPROVED'
                                    ? 'Утверждена — старый итог сохранится до открытия столбца курсовой'
                                    : s.status === 'SUBMITTED'
                                    ? 'Сдана — старый итог сохранится до открытия столбца курсовой'
                                    : 'Черновик — добавится пустой столбец «Курсовая»'
                                })`
                              )
                              .join('; ')}
                          </p>
                        )}
                      </div>
                    )}
                  </>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="outline" onClick={() => setAssignOpen(false)}>
                    Отмена
                  </Button>
                  <Button
                    type="submit"
                    disabled={busy || !selectedCwStream || exceedsHours}
                    className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                  >
                    {selectedCwStream?.courseworkEnabled ? 'Сохранить курсовую' : 'Добавить курсовую'}
                  </Button>
                </div>
              </form>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* MODAL: ИЗМЕНИТЬ / ПЕРЕДАТЬ ПОТОК */}
      <Dialog open={Boolean(editingStream)} onOpenChange={(o) => !o && setEditingStream(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="text-[#1B2A41]">
              Изменить поток · {editingStream?.group.name}
            </DialogTitle>
          </DialogHeader>
          {editingStream && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const res = await runAction({
                  action: 'UPDATE_STREAM',
                  streamId: editingStream.id,
                  teacherId: editStreamTeacherId,
                  subjectNameRu: editStreamSubjectName.trim(),
                });
                if (res) setEditingStream(null);
              }}
              className="space-y-3"
            >
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Название предмета</label>
                <Input
                  value={editStreamSubjectName}
                  onChange={(e) => setEditStreamSubjectName(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-600">Преподаватель</label>
                <select
                  value={editStreamTeacherId}
                  onChange={(e) => setEditStreamTeacherId(e.target.value)}
                  className="h-10 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                >
                  {(data?.teachers || [])
                    .filter((t) => t.hrStatus !== 'FIRED')
                    .map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.fullName} ({t.rate.toFixed(2)} ст.)
                      </option>
                    ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => setEditingStream(null)}>
                  Отмена
                </Button>
                <Button
                  type="submit"
                  disabled={busy}
                  className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                >
                  Сохранить
                </Button>
              </div>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
