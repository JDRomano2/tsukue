import Tokenizer from 'kuromoji/src/Tokenizer.js';
import DynamicDictionaries from 'kuromoji/src/dict/DynamicDictionaries.js';
import type { Morpheme } from './analysis';

/** Fetches one kuromoji dictionary file (e.g. "base.dat.gz") as raw bytes. */
export type DictLoader = (file: string) => Promise<ArrayBuffer>;

export const DICT_FILES = [
  'base.dat.gz',
  'check.dat.gz',
  'tid.dat.gz',
  'tid_pos.dat.gz',
  'tid_map.dat.gz',
  'cc.dat.gz',
  'unk.dat.gz',
  'unk_pos.dat.gz',
  'unk_map.dat.gz',
  'unk_char.dat.gz',
  'unk_compat.dat.gz',
  'unk_invoke.dat.gz',
] as const;

/**
 * Gunzip unless the bytes are already plain. A server that labels .gz files with
 * Content-Encoding: gzip makes the browser decompress them before we see them.
 */
export async function gunzipIfNeeded(buf: ArrayBuffer): Promise<ArrayBuffer> {
  const b = new Uint8Array(buf);
  if (b.length < 2 || b[0] !== 0x1f || b[1] !== 0x8b) return buf;
  const stream = new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export type Tokenize = (text: string) => Morpheme[];

type DictFile = (typeof DICT_FILES)[number];

/** Files whose zero padding can go: kuromoji reads them through ByteBuffer, which returns 0 past the end. */
const TRIMMABLE = new Set<DictFile>(['tid.dat.gz', 'unk.dat.gz', 'unk_pos.dat.gz', 'unk_map.dat.gz']);

/**
 * kuromoji writes several files at a fixed capacity, so they end in megabytes of zeros
 * (unk.dat and unk_pos.dat are 10 MB each for under 2 KB of data). Copy out just the data.
 */
export function trimZeros(buf: ArrayBuffer): ArrayBuffer {
  const n = dataLength(new Uint8Array(buf));
  return n === buf.byteLength ? buf : buf.slice(0, n);
}

/** Length without trailing zero bytes. */
function dataLength(b: Uint8Array): number {
  let n = b.length;
  while (n > 0 && b[n - 1] === 0) n--;
  return n;
}

/**
 * kuromoji parses tid_map.dat (surface-form id -> token ids) into a plain object of arrays, about
 * 60 MB of heap for 326k keys. This serves the same `target_map[id]` lookups straight from the file:
 * an Int32Array laid out as [keyCount, (key, n, id1 … idn)*], plus an index from key to offset.
 */
export function packedTargetMap(buf: ArrayBuffer): Record<number, Int32Array | undefined> {
  const a = new Int32Array(buf, 0, buf.byteLength >> 2);
  const offsets = new Int32Array(a[0]);
  let maxKey = -1;
  for (let i = 0, p = 1; i < offsets.length; i++, p += 2 + a[p + 1]) {
    offsets[i] = p;
    maxKey = Math.max(maxKey, a[p]);
  }
  const at = new Int32Array(maxKey + 1).fill(-1);
  for (const p of offsets) at[a[p]] = p + 1;
  return new Proxy({} as Record<number, Int32Array | undefined>, {
    get(_, key) {
      const p = at[Number(key)];
      return p == null || p < 0 ? undefined : a.subarray(p + 1, p + 1 + a[p]);
    },
  });
}

/** Bytes per tid.dat entry: left id, right id, cost (int16 each), then the int32 offset of its features. */
const TID_ENTRY = 10;
/** Features kept: surface, pos, pos details 1–3, conjugation type and form, basic form. Reading and pronunciation go. */
const KEPT_FEATURES = 8;

/**
 * tid_pos.dat holds each word's features as a 0-terminated "surface,pos,…,basic,reading,pronunciation"
 * string (36 MB). Nothing here reads the last two fields, so this compacts the strings without them
 * (19 MB, rewriting `pos` in place) and points each tid.dat entry (patched in place) at its new string.
 */
export function dropReadings(tid: Uint8Array, pos: Uint8Array): Uint8Array<ArrayBuffer> {
  const len = dataLength(pos);
  const oldStart: number[] = [];
  const newStart: number[] = [];
  let w = 0;
  for (let r = 0; r < len; ) {
    let end = pos.indexOf(0, r);
    if (end < 0 || end > len) end = len;
    let cut = end;
    for (let i = r, commas = 0; i < end; i++) {
      if (pos[i] === 0x2c && ++commas === KEPT_FEATURES) {
        cut = i;
        break;
      }
    }
    oldStart.push(r);
    newStart.push(w);
    pos.copyWithin(w, r, cut); // w <= r, so this never overwrites unread bytes
    w += cut - r;
    pos[w++] = 0;
    r = end + 1;
  }
  const view = new DataView(tid.buffer, tid.byteOffset, tid.byteLength);
  for (let e = 0; e + TID_ENTRY <= tid.length; e += TID_ENTRY) {
    const old = view.getInt32(e + 6, true);
    // Entries point at string starts in order, so a binary search finds each one.
    let lo = 0;
    let hi = oldStart.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (oldStart[mid] <= old) lo = mid;
      else hi = mid - 1;
    }
    if (oldStart[lo] === old) view.setInt32(e + 6, newStart[lo], true);
  }
  return pos.slice(0, w);
}

