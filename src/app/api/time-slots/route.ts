import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { cacheDel } from '@/lib/cache';
import { prisma } from '@/lib/prisma';
import {
  getConfiguredTimeSlots,
  getDayBellOverrides,
  hhmmToMinutes,
  isValidHHMM,
  normalizeTimeSlots,
  TIME_SLOT_OVERRIDES_KEY,
  TIME_SLOTS_SETTING_KEY,
  type DayBellOverride,
} from '@/lib/time-slots';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const [slots, overrides] = await Promise.all([
    getConfiguredTimeSlots(prisma),
    getDayBellOverrides(prisma),
  ]);
  // TZ 2.4 & 5.3: Dispatcher configures bell schedules (plus Registrar / Admin)
  const canEdit = ['DISPATCHER', 'REGISTRAR', 'ADMIN'].includes(user.role);

  return NextResponse.json({ slots, overrides, canEdit });
}

const slotSchema = z.object({
  start: z.string().trim(),
  end: z.string().trim(),
  shift: z.number().int().min(1).max(2).optional(),
});

const putSchema = z.object({
  slots: z.array(slotSchema).min(1).max(12).optional(),
  syncExistingSchedules: z.boolean().default(true),
  overrides: z
    .array(
      z.object({
        id: z.string().optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        label: z.string().trim().min(1).max(120),
        slots: z.array(slotSchema).min(1).max(12),
      })
    )
    .optional(),
});

export async function PUT(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json(
      { error: 'Настраивать сетку звонков может диспетчер расписания или администратор' },
      { status: 403 }
    );
  }

  try {
    const parsed = putSchema.parse(await req.json());
    let normalizedSlots = await getConfiguredTimeSlots(prisma);
    let updatedSchedules = 0;

    if (parsed.slots) {
      for (let i = 0; i < parsed.slots.length; i++) {
        const s = parsed.slots[i];
        if (!isValidHHMM(s.start) || !isValidHHMM(s.end)) {
          return NextResponse.json(
            { error: `Строка ${i + 1}: используйте формат ЧЧ:ММ (например, 08:30)` },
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

      normalizedSlots = normalizeTimeSlots(parsed.slots);

      await prisma.systemSetting.upsert({
        where: { key: TIME_SLOTS_SETTING_KEY },
        update: { value: JSON.stringify(normalizedSlots) },
        create: {
          key: TIME_SLOTS_SETTING_KEY,
          value: JSON.stringify(normalizedSlots),
          description: 'Основная сетка звонков (пары по 90 мин)',
        },
      });

      if (parsed.syncExistingSchedules) {
        for (const s of normalizedSlots) {
          const res = await prisma.schedule.updateMany({
            where: { pairNumber: s.slot },
            data: { startTime: s.start, endTime: s.end },
          });
          updatedSchedules += res.count;
        }
      }
    }

    let savedOverrides: DayBellOverride[] = await getDayBellOverrides(prisma);
    if (parsed.overrides) {
      savedOverrides = parsed.overrides.map((o, idx) => ({
        id: o.id || `ovr-${o.date}-${idx}`,
        date: o.date,
        label: o.label,
        slots: normalizeTimeSlots(o.slots),
      }));

      await prisma.systemSetting.upsert({
        where: { key: TIME_SLOT_OVERRIDES_KEY },
        update: { value: JSON.stringify(savedOverrides) },
        create: {
          key: TIME_SLOT_OVERRIDES_KEY,
          value: JSON.stringify(savedOverrides),
          description: 'Особые сетки звонков на отдельные дни (сокращённый день, 50 мин)',
        },
      });
    }

    await cacheDel('schedule:', true);

    return NextResponse.json({
      ok: true,
      slots: normalizedSlots,
      overrides: savedOverrides,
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
