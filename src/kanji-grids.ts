// JLPT, Joyo grade and frequency-band groupings of kanji, with how much of each group you know.
// Pure, unit tested. Metadata: src/kanji-data.ts (davidluzgouveia/kanji-data, MIT).
import { KANJI_META, RARE_KANJI_MEANINGS } from './kanji-data';
import { stageIndex, type Item } from './progress';

export interface KanjiMeta {
  char: string;
  jlpt: number; // 5..1, 0 = none
  grade: number; // 1–6, 8 secondary, 9–10 Jinmeiyo, 0 none
  strokes: number;
  freq: number; // newspaper rank, 0 = unranked
  meaning: string; // up to three KANJIDIC2 meanings, '; '-separated, '' = none
}

let metaCache: Map<string, KanjiMeta> | null = null;
export function kanjiMeta(): Map<string, KanjiMeta> {
  if (metaCache) return metaCache;
  const m = new Map<string, KanjiMeta>();
  const chars = [...KANJI_META.chars];
  chars.forEach((c, i) =>
    m.set(c, { char: c, jlpt: Number(KANJI_META.jlpt[i]), grade: parseInt(KANJI_META.grade[i], 36), strokes: KANJI_META.strokes[i], freq: KANJI_META.freq[i], meaning: KANJI_META.meanings[i] }),
  );
  return (metaCache = m);
}

let rareCache: Map<string, string> | null = null;
/** English meanings of a kanji from KANJIDIC2 ('; '-separated), for kanji WaniKani doesn't teach. */
export function kanjiMeaning(ch: string): string | null {
  const m = kanjiMeta().get(ch)?.meaning;
  if (m) return m;
  if (!rareCache) {
    rareCache = new Map();
    for (const line of RARE_KANJI_MEANINGS.split('\n')) {
      const c = String.fromCodePoint(line.codePointAt(0)!);
      rareCache.set(c, line.slice(c.length));
    }
  }
  return rareCache.get(ch) ?? null;
}

/** "JLPT N3 · grade 4 · 9 strokes · newspaper rank #512": the facts the tooltips show about a kanji. */
export function kanjiFacts(m: KanjiMeta): string {
  const parts: string[] = [];
  if (m.jlpt) parts.push(`JLPT N${m.jlpt}`);
  if (m.grade) parts.push(m.grade <= 6 ? `grade ${m.grade}` : m.grade === 8 ? 'secondary Joyo' : 'Jinmeiyo');
  if (m.strokes) parts.push(`${m.strokes} stroke${m.strokes === 1 ? '' : 's'}`);
  if (m.freq) parts.push(`newspaper rank #${m.freq}`);
  return parts.join(' · ');
}

export type Scheme = 'jlpt' | 'grade' | 'freq';

export interface Group {
  key: string;
  label: string;
  chars: string[];
}

export function groupsFor(scheme: Scheme, meta = kanjiMeta()): Group[] {
  const all = [...meta.values()];
  if (scheme === 'jlpt')
    return [5, 4, 3, 2, 1].map((n) => ({ key: `N${n}`, label: `N${n}`, chars: all.filter((k) => k.jlpt === n).map((k) => k.char) }));
  if (scheme === 'grade')
    return [
      ...[1, 2, 3, 4, 5, 6].map((g) => ({ key: `G${g}`, label: `Grade ${g}`, chars: all.filter((k) => k.grade === g).map((k) => k.char) })),
      { key: 'G8', label: 'Secondary (Joyo)', chars: all.filter((k) => k.grade === 8).map((k) => k.char) },
      { key: 'G9', label: 'Jinmeiyo (names)', chars: all.filter((k) => k.grade === 9 || k.grade === 10).map((k) => k.char) },
    ];
  const bands = [500, 1000, 1500, 2000, 2500];
  return bands.map((hi, i) => {
    const lo = i ? bands[i - 1] + 1 : 1;
    return { key: `F${hi}`, label: `Top ${lo}–${hi}`, chars: all.filter((k) => k.freq >= lo && k.freq <= hi).sort((a, b) => a.freq - b.freq).map((k) => k.char) };
  });
}

export interface GroupStats {
  total: number;
  /** Taught on WaniKani. */
  inWk: number;
  known: number;
  /** Started (Apprentice or up) but not known. */
  learning: number;
  /** On WaniKani, not started. */
  notStarted: number;
  notInWk: number;
  /** Counts by stage index (0 locked … 10 burned), WaniKani kanji only. */
  stages: number[];
  /** WaniKani level by which every WaniKani kanji of the group is taught. */
  lastLevel: number;
  /** Share of the group taught by each WaniKani level (index = level, cumulative). */
  byLevel: number[];
}

export function groupStats(chars: string[], kanjiByChar: Map<string, Item>, knownStage: number, maxLevel = 60): GroupStats {
  const s: GroupStats = { total: chars.length, inWk: 0, known: 0, learning: 0, notStarted: 0, notInWk: 0, stages: new Array(11).fill(0), lastLevel: 0, byLevel: new Array(maxLevel + 1).fill(0) };
  for (const c of chars) {
    const it = kanjiByChar.get(c);
    if (!it) {
      s.notInWk++;
      continue;
    }
    s.inWk++;
    s.stages[stageIndex(it.stage)]++;
    if ((it.stage ?? -1) >= knownStage) s.known++;
    else if ((it.stage ?? 0) >= 1) s.learning++;
    else s.notStarted++;
    s.lastLevel = Math.max(s.lastLevel, it.level);
    if (it.level <= maxLevel) s.byLevel[it.level]++;
  }
  let cum = 0;
  for (let L = 0; L <= maxLevel; L++) s.byLevel[L] = (cum += s.byLevel[L]) / (s.total || 1);
  return s;
}
