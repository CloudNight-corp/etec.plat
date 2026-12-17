import {
  AlertTriangle,
  ChevronRight,
  LockOpen,
  Mail,
  Phone,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import { cookies } from 'next/headers';
import Link from 'next/link';
import { ClickableCard } from '@/components/clickable-card';
import {
  CalendarEventItem,
  EventCalendarWidget,
} from '@/components/event-calendar-widget';
import {
  BannerNotificationItem,
  NotificationsBanner,
} from '@/components/notifications-banner';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  WeeklyGridLesson,
  WeeklyScheduleGrid,
} from '@/components/weekly-schedule-grid';
import { getCurrentUser, getRequestLocale } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';
import {
  cleanSubjectDisplayName,
  computeCourseFromGroupCode,
  formatOrderNumber,
  labelFundingType,
  labelGradeType,
  labelStatementStatus,
  labelStudentStatus,
} from '@/lib/labels';
import { getCollegeMetrics } from '@/lib/metrics';
import { NOTIFICATION_ELIGIBLE_ROLES } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';
import { detectScheduleCollisions, ScheduleWeekType } from '@/lib/schedule-collisions';
import {
  getGroupStudyGraph,
  getWeekMeta,
  isGroupStudyingOnDate,
} from '@/lib/study-graph';
import { getConfiguredTimeSlots } from '@/lib/time-slots';
import { pickLocalized } from '@/lib/utils';

const ACTIVE_CHILD_COOKIE = 'etec_active_child';

function getGreetingName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length >= 3) return `${parts[1]} ${parts[2]}`;
  if (parts.length === 2) return parts[1];
  return fullName;
}

function isAnnouncementFresh(a: { title: string; createdAt: Date; isPinned: boolean }): boolean {
  // TZ 2.3: Auto-hide outdated announcements (e.g. old РК1 deadlines in December)
  const ageDays = (Date.now() - a.createdAt.getTime()) / (24 * 3600 * 1000);
  if (/рк1/i.test(a.title) && new Date().getMonth() >= 11) return false;
  if (!a.isPinned && ageDays > 45) return false;
  return true;
}

