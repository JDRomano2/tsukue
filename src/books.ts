// Book import for the reader (idea 9): EPUB and plain-text files, split into chapters, with a
// quick per-chapter kanji coverage. Pure apart from DecompressionStream, which browsers and Node have.
import { ITERATION_MARK, isKanji, kanjiStatusOf, type KanjiStatus, type Knowledge, type Scenario } from './analysis';
import { cleanAozora } from './samples';

export interface Chapter {
  title: string;
  text: string;
}
export interface Book {
  title: string;
  author: string;
  format: 'epub' | 'txt';
  chapters: Chapter[];
}

/** Longest chapter handed to the reader in one piece; longer ones are split at paragraphs. */
export const CHAPTER_MAX = 20_000;

// ---------- zip ----------
async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Read every file of a zip archive (stored or deflated entries), keyed by path. */
export async function unzip(buf: Uint8Array): Promise<Map<string, Uint8Array>> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Not a zip file (no central directory).');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = new Map<string, Uint8Array>();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Corrupt zip central directory.');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const lNameLen = dv.getUint16(local + 26, true);
    const lExtraLen = dv.getUint16(local + 28, true);
    const start = local + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + csize);
    if (method === 0) out.set(name, raw);
    else if (method === 8) out.set(name, await inflateRaw(raw));
    // other methods (rare in EPUB) are skipped
  }
  return out;
}

// ---------- text helpers ----------
const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ensp: ' ', emsp: '　', hellip: '…', mdash: '—', ndash: '–' };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}

