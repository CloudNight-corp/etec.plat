/**
 * Б-56: Единый блок «Название файла» для всего портала etecSpace.
 *
 * Правила:
 * - Всегда на русском языке (даже если интерфейс открыт на казахском или английском).
 * - ФИО, названия групп и казахские названия предметов сохраняются как в базе (ә, ғ, қ, ң, ө, ұ, ү, һ, і).
 * - Запрещены: латиница вместо русского, SEM1, export, undefined, null, id, длинные коды, подчёркивания вместо пробелов.
 * - ИИН, телефон и логин никогда не попадают в название файла.
 * - Недопустимые символы (\ / : * ? " < > |), переносы строк и двойные пробелы удаляются.
 * - «C#» / «С#» заменяется на «C Sharp», одиночные # и % удаляются.
 * - Длина имени файла (вместе с расширением) не превышает 120 символов.
 *   При обрезке длинного названия предмета с многоточием (…) номер ведомости и группа сохраняются.
 * - Для HTTP Content-Disposition формируется RFC 5987:
 *   filename="ascii-fallback.ext"; filename*=UTF-8''<encoded-russian-name.ext>
 */

export type PortalDocumentKind =
  | 'SUMMARY_STATEMENT'
  | 'CREDIT_STATEMENT'
  | 'EXAM_STATEMENT'
  | 'STATEMENT_ARCHIVE'
  | 'STIPEND'
  | 'STIPEND_ORDER_DRAFT'
  | 'CERTIFICATE'
  | 'TRANSCRIPT'
  | 'SCHEDULE'
  | 'JOURNAL'
  | 'WORKLOAD_AUDIT'
  | 'WORKLOAD_TEACHER'
  | 'RUP'
  | 'TARIFICATION'
  | 'CONTINGENT'
  | 'CONTINGENT_TEMPLATE'
  | 'FINANCE'
  | 'ACADEMIC_DEBTS'
  | 'ORDER'
  | 'STUDENT_LOGINS'
  | 'AUDIT_HISTORY'
  | 'APPLICANTS'
  | 'GRADES_SNAPSHOT'
  | 'PORTAL_BACKUP';

export type PortalFileExt = 'xlsx' | 'pdf' | 'docx' | 'csv' | 'zip' | 'svg' | 'json';

export interface BuildFileNameInput {
  kind: PortalDocumentKind;
  ext: PortalFileExt;
  /** Название вида документа (например, «Справка с места учёбы», «Зачётные ведомости») — опционально, переопределяет стандартный заголовок вида */
  customTypeLabel?: string;
  /** Номер документа (например, «ВЗ-2026-138», «ЦОО-2026-0001», «112-Л») */
  docNumber?: string | null;
  /** Группа (например, «МПО 9-24-2») */
  groupName?: string | null;
  /** ФИО студента или преподавателя (например, «Гребенщиков Данил» или «Рамазанов Е. Е.») */
  personName?: string | null;
  /** Предмет (например, «Программирование C#») */
  subjectName?: string | null;
  /** Период (например, «1 полугодие 2026-2027», «январь 2027», «2026-2027», «01.12-29.12.2026») */
  period?: string | null;
  /** Дата документа (Date или строка; приводится к ДД.ММ.ГГГГ) */
  date?: Date | string | null;
  /** Дополнительная пометка в конце (например, «предварительная», «черновик», «о переводе») */
  statusTag?: string | null;
  /** Время выгрузки (добавлять только если нужны две выгрузки за день, формат ЧЧ-ММ) */
  includeTime?: boolean;
}

const DEFAULT_KIND_LABELS: Record<PortalDocumentKind, string> = {
  SUMMARY_STATEMENT: 'Сводная ведомость',
  CREDIT_STATEMENT: 'Зачётная ведомость',
  EXAM_STATEMENT: 'Экзаменационная ведомость',
  STATEMENT_ARCHIVE: 'Ведомости',
  STIPEND: 'Стипендия',
  STIPEND_ORDER_DRAFT: 'Проект приказа о стипендии',
  CERTIFICATE: 'Справка с места учёбы',
  TRANSCRIPT: 'Транскрипт',
  SCHEDULE: 'Расписание',
  JOURNAL: 'Журнал',
  WORKLOAD_AUDIT: 'Вычитка преподавателей',
  WORKLOAD_TEACHER: 'Вычитка преподавателя',
  RUP: 'РУП',
  TARIFICATION: 'Тарификация',
  CONTINGENT: 'Контингент',
  CONTINGENT_TEMPLATE: 'Шаблон импорта контингента',
  FINANCE: 'Оплата и задолженности',
  ACADEMIC_DEBTS: 'Академические задолженности',
  ORDER: 'Приказ',
  STUDENT_LOGINS: 'Логины студентов',
  AUDIT_HISTORY: 'История изменений',
  APPLICANTS: 'Абитуриенты',
  GRADES_SNAPSHOT: 'Снимок оценок',
  PORTAL_BACKUP: 'Резервная копия портала',
};

