// Pure helpers for the relationship explorer: which reading of a kanji each vocabulary word uses
// (with rendaku and small-tsu changes), Keisei phonetic families, and an item's neighbourhood.
import { KEISEI_KANJI, KEISEI_PHONETIC } from './keisei-data';
import type { Item } from './progress';

const DAKUTEN: Record<string, string> = {
  か: 'が', き: 'ぎ', く: 'ぐ', け: 'げ', こ: 'ご', さ: 'ざ', し: 'じ', す: 'ず', せ: 'ぜ', そ: 'ぞ',
  た: 'だ', ち: 'ぢ', つ: 'づ', て: 'で', と: 'ど', は: 'ば', ひ: 'び', ふ: 'ぶ', へ: 'べ', ほ: 'ぼ',
};
const HANDAKUTEN: Record<string, string> = { は: 'ぱ', ひ: 'ぴ', ふ: 'ぷ', へ: 'ぺ', ほ: 'ぽ' };

/** Katakana to hiragana, so on'yomi written either way compare equal. */
export const toHiragana = (s: string) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

export interface Variant {
  text: string;
  /** How the sound changed in the word. */
  change: 'none' | 'rendaku' | 'handakuten' | 'gemination' | 'both';
}

/** A reading and the forms it takes inside words: voiced first mora (rendaku), small っ for a final つ/ち/く/き. */
export function readingVariants(reading: string): Variant[] {
  const r = toHiragana(reading.replace(/[.\-〜~]/g, ''));
  const out: Variant[] = [{ text: r, change: 'none' }];
  const first = r[0];
  const voiced = DAKUTEN[first] ? DAKUTEN[first] + r.slice(1) : null;
  const semi = HANDAKUTEN[first] ? HANDAKUTEN[first] + r.slice(1) : null;
  if (voiced) out.push({ text: voiced, change: 'rendaku' });
  if (semi) out.push({ text: semi, change: 'handakuten' });
  if (r.length >= 2 && 'つちくき'.includes(r.at(-1)!)) {
    const gem = r.slice(0, -1) + 'っ';
    out.push({ text: gem, change: 'gemination' });
    if (voiced) out.push({ text: voiced.slice(0, -1) + 'っ', change: 'both' });
    if (semi) out.push({ text: semi.slice(0, -1) + 'っ', change: 'both' });
  }
  return out;
}

export interface ReadingUse {
  reading: string;
  kind: 'onyomi' | 'kunyomi';
  words: { item: Item; change: Variant['change'] }[];
}

/**
 * Sort the vocabulary that uses a kanji by which of its readings the word uses. The kanji's
 * position in the word decides where to look (start, end or anywhere); the longest reading that
 * fits wins. Words that match none go to `exceptions` (jukujikun, irregular readings).
 */
export function readingGroups(kanji: Item, vocab: Item[]): { groups: ReadingUse[]; exceptions: Item[] } {
  const groups: ReadingUse[] = [
    ...kanji.onyomi.map((r) => ({ reading: r, kind: 'onyomi' as const, words: [] })),
    ...kanji.kunyomi.map((r) => ({ reading: r, kind: 'kunyomi' as const, words: [] })),
  ];
  const exceptions: Item[] = [];
  const ch = kanji.chars;
  for (const w of vocab) {
    const reading = toHiragana(w.readings[0] ?? w.reading ?? '');
    const chars = [...w.chars];
    const pos = chars.indexOf(ch);
    const atStart = pos === 0;
    const atEnd = pos === chars.length - 1;
    let best: { g: ReadingUse; change: Variant['change']; len: number } | null = null;
    for (const g of groups) {
      for (const v of readingVariants(g.reading)) {
        if (!v.text) continue;
        const fits = atStart ? reading.startsWith(v.text) : atEnd && chars.length > 1 ? reading.endsWith(v.text) || reading.includes(v.text) : reading.includes(v.text);
        // Rendaku and gemination don't happen at the very start of a word.
        if (!fits || (atStart && (v.change === 'rendaku' || v.change === 'handakuten' || v.change === 'both'))) continue;
        const score = v.text.length * 2 + (v.change === 'none' ? 1 : 0);
        if (!best || score > best.len) best = { g, change: v.change, len: score };
      }
    }
    if (best) best.g.words.push({ item: w, change: best.change });
    else exceptions.push(w);
  }
  return { groups, exceptions };
}

export interface PhoneticFamily {
  /** The phonetic component and its readings. */
  mark: string;
  readings: string[];
  /** Kanji that carry the sound component and share (some of) its sound. */
  members: string[];
  /** Kanji that contain the component but are read differently. */
  outliers: string[];
  /** This kanji's own role: 'phonetic' (it has a phonetic component) or 'mark' (it is one). */
  role: 'phonetic' | 'mark';
  type: string;
  semantic: string;
}

/** The Keisei phonetic family of a kanji: its sound component's compounds, or its own if it is a mark. */
export function phoneticFamily(ch: string): PhoneticFamily | null {
  const k = KEISEI_KANJI[ch];
  const asMark = KEISEI_PHONETIC[ch];
  const mark = k && k[1] && KEISEI_PHONETIC[k[1]] ? k[1] : asMark ? ch : null;
  if (!mark) return null;
  const p = KEISEI_PHONETIC[mark];
  return {
    mark,
    readings: p[0] ? p[0].split('、') : [],
    members: [...p[1]],
    outliers: [...p[2]],
    role: mark === ch ? 'mark' : 'phonetic',
    type: k?.[0] ?? '',
    semantic: k?.[2] ?? '',
  };
}

/** Keisei's classification of a kanji, in words. */
export const KEISEI_TYPE: Record<string, string> = {
  comp_phonetic: 'semantic-phonetic compound (形声)',
  comp_indicative: 'compound indicative (会意)',
  hieroglyph: 'pictograph (象形)',
  indicative: 'indicative (指事)',
  rebus: 'rebus (仮借)',
  derivative: 'derivative (転注)',
  kokuji: 'Japanese-made kanji (国字)',
  shinjitai: 'simplified form (新字体)',
  unprocessed: 'not yet classified',
  unknown: 'origin unclear',
};
