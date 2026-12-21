import { describe, expect, it } from 'vitest';
import { analyze, buildKnowledge } from '../src/analysis';
import { classify, cleanField, extSets, extractEntries, overlap } from '../src/external';
import type { WkData } from '../src/types';

const data: WkData = {
  user: { username: 't', level: 1, maxLevelGranted: 60 },
  fetchedAt: '',
  subjects: [
    { id: 1, type: 'kanji', characters: '人', level: 1, meanings: [], readings: [], hidden: false },
    { id: 2, type: 'kanji', characters: '口', level: 1, meanings: [], readings: [], hidden: false },
    { id: 3, type: 'kanji', characters: '猫', level: 2, meanings: [], readings: [], hidden: false },
    { id: 4, type: 'vocabulary', characters: '人口', level: 2, meanings: [], readings: [], hidden: false },
  ],
  assignments: [{ subjectId: 1, subjectType: 'kanji', srsStage: 6, startedAt: '', passedAt: '', burnedAt: null }],
};

describe('external knowledge', () => {
  it('cleans Anki fields', () => {
    expect(cleanField(' 漢字[かんじ]<br>[sound:x.mp3]')).toBe('漢字');
    expect(cleanField('<b>食べる</b>（たべる）')).toBe('食べる');
  });
  it('extracts entries from lists, TSV, CSV and JSON', () => {
    expect(extractEntries('#separator:tab\n猫\tcat\n犬\tdog\n')).toEqual(['猫', '犬']);
    expect(extractEntries('word,meaning\n"日本",Japan\n学校,school')).toEqual(['日本', '学校']);
    expect(extractEntries('人 口、水\n\nhello')).toEqual(['人', '口', '水']);
    expect(extractEntries(JSON.stringify({ cards_vocabulary_jp_en: [{ vid: 1, spelling: '先生', reading: 'せんせい' }], cards_kanji: [{ character: '先' }] }))).toEqual(['先生', '先']);
    expect(extractEntries('["猫","犬"]')).toEqual(['猫', '犬']);
  });
  it('classifies and builds sets, optionally with kanji inside words', () => {
    expect(classify(['猫', '人口', 'ねこ'])).toEqual({ kanji: ['猫'], words: ['人口', 'ねこ'] });
    const st = { enabled: true, kanjiFromWords: false, sources: [{ id: 'a', name: 'x', kind: 'paste' as const, addedAt: 0, kanji: ['猫'], words: ['人口'] }] };
    expect([...extSets(st)!.kanji]).toEqual(['猫']);
    expect([...extSets({ ...st, kanjiFromWords: true })!.kanji].sort()).toEqual(['人', '口', '猫'].sort());
    expect(extSets({ ...st, enabled: false })).toBeNull();
  });
  it('counts outside knowledge in text coverage', () => {
    const k = buildKnowledge(data);
    const sc = { threshold: 'guru' as const, whatIfLevel: null };
    const before = analyze('猫と人口', k, sc);
    expect(before.current.kanjiKnown).toBe(1);
    expect(before.current.wordKnown).toBe(0);
    k.ext = { kanji: new Set(['猫']), words: new Set(['人口']) };
    const after = analyze('猫と人口', k, sc);
    expect(after.current.kanjiKnown).toBe(2);
    expect(after.current.wordKnown).toBe(1);
    expect(after.wordsToLearn).toHaveLength(0);
  });
  it('lines imported kanji up with WaniKani levels', () => {
    const k = buildKnowledge(data);
    const ov = overlap(k, { kanji: new Set(['口', '猫', '犬']), words: new Set(['人口', '学校']) }, 5);
    expect(ov.byLevel[0]).toMatchObject({ level: 1, wkOnly: 1, extOnly: 1, both: 0, total: 2 });
    expect(ov.coveredThrough).toBe(2);
    expect(ov.notInWk).toEqual(['犬']);
    expect(ov.words).toMatchObject({ total: 2, inWk: 1, knownOnWk: 0 });
  });
});
