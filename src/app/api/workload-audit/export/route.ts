import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { buildContentDisposition, buildPortalFileName } from '@/lib/file-name';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import { extractTarificationMeta } from '@/lib/tarification-meta';
import { buildWorkloadRegisterWorkbook } from '@/lib/workload-register-export';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const teacherId = searchParams.get('teacherId') || '';
  if (!teacherId) {
    return NextResponse.json({ error: 'teacherId required' }, { status: 400 });
  }

  // Dispatcher, Admin, Director, Dept Head, Registrar can download for any teacher; Teacher for self
  const allowedStaff = ['DISPATCHER', 'ADMIN', 'DIRECTOR', 'DEPT_HEAD', 'REGISTRAR'].includes(
    user.role
  );
  if (!allowedStaff && user.id !== teacherId) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const [teacher, schedules] = await Promise.all([
    prisma.user.findUnique({
      where: { id: teacherId },
      select: { id: true, fullName: true, widgetConfigJson: true },
    }),
    prisma.schedule.findMany({
      where: { stream: { teacherId } },
      include: {
        stream: {
          include: {
            subject: { select: { nameRu: true } },
            group: { select: { name: true } },
          },
        },
      },
      orderBy: [{ dayOfWeek: 'asc' }, { pairNumber: 'asc' }],
    }),
  ]);

  if (!teacher) {
    return NextResponse.json({ error: 'Преподаватель не найден' }, { status: 404 });
  }

  const tarificationMeta = extractTarificationMeta(teacher.widgetConfigJson);
  const buffer = await buildWorkloadRegisterWorkbook({
    teacherFullName: teacher.fullName,
    academicYear: tarificationMeta?.academicYear || '2026-2027',
    tarificationMeta,
    schedules: schedules.map((s) => ({
      dayOfWeek: s.dayOfWeek,
      groupName: s.stream.group.name,
      subjectName: cleanSubjectDisplayName(s.stream.subject.nameRu),
      classType: s.classType,
      hours: 2,
    })),
  });

  const academicYear = tarificationMeta?.academicYear || '2026-2027';
  const fileName = buildPortalFileName({
    kind: 'WORKLOAD_TEACHER',
    ext: 'xlsx',
    personName: teacher.fullName,
    period: academicYear,
  });

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': buildContentDisposition(fileName, 'attachment'),
      'Cache-Control': 'no-store',
    },
  });
}
