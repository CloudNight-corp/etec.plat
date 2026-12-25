import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/auth';
import { compareKzRu } from '@/lib/kz-sort';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import {
  computeGroupSubgroupSplit,
  DEFAULT_PE_RULE_CONFIG,
  evaluateGroupEligibility,
  matchesSubgroupSubject,
  type SubgroupSubjectMatcher,
} from '@/lib/subgroups';
import {
  ensureDefaultPeSubgroupRule,
  PE_SUBGROUP_THRESHOLD_KEY,
  ruleRowToConfig,
} from '@/lib/subgroups-db';

const createRuleSchema = z.object({
  action: z.literal('CREATE_RULE'),
  code: z.string().trim().min(2).max(40).regex(/^[a-z0-9-]+$/i),
  name: z.string().trim().min(2).max(140),
  subjectMatcher: z.union([
    z.object({ kind: z.literal('PE_PRESET') }),
    z.object({ kind: z.literal('SUBJECT_IDS'), subjectIds: z.array(z.string().min(1)).min(1) }),
    z.object({
      kind: z.literal('NAME_PATTERNS'),
      patterns: z.array(z.string().min(1)).min(1),
      excludePatterns: z.array(z.string()).optional(),
    }),
  ]),
  groupPrefix: z.string().trim().max(4).default(''),
  excludePrefixes: z.array(z.string().trim().max(4)).default([]),
  minStudentsExclusive: z.number().int().min(1).max(100).default(20),
  partsCount: z.number().int().min(2).max(4).default(2),
});

const updateRuleSchema = z.object({
  action: z.literal('UPDATE_RULE'),
  ruleId: z.string().min(1),
  name: z.string().trim().min(2).max(140).optional(),
  groupPrefix: z.string().trim().max(4).optional(),
  excludePrefixes: z.array(z.string().trim().max(4)).optional(),
  minStudentsExclusive: z.number().int().min(1).max(100).optional(),
  partsCount: z.number().int().min(2).max(4).optional(),
});

const applySplitSchema = z.object({
  action: z.literal('APPLY_SPLIT'),
  ruleId: z.string().min(1),
  groupIds: z.array(z.string().min(1)).optional(),
  ignoreManual: z.boolean().default(false),
  confirmedWithExistingGrades: z.boolean().default(false),
});

const manualMoveSchema = z.object({
  action: z.literal('MANUAL_MOVE_STUDENT'),
  ruleId: z.string().min(1),
  studentId: z.string().min(1),
  subgroup: z.number().int().min(1).max(4),
});

const rollbackSchema = z.object({
  action: z.literal('ROLLBACK_SNAPSHOT'),
  snapshotId: z.string().min(1),
});

