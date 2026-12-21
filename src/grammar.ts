import type { Morpheme } from './analysis';
import data from './grammar-data.json';

// Grammar layer: explains particles, conjugation chains and set phrases from the tokenizer's
// morphemes. Pure (no DOM), so it is unit-tested against real kuromoji output.
//
// 1. Set phrases (grammar-data.json "phrases") are matched first, longest match wins.
// 2. Conjugation chains: a predicate (verb, adjective, na-adjective or noun) followed by
//    auxiliaries, suffix verbs, te/ba connectives and attachable phrases becomes one chain:
//    食べ|られ|なかっ|た → eat → can / be ~ed → not → past.
// 3. Remaining particles are looked up by surface and POS subtype, which settles most
//    ambiguity: から as 接続助詞 is "because", as 格助詞 "from".

export type GrammarRole = 'topic' | 'case' | 'link' | 'conj' | 'focus' | 'final' | 'infl' | 'phrase';

export interface GrammarInfo {
  id: string;
  label: string;
  /** Few words for the chain summary ("not", "past"). */
  short?: string;
  explain: string;
  /** Key into GUIDES (a Tae Kim lesson). */
  guide?: string;
  role: GrammarRole;
  /** Example: [Japanese, English]. */
  ex?: string[];
}

export interface ChainStep {
  surface: string;
  /** Dictionary form to look up (JMdict link). */
  lookup: string;
  info: GrammarInfo;
}

export interface GrammarChain {
  /** Surface of the predicate head, e.g. 食べ (or 勉強し for a する verb). */
  head: string;
  /** Its dictionary form: 食べる, 勉強する. Empty when the chain has no head. */
  headBasic: string;
  /** "ichidan (ru-verb)", "i-adjective", "noun"... */
  headClass: string | null;
  steps: ChainStep[];
}

export interface GrammarSpan {
  /** Char index of the grammatical part (the tail of a chain, or the particle). */
  start: number;
  length: number;
  surface: string;
  role: GrammarRole;
  kind: 'particle' | 'chain' | 'phrase';
  /** Particle or stand-alone phrase. */
  info?: GrammarInfo;
  chain?: GrammarChain;
}

type Val = string | string[];
interface Cond {
  s?: Val;
  b?: Val;
  p?: Val;
  d?: Val;
  d2?: Val;
  f?: string;
  afterF?: string;
  opt?: boolean;
}
interface Entry {
  id: string;
  label: string;
  short?: string;
  explain: string;
  guide?: string;
  role?: string;
  ex?: string[];
}
interface ParticleEntry extends Entry {
  s: Val;
  p?: Val;
  d?: Val;
  d2?: Val;
}
interface AuxEntry extends Entry {
  b: Val;
  p?: Val;
  forms?: Record<string, Entry>;
  after?: Record<string, Entry>;
}
interface PhraseEntry extends Entry {
  pattern: Cond[];
  attach?: boolean;
}

const D = data as unknown as {
  guideBase: string;
  guides: Record<string, string>;
  roles: Record<GrammarRole, string>;
  verbClasses: { prefix: string; label: string }[];
  headForms: (Entry & { f: string })[];
  particles: ParticleEntry[];
  aux: AuxEntry[];
  auxVerbs: AuxEntry[];
  phrases: PhraseEntry[];
};

export const ROLE_LABELS = D.roles;
export const GUIDES: Record<string, { title: string; url: string }> = Object.fromEntries(
  Object.entries(D.guides).map(([k, title]) => [k, { title, url: D.guideBase + k }]),
);
/** JMdict entry search (Jisho is a JMdict front end). */
export const jmdictUrl = (term: string) => `https://jisho.org/search/${encodeURIComponent(term)}`;

const has = (v: Val | undefined, x: string | undefined) => v == null || (x != null && (Array.isArray(v) ? v.includes(x) : v === x));

const info = (e: Entry, role: GrammarRole): GrammarInfo => ({
  id: e.id,
  label: e.label,
  short: e.short,
  explain: e.explain,
  guide: e.guide,
  role: (e.role as GrammarRole) ?? role,
  ex: e.ex,
});

function condMatch(c: Cond, m: Morpheme, prev: Morpheme | undefined): boolean {
  return (
    has(c.s, m.surface) &&
    has(c.b, m.basic) &&
    has(c.p, m.pos) &&
    has(c.d, m.posDetail) &&
    has(c.d2, m.posDetail2) &&
    (c.f == null || (m.cForm ?? '').startsWith(c.f)) &&
    (c.afterF == null || (prev?.cForm ?? '').startsWith(c.afterF))
  );
}

