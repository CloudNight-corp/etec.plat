'use client';

import {
  BookOpen,
  BookOpenCheck,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  GraduationCap,
  Layers,
  Plus,
  Search,
  Upload,
  Users,
} from 'lucide-react';
import * as React from 'react';
import { RupOutcomesBrowser } from '@/components/rup-outcomes-browser';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import type { TeacherTarificationMeta } from '@/lib/tarification-meta';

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

interface TarificationTeacherRow {
  id: string;
  fullName: string;
  login: string;
  email: string;
  streamsCount: number;
  curatedGroups: Array<{ id: string; name: string; course: number; studentsCount: number }>;
  tarification: TeacherTarificationMeta | null;
}

interface TarificationResponse {
  canManage: boolean;
  canViewAll: boolean;
  myTeacherId: string;
  summary: {
    academicYear: string;
    totalTeachers: number;
    tarifiedTeachers: number;
    staffCount: number;
    partTimeCount: number;
    totalAnnualHours: number;
    totalStavki: number;
    avgHours: number;
  };
  teachers: TarificationTeacherRow[];
}

interface TarificationPreview {
  academicYear: string;
  sheetName: string;
  summary: {
    totalTeachers: number;
    staffCount: number;
    partTimeCount: number;
    totalAnnualHours: number;
    totalStavki: number;
    totalItems: number;
    uniqueSubjects: number;
    uniqueGroups: number;
  };
  teachers: Array<{ fullName: string; meta: TeacherTarificationMeta }>;
}

