'use client';

import { Megaphone, Phone, Plus, Users } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface CuratorGroup {
  id: string;
  name: string;
  course: number;
  specialtyName: string;
  announcements: Array<{
    id: string;
    title: string;
    body: string;
    createdAt: string;
    author: { fullName: string };
  }>;
  students: Array<{
    id: string;
    fullName: string;
    iin: string;
    phone: string | null;
    gpa: number;
    nuCount: number;
    npCount: number;
    parents: Array<{
      relation: string;
      fullName: string;
      phone: string | null;
      email: string;
    }>;
  }>;
}

export default function CuratorPage() {
  const [groups, setGroups] = React.useState<CuratorGroup[]>([]);
  const [selectedGroupId, setSelectedGroupId] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [body, setBody] = React.useState('');
  const [loading, setLoading] = React.useState(true);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/curator', { cache: 'no-store' });
      const data = await res.json();
      const list = data.groups || [];
      setGroups(list);
      if (list.length > 0 && !selectedGroupId) {
        setSelectedGroupId(list[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedGroupId]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  async function publishAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedGroupId) return;
    await fetch('/api/curator', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ groupId: selectedGroupId, title, body }),
    });
    setTitle('');
    setBody('');
    await loadData();
  }

  const activeGroup = groups.find((g) => g.id === selectedGroupId) ?? groups[0];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Users className="h-6 w-6 text-etec-600" />
            Кабинет куратора группы
          </h1>
          <p className="text-sm text-slate-600">
            Сводный мониторинг успеваемости, пропусков (н.у./н.п.), контакты родителей и объявления группы
          </p>
        </div>
        {groups.length > 0 && (
          <select
            value={activeGroup?.id || ''}
            onChange={(e) => setSelectedGroupId(e.target.value)}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold"
          >
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                Группа {g.name} ({g.course} курс)
              </option>
            ))}
          </select>
        )}
      </div>

      {loading ? (
        <Card><CardContent className="py-10 text-center text-slate-500">Загрузка...</CardContent></Card>
      ) : !activeGroup ? (
        <Card><CardContent className="py-10 text-center text-slate-500">Закрепленные группы не найдены</CardContent></Card>
      ) : (
        <>
          <Card className="overflow-hidden border-etec-200">
            <CardHeader className="bg-etec-50/70 border-b border-etec-100">
              <CardTitle className="text-base">
                Сводная успеваемость и контакты родителей — {activeGroup.name}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-slate-50 text-xs text-slate-600">
                    <th className="p-3 text-left">Студент</th>
                    <th className="p-3 text-center">GPA</th>
                    <th className="p-3 text-center">н.у.</th>
                    <th className="p-3 text-center">н.п.</th>
                    <th className="p-3 text-left">Контакты родителей / представителей</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {activeGroup.students.map((st) => (
                    <tr key={st.id} className="hover:bg-slate-50">
                      <td className="p-3">
                        <p className="font-bold text-slate-900">{st.fullName}</p>
                        <p className="text-xs text-slate-500">ИИН {st.iin} • {st.phone || '—'}</p>
                      </td>
                      <td className="p-3 text-center">
                        <Badge variant="secondary">{st.gpa.toFixed(2)}</Badge>
                      </td>
                      <td className="p-3 text-center font-bold text-red-600">{st.nuCount}</td>
                      <td className="p-3 text-center font-bold text-sky-600">{st.npCount}</td>
                      <td className="p-3">
                        {st.parents.length === 0 ? (
                          <span className="text-xs text-slate-400">Не привязаны</span>
                        ) : (
                          st.parents.map((p, idx) => (
                            <div key={idx} className="text-xs flex items-center gap-1.5 text-slate-700">
                              <Phone className="h-3.5 w-3.5 text-etec-600" />
                              <strong>{p.fullName}</strong> ({p.relation}): {p.phone || p.email}
                            </div>
                          ))
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="border-etec-200">
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Megaphone className="h-5 w-5 text-etec-600" />
                  Опубликовать объявление для группы {activeGroup.name}
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={publishAnnouncement} className="space-y-3">
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Заголовок объявления"
                    required
                  />
                  <textarea
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    rows={3}
                    placeholder="Текст объявления для студентов и родителей..."
                    className="w-full rounded-lg border border-input p-3 text-sm"
                    required
                  />
                  <Button type="submit">
                    <Plus className="h-4 w-4" />
                    Опубликовать
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="border-slate-200">
              <CardHeader>
                <CardTitle className="text-base">Объявления группы</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {activeGroup.announcements.length === 0 ? (
                  <p className="text-sm text-slate-500">Объявлений пока нет</p>
                ) : (
                  activeGroup.announcements.map((a) => (
                    <div key={a.id} className="rounded-xl border border-slate-200 p-3">
                      <p className="font-bold text-sm text-slate-900">{a.title}</p>
                      <p className="text-xs text-slate-600 mt-1">{a.body}</p>
                      <p className="text-[11px] text-slate-400 mt-1.5">
                        {a.author.fullName} • {new Date(a.createdAt).toLocaleString('ru-RU')}
                      </p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