function WelcomeHeader({
  metaLine,
  fullName,
  actions,
}: {
  metaLine: string;
  fullName: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs text-slate-500">{metaLine}</p>
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#182840] mt-0.5">
          Добро пожаловать, {getGreetingName(fullName)}
        </h1>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) return null;

  const [locale, cookieStore] = await Promise.all([
    getRequestLocale(user.preferredLocale),
    cookies(),
  ]);
  const dict = getDictionary(locale);
  const todayJs = new Date().getDay();
  const todayDow = todayJs === 0 ? 1 : todayJs;

  const canUseStaffNotifApi = NOTIFICATION_ELIGIBLE_ROLES.includes(user.role);
  const canEditCalendar = ['DISPATCHER', 'DEPT_HEAD', 'ADMIN'].includes(user.role);

  const [rawCalendarEvents, staffNotifications, unreadMails] = await Promise.all([
    prisma.academicCalendarEvent.findMany({
      where: {
        OR: [{ eventType: { not: 'PERSONAL' } }, { createdBy: user.id }],
      },
      orderBy: { startDate: 'asc' },
      take: 25,
    }),
    canUseStaffNotifApi || user.role === 'ADMIN'
      ? prisma.notification.findMany({
          where: { userId: user.id },
          orderBy: { createdAt: 'desc' },
          take: 20,
        })
      : Promise.resolve([]),
    prisma.mailMessage.findMany({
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
      orderBy: { createdAt: 'desc' },
      take: 8,
    }),
  ]);

  const calendarEvents: CalendarEventItem[] = rawCalendarEvents.map((e) => ({
    id: e.id,
    title: e.title,
    description: e.description,
    eventType: e.eventType,
    startDate: e.startDate.toISOString(),
    endDate: e.endDate ? e.endDate.toISOString() : null,
    createdBy: e.createdBy,
  }));

  // For DEPT_HEAD (TZ 5.4): deduplicate Grade-Lock notifications from banner since they appear in the Grade-Lock card
  const filteredStaffNotifs =
    user.role === 'DEPT_HEAD'
      ? staffNotifications.filter(
          (n) => !/разблокир|grade-lock/i.test(`${n.title} ${n.body}`)
        )
      : staffNotifications;

  const bannerNotifications: BannerNotificationItem[] =
    filteredStaffNotifs.length > 0
      ? filteredStaffNotifs.map((n) => ({
          id: n.id,
          title: n.title,
          body: n.body,
          link: n.link,
          isRead: n.isRead,
          createdAt: n.createdAt.toISOString(),
        }))
      : unreadMails.map((m) => ({
          id: `mail-${m.id}`,
          title: m.subject,
          body: m.body,
          link: '/mail',
          isRead: m.isRead,
          createdAt: m.createdAt.toISOString(),
        }));

  // =========================================================================
  // 1. STUDENT DASHBOARD (TZ 5.6: Student card + Announcements + Weekly Grid ONLY)
  // =========================================================================
  if (user.role === 'STUDENT' && user.studentProfile) {
    const st = user.studentProfile;
    const course = computeCourseFromGroupCode(st.group.name, st.course);

    const [announcementsRaw, streams, timeSlots, debtThresholdSetting, studyGraph] = await Promise.all([
      prisma.announcement.findMany({
        where: { OR: [{ groupId: null }, { groupId: st.groupId }] },
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
        take: 6,
      }),
      prisma.stream.findMany({
        where: {
          groupId: st.groupId,
          OR: [{ subgroup: 0 }, { subgroup: st.subgroup }],
        },
        include: {
          subject: true,
          teacher: { select: { fullName: true } },
          schedules: {
            orderBy: [{ dayOfWeek: 'asc' }, { pairNumber: 'asc' }],
          },
        },
      }),
      getConfiguredTimeSlots(prisma),
      prisma.systemSetting.findUnique({ where: { key: 'debt_block_threshold_kzt' } }),
      getGroupStudyGraph(prisma),
    ]);

    const debtThreshold = Number(debtThresholdSetting?.value || 100000);
    const announcements = announcementsRaw.filter(isAnnouncementFresh).slice(0, 4);
    const weekMeta = getWeekMeta();

    // Filter student's weekly schedule strictly by per-group Study Process Graph
    const weekLessons: WeeklyGridLesson[] = streams.flatMap((s) =>
      s.schedules
        .filter((sch) => {
          const wd = weekMeta.days.find((d) => d.dayOfWeek === sch.dayOfWeek);
          return !wd || isGroupStudyingOnDate(studyGraph, st.group.name, wd.date);
        })
        .map((sch) => ({
          id: sch.id,
          dayOfWeek: sch.dayOfWeek,
          pairNumber: sch.pairNumber,
          startTime: sch.startTime,
          endTime: sch.endTime,
          subjectName: pickLocalized(s.subject, locale),
          teacherName: s.teacher.fullName,
          building: sch.building,
          room: sch.room,
          classType: sch.classType,
        }))
    );

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.STUDENT} · Группа ${st.group.name} (${course} курс)`}
          fullName={user.fullName}
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={false}
        />

        {st.fundingType === 'PAID' && st.tuitionDebt > debtThreshold && (
          <Link
            href="/finance"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 flex items-center justify-between gap-3 hover:bg-red-100/70 transition"
          >
            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              <span>
                Задолженность по оплате обучения:{' '}
                <strong>{st.tuitionDebt.toLocaleString('ru-RU')} ₸</strong>.
              </span>
            </div>
            <span className="text-xs font-semibold text-red-700 shrink-0">Подробнее</span>
          </Link>
        )}

        {/* Compact Student Identity Card (TZ 5.6: GPA shown once, clean fields) */}
        <Card className="border-slate-200/90">
          <CardContent className="p-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 items-center">
            <div>
              <p className="text-[11px] text-slate-400">Обучающийся</p>
              <p className="text-sm font-bold text-[#182840] mt-0.5">{user.fullName}</p>
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                <Badge variant="success">{labelStudentStatus(st.status)}</Badge>
                <Badge variant="outline">{labelFundingType(st.fundingType)}</Badge>
              </div>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Специальность</p>
              <p className="text-xs font-bold text-[#182840] mt-0.5 leading-snug">
                {st.specialty.code} — {pickLocalized(st.specialty, locale)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-400">Группа / Курс / Подгруппа</p>
              <p className="text-sm font-bold text-[#182840] mt-0.5">
                {st.group.name} · {course} курс · Подгруппа {st.subgroup}
              </p>
            </div>
            <div className="sm:text-right">
              <p className="text-[11px] text-slate-400">Средний балл GPA</p>
              <p className="text-2xl font-extrabold text-[#182840] tabular-nums mt-0.5">
                {st.gpa > 0 ? st.gpa.toFixed(2) : 'Оценок пока нет'}
              </p>
            </div>
          </CardContent>
        </Card>

        {announcements.length > 0 && (
          <Card className="border-slate-200/90 overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3 px-5">
              <CardTitle className="text-[15px] font-bold text-[#182840]">Объявления</CardTitle>
              <Link href="/mail" className="text-xs font-semibold text-[#EA580C] hover:underline">
                Все объявления
              </Link>
            </CardHeader>
            <CardContent className="p-4 grid gap-3 md:grid-cols-2">
              {announcements.map((a) => (
                <div key={a.id} className="rounded-md border border-slate-100 bg-[#F7F9FC] p-3">
                  <p className="text-xs font-bold text-[#182840]">{a.title}</p>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{a.body}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <WeeklyScheduleGrid
          lessons={weekLessons}
          timeSlots={timeSlots}
          todayDow={todayDow}
          weekDays={weekMeta.days}
          weekRangeLabel={weekMeta.rangeLabel}
          showGroup={false}
          showTeacher
          title={`Расписание группы ${st.group.name}`}
        />
      </div>
    );
  }

  // =========================================================================
  // 2. PARENT DASHBOARD (TZ 5.7: Multi-child + Color grades by date + Attendance + Curator contacts)
  // =========================================================================
  if (user.role === 'PARENT') {
    const cookieChildId = cookieStore.get(ACTIVE_CHILD_COOKIE)?.value || '';
    const activeLink =
      user.parentLinks.find((l) => l.studentId === cookieChildId) ??
      user.parentLinks[0] ??
      null;

    const student = activeLink
      ? await prisma.student.findUnique({
          where: { id: activeLink.studentId },
          include: {
            user: true,
            group: {
              include: {
                curator: { select: { id: true, fullName: true, phone: true, email: true } },
              },
            },
            specialty: true,
            grades: {
              include: { stream: { include: { subject: true } } },
              orderBy: { updatedAt: 'desc' },
              take: 60,
            },
          },
        })
      : null;

    const now = new Date();
    const monthAgo = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
    const allAbsences = (student?.grades || []).filter(
      (g) => g.attendance === 'NU' || g.attendance === 'NP'
    );
    const monthAbsences = allAbsences.filter((g) => g.date >= monthAgo);
    const monthNu = monthAbsences.filter((g) => g.attendance === 'NU').length;
    const monthNp = monthAbsences.filter((g) => g.attendance === 'NP').length;
    const semNu = allAbsences.filter((g) => g.attendance === 'NU').length;
    const semNp = allAbsences.filter((g) => g.attendance === 'NP').length;

    const recentScoredGrades = (student?.grades || [])
      .filter((g) => g.score !== null)
      .slice(0, 12);

    function scoreBadgeClass(score: number): string {
      if (score >= 90) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      if (score >= 70) return 'bg-slate-50 text-[#182840] border-slate-200';
      if (score >= 50) return 'bg-amber-50 text-amber-800 border-amber-200';
      return 'bg-red-50 text-red-700 border-red-200';
    }

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.PARENT}${
            student ? ` · ${student.user.fullName} (${student.group.name})` : ''
          }`}
          fullName={user.fullName}
        />

        <NotificationsBanner initialItems={bannerNotifications} canUseStaffApi={false} />

        {student ? (
          <div className="space-y-5">
            {/* Top row: Child info + Curator contacts (equal height) */}
            <div className="grid gap-5 lg:grid-cols-12 items-stretch">
              <ClickableCard href="/transcript" className="lg:col-span-7 flex flex-col">
                <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
                  <CardTitle className="text-[15px] font-bold text-[#182840]">Обучающийся</CardTitle>
                  <span className="text-xs font-semibold text-[#EA580C]">Транскрипт</span>
                </CardHeader>
                <CardContent className="p-5 space-y-2 text-sm flex-1">
                  <p className="text-base font-bold text-[#182840]">{student.user.fullName}</p>
                  <p className="text-xs text-slate-600">
                    Группа: <strong>{student.group.name}</strong> (
                    {computeCourseFromGroupCode(student.group.name, student.course)} курс) ·{' '}
                    {student.specialty.code} — {pickLocalized(student.specialty, locale)}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-2">
                    <Badge variant="secondary">
                      GPA: {student.gpa > 0 ? student.gpa.toFixed(2) : 'Оценок пока нет'}
                    </Badge>
                    <Badge variant="outline">{labelFundingType(student.fundingType)}</Badge>
                    {student.fundingType === 'PAID' && student.tuitionDebt > 0 && (
                      <Badge variant="destructive">
                        Долг: {student.tuitionDebt.toLocaleString('ru-RU')} ₸
                      </Badge>
                    )}
                  </div>
                </CardContent>
              </ClickableCard>

              <Card className="lg:col-span-5 flex flex-col border-slate-200/90">
                <CardHeader className="border-b border-slate-100 py-3.5 px-5">
                  <CardTitle className="text-[15px] font-bold text-[#182840]">
                    Куратор группы {student.group.name}
                  </CardTitle>
                </CardHeader>
                <CardContent className="p-5 flex-1 flex flex-col justify-between gap-3">
                  {student.group.curator ? (
                    <>
                      <div className="space-y-1.5">
                        <p className="text-sm font-bold text-[#182840] flex items-center gap-1.5">
                          <UserCheck className="h-4 w-4 text-[#EA580C]" />
                          {student.group.curator.fullName}
                        </p>
                        {student.group.curator.phone && (
                          <p className="text-xs text-slate-600 flex items-center gap-1.5">
                            <Phone className="h-3.5 w-3.5 text-slate-400" />
                            {student.group.curator.phone}
                          </p>
                        )}
                        <p className="text-xs text-slate-500">{student.group.curator.email}</p>
                      </div>
                      <Link
                        href={`/mail?to=${student.group.curator.id}`}
                        className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#182840] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#223552] transition w-fit"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        Написать куратору
                      </Link>
                    </>
                  ) : (
                    <p className="text-xs text-slate-500">Куратор группы пока не назначен.</p>
                  )}
                </CardContent>
              </Card>
            </div>

            {/* Second row: Grades by date + Absences summary (equal height) */}
            <div className="grid gap-5 lg:grid-cols-12 items-stretch">
              <ClickableCard href="/journal" className="lg:col-span-7 flex flex-col overflow-hidden">
                <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
                  <CardTitle className="text-[15px] font-bold text-[#182840]">
                    Последние оценки
                  </CardTitle>
                  <span className="text-xs font-semibold text-[#EA580C]">Полный журнал</span>
                </CardHeader>
                <CardContent className="p-0 divide-y divide-slate-100 flex-1">
                  {recentScoredGrades.length === 0 ? (
                    <p className="px-5 py-6 text-xs text-slate-500">Оценок пока нет.</p>
                  ) : (
                    recentScoredGrades.map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs"
                      >
                        <div className="min-w-0 flex items-center gap-2.5">
                          <span className="text-[11px] font-mono text-slate-400 shrink-0 tabular-nums">
                            {new Date(g.date).toLocaleDateString('ru-RU')}
                          </span>
                          <div className="min-w-0">
                            <span className="font-semibold text-[#182840] truncate block">
                              {cleanSubjectDisplayName(pickLocalized(g.stream.subject, locale))}
                            </span>
                            <span className="text-[11px] text-slate-500">
                              {labelGradeType(g.gradeType)}
                            </span>
                          </div>
                        </div>
                        <span
                          className={`rounded-md border px-2 py-0.5 text-xs font-extrabold tabular-nums shrink-0 ${scoreBadgeClass(
                            g.score ?? 0
                          )}`}
                        >
                          {g.score}
                        </span>
                      </div>
                    ))
                  )}
                </CardContent>
              </ClickableCard>

              <div className="lg:col-span-5 flex flex-col gap-5">
                <Card className="border-slate-200/90 overflow-hidden">
                  <CardHeader className="border-b border-slate-100 py-3.5 px-5">
                    <CardTitle className="text-[15px] font-bold text-[#182840]">
                      Пропуски занятий
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-4 space-y-3">
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div className="rounded-md border border-slate-200 bg-[#F7F9FC] p-3">
                        <p className="text-[11px] text-slate-500">За последний месяц</p>
                        <p className="mt-1 font-bold text-[#182840]">
                          <span className="text-red-600">{monthNu} н/у</span> ·{' '}
                          <span className="text-slate-600">{monthNp} н/п</span>
                        </p>
                      </div>
                      <div className="rounded-md border border-slate-200 bg-[#F7F9FC] p-3">
                        <p className="text-[11px] text-slate-500">За семестр</p>
                        <p className="mt-1 font-bold text-[#182840]">
                          <span className="text-red-600">{semNu} н/у</span> ·{' '}
                          <span className="text-slate-600">{semNp} н/п</span>
                        </p>
                      </div>
                    </div>

                    {allAbsences.length > 0 ? (
                      <div className="divide-y divide-slate-100 border-t border-slate-100">
                        {allAbsences.slice(0, 5).map((ab) => (
                          <div
                            key={ab.id}
                            className="flex items-center justify-between gap-2 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <span className="font-mono text-[11px] text-slate-400 mr-2">
                                {new Date(ab.date).toLocaleDateString('ru-RU')}
                              </span>
                              <span className="text-[#182840] font-medium truncate">
                                {cleanSubjectDisplayName(pickLocalized(ab.stream.subject, locale))}
                              </span>
                            </div>
                            <Badge variant={ab.attendance === 'NU' ? 'destructive' : 'outline'}>
                              {ab.attendance === 'NU' ? 'н/у' : 'н/п'}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-emerald-700">Пропусков не зафиксировано.</p>
                    )}
                  </CardContent>
                </Card>

                <EventCalendarWidget
                  initialEvents={calendarEvents}
                  currentUserId={user.id}
                  canEdit={false}
                  maxEvents={3}
                />
              </div>
            </div>
          </div>
        ) : (
          <Card>
            <CardContent className="py-10 text-center text-sm text-slate-500">
              К вашему аккаунту родителя ещё не привязан студент. Обратитесь в офис-регистратор.
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  // =========================================================================
  // 3. DIRECTOR DASHBOARD (TZ 5.1: Unified metrics, "Требует решения", equal columns, 1 row/student)
  // =========================================================================
  if (user.role === 'DIRECTOR') {
    const [metrics, statements, recentOrders] = await Promise.all([
      getCollegeMetrics(prisma),
      prisma.gradeStatement.findMany({
        include: { stream: { include: { subject: true, group: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 8,
      }),
      prisma.order.findMany({
        include: { items: true },
        orderBy: { date: 'desc' },
        take: 5,
      }),
    ]);

    const submittedStatementsCount = statements.filter((s) => s.status === 'SUBMITTED').length;
    const approvedStatements = statements.filter((s) => s.status === 'APPROVED').slice(0, 5);
    const nonAdmissionCount = metrics.groupedAcademicDebts.filter((d) =>
      d.tags.includes('Недопуск')
    ).length;

    const shownDebtors = metrics.topFinancialDebtors.slice(0, 5);
    const remainingDebtors = Math.max(0, metrics.topFinancialDebtors.length - shownDebtors.length);

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.DIRECTOR} · Учебный год 2026–2027`}
          fullName={user.fullName}
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={canUseStaffNotifApi}
        />

        {/* Top 4 Unified KPIs */}
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <ClickableCard href="/registrar">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">Активный контингент</p>
                <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
              </div>
              <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
                {metrics.activeCount}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Грант: <strong>{metrics.grantCount}</strong> · Платно:{' '}
                <strong>{metrics.paidCount}</strong>
              </p>
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/academic-debts">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">Академ. задолженности</p>
                <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
              </div>
              <p className="text-2xl font-extrabold text-red-600 mt-1 tabular-nums">
                {metrics.academicDebtsUniqueStudents}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Студентов · Экз: <strong>{metrics.failedExamsCount}</strong> · РК:{' '}
                <strong>{metrics.failedMidtermsCount}</strong>
              </p>
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/finance">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Должники &gt; {metrics.debtThreshold.toLocaleString('ru-RU')} ₸
                </p>
                <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
              </div>
              <p className="text-2xl font-extrabold text-[#EA580C] mt-1 tabular-nums">
                {metrics.financialDebtorsCount}
              </p>
              <p className="text-[11px] text-slate-500 mt-1 tabular-nums">
                Сумма долга: {metrics.financialDebtorsTotalKzt.toLocaleString('ru-RU')} ₸
              </p>
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/summary-statements">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">Средний GPA колледжа</p>
                <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
              </div>
              <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
                {metrics.collegeAvgGpa !== null ? metrics.collegeAvgGpa.toFixed(2) : 'Нет данных'}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                По {metrics.gradedStudentsCount} аттестованным студентам
              </p>
            </CardContent>
          </ClickableCard>
        </div>

        {/* TZ 5.1: "Требует решения" Executive Summary Strip */}
        {(submittedStatementsCount > 0 || nonAdmissionCount > 0 || metrics.financialDebtorsCount > 0) && (
          <Card className="border-amber-200/80 bg-[#FFFBF5]">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#182840]">
                <ShieldAlert className="h-4 w-4 text-[#EA580C]" />
                Требует внимания
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {submittedStatementsCount > 0 && (
                  <Link
                    href="/statements"
                    className="rounded-md border border-slate-200 bg-white px-2.5 py-1 font-semibold text-[#182840] hover:border-[#EA580C]"
                  >
                    Ведомости на проверке: {submittedStatementsCount}
                  </Link>
                )}
                {nonAdmissionCount > 0 && (
                  <Link
                    href="/academic-debts"
                    className="rounded-md border border-red-200 bg-white px-2.5 py-1 font-semibold text-red-700 hover:border-red-400"
                  >
                    Недопуски к сессии: {nonAdmissionCount}
                  </Link>
                )}
                {metrics.financialDebtorsCount > 0 && (
                  <Link
                    href="/finance"
                    className="rounded-md border border-amber-200 bg-white px-2.5 py-1 font-semibold text-[#C25314] hover:border-[#EA580C]"
                  >
                    Крупные долги: {metrics.financialDebtorsCount} (
                    {metrics.financialDebtorsTotalKzt.toLocaleString('ru-RU')} ₸)
                  </Link>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Two Equal-Height Columns */}
        <div className="grid gap-5 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col gap-5">
            {/* Academic Debts — ONE ROW PER STUDENT with compact badges */}
            <ClickableCard href="/academic-debts" className="overflow-hidden">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
                <CardTitle className="text-[15px] font-bold text-[#182840]">
                  Академические задолженности
                </CardTitle>
                <span className="text-xs font-semibold text-[#EA580C]">
                  Реестр ({metrics.academicDebtsUniqueStudents})
                </span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {metrics.groupedAcademicDebts.length === 0 ? (
                  <p className="px-5 py-5 text-xs text-slate-500">
                    Академических задолженностей не обнаружено.
                  </p>
                ) : (
                  metrics.groupedAcademicDebts.slice(0, 6).map((st) => (
                    <div
                      key={st.studentId}
                      className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#182840] truncate">
                          {st.studentName}{' '}
                          <span className="font-normal text-slate-500">({st.groupName})</span>
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Задолженностей по дисциплинам: {st.items.length}
                        </p>
                      </div>
                      <div className="flex flex-wrap justify-end gap-1 shrink-0">
                        {st.tags.map((tag) => (
                          <Badge
                            key={tag}
                            variant={
                              tag === 'Сессия' || tag === 'Недопуск' ? 'destructive' : 'warning'
                            }
                            className="text-[10px]"
                          >
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    </div>
                  ))
                )}
              </CardContent>
            </ClickableCard>

            {/* Statements & Orders */}
            <Card className="border-slate-200/90 overflow-hidden flex-1">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
                <CardTitle className="text-[15px] font-bold text-[#182840]">
                  Ведомости и приказы
                </CardTitle>
                <Link
                  href="/statements"
                  className="text-xs font-semibold text-[#EA580C] hover:underline"
                >
                  Ведомости
                </Link>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {approvedStatements.map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center justify-between gap-3 px-5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#182840] truncate">
                        {st.number} · {st.stream.group.name}
                      </p>
                      <p className="text-slate-500 truncate">
                        {cleanSubjectDisplayName(pickLocalized(st.stream.subject, locale))}
                      </p>
                    </div>
                    <Badge variant="success" className="shrink-0">
                      Утверждена
                    </Badge>
                  </div>
                ))}
                {recentOrders.slice(0, 4).map((o) => (
                  <div key={o.id} className="px-5 py-2.5 text-xs">
                    <p className="text-[#182840] truncate">
                      <span className="font-bold">{formatOrderNumber(o.number)}</span> ·{' '}
                      <span className="text-slate-500 tabular-nums">
                        {new Date(o.date).toLocaleDateString('ru-RU')}
                      </span>{' '}
                      · <span className="text-slate-600">{o.reason}</span>
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>

          <div className="lg:col-span-6 flex flex-col gap-5">
            <ClickableCard href="/finance" className="overflow-hidden">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
                <CardTitle className="text-[15px] font-bold text-[#182840]">
                  Финансовая задолженность
                </CardTitle>
                <span className="text-xs font-semibold text-[#EA580C]">
                  Все ({metrics.financialDebtorsCount})
                </span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {shownDebtors.length === 0 ? (
                  <p className="px-5 py-5 text-xs text-slate-500">
                    Должников свыше порога нет.
                  </p>
                ) : (
                  <>
                    {shownDebtors.map((s) => (
                      <div
                        key={s.id}
                        className="flex items-center justify-between gap-2 px-5 py-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-[#182840] truncate">{s.fullName}</p>
                          <p className="text-slate-500">Группа {s.groupName}</p>
                        </div>
                        <span className="font-bold text-red-600 tabular-nums shrink-0">
                          {s.tuitionDebt.toLocaleString('ru-RU')} ₸
                        </span>
                      </div>
                    ))}
                    {remainingDebtors > 0 && (
                      <div className="px-5 py-2.5 text-xs font-semibold text-[#EA580C]">
                        Ещё {remainingDebtors} должников →
                      </div>
                    )}
                  </>
                )}
              </CardContent>
            </ClickableCard>

            <div className="flex-1">
              <EventCalendarWidget
                initialEvents={calendarEvents}
                currentUserId={user.id}
                canEdit={false}
                maxEvents={3}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 4. DISPATCHER DASHBOARD (TZ 5.3: Substitutions today, Overlaps to verify, Exams, 3 Calendar events)
  // =========================================================================
  if (user.role === 'DISPATCHER') {
    const [allSchedules, upcomingExams] = await Promise.all([
      prisma.schedule.findMany({
        include: {
          stream: { include: { subject: true, group: true, teacher: true } },
          substituteTeacher: { select: { fullName: true } },
        },
        orderBy: [{ dayOfWeek: 'asc' }, { pairNumber: 'asc' }],
      }),
      prisma.examSchedule.findMany({
        include: {
          stream: { include: { subject: true, group: true } },
          examiner: { select: { fullName: true } },
        },
        orderBy: { examDate: 'asc' },
        take: 5,
      }),
    ]);

    const todaySubstitutions = allSchedules.filter(
      (s) => s.substituteTeacherId !== null && s.dayOfWeek === todayDow
    );
    const allSubstitutions = allSchedules.filter((s) => s.substituteTeacherId !== null);
    const missingRoomOrTeacher = allSchedules.filter(
      (s) => !s.room.trim() || !s.stream.teacherId
    );

    // Detect overlaps across existing schedule slots
    const candidates = allSchedules.map((e) => ({
      id: e.id,
      streamId: e.streamId,
      dayOfWeek: e.dayOfWeek,
      pairNumber: e.pairNumber,
      building: e.building,
      room: e.room,
      weekType: 'ALL' as ScheduleWeekType,
      teacherId: e.substituteTeacherId || e.stream.teacherId,
      groupId: e.stream.groupId,
      subgroup: e.stream.subgroup,
      semester: e.stream.semester,
      academicYear: e.stream.academicYear,
    }));

    const overlapItems: Array<{ schedule: (typeof allSchedules)[number]; reason: string }> = [];
    for (let i = 0; i < allSchedules.length; i++) {
      const cols = detectScheduleCollisions(candidates[i], candidates);
      if (cols.length > 0) {
        overlapItems.push({
          schedule: allSchedules[i],
          reason: cols[0].message,
        });
      }
    }

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.DISPATCHER} · Занятий в сетке: ${allSchedules.length}`}
          fullName={user.fullName}
          actions={
            <Link
              href="/schedule"
              className="rounded-md bg-[#182840] px-4 py-2 text-xs font-semibold text-white hover:bg-[#223552] transition"
            >
              Конструктор расписания
            </Link>
          }
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={canUseStaffNotifApi}
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <ClickableCard href="/schedule">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">Замены на сегодня</p>
              <p className="text-2xl font-extrabold text-[#EA580C] mt-1 tabular-nums">
                {todaySubstitutions.length}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Всего активных замен: {allSubstitutions.length}
              </p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/schedule">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">Накладки в расписании</p>
              <p className="text-2xl font-extrabold text-amber-600 mt-1 tabular-nums">
                {overlapItems.length}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">Требуют проверки</p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/schedule">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">Без преподавателя / ауд.</p>
              <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
                {missingRoomOrTeacher.length}
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Всего пар в сетке: {allSchedules.length}
              </p>
            </CardContent>
          </ClickableCard>
        </div>

        <div className="grid gap-5 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 flex flex-col gap-5">
            <Card className="border-slate-200/90 overflow-hidden">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
                <CardTitle className="text-[15px] font-bold text-[#182840]">
                  Сегодня — замены и изменения
                </CardTitle>
                <Link
                  href="/schedule"
                  className="text-xs font-semibold text-[#EA580C] hover:underline"
                >
                  Оформить замену
                </Link>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {allSubstitutions.length === 0 ? (
                  <p className="px-5 py-5 text-xs text-slate-500">
                    Замен и отменённых пар на сегодня нет.
                  </p>
                ) : (
                  allSubstitutions.slice(0, 6).map((s) => (
                    <div key={s.id} className="px-5 py-3 text-xs space-y-0.5">
                      <p className="font-bold text-[#182840]">
                        {s.stream.group.name} ·{' '}
                        {cleanSubjectDisplayName(pickLocalized(s.stream.subject, locale))} (
                        {s.startTime}–{s.endTime})
                      </p>
                      <p className="text-slate-500">
                        {s.stream.teacher.fullName} →{' '}
                        <strong className="text-[#C25314]">{s.substituteTeacher?.fullName}</strong>
                      </p>
                    </div>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="border-slate-200/90 overflow-hidden flex-1">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
                <CardTitle className="text-[15px] font-bold text-[#182840]">
                  Накладки (для проверки)
                </CardTitle>
                <Link
                  href="/schedule"
                  className="text-xs font-semibold text-[#EA580C] hover:underline"
                >
                  Открыть конструктор
                </Link>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {overlapItems.length === 0 ? (
                  <p className="px-5 py-5 text-xs text-emerald-700">
                    Накладок в текущем расписании не обнаружено.
                  </p>
                ) : (
                  overlapItems.slice(0, 6).map((ov) => (
                    <Link
                      key={ov.schedule.id}
                      href={`/schedule?groupId=${ov.schedule.stream.groupId}`}
                      className="flex items-center justify-between gap-2 px-5 py-3 text-xs hover:bg-slate-50 transition"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#182840] truncate">
                          {ov.schedule.stream.group.name} · {ov.schedule.startTime}–
                          {ov.schedule.endTime} (ауд. {ov.schedule.room})
                        </p>
                        <p className="text-amber-700 truncate mt-0.5">{ov.reason}</p>
                      </div>
                      <span className="text-[#EA580C] font-semibold shrink-0">Проверить</span>
                    </Link>
                  ))
                )}
              </CardContent>
            </Card>
          </div>

          <div className="lg:col-span-5 flex flex-col gap-5">
            <ClickableCard href="/schedule?view=exams" className="overflow-hidden">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
                <CardTitle className="text-[15px] font-bold text-[#182840]">
                  Ближайшие экзамены
                </CardTitle>
                <span className="text-xs font-semibold text-[#EA580C]">
                  Все ({upcomingExams.length})
                </span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {upcomingExams.length === 0 ? (
                  <p className="px-5 py-5 text-xs text-slate-500">Экзамены пока не назначены.</p>
                ) : (
                  upcomingExams.map((ex) => (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between gap-2 px-5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#182840] truncate">
                          {ex.stream.group.name} ·{' '}
                          {cleanSubjectDisplayName(pickLocalized(ex.stream.subject, locale))}
                        </p>
                        <p className="text-slate-500 truncate">
                          {ex.examiner.fullName} · ауд. {ex.room}
                        </p>
                      </div>
                      <span className="font-semibold text-[#182840] tabular-nums shrink-0">
                        {new Date(ex.examDate).toLocaleDateString('ru-RU')}
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </ClickableCard>

            <div className="flex-1">
              <EventCalendarWidget
                initialEvents={calendarEvents}
                currentUserId={user.id}
                canCreateGlobal
                canEdit
                maxEvents={3}
              />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 5. REGISTRAR DASHBOARD (TZ 5.2: Main block = Student Requests; NO "Ведомостей на утверждении")
  // =========================================================================
  if (user.role === 'REGISTRAR') {
    const [metrics, groupCount, openServices, summaryAccessRequests] = await Promise.all([
      getCollegeMetrics(prisma),
      prisma.group.count(),
      prisma.serviceRequest.findMany({
        where: {
          status: { in: ['NEW', 'IN_PROGRESS'] },
          category: { not: 'SUMMARY_ACCESS' },
        },
        include: {
          student: { include: { user: { select: { fullName: true } }, group: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
      prisma.serviceRequest.findMany({
        where: { category: 'SUMMARY_ACCESS', status: 'NEW' },
        include: {
          student: { include: { user: { select: { fullName: true } }, group: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 6,
      }),
    ]);

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.REGISTRAR} · Контингент и обслуживание обучающихся`}
          fullName={user.fullName}
          actions={
            <Link
              href="/registrar"
              className="rounded-md bg-[#182840] px-4 py-2 text-xs font-semibold text-white hover:bg-[#223552] transition"
            >
              Контингент и импорт НОБД
            </Link>
          }
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={canUseStaffNotifApi}
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <ClickableCard href="/registrar">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">Студентов / Групп</p>
              <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
                {metrics.activeCount}{' '}
                <span className="text-sm text-slate-400">/ {groupCount}</span>
              </p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/services">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">Заявок ЦОО в работе</p>
              <p className="text-2xl font-extrabold text-[#EA580C] mt-1 tabular-nums">
                {openServices.length + summaryAccessRequests.length}
              </p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/finance">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">
                Должников &gt; {metrics.debtThreshold.toLocaleString('ru-RU')} ₸
              </p>
              <p className="text-2xl font-extrabold text-red-600 mt-1 tabular-nums">
                {metrics.financialDebtorsCount}
              </p>
            </CardContent>
          </ClickableCard>
        </div>

        <div className="grid gap-5 lg:grid-cols-12 items-stretch">
          <ClickableCard href="/services" className="lg:col-span-7 flex flex-col overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
              <CardTitle className="text-[15px] font-bold text-[#182840]">
                Запросы студентов (справки и транскрипты)
              </CardTitle>
              <span className="text-xs font-semibold text-[#EA580C]">Обработать</span>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-slate-100 flex-1">
              {openServices.length === 0 ? (
                <p className="px-5 py-6 text-xs text-slate-500">Все заявки ЦОО обработаны.</p>
              ) : (
                openServices.map((sr) => (
                  <div
                    key={sr.id}
                    className="flex items-center justify-between gap-2 px-5 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#182840] truncate">
                        {sr.requestNumber} · {sr.serviceName}
                      </p>
                      <p className="text-slate-500 mt-0.5">
                        {sr.student.user.fullName} ({sr.student.group.name})
                      </p>
                    </div>
                    <Badge
                      variant={sr.status === 'NEW' ? 'default' : 'secondary'}
                      className="whitespace-nowrap shrink-0"
                    >
                      {sr.status === 'NEW' ? 'Новая' : 'В работе'}
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/statements" className="lg:col-span-5 flex flex-col overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
              <CardTitle className="text-[15px] font-bold text-[#182840]">
                Запросы доступа к сводной ведомости
              </CardTitle>
              <span className="text-xs font-semibold text-[#EA580C]">Ведомости</span>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-slate-100 flex-1">
              {summaryAccessRequests.length === 0 ? (
                <p className="px-5 py-6 text-xs text-slate-500">
                  Новых запросов на просмотр сводной ведомости нет.
                </p>
              ) : (
                summaryAccessRequests.map((req) => (
                  <div key={req.id} className="px-5 py-3 text-xs">
                    <p className="font-bold text-[#182840]">{req.student.user.fullName}</p>
                    <p className="text-slate-500 mt-0.5">
                      Группа {req.student.group.name} · {req.serviceName}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </ClickableCard>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 6. TEACHER DASHBOARD (TZ 5.5: ONLY Notifications, Announcements (if any), Full-Width Weekly Grid)
  // =========================================================================
  if (user.role === 'TEACHER') {
    const [weekClassesRaw, timeSlots, announcementsRaw, studyGraph] = await Promise.all([
      prisma.schedule.findMany({
        where: {
          OR: [{ stream: { teacherId: user.id } }, { substituteTeacherId: user.id }],
        },
        include: {
          stream: { include: { subject: true, group: true } },
        },
        orderBy: [{ dayOfWeek: 'asc' }, { pairNumber: 'asc' }],
      }),
      getConfiguredTimeSlots(prisma),
      prisma.announcement.findMany({
        where: { groupId: null },
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
        take: 4,
      }),
      getGroupStudyGraph(prisma),
    ]);

    const announcements = announcementsRaw.filter(isAnnouncementFresh).slice(0, 3);
    const weekMeta = getWeekMeta();

    // Filter teacher's weekly schedule strictly by per-group Study Process Graph for the current week
    const weekClasses = weekClassesRaw.filter((c) => {
      const wd = weekMeta.days.find((d) => d.dayOfWeek === c.dayOfWeek);
      return !wd || isGroupStudyingOnDate(studyGraph, c.stream.group.name, wd.date);
    });

    const gridLessons: WeeklyGridLesson[] = weekClasses.map((c) => ({
      id: c.id,
      dayOfWeek: c.dayOfWeek,
      pairNumber: c.pairNumber,
      startTime: c.startTime,
      endTime: c.endTime,
      subjectName: pickLocalized(c.stream.subject, locale),
      groupName: c.stream.group.name,
      building: c.building,
      room: c.room,
      classType: c.classType,
      streamId: c.streamId,
    }));

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.TEACHER} · Занятий по графику на неделе (${weekMeta.rangeLabel}): ${weekClasses.length}`}
          fullName={user.fullName}
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={canUseStaffNotifApi}
        />

        {announcements.length > 0 && (
          <Card className="border-slate-200/90 overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3 px-5">
              <CardTitle className="text-[14px] font-bold text-[#182840]">
                Объявления колледжа
              </CardTitle>
              <Link href="/mail" className="text-xs font-semibold text-[#EA580C] hover:underline">
                Все объявления
              </Link>
            </CardHeader>
            <CardContent className="p-4 grid gap-3 md:grid-cols-3">
              {announcements.map((a) => (
                <div key={a.id} className="rounded-md border border-slate-100 bg-[#F7F9FC] p-3">
                  <p className="text-xs font-bold text-[#182840]">{a.title}</p>
                  <p className="text-xs text-slate-600 mt-1 line-clamp-2">{a.body}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <WeeklyScheduleGrid
          lessons={gridLessons}
          timeSlots={timeSlots}
          todayDow={todayDow}
          weekDays={weekMeta.days}
          weekRangeLabel={weekMeta.rangeLabel}
          showJournalLink
          showGroup
          title="Моё расписание на неделю (по графику)"
        />
      </div>
    );
  }

  // =========================================================================
  // 7. DEPT_HEAD / ADMIN DASHBOARD (TZ 5.4: Statements on approval & deadlines + College KPIs + Grade-Lock)
  // =========================================================================
  const [metrics, groupCount, allStatements, unlockList] = await Promise.all([
    getCollegeMetrics(prisma),
    prisma.group.count(),
    prisma.gradeStatement.findMany({
      include: { stream: { include: { subject: true, group: true, teacher: true } } },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.gradeUnlockRequest.findMany({
      where: { status: 'PENDING' },
      include: {
        teacher: { select: { fullName: true } },
        grade: {
          include: {
            student: { include: { user: { select: { fullName: true } }, group: true } },
            stream: { include: { subject: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 6,
    }),
  ]);

  const submittedStatements = allStatements.filter((s) => s.status === 'SUBMITTED');
  const approvedCount = allStatements.filter((s) => s.status === 'APPROVED').length;
  const draftCount = allStatements.filter((s) => s.status === 'DRAFT').length;

  return (
    <div className="space-y-5">
      <WelcomeHeader
        metaLine={`${dict.roles[user.role]} · Учебный год 2026–2027`}
        fullName={user.fullName}
      />

      <NotificationsBanner
        initialItems={bannerNotifications}
        canUseStaffApi={canUseStaffNotifApi}
      />

      {/* College KPIs (TZ 5.4) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <ClickableCard href="/schedule">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500">Учебных групп</p>
            <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
              {groupCount}
            </p>
          </CardContent>
        </ClickableCard>
        <ClickableCard href="/statements">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500">Сданные / несданные ведомости</p>
            <p className="text-2xl font-extrabold text-[#182840] mt-1 tabular-nums">
              {approvedCount + submittedStatements.length}{' '}
              <span className="text-sm text-slate-400">/ {draftCount}</span>
            </p>
            <p className="text-[11px] text-[#EA580C] mt-0.5">
              На утверждении: {submittedStatements.length}
            </p>
          </CardContent>
        </ClickableCard>
        <ClickableCard href="/academic-debts">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500">Академ. задолженности</p>
            <p className="text-2xl font-extrabold text-red-600 mt-1 tabular-nums">
              {metrics.academicDebtsUniqueStudents}
            </p>
          </CardContent>
        </ClickableCard>
        <ClickableCard href="/unlock-requests">
          <CardContent className="p-4">
            <p className="text-xs font-medium text-slate-500">Заявки на разблокировку</p>
            <p className="text-2xl font-extrabold text-[#EA580C] mt-1 tabular-nums">
              {unlockList.length}
            </p>
          </CardContent>
        </ClickableCard>
      </div>

      {/* Equal-height Main Row */}
      <div className="grid gap-5 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-7 flex flex-col gap-5">
          {/* Main block: Statements awaiting approval */}
          <ClickableCard href="/statements" className="overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
              <CardTitle className="text-[15px] font-bold text-[#182840]">
                Ведомости на утверждении и дедлайны
              </CardTitle>
              <span className="text-xs font-semibold text-[#EA580C]">Управление</span>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-slate-100">
              {submittedStatements.length === 0 ? (
                <p className="px-5 py-5 text-xs text-slate-500">
                  Нет ведомостей, ожидающих утверждения.
                </p>
              ) : (
                submittedStatements.slice(0, 6).map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#182840] truncate">
                        {st.number} · {st.stream.group.name}
                      </p>
                      <p className="text-slate-500 truncate mt-0.5">
                        {cleanSubjectDisplayName(pickLocalized(st.stream.subject, locale))} ·{' '}
                        {st.stream.teacher.fullName}
                      </p>
                    </div>
                    <Badge variant="default" className="shrink-0">
                      {labelStatementStatus(st.status)}
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/unlock-requests" className="overflow-hidden flex-1">
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
              <CardTitle className="flex items-center gap-2 text-[15px] font-bold text-[#182840]">
                <LockOpen className="h-4 w-4 text-[#EA580C]" />
                Заявки на разблокировку оценок
              </CardTitle>
              <span className="text-xs font-semibold text-[#EA580C]">Рассмотреть</span>
            </CardHeader>
            <CardContent className="p-0 divide-y divide-slate-100">
              {unlockList.length === 0 ? (
                <p className="px-5 py-5 text-xs text-slate-500">Ожидающих заявок нет.</p>
              ) : (
                unlockList.map((req) => (
                  <div key={req.id} className="px-5 py-3 text-xs space-y-0.5">
                    <p className="font-bold text-[#182840]">
                      {req.grade.student.user.fullName} ({req.grade.student.group.name}) ·{' '}
                      {labelGradeType(req.grade.gradeType)} · {req.oldScore ?? '—'} →{' '}
                      {req.newScore ?? '—'}
                    </p>
                    <p className="text-slate-500">
                      {req.teacher.fullName} · Основание: {req.documentRef}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </ClickableCard>
        </div>

        <div className="lg:col-span-5 flex flex-col">
          <div className="flex-1">
            <EventCalendarWidget
              initialEvents={calendarEvents}
              currentUserId={user.id}
              canCreateGlobal={canEditCalendar}
              canEdit={canEditCalendar}
              maxEvents={3}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
