import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import {
  mergeContingentSources,
  normalizeGroupName,
  parseContingentFile,
  parseNobdCsv,
  sanitizeIin,
} from '../excel-import';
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
    expect(res.excelBgArgb).toBe('FFDCF7E6');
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
    expect(res.excelBgArgb).toBe('FFFFF0B8');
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
    expect(res.excelBgArgb).toBe('FFFFDCDC');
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
    const wsC = wbCredit.getWorksheet('Зачётная ведомость');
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
    const wsE = wbExam.getWorksheet('Экзаменационная ведомость');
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
    const wsS = wbSum.getWorksheet('Сводная ведомость');
    expect(wsS).toBeDefined();
    expect(wsS?.getCell('A1').value).toBe('СВОДНАЯ ВЕДОМОСТЬ');
    expect(wsS?.getCell('B10').value).toBe('Алибеков Арман Даниярович');
    expect(wsS?.getCell('C10').value).toBe(95);
    expect(wsS?.getCell('D10').value).toBe(5);
  });
});

describe('ETEC multi-sheet contingent parser & NOBD CSV merge', () => {
  it('sanitizes 11-digit IINs and detects scientific notation corruption', () => {
    expect(sanitizeIin('70515550999')).toEqual({ iin: '070515550999', corrupted: false });
    expect(sanitizeIin('100 813551315')).toEqual({ iin: '100813551315', corrupted: false });
    expect(sanitizeIin('1,00401E+11')).toEqual({ iin: '', corrupted: true });
  });

  it('normalizes group names with spacing quirks, dashes, previous groups, and ДО suffix', () => {
    expect(normalizeGroupName('МТОРА Э 9-25-1')).toEqual({
      groupName: 'МТОРАЭ 9-25-1',
      previousGroup: undefined,
      isDistanceGroup: false,
    });
    expect(normalizeGroupName('КПО 9-23-1 после МВТиИС 9-23-1')).toEqual({
      groupName: 'КПО 9-23-1',
      previousGroup: 'МВТиИС 9-23-1',
      isDistanceGroup: false,
    });
    expect(normalizeGroupName('Уи А 9-24-2 дс')).toEqual({
      groupName: 'УиА 9-24-2',
      previousGroup: undefined,
      isDistanceGroup: true,
    });
    expect(normalizeGroupName('МПО 9–22–1')).toEqual({
      groupName: 'МПО 9-22-1',
      previousGroup: undefined,
      isDistanceGroup: false,
    });
  });

  it('parses ETEC workbook + merges NOBD CSV social categories, discounts, debtors, and orders', async () => {
    const wb = new ExcelJS.Workbook();
    const ws4 = wb.addWorksheet('26-27 для журналов прав');
    ws4.addRow(['№', '№ гр', 'Куратор ст', 'БИН', 'Тел', '3W', '4S', 'СТИПЕНДИЯ', 'ФИО', 'иногородние', 'ИИН', 'Спец', 'Период', 'Стоимость', 'Финансирование', 'Стипендия', 'Примечание', 'Оплата', 'Уведомление']);
    // Group header
    ws4.addRow(['', '', '', '', '', '', '', 'Тестовый Куратор Иванович', 'Группа: МПО 9-25-1']);
    // Grant orphan with +30% stipend
    ws4.addRow(['1', '1', '', '', '', '', '', '30% ПОВЫШ', 'Тестов Арман СИРОТА', 'иногородние', '100401550111', '06130100 Программное обеспечение', 'дата зачисления: 28.08.2025;', '2025-2026-33518,65', 'образовательный грант', '2025-2026-54465', 'Пр № 10-Л от 24.09.25 г. Выплата за питание', '', '']);
    // Paid section
    ws4.addRow(['', '', '', '', '', '', '', '', 'ПЛАТНОЕ ОТДЕЛЕНИЕ']);
    // Paid debtor with discount & notification
    ws4.addRow(['2', '2', '', '', '', '', '', '', 'Тестова Алина', '', '080512650222', '06130100 Программное обеспечение', '', '500000', 'платная основа', '', 'Пр № 112/2-Л от 30.09.26 г О предоставлении скидки 10%', 'НЕТ ОПЛАТЫ', 'УВЕДОМЛЕНИЕ']);
    // Expelled student
    ws4.addRow(['3', '3', '', '', '', '', '', 'Пр № 118-Л от 30.10.26 г. Отчислен за неуспеваемость', 'Тестов Бекзат', '', '080613550333', '06130100 Программное обеспечение', '', '500000', 'платная основа', '', '', '', '']);

    const xlsxBuf = Buffer.from(await wb.xlsx.writeBuffer());
    const parsedXlsx = await parseContingentFile(xlsxBuf, 'work.xlsx');
    expect(parsedXlsx.format).toBe('ETEC_XLSX');
    expect(parsedXlsx.rows).toHaveLength(3);

    // NOBD CSV with scientific-notation IIN for student 1 + large family flag
    const csvHeader = [
      'ID контингента', 'ИИН', 'Фамилия', 'Имя', 'Отчество', 'Код группы [6159]',
      'Курс обучения [5802]', 'Язык обучения [209]', 'Специальность [speciality_a]',
      'Обучение за счет средств [6662]', 'Из многодетной семьи [7822]', 'Получатель адресной социальной помощи [7064]',
    ].join('\t');
    const csvRow1 = [
      '90001', '1,00401E+11', 'Тестов', 'Арман', '', 'МПО 9-25-1',
      '2 курс', 'казахский', '06130100 Программное обеспечение', 'МБ', 'Да', 'Да',
    ].join('\t');
    const csvBuf = Buffer.from(`${csvHeader}\n${csvRow1}\n`, 'utf8');
    const parsedCsv = parseNobdCsv(csvBuf);
    expect(parsedCsv[0].iinCorrupted).toBe(true);

    const merged = mergeContingentSources(parsedXlsx.rows, parsedCsv);
    expect(merged).toHaveLength(3);

    const st1 = merged.find((r) => r.iin === '100401550111')!;
    expect(st1.fullName).toBe('Тестов Арман');
    expect(st1.curatorName).toBe('Тестовый Куратор Иванович');
    expect(st1.studyLanguage).toBe('kk');
    expect(st1.nobdId).toBe('90001');
    expect(st1.specialCategories).toEqual(
      expect.arrayContaining(['ORPHAN', 'ELEVATED_30', 'NON_RESIDENT', 'HOT_MEALS', 'LARGE_FAMILY', 'ASP'])
    );

    const st2 = merged.find((r) => r.iin === '080512650222')!;
    expect(st2.discountPercent).toBe(10);
    expect(st2.tuitionFee).toBe(450000);
    expect(st2.tuitionDebt).toBe(450000);
    expect(st2.paymentStatus).toBe('NOTICE_SENT');
    expect(st2.specialCategories).toEqual(expect.arrayContaining(['DISCOUNT', 'PAYMENT_NOTICE', 'PAYMENT_UNPAID']));

    const st3 = merged.find((r) => r.iin === '080613550333')!;
    expect(st3.status).toBe('EXPELLED');
    expect(st3.orders.some((o) => o.type === 'EXPULSION' && o.number === '№118-Л/2026')).toBe(true);
  });
});
