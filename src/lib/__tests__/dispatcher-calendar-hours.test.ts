import { describe, expect, it } from 'vitest';
import {
  buildAcademicYearWeeks,
  computeCalendarPublishImpact,
  countTheoryWeeksInSemester,
  getGroupStageOnDate,
  mapExcelLetterToStage,
  validateGroupPeriods,
  type CalendarStageItem,
} from '@/lib/group-calendar';
import {
  computeHoursTransferSplit,
  validateStaffHoursChange,
} from '@/lib/immutable-audit';
import {
  computeCourseForAcademicYear,
  computeSemesterNumber,
  formatCourseSemestersRange,
  formatSemesterFullLabel,
  isGraduatedGroupName,
} from '@/lib/semester-number';

describe('Б-68: Переключатель семестра (формула (курс - 1) × 2 + полугодие) и 9 выпущенных групп', () => {
  it('computes semester numbers 1..8 across courses 1..4 and formats labels', () => {
    expect(computeSemesterNumber(1, 1)).toBe(1);
    expect(computeSemesterNumber(1, 2)).toBe(2);
    expect(computeSemesterNumber(2, 1)).toBe(3);
    expect(computeSemesterNumber(2, 2)).toBe(4);
    expect(computeSemesterNumber(3, 1)).toBe(5);
    expect(computeSemesterNumber(3, 2)).toBe(6);
    expect(computeSemesterNumber(4, 1)).toBe(7);
    expect(computeSemesterNumber(4, 2)).toBe(8);

    expect(formatCourseSemestersRange(2)).toBe('2 курс, 3–4 семестр');
    expect(formatSemesterFullLabel(2, 2, '2026-2027')).toBe('4 семестр (2 полугодие 2026–2027)');
    expect(computeCourseForAcademicYear(2024, '2025-2026')).toBe(2);
    expect(computeCourseForAcademicYear(2024, '2026-2027')).toBe(3);
  });

  it('identifies all 9 graduated groups without touching active groups', () => {
    const graduated = [
      'КПО 9-22-2',
      'МОПУАТ 9-22-1',
      'МПО 9-22-1',
      'МТОРА 9-22-1',
      'МТОРА 9-22-2',
      'МТОРЭ 9-22-1',
      'КМН 9-23-2',
      'МПО 11-23-1',
      'МПО 11-23-2',
    ];
    for (const g of graduated) {
      expect(isGraduatedGroupName(g)).toBe(true);
    }
    expect(isGraduatedGroupName('МПО 9-25-1')).toBe(false);
    expect(isGraduatedGroupName('КМН 9-25-2')).toBe(false);
  });
});

