import { NextResponse } from 'next/server';
import { getCurrentUser, hashPassword } from '@/lib/auth';
import {
  generateContingentTemplateXlsx,
  parseContingentFile,
} from '@/lib/excel-import';
import { prisma } from '@/lib/prisma';

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!['REGISTRAR', 'ADMIN'].includes(user.role)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  const buffer = await generateContingentTemplateXlsx();
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      'Content-Type':
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition':
        'attachment; filename="etec_contingent_template.xlsx"',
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
    const formData = await req.formData();
    const file = formData.get('file') as File | null;
    const commit = formData.get('commit') === 'true';

    if (!file) {
      return NextResponse.json({ error: 'Файл не прикреплен' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const { format, rows } = await parseContingentFile(buffer, file.name);

    const validRows = rows.filter((r) => r.errors.length === 0);
    const errorRows = rows.filter((r) => r.errors.length > 0);
    const uniqueGroups = Array.from(new Set(validRows.map((r) => r.groupName)));
    const uniqueSpecialties = Array.from(new Set(validRows.map((r) => r.specialtyCode)));
    const grantCount = validRows.filter((r) => r.fundingType === 'STATE_GRANT').length;
    const paidCount = validRows.filter((r) => r.fundingType === 'PAID').length;
    const acadLeaveCount = validRows.filter((r) => r.status === 'ACADEMIC_LEAVE').length;

    if (!commit) {
      return NextResponse.json({
        format,
        summary: {
          total: rows.length,
          valid: validRows.length,
          errors: errorRows.length,
          groupsCount: uniqueGroups.length,
          specialtiesCount: uniqueSpecialties.length,
          grantCount,
          paidCount,
          acadLeaveCount,
        },
        preview: rows.slice(0, 100),
      });
    }

    if (validRows.length === 0) {
      return NextResponse.json(
        { error: 'Нет корректных строк для импорта' },
        { status: 400 }
      );
    }

    // Ensure at least one default department exists for auto-created specialties
    let defaultDept = await prisma.department.findFirst({ orderBy: { code: 'asc' } });
    if (!defaultDept) {
      defaultDept = await prisma.department.create({
        data: {
          code: 'GEN-01',
          nameRu: 'Общее отделение ТиПО',
          nameKk: 'Жалпы ТжКБ бөлімі',
          nameEn: 'General TVET Department',
        },
      });
    }

    const existingSpecs = await prisma.specialty.findMany();
    const specMap = new Map(existingSpecs.map((s) => [s.code, s]));

    const existingGroups = await prisma.group.findMany();
    const groupMap = new Map(existingGroups.map((g) => [g.name, g]));

    let createdSpecialtiesCount = 0;
    let createdGroupsCount = 0;
    let createdCount = 0;
    let updatedCount = 0;

    // Pre-hash default batch password once (super fast for 794 students!)
    const defaultBatchPassword = `Etec${new Date().getFullYear()}!`;
    const passwordHash = await hashPassword(defaultBatchPassword);

    const credentialsRows: Array<{
      iin: string;
      fullName: string;
      groupName: string;
      login: string;
      tempPassword: string;
      action: 'CREATED' | 'UPDATED';
    }> = [];

    for (const row of validRows) {
      // 1. Auto-create Specialty if missing
      let spec = specMap.get(row.specialtyCode);
      if (!spec) {
        spec = await prisma.specialty.create({
          data: {
            departmentId: defaultDept.id,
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

      // 2. Auto-create Group if missing
      let group = groupMap.get(row.groupName);
      if (!group) {
        group = await prisma.group.create({
          data: {
            name: row.groupName,
            specialtyId: spec.id,
            course: row.course,
            admissionYear: row.admissionYear,
            language: row.studyLanguage,
          },
        });
        groupMap.set(group.name, group);
        createdGroupsCount++;
      }

      // 3. Upsert Student by IIN
      const existingUser = await prisma.user.findUnique({
        where: { iin: row.iin },
        include: { studentProfile: true },
      });

      if (existingUser) {
        await prisma.$transaction(async (tx) => {
          await tx.user.update({
            where: { id: existingUser.id },
            data: {
              fullName: row.fullName,
              phone: row.phone ?? existingUser.phone,
              preferredLocale: row.studyLanguage,
            },
          });

          if (existingUser.studentProfile) {
            await tx.student.update({
              where: { id: existingUser.studentProfile.id },
              data: {
                groupId: group.id,
                specialtyId: spec.id,
                course: row.course,
                fundingType: row.fundingType,
                fundingSource: row.fundingSource,
                status: row.status,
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
                tuitionFee: row.tuitionFee,
                enrollmentOrderNo: row.enrollmentOrderNo ?? null,
                enrollmentDate: row.enrollmentDate ? new Date(row.enrollmentDate) : null,
                graduationDate: row.graduationDate ? new Date(row.graduationDate) : null,
                birthDate: row.birthDate ? new Date(row.birthDate) : null,
                gender: row.gender ?? null,
              },
            });
          } else {
            await tx.student.create({
              data: {
                userId: existingUser.id,
                groupId: group.id,
                specialtyId: spec.id,
                course: row.course,
                subgroup: row.subgroup,
                fundingType: row.fundingType,
                fundingSource: row.fundingSource,
                status: row.status,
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
                tuitionFee: row.tuitionFee,
                enrollmentOrderNo: row.enrollmentOrderNo ?? null,
                enrollmentDate: row.enrollmentDate ? new Date(row.enrollmentDate) : null,
                graduationDate: row.graduationDate ? new Date(row.graduationDate) : null,
                birthDate: row.birthDate ? new Date(row.birthDate) : null,
                gender: row.gender ?? null,
              },
            });
          }
        });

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
        // Ensure unique login/email
        const uniqueLogin = row.login;
        let uniqueEmail = row.email.toLowerCase();
        const emailTaken = await prisma.user.findUnique({ where: { email: uniqueEmail } });
        if (emailTaken) {
          uniqueEmail = `st_${row.iin}@etec.edu.kz`;
        }

        await prisma.$transaction(async (tx) => {
          const u = await tx.user.create({
            data: {
              iin: row.iin,
              login: uniqueLogin,
              email: uniqueEmail,
              phone: row.phone ?? null,
              passwordHash,
              role: 'STUDENT',
              fullName: row.fullName,
              preferredLocale: row.studyLanguage,
            },
          });
          await tx.student.create({
            data: {
              userId: u.id,
              groupId: group.id,
              specialtyId: spec.id,
              course: row.course,
              subgroup: row.subgroup,
              fundingType: row.fundingType,
              fundingSource: row.fundingSource,
              status: row.status,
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
              tuitionFee: row.tuitionFee,
              enrollmentOrderNo: row.enrollmentOrderNo ?? null,
              enrollmentDate: row.enrollmentDate ? new Date(row.enrollmentDate) : null,
              graduationDate: row.graduationDate ? new Date(row.graduationDate) : null,
              birthDate: row.birthDate ? new Date(row.birthDate) : null,
              gender: row.gender ?? null,
            },
          });
        });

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
    }

    const csvHeader = 'ИИН;ФИО;Группа;Логин;Временный пароль;Действие';
    const csvLines = credentialsRows.map(
      (c) =>
        `${c.iin};"${c.fullName.replace(/"/g, '""')}";"${c.groupName}";${c.login};${c.tempPassword};${c.action}`
    );
    const credentialsCsv = '\uFEFF' + [csvHeader, ...csvLines].join('\n');

    return NextResponse.json({
      ok: true,
      format,
      importedCount: createdCount,
      createdCount,
      updatedCount,
      createdGroupsCount,
      createdSpecialtiesCount,
      errorsCount: errorRows.length,
      credentialsCsv,
    });
  } catch (err) {
    console.error('[Contingent Import]', err);
    return NextResponse.json(
      { error: 'Ошибка разбора файла (поддерживаются НОБД .csv UTF-16LE/UTF-8 и .xlsx)' },
      { status: 400 }
    );
  }
}
