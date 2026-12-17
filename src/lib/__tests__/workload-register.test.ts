import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { buildWorkloadRegisterWorkbook } from '@/lib/workload-register-export';

describe('Order №130 Appendix 7 Teacher Teaching-Hours Register (.xlsx)', () => {
  it('generates all 10 months, both half-year summaries, valid formulas, and caps hours at plan', async () => {
    const buf = await buildWorkloadRegisterWorkbook({
      teacherFullName: 'Рамазанов Есімхан Ермекұлы',
      academicYear: '2026-2027',
      tarificationMeta: {
        academicYear: '2026-2027',
        employmentType: 'штатный педагог',
        position: 'педагог',
        education: 'КазНУ',
        diplomaSpecialty: 'Информационные системы',
        diplomaQualification: 'Бакалавр',
        subjectProfile: 'преподаватель спецдисциплин',
        experienceTotalYears: 5,
        experiencePedYears: 4,
        category: 'педагог-модератор',
        sem1Hours: 180,
        sem2Hours: 72,
        theoryHours: 60,
        practiceHours: 140,
        srspHours: 52,
        courseworkHours: 0,
        examHours: 0,
        prodLearningHours: 0,
        studyPracticeHours: 0,
        prodPracticeHours: 0,
        totalHours: 252,
        electiveHours: 0,
        stavka: 0.35,
        items: [
          {
            subjectName: 'КМ 7 Алгоритмизация и программирование',
            groupName: 'МПО 11-25-2',
            subgroup: 0,
            sem1Total: 144,
            sem1Theory: 40,
            sem1Practice: 80,
            sem1Srsp: 24,
            sem1Exam: 0,
            sem2Total: 0,
            sem2Theory: 0,
            sem2Practice: 0,
            sem2Srsp: 0,
            sem2Exam: 0,
            totalHours: 144,
          },
          {
            subjectName: 'КМ 1 Техническое обслуживание вычислительных систем',
            groupName: 'МПО 9-25-2',
            subgroup: 0,
            sem1Total: 36,
            sem1Theory: 10,
            sem1Practice: 20,
            sem1Srsp: 6,
            sem1Exam: 0,
            sem2Total: 72,
            sem2Theory: 10,
            sem2Practice: 40,
            sem2Srsp: 22,
            sem2Exam: 0,
            totalHours: 108,
          },
        ],
      },
      schedules: [
        { dayOfWeek: 1, groupName: 'МПО 11-25-2', subjectName: 'КМ 7 Алгоритмизация и программирование', classType: 'LAB', hours: 4 },
        { dayOfWeek: 2, groupName: 'МПО 11-25-2', subjectName: 'КМ 7 Алгоритмизация и программирование', classType: 'LAB', hours: 6 },
        { dayOfWeek: 3, groupName: 'МПО 11-25-2', subjectName: 'КМ 7 Алгоритмизация и программирование', classType: 'LAB', hours: 4 },
        { dayOfWeek: 5, groupName: 'МПО 11-25-2', subjectName: 'КМ 7 Алгоритмизация и программирование', classType: 'LAB', hours: 4 },
        { dayOfWeek: 1, groupName: 'МПО 9-25-2', subjectName: 'КМ 1 Техническое обслуживание вычислительных систем', classType: 'LECTURE', hours: 2 },
        { dayOfWeek: 2, groupName: 'МПО 9-25-2', subjectName: 'КМ 1 Техническое обслуживание вычислительных систем', classType: 'LECTURE', hours: 2 },
      ],
    });

    expect(buf.byteLength).toBeGreaterThan(8000);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    expect(ws).toBeTruthy();

    let allText = '';
    let formulaCount = 0;
    let badFormulaCount = 0;
    let sepRow1Result = 0;

    ws.eachRow((row) => {
      row.eachCell((cell) => {
        const v = cell.value;
        if (typeof v === 'string') {
          allText += ' ' + v;
          if (v.includes('#NAME?') || v.includes('#REF!')) badFormulaCount++;
        } else if (v && typeof v === 'object' && 'formula' in v) {
          formulaCount++;
          const f = String(v.formula || '');
          if (f.includes('#REF!') || f.includes('anchorarray')) badFormulaCount++;
          if (Number(cell.col) === 36 && typeof v.result === 'number' && sepRow1Result === 0 && v.result > 0) {
            sepRow1Result = v.result;
          }
        }
      });
    });

    expect(allText).toContain('№130 бұйрығына 7-қосымша');
    expect(allText).toContain('Рамазанов Есімхан Ермекұлы');
    expect(allText).toContain('ЗА СЕНТЯБРЬ');
    expect(allText).toContain('ЗА ОКТЯБРЬ');
    expect(allText).toContain('ЗА НОЯБРЬ');
    expect(allText).toContain('ЗА ДЕКАБРЬ');
    expect(allText).toContain('ЗА 1 ПОЛУГОДИЕ');
    expect(allText).toContain('ЗА ЯНВАРЬ');
    expect(allText).toContain('ЗА ИЮНЬ');
    expect(allText).toContain('ЗА 2 ПОЛУГОДИЕ');
    expect(allText).toContain('КМ 7');
    expect(allText).toContain('МПО 11-25-2');
    expect(formulaCount).toBeGreaterThan(300);
    expect(badFormulaCount).toBe(0);
    expect(sepRow1Result).toBeGreaterThan(0);
    expect(sepRow1Result).toBeLessThanOrEqual(144);
  });
});
