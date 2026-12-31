// WaniKani asks tools made for other people not to show subjects above the level a user's
// subscription grants (3 for free accounts, 60 otherwise):
// https://docs.api.wanikani.com/20170710/#respecting-subscription-restrictions
import type { WkData } from './types';

export const TOP_LEVEL = 60;

/** Highest level the account may see. */
export const grantedLevel = (data: WkData) => Math.min(TOP_LEVEL, data.user.maxLevelGranted || TOP_LEVEL);

/** The same data without subjects above the subscription's level, or anything recorded about them. */
export function limitToSubscription(data: WkData): WkData {
  const max = grantedLevel(data);
  if (max >= TOP_LEVEL) return data;
  const subjects = data.subjects.filter((s) => s.level <= max);
  const ids = new Set(subjects.map((s) => s.id));
  return {
    ...data,
    subjects,
    assignments: data.assignments.filter((a) => ids.has(a.subjectId)),
    reviewStats: data.reviewStats?.filter((s) => ids.has(s.subjectId)),
  };
}

let max = TOP_LEVEL;
/** Set once per data load; the views read it through the helpers below. */
export function setLevelLimit(level: number) {
  max = level;
}
export const levelLimit = () => max;
/**
 * What the views call WaniKani when they say an item isn't in it. With a limit, a missing kanji may
 * well be taught at a higher level, so "not on WaniKani" would be wrong.
 */
export const wkName = () => (max >= TOP_LEVEL ? 'WaniKani' : `WaniKani levels 1–${max}`);
/** Short form for small tiles. */
export const notWkShort = () => (max >= TOP_LEVEL ? 'not WK' : `not in 1–${max}`);
/** Level numbers to print under a chart that has one column per level. */
export const levelTicks = () => (max <= 10 ? Array.from({ length: max }, (_, i) => i + 1) : [1, 10, 20, 30, 40, 50, 60].filter((l) => l <= max));
