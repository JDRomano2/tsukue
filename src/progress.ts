// Pure analytics for the Progress tab: SRS state per item, review accuracy breakdowns, and where
// known kanji fall in real-text frequency rankings. No DOM here, so it is unit tested.
import type { ReviewStat, SubjectType, WkData } from './types';
import type { FreqCorpus } from './freq-data';

export type ItemKind = 'radical' | 'kanji' | 'vocab';
export const KIND_ORDER: Record<ItemKind, number> = { radical: 0, kanji: 1, vocab: 2 };

export interface Item {
  id: number;
  type: SubjectType;
  kind: ItemKind;
  level: number;
  /** Characters, or '' for a radical drawn as an image (see image). */
  chars: string;
  image?: string;
  meaning: string;
  reading: string;
  /** null = locked (no assignment), 0 = in the lesson queue, 1–9 = SRS stage. */
  stage: number | null;
  availableAt: string | null;
  stat: ReviewStat | null;
  /** All meanings and readings (primary first). */
  meanings: string[];
  readings: string[];
  onyomi: string[];
  kunyomi: string[];
  partsOfSpeech: string[];
  componentIds: number[];
  amalgamationIds: number[];
  similarIds: number[];
  srsId: number;
  lessonPosition: number;
  unlockedAt: string | null;
  startedAt: string | null;
  passedAt: string | null;
  burnedAt: string | null;
}

/** Stage index used for colors and counts: 0 = locked, 1 = lesson, 2–10 = SRS stages 1–9. */
export const stageIndex = (stage: number | null) => (stage == null ? 0 : stage + 1);

export const STAGE_LABELS = [
  'Locked',
  'Lessons',
  'Apprentice I',
  'Apprentice II',
  'Apprentice III',
  'Apprentice IV',
  'Guru I',
  'Guru II',
  'Master',
  'Enlightened',
  'Burned',
];

export function buildItems(data: WkData): Item[] {
  const asg = new Map(data.assignments.map((a) => [a.subjectId, a]));
  const stats = new Map((data.reviewStats ?? []).map((s) => [s.subjectId, s]));
  const items: Item[] = [];
  for (const s of data.subjects) {
    if (s.hidden || (!s.characters && !(s.type === 'radical' && s.image))) continue;
    const a = asg.get(s.id);
    items.push({
      id: s.id,
      type: s.type,
      kind: s.type === 'radical' ? 'radical' : s.type === 'kanji' ? 'kanji' : 'vocab',
      level: s.level,
      chars: s.characters ?? '',
      ...(s.image && !s.characters ? { image: s.image } : {}),
      meaning: s.meanings[0] ?? '',
      reading: s.readings[0] ?? '',
      // WaniKani creates stage-0 assignments ahead of time; until unlocked_at is set the item is still locked.
      stage: !a || (a.srsStage === 0 && a.unlockedAt === null) ? null : a.srsStage,
      availableAt: a?.availableAt ?? null,
      stat: stats.get(s.id) ?? null,
      meanings: s.meanings,
      readings: s.readings,
      onyomi: s.onyomi ?? [],
      kunyomi: s.kunyomi ?? [],
      partsOfSpeech: s.partsOfSpeech ?? [],
      componentIds: s.componentIds ?? [],
      amalgamationIds: s.amalgamationIds ?? [],
      similarIds: s.similarIds ?? [],
      srsId: s.srsId ?? (s.level <= 2 ? 2 : 1),
      lessonPosition: s.lessonPosition ?? 0,
      unlockedAt: a?.unlockedAt ?? null,
      startedAt: a?.startedAt ?? null,
      passedAt: a?.passedAt ?? null,
      burnedAt: a?.burnedAt ?? null,
    });
  }
  // Radicals, then kanji, then vocabulary within a level, then WaniKani's own order (subject id).
  return items.sort((x, y) => x.level - y.level || KIND_ORDER[x.kind] - KIND_ORDER[y.kind] || x.id - y.id);
}

/** Item counts per stage index (length 11). */
export function stageCounts(items: Item[], kind?: ItemKind): number[] {
  const out = new Array(STAGE_LABELS.length).fill(0);
  for (const it of items) if (!kind || it.kind === kind) out[stageIndex(it.stage)]++;
  return out;
}

