// Pure planning maths: SRS intervals, the critical path to the next level-up, level history and
// goal-date projections, the review forecast, and a lesson-pace simulator. No DOM, unit tested.
import type { LevelProgression, Reset, SrsSystem, WkData } from './types';
import type { Item, ItemKind } from './progress';

const H = 3_600_000;
const DAY = 24 * H;

/** WaniKani's published systems, used when /spaced_repetition_systems isn't available. */
export const DEFAULT_SRS: SrsSystem[] = [
  { id: 1, name: 'Default', intervals: [0, 4, 8, 23, 47, 167, 335, 719, 2879, 0].map((h) => h * H), passingStage: 5, burningStage: 9 },
  { id: 2, name: 'Accelerated', intervals: [0, 2, 4, 8, 23, 167, 335, 719, 2879, 0].map((h) => h * H), passingStage: 5, burningStage: 9 },
];

export function srsSystems(data: Pick<WkData, 'srsSystems'>): Map<number, SrsSystem> {
  const m = new Map(DEFAULT_SRS.map((s) => [s.id, s]));
  for (const s of data.srsSystems ?? []) m.set(s.id, s);
  return m;
}

/** WaniKani schedules reviews at the top of the hour. */
export const floorHour = (t: number) => Math.floor(t / H) * H;

export interface ReviewStep {
  at: number;
  /** Stage after this review (1 = the lesson). */
  stage: number;
}

/**
 * The fastest path from a stage to Guru: every review answered correctly, done `slack` ms after it
 * becomes available. `nextAt` is when the next review (or the lesson, for stage 0) is possible.
 */
export function pathToGuru(stage: number, nextAt: number, now: number, sys: SrsSystem, slack = 0): ReviewStep[] {
  const steps: ReviewStep[] = [];
  let s = stage;
  let t = Math.max(nextAt, now) + slack;
  while (s < sys.passingStage) {
    s++;
    steps.push({ at: t, stage: s });
    if (s >= sys.passingStage) break;
    t = floorHour(t + sys.intervals[s]) + slack;
  }
  return steps;
}

/** Minimum time from lesson to Guru in a system: the sum of the apprentice intervals. */
export const lessonToGuru = (sys: SrsSystem) => sys.intervals.slice(1, sys.passingStage).reduce((a, b) => a + b, 0);

export const isPassed = (it: Item) => it.passedAt != null || (it.stage ?? 0) >= 5;

export interface PlanNode {
  item: Item;
  passed: boolean;
  /** Locked items: when their components reach Guru and they unlock (null if unlocked already). */
  unlockAt: number | null;
  /** Locked components that hold this item back. */
  waitingOn: Item[];
  steps: ReviewStep[];
  /** Earliest time the item can reach Guru (−Infinity when already passed). */
  guruAt: number;
}

export interface LevelPlan {
  level: number;
  radicals: PlanNode[];
  /** Kanji of the level, sorted by earliest Guru time. */
  kanji: PlanNode[];
  total: number;
  /** Kanji that must pass to level up: 90%, rounded up. */
  needed: number;
  passed: number;
  /** Kanji that may stay un-passed and still level up. */
  spare: number;
  /** Earliest possible level-up; `now` when enough kanji have already passed. */
  levelUpAt: number;
  /** Ids of the not-yet-passed kanji that are needed (the first `needed - passed` by Guru time). */
  critical: Set<number>;
  /** The kanji whose Guru time sets the level-up time. */
  bottleneck: PlanNode | null;
}

