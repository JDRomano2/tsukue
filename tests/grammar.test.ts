import { describe, expect, it } from 'vitest';
import type { Morpheme } from '../src/analysis';
import { analyzeGrammar, chainSummary, grammarIndex, GUIDES, lookupParticle, type GrammarSpan } from '../src/grammar';
import { grammarTipHtml } from '../src/grammar-view';
import { buildTokenizer, type Tokenize } from '../src/tokenizer';
import data from '../src/grammar-data.json';

const m = (surface: string, pos: string, posDetail: string, extra: Partial<Morpheme> = {}): Morpheme => ({
  surface, basic: surface, pos, posDetail, ...extra,
});

describe('grammar table', () => {
  it('has unique ids and only known guide keys and roles', () => {
    const all = [...data.particles, ...data.aux, ...data.auxVerbs, ...data.phrases, ...data.headForms];
    const ids = all.flatMap((e) => [e.id, ...Object.values((e as { forms?: Record<string, { id: string }> }).forms ?? {}).map((f) => f.id), ...Object.values((e as { after?: Record<string, { id: string }> }).after ?? {}).map((f) => f.id)]);
    expect(new Set(ids).size).toBe(ids.length);
    for (const e of all) {
      if ('guide' in e && e.guide) expect(GUIDES[e.guide as string], `${e.id} guide`).toBeDefined();
      expect(e.explain.length, e.id).toBeGreaterThan(10);
    }
    for (const p of data.particles) if ('role' in p) expect(Object.keys(data.roles)).toContain(p.role);
  });

  it('links guides to Tae Kim lesson URLs', () => {
    expect(GUIDES.compound.url).toBe('https://guidetojapanese.org/learn/grammar/compound');
  });
});

describe('particle lookup (hand-built morphemes)', () => {
  it('tells から "because" from から "from" by POS subtype', () => {
    expect(lookupParticle(m('から', '助詞', '接続助詞'))?.id).toBe('kara-because');
    expect(lookupParticle(m('から', '助詞', '格助詞', { posDetail2: '一般' }))?.id).toBe('kara-from');
  });

  it('uses the second subtype when it matters (と quoting vs with)', () => {
    expect(lookupParticle(m('と', '助詞', '格助詞', { posDetail2: '引用' }))?.id).toBe('to-quote');
    expect(lookupParticle(m('と', '助詞', '格助詞', { posDetail2: '一般' }))?.id).toBe('to-with');
    expect(lookupParticle(m('と', '助詞', '接続助詞'))?.id).toBe('to-if');
  });

  it('returns null for unknown particles', () => {
    expect(lookupParticle(m('ぞなもし', '助詞', '終助詞'))).toBeNull();
  });

  it('builds a chain from conjugation tags without the tokenizer', () => {
    const morphs = [
      m('食べ', '動詞', '自立', { basic: '食べる', cType: '一段', cForm: '未然形' }),
      m('られ', '動詞', '接尾', { basic: 'られる', cType: '一段', cForm: '未然形' }),
      m('なかっ', '助動詞', '*', { basic: 'ない', cType: '特殊・ナイ', cForm: '連用タ接続' }),
      m('た', '助動詞', '*', { basic: 'た', cType: '特殊・タ', cForm: '基本形' }),
    ];
    const [s] = analyzeGrammar(morphs);
    expect(s).toMatchObject({ start: 2, length: 6, surface: 'られなかった', kind: 'chain', role: 'infl' });
    expect(chainSummary(s.chain!, 'eat')).toBe('eat → can / be ~ed → not → past');
  });

  it('maps spans to chars', () => {
    const at = grammarIndex([{ start: 1, length: 2 } as GrammarSpan], 4);
    expect([...at]).toEqual([-1, 0, 0, -1]);
  });
});

