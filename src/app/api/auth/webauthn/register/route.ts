import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { cacheDel, cacheGet, cacheSet } from '@/lib/cache';
import { prisma } from '@/lib/prisma';

const rpID = process.env.WEBAUTHN_RP_ID || 'localhost';
const rpName = process.env.WEBAUTHN_RP_NAME || 'АИС ETEC Platonus';
const expectedOrigin = process.env.WEBAUTHN_ORIGIN || 'http://localhost:3000';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const existing = await prisma.webAuthnCredential.findMany({
    where: { userId: user.id },
  });

  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.login,
    userDisplayName: user.fullName,
    attestationType: 'none',
    excludeCredentials: existing.map((c) => ({ id: c.credentialId })),
    authenticatorSelection: {
      residentKey: 'preferred',
      userVerification: 'preferred',
      authenticatorAttachment: 'platform',
    },
  });

  await cacheSet(`webauthn:reg:${user.id}`, options.challenge, 300);
  return NextResponse.json(options);
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const expectedChallenge = await cacheGet<string>(`webauthn:reg:${user.id}`);
  if (!expectedChallenge) {
    return NextResponse.json({ error: 'Challenge expired' }, { status: 400 });
  }

  try {
    const body = await req.json();
    const verification = await verifyRegistrationResponse({
      response: body,
      expectedChallenge,
      expectedOrigin,
      expectedRPID: rpID,
      requireUserVerification: false,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json(
        { error: 'Не удалось подтвердить биометрический ключ' },
        { status: 400 }
      );
    }

    const { credential } = verification.registrationInfo;
    await prisma.webAuthnCredential.create({
      data: {
        userId: user.id,
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey).toString('base64'),
        counter: credential.counter,
        transports: credential.transports?.join(',') || null,
        deviceName: req.headers.get('user-agent')?.slice(0, 80) || 'PWA Device',
      },
    });

    await cacheDel(`webauthn:reg:${user.id}`);
    return NextResponse.json({ verified: true });
  } catch (err) {
    console.error('[WebAuthn Register]', err);
    return NextResponse.json(
      { error: 'Ошибка регистрации WebAuthn' },
      { status: 400 }
    );
  }
}
