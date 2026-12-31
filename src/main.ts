import './style.css';
import { loadWkData, WkApiError } from './api';
import { cacheClear } from './cache';
import { analyze, buildKnowledge, pct, type Analysis, type Knowledge, type KanjiEntry, type KanjiStatus, type Scenario } from './analysis';
import { AOZORA_WORKS, builtinSamples, fetchAozora, randomWikinews, randomWikipedia, wikipediaArticle, type Sample } from './samples';
import { getHelpSeen, getThreshold, getToken, getUi, setHelpSeen, setThreshold, setToken, setUi, type UiState } from './settings';
import { cachedMorphemes, tokenize, tokenizerError, tokenizerState } from './morph';
import { SRS_NAMES, THRESHOLD_STAGE, type KnownThreshold } from './types';
import { buildItems } from './progress';
import { grantedLevel, levelLimit, levelTicks, limitToSubscription, setLevelLimit, TOP_LEVEL, wkName } from './subscription';
import { VIEW_IDS, type ViewCtx, type ViewId } from './context';
import { recordSnapshot } from './snapshots';
import { analyzeGrammar, grammarIndex, type GrammarSpan } from './grammar';
import { grammarLegendHtml, grammarTipHtml } from './grammar-view';
import type { Morpheme } from './analysis';
import { initReader, noteSample, readerRefresh, renderLines } from './books-view';
import { $, attachTips, esc } from './ui-common';
import { kanjiFacts, kanjiMeaning, kanjiMeta } from './kanji-grids';
import { currentExt, externalRefresh, initExternal } from './external-view';

const fmtPct = (x: number) => `${x.toFixed(x >= 99.95 || x === 0 ? 0 : 1)}%`;

const MAX_RENDER_CHARS = 30_000;
const PASSAGE_CHARS = 3_000;

const STATUS_LABEL: Record<KanjiStatus, string> = {
  known: 'Known',
  whatif: 'Known by what-if level',
  learning: 'In progress',
  later: 'Not learned yet',
  outside: '', // see statusLabel
};
const statusLabel = (s: KanjiStatus) => (s === 'outside' ? `Not in ${wkName()}` : STATUS_LABEL[s]);

// ---------- state ----------
const saved = getUi();
const ui: UiState = {
  source: saved.source ?? 'builtin',
  builtin: saved.builtin ?? 0,
  aozora: saved.aozora ?? AOZORA_WORKS[0].id,
  aozoraSpan: saved.aozoraSpan ?? 'open',
  whatIfOn: saved.whatIfOn ?? false,
  whatIfLevel: saved.whatIfLevel ?? null,
  showWords: saved.showWords ?? true,
  kanaKnown: saved.kanaKnown ?? false,
  showGrammar: saved.showGrammar ?? false,
  paste: saved.paste ?? '',
};
let threshold: KnownThreshold = getThreshold();
let knowledge: Knowledge | null = null;
let currentView: ViewId = (() => {
  try {
    const v = localStorage.getItem('wk.view') as ViewId;
    return VIEW_IDS.includes(v) ? v : 'coverage';
  } catch {
    return 'coverage';
  }
})();
/** Views that need redrawing the next time they are shown (data or threshold changed). */
const stale = new Set<ViewId>(VIEW_IDS);
let ctx: ViewCtx | null = null;
let sample: Sample | null = null;
let analysis: Analysis | null = null;
/** Grammar spans for the current text (null until the tokenizer has run). */
let grammar: GrammarSpan[] | null = null;
let grammarFor: Morpheme[] | null = null;
/** A clicked tooltip stays open so its links can be followed. */
let tipPinned = false;
const builtins = builtinSamples();

const saveUi = () => setUi(ui);

// ---------- status line ----------
function status(msg: string, kind: 'info' | 'error' | 'none' = 'info') {
  const el = $('status');
  el.textContent = msg;
  el.dataset.kind = kind;
  el.hidden = kind === 'none' || !msg;
}

