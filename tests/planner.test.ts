import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SRS,
  fastestLevelDays,
  forecast,
  latestSpan,
  levelSpans,
  levelUpPlan,
  pathToGuru,
  projections,
  rng,
  simulate,
  srsSystems,
} from '../src/planner';
import { item } from './fixtures';

const H = 3_600_000;
const NOW = Date.UTC(2026, 11, 20, 10, 0, 0); // on the hour
const systems = srsSystems({});
const sys = DEFAULT_SRS[0];

describe('pathToGuru', () => {
  it('walks apprentice intervals to Guru from a lesson', () => {
    const steps = pathToGuru(0, NOW, NOW, sys);
    expect(steps.map((s) => s.stage)).toEqual([1, 2, 3, 4, 5]);
    expect(steps[0].at).toBe(NOW);
    // 4 + 8 + 23 + 47 hours after the lesson
    expect(steps[4].at - NOW).toBe(82 * H);
  });
  it('starts from the next review time and adds slack per review', () => {
    const steps = pathToGuru(3, NOW + 5 * H, NOW, sys, 2 * H);
    expect(steps.map((s) => s.stage)).toEqual([4, 5]);
    expect(steps[0].at).toBe(NOW + 7 * H);
    expect(steps[1].at).toBe(NOW + 7 * H + 47 * H + 2 * H);
  });
  it('treats overdue reviews as doable now', () => {
    expect(pathToGuru(4, NOW - 10 * H, NOW, sys)[0].at).toBe(NOW);
  });
});

describe('levelUpPlan', () => {
  const rad = item({ id: 1, kind: 'radical', level: 5, stage: 2, availableAt: new Date(NOW + 2 * H).toISOString(), amalgamationIds: [10] });
  const oldRad = item({ id: 2, kind: 'radical', level: 4, stage: 6, passedAt: '2026-11-01T00:00:00Z' });
  const kanji = [
    // passed already
    ...Array.from({ length: 7 }, (_, i) => item({ id: 20 + i, level: 5, stage: 5, passedAt: '2026-12-10T00:00:00Z' })),
    item({ id: 10, level: 5, stage: null, componentIds: [1] }), // locked behind the level's radical
    item({ id: 11, level: 5, stage: 4, availableAt: new Date(NOW + 1 * H).toISOString(), componentIds: [2] }),
    item({ id: 12, level: 5, stage: 0, unlockedAt: '2026-12-19T00:00:00Z', componentIds: [2] }),
  ];
  const items = [rad, oldRad, ...kanji];
  const plan = levelUpPlan(items, 5, NOW, systems);

  it('counts the 90% rule and spare kanji', () => {
    expect(plan.total).toBe(10);
    expect(plan.needed).toBe(9);
    expect(plan.passed).toBe(7);
    expect(plan.spare).toBe(1);
  });
  it('sorts open kanji by earliest Guru and picks the bottleneck', () => {
    const open = plan.kanji.filter((k) => !k.passed).map((k) => k.item.id);
    expect(open).toEqual([11, 12, 10]);
    // two more needed: 11 (one review) and 12 (lesson now) → bottleneck is 12
    expect(plan.bottleneck?.item.id).toBe(12);
    expect(plan.levelUpAt).toBe(NOW + 82 * H);
    expect([...plan.critical].sort()).toEqual([11, 12]);
  });
  it('chains a locked kanji behind its radical', () => {
    const locked = plan.kanji.find((k) => k.item.id === 10)!;
    expect(locked.waitingOn.map((w) => w.id)).toEqual([1]);
    const radNode = plan.radicals.find((r) => r.item.id === 1)!;
    expect(locked.unlockAt).toBe(radNode.guruAt);
    expect(locked.guruAt).toBe(radNode.guruAt + 82 * H);
  });
  it('reports now when enough kanji have passed', () => {
    const done = levelUpPlan(kanji.map((k) => ({ ...k, stage: 5, passedAt: 'x' })), 5, NOW, systems);
    expect(done.levelUpAt).toBe(NOW);
    expect(done.bottleneck).toBeNull();
  });
});

