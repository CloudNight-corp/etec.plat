import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { MAX_UPLOAD_SIZE_BYTES, StoredFileMeta, uploadFileBuffer } from '@/lib/storage';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const q = searchParams.get('q')?.trim().toLowerCase() || '';
  const period = searchParams.get('period') || '1m'; // default 1 month per TZ 4.6
  const statusFilter = searchParams.get('status') || 'ALL';
  const streamId = searchParams.get('streamId') || '';
  const academicYear = searchParams.get('academicYear') || '';
  const semester = searchParams.get('semester') ? Number(searchParams.get('semester')) : undefined;

  let streamWhere: Record<string, unknown> = {};
  if (user.role === 'TEACHER') {
    streamWhere = { teacherId: user.id };
  } else if (user.role === 'STUDENT' && user.studentProfile) {
    streamWhere = {
      groupId: user.studentProfile.groupId,
      OR: [{ subgroup: 0 }, { subgroup: user.studentProfile.subgroup }],
    };
  }
  if (academicYear && academicYear !== 'ALL') streamWhere.academicYear = academicYear;
  if (semester) streamWhere.semester = semester;

  const now = new Date();
  let sinceDate: Date | undefined;
  if (period === '1m') {
    sinceDate = new Date(now.getTime() - 31 * 24 * 3600 * 1000);
  } else if (period === '3m') {
    sinceDate = new Date(now.getTime() - 92 * 24 * 3600 * 1000);
  }

  const [streams, assignments] = await Promise.all([
    prisma.stream.findMany({
      where: streamWhere,
      include: { subject: true, group: true },
      orderBy: { code: 'asc' },
    }),
    prisma.assignment.findMany({
      where: {
        stream: streamWhere,
        ...(streamId ? { streamId } : {}),
        ...(sinceDate ? { createdAt: { gte: sinceDate } } : {}),
      },
      include: {
        stream: {
          include: {
            subject: true,
            group: true,
            teacher: { select: { id: true, fullName: true } },
          },
        },
        submissions: {
          where:
            user.role === 'STUDENT' && user.studentProfile
              ? { studentId: user.studentProfile.id }
              : undefined,
          include: {
            student: {
              include: { user: { select: { id: true, fullName: true, iin: true } } },
            },
          },
          orderBy: { submittedAt: 'desc' },
        },
      },
      orderBy: { deadline: 'asc' },
    }),
  ]);

  const enriched = assignments
    .map((a) => {
      let computedStatus: 'IN_PROGRESS' | 'SUBMITTED' | 'GRADED' | 'OVERDUE' = 'IN_PROGRESS';
      if (user.role === 'STUDENT') {
        const sub = a.submissions[0];
        if (sub) {
          computedStatus = sub.score !== null ? 'GRADED' : 'SUBMITTED';
        } else if (a.deadline < now) {
          computedStatus = 'OVERDUE';
        }
      } else {
        if (a.submissions.some((s) => s.score === null)) computedStatus = 'SUBMITTED';
        else if (a.submissions.length > 0) computedStatus = 'GRADED';
        else if (a.deadline < now) computedStatus = 'OVERDUE';
      }
      return { ...a, computedStatus };
    })
    .filter((a) => {
      if (q && !a.title.toLowerCase().includes(q)) return false;
      if (statusFilter !== 'ALL' && a.computedStatus !== statusFilter) return false;
      return true;
    });

  return NextResponse.json({
    streams,
    assignments: enriched,
    currentStudentId: user.studentProfile?.id ?? null,
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['TEACHER', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const fd = await req.formData();
    const streamId = String(fd.get('streamId') || '');
    const title = String(fd.get('title') || '').trim();
    const description = String(fd.get('description') || '').trim();
    const availableFrom = new Date(String(fd.get('availableFrom') || new Date().toISOString()));
    const deadline = new Date(String(fd.get('deadline') || ''));
    const maxScore = Number(fd.get('maxScore') || 100);
    const files = fd.getAll('files') as File[];

    if (!streamId || !title || !description || Number.isNaN(deadline.getTime())) {
      return NextResponse.json({ error: 'Заполните тему, описание и срок сдачи' }, { status: 400 });
    }

    const attachments: StoredFileMeta[] = [];
    for (const file of files) {
      if (!file || file.size === 0) continue;
      if (file.size > MAX_UPLOAD_SIZE_BYTES) {
        return NextResponse.json({ error: 'Файл превышает лимит 25 МБ' }, { status: 400 });
      }
      const buf = Buffer.from(await file.arrayBuffer());
      attachments.push(await uploadFileBuffer('assignments', file.name, file.type, buf));
    }

    const assignment = await prisma.assignment.create({
      data: {
        streamId,
        title,
        description,
        attachmentsJson: attachments as unknown as object,
        availableFrom,
        deadline,
        maxScore: Number.isFinite(maxScore) ? maxScore : 100,
        createdBy: user.id,
      },
    });

    return NextResponse.json({ assignment }, { status: 201 });
  } catch (err) {
    console.error('[Assignments POST]', err);
    return NextResponse.json({ error: 'Ошибка создания задания' }, { status: 500 });
  }
}
