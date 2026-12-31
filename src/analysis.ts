import type { KnownThreshold, Subject, WkData } from './types';
import { THRESHOLD_STAGE } from './types';
import { grantedLevel } from './subscription';

/** Han ideographs (incl. extension blocks), excluding the iteration mark 々 which is handled separately. */
const HAN = /\p{Script=Han}/u;
export const ITERATION_MARK = '々';

export function isKanji(ch: string): boolean {
  return ch !== ITERATION_MARK && ch !== '〆' && HAN.test(ch);
}

/** Japanese and ASCII punctuation, symbols and whitespace: not counted in coverage. */
const IGNORED = /[\s\p{P}\p{S}\p{N}]/u;

export interface KanjiEntry {
  char: string;
  level: number;
  meanings: string[];
  readings: string[];
  srsStage: number | null; // null = no assignment (not unlocked yet)
}

export interface VocabEntry {
  word: string;
  level: number;
  meanings: string[];
  readings: string[];
  srsStage: number | null;
  /** WaniKani kana-only vocabulary (no kanji). */
  kana: boolean;
}

/** One morpheme from the tokenizer (kuromoji / IPADIC), reduced to what matching needs. */
export interface Morpheme {
  surface: string;
  /** Dictionary form, e.g. 食べる for 食べ. Equals surface for words that don't inflect. */
  basic: string;
  /** Part of speech: 名詞, 動詞, 形容詞, 助動詞, 助詞, 記号 ... */
  pos: string;
  /** First POS sub-category: 自立, 非自立, 接尾, 接続助詞 ... */
  posDetail: string;
  /** Second POS sub-category (引用, 連語, 助動詞語幹 ...). Used by the grammar layer. */
  posDetail2?: string;
  /** Conjugation type (一段, 五段・カ行促音便, 特殊・ナイ ...), for words that inflect. */
  cType?: string;
  /** Conjugated form (未然形, 連用タ接続, 仮定形 ...), for words that inflect. */
  cForm?: string;
}

/** Everything the coverage view needs to know about the learner, independent of any text. */
export interface Knowledge {
  userLevel: number;
  maxLevel: number;
  kanji: Map<string, KanjiEntry>;
  vocab: Map<string, VocabEntry>;
  /** Longest vocabulary item length, bounds the greedy matcher. */
  maxVocabLen: number;
  /** Kanji and words known from outside WaniKani (Anki, JPDB, word lists), when that option is on. */
  ext?: { kanji: Set<string>; words: Set<string> } | null;
}

export function buildKnowledge(data: WkData): Knowledge {
  const stageBySubject = new Map(data.assignments.map((a) => [a.subjectId, a.srsStage]));
  const kanji = new Map<string, KanjiEntry>();
  const vocab = new Map<string, VocabEntry>();
  let maxVocabLen = 1;
  const add = (s: Subject) => {
    if (!s.characters || s.hidden) return;
    const entry = {
      level: s.level,
      meanings: s.meanings,
      readings: s.readings,
      srsStage: stageBySubject.get(s.id) ?? null,
    };
    if (s.type === 'kanji') kanji.set(s.characters, { char: s.characters, ...entry });
    else if (s.type === 'vocabulary' || s.type === 'kana_vocabulary') {
      // Some vocab strings repeat across levels in rare cases; keep the lowest level.
      const prev = vocab.get(s.characters);
      if (!prev || prev.level > s.level) vocab.set(s.characters, { word: s.characters, kana: s.type === 'kana_vocabulary', ...entry });
      maxVocabLen = Math.max(maxVocabLen, [...s.characters].length);
    }
  };
  data.subjects.forEach(add);
  return {
    userLevel: data.user.level,
    maxLevel: data.subjects.reduce((m, s) => Math.max(m, s.level), grantedLevel(data)),
    kanji,
    vocab,
    maxVocabLen: Math.min(maxVocabLen, 12),
  };
}

/**
 * How each kanji is drawn:
 * - known: SRS stage meets the threshold today
 * - learning: started, below threshold (and not covered by the what-if level)
 * - whatif: not known today but would be by the what-if level
 * - later: taught by WaniKani at a level beyond the what-if level
 * - outside: not taught by WaniKani (or, for free accounts, not in the levels they have)
 */
export type KanjiStatus = 'known' | 'learning' | 'whatif' | 'later' | 'outside';

