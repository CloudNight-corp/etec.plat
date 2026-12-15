import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { cacheDel } from '@/lib/cache';
import { prisma } from '@/lib/prisma';
import {
  getConfiguredTimeSlots,
  hhmmToMinutes,
  isValidHHMM,
  normalizeTimeSlots,
  TIME_SLOTS_SETTING_KEY,
} from '@/lib/time-slots';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const slots = await getConfiguredTimeSlots(prisma);
  const canEdit = ['REGISTRAR', 'ADMIN'].includes(user.role);

  return NextResponse.json({ slots, canEdit });
}

const putSchema = z.object({
  slots: z
    .array(
      z.object({
        start: z.string().trim(),
        end: z.string().trim(),
        shift: z.number().int().min(1).max(2).optional(),
      })
    )
    .min(1)
    .max(12),
  syncExistingSchedules: z.boolean().default(true),
});

export async function PUT(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json(
      { error: 'Настраивать сетку времени занятий может только офис-регистратор' },
      { status: 403 }
    );
  }

  try {
    const parsed = putSchema.parse(await req.json());
    for (let i = 0; i < parsed.slots.length; i++) {
      const s = parsed.slots[i];
      if (!isValidHHMM(s.start) || !isValidHHMM(s.end)) {
        return NextResponse.json(
          { error: `Строка ${i + 1}: используйте формат ЧЧ:ММ (например, 08:00)` },
          { status: 400 }
        );
      }
      if (hhmmToMinutes(s.end) <= hhmmToMinutes(s.start)) {
        return NextResponse.json(
          {
            error: `Строка ${i + 1}: время окончания (${s.end}) должно быть позже начала (${s.start})`,
          },
          { status: 400 }
        );
      }
    }

    const normalized = normalizeTimeSlots(parsed.slots);

    await prisma.systemSetting.upsert({
      where: { key: TIME_SLOTS_SETTING_KEY },
      update: {
        value: JSON.stringify(normalized),
      },
      create: {
        key: TIME_SLOTS_SETTING_KEY,
        value: JSON.stringify(normalized),
        description: 'Настраиваемая сетка времени занятий (звонки), офис-регистратор',
      },
    });

    let updatedSchedules = 0;
    if (parsed.syncExistingSchedules) {
      for (const s of normalized) {
        const res = await prisma.schedule.updateMany({
          where: { pairNumber: s.slot },
          data: { startTime: s.start, endTime: s.end },
        });
        updatedSchedules += res.count;
      }
    }

    await cacheDel('schedule:', true);

    return NextResponse.json({
      ok: true,
      slots: normalized,
      updatedSchedules,
    });
  } catch (err) {
    console.error('[TimeSlots PUT]', err);
    return NextResponse.json(
      { error: 'Ошибка сохранения сетки времени занятий' },
      { status: 400 }
    );
  }
}