export interface LevelRow {
  level: number;
  radical: Item[];
  kanji: Item[];
  vocab: Item[];
  radicalPassed: number;
  kanjiPassed: number;
  vocabPassed: number;
}

/** Items grouped by level, with how many have reached Guru (WaniKani levels up at 90% of a level's kanji). */
export function levelRows(items: Item[]): LevelRow[] {
  const rows = new Map<number, LevelRow>();
  for (const it of items) {
    let r = rows.get(it.level);
    if (!r) rows.set(it.level, (r = { level: it.level, radical: [], kanji: [], vocab: [], radicalPassed: 0, kanjiPassed: 0, vocabPassed: 0 }));
    r[it.kind].push(it);
    if ((it.stage ?? 0) >= 5) r[`${it.kind}Passed`]++;
  }
  return [...rows.values()].sort((a, b) => a.level - b.level);
}

// ---------- accuracy ----------

export interface Acc {
  correct: number;
  incorrect: number;
  /** Number of items contributing. */
  items: number;
}

const emptyAcc = (): Acc => ({ correct: 0, incorrect: 0, items: 0 });
export const accuracy = (a: Acc) => (a.correct + a.incorrect ? a.correct / (a.correct + a.incorrect) : null);
export const hasReading = (type: SubjectType) => type === 'kanji' || type === 'vocabulary';

/**
 * Right and wrong answers for a subject. Radicals and kana vocabulary are quizzed on meaning only;
 * the API mirrors their meaning counts into the reading fields, so those are ignored.
 */
export function answerTotals(s: ReviewStat, type: SubjectType): { correct: number; incorrect: number } {
  const r = hasReading(type);
  return {
    correct: s.meaningCorrect + (r ? s.readingCorrect : 0),
    incorrect: s.meaningIncorrect + (r ? s.readingIncorrect : 0),
  };
}
const answers = (s: ReviewStat) => s.meaningCorrect + s.meaningIncorrect + s.readingCorrect + s.readingIncorrect;

function addTo(acc: Acc, s: ReviewStat, part: 'meaning' | 'reading' | 'both') {
  if (part === 'both') {
    const t = answerTotals(s, s.subjectType);
    acc.correct += t.correct;
    acc.incorrect += t.incorrect;
    acc.items++;
    return;
  }
  if (part === 'meaning') {
    acc.correct += s.meaningCorrect;
    acc.incorrect += s.meaningIncorrect;
  } else {
    acc.correct += s.readingCorrect;
    acc.incorrect += s.readingIncorrect;
  }
  acc.items++;
}

/** Items with at least one recorded answer. */
export const reviewed = (items: Item[]) => items.filter((i): i is Item & { stat: ReviewStat } => !!i.stat && answers(i.stat) > 0);

export interface Overview {
  all: Acc;
  meaning: Acc;
  reading: Acc;
  reviewedItems: number;
  leeches: number;
}

export function overview(items: Item[]): Overview {
  const o: Overview = { all: emptyAcc(), meaning: emptyAcc(), reading: emptyAcc(), reviewedItems: 0, leeches: 0 };
  for (const it of reviewed(items)) {
    addTo(o.all, it.stat, 'both');
    addTo(o.meaning, it.stat, 'meaning');
    if (hasReading(it.type)) addTo(o.reading, it.stat, 'reading');
    o.reviewedItems++;
    if (leechScore(it.stat, it.type) >= 1) o.leeches++;
  }
  return o;
}

export type TypeKey = 'radical' | 'kanji' | 'vocabulary' | 'kana_vocabulary';
export const TYPE_LABEL: Record<TypeKey, string> = { radical: 'Radicals', kanji: 'Kanji', vocabulary: 'Vocabulary', kana_vocabulary: 'Kana vocabulary' };

export function accuracyByType(items: Item[]): Record<TypeKey, { meaning: Acc; reading: Acc; all: Acc }> {
  const out = {} as Record<TypeKey, { meaning: Acc; reading: Acc; all: Acc }>;
  for (const t of Object.keys(TYPE_LABEL) as TypeKey[]) out[t] = { meaning: emptyAcc(), reading: emptyAcc(), all: emptyAcc() };
  for (const it of reviewed(items)) {
    const row = out[it.type as TypeKey];
    if (!row) continue;
    addTo(row.meaning, it.stat, 'meaning');
    if (hasReading(it.type)) addTo(row.reading, it.stat, 'reading');
    addTo(row.all, it.stat, 'both');
  }
  return out;
}

