import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { cacheDel } from '@/lib/cache';
import {
  cleanPersonName,
  cleanSubjectDisplayName,
  computeCourseFromGroupCode,
} from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import { DEFAULT_TIME_SLOTS, TIME_SLOTS_SETTING_KEY } from '@/lib/time-slots';

/**
 * One-click production data hygiene & TZ v1.0 alignment endpoint:
 * - Cleans trailing dots in User.fullName
 * - Cleans duplicate "№№" in Order.number
 * - Fixes typos in Subject.nameRu
 * - Updates Group.course from group code (TZ 2.3)
 * - Resets bell schedule to 90-minute pairs (TZ 2.4) & syncs all Schedule times
 * - Separates Registrar from Dispatcher & Dept Head from Teacher/Curator role assignments (TZ 1)
 * - Removes test groups ИС-21-А and УА-21-А (migrating demo student1 & parent1 link to real group МПО 11-25-2)
 */
export async function POST() {
  const user = await getCurrentUser();
  if (!user || !['ADMIN', 'REGISTRAR'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const report = {
    cleanedUserNames: 0,
    cleanedOrderNumbers: 0,
    cleanedSubjects: 0,
    updatedGroupCourses: 0,
    syncedSchedulesTo90Min: 0,
    separatedRoleAssignments: 0,
    migratedTestGroupStudents: 0,
    removedTestGroups: 0,
    removedStaleNotifications: 0,
  };

  // 1. Clean trailing dots & double spaces in User.fullName
  const users = await prisma.user.findMany({
    select: { id: true, fullName: true },
  });
  for (const u of users) {
    const clean = cleanPersonName(u.fullName);
    if (clean && clean !== u.fullName) {
      await prisma.user.update({ where: { id: u.id }, data: { fullName: clean } });
      report.cleanedUserNames++;
    }
  }

  // 2. Fix duplicate "№№" in Order.number
  const orders = await prisma.order.findMany({ select: { id: true, number: true } });
  for (const o of orders) {
    const cleanNum = o.number.replace(/№+/g, '').replace(/\s+/g, ' ').trim();
    if (cleanNum && cleanNum !== o.number) {
      try {
        await prisma.order.update({ where: { id: o.id }, data: { number: cleanNum } });
        report.cleanedOrderNumbers++;
      } catch {
        // skip if unique conflict
      }
    }
  }

  // 3. Fix subject name typos ("Финпансы", "поанирование", "не дел")
  const subjects = await prisma.subject.findMany({
    select: { id: true, nameRu: true, nameKk: true, nameEn: true },
  });
  for (const s of subjects) {
    const cleanRu = cleanSubjectDisplayName(s.nameRu);
    const cleanKk = cleanSubjectDisplayName(s.nameKk);
    const cleanEn = cleanSubjectDisplayName(s.nameEn);
    if (cleanRu !== s.nameRu || cleanKk !== s.nameKk || cleanEn !== s.nameEn) {
      await prisma.subject.update({
        where: { id: s.id },
        data: { nameRu: cleanRu, nameKk: cleanKk, nameEn: cleanEn },
      });
      report.cleanedSubjects++;
    }
  }

  // 4. Separate Registrar from Dispatcher, and Dept Head from Teacher/Curator (TZ Section 1)
  const registrarUser = await prisma.user.findUnique({ where: { login: 'registrar' } });
  if (registrarUser) {
    const del = await prisma.userRoleAssignment.deleteMany({
      where: { userId: registrarUser.id, role: { not: 'REGISTRAR' } },
    });
    report.separatedRoleAssignments += del.count;
  }
  const deptHeadUser = await prisma.user.findUnique({ where: { login: 'depthead' } });
  if (deptHeadUser) {
    const del = await prisma.userRoleAssignment.deleteMany({
      where: { userId: deptHeadUser.id, role: { not: 'DEPT_HEAD' } },
    });
    report.separatedRoleAssignments += del.count;
  }

  // 5. Reset bell schedule to 90-minute pairs (TZ 2.4) and sync all Schedule rows
  await prisma.systemSetting.upsert({
    where: { key: TIME_SLOTS_SETTING_KEY },
    update: { value: JSON.stringify(DEFAULT_TIME_SLOTS) },
    create: {
      key: TIME_SLOTS_SETTING_KEY,
      value: JSON.stringify(DEFAULT_TIME_SLOTS),
      description: 'Основная сетка звонков (пары по 90 мин)',
    },
  });
  for (const slot of DEFAULT_TIME_SLOTS) {
    const upd = await prisma.schedule.updateMany({
      where: { pairNumber: slot.slot },
      data: { startTime: slot.start, endTime: slot.end },
    });
    report.syncedSchedulesTo90Min += upd.count;
  }

  // 6. Remove non-standard test groups ИС-21-А and УА-21-А (TZ Section 7)
  // First locate target real group МПО 11-25-2 (curated by Есімхан Рамазанов!)
  const realTargetGroup =
    (await prisma.group.findFirst({ where: { name: 'МПО 11-25-2' } })) ||
    (await prisma.group.findFirst({ where: { name: { startsWith: 'МПО' } } }));

  const testGroups = await prisma.group.findMany({
    where: { name: { in: ['ИС-21-А', 'УА-21-А'] } },
    include: { students: { include: { user: true } } },
  });

  if (realTargetGroup && testGroups.length > 0) {
    for (const tg of testGroups) {
      for (const st of tg.students) {
        if (st.user.login === 'student1') {
          // Move demo student1 into real group МПО 11-25-2 so Student/Parent/Teacher share real schedules!
          await prisma.student.update({
            where: { id: st.id },
            data: {
              groupId: realTargetGroup.id,
              specialtyId: realTargetGroup.specialtyId,
              course: computeCourseFromGroupCode(realTargetGroup.name, 2),
              subgroup: 1,
            },
          });
          report.migratedTestGroupStudents++;
        } else {
          // Deactivate extra synthetic seed students from test groups
          await prisma.student.update({
            where: { id: st.id },
            data: {
              groupId: realTargetGroup.id,
              specialtyId: realTargetGroup.specialtyId,
              status: 'GRADUATED',
            },
          });
        }
      }

      // Clean up announcements/mail/streams tied to test group, then remove test group
      await prisma.announcement.deleteMany({ where: { groupId: tg.id } });
      await prisma.mailMessage.deleteMany({ where: { recipientGroupId: tg.id } });
      await prisma.orderItem.updateMany({
        where: { fromGroupId: tg.id },
        data: { fromGroupId: null },
      });
      await prisma.orderItem.updateMany({
        where: { toGroupId: tg.id },
        data: { toGroupId: realTargetGroup.id },
      });
      await prisma.stream.deleteMany({ where: { groupId: tg.id } });
      await prisma.group.delete({ where: { id: tg.id } });
      report.removedTestGroups++;
    }
  }

  // 7. Recompute Group.course & Student.course from group code (TZ 2.3)
  const allGroups = await prisma.group.findMany({ select: { id: true, name: true, course: true } });
  for (const g of allGroups) {
    const computed = computeCourseFromGroupCode(g.name, g.course);
    if (computed !== g.course) {
      await prisma.group.update({ where: { id: g.id }, data: { course: computed } });
      await prisma.student.updateMany({
        where: { groupId: g.id, status: 'ACTIVE' },
        data: { course: computed },
      });
      report.updatedGroupCourses++;
    }
  }

  // 8. Remove stale notifications referencing deleted test groups or legacy 80-min times
  const deletedNotifs = await prisma.notification.deleteMany({
    where: {
      OR: [
        { body: { contains: 'ИС-21-А' } },
        { body: { contains: 'УА-21-А' } },
        { title: { contains: 'ИС-21-А' } },
        { title: { contains: 'УА-21-А' } },
        { body: { contains: '08:30–09:50' } },
        { body: { contains: '08:30-09:50' } },
      ],
    },
  });
  report.removedStaleNotifications = deletedNotifs.count;

  await cacheDel('schedule:', true);

  return NextResponse.json({ ok: true, report });
}