/** Morphemes a pattern consumes at index i, or 0 if it doesn't match. */
export function matchPattern(pattern: Cond[], morphs: Morpheme[], i: number): number {
  let j = i;
  for (const c of pattern) {
    if (j < morphs.length && condMatch(c, morphs[j], morphs[j - 1])) j++;
    else if (!c.opt) return 0;
  }
  return j - i;
}

/** The particle entry that fits a morpheme best: more specific POS conditions win. */
export function lookupParticle(m: Morpheme): GrammarInfo | null {
  let best: ParticleEntry | null = null;
  let bestScore = -1;
  for (const e of D.particles) {
    if (!has(e.s, m.surface) || !has(e.p ?? '助詞', m.pos) || !has(e.d, m.posDetail) || !has(e.d2, m.posDetail2)) continue;
    const score = (e.d ? 2 : 0) + (e.d2 ? 1 : 0);
    if (score > bestScore) (best = e), (bestScore = score);
  }
  return best ? info(best, 'case') : null;
}

function lookupAux(table: AuxEntry[], m: Morpheme, prev: Morpheme | undefined): GrammarInfo | null {
  const e = table.find((x) => has(x.b, m.basic) && has(x.p, m.pos));
  if (!e) return null;
  if (prev && e.after?.[prev.basic]) return info(e.after[prev.basic], 'infl');
  if (e.forms && m.cForm) {
    const f = Object.keys(e.forms).find((k) => m.cForm!.startsWith(k));
    if (f) return info(e.forms[f], 'infl');
  }
  return info(e, 'infl');
}

/** Short English name for a predicate's class. */
export function headClassOf(m: Morpheme): string | null {
  if (m.pos === '名詞') return m.posDetail === '形容動詞語幹' ? 'na-adjective' : 'noun';
  const c = D.verbClasses.find((v) => (m.cType ?? '').startsWith(v.prefix));
  return c?.label ?? (m.pos === '形容詞' ? 'i-adjective' : m.pos === '動詞' ? 'verb' : null);
}

const TAIL_CONNECTIVES = new Set(['て', 'で', 'ば', 'ても', 'でも', 'ながら', 'ちゃ', 'じゃ', 'つつ', 'たり', 'だり']);

interface Unit {
  /** Morpheme range [a, b). */
  a: number;
  b: number;
  phrase?: PhraseEntry;
}

function isTail(u: Unit, morphs: Morpheme[]): boolean {
  if (u.phrase) return !!u.phrase.attach;
  const m = morphs[u.a];
  if (m.pos === '助動詞') return true;
  if (m.pos === '動詞') return m.posDetail === '接尾' || m.posDetail === '非自立';
  if (m.pos === '形容詞') return m.posDetail === '非自立' || m.posDetail === '接尾';
  if (m.pos === '助詞') return (m.posDetail === '接続助詞' || m.posDetail === '並立助詞') && TAIL_CONNECTIVES.has(m.surface);
  return false;
}

function isHead(m: Morpheme): boolean {
  if (m.pos === '動詞') return m.posDetail !== '接尾';
  if (m.pos === '形容詞' || m.pos === '助動詞') return true;
  // Any noun can head a chain (雨|だ|った); only nouns followed by a tail become one.
  return m.pos === '名詞' && m.posDetail !== '非自立' && m.posDetail !== '接尾' && m.posDetail !== '特殊';
}

function stepFor(u: Unit, morphs: Morpheme[]): ChainStep {
  const surface = morphs.slice(u.a, u.b).map((m) => m.surface).join('');
  if (u.phrase) return { surface, lookup: surface, info: info(u.phrase, 'phrase') };
  const m = morphs[u.a];
  const prev = morphs[u.a - 1];
  const found =
    (m.pos === '助動詞' && lookupAux(D.aux, m, prev)) ||
    (m.pos !== '助詞' && (lookupAux(D.aux, m, prev) ?? lookupAux(D.auxVerbs, m, prev))) ||
    (m.pos === '助詞' && lookupParticle(m)) ||
    null;
  return {
    surface,
    lookup: m.basic && m.basic !== '*' ? m.basic : surface,
    info: found
      ? { ...found, role: found.role === 'phrase' ? 'phrase' : 'infl' }
      : { id: `unknown-${m.basic}`, label: m.basic, short: m.basic, explain: 'No explanation written for this ending yet.', role: 'infl' },
  };
}

