import { OrderType, StudentStatus } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const [orders, students, groups] = await Promise.all([
    prisma.order.findMany({
      include: {
        creator: { select: { fullName: true } },
        items: {
          include: {
            student: { include: { user: { select: { fullName: true, iin: true } } } },
            fromGroup: { select: { name: true } },
            toGroup: { select: { name: true } },
          },
        },
      },
      orderBy: { date: 'desc' },
    }),
    prisma.student.findMany({
      include: {
        user: { select: { fullName: true, iin: true } },
        group: { select: { id: true, name: true } },
      },
      orderBy: { user: { fullName: 'asc' } },
    }),
    prisma.group.findMany({ orderBy: { name: 'asc' } }),
  ]);

  return NextResponse.json({ orders, students, groups });
}

const createOrderSchema = z.object({
  number: z.string().trim().min(2),
  date: z.string().min(4),
  type: z.enum([
    'ENROLLMENT',
    'COURSE_TRANSFER',
    'GROUP_TRANSFER',
    'ACADEMIC_LEAVE',
    'EXPULSION',
    'REINSTATEMENT',
  ]),
  reason: z.string().trim().min(4),
  studentIds: z.array(z.string().min(1)).min(1),
  toGroupId: z.string().optional(),
  toCourse: z.number().int().min(1).max(4).optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = createOrderSchema.parse(await req.json());

    const order = await prisma.$transaction(async (tx) => {
      const createdOrder = await tx.order.create({
        data: {
          number: parsed.number,
          date: new Date(parsed.date),
          type: parsed.type as OrderType,
          reason: parsed.reason,
          createdBy: user.id,
        },
      });

      const targetStudents = await tx.student.findMany({
        where: { id: { in: parsed.studentIds } },
      });

      for (const st of targetStudents) {
        let nextGroupId = st.groupId;
        let nextCourse = st.course;
        let nextStatus: StudentStatus = st.status;

        switch (parsed.type) {
          case 'ENROLLMENT':
          case 'REINSTATEMENT':
            nextStatus = 'ACTIVE';
            if (parsed.toGroupId) nextGroupId = parsed.toGroupId;
            if (parsed.toCourse) nextCourse = parsed.toCourse;
            break;
          case 'COURSE_TRANSFER':
            nextCourse = parsed.toCourse ?? Math.min(4, st.course + 1);
            if (parsed.toGroupId) nextGroupId = parsed.toGroupId;
            break;
          case 'GROUP_TRANSFER':
            if (parsed.toGroupId) nextGroupId = parsed.toGroupId;
            break;
          case 'ACADEMIC_LEAVE':
            nextStatus = 'ACADEMIC_LEAVE';
            break;
          case 'EXPULSION':
            nextStatus = 'EXPELLED';
            break;
        }

        await tx.orderItem.create({
          data: {
            orderId: createdOrder.id,
            studentId: st.id,
            fromGroupId: st.groupId,
            toGroupId: nextGroupId,
            fromCourse: st.course,
            toCourse: nextCourse,
            fromStatus: st.status,
            toStatus: nextStatus,
          },
        });

        await tx.student.update({
          where: { id: st.id },
          data: {
            groupId: nextGroupId,
            course: nextCourse,
            status: nextStatus,
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: 'STUDENT',
            entityId: st.id,
            action: `ORDER_${parsed.type}`,
            oldValueJson: {
              groupId: st.groupId,
              course: st.course,
              status: st.status,
            },
            newValueJson: {
              groupId: nextGroupId,
              course: nextCourse,
              status: nextStatus,
            },
            actorId: user.id,
            reason: parsed.reason,
            documentRef: parsed.number,
          },
        });
      }

      return createdOrder;
    });

    return NextResponse.json({ order }, { status: 201 });
  } catch (err) {
    console.error('[Orders POST]', err);
    return NextResponse.json(
      { error: 'Ошибка проведения приказа (проверьте уникальность номера)' },
      { status: 400 }
    );
  }
}