describe('level history and projections', () => {
  const progs = [
    { level: 1, unlockedAt: '2026-11-01T00:00:00Z', startedAt: null, passedAt: '2026-11-05T00:00:00Z', completedAt: null, abandonedAt: null },
    { level: 2, unlockedAt: '2026-11-05T00:00:00Z', startedAt: null, passedAt: null, completedAt: null, abandonedAt: '2026-11-06T00:00:00Z' },
    { level: 2, unlockedAt: '2026-11-07T00:00:00Z', startedAt: null, passedAt: '2026-11-17T00:00:00Z', completedAt: null, abandonedAt: null },
    { level: 3, unlockedAt: '2026-11-17T00:00:00Z', startedAt: null, passedAt: null, completedAt: null, abandonedAt: null },
  ];
  it('drops abandoned passes and marks the current level', () => {
    const spans = levelSpans(progs, 3, Date.parse('2026-11-20T00:00:00Z'));
    expect(spans.map((s) => [s.level, Math.round(s.days), s.current])).toEqual([[1, 4, false], [2, 10, false], [3, 3, true]]);
  });
  it('splits runs at resets and drops levels a reset cut short', () => {
    const p2 = [
      { level: 1, unlockedAt: '2025-01-01T00:00:00Z', startedAt: null, passedAt: '2025-01-05T00:00:00Z', completedAt: null, abandonedAt: null },
      { level: 2, unlockedAt: '2025-01-05T00:00:00Z', startedAt: null, passedAt: null, completedAt: null, abandonedAt: '2025-03-01T00:00:00Z' },
      { level: 1, unlockedAt: '2025-03-01T00:00:01Z', startedAt: null, passedAt: null, completedAt: null, abandonedAt: null },
    ];
    const spans = levelSpans(p2, 1, Date.parse('2025-03-03T00:00:01Z'), [{ originalLevel: 2, targetLevel: 1, confirmedAt: '2025-03-01T00:00:00Z' }]);
    expect(spans.map((s) => [s.level, s.run, s.current, Math.round(s.days)])).toEqual([[1, 0, false, 4], [1, 1, true, 2]]);
  });
  it('dates the current level from this run, not from a pass finished before a reset', () => {
    const pass = (level: number, unlockedAt: string, passedAt: string | null, abandonedAt: string | null = null) => ({ level, unlockedAt, startedAt: null, passedAt, completedAt: null, abandonedAt });
    const p3 = [
      pass(3, '2020-04-23T00:00:00Z', '2020-05-25T00:00:00Z'),
      pass(4, '2020-05-25T00:00:00Z', null, '2025-01-23T00:00:01Z'),
      pass(3, '2025-02-11T00:00:00Z', '2025-02-22T00:00:00Z'),
      pass(4, '2025-02-22T00:00:00Z', null, '2026-12-12T00:00:01Z'),
      pass(3, '2026-12-27T00:00:00Z', null),
    ];
    const resets = ['2025-01-23T00:00:00Z', '2026-12-12T00:00:00Z'].map((confirmedAt) => ({ originalLevel: 4, targetLevel: 1, confirmedAt }));
    const cur = latestSpan(levelSpans(p3, 3, Date.parse('2026-12-31T00:00:00Z'), resets), 3)!;
    expect(new Date(cur.start).toISOString()).toBe('2026-12-27T00:00:00.000Z');
    expect([cur.current, cur.run, cur.days]).toEqual([true, 2, 4]);
  });
  it('fastest pace is two apprentice cycles, accelerated on levels 1–2', () => {
    expect(fastestLevelDays(3, systems)).toBeCloseTo(164 / 24, 5);
    expect(fastestLevelDays(1, systems)).toBeCloseTo(74 / 24, 5);
  });
  it('projects goal dates that never beat the fastest pace', () => {
    const start = Date.parse('2026-12-15T00:00:00Z');
    const p = projections({ currentLevel: 3, currentStart: start, earliestLevelUp: NOW + 30 * H, now: NOW, medianDays: 9, customDays: 2, systems, maxLevel: 6 });
    const custom = p.find((x) => x.key === 'custom')!;
    expect(custom.points.map((q) => q.level)).toEqual([3, 4, 5, 6]);
    expect(custom.points[1].at).toBe(NOW + 30 * H); // earliest level-up beats start + 2 days
    expect(custom.points[2].at - custom.points[1].at).toBeCloseTo((164 / 24) * 86_400_000, -3); // clamped to fastest
    const med = p.find((x) => x.key === 'median')!;
    expect(med.points[1].at).toBe(start + 9 * 86_400_000);
  });
});

