import { describe, expect, it } from 'vitest';
import {
  accuracy,
  accuracyByStage,
  accuracyByType,
  accuracyHistogram,
  buildItems,
  freqAnalysis,
  hourMatrix,
  lastReviewCorrect,
  leechScore,
  levelRows,
  overview,
  stageCounts,
  worstItems,
} from '../src/progress';
import { FREQ_CORPORA, type FreqCorpus } from '../src/freq-data';
import type { ReviewStat, WkData } from '../src/types';

const subj = (id: number, type: string, characters: string, level: number) => ({
  id, type: type as never, characters, level, meanings: [characters + '-m'], readings: [characters + '-r'], hidden: false,
});
const asg = (subjectId: number, srsStage: number, availableAt: string | null = null) => ({
  subjectId, subjectType: 'kanji' as const, srsStage, startedAt: '', passedAt: null, burnedAt: null, availableAt,
});
const stat = (subjectId: number, type: string, mc: number, mi: number, rc: number, ri: number, ms: number, rs: number, updatedAt = '2026-12-01T09:30:00Z'): ReviewStat => ({
  subjectId, subjectType: type as never, meaningCorrect: mc, meaningIncorrect: mi, readingCorrect: rc, readingIncorrect: ri,
  meaningStreak: ms, readingStreak: rs, meaningMaxStreak: ms, readingMaxStreak: rs, percentageCorrect: 0, updatedAt,
});

const data: WkData = {
  user: { username: 't', level: 2, maxLevelGranted: 60 },
  fetchedAt: '',
  subjects: [
    subj(1, 'kanji', '人', 1),
    subj(2, 'kanji', '日', 1),
    subj(3, 'kanji', '本', 2),
    subj(4, 'kanji', '語', 3),
    subj(10, 'vocabulary', '日本', 2),
    subj(11, 'kana_vocabulary', 'する', 1),
    { ...subj(12, 'vocabulary', '隠', 1), hidden: true },
  ],
  assignments: [asg(1, 6), asg(2, 9), asg(3, 2, '2026-12-20T10:00:00Z'), asg(10, 0), asg(11, 4)],
  reviewStats: [
    stat(1, 'kanji', 9, 1, 8, 2, 5, 4),
    stat(2, 'kanji', 10, 0, 10, 0, 10, 10, '2026-12-02T21:10:00Z'),
    stat(3, 'kanji', 2, 3, 1, 4, 0, 1, '2026-12-03T21:45:00Z'),
    stat(11, 'kana_vocabulary', 4, 1, 0, 0, 3, 0),
  ],
};
const items = buildItems(data);

describe('buildItems', () => {
  it('joins assignments and stats, skips hidden subjects, orders by level then kanji first', () => {
    expect(items.map((i) => i.chars)).toEqual(['人', '日', 'する', '本', '日本', '語']);
    expect(items.find((i) => i.chars === '語')!.stage).toBeNull();
    expect(items.find((i) => i.chars === '本')!.availableAt).toBe('2026-12-20T10:00:00Z');
    expect(items.find((i) => i.chars === 'する')!.kind).toBe('vocab');
  });

  it('treats stage-0 assignments that are not unlocked yet as locked', () => {
    const d = { ...data, assignments: [{ ...asg(4, 0), unlockedAt: null }, { ...asg(1, 0), unlockedAt: '2026-12-01T00:00:00Z' }] };
    const its = buildItems(d);
    expect(its.find((i) => i.chars === '語')!.stage).toBeNull();
    expect(its.find((i) => i.chars === '人')!.stage).toBe(0);
  });

  it('works without review statistics', () => {
    const { reviewStats: _omit, ...rest } = data;
    expect(buildItems(rest).every((i) => i.stat === null)).toBe(true);
  });
});

describe('stage counts and level rows', () => {
  it('counts locked, lesson and SRS stages by index', () => {
    const k = stageCounts(items, 'kanji');
    expect(k[0]).toBe(1); // 語 locked
    expect(k[3]).toBe(1); // 本 Apprentice II
    expect(k[7]).toBe(1); // 人 Guru II
    expect(k[10]).toBe(1); // 日 Burned
    expect(stageCounts(items, 'vocab')[1]).toBe(1); // 日本 in lessons
    expect(stageCounts(items).reduce((a, b) => a + b, 0)).toBe(items.length);
  });

  it('groups by level with guru-or-above counts', () => {
    const rows = levelRows(items);
    expect(rows.map((r) => r.level)).toEqual([1, 2, 3]);
    expect(rows[0].kanjiPassed).toBe(2);
    expect(rows[0].vocab.map((v) => v.chars)).toEqual(['する']);
    expect(rows[1].kanjiPassed).toBe(0);
  });
});

describe('accuracy', () => {
  it('sums meaning and reading answers; kana vocab has no reading part', () => {
    const o = overview(items);
    expect(o.all.correct).toBe(9 + 8 + 20 + 3 + 4);
    expect(o.all.incorrect).toBe(1 + 2 + 0 + 7 + 1);
    expect(o.reading.items).toBe(3);
    expect(o.meaning.items).toBe(4);
    expect(o.reviewedItems).toBe(4);
  });

  it('breaks down by type and by current stage', () => {
    const t = accuracyByType(items);
    expect(accuracy(t.kanji.meaning)).toBeCloseTo(21 / 25);
    expect(t.kana_vocabulary.reading.items).toBe(0);
    const s = accuracyByStage(items);
    expect(accuracy(s[9])).toBe(1);
    expect(s[2].incorrect).toBe(7);
    expect(accuracy(s[1])).toBeNull();
  });

  it('bins lifetime accuracy', () => {
    const h = accuracyHistogram(items);
    expect(h[19]).toBe(1); // 日 at 100%
    expect(h.reduce((a, b) => a + b, 0)).toBe(4);
  });
});

