import type { PrismaClient } from '@prisma/client';

export const TIME_SLOTS_SETTING_KEY = 'lesson_time_slots_json';
export const TIME_SLOT_OVERRIDES_KEY = 'lesson_time_slots_overrides_json';

export interface LessonTimeSlot {
  slot: number;
  start: string; // HH:MM
  end: string; // HH:MM
  shift?: number; // 1 = morning, 2 = afternoon
}

export interface DayBellOverride {
  id: string;
  date: string; // YYYY-MM-DD (specific date)
  label: string; // e.g. "Сокращённый день (пары по 50 мин)"
  slots: LessonTimeSlot[];
}

/**
 * TZ Section 2.4: Standard college pair = 90 minutes.
 */
export const DEFAULT_TIME_SLOTS: LessonTimeSlot[] = [
  { slot: 1, start: '08:30', end: '10:00', shift: 1 },
  { slot: 2, start: '10:10', end: '11:40', shift: 1 },
  { slot: 3, start: '12:10', end: '13:40', shift: 1 },
  { slot: 4, start: '13:50', end: '15:20', shift: 2 },
  { slot: 5, start: '15:30', end: '17:00', shift: 2 },
  { slot: 6, start: '17:10', end: '18:40', shift: 2 },
];

/**
 * Preset for shortened days (TZ 2.4: 50-minute pairs).
 */
export const SHORTENED_50MIN_SLOTS: LessonTimeSlot[] = [
  { slot: 1, start: '08:30', end: '09:20', shift: 1 },
  { slot: 2, start: '09:30', end: '10:20', shift: 1 },
  { slot: 3, start: '10:30', end: '11:20', shift: 1 },
  { slot: 4, start: '11:30', end: '12:20', shift: 1 },
  { slot: 5, start: '12:30', end: '13:20', shift: 2 },
  { slot: 6, start: '13:30', end: '14:20', shift: 2 },
];

const HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidHHMM(value: string): boolean {
  return HHMM_RE.test(value.trim());
}

export function hhmmToMinutes(value: string): number {
  const m = HHMM_RE.exec(value.trim());
  if (!m) return -1;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function slotDurationMinutes(slot: { start: string; end: string }): number {
  const s = hhmmToMinutes(slot.start);
  const e = hhmmToMinutes(slot.end);
  return s >= 0 && e > s ? e - s : 90;
}

export function formatTimeRange(start: string, end: string): string {
  return `${start}–${end}`;
}

export function normalizeTimeSlots(input: unknown): LessonTimeSlot[] {
  if (!Array.isArray(input)) return DEFAULT_TIME_SLOTS.map((s) => ({ ...s }));
  const cleaned: LessonTimeSlot[] = [];

  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const start = String(rec.start ?? '').trim();
    const end = String(rec.end ?? '').trim();
    if (!isValidHHMM(start) || !isValidHHMM(end)) continue;
    if (hhmmToMinutes(end) <= hhmmToMinutes(start)) continue;
    const shiftRaw = Number(rec.shift);
    const shift =
      shiftRaw === 1 || shiftRaw === 2
        ? shiftRaw
        : hhmmToMinutes(start) < 13 * 60 + 45
        ? 1
        : 2;
    cleaned.push({
      slot: cleaned.length + 1,
      start,
      end,
      shift,
    });
  }

  if (cleaned.length === 0) {
    return DEFAULT_TIME_SLOTS.map((s) => ({ ...s }));
  }

  cleaned.sort((a, b) => hhmmToMinutes(a.start) - hhmmToMinutes(b.start));
  return cleaned.slice(0, 12).map((item, idx) => ({
    ...item,
    slot: idx + 1,
  }));
}

export function parseTimeSlotsJson(raw: string | null | undefined): LessonTimeSlot[] {
  if (!raw) return DEFAULT_TIME_SLOTS.map((s) => ({ ...s }));
  try {
    const parsed = JSON.parse(raw);
    return normalizeTimeSlots(parsed);
  } catch {
    return DEFAULT_TIME_SLOTS.map((s) => ({ ...s }));
  }
}

export function parseDayOverridesJson(raw: string | null | undefined): DayBellOverride[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x, idx) => ({
        id: String(x.id || `ovr-${idx}`),
        date: String(x.date || '').slice(0, 10),
        label: String(x.label || 'Особая сетка звонков'),
        slots: normalizeTimeSlots(x.slots),
      }))
      .filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.date))
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

export function resolveSlotTime(
  slots: LessonTimeSlot[],
  slotNumber: number
): { start: string; end: string } {
  const found = slots.find((s) => s.slot === slotNumber);
  if (found) return { start: found.start, end: found.end };
  const fallback =
    DEFAULT_TIME_SLOTS.find((s) => s.slot === slotNumber) ?? DEFAULT_TIME_SLOTS[0];
  return { start: fallback.start, end: fallback.end };
}

export async function getConfiguredTimeSlots(
  prisma: PrismaClient
): Promise<LessonTimeSlot[]> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: TIME_SLOTS_SETTING_KEY },
  });
  return parseTimeSlotsJson(setting?.value);
}

export async function getDayBellOverrides(
  prisma: PrismaClient
): Promise<DayBellOverride[]> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: TIME_SLOT_OVERRIDES_KEY },
  });
  return parseDayOverridesJson(setting?.value);
}
