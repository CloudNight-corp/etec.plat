import { describe, expect, it } from 'vitest';
import {
  buildContentDisposition,
  buildDocumentTitle,
  buildExcelSheetName,
  buildPortalFileName,
  formatMonthKeysPeriod,
  formatSemesterPeriod,
  shortPersonName,
} from '@/lib/file-name';
import {
  areSamePerson,
  formatAuditActorLabel,
  getDisplayPosition,
  isSecondaryLinkedAccount,
  maskIinLast4,
} from '@/lib/person-identity';
import {
  checkSigningPermission,
  classifyServiceRequestCategory,
  doesCertFioMatchProfile,
  type SigningRightRecord,
} from '@/lib/signing-rights';

describe('Б-56: Название файла (prompt-file-names.md)', () => {
  it('formats all key document types strictly per ETEC table', () => {
    expect(
      buildPortalFileName({
        kind: 'SUMMARY_STATEMENT',
        ext: 'xlsx',
        groupName: 'МТОРАМ 9-25-2',
        period: formatSemesterPeriod(1, '2026-2027'),
      })
    ).toBe('Сводная ведомость, МТОРАМ 9-25-2, 1 полугодие 2026-2027.xlsx');

    expect(
      buildPortalFileName({
        kind: 'SUMMARY_STATEMENT',
        ext: 'xlsx',
        groupName: 'МТОРАМ 9-25-2',
        period: formatSemesterPeriod(1, '2026-2027'),
        statusTag: 'предварительная',
      })
    ).toBe('Сводная ведомость, МТОРАМ 9-25-2, 1 полугодие 2026-2027, предварительная.xlsx');

    expect(
      buildPortalFileName({
        kind: 'CREDIT_STATEMENT',
        ext: 'pdf',
        docNumber: 'ВЗ-2026-138',
        groupName: 'МТОРАМ 9-25-2',
        subjectName: 'Основы черчения',
      })
    ).toBe('Зачётная ведомость ВЗ-2026-138, МТОРАМ 9-25-2, Основы черчения.pdf');

    expect(
      buildPortalFileName({
        kind: 'EXAM_STATEMENT',
        ext: 'pdf',
        docNumber: 'ВЭ-2026-299',
        groupName: 'КМН 9-25-2',
        subjectName: 'Основы экономики и предпринимательства',
      })
    ).toBe('Экзаменационная ведомость ВЭ-2026-299, КМН 9-25-2, Основы экономики и предпринимательства.pdf');

    expect(
      buildPortalFileName({
        kind: 'CERTIFICATE',
        ext: 'pdf',
        personName: shortPersonName('Гребенщиков Данил Витальевич'),
        docNumber: 'ЦОО-2026-0001',
      })
    ).toBe('Справка с места учёбы, Гребенщиков Данил, ЦОО-2026-0001.pdf');

    expect(
      buildPortalFileName({
        kind: 'ORDER',
        ext: 'pdf',
        docNumber: '112-Л',
        date: '2026-01-22',
        statusTag: 'о переводе',
      })
    ).toBe('Приказ № 112-Л от 22.01.2026, о переводе.pdf');
  });

  it('formats stipend month periods (single, consecutive, non-consecutive, group, draft)', () => {
    expect(
      buildPortalFileName({
        kind: 'STIPEND',
        ext: 'xlsx',
        period: formatMonthKeysPeriod(['2027-01']),
      })
    ).toBe('Стипендия, январь 2027.xlsx');

    expect(
      buildPortalFileName({
        kind: 'STIPEND',
        ext: 'xlsx',
        period: formatMonthKeysPeriod(['2026-09', '2026-10', '2026-11', '2026-12']),
      })
    ).toBe('Стипендия, сентябрь-декабрь 2026.xlsx');

    expect(
      buildPortalFileName({
        kind: 'STIPEND',
        ext: 'xlsx',
        period: formatMonthKeysPeriod(['2026-10', '2026-12']),
      })
    ).toBe('Стипендия, октябрь и декабрь 2026.xlsx');

    expect(
      buildPortalFileName({
        kind: 'STIPEND',
        ext: 'xlsx',
        groupName: 'МПО 9-24-2',
        period: formatMonthKeysPeriod(['2027-01']),
        statusTag: 'черновик',
      })
    ).toBe('Стипендия, МПО 9-24-2, январь 2027, черновик.xlsx');
  });

  it('preserves Kazakh letters and replaces C# with C Sharp', () => {
    const tr = buildPortalFileName({
      kind: 'TRANSCRIPT',
      ext: 'pdf',
      personName: shortPersonName('Әбжәмиев Диас Ерланұлы'),
      groupName: 'МТОРЭ 9-24-1',
    });
    expect(tr).toBe('Транскрипт, Әбжәмиев Диас, МТОРЭ 9-24-1.pdf');

    const kzSubj = buildPortalFileName({
      kind: 'CREDIT_STATEMENT',
      ext: 'xlsx',
      docNumber: 'ВЗ-2026-011',
      groupName: 'МПО 9-25-1',
      subjectName: 'Құқық негіздері',
    });
    expect(kzSubj).toContain('Құқық негіздері');

    const csharp = buildPortalFileName({
      kind: 'JOURNAL',
      ext: 'xlsx',
      groupName: 'МПО 9-24-2',
      subjectName: 'Программирование C#',
      period: 'декабрь 2026',
    });
    expect(csharp).toBe('Журнал, МПО 9-24-2, Программирование C Sharp, декабрь 2026.xlsx');
    expect(csharp).not.toContain('#');
  });

  it('strips IIN, phone numbers, forbidden chars, SEM1, underscores and caps at 120 chars', () => {
    const safe = buildPortalFileName({
      kind: 'CERTIFICATE',
      ext: 'pdf',
      personName: 'Гребенщиков Данил ИИН 080507552145 +7 (707) 123-45-67',
      docNumber: 'ЦОО-2026-0001',
    });
    expect(safe).not.toMatch(/\d{12}/);
    expect(safe).not.toContain('707');
    expect(safe).not.toContain('_');

    const longName = buildPortalFileName({
      kind: 'CREDIT_STATEMENT',
      ext: 'pdf',
      docNumber: 'ВЗ-2026-063',
      groupName: 'МТОРЭ 9-23-1',
      subjectName:
        'ОН 7.3. Кәсіпорынның электромеханикалық жабдықтарын жөндеу, монтаждау, қызмет көрсету бойынша негізгі техникалық-экономикалық көрсеткіштерді есептеу',
    });
    expect(longName.length).toBeLessThanOrEqual(120);
    expect(longName).toContain('ВЗ-2026-063');
    expect(longName).toContain('МТОРЭ 9-23-1');
    expect(longName).toContain('…');
  });

  it('builds RFC 5987 Content-Disposition, PDF/Excel Title, and <=31 char Excel sheet names', () => {
    const fn = 'Сводная ведомость, МТОРАМ 9-25-2, 1 полугодие 2026-2027.xlsx';
    const cd = buildContentDisposition(fn, 'attachment');
    expect(cd).toContain('attachment; filename="');
    expect(cd).toContain("filename*=UTF-8''");
    expect(cd).toContain(encodeURIComponent(fn));

    expect(buildDocumentTitle(fn)).toBe('Сводная ведомость, МТОРАМ 9-25-2, 1 полугодие 2026-2027');
    expect(buildExcelSheetName('Очень длинное название листа ведомости 2026-2027').length).toBeLessThanOrEqual(31);
  });
});

