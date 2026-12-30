import { Prisma } from '@prisma/client';
import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { buildContentDisposition, buildPortalFileName, shortPersonName } from '@/lib/file-name';
import {
  buildCanonicalSignText,
  computePortalHmacSeal,
  extractSignatureInfo,
  generateDocId,
  resolvePublicBaseUrl,
  sha256Hex,
  type SignedDocumentPayload,
} from '@/lib/document-signing';
import { calculateCumulativeGpa, calculateStreamSummary, scoreToGradeMeta } from '@/lib/grading';
import { cleanSubjectDisplayName } from '@/lib/labels';
import { prisma } from '@/lib/prisma';
import { generateTranscriptPdf } from '@/lib/reports';
import { isStatusPublished } from '@/lib/statement-visibility';
import { AppLocale, pickLocalized, pickLocalizedQualification } from '@/lib/utils';

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const existingCode = searchParams.get('code')?.trim() || '';
  const rawLocale = searchParams.get('locale');
  const locale: AppLocale =
    rawLocale === 'kk' || rawLocale === 'en' ? rawLocale : 'ru';
  const appUrl = resolvePublicBaseUrl(req);

  let studentId = searchParams.get('studentId') || '';
  let existingDoc: {
    code: string;
    studentId: string;
    issuedAt: Date;
    payloadJson: unknown;
    issuer: { fullName: string };
  } | null = null;

  if (existingCode) {
    existingDoc = await prisma.documentVerification.findUnique({
      where: { code: existingCode },
      include: { issuer: { select: { fullName: true } } },
    });
    if (!existingDoc) {
      return NextResponse.json({ error: 'Подписанный документ не найден' }, { status: 404 });
    }
    studentId = existingDoc.studentId;
    if (
      user.role === 'STUDENT' &&
      user.studentProfile &&
      existingDoc.studentId !== user.studentProfile.id
    ) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
  } else if (user.role === 'STUDENT' && user.studentProfile) {
    studentId = user.studentProfile.id;
  } else if (user.role === 'PARENT' && user.parentLinks[0]) {
    studentId = user.parentLinks[0].studentId;
  }

  if (!studentId) {
    return NextResponse.json({ error: 'Не указан студент' }, { status: 400 });
  }

  const student = await prisma.student.findUnique({
    where: { id: studentId },
    include: {
      user: true,
      group: true,
      specialty: true,
    },
  });
  if (!student) {
    return NextResponse.json({ error: 'Студент не найден' }, { status: 404 });
  }

  const streams = await prisma.stream.findMany({
    where: {
      groupId: student.groupId,
      isArchived: false,
      OR: [{ subgroup: 0 }, { subgroup: student.subgroup }],
    },
    include: {
      subject: true,
      grades: { where: { studentId: student.id } },
      statements: {
        where: { status: { in: ['SUBMITTED', 'APPROVED'] } },
        include: { rows: { where: { studentId: student.id } } },
      },
    },
    orderBy: [{ academicYear: 'asc' }, { semester: 'asc' }],
  });

  const rows = streams.map((s) => {
    let sum = calculateStreamSummary(s.grades, s.subject.controlForm);
    const pubStmts = s.statements.filter((sm) => isStatusPublished(sm.status));
    const examRow = pubStmts.find((sm) => sm.type === 'EXAM')?.rows[0] ?? null;
    const creditRow = pubStmts.find((sm) => sm.type === 'CREDIT')?.rows[0] ?? null;
    const bestStmt =
      examRow && examRow.finalScore !== null
        ? examRow
        : creditRow && creditRow.finalScore !== null
        ? creditRow
        : null;
    if (bestStmt && bestStmt.finalScore !== null) {
      const meta = scoreToGradeMeta(bestStmt.finalScore);
      sum = {
        ...sum,
        finalScore: bestStmt.finalScore,
        letter: bestStmt.letter ?? meta.letter,
        gpa: bestStmt.gpa ?? meta.gpa,
        traditionalRu: meta.traditionalRu,
        traditionalKk: meta.traditionalKk,
        traditionalEn: meta.traditionalEn,
      };
    }
    const traditional =
      locale === 'kk'
        ? sum.traditionalKk
        : locale === 'en'
        ? sum.traditionalEn
        : sum.traditionalRu;

    const rawName =
      student.group.language === 'kk'
        ? s.customTitleKk || s.subject.nameKk || s.subject.nameRu
        : s.customTitleRu || pickLocalized(s.subject, locale);

    return {
      semester: s.semester,
      subjectCode: s.subject.code,
      subjectName: cleanSubjectDisplayName(rawName),
      credits: s.subject.credits,
      finalScore: sum.finalScore,
      letter: sum.letter,
      gpa: sum.gpa,
      traditional,
    };
  });

  const cumulativeGpa = calculateCumulativeGpa(
    rows.map((r) => ({ gpa: r.gpa, credits: r.credits }))
  );

  let code: string;
  let issuedAt: Date;
  let signature;

  if (existingDoc) {
    code = existingDoc.code;
    issuedAt = existingDoc.issuedAt;
    signature = extractSignatureInfo(
      existingDoc.payloadJson,
      existingDoc.issuer.fullName,
      existingDoc.issuedAt
    );
  } else {
    code = generateDocId('TR');
    issuedAt = new Date();
    const canonicalText = buildCanonicalSignText({
      docId: code,
      docType: 'TRANSCRIPT',
      studentName: student.user.fullName,
      iin: student.user.iin,
      groupName: student.group.name,
      specialtyCode: student.specialty.code,
      signerName: user.fullName,
      signedAtIso: issuedAt.toISOString(),
    });
    const payloadData: SignedDocumentPayload = {
      docId: code,
      studentName: student.user.fullName,
      iin: student.user.iin,
      groupName: student.group.name,
      specialtyCode: student.specialty.code,
      specialtyName: student.specialty.nameRu,
      cumulativeGpa,
      signatureType: 'PORTAL_SEAL',
      signerName: user.fullName,
      signerRole: user.role === 'REGISTRAR' ? 'Офис-регистратор' : 'Сотрудник ЕТЭК',
      signedAt: issuedAt.toISOString(),
      contentHash: sha256Hex(canonicalText),
      portalSeal: computePortalHmacSeal(canonicalText),
    };
    await prisma.documentVerification.create({
      data: {
        code,
        docType: 'TRANSCRIPT',
        studentId: student.id,
        issuedBy: user.id,
        locale,
        issuedAt,
        payloadJson: payloadData as unknown as Prisma.InputJsonValue,
      },
    });
    signature = extractSignatureInfo(payloadData, user.fullName, issuedAt);
  }

  const verifyUrl = `${appUrl}/verify/${code}`;

  const pdfBuffer = await generateTranscriptPdf({
    locale,
    verificationCode: code,
    verifyUrl,
    studentName: student.user.fullName,
    iin: student.user.iin,
    groupName: student.group.name,
    specialtyCode: student.specialty.code,
    specialtyName: pickLocalized(student.specialty, locale),
    qualificationName: pickLocalizedQualification(student.specialty, locale),
    fundingType: student.fundingType,
    course: student.course,
    cumulativeGpa,
    issuedAt,
    signature,
    rows,
  });

  const fileName = buildPortalFileName({
    kind: 'TRANSCRIPT',
    ext: 'pdf',
    personName: shortPersonName(student.user.fullName),
    groupName: student.group.name,
  });

  return new NextResponse(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': buildContentDisposition(fileName, 'inline'),
    },
  });
}
