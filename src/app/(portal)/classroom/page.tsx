'use client';

import {
  BookOpen,
  CheckCircle2,
  Download,
  FileText,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { cleanSubjectDisplayName } from '@/lib/labels';

interface UmkMaterialItem {
  id: string;
  title: string;
  category: string;
  fileName: string;
  fileKey: string;
  fileSize: number;
  createdAt: string;
  stream: {
    id: string;
    code: string;
    subject: { code: string; nameRu: string };
    group: { name: string };
    teacher?: { fullName: string };
  };
  uploader: { fullName: string };
}

interface StreamItem {
  id: string;
  code: string;
  subject: { nameRu: string };
  group: { name: string };
  teacher?: { fullName: string };
}

const CAT_LABELS: Record<string, string> = {
  SYLLABUS: 'Силлабус',
  KTP: 'КТП',
  LECTURE: 'Конспект лекции',
  PRESENTATION: 'Презентация',
  OTHER: 'Материал',
};

export default function ClassroomPage() {
  const [role, setRole] = React.useState('');
  const [streams, setStreams] = React.useState<StreamItem[]>([]);
  const [materials, setMaterials] = React.useState<UmkMaterialItem[]>([]);
  const [filterStreamId, setFilterStreamId] = React.useState('');

  // Upload form (Teacher & Admin only; Dept Head is read-only completeness view per TZ 5.4)
  const [streamId, setStreamId] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [category, setCategory] = React.useState('SYLLABUS');
  const [file, setFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  const load = React.useCallback(async () => {
    const [meRes, umkRes] = await Promise.all([
      fetch('/api/auth/me', { cache: 'no-store' }),
      fetch(`/api/umk${filterStreamId ? `?streamId=${filterStreamId}` : ''}`, {
        cache: 'no-store',
      }),
    ]);
    if (meRes.ok) {
      const me = await meRes.json();
      setRole(me.user?.role || '');
    }
    if (umkRes.ok) {
      const d = await umkRes.json();
      setStreams(d.streams || []);
      setMaterials(d.materials || []);
      if (!streamId && d.streams?.[0]) setStreamId(d.streams[0].id);
    }
  }, [filterStreamId, streamId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const canUpload = ['TEACHER', 'ADMIN'].includes(role);
  const isDeptHead = role === 'DEPT_HEAD';

  // Compute completeness per stream (Силлабус, КТП, Конспекты — N из 3) for Dept Head & Teacher
  const completenessRows = React.useMemo(() => {
    const byStream = new Map<string, Set<string>>();
    for (const m of materials) {
      const set = byStream.get(m.stream.id) ?? new Set<string>();
      set.add(m.category);
      byStream.set(m.stream.id, set);
    }
    return streams.map((st) => {
      const cats = byStream.get(st.id) ?? new Set<string>();
      const hasSyllabus = cats.has('SYLLABUS');
      const hasKtp = cats.has('KTP');
      const hasLectures = cats.has('LECTURE') || cats.has('PRESENTATION');
      const doneCount = [hasSyllabus, hasKtp, hasLectures].filter(Boolean).length;
      return {
        stream: st,
        hasSyllabus,
        hasKtp,
        hasLectures,
        doneCount,
      };
    });
  }, [streams, materials]);

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError('');
    setNotice('');
    const fd = new FormData();
    fd.append('streamId', streamId);
    fd.append('title', title);
    fd.append('category', category);
    fd.append('file', file);

    const res = await fetch('/api/umk', { method: 'POST', body: fd });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка загрузки файла');
      return;
    }
    setNotice('Материал УМКД успешно загружен.');
    setTitle('');
    setFile(null);
    await load();
  }

  async function handleDelete(id: string) {
    if (!window.confirm('Удалить этот материал УМКД?')) return;
    await fetch(`/api/umk?id=${id}`, { method: 'DELETE' });
    await load();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-[#EA580C]" />
            УМКД
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            {isDeptHead
              ? 'Контроль заполненности учебно-методических комплексов дисциплин по преподавателям (только просмотр)'
              : 'Силлабусы, календарно-тематические планы (КТП), конспекты лекций и презентации по дисциплинам'}
          </p>
        </div>

        <select
          value={filterStreamId}
          onChange={(e) => setFilterStreamId(e.target.value)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-[#182840] max-w-sm"
        >
          <option value="">Все доступные дисциплины</option>
          {streams.map((s) => (
            <option key={s.id} value={s.id}>
              {s.group.name} · {cleanSubjectDisplayName(s.subject.nameRu)}
            </option>
          ))}
        </select>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {/* Completeness Overview for Dept Head & Teacher (TZ 5.4 & 5.5) */}
      {(isDeptHead || role === 'TEACHER') && completenessRows.length > 0 && (
        <Card className="border-slate-200 overflow-hidden">
          <CardHeader className="border-b bg-[#F7F9FC] py-3 px-5">
            <CardTitle className="text-sm font-bold text-[#182840]">
              Заполненность УМКД (Силлабус · КТП · Конспекты)
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0 overflow-x-auto">
            <table className="w-full text-xs min-w-[640px]">
              <thead className="bg-slate-50 border-b text-slate-500">
                <tr>
                  <th className="p-2.5 text-left">Дисциплина / Группа</th>
                  {isDeptHead && <th className="p-2.5 text-left">Преподаватель</th>}
                  <th className="p-2.5 text-center">Силлабус</th>
                  <th className="p-2.5 text-center">КТП</th>
                  <th className="p-2.5 text-center">Конспекты</th>
                  <th className="p-2.5 text-right">Итог</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {completenessRows.slice(0, 40).map((row) => (
                  <tr key={row.stream.id} className="hover:bg-slate-50">
                    <td className="p-2.5">
                      <span className="font-bold text-[#182840]">
                        {cleanSubjectDisplayName(row.stream.subject.nameRu)}
                      </span>{' '}
                      <span className="text-slate-500">({row.stream.group.name})</span>
                    </td>
                    {isDeptHead && (
                      <td className="p-2.5 text-slate-600">
                        {row.stream.teacher?.fullName || '—'}
                      </td>
                    )}
                    <td className="p-2.5 text-center">
                      {row.hasSyllabus ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 inline" />
                      ) : (
                        <XCircle className="h-4 w-4 text-slate-300 inline" />
                      )}
                    </td>
                    <td className="p-2.5 text-center">
                      {row.hasKtp ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 inline" />
                      ) : (
                        <XCircle className="h-4 w-4 text-slate-300 inline" />
                      )}
                    </td>
                    <td className="p-2.5 text-center">
                      {row.hasLectures ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 inline" />
                      ) : (
                        <XCircle className="h-4 w-4 text-slate-300 inline" />
                      )}
                    </td>
                    <td className="p-2.5 text-right font-bold tabular-nums">
                      <Badge
                        variant={
                          row.doneCount === 3
                            ? 'success'
                            : row.doneCount > 0
                            ? 'warning'
                            : 'outline'
                        }
                      >
                        {row.doneCount} из 3
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {canUpload && (
        <Card className="border-slate-200">
          <CardHeader className="pb-3 border-b border-slate-100">
            <CardTitle className="text-sm font-bold text-[#182840]">
              Загрузить материал УМКД
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            <form onSubmit={handleUpload} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <select
                value={streamId}
                onChange={(e) => setStreamId(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-3 text-xs font-semibold"
              >
                {streams.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.group.name} · {cleanSubjectDisplayName(s.subject.nameRu)}
                  </option>
                ))}
              </select>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                {Object.entries(CAT_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Название материала"
                required
              />
              <Input
                type="file"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                required
              />
              <Button type="submit" className="sm:col-span-2 lg:col-span-4 w-fit">
                <Upload className="h-4 w-4" />
                Загрузить файл
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {materials.length === 0 ? (
          <Card className="md:col-span-2">
            <CardContent className="py-8 text-center text-xs text-slate-400">
              Загруженных материалов УМКД пока нет.
            </CardContent>
          </Card>
        ) : (
          materials.map((m) => (
            <Card key={m.id} className="border-slate-200">
              <CardContent className="p-4 flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="secondary" className="text-[10px]">
                      {CAT_LABELS[m.category] || m.category}
                    </Badge>
                    <span className="text-xs font-semibold text-slate-500">
                      {m.stream.group.name}
                    </span>
                  </div>
                  <p className="text-sm font-bold text-[#182840] flex items-center gap-1.5">
                    <FileText className="h-4 w-4 text-[#EA580C] shrink-0" />
                    <span className="truncate">{m.title}</span>
                  </p>
                  <p className="text-xs text-slate-500 truncate">
                    {cleanSubjectDisplayName(m.stream.subject.nameRu)} · {m.uploader.fullName}
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button size="sm" variant="outline" asChild className="h-8">
                    <a href={`/api/files/${m.fileKey}`} target="_blank" rel="noreferrer">
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  </Button>
                  {canUpload && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 text-red-600"
                      onClick={() => void handleDelete(m.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
