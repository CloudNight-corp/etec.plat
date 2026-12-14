import { UserRole } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { prisma } from './prisma';
import { AppLocale } from './utils';

export const SESSION_COOKIE_NAME = 'etec_session';
export const LOCALE_COOKIE_NAME = 'etec_locale';

export interface SessionPayload {
  userId: string;
  role: UserRole;
  iin: string;
  login: string;
}

function getJwtSecret(): Uint8Array {
  const secret =
    process.env.JWT_SECRET || 'etec-platonus-dev-secret-key-2026-almaty';
  return new TextEncoder().encode(secret);
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 10);
}

export async function verifyPassword(
  plain: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getJwtSecret());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    if (!payload.userId || !payload.role) return null;
    return {
      userId: String(payload.userId),
      role: payload.role as UserRole,
      iin: String(payload.iin || ''),
      login: String(payload.login || ''),
    };
  } catch {
    return null;
  }
}

export async function setSessionCookie(payload: SessionPayload): Promise<string> {
  const token = await signSessionToken(payload);
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production' && process.env.APP_URL?.startsWith('https://'),
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
  return token;
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  return verifySessionToken(token);
}

export async function getCurrentUser() {
  const session = await getSession();
  if (!session) return null;

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    include: {
      roleAssignments: true,
      studentProfile: {
        include: {
          group: {
            include: {
              curator: {
                select: { id: true, fullName: true, phone: true, email: true },
              },
            },
          },
          specialty: {
            include: { department: true },
          },
        },
      },
      parentLinks: {
        include: {
          student: {
            include: {
              user: { select: { id: true, fullName: true, iin: true, avatarUrl: true } },
              group: true,
              specialty: true,
            },
          },
        },
      },
    },
  });

  if (!user || !user.isActive) return null;

  // Teacher and Curator are unified into a single combined role (TEACHER).
  const normalizeRole = (r: UserRole): UserRole => (r === 'CURATOR' ? 'TEACHER' : r);

  const availableRoles: UserRole[] = Array.from(
    new Set<UserRole>([
      normalizeRole(user.role),
      ...user.roleAssignments.map((a) => normalizeRole(a.role)),
    ])
  );
  const normalizedSessionRole = normalizeRole(session.role);
  const activeRole: UserRole = availableRoles.includes(normalizedSessionRole)
    ? normalizedSessionRole
    : normalizeRole(user.role);

  return {
    ...user,
    role: activeRole,
    primaryRole: normalizeRole(user.role),
    availableRoles,
  };
}

export async function requireRole(allowedRoles: UserRole[]) {
  const user = await getCurrentUser();
  if (!user) {
    throw new AuthError('UNAUTHORIZED', 401);
  }
  if (!allowedRoles.includes(user.role)) {
    throw new AuthError('FORBIDDEN', 403);
  }
  return user;
}

export class AuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function getRequestLocale(fallback?: AppLocale): Promise<AppLocale> {
  const cookieStore = await cookies();
  const cookieLocale = cookieStore.get(LOCALE_COOKIE_NAME)?.value;
  if (cookieLocale === 'ru' || cookieLocale === 'kk' || cookieLocale === 'en') {
    return cookieLocale;
  }
  return fallback ?? 'ru';
}
