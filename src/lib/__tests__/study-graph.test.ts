import { describe, expect, it } from 'vitest';
import {
  generateLessonDatesForStream,
  getWeekMeta,
  isGroupStudyingOnDate,
  type GroupStudyGraphMap,
} from '@/lib/study-graph';

const SAMPLE_GRAPH: GroupStudyGraphMap = {
  academicYear: '2026-2027',
  groups: {
    'МПО 9-24-2': [
      { start: '2026-09-01', end: '2026-12-08', kind: 'PP', semester: 1 },
      { start: '2026-12-09', end: '2027-01-03', kind: 'THEORY', semester: 1 },
      { start: '2027-01-04', end: '2027-01-17', kind: 'VACATION', semester: 1 },
      { start: '2027-01-18', end: '2027-04-18', kind: 'PP', semester: 2 },
      { start: '2027-04-19', end: '2027-06-13', kind: 'THEORY', semester: 2 },
    ],
  },
};

describe('Per-Group Study Process Graph & Journal Date Generator', () => {
  it('hides group classes before theory start (09.12) and shows them strictly from 09.12 onward', () => {
    expect(isGroupStudyingOnDate(SAMPLE_GRAPH, 'МПО 9-24-2', '2026-12-07')).toBe(false);
    expect(isGroupStudyingOnDate(SAMPLE_GRAPH, 'МПО 9-24-2', '2026-12-08')).toBe(false);
    expect(isGroupStudyingOnDate(SAMPLE_GRAPH, 'МПО 9-24-2', '2026-12-09')).toBe(true);
    expect(isGroupStudyingOnDate(SAMPLE_GRAPH, 'МПО 9-24-2', '2026-12-16')).toBe(false); // KZ Independence Day
    expect(isGroupStudyingOnDate(SAMPLE_GRAPH, 'МПО 9-24-2', '2026-12-17')).toBe(true);
  });

  it('generates real calendar lesson dates for the journal strictly inside theory periods', () => {
    const res = generateLessonDatesForStream({
      graph: SAMPLE_GRAPH,
      groupName: 'МПО 9-24-2',
      scheduledDaysOfWeek: [1, 3, 5], // Mon, Wed, Fri
      semester: 1,
    });

    expect(res.slots.length).toBeGreaterThanOrEqual(8);
    expect(res.slots[0]).toEqual({
      slotIndex: 1,
      date: '2026-12-09',
      label: '09.12',
      weekdayShort: 'Ср',
    });
    expect(res.slots.some((s) => s.date < '2026-12-09')).toBe(false);
    expect(res.slots.some((s) => s.date === '2026-12-16')).toBe(false); // Holiday skipped
    expect(res.summaryLabel).toContain('09.12.2026');
  });

  it('computes accurate Mon-Sat week metadata', () => {
    const meta = getWeekMeta('2026-12-10', '2026-12-17');
    expect(meta.weekStart).toBe('2026-12-07');
    expect(meta.weekEnd).toBe('2026-12-12');
    expect(meta.days).toHaveLength(6);
    expect(meta.days[2].date).toBe('2026-12-09');
    expect(meta.days[2].label).toBe('09.12');
  });
});
