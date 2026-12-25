import type { PrismaClient } from '@prisma/client';
import {
  type AcademicDebtItem,
  getAcademicDebtsReport,
} from '@/lib/academic-debts';
import { compareKzRu } from '@/lib/kz-sort';

export interface GroupedStudentDebt {
  studentId: string;
  studentName: string;
  studentIin: string;
  groupId: string;
  groupName: string;
  course: number;
  tags: string[]; // Deduplicated short badges: РК1, РК2, Сессия, Недопуск, Зачёт
  severity: 'critical' | 'warning';
  items: AcademicDebtItem[];
}

export interface CollegeMetrics {
  debtThreshold: number;
  totalStudents: number;
  activeCount: number;
  grantCount: number;
  paidCount: number;
  academicLeaveCount: number;
  expelledCount: number;
  graduatedCount: number;
  /** Active students with tuitionDebt > debtThreshold — SINGLE SOURCE OF TRUTH across whole app */
  financialDebtorsCount: number;
  /** Sum of tuitionDebt for active debtors > threshold */
  financialDebtorsTotalKzt: number;
  /** Sum of tuitionDebt for all active students */
  activeTotalDebtKzt: number;
  /** Average GPA computed ONLY over active students with gpa > 0 (fixes 0.02 bug) */
  collegeAvgGpa: number | null;
  gradedStudentsCount: number;
  /** Academic debts grouped 1 row per student */
  academicDebtsTotalItems: number;
  academicDebtsUniqueStudents: number;
  failedExamsCount: number;
  failedMidtermsCount: number;
  failedCreditsCount: number;
  groupedAcademicDebts: GroupedStudentDebt[];
  topFinancialDebtors: Array<{
    id: string;
    fullName: string;
    groupName: string;
    tuitionDebt: number;
  }>;
}

export function debtLabelToShortTag(item: AcademicDebtItem): string {
  if (item.debtType === 'FAILED_EXAM' || item.debtType === 'MISSING_EXAM') return 'Сессия';
  if (item.debtType === 'NOT_ADMITTED') return 'Недопуск';
  if (item.debtType === 'FAILED_PK1') return 'РК1';
  if (item.debtType === 'FAILED_PK2') return 'РК2';
  if (item.debtType === 'FAILED_CREDIT') return 'Зачёт';
  return 'РК';
}

export function groupAcademicDebtsByStudent(
  items: AcademicDebtItem[]
): GroupedStudentDebt[] {
  const map = new Map<string, GroupedStudentDebt>();
  for (const item of items) {
    let entry = map.get(item.studentId);
    if (!entry) {
      entry = {
        studentId: item.studentId,
        studentName: item.studentName,
        studentIin: item.iin,
        groupId: item.groupId,
        groupName: item.groupName,
        course: item.course,
        tags: [],
        severity: 'warning',
        items: [],
      };
      map.set(item.studentId, entry);
    }
    entry.items.push(item);
    if (item.severity === 'critical') entry.severity = 'critical';
    const tag = debtLabelToShortTag(item);
    if (!entry.tags.includes(tag)) {
      entry.tags.push(tag);
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === 'critical' ? -1 : 1;
    if (b.items.length !== a.items.length) return b.items.length - a.items.length;
    return compareKzRu(a.studentName, b.studentName);
  });
}

/**
 * Unified server metrics (TZ 2.3 & Section 7):
 * Guaranteed identical counts on Director dashboard, Finance, Registrar, and Sidebar badges.
 */
export async function getCollegeMetrics(
  prisma: PrismaClient
): Promise<CollegeMetrics> {
  const [debtThresholdSetting, students, academicReport] = await Promise.all([
    prisma.systemSetting.findUnique({ where: { key: 'debt_block_threshold_kzt' } }),
    prisma.student.findMany({
      include: {
        user: { select: { fullName: true } },
        group: { select: { name: true } },
      },
    }),
    getAcademicDebtsReport(),
  ]);

  const debtThreshold = Number(debtThresholdSetting?.value || 100000);
  const active = students.filter((s) => s.status === 'ACTIVE');
  const grantCount = active.filter((s) => s.fundingType === 'STATE_GRANT').length;
  const paidCount = active.filter((s) => s.fundingType === 'PAID').length;

  const activeDebtors = active
    .filter((s) => s.tuitionDebt > debtThreshold)
    .sort((a, b) => b.tuitionDebt - a.tuitionDebt);

  const financialDebtorsTotalKzt = activeDebtors.reduce(
    (sum, s) => sum + s.tuitionDebt,
    0
  );
  const activeTotalDebtKzt = active.reduce((sum, s) => sum + s.tuitionDebt, 0);

  // TZ Section 7 bug fix: only average students who actually have grades (gpa > 0)
  const gradedActive = active.filter((s) => s.gpa > 0);
  const collegeAvgGpa =
    gradedActive.length > 0
      ? Math.round(
          (gradedActive.reduce((sum, s) => sum + s.gpa, 0) / gradedActive.length) * 100
        ) / 100
      : null;

  const groupedAcademicDebts = groupAcademicDebtsByStudent(academicReport.items);

  return {
    debtThreshold,
    totalStudents: students.length,
    activeCount: active.length,
    grantCount,
    paidCount,
    academicLeaveCount: students.filter((s) => s.status === 'ACADEMIC_LEAVE').length,
    expelledCount: students.filter((s) => s.status === 'EXPELLED').length,
    graduatedCount: students.filter((s) => s.status === 'GRADUATED').length,
    financialDebtorsCount: activeDebtors.length,
    financialDebtorsTotalKzt,
    activeTotalDebtKzt,
    collegeAvgGpa,
    gradedStudentsCount: gradedActive.length,
    academicDebtsTotalItems: academicReport.stats.totalDebtItems,
    academicDebtsUniqueStudents: groupedAcademicDebts.length,
    failedExamsCount: academicReport.stats.failedExamsCount,
    failedMidtermsCount: academicReport.stats.failedMidtermsCount,
    failedCreditsCount: academicReport.stats.failedCreditsCount,
    groupedAcademicDebts,
    topFinancialDebtors: activeDebtors.map((s) => ({
      id: s.id,
      fullName: s.user.fullName,
      groupName: s.group.name,
      tuitionDebt: s.tuitionDebt,
    })),
  };
}
