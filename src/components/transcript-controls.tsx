'use client';

import { Download, Send } from 'lucide-react';
import { useRouter } from 'next/navigation';
import * as React from 'react';
import {
  SearchableStudentOption,
  StudentSearchPicker,
} from '@/components/student-search-picker';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export function RegistrarTranscriptPicker({
  students,
  selectedId,
}: {
  students: SearchableStudentOption[];
  selectedId: string;
}) {
  const router = useRouter();
  return (
    <StudentSearchPicker
      students={students}
      value={selectedId}
      onChange={(id) => {
        router.push(`/transcript?studentId=${encodeURIComponent(id)}`);
      }}
      placeholder="Поиск студента по ФИО или ИИН..."
      className="max-w-2xl"
    />
  );
}

/**
 * TZ Section 5.6:
 * Student requests Transcript PDF via ЦОО with period (semester / year / full) and language (RU / KK / EN).
 */
export function StudentTranscriptPdfRequest() {
  const [open, setOpen] = React.useState(false);
  const [period, setPeriod] = React.useState('Весь период обучения');
  const [lang, setLang] = React.useState<'RU' | 'KK' | 'EN'>('RU');
  const [submitting, setSubmitting] = React.useState(false);
  const [doneMsg, setDoneMsg] = React.useState('');

  async function submitRequest(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setDoneMsg('');
    try {
      const res = await fetch('/api/services', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: 'Академические документы',
          serviceName: `Официальный академический транскрипт (${lang})`,
          comment: `Период: ${period}; Язык документа: ${lang}`,
        }),
      });
      if (res.ok) {
        setDoneMsg(
          'Заявка на PDF-транскрипт отправлена офис-регистратору в ЦОО. Готовый файл появится в разделе «Справки (ЦОО)».'
        );
        setOpen(false);
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-2">
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        <Download className="h-3.5 w-3.5" />
        Запросить PDF
      </Button>
      {doneMsg && (
        <p className="text-xs font-semibold text-emerald-700 max-w-md">{doneMsg}</p>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Запросить официальный транскрипт (PDF)</DialogTitle>
          </DialogHeader>
          <form onSubmit={submitRequest} className="space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600">Период</label>
              <select
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm"
              >
                <option value="Текущий семестр">Текущий семестр</option>
                <option value="Учебный год 2026–2027">Учебный год 2026–2027</option>
                <option value="Весь период обучения">Весь период обучения</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-600">Язык документа</label>
              <div className="grid grid-cols-3 gap-2">
                {(['RU', 'KK', 'EN'] as const).map((l) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLang(l)}
                    className={`rounded-md border py-2 text-xs font-bold transition ${
                      lang === l
                        ? 'border-[#182840] bg-[#182840] text-white'
                        : 'border-slate-200 bg-white text-[#182840]'
                    }`}
                  >
                    {l === 'RU' ? 'Русский' : l === 'KK' ? 'Қазақша' : 'English'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Отмена
              </Button>
              <Button type="submit" disabled={submitting}>
                <Send className="h-3.5 w-3.5" />
                {submitting ? 'Отправка...' : 'Отправить в ЦОО'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
