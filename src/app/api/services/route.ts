import { ServiceRequestStatus } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { notifyRoleGroup } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  if (user.role === 'STUDENT') {
    const st = user.studentProfile;
    if (!st) return NextResponse.json({ role: user.role, requests: [] });
    const requests = await prisma.serviceRequest.findMany({
      where: { studentId: st.id, category: { not: 'SUMMARY_ACCESS' } },
      include: { handler: { select: { fullName: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return NextResponse.json({ role: user.role, studentId: st.id, requests });
  }

  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const requests = await prisma.serviceRequest.findMany({
    where: { category: { not: 'SUMMARY_ACCESS' } },
    include: {
      student: {
        include: {
          user: { select: { fullName: true, iin: true } },
          group: true,
        },
      },
      handler: { select: { fullName: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  return NextResponse.json({ role: user.role, requests });
}

const createServiceSchema = z.object({
  category: z.string().trim().min(2),
  serviceName: z.string().trim().min(3),
  comment: z.string().optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'STUDENT' || !user.studentProfile) {
    return NextResponse.json(
      { error: 'Подавать заявки ЦОО может только обучающийся' },
      { status: 403 }
    );
  }

  try {
    const parsed = createServiceSchema.parse(await req.json());
    const count = await prisma.serviceRequest.count();
    const requestNumber = `ЦОО-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;
    const plannedAt = new Date(Date.now() + 2 * 24 * 3600 * 1000);

    // TZ 5.2 & 6.2: "Справка с места учёбы / обучается в колледже" is auto-issued immediately
    // if student status is ACTIVE and there are no financial blocks!
    const isAutoStudyCert =
      /справка\s+с\s+места\s+уч[её]бы|обучается\s+в\s+колледже/i.test(parsed.serviceName) &&
      !/военкомат/i.test(parsed.serviceName);
    const thresholdSetting = await prisma.systemSetting.findUnique({
      where: { key: 'debt_block_threshold_kzt' },
    });
    const debtThreshold = Number(thresholdSetting?.value || 100000);
    const eligibleForAuto =
      isAutoStudyCert &&
      user.studentProfile.status === 'ACTIVE' &&
      user.studentProfile.tuitionDebt <= debtThreshold;

    const created = await prisma.serviceRequest.create({
      data: {
        requestNumber,
        studentId: user.studentProfile.id,
        category: parsed.category,
        serviceName: parsed.serviceName,
        comment: parsed.comment || null,
        status: eligibleForAuto ? 'READY' : 'NEW',
        plannedAt,
        completedAt: eligibleForAuto ? new Date() : null,
        resultNote: eligibleForAuto
          ? 'Справка сформирована автоматически (статус «Обучается», ограничений нет).'
          : null,
        resultFileKey: eligibleForAuto
          ? `/api/reports/certificate?studentId=${user.studentProfile.id}&purpose=PSC`
          : null,
        resultFileName: eligibleForAuto
          ? `Справка_с_места_учёбы_${requestNumber}.pdf`
          : null,
      },
    });

    if (!eligibleForAuto) {
      await notifyRoleGroup(
        ['REGISTRAR'],
        `Новая заявка ЦОО ${requestNumber}`,
        `${user.fullName}: ${parsed.serviceName}`,
        '/services',
        'SERVICE_REQUEST'
      );
    }

    return NextResponse.json({ request: created, autoIssued: eligibleForAuto }, { status: 201 });
  } catch (err) {
    console.error('[Services POST]', err);
    return NextResponse.json({ error: 'Ошибка подачи заявки' }, { status: 400 });
  }
}

const updateServiceSchema = z.object({
  id: z.string().min(1),
  status: z.enum(['NEW', 'IN_PROGRESS', 'READY', 'REJECTED']),
  resultNote: z.string().optional(),
  attachAutoDoc: z.enum(['CERTIFICATE', 'TRANSCRIPT', 'NONE']).optional(),
  purpose: z.enum(['PSC', 'MILITARY', 'SOCIAL', 'GENERAL']).optional(),
});

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = updateServiceSchema.parse(await req.json());
    const existing = await prisma.serviceRequest.findUnique({ where: { id: parsed.id } });
    if (!existing) {
      return NextResponse.json({ error: 'Заявка не найдена' }, { status: 404 });
    }

    let resultFileKey = existing.resultFileKey;
    let resultFileName = existing.resultFileName;

    if (parsed.attachAutoDoc === 'CERTIFICATE') {
      const purposeParam = parsed.purpose || 'PSC';
      resultFileKey = `/api/reports/certificate?studentId=${existing.studentId}&purpose=${purposeParam}`;
      resultFileName = `Справка_с_места_учёбы_${existing.requestNumber}.pdf`;
    } else if (parsed.attachAutoDoc === 'TRANSCRIPT') {
      resultFileKey = `/api/reports/transcript?studentId=${existing.studentId}&locale=ru`;
      resultFileName = `Транскрипт_${existing.requestNumber}.pdf`;
    }

    const updated = await prisma.serviceRequest.update({
      where: { id: parsed.id },
      data: {
        status: parsed.status as ServiceRequestStatus,
        handledBy: user.id,
        resultNote: parsed.resultNote ?? existing.resultNote,
        resultFileKey,
        resultFileName,
        completedAt: parsed.status === 'READY' ? new Date() : existing.completedAt,
      },
    });

    return NextResponse.json({ request: updated });
  } catch (err) {
    console.error('[Services PATCH]', err);
    return NextResponse.json({ error: 'Ошибка обновления заявки' }, { status: 400 });
  }
}
