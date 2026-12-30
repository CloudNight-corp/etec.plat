import crypto from 'crypto';
import { NextResponse } from 'next/server';
import {
  getCurrentUser,
  getSessionVersion,
  patchWidgetConfigJson,
  setSessionCookie,
  verifyPassword,
} from '@/lib/auth';
import { isSmtpConfigured, sendPortalEmail } from '@/lib/mailer';
import { notifyRoleGroup } from '@/lib/notifications';
import { extractPersonIdentity, formatAuditActorLabel } from '@/lib/person-identity';
import { prisma } from '@/lib/prisma';

/**
 * Block Б-50: «Единый профиль студента и преподавателя» (Stage 4 + Part B Б4)
 * Strictly operates on the authenticated user (`user.id`), never accepts external userId.
 */

function maskIin(iin: string | null | undefined): string {
  const d = String(iin || '').replace(/\D/g, '');
  return d.length >= 4 ? `•••• •••• ${d.slice(-4)}` : '••••';
}

function readCfg(raw: unknown): Record<string, unknown> {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return {};
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const cfg = readCfg(user.widgetConfigJson);
  const smtpReady = isSmtpConfigured();

  let studentData = null;
  let teacherData = null;

  if (user.role === 'STUDENT' && user.studentProfile) {
    const [requests, groups, specialties] = await Promise.all([
      prisma.serviceRequest.findMany({
        where: {
          studentId: user.studentProfile.id,
          category: { in: ['PROFILE_FIO', 'PROFILE_GROUP', 'PROFILE_SPECIALTY'] },
        },
        orderBy: { createdAt: 'desc' },
        take: 15,
      }),
      prisma.group.findMany({
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
      prisma.specialty.findMany({
        select: { id: true, code: true, nameRu: true },
        orderBy: { code: 'asc' },
      }),
    ]);

    studentData = {
      groupName: user.studentProfile.group.name,
      course: user.studentProfile.course,
      subgroup: user.studentProfile.subgroup,
      fundingType: user.studentProfile.fundingType,
      specialtyCode: user.studentProfile.specialty.code,
      specialtyName: user.studentProfile.specialty.nameRu,
      changeRequests: requests.map((r) => ({
        id: r.id,
        requestNumber: r.requestNumber,
        category: r.category,
        serviceName: r.serviceName,
        comment: r.comment,
        status: r.status,
        resultNote: r.resultNote,
        createdAt: r.createdAt.toISOString(),
      })),
      availableGroups: groups,
      availableSpecialties: specialties,
    };
  }

  if (['TEACHER', 'CURATOR', 'DEPT_HEAD', 'DISPATCHER', 'REGISTRAR', 'DIRECTOR', 'ADMIN'].includes(user.role)) {
    const [streams, curatedGroups] = await Promise.all([
      prisma.stream.findMany({
        where: { teacherId: user.id, isArchived: false },
        select: {
          id: true,
          semester: true,
          customTitleRu: true,
          subject: { select: { nameRu: true } },
          group: { select: { name: true } },
        },
        orderBy: [{ semester: 'asc' }, { group: { name: 'asc' } }],
        take: 60,
      }),
      prisma.group.findMany({
        where: { curatorId: user.id },
        select: { id: true, name: true },
      }),
    ]);

    // Hide «Преподавательская деятельность» if user has no subjects/groups (e.g. admin account)
    if (streams.length > 0 || curatedGroups.length > 0) {
      teacherData = {
        curatedGroups: curatedGroups.map((g) => g.name),
        streams: streams.map((s) => ({
          id: s.id,
          groupName: s.group.name,
          subjectName: s.customTitleRu || s.subject.nameRu,
          semester: s.semester,
        })),
      };
    }
  }

  const pi = extractPersonIdentity(user.widgetConfigJson);

  return NextResponse.json({
    smtpReady,
    profile: {
      id: user.id,
      fullName: user.fullName,
      fullNameKk: pi.fullNameKk || null,
      positionRu: pi.positionRu || null,
      positionKk: pi.positionKk || null,
      canSelfEditIdentity: user.role === 'ADMIN',
      login: user.login,
      role: user.role,
      maskedIin: maskIin(user.iin),
      email: user.email || null,
      emailVerified: Boolean(cfg.emailVerified && user.email),
      backupEmail: typeof cfg.backupEmail === 'string' ? cfg.backupEmail : null,
      phone: user.phone || null,
      avatarUrl: user.avatarUrl || null,
      preferredLocale: user.preferredLocale,
      passwordChangedAt: typeof cfg.passwordChangedAt === 'string' ? cfg.passwordChangedAt : null,
      notifications:
        cfg.emailNotifications && typeof cfg.emailNotifications === 'object'
          ? cfg.emailNotifications
          : { certificateReady: true, newGrade: true, announcement: true },
    },
    studentData,
    teacherData,
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = String(body.action || '');
  const cfg = readCfg(user.widgetConfigJson);

  // 1b. Б-57: Admin self-edits FIO (RU/KK), position (RU/KK), phone, email with password confirmation & audit log
  if (action === 'ADMIN_UPDATE_IDENTITY') {
    if (user.role !== 'ADMIN') {
      return NextResponse.json(
        { error: 'Самостоятельное изменение ФИО и должности доступно только администратору. Подайте заявку.' },
        { status: 403 }
      );
    }
    const currentPassword = String(body.currentPassword || '');
    if (!currentPassword || !(await verifyPassword(currentPassword, user.passwordHash))) {
      return NextResponse.json(
        { error: 'Для сохранения изменений введите верный текущий пароль.' },
        { status: 400 }
      );
    }

    const nextFullName = String(body.fullName || '').trim();
    if (nextFullName.length < 3) {
      return NextResponse.json({ error: 'Введите корректное ФИО (не менее 3 символов).' }, { status: 400 });
    }
    const nextFullNameKk = String(body.fullNameKk || '').trim() || null;
    const nextPositionRu = String(body.positionRu || '').trim() || null;
    const nextPositionKk = String(body.positionKk || '').trim() || null;
    const nextPhone = String(body.phone || '').trim().slice(0, 32) || null;
    const nextEmailRaw = String(body.email || '').trim().toLowerCase();

    if (nextEmailRaw && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmailRaw)) {
      return NextResponse.json({ error: 'Введите корректный адрес электронной почты.' }, { status: 400 });
    }
    if (nextEmailRaw && nextEmailRaw !== (user.email || '').toLowerCase()) {
      const taken = await prisma.user.findFirst({
        where: { email: { equals: nextEmailRaw, mode: 'insensitive' }, id: { not: user.id } },
        select: { id: true },
      });
      if (taken) {
        return NextResponse.json({ error: 'Этот адрес электронной почты уже используется.' }, { status: 400 });
      }
    }

    const prevPi = extractPersonIdentity(user.widgetConfigJson);
    const nextPi = {
      ...prevPi,
      fullNameKk: nextFullNameKk,
      positionRu: nextPositionRu,
      positionKk: nextPositionKk,
    };
    const nextCfg = patchWidgetConfigJson(user.widgetConfigJson, {
      personIdentity: nextPi,
    });

    await prisma.user.update({
      where: { id: user.id },
      data: {
        fullName: nextFullName,
        phone: nextPhone,
        ...(nextEmailRaw ? { email: nextEmailRaw } : {}),
        widgetConfigJson: nextCfg,
      },
    });

    const actorLabel = formatAuditActorLabel({
      fullName: nextFullName,
      role: user.role,
      widgetConfigJson: nextCfg,
    });

    await prisma.auditLog.create({
      data: {
        actorId: user.id,
        action: `ФИО/должность учётной записи исправлены (${actorLabel}): было «${user.fullName}» (${prevPi.positionRu || '—'}), стало «${nextFullName}» (${nextPositionRu || '—'})`,
        entityType: 'User',
        entityId: user.id,
        oldValueJson: {
          fullName: user.fullName,
          fullNameKk: prevPi.fullNameKk || null,
          positionRu: prevPi.positionRu || null,
          positionKk: prevPi.positionKk || null,
          phone: user.phone || null,
          email: user.email || null,
        },
        newValueJson: {
          fullName: nextFullName,
          fullNameKk: nextFullNameKk,
          positionRu: nextPositionRu,
          positionKk: nextPositionKk,
          phone: nextPhone,
          email: nextEmailRaw || user.email || null,
        },
      },
    });

    return NextResponse.json({
      ok: true,
      message: 'Профиль обновлён и записан в историю изменений. Подписанные ранее справки не изменились.',
    });
  }

  // 1. Update phone
  if (action === 'UPDATE_PHONE') {
    const phone = String(body.phone || '').trim().slice(0, 32) || null;
    await prisma.user.update({ where: { id: user.id }, data: { phone } });
    return NextResponse.json({ ok: true, message: 'Телефон сохранён.' });
  }

  // 2. Update avatar (data URL up to 5MB, JPG/PNG/WebP/HEIC)
  if (action === 'UPLOAD_AVATAR') {
    const dataUrl = String(body.dataUrl || '');
    if (!/^data:image\/(jpeg|jpg|png|webp|heic);base64,/i.test(dataUrl)) {
      return NextResponse.json({ error: 'Поддерживаются только JPG, PNG, WebP или HEIC.' }, { status: 400 });
    }
    if (dataUrl.length > 7_000_000) {
      return NextResponse.json({ error: 'Размер фото не должен превышать 5 МБ.' }, { status: 400 });
    }
    await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: dataUrl } });
    return NextResponse.json({ ok: true, message: 'Фото профиля обновлено.' });
  }

  if (action === 'DELETE_AVATAR') {
    await prisma.user.update({ where: { id: user.id }, data: { avatarUrl: null } });
    return NextResponse.json({ ok: true, message: 'Фото удалено.' });
  }

  // 3. Update email notification preferences
  if (action === 'UPDATE_NOTIFICATIONS') {
    const nextCfg = patchWidgetConfigJson(user.widgetConfigJson, {
      emailNotifications: {
        certificateReady: Boolean(body.certificateReady),
        newGrade: Boolean(body.newGrade),
        announcement: Boolean(body.announcement),
      },
    });
    await prisma.user.update({ where: { id: user.id }, data: { widgetConfigJson: nextCfg } });
    return NextResponse.json({ ok: true, message: 'Настройки уведомлений сохранены.' });
  }

  // 4. Logout all other devices (Stage 4.1)
  if (action === 'LOGOUT_ALL_OTHER_DEVICES') {
    const nextSv = getSessionVersion(user.widgetConfigJson) + 1;
    const nextCfg = patchWidgetConfigJson(user.widgetConfigJson, { sessionVersion: nextSv });
    await prisma.user.update({ where: { id: user.id }, data: { widgetConfigJson: nextCfg } });
    await setSessionCookie({
      userId: user.id,
      role: user.role,
      iin: user.iin,
      login: user.login,
      mcp: user.mustChangePassword,
      sv: nextSv,
    });
    return NextResponse.json({ ok: true, message: 'Все остальные сеансы завершены.' });
  }

  // 5. Email 6-digit verification (Stage 4.1 + Stage 5)
  if (action === 'SEND_EMAIL_CODE') {
    const email = String(body.email || '').trim().toLowerCase();
    const kind = body.kind === 'backup' ? 'backup' : 'primary';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return NextResponse.json({ error: 'Введите корректный адрес электронной почты.' }, { status: 400 });
    }
    // Require current password if changing existing verified primary email
    if (kind === 'primary' && user.email && cfg.emailVerified) {
      const curPwd = String(body.currentPassword || '');
      if (!curPwd || !(await verifyPassword(curPwd, user.passwordHash))) {
        return NextResponse.json({ error: 'Для смены почты введите текущий пароль.' }, { status: 400 });
      }
    }
    // Check uniqueness without revealing another user's identity
    if (kind === 'primary') {
      const taken = await prisma.user.findFirst({
        where: { email: { equals: email, mode: 'insensitive' }, id: { not: user.id } },
        select: { id: true },
      });
      if (taken) {
        return NextResponse.json({ error: 'Не удалось привязать этот адрес почты.' }, { status: 400 });
      }
    }
    // 60s resend cooldown
    const pending = cfg.pendingEmailVerify as { sentAt?: number } | undefined;
    if (pending?.sentAt && Date.now() - pending.sentAt < 60_000) {
      const wait = Math.ceil((60_000 - (Date.now() - pending.sentAt)) / 1000);
      return NextResponse.json({ error: `Повторная отправка доступна через ${wait} сек.` }, { status: 429 });
    }

    const code = String(crypto.randomInt(100000, 999999));
    const codeHash = crypto.createHash('sha256').update(code).digest('hex');
    const mailRes = await sendPortalEmail({
      to: email,
      subject: 'Код подтверждения почты — etecSpace',
      text: `Ваш код подтверждения почты в etecSpace: ${code}\nКод действует 10 минут.`,
      locale: user.preferredLocale,
    });
    if (!mailRes.ok) {
      return NextResponse.json({ error: mailRes.error || 'Письмо не отправлено, попробуйте позже.' }, { status: 503 });
    }

    const nextCfg = patchWidgetConfigJson(user.widgetConfigJson, {
      pendingEmailVerify: {
        email,
        kind,
        codeHash,
        sentAt: Date.now(),
        expiresAt: Date.now() + 10 * 60 * 1000,
        attempts: 0,
      },
    });
    await prisma.user.update({ where: { id: user.id }, data: { widgetConfigJson: nextCfg } });
    return NextResponse.json({ ok: true, message: `Код из 6 цифр отправлен на ${email}.` });
  }

  if (action === 'VERIFY_EMAIL_CODE') {
    const code = String(body.code || '').replace(/\s+/g, '');
    const pending = cfg.pendingEmailVerify as
      | { email: string; kind: 'primary' | 'backup'; codeHash: string; expiresAt: number; attempts: number }
      | undefined;

    if (!pending) {
      return NextResponse.json({ error: 'Сначала запросите код подтверждения.' }, { status: 400 });
    }
    if (Date.now() > pending.expiresAt) {
      return NextResponse.json({ error: 'Срок действия кода (10 минут) истёк. Запросите новый.' }, { status: 400 });
    }
    if (pending.attempts >= 5) {
      return NextResponse.json({ error: 'Превышено число попыток (5). Запросите новый код.' }, { status: 429 });
    }

    const hash = crypto.createHash('sha256').update(code).digest('hex');
    if (hash !== pending.codeHash) {
      const nextCfg = patchWidgetConfigJson(user.widgetConfigJson, {
        pendingEmailVerify: { ...pending, attempts: pending.attempts + 1 },
      });
      await prisma.user.update({ where: { id: user.id }, data: { widgetConfigJson: nextCfg } });
      return NextResponse.json({ error: 'Неверный код подтверждения.' }, { status: 400 });
    }

    const nextCfg = patchWidgetConfigJson(user.widgetConfigJson, {
      pendingEmailVerify: null,
      ...(pending.kind === 'primary' ? { emailVerified: true } : { backupEmail: pending.email }),
    });
    await prisma.user.update({
      where: { id: user.id },
      data: {
        ...(pending.kind === 'primary' ? { email: pending.email } : {}),
        widgetConfigJson: nextCfg,
      },
    });
    return NextResponse.json({ ok: true, message: 'Электронная почта подтверждена!' });
  }

  // 6. Part B Б4: Student submits change request for FIO / GROUP / SPECIALTY (never mutates directly!)
  if (action === 'SUBMIT_CHANGE_REQUEST') {
    if (user.role !== 'STUDENT' || !user.studentProfile) {
      return NextResponse.json({ error: 'Доступно только студенту.' }, { status: 403 });
    }
    const field = String(body.field || '');
    const desiredValue = String(body.desiredValue || '').trim();
    const reason = String(body.reason || '').trim();
    if (!['FIO', 'GROUP', 'SPECIALTY'].includes(field) || !desiredValue || reason.length < 3) {
      return NextResponse.json({ error: 'Заполните новое значение и причину заявления.' }, { status: 400 });
    }

    const category = `PROFILE_${field}`;
    const existingOpen = await prisma.serviceRequest.findFirst({
      where: {
        studentId: user.studentProfile.id,
        category,
        status: { in: ['NEW', 'IN_PROGRESS'] },
      },
    });
    if (existingOpen) {
      return NextResponse.json(
        { error: 'По этому полю уже есть открытое заявление. Дождитесь решения или отзовите его.' },
        { status: 409 }
      );
    }

    const labelMap: Record<string, string> = {
      FIO: `Заявление на смену ФИО → ${desiredValue}`,
      GROUP: `Заявление на смену группы → ${desiredValue}`,
      SPECIALTY: `Заявление на смену специальности → ${desiredValue}`,
    };
    const requestNumber = `ЗАЯВ-${new Date().getFullYear()}-${crypto.randomInt(1000, 9999)}`;

    await prisma.serviceRequest.create({
      data: {
        requestNumber,
        studentId: user.studentProfile.id,
        category,
        serviceName: labelMap[field],
        comment: reason,
        status: 'NEW',
      },
    });

    await notifyRoleGroup(
      [field === 'FIO' ? 'ADMIN' : 'REGISTRAR'],
      `Новое заявление студента: ${requestNumber}`,
      `${user.fullName}: ${labelMap[field]} (${reason})`,
      field === 'FIO' ? '/admin' : '/services',
      'PROFILE_CHANGE'
    );

    return NextResponse.json({
      ok: true,
      message: `Заявление ${requestNumber} отправлено. Данные изменятся после одобрения${
        field === 'FIO' ? ' администратором' : ' офис-регистратором и издания приказа'
      }.`,
    });
  }

  if (action === 'CANCEL_CHANGE_REQUEST') {
    const reqId = String(body.requestId || '');
    if (!user.studentProfile || !reqId) {
      return NextResponse.json({ error: 'Некорректный запрос.' }, { status: 400 });
    }
    await prisma.serviceRequest.deleteMany({
      where: {
        id: reqId,
        studentId: user.studentProfile.id,
        status: 'NEW',
      },
    });
    return NextResponse.json({ ok: true, message: 'Заявление отозвано.' });
  }

  return NextResponse.json({ error: `Неизвестное действие: ${action}` }, { status: 400 });
}
