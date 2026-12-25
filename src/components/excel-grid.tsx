'use client';

import {
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Loader2,
  Redo2,
  Save,
  Undo2,
  X,
} from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import {
  type CellChange,
  type CellCoord,
  type CellRange,
  computeDoubleClickFillEndRow,
  computeFillHandleChanges,
  computePastePlan,
  findNextEditableCell,
  normalizeRange,
  parseClipboardTsv,
  parseExcelCellInput,
  type ScoreValidationOptions,
  serializeRangeToTsv,
} from '@/lib/excel-grid-utils';

export type GridEditSource = 'input' | 'fill' | 'paste' | 'clear' | 'undo' | 'redo';

export type GridSaveStatus =
  | { state: 'idle' }
  | { state: 'dirty'; count?: number }
  | { state: 'saving' }
  | { state: 'saved'; at: string }
  | { state: 'error'; message?: string };

export interface ExcelGridColumn<TRow> {
  key: string;
  label: React.ReactNode;
  ariaLabel: string;
  /** Tooltip / subtitle in column header */
  title?: string;
  widthClass?: string;
  align?: 'left' | 'center' | 'right';
  stickyLeft?: boolean;
  stickyLeftClass?: string;
  editable?: boolean | ((row: TRow, rowIndex: number) => boolean);
  validation?: ScoreValidationOptions;
  /** Raw editable string value for inputs/fill/paste */
  getValue: (row: TRow, rowIndex: number) => string;
  /** Optional formatted display when not actively editing */
  renderDisplay?: (row: TRow, rowIndex: number) => React.ReactNode;
  /** Optional custom cell background/text class */
  cellClassName?: (row: TRow, rowIndex: number) => string;
}

export interface ExcelGridBatchChange {
  rowId: string;
  rowIndex: number;
  colKey: string;
  prevValue: string;
  nextValue: string;
}

export interface ExcelGridProps<TRow extends { id: string }> {
  rows: TRow[];
  columns: Array<ExcelGridColumn<TRow>>;
  /** Optional divider rendered before specific row indices (e.g. Distance Learning ДО split) */
  renderRowPrefix?: (row: TRow, rowIndex: number) => React.ReactNode;
  /** Optional row class override */
  rowClassName?: (row: TRow, rowIndex: number) => string;
  /** Human-readable student/entity name per row for ARIA announcements */
  getRowLabel: (row: TRow, rowIndex: number) => string;
  /** Called whenever one or more cells change (input, fill, paste, clear, undo/redo) */
  onBatchChange: (changes: ExcelGridBatchChange[], source: GridEditSource) => void;
  /** Optional save handler triggered by Ctrl/Cmd+S or retry button */
  onSave?: () => void;
  saveStatus?: GridSaveStatus;
  readOnly?: boolean;
  maxHeightClass?: string;
  /** Optional extra toolbar elements rendered on the left */
  toolbarLeft?: React.ReactNode;
  /** Optional invalid cell map controlled externally or merged with internal validation errors */
  onInvalidCountChange?: (count: number) => void;
}

interface HistoryEntry {
  changes: Array<{ rowId: string; colKey: string; prevValue: string; nextValue: string }>;
}

const SHORTCUTS_LIST: Array<{ keys: string; desc: string }> = [
  { keys: 'Стрелки / Tab / Enter', desc: 'Переход по доступным ячейкам' },
  { keys: 'F2 / Двойной клик', desc: 'Правка текущего значения в ячейке' },
  { keys: 'Esc', desc: 'Отменить правку ячейки' },
  { keys: 'Delete / Backspace', desc: 'Очистить выделенные ячейки' },
  { keys: 'Shift + Стрелки / Мышь', desc: 'Выделить несколько ячеек' },
  { keys: 'Квадратик в углу', desc: 'Протянуть значение (без увеличения числа)' },
  { keys: 'Двойной клик по квадратику', desc: 'Заполнить вниз до первой заполненной' },
  { keys: 'Ctrl/Cmd + C / V / X', desc: 'Копировать / Вставить из Excel / Вырезать' },
  { keys: 'Ctrl/Cmd + D', desc: 'Заполнить вниз по выделению' },
  { keys: 'Ctrl/Cmd + Z / Shift+Z', desc: 'Отменить / Вернуть действие' },
  { keys: 'Ctrl/Cmd + S', desc: 'Сохранить ведомость' },
];

