import { FundingType, StudentStatus } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { compareKzRu } from '@/lib/kz-sort';
import { extractContingentMeta } from '@/lib/contingent-meta';
import { prisma } from '@/lib/prisma';
import { assignNewStudentToSmallestSubgroup } from '@/lib/subgroups-db';

const STUDENT_EDIT_ROLES = ['REGISTRAR', 'DEPT_HEAD', 'ADMIN'];

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'ADMIN', 'CURATOR'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const [departments, specialties, groups, students, curators] = await Promise.all([
    prisma.department.findMany({ orderBy: { code: 'asc' } }),
    prisma.specialty.findMany({
      include: { department: true },
      orderBy: { code: 'asc' },
    }),
    prisma.group.findMany({
      include: {
        specialty: true,
        curator: { select: { id: true, fullName: true } },
        _count: { select: { students: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.student.findMany({
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            iin: true,
            email: true,
            login: true,
            phone: true,
            widgetConfigJson: true,
          },
        },
        group: {
          include: {
            curator: { select: { id: true, fullName: true } },
          },
        },
        specialty: true,
        _count: { select: { orderItems: true } },
      },
      orderBy: { user: { fullName: 'asc' } },
    }),
    prisma.user.findMany({
      where: { role: { in: ['CURATOR', 'TEACHER'] }, isActive: true },
      select: { id: true, fullName: true, role: true },
      orderBy: { fullName: 'asc' },
    }),
  ]);

  const enrichedStudents = [...students]
    .sort((a, b) => compareKzRu(a.user.fullName, b.user.fullName))
    .map((s) => {
    const contingentMeta = extractContingentMeta(s.user.widgetConfigJson);
    return {
      ...s,
      user: {
        id: s.user.id,
        fullName: s.user.fullName,
        iin: s.user.iin,
        email: s.user.email,
        login: s.user.login,
        phone: s.user.phone,
      },
      contingentMeta,
    };
  });

  const activeStudents = enrichedStudents.filter((s) => s.status === 'ACTIVE');
  const archiveStudents = enrichedStudents.filter((s) => s.status !== 'ACTIVE');

  const byCategory: Record<string, number> = {};
  for (const s of activeStudents) {
    for (const c of s.contingentMeta?.specialCategories || []) {
      byCategory[c] = (byCategory[c] || 0) + 1;
    }
  }

  const thresholdSetting = await prisma.systemSetting.findUnique({
    where: { key: 'debt_block_threshold_kzt' },
  });
  const debtThreshold = Number(thresholdSetting?.value || 100000);

  const stats = {
    total: enrichedStudents.length,
    active: activeStudents.length,
    archiveTotal: archiveStudents.length,
    academicLeave: enrichedStudents.filter((s) => s.status === 'ACADEMIC_LEAVE').length,
    expelled: enrichedStudents.filter((s) => s.status === 'EXPELLED').length,
    graduated: enrichedStudents.filter((s) => s.status === 'GRADUATED').length,
    grantMb: activeStudents.filter((s) => s.fundingType === 'STATE_GRANT' && s.fundingSource !== 'RB').length,
    grantRb: activeStudents.filter((s) => s.fundingType === 'STATE_GRANT' && s.fundingSource === 'RB').length,
    paid: activeStudents.filter((s) => s.fundingType === 'PAID').length,
    debtors: activeStudents.filter((s) => s.tuitionDebt > debtThreshold).length,
    specialCount: activeStudents.filter(
      (s) => (s.contingentMeta?.specialCategories?.length || 0) > 0
    ).length,
    byCategory,
  };

  return NextResponse.json({
    role: user.role,
    canEdit: ['REGISTRAR', 'ADMIN'].includes(user.role),
    canEditStudents: STUDENT_EDIT_ROLES.includes(user.role),
    departments,
    specialties,
    groups,
    students: enrichedStudents,
    curators,
    stats,
  });
}

const actionSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('CREATE_DEPARTMENT'),
    code: z.string().min(2),
    nameRu: z.string().min(2),
    nameKk: z.string().min(2),
    nameEn: z.string().min(2),
  }),
  z.object({
    kind: z.literal('CREATE_SPECIALTY'),
    departmentId: z.string().min(1),
    code: z.string().min(4),
    nameRu: z.string().min(2),
    nameKk: z.string().min(2),
    nameEn: z.string().min(2),
    qualificationRu: z.string().min(2),
    qualificationKk: z.string().min(2),
    qualificationEn: z.string().min(2),
  }),
  z.object({
    kind: z.literal('CREATE_GROUP'),
    specialtyId: z.string().min(1),
    name: z.string().min(2),
    course: z.number().int().min(1).max(4),
    admissionYear: z.number().int().min(2020).max(2030),
    language: z.enum(['ru', 'kk', 'en']),
    curatorId: z.string().optional(),
  }),
  z.object({
    kind: z.literal('CREATE_STUDENT'),
    iin: z.string().regex(/^\d{12}$/),
    fullName: z.string().min(3),
    email: z.string().email(),
    login: z.string().min(3),
    groupId: z.string().min(1),
    subgroup: z.number().int().min(1).max(2).default(1),
    fundingType: z.enum(['STATE_GRANT', 'PAID']).default('STATE_GRANT'),
    restoreIfArchived: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('SET_SUBGROUP'),
    studentId: z.string().min(1),
    subgroup: z.number().int().min(1).max(2),
  }),
]);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const parsed = actionSchema.parse(await req.json());

    if (parsed.kind === 'SET_SUBGROUP') {
      if (!STUDENT_EDIT_ROLES.includes(user.role)) {
        return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
      }
      const updated = await prisma.student.update({
        where: { id: parsed.studentId },
        data: { subgroup: parsed.subgroup },
      });
      return NextResponse.json({ student: updated });
    }

    if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }

    if (parsed.kind === 'CREATE_DEPARTMENT') {
      const { kind: _k, ...deptData } = parsed;
      const dept = await prisma.department.create({ data: deptData });
      return NextResponse.json({ department: dept }, { status: 201 });
    }

    if (parsed.kind === 'CREATE_SPECIALTY') {
      const { kind: _k, ...data } = parsed;
      const spec = await prisma.specialty.create({ data });
      return NextResponse.json({ specialty: spec }, { status: 201 });
    }

    if (parsed.kind === 'CREATE_GROUP') {
      const { kind: _k, curatorId, ...rest } = parsed;
      const group = await prisma.group.create({
        data: { ...rest, curatorId: curatorId || null },
      });
      return NextResponse.json({ group }, { status: 201 });
    }

    // CREATE_STUDENT
    const group = await prisma.group.findUnique({ where: { id: parsed.groupId } });
    if (!group) {
      return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });
    }

    const cleanLogin = parsed.login.trim().toLowerCase();
    const cleanEmail = parsed.email.trim().toLowerCase();
    const cleanName = parsed.fullName.trim();

    const existingByIin = await prisma.user.findUnique({
      where: { iin: parsed.iin },
      include: {
        studentProfile: {
          include: { group: { select: { name: true } } },
        },
      },
    });

    if (existingByIin) {
      const sp = existingByIin.studentProfile;
      if (sp && sp.status !== 'ACTIVE') {
        const statusRu =
          sp.status === 'EXPELLED'
            ? 'Отчислен (Архив)'
            : sp.status === 'ACADEMIC_LEAVE'
            ? 'Академический отпуск'
            : 'Выпускник (Архив)';

        if (parsed.restoreIfArchived) {
          const [loginConflict, emailConflict] = await Promise.all([
            prisma.user.findFirst({
              where: { login: cleanLogin, id: { not: existingByIin.id } },
              select: { id: true },
            }),
            prisma.user.findFirst({
              where: { email: cleanEmail, id: { not: existingByIin.id } },
              select: { id: true },
            }),
          ]);

          const restored = await prisma.$transaction(async (tx) => {
            await tx.user.update({
              where: { id: existingByIin.id },
              data: {
                fullName: cleanName,
                isActive: true,
                preferredLocale: group.language,
                ...(!loginConflict ? { login: cleanLogin } : {}),
                ...(!emailConflict ? { email: cleanEmail } : {}),
              },
            });
            return tx.student.update({
              where: { id: sp.id },
              data: {
                groupId: group.id,
                specialtyId: group.specialtyId,
                course: group.course,
                subgroup: parsed.subgroup,
                fundingType: parsed.fundingType,
                fundingSource: parsed.fundingType === 'PAID' ? 'PAID' : 'MB',
                status: 'ACTIVE',
              },
            });
          });

          return NextResponse.json(
            {
              restored: true,
              student: restored,
              message: `Студент ${cleanName} восстановлен из архива и зачислен в группу ${group.name}.`,
            },
            { status: 200 }
          );
        }

        return NextResponse.json(
          {
            error: `Студент с ИИН ${parsed.iin} уже есть в базе в архиве: «${existingByIin.fullName}» (группа ${sp.group.name}, статус: ${statusRu}). Вы можете восстановить его и зачислить в группу ${group.name}.`,
            canRestore: true,
            existingStudent: {
              id: sp.id,
              fullName: existingByIin.fullName,
              iin: existingByIin.iin,
              groupName: sp.group.name,
              status: sp.status,
              statusLabel: statusRu,
            },
          },
          { status: 409 }
        );
      }

      return NextResponse.json(
        {
          error: sp
            ? `Студент с ИИН ${parsed.iin} уже числится в активном контингенте: «${existingByIin.fullName}» (группа ${sp.group.name}). Измените его группу через редактирование в списке студентов или приказ.`
            : `Пользователь с ИИН ${parsed.iin} уже зарегистрирован в системе (${existingByIin.fullName}, роль: ${existingByIin.role}).`,
        },
        { status: 409 }
      );
    }

    const [dupLogin, dupEmail] = await Promise.all([
      prisma.user.findUnique({ where: { login: cleanLogin }, select: { fullName: true } }),
      prisma.user.findUnique({ where: { email: cleanEmail }, select: { fullName: true } }),
    ]);
    if (dupLogin) {
      return NextResponse.json(
        { error: `Логин «${cleanLogin}» уже занят (${dupLogin.fullName}). Укажите другой логин.` },
        { status: 409 }
      );
    }
    if (dupEmail) {
      return NextResponse.json(
        { error: `Email «${cleanEmail}» уже занят (${dupEmail.fullName}). Укажите другой email.` },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword('Etec2026!');
    const created = await prisma.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          iin: parsed.iin,
          login: cleanLogin,
          email: cleanEmail,
          passwordHash,
          role: 'STUDENT',
          fullName: cleanName,
          preferredLocale: group.language,
        },
      });

      const st = await tx.student.create({
        data: {
          userId: u.id,
          groupId: group.id,
          specialtyId: group.specialtyId,
          course: group.course,
          subgroup: parsed.subgroup,
          fundingType: parsed.fundingType,
          fundingSource: parsed.fundingType === 'PAID' ? 'PAID' : 'MB',
          admissionYear: group.admissionYear,
          status: 'ACTIVE',
        },
      });
      return st;
    });

    // Б-28: automatically place newly added student into the smaller subgroup without reshuffling existing students
    const assignedSubgroup = await assignNewStudentToSmallestSubgroup({
      studentId: created.id,
      groupId: group.id,
      actorId: user.id,
    });

    return NextResponse.json({ student: { ...created, subgroup: assignedSubgroup } }, { status: 201 });
  } catch (err) {
    console.error('[Registrar POST]', err);
    return NextResponse.json(
      { error: 'Ошибка создания записи (проверьте уникальность ИИН/логина/кода)' },
      { status: 400 }
    );
  }
}

