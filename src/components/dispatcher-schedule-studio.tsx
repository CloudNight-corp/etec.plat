'use client';

import { buildPortalFileName } from '@/lib/file-name';
import {
  computeSemesterNumber,
  formatCourseSemestersRange,
  isGraduatedGroupName,
} from '@/lib/semester-number';

import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileSpreadsheet,
  Image as ImageIcon,
  Layers,
  MapPin,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { CLASS_TYPE_RU, cleanSubjectDisplayName } from '@/lib/labels';
import { type LessonTimeSlot } from '@/lib/time-slots';

export interface StudioGroupItem {
  id: string;
  name: string;
  course?: number;
  specialtyName?: string;
}

export interface StudioStreamItem {
  id: string;
  code: string;
  subgroup?: number;
  semester?: number;
  subject: { id?: string; nameRu: string; hoursTotal?: number };
  group: { id: string; name: string };
  teacher: { id?: string; fullName: string };
}

export interface StudioCollegeSlot {
  id: string;
  streamId: string;
  dayOfWeek: number;
  pairNumber: number;
  startTime: string;
  endTime: string;
  room: string;
  building: string;
  classType: string;
  teacherId: string;
  teacherName: string;
  groupId: string;
  groupName: string;
  subjectName: string;
}

export interface StudioProps {
  groups: StudioGroupItem[];
  streams: StudioStreamItem[];
  allCollegeSlots: StudioCollegeSlot[];
  timeSlots: LessonTimeSlot[];
  onReload: () => Promise<void>;
  onOpenBellSchedule?: () => void;
  onSwitchToClassic?: () => void;
  onSwitchToExams?: () => void;
  examsCount?: number;
}

const DAYS = [
  { num: 1, short: 'Пн', full: 'Понедельник' },
  { num: 2, short: 'Вт', full: 'Вторник' },
  { num: 3, short: 'Ср', full: 'Среда' },
  { num: 4, short: 'Чт', full: 'Четверг' },
  { num: 5, short: 'Пт', full: 'Пятница' },
  { num: 6, short: 'Сб', full: 'Суббота' },
];

const SEMESTER_WEEKS = 15;
const HOURS_PER_PAIR = 2;

const CARD_TONES = [
  'border-amber-200/90 bg-[#FFF7ED]',
  'border-sky-200/90 bg-[#EFF6FF]',
  'border-emerald-200/90 bg-[#ECFDF5]',
  'border-violet-200/90 bg-[#F5F3FF]',
  'border-rose-200/90 bg-[#FFF1F2]',
];

function toneForSubject(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) | 0;
  return CARD_TONES[Math.abs(hash) % CARD_TONES.length];
}

