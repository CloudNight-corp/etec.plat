'use client';

import { Download, ExternalLink, Library, Plus, Trash2 } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface BookItem {
  id: string;
  code: string;
  title: string;
  author: string;
  publisher: string;
  year: number | null;
  language: string;
  category: string;
  description: string | null;
  fileKey: string | null;
  fileName: string | null;
  externalUrl: string | null;
}

export default function LibraryPage() {
  const [canManage, setCanManage] = React.useState(false);
  const [books, setBooks] = React.useState<BookItem[]>([]);
  const [search, setSearch] = React.useState('');
  const [langFilter, setLangFilter] = React.useState('');

  // Add form
  const [code, setCode] = React.useState('');
  const [title, setTitle] = React.useState('');
  const [author, setAuthor] = React.useState('');
  const [publisher, setPublisher] = React.useState('Алматы: Изд-во ЕТЭК');
  const [language, setLanguage] = React.useState<'ru' | 'kk' | 'en'>('ru');
  const [externalUrl, setExternalUrl] = React.useState('');
  const [file, setFile] = React.useState<File | null>(null);
  const [notice, setNotice] = React.useState('');

  const load = React.useCallback(async () => {
    const res = await fetch('/api/library', { cache: 'no-store' });
    if (!res.ok) return;
    const j = await res.json();
    setCanManage(Boolean(j.canManage));
    setBooks(j.books || []);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function addBook(e: React.FormEvent) {
    e.preventDefault();
    setNotice('');
    const fd = new FormData();
    fd.append('code', code);
    fd.append('title', title);
    fd.append('author', author);
    fd.append('publisher', publisher);
    fd.append('language', language);
    if (externalUrl) fd.append('externalUrl', externalUrl);
    if (file) fd.append('file', file);

    const res = await fetch('/api/library', { method: 'POST', body: fd });
    if (res.ok) {
      setNotice('Издание добавлено в электронную библиотеку.');
      setCode('');
      setTitle('');
      setAuthor('');
      setExternalUrl('');
      setFile(null);
      await load();
    }
  }

  async function deleteBook(id: string) {
    await fetch(`/api/library?id=${id}`, { method: 'DELETE' });
    await load();
  }

  const filtered = books.filter((b) => {
    if (langFilter && b.language !== langFilter) return false;
    const q = search.trim().toLowerCase();
    if (
      q &&
      !b.title.toLowerCase().includes(q) &&
      !b.author.toLowerCase().includes(q) &&
      !b.code.toLowerCase().includes(q) &&
      !b.publisher.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <Library className="h-6 w-6 text-etec-600" />
          Электронная библиотека ЕТЭК
        </h1>
        <p className="text-sm text-slate-600">
          Каталог учебников, учебных пособий и методических материалов (как в Platonus)
        </p>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {canManage && (
        <Card className="border-slate-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Добавить учебник / методическое пособие</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={addBook} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Код / ISBN (необязательно)"
              />
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Название издания"
                required
              />
              <Input
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Автор(ы)"
                required
              />
              <Input
                value={publisher}
                onChange={(e) => setPublisher(e.target.value)}
                placeholder="Издательство"
              />
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as 'ru' | 'kk' | 'en')}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="ru">Русский</option>
                <option value="kk">Қазақша</option>
                <option value="en">English</option>
              </select>
              <Input
                value={externalUrl}
                onChange={(e) => setExternalUrl(e.target.value)}
                placeholder="Внешняя ссылка (необязательно)"
              />
              <Input
                type="file"
                accept=".pdf,.doc,.docx,.epub"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
              />
              <Button type="submit">
                <Plus className="h-4 w-4 mr-1" />
                Добавить в каталог
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap gap-2">
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Поиск по названию, коду, автору, издательству..."
          className="max-w-md h-9"
        />
        <select
          value={langFilter}
          onChange={(e) => setLangFilter(e.target.value)}
          className="h-9 rounded-lg border border-input bg-white px-3 text-xs font-semibold"
        >
          <option value="">Язык: все</option>
          <option value="ru">Русский</option>
          <option value="kk">Қазақша</option>
          <option value="en">English</option>
        </select>
      </div>

      <Card className="border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 border-b text-xs text-slate-600">
              <tr>
                <th className="p-3 text-left">Код</th>
                <th className="p-3 text-left">Название</th>
                <th className="p-3 text-left">Автор</th>
                <th className="p-3 text-left">Издательство</th>
                <th className="p-3 text-center">Язык</th>
                <th className="p-3 text-left">Доступ</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {filtered.map((b) => (
                <tr key={b.id}>
                  <td className="p-3 font-mono text-xs text-slate-500">{b.code}</td>
                  <td className="p-3">
                    <p className="font-bold text-slate-900">{b.title}</p>
                    {b.description && (
                      <p className="text-xs text-slate-500 mt-0.5">{b.description}</p>
                    )}
                  </td>
                  <td className="p-3 text-xs text-slate-700">{b.author}</td>
                  <td className="p-3 text-xs text-slate-600">
                    {b.publisher} {b.year ? `(${b.year})` : ''}
                  </td>
                  <td className="p-3 text-center">
                    <Badge variant="outline">{b.language.toUpperCase()}</Badge>
                  </td>
                  <td className="p-3">
                    <div className="flex items-center gap-2">
                      {b.fileKey && (
                        <a
                          href={`/api/files/${b.fileKey}`}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-etec-50 border border-etec-200 px-2.5 text-xs font-bold text-etec-800 hover:bg-etec-100"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Скачать
                        </a>
                      )}
                      {b.externalUrl && (
                        <a
                          href={b.externalUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Открыть
                        </a>
                      )}
                      {!b.fileKey && !b.externalUrl && (
                        <span className="text-xs text-slate-400">В читальном зале</span>
                      )}
                      {canManage && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 text-red-600"
                          onClick={() => void deleteBook(b.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
