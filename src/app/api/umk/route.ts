import { UmkCategory } from '@prisma/client';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { MAX_UPLOAD_SIZE_BYTES, uploadFileBuffer } from '@/lib/storage';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const streamId = searchParams.get('streamId') || undefined;

  let streamWhere: Record<string, unknown> = {};
  if (user.role === 'TEACHER') {
    streamWhere = { teacherId: user.id };
  } else if (user.role === 'STUDENT' && user.studentProfile) {
    streamWhere = {
      groupId: user.studentProfile.groupId,
      OR: [{ subgroup: 0 }, { subgroup: user.studentProfile.subgroup }],
    };
  }

  const [streams, materials] = await Promise.all([
    prisma.stream.findMany({
      where: streamWhere,
      include: { subject: true, group: true, teacher: { select: { fullName: true } } },
      orderBy: { code: 'asc' },
    }),
    prisma.umkMaterial.findMany({
      where: {
        ...(streamId ? { streamId } : { stream: streamWhere }),
      },
      include: {
        stream: { include: { subject: true, group: true } },
        uploader: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
  ]);

  return NextResponse.json({ streams, materials });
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
    const category = String(fd.get('category') || 'LECTURE') as UmkCategory;
    const file = fd.get('file') as File | null;

    if (!streamId || !title || !file) {
      return NextResponse.json(
        { error: 'Укажите поток, название материала и файл' },
        { status: 400 }
      );
    }

    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      return NextResponse.json(
        { error: 'Размер файла превышает лимит 25 МБ' },
        { status: 400 }
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const stored = await uploadFileBuffer('umk', file.name, file.type, buffer);

    const material = await prisma.umkMaterial.create({
      data: {
        streamId,
        title,
        category,
        fileName: stored.name,
        fileKey: stored.key,
        fileSize: stored.size,
        mimeType: stored.mimeType,
        uploadedBy: user.id,
      },
    });

    return NextResponse.json({ material }, { status: 201 });
  } catch (err) {
    console.error('[UMK POST]', err);
    return NextResponse.json({ error: 'Ошибка загрузки УМК' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['TEACHER', 'DEPT_HEAD', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'Missing id' }, { status: 400 });

  await prisma.umkMaterial.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
