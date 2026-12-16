import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  detectSubgroupFromSubject,
  normalizeGroupNameFromTarification,
  normalizeTeacherNameKey,
  parseTarificationWorkbook,
} from '@/lib/tarification-import';
import {
  computeStavka,
  extractTarificationMeta,
  mergeWidgetConfigWithTarification,
} from '@/lib/tarification-meta';
import {
  cleanPersonName,
  cleanSubjectDisplayName,
  computeCourseFromGroupCode,
  formatOrderNumber,
  labelFundingType,
  labelGradeType,
  labelStudentStatus,
} from '@/lib/labels';
import {
  DEFAULT_TIME_SLOTS,
  isValidHHMM,
  normalizeTimeSlots,
  parseTimeSlotsJson,
  resolveSlotTime,
  SHORTENED_50MIN_SLOTS,
  slotDurationMinutes,
} from '@/lib/time-slots';

describe('Lesson Time Slots (90-min standard & 50-min shortened day)', () => {
  it('defaults to 90-minute college pairs starting at 08:30–10:00', () => {
    expect(DEFAULT_TIME_SLOTS[0]).toEqual({
      slot: 1,
      start: '08:30',
      end: '10:00',
      shift: 1,
    });
    expect(slotDurationMinutes(DEFAULT_TIME_SLOTS[0])).toBe(90);
    expect(slotDurationMinutes(SHORTENED_50MIN_SLOTS[0])).toBe(50);
    expect(parseTimeSlotsJson(null)[0].start).toBe('08:30');
  });

  it('computes course from group code and sanitizes labels/names/typos', () => {
    expect(computeCourseFromGroupCode('МПО 9-25-2', 1, 2026)).toBe(2);
    expect(computeCourseFromGroupCode('МПО 9-24-2', 1, 2026)).toBe(3);
    expect(computeCourseFromGroupCode('КПО 9-23-1', 1, 2026)).toBe(4);
    expect(cleanPersonName('Тестов Айдос Серикович .')).toBe('Тестов Айдос Серикович');
    expect(formatOrderNumber('№№ 115-Л')).toBe('№ 115-Л');
    expect(cleanSubjectDisplayName('[1SBUHG-D2D0] Финпансы и поанирование не дел')).toBe(
      'Финансы и планирование'
    );
    expect(labelStudentStatus('ACTIVE')).toBe('Обучается');
    expect(labelFundingType('PAID')).toBe('Платное');
    expect(labelGradeType('CURRENT')).toBe('Текущая');
  });

  it('validates HH:MM, rejects inverted intervals, and sorts chronologically', () => {
    expect(isValidHHMM('08:00')).toBe(true);
    expect(isValidHHMM('25:00')).toBe(false);
    expect(isValidHHMM('8:00')).toBe(false);

    const normalized = normalizeTimeSlots([
      { start: '10:30', end: '11:30' },
      { start: '09:00', end: '08:30' }, // invalid (end <= start)
      { start: '08:00', end: '09:00' },
      { start: 'bad', end: '09:30' }, // invalid format
    ]);

    expect(normalized).toHaveLength(2);
    expect(normalized[0]).toMatchObject({ slot: 1, start: '08:00', end: '09:00' });
    expect(normalized[1]).toMatchObject({ slot: 2, start: '10:30', end: '11:30' });
    expect(resolveSlotTime(normalized, 2)).toEqual({ start: '10:30', end: '11:30' });
  });
});

