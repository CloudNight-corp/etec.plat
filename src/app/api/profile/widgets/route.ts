import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

const widgetItemSchema = z.object({
  id: z.enum([
    'announcements',
    'todaySchedule',
    'journalSummary',
    'transcriptGpa',
    'activeAssignments',
  ]),
  visible: z.boolean(),
  order: z.number().int().min(0),
});

const schema = z.object({
  widgets: z.array(widgetItemSchema).min(1),
});

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { widgets } = schema.parse(body);

    await prisma.user.update({
      where: { id: user.id },
      data: { widgetConfigJson: widgets },
    });

    return NextResponse.json({ ok: true, widgets });
  } catch {
    return NextResponse.json({ error: 'Invalid widget config' }, { status: 400 });
  }
}
