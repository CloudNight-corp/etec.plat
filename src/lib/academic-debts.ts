import { calculateStreamSummary } from './grading';
import { compareKzRu } from './kz-sort';
import { prisma } from './prisma';
import { isStatusPublished } from './statement-visibility';

export type AcademicDebtType =
  | 'FAILED_EXAM'
  | 'FAILED_PK1'
  | 'FAILED_PK2'
  | 'NOT_ADMITTED'
  | 'FAILED_CREDIT'
  | 'MISSING_EXAM';

export interface AcademicDebtItem {
  id: string;
  studentId: string;
  studentName: string;
  iin: string;
  groupId: string;
  groupName: string;
  course: number;
  fundingType: 'STATE_GRANT' | 'PAID';
  streamId: string;
  subjectCode: string;
  subjectName: string;
  teacherName: string;
  semester: number;
  academicYear: string;
  debtType: AcademicDebtType;
  debtLabel: string;
  score: number | null;
  threshold: number;
  details: string;
  severity: 'critical' | 'warning';
}

export interface AcademicDebtsReport {
  items: AcademicDebtItem[];
  stats: {
    totalDebtItems: number;
    uniqueStudentsCount: number;
    failedExamsCount: number;
    failedMidtermsCount: number;
    failedCreditsCount: number;
  };
  groups: Array<{ id: string; name: string }>;
}

const DEBT_LABELS: Record<AcademicDebtType, string> = {
  FAILED_EXAM: 'Не сдан экзамен',
  FAILED_PK1: 'Не сдан РК1',
  FAILED_PK2: 'Не сдан РК2',
  NOT_ADMITTED: 'Недопуск к экзамену (РД < 50)',
  FAILED_CREDIT: 'Не сдан зачёт / модуль ОН',
  MISSING_EXAM: 'Академ. долг по экзамену / недопуск',
};

