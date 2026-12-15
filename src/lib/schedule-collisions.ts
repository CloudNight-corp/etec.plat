export type ScheduleWeekType = 'ALL' | 'NUMERATOR' | 'DENOMINATOR';

export interface ScheduleSlotCandidate {
  id?: string;
  streamId: string;
  dayOfWeek: number;
  pairNumber: number;
  building: string;
  room: string;
  weekType: ScheduleWeekType;
  teacherId: string;
  groupId: string;
  subgroup: number; // 0 = full group, 1 = subgroup 1, 2 = subgroup 2
  semester: number;
  academicYear: string;
}

export interface ScheduleCollision {
  conflictType: 'TEACHER' | 'ROOM' | 'GROUP';
  existingScheduleId: string;
  message: string;
}

export function weeksOverlap(a: ScheduleWeekType, b: ScheduleWeekType): boolean {
  if (a === 'ALL' || b === 'ALL') return true;
  return a === b;
}

export function subgroupsOverlap(a: number, b: number): boolean {
  if (a === 0 || b === 0) return true;
  return a === b;
}

export function detectScheduleCollisions(
  candidate: ScheduleSlotCandidate,
  existingSlots: ScheduleSlotCandidate[]
): ScheduleCollision[] {
  const collisions: ScheduleCollision[] = [];

  for (const slot of existingSlots) {
    if (candidate.id && slot.id === candidate.id) continue;
    if (slot.academicYear !== candidate.academicYear) continue;
    if (slot.semester !== candidate.semester) continue;
    if (slot.dayOfWeek !== candidate.dayOfWeek) continue;
    if (slot.pairNumber !== candidate.pairNumber) continue;
    if (!weeksOverlap(candidate.weekType, slot.weekType)) continue;

    if (slot.teacherId === candidate.teacherId) {
      collisions.push({
        conflictType: 'TEACHER',
        existingScheduleId: slot.id ?? '',
        message: 'Преподаватель уже занят в это время и неделю',
      });
    }

    if (
      slot.building.trim().toLowerCase() ===
        candidate.building.trim().toLowerCase() &&
      slot.room.trim().toLowerCase() === candidate.room.trim().toLowerCase()
    ) {
      collisions.push({
        conflictType: 'ROOM',
        existingScheduleId: slot.id ?? '',
        message: `Аудитория ${candidate.building}-${candidate.room} уже занята`,
      });
    }

    if (
      slot.groupId === candidate.groupId &&
      subgroupsOverlap(candidate.subgroup, slot.subgroup)
    ) {
      collisions.push({
        conflictType: 'GROUP',
        existingScheduleId: slot.id ?? '',
        message: 'У учебной группы / подгруппы уже назначено занятие в это время',
      });
    }
  }

  return collisions;
}

export const PAIR_TIMES: Record<number, { start: string; end: string }> = {
  1: { start: '08:00', end: '09:00' },
  2: { start: '09:10', end: '10:10' },
  3: { start: '10:20', end: '11:20' },
  4: { start: '11:30', end: '12:30' },
  5: { start: '12:40', end: '13:40' },
  6: { start: '14:00', end: '15:00' },
  7: { start: '15:10', end: '16:10' },
  8: { start: '16:20', end: '17:20' },
};
