// The Help window explains accuracy and leech scores with worked numbers. These tests keep the
// numbers in src/help-view.ts true.
import { describe, expect, it } from 'vitest';
import { itemAccuracy, leechScore } from '../src/progress';
import { stat } from './fixtures';

describe('examples in the Help window', () => {
  it('accuracy: 10 reviews, one wrong meaning and one wrong reading', () => {
    const a = itemAccuracy(stat(1, 'kanji', 10, 1, 10, 1), 'kanji')!;
    expect(a.wk).toBeCloseTo(20 / 22);
    expect(a.review).toBeCloseTo(0.81);
    expect(a.strict).toBeCloseTo(0.8);
  });

  it('leech score: 4 wrong answers at streaks of 2 and 4', () => {
    expect(leechScore(stat(1, 'kanji', 10, 4, 10, 0, 2, 9), 'kanji')).toBeCloseTo(1.41, 2);
    expect(leechScore(stat(1, 'kanji', 10, 4, 10, 0, 4, 9), 'kanji')).toBeCloseTo(0.5);
  });
});
