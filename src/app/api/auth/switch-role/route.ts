import { UserRole } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, setSessionCookie } from '@/lib/auth';

const switchRoleSchema = z.object({
  role: z.nativeEnum(UserRole),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { role } = switchRoleSchema.parse(await req.json());
    if (!user.availableRoles.includes(role)) {
      return NextResponse.json(
        { error: 'У вашей учетной записи нет прав на выбранную роль' },
        { status: 403 }
      );
    }

    await setSessionCookie({
      userId: user.id,
      role,
      iin: user.iin,
      login: user.login,
    });

    return NextResponse.json({
      ok: true,
      role,
      availableRoles: user.availableRoles,
    });
  } catch {
    return NextResponse.json({ error: 'Некорректная роль' }, { status: 400 });
  }
}