export function ExcelGrid<TRow extends { id: string }>({
  rows,
  columns,
  renderRowPrefix,
  rowClassName,
  getRowLabel,
  onBatchChange,
  onSave,
  saveStatus,
  readOnly = false,
  maxHeightClass = 'max-h-[70vh]',
  toolbarLeft,
  onInvalidCountChange,
}: ExcelGridProps<TRow>) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const [anchor, setAnchor] = React.useState<CellCoord | null>(null);
  const [focusCell, setFocusCell] = React.useState<CellCoord | null>(null);
  const [editing, setEditing] = React.useState<{
    coord: CellCoord;
    draft: string;
    initialValue: string;
  } | null>(null);

  // Mouse selection drag state
  const [selectingDrag, setSelectingDrag] = React.useState(false);

  // Fill handle drag state
  const [fillDrag, setFillDrag] = React.useState<{
    source: CellRange;
    current: CellCoord;
    mouseX: number;
    mouseY: number;
  } | null>(null);

  // Confirm overwrite modal when fill touches existing scores
  const [pendingFillConfirm, setPendingFillConfirm] = React.useState<{
    changes: CellChange[];
    overwrittenCount: number;
    targetRange: CellRange;
  } | null>(null);

  // Cell validation errors: key = `${rowId}:${colKey}` -> error string
  const [cellErrors, setCellErrors] = React.useState<Record<string, string>>({});
  const [banner, setBanner] = React.useState<{
    tone: 'info' | 'warn' | 'error';
    text: string;
  } | null>(null);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = React.useState<HistoryEntry[]>([]);
  const [redoStack, setRedoStack] = React.useState<HistoryEntry[]>([]);

  // Help popover
  const [helpOpen, setHelpOpen] = React.useState(false);

  React.useEffect(() => {
    onInvalidCountChange?.(Object.keys(cellErrors).length);
  }, [cellErrors, onInvalidCountChange]);

  const isCellEditable = React.useCallback(
    (r: number, c: number): boolean => {
      if (readOnly) return false;
      const row = rows[r];
      const col = columns[c];
      if (!row || !col) return false;
      if (typeof col.editable === 'function') return col.editable(row, r);
      return Boolean(col.editable);
    },
    [readOnly, rows, columns]
  );

  const getCellValue = React.useCallback(
    (r: number, c: number): string => {
      const row = rows[r];
      const col = columns[c];
      if (!row || !col) return '';
      return col.getValue(row, r) ?? '';
    },
    [rows, columns]
  );

  const validateCell = React.useCallback(
    (r: number, c: number, raw: string) => {
      const col = columns[c];
      return parseExcelCellInput(raw, col?.validation || { min: 0, max: 100, allowDecimal: false });
    },
    [columns]
  );

  const selection: CellRange | null = React.useMemo(() => {
    if (!anchor || !focusCell) return null;
    return normalizeRange(anchor, focusCell);
  }, [anchor, focusCell]);

  const fillPreviewRange: CellRange | null = React.useMemo(() => {
    if (!fillDrag) return null;
    const { source, current } = fillDrag;
    // Lock drag to vertical OR horizontal axis (whichever distance is larger, just like Excel!)
    const dr =
      current.r > source.r2
        ? current.r - source.r2
        : current.r < source.r1
        ? source.r1 - current.r
        : 0;
    const dc =
      current.c > source.c2
        ? current.c - source.c2
        : current.c < source.c1
        ? source.c1 - current.c
        : 0;

    if (dr >= dc) {
      return {
        r1: Math.min(source.r1, current.r),
        r2: Math.max(source.r2, current.r),
        c1: source.c1,
        c2: source.c2,
      };
    }
    return {
      r1: source.r1,
      r2: source.r2,
      c1: Math.min(source.c1, current.c),
      c2: Math.max(source.c2, current.c),
    };
  }, [fillDrag]);

  const commitBatchChanges = React.useCallback(
    (
      rawChanges: CellChange[],
      source: GridEditSource,
      pushHistory = true
    ) => {
      if (rawChanges.length === 0) return;

      const batch: ExcelGridBatchChange[] = [];
      const historyItems: HistoryEntry['changes'] = [];
      const clearedErrorKeys: string[] = [];

      for (const ch of rawChanges) {
        const row = rows[ch.r];
        const col = columns[ch.c];
        if (!row || !col) continue;
        batch.push({
          rowId: row.id,
          rowIndex: ch.r,
          colKey: col.key,
          prevValue: ch.prevValue,
          nextValue: ch.nextValue,
        });
        historyItems.push({
          rowId: row.id,
          colKey: col.key,
          prevValue: ch.prevValue,
          nextValue: ch.nextValue,
        });
        clearedErrorKeys.push(`${row.id}:${col.key}`);
      }

      if (batch.length === 0) return;

      setCellErrors((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const k of clearedErrorKeys) {
          if (k in next) {
            delete next[k];
            changed = true;
          }
        }
        return changed ? next : prev;
      });

      if (pushHistory) {
        setUndoStack((prev) => [...prev.slice(-49), { changes: historyItems }]);
        setRedoStack([]);
      }

      onBatchChange(batch, source);
    },
    [rows, columns, onBatchChange]
  );

  const performUndo = React.useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      const batch: ExcelGridBatchChange[] = [];
      for (const item of last.changes) {
        const rowIndex = rows.findIndex((r) => r.id === item.rowId);
        if (rowIndex === -1) continue;
        batch.push({
          rowId: item.rowId,
          rowIndex,
          colKey: item.colKey,
          prevValue: item.nextValue,
          nextValue: item.prevValue,
        });
      }
      if (batch.length > 0) {
        onBatchChange(batch, 'undo');
        setRedoStack((r) => [...r, last]);
      }
      return prev.slice(0, -1);
    });
  }, [rows, onBatchChange]);

  const performRedo = React.useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      const batch: ExcelGridBatchChange[] = [];
      for (const item of last.changes) {
        const rowIndex = rows.findIndex((r) => r.id === item.rowId);
        if (rowIndex === -1) continue;
        batch.push({
          rowId: item.rowId,
          rowIndex,
          colKey: item.colKey,
          prevValue: item.prevValue,
          nextValue: item.nextValue,
        });
      }
      if (batch.length > 0) {
        onBatchChange(batch, 'redo');
        setUndoStack((u) => [...u, last]);
      }
      return prev.slice(0, -1);
    });
  }, [rows, onBatchChange]);

  const commitEditing = React.useCallback((): boolean => {
    if (!editing) return true;
    const { coord, draft, initialValue } = editing;
    const row = rows[coord.r];
    const col = columns[coord.c];
    if (!row || !col) {
      setEditing(null);
      return true;
    }

    const parsed = validateCell(coord.r, coord.c, draft);
    const errKey = `${row.id}:${col.key}`;

    if (!parsed.ok) {
      setCellErrors((prev) => ({
        ...prev,
        [errKey]: parsed.error || 'Неверное значение',
      }));
      setBanner({
        tone: 'error',
        text: `${getRowLabel(row, coord.r)} (${col.ariaLabel}): ${parsed.error || 'Неверное значение'}`,
      });
      setEditing(null);
      return false;
    }

    setCellErrors((prev) => {
      if (!(errKey in prev)) return prev;
      const next = { ...prev };
      delete next[errKey];
      return next;
    });

    if (parsed.normalized !== initialValue) {
      commitBatchChanges(
        [{ r: coord.r, c: coord.c, prevValue: initialValue, nextValue: parsed.normalized }],
        'input',
        true
      );
    }
    setEditing(null);
    return true;
  }, [editing, rows, columns, validateCell, getRowLabel, commitBatchChanges]);

  const startEditing = React.useCallback(
    (coord: CellCoord, initialDraft?: string) => {
      if (!isCellEditable(coord.r, coord.c)) return;
      const currentVal = getCellValue(coord.r, coord.c);
      setEditing({
        coord,
        draft: initialDraft !== undefined ? initialDraft : currentVal,
        initialValue: currentVal,
      });
      requestAnimationFrame(() => {
        if (inputRef.current) {
          inputRef.current.focus();
          if (initialDraft === undefined) {
            inputRef.current.select();
          } else {
            const len = initialDraft.length;
            inputRef.current.setSelectionRange(len, len);
          }
        }
      });
    },
    [isCellEditable, getCellValue]
  );

  // Trigger fill apply (or ask confirmation if overwriting filled cells)
  const triggerFillRange = React.useCallback(
    (sourceRange: CellRange, targetRange: CellRange) => {
      const { changes, overwrittenCount } = computeFillHandleChanges({
        sourceRange,
        targetRange,
        getCellValue,
        isEditable: isCellEditable,
      });
      if (changes.length === 0) return;

      if (overwrittenCount > 0) {
        setPendingFillConfirm({ changes, overwrittenCount, targetRange });
        return;
      }

      commitBatchChanges(changes, 'fill', true);
      setAnchor({ r: targetRange.r1, c: targetRange.c1 });
      setFocusCell({ r: targetRange.r2, c: targetRange.c2 });
      setBanner({
        tone: 'info',
        text: `Заполнено ячеек: ${changes.length}. Нажмите Ctrl+Z, чтобы отменить.`,
      });
    },
    [getCellValue, isCellEditable, commitBatchChanges]
  );

  // Double-click on fill handle
  const handleFillHandleDoubleClick = React.useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!selection) return;
      const endRow = computeDoubleClickFillEndRow({
        sourceRange: selection,
        rowCount: rows.length,
        getCellValue,
        isEditable: isCellEditable,
      });
      if (endRow <= selection.r2) return;
      triggerFillRange(selection, {
        r1: selection.r1,
        c1: selection.c1,
        r2: endRow,
        c2: selection.c2,
      });
    },
    [selection, rows.length, getCellValue, isCellEditable, triggerFillRange]
  );

  // Mouse-up listener for selection drag & fill drag + auto-scroll near edges
  React.useEffect(() => {
    if (!selectingDrag && !fillDrag) return;

    function handleMouseMove(e: MouseEvent) {
      if (fillDrag) {
        setFillDrag((prev) => (prev ? { ...prev, mouseX: e.clientX, mouseY: e.clientY } : null));
      }
      // Auto-scroll container near edges
      const el = containerRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        const edge = 36;
        if (e.clientY > rect.bottom - edge) el.scrollTop += 16;
        else if (e.clientY < rect.top + edge) el.scrollTop -= 16;
        if (e.clientX > rect.right - edge) el.scrollLeft += 16;
        else if (e.clientX < rect.left + edge) el.scrollLeft -= 16;
      }
    }

    function handleMouseUp() {
      if (selectingDrag) setSelectingDrag(false);
      if (fillDrag && fillPreviewRange) {
        triggerFillRange(fillDrag.source, fillPreviewRange);
        setFillDrag(null);
      } else if (fillDrag) {
        setFillDrag(null);
      }
    }

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [selectingDrag, fillDrag, fillPreviewRange, triggerFillRange]);

  // Clipboard Copy / Cut / Paste handlers
  const handleCopy = React.useCallback(
    async (isCut = false) => {
      if (!selection) return;
      const tsv = serializeRangeToTsv(selection, (r, c) => getCellValue(r, c));
      try {
        await navigator.clipboard.writeText(tsv);
      } catch {
        // Fallback textarea copy
        const ta = document.createElement('textarea');
        ta.value = tsv;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      if (isCut && !readOnly) {
        const clears: CellChange[] = [];
        for (let r = selection.r1; r <= selection.r2; r++) {
          for (let c = selection.c1; c <= selection.c2; c++) {
            if (!isCellEditable(r, c)) continue;
            const prev = getCellValue(r, c);
            if (prev !== '') clears.push({ r, c, prevValue: prev, nextValue: '' });
          }
        }
        commitBatchChanges(clears, 'clear', true);
      }
    },
    [selection, getCellValue, readOnly, isCellEditable, commitBatchChanges]
  );

  const handlePasteText = React.useCallback(
    (rawText: string) => {
      if (readOnly || !selection) return;
      const matrix = parseClipboardTsv(rawText);
      if (matrix.length === 0) return;

      const plan = computePastePlan({
        selection,
        pastedMatrix: matrix,
        rowCount: rows.length,
        colCount: columns.length,
        getCellValue,
        isEditable: isCellEditable,
        validateCell,
      });

      if (plan.validChanges.length > 0) {
        commitBatchChanges(plan.validChanges, 'paste', true);
      }

      if (plan.invalidCells.length > 0) {
        setCellErrors((prev) => {
          const next = { ...prev };
          for (const inv of plan.invalidCells) {
            const row = rows[inv.r];
            const col = columns[inv.c];
            if (row && col) {
              next[`${row.id}:${col.key}`] = `${inv.error} («${inv.rawValue}»)`;
            }
          }
          return next;
        });
      }

      const parts: string[] = [];
      if (plan.invalidCells.length > 0) {
        parts.push(`Вставлено ${plan.insertedCount}, с ошибкой ${plan.invalidCells.length}`);
      } else {
        parts.push(`Вставлено значений: ${plan.insertedCount}`);
      }
      if (plan.overflowRows > 0) {
        parts.push(`не вошло строк за концом списка: ${plan.overflowRows}`);
      }
      setBanner({
        tone: plan.invalidCells.length > 0 ? 'error' : plan.overflowRows > 0 ? 'warn' : 'info',
        text: parts.join(' · '),
      });
    },
    [readOnly, selection, rows, columns, getCellValue, isCellEditable, validateCell, commitBatchChanges]
  );

  const handleContainerKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const mod = e.ctrlKey || e.metaKey;

    // Ctrl/Cmd + S -> save
    if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (editing) commitEditing();
      onSave?.();
      return;
    }

    // Undo / Redo (when not typing inside text input)
    if (mod && e.key.toLowerCase() === 'z' && !editing) {
      e.preventDefault();
      if (e.shiftKey) performRedo();
      else performUndo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y' && !editing) {
      e.preventDefault();
      performRedo();
      return;
    }

    // Copy / Cut when not editing
    if (mod && e.key.toLowerCase() === 'c' && !editing) {
      e.preventDefault();
      void handleCopy(false);
      return;
    }
    if (mod && e.key.toLowerCase() === 'x' && !editing) {
      e.preventDefault();
      void handleCopy(true);
      return;
    }

    // Ctrl/Cmd + D -> fill down from top row of selection
    if (mod && e.key.toLowerCase() === 'd' && !editing && selection && selection.r2 > selection.r1) {
      e.preventDefault();
      triggerFillRange(
        { r1: selection.r1, c1: selection.c1, r2: selection.r1, c2: selection.c2 },
        selection
      );
      return;
    }

    // If editing inside cell input, handle Enter / Tab / Esc / ArrowUp / ArrowDown
    if (editing) {
      if (e.key === 'Escape') {
        e.preventDefault();
        setEditing(null);
        containerRef.current?.focus();
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const coord = editing.coord;
        commitEditing();
        const dr =
          e.key === 'Enter'
            ? e.shiftKey
              ? -1
              : 1
            : e.key === 'ArrowDown'
            ? 1
            : e.key === 'ArrowUp'
            ? -1
            : 0;
        const dc = e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : 0;
        const next = findNextEditableCell({
          from: coord,
          dr,
          dc,
          rowCount: rows.length,
          colCount: columns.length,
          isEditable: isCellEditable,
        });
        setAnchor(next);
        setFocusCell(next);
        containerRef.current?.focus();
      }
      // Left/Right inside editing move cursor naturally inside the input!
      return;
    }

    if (!anchor || !focusCell) return;

    // Arrow navigation & Shift+Arrow selection
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab', 'Enter'].includes(e.key)) {
      e.preventDefault();
      const dr =
        e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey)
          ? 1
          : e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)
          ? -1
          : 0;
      const dc =
        e.key === 'ArrowRight' || (e.key === 'Tab' && !e.shiftKey)
          ? 1
          : e.key === 'ArrowLeft' || (e.key === 'Tab' && e.shiftKey)
          ? -1
          : 0;

      if (e.shiftKey && e.key.startsWith('Arrow')) {
        const nextR = Math.max(0, Math.min(rows.length - 1, focusCell.r + dr));
        const nextC = Math.max(0, Math.min(columns.length - 1, focusCell.c + dc));
        setFocusCell({ r: nextR, c: nextC });
        return;
      }

      const next = findNextEditableCell({
        from: anchor,
        dr,
        dc,
        rowCount: rows.length,
        colCount: columns.length,
        isEditable: isCellEditable,
      });
      setAnchor(next);
      setFocusCell(next);
      return;
    }

    // F2 -> edit current value
    if (e.key === 'F2') {
      e.preventDefault();
      startEditing(anchor);
      return;
    }

    // Delete / Backspace -> clear selected editable cells
    if ((e.key === 'Delete' || e.key === 'Backspace') && selection && !readOnly) {
      e.preventDefault();
      const clears: CellChange[] = [];
      for (let r = selection.r1; r <= selection.r2; r++) {
        for (let c = selection.c1; c <= selection.c2; c++) {
          if (!isCellEditable(r, c)) continue;
          const prev = getCellValue(r, c);
          if (prev !== '') clears.push({ r, c, prevValue: prev, nextValue: '' });
        }
      }
      commitBatchChanges(clears, 'clear', true);
      return;
    }

    // Direct typing replaces cell value immediately (Excel behavior!)
    if (!mod && !e.altKey && e.key.length === 1 && isCellEditable(anchor.r, anchor.c)) {
      e.preventDefault();
      startEditing(anchor, e.key);
    }
  };

  // Tooltip for live fill dragging ("72, студентов: 8")
  const fillTooltipText = React.useMemo(() => {
    if (!fillDrag || !fillPreviewRange) return '';
    const sample = getCellValue(fillDrag.source.r1, fillDrag.source.c1) || 'пусто';
    const { changes } = computeFillHandleChanges({
      sourceRange: fillDrag.source,
      targetRange: fillPreviewRange,
      getCellValue,
      isEditable: isCellEditable,
    });
    const rowSet = new Set(changes.map((c) => c.r));
    return `${sample}, студентов: ${rowSet.size || changes.length}`;
  }, [fillDrag, fillPreviewRange, getCellValue, isCellEditable]);

  const invalidCount = Object.keys(cellErrors).length;

  return (
    <div className="space-y-2.5">
      {/* Compact Excel Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-[#F7F9FC] px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          {toolbarLeft}
          {!readOnly && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={performUndo}
                disabled={undoStack.length === 0}
                title="Отменить (Ctrl+Z)"
                className="inline-flex h-7 items-center gap-1 rounded border border-slate-200 bg-white px-2 text-[11px] font-semibold text-[#1B2A41] hover:bg-slate-50 disabled:opacity-40"
              >
                <Undo2 className="h-3.5 w-3.5" />
                Отменить
              </button>
              <button
                type="button"
                onClick={performRedo}
                disabled={redoStack.length === 0}
                title="Вернуть (Ctrl+Shift+Z)"
                className="inline-flex h-7 items-center gap-1 rounded border border-slate-200 bg-white px-2 text-[11px] font-semibold text-[#1B2A41] hover:bg-slate-50 disabled:opacity-40"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 relative">
          {invalidCount > 0 && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#FFDCDC] px-2 py-1 text-[11px] font-bold text-[#7F1D1D]">
              <AlertTriangle className="h-3.5 w-3.5" />
              Ошибок ввода: {invalidCount}
            </span>
          )}

          {saveStatus && saveStatus.state === 'dirty' && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#FFF0B8] px-2 py-1 text-[11px] font-bold text-[#78350F]">
              Есть несохранённые изменения
            </span>
          )}
          {saveStatus && saveStatus.state === 'saving' && (
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-200 px-2 py-1 text-[11px] font-bold text-[#1B2A41]">
              <Loader2 className="h-3 w-3 animate-spin" />
              Сохраняем...
            </span>
          )}
          {saveStatus && saveStatus.state === 'saved' && (
            <span className="inline-flex items-center gap-1 rounded-md bg-[#DCF7E6] px-2 py-1 text-[11px] font-bold text-[#14532D]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Сохранено в {saveStatus.at}
            </span>
          )}
          {saveStatus && saveStatus.state === 'error' && (
            <button
              type="button"
              onClick={onSave}
              className="inline-flex items-center gap-1 rounded-md bg-[#FFDCDC] px-2 py-1 text-[11px] font-bold text-[#7F1D1D] hover:bg-red-200"
            >
              <AlertTriangle className="h-3.5 w-3.5" />
              Не сохранено, повторить
            </button>
          )}

          {onSave && !readOnly && (
            <button
              type="button"
              onClick={() => {
                if (editing) commitEditing();
                onSave();
              }}
              className="inline-flex h-7 items-center gap-1 rounded bg-[#1B2A41] px-2.5 text-[11px] font-bold text-white hover:bg-[#243654]"
            >
              <Save className="h-3.5 w-3.5" />
              Ctrl+S
            </button>
          )}

          <button
            type="button"
            onClick={() => setHelpOpen((o) => !o)}
            aria-label="Подсказка по клавишам"
            title="Горячие клавиши как в Excel"
            className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-slate-300 bg-white text-[#1B2A41] hover:bg-slate-100 font-bold"
          >
            <HelpCircle className="h-4 w-4" />
          </button>

          {helpOpen && (
            <div className="absolute right-0 top-9 z-40 w-80 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xl text-xs space-y-2">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <p className="font-extrabold text-[#1B2A41]">Управление как в Excel</p>
                <button type="button" onClick={() => setHelpOpen(false)}>
                  <X className="h-4 w-4 text-slate-400" />
                </button>
              </div>
              <div className="space-y-1.5">
                {SHORTCUTS_LIST.map((s) => (
                  <div key={s.keys} className="flex items-start justify-between gap-2">
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1B2A41] shrink-0">
                      {s.keys}
                    </span>
                    <span className="text-[11px] text-slate-600 text-right">{s.desc}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Paste / Fill / Validation feedback banner */}
      {banner && (
        <div
          className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs font-semibold ${
            banner.tone === 'error'
              ? 'border-red-200 bg-[#FFDCDC] text-[#7F1D1D]'
              : banner.tone === 'warn'
              ? 'border-amber-200 bg-[#FFF0B8] text-[#78350F]'
              : 'border-slate-200 bg-[#EEF2F7] text-[#1B2A41]'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)}>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Scrollable Grid Container */}
      <div
        ref={containerRef}
        tabIndex={0}
        role="grid"
        onKeyDown={handleContainerKeyDown}
        onPaste={(e) => {
          if (editing) return; // let normal text paste work inside editing input
          e.preventDefault();
          const text = e.clipboardData.getData('text/plain');
          handlePasteText(text);
        }}
        className={`relative overflow-auto rounded-xl border border-slate-200 bg-white outline-none focus:ring-2 focus:ring-[#1B2A41]/20 select-none ${maxHeightClass}`}
      >
        <table className="w-full text-xs sm:text-sm border-separate border-spacing-0">
          <thead>
            <tr>
              {columns.map((col) => (
                <th
                  key={col.key}
                  title={col.title}
                  className={`sticky top-0 bg-[#1B2A41] text-white font-semibold px-2 py-2.5 border-b border-r border-[#2C3E5A] last:border-r-0 text-xs ${
                    col.stickyLeft ? `z-30 ${col.stickyLeftClass || 'left-0'}` : 'z-20'
                  } ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                      ? 'text-center'
                      : 'text-left'
                  } ${col.widthClass || ''}`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => {
              const isRowActive = anchor?.r === r;
              const rowLabel = getRowLabel(row, r);
              return (
                <React.Fragment key={row.id}>
                  {renderRowPrefix?.(row, r)}
                  <tr
                    className={`${
                      isRowActive ? 'bg-[#FDF2EA]/60' : 'bg-white hover:bg-[#F7F9FC]/70'
                    } ${rowClassName?.(row, r) || ''}`}
                  >
                    {columns.map((col, c) => {
                      const editable = isCellEditable(r, c);
                      const isAnchor = anchor?.r === r && anchor?.c === c;
                      const inSelection =
                        selection !== null &&
                        r >= selection.r1 &&
                        r <= selection.r2 &&
                        c >= selection.c1 &&
                        c <= selection.c2;
                      const inFillPreview =
                        fillPreviewRange !== null &&
                        r >= fillPreviewRange.r1 &&
                        r <= fillPreviewRange.r2 &&
                        c >= fillPreviewRange.c1 &&
                        c <= fillPreviewRange.c2 &&
                        !(
                          fillDrag &&
                          r >= fillDrag.source.r1 &&
                          r <= fillDrag.source.r2 &&
                          c >= fillDrag.source.c1 &&
                          c <= fillDrag.source.c2
                        );
                      const isEditingThis =
                        editing?.coord.r === r && editing?.coord.c === c;
                      const errKey = `${row.id}:${col.key}`;
                      const errMsg = cellErrors[errKey];
                      const showFillHandle =
                        !readOnly &&
                        !editing &&
                        selection !== null &&
                        r === selection.r2 &&
                        c === selection.c2 &&
                        editable;

                      const rawValue = col.getValue(row, r);
                      const alignCls =
                        col.align === 'right'
                          ? 'text-right'
                          : col.align === 'center'
                          ? 'text-center'
                          : 'text-left';

                      return (
                        <td
                          key={col.key}
                          role="gridcell"
                          aria-label={`${rowLabel}, ${col.ariaLabel}`}
                          aria-invalid={errMsg ? true : undefined}
                          title={errMsg || undefined}
                          onMouseDown={(e) => {
                            if (e.button !== 0) return;
                            if (editing && !(editing.coord.r === r && editing.coord.c === c)) {
                              commitEditing();
                            }
                            if (e.shiftKey && anchor) {
                              setFocusCell({ r, c });
                            } else {
                              setAnchor({ r, c });
                              setFocusCell({ r, c });
                              setSelectingDrag(true);
                            }
                            containerRef.current?.focus();
                          }}
                          onMouseEnter={() => {
                            if (fillDrag) {
                              setFillDrag((prev) =>
                                prev ? { ...prev, current: { r, c } } : null
                              );
                            } else if (selectingDrag) {
                              setFocusCell({ r, c });
                            }
                          }}
                          onDoubleClick={() => {
                            if (editable) startEditing({ r, c });
                          }}
                          className={`relative border-b border-r border-slate-200/80 last:border-r-0 px-2 py-1.5 transition-colors ${alignCls} ${
                            col.stickyLeft
                              ? `sticky z-10 ${col.stickyLeftClass || 'left-0'} ${
                                  isRowActive ? 'bg-[#FDF2EA]' : 'bg-white'
                                }`
                              : ''
                          } ${col.cellClassName?.(row, r) || ''} ${
                            errMsg
                              ? 'bg-[#FFDCDC] ring-2 ring-inset ring-red-500'
                              : isAnchor
                              ? 'ring-2 ring-inset ring-[#C9511B] bg-[#FFF7ED]'
                              : inSelection
                              ? 'bg-[#EFF6FF]'
                              : ''
                          } ${
                            inFillPreview && editable
                              ? 'outline outline-2 -outline-offset-2 outline-dashed outline-[#C9511B] bg-[#FDF2EA]/80'
                              : ''
                          } ${editable ? 'cursor-cell' : ''}`}
                        >
                          {isEditingThis ? (
                            <input
                              ref={inputRef}
                              type="text"
                              inputMode={col.validation?.allowDecimal ? 'decimal' : 'numeric'}
                              enterKeyHint="next"
                              autoComplete="off"
                              value={editing.draft}
                              onChange={(e) =>
                                setEditing((prev) =>
                                  prev ? { ...prev, draft: e.target.value } : null
                                )
                              }
                              onBlur={() => commitEditing()}
                              className="w-full h-7 rounded bg-white px-1.5 text-center font-bold text-[#1B2A41] outline-none ring-2 ring-[#C9511B] tabular-nums select-text"
                            />
                          ) : col.renderDisplay ? (
                            col.renderDisplay(row, r)
                          ) : (
                            <span
                              className={`block min-h-[24px] leading-6 tabular-nums ${
                                rawValue ? 'font-bold text-[#1B2A41]' : 'text-slate-300'
                              }`}
                            >
                              {rawValue || '—'}
                            </span>
                          )}

                          {errMsg && (
                            <span
                              className="pointer-events-none absolute right-0.5 top-0.5 h-2 w-2 rounded-full bg-red-600"
                              aria-hidden="true"
                            />
                          )}

                          {/* Excel Fill Handle (bottom-right square, >= 32px touch hit target on mobile) */}
                          {showFillHandle && (
                            <button
                              type="button"
                              aria-label="Протянуть значение"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (!selection) return;
                                setFillDrag({
                                  source: selection,
                                  current: { r, c },
                                  mouseX: e.clientX,
                                  mouseY: e.clientY,
                                });
                              }}
                              onDoubleClick={handleFillHandleDoubleClick}
                              className="group absolute -bottom-1 -right-1 z-20 flex h-8 w-8 sm:h-4 sm:w-4 items-end justify-end cursor-crosshair p-0.5"
                            >
                              <span className="block h-3 w-3 sm:h-2.5 sm:w-2.5 rounded-[2px] border border-white bg-[#C9511B] shadow group-hover:scale-125 transition-transform" />
                            </button>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Floating Tooltip during drag-fill */}
      {fillDrag && fillTooltipText && (
        <div
          className="fixed z-50 pointer-events-none rounded-md bg-[#1B2A41] px-2.5 py-1 text-xs font-bold text-white shadow-lg"
          style={{ left: fillDrag.mouseX + 14, top: fillDrag.mouseY + 14 }}
        >
          {fillTooltipText}
        </div>
      )}

      {/* Overwrite Confirmation Dialog (when fill touches existing scores) */}
      {pendingFillConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-2xl space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-extrabold text-[#1B2A41]">
                Заменить {pendingFillConfirm.overwrittenCount} оценок?
              </h3>
              <p className="text-xs text-slate-600">
                Протягивание затронет ячейки, в которых уже стоят оценки. Выберите, как заполнить диапазон.
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setPendingFillConfirm(null)}
              >
                Отмена
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="border-[#1B2A41] text-[#1B2A41]"
                onClick={() => {
                  const emptyOnly = pendingFillConfirm.changes.filter(
                    (ch) => ch.prevValue.trim() === ''
                  );
                  commitBatchChanges(emptyOnly, 'fill', true);
                  setPendingFillConfirm(null);
                  setBanner({
                    tone: 'info',
                    text: `Заполнено только пустых ячеек: ${emptyOnly.length}.`,
                  });
                }}
              >
                Только пустые
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                onClick={() => {
                  commitBatchChanges(pendingFillConfirm.changes, 'fill', true);
                  setAnchor({
                    r: pendingFillConfirm.targetRange.r1,
                    c: pendingFillConfirm.targetRange.c1,
                  });
                  setFocusCell({
                    r: pendingFillConfirm.targetRange.r2,
                    c: pendingFillConfirm.targetRange.c2,
                  });
                  setPendingFillConfirm(null);
                  setBanner({
                    tone: 'info',
                    text: `Заполнено ячеек: ${pendingFillConfirm.changes.length} (отмена: Ctrl+Z).`,
                  });
                }}
              >
                Заменить
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
