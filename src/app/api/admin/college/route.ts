import crypto from 'node:crypto';
import { ControlForm, UserRole } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';

const TRANSLIT_MAP: Record<string, string> = {
  а: 'a', ә: 'a', б: 'b', в: 'v', г: 'g', ғ: 'g', д: 'd', е: 'e', ё: 'e',
  ж: 'zh', з: 'z', и: 'i', і: 'i', й: 'y', к: 'k', қ: 'k', л: 'l', м: 'm',
  н: 'n', ң: 'n', о: 'o', ө: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
  ұ: 'u', ү: 'u', ф: 'f', х: 'h', һ: 'h', ц: 'ts', ч: 'ch', ш: 'sh',
  щ: 'sh', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

function translit(input: string): string {
  return input
    .toLowerCase()
    .split('')
    .map((ch) => TRANSLIT_MAP[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]/g, '');
}

function suggestLoginFromFullName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  const last = translit(parts[0] || 'teacher');
  const firstInitial = parts[1] ? translit(parts[1]).slice(0, 1) : 't';
  return `${last || 'teacher'}.${firstInitial || 't'}`;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const [teachers, groups, subjectsRaw, streamsRaw] = await Promise.all([
    prisma.user.findMany({
      where: {
        role: { in: ['TEACHER', 'CURATOR', 'DEPT_HEAD', 'DISPATCHER', 'REGISTRAR'] },
      },
      select: {
        id: true,
        fullName: true,
        login: true,
        email: true,
        phone: true,
        role: true,
        isActive: true,
        curatedGroups: { select: { id: true, name: true } },
        _count: { select: { teachingStreams: true } },
      },
      orderBy: { fullName: 'asc' },
    }),
    prisma.group.findMany({
      include: {
        specialty: { select: { id: true, code: true, nameRu: true, departmentId: true } },
        _count: { select: { students: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.subject.findMany({
      include: {
        _count: { select: { streams: true } },
      },
      orderBy: { nameRu: 'asc' },
    }),
    prisma.stream.findMany({
      include: {
        subject: { select: { id: true, code: true, nameRu: true, nameKk: true, hoursTotal: true, controlForm: true } },
        group: { select: { id: true, name: true, course: true, language: true } },
        teacher: { select: { id: true, fullName: true, login: true } },
        _count: { select: { statements: true, grades: true, schedules: true } },
      },
      orderBy: [{ group: { name: 'asc' } }, { subject: { nameRu: 'asc' } }],
    }),
  ]);

  const subjects = subjectsRaw.map((s) => ({
    ...s,
    displayName: cleanSubjectDisplayName(s.nameRu),
  }));

  const streams = streamsRaw.map((st) => ({
    ...st,
    subject: {
      ...st.subject,
      displayName: cleanSubjectDisplayName(st.subject.nameRu),
    },
  }));

  return NextResponse.json({
    teachers,
    groups: groups.map((g) => ({
      id: g.id,
      name: g.name,
      course: g.course,
      language: g.language,
      activeStudents: g._count.students,
      isCommercial: /^[КK]/i.test(g.name.trim()),
      allowPeSubgroups: !/^[КK]/i.test(g.name.trim()) && g._count.students >= 20,
      departmentId: g.specialty.departmentId,
    })),
    subjects,
    streams,
  });
}

const collegeActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('ADD_TEACHER'),
    fullName: z.string().trim().min(3, 'Введите ФИО преподавателя'),
    login: z.string().trim().optional(),
    email: z.string().trim().optional(),
    phone: z.string().trim().optional(),
    iin: z.string().trim().optional(),
    role: z.enum(['TEACHER', 'DEPT_HEAD', 'DISPATCHER', 'REGISTRAR']).default('TEACHER'),
    password: z.string().min(6).default('Etec2026!'),
  }),
  z.object({
    action: z.literal('ASSIGN_STREAM'),
    teacherId: z.string().min(1, 'Выберите преподавателя'),
    groupId: z.string().min(1, 'Выберите группу'),
    subjectId: z.string().optional(),
    newSubjectName: z.string().trim().optional(),
    newSubjectNameKk: z.string().trim().optional(),
    hoursTotal: z.number().int().min(1).max(1000).default(72),
    controlForm: z.enum(['EXAM', 'DIFF_CREDIT', 'PRACTICE']).default('DIFF_CREDIT'),
    subgroup: z.number().int().min(0).max(2).default(0),
    semester: z.number().int().min(1).max(2).default(1),
    academicYear: z.string().regex(/^\d{4}-\d{4}$/).default('2026-2027'),
  }),
  z.object({
    action: z.literal('UPDATE_STREAM'),
    streamId: z.string().min(1),
    teacherId: z.string().min(1).optional(),
    groupId: z.string().min(1).optional(),
    subgroup: z.number().int().min(0).max(2).optional(),
    semester: z.number().int().min(1).max(2).optional(),
    academicYear: z.string().regex(/^\d{4}-\d{4}$/).optional(),
    subjectNameRu: z.string().trim().min(2).optional(),
    subjectNameKk: z.string().trim().min(2).optional(),
  }),
  z.object({
    action: z.literal('DELETE_STREAM'),
    streamId: z.string().min(1),
    force: z.boolean().default(false),
  }),
  z.object({
    action: z.literal('CREATE_SUBJECT'),
    nameRu: z.string().trim().min(2, 'Введите название предмета'),
    nameKk: z.string().trim().optional(),
    hoursTotal: z.number().int().min(1).max(1000).default(72),
    credits: z.number().int().min(1).max(30).default(3),
    controlForm: z.enum(['EXAM', 'DIFF_CREDIT', 'PRACTICE']).default('DIFF_CREDIT'),
  }),
  z.object({
    action: z.literal('UPDATE_SUBJECT'),
    subjectId: z.string().min(1),
    nameRu: z.string().trim().min(2, 'Введите название предмета'),
    nameKk: z.string().trim().optional(),
    hoursTotal: z.number().int().min(1).max(1000).optional(),
    controlForm: z.enum(['EXAM', 'DIFF_CREDIT', 'PRACTICE']).optional(),
  }),
  z.object({
    action: z.literal('DELETE_SUBJECT'),
    subjectId: z.string().min(1),
    force: z.boolean().default(false),
  }),
]);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const parsed = collegeActionSchema.parse(await req.json());

    if (parsed.action === 'ADD_TEACHER') {
      let baseLogin = (parsed.login || '').trim().toLowerCase() || suggestLoginFromFullName(parsed.fullName);
      let candidateLogin = baseLogin;
      let suffix = 1;
      while (await prisma.user.findUnique({ where: { login: candidateLogin }, select: { id: true } })) {
        suffix++;
        candidateLogin = `${baseLogin}${suffix}`;
      }

      const rawIin = (parsed.iin || '').replace(/\D/g, '');
      let finalIin = rawIin.length === 12 ? rawIin : '';
      if (!finalIin) {
        for (let attempt = 0; attempt < 10; attempt++) {
          const rnd = `88${String(parseInt(crypto.randomBytes(5).toString('hex'), 16) % 10000000000).padStart(10, '0')}`;
          const exists = await prisma.user.findUnique({ where: { iin: rnd }, select: { id: true } });
          if (!exists) {
            finalIin = rnd;
            break;
          }
        }
      }

      let finalEmail = (parsed.email || '').trim().toLowerCase() || `${candidateLogin}@etec.edu.kz`;
      if (await prisma.user.findUnique({ where: { email: finalEmail }, select: { id: true } })) {
        finalEmail = `${candidateLogin}.${crypto.randomBytes(2).toString('hex')}@etec.edu.kz`;
      }

      const passwordHash = await hashPassword(parsed.password);
      const created = await prisma.user.create({
        data: {
          iin: finalIin,
          login: candidateLogin,
          email: finalEmail,
          phone: parsed.phone || null,
          fullName: parsed.fullName,
          role: parsed.role as UserRole,
          passwordHash,
          isActive: true,
          widgetConfigJson: { mustChangePassword: true },
        },
        select: { id: true, fullName: true, login: true, email: true, role: true },
      });

      return NextResponse.json(
        {
          ok: true,
          teacher: created,
          initialPassword: parsed.password,
          message: `Преподаватель ${created.fullName} добавлен. Логин: ${created.login}, стартовый пароль: ${parsed.password}.`,
        },
        { status: 201 }
      );
    }

    if (parsed.action === 'ASSIGN_STREAM') {
      const [teacher, group] = await Promise.all([
        prisma.user.findUnique({ where: { id: parsed.teacherId }, select: { id: true, fullName: true } }),
        prisma.group.findUnique({
          where: { id: parsed.groupId },
          include: {
            specialty: { select: { departmentId: true } },
            _count: { select: { students: { where: { status: 'ACTIVE' } } } },
          },
        }),
      ]);
      if (!teacher) return NextResponse.json({ error: 'Преподаватель не найден' }, { status: 404 });
      if (!group) return NextResponse.json({ error: 'Группа не найдена' }, { status: 404 });

      let targetSubjectId = parsed.subjectId || '';
      let targetSubjectName = '';

      if (!targetSubjectId) {
        const newName = (parsed.newSubjectName || '').trim();
        if (newName.length < 2) {
          return NextResponse.json(
            { error: 'Выберите существующий предмет или введите название нового предмета' },
            { status: 400 }
          );
        }
        const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
        const subj = await prisma.subject.create({
          data: {
            departmentId: group.specialty.departmentId,
            code: `ADM-${rand}`,
            nameRu: newName,
            nameKk: (parsed.newSubjectNameKk || '').trim() || newName,
            nameEn: newName,
            hoursTotal: parsed.hoursTotal,
            credits: Math.max(1, Math.round(parsed.hoursTotal / 24)),
            controlForm: parsed.controlForm as ControlForm,
          },
        });
        targetSubjectId = subj.id;
        targetSubjectName = subj.nameRu;
      } else {
        const existingSubj = await prisma.subject.findUnique({
          where: { id: targetSubjectId },
          select: { id: true, nameRu: true },
        });
        if (!existingSubj) {
          return NextResponse.json({ error: 'Выбранный предмет не найден' }, { status: 404 });
        }
        targetSubjectName = existingSubj.nameRu;
      }

      // Enforce PE subgroup rule automatically
      const isCommercial = /^[КK]/i.test(group.name.trim());
      const allowSubgroups = !isCommercial && group._count.students >= 20;
      const effectiveSubgroup = allowSubgroups ? parsed.subgroup : 0;

      const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
      const streamCode = `ADM-${group.name.replace(/\s+/g, '')}-${rand}`;
      const stream = await prisma.stream.create({
        data: {
          code: streamCode,
          subjectId: targetSubjectId,
          groupId: group.id,
          teacherId: teacher.id,
          subgroup: effectiveSubgroup,
          semester: parsed.semester,
          academicYear: parsed.academicYear,
        },
      });

      const subNote =
        parsed.subgroup > 0 && effectiveSubgroup === 0
          ? ' (подгруппа сброшена на всю группу по правилу: коммерческая или < 20 студ.)'
          : '';

      return NextResponse.json(
        {
          ok: true,
          streamId: stream.id,
          message: `Предмет «${targetSubjectName}» назначен преподавателю ${teacher.fullName} для группы ${group.name}${subNote}.`,
        },
        { status: 201 }
      );
    }

    if (parsed.action === 'UPDATE_STREAM') {
      const stream = await prisma.stream.findUnique({
        where: { id: parsed.streamId },
        include: { subject: true },
      });
      if (!stream) return NextResponse.json({ error: 'Поток не найден' }, { status: 404 });

      await prisma.$transaction(async (tx) => {
        if (parsed.subjectNameRu || parsed.subjectNameKk) {
          const refs = await tx.stream.count({ where: { subjectId: stream.subjectId } });
          if (refs <= 1) {
            await tx.subject.update({
              where: { id: stream.subjectId },
              data: {
                ...(parsed.subjectNameRu ? { nameRu: parsed.subjectNameRu } : {}),
                ...(parsed.subjectNameKk
                  ? { nameKk: parsed.subjectNameKk }
                  : parsed.subjectNameRu
                  ? { nameKk: parsed.subjectNameRu }
                  : {}),
              },
            });
          } else {
            const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
            const cloned = await tx.subject.create({
              data: {
                departmentId: stream.subject.departmentId,
                code: `ADM-ED-${rand}`,
                nameRu: parsed.subjectNameRu || stream.subject.nameRu,
                nameKk: parsed.subjectNameKk || parsed.subjectNameRu || stream.subject.nameKk,
                nameEn: parsed.subjectNameRu || stream.subject.nameEn,
                credits: stream.subject.credits,
                hoursTotal: stream.subject.hoursTotal,
                controlForm: stream.subject.controlForm,
              },
            });
            await tx.stream.update({
              where: { id: stream.id },
              data: { subjectId: cloned.id },
            });
          }
        }

        const updates: Record<string, unknown> = {};
        if (parsed.teacherId) updates.teacherId = parsed.teacherId;
        if (parsed.groupId) updates.groupId = parsed.groupId;
        if (parsed.subgroup !== undefined) updates.subgroup = parsed.subgroup;
        if (parsed.semester !== undefined) updates.semester = parsed.semester;
        if (parsed.academicYear) updates.academicYear = parsed.academicYear;
        if (Object.keys(updates).length > 0) {
          await tx.stream.update({ where: { id: stream.id }, data: updates });
        }
      });

      return NextResponse.json({ ok: true, message: 'Поток и предмет успешно обновлены.' });
    }

    if (parsed.action === 'DELETE_STREAM') {
      const stream = await prisma.stream.findUnique({
        where: { id: parsed.streamId },
        include: {
          subject: { select: { nameRu: true } },
          group: { select: { name: true } },
          _count: { select: { statements: true, grades: true } },
        },
      });
      if (!stream) return NextResponse.json({ error: 'Поток не найден' }, { status: 404 });

      if (!parsed.force && (stream._count.statements > 0 || stream._count.grades > 0)) {
        return NextResponse.json(
          {
            error: `У потока «${stream.subject.nameRu}» (${stream.group.name}) уже есть ведомостей: ${stream._count.statements}, оценок в журнале: ${stream._count.grades}. Подтвердите принудительное удаление.`,
            requiresForce: true,
          },
          { status: 409 }
        );
      }

      await prisma.stream.delete({ where: { id: stream.id } });
      return NextResponse.json({
        ok: true,
        message: `Поток «${stream.subject.nameRu}» (${stream.group.name}) удалён.`,
      });
    }

    if (parsed.action === 'CREATE_SUBJECT') {
      const firstDept = await prisma.department.findFirst({ select: { id: true } });
      const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
      const subj = await prisma.subject.create({
        data: {
          departmentId: firstDept?.id || null,
          code: `SUBJ-${rand}`,
          nameRu: parsed.nameRu,
          nameKk: (parsed.nameKk || '').trim() || parsed.nameRu,
          nameEn: parsed.nameRu,
          hoursTotal: parsed.hoursTotal,
          credits: parsed.credits,
          controlForm: parsed.controlForm as ControlForm,
        },
      });
      return NextResponse.json(
        { ok: true, subject: subj, message: `Предмет «${subj.nameRu}» добавлен в справочник.` },
        { status: 201 }
      );
    }

    if (parsed.action === 'UPDATE_SUBJECT') {
      const updated = await prisma.subject.update({
        where: { id: parsed.subjectId },
        data: {
          nameRu: parsed.nameRu,
          ...(parsed.nameKk ? { nameKk: parsed.nameKk } : {}),
          ...(parsed.hoursTotal !== undefined ? { hoursTotal: parsed.hoursTotal } : {}),
          ...(parsed.controlForm ? { controlForm: parsed.controlForm as ControlForm } : {}),
        },
      });
      return NextResponse.json({
        ok: true,
        subject: updated,
        message: `Предмет обновлён: «${updated.nameRu}».`,
      });
    }

    if (parsed.action === 'DELETE_SUBJECT') {
      const subj = await prisma.subject.findUnique({
        where: { id: parsed.subjectId },
        include: { _count: { select: { streams: true } } },
      });
      if (!subj) return NextResponse.json({ error: 'Предмет не найден' }, { status: 404 });
      if (!parsed.force && subj._count.streams > 0) {
        return NextResponse.json(
          {
            error: `Предмет «${subj.nameRu}» используется в ${subj._count.streams} учебных потоках. Сначала уберите его у преподавателей или подтвердите принудительное удаление.`,
            requiresForce: true,
          },
          { status: 409 }
        );
      }
      await prisma.$transaction(async (tx) => {
        await tx.stream.deleteMany({ where: { subjectId: subj.id } });
        await tx.rupItem.deleteMany({ where: { subjectId: subj.id } });
        await tx.subject.delete({ where: { id: subj.id } });
      });
      return NextResponse.json({
        ok: true,
        message: `Предмет «${subj.nameRu}» удалён из справочника.`,
      });
    }

    return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json(
        { error: err.issues[0]?.message || 'Проверьте заполненные поля' },
        { status: 400 }
      );
    }
    console.error('[Admin College POST]', err);
    return NextResponse.json({ error: 'Ошибка управления колледжем' }, { status: 400 });
  }
}
