'use client';

import {
  Building2,
  Download,
  FileSpreadsheet,
  FolderTree,
  Plus,
  Upload,
  Users,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface RegistrarData {
  canEdit: boolean;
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
    status: string;
    gpa: number;
    isDualEducation: boolean;
    scholarshipAssigned: boolean;
    scholarshipAmount: number;
    tuitionDebt: number;
    enrollmentOrderNo: string | null;
    user: { fullName: string; iin: string; email: string; login: string; phone?: string | null };
    group: { id: string; name: string };
    specialty: { id: string; code: string; nameRu: string };
  }>;
  curators: Array<{ id: string; fullName: string }>;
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
  acadLeaveCount: number;
}

export default function RegistrarPage() {
  const [data, setData] = React.useState<RegistrarData | null>(null);
  const [search, setSearch] = React.useState('');
  const [filterGroup, setFilterGroup] = React.useState('');
  const [filterSpec, setFilterSpec] = React.useState('');
  const [filterCourse, setFilterCourse] = React.useState('');
  const [filterFunding, setFilterFunding] = React.useState('');
  const [filterStatus, setFilterStatus] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  // Create student form
  const [iin, setIin] = React.useState('');
  const [fullName, setFullName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [login, setLogin] = React.useState('');
  const [groupId, setGroupId] = React.useState('');
  const [subgroup, setSubgroup] = React.useState(1);
  const [fundingType, setFundingType] = React.useState<'STATE_GRANT' | 'PAID'>('STATE_GRANT');

  // Create group form
  const [gName, setGName] = React.useState('');
  const [gSpecId, setGSpecId] = React.useState('');
  const [gCourse, setGCourse] = React.useState(1);
  const [gCuratorId, setGCuratorId] = React.useState('');

  // NOBD CSV / Excel import
  const [importFile, setImportFile] = React.useState<File | null>(null);
  const [previewRows, setPreviewRows] = React.useState<PreviewRow[]>([]);
  const [importSummary, setImportSummary] = React.useState<ImportSummary | null>(null);
  const [importFormat, setImportFormat] = React.useState('');
  const [importing, setImporting] = React.useState(false);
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

  async function createStudent(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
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
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка создания студента');
      return;
    }
    setNotice(`Студент ${fullName} добавлен (пароль по умолчанию: Etec2026!).`);
    setIin('');
    setFullName('');
    setEmail('');
    setLogin('');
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

  async function uploadImport(commit: boolean) {
    if (!importFile) return;
    setError('');
    setNotice('');
    setImporting(true);
    try {
      const fd = new FormData();
      fd.append('file', importFile);
      fd.append('commit', commit ? 'true' : 'false');

      const res = await fetch('/api/registrar/import', { method: 'POST', body: fd });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Ошибка импорта');
        return;
      }

      if (!commit) {
        setPreviewRows(j.preview || []);
        setImportSummary(j.summary || null);
        setImportFormat(j.format || '');
      } else {
        setPreviewRows([]);
        setImportSummary(null);
        setImportFile(null);
        setCredentialsCsv(j.credentialsCsv || '');
        setNotice(
          `Импорт завершён (${j.format}): создано ${j.createdCount}, обновлено ${j.updatedCount}, новых групп: ${j.createdGroupsCount}, новых специальностей: ${j.createdSpecialtiesCount}.`
        );
        await load();
      }
    } finally {
      setImporting(false);
    }
  }

  function downloadCredentials() {
    if (!credentialsCsv) return;
    const blob = new Blob([credentialsCsv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `etec_credentials_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const canEdit = data?.canEdit ?? false;

  const filteredStudents = (data?.students || []).filter((s) => {
    const q = search.trim().toLowerCase();
    if (
      q &&
      !s.user.fullName.toLowerCase().includes(q) &&
      !s.user.iin.includes(q) &&
      !s.group.name.toLowerCase().includes(q)
    ) {
      return false;
    }
    if (filterGroup && s.group.id !== filterGroup) return false;
    if (filterSpec && s.specialty.id !== filterSpec) return false;
    if (filterCourse && String(s.course) !== filterCourse) return false;
    if (filterFunding && s.fundingSource !== filterFunding) return false;
    if (filterStatus && s.status !== filterStatus) return false;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Users className="h-6 w-6 text-etec-600" />
            Контингент и импорт НОБД
          </h1>
          <p className="text-sm text-slate-600">
            База обучающихся ЕТЭК (отделения → 9 специальностей → группы → подгруппы 1/2) и 1-клик загрузка выгрузки НОБД (.csv UTF-16LE / .xlsx)
          </p>
        </div>
        {!canEdit && (
          <Badge variant="outline" className="text-xs">
            Режим просмотра (только чтение)
          </Badge>
        )}
      </div>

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

      <Tabs defaultValue="students">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="students">
            Контингент ({filteredStudents.length})
          </TabsTrigger>
          <TabsTrigger value="hierarchy">
            Отделения, специальности ({data?.specialties.length || 0}) и группы ({data?.groups.length || 0})
          </TabsTrigger>
          {canEdit && (
            <TabsTrigger value="import">Импорт НОБД (.csv / .xlsx)</TabsTrigger>
          )}
        </TabsList>

        <TabsContent value="students" className="space-y-4">
          {canEdit && (
            <Card className="border-slate-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-base">Регистрация нового студента</CardTitle>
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
              </CardContent>
            </Card>
          )}

          {/* Platonus-style multi-filter bar */}
          <Card className="border-slate-200">
            <CardContent className="p-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по ФИО, ИИН, группе..."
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
                    {s.code} {s.nameRu.slice(0, 32)}
                  </option>
                ))}
              </select>
              <select
                value={filterGroup}
                onChange={(e) => setFilterGroup(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-2.5 text-xs font-medium"
              >
                <option value="">Все группы</option>
                {data?.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
              <select
                value={filterFunding}
                onChange={(e) => setFilterFunding(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-2.5 text-xs font-medium"
              >
                <option value="">Финансирование: все</option>
                <option value="MB">МБ (Местный бюджет)</option>
                <option value="RB">РБ (Респ. бюджет)</option>
                <option value="PAID">Платное (самофин.)</option>
              </select>
              <div className="flex gap-2">
                <select
                  value={filterCourse}
                  onChange={(e) => setFilterCourse(e.target.value)}
                  className="h-10 w-1/2 rounded-lg border border-input bg-white px-2 text-xs font-medium"
                >
                  <option value="">Курс</option>
                  <option value="1">1 к.</option>
                  <option value="2">2 к.</option>
                  <option value="3">3 к.</option>
                  <option value="4">4 к.</option>
                </select>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="h-10 w-1/2 rounded-lg border border-input bg-white px-2 text-xs font-medium"
                >
                  <option value="">Статус</option>
                  <option value="ACTIVE">Обучается</option>
                  <option value="ACADEMIC_LEAVE">Академ</option>
                  <option value="EXPELLED">Отчислен</option>
                </select>
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-slate-200">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="p-3 text-left">ФИО / ИИН</th>
                    <th className="p-3 text-left">Группа / Специальность</th>
                    <th className="p-3 text-center">Подгруппа</th>
                    <th className="p-3 text-center">Финансирование</th>
                    <th className="p-3 text-center">Стипендия / Долг</th>
                    <th className="p-3 text-center">GPA / Статус</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="p-3">
                        <p className="font-bold text-slate-900">{s.user.fullName}</p>
                        <p className="text-xs text-slate-500">
                          ИИН: {s.user.iin} • {s.user.login}
                        </p>
                      </td>
                      <td className="p-3">
                        <p className="font-semibold text-slate-900">
                          {s.group.name} ({s.course} курс, {s.studyLanguage.toUpperCase()})
                        </p>
                        <p className="text-xs text-slate-500">
                          {s.specialty.code} {s.specialty.nameRu}
                        </p>
                      </td>
                      <td className="p-3 text-center">
                        {canEdit ? (
                          <div className="inline-flex rounded-lg border border-slate-200 overflow-hidden">
                            {[1, 2].map((num) => (
                              <button
                                key={num}
                                type="button"
                                onClick={() => setStudentSubgroup(s.id, num as 1 | 2)}
                                className={`px-2.5 py-1 text-xs font-bold ${
                                  s.subgroup === num
                                    ? 'bg-etec-600 text-white'
                                    : 'bg-white text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                {num}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <Badge variant="outline">{s.subgroup}</Badge>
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
                      </td>
                      <td className="p-3 text-center text-xs">
                        {s.fundingType === 'STATE_GRANT' ? (
                          s.scholarshipAssigned ? (
                            <span className="font-semibold text-emerald-700">
                              Стипендия: {s.scholarshipAmount.toLocaleString('ru-RU')} ₸
                            </span>
                          ) : (
                            <span className="text-slate-400">Без стипендии</span>
                          )
                        ) : s.tuitionDebt > 0 ? (
                          <Badge variant="destructive">
                            Долг: {s.tuitionDebt.toLocaleString('ru-RU')} ₸
                          </Badge>
                        ) : (
                          <span className="text-emerald-700 font-semibold">Оплачено</span>
                        )}
                      </td>
                      <td className="p-3 text-center">
                        <p className="font-extrabold text-etec-700">{s.gpa.toFixed(2)}</p>
                        <Badge variant="outline" className="text-[10px]">
                          {s.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
                    <tr key={g.id}>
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
                  1-клик импорт контингента из НОБД (.csv UTF-16LE / UTF-8) или Excel (.xlsx)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-slate-600">
                  Поддерживается прямая загрузка сырой выгрузки «Контингент.csv» из НОБД (291 колонка, UTF-16LE TAB) — система автоматически создаст отсутствующие специальности и группы, выполнит upsert по ИИН (без дублей) и сформирует ведомость логинов/паролей для кураторов.
                </p>

                <div className="flex flex-wrap items-center gap-3">
                  <Input
                    type="file"
                    accept=".csv,.tsv,.xlsx"
                    onChange={(e) => {
                      setImportFile(e.target.files?.[0] || null);
                      setPreviewRows([]);
                      setImportSummary(null);
                    }}
                    className="max-w-md"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!importFile || importing}
                    onClick={() => uploadImport(false)}
                  >
                    <Upload className="h-4 w-4 mr-1" />
                    {importing ? 'Анализ...' : 'Проверить файл (превью)'}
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
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-[11px] text-slate-500">Формат / Всего строк</p>
                        <p className="text-lg font-extrabold text-slate-900">
                          {importSummary.total}{' '}
                          <span className="text-xs font-semibold text-etec-600">
                            ({importFormat})
                          </span>
                        </p>
                      </div>
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                        <p className="text-[11px] text-emerald-700">Корректных к загрузке</p>
                        <p className="text-lg font-extrabold text-emerald-800">
                          {importSummary.valid}
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                        <p className="text-[11px] text-slate-500">Групп / Специальностей</p>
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
                        <p className="text-[11px] text-amber-800">Ошибок / Академ</p>
                        <p className="text-lg font-extrabold text-amber-900">
                          {importSummary.errors} / {importSummary.acadLeaveCount}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between">
                      <p className="text-xs text-slate-500">
                        Показаны первые {previewRows.length} строк из {importSummary.total}
                      </p>
                      <Button
                        type="button"
                        disabled={importing || importSummary.valid === 0}
                        onClick={() => uploadImport(true)}
                      >
                        {importing
                          ? 'Выполняется импорт...'
                          : `Подтвердить и загрузить (${importSummary.valid} студ.)`}
                      </Button>
                    </div>

                    <div className="overflow-x-auto max-h-80 border rounded-xl">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 border-b">
                          <tr>
                            <th className="p-2 text-left">Стр.</th>
                            <th className="p-2 text-left">ИИН</th>
                            <th className="p-2 text-left">ФИО</th>
                            <th className="p-2 text-left">Группа</th>
                            <th className="p-2 text-left">Спец.</th>
                            <th className="p-2 text-center">Курс</th>
                            <th className="p-2 text-center">Фин.</th>
                            <th className="p-2 text-left">Статус проверки</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {previewRows.map((r) => (
                            <tr
                              key={r.rowNumber}
                              className={r.errors.length ? 'bg-red-50/60' : ''}
                            >
                              <td className="p-2">{r.rowNumber}</td>
                              <td className="p-2 font-mono">{r.iin}</td>
                              <td className="p-2 font-semibold">{r.fullName}</td>
                              <td className="p-2">{r.groupName}</td>
                              <td className="p-2">{r.specialtyCode}</td>
                              <td className="p-2 text-center">{r.course}</td>
                              <td className="p-2 text-center">{r.fundingSource}</td>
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
      </Tabs>
    </div>
  );
}