export interface Scenario {
  threshold: KnownThreshold;
  /** Treat every kanji/vocab at or below this level as known. null = current progress only. */
  whatIfLevel: number | null;
}

export function kanjiStatus(entry: KanjiEntry | undefined, sc: Scenario): KanjiStatus {
  if (!entry) return 'outside';
  if (entry.srsStage != null && entry.srsStage >= THRESHOLD_STAGE[sc.threshold]) return 'known';
  if (sc.whatIfLevel != null && entry.level <= sc.whatIfLevel) return 'whatif';
  if (entry.srsStage != null && entry.srsStage >= 1) return 'learning';
  return 'later';
}

/** Status of a character, counting kanji known outside WaniKani as known. */
export function kanjiStatusOf(c: string, k: Knowledge, sc: Scenario): KanjiStatus {
  const s = kanjiStatus(k.kanji.get(c), sc);
  return s !== 'known' && k.ext?.kanji.has(c) ? 'known' : s;
}

export function vocabKnown(entry: VocabEntry, sc: Scenario, includeWhatIf = true): boolean {
  if (entry.srsStage != null && entry.srsStage >= THRESHOLD_STAGE[sc.threshold]) return true;
  return includeWhatIf && sc.whatIfLevel != null && entry.level <= sc.whatIfLevel;
}

export interface Token {
  text: string;
  kind: 'kanji' | 'kana' | 'other';
  status?: KanjiStatus;
  entry?: KanjiEntry;
  /** Index into Analysis.words when the char is part of a word (a WaniKani vocabulary match or a word with kanji). */
  word?: number;
  /** Kanji you know (under the scenario) inside a word you don't know yet. */
  gap?: boolean;
}

/** A span of text found by word segmentation. */
export interface WordSpan {
  start: number; // char index
  length: number;
  /** The WaniKani vocabulary item this span is, or null for a word with kanji that WaniKani doesn't teach. */
  entry: VocabEntry | null;
  /** Dictionary form from the tokenizer, for words WaniKani doesn't teach. */
  basic?: string;
}

export interface WordMatch extends WordSpan {
  surface: string;
  /** Known under the scenario (what-if level included when on). */
  known: boolean;
  /** Known from outside WaniKani (an imported list). */
  ext?: boolean;
  hasKanji: boolean;
}

export interface WordToLearn {
  entry: VocabEntry;
  count: number;
  /** Every kanji in the word is already known under the scenario. */
  kanjiKnown: boolean;
}

export interface UnknownKanji {
  char: string;
  count: number;
  level: number | null; // null = not in WaniKani
  status: KanjiStatus;
  meaning: string | null;
}

export interface Coverage {
  kanjiTokens: number;
  kanjiKnown: number;
  uniqueKanji: number;
  uniqueKnown: number;
  /** Japanese characters (kanji + kana) excl. punctuation; kana always count as readable. */
  chars: number;
  charsReadable: number;
  /** Words containing kanji, and how many of them are WaniKani vocabulary you know. */
  wordTokens: number;
  wordKnown: number;
  /** Of those words, how many are WaniKani vocabulary items at all. */
  wordInWk: number;
}

export interface Analysis {
  tokens: Token[];
  words: WordMatch[];
  current: Coverage;
  scenario: Coverage;
  unknown: UnknownKanji[];
  /** WaniKani vocabulary in the text that isn't known yet (under the scenario), most frequent first. */
  wordsToLearn: WordToLearn[];
  /** True when words came from the tokenizer; false for the dictionary-only fallback. */
  tokenized: boolean;
  /** For each level 1..maxLevel: kanji token coverage if every kanji up to that level were known (plus what's known now). */
  levelCurve: { level: number; coverage: number; uniqueCoverage: number }[];
  /** Kanji tokens in the text by WaniKani level (index 0 = not in WaniKani). */
  levelHistogram: number[];
  /** Kanji tokens in the text, by status, under the scenario. */
  statusCounts: Record<KanjiStatus, number>;
}