/** Lifetime accuracy of items grouped by their current SRS stage (index 1–9; 0 unused). */
export function accuracyByStage(items: Item[]): Acc[] {
  const out = Array.from({ length: 10 }, emptyAcc);
  for (const it of reviewed(items)) if (it.stage != null && it.stage >= 1) addTo(out[it.stage], it.stat, 'both');
  return out;
}

/** Lifetime accuracy per WaniKani level, split by kind. */
export function accuracyByLevel(items: Item[], maxLevel = 60): Record<ItemKind, Acc>[] {
  const out = Array.from({ length: maxLevel + 1 }, () => ({ radical: emptyAcc(), kanji: emptyAcc(), vocab: emptyAcc() }));
  for (const it of reviewed(items)) if (it.level <= maxLevel) addTo(out[it.level][it.kind], it.stat, 'both');
  return out;
}

/**
 * Whether the latest review of the item was answered fully correctly. A current streak above 0
 * means the last answer for that part was right. Kana vocabulary and radicals have no reading part.
 */
export function lastReviewCorrect(s: ReviewStat, type: SubjectType): boolean {
  return s.meaningStreak > 0 && (!hasReading(type) || s.readingStreak > 0);
}

export interface HourMatrix {
  /** [weekday 0=Sunday][hour] number of items whose latest review fell in that slot. */
  counts: number[][];
  /** Same slots, how many of those latest reviews were fully correct. */
  correct: number[][];
  byHour: { n: number; correct: number }[];
  total: number;
}

/**
 * The reviews endpoint no longer returns history, so time-of-day uses each item's latest review:
 * the review statistic's updated time, and whether that answer was right (current streaks).
 */
export function hourMatrix(items: Item[], slot: (iso: string) => [number, number] = localSlot): HourMatrix {
  const counts = Array.from({ length: 7 }, () => new Array(24).fill(0));
  const correct = Array.from({ length: 7 }, () => new Array(24).fill(0));
  const byHour = Array.from({ length: 24 }, () => ({ n: 0, correct: 0 }));
  let total = 0;
  for (const it of reviewed(items)) {
    if (!it.stat.updatedAt) continue;
    const [d, h] = slot(it.stat.updatedAt);
    if (!(d >= 0 && d < 7 && h >= 0 && h < 24)) continue;
    const ok = lastReviewCorrect(it.stat, it.type);
    counts[d][h]++;
    byHour[h].n++;
    if (ok) {
      correct[d][h]++;
      byHour[h].correct++;
    }
    total++;
  }
  return { counts, correct, byHour, total };
}

function localSlot(iso: string): [number, number] {
  const d = new Date(iso);
  return [d.getDay(), d.getHours()];
}

/**
 * Leech score as popularised by the WaniKani community: incorrect answers divided by the current
 * streak to the power 1.5, taking the worse of meaning and reading. 1 or more is usually called a leech.
 */
export function leechScore(s: ReviewStat, type: SubjectType): number {
  const part = (wrong: number, streak: number) => wrong / Math.pow(Math.max(1, streak), 1.5);
  const m = part(s.meaningIncorrect, s.meaningStreak);
  return hasReading(type) ? Math.max(m, part(s.readingIncorrect, s.readingStreak)) : m;
}

export type WorstSort = 'leech' | 'accuracy' | 'incorrect' | 'meaning' | 'reading';

export interface WorstRow {
  item: Item & { stat: ReviewStat };
  leech: number;
  accuracy: number;
  meaningAcc: number | null;
  readingAcc: number | null;
  incorrect: number;
}

const ratio = (c: number, w: number) => (c + w ? c / (c + w) : null);

