// Reader sources (idea 9): imported books with saved position and per-chapter coverage, and pasted
// song lyrics with line-by-line coverage. Books live in IndexedDB under keep: keys, so "Clear cache"
// doesn't remove them.
import { cacheDelete, cacheGet, cacheSet } from './cache';
import { ITERATION_MARK, isKanji, kanjiStatusOf, type KanjiStatus, type Knowledge, type Scenario } from './analysis';
import { chapterStats, lineStats, parseEpub, parseTxt, type Book, type ChapterStats } from './books';
import type { Sample } from './samples';
import { esc, num, persisted } from './ui-common';

export interface ReaderHooks {
  useSample(s: Sample): void;
  knowledge(): Knowledge | null;
  scenario(): Scenario;
  status(msg: string, kind?: 'error' | 'none'): void;
}

interface BookMeta {
  id: string;
  title: string;
  author: string;
  format: Book['format'];
  addedAt: number;
  chapters: { title: string; len: number }[];
  pos: { chapter: number; frac: number };
  readAt?: number;
}

const INDEX_KEY = 'keep:books';
const textKey = (id: string) => `keep:book:${id}`;
const { ui, save } = persisted('wk.reader', { book: '', lyricsTitle: '', lyrics: '' });

let hooks: ReaderHooks;
let books: BookMeta[] = [];
const texts = new Map<string, string[]>();
let active: { id: string; chapter: number; sample: Sample } | null = null;
let statsFor: { key: string; stats: ChapterStats[] } | null = null;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const current = () => books.find((b) => b.id === ui.book) ?? books[0];
const saveIndex = () => cacheSet(INDEX_KEY, books);

async function bookTexts(id: string): Promise<string[]> {
  let t = texts.get(id);
  if (!t) {
    t = (await cacheGet<string[]>(textKey(id))) ?? [];
    texts.set(id, t);
  }
  return t;
}

export async function initReader(h: ReaderHooks) {
  hooks = h;
  books = (await cacheGet<BookMeta[]>(INDEX_KEY)) ?? [];
  const ly = $<HTMLTextAreaElement>('ly-text');
  const lt = $<HTMLInputElement>('ly-title');
  ly.value = ui.lyrics;
  lt.value = ui.lyricsTitle;
  ly.addEventListener('input', () => ((ui.lyrics = ly.value), save()));
  lt.addEventListener('input', () => ((ui.lyricsTitle = lt.value), save()));
  $('ly-go').addEventListener('click', () => {
    if (ly.value.trim()) hooks.useSample({ title: lt.value.trim() || 'Song lyrics', source: 'Lyrics', text: ly.value.trim(), kind: 'lyrics' });
  });

  $<HTMLInputElement>('bk-file').addEventListener('change', async (e) => {
    const input = e.target as HTMLInputElement;
    for (const f of [...(input.files ?? [])]) await importFile(f);
    input.value = '';
  });
  $<HTMLSelectElement>('bk-select').addEventListener('change', (e) => {
    ui.book = (e.target as HTMLSelectElement).value;
    save();
    drawBooks();
  });
  $('bk-continue').addEventListener('click', () => {
    const b = current();
    if (b) openChapter(b, b.pos.chapter, b.pos.frac);
  });
  $('bk-prev').addEventListener('click', () => step(-1));
  $('bk-next').addEventListener('click', () => step(1));
  $('bk-delete').addEventListener('click', async () => {
    const b = current();
    if (!b || !confirm(`Remove “${b.title}” from this browser?`)) return;
    books = books.filter((x) => x !== b);
    texts.delete(b.id);
    await cacheDelete(textKey(b.id));
    await saveIndex();
    ui.book = books[0]?.id ?? '';
    save();
    drawBooks();
  });
  $('bk-chapters').addEventListener('click', (e) => {
    const row = (e.target as Element).closest<HTMLElement>('[data-ch]');
    const b = current();
    if (row && b) openChapter(b, Number(row.dataset.ch), 0);
  });
  let timer = 0;
  window.addEventListener(
    'scroll',
    () => {
      if (!active) return;
      clearTimeout(timer);
      timer = window.setTimeout(savePosition, 600);
    },
    { passive: true },
  );
  drawBooks();
}

async function importFile(f: File) {
  hooks.status(`Importing ${f.name}…`);
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    const book = isZip ? await parseEpub(bytes, f.name.replace(/\.[^.]+$/, '')) : parseTxt(bytes, f.name);
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const meta: BookMeta = {
      id,
      title: book.title,
      author: book.author,
      format: book.format,
      addedAt: Date.now(),
      chapters: book.chapters.map((c) => ({ title: c.title, len: [...c.text].length })),
      pos: { chapter: 0, frac: 0 },
    };
    const t = book.chapters.map((c) => c.text);
    texts.set(id, t);
    await cacheSet(textKey(id), t);
    books.push(meta);
    await saveIndex();
    ui.book = id;
    save();
    hooks.status(`Imported “${book.title}”: ${book.chapters.length} chapters, ${num(meta.chapters.reduce((s, c) => s + c.len, 0))} characters.`);
    drawBooks();
  } catch (err) {
    hooks.status(`Couldn't import ${f.name}: ${(err as Error).message}`, 'error');
  }
}

