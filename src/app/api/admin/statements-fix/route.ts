import crypto from 'crypto';
import ExcelJS from 'exceljs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { buildContentDisposition, buildDocumentTitle, buildPortalFileName } from '@/lib/file-name';
import { compareKzRu } from '@/lib/kz-sort';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import { isPeSubjectName } from '@/lib/subgroups';
import { getRupRequirementsForGroup } from '@/lib/rup-readiness';
import {
  getAllStreamRoBindings,
  saveStreamRoBinding,
  STREAM_RO_BINDINGS_SETTING_KEY,
} from '@/lib/rup-outcomes-db';

const FIX_SNAPSHOTS_SETTING_KEY = 'statement_fix_snapshots_json';

interface FixSnapshotRecord {
  id: string;
  kind: 'METADATA_FIX' | 'MERGE_DUPLICATES';
  label: string;
  createdAt: string;
  actorName: string;
  rolledBackAt?: string | null;
  streamsBefore: Array<{
    id: string;
    isArchived: boolean;
    mergedIntoStreamId: string | null;
    customTitleRu: string | null;
    customTitleKk: string | null;
    customHoursTotal: number | null;
    customHoursManual: boolean;
  }>;
  movedScheduleIds?: Array<{ scheduleId: string; fromStreamId: string }>;
  movedGradeIds?: Array<{ gradeId: string; fromStreamId: string }>;
  movedAssignmentIds?: Array<{ assignmentId: string; fromStreamId: string }>;
  movedUmkIds?: Array<{ umkId: string; fromStreamId: string }>;
  bindingsBefore?: Record<string, unknown>;
}

