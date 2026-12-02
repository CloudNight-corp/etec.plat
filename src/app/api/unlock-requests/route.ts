import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { recalculateStudentGpa } from '@/lib/gpa-service';
import { notifyRoleGroup, notifyStaffUser } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!['TEACHER', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const requests = await prisma.gradeUnlockRequest.findMany({
    where: user.role === 'TEACHER' ? { teacherId: user.id } : undefined,
    include: {
      teacher: { select: { id: true, fullName: true } },
      reviewer: { select: { id: true, fullName: true } },
      grade: {
        include: {
          student: {
            include: {
              user: { select: { fullName: true, iin: true } },
              group: { select: { name: true } },
            },
          },
          stream: {
            include: { subject: true },
          },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  const auditLogs =
    user.role === 'DEPT_HEAD' || user.role === 'ADMIN'
      ? await prisma.auditLog.findMany({
          where: { entityType: 'GRADE' },
          include: {
            actor: { select: { fullName: true } },
            approver: { select: { fullName: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 30,
        })
      : [];

  return NextResponse.json({ requests, auditLogs });
}

const createUnlockSchema = z.object({
  gradeId: z.string().min(1),
  newScore: z.number().min(0).max(100).nullable(),
  newAttendance: z.enum(['PRESENT', 'NU', 'NP']).default('PRESENT'),
  reason: z.string().trim().min(5),
  documentRef: z.string().trim().min(2),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!['TEACHER', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const parsed = createUnlockSchema.parse(body);

    const grade = await prisma.grade.findUnique({
      where: { id: parsed.gradeId },
      include: {
        stream: { include: { subject: true, group: true } },
        student: { include: { user: true } },
      },
    });
    if (!grade) {
      return NextResponse.json({ error: 'Оценка не найдена' }, { status: 404 });
    }
    if (user.role === 'TEACHER' && grade.stream.teacherId !== user.id) {
      return NextResponse.json({ error: 'Нет доступа к этому потоку' }, { status: 403 });
    }

    const requestRecord = await prisma.gradeUnlockRequest.create({
      data: {
        gradeId: grade.id,
        teacherId: user.id,
        oldScore: grade.score,
        newScore: parsed.newAttendance === 'PRESENT' ? parsed.newScore : null,
        oldAttendance: grade.attendance,
        newAttendance: parsed.newAttendance,
        reason: parsed.reason,
        documentRef: parsed.documentRef,
        status: 'PENDING',
      },
    });

    await notifyRoleGroup(
      ['DEPT_HEAD'],
      'Новая заявка на разблокировку оценки',
      `${user.fullName}: ${grade.student.user.fullName} (${grade.stream.subject.nameRu}, ${grade.score ?? grade.attendance} → ${parsed.newScore ?? parsed.newAttendance}), основание: ${parsed.documentRef}`,
      '/unlock-requests',
      'UNLOCK_REQUEST'
    );

    return NextResponse.json({ request: requestRecord }, { status: 201 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: 'Заполните новый балл, причину и номер документа-основания' },
        { status: 400 }
      );
    }
    return NextResponse.json({ error: 'Ошибка создания заявки' }, { status: 500 });
  }
}

const reviewSchema = z.object({
  id: z.string().min(1),
  decision: z.enum(['APPROVED', 'REJECTED']),
  reviewComment: z.string().optional(),
});

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (!['DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json(
      { error: 'Подтверждать разблокировку оценки может только зав. отделением (DEPT_HEAD)' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const parsed = reviewSchema.parse(body);

    const existing = await prisma.gradeUnlockRequest.findUnique({
      where: { id: parsed.id },
      include: {
        grade: {
          include: {
            student: { include: { user: true } },
            stream: { include: { subject: true } },
          },
        },
      },
    });

    if (!existing) {
      return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 });
    }
    if (existing.status !== 'PENDING') {
      return NextResponse.json({ error: 'Заявка уже рассмотрена' }, { status: 400 });
    }

    await prisma.$transaction(async (tx) => {
      await tx.gradeUnlockRequest.update({
        where: { id: existing.id },
        data: {
          status: parsed.decision,
          reviewedBy: user.id,
          reviewComment: parsed.reviewComment || null,
          reviewedAt: new Date(),
        },
      });

      if (parsed.decision === 'APPROVED') {
        await tx.grade.update({
          where: { id: existing.gradeId },
          data: {
            score: existing.newScore,
            attendance: existing.newAttendance ?? 'PRESENT',
            isLocked: true,
            lockedAt: new Date(),
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: 'GRADE',
            entityId: existing.gradeId,
            action: 'GRADE_UNLOCK_APPROVED',
            oldValueJson: {
              score: existing.oldScore,
              attendance: existing.oldAttendance,
            },
            newValueJson: {
              score: existing.newScore,
              attendance: existing.newAttendance,
            },
            actorId: existing.teacherId,
            approverId: user.id,
            reason: existing.reason,
            documentRef: existing.documentRef,
          },
        });
      }
    });

    if (parsed.decision === 'APPROVED') {
      await recalculateStudentGpa(existing.grade.studentId);
    }

    await notifyStaffUser({
      userId: existing.teacherId,
      title:
        parsed.decision === 'APPROVED'
          ? 'Заявка на изменение оценки одобрена'
          : 'Заявка на изменение оценки отклонена',
      body: `${existing.grade.student.user.fullName} • ${existing.grade.stream.subject.nameRu} (${existing.documentRef})`,
      link: `/journal?streamId=${existing.grade.streamId}`,
      type: 'UNLOCK_DECISION',
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: 'Неверные параметры решения' }, { status: 400 });
    }
    return NextResponse.json({ error: 'Ошибка обработки заявки' }, { status: 500 });
  }
}
