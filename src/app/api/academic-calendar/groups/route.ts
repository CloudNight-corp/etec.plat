import ExcelJS from 'exceljs';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { buildContentDisposition, buildDocumentTitle, buildPortalFileName } from '@/lib/file-name';
import {
  buildAcademicYearWeeks,
  computeCalendarPublishImpact,
  countTheoryWeeksInSemester,
  findPeriodsForGroup,
  getGroupStageOnDate,
  GROUP_CALENDAR_DRAFT_KEY,
  GROUP_CALENDAR_HISTORY_KEY,
  GROUP_CALENDAR_HOLIDAYS_KEY,
  mapExcelLetterToStage,
  STAGE_META,
  validateGroupPeriods,
  type CalendarHistorySnapshot,
  type CalendarStageItem,
  type GroupCalendarDraftPayload,
} from '@/lib/group-calendar';
import { formatAuditActorLabel } from '@/lib/person-identity';
import { prisma } from '@/lib/prisma';
import { isGraduatedGroupName } from '@/lib/semester-number';
import {
  getAlmatyTodayIso,
  getGroupStudyGraph,
  GROUP_STUDY_GRAPH_KEY,
  type GroupStudyGraphMap,
} from '@/lib/study-graph';

const DEFAULT_HOLIDAYS = [
  '2026-10-25',
  '2026-10-26',
  '2026-12-16',
  '2027-01-01',
  '2027-01-02',
  '2027-03-08',
  '2027-03-21',
  '2027-03-22',
  '2027-03-23',
  '2027-05-01',
  '2027-05-07',
  '2027-05-09',
  '2027-05-10',
];

