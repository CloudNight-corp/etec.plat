import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { getGradeLockHours, recalculateStudentGpa } from '@/lib/gpa-service';
import { getGradeLockStatus } from '@/lib/grading';
import { notifyStaffUser } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';
import { MAX_UPLOAD_SIZE_BYTES, StoredFileMeta, uploadFileBuffer } from '@/lib/storage';

// Student submits assignment answer (multipart/form-data)
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'STUDENT' || !user.studentProfile) {
    return NextResponse.json({ error: 'Только студент может сдавать ответ' }, { status: 403 });
  }

  try {
    const fd = await req.formData();
    const assignmentId = String(fd.get('assignmentId') || '');
    const textAnswer = String(fd.get('textAnswer') || '').trim();
    const files = fd.getAll('files') as File[];

    const assignment = await prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: { stream: { include: { subject: true } } },
    });
    if (!assignment) {
      return NextResponse.json({ error: 'Задание не найдено' }, { status: 404 });
    }

    const attachments: StoredFileMeta[] = [];
    for (const file of files) {
      if (!file || file.size === 0) continue;
      if (file.size > MAX_UPLOAD_SIZE_BYTES) {
        return NextResponse.json({ error: 'Размер файла превышает 25 МБ' }, { status: 400 });
      }
      const buf = Buffer.from(await file.arrayBuffer());
      attachments.push(await uploadFileBuffer('submissions', file.name, file.type, buf));
    }

    if (!textAnswer && attachments.length === 0) {
      return NextResponse.json(
        { error: 'Добавьте текстовый ответ или прикрепите файл' },
        { status: 400 }
      );
    }

    const submission = await prisma.submission.upsert({
      where: {
        assignmentId_studentId: {
          assignmentId,
          studentId: user.studentProfile.id,
        },
      },
      update: {
        textAnswer: textAnswer || null,
        ...(attachments.length > 0 ? { attachmentsJson: attachments as unknown as object } : {}),
        submittedAt: new Date(),
      },
      create: {
        assignmentId,
        studentId: user.studentProfile.id,
        textAnswer: textAnswer || null,
        attachmentsJson: attachments as unknown as object,
      },
    });

    await notifyStaffUser({
      userId: assignment.stream.teacherId,
      title: 'Студент сдал ответ на задание',
      body: `${user.fullName} — «${assignment.title}» (${assignment.stream.subject.nameRu})`,
      link: `/assignments?id=${assignment.id}`,
      type: 'SUBMISSION',
    });

    return NextResponse.json({ submission }, { status: 201 });
  } catch (err) {
    console.error('[Submission POST]', err);
    return NextResponse.json({ error: 'Ошибка отправки ответа' }, { status: 500 });
  }
}

// Teacher grades submission and optionally transfers score to Electronic Journal in 1 click
export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['TEACHER', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await req.json();
    const submissionId = String(body.submissionId || '');
    const score = Number(body.score);
    const feedback = body.feedback ? String(body.feedback) : null;
    const transferToJournal = Boolean(body.transferToJournal);
    const weekNumber = Number(body.weekNumber || 6);

    const sub = await prisma.submission.findUnique({
      where: { id: submissionId },
      include: {
        assignment: { include: { stream: true } },
      },
    });
    if (!sub) {
      return NextResponse.json({ error: 'Ответ не найден' }, { status: 404 });
    }

    let transferred = sub.transferredToJournal;

    if (transferToJournal) {
      const lockHours = await getGradeLockHours();
      const existing = await prisma.grade.findUnique({
        where: {
          studentId_streamId_weekNumber_gradeType: {
            studentId: sub.studentId,
            streamId: sub.assignment.streamId,
            weekNumber,
            gradeType: 'CURRENT',
          },
        },
      });

      if (existing) {
        const lock = getGradeLockStatus(existing, sub.assignment.stream, lockHours);
        if (lock.locked) {
          return NextResponse.json(
            { error: `Ячейка недели ${weekNumber} заблокирована (Grade-Lock). Выберите открытую неделю или оформите заявку на разблокировку.` },
            { status: 403 }
          );
        }
      }

      await prisma.grade.upsert({
        where: {
          studentId_streamId_weekNumber_gradeType: {
            studentId: sub.studentId,
            streamId: sub.assignment.streamId,
            weekNumber,
            gradeType: 'CURRENT',
          },
        },
        update: {
          score,
          attendance: 'PRESENT',
          date: new Date(),
          comment: `Задание: ${sub.assignment.title}`,
        },
        create: {
          studentId: sub.studentId,
          streamId: sub.assignment.streamId,
          weekNumber,
          gradeType: 'CURRENT',
          score,
          attendance: 'PRESENT',
          comment: `Задание: ${sub.assignment.title}`,
        },
      });

      await recalculateStudentGpa(sub.studentId);
      transferred = true;
    }

    const updated = await prisma.submission.update({
      where: { id: sub.id },
      data: {
        score,
        feedback,
        gradedBy: user.id,
        gradedAt: new Date(),
        transferredToJournal: transferred,
      },
    });

    return NextResponse.json({ submission: updated });
  } catch (err) {
    console.error('[Submission Grade PATCH]', err);
    return NextResponse.json({ error: 'Ошибка выставления оценки' }, { status: 400 });
  }
}
