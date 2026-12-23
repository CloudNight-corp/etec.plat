import { describe, expect, it } from 'vitest';
import {
  buildStatementSubjectHeader,
  extractExplicitModuleRef,
  extractExplicitOutcomeNums,
  parseGroupMeta,
  resolveOutcomesForStatement,
  sortOutcomesNaturally,
  type RupOutcomesCatalog,
} from '../rup-outcomes';

const MOCK_CATALOG: RupOutcomesCatalog = {
  version: 1,
  updatedAt: '2026-12-22T06:00:00.000Z',
  plans: [
    {
      id: '2024-2025:dual:06130100:mpo-9',
      cohort: '2024-2025',
      isDual: true,
      sheetName: '3. 24-25 МПО, 9 кл 4 г',
      label: 'МПО, 9 кл 4 г (2024-2025, дуальное)',
      specialtyCode: '06130100',
      specialtyNameRu: 'Программное обеспечение (по видам)',
      baseGrade: 9,
      durationYears: 4,
      groupPrefixes: ['МПО', 'КПО', 'ПО'],
      modules: [
        {
          id: 'KM-7',
          code: 'КМ 7',
          altCode: 'ПМ 7',
          kind: 'PRO',
          num: 7,
          titleRu: 'Проверка работоспособности рефакторинга программного кода (24-25)',
          titleKk: 'Бағдарламалық кодты рефакторинг (24-25)',
          disciplines: ['Алгоритмизация и программирование'],
          outcomes: [
            {
              code: 'РО 7.1',
              codeKk: 'ОН 7.1',
              titleRu: 'Анализировать исходный код ПО (24-25)',
              titleKk: 'Бастапқы кодты талдау',
              disciplines: ['Рефакторинг'],
            },
            {
              code: 'РО 7.2',
              codeKk: 'ОН 7.2',
              titleRu: 'Отладка кода (24-25)',
              titleKk: 'Кодты жөндеу',
              disciplines: ['Алгоритмизация и программирование'],
            },
          ],
        },
      ],
    },
    {
      id: '2025-2026:dual:06130100:mpo-11',
      cohort: '2025-2026',
      isDual: true,
      sheetName: '3. +25-26 МПО, 11 кл, 3 г',
      label: 'МПО, 11 кл, 3 г (2025-2026, дуальное)',
      specialtyCode: '06130100',
      specialtyNameRu: 'Программное обеспечение (по видам)',
      baseGrade: 11,
      durationYears: 3,
      groupPrefixes: ['МПО', 'КПО', 'ПО'],
      modules: [
        {
          id: 'OOM-2',
          code: 'ООМ 2',
          altCode: 'ЖММ 2',
          kind: 'BASIC',
          num: 2,
          titleRu: 'Применение информационно-коммуникационных технологий',
          titleKk: 'Ақпараттық-коммуникациялық технологияларды қолдану',
          disciplines: ['Информационно коммуникационные и цифровые технологии'],
          outcomes: [
            {
              code: 'РО 2.1',
              codeKk: 'ОН 2.1',
              titleRu: 'Владеть основами ИКТ',
              titleKk: 'АКТ негіздерін меңгеру',
              disciplines: [],
            },
            {
              code: 'РО 2.2',
              codeKk: 'ОН 2.2',
              titleRu: 'Использовать услуги веб-порталов',
              titleKk: 'Веб-порталдарды пайдалану',
              disciplines: [],
            },
            {
              code: 'РО 2.3',
              codeKk: 'ОН 2.3',
              titleRu: 'Цифровая безопасность',
              titleKk: 'Цифрлық қауіпсіздік',
              disciplines: [],
            },
          ],
        },
        {
          id: 'KM-7',
          code: 'КМ 7',
          altCode: 'ПМ 7',
          kind: 'PRO',
          num: 7,
          titleRu: 'Проверка работоспособности рефакторинга программного кода',
          titleKk: 'Бағдарламалық кодты рефакторингтің жұмысын тексеру',
          disciplines: [
            'Рефакторинг программного кода',
            'Алгоритмизация и программирование',
            'Программирование C#',
          ],
          outcomes: [
            {
              code: 'РО 7.1',
              codeKk: 'ОН 7.1',
              titleRu: 'Анализировать исходный программный код',
              titleKk: 'Бастапқы кодты талдау',
              disciplines: ['Рефакторинг программного кода'],
            },
            {
              code: 'РО 7.2',
              codeKk: 'ОН 7.2',
              titleRu: 'Осуществлять отладку программного кода',
              titleKk: 'Бағдарламалық кодты жөндеу',
              disciplines: [],
            },
            {
              code: 'РО 7.3',
              codeKk: 'ОН 7.3',
              titleRu: 'Устранять выявленные дефекты в программном коде',
              titleKk: 'Ақауларды жою',
              disciplines: ['Алгоритмизация и программирование'],
            },
            {
              code: 'РО 7.4',
              codeKk: 'ОН 7.4',
              titleRu: 'Формировать отчетную документацию',
              titleKk: 'Есептік құжаттаманы қалыптастыру',
              disciplines: ['Программирование C#'],
            },
            {
              code: 'РО 7.5',
              codeKk: 'ОН 7.5',
              titleRu: 'Разрабатывать контрольные примеры',
              titleKk: 'Бақылау мысалдарын әзірлеу',
              disciplines: [],
            },
            {
              code: 'РО 7.6',
              codeKk: 'ОН 7.6',
              titleRu: 'Осуществлять рефакторинг программного кода',
              titleKk: 'Рефакторлауды жүзеге асыру',
              disciplines: [],
            },
          ],
        },
      ],
    },
  ],
};

