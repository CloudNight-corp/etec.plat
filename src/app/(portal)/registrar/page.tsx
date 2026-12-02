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
    status: string;
    gpa: number;
    user: { fullName: string; iin: string; email: string; login: string };
    group: { id: string; name: string };
    specialty: { code: string; nameRu: string };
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
  fundingType: string;
  errors: string[];
}

export default function RegistrarPage() {
  const [data, setData] = React.useState<RegistrarData | null>(null);
  const [search, setSearch] = React.useState('');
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

  // Excel import
  const [excelFile, setExcelFile] = React.useState<File | null>(null);
  const [previewRows, setPreviewRows] = React.useState<PreviewRow[]>([]);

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

  async function uploadExcel(commit: boolean) {
    if (!excelFile) return;
    setError('');
    setNotice('');
    const fd = new FormData();
    fd.append('file', excelFile);
    fd.append('commit', commit ? 'true' : 'false');

    const res = await fetch('/api/registrar/import', { method: 'POST', body: fd });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка импорта');
      return;
    }

    if (!commit) {
      setPreviewRows(j.preview || []);
    } else {
      setPreviewRows([]);
      setExcelFile(null);
      setNotice(`Импортировано студентов: ${j.importedCount}. Пропущено: ${j.skipped?.length || 0}.`);
      await load();
    }
  }

  const filteredStudents = (data?.students || []).filter(
    (s) =>
      s.user.fullName.toLowerCase().includes(search.toLowerCase()) ||
      s.user.iin.includes(search) ||
      s.group.name.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <Users className="h-6 w-6 text-etec-600" />
          Офис-регистратор и контингент
        </h1>
        <p className="text-sm text-slate-600">
          Иерархия ТиПО РК (Отделение → Специальность → Группа → Подгруппы 1/2) и импорт контингента из Excel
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

      <Tabs defaultValue="students">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="students">Контингент студентов</TabsTrigger>
          <TabsTrigger value="hierarchy">Отделения, специальности и группы</TabsTrigger>
          <TabsTrigger value="excel">Импорт из Excel (.xlsx)</TabsTrigger>
        </TabsList>

        <TabsContent value="students" className="space-y-4">
          <Card className="border-etec-200">
            <CardHeader>
              <CardTitle className="text-base">Регистрация нового студента</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={createStudent} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
                  <option value="STATE_GRANT">Госзаказ (Грант)</option>
                  <option value="PAID">Платная основа</option>
                </select>
                <Button type="submit">
                  <Plus className="h-4 w-4" />
                  Зачислить
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-slate-200">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 bg-slate-50 py-3 border-b">
              <CardTitle className="text-base">
                Список обучающихся ({filteredStudents.length})
              </CardTitle>
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск по ФИО, ИИН или группе..."
                className="max-w-xs h-9"
              />
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-etec-50/70 text-xs text-etec-900">
                    <th className="p-3 text-left">ФИО / ИИН</th>
                    <th className="p-3 text-left">Группа</th>
                    <th className="p-3 text-center">Подгруппа (ЛПЗ/Язык)</th>
                    <th className="p-3 text-center">Финансирование</th>
                    <th className="p-3 text-center">Статус</th>
                    <th className="p-3 text-center">GPA</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredStudents.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="p-3">
                        <p className="font-bold text-slate-900">{s.user.fullName}</p>
                        <p className="text-xs text-slate-500">
                          ИИН {s.user.iin} • {s.user.login}
                        </p>
                      </td>
                      <td className="p-3 font-semibold">{s.group.name}</td>
                      <td className="p-3 text-center">
                        <div className="inline-flex rounded-lg border border-slate-200 p-0.5">
                          {[1, 2].map((sub) => (
                            <button
                              key={sub}
                              type="button"
                              onClick={() => void setStudentSubgroup(s.id, sub as 1 | 2)}
                              className={`px-2.5 py-1 text-xs font-bold rounded ${
                                s.subgroup === sub
                                  ? 'bg-etec-600 text-white'
                                  : 'text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              Пг.{sub}
                            </button>
                          ))}
                        </div>
                      </td>
                      <td className="p-3 text-center">
                        <Badge variant="outline">
                          {s.fundingType === 'STATE_GRANT' ? 'Госзаказ' : 'Платная'}
                        </Badge>
                      </td>
                      <td className="p-3 text-center">
                        <Badge
                          variant={
                            s.status === 'ACTIVE'
                              ? 'success'
                              : s.status === 'EXPELLED'
                              ? 'destructive'
                              : 'warning'
                          }
                        >
                          {s.status}
                        </Badge>
                      </td>
                      <td className="p-3 text-center font-bold">{s.gpa.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="hierarchy" className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="border-etec-200">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Building2 className="h-5 w-5 text-etec-600" />
                  Отделения и специальности ТиПО РК
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {data?.specialties.map((sp) => (
                  <div key={sp.id} className="rounded-xl border border-slate-200 p-3">
                    <div className="flex items-center justify-between">
                      <Badge variant="secondary">{sp.code}</Badge>
                      <span className="text-xs text-slate-500">{sp.department.nameRu}</span>
                    </div>
                    <p className="font-bold text-slate-900 mt-1">{sp.nameRu}</p>
                    <p className="text-xs text-slate-600">{sp.qualificationRu}</p>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="border-etec-200">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <FolderTree className="h-5 w-5 text-etec-600" />
                  Академические группы
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <form onSubmit={createGroup} className="grid grid-cols-2 gap-2">
                  <Input
                    value={gName}
                    onChange={(e) => setGName(e.target.value)}
                    placeholder="Название (ИС-23-А)"
                    required
                  />
                  <select
                    value={gSpecId}
                    onChange={(e) => setGSpecId(e.target.value)}
                    className="h-10 rounded-lg border border-input bg-white px-2 text-sm"
                  >
                    {data?.specialties.map((sp) => (
                      <option key={sp.id} value={sp.id}>
                        {sp.code} — {sp.nameRu}
                      </option>
                    ))}
                  </select>
                  <select
                    value={gCourse}
                    onChange={(e) => setGCourse(Number(e.target.value))}
                    className="h-10 rounded-lg border border-input bg-white px-2 text-sm"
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
                    className="h-10 rounded-lg border border-input bg-white px-2 text-sm"
                  >
                    <option value="">Куратор (опц.)</option>
                    {data?.curators.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.fullName}
                      </option>
                    ))}
                  </select>
                  <Button type="submit" className="col-span-2">
                    Создать группу
                  </Button>
                </form>

                <div className="space-y-2">
                  {data?.groups.map((g) => (
                    <div
                      key={g.id}
                      className="flex items-center justify-between rounded-xl border border-slate-200 px-3 py-2.5 text-sm"
                    >
                      <div>
                        <p className="font-bold text-slate-900">
                          {g.name} ({g.course} курс)
                        </p>
                        <p className="text-xs text-slate-500">
                          {g.specialty.code} • Куратор: {g.curator?.fullName || '—'}
                        </p>
                      </div>
                      <Badge variant="outline">{g._count.students} студ.</Badge>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="excel" className="space-y-4">
          <Card className="border-etec-200">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileSpreadsheet className="h-5 w-5 text-etec-600" />
                Массовый импорт контингента из Excel (.xlsx)
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center gap-3">
                <Button variant="outline" asChild>
                  <a href="/api/registrar/import">
                    <Download className="h-4 w-4 text-etec-600" />
                    Скачать шаблон .xlsx
                  </a>
                </Button>

                <Input
                  type="file"
                  accept=".xlsx"
                  className="max-w-sm"
                  onChange={(e) => {
                    setExcelFile(e.target.files?.[0] || null);
                    setPreviewRows([]);
                  }}
                />

                <Button
                  type="button"
                  disabled={!excelFile}
                  variant="secondary"
                  onClick={() => void uploadExcel(false)}
                >
                  Предпросмотр
                </Button>

                <Button
                  type="button"
                  disabled={!excelFile}
                  onClick={() => void uploadExcel(true)}
                >
                  <Upload className="h-4 w-4" />
                  Импортировать в БД
                </Button>
              </div>

              {previewRows.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b text-left">
                        <th className="p-2">Строка</th>
                        <th className="p-2">ИИН</th>
                        <th className="p-2">ФИО</th>
                        <th className="p-2">Группа</th>
                        <th className="p-2">Специальность</th>
                        <th className="p-2">Проверка</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {previewRows.map((r) => (
                        <tr key={r.rowNumber}>
                          <td className="p-2">{r.rowNumber}</td>
                          <td className="p-2 font-mono">{r.iin}</td>
                          <td className="p-2 font-semibold">{r.fullName}</td>
                          <td className="p-2">{r.groupName}</td>
                          <td className="p-2">{r.specialtyCode}</td>
                          <td className="p-2">
                            {r.errors.length === 0 ? (
                              <Badge variant="success">ОК</Badge>
                            ) : (
                              <Badge variant="destructive">{r.errors.join(', ')}</Badge>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