const updateStudentSchema = z.object({
  studentId: z.string().min(1),
  fullName: z.string().trim().min(3, 'ФИО должно содержать минимум 3 символа'),
  iin: z.string().trim().regex(/^\d{12}$/, 'ИИН должен состоять ровно из 12 цифр'),
  phone: z.string().trim().nullable().optional(),
  email: z.string().trim().email('Некорректный формат email'),
  groupId: z.string().min(1),
  confirmGroupCorrection: z.boolean().optional(),
  course: z.number().int().min(1).max(4),
  subgroup: z.number().int().min(1).max(2),
  studyLanguage: z.enum(['ru', 'kk', 'en']).default('ru'),
  fundingType: z.enum(['STATE_GRANT', 'PAID']),
  fundingSource: z.enum(['MB', 'RB', 'PAID']),
  isDualEducation: z.boolean().default(false),
  scholarshipAssigned: z.boolean().default(false),
  scholarshipAmount: z.number().min(0).max(500000).default(0),
  tuitionFee: z.number().min(0).max(10000000).default(0),
  tuitionPaid: z.number().min(0).max(10000000).default(0),
  tuitionDebt: z.number().min(0).max(10000000).default(0),
  status: z.enum(['ACTIVE', 'ACADEMIC_LEAVE', 'EXPELLED', 'GRADUATED']),
  academicLeaveReason: z.string().trim().nullable().optional(),
  correctionNote: z.string().trim().max(300).optional(),
});