// ---------- WaniKani data ----------
async function loadData(force = false) {
  const token = getToken();
  if (!token) {
    status('Add your WaniKani API token in Settings to get started.', 'error');
    if (getHelpSeen()) openSettings();
    else openHelp();
    return;
  }
  try {
    const all = await loadWkData(token, (m) => status(m), force);
    // Free accounts see only the levels WaniKani gives them.
    const data = limitToSubscription(all);
    setLevelLimit(grantedLevel(all));
    knowledge = buildKnowledge(data);
    knowledge.ext = currentExt();
    externalRefresh();
    const items = buildItems(data);
    ctx = { data, items, itemById: new Map(items.map((i) => [i.id, i])), knownStage: THRESHOLD_STAGE[threshold], userLevel: data.user.level, snapshots: [] };
    ctx.snapshots = await recordSnapshot(data.user.username, data === all ? items : buildItems(all), data.user.level).catch(() => []);
    VIEW_IDS.forEach((v) => stale.add(v));
    const chip = $('user-chip');
    chip.textContent = `${data.user.username} · Level ${data.user.level}`;
    chip.hidden = false;
    const slider = $<HTMLInputElement>('whatif-level');
    slider.max = String(levelLimit());
    ui.whatIfLevel = Math.min(ui.whatIfLevel ?? data.user.level + 5, levelLimit());
    $('curve-axis').innerHTML = levelTicks().map((l) => `<span>${l}</span>`).join('');
    slider.value = String(ui.whatIfLevel);
    status('', 'none');
    if (levelLimit() < TOP_LEVEL) {
      status(`Your WaniKani account includes levels 1–${levelLimit()}, so Tsukue shows items from those levels only. With a WaniKani subscription it shows all ${TOP_LEVEL}.`, 'info');
    }
    refresh();
    refreshProgress();
  } catch (e) {
    const msg = e instanceof WkApiError ? e.message : `Could not load WaniKani data: ${(e as Error).message}`;
    status(msg, 'error');
    if (e instanceof WkApiError && e.status === 401) openSettings();
  }
}

