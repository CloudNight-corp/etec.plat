'use client';

import {
  AlertTriangle,
  BookOpen,
  Check,
  GraduationCap,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import * as React from 'react';
import { ArchiveStreamModal } from '@/components/archive-stream-modal';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface CollegeTeacher {
  id: string;
  fullName: string;
  login: string;
  email: string;
  phone: string | null;
  role: string;
  isActive: boolean;
  curatedGroups: Array<{ id: string; name: string }>;
  _count: { teachingStreams: number };
}

interface CollegeGroup {
  id: string;
  name: string;
  course: number;
  language: string;
  activeStudents: number;
  isCommercial: boolean;
  allowPeSubgroups: boolean;
}

interface CollegeSubject {
  id: string;
  code: string;
  nameRu: string;
  nameKk: string;
  displayName: string;
  hoursTotal: number;
  credits: number;
  controlForm: 'EXAM' | 'DIFF_CREDIT' | 'PRACTICE';
  _count: { streams: number };
}

interface CollegeStream {
  id: string;
  code: string;
  subgroup: number;
  semester: number;
  academicYear: string;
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
  _count: { statements: number; grades: number; schedules: number };
}

interface CollegeData {
  teachers: CollegeTeacher[];
  groups: CollegeGroup[];
  subjects: CollegeSubject[];
  streams: CollegeStream[];
}

export function AdminCollegeManager({
  onGlobalNotice,
}: {
  onGlobalNotice?: (msg: string) => void;
}) {
  const [data, setData] = React.useState<CollegeData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [subTab, setSubTab] = React.useState<'TEACHERS' | 'SUBJECTS'>('TEACHERS');

  // Add teacher form
  const [tFullName, setTFullName] = React.useState('');
  const [tLogin, setTLogin] = React.useState('');
  const [tPhone, setTPhone] = React.useState('');
  const [tIin, setTIin] = React.useState('');
  const [tRole, setTRole] = React.useState<'TEACHER' | 'DEPT_HEAD' | 'DISPATCHER' | 'REGISTRAR'>('TEACHER');

  // Selected teacher for stream assignment/management
  const [selectedTeacherId, setSelectedTeacherId] = React.useState('');
  const [teacherSearch, setTeacherSearch] = React.useState('');
  const [streamSearch, setStreamSearch] = React.useState('');

  // Assign stream form
  const [assignGroupId, setAssignGroupId] = React.useState('');
  const [assignMode, setAssignMode] = React.useState<'NEW' | 'EXISTING'>('NEW');
  const [assignSubjectId, setAssignSubjectId] = React.useState('');
  const [assignNewName, setAssignNewName] = React.useState('');
  const [assignSubgroup, setAssignSubgroup] = React.useState<0 | 1 | 2>(0);
  const [assignSemester, setAssignSemester] = React.useState<1 | 2>(1);
  const [assignControlForm, setAssignControlForm] = React.useState<'DIFF_CREDIT' | 'EXAM' | 'PRACTICE'>('DIFF_CREDIT');
  const [assignHours, setAssignHours] = React.useState('72');

  // Inline edit stream
  const [editingStreamId, setEditingStreamId] = React.useState<string | null>(null);
  const [archiveModalStreamIds, setArchiveModalStreamIds] = React.useState<string[]>([]);
  const [editStreamName, setEditStreamName] = React.useState('');
  const [editStreamTeacherId, setEditStreamTeacherId] = React.useState('');
  const [editStreamGroupId, setEditStreamGroupId] = React.useState('');
  const [editStreamSubgroup, setEditStreamSubgroup] = React.useState<0 | 1 | 2>(0);

  // Subject catalog form & edit
  const [subjectSearch, setSubjectSearch] = React.useState('');
  const [newSubjName, setNewSubjName] = React.useState('');
  const [newSubjNameKk, setNewSubjNameKk] = React.useState('');
  const [newSubjHours, setNewSubjHours] = React.useState('72');
  const [newSubjControl, setNewSubjControl] = React.useState<'DIFF_CREDIT' | 'EXAM' | 'PRACTICE'>('DIFF_CREDIT');
  const [editingSubjectId, setEditingSubjectId] = React.useState<string | null>(null);
  const [editSubjName, setEditSubjName] = React.useState('');
  const [editSubjNameKk, setEditSubjNameKk] = React.useState('');

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/college', { cache: 'no-store' });
      if (res.ok) {
        const j: CollegeData = await res.json();
        setData(j);
        setSelectedTeacherId((prev) => prev || j.teachers[0]?.id || '');
        setAssignGroupId((prev) => prev || j.groups[0]?.id || '');
        setAssignSubjectId((prev) => prev || j.subjects[0]?.id || '');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function postAction(payload: Record<string, unknown>) {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await fetch('/api/admin/college', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка операции');
        return { ok: false, data: j };
      }
      if (j.message) {
        setNotice(j.message);
        onGlobalNotice?.(j.message);
      }
      await load();
      return { ok: true, data: j };
    } finally {
      setBusy(false);
    }
  }

  async function handleAddTeacher(e: React.FormEvent) {
    e.preventDefault();
    const res = await postAction({
      action: 'ADD_TEACHER',
      fullName: tFullName.trim(),
      login: tLogin.trim() || undefined,
      phone: tPhone.trim() || undefined,
      iin: tIin.trim() || undefined,
      role: tRole,
    });
    if (res.ok) {
      setTFullName('');
      setTLogin('');
      setTPhone('');
      setTIin('');
      if (res.data?.teacher?.id) {
        setSelectedTeacherId(res.data.teacher.id);
      }
    }
  }

  async function handleAssignStream(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTeacherId || !assignGroupId) return;
    const res = await postAction({
      action: 'ASSIGN_STREAM',
      teacherId: selectedTeacherId,
      groupId: assignGroupId,
      subjectId: assignMode === 'EXISTING' ? assignSubjectId : undefined,
      newSubjectName: assignMode === 'NEW' ? assignNewName.trim() : undefined,
      hoursTotal: Number(assignHours) || 72,
      controlForm: assignControlForm,
      subgroup: assignSubgroup,
      semester: assignSemester,
      academicYear: '2026-2027',
    });
    if (res.ok) {
      setAssignNewName('');
    }
  }

  function startEditStream(st: CollegeStream) {
    setEditingStreamId(st.id);
    setEditStreamName(st.subject.nameRu);
    setEditStreamTeacherId(st.teacher.id);
    setEditStreamGroupId(st.group.id);
    setEditStreamSubgroup((st.subgroup === 1 || st.subgroup === 2 ? st.subgroup : 0) as 0 | 1 | 2);
  }

  async function saveEditStream(streamId: string) {
    const res = await postAction({
      action: 'UPDATE_STREAM',
      streamId,
      teacherId: editStreamTeacherId,
      groupId: editStreamGroupId,
      subgroup: editStreamSubgroup,
      subjectNameRu: editStreamName.trim(),
    });
    if (res.ok) setEditingStreamId(null);
  }

  function openArchiveStream(st: CollegeStream) {
    setArchiveModalStreamIds([st.id]);
  }

  async function handleCreateSubject(e: React.FormEvent) {
    e.preventDefault();
    if (/^\s*(?:ООМ|ЖММ|ПМ|КМ|БМ|РО|ОН)\s*\d+/i.test(newSubjName.trim())) {
      setError('Модуль и РО укажите в своих полях — в названии предмета пишите только название дисциплины.');
      return;
    }
    const res = await postAction({
      action: 'CREATE_SUBJECT',
      nameRu: newSubjName.trim(),
      nameKk: newSubjNameKk.trim() || undefined,
      hoursTotal: Number(newSubjHours) || 72,
      controlForm: newSubjControl,
    });
    if (res.ok) {
      setNewSubjName('');
      setNewSubjNameKk('');
    }
  }

  async function saveEditSubject(subjectId: string) {
    const res = await postAction({
      action: 'UPDATE_SUBJECT',
      subjectId,
      nameRu: editSubjName.trim(),
      nameKk: editSubjNameKk.trim() || undefined,
    });
    if (res.ok) setEditingSubjectId(null);
  }

  async function deleteSubject(subj: CollegeSubject) {
    const hasRefs = subj._count.streams > 0;
    const msg = hasRefs
      ? `Предмет «${subj.displayName}» привязан к ${subj._count.streams} учебным потокам. Удалить предмет вместе с потоками?`
      : `Удалить предмет «${subj.displayName}» из справочника?`;
    if (!window.confirm(msg)) return;
    await postAction({
      action: 'DELETE_SUBJECT',
      subjectId: subj.id,
      force: hasRefs,
    });
  }

  const filteredTeachers = (data?.teachers || []).filter((t) => {
    const q = teacherSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      t.fullName.toLowerCase().includes(q) ||
      t.login.toLowerCase().includes(q) ||
      t.curatedGroups.some((g) => g.name.toLowerCase().includes(q))
    );
  });

  const selectedTeacher = (data?.teachers || []).find((t) => t.id === selectedTeacherId) || null;
  const teacherStreams = (data?.streams || []).filter((st) => {
    if (selectedTeacherId && st.teacher.id !== selectedTeacherId) return false;
    const q = streamSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      st.subject.nameRu.toLowerCase().includes(q) ||
      st.group.name.toLowerCase().includes(q)
    );
  });

  const filteredSubjects = (data?.subjects || []).filter((s) => {
    const q = subjectSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      s.nameRu.toLowerCase().includes(q) ||
      s.nameKk.toLowerCase().includes(q) ||
      s.code.toLowerCase().includes(q)
    );
  });

  const selectedAssignGroup = (data?.groups || []).find((g) => g.id === assignGroupId);

  if (loading && !data) {
    return (
      <Card className="border-slate-200">
        <CardContent className="py-10 text-center text-sm text-slate-500">
          Загрузка данных управления колледжем...
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-[#182840] flex items-center gap-2">
            <GraduationCap className="h-5 w-5 text-[#EA580C]" />
            Управление колледжем: Преподаватели, потоки и предметы
          </h2>
          <p className="text-xs text-slate-600">
            Добавляйте преподавателей, назначайте/удаляйте предметы и исправляйте смешанные названия без вмешательства разработчиков
          </p>
        </div>
        <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 text-xs">
          <button
            type="button"
            onClick={() => setSubTab('TEACHERS')}
            className={`rounded-lg px-3 py-1.5 font-bold transition ${
              subTab === 'TEACHERS'
                ? 'bg-[#182840] text-white'
                : 'text-slate-600 hover:text-[#182840]'
            }`}
          >
            Преподаватели и их предметы ({data?.teachers.length || 0})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('SUBJECTS')}
            className={`rounded-lg px-3 py-1.5 font-bold transition ${
              subTab === 'SUBJECTS'
                ? 'bg-[#182840] text-white'
                : 'text-slate-600 hover:text-[#182840]'
            }`}
          >
            Справочник предметов ({data?.subjects.length || 0})
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {subTab === 'TEACHERS' ? (
        <div className="space-y-5">
          {/* Quick Add Teacher */}
          <Card className="border-etec-200">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <UserPlus className="h-4 w-4 text-[#EA580C]" />
                Добавить преподавателя / сотрудника (пароль по умолчанию: Etec2026!)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddTeacher} className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
                <Input
                  value={tFullName}
                  onChange={(e) => setTFullName(e.target.value)}
                  placeholder="ФИО преподавателя *"
                  className="lg:col-span-2 bg-white text-xs"
                  required
                />
                <Input
                  value={tLogin}
                  onChange={(e) => setTLogin(e.target.value)}
                  placeholder="Логин (авто если пусто)"
                  className="bg-white text-xs"
                />
                <Input
                  value={tIin}
                  onChange={(e) => setTIin(e.target.value.replace(/\D/g, '').slice(0, 12))}
                  placeholder="ИИН (необязательно)"
                  className="bg-white text-xs"
                />
                <select
                  value={tRole}
                  onChange={(e) =>
                    setTRole(e.target.value as 'TEACHER' | 'DEPT_HEAD' | 'DISPATCHER' | 'REGISTRAR')
                  }
                  className="h-10 rounded-lg border border-input bg-white px-2.5 text-xs font-semibold"
                >
                  <option value="TEACHER">Преподаватель / Куратор</option>
                  <option value="DEPT_HEAD">Зав. отделением</option>
                  <option value="DISPATCHER">Диспетчер</option>
                  <option value="REGISTRAR">Офис-регистратор</option>
                </select>
                <Button type="submit" disabled={busy} className="bg-[#EA580C] hover:bg-[#D95B16] text-white text-xs">
                  <Plus className="h-4 w-4 mr-1" />
                  Добавить
                </Button>
              </form>
            </CardContent>
          </Card>

          {/* Two-column Teacher selector + Teacher's streams */}
          <div className="grid gap-5 lg:grid-cols-12">
            {/* Left: Teachers list */}
            <Card className="lg:col-span-4 border-slate-200 overflow-hidden">
              <CardHeader className="bg-slate-50 border-b py-3 space-y-2">
                <CardTitle className="text-sm">Выберите преподавателя</CardTitle>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <Input
                    value={teacherSearch}
                    onChange={(e) => setTeacherSearch(e.target.value)}
                    placeholder="Поиск преподавателя..."
                    className="h-8 pl-8 bg-white text-xs"
                  />
                </div>
              </CardHeader>
              <CardContent className="p-0 max-h-[560px] overflow-y-auto divide-y">
                {filteredTeachers.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTeacherId(t.id)}
                    className={`w-full text-left px-3.5 py-2.5 transition flex items-center justify-between gap-2 ${
                      selectedTeacherId === t.id
                        ? 'bg-orange-50/90 border-l-4 border-l-[#EA580C]'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-[#182840] truncate">{t.fullName}</p>
                      <p className="text-[11px] text-slate-500 truncate">
                        {t.login}
                        {t.curatedGroups.length > 0
                          ? ` • Кур: ${t.curatedGroups.map((g) => g.name).join(', ')}`
                          : ''}
                      </p>
                    </div>
                    <Badge variant="secondary" className="text-[10px] shrink-0">
                      {t._count.teachingStreams} предм.
                    </Badge>
                  </button>
                ))}
              </CardContent>
            </Card>

            {/* Right: Assign new subject + Manage teacher's streams */}
            <div className="lg:col-span-8 space-y-4">
              {selectedTeacher && (
                <Card className="border-etec-200">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm flex items-center gap-2">
                      <Plus className="h-4 w-4 text-[#EA580C]" />
                      Добавить предмет преподавателю: {selectedTeacher.fullName}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <form onSubmit={handleAssignStream} className="space-y-3">
                      <div className="flex flex-wrap gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => setAssignMode('NEW')}
                          className={`rounded-lg border px-3 py-1 font-bold ${
                            assignMode === 'NEW'
                              ? 'border-[#EA580C] bg-orange-50 text-[#EA580C]'
                              : 'border-slate-200 text-slate-600'
                          }`}
                        >
                          Ввести новое название предмета
                        </button>
                        <button
                          type="button"
                          onClick={() => setAssignMode('EXISTING')}
                          className={`rounded-lg border px-3 py-1 font-bold ${
                            assignMode === 'EXISTING'
                              ? 'border-[#EA580C] bg-orange-50 text-[#EA580C]'
                              : 'border-slate-200 text-slate-600'
                          }`}
                        >
                          Выбрать из справочника ({data?.subjects.length || 0})
                        </button>
                      </div>

                      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="sm:col-span-2">
                          {assignMode === 'NEW' ? (
                            <Input
                              value={assignNewName}
                              onChange={(e) => setAssignNewName(e.target.value)}
                              placeholder="Название предмета (напр. Р.О 8.4. Жөндеу жұмыстарына...)"
                              className="bg-white text-xs"
                              required
                            />
                          ) : (
                            <select
                              value={assignSubjectId}
                              onChange={(e) => setAssignSubjectId(e.target.value)}
                              className="h-10 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                            >
                              {(data?.subjects || []).map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.displayName} ({s.hoursTotal}ч)
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        <select
                          value={assignGroupId}
                          onChange={(e) => setAssignGroupId(e.target.value)}
                          className="h-10 rounded-lg border border-input bg-white px-2.5 text-xs font-semibold"
                        >
                          {(data?.groups || []).map((g) => (
                            <option key={g.id} value={g.id}>
                              {g.name} ({g.activeStudents} студ.{g.isCommercial ? ', комм.' : ''})
                            </option>
                          ))}
                        </select>

                        <select
                          value={assignSubgroup}
                          onChange={(e) => setAssignSubgroup(Number(e.target.value) as 0 | 1 | 2)}
                          className="h-10 rounded-lg border border-input bg-white px-2.5 text-xs"
                        >
                          <option value={0}>Вся группа (подгр. 0)</option>
                          <option value={1} disabled={selectedAssignGroup && !selectedAssignGroup.allowPeSubgroups}>
                            1 подгруппа (физра &gt; 20, только «М»)
                          </option>
                          <option value={2} disabled={selectedAssignGroup && !selectedAssignGroup.allowPeSubgroups}>
                            2 подгруппа (физра &gt; 20, только «М»)
                          </option>
                        </select>
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <select
                          value={assignSemester}
                          onChange={(e) => setAssignSemester(Number(e.target.value) as 1 | 2)}
                          className="h-9 rounded-lg border border-input bg-white px-2.5 text-xs"
                        >
                          <option value={1}>1 семестр (2026-2027)</option>
                          <option value={2}>2 семестр (2026-2027)</option>
                        </select>
                        {assignMode === 'NEW' && (
                          <>
                            <select
                              value={assignControlForm}
                              onChange={(e) =>
                                setAssignControlForm(
                                  e.target.value as 'DIFF_CREDIT' | 'EXAM' | 'PRACTICE'
                                )
                              }
                              className="h-9 rounded-lg border border-input bg-white px-2.5 text-xs"
                            >
                              <option value="DIFF_CREDIT">Зачёт / Диф. зачёт</option>
                              <option value="EXAM">Экзамен</option>
                              <option value="PRACTICE">Практика</option>
                            </select>
                            <Input
                              type="text"
                              inputMode="numeric"
                              value={assignHours}
                              onChange={(e) => setAssignHours(e.target.value)}
                              className="h-9 w-24 bg-white text-xs"
                              placeholder="Часы"
                            />
                          </>
                        )}
                        <Button type="submit" size="sm" disabled={busy}>
                          <Plus className="h-3.5 w-3.5 mr-1" />
                          Назначить предмет
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              )}

              {/* Teacher's streams list */}
              <Card className="border-slate-200 overflow-hidden">
                <CardHeader className="bg-slate-50 border-b py-3 flex flex-row flex-wrap items-center justify-between gap-2">
                  <CardTitle className="text-sm">
                    Предметы преподавателя ({teacherStreams.length})
                  </CardTitle>
                  <div className="relative w-64">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <Input
                      value={streamSearch}
                      onChange={(e) => setStreamSearch(e.target.value)}
                      placeholder="Фильтр по группе или предмету..."
                      className="h-8 pl-8 bg-white text-xs"
                    />
                  </div>
                </CardHeader>
                <CardContent className="p-0 max-h-[420px] overflow-y-auto divide-y">
                  {teacherStreams.length === 0 ? (
                    <p className="p-6 text-center text-xs text-slate-500">
                      У выбранного преподавателя пока нет назначенных предметов.
                    </p>
                  ) : (
                    teacherStreams.map((st) => {
                      const isEditing = editingStreamId === st.id;
                      return (
                        <div key={st.id} className="p-3 text-xs space-y-2 hover:bg-slate-50/70">
                          {isEditing ? (
                            <div className="space-y-2 rounded-lg border border-orange-200 bg-orange-50/40 p-2.5">
                              <Input
                                value={editStreamName}
                                onChange={(e) => setEditStreamName(e.target.value)}
                                className="h-8 bg-white text-xs font-semibold"
                                placeholder="Название предмета"
                              />
                              <div className="grid gap-2 sm:grid-cols-3">
                                <select
                                  value={editStreamGroupId}
                                  onChange={(e) => setEditStreamGroupId(e.target.value)}
                                  className="h-8 rounded border border-input bg-white px-2 text-xs"
                                >
                                  {(data?.groups || []).map((g) => (
                                    <option key={g.id} value={g.id}>
                                      {g.name}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={editStreamTeacherId}
                                  onChange={(e) => setEditStreamTeacherId(e.target.value)}
                                  className="h-8 rounded border border-input bg-white px-2 text-xs"
                                >
                                  {(data?.teachers || []).map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.fullName}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={editStreamSubgroup}
                                  onChange={(e) =>
                                    setEditStreamSubgroup(Number(e.target.value) as 0 | 1 | 2)
                                  }
                                  className="h-8 rounded border border-input bg-white px-2 text-xs"
                                >
                                  <option value={0}>Вся группа</option>
                                  <option value={1}>1 подгруппа</option>
                                  <option value={2}>2 подгруппа</option>
                                </select>
                              </div>
                              <div className="flex justify-end gap-1.5">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 text-xs"
                                  onClick={() => setEditingStreamId(null)}
                                >
                                  <X className="h-3.5 w-3.5 mr-1" />
                                  Отмена
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  className="h-7 text-xs"
                                  disabled={busy}
                                  onClick={() => void saveEditStream(st.id)}
                                >
                                  <Check className="h-3.5 w-3.5 mr-1" />
                                  Сохранить
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <Badge variant="outline" className="font-bold text-[10px] bg-white">
                                    {st.group.name}
                                  </Badge>
                                  {st.subgroup > 0 && (
                                    <Badge variant="secondary" className="text-[10px]">
                                      {st.subgroup} подгр.
                                    </Badge>
                                  )}
                                  <span className="text-[10px] text-slate-400">
                                    {st.academicYear} • {st.semester} сем.
                                  </span>
                                  {st._count.statements > 0 && (
                                    <Badge variant="success" className="text-[10px]">
                                      Ведомостей: {st._count.statements}
                                    </Badge>
                                  )}
                                </div>
                                <p className="font-bold text-[#182840] leading-snug">
                                  {st.subject.displayName}
                                </p>
                              </div>
                              <div className="inline-flex items-center gap-1 shrink-0">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-xs"
                                  title="Изменить название / группу / преподавателя"
                                  onClick={() => startEditStream(st)}
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="h-7 px-2 text-xs text-red-700 border-red-200 hover:bg-red-50 font-semibold"
                                  title="Убрать предмет в архив (с проверкой связей)"
                                  disabled={busy}
                                  onClick={() => openArchiveStream(st)}
                                >
                                  Убрать предмет
                                </Button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      ) : (
        /* SUBJECTS CATALOG MANAGEMENT */
        <div className="space-y-4">
          <Card className="border-etec-200">
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#EA580C]" />
                Добавить новый предмет в справочник колледжа
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleCreateSubject} className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
                <Input
                  value={newSubjName}
                  onChange={(e) => setNewSubjName(e.target.value)}
                  placeholder="Название (РУС) *"
                  className="lg:col-span-2 bg-white text-xs"
                  required
                />
                <Input
                  value={newSubjNameKk}
                  onChange={(e) => setNewSubjNameKk(e.target.value)}
                  placeholder="Атауы (ҚАЗ, необязательно)"
                  className="bg-white text-xs"
                />
                <Input
                  type="text"
                  inputMode="numeric"
                  value={newSubjHours}
                  onChange={(e) => setNewSubjHours(e.target.value)}
                  placeholder="Часы"
                  className="bg-white text-xs"
                />
                <select
                  value={newSubjControl}
                  onChange={(e) =>
                    setNewSubjControl(e.target.value as 'DIFF_CREDIT' | 'EXAM' | 'PRACTICE')
                  }
                  className="h-10 rounded-lg border border-input bg-white px-2.5 text-xs"
                >
                  <option value="DIFF_CREDIT">Зачёт / Диф. зачёт</option>
                  <option value="EXAM">Экзамен</option>
                  <option value="PRACTICE">Практика</option>
                </select>
                <Button type="submit" disabled={busy} className="bg-[#EA580C] hover:bg-[#D95B16] text-white text-xs">
                  <Plus className="h-4 w-4 mr-1" />
                  Создать
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="border-slate-200 overflow-hidden">
            <CardHeader className="bg-slate-50 border-b py-3 flex flex-row flex-wrap items-center justify-between gap-2">
              <CardTitle className="text-sm">
                Все предметы колледжа ({filteredSubjects.length})
              </CardTitle>
              <div className="relative w-72">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <Input
                  value={subjectSearch}
                  onChange={(e) => setSubjectSearch(e.target.value)}
                  placeholder="Поиск предмета по названию..."
                  className="h-8 pl-8 bg-white text-xs"
                />
              </div>
            </CardHeader>
            <CardContent className="p-0 max-h-[520px] overflow-y-auto divide-y">
              {filteredSubjects.slice(0, 150).map((s) => {
                const isEditing = editingSubjectId === s.id;
                return (
                  <div key={s.id} className="p-3 text-xs hover:bg-slate-50/70">
                    {isEditing ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          value={editSubjName}
                          onChange={(e) => setEditSubjName(e.target.value)}
                          className="h-8 flex-1 min-w-[220px] bg-white text-xs font-semibold"
                          placeholder="Название (РУС)"
                        />
                        <Input
                          value={editSubjNameKk}
                          onChange={(e) => setEditSubjNameKk(e.target.value)}
                          className="h-8 flex-1 min-w-[220px] bg-white text-xs"
                          placeholder="Атауы (ҚАЗ)"
                        />
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-8 text-xs"
                          onClick={() => setEditingSubjectId(null)}
                        >
                          Отмена
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          className="h-8 text-xs"
                          disabled={busy}
                          onClick={() => void saveEditSubject(s.id)}
                        >
                          Сохранить
                        </Button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-bold text-[#182840] truncate">{s.displayName}</p>
                          <p className="text-[11px] text-slate-500">
                            {s.hoursTotal}ч • Потоков: <strong>{s._count.streams}</strong>
                          </p>
                        </div>
                        <div className="inline-flex items-center gap-1 shrink-0">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs"
                            onClick={() => {
                              setEditingSubjectId(s.id);
                              setEditSubjName(s.nameRu);
                              setEditSubjNameKk(s.nameKk);
                            }}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2 text-xs text-red-600 border-red-200 hover:bg-red-50"
                            disabled={busy}
                            onClick={() => void deleteSubject(s)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      )}
      {archiveModalStreamIds.length > 0 && (
        <ArchiveStreamModal
          streamIds={archiveModalStreamIds}
          onClose={() => setArchiveModalStreamIds([])}
          onCompleted={(msg) => {
            setNotice(msg);
            void load();
          }}
        />
      )}
    </div>
  );
}
