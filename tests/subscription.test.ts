import { afterEach, describe, expect, it } from 'vitest';
import { analyze, buildKnowledge } from '../src/analysis';
import { levelTicks, limitToSubscription, setLevelLimit, wkName } from '../src/subscription';
import type { Subject, WkData } from '../src/types';
import { stat } from './fixtures';

const kanji = (id: number, characters: string, level: number): Subject => ({ id, type: 'kanji', level, characters, meanings: ['m'], readings: ['r'], hidden: false });
const assigned = (subjectId: number) => ({ subjectId, subjectType: 'kanji' as const, srsStage: 5, startedAt: null, passedAt: null, burnedAt: null });

/** A lapsed subscriber: reached level 4 while subscribed. */
const data = (maxLevelGranted: number): WkData => ({
  user: { username: 'u', level: 4, maxLevelGranted },
  subjects: [kanji(1, '一', 1), kanji(2, '分', 3), kanji(3, '図', 4)],
  assignments: [1, 2, 3].map(assigned),
  reviewStats: [1, 2, 3].map((id) => stat(id, 'kanji', 5, 0, 5, 0)),
  fetchedAt: '',
});

afterEach(() => setLevelLimit(60));

describe('limitToSubscription', () => {
  it('drops everything above the granted level', () => {
    const d = limitToSubscription(data(3));
    expect(d.subjects.map((s) => s.id)).toEqual([1, 2]);
    expect(d.assignments.map((a) => a.subjectId)).toEqual([1, 2]);
    expect(d.reviewStats!.map((s) => s.subjectId)).toEqual([1, 2]);
  });

  it('leaves subscribers alone', () => {
    const d = data(60);
    expect(limitToSubscription(d)).toBe(d);
  });

  it('gives no level or meaning for kanji above it, and ends the level curve there', () => {
    const k = buildKnowledge(limitToSubscription(data(3)));
    const a = analyze('一図', k, { threshold: 'guru', whatIfLevel: 3 });
    expect(a.levelCurve).toHaveLength(3);
    expect(a.unknown).toEqual([{ char: '図', count: 1, level: null, status: 'outside', meaning: null }]);
    expect(buildKnowledge(data(60)).maxLevel).toBe(60);
  });
});

it('names the levels an account has', () => {
  expect(wkName()).toBe('WaniKani');
  expect(levelTicks()).toEqual([1, 10, 20, 30, 40, 50, 60]);
  setLevelLimit(3);
  expect(wkName()).toBe('WaniKani levels 1–3');
  expect(levelTicks()).toEqual([1, 2, 3]);
});