describe('rup-outcomes matching', () => {
  it('parses ETEC group names into prefix, baseGrade, and cohort', () => {
    expect(parseGroupMeta('МПО 11-25-3')).toEqual({
      prefix: 'МПО',
      baseGrade: 11,
      admissionShortYear: 25,
      cohort: '2025-2026',
    });
    expect(parseGroupMeta('КПО 9-24-2')).toEqual({
      prefix: 'КПО',
      baseGrade: 9,
      admissionShortYear: 24,
      cohort: '2024-2025',
    });
    expect(parseGroupMeta('МТОРЭ 9-23-1')).toEqual({
      prefix: 'МТОРЭ',
      baseGrade: 9,
      admissionShortYear: 23,
      cohort: '2023-2024',
    });
  });

  it('extracts explicit module codes and outcome numbers (incl. Latin homoglyphs & dot RO)', () => {
    expect(extractExplicitModuleRef('КM 7 Алгоритмизация и программирование')).toEqual({
      kind: 'PRO',
      num: 7,
    });
    expect(extractExplicitModuleRef('БМ 02 Информатика')).toEqual({
      kind: 'BASIC',
      num: 2,
    });
    expect(extractExplicitOutcomeNums('ОН 2.1, ОН 2.2. Ақпараттық технологиялар')).toEqual([
      '2.1',
      '2.2',
    ]);
    expect(extractExplicitOutcomeNums('Р.О 7.1. Команда жұмысын үйлестіру')).toEqual(['7.1']);
  });

  it('auto-resolves 25-26 MPO 11kl KM 7 with prioritized discipline outcomes and 5-column cap', () => {
    const res = resolveOutcomesForStatement({
      catalog: MOCK_CATALOG,
      groupName: 'МПО 11-25-3',
      specialtyCode: '06130100',
      subjectName: 'КМ 7 Алгоритмизация и программирование',
    });
    expect(res.plan?.id).toBe('2025-2026:dual:06130100:mpo-11');
    expect(res.module?.code).toBe('КМ 7');
    expect(res.matchSource).toBe('AUTO_MODULE_CODE');
    expect(res.activeOutcomes).toHaveLength(5);
    expect(res.activeOutcomes.map((o) => o.code)).toEqual([
      'РО 7.1',
      'РО 7.2',
      'РО 7.3',
      'РО 7.4',
      'РО 7.5',
    ]);
    expect(res.allModuleOutcomes).toHaveLength(6);
  });

  it('sorts outcomes naturally and formats director subject header without internal [CODE]', () => {
    const sorted = sortOutcomesNaturally([
      { code: 'РО 2.3' },
      { code: 'РО 2.1' },
      { code: 'РО 2.2' },
    ]);
    expect(sorted.map((x) => x.code)).toEqual(['РО 2.1', 'РО 2.2', 'РО 2.3']);

    const hdr = buildStatementSubjectHeader({
      subjectName: '[INFORM-D203] Информационно коммуникационные и цифровые технологии',
      module: { code: 'ООМ 2', titleRu: 'Применение ИКТ' },
      activeOutcomes: [{ code: 'РО 2.3' }, { code: 'РО 2.1' }, { code: 'РО 2.2' }],
    });
    expect(hdr.prefix).toBe('ООМ 2 · РО 2.1, РО 2.2, РО 2.3');
    expect(hdr.cleanTitle).toBe('Информационно коммуникационные и цифровые технологии');
    expect(hdr.fullLine).toBe(
      'ООМ 2 · РО 2.1, РО 2.2, РО 2.3 — Информационно коммуникационные и цифровые технологии'
    );
  });

  it('auto-resolves 24-25 cohort for 2024 intake group МПО 9-24-1', () => {
    const res = resolveOutcomesForStatement({
      catalog: MOCK_CATALOG,
      groupName: 'МПО 9-24-1',
      specialtyCode: '06130100',
      subjectName: 'КМ 7 Алгоритмизация и программирование',
    });
    expect(res.plan?.cohort).toBe('2024-2025');
    expect(res.plan?.id).toBe('2024-2025:dual:06130100:mpo-9');
    expect(res.activeOutcomes).toHaveLength(2);
  });

  it('auto-resolves explicit outcome codes ОН 2.1, ОН 2.2', () => {
    const res = resolveOutcomesForStatement({
      catalog: MOCK_CATALOG,
      groupName: 'МПО 11-25-3',
      subjectName: 'ОН 2.1, ОН 2.2. Ақпараттық коммуникациялық технологиялар',
    });
    expect(res.matchSource).toBe('AUTO_OUTCOME');
    expect(res.module?.code).toBe('ООМ 2');
    expect(res.activeOutcomes.map((o) => o.code)).toEqual(['РО 2.1', 'РО 2.2']);
  });

  it('matches PE abbreviations, Kazakh titles, and minor schedule typos via fuzzy matching', () => {
    const peCatalog: RupOutcomesCatalog = {
      version: 1,
      updatedAt: '2026-12-23T00:00:00.000Z',
      plans: [
        {
          id: '2025-2026:dual:06130100:mpo-9',
          cohort: '2025-2026',
          isDual: true,
          sheetName: '3. +25-26 МПО, 9 кл 4 г',
          label: 'МПО, 9 кл 4 г (2025-2026, дуальное)',
          specialtyCode: '06130100',
          specialtyNameRu: 'Программное обеспечение',
          baseGrade: 9,
          durationYears: 4,
          groupPrefixes: ['МПО', 'КПО', 'ПО'],
          modules: [
            {
              id: 'OOM-1',
              code: 'ООМ 1',
              altCode: 'ЖММ 1',
              kind: 'BASIC',
              num: 1,
              titleRu: 'Развитие и совершенствование физических качеств',
              titleKk: 'Дене қасиеттерін дамыту және жетілдіру',
              disciplines: ['Физическая культура', 'Дене шынықтыру'],
              outcomes: [
                {
                  code: 'РО 1.2',
                  codeKk: 'ОН 1.2',
                  titleRu: 'Физическая подготовка',
                  titleKk: 'Дене дайындығы',
                  disciplines: ['Физическая культура', 'Дене шынықтыру'],
                },
                {
                  code: 'РО 1.1',
                  codeKk: 'ОН 1.1',
                  titleRu: 'Укрепление здоровья',
                  titleKk: 'Денсаулықты нығайту',
                  disciplines: ['Физическая культура', 'Дене шынықтыру'],
                },
              ],
            },
            {
              id: 'OOM-3',
              code: 'ООМ 3',
              altCode: 'ЖММ 3',
              kind: 'BASIC',
              num: 3,
              titleRu: 'Применение базовых знаний экономики и основ предпринимательства',
              titleKk: 'Экономика негіздері',
              disciplines: ['Основы экономики и предпринимательства'],
              outcomes: [
                {
                  code: 'РО 3.1',
                  codeKk: 'ОН 3.1',
                  titleRu: 'Основы экономики',
                  titleKk: 'Экономика',
                  disciplines: ['Основы экономики и предпринимательства'],
                },
              ],
            },
          ],
        },
      ],
    };

    const pe = resolveOutcomesForStatement({
      catalog: peCatalog,
      groupName: 'МПО 9-25-2',
      subjectName: 'Физ. культура 1 подгр',
    });
    expect(pe.module?.code).toBe('ООМ 1');
    expect(pe.activeOutcomes.map((o) => o.code)).toEqual(['РО 1.1', 'РО 1.2']);

    const typo = resolveOutcomesForStatement({
      catalog: peCatalog,
      groupName: 'МПО 9-25-2',
      subjectName: 'Основы пердпринимательской деятельности',
    });
    expect(typo.module?.code).toBe('ООМ 3');
  });

  it('respects manual binding overrides', () => {
    const res = resolveOutcomesForStatement({
      catalog: MOCK_CATALOG,
      groupName: 'МПО 11-25-3',
      subjectName: 'Произвольное название предмета',
      manualBinding: {
        planId: '2025-2026:dual:06130100:mpo-11',
        moduleId: 'KM-7',
        selectedOutcomeCodes: ['РО 7.4', 'РО 7.6'],
      },
    });
    expect(res.isManualBinding).toBe(true);
    expect(res.matchSource).toBe('MANUAL');
    expect(res.activeOutcomes.map((o) => o.code)).toEqual(['РО 7.4', 'РО 7.6']);
  });
});
