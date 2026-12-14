import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { parseNobdCsv } from '../excel-import';
import {
  evaluateStudentSummary,
  generateGroupSummaryXlsx,
  generateOrder130CreditXlsx,
  generateOrder130ExamXlsx,
} from '../statements-export';

describe('evaluateStudentSummary (scholarship & debt rules)', () => {
  it('assigns ENHANCED scholarship (green) when grant student has all 5s (>=90)', () => {
    const res = evaluateStudentSummary({
      fundingType: 'STATE_GRANT',
      tuitionDebt: 0,
      debtThreshold: 100000,
      scores: [95, 92, 90, 98],
    });
    expect(res.tier).toBe('ENHANCED');
    expect(res.count5).toBe(4);
    expect(res.qualityPercent).toBe(100);
    expect(res.excelBgArgb).toBe('FFDCFCE7');
  });

  it('assigns STANDARD scholarship (white) when grant student has 4s and 5s without 3s', () => {
    const res = evaluateStudentSummary({
      fundingType: 'STATE_GRANT',
      tuitionDebt: 0,
      debtThreshold: 100000,
      scores: [92, 84, 75, 70],
    });
    expect(res.tier).toBe('STANDARD');
    expect(res.count5).toBe(1);
    expect(res.count4).toBe(3);
    expect(res.count3).toBe(0);
    expect(res.excelBgArgb).toBe('FFFFFFFF');
  });

  it('assigns LOST scholarship (brown) when grant student has any 3 (<70)', () => {
    const res = evaluateStudentSummary({
      fundingType: 'STATE_GRANT',
      tuitionDebt: 0,
      debtThreshold: 100000,
      scores: [95, 88, 64, 90],
    });
    expect(res.tier).toBe('LOST');
    expect(res.count3).toBe(1);
    expect(res.excelBgArgb).toBe('FFD7B899');
  });

  it('flags PAID_DEBT when paid student owes more than 100,000 KZT', () => {
    const res = evaluateStudentSummary({
      fundingType: 'PAID',
      tuitionDebt: 180000,
      debtThreshold: 100000,
      scores: [86, 82],
    });
    expect(res.tier).toBe('PAID_DEBT');
    expect(res.debtAlert).toBe(true);
    expect(res.excelBgArgb).toBe('FFFEE2E2');
  });
});

describe('parseNobdCsv (UTF-16LE TAB-delimited NOBD export)', () => {
  it('decodes UTF-16LE with BOM and parses NOBD columns accurately', () => {
    const header = [
      'ID контингента',
      'ИИН',
      'Фамилия',
      'Имя',
      'Отчество',
      'Код группы [6159]',
      'Курс обучения [5802]',
      'Язык обучения [209]',
      'Специальность [speciality_a]',
      'Квалификация [qualification_a]',
      'Обучение за счет средств [6662]',
      'Стоимость обучения, тысяч тенге [6663]',
      'Назначена стипендия [447]',
      'Информация о начислении и размер стипендии, тенге [470]',
      'Находится в академическом отпуске [6754]',
      'Обучается в рамках дуального обучения [6390]',
    ].join('\t');

    const row1 = [
      '3760641',
      '070515550999',
      'Иванов',
      'Алексей',
      'Сергеевич',
      'МПО 9-24-2',
      '2 курс',
      'русский',
      '06130100 Программное обеспечение (по видам)*',
      '4S06130103 Разработчик программного обеспечения',
      'МБ',
      '',
      'Да',
      '[{dimensions={38251=01, 101=1}, value=43574}]',
      'нет',
      'Да',
    ].join('\t');

    const row2 = [
      '3760642',
      '070616650888',
      'Ахметова',
      'Айдана',
      '',
      'МОПУАТО 9-25-2',
      '1 курс',
      'казахский',
      '10410300 Организация перевозок',
      '4S10410302 Техник',
      'самофинансирование',
      '500',
      'Нет',
      '',
      'нет',
      'Нет',
    ].join('\t');

    const content = `${header}\r\n${row1}\r\n${row2}\r\n`;
    const bom = Buffer.from([0xff, 0xfe]);
    const buf = Buffer.concat([bom, Buffer.from(content, 'utf16le')]);

    const parsed = parseNobdCsv(buf);
    expect(parsed).toHaveLength(2);

    expect(parsed[0].iin).toBe('070515550999');
    expect(parsed[0].fullName).toBe('Иванов Алексей Сергеевич');
    expect(parsed[0].groupName).toBe('МПО 9-24-2');
    expect(parsed[0].specialtyCode).toBe('06130100');
    expect(parsed[0].fundingSource).toBe('MB');
    expect(parsed[0].scholarshipAssigned).toBe(true);
    expect(parsed[0].scholarshipAmount).toBe(43574);
    expect(parsed[0].isDualEducation).toBe(true);
    expect(parsed[0].errors).toHaveLength(0);

    expect(parsed[1].fundingType).toBe('PAID');
    expect(parsed[1].fundingSource).toBe('PAID');
    expect(parsed[1].tuitionFee).toBe(500000);
    expect(parsed[1].studyLanguage).toBe('kk');
    expect(parsed[1].errors).toHaveLength(0);
  });
});

