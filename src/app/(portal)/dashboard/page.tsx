import {
  AlertTriangle,
  Award,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  FileSpreadsheet,
  Inbox,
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
import {
  getCurrentWeekParity,
  pickLocalized,
  pickLocalizedQualification,
} from '@/lib/utils';

const DAY_NAMES: Record<number, string> = {
  1: 'Понедельник',
  2: 'Вторник',
  3: 'Среда',
  4: 'Четверг',
  5: 'Пятница',
  6: 'Суббота',
};

function WelcomeHeader({
  roleLabel,
  fullName,
  subtitle,
  actions,
}: {
  roleLabel: string;
  fullName: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-3 px-0.5">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-slate-400">
          {roleLabel}
        </p>
        <h1 className="font-display text-2xl font-extrabold tracking-tight text-slate-900 mt-0.5">
          Добро пожаловать, {fullName}
        </h1>
        {subtitle && <p className="text-sm text-slate-500 mt-0.5">{subtitle}</p>}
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
  const parityLabel = parity === 'NUMERATOR' ? 'Числитель' : 'Знаменатель';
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
          roleLabel={`${dict.roles.STUDENT} • Неделя: ${parityLabel}`}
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
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 flex items-center justify-between gap-3 hover:bg-red-100/70 transition"
          >
            <div className="flex items-center gap-2.5 text-sm text-red-800">
              <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
              <span>
                Обнаружена задолженность по оплате обучения:{' '}
                <strong>{st.tuitionDebt.toLocaleString('ru-RU')} ₸</strong> (порог{' '}
                {debtThreshold.toLocaleString('ru-RU')} ₸).
              </span>
            </div>
            <span className="text-xs font-bold text-red-700 shrink-0">Подробнее →</span>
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
          roleLabel={dict.roles.PARENT}
          fullName={user.fullName}
          subtitle="Контроль успеваемости, посещаемости и оплаты обучающегося"
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={false}
        />

        {student ? (
          <div className="grid gap-6 md:grid-cols-2">
            <ClickableCard href="/transcript" className="border-slate-200">
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <CardTitle className="text-base">Обучающийся</CardTitle>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-lg font-bold text-slate-900">{student.user.fullName}</p>
                <p className="text-slate-600">ИИН: {student.user.iin}</p>
                <p className="text-slate-600">
                  Группа: <strong>{student.group.name}</strong> ({student.course} курс)
                </p>
                <p className="text-slate-600">
                  Специальность: {student.specialty.code} —{' '}
                  {pickLocalized(student.specialty, locale)}
                </p>
                <div className="flex flex-wrap gap-2 pt-2">
                  <Badge variant="default">GPA: {student.gpa.toFixed(2)}</Badge>
                  <Badge variant={student.tuitionDebt > debtThreshold ? 'destructive' : 'secondary'}>
                    {student.fundingType === 'STATE_GRANT'
                      ? 'Государственный грант'
                      : student.tuitionDebt > 0
                      ? `Долг: ${student.tuitionDebt.toLocaleString('ru-RU')} ₸`
                      : 'Оплата без долгов'}
                  </Badge>
                </div>
              </CardContent>
            </ClickableCard>

            <EventCalendarWidget
              initialEvents={calendarEvents}
              currentUserId={user.id}
              canCreateGlobal={false}
            />

            <ClickableCard href="/journal" className="md:col-span-2 border-slate-200">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Последние оценки и посещаемость</CardTitle>
                <span className="text-xs font-bold text-etec-600">Полный журнал →</span>
              </CardHeader>
              <CardContent className="space-y-2">
                {student.grades.map((g) => (
                  <div
                    key={g.id}
                    className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2 text-sm"
                  >
                    <div>
                      <span className="font-semibold text-slate-900">
                        {pickLocalized(g.stream.subject, locale)}
                      </span>
                      <span className="ml-2 text-xs text-slate-500">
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
                        ? 'н.у.'
                        : g.attendance === 'NP'
                        ? 'н.п.'
                        : g.score}
                    </Badge>
                  </div>
                ))}
              </CardContent>
            </ClickableCard>

            <ClickableCard href="/mail" className="md:col-span-2 border-slate-200">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Объявления группы и колледжа</CardTitle>
                <ChevronRight className="h-4 w-4 text-slate-400" />
              </CardHeader>
              <CardContent className="grid gap-3 md:grid-cols-2">
                {announcements.map((a) => (
                  <div
                    key={a.id}
                    className="rounded-xl bg-etec-50/50 border border-etec-100 p-3"
                  >
                    <p className="font-bold text-sm text-slate-900">{a.title}</p>
                    <p className="text-xs text-slate-600 mt-1">{a.body}</p>
                  </div>
                ))}
              </CardContent>
            </ClickableCard>
          </div>
        ) : (
          <Card>
            <CardContent className="py-10 text-center text-slate-500">
              К вашему аккаунту родителя ещё не привязан студент. Обратитесь в офис-регистратор.
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  // 3. DIRECTOR DASHBOARD (Executive College Overview + Academic Debts)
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
          roleLabel={`${dict.roles.DIRECTOR} • Учебный год 2026–2027 • Неделя: ${parityLabel}`}
          fullName={user.fullName}
          actions={
            <>
              <Link
                href="/academic-debts"
                className="rounded-xl bg-etec-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-etec-700 transition"
              >
                Академ. задолженности ({academicDebts.stats.totalDebtItems})
              </Link>
              <Link
                href="/statements"
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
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
          <ClickableCard href="/registrar" className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">Активный контингент</p>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </div>
              <p className="text-3xl font-extrabold text-slate-900 mt-1">{active.length}</p>
              <p className="text-xs text-slate-500 mt-1">
                Грант: <strong>{grantCount}</strong> • Платно: <strong>{paidCount}</strong>
              </p>
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/academic-debts" className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">Академ. задолженности</p>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </div>
              <p className="text-3xl font-extrabold text-red-600 mt-1">
                {academicDebts.stats.totalDebtItems}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Студентов: <strong>{academicDebts.stats.uniqueStudentsCount}</strong> • Экз:{' '}
                <strong>{academicDebts.stats.failedExamsCount}</strong> • РК:{' '}
                <strong>{academicDebts.stats.failedMidtermsCount}</strong>
              </p>
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/finance" className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">
                  Должники &gt; {debtThreshold.toLocaleString('ru-RU')} ₸
                </p>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </div>
              <p className="text-3xl font-extrabold text-amber-600 mt-1">{debtors.length}</p>
              <p className="text-xs text-slate-500 mt-1">
                Общий долг: {totalDebt.toLocaleString('ru-RU')} ₸
              </p>
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/statements" className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">Средний GPA колледжа</p>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </div>
              <p className="text-3xl font-extrabold text-etec-600 mt-1">
                {avgGpa.toFixed(2)}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Ведомостей утв.: {approvedStatements} / {statements.length}
              </p>
            </CardContent>
          </ClickableCard>
        </div>

        {/* Academic Debts + Financial Debtors */}
        <div className="grid gap-6 lg:grid-cols-2">
          <ClickableCard href="/academic-debts" className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-red-600" />
                Академические задолженности (экзамены, РК1/РК2)
              </CardTitle>
              <span className="text-xs font-bold text-etec-600 shrink-0">Реестр →</span>
            </CardHeader>
            <CardContent className="space-y-2">
              {academicDebts.items.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Академических задолженностей не обнаружено.
                </p>
              ) : (
                academicDebts.items.slice(0, 6).map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-red-100 bg-red-50/35 px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">
                        {item.studentName}{' '}
                        <span className="text-xs font-semibold text-slate-500">
                          ({item.groupName})
                        </span>
                      </p>
                      <p className="text-xs text-slate-600 truncate">
                        {item.subjectName} • {item.details}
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

          <ClickableCard href="/finance" className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Wallet className="h-5 w-5 text-amber-600" />
                Финансовая задолженность по оплате
              </CardTitle>
              <span className="text-xs font-bold text-etec-600 shrink-0">Все →</span>
            </CardHeader>
            <CardContent className="space-y-2">
              {debtors.length === 0 ? (
                <p className="text-sm text-slate-500">Должников свыше порога нет.</p>
              ) : (
                debtors.slice(0, 6).map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-xl border border-amber-100 bg-amber-50/40 px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-bold text-slate-900">{s.user.fullName}</p>
                      <p className="text-xs text-slate-500">Группа {s.group.name}</p>
                    </div>
                    <Badge variant="destructive" className="whitespace-nowrap shrink-0">
                      {s.tuitionDebt.toLocaleString('ru-RU')} ₸
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </ClickableCard>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <ClickableCard href="/statements" className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-etec-600" />
                Статус сдачи ведомостей
              </CardTitle>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </CardHeader>
            <CardContent className="space-y-2">
              {statements.map((st) => (
                <div
                  key={st.id}
                  className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 text-sm"
                >
                  <div>
                    <p className="font-bold text-slate-900">
                      {st.number} • {st.stream.group.name}
                    </p>
                    <p className="text-xs text-slate-500">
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

          <EventCalendarWidget
            initialEvents={calendarEvents}
            currentUserId={user.id}
            canCreateGlobal
          />
        </div>

        <ClickableCard href="/orders" className="border-slate-200">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-base">Последние приказы по контингенту</CardTitle>
            <span className="text-xs font-bold text-etec-600">Все приказы →</span>
          </CardHeader>
          <CardContent className="grid gap-2 md:grid-cols-2">
            {recentOrders.map((o) => (
              <div
                key={o.id}
                className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 text-sm"
              >
                <div className="min-w-0 pr-2">
                  <p className="font-bold text-slate-900">
                    Приказ №{o.number} ({o.type})
                  </p>
                  <p className="text-xs text-slate-500 line-clamp-1">{o.reason}</p>
                </div>
                <span className="text-xs text-slate-500 shrink-0">
                  {new Date(o.date).toLocaleDateString('ru-RU')}
                </span>
              </div>
            ))}
          </CardContent>
        </ClickableCard>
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
          roleLabel={`${dict.roles.DISPATCHER} • Неделя: ${parityLabel}`}
          fullName={user.fullName}
          actions={
            <Link
              href="/schedule"
              className="rounded-xl bg-etec-600 px-4 py-2 text-xs font-bold text-white hover:bg-etec-700 transition"
            >
              Открыть конструктор расписания →
            </Link>
          }
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={canUseStaffNotifApi}
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <ClickableCard href="/schedule" className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">Занятий в сетке недели</p>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </div>
              <p className="text-3xl font-extrabold text-slate-900 mt-1">{weekSlots}</p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/schedule" className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">Активных замен</p>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </div>
              <p className="text-3xl font-extrabold text-etec-600 mt-1">
                {substitutions.length}
              </p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/schedule" className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">Черновиков на утверждении</p>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </div>
              <p className="text-3xl font-extrabold text-amber-600 mt-1">{draftSlots}</p>
            </CardContent>
          </ClickableCard>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <ClickableCard href="/schedule" className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <CalendarClock className="h-5 w-5 text-etec-600" />
                Оформленные замены преподавателей
              </CardTitle>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </CardHeader>
            <CardContent className="space-y-2">
              {substitutions.length === 0 ? (
                <p className="text-sm text-slate-500">Активных замен на текущую неделю нет.</p>
              ) : (
                substitutions.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 text-xs space-y-1"
                  >
                    <p className="font-bold text-slate-900">
                      {s.stream.group.name} • {pickLocalized(s.stream.subject, locale)} ({s.startTime})
                    </p>
                    <p className="text-slate-600">
                      {s.stream.teacher.fullName} →{' '}
                      <strong className="text-amber-800">{s.substituteTeacher?.fullName}</strong>
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </ClickableCard>

          <ClickableCard href="/schedule" className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base">Ближайшие экзамены сессии</CardTitle>
              <ChevronRight className="h-4 w-4 text-slate-400" />
            </CardHeader>
            <CardContent className="space-y-2">
              {upcomingExams.length === 0 ? (
                <p className="text-sm text-slate-500">Экзамены пока не назначены.</p>
              ) : (
                upcomingExams.map((ex) => (
                  <div
                    key={ex.id}
                    className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-bold text-slate-900">
                        {ex.stream.group.name} • {pickLocalized(ex.stream.subject, locale)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {ex.examiner.fullName} • {ex.building}, ауд. {ex.room}
                      </p>
                    </div>
                    <Badge variant="outline" className="whitespace-nowrap shrink-0">
                      {new Date(ex.examDate).toLocaleDateString('ru-RU')} {ex.startTime}
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </ClickableCard>
        </div>

        <EventCalendarWidget
          initialEvents={calendarEvents}
          currentUserId={user.id}
          canCreateGlobal
        />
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
          where: { status: { in: ['NEW', 'IN_PROGRESS'] } },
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
          roleLabel={`${dict.roles.REGISTRAR} • Неделя: ${parityLabel}`}
          fullName={user.fullName}
          actions={
            <Link
              href="/registrar"
              className="rounded-xl bg-etec-600 px-4 py-2 text-xs font-bold text-white hover:bg-etec-700 transition"
            >
              Импорт контингента НОБД →
            </Link>
          }
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={canUseStaffNotifApi}
        />

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <ClickableCard href="/registrar" className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">Студентов / Групп</p>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </div>
              <p className="text-3xl font-extrabold text-slate-900 mt-1">
                {studentCount} <span className="text-base text-slate-400">/ {groupCount}</span>
              </p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/services" className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">Заявок ЦОО в работе</p>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </div>
              <p className="text-3xl font-extrabold text-etec-600 mt-1">
                {openServices.length}
              </p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/statements" className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">Ведомостей на утверждение</p>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </div>
              <p className="text-3xl font-extrabold text-amber-600 mt-1">
                {submittedStatements.length}
              </p>
            </CardContent>
          </ClickableCard>
          <ClickableCard href="/finance" className="border-slate-200">
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500">
                  Должников &gt; {debtThreshold.toLocaleString('ru-RU')} ₸
                </p>
                <ChevronRight className="h-4 w-4 text-slate-300" />
              </div>
              <p className="text-3xl font-extrabold text-red-600 mt-1">{debtorsCount}</p>
            </CardContent>
          </ClickableCard>
        </div>

        <div className="grid gap-6 lg:grid-cols-2">
          <ClickableCard href="/services" className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Inbox className="h-5 w-5 text-etec-600" />
                Очередь заявок ЦОО
              </CardTitle>
              <span className="text-xs font-bold text-etec-600 shrink-0">Обработать →</span>
            </CardHeader>
            <CardContent className="space-y-2">
              {openServices.length === 0 ? (
                <p className="text-sm text-slate-500">Все заявки ЦОО обработаны.</p>
              ) : (
                openServices.map((sr) => (
                  <div
                    key={sr.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">
                        {sr.requestNumber} • {sr.serviceName}
                      </p>
                      <p className="text-xs text-slate-500">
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

          <ClickableCard href="/statements" className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <FileSpreadsheet className="h-5 w-5 text-amber-600" />
                Ведомости, сданные преподавателями
              </CardTitle>
              <span className="text-xs font-bold text-etec-600 shrink-0">Открыть →</span>
            </CardHeader>
            <CardContent className="space-y-2">
              {submittedStatements.length === 0 ? (
                <p className="text-sm text-slate-500">Нет ведомостей, ожидающих утверждения.</p>
              ) : (
                submittedStatements.map((st) => (
                  <div
                    key={st.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-amber-100 bg-amber-50/40 px-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 truncate">
                        {st.number} • {st.stream.group.name}
                      </p>
                      <p className="text-xs text-slate-500 truncate">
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

        <EventCalendarWidget
          initialEvents={calendarEvents}
          currentUserId={user.id}
          canCreateGlobal
        />
      </div>
    );
  }

  // 6. TEACHER DASHBOARD (Full Weekly Classes, Pending Submissions, Calendar — Statements card removed!)
  if (user.role === 'TEACHER') {
    const [weekClasses, pendingSubmissions] = await Promise.all([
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
    ]);

    const groupedByDay = [1, 2, 3, 4, 5, 6]
      .map((day) => ({
        day,
        label: DAY_NAMES[day],
        items: weekClasses.filter((c) => c.dayOfWeek === day),
      }))
      .filter((d) => d.items.length > 0);

    return (
      <div className="space-y-5">
        <WelcomeHeader
          roleLabel={`${dict.roles.TEACHER} • Неделя: ${parityLabel} • Пар на неделе: ${weekClasses.length}`}
          fullName={user.fullName}
        />

        <NotificationsBanner
          initialItems={bannerNotifications}
          canUseStaffApi={canUseStaffNotifApi}
        />

        <div className="grid gap-6 lg:grid-cols-2 items-start">
          {/* Weekly Schedule Card — clickable to /schedule */}
          <ClickableCard href="/schedule" className="border-slate-200">
            <CardHeader className="flex flex-row items-center justify-between pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <CalendarDays className="h-5 w-5 text-etec-600" />
                Мои пары на неделю
              </CardTitle>
              <span className="inline-flex items-center gap-1 text-xs font-bold text-etec-600">
                Расписание
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </CardHeader>
            <CardContent className="space-y-4">
              {groupedByDay.length === 0 ? (
                <p className="text-sm text-slate-500">Занятий на эту неделю не назначено.</p>
              ) : (
                groupedByDay.map((group) => (
                  <div key={group.day} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        {group.label}
                        {group.day === todayDow && (
                          <span className="ml-2 rounded-full bg-etec-50 px-2 py-0.5 text-[10px] font-bold text-etec-700 normal-case tracking-normal">
                            Сегодня
                          </span>
                        )}
                      </p>
                      <span className="text-[11px] font-semibold text-slate-400">
                        {group.items.length}{' '}
                        {group.items.length === 1 ? 'пара' : group.items.length < 5 ? 'пары' : 'пар'}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {group.items.map((c) => (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/50 px-3 py-2.5 text-sm"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-900">
                                {c.pairNumber} пара ({c.startTime}–{c.endTime})
                              </span>
                              {c.weekType !== 'ALL' && (
                                <Badge variant="outline" className="text-[10px] py-0">
                                  {c.weekType === 'NUMERATOR' ? 'Числ.' : 'Знам.'}
                                </Badge>
                              )}
                            </div>
                            <p className="font-semibold text-slate-800 truncate mt-0.5">
                              {pickLocalized(c.stream.subject, locale)}
                            </p>
                            <p className="text-xs text-slate-500">
                              Группа {c.stream.group.name} • {c.building}, ауд. {c.room}
                            </p>
                          </div>
                          <Link
                            href={`/journal?streamId=${c.streamId}`}
                            className="text-xs font-bold text-etec-600 hover:underline shrink-0 whitespace-nowrap"
                          >
                            Журнал →
                          </Link>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </ClickableCard>

          <div className="space-y-6">
            {/* Pending Submissions — clickable to /assignments */}
            <ClickableCard href="/assignments" className="border-slate-200">
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <CardTitle className="text-base flex items-center gap-2">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  Сданные работы на проверке
                </CardTitle>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-etec-600">
                  Задания
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </CardHeader>
              <CardContent className="space-y-2">
                {pendingSubmissions.length === 0 ? (
                  <p className="text-sm text-slate-500">Все сданные работы проверены.</p>
                ) : (
                  pendingSubmissions.map((sub) => (
                    <div
                      key={sub.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 px-3 py-2 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 truncate">
                          {sub.assignment.title}
                        </p>
                        <p className="text-xs text-slate-500">
                          {sub.student.user.fullName} ({sub.student.group.name})
                        </p>
                      </div>
                      <Link
                        href="/assignments"
                        className="text-xs font-bold text-etec-600 hover:underline shrink-0"
                      >
                        Оценить →
                      </Link>
                    </div>
                  ))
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

  // 7. DEPT_HEAD / CURATOR / ADMIN OPERATIONAL DASHBOARD
  // (3 crossed-out redundant KPI cards removed; only Debtors > 100k kept + clickable cards)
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
        roleLabel={`${dict.roles[user.role]} • Неделя: ${parityLabel}`}
        fullName={user.fullName}
      />

      <NotificationsBanner
        initialItems={bannerNotifications}
        canUseStaffApi={canUseStaffNotifApi}
      />

      {/* Single clean clickable Debtors alert card (removed the 3 crossed-out KPI tiles) */}
      <ClickableCard href="/finance" className="border-slate-200">
        <CardContent className="p-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-50 text-red-600 ring-1 ring-red-100">
              <Wallet className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-500">
                Должники по оплате &gt; {debtThreshold.toLocaleString('ru-RU')} ₸
              </p>
              <p className="text-2xl font-extrabold text-red-600 leading-tight mt-0.5">
                {debtorsCount}{' '}
                <span className="text-xs font-semibold text-slate-500">
                  {debtorsCount === 1 ? 'студент' : 'студентов'}
                </span>
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-etec-600 shrink-0">
            Открыть финансы
            <ChevronRight className="h-4 w-4" />
          </span>
        </CardContent>
      </ClickableCard>

      <div className="grid gap-6 lg:grid-cols-2">
        <ClickableCard href="/unlock-requests" className="border-slate-200">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <LockOpen className="h-5 w-5 text-amber-600" />
              Заявки Grade-Lock на рассмотрении
            </CardTitle>
            {['DEPT_HEAD', 'ADMIN'].includes(user.role) && (
              <span className="text-xs font-bold text-etec-600 shrink-0">
                Рассмотреть →
              </span>
            )}
          </CardHeader>
          <CardContent className="space-y-2">
            {unlockList.length === 0 ? (
              <p className="text-sm text-slate-500">Ожидающих заявок нет.</p>
            ) : (
              unlockList.map((req) => (
                <div
                  key={req.id}
                  className="rounded-xl border border-amber-100 bg-amber-50/40 px-3 py-2 text-xs space-y-0.5"
                >
                  <p className="font-bold text-slate-900">
                    {req.grade.student.user.fullName} ({req.grade.student.group.name}) •{' '}
                    {req.oldScore ?? '—'} → {req.newScore ?? '—'}
                  </p>
                  <p className="text-slate-600">
                    {req.teacher.fullName} • Основание: {req.documentRef}
                  </p>
                </div>
              ))
            )}
          </CardContent>
        </ClickableCard>

        <EventCalendarWidget
          initialEvents={calendarEvents}
          currentUserId={user.id}
          canCreateGlobal={canCreateGlobalEvents}
        />
      </div>

      <ClickableCard href="/mail" className="border-slate-200">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Award className="h-5 w-5 text-etec-600" />
            Объявления колледжа
          </CardTitle>
          <span className="inline-flex items-center gap-1 text-xs font-bold text-etec-600">
            Все объявления
            <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {announcements.map((a) => (
            <div
              key={a.id}
              className="rounded-xl border border-slate-100 bg-slate-50/60 p-3.5"
            >
              <p className="font-bold text-sm text-slate-900">{a.title}</p>
              <p className="text-xs text-slate-600 mt-1">{a.body}</p>
            </div>
          ))}
        </CardContent>
      </ClickableCard>
    </div>
  );
}
