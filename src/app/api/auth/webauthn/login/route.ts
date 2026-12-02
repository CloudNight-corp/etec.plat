import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from '@simplewebauthn/server';
import type { AuthenticatorTransportFuture } from '@simplewebauthn/server';
import { NextResponse } from 'next/server';
import { setSessionCookie } from '@/lib/auth';
import { cacheDel, cacheGet, cacheSet } from '@/lib/cache';
import { prisma } from '@/lib/prisma';

const rpID = process.env.WEBAUTHN_RP_ID || 'localhost';
const expectedOrigin = process.env.WEBAUTHN_ORIGIN || 'http://localhost:3000';

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const identifier = searchParams.get('identifier')?.trim();
  if (!identifier) {
    return NextResponse.json({ error: 'Введите ИИН или логин' }, { status: 400 });
  }

  const user = await prisma.user.findFirst({
    where: { OR: [{ iin: identifier }, { login: identifier }] },
    include: { webauthnCredentials: true },
  });

  if (!user || !user.isActive || user.webauthnCredentials.length === 0) {
    return NextResponse.json(
      { error: 'Биометрический вход не настроен для этого пользователя' },
      { status: 404 }
    );
  }

  const options = await generateAuthenticationOptions({
    rpID,
    allowCredentials: user.webauthnCredentials.map((c) => ({
      id: c.credentialId,
      transports: c.transports
        ? (c.transports.split(',') as AuthenticatorTransportFuture[])
        : undefined,
    })),
    userVerification: 'preferred',
  });

  await cacheSet(`webauthn:auth:${user.id}`, options.challenge, 300);
  return NextResponse.json({ options, userId: user.id });
}

export async function POST(req: Request) {
  try {
    const { userId, response } = await req.json();
    const expectedChallenge = await cacheGet<string>(`webauthn:auth:${userId}`);
    if (!expectedChallenge) {
      return NextResponse.json({ error: 'Challenge expired' }, { status: 400 });
    }

    const cred = await prisma.webAuthnCredential.findUnique({
      where: { credentialId: response.id },
      include: { user: true },
    });

    if (!cred || cred.userId !== userId || !cred.user.isActive) {
      return NextResponse.json({ error: 'Учетные данные не найдены' }, { status: 401 });
    }

    const verification = await verifyAuthenticationResponse({
      response,
      expectedChallenge,
      expectedOrigin,
      expectedRPID: rpID,
      requireUserVerification: false,
      credential: {
        id: cred.credentialId,
        publicKey: new Uint8Array(Buffer.from(cred.publicKey, 'base64')),
        counter: cred.counter,
        transports: cred.transports
          ? (cred.transports.split(',') as AuthenticatorTransportFuture[])
          : undefined,
      },
    });

    if (!verification.verified) {
      return NextResponse.json({ error: 'Биометрическая проверка не пройдена' }, { status: 401 });
    }

    await prisma.webAuthnCredential.update({
      where: { id: cred.id },
      data: { counter: verification.authenticationInfo.newCounter },
    });

    await cacheDel(`webauthn:auth:${userId}`);
    await setSessionCookie({
      userId: cred.user.id,
      role: cred.user.role,
      iin: cred.user.iin,
      login: cred.user.login,
    });

    return NextResponse.json({ ok: true, role: cred.user.role });
  } catch (err) {
    console.error('[WebAuthn Login]', err);
    return NextResponse.json({ error: 'Ошибка биометрического входа' }, { status: 400 });
  }
}
