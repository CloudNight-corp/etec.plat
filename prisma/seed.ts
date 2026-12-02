import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { calculateCumulativeGpa, calculateStreamSummary } from '../src/lib/grading';

const prisma = new PrismaClient();

async function main() {
  console.info('[Seed] Initializing АИС «ETEC Platonus» demo database...');

  const passwordHash = await bcrypt.hash('Etec2026!', 10);
  const defaultWidgets = [
    { id: 'announcements', visible: true, order: 0 },
    { id: 'todaySchedule', visible: true, order: 1 },
    { id: 'journalSummary', visible: true, order: 2 },
    { id: 'transcriptGpa', visible: true, order: 3 },
    { id: 'activeAssignments', visible: true, order: 4 },
  ];

  // Clear existing data in safe topological order for idempotent seeding
  await prisma.auditLog.deleteMany();
  await prisma.documentVerification.deleteMany();
  await prisma.announcement.deleteMany();
  await prisma.pushSubscription.deleteMany();
  await prisma.notification.deleteMany();
  await prisma.assignmentMessage.deleteMany();
  await prisma.submission.deleteMany();
  await prisma.assignment.deleteMany();
  await prisma.umkMaterial.deleteMany();
  await prisma.gradeUnlockRequest.deleteMany();
  await prisma.grade.deleteMany();
  await prisma.schedule.deleteMany();
  await prisma.stream.deleteMany();
  await prisma.rupItem.deleteMany();
  await prisma.subject.deleteMany();
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.parentStudentLink.deleteMany();
  await prisma.student.deleteMany();
  await prisma.group.deleteMany();
  await prisma.specialty.deleteMany();
  await prisma.department.deleteMany();
  await prisma.passwordResetToken.deleteMany();
  await prisma.webAuthnCredential.deleteMany();
  await prisma.user.deleteMany();
  await prisma.systemSetting.deleteMany();

  // System settings
  await prisma.systemSetting.createMany({
    data: [
      {
        key: 'grade_lock_hours',
        value: '48',
        description: 'Количество часов до автоматической блокировки ячейки журнала (Grade-Lock)',
      },
      {
        key: 'current_academic_year',
        value: '2026-2027',
        description: 'Текущий учебный год',
      },
      {
        key: 'current_semester',
        value: '1',
        description: 'Текущий семестр',
      },
    ],
  });

  // 1. Staff Users
  const admin = await prisma.user.create({
    data: {
      iin: '850101300111',
      login: 'admin',
      email: 'admin@etec.edu.kz',
      phone: '+7 (727) 292-10-01',
      passwordHash,
      role: 'ADMIN',
      fullName: 'Калиев Ерлан Маратович',
      preferredLocale: 'ru',
    },
  });

  const registrar = await prisma.user.create({
    data: {
      iin: '880314400222',
      login: 'registrar',
      email: 'registrar@etec.edu.kz',
      phone: '+7 (727) 292-10-02',
      passwordHash,
      role: 'REGISTRAR',
      fullName: 'Серикова Айгуль Талгатовна',
      preferredLocale: 'ru',
    },
  });

  const deptHead = await prisma.user.create({
    data: {
      iin: '820720400333',
      login: 'depthead',
      email: 'depthead@etec.edu.kz',
      phone: '+7 (727) 292-10-03',
      passwordHash,
      role: 'DEPT_HEAD',
      fullName: 'Омаров Нурлан Кайратович',
      preferredLocale: 'ru',
    },
  });

  const teacher1 = await prisma.user.create({
    data: {
      iin: '900511400444',
      login: 'teacher1',
      email: 'teacher1@etec.edu.kz',
      phone: '+7 (701) 440-21-10',
      passwordHash,
      role: 'TEACHER',
      fullName: 'Сулейменова Дана Аскаровна',
      preferredLocale: 'ru',
    },
  });

  const teacher2 = await prisma.user.create({
    data: {
      iin: '891103300555',
      login: 'teacher2',
      email: 'teacher2@etec.edu.kz',
      phone: '+7 (702) 311-55-88',
      passwordHash,
      role: 'TEACHER',
      fullName: 'Бектуров Азамат Ержанович',
      preferredLocale: 'ru',
    },
  });

  const curator = await prisma.user.create({
    data: {
      iin: '920815400666',
      login: 'curator',
      email: 'curator@etec.edu.kz',
      phone: '+7 (707) 882-33-44',
      passwordHash,
      role: 'CURATOR',
      fullName: 'Жумабаева Мадина Болатовна',
      preferredLocale: 'ru',
    },
  });

  // 2. Departments & Specialties (TiPO RK Classifier)
  const deptIt = await prisma.department.create({
    data: {
      code: 'IT-01',
      nameRu: 'Отделение информационных технологий и телекоммуникаций',
      nameKk: 'Ақпараттық технологиялар және телекоммуникациялар бөлімі',
      nameEn: 'Department of Information Technology & Telecommunications',
      headUserId: deptHead.id,
    },
  });

  const deptEcon = await prisma.department.create({
    data: {
      code: 'EC-02',
      nameRu: 'Отделение экономики, учета и права',
      nameKk: 'Экономика, есеп және құқық бөлімі',
      nameEn: 'Department of Economics, Accounting & Law',
      headUserId: deptHead.id,
    },
  });

  const specSoftware = await prisma.specialty.create({
    data: {
      departmentId: deptIt.id,
      code: '06130100',
      nameRu: 'Программное обеспечение (по видам)',
      nameKk: 'Бағдарламалық қамтамасыз ету (түрлері бойынша)',
      nameEn: 'Software Engineering',
      qualificationRu: '4S06130103 Техник-программист',
      qualificationKk: '4S06130103 Техник-бағдарламашы',
      qualificationEn: '4S06130103 Software Technician',
      studyDurationMonths: 34,
    },
  });

  const specAccounting = await prisma.specialty.create({
    data: {
      departmentId: deptEcon.id,
      code: '04110100',
      nameRu: 'Учет и аудит',
      nameKk: 'Есеп және аудит',
      nameEn: 'Accounting and Audit',
      qualificationRu: '4S04110102 Бухгалтер',
      qualificationKk: '4S04110102 Бухгалтер',
      qualificationEn: '4S04110102 Accountant',
      studyDurationMonths: 34,
    },
  });

  // 3. Groups
  const groupIs21 = await prisma.group.create({
    data: {
      specialtyId: specSoftware.id,
      name: 'ИС-21-А',
      course: 2,
      curatorId: curator.id,
      admissionYear: 2025,
      language: 'ru',
    },
  });

  const groupIs22 = await prisma.group.create({
    data: {
      specialtyId: specSoftware.id,
      name: 'ИС-22-Б',
      course: 1,
      curatorId: curator.id,
      admissionYear: 2026,
      language: 'kk',
    },
  });

  const groupUa21 = await prisma.group.create({
    data: {
      specialtyId: specAccounting.id,
      name: 'УА-21-А',
      course: 2,
      curatorId: teacher2.id,
      admissionYear: 2025,
      language: 'ru',
    },
  });

  // 4. Students & Parent
  const studentSeeds = [
    {
      iin: '060515550101',
      login: 'student1',
      email: 'student1@etec.edu.kz',
      phone: '+7 (705) 111-22-01',
      fullName: 'Алибеков Арман Даниярович',
      groupId: groupIs21.id,
      specialtyId: specSoftware.id,
      course: 2,
      subgroup: 1,
      fundingType: 'STATE_GRANT' as const,
      admissionYear: 2025,
      recordBookNo: 'ЕТЭК-2025-0101',
    },
    {
      iin: '060821650102',
      login: 'student2',
      email: 'student2@etec.edu.kz',
      phone: '+7 (705) 111-22-02',
      fullName: 'Касымова Алина Руслановна',
      groupId: groupIs21.id,
      specialtyId: specSoftware.id,
      course: 2,
      subgroup: 2,
      fundingType: 'PAID' as const,
      admissionYear: 2025,
      recordBookNo: 'ЕТЭК-2025-0102',
    },
    {
      iin: '061104550103',
      login: 'student3',
      email: 'student3@etec.edu.kz',
      phone: '+7 (705) 111-22-03',
      fullName: 'Тлеубердин Санжар Нурланович',
      groupId: groupIs21.id,
      specialtyId: specSoftware.id,
      course: 2,
      subgroup: 1,
      fundingType: 'STATE_GRANT' as const,
      admissionYear: 2025,
      recordBookNo: 'ЕТЭК-2025-0103',
    },
    {
      iin: '070219650104',
      login: 'student4',
      email: 'student4@etec.edu.kz',
      phone: '+7 (705) 111-22-04',
      fullName: 'Ермекова Томирис Сериковна',
      groupId: groupIs21.id,
      specialtyId: specSoftware.id,
      course: 2,
      subgroup: 2,
      fundingType: 'PAID' as const,
      admissionYear: 2025,
      recordBookNo: 'ЕТЭК-2025-0104',
    },
    {
      iin: '070425550105',
      login: 'student5',
      email: 'student5@etec.edu.kz',
      phone: '+7 (705) 111-22-05',
      fullName: 'Мухамедов Тимур Артурович',
      groupId: groupIs22.id,
      specialtyId: specSoftware.id,
      course: 1,
      subgroup: 1,
      fundingType: 'STATE_GRANT' as const,
      admissionYear: 2026,
      recordBookNo: 'ЕТЭК-2026-0201',
    },
    {
      iin: '060930650106',
      login: 'student6',
      email: 'student6@etec.edu.kz',
      phone: '+7 (705) 111-22-06',
      fullName: 'Сапарова Динара Кайратовна',
      groupId: groupUa21.id,
      specialtyId: specAccounting.id,
      course: 2,
      subgroup: 1,
      fundingType: 'PAID' as const,
      admissionYear: 2025,
      recordBookNo: 'ЕТЭК-2025-0301',
    },
  ];

  const createdStudents = [];
  for (const s of studentSeeds) {
    const u = await prisma.user.create({
      data: {
        iin: s.iin,
        login: s.login,
        email: s.email,
        phone: s.phone,
        passwordHash,
        role: 'STUDENT',
        fullName: s.fullName,
        preferredLocale: 'ru',
        widgetConfigJson: defaultWidgets,
      },
    });
    const st = await prisma.student.create({
      data: {
        userId: u.id,
        groupId: s.groupId,
        specialtyId: s.specialtyId,
        course: s.course,
        subgroup: s.subgroup,
        fundingType: s.fundingType,
        status: 'ACTIVE',
        gpa: 3.45,
        admissionYear: s.admissionYear,
        recordBookNo: s.recordBookNo,
      },
    });
    createdStudents.push({ user: u, student: st });
  }

  const parentUser = await prisma.user.create({
    data: {
      iin: '790312300777',
      login: 'parent1',
      email: 'parent1@etec.edu.kz',
      phone: '+7 (701) 555-42-19',
      passwordHash,
      role: 'PARENT',
      fullName: 'Алибеков Данияр Ермекович',
      preferredLocale: 'ru',
    },
  });

  await prisma.parentStudentLink.create({
    data: {
      parentUserId: parentUser.id,
      studentId: createdStudents[0].student.id,
      relation: 'Отец',
    },
  });

  // 5. Orders (History for student1 & others)
  const enrollOrder = await prisma.order.create({
    data: {
      number: '№ 142-ОД',
      date: new Date('2025-08-28T09:00:00Z'),
      type: 'ENROLLMENT',
      reason: 'Зачисление абитуриентов 1 курса на основании протокола приемной комиссии ЕТЭК',
      createdBy: registrar.id,
    },
  });

  await prisma.orderItem.createMany({
    data: createdStudents.slice(0, 4).map((cs) => ({
      orderId: enrollOrder.id,
      studentId: cs.student.id,
      toGroupId: cs.student.groupId,
      toCourse: 1,
      toStatus: 'ACTIVE',
    })),
  });

  const transferOrder = await prisma.order.create({
    data: {
      number: '№ 215-П',
      date: new Date('2026-08-25T10:00:00Z'),
      type: 'COURSE_TRANSFER',
      reason: 'Перевод на 2 курс по итогам успешного освоения учебного плана',
      createdBy: registrar.id,
    },
  });

  await prisma.orderItem.createMany({
    data: createdStudents.slice(0, 4).map((cs) => ({
      orderId: transferOrder.id,
      studentId: cs.student.id,
      fromGroupId: cs.student.groupId,
      toGroupId: cs.student.groupId,
      fromCourse: 1,
      toCourse: 2,
      fromStatus: 'ACTIVE',
      toStatus: 'ACTIVE',
    })),
  });

  // 6. Subjects & RUP
  const subWeb = await prisma.subject.create({
    data: {
      departmentId: deptIt.id,
      code: 'ПМ 04',
      nameRu: 'Разработка Web-приложений и баз данных',
      nameKk: 'Web-қосымшалар мен дерекқорларды әзірлеу',
      nameEn: 'Web Applications and Database Development',
      credits: 5,
      hoursTotal: 150,
      hoursTheory: 48,
      hoursLab: 54,
      hoursSro: 30,
      hoursAttestation: 18,
      controlForm: 'EXAM',
    },
  });

  const subAlgo = await prisma.subject.create({
    data: {
      departmentId: deptIt.id,
      code: 'ОПД 02',
      nameRu: 'Алгоритмизация и структуры данных',
      nameKk: 'Алгоритмдеу және деректер құрылымы',
      nameEn: 'Algorithms and Data Structures',
      credits: 4,
      hoursTotal: 120,
      hoursTheory: 40,
      hoursLab: 44,
      hoursSro: 24,
      hoursAttestation: 12,
      controlForm: 'EXAM',
    },
  });

  const subNetworks = await prisma.subject.create({
    data: {
      departmentId: deptIt.id,
      code: 'ПМ 05',
      nameRu: 'Компьютерные сети и кибербезопасность',
      nameKk: 'Компьютерлік желілер және киберқауіпсіздік',
      nameEn: 'Computer Networks and Cybersecurity',
      credits: 4,
      hoursTotal: 120,
      hoursTheory: 36,
      hoursLab: 48,
      hoursSro: 24,
      hoursAttestation: 12,
      controlForm: 'EXAM',
    },
  });

  const subPractice = await prisma.subject.create({
    data: {
      departmentId: deptIt.id,
      code: 'ПП 01',
      nameRu: 'Учебная и производственная практика (IT)',
      nameKk: 'Оқу және өндірістік тәжірибе (IT)',
      nameEn: 'Industrial Training & Practice (IT)',
      credits: 3,
      hoursTotal: 90,
      hoursTheory: 0,
      hoursLab: 0,
      hoursSro: 0,
      hoursPractice: 90,
      hoursAttestation: 0,
      controlForm: 'PRACTICE',
    },
  });

  const subEcon = await prisma.subject.create({
    data: {
      departmentId: deptEcon.id,
      code: 'БД 03',
      nameRu: 'Финансовый учет по МСФО',
      nameKk: 'ХҚЕС бойынша қаржылық есеп',
      nameEn: 'Financial Accounting (IFRS)',
      credits: 4,
      hoursTotal: 120,
      hoursTheory: 44,
      hoursLab: 36,
      hoursSro: 28,
      hoursAttestation: 12,
      controlForm: 'EXAM',
    },
  });

  await prisma.rupItem.createMany({
    data: [
      { specialtyId: specSoftware.id, subjectId: subWeb.id, semester: 3 },
      { specialtyId: specSoftware.id, subjectId: subAlgo.id, semester: 3 },
      { specialtyId: specSoftware.id, subjectId: subNetworks.id, semester: 3 },
      { specialtyId: specSoftware.id, subjectId: subPractice.id, semester: 2 },
      { specialtyId: specAccounting.id, subjectId: subEcon.id, semester: 3 },
    ],
  });

  // 7. Streams (including subgroup 1 / subgroup 2 split!)
  const streamWeb = await prisma.stream.create({
    data: {
      code: 'ИС-21А-WEB-Л',
      subjectId: subWeb.id,
      groupId: groupIs21.id,
      subgroup: 0,
      teacherId: teacher1.id,
      semester: 1,
      academicYear: '2026-2027',
      pk1Deadline: new Date(Date.now() + 18 * 60 * 60 * 1000), // within 24h for reminder demo
    },
  });

  const streamAlgoSub1 = await prisma.stream.create({
    data: {
      code: 'ИС-21А-АЛГ-П1',
      subjectId: subAlgo.id,
      groupId: groupIs21.id,
      subgroup: 1,
      teacherId: teacher2.id,
      semester: 1,
      academicYear: '2026-2027',
    },
  });

  const streamNetworks = await prisma.stream.create({
    data: {
      code: 'ИС-21А-СЕТ-Л',
      subjectId: subNetworks.id,
      groupId: groupIs21.id,
      subgroup: 0,
      teacherId: teacher2.id,
      semester: 1,
      academicYear: '2026-2027',
    },
  });

  const streamPastPractice = await prisma.stream.create({
    data: {
      code: 'ИС-21А-ПР-2025',
      subjectId: subPractice.id,
      groupId: groupIs21.id,
      subgroup: 0,
      teacherId: teacher1.id,
      semester: 2,
      academicYear: '2025-2026',
      pk1Closed: true,
      pk2Closed: true,
      examClosed: true,
    },
  });

  const streamEcon = await prisma.stream.create({
    data: {
      code: 'УА-21А-МСФО',
      subjectId: subEcon.id,
      groupId: groupUa21.id,
      subgroup: 0,
      teacherId: teacher1.id,
      semester: 1,
      academicYear: '2026-2027',
    },
  });

  // 8. Schedules (Mon-Sat, no collisions)
  await prisma.schedule.createMany({
    data: [
      {
        streamId: streamWeb.id,
        dayOfWeek: 1,
        pairNumber: 1,
        startTime: '08:30',
        endTime: '09:50',
        room: '305',
        building: 'Главный корпус',
        classType: 'LECTURE',
        weekType: 'ALL',
        status: 'APPROVED',
        approvedBy: deptHead.id,
      },
      {
        streamId: streamWeb.id,
        dayOfWeek: 3,
        pairNumber: 2,
        startTime: '10:00',
        endTime: '11:20',
        room: '210-IT',
        building: 'Главный корпус',
        classType: 'LAB',
        weekType: 'ALL',
        status: 'APPROVED',
        approvedBy: deptHead.id,
      },
      {
        streamId: streamAlgoSub1.id,
        dayOfWeek: 2,
        pairNumber: 1,
        startTime: '08:30',
        endTime: '09:50',
        room: '214-IT',
        building: 'Главный корпус',
        classType: 'LAB',
        weekType: 'NUMERATOR',
        status: 'APPROVED',
        approvedBy: deptHead.id,
      },
      {
        streamId: streamNetworks.id,
        dayOfWeek: 4,
        pairNumber: 3,
        startTime: '11:30',
        endTime: '12:50',
        room: '402',
        building: 'Корпус B',
        classType: 'PRACTICE',
        weekType: 'ALL',
        status: 'APPROVED',
        approvedBy: deptHead.id,
      },
      {
        streamId: streamNetworks.id,
        dayOfWeek: 5,
        pairNumber: 2,
        startTime: '10:00',
        endTime: '11:20',
        room: '402',
        building: 'Корпус B',
        classType: 'LECTURE',
        weekType: 'DENOMINATOR',
        status: 'APPROVED',
        approvedBy: deptHead.id,
      },
      {
        streamId: streamEcon.id,
        dayOfWeek: 1,
        pairNumber: 2,
        startTime: '10:00',
        endTime: '11:20',
        room: '108',
        building: 'Корпус B',
        classType: 'LECTURE',
        weekType: 'ALL',
        status: 'DRAFT',
      },
    ],
  });

  // 9. Grades (including locked >48h cell, н.у., н.п., PK1/PK2/EXAM)
  const now = new Date();
  const fourDaysAgo = new Date(now.getTime() - 96 * 60 * 60 * 1000);
  const sixHoursAgo = new Date(now.getTime() - 6 * 60 * 60 * 1000);

  const is21Students = createdStudents.slice(0, 4).map((x) => x.student);

  // Web stream grades for student1..4
  const lockedGradeS1 = await prisma.grade.create({
    data: {
      studentId: is21Students[0].id,
      streamId: streamWeb.id,
      date: fourDaysAgo,
      weekNumber: 1,
      gradeType: 'CURRENT',
      score: 78,
      attendance: 'PRESENT',
      isLocked: true,
      lockedAt: new Date(fourDaysAgo.getTime() + 48 * 3600 * 1000),
    },
  });

  await prisma.grade.createMany({
    data: [
      // Student 1 (Arman) - Web
      { studentId: is21Students[0].id, streamId: streamWeb.id, date: fourDaysAgo, weekNumber: 2, gradeType: 'CURRENT', score: 92, attendance: 'PRESENT', isLocked: true },
      { studentId: is21Students[0].id, streamId: streamWeb.id, date: fourDaysAgo, weekNumber: 3, gradeType: 'CURRENT', score: null, attendance: 'NP', isLocked: true, comment: 'Справка №442' },
      { studentId: is21Students[0].id, streamId: streamWeb.id, date: fourDaysAgo, weekNumber: 4, gradeType: 'CURRENT', score: 95, attendance: 'PRESENT', isLocked: true },
      { studentId: is21Students[0].id, streamId: streamWeb.id, date: sixHoursAgo, weekNumber: 5, gradeType: 'CURRENT', score: 94, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[0].id, streamId: streamWeb.id, date: sixHoursAgo, weekNumber: 8, gradeType: 'CURRENT', score: 89, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[0].id, streamId: streamWeb.id, date: sixHoursAgo, weekNumber: 9, gradeType: 'CURRENT', score: 96, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[0].id, streamId: streamWeb.id, date: sixHoursAgo, weekNumber: 7, gradeType: 'PK1', score: 90, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[0].id, streamId: streamWeb.id, date: sixHoursAgo, weekNumber: 15, gradeType: 'PK2', score: 92, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[0].id, streamId: streamWeb.id, date: sixHoursAgo, weekNumber: 16, gradeType: 'EXAM', score: 94, attendance: 'PRESENT', isLocked: false },

      // Student 2 (Alina) - Web (has н.у. absence)
      { studentId: is21Students[1].id, streamId: streamWeb.id, date: fourDaysAgo, weekNumber: 1, gradeType: 'CURRENT', score: 85, attendance: 'PRESENT', isLocked: true },
      { studentId: is21Students[1].id, streamId: streamWeb.id, date: fourDaysAgo, weekNumber: 2, gradeType: 'CURRENT', score: null, attendance: 'NU', isLocked: true },
      { studentId: is21Students[1].id, streamId: streamWeb.id, date: sixHoursAgo, weekNumber: 5, gradeType: 'CURRENT', score: 88, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[1].id, streamId: streamWeb.id, date: sixHoursAgo, weekNumber: 7, gradeType: 'PK1', score: 72, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[1].id, streamId: streamWeb.id, date: sixHoursAgo, weekNumber: 15, gradeType: 'PK2', score: 78, attendance: 'PRESENT', isLocked: false },

      // Student 3 (Sanzhar) - Low RD < 50 demo (not admitted)
      { studentId: is21Students[2].id, streamId: streamWeb.id, date: fourDaysAgo, weekNumber: 1, gradeType: 'CURRENT', score: 40, attendance: 'PRESENT', isLocked: true },
      { studentId: is21Students[2].id, streamId: streamWeb.id, date: sixHoursAgo, weekNumber: 7, gradeType: 'PK1', score: 42, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[2].id, streamId: streamWeb.id, date: sixHoursAgo, weekNumber: 15, gradeType: 'PK2', score: 48, attendance: 'PRESENT', isLocked: false },

      // Student 1 - Algorithms
      { studentId: is21Students[0].id, streamId: streamAlgoSub1.id, date: fourDaysAgo, weekNumber: 1, gradeType: 'CURRENT', score: 88, attendance: 'PRESENT', isLocked: true },
      { studentId: is21Students[0].id, streamId: streamAlgoSub1.id, date: sixHoursAgo, weekNumber: 2, gradeType: 'CURRENT', score: 91, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[0].id, streamId: streamAlgoSub1.id, date: sixHoursAgo, weekNumber: 7, gradeType: 'PK1', score: 89, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[0].id, streamId: streamAlgoSub1.id, date: sixHoursAgo, weekNumber: 15, gradeType: 'PK2', score: 90, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[0].id, streamId: streamAlgoSub1.id, date: sixHoursAgo, weekNumber: 16, gradeType: 'EXAM', score: 88, attendance: 'PRESENT', isLocked: false },

      // Student 1 - Networks
      { studentId: is21Students[0].id, streamId: streamNetworks.id, date: sixHoursAgo, weekNumber: 1, gradeType: 'CURRENT', score: 82, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[0].id, streamId: streamNetworks.id, date: sixHoursAgo, weekNumber: 2, gradeType: 'CURRENT', score: 86, attendance: 'PRESENT', isLocked: false },
      { studentId: is21Students[0].id, streamId: streamNetworks.id, date: sixHoursAgo, weekNumber: 7, gradeType: 'PK1', score: 84, attendance: 'PRESENT', isLocked: false },

      // Student 1 - Past Practice (2025-2026 sem 2, locked, coef 1.0)
      { studentId: is21Students[0].id, streamId: streamPastPractice.id, date: fourDaysAgo, weekNumber: 16, gradeType: 'EXAM', score: 96, attendance: 'PRESENT', isLocked: true },
    ],
  });

  // Recalculate Student 1 GPA accurately
  const s1Grades = await prisma.grade.findMany({
    where: { studentId: is21Students[0].id },
    include: { stream: { include: { subject: true } } },
  });
  const byStream = new Map<string, typeof s1Grades>();
  for (const g of s1Grades) {
    const arr = byStream.get(g.streamId) ?? [];
    arr.push(g);
    byStream.set(g.streamId, arr);
  }
  const gpaItems = Array.from(byStream.values()).map((entries) => {
    const summary = calculateStreamSummary(entries, entries[0].stream.subject.controlForm);
    return { gpa: summary.gpa, credits: entries[0].stream.subject.credits };
  });
  await prisma.student.update({
    where: { id: is21Students[0].id },
    data: { gpa: calculateCumulativeGpa(gpaItems) },
  });

  // 10. Pending Grade Unlock Request (Teacher -> Dept Head)
  await prisma.gradeUnlockRequest.create({
    data: {
      gradeId: lockedGradeS1.id,
      teacherId: teacher1.id,
      oldScore: 78,
      newScore: 90,
      oldAttendance: 'PRESENT',
      newAttendance: 'PRESENT',
      reason: 'Студент представил подтвержденную справку об участии в хакатоне и сдал практическую работу №1',
      documentRef: 'СЗ-118/2026',
      status: 'PENDING',
    },
  });

  // 11. UMK Materials
  await prisma.umkMaterial.createMany({
    data: [
      {
        streamId: streamWeb.id,
        title: 'Силлабус дисциплины «Разработка Web-приложений и баз данных»',
        category: 'SYLLABUS',
        fileName: 'Syllabus_Web_PM04_2026.pdf',
        fileKey: 'demo/Syllabus_Web_PM04_2026.pdf',
        fileSize: 412800,
        mimeType: 'application/pdf',
        uploadedBy: teacher1.id,
      },
      {
        streamId: streamWeb.id,
        title: 'КТП (Календарно-тематический план) на 1 семестр',
        category: 'KTP',
        fileName: 'KTP_PM04_IS21A.xlsx',
        fileKey: 'demo/KTP_PM04_IS21A.xlsx',
        fileSize: 98400,
        mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        uploadedBy: teacher1.id,
      },
      {
        streamId: streamWeb.id,
        title: 'Лекция 1–3: Архитектура REST API и проектирование PostgreSQL схем',
        category: 'LECTURE',
        fileName: 'Lecture_01_03_PostgreSQL_REST.pdf',
        fileKey: 'demo/Lecture_01_03_PostgreSQL_REST.pdf',
        fileSize: 1245000,
        mimeType: 'application/pdf',
        uploadedBy: teacher1.id,
      },
    ],
  });

  // 12. Assignments, Submissions & Chat Messages
  const assignActive = await prisma.assignment.create({
    data: {
      streamId: streamWeb.id,
      title: 'Лабораторная работа №4: Проектирование ER-диаграммы и Prisma Schema',
      description:
        'Спроектировать реляционную схему базы данных колледжа (users, students, groups, grades) в PostgreSQL и приложить SQL/Prisma файл с описанием связей.',
      availableFrom: new Date(now.getTime() - 5 * 24 * 3600 * 1000),
      deadline: new Date(now.getTime() + 6 * 24 * 3600 * 1000),
      maxScore: 100,
      createdBy: teacher1.id,
    },
  });

  const assignSubmitted = await prisma.assignment.create({
    data: {
      streamId: streamAlgoSub1.id,
      title: 'Практическая работа №2: Бинарные деревья поиска и сложность O(log N)',
      description:
        'Реализовать сбалансированное дерево поиска на TypeScript/C++ и провести замеры времени поиска.',
      availableFrom: new Date(now.getTime() - 10 * 24 * 3600 * 1000),
      deadline: new Date(now.getTime() + 2 * 24 * 3600 * 1000),
      maxScore: 100,
      createdBy: teacher2.id,
    },
  });

  const assignGraded = await prisma.assignment.create({
    data: {
      streamId: streamWeb.id,
      title: 'Практическая работа №1: Верстка адаптивного интерфейса на Tailwind CSS',
      description: 'Создать адаптивную карточку профиля студента и таблицу оценок.',
      availableFrom: new Date(now.getTime() - 20 * 24 * 3600 * 1000),
      deadline: new Date(now.getTime() - 7 * 24 * 3600 * 1000),
      maxScore: 100,
      createdBy: teacher1.id,
    },
  });

  const assignOverdue = await prisma.assignment.create({
    data: {
      streamId: streamNetworks.id,
      title: 'СРО №1: Настройка маршрутизации VLAN и межсетевого экрана',
      description: 'Выполнить конфигурацию в Packet Tracer и прикрепить файл проекта.',
      availableFrom: new Date(now.getTime() - 18 * 24 * 3600 * 1000),
      deadline: new Date(now.getTime() - 3 * 24 * 3600 * 1000),
      maxScore: 100,
      createdBy: teacher2.id,
    },
  });

  await prisma.submission.create({
    data: {
      assignmentId: assignSubmitted.id,
      studentId: is21Students[0].id,
      textAnswer:
        'Реализовал AVL-дерево на TypeScript, все тесты пройдены, время поиска на 100 000 элементов < 1 мс.',
      submittedAt: new Date(now.getTime() - 4 * 3600 * 1000),
    },
  });

  await prisma.submission.create({
    data: {
      assignmentId: assignGraded.id,
      studentId: is21Students[0].id,
      textAnswer: 'Сверстано с мобильной адаптацией и поддержкой светлой темы ЕТЭК.',
      score: 94,
      feedback: 'Отличная работа! Чистая структура компонентов и аккуратная типографика.',
      gradedBy: teacher1.id,
      gradedAt: new Date(now.getTime() - 6 * 24 * 3600 * 1000),
      transferredToJournal: true,
    },
  });

  await prisma.assignmentMessage.createMany({
    data: [
      {
        assignmentId: assignActive.id,
        studentId: is21Students[0].id,
        senderId: createdStudents[0].user.id,
        body: 'Дана Аскаровна, здравствуйте! Нужно ли включать таблицу audit_logs в схему?',
      },
      {
        assignmentId: assignActive.id,
        studentId: is21Students[0].id,
        senderId: teacher1.id,
        body: 'Здравствуйте, Арман! Да, обязательно добавьте audit_logs для фиксации изменений оценок.',
      },
    ],
  });

  // 13. Announcements
  await prisma.announcement.createMany({
    data: [
      {
        groupId: null,
        authorId: deptHead.id,
        title: 'Сроки закрытия ведомостей РК1 — до пятницы 18:00',
        body: 'Уважаемые преподаватели и студенты! Просьба завершить сдачу текущих работ и проверку журнала до закрытия аттестационного периода РК1.',
        isPinned: true,
      },
      {
        groupId: groupIs21.id,
        authorId: curator.id,
        title: 'Кураторский час группы ИС-21-А',
        body: 'В четверг в 15:00 в ауд. 305 состоится собрание группы по вопросам производственной практики и успеваемости.',
        isPinned: false,
      },
    ],
  });

  // 14. Notifications (ONLY for TEACHER, CURATOR, DEPT_HEAD, REGISTRAR!)
  await prisma.notification.createMany({
    data: [
      {
        userId: deptHead.id,
        title: 'Новая заявка на разблокировку оценки',
        body: 'Сулейменова Д.А. запросила изменение балла студента Алибеков А.Д. (78 → 90, СЗ-118/2026).',
        link: '/unlock-requests',
        type: 'UNLOCK_REQUEST',
      },
      {
        userId: teacher2.id,
        title: 'Студент сдал ответ на задание',
        body: 'Алибеков Арман отправил решение по заданию «Практическая работа №2: Бинарные деревья».',
        link: `/assignments?id=${assignSubmitted.id}`,
        type: 'SUBMISSION',
      },
      {
        userId: teacher1.id,
        title: 'Напоминание: закрытие ведомости РК1 через 18 часов',
        body: 'Поток ИС-21А-WEB-Л: проверьте оценки и рейтинг допуска студентов.',
        link: `/journal?streamId=${streamWeb.id}`,
        type: 'DEADLINE_24H',
      },
    ],
  });

  console.info('[Seed] Completed successfully!');
  console.info('[Seed] Demo credentials (password for all accounts: Etec2026!):');
  console.info('  ADMIN:     admin / 850101300111');
  console.info('  REGISTRAR: registrar / 880314400222');
  console.info('  DEPT_HEAD: depthead / 820720400333');
  console.info('  TEACHER:   teacher1 / 900511400444');
  console.info('  CURATOR:   curator / 920815400666');
  console.info('  STUDENT:   student1 / 060515550101');
  console.info('  PARENT:    parent1 / 790312300777');
}

main()
  .catch((e) => {
    console.error('[Seed] Error:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
