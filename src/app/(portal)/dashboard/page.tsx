import {
  Award,
  BookOpen,
  CalendarDays,
  ClipboardCheck,
  FileSpreadsheet,
  LockOpen,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import {
  StudentDashboard,
  StudentDashboardData,
  WidgetConfigItem,
} from '@/components/student-dashboard';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentUser, getRequestLocale } from '@/lib/auth';
import { calculateCurrentAverage, calculateStreamSummary } from '@/lib/grading';
import { getDictionary } from '@/lib/i18n';
import { prisma } from '@/lib/prisma';
import {
  getCurrentWeekParity,
  pickLocalized,
  pickLocalizedQualification,
} from '@/lib/utils';

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) return null;

  const locale = await getRequestLocale(user.preferredLocale);
  const dict = getDictionary(locale);
  const parity = getCurrentWeekParity();
  const todayJs = new Date().getDay(); // 0=Sun, 1=Mon..6=Sat
  const todayDow = todayJs === 0 ? 1 : todayJs;

  // STUDENT DASHBOARD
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

    return <StudentDashboard data={dashData} dict={dict} />;
  }

  // PARENT DASHBOARD (Read-Only linked by student IIN)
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
              take: 15,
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
      <div className="space-y-6">
        <h1 className="text-2xl font-extrabold text-slate-900">
          Кабинет родителя / законного представителя
        </h1>

        {student ? (
          <div className="grid gap-6 md:grid-cols-2">
            <Card className="border-etec-200">
              <CardHeader>
                <CardTitle>Обучающийся</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-sm">
                <p className="text-lg font-bold text-slate-900">{student.user.fullName}</p>
                <p className="text-slate-600">ИИН: {student.user.iin}</p>
                <p className="text-slate-600">
                  Группа: <strong>{student.group.name}</strong> ({student.course} курс)
                </p>
                <p className="text-slate-600">
                  Специальность: {student.specialty.code} — {pickLocalized(student.specialty, locale)}
                </p>
                <Badge variant="default" className="text-sm mt-2">
                  Кумулятивный GPA: {student.gpa.toFixed(2)}
                </Badge>
              </CardContent>
            </Card>

            <Card className="border-etec-200">
              <CardHeader>
                <CardTitle>Объявления группы и колледжа</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {announcements.map((a) => (
                  <div key={a.id} className="rounded-xl bg-etec-50/50 border border-etec-100 p-3">
                    <p className="font-bold text-sm text-slate-900">{a.title}</p>
                    <p className="text-xs text-slate-600 mt-1">{a.body}</p>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card className="md:col-span-2 border-etec-200">
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Последние оценки и посещаемость</CardTitle>
                <Link href="/journal" className="text-xs font-bold text-etec-600 hover:underline">
                  Полный журнал →
                </Link>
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
            </Card>
          </div>
        ) : (
          <Card>
            <CardContent className="py-10 text-center text-slate-500">
              К вашему аккаунту родителя еще не привязан студент. Обратитесь в офис-регистратор.
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  // STAFF / ADMIN / TEACHER / REGISTRAR / DEPT_HEAD / CURATOR OVERVIEW
  const [studentCount, streamCount, pendingUnlocks, openAssignments, announcements] =
    await Promise.all([
      prisma.student.count({ where: { status: 'ACTIVE' } }),
      prisma.stream.count(
        user.role === 'TEACHER' ? { where: { teacherId: user.id } } : undefined
      ),
      prisma.gradeUnlockRequest.count({ where: { status: 'PENDING' } }),
      prisma.assignment.count(
        user.role === 'TEACHER' ? { where: { createdBy: user.id } } : undefined
      ),
      prisma.announcement.findMany({
        orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
        take: 4,
      }),
    ]);

  const quickActions = [
    { href: '/journal', title: dict.nav.journal, desc: '100-балльное оценивание и Grade-Lock', icon: ClipboardCheck },
    { href: '/schedule', title: dict.nav.schedule, desc: 'Конструктор, числитель/знаменатель и замены', icon: CalendarDays },
    { href: '/unlock-requests', title: dict.nav.unlockRequests, desc: `Ожидают решения: ${pendingUnlocks}`, icon: LockOpen },
    { href: '/classroom', title: dict.nav.classroom, desc: 'УМК, силлабусы и лекции потоков', icon: BookOpen },
    { href: '/registrar', title: dict.nav.registrar, desc: 'Контингент, группы и импорт Excel', icon: Users },
    { href: '/reports', title: dict.nav.reports, desc: 'Ведомости PDF/XLSX, транскрипты, справки', icon: FileSpreadsheet },
  ];

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-etec-200 bg-gradient-to-r from-etec-600 to-orange-500 p-6 text-white shadow-md">
        <Badge className="bg-white/20 text-white border-none mb-2">
          {dict.roles[user.role]}
        </Badge>
        <h1 className="text-2xl font-extrabold">Добро пожаловать, {user.fullName}!</h1>
        <p className="text-sm text-orange-100 mt-1">
          {dict.brand.collegeFull} • Текущая неделя:{' '}
          <strong>{parity === 'NUMERATOR' ? 'Числитель' : 'Знаменатель'}</strong>
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-etec-200">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500">Активный контингент</p>
            <p className="text-3xl font-extrabold text-slate-900 mt-1">{studentCount}</p>
          </CardContent>
        </Card>
        <Card className="border-etec-200">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500">Учебные потоки</p>
            <p className="text-3xl font-extrabold text-etec-600 mt-1">{streamCount}</p>
          </CardContent>
        </Card>
        <Card className="border-etec-200">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500">Заявки Grade-Lock</p>
            <p className="text-3xl font-extrabold text-amber-600 mt-1">{pendingUnlocks}</p>
          </CardContent>
        </Card>
        <Card className="border-etec-200">
          <CardContent className="p-4">
            <p className="text-xs font-semibold text-slate-500">Задания LMS</p>
            <p className="text-3xl font-extrabold text-emerald-600 mt-1">{openAssignments}</p>
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {quickActions.map((qa) => {
          const Icon = qa.icon;
          return (
            <Link key={qa.href} href={qa.href}>
              <Card className="h-full border-slate-200 transition hover:border-etec-400 hover:shadow-md">
                <CardContent className="p-5 flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-etec-100 text-etec-600">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="font-bold text-slate-900">{qa.title}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{qa.desc}</p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      <Card className="border-etec-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Award className="h-5 w-5 text-etec-600" />
            Объявления колледжа
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          {announcements.map((a) => (
            <div key={a.id} className="rounded-xl border border-etec-100 bg-etec-50/40 p-3.5">
              <p className="font-bold text-sm text-slate-900">{a.title}</p>
              <p className="text-xs text-slate-600 mt-1">{a.body}</p>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