/** Greedy longest-match of WaniKani vocabulary over the text, anchored on kanji-containing items. */
export function matchVocab(chars: string[], k: Knowledge): { start: number; length: number; entry: VocabEntry }[] {
  const out: { start: number; length: number; entry: VocabEntry }[] = [];
  let i = 0;
  while (i < chars.length) {
    if (!isKanji(chars[i])) {
      i++;
      continue;
    }
    let found: VocabEntry | undefined;
    let len = 0;
    for (let L = Math.min(k.maxVocabLen, chars.length - i); L >= 1; L--) {
      const e = k.vocab.get(chars.slice(i, i + L).join(''));
      if (e) {
        found = e;
        len = L;
        break;
      }
    }
    if (!found) {
      // Inflected verbs/adjectives: match the dictionary form against stem + following kana,
      // e.g. 食べた → 食べる. Only accept stems of 2+ chars to avoid spurious single-kanji hits.
      for (let L = Math.min(k.maxVocabLen - 1, chars.length - i); L >= 2; L--) {
        const stem = chars.slice(i, i + L).join('');
        for (const end of 'るうくすつぬぶむぐい') {
          const e = k.vocab.get(stem + end);
          if (e) {
            found = e;
            len = L;
            break;
          }
        }
        if (found) break;
      }
    }
    if (found) {
      out.push({ start: i, length: len, entry: found });
      i += len;
    } else i++;
  }
  return out;
}

const hasKanjiChar = (s: string) => [...s].some(isKanji);
const INFLECTING = new Set(['動詞', '形容詞']);

/** Morphemes that belong to the inflected ending of a verb or adjective: 食べ|させ|られ|なかっ|た, 待っ|て|ください. */
function isInflectionTail(m: Morpheme): boolean {
  if (m.pos === '助動詞') return true;
  if (m.pos === '動詞' && (m.posDetail === '非自立' || m.posDetail === '接尾')) return true;
  if (m.pos === '形容詞' && m.posDetail === '非自立') return true;
  if (m.pos === '助詞' && m.posDetail === '接続助詞' && /^(て|で|ちゃ|じゃ)$/.test(m.surface)) return true;
  return false;
}

/** Longest run of morphemes we try to join into one vocabulary item, e.g. 一|人 → 一人, 勉強|し → 勉強する. */
const MAX_JOIN = 4;

/**
 * Word segmentation from tokenizer output. Joins up to MAX_JOIN morphemes and looks the result up in
 * WaniKani vocabulary, both as written and with the last morpheme in its dictionary form, so 食べ|た
 * finds 食べる and 勉強|し|た finds 勉強する. A matched verb or adjective takes its inflected ending
 * (okurigana and auxiliaries) into the span. Kana-only WaniKani vocabulary matches only whole
 * morphemes of two or more characters. Morphemes with kanji that match nothing become words with
 * entry null.
 */
export function segmentWords(morphs: Morpheme[], k: Knowledge): WordSpan[] {
  const out: WordSpan[] = [];
  const starts: number[] = [];
  let pos = 0;
  for (const m of morphs) {
    starts.push(pos);
    pos += [...m.surface].length;
  }
  const lenOf = (a: number, b: number) => (b < morphs.length ? starts[b] : pos) - starts[a];

  let j = 0;
  while (j < morphs.length) {
    const first = morphs[j];
    let match: { n: number; entry: VocabEntry } | null = null;
    if (first.pos !== '記号' && first.pos !== '助詞' && first.pos !== '助動詞') {
      for (let n = Math.min(MAX_JOIN, morphs.length - j); n >= 1 && !match; n--) {
        const head = morphs.slice(j, j + n - 1).map((m) => m.surface).join('');
        const last = morphs[j + n - 1];
        const forms = [head + last.surface];
        if (last.basic && last.basic !== '*' && last.basic !== last.surface) forms.push(head + last.basic);
        for (const f of forms) {
          const e = k.vocab.get(f);
          if (!e) continue;
          if (!hasKanjiChar(f) && (n > 1 || [...f].length < 2)) continue;
          match = { n, entry: e };
          break;
        }
      }
    }
    if (match) {
      let end = j + match.n;
      if (INFLECTING.has(morphs[end - 1].pos)) while (end < morphs.length && isInflectionTail(morphs[end])) end++;
      out.push({ start: starts[j], length: lenOf(j, end), entry: match.entry });
      j = end;
    } else {
      if (hasKanjiChar(first.surface)) out.push({ start: starts[j], length: lenOf(j, j + 1), entry: null, basic: first.basic && first.basic !== '*' ? first.basic : undefined });
      j++;
    }
  }
  return out;
}