/**
 * Edit Student profile card — allowed for REGISTRAR, DEPT_HEAD, and ADMIN.
 * Changing group requires explicit confirmation (`confirmGroupCorrection: true`) that
 * this is a data-entry error correction rather than an official transfer (which belongs in /orders).
 */
export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!STUDENT_EDIT_ROLES.includes(user.role)) {
    return NextResponse.json(
      { error: 'Редактировать данные студентов может только Офис-регистратор или Зав. отделением' },
      { status: 403 }
    );
  }

  try {
    const parsed = updateStudentSchema.parse(await req.json());

    const existing = await prisma.student.findUnique({
      where: { id: parsed.studentId },
      include: {
        user: true,
        group: true,
      },
    });
    if (!existing) {
      return NextResponse.json({ error: 'Студент не найден' }, { status: 404 });
    }

    const groupChanged = existing.groupId !== parsed.groupId;
    if (groupChanged && !parsed.confirmGroupCorrection) {
      return NextResponse.json(
        {
          error:
            'Для смены группы подтвердите, что это исправление ошибки (для официального перевода оформляется приказ в разделе «Приказы»).',
          code: 'GROUP_CORRECTION_CONFIRM_REQUIRED',
        },
        { status: 400 }
      );
    }

    const targetGroup = await prisma.group.findUnique({
      where: { id: parsed.groupId },
      include: { specialty: true },
    });
    if (!targetGroup) {
      return NextResponse.json({ error: 'Выбранная группа не найдена' }, { status: 404 });
    }

    // Verify IIN / email uniqueness against other users
    const normalizedEmail = parsed.email.toLowerCase();
    if (parsed.iin !== existing.user.iin) {
      const iinConflict = await prisma.user.findUnique({ where: { iin: parsed.iin } });
      if (iinConflict && iinConflict.id !== existing.userId) {
        return NextResponse.json(
          { error: `ИИН ${parsed.iin} уже принадлежит другому пользователю (${iinConflict.fullName})` },
          { status: 409 }
        );
      }
    }
    if (normalizedEmail !== existing.user.email.toLowerCase()) {
      const emailConflict = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (emailConflict && emailConflict.id !== existing.userId) {
        return NextResponse.json(
          { error: `Email ${normalizedEmail} уже используется другим пользователем` },
          { status: 409 }
        );
      }
    }

    const finalFundingSource =
      parsed.fundingType === 'PAID'
        ? 'PAID'
        : parsed.fundingSource === 'RB'
        ? 'RB'
        : 'MB';

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: existing.userId },
        data: {
          fullName: parsed.fullName,
          iin: parsed.iin,
          email: normalizedEmail,
          phone: parsed.phone || null,
          preferredLocale: parsed.studyLanguage,
        },
      });

      await tx.student.update({
        where: { id: existing.id },
        data: {
          groupId: targetGroup.id,
          specialtyId: targetGroup.specialtyId,
          course: parsed.course,
          subgroup: parsed.subgroup,
          studyLanguage: parsed.studyLanguage,
          fundingType: parsed.fundingType as FundingType,
          fundingSource: finalFundingSource,
          isDualEducation: parsed.isDualEducation,
          scholarshipAssigned:
            parsed.fundingType === 'STATE_GRANT' ? parsed.scholarshipAssigned : false,
          scholarshipAmount:
            parsed.fundingType === 'STATE_GRANT' && parsed.scholarshipAssigned
              ? parsed.scholarshipAmount
              : 0,
          tuitionFee: parsed.fundingType === 'PAID' ? parsed.tuitionFee : 0,
          tuitionPaid: parsed.fundingType === 'PAID' ? parsed.tuitionPaid : 0,
          tuitionDebt: parsed.fundingType === 'PAID' ? parsed.tuitionDebt : 0,
          status: parsed.status as StudentStatus,
          academicLeaveReason:
            parsed.status === 'ACADEMIC_LEAVE' ? parsed.academicLeaveReason || null : null,
        },
      });

      await tx.auditLog.create({
        data: {
          entityType: 'STUDENT',
          entityId: existing.id,
          action: groupChanged ? 'STUDENT_GROUP_CORRECTED' : 'STUDENT_UPDATED',
          oldValueJson: {
            fullName: existing.user.fullName,
            iin: existing.user.iin,
            groupName: existing.group.name,
            course: existing.course,
            subgroup: existing.subgroup,
            fundingType: existing.fundingType,
            fundingSource: existing.fundingSource,
            status: existing.status,
          },
          newValueJson: {
            fullName: parsed.fullName,
            iin: parsed.iin,
            groupName: targetGroup.name,
            course: parsed.course,
            subgroup: parsed.subgroup,
            fundingType: parsed.fundingType,
            fundingSource: finalFundingSource,
            status: parsed.status,
          },
          actorId: user.id,
          reason:
            parsed.correctionNote ||
            (groupChanged
              ? `Исправление ошибки: смена группы ${existing.group.name} → ${targetGroup.name} (без приказа)`
              : 'Редактирование карточки студента'),
        },
      });
    });

    return NextResponse.json({
      ok: true,
      groupChanged,
      previousGroupName: existing.group.name,
      newGroupName: targetGroup.name,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || 'Проверьте корректность данных студента' },
        { status: 400 }
      );
    }
    console.error('[Registrar PATCH]', err);
    return NextResponse.json(
      { error: 'Ошибка сохранения карточки студента' },
      { status: 400 }
    );
  }
}
