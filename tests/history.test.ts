import { describe, expect, it } from 'vitest';
import { calendar, dailyHistory, stateAt } from '../src/history';
import { makeSnapshot, mergeSnapshot, snapshotDeltas } from '../src/snapshots';
import { item, stat } from './fixtures';

const d = (s: string) => new Date(s).toISOString();

describe('stateAt', () => {
  const it1 = item({ unlockedAt: d('2026-01-01T10:00'), startedAt: d('2026-01-02T10:00'), passedAt: d('2026-01-06T10:00'), burnedAt: d('2026-07-01T10:00'), stage: 9 });
  it('walks locked → lesson → apprentice → guru → burned', () => {
    expect(stateAt(it1, Date.parse('2025-12-31T00:00'))).toBe('locked');
    expect(stateAt(it1, Date.parse('2026-01-01T12:00'))).toBe('lesson');
    expect(stateAt(it1, Date.parse('2026-01-03T00:00'))).toBe('apprentice');
    expect(stateAt(it1, Date.parse('2026-03-01T00:00'))).toBe('guru');
    expect(stateAt(it1, Date.parse('2026-08-01T00:00'))).toBe('burned');
  });
});

describe('dailyHistory', () => {
  it('counts states at the end of each day and events per day', () => {
    const items = [
      item({ startedAt: d('2026-01-01T10:00'), passedAt: d('2026-01-03T10:00') }),
      item({ startedAt: d('2026-01-01T11:00') }),
      item({ startedAt: d('2026-01-02T09:00'), passedAt: d('2026-01-03T20:00'), burnedAt: d('2026-01-04T08:00') }),
      item({}),
    ];
    const h = dailyHistory(items, Date.parse('2026-01-04T23:00'));
    expect(h.map((p) => p.date)).toEqual(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
    expect(h.map((p) => [p.apprentice, p.guru, p.burned])).toEqual([[2, 0, 0], [3, 0, 0], [1, 2, 0], [1, 1, 1]]);
    expect(h.map((p) => p.lessons)).toEqual([2, 1, 0, 0]);
    expect(h[2].passes).toBe(2);
  });
  it('is empty with no lessons', () => {
    expect(dailyHistory([item({})], Date.now())).toEqual([]);
  });
});

describe('calendar', () => {
  it('lays days out by week and weekday, ending today', () => {
    const now = Date.parse('2026-12-20T12:00'); // a Sunday
    const cells = calendar(new Map([['2026-12-19', 5]]), now, 2);
    expect(cells[0].day).toBe(0);
    expect(cells.at(-1)!.date).toBe('2026-12-20');
    expect(cells.find((c) => c.date === '2026-12-19')).toMatchObject({ value: 5, day: 6, week: 0 });
  });
});

describe('snapshots', () => {
  it('sums answers and queue sizes, and diffs consecutive days', () => {
    const now = Date.parse('2026-12-20T12:00');
    const items = [
      item({ id: 1, type: 'kanji', stage: 3, availableAt: new Date(now - 1000).toISOString(), stat: stat(1, 'kanji', 4, 1, 4, 2) }),
      item({ id: 2, kind: 'radical', stage: 5, availableAt: new Date(now + 3_600_000).toISOString(), stat: stat(2, 'radical', 3, 0, 3, 0) }),
      item({ id: 3, stage: 0 }),
    ];
    const a = makeSnapshot(items, 3, now);
    expect(a).toMatchObject({ date: '2026-12-20', due: 1, due24h: 2, lessons: 1, meaningCorrect: 7, readingCorrect: 4, readingIncorrect: 2, sessions: 7 });
    const b = { ...a, date: '2026-12-22', meaningCorrect: 17, readingCorrect: 10, meaningIncorrect: 3, sessions: 15 };
    const list = mergeSnapshot(mergeSnapshot([], b), a);
    expect(list.map((s) => s.date)).toEqual(['2026-12-20', '2026-12-22']);
    expect(mergeSnapshot(list, { ...a, due: 9 }).length).toBe(2);
    const [delta] = snapshotDeltas(list);
    expect(delta).toMatchObject({ days: 2, reviews: 8, correct: 16, incorrect: 2 });
    expect(delta.accuracy).toBeCloseTo(16 / 18);
  });
});
