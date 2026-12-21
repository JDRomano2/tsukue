// Daily local snapshots. WaniKani's API keeps no history of queue sizes or answer totals, so each
// time the dashboard loads it saves one snapshot per day in IndexedDB (kept across "Clear cached
// data"). Differences between snapshots give reviews per day, accuracy per day and queue trends.
import { cacheGet, cacheSet } from './cache';
import { hasReading, stageCounts, type Item } from './progress';

export interface Snapshot {
  /** Local calendar date, YYYY-MM-DD. */
  date: string;
  at: string;
  level: number;
  /** Item counts by stage index (0 locked, 1 lessons, 2–10 SRS stages 1–9). */
  stages: number[];
  /** Answer totals summed over every item (meaning and reading parts, WaniKani's way of counting). */
  meaningCorrect: number;
  meaningIncorrect: number;
  readingCorrect: number;
  readingIncorrect: number;
  /** Review sessions so far: each completed review ends with a correct answer per part. */
  sessions: number;
  /** Reviews due at snapshot time, and due within the next 24 h. */
  due: number;
  due24h: number;
  lessons: number;
}

export const localDate = (t: number | Date) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export function makeSnapshot(items: Item[], level: number, now = Date.now()): Snapshot {
  const snap: Snapshot = {
    date: localDate(now),
    at: new Date(now).toISOString(),
    level,
    stages: stageCounts(items),
    meaningCorrect: 0,
    meaningIncorrect: 0,
    readingCorrect: 0,
    readingIncorrect: 0,
    sessions: 0,
    due: 0,
    due24h: 0,
    lessons: 0,
  };
  for (const it of items) {
    if (it.stage === 0) snap.lessons++;
    if (it.stage != null && it.stage >= 1 && it.stage <= 8 && it.availableAt) {
      const t = Date.parse(it.availableAt);
      if (t <= now) snap.due++;
      if (t <= now + 86_400_000) snap.due24h++;
    }
    const s = it.stat;
    if (!s) continue;
    snap.meaningCorrect += s.meaningCorrect;
    snap.meaningIncorrect += s.meaningIncorrect;
    if (hasReading(it.type)) {
      snap.readingCorrect += s.readingCorrect;
      snap.readingIncorrect += s.readingIncorrect;
    }
    snap.sessions += hasReading(it.type) ? Math.max(s.meaningCorrect, s.readingCorrect) : s.meaningCorrect;
  }
  return snap;
}

/** Insert or replace the snapshot for its date, keeping the list sorted. */
export function mergeSnapshot(list: Snapshot[], snap: Snapshot): Snapshot[] {
  return [...list.filter((s) => s.date !== snap.date), snap].sort((a, b) => a.date.localeCompare(b.date));
}

export interface SnapshotDelta {
  from: string;
  to: string;
  /** Days between the two snapshots (≥ 1). */
  days: number;
  reviews: number;
  correct: number;
  incorrect: number;
  /** WaniKani-style accuracy of the answers given between the snapshots. */
  accuracy: number | null;
}

/** Changes between consecutive snapshots. Pairs where totals went down (a reset) are skipped. */
export function snapshotDeltas(list: Snapshot[]): SnapshotDelta[] {
  const out: SnapshotDelta[] = [];
  for (let i = 1; i < list.length; i++) {
    const a = list[i - 1];
    const b = list[i];
    const correct = b.meaningCorrect + b.readingCorrect - a.meaningCorrect - a.readingCorrect;
    const incorrect = b.meaningIncorrect + b.readingIncorrect - a.meaningIncorrect - a.readingIncorrect;
    const reviews = b.sessions - a.sessions;
    if (correct < 0 || incorrect < 0 || reviews < 0) continue;
    const days = Math.max(1, Math.round((Date.parse(b.date) - Date.parse(a.date)) / 86_400_000));
    out.push({ from: a.date, to: b.date, days, reviews, correct, incorrect, accuracy: correct + incorrect ? correct / (correct + incorrect) : null });
  }
  return out;
}

const KEY = (user: string) => `keep:snapshots:${user}`;

export async function recordSnapshot(user: string, items: Item[], level: number): Promise<Snapshot[]> {
  const list = (await cacheGet<Snapshot[]>(KEY(user))) ?? [];
  const next = mergeSnapshot(list, makeSnapshot(items, level));
  await cacheSet(KEY(user), next);
  return next;
}