/** Build an IPADIC tokenizer from kuromoji's dictionary files. */
export async function buildTokenizer(load: DictLoader): Promise<Tokenize> {
  // Download in parallel (18 MB), but unpack one file at a time so only one full-size file
  // (up to 42 MB) is in memory besides what is kept.
  const packed: (ArrayBuffer | null)[] = await Promise.all(DICT_FILES.map(load));
  const bufs = new Map<DictFile, ArrayBuffer>();
  for (const [i, f] of DICT_FILES.entries()) {
    const raw = await gunzipIfNeeded(packed[i]!);
    packed[i] = null;
    if (f === 'tid_pos.dat.gz') bufs.set(f, dropReadings(new Uint8Array(bufs.get('tid.dat.gz')!), new Uint8Array(raw)).buffer);
    else bufs.set(f, TRIMMABLE.has(f) ? trimZeros(raw) : raw);
  }
  const get = (f: DictFile) => bufs.get(f)!;
  const u8 = (f: DictFile) => new Uint8Array(get(f));
  const dic = new DynamicDictionaries();
  dic.loadTrie(new Int32Array(get('base.dat.gz')), new Int32Array(get('check.dat.gz')));
  dic.token_info_dictionary.loadDictionary(u8('tid.dat.gz'));
  dic.token_info_dictionary.loadPosVector(u8('tid_pos.dat.gz'));
  dic.token_info_dictionary.target_map = packedTargetMap(get('tid_map.dat.gz'));
  dic.loadConnectionCosts(new Int16Array(get('cc.dat.gz')));
  dic.loadUnknownDictionaries(
    u8('unk.dat.gz'),
    u8('unk_pos.dat.gz'),
    u8('unk_map.dat.gz'),
    u8('unk_char.dat.gz'),
    new Uint32Array(get('unk_compat.dat.gz')),
    u8('unk_invoke.dat.gz'),
  );
  bufs.clear();
  const tokenizer = new Tokenizer(dic);
  return (text: string) => {
    const out: Morpheme[] = [];
    // Tokenize line by line: keeps the lattice small on whole novels, and newlines are kept as-is.
    for (const line of text.split(/(\n)/)) {
      if (!line) continue;
      if (line === '\n') {
        out.push({ surface: '\n', basic: '\n', pos: '記号', posDetail: '空白' });
        continue;
      }
      for (const t of tokenizer.tokenize(line)) {
        const m: Morpheme = { surface: t.surface_form, basic: t.basic_form, pos: t.pos, posDetail: t.pos_detail_1 };
        if (t.pos_detail_2 && t.pos_detail_2 !== '*') m.posDetail2 = t.pos_detail_2;
        if (t.conjugated_type && t.conjugated_type !== '*') m.cType = t.conjugated_type;
        if (t.conjugated_form && t.conjugated_form !== '*') m.cForm = t.conjugated_form;
        out.push(m);
      }
    }
    return out;
  };
}
