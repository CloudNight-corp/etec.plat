import { Award, Download } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentUser, getRequestLocale } from '@/lib/auth';
import { calculateCumulativeGpa, calculateStreamSummary } from '@/lib/grading';
import { getDictionary } from '@/lib/i18n';
import { prisma } from '@/lib/prisma';
import { pickLocalized, pickLocalizedQualification } from '@/lib/utils';

export default async function TranscriptPage({
  searchParams,
}: {
  searchParams: Promise<{ studentId?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) return null;

  const locale = await getRequestLocale(user.preferredLocale);
  const dict = getDictionary(locale);
  const sp = await searchParams;

  let targetStudentId = user.studentProfile?.id;
  if (user.role === 'PARENT') {
    targetStudentId = user.parentLinks[0]?.studentId;
  } else if (
    ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role) &&
    sp.studentId
  ) {
    targetStudentId = sp.studentId;
  }

  const allStudents = ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'].includes(user.role)
    ? await prisma.student.findMany({
        include: { user: { select: { fullName: true, iin: true } }, group: true },
        orderBy: { user: { fullName: 'asc' } },
      })
    : [];

  if (!targetStudentId && allStudents.length > 0) {
    targetStudentId = allStudents[0].id;
  }

  const student = targetStudentId
    ? await prisma.student.findUnique({
        where: { id: targetStudentId },
        include: {
          user: true,
          group: true,
          specialty: true,
        },
      })
    : null;

  const streams = student
    ? await prisma.stream.findMany({
        where: {
          groupId: student.groupId,
          OR: [{ subgroup: 0 }, { subgroup: student.subgroup }],
        },
        include: {
          subject: true,
          grades: { where: { studentId: student.id } },
        },
        orderBy: [{ academicYear: 'asc' }, { semester: 'asc' }],
      })
    : [];

  const rows = streams.map((s) => {
    const summary = calculateStreamSummary(s.grades, s.subject.controlForm);
    return {
      id: s.id,
      academicYear: s.academicYear,
      semester: s.semester,
      code: s.subject.code,
      name: pickLocalized(s.subject, locale),
      credits: s.subject.credits,
      summary,
    };
  });

  const cumulativeGpa = calculateCumulativeGpa(
    rows.map((r) => ({ gpa: r.summary.gpa, credits: r.credits }))
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-slate-900 flex items-center gap-2">
            <Award className="h-6 w-6 text-etec-600" />
            {dict.nav.transcript}
          </h1>
          <p className="text-sm text-slate-600">
            Официальная сводная ведомость успеваемости ТиПО РК с QR-верификацией подлинности
          </p>
        </div>

        {student && (
          <div className="flex flex-wrap gap-2">
            {(['ru', 'kk', 'en'] as const).map((lang) => (
              <Button key={lang} size="sm" variant="outline" asChild>
                <a
                  href={`/api/reports/transcript?studentId=${student.id}&locale=${lang}`}
                  target="_blank"
                >
                  <Download className="h-3.5 w-3.5 text-etec-600" />
                  PDF ({lang.toUpperCase()})
                </a>
              </Button>
            ))}
          </div>
        )}
      </div>

      {allStudents.length > 0 && (
        <form className="flex items-center gap-2">
          <select
            name="studentId"
            defaultValue={student?.id}
            className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold"
          >
            {allStudents.map((st) => (
              <option key={st.id} value={st.id}>
                {st.user.fullName} ({st.group.name} • {st.user.iin})
              </option>
            ))}
          </select>
          <Button type="submit" size="sm">
            Показать
          </Button>
        </form>
      )}

      {student ? (
        <>
          <Card className="border-etec-200 bg-gradient-to-r from-etec-50/70 to-white">
            <CardContent className="p-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs text-slate-500">Обучающийся</p>
                <p className="font-bold text-slate-900">{student.user.fullName}</p>
                <p className="text-xs text-slate-600">ИИН: {student.user.iin}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Специальность</p>
                <p className="font-bold text-slate-900">
                  {student.specialty.code} — {pickLocalized(student.specialty, locale)}
                </p>
                <p className="text-xs text-slate-600">
                  {pickLocalizedQualification(student.specialty, locale)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Группа / Курс</p>
                <p className="font-bold text-slate-900">
                  {student.group.name} ({student.course} курс)
                </p>
                <Badge variant="secondary" className="mt-1">
                  {student.fundingType === 'STATE_GRANT'
                    ? dict.student.stateGrant
                    : dict.student.paid}
                </Badge>
              </div>
              <div className="flex flex-col justify-center sm:items-end">
                <p className="text-xs text-slate-500">{dict.student.cumulativeGpa}</p>
                <p className="text-3xl font-extrabold text-etec-600">
                  {cumulativeGpa.toFixed(2)}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-etec-200">
            <CardHeader className="bg-slate-50 py-3 border-b">
              <CardTitle className="text-base">Изученные дисциплины</CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-etec-50/70 text-xs text-etec-900">
                    <th className="p-3 text-left">Учебный год</th>
                    <th className="p-3 text-center">Сем.</th>
                    <th className="p-3 text-left">Код</th>
                    <th className="p-3 text-left">Дисциплина</th>
                    <th className="p-3 text-center">Кредиты</th>
                    <th className="p-3 text-center">Итого балл</th>
                    <th className="p-3 text-center">Буква</th>
                    <th className="p-3 text-center">GPA</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="p-3 text-xs text-slate-600">{r.academicYear}</td>
                      <td className="p-3 text-center">{r.semester}</td>
                      <td className="p-3 font-semibold text-slate-700">{r.code}</td>
                      <td className="p-3 font-semibold text-slate-900">{r.name}</td>
                      <td className="p-3 text-center">{r.credits}</td>
                      <td className="p-3 text-center font-bold">
                        {r.summary.finalScore ?? '—'}
                      </td>
                      <td className="p-3 text-center font-bold text-etec-700">
                        {r.summary.letter ?? '—'}
                      </td>
                      <td className="p-3 text-center font-bold">
                        {r.summary.gpa !== null ? r.summary.gpa.toFixed(2) : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      ) : (
        <Card>
          <CardContent className="py-10 text-center text-slate-500">
            Профиль студента не найден
          </CardContent>
        </Card>
      )}
    </div>
  );
}
