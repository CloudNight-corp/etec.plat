import { UserRole } from '@prisma/client';
import { calculateAcademicDebtsSummary } from './academic-debts';
import { prisma } from './prisma';

export interface SidebarAlert {
  label: string;
  badgeText?: string;
  urgent?: boolean;
}

export type SidebarAlertsMap = Record<string, SidebarAlert>;

/**
 * Computes dynamic attention flags / concise pill badges ("РК2", "Сессия", counts, "!")
 * for sidebar navigation items whenever there are upcoming events/exams or pending operational items.
 */
export async function getSidebarAlertsForUser(user: {
  id: string;
  role: UserRole;
  studentProfile?: { id: string; groupId: string; subgroup: number; tuitionDebt: number } | null;
  parentLinks?: Array<{ studentId: string }>;
}): Promise<SidebarAlertsMap> {
  const alerts: SidebarAlertsMap = {};
  const now = new Date();
  const in14Days = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

  const [
    upcomingExamsCount,
    upcomingCalendarEvents,
    draftScheduleCount,
    substitutionsCount,
    unreadMailCount,
    debtThresholdSetting,
  ] = await Promise.all([
    prisma.examSchedule.count({
      where: {
        examDate: {
          gte: new Date(now.getTime() - 24 * 60 * 60 * 1000),
          lte: in14Days,
        },
      },
    }),
    prisma.academicCalendarEvent.findMany({
      where: {
        OR: [{ eventType: { not: 'PERSONAL' } }, { createdBy: user.id }],
        AND: [
          { startDate: { lte: in14Days } },
          {
            OR: [
              { endDate: { gte: now } },
              {
                AND: [
                  { endDate: null },
                  { startDate: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) } },
                ],
              },
            ],
          },
        ],
      },
      select: { id: true, title: true, eventType: true, startDate: true },
      orderBy: { startDate: 'asc' },
      take: 10,
    }),
    ['DISPATCHER', 'DEPT_HEAD', 'REGISTRAR', 'ADMIN'].includes(user.role)
      ? prisma.schedule.count({ where: { status: 'DRAFT' } })
      : Promise.resolve(0),
    prisma.schedule.count({ where: { substituteTeacherId: { not: null } } }),
    prisma.mailMessage.count({
      where: {
        status: 'SENT',
        isRead: false,
        OR: [
          { recipientId: user.id },
          { recipientRole: user.role },
          ...(user.studentProfile
            ? [{ recipientGroupId: user.studentProfile.groupId }]
            : []),
        ],
      },
    }),
    prisma.systemSetting.findUnique({ where: { key: 'debt_block_threshold_kzt' } }),
  ]);

  const debtThreshold = Number(debtThresholdSetting?.value || 100000);

  // 1. Schedule ("Расписание") — show concise tag like "РК2" / "Сессия" or "!"
  const upcomingPk = upcomingCalendarEvents.find((e) => e.eventType === 'PK');
  const upcomingExamEv = upcomingCalendarEvents.find((e) => e.eventType === 'EXAM');
  if (upcomingPk) {
    const shortTag = upcomingPk.title.includes('РК2')
      ? 'РК2'
      : upcomingPk.title.includes('РК1')
      ? 'РК1'
      : 'РК';
    alerts['/schedule'] = {
      label: `Скоро / идёт: ${upcomingPk.title}`,
      badgeText: shortTag,
      urgent: true,
    };
  } else if (upcomingExamEv || upcomingExamsCount > 0) {
    alerts['/schedule'] = {
      label: upcomingExamEv
        ? `Скоро: ${upcomingExamEv.title}`
        : `Ближайших экзаменов: ${upcomingExamsCount}`,
      badgeText: 'Сессия',
      urgent: true,
    };
  } else if (draftScheduleCount > 0 || substitutionsCount > 0) {
    alerts['/schedule'] = {
      label:
        draftScheduleCount > 0
          ? `Черновиков расписания: ${draftScheduleCount}`
          : `Оформлены замены занятий (${substitutionsCount})`,
      badgeText: '!',
      urgent: false,
    };
  }

  // 2. Academic Calendar
  const soonNotableEvent =
    upcomingCalendarEvents.find((e) => e.eventType !== 'ACADEMIC') ||
    upcomingCalendarEvents[0];
  if (soonNotableEvent) {
    alerts['/academic-calendar'] = {
      label: `Ближайшее событие: ${soonNotableEvent.title}`,
      badgeText: '!',
      urgent: soonNotableEvent.eventType === 'EXAM' || soonNotableEvent.eventType === 'PK',
    };
  }

  // 3. Mail
  if (unreadMailCount > 0) {
    alerts['/mail'] = {
      label: `Непрочитанных писем: ${unreadMailCount}`,
      badgeText: String(unreadMailCount),
      urgent: false,
    };
  }

  // 4. Role-specific counts
  if (['DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    const pendingUnlocks = await prisma.gradeUnlockRequest.count({
      where: { status: 'PENDING' },
    });
    if (pendingUnlocks > 0) {
      alerts['/unlock-requests'] = {
        label: `Заявок на разблокировку оценок: ${pendingUnlocks}`,
        badgeText: String(pendingUnlocks),
        urgent: true,
      };
    }
  }

  if (user.role === 'TEACHER') {
    const pendingSubs = await prisma.submission.count({
      where: { assignment: { createdBy: user.id }, score: null },
    });
    if (pendingSubs > 0) {
      alerts['/assignments'] = {
        label: `Сданных работ на проверке: ${pendingSubs}`,
        badgeText: String(pendingSubs),
        urgent: false,
      };
    }
  }

  if (user.role === 'STUDENT' && user.studentProfile) {
    const upcomingAssignments = await prisma.assignment.count({
      where: {
        stream: {
          groupId: user.studentProfile.groupId,
          OR: [{ subgroup: 0 }, { subgroup: user.studentProfile.subgroup }],
        },
        deadline: { gte: now, lte: in14Days },
        submissions: { none: { studentId: user.studentProfile.id } },
      },
    });
    if (upcomingAssignments > 0) {
      alerts['/assignments'] = {
        label: `Заданий со скорым сроком сдачи: ${upcomingAssignments}`,
        badgeText: String(upcomingAssignments),
        urgent: true,
      };
    }

    if (user.studentProfile.tuitionDebt > 0) {
      alerts['/finance'] = {
        label: `Задолженность: ${user.studentProfile.tuitionDebt.toLocaleString('ru-RU')} ₸`,
        badgeText: '!',
        urgent: user.studentProfile.tuitionDebt > debtThreshold,
      };
    }
  }

  if (['REGISTRAR', 'ADMIN'].includes(user.role)) {
    const [openServices, submittedStatements, pendingSummaryAccess] = await Promise.all([
      prisma.serviceRequest.count({
        where: {
          status: { in: ['NEW', 'IN_PROGRESS'] },
          category: { not: 'SUMMARY_ACCESS' },
        },
      }),
      prisma.gradeStatement.count({ where: { status: 'SUBMITTED' } }),
      prisma.serviceRequest.count({
        where: { category: 'SUMMARY_ACCESS', status: 'NEW' },
      }),
    ]);
    if (openServices > 0) {
      alerts['/services'] = {
        label: `Новых заявок ЦОО: ${openServices}`,
        badgeText: String(openServices),
        urgent: true,
      };
    }
    if (pendingSummaryAccess > 0) {
      alerts['/statements'] = {
        label: `Запросов студентов на Сводную ведомость: ${pendingSummaryAccess}`,
        badgeText: String(pendingSummaryAccess),
        urgent: true,
      };
    } else if (submittedStatements > 0) {
      alerts['/statements'] = {
        label: `Ведомостей на утверждении: ${submittedStatements}`,
        badgeText: String(submittedStatements),
        urgent: false,
      };
    }
  }

  if (
    ['DIRECTOR', 'REGISTRAR', 'DEPT_HEAD', 'TEACHER', 'CURATOR', 'ADMIN'].includes(
      user.role
    )
  ) {
    const [debtorsCount, academicSummary] = await Promise.all([
      prisma.student.count({ where: { status: 'ACTIVE', tuitionDebt: { gt: debtThreshold } } }),
      calculateAcademicDebtsSummary(),
    ]);
    if (debtorsCount > 0) {
      alerts['/finance'] = {
        label: `Студентов с долгом > ${debtThreshold.toLocaleString('ru-RU')} ₸: ${debtorsCount}`,
        badgeText: String(debtorsCount),
        urgent: true,
      };
    }
    if (academicSummary.totalDebtItems > 0) {
      alerts['/academic-debts'] = {
        label: `Академических задолженностей: ${academicSummary.totalDebtItems}`,
        badgeText: String(academicSummary.totalDebtItems),
        urgent: true,
      };
    }
  }

  return alerts;
}
