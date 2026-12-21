import { describe, expect, it } from 'vitest';
import { accuracyByLevel, accuracyByType, buildItems, levelRows, stageCounts, worstItems, freqAnalysis } from '../src/progress';
import { buildKnowledge } from '../src/analysis';
import type { ReviewStat, WkData } from '../src/types';

const subj = (id: number, type: string, characters: string | null, level: number, image?: string) => ({
  id, type: type as never, characters, level, meanings: [`m${id}`], readings: [], hidden: false, ...(image ? { image } : {}),
});
const stat = (subjectId: number, type: string, mc: number, mi: number, ms: number): ReviewStat => ({
  subjectId, subjectType: type as never, meaningCorrect: mc, meaningIncorrect: mi, readingCorrect: mc, readingIncorrect: 0,
  meaningStreak: ms, readingStreak: ms, meaningMaxStreak: ms, readingMaxStreak: ms, percentageCorrect: 0, updatedAt: '2026-12-01T00:00:00Z',
});

const data: WkData = {
  user: { username: 't', level: 1, maxLevelGranted: 60 },
  fetchedAt: '',
  subjects: [
    subj(1, 'radical', '一', 1),
    subj(2, 'radical', null, 1, 'https://files.wanikani.com/x'),
    subj(3, 'radical', null, 1), // image-less: nothing to draw, skipped
    subj(10, 'kanji', '一', 1),
    subj(20, 'vocabulary', '一つ', 1),
  ],
  assignments: [
    { subjectId: 1, subjectType: 'radical', srsStage: 5, startedAt: '', passedAt: '', burnedAt: null },
    { subjectId: 2, subjectType: 'radical', srsStage: 2, startedAt: '', passedAt: null, burnedAt: null },
  ],
  reviewStats: [stat(1, 'radical', 6, 2, 1), stat(2, 'radical', 3, 0, 3)],
};
const items = buildItems(data);

describe('radicals in the Progress tab', () => {
  it('includes radicals first in a level, image radicals with their image', () => {
    expect(items.map((i) => [i.kind, i.id])).toEqual([['radical', 1], ['radical', 2], ['kanji', 10], ['vocab', 20]]);
    expect(items[1].chars).toBe('');
    expect(items[1].image).toBe('https://files.wanikani.com/x');
  });

  it('counts and groups radicals separately', () => {
    expect(stageCounts(items, 'radical')[6]).toBe(1);
    const [row] = levelRows(items);
    expect(row.radical.length).toBe(2);
    expect(row.radicalPassed).toBe(1);
    expect(row.kanji.length).toBe(1);
  });

  it('scores radicals on meaning only, even though the API mirrors meaning into reading', () => {
    const t = accuracyByType(items);
    expect(t.radical.meaning.correct).toBe(9);
    expect(t.radical.reading.items).toBe(0);
    expect(t.radical.all.correct).toBe(9); // mirrored reading answers are not counted twice
    expect(accuracyByLevel(items)[1].radical.items).toBe(2);
    const w = worstItems(items, 'leech', 10, 'radical');
    expect(w.map((r) => r.item.id)).toEqual([1]);
    expect(w[0].readingAcc).toBeNull();
    expect(w[0].leech).toBe(2);
    expect(w[0].accuracy).toBe(0.75);
    expect(w[0].incorrect).toBe(2);
  });

  it('keeps radicals out of kanji frequency and text coverage', () => {
    const f = freqAnalysis({ id: 'x', label: 'x', documents: 1, total: 10, chars: '一', counts: [10] }, items, 5);
    expect(f.ranks[0].item?.kind).toBe('kanji');
    const k = buildKnowledge(data);
    expect(k.kanji.get('一')?.level).toBe(1);
    expect(k.kanji.size).toBe(1);
  });
});