/** The critical path to passing `level`: which kanji (and radicals) block it and the earliest level-up time. */
export function levelUpPlan(items: Item[], level: number, now: number, systems: Map<number, SrsSystem>, slackHours = 0): LevelPlan {
  const slack = slackHours * H;
  const byId = new Map(items.map((i) => [i.id, i]));
  const memo = new Map<number, PlanNode>();
  const sysOf = (it: Item) => systems.get(it.srsId) ?? DEFAULT_SRS[0];

  const plan = (it: Item, depth = 0): PlanNode => {
    const cached = memo.get(it.id);
    if (cached) return cached;
    let node: PlanNode;
    if (isPassed(it)) {
      node = { item: it, passed: true, unlockAt: null, waitingOn: [], steps: [], guruAt: -Infinity };
    } else if (it.stage != null && it.stage >= 1) {
      const next = it.availableAt ? Date.parse(it.availableAt) : now;
      const steps = pathToGuru(it.stage, next, now, sysOf(it), slack);
      node = { item: it, passed: false, unlockAt: null, waitingOn: [], steps, guruAt: steps.at(-1)?.at ?? now };
    } else if (it.stage === 0) {
      const steps = pathToGuru(0, it.unlockedAt ? Date.parse(it.unlockedAt) : now, now, sysOf(it), slack);
      node = { item: it, passed: false, unlockAt: null, waitingOn: [], steps, guruAt: steps.at(-1)!.at };
    } else {
      // Locked: unlocks when every component reaches Guru. Radicals of the current level unlock with it.
      const comps = depth < 3 ? it.componentIds.map((id) => byId.get(id)).filter((c): c is Item => !!c) : [];
      const compNodes = comps.map((c) => plan(c, depth + 1));
      const waitingOn = compNodes.filter((c) => !c.passed).map((c) => c.item);
      const unlockAt = Math.max(now, ...compNodes.map((c) => c.guruAt));
      const steps = pathToGuru(0, unlockAt, now, sysOf(it), slack);
      node = { item: it, passed: false, unlockAt, waitingOn, steps, guruAt: steps.at(-1)!.at };
    }
    memo.set(it.id, node);
    return node;
  };

  const lv = items.filter((i) => i.level === level);
  const radicals = lv.filter((i) => i.kind === 'radical').map((r) => plan(r)).sort((a, b) => a.guruAt - b.guruAt);
  const kanji = lv.filter((i) => i.kind === 'kanji').map((k) => plan(k)).sort((a, b) => a.guruAt - b.guruAt || a.item.lessonPosition - b.item.lessonPosition);
  const total = kanji.length;
  const needed = Math.ceil(total * 0.9);
  const passed = kanji.filter((k) => k.passed).length;
  const open = kanji.filter((k) => !k.passed);
  const stillNeeded = Math.max(0, needed - passed);
  const bottleneck = stillNeeded ? open[stillNeeded - 1] : null;
  return {
    level,
    radicals,
    kanji,
    total,
    needed,
    passed,
    spare: total - needed,
    levelUpAt: bottleneck ? bottleneck.guruAt : now,
    critical: new Set(open.slice(0, stillNeeded).map((k) => k.item.id)),
    bottleneck,
  };
}

// ---------- level history ----------

export interface LevelSpan {
  level: number;
  start: number;
  /** null while the level is in progress. */
  end: number | null;
  days: number;
  current: boolean;
  /** 0 = before the first reset; the last run is the one you are on. */
  run: number;
}

/**
 * Time spent on each level, from /level_progressions, split into runs at each confirmed reset.
 * Abandoned passes are dropped. A level ends when it passed, or when the next level unlocked.
 */
export function levelSpans(progs: LevelProgression[], currentLevel: number, now: number, resets: Reset[] = []): LevelSpan[] {
  const cuts = resets
    .map((r) => (r.confirmedAt ? Date.parse(r.confirmedAt) : NaN))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  const runOf = (t: number) => cuts.filter((c) => c <= t).length;
  const rows = progs
    .filter((p) => !p.abandonedAt && (p.unlockedAt ?? p.startedAt))
    .map((p) => ({ p, start: Date.parse((p.unlockedAt ?? p.startedAt)!) }))
    .sort((a, b) => a.start - b.start);
  const lastRun = cuts.length;
  const out: LevelSpan[] = [];
  rows.forEach(({ p, start }, i) => {
    const run = runOf(start);
    const next = rows[i + 1];
    const nextStart = next && runOf(next.start) === run && next.p.level === p.level + 1 ? next.start : null;
    const end = p.passedAt ? Date.parse(p.passedAt) : nextStart;
    const current = run === lastRun && p.level === currentLevel && !p.passedAt;
    // A level left unfinished by a reset has no end; it isn't shown.
    if (end == null && !current) return;
    out.push({ level: p.level, start, end, days: ((end ?? now) - start) / DAY, current, run });
  });
  return out;
}

/**
 * The latest pass through a level. After a reset the same level appears once per run, oldest first,
 * and passes finished before the reset are not marked abandoned, so the first match can be years old.
 */
export const latestSpan = (spans: LevelSpan[], level: number) => spans.filter((s) => s.level === level).at(-1);

export const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/** Fastest possible level in days: radicals to Guru, then the kanji they unlock to Guru. */
export function fastestLevelDays(level: number, systems: Map<number, SrsSystem>): number {
  const sys = systems.get(level <= 2 ? 2 : 1) ?? DEFAULT_SRS[level <= 2 ? 1 : 0];
  return (2 * lessonToGuru(sys)) / DAY;
}

export interface Projection {
  key: 'fastest' | 'median' | 'custom';
  label: string;
  /** Level-up dates: points[i] = { level, at } means reaching `level` at `at`. */
  points: { level: number; at: number }[];
}

