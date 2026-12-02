'use client';

import { BookOpen, Layers, Plus } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface RupData {
  subjects: Array<{
    id: string;
    code: string;
    nameRu: string;
    credits: number;
    hoursTotal: number;
    hoursTheory: number;
    hoursLab: number;
    hoursSro: number;
    hoursPractice: number;
    hoursCoursework: number;
    hoursAttestation: number;
    controlForm: string;
  }>;
  specialties: Array<{ id: string; code: string; nameRu: string }>;
  groups: Array<{ id: string; name: string }>;
  teachers: Array<{ id: string; fullName: string }>;
  rupItems: Array<{
    id: string;
    semester: number;
    specialty: { code: string; nameRu: string };
    subject: { code: string; nameRu: string; credits: number; hoursTotal: number };
  }>;
  streams: Array<{
    id: string;
    code: string;
    subgroup: number;
    semester: number;
    academicYear: string;
    subject: { code: string; nameRu: string };
    group: { name: string };
    teacher: { fullName: string };
  }>;
}

export default function RupPage() {
  const [data, setData] = React.useState<RupData | null>(null);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  // Subject form
  const [sCode, setSCode] = React.useState('');
  const [sNameRu, setSNameRu] = React.useState('');
  const [sNameKk, setSNameKk] = React.useState('');
  const [sNameEn, setSNameEn] = React.useState('');
  const [sCredits, setSCredits] = React.useState(4);
  const [hTheory, setHTheory] = React.useState(40);
  const [hLab, setHLab] = React.useState(40);
  const [hSro, setHSro] = React.useState(20);
  const [hPractice, setHPractice] = React.useState(0);
  const [controlForm, setControlForm] = React.useState('EXAM');

  // Stream workload form
  const [stCode, setStCode] = React.useState('');
  const [stSubId, setStSubId] = React.useState('');
  const [stGroupId, setStGroupId] = React.useState('');
  const [stSubgroup, setStSubgroup] = React.useState(0);
  const [stTeacherId, setStTeacherId] = React.useState('');
  const [stSemester, setStSemester] = React.useState(1);

  const load = React.useCallback(async () => {
    const res = await fetch('/api/rup', { cache: 'no-store' });
    if (res.ok) {
      const json: RupData = await res.json();
      setData(json);
      if (!stSubId && json.subjects[0]) setStSubId(json.subjects[0].id);
      if (!stGroupId && json.groups[0]) setStGroupId(json.groups[0].id);
      if (!stTeacherId && json.teachers[0]) setStTeacherId(json.teachers[0].id);
    }
  }, [stSubId, stGroupId, stTeacherId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function createSubject(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const res = await fetch('/api/rup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'CREATE_SUBJECT',
        code: sCode,
        nameRu: sNameRu,
        nameKk: sNameKk || sNameRu,
        nameEn: sNameEn || sNameRu,
        credits: sCredits,
        hoursTheory: hTheory,
        hoursLab: hLab,
        hoursSro: hSro,
        hoursPractice: hPractice,
        controlForm,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка создания дисциплины');
      return;
    }
    setNotice(`Дисциплина ${sCode} добавлена в РУП.`);
    setSCode('');
    setSNameRu('');
    await load();
  }

  async function createStream(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const res = await fetch('/api/rup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'CREATE_STREAM',
        code: stCode,
        subjectId: stSubId,
        groupId: stGroupId,
        subgroup: stSubgroup,
        teacherId: stTeacherId,
        semester: stSemester,
        academicYear: '2026-2027',
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка закрепления нагрузки');
      return;
    }
    setNotice(`Учебный поток ${stCode} закреплен за преподавателем.`);
    setStCode('');
    await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <BookOpen className="h-6 w-6 text-etec-600" />
          Рабочие учебные планы (РУП) и нагрузка
        </h1>
        <p className="text-sm text-slate-600">
          Распределение часов (теория, ЛПЗ, СРО/СРОП, производственная практика, итоговая аттестация) и учебные потоки преподавателей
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

      <Tabs defaultValue="streams">
        <TabsList>
          <TabsTrigger value="streams">Нагрузка и учебные потоки</TabsTrigger>
          <TabsTrigger value="subjects">Дисциплины и часы РУП</TabsTrigger>
        </TabsList>

        <TabsContent value="streams" className="space-y-4">
          <Card className="border-etec-200">
            <CardHeader>
              <CardTitle className="text-base">
                Закрепить учебный поток (педагогическая нагрузка)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={createStream} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <Input
                  value={stCode}
                  onChange={(e) => setStCode(e.target.value)}
                  placeholder="Шифр потока (ИС-21А-DB-Л)"
                  required
                />
                <select
                  value={stSubId}
                  onChange={(e) => setStSubId(e.target.value)}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                >
                  {data?.subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      [{s.code}] {s.nameRu}
                    </option>
                  ))}
                </select>
                <select
                  value={stGroupId}
                  onChange={(e) => setStGroupId(e.target.value)}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                >
                  {data?.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      Группа {g.name}
                    </option>
                  ))}
                </select>
                <select
                  value={stSubgroup}
                  onChange={(e) => setStSubgroup(Number(e.target.value))}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                >
                  <option value={0}>Вся группа</option>
                  <option value={1}>Подгруппа 1</option>
                  <option value={2}>Подгруппа 2</option>
                </select>
                <select
                  value={stTeacherId}
                  onChange={(e) => setStTeacherId(e.target.value)}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                >
                  {data?.teachers.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName}
                    </option>
                  ))}
                </select>
                <select
                  value={stSemester}
                  onChange={(e) => setStSemester(Number(e.target.value))}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                >
                  <option value={1}>1 семестр (2026–2027)</option>
                  <option value={2}>2 семестр (2026–2027)</option>
                </select>
                <Button type="submit">
                  <Layers className="h-4 w-4" />
                  Создать поток
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-slate-200">
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-etec-50/70 text-xs text-etec-900">
                    <th className="p-3 text-left">Шифр потока</th>
                    <th className="p-3 text-left">Дисциплина</th>
                    <th className="p-3 text-left">Группа / Подгруппа</th>
                    <th className="p-3 text-left">Преподаватель</th>
                    <th className="p-3 text-center">Период</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data?.streams.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-etec-700">{st.code}</td>
                      <td className="p-3">
                        [{st.subject.code}] {st.subject.nameRu}
                      </td>
                      <td className="p-3">
                        {st.group.name}{' '}
                        <Badge variant="outline">
                          {st.subgroup === 0 ? 'Вся группа' : `Пг.${st.subgroup}`}
                        </Badge>
                      </td>
                      <td className="p-3 font-medium">{st.teacher.fullName}</td>
                      <td className="p-3 text-center text-xs text-slate-500">
                        {st.academicYear} ({st.semester} сем.)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="subjects" className="space-y-4">
          <Card className="border-etec-200">
            <CardHeader>
              <CardTitle className="text-base">Добавить дисциплину / модуль в РУП</CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={createSubject} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <Input value={sCode} onChange={(e) => setSCode(e.target.value)} placeholder="Код (ПМ 07)" required />
                <Input value={sNameRu} onChange={(e) => setSNameRu(e.target.value)} placeholder="Название (РУС)" required />
                <Input value={sNameKk} onChange={(e) => setSNameKk(e.target.value)} placeholder="Атауы (ҚАЗ)" />
                <Input value={sNameEn} onChange={(e) => setSNameEn(e.target.value)} placeholder="Title (ENG)" />
                <Input type="number" value={sCredits} onChange={(e) => setSCredits(Number(e.target.value))} placeholder="Кредиты" />
                <Input type="number" value={hTheory} onChange={(e) => setHTheory(Number(e.target.value))} placeholder="Теория (ч)" />
                <Input type="number" value={hLab} onChange={(e) => setHLab(Number(e.target.value))} placeholder="ЛПЗ (ч)" />
                <Input type="number" value={hSro} onChange={(e) => setHSro(Number(e.target.value))} placeholder="СРО/СРОП (ч)" />
                <Input type="number" value={hPractice} onChange={(e) => setHPractice(Number(e.target.value))} placeholder="Практика (ч)" />
                <select
                  value={controlForm}
                  onChange={(e) => setControlForm(e.target.value)}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                >
                  <option value="EXAM">Экзамен (РД*0.6 + Экз*0.4)</option>
                  <option value="DIFF_CREDIT">Диф. зачет (коэф. 1.0)</option>
                  <option value="PRACTICE">Произв. практика (коэф. 1.0)</option>
                </select>
                <Button type="submit">
                  <Plus className="h-4 w-4" />
                  Добавить дисциплину
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-slate-200">
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-slate-50 text-xs text-slate-600">
                    <th className="p-3 text-left">Код</th>
                    <th className="p-3 text-left">Дисциплина</th>
                    <th className="p-3 text-center">Кр.</th>
                    <th className="p-3 text-center">Всего ч.</th>
                    <th className="p-3 text-center">Теор / ЛПЗ / СРО / Практ</th>
                    <th className="p-3 text-center">Контроль</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {data?.subjects.map((sub) => (
                    <tr key={sub.id} className="hover:bg-slate-50">
                      <td className="p-3 font-bold">{sub.code}</td>
                      <td className="p-3 font-semibold text-slate-900">{sub.nameRu}</td>
                      <td className="p-3 text-center">{sub.credits}</td>
                      <td className="p-3 text-center font-bold">{sub.hoursTotal}</td>
                      <td className="p-3 text-center text-xs text-slate-600">
                        {sub.hoursTheory} / {sub.hoursLab} / {sub.hoursSro} / {sub.hoursPractice}
                      </td>
                      <td className="p-3 text-center">
                        <Badge variant="outline">{sub.controlForm}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
