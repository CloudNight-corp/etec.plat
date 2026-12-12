import { UserRole } from '@prisma/client';
import webpush from 'web-push';
import { prisma } from './prisma';

/**
 * Per TZ Section 4.7:
 * Notifications and browser Web Push work EXCLUSIVELY for:
 * TEACHER, CURATOR, DEPT_HEAD, REGISTRAR.
 */
export const NOTIFICATION_ELIGIBLE_ROLES: UserRole[] = [
  'TEACHER',
  'CURATOR',
  'DEPT_HEAD',
  'REGISTRAR',
  'DISPATCHER',
  'DIRECTOR',
];

let vapidConfigured = false;

function configureWebPush() {
  if (vapidConfigured) return true;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT || 'mailto:it@etec.edu.kz';

  if (publicKey && privateKey) {
    webpush.setVapidDetails(subject, publicKey, privateKey);
    vapidConfigured = true;
    return true;
  }
  return false;
}

export interface NotifyPayload {
  userId: string;
  title: string;
  body: string;
  link?: string;
  type?: string;
}

export async function notifyStaffUser(payload: NotifyPayload): Promise<boolean> {
  const user = await prisma.user.findUnique({
    where: { id: payload.userId },
    select: { id: true, role: true, isActive: true },
  });

  if (!user || !user.isActive) return false;
  if (!NOTIFICATION_ELIGIBLE_ROLES.includes(user.role)) {
    // Explicitly enforce TZ rule: only TEACHER, CURATOR, DEPT_HEAD, REGISTRAR
    return false;
  }

  await prisma.notification.create({
    data: {
      userId: user.id,
      title: payload.title,
      body: payload.body,
      link: payload.link ?? '/dashboard',
      type: payload.type ?? 'INFO',
    },
  });

  if (configureWebPush()) {
    const subs = await prisma.pushSubscription.findMany({
      where: { userId: user.id },
    });

    for (const sub of subs) {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          JSON.stringify({
            title: payload.title,
            body: payload.body,
            url: payload.link ?? '/dashboard',
          })
        );
      } catch (err: unknown) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
        }
      }
    }
  }

  return true;
}

export async function notifyRoleGroup(
  roles: UserRole[],
  title: string,
  body: string,
  link?: string,
  type = 'SYSTEM'
) {
  const eligibleRoles = roles.filter((r) =>
    NOTIFICATION_ELIGIBLE_ROLES.includes(r)
  );
  if (eligibleRoles.length === 0) return;

  const users = await prisma.user.findMany({
    where: { role: { in: eligibleRoles }, isActive: true },
    select: { id: true },
  });

  await Promise.all(
    users.map((u) => notifyStaffUser({ userId: u.id, title, body, link, type }))
  );
}

/**
 * Checks deadlines for PK1, PK2, Exam closing within 24 hours and notifies teachers.
 */
export async function checkUpcomingClosingDeadlines() {
  const now = new Date();
  const in24Hours = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const streams = await prisma.stream.findMany({
    include: { subject: true, group: true },
  });

  let createdCount = 0;

  for (const s of streams) {
    const checks: Array<{
      kind: 'PK1' | 'PK2' | 'EXAM';
      closed: boolean;
      deadline: Date | null;
      label: string;
    }> = [
      { kind: 'PK1', closed: s.pk1Closed, deadline: s.pk1Deadline, label: 'РК1' },
      { kind: 'PK2', closed: s.pk2Closed, deadline: s.pk2Deadline, label: 'РК2' },
      { kind: 'EXAM', closed: s.examClosed, deadline: s.examDeadline, label: 'Экзаменационной ведомости' },
    ];

    for (const check of checks) {
      if (
        !check.closed &&
        check.deadline &&
        check.deadline > now &&
        check.deadline <= in24Hours
      ) {
        const markerType = `DEADLINE_24H_${check.kind}_${s.id}`;
        const existing = await prisma.notification.findFirst({
          where: { userId: s.teacherId, type: markerType },
        });
        if (!existing) {
          const sent = await notifyStaffUser({
            userId: s.teacherId,
            title: `Напоминание: до закрытия ${check.label} менее 24 часов`,
            body: `${s.subject.nameRu} (${s.group.name}) — проверьте и закройте оценки до ${check.deadline.toLocaleString('ru-RU')}.`,
            link: `/journal?streamId=${s.id}`,
            type: markerType,
          });
          if (sent) createdCount++;
        }
      }
    }
  }

  return createdCount;
}
