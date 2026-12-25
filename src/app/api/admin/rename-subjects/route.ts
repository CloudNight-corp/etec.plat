import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { compareKzRu } from '@/lib/kz-sort';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import { resolveOutcomesForStatement } from '@/lib/rup-outcomes';
import {
  getAllStreamRoBindings,
  getRupOutcomesCatalog,
  STREAM_RO_BINDINGS_SETTING_KEY,
} from '@/lib/rup-outcomes-db';
import {
  extractModuleAndCleanTitle,
  isDuplicateSubjectNameInGroup,
  normalizeAliasKey,
  SAFE_RENAME_ALIASES_KEY,
  SAFE_RENAME_HISTORY_KEY,
  sanitizeEntityName,
  type SafeRenameAliasRecord,
  type SafeRenameHistoryEntry,
} from '@/lib/safe-rename';
import { isPeSubjectName } from '@/lib/subgroups';

function isAdminAllowed(role: string) {
  return role === 'ADMIN';
}

function isKazakhTitle(text: string): boolean {
  return (
    /[әіңғүұқөһ]/i.test(text) ||
    /\b(?:мен|және|негіздері|басқару|жүйелері|қорғау|оқыту|тәжірибе|сызу|дене\s+шынықтыру|кәсіпкерлік|экономикасы|тану|машиналары|трансформаторлар|технологиялар|қауіпсіздік|бағдарламалау)\b/i.test(
      text
    )
  );
}

async function readAliases(): Promise<Record<string, SafeRenameAliasRecord>> {
  const row = await prisma.systemSetting.findUnique({ where: { key: SAFE_RENAME_ALIASES_KEY } });
  if (!row?.value) return {};
  try {
    return JSON.parse(row.value) as Record<string, SafeRenameAliasRecord>;
  } catch {
    return {};
  }
}

