import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ user: null }, { status: 401 });
  }

  return NextResponse.json({
    user: {
      id: user.id,
      iin: user.iin,
      login: user.login,
      email: user.email,
      phone: user.phone,
      role: user.role,
      availableRoles: user.availableRoles,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl,
      preferredLocale: user.preferredLocale,
      widgetConfigJson: user.widgetConfigJson,
      mustChangePassword: user.mustChangePassword,
      hasPin: Boolean(user.pinHash),
      studentProfile: user.studentProfile,
      parentLinks: user.parentLinks,
    },
  });
}
