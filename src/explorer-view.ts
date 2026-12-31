// The Explorer tab (idea 6): every subject in a sortable, filterable table or icon grid, saved
// filters, and CSV / JSON export of whatever is filtered.
import { levelLimit } from './subscription';
import type { ViewCtx } from './context';
import { DEFAULT_FILTER, applyFilter, buildRows, sortRows, toCsv, toJson, type Filter, type Row, type SortKey } from './explorer';
import { STAGE_LABELS, stageCounts, type ItemKind } from './progress';
import { attachTips, download, esc, fmtDateTime, fmtDuration, hideTip, itemFace, num, pctS, persisted, seg } from './ui-common';
import { navigate } from './context';
import { focusGraph } from './graph-view';

const { ui, save } = persisted('wk.explorerUi', {
  filter: { ...DEFAULT_FILTER } as Filter,
  sort: 'level' as SortKey,
  dir: 1 as 1 | -1,
  view: 'table' as 'table' | 'grid',
  page: 0,
  saved: {
    Leeches: { ...DEFAULT_FILTER, minLeech: 1 },
    'Due in the next 24 h': { ...DEFAULT_FILTER, dueWithinHours: 24 },
    'JLPT N5 kanji': { ...DEFAULT_FILTER, kinds: ['kanji'], jlpt: [5] },
    'Apprentice items': { ...DEFAULT_FILTER, stages: [2, 3, 4, 5] },
  } as Record<string, Filter>,
});
ui.filter = { ...DEFAULT_FILTER, ...ui.filter };

const PAGE = 200;
const STAGE_GROUPS: [string, number[]][] = [
  ['Locked', [0]],
  ['Lessons', [1]],
  ['Apprentice', [2, 3, 4, 5]],
  ['Guru', [6, 7]],
  ['Master', [8]],
  ['Enlightened', [9]],
  ['Burned', [10]],
];

const COLUMNS: [SortKey, string, (r: Row) => string][] = [
  ['chars', 'Item', (r) => `<span class="t-inline st${r.stageIdx}" lang="ja">${itemFace(r.item)}</span>`],
  ['meaning', 'Meaning', (r) => `${esc(r.meaning)}<div class="hint" lang="ja">${esc(r.readings)}</div>`],
  ['type', 'Type', (r) => ({ radical: 'Radical', kanji: 'Kanji', vocabulary: 'Vocab', kana_vocabulary: 'Kana vocab' })[r.type as 'kanji'] ?? r.type],
  ['level', 'Lvl', (r) => String(r.level)],
  ['stageIdx', 'Stage', (r) => r.stage],
  ['nextReview', 'Next review', (r) => (r.nextReview ? `${fmtDuration(r.nextReview - Date.now())}<div class="hint">${fmtDateTime(r.nextReview)}</div>` : '–')],
  ['wkAcc', 'WK acc.', (r) => pctS(r.wkAcc, 0)],
  ['strictAcc', 'Strict', (r) => pctS(r.strictAcc, 0)],
  ['reviews', 'Reviews', (r) => (r.reviews ? num(r.reviews) : '–')],
  ['misses', 'Misses', (r) => (r.reviews ? num(r.misses) : '–')],
  ['leech', 'Leech', (r) => (r.leech == null ? '–' : r.leech.toFixed(2))],
  ['jlpt', 'JLPT', (r) => (r.jlpt ? `N${r.jlpt}` : '')],
  ['freq', 'Freq.', (r) => (r.freq ? `#${r.freq}` : '')],
  ['strokes', 'Strokes', (r) => (r.strokes ? String(r.strokes) : '')],
  ['partsOfSpeech', 'Part of speech', (r) => esc(r.partsOfSpeech)],
  ['started', 'Started', (r) => (r.started ? new Date(r.started).toLocaleDateString() : '')],
  ['passed', 'Passed', (r) => (r.passed ? new Date(r.passed).toLocaleDateString() : '')],
];

let ctx: ViewCtx;
let root: HTMLElement;
let rows: Row[] = [];
let wired = false;

export function renderExplorer(el: HTMLElement, c: ViewCtx) {
  ctx = c;
  root = el;
  rows = buildRows(ctx.items);
  if (!el.querySelector('#ex-filters')) {
    el.innerHTML = `<section><h2 class="sec-h">Item explorer</h2><p class="hint">Every WaniKani item with everything the dashboard knows about it. Filter, sort by any column, save a filter, export what's shown. Click an item to open it in the relationship explorer.</p>
      <div id="ex-filters" class="panel ex-filters"></div><div id="ex-out"></div></section>`;
  }
  if (!wired) {
    wired = true;
    attachTips(root, () => ctx.itemById);
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
    root.addEventListener('input', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.id === 'ex-text') {
        ui.filter.text = t.value;
        ui.page = 0;
        save();
        renderOut();
      }
    });
  }
  renderFilters();
  renderOut();
}