async function readHistory(): Promise<SafeRenameHistoryEntry[]> {
  const row = await prisma.systemSetting.findUnique({ where: { key: SAFE_RENAME_HISTORY_KEY } });
  if (!row?.value) return [];
  try {
    const arr = JSON.parse(row.value) as SafeRenameHistoryEntry[];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

function buildTitleVersionToken(s: {
  customTitleRu: string | null;
  customTitleKk: string | null;
  subject: { nameRu: string; nameKk: string };
}): string {
  return `${s.customTitleRu ?? ''}||${s.customTitleKk ?? ''}||${s.subject.nameRu}||${s.subject.nameKk}`;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdminAllowed(user.role)) {
    return NextResponse.json(
      { error: 'Переименовывать предметы может только администратор колледжа.' },
      { status: 403 }
    );
  }

  const [streams, rupCatalog, roBindings, history] = await Promise.all([
    prisma.stream.findMany({
      where: { isArchived: false },
      include: {
        subject: true,
        group: { include: { specialty: true } },
        teacher: { select: { id: true, fullName: true } },
        statements: {
          select: { id: true, number: true, type: true, status: true },
        },
      },
      orderBy: [{ academicYear: 'desc' }, { semester: 'asc' }],
    }),
    getRupOutcomesCatalog(),
    getAllStreamRoBindings(),
    readHistory(),
  ]);

  // Count how many distinct groups share each subjectId
  const groupsBySubject = new Map<string, Set<string>>();
  for (const s of streams) {
    if (!groupsBySubject.has(s.subjectId)) groupsBySubject.set(s.subjectId, new Set());
    groupsBySubject.get(s.subjectId)!.add(s.group.name);
  }

  const rawRows = streams.map((s) => {
    const preferKk = s.group.language === 'kk';
    const rawRu = cleanSubjectDisplayName(s.customTitleRu || s.subject.nameRu);
    const rawKk = cleanSubjectDisplayName(s.customTitleKk || s.subject.nameKk || '');
    const currentPortalName = preferKk ? rawKk || rawRu : rawRu;
    const isPe = isPeSubjectName(s.subject.nameRu, s.subject.nameKk);

    const binding =
      s.statements.map((sm) => roBindings[`stmt:${sm.id}`]).find(Boolean) ||
      roBindings[`stream:${s.id}`] ||
      null;

    const resolved = rupCatalog
      ? resolveOutcomesForStatement({
          catalog: rupCatalog,
          groupName: s.group.name,
          specialtyCode: s.group.specialty?.code,
          admissionYear: s.group.admissionYear,
          subjectName: currentPortalName,
          manualBinding: binding,
        })
      : null;

    const extracted = extractModuleAndCleanTitle(rawRu);
    const extractedKk = extractModuleAndCleanTitle(rawKk);

    let moduleLabel = '';
    if (resolved?.module) {
      if (resolved.module.kind === 'BASIC' && resolved.module.num) {
        moduleLabel = preferKk ? `ЖММ ${resolved.module.num}` : `ООМ ${resolved.module.num}`;
      } else if (resolved.module.kind === 'PRO' && resolved.module.num) {
        moduleLabel = preferKk ? `КМ ${resolved.module.num}` : `ПМ ${resolved.module.num}`;
      } else {
        moduleLabel = preferKk
          ? resolved.module.altCode || resolved.module.code
          : resolved.module.code;
      }
    } else if (extracted.moduleNum !== null) {
      const kind = extracted.moduleKind || 'PRO';
      moduleLabel =
        kind === 'BASIC'
          ? preferKk
            ? `ЖММ ${extracted.moduleNum}`
            : `ООМ ${extracted.moduleNum}`
          : preferKk
          ? `КМ ${extracted.moduleNum}`
          : `ПМ ${extracted.moduleNum}`;
    }

    const roLabel =
      resolved?.activeOutcomes && resolved.activeOutcomes.length > 0
        ? resolved.activeOutcomes
            .map((o) => o.code.replace(/^(?:РО|ОН)\s*/i, ''))
            .join(', ')
        : extracted.roCodes.join(', ');

    // RUP suggestions (never auto-applied; shown only as click-to-apply hint)
    let rupHintRu = '';
    let rupHintKk = '';
    if (resolved?.activeOutcomes?.length) {
      const discs = Array.from(
        new Set(resolved.activeOutcomes.flatMap((o) => o.disciplines || []))
      );
      rupHintRu = discs.find((d) => !isKazakhTitle(d)) || '';
      rupHintKk = discs.find((d) => isKazakhTitle(d)) || '';
    }
    if (!rupHintRu && resolved?.module?.titleRu) rupHintRu = resolved.module.titleRu;
    if (!rupHintKk && resolved?.module?.titleKk) rupHintKk = resolved.module.titleKk;

    const missingKk =
      !rawKk || !isKazakhTitle(rawKk) || normalizeAliasKey(rawKk) === normalizeAliasKey(rawRu);

    const sameGroups = Array.from(groupsBySubject.get(s.subjectId) || []).sort(compareKzRu);
    const approvedStmts = s.statements.filter((sm) => sm.status === 'APPROVED');

    return {
      streamId: s.id,
      subjectId: s.subjectId,
      groupId: s.groupId,
      groupName: s.group.name,
      groupLanguage: s.group.language || 'ru',
      course: s.group.course,
      specialtyCode: s.group.specialty?.code || '',
      specialtyName: s.group.specialty?.nameRu || '',
      academicYear: s.academicYear,
      semester: s.semester,
      subgroup: s.subgroup,
      isPe,
      currentPortalName,
      nameRu: rawRu,
      nameKk: rawKk,
      cleanSuggestionRu: extracted.cleanTitle,
      cleanSuggestionKk: extractedKk.cleanTitle,
      hasPrefixInName: extracted.hasPrefix || extractedKk.hasPrefix,
      missingKk,
      moduleLabel,
      roLabel,
      rupHintRu,
      rupHintKk,
      teacherId: s.teacher.id,
      teacherName: s.teacher.fullName,
      statementsCount: s.statements.length,
      approvedStatementsCount: approvedStmts.length,
      statementNumbers: s.statements.map((sm) => ({
        number: sm.number,
        status: sm.status,
        type: sm.type,
      })),
      sameSubjectGroupsCount: sameGroups.length,
      sameSubjectGroupNames: sameGroups,
      updatedAt: buildTitleVersionToken(s),
      isDuplicateInGroup: false,
    };
  });

  // Mark possible duplicates in the same (groupId, academicYear, semester)
  const peersByBucket = new Map<string, Array<{ streamId: string; name: string; isPe: boolean }>>();
  for (const r of rawRows) {
    const bk = `${r.groupId}|${r.academicYear}|${r.semester}`;
    if (!peersByBucket.has(bk)) peersByBucket.set(bk, []);
    peersByBucket.get(bk)!.push({
      streamId: r.streamId,
      name: extractModuleAndCleanTitle(r.nameRu).cleanTitle,
      isPe: r.isPe,
    });
  }
  for (const r of rawRows) {
    const bk = `${r.groupId}|${r.academicYear}|${r.semester}`;
    const dup = isDuplicateSubjectNameInGroup({
      candidateName: extractModuleAndCleanTitle(r.nameRu).cleanTitle,
      candidateIsPe: r.isPe,
      peers: peersByBucket.get(bk) || [],
      excludeStreamId: r.streamId,
    });
    r.isDuplicateInGroup = dup.isDuplicate;
  }

  rawRows.sort((a, b) => {
    const g = compareKzRu(a.groupName, b.groupName);
    if (g !== 0) return g;
    return compareKzRu(a.nameRu, b.nameRu);
  });

  return NextResponse.json({
    rows: rawRows,
    history: history.slice(0, 50),
  });
}

const applyRenameItemSchema = z.object({
  streamId: z.string().min(1),
  nameRu: z.string(),
  nameKk: z.string().optional().default(''),
  expectedUpdatedAt: z.string().optional(),
});

const renamePostSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('APPLY_RENAME'),
    scope: z.enum(['GROUP_ONLY', 'ALL_GROUPS', 'BULK_CLEAN_PREFIX']).default('GROUP_ONLY'),
    items: z.array(applyRenameItemSchema).min(1),
  }),
  z.object({
    action: z.literal('REVERT_RENAME'),
    historyId: z.string().min(1),
  }),
]);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!isAdminAllowed(user.role)) {
    return NextResponse.json(
      { error: 'Переименовывать предметы может только администратор колледжа.' },
      { status: 403 }
    );
  }

  try {
    const parsed = renamePostSchema.parse(await req.json());

    if (parsed.action === 'REVERT_RENAME') {
      const history = await readHistory();
      const entry = history.find((h) => h.id === parsed.historyId);
      if (!entry) {
        return NextResponse.json({ error: 'Запись истории не найдена' }, { status: 404 });
      }
      if (entry.revertedAt) {
        return NextResponse.json({ error: 'Это переименование уже отменено' }, { status: 400 });
      }

      await prisma.$transaction(async (tx) => {
        const revertedSubjects = new Set<string>();
        for (const snap of entry.previousSnapshots) {
          await tx.stream.update({
            where: { id: snap.streamId },
            data: {
              customTitleRu: snap.prevCustomTitleRu,
              customTitleKk: snap.prevCustomTitleKk,
            },
          });
          if (
            entry.scope === 'ALL_GROUPS' &&
            snap.prevSubjectNameRu &&
            !revertedSubjects.has(snap.subjectId)
          ) {
            revertedSubjects.add(snap.subjectId);
            await tx.subject.update({
              where: { id: snap.subjectId },
              data: {
                nameRu: snap.prevSubjectNameRu,
                ...(snap.prevSubjectNameKk ? { nameKk: snap.prevSubjectNameKk } : {}),
              },
            });
          }
        }

        entry.revertedAt = new Date().toISOString();
        entry.revertedByName = user.fullName;

        await tx.systemSetting.upsert({
          where: { key: SAFE_RENAME_HISTORY_KEY },
          update: { value: JSON.stringify(history.slice(0, 150)) },
          create: {
            key: SAFE_RENAME_HISTORY_KEY,
            value: JSON.stringify(history.slice(0, 150)),
            description: 'История безопасного переименования предметов (Б-36)',
          },
        });

        await tx.auditLog.create({
          data: {
            entityType: 'SAFE_RENAME',
            entityId: entry.id,
            action: `Возвращено прежнее название: «${entry.afterRu}» → «${entry.beforeRu}» (${entry.affectedGroupNames.join(', ')})`,
            actorId: user.id,
          },
        });
      });

      return NextResponse.json({ ok: true, reverted: entry.id });
    }

    // APPLY_RENAME (single, ALL_GROUPS, or BULK_CLEAN_PREFIX)
    const sanitizedItems = parsed.items.map((it) => ({
      ...it,
      nameRu: sanitizeEntityName(it.nameRu),
      nameKk: sanitizeEntityName(it.nameKk || ''),
    }));

    for (const it of sanitizedItems) {
      if (!it.nameRu) {
        return NextResponse.json(
          { error: 'Пустое название сохранить нельзя. Введите название предмета.' },
          { status: 400 }
        );
      }
    }

    const streamIds = sanitizedItems.map((i) => i.streamId);
    const [targetStreams, rupCatalog, existingBindings, existingAliases, existingHistory] =
      await Promise.all([
        prisma.stream.findMany({
          where: { id: { in: streamIds }, isArchived: false },
          include: {
            subject: true,
            group: { include: { specialty: true } },
            statements: { select: { id: true, number: true, status: true } },
          },
        }),
        getRupOutcomesCatalog(),
        getAllStreamRoBindings(),
        readAliases(),
        readHistory(),
      ]);

    const streamById = new Map(targetStreams.map((s) => [s.id, s]));
    if (streamById.size !== streamIds.length) {
      return NextResponse.json(
        { error: 'Один из потоков не найден или уже архивирован. Обновите страницу.' },
        { status: 404 }
      );
    }

    // Optimistic concurrency check (409 Conflict if title was modified concurrently)
    for (const it of sanitizedItems) {
      const s = streamById.get(it.streamId)!;
      if (it.expectedUpdatedAt && buildTitleVersionToken(s) !== it.expectedUpdatedAt) {
        return NextResponse.json(
          {
            error: `Название предмета «${s.customTitleRu || s.subject.nameRu}» (${s.group.name}) уже изменили. Обновите страницу.`,
            code: 'CONFLICT',
          },
          { status: 409 }
        );
      }
    }

    // Build atomic updates without touching ANY grades/statuses/scores/numbers/hours/teachers!
    const nextBindings = { ...existingBindings };
    let bindingsModified = false;
    const nextAliases = { ...existingAliases };
    const manualReview: Array<{ groupName: string; subjectName: string; reason: string }> = [];
    const newHistoryEntries: SafeRenameHistoryEntry[] = [];

    await prisma.$transaction(async (tx) => {
      for (const it of sanitizedItems) {
        const primary = streamById.get(it.streamId)!;
        const beforeRu = cleanSubjectDisplayName(primary.customTitleRu || primary.subject.nameRu);
        const beforeKk = cleanSubjectDisplayName(primary.customTitleKk || primary.subject.nameKk || '');

        // Determine streams affected by scope
        const affectedStreams =
          parsed.scope === 'ALL_GROUPS'
            ? await tx.stream.findMany({
                where: { subjectId: primary.subjectId, isArchived: false },
                include: {
                  subject: true,
                  group: { include: { specialty: true } },
                  statements: { select: { id: true, number: true, status: true } },
                },
              })
            : [primary];

        const snapshots: SafeRenameHistoryEntry['previousSnapshots'] = [];

        for (const st of affectedStreams) {
          const oldDisplay = cleanSubjectDisplayName(st.customTitleRu || st.subject.nameRu);
          const oldDisplayKk = cleanSubjectDisplayName(st.customTitleKk || st.subject.nameKk || '');

          // Preserve module & RO into stream_ro_bindings_json BEFORE stripping prefix from title!
          const extracted = extractModuleAndCleanTitle(oldDisplay);
          if (extracted.hasPrefix && rupCatalog) {
            const existingBind =
              st.statements.map((sm) => nextBindings[`stmt:${sm.id}`]).find(Boolean) ||
              nextBindings[`stream:${st.id}`] ||
              null;

            const resolvedFromOld = resolveOutcomesForStatement({
              catalog: rupCatalog,
              groupName: st.group.name,
              specialtyCode: st.group.specialty?.code,
              admissionYear: st.group.admissionYear,
              subjectName: oldDisplay,
            });

            if (resolvedFromOld.plan && resolvedFromOld.module) {
              if (!existingBind) {
                const newBind = {
                  planId: resolvedFromOld.plan.id,
                  moduleId: resolvedFromOld.module.id,
                  selectedOutcomeCodes:
                    resolvedFromOld.activeOutcomes.length > 0
                      ? resolvedFromOld.activeOutcomes.map((o) => o.code)
                      : undefined,
                  updatedBy: user.fullName,
                  updatedAt: new Date().toISOString(),
                };
                nextBindings[`stream:${st.id}`] = newBind;
                for (const sm of st.statements) {
                  nextBindings[`stmt:${sm.id}`] = newBind;
                }
                bindingsModified = true;
              } else if (existingBind.moduleId !== resolvedFromOld.module.id) {
                // Already bound to a different module -> do NOT overwrite; record for manual review
                manualReview.push({
                  groupName: st.group.name,
                  subjectName: oldDisplay,
                  reason: `В названии указан модуль ${resolvedFromOld.module.code}, а в привязке уже выбран другой модуль — привязка оставлена без изменений.`,
                });
              }
            }
          }

          snapshots.push({
            streamId: st.id,
            subjectId: st.subjectId,
            prevCustomTitleRu: st.customTitleRu,
            prevCustomTitleKk: st.customTitleKk,
            prevSubjectNameRu: parsed.scope === 'ALL_GROUPS' ? st.subject.nameRu : undefined,
            prevSubjectNameKk: parsed.scope === 'ALL_GROUPS' ? st.subject.nameKk : undefined,
          });

          // ONLY update title fields! Never touch grades, statements, hours, teacher, status.
          await tx.stream.update({
            where: { id: st.id },
            data: {
              customTitleRu: it.nameRu,
              ...(it.nameKk ? { customTitleKk: it.nameKk } : {}),
            },
          });

          // Remember historical aliases so future tarification/schedule imports match this subject
          for (const oldRaw of [oldDisplay, oldDisplayKk, st.subject.nameRu, st.subject.nameKk]) {
            const key = normalizeAliasKey(oldRaw || '');
            if (!key) continue;
            const prevAlias = nextAliases[key];
            const mergedStreamIds = Array.from(
              new Set([...(prevAlias?.streamIds || []), st.id])
            );
            nextAliases[key] = {
              oldName: oldRaw || '',
              normalizedKey: key,
              subjectId: st.subjectId,
              streamIds: mergedStreamIds,
              renamedAt: new Date().toISOString(),
            };
          }
        }

        if (parsed.scope === 'ALL_GROUPS') {
          await tx.subject.update({
            where: { id: primary.subjectId },
            data: {
              nameRu: it.nameRu,
              ...(it.nameKk ? { nameKk: it.nameKk } : {}),
            },
          });
        }

        const affectedGroupNames = Array.from(
          new Set(affectedStreams.map((st) => st.group.name))
        ).sort(compareKzRu);
        const allStmts = affectedStreams.flatMap((st) => st.statements);
        const affectedStatementNumbers = allStmts.map((sm) => sm.number);
        const approvedStatementsCount = allStmts.filter((sm) => sm.status === 'APPROVED').length;

        const histEntry: SafeRenameHistoryEntry = {
          id: `ren_${crypto.randomBytes(6).toString('hex')}`,
          entityType: 'SUBJECT_STREAM',
          createdAt: new Date().toISOString(),
          actorId: user.id,
          actorName: user.fullName,
          scope: parsed.scope,
          beforeRu,
          beforeKk,
          afterRu: it.nameRu,
          afterKk: it.nameKk || beforeKk,
          affectedGroupNames,
          affectedStatementNumbers,
          approvedStatementsCount,
          previousSnapshots: snapshots,
          revertedAt: null,
          revertedByName: null,
        };
        newHistoryEntries.push(histEntry);

        await tx.auditLog.create({
          data: {
            entityType: 'SAFE_RENAME',
            entityId: primary.id,
            action: `Переименован предмет (${parsed.scope}): «${beforeRu}» → «${it.nameRu}» • Группы: ${affectedGroupNames.join(', ')} • Ведомости (${affectedStatementNumbers.length}, утв. ${approvedStatementsCount}) сохранены без изменений оценок`,
            actorId: user.id,
          },
        });
      }

      if (bindingsModified) {
        await tx.systemSetting.upsert({
          where: { key: STREAM_RO_BINDINGS_SETTING_KEY },
          update: { value: JSON.stringify(nextBindings) },
          create: {
            key: STREAM_RO_BINDINGS_SETTING_KEY,
            value: JSON.stringify(nextBindings),
            description: 'Привязка модулей РУП и результатов обучения (РО/ОН)',
          },
        });
      }

      await tx.systemSetting.upsert({
        where: { key: SAFE_RENAME_ALIASES_KEY },
        update: { value: JSON.stringify(nextAliases) },
        create: {
          key: SAFE_RENAME_ALIASES_KEY,
          value: JSON.stringify(nextAliases),
          description: 'Прежние названия предметов для распознавания при загрузке тарификации и расписания (Б-36)',
        },
      });

      const updatedHistory = [...newHistoryEntries, ...existingHistory].slice(0, 150);
      await tx.systemSetting.upsert({
        where: { key: SAFE_RENAME_HISTORY_KEY },
        update: { value: JSON.stringify(updatedHistory) },
        create: {
          key: SAFE_RENAME_HISTORY_KEY,
          value: JSON.stringify(updatedHistory),
          description: 'История безопасного переименования предметов (Б-36)',
        },
      });
    });

    return NextResponse.json({
      ok: true,
      renamedCount: newHistoryEntries.length,
      manualReview,
      historyEntries: newHistoryEntries,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || 'Неверные данные' }, { status: 400 });
    }
    const msg = err instanceof Error ? err.message : 'Ошибка при сохранении переименования';
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
