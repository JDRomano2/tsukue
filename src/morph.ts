import type { Morpheme } from './analysis';

// Main-thread client for the tokenizer worker. Results are cached per text, since morphemes
// don't depend on the learner: changing the SRS threshold or what-if level re-uses them.

export type TokenizerState = 'idle' | 'loading' | 'ready' | 'failed';

const DICT_URL = `${import.meta.env.BASE_URL}kuromoji-dict/`;
const CACHE_MAX = 6;

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, { resolve: (m: Morpheme[]) => void; reject: (e: Error) => void }>();
const cache = new Map<string, Morpheme[]>();
const inflight = new Map<string, Promise<Morpheme[]>>();
let state: TokenizerState = 'idle';
let lastError = '';

export const tokenizerState = () => state;
export const tokenizerError = () => lastError;

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./tokenizer.worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<{ id: number; morphs?: Morpheme[]; error?: string }>) => {
    const p = pending.get(e.data.id);
    if (!p) return;
    pending.delete(e.data.id);
    if (e.data.error != null) p.reject(new Error(e.data.error));
    else p.resolve(e.data.morphs!);
  };
  worker.onerror = (e) => {
    for (const p of pending.values()) p.reject(new Error(e.message || 'Tokenizer worker failed'));
    pending.clear();
    worker = null;
  };
  return worker;
}

/** Morphemes for a text if they're already cached, otherwise null. */
export function cachedMorphemes(text: string): Morpheme[] | null {
  return cache.get(text) ?? null;
}

export function tokenize(text: string): Promise<Morpheme[]> {
  const hit = cache.get(text);
  if (hit) return Promise.resolve(hit);
  let p = inflight.get(text);
  if (p) return p;
  if (state !== 'ready') state = 'loading';
  p = new Promise<Morpheme[]>((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject });
    getWorker().postMessage({ id, dictUrl: new URL(DICT_URL, location.href).href, text });
  })
    .then((m) => {
      state = 'ready';
      cache.set(text, m);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
      return m;
    })
    .catch((e: Error) => {
      state = 'failed';
      lastError = e.message;
      throw e;
    })
    .finally(() => inflight.delete(text));
  inflight.set(text, p);
  return p;
}
