import ExcelJS from 'exceljs';
import {
  computeStavka,
  type TeacherTarificationItem,
  type TeacherTarificationMeta,
} from './tarification-meta';

export interface ParsedTarificationTeacher {
  fullName: string;
  meta: TeacherTarificationMeta;
}

export interface ParsedTarificationWorkbook {
  academicYear: string;
  sheetName: string;
  teachers: ParsedTarificationTeacher[];
  summary: {
    totalTeachers: number;
    staffCount: number;
    partTimeCount: number;
    totalAnnualHours: number;
    totalStavki: number;
    totalItems: number;
    uniqueSubjects: number;
    uniqueGroups: number;
  };
}

function cellText(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    const obj = v as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return (obj.richText as Array<{ text?: string }>)
        .map((r) => r.text ?? '')
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
    }
    if (obj.result !== undefined && obj.result !== null) {
      return String(obj.result).replace(/\s+/g, ' ').trim();
    }
    if (typeof obj.text === 'string') {
      return obj.text.replace(/\s+/g, ' ').trim();
    }
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    return '';
  }
  return String(v).replace(/\s+/g, ' ').trim();
}

function cellNum(v: unknown): number {
  const raw = cellText(v).replace(/\s+/g, '').replace(',', '.');
  if (!raw) return 0;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

export function normalizeGroupNameFromTarification(rawGroup: string): string {
  return rawGroup
    .replace(/\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectSubgroupFromSubject(subjectName: string): number {
  if (/1\s*подгр/i.test(subjectName)) return 1;
  if (/2\s*подгр/i.test(subjectName)) return 2;
  return 0;
}

export function normalizeTeacherNameKey(name: string): string {
  return name
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/ә/g, 'а')
    .replace(/ғ/g, 'г')
    .replace(/қ/g, 'к')
    .replace(/ң/g, 'н')
    .replace(/ө/g, 'о')
    .replace(/ұ/g, 'у')
    .replace(/ү/g, 'у')
    .replace(/һ/g, 'х')
    .replace(/і/g, 'и')
    .replace(/[^a-zа-я0-9\s]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const STOP_SECTION_RE =
  /^(учебная практика|профессиональная практика|производственная практика|всего|итого|экзам\+|факультативы$)/i;

function isElectiveLabel(text: string): boolean {
  return /факультатив/i.test(text);
}

export async function parseTarificationWorkbook(
  input: ArrayBuffer | Uint8Array | Buffer
): Promise<ParsedTarificationWorkbook> {
  const wb = new ExcelJS.Workbook();
  const buf = Buffer.isBuffer(input)
    ? input
    : input instanceof Uint8Array
    ? Buffer.from(input)
    : Buffer.from(new Uint8Array(input));
  await wb.xlsx.load(buf as unknown as Parameters<typeof wb.xlsx.load>[0]);

  const ws =
    wb.getWorksheet('СВОД') ||
    wb.worksheets.find((s) => /свод/i.test(s.name)) ||
    wb.worksheets.find((s) => s.rowCount > 10) ||
    wb.worksheets[0];

  if (!ws) {
    throw new Error('Лист тарификации не найден в Excel-файле');
  }

  // Detect academic year from header rows 1..11
  let academicYear = '2026-2027';
  for (let r = 1; r <= Math.min(12, ws.rowCount); r++) {
    const row = ws.getRow(r);
    for (let c = 1; c <= Math.min(20, ws.columnCount); c++) {
      const txt = cellText(row.getCell(c).value);
      const m = /(20\d{2}\s*[-–]\s*20\d{2})/.exec(txt);
      if (m) {
        academicYear = m[1].replace(/\s+/g, '').replace('–', '-');
        break;
      }
    }
  }

  // Locate header row (contains "Фамилия Имя")
  let dataStartRow = 12;
  for (let r = 1; r <= Math.min(20, ws.rowCount); r++) {
    const c2 = cellText(ws.getRow(r).getCell(2).value);
    if (/фамилия\s+имя/i.test(c2)) {
      dataStartRow = r + 1;
      break;
    }
  }

  const teachersByKey = new Map<string, ParsedTarificationTeacher>();
  let currentTeacher: ParsedTarificationTeacher | null = null;
  let currentBlockIsDeducted = false;

  for (let r = dataStartRow; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const c1 = cellText(row.getCell(1).value);
    const c2 = cellText(row.getCell(2).value);
    const c3 = cellText(row.getCell(3).value);
    const c4 = cellText(row.getCell(4).value);
    const c5 = cellText(row.getCell(5).value);
    const c6 = cellText(row.getCell(6).value);
    const c7 = cellText(row.getCell(7).value);
    const c8 = cellText(row.getCell(8).value);
    const c9 = cellNum(row.getCell(9).value);
    const c10 = cellNum(row.getCell(10).value);
    const c11 = cellText(row.getCell(11).value);
    const c12 = cellText(row.getCell(12).value);
    const c13 = cellText(row.getCell(13).value);

    // Stop when reaching college-level practice pools or grand totals
    if (!c3 && (STOP_SECTION_RE.test(c2) || STOP_SECTION_RE.test(c12))) {
      currentTeacher = null;
      currentBlockIsDeducted = false;
      continue;
    }

    // Teacher header row: non-empty employment type in col 3 & name in col 2
    if (c3 && c2 && !/^(итого|всего)/i.test(c2)) {
      // Skip pure vacancy rows with no person name
      if (/^вакансия/i.test(c2)) {
        currentTeacher = null;
        currentBlockIsDeducted = false;
        continue;
      }

      // Check if this sub-block is a "вычитано до ..." historical slice (avoid double counting hours)
      const blockLabel = c12 || '';
      currentBlockIsDeducted = /вычитано\s+до/i.test(blockLabel);

      const key = normalizeTeacherNameKey(c2);
      const isSecondBlock = teachersByKey.has(key);

      let entry = teachersByKey.get(key);
      if (!entry) {
        const cleanEmployment = c3.split(',')[0]?.trim() || c3;
        entry = {
          fullName: c2,
          meta: {
            academicYear,
            tarificationNo: /^\d+$/.test(c1) ? Number(c1) : undefined,
            employmentType: cleanEmployment,
            position: c4 || 'педагог',
            education: c5,
            diplomaSpecialty: c6,
            diplomaQualification: c7,
            subjectProfile: c8 || 'преподаватель',
            experienceTotalYears: c9,
            experiencePedYears: c10,
            category: c11 || 'без категории',
            sem1Hours: 0,
            sem2Hours: 0,
            theoryHours: 0,
            practiceHours: 0,
            srspHours: 0,
            courseworkHours: 0,
            examHours: 0,
            prodLearningHours: 0,
            studyPracticeHours: 0,
            prodPracticeHours: 0,
            totalHours: 0,
            electiveHours: 0,
            stavka: 0,
            items: [],
            updatedAt: new Date().toISOString(),
          },
        };
        teachersByKey.set(key, entry);
      } else if (isSecondBlock && c4 && !entry.meta.position.includes(c4)) {
        entry.meta.position = `${entry.meta.position}; ${c4}`;
      }

      currentTeacher = entry;
      continue;
    }

    // Subject/group workload row belonging to currentTeacher
    if (currentTeacher && !c3 && !currentBlockIsDeducted && (c12 || c2) && c13) {
      // Avoid picking up stray non-group headers
      if (/штатн|совмест|почасов|внештат/i.test(c13)) {
        continue;
      }

      const sem1Total = cellNum(row.getCell(15).value);
      const sem1Theory = cellNum(row.getCell(16).value);
      const sem1Practice = cellNum(row.getCell(17).value);
      const sem1Srsp = cellNum(row.getCell(18).value);
      const sem1Course = cellNum(row.getCell(19).value);
      const sem1Exam = cellNum(row.getCell(20).value);
      const sem1ProdLearn = cellNum(row.getCell(21).value);
      const sem1StudyPr = cellNum(row.getCell(22).value);
      const sem1ProdPr = cellNum(row.getCell(23).value);

      const sem2Total = cellNum(row.getCell(24).value);
      const sem2Theory = cellNum(row.getCell(25).value);
      const sem2Practice = cellNum(row.getCell(26).value);
      const sem2Srsp = cellNum(row.getCell(27).value);
      const sem2Course = cellNum(row.getCell(28).value);
      const sem2Exam = cellNum(row.getCell(29).value);
      const sem2ProdLearn = cellNum(row.getCell(30).value);
      const sem2StudyPr = cellNum(row.getCell(31).value);
      const sem2ProdPr = cellNum(row.getCell(32).value);

      const totalTheory = cellNum(row.getCell(33).value) || sem1Theory + sem2Theory;
      const totalPractice = cellNum(row.getCell(34).value) || sem1Practice + sem2Practice;
      const totalSrsp = cellNum(row.getCell(35).value) || sem1Srsp + sem2Srsp;
      const totalCourse = cellNum(row.getCell(36).value) || sem1Course + sem2Course;
      const totalExam = cellNum(row.getCell(37).value) || sem1Exam + sem2Exam;
      const totalProdLearn = cellNum(row.getCell(38).value) || sem1ProdLearn + sem2ProdLearn;
      const totalStudyPr = cellNum(row.getCell(39).value) || sem1StudyPr + sem2StudyPr;
      const totalProdPr = cellNum(row.getCell(40).value) || sem1ProdPr + sem2ProdPr;
      const rowTotal =
        cellNum(row.getCell(41).value) ||
        sem1Total + sem2Total + sem1Exam + sem2Exam;

      if (rowTotal <= 0 && sem1Total <= 0 && sem2Total <= 0) {
        continue;
      }

      const subjectName = (c12 || c2).replace(/\.+$/, '').trim();
      const groupName = normalizeGroupNameFromTarification(c13);
      const subgroup = detectSubgroupFromSubject(subjectName);
      const elective = isElectiveLabel(subjectName);

      const item: TeacherTarificationItem = {
        subjectName,
        groupName,
        groupNameRaw: groupName !== c13 ? c13 : undefined,
        subgroup,
        sem1Total,
        sem1Theory,
        sem1Practice,
        sem1Srsp,
        sem1Exam,
        sem2Total,
        sem2Theory,
        sem2Practice,
        sem2Srsp,
        sem2Exam,
        totalHours: rowTotal,
        isElective: elective,
      };

      currentTeacher.meta.items.push(item);
      currentTeacher.meta.sem1Hours += sem1Total;
      currentTeacher.meta.sem2Hours += sem2Total;
      currentTeacher.meta.theoryHours += totalTheory;
      currentTeacher.meta.practiceHours += totalPractice;
      currentTeacher.meta.srspHours += totalSrsp;
      currentTeacher.meta.courseworkHours += totalCourse;
      currentTeacher.meta.examHours += totalExam;
      currentTeacher.meta.prodLearningHours += totalProdLearn;
      currentTeacher.meta.studyPracticeHours += totalStudyPr;
      currentTeacher.meta.prodPracticeHours += totalProdPr;
      currentTeacher.meta.totalHours += rowTotal;
      if (elective) {
        currentTeacher.meta.electiveHours += rowTotal;
      }
    }
  }

  const teachers = Array.from(teachersByKey.values()).map((t) => {
    t.meta.sem1Hours = Math.round(t.meta.sem1Hours);
    t.meta.sem2Hours = Math.round(t.meta.sem2Hours);
    t.meta.theoryHours = Math.round(t.meta.theoryHours);
    t.meta.practiceHours = Math.round(t.meta.practiceHours);
    t.meta.srspHours = Math.round(t.meta.srspHours);
    t.meta.courseworkHours = Math.round(t.meta.courseworkHours);
    t.meta.examHours = Math.round(t.meta.examHours);
    t.meta.totalHours = Math.round(t.meta.totalHours);
    t.meta.electiveHours = Math.round(t.meta.electiveHours);
    t.meta.stavka = computeStavka(t.meta.totalHours);
    return t;
  });

  const subjectSet = new Set<string>();
  const groupSet = new Set<string>();
  let totalAnnualHours = 0;
  let totalItems = 0;
  let staffCount = 0;
  let partTimeCount = 0;

  for (const t of teachers) {
    totalAnnualHours += t.meta.totalHours;
    totalItems += t.meta.items.length;
    if (/совмест|почасов|внештат/i.test(t.meta.employmentType)) {
      partTimeCount++;
    } else {
      staffCount++;
    }
    for (const item of t.meta.items) {
      subjectSet.add(item.subjectName.toLowerCase());
      groupSet.add(item.groupName.toLowerCase());
    }
  }

  return {
    academicYear,
    sheetName: ws.name,
    teachers,
    summary: {
      totalTeachers: teachers.length,
      staffCount,
      partTimeCount,
      totalAnnualHours,
      totalStavki: computeStavka(totalAnnualHours),
      totalItems,
      uniqueSubjects: subjectSet.size,
      uniqueGroups: groupSet.size,
    },
  };
}
