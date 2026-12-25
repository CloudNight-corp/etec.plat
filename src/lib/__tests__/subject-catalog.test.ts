import { describe, expect, it } from 'vitest';
import {
  computeSubjectCardTotals,
  courseAndTermToRupSemester,
  formatSubjectDisplayByLang,
  getOfficialPeSemesterHours,
  rupSemesterToCourseAndTerm,
  validateSubjectCard,
} from '../subject-catalog-types';

describe('Subject Card & RUP Semester Helpers (prompt-subject-card.md)', () => {
  it('converts RUP semester (1..8) to portal course & term using exact formula', () => {
    expect(rupSemesterToCourseAndTerm(1)).toEqual({ course: 1, term: 1 });
    expect(rupSemesterToCourseAndTerm(2)).toEqual({ course: 1, term: 2 });
    expect(rupSemesterToCourseAndTerm(3)).toEqual({ course: 2, term: 1 });
    expect(rupSemesterToCourseAndTerm(4)).toEqual({ course: 2, term: 2 });
    expect(rupSemesterToCourseAndTerm(5)).toEqual({ course: 3, term: 1 });
    expect(rupSemesterToCourseAndTerm(8)).toEqual({ course: 4, term: 2 });
    expect(courseAndTermToRupSemester(2, 1)).toBe(3);
  });

  it('computes exact example from Section 2: ПМ 1 / КМ 1, РО 1.4/1.5/1.6, 3 & 4 sem = 36+36 = 72h', () => {
    const totals = computeSubjectCardTotals({
      semesters: [3, 4],
      selectedRoCodes: ['РО 1.4', 'РО 1.5', 'РО 1.6'],
      hoursByRoSem: {
        'РО 1.4': { 3: 12, 4: 12 },
        'РО 1.5': { 3: 12, 4: 12 },
        'РО 1.6': { 3: 12, 4: 12 },
      },
    });
    expect(totals.byRo).toEqual({ 'РО 1.4': 24, 'РО 1.5': 24, 'РО 1.6': 24 });
    expect(totals.bySem).toEqual({ 3: 36, 4: 36 });
    expect(totals.grandTotal).toBe(72);

    // Adding 5th semester + 24h on РО 1.6 -> 96h total (matches 3-kartochka-izmeneno-vruchnuyu.png)
    const edited = computeSubjectCardTotals({
      semesters: [3, 4, 5],
      selectedRoCodes: ['РО 1.4', 'РО 1.5', 'РО 1.6'],
      hoursByRoSem: {
        'РО 1.4': { 3: 12, 4: 12 },
        'РО 1.5': { 3: 12, 4: 12 },
        'РО 1.6': { 3: 12, 4: 12, 5: 24 },
      },
    });
    expect(edited.bySem).toEqual({ 3: 36, 4: 36, 5: 24 });
    expect(edited.grandTotal).toBe(96);
  });

  it('formats bilingual Russian (ПМ/РО) and Kazakh (КМ/ОН) subject names cleanly', () => {
    const ru = formatSubjectDisplayByLang({
      moduleKind: 'PRO',
      moduleNum: 1,
      roCodes: ['РО 1.4', 'РО 1.5', 'РО 1.6'],
      nameRu: 'Техническое обслуживание и ремонт вычислительных систем',
      nameKk: 'Есептеу жүйелеріне техникалық қызмет көрсету және жөндеу',
      lang: 'ru',
    });
    const kk = formatSubjectDisplayByLang({
      moduleKind: 'PRO',
      moduleNum: 1,
      roCodes: ['РО 1.4', 'РО 1.5', 'РО 1.6'],
      nameRu: 'Техническое обслуживание и ремонт вычислительных систем',
      nameKk: 'Есептеу жүйелеріне техникалық қызмет көрсету және жөндеу',
      lang: 'kk',
    });
    expect(ru).toBe('ПМ 1. РО 1.4, 1.5, 1.6. Техническое обслуживание и ремонт вычислительных систем');
    expect(kk).toBe('КМ 1. ОН 1.4, 1.5, 1.6. Есептеу жүйелеріне техникалық қызмет көрсету және жөндеу');
  });

  it('validates missing title, module, RO, semester, empty semester hours with exact Russian messages', () => {
    expect(
      validateSubjectCard({
        nameRu: '',
        moduleId: 'KM-1',
        selectedRoCodes: ['РО 1.4'],
        semesters: [3],
        hoursByRoSem: { 'РО 1.4': { 3: 12 } },
      })
    ).toEqual({ ok: false, error: 'Введите название на русском.' });

    expect(
      validateSubjectCard({
        nameRu: 'Тест',
        moduleId: '',
        selectedRoCodes: ['РО 1.4'],
        semesters: [3],
        hoursByRoSem: { 'РО 1.4': { 3: 12 } },
      })
    ).toEqual({ ok: false, error: 'Выберите модуль.' });

    expect(
      validateSubjectCard({
        nameRu: 'Тест',
        moduleId: 'KM-1',
        selectedRoCodes: [],
        semesters: [3],
        hoursByRoSem: {},
      })
    ).toEqual({ ok: false, error: 'Отметьте хотя бы один РО.' });

    expect(
      validateSubjectCard({
        nameRu: 'Тест',
        moduleId: 'KM-1',
        selectedRoCodes: ['РО 1.4'],
        semesters: [3, 5],
        hoursByRoSem: { 'РО 1.4': { 3: 12, 5: 0 } },
      })
    ).toEqual({ ok: false, error: 'Укажите часы за 5 семестр или уберите его.' });
  });

  it('returns official per-semester PE RUP hours (48h in 2nd year sem 1 instead of 120h full year)', () => {
    expect(getOfficialPeSemesterHours({ baseGrade: 9, course: 2, term: 1 })).toBe(48);
    expect(getOfficialPeSemesterHours({ baseGrade: 11, course: 1, term: 1 })).toBe(48);
    expect(getOfficialPeSemesterHours({ baseGrade: 9, course: 1, term: 1 })).toBe(54);
  });
});
