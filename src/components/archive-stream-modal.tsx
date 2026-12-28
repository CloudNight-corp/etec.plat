'use client';

import {
  AlertTriangle,
  Archive,
  ArrowRightLeft,
  CheckCircle2,
  GitMerge,
  X,
} from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface MergeCandidate {
  streamId: string;
  subjectName: string;
  teacherName: string;
  hoursTotal: number;
  subgroup: number;
  gradesCount: number;
  schedulesCount: number;
  statementsCount: number;
  statementNumbers: string[];
  isStrongMatch: boolean;
}

interface StreamInspection {
  streamId: string;
  groupName: string;
  semester: number;
  subjectName: string;
  teacherName: string;
  hoursTotal: number;
  counts: {
    grades: number;
    assignments: number;
    umkMaterials: number;
    schedules: number;
    approvedStatements: number;
    submittedStatements: number;
    nonEmptyDraftStatements: number;
    emptyDraftStatements: number;
  };
  approvedStatementNumbers: string[];
  canMoveSemester: boolean;
  recommendation: 'CAN_ARCHIVE' | 'MUST_MERGE' | 'BLOCKED_NO_TARGET';
  explanation: string;
  mergeCandidates: MergeCandidate[];
}

/**
 * Block Б-43: «Убрать в архив с проверкой связей»
 * Reusable portal modal (zero window.confirm) supporting:
 * - Single & bulk archive with full relation preview
 * - «Объединить с…» when lessons/grades/statements exist
 * - «Перенести в другой семестр» when empty
 */
