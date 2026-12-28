'use client';

import {
  ArrowLeftRight,
  ChevronRight,
  Download,
  FileText,
  GraduationCap,
  IdCard,
  Shield,
} from 'lucide-react';
import * as React from 'react';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

export interface StudentServiceRequestItem {
  id: string;
  requestNumber: string;
  category: string;
  serviceName: string;
  comment: string | null;
  status: 'NEW' | 'IN_PROGRESS' | 'READY' | 'REJECTED';
  resultNote: string | null;
  resultFileKey: string | null;
  verificationCode?: string | null;
  createdAt: string;
}

const TILES = [
  {
    key: 'enrollment',
    category: 'Справки',
    serviceName: 'Справка с места учёбы (Приложение 4 / ЦОН)',
    title: 'Справка с места учёбы',
    subtitle: 'Приложение 4, для ЦОН',
    defaultDestination: 'ЦОН',
    langs: ['Қазақша', 'Русский'] as const,
    icon: GraduationCap,
  },
  {
    key: 'military',
    category: 'Справки',
    serviceName: 'Справка для военкомата / социальной защиты',
    title: 'Для военкомата',
    subtitle: 'Или органов соцзащиты',
    defaultDestination: 'Военкомат',
    langs: ['Қазақша', 'Русский'] as const,
    icon: Shield,
  },
  {
    key: 'transcript',
    category: 'Академические документы',
    serviceName: 'Официальный академический транскрипт (RU/KK/EN)',
    title: 'Транскрипт',
    subtitle: 'Оценки и GPA',
    defaultDestination: 'По месту требования',
    langs: ['Қазақша', 'Русский', 'English'] as const,
    icon: FileText,
  },
  {
    key: 'transfer',
    category: 'Академические документы',
    serviceName: 'Академическая справка для перевода',
    title: 'Академическая справка',
    subtitle: 'Для перевода',
    defaultDestination: 'Для перевода',
    langs: ['Қазақша', 'Русский'] as const,
    icon: ArrowLeftRight,
  },
  {
    key: 'duplicate',
    category: 'Документы',
    serviceName: 'Дубликат студенческого билета / зачётной книжки',
    title: 'Дубликат документа',
    subtitle: 'Студенческий билет или зачётка',
    defaultDestination: 'Офис-регистратор',
    langs: ['Қазақша', 'Русский'] as const,
    icon: IdCard,
  },
];

