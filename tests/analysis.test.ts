import { describe, expect, it } from 'vitest';
import { analyze, buildKnowledge, isKanji, matchVocab } from '../src/analysis';
import { cleanAozora } from '../src/samples';
import type { WkData } from '../src/types';

const subj = (id: number, type: string, characters: string, level: number) => ({
  id, type: type as never, characters, level, meanings: [characters + '-m'], readings: [], hidden: false,
});

const data: WkData = {
  user: { username: 't', level: 2, maxLevelGranted: 60 },
  fetchedAt: '',
  subjects: [
    subj(1, 'kanji', '人', 1),
    subj(2, 'kanji', '日', 1),
    subj(3, 'kanji', '本', 2),
    subj(4, 'kanji', '食', 5),
    subj(5, 'kanji', '語', 10),
    subj(10, 'vocabulary', '日本', 2),
    subj(11, 'vocabulary', '日本語', 10),
    subj(12, 'vocabulary', '食べる', 5),
    subj(13, 'vocabulary', '人々', 3),
  ],
  assignments: [
    { subjectId: 1, subjectType: 'kanji', srsStage: 6, startedAt: '', passedAt: '', burnedAt: null },
    { subjectId: 2, subjectType: 'kanji', srsStage: 9, startedAt: '', passedAt: '', burnedAt: '' },
    { subjectId: 3, subjectType: 'kanji', srsStage: 3, startedAt: '', passedAt: null, burnedAt: null },
    { subjectId: 10, subjectType: 'vocabulary', srsStage: 5, startedAt: '', passedAt: '', burnedAt: null },
  ],
};
const k = buildKnowledge(data);

describe('isKanji', () => {
  it('detects kanji but not kana, punctuation or 々', () => {
    expect([...'日あア。々a'].map(isKanji)).toEqual([true, false, false, false, false, false]);
  });
});

describe('analyze', () => {
  it('classifies kanji by SRS stage with guru threshold', () => {
    const a = analyze('人日本食語猫', k, { threshold: 'guru', whatIfLevel: null });
    expect(a.tokens.map((t) => t.status)).toEqual(['known', 'known', 'learning', 'later', 'later', 'outside']);
    expect(a.current.kanjiTokens).toBe(6);
    expect(a.current.kanjiKnown).toBe(2);
  });

  it('apprentice threshold counts started kanji', () => {
    const a = analyze('本', k, { threshold: 'apprentice', whatIfLevel: null });
    expect(a.tokens[0].status).toBe('known');
  });

  it('what-if level counts everything up to that level', () => {
    const a = analyze('人日本食語猫', k, { threshold: 'guru', whatIfLevel: 5 });
    expect(a.tokens.map((t) => t.status)).toEqual(['known', 'known', 'whatif', 'whatif', 'later', 'outside']);
    expect(a.scenario.kanjiKnown).toBe(4);
    expect(a.current.kanjiKnown).toBe(2);
    expect(a.unknown.map((u) => u.char)).toEqual(['語', '猫']);
  });

  it('kana count as readable, punctuation is ignored', () => {
    const a = analyze('人は、猫。', k, { threshold: 'guru', whatIfLevel: null });
    expect(a.current.chars).toBe(3);
    expect(a.current.charsReadable).toBe(2);
  });

  it('々 repeats the previous kanji', () => {
    const a = analyze('人々', k, { threshold: 'guru', whatIfLevel: null });
    expect(a.current.kanjiTokens).toBe(2);
    expect(a.current.kanjiKnown).toBe(2);
  });

  it('level curve is cumulative and reaches WK-only coverage at 60', () => {
    const a = analyze('人日本食語猫', k, { threshold: 'guru', whatIfLevel: null });
    const at = (l: number) => a.levelCurve[l - 1].coverage;
    expect(at(1)).toBeCloseTo(2 / 6);
    expect(at(2)).toBeCloseTo(3 / 6);
    expect(at(5)).toBeCloseTo(4 / 6);
    expect(at(60)).toBeCloseTo(5 / 6);
    expect(a.levelHistogram[0]).toBe(1);
  });
});

describe('matchVocab', () => {
  it('prefers the longest match and handles inflected stems', () => {
    const m = matchVocab([...'日本語を食べた'], k).map((w) => w.entry.word);
    expect(m).toEqual(['日本語', '食べる']);
  });
  it('vocab known flags', () => {
    const a = analyze('日本と日本語', k, { threshold: 'guru', whatIfLevel: null });
    expect(a.words.map((w) => [w.entry?.word, w.known])).toEqual([['日本', true], ['日本語', false]]);
    expect(a.current.wordKnown).toBe(1);
  });
});

describe('cleanAozora', () => {
  it('strips header, ruby and notes', () => {
    const raw = 'タイトル\n作者\n\n-------------------------------------------------------\n説明\n-------------------------------------------------------\n\n　ある日｜丹塗《にぬり》の下人《げにん》※［＃「てへん＋丑」、第4水準2-12-93］だ。\n\n底本：「全集」\n';
    expect(cleanAozora(raw)).toBe('ある日丹塗の下人だ。');
  });
});