export default function RupPage() {
  const [data, setData] = React.useState<RupData | null>(null);
  const [tarifData, setTarifData] = React.useState<TarificationResponse | null>(null);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  // Tarification filters & expand state
  const [tarifSearch, setTarifSearch] = React.useState('');
  const [employmentFilter, setEmploymentFilter] = React.useState<'ALL' | 'STAFF' | 'PART_TIME' | 'CURATORS' | 'OVERLOAD' | 'UNDERLOAD'>('ALL');
  const [profileFilter, setProfileFilter] = React.useState('');
  const [expandedIds, setExpandedIds] = React.useState<Record<string, boolean>>({});

  // Tarification Excel upload state
  const [uploadFile, setUploadFile] = React.useState<File | null>(null);
  const [preview, setPreview] = React.useState<TarificationPreview | null>(null);
  const [parsing, setParsing] = React.useState(false);
  const [committing, setCommitting] = React.useState(false);
  const [importProgress, setImportProgress] = React.useState('');

  // Streams / Subjects search
  const [streamSearch, setStreamSearch] = React.useState('');
  const [subjectSearch, setSubjectSearch] = React.useState('');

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
    const [rupRes, tarifRes] = await Promise.all([
      fetch('/api/rup', { cache: 'no-store' }),
      fetch('/api/rup/tarification', { cache: 'no-store' }),
    ]);
    if (rupRes.ok) {
      const json: RupData = await rupRes.json();
      setData(json);
      if (!stSubId && json.subjects[0]) setStSubId(json.subjects[0].id);
      if (!stGroupId && json.groups[0]) setStGroupId(json.groups[0].id);
      if (!stTeacherId && json.teachers[0]) setStTeacherId(json.teachers[0].id);
    }
    if (tarifRes.ok) {
      const tJson: TarificationResponse = await tarifRes.json();
      setTarifData(tJson);
      if (!tJson.canViewAll && tJson.teachers[0]) {
        setExpandedIds({ [tJson.teachers[0].id]: true });
      }
    }
  }, [stSubId, stGroupId, stTeacherId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const canManage = Boolean(tarifData?.canManage);

  function toggleExpand(id: string) {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  async function handlePreviewTarification(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFile) return;
    setParsing(true);
    setError('');
    setNotice('');
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      fd.append('action', 'PREVIEW');
      const res = await fetch('/api/rup/tarification', {
        method: 'POST',
        body: fd,
      });
      const j = await res.json();
      if (!res.ok) {
        setError(j.error || 'Не удалось разобрать файл тарификации');
        return;
      }
      setPreview(j);
      setNotice(
        `Проанализирован лист «${j.sheetName}» (${j.academicYear}): ${j.summary.totalTeachers} преподавателей, ${j.summary.totalAnnualHours.toLocaleString('ru-RU')} часов.`
      );
    } finally {
      setParsing(false);
    }
  }

  async function handleCommitTarification() {
    if (!preview || preview.teachers.length === 0) return;
    setCommitting(true);
    setError('');
    setNotice('');
    try {
      const chunkSize = 5;
      let createdUsers = 0;
      let updatedUsers = 0;
      let createdSubjects = 0;
      let createdStreams = 0;

      for (let i = 0; i < preview.teachers.length; i += chunkSize) {
        const chunk = preview.teachers.slice(i, i + chunkSize);
        setImportProgress(
          `Загрузка педагогов: ${Math.min(i + chunk.length, preview.teachers.length)} / ${preview.teachers.length}...`
        );
        const res = await fetch('/api/rup/tarification', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'COMMIT_BATCH',
            academicYear: preview.academicYear,
            teachers: chunk,
            createStreams: true,
          }),
        });
        const j = await res.json();
        if (!res.ok) {
          setError(j.error || 'Ошибка импорта пакета тарификации');
          return;
        }
        createdUsers += j.createdUsers || 0;
        updatedUsers += j.updatedUsers || 0;
        createdSubjects += j.createdSubjects || 0;
        createdStreams += j.createdStreams || 0;
      }

      setPreview(null);
      setUploadFile(null);
      setImportProgress('');
      setNotice(
        `Тарификация загружена: создано педагогов ${createdUsers}, обновлено ${updatedUsers}, дисциплин ${createdSubjects}, учебных потоков ${createdStreams}.`
      );
      await load();
    } finally {
      setCommitting(false);
      setImportProgress('');
    }
  }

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

  const profileOptions = React.useMemo(() => {
    const set = new Set<string>();
    for (const t of tarifData?.teachers || []) {
      const p = t.tarification?.subjectProfile?.trim();
      if (p) set.add(p);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'ru'));
  }, [tarifData]);

  const filteredTeachers = React.useMemo(() => {
    const list = tarifData?.teachers || [];
    const q = tarifSearch.trim().toLowerCase();
    return list.filter((t) => {
      const emp = t.tarification?.employmentType || '';
      const isPartTime = /совмест|почасов|внештат/i.test(emp);
      const stavka = t.tarification?.stavka ?? 0;
      if (employmentFilter === 'STAFF' && isPartTime) return false;
      if (employmentFilter === 'PART_TIME' && !isPartTime) return false;
      if (employmentFilter === 'CURATORS' && t.curatedGroups.length === 0) return false;
      if (employmentFilter === 'OVERLOAD' && stavka <= 1.5) return false;
      if (employmentFilter === 'UNDERLOAD' && (stavka <= 0 || stavka >= 0.5)) return false;
      if (profileFilter && t.tarification?.subjectProfile !== profileFilter) return false;

      if (!q) return true;
      if (t.fullName.toLowerCase().includes(q)) return true;
      if (t.tarification?.subjectProfile.toLowerCase().includes(q)) return true;
      if (t.tarification?.category.toLowerCase().includes(q)) return true;
      if (t.curatedGroups.some((g) => g.name.toLowerCase().includes(q))) return true;
      if (
        t.tarification?.items.some(
          (i) =>
            i.subjectName.toLowerCase().includes(q) ||
            i.groupName.toLowerCase().includes(q)
        )
      ) {
        return true;
      }
      return false;
    });
  }, [tarifData, tarifSearch, employmentFilter, profileFilter]);

  const filteredStreams = React.useMemo(() => {
    const list = data?.streams || [];
    const q = streamSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (st) =>
        st.code.toLowerCase().includes(q) ||
        st.subject.nameRu.toLowerCase().includes(q) ||
        st.group.name.toLowerCase().includes(q) ||
        st.teacher.fullName.toLowerCase().includes(q)
    );
  }, [data, streamSearch]);

  const filteredSubjects = React.useMemo(() => {
    const list = data?.subjects || [];
    const q = subjectSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (sub) =>
        sub.code.toLowerCase().includes(q) ||
        sub.nameRu.toLowerCase().includes(q)
    );
  }, [data, subjectSearch]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-[#EA580C]" />
            {tarifData && !tarifData.canViewAll
              ? 'Моя тарификация и педагогическая нагрузка'
              : 'Тарификация педагогов и РУП'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Годовое распределение часов (норма 1.0 ставки = 720 ч), подсветка перегрузки (&gt; 1.5 ставки) и недогрузки (&lt; 0.5 ставки)
          </p>
        </div>

        {tarifData?.canViewAll && (
          <Button size="sm" variant="outline" asChild>
            <a href="/api/rup/tarification?format=xlsx">
              <Download className="h-4 w-4 text-emerald-600" />
              Выгрузить в Excel (.xlsx)
            </a>
          </Button>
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

      {/* KPI Strip */}
      {tarifData && (
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
          <Card className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>{tarifData.canViewAll ? 'Педагогов в базе' : 'Учебный год'}</span>
                <Users className="h-4 w-4 text-slate-400" />
              </div>
              <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
                {tarifData.canViewAll
                  ? tarifData.summary.tarifiedTeachers || tarifData.summary.totalTeachers
                  : tarifData.summary.academicYear}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {tarifData.canViewAll
                  ? `Штатных: ${tarifData.summary.staffCount} · Совм.: ${tarifData.summary.partTimeCount}`
                  : tarifData.teachers[0]?.tarification?.employmentType || 'Педагог'}
              </p>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Годовая нагрузка</span>
                <FileSpreadsheet className="h-4 w-4 text-[#D95B16]" />
              </div>
              <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
                {tarifData.summary.totalAnnualHours.toLocaleString('ru-RU')}{' '}
                <span className="text-sm font-semibold text-slate-400">ч</span>
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {tarifData.canViewAll
                  ? `Средняя: ${tarifData.summary.avgHours} ч / педагог`
                  : `1 сем: ${tarifData.teachers[0]?.tarification?.sem1Hours || 0} ч · 2 сем: ${tarifData.teachers[0]?.tarification?.sem2Hours || 0} ч`}
              </p>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Объём в ставках</span>
                <Briefcase className="h-4 w-4 text-slate-400" />
              </div>
              <p className="text-2xl font-extrabold text-[#D95B16] mt-1 tabular-nums">
                {tarifData.summary.totalStavki.toFixed(2)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Норма ТиПО: 720 ч = 1.00 ставки
              </p>
            </CardContent>
          </Card>

          <Card className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>Учебных потоков</span>
                <GraduationCap className="h-4 w-4 text-slate-400" />
              </div>
              <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
                {tarifData.canViewAll
                  ? data?.streams.length || 0
                  : tarifData.teachers[0]?.streamsCount || 0}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Дисциплин в РУП: {data?.subjects.length || 0}
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      <Tabs defaultValue="tarification">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="tarification">
            Тарификация педагогов ({filteredTeachers.length})
          </TabsTrigger>
          <TabsTrigger value="outcomes" className="inline-flex items-center gap-1.5">
            <BookOpenCheck className="h-3.5 w-3.5 text-[#EA580C]" />
            Модули (КМ/ООМ) и РО
          </TabsTrigger>
          <TabsTrigger value="streams">
            Учебные потоки ({data?.streams.length || 0})
          </TabsTrigger>
          <TabsTrigger value="subjects">
            Дисциплины РУП ({data?.subjects.length || 0})
          </TabsTrigger>
          {canManage && (
            <TabsTrigger value="import-tarif" className="inline-flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              Импорт тарификации (.xlsx)
            </TabsTrigger>
          )}
        </TabsList>

        {/* TAB 1: TARIFICATION ROSTER */}
        <TabsContent value="tarification" className="space-y-4">
          {tarifData?.canViewAll && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[240px] max-w-md">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={tarifSearch}
                  onChange={(e) => setTarifSearch(e.target.value)}
                  placeholder="Поиск: ФИО педагога, дисциплина, группа, категория..."
                  className="pl-9 bg-white"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {profileOptions.length > 0 && (
                  <select
                    value={profileFilter}
                    onChange={(e) => setProfileFilter(e.target.value)}
                    className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#182840]"
                  >
                    <option value="">Все профили / отделения</option>
                    {profileOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                )}

                <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-1 text-xs">
                  {(
                    [
                      ['ALL', 'Все'],
                      ['STAFF', 'Штатные'],
                      ['PART_TIME', 'Совместители'],
                      ['OVERLOAD', 'Перегрузка >1.5'],
                      ['UNDERLOAD', 'Недогрузка <0.5'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setEmploymentFilter(key)}
                      className={`rounded-md px-2.5 py-1 font-semibold transition ${
                        employmentFilter === key
                          ? 'bg-[#182840] text-white'
                          : 'text-slate-600 hover:text-[#182840]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <Card className="overflow-hidden border-slate-200">
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b bg-[#F7F9FC] text-[11px] uppercase tracking-wide text-slate-500">
                    <th className="p-3 text-left w-8" />
                    <th className="p-3 text-left">Преподаватель / Профиль</th>
                    <th className="p-3 text-left">Статус и категория</th>
                    <th className="p-3 text-right">1 сем.</th>
                    <th className="p-3 text-right">2 сем.</th>
                    <th className="p-3 text-center">Теор / Практ / СРСП / Экз</th>
                    <th className="p-3 text-right">Всего ч.</th>
                    <th className="p-3 text-right">Ставка</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTeachers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-8 text-center text-xs text-slate-400">
                        Педагоги по заданному фильтру не найдены.
                      </td>
                    </tr>
                  ) : (
                    filteredTeachers.map((t) => {
                      const m = t.tarification;
                      const isExpanded = Boolean(expandedIds[t.id]);
                      const isPartTime = /совмест|почасов|внештат/i.test(m?.employmentType || '');

                      return (
                        <React.Fragment key={t.id}>
                          <tr
                            onClick={() => toggleExpand(t.id)}
                            className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                          >
                            <td className="p-3 text-slate-400">
                              {isExpanded ? (
                                <ChevronDown className="h-4 w-4 text-[#D95B16]" />
                              ) : (
                                <ChevronRight className="h-4 w-4" />
                              )}
                            </td>
                            <td className="p-3">
                              <div className="font-bold text-[#182840] flex flex-wrap items-center gap-1.5">
                                <span>{t.fullName}</span>
                                {t.id === tarifData?.myTeacherId && (
                                  <Badge variant="default" className="text-[10px]">
                                    Вы
                                  </Badge>
                                )}
                              </div>
                              <p className="text-[11px] text-slate-500 mt-0.5">
                                {m?.subjectProfile || m?.position || 'Преподаватель'}
                                {m?.experiencePedYears ? ` · пед. стаж ${m.experiencePedYears} г.` : ''}
                              </p>
                              {t.curatedGroups.length > 0 && (
                                <div className="flex flex-wrap gap-1 mt-1">
                                  {t.curatedGroups.map((g) => (
                                    <span
                                      key={g.id}
                                      className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800"
                                    >
                                      Куратор {g.name} ({g.studentsCount})
                                    </span>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="p-3">
                              <div className="flex flex-col items-start gap-1">
                                <Badge
                                  variant={isPartTime ? 'outline' : 'secondary'}
                                  className="text-[10px]"
                                >
                                  {m?.employmentType || 'штатный'}
                                </Badge>
                                <span className="text-[11px] text-slate-500">
                                  {m?.category || '—'}
                                </span>
                              </div>
                            </td>
                            <td className="p-3 text-right font-semibold tabular-nums text-slate-700">
                              {m ? m.sem1Hours : '—'}
                            </td>
                            <td className="p-3 text-right font-semibold tabular-nums text-slate-700">
                              {m ? m.sem2Hours : '—'}
                            </td>
                            <td className="p-3 text-center text-[11px] text-slate-600 tabular-nums">
                              {m
                                ? `${m.theoryHours} / ${m.practiceHours} / ${m.srspHours} / ${m.examHours}`
                                : '—'}
                            </td>
                            <td className="p-3 text-right font-extrabold text-[#182840] tabular-nums">
                              {m ? m.totalHours.toLocaleString('ru-RU') : '—'}
                            </td>
                            <td className="p-3 text-right font-extrabold tabular-nums">
                              {m ? (
                                <div className="inline-flex flex-col items-end gap-0.5">
                                  <span
                                    className={
                                      m.stavka > 1.5
                                        ? 'text-red-600'
                                        : m.stavka > 0 && m.stavka < 0.5
                                        ? 'text-blue-600'
                                        : 'text-[#EA580C]'
                                    }
                                  >
                                    {m.stavka.toFixed(2)}
                                  </span>
                                  {m.stavka > 1.5 && (
                                    <span className="rounded bg-red-50 border border-red-200 px-1 py-0.5 text-[9px] font-bold text-red-700">
                                      Перегрузка
                                    </span>
                                  )}
                                  {m.stavka > 0 && m.stavka < 0.5 && (
                                    <span className="rounded bg-blue-50 border border-blue-200 px-1 py-0.5 text-[9px] font-bold text-blue-700">
                                      Недогрузка
                                    </span>
                                  )}
                                </div>
                              ) : (
                                '—'
                              )}
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-[#F7F9FC]/90">
                              <td colSpan={8} className="p-4">
                                <div className="space-y-3">
                                  {m && (m.education || m.diplomaSpecialty) && (
                                    <div className="grid gap-2 sm:grid-cols-3 rounded-lg border border-slate-200 bg-white p-3 text-xs">
                                      <div>
                                        <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                                          Образование
                                        </span>
                                        <span className="text-[#182840] font-medium">
                                          {m.education || '—'}
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                                          Специальность по диплому
                                        </span>
                                        <span className="text-[#182840] font-medium">
                                          {m.diplomaSpecialty || '—'}
                                        </span>
                                      </div>
                                      <div>
                                        <span className="text-slate-400 block text-[10px] uppercase font-semibold">
                                          Должность и стаж
                                        </span>
                                        <span className="text-[#182840] font-medium">
                                          {m.position} · Общий: {m.experienceTotalYears} г., пед.:{' '}
                                          {m.experiencePedYears} г.
                                        </span>
                                      </div>
                                    </div>
                                  )}

                                  {m && m.items.length > 0 ? (
                                    <div className="rounded-lg border border-slate-200 bg-white overflow-x-auto">
                                      <table className="w-full text-xs">
                                        <thead>
                                          <tr className="border-b bg-slate-50 text-[10px] uppercase text-slate-500">
                                            <th className="p-2 text-left">Дисциплина / Модуль</th>
                                            <th className="p-2 text-left">Группа</th>
                                            <th className="p-2 text-right">1 сем.</th>
                                            <th className="p-2 text-right">2 сем.</th>
                                            <th className="p-2 text-right">Теория</th>
                                            <th className="p-2 text-right">Практика</th>
                                            <th className="p-2 text-right">СРСП</th>
                                            <th className="p-2 text-right">Экз.</th>
                                            <th className="p-2 text-right">Всего ч.</th>
                                          </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-100">
                                          {m.items.map((item, idx) => (
                                            <tr key={`${item.subjectName}-${item.groupName}-${idx}`}>
                                              <td className="p-2 font-medium text-[#182840]">
                                                {item.subjectName}
                                                {item.isElective && (
                                                  <Badge
                                                    variant="outline"
                                                    className="ml-1.5 text-[9px]"
                                                  >
                                                    Факультатив
                                                  </Badge>
                                                )}
                                              </td>
                                              <td className="p-2 font-semibold text-slate-700 whitespace-nowrap">
                                                {item.groupNameRaw || item.groupName}
                                              </td>
                                              <td className="p-2 text-right tabular-nums">
                                                {item.sem1Total || '—'}
                                              </td>
                                              <td className="p-2 text-right tabular-nums">
                                                {item.sem2Total || '—'}
                                              </td>
                                              <td className="p-2 text-right tabular-nums text-slate-500">
                                                {item.sem1Theory + item.sem2Theory || '—'}
                                              </td>
                                              <td className="p-2 text-right tabular-nums text-slate-500">
                                                {item.sem1Practice + item.sem2Practice || '—'}
                                              </td>
                                              <td className="p-2 text-right tabular-nums text-slate-500">
                                                {item.sem1Srsp + item.sem2Srsp || '—'}
                                              </td>
                                              <td className="p-2 text-right tabular-nums text-slate-500">
                                                {item.sem1Exam + item.sem2Exam || '—'}
                                              </td>
                                              <td className="p-2 text-right font-bold text-[#182840] tabular-nums">
                                                {item.totalHours}
                                              </td>
                                            </tr>
                                          ))}
                                        </tbody>
                                      </table>
                                    </div>
                                  ) : (
                                    <p className="text-xs text-slate-500">
                                      Детальная разбивка часов по тарификации ещё не загружена (активных потоков: {t.streamsCount}).
                                    </p>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 1B: OFFICIAL RUP MODULES (KM/OOM) & LEARNING OUTCOMES (RO/ON) */}
        <TabsContent value="outcomes" className="space-y-4">
          <RupOutcomesBrowser />
        </TabsContent>

        {/* TAB 2: STREAMS */}
        <TabsContent value="streams" className="space-y-4">
          {canManage && (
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
                    placeholder="Шифр потока (МПО11-25-2-КМ7)"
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
          )}

          <div className="relative max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={streamSearch}
              onChange={(e) => setStreamSearch(e.target.value)}
              placeholder="Фильтр потоков: группа, дисциплина, преподаватель..."
              className="pl-9 bg-white"
            />
          </div>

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
                  {filteredStreams.slice(0, 120).map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50">
                      <td className="p-3 font-bold text-etec-700 font-mono text-xs">{st.code}</td>
                      <td className="p-3 text-xs sm:text-sm">
                        [{st.subject.code}] {st.subject.nameRu}
                      </td>
                      <td className="p-3 whitespace-nowrap">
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
              {filteredStreams.length > 120 && (
                <p className="p-3 text-center text-xs text-slate-500 border-t">
                  Показаны первые 120 из {filteredStreams.length} потоков — уточните поиск выше.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: SUBJECTS */}
        <TabsContent value="subjects" className="space-y-4">
          {canManage && (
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
                  <Input type="text" inputMode="numeric" value={sCredits} onChange={(e) => setSCredits(Number(e.target.value.replace(/[^\d]/g, '')) || 0)} placeholder="Кредиты" />
                  <Input type="text" inputMode="numeric" value={hTheory} onChange={(e) => setHTheory(Number(e.target.value.replace(/[^\d]/g, '')) || 0)} placeholder="Теория (ч)" />
                  <Input type="text" inputMode="numeric" value={hLab} onChange={(e) => setHLab(Number(e.target.value.replace(/[^\d]/g, '')) || 0)} placeholder="ЛПЗ (ч)" />
                  <Input type="text" inputMode="numeric" value={hSro} onChange={(e) => setHSro(Number(e.target.value.replace(/[^\d]/g, '')) || 0)} placeholder="СРО/СРОП (ч)" />
                  <Input type="text" inputMode="numeric" value={hPractice} onChange={(e) => setHPractice(Number(e.target.value.replace(/[^\d]/g, '')) || 0)} placeholder="Практика (ч)" />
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
          )}

          <div className="relative max-w-md">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <Input
              value={subjectSearch}
              onChange={(e) => setSubjectSearch(e.target.value)}
              placeholder="Поиск дисциплины по коду или названию..."
              className="pl-9 bg-white"
            />
          </div>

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
                  {filteredSubjects.map((sub) => (
                    <tr key={sub.id} className="hover:bg-slate-50">
                      <td className="p-3 font-bold font-mono text-xs">{sub.code}</td>
                      <td className="p-3 font-semibold text-slate-900 text-xs sm:text-sm">{sub.nameRu}</td>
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

        {/* TAB 4: IMPORT TARIFICATION EXCEL */}
        {canManage && (
          <TabsContent value="import-tarif" className="space-y-4">
            <Card className="border-slate-200">
              <CardHeader>
                <CardTitle className="text-base flex items-center gap-2">
                  <FileSpreadsheet className="h-4.5 w-4.5 text-[#D95B16]" />
                  Загрузка файла тарификации педагогов (.xlsx, лист «СВОД»)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-xs text-slate-600">
                  Система автоматически извлекает из листа «СВОД» список всех преподавателей, их образование, категорию, стаж, годовую нагрузку (1 и 2 семестр), ставки и автоматически создаёт учебные потоки для совпадающих групп колледжа.
                </p>

                <form onSubmit={handlePreviewTarification} className="flex flex-wrap items-center gap-3">
                  <Input
                    type="file"
                    accept=".xlsx"
                    onChange={(e) => {
                      setUploadFile(e.target.files?.[0] || null);
                      setPreview(null);
                    }}
                    className="max-w-md bg-white"
                  />
                  <Button type="submit" disabled={!uploadFile || parsing}>
                    <Upload className="h-4 w-4" />
                    {parsing ? 'Разбор Excel...' : 'Предпросмотр тарификации'}
                  </Button>
                </form>

                {preview && (
                  <div className="space-y-3 rounded-xl border border-slate-200 bg-[#F7F9FC] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs text-slate-700 space-y-0.5">
                        <p className="font-bold text-[#182840] text-sm">
                          Предпросмотр: {preview.academicYear} (лист «{preview.sheetName}»)
                        </p>
                        <p>
                          Педагогов: <strong>{preview.summary.totalTeachers}</strong> (штатных:{' '}
                          {preview.summary.staffCount}, совм.: {preview.summary.partTimeCount}) ·
                          Всего часов:{' '}
                          <strong>
                            {preview.summary.totalAnnualHours.toLocaleString('ru-RU')} ч
                          </strong>{' '}
                          ({preview.summary.totalStavki.toFixed(2)} ст.) · Позиций нагрузки:{' '}
                          <strong>{preview.summary.totalItems}</strong>
                        </p>
                      </div>
                      <Button
                        type="button"
                        onClick={handleCommitTarification}
                        disabled={committing}
                      >
                        {committing
                          ? importProgress || 'Импорт...'
                          : `Загрузить в базу (${preview.summary.totalTeachers} педагогов)`}
                      </Button>
                    </div>

                    <div className="max-h-72 overflow-y-auto rounded-lg border bg-white">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 border-b">
                          <tr>
                            <th className="p-2 text-left">ФИО педагога</th>
                            <th className="p-2 text-left">Статус</th>
                            <th className="p-2 text-left">Категория</th>
                            <th className="p-2 text-right">Позиций</th>
                            <th className="p-2 text-right">Всего ч.</th>
                            <th className="p-2 text-right">Ставка</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y">
                          {preview.teachers.map((t) => (
                            <tr key={t.fullName}>
                              <td className="p-2 font-semibold text-[#182840]">{t.fullName}</td>
                              <td className="p-2">{t.meta.employmentType}</td>
                              <td className="p-2">{t.meta.category}</td>
                              <td className="p-2 text-right tabular-nums">{t.meta.items.length}</td>
                              <td className="p-2 text-right font-bold tabular-nums">
                                {t.meta.totalHours}
                              </td>
                              <td className="p-2 text-right font-bold text-[#D95B16] tabular-nums">
                                {t.meta.stavka.toFixed(2)}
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