/** Fallback segmentation without the tokenizer: greedy WaniKani matches, plus each leftover run of kanji as one word. */
export function segmentWordsGreedy(chars: string[], k: Knowledge): WordSpan[] {
  const matches = matchVocab(chars, k);
  const out: WordSpan[] = [];
  let i = 0;
  for (const m of [...matches, { start: chars.length, length: 0, entry: null }]) {
    while (i < m.start) {
      if (!isKanji(chars[i])) {
        i++;
        continue;
      }
      const s = i;
      while (i < m.start && (isKanji(chars[i]) || chars[i] === ITERATION_MARK)) i++;
      out.push({ start: s, length: i - s, entry: null });
    }
    if (m.entry) out.push({ start: m.start, length: m.length, entry: m.entry });
    i = m.start + m.length;
  }
  return out;
}

function coverageOf(
  chars: string[],
  kinds: Token['kind'][],
  isKnown: (ch: string) => boolean,
  words: WordMatch[],
  wordKnown: (w: WordMatch) => boolean,
): Coverage {
  let kanjiTokens = 0;
  let kanjiKnown = 0;
  let jp = 0;
  let readable = 0;
  const uniq = new Map<string, boolean>();
  const kanjiWords = words.filter((w) => w.hasKanji);
  for (let i = 0; i < chars.length; i++) {
    const kind = kinds[i];
    if (kind === 'other') continue;
    jp++;
    if (kind === 'kana') {
      readable++;
      continue;
    }
    kanjiTokens++;
    const known = isKnown(chars[i]);
    if (known) {
      kanjiKnown++;
      readable++;
    }
    uniq.set(chars[i], known);
  }
  return {
    kanjiTokens,
    kanjiKnown,
    uniqueKanji: uniq.size,
    uniqueKnown: [...uniq.values()].filter(Boolean).length,
    chars: jp,
    charsReadable: readable,
    wordTokens: kanjiWords.length,
    wordKnown: kanjiWords.filter(wordKnown).length,
    wordInWk: kanjiWords.filter((w) => w.entry).length,
  };
}

/**
 * Analyze a text. Pass the tokenizer's morphemes for `text` to get real word segmentation
 * (inflected forms, okurigana); without them a dictionary-only greedy matcher is used.
 */
