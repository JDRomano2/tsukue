// Knowledge from outside WaniKani (idea 10): word and kanji lists from Anki, JPDB, Bunpro or any
// plain list, merged into "known" for text coverage. Pure parsing and summaries.
import { isKanji, type Knowledge } from './analysis';

export interface ExtSource {
  id: string;
  name: string;
  kind: 'paste' | 'file' | 'anki';
  addedAt: number;
  kanji: string[];
  words: string[];
}
export interface ExtState {
  enabled: boolean;
  /** Also count every kanji inside an imported word as known. */
  kanjiFromWords: boolean;
  sources: ExtSource[];
}
export const EMPTY_EXT: ExtState = { enabled: true, kanjiFromWords: false, sources: [] };

const JP = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}々ー]/u;
const JSON_KEYS = new Set(['spelling', 'character', 'characters', 'word', 'expression', 'kanji', 'vocab', 'vocabulary', 'term', 'front', 'slug']);

/** Clean one field: HTML, Anki furigana (漢字[かんじ]), sound tags, brackets and stray spaces. */
export function cleanField(f: string): string {
  return f
    .replace(/\[sound:[^\]]*\]/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[{}「」『』"“”]/g, '')
    .replace(/[（(][^）)]*[）)]/g, '')
    .replace(/\s+/g, '')
    .trim();
}

function firstCsvField(line: string): string {
  if (line.startsWith('"')) {
    let out = '';
    for (let i = 1; i < line.length; i++) {
      if (line[i] === '"') {
        if (line[i + 1] === '"') (out += '"'), i++;
        else break;
      } else out += line[i];
    }
    return out;
  }
  return line.split(',')[0];
}

/** Pull candidate entries from pasted text or a file: JSON (JPDB-style exports), TSV/CSV (first column), or plain lists. */
export function extractEntries(text: string): string[] {
  const t = text.replace(/^\uFEFF/, '').trim();
  const out: string[] = [];
  if (t.startsWith('{') || t.startsWith('[')) {
    try {
      const walk = (v: unknown, key = '') => {
        if (typeof v === 'string') {
          if (!key || JSON_KEYS.has(key.toLowerCase())) out.push(v);
        } else if (Array.isArray(v)) v.forEach((x) => walk(x, key && Array.isArray(x) ? key : typeof x === 'string' ? key : ''));
        else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) walk(x, k);
      };
      walk(JSON.parse(t));
      return dedupe(out.map(cleanField).filter((s) => JP.test(s)));
    } catch {
      /* not JSON after all: fall through */
    }
  }
  for (const raw of t.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue; // Anki export headers (#separator:tab ...)
    let fields: string[];
    if (line.includes('\t')) fields = [line.split('\t')[0]];
    else if (line.includes(',') && !line.includes('、')) fields = [firstCsvField(line)];
    else fields = line.split(/[\s、・,;／/]+/);
    for (const f of fields) {
      const c = cleanField(f);
      if (c && JP.test(c)) out.push(c);
    }
  }
  return dedupe(out);
}

const dedupe = (a: string[]) => [...new Set(a)];

/** Single kanji go to the kanji list, everything else to the word list. */
export function classify(entries: string[]): { kanji: string[]; words: string[] } {
  const kanji: string[] = [];
  const words: string[] = [];
  for (const e of entries) {
    if ([...e].length === 1 && isKanji(e)) kanji.push(e);
    else words.push(e);
  }
  return { kanji, words };
}

/** The sets that text coverage uses, or null when the option is off or empty. */
export function extSets(st: ExtState): { kanji: Set<string>; words: Set<string> } | null {
  if (!st.enabled || !st.sources.length) return null;
  const kanji = new Set<string>();
  const words = new Set<string>();
  for (const s of st.sources) {
    s.kanji.forEach((c) => kanji.add(c));
    s.words.forEach((w) => {
      words.add(w);
      if (st.kanjiFromWords) for (const c of w) if (isKanji(c)) kanji.add(c);
    });
  }
  return { kanji, words };
}

export interface ExtOverlap {
  /** Per WaniKani level (index 0 unused): imported kanji you also know on WaniKani, imported but not known on WaniKani yet, and the level's size. */
  byLevel: { level: number; both: number; extOnly: number; wkOnly: number; total: number }[];
  notInWk: string[];
  words: { total: number; inWk: number; knownOnWk: number; extOnly: number };
  /** WaniKani levels whose kanji are all known, counting outside knowledge. */
  coveredThrough: number;
}

/** How imported knowledge lines up with WaniKani's levels. */
export function overlap(k: Knowledge, sets: { kanji: Set<string>; words: Set<string> }, knownStage: number): ExtOverlap {
  const byLevel = Array.from({ length: k.maxLevel + 1 }, (_, level) => ({ level, both: 0, extOnly: 0, wkOnly: 0, total: 0 }));
  for (const e of k.kanji.values()) {
    const row = byLevel[e.level];
    if (!row) continue;
    row.total++;
    const wk = e.srsStage != null && e.srsStage >= knownStage;
    const ext = sets.kanji.has(e.char);
    if (wk && ext) row.both++;
    else if (ext) row.extOnly++;
    else if (wk) row.wkOnly++;
  }
  const notInWk = [...sets.kanji].filter((c) => !k.kanji.has(c));
  let inWk = 0;
  let knownOnWk = 0;
  for (const w of sets.words) {
    const e = k.vocab.get(w);
    if (!e) continue;
    inWk++;
    if (e.srsStage != null && e.srsStage >= knownStage) knownOnWk++;
  }
  let coveredThrough = 0;
  for (let L = 1; L < byLevel.length; L++) {
    const r = byLevel[L];
    if (r.total && r.both + r.extOnly + r.wkOnly === r.total) coveredThrough = L;
    else break;
  }
  return {
    byLevel: byLevel.slice(1),
    notInWk,
    words: { total: sets.words.size, inWk, knownOnWk, extOnly: sets.words.size - knownOnWk },
    coveredThrough,
  };
}

// ---------- AnkiConnect ----------
export const ANKI_URL = 'http://127.0.0.1:8765';

async function anki<T>(action: string, params: Record<string, unknown> = {}, url = ANKI_URL): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, { method: 'POST', body: JSON.stringify({ action, version: 6, params }) });
  } catch {
    throw new Error("Couldn't reach AnkiConnect. Is Anki open with the AnkiConnect add-on, and is this page's address in its webCorsOriginList?");
  }
  const body = (await res.json()) as { result: T; error: string | null };
  if (body.error) throw new Error(`AnkiConnect: ${body.error}`);
  return body.result;
}

export const ankiDecks = () => anki<string[]>('deckNames');

/** Notes of a deck, first matching field. minInterval > 0 keeps cards whose interval is at least that many days. */
export async function ankiFetch(deck: string, field: string, minInterval = 0): Promise<string[]> {
  const q = `deck:"${deck.replace(/"/g, '\\"')}"${minInterval > 0 ? ` prop:ivl>=${minInterval}` : ''}`;
  const ids = await anki<number[]>('findNotes', { query: q });
  const out: string[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    const notes = await anki<{ fields: Record<string, { value: string; order: number }> }[]>('notesInfo', { notes: ids.slice(i, i + 500) });
    for (const n of notes) {
      const f = n.fields[field] ?? Object.values(n.fields).sort((a, b) => a.order - b.order)[0];
      if (f) out.push(f.value);
    }
  }
  return dedupe(out.map(cleanField).filter((s) => JP.test(s)));
}