const RU_MONTHS_NOMINATIVE = [
  'январь',
  'февраль',
  'март',
  'апрель',
  'май',
  'июнь',
  'июль',
  'август',
  'сентябрь',
  'октябрь',
  'ноябрь',
  'декабрь',
];

const MAX_FILENAME_LENGTH = 120;

/** Форматирует дату в ДД.ММ.ГГГГ (Алматы / локально) */
export function formatRuDate(input?: Date | string | null): string {
  if (!input) return '';
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (/^\d{2}\.\d{2}\.\d{4}$/.test(trimmed)) return trimmed;
    const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (isoMatch) return `${isoMatch[3]}.${isoMatch[2]}.${isoMatch[1]}`;
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) return '';
    return formatRuDate(parsed);
  }
  if (Number.isNaN(input.getTime())) return '';
  const dd = String(input.getDate()).padStart(2, '0');
  const mm = String(input.getMonth() + 1).padStart(2, '0');
  const yyyy = String(input.getFullYear());
  return `${dd}.${mm}.${yyyy}`;
}

/** Форматирует время ЧЧ-ММ */
function formatRuTime(date: Date): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mi = String(date.getMinutes()).padStart(2, '0');
  return `${hh}-${mi}`;
}

/** Преобразует коды семестров (SEM1, 1, 2) в «1 полугодие 2026-2027» */
export function formatSemesterPeriod(semester?: number | string | null, academicYear?: string | null): string {
  const year = cleanSegment(academicYear || '');
  let semNum: number | null = null;
  if (typeof semester === 'number' && (semester === 1 || semester === 2)) {
    semNum = semester;
  } else if (typeof semester === 'string') {
    const s = semester.trim().toUpperCase();
    if (s === '1' || s === 'SEM1' || s === 'S1' || s.startsWith('1 ')) semNum = 1;
    else if (s === '2' || s === 'SEM2' || s === 'S2' || s.startsWith('2 ')) semNum = 2;
  }
  if (semNum && year) return `${semNum} полугодие ${year}`;
  if (semNum) return `${semNum} полугодие`;
  return year;
}

/**
 * Форматирует список ключей месяцев стипендии (`["2026-09", "2026-10", "2026-11", "2026-12"]`):
 * - 1 месяц: «январь 2027»
 * - подряд в одном году: «сентябрь-декабрь 2026»
 * - подряд через границу года: «декабрь 2026-февраль 2027»
 * - не подряд (2 месяца одного года): «октябрь и декабрь 2026»
 * - не подряд (3+ месяца): «сентябрь, ноябрь и декабрь 2026»
 */
