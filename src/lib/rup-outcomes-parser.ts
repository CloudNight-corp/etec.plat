import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import {
  inferSheetClassification,
  normalizeCyrillicCodes,
  type RupCohort,
  type RupModule,
  type RupOutcome,
  type RupPlan,
} from './rup-outcomes';

function cellToString(val: unknown): string {
  if (val == null) return '';
  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (Array.isArray(obj.richText)) {
      return obj.richText.map((t: { text?: string }) => t.text || '').join('');
    }
    if (obj.result !== undefined && obj.result !== null) return String(obj.result);
    if (obj.text !== undefined && obj.text !== null) return String(obj.text);
    return '';
  }
  return String(val);
}

function cleanSpaces(raw: string): string {
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitBilingualText(raw: string): { kk: string; ru: string } {
  const clean = cleanSpaces(raw);
  const explicitSlash = clean.match(
    /^(.+?)\s*\/\s*((?:РО|ПМ|ООМ|БМ|ОН|КМ|ЖММ)\b[\s\S]*)$/i
  );
  if (explicitSlash) {
    return { kk: explicitSlash[1].trim(), ru: explicitSlash[2].trim() };
  }

  const explicitDot = clean.match(/^(.+?)\.\s+((?:РО|ПМ|ООМ|БМ)\s*0?\d+[\s\S]*)$/i);
  if (explicitDot) {
    return { kk: explicitDot[1].trim(), ru: explicitDot[2].trim() };
  }

  const slashIdx = clean.indexOf('/');
  if (slashIdx > 3 && slashIdx < clean.length - 3) {
    return {
      kk: clean.slice(0, slashIdx).trim(),
      ru: clean.slice(slashIdx + 1).trim(),
    };
  }
  return { kk: clean, ru: clean };
}

function stripOutcomePrefix(text: string): string {
  return text
    .replace(/^(?:РО|ОН)\s*\d+\.\d+\.?\s*/i, '')
    .replace(/\/\s*$/, '')
    .trim();
}

function stripModulePrefix(text: string): string {
  return text
    .replace(/^(?:ЖММ|ООМ|БМ|КМ|ПМ)\s*0?\d+\.?\s*/i, '')
    .replace(/\/\s*$/, '')
    .trim();
}

/**
 * Parses an official ETEC RUP Excel workbook (24-25 or 25-26, dual or non-dual)
 * into structured RupPlan[] containing every module (ООМ/ЖММ/БМ/КМ/ПМ) and
 * its Learning Outcomes (ОН/РО) + child disciplines.
 */
export async function parseRupWorkbookBuffer(params: {
  buffer: Buffer;
  cohort: RupCohort;
  isDual: boolean;
}): Promise<RupPlan[]> {
  const wb = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await wb.xlsx.load(params.buffer as any);

  const plans: RupPlan[] = [];

  for (const ws of wb.worksheets) {
    const rawSheetName = cleanSpaces(ws.name);
    if (!rawSheetName || /^Лист\d*$/i.test(rawSheetName)) continue;

    // 1. Read specialty code & Russian specialty name from header rows 1..30
    let parsedSpecCode = '';
    let specialtyNameRu = '';
    for (let r = 1; r <= Math.min(30, ws.rowCount); r++) {
      const row = ws.getRow(r);
      const parts: string[] = [];
      for (let c = 1; c <= 16; c++) {
        const s = cleanSpaces(cellToString(row.getCell(c).value));
        if (s && parts[parts.length - 1] !== s) parts.push(s);
      }
      const line = parts.join(' ');
      if (!parsedSpecCode) {
        const m = line.match(/\b((?:0|1)\d{7})\b/);
        if (m) parsedSpecCode = m[1];
      }
      if (!specialtyNameRu && /Специальность\s*:/i.test(line)) {
        specialtyNameRu = line
          .replace(/^.*Специальность\s*:\s*/i, '')
          .replace(/\b(?:0|1)\d{7}\b\s*/, '')
          .trim();
      }
    }

    const cls = inferSheetClassification(rawSheetName, parsedSpecCode);

    // 2. Parse modules & outcomes from table body
    const modules: RupModule[] = [];
    let curMod: RupModule | null = null;
    let pendingOutcomes: RupOutcome[] = [];

    for (let r = 45; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);
      const c1raw = cleanSpaces(cellToString(row.getCell(1).value));
      const c2raw = cleanSpaces(cellToString(row.getCell(2).value));
      if (!c1raw && !c2raw) continue;

      const c1 = normalizeCyrillicCodes(c1raw);
      const c2 = normalizeCyrillicCodes(c2raw);

      // Stop at totals / elective footer
      if (/^(ТО\s*\/|ӨО\s*\/|Барлық теориялық|Міндетті білім алу|Факультатив)/i.test(`${c1} ${c2}`)) {
        curMod = null;
        pendingOutcomes = [];
        continue;
      }

      // Detect module header: ЖММ / ООМ / БМ / КМ / ПМ
      const modMatch =
        c2.match(/^(ЖММ|ООМ|БМ|КМ|ПМ)\s*0?(\d+)\.?/i) ||
        c1.match(/^(ЖММ|ООМ|БМ|КМ|ПМ)\s*0?(\d+)\.?/i);

      if (modMatch && !/^(ОН|РО)\s*\d+\.\d+/i.test(c2)) {
        const kindTag = modMatch[1].toUpperCase();
        const num = Number(modMatch[2]);
        const isBasic = kindTag === 'ЖММ' || kindTag === 'ООМ' || kindTag === 'БМ';
        const code = isBasic
          ? kindTag === 'БМ'
            ? `БМ ${num}`
            : `ООМ ${num}`
          : `КМ ${num}`;
        const altCode = isBasic
          ? kindTag === 'БМ'
            ? `БМ ${num}`
            : `ЖММ ${num}`
          : `ПМ ${num}`;
        const modId = `${isBasic ? 'OOM' : 'KM'}-${num}`;
        const bi = splitBilingualText(c2raw || c1raw);

        // Deduplicate if Excel has repeated header row
        const existing = modules.find((m) => m.id === modId);
        if (existing) {
          curMod = existing;
          pendingOutcomes = [];
          continue;
        }

        curMod = {
          id: modId,
          code,
          altCode,
          kind: isBasic ? 'BASIC' : 'PRO',
          num,
          titleRu: stripModulePrefix(bi.ru) || bi.ru,
          titleKk: stripModulePrefix(bi.kk) || bi.kk,
          outcomes: [],
          disciplines: [],
        };
        modules.push(curMod);
        pendingOutcomes = [];
        continue;
      }

      // Detect learning outcome row: prefer number from c2 (avoids c1 copy-paste typos like ОН 9.4 for ОН 9.5)
      const roMatch =
        c2.match(/^(?:ОН|РО)\s*(\d+\.\d+)\.?/i) ||
        c1.match(/(?:ОН|РО)\s*(\d+\.\d+)\.?/i);

      if (roMatch && curMod) {
        const numStr = roMatch[1];
        const bi = splitBilingualText(c2raw || c1raw);
        const code = `РО ${numStr}`;
        const codeKk = `ОН ${numStr}`;

        const existingOut = curMod.outcomes.find((o) => o.code === code);
        if (existingOut) {
          if (!pendingOutcomes.includes(existingOut)) pendingOutcomes.push(existingOut);
          continue;
        }

        const out: RupOutcome = {
          code,
          codeKk,
          titleRu: stripOutcomePrefix(bi.ru) || bi.ru,
          titleKk: stripOutcomePrefix(bi.kk) || bi.kk,
          disciplines: [],
        };
        curMod.outcomes.push(out);
        pendingOutcomes.push(out);
        continue;
      }

      // Child discipline row under current module: applies to ALL outcomes in pendingOutcomes block above it!
      if (
        !c1 &&
        c2raw &&
        curMod &&
        !/^(Өндірістік тәжірибе|Оқу тәжірибесі|Барлығы|Итого|Аралық|Қорытынды)/i.test(c2raw)
      ) {
        const bi = splitBilingualText(c2raw);
        const variants = [bi.ru, bi.kk]
          .map((d) => d.replace(/\.$/, '').trim())
          .filter((d) => d.length >= 3 && d.length <= 160);
        const uniqueVariants = Array.from(new Set(variants));
        if (uniqueVariants.length > 0) {
          for (const disc of uniqueVariants) {
            if (!curMod.disciplines.includes(disc)) {
              curMod.disciplines.push(disc);
            }
            for (const po of pendingOutcomes) {
              if (!po.disciplines.includes(disc)) {
                po.disciplines.push(disc);
              }
            }
          }
          // Close the current outcome block after attaching its discipline row
          pendingOutcomes = [];
        }
      }
    }

    if (modules.length === 0) continue;

    const cleanLabel = rawSheetName
      .replace(/^[\d.\s+\-–]+/, '')
      .replace(/\b(?:24-25|25-26)\b/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    const planId = `${params.cohort}:${params.isDual ? 'dual' : 'nondual'}:${cls.specialtyCode || 'gen'}:${cls.variantTag}`;

    plans.push({
      id: planId,
      cohort: params.cohort,
      isDual: params.isDual,
      sheetName: rawSheetName,
      label: `${cleanLabel || rawSheetName} (${params.cohort}${params.isDual ? ', дуальное' : ''})`,
      specialtyCode: cls.specialtyCode,
      specialtyNameRu: specialtyNameRu || cleanLabel || rawSheetName,
      baseGrade: cls.baseGrade,
      durationYears: cls.durationYears,
      groupPrefixes: cls.groupPrefixes,
      modules,
    });
  }

  return plans;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function extractXmlText(fragment: string): string {
  const parts: string[] = [];
  const re = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(fragment)) !== null) {
    parts.push(decodeXmlEntities(m[1]));
  }
  return cleanSpaces(parts.join(''));
}

