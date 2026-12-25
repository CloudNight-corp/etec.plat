import { CalendarEventType, ClassType, WeekType } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { cacheDel } from '@/lib/cache';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import {
  normalizeAliasKey,
  SAFE_RENAME_ALIASES_KEY,
  type SafeRenameAliasRecord,
} from '@/lib/safe-rename';
import { normalizeTimeSlots, TIME_SLOTS_SETTING_KEY } from '@/lib/time-slots';
import { GROUP_STUDY_GRAPH_KEY } from '@/lib/study-graph';

export const maxDuration = 60;

const bulkImportSchema = z.object({
  replaceExisting: z.boolean().default(true),
  replaceCalendar: z.boolean().default(false),
  academicYear: z.string().default('2026-2027'),
  semester: z.number().int().min(1).max(2).default(1),
  timeSlots: z
    .array(
      z.object({
        slot: z.number().int().min(1).max(12).optional(),
        start: z.string(),
        end: z.string(),
        shift: z.number().int().min(1).max(2).optional(),
      })
    )
    .optional(),
  calendarEvents: z
    .array(
      z.object({
        title: z.string().min(2),
        description: z.string().optional(),
        eventType: z
          .enum(['PERSONAL', 'PK', 'EXAM', 'ACADEMIC', 'TESTING', 'EVENT'])
          .default('ACADEMIC'),
        startDate: z.string().min(8),
        endDate: z.string().optional(),
        semester: z.number().int().min(1).max(2).default(1),
      })
    )
    .optional(),
  studyGraph: z
    .object({
      academicYear: z.string().default('2026-2027'),
      groups: z.record(
        z.string(),
        z.array(
          z.object({
            start: z.string(),
            end: z.string(),
            kind: z.enum(['THEORY', 'PO', 'UP', 'PP', 'AA', 'IA', 'VACATION']),
            semester: z.union([z.literal(1), z.literal(2)]),
          })
        )
      ),
    })
    .optional(),
  items: z
    .array(
      z.object({
        groupName: z.string().min(1),
        dayOfWeek: z.number().int().min(1).max(6),
        pairNumber: z.number().int().min(1).max(12),
        startTime: z.string().min(4),
        endTime: z.string().min(4),
        room: z.string().default('Главный корпус'),
        building: z.string().default('Главный корпус'),
        subjectName: z.string().min(1),
        teacherName: z.string().default(''),
        subgroup: z.number().int().min(0).max(2).default(0),
        classType: z.enum(['LECTURE', 'LAB', 'PRACTICE', 'SROP']).default('LECTURE'),
      })
    )
    .default([]),
});