export function ArchiveStreamModal({
  streamIds,
  onClose,
  onCompleted,
}: {
  streamIds: string[];
  onClose: () => void;
  onCompleted: (message: string) => void;
}) {
  const [items, setItems] = React.useState<StreamInspection[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reason, setReason] = React.useState('');
  const [selectedMergeTarget, setSelectedMergeTarget] = React.useState<string>('');

  const key = streamIds.join(',');

  React.useEffect(() => {
    if (!key) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetch(`/api/admin/archive-stream?streamIds=${encodeURIComponent(key)}`, {
      cache: 'no-store',
    })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j })))
      .then(({ ok, j }) => {
        if (!active) return;
        if (!ok) {
          setError(j.error || 'Не удалось проверить связи предмета.');
        } else {
          const list = (j.items || []) as StreamInspection[];
          setItems(list);
          if (list.length === 1 && list[0].mergeCandidates.length > 0) {
            setSelectedMergeTarget(list[0].mergeCandidates[0].streamId);
          }
        }
      })
      .catch(() => {
        if (active) setError('Ошибка сети при проверке связей.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [key]);

  React.useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function runAction(payload: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/archive-stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const j = await res.json();
      if (!res.ok) {
        const extra = [
          ...(Array.isArray(j.gradeConflicts) ? j.gradeConflicts.slice(0, 3) : []),
          ...(Array.isArray(j.schedConflicts) ? j.schedConflicts.slice(0, 3) : []),
          ...(Array.isArray(j.stmtConflicts) ? j.stmtConflicts.slice(0, 3) : []),
        ];
        setError(extra.length > 0 ? `${j.error} (${extra.join('; ')})` : j.error || 'Ошибка операции.');
        return;
      }
      onCompleted(j.message || 'Готово.');
      onClose();
    } catch {
      setError('Ошибка сети.');
    } finally {
      setBusy(false);
    }
  }

  if (typeof document === 'undefined' || streamIds.length === 0) return null;

  const isSingle = items.length === 1;
  const single = isSingle ? items[0] : null;
  const allCanArchive = items.length > 0 && items.every((i) => i.recommendation === 'CAN_ARCHIVE');

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl max-h-[90vh] flex flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-[#1B2A41] flex items-center gap-2">
              <Archive className="h-4 w-4 text-[#C9511B]" />
              {streamIds.length > 1
                ? `Убрать предметы в архив (${streamIds.length})`
                : 'Убрать предмет в архив'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Ничего не удаляется из базы: предмет уйдёт в «Убранные», оценки и ведомости защищены.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="h-8 w-8 inline-flex items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {loading && <p className="text-slate-500 py-4 text-center">Проверяем связи предмета...</p>}
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-red-900 font-semibold">
              {error}
            </div>
          )}

          {!loading && items.length > 0 && (
            <>
              <div className="space-y-2">
                {items.map((item) => (
                  <div
                    key={item.streamId}
                    className={`rounded-xl border p-3.5 space-y-1.5 ${
                      item.recommendation === 'CAN_ARCHIVE'
                        ? 'border-emerald-200 bg-emerald-50/50'
                        : 'border-amber-300 bg-amber-50/70'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-extrabold text-[#1B2A41] text-sm">{item.subjectName}</p>
                        <p className="text-slate-600">
                          {item.groupName} · {item.semester} семестр · {item.hoursTotal} ч ·{' '}
                          {item.teacherName}
                        </p>
                      </div>
                      {item.recommendation === 'CAN_ARCHIVE' ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px] text-slate-700 pt-1">
                      <span>Журнал: <strong>{item.counts.grades}</strong></span>
                      <span>Ведомости утв./сданы: <strong>{item.counts.approvedStatements + item.counts.submittedStatements}</strong></span>
                      <span>Расписание: <strong>{item.counts.schedules}</strong></span>
                      <span>Задания/УМКД: <strong>{item.counts.assignments + item.counts.umkMaterials}</strong></span>
                    </div>
                    <p
                      className={`text-[11px] font-semibold pt-0.5 ${
                        item.recommendation === 'CAN_ARCHIVE' ? 'text-emerald-900' : 'text-amber-950'
                      }`}
                    >
                      {item.explanation}
                    </p>
                  </div>
                ))}
              </div>

              {/* Merge selector when single item has merge candidates */}
              {single && single.mergeCandidates.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2">
                  <p className="font-extrabold text-[#1B2A41] flex items-center gap-1.5">
                    <GitMerge className="h-3.5 w-3.5 text-[#C9511B]" />
                    Объединить с основной записью группы {single.groupName}:
                  </p>
                  <select
                    value={selectedMergeTarget}
                    onChange={(e) => setSelectedMergeTarget(e.target.value)}
                    className="h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs font-semibold"
                  >
                    {single.mergeCandidates.map((c) => (
                      <option key={c.streamId} value={c.streamId}>
                        {c.isStrongMatch ? '★ ' : ''}
                        {c.subjectName} — {c.teacherName} ({c.hoursTotal} ч
                        {c.statementsCount > 0 ? `, ведомостей: ${c.statementsCount}` : ''})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="space-y-1">
                <label className="font-bold text-slate-700">Причина (запишется в историю)</label>
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Например: лишний дубль после импорта"
                  className="h-9 text-xs bg-white"
                />
              </div>
            </>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-end gap-2">
          <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={busy}>
            Отмена
          </Button>
          {single && single.canMoveSemester && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || loading}
              onClick={() =>
                void runAction({
                  action: 'MOVE_SEMESTER',
                  streamId: single.streamId,
                  targetSemester: single.semester === 1 ? 2 : 1,
                  reason: reason || 'Перенос в другой семестр',
                })
              }
            >
              <ArrowRightLeft className="h-3.5 w-3.5 mr-1" />
              Перенести в {single.semester === 1 ? 2 : 1} семестр
            </Button>
          )}
          {single && single.mergeCandidates.length > 0 && selectedMergeTarget && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-[#1B2A41] text-[#1B2A41]"
              disabled={busy || loading}
              onClick={() =>
                void runAction({
                  action: 'MERGE_AND_ARCHIVE',
                  duplicateStreamId: single.streamId,
                  primaryStreamId: selectedMergeTarget,
                  reason: reason || 'Объединение дублей (Б-43)',
                })
              }
            >
              <GitMerge className="h-3.5 w-3.5 mr-1" />
              Объединить и убрать лишнюю
            </Button>
          )}
          {allCanArchive && (
            <Button
              type="button"
              size="sm"
              className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
              disabled={busy || loading}
              onClick={() =>
                void runAction({
                  action: 'ARCHIVE_STREAMS',
                  streamIds: items.map((i) => i.streamId),
                  reason: reason || 'Убрано в архив (Б-43)',
                })
              }
            >
              <Archive className="h-3.5 w-3.5 mr-1" />
              Убрать в архив ({items.length})
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
