'use client';

import { BookOpen, Download, FileText, Trash2, Upload } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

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
  };
  uploader: { fullName: string };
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
  const [streams, setStreams] = React.useState<
    Array<{ id: string; code: string; subject: { nameRu: string }; group: { name: string } }>
  >([]);
  const [materials, setMaterials] = React.useState<UmkMaterialItem[]>([]);
  const [filterStreamId, setFilterStreamId] = React.useState('');

  // Upload form
  const [streamId, setStreamId] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [category, setCategory] = React.useState('LECTURE');
  const [file, setFile] = React.useState<File | null>(null);
  const [error, setError] = React.useState('');
  const [notice, setNotice] = React.useState('');

  const load = React.useCallback(async () => {
    const [meRes, umkRes] = await Promise.all([
      fetch('/api/auth/me'),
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

  const canUpload = ['TEACHER', 'DEPT_HEAD', 'ADMIN'].includes(role);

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
    setNotice('Учебный материал успешно загружен в хранилище (до 25 МБ).');
    setTitle('');
    setFile(null);
    await load();
  }

  async function handleDelete(id: string) {
    await fetch(`/api/umk?id=${id}`, { method: 'DELETE' });
    await load();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-etec-600" />
            Учебная аудитория (УМК дисциплин)
          </h1>
          <p className="text-sm text-slate-600">
            Силлабусы, календарно-тематические планы (КТП), конспекты лекций и презентации
          </p>
        </div>

        <select
          value={filterStreamId}
          onChange={(e) => setFilterStreamId(e.target.value)}
          className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold"
        >
          <option value="">Все доступные дисциплины</option>
          {streams.map((s) => (
            <option key={s.id} value={s.id}>
              {s.group.name} • {s.subject.nameRu}
            </option>
          ))}
        </select>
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

      {canUpload && (
        <Card className="border-etec-200">
          <CardHeader>
            <CardTitle className="text-base">Прикрепить УМК к учебному потоку</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleUpload} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <select
                value={streamId}
                onChange={(e) => setStreamId(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                {streams.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.group.name} • {s.subject.nameRu}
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
              <Button type="submit" className="w-fit">
                <Upload className="h-4 w-4" />
                Загрузить (до 25 МБ)
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        {materials.length === 0 ? (
          <Card className="md:col-span-2">
            <CardContent className="py-10 text-center text-slate-500">
              Материалы УМК пока не загружены
            </CardContent>
          </Card>
        ) : (
          materials.map((m) => (
            <Card key={m.id} className="border-slate-200">
              <CardContent className="p-4 flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge variant="secondary">{CAT_LABELS[m.category] || m.category}</Badge>
                    <Badge variant="outline">{m.stream.group.name}</Badge>
                  </div>
                  <p className="font-bold text-slate-900 mt-1">{m.title}</p>
                  <p className="text-xs text-slate-600">{m.stream.subject.nameRu}</p>
                  <p className="text-[11px] text-slate-400 flex items-center gap-1">
                    <FileText className="h-3.5 w-3.5" />
                    {m.fileName} ({Math.round(m.fileSize / 1024)} КБ) • {m.uploader.fullName}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  {!m.fileKey.startsWith('demo/') && (
                    <Button size="sm" variant="outline" asChild>
                      <a href={`/api/files/${m.fileKey}`} target="_blank">
                        <Download className="h-4 w-4 text-etec-600" />
                      </a>
                    </Button>
                  )}
                  {canUpload && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-red-600"
                      onClick={() => void handleDelete(m.id)}
                    >
                      <Trash2 className="h-4 w-4" />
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
