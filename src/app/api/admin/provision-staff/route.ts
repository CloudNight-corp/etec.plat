import { NextResponse } from 'next/server';
import { getCurrentUser, hashPassword, patchWidgetConfigJson } from '@/lib/auth';
import { cleanPersonName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';

const CYR_TO_LAT: Record<string, string> = {
  а: 'a', ә: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ё: 'e',
  ж: 'zh', з: 'z', и: 'i', і: 'i', й: 'y', к: 'k', қ: 'k', л: 'l', м: 'm',
  н: 'n', ң: 'n', о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
  ұ: 'u', ү: 'u', ф: 'f', х: 'kh', һ: 'h', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

function translit(input: string): string {
  return input
    .toLowerCase()
    .split('')
    .map((ch) => (ch in CYR_TO_LAT ? CYR_TO_LAT[ch] : /[a-z0-9]/.test(ch) ? ch : ''))
    .join('');
}

function buildBaseLogin(fullName: string): { base: string; alt: string } {
  const parts = cleanPersonName(fullName).split(/\s+/).filter(Boolean);
  const surname = translit(parts[0] || 'teacher') || 'teacher';
  const first = translit(parts[1] || 'x');
  const patronymic = translit(parts[2] || '');
  const initial1 = first.slice(0, 1) || 't';
  const initial2 = (first.slice(0, 2) || initial1) + (patronymic.slice(0, 1) || '');
  return {
    base: `${surname}.${initial1}`,
    alt: `${surname}.${initial2}`,
  };
}

/**
 * Known duplicate teacher/curator login pairs from earlier Excel + contingent imports:
 * [duplicateLogin, targetLogin, preferredFullName?]
 */
const MERGE_PAIRS: Array<[string, string, string?]> = [
  ['cur_e96bd7f7', 't_azamat_gulnur', 'Азамат Гүлнұр'],
  ['cur_73fafb42', 't_amangali_magzhan_bakytzhanul', 'Аманғали Мағжан Бақытжанұлы'],
  ['cur_dee41db8', 't_bayzhumanov_serik_dakenuly', 'Байжұманов Серік Дәкенұлы'],
  ['cur_5b588e3c', 't_dauletkul_aru', 'Даулетқұл Ару Арманқызы'],
  ['cur_dadd43aa', 't_kalizhan_araylym_kalizhankyz', 'Қалижан Арайлым Қалижанқызы'],
  ['cur_78476390', 't_kalizhan_araylym_kalizhankyz', 'Қалижан Арайлым Қалижанқызы'],
  ['cur_1492a333', 't_sarsenbaeva_ayman_bashirkyzy', 'Сарсенбаева Айман Баширқызы'],
  ['merged_zigj0jnu', 'teacher1', 'Рамазанов Есімхан Ермекұлы'],
];

async function mergeUserInto(sourceId: string, targetId: string) {
  if (sourceId === targetId) return;
  await prisma.group.updateMany({ where: { curatorId: sourceId }, data: { curatorId: targetId } });
  await prisma.stream.updateMany({ where: { teacherId: sourceId }, data: { teacherId: targetId } });
  await prisma.schedule.updateMany({
    where: { substituteTeacherId: sourceId },
    data: { substituteTeacherId: targetId },
  });
  await prisma.schedule.updateMany({ where: { approvedBy: sourceId }, data: { approvedBy: targetId } });
  await prisma.umkMaterial.updateMany({ where: { uploadedBy: sourceId }, data: { uploadedBy: targetId } });
  await prisma.assignment.updateMany({ where: { createdBy: sourceId }, data: { createdBy: targetId } });
  await prisma.libraryBook.updateMany({ where: { uploadedBy: sourceId }, data: { uploadedBy: targetId } });
  await prisma.announcement.updateMany({ where: { authorId: sourceId }, data: { authorId: targetId } });
  await prisma.academicCalendarEvent.updateMany({ where: { createdBy: sourceId }, data: { createdBy: targetId } });
  await prisma.examSchedule.updateMany({ where: { examinerId: sourceId }, data: { examinerId: targetId } });
  await prisma.examSchedule.updateMany({ where: { createdBy: sourceId }, data: { createdBy: targetId } });
  await prisma.gradeStatement.updateMany({ where: { submittedBy: sourceId }, data: { submittedBy: targetId } });
  await prisma.gradeStatement.updateMany({ where: { approvedBy: sourceId }, data: { approvedBy: targetId } });
  await prisma.gradeUnlockRequest.updateMany({ where: { teacherId: sourceId }, data: { teacherId: targetId } });
  await prisma.gradeUnlockRequest.updateMany({ where: { reviewedBy: sourceId }, data: { reviewedBy: targetId } });
  await prisma.submission.updateMany({ where: { gradedBy: sourceId }, data: { gradedBy: targetId } });
  await prisma.documentVerification.updateMany({ where: { issuedBy: sourceId }, data: { issuedBy: targetId } });
  await prisma.mailMessage.updateMany({ where: { senderId: sourceId }, data: { senderId: targetId } });
  await prisma.mailMessage.updateMany({ where: { recipientId: sourceId }, data: { recipientId: targetId } });
  await prisma.notification.deleteMany({ where: { userId: sourceId } });
  await prisma.userRoleAssignment.deleteMany({ where: { userId: sourceId } });
  await prisma.auditLog.updateMany({ where: { actorId: sourceId }, data: { actorId: targetId } });
  await prisma.auditLog.updateMany({ where: { approverId: sourceId }, data: { approverId: targetId } });
  try {
    await prisma.user.delete({ where: { id: sourceId } });
  } catch {
    await prisma.user.update({
      where: { id: sourceId },
      data: { isActive: false, login: `archived_${sourceId.slice(-8)}` },
    });
  }
}

/**
 * POST /api/admin/provision-staff
 * Admin-only endpoint:
 * 1) Merges duplicate teacher/curator accounts (combining all streams & curated groups)
 * 2) Removes empty fake demo teacher/curator stubs (teacher2, curator) if unused
 * 3) Updates Director account to real Acting Director (Боранғазы Қ.С. -> borangazy.k)
 * 4) Assigns clean unique surname.i logins to ALL real teachers/curators
 * 5) Sets common starter password + mustChangePassword=true on all staff & teachers (NOT students/parents, NOT admin)
 */
export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user || user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  let body: { initialPassword?: string; action?: string } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  // Dedicated action: completely remove fictional seeded demo accounts so nobody can log into them
  if (body.action === 'PURGE_DEMO_ACCOUNTS') {
    const demoLogins = ['student1', 'student2', 'student3', 'student4', 'student6', 'parent1', 'teacher2', 'curator'];
    const removed: string[] = [];
    const deactivated: string[] = [];

    for (const login of demoLogins) {
      const target = await prisma.user.findUnique({
        where: { login },
        include: { studentProfile: { select: { id: true } } },
      });
      if (!target) continue;

      if (target.studentProfile) {
        const sid = target.studentProfile.id;
        await prisma.parentStudentLink.deleteMany({ where: { studentId: sid } });
        await prisma.grade.deleteMany({ where: { studentId: sid } });
        await prisma.gradeStatementRow.deleteMany({ where: { studentId: sid } });
        await prisma.submission.deleteMany({ where: { studentId: sid } });
        await prisma.paymentRecord.deleteMany({ where: { studentId: sid } });
        await prisma.orderItem.deleteMany({ where: { studentId: sid } });
        await prisma.serviceRequest.deleteMany({ where: { studentId: sid } });
        await prisma.student.delete({ where: { id: sid } });
      }

      await prisma.parentStudentLink.deleteMany({ where: { parentUserId: target.id } });
      await prisma.notification.deleteMany({ where: { userId: target.id } });
      await prisma.mailMessage.deleteMany({
        where: { OR: [{ senderId: target.id }, { recipientId: target.id }] },
      });
      await prisma.userRoleAssignment.deleteMany({ where: { userId: target.id } });
      await prisma.auditLog.deleteMany({
        where: { OR: [{ actorId: target.id }, { approverId: target.id }] },
      });

      try {
        await prisma.user.delete({ where: { id: target.id } });
        removed.push(`${login} (${target.fullName})`);
      } catch {
        await prisma.user.update({
          where: { id: target.id },
          data: { isActive: false, login: `disabled_${target.id.slice(-8)}` },
        });
        deactivated.push(`${login} (${target.fullName})`);
      }
    }

    return NextResponse.json({ ok: true, removed, deactivated });
  }

  // Dedicated action: sync real administrative staff (Registrar, Dept Head + Curator, Dispatcher + Curator)
  if (body.action === 'SYNC_ADMIN_STAFF') {
    const initialPwd = (body.initialPassword || 'Etec2026!').trim();
    const pwdHash = await hashPassword(initialPwd);
    const changes: string[] = [];

    // 1. Офис-регистратор -> Мадалимова Гүлзат Амантайқызы (login: madalimova.g)
    const regUser =
      (await prisma.user.findUnique({ where: { login: 'madalimova.g' } })) ||
      (await prisma.user.findUnique({ where: { login: 'registrar' } })) ||
      (await prisma.user.findFirst({ where: { role: 'REGISTRAR', isActive: true } }));
    if (regUser) {
      await prisma.user.update({
        where: { id: regUser.id },
        data: {
          fullName: 'Мадалимова Гүлзат Амантайқызы',
          login: 'madalimova.g',
          email: 'madalimova.g@etec.edu.kz',
          role: 'REGISTRAR',
          passwordHash: pwdHash,
          isActive: true,
          widgetConfigJson: patchWidgetConfigJson(regUser.widgetConfigJson, {
            mustChangePassword: true,
          }),
        },
      });
      changes.push(`REGISTRAR: ${regUser.login} -> madalimova.g (Мадалимова Гүлзат Амантайқызы)`);
    }

    // 2. Зав. отделением + Куратор -> Акжанов Ерлан Құандыкович (login: akzhanov.e)
    const akzhanov = await prisma.user.findFirst({
      where: {
        OR: [
          { login: 'akzhanov.e' },
          { fullName: { contains: 'Акжанов', mode: 'insensitive' } },
        ],
      },
    });
    const oldDeptHead = await prisma.user.findUnique({ where: { login: 'depthead' } });

    if (akzhanov) {
      if (oldDeptHead && oldDeptHead.id !== akzhanov.id) {
        await mergeUserInto(oldDeptHead.id, akzhanov.id);
        changes.push(`Merged old placeholder depthead (${oldDeptHead.fullName}) into akzhanov.e`);
      }
      await prisma.user.update({
        where: { id: akzhanov.id },
        data: {
          fullName: 'Акжанов Ерлан Құандыкович',
          login: 'akzhanov.e',
          email: 'akzhanov.e@etec.edu.kz',
          role: 'DEPT_HEAD',
          passwordHash: pwdHash,
          isActive: true,
          widgetConfigJson: patchWidgetConfigJson(akzhanov.widgetConfigJson, {
            mustChangePassword: true,
          }),
        },
      });
      changes.push(`DEPT_HEAD (+Curator): akzhanov.e (Акжанов Ерлан Құандыкович)`);
    } else if (oldDeptHead) {
      await prisma.user.update({
        where: { id: oldDeptHead.id },
        data: {
          fullName: 'Акжанов Ерлан Құандыкович',
          login: 'akzhanov.e',
          email: 'akzhanov.e@etec.edu.kz',
          role: 'DEPT_HEAD',
          passwordHash: pwdHash,
          isActive: true,
          widgetConfigJson: patchWidgetConfigJson(oldDeptHead.widgetConfigJson, {
            mustChangePassword: true,
          }),
        },
      });
      changes.push(`DEPT_HEAD: depthead -> akzhanov.e (Акжанов Ерлан Құандыкович)`);
    }

    // 3. Диспетчер + Куратор + Преподаватель -> Қалижан Арайлым Қалижанқызы (login: kalizhan.a)
    const kalizhan = await prisma.user.findFirst({
      where: {
        OR: [
          { login: 'kalizhan.a' },
          { fullName: { contains: 'Қалижан', mode: 'insensitive' } },
          { fullName: { contains: 'Калижан', mode: 'insensitive' } },
        ],
      },
    });
    const oldDispatcher = await prisma.user.findUnique({ where: { login: 'dispatcher' } });

    if (kalizhan) {
      if (oldDispatcher && oldDispatcher.id !== kalizhan.id) {
        await mergeUserInto(oldDispatcher.id, kalizhan.id);
        changes.push(`Merged old placeholder dispatcher (${oldDispatcher.fullName}) into kalizhan.a`);
      }
      await prisma.user.update({
        where: { id: kalizhan.id },
        data: {
          fullName: 'Қалижан Арайлым Қалижанқызы',
          login: 'kalizhan.a',
          email: 'kalizhan.a@etec.edu.kz',
          role: 'DISPATCHER',
          passwordHash: pwdHash,
          isActive: true,
          widgetConfigJson: patchWidgetConfigJson(kalizhan.widgetConfigJson, {
            mustChangePassword: true,
          }),
        },
      });
      changes.push(`DISPATCHER (+Curator): kalizhan.a (Қалижан Арайлым Қалижанқызы)`);
    } else if (oldDispatcher) {
      await prisma.user.update({
        where: { id: oldDispatcher.id },
        data: {
          fullName: 'Қалижан Арайлым Қалижанқызы',
          login: 'kalizhan.a',
          email: 'kalizhan.a@etec.edu.kz',
          role: 'DISPATCHER',
          passwordHash: pwdHash,
          isActive: true,
          widgetConfigJson: patchWidgetConfigJson(oldDispatcher.widgetConfigJson, {
            mustChangePassword: true,
          }),
        },
      });
      changes.push(`DISPATCHER: dispatcher -> kalizhan.a (Қалижан Арайлым Қалижанқызы)`);
    }

    // Return complete active staff roster for fresh Excel export
    const roster = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: ['DIRECTOR', 'DEPT_HEAD', 'REGISTRAR', 'DISPATCHER', 'TEACHER', 'CURATOR'] },
      },
      select: {
        id: true,
        role: true,
        fullName: true,
        login: true,
        _count: { select: { teachingStreams: true } },
        curatedGroups: { select: { name: true }, orderBy: { name: 'asc' } },
      },
      orderBy: [{ fullName: 'asc' }],
    });

    return NextResponse.json({
      ok: true,
      changes,
      roster: roster.map((r) => ({
        role: r.role,
        fullName: r.fullName,
        login: r.login,
        streamsCount: r._count.teachingStreams,
        curatedGroups: r.curatedGroups.map((g) => g.name),
      })),
    });
  }

  const initialPassword = (body.initialPassword || 'Etec2026!').trim();
  if (initialPassword.length < 6) {
    return NextResponse.json({ error: 'Стартовый пароль должен быть не короче 6 символов' }, { status: 400 });
  }

  const mergedCount: string[] = [];
  const removedStubs: string[] = [];

  // 1. Merge known duplicate teacher/curator records
  for (const [dupLogin, targetLogin, preferredName] of MERGE_PAIRS) {
    const [dup, target] = await Promise.all([
      prisma.user.findUnique({ where: { login: dupLogin } }),
      prisma.user.findUnique({ where: { login: targetLogin } }),
    ]);
    if (dup && target) {
      await mergeUserInto(dup.id, target.id);
      if (preferredName && target.fullName !== preferredName) {
        await prisma.user.update({ where: { id: target.id }, data: { fullName: preferredName } });
      }
      mergedCount.push(`${dupLogin} -> ${targetLogin}`);
    } else if (dup && !target && dupLogin === 'merged_zigj0jnu') {
      // Find Ramazanov by name if already renamed from teacher1 -> ramazanov.e
      const ram = await prisma.user.findFirst({
        where: { fullName: { contains: 'Рамазанов' }, id: { not: dup.id } },
      });
      if (ram) {
        await mergeUserInto(dup.id, ram.id);
        mergedCount.push(`${dupLogin} -> ${ram.login}`);
      }
    }
  }

  // 2. Remove unused seeded fake demo teacher/curator stubs (only if 0 streams & 0 curated groups)
  for (const stubLogin of ['teacher2', 'curator']) {
    const stub = await prisma.user.findUnique({
      where: { login: stubLogin },
      include: {
        _count: { select: { teachingStreams: true, curatedGroups: true, substituteSchedules: true } },
      },
    });
    if (
      stub &&
      stub._count.teachingStreams === 0 &&
      stub._count.curatedGroups === 0 &&
      stub._count.substituteSchedules === 0
    ) {
      await mergeUserInto(stub.id, user.id);
      removedStubs.push(`${stubLogin} (${stub.fullName})`);
    }
  }

  // 3. Load all remaining staff (non-STUDENT, non-PARENT, non-ADMIN)
  const staff = await prisma.user.findMany({
    where: {
      role: { notIn: ['STUDENT', 'PARENT', 'ADMIN'] },
      isActive: true,
    },
    include: {
      curatedGroups: { select: { name: true }, orderBy: { name: 'asc' } },
      _count: { select: { teachingStreams: true } },
    },
    orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
  });

  // Collect all logins currently used by students/parents/admin so we never collide
  const reservedRows = await prisma.user.findMany({
    where: { role: { in: ['STUDENT', 'PARENT', 'ADMIN'] } },
    select: { login: true },
  });
  const usedLogins = new Set<string>(reservedRows.map((r) => r.login.toLowerCase()));

  const passwordHash = await hashPassword(initialPassword);
  const provisioned: Array<{
    id: string;
    role: string;
    fullName: string;
    oldLogin: string;
    login: string;
    initialPassword: string;
    streamsCount: number;
    schedulesCount: number;
    curatedGroups: string[];
  }> = [];

  // Two-pass login assignment: first clear old conflicting logins to temp if needed, then assign final clean logins
  const planned: Array<{
    u: (typeof staff)[number];
    newFullName: string;
    newLogin: string;
  }> = [];

  for (const u of staff) {
    let newFullName = cleanPersonName(u.fullName);
    let candidate = '';

    if (u.role === 'DIRECTOR') {
      newFullName = 'Боранғазы Қ.С.';
      candidate = 'borangazy.k';
    } else if (u.role === 'REGISTRAR') {
      candidate = 'registrar';
    } else if (u.role === 'DISPATCHER') {
      candidate = 'dispatcher';
    } else if (u.role === 'DEPT_HEAD') {
      candidate = 'depthead';
    } else {
      const { base, alt } = buildBaseLogin(newFullName);
      if (!usedLogins.has(base)) {
        candidate = base;
      } else if (!usedLogins.has(alt)) {
        candidate = alt;
      } else {
        let n = 2;
        while (usedLogins.has(`${base}${n}`)) n++;
        candidate = `${base}${n}`;
      }
    }

    usedLogins.add(candidate.toLowerCase());
    planned.push({ u, newFullName, newLogin: candidate });
  }

  // Pass A: move any colliding old logins out of the way temporarily
  const finalLoginSet = new Set(planned.map((p) => p.newLogin));
  for (const p of planned) {
    if (p.u.login !== p.newLogin && finalLoginSet.has(p.u.login)) {
      await prisma.user.update({
        where: { id: p.u.id },
        data: { login: `tmp_${p.u.id.slice(-8)}` },
      });
    }
  }

  // Pass B: apply final login, fullName, starter password, and mustChangePassword=true
  for (const p of planned) {
    const nextWidgetConfig = patchWidgetConfigJson(p.u.widgetConfigJson, {
      mustChangePassword: true,
    });
    await prisma.user.update({
      where: { id: p.u.id },
      data: {
        login: p.newLogin,
        fullName: p.newFullName,
        passwordHash,
        widgetConfigJson: nextWidgetConfig,
      },
    });

    provisioned.push({
      id: p.u.id,
      role: p.u.role,
      fullName: p.newFullName,
      oldLogin: p.u.login,
      login: p.newLogin,
      initialPassword,
      streamsCount: p.u._count.teachingStreams,
      schedulesCount: 0,
      curatedGroups: p.u.curatedGroups.map((g) => g.name),
    });
  }

  return NextResponse.json({
    ok: true,
    mergedCount,
    removedStubs,
    totalProvisioned: provisioned.length,
    initialPassword,
    accounts: provisioned,
  });
}
