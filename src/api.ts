import type { Assignment, LevelProgression, Reset, ReviewStat, SrsSystem, Subject, SubjectType, User, WkData } from './types';
import { cacheGet, cacheSet } from './cache';

const BASE = 'https://api.wanikani.com/v2';
const REVISION = '20170710';
const SUBJECT_CACHE_KEY = 'subjects-v3'; // v2 adds radicals, v3 adds components, readings by type, parts of speech

export class WkApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

interface Collection<T> {
  data: { id: number; object: string; data_updated_at?: string; data: T }[];
  pages: { next_url: string | null };
  data_updated_at: string | null;
}

type Progress = (msg: string) => void;

async function wkFetch<T>(url: string, token: string): Promise<T> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, 'Wanikani-Revision': REVISION },
    });
    if (res.status === 429) {
      // Rate limited (60 req/min). Wait until the reset time, or a few seconds.
      const reset = Number(res.headers.get('RateLimit-Reset'));
      const waitMs = reset ? Math.max(1000, reset * 1000 - Date.now()) : 5000;
      await new Promise((r) => setTimeout(r, Math.min(waitMs, 60_000)));
      continue;
    }
    if (res.status === 401) throw new WkApiError('The API token was rejected (401). Check it in Settings.', 401);
    if (!res.ok) throw new WkApiError(`WaniKani API error ${res.status}`, res.status);
    return (await res.json()) as T;
  }
  throw new WkApiError('WaniKani rate limit kept failing; try again in a minute.', 429);
}

async function fetchAll<T>(url: string, token: string, onPage?: (n: number) => void) {
  const out: Collection<T>['data'] = [];
  let next: string | null = url;
  let updatedAt: string | null = null;
  while (next) {
    const page: Collection<T> = await wkFetch<Collection<T>>(next, token);
    out.push(...page.data);
    updatedAt ??= page.data_updated_at;
    next = page.pages.next_url;
    onPage?.(out.length);
  }
  return { items: out, updatedAt };
}

interface RawSubject {
  level: number;
  characters: string | null;
  meanings: { meaning: string; primary: boolean }[];
  readings?: { reading: string; primary: boolean; type?: string; accepted_answer?: boolean }[];
  hidden_at: string | null;
  component_subject_ids?: number[];
  amalgamation_subject_ids?: number[];
  visually_similar_subject_ids?: number[];
  parts_of_speech?: string[];
  spaced_repetition_system_id?: number;
  lesson_position?: number;
  character_images?: { url: string; content_type: string; metadata: { dimensions?: string; inline_styles?: boolean } }[];
}

/** For radicals drawn as images: an SVG if offered, else the smallest PNG of at least 64 px. */
function radicalImage(d: RawSubject): string | undefined {
  const imgs = d.character_images ?? [];
  const svg = imgs.find((i) => i.content_type === 'image/svg+xml' && i.metadata.inline_styles !== false);
  if (svg) return svg.url;
  const size = (i: (typeof imgs)[number]) => Number(i.metadata.dimensions?.split('x')[0] ?? 0);
  return imgs
    .filter((i) => i.content_type === 'image/png' && size(i) >= 64)
    .sort((a, b) => size(a) - size(b))[0]?.url;
}

function toSubject(id: number, type: string, d: RawSubject): Subject {
  const primaryFirst = <X extends { primary: boolean }>(a: X[]) => [...a].sort((x, y) => Number(y.primary) - Number(x.primary));
  return {
    id,
    type: type as SubjectType,
    level: d.level,
    characters: d.characters,
    meanings: primaryFirst(d.meanings).map((m) => m.meaning),
    readings: primaryFirst(d.readings ?? []).map((r) => r.reading),
    hidden: d.hidden_at != null,
    ...(d.characters == null && type === 'radical' ? { image: radicalImage(d) } : {}),
    ...(d.component_subject_ids?.length ? { componentIds: d.component_subject_ids } : {}),
    ...(d.amalgamation_subject_ids?.length ? { amalgamationIds: d.amalgamation_subject_ids } : {}),
    ...(d.visually_similar_subject_ids?.length ? { similarIds: d.visually_similar_subject_ids } : {}),
    ...(type === 'kanji'
      ? {
          onyomi: primaryFirst(d.readings ?? []).filter((r) => r.type === 'onyomi').map((r) => r.reading),
          kunyomi: primaryFirst(d.readings ?? []).filter((r) => r.type === 'kunyomi').map((r) => r.reading),
        }
      : {}),
    ...(d.parts_of_speech?.length ? { partsOfSpeech: d.parts_of_speech } : {}),
    srsId: d.spaced_repetition_system_id ?? 1,
    lessonPosition: d.lesson_position ?? 0,
  };
}