export function worstItems(items: Item[], sort: WorstSort = 'leech', limit = 50, kind?: ItemKind): WorstRow[] {
  const rows: WorstRow[] = reviewed(items)
    .filter((it) => !kind || it.kind === kind)
    .map((it) => {
      const s = it.stat;
      const t = answerTotals(s, it.type);
      const incorrect = t.incorrect;
      return {
        item: it,
        leech: leechScore(s, it.type),
        accuracy: t.correct / (t.correct + t.incorrect),
        meaningAcc: ratio(s.meaningCorrect, s.meaningIncorrect),
        readingAcc: hasReading(it.type) ? ratio(s.readingCorrect, s.readingIncorrect) : null,
        incorrect,
      };
    })
    .filter((r) => r.incorrect > 0);
  const key: Record<WorstSort, (r: WorstRow) => number> = {
    leech: (r) => -r.leech,
    accuracy: (r) => r.accuracy,
    incorrect: (r) => -r.incorrect,
    meaning: (r) => r.meaningAcc ?? 2,
    reading: (r) => r.readingAcc ?? 2,
  };
  const f = key[sort];
  return rows.sort((a, b) => f(a) - f(b) || b.incorrect - a.incorrect || a.item.id - b.item.id).slice(0, limit);
}

/** Item counts by lifetime accuracy, in 5-point bins from 0–5% to 95–100% (100% lands in the last bin). */
export function accuracyHistogram(items: Item[], kind?: ItemKind): number[] {
  const bins = new Array(20).fill(0);
  for (const it of reviewed(items)) {
    if (kind && it.kind !== kind) continue;
    const s = it.stat;
    const t = answerTotals(s, it.type);
    const acc = t.correct / (t.correct + t.incorrect);
    bins[Math.min(19, Math.floor(acc * 20))]++;
  }
  return bins;
}

// ---------- kanji frequency ----------

export interface FreqRank {
  rank: number; // 1-based
  char: string;
  count: number;
  /** Share of all kanji occurrences in the corpus. */
  share: number;
  item: Item | null;
}

export interface FreqLevel {
  level: number;
  kanji: number;
  /** Share of running text covered by this level's kanji. */
  gain: number;
  /** Coverage if every WaniKani kanji up to this level were known. */
  cumulative: number;
  /** Frequency ranks of this level's kanji (Infinity when outside the bundled ranking). */
  ranks: number[];
  medianRank: number;
}

export interface FreqAnalysis {
  corpus: FreqCorpus;
  ranks: FreqRank[];
  knownCoverage: number;
  startedCoverage: number;
  wkCoverage: number;
  levels: FreqLevel[];
  /** For top-N buckets: how many you know and how many WaniKani teaches. */
  milestones: { top: number; known: number; inWk: number }[];
  /** Cumulative share of text covered by the top N kanji, and by the known kanji among them. */
  curve: { rank: number; all: number; known: number }[];
  nextUseful: FreqRank[];
  knownMedianRank: number | null;
}

