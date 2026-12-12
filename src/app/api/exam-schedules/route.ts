import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { notifyStaffUser } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';

function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const groupIdParam = searchParams.get('groupId') || '';

  let where: Record<string, unknown> = {};
  if (user.role === 'STUDENT' && user.studentProfile) {
    where = { stream: { groupId: user.studentProfile.groupId } };
  } else if (user.role === 'PARENT' && user.parentLinks[0]) {
    const st = await prisma.student.findUnique({
      where: { id: user.parentLinks[0].studentId },
    });
    if (st) where = { stream: { groupId: st.groupId } };
  } else if (user.role === 'TEACHER' && !groupIdParam) {
    where = {
      OR: [{ examinerId: user.id }, { stream: { teacherId: user.id } }],
    };
  } else if (groupIdParam) {
    where = { stream: { groupId: groupIdParam } };
  }

  const exams = await prisma.examSchedule.findMany({
    where,
    include: {
      stream: {
        include: {
          subject: true,
          group: true,
          teacher: { select: { id: true, fullName: true } },
        },
      },
      examiner: { select: { id: true, fullName: true } },
    },
    orderBy: [{ examDate: 'asc' }, { startTime: 'asc' }],
  });

  return NextResponse.json({
    exams,
    canManage: ['DISPATCHER', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role),
  });
}

const createExamSchema = z.object({
  streamId: z.string().min(1),
  examDate: z.string().min(8),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  building: z.string().trim().min(1),
  room: z.string().trim().min(1),
  examinerId: z.string().min(1),
  examType: z.string().trim().min(2).default('Экзамен'),
  notes: z.string().optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = createExamSchema.parse(await req.json());
    const stream = await prisma.stream.findUnique({
      where: { id: parsed.streamId },
      include: { group: true, subject: true },
    });
    if (!stream) {
      return NextResponse.json({ error: 'Поток не найден' }, { status: 404 });
    }

    const dayStart = new Date(`${parsed.examDate.slice(0, 10)}T00:00:00.000Z`);
    const dayEnd = new Date(`${parsed.examDate.slice(0, 10)}T23:59:59.999Z`);
    const sameDay = await prisma.examSchedule.findMany({
      where: { examDate: { gte: dayStart, lte: dayEnd } },
      include: { stream: { include: { group: true } } },
    });

    const newStart = timeToMinutes(parsed.startTime);
    const newEnd = timeToMinutes(parsed.endTime);

    for (const ex of sameDay) {
      const exStart = timeToMinutes(ex.startTime);
      const exEnd = timeToMinutes(ex.endTime);
      const overlaps = newStart < exEnd && exStart < newEnd;
      if (!overlaps) continue;

      if (ex.room.toLowerCase() === parsed.room.toLowerCase() && ex.building === parsed.building) {
        return NextResponse.json(
          { error: `Коллизия аудитории: ${parsed.building}, ауд. ${parsed.room} уже занята в это время` },
          { status: 409 }
        );
      }
      if (ex.examinerId === parsed.examinerId) {
        return NextResponse.json(
          { error: 'Коллизия экзаменатора: преподаватель уже принимает экзамен в это время' },
          { status: 409 }
        );
      }
      if (ex.stream.groupId === stream.groupId) {
        return NextResponse.json(
          { error: `Коллизия группы: у группы ${stream.group.name} уже назначен экзамен в это время` },
          { status: 409 }
        );
      }
    }

    const created = await prisma.examSchedule.create({
      data: {
        streamId: parsed.streamId,
        examDate: new Date(parsed.examDate),
        startTime: parsed.startTime,
        endTime: parsed.endTime,
        building: parsed.building,
        room: parsed.room,
        examinerId: parsed.examinerId,
        examType: parsed.examType,
        notes: parsed.notes || null,
        createdBy: user.id,
      },
    });

    await notifyStaffUser({
      userId: parsed.examinerId,
      title: 'Назначен экзамен в расписании сессии',
      body: `${stream.group.name} • ${stream.subject.nameRu} (${parsed.examDate}, ${parsed.startTime}–${parsed.endTime}, ауд. ${parsed.room})`,
      link: '/schedule',
      type: 'EXAM_SCHEDULE',
    });

    return NextResponse.json({ exam: created }, { status: 201 });
  } catch (err) {
    console.error('[ExamSchedules POST]', err);
    return NextResponse.json({ error: 'Ошибка добавления экзамена' }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  await prisma.examSchedule.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
