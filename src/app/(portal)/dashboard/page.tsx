import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  LockOpen,
  Wallet,
} from 'lucide-react';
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
import {
  StudentDashboard,
  StudentDashboardData,
  WidgetConfigItem,
} from '@/components/student-dashboard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getAcademicDebtsReport } from '@/lib/academic-debts';
import { getCurrentUser, getRequestLocale } from '@/lib/auth';
import { calculateCurrentAverage, calculateStreamSummary } from '@/lib/grading';
import { getDictionary } from '@/lib/i18n';
import { NOTIFICATION_ELIGIBLE_ROLES } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';
import { extractTarificationMeta } from '@/lib/tarification-meta';
import {
  getCurrentWeekParity,
  pickLocalized,
  pickLocalizedQualification,
} from '@/lib/utils';

const DAY_NAMES_UPPER: Record<number, string> = {
  1: 'ПОНЕДЕЛЬНИК',
  2: 'ВТОРНИК',
  3: 'СРЕДА',
  4: 'ЧЕТВЕРГ',
  5: 'ПЯТНИЦА',
  6: 'СУББОТА',
};

function getGreetingName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length >= 3) return `${parts[1]} ${parts[2]}`;
  if (parts.length === 2) return parts[1];
  return fullName;
}

function getDateForWeekday(dayOfWeek: number): string {
  const now = new Date();
  const currentJs = now.getDay(); // 0=Sun..6=Sat
  const currentDow = currentJs === 0 ? 7 : currentJs;
  const diff = dayOfWeek - currentDow;
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff);
  return target
    .toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })
    .toUpperCase();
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

  const locale = await getRequestLocale(user.preferredLocale);
  const dict = getDictionary(locale);
  const parity = getCurrentWeekParity();
  const parityLower = parity === 'NUMERATOR' ? 'числитель' : 'знаменатель';
  const todayJs = new Date().getDay();
  const todayDow = todayJs === 0 ? 1 : todayJs;

  const canUseStaffNotifApi = NOTIFICATION_ELIGIBLE_ROLES.includes(user.role);

  const [rawCalendarEvents, debtThresholdSetting, staffNotifications, unreadMails] =
    await Promise.all([
      prisma.academicCalendarEvent.findMany({
        where: {
          OR: [{ eventType: { not: 'PERSONAL' } }, { createdBy: user.id }],
        },
        orderBy: { startDate: 'asc' },
        take: 25,
      }),
      prisma.systemSetting.findUnique({
        where: { key: 'debt_block_threshold_kzt' },
      }),
      canUseStaffNotifApi || user.role === 'ADMIN'
        ? prisma.notification.findMany({
            where: { userId: user.id },
            orderBy: { createdAt: 'desc' },
            take: 25,
          })
        : Promise.resolve([]),
      prisma.mailMessage.findMany({
        where: {
          status: 'SENT',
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

  const bannerNotifications: BannerNotificationItem[] =
    staffNotifications.length > 0
      ? staffNotifications.map((n) => ({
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

  const canCreateGlobalEvents = [
    'ADMIN',
    'DIRECTOR',
    'REGISTRAR',
    'DEPT_HEAD',
    'DISPATCHER',
  ].includes(user.role);

  const debtThreshold = Number(debtThresholdSetting?.value || 100000);

  // 1. STUDENT DASHBOARD
  if (user.role === 'STUDENT' && user.studentProfile) {
    const st = user.studentProfile;

    const [orders, announcements, streams, assignments] = await Promise.all([
      prisma.orderItem.findMany({
        where: { studentId: st.id },
        include: { order: true },
        orderBy: { order: { date: 'desc' } },
      }),
      prisma.announcement.findMany({
        where: { OR: [{ groupId: null }, { groupId: st.groupId }] },
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
        take: 5,
      }),
      prisma.stream.findMany({
        where: {
          groupId: st.groupId,
          OR: [{ subgroup: 0 }, { subgroup: st.subgroup }],
        },
        include: {
          subject: true,
          teacher: { select: { fullName: true } },
          grades: { where: { studentId: st.id } },
          schedules: {
            where: {
              dayOfWeek: todayDow,
              status: 'APPROVED',
              weekType: { in: ['ALL', parity] },
            },
            orderBy: { pairNumber: 'asc' },
          },
        },
      }),
      prisma.assignment.findMany({
        where: {
          stream: {
            groupId: st.groupId,
            OR: [{ subgroup: 0 }, { subgroup: st.subgroup }],
          },
          deadline: { gte: new Date() },
        },
        include: {
          stream: { include: { subject: true } },
          submissions: { where: { studentId: st.id } },
        },
        orderBy: { deadline: 'asc' },
        take: 5,
      }),
    ]);

    const todaySchedule = streams
      .flatMap((s) =>
        s.schedules.map((sch) => ({
          id: sch.id,
          pairNumber: sch.pairNumber,
          startTime: sch.startTime,
          endTime: sch.endTime,
          subjectName: pickLocalized(s.subject, locale),
          classType: sch.classType,
          teacherName: s.teacher.fullName,
          building: sch.building,
          room: sch.room,
          streamCode: s.code,
          weekType: sch.weekType,
        }))
      )
      .sort((a, b) => a.pairNumber - b.pairNumber);

    const journalSummary = streams.slice(0, 5).map((s) => {
      const sum = calculateStreamSummary(s.grades, s.subject.controlForm);
      const cur = calculateCurrentAverage(s.grades, 1, 15);
      return {
        streamId: s.id,
        subjectName: pickLocalized(s.subject, locale),
        currentAvg: cur,
        pk1: sum.pk1,
        pk2: sum.pk2,
        rd: sum.rd,
      };
    });

    const byTerm = new Map<string, { weighted: number; credits: number }>();
    for (const s of streams) {
      const sum = calculateStreamSummary(s.grades, s.subject.controlForm);
      if (sum.gpa !== null) {
        const key = `${s.academicYear} • ${s.semester} сем.`;
        const cur = byTerm.get(key) ?? { weighted: 0, credits: 0 };
        cur.weighted += sum.gpa * s.subject.credits;
        cur.credits += s.subject.credits;
        byTerm.set(key, cur);
      }
    }

    const semesterGpas = Array.from(byTerm.entries()).map(([label, v]) => ({
      label,
      gpa: v.credits > 0 ? Math.round((v.weighted / v.credits) * 100) / 100 : 0,
      credits: v.credits,
    }));

    const activeAssignments = assignments.map((a) => {
      const sub = a.submissions[0];
      const statusLabel = sub
        ? sub.score !== null
          ? dict.lms.statuses.GRADED
          : dict.lms.statuses.SUBMITTED
        : dict.lms.statuses.IN_PROGRESS;
      return {
        id: a.id,
        title: a.title,
        subjectName: pickLocalized(a.stream.subject, locale),
        deadline: a.deadline.toISOString(),
        statusLabel,
      };
    });

    const initialWidgets = Array.isArray(user.widgetConfigJson)
      ? (user.widgetConfigJson as unknown as WidgetConfigItem[])
      : [];

    const dashData: StudentDashboardData = {
      profile: {
        fullName: user.fullName,
        iin: user.iin,
        avatarUrl: user.avatarUrl,
        specialtyCode: st.specialty.code,
        specialtyName: pickLocalized(st.specialty, locale),
        qualificationName: pickLocalizedQualification(st.specialty, locale),
        course: st.course,
        subgroup: st.subgroup,
        groupName: st.group.name,
        status: st.status,
        fundingType: st.fundingType,
        gpa: st.gpa,
        recordBookNo: st.recordBookNo,
        orders: orders.map((oi) => ({
          id: oi.id,
          number: oi.order.number,
          date: oi.order.date.toISOString(),
          type: oi.order.type,
          reason: oi.order.reason,
        })),
      },
      announcements: announcements.map((a) => ({
        id: a.id,
        title: a.title,
        body: a.body,
        createdAt: a.createdAt.toISOString(),
        isPinned: a.isPinned,
      })),
      todaySchedule,
      journalSummary,
      semesterGpas,
      activeAssignments,
      initialWidgets,
    };

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.STUDENT} · Группа ${st.group.name} · Неделя: ${parityLower}`}
          fullName={user.fullName}
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={false}
          emptyLabel="Новых сообщений и объявлений нет"
        />

        {st.tuitionDebt > debtThreshold && (
          <Link
            href="/finance"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 flex items-center justify-between gap-3 hover:bg-red-100/70 transition"
          >
            <div className="flex items-center gap-2.5 text-xs sm:text-sm text-red-800">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
              <span>
                Задолженность по оплате обучения:{' '}
                <strong>{st.tuitionDebt.toLocaleString('ru-RU')} ₸</strong> (порог{' '}
                {debtThreshold.toLocaleString('ru-RU')} ₸).
              </span>
            </div>
            <span className="text-xs font-semibold text-red-700 shrink-0">Подробнее</span>
          </Link>
        )}

        <StudentDashboard data={dashData} dict={dict} />

        <EventCalendarWidget
          initialEvents={calendarEvents}
          currentUserId={user.id}
          canCreateGlobal={false}
        />
      </div>
    );
  }

  // 2. PARENT DASHBOARD
  if (user.role === 'PARENT') {
    const link = user.parentLinks[0];
    const student = link
      ? await prisma.student.findUnique({
          where: { id: link.studentId },
          include: {
            user: true,
            group: true,
            specialty: true,
            grades: {
              include: { stream: { include: { subject: true } } },
              orderBy: { updatedAt: 'desc' },
              take: 10,
            },
          },
        })
      : null;

    const announcements = student
      ? await prisma.announcement.findMany({
          where: { OR: [{ groupId: null }, { groupId: student.groupId }] },
          orderBy: { createdAt: 'desc' },
          take: 5,
        })
      : [];

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.PARENT} · Неделя: ${parityLower}`}
          fullName={user.fullName}
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={false}
        />

        {student ? (
          <div className="grid gap-5 lg:grid-cols-12">
            <ClickableCard href="/transcript" className="lg:col-span-7">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5">
                <CardTitle>Обучающийся</CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Транскрипт</span>
              </CardHeader>
              <CardContent className="pt-4 space-y-2 text-sm">
                <p className="text-base font-bold text-[#182840]">{student.user.fullName}</p>
                <p className="text-xs text-slate-600">ИИН: {student.user.iin}</p>
                <p className="text-xs text-slate-600">
                  Группа: <strong>{student.group.name}</strong> ({student.course} курс) ·{' '}
                  {student.specialty.code} — {pickLocalized(student.specialty, locale)}
                </p>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Badge variant="secondary">GPA: {student.gpa.toFixed(2)}</Badge>
                  <Badge variant={student.tuitionDebt > debtThreshold ? 'destructive' : 'outline'}>
                    {student.fundingType === 'STATE_GRANT'
                      ? 'Государственный грант'
                      : student.tuitionDebt > 0
                      ? `Долг: ${student.tuitionDebt.toLocaleString('ru-RU')} ₸`
                      : 'Оплата без долгов'}
                  </Badge>
                </div>
              </CardContent>
            </ClickableCard>

            <div className="lg:col-span-5">
              <EventCalendarWidget
                initialEvents={calendarEvents}
                currentUserId={user.id}
                canCreateGlobal={false}
              />
            </div>

            <ClickableCard href="/journal" className="lg:col-span-12">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5">
                <CardTitle>Последние оценки и посещаемость</CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Полный журнал</span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {student.grades.map((g) => (
                  <div
                    key={g.id}
                    className="flex items-center justify-between px-5 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#182840]">
                        {pickLocalized(g.stream.subject, locale)}
                      </span>
                      <span className="ml-2 text-slate-400">
                        ({g.gradeType}, нед. {g.weekNumber})
                      </span>
                    </div>
                    <Badge
                      variant={
                        g.attendance === 'NU'
                          ? 'destructive'
                          : g.attendance === 'NP'
                          ? 'outline'
                          : 'secondary'
                      }
                    >
                      {g.attendance === 'NU'
                        ? 'н/у'
                        : g.attendance === 'NP'
                        ? 'н/п'
                        : g.score}
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </ClickableCard>

            <ClickableCard href="/mail" className="lg:col-span-12">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5">
                <CardTitle>Объявления группы и колледжа</CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Все объявления</span>
              </CardHeader>
              <CardContent className="pt-4 grid gap-3 md:grid-cols-2">
                {announcements.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-md border border-slate-100 bg-[#F7F9FC] p-3"
                  >
                    <p className="font-semibold text-xs text-[#182840]">{a.title}</p>
                    <p className="text-xs text-slate-500 mt-1">{a.body}</p>
                  </div>
                ))}
              </CardContent>
            </ClickableCard>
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

  // 3. DIRECTOR DASHBOARD (Executive Overview + Academic Debts)
  if (user.role === 'DIRECTOR') {
    const [students, statements, recentOrders, academicDebts] = await Promise.all([
      prisma.student.findMany({
        include: { user: { select: { fullName: true } }, group: true },
      }),
      prisma.gradeStatement.findMany({
        include: { stream: { include: { subject: true, group: true } } },
        orderBy: { updatedAt: 'desc' },
        take: 6,
      }),
      prisma.order.findMany({
        include: { items: true },
        orderBy: { date: 'desc' },
        take: 5,
      }),
      getAcademicDebtsReport(),
    ]);

    const active = students.filter((s) => s.status === 'ACTIVE');
    const grantCount = active.filter((s) => s.fundingType === 'STATE_GRANT').length;
    const paidCount = active.filter((s) => s.fundingType === 'PAID').length;
    const debtors = active.filter((s) => s.tuitionDebt > debtThreshold);
    const totalDebt = active.reduce((acc, s) => acc + s.tuitionDebt, 0);
    const avgGpa =
      active.length > 0
        ? active.reduce((acc, s) => acc + s.gpa, 0) / active.length
        : 0;
    const approvedStatements = statements.filter((st) => st.status === 'APPROVED').length;

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.DIRECTOR} · Учебный год 2026–2027 · Неделя: ${parityLower}`}
          fullName={user.fullName}
          actions={
            <>
              <Link
                href="/academic-debts"
                className="rounded-lg bg-[#182840] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#223552] transition"
              >
                Академ. задолженности ({academicDebts.stats.totalDebtItems})
              </Link>
              <Link
                href="/statements"
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#182840] hover:bg-slate-50 transition"
              >
                Сводные ведомости
              </Link>
            </>
          }
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={canUseStaffNotifApi}
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <ClickableCard href="/registrar">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">Активный контингент</p>
                <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
              </div>
              <p className="text-2xl font-extrabold text-[#182840] mt-1">{active.length}</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Грант: <strong>{grantCount}</strong> · Платно: <strong>{paidCount}</strong>
              </p>
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/academic-debts">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">Академ. задолженности</p>
                <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
              </div>
              <p className="text-2xl font-extrabold text-red-600 mt-1">
                {academicDebts.stats.totalDebtItems}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Студентов: <strong>{academicDebts.stats.uniqueStudentsCount}</strong> · Экз:{' '}
                <strong>{academicDebts.stats.failedExamsCount}</strong> · РК:{' '}
                <strong>{academicDebts.stats.failedMidtermsCount}</strong>
              </p>
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/finance">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">
                  Должники &gt; {debtThreshold.toLocaleString('ru-RU')} ₸
                </p>
                <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
              </div>
              <p className="text-2xl font-extrabold text-[#D95B16] mt-1">{debtors.length}</p>
              <p className="text-[11px] text-slate-500 mt-1">
                Общий долг: {totalDebt.toLocaleString('ru-RU')} ₸
              </p>
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/statements">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-medium text-slate-500">Средний GPA колледжа</p>
                <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
              </div>
              <p className="text-2xl font-extrabold text-[#182840] mt-1">
                {avgGpa.toFixed(2)}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                Ведомостей утв.: {approvedStatements} / {statements.length}
              </p>
            </CardContent>
          </ClickableCard>
        </div>

        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 space-y-5">
            <ClickableCard href="/academic-debts">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5">
                <CardTitle>Академические задолженности (экзамены, РК1/РК2)</CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Реестр</span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {academicDebts.items.length === 0 ? (
                  <p className="px-5 py-6 text-xs text-slate-500">
                    Академических задолженностей не обнаружено.
                  </p>
                ) : (
                  academicDebts.items.slice(0, 6).map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#182840] truncate">
                          {item.studentName}{' '}
                          <span className="font-normal text-slate-500">
                            ({item.groupName})
                          </span>
                        </p>
                        <p className="text-slate-500 truncate mt-0.5">
                          {item.subjectName} · {item.details}
                        </p>
                      </div>
                      <Badge
                        variant={item.severity === 'critical' ? 'destructive' : 'warning'}
                        className="shrink-0 whitespace-nowrap"
                      >
                        {item.debtLabel}
                      </Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </ClickableCard>

            <ClickableCard href="/statements">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5">
                <CardTitle>Статус сдачи ведомостей</CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Ведомости</span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {statements.map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center justify-between gap-3 px-5 py-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#182840] truncate">
                        {st.number} · {st.stream.group.name}
                      </p>
                      <p className="text-slate-500 truncate mt-0.5">
                        {pickLocalized(st.stream.subject, locale)} (
                        {st.type === 'EXAM' ? 'Экзамен' : 'Зачёт'})
                      </p>
                    </div>
                    <Badge
                      variant={
                        st.status === 'APPROVED'
                          ? 'success'
                          : st.status === 'SUBMITTED'
                          ? 'default'
                          : 'secondary'
                      }
                      className="whitespace-nowrap shrink-0"
                    >
                      {st.status === 'APPROVED'
                        ? 'Утверждена'
                        : st.status === 'SUBMITTED'
                        ? 'На проверке'
                        : 'Черновик'}
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </ClickableCard>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <ClickableCard href="/finance">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5">
                <CardTitle>Финансовая задолженность</CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Финансы</span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {debtors.length === 0 ? (
                  <p className="px-5 py-5 text-xs text-slate-500">
                    Должников свыше порога нет.
                  </p>
                ) : (
                  debtors.slice(0, 5).map((s) => (
                    <div
                      key={s.id}
                      className="flex items-center justify-between px-5 py-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#182840]">{s.user.fullName}</p>
                        <p className="text-slate-500">Группа {s.group.name}</p>
                      </div>
                      <span className="font-bold text-red-600 tabular-nums">
                        {s.tuitionDebt.toLocaleString('ru-RU')} ₸
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </ClickableCard>

            <EventCalendarWidget
              initialEvents={calendarEvents}
              currentUserId={user.id}
              canCreateGlobal
            />

            <ClickableCard href="/orders">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5">
                <CardTitle>Последние приказы</CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Все приказы</span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {recentOrders.map((o) => (
                  <div
                    key={o.id}
                    className="flex items-center justify-between px-5 py-2.5 text-xs"
                  >
                    <div className="min-w-0 pr-2">
                      <p className="font-semibold text-[#182840]">Приказ №{o.number}</p>
                      <p className="text-slate-500 truncate">{o.reason}</p>
                    </div>
                    <span className="text-slate-400 shrink-0 tabular-nums">
                      {new Date(o.date).toLocaleDateString('ru-RU')}
                    </span>
                  </div>
                ))}
              </CardContent>
            </ClickableCard>
          </div>
        </div>
      </div>
    );
  }

  // 4. DISPATCHER DASHBOARD
  if (user.role === 'DISPATCHER') {
    const [weekSlots, substitutions, draftSlots, upcomingExams] = await Promise.all([
      prisma.schedule.count(),
      prisma.schedule.findMany({
        where: { substituteTeacherId: { not: null } },
        include: {
          stream: { include: { subject: true, group: true, teacher: true } },
          substituteTeacher: { select: { fullName: true } },
        },
        take: 8,
      }),
      prisma.schedule.count({ where: { status: 'DRAFT' } }),
      prisma.examSchedule.findMany({
        include: {
          stream: { include: { subject: true, group: true } },
          examiner: { select: { fullName: true } },
        },
        orderBy: { examDate: 'asc' },
        take: 6,
      }),
    ]);

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.DISPATCHER} · Неделя: ${parityLower}`}
          fullName={user.fullName}
          actions={
            <Link
              href="/schedule"
              className="rounded-lg bg-[#182840] px-4 py-2 text-xs font-semibold text-white hover:bg-[#223552] transition"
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
              <p className="text-xs font-medium text-slate-500">Занятий в сетке недели</p>
              <p className="text-2xl font-extrabold text-[#182840] mt-1">{weekSlots}</p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/schedule">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">Активных замен</p>
              <p className="text-2xl font-extrabold text-[#D95B16] mt-1">
                {substitutions.length}
              </p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/schedule">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">Черновиков на утверждении</p>
              <p className="text-2xl font-extrabold text-amber-600 mt-1">{draftSlots}</p>
            </CardContent>
          </ClickableCard>
        </div>

        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 space-y-5">
            <ClickableCard href="/schedule">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5">
                <CardTitle>Ближайшие экзамены сессии</CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Расписание</span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {upcomingExams.length === 0 ? (
                  <p className="px-5 py-6 text-xs text-slate-500">
                    Экзамены пока не назначены.
                  </p>
                ) : (
                  upcomingExams.map((ex) => (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between px-5 py-3 text-xs"
                    >
                      <div>
                        <p className="font-bold text-[#182840]">
                          {ex.stream.group.name} · {pickLocalized(ex.stream.subject, locale)}
                        </p>
                        <p className="text-slate-500 mt-0.5">
                          {ex.examiner.fullName} · {ex.building}, ауд. {ex.room}
                        </p>
                      </div>
                      <span className="font-semibold text-[#182840] tabular-nums shrink-0">
                        {new Date(ex.examDate).toLocaleDateString('ru-RU')} {ex.startTime}
                      </span>
                    </div>
                  ))
                )}
              </CardContent>
            </ClickableCard>

            <ClickableCard href="/schedule">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5">
                <CardTitle>Оформленные замены преподавателей</CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Изменить</span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {substitutions.length === 0 ? (
                  <p className="px-5 py-5 text-xs text-slate-500">
                    Активных замен на текущую неделю нет.
                  </p>
                ) : (
                  substitutions.map((s) => (
                    <div key={s.id} className="px-5 py-3 text-xs space-y-0.5">
                      <p className="font-bold text-[#182840]">
                        {s.stream.group.name} · {pickLocalized(s.stream.subject, locale)} ({s.startTime})
                      </p>
                      <p className="text-slate-500">
                        {s.stream.teacher.fullName} →{' '}
                        <strong className="text-[#C25314]">{s.substituteTeacher?.fullName}</strong>
                      </p>
                    </div>
                  ))
                )}
              </CardContent>
            </ClickableCard>
          </div>

          <div className="lg:col-span-5">
            <EventCalendarWidget
              initialEvents={calendarEvents}
              currentUserId={user.id}
              canCreateGlobal
            />
          </div>
        </div>
      </div>
    );
  }

  // 5. REGISTRAR DASHBOARD
  if (user.role === 'REGISTRAR') {
    const [studentCount, groupCount, openServices, submittedStatements, debtorsCount] =
      await Promise.all([
        prisma.student.count({ where: { status: 'ACTIVE' } }),
        prisma.group.count(),
        prisma.serviceRequest.findMany({
          where: {
            status: { in: ['NEW', 'IN_PROGRESS'] },
            category: { not: 'SUMMARY_ACCESS' },
          },
          include: {
            student: {
              include: { user: { select: { fullName: true } }, group: true },
            },
          },
          orderBy: { createdAt: 'desc' },
          take: 6,
        }),
        prisma.gradeStatement.findMany({
          where: { status: 'SUBMITTED' },
          include: { stream: { include: { subject: true, group: true } } },
          take: 6,
        }),
        prisma.student.count({ where: { tuitionDebt: { gt: debtThreshold } } }),
      ]);

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.REGISTRAR} · Неделя: ${parityLower}`}
          fullName={user.fullName}
          actions={
            <Link
              href="/registrar"
              className="rounded-lg bg-[#182840] px-4 py-2 text-xs font-semibold text-white hover:bg-[#223552] transition"
            >
              Импорт контингента НОБД
            </Link>
          }
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={canUseStaffNotifApi}
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <ClickableCard href="/registrar">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">Студентов / Групп</p>
              <p className="text-2xl font-extrabold text-[#182840] mt-1">
                {studentCount} <span className="text-sm text-slate-400">/ {groupCount}</span>
              </p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/services">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">Заявок ЦОО в работе</p>
              <p className="text-2xl font-extrabold text-[#D95B16] mt-1">
                {openServices.length}
              </p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/statements">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">Ведомостей на утверждении</p>
              <p className="text-2xl font-extrabold text-[#182840] mt-1">
                {submittedStatements.length}
              </p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/finance">
            <CardContent className="p-4">
              <p className="text-xs font-medium text-slate-500">
                Должников &gt; {debtThreshold.toLocaleString('ru-RU')} ₸
              </p>
              <p className="text-2xl font-extrabold text-red-600 mt-1">{debtorsCount}</p>
            </CardContent>
          </ClickableCard>
        </div>

        <div className="grid gap-5 lg:grid-cols-12 items-start">
          <div className="lg:col-span-7 space-y-5">
            <ClickableCard href="/services">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5">
                <CardTitle>Очередь заявок ЦОО</CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Обработать</span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {openServices.length === 0 ? (
                  <p className="px-5 py-5 text-xs text-slate-500">Все заявки ЦОО обработаны.</p>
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

            <ClickableCard href="/statements">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5">
                <CardTitle>Ведомости, сданные преподавателями</CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Открыть</span>
              </CardHeader>
              <CardContent className="p-0 divide-y divide-slate-100">
                {submittedStatements.length === 0 ? (
                  <p className="px-5 py-5 text-xs text-slate-500">
                    Нет ведомостей, ожидающих утверждения.
                  </p>
                ) : (
                  submittedStatements.map((st) => (
                    <div
                      key={st.id}
                      className="flex items-center justify-between gap-2 px-5 py-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-[#182840] truncate">
                          {st.number} · {st.stream.group.name}
                        </p>
                        <p className="text-slate-500 truncate mt-0.5">
                          {pickLocalized(st.stream.subject, locale)}
                        </p>
                      </div>
                      <Badge className="whitespace-nowrap shrink-0">На утверждении</Badge>
                    </div>
                  ))
                )}
              </CardContent>
            </ClickableCard>
          </div>

          <div className="lg:col-span-5">
            <EventCalendarWidget
              initialEvents={calendarEvents}
              currentUserId={user.id}
              canCreateGlobal
            />
          </div>
        </div>
      </div>
    );
  }

  // 6. TEACHER / CURATOR DASHBOARD — Full Weekly Timed Schedule + Tarification & Curated Groups
  if (user.role === 'TEACHER') {
    const [weekClasses, pendingSubmissions, curatedGroups, teacherStreamsCount] =
      await Promise.all([
        prisma.schedule.findMany({
          where: {
            OR: [{ stream: { teacherId: user.id } }, { substituteTeacherId: user.id }],
          },
          include: {
            stream: { include: { subject: true, group: true } },
          },
          orderBy: [{ dayOfWeek: 'asc' }, { pairNumber: 'asc' }],
        }),
        prisma.submission.findMany({
          where: { assignment: { createdBy: user.id }, score: null },
          include: {
            assignment: { include: { stream: { include: { subject: true } } } },
            student: { include: { user: { select: { fullName: true } }, group: true } },
          },
          orderBy: { submittedAt: 'desc' },
          take: 6,
        }),
        prisma.group.findMany({
          where: { curatorId: user.id },
          include: { _count: { select: { students: true } } },
          orderBy: { name: 'asc' },
        }),
        prisma.stream.count({ where: { teacherId: user.id } }),
      ]);

    const tarification = extractTarificationMeta(user.widgetConfigJson);

    const CLASS_TYPE_SHORT: Record<string, string> = {
      LECTURE: 'Лекция',
      LAB: 'ЛПЗ',
      PRACTICE: 'Практика',
      SROP: 'СРОП',
    };

    const groupedByDay = [1, 2, 3, 4, 5, 6].map((day) => ({
      day,
      label: `${DAY_NAMES_UPPER[day]}, ${getDateForWeekday(day)}`,
      items: weekClasses.filter((c) => c.dayOfWeek === day),
    }));

    // Deduplicate subject names from tarification for quick summary
    const uniqueTarifSubjects = tarification
      ? Array.from(
          tarification.items.reduce((map, item) => {
            const cur = map.get(item.subjectName) ?? {
              name: item.subjectName,
              hours: 0,
              groups: new Set<string>(),
            };
            cur.hours += item.totalHours;
            if (item.groupName) cur.groups.add(item.groupName);
            map.set(item.subjectName, cur);
            return map;
          }, new Map<string, { name: string; hours: number; groups: Set<string> }>())
        ).map(([, v]) => ({
          name: v.name,
          hours: Math.round(v.hours),
          groupsCount: v.groups.size,
        }))
      : [];

    return (
      <div className="space-y-5">
        <WelcomeHeader
          metaLine={`${dict.roles.TEACHER} · Неделя: ${parityLower} · Занятий на неделе: ${weekClasses.length}${
            tarification ? ` · Нагрузка: ${tarification.totalHours} ч (${tarification.stavka} ст.)` : ''
          }`}
          fullName={user.fullName}
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={canUseStaffNotifApi}
        />

        <div className="grid gap-5 lg:grid-cols-12 items-start">
          {/* Left 7 cols: Моё расписание на всю неделю (Пн–Сб) с интервалами времени */}
          <ClickableCard href="/schedule" className="lg:col-span-7 overflow-hidden">
            <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
              <CardTitle className="text-[15px] font-bold text-[#182840]">
                Моё расписание на неделю (Пн–Сб)
              </CardTitle>
              <span className="text-xs font-semibold text-[#D95B16]">Полное расписание</span>
            </CardHeader>
            <CardContent className="p-0">
              <div>
                {groupedByDay.map((group) => (
                  <div key={group.day}>
                    <div className="flex items-center justify-between gap-2 bg-[#F7F9FC] border-y border-slate-100 first:border-t-0 px-5 py-2">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-[0.06em] text-slate-500">
                          {group.label}
                        </span>
                        {group.day === todayDow && (
                          <span className="rounded bg-[#182840] px-1.5 py-0.5 text-[10px] font-semibold text-white leading-none">
                            Сегодня
                          </span>
                        )}
                      </div>
                      <span className="text-[10px] font-medium text-slate-400">
                        {group.items.length > 0 ? `${group.items.length} зан.` : 'Нет занятий'}
                      </span>
                    </div>

                    {group.items.length === 0 ? (
                      <div className="px-5 py-2.5 text-[11px] text-slate-400">
                        Занятий по сетке нет
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {group.items.map((c) => (
                          <div
                            key={c.id}
                            className="flex items-center justify-between gap-4 px-5 py-3.5 hover:bg-slate-50/70 transition-colors"
                          >
                            <div className="flex items-start gap-4 min-w-0">
                              <div className="w-[90px] shrink-0 leading-tight">
                                <p className="text-xs font-extrabold text-[#182840] tabular-nums">
                                  {c.startTime}–{c.endTime}
                                </p>
                                <p className="text-[10px] font-medium text-slate-400 mt-0.5">
                                  {CLASS_TYPE_SHORT[c.classType] || c.classType}
                                </p>
                              </div>

                              <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <p className="text-[13px] font-bold text-[#182840] leading-snug">
                                    {pickLocalized(c.stream.subject, locale)}
                                  </p>
                                  {c.weekType !== 'ALL' && (
                                    <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500 leading-none">
                                      {c.weekType === 'NUMERATOR' ? 'числ.' : 'знам.'}
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-slate-500 mt-0.5">
                                  {c.stream.group.name} · {c.building}, ауд. {c.room}
                                </p>
                              </div>
                            </div>

                            <Link
                              href={`/journal?streamId=${c.streamId}`}
                              className="text-xs font-semibold text-[#D95B16] hover:underline shrink-0"
                            >
                              Журнал
                            </Link>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </CardContent>
          </ClickableCard>

          {/* Right 5 cols: Моя тарификация и нагрузка + Работы на проверке + Академ. календарь */}
          <div className="lg:col-span-5 space-y-5">
            <ClickableCard href="/rup" className="overflow-hidden">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
                <CardTitle className="text-[15px] font-bold text-[#182840]">
                  Моя тарификация и нагрузка
                </CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Подробнее</span>
              </CardHeader>
              <CardContent className="p-4 space-y-3.5">
                {tarification ? (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-lg border border-slate-100 bg-[#F7F9FC] p-2.5">
                        <p className="text-[10px] font-medium text-slate-500">Всего часов</p>
                        <p className="text-lg font-extrabold text-[#182840] tabular-nums leading-tight mt-0.5">
                          {tarification.totalHours.toLocaleString('ru-RU')}
                        </p>
                        <p className="text-[10px] text-slate-400">{tarification.academicYear}</p>
                      </div>
                      <div className="rounded-lg border border-slate-100 bg-[#F7F9FC] p-2.5">
                        <p className="text-[10px] font-medium text-slate-500">Ставка (720 ч)</p>
                        <p className="text-lg font-extrabold text-[#D95B16] tabular-nums leading-tight mt-0.5">
                          {tarification.stavka.toFixed(2)}
                        </p>
                        <p className="text-[10px] text-slate-400 truncate">
                          {tarification.employmentType}
                        </p>
                      </div>
                      <div className="rounded-lg border border-slate-100 bg-[#F7F9FC] p-2.5">
                        <p className="text-[10px] font-medium text-slate-500">1 / 2 сем.</p>
                        <p className="text-sm font-extrabold text-[#182840] tabular-nums leading-tight mt-1">
                          {tarification.sem1Hours} / {tarification.sem2Hours}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {tarification.items.length} поз.
                        </p>
                      </div>
                    </div>

                    <div className="text-[11px] text-slate-600 flex flex-wrap gap-x-3 gap-y-1 border-b border-slate-100 pb-2.5">
                      <span>
                        Теория: <strong className="text-[#182840]">{tarification.theoryHours} ч</strong>
                      </span>
                      <span>
                        Практика: <strong className="text-[#182840]">{tarification.practiceHours} ч</strong>
                      </span>
                      <span>
                        СРСП: <strong className="text-[#182840]">{tarification.srspHours} ч</strong>
                      </span>
                      {tarification.examHours > 0 && (
                        <span>
                          Экз.: <strong className="text-[#182840]">{tarification.examHours} ч</strong>
                        </span>
                      )}
                    </div>

                    <div className="text-[11px] text-slate-500 space-y-0.5">
                      <p className="truncate">
                        <span className="text-slate-400">Профиль:</span>{' '}
                        <strong className="text-slate-700">{tarification.subjectProfile || tarification.position}</strong>
                      </p>
                      <p>
                        <span className="text-slate-400">Категория:</span> {tarification.category} ·{' '}
                        <span className="text-slate-400">Пед. стаж:</span> {tarification.experiencePedYears} г.
                      </p>
                    </div>

                    {uniqueTarifSubjects.length > 0 && (
                      <div className="space-y-1 pt-1">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                          Закреплённые модули ({uniqueTarifSubjects.length})
                        </p>
                        <div className="space-y-1">
                          {uniqueTarifSubjects.slice(0, 4).map((sub) => (
                            <div
                              key={sub.name}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <span className="truncate text-[#182840] font-medium">
                                {sub.name}
                              </span>
                              <span className="shrink-0 text-[11px] font-semibold text-slate-500 tabular-nums">
                                {sub.hours} ч
                              </span>
                            </div>
                          ))}
                          {uniqueTarifSubjects.length > 4 && (
                            <p className="text-[11px] text-[#D95B16] font-medium">
                              + ещё {uniqueTarifSubjects.length - 4} дисциплин в тарификации →
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-xs text-slate-500">
                    Учебных потоков: <strong>{teacherStreamsCount}</strong>. Откройте раздел «РУП и тарификация» для просмотра распределения часов.
                  </p>
                )}

                {curatedGroups.length > 0 && (
                  <div className="border-t border-slate-100 pt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-slate-400 mr-1">Кураторство:</span>
                    {curatedGroups.map((g) => (
                      <Link
                        key={g.id}
                        href="/curator"
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-[#182840] hover:border-[#D95B16]/60 transition"
                      >
                        {g.name}
                        <span className="text-slate-400 font-normal">({g._count.students})</span>
                      </Link>
                    ))}
                  </div>
                )}
              </CardContent>
            </ClickableCard>

            <ClickableCard href="/assignments" className="overflow-hidden">
              <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
                <CardTitle className="text-[15px] font-bold text-[#182840]">
                  Работы на проверке
                </CardTitle>
                <span className="text-xs font-semibold text-[#D95B16]">Задания</span>
              </CardHeader>
              <CardContent className="p-0">
                {pendingSubmissions.length === 0 ? (
                  <div className="flex items-center gap-2 px-5 py-4 text-xs text-slate-500">
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                    <span>Все сданные работы проверены</span>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {pendingSubmissions.map((sub) => (
                      <div
                        key={sub.id}
                        className="flex items-center justify-between gap-2 px-5 py-3 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-[#182840] truncate">
                            {sub.assignment.title}
                          </p>
                          <p className="text-slate-500 mt-0.5">
                            {sub.student.user.fullName} ({sub.student.group.name})
                          </p>
                        </div>
                        <Link
                          href="/assignments"
                          className="text-xs font-semibold text-[#D95B16] hover:underline shrink-0"
                        >
                          Оценить
                        </Link>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </ClickableCard>

            <EventCalendarWidget
              initialEvents={calendarEvents}
              currentUserId={user.id}
              canCreateGlobal={false}
            />
          </div>
        </div>
      </div>
    );
  }

  // 7. DEPT_HEAD / ADMIN OPERATIONAL DASHBOARD
  const [debtorsCount, unlockList, announcements] = await Promise.all([
    prisma.student.count({ where: { tuitionDebt: { gt: debtThreshold } } }),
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
      take: 5,
    }),
    prisma.announcement.findMany({
      orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
      take: 4,
    }),
  ]);

  return (
    <div className="space-y-5">
      <WelcomeHeader
        metaLine={`${dict.roles[user.role]} · Неделя: ${parityLower}`}
        fullName={user.fullName}
      />

      <NotificationsBanner
        initialItems={bannerNotifications}
        canUseStaffApi={canUseStaffNotifApi}
      />

      <ClickableCard href="/finance">
        <CardContent className="p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-50 text-red-600 border border-red-100">
              <Wallet className="h-4.5 w-4.5" />
            </div>
            <div>
              <p className="text-xs text-slate-500">
                Должники по оплате &gt; {debtThreshold.toLocaleString('ru-RU')} ₸
              </p>
              <p className="text-xl font-extrabold text-red-600 leading-tight mt-0.5">
                {debtorsCount}{' '}
                <span className="text-xs font-medium text-slate-500">
                  {debtorsCount === 1 ? 'студент' : 'студентов'}
                </span>
              </p>
            </div>
          </div>
          <span className="text-xs font-semibold text-[#D95B16] shrink-0">
            Открыть финансы
          </span>
        </CardContent>
      </ClickableCard>

      <div className="grid gap-5 lg:grid-cols-12 items-start">
        <ClickableCard href="/unlock-requests" className="lg:col-span-7 overflow-hidden">
          <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
            <CardTitle className="flex items-center gap-2">
              <LockOpen className="h-4 w-4 text-[#D95B16]" />
              Заявки Grade-Lock на рассмотрении
            </CardTitle>
            {['DEPT_HEAD', 'ADMIN'].includes(user.role) && (
              <span className="text-xs font-semibold text-[#D95B16]">Рассмотреть</span>
            )}
          </CardHeader>
          <CardContent className="p-0 divide-y divide-slate-100">
            {unlockList.length === 0 ? (
              <p className="px-5 py-6 text-xs text-slate-500">Ожидающих заявок нет.</p>
            ) : (
              unlockList.map((req) => (
                <div key={req.id} className="px-5 py-3 text-xs space-y-0.5">
                  <p className="font-bold text-[#182840]">
                    {req.grade.student.user.fullName} ({req.grade.student.group.name}) ·{' '}
                    {req.oldScore ?? '—'} → {req.newScore ?? '—'}
                  </p>
                  <p className="text-slate-500">
                    {req.teacher.fullName} · Основание: {req.documentRef}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </ClickableCard>

        <div className="lg:col-span-5">
          <EventCalendarWidget
            initialEvents={calendarEvents}
            currentUserId={user.id}
            canCreateGlobal={canCreateGlobalEvents}
          />
        </div>
      </div>

      <ClickableCard href="/mail" className="overflow-hidden">
        <CardHeader className="flex flex-row items-center justify-between border-b border-slate-100 py-3.5 px-5">
          <CardTitle>Объявления колледжа</CardTitle>
          <span className="text-xs font-semibold text-[#D95B16]">Все объявления</span>
        </CardHeader>
        <CardContent className="pt-4 grid gap-3 md:grid-cols-2">
          {announcements.map((a) => (
            <div
              key={a.id}
              className="rounded-md border border-slate-100 bg-[#F7F9FC] p-3.5"
            >
              <p className="font-bold text-xs text-[#182840]">{a.title}</p>
              <p className="text-xs text-slate-500 mt-1">{a.body}</p>
            </div>
          ))}
        </CardContent>
      </ClickableCard>
    </div>
  );
}
