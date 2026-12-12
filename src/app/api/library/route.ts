import { Locale } from '@prisma/client';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { uploadFileBuffer } from '@/lib/storage';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const books = await prisma.libraryBook.findMany({
    include: { uploader: { select: { fullName: true } } },
    orderBy: { createdAt: 'desc' },
  });

  return NextResponse.json({
    canManage: ['TEACHER', 'DEPT_HEAD', 'REGISTRAR', 'ADMIN'].includes(user.role),
    books,
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['TEACHER', 'DEPT_HEAD', 'REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const fd = await req.formData();
    const code = String(fd.get('code') || '').trim() || `LIB-${Date.now().toString().slice(-5)}`;
    const title = String(fd.get('title') || '').trim();
    const author = String(fd.get('author') || '').trim();
    const publisher = String(fd.get('publisher') || 'Изд-во ЕТЭК').trim();
    const yearRaw = Number(fd.get('year') || new Date().getFullYear());
    const language = (String(fd.get('language') || 'ru') as Locale);
    const category = String(fd.get('category') || 'Учебник').trim();
    const description = String(fd.get('description') || '').trim() || null;
    const externalUrl = String(fd.get('externalUrl') || '').trim() || null;
    const file = fd.get('file') as File | null;

    if (!title || !author) {
      return NextResponse.json({ error: 'Укажите название и автора книги' }, { status: 400 });
    }

    let fileKey: string | null = null;
    let fileName: string | null = null;
    let fileSize: number | null = null;

    if (file && file.size > 0) {
      const buf = Buffer.from(await file.arrayBuffer());
      const saved = await uploadFileBuffer(
        'library',
        file.name,
        file.type || 'application/octet-stream',
        buf
      );
      fileKey = saved.key;
      fileName = saved.name;
      fileSize = saved.size;
    }

    const book = await prisma.libraryBook.create({
      data: {
        code,
        title,
        author,
        publisher,
        year: Number.isFinite(yearRaw) ? yearRaw : null,
        language,
        category,
        description,
        externalUrl,
        fileKey,
        fileName,
        fileSize,
        uploadedBy: user.id,
      },
    });

    return NextResponse.json({ book }, { status: 201 });
  } catch (err) {
    console.error('[Library POST]', err);
    return NextResponse.json({ error: 'Ошибка добавления издания' }, { status: 400 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DEPT_HEAD', 'REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 });

  await prisma.libraryBook.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