const postSchema = z.discriminatedUnion('action', [
  createRuleSchema,
  updateRuleSchema,
  applySplitSchema,
  manualMoveSchema,
  rollbackSchema,
]);

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['ADMIN', 'DISPATCHER', 'DEPT_HEAD', 'REGISTRAR'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  await ensureDefaultPeSubgroupRule();
  const { searchParams } = new URL(req.url);
  const requestedRuleId = searchParams.get('ruleId');

  const rulesRaw = await prisma.subgroupRule.findMany({
    where: { isActive: true },
    orderBy: { createdAt: 'asc' },
  });
  const activeRuleRow =
    rulesRaw.find((r) => r.id === requestedRuleId || r.code === requestedRuleId) ??
    rulesRaw[0];

  if (!activeRuleRow) {
    return NextResponse.json({ rules: [], preview: null });
  }

  const ruleCfg = ruleRowToConfig(activeRuleRow);

  const [groups, existingAssignments, snapshots] = await Promise.all([
    prisma.group.findMany({
      include: {
        students: {
          include: { user: { select: { id: true, fullName: true } } },
        },
        streams: {
          where: { isArchived: false },
          include: {
            subject: { select: { id: true, code: true, nameRu: true, nameKk: true, hoursTotal: true } },
            teacher: { select: { id: true, fullName: true } },
            statements: {
              select: {
                id: true,
                number: true,
                type: true,
                status: true,
                rows: { select: { studentId: true, finalScore: true, creditScore: true } },
              },
            },
            grades: { select: { studentId: true, score: true, attendance: true } },
          },
        },
      },
      orderBy: { name: 'asc' },
    }),
    prisma.subgroupAssignment.findMany({
      where: { ruleId: activeRuleRow.id },
    }),
    prisma.subgroupSnapshot.findMany({
      where: { ruleId: activeRuleRow.id },
      orderBy: { createdAt: 'desc' },
      take: 15,
    }),
  ]);

  const assignmentByStudent = new Map(existingAssignments.map((a) => [a.studentId, a]));

  const splitGroups: Array<{
    groupId: string;
    groupName: string;
    activeCount: number;
    nonActiveCount: number;
    parts: number[];
    changingCount: number;
    changingWithGradesCount: number;
    teachersBySubgroup: Record<number, string[]>;
    missingTeacherSubgroups: number[];
    hasApprovedOrSubmittedStatements: boolean;
    students: Array<{
      studentId: string;
      fullName: string;
      previousSubgroup: number;
      nextSubgroup: number;
      changed: boolean;
      isManual: boolean;
      hasGradesOrStatements: boolean;
    }>;
  }> = [];

  const notSplitGroups: Array<{
    groupId: string;
    groupName: string;
    activeCount: number;
    reason: 'BELOW_THRESHOLD' | 'EXCLUDED_PREFIX' | 'UNKNOWN_PREFIX';
    firstLetter: string;
    droppedBelowThresholdWarning: boolean;
  }> = [];

  const manualCheckGroups: Array<{
    groupId: string;
    groupName: string;
    firstLetter: string;
    activeCount: number;
    streams: Array<{
      streamId: string;
      subgroup: number;
      subjectName: string;
      teacherName: string;
      hoursTotal: number;
      statements: string[];
    }>;
  }> = [];

  const duplicateStreams: Array<{
    groupName: string;
    semester: number;
    subgroup: number;
    streams: Array<{ streamId: string; subjectName: string; teacherName: string; hoursTotal: number }>;
  }> = [];

  for (const g of groups) {
    const active = g.students
      .filter((s) => s.status === 'ACTIVE')
      .sort((a, b) => compareKzRu(a.user.fullName, b.user.fullName));
    const nonActiveCount = g.students.length - active.length;

    const matchingStreams = g.streams.filter((st) =>
      matchesSubgroupSubject(ruleCfg.subjectMatcher, st.subject)
    );

    const elig = evaluateGroupEligibility({
      groupName: g.name,
      activeStudentCount: active.length,
      rule: ruleCfg,
    });

    // Duplicate detection on same (semester, subgroup)
    const bySemSub = new Map<string, typeof matchingStreams>();
    for (const ms of matchingStreams) {
      const k = `${ms.academicYear}|${ms.semester}|${ms.subgroup}`;
      if (!bySemSub.has(k)) bySemSub.set(k, []);
      bySemSub.get(k)!.push(ms);
    }
    for (const arr of bySemSub.values()) {
      if (arr.length > 1) {
        duplicateStreams.push({
          groupName: g.name,
          semester: arr[0].semester,
          subgroup: arr[0].subgroup,
          streams: arr.map((x) => ({
            streamId: x.id,
            subjectName: cleanSubjectDisplayName(x.subject.nameRu),
            teacherName: x.teacher.fullName,
            hoursTotal: x.customHoursTotal ?? x.subject.hoursTotal,
          })),
        });
      }
    }

    const hasSubgroupStreams = matchingStreams.some(
      (s) => s.subgroup > 0 || /[12]\s*подгр/i.test(s.subject.nameRu)
    );

    // Check if previously split via SubgroupAssignment but active count dropped <= threshold
    const groupExistingAssignments = active.filter((st) => assignmentByStudent.has(st.id));
    const distinctAssignedSubs = new Set(
      groupExistingAssignments.map((st) => assignmentByStudent.get(st.id)!.subgroup)
    );
    const wasAlreadySplit = distinctAssignedSubs.size >= 2;

    if (!elig.shouldSplit) {
      notSplitGroups.push({
        groupId: g.id,
        groupName: g.name,
        activeCount: active.length,
        reason: elig.status as 'BELOW_THRESHOLD' | 'EXCLUDED_PREFIX' | 'UNKNOWN_PREFIX',
        firstLetter: elig.firstLetter,
        droppedBelowThresholdWarning: wasAlreadySplit && active.length <= ruleCfg.minStudentsExclusive,
      });

      if (hasSubgroupStreams) {
        manualCheckGroups.push({
          groupId: g.id,
          groupName: g.name,
          firstLetter: elig.firstLetter,
          activeCount: active.length,
          streams: matchingStreams.map((s) => ({
            streamId: s.id,
            subgroup: s.subgroup,
            subjectName: cleanSubjectDisplayName(s.subject.nameRu),
            teacherName: s.teacher.fullName,
            hoursTotal: s.customHoursTotal ?? s.subject.hoursTotal,
            statements: s.statements.map((sm) => `${sm.number}:${sm.status}`),
          })),
        });
      }
      continue;
    }

    // Collect students who already have PE grades/statement scores
    const gradedStudentIds = new Set<string>();
    let hasApprovedOrSubmittedStatements = false;
    for (const ms of matchingStreams) {
      for (const gr of ms.grades) {
        if (gr.score !== null || gr.attendance !== 'PRESENT') {
          gradedStudentIds.add(gr.studentId);
        }
      }
      for (const stm of ms.statements) {
        if (stm.status === 'SUBMITTED' || stm.status === 'APPROVED') {
          hasApprovedOrSubmittedStatements = true;
        }
        for (const row of stm.rows) {
          if (row.finalScore !== null || row.creditScore !== null) {
            gradedStudentIds.add(row.studentId);
          }
        }
      }
    }

    const split = computeGroupSubgroupSplit({
      students: active.map((st) => {
        const existing = assignmentByStudent.get(st.id);
        return {
          id: st.id,
          fullName: st.user.fullName,
          status: st.status,
          currentSubgroup: existing ? existing.subgroup : st.subgroup,
          isManual: existing?.isManual ?? false,
          hasGradesOrStatements: gradedStudentIds.has(st.id),
        };
      }),
      partsCount: ruleCfg.partsCount,
    });

    const teachersBySubgroup: Record<number, string[]> = {};
    const missingTeacherSubgroups: number[] = [];
    for (let p = 1; p <= ruleCfg.partsCount; p++) {
      const tNames = Array.from(
        new Set(matchingStreams.filter((s) => s.subgroup === p).map((s) => s.teacher.fullName))
      );
      teachersBySubgroup[p] = tNames;
      if (tNames.length === 0) missingTeacherSubgroups.push(p);
    }

    splitGroups.push({
      groupId: g.id,
      groupName: g.name,
      activeCount: active.length,
      nonActiveCount,
      parts: split.parts,
      changingCount: split.items.filter((i) => i.changed).length,
      changingWithGradesCount: split.items.filter((i) => i.changed && i.hasGradesOrStatements).length,
      teachersBySubgroup,
      missingTeacherSubgroups,
      hasApprovedOrSubmittedStatements,
      students: split.items,
    });
  }

  return NextResponse.json({
    canEdit: user.role === 'ADMIN',
    rules: rulesRaw.map((r) => ({
      id: r.id,
      ...ruleRowToConfig(r),
    })),
    activeRule: {
      id: activeRuleRow.id,
      ...ruleCfg,
    },
    preview: {
      splitGroups,
      notSplitGroups,
      unknownPrefixGroups: notSplitGroups.filter((g) => g.reason === 'UNKNOWN_PREFIX'),
      droppedBelowThresholdGroups: notSplitGroups.filter((g) => g.droppedBelowThresholdWarning),
      manualCheckGroups,
      duplicateStreams,
    },
    snapshots: snapshots.map((sn) => ({
      id: sn.id,
      label: sn.label,
      createdAt: sn.createdAt,
      rolledBackAt: sn.rolledBackAt,
    })),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (user.role !== 'ADMIN') {
    return NextResponse.json(
      { error: 'Изменять правила и выполнять деление на подгруппы может только суперадминистратор.' },
      { status: 403 }
    );
  }

  try {
    const parsed = postSchema.parse(await req.json());

    if (parsed.action === 'CREATE_RULE') {
      const created = await prisma.subgroupRule.create({
        data: {
          code: parsed.code.toLowerCase(),
          name: parsed.name,
          subjectMatcherJson: parsed.subjectMatcher as unknown as object,
          groupPrefix: parsed.groupPrefix,
          excludePrefixesJson: parsed.excludePrefixes,
          minStudentsExclusive: parsed.minStudentsExclusive,
          partsCount: parsed.partsCount,
          sortOrder: 'KZ_RU_ALPHA',
          isActive: true,
        },
      });
      await prisma.auditLog.create({
        data: {
          entityType: 'SUBGROUP_RULE',
          entityId: created.id,
          action: `Создано правило деления на подгруппы «${created.name}» (> ${created.minStudentsExclusive} студ., ${created.partsCount} ч.)`,
          actorId: user.id,
        },
      });
      return NextResponse.json({ ok: true, rule: created }, { status: 201 });
    }

    if (parsed.action === 'UPDATE_RULE') {
      const existing = await prisma.subgroupRule.findUnique({ where: { id: parsed.ruleId } });
      if (!existing) return NextResponse.json({ error: 'Правило не найдено' }, { status: 404 });

      const updated = await prisma.subgroupRule.update({
        where: { id: existing.id },
        data: {
          ...(parsed.name ? { name: parsed.name } : {}),
          ...(parsed.groupPrefix !== undefined ? { groupPrefix: parsed.groupPrefix } : {}),
          ...(parsed.excludePrefixes !== undefined
            ? { excludePrefixesJson: parsed.excludePrefixes }
            : {}),
          ...(parsed.minStudentsExclusive !== undefined
            ? { minStudentsExclusive: parsed.minStudentsExclusive }
            : {}),
          ...(parsed.partsCount !== undefined ? { partsCount: parsed.partsCount } : {}),
        },
      });

      if (existing.code === DEFAULT_PE_RULE_CONFIG.code && parsed.minStudentsExclusive !== undefined) {
        await prisma.systemSetting.upsert({
          where: { key: PE_SUBGROUP_THRESHOLD_KEY },
          update: { value: String(parsed.minStudentsExclusive) },
          create: {
            key: PE_SUBGROUP_THRESHOLD_KEY,
            value: String(parsed.minStudentsExclusive),
            description: 'Порог числа активных студентов (строго больше N) для деления групп «М» по физкультуре',
          },
        });
      }

      await prisma.auditLog.create({
        data: {
          entityType: 'SUBGROUP_RULE',
          entityId: updated.id,
          action: `Обновлено правило «${updated.name}»: порог > ${updated.minStudentsExclusive}, частей: ${updated.partsCount}`,
          oldValueJson: { minStudentsExclusive: existing.minStudentsExclusive, partsCount: existing.partsCount },
          newValueJson: { minStudentsExclusive: updated.minStudentsExclusive, partsCount: updated.partsCount },
          actorId: user.id,
        },
      });
      return NextResponse.json({ ok: true, rule: updated });
    }

    if (parsed.action === 'MANUAL_MOVE_STUDENT') {
      const [rule, student] = await Promise.all([
        prisma.subgroupRule.findUnique({ where: { id: parsed.ruleId } }),
        prisma.student.findUnique({
          where: { id: parsed.studentId },
          include: { user: { select: { fullName: true } }, group: { select: { id: true, name: true } } },
        }),
      ]);
      if (!rule || !student) {
        return NextResponse.json({ error: 'Правило или студент не найден' }, { status: 404 });
      }
      if (parsed.subgroup > rule.partsCount) {
        return NextResponse.json(
          { error: `Номер подгруппы не может быть больше ${rule.partsCount}.` },
          { status: 400 }
        );
      }

      const prevAssignment = await prisma.subgroupAssignment.findUnique({
        where: { ruleId_studentId: { ruleId: rule.id, studentId: student.id } },
      });
      const prevSub = prevAssignment?.subgroup ?? student.subgroup;

      await prisma.$transaction(async (tx) => {
        await tx.subgroupAssignment.upsert({
          where: { ruleId_studentId: { ruleId: rule.id, studentId: student.id } },
          update: {
            groupId: student.groupId,
            subgroup: parsed.subgroup,
            isManual: true,
            updatedBy: user.id,
          },
          create: {
            ruleId: rule.id,
            groupId: student.groupId,
            studentId: student.id,
            subgroup: parsed.subgroup,
            isManual: true,
            updatedBy: user.id,
          },
        });
        if (rule.code === DEFAULT_PE_RULE_CONFIG.code) {
          await tx.student.update({
            where: { id: student.id },
            data: { subgroup: parsed.subgroup },
          });
        }
        await tx.auditLog.create({
          data: {
            entityType: 'SUBGROUP_ASSIGNMENT',
            entityId: student.id,
            action: `Ручной перевод в подгруппу (${rule.name}): ${student.user.fullName} (${student.group.name}) · П${prevSub} → П${parsed.subgroup}`,
            oldValueJson: { subgroup: prevSub, isManual: prevAssignment?.isManual ?? false },
            newValueJson: { subgroup: parsed.subgroup, isManual: true },
            actorId: user.id,
          },
        });
      });

      return NextResponse.json({
        ok: true,
        message: `${student.user.fullName} переведён в ${parsed.subgroup} подгруппу (закреплено вручную).`,
      });
    }

    if (parsed.action === 'APPLY_SPLIT') {
      const ruleRow = await prisma.subgroupRule.findUnique({ where: { id: parsed.ruleId } });
      if (!ruleRow) return NextResponse.json({ error: 'Правило не найдено' }, { status: 404 });
      const ruleCfg = ruleRowToConfig(ruleRow);

      const groups = await prisma.group.findMany({
        where: parsed.groupIds?.length ? { id: { in: parsed.groupIds } } : undefined,
        include: {
          students: {
            where: { status: 'ACTIVE' },
            include: { user: { select: { fullName: true } } },
          },
          streams: {
            where: { isArchived: false },
            include: {
              subject: { select: { id: true, nameRu: true, nameKk: true } },
              statements: { include: { rows: { select: { studentId: true, finalScore: true, creditScore: true } } } },
              grades: { select: { studentId: true, score: true, attendance: true } },
            },
          },
        },
        orderBy: { name: 'asc' },
      });

      const prevAssignments = await prisma.subgroupAssignment.findMany({
        where: { ruleId: ruleRow.id },
      });
      const prevByStudent = new Map(prevAssignments.map((a) => [a.studentId, a]));

      const targetGroups = groups.filter((g) =>
        evaluateGroupEligibility({
          groupName: g.name,
          activeStudentCount: g.students.length,
          rule: ruleCfg,
        }).shouldSplit
      );

      // Snapshot previous state for 100% rollback
      const snapshotPayload: {
        ruleCode: string;
        assignments: Array<{ studentId: string; groupId: string; subgroup: number; isManual: boolean }>;
        studentSubgroups: Array<{ studentId: string; subgroup: number }>;
      } = {
        ruleCode: ruleRow.code,
        assignments: prevAssignments.map((a) => ({
          studentId: a.studentId,
          groupId: a.groupId,
          subgroup: a.subgroup,
          isManual: a.isManual,
        })),
        studentSubgroups: targetGroups.flatMap((g) =>
          g.students.map((st) => ({ studentId: st.id, subgroup: st.subgroup }))
        ),
      };

      const plannedWrites: Array<{
        groupId: string;
        groupName: string;
        studentId: string;
        nextSubgroup: number;
        isManual: boolean;
        changed: boolean;
      }> = [];
      let changingWithGrades = 0;

      for (const g of targetGroups) {
        const matchingStreams = g.streams.filter((st) =>
          matchesSubgroupSubject(ruleCfg.subjectMatcher, st.subject)
        );
        const gradedSet = new Set<string>();
        for (const ms of matchingStreams) {
          for (const gr of ms.grades) {
            if (gr.score !== null || gr.attendance !== 'PRESENT') gradedSet.add(gr.studentId);
          }
          for (const sm of ms.statements) {
            for (const row of sm.rows) {
              if (row.finalScore !== null || row.creditScore !== null) gradedSet.add(row.studentId);
            }
          }
        }

        const split = computeGroupSubgroupSplit({
          students: g.students.map((st) => {
            const prev = prevByStudent.get(st.id);
            return {
              id: st.id,
              fullName: st.user.fullName,
              status: st.status,
              currentSubgroup: prev ? prev.subgroup : st.subgroup,
              isManual: prev?.isManual ?? false,
              hasGradesOrStatements: gradedSet.has(st.id),
            };
          }),
          partsCount: ruleCfg.partsCount,
          ignoreManual: parsed.ignoreManual,
        });

        for (const item of split.items) {
          if (item.changed && item.hasGradesOrStatements) changingWithGrades++;
          plannedWrites.push({
            groupId: g.id,
            groupName: g.name,
            studentId: item.studentId,
            nextSubgroup: item.nextSubgroup,
            isManual: item.isManual,
            changed: item.changed,
          });
        }
      }

      if (changingWithGrades > 0 && !parsed.confirmedWithExistingGrades) {
        return NextResponse.json(
          {
            needsConfirmation: true,
            changingWithGrades,
            error: `У ${changingWithGrades} студентов меняются подгруппы при наличии уже выставленных оценок/ведомостей. Подтвердите выполнение (существующие оценки и утверждённые ведомости НЕ изменяются).`,
          },
          { status: 409 }
        );
      }

      const snapshot = await prisma.$transaction(async (tx) => {
        const snap = await tx.subgroupSnapshot.create({
          data: {
            ruleId: ruleRow.id,
            label: `Деление (${ruleRow.name}): ${targetGroups.length} групп`,
            actorId: user.id,
            snapshotJson: snapshotPayload as unknown as object,
          },
        });

        for (const w of plannedWrites) {
          await tx.subgroupAssignment.upsert({
            where: { ruleId_studentId: { ruleId: ruleRow.id, studentId: w.studentId } },
            update: {
              groupId: w.groupId,
              subgroup: w.nextSubgroup,
              isManual: w.isManual,
              updatedBy: user.id,
            },
            create: {
              ruleId: ruleRow.id,
              groupId: w.groupId,
              studentId: w.studentId,
              subgroup: w.nextSubgroup,
              isManual: w.isManual,
              updatedBy: user.id,
            },
          });
          if (ruleRow.code === DEFAULT_PE_RULE_CONFIG.code) {
            await tx.student.update({
              where: { id: w.studentId },
              data: { subgroup: w.nextSubgroup },
            });
          }
        }

        await tx.auditLog.create({
          data: {
            entityType: 'SUBGROUP_SPLIT',
            entityId: snap.id,
            action: `Применено деление на подгруппы «${ruleRow.name}»: ${targetGroups.length} групп, обновлено ${plannedWrites.filter((x) => x.changed).length} студентов`,
            newValueJson: {
              snapshotId: snap.id,
              groups: targetGroups.map((g) => g.name),
              totalStudents: plannedWrites.length,
              changedCount: plannedWrites.filter((x) => x.changed).length,
            },
            actorId: user.id,
          },
        });

        return snap;
      });

      return NextResponse.json({
        ok: true,
        snapshotId: snapshot.id,
        groupsCount: targetGroups.length,
        changedCount: plannedWrites.filter((x) => x.changed).length,
        message: `Деление выполнено для ${targetGroups.length} групп (изменено ${plannedWrites.filter((x) => x.changed).length} студентов). Оценки и утверждённые ведомости не изменены. Доступна отмена.`,
      });
    }

    if (parsed.action === 'ROLLBACK_SNAPSHOT') {
      const snap = await prisma.subgroupSnapshot.findUnique({
        where: { id: parsed.snapshotId },
        include: { rule: true },
      });
      if (!snap) return NextResponse.json({ error: 'Снимок для отката не найден' }, { status: 404 });
      if (snap.rolledBackAt) {
        return NextResponse.json({ error: 'Этот снимок уже был отменён ранее.' }, { status: 400 });
      }

      const payload = snap.snapshotJson as {
        ruleCode?: string;
        assignments?: Array<{ studentId: string; groupId: string; subgroup: number; isManual: boolean }>;
        studentSubgroups?: Array<{ studentId: string; subgroup: number }>;
      };

      await prisma.$transaction(async (tx) => {
        await tx.subgroupAssignment.deleteMany({ where: { ruleId: snap.ruleId } });
        if (payload.assignments && payload.assignments.length > 0) {
          await tx.subgroupAssignment.createMany({
            data: payload.assignments.map((a) => ({
              ruleId: snap.ruleId,
              groupId: a.groupId,
              studentId: a.studentId,
              subgroup: a.subgroup,
              isManual: a.isManual,
              updatedBy: user.id,
            })),
          });
        }
        if (payload.ruleCode === DEFAULT_PE_RULE_CONFIG.code && payload.studentSubgroups) {
          for (const st of payload.studentSubgroups) {
            await tx.student.updateMany({
              where: { id: st.studentId },
              data: { subgroup: st.subgroup },
            });
          }
        }
        await tx.subgroupSnapshot.update({
          where: { id: snap.id },
          data: { rolledBackAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            entityType: 'SUBGROUP_SPLIT',
            entityId: snap.id,
            action: `Отменено деление на подгруппы «${snap.label}» — восстановлено прежнее состояние`,
            actorId: user.id,
          },
        });
      });

      return NextResponse.json({
        ok: true,
        message: 'Деление отменено — все подгруппы возвращены в исходное состояние.',
      });
    }

    return NextResponse.json({ error: 'Неизвестное действие' }, { status: 400 });
  } catch (err) {
    if (err instanceof z.ZodError) {
      return NextResponse.json({ error: err.issues[0]?.message || 'Неверные параметры' }, { status: 400 });
    }
    console.error('[Admin Subgroups POST]', err);
    return NextResponse.json({ error: 'Ошибка управления подгруппами' }, { status: 400 });
  }
}
