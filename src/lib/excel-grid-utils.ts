/**
 * Pure Excel-like spreadsheet interaction engine for etecSpace.
 * Zero external dependencies — deterministic, fast, and 100% unit-testable.
 */

export interface CellCoord {
  r: number;
  c: number;
}

export interface CellRange {
  r1: number;
  c1: number;
  r2: number;
  c2: number;
}

export function normalizeRange(a: CellCoord, b: CellCoord): CellRange {
  return {
    r1: Math.min(a.r, b.r),
    c1: Math.min(a.c, b.c),
    r2: Math.max(a.r, b.r),
    c2: Math.max(a.c, b.c),
  };
}

export interface ScoreValidationOptions {
  min?: number;
  max?: number;
  allowDecimal?: boolean;
  /** For Electronic Journal cells that accept attendance markers */
  allowedTextValues?: string[];
  /** Custom error message for out-of-range / invalid numbers */
  rangeErrorMessage?: string;
}

export interface ParsedCellResult {
  ok: boolean;
  /** Canonical string representation for display/storage, or '' when cleared */
  normalized: string;
  /** Numeric value when parsed as number, null when empty or text attendance */
  numValue: number | null;
  error?: string;
}

/**
 * Validates and parses a numeric or attendance cell value WITHOUT silent clamping.
 * - Accepts comma as decimal separator (e.g. "72,5" -> 72.5 when allowDecimal is true).
 * - Rejects out-of-range numbers (e.g. 105) and non-numeric strings ("abc") with a clear Russian error.
 */
export function parseExcelCellInput(
  raw: string,
  opts: ScoreValidationOptions = {}
): ParsedCellResult {
  const min = opts.min ?? 0;
  const max = opts.max ?? 100;
  const allowDecimal = opts.allowDecimal ?? false;
  const rangeMsg = opts.rangeErrorMessage || `Оценка от ${min} до ${max}`;

  const trimmed = (raw ?? '').trim();
  if (trimmed === '') {
    return { ok: true, normalized: '', numValue: null };
  }

  if (opts.allowedTextValues && opts.allowedTextValues.length > 0) {
    const lower = trimmed.toLowerCase();
    const matched = opts.allowedTextValues.find((v) => v.toLowerCase() === lower);
    if (matched) {
      return { ok: true, normalized: matched, numValue: null };
    }
  }

  const normalizedDot = trimmed.replace(/\s+/g, '').replace(',', '.');
  if (!/^-?\d+(?:\.\d+)?$/.test(normalizedDot)) {
    return { ok: false, normalized: trimmed, numValue: null, error: rangeMsg };
  }

  const num = Number(normalizedDot);
  if (!Number.isFinite(num)) {
    return { ok: false, normalized: trimmed, numValue: null, error: rangeMsg };
  }

  if (!allowDecimal && !Number.isInteger(num)) {
    return {
      ok: false,
      normalized: trimmed,
      numValue: null,
      error: `Только целое число от ${min} до ${max}`,
    };
  }

  if (num < min || num > max) {
    return { ok: false, normalized: trimmed, numValue: null, error: rangeMsg };
  }

  const rounded = allowDecimal ? Math.round(num * 100) / 100 : Math.round(num);
  return { ok: true, normalized: String(rounded), numValue: rounded };
}

export interface CellChange {
  r: number;
  c: number;
  prevValue: string;
  nextValue: string;
}

/**
 * Computes fill-handle target changes repeating source values WITHOUT numeric auto-increment:
 * - Single cell [72] dragged down 3 rows -> 72, 72, 72
 * - Multi-cell [72, 85] dragged down 4 rows -> 72, 85, 72, 85
 * - Skips non-editable cells automatically
 */
