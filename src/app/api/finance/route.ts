import { PaymentDirection, PaymentType } from '@prisma/client';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { extractContingentMeta } from '@/lib/contingent-meta';
import { prisma } from '@/lib/prisma';

const ACTIVE_CHILD_COOKIE = 'etec_active_child';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const thresholdSetting = await prisma.systemSetting.findUnique({
    where: { key: 'debt_block_threshold_kzt' },
  });
  const debtThreshold = Number(thresholdSetting?.value || 100000);

  // Student or Parent view — own/child balance & statement
  if (user.role === 'STUDENT' || user.role === 'PARENT') {
    const cookieStore = await cookies();
    const activeChildId =
      user.role === 'PARENT'
        ? cookieStore.get(ACTIVE_CHILD_COOKIE)?.value || user.parentLinks[0]?.studentId
        : undefined;
    const studentId =
      user.role === 'STUDENT' ? user.studentProfile?.id : activeChildId;

    if (!studentId) {
      return NextResponse.json({ mode: 'STUDENT', student: null, debtThreshold });
    }

    const student = await prisma.student.findUnique({
      where: { id: studentId },
      include: {
        user: { select: { fullName: true, iin: true } },
        group: true,
        specialty: true,
        payments: { orderBy: { paidAt: 'desc' } },
      },
    });

    return NextResponse.json({
      mode: 'STUDENT',
      debtThreshold,
      student,
    });
  }

  if (
    !['REGISTRAR', 'ADMIN', 'DIRECTOR', 'CURATOR', 'TEACHER', 'DISPATCHER', 'DEPT_HEAD'].includes(
      user.role
    )
  ) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // TZ 5.5: Curator-scoped staff see ONLY their curated groups in Finance
  const isCuratorScoped = ['CURATOR', 'TEACHER', 'DISPATCHER', 'DEPT_HEAD'].includes(user.role);
  const studentWhere = isCuratorScoped
    ? { group: { curatorId: user.id } }
    : {};

  const [students, recentPayments] = await Promise.all([
    prisma.student.findMany({
      where: studentWhere,
      include: {
        user: { select: { fullName: true, iin: true, widgetConfigJson: true } },
        group: true,
        specialty: true,
      },
      orderBy: [{ tuitionDebt: 'desc' }, { user: { fullName: 'asc' } }],
    }),
    prisma.paymentRecord.findMany({
      where: isCuratorScoped
        ? { student: { group: { curatorId: user.id } } }
        : {},
      include: {
        student: { include: { user: { select: { fullName: true } }, group: true } },
        recorder: { select: { fullName: true } },
      },
      orderBy: { paidAt: 'desc' },
      take: 30,
    }),
  ]);

  const enrichedStudents = students.map((s) => ({
    ...s,
    user: { fullName: s.user.fullName, iin: s.user.iin },
    contingentMeta: extractContingentMeta(s.user.widgetConfigJson),
  }));

  // Unified metrics (TZ 2.3 & 7): match Director Dashboard & Sidebar (ACTIVE students only)
  const activeEnriched = enrichedStudents.filter((s) => s.status === 'ACTIVE');
  const activeDebtorsAbove = activeEnriched.filter((s) => s.tuitionDebt > debtThreshold);

  const totals = {
    totalFee: activeEnriched.reduce((a, s) => a + s.tuitionFee, 0),
    totalPaid: activeEnriched.reduce((a, s) => a + s.tuitionPaid, 0),
    totalDebt: activeDebtorsAbove.reduce((a, s) => a + s.tuitionDebt, 0),
    debtorsAboveThreshold: activeDebtorsAbove.length,
    debtorsAny: activeEnriched.filter((s) => s.tuitionDebt > 0).length,
    scholarshipRecipients: activeEnriched.filter((s) => s.scholarshipAssigned).length,
    paidStudentsCount: activeEnriched.filter((s) => s.fundingType === 'PAID').length,
    discountsCount: activeEnriched.filter((s) => Boolean(s.contingentMeta?.discountPercent)).length,
  };

  return NextResponse.json({
    mode: 'STAFF',
    canEdit: ['REGISTRAR', 'ADMIN'].includes(user.role),
    debtThreshold,
    totals,
    students: enrichedStudents,
    recentPayments,
  });
}

const paymentSchema = z.object({
  studentId: z.string().min(1),
  type: z.enum(['TUITION', 'RETAKE', 'REPEAT', 'PENALTY', 'OTHER']).default('TUITION'),
  direction: z.enum(['CHARGE', 'PAYMENT']).default('PAYMENT'),
  amount: z.number().int().positive(),
  description: z.string().trim().min(2),
  receiptNo: z.string().optional(),
  paidAt: z.string().optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = paymentSchema.parse(await req.json());
    const student = await prisma.student.findUnique({ where: { id: parsed.studentId } });
    if (!student) {
      return NextResponse.json({ error: 'Студент не найден' }, { status: 404 });
    }

    const record = await prisma.$transaction(async (tx) => {
      const rec = await tx.paymentRecord.create({
        data: {
          studentId: parsed.studentId,
          type: parsed.type as PaymentType,
          direction: parsed.direction as PaymentDirection,
          amount: parsed.amount,
          description: parsed.description,
          receiptNo: parsed.receiptNo || null,
          paidAt: parsed.paidAt ? new Date(parsed.paidAt) : new Date(),
          recordedBy: user.id,
        },
      });

      const nextFee =
        parsed.direction === 'CHARGE'
          ? student.tuitionFee + parsed.amount
          : student.tuitionFee;
      const nextPaid =
        parsed.direction === 'PAYMENT'
          ? student.tuitionPaid + parsed.amount
          : student.tuitionPaid;
      const nextDebt = Math.max(0, nextFee - nextPaid);

      await tx.student.update({
        where: { id: student.id },
        data: {
          tuitionFee: nextFee,
          tuitionPaid: nextPaid,
          tuitionDebt: nextDebt,
        },
      });

      return rec;
    });

    return NextResponse.json({ record }, { status: 201 });
  } catch (err) {
    console.error('[Finance POST]', err);
    return NextResponse.json({ error: 'Ошибка проведения операции' }, { status: 400 });
  }
}
