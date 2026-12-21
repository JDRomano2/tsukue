import { BUILTIN_TEXTS } from './builtin-texts';

export interface Sample {
  title: string;
  source: string;
  url?: string;
  text: string;
  /** Reader extras: books track position, lyrics get a line-by-line panel. */
  kind?: 'book' | 'lyrics';
}

export interface AozoraWork {
  id: string;
  title: string;
  author: string;
  path: string; // cards/<author>/files/<name>
}

/**
 * Public-domain works from Aozora Bunko, fetched from the aozorahack/aozorabunko_text
 * mirror on GitHub (served with CORS; files are Shift_JIS).
 */
export const AOZORA_WORKS: AozoraWork[] = [
  { id: 'kumo', title: '蜘蛛の糸', author: '芥川龍之介', path: 'cards/000879/files/92_ruby_164' },
  { id: 'chumon', title: '注文の多い料理店', author: '宮沢賢治', path: 'cards/000081/files/43754_ruby_17594' },
  { id: 'rashomon', title: '羅生門', author: '芥川龍之介', path: 'cards/000879/files/127_ruby_150' },
  { id: 'melos', title: '走れメロス', author: '太宰治', path: 'cards/000035/files/1567_ruby_4948' },
  { id: 'ginga', title: '銀河鉄道の夜', author: '宮沢賢治', path: 'cards/000081/files/456_ruby_145' },
  { id: 'botchan', title: '坊っちゃん', author: '夏目漱石', path: 'cards/000148/files/752_ruby_2438' },
  { id: 'kokoro', title: 'こころ', author: '夏目漱石', path: 'cards/000148/files/773_ruby_5968' },
  { id: 'neko', title: '吾輩は猫である', author: '夏目漱石', path: 'cards/000148/files/789_ruby_5639' },
];

/** Strip Aozora Bunko markup: header notes, ruby 《》, ruby start ｜, editor notes ［＃…］, colophon. */
export function cleanAozora(raw: string): string {
  let t = raw.replace(/\r\n/g, '\n');
  const parts = t.split(/-{20,}/);
  if (parts.length >= 3) t = parts.slice(2).join('-');
  t = t.split(/\n底本：/)[0];
  return t
    .replace(/《[^》]*》/g, '')
    .replace(/｜/g, '')
    .replace(/※?［＃[^］]*］/g, '')
    .trim();
}

export async function fetchAozora(work: AozoraWork): Promise<Sample> {
  const name = work.path.split('/').pop();
  const url = `https://raw.githubusercontent.com/aozorahack/aozorabunko_text/master/${work.path}/${name}.txt`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Aozora Bunko fetch failed (${res.status})`);
  const buf = await res.arrayBuffer();
  const text = cleanAozora(new TextDecoder('shift_jis').decode(buf));
  const card = work.path.replace(/\/files\/(\d+)_.*/, '/card$1.html');
  return {
    title: `${work.title}（${work.author}）`,
    source: 'Aozora Bunko',
    url: `https://www.aozora.gr.jp/${card}`,
    text,
  };
}

type Wiki = 'wikipedia' | 'wikinews';

async function wikiQuery(wiki: Wiki, params: Record<string, string>): Promise<Sample> {
  const host = wiki === 'wikipedia' ? 'ja.wikipedia.org' : 'ja.wikinews.org';
  const q = new URLSearchParams({
    action: 'query',
    format: 'json',
    formatversion: '2',
    origin: '*',
    prop: 'extracts',
    explaintext: '1',
    redirects: '1',
    ...params,
  });
  const res = await fetch(`https://${host}/w/api.php?${q}`);
  if (!res.ok) throw new Error(`${host} request failed (${res.status})`);
  const json = await res.json();
  const page = json?.query?.pages?.find((p: { extract?: string }) => p.extract && p.extract.length > 40);
  if (!page) throw new Error('No article text found. Try again or pick another source.');
  return {
    title: page.title,
    source: wiki === 'wikipedia' ? 'Japanese Wikipedia' : 'Japanese Wikinews',
    url: `https://${host}/wiki/${encodeURIComponent(page.title)}`,
    text: tidyWiki(page.extract),
  };
}

/** Drop section headings markup and reference-only trailing sections. */
function tidyWiki(t: string): string {
  const cut = t.search(/\n==+\s*(脚注|出典|参考文献|関連項目|外部リンク|情報源)\s*==+/);
  if (cut > 0) t = t.slice(0, cut);
  return t.replace(/^==+\s*(.*?)\s*==+$/gm, '$1').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Random article with enough text to be interesting. Full-page extracts come one page per
 * request, and many random pages are stubs, so retry a few times and keep the longest.
 */
async function randomWiki(wiki: Wiki, minChars = 400): Promise<Sample> {
  let best: Sample | undefined;
  for (let i = 0; i < 4; i++) {
    const s = await wikiQuery(wiki, { generator: 'random', grnnamespace: '0', grnlimit: '1' }).catch(() => undefined);
    if (s && (!best || s.text.length > best.text.length)) best = s;
    if (best && best.text.length >= minChars) break;
  }
  if (!best) throw new Error('Could not reach Wikimedia. Check your connection and try again.');
  return best;
}

export const randomWikipedia = () => randomWiki('wikipedia');
export const randomWikinews = () => randomWiki('wikinews', 200);

export async function wikipediaArticle(title: string): Promise<Sample> {
  return wikiQuery('wikipedia', { titles: title.trim() });
}

export function builtinSamples(): Sample[] {
  return BUILTIN_TEXTS.map((b) => ({
    title: `${b.title}（${b.author}）`,
    source: 'Built-in sample (Aozora Bunko, public domain)',
    text: b.text,
  }));
}
