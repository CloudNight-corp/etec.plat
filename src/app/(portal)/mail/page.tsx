'use client';

import { ArrowLeft, Mail, Megaphone, Send, Trash2 } from 'lucide-react';
import * as React from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

interface MailItem {
  id: string;
  kind: 'ANNOUNCEMENT' | 'MESSAGE';
  status: 'SENT' | 'DRAFT';
  subject: string;
  body: string;
  isRead: boolean;
  createdAt: string;
  sender?: { id: string; fullName: string; role: string };
  recipient?: { id: string; fullName: string; role: string } | null;
  recipientGroup?: { id: string; name: string } | null;
  recipientRole?: string | null;
}

export default function MailPage() {
  const [canCompose, setCanCompose] = React.useState(false);
  const [inbox, setInbox] = React.useState<MailItem[]>([]);
  const [announcements, setAnnouncements] = React.useState<MailItem[]>([]);
  const [sent, setSent] = React.useState<MailItem[]>([]);
  const [drafts, setDrafts] = React.useState<MailItem[]>([]);
  const [recipients, setRecipients] = React.useState<
    Array<{ id: string; fullName: string; role: string }>
  >([]);
  const [groups, setGroups] = React.useState<Array<{ id: string; name: string }>>([]);
  const [selected, setSelected] = React.useState<MailItem | null>(null);

  // Compose state
  const [showCompose, setShowCompose] = React.useState(false);
  const [kind, setKind] = React.useState<'MESSAGE' | 'ANNOUNCEMENT'>('MESSAGE');
  const [targetType, setTargetType] = React.useState<'USER' | 'GROUP' | 'ROLE'>('USER');
  const [recipientId, setRecipientId] = React.useState('');
  const [recipientGroupId, setRecipientGroupId] = React.useState('');
  const [recipientRole, setRecipientRole] = React.useState('STUDENT');
  const [subject, setSubject] = React.useState('');
  const [body, setBody] = React.useState('');
  const [notice, setNotice] = React.useState('');

  const load = React.useCallback(async () => {
    const res = await fetch('/api/mail', { cache: 'no-store' });
    if (!res.ok) return;
    const j = await res.json();
    setCanCompose(Boolean(j.canCompose));
    setInbox(j.inbox || []);
    setAnnouncements(j.announcements || []);
    setSent(j.sent || []);
    setDrafts(j.drafts || []);
    setRecipients(j.recipients || []);
    setGroups(j.groups || []);
    if (!recipientId && j.recipients?.[0]) setRecipientId(j.recipients[0].id);
    if (!recipientGroupId && j.groups?.[0]) setRecipientGroupId(j.groups[0].id);
  }, [recipientId, recipientGroupId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function openMsg(m: MailItem) {
    setSelected(m);
    if (!m.isRead) {
      await fetch('/api/mail', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'MARK_READ', id: m.id }),
      });
      await load();
    }
  }

  async function submitMail(status: 'SENT' | 'DRAFT') {
    if (!subject.trim() || !body.trim()) return;
    setNotice('');
    const payload: Record<string, unknown> = {
      kind,
      status,
      subject,
      body,
    };
    if (targetType === 'USER' && recipientId) payload.recipientId = recipientId;
    if (targetType === 'GROUP' && recipientGroupId) payload.recipientGroupId = recipientGroupId;
    if (targetType === 'ROLE') payload.recipientRole = recipientRole;

    const res = await fetch('/api/mail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setNotice(status === 'SENT' ? 'Сообщение отправлено.' : 'Сохранено в черновики.');
      setSubject('');
      setBody('');
      setShowCompose(false);
      await load();
    }
  }

  async function sendDraft(id: string) {
    await fetch('/api/mail', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'SEND_DRAFT', id }),
    });
    await load();
  }

  async function deleteMsg(id: string) {
    await fetch(`/api/mail?id=${id}`, { method: 'DELETE' });
    if (selected?.id === id) setSelected(null);
    await load();
  }

  const renderList = (items: MailItem[], allowDelete = false, isDraftList = false) => (
    <div className="divide-y border rounded-xl bg-white overflow-hidden">
      {items.length === 0 ? (
        <p className="p-6 text-center text-xs text-slate-500">Сообщений нет.</p>
      ) : (
        items.map((m) => (
          <div
            key={m.id}
            onClick={() => openMsg(m)}
            className={`flex items-center justify-between gap-3 p-3.5 cursor-pointer hover:bg-slate-50 ${
              !m.isRead ? 'bg-etec-50/40' : ''
            }`}
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {!m.isRead && <span className="h-2 w-2 rounded-full bg-etec-600 shrink-0" />}
                <p className="font-bold text-sm text-slate-900 truncate">{m.subject}</p>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                {m.sender ? `От: ${m.sender.fullName}` : ''}
                {m.recipient ? `Кому: ${m.recipient.fullName}` : ''}
                {m.recipientGroup ? ` • Группа: ${m.recipientGroup.name}` : ''}
                {canCompose && m.recipientRole ? ` • Роль: ${m.recipientRole}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] text-slate-400">
                {new Date(m.createdAt).toLocaleDateString('ru-RU')}
              </span>
              {isDraftList && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs"
                  onClick={(e) => {
                    e.stopPropagation();
                    void sendDraft(m.id);
                  }}
                >
                  Отправить
                </Button>
              )}
              {allowDelete && canCompose && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 p-0 text-red-600"
                  onClick={(e) => {
                    e.stopPropagation();
                    void deleteMsg(m.id);
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>
        ))
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Mail className="h-6 w-6 text-etec-600" />
            Почта и объявления
          </h1>
          <p className="text-sm text-slate-600">
            Внутренняя переписка и официальные объявления колледжа
          </p>
        </div>
        {canCompose ? (
          <Button onClick={() => setShowCompose((v) => !v)}>
            <Send className="h-4 w-4 mr-1" />
            Написать письмо
          </Button>
        ) : (
          <Badge variant="outline">Режим чтения (входящие и объявления)</Badge>
        )}
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {showCompose && canCompose && (
        <Card className="border-etec-200">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Новое сообщение / объявление</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <select
                value={kind}
                onChange={(e) => setKind(e.target.value as 'MESSAGE' | 'ANNOUNCEMENT')}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="MESSAGE">Личное / групповое сообщение</option>
                <option value="ANNOUNCEMENT">Официальное объявление</option>
              </select>
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as 'USER' | 'GROUP' | 'ROLE')}
                className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="USER">Конкретному получателю</option>
                <option value="GROUP">Учебной группе</option>
                <option value="ROLE">По роли (всем)</option>
              </select>
              {targetType === 'USER' && (
                <select
                  value={recipientId}
                  onChange={(e) => setRecipientId(e.target.value)}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                >
                  {recipients.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.fullName} ({r.role})
                    </option>
                  ))}
                </select>
              )}
              {targetType === 'GROUP' && (
                <select
                  value={recipientGroupId}
                  onChange={(e) => setRecipientGroupId(e.target.value)}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                >
                  {groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      Группа {g.name}
                    </option>
                  ))}
                </select>
              )}
              {targetType === 'ROLE' && (
                <select
                  value={recipientRole}
                  onChange={(e) => setRecipientRole(e.target.value)}
                  className="h-10 rounded-lg border border-input bg-white px-3 text-sm"
                >
                  <option value="STUDENT">Все студенты</option>
                  <option value="TEACHER">Все преподаватели</option>
                  <option value="CURATOR">Все кураторы</option>
                  <option value="REGISTRAR">Офис-регистратор</option>
                </select>
              )}
            </div>
            <Input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Тема письма..."
            />
            <Textarea
              rows={4}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="Текст сообщения..."
            />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => void submitMail('DRAFT')}>
                В черновики
              </Button>
              <Button onClick={() => void submitMail('SENT')}>
                <Send className="h-4 w-4 mr-1" />
                Отправить
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3 min-w-0">
        <div className={`min-w-0 lg:col-span-2 ${selected ? 'hidden lg:block' : 'block'}`}>
          <Tabs defaultValue="announcements">
            <TabsList className="flex-wrap h-auto max-w-full">
              <TabsTrigger value="announcements" className="min-h-[40px]">
                <Megaphone className="h-3.5 w-3.5 mr-1 shrink-0" />
                Объявления ({announcements.length})
              </TabsTrigger>
              <TabsTrigger value="inbox" className="min-h-[40px]">Входящие ({inbox.length})</TabsTrigger>
              {canCompose && (
                <>
                  <TabsTrigger value="sent" className="min-h-[40px]">Исходящие ({sent.length})</TabsTrigger>
                  <TabsTrigger value="drafts" className="min-h-[40px]">Черновики ({drafts.length})</TabsTrigger>
                </>
              )}
            </TabsList>

            <TabsContent value="announcements" className="mt-3">
              {renderList(announcements, false)}
            </TabsContent>
            <TabsContent value="inbox" className="mt-3">
              {renderList(inbox, true)}
            </TabsContent>
            {canCompose && (
              <>
                <TabsContent value="sent" className="mt-3">
                  {renderList(sent, true)}
                </TabsContent>
                <TabsContent value="drafts" className="mt-3">
                  {renderList(drafts, true, true)}
                </TabsContent>
              </>
            )}
          </Tabs>
        </div>

        <Card className={`border-slate-200 h-fit min-w-0 ${selected ? 'block' : 'hidden lg:block'}`}>
          <CardHeader className="pb-3 border-b flex flex-row items-center gap-2">
            {selected && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="lg:hidden min-h-[44px] px-3"
                onClick={() => setSelected(null)}
              >
                <ArrowLeft className="h-4 w-4 mr-1" />
                Назад
              </Button>
            )}
            <CardTitle className="text-base">Просмотр сообщения</CardTitle>
          </CardHeader>
          <CardContent className="pt-4">
            {selected ? (
              <div className="space-y-3">
                <p className="font-extrabold text-slate-900 break-words">{selected.subject}</p>
                <div className="text-xs text-slate-500 space-y-0.5">
                  {selected.sender && <p>Отправитель: {selected.sender.fullName}</p>}
                  <p>Дата: {new Date(selected.createdAt).toLocaleString('ru-RU')}</p>
                </div>
                <div className="rounded-xl bg-slate-50 p-3.5 text-sm text-slate-800 whitespace-pre-wrap break-words">
                  {selected.body}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-8 text-center">
                Выберите письмо или объявление слева для чтения.
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
