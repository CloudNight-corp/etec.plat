import crypto from 'crypto';
import { ControlForm, PracticeKind } from '@prisma/client';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { compareKzRu } from '@/lib/kz-sort';
import {
  formatPracticeControlLabel,
  formatPracticeDateRange,
  formatPracticeDisplayTitle,
  isMixedPracticeControl,
  mapPracticeControlToForm,
  normalizeGroupLookupKey,
  parsePracticesWorkbookBuffer,
} from '@/lib/practices';
import { prisma } from '@/lib/prisma';

function canViewAllPractices(role: string) {
  return ['ADMIN', 'REGISTRAR', 'DEPT_HEAD', 'DIRECTOR', 'DISPATCHER'].includes(role);
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const groupIdFilter = searchParams.get('groupId') || '';
  const semesterFilter = searchParams.get('semester') || '';
  const kindFilter = searchParams.get('kind') || '';

  const where: Record<string, unknown> = {};
  if (groupIdFilter) where.groupId = groupIdFilter;
  if (semesterFilter === '1' || semesterFilter === '2') where.semester = Number(semesterFilter);
  if (kindFilter === 'PRODUCTION' || kindFilter === 'EDUCATIONAL') where.kind = kindFilter;

  if (user.role === 'TEACHER' || user.role === 'CURATOR') {
    where.teacherId = user.id;
  } else if (user.role === 'STUDENT' && user.studentProfile) {
    where.groupId = user.studentProfile.groupId;
  } else if (!canViewAllPractices(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const [practices, groups, teachers] = await Promise.all([
    prisma.practiceRecord.findMany({
      where,
      include: {
        group: { select: { id: true, name: true, course: true, language: true } },
        teacher: { select: { id: true, fullName: true } },
        outcomes: { orderBy: { roCode: 'asc' } },
        stream: {
          select: {
            id: true,
            code: true,
            statements: { select: { id: true, number: true, type: true, status: true } },
            _count: { select: { grades: true } },
          },
        },
      },
      orderBy: [{ group: { name: 'asc' } }, { semester: 'asc' }, { moduleNum: 'asc' }],
    }),
    canViewAllPractices(user.role)
      ? prisma.group.findMany({
          select: { id: true, name: true, course: true, language: true },
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
    user.role === 'ADMIN'
      ? prisma.user.findMany({
          where: {
            isActive: true,
            role: { in: ['TEACHER', 'CURATOR', 'DISPATCHER', 'DEPT_HEAD', 'REGISTRAR'] },
          },
          select: { id: true, fullName: true },
          orderBy: { fullName: 'asc' },
        })
      : Promise.resolve([]),
  ]);

  const formatted = practices.map((p) => {
    const lang = (p.group.language || 'ru') as 'kk' | 'ru';
    const disp = formatPracticeDisplayTitle({
      titleKk: p.titleKk,
      titleRu: p.titleRu,
      moduleNum: p.moduleNum,
      kind: p.kind,
      roCodesText: p.roCodesText,
      groupLanguage: lang,
    });
    const dateRange = formatPracticeDateRange({
      startDate: p.startDate,
      endDate: p.endDate,
      dateAccuracy: p.dateAccuracy,
    });
    const mixedControl = isMixedPracticeControl(p.controlRaw);

    return {
      id: p.id,
      code: p.code,
      kind: p.kind,
      academicYear: p.academicYear,
      semester: p.semester,
      rupSemester: p.rupSemester,
      course: p.course,
      groupId: p.groupId,
      groupName: p.group.name,
      groupLanguage: lang,
      moduleNum: p.moduleNum,
      moduleCode: disp.moduleCode,
      moduleTitleRu: p.moduleTitleRu,
      moduleTitleKk: p.moduleTitleKk,
      title: disp.title,
      titleRu: p.titleRu,
      titleKk: p.titleKk,
      roCodesText: p.roCodesText,
      roLabel: disp.roLabel,
      hoursTotal: p.hoursTotal,
      hoursManual: p.hoursManual,
      checkHoursFlag: p.checkHoursFlag,
      controlRaw: p.controlRaw,
      controlLabel: formatPracticeControlLabel(p.controlRaw, lang),
      isMixedControl: mixedControl,
      startDate: p.startDate,
      endDate: p.endDate,
      dateAccuracy: p.dateAccuracy,
      dateRange,
      note: p.note,
      teacherId: p.teacherId,
      teacherName: p.teacher?.fullName || null,
      streamId: p.streamId,
      importBatchId: p.importBatchId,
      statements: p.stream?.statements || [],
      gradesCount: p.stream?._count.grades || 0,
      outcomes: p.outcomes,
    };
  });

  formatted.sort((a, b) => {
    const g = compareKzRu(a.groupName, b.groupName);
    if (g !== 0) return g;
    if (a.semester !== b.semester) return a.semester - b.semester;
    if (a.kind !== b.kind) return a.kind === 'PRODUCTION' ? -1 : 1;
    return a.moduleNum - b.moduleNum;
  });

  const production = formatted.filter((p) => p.kind === 'PRODUCTION');
  const educational = formatted.filter((p) => p.kind === 'EDUCATIONAL');
  const batches = Array.from(
    new Set(formatted.map((p) => p.importBatchId).filter((x): x is string => Boolean(x)))
  );

  return NextResponse.json({
    role: user.role,
    canManage: user.role === 'ADMIN',
    practices: formatted,
    groups: groups.sort((a, b) => compareKzRu(a.name, b.name)),
    teachers: teachers.sort((a, b) => compareKzRu(a.fullName, b.fullName)),
    batches,
    stats: {
      total: formatted.length,
      productionCount: production.length,
      educationalCount: educational.length,
      productionHoursSum: production.reduce((acc, p) => acc + p.hoursTotal, 0),
      sem1ProductionCount: production.filter((p) => p.semester === 1).length,
      sem2ProductionCount: production.filter((p) => p.semester === 2).length,
      assignedCount: formatted.filter((p) => Boolean(p.teacherId)).length,
      unassignedCount: formatted.filter((p) => !p.teacherId).length,
      mixedControlCount: formatted.filter((p) => p.isMixedControl).length,
      unspecifiedControlCount: formatted.filter((p) => !p.controlRaw).length,
      checkHoursCount: formatted.filter((p) => p.checkHoursFlag).length,
    },
  });
}

const jsonActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('PREVIEW_IMPORT'),
    fileBase64: z.string().min(10),
    academicYear: z.string().default('2026-2027'),
  }),
  z.object({
    action: z.literal('COMMIT_IMPORT'),
    fileBase64: z.string().min(10),
    academicYear: z.string().default('2026-2027'),
  }),
  z.object({
    action: z.literal('ROLLBACK_IMPORT'),
    batchId: z.string().min(1),
  }),
  z.object({
    action: z.literal('ASSIGN_TEACHER'),
    practiceId: z.string().min(1),
    teacherId: z.string().min(1),
    transfer: z.boolean().default(false),
  }),
  z.object({
    action: z.literal('UNASSIGN_TEACHER'),
    practiceId: z.string().min(1),
  }),
  z.object({
    action: z.literal('UPDATE_HOURS'),
    practiceId: z.string().min(1),
    hoursTotal: z.number().int().min(1).max(2000),
    controlRaw: z.string().optional(),
  }),
]);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Загружать практики и назначать преподавателей может только администратор колледжа.' },
      { status: 403 }
    );
  }

  try {
    const parsed = jsonActionSchema.parse(await req.json());

    if (parsed.action === 'PREVIEW_IMPORT' || parsed.action === 'COMMIT_IMPORT') {
      const buf = Buffer.from(parsed.fileBase64, 'base64');
      const workbookData = await parsePracticesWorkbookBuffer(buf);

      const [dbGroups, existingPractices] = await Promise.all([
        prisma.group.findMany({ select: { id: true, name: true, language: true } }),
        prisma.practiceRecord.findMany({
          select: {
            id: true,
            code: true,
            groupId: true,
            academicYear: true,
            semester: true,
            kind: true,
            moduleNum: true,
            teacherId: true,
            hoursManual: true,
          },
        }),
      ]);

      const groupByKey = new Map(dbGroups.map((g) => [normalizeGroupLookupKey(g.name), g]));
      const existingByCode = new Map(existingPractices.map((p) => [p.code, p]));
      const existingByNaturalKey = new Map(
        existingPractices.map((p) => [
          `${p.groupId}|${p.academicYear}|${p.semester}|${p.kind}|${p.moduleNum}`,
          p,
        ])
      );

      const missingGroups = new Set<string>();
      const emptyControlRows: Array<{ code: string; groupName: string; title: string }> = [];
      const mixedControlRows: Array<{ code: string; groupName: string; title: string; control: string }> = [];
      const checkHoursRows: Array<{ code: string; groupName: string; title: string; hours: number; note: string }> = [];
      let newCount = 0;
      let existingCount = 0;

      for (const row of workbookData.practices) {
        const g = groupByKey.get(normalizeGroupLookupKey(row.groupName));
        if (!g) {
          missingGroups.add(row.groupName);
          continue;
        }
        const natKey = `${g.id}|${parsed.academicYear}|${row.semester}|${row.kind}|${row.moduleNum}`;
        if (existingByCode.has(row.code) || existingByNaturalKey.has(natKey)) {
          existingCount++;
        } else {
          newCount++;
        }
        if (!row.controlRaw) {
          emptyControlRows.push({ code: row.code, groupName: row.groupName, title: row.titleRu || row.titleKk });
        } else if (isMixedPracticeControl(row.controlRaw)) {
          mixedControlRows.push({
            code: row.code,
            groupName: row.groupName,
            title: row.titleRu || row.titleKk,
            control: row.controlRaw,
          });
        }
        if (row.checkHoursFlag) {
          checkHoursRows.push({
            code: row.code,
            groupName: row.groupName,
            title: row.titleRu || row.titleKk,
            hours: row.hoursTotal,
            note: row.note,
          });
        }
      }

      if (parsed.action === 'PREVIEW_IMPORT') {
        return NextResponse.json({
          ok: true,
          preview: {
            totalInExcel: workbookData.practices.length,
            productionCount: workbookData.productionCount,
            educationalCount: workbookData.educationalCount,
            productionHoursSum: workbookData.productionHoursSum,
            sem1ProductionCount: workbookData.sem1ProductionCount,
            sem2ProductionCount: workbookData.sem2ProductionCount,
            totalOutcomes: workbookData.totalOutcomes,
            newCount,
            existingCount,
            missingGroups: Array.from(missingGroups).sort(compareKzRu),
            emptyControlRows,
            mixedControlRows,
            checkHoursRows,
          },
        });
      }

      // COMMIT_IMPORT: idempotent upsert by code/natural key, NEVER modifies existing teacherId or hoursManual!
      const batchId = `prac_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}_${crypto
        .randomBytes(3)
        .toString('hex')}`;

      let created = 0;
      let updated = 0;

      // Also ensure МПО 9-23-3 is marked as Kazakh group per Excel & prompt-practice.md check #7
      const mpo9233 = groupByKey.get(normalizeGroupLookupKey('МПО 9-23-3'));
      if (mpo9233 && mpo9233.language !== 'kk') {
        await prisma.group.update({
          where: { id: mpo9233.id },
          data: { language: 'kk' },
        });
      }

      await prisma.$transaction(
        async (tx) => {
          for (const row of workbookData.practices) {
            const g = groupByKey.get(normalizeGroupLookupKey(row.groupName));
            if (!g) continue;

            const natKey = `${g.id}|${parsed.academicYear}|${row.semester}|${row.kind}|${row.moduleNum}`;
            const ex = existingByCode.get(row.code) || existingByNaturalKey.get(natKey);

            if (ex) {
              await tx.practiceRecord.update({
                where: { id: ex.id },
                data: {
                  code: row.code,
                  course: row.course,
                  rupSemester: row.rupSemester,
                  moduleCodeRu: `ПМ ${row.moduleNum}`,
                  moduleCodeKk: `КМ ${row.moduleNum}`,
                  moduleTitleRu: row.moduleTitleRu || null,
                  moduleTitleKk: row.moduleTitleKk || null,
                  titleRu: row.titleRu || `ПМ ${row.moduleNum}. ${row.kind === 'PRODUCTION' ? 'Производственная практика' : 'Учебная практика'}`,
                  titleKk: row.titleKk || `КМ ${row.moduleNum}. ${row.kind === 'PRODUCTION' ? 'Өндірістік тәжірибе' : 'Оқу тәжірибе'}`,
                  roCodesText: row.roCodesText,
                  ...(ex.hoursManual ? {} : { hoursTotal: row.hoursTotal }),
                  checkHoursFlag: row.checkHoursFlag,
                  controlRaw: row.controlRaw || null,
                  startDate: row.startDate || null,
                  endDate: row.endDate || null,
                  dateAccuracy: row.dateAccuracy || null,
                  note: row.note || null,
                },
              });
              await tx.practiceOutcome.deleteMany({ where: { practiceId: ex.id } });
              if (row.outcomes.length > 0) {
                await tx.practiceOutcome.createMany({
                  data: row.outcomes.map((o) => ({
                    practiceId: ex.id,
                    roCode: o.roCode,
                    hours: o.hours,
                    textKk: o.textKk || null,
                    textRu: o.textRu || null,
                    note: o.note || null,
                  })),
                });
              }
              updated++;
            } else {
              // Check if an earlier educational/production practice stream already exists for this group
              // (e.g. МТОРАМ 9-25-2 ПМ 1 РО 1.6 72 ч added under an earlier prompt) — link without changing teacher/grades
              const candidateStreams = await tx.stream.findMany({
                where: {
                  groupId: g.id,
                  semester: row.semester,
                  isArchived: false,
                  practiceRecord: null,
                },
                include: { subject: { select: { nameRu: true, nameKk: true, hoursTotal: true } } },
              });
              const kindRegex =
                row.kind === 'EDUCATIONAL'
                  ? /(учебн\w*\s+практик|оқу\s+тәжіриб)/i
                  : /(производствен\w*\s+практик|өндірістік\s+тәжіриб)/i;
              const modRegex = new RegExp(`(?:пм|км)\\s*0?${row.moduleNum}(?!\\d)`, 'i');
              const existingStreamMatch = candidateStreams.find((st) => {
                const combined = `${st.customTitleRu || ''} ${st.customTitleKk || ''} ${st.subject.nameRu} ${st.subject.nameKk}`;
                if (!kindRegex.test(combined)) return false;
                if (modRegex.test(combined)) return true;
                return candidateStreams.filter((c) => kindRegex.test(`${c.subject.nameRu} ${c.subject.nameKk}`)).length === 1;
              });

              const rec = await tx.practiceRecord.create({
                data: {
                  code: row.code,
                  kind: row.kind as PracticeKind,
                  groupId: g.id,
                  course: row.course,
                  academicYear: parsed.academicYear,
                  semester: row.semester,
                  rupSemester: row.rupSemester,
                  moduleNum: row.moduleNum,
                  moduleCodeRu: `ПМ ${row.moduleNum}`,
                  moduleCodeKk: `КМ ${row.moduleNum}`,
                  moduleTitleRu: row.moduleTitleRu || null,
                  moduleTitleKk: row.moduleTitleKk || null,
                  titleRu: row.titleRu || `ПМ ${row.moduleNum}. ${row.kind === 'PRODUCTION' ? 'Производственная практика' : 'Учебная практика'}`,
                  titleKk: row.titleKk || `КМ ${row.moduleNum}. ${row.kind === 'PRODUCTION' ? 'Өндірістік тәжірибе' : 'Оқу тәжірибе'}`,
                  roCodesText: row.roCodesText,
                  hoursTotal: row.hoursTotal,
                  hoursManual: false,
                  checkHoursFlag: row.checkHoursFlag,
                  controlRaw: row.controlRaw || null,
                  startDate: row.startDate || null,
                  endDate: row.endDate || null,
                  dateAccuracy: row.dateAccuracy || null,
                  note: row.note || null,
                  teacherId: existingStreamMatch?.teacherId || null,
                  streamId: existingStreamMatch?.id || null,
                  importBatchId: batchId,
                },
              });
              if (existingStreamMatch) {
                await tx.stream.update({
                  where: { id: existingStreamMatch.id },
                  data: { isPractice: true },
                });
              }
              if (row.outcomes.length > 0) {
                await tx.practiceOutcome.createMany({
                  data: row.outcomes.map((o) => ({
                    practiceId: rec.id,
                    roCode: o.roCode,
                    hours: o.hours,
                    textKk: o.textKk || null,
                    textRu: o.textRu || null,
                    note: o.note || null,
                  })),
                });
              }
              created++;
            }
          }

          await tx.auditLog.create({
            data: {
              entityType: 'PRACTICE_IMPORT',
              entityId: batchId,
              action: `Загрузка практик из Excel (${parsed.academicYear}): создано ${created}, обновлено ${updated}, пропущено групп: ${missingGroups.size}`,
              actorId: user.id,
            },
          });
        },
        { timeout: 60000 }
      );

      return NextResponse.json({
        ok: true,
        batchId,
        created,
        updated,
        missingGroups: Array.from(missingGroups).sort(compareKzRu),
        mixedControlRows,
        emptyControlRows,
      });
    }

    if (parsed.action === 'ROLLBACK_IMPORT') {
      const batchPractices = await prisma.practiceRecord.findMany({
        where: { importBatchId: parsed.batchId },
        include: {
          group: { select: { name: true } },
          stream: {
            include: {
              _count: { select: { grades: true } },
              statements: { include: { rows: { select: { finalScore: true } } } },
            },
          },
        },
      });

      if (batchPractices.length === 0) {
        return NextResponse.json({ error: 'Пакет загрузки не найден' }, { status: 404 });
      }

      const skippedWithGrades: Array<{ code: string; groupName: string; title: string }> = [];
      const deletableIds: string[] = [];
      const deletableStreamIds: string[] = [];

      for (const p of batchPractices) {
        const hasGrades =
          (p.stream?._count.grades || 0) > 0 ||
          Boolean(
            p.stream?.statements.some(
              (sm) =>
                sm.status !== 'DRAFT' || sm.rows.some((r) => r.finalScore !== null)
            )
          );
        if (hasGrades) {
          skippedWithGrades.push({ code: p.code, groupName: p.group.name, title: p.titleRu });
        } else {
          deletableIds.push(p.id);
          if (p.streamId) deletableStreamIds.push(p.streamId);
        }
      }

      await prisma.$transaction(async (tx) => {
        if (deletableIds.length > 0) {
          await tx.practiceRecord.deleteMany({ where: { id: { in: deletableIds } } });
        }
        if (deletableStreamIds.length > 0) {
          await tx.gradeStatement.deleteMany({ where: { streamId: { in: deletableStreamIds } } });
          await tx.stream.deleteMany({ where: { id: { in: deletableStreamIds } } });
        }
        await tx.auditLog.create({
          data: {
            entityType: 'PRACTICE_IMPORT',
            entityId: parsed.batchId,
            action: `Откат загрузки практик ${parsed.batchId}: удалено ${deletableIds.length}, сохранено с оценками ${skippedWithGrades.length}`,
            actorId: user.id,
          },
        });
      });

      return NextResponse.json({
        ok: true,
        deletedCount: deletableIds.length,
        skippedWithGrades,
      });
    }

    if (parsed.action === 'ASSIGN_TEACHER') {
      const [practice, teacher] = await Promise.all([
        prisma.practiceRecord.findUnique({
          where: { id: parsed.practiceId },
          include: {
            group: { select: { id: true, name: true, language: true } },
            teacher: { select: { id: true, fullName: true } },
            outcomes: true,
          },
        }),
        prisma.user.findUnique({
          where: { id: parsed.teacherId },
          select: { id: true, fullName: true, isActive: true },
        }),
      ]);

      if (!practice) return NextResponse.json({ error: 'Практика не найдена' }, { status: 404 });
      if (!teacher) return NextResponse.json({ error: 'Преподаватель не найден' }, { status: 404 });

      if (practice.teacherId && practice.teacherId !== teacher.id && !parsed.transfer) {
        return NextResponse.json(
          {
            error: `Эта практика уже назначена преподавателю ${practice.teacher?.fullName}. Нажмите «Передать», чтобы передать её без создания дубля.`,
            code: 'ALREADY_ASSIGNED',
            currentTeacherName: practice.teacher?.fullName,
          },
          { status: 409 }
        );
      }

      const { controlForm } = mapPracticeControlToForm(practice.controlRaw);
      const disp = formatPracticeDisplayTitle({
        titleKk: practice.titleKk,
        titleRu: practice.titleRu,
        moduleNum: practice.moduleNum,
        kind: practice.kind,
        roCodesText: practice.roCodesText,
        groupLanguage: practice.group.language,
      });

      const streamCode = `PRAC-${practice.code}`;
      const subjCode = `PRAC-${practice.code}`;

      const result = await prisma.$transaction(async (tx) => {
        let streamId = practice.streamId;

        if (streamId) {
          await tx.stream.update({
            where: { id: streamId },
            data: {
              teacherId: teacher.id,
              isPractice: true,
              isArchived: false,
              customTitleRu: practice.titleRu,
              customTitleKk: practice.titleKk,
              customHoursTotal: practice.hoursTotal,
            },
          });
        } else {
          // Create dedicated per-group Subject + Stream (NEVER merges across groups!)
          let subj = await tx.subject.findUnique({ where: { code: subjCode } });
          if (!subj) {
            subj = await tx.subject.create({
              data: {
                code: subjCode,
                nameRu: practice.titleRu,
                nameKk: practice.titleKk,
                nameEn: practice.titleRu,
                credits: Math.max(1, Math.round(practice.hoursTotal / 24)),
                hoursTotal: practice.hoursTotal,
                hoursTheory: 0,
                hoursLab: 0,
                hoursSro: 0,
                hoursPractice: practice.hoursTotal,
                hoursAttestation: 0,
                controlForm: controlForm as ControlForm,
              },
            });
          }

          const existingStream = await tx.stream.findUnique({ where: { code: streamCode } });
          if (existingStream) {
            const upd = await tx.stream.update({
              where: { id: existingStream.id },
              data: {
                teacherId: teacher.id,
                isPractice: true,
                isArchived: false,
                customTitleRu: practice.titleRu,
                customTitleKk: practice.titleKk,
                customHoursTotal: practice.hoursTotal,
              },
            });
            streamId = upd.id;
          } else {
            const created = await tx.stream.create({
              data: {
                code: streamCode,
                subjectId: subj.id,
                groupId: practice.groupId,
                subgroup: 0,
                teacherId: teacher.id,
                semester: practice.semester,
                academicYear: practice.academicYear,
                isPractice: true,
                customTitleRu: practice.titleRu,
                customTitleKk: practice.titleKk,
                customHoursTotal: practice.hoursTotal,
              },
            });
            streamId = created.id;
          }
        }

        await tx.practiceRecord.update({
          where: { id: practice.id },
          data: {
            teacherId: teacher.id,
            streamId,
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: 'PRACTICE_ASSIGN',
            entityId: practice.id,
            action: practice.teacherId
              ? `Передана практика ${practice.code} (${practice.group.name}, ${disp.title}, ${practice.hoursTotal} ч): ${practice.teacher?.fullName} → ${teacher.fullName}`
              : `Назначена практика ${practice.code} (${practice.group.name}, ${disp.title}, ${practice.hoursTotal} ч) преподавателю ${teacher.fullName}`,
            actorId: user.id,
          },
        });

        return { streamId };
      });

      return NextResponse.json({
        ok: true,
        streamId: result.streamId,
        teacherName: teacher.fullName,
        mixedControlWarning: isMixedPracticeControl(practice.controlRaw)
          ? `У практики разный вид контроля по РО (${practice.controlRaw}) — ведомость не создаётся автоматически.`
          : null,
      });
    }

    if (parsed.action === 'UNASSIGN_TEACHER') {
      const practice = await prisma.practiceRecord.findUnique({
        where: { id: parsed.practiceId },
        include: {
          group: { select: { name: true } },
          stream: {
            include: {
              _count: { select: { grades: true } },
              statements: { include: { rows: { select: { finalScore: true } } } },
            },
          },
        },
      });
      if (!practice) return NextResponse.json({ error: 'Практика не найдена' }, { status: 404 });

      const hasGrades =
        (practice.stream?._count.grades || 0) > 0 ||
        Boolean(
          practice.stream?.statements.some(
            (sm) => sm.status !== 'DRAFT' || sm.rows.some((r) => r.finalScore !== null)
          )
        );
      if (hasGrades) {
        return NextResponse.json(
          { error: 'Нельзя снять преподавателя: по практике уже есть оценки или сданная ведомость. Используйте «Передать».' },
          { status: 409 }
        );
      }

      await prisma.$transaction(async (tx) => {
        const sid = practice.streamId;
        await tx.practiceRecord.update({
          where: { id: practice.id },
          data: { teacherId: null, streamId: null },
        });
        if (sid) {
          await tx.gradeStatement.deleteMany({ where: { streamId: sid } });
          await tx.stream.delete({ where: { id: sid } });
        }
        await tx.auditLog.create({
          data: {
            entityType: 'PRACTICE_ASSIGN',
            entityId: practice.id,
            action: `Снято назначение преподавателя с практики ${practice.code} (${practice.group.name})`,
            actorId: user.id,
          },
        });
      });

      return NextResponse.json({ ok: true });
    }

    if (parsed.action === 'UPDATE_HOURS') {
      const practice = await prisma.practiceRecord.findUnique({
        where: { id: parsed.practiceId },
        include: { group: { select: { name: true } } },
      });
      if (!practice) return NextResponse.json({ error: 'Практика не найдена' }, { status: 404 });

      await prisma.$transaction(async (tx) => {
        await tx.practiceRecord.update({
          where: { id: practice.id },
          data: {
            hoursTotal: parsed.hoursTotal,
            hoursManual: true,
            checkHoursFlag: false,
            ...(parsed.controlRaw !== undefined ? { controlRaw: parsed.controlRaw.trim() || null } : {}),
          },
        });
        if (practice.streamId) {
          const updatedStream = await tx.stream.update({
            where: { id: practice.streamId },
            data: {
              customHoursTotal: parsed.hoursTotal,
              customHoursManual: true,
            },
            select: { subjectId: true },
          });
          if (parsed.controlRaw !== undefined && updatedStream.subjectId) {
            const { controlForm } = mapPracticeControlToForm(parsed.controlRaw);
            await tx.subject.update({
              where: { id: updatedStream.subjectId },
              data: { controlForm: controlForm as ControlForm },
            });
          }
        }
        await tx.auditLog.create({
          data: {
            entityType: 'PRACTICE_HOURS',
            entityId: practice.id,
            action: `Изменены часы практики ${practice.code} (${practice.group.name}): ${practice.hoursTotal} ч → ${parsed.hoursTotal} ч (Изменено вручную)`,
            actorId: user.id,
          },
        });
      });

      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || 'Неверные данные' }, { status: 400 });
    }
    const msg = err instanceof Error ? err.message : 'Ошибка сервера';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
