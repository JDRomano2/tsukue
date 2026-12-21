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

/** Build an IPADIC tokenizer from kuromoji's dictionary files. */
export async function buildTokenizer(load: DictLoader): Promise<Tokenize> {
  const bufs = await Promise.all(DICT_FILES.map(async (f) => gunzipIfNeeded(await load(f))));
  const get = (f: (typeof DICT_FILES)[number]) => bufs[DICT_FILES.indexOf(f)];
  const u8 = (f: (typeof DICT_FILES)[number]) => new Uint8Array(get(f));
  const dic = new DynamicDictionaries();
  dic.loadTrie(new Int32Array(get('base.dat.gz')), new Int32Array(get('check.dat.gz')));
  dic.loadTokenInfoDictionaries(u8('tid.dat.gz'), u8('tid_pos.dat.gz'), u8('tid_map.dat.gz'));
  dic.loadConnectionCosts(new Int16Array(get('cc.dat.gz')));
  dic.loadUnknownDictionaries(
    u8('unk.dat.gz'),
    u8('unk_pos.dat.gz'),
    u8('unk_map.dat.gz'),
    u8('unk_char.dat.gz'),
    new Uint32Array(get('unk_compat.dat.gz')),
    u8('unk_invoke.dat.gz'),
  );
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
