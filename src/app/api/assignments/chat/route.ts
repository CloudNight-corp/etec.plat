import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { notifyStaffUser } from '@/lib/notifications';
import { prisma } from '@/lib/prisma';
import { MAX_UPLOAD_SIZE_BYTES, StoredFileMeta, uploadFileBuffer } from '@/lib/storage';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const assignmentId = searchParams.get('assignmentId') || '';
  let studentId = searchParams.get('studentId') || '';

  if (user.role === 'STUDENT' && user.studentProfile) {
    studentId = user.studentProfile.id;
  }

  if (!assignmentId || !studentId) {
    return NextResponse.json({ messages: [] });
  }

  const messages = await prisma.assignmentMessage.findMany({
    where: { assignmentId, studentId },
    include: {
      sender: { select: { id: true, fullName: true, role: true } },
    },
    orderBy: { createdAt: 'asc' },
  });

  return NextResponse.json({ messages });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const fd = await req.formData();
    const assignmentId = String(fd.get('assignmentId') || '');
    let studentId = String(fd.get('studentId') || '');
    const body = String(fd.get('body') || '').trim();
    const files = fd.getAll('files') as File[];

    if (user.role === 'STUDENT' && user.studentProfile) {
      studentId = user.studentProfile.id;
    }

    if (!assignmentId || !studentId) {
      return NextResponse.json({ error: 'Не указан диалог задания' }, { status: 400 });
    }

    const attachments: StoredFileMeta[] = [];
    for (const file of files) {
      if (!file || file.size === 0) continue;
      if (file.size > MAX_UPLOAD_SIZE_BYTES) {
        return NextResponse.json({ error: 'Файл превышает лимит 25 МБ' }, { status: 400 });
      }
      const buf = Buffer.from(await file.arrayBuffer());
      attachments.push(await uploadFileBuffer('chat', file.name, file.type, buf));
    }

    if (!body && attachments.length === 0) {
      return NextResponse.json({ error: 'Введите сообщение или прикрепите файл' }, { status: 400 });
    }

    const assignment = await prisma.assignment.findUnique({
      where: { id: assignmentId },
      include: { stream: true },
    });
    if (!assignment) {
      return NextResponse.json({ error: 'Задание не найдено' }, { status: 404 });
    }

    const message = await prisma.assignmentMessage.create({
      data: {
        assignmentId,
        studentId,
        senderId: user.id,
        body: body || 'Прикрепленный файл',
        attachmentsJson: attachments.length > 0 ? (attachments as unknown as object) : undefined,
      },
      include: {
        sender: { select: { id: true, fullName: true, role: true } },
      },
    });

    // Notify teacher when student sends a chat message
    if (user.role === 'STUDENT') {
      await notifyStaffUser({
        userId: assignment.stream.teacherId,
        title: 'Новое сообщение в чате задания',
        body: `${user.fullName}: ${body.slice(0, 80) || 'Прикреплен файл'}`,
        link: `/assignments?id=${assignment.id}`,
        type: 'CHAT_MESSAGE',
      });
    }

    return NextResponse.json({ message }, { status: 201 });
  } catch (err) {
    console.error('[Assignment Chat POST]', err);
    return NextResponse.json({ error: 'Ошибка отправки сообщения' }, { status: 500 });
  }
}