describe('Tarification parser & metadata helpers', () => {
  it('normalizes group names, subgroups, teacher keys, and stavka', () => {
    expect(normalizeGroupNameFromTarification('КМН 9-25-2 (9 РУС+2 КАЗ)')).toBe('КМН 9-25-2');
    expect(detectSubgroupFromSubject('Физ. культура 1 подгр')).toBe(1);
    expect(detectSubgroupFromSubject('Физ. культура 2 подгр')).toBe(2);
    expect(detectSubgroupFromSubject('КМ 7 Алгоритмизация')).toBe(0);
    expect(normalizeTeacherNameKey('Қайратов Әлібек Ұланұлы')).toBe('кайратов алибек уланулы');
    expect(computeStavka(720)).toBe(1);
    expect(computeStavka(1080)).toBe(1.5);
  });

  it('round-trips tarificationMeta inside widgetConfigJson safely', () => {
    const merged = mergeWidgetConfigWithTarification(
      { widgets: [{ id: 'schedule', visible: true }] },
      {
        academicYear: '2026-2027',
        employmentType: 'штатный педагог',
        position: 'педагог',
        education: 'КазНУ',
        diplomaSpecialty: 'Информационные системы',
        diplomaQualification: 'Бакалавр',
        subjectProfile: 'преподаватель спецдисциплин',
        experienceTotalYears: 4,
        experiencePedYears: 3,
        category: 'педагог-модератор',
        sem1Hours: 360,
        sem2Hours: 360,
        theoryHours: 240,
        practiceHours: 360,
        srspHours: 100,
        courseworkHours: 0,
        examHours: 20,
        prodLearningHours: 0,
        studyPracticeHours: 0,
        prodPracticeHours: 0,
        totalHours: 720,
        electiveHours: 0,
        stavka: 1,
        items: [],
      }
    );

    const extracted = extractTarificationMeta(merged);
    expect(extracted?.totalHours).toBe(720);
    expect(extracted?.stavka).toBe(1);
    expect(extracted?.category).toBe('педагог-модератор');
  });

  it('parses synthetic СВОД workbook, merges multi-blocks, skips deducted slices & practice pools', async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('СВОД');

    ws.getRow(9).getCell(12).value = 'Учебная нагрузка на 2026-2027 учебный год';
    ws.getRow(11).getCell(1).value = '№';
    ws.getRow(11).getCell(2).value = 'Фамилия Имя';
    ws.getRow(11).getCell(3).value = 'Штатный или внештатный';

    // Teacher 1 main block
    const r12 = ws.getRow(12);
    r12.getCell(1).value = 1;
    r12.getCell(2).value = 'Тестов Айдос Серикович';
    r12.getCell(3).value = 'штатный педагог';
    r12.getCell(4).value = 'педагог';
    r12.getCell(5).value = 'Тестовый Университет';
    r12.getCell(6).value = '6B06102 Информационные системы';
    r12.getCell(8).value = 'преподаватель спецдисциплин';
    r12.getCell(9).value = 5;
    r12.getCell(10).value = 4;
    r12.getCell(11).value = 'педагог-модератор';
    r12.getCell(12).value = 'Тестов Айдос Серикович';
    r12.getCell(13).value = 'штатный педагог, педагог-модератор';

    // Item 1 under Teacher 1
    const r13 = ws.getRow(13);
    r13.getCell(1).value = 1;
    r13.getCell(12).value = 'КМ 7 Алгоритмизация и программирование.';
    r13.getCell(13).value = 'МПО 11-25-2';
    r13.getCell(15).value = 144;
    r13.getCell(16).value = 56;
    r13.getCell(17).value = 60;
    r13.getCell(18).value = 28;
    r13.getCell(20).value = 8;
    r13.getCell(33).value = 56;
    r13.getCell(34).value = 60;
    r13.getCell(35).value = 28;
    r13.getCell(37).value = 8;
    r13.getCell(41).value = 152;

    // Deducted sub-block (should be skipped to avoid double-counting)
    const r14 = ws.getRow(14);
    r14.getCell(1).value = 1;
    r14.getCell(2).value = 'Тестов Айдос Серикович';
    r14.getCell(3).value = 'штатный педагог';
    r14.getCell(12).value = 'Тестов Айдос Серикович (вычитано до 13.10.26 г.)';
    const r15 = ws.getRow(15);
    r15.getCell(12).value = 'Старая нагрузка';
    r15.getCell(13).value = 'МПО 11-25-2';
    r15.getCell(41).value = 100;

    // Elective sub-block for same teacher (should merge)
    const r16 = ws.getRow(16);
    r16.getCell(1).value = 1;
    r16.getCell(2).value = 'Тестов Айдос Серикович';
    r16.getCell(3).value = 'штатный педагог';
    r16.getCell(12).value = 'Вакансия 12';
    const r17 = ws.getRow(17);
    r17.getCell(12).value = 'Факультатив IT решения для бизнеса';
    r17.getCell(13).value = 'МПО 9-24-2 (9 РУС)';
    r17.getCell(24).value = 24;
    r17.getCell(26).value = 24;
    r17.getCell(34).value = 24;
    r17.getCell(41).value = 24;

    // College-level practice pool divider (must stop attributing rows to teacher 1)
    const r19 = ws.getRow(19);
    r19.getCell(2).value = 'УЧЕБНАЯ ПРАКТИКА';
    r19.getCell(12).value = 'УЧЕБНАЯ ПРАКТИКА';
    const r20 = ws.getRow(20);
    r20.getCell(12).value = 'КМ 1. Учебная практика';
    r20.getCell(13).value = 'МПО 9-25-1';
    r20.getCell(41).value = 108;

    const buf = await wb.xlsx.writeBuffer();
    const parsed = await parseTarificationWorkbook(buf);

    expect(parsed.academicYear).toBe('2026-2027');
    expect(parsed.teachers).toHaveLength(1);
    const t = parsed.teachers[0];
    expect(t.fullName).toBe('Тестов Айдос Серикович');
    expect(t.meta.items).toHaveLength(2);
    expect(t.meta.totalHours).toBe(176);
    expect(t.meta.electiveHours).toBe(24);
    expect(t.meta.items[1].groupName).toBe('МПО 9-24-2');
    expect(t.meta.items[1].isElective).toBe(true);
  });
});