// Real kuromoji output for whole sentences.
describe('grammar from the real tokenizer', async () => {
  const fs: { readFile(p: URL): Promise<Uint8Array> } = await import('node:fs/promises' as string);
  const dir = new URL('../node_modules/kuromoji/dict/', import.meta.url);
  let tokenize: Tokenize;
  const g = (text: string) => analyzeGrammar(tokenize(text));
  const find = (text: string, surface: string) => g(text).find((s) => s.surface === surface);

  it('loads the dictionary', async () => {
    tokenize = await buildTokenizer(async (f) => {
      const b = await fs.readFile(new URL(f, dir));
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    });
  }, 60_000);

  it('explains から as "because" after a clause and "from" after a place', () => {
    expect(find('雨だから行かない。', 'から')?.info?.id).toBe('kara-because');
    expect(find('東京から来た。', 'から')?.info?.id).toBe('kara-from');
  });

  it('separates subject が from "but" が', () => {
    const spans = g('猫が好きだが犬は嫌いだ。').filter((s) => s.surface === 'が');
    expect(spans.map((s) => s.info?.id)).toEqual(['ga-subject', 'ga-but']);
  });

  it('breaks down 食べられなかった', () => {
    const s = find('食べられなかった。', 'られなかった')!;
    expect(s.chain).toMatchObject({ head: '食べ', headBasic: '食べる', headClass: 'ichidan (ru-verb)' });
    expect(s.chain!.steps.map((x) => x.info.id)).toEqual(['rareru-passive', 'nakatta', 'ta-past']);
  });

  it('reads polite negative past and する verbs', () => {
    expect(chainSummary(find('来ませんでした。', 'ませんでした')!.chain!)).toBe('来る → (polite) → not → (polite) → past');
    const s = find('勉強しました。', 'ました')!;
    expect(s.chain).toMatchObject({ head: '勉強し', headBasic: '勉強する', headClass: 'irregular する verb' });
  });

  it.each([
    ['本を読んでいます。', 'でいます', ['te-iru', 'masu-polite']],
    ['行かなければならない。', 'なければならない', ['nakereba-naranai']],
    ['雨かもしれない。', 'かもしれない', ['kamoshirenai']],
    ['食べてもいい。', 'てもいい', ['temo-ii']],
    ['行ってはいけない。', 'てはいけない', ['tewa-ikenai']],
    ['泳ぐことができる。', 'ことができる', ['koto-ga-dekiru']],
    ['食べたことがある。', 'たことがある', ['ta-koto-ga-aru']],
    ['行った方がいい。', 'た方がいい', ['ta-hou-ga-ii']],
    ['行かないでください。', 'ないでください', ['naide-kudasai']],
    ['食べちゃった。', 'ちゃった', ['chau', 'ta-past']],
    ['行くんです。', 'んです', ['noda']],
  ])('set phrase in %s', (text, surface, ids) => {
    const s = find(text, surface);
    expect(s?.role).toBe('phrase');
    expect(s!.chain!.steps.map((x) => x.info.id)).toEqual(ids);
  });

  it('tells hearsay そうだ from "looks like" そうだ', () => {
    expect(find('行くそうだ。', 'そうだ')!.chain!.steps[0].info.id).toBe('sou-hearsay');
    expect(find('降りそうだ。', 'そうだ')!.chain!.steps[0].info.id).toBe('sou-looks');
  });

  it('uses conjugated forms: たら, なら, volitional, na-adjective な', () => {
    expect(find('行ったら', 'たら')!.chain!.steps[0].info.id).toBe('tara-if');
    expect(find('雨なら', 'なら')!.chain!.steps[0].info.id).toBe('nara-if');
    expect(find('行こう', 'う')!.chain!.steps[0].info.id).toBe('u-volitional');
    expect(find('雨でしょう', 'でしょう')!.chain!.steps.map((x) => x.info.id)).toEqual(['desho', 'u-presumptive']);
    expect(find('静かな部屋', 'な')!.chain!.steps[0].info.id).toBe('na-link');
  });

  it('explains a bare imperative', () => {
    expect(find('行けよ', '行け')!.chain!.steps[0].info.id).toBe('form-imperative');
  });

  it('keeps spans in order, inside the text, without overlaps', () => {
    const text = 'ある日の暮方の事である。一人の下人が、羅生門の下で雨やみを待っていた。広い門の下には、この男のほかに誰もいない。';
    const spans = g(text);
    expect(spans.length).toBeGreaterThan(10);
    let end = 0;
    for (const s of spans) {
      expect(s.start).toBeGreaterThanOrEqual(end);
      expect([...text].slice(s.start, s.start + s.length).join('')).toBe(s.surface);
      end = s.start + s.length;
    }
  });

  it('renders an escaped tooltip with guide and JMdict links', () => {
    const s = find('食べられなかった。', 'られなかった')!;
    const html = grammarTipHtml(s, (w) => (w === '食べる' ? 'eat <b>' : null));
    expect(html).toContain('eat &lt;b&gt;');
    expect(html).toContain('https://guidetojapanese.org/learn/grammar/potential');
    expect(html).toContain('https://jisho.org/search/' + encodeURIComponent('られる'));
  });
});