const chip = (group: string, value: string | number, label: string, on: boolean) =>
  `<button type="button" class="fchip" data-fg="${group}" data-fv="${value}" aria-pressed="${on}">${esc(label)}</button>`;

function renderFilters() {
  const f = ui.filter;
  const savedNames = Object.keys(ui.saved);
  root.querySelector('#ex-filters')!.innerHTML = `
    <div class="ex-row">
      <input id="ex-text" type="text" placeholder="Search characters, meaning, reading, part of speech" value="${esc(f.text)}" aria-label="Search">
      <label>Levels <input id="ex-lmin" type="number" min="1" max="${levelLimit()}" value="${Math.min(f.levelMin, levelLimit())}" class="num-in"> – <input id="ex-lmax" type="number" min="1" max="${levelLimit()}" value="${Math.min(f.levelMax, levelLimit())}" class="num-in"></label>
    </div>
    <div class="ex-row">
      <span class="hint">Type</span>${(['radical', 'kanji', 'vocab'] as ItemKind[]).map((k) => chip('kinds', k, { radical: 'Radicals', kanji: 'Kanji', vocab: 'Vocabulary' }[k], f.kinds.includes(k))).join('')}
      <span class="hint">Stage</span>${STAGE_GROUPS.map(([l, idx]) => chip('stages', idx.join('.'), l, idx.every((i) => f.stages.includes(i)))).join('')}
    </div>
    <div class="ex-row">
      <span class="hint">JLPT</span>${[5, 4, 3, 2, 1].map((n) => chip('jlpt', n, `N${n}`, f.jlpt.includes(n))).join('')}
      <label>Leech ≥ <input id="ex-leech" type="number" min="0" step="0.25" value="${f.minLeech}" class="num-in"></label>
      <label>Accuracy ≤ <input id="ex-acc" type="number" min="0" max="100" step="5" value="${f.maxAcc}" class="num-in">%</label>
      <label>Due within <select id="ex-due"><option value="">any time</option>${[1, 6, 24, 72, 168].map((h) => `<option value="${h}"${f.dueWithinHours === h ? ' selected' : ''}>${h < 24 ? `${h} h` : `${h / 24} d`}</option>`).join('')}</select></label>
      <label class="switch small"><input id="ex-reviewed" type="checkbox"${f.reviewedOnly ? ' checked' : ''}> Reviewed only</label>
    </div>
    <div class="ex-row">
      <label>Saved filters <select id="ex-saved"><option value="">Choose…</option>${savedNames.map((n) => `<option>${esc(n)}</option>`).join('')}</select></label>
      <button type="button" class="btn ghost small" id="ex-save">Save current…</button>
      <button type="button" class="btn ghost small" id="ex-del">Delete saved…</button>
      <button type="button" class="btn ghost small" id="ex-reset">Clear filters</button>
      <span class="spacer"></span>
      ${seg('view', ui.view, [['table', 'Table'], ['grid', 'Icon grid']])}
      <button type="button" class="btn small" id="ex-csv">Export CSV</button>
      <button type="button" class="btn ghost small" id="ex-json">Export JSON</button>
    </div>`;
}

function filtered(): Row[] {
  return sortRows(applyFilter(rows, ui.filter), ui.sort, ui.dir);
}