interface SubjectCache {
  subjects: Subject[];
  updatedAt: string | null;
  savedAt: number;
}

/**
 * Subjects are the same for everyone and rarely change, so they are cached in
 * IndexedDB and refreshed incrementally with `updated_after`.
 */
async function getSubjects(token: string, progress: Progress, force: boolean): Promise<Subject[]> {
  const cached = force ? undefined : await cacheGet<SubjectCache>(SUBJECT_CACHE_KEY);
  const types = 'radical,kanji,vocabulary,kana_vocabulary';
  if (cached && Date.now() - cached.savedAt < 24 * 3600_000) return cached.subjects;

  let url = `${BASE}/subjects?types=${types}`;
  if (cached?.updatedAt) url += `&updated_after=${encodeURIComponent(cached.updatedAt)}`;
  progress(cached ? 'Checking for subject updates…' : 'Downloading WaniKani subjects (first run only)…');
  const { items, updatedAt } = await fetchAll<RawSubject>(url, token, (n) =>
    progress(`Downloading subjects… ${n.toLocaleString()}`),
  );
  const byId = new Map((cached?.subjects ?? []).map((s) => [s.id, s]));
  for (const it of items) {
    byId.set(it.id, toSubject(it.id, it.object, it.data));
  }
  const subjects = [...byId.values()];
  await cacheSet<SubjectCache>(SUBJECT_CACHE_KEY, {
    subjects,
    updatedAt: updatedAt ?? cached?.updatedAt ?? null,
    savedAt: Date.now(),
  });
  return subjects;
}

interface RawAssignment {
  subject_id: number;
  subject_type: SubjectType;
  srs_stage: number;
  started_at: string | null;
  passed_at: string | null;
  burned_at: string | null;
  available_at: string | null;
  unlocked_at: string | null;
  resurrected_at: string | null;
}

async function getAssignments(token: string, progress: Progress): Promise<Assignment[]> {
  progress('Downloading your assignments…');
  const { items } = await fetchAll<RawAssignment>(
    `${BASE}/assignments?subject_types=radical,kanji,vocabulary,kana_vocabulary&hidden=false`,
    token,
    (n) => progress(`Downloading your assignments… ${n.toLocaleString()}`),
  );
  return items.map(({ data: a }) => ({
    subjectId: a.subject_id,
    subjectType: a.subject_type,
    srsStage: a.srs_stage,
    startedAt: a.started_at,
    passedAt: a.passed_at,
    burnedAt: a.burned_at,
    availableAt: a.available_at,
    unlockedAt: a.unlocked_at,
    resurrectedAt: a.resurrected_at,
  }));
}

interface RawReviewStat {
  subject_id: number;
  subject_type: SubjectType;
  meaning_correct: number;
  meaning_incorrect: number;
  reading_correct: number;
  reading_incorrect: number;
  meaning_current_streak: number;
  reading_current_streak: number;
  meaning_max_streak: number;
  reading_max_streak: number;
  percentage_correct: number;
  hidden: boolean;
}

interface StatCache {
  stats: ReviewStat[];
  updatedAt: string | null;
}

/**
 * Review statistics (answer totals and streaks per subject), cached per user in IndexedDB and
 * refreshed with `updated_after`, so later loads fetch only items reviewed since.
 */
