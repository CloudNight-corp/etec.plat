import { ServiceRequestStatus } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { notifyRoleGroup } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';
import { SUMMARY_PERIOD_LABELS, SummaryPeriod } from '@/lib/statements-export';

const VALID_PERIODS: SummaryPeriod[] = [
  'SEM1',
  'SEM2',
  'YEAR_1',
  'YEARS_3',
  'YEARS_4',
  'ALL',
];

function parseMeta(comment: string | null): {
  period: SummaryPeriod;
  groupId?: string;
  reason?: string;
} {
  if (!comment) return { period: 'YEAR_1' };
  try {
    const obj = JSON.parse(comment) as {
      period?: string;
      groupId?: string;
      reason?: string;
    };
    const period = VALID_PERIODS.includes(obj.period as SummaryPeriod)
      ? (obj.period as SummaryPeriod)
      : 'YEAR_1';
    return { period, groupId: obj.groupId, reason: obj.reason };
  } catch {
    return { period: 'YEAR_1', reason: comment };
  }
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  if (user.role === 'STUDENT') {
    if (!user.studentProfile) {
      return NextResponse.json({ role: user.role, requests: [], group: null });
    }
    const raw = await prisma.serviceRequest.findMany({
      where: {
        studentId: user.studentProfile.id,
        category: 'SUMMARY_ACCESS',
      },
      include: { handler: { select: { fullName: true } } },
      orderBy: { createdAt: 'desc' },
    });

    const requests = raw.map((r) => {
      const meta = parseMeta(r.comment);
      return {
        id: r.id,
        requestNumber: r.requestNumber,
        period: meta.period,
        periodLabel: SUMMARY_PERIOD_LABELS[meta.period],
        reason: meta.reason || null,
        status: r.status,
        resultNote: r.resultNote,
        handlerName: r.handler?.fullName || null,
        createdAt: r.createdAt.toISOString(),
        completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      };
    });

    return NextResponse.json({
      role: user.role,
      group: {
        id: user.studentProfile.groupId,
        name: user.studentProfile.group.name,
        course: user.studentProfile.course,
      },
      requests,
    });
  }

  if (!['REGISTRAR', 'ADMIN', 'DEPT_HEAD', 'DIRECTOR'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const raw = await prisma.serviceRequest.findMany({
    where: { category: 'SUMMARY_ACCESS' },
    include: {
      student: {
        include: {
          user: { select: { id: true, fullName: true, iin: true } },
          group: true,
        },
      },
      handler: { select: { fullName: true } },
    },
    orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
  });

  const requests = raw.map((r) => {
    const meta = parseMeta(r.comment);
    return {
      id: r.id,
      requestNumber: r.requestNumber,
      period: meta.period,
      periodLabel: SUMMARY_PERIOD_LABELS[meta.period],
      reason: meta.reason || null,
      status: r.status,
      resultNote: r.resultNote,
      handlerName: r.handler?.fullName || null,
      createdAt: r.createdAt.toISOString(),
      completedAt: r.completedAt ? r.completedAt.toISOString() : null,
      student: {
        id: r.student.id,
        fullName: r.student.user.fullName,
        iin: r.student.user.iin,
        groupId: r.student.group.id,
        groupName: r.student.group.name,
      },
    };
  });

  return NextResponse.json({ role: user.role, requests });
}

const createAccessSchema = z.object({
  period: z.enum(['SEM1', 'SEM2', 'YEAR_1', 'YEARS_3', 'YEARS_4', 'ALL']),
  reason: z.string().max(300).optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'STUDENT' || !user.studentProfile) {
    return NextResponse.json(
      { error: 'Запрос доступа к сводной ведомости подаётся обучающимся' },
      { status: 403 }
    );
  }

  try {
    const parsed = createAccessSchema.parse(await req.json());
    const st = user.studentProfile;

    // Avoid duplicate pending/approved request for same period
    const existing = await prisma.serviceRequest.findMany({
      where: {
        studentId: st.id,
        category: 'SUMMARY_ACCESS',
        status: { in: ['NEW', 'IN_PROGRESS', 'READY'] },
      },
    });
    const dup = existing.find((r) => parseMeta(r.comment).period === parsed.period);
    if (dup) {
      return NextResponse.json(
        {
          error:
            dup.status === 'READY'
              ? 'Доступ к сводной ведомости за этот период уже одобрен.'
              : 'Запрос за этот период уже отправлен и ожидает решения Офис-регистратора.',
        },
        { status: 409 }
      );
    }

    const count = await prisma.serviceRequest.count();
    const requestNumber = `СВ-${new Date().getFullYear()}-${String(count + 1).padStart(4, '0')}`;
    const periodLabel = SUMMARY_PERIOD_LABELS[parsed.period];

    const created = await prisma.serviceRequest.create({
      data: {
        requestNumber,
        studentId: st.id,
        category: 'SUMMARY_ACCESS',
        serviceName: `Доступ к сводной ведомости (${periodLabel})`,
        comment: JSON.stringify({
          period: parsed.period,
          groupId: st.groupId,
          reason: parsed.reason?.trim() || undefined,
        }),
        status: 'NEW',
        plannedAt: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });

    await notifyRoleGroup(
      ['REGISTRAR'],
      `Запрос доступа к Сводной ведомости (${requestNumber})`,
      `${user.fullName} (${st.group.name}) запрашивает доступ к Сводной ведомости: ${periodLabel}.`,
      '/statements',
      'SUMMARY_ACCESS_REQUEST'
    );

    return NextResponse.json({ request: created }, { status: 201 });
  } catch (err) {
    console.error('[Statements Access POST]', err);
    return NextResponse.json({ error: 'Ошибка отправки запроса' }, { status: 400 });
  }
}

const decideSchema = z.object({
  id: z.string().min(1),
  decision: z.enum(['APPROVE', 'REJECT']),
  note: z.string().max(300).optional(),
});

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json(
      { error: 'Одобрять или отклонять доступ может только Офис-регистратор' },
      { status: 403 }
    );
  }

  try {
    const parsed = decideSchema.parse(await req.json());
    const reqItem = await prisma.serviceRequest.findUnique({
      where: { id: parsed.id },
      include: {
        student: { include: { user: { select: { id: true, fullName: true } }, group: true } },
      },
    });
    if (!reqItem || reqItem.category !== 'SUMMARY_ACCESS') {
      return NextResponse.json({ error: 'Запрос не найден' }, { status: 404 });
    }

    const meta = parseMeta(reqItem.comment);
    const nextStatus: ServiceRequestStatus =
      parsed.decision === 'APPROVE' ? 'READY' : 'REJECTED';

    const updated = await prisma.serviceRequest.update({
      where: { id: reqItem.id },
      data: {
        status: nextStatus,
        handledBy: user.id,
        completedAt: new Date(),
        resultNote:
          parsed.note?.trim() ||
          (parsed.decision === 'APPROVE'
            ? 'Доступ одобрен Офис-регистратором. Вы можете просматривать и скачать сводную ведомость.'
            : 'В доступе отказано Офис-регистратором.'),
        resultFileKey:
          parsed.decision === 'APPROVE'
            ? `/api/statements/summary?groupId=${reqItem.student.groupId}&period=${meta.period}&format=xlsx`
            : null,
      },
    });

    // Notify student via internal mail
    await prisma.mailMessage.create({
      data: {
        kind: 'MESSAGE',
        status: 'SENT',
        senderId: user.id,
        recipientId: reqItem.student.user.id,
        subject:
          parsed.decision === 'APPROVE'
            ? `Одобрен доступ к Сводной ведомости (${SUMMARY_PERIOD_LABELS[meta.period]})`
            : `Отклонён запрос на Сводную ведомость (${SUMMARY_PERIOD_LABELS[meta.period]})`,
        body:
          parsed.decision === 'APPROVE'
            ? `Офис-регистратор одобрил ваш запрос ${reqItem.requestNumber}. Откройте раздел «Ведомости (Приказ №130)» для просмотра и скачивания Excel-таблицы.`
            : `Ваш запрос ${reqItem.requestNumber} на просмотр сводной ведомости отклонён.${parsed.note ? ` Комментарий: ${parsed.note}` : ''}`,
      },
    });

    return NextResponse.json({ ok: true, request: updated });
  } catch (err) {
    console.error('[Statements Access PATCH]', err);
    return NextResponse.json({ error: 'Ошибка обработки запроса' }, { status: 400 });
  }
}
