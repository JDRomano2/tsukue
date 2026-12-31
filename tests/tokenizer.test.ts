import { describe, expect, it } from 'vitest';
import Tokenizer from 'kuromoji/src/Tokenizer.js';
import DynamicDictionaries from 'kuromoji/src/dict/DynamicDictionaries.js';
import { DICT_FILES, buildTokenizer, dropReadings, gunzipIfNeeded, packedTargetMap, trimZeros, type Tokenize } from '../src/tokenizer';
import { BUILTIN_TEXTS } from '../src/builtin-texts';

const dir = new URL('../node_modules/kuromoji/dict/', import.meta.url);
// No @types/node here, so Node's fs is imported untyped, as in the other tokenizer tests.
const fs: { readFile(p: URL): Promise<Uint8Array> } = await import('node:fs/promises' as string);
const load = async (f: string) => {
  const b = await fs.readFile(new URL(f, dir));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};

describe('trimZeros', () => {
  it('drops trailing zero bytes only', () => {
    const t = trimZeros(new Uint8Array([1, 0, 2, 0, 0, 0]).buffer);
    expect([...new Uint8Array(t)]).toEqual([1, 0, 2]);
    const same = new Uint8Array([1, 2]).buffer;
    expect(trimZeros(same)).toBe(same);
  });
});

describe('dropReadings', () => {
  it('cuts reading and pronunciation and repoints each entry at its shortened features', () => {
    const enc = new TextEncoder();
    const a = 'あ,感動詞,*,*,*,*,*,あ,ア,ア';
    const b = '食べる,動詞,自立,*,*,一段,基本形,食べる,タベル,タベル';
    const pos = new Uint8Array([...enc.encode(a), 0, ...enc.encode(b), 0]);
    const tid = new Uint8Array(20);
    const v = new DataView(tid.buffer);
    v.setInt16(0, 7, true);
    v.setInt32(6, 0, true);
    v.setInt32(16, enc.encode(a).length + 1, true);
    const out = dropReadings(tid, pos);
    const str = (at: number) => new TextDecoder().decode(out.subarray(at, out.indexOf(0, at)));
    expect(str(v.getInt32(6, true))).toBe('あ,感動詞,*,*,*,*,*,あ');
    expect(str(v.getInt32(16, true))).toBe('食べる,動詞,自立,*,*,一段,基本形,食べる');
    expect(v.getInt16(0, true)).toBe(7);
  });
});

describe('packedTargetMap', () => {
  it('serves the same lookups as kuromoji\'s parsed map', () => {
    // [keyCount, key, n, ids…] then zero padding, as kuromoji writes tid_map.dat
    const buf = new Int32Array([3, 0, 2, 10, 14, 5, 1, 99, 7, 3, 1, 2, 3, 0, 0, 0, 0]).buffer;
    const m = packedTargetMap(buf);
    expect([...m[0]!]).toEqual([10, 14]);
    expect([...m[5]!]).toEqual([99]);
    expect([...m[7]!]).toEqual([1, 2, 3]);
    expect(m[1]).toBeUndefined();
    expect(m[1000]).toBeUndefined();
  });
});

/** kuromoji's own loading path, as the app used before the memory changes. */
async function stockTokenizer(): Promise<Tokenizer> {
  const bufs = await Promise.all(DICT_FILES.map(async (f) => gunzipIfNeeded(await load(f))));
  const get = (f: (typeof DICT_FILES)[number]) => bufs[DICT_FILES.indexOf(f)];
  const u8 = (f: (typeof DICT_FILES)[number]) => new Uint8Array(get(f));
  const dic = new DynamicDictionaries() as DynamicDictionaries & {
    loadTokenInfoDictionaries(a: Uint8Array, b: Uint8Array, c: Uint8Array): void;
  };
  dic.loadTrie(new Int32Array(get('base.dat.gz')), new Int32Array(get('check.dat.gz')));
  dic.loadTokenInfoDictionaries(u8('tid.dat.gz'), u8('tid_pos.dat.gz'), u8('tid_map.dat.gz'));
  dic.loadConnectionCosts(new Int16Array(get('cc.dat.gz')));
  dic.loadUnknownDictionaries(u8('unk.dat.gz'), u8('unk_pos.dat.gz'), u8('unk_map.dat.gz'), u8('unk_char.dat.gz'), new Uint32Array(get('unk_compat.dat.gz')), u8('unk_invoke.dat.gz'));
  return new Tokenizer(dic);
}

describe('compact dictionary loading', () => {
  let ours: Tokenize;
  let stock: Tokenizer;
  it('loads both dictionaries', async () => {
    [ours, stock] = await Promise.all([buildTokenizer(load), stockTokenizer()]);
  }, 60_000);

  it('tokenizes exactly like kuromoji\'s own loader', () => {
    const extra = ['ＡＢＣ123とｶﾀｶﾅ、😀絵文字。', '𠮷野家で食べた', 'ーー〜〜', '漢字かなカナabcＡＢＣ１２３', '　\t'];
    for (const text of [...BUILTIN_TEXTS.map((t) => t.text), ...extra]) {
      const want = text
        .split(/(\n)/)
        .filter((l) => l && l !== '\n')
        .flatMap((l) => stock.tokenize(l).map((t) => [t.surface_form, t.basic_form, t.pos, t.pos_detail_1, t.pos_detail_2, t.conjugated_type, t.conjugated_form].join('|')));
      const got = ours(text)
        .filter((m) => m.surface !== '\n')
        .map((m) => [m.surface, m.basic, m.pos, m.posDetail, m.posDetail2 ?? '*', m.cType ?? '*', m.cForm ?? '*'].join('|'));
      expect(got).toEqual(want);
    }
  });
});
