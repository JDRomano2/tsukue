// The item explorer's table model: one row per subject with every field we know, filtering,
// sorting and CSV / JSON export. Pure, unit tested.
import { kanjiMeta } from './kanji-grids';
import { STAGE_LABELS, answerTotals, itemAccuracy, leechScore, stageIndex, type Item, type ItemKind } from './progress';

export interface Row {
  item: Item;
  id: number;
  chars: string;
  type: string;
  level: number;
  stageIdx: number;
  stage: string;
  meaning: string;
  meanings: string;
  readings: string;
  partsOfSpeech: string;
  nextReview: number | null;
  wkAcc: number | null;
  reviewAcc: number | null;
  strictAcc: number | null;
  reviews: number;
  misses: number;
  leech: number | null;
  jlpt: number | null;
  grade: number | null;
  strokes: number | null;
  freq: number | null;
  unlocked: number | null;
  started: number | null;
  passed: number | null;
  burned: number | null;
}

const t = (iso: string | null) => (iso ? Date.parse(iso) : null);

export function buildRows(items: Item[]): Row[] {
  const meta = kanjiMeta();
  return items.map((it) => {
    const m = it.kind === 'kanji' ? meta.get(it.chars) : undefined;
    const a = it.stat ? itemAccuracy(it.stat, it.type) : null;
    const tot = it.stat ? answerTotals(it.stat, it.type) : null;
    return {
      item: it,
      id: it.id,
      chars: it.chars,
      type: it.type,
      level: it.level,
      stageIdx: stageIndex(it.stage),
      stage: STAGE_LABELS[stageIndex(it.stage)],
      meaning: it.meaning,
      meanings: it.meanings.join(', '),
      readings: it.readings.join(', '),
      partsOfSpeech: it.partsOfSpeech.join(', '),
      nextReview: it.stage != null && it.stage >= 1 && it.stage <= 8 ? t(it.availableAt) : null,
      wkAcc: a?.wk ?? null,
      reviewAcc: a?.review ?? null,
      strictAcc: a?.strict ?? null,
      reviews: a?.sessions ?? 0,
      misses: tot?.incorrect ?? 0,
      leech: it.stat && a ? leechScore(it.stat, it.type) : null,
      jlpt: m?.jlpt || null,
      grade: m?.grade || null,
      strokes: m?.strokes || null,
      freq: m?.freq || null,
      unlocked: t(it.unlockedAt),
      started: t(it.startedAt),
      passed: t(it.passedAt),
      burned: t(it.burnedAt),
    };
  });
}

export interface Filter {
  text: string;
  kinds: ItemKind[];
  levelMin: number;
  levelMax: number;
  /** Stage indexes to include (0 locked … 10 burned); empty = all. */
  stages: number[];
  jlpt: number[];
  minLeech: number;
  maxAcc: number; // 0–100, items at or below (only reviewed items when < 100)
  reviewedOnly: boolean;
  dueWithinHours: number | null;
}

export const DEFAULT_FILTER: Filter = { text: '', kinds: [], levelMin: 1, levelMax: 60, stages: [], jlpt: [], minLeech: 0, maxAcc: 100, reviewedOnly: false, dueWithinHours: null };

export function applyFilter(rows: Row[], f: Filter, now = Date.now()): Row[] {
  const q = f.text.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.kinds.length && !f.kinds.includes(r.item.kind)) return false;
    if (r.level < f.levelMin || r.level > f.levelMax) return false;
    if (f.stages.length && !f.stages.includes(r.stageIdx)) return false;
    if (f.jlpt.length && !(r.jlpt && f.jlpt.includes(r.jlpt))) return false;
    if (f.reviewedOnly && !r.reviews) return false;
    if (f.minLeech > 0 && (r.leech ?? 0) < f.minLeech) return false;
    if (f.maxAcc < 100 && (r.wkAcc == null || r.wkAcc * 100 > f.maxAcc)) return false;
    if (f.dueWithinHours != null && (r.nextReview == null || r.nextReview > now + f.dueWithinHours * 3_600_000)) return false;
    if (q && !(r.chars.includes(q) || r.meanings.toLowerCase().includes(q) || r.readings.includes(q) || r.partsOfSpeech.toLowerCase().includes(q))) return false;
    return true;
  });
}

export type SortKey = keyof Omit<Row, 'item'>;

export function sortRows(rows: Row[], key: SortKey, dir: 1 | -1): Row[] {
  return [...rows].sort((a, b) => {
    const x = a[key];
    const y = b[key];
    // Missing values always last.
    if (x == null && y == null) return a.id - b.id;
    if (x == null) return 1;
    if (y == null) return -1;
    const c = typeof x === 'string' ? x.localeCompare(y as string, 'ja') : (x as number) - (y as number);
    return c * dir || a.level - b.level || a.id - b.id;
  });
}

export const EXPORT_COLUMNS: SortKey[] = [
  'id', 'chars', 'type', 'level', 'stage', 'meanings', 'readings', 'partsOfSpeech', 'nextReview', 'wkAcc', 'reviewAcc', 'strictAcc', 'reviews', 'misses', 'leech', 'jlpt', 'grade', 'strokes', 'freq', 'unlocked', 'started', 'passed', 'burned',
];
const DATE_COLS = new Set<SortKey>(['nextReview', 'unlocked', 'started', 'passed', 'burned']);

function cell(r: Row, k: SortKey): string | number | null {
  const v = r[k];
  if (v == null) return null;
  if (DATE_COLS.has(k)) return new Date(v as number).toISOString();
  if (typeof v === 'number' && !Number.isInteger(v)) return Math.round(v * 10000) / 10000;
  return v as string | number;
}

export function toCsv(rows: Row[]): string {
  const q = (v: string | number | null) => {
    if (v == null) return '';
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [EXPORT_COLUMNS.join(','), ...rows.map((r) => EXPORT_COLUMNS.map((k) => q(cell(r, k))).join(','))].join('\r\n') + '\r\n';
}

export function toJson(rows: Row[]): string {
  return JSON.stringify(rows.map((r) => Object.fromEntries(EXPORT_COLUMNS.map((k) => [k, cell(r, k)]))), null, 1);
}
