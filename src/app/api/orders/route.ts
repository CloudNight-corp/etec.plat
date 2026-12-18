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

  const [orders, students, groups, specialties] = await Promise.all([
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
        specialty: { select: { id: true, code: true, nameRu: true } },
      },
      orderBy: { user: { fullName: 'asc' } },
    }),
    prisma.group.findMany({
      include: {
        specialty: { select: { id: true, code: true, nameRu: true } },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.specialty.findMany({
      select: { id: true, code: true, nameRu: true },
      orderBy: { code: 'asc' },
    }),
  ]);

  return NextResponse.json({ orders, students, groups, specialties });
}

const createOrderSchema = z.object({
  number: z.string().trim().min(2),
  date: z.string().min(4),
  type: z.enum([
    'ENROLLMENT',
    'COURSE_TRANSFER',
    'GROUP_TRANSFER',
    'SPECIALTY_TRANSFER',
    'ACADEMIC_LEAVE',
    'EXPULSION',
    'REINSTATEMENT',
  ]),
  reason: z.string().trim().min(4),
  studentIds: z.array(z.string().min(1)).min(1),
  toGroupId: z.string().optional(),
  toSpecialtyId: z.string().optional(),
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

    // Ensure Postgres OrderType enum has SPECIALTY_TRANSFER (safe outside transaction)
    if (parsed.type === 'SPECIALTY_TRANSFER') {
      try {
        await prisma.$executeRawUnsafe(
          `ALTER TYPE "OrderType" ADD VALUE IF NOT EXISTS 'SPECIALTY_TRANSFER'`
        );
      } catch {
        // Already exists or managed by migration
      }
    }

    const targetGroup = parsed.toGroupId
      ? await prisma.group.findUnique({
          where: { id: parsed.toGroupId },
          include: { specialty: { select: { id: true, code: true, nameRu: true } } },
        })
      : null;

    const targetSpecialty = parsed.toSpecialtyId
      ? await prisma.specialty.findUnique({
          where: { id: parsed.toSpecialtyId },
          select: { id: true, code: true, nameRu: true },
        })
      : targetGroup?.specialty ?? null;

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
        include: {
          specialty: { select: { id: true, code: true, nameRu: true } },
        },
      });

      for (const st of targetStudents) {
        let nextGroupId = st.groupId;
        let nextSpecialtyId = st.specialtyId;
        let nextCourse = st.course;
        let nextStatus: StudentStatus = st.status;

        switch (parsed.type) {
          case 'ENROLLMENT':
          case 'REINSTATEMENT':
            nextStatus = 'ACTIVE';
            if (targetGroup) {
              nextGroupId = targetGroup.id;
              nextSpecialtyId = targetGroup.specialtyId;
            }
            if (parsed.toCourse) nextCourse = parsed.toCourse;
            break;
          case 'COURSE_TRANSFER':
            nextCourse = parsed.toCourse ?? Math.min(4, st.course + 1);
            if (targetGroup) {
              nextGroupId = targetGroup.id;
              nextSpecialtyId = targetGroup.specialtyId;
            }
            break;
          case 'GROUP_TRANSFER':
            if (targetGroup) {
              nextGroupId = targetGroup.id;
              nextSpecialtyId = targetGroup.specialtyId;
            }
            break;
          case 'SPECIALTY_TRANSFER':
            if (targetGroup) {
              nextGroupId = targetGroup.id;
              nextCourse = parsed.toCourse ?? targetGroup.course;
              nextSpecialtyId = targetSpecialty?.id ?? targetGroup.specialtyId;
            } else if (targetSpecialty) {
              nextSpecialtyId = targetSpecialty.id;
              if (parsed.toCourse) nextCourse = parsed.toCourse;
            }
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
            specialtyId: nextSpecialtyId,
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
              specialtyId: st.specialtyId,
              specialtyCode: st.specialty.code,
              course: st.course,
              status: st.status,
            },
            newValueJson: {
              groupId: nextGroupId,
              specialtyId: nextSpecialtyId,
              specialtyCode: targetSpecialty?.code ?? st.specialty.code,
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
