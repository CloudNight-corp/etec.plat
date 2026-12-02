import { calculateCumulativeGpa, calculateStreamSummary } from './grading';
import { prisma } from './prisma';

export async function recalculateStudentGpa(studentId: string): Promise<number> {
  const grades = await prisma.grade.findMany({
    where: { studentId },
    include: {
      stream: {
        include: { subject: true },
      },
    },
  });

  const byStream = new Map<string, typeof grades>();
  for (const g of grades) {
    const arr = byStream.get(g.streamId) ?? [];
    arr.push(g);
    byStream.set(g.streamId, arr);
  }

  const courseItems = Array.from(byStream.values()).map((entries) => {
    const subject = entries[0].stream.subject;
    const summary = calculateStreamSummary(entries, subject.controlForm);
    return {
      gpa: summary.gpa,
      credits: subject.credits,
    };
  });

  const gpa = calculateCumulativeGpa(courseItems);
  await prisma.student.update({
    where: { id: studentId },
    data: { gpa },
  });
  return gpa;
}

export async function getGradeLockHours(): Promise<number> {
  const setting = await prisma.systemSetting.findUnique({
    where: { key: 'grade_lock_hours' },
  });
  const parsed = Number(setting?.value ?? 48);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 48;
}