/** Grammar spans for a tokenized text. Char offsets count code points, like Analysis.tokens. */
export function analyzeGrammar(morphs: Morpheme[]): GrammarSpan[] {
  const starts: number[] = [];
  let pos = 0;
  for (const m of morphs) {
    starts.push(pos);
    pos += [...m.surface].length;
  }
  const charStart = (mi: number) => (mi < morphs.length ? starts[mi] : pos);
  const text = (a: number, b: number) => morphs.slice(a, b).map((m) => m.surface).join('');

  // 1. Units: set phrases (longest match, earlier entry on ties) or single morphemes.
  const units: Unit[] = [];
  for (let i = 0; i < morphs.length; ) {
    let best: PhraseEntry | undefined;
    let bestLen = 0;
    for (const p of D.phrases) {
      const n = matchPattern(p.pattern, morphs, i);
      if (n > bestLen) (best = p), (bestLen = n);
    }
    if (best) units.push({ a: i, b: i + bestLen, phrase: best });
    else units.push({ a: i, b: i + 1 });
    i += bestLen || 1;
  }

  // 2. Chains and particles.
  const out: GrammarSpan[] = [];
  const push = (a: number, b: number, s: Omit<GrammarSpan, 'start' | 'length' | 'surface'>) =>
    out.push({ start: charStart(a), length: charStart(b) - charStart(a), surface: text(a, b), ...s });

  for (let ui = 0; ui < units.length; ui++) {
    const u = units[ui];
    const m = morphs[u.a];
    if (!u.phrase && isHead(m)) {
      let k = ui + 1;
      while (k < units.length && isTail(units[k], morphs)) k++;
      const tails = units.slice(ui + 1, k);
      const steps = tails.map((t) => stepFor(t, morphs));
      const aux = m.pos === '助動詞';
      if (aux) steps.unshift(stepFor(u, morphs));
      // A する verb after a サ変 noun is one predicate: 勉強|し|ます → 勉強する.
      const suru = m.pos === '動詞' && m.basic === 'する' && morphs[u.a - 1]?.posDetail === 'サ変接続';
      const head = aux ? '' : (suru ? morphs[u.a - 1].surface : '') + m.surface;
      const headBasic = aux ? '' : (suru ? morphs[u.a - 1].surface : '') + (m.basic !== '*' ? m.basic : m.surface);
      const headClass = aux ? null : suru ? 'irregular する verb' : headClassOf(m);
      const chain = (s: ChainStep[]): GrammarChain => ({ head, headBasic, headClass, steps: s });
      const role: GrammarRole = steps.some((s) => s.info.role === 'phrase') ? 'phrase' : 'infl';
      if (steps.length) {
        const a = aux ? u.a : tails[0].a;
        push(a, tails.length ? tails[tails.length - 1].b : u.b, { role, kind: 'chain', chain: chain(steps) });
        ui = k - 1;
        continue;
      }
      // A bare imperative (行け, 見ろ) explains its own form.
      const form = m.pos === '動詞' && D.headForms.find((h) => (m.cForm ?? '').startsWith(h.f));
      if (form) push(u.a, u.b, { role: 'infl', kind: 'chain', chain: chain([{ surface: m.surface, lookup: headBasic, info: info(form, 'infl') }]) });
      continue;
    }
    if (u.phrase) {
      push(u.a, u.b, { role: 'phrase', kind: 'phrase', info: info(u.phrase, 'phrase') });
      continue;
    }
    if (m.pos === '助詞' || (m.pos === '名詞' && m.posDetail === '非自立')) {
      const p = lookupParticle(m);
      if (p) push(u.a, u.b, { role: p.role, kind: 'particle', info: p });
    }
  }
  return out;
}

/** Per char: index into spans, or -1. */
export function grammarIndex(spans: GrammarSpan[], nChars: number): Int32Array {
  const at = new Int32Array(nChars).fill(-1);
  spans.forEach((s, si) => {
    for (let j = s.start; j < s.start + s.length && j < nChars; j++) at[j] = si;
  });
  return at;
}

/** "eat → can / be ~ed → not → past" */
export function chainSummary(c: GrammarChain, headMeaning?: string | null): string {
  const parts = c.steps.map((s) => s.info.short ?? s.info.label);
  if (c.headBasic) parts.unshift(headMeaning || c.headBasic);
  return parts.join(' → ');
}