export function formatMonthKeysPeriod(monthKeys: string[]): string {
  const parsed = monthKeys
    .map((k) => {
      const m = String(k || '').trim().match(/^(\d{4})-(\d{2})$/);
      if (!m) return null;
      const year = Number(m[1]);
      const month = Number(m[2]);
      if (month < 1 || month > 12) return null;
      return { key: `${year}-${String(month).padStart(2, '0')}`, year, month, serial: year * 12 + (month - 1) };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.serial - b.serial);

  // Deduplicate
  const unique: typeof parsed = [];
  for (const item of parsed) {
    if (!unique.length || unique[unique.length - 1].serial !== item.serial) {
      unique.push(item);
    }
  }

  if (unique.length === 0) return '';
  if (unique.length === 1) {
    return `${RU_MONTHS_NOMINATIVE[unique[0].month - 1]} ${unique[0].year}`;
  }

  // Check if strictly consecutive
  let consecutive = true;
  for (let i = 1; i < unique.length; i++) {
    if (unique[i].serial !== unique[i - 1].serial + 1) {
      consecutive = false;
      break;
    }
  }

  const first = unique[0];
  const last = unique[unique.length - 1];
  if (consecutive) {
    if (first.year === last.year) {
      return `${RU_MONTHS_NOMINATIVE[first.month - 1]}-${RU_MONTHS_NOMINATIVE[last.month - 1]} ${first.year}`;
    }
    return `${RU_MONTHS_NOMINATIVE[first.month - 1]} ${first.year}-${RU_MONTHS_NOMINATIVE[last.month - 1]} ${last.year}`;
  }

  const allSameYear = unique.every((u) => u.year === first.year);
  if (allSameYear) {
    const names = unique.map((u) => RU_MONTHS_NOMINATIVE[u.month - 1]);
    if (names.length === 2) return `${names[0]} и ${names[1]} ${first.year}`;
    return `${names.slice(0, -1).join(', ')} и ${names[names.length - 1]} ${first.year}`;
  }

  const labels = unique.map((u) => `${RU_MONTHS_NOMINATIVE[u.month - 1]} ${u.year}`);
  if (labels.length === 2) return `${labels[0]} и ${labels[1]}`;
  return `${labels.slice(0, -1).join(', ')} и ${labels[labels.length - 1]}`;
}

/** Удаляет ИИН (12 цифр), телефоны, запрещённые символы, подчёркивания, заменяет C# → C Sharp */
export function cleanSegment(raw?: string | null): string {
  if (!raw) return '';
  let s = String(raw);
  if (/^(undefined|null|nan)$/i.test(s.trim())) return '';

  // Replace C# / С# -> C Sharp before stripping #
  s = s.replace(/[CС]\s*#/gi, 'C Sharp');

  // Remove any 12-digit IIN (standalone or prefixed with ИИН)
  s = s.replace(/(?:иин|iin)?\s*[:№#-]?\s*\b\d{12}\b/gi, ' ');

  // Remove phone numbers like +7 (707) 123-45-67 or 87071234567
  s = s.replace(/(?:\+7|8)\s*[\(\-]?\s*\d{3}\s*[\)\-]?\s*\d{3}[\s\-]?\d{2}[\s\-]?\d{2}/g, ' ');

  // Remove technical tokens SEM1/SEM2/export if slipped in
  s = s.replace(/\b(?:SEM\s*[12]|export|undefined|null)\b/gi, ' ');

  // Replace underscores with spaces
  s = s.replace(/_+/g, ' ');

  // Strip forbidden filesystem & URL chars + # and %
  s = s.replace(/[\\/:*?"<>|#%\r\n\t]+/g, ' ');

  // Collapse spaces and trim punctuation at edges
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/^[,.\-–—\s]+|[,.\s]+$/g, '').trim();

  return s;
}

/** Сокращает ФИО студента до «Фамилия Имя» (без отчества) если нужно, или оставляет как передано */
export function shortPersonName(fullName?: string | null): string {
  const cleaned = cleanSegment(fullName);
  if (!cleaned) return '';
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    // Keep "Фамилия Имя" (like «Гребенщиков Данил», «Әбжәмиев Диас»), or initials like «Рамазанов Е. Е.»
    if (parts[1].endsWith('.')) return cleaned;
    return `${parts[0]} ${parts[1]}`;
  }
  return cleaned;
}

/** Собирает понятное русское название файла по правилам ЕТЭК (Б-56), до 120 символов */
export function buildPortalFileName(input: BuildFileNameInput): string {
  const ext = String(input.ext).toLowerCase().replace(/^\./, '') as PortalFileExt;
  const typeLabel = cleanSegment(input.customTypeLabel || DEFAULT_KIND_LABELS[input.kind]);
  const docNumber = cleanSegment(input.docNumber);
  const groupName = cleanSegment(input.groupName);
  const personName = cleanSegment(input.personName);
  const subjectName = cleanSegment(input.subjectName);
  const period = cleanSegment(input.period);
  const dateStr = input.date ? formatRuDate(input.date) : '';
  const statusTag = cleanSegment(input.statusTag);

  let segments: string[] = [];
  let shrinkableIndex = -1;

  if (input.kind === 'CREDIT_STATEMENT' || input.kind === 'EXAM_STATEMENT') {
    // «Зачётная ведомость ВЗ-2026-138, МТОРАМ 9-25-2, Основы черчения.pdf»
    const head = docNumber ? `${typeLabel} ${docNumber}` : typeLabel;
    segments = [head, groupName, subjectName, statusTag].filter(Boolean);
    if (subjectName) {
      shrinkableIndex = segments.indexOf(subjectName);
    }
  } else if (input.kind === 'ORDER') {
    // «Приказ № 112-Л от 22.01.2026, о переводе.pdf»
    let head = typeLabel;
    if (docNumber) head += ` № ${docNumber.replace(/^№\s*/, '')}`;
    if (dateStr) head += ` от ${dateStr}`;
    segments = [head, statusTag, groupName, personName].filter(Boolean);
    if (statusTag) shrinkableIndex = segments.indexOf(statusTag);
  } else if (input.kind === 'CERTIFICATE') {
    // «Справка с места учёбы, Гребенщиков Данил, ЦОО-2026-0001.pdf»
    const safeNumber = docNumber && !/^ETEC-CERT-/i.test(docNumber) ? docNumber : '';
    segments = [typeLabel, personName, safeNumber || dateStr, statusTag].filter(Boolean);
  } else if (input.kind === 'TRANSCRIPT') {
    // «Транскрипт, Әбжәмиев Диас, МТОРЭ 9-24-1.pdf»
    segments = [typeLabel, personName, groupName, period, statusTag].filter(Boolean);
  } else if (input.kind === 'JOURNAL') {
    // «Журнал, МПО 9-24-2, Программирование C Sharp, декабрь 2026.xlsx»
    segments = [typeLabel, groupName, subjectName, period || dateStr, statusTag].filter(Boolean);
    if (subjectName) shrinkableIndex = segments.indexOf(subjectName);
  } else if (input.kind === 'SCHEDULE') {
    // «Расписание, МПО 9-24-2, 1 полугодие 2026-2027.pdf» or «Расписание, Рамазанов Е. Е., 1 полугодие 2026-2027.pdf»
    segments = [typeLabel, groupName || personName, period || dateStr, statusTag].filter(Boolean);
  } else if (input.kind === 'STIPEND' || input.kind === 'STIPEND_ORDER_DRAFT') {
    // «Стипендия, МПО 9-24-2, январь 2027, черновик.xlsx»
    segments = [typeLabel, groupName, period || dateStr, statusTag].filter(Boolean);
  } else {
    // Generic order: <что это>, <группа или ФИО>, <предмет>, <период или дата или номер>, <статус>
    segments = [typeLabel, groupName, personName, subjectName, period || dateStr || docNumber, statusTag].filter(Boolean);
    if (subjectName) shrinkableIndex = segments.indexOf(subjectName);
  }

  if (input.includeTime) {
    segments.push(formatRuTime(input.date instanceof Date ? input.date : new Date()));
  }

  if (segments.length === 0) {
    segments = ['Документ'];
  }

  const maxBaseLen = MAX_FILENAME_LENGTH - (ext.length + 1);
  let base = segments.join(', ');

  if (base.length > maxBaseLen) {
    // First try shortening the shrinkable segment (subjectName) while preserving number & group
    if (shrinkableIndex >= 0 && shrinkableIndex < segments.length) {
      const otherLen =
        segments.reduce((acc, seg, idx) => (idx === shrinkableIndex ? acc : acc + seg.length), 0) +
        (segments.length - 1) * 2;
      const available = maxBaseLen - otherLen;
      if (available >= 8) {
        const target = segments[shrinkableIndex];
        segments[shrinkableIndex] = `${target.slice(0, available - 1).trimEnd()}…`;
        base = segments.join(', ');
      }
    }
    // Hard cap if still > maxBaseLen
    if (base.length > maxBaseLen) {
      base = `${base.slice(0, Math.max(1, maxBaseLen - 1)).trimEnd()}…`;
    }
  }

  return `${base}.${ext}`;
}

const CYR_TO_LAT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ә: 'a', ғ: 'g', қ: 'q', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i',
};

/** Простая ASCII-латиница только для запасного параметра filename="..." в Content-Disposition */
export function toAsciiFallbackFileName(fileName: string): string {
  let out = '';
  for (const ch of fileName) {
    const lower = ch.toLowerCase();
    if (CYR_TO_LAT[lower] !== undefined) {
      const mapped = CYR_TO_LAT[lower];
      out += ch === lower ? mapped : mapped.charAt(0).toUpperCase() + mapped.slice(1);
    } else if (/^[a-zA-Z0-9 .,\-()]$/.test(ch)) {
      out += ch;
    } else if (ch === '…') {
      out += '...';
    } else if (ch === '№') {
      out += 'N';
    } else {
      out += ' ';
    }
  }
  return out.replace(/\s+/g, ' ').replace(/"/g, '').trim() || 'document';
}

/** RFC 5987 percent-encoding */
function encodeRFC5987(str: string): string {
  return encodeURIComponent(str).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

/**
 * Формирует заголовок Content-Disposition с русским UTF-8 именем (filename*=UTF-8''...)
 * и запасным ASCII-именем (filename="...") для старых клиентов.
 */
export function buildContentDisposition(
  fileName: string,
  disposition: 'attachment' | 'inline' = 'attachment'
): string {
  const safeName = fileName.replace(/[\r\n"]/g, '').trim() || 'Документ.pdf';
  const ascii = toAsciiFallbackFileName(safeName);
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeRFC5987(safeName)}`;
}

/** Заголовок внутри PDF/Excel (метаданные Title) — совпадает с именем файла без расширения */
export function buildDocumentTitle(fileName: string): string {
  return fileName.replace(/\.[a-z0-9]{2,5}$/i, '').trim();
}

/** Безопасное русское имя листа Excel (до 31 символа, без запрещённых символов) */
export function buildExcelSheetName(title: string, fallback = 'Лист 1'): string {
  const cleaned = cleanSegment(title)
    .replace(/[\[\]\*\?\/\\:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;
  if (cleaned.length <= 31) return cleaned;
  return `${cleaned.slice(0, 30).trimEnd()}…`;
}
