'use client';

import {
  ArrowRightCircle,
  CheckCircle2,
  FileText,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  Upload,
} from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';

interface FileMeta {
  key: string;
  name: string;
  url: string;
}

interface SubmissionItem {
  id: string;
  studentId: string;
  textAnswer: string | null;
  attachmentsJson: FileMeta[] | null;
  score: number | null;
  feedback: string | null;
  transferredToJournal: boolean;
  submittedAt: string;
  student: {
    id: string;
    user: { id: string; fullName: string; iin: string };
  };
}

interface AssignmentItem {
  id: string;
  title: string;
  description: string;
  attachmentsJson: FileMeta[] | null;
  availableFrom: string;
  deadline: string;
  maxScore: number;
  computedStatus: 'IN_PROGRESS' | 'SUBMITTED' | 'GRADED' | 'OVERDUE';
  stream: {
    id: string;
    code: string;
    subject: { nameRu: string };
    group: { name: string };
    teacher: { fullName: string };
  };
  submissions: SubmissionItem[];
}

interface ChatMessage {
  id: string;
  body: string;
  attachmentsJson: FileMeta[] | null;
  createdAt: string;
  sender: { id: string; fullName: string; role: string };
}

const STATUS_BADGE: Record<
  string,
  { label: string; variant: 'warning' | 'secondary' | 'success' | 'destructive' }
> = {
  IN_PROGRESS: { label: 'Выполняется', variant: 'warning' },
  SUBMITTED: { label: 'На проверке', variant: 'secondary' },
  GRADED: { label: 'Оценено', variant: 'success' },
  OVERDUE: { label: 'Просрочено', variant: 'destructive' },
};