/**
 * Goal-date projections from the current level. The current level ends at the later of its
 * earliest possible level-up and its start + pace; later levels take `pace(level)` days each.
 */
export function projections(opts: {
  currentLevel: number;
  currentStart: number;
  earliestLevelUp: number;
  now: number;
  medianDays: number;
  customDays: number;
  systems: Map<number, SrsSystem>;
  maxLevel?: number;
}): Projection[] {
  const maxLevel = opts.maxLevel ?? 60;
  const run = (key: Projection['key'], label: string, pace: (level: number) => number): Projection => {
    const points = [{ level: opts.currentLevel, at: opts.currentStart }];
    let t = Math.max(opts.earliestLevelUp, opts.currentStart + pace(opts.currentLevel) * DAY, opts.now);
    for (let L = opts.currentLevel + 1; L <= maxLevel; L++) {
      points.push({ level: L, at: t });
      t += Math.max(pace(L), fastestLevelDays(L, opts.systems)) * DAY;
    }
    return { key, label, points };
  };
  return [
    run('fastest', 'Fastest possible', (L) => fastestLevelDays(L, opts.systems)),
    run('median', `Your median (${opts.medianDays.toFixed(1)} d/level)`, () => opts.medianDays),
    run('custom', `Your pace (${opts.customDays.toFixed(1)} d/level)`, () => opts.customDays),
  ];
}

// ---------- review forecast ----------

/** Stage groups for forecast stacks: Apprentice, Guru, Master, Enlightened. */
export const FORECAST_GROUPS = ['Apprentice', 'Guru', 'Master', 'Enlightened'] as const;
export const stageGroup = (stage: number) => (stage <= 4 ? 0 : stage <= 6 ? 1 : stage === 7 ? 2 : 3);

export interface ForecastBucket {
  start: number;
  /** Reviews by stage group (length 4). */
  byGroup: number[];
  byKind: Record<ItemKind, number>;
  total: number;
  /** Running total including everything due earlier in the window. */
  cumulative: number;
}

/**
 * Reviews coming due, bucketed by hour or by day from now. Overdue reviews land in the first
 * bucket. Items in the lesson queue, locked or burned have no review.
 */
export function forecast(items: Item[], now: number, unit: 'hour' | 'day', count: number): ForecastBucket[] {
  const size = unit === 'hour' ? H : DAY;
  const origin = unit === 'hour' ? floorHour(now) : new Date(new Date(now).setHours(0, 0, 0, 0)).getTime();
  const buckets: ForecastBucket[] = Array.from({ length: count }, (_, i) => ({
    start: unit === 'hour' ? origin + i * H : new Date(new Date(origin).setDate(new Date(origin).getDate() + i)).getTime(),
    byGroup: [0, 0, 0, 0],
    byKind: { radical: 0, kanji: 0, vocab: 0 },
    total: 0,
    cumulative: 0,
  }));
  for (const it of items) {
    if (it.stage == null || it.stage < 1 || it.stage > 8 || !it.availableAt) continue;
    const t = Date.parse(it.availableAt);
    let i: number;
    if (t <= now) i = 0;
    else if (unit === 'hour') i = Math.floor((t - origin) / size);
    else {
      i = buckets.findIndex((b, j) => t >= b.start && (j === count - 1 ? t < b.start + DAY * 1.5 : t < buckets[j + 1].start));
      if (i < 0) continue;
    }
    if (i < 0 || i >= count) continue;
    const b = buckets[i];
    b.byGroup[stageGroup(it.stage)]++;
    b.byKind[it.kind]++;
    b.total++;
  }
  let cum = 0;
  for (const b of buckets) b.cumulative = cum += b.total;
  return buckets;
}

// ---------- simulator ----------

export interface SimParams {
  days: number;
  lessonsPerDay: number;
  /** Chance that a review is answered fully correctly, per item kind. */
  accuracy: Record<ItemKind, number>;
  /** Local hours of the day when you do reviews (and lessons, at the first one). */
  sessionHours: number[];
  /** Most reviews done in a day; the rest wait for the next session. null = no cap. */
  reviewCap: number | null;
  /** Stop giving lessons when Apprentice items reach this many. null = no limit. */
  apprenticeLimit: number | null;
  maxLevel: number;
  seed: number;
  runs: number;
}

export interface SimDay {
  date: number;
  reviews: number;
  /** Reviews by stage group before the answer (length 4). */
  reviewsByGroup: number[];
  lessons: number;
  apprentice: number;
  guru: number;
  master: number;
  enlightened: number;
  burned: number;
  /** Reviews still waiting at the end of the day (only grows with a cap). */
  backlog: number;
  level: number;
}

