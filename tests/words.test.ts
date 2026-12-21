import { describe, expect, it } from 'vitest';
import { analyze, buildKnowledge, segmentWords, segmentWordsGreedy, type Morpheme } from '../src/analysis';
import { buildTokenizer, type Tokenize } from '../src/tokenizer';
import type { WkData } from '../src/types';

const subj = (id: number, type: string, characters: string, level: number) => ({
  id, type: type as never, characters, level, meanings: [characters + '-m'], readings: [], hidden: false,
});
const stage = (subjectId: number, srsStage: number) => ({
  subjectId, subjectType: 'kanji' as const, srsStage, startedAt: '', passedAt: null, burnedAt: null,
});

const data: WkData = {
  user: { username: 't', level: 3, maxLevelGranted: 60 },
  fetchedAt: '',
  subjects: [
    subj(1, 'kanji', '人', 1),
    subj(2, 'kanji', '口', 1),
    subj(3, 'kanji', '一', 1),
    subj(4, 'kanji', '食', 5),
    subj(5, 'kanji', '大', 1),
    subj(6, 'kanji', '下', 1),
    subj(20, 'vocabulary', '人口', 4),
    subj(21, 'vocabulary', '一人', 1),
    subj(22, 'vocabulary', '食べる', 5),
    subj(23, 'vocabulary', '大きい', 2),
    subj(24, 'vocabulary', '人', 1),
    subj(25, 'vocabulary', '勉強する', 20),
    subj(26, 'vocabulary', '勉強', 20),
    subj(30, 'kana_vocabulary', 'ちょっと', 3),
    subj(31, 'kana_vocabulary', 'から', 3),
    subj(32, 'kana_vocabulary', 'ね', 3),
  ],
  assignments: [stage(1, 6), stage(2, 6), stage(3, 6), stage(5, 6), stage(21, 5), stage(23, 5), stage(30, 5), stage(24, 2)],
};
const k = buildKnowledge(data);
const guru = { threshold: 'guru' as const, whatIfLevel: null };

/** Morphemes from "surface/basic/pos/detail" strings (basic defaults to surface). */
const M = (...xs: string[]): Morpheme[] =>
  xs.map((x) => {
    const [surface, basic, pos = '名詞', posDetail = '一般'] = x.split('/');
    return { surface, basic: basic || surface, pos, posDetail };
  });
const words = (ms: Morpheme[]) => {
  const text = ms.map((m) => m.surface).join('');
  return segmentWords(ms, k).map((w) => [[...text].slice(w.start, w.start + w.length).join(''), w.entry?.word ?? null]);
};

describe('segmentWords', () => {
  it('matches an inflected verb by dictionary form and keeps its whole ending', () => {
    const ms = M('食べ/食べる/動詞/自立', 'られ/られる/動詞/接尾', 'なかっ/ない/助動詞/*', 'た//助動詞/*', '。//記号/句点');
    expect(words(ms)).toEqual([['食べられなかった', '食べる']]);
  });

  it('includes okurigana of an inflected adjective', () => {
    const ms = M('大きかっ/大きい/形容詞/自立', 'た//助動詞/*');
    expect(words(ms)).toEqual([['大きかった', '大きい']]);
  });

  it('joins morphemes into longer vocabulary, including する verbs', () => {
    expect(words(M('一//名詞/数', '人//名詞/接尾', 'の//助詞/連体化'))).toEqual([['一人', '一人']]);
    const ms = M('勉強//名詞/サ変接続', 'し/する/動詞/自立', 'て//助詞/接続助詞', 'い/いる/動詞/非自立', 'まし/ます/助動詞/*', 'た//助動詞/*');
    expect(words(ms)).toEqual([['勉強していました', '勉強する']]);
  });

  it('does not take endings after a noun', () => {
    expect(words(M('人口', 'だ//助動詞/*'))).toEqual([['人口', '人口']]);
  });

  it('matches kana-only vocabulary only as a whole content morpheme of 2+ characters', () => {
    const ms = M('ちょっと//副詞/助詞類接続', 'から//助詞/格助詞', 'ね//助詞/終助詞');
    expect(words(ms)).toEqual([['ちょっと', 'ちょっと']]);
  });

  it('keeps unmatched words with kanji as words outside WaniKani', () => {
    expect(words(M('下人', 'が//助詞/格助詞'))).toEqual([['下人', null]]);
  });
});