export function computeFillHandleChanges(params: {
  sourceRange: CellRange;
  targetRange: CellRange;
  getCellValue: (r: number, c: number) => string;
  isEditable: (r: number, c: number) => boolean;
}): {
  changes: CellChange[];
  overwrittenCount: number;
} {
  const { sourceRange, targetRange, getCellValue, isEditable } = params;
  const srcRows = sourceRange.r2 - sourceRange.r1 + 1;
  const srcCols = sourceRange.c2 - sourceRange.c1 + 1;

  const changes: CellChange[] = [];
  let overwrittenCount = 0;

  for (let r = targetRange.r1; r <= targetRange.r2; r++) {
    for (let c = targetRange.c1; c <= targetRange.c2; c++) {
      // Skip cells inside the source selection itself
      if (
        r >= sourceRange.r1 &&
        r <= sourceRange.r2 &&
        c >= sourceRange.c1 &&
        c <= sourceRange.c2
      ) {
        continue;
      }
      if (!isEditable(r, c)) continue;

      // Positive modulo mapping so dragging UP or LEFT also cycles cleanly
      const srOffset = (((r - sourceRange.r1) % srcRows) + srcRows) % srcRows;
      const scOffset = (((c - sourceRange.c1) % srcCols) + srcCols) % srcCols;
      const srcVal = getCellValue(sourceRange.r1 + srOffset, sourceRange.c1 + scOffset);
      const prevVal = getCellValue(r, c);

      if (prevVal.trim() !== '' && prevVal !== srcVal) {
        overwrittenCount++;
      }
      if (prevVal !== srcVal) {
        changes.push({ r, c, prevValue: prevVal, nextValue: srcVal });
      }
    }
  }

  return { changes, overwrittenCount };
}

/**
 * Double-click fill handle: returns the target end row filling downwards from sourceRange.r2 + 1
 * up to rowCount - 1, stopping right before the first non-empty editable cell in any source column.
 */
export function computeDoubleClickFillEndRow(params: {
  sourceRange: CellRange;
  rowCount: number;
  getCellValue: (r: number, c: number) => string;
  isEditable: (r: number, c: number) => boolean;
}): number {
  const { sourceRange, rowCount, getCellValue, isEditable } = params;
  let endRow = sourceRange.r2;

  for (let r = sourceRange.r2 + 1; r < rowCount; r++) {
    let blockedByFilled = false;
    for (let c = sourceRange.c1; c <= sourceRange.c2; c++) {
      if (isEditable(r, c) && getCellValue(r, c).trim() !== '') {
        blockedByFilled = true;
        break;
      }
    }
    if (blockedByFilled) break;
    endRow = r;
  }

  return endRow;
}

/**
 * Parses clipboard TSV (Excel / Google Sheets) into a 2D string matrix.
 */
export function parseClipboardTsv(rawText: string): string[][] {
  if (!rawText) return [];
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  // Strip single trailing newline that Excel always appends when copying cells
  if (lines.length > 1 && lines[lines.length - 1] === '') {
    lines.pop();
  }
  return lines.map((line) => line.split('\t'));
}

/**
 * Serializes a rectangular cell selection to Excel-compatible TSV.
 */
export function serializeRangeToTsv(
  range: CellRange,
  getCellDisplay: (r: number, c: number) => string
): string {
  const rows: string[] = [];
  for (let r = range.r1; r <= range.r2; r++) {
    const cols: string[] = [];
    for (let c = range.c1; c <= range.c2; c++) {
      cols.push(getCellDisplay(r, c));
    }
    rows.push(cols.join('\t'));
  }
  return rows.join('\n');
}

export interface PastePlanResult {
  validChanges: CellChange[];
  invalidCells: Array<{ r: number; c: number; rawValue: string; error: string }>;
  overflowRows: number;
  insertedCount: number;
}

/**
 * Computes paste mutations from Excel/Google Sheets clipboard:
 * - If clipboard is a single 1x1 value AND user selected multiple cells -> fills all selected editable cells.
 * - Otherwise pastes block starting at (selection.r1, selection.c1).
 * - Never appends rows past rowCount; reports overflowRows.
 * - Valid cells are applied; invalid cells are collected with errors and never silently coerced.
 */
