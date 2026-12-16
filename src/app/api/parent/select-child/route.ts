import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';

const ACTIVE_CHILD_COOKIE = 'etec_active_child';

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== 'PARENT') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { studentId?: string };
  const studentId = String(body.studentId || '').trim();
  const allowed = user.parentLinks.some((l) => l.studentId === studentId);
  if (!allowed) {
    return NextResponse.json({ error: 'Ребёнок не привязан к аккаунту' }, { status: 404 });
  }

  const store = await cookies();
  store.set(ACTIVE_CHILD_COOKIE, studentId, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  });

  return NextResponse.json({ ok: true, studentId });
}
