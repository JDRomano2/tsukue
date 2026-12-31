import type { KnownThreshold } from './types';

const KEY_TOKEN = 'wk.apiToken';
const KEY_THRESHOLD = 'wk.threshold';
const KEY_UI = 'wk.ui';
const KEY_HELP_SEEN = 'wk.helpSeen';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value == null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    /* storage unavailable: settings last for this visit only */
  }
}

/** Token entered in Settings wins; otherwise the optional VITE_WK_API_KEY from .env.local. */
export function getToken(): string {
  return read(KEY_TOKEN) ?? (import.meta.env.VITE_WK_API_KEY as string | undefined) ?? '';
}

export function setToken(token: string) {
  write(KEY_TOKEN, token.trim() || null);
}

export function getThreshold(): KnownThreshold {
  const t = read(KEY_THRESHOLD);
  return (['apprentice', 'guru', 'master', 'enlightened', 'burned'] as const).find((x) => x === t) ?? 'guru';
}

export function setThreshold(t: KnownThreshold) {
  write(KEY_THRESHOLD, t);
}

/** Whether the Help window has been open in this browser, so it opens by itself only once. */
export const getHelpSeen = () => read(KEY_HELP_SEEN) != null;
export const setHelpSeen = () => write(KEY_HELP_SEEN, '1');

export interface UiState {
  source: string;
  builtin: number;
  aozora: string;
  aozoraSpan: string;
  whatIfOn: boolean;
  whatIfLevel: number | null;
  showWords: boolean;
  kanaKnown: boolean;
  showGrammar: boolean;
  paste: string;
}

export function getUi(): Partial<UiState> {
  try {
    return JSON.parse(read(KEY_UI) ?? '{}');
  } catch {
    return {};
  }
}

export function setUi(ui: UiState) {
  write(KEY_UI, JSON.stringify(ui));
}
