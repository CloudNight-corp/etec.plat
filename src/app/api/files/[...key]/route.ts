import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { readStoredFile } from '@/lib/storage';

export async function GET(
  _req: Request,
  context: { params: Promise<{ key: string[] }> }
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { key } = await context.params;
  const fileKey = key.join('/');
  const stored = await readStoredFile(fileKey);

  if (!stored) {
    return NextResponse.json({ error: 'Файл не найден' }, { status: 404 });
  }

  const fileName = fileKey.split('/').pop() || 'file';
  return new NextResponse(new Uint8Array(stored.buffer), {
    status: 200,
    headers: {
      'Content-Type': stored.mimeType || 'application/octet-stream',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    },
  });
}
