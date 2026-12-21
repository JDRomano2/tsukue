import { describe, expect, it } from 'vitest';
import { buildKnowledge } from '../src/analysis';
import { chapterStats, decodeText, htmlToText, lineStats, parseEpub, splitLong, splitTxt, unzip } from '../src/books';
import type { WkData } from '../src/types';

/** Minimal zip writer for tests: first entry stored, the rest deflated. */
async function deflate(raw: Uint8Array): Promise<Uint8Array> {
  const st = new Blob([raw as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(st).arrayBuffer());
}

async function zip(files: [string, string][]): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [i, [name, body]] of files.entries()) {
    const n = enc.encode(name);
    const raw = enc.encode(body);
    const data = i === 0 ? raw : await deflate(raw);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(8, i === 0 ? 0 : 8, true);
    lh.setUint32(18, data.length, true);
    lh.setUint32(22, raw.length, true);
    lh.setUint16(26, n.length, true);
    locals.push(new Uint8Array(lh.buffer), n, data);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(10, i === 0 ? 0 : 8, true);
    ch.setUint32(20, data.length, true);
    ch.setUint32(24, raw.length, true);
    ch.setUint16(28, n.length, true);
    ch.setUint32(42, offset, true);
    central.push(new Uint8Array(ch.buffer), n);
    offset += 30 + n.length + data.length;
  }
  const cdSize = central.reduce((s, b) => s + b.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true);
  end.setUint32(16, offset, true);
  const parts = [...locals, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((s, b) => s + b.length, 0));
  let p = 0;
  for (const b of parts) out.set(b, p), (p += b.length);
  return out;
}

const longText = '吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当がつかぬ。'.repeat(3);
const epubP = zip([
  ['mimetype', 'application/epub+zip'],
  ['META-INF/container.xml', '<container><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'],
  [
    'OEBPS/content.opf',
    `<package><metadata><dc:title>吾輩は猫である</dc:title><dc:creator>夏目漱石</dc:creator></metadata>
     <manifest><item id="c" href="Text/cover.xhtml" media-type="application/xhtml+xml"/><item id="a" href="Text/ch%201.xhtml" media-type="application/xhtml+xml"/><item id="b" href="Text/ch2.xhtml" media-type="application/xhtml+xml"/><item id="css" href="s.css" media-type="text/css"/></manifest>
     <spine><itemref idref="c"/><itemref idref="a"/><itemref idref="b"/></spine></package>`,
  ],
  ['OEBPS/Text/cover.xhtml', '<html><body><p>表紙</p></body></html>'],
  ['OEBPS/Text/ch 1.xhtml', `<html><head><title>x</title></head><body><h1>一</h1><p><ruby>吾輩<rp>(</rp><rt>わがはい</rt><rp>)</rp></ruby>は猫である。</p><p>${longText}</p></body></html>`],
  ['OEBPS/Text/ch2.xhtml', `<html><body><h2>二 &amp; 三</h2><p>${longText}&#x732B;</p></body></html>`],
]);

describe('books', async () => {
  const epub = await epubP;
  it('unzips stored and deflated entries', async () => {
    const files = await unzip(epub);
    expect(new TextDecoder().decode(files.get('mimetype'))).toBe('application/epub+zip');
    expect(files.size).toBe(6);
  });
  it('parses an EPUB into chapters, dropping ruby readings and folding the cover', async () => {
    const b = await parseEpub(epub);
    expect(b.title).toBe('吾輩は猫である');
    expect(b.author).toBe('夏目漱石');
    expect(b.chapters.map((c) => c.title)).toEqual(['一', '二 & 三']);
    expect(b.chapters[0].text.startsWith('表紙\n一\n吾輩は猫である。')).toBe(true);
    expect(b.chapters[0].text).not.toContain('わがはい');
    expect(b.chapters[1].text.endsWith('猫')).toBe(true);
  });
  it('turns XHTML into text with line breaks', () => {
    expect(htmlToText('<body><p>一行目</p><div>二<br/>行目 &lt;x&gt;</div><style>p{}</style></body>')).toBe('一行目\n二\n行目 <x>');
  });
  it('decodes UTF-8 or Shift_JIS', () => {
    expect(decodeText(new TextEncoder().encode('\uFEFF日本'))).toBe('日本');
    expect(decodeText(new Uint8Array([0x93, 0xfa, 0x96, 0x7b]))).toBe('日本');
  });
  it('splits plain text at chapter headings, Aozora headings, or into parts', () => {
    expect(splitTxt('前書き\n第一章\n本文一\n第二章 旅\n本文二').map((c) => c.title)).toEqual(['Opening', '第一章', '第二章 旅']);
    const az = splitTxt('題\n\n-------------------------\n注\n-------------------------\n一［＃「一」は中見出し］\n吾輩《わがはい》は猫\n二［＃「二」は中見出し］\n名前');
    expect(az.map((c) => c.title)).toEqual(['一', '二']);
    expect(az[0].text).toBe('吾輩は猫');
    const parts = splitTxt('あ'.repeat(5000) + '\n' + 'い'.repeat(5000), 'x');
    expect(parts.map((c) => c.title)).toEqual(['x (1/2)', 'x (2/2)']);
    expect(splitLong({ title: 't', text: 'short' })).toHaveLength(1);
  });
  it('computes chapter and line coverage', () => {
    const data: WkData = {
      user: { username: 't', level: 2, maxLevelGranted: 60 },
      fetchedAt: '',
      subjects: [
        { id: 1, type: 'kanji', characters: '人', level: 1, meanings: [], readings: [], hidden: false },
        { id: 2, type: 'kanji', characters: '猫', level: 20, meanings: [], readings: [], hidden: false },
      ],
      assignments: [{ subjectId: 1, subjectType: 'kanji', srsStage: 6, startedAt: '', passedAt: '', burnedAt: null }],
    };
    const k = buildKnowledge(data);
    const s = chapterStats('人々と猫、犬', k, { threshold: 'guru', whatIfLevel: null });
    expect(s.kanji).toBe(4);
    expect(s.status).toMatchObject({ known: 2, later: 1, outside: 1 });
    expect([s.unique, s.uniqueKnown]).toEqual([3, 1]);
    const lines = lineStats('人\n猫猫', k, { threshold: 'guru', whatIfLevel: 20 });
    expect(lines.map((l) => l.stats.status.whatif)).toEqual([0, 2]);
  });
});