export function computePastePlan(params: {
  selection: CellRange;
  pastedMatrix: string[][];
  rowCount: number;
  colCount: number;
  getCellValue: (r: number, c: number) => string;
  isEditable: (r: number, c: number) => boolean;
  validateCell: (r: number, c: number, raw: string) => ParsedCellResult;
}): PastePlanResult {
  const { selection, pastedMatrix, rowCount, colCount, getCellValue, isEditable, validateCell } =
    params;

  if (pastedMatrix.length === 0) {
    return { validChanges: [], invalidCells: [], overflowRows: 0, insertedCount: 0 };
  }

  const validChanges: CellChange[] = [];
  const invalidCells: Array<{ r: number; c: number; rawValue: string; error: string }> = [];
  let overflowRows = 0;
  let insertedCount = 0;

  const isSingleValue = pastedMatrix.length === 1 && pastedMatrix[0].length === 1;
  const multiSelected = selection.r2 > selection.r1 || selection.c2 > selection.c1;

  if (isSingleValue && multiSelected) {
    const val = pastedMatrix[0][0];
    for (let r = selection.r1; r <= selection.r2; r++) {
      for (let c = selection.c1; c <= selection.c2; c++) {
        if (!isEditable(r, c)) continue;
        const parsed = validateCell(r, c, val);
        if (!parsed.ok) {
          invalidCells.push({ r, c, rawValue: val, error: parsed.error || 'Неверное значение' });
        } else {
          insertedCount++;
          const prevValue = getCellValue(r, c);
          if (prevValue !== parsed.normalized) {
            validChanges.push({ r, c, prevValue, nextValue: parsed.normalized });
          }
        }
      }
    }
    return { validChanges, invalidCells, overflowRows: 0, insertedCount };
  }

  for (let pr = 0; pr < pastedMatrix.length; pr++) {
    const targetR = selection.r1 + pr;
    if (targetR >= rowCount) {
      overflowRows++;
      continue;
    }
    const rowVals = pastedMatrix[pr];
    for (let pc = 0; pc < rowVals.length; pc++) {
      const targetC = selection.c1 + pc;
      if (targetC >= colCount) continue;
      if (!isEditable(targetR, targetC)) continue;

      const raw = rowVals[pc];
      const parsed = validateCell(targetR, targetC, raw);
      if (!parsed.ok) {
        invalidCells.push({
          r: targetR,
          c: targetC,
          rawValue: raw,
          error: parsed.error || 'Неверное значение',
        });
      } else {
        insertedCount++;
        const prevValue = getCellValue(targetR, targetC);
        if (prevValue !== parsed.normalized) {
          validChanges.push({ r: targetR, c: targetC, prevValue, nextValue: parsed.normalized });
        }
      }
    }
  }

  return { validChanges, invalidCells, overflowRows, insertedCount };
}

/**
 * Finds the next editable cell when navigating with Arrow keys or Tab.
 */
export function findNextEditableCell(params: {
  from: CellCoord;
  dr: number;
  dc: number;
  rowCount: number;
  colCount: number;
  isEditable: (r: number, c: number) => boolean;
}): CellCoord {
  const { from, dr, dc, rowCount, colCount, isEditable } = params;
  let r = from.r + dr;
  let c = from.c + dc;

  while (r >= 0 && r < rowCount && c >= 0 && c < colCount) {
    if (isEditable(r, c)) return { r, c };
    r += dr;
    c += dc;
  }

  // Wrap on Tab (horizontal) to next/prev row if edge reached
  if (dr === 0 && dc !== 0) {
    let nr = from.r + (dc > 0 ? 1 : -1);
    while (nr >= 0 && nr < rowCount) {
      if (dc > 0) {
        for (let nc = 0; nc < colCount; nc++) {
          if (isEditable(nr, nc)) return { r: nr, c: nc };
        }
      } else {
        for (let nc = colCount - 1; nc >= 0; nc--) {
          if (isEditable(nr, nc)) return { r: nr, c: nc };
        }
      }
      nr += dc > 0 ? 1 : -1;
    }
  }

  return from;
}
