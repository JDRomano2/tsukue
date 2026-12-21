/// <reference lib="webworker" />
import { buildTokenizer, type Tokenize } from './tokenizer';

// Runs the tokenizer off the main thread so long texts don't freeze the page.
// Messages in:  { id, dictUrl, text }
// Messages out: { id, morphs } or { id, error }

let ready: Promise<Tokenize> | null = null;

self.onmessage = async (e: MessageEvent<{ id: number; dictUrl: string; text: string }>) => {
  const { id, dictUrl, text } = e.data;
  try {
    ready ??= buildTokenizer(async (f) => {
      const res = await fetch(dictUrl + f);
      if (!res.ok) throw new Error(`Dictionary file ${f}: HTTP ${res.status}`);
      return res.arrayBuffer();
    });
    const tokenize = await ready;
    self.postMessage({ id, morphs: tokenize(text) });
  } catch (err) {
    ready = null;
    self.postMessage({ id, error: (err as Error).message });
  }
};
