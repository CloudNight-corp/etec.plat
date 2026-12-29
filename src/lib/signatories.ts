/**
 * Block Б-53: «Подписи»
 * Reusable college signatories configuration with effective dates so each monthly
 * stipend sheet and official document displays the exact roles & names active on its date.
 */

export const COLLEGE_SIGNATORIES_SETTING_KEY = 'college_signatories_json';

export interface SignatoryLine {
  /** Optional section header row above the signature (e.g. "СОСТАВИЛ:", "ПРИНЯЛ:", "ВНЕСЕНО:", "СОГЛАСОВАНО:") */
  sectionLabel?: string;
  /** Role / position (e.g. "И.о. директора", "Зав. учебной частью", "Главный бухгалтер") */
  role: string;
  /** Full or short name (e.g. "Боранғазы Қ. С.") */
  fullName: string;
}

export interface SignatoryPeriodConfig {
  id: string;
  /** Effective from YYYY-MM-DD (inclusive) */
  effectiveFrom: string;
  director: SignatoryLine;
  preparer: SignatoryLine;
  approver: SignatoryLine;
}

export const DEFAULT_SIGNATORY_CONFIGS: SignatoryPeriodConfig[] = [
  {
    id: 'sig-2026-09',
    effectiveFrom: '2026-09-01',
    director: { role: 'И.о. директора', fullName: 'Боранғазы Қ. С.' },
    preparer: { sectionLabel: 'ВНЕСЕНО:', role: '', fullName: 'Садық А. А.' },
    approver: { sectionLabel: 'СОГЛАСОВАНО:', role: '', fullName: 'Булатова А. Б.' },
  },
  {
    id: 'sig-2026-10-30',
    effectiveFrom: '2026-10-30',
    director: { role: 'И.о. директора', fullName: 'Боранғазы Қ. С.' },
    preparer: { sectionLabel: 'СОСТАВИЛ:', role: 'Зав. учебной частью', fullName: 'Ақжанов Е. Қ.' },
    approver: { sectionLabel: 'ПРИНЯЛ:', role: 'Главный бухгалтер', fullName: 'Булатова А. Б.' },
  },
];

export function parseSignatoryConfigs(raw: string | null | undefined): SignatoryPeriodConfig[] {
  if (!raw) return DEFAULT_SIGNATORY_CONFIGS;
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed as SignatoryPeriodConfig[];
    }
  } catch {
    // fallback
  }
  return DEFAULT_SIGNATORY_CONFIGS;
}

/**
 * Resolves the signatory set active on a given date (YYYY-MM-DD or DD.MM.YYYY).
 */
export function getSignatoriesForDate(
  configs: SignatoryPeriodConfig[],
  dateStr: string
): SignatoryPeriodConfig {
  let iso = dateStr;
  const dm = dateStr.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (dm) {
    iso = `${dm[3]}-${dm[2]}-${dm[1]}`;
  } else if (/^\d{4}-\d{2}$/.test(dateStr)) {
    iso = `${dateStr}-28`;
  }
  const sorted = [...configs].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  let chosen = sorted[0] || DEFAULT_SIGNATORY_CONFIGS[0];
  for (const cfg of sorted) {
    if (cfg.effectiveFrom <= iso) chosen = cfg;
  }
  return chosen;
}

/**
 * Formats the 5 signature lines used at the bottom of each month block in Excel / PDF.
 */
export function formatSignatoryRows(cfg: SignatoryPeriodConfig): string[] {
  const line = (s: SignatoryLine) =>
    s.role ? `${s.role} ______________________ ${s.fullName}` : `______________________ ${s.fullName}`;
  return [
    line(cfg.director),
    cfg.preparer.sectionLabel || 'СОСТАВИЛ:',
    line(cfg.preparer),
    cfg.approver.sectionLabel || 'ПРИНЯЛ:',
    line(cfg.approver),
  ];
}