async function openChapter(b: BookMeta, ch: number, frac: number) {
  const t = await bookTexts(b.id);
  if (!t[ch]) return;
  const sample: Sample = {
    title: `${b.title} · ${b.chapters[ch].title}`,
    source: b.author ? `${b.author} · chapter ${ch + 1} of ${t.length}` : `Chapter ${ch + 1} of ${t.length}`,
    text: t[ch],
    kind: 'book',
  };
  active = { id: b.id, chapter: ch, sample };
  b.pos = { chapter: ch, frac };
  b.readAt = Date.now();
  saveIndex();
  hooks.useSample(sample);
  drawBooks();
  const view = $('text-view');
  requestAnimationFrame(() => {
    const top = view.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: frac > 0.01 ? top + frac * view.offsetHeight - 120 : top - 160 });
  });
}

function step(d: number) {
  const b = current();
  if (!b) return;
  const ch = Math.min(b.chapters.length - 1, Math.max(0, (active?.id === b.id ? active.chapter : b.pos.chapter) + d));
  openChapter(b, ch, 0);
}

function savePosition() {
  if (!active) return;
  const b = books.find((x) => x.id === active!.id);
  if (!b) return;
  const view = $('text-view');
  const r = view.getBoundingClientRect();
  const frac = Math.min(1, Math.max(0, (120 - r.top) / Math.max(1, r.height)));
  b.pos = { chapter: active.chapter, frac };
  saveIndex();
}

/** Called for every text the reader shows; stops tracking the book once something else is opened. */
export function noteSample(s: Sample) {
  if (active && active.sample !== s) active = null;
  const panel = $('lines-panel');
  if (panel && s.kind !== 'lyrics') panel.hidden = true;
}

/** Redraw chapter coverage (after the WaniKani data, threshold or what-if level change). */
export function readerRefresh() {
  drawBooks();
}

const ORDER: KanjiStatus[] = ['known', 'whatif', 'learning', 'later', 'outside'];

async function drawBooks() {
  const sel = $<HTMLSelectElement>('bk-select');
  const b = current();
  sel.innerHTML = books.length
    ? books.map((x) => `<option value="${x.id}"${x === b ? ' selected' : ''}>${esc(x.title)}${x.author ? ` (${esc(x.author)})` : ''}</option>`).join('')
    : '<option value="">No books yet</option>';
  for (const id of ['bk-continue', 'bk-prev', 'bk-next', 'bk-delete']) $<HTMLButtonElement>(id).disabled = !b;
  const host = $('bk-chapters');
  if (!b) {
    host.innerHTML = '<p class="hint">Import an EPUB or a .txt file (UTF-8 or Shift_JIS, Aozora Bunko format works). Chapters, your place and coverage are saved in this browser only.</p>';
    return;
  }
  $('bk-continue').textContent = b.pos.chapter || b.pos.frac ? `Continue: ch. ${b.pos.chapter + 1}` : 'Start reading';
  const k = hooks.knowledge();
  let stats: ChapterStats[] | null = null;
  if (k) {
    const sc = hooks.scenario();
    const key = `${b.id}|${sc.threshold}|${sc.whatIfLevel}|${k.kanji.size}|${k.userLevel}`;
    if (statsFor?.key !== key) {
      const t = await bookTexts(b.id);
      statsFor = { key, stats: t.map((x) => chapterStats(x, k, sc)) };
    }
    stats = statsFor.stats;
  }
  const at = active?.id === b.id ? active.chapter : -1;
  const pctKnown = (s: ChapterStats) => (s.kanji ? (100 * (s.status.known + s.status.whatif)) / s.kanji : 100);
  const total = stats?.reduce(
    (a, s) => {
      a.k += s.kanji;
      a.known += s.status.known + s.status.whatif;
      return a;
    },
    { k: 0, known: 0 },
  );
  const top = stats ? Math.max(1, ...stats.map(pctKnown)) : 100;
  const strip = stats
    ? `<div class="bk-strip-wrap"><span class="hint">Known kanji per chapter (scale 0–${top.toFixed(0)}%)</span><div class="bk-strip">${stats
        .map((s, i) => `<i data-ch="${i}" class="${i === at ? 'cur' : i < b.pos.chapter ? 'read' : ''}" style="height:${((100 * pctKnown(s)) / top).toFixed(1)}%" data-tip="${esc(`<b>${esc(b.chapters[i].title)}</b><div>${pctKnown(s).toFixed(1)}% of kanji known</div>`)}"></i>`)
        .join('')}</div></div>`
    : '';
  const rows = b.chapters
    .map((c, i) => {
      const s = stats?.[i];
      const bar = s?.kanji
        ? ORDER.filter((o) => s.status[o]).map((o) => `<span class="k-bg-${o}" style="width:${((100 * s.status[o]) / s.kanji).toFixed(2)}%"></span>`).join('')
        : '';
      return `<div class="bk-ch${i === at ? ' cur' : ''}${i < b.pos.chapter ? ' read' : ''}" data-ch="${i}">
        <span class="rd-n">${i + 1}</span><span class="rd-t" lang="ja">${esc(c.title)}</span>
        <span class="rd-bar">${bar}</span>
        <span class="rd-p">${s ? `${pctKnown(s).toFixed(0)}%` : ''}</span>
        <span class="rd-u">${s ? `${s.uniqueKnown}/${s.unique}` : ''}</span>
        <span class="rd-l">${num(c.len)}</span></div>`;
    })
    .join('');
  host.innerHTML = `
    <div class="bk-head"><b lang="ja">${esc(b.title)}</b> ${b.author ? `<span lang="ja">${esc(b.author)}</span>` : ''}
      <span class="hint">${b.chapters.length} chapters · ${num(b.chapters.reduce((s, c) => s + c.len, 0))} characters${total ? ` · ${((100 * total.known) / Math.max(1, total.k)).toFixed(1)}% of kanji known overall` : ''}</span></div>
    ${strip}
    <div class="bk-cols"><span>#</span><span>Chapter</span><span>Kanji by status</span><span>Known</span><span>Distinct</span><span>Chars</span></div>
    <div class="bk-list">${rows}</div>`;
  const list = host.querySelector<HTMLElement>('.bk-list');
  const cur = host.querySelector<HTMLElement>('.bk-ch.cur') ?? host.querySelector<HTMLElement>(`.bk-ch[data-ch="${b.pos.chapter}"]`);
  if (list && cur) list.scrollTop = Math.max(0, cur.offsetTop - 60);
}

