// What every data view gets when it draws: the loaded WaniKani data, the joined per-item records,
// the "known" threshold and the local daily snapshots.
import type { Item } from './progress';
import type { Snapshot } from './snapshots';
import type { WkData } from './types';

export const VIEW_IDS = ['coverage', 'progress', 'planner', 'history', 'kanji', 'explorer'] as const;
export type ViewId = (typeof VIEW_IDS)[number];

export interface ViewCtx {
  data: WkData;
  items: Item[];
  itemById: Map<number, Item>;
  /** SRS stage from which an item counts as known (Settings). */
  knownStage: number;
  userLevel: number;
  /** One snapshot per day this browser loaded the dashboard, oldest first. */
  snapshots: Snapshot[];
}

/** Ask the app to switch views, optionally focusing an item there. */
export function navigate(view: ViewId, detail: Record<string, unknown> = {}) {
  window.dispatchEvent(new CustomEvent('wk:navigate', { detail: { view, ...detail } }));
}