export interface SimResult {
  days: SimDay[];
  levelUps: { level: number; at: number }[];
  finalLevel: number;
}

/** Deterministic PRNG (mulberry32) so a given seed always gives the same simulation. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SimItem {
  kind: ItemKind;
  level: number;
  stage: number; // -1 locked, 0 lesson, 1–9
  due: number; // hour index
  passed: boolean;
  comps: number[]; // indexes
  sys: SrsSystem;
  order: number;
}

/**
 * Simulates lessons and reviews hour by hour. Lessons follow WaniKani's order (level, then radicals,
 * kanji, vocabulary) and an item can only be learned once it is unlocked: its level reached and its
 * components at Guru. A wrong answer drops an item one stage (two from Guru and up), as on WaniKani.
 * Runs are averaged.
 */
export function simulate(items: Item[], now: number, startLevel: number, systems: Map<number, SrsSystem>, p: SimParams): SimResult {
  const runs = Math.max(1, p.runs);
  const acc: SimDay[][] = [];
  const ups: Map<number, number[]> = new Map();
  let finalLevels = 0;
  for (let r = 0; r < runs; r++) {
    const res = simulateOnce(items, now, startLevel, systems, p, p.seed + r * 9973);
    acc.push(res.days);
    for (const u of res.levelUps) {
      const a = ups.get(u.level) ?? [];
      a.push(u.at);
      ups.set(u.level, a);
    }
    finalLevels += res.finalLevel;
  }
  const days = acc[0].map((d0, i) => {
    const avg = (f: (d: SimDay) => number) => acc.reduce((s, run) => s + f(run[i]), 0) / runs;
    return {
      date: d0.date,
      reviews: avg((d) => d.reviews),
      reviewsByGroup: [0, 1, 2, 3].map((g) => avg((d) => d.reviewsByGroup[g])),
      lessons: avg((d) => d.lessons),
      apprentice: avg((d) => d.apprentice),
      guru: avg((d) => d.guru),
      master: avg((d) => d.master),
      enlightened: avg((d) => d.enlightened),
      burned: avg((d) => d.burned),
      backlog: avg((d) => d.backlog),
      level: avg((d) => d.level),
    };
  });
  // A level-up counts when at least half the runs reached it; its date is the median.
  const levelUps = [...ups]
    .filter(([, ts]) => ts.length * 2 >= runs)
    .map(([level, ts]) => ({ level, at: median(ts) }))
    .sort((a, b) => a.level - b.level);
  return { days, levelUps, finalLevel: Math.round(finalLevels / runs) };
}