describe('Order #130 & Group Summary Excel templates', () => {
  it('generates Credit, Exam, and Summary workbooks matching exact official layouts', async () => {
    const creditBuf = await generateOrder130CreditXlsx({
      number: 'ВЗ-2026-001',
      academicYear: '2026-2027',
      subjectCode: 'ПМ 04',
      subjectName: 'Разработка Web-приложений',
      course: 2,
      semester: 1,
      groupName: 'ИС-21-А',
      specialtyText: '06130100 Программное обеспечение',
      teacherName: 'Сулейменова Дана Аскаровна',
      examDate: new Date('2026-12-18'),
      rows: [
        {
          index: 1,
          fullName: 'Алибеков Арман Даниярович',
          ro1: 95,
          ro2: 92,
          ro3: 94,
          ro4: 96,
          ro5: 93,
          roAvg: 94,
          creditScore: 95,
          finalScore: 94.4,
          letter: 'A-',
          gpa: 3.67,
          traditional: 'Отлично',
        },
      ],
    });
    const wbCredit = new ExcelJS.Workbook();
    await wbCredit.xlsx.load(creditBuf as unknown as ArrayBuffer);
    const wsC = wbCredit.getWorksheet('Лист1');
    expect(wsC).toBeDefined();
    expect(String(wsC?.getCell('A5').value)).toContain('Аралық бағалау ведомосы');
    expect(wsC?.getCell('B17').value).toBe('Алибеков Арман Даниярович');
    expect(wsC?.getCell('D17').value).toBe(95);

    const examBuf = await generateOrder130ExamXlsx({
      number: 'ВЭ-2026-001',
      subjectCode: 'ПМ 04',
      subjectName: 'Разработка Web-приложений',
      course: 2,
      semester: 1,
      groupName: 'ИС-21-А',
      specialtyText: '06130100 Программное обеспечение',
      qualificationText: 'Техник-программист',
      examinerName: 'Сулейменова Дана Аскаровна',
      examDate: new Date('2026-12-22'),
      rows: [
        {
          index: 1,
          fullName: 'Алибеков Арман Даниярович',
          admissionRating: 94,
          ticketNumber: 'Б-04',
          writtenScore: 96,
          oralScore: 95,
          examTotalScore: 95.5,
          finalScore: 94.6,
          letter: 'A-',
          gpa: 3.67,
        },
      ],
    });
    const wbExam = new ExcelJS.Workbook();
    await wbExam.xlsx.load(examBuf as unknown as ArrayBuffer);
    const wsE = wbExam.getWorksheet('Лист1');
    expect(wsE).toBeDefined();
    expect(String(wsE?.getCell('E1').value)).toContain('№ 130');
    expect(wsE?.getCell('E16').value).toBe('Алибеков Арман Даниярович');
    expect(wsE?.getCell('D16').value).toBe('Б-04');

    const summaryBuf = await generateGroupSummaryXlsx({
      academicYear: '2026-2027',
      groupName: 'ИС-21-А',
      course: 2,
      semester: 1,
      periodLabel: 'За 1 учебный год',
      subjects: [
        {
          streamId: 's1',
          subjectCode: 'ПМ 04',
          subjectName: 'Разработка Web-приложений',
          hoursTotal: 150,
          controlFormLabel: 'Экзамен',
        },
      ],
      students: [
        {
          index: 1,
          studentId: 'st1',
          fullName: 'Алибеков Арман Даниярович',
          fundingType: 'STATE_GRANT',
          fundingSource: 'MB',
          tuitionDebt: 0,
          scoresByStream: { s1: { score: 95, letter: 'A', trad5: 5 } },
          evaluation: evaluateStudentSummary({
            fundingType: 'STATE_GRANT',
            tuitionDebt: 0,
            debtThreshold: 100000,
            scores: [95],
          }),
        },
      ],
    });
    const wbSum = new ExcelJS.Workbook();
    await wbSum.xlsx.load(summaryBuf as unknown as ArrayBuffer);
    const wsS = wbSum.getWorksheet('Лист1');
    expect(wsS).toBeDefined();
    expect(wsS?.getCell('A1').value).toBe('СВОДНАЯ ВЕДОМОСТЬ');
    expect(wsS?.getCell('B10').value).toBe('Алибеков Арман Даниярович');
    expect(wsS?.getCell('C10').value).toBe(95);
    expect(wsS?.getCell('D10').value).toBe(5);
  });
});