describe('forecast', () => {
  const items = [
    item({ stage: 1, availableAt: new Date(NOW - 5 * H).toISOString() }), // overdue → now
    item({ stage: 6, availableAt: new Date(NOW + 2.5 * H).toISOString(), kind: 'vocab' }),
    item({ stage: 8, availableAt: new Date(NOW + 30 * H).toISOString() }),
    item({ stage: 9, availableAt: null }),
    item({ stage: 0 }),
  ];
  it('buckets by hour with overdue in the first bucket', () => {
    const f = forecast(items, NOW + 10 * 60_000, 'hour', 48);
    expect(f[0].total).toBe(1);
    expect(f[2].byGroup).toEqual([0, 1, 0, 0]);
    expect(f[2].byKind.vocab).toBe(1);
    expect(f[30].byGroup[3]).toBe(1);
    expect(f.at(-1)!.cumulative).toBe(3);
  });
});

describe('simulate', () => {
  it('is deterministic for a seed and levels up when kanji pass', () => {
    const rad = item({ id: 500, kind: 'radical', level: 1, stage: 0, unlockedAt: 'x', srsId: 2, lessonPosition: 0 });
    const ks = Array.from({ length: 5 }, (_, i) => item({ id: 510 + i, level: 1, stage: null, componentIds: [500], srsId: 2, lessonPosition: i + 1 }));
    const next = item({ id: 600, level: 2, stage: null, srsId: 2 });
    const params = { days: 20, lessonsPerDay: 20, accuracy: { radical: 1, kanji: 1, vocab: 1 }, sessionHours: Array.from({ length: 24 }, (_, h) => h), reviewCap: null, apprenticeLimit: null, maxLevel: 60, seed: 1, runs: 1 };
    const a = simulate([rad, ...ks, next], NOW, 1, systems, params);
    const b = simulate([rad, ...ks, next], NOW, 1, systems, params);
    expect(a).toEqual(b);
    expect(a.levelUps[0]?.level).toBe(2);
    // radical 37 h to Guru (accelerated), then kanji 37 h: level 2 after ~3 days
    expect((a.levelUps[0].at - NOW) / 86_400_000).toBeGreaterThan(2.9);
    expect((a.levelUps[0].at - NOW) / 86_400_000).toBeLessThan(4);
    expect(a.days.reduce((s, d) => s + d.lessons, 0)).toBe(7);
  });
  it('a daily cap leaves a backlog', () => {
    const many = Array.from({ length: 50 }, (_, i) => item({ id: 700 + i, stage: 3, availableAt: new Date(NOW - H).toISOString() }));
    const r = simulate(many, NOW, 1, systems, { days: 2, lessonsPerDay: 0, accuracy: { radical: 1, kanji: 1, vocab: 1 }, sessionHours: [12], reviewCap: 10, apprenticeLimit: null, maxLevel: 60, seed: 3, runs: 1 });
    expect(r.days.some((d) => d.backlog > 0)).toBe(true);
  });
  it('rng is in [0, 1)', () => {
    const r = rng(7);
    for (let i = 0; i < 100; i++) {
      const v = r();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });
});