function simulateOnce(items: Item[], now: number, startLevel: number, systems: Map<number, SrsSystem>, p: SimParams, seed: number): SimResult {
  const rand = rng(seed);
  const t0 = floorHour(now);
  const hours = p.days * 24;
  const idx = new Map(items.map((it, i) => [it.id, i]));
  const kindRank: Record<ItemKind, number> = { radical: 0, kanji: 1, vocab: 2 };
  const sim: SimItem[] = items.map((it) => {
    const due = it.availableAt ? Math.max(0, Math.ceil((Date.parse(it.availableAt) - t0) / H)) : 0;
    return {
      kind: it.kind,
      level: it.level,
      stage: it.stage == null ? -1 : it.stage,
      due,
      passed: isPassed(it),
      comps: it.componentIds.map((id) => idx.get(id)).filter((x): x is number => x != null),
      sys: systems.get(it.srsId) ?? DEFAULT_SRS[0],
      order: it.level * 1e7 + kindRank[it.kind] * 1e6 + (it.lessonPosition || 0) * 1e3 + (it.id % 1000),
    };
  });
  const lessonOrder = sim.map((_, i) => i).sort((a, b) => sim[a].order - sim[b].order);
  // Review queue as hour buckets.
  const buckets: number[][] = Array.from({ length: hours + 1 }, () => []);
  for (let i = 0; i < sim.length; i++) {
    const s = sim[i];
    if (s.stage >= 1 && s.stage <= 8) buckets[Math.min(hours, s.due)].push(i);
  }
  const sessions = new Set(p.sessionHours);
  let level = startLevel;
  const levelUps: { level: number; at: number }[] = [];
  const kanjiOfLevel = new Map<number, number[]>();
  sim.forEach((s, i) => {
    if (s.kind !== 'kanji') return;
    const a = kanjiOfLevel.get(s.level) ?? [];
    a.push(i);
    kanjiOfLevel.set(s.level, a);
  });
  const unlocked = (s: SimItem) => s.level <= level && s.comps.every((c) => sim[c].passed);
  const counts = () => {
    const c = { apprentice: 0, guru: 0, master: 0, enlightened: 0, burned: 0 };
    for (const s of sim) {
      if (s.stage >= 1 && s.stage <= 4) c.apprentice++;
      else if (s.stage === 5 || s.stage === 6) c.guru++;
      else if (s.stage === 7) c.master++;
      else if (s.stage === 8) c.enlightened++;
      else if (s.stage === 9) c.burned++;
    }
    return c;
  };
  let apprentice = counts().apprentice;
  const checkLevelUp = (h: number) => {
    while (level < p.maxLevel) {
      const ks = kanjiOfLevel.get(level) ?? [];
      const passed = ks.filter((k) => sim[k].passed).length;
      if (!ks.length || passed < Math.ceil(ks.length * 0.9)) break;
      level++;
      levelUps.push({ level, at: t0 + h * H });
    }
  };

  const days: SimDay[] = [];
  let day: SimDay | null = null;
  let dayKey = '';
  let carry: number[] = [];
  let reviewsToday = 0;
  let lessonsToday = 0;
  let lessonDone = false;
  let lessonCursor = 0;

  for (let h = 0; h < hours; h++) {
    const at = t0 + h * H;
    const d = new Date(at);
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    if (key !== dayKey) {
      if (day) days.push(finish(day));
      dayKey = key;
      day = { date: new Date(d).setHours(0, 0, 0, 0), reviews: 0, reviewsByGroup: [0, 0, 0, 0], lessons: 0, apprentice: 0, guru: 0, master: 0, enlightened: 0, burned: 0, backlog: 0, level };
      reviewsToday = 0;
      lessonsToday = 0;
      lessonDone = false;
    }
    // Everything due by this hour waits in `carry` until a session.
    carry.push(...buckets[h]);
    buckets[h] = [];
    if (!sessions.has(d.getHours())) continue;

    // Reviews first.
    const room = p.reviewCap == null ? Infinity : Math.max(0, p.reviewCap - reviewsToday);
    const doNow = carry.length > room ? carry.slice(0, room) : carry;
    carry = carry.length > room ? carry.slice(room) : [];
    let passedSomething = false;
    for (const i of doNow) {
      const s = sim[i];
      day!.reviewsByGroup[stageGroup(s.stage)]++;
      const before = s.stage;
      if (rand() < p.accuracy[s.kind]) s.stage++;
      else s.stage = Math.max(1, s.stage - (s.stage >= 5 ? 2 : 1));
      if (before <= 4 && s.stage > 4) apprentice--;
      if (before > 4 && s.stage <= 4) apprentice++;
      if (s.stage >= 5 && !s.passed) {
        s.passed = true;
        passedSomething = true;
      }
      if (s.stage < 9) {
        s.due = h + Math.max(1, Math.round((floorHour(at + s.sys.intervals[s.stage]) - at) / H));
        if (s.due <= hours) buckets[Math.min(hours, s.due)].push(i);
      }
    }
    reviewsToday += doNow.length;
    day!.reviews += doNow.length;
    if (passedSomething) checkLevelUp(h);

    // Lessons at the first session of the day.
    if (!lessonDone) {
      lessonDone = true;
      while (lessonsToday < p.lessonsPerDay && (p.apprenticeLimit == null || apprentice < p.apprenticeLimit)) {
        let found = -1;
        for (let j = lessonCursor; j < lessonOrder.length; j++) {
          const s = sim[lessonOrder[j]];
          if (s.stage > 0 || s.stage === 9) continue;
          if (s.level > level) break;
          if ((s.stage === 0 || s.stage === -1) && unlocked(s)) {
            found = lessonOrder[j];
            break;
          }
        }
        if (found < 0) break;
        const s = sim[found];
        s.stage = 1;
        apprentice++;
        s.due = h + Math.round(s.sys.intervals[1] / H);
        if (s.due <= hours) buckets[s.due].push(found);
        lessonsToday++;
        // Skip past the prefix of items that are no longer lesson candidates.
        while (lessonCursor < lessonOrder.length && sim[lessonOrder[lessonCursor]].stage >= 1) lessonCursor++;
      }
      day!.lessons += lessonsToday;
    }
  }
  if (day) days.push(finish(day));
  return { days, levelUps, finalLevel: level };

  function finish(dd: SimDay): SimDay {
    const c = counts();
    return { ...dd, ...c, backlog: carry.length, level };
  }
}