/**
 * Parses an official ETEC Word (.docx) RUP document (e.g. 2023-2024 intake:
 * "1. МПО 9-23-1,2,3 КПО 9-23-2.docx", "2. МОПУАТ Д 9-23-1,2.docx", "3. МТОРЭ 9-23-1,2.docx").
 */
export async function parseRupDocxBuffer(params: {
  buffer: Buffer;
  fileName: string;
  cohort: RupCohort;
  isDual: boolean;
}): Promise<RupPlan[]> {
  const zip = await JSZip.loadAsync(params.buffer);
  const docEntry = zip.file('word/document.xml');
  if (!docEntry) return [];
  const xml = await docEntry.async('string');

  // Extract specialty code & title from document header paragraphs
  const allTextTop = extractXmlText(xml.slice(0, Math.min(xml.length, 45000)));
  let parsedSpecCode = '';
  const codeMatch = allTextTop.match(/\b((?:0|1)\d{7})\b/);
  if (codeMatch) parsedSpecCode = codeMatch[1];

  let specialtyNameRu = '';
  const specMatch = allTextTop.match(
    /(?:Специальность|Мамандық\/Специальность)\s*:\s*«?\s*(?:(?:0|1)\d{7}\s*[–-]?\s*)?([^»\n]{5,180})/i
  );
  if (specMatch) {
    const bi = splitBilingualText(specMatch[1]);
    specialtyNameRu = (bi.ru || bi.kk).replace(/».*$/, '').trim();
  }

  const baseName = params.fileName.replace(/\.docx$/i, '').trim();
  const cls = inferSheetClassification(`${baseName} ${specialtyNameRu}`, parsedSpecCode);

  // Parse all tables in the document and pick rows with БМ/ООМ/ЖММ/КМ/ПМ and Р.О./РО/ОН
  const tableMatches = xml.match(/<w:tbl\b[\s\S]*?<\/w:tbl>/g) || [];
  const modules: RupModule[] = [];
  let curMod: RupModule | null = null;
  let curOutcome: RupOutcome | null = null;

  for (const tblXml of tableMatches) {
    const rowMatches = tblXml.match(/<w:tr\b[\s\S]*?<\/w:tr>/g) || [];
    if (rowMatches.length < 10) continue;

    for (const trXml of rowMatches) {
      const cellMatches = trXml.match(/<w:tc\b[\s\S]*?<\/w:tc>/g) || [];
      if (cellMatches.length < 2) continue;

      const c0raw = extractXmlText(cellMatches[0] || '');
      const c1raw = extractXmlText(cellMatches[1] || '');
      if (!c0raw && !c1raw) continue;

      const c0 = normalizeCyrillicCodes(c0raw);
      const c1 = normalizeCyrillicCodes(c1raw);

      if (/^(АА|ҚА|ТО|ӨО|Міндетті|Барлығы|Итого|Факультатив)/i.test(`${c0} ${c1}`)) {
        curMod = null;
        curOutcome = null;
        continue;
      }

      // Skip section banner rows like "БМ. 00 | Базовые модули:" or "КМ | Кәсіби модульдер"
      if (/^БМ\.?\s*00$/i.test(c0) || /^(КМ|ПМ|БМ)$/i.test(c0)) {
        continue;
      }

      // Module header: БМ 01 / БМ 1 / ООМ 1 / КМ 1 / КМ 11
      const modMatch = c0.match(/^(ЖММ|ООМ|БМ|КМ|ПМ)\s*\.?\s*0?(\d+)\.?/i);
      if (modMatch) {
        const kindTag = modMatch[1].toUpperCase();
        const num = Number(modMatch[2]);
        if (num === 0) continue;
        const isBasic = kindTag === 'ЖММ' || kindTag === 'ООМ' || kindTag === 'БМ';
        const code = isBasic
          ? kindTag === 'БМ'
            ? `БМ ${num}`
            : `ООМ ${num}`
          : `КМ ${num}`;
        const altCode = isBasic
          ? kindTag === 'БМ'
            ? `БМ ${num}`
            : `ЖММ ${num}`
          : `ПМ ${num}`;
        const modId = `${isBasic ? 'OOM' : 'KM'}-${num}`;
        const bi = splitBilingualText(c1raw || c0raw);

        const existing = modules.find((m) => m.id === modId);
        if (existing) {
          curMod = existing;
          curOutcome = null;
          continue;
        }

        curMod = {
          id: modId,
          code,
          altCode,
          kind: isBasic ? 'BASIC' : 'PRO',
          num,
          titleRu: stripModulePrefix(bi.ru) || bi.ru,
          titleKk: stripModulePrefix(bi.kk) || bi.kk,
          outcomes: [],
          disciplines: [],
        };
        modules.push(curMod);
        curOutcome = null;
        continue;
      }

      // Outcome row: Р.О. 7.1 / Р.О 7.1. / РО 7.1 / РО 1 / ОН 7.1
      const roDotMatch = c0.match(/^(?:Р\.?\s*О\.?|О\.?\s*Н\.?)\s*(\d+\.\d+)\.?/i);
      const roSimpleMatch = !roDotMatch
        ? c0.match(/^(?:Р\.?\s*О\.?|О\.?\s*Н\.?)\s*(\d+)\.?$/i)
        : null;

      if ((roDotMatch || roSimpleMatch) && curMod) {
        const numStr = roDotMatch
          ? roDotMatch[1]
          : `${curMod.num}.${roSimpleMatch![1]}`;
        const bi = splitBilingualText(c1raw || c0raw);
        const code = `РО ${numStr}`;
        const codeKk = `ОН ${numStr}`;

        const existingOut = curMod.outcomes.find((o) => o.code === code);
        if (existingOut) {
          curOutcome = existingOut;
          continue;
        }

        const out: RupOutcome = {
          code,
          codeKk,
          titleRu: stripOutcomePrefix(bi.ru) || bi.ru,
          titleKk: stripOutcomePrefix(bi.kk) || bi.kk,
          disciplines: [],
        };
        curMod.outcomes.push(out);
        curOutcome = out;
        continue;
      }

      // Child discipline row if c0 is empty under current module
      if (
        !c0 &&
        c1raw &&
        curMod &&
        !/^(Өндірістік тәжірибе|Оқу тәжірибесі|Учебная практика|Производственная практика|Барлығы|Итого)/i.test(
          c1raw
        )
      ) {
        const bi = splitBilingualText(c1raw);
        const disc = (bi.ru || bi.kk).replace(/\.$/, '').trim();
        if (disc.length >= 3 && disc.length <= 160) {
          if (!curMod.disciplines.includes(disc)) curMod.disciplines.push(disc);
          if (curOutcome && !curOutcome.disciplines.includes(disc)) {
            curOutcome.disciplines.push(disc);
          }
        }
      }
    }
  }

  if (modules.length === 0) return [];

  const cleanLabel = baseName
    .replace(/^[\d.\s+\-–]+/, '')
    .replace(/\s+/g, ' ')
    .trim();

  const planId = `${params.cohort}:${params.isDual ? 'dual' : 'nondual'}:${cls.specialtyCode || 'gen'}:${cls.variantTag}`;

  return [
    {
      id: planId,
      cohort: params.cohort,
      isDual: params.isDual,
      sheetName: baseName,
      label: `${cleanLabel || baseName} (${params.cohort}${params.isDual ? ', дуальное' : ''})`,
      specialtyCode: cls.specialtyCode,
      specialtyNameRu: specialtyNameRu || cleanLabel || baseName,
      baseGrade: cls.baseGrade ?? 9,
      durationYears: cls.durationYears ?? 4,
      groupPrefixes: cls.groupPrefixes,
      modules,
    },
  ];
}