export function analyze(text: string, k: Knowledge, sc: Scenario, morphs?: Morpheme[] | null): Analysis {
  const chars = [...text];
  // 々 takes the identity of the kanji before it (人々 = 人人).
  const effective = chars.map((c, i) => (c === ITERATION_MARK && i > 0 && isKanji(chars[i - 1]) ? chars[i - 1] : c));
  const kinds: Token['kind'][] = effective.map((c) => (isKanji(c) ? 'kanji' : IGNORED.test(c) ? 'other' : /[\p{Script=Hiragana}\p{Script=Katakana}ー]/u.test(c) ? 'kana' : 'other'));

  const statusCache = new Map<string, KanjiStatus>();
  const statusOf = (c: string) => {
    let s = statusCache.get(c);
    if (!s) statusCache.set(c, (s = kanjiStatusOf(c, k, sc)));
    return s;
  };

  // Morphemes must cover the text exactly, or their offsets would be wrong.
  const tokenized = !!morphs && morphs.reduce((n, m) => n + [...m.surface].length, 0) === chars.length;
  const spans = tokenized ? segmentWords(morphs!, k) : segmentWordsGreedy(effective, k);
  const words: WordMatch[] = spans.map((w) => {
    const surface = chars.slice(w.start, w.start + w.length).join('');
    const xw = k.ext?.words;
    const ext = !!xw && (xw.has(surface) || (!!w.basic && xw.has(w.basic)) || (!!w.entry && xw.has(w.entry.word)));
    return {
      ...w,
      surface,
      hasKanji: effective.slice(w.start, w.start + w.length).some(isKanji),
      known: (!!w.entry && vocabKnown(w.entry, sc)) || ext,
      ext,
    };
  });
  const wordAt = new Int32Array(chars.length).fill(-1);
  words.forEach((w, wi) => {
    for (let j = w.start; j < w.start + w.length; j++) wordAt[j] = wi;
  });

  const tokens: Token[] = chars.map((c, i) => {
    const kind = kinds[i];
    const t: Token = { text: c, kind };
    if (kind === 'kanji') {
      t.entry = k.kanji.get(effective[i]);
      t.status = statusOf(effective[i]);
    }
    if (wordAt[i] >= 0) {
      t.word = wordAt[i];
      const w = words[t.word];
      if (kind === 'kanji' && w.hasKanji && !w.known && (t.status === 'known' || t.status === 'whatif')) t.gap = true;
    }
    return t;
  });

  const current = coverageOf(effective, kinds, (c) => statusOf(c) === 'known', words, (w) => !!w.ext || (!!w.entry && vocabKnown(w.entry, sc, false)));
  const scenario = coverageOf(
    effective,
    kinds,
    (c) => {
      const s = statusOf(c);
      return s === 'known' || s === 'whatif';
    },
    words,
    (w) => !!w.ext || (!!w.entry && vocabKnown(w.entry, sc, true)),
  );

  // Unknown kanji (under the scenario), most frequent first.
  const counts = new Map<string, number>();
  effective.forEach((c, i) => kinds[i] === 'kanji' && counts.set(c, (counts.get(c) ?? 0) + 1));
  const unknown: UnknownKanji[] = [...counts]
    .filter(([c]) => !['known', 'whatif'].includes(statusOf(c)))
    .map(([c, count]) => {
      const e = k.kanji.get(c);
      return { char: c, count, level: e?.level ?? null, status: statusOf(c), meaning: e?.meanings[0] ?? null };
    })
    .sort((a, b) => b.count - a.count || (a.level ?? 99) - (b.level ?? 99));

  // WaniKani vocabulary not known yet, by frequency; words whose kanji you already know first on ties.
  const toLearn = new Map<string, WordToLearn>();
  for (const w of words) {
    if (!w.entry || w.known) continue;
    const prev = toLearn.get(w.entry.word);
    if (prev) prev.count++;
    else {
      const kanjiKnown = [...w.entry.word].filter(isKanji).every((c) => ['known', 'whatif'].includes(statusOf(c)));
      toLearn.set(w.entry.word, { entry: w.entry, count: 1, kanjiKnown });
    }
  }
  const wordsToLearn = [...toLearn.values()].sort(
    (a, b) => b.count - a.count || Number(b.kanjiKnown) - Number(a.kanjiKnown) || a.entry.level - b.entry.level,
  );

  // Level curve: coverage if all kanji ≤ L were known, on top of what's known today.
  const levelHistogram = new Array(k.maxLevel + 1).fill(0);
  const knownNowTokens = new Array(k.maxLevel + 1).fill(0); // known today, by level
  const uniqueByLevel = new Array(k.maxLevel + 1).fill(0);
  const uniqueKnownNowByLevel = new Array(k.maxLevel + 1).fill(0);
  let total = 0;
  let totalUnique = 0;
  for (const [c, n] of counts) {
    const e = k.kanji.get(c);
    const lvl = e?.level ?? 0;
    const knownNow = statusOf(c) === 'known';
    levelHistogram[lvl] += n;
    uniqueByLevel[lvl] += 1;
    if (knownNow) {
      knownNowTokens[lvl] += n;
      uniqueKnownNowByLevel[lvl] += 1;
    }
    total += n;
    totalUnique += 1;
  }
  const knownTotal = knownNowTokens.reduce((a, b) => a + b, 0);
  const knownUniqueTotal = uniqueKnownNowByLevel.reduce((a, b) => a + b, 0);
  const levelCurve: Analysis['levelCurve'] = [];
  let cum = 0;
  let cumKnown = 0;
  let cumU = 0;
  let cumUKnown = 0;
  for (let L = 1; L <= k.maxLevel; L++) {
    cum += levelHistogram[L];
    cumKnown += knownNowTokens[L];
    cumU += uniqueByLevel[L];
    cumUKnown += uniqueKnownNowByLevel[L];
    // Tokens up to L all count; beyond L only those known today.
    const cov = total ? (cum + (knownTotal - cumKnown)) / total : 0;
    const ucov = totalUnique ? (cumU + (knownUniqueTotal - cumUKnown)) / totalUnique : 0;
    levelCurve.push({ level: L, coverage: cov, uniqueCoverage: ucov });
  }

  const statusCounts: Record<KanjiStatus, number> = { known: 0, learning: 0, whatif: 0, later: 0, outside: 0 };
  for (const [c, n] of counts) statusCounts[statusOf(c)] += n;

  return { tokens, words, current, scenario, unknown, wordsToLearn, tokenized, levelCurve, levelHistogram, statusCounts };
}

export const pct = (num: number, den: number) => (den ? (100 * num) / den : 0);
