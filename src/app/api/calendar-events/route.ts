import { CalendarEventType } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { notifyRoleGroup } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';

const PROPOSALS_SETTING_KEY = 'calendar_proposals_json';

export interface CalendarProposal {
  id: string;
  title: string;
  description: string | null;
  eventType: 'PK' | 'EXAM' | 'ACADEMIC' | 'TESTING' | 'EVENT';
  startDate: string;
  endDate: string | null;
  semester: number;
  proposedById: string;
  proposedByName: string;
  createdAt: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
}

async function getProposals(): Promise<CalendarProposal[]> {
  const row = await prisma.systemSetting.findUnique({ where: { key: PROPOSALS_SETTING_KEY } });
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? (parsed as CalendarProposal[]) : [];
  } catch {
    return [];
  }
}

async function saveProposals(proposals: CalendarProposal[]) {
  await prisma.systemSetting.upsert({
    where: { key: PROPOSALS_SETTING_KEY },
    update: { value: JSON.stringify(proposals) },
    create: {
      key: PROPOSALS_SETTING_KEY,
      value: JSON.stringify(proposals),
      description: 'Предложения зав. отделением по изменению академического календаря',
    },
  });
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const academicOnly = searchParams.get('academicOnly') === '1';

  const [events, proposals] = await Promise.all([
    prisma.academicCalendarEvent.findMany({
      where: academicOnly
        ? { isAcademicCalendar: true }
        : {
            OR: [{ eventType: { not: 'PERSONAL' } }, { createdBy: user.id }],
          },
      include: {
        creator: { select: { id: true, fullName: true } },
      },
      orderBy: { startDate: 'asc' },
    }),
    ['DISPATCHER', 'DEPT_HEAD', 'ADMIN'].includes(user.role)
      ? getProposals()
      : Promise.resolve([]),
  ]);

  return NextResponse.json({
    events,
    proposals: proposals.filter((p) => p.status === 'PENDING'),
    role: user.role,
    canEditDirectly: ['DISPATCHER', 'ADMIN'].includes(user.role),
    canPropose: user.role === 'DEPT_HEAD',
  });
}

const createEventSchema = z.object({
  title: z.string().trim().min(2),
  description: z.string().optional(),
  eventType: z
    .enum(['PERSONAL', 'PK', 'EXAM', 'ACADEMIC', 'TESTING', 'EVENT'])
    .default('EVENT'),
  startDate: z.string().min(4),
  endDate: z.string().optional(),
  academicYear: z.string().default('2026-2027'),
  semester: z.number().int().min(1).max(2).optional(),
  isAcademicCalendar: z.boolean().default(true),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const parsed = createEventSchema.parse(await req.json());

    // TZ 5.4 & 6.4: Dept Head proposes changes -> Dispatcher approves before taking effect!
    if (user.role === 'DEPT_HEAD') {
      const proposals = await getProposals();
      const proposal: CalendarProposal = {
        id: `prop-${Date.now()}`,
        title: parsed.title,
        description: parsed.description || null,
        eventType: parsed.eventType === 'PERSONAL' ? 'EVENT' : parsed.eventType,
        startDate: parsed.startDate,
        endDate: parsed.endDate || null,
        semester: parsed.semester || 1,
        proposedById: user.id,
        proposedByName: user.fullName,
        createdAt: new Date().toISOString(),
        status: 'PENDING',
      };
      proposals.unshift(proposal);
      await saveProposals(proposals.slice(0, 50));

      await notifyRoleGroup(
        ['DISPATCHER'],
        'Предложение по академическому календарю',
        `${user.fullName} предлагает добавить: «${parsed.title}» (${parsed.startDate}). Требуется утверждение.`,
        '/academic-calendar',
        'CALENDAR_PROPOSAL'
      );

      return NextResponse.json({ proposed: true, proposal }, { status: 202 });
    }

    if (!['DISPATCHER', 'ADMIN'].includes(user.role)) {
      return NextResponse.json(
        { error: 'Изменять академический календарь может диспетчер расписания или зав. отделением' },
        { status: 403 }
      );
    }

    const created = await prisma.academicCalendarEvent.create({
      data: {
        title: parsed.title,
        description: parsed.description || null,
        eventType: parsed.eventType as CalendarEventType,
        startDate: new Date(parsed.startDate),
        endDate: parsed.endDate ? new Date(parsed.endDate) : null,
        academicYear: parsed.academicYear,
        semester: parsed.semester ?? 1,
        isAcademicCalendar: parsed.isAcademicCalendar,
        createdBy: user.id,
      },
    });

    return NextResponse.json({ event: created }, { status: 201 });
  } catch (err) {
    console.error('[CalendarEvents POST]', err);
    return NextResponse.json({ error: 'Ошибка сохранения события' }, { status: 400 });
  }
}

const reviewSchema = z.object({
  proposalId: z.string().min(1),
  decision: z.enum(['APPROVE', 'REJECT']),
});

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'ADMIN'].includes(user.role)) {
    return NextResponse.json(
      { error: 'Утверждать изменения календаря может только диспетчер расписания' },
      { status: 403 }
    );
  }

  try {
    const { proposalId, decision } = reviewSchema.parse(await req.json());
    const proposals = await getProposals();
    const target = proposals.find((p) => p.id === proposalId);
    if (!target) {
      return NextResponse.json({ error: 'Предложение не найдено' }, { status: 404 });
    }

    target.status = decision === 'APPROVE' ? 'APPROVED' : 'REJECTED';
    await saveProposals(proposals);

    if (decision === 'APPROVE') {
      const created = await prisma.academicCalendarEvent.create({
        data: {
          title: target.title,
          description: target.description,
          eventType: target.eventType as CalendarEventType,
          startDate: new Date(target.startDate),
          endDate: target.endDate ? new Date(target.endDate) : null,
          academicYear: '2026-2027',
          semester: target.semester,
          isAcademicCalendar: true,
          createdBy: user.id,
        },
      });
      return NextResponse.json({ ok: true, event: created });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: 'Ошибка рассмотрения предложения' }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'ADMIN'].includes(user.role)) {
    return NextResponse.json(
      { error: 'Удалять события календаря может только диспетчер расписания' },
      { status: 403 }
    );
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  await prisma.academicCalendarEvent.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