async function upsertSetting(key: string, value: string, description: string) {
  await prisma.systemSetting.upsert({
    where: { key },
    update: { value, description },
    create: { key, value, description },
  });
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const exportFmt = searchParams.get('export');
  const todayIso = getAlmatyTodayIso();

  const [publishedGraph, draftSetting, historySetting, holidaysSetting, allGroups] = await Promise.all([
    getGroupStudyGraph(prisma),
    prisma.systemSetting.findUnique({ where: { key: GROUP_CALENDAR_DRAFT_KEY } }),
    prisma.systemSetting.findUnique({ where: { key: GROUP_CALENDAR_HISTORY_KEY } }),
    prisma.systemSetting.findUnique({ where: { key: GROUP_CALENDAR_HOLIDAYS_KEY } }),
    prisma.group.findMany({
      include: {
        specialty: { select: { code: true, nameRu: true } },
        _count: { select: { students: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: [{ course: 'asc' }, { name: 'asc' }],
    }),
  ]);

  const publishedGroupsMap = (publishedGraph?.groups || {}) as Record<string, CalendarStageItem[]>;
  const draft: GroupCalendarDraftPayload | null = draftSetting?.value
    ? JSON.parse(draftSetting.value)
    : null;
  const history: CalendarHistorySnapshot[] = historySetting?.value
    ? JSON.parse(historySetting.value)
    : [];
  const holidays: string[] = holidaysSetting?.value
    ? JSON.parse(holidaysSetting.value)
    : DEFAULT_HOLIDAYS;

  const canEdit = ['DISPATCHER', 'ADMIN'].includes(user.role);
  const weeks = buildAcademicYearWeeks('2026-08-31', 44);

  // Filter groups by role: student/parent see ONLY their own group!
  let visibleGroups = allGroups.filter((g) => !isGraduatedGroupName(g.name));
  if (user.role === 'STUDENT' && user.studentProfile) {
    visibleGroups = allGroups.filter((g) => g.id === user.studentProfile!.groupId);
  } else if (user.role === 'PARENT' && user.parentLinks.length > 0) {
    const childGroupIds = new Set(user.parentLinks.map((l) => l.student.groupId));
    visibleGroups = allGroups.filter((g) => childGroupIds.has(g.id));
  }

  // Export Excel («Календарь»)
  if (exportFmt === 'xlsx') {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'etecSpace';
    const fileName = buildPortalFileName({
      kind: 'SCHEDULE',
      customTypeLabel: 'Академический календарь по группам',
      period: '2026-2027',
      ext: 'xlsx',
    });
    wb.title = buildDocumentTitle(fileName);
    const ws = wb.addWorksheet('Календарь');
    ws.addRow(['Группа', 'Курс', 'Специальность', ...weeks.map((w) => w.label)]);
    ws.getRow(1).font = { bold: true };

    for (const g of visibleGroups) {
      const periods = findPeriodsForGroup(publishedGroupsMap, g.name);
      const cells = weeks.map((w) => {
        const st = getGroupStageOnDate(periods, w.mondayIso, holidays);
        return st.currentStage ? STAGE_META[st.currentStage.kind]?.code || '' : '';
      });
      ws.addRow([g.name, g.course, g.specialty.code, ...cells]);
    }
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': buildContentDisposition(fileName, 'attachment'),
      },
    });
  }

  const activeGroupsPayload = visibleGroups.map((g) => {
    const publishedPeriods = findPeriodsForGroup(publishedGroupsMap, g.name);
    const draftPeriods = draft ? findPeriodsForGroup(draft.groups, g.name) : null;
    const activePeriods = canEdit && draftPeriods ? draftPeriods : publishedPeriods;
    const stageToday = getGroupStageOnDate(publishedPeriods, todayIso, holidays);

    return {
      id: g.id,
      name: g.name,
      course: g.course,
      language: g.language,
      specialtyCode: g.specialty.code,
      specialtyName: g.specialty.nameRu,
      activeStudentsCount: g._count.students,
      periods: activePeriods,
      hasPublishedData: publishedPeriods.length > 0,
      theoryWeeksSem1: countTheoryWeeksInSemester(activePeriods, 1),
      theoryWeeksSem2: countTheoryWeeksInSemester(activePeriods, 2),
      today: stageToday,
    };
  });

  // Summary counts for header: «Сейчас на теории X групп, на практике Y, сессия Z»
  const todaySummary = {
    theory: activeGroupsPayload.filter((g) => g.today.currentStage?.kind === 'THEORY' || g.today.currentStage?.kind === 'PO').length,
    practice: activeGroupsPayload.filter((g) => g.today.currentStage?.kind === 'UP' || g.today.currentStage?.kind === 'PP').length,
    session: activeGroupsPayload.filter((g) => g.today.currentStage?.kind === 'AA' || g.today.currentStage?.kind === 'IA').length,
    vacation: activeGroupsPayload.filter((g) => g.today.currentStage?.kind === 'VACATION').length,
  };

  return NextResponse.json({
    academicYear: publishedGraph?.academicYear || '2026-2027',
    todayIso,
    canEdit,
    hasDraft: Boolean(draft),
    draftUpdatedAt: draft?.updatedAt || null,
    draftUpdatedByName: draft?.updatedByName || null,
    holidays,
    weeks,
    todaySummary,
    groups: activeGroupsPayload,
    graduatedGroups: allGroups.filter((g) => isGraduatedGroupName(g.name)).map((g) => g.name),
    history: canEdit ? history.slice(-15).reverse() : [],
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['DISPATCHER', 'ADMIN'].includes(user.role)) {
    return NextResponse.json(
      { error: 'Изменять академический календарь может только диспетчер или администратор.' },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body.action !== 'string') {
    return NextResponse.json({ error: 'Не указано действие (action).' }, { status: 400 });
  }

  const actorLabel = formatAuditActorLabel(user);

  if (body.action === 'SAVE_DRAFT') {
    const groupsMap = (body.groups || {}) as Record<string, CalendarStageItem[]>;
    const holidays = Array.isArray(body.holidays) ? (body.holidays as string[]) : DEFAULT_HOLIDAYS;

    // Validate every group's periods
    const validationErrors: string[] = [];
    const validationWarnings: string[] = [];
    for (const [grpName, periods] of Object.entries(groupsMap)) {
      const check = validateGroupPeriods(periods);
      for (const err of check.errors) validationErrors.push(`${grpName}: ${err}`);
      for (const w of check.warnings) validationWarnings.push(`${grpName}: ${w}`);
    }
    if (validationErrors.length > 0) {
      return NextResponse.json(
        { error: validationErrors[0], errors: validationErrors, warnings: validationWarnings },
        { status: 400 }
      );
    }

    const draftPayload: GroupCalendarDraftPayload = {
      academicYear: String(body.academicYear || '2026-2027'),
      groups: groupsMap,
      holidays,
      updatedAt: new Date().toISOString(),
      updatedByName: actorLabel,
    };
    await upsertSetting(
      GROUP_CALENDAR_DRAFT_KEY,
      JSON.stringify(draftPayload),
      'Б-66: Черновик академического календаря по группам'
    );
    return NextResponse.json({ ok: true, warnings: validationWarnings });
  }

  if (body.action === 'PREVIEW_PUBLISH') {
    const [publishedGraph, draftSetting, holidaysSetting, schedules] = await Promise.all([
      getGroupStudyGraph(prisma),
      prisma.systemSetting.findUnique({ where: { key: GROUP_CALENDAR_DRAFT_KEY } }),
      prisma.systemSetting.findUnique({ where: { key: GROUP_CALENDAR_HOLIDAYS_KEY } }),
      prisma.schedule.findMany({
        select: { stream: { select: { group: { select: { name: true } } } } },
      }),
    ]);
    if (!draftSetting?.value) {
      return NextResponse.json({ error: 'Черновик календаря отсутствует.' }, { status: 400 });
    }
    const draft: GroupCalendarDraftPayload = JSON.parse(draftSetting.value);
    const holidays: string[] = draft.holidays || (holidaysSetting?.value ? JSON.parse(holidaysSetting.value) : DEFAULT_HOLIDAYS);

    const weeklyPairsByGroup: Record<string, number> = {};
    for (const sc of schedules) {
      const gn = sc.stream.group.name;
      weeklyPairsByGroup[gn] = (weeklyPairsByGroup[gn] || 0) + 1;
    }

    const impact = computeCalendarPublishImpact({
      prevGraph: (publishedGraph?.groups || {}) as Record<string, CalendarStageItem[]>,
      nextGraph: draft.groups,
      weeklyPairsByGroup,
      gradedDatesByGroup: {},
      holidays,
    });
    return NextResponse.json({ ok: true, impact });
  }

  if (body.action === 'PUBLISH_DRAFT') {
    const [publishedGraph, draftSetting, historySetting, holidaysSetting] = await Promise.all([
      getGroupStudyGraph(prisma),
      prisma.systemSetting.findUnique({ where: { key: GROUP_CALENDAR_DRAFT_KEY } }),
      prisma.systemSetting.findUnique({ where: { key: GROUP_CALENDAR_HISTORY_KEY } }),
      prisma.systemSetting.findUnique({ where: { key: GROUP_CALENDAR_HOLIDAYS_KEY } }),
    ]);
    if (!draftSetting?.value) {
      return NextResponse.json({ error: 'Нет черновика для публикации.' }, { status: 400 });
    }
    const draft: GroupCalendarDraftPayload = JSON.parse(draftSetting.value);
    const history: CalendarHistorySnapshot[] = historySetting?.value ? JSON.parse(historySetting.value) : [];
    const oldHolidays: string[] = holidaysSetting?.value ? JSON.parse(holidaysSetting.value) : DEFAULT_HOLIDAYS;

    if (publishedGraph) {
      history.push({
        id: `cal_${Date.now().toString(36)}`,
        publishedAt: new Date().toISOString(),
        actorId: user.id,
        actorName: actorLabel,
        summary: `Опубликовано (${Object.keys(draft.groups).length} групп)`,
        graph: publishedGraph,
        holidays: oldHolidays,
      });
    }

    const nextPublished: GroupStudyGraphMap = {
      academicYear: draft.academicYear || '2026-2027',
      groups: draft.groups as unknown as GroupStudyGraphMap['groups'],
    };

    await Promise.all([
      upsertSetting(GROUP_STUDY_GRAPH_KEY, JSON.stringify(nextPublished), 'Единый график учебного процесса по группам (Б-66)'),
      upsertSetting(GROUP_CALENDAR_HOLIDAYS_KEY, JSON.stringify(draft.holidays || DEFAULT_HOLIDAYS), 'Праздничные дни колледжа (Б-66)'),
      upsertSetting(GROUP_CALENDAR_HISTORY_KEY, JSON.stringify(history.slice(-25)), 'История публикаций календаря групп'),
      prisma.systemSetting.deleteMany({ where: { key: GROUP_CALENDAR_DRAFT_KEY } }),
      prisma.auditLog.create({
        data: {
          actorId: user.id,
          action: `Опубликован академический календарь по группам (${actorLabel})`,
          entityType: 'GroupCalendar',
          entityId: nextPublished.academicYear,
          newValueJson: { groupsCount: Object.keys(draft.groups).length },
        },
      }),
    ]);

    return NextResponse.json({ ok: true, groupsCount: Object.keys(draft.groups).length });
  }

  if (body.action === 'ROLLBACK_HISTORY') {
    const snapshotId = String(body.snapshotId || '');
    const historySetting = await prisma.systemSetting.findUnique({ where: { key: GROUP_CALENDAR_HISTORY_KEY } });
    const history: CalendarHistorySnapshot[] = historySetting?.value ? JSON.parse(historySetting.value) : [];
    const snap = history.find((h) => h.id === snapshotId);
    if (!snap) {
      return NextResponse.json({ error: 'Снимок истории не найден.' }, { status: 404 });
    }
    await Promise.all([
      upsertSetting(GROUP_STUDY_GRAPH_KEY, JSON.stringify(snap.graph), 'Откат календаря групп'),
      upsertSetting(GROUP_CALENDAR_HOLIDAYS_KEY, JSON.stringify(snap.holidays), 'Откат праздников'),
      prisma.auditLog.create({
        data: {
          actorId: user.id,
          action: `Откат академического календаря к версии ${snap.publishedAt} (${actorLabel})`,
          entityType: 'GroupCalendar',
          entityId: snap.id,
        },
      }),
    ]);
    return NextResponse.json({ ok: true });
  }

  if (body.action === 'IMPORT_EXCEL_ROWS') {
    // Accepts parsed matrix: [{ groupName, weeks: [{ mondayIso, letter }] }]
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const groupsMap: Record<string, CalendarStageItem[]> = {};
    for (const r of rows) {
      const grp = String(r.groupName || '').trim();
      if (!grp || !Array.isArray(r.weeks)) continue;
      const periods: CalendarStageItem[] = [];
      for (const cell of r.weeks) {
        const kind = mapExcelLetterToStage(cell.letter);
        if (!kind) continue; // Skip '?' -> «Не указано»
        const start = String(cell.mondayIso || '').slice(0, 10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) continue;
        const end = cell.sundayIso ? String(cell.sundayIso).slice(0, 10) : start;
        const sem: 1 | 2 = start < '2027-01-01' ? 1 : 2;
        const prev = periods[periods.length - 1];
        if (prev && prev.kind === kind && prev.semester === sem) {
          prev.end = end;
        } else {
          periods.push({ start, end, kind, semester: sem });
        }
      }
      groupsMap[grp] = periods;
    }

    const draftPayload: GroupCalendarDraftPayload = {
      academicYear: '2026-2027',
      groups: groupsMap,
      holidays: DEFAULT_HOLIDAYS,
      updatedAt: new Date().toISOString(),
      updatedByName: actorLabel,
    };
    await upsertSetting(
      GROUP_CALENDAR_DRAFT_KEY,
      JSON.stringify(draftPayload),
      'Черновик календаря после импорта из Excel'
    );
    return NextResponse.json({ ok: true, importedGroups: Object.keys(groupsMap).length });
  }

  return NextResponse.json({ error: `Неизвестное действие: ${body.action}` }, { status: 400 });
}
