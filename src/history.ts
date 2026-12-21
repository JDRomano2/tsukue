// Rebuilding progress over time from assignment timestamps (unlocked, started, passed, burned).
// WaniKani removed review history in 2023, but these dates still give the shape of the whole
// account. Pure, unit tested.
import type { Item, ItemKind } from './progress';
import { localDate } from './snapshots';

export type HistState = 'locked' | 'lesson' | 'apprentice' | 'guru' | 'burned';
export const HIST_STATES: HistState[] = ['locked', 'lesson', 'apprentice', 'guru', 'burned'];
export const HIST_LABEL: Record<HistState, string> = { locked: 'Locked', lesson: 'In lessons', apprentice: 'Apprentice', guru: 'Guru or higher', burned: 'Burned' };

const ts = (iso: string | null) => (iso ? Date.parse(iso) : Infinity);

/**
 * An item's state at time t, from its timestamps. Passing is permanent in this view (an item that
 * dropped back below Guru still counts as passed), because the API keeps only the first pass date.
 */
export function stateAt(it: Item, t: number): HistState {
  if (ts(it.burnedAt) <= t) return 'burned';
  if (ts(it.passedAt) <= t) return 'guru';
  if (ts(it.startedAt) <= t) return 'apprentice';
  if (ts(it.unlockedAt) <= t) return 'lesson';
  return 'locked';
}

export interface DayPoint {
  date: string;
  t: number;
  /** Items in each state at the end of the day. */
  apprentice: number;
  guru: number;
  burned: number;
  /** Events that day. */
  lessons: number;
  passes: number;
  burns: number;
  unlocks: number;
}

/** One point per calendar day from the first lesson to `now`. */
export function dailyHistory(items: Item[], now: number, kind?: ItemKind): DayPoint[] {
  const list = kind ? items.filter((i) => i.kind === kind) : items;
  const starts = list.map((i) => ts(i.startedAt)).filter(Number.isFinite);
  if (!starts.length) return [];
  const count = (arr: number[]) => {
    const m = new Map<string, number>();
    for (const t of arr) if (Number.isFinite(t)) m.set(localDate(t), (m.get(localDate(t)) ?? 0) + 1);
    return m;
  };
  const lessons = count(starts);
  const passes = count(list.map((i) => ts(i.passedAt)));
  const burns = count(list.map((i) => ts(i.burnedAt)));
  const unlocks = count(list.map((i) => ts(i.unlockedAt)));
  const out: DayPoint[] = [];
  const d = new Date(Math.min(...starts));
  d.setHours(0, 0, 0, 0);
  let started = 0;
  let passed = 0;
  let burned = 0;
  while (d.getTime() <= now) {
    const key = localDate(d);
    const l = lessons.get(key) ?? 0;
    const p = passes.get(key) ?? 0;
    const b = burns.get(key) ?? 0;
    started += l;
    passed += p;
    burned += b;
    out.push({ date: key, t: d.getTime(), apprentice: started - passed, guru: passed - burned, burned, lessons: l, passes: p, burns: b, unlocks: unlocks.get(key) ?? 0 });
    d.setDate(d.getDate() + 1);
  }
  return out;
}

export interface CalendarCell {
  date: string;
  t: number;
  value: number;
  /** Column (week since the first Sunday shown) and row (weekday, 0 = Sunday). */
  week: number;
  day: number;
}

/** GitHub-style calendar cells for the last `weeks` weeks ending at `now`. */
export function calendar(values: Map<string, number>, now: number, weeks = 53): CalendarCell[] {
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setDate(start.getDate() - end.getDay() - (weeks - 1) * 7);
  const out: CalendarCell[] = [];
  for (let i = 0; ; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    if (d > end) break;
    const key = localDate(d);
    out.push({ date: key, t: d.getTime(), value: values.get(key) ?? 0, week: Math.floor(i / 7), day: d.getDay() });
  }
  return out;
}
