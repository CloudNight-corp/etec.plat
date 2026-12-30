import crypto from 'node:crypto';
import type { OrderType, Prisma, StudentStatus } from '@prisma/client';
import { NextResponse } from 'next/server';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import { buildContentDisposition, buildPortalFileName } from '@/lib/file-name';
import {
  type ContingentMeta,
  mergeWidgetConfigWithMeta,
} from '@/lib/contingent-meta';
import {
  type ContingentImportRow,
  generateContingentTemplateXlsx,
  mergeContingentSources,
  parseContingentFile,
} from '@/lib/excel-import';
import { prisma } from '@/lib/prisma';

export const maxDuration = 60;

function pickDepartmentCode(specialtyCode: string): string {
  if (specialtyCode.startsWith('06')) return 'IT';
  if (specialtyCode.startsWith('04')) return 'ECON';
  if (specialtyCode.startsWith('07') || specialtyCode.startsWith('10')) return 'TECH';
  return 'GEN-01';
}

function makeCuratorIdentifiers(curatorName: string): { iin: string; login: string; email: string } {
  const norm = curatorName.toLowerCase().replace(/\s+/g, ' ').trim();
  const hashHex = crypto.createHash('sha256').update(norm).digest('hex');
  const numPart = String(parseInt(hashHex.slice(0, 8), 16) % 100000000).padStart(8, '0');
  const iin = `8000${numPart}`;
  const login = `cur_${hashHex.slice(0, 8)}`;
  return { iin, login, email: `${login}@etec.edu.kz` };
}

function buildContingentMeta(row: ContingentImportRow): ContingentMeta {
  return {
    specialCategories: row.specialCategories || [],
    discountPercent: row.discountPercent,
    stipendTier: row.stipendTier,
    paymentStatus: row.paymentStatus,
    paymentNote: row.paymentNote,
    curatorName: row.curatorName,
    previousGroup: row.previousGroup,
    expulsionReason: row.expulsionReason,
    notes: row.notes || [],
    source: row.source,
  };
}

function buildSummary(rows: ContingentImportRow[]) {
  const validRows = rows.filter((r) => !r.errors || r.errors.length === 0);
  const errorRows = rows.filter((r) => r.errors && r.errors.length > 0);
  const uniqueGroups = Array.from(new Set(validRows.map((r) => r.groupName)));
  const uniqueSpecialties = Array.from(new Set(validRows.map((r) => r.specialtyCode)));
  const grantCount = validRows.filter((r) => r.fundingType === 'STATE_GRANT').length;
  const paidCount = validRows.filter((r) => r.fundingType === 'PAID').length;
  const activeCount = validRows.filter((r) => r.status === 'ACTIVE').length;
  const acadLeaveCount = validRows.filter((r) => r.status === 'ACADEMIC_LEAVE').length;
  const expelledCount = validRows.filter((r) => r.status === 'EXPELLED').length;
  const graduatedCount = validRows.filter((r) => r.status === 'GRADUATED').length;
  const debtorsCount = validRows.filter((r) => (r.tuitionDebt || 0) > 0).length;
  const specialCategoriesCount = validRows.filter(
    (r) => (r.specialCategories || []).length > 0
  ).length;
  const ordersCount = validRows.reduce((acc, r) => acc + (r.orders?.length || 0), 0);

  return {
    total: rows.length,
    valid: validRows.length,
    errors: errorRows.length,
    groupsCount: uniqueGroups.length,
    specialtiesCount: uniqueSpecialties.length,
    grantCount,
    paidCount,
    activeCount,
    acadLeaveCount,
    expelledCount,
    graduatedCount,
    debtorsCount,
    specialCategoriesCount,
    ordersCount,
  };
}