// ---------- lyrics ----------
export function renderLines(sample: Sample, k: Knowledge | null, sc: Scenario) {
  const panel = $('lines-panel');
  panel.hidden = sample.kind !== 'lyrics' || !k;
  if (panel.hidden || !k) return;
  const lines = lineStats(sample.text, k, sc);
  const counts = new Map<string, number>();
  for (const l of lines) if (l.line.trim()) counts.set(l.line.trim(), (counts.get(l.line.trim()) ?? 0) + 1);
  const shown = new Set<string>();
  let readable = 0;
  let withKanji = 0;
  const statusOf = new Map<string, KanjiStatus>();
  const rows = lines
    .map((l, i) => {
      const t = l.line.trim();
      if (!t) return '<div class="ly-gap"></div>';
      const s = l.stats;
      const known = s.status.known + s.status.whatif;
      if (s.kanji) withKanji++;
      if (known === s.kanji) readable++;
      const rep = counts.get(t)!;
      const again = shown.has(t);
      shown.add(t);
      let prev = '';
      const face = [...l.line]
        .map((c0) => {
          const c = c0 === ITERATION_MARK && isKanji(prev) ? prev : c0;
          prev = c;
          if (!isKanji(c)) return esc(c0);
          let st = statusOf.get(c);
          if (!st) statusOf.set(c, (st = kanjiStatusOf(c, k, sc)));
          return `<span class="k k-${st}">${esc(c0)}</span>`;
        })
        .join('');
      const p = s.kanji ? (100 * known) / s.kanji : 100;
      return `<div class="ly-row${again ? ' again' : ''}${s.kanji && known === s.kanji ? ' full' : ''}">
        <span class="rd-n">${i + 1}</span>
        <span class="rd-bar">${s.kanji ? ORDER.filter((o) => s.status[o]).map((o) => `<span class="k-bg-${o}" style="width:${((100 * s.status[o]) / s.kanji).toFixed(1)}%"></span>`).join('') : '<span class="none"></span>'}</span>
        <span class="rd-p">${s.kanji ? `${p.toFixed(0)}%` : 'kana'}</span>
        <span class="rd-t" lang="ja">${face}</span>
        <span class="rd-r">${rep > 1 ? `×${rep}` : ''}</span></div>`;
    })
    .join('');
  $('lines').innerHTML = `<p class="hint">${readable} of ${lines.filter((l) => l.line.trim()).length} lines are fully readable with the kanji you know (${withKanji} lines have kanji). Repeated lines, such as a chorus, are marked ×n and faded after the first time.</p>${rows}`;
}