describe('Б-57 & Б-58: Связь аккаунтов, запрет самоутверждения и права подписи', () => {
  const adminUser = {
    id: 'u-admin',
    fullName: 'Рамазанов Есімхан Ермекұлы',
    role: 'ADMIN' as const,
    widgetConfigJson: {
      personIdentity: {
        personGroupId: 'person:ramazanov-esimkhan',
        isPrimaryStaffRecord: false,
        positionRu: 'заместитель директора по IT',
        positionKk: 'директордың IT жөніндегі орынбасары',
        accountRoleTag: 'администратор',
      },
    },
  };
  const teacherUser = {
    id: 'u-teacher',
    fullName: 'Рамазанов Есімхан Ермекұлы',
    role: 'TEACHER' as const,
    widgetConfigJson: {
      personIdentity: {
        personGroupId: 'person:ramazanov-esimkhan',
        isPrimaryStaffRecord: true,
        accountRoleTag: 'преподаватель',
      },
    },
  };

  it('detects linked accounts as same person and blocks self-approval', () => {
    expect(areSamePerson(adminUser, teacherUser)).toBe(true);
    expect(isSecondaryLinkedAccount(adminUser.widgetConfigJson)).toBe(true);
    expect(isSecondaryLinkedAccount(teacherUser.widgetConfigJson)).toBe(false);
    expect(formatAuditActorLabel(adminUser)).toBe('Рамазанов Е. Е. (администратор)');
    expect(formatAuditActorLabel(teacherUser)).toBe('Рамазанов Е. Е. (преподаватель)');
    expect(getDisplayPosition(adminUser.widgetConfigJson, 'ru', true)).toBe('Заместитель директора по IT');
    expect(getDisplayPosition(adminUser.widgetConfigJson, 'kk', true)).toBe('Директордың IT жөніндегі орынбасары');
    expect(maskIinLast4('080507552145')).toBe('••••••••2145');
  });

  it('enforces server-side signing rights, expiry, order reminder, and NCALayer cert FIO match', () => {
    const rights: SigningRightRecord[] = [
      {
        id: 'sr-1',
        userId: 'u-admin',
        fullName: 'Рамазанов Есімхан Ермекұлы',
        positionRu: 'Заместитель директора по IT',
        role: 'ADMIN',
        documentTypes: ['CERTIFICATE_STUDY', 'PROFILE_FIO'],
        orderNumber: '',
        orderDate: '',
        validUntil: null,
        isActive: true,
      },
      {
        id: 'sr-2',
        userId: 'u-expired',
        fullName: 'Старый Регистратор',
        positionRu: 'Офис-регистратор',
        role: 'REGISTRAR',
        documentTypes: ['CERTIFICATE_STUDY'],
        orderNumber: '№ 10',
        orderDate: '2025-01-01',
        validUntil: '2025-12-31',
        isActive: true,
      },
    ];

    const adminCert = checkSigningPermission({
      user: adminUser,
      docCategory: 'CERTIFICATE_STUDY',
      rights,
      now: new Date('2026-12-29'),
    });
    expect(adminCert.allowed).toBe(true);
    expect(adminCert.orderNumberMissing).toBe(true);

    const adminDup = checkSigningPermission({
      user: adminUser,
      docCategory: 'DUPLICATE_CARD',
      rights,
      now: new Date('2026-12-29'),
    });
    expect(adminDup.allowed).toBe(false);

    const teacherCert = checkSigningPermission({
      user: teacherUser,
      docCategory: 'CERTIFICATE_STUDY',
      rights,
      now: new Date('2026-12-29'),
    });
    expect(teacherCert.allowed).toBe(false);

    const expiredPerm = checkSigningPermission({
      user: { id: 'u-expired', role: 'REGISTRAR' },
      docCategory: 'CERTIFICATE_STUDY',
      rights,
      now: new Date('2026-12-29'),
    });
    expect(expiredPerm.allowed).toBe(false);
    expect(expiredPerm.reason).toContain('истёк');

    expect(classifyServiceRequestCategory({ category: 'PROFILE_FIO', serviceName: 'Заявление на смену ФИО → Бахытжанұлы Ерасыл' })).toBe('PROFILE_FIO');
    expect(classifyServiceRequestCategory({ category: 'Документы', serviceName: 'Дубликат студенческого билета / зачётной книжки' })).toBe('DUPLICATE_CARD');
    expect(classifyServiceRequestCategory({ category: 'Справки', serviceName: 'Справка для военкомата / социальной защиты' })).toBe('CERTIFICATE_MILITARY');

    expect(doesCertFioMatchProfile('РАМАЗАНОВ ЕСІМХАН ЕРМЕКҰЛЫ', 'Рамазанов Есімхан Ермекұлы')).toBe(true);
    expect(doesCertFioMatchProfile('ИВАНОВ ИВАН ИВАНОВИЧ', 'Рамазанов Есімхан Ермекұлы')).toBe(false);
  });
});