async function getReviewStats(token: string, username: string, progress: Progress, force: boolean): Promise<ReviewStat[]> {
  const key = `review-stats-v2:${username}`; // v2 adds radicals
  const cached = force ? undefined : await cacheGet<StatCache>(key);
  let url = `${BASE}/review_statistics?subject_types=radical,kanji,vocabulary,kana_vocabulary`;
  if (cached?.updatedAt) url += `&updated_after=${encodeURIComponent(cached.updatedAt)}`;
  progress('Downloading your review statistics…');
  const { items, updatedAt } = await fetchAll<RawReviewStat>(url, token, (n) =>
    progress(`Downloading your review statistics… ${n.toLocaleString()}`),
  );
  const bySubject = new Map((cached?.stats ?? []).map((s) => [s.subjectId, s]));
  for (const { data: r, data_updated_at } of items) {
    if (r.hidden) {
      bySubject.delete(r.subject_id);
      continue;
    }
    bySubject.set(r.subject_id, {
      subjectId: r.subject_id,
      subjectType: r.subject_type,
      meaningCorrect: r.meaning_correct,
      meaningIncorrect: r.meaning_incorrect,
      readingCorrect: r.reading_correct,
      readingIncorrect: r.reading_incorrect,
      meaningStreak: r.meaning_current_streak,
      readingStreak: r.reading_current_streak,
      meaningMaxStreak: r.meaning_max_streak,
      readingMaxStreak: r.reading_max_streak,
      percentageCorrect: r.percentage_correct,
      updatedAt: data_updated_at ?? '',
    });
  }
  const stats = [...bySubject.values()];
  await cacheSet<StatCache>(key, { stats, updatedAt: updatedAt ?? cached?.updatedAt ?? null });
  return stats;
}

async function getUser(token: string): Promise<User> {
  const res = await wkFetch<{
    data: { username: string; level: number; subscription: { max_level_granted: number } };
  }>(`${BASE}/user`, token);
  return {
    username: res.data.username,
    level: res.data.level,
    maxLevelGranted: res.data.subscription.max_level_granted,
  };
}

interface RawLevelProgression {
  level: number;
  unlocked_at: string | null;
  started_at: string | null;
  passed_at: string | null;
  completed_at: string | null;
  abandoned_at: string | null;
}

async function getLevelProgressions(token: string): Promise<LevelProgression[]> {
  const { items } = await fetchAll<RawLevelProgression>(`${BASE}/level_progressions`, token);
  return items.map(({ data: l }) => ({
    level: l.level,
    unlockedAt: l.unlocked_at,
    startedAt: l.started_at,
    passedAt: l.passed_at,
    completedAt: l.completed_at,
    abandonedAt: l.abandoned_at,
  }));
}

async function getResets(token: string): Promise<Reset[]> {
  const { items } = await fetchAll<{ original_level: number; target_level: number; confirmed_at: string | null }>(`${BASE}/resets`, token);
  return items.map(({ data: r }) => ({ originalLevel: r.original_level, targetLevel: r.target_level, confirmedAt: r.confirmed_at }));
}

interface RawSrs {
  name: string;
  passing_stage_position: number;
  burning_stage_position: number;
  stages: { interval: number | null; interval_unit: string | null; position: number }[];
}

const UNIT_MS: Record<string, number> = { milliseconds: 1, seconds: 1000, minutes: 60_000, hours: 3_600_000, days: 86_400_000, weeks: 604_800_000 };

/** SRS systems almost never change, so a failure here falls back to WaniKani's published intervals. */
async function getSrsSystems(token: string): Promise<SrsSystem[] | undefined> {
  try {
    const { items } = await fetchAll<RawSrs>(`${BASE}/spaced_repetition_systems`, token);
    return items.map(({ id, data: s }) => {
      const intervals: number[] = [];
      for (const st of s.stages) intervals[st.position] = st.interval == null ? 0 : st.interval * (UNIT_MS[st.interval_unit ?? 'seconds'] ?? 1000);
      return { id, name: s.name, intervals, passingStage: s.passing_stage_position, burningStage: s.burning_stage_position };
    });
  } catch {
    return undefined;
  }
}

export async function loadWkData(token: string, progress: Progress, force = false): Promise<WkData> {
  progress('Connecting to WaniKani…');
  const user = await getUser(token);
  const subjects = await getSubjects(token, progress, force);
  const assignments = await getAssignments(token, progress);
  const reviewStats = await getReviewStats(token, user.username, progress, force);
  progress('Downloading your level history…');
  const [levelProgressions, resets, srsSystems] = await Promise.all([getLevelProgressions(token), getResets(token), getSrsSystems(token)]);
  return { user, subjects, assignments, reviewStats, levelProgressions, resets, srsSystems, fetchedAt: new Date().toISOString() };
}
