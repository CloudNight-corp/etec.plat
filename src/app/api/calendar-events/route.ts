import { CalendarEventType } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const academicOnly = searchParams.get('academicOnly') === '1';

  const events = await prisma.academicCalendarEvent.findMany({
    where: academicOnly
      ? { isAcademicCalendar: true }
      : {
          OR: [
            { eventType: { not: 'PERSONAL' } },
            { createdBy: user.id },
          ],
        },
    include: {
      creator: { select: { id: true, fullName: true } },
    },
    orderBy: { startDate: 'asc' },
  });

  return NextResponse.json({ events });
}

const createEventSchema = z.object({
  title: z.string().trim().min(2),
  description: z.string().optional(),
  eventType: z
    .enum(['PERSONAL', 'PK', 'EXAM', 'ACADEMIC', 'TESTING', 'EVENT'])
    .default('PERSONAL'),
  startDate: z.string().min(4),
  endDate: z.string().optional(),
  academicYear: z.string().default('2026-2027'),
  semester: z.number().int().min(1).max(2).optional(),
  isAcademicCalendar: z.boolean().default(false),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const parsed = createEventSchema.parse(await req.json());
    const canCreateGlobal = ['ADMIN', 'DIRECTOR', 'REGISTRAR', 'DEPT_HEAD', 'DISPATCHER'].includes(
      user.role
    );
    const eventType: CalendarEventType =
      !canCreateGlobal && parsed.eventType !== 'PERSONAL'
        ? 'PERSONAL'
        : (parsed.eventType as CalendarEventType);

    const created = await prisma.academicCalendarEvent.create({
      data: {
        title: parsed.title,
        description: parsed.description || null,
        eventType,
        startDate: new Date(parsed.startDate),
        endDate: parsed.endDate ? new Date(parsed.endDate) : null,
        academicYear: parsed.academicYear,
        semester: parsed.semester ?? null,
        isAcademicCalendar: canCreateGlobal ? parsed.isAcademicCalendar : false,
        createdBy: user.id,
      },
    });

    return NextResponse.json({ event: created }, { status: 201 });
  } catch (err) {
    console.error('[CalendarEvents POST]', err);
    return NextResponse.json({ error: 'Ошибка создания события' }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  const ev = await prisma.academicCalendarEvent.findUnique({ where: { id } });
  if (!ev) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const canManageAll = ['ADMIN', 'REGISTRAR', 'DEPT_HEAD'].includes(user.role);
  if (ev.createdBy !== user.id && !canManageAll) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  await prisma.academicCalendarEvent.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