function renderOut() {
  const list = filtered();
  const host = root.querySelector('#ex-out')!;
  const counts = stageCounts(list.map((r) => r.item));
  const total = list.length || 1;
  const stack = `<div class="stack ex-stack">${counts.map((c, i) => (c ? `<i class="st${i}" style="flex:${c}" data-tip="${esc(`<b>${STAGE_LABELS[i]}</b><div>${num(c)} items (${pctS(c / total)})</div>`)}"></i>` : '')).join('')}</div>`;
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  ui.page = Math.min(ui.page, pages - 1);
  const pageRows = list.slice(ui.page * PAGE, (ui.page + 1) * PAGE);
  const pager =
    ui.view === 'table' && pages > 1
      ? `<div class="pager">${seg('page', String(ui.page), Array.from({ length: pages }, (_, i) => [String(i), `${i * PAGE + 1}–${Math.min(list.length, (i + 1) * PAGE)}`] as [string, string]))}</div>`
      : '';
  const head = `<div class="ex-sum"><b>${num(list.length)}</b> of ${num(rows.length)} items match ${stack}</div>`;
  if (ui.view === 'grid') {
    host.innerHTML = `${head}<div class="panel"><div class="kg large ex-grid" lang="ja">${list.map((r) => `<i class="t st${r.stageIdx}${r.item.kind === 'radical' ? ' rad' : ''}" data-id="${r.id}">${itemFace(r.item)}</i>`).join('')}</div></div>`;
    return;
  }
  const th = COLUMNS.map(([k, label]) => `<th><button type="button" data-sort="${k}" aria-pressed="${ui.sort === k}">${label}${ui.sort === k ? (ui.dir === 1 ? ' ▲' : ' ▼') : ''}</button></th>`).join('');
  host.innerHTML = `${head}${pager}<div class="panel"><div class="table-wrap"><table class="worst ex-table"><thead><tr>${th}</tr></thead><tbody>${pageRows
    .map((r) => `<tr data-id="${r.id}">${COLUMNS.map(([k, , f]) => `<td class="col-${k}">${f(r)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table></div></div>${pager}`;
}

function onClick(e: Event) {
  const el = e.target as Element;
  const btn = el.closest<HTMLButtonElement>('button');
  if (btn?.dataset.sort) {
    const k = btn.dataset.sort as SortKey;
    ui.dir = ui.sort === k ? ((-ui.dir) as 1 | -1) : 1;
    ui.sort = k;
    save();
    return renderOut();
  }
  if (btn?.dataset.fg) {
    const g = btn.dataset.fg as 'kinds' | 'stages' | 'jlpt';
    const vals: (string | number)[] = g === 'stages' ? btn.dataset.fv!.split('.').map(Number) : g === 'jlpt' ? [Number(btn.dataset.fv)] : [btn.dataset.fv!];
    const cur = ui.filter[g] as (string | number)[];
    const on = vals.every((v) => cur.includes(v));
    (ui.filter as unknown as Record<string, (string | number)[]>)[g] = on ? cur.filter((v) => !vals.includes(v)) : [...cur, ...vals];
    btn.setAttribute('aria-pressed', String(!on));
    ui.page = 0;
    save();
    return renderOut();
  }
  const group = btn?.closest<HTMLElement>('[data-ctl]');
  if (btn && group && btn.dataset.v != null) {
    if (group.dataset.ctl === 'view') ui.view = btn.dataset.v as 'table' | 'grid';
    if (group.dataset.ctl === 'page') ui.page = Number(btn.dataset.v);
    save();
    hideTip();
    if (group.dataset.ctl === 'view') renderFilters();
    return renderOut();
  }
  switch (btn?.id) {
    case 'ex-csv':
      return download(`wanikani-items-${new Date().toISOString().slice(0, 10)}.csv`, toCsv(filtered()), 'text/csv');
    case 'ex-json':
      return download(`wanikani-items-${new Date().toISOString().slice(0, 10)}.json`, toJson(filtered()), 'application/json');
    case 'ex-reset':
      ui.filter = { ...DEFAULT_FILTER };
      ui.page = 0;
      save();
      renderFilters();
      return renderOut();
    case 'ex-save': {
      const name = prompt('Name for this filter:')?.trim();
      if (!name) return;
      ui.saved[name] = structuredClone(ui.filter);
      save();
      return renderFilters();
    }
    case 'ex-del': {
      const name = (root.querySelector<HTMLSelectElement>('#ex-saved')!.value || prompt('Name of the saved filter to delete:'))?.trim();
      if (!name || !ui.saved[name]) return;
      delete ui.saved[name];
      save();
      return renderFilters();
    }
  }
  // Click an item (not a control) to open it in the relationship explorer.
  const row = el.closest<HTMLElement>('[data-id]');
  if (row && !btn) {
    hideTip();
    navigate('kanji');
    focusGraph(Number(row.dataset.id));
  }
}

function onChange(e: Event) {
  const t = e.target as HTMLInputElement & HTMLSelectElement;
  const f = ui.filter;
  switch (t.id) {
    case 'ex-lmin':
      f.levelMin = Number(t.value) || 1;
      break;
    case 'ex-lmax':
      f.levelMax = Number(t.value) || 60;
      break;
    case 'ex-leech':
      f.minLeech = Number(t.value) || 0;
      break;
    case 'ex-acc':
      f.maxAcc = t.value === '' ? 100 : Number(t.value);
      break;
    case 'ex-due':
      f.dueWithinHours = t.value ? Number(t.value) : null;
      break;
    case 'ex-reviewed':
      f.reviewedOnly = t.checked;
      break;
    case 'ex-saved':
      if (!t.value || !ui.saved[t.value]) return;
      ui.filter = { ...DEFAULT_FILTER, ...structuredClone(ui.saved[t.value]) };
      ui.page = 0;
      save();
      renderFilters();
      return renderOut();
    default:
      return;
  }
  ui.page = 0;
  save();
  renderOut();
}
