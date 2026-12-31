import { describe, expect, it } from 'vitest';
import { groupStats, groupsFor, kanjiFacts, kanjiMeaning, kanjiMeta } from '../src/kanji-grids';
import { item } from './fixtures';

describe('kanji metadata', () => {
  it('decodes JLPT, grade, strokes and frequency', () => {
    const one = kanjiMeta().get('一')!;
    expect(one).toMatchObject({ jlpt: 5, grade: 1, strokes: 1 });
    expect(one.freq).toBeGreaterThan(0);
  });
  it('gives KANJIDIC2 meanings, for common and rare kanji', () => {
    expect(kanjiMeta().get('机')!.meaning).toBe('Desk; Table');
    expect(kanjiMeaning('机')).toBe('Desk; Table');
    // 鰻 has no JLPT level, grade or frequency rank, so it comes from the rare-kanji list.
    expect(kanjiMeta().has('鰻')).toBe(false);
    expect(kanjiMeaning('鰻')).toBe('Eel');
    expect(kanjiMeaning('a')).toBeNull();
  });
  it('formats the tooltip facts line', () => {
    expect(kanjiFacts(kanjiMeta().get('机')!)).toBe('JLPT N2 · grade 6 · 6 strokes · newspaper rank #1671');
    expect(kanjiFacts({ char: 'x', jlpt: 0, grade: 9, strokes: 0, freq: 0, meaning: '' })).toBe('Jinmeiyo');
  });
  it('has the usual JLPT and Joyo group sizes', () => {
    const jlpt = groupsFor('jlpt');
    expect(jlpt.map((g) => g.key)).toEqual(['N5', 'N4', 'N3', 'N2', 'N1']);
    expect(jlpt[0].chars.length).toBe(79);
    expect(jlpt.reduce((a, g) => a + g.chars.length, 0)).toBeGreaterThan(2100);
    const grades = groupsFor('grade');
    // Kyoiku 1,026 plus secondary 1,110-ish: the 2,136 Joyo kanji (KANJIDIC2 lists 2,136 with grades 1–8)
    expect(grades.slice(0, 7).reduce((a, g) => a + g.chars.length, 0)).toBeGreaterThanOrEqual(2136);
    const freq = groupsFor('freq');
    expect(freq[0].chars.length).toBe(500);
  });
});

describe('groupStats', () => {
  it('splits known, in progress, not started and not on WaniKani', () => {
    const map = new Map([
      ['一', item({ chars: '一', level: 1, stage: 6 })],
      ['二', item({ chars: '二', level: 1, stage: 2 })],
      ['三', item({ chars: '三', level: 3, stage: null })],
    ]);
    const s = groupStats(['一', '二', '三', '鬱'], map, 5, 5);
    expect(s).toMatchObject({ total: 4, inWk: 3, known: 1, learning: 1, notStarted: 1, notInWk: 1, lastLevel: 3 });
    expect(s.byLevel[1]).toBe(0.5);
    expect(s.byLevel[3]).toBe(0.75);
    expect(s.stages[7]).toBe(1);
  });
});