function StatusSteps({ status }: { status: StudentServiceRequestItem['status'] }) {
  const step = status === 'READY' ? 3 : status === 'IN_PROGRESS' ? 2 : 1;
  if (status === 'REJECTED') {
    return (
      <div className="rounded-lg bg-red-50 border border-red-200 px-3 py-1.5 text-xs font-bold text-red-700">
        Заявка отклонена
      </div>
    );
  }
  const labels = ['Подана', 'В работе', 'Готова'];
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-3 gap-1.5">
        {[1, 2, 3].map((i) => (
          <div
            key={i}
            className={`h-1.5 rounded-full ${
              i <= step ? 'bg-[#C9511B]' : 'bg-slate-200'
            }`}
          />
        ))}
      </div>
      <div className="grid grid-cols-3 text-[11px]">
        {labels.map((l, idx) => (
          <span
            key={l}
            className={`${idx === 1 ? 'text-center' : idx === 2 ? 'text-right' : 'text-left'} ${
              idx + 1 === step ? 'font-extrabold text-[#182840]' : 'text-slate-400'
            }`}
          >
            {l}
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Stage 2.2 Student Services Experience (mockups 7–9):
 * 2 tabs ("Заказать" / "Мои заявки · N"), 5 ServiceTiles, BottomSheet form, and RequestCard with StatusSteps.
 */
export function StudentServicesMobile({
  requests,
  onSubmitted,
}: {
  requests: StudentServiceRequestItem[];
  onSubmitted: () => Promise<void>;
}) {
  const [tab, setTab] = React.useState<'order' | 'list'>('order');
  const [activeTile, setActiveTile] = React.useState<(typeof TILES)[number] | null>(null);
  const [docLang, setDocLang] = React.useState<string>('Русский');
  const [destination, setDestination] = React.useState('');
  const [extraComment, setExtraComment] = React.useState('');
  const [submitting, setSubmitting] = React.useState(false);
  const [notice, setNotice] = React.useState('');
  const [error, setError] = React.useState('');

  function openTile(tile: (typeof TILES)[number]) {
    setActiveTile(tile);
    setDocLang('Русский');
    setDestination(tile.defaultDestination);
    setExtraComment('');
    setError('');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTile || submitting) return;
    setSubmitting(true);
    setError('');
    setNotice('');
    try {
      const mergedComment = [
        `Язык: ${docLang}`,
        destination.trim() ? `Куда: ${destination.trim()}` : '',
        extraComment.trim(),
      ]
        .filter(Boolean)
        .join(' · ');

      const res = await fetch('/api/services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: activeTile.category,
          serviceName: activeTile.serviceName,
          comment: mergedComment,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error || 'Не удалось подать заявку');
        return;
      }
      setNotice(
        `Заявка принята${j.request?.requestNumber ? ` (${j.request.requestNumber})` : ''}. Готовая справка появится в «Моих заявках».`
      );
      setActiveTile(null);
      setTab('list');
      await onSubmitted();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-extrabold text-[#182840]">Справки</h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
          Выберите документ. Готовая справка появится в «Моих заявках».
        </p>
      </div>

      {/* Tabs: Заказать / Мои заявки · N */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('order')}
          className={`min-h-[44px] rounded-full px-5 text-xs font-bold transition ${
            tab === 'order'
              ? 'bg-[#C9511B] text-white'
              : 'border border-slate-200 bg-white text-[#182840]'
          }`}
        >
          Заказать
        </button>
        <button
          type="button"
          onClick={() => setTab('list')}
          className={`min-h-[44px] rounded-full px-5 text-xs font-bold transition ${
            tab === 'list'
              ? 'bg-[#C9511B] text-white'
              : 'border border-slate-200 bg-white text-[#182840]'
          }`}
        >
          Мои заявки · {requests.length}
        </button>
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-900">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-800">
          {error}
        </div>
      )}

      {tab === 'order' ? (
        <div className="space-y-2.5">
          {TILES.map((tile) => {
            const Icon = tile.icon;
            return (
              <button
                key={tile.key}
                type="button"
                onClick={() => openTile(tile)}
                className="w-full min-h-[68px] rounded-2xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3 text-left transition hover:border-[#C9511B]/50 active:bg-slate-50"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="h-10 w-10 rounded-xl bg-orange-50 text-[#C9511B] flex items-center justify-center shrink-0">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[#182840] leading-snug">
                      {tile.title}
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">{tile.subtitle}</p>
                  </div>
                </div>
                <ChevronRight className="h-5 w-5 text-slate-400 shrink-0" />
              </button>
            );
          })}
        </div>
      ) : requests.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-600">Вы ещё не заказывали справки</p>
          <Button
            type="button"
            onClick={() => setTab('order')}
            className="min-h-[44px] bg-[#182840] text-white"
          >
            Заказать справку
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((r) => (
            <div
              key={r.id}
              className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3"
            >
              <div>
                <p className="text-sm font-extrabold text-[#182840]">{r.serviceName}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  № {r.requestNumber} · {new Date(r.createdAt).toLocaleDateString('ru-RU')}
                </p>
                {r.comment && <p className="text-xs text-slate-600 mt-1">{r.comment}</p>}
              </div>

              <StatusSteps status={r.status} />

              {r.status === 'REJECTED' && r.resultNote && (
                <p className="text-xs text-red-700 font-semibold">Причина: {r.resultNote}</p>
              )}

              {r.status === 'READY' && r.resultFileKey && (
                <a
                  href={`/api/files/${r.resultFileKey}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#182840] hover:bg-[#223654] px-4 text-sm font-bold text-white transition"
                >
                  <Download className="h-4 w-4" />
                  Открыть и скачать
                </a>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Order Form BottomSheet (mockup p. 8) */}
      <BottomSheet
        open={Boolean(activeTile)}
        title={activeTile?.title || ''}
        subtitle={activeTile?.subtitle}
        onClose={() => setActiveTile(null)}
      >
        {activeTile && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Язык документа</label>
              <div className="grid grid-cols-2 gap-2">
                {activeTile.langs.map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setDocLang(l)}
                    className={`min-h-[44px] rounded-xl border text-sm font-bold transition ${
                      docLang === l
                        ? 'border-[#C9511B] bg-orange-50 text-[#C9511B]'
                        : 'border-slate-200 bg-white text-[#182840]'
                    }`}
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Куда предъявить</label>
              <Input
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                placeholder="Например: ЦОН"
                className="min-h-[44px] text-base sm:text-sm"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-bold text-slate-700">Комментарий, необязательно</label>
              <Input
                value={extraComment}
                onChange={(e) => setExtraComment(e.target.value)}
                placeholder="Например: нужно 2 экземпляра"
                className="min-h-[44px] text-base sm:text-sm"
              />
            </div>

            <Button
              type="submit"
              disabled={submitting}
              className="min-h-[48px] w-full rounded-xl bg-[#182840] hover:bg-[#223654] text-sm font-bold text-white"
            >
              {submitting ? 'Отправка...' : 'Подать заявку'}
            </Button>
          </form>
        )}
      </BottomSheet>
    </div>
  );
}