describe('leeches and worst items', () => {
  it('scores misses against the current streak', () => {
    expect(leechScore(data.reviewStats![2], 'kanji')).toBe(4); // reading: 4 misses / 1^1.5
    expect(leechScore(data.reviewStats![1], 'kanji')).toBe(0);
    expect(leechScore(stat(9, 'kanji', 0, 8, 0, 0, 4, 1), 'kanji')).toBeCloseTo(1);
  });

  it('ignores the reading streak for kana vocabulary', () => {
    expect(lastReviewCorrect(data.reviewStats![3], 'kana_vocabulary')).toBe(true);
    expect(lastReviewCorrect(data.reviewStats![2], 'kanji')).toBe(false);
  });

  it('sorts worst items and drops never-missed ones', () => {
    const w = worstItems(items, 'leech');
    expect(w[0].item.chars).toBe('本');
    expect(w.some((r) => r.item.chars === '日')).toBe(false);
    expect(worstItems(items, 'accuracy')[0].item.chars).toBe('本');
    expect(worstItems(items, 'leech', 10, 'vocab').map((r) => r.item.chars)).toEqual(['する']);
  });
});

describe('hourMatrix', () => {
  it('places latest reviews by weekday and hour and tracks correctness', () => {
    const utc = (iso: string): [number, number] => {
      const d = new Date(iso);
      return [d.getUTCDay(), d.getUTCHours()];
    };
    const m = hourMatrix(items, utc);
    expect(m.total).toBe(4);
    expect(m.byHour[9]).toEqual({ n: 2, correct: 2 }); // 人 and する, both on streaks
    expect(m.byHour[21]).toEqual({ n: 2, correct: 1 }); // 日 right, 本 missed
    expect(m.counts[new Date('2026-12-03T21:45:00Z').getUTCDay()][21]).toBe(1);
    expect(m.correct.flat().reduce((a, b) => a + b, 0)).toBe(3);
  });
});

describe('freqAnalysis', () => {
  const corpus: FreqCorpus = { id: 'x', label: 'X', documents: 1, total: 100, chars: '日人本猫語', counts: [40, 30, 15, 10, 5] };

  it('measures running-text coverage of known, started and all WaniKani kanji', () => {
    const f = freqAnalysis(corpus, items, 5);
    expect(f.knownCoverage).toBeCloseTo(0.7);
    expect(f.startedCoverage).toBeCloseTo(0.85);
    expect(f.wkCoverage).toBeCloseTo(0.9);
    expect(f.ranks[3].item).toBeNull();
    expect(f.knownMedianRank).toBe(1.5);
    expect(f.nextUseful.map((r) => r.char)).toEqual(['本', '猫', '語']);
  });

  it('accumulates coverage by level with median ranks', () => {
    const f = freqAnalysis(corpus, items, 5, 3);
    expect(f.levels.map((l) => +l.gain.toFixed(2))).toEqual([0.7, 0.15, 0.05]);
    expect(f.levels[2].cumulative).toBeCloseTo(0.9);
    expect(f.levels[0].medianRank).toBe(1.5);
    expect(f.curve.at(-1)).toEqual({ rank: 5, all: 1, known: 0.7 });
  });

  it('bundled corpora are rank-ordered kanji with matching counts', () => {
    expect(FREQ_CORPORA.map((c) => c.id)).toEqual(['news', 'wikipedia', 'aozora']);
    for (const c of FREQ_CORPORA) {
      const chars = [...c.chars];
      expect(chars.length).toBe(c.counts.length);
      expect(new Set(chars).size).toBe(chars.length);
      expect(c.counts.every((n, i) => i === 0 || n <= c.counts[i - 1])).toBe(true);
      expect(c.counts.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(c.total);
    }
  });
});

import { groupAccuracy, itemAccuracy } from '../src/progress';
describe('stricter accuracy', () => {
  it('counts reviews, per-review and strict accuracy', () => {
    // 10 reviews; 2 meaning misses, 3 reading misses
    const a = itemAccuracy(stat(1, 'kanji', 10, 2, 10, 3, 1, 1), 'kanji')!;
    expect(a.sessions).toBe(10);
    expect(a.wk).toBeCloseTo(20 / 25);
    expect(a.review).toBeCloseTo(0.8 * 0.7);
    expect(a.strict).toBeCloseTo(0.5);
    // repeated misses can't push a review below zero
    expect(itemAccuracy(stat(1, 'kanji', 2, 9, 2, 0, 1, 1), 'kanji')!.strict).toBe(0);
    // radicals: meaning only, mirrored reading counts ignored
    const r = itemAccuracy(stat(2, 'radical', 4, 1, 4, 1, 1, 1), 'radical')!;
    expect(r.review).toBeCloseTo(0.75);
    expect(r.strict).toBeCloseTo(0.75);
    expect(r.readingFirstTry).toBeNull();
    expect(itemAccuracy(stat(3, 'kanji', 0, 0, 0, 0, 0, 0), 'kanji')).toBeNull();
  });
  it('weights groups by review count', () => {
    const items = buildItems(data);
    const g = groupAccuracy(items, 'strict');
    expect(g.items).toBe(4);
    expect(g.value).toBeGreaterThan(0);
    expect(g.value!).toBeLessThan(groupAccuracy(items, 'wk').value!);
  });
});
