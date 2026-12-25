/**
 * Official Kazakh-Russian unified Cyrillic alphabetical comparator.
 *
 * Places Kazakh-specific letters in their exact natural positions alongside Russian Cyrillic:
 * А, Ә, Б, В, Г, Ғ, Д, Е, Ё, Ж, З, И, Й, К, Қ, Л, М, Н, Ң, О, Ө, П, Р, С, Т,
 * У, Ұ, Ү, Ф, Х, Һ, Ц, Ч, Ш, Щ, Ъ, Ы, І, Ь, Э, Ю, Я
 *
 * Fixes both Postgres UTF-8 codepoint sorting and JS localeCompare('ru'), which push
 * Қ, Ә, Ғ, Ң, Ө, Ұ, Ү, Һ to the end after Я (and І before А).
 */

const KZ_RU_ALPHABET =
  '0123456789аәбвгғдеёжзийкқлмнңоөпрстуұүфхһцчшщъыіьэюяabcdefghijklmnopqrstuvwxyz';

const CHAR_WEIGHT = new Map<string, number>();
for (let i = 0; i < KZ_RU_ALPHABET.length; i++) {
  CHAR_WEIGHT.set(KZ_RU_ALPHABET[i], i + 1);
}

function normalizeForSort(str: string): string {
  return (str || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function compareKzRu(a: string | null | undefined, b: string | null | undefined): number {
  const sa = normalizeForSort(a || '');
  const sb = normalizeForSort(b || '');
  if (sa === sb) return 0;

  const minLen = Math.min(sa.length, sb.length);
  for (let i = 0; i < minLen; i++) {
    const ca = sa[i];
    const cb = sb[i];
    if (ca === cb) continue;

    const wa = CHAR_WEIGHT.get(ca);
    const wb = CHAR_WEIGHT.get(cb);
    if (wa !== undefined && wb !== undefined) {
      return wa - wb;
    }
    if (wa !== undefined) return -1;
    if (wb !== undefined) return 1;
    return ca.codePointAt(0)! - cb.codePointAt(0)!;
  }

  return sa.length - sb.length;
}

export function sortByNameKzRu<T>(items: T[], getName: (item: T) => string | null | undefined): T[] {
  return [...items].sort((a, b) => compareKzRu(getName(a), getName(b)));
}