describe('Б-66 & Б-67: Этап группы на дату, валидация, Excel-коды и «Что изменится»', () => {
  const mpoPeriods: CalendarStageItem[] = [
    { start: '2026-09-01', end: '2026-11-29', kind: 'THEORY', semester: 1 },
    { start: '2026-11-30', end: '2026-12-13', kind: 'PO', semester: 1 },
    { start: '2026-12-14', end: '2026-12-27', kind: 'AA', semester: 1 },
    { start: '2026-12-28', end: '2027-01-10', kind: 'VACATION', semester: 1 },
  ];

  it('maps Excel stage letters and skips ? as null', () => {
    expect(mapExcelLetterToStage('Т')).toBe('THEORY');
    expect(mapExcelLetterToStage('ПО')).toBe('PO');
    expect(mapExcelLetterToStage('УП')).toBe('UP');
    expect(mapExcelLetterToStage('ПП')).toBe('PP');
    expect(mapExcelLetterToStage('С')).toBe('AA');
    expect(mapExcelLetterToStage('ИА')).toBe('IA');
    expect(mapExcelLetterToStage('К')).toBe('VACATION');
    expect(mapExcelLetterToStage('?')).toBeNull();
  });

  it('computes exact stage on date, theory weeks, validation, and publish impact', () => {
    const oct5 = getGroupStageOnDate(mpoPeriods, '2026-10-05', ['2026-10-25']);
    expect(oct5.isTeachingDay).toBe(true);
    expect(oct5.currentStage?.kind).toBe('THEORY');
    expect(oct5.nextStage?.kind).toBe('PO');
    expect(oct5.summaryText).toContain('30.11');

    const nov30 = getGroupStageOnDate(mpoPeriods, '2026-11-30', []);
    expect(nov30.currentStage?.kind).toBe('PO');

    const holiday = getGroupStageOnDate(mpoPeriods, '2026-10-25', ['2026-10-25']);
    expect(holiday.isHoliday).toBe(true);
    expect(holiday.isTeachingDay).toBe(false);

    // 90 days of theory = ~12.9 weeks (not hardcoded 15!)
    expect(countTheoryWeeksInSemester(mpoPeriods, 1)).toBeCloseTo(12.9, 1);

    const okVal = validateGroupPeriods(mpoPeriods);
    expect(okVal.valid).toBe(true);

    const overlapVal = validateGroupPeriods([
      { start: '2026-09-01', end: '2026-10-10', kind: 'THEORY', semester: 1 },
      { start: '2026-10-05', end: '2026-10-20', kind: 'PP', semester: 1 },
    ]);
    expect(overlapVal.valid).toBe(false);
    expect(overlapVal.errors[0]).toContain('Пересечение');

    const impact = computeCalendarPublishImpact({
      prevGraph: { 'МПО 9-25-1': mpoPeriods },
      nextGraph: {
        'МПО 9-25-1': [
          { start: '2026-09-01', end: '2026-10-01', kind: 'THEORY', semester: 1 },
          { start: '2026-10-02', end: '2026-11-29', kind: 'PP', semester: 1 },
        ],
      },
      weeklyPairsByGroup: { 'МПО 9-25-1': 12 },
      gradedDatesByGroup: { 'МПО 9-25-1': [{ date: '2026-10-05', gradesCount: 18 }] },
      holidays: [],
    });
    expect(impact.affectedGroups).toEqual(['МПО 9-25-1']);
    expect(impact.gradedDatesBecomingNonTeaching).toHaveLength(1);
    expect(buildAcademicYearWeeks('2026-08-31', 44)).toHaveLength(44);
  });
});

describe('Б-69 & Б-70: Часы сотрудников, передача часов и обязательная причина', () => {
  it('blocks change without reason and blocks setting hours below conducted', () => {
    const noReason = validateStaffHoursChange({
      currentPlanHours: 72,
      conductedHours: 20,
      newPlanHours: 60,
      teacherTotalAfterHours: 500,
      reason: '',
    });
    expect(noReason.allowed).toBe(false);

    const belowConducted = validateStaffHoursChange({
      currentPlanHours: 72,
      conductedHours: 20,
      newPlanHours: 16,
      teacherTotalAfterHours: 500,
      reason: 'Приказ № 12',
    });
    expect(belowConducted.allowed).toBe(false);
    expect(belowConducted.errors[0]).toContain('уже провёл 20 ч');

    const okChange = validateStaffHoursChange({
      currentPlanHours: 72,
      conductedHours: 20,
      newPlanHours: 60,
      teacherTotalAfterHours: 1200,
      hoursPerRate: 720,
      reason: 'Корректировка по приказу № 14',
    });
    expect(okChange.allowed).toBe(true);
    expect(okChange.warnings.some((w) => w.includes('1.5 ставки'))).toBe(true);
  });

  it('transfers only remaining hours while keeping conducted hours on original teacher', () => {
    const bad = computeHoursTransferSplit({
      sourcePlanHours: 72,
      sourceConductedHours: 20,
      transferHours: 60,
    });
    expect(bad.ok).toBe(false);

    const good = computeHoursTransferSplit({
      sourcePlanHours: 72,
      sourceConductedHours: 20,
      transferHours: 52,
    });
    expect(good.ok).toBe(true);
    expect(good.sourceNewPlanHours).toBe(20);
    expect(good.transferredHours).toBe(52);
  });
});