// ---------- views ----------
function setView(v: ViewId) {
  currentView = v;
  try {
    localStorage.setItem('wk.view', v);
  } catch {
    /* ignore */
  }
  document.querySelectorAll<HTMLButtonElement>('.views [data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === v)));
  for (const id of VIEW_IDS) $(`view-${id}`).hidden = v !== id;
  $('tip').hidden = true;
  refreshProgress();
}

type Render = (el: HTMLElement, c: ViewCtx) => void;

/**
 * Data views load their code on first use, which keeps them and their bundled data (kanji
 * frequency lists, phonetic families) out of the startup bundle. They draw only when visible
 * and their data or threshold changed.
 */
const RENDER: Partial<Record<ViewId, () => Promise<Render>>> = {
  progress: () => import('./progress-view').then((m) => m.renderProgress),
  planner: () => import('./planner-view').then((m) => m.renderPlanner),
  history: () => import('./history-view').then((m) => m.renderHistory),
  kanji: () => import('./kanji-view').then((m) => m.renderKanji),
  explorer: () => import('./explorer-view').then((m) => m.renderExplorer),
};

async function refreshProgress() {
  const v = currentView;
  const load = RENDER[v];
  if (!load || !ctx || !stale.has(v)) return;
  stale.delete(v);
  try {
    const render = await load();
    render($(`view-${v}`), ctx);
  } catch (e) {
    stale.add(v);
    status(`Could not draw this tab: ${(e as Error).message}`, 'error');
    console.error(e);
  }
}

/** Another view asks to show an item (e.g. "open in relationship graph"). */
window.addEventListener('wk:navigate', (e) => {
  const d = (e as CustomEvent<{ view: ViewId }>).detail;
  setView(d.view);
});

// ---------- source handling ----------
function setSource(src: string) {
  ui.source = src;
  saveUi();
  document.querySelectorAll<HTMLButtonElement>('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.src === src)));
  document.querySelectorAll<HTMLElement>('.src-pane').forEach((p) => (p.hidden = p.dataset.pane !== src));
}

function useSample(s: Sample) {
  sample = s;
  noteSample(s);
  refresh();
}

async function withBusy<T>(btn: HTMLButtonElement | null, label: string, fn: () => Promise<T>) {
  if (btn) btn.disabled = true;
  status(label);
  try {
    await fn();
    status('', 'none');
  } catch (e) {
    status((e as Error).message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

function pickPassage(text: string, span: string): string {
  if (span === 'all' || text.length <= PASSAGE_CHARS * 1.2) return text;
  let start = 0;
  if (span === 'random') {
    start = Math.floor(Math.random() * (text.length - PASSAGE_CHARS));
    const nl = text.indexOf('\n', start);
    if (nl >= 0 && nl - start < 600) start = nl + 1; // begin at a paragraph
  }
  let end = start + PASSAGE_CHARS;
  const stop = text.indexOf('。', end);
  if (stop >= 0 && stop - end < 400) end = stop + 1;
  return text.slice(start, end).trim();
}

const aozoraCache = new Map<string, Sample>();
async function loadAozora() {
  const work = AOZORA_WORKS.find((w) => w.id === ui.aozora) ?? AOZORA_WORKS[0];
  await withBusy($<HTMLButtonElement>('aozora-load'), `Loading ${work.title} from Aozora Bunko…`, async () => {
    let s = aozoraCache.get(work.id);
    if (!s) {
      s = await fetchAozora(work);
      aozoraCache.set(work.id, s);
    }
    const label = { open: 'opening', random: 'random passage', all: 'whole work' }[ui.aozoraSpan] ?? '';
    useSample({ ...s, title: `${s.title} · ${label}`, text: pickPassage(s.text, ui.aozoraSpan) });
  });
}

// ---------- rendering ----------
function scenario(): Scenario {
  return { threshold, whatIfLevel: ui.whatIfOn ? ui.whatIfLevel : null };
}

function refresh() {
  const on = ui.whatIfOn;
  $('whatif-out').textContent = String(ui.whatIfLevel ?? '–');
  $<HTMLInputElement>('whatif-level').disabled = !on;
  document.body.classList.toggle('whatif', on);
  document.body.classList.toggle('words', ui.showWords);
  document.body.classList.toggle('kana-known', ui.kanaKnown);
  document.body.classList.toggle('grammar', ui.showGrammar);
  if (knowledge && ui.whatIfLevel != null) {
    const d = ui.whatIfLevel - knowledge.userLevel;
    $('whatif-note').textContent = on
      ? d > 0
        ? `${d} level${d > 1 ? 's' : ''} ahead of you (level ${knowledge.userLevel})`
        : `You're level ${knowledge.userLevel}: this counts every kanji up to level ${ui.whatIfLevel} as learned`
      : 'Off: showing your current progress';
  }

  if (!sample) return renderLegend();
  $('text-title').textContent = sample.title;
  const link = $<HTMLAnchorElement>('text-link');
  link.hidden = !sample.url;
  if (sample.url) {
    link.href = sample.url;
    link.textContent = sample.source;
  }
  if (!knowledge) {
    $('text-view').textContent = sample.text.slice(0, MAX_RENDER_CHARS);
    return;
  }
  const morphs = cachedMorphemes(sample.text);
  if (!morphs && tokenizerState() !== 'failed') requestTokens(sample);
  analysis = analyze(sample.text, knowledge, scenario(), morphs);
  // Grammar depends only on the morphemes, so it's recomputed only when the text changes.
  if (morphs !== grammarFor) {
    grammarFor = morphs;
    grammar = morphs && analysis.tokenized ? analyzeGrammar(morphs) : null;
  }
  renderHeadline(analysis);
  renderText(analysis);
  renderCurve(analysis);
  renderUnknown(analysis);
  renderWordsNext(analysis);
  renderLegend();
  renderLines(sample, knowledge, scenario());
  readerRefresh();
}

/** Tokenize in the background; until it's done the dictionary-only matcher is shown. */
function requestTokens(s: Sample) {
  tokenize(s.text).then(
    () => sample === s && refresh(),
    () => sample === s && refresh(),
  );
}

function renderLegend() {
  renderLegendWords();
  renderLegendGrammar();
  const order: KanjiStatus[] = ui.whatIfOn ? ['known', 'whatif', 'learning', 'later', 'outside'] : ['known', 'learning', 'later', 'outside'];
  const counts = analysis?.statusCounts;
  $('legend').innerHTML = order
    .map((s) => `<span class="lg"><b class="k-${s}">字</b>${statusLabel(s)}${counts ? ` <i>${counts[s].toLocaleString()}</i>` : ''}</span>`)
    .join('');
}

function renderLegendGrammar() {
  const st = tokenizerState();
  $('legend-grammar').innerHTML =
    grammarLegendHtml() +
    (st === 'failed' ? '<span class="hint">The grammar layer needs the Japanese dictionary, which didn\'t load.</span>' : st === 'loading' ? '<span class="hint">Loading the Japanese dictionary…</span>' : '');
}

function renderLegendWords() {
  const st = tokenizerState();
  const note =
    st === 'loading'
      ? '<span class="hint">Loading the Japanese dictionary for word matching (about 18 MB, first time only)…</span>'
      : st === 'failed'
        ? `<span class="hint">Word matching is approximate: the Japanese dictionary didn't load (${esc(tokenizerError())}).</span>`
        : '';
  $('legend-words').innerHTML = `
    <span class="lg"><span class="lg-word w-known" lang="ja">食べた</span>Word you know</span>
    <span class="lg"><span class="lg-word" lang="ja"><span class="gap k-known">人</span>口</span>Known kanji, word not known yet</span>
    ${note}`;
}

function stat(label: string, now: number, den: number, whatIf: number | null, detail: string) {
  const p = pct(now, den);
  const w = whatIf == null ? null : pct(whatIf, den);
  return `<div class="stat">
    <div class="stat-label">${label}</div>
    <div class="stat-num">${fmtPct(w ?? p)}</div>
    ${w != null ? `<div class="stat-delta">from ${fmtPct(p)} today <b>+${(w - p).toFixed(1)}</b></div>` : `<div class="stat-delta">${detail}</div>`}
    <div class="meter"><span class="m-now" style="width:${p}%"></span>${w != null ? `<span class="m-whatif" style="width:${Math.max(0, w - p)}%"></span>` : ''}</div>
  </div>`;
}

function renderHeadline(a: Analysis) {
  const wi = ui.whatIfOn;
  const c = a.current;
  const s = a.scenario;
  const main = wi ? pct(s.kanjiKnown, s.kanjiTokens) : pct(c.kanjiKnown, c.kanjiTokens);
  const words = wi ? pct(s.wordKnown, s.wordTokens) : pct(c.wordKnown, c.wordTokens);
  const lead = c.kanjiTokens
    ? wi
      ? `At level ${ui.whatIfLevel} you'd know <em>${fmtPct(main)}</em> of the kanji and <em>${fmtPct(words)}</em> of the words in this text.`
      : `You know <em>${fmtPct(main)}</em> of the kanji and <em>${fmtPct(words)}</em> of the words in this text.`
    : 'This text has no kanji to measure.';
  const approx = a.tokenized ? '' : ' (approximate)';
  $('headline').innerHTML = `<p class="lead">${lead}</p>
  <div class="stats">
    ${stat('Kanji, every occurrence', c.kanjiKnown, c.kanjiTokens, wi ? s.kanjiKnown : null, `${c.kanjiKnown.toLocaleString()} of ${c.kanjiTokens.toLocaleString()}`)}
    ${stat(`Words with kanji you know${approx}`, c.wordKnown, c.wordTokens, wi ? s.wordKnown : null, `${c.wordKnown.toLocaleString()} of ${c.wordTokens.toLocaleString()} · ${c.wordInWk.toLocaleString()} taught on ${wkName()}`)}
    ${stat('Distinct kanji', c.uniqueKnown, c.uniqueKanji, wi ? s.uniqueKnown : null, `${c.uniqueKnown} of ${c.uniqueKanji}`)}
    ${stat('Readable characters', c.charsReadable, c.chars, wi ? s.charsReadable : null, 'kana plus known kanji')}
  </div>`;
}

function renderText(a: Analysis) {
  const out: string[] = [];
  const n = Math.min(a.tokens.length, MAX_RENDER_CHARS);
  let openWord = -1;
  let inKana = false;
  // Grammar spans sit innermost, on kana only, so they never break the word and kana spans.
  const gAt = grammar ? grammarIndex(grammar, n) : null;
  let openG = -1;
  const closeG = () => {
    if (openG >= 0) out.push('</span>'), (openG = -1);
  };
  for (let i = 0; i < n; i++) {
    const t = a.tokens[i];
    const w = t.word ?? -1;
    if (w !== openWord) {
      closeG();
      if (inKana) out.push('</span>'), (inKana = false);
      if (openWord >= 0) out.push('</span>');
      if (w >= 0) out.push(`<span class="w${a.words[w].known ? ' w-known' : ''}" data-w="${w}">`);
      openWord = w;
    }
    if (t.kind !== 'kana') closeG();
    if (t.kind === 'kana' && !inKana) out.push('<span class="kn">'), (inKana = true);
    else if (t.kind !== 'kana' && inKana) out.push('</span>'), (inKana = false);
    if (gAt && t.kind === 'kana' && gAt[i] !== openG) {
      closeG();
      if (gAt[i] >= 0) out.push(`<span class="g g-${grammar![gAt[i]].role}" data-g="${gAt[i]}">`), (openG = gAt[i]);
    }
    if (t.kind === 'kanji') out.push(`<span class="k k-${t.status}${t.gap ? ' gap' : ''}" data-i="${i}">${esc(t.text)}</span>`);
    else out.push(t.text === '\n' ? '<br>' : esc(t.text));
  }
  closeG();
  if (inKana) out.push('</span>');
  if (openWord >= 0) out.push('</span>');
  $('text-view').innerHTML = out.join('');
  const trunc = $('text-trunc');
  trunc.hidden = a.tokens.length <= MAX_RENDER_CHARS;
  trunc.textContent = `Showing the first ${MAX_RENDER_CHARS.toLocaleString()} of ${a.tokens.length.toLocaleString()} characters. Statistics cover the whole text.`;
}

function renderCurve(a: Analysis) {
  if (!knowledge) return;
  const user = knowledge.userLevel;
  const wl = ui.whatIfOn ? ui.whatIfLevel : null;
  const today = pct(a.current.kanjiKnown, a.current.kanjiTokens);
  const bars = a.levelCurve
    .filter((p) => p.level <= 60)
    .map((p) => {
      const cls = p.level <= user ? 'b-past' : wl != null && p.level <= wl ? 'b-whatif' : 'b-future';
      const sel = p.level === wl ? ' b-sel' : '';
      const h = (p.coverage * 100).toFixed(1);
      return `<button class="bar ${cls}${sel}" data-level="${p.level}" style="--h:${h}%" aria-label="Level ${p.level}: ${fmtPct(p.coverage * 100)} kanji coverage"></button>`;
    })
    .join('');
  $('curve').innerHTML = `${bars}<div class="today" style="bottom:${today}%"><span>today ${fmtPct(today)}</span></div>`;
}

function renderUnknown(a: Analysis) {
  const list = a.unknown.slice(0, 60);
  if (!list.length) {
    $('unknown').innerHTML = '<p class="hint">Nothing left to learn here. Every kanji is covered.</p>';
    return;
  }
  const outside = a.unknown.filter((u) => u.level == null).length;
  $('unknown').innerHTML =
    list
      .map(
        (u) => `<span class="uk k-${u.status}" data-c="${esc(u.char)}" tabindex="0">
        <b lang="ja">${esc(u.char)}</b><small>${u.level ? `L${u.level}` : '–'}</small><i>×${u.count}</i></span>`,
      )
      .join('') +
    (a.unknown.length > list.length ? `<p class="hint">…and ${a.unknown.length - list.length} more.</p>` : '') +
    (outside ? `<p class="hint">${outside} distinct kanji here are not on ${wkName()}.</p>` : '');
}

function renderWordsNext(a: Analysis) {
  const list = a.wordsToLearn.slice(0, 40);
  if (!list.length) {
    $('words-next').innerHTML = a.words.some((w) => w.entry)
      ? '<p class="hint">You know every WaniKani word found here.</p>'
      : '<p class="hint">No WaniKani vocabulary found in this text.</p>';
    return;
  }
  $('words-next').innerHTML =
    list
      .map(
        (w) => `<span class="wn${w.kanjiKnown ? ' ready' : ''}" title="${esc(`${w.entry.meanings.slice(0, 3).join(', ')} · ${w.entry.readings[0] ?? ''}`)}">
        <b lang="ja">${esc(w.entry.word)}</b><small>L${w.entry.level}${w.kanjiKnown ? ' <span class="ready-tag">kanji known</span>' : ''}</small><i>×${w.count}</i></span>`,
      )
      .join('') + (a.wordsToLearn.length > list.length ? `<p class="hint">…and ${a.wordsToLearn.length - list.length} more.</p>` : '');
}

// ---------- tooltip ----------
function wordTip(word: Analysis['words'][number] | null, gap: boolean): string {
  if (!word || !ui.showWords) return '';
  const e = word.entry;
  if (!e) {
    return `<div class="tip-word"><span lang="ja">${esc(word.surface)}</span> · not a WaniKani vocabulary item${gap ? '<div class="tip-sub">You know this kanji, but not the word.</div>' : ''}</div>`;
  }
  const form = e.word !== word.surface ? ` <span class="tip-sub">→ <span lang="ja">${esc(e.word)}</span></span>` : '';
  const stage = e.srsStage == null ? 'Locked' : (SRS_NAMES[e.srsStage] ?? '');
  return `<div class="tip-word"><span lang="ja">${esc(word.surface)}</span>${form}
    <div><b>${esc(e.meanings.slice(0, 3).join(', '))}</b> <span class="tip-sub" lang="ja">${esc(e.readings.slice(0, 2).join('、'))}</span></div>
    <div class="tip-sub">Vocabulary · Level ${e.level} · ${esc(stage)}${word.known ? ' · known' : ''}</div>
    ${gap ? '<div class="tip-sub">You know this kanji, but not this word yet.</div>' : ''}</div>`;
}

function placeTip(target: HTMLElement) {
  const tip = $('tip');
  tip.hidden = false;
  const r = target.getBoundingClientRect();
  const tw = tip.offsetWidth;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - tw / 2), window.innerWidth - tw - 8);
  const top = r.bottom + 8 + tip.offsetHeight > window.innerHeight ? r.top - tip.offsetHeight - 8 : r.bottom + 8;
  tip.style.left = `${left + window.scrollX}px`;
  tip.style.top = `${top + window.scrollY}px`;
}

/** Tooltip for a word with no kanji under the pointer (kana vocabulary, or the okurigana of a word). */
function showWordTip(target: HTMLElement) {
  if (!analysis || !ui.showWords) return;
  const word = analysis.words[Number(target.dataset.w)];
  if (!word?.entry) return;
  $('tip').innerHTML = wordTip(word, false).replace('class="tip-word"', 'class="tip-word tip-only"');
  placeTip(target);
}

/** Tooltip for a particle, conjugation or set phrase (Grammar layer). The word under it is added below. */
function showGrammarTip(target: HTMLElement) {
  const s = grammar?.[Number(target.dataset.g)];
  if (!s || !ui.showGrammar) return;
  const w = target.closest<HTMLElement>('.w');
  const word = w && analysis ? analysis.words[Number(w.dataset.w)] : null;
  $('tip').innerHTML =
    grammarTipHtml(s, (b) => knowledge?.vocab.get(b)?.meanings[0] ?? null) + (word?.entry ? wordTip(word, false) : '');
  placeTip(target);
}

/** The kanji part of the tooltip, shared by the text view and the "Kanji to learn next" list. */
function kanjiTipHtml(char: string, e: KanjiEntry | undefined, st: KanjiStatus): string {
  const meta = kanjiMeta().get(char);
  // Kanji WaniKani doesn't teach get their KANJIDIC2 meanings instead.
  const dict = e ? null : kanjiMeaning(char);
  const head = e
    ? `<b>${esc(e.meanings.slice(0, 3).join(', '))}</b><div class="tip-sub" lang="ja">${esc(e.readings.slice(0, 4).join('、'))}</div>`
    : dict
      ? `<b>${esc(dict.replaceAll('; ', ', '))}</b><div class="tip-sub">Dictionary meaning (KANJIDIC2)</div>`
      : `<b>Not on ${wkName()}</b>`;
  return `
    <div class="tip-head"><span class="tip-char k-${st}" lang="ja">${esc(char)}</span><div>${head}</div></div>
    <div class="tip-row">${e ? `Level ${e.level} · ${e.srsStage == null ? 'Locked' : esc(SRS_NAMES[e.srsStage] ?? '')}` : `Not taught on ${wkName()}`}</div>
    ${meta && kanjiFacts(meta) ? `<div class="tip-sub">${kanjiFacts(meta)}</div>` : ''}
    <div class="tip-row">${statusLabel(st)}</div>`;
}

function showTip(target: HTMLElement) {
  if (!analysis) return;
  const i = Number(target.dataset.i);
  const t = analysis.tokens[i];
  if (!t) return;
  const word = t.word != null ? analysis.words[t.word] : null;
  $('tip').innerHTML = kanjiTipHtml(t.text, t.entry, t.status ?? 'outside') + wordTip(word, !!t.gap);
  placeTip(target);
}

/** Tooltip for a kanji in the "Kanji to learn next" list. */
function showUnknownTip(target: HTMLElement) {
  if (!analysis) return;
  const u = analysis.unknown.find((x) => x.char === target.dataset.c);
  if (!u) return;
  $('tip').innerHTML =
    kanjiTipHtml(u.char, knowledge?.kanji.get(u.char), u.status) +
    `<div class="tip-row">Appears ${u.count.toLocaleString()} time${u.count === 1 ? '' : 's'} in this text</div>`;
  placeTip(target);
}

// ---------- settings dialog ----------
function openSettings() {
  $<HTMLInputElement>('api-key').value = getToken();
  $<HTMLSelectElement>('threshold').value = threshold;
  const d = $<HTMLDialogElement>('settings');
  d.returnValue = ''; // Esc keeps the previous value, which could be a "save" from last time
  if (!d.open) d.showModal();
}

// ---------- help window ----------
async function openHelp() {
  try {
    const help = await import('./help-view');
    help.openHelp({ openSettings, openView: setView });
    setHelpSeen();
  } catch (e) {
    status(`Could not open Help: ${(e as Error).message}`, 'error');
  }
}

// ---------- wire up ----------
{
  // selects
  $('builtin-select').innerHTML = builtins.map((b, i) => `<option value="${i}">${esc(b.title)}</option>`).join('');
  $('aozora-select').innerHTML = AOZORA_WORKS.map((w) => `<option value="${w.id}">${esc(`${w.title}（${w.author}）`)}</option>`).join('');
  const bsel = $<HTMLSelectElement>('builtin-select');
  const asel = $<HTMLSelectElement>('aozora-select');
  const aspan = $<HTMLSelectElement>('aozora-span');
  bsel.value = String(ui.builtin);
  asel.value = ui.aozora;
  aspan.value = ui.aozoraSpan;
  $<HTMLTextAreaElement>('paste-text').value = ui.paste;
  $<HTMLInputElement>('whatif-on').checked = ui.whatIfOn;
  $<HTMLInputElement>('show-words').checked = ui.showWords;
  $<HTMLInputElement>('kana-known').checked = ui.kanaKnown;
  $<HTMLInputElement>('show-grammar').checked = ui.showGrammar;

  document.querySelectorAll<HTMLButtonElement>('.tabs [role=tab]').forEach((b) => b.addEventListener('click', () => setSource(b.dataset.src!)));
  bsel.addEventListener('change', () => {
    ui.builtin = Number(bsel.value);
    saveUi();
    useSample(builtins[ui.builtin]);
  });
  asel.addEventListener('change', () => {
    ui.aozora = asel.value;
    saveUi();
  });
  aspan.addEventListener('change', () => {
    ui.aozoraSpan = aspan.value;
    saveUi();
  });
  $('aozora-load').addEventListener('click', loadAozora);
  $('wiki-random').addEventListener('click', (e) =>
    withBusy(e.currentTarget as HTMLButtonElement, 'Fetching a random Wikipedia article…', async () => useSample(await randomWikipedia())),
  );
  $('wiki-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const title = $<HTMLInputElement>('wiki-title').value;
    if (title.trim()) withBusy(null, `Loading 「${title}」…`, async () => useSample(await wikipediaArticle(title)));
  });
  $('news-random').addEventListener('click', (e) =>
    withBusy(e.currentTarget as HTMLButtonElement, 'Fetching a random Wikinews article…', async () => useSample(await randomWikinews())),
  );
  const paste = $<HTMLTextAreaElement>('paste-text');
  paste.addEventListener('input', () => {
    ui.paste = paste.value;
    saveUi();
  });
  $('paste-go').addEventListener('click', () => {
    if (paste.value.trim()) useSample({ title: 'Your text', source: 'Pasted', text: paste.value });
  });

  // what-if
  const on = $<HTMLInputElement>('whatif-on');
  const lvl = $<HTMLInputElement>('whatif-level');
  on.addEventListener('change', () => {
    ui.whatIfOn = on.checked;
    saveUi();
    refresh();
  });
  // Dragging the slider fires many input events per frame; redraw at most once a frame.
  let frame = 0;
  lvl.addEventListener('input', () => {
    ui.whatIfLevel = Number(lvl.value);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      saveUi();
      refresh();
    });
  });
  $('curve').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('.bar');
    if (!b) return;
    ui.whatIfLevel = Number(b.dataset.level);
    ui.whatIfOn = true;
    on.checked = true;
    lvl.value = String(ui.whatIfLevel);
    saveUi();
    refresh();
  });
  $('show-words').addEventListener('change', (e) => {
    ui.showWords = (e.target as HTMLInputElement).checked;
    saveUi();
    refresh();
  });
  $('kana-known').addEventListener('change', (e) => {
    ui.kanaKnown = (e.target as HTMLInputElement).checked;
    saveUi();
    document.body.classList.toggle('kana-known', ui.kanaKnown);
  });

  $('show-grammar').addEventListener('change', (e) => {
    ui.showGrammar = (e.target as HTMLInputElement).checked;
    saveUi();
    refresh();
  });

  // tooltip: hover on desktop, tap on touch
  const view = $('text-view');
  const hoverText = (el: HTMLElement) => {
    const g = ui.showGrammar ? el.closest<HTMLElement>('.g') : null;
    if (g) return showGrammarTip(g);
    const k = el.closest<HTMLElement>('.k');
    if (k) return showTip(k);
    const w = el.closest<HTMLElement>('.w');
    if (w) showWordTip(w);
  };
  view.addEventListener('pointerover', (e) => {
    if (!tipPinned) hoverText(e.target as HTMLElement);
  });
  view.addEventListener('pointerout', (e) => {
    if (!tipPinned && (e.target as HTMLElement).closest('.k, .w, .g') && e.pointerType === 'mouse') $('tip').hidden = true;
  });
  // Clicking a particle or conjugation pins its tooltip, so the guide and dictionary links can be clicked.
  view.addEventListener('click', (e) => {
    const g = ui.showGrammar ? (e.target as HTMLElement).closest<HTMLElement>('.g') : null;
    if (!g) return;
    tipPinned = false;
    showGrammarTip(g);
    tipPinned = true;
  });
  const unknownList = $('unknown');
  unknownList.addEventListener('pointerover', (e) => {
    const uk = (e.target as HTMLElement).closest<HTMLElement>('.uk');
    if (uk) showUnknownTip(uk);
  });
  unknownList.addEventListener('pointerout', (e) => {
    if ((e.target as HTMLElement).closest('.uk') && e.pointerType === 'mouse') $('tip').hidden = true;
  });
  unknownList.addEventListener('focusin', (e) => {
    const uk = (e.target as HTMLElement).closest<HTMLElement>('.uk');
    if (uk) showUnknownTip(uk);
  });
  unknownList.addEventListener('focusout', () => ($('tip').hidden = true));
  document.addEventListener('pointerdown', (e) => {
    const el = e.target as HTMLElement;
    if (el.closest('.tip')) return;
    if (tipPinned) {
      tipPinned = false;
      if (view.contains(el)) hoverText(el);
    }
    if (!el.closest('.k, .w, .uk, .g')) $('tip').hidden = true;
  });

  // settings
  $('open-help').addEventListener('click', openHelp);
  $('open-settings').addEventListener('click', openSettings);
  $('toggle-key').addEventListener('click', (e) => {
    const inp = $<HTMLInputElement>('api-key');
    inp.type = inp.type === 'password' ? 'text' : 'password';
    (e.currentTarget as HTMLButtonElement).textContent = inp.type === 'password' ? 'Show' : 'Hide';
  });
  // A plain button, so pressing Enter in the token field submits with Save rather than Cancel.
  $('cancel-settings').addEventListener('click', () => $<HTMLDialogElement>('settings').close());
  $('clear-cache').addEventListener('click', async () => {
    await cacheClear();
    status('Cached WaniKani subjects cleared. They will download again on the next load.');
  });
  $('settings').addEventListener('close', () => {
    const d = $<HTMLDialogElement>('settings');
    if (d.returnValue !== 'save') return;
    const oldToken = getToken();
    setToken($<HTMLInputElement>('api-key').value);
    threshold = $<HTMLSelectElement>('threshold').value as KnownThreshold;
    setThreshold(threshold);
    if (ctx) ctx.knownStage = THRESHOLD_STAGE[threshold];
    VIEW_IDS.forEach((v) => stale.add(v));
    if (getToken() !== oldToken || !knowledge) loadData();
    else {
      externalRefresh();
      refresh();
      refreshProgress();
    }
  });

  document.querySelectorAll<HTMLButtonElement>('.views [data-view]').forEach((b) =>
    b.addEventListener('click', () => setView(b.dataset.view as ViewId)),
  );
  setView(currentView);
  setSource(ui.source);
  initReader({ useSample, knowledge: () => knowledge, scenario, status });
  attachTips($('bk-chapters'), () => new Map());
  initExternal($('ext'), {
    onChange: () => {
      if (knowledge) knowledge.ext = currentExt();
      refresh();
    },
    knowledge: () => knowledge,
    knownStage: () => THRESHOLD_STAGE[threshold],
    status,
  });
  useSample(builtins[ui.builtin] ?? builtins[0]);
  loadData();
}