/** XHTML to plain text: drops ruby readings (rt/rp), scripts and styles; block elements become line breaks. */
export function htmlToText(html: string): string {
  const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? html;
  const t = body
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|rt|rp|head)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\b[^>]*\/?>/gi, '\n')
    .replace(/<\/(p|div|h[1-6]|li|tr|section|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(t)
    .replace(/[ \t\r\f\v]+/g, (m) => (m.includes('　') ? m : ' '))
    .split('\n')
    .map((l) => l.trim())
    .filter((l, i, a) => l || (i > 0 && a[i - 1]))
    .join('\n')
    .trim();
}

/** UTF-8 (with or without BOM, or UTF-16 with BOM), else Shift_JIS, which older Japanese text files use. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, '');
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}

const attr = (tag: string, name: string) => tag.match(new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'i'))?.slice(2).find((x) => x != null) ?? null;
const dirOf = (p: string) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/') + 1) : '');
function joinPath(base: string, rel: string): string {
  const parts = (base + decodeURIComponent(rel.split('#')[0])).split('/');
  const out: string[] = [];
  for (const s of parts) {
    if (s === '..') out.pop();
    else if (s !== '.' && s !== '') out.push(s);
  }
  return out.join('/');
}

/** Split very long chapters at paragraph breaks so each fits the reader. */
export function splitLong(ch: Chapter, max = CHAPTER_MAX): Chapter[] {
  if (ch.text.length <= max) return [ch];
  const parts: string[] = [];
  let rest = ch.text;
  while (rest.length > max) {
    let cut = rest.lastIndexOf('\n', max);
    if (cut < max / 2) cut = rest.lastIndexOf('。', max) + 1 || max;
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
  }
  if (rest) parts.push(rest);
  return parts.map((text, i) => ({ title: `${ch.title} (${i + 1}/${parts.length})`, text }));
}

// ---------- EPUB ----------
export async function parseEpub(buf: Uint8Array, fallbackTitle = 'Untitled book'): Promise<Book> {
  const files = await unzip(buf);
  const str = (p: string) => {
    const b = files.get(p);
    return b ? decodeText(b) : null;
  };
  const container = str('META-INF/container.xml');
  const opfPath = container?.match(/<rootfile\b[^>]*>/i)?.[0];
  const opfName = opfPath ? attr(opfPath, 'full-path') : [...files.keys()].find((k) => k.endsWith('.opf'));
  const opf = opfName ? str(opfName) : null;
  if (!opfName || !opf) throw new Error('This EPUB has no package file (.opf).');
  const base = dirOf(opfName);
  const meta = (tag: string) => decodeEntities(opf.match(new RegExp(`<dc:${tag}\\b[^>]*>([\\s\\S]*?)</dc:${tag}>`, 'i'))?.[1].replace(/<[^>]+>/g, '').trim() ?? '');
  const manifest = new Map<string, { href: string; type: string }>();
  for (const m of opf.matchAll(/<item\b[^>]*>/gi)) {
    const id = attr(m[0], 'id');
    const href = attr(m[0], 'href');
    if (id && href) manifest.set(id, { href: joinPath(base, href), type: attr(m[0], 'media-type') ?? '' });
  }
  const chapters: Chapter[] = [];
  let carry = '';
  for (const m of opf.matchAll(/<itemref\b[^>]*>/gi)) {
    const it = manifest.get(attr(m[0], 'idref') ?? '');
    if (!it || !/html|xml/.test(it.type)) continue;
    const html = str(it.href);
    if (!html) continue;
    const text = htmlToText(html);
    const heading = html.match(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i)?.[1] ?? html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '';
    const title = htmlToText(heading).replace(/\s+/g, ' ').slice(0, 60);
    // Cover pages and other near-empty sections are folded into the next chapter.
    if ([...text].length < 40) {
      carry = carry ? `${carry}\n${text}` : text;
      continue;
    }
    chapters.push({ title: title || `Section ${chapters.length + 1}`, text: carry ? `${carry}\n${text}`.trim() : text });
    carry = '';
  }
  if (carry && chapters.length) chapters[chapters.length - 1].text += `\n${carry}`;
  if (!chapters.length) throw new Error('No readable chapters found in this EPUB.');
  return { title: meta('title') || fallbackTitle, author: meta('creator'), format: 'epub', chapters: chapters.flatMap((c) => splitLong(c)) };
}

// ---------- plain text ----------
const NUM = '[一二三四五六七八九十百千〇零壱弐参0-9０-９]+';
export const HEADING = new RegExp(`^\\s*(第${NUM}[章話回部節巻幕編]|${NUM}[章話]|序[章幕]?|終章|プロローグ|エピローグ|あとがき|はじめに|おわりに|Chapter\\s+\\d+|[#＃]{1,3}\\s*\\S)`, 'i');

/** Split plain text into chapters at heading-like lines, else into ~8,000-character parts at paragraph breaks. */
export function splitTxt(text: string, title = 'Text'): Chapter[] {
  let t = text.replace(/\r\n?/g, '\n');
  // Aozora Bunko format: use its headings, then strip the markup.
  if (/《[^》]+》|［＃/.test(t)) {
    // A heading line reads e.g. 一［＃「一」は中見出し］: the whole line becomes a marked heading.
    t = t.replace(/^.*［＃「([^」]+)」は大見出し］.*$/gm, '\u0002$1').replace(/^.*［＃「([^」]+)」は中見出し］.*$/gm, '\u0001$1');
    t = cleanAozora(t);
  }
  const lines = t.split('\n');
  const chapters: Chapter[] = [];
  let cur: Chapter = { title: 'Opening', text: '' };
  let part = '';
  const push = () => {
    if (cur.text.trim()) chapters.push({ title: cur.title, text: cur.text.trim() });
  };
  for (const line of lines) {
    if (line.startsWith('\u0002')) {
      // A part heading (大見出し): later section titles are prefixed with it.
      push();
      part = line.slice(1).trim();
      cur = { title: part, text: '' };
      continue;
    }
    const marked = line.startsWith('\u0001');
    const clean = line.replace(/^\u0001/, '').trim();
    if ((marked || (clean.length <= 40 && HEADING.test(clean))) && clean) {
      push();
      const head = clean.replace(/^[#＃]+\s*/, '').slice(0, 60);
      cur = { title: part && marked ? `${part} · ${head}` : head, text: '' };
      continue;
    }
    // Lines that only repeat a heading's marker are dropped; the rest is text.
    cur.text += `${line.replace(/^\u0001/, '')}\n`;
  }
  push();
  const out = chapters.length > 1 ? chapters : [{ title, text: t.replace(/[\u0001\u0002]/g, '').trim() }];
  return out.flatMap((c) => (chapters.length > 1 ? splitLong(c) : splitLong(c, 8_000)));
}

export function parseTxt(bytes: Uint8Array, name: string): Book {
  const title = name.replace(/\.[^.]+$/, '');
  return { title, author: '', format: 'txt', chapters: splitTxt(decodeText(bytes), title) };
}

// ---------- coverage ----------
export interface ChapterStats {
  chars: number;
  kanji: number;
  status: Record<KanjiStatus, number>;
  unique: number;
  uniqueKnown: number;
}

/** Kanji coverage of a text by status, counting 々 as the kanji before it. Fast enough for whole books. */
export function chapterStats(text: string, k: Knowledge, sc: Scenario): ChapterStats {
  const status: Record<KanjiStatus, number> = { known: 0, whatif: 0, learning: 0, later: 0, outside: 0 };
  const seen = new Map<string, KanjiStatus>();
  let prev = '';
  let kanji = 0;
  let chars = 0;
  for (const c0 of text) {
    const c = c0 === ITERATION_MARK && isKanji(prev) ? prev : c0;
    prev = c;
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u.test(c)) chars++;
    if (!isKanji(c)) continue;
    kanji++;
    let s = seen.get(c);
    if (!s) seen.set(c, (s = kanjiStatusOf(c, k, sc)));
    status[s]++;
  }
  let uniqueKnown = 0;
  for (const s of seen.values()) if (s === 'known' || s === 'whatif') uniqueKnown++;
  return { chars, kanji, status, unique: seen.size, uniqueKnown };
}

/** Coverage of each line of a text (for lyrics): kanji known out of kanji present. */
export function lineStats(text: string, k: Knowledge, sc: Scenario): { line: string; stats: ChapterStats }[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => ({ line, stats: chapterStats(line, k, sc) }));
}
