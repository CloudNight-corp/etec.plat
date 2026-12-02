import { Award, Download, FileCheck, FileSpreadsheet, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentUser, getRequestLocale } from '@/lib/auth';
import { getDictionary } from '@/lib/i18n';
import { prisma } from '@/lib/prisma';

export default async function ReportsPage() {
  const user = await getCurrentUser();
  if (!user) return null;

  const locale = await getRequestLocale(user.preferredLocale);
  const dict = getDictionary(locale);

  const isStaff = ['REGISTRAR', 'DEPT_HEAD', 'TEACHER', 'ADMIN'].includes(user.role);

  const [streams, students] = await Promise.all([
    isStaff
      ? prisma.stream.findMany({
          where: user.role === 'TEACHER' ? { teacherId: user.id } : undefined,
          include: { subject: true, group: true },
          orderBy: { code: 'asc' },
        })
      : Promise.resolve([]),
    isStaff
      ? prisma.student.findMany({
          include: { user: { select: { fullName: true, iin: true } }, group: true },
          orderBy: { user: { fullName: 'asc' } },
        })
      : user.studentProfile
      ? prisma.student.findMany({
          where: { id: user.studentProfile.id },
          include: { user: { select: { fullName: true, iin: true } }, group: true },
        })
      : Promise.resolve([]),
  ]);

  const defaultStudentId = students[0]?.id;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
          <FileText className="h-6 w-6 text-etec-600" />
          {dict.reports.title}
        </h1>
        <p className="text-sm text-slate-600">
          Генерация регламентированных печатных форм PDF и XLSX с верификацией по QR-коду
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {isStaff && (
          <Card className="border-etec-200 lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <FileSpreadsheet className="h-5 w-5 text-etec-600" />
                {dict.reports.statementTitle}
              </CardTitle>
              <CardDescription>
                №, ФИО, РК1, РК2, РД, Экзамен, Итоговый балл, Буквенный эквивалент, GPA, графа подписи
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {streams.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-slate-200 p-3"
                >
                  <div>
                    <p className="font-bold text-sm text-slate-900">
                      {s.group.name} • [{s.subject.code}] {s.subject.nameRu}
                    </p>
                    <p className="text-xs text-slate-500">
                      Поток {s.code} • {s.academicYear} ({s.semester} сем.)
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" asChild>
                      <a href={`/api/reports/statement?streamId=${s.id}&format=pdf`} target="_blank">
                        <Download className="h-3.5 w-3.5 text-etec-600" />
                        PDF
                      </a>
                    </Button>
                    <Button size="sm" variant="outline" asChild>
                      <a href={`/api/reports/statement?streamId=${s.id}&format=xlsx`} target="_blank">
                        <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                        XLSX
                      </a>
                    </Button>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        )}

        <Card className="border-etec-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Award className="h-5 w-5 text-etec-600" />
              {dict.reports.transcriptTitle}
            </CardTitle>
            <CardDescription>
              На русском, казахском и английском языках с уникальным QR-кодом подлинности
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <form action="/api/reports/transcript" method="GET" target="_blank" className="space-y-3">
              {students.length > 0 && (
                <select
                  name="studentId"
                  defaultValue={defaultStudentId}
                  className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
                >
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.user.fullName} ({st.group.name} • {st.user.iin})
                    </option>
                  ))}
                </select>
              )}
              <select
                name="locale"
                defaultValue={locale}
                className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="ru">Русский (RU)</option>
                <option value="kk">Қазақша (KK)</option>
                <option value="en">English (EN)</option>
              </select>
              <Button type="submit" className="w-full">
                <Download className="h-4 w-4" />
                Сформировать транскрипт (PDF + QR)
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="border-etec-200">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <FileCheck className="h-5 w-5 text-etec-600" />
              {dict.reports.certTitle}
            </CardTitle>
            <CardDescription>
              Официальная справка с уникальным QR-кодом верификации ЕТЭК
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action="/api/reports/certificate" method="GET" target="_blank" className="space-y-3">
              {students.length > 0 && (
                <select
                  name="studentId"
                  defaultValue={defaultStudentId}
                  className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
                >
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.user.fullName} ({st.group.name} • {st.user.iin})
                    </option>
                  ))}
                </select>
              )}
              <select
                name="purpose"
                defaultValue="PSC"
                className="h-10 w-full rounded-lg border border-input bg-white px-3 text-sm"
              >
                <option value="PSC">В ЦОН (Правительство для граждан)</option>
                <option value="MILITARY">В военкомат (органы военного управления)</option>
                <option value="SOCIAL">В органы социальной защиты</option>
                <option value="GENERAL">По месту требования</option>
              </select>
              <Button type="submit" variant="outline" className="w-full">
                <Download className="h-4 w-4 text-etec-600" />
                Сформировать справку (PDF + QR)
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