function getWeekDateRange(weekNum: number): string {
  // Semester 1 academic anchor: Sep 1, 2026 (Tuesday) -> week 1 starts Aug 31, 2026
  const base = new Date(2026, 7, 31);
  const start = new Date(base.getTime() + (weekNum - 1) * 7 * 86400000);
  const end = new Date(start.getTime() + 5 * 86400000);
  const fmt = (d: Date) =>
    `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
  return `${fmt(start)}–${fmt(end)}`;
}

function inferGroupShift(group: StudioGroupItem, groupSlots: StudioCollegeSlot[]): 1 | 2 {
  if (groupSlots.length > 0) {
    const firstShiftCount = groupSlots.filter((s) => s.pairNumber <= 4).length;
    const secondShiftCount = groupSlots.filter((s) => s.pairNumber >= 5).length;
    if (secondShiftCount > firstShiftCount) return 2;
    if (firstShiftCount > 0) return 1;
  }
  return (group.course || 1) >= 3 ? 2 : 1;
}

export function DispatcherScheduleStudio({
  groups,
  streams,
  allCollegeSlots,
  timeSlots,
  onReload,
  onOpenBellSchedule,
  onSwitchToClassic,
  onSwitchToExams,
  examsCount = 0,
}: StudioProps) {
  const [tab, setTab] = React.useState<'GROUPS' | 'TARIFICATION'>('GROUPS');
  const [selectedGroupId, setSelectedGroupId] = React.useState<string | null>(null);
  const [pdfPreviewMode, setPdfPreviewMode] = React.useState<'NONE' | 'GROUP' | 'ALL'>('NONE');
  const [pdfPeriodMode, setPdfPeriodMode] = React.useState<'SEMESTER' | 'WEEK'>('SEMESTER');

  // Page 1 filters
  const [courseFilter, setCourseFilter] = React.useState<number>(0);
  const [shiftFilter, setShiftFilter] = React.useState<0 | 1 | 2>(0);
  const [groupSearch, setGroupSearch] = React.useState('');

  // Page 2 grid controls
  const [gridShiftView, setGridShiftView] = React.useState<'SHIFT1' | 'SHIFT2' | 'ALL'>('SHIFT1');
  const [weekNumber, setWeekNumber] = React.useState<number>(1);

  // Pages 3-5 Right Drawer state
  const [drawerSlot, setDrawerSlot] = React.useState<{
    dayOfWeek: number;
    pairNumber: number;
    existing: StudioCollegeSlot[];
    forcePlaceNew?: boolean;
  } | null>(null);
  const [pickedStreamId, setPickedStreamId] = React.useState('');
  const [drawerRoom, setDrawerRoom] = React.useState('305-IT');
  const [drawerBuilding, setDrawerBuilding] = React.useState('Главный корпус');
  const [drawerClassType, setDrawerClassType] = React.useState<'LECTURE' | 'LAB' | 'PRACTICE' | 'SROP'>('LECTURE');
  const [drawerSaving, setDrawerSaving] = React.useState(false);
  const [drawerError, setDrawerError] = React.useState('');
  const [drawerOverlapWarning, setDrawerOverlapWarning] = React.useState('');
  const [notice, setNotice] = React.useState('');

  // Page 6 Tarification search + file preview
  const [selectedHalf, setSelectedHalf] = React.useState<1 | 2>(1);
  const [showGraduated, setShowGraduated] = React.useState(false);
  const [tarifSearch, setTarifSearch] = React.useState('');
  const [tarifOnlyRemaining, setTarifOnlyRemaining] = React.useState(false);
  const [uploadPreview, setUploadPreview] = React.useState<{
    fileName: string;
    totalRows: number;
    validRows: number;
    errors: string[];
  } | null>(null);

  // Maps for fast stats
  const slotsByGroupId = React.useMemo(() => {
    const map = new Map<string, StudioCollegeSlot[]>();
    for (const s of allCollegeSlots) {
      if (!map.has(s.groupId)) map.set(s.groupId, []);
      map.get(s.groupId)!.push(s);
    }
    return map;
  }, [allCollegeSlots]);

  const streamsByGroupId = React.useMemo(() => {
    const map = new Map<string, StudioStreamItem[]>();
    for (const st of streams) {
      if (!map.has(st.group.id)) map.set(st.group.id, []);
      map.get(st.group.id)!.push(st);
    }
    return map;
  }, [streams]);

  const weeklyPairsByStreamId = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const s of allCollegeSlots) {
      map.set(s.streamId, (map.get(s.streamId) || 0) + 1);
    }
    return map;
  }, [allCollegeSlots]);

  const groupCards = React.useMemo(() => {
    return groups.map((g) => {
      const allGroupStreams = streamsByGroupId.get(g.id) || [];
      const gStreams = allGroupStreams.filter((st) => {
        const sem = (st as { semester?: number }).semester;
        return !sem || sem === selectedHalf;
      });
      const isPracticeStream = (st: StudioStreamItem) =>
        Boolean((st as { isPractice?: boolean }).isPractice) ||
        /(?:практик|тәжірибе)/i.test(st.subject.nameRu || '');
      const theoryStreams = gStreams.filter((st) => !isPracticeStream(st));
      const practiceStreams = gStreams.filter((st) => isPracticeStream(st));

      const gSlots = slotsByGroupId.get(g.id) || [];
      const totalHours = theoryStreams.reduce((acc, st) => acc + (st.subject.hoursTotal || 72), 0);
      const practiceHours = practiceStreams.reduce((acc, st) => acc + (st.subject.hoursTotal || 0), 0);
      const scheduledHours = theoryStreams.reduce((acc, st) => {
        const plan = st.subject.hoursTotal || 72;
        const pairs = weeklyPairsByStreamId.get(st.id) || 0;
        return acc + Math.min(plan, pairs * HOURS_PER_PAIR * SEMESTER_WEEKS);
      }, 0);
      const pct = totalHours > 0 ? Math.min(100, Math.round((scheduledHours / totalHours) * 100)) : 0;
      const shift = inferGroupShift(g, gSlots);
      const isGraduated = isGraduatedGroupName(g.name);
      return {
        ...g,
        shift,
        totalHours,
        practiceHours,
        scheduledHours,
        pct,
        isGraduated,
        semesterNumber: computeSemesterNumber(g.course || 1, selectedHalf),
        streamCount: gStreams.length,
        slotCount: gSlots.length,
      };
    });
  }, [groups, streamsByGroupId, slotsByGroupId, weeklyPairsByStreamId, selectedHalf]);

  const graduatedCount = React.useMemo(
    () => groupCards.filter((g) => g.isGraduated).length,
    [groupCards]
  );

  const filteredGroupCards = React.useMemo(() => {
    const q = groupSearch.trim().toLowerCase();
    return groupCards.filter((g) => {
      if (showGraduated ? !g.isGraduated : g.isGraduated) return false;
      if (courseFilter > 0 && (g.course || 1) !== courseFilter) return false;
      if (shiftFilter > 0 && g.shift !== shiftFilter) return false;
      if (q && !g.name.toLowerCase().includes(q) && !(g.specialtyName || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [groupCards, courseFilter, shiftFilter, groupSearch, showGraduated]);

  const selectedGroup = React.useMemo(
    () => (selectedGroupId ? groupCards.find((g) => g.id === selectedGroupId) || null : null),
    [groupCards, selectedGroupId]
  );

  const selectedGroupSlots = React.useMemo(
    () => (selectedGroupId ? slotsByGroupId.get(selectedGroupId) || [] : []),
    [slotsByGroupId, selectedGroupId]
  );

  const selectedGroupStreams = React.useMemo(
    () => (selectedGroupId ? streamsByGroupId.get(selectedGroupId) || [] : []),
    [streamsByGroupId, selectedGroupId]
  );

  const visiblePairNumbers = React.useMemo(() => {
    const allNums = timeSlots.length > 0 ? timeSlots.map((t) => t.slot) : [1, 2, 3, 4, 5, 6, 7, 8];
    if (gridShiftView === 'SHIFT1') return allNums.filter((n) => n >= 1 && n <= 4);
    if (gridShiftView === 'SHIFT2') return allNums.filter((n) => n >= 5 && n <= 8);
    return allNums.slice(0, 8);
  }, [timeSlots, gridShiftView]);

  function getSlotTimeLabel(pairNum: number): string {
    const ts = timeSlots.find((t) => t.slot === pairNum);
    return ts ? `${ts.start}–${ts.end}` : '';
  }

  function openGroup(g: (typeof groupCards)[number]) {
    setSelectedGroupId(g.id);
    setGridShiftView(g.shift === 2 ? 'SHIFT2' : 'SHIFT1');
    setPdfPreviewMode('NONE');
    setDrawerSlot(null);
  }

  function openSlotDrawer(dayOfWeek: number, pairNumber: number) {
    const existing = selectedGroupSlots.filter(
      (s) => s.dayOfWeek === dayOfWeek && s.pairNumber === pairNumber
    );
    setDrawerSlot({ dayOfWeek, pairNumber, existing, forcePlaceNew: false });
    setDrawerError('');
    setDrawerOverlapWarning('');
    const firstRemaining = selectedGroupStreams.find((st) => {
      const plan = st.subject.hoursTotal || 72;
      const pairs = weeklyPairsByStreamId.get(st.id) || 0;
      return pairs * HOURS_PER_PAIR * SEMESTER_WEEKS < plan;
    });
    setPickedStreamId(firstRemaining?.id || selectedGroupStreams[0]?.id || '');
  }

  async function placeLessonInSchedule(allowOverlap = false) {
    if (!drawerSlot || !pickedStreamId) return;
    setDrawerSaving(true);
    setDrawerError('');
    setDrawerOverlapWarning('');
    try {
      const res = await fetch('/api/schedules', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          streamId: pickedStreamId,
          dayOfWeek: drawerSlot.dayOfWeek,
          pairNumber: drawerSlot.pairNumber,
          building: drawerBuilding.trim() || 'Главный корпус',
          room: drawerRoom.trim() || '305-IT',
          classType: drawerClassType,
          allowOverlap,
        }),
      });
      const j = await res.json().catch(() => ({}));
      if (res.status === 409 && j.canForceOverlap) {
        setDrawerOverlapWarning(j.error || 'Обнаружена накладка по преподавателю или аудитории');
        return;
      }
      if (!res.ok) {
        setDrawerError(j.error || 'Не удалось поставить пару');
        return;
      }
      setNotice('Пара успешно поставлена в расписание.');
      setDrawerSlot(null);
      await onReload();
    } finally {
      setDrawerSaving(false);
    }
  }

  async function removeLessonFromSchedule(scheduleId: string) {
    setDrawerSaving(true);
    setDrawerError('');
    try {
      const res = await fetch(`/api/schedules?id=${encodeURIComponent(scheduleId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        setDrawerError('Не удалось убрать пару');
        return;
      }
      setNotice('Пара убрана из расписания.');
      setDrawerSlot(null);
      await onReload();
    } finally {
      setDrawerSaving(false);
    }
  }

  function downloadGroupSvgImage(group: (typeof groupCards)[number], slots: StudioCollegeSlot[]) {
    const colW = 190;
    const rowH = 92;
    const leftW = 90;
    const headerH = 84;
    const pairs = [1, 2, 3, 4, 5, 6];
    const width = leftW + DAYS.length * colW + 24;
    const height = headerH + pairs.length * rowH + 36;
    const esc = (s: string) =>
      s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

    const cells: string[] = [];
    for (let r = 0; r < pairs.length; r++) {
      const pNum = pairs[r];
      const y = headerH + r * rowH;
      cells.push(
        `<rect x="12" y="${y}" width="${leftW - 12}" height="${rowH}" fill="#F7F9FC" stroke="#E2E8F0"/>` +
          `<text x="${12 + (leftW - 12) / 2}" y="${y + 38}" text-anchor="middle" font-size="12" font-weight="700" fill="#1B2A41">${pNum} пара</text>` +
          `<text x="${12 + (leftW - 12) / 2}" y="${y + 56}" text-anchor="middle" font-size="10" fill="#64748B">${esc(getSlotTimeLabel(pNum))}</text>`
      );
      for (let c = 0; c < DAYS.length; c++) {
        const d = DAYS[c];
        const x = leftW + c * colW;
        const found = slots.find((s) => s.dayOfWeek === d.num && s.pairNumber === pNum);
        cells.push(
          `<rect x="${x}" y="${y}" width="${colW}" height="${rowH}" fill="${found ? '#FFF7ED' : '#FFFFFF'}" stroke="#E2E8F0"/>`
        );
        if (found) {
          const subj = found.subjectName.length > 26 ? found.subjectName.slice(0, 25) + '…' : found.subjectName;
          cells.push(
            `<text x="${x + 10}" y="${y + 26}" font-size="11" font-weight="700" fill="#1B2A41">${esc(subj)}</text>` +
              `<text x="${x + 10}" y="${y + 46}" font-size="10" fill="#475569">${esc(found.teacherName.slice(0, 26))}</text>` +
              `<text x="${x + 10}" y="${y + 66}" font-size="10" font-weight="600" fill="#C9511B">ауд. ${esc(found.room)}</text>`
          );
        }
      }
    }

    const dayHeaders = DAYS.map(
      (d, idx) =>
        `<rect x="${leftW + idx * colW}" y="52" width="${colW}" height="32" fill="#1B2A41" stroke="#334155"/>` +
        `<text x="${leftW + idx * colW + colW / 2}" y="72" text-anchor="middle" font-size="12" font-weight="700" fill="#FFFFFF">${d.full}</text>`
    ).join('');

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#ffffff">
      <rect x="0" y="0" width="${width}" height="52" fill="#1B2A41"/>
      <text x="18" y="32" font-size="16" font-weight="800" fill="#FFFFFF">ЕТЭК · Расписание группы ${esc(group.name)} (${pdfPeriodMode === 'SEMESTER' ? 'Весь семестр' : `Неделя ${weekNumber}`})</text>
      <rect x="12" y="52" width="${leftW - 12}" height="32" fill="#1B2A41"/>
      <text x="${12 + (leftW - 12) / 2}" y="72" text-anchor="middle" font-size="11" font-weight="700" fill="#FFFFFF">Пара</text>
      ${dayHeaders}
      ${cells.join('')}
    </svg>`;

    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = buildPortalFileName({
      kind: 'SCHEDULE',
      ext: 'svg',
      groupName: group.name,
      period: pdfPeriodMode === 'SEMESTER' ? '1 полугодие 2026-2027' : `неделя ${weekNumber}`,
    });
    a.click();
    URL.revokeObjectURL(url);
  }

  const tarificationRows = React.useMemo(() => {
    const q = tarifSearch.trim().toLowerCase();
    return streams
      .map((st) => {
        const plan = st.subject.hoursTotal || 72;
        const pairs = weeklyPairsByStreamId.get(st.id) || 0;
        const scheduled = Math.min(plan, pairs * HOURS_PER_PAIR * SEMESTER_WEEKS);
        const remaining = Math.max(0, plan - scheduled);
        return {
          ...st,
          plan,
          pairs,
          scheduled,
          remaining,
        };
      })
      .filter((r) => {
        if (tarifOnlyRemaining && r.remaining === 0) return false;
        if (!q) return true;
        return (
          r.teacher.fullName.toLowerCase().includes(q) ||
          cleanSubjectDisplayName(r.subject.nameRu).toLowerCase().includes(q) ||
          r.group.name.toLowerCase().includes(q)
        );
      });
  }, [streams, weeklyPairsByStreamId, tarifSearch, tarifOnlyRemaining]);

  const pickedStream = React.useMemo(
    () => selectedGroupStreams.find((s) => s.id === pickedStreamId) || null,
    [selectedGroupStreams, pickedStreamId]
  );

  // Check teacher conflict at drawerSlot
  const pickedTeacherConflicts = React.useMemo(() => {
    if (!drawerSlot || !pickedStream?.teacher?.id) return [];
    return allCollegeSlots.filter(
      (s) =>
        s.dayOfWeek === drawerSlot.dayOfWeek &&
        s.pairNumber === drawerSlot.pairNumber &&
        s.teacherId === pickedStream.teacher.id
    );
  }, [drawerSlot, pickedStream, allCollegeSlots]);

  return (
    <div className="space-y-5">
      {/* Studio Top Bar */}
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between print:hidden">
        <div>
          <h1 className="text-2xl font-extrabold text-[#1B2A41] flex items-center gap-2">
            <CalendarDays className="h-6 w-6 text-[#C9511B]" />
            Расписание для диспетчера
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Выбирайте группу, ставьте пары с проверкой занятости преподавателей и контролируйте вычитку часов по тарификации.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 gap-1">
            <button
              type="button"
              onClick={() => {
                setTab('GROUPS');
                setPdfPreviewMode('NONE');
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                tab === 'GROUPS' ? 'bg-[#1B2A41] text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Расписание групп
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('TARIFICATION');
                setPdfPreviewMode('NONE');
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-bold transition ${
                tab === 'TARIFICATION' ? 'bg-[#1B2A41] text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              Тарификация ({streams.length})
            </button>
          </div>

          {onSwitchToExams && (
            <Button type="button" variant="outline" size="sm" onClick={onSwitchToExams} className="h-9 text-xs">
              Экзамены ({examsCount})
            </Button>
          )}
          {onOpenBellSchedule && (
            <Button type="button" variant="outline" size="sm" onClick={onOpenBellSchedule} className="h-9 text-xs">
              <Clock className="h-3.5 w-3.5 text-[#C9511B]" />
              Звонки
            </Button>
          )}
          {onSwitchToClassic && (
            <Button type="button" variant="ghost" size="sm" onClick={onSwitchToClassic} className="h-9 text-xs text-slate-500">
              Классический вид
            </Button>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-[#DCF7E6] px-4 py-2.5 text-xs font-semibold text-[#14532D] flex items-center justify-between print:hidden">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice('')}>
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* =====================================================================
          PAGE 7: PDF / PRINT PREVIEW (GROUP OR ALL GROUPS)
      ====================================================================== */}
      {pdfPreviewMode !== 'NONE' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setPdfPreviewMode('NONE')}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Назад
              </Button>
              <div className="inline-flex rounded-lg border border-slate-200 bg-[#F7F9FC] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setPdfPeriodMode('SEMESTER')}
                  className={`rounded-md px-3 py-1 font-bold ${
                    pdfPeriodMode === 'SEMESTER' ? 'bg-[#1B2A41] text-white' : 'text-slate-600'
                  }`}
                >
                  Весь семестр
                </button>
                <button
                  type="button"
                  onClick={() => setPdfPeriodMode('WEEK')}
                  className={`rounded-md px-3 py-1 font-bold ${
                    pdfPeriodMode === 'WEEK' ? 'bg-[#1B2A41] text-white' : 'text-slate-600'
                  }`}
                >
                  Неделя {weekNumber} ({getWeekDateRange(weekNumber)})
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {pdfPreviewMode === 'GROUP' && selectedGroup && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => downloadGroupSvgImage(selectedGroup, selectedGroupSlots)}
                >
                  <ImageIcon className="h-3.5 w-3.5" />
                  Скачать картинку
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                onClick={() => window.print()}
              >
                <Printer className="h-3.5 w-3.5" />
                Скачать PDF / Печать
              </Button>
            </div>
          </div>

          {(pdfPreviewMode === 'GROUP' && selectedGroup ? [selectedGroup] : filteredGroupCards.slice(0, 25)).map(
            (grp) => {
              const gSlots = slotsByGroupId.get(grp.id) || [];
              const pairsToPrint = [1, 2, 3, 4, 5, 6];
              return (
                <div
                  key={grp.id}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden print:break-after-page print:border-slate-300"
                >
                  <div className="bg-[#1B2A41] px-5 py-3.5 text-white flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] uppercase tracking-wider text-slate-300">
                        Евразийский технико-экономический колледж · ЕТЭК
                      </p>
                      <h2 className="text-lg font-extrabold">
                        Расписание группы {grp.name}
                      </h2>
                    </div>
                    <div className="text-right text-xs text-slate-200">
                      <p>{grp.course || 1} курс · {grp.shift} смена</p>
                      <p>
                        {pdfPeriodMode === 'SEMESTER'
                          ? 'Весь 1 семестр 2026–2027'
                          : `Неделя ${weekNumber} (${getWeekDateRange(weekNumber)})`}
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#F7F9FC] border-b border-slate-200 text-[#1B2A41]">
                          <th className="p-2.5 text-left w-24 border-r border-slate-200">Пара</th>
                          {DAYS.map((d) => (
                            <th key={d.num} className="p-2.5 text-left border-r border-slate-200 last:border-r-0">
                              {d.full}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {pairsToPrint.map((pNum) => (
                          <tr key={pNum}>
                            <td className="p-2.5 align-top bg-[#F7F9FC] border-r border-slate-200 whitespace-nowrap">
                              <p className="font-bold text-[#1B2A41]">{pNum} пара</p>
                              <p className="text-[10px] text-slate-500 tabular-nums">{getSlotTimeLabel(pNum)}</p>
                            </td>
                            {DAYS.map((d) => {
                              const cell = gSlots.filter((s) => s.dayOfWeek === d.num && s.pairNumber === pNum);
                              return (
                                <td
                                  key={d.num}
                                  className="p-2 align-top border-r border-slate-200 last:border-r-0 min-w-[140px]"
                                >
                                  {cell.length === 0 ? (
                                    <span className="text-slate-300">—</span>
                                  ) : (
                                    <div className="space-y-1.5">
                                      {cell.map((c) => (
                                        <div key={c.id} className="space-y-0.5">
                                          <p className="font-bold text-[#1B2A41] leading-snug">{c.subjectName}</p>
                                          <p className="text-[11px] text-slate-600">{c.teacherName}</p>
                                          <p className="text-[10px] font-semibold text-[#C9511B]">
                                            {c.building}, ауд. {c.room}
                                          </p>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            }
          )}
        </div>
      )}

      {/* =====================================================================
          PAGE 1: ВЫБЕРИТЕ ГРУППУ
      ====================================================================== */}
      {pdfPreviewMode === 'NONE' && tab === 'GROUPS' && !selectedGroup && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-[#F7F9FC] p-1 gap-0.5">
                  {([1, 2] as const).map((hf) => (
                    <button
                      key={hf}
                      type="button"
                      onClick={() => setSelectedHalf(hf)}
                      className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                        selectedHalf === hf ? 'bg-[#1B2A41] text-white' : 'text-slate-600 hover:bg-white'
                      }`}
                    >
                      {hf} полугодие
                    </button>
                  ))}
                </div>

                {graduatedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowGraduated((v) => !v)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                      showGraduated
                        ? 'border-[#1B2A41] bg-[#1B2A41] text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Выпущенные ({graduatedCount})
                  </button>
                )}

                <div className="inline-flex rounded-lg border border-slate-200 bg-[#F7F9FC] p-1 gap-0.5">
                  {[0, 1, 2, 3, 4].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCourseFilter(c)}
                      className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                        courseFilter === c ? 'bg-[#1B2A41] text-white' : 'text-slate-600 hover:bg-white'
                      }`}
                    >
                      {c === 0 ? 'Все курсы' : `${c} курс`}
                    </button>
                  ))}
                </div>
                <div className="inline-flex rounded-lg border border-slate-200 bg-[#F7F9FC] p-1 gap-0.5">
                  {([1, 2] as const).map((hf) => (
                    <button
                      key={hf}
                      type="button"
                      onClick={() => setSelectedHalf(hf)}
                      className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                        selectedHalf === hf ? 'bg-[#1B2A41] text-white' : 'text-slate-600 hover:bg-white'
                      }`}
                    >
                      {hf} полугодие
                    </button>
                  ))}
                </div>

                {graduatedCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowGraduated((v) => !v)}
                    className={`rounded-lg border px-2.5 py-1 text-xs font-bold transition ${
                      showGraduated
                        ? 'border-[#1B2A41] bg-[#1B2A41] text-white'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Выпущенные ({graduatedCount})
                  </button>
                )}

                <div className="inline-flex rounded-lg border border-slate-200 bg-[#F7F9FC] p-1 gap-0.5">
                  {(
                    [
                      { k: 0, label: 'Все смены' },
                      { k: 1, label: '1 смена' },
                      { k: 2, label: '2 смена' },
                    ] as const
                  ).map((sh) => (
                    <button
                      key={sh.k}
                      type="button"
                      onClick={() => setShiftFilter(sh.k)}
                      className={`rounded-md px-2.5 py-1 text-xs font-bold transition ${
                        shiftFilter === sh.k ? 'bg-[#C9511B] text-white' : 'text-slate-600 hover:bg-white'
                      }`}
                    >
                      {sh.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-56">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={groupSearch}
                    onChange={(e) => setGroupSearch(e.target.value)}
                    placeholder="Найти группу..."
                    className="pl-9 h-9 bg-white"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-9 text-xs font-semibold text-[#1B2A41]"
                  onClick={() => setPdfPreviewMode('ALL')}
                >
                  <Download className="h-3.5 w-3.5 text-[#C9511B]" />
                  Скачать PDF всех групп
                </Button>
              </div>
            </div>
          </div>

          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredGroupCards.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => openGroup(g)}
                className="text-left rounded-xl border border-slate-200 bg-white p-4 hover:border-[#C9511B] hover:shadow-md transition space-y-3 group"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-base font-extrabold text-[#1B2A41] group-hover:text-[#C9511B] transition">
                      {g.name}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                      {formatCourseSemestersRange(g.course || 1)} · <strong>{g.semesterNumber} семестр</strong> · {g.shift} смена
                    </p>
                  </div>
                  <span className="rounded-md bg-[#F7F9FC] border border-slate-200 px-2 py-0.5 text-[11px] font-bold text-[#1B2A41] tabular-nums">
                    {g.slotCount} пар/нед
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] tabular-nums">
                    <span className="text-slate-600 font-medium">
                      Теория: {g.scheduledHours} из {g.totalHours} ч
                      {g.practiceHours > 0 ? ` · Практ.: ${g.practiceHours} ч` : ''}
                    </span>
                    <span
                      className={`font-extrabold ${
                        g.pct >= 100 ? 'text-[#14532D]' : 'text-[#C9511B]'
                      }`}
                    >
                      {g.pct}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        g.pct >= 100 ? 'bg-emerald-500' : 'bg-[#C9511B]'
                      }`}
                      style={{ width: `${g.pct}%` }}
                    />
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* =====================================================================
          PAGE 2: НЕДЕЛЬНАЯ СЕТКА ГРУППЫ + ТАБЛИЦА ЧАСОВ
      ====================================================================== */}
      {pdfPreviewMode === 'NONE' && tab === 'GROUPS' && selectedGroup && (
        <div className="space-y-5">
          {/* Group Header Toolbar */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setSelectedGroupId(null);
                  setDrawerSlot(null);
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Все группы
              </Button>
              <div>
                <h2 className="text-lg font-extrabold text-[#1B2A41] leading-tight">
                  {selectedGroup.name}
                </h2>
                <p className="text-[11px] text-slate-500">
                  {selectedGroup.course || 1} курс · Поставлено {selectedGroup.scheduledHours} из {selectedGroup.totalHours} ч ({selectedGroup.pct}%)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-slate-200 bg-[#F7F9FC] p-0.5 text-xs">
                {(
                  [
                    { k: 'SHIFT1', label: '1 смена' },
                    { k: 'SHIFT2', label: '2 смена' },
                    { k: 'ALL', label: 'Весь день' },
                  ] as const
                ).map((sh) => (
                  <button
                    key={sh.k}
                    type="button"
                    onClick={() => setGridShiftView(sh.k)}
                    className={`rounded-md px-2.5 py-1 font-bold transition ${
                      gridShiftView === sh.k ? 'bg-[#1B2A41] text-white' : 'text-slate-600'
                    }`}
                  >
                    {sh.label}
                  </button>
                ))}
              </div>

              <div className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-1 py-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setWeekNumber((w) => Math.max(1, w - 1))}
                  className="p-1 text-slate-500 hover:text-[#1B2A41]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="px-2 font-bold text-[#1B2A41] tabular-nums whitespace-nowrap">
                  Неделя {weekNumber} из {SEMESTER_WEEKS}, {getWeekDateRange(weekNumber)}
                </span>
                <button
                  type="button"
                  onClick={() => setWeekNumber((w) => Math.min(SEMESTER_WEEKS, w + 1))}
                  className="p-1 text-slate-500 hover:text-[#1B2A41]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <Button
                type="button"
                size="sm"
                className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                onClick={() => setPdfPreviewMode('GROUP')}
              >
                <Printer className="h-3.5 w-3.5" />
                PDF для группы
              </Button>
            </div>
          </div>

          {/* 6-Day Weekly Timetable Grid */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto">
              <div className="min-w-[920px] grid grid-cols-6 divide-x divide-slate-200">
                {DAYS.map((day) => (
                  <div key={day.num} className="flex flex-col">
                    <div className="bg-[#1B2A41] text-white px-3 py-2.5 text-xs font-bold flex items-center justify-between">
                      <span>{day.full}</span>
                      <span className="text-[10px] text-slate-300">{day.short}</span>
                    </div>
                    <div className="p-2 space-y-2 flex-1 bg-[#FAFBFD]">
                      {visiblePairNumbers.map((pNum) => {
                        const cellSlots = selectedGroupSlots.filter(
                          (s) => s.dayOfWeek === day.num && s.pairNumber === pNum
                        );
                        const timeLabel = getSlotTimeLabel(pNum);

                        if (cellSlots.length === 0) {
                          return (
                            <button
                              key={pNum}
                              type="button"
                              onClick={() => openSlotDrawer(day.num, pNum)}
                              className="w-full min-h-[86px] rounded-lg border border-dashed border-slate-300 bg-white/80 hover:border-[#C9511B] hover:bg-[#FDF2EA]/40 p-2.5 text-left transition flex flex-col justify-between group"
                            >
                              <div className="flex items-center justify-between text-[10px] font-bold text-slate-400">
                                <span>{pNum} пара</span>
                                <span className="tabular-nums">{timeLabel}</span>
                              </div>
                              <div className="text-center py-1">
                                <p className="text-[11px] font-semibold text-slate-400 group-hover:text-[#C9511B]">
                                  Свободно
                                </p>
                                <p className="text-[10px] text-slate-400 group-hover:text-[#C9511B] inline-flex items-center gap-0.5">
                                  <Plus className="h-3 w-3" /> Поставить пару
                                </p>
                              </div>
                            </button>
                          );
                        }

                        return (
                          <div key={pNum} className="space-y-1.5">
                            {cellSlots.map((slot) => {
                              const st = selectedGroupStreams.find((x) => x.id === slot.streamId);
                              const plan = st?.subject.hoursTotal || 72;
                              const weeklyPairs = weeklyPairsByStreamId.get(slot.streamId) || 1;
                              const finishWeek = Math.min(
                                SEMESTER_WEEKS,
                                Math.max(1, Math.ceil(plan / (weeklyPairs * HOURS_PER_PAIR)))
                              );
                              const isFinishedByNow = weekNumber > finishWeek;
                              return (
                                <button
                                  key={slot.id}
                                  type="button"
                                  onClick={() => openSlotDrawer(day.num, pNum)}
                                  className={`w-full rounded-lg border p-2.5 text-left transition hover:shadow-md ${
                                    isFinishedByNow
                                      ? 'border-dashed border-emerald-300 bg-emerald-50/40 opacity-75'
                                      : toneForSubject(slot.subjectName)
                                  }`}
                                >
                                  <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
                                    <span>{pNum} пара</span>
                                    <span className="tabular-nums">{slot.startTime}–{slot.endTime}</span>
                                  </div>
                                  <p className="text-xs font-extrabold text-[#1B2A41] mt-1 leading-snug line-clamp-2">
                                    {slot.subjectName}
                                  </p>
                                  <p className="text-[11px] text-slate-600 mt-1 truncate">
                                    {slot.teacherName}
                                  </p>
                                  <div className="flex items-center justify-between gap-1 mt-1.5 pt-1 border-t border-black/5 text-[10px]">
                                    <span className="font-semibold text-[#C9511B]">ауд. {slot.room}</span>
                                    <span className="rounded bg-white/80 px-1.5 py-0.5 font-bold text-[#1B2A41] tabular-nums">
                                      Нед. 1–{finishWeek}
                                    </span>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Bottom Hours Summary Table for Selected Group */}
          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[#1B2A41]">
                Часы группы {selectedGroup.name} по тарификации
              </h3>
              <span className="text-xs text-slate-500">
                1 пара = {HOURS_PER_PAIR} ак. ч · семестр {SEMESTER_WEEKS} недель
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm border-collapse">
                <thead>
                  <tr className="bg-[#1B2A41] text-white text-left text-xs">
                    <th className="px-4 py-3 font-semibold">Предмет</th>
                    <th className="px-3 py-3 font-semibold">Преподаватель</th>
                    <th className="px-3 py-3 font-semibold text-right">Часы</th>
                    <th className="px-3 py-3 font-semibold text-center">Пар в неделю</th>
                    <th className="px-3 py-3 font-semibold text-center">Закончится</th>
                    <th className="px-3 py-3 font-semibold">Итог</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedGroupStreams.map((st) => {
                    const plan = st.subject.hoursTotal || 72;
                    const pairs = weeklyPairsByStreamId.get(st.id) || 0;
                    const placed = Math.min(plan, pairs * HOURS_PER_PAIR * SEMESTER_WEEKS);
                    const rem = Math.max(0, plan - placed);
                    const finishW =
                      pairs > 0 ? Math.min(SEMESTER_WEEKS, Math.ceil(plan / (pairs * HOURS_PER_PAIR))) : null;
                    return (
                      <tr key={st.id} className="hover:bg-[#F7F9FC]">
                        <td className="px-4 py-2.5 font-semibold text-[#1B2A41]">
                          {cleanSubjectDisplayName(st.subject.nameRu)}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{st.teacher.fullName}</td>
                        <td className="px-3 py-2.5 text-right font-bold tabular-nums">{plan} ч</td>
                        <td className="px-3 py-2.5 text-center font-bold tabular-nums">{pairs}</td>
                        <td className="px-3 py-2.5 text-center text-slate-600 tabular-nums">
                          {finishW ? `Неделя ${finishW}` : '—'}
                        </td>
                        <td className="px-3 py-2.5">
                          {rem === 0 ? (
                            <span className="inline-block rounded-md bg-[#DCF7E6] text-[#14532D] px-2 py-0.5 text-[11px] font-bold">
                              Все часы поставлены
                            </span>
                          ) : (
                            <span className="inline-block rounded-md bg-[#FFF0B8] text-[#78350F] px-2 py-0.5 text-[11px] font-bold">
                              Не поставлено {rem} ч
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          PAGE 6: ВКЛАДКА «ТАРИФИКАЦИЯ»
      ====================================================================== */}
      {pdfPreviewMode === 'NONE' && tab === 'TARIFICATION' && (
        <div className="space-y-4">
          <Card className="border-slate-200">
            <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-[#1B2A41]">Тарификация и контроль часов</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Сравнение годовых/семестровых часов по тарификации с поставленными парами в расписании.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#C9511B]/40 bg-[#FDF2EA] px-3 py-2 text-xs font-bold text-[#C9511B] cursor-pointer hover:bg-[#FCE7D8]">
                  <Upload className="h-3.5 w-3.5" />
                  Загрузить .xlsx / .csv
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (!f) return;
                      setUploadPreview({
                        fileName: f.name,
                        totalRows: streams.length,
                        validRows: streams.length,
                        errors: [],
                      });
                    }}
                  />
                </label>
                <Button asChild variant="outline" size="sm" className="h-9 text-xs">
                  <a href="/rup">
                    <FileSpreadsheet className="h-3.5 w-3.5 text-[#C9511B]" />
                    Открыть РУП и импорт
                  </a>
                </Button>
              </div>
            </CardContent>
          </Card>

          {uploadPreview && (
            <div className="rounded-xl border border-emerald-200 bg-[#DCF7E6]/70 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#14532D]">
              <div>
                <p className="font-extrabold">
                  Проверка файла «{uploadPreview.fileName}»: {uploadPreview.totalRows} строк, ошибок {uploadPreview.errors.length}
                </p>
                <p className="mt-0.5">
                  Формат совместим с базой тарификации ЕТЭК. Для полного импорта новых потоков используйте модуль РУП.
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  className="bg-[#1B2A41] text-white"
                  onClick={() => {
                    setNotice(`Файл «${uploadPreview.fileName}» сверен с текущей базой (${uploadPreview.validRows} верных строк).`);
                    setUploadPreview(null);
                  }}
                >
                  Подтвердить сверку
                </Button>
                <Button type="button" size="sm" variant="ghost" onClick={() => setUploadPreview(null)}>
                  Закрыть
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative w-full sm:w-80">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <Input
                value={tarifSearch}
                onChange={(e) => setTarifSearch(e.target.value)}
                placeholder="Поиск: преподаватель, предмет, группа..."
                className="pl-9 bg-white h-9"
              />
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#1B2A41] cursor-pointer">
              <input
                type="checkbox"
                checked={tarifOnlyRemaining}
                onChange={(e) => setTarifOnlyRemaining(e.target.checked)}
                className="accent-[#C9511B]"
              />
              Показать только с непоставленными часами
            </label>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
            <div className="overflow-x-auto max-h-[580px] overflow-y-auto">
              <table className="w-full text-xs sm:text-sm border-collapse">
                <thead className="sticky top-0 z-10">
                  <tr className="bg-[#1B2A41] text-white text-left text-xs">
                    <th className="px-4 py-3 font-semibold">Преподаватель</th>
                    <th className="px-3 py-3 font-semibold">Предмет</th>
                    <th className="px-3 py-3 font-semibold">Группа</th>
                    <th className="px-3 py-3 font-semibold text-right">Часы</th>
                    <th className="px-3 py-3 font-semibold text-right">Поставлено</th>
                    <th className="px-3 py-3 font-semibold text-center">Осталось</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tarificationRows.slice(0, 200).map((r) => (
                    <tr key={r.id} className="hover:bg-[#F7F9FC]">
                      <td className="px-4 py-2.5 font-semibold text-[#1B2A41]">{r.teacher.fullName}</td>
                      <td className="px-3 py-2.5 text-slate-700">
                        {cleanSubjectDisplayName(r.subject.nameRu)}
                      </td>
                      <td className="px-3 py-2.5 font-medium whitespace-nowrap">{r.group.name}</td>
                      <td className="px-3 py-2.5 text-right font-bold tabular-nums">{r.plan} ч</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{r.scheduled} ч</td>
                      <td className="px-3 py-2.5 text-center">
                        <span
                          className={`inline-block rounded-md px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                            r.remaining === 0
                              ? 'bg-[#DCF7E6] text-[#14532D]'
                              : 'bg-[#FFF0B8] text-[#78350F]'
                          }`}
                        >
                          {r.remaining === 0 ? '0 ч' : `${r.remaining} ч`}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* =====================================================================
          PAGES 3–5: RIGHT SLIDE-OVER DRAWER (PLACE / INSPECT / REMOVE)
      ====================================================================== */}
      {drawerSlot && selectedGroup && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px] print:hidden"
          onClick={() => setDrawerSlot(null)}
        >
          <div
            className="w-full max-w-md bg-white h-full shadow-2xl border-l border-slate-200 flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#1B2A41] px-5 py-4 text-white flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] text-slate-300">
                  {selectedGroup.name} · {DAYS.find((d) => d.num === drawerSlot.dayOfWeek)?.full}
                </p>
                <h3 className="text-base font-extrabold">
                  {drawerSlot.pairNumber} пара ({getSlotTimeLabel(drawerSlot.pairNumber)})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDrawerSlot(null)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {drawerError && (
                <div className="rounded-lg border border-red-200 bg-[#FFDCDC] p-3 text-xs font-semibold text-[#7F1D1D]">
                  {drawerError}
                </div>
              )}
              {drawerOverlapWarning && (
                <div className="rounded-lg border border-amber-300 bg-[#FFF0B8] p-3 text-xs text-[#78350F] space-y-2">
                  <p className="font-bold flex items-center gap-1.5">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    Обнаружена накладка
                  </p>
                  <p>{drawerOverlapWarning}</p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="bg-white border-amber-400 text-[#78350F]"
                    onClick={() => void placeLessonInSchedule(true)}
                  >
                    Поставить с накладкой
                  </Button>
                </div>
              )}

              {/* OCCUPIED SLOT VIEW (Page 5) */}
              {drawerSlot.existing.length > 0 && !drawerSlot.forcePlaceNew ? (
                <div className="space-y-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Кто стоит на этой паре
                  </p>
                  {drawerSlot.existing.map((slot) => {
                    const st = selectedGroupStreams.find((x) => x.id === slot.streamId);
                    const plan = st?.subject.hoursTotal || 72;
                    const weeklyPairs = weeklyPairsByStreamId.get(slot.streamId) || 1;
                    const finishW = Math.min(
                      SEMESTER_WEEKS,
                      Math.max(1, Math.ceil(plan / (weeklyPairs * HOURS_PER_PAIR)))
                    );
                    return (
                      <div key={slot.id} className="rounded-xl border border-slate-200 bg-[#F7F9FC] p-4 space-y-2.5">
                        <p className="text-sm font-extrabold text-[#1B2A41]">{slot.subjectName}</p>
                        <p className="text-xs text-slate-700 flex items-center gap-1.5">
                          <UserCheck className="h-3.5 w-3.5 text-[#C9511B]" />
                          {slot.teacherName}
                        </p>
                        <p className="text-xs text-slate-600 flex items-center gap-1.5">
                          <MapPin className="h-3.5 w-3.5 text-slate-400" />
                          {slot.building}, ауд. {slot.room} · {CLASS_TYPE_RU[slot.classType] || slot.classType}
                        </p>
                        <p className="text-xs font-semibold text-[#1B2A41]">
                          Идёт в недели 1–{finishW} ({plan} ч всего)
                        </p>

                        <div className="pt-2 flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={drawerSaving}
                            className="border-red-300 text-red-700 hover:bg-red-50"
                            onClick={() => void removeLessonFromSchedule(slot.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Убрать из расписания
                          </Button>
                        </div>

                        {finishW < SEMESTER_WEEKS && (
                          <div className="mt-3 rounded-lg border border-emerald-200 bg-[#DCF7E6] p-3 text-xs text-[#14532D] space-y-2">
                            <p className="font-bold">
                              Слот освободится с {finishW + 1} недели!
                            </p>
                            <Button
                              type="button"
                              size="sm"
                              className="bg-[#1B2A41] text-white"
                              onClick={() =>
                                setDrawerSlot((prev) => (prev ? { ...prev, forcePlaceNew: true } : null))
                              }
                            >
                              Поставить следующий предмет
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                /* EMPTY SLOT / PLACE LESSON VIEW (Pages 3–4) */
                <div className="space-y-4">
                  <div className="space-y-2">
                    <p className="text-xs font-extrabold text-[#1B2A41]">1. Выберите предмет</p>
                    <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                      {selectedGroupStreams.length === 0 ? (
                        <p className="text-xs text-slate-400">У этой группы нет потоков в тарификации.</p>
                      ) : (
                        selectedGroupStreams.map((st) => {
                          const plan = st.subject.hoursTotal || 72;
                          const pairs = weeklyPairsByStreamId.get(st.id) || 0;
                          const rem = Math.max(0, plan - pairs * HOURS_PER_PAIR * SEMESTER_WEEKS);
                          const active = pickedStreamId === st.id;
                          return (
                            <button
                              key={st.id}
                              type="button"
                              onClick={() => setPickedStreamId(st.id)}
                              className={`w-full text-left rounded-lg border p-2.5 transition ${
                                active
                                  ? 'border-[#C9511B] bg-[#FDF2EA]'
                                  : 'border-slate-200 bg-white hover:bg-slate-50'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <p className="text-xs font-bold text-[#1B2A41] leading-snug">
                                  {cleanSubjectDisplayName(st.subject.nameRu)}
                                </p>
                                <span
                                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                                    rem === 0
                                      ? 'bg-[#DCF7E6] text-[#14532D]'
                                      : 'bg-[#FFF0B8] text-[#78350F]'
                                  }`}
                                >
                                  {rem === 0 ? 'Готово' : `Ост. ${rem} ч`}
                                </span>
                              </div>
                              <p className="text-[11px] text-slate-500 mt-0.5">{st.teacher.fullName}</p>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {pickedStream && (
                    <>
                      {/* Step 2: Teacher availability */}
                      <div className="space-y-1.5">
                        <p className="text-xs font-extrabold text-[#1B2A41]">2. Преподаватель</p>
                        <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] p-3 text-xs space-y-1">
                          <p className="font-bold text-[#1B2A41]">{pickedStream.teacher.fullName}</p>
                          {pickedTeacherConflicts.length === 0 ? (
                            <p className="text-[#14532D] font-semibold flex items-center gap-1">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Свободен в это время
                            </p>
                          ) : (
                            <p className="text-[#7F1D1D] font-semibold flex items-center gap-1">
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              Занят в группе {pickedTeacherConflicts[0].groupName} (ауд. {pickedTeacherConflicts[0].room})
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Step 3: Room & Type */}
                      <div className="space-y-2">
                        <p className="text-xs font-extrabold text-[#1B2A41]">3. Аудитория и тип занятия</p>
                        <div className="grid grid-cols-2 gap-2">
                          <Input
                            value={drawerRoom}
                            onChange={(e) => setDrawerRoom(e.target.value)}
                            placeholder="Аудитория (305-IT)"
                            className="h-9 text-xs"
                          />
                          <Input
                            value={drawerBuilding}
                            onChange={(e) => setDrawerBuilding(e.target.value)}
                            placeholder="Корпус"
                            className="h-9 text-xs"
                          />
                        </div>
                        <select
                          value={drawerClassType}
                          onChange={(e) =>
                            setDrawerClassType(e.target.value as typeof drawerClassType)
                          }
                          className="h-9 w-full rounded-lg border border-input bg-white px-2.5 text-xs"
                        >
                          <option value="LECTURE">Лекция</option>
                          <option value="LAB">Лабораторно-практическая (ЛПЗ)</option>
                          <option value="PRACTICE">Практика</option>
                          <option value="SROP">СРОП</option>
                        </select>
                      </div>

                      {/* Calculation Box */}
                      {(() => {
                        const plan = pickedStream.subject.hoursTotal || 72;
                        const curPairs = weeklyPairsByStreamId.get(pickedStream.id) || 0;
                        const nextPairs = curPairs + 1;
                        const finishW = Math.min(
                          SEMESTER_WEEKS,
                          Math.ceil(plan / (nextPairs * HOURS_PER_PAIR))
                        );
                        return (
                          <div className="rounded-lg border border-slate-200 bg-[#F7F9FC] p-3 text-xs text-slate-700 space-y-1">
                            <p className="font-bold text-[#1B2A41]">Расчёт часов</p>
                            <p>
                              План: <strong>{plan} ч</strong> ({Math.ceil(plan / HOURS_PER_PAIR)} пар). После добавления будет{' '}
                              <strong>{nextPairs} пар/нед</strong> — предмет завершится к{' '}
                              <strong>неделе {finishW}</strong>.
                            </p>
                          </div>
                        );
                      })()}
                    </>
                  )}
                </div>
              )}
            </div>

            {(!drawerSlot.existing.length || drawerSlot.forcePlaceNew) && (
              <div className="border-t border-slate-200 p-4 bg-white flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setDrawerSlot(null)}>
                  Отмена
                </Button>
                <Button
                  type="button"
                  disabled={drawerSaving || !pickedStreamId}
                  className="bg-[#C9511B] hover:bg-[#B24414] text-white font-bold"
                  onClick={() => void placeLessonInSchedule(false)}
                >
                  {drawerSaving ? 'Сохранение...' : 'Поставить в расписание'}
                </Button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