async function loadSnapshots(): Promise<FixSnapshotRecord[]> {
  const row = await prisma.systemSetting.findUnique({ where: { key: FIX_SNAPSHOTS_SETTING_KEY } });
  if (!row?.value) return [];
  try {
    const parsed = JSON.parse(row.value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function saveSnapshots(list: FixSnapshotRecord[]) {
  await prisma.systemSetting.upsert({
    where: { key: FIX_SNAPSHOTS_SETTING_KEY },
    update: { value: JSON.stringify(list.slice(0, 30)) },
    create: {
      key: FIX_SNAPSHOTS_SETTING_KEY,
      value: JSON.stringify(list.slice(0, 30)),
      description: 'Снимки откатов для Б-29 (правка ведомостей) и Б-30 (объединение дублей)',
    },
  });
}

function normalizeSubjectGroupKey(name: string): string {
  const clean = cleanSubjectDisplayName(name);
  if (isPeSubjectName(clean)) return '__PE__';
  return clean
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/^(?:(?:жмм|оом|бм|км|пм)\s*0?\d+\.?\s*[,;:\-–·]*\s*)+/i, '')
    .replace(/^(?:(?:о\.?\s*н\.?|р\.?\s*о\.?)\s*\d+(?:\.\d+)?\.?\s*[,;:\-–·/]*\s*)+/i, '')
    .replace(/пердпринимательск/gi, 'предпринимательск')
    .replace(/информационно\s+коммуникац/gi, 'информационно-коммуникац')
    .replace(/ақпараттық\s+коммуникациялық/gi, 'ақпараттық-коммуникациялық')
    .replace(/[^a-zа-яәіңғүұқөһ0-9]+/gi, ' ')
    .trim();
}

/**
 * Computes a deterministic cryptographic checksum over EVERY grade, score, finalScore,
 * letter, status, and approval signature across a list of streams so Б-29 can guarantee
 * zero score changes inside a transaction.
 */
async function computeGradeIntegrityHash(streamIds: string[]): Promise<string> {
  if (streamIds.length === 0) return 'empty';
  const [statements, grades] = await Promise.all([
    prisma.gradeStatement.findMany({
      where: { streamId: { in: streamIds } },
      select: {
        id: true,
        number: true,
        type: true,
        status: true,
        approvedAt: true,
        approvedBy: true,
        submittedAt: true,
        rows: {
          select: {
            id: true,
            studentId: true,
            ro1: true,
            ro2: true,
            ro3: true,
            ro4: true,
            ro5: true,
            courseworkScore: true,
            roAvg: true,
            creditScore: true,
            writtenScore: true,
            oralScore: true,
            examTotalScore: true,
            admissionRating: true,
            finalScore: true,
            letter: true,
            gpa: true,
            traditional: true,
          },
          orderBy: { id: 'asc' },
        },
      },
      orderBy: { id: 'asc' },
    }),
    prisma.grade.findMany({
      where: { streamId: { in: streamIds } },
      select: { id: true, studentId: true, weekNumber: true, gradeType: true, score: true, attendance: true },
      orderBy: { id: 'asc' },
    }),
  ]);

  return crypto
    .createHash('sha256')
    .update(JSON.stringify({ statements, grades }))
    .digest('hex');
}

const applyMetadataFixSchema = z.object({
  action: z.literal('APPLY_METADATA_FIX'),
  label: z.string().trim().min(2).max(160).default('Правка метаданных ведомостей (Б-29)'),
  items: z
    .array(
      z.object({
        streamId: z.string().min(1),
        titleRu: z.string().trim().optional(),
        titleKk: z.string().trim().optional(),
        hoursTotal: z.number().int().min(1).max(1000).optional(),
        hoursManual: z.boolean().default(false),
        planId: z.string().optional(),
        moduleId: z.string().optional(),
        selectedOutcomeCodes: z.array(z.string()).max(5).optional(),
        skipOutcomesDueToRule14: z.boolean().default(false),
      })
    )
    .min(1),
});

const mergeDuplicatesSchema = z.object({
  action: z.literal('MERGE_DUPLICATES'),
  label: z.string().trim().min(2).max(160).default('Объединение дублей потоков (Б-30)'),
  pairs: z
    .array(
      z.object({
        primaryStreamId: z.string().min(1),
        duplicateStreamId: z.string().min(1),
      })
    )
    .min(1),
});

const rollbackFixSchema = z.object({
  action: z.literal('ROLLBACK_FIX'),
  snapshotId: z.string().min(1),
});

const postSchema = z.discriminatedUnion('action', [
  applyMetadataFixSchema,
  mergeDuplicatesSchema,
  rollbackFixSchema,
]);

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Доступно только суперадминистратору.' }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const mode = searchParams.get('mode') || 'preview';
  const groupFilterParam = searchParams.get('groups') || '';
  const filterGroupNames = groupFilterParam
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (mode === 'export_grades') {
    const groups = await prisma.group.findMany({
      where: filterGroupNames.length > 0 ? { name: { in: filterGroupNames } } : undefined,
      select: { id: true, name: true },
    });
    const groupIds = groups.map((g) => g.id);
    const statements = await prisma.gradeStatement.findMany({
      where: groupIds.length > 0 ? { stream: { groupId: { in: groupIds } } } : undefined,
      include: {
        stream: {
          include: {
            group: { select: { name: true } },
            subject: { select: { nameRu: true } },
            teacher: { select: { fullName: true } },
          },
        },
        rows: {
          include: { student: { include: { user: { select: { fullName: true } } } } },
        },
      },
      orderBy: [{ stream: { group: { name: 'asc' } } }, { number: 'asc' }],
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Оценки');
    ws.addRow([
      'Номер ведомости',
      'Группа',
      'Предмет',
      'Преподаватель',
      'Студент',
      'РО 1',
      'РО 2',
      'РО 3',
      'РО 4',
      'РО 5',
      'Курсовая',
      'Среднее',
      'Зачёт',
      'Экзамен',
      'Итог',
      'Буква',
      'Статус',
    ]);
    ws.getRow(1).font = { bold: true };

    for (const stm of statements) {
      const sortedRows = [...stm.rows].sort((a, b) =>
        compareKzRu(a.student.user.fullName, b.student.user.fullName)
      );
      for (const r of sortedRows) {
        ws.addRow([
          stm.number,
          stm.stream.group.name,
          cleanSubjectDisplayName(stm.stream.customTitleRu || stm.stream.subject.nameRu),
          stm.stream.teacher.fullName,
          r.student.user.fullName,
          r.ro1 ?? '',
          r.ro2 ?? '',
          r.ro3 ?? '',
          r.ro4 ?? '',
          r.ro5 ?? '',
          r.courseworkScore ?? '',
          r.roAvg ?? '',
          r.creditScore ?? '',
          r.examTotalScore ?? '',
          r.finalScore ?? '',
          r.letter ?? '',
          stm.status,
        ]);
      }
    }

    const snapshotName = buildPortalFileName({
      kind: 'GRADES_SNAPSHOT',
      ext: 'xlsx',
      date: new Date(),
    });
    wb.title = buildDocumentTitle(snapshotName);
    const buf = await wb.xlsx.writeBuffer();
    return new Response(buf as ArrayBuffer, {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': buildContentDisposition(snapshotName, 'attachment'),
      },
    });
  }

  // Default: preview duplicates (Б-30) and editable streams (Б-29)
  const [streams, snapshots] = await Promise.all([
    prisma.stream.findMany({
      where: {
        isArchived: false,
        ...(filterGroupNames.length > 0 ? { group: { name: { in: filterGroupNames } } } : {}),
      },
      include: {
        group: { select: { id: true, name: true, language: true } },
        subject: { select: { id: true, nameRu: true, nameKk: true, hoursTotal: true, controlForm: true } },
        teacher: { select: { id: true, fullName: true } },
        statements: {
          include: {
            rows: { select: { ro1: true, ro2: true, ro3: true, ro4: true, ro5: true, finalScore: true } },
          },
        },
        _count: { select: { grades: true, schedules: true, assignments: true, umkMaterials: true } },
      },
      orderBy: [{ group: { name: 'asc' } }, { semester: 'asc' }, { code: 'asc' }],
    }),
    loadSnapshots(),
  ]);

  // Group duplicates by (groupId, academicYear, semester, subgroup, RUP-subject-or-normalizedKey)
  // Matches bilingual RU/KK pairs via RUP catalog (e.g. "Основы экономики" == "Экономика негіздері"),
  // while PE subgroup 1 & 2 have different `subgroup` -> NEVER treated as duplicates!
  const dupBuckets = new Map<string, typeof streams>();
  for (const st of streams) {
    const titleRu = st.customTitleRu || st.subject.nameRu;
    const titleKk = st.customTitleKk || st.subject.nameKk || '';
    const normRu = normalizeSubjectGroupKey(titleRu);
    const normKk = normalizeSubjectGroupKey(titleKk);

    let canonicalKey = normRu;
    if (normRu !== '__PE__') {
      const rupReqs = getRupRequirementsForGroup(st.group.name, st.semester);
      let bestCode: string | null = null;
      let bestScore = 0;
      for (const req of rupReqs) {
        if (req.isPe) continue;
        const rnRu = normalizeSubjectGroupKey(req.nameRu);
        const rnKk = normalizeSubjectGroupKey(req.nameKk);
        let sc = 0;
        if ((rnRu && (normRu === rnRu || normKk === rnRu)) || (rnKk && (normKk === rnKk || normRu === rnKk))) {
          sc = 100;
        } else if (
          (rnRu && rnRu.length >= 6 && (normRu.includes(rnRu) || rnRu.includes(normRu))) ||
          (rnKk && rnKk.length >= 6 && (normKk.includes(rnKk) || rnKk.includes(normKk)))
        ) {
          sc = 80;
        } else {
          const rw = new Set(`${rnRu} ${rnKk}`.split(/\s+/).filter((w) => w.length >= 4));
          const sw = new Set(`${normRu} ${normKk}`.split(/\s+/).filter((w) => w.length >= 4));
          let hits = 0;
          for (const w of rw) if (sw.has(w)) hits++;
          if (hits >= 2) sc = hits * 22;
        }
        if (sc > bestScore) {
          bestScore = sc;
          bestCode = req.subjectCode;
        }
      }
      if (bestCode && bestScore >= 44) {
        canonicalKey = `RUP:${bestCode}`;
      }
    }

    const key = `${st.groupId}|${st.academicYear}|${st.semester}|sub${st.subgroup}|${canonicalKey}`;
    if (!dupBuckets.has(key)) dupBuckets.set(key, []);
    dupBuckets.get(key)!.push(st);
  }

  const duplicateGroups = Array.from(dupBuckets.values())
    .filter((arr) => arr.length > 1)
    .map((arr) => {
      const items = arr.map((s) => {
        const filledStatements = s.statements.filter((sm) =>
          sm.rows.some((r) => r.finalScore !== null)
        );
        return {
          streamId: s.id,
          code: s.code,
          groupName: s.group.name,
          groupLanguage: s.group.language,
          semester: s.semester,
          subgroup: s.subgroup,
          subjectName: cleanSubjectDisplayName(s.customTitleRu || s.subject.nameRu),
          hoursTotal: s.customHoursTotal ?? s.subject.hoursTotal,
          teacherId: s.teacher.id,
          teacherName: s.teacher.fullName,
          gradesCount: s._count.grades,
          schedulesCount: s._count.schedules,
          statementsCount: s.statements.length,
          filledStatementsCount: filledStatements.length,
          statementNumbers: s.statements.map((sm) => `${sm.number} (${sm.status})`),
        };
      });
      const withGrades = items.filter((i) => i.filledStatementsCount > 0 || i.gradesCount > 0);
      const distinctTeachers = new Set(items.map((i) => i.teacherId));
      const canAutoMerge =
        withGrades.length <= 1 &&
        (distinctTeachers.size === 1 ||
          items.filter((i) => i.filledStatementsCount > 0 || i.gradesCount > 0 || i.schedulesCount > 0).length <= 1);
      return {
        groupName: items[0].groupName,
        semester: items[0].semester,
        subgroup: items[0].subgroup,
        canAutoMerge,
        manualReason: !canAutoMerge
          ? withGrades.length > 1
            ? 'Оценки есть в нескольких записях'
            : 'Разные преподаватели с проведёнными занятиями'
          : null,
        items,
      };
    });

  return NextResponse.json({
    duplicateGroups,
    snapshots: snapshots.map((s) => ({
      id: s.id,
      kind: s.kind,
      label: s.label,
      createdAt: s.createdAt,
      actorName: s.actorName,
      rolledBackAt: s.rolledBackAt || null,
    })),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json({ error: 'Доступно только суперадминистратору.' }, { status: 403 });
  }

  try {
    const parsed = postSchema.parse(await req.json());

    if (parsed.action === 'APPLY_METADATA_FIX') {
      const streamIds = Array.from(new Set(parsed.items.map((i) => i.streamId)));
      const streamsBefore = await prisma.stream.findMany({
        where: { id: { in: streamIds } },
        select: {
          id: true,
          isArchived: true,
          mergedIntoStreamId: true,
          customTitleRu: true,
          customTitleKk: true,
          customHoursTotal: true,
          customHoursManual: true,
          statements: {
            select: {
              id: true,
              number: true,
              rows: { select: { ro1: true, ro2: true, ro3: true, ro4: true, ro5: true } },
            },
          },
        },
      });
      const streamMap = new Map(streamsBefore.map((s) => [s.id, s]));

      const hashBefore = await computeGradeIntegrityHash(streamIds);
      const bindingsBefore = await getAllStreamRoBindings();

      const manualReviewItems: Array<{ streamId: string; statementNumber: string; reason: string }> = [];

      await prisma.$transaction(async (tx) => {
        for (const item of parsed.items) {
          const st = streamMap.get(item.streamId);
          if (!st) continue;

          // Rule 1.4 check: if statement has >1 filled RO columns and target outcome count != filled columns -> skip outcome binding and report manual review!
          let allowOutcomeChange = !item.skipOutcomesDueToRule14;
          if (allowOutcomeChange && item.selectedOutcomeCodes && item.selectedOutcomeCodes.length > 0) {
            for (const stm of st.statements) {
              const usedCols = [0, 1, 2, 3, 4].filter((idx) =>
                stm.rows.some((r) => {
                  const v = [r.ro1, r.ro2, r.ro3, r.ro4, r.ro5][idx];
                  return v !== null;
                })
              ).length;
              if (usedCols > 1 && usedCols !== item.selectedOutcomeCodes.length) {
                allowOutcomeChange = false;
                manualReviewItems.push({
                  streamId: st.id,
                  statementNumber: stm.number,
                  reason: `Правило 1.4: заполнено ${usedCols} столбцов оценок, а целевых РО/ОН — ${item.selectedOutcomeCodes.length}`,
                });
              }
            }
          }

          await tx.stream.update({
            where: { id: st.id },
            data: {
              ...(item.titleRu !== undefined ? { customTitleRu: item.titleRu } : {}),
              ...(item.titleKk !== undefined ? { customTitleKk: item.titleKk } : {}),
              ...(item.hoursTotal !== undefined ? { customHoursTotal: item.hoursTotal } : {}),
              ...(item.hoursManual !== undefined ? { customHoursManual: item.hoursManual } : {}),
            },
          });

          if (allowOutcomeChange && item.planId && item.moduleId) {
            await saveStreamRoBinding({
              streamId: st.id,
              statementId: st.statements[0]?.id,
              binding: {
                planId: item.planId,
                moduleId: item.moduleId,
                selectedOutcomeCodes: item.selectedOutcomeCodes,
                updatedBy: user.fullName,
                updatedAt: new Date().toISOString(),
              },
            });
          }
        }
      });

      const hashAfter = await computeGradeIntegrityHash(streamIds);
      if (hashBefore !== hashAfter) {
        throw new Error('CRITICAL: Grade integrity hash mismatch after metadata fix!');
      }

      const snapId = `fix-${crypto.randomBytes(4).toString('hex')}`;
      const snaps = await loadSnapshots();
      snaps.unshift({
        id: snapId,
        kind: 'METADATA_FIX',
        label: parsed.label,
        createdAt: new Date().toISOString(),
        actorName: user.fullName,
        streamsBefore: streamsBefore.map((s) => ({
          id: s.id,
          isArchived: s.isArchived,
          mergedIntoStreamId: s.mergedIntoStreamId,
          customTitleRu: s.customTitleRu,
          customTitleKk: s.customTitleKk,
          customHoursTotal: s.customHoursTotal,
          customHoursManual: s.customHoursManual,
        })),
        bindingsBefore,
      });
      await saveSnapshots(snaps);

      await prisma.auditLog.create({
        data: {
          entityType: 'STATEMENT_FIX',
          entityId: snapId,
          action: `${parsed.label}: обновлено ${streamIds.length} потоков (оценки 100% неизменны, SHA-256 совпал)`,
          actorId: user.id,
        },
      });

      return NextResponse.json({
        ok: true,
        snapshotId: snapId,
        updatedCount: streamIds.length,
        gradeIntegrityVerified: true,
        manualReviewItems,
      });
    }

    if (parsed.action === 'MERGE_DUPLICATES') {
      const allIds = Array.from(
        new Set(parsed.pairs.flatMap((p) => [p.primaryStreamId, p.duplicateStreamId]))
      );
      const streamsBefore = await prisma.stream.findMany({
        where: { id: { in: allIds } },
        include: {
          statements: { include: { rows: { select: { finalScore: true } } } },
          schedules: { select: { id: true } },
          grades: { select: { id: true } },
          assignments: { select: { id: true } },
          umkMaterials: { select: { id: true } },
        },
      });
      const byId = new Map(streamsBefore.map((s) => [s.id, s]));

      const movedScheduleIds: Array<{ scheduleId: string; fromStreamId: string }> = [];
      const movedGradeIds: Array<{ gradeId: string; fromStreamId: string }> = [];
      const movedAssignmentIds: Array<{ assignmentId: string; fromStreamId: string }> = [];
      const movedUmkIds: Array<{ umkId: string; fromStreamId: string }> = [];

      await prisma.$transaction(async (tx) => {
        for (const pair of parsed.pairs) {
          const primary = byId.get(pair.primaryStreamId);
          const dup = byId.get(pair.duplicateStreamId);
          if (!primary || !dup || primary.id === dup.id) continue;
          if (dup.isArchived) continue; // Idempotent: second run changes nothing!

          const dupHasFilledStatements = dup.statements.some((sm) =>
            sm.rows.some((r) => r.finalScore !== null)
          );
          if (dupHasFilledStatements) {
            throw new Error(
              `Дубль ${dup.code} содержит заполненные ведомости — вынесено в «Решить вручную».`
            );
          }

          for (const sc of dup.schedules) {
            movedScheduleIds.push({ scheduleId: sc.id, fromStreamId: dup.id });
          }
          if (dup.schedules.length > 0) {
            await tx.schedule.updateMany({
              where: { streamId: dup.id },
              data: { streamId: primary.id },
            });
          }
          for (const asg of dup.assignments) {
            movedAssignmentIds.push({ assignmentId: asg.id, fromStreamId: dup.id });
          }
          if (dup.assignments.length > 0) {
            await tx.assignment.updateMany({
              where: { streamId: dup.id },
              data: { streamId: primary.id },
            });
          }
          for (const umk of dup.umkMaterials) {
            movedUmkIds.push({ umkId: umk.id, fromStreamId: dup.id });
          }
          if (dup.umkMaterials.length > 0) {
            await tx.umkMaterial.updateMany({
              where: { streamId: dup.id },
              data: { streamId: primary.id },
            });
          }

          // Archive duplicate without deleting from DB!
          await tx.stream.update({
            where: { id: dup.id },
            data: { isArchived: true, mergedIntoStreamId: primary.id },
          });
        }
      });

      const snapId = `mrg-${crypto.randomBytes(4).toString('hex')}`;
      const snaps = await loadSnapshots();
      snaps.unshift({
        id: snapId,
        kind: 'MERGE_DUPLICATES',
        label: parsed.label,
        createdAt: new Date().toISOString(),
        actorName: user.fullName,
        streamsBefore: streamsBefore.map((s) => ({
          id: s.id,
          isArchived: s.isArchived,
          mergedIntoStreamId: s.mergedIntoStreamId,
          customTitleRu: s.customTitleRu,
          customTitleKk: s.customTitleKk,
          customHoursTotal: s.customHoursTotal,
          customHoursManual: s.customHoursManual,
        })),
        movedScheduleIds,
        movedGradeIds,
        movedAssignmentIds,
        movedUmkIds,
      });
      await saveSnapshots(snaps);

      await prisma.auditLog.create({
        data: {
          entityType: 'DUPLICATE_MERGE',
          entityId: snapId,
          action: `${parsed.label}: архивировано ${parsed.pairs.length} дублей, перенесено ${movedScheduleIds.length} занятий`,
          actorId: user.id,
        },
      });

      return NextResponse.json({
        ok: true,
        snapshotId: snapId,
        archivedCount: parsed.pairs.length,
        movedSchedules: movedScheduleIds.length,
      });
    }

    if (parsed.action === 'ROLLBACK_FIX') {
      const snaps = await loadSnapshots();
      const idx = snaps.findIndex((s) => s.id === parsed.snapshotId);
      if (idx === -1) return NextResponse.json({ error: 'Снимок не найден' }, { status: 404 });
      const snap = snaps[idx];
      if (snap.rolledBackAt) {
        return NextResponse.json({ error: 'Этот снимок уже отменён.' }, { status: 400 });
      }

      await prisma.$transaction(async (tx) => {
        for (const s of snap.streamsBefore) {
          await tx.stream.update({
            where: { id: s.id },
            data: {
              isArchived: s.isArchived,
              mergedIntoStreamId: s.mergedIntoStreamId,
              customTitleRu: s.customTitleRu,
              customTitleKk: s.customTitleKk,
              customHoursTotal: s.customHoursTotal,
              customHoursManual: s.customHoursManual,
            },
          });
        }
        for (const sc of snap.movedScheduleIds || []) {
          await tx.schedule.update({ where: { id: sc.scheduleId }, data: { streamId: sc.fromStreamId } });
        }
        for (const asg of snap.movedAssignmentIds || []) {
          await tx.assignment.update({ where: { id: asg.assignmentId }, data: { streamId: asg.fromStreamId } });
        }
        for (const umk of snap.movedUmkIds || []) {
          await tx.umkMaterial.update({ where: { id: umk.umkId }, data: { streamId: umk.fromStreamId } });
        }
        if (snap.bindingsBefore) {
          await tx.systemSetting.upsert({
            where: { key: STREAM_RO_BINDINGS_SETTING_KEY },
            update: { value: JSON.stringify(snap.bindingsBefore) },
            create: { key: STREAM_RO_BINDINGS_SETTING_KEY, value: JSON.stringify(snap.bindingsBefore) },
          });
        }
      });

      snaps[idx] = { ...snap, rolledBackAt: new Date().toISOString() };
      await saveSnapshots(snaps);

      await prisma.auditLog.create({
        data: {
          entityType: 'STATEMENT_FIX',
          entityId: snap.id,
          action: `Откат операции «${snap.label}» — данные возвращены в исходное состояние`,
          actorId: user.id,
        },
      });

      return NextResponse.json({ ok: true, message: 'Операция успешно отменена.' });
    }

    return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 });
  } catch (err) {
    console.error('[Admin Statements-Fix POST]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Ошибка выполнения правки' },
      { status: 400 }
    );
  }
}
