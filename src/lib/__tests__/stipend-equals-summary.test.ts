import { describe, expect, it } from 'vitest';
import {
  applyApprovedMonthStudentEdit,
  type ApprovedMonthRecordEditable,
} from '@/lib/approved-month-editor';
import {
  reconcileStipendWithSummary,
  sanitizeMonthlyStudentId,
} from '@/lib/list-reconciler';
import {
  classifyExcludedStatementReason,
  detectTwoSemesterSubjects,
  isStatementInTargetSemester,
  resolveStatementEffectiveSemester,
} from '@/lib/semester-resolution';
import { DEFAULT_TARIFF_VERSIONS } from '@/lib/stipend-tariffs';

describe('Б-64: Предмет на два полугодия и определение полугодия ведомости', () => {
  it('routes approved December statements with stream.semester=2 into 1st semester (ВЗ-2026-301, ВЭ-2026-216, ВЭ-2026-217)', () => {
    const stmt = { status: 'APPROVED', approvedAt: '2026-12-26T10:00:00.000Z' };
    expect(resolveStatementEffectiveSemester(stmt, 2)).toBe(1);
    expect(isStatementInTargetSemester(stmt, 2, 1)).toBe(true);
    expect(isStatementInTargetSemester(stmt, 2, 2)).toBe(false);
    expect(classifyExcludedStatementReason(stmt, 2, 1)).toBeNull();
  });

  it('classifies drafts and other-semester statements for «Не вошли в сводную» (Б-62)', () => {
    expect(
      classifyExcludedStatementReason({ status: 'DRAFT', createdAt: '2026-12-25' }, 1, 1)
    ).toBe('черновик');
    expect(
      classifyExcludedStatementReason({ status: 'APPROVED', approvedAt: '2027-05-20' }, 2, 1)
    ).toBe('другое полугодие');
  });

  it('detects subjects continuing across both semesters («продолжается»)', () => {
    const cont = detectTwoSemesterSubjects([
      { semester: 1, subjectName: 'Программирование C#' },
      { semester: 2, subjectName: 'Программирование C#' },
      { semester: 1, subjectName: 'Основы черчения' },
    ]);
    expect(cont.size).toBe(1);
  });
});

describe('Б-62 & Б-63: Сверка списков стипендии со сводной и защита ИИН в studentId', () => {
  it('matches by studentId/IIN (not fullName), allows social markups, and blocks approval on discrepancy', () => {
    const resMatch = reconcileStipendWithSummary(
      [
        { studentId: 'st-1', iin: '090118551441', fullName: 'Тұрсынбек Сұңғат', groupName: 'МТОРАМ 9-25-2', stipendKind: 'STANDARD', stipendLabel: 'Обычная' },
        { studentId: 'st-2', iin: '080911552607', fullName: 'Суров Рамазан', groupName: 'МПО 9-23-3', stipendKind: 'STANDARD', stipendLabel: 'Обычная' },
        { studentId: 'st-3', iin: '090511551715', fullName: 'Болатхан Раимбек', groupName: 'МОПУАТ 9-24-2', stipendKind: 'NONE', stipendLabel: 'Не назначена' },
      ],
      [
        // Different spelling of surname, matched by IIN!
        { studentId: 'st-1', iin: '090118551441', fullName: 'Турсынбек Сунгат', groupName: 'МТОРАМ 9-25-2', stipendKind: 'STANDARD', stipendLabel: 'Обычная' },
        // Social orphan markup over standard summary kind is allowed
        { studentId: 'st-2', iin: '080911552607', fullName: 'Суров Рамазан', groupName: 'МПО 9-23-3', stipendKind: 'ORPHAN', stipendLabel: 'Сирота' },
      ]
    );
    expect(resMatch.canApprove).toBe(true);
    expect(resMatch.discrepancyCount).toBe(0);
    expect(resMatch.matchedCount).toBe(3);

    const resMismatch = reconcileStipendWithSummary(
      [
        { studentId: 'st-1', iin: '090118551441', fullName: 'Тұрсынбек Сұңғат', groupName: 'МТОРАМ 9-25-2', stipendKind: 'ENHANCED', stipendLabel: 'Повышенная' },
      ],
      [
        { studentId: 'st-1', iin: '090118551441', fullName: 'Тұрсынбек Сұңғат', groupName: 'МТОРАМ 9-25-2', stipendKind: 'STANDARD', stipendLabel: 'Обычная' },
      ]
    );
    expect(resMismatch.canApprove).toBe(false);
    expect(resMismatch.discrepancyCount).toBe(1);
  });

  it('never leaks 12-digit IIN in studentId', () => {
    const map = new Map([['090118551441', 'cm_student_real_id']]);
    expect(sanitizeMonthlyStudentId('090118551441', '090118551441', map)).toBe('cm_student_real_id');
    const hashed = sanitizeMonthlyStudentId('070707550001', '070707550001', map);
    expect(hashed).not.toBe('070707550001');
    expect(hashed).toMatch(/^stu_[a-f0-9]{12}$/);
  });
});

describe('Б-65: Исправить утверждённый месяц (с причиной и историей)', () => {
  const baseMonth: ApprovedMonthRecordEditable = {
    monthKey: '2026-12',
    docDate: '08.12.2026',
    status: 'APPROVED',
    rates: DEFAULT_TARIFF_VERSIONS[0],
    recipients: [
      {
        studentId: 'st-1',
        iin: '090118551441',
        fullName: 'Тұрсынбек Сұңғат',
        groupName: 'МТОРАМ 9-25-2',
        course: 2,
        kind: 'Обычная',
        markupPct: 0,
        amount: 41896,
      },
      {
        studentId: 'st-2',
        iin: '080709554922',
        fullName: 'Түлкібаев Жандос',
        groupName: 'МТОРЭ 9-23-1',
        course: 4,
        kind: 'Обычная',
        markupPct: 0,
        amount: 41896,
      },
    ],
  };

  it('requires a reason, updates only target student & month total, and records history', () => {
    expect(() =>
      applyApprovedMonthStudentEdit({
        monthRecord: baseMonth,
        edit: { action: 'REMOVE', studentId: 'st-2', reason: '' },
        actorId: 'u-admin',
        actorName: 'Рамазанов Е. Е. (администратор)',
      })
    ).toThrow(/причину/i);

    const { updatedRecord, historyEntry } = applyApprovedMonthStudentEdit({
      monthRecord: baseMonth,
      edit: { action: 'REMOVE', studentId: 'st-2', reason: 'Академический отпуск по приказу' },
      actorId: 'u-admin',
      actorName: 'Рамазанов Е. Е. (администратор)',
    });
    expect(updatedRecord.recipients).toHaveLength(1);
    expect(updatedRecord.recipients[0].amount).toBe(41896);
    expect(historyEntry.previousMonthTotalKzt).toBe(83792);
    expect(historyEntry.newMonthTotalKzt).toBe(41896);
    expect(updatedRecord.editHistory).toHaveLength(1);
  });
});