function AssignmentChatBox({
  assignmentId,
  studentId,
}: {
  assignmentId: string;
  studentId: string;
}) {
  const [messages, setMessages] = React.useState<ChatMessage[]>([]);
  const [body, setBody] = React.useState('');
  const [files, setFiles] = React.useState<FileList | null>(null);

  const loadChat = React.useCallback(async () => {
    if (!studentId) return;
    const res = await fetch(
      `/api/assignments/chat?assignmentId=${assignmentId}&studentId=${studentId}`,
      { cache: 'no-store' }
    );
    if (res.ok) {
      const d = await res.json();
      setMessages(d.messages || []);
    }
  }, [assignmentId, studentId]);

  React.useEffect(() => {
    void loadChat();
  }, [loadChat]);

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    const fd = new FormData();
    fd.append('assignmentId', assignmentId);
    fd.append('studentId', studentId);
    fd.append('body', body);
    if (files) {
      Array.from(files).forEach((f) => fd.append('files', f));
    }
    const res = await fetch('/api/assignments/chat', { method: 'POST', body: fd });
    if (res.ok) {
      setBody('');
      setFiles(null);
      await loadChat();
    }
  }

  return (
    <div className="rounded-xl border border-etec-200 bg-etec-50/30 p-3 space-y-2.5">
      <p className="text-xs font-bold text-etec-800 flex items-center gap-1.5">
        <MessageSquare className="h-3.5 w-3.5" />
        Встроенный чат по заданию
      </p>
      <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
        {messages.length === 0 ? (
          <p className="text-xs text-slate-400">Сообщений пока нет</p>
        ) : (
          messages.map((m) => (
            <div key={m.id} className="rounded-lg bg-white border border-slate-200 p-2 text-xs">
              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <strong className="text-slate-900">{m.sender.fullName}</strong>
                <span>{new Date(m.createdAt).toLocaleString('ru-RU')}</span>
              </div>
              <p className="mt-1 text-slate-800">{m.body}</p>
              {Array.isArray(m.attachmentsJson) && m.attachmentsJson.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {m.attachmentsJson.map((att) => (
                    <a
                      key={att.key}
                      href={att.url}
                      target="_blank"
                      className="inline-flex items-center gap-1 rounded bg-etec-50 px-2 py-0.5 text-[11px] font-semibold text-etec-700 underline"
                    >
                      <Paperclip className="h-3 w-3" />
                      {att.name}
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <form onSubmit={sendChat} className="flex flex-wrap gap-2">
        <Input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Сообщение преподавателю / студенту..."
          className="flex-1 min-w-[180px] h-9 text-xs"
        />
        <label className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
          <Paperclip className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">{files ? `${files.length} ф.` : 'Файл'}</span>
          <input
            type="file"
            multiple
            className="hidden"
            onChange={(e) => setFiles(e.target.files)}
          />
        </label>
        <Button type="submit" size="sm" className="h-9">
          <Send className="h-3.5 w-3.5" />
        </Button>
      </form>
    </div>
  );
}

export default function AssignmentsPage() {
  const [role, setRole] = React.useState('');
  const [currentStudentId, setCurrentStudentId] = React.useState<string | null>(null);
  const [streams, setStreams] = React.useState<
    Array<{ id: string; code: string; subject: { nameRu: string }; group: { name: string } }>
  >([]);
  const [assignments, setAssignments] = React.useState<AssignmentItem[]>([]);

  // Filters (default 1m per TZ Section 4.6)
  const [q, setQ] = React.useState('');
  const [period, setPeriod] = React.useState('1m');
  const [status, setStatus] = React.useState('ALL');
  const [streamFilter, setStreamFilter] = React.useState('');
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  // Teacher create form
  const [newStreamId, setNewStreamId] = React.useState('');
  const [newTitle, setNewTitle] = React.useState('');
  const [newDesc, setNewDesc] = React.useState('');
  const [newAvailable, setNewAvailable] = React.useState(
    new Date().toISOString().slice(0, 16)
  );
  const [newDeadline, setNewDeadline] = React.useState(
    new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString().slice(0, 16)
  );
  const [newMaxScore, setNewMaxScore] = React.useState(100);

  // Student answer state keyed by assignmentId
  const [answerText, setAnswerText] = React.useState<Record<string, string>>({});
  const [answerFiles, setAnswerFiles] = React.useState<Record<string, FileList | null>>({});

  // Teacher grading state keyed by submissionId
  const [gradeScores, setGradeScores] = React.useState<Record<string, string>>({});
  const [gradeWeeks, setGradeWeeks] = React.useState<Record<string, string>>({});

  const load = React.useCallback(async () => {
    const qs = new URLSearchParams({ period, status });
    if (q) qs.set('q', q);
    if (streamFilter) qs.set('streamId', streamFilter);

    const [meRes, aRes] = await Promise.all([
      fetch('/api/auth/me'),
      fetch(`/api/assignments?${qs.toString()}`, { cache: 'no-store' }),
    ]);
    if (meRes.ok) {
      const me = await meRes.json();
      setRole(me.user?.role || '');
    }
    if (aRes.ok) {
      const d = await aRes.json();
      setStreams(d.streams || []);
      setAssignments(d.assignments || []);
      setCurrentStudentId(d.currentStudentId || null);
      if (!newStreamId && d.streams?.[0]) setNewStreamId(d.streams[0].id);
    }
  }, [period, status, q, streamFilter, newStreamId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  const isTeacher = ['TEACHER', 'DEPT_HEAD', 'ADMIN'].includes(role);

  async function createAssignment(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    const fd = new FormData();
    fd.append('streamId', newStreamId);
    fd.append('title', newTitle);
    fd.append('description', newDesc);
    fd.append('availableFrom', new Date(newAvailable).toISOString());
    fd.append('deadline', new Date(newDeadline).toISOString());
    fd.append('maxScore', String(newMaxScore));

    const res = await fetch('/api/assignments', { method: 'POST', body: fd });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка создания задания');
      return;
    }
    setNotice('Задание выдано студентам потока.');
    setNewTitle('');
    setNewDesc('');
    await load();
  }

  async function submitStudentAnswer(assignmentId: string) {
    setError('');
    setNotice('');
    const fd = new FormData();
    fd.append('assignmentId', assignmentId);
    fd.append('textAnswer', answerText[assignmentId] || '');
    const files = answerFiles[assignmentId];
    if (files) Array.from(files).forEach((f) => fd.append('files', f));

    const res = await fetch('/api/assignments/submit', { method: 'POST', body: fd });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Не удалось отправить ответ');
      return;
    }
    setNotice('Ответ отправлен на проверку преподавателю.');
    await load();
  }

  async function gradeSubmission(
    sub: SubmissionItem,
    transferToJournal: boolean
  ) {
    setError('');
    setNotice('');
    const score = Number(gradeScores[sub.id] ?? sub.score ?? 85);
    const weekNumber = Number(gradeWeeks[sub.id] ?? 6);
    const res = await fetch('/api/assignments/submit', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        submissionId: sub.id,
        score,
        weekNumber,
        transferToJournal,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j.error || 'Ошибка оценки');
      return;
    }
    setNotice(
      transferToJournal
        ? `Оценка ${score} выставлена и перенесена в электронный журнал (неделя ${weekNumber})!`
        : `Оценка ${score} сохранена.`
    );
    await load();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <FileText className="h-6 w-6 shrink-0 text-etec-600" />
          <span>{isTeacher ? 'Задания (LMS) и встроенный чат' : 'Задания'}</span>
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          {isTeacher
            ? 'Выдача, фильтрация (по умолчанию за 1 месяц), сдача ответов с файлами, перенос в журнал в 1 клик и чат'
            : 'Ваши задания по дисциплинам, сроки сдачи и чат с преподавателем'}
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

      {/* Search & Filters */}
      <Card className="border-etec-200 min-w-0">
        <CardContent className="p-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 min-w-0">
          <div className="relative min-w-0">
            <Search className="absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Поиск по теме задания..."
              className="pl-9 min-h-[44px] w-full max-w-full text-base sm:text-sm"
            />
          </div>
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="min-h-[44px] w-full max-w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base sm:text-sm font-semibold"
          >
            <option value="1m">За последний 1 месяц</option>
            <option value="3m">За 3 месяца</option>
            <option value="all">Весь семестр</option>
          </select>
          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            className="min-h-[44px] w-full max-w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base sm:text-sm font-semibold"
          >
            <option value="ALL">Все статусы</option>
            <option value="IN_PROGRESS">Выполняется</option>
            <option value="SUBMITTED">На проверке</option>
            <option value="GRADED">Оценено</option>
            <option value="OVERDUE">Просрочено</option>
          </select>
          <select
            value={streamFilter}
            onChange={(e) => setStreamFilter(e.target.value)}
            className="min-h-[44px] w-full max-w-full min-w-0 rounded-lg border border-input bg-white px-3 text-base sm:text-sm font-semibold"
          >
            <option value="">Все дисциплины</option>
            {streams.map((s) => (
              <option key={s.id} value={s.id}>
                {s.group.name} • {s.subject.nameRu}
              </option>
            ))}
          </select>
        </CardContent>
      </Card>

      {isTeacher && (
        <Card className="border-etec-200">
          <CardHeader>
            <CardTitle className="text-base">Создать новое задание</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={createAssignment} className="grid gap-3 sm:grid-cols-2">
              <select
                value={newStreamId}
                onChange={(e) => setNewStreamId(e.target.value)}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                {streams.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.group.name} • {s.subject.nameRu}
                  </option>
                ))}
              </select>
              <Input
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Тема задания"
                required
              />
              <textarea
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                rows={2}
                placeholder="Подробное описание задания..."
                className="sm:col-span-2 rounded-lg border border-input p-3 text-sm"
                required
              />
              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">
                  Приступить с...
                </label>
                <Input
                  type="datetime-local"
                  value={newAvailable}
                  onChange={(e) => setNewAvailable(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-600 block mb-1">
                  Дата завершения (Дедлайн)
                </label>
                <Input
                  type="datetime-local"
                  value={newDeadline}
                  onChange={(e) => setNewDeadline(e.target.value)}
                  required
                />
              </div>
              <Input
                type="text"
                inputMode="numeric"
                value={newMaxScore}
                onChange={(e) => setNewMaxScore(Number(e.target.value.replace(/[^\d]/g, '')) || 0)}
                placeholder="Макс. балл (100)"
              />
              <Button type="submit" className="w-fit">
                <Plus className="h-4 w-4" />
                Выдать задание
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Assignments List */}
      <div className="space-y-4">
        {assignments.map((a) => {
          const stMeta = STATUS_BADGE[a.computedStatus] || STATUS_BADGE.IN_PROGRESS;
          const mySub = a.submissions[0];

          return (
            <Card key={a.id} className="border-etec-200">
              <CardHeader className="pb-3 bg-slate-50/70 border-b">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <Badge variant={stMeta.variant}>{stMeta.label}</Badge>
                      <Badge variant="outline">{a.stream.group.name}</Badge>
                      <span className="text-xs font-semibold text-etec-700">
                        {a.stream.subject.nameRu}
                      </span>
                    </div>
                    <CardTitle className="text-lg">{a.title}</CardTitle>
                  </div>
                  <div className="text-right text-xs text-slate-500">
                    <p>Макс. балл: <strong>{a.maxScore}</strong></p>
                    <p>Срок: <strong>{new Date(a.deadline).toLocaleString('ru-RU')}</strong></p>
                  </div>
                </div>
              </CardHeader>

              <CardContent className="p-5 space-y-4">
                <p className="text-sm text-slate-700">{a.description}</p>

                {/* STUDENT VIEW */}
                {role === 'STUDENT' && currentStudentId && (
                  <div className="grid gap-4 lg:grid-cols-2">
                    <div className="rounded-xl border border-slate-200 p-4 space-y-3 bg-white">
                      <p className="text-sm font-bold text-slate-900">Ваш ответ</p>
                      {mySub ? (
                        <div className="space-y-2 text-xs">
                          <div className="rounded-lg bg-slate-50 p-2.5 text-slate-800">
                            {mySub.textAnswer || 'Файл прикреплен'}
                          </div>
                          {Array.isArray(mySub.attachmentsJson) &&
                            mySub.attachmentsJson.map((f) => (
                              <a
                                key={f.key}
                                href={f.url}
                                target="_blank"
                                className="inline-flex items-center gap-1 text-etec-600 underline mr-3"
                              >
                                <Paperclip className="h-3.5 w-3.5" />
                                {f.name}
                              </a>
                            ))}
                          {mySub.score !== null && (
                            <div className="flex items-center gap-2 text-emerald-700 font-bold pt-1">
                              <CheckCircle2 className="h-4 w-4" />
                              Оценка: {mySub.score} / {a.maxScore}
                              {mySub.transferredToJournal && ' (в журнале)'}
                            </div>
                          )}
                        </div>
                      ) : null}

                      <textarea
                        value={answerText[a.id] ?? ''}
                        onChange={(e) =>
                          setAnswerText((prev) => ({ ...prev, [a.id]: e.target.value }))
                        }
                        rows={3}
                        placeholder="Введите текст ответа или комментарий к файлу..."
                        className="w-full rounded-lg border border-input p-2.5 text-sm"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <Input
                          type="file"
                          multiple
                          className="max-w-xs text-xs"
                          onChange={(e) =>
                            setAnswerFiles((prev) => ({
                              ...prev,
                              [a.id]: e.target.files,
                            }))
                          }
                        />
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void submitStudentAnswer(a.id)}
                        >
                          <Upload className="h-4 w-4" />
                          {mySub ? 'Обновить ответ' : 'Отправить ответ'}
                        </Button>
                      </div>
                    </div>

                    <AssignmentChatBox
                      assignmentId={a.id}
                      studentId={currentStudentId}
                    />
                  </div>
                )}

                {/* TEACHER VIEW */}
                {isTeacher && (
                  <div className="space-y-3">
                    <p className="text-sm font-bold text-slate-900">
                      Сданные работы студентов ({a.submissions.length})
                    </p>
                    {a.submissions.length === 0 ? (
                      <p className="text-xs text-slate-400">Ответов пока нет</p>
                    ) : (
                      a.submissions.map((sub) => (
                        <div
                          key={sub.id}
                          className="rounded-xl border border-slate-200 p-4 space-y-3 bg-slate-50/50"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-slate-900">
                                {sub.student.user.fullName}
                              </p>
                              <p className="text-xs text-slate-500">
                                Сдано: {new Date(sub.submittedAt).toLocaleString('ru-RU')}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <Input
                                type="text"
                                inputMode="numeric"
                                value={gradeScores[sub.id] ?? (sub.score ?? 90)}
                                onChange={(e) =>
                                  setGradeScores((p) => ({
                                    ...p,
                                    [sub.id]: e.target.value,
                                  }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault();
                                }}
                                className="w-20 h-8 text-xs font-bold text-center tabular-nums"
                                title="Балл (0–100)"
                              />
                              <select
                                value={gradeWeeks[sub.id] ?? '6'}
                                onChange={(e) =>
                                  setGradeWeeks((p) => ({
                                    ...p,
                                    [sub.id]: e.target.value,
                                  }))
                                }
                                className="h-8 rounded-lg border border-input bg-white px-2 text-xs"
                              >
                                {Array.from({ length: 15 }, (_, i) => i + 1).map((w) => (
                                  <option key={w} value={w}>
                                    Нед. {w}
                                  </option>
                                ))}
                              </select>
                              <Button
                                size="sm"
                                variant={sub.transferredToJournal ? 'secondary' : 'default'}
                                onClick={() => void gradeSubmission(sub, true)}
                              >
                                <ArrowRightCircle className="h-3.5 w-3.5" />
                                {sub.transferredToJournal
                                  ? 'Обновить в журнале'
                                  : 'Перенести в журнал (1 клик)'}
                              </Button>
                            </div>
                          </div>

                          <p className="text-xs bg-white rounded-lg border border-slate-200 p-2.5 text-slate-800">
                            {sub.textAnswer || 'Без текстового описания'}
                          </p>

                          <AssignmentChatBox
                            assignmentId={a.id}
                            studentId={sub.studentId}
                          />
                        </div>
                      ))
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
