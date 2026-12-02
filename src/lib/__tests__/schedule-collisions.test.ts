import { describe, expect, it } from 'vitest';
import {
  detectScheduleCollisions,
  ScheduleSlotCandidate,
} from '../schedule-collisions';

describe('Schedule Collision Detection', () => {
  const existing: ScheduleSlotCandidate[] = [
    {
      id: 'slot-1',
      streamId: 'stream-a',
      dayOfWeek: 1,
      pairNumber: 2,
      building: 'Главный корпус',
      room: '305',
      weekType: 'NUMERATOR',
      teacherId: 'teacher-1',
      groupId: 'group-1',
      subgroup: 1,
      semester: 1,
      academicYear: '2026-2027',
    },
  ];

  it('blocks double-booking same teacher, room, or overlapping subgroup', () => {
    const conflicts = detectScheduleCollisions(
      {
        streamId: 'stream-b',
        dayOfWeek: 1,
        pairNumber: 2,
        building: 'Главный корпус',
        room: '305',
        weekType: 'ALL',
        teacherId: 'teacher-1',
        groupId: 'group-1',
        subgroup: 0,
        semester: 1,
        academicYear: '2026-2027',
      },
      existing
    );

    expect(conflicts.map((c) => c.conflictType)).toEqual([
      'TEACHER',
      'ROOM',
      'GROUP',
    ]);
  });

  it('allows denominator when only numerator is booked, and subgroup 2 when subgroup 1 is booked', () => {
    const denominatorOk = detectScheduleCollisions(
      {
        streamId: 'stream-b',
        dayOfWeek: 1,
        pairNumber: 2,
        building: 'Главный корпус',
        room: '305',
        weekType: 'DENOMINATOR',
        teacherId: 'teacher-1',
        groupId: 'group-1',
        subgroup: 1,
        semester: 1,
        academicYear: '2026-2027',
      },
      existing
    );
    expect(denominatorOk).toHaveLength(0);

    const subgroup2Ok = detectScheduleCollisions(
      {
        streamId: 'stream-c',
        dayOfWeek: 1,
        pairNumber: 2,
        building: 'Главный корпус',
        room: '306',
        weekType: 'NUMERATOR',
        teacherId: 'teacher-2',
        groupId: 'group-1',
        subgroup: 2,
        semester: 1,
        academicYear: '2026-2027',
      },
      existing
    );
    expect(subgroup2Ok).toHaveLength(0);
  });
});
