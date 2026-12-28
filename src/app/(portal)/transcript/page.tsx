import { Award, Download } from 'lucide-react';
import { cookies } from 'next/headers';
import { StudentTranscriptMobile } from '@/components/student-transcript-mobile';
import {
  RegistrarTranscriptPicker,
  StudentTranscriptPdfRequest,
} from '@/components/transcript-controls';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { getCurrentUser, getRequestLocale } from '@/lib/auth';
import { calculateCumulativeGpa, calculateStreamSummary, scoreToGradeMeta } from '@/lib/grading';
import { getDictionary } from '@/lib/i18n';
import {
  cleanSubjectDisplayName,
  computeCourseFromGroupCode,
  labelFundingType,
} from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import { isStatusPublished } from '@/lib/statement-visibility';
import { isPeSubjectName } from '@/lib/subgroups';
import { pickLocalized, pickLocalizedQualification } from '@/lib/utils';

const ACTIVE_CHILD_COOKIE = 'etec_active_child';

export default async function TranscriptPage({
  searchParams,
}: {
  searchParams: Promise<{ studentId?: string }>;
}) {
  const user = await getCurrentUser();
  if (!user) return null;

  const [locale, sp, cookieStore] = await Promise.all([
    getRequestLocale(user.preferredLocale),
    searchParams,
    cookies(),
  ]);
  const dict = getDictionary(locale);

  let targetStudentId = user.studentProfile?.id;
  if (user.role === 'PARENT') {
    const cookieChild = cookieStore.get(ACTIVE_CHILD_COOKIE)?.value || '';
    targetStudentId =
      user.parentLinks.find((l) => l.studentId === cookieChild)?.studentId ??
      user.parentLinks[0]?.studentId;
  } else if (['REGISTRAR', 'ADMIN'].includes(user.role) && sp.studentId) {
    targetStudentId = sp.studentId;
  }

  const allStudents = ['REGISTRAR', 'ADMIN'].includes(user.role)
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
          isArchived: false,
          OR: [{ subgroup: 0 }, { subgroup: student.subgroup }],
        },
        include: {
          subject: true,
          teacher: { select: { fullName: true } },
          grades: { where: { studentId: student.id } },
          statements: {
            where: { status: { in: ['SUBMITTED', 'APPROVED'] } },
            include: { rows: { where: { studentId: student.id } } },
          },
        },
        orderBy: [{ academicYear: 'asc' }, { semester: 'asc' }],
      })
    : [];

  const rowByKey = new Map<
    string,
    {
      id: string;
      academicYear: string;
      semester: number;
      name: string;
      credits: number;
      isPractice: boolean;
      isElective: boolean;
      teacherName: string;
      courseworkScore: number | null;
      courseworkEnabled: boolean;
      summary: ReturnType<typeof calculateStreamSummary>;
    }
  >();

  for (const s of streams) {
    const rawDisplay =
      student?.group.language === 'kk'
        ? s.customTitleKk || s.subject.nameKk || s.subject.nameRu
        : s.customTitleRu || pickLocalized(s.subject, locale);
    const cleanName = cleanSubjectDisplayName(rawDisplay);
    const isPe = isPeSubjectName(s.subject.nameRu, s.subject.nameKk);
    const dedupKey = isPe
      ? `PE:${s.academicYear}:${s.semester}`
      : `${s.academicYear}:${s.semester}:${cleanName.toLowerCase().replace(/[^a-zа-яәіңғүұқөһ0-9]+/gi, ' ').trim()}`;

    const publishedStmts = s.statements.filter((sm) => isStatusPublished(sm.status));
    const examRow = publishedStmts.find((sm) => sm.type === 'EXAM')?.rows[0] ?? null;
    const creditRow = publishedStmts.find((sm) => sm.type === 'CREDIT')?.rows[0] ?? null;
    const bestStmtRow =
      examRow && examRow.finalScore !== null
        ? examRow
        : creditRow && creditRow.finalScore !== null
        ? creditRow
        : null;

    let summary = calculateStreamSummary(s.grades, s.subject.controlForm);
    if (bestStmtRow && bestStmtRow.finalScore !== null) {
      const meta = scoreToGradeMeta(bestStmtRow.finalScore);
      summary = {
        ...summary,
        rd: bestStmtRow.roAvg ?? bestStmtRow.admissionRating ?? summary.rd,
        exam: bestStmtRow.examTotalScore ?? bestStmtRow.creditScore ?? summary.exam,
        finalScore: bestStmtRow.finalScore,
        letter: bestStmtRow.letter ?? meta.letter,
        gpa: bestStmtRow.gpa ?? meta.gpa,
        traditionalRu: meta.traditionalRu,
        traditionalKk: meta.traditionalKk,
        traditionalEn: meta.traditionalEn,
      };
    }

    const cwScore = creditRow?.courseworkScore ?? examRow?.courseworkScore ?? null;
    const existing = rowByKey.get(dedupKey);
    if (
      !existing ||
      (summary.finalScore !== null &&
        (existing.summary.finalScore === null || summary.finalScore > existing.summary.finalScore))
    ) {
      rowByKey.set(dedupKey, {
        id: s.id,
        academicYear: s.academicYear,
        semester: s.semester,
        name: cleanName,
        credits: s.subject.credits,
        isPractice: Boolean(s.isPractice) || s.subject.controlForm === 'PRACTICE',
        isElective: /факультатив/i.test(cleanName),
        teacherName: s.teacher.fullName,
        courseworkScore: cwScore,
        courseworkEnabled: s.courseworkEnabled,
        summary,
      });
    }
  }

  const rows = Array.from(rowByKey.values());

  const hasAnyGrades = rows.some((r) => r.summary.finalScore !== null || r.summary.gpa !== null);
  const cumulativeGpa = calculateCumulativeGpa(
    rows.map((r) => ({ gpa: r.summary.gpa, credits: r.credits }))
  );

  const isStaff = ['REGISTRAR', 'ADMIN'].includes(user.role);
  const earnedCredits = rows
    .filter((r) => r.summary.finalScore !== null && r.summary.finalScore >= 50)
    .reduce((a, b) => a + b.credits, 0);
  const plannedCredits = rows.reduce((a, b) => a + b.credits, 0);
  const courseNum = student ? computeCourseFromGroupCode(student.group.name, student.course) : 1;

  return (
    <div className="space-y-6">
      {/* MOBILE STUDENT TRANSCRIPT (< 768px, Stage 2.1 mockups 5-6) */}
      {student && !isStaff && (
        <div className="md:hidden">
          <StudentTranscriptMobile
            fullName={student.user.fullName}
            groupName={student.group.name}
            course={courseNum}
            iin={student.user.iin}
            specialtyText={`${student.specialty.code} — ${pickLocalized(student.specialty, locale)}`}
            cumulativeGpa={hasAnyGrades ? cumulativeGpa : 0}
            earnedCredits={earnedCredits}
            plannedCredits={plannedCredits}
            pdfRequestHref="/services"
            rows={rows.map((r) => ({
              id: r.id,
              academicYear: r.academicYear,
              semester: r.semester,
              name: r.name,
              credits: r.credits,
              isPractice: r.isPractice,
              isElective: r.isElective,
              teacherName: r.teacherName,
              finalScore: r.summary.finalScore,
              letter: r.summary.letter,
              gpa: r.summary.gpa,
              traditional: r.summary.traditionalRu,
            }))}
          />
        </div>
      )}

      {/* DESKTOP VIEW (>= 768px for students; all sizes for staff) */}
      <div className={!isStaff ? 'hidden md:block space-y-6' : 'space-y-6'}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold text-[#182840] flex items-center gap-2">
            <Award className="h-6 w-6 text-[#EA580C]" />
            {dict.nav.transcript}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600">
            Сводка изученных дисциплин, кредитов и среднего балла GPA
          </p>
        </div>

        {student && isStaff && (
          <div className="flex flex-wrap gap-2">
            {(['ru', 'kk', 'en'] as const).map((lang) => (
              <Button key={lang} size="sm" variant="outline" asChild>
                <a
                  href={`/api/reports/transcript?studentId=${student.id}&locale=${lang}`}
                  target="_blank"
                >
                  <Download className="h-3.5 w-3.5 text-[#EA580C]" />
                  PDF ({lang.toUpperCase()})
                </a>
              </Button>
            ))}
          </div>
        )}

        {student && user.role === 'STUDENT' && <StudentTranscriptPdfRequest />}
      </div>

      {/* TZ 2.3 & 5.2: Searchable student picker (never flat 877-item select) */}
      {isStaff && allStudents.length > 0 && (
        <RegistrarTranscriptPicker
          students={allStudents.map((st) => ({
            id: st.id,
            fullName: st.user.fullName,
            iin: st.user.iin,
            groupId: st.group.id,
            groupName: st.group.name,
            status: st.status,
            course: st.course,
          }))}
          selectedId={student?.id || ''}
        />
      )}

      {student ? (
        <>
          <Card className="border-slate-200 bg-white">
            <CardContent className="p-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <p className="text-xs text-slate-500">Обучающийся</p>
                <p className="font-bold text-[#182840]">{student.user.fullName}</p>
                <p className="text-xs text-slate-500">ИИН: {student.user.iin}</p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Специальность</p>
                <p className="font-bold text-[#182840] text-sm">
                  {student.specialty.code} — {pickLocalized(student.specialty, locale)}
                </p>
                <p className="text-xs text-slate-500">
                  {pickLocalizedQualification(student.specialty, locale)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Группа / Курс</p>
                <p className="font-bold text-[#182840]">
                  {student.group.name} (
                  {computeCourseFromGroupCode(student.group.name, student.course)} курс)
                </p>
                <Badge variant="secondary" className="mt-1">
                  {labelFundingType(student.fundingType)}
                </Badge>
              </div>
              <div className="flex flex-col justify-center sm:items-end">
                <p className="text-xs text-slate-500">{dict.student.cumulativeGpa}</p>
                {hasAnyGrades && cumulativeGpa > 0 ? (
                  <p className="text-3xl font-extrabold text-[#182840] tabular-nums">
                    {cumulativeGpa.toFixed(2)}
                  </p>
                ) : (
                  <p className="text-sm font-bold text-slate-500 mt-1">Оценок пока нет</p>
                )}
              </div>
            </CardContent>
          </Card>

          <Card className="overflow-hidden border-slate-200">
            <CardHeader className="bg-[#F7F9FC] py-3 border-b">
              <CardTitle className="text-sm font-bold text-[#182840]">
                Изученные дисциплины ({rows.length})
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0 overflow-x-auto">
              <table className="w-full text-xs sm:text-sm min-w-[640px]">
                <thead>
                  <tr className="border-b bg-slate-50 text-xs text-slate-500">
                    <th className="p-3 text-left">Период</th>
                    <th className="p-3 text-left">Дисциплина</th>
                    <th className="p-3 text-center">Кредиты</th>
                    <th className="p-3 text-center">Балл</th>
                    <th className="p-3 text-center">Буква</th>
                    <th className="p-3 text-center">GPA</th>
                    <th className="p-3 text-left">Оценка</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-xs text-slate-400">
                        Оценок и дисциплин пока нет.
                      </td>
                    </tr>
                  ) : (
                    rows.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50">
                        <td className="p-3 text-xs text-slate-500 whitespace-nowrap">
                          {r.academicYear} ({r.semester} сем.)
                        </td>
                        <td className="p-3 font-semibold text-[#182840]">{r.name}</td>
                        <td className="p-3 text-center">{r.credits}</td>
                        <td className="p-3 text-center font-bold tabular-nums">
                          {r.summary.finalScore !== null ? r.summary.finalScore : '—'}
                        </td>
                        <td className="p-3 text-center font-bold text-[#EA580C]">
                          {r.summary.letter ?? '—'}
                        </td>
                        <td className="p-3 text-center tabular-nums">
                          {r.summary.gpa !== null ? r.summary.gpa.toFixed(2) : '—'}
                        </td>
                        <td className="p-3 text-xs text-slate-600">
                          {r.summary.traditionalRu ?? 'Оценок пока нет'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </CardContent>
          </Card>
        </>
      ) : (
        <Card>
          <CardContent className="py-10 text-center text-sm text-slate-500">
            Выберите обучающегося в строке поиска выше.
          </CardContent>
        </Card>
      )}
      </div>
    </div>
  );
}