function normKz(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, 'е')
    .replace(/қ/g, 'к')
    .replace(/ғ/g, 'г')
    .replace(/ұ/g, 'у')
    .replace(/ү/g, 'у')
    .replace(/ө/g, 'о')
    .replace(/ә/g, 'а')
    .replace(/і/g, 'и')
    .replace(/һ/g, 'х')
    .replace(/ң/g, 'н')
    .replace(/[.,;:()'"«»]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normGroupKey(name: string): string {
  return normKz(name).replace(/[\s\-–—_]/g, '');
}

function normSubjectKey(name: string): string {
  return normKz(cleanSubjectDisplayName(name)).replace(/[^a-zа-я0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
}

const SURNAME_ALIASES: Record<string, string> = {
  кенесбаев: 'кенесбеков',
  сарсенбекова: 'сарсенбаева',
  таяжак: 'тажаяк',
  дуйсенг: 'дуйсен',
  даулеткул: 'даулеткул',
};

function makeLoginFromName(fullName: string): string {
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z',
    и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
    р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch',
    ш: 'sh', щ: 'shch', ы: 'y', э: 'e', ю: 'yu', я: 'ya',
  };
  const parts = normKz(fullName).split(' ').filter(Boolean);
  const tr = (s: string) =>
    s
      .split('')
      .map((ch) => map[ch] ?? (/[a-z0-9]/.test(ch) ? ch : ''))
      .join('');
  const surname = tr(parts[0] || 'teacher');
  const initial = tr(parts[1] || '').slice(0, 1);
  return initial ? `${surname}.${initial}` : surname;
}

function resolveTeacherId(
  rawTeacher: string,
  teachers: Array<{ id: string; fullName: string; norm: string; surname: string; firstInit: string }>
): string | null {
  const cleaned = normKz(rawTeacher);
  if (!cleaned) return null;
  const parts = cleaned.split(' ').filter(Boolean);
  if (parts.length === 0) return null;

  const rawSurname = parts[0];
  const surname = SURNAME_ALIASES[rawSurname] || rawSurname;
  const init = parts[1] ? parts[1][0] : '';

  // 1. Exact surname + first initial match
  if (init) {
    const exact = teachers.find((t) => t.surname === surname && t.firstInit === init);
    if (exact) return exact.id;
  }
  // 2. Exact surname match
  const bySurname = teachers.find((t) => t.surname === surname);
  if (bySurname) return bySurname.id;

  // 3. Prefix surname match (first 6 chars)
  if (surname.length >= 5) {
    const prefix = surname.slice(0, 6);
    const byPref = teachers.find((t) => t.surname.startsWith(prefix));
    if (byPref) return byPref.id;
  }

  return null;
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['ADMIN', 'DISPATCHER'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const payload = bulkImportSchema.parse(await req.json());

    // 1. Update bell time slots if supplied
    let savedTimeSlots = null;
    if (payload.timeSlots && payload.timeSlots.length > 0) {
      const normalized = normalizeTimeSlots(payload.timeSlots);
      await prisma.systemSetting.upsert({
        where: { key: TIME_SLOTS_SETTING_KEY },
        update: { value: JSON.stringify(normalized) },
        create: {
          key: TIME_SLOTS_SETTING_KEY,
          value: JSON.stringify(normalized),
          description: 'Сетка звонков ЕТЭК (2026-2027)',
        },
      });
      savedTimeSlots = normalized;
    }

    // 1b. Save per-group 2026-2027 Study Process Graph if supplied
    let studyGraphGroupsCount = 0;
    if (payload.studyGraph && Object.keys(payload.studyGraph.groups).length > 0) {
      await prisma.systemSetting.upsert({
        where: { key: GROUP_STUDY_GRAPH_KEY },
        update: { value: JSON.stringify(payload.studyGraph) },
        create: {
          key: GROUP_STUDY_GRAPH_KEY,
          value: JSON.stringify(payload.studyGraph),
          description: 'График учебного процесса по группам (2026-2027)',
        },
      });
      studyGraphGroupsCount = Object.keys(payload.studyGraph.groups).length;
    }

    // 2. Sync Academic Calendar events if supplied
    let calendarImported = 0;
    if (payload.calendarEvents && payload.calendarEvents.length > 0) {
      if (payload.replaceCalendar) {
        await prisma.academicCalendarEvent.deleteMany({
          where: {
            isAcademicCalendar: true,
            academicYear: payload.academicYear,
          },
        });
      }
      await prisma.academicCalendarEvent.createMany({
        data: payload.calendarEvents.map((ev) => ({
          title: ev.title,
          description: ev.description || null,
          eventType: ev.eventType as CalendarEventType,
          startDate: new Date(ev.startDate),
          endDate: ev.endDate ? new Date(ev.endDate) : null,
          academicYear: payload.academicYear,
          semester: ev.semester,
          isAcademicCalendar: true,
          createdBy: user.id,
        })),
      });
      calendarImported = payload.calendarEvents.length;
    }

    // 3. Import weekly schedule items
    let insertedSchedules = 0;
    let createdSubjects = 0;
    let createdStreams = 0;
    let createdTeachers = 0;
    const unmatchedGroups = new Set<string>();
    const unmatchedTeachers = new Set<string>();

    if (payload.items.length > 0) {
      const [dbGroups, dbTeachers, dbSubjects, dbStreams, renameAliasesSetting] = await Promise.all([
        prisma.group.findMany({ select: { id: true, name: true, curatorId: true } }),
        prisma.user.findMany({
          where: { role: { in: ['TEACHER', 'DEPT_HEAD', 'DIRECTOR'] }, isActive: true },
          select: { id: true, fullName: true },
        }),
        prisma.subject.findMany({ select: { id: true, code: true, nameRu: true } }),
        prisma.stream.findMany({
          where: { academicYear: payload.academicYear, isArchived: false },
          select: {
            id: true,
            code: true,
            groupId: true,
            subjectId: true,
            teacherId: true,
            subgroup: true,
            semester: true,
            customTitleRu: true,
            subject: { select: { nameRu: true } },
          },
        }),
        prisma.systemSetting.findUnique({ where: { key: SAFE_RENAME_ALIASES_KEY } }),
      ]);

      let renameAliases: Record<string, SafeRenameAliasRecord> = {};
      try {
        if (renameAliasesSetting?.value) {
          renameAliases = JSON.parse(renameAliasesSetting.value);
        }
      } catch {
        renameAliases = {};
      }
      const subjectById = new Map(dbSubjects.map((s) => [s.id, { id: s.id, nameRu: s.nameRu }]));

      const groupByKey = new Map<string, { id: string; name: string; curatorId: string | null }>();
      for (const g of dbGroups) {
        groupByKey.set(normGroupKey(g.name), g);
      }

      const teacherList = dbTeachers.map((t) => {
        const n = normKz(t.fullName);
        const parts = n.split(' ').filter(Boolean);
        return {
          id: t.id,
          fullName: t.fullName,
          norm: n,
          surname: parts[0] || '',
          firstInit: parts[1]?.[0] || '',
        };
      });

      const subjectByKey = new Map<string, { id: string; nameRu: string }>();
      for (const s of dbSubjects) {
        const k = normSubjectKey(s.nameRu);
        if (k && !subjectByKey.has(k)) subjectByKey.set(k, { id: s.id, nameRu: s.nameRu });
      }
      // Б-36: Also map historical pre-rename aliases to the same subjectId so old imports never duplicate or revert!
      for (const [aliasKey, rec] of Object.entries(renameAliases)) {
        const targetSubj = subjectById.get(rec.subjectId);
        if (targetSubj && !subjectByKey.has(aliasKey)) {
          subjectByKey.set(aliasKey, targetSubj);
        }
      }

      // Stream lookup: exact (groupId|subjectId|teacherId|subgroup) and fallback by (groupId|teacherId|subjectKey)
      const streamByExact = new Map<string, string>();
      const streamsByGroupTeacher = new Map<string, Array<{ id: string; subjKey: string; subgroup: number }>>();

      for (const st of dbStreams) {
        const exactKey = `${st.groupId}|${st.subjectId}|${st.teacherId}|${st.subgroup}`;
        streamByExact.set(exactKey, st.id);
        const gtKey = `${st.groupId}|${st.teacherId}`;
        const list = streamsByGroupTeacher.get(gtKey) || [];
        list.push({
          id: st.id,
          subjKey: normSubjectKey(st.customTitleRu || st.subject.nameRu),
          subgroup: st.subgroup,
        });
        streamsByGroupTeacher.set(gtKey, list);
      }

      const starterHash = await bcrypt.hash('Etec2026!', 10);
      const fallbackTeacherId = teacherList[0]?.id || user.id;

      const scheduleRows: Array<{
        streamId: string;
        dayOfWeek: number;
        pairNumber: number;
        startTime: string;
        endTime: string;
        room: string;
        building: string;
        classType: ClassType;
        weekType: WeekType;
        status: 'APPROVED';
        approvedBy: string;
      }> = [];

      const dedupSlotKeys = new Set<string>();

      for (const item of payload.items) {
        const grp = groupByKey.get(normGroupKey(item.groupName));
        if (!grp) {
          unmatchedGroups.add(item.groupName);
          continue;
        }

        let teacherId = resolveTeacherId(item.teacherName, teacherList);
        if (!teacherId && item.teacherName.trim()) {
          // Auto-provision real staff teacher found in official schedule (e.g. Беккужаев Т.Т.)
          const cleanName = item.teacherName.trim();
          const baseLogin = makeLoginFromName(cleanName);
          let login = baseLogin;
          const exists = await prisma.user.findUnique({ where: { login } });
          if (exists) login = `${baseLogin}.${Date.now().toString().slice(-3)}`;

          const uniqueIin = String(850000000000 + Math.floor(Math.random() * 90000000) + createdTeachers);
          const created = await prisma.user.create({
            data: {
              login,
              iin: uniqueIin,
              email: `${login}@etec.edu.kz`,
              fullName: cleanName,
              role: 'TEACHER',
              passwordHash: starterHash,
              isActive: true,
              widgetConfigJson: { mustChangePassword: true },
            },
            select: { id: true, fullName: true },
          });
          const n = normKz(created.fullName);
          const parts = n.split(' ').filter(Boolean);
          teacherList.push({
            id: created.id,
            fullName: created.fullName,
            norm: n,
            surname: parts[0] || '',
            firstInit: parts[1]?.[0] || '',
          });
          teacherId = created.id;
          createdTeachers++;
        }

        if (!teacherId) {
          teacherId = grp.curatorId || fallbackTeacherId;
          if (item.teacherName.trim()) unmatchedTeachers.add(item.teacherName);
        }

        const cleanSubj = cleanSubjectDisplayName(item.subjectName) || item.subjectName.trim();
        const subjKey = normSubjectKey(cleanSubj);

        // Try reusing an existing stream for this group+teacher with matching subject tokens
        let streamId: string | undefined;
        const gtCandidates = streamsByGroupTeacher.get(`${grp.id}|${teacherId}`) || [];
        const subjWords = subjKey.split(' ').filter((w) => w.length >= 4);
        for (const cand of gtCandidates) {
          if (cand.subgroup !== item.subgroup && item.subgroup !== 0) continue;
          if (
            cand.subjKey === subjKey ||
            cand.subjKey.includes(subjKey) ||
            subjKey.includes(cand.subjKey) ||
            (subjWords.length > 0 &&
              subjWords.filter((w) => cand.subjKey.includes(w)).length >= Math.min(2, subjWords.length))
          ) {
            streamId = cand.id;
            break;
          }
        }

        if (!streamId) {
          const aliasHit =
            renameAliases[normalizeAliasKey(item.subjectName)] ||
            renameAliases[normalizeAliasKey(cleanSubj)];
          let subj =
            (aliasHit ? subjectById.get(aliasHit.subjectId) : undefined) ||
            subjectByKey.get(subjKey);
          if (!subj) {
            const code = `SCH-${Date.now().toString(36).toUpperCase()}-${createdSubjects + 1}`;
            const createdSubj = await prisma.subject.create({
              data: {
                code,
                nameRu: cleanSubj,
                nameKk: cleanSubj,
                nameEn: cleanSubj,
                credits: 4,
                hoursTotal: 72,
              },
              select: { id: true, nameRu: true },
            });
            subj = createdSubj;
            subjectByKey.set(subjKey, subj);
            createdSubjects++;
          }

          const exactKey = `${grp.id}|${subj.id}|${teacherId}|${item.subgroup}`;
          streamId = streamByExact.get(exactKey);

          if (!streamId) {
            const streamCode = `SCH-${grp.name.replace(/\s+/g, '')}-${createdStreams + 1}-${Date.now().toString(36).slice(-4)}`;
            const createdStream = await prisma.stream.create({
              data: {
                code: streamCode,
                subjectId: subj.id,
                groupId: grp.id,
                teacherId,
                subgroup: item.subgroup,
                academicYear: payload.academicYear,
                semester: payload.semester,
              },
              select: { id: true },
            });
            streamId = createdStream.id;
            streamByExact.set(exactKey, streamId);
            const list = streamsByGroupTeacher.get(`${grp.id}|${teacherId}`) || [];
            list.push({ id: streamId, subjKey, subgroup: item.subgroup });
            streamsByGroupTeacher.set(`${grp.id}|${teacherId}`, list);
            createdStreams++;
          }
        }

        const dedupKey = `${streamId}|${item.dayOfWeek}|${item.pairNumber}`;
        if (dedupSlotKeys.has(dedupKey)) continue;
        dedupSlotKeys.add(dedupKey);

        scheduleRows.push({
          streamId,
          dayOfWeek: item.dayOfWeek,
          pairNumber: item.pairNumber,
          startTime: item.startTime,
          endTime: item.endTime,
          room: item.room.trim() || 'Главный корпус',
          building: item.building.trim() || 'Главный корпус',
          classType: item.classType as ClassType,
          weekType: 'ALL',
          status: 'APPROVED',
          approvedBy: user.id,
        });
      }

      if (payload.replaceExisting) {
        await prisma.schedule.deleteMany({});
      }

      if (scheduleRows.length > 0) {
        const res = await prisma.schedule.createMany({ data: scheduleRows });
        insertedSchedules = res.count;
      }
    }

    await Promise.all([cacheDel('schedule:', true), cacheDel('dashboard:', true)]);

    return NextResponse.json({
      ok: true,
      insertedSchedules,
      createdSubjects,
      createdStreams,
      createdTeachers,
      calendarImported,
      studyGraphGroupsCount,
      timeSlotsCount: savedTimeSlots?.length ?? 0,
      unmatchedGroups: Array.from(unmatchedGroups),
      unmatchedTeachers: Array.from(unmatchedTeachers),
    });
  } catch (err) {
    console.error('[Schedules Bulk Import]', err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Ошибка массового импорта расписания' },
      { status: 400 }
    );
  }
}
