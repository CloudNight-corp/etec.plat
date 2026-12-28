'use client';

import { ArrowLeft, ChevronDown, Download } from 'lucide-react';
import Link from 'next/link';
import * as React from 'react';
import { BottomSheet } from '@/components/ui/bottom-sheet';
import { ScoreRing } from '@/components/ui/score-ring';

export interface MobileTranscriptRow {
  id: string;
  academicYear: string;
  semester: number;
  name: string;
  credits: number;
  isPractice?: boolean;
  isElective?: boolean;
  teacherName?: string;
  finalScore: number | null;
  letter: string | null;
  gpa: number | null;
  traditional: string | null;
}

function maskIin(iin: string): string {
  const digits = String(iin || '').replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `•••• ${digits.slice(-4)}`;
}

/**
 * Stage 2.1 Mobile Transcript View matching makety-etecspace.pdf pages 5–6.
 */
export function StudentTranscriptMobile({
  fullName,
  groupName,
  course,
  iin,
  specialtyText,
  cumulativeGpa,
  earnedCredits,
  plannedCredits,
  rows,
  pdfRequestHref,
}: {
  fullName: string;
  groupName: string;
  course: number;
  iin: string;
  specialtyText: string;
  cumulativeGpa: number;
  earnedCredits: number;
  plannedCredits: number;
  rows: MobileTranscriptRow[];
  pdfRequestHref?: string;
}) {
  const disciplines = React.useMemo(
    () => rows.filter((r) => !r.isPractice && !r.isElective),
    [rows]
  );
  const practices = React.useMemo(() => rows.filter((r) => r.isPractice), [rows]);
  const electives = React.useMemo(() => rows.filter((r) => r.isElective), [rows]);

  const tabs = React.useMemo(() => {
    const t: Array<{ key: 'DISCIPLINES' | 'PRACTICE' | 'ELECTIVE'; label: string; items: MobileTranscriptRow[] }> = [
      { key: 'DISCIPLINES', label: 'Дисциплины', items: disciplines },
    ];
    if (practices.length > 0) t.push({ key: 'PRACTICE', label: 'Практика', items: practices });
    if (electives.length > 0) t.push({ key: 'ELECTIVE', label: 'Факультативы', items: electives });
    return t;
  }, [disciplines, practices, electives]);

  const [activeTab, setActiveTab] = React.useState<'DISCIPLINES' | 'PRACTICE' | 'ELECTIVE'>('DISCIPLINES');
  const [showSpecialty, setShowSpecialty] = React.useState(false);
  const [expandedUpcoming, setExpandedUpcoming] = React.useState<Record<string, boolean>>({});
  const [selectedRow, setSelectedRow] = React.useState<MobileTranscriptRow | null>(null);

  const currentItems = tabs.find((t) => t.key === activeTab)?.items || disciplines;

  // Group by semester
  const bySemester = React.useMemo(() => {
    const map = new Map<string, { semester: number; academicYear: string; items: MobileTranscriptRow[] }>();
    for (const r of currentItems) {
      const k = `${r.academicYear}|${r.semester}`;
      if (!map.has(k)) map.set(k, { semester: r.semester, academicYear: r.academicYear, items: [] });
      map.get(k)!.items.push(r);
    }
    return Array.from(map.values()).sort(
      (a, b) => a.academicYear.localeCompare(b.academicYear) || a.semester - b.semester
    );
  }, [currentItems]);

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <Link
          href="/dashboard"
          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#182840] hover:bg-slate-100"
          aria-label="Назад"
        >
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="text-lg font-extrabold text-[#182840]">Транскрипт</h1>
        {pdfRequestHref ? (
          <Link
            href={pdfRequestHref}
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-[#182840] hover:bg-slate-100"
            aria-label="Запросить PDF"
          >
            <Download className="h-5 w-5" />
          </Link>
        ) : (
          <div className="w-[44px]" />
        )}
      </div>

      {/* TabChips */}
      {tabs.length > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`min-h-[44px] shrink-0 rounded-full px-4 text-xs font-bold transition ${
                activeTab === t.key
                  ? 'bg-[#C9511B] text-white'
                  : 'border border-slate-200 bg-white text-[#182840]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* Student Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-xs">
        <div>
          <p className="text-base font-extrabold text-[#182840]">{fullName}</p>
          <p className="text-xs text-slate-500 mt-0.5">
            {groupName} · {course} курс · ИИН {maskIin(iin)}
          </p>
          <button
            type="button"
            onClick={() => setShowSpecialty((v) => !v)}
            className="mt-1 text-[11px] font-semibold text-[#C9511B]"
          >
            {showSpecialty ? 'Скрыть специальность' : 'Показать специальность'}
          </button>
          {showSpecialty && (
            <p className="mt-1 text-xs text-slate-600">{specialtyText}</p>
          )}
        </div>
        <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100">
          <div>
            <p className="text-[11px] text-slate-500">GPA</p>
            <p className="text-2xl font-extrabold text-[#C9511B] tabular-nums">
              {cumulativeGpa > 0 ? cumulativeGpa.toFixed(2) : '—'}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">Освоено</p>
            <p className="text-2xl font-extrabold text-[#182840] tabular-nums">{earnedCredits}</p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500">По плану</p>
            <p className="text-2xl font-extrabold text-[#182840] tabular-nums">{plannedCredits}</p>
          </div>
        </div>
      </div>

      {/* Semester Sections */}
      {bySemester.map((sec) => {
        const key = `${sec.academicYear}|${sec.semester}`;
        const graded = sec.items.filter((i) => i.finalScore !== null);
        const isUpcoming = graded.length === 0;
        const semCredits = sec.items.reduce((a, b) => a + b.credits, 0);
        const semGpa =
          graded.length > 0
            ? graded.reduce((a, b) => a + (b.gpa || 0) * b.credits, 0) /
              Math.max(1, graded.reduce((a, b) => a + b.credits, 0))
            : null;
        const isOpen = !isUpcoming || Boolean(expandedUpcoming[key]);

        return (
          <div key={key} className="space-y-2.5">
            {isUpcoming ? (
              <button
                type="button"
                onClick={() =>
                  setExpandedUpcoming((prev) => ({ ...prev, [key]: !prev[key] }))
                }
                className="w-full min-h-[52px] rounded-2xl border border-slate-200 bg-white px-4 py-3 flex items-center justify-between text-left"
              >
                <div>
                  <p className="text-sm font-extrabold text-[#182840]">{sec.semester} семестр</p>
                  <p className="text-xs text-slate-500">
                    Предстоит {sec.items.length} предметов, {semCredits} кредитов
                  </p>
                </div>
                <ChevronDown
                  className={`h-5 w-5 text-slate-400 transition-transform ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            ) : (
              <div className="flex items-center justify-between px-1">
                <p className="text-sm font-extrabold text-[#182840]">{sec.semester} семестр</p>
                {semGpa !== null && (
                  <span className="text-xs font-bold text-slate-500 tabular-nums">
                    GPA {semGpa.toFixed(2)}
                  </span>
                )}
              </div>
            )}

            {isOpen && (
              <div className="space-y-2.5">
                {sec.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedRow(item)}
                    className="w-full rounded-2xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3 text-left active:bg-slate-50"
                  >
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-bold text-[#182840] line-clamp-2 leading-snug">
                        {item.name}
                      </p>
                      <p className="text-xs text-slate-500">Кредиты: {item.credits}</p>
                      <p className="text-xs font-semibold text-slate-600">
                        {item.finalScore !== null
                          ? `${item.letter || '—'} · ${item.traditional || ''}`
                          : 'Оценки пока нет'}
                      </p>
                    </div>
                    <ScoreRing score={item.finalScore} />
                  </button>
                ))}
              </div>
            )}
          </div>
        );
      })}

      {/* Subject Details BottomSheet */}
      <BottomSheet
        open={Boolean(selectedRow)}
        title={selectedRow?.name || ''}
        subtitle={
          selectedRow ? `${selectedRow.academicYear} · ${selectedRow.semester} семестр` : undefined
        }
        onClose={() => setSelectedRow(null)}
      >
        {selectedRow && (
          <div className="space-y-3 text-sm">
            <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3.5">
              <div>
                <p className="text-xs text-slate-500">Итоговая оценка</p>
                <p className="text-base font-extrabold text-[#182840] mt-0.5">
                  {selectedRow.finalScore !== null
                    ? `${selectedRow.letter || '—'} · ${selectedRow.traditional || ''}`
                    : 'Оценки пока нет'}
                </p>
                {selectedRow.gpa !== null && (
                  <p className="text-xs font-semibold text-[#C9511B] mt-0.5">
                    GPA: {selectedRow.gpa.toFixed(2)}
                  </p>
                )}
              </div>
              <ScoreRing score={selectedRow.finalScore} size={60} />
            </div>
            <div className="space-y-1.5 text-xs text-slate-700">
              <p>
                <span className="text-slate-500">Кредиты:</span>{' '}
                <strong>{selectedRow.credits}</strong>
              </p>
              {selectedRow.teacherName && (
                <p>
                  <span className="text-slate-500">Преподаватель:</span>{' '}
                  <strong>{selectedRow.teacherName}</strong>
                </p>
              )}
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