const median = (xs: number[]) => {
  if (!xs.length) return Infinity;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function freqAnalysis(corpus: FreqCorpus, items: Item[], knownStage: number, maxLevel = 60): FreqAnalysis {
  const kanjiByChar = new Map(items.filter((i) => i.kind === 'kanji').map((i) => [i.chars, i]));
  const chars = [...corpus.chars];
  const isKnown = (it: Item | null) => !!it && (it.stage ?? -1) >= knownStage;
  const ranks: FreqRank[] = chars.map((char, i) => ({
    rank: i + 1,
    char,
    count: corpus.counts[i],
    share: corpus.counts[i] / corpus.total,
    item: kanjiByChar.get(char) ?? null,
  }));
  const rankOf = new Map(ranks.map((r) => [r.char, r]));

  let knownCoverage = 0;
  let startedCoverage = 0;
  let wkCoverage = 0;
  const curve: FreqAnalysis['curve'] = [];
  let cumAll = 0;
  let cumKnown = 0;
  const knownRanks: number[] = [];
  ranks.forEach((r, i) => {
    cumAll += r.share;
    if (r.item) wkCoverage += r.share;
    if (isKnown(r.item)) {
      knownCoverage += r.share;
      cumKnown += r.share;
      knownRanks.push(r.rank);
    }
    if ((r.item?.stage ?? 0) >= 1) startedCoverage += r.share;
    const n = i + 1;
    // Sample the curve on a log-ish grid so it stays small.
    if (n <= 20 || (n <= 200 && n % 5 === 0) || (n <= 1000 && n % 20 === 0) || n % 100 === 0 || n === ranks.length) {
      curve.push({ rank: n, all: cumAll, known: cumKnown });
    }
  });

  const levels: FreqLevel[] = [];
  let cumulative = 0;
  for (let L = 1; L <= maxLevel; L++) {
    const lk = items.filter((i) => i.kind === 'kanji' && i.level === L);
    const lr = lk.map((k) => rankOf.get(k.chars)?.rank ?? Infinity);
    const gain = lk.reduce((sum, k) => sum + (rankOf.get(k.chars)?.share ?? 0), 0);
    cumulative += gain;
    levels.push({ level: L, kanji: lk.length, gain, cumulative, ranks: lr, medianRank: median(lr) });
  }

  const milestones = [100, 250, 500, 1000, 2000, 3000].filter((t) => t <= ranks.length).map((top) => {
    const slice = ranks.slice(0, top);
    return { top, known: slice.filter((r) => isKnown(r.item)).length, inWk: slice.filter((r) => r.item).length };
  });

  return {
    corpus,
    ranks,
    knownCoverage,
    startedCoverage,
    wkCoverage,
    levels,
    milestones,
    curve,
    nextUseful: ranks.filter((r) => !isKnown(r.item)).slice(0, 60),
    knownMedianRank: knownRanks.length ? median(knownRanks) : null,
  };
}

// ---------- stricter accuracy ----------

/**
 * How to count accuracy:
 * - wk: WaniKani's figure, right answers ÷ all answers. Every review ends with a right answer for
 *   each part, so repeated misses inside one review still leave it flattering.
 * - review: per review, meaning and reading each right first time, multiplied (meaning × reading).
 * - strict: per review, both parts right first time, assuming every miss fell in a different review
 *   (the worst case; the true figure lies between strict and review).
 */
export type AccMeasure = 'wk' | 'review' | 'strict';
export const MEASURE_LABEL: Record<AccMeasure, string> = { wk: 'WaniKani', review: 'Per review (meaning × reading)', strict: 'Strict (both right, worst case)' };

export interface ItemAcc {
  /** Completed reviews of the item: right answers per part, the larger of the two. */
  sessions: number;
  wk: number;
  review: number;
  strict: number;
  meaningFirstTry: number;
  readingFirstTry: number | null;
}

export function itemAccuracy(s: ReviewStat, type: SubjectType): ItemAcc | null {
  const r = hasReading(type);
  const S = r ? Math.max(s.meaningCorrect, s.readingCorrect) : s.meaningCorrect;
  if (!S) return null;
  const t = answerTotals(s, type);
  const m = 1 - Math.min(S, s.meaningIncorrect) / S;
  const rd = r ? 1 - Math.min(S, s.readingIncorrect) / S : null;
  return {
    sessions: S,
    wk: t.correct / (t.correct + t.incorrect),
    review: m * (rd ?? 1),
    strict: 1 - Math.min(S, s.meaningIncorrect + (r ? s.readingIncorrect : 0)) / S,
    meaningFirstTry: m,
    readingFirstTry: rd,
  };
}

export interface GroupAcc {
  value: number | null;
  items: number;
  sessions: number;
  correct: number;
  incorrect: number;
}

/** Accuracy of a group of items under a measure; review and strict weight items by their review count. */
export function groupAccuracy(list: Item[], measure: AccMeasure): GroupAcc {
  const g: GroupAcc = { value: null, items: 0, sessions: 0, correct: 0, incorrect: 0 };
  let weighted = 0;
  for (const it of list) {
    if (!it.stat) continue;
    const a = itemAccuracy(it.stat, it.type);
    if (!a) continue;
    const t = answerTotals(it.stat, it.type);
    g.items++;
    g.sessions += a.sessions;
    g.correct += t.correct;
    g.incorrect += t.incorrect;
    weighted += a.sessions * (measure === 'review' ? a.review : a.strict);
  }
  if (g.items) g.value = measure === 'wk' ? g.correct / (g.correct + g.incorrect) : weighted / g.sessions;
  return g;
}

/** Item value under a measure (null when never reviewed). */
export function measureOf(it: Item, measure: AccMeasure): number | null {
  if (!it.stat) return null;
  const a = itemAccuracy(it.stat, it.type);
  return a ? a[measure] : null;
}
