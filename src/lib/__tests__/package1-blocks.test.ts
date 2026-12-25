import { describe, expect, it } from 'vitest';
import {
  extractModuleAndCleanTitle,
  isDuplicateSubjectNameInGroup,
  normalizeAliasKey,
  sanitizeEntityName,
} from '@/lib/safe-rename';
import { canUserViewStatement, isStatusPublished } from '@/lib/statement-visibility';

describe('Б-33 Видимость по статусу (statement-visibility)', () => {
  it('marks only SUBMITTED and APPROVED as published', () => {
    expect(isStatusPublished('DRAFT')).toBe(false);
    expect(isStatusPublished('SUBMITTED')).toBe(true);
    expect(isStatusPublished('APPROVED')).toBe(true);
  });

  it('allows author teacher to view their own DRAFT, blocks other teachers/roles', () => {
    const authorView = canUserViewStatement({
      userId: 't1',
      userRole: 'TEACHER',
      statementStatus: 'DRAFT',
      streamTeacherId: 't1',
    });
    expect(authorView.allowed).toBe(true);
    expect(authorView.isSupportDraftView).toBe(false);

    const otherTeacher = canUserViewStatement({
      userId: 't2',
      userRole: 'TEACHER',
      statementStatus: 'DRAFT',
      streamTeacherId: 't1',
    });
    expect(otherTeacher.allowed).toBe(false);

    const directorDraft = canUserViewStatement({
      userId: 'dir1',
      userRole: 'DIRECTOR',
      statementStatus: 'DRAFT',
      streamTeacherId: 't1',
    });
    expect(directorDraft.allowed).toBe(false);

    const deptHeadDraft = canUserViewStatement({
      userId: 'dh1',
      userRole: 'DEPT_HEAD',
      statementStatus: 'DRAFT',
      streamTeacherId: 't1',
    });
    expect(deptHeadDraft.allowed).toBe(false);

    const registrarDraft = canUserViewStatement({
      userId: 'reg1',
      userRole: 'REGISTRAR',
      statementStatus: 'DRAFT',
      streamTeacherId: 't1',
    });
    expect(registrarDraft.allowed).toBe(false);
  });

  it('allows ADMIN support view on DRAFT with isSupportDraftView=true', () => {
    const adminDraft = canUserViewStatement({
      userId: 'adm1',
      userRole: 'ADMIN',
      statementStatus: 'DRAFT',
      streamTeacherId: 't1',
    });
    expect(adminDraft.allowed).toBe(true);
    expect(adminDraft.isSupportDraftView).toBe(true);
  });

  it('allows DEPT_HEAD, REGISTRAR, DIRECTOR to view SUBMITTED and APPROVED', () => {
    for (const role of ['DEPT_HEAD', 'REGISTRAR', 'DIRECTOR', 'ADMIN']) {
      for (const status of ['SUBMITTED', 'APPROVED'] as const) {
        const res = canUserViewStatement({
          userId: 'u1',
          userRole: role,
          statementStatus: status,
          streamTeacherId: 't1',
        });
        expect(res.allowed).toBe(true);
        expect(res.isSupportDraftView).toBe(false);
      }
    }
  });
});

describe('Б-36 Безопасное переименование (safe-rename)', () => {
  it('sanitizes whitespace cleanly and returns empty string for blank inputs', () => {
    expect(sanitizeEntityName('  Алгоритмизация   и   программирование  ')).toBe(
      'Алгоритмизация и программирование'
    );
    expect(sanitizeEntityName('    ')).toBe('');
  });

  it('extracts КМ/ПМ/РО/ОН prefixes without losing module or RO numbers', () => {
    const r1 = extractModuleAndCleanTitle('КМ 7 Алгоритмизация и программирование');
    expect(r1.hasPrefix).toBe(true);
    expect(r1.cleanTitle).toBe('Алгоритмизация и программирование');
    expect(r1.moduleKind).toBe('PRO');
    expect(r1.moduleNum).toBe(7);

    const r2 = extractModuleAndCleanTitle('РО 7.2, РО 7.3. Алгоритмизация и программирование');
    expect(r2.hasPrefix).toBe(true);
    expect(r2.cleanTitle).toBe('Алгоритмизация и программирование');
    expect(r2.moduleNum).toBe(7);
    expect(r2.roCodes).toEqual(['7.2', '7.3']);

    const r3 = extractModuleAndCleanTitle('ПМ 2, РО 2.1. Операционные системы');
    expect(r3.hasPrefix).toBe(true);
    expect(r3.cleanTitle).toBe('Операционные системы');
    expect(r3.moduleKind).toBe('PRO');
    expect(r3.moduleNum).toBe(2);
    expect(r3.roCodes).toEqual(['2.1']);

    const r4 = extractModuleAndCleanTitle('Информационно коммуникационные и цифровые технологии');
    expect(r4.hasPrefix).toBe(false);
    expect(r4.cleanTitle).toBe('Информационно коммуникационные и цифровые технологии');
  });

  it('normalizes aliases across Cyrillic/Kazakh/punctuation consistently', () => {
    expect(normalizeAliasKey('КМ 7. Алгоритмизация и программирование')).toBe(
      normalizeAliasKey('км 7 алгоритмизация и программирование')
    );
  });

  it('detects duplicate subjects in same group while allowing two PE subgroups', () => {
    const peers = [
      { streamId: 's1', name: 'Алгоритмизация и программирование', isPe: false },
      { streamId: 's2', name: 'Операционные системы', isPe: false },
      { streamId: 'pe1', name: 'Физическая культура', isPe: true },
      { streamId: 'pe2', name: 'Физическая культура', isPe: true },
    ];

    const dup = isDuplicateSubjectNameInGroup({
      candidateName: 'Алгоритмизация и программирование',
      candidateIsPe: false,
      peers,
      excludeStreamId: 's3',
    });
    expect(dup.isDuplicate).toBe(true);
    expect(dup.matchingStreamIds).toEqual(['s1']);

    const peCheck = isDuplicateSubjectNameInGroup({
      candidateName: 'Физическая культура',
      candidateIsPe: true,
      peers,
      excludeStreamId: 'pe1',
    });
    expect(peCheck.isDuplicate).toBe(false);
  });
});