export async function getAcademicDebtsReport(filters?: {
  groupId?: string;
  debtType?: string;
  search?: string;
}): Promise<AcademicDebtsReport> {
  const [students, streams, statements, groups] = await Promise.all([
    prisma.student.findMany({
      where: {
        status: 'ACTIVE',
        ...(filters?.groupId ? { groupId: filters.groupId } : {}),
      },
      include: {
        user: { select: { fullName: true, iin: true } },
        group: { select: { id: true, name: true } },
        grades: true,
      },
      orderBy: { user: { fullName: 'asc' } },
    }),
    prisma.stream.findMany({
      where: filters?.groupId ? { groupId: filters.groupId } : undefined,
      include: {
        subject: true,
        group: { select: { id: true, name: true } },
        teacher: { select: { fullName: true } },
      },
    }),
    prisma.gradeStatement.findMany({
      where: {
        // Б-33 «Видимость по статусу»: DRAFT statements never generate academic debts
        status: { in: ['SUBMITTED', 'APPROVED'] },
        ...(filters?.groupId ? { stream: { groupId: filters.groupId } } : {}),
      },
      include: {
        stream: {
          include: {
            subject: true,
            group: { select: { id: true, name: true } },
            teacher: { select: { fullName: true } },
          },
        },
        rows: true,
      },
    }),
    prisma.group.findMany({
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    }),
  ]);

  const items: AcademicDebtItem[] = [];
  const seenKeys = new Set<string>();

  const pushDebt = (item: AcademicDebtItem) => {
    const key = `${item.studentId}:${item.streamId}:${item.debtType}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    items.push(item);
  };

  // 1. Evaluate Journal Grades (RK1, RK2, RD admission rating, Exam)
  for (const st of students) {
    const studentStreams = streams.filter(
      (s) => s.groupId === st.groupId && (s.subgroup === 0 || s.subgroup === st.subgroup)
    );

    for (const stream of studentStreams) {
      const streamGrades = st.grades.filter((g) => g.streamId === stream.id);
      if (streamGrades.length === 0) continue;

      const summary = calculateStreamSummary(streamGrades, stream.subject.controlForm);
      const base = {
        studentId: st.id,
        studentName: st.user.fullName,
        iin: st.user.iin,
        groupId: st.group.id,
        groupName: st.group.name,
        course: st.course,
        fundingType: st.fundingType,
        streamId: stream.id,
        subjectCode: stream.subject.code,
        subjectName: stream.subject.nameRu,
        teacherName: stream.teacher.fullName,
        semester: stream.semester,
        academicYear: stream.academicYear,
        threshold: 50,
      };

      const detailsParts = [
        summary.pk1 !== null ? `РК1: ${summary.pk1}` : null,
        summary.pk2 !== null ? `РК2: ${summary.pk2}` : null,
        summary.rd !== null ? `РД: ${summary.rd}` : null,
        summary.exam !== null ? `Экз: ${summary.exam}` : null,
      ].filter(Boolean);
      const details = detailsParts.join(' • ') || 'Оценки ниже порога';

      if (summary.pk1 !== null && summary.pk1 < 50) {
        pushDebt({
          ...base,
          id: `${st.id}-${stream.id}-pk1`,
          debtType: 'FAILED_PK1',
          debtLabel: DEBT_LABELS.FAILED_PK1,
          score: summary.pk1,
          details,
          severity: 'warning',
        });
      }

      if (summary.pk2 !== null && summary.pk2 < 50) {
        pushDebt({
          ...base,
          id: `${st.id}-${stream.id}-pk2`,
          debtType: 'FAILED_PK2',
          debtLabel: DEBT_LABELS.FAILED_PK2,
          score: summary.pk2,
          details,
          severity: 'warning',
        });
      }

      if (summary.rd !== null && summary.rd < 50) {
        pushDebt({
          ...base,
          id: `${st.id}-${stream.id}-rd`,
          debtType: 'NOT_ADMITTED',
          debtLabel: DEBT_LABELS.NOT_ADMITTED,
          score: summary.rd,
          details,
          severity: 'critical',
        });
      }

      if (
        (summary.exam !== null && summary.exam < 50) ||
        (summary.finalScore !== null && summary.finalScore < 50)
      ) {
        pushDebt({
          ...base,
          id: `${st.id}-${stream.id}-exam`,
          debtType: 'FAILED_EXAM',
          debtLabel: DEBT_LABELS.FAILED_EXAM,
          score: summary.exam ?? summary.finalScore,
          details,
          severity: 'critical',
        });
      }
    }
  }

  // 2. Evaluate Order #130 Statements (Exam & Modular Credit rows)
  const studentMap = new Map(students.map((s) => [s.id, s]));

  for (const stmt of statements) {
    if (!isStatusPublished(stmt.status)) continue;
    for (const row of stmt.rows) {
      const st = studentMap.get(row.studentId);
      if (!st) continue;

      const base = {
        studentId: st.id,
        studentName: st.user.fullName,
        iin: st.user.iin,
        groupId: st.group.id,
        groupName: st.group.name,
        course: st.course,
        fundingType: st.fundingType,
        streamId: stmt.streamId,
        subjectCode: stmt.stream.subject.code,
        subjectName: stmt.stream.subject.nameRu,
        teacherName: stmt.stream.teacher.fullName,
        semester: stmt.stream.semester,
        academicYear: stmt.stream.academicYear,
        threshold: 50,
      };

      if (stmt.type === 'EXAM') {
        if (row.admissionRating !== null && row.admissionRating < 50) {
          pushDebt({
            ...base,
            id: `${row.id}-stmt-rd`,
            debtType: 'NOT_ADMITTED',
            debtLabel: DEBT_LABELS.NOT_ADMITTED,
            score: row.admissionRating,
            details: `Ведомость ${stmt.number} • РД: ${row.admissionRating}`,
            severity: 'critical',
          });
        }
        if (
          (row.examTotalScore !== null && row.examTotalScore < 50) ||
          (row.finalScore !== null && row.finalScore < 50) ||
          row.letter === 'F' ||
          row.letter === 'FX'
        ) {
          pushDebt({
            ...base,
            id: `${row.id}-stmt-exam`,
            debtType: 'FAILED_EXAM',
            debtLabel: DEBT_LABELS.FAILED_EXAM,
            score: row.finalScore ?? row.examTotalScore,
            details: `Ведомость ${stmt.number} • Итог: ${row.finalScore ?? '—'} (${row.letter ?? 'F'})`,
            severity: 'critical',
          });
        }
      } else {
        // CREDIT statement (modular ON 1..5)
        const ros = [row.ro1, row.ro2, row.ro3, row.ro4, row.ro5].filter(
          (v): v is number => typeof v === 'number'
        );
        const failedRoIndex = [row.ro1, row.ro2, row.ro3, row.ro4, row.ro5].findIndex(
          (v) => typeof v === 'number' && v < 50
        );
        if (
          (row.creditScore !== null && row.creditScore < 50) ||
          (row.finalScore !== null && row.finalScore < 50) ||
          (row.roAvg !== null && row.roAvg < 50) ||
          failedRoIndex !== -1
        ) {
          const minScore =
            row.finalScore !== null && row.finalScore < 50
              ? row.finalScore
              : failedRoIndex !== -1
              ? [row.ro1, row.ro2, row.ro3, row.ro4, row.ro5][failedRoIndex] ?? null
              : row.creditScore ?? row.roAvg ?? (ros.length ? Math.min(...ros) : null);

          pushDebt({
            ...base,
            id: `${row.id}-stmt-credit`,
            debtType: 'FAILED_CREDIT',
            debtLabel: DEBT_LABELS.FAILED_CREDIT,
            score: minScore,
            details:
              failedRoIndex !== -1
                ? `Ведомость ${stmt.number} • ОН${failedRoIndex + 1}: ${minScore} (< 50)`
                : `Ведомость ${stmt.number} • Зачёт: ${row.creditScore ?? row.finalScore ?? '—'}`,
            severity: 'critical',
          });
        }
      }
    }
  }

  // Sort critical first, then by group & student name
  items.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    if (a.groupName !== b.groupName) return compareKzRu(a.groupName, b.groupName);
    return compareKzRu(a.studentName, b.studentName);
  });

  // Compute full stats BEFORE type/search filtering (or after group filter)
  const uniqueStudents = new Set(items.map((i) => i.studentId));
  const stats = {
    totalDebtItems: items.length,
    uniqueStudentsCount: uniqueStudents.size,
    failedExamsCount: items.filter(
      (i) => i.debtType === 'FAILED_EXAM' || i.debtType === 'MISSING_EXAM'
    ).length,
    failedMidtermsCount: items.filter(
      (i) =>
        i.debtType === 'FAILED_PK1' ||
        i.debtType === 'FAILED_PK2' ||
        i.debtType === 'NOT_ADMITTED'
    ).length,
    failedCreditsCount: items.filter((i) => i.debtType === 'FAILED_CREDIT').length,
  };

  let filtered = items;
  if (filters?.debtType) {
    if (filters.debtType === 'MIDTERM') {
      filtered = filtered.filter((i) =>
        ['FAILED_PK1', 'FAILED_PK2', 'NOT_ADMITTED'].includes(i.debtType)
      );
    } else if (filters.debtType === 'EXAM') {
      filtered = filtered.filter((i) =>
        ['FAILED_EXAM', 'MISSING_EXAM'].includes(i.debtType)
      );
    } else if (filters.debtType === 'CREDIT') {
      filtered = filtered.filter((i) => i.debtType === 'FAILED_CREDIT');
    } else {
      filtered = filtered.filter((i) => i.debtType === filters.debtType);
    }
  }

  if (filters?.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    filtered = filtered.filter(
      (i) =>
        i.studentName.toLowerCase().includes(q) ||
        i.iin.includes(q) ||
        i.groupName.toLowerCase().includes(q) ||
        i.subjectName.toLowerCase().includes(q) ||
        i.teacherName.toLowerCase().includes(q)
    );
  }

  return { items: filtered, stats, groups };
}

export async function calculateAcademicDebtsSummary() {
  const report = await getAcademicDebtsReport();
  return report.stats;
}