describe('segmentWordsGreedy (no tokenizer)', () => {
  it('adds leftover kanji runs as words', () => {
    const w = segmentWordsGreedy([...'下人と人口'], k).map((x) => [x.start, x.length, x.entry?.word ?? null]);
    expect(w).toEqual([[0, 1, null], [1, 1, '人'], [3, 2, '人口']]);
  });
});

describe('analyze with morphemes', () => {
  const ms = M('人口', 'は//助詞/係助詞', '一//名詞/数', '人//名詞/接尾', 'で/だ/助動詞/*', 'ちょっと//副詞/助詞類接続', '大きい/大きい/形容詞/自立', '。//記号/句点');
  const text = ms.map((m) => m.surface).join('');

  it('counts word coverage over words with kanji', () => {
    const a = analyze(text, k, guru, ms);
    expect(a.tokenized).toBe(true);
    // Words with kanji: 人口 (not known), 一人 (known), 大きい (known). ちょっと has no kanji.
    expect(a.current.wordTokens).toBe(3);
    expect(a.current.wordKnown).toBe(2);
    expect(a.current.wordInWk).toBe(3);
    expect(a.words.find((w) => w.surface === 'ちょっと')?.known).toBe(true);
  });

  it('flags known kanji inside a word that is not known', () => {
    const a = analyze(text, k, guru, ms);
    expect(a.tokens.filter((t) => t.gap).map((t) => t.text)).toEqual(['人', '口']);
    expect(a.wordsToLearn.map((w) => [w.entry.word, w.kanjiKnown])).toEqual([['人口', true]]);
  });

  it('follows the what-if level and the known-SRS threshold', () => {
    const whatIf = analyze(text, k, { threshold: 'guru', whatIfLevel: 4 }, ms);
    expect(whatIf.scenario.wordKnown).toBe(3);
    expect(whatIf.current.wordKnown).toBe(2);
    expect(whatIf.tokens.some((t) => t.gap)).toBe(false);
    const burned = analyze(text, k, { threshold: 'burned', whatIfLevel: null }, ms);
    expect(burned.current.wordKnown).toBe(0);
  });

  it('falls back to dictionary matching when morphemes do not cover the text', () => {
    const a = analyze(text + 'x', k, guru, ms);
    expect(a.tokenized).toBe(false);
  });
});

// The real tokenizer, with the IPADIC dictionary shipped in node_modules/kuromoji.
describe('kuromoji tokenizer', async () => {
  const fs: { readFile(p: URL): Promise<Uint8Array> } = await import('node:fs/promises' as string);
  const dir = new URL('../node_modules/kuromoji/dict/', import.meta.url);
  let tokenize: Tokenize;
  it('loads the dictionary', async () => {
    tokenize = await buildTokenizer(async (f) => {
      const b = await fs.readFile(new URL(f, dir));
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    });
  }, 60_000);

  it('covers the text exactly, newlines included', () => {
    const text = 'ある日の暮方の事である。\n一人の下人が、羅生門の下で雨やみを待っていた。';
    expect(tokenize(text).map((m) => m.surface).join('')).toBe(text);
  });

  it('matches inflected WaniKani vocabulary in real sentences', () => {
    const text = '一人で食べられなかった。大きかったので、ちょっと勉強していました。';
    const a = analyze(text, k, guru, tokenize(text));
    expect(a.tokenized).toBe(true);
    expect(a.words.filter((w) => w.entry).map((w) => [w.surface, w.entry!.word])).toEqual([
      ['一人', '一人'],
      ['食べられなかった', '食べる'],
      ['大きかった', '大きい'],
      ['ちょっと', 'ちょっと'],
      ['勉強していました', '勉強する'],
    ]);
  });
});
