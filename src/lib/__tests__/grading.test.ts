import { describe, expect, it } from 'vitest';
import {
  calculateCumulativeGpa,
  calculateCurrentAverage,
  calculateStreamSummary,
  getGradeLockStatus,
  scoreToGradeMeta,
} from '../grading';

describe('TiPO RK Grading Engine', () => {
  it('maps 100-point scores to exact TiPO RK letters and GPA', () => {
    expect(scoreToGradeMeta(98)).toMatchObject({ letter: 'A', gpa: 4.0, passed: true });
    expect(scoreToGradeMeta(95)).toMatchObject({ letter: 'A', gpa: 4.0 });
    expect(scoreToGradeMeta(90)).toMatchObject({ letter: 'A-', gpa: 3.67 });
    expect(scoreToGradeMeta(85)).toMatchObject({ letter: 'B+', gpa: 3.33 });
    expect(scoreToGradeMeta(80)).toMatchObject({ letter: 'B', gpa: 3.0 });
    expect(scoreToGradeMeta(75)).toMatchObject({ letter: 'B-', gpa: 2.67 });
    expect(scoreToGradeMeta(70)).toMatchObject({ letter: 'C+', gpa: 2.33 });
    expect(scoreToGradeMeta(65)).toMatchObject({ letter: 'C', gpa: 2.0 });
    expect(scoreToGradeMeta(60)).toMatchObject({ letter: 'C-', gpa: 1.67 });
    expect(scoreToGradeMeta(55)).toMatchObject({ letter: 'D+', gpa: 1.33 });
    expect(scoreToGradeMeta(50)).toMatchObject({ letter: 'D', gpa: 1.0, passed: true });
    expect(scoreToGradeMeta(49)).toMatchObject({ letter: 'FX', gpa: 0.5, passed: false });
    expect(scoreToGradeMeta(25)).toMatchObject({ letter: 'FX', gpa: 0.5, passed: false });
    expect(scoreToGradeMeta(24)).toMatchObject({ letter: 'F', gpa: 0.0, passed: false });
    expect(scoreToGradeMeta(0)).toMatchObject({ letter: 'F', gpa: 0.0, passed: false });
  });

  it('excludes н.п. (NP) from average while counting н.у. (NU) as 0', () => {
    const avg = calculateCurrentAverage(
      [
        { weekNumber: 1, gradeType: 'CURRENT', score: 90, attendance: 'PRESENT' },
        { weekNumber: 2, gradeType: 'CURRENT', score: null, attendance: 'NP' }, // excused, ignored
        { weekNumber: 3, gradeType: 'CURRENT', score: 80, attendance: 'PRESENT' },
      ],
      1,
      7
    );
    expect(avg).toBe(85);

    const avgWithNu = calculateCurrentAverage(
      [
        { weekNumber: 1, gradeType: 'CURRENT', score: 90, attendance: 'PRESENT' },
        { weekNumber: 2, gradeType: 'CURRENT', score: null, attendance: 'NU' }, // unexcused = 0
        { weekNumber: 3, gradeType: 'CURRENT', score: 90, attendance: 'PRESENT' },
      ],
      1,
      7
    );
    expect(avgWithNu).toBe(60);
  });

  it('computes PK1, PK2, RD = (PK1+PK2)/2 and Final = RD*0.6 + Exam*0.4', () => {
    const summary = calculateStreamSummary([
      { weekNumber: 1, gradeType: 'CURRENT', score: 80, attendance: 'PRESENT' },
      { weekNumber: 2, gradeType: 'CURRENT', score: 90, attendance: 'PRESENT' },
      { weekNumber: 8, gradeType: 'CURRENT', score: 70, attendance: 'PRESENT' },
      { weekNumber: 9, gradeType: 'CURRENT', score: 80, attendance: 'PRESENT' },
      { weekNumber: 16, gradeType: 'EXAM', score: 90, attendance: 'PRESENT' },
    ]);

    expect(summary.pk1).toBe(85);
    expect(summary.pk2).toBe(75);
    expect(summary.rd).toBe(80);
    expect(summary.admittedToExam).toBe(true);
    // 80 * 0.6 + 90 * 0.4 = 48 + 36 = 84
    expect(summary.finalScore).toBe(84);
    expect(summary.letter).toBe('B');
    expect(summary.gpa).toBe(3.0);
  });

  it('marks student not admitted to exam when RD < 50', () => {
    const summary = calculateStreamSummary([
      { weekNumber: 7, gradeType: 'PK1', score: 45, attendance: 'PRESENT' },
      { weekNumber: 15, gradeType: 'PK2', score: 49, attendance: 'PRESENT' },
      { weekNumber: 16, gradeType: 'EXAM', score: 95, attendance: 'PRESENT' },
    ]);

    expect(summary.rd).toBe(47);
    expect(summary.admittedToExam).toBe(false);
    expect(summary.finalScore).toBe(28.2);
    expect(summary.letter).toBe('FX');
  });

  it('supports coefficient 1.0 for DIFF_CREDIT and PRACTICE', () => {
    const summary = calculateStreamSummary(
      [
        { weekNumber: 7, gradeType: 'PK1', score: 80, attendance: 'PRESENT' },
        { weekNumber: 15, gradeType: 'PK2', score: 80, attendance: 'PRESENT' },
        { weekNumber: 16, gradeType: 'EXAM', score: 95, attendance: 'PRESENT' },
      ],
      'PRACTICE'
    );

    expect(summary.finalScore).toBe(95);
    expect(summary.letter).toBe('A');
    expect(summary.gpa).toBe(4.0);
  });

  it('computes weighted cumulative GPA accurately', () => {
    const gpa = calculateCumulativeGpa([
      { gpa: 4.0, credits: 5 },
      { gpa: 3.0, credits: 3 },
      { gpa: null, credits: 4 },
    ]);
    // (20 + 9) / 8 = 3.625 -> 3.63
    expect(gpa).toBe(3.63);
  });

  it('enforces Grade-Lock after 48h, explicit lock, and period closing', () => {
    const now = new Date('2026-12-02T12:00:00Z');
    const recent = new Date('2026-12-02T00:00:00Z'); // 12h ago
    const old = new Date('2026-11-29T10:00:00Z'); // 74h ago

    expect(
      getGradeLockStatus(
        { date: recent, weekNumber: 3, gradeType: 'CURRENT', isLocked: false },
        { pk1Closed: false, pk2Closed: false, examClosed: false },
        48,
        now
      )
    ).toEqual({ locked: false, reason: null });

    expect(
      getGradeLockStatus(
        { date: old, weekNumber: 3, gradeType: 'CURRENT', isLocked: false },
        { pk1Closed: false, pk2Closed: false, examClosed: false },
        48,
        now
      )
    ).toEqual({ locked: true, reason: 'TIME_EXPIRED' });

    expect(
      getGradeLockStatus(
        { date: recent, weekNumber: 3, gradeType: 'CURRENT', isLocked: false },
        { pk1Closed: true, pk2Closed: false, examClosed: false },
        48,
        now
      )
    ).toEqual({ locked: true, reason: 'PERIOD_CLOSED' });

    expect(
      getGradeLockStatus(
        { date: recent, weekNumber: 10, gradeType: 'CURRENT', isLocked: true },
        { pk1Closed: false, pk2Closed: false, examClosed: false },
        48,
        now
      )
    ).toEqual({ locked: true, reason: 'EXPLICIT_LOCK' });
  });
});
