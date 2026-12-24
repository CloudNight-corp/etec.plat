import { UserRole } from '@prisma/client';
import { getAcademicDebtsReport } from './academic-debts';
import { getCollegeMetrics } from './metrics';
import { type NavVisibilityContext } from './navigation';
import { prisma } from './prisma';

export interface SidebarAlert {
  label: string;
  badgeText?: string;
  urgent?: boolean;
}

export type SidebarAlertsMap = Record<string, SidebarAlert>;

/**
 * Computes consistent sidebar badges using the SINGLE source of truth (`getCollegeMetrics`),
 * ensuring identical debtor/academic-debt counts across all pages and navigation badges (TZ 2.3 & 7).
 */
export async function getSidebarAlertsForUser(
  user: {
    id: string;
    role: UserRole;
    studentProfile?: { id: string; groupId: string; subgroup: number; tuitionDebt: number } | null;
    parentLinks?: Array<{ studentId: string }>;
  },
  navContext: NavVisibilityContext = {}
): Promise<SidebarAlertsMap> {
  const alerts: SidebarAlertsMap = {};
  const now = new Date();
  const in14Days = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

  const [upcomingExamsCount, upcomingCalendarEvents, unreadMailCount] =
    await Promise.all([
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
          startDate: { lte: in14Days },
          AND: [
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
        select: { id: true, title: true, eventType: true, startDate: true, endDate: true },
        orderBy: { startDate: 'asc' },
        take: 10,
      }),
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
    ]);

  // Filter out semester-long events (>25 days) from urgent badges
  const shortTermEvents = upcomingCalendarEvents.filter((e) => {
    if (!e.endDate) return true;
    const days = (e.endDate.getTime() - e.startDate.getTime()) / (24 * 3600 * 1000);
    return days <= 25;
  });

  // 1. Schedule badge (only if role has /schedule)
  const upcomingPk = shortTermEvents.find((e) => e.eventType === 'PK');
  const upcomingExamEv = shortTermEvents.find((e) => e.eventType === 'EXAM');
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
  }

  // 2. Mail unread count
  if (unreadMailCount > 0) {
    alerts['/mail'] = {
      label: `Непрочитанных писем: ${unreadMailCount}`,
      badgeText: String(unreadMailCount),
      urgent: false,
    };
  }

  // 3. Dept Head pending unlocks & submitted statements
  if (['DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    const [pendingUnlocks, submittedStatements] = await Promise.all([
      prisma.gradeUnlockRequest.count({ where: { status: 'PENDING' } }),
      prisma.gradeStatement.count({ where: { status: 'SUBMITTED' } }),
    ]);
    if (pendingUnlocks > 0) {
      alerts['/unlock-requests'] = {
        label: `Заявок на разблокировку: ${pendingUnlocks}`,
        badgeText: String(pendingUnlocks),
        urgent: true,
      };
    }
    if (submittedStatements > 0) {
      alerts['/statements'] = {
        label: `Ведомостей на утверждении: ${submittedStatements}`,
        badgeText: String(submittedStatements),
        urgent: true,
      };
    }
  }

  // 4. Teacher pending assignment submissions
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

  // 5. Student upcoming assignments & tuition debt (if paid)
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
        label: `Заданий со скорым сроком: ${upcomingAssignments}`,
        badgeText: String(upcomingAssignments),
        urgent: true,
      };
    }
    if (navContext.isPaidStudent && user.studentProfile.tuitionDebt > 0) {
      alerts['/finance'] = {
        label: `Задолженность: ${user.studentProfile.tuitionDebt.toLocaleString('ru-RU')} ₸`,
        badgeText: '!',
        urgent: true,
      };
    }
  }

  // 6. Registrar service requests
  if (['REGISTRAR', 'ADMIN'].includes(user.role)) {
    const openServices = await prisma.serviceRequest.count({
      where: {
        status: { in: ['NEW', 'IN_PROGRESS'] },
      },
    });
    if (openServices > 0) {
      alerts['/services'] = {
        label: `Новых заявок ЦОО: ${openServices}`,
        badgeText: String(openServices),
        urgent: true,
      };
    }
  }

  // 7. Unified College Metrics (role-scoped for academic debts!)
  // - DIRECTOR / REGISTRAR / DEPT_HEAD / ADMIN see college-wide academic debt count.
  // - TEACHER / CURATOR / DISPATCHER see ONLY students with debts in their curated groups or taught streams
  //   (exact same scoping as /api/academic-debts so the sidebar badge never contradicts the page).
  if (['DIRECTOR', 'REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    const metrics = await getCollegeMetrics(prisma);

    if (
      ['DIRECTOR', 'REGISTRAR', 'ADMIN'].includes(user.role) &&
      metrics.financialDebtorsCount > 0
    ) {
      alerts['/finance'] = {
        label: `Должников > ${metrics.debtThreshold.toLocaleString('ru-RU')} ₸: ${metrics.financialDebtorsCount}`,
        badgeText: String(metrics.financialDebtorsCount),
        urgent: true,
      };
    }

    if (metrics.academicDebtsUniqueStudents > 0) {
      alerts['/academic-debts'] = {
        label: `Студентов с академ. задолженностями: ${metrics.academicDebtsUniqueStudents}`,
        badgeText: String(metrics.academicDebtsUniqueStudents),
        urgent: true,
      };
    }
  } else if (['TEACHER', 'CURATOR', 'DISPATCHER'].includes(user.role)) {
    const [curGroups, taughtStreams, report] = await Promise.all([
      prisma.group.findMany({
        where: { curatorId: user.id },
        select: { id: true },
      }),
      prisma.stream.findMany({
        where: { teacherId: user.id },
        select: { id: true },
      }),
      getAcademicDebtsReport(),
    ]);
    const curatedIds = new Set(curGroups.map((g) => g.id));
    const taughtStreamIds = new Set(taughtStreams.map((s) => s.id));
    const scopedStudentIds = new Set(
      report.items
        .filter((it) => curatedIds.has(it.groupId) || taughtStreamIds.has(it.streamId))
        .map((it) => it.studentId)
    );
    if (scopedStudentIds.size > 0) {
      alerts['/academic-debts'] = {
        label: `Студентов с академ. задолженностями (мои группы/предметы): ${scopedStudentIds.size}`,
        badgeText: String(scopedStudentIds.size),
        urgent: true,
      };
    }
  }

  return alerts;
}