async function commitContingentRows(
  validRows: ContingentImportRow[],
  actorUserId: string
) {
  // 1. Ensure Departments exist
  const existingDepts = await prisma.department.findMany();
  const deptMap = new Map(existingDepts.map((d) => [d.code, d]));

  const ensureDept = async (code: string) => {
    const found = deptMap.get(code);
    if (found) return found;
    const names: Record<string, { ru: string; kk: string; en: string }> = {
      IT: {
        ru: 'Отделение информационных технологий',
        kk: 'Ақпараттық технологиялар бөлімі',
        en: 'Information Technology Department',
      },
      ECON: {
        ru: 'Отделение экономики, учёта и права',
        kk: 'Экономика, есеп және құқық бөлімі',
        en: 'Economics, Accounting & Law Department',
      },
      TECH: {
        ru: 'Техническое и транспортное отделение',
        kk: 'Техникалық және көлік бөлімі',
        en: 'Technical & Transport Department',
      },
      'GEN-01': {
        ru: 'Общее отделение ТиПО',
        kk: 'Жалпы ТжКБ бөлімі',
        en: 'General TVET Department',
      },
    };
    const meta = names[code] || names['GEN-01'];
    const created = await prisma.department.create({
      data: { code, nameRu: meta.ru, nameKk: meta.kk, nameEn: meta.en },
    });
    deptMap.set(code, created);
    return created;
  };

  // 2. Load existing Specialties, Groups, Curators, Users, Orders, Receipts in batch
  const [existingSpecs, existingGroups, existingStaff] = await Promise.all([
    prisma.specialty.findMany(),
    prisma.group.findMany(),
    prisma.user.findMany({
      where: { role: { in: ['TEACHER', 'CURATOR'] } },
      select: { id: true, fullName: true, iin: true, login: true },
    }),
  ]);

  const specMap = new Map(existingSpecs.map((s) => [s.code, s]));
  const groupMap = new Map(existingGroups.map((g) => [g.name, g]));
  const curatorByName = new Map(
    existingStaff.map((u) => [u.fullName.toLowerCase().replace(/\s+/g, ' ').trim(), u])
  );

  // Pre-hash default password once for the whole batch
  const defaultBatchPassword = `Etec${new Date().getFullYear()}!`;
  const passwordHash = await hashPassword(defaultBatchPassword);

  const ensureCurator = async (curatorName?: string): Promise<string | null> => {
    if (!curatorName || curatorName.length < 3) return null;
    const key = curatorName.toLowerCase().replace(/\s+/g, ' ').trim();
    const existing = curatorByName.get(key);
    if (existing) return existing.id;

    const ids = makeCuratorIdentifiers(curatorName);
    const byIin = await prisma.user.findUnique({ where: { iin: ids.iin } });
    if (byIin) {
      curatorByName.set(key, byIin);
      return byIin.id;
    }

    const created = await prisma.user.create({
      data: {
        iin: ids.iin,
        login: ids.login,
        email: ids.email,
        passwordHash,
        role: 'TEACHER',
        fullName: curatorName,
        preferredLocale: 'ru',
        roleAssignments: {
          create: [{ role: 'TEACHER' }, { role: 'CURATOR' }],
        },
      },
    });
    curatorByName.set(key, created);
    return created.id;
  };

  let createdSpecialtiesCount = 0;
  let createdGroupsCount = 0;
  let createdCount = 0;
  let updatedCount = 0;
  let ordersLinkedCount = 0;
  let paymentsRecordedCount = 0;

  // Batch prefetch users by IIN and emails
  const batchIins = Array.from(new Set(validRows.map((r) => r.iin)));
  const batchEmails = Array.from(new Set(validRows.map((r) => r.email.toLowerCase())));
  const [existingUsersByIin, existingEmailUsers] = await Promise.all([
    prisma.user.findMany({
      where: { iin: { in: batchIins } },
      include: { studentProfile: true },
    }),
    prisma.user.findMany({
      where: { email: { in: batchEmails } },
      select: { email: true, iin: true },
    }),
  ]);
  const userByIin = new Map(existingUsersByIin.map((u) => [u.iin, u]));
  const emailOwnerIin = new Map(existingEmailUsers.map((u) => [u.email.toLowerCase(), u.iin]));

  // Batch prefetch orders
  const batchOrderNumbers = Array.from(
    new Set(validRows.flatMap((r) => (r.orders || []).map((o) => o.number)))
  );
  const existingOrders =
    batchOrderNumbers.length > 0
      ? await prisma.order.findMany({
          where: { number: { in: batchOrderNumbers } },
          include: { items: { select: { studentId: true } } },
        })
      : [];
  const orderMap = new Map(existingOrders.map((o) => [o.number, o]));

  // Batch prefetch payment receipts
  const batchReceipts = validRows.flatMap((r) => [
    `IMP-CHG-2627-${r.iin}`,
    `IMP-PAY-2627-${r.iin}`,
  ]);
  const existingPayments =
    batchReceipts.length > 0
      ? await prisma.paymentRecord.findMany({
          where: { receiptNo: { in: batchReceipts } },
          select: { id: true, receiptNo: true, amount: true },
        })
      : [];
  const paymentByReceipt = new Map(
    existingPayments
      .filter((p) => p.receiptNo)
      .map((p) => [p.receiptNo as string, p])
  );

  const credentialsRows: Array<{
    iin: string;
    fullName: string;
    groupName: string;
    login: string;
    tempPassword: string;
    action: 'CREATED' | 'UPDATED';
  }> = [];

  for (const row of validRows) {
    // 1. Specialty
    let spec = specMap.get(row.specialtyCode);
    if (!spec) {
      const dept = await ensureDept(pickDepartmentCode(row.specialtyCode));
      spec = await prisma.specialty.create({
        data: {
          departmentId: dept.id,
          code: row.specialtyCode,
          nameRu: row.specialtyName || `Специальность ${row.specialtyCode}`,
          nameKk: row.specialtyName || `Мамандық ${row.specialtyCode}`,
          nameEn: row.specialtyName || `Specialty ${row.specialtyCode}`,
          qualificationRu: row.qualificationName || 'Специалист среднего звена',
          qualificationKk: row.qualificationName || 'Орта буын маманы',
          qualificationEn: row.qualificationName || 'Mid-level Specialist',
          studyDurationMonths: 34,
        },
      });
      specMap.set(spec.code, spec);
      createdSpecialtiesCount++;
    }

    // 2. Curator (only authoritative active 26-27 rows set group's curator)
    const isAuthoritativeSource =
      row.source === 'EXCEL_26_27' || row.source === 'MERGED';
    const curatorId =
      isAuthoritativeSource && row.curatorName
        ? await ensureCurator(row.curatorName)
        : null;

    // 3. Group
    let group = groupMap.get(row.groupName);
    if (!group) {
      group = await prisma.group.create({
        data: {
          name: row.groupName,
          specialtyId: spec.id,
          course: row.course,
          admissionYear: row.admissionYear,
          language: row.studyLanguage,
          curatorId,
        },
      });
      groupMap.set(group.name, group);
      createdGroupsCount++;
    } else if (curatorId && group.curatorId !== curatorId) {
      group = await prisma.group.update({
        where: { id: group.id },
        data: {
          curatorId,
          course: row.course,
          language: row.studyLanguage,
        },
      });
      groupMap.set(group.name, group);
    }

    // 4. Upsert User + Student
    const meta = buildContingentMeta(row);
    const existingUser = userByIin.get(row.iin);
    let studentId: string;

    const tuitionFee = row.tuitionFee ?? 0;
    const tuitionPaid = row.tuitionPaid ?? 0;
    const tuitionDebt = row.tuitionDebt ?? Math.max(0, tuitionFee - tuitionPaid);

    if (existingUser) {
      const nextWidgetConfig = mergeWidgetConfigWithMeta(
        existingUser.widgetConfigJson,
        meta
      ) as Prisma.InputJsonValue;

      await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          fullName: row.fullName,
          phone: row.phone ?? existingUser.phone,
          preferredLocale: row.studyLanguage,
          widgetConfigJson: nextWidgetConfig,
        },
      });

      if (existingUser.studentProfile) {
        await prisma.student.update({
          where: { id: existingUser.studentProfile.id },
          data: {
            groupId: group.id,
            specialtyId: spec.id,
            course: row.course,
            fundingType: row.fundingType,
            fundingSource: row.fundingSource,
            status: row.status as StudentStatus,
            academicLeaveReason: row.academicLeaveReason ?? null,
            nobdId: row.nobdId ?? existingUser.studentProfile.nobdId,
            qualificationCode: row.qualificationCode ?? null,
            qualificationName: row.qualificationName ?? null,
            educationLevel: row.educationLevel ?? null,
            studyLanguage: row.studyLanguage,
            studyForm: row.studyForm,
            isDualEducation: row.isDualEducation,
            scholarshipAssigned: row.scholarshipAssigned,
            scholarshipAmount: row.scholarshipAmount,
            tuitionFee,
            tuitionPaid,
            tuitionDebt,
            enrollmentOrderNo: row.enrollmentOrderNo ?? null,
            enrollmentDate: row.enrollmentDate ? new Date(row.enrollmentDate) : null,
            graduationDate: row.graduationDate ? new Date(row.graduationDate) : null,
            birthDate: row.birthDate ? new Date(row.birthDate) : null,
            gender: row.gender ?? null,
          },
        });
        studentId = existingUser.studentProfile.id;
      } else {
        const createdSt = await prisma.student.create({
          data: {
            userId: existingUser.id,
            groupId: group.id,
            specialtyId: spec.id,
            course: row.course,
            subgroup: row.subgroup || 1,
            fundingType: row.fundingType,
            fundingSource: row.fundingSource,
            status: row.status as StudentStatus,
            academicLeaveReason: row.academicLeaveReason ?? null,
            admissionYear: row.admissionYear,
            nobdId: row.nobdId ?? null,
            qualificationCode: row.qualificationCode ?? null,
            qualificationName: row.qualificationName ?? null,
            educationLevel: row.educationLevel ?? null,
            studyLanguage: row.studyLanguage,
            studyForm: row.studyForm,
            isDualEducation: row.isDualEducation,
            scholarshipAssigned: row.scholarshipAssigned,
            scholarshipAmount: row.scholarshipAmount,
            tuitionFee,
            tuitionPaid,
            tuitionDebt,
            enrollmentOrderNo: row.enrollmentOrderNo ?? null,
            enrollmentDate: row.enrollmentDate ? new Date(row.enrollmentDate) : null,
            graduationDate: row.graduationDate ? new Date(row.graduationDate) : null,
            birthDate: row.birthDate ? new Date(row.birthDate) : null,
            gender: row.gender ?? null,
          },
        });
        studentId = createdSt.id;
      }

      updatedCount++;
      credentialsRows.push({
        iin: row.iin,
        fullName: row.fullName,
        groupName: row.groupName,
        login: existingUser.login,
        tempPassword: '(сохранён прежний)',
        action: 'UPDATED',
      });
    } else {
      const uniqueLogin = row.login || `st_${row.iin}`;
      let uniqueEmail = (row.email || `${uniqueLogin}@etec.edu.kz`).toLowerCase();
      const ownerIin = emailOwnerIin.get(uniqueEmail);
      if (ownerIin && ownerIin !== row.iin) {
        uniqueEmail = `st_${row.iin}@etec.edu.kz`;
      }
      emailOwnerIin.set(uniqueEmail, row.iin);

      const createdUser = await prisma.user.create({
        data: {
          iin: row.iin,
          login: uniqueLogin,
          email: uniqueEmail,
          phone: row.phone ?? null,
          passwordHash,
          role: 'STUDENT',
          fullName: row.fullName,
          preferredLocale: row.studyLanguage,
          widgetConfigJson: { contingentMeta: meta } as unknown as Prisma.InputJsonValue,
        },
      });

      const createdStudent = await prisma.student.create({
        data: {
          userId: createdUser.id,
          groupId: group.id,
          specialtyId: spec.id,
          course: row.course,
          subgroup: row.subgroup || 1,
          fundingType: row.fundingType,
          fundingSource: row.fundingSource,
          status: row.status as StudentStatus,
          academicLeaveReason: row.academicLeaveReason ?? null,
          admissionYear: row.admissionYear,
          nobdId: row.nobdId ?? null,
          qualificationCode: row.qualificationCode ?? null,
          qualificationName: row.qualificationName ?? null,
          educationLevel: row.educationLevel ?? null,
          studyLanguage: row.studyLanguage,
          studyForm: row.studyForm,
          isDualEducation: row.isDualEducation,
          scholarshipAssigned: row.scholarshipAssigned,
          scholarshipAmount: row.scholarshipAmount,
          tuitionFee,
          tuitionPaid,
          tuitionDebt,
          enrollmentOrderNo: row.enrollmentOrderNo ?? null,
          enrollmentDate: row.enrollmentDate ? new Date(row.enrollmentDate) : null,
          graduationDate: row.graduationDate ? new Date(row.graduationDate) : null,
          birthDate: row.birthDate ? new Date(row.birthDate) : null,
          gender: row.gender ?? null,
        },
      });
      studentId = createdStudent.id;
      userByIin.set(row.iin, { ...createdUser, studentProfile: createdStudent });

      createdCount++;
      credentialsRows.push({
        iin: row.iin,
        fullName: row.fullName,
        groupName: row.groupName,
        login: uniqueLogin,
        tempPassword: defaultBatchPassword,
        action: 'CREATED',
      });
    }

    // 5. Idempotently record Orders
    for (const ord of row.orders || []) {
      let existingOrder = orderMap.get(ord.number);
      if (!existingOrder) {
        try {
          const createdOrder = await prisma.order.create({
            data: {
              number: ord.number,
              date: ord.date ? new Date(ord.date) : new Date('2026-09-01T00:00:00Z'),
              type: ord.type as OrderType,
              reason: ord.reason || `Приказ ${ord.number}`,
              createdBy: actorUserId,
            },
            include: { items: { select: { studentId: true } } },
          });
          orderMap.set(ord.number, createdOrder);
          existingOrder = createdOrder;
        } catch {
          const refetched = await prisma.order.findUnique({
            where: { number: ord.number },
            include: { items: { select: { studentId: true } } },
          });
          if (refetched) {
            orderMap.set(ord.number, refetched);
            existingOrder = refetched;
          }
        }
      }

      if (
        existingOrder &&
        !existingOrder.items.some((item) => item.studentId === studentId)
      ) {
        await prisma.orderItem.create({
          data: {
            orderId: existingOrder.id,
            studentId,
            toGroupId: group.id,
            toCourse: row.course,
            toStatus: row.status as StudentStatus,
          },
        });
        existingOrder.items.push({ studentId });
        ordersLinkedCount++;
      }
    }

    // 6. Idempotently record PaymentRecords for PAID students with tuitionFee > 0
    if (row.fundingType === 'PAID' && tuitionFee > 0) {
      const chgReceipt = `IMP-CHG-2627-${row.iin}`;
      if (!paymentByReceipt.has(chgReceipt)) {
        const discountLabel = row.discountPercent ? ` (скидка ${row.discountPercent}%)` : '';
        const createdChg = await prisma.paymentRecord.create({
          data: {
            studentId,
            type: 'TUITION',
            direction: 'CHARGE',
            amount: tuitionFee,
            description: `Начисление за 2026–2027 уч. год${discountLabel}`,
            receiptNo: chgReceipt,
            paidAt: new Date('2026-09-01T00:00:00Z'),
            recordedBy: actorUserId,
          },
        });
        paymentByReceipt.set(chgReceipt, {
          id: createdChg.id,
          receiptNo: chgReceipt,
          amount: tuitionFee,
        });
        paymentsRecordedCount++;
      }

      if (tuitionPaid > 0) {
        const payReceipt = `IMP-PAY-2627-${row.iin}`;
        if (!paymentByReceipt.has(payReceipt)) {
          const payDesc =
            row.paymentStatus === 'PAID' && row.paymentNote
              ? `Оплата обучения 2026–2027 (${row.paymentNote})`
              : 'Оплата обучения за 2026–2027 уч. год';
          const createdPay = await prisma.paymentRecord.create({
            data: {
              studentId,
              type: 'TUITION',
              direction: 'PAYMENT',
              amount: tuitionPaid,
              description: payDesc,
              receiptNo: payReceipt,
              paidAt: new Date('2026-09-15T00:00:00Z'),
              recordedBy: actorUserId,
            },
          });
          paymentByReceipt.set(payReceipt, {
            id: createdPay.id,
            receiptNo: payReceipt,
            amount: tuitionPaid,
          });
          paymentsRecordedCount++;
        }
      }
    }
  }

  const csvHeader = 'ИИН;ФИО;Группа;Логин;Временный пароль;Действие';
  const csvLines = credentialsRows.map(
    (c) =>
      `${c.iin};"${c.fullName.replace(/"/g, '""')}";"${c.groupName}";${c.login};${c.tempPassword};${c.action}`
  );
  const credentialsCsv = '\uFEFF' + [csvHeader, ...csvLines].join('\n');

  return {
    createdCount,
    updatedCount,
    createdGroupsCount,
    createdSpecialtiesCount,
    ordersLinkedCount,
    paymentsRecordedCount,
    credentialsCsv,
  };
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const buffer = await generateContingentTemplateXlsx();
  const fileName = buildPortalFileName({
    kind: 'CONTINGENT_TEMPLATE',
    ext: 'xlsx',
  });
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': buildContentDisposition(fileName, 'attachment'),
    },
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const contentType = req.headers.get('content-type') || '';

    // Mode A: JSON chunked batch commit (fast & timeout-safe for 900+ students!)
    if (contentType.includes('application/json')) {
      const body = (await req.json()) as {
        action?: string;
        format?: string;
        rows?: ContingentImportRow[];
      };
      if (body.action !== 'COMMIT_BATCH' || !Array.isArray(body.rows)) {
        return NextResponse.json({ error: 'Некорректный формат пакета' }, { status: 400 });
      }
      const validRows = body.rows.filter(
        (r) => r && /^\d{12}$/.test(r.iin) && r.fullName && r.fullName.length >= 2
      );
      if (validRows.length === 0) {
        return NextResponse.json({
          ok: true,
          format: body.format || 'BATCH',
          createdCount: 0,
          updatedCount: 0,
          createdGroupsCount: 0,
          createdSpecialtiesCount: 0,
          ordersLinkedCount: 0,
          paymentsRecordedCount: 0,
          credentialsCsv: '',
        });
      }

      const result = await commitContingentRows(validRows, user.id);
      return NextResponse.json({
        ok: true,
        format: body.format || 'MERGED',
        ...result,
      });
    }

    // Mode B: Multipart file upload (1 file OR Excel + NOBD CSV merged together)
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const secondaryFile = formData.get('secondaryFile') as File | null;
    const commit = formData.get('commit') === 'true';

    if (!file) {
      return NextResponse.json({ error: 'Файл не прикреплен' }, { status: 400 });
    }

    const buf1 = Buffer.from(await file.arrayBuffer());
    const parsed1 = await parseContingentFile(buf1, file.name);

    let format: string = parsed1.format;
    let rows: ContingentImportRow[] = parsed1.rows;

    if (secondaryFile && secondaryFile.size > 0) {
      const buf2 = Buffer.from(await secondaryFile.arrayBuffer());
      const parsed2 = await parseContingentFile(buf2, secondaryFile.name);

      if (parsed1.format === 'NOBD_CSV' && parsed2.format !== 'NOBD_CSV') {
        rows = mergeContingentSources(parsed2.rows, parsed1.rows);
        format = 'MERGED_XLSX_CSV';
      } else if (parsed2.format === 'NOBD_CSV' && parsed1.format !== 'NOBD_CSV') {
        rows = mergeContingentSources(parsed1.rows, parsed2.rows);
        format = 'MERGED_XLSX_CSV';
      } else {
        rows = mergeContingentSources(parsed1.rows, parsed2.rows);
        format = `${parsed1.format}+${parsed2.format}`;
      }
    }

    const summary = buildSummary(rows);
    const validRows = rows.filter((r) => r.errors.length === 0);

    if (!commit) {
      return NextResponse.json({
        format,
        summary,
        preview: rows.slice(0, 100),
        // Return valid rows so client can chunk-commit in batches of 40 without timeouts
        validRows,
      });
    }

    if (validRows.length === 0) {
      return NextResponse.json(
        { error: 'Нет корректных строк для импорта' },
        { status: 400 }
      );
    }

    const result = await commitContingentRows(validRows, user.id);

    return NextResponse.json({
      ok: true,
      format,
      importedCount: result.createdCount,
      errorsCount: summary.errors,
      ...result,
    });
  } catch (err) {
    console.error('[Contingent Import]', err);
    return NextResponse.json(
      { error: 'Ошибка разбора файла (поддерживаются НОБД .csv UTF-16LE/UTF-8 и рабочий .xlsx)' },
      { status: 400 }
    );
  }
}
