// Rendering for the Progress tab: SRS heatmap, review analytics and the kanji frequency map.
// Charts are plain HTML/SVG; one delegated tooltip handler serves every chart.
import {
  STAGE_LABELS,
  TYPE_LABEL,
  accuracy,
  answerTotals,
  accuracyByType,
  accuracyHistogram,
  freqAnalysis,
  hourMatrix,
  leechScore,
  levelRows,
  overview,
  reviewed,
  stageCounts,
  stageIndex,
  worstItems,
  type Acc,
  type FreqAnalysis,
  type Item,
  type ItemKind,
  type TypeKey,
  type WorstSort,
  MEASURE_LABEL,
  groupAccuracy,
  itemAccuracy,
  measureOf,
  type AccMeasure,
  type GroupAcc,
} from './progress';
import { snapshotDeltas } from './snapshots';
import { levelLimit, notWkShort, wkName } from './subscription';
import { kanjiFacts, kanjiMeaning, kanjiMeta } from './kanji-grids';
import { renderLeeches } from './leech-view';
import { FREQ_CORPORA } from './freq-data';
import { DAYS, accTip, countColumns, esc, hideTip, itemTip, num, pctS, percentColumns, seg, showTipAt, showTipFor, statTile } from './ui-common';
import type { ViewCtx } from './context';

let viewCtx: ViewCtx | null = null;

type ColorBy = 'stage' | 'accuracy' | 'leech' | 'next';
interface ProgressUi {
  show: 'all' | ItemKind;
  colorBy: ColorBy;
  levels: 'all' | 'mine';
  size: 'small' | 'large';
  worstSort: WorstSort;
  worstKind: 'all' | ItemKind;
  measure: AccMeasure;
  corpus: string;
  freqRange: number;
  freqColor: 'stage' | 'level';
}

const UI_KEY = 'wk.progressUi';
function loadUi(): ProgressUi {
  let saved: Partial<ProgressUi> = {};
  try {
    saved = JSON.parse(localStorage.getItem(UI_KEY) ?? '{}');
  } catch {
    /* ignore */
  }
  return {
    show: 'all',
    colorBy: 'stage',
    levels: 'all',
    size: 'small',
    worstSort: 'leech',
    measure: 'wk',
    worstKind: 'all',
    corpus: 'news',
    freqRange: 2500,
    freqColor: 'stage',
    ...saved,
    // 'both' (kanji + vocabulary) predates radicals.
    ...((saved.show as string) === 'both' ? { show: 'all' as const } : {}),
  };
}
const ui = loadUi();
const saveUi = () => {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(ui));
  } catch {
    /* ignore */
  }
};

let items: Item[] = [];
let itemById = new Map<number, Item>();
let userLevel = 1;
let knownStage = 5;
let freq: FreqAnalysis | null = null;
let root: HTMLElement;

// ---------- color helpers ----------

function accBucket(it: Item): number {
  const s = it.stat;
  if (!s) return -1;
  const t = answerTotals(s, it.type);
  const n = t.correct + t.incorrect;
  if (!n) return -1;
  const a = t.correct / n;
  return a >= 0.95 ? 0 : a >= 0.9 ? 1 : a >= 0.8 ? 2 : a >= 0.7 ? 3 : a >= 0.6 ? 4 : 5;
}
const ACC_LEGEND = ['95–100%', '90–95%', '80–90%', '70–80%', '60–70%', 'under 60%'];

function leechBucket(it: Item): number {
  if (!it.stat || answerTotals(it.stat, it.type).incorrect === 0) return it.stat ? 0 : -1;
  const l = leechScore(it.stat, it.type);
  return l < 0.25 ? 1 : l < 0.5 ? 2 : l < 1 ? 3 : l < 2 ? 4 : 5;
}
const LEECH_LEGEND = ['never missed', 'under 0.25', '0.25–0.5', '0.5–1', '1–2 (leech)', '2 or more'];

function nextBucket(it: Item, now: number): number {
  if (!it.availableAt) return -1;
  const h = (Date.parse(it.availableAt) - now) / 3600_000;
  return h <= 0 ? 0 : h <= 1 ? 1 : h <= 6 ? 2 : h <= 24 ? 3 : h <= 72 ? 4 : h <= 168 ? 5 : 6;
}
const NEXT_LEGEND = ['due now', 'within 1 h', '1–6 h', '6–24 h', '1–3 days', '3–7 days', 'later'];

function tileClass(it: Item, now: number): string {
  switch (ui.colorBy) {
    case 'accuracy': {
      const b = accBucket(it);
      return b < 0 ? 'none' : `ac${b}`;
    }
    case 'leech': {
      const b = leechBucket(it);
      return b < 0 ? 'none' : `ac${b}`;
    }
    case 'next': {
      const b = nextBucket(it, now);
      return b < 0 ? 'none' : `nx${b}`;
    }
    default:
      return `st${stageIndex(it.stage)}`;
  }
}

const levelBand = (level: number) => Math.min(5, Math.floor((level - 1) / 10));
const BAND_LABEL = ['1–10', '11–20', '21–30', '31–40', '41–50', '51–60'];

// ---------- shared chart pieces ----------

// ---------- 1. SRS heatmap ----------

function renderHeatmap() {
  const now = Date.now();
  const rows = levelRows(items).filter((r) => ui.levels === 'all' || r.level <= userLevel);
  const kinds: ItemKind[] = ui.show === 'all' ? ['radical', 'kanji', 'vocab'] : [ui.show];
  const KIND_HEAD: Record<ItemKind, string> = { radical: 'Radicals', kanji: 'Kanji', vocab: 'Vocabulary' };
  const KIND_FR: Record<ItemKind, string> = { radical: '0.7fr', kanji: '1fr', vocab: '2fr' };
  const cols = `54px ${kinds.map((k) => `minmax(0, ${KIND_FR[k]})`).join(' ')}`;
  const rc = stageCounts(items, 'radical');
  const kc = stageCounts(items, 'kanji');
  const vc = stageCounts(items, 'vocab');

  const stackBar = (counts: number[], label: string) => {
    const total = counts.reduce((a, b) => a + b, 0) || 1;
    return `<div class="stack-row"><span class="stack-label">${label}</span><div class="stack">${counts
      .map((c, i) =>
        c ? `<i class="st${i}" style="flex:${c}" data-tip="${esc(`<b>${label} · ${STAGE_LABELS[i]}</b><div>${num(c)} items (${pctS(c / total)})</div>`)}"></i>` : '',
      )
      .join('')}</div><span class="stack-total">${num(total)}</span></div>`;
  };

  let legend: string;
  if (ui.colorBy === 'stage') {
    legend = STAGE_LABELS.map((l, i) => `<span class="lg"><b class="sw st${i}"></b>${l} <i>${num(rc[i] + kc[i] + vc[i])}</i></span>`).join('');
  } else {
    const labels = ui.colorBy === 'accuracy' ? ACC_LEGEND : ui.colorBy === 'leech' ? LEECH_LEGEND : NEXT_LEGEND;
    const prefix = ui.colorBy === 'next' ? 'nx' : 'ac';
    legend =
      labels.map((l, i) => `<span class="lg"><b class="sw ${prefix}${i}"></b>${l}</span>`).join('') +
      `<span class="lg"><b class="sw none"></b>${ui.colorBy === 'next' ? 'no review scheduled' : 'not reviewed yet'}</span>`;
  }

  const face = (it: Item) => (it.image ? `<img src="${esc(it.image)}" alt="${esc(it.meaning)}" loading="lazy">` : esc(it.chars));
  const tiles = (list: Item[]) =>
    list.map((it) => `<i class="t ${tileClass(it, now)}${it.kind === 'radical' ? ' rad' : ''}" data-id="${it.id}">${ui.size === 'large' ? face(it) : ''}</i>`).join('');

  const grid = rows
    .map((r) => {
      const ratio = r.kanji.length ? r.kanjiPassed / r.kanji.length : 0;
      const cur = r.level === userLevel ? ' cur' : '';
      return `<div class="hm-row${cur}" style="grid-template-columns:${cols}">
        <div class="hm-label" data-tip="${esc(`<b>Level ${r.level}</b><div>${r.kanjiPassed}/${r.kanji.length} kanji at Guru or above (${pctS(ratio, 0)}; level-up needs 90%)</div><div>${r.radicalPassed}/${r.radical.length} radicals · ${r.vocabPassed}/${r.vocab.length} vocabulary at Guru or above</div>`)}">
          <b>${r.level}</b><span class="pass"><i style="width:${(ratio * 100).toFixed(1)}%"></i></span>
        </div>
        ${kinds.map((k) => `<div class="hm-tiles">${tiles(r[k])}</div>`).join('')}
      </div>`;
    })
    .join('');

  root.querySelector('#hm')!.innerHTML = `
    <div class="ctl-row">
      ${seg('show', ui.show, [['all', 'All types'], ['radical', 'Radicals'], ['kanji', 'Kanji'], ['vocab', 'Vocabulary']])}
      ${seg('colorBy', ui.colorBy, [['stage', 'SRS stage'], ['accuracy', 'Accuracy'], ['leech', 'Leech score'], ['next', 'Next review']])}
      ${seg('levels', ui.levels, [['all', 'All levels'], ['mine', 'Up to my level']])}
      ${seg('size', ui.size, [['large', 'Characters'], ['small', 'Dense']])}
    </div>
    <div class="stacks">${stackBar(rc, 'Radicals')}${stackBar(kc, 'Kanji')}${stackBar(vc, 'Vocabulary')}</div>
    <div class="legend">${legend}</div>
    <div class="hm ${ui.size}">
      <div class="hm-row hm-head" style="grid-template-columns:${cols}"><span>Level</span>${kinds.map((k) => `<span>${KIND_HEAD[k]}</span>`).join('')}</div>
      ${grid}
    </div>`;
}

// ---------- 2. Review analytics ----------

function renderAnalytics() {
  const el = root.querySelector('#ra')!;
  const o = overview(items);
  if (!o.reviewedItems) {
    el.innerHTML = '<p class="hint">No review statistics yet. Finish some reviews on WaniKani and reload.</p>';
    return;
  }
  const byType = accuracyByType(items);
  const hm = hourMatrix(items);
  const hist = ui.measure === 'wk' ? accuracyHistogram(items) : measureHistogram(items, ui.measure);
  const maxLevelSeen = Math.max(10, userLevel, ...reviewed(items).map((i) => i.level));

  const typeRows = (Object.keys(TYPE_LABEL) as TypeKey[])
    .filter((t) => byType[t].all.items)
    .map((t) => {
      const r = byType[t];
      const bar = (label: string, a: Acc, cls: string) =>
        a.items
          ? `<div class="hbar-row" data-tip="${esc(accTip(`${TYPE_LABEL[t]} · ${label}`, a))}"><span>${label}</span><div class="hbar"><i class="${cls}" style="width:${((accuracy(a) ?? 0) * 100).toFixed(1)}%"></i></div><b>${pctS(accuracy(a))}</b></div>`
          : '';
      return `<div class="hbar-group"><h4>${TYPE_LABEL[t]} <span class="hint">${num(r.all.items)} items</span></h4>${bar('Meaning', r.meaning, 'c-meaning')}${bar('Reading', r.reading, 'c-reading')}</div>`;
    })
    .join('');

  const M = ui.measure;
  const mName = M === 'wk' ? 'WaniKani accuracy' : M === 'review' ? 'per-review accuracy' : 'strict accuracy';
  const gTip = (title: string, g: GroupAcc) =>
    `<b>${esc(title)}</b><div>${pctS(g.value)} ${mName}</div><div class="tip-sub">${num(g.items)} items · ${num(g.sessions)} reviews · ${num(g.correct)} right / ${num(g.incorrect)} wrong answers</div>`;
  const rv = reviewed(items);
  const stageCols = percentColumns(
    [1, 2, 3, 4, 5, 6, 7, 8, 9].map((st, i) => {
      const g = groupAccuracy(rv.filter((it) => it.stage === st), M);
      return { label: ['A1', 'A2', 'A3', 'A4', 'G1', 'G2', 'M', 'E', 'B'][i], value: g.value, tip: gTip(`Items now at ${STAGE_LABELS[st + 1]}`, g), cls: `cst${st + 1}` };
    }),
  );

  const levelCols = (kind: ItemKind) =>
    percentColumns(
      Array.from({ length: maxLevelSeen }, (_, i) => {
        const g = groupAccuracy(rv.filter((it) => it.kind === kind && it.level === i + 1), M);
        return { label: String(i + 1), value: g.value, tip: gTip(`Level ${i + 1} ${{ radical: 'radicals', kanji: 'kanji', vocab: 'vocabulary' }[kind]}`, g), cls: kind === 'vocab' ? 'c-reading' : 'c-meaning' };
      }),
      { axisEvery: maxLevelSeen > 20 ? 5 : 1 },
    );

  const maxCell = Math.max(1, ...hm.counts.flat());
  const heat = `<div class="dow-heat">
      <span></span>${Array.from({ length: 24 }, (_, h) => `<span class="hh">${h % 3 === 0 ? h : ''}</span>`).join('')}
      ${hm.counts
        .map(
          (row, d) =>
            `<span class="dd">${DAYS[d]}</span>${row
              .map((c, h) => {
                const ok = hm.correct[d][h];
                const tip = `<b>${DAYS[d]} ${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59</b><div>${num(c)} items last reviewed here</div>${c ? `<div>${pctS(ok / c, 0)} of them answered correctly</div>` : ''}`;
                return `<i style="--a:${c ? (0.12 + 0.88 * (c / maxCell)).toFixed(3) : 0}" data-tip="${esc(tip)}"></i>`;
              })
              .join('')}`,
        )
        .join('')}
    </div>`;
  const hourCols = percentColumns(
    hm.byHour.map((b, h) => ({
      label: String(h),
      value: b.n ? b.correct / b.n : null,
      tip: `<b>${String(h).padStart(2, '0')}:00 hour</b><div>${b.n ? `${pctS(b.correct / b.n, 0)} of latest reviews correct` : 'No reviews'}</div><div class="tip-sub">${num(b.n)} items</div>`,
      cls: 'c-meaning',
    })),
    { axisEvery: 3 },
  );

  const histCols = countColumns(
    hist.map((c, i) => ({
      label: i % 4 === 0 ? `${i * 5}` : '',
      value: c,
      tip: `<b>${i * 5}–${i * 5 + 5}% ${ui.measure === 'wk' ? 'accuracy' : ui.measure === 'review' ? 'per-review accuracy' : 'strict accuracy'}</b><div>${num(c)} items</div>`,
      cls: 'c-reading',
    })),
  );

  const worst = worstItems(items, ui.worstSort, 60, ui.worstKind === 'all' ? undefined : ui.worstKind);
  const th = (key: WorstSort | null, label: string) =>
    key ? `<th><button type="button" data-sort="${key}" aria-pressed="${ui.worstSort === key}">${label}</button></th>` : `<th>${label}</th>`;
  const table = worst.length
    ? `<div class="table-wrap"><table class="worst">
      <thead><tr>${th(null, 'Item')}${th(null, 'Meaning')}${th(null, 'Lvl')}${th(null, 'Stage')}${th('leech', 'Leech')}${th('accuracy', 'Overall')}${th('meaning', 'Meaning')}${th('reading', 'Reading')}${th(null, 'Strict')}${th('incorrect', 'Misses')}${th(null, 'Streak')}</tr></thead>
      <tbody>${worst
        .map(
          (r) => `<tr data-id="${r.item.id}">
          <td><span class="t-inline st${stageIndex(r.item.stage)}" lang="ja">${r.item.image ? `<img src="${esc(r.item.image)}" alt="">` : esc(r.item.chars)}</span></td>
          <td class="mn">${esc(r.item.meaning)}<div class="hint" lang="ja">${esc(r.item.reading)}</div></td>
          <td>${r.item.level}</td><td>${STAGE_LABELS[stageIndex(r.item.stage)]}</td>
          <td><b>${r.leech.toFixed(2)}</b></td><td>${pctS(r.accuracy, 0)}</td><td>${pctS(r.meaningAcc, 0)}</td><td>${pctS(r.readingAcc, 0)}</td><td>${pctS(itemAccuracy(r.item.stat, r.item.type)?.strict ?? null, 0)}</td>
          <td>${r.incorrect}</td><td>${r.item.stat.meaningStreak}${r.readingAcc != null ? `/${r.item.stat.readingStreak}` : ''}</td></tr>`,
        )
        .join('')}</tbody></table></div>`
    : '<p class="hint">No missed answers yet. Nothing to show.</p>';

  const gAll = { wk: groupAccuracy(rv, 'wk'), review: groupAccuracy(rv, 'review'), strict: groupAccuracy(rv, 'strict') };
  el.innerHTML = `
    <div class="ctl-row"><span class="hint">Count accuracy as</span>${seg('measure', ui.measure, [['wk', 'WaniKani'], ['review', 'Per review (meaning × reading)'], ['strict', 'Strict (both right, worst case)']])}</div>
    <div class="stats">
      ${statTile('Overall accuracy', pctS(accuracy(o.all)), `${num(o.all.correct + o.all.incorrect)} answers (WaniKani's way)`)}
      ${statTile('Per review', pctS(gAll.review.value), 'meaning right first time × reading right first time')}
      ${statTile('Strict', pctS(gAll.strict.value), `both parts right, worst case · ${num(gAll.strict.sessions)} reviews`)}
      ${statTile('Meaning', pctS(accuracy(o.meaning)), `${num(o.meaning.incorrect)} misses`)}
      ${statTile('Reading', pctS(accuracy(o.reading)), `${num(o.reading.incorrect)} misses`)}
      ${statTile('Items reviewed', num(o.reviewedItems), `of ${num(items.filter((i) => (i.stage ?? 0) >= 1).length)} started`)}
      ${statTile('Leeches', num(o.leeches), 'leech score 1 or more')}
    </div>
    <div class="ra-grid">
      <div class="panel"><h3>Accuracy by item type</h3><p class="hint">Lifetime share of answers correct.</p>
        <div class="lg-inline"><span class="lg"><b class="sw c-meaning"></b>Meaning</span><span class="lg"><b class="sw c-reading"></b>Reading</span></div>${typeRows}</div>
      <div class="panel"><h3>Accuracy by current SRS stage</h3><p class="hint">Lifetime ${mName} of the items now sitting at each stage.</p>${stageCols}</div>
      <div class="panel"><h3>Accuracy distribution</h3><p class="hint">Items by lifetime ${mName} (5-point bins).</p>${histCols}</div>
      ${trueAccuracyPanels(rv, maxLevelSeen)}
      <div class="panel wide"><h3>When you review</h3><p class="hint">WaniKani no longer serves full review history, so this uses each item's <b>latest</b> review: when it happened (your local time) and whether it was answered correctly. Darker = more items.</p>
        ${heat}<h4 class="sub-h">Latest-review accuracy by hour</h4>${hourCols}</div>
      <div class="panel"><h3>Kanji accuracy by level</h3><p class="hint">${mName[0].toUpperCase() + mName.slice(1)}.</p>${levelCols('kanji')}</div>
      <div class="panel"><h3>Vocabulary accuracy by level</h3>${levelCols('vocab')}</div>
      <div class="panel"><h3>Radical accuracy by level <span class="hint">(meaning only)</span></h3>${levelCols('radical')}</div>
      <div class="panel wide"><div class="panel-head"><div><h3>Worst items</h3><p class="hint">Leech score = misses ÷ current streak<sup>1.5</sup> (worse of meaning and reading). Click a column to sort.</p></div>
        ${seg('worstKind', ui.worstKind, [['all', 'All'], ['radical', 'Radicals'], ['kanji', 'Kanji'], ['vocab', 'Vocabulary']])}</div>${table}</div>
    </div>`;
}

function measureHistogram(list: Item[], m: AccMeasure): number[] {
  const bins = new Array(20).fill(0);
  for (const it of list) {
    const v = measureOf(it, m);
    if (v != null) bins[Math.min(19, Math.floor(v * 20))]++;
  }
  return bins;
}

/** Idea 5: the three accuracy measures side by side, hardest levels, a meaning-vs-reading scatter and the snapshot trend. */
function trueAccuracyPanels(rv: Item[], maxLevel: number): string {
  const measures: AccMeasure[] = ['wk', 'review', 'strict'];
  const kinds: [string, Item[]][] = [
    ['All items', rv],
    ['Radicals', rv.filter((i) => i.type === 'radical')],
    ['Kanji', rv.filter((i) => i.type === 'kanji')],
    ['Vocabulary', rv.filter((i) => i.type === 'vocabulary')],
    ['Kana vocabulary', rv.filter((i) => i.type === 'kana_vocabulary')],
  ];
  const rows = kinds
    .filter(([, l]) => l.length)
    .map(([label, l]) => {
      const gs = measures.map((m) => groupAccuracy(l, m));
      return `<tr><td>${label}</td>${gs.map((g, i) => `<td><div class="mbar"><i class="mb${i}" style="width:${((g.value ?? 0) * 100).toFixed(1)}%"></i></div><b>${pctS(g.value)}</b></td>`).join('')}<td>${num(gs[0].sessions)}</td></tr>`;
    })
    .join('');
  const table = `<div class="table-wrap"><table class="worst macc"><thead><tr><th></th>${measures.map((m) => `<th>${MEASURE_LABEL[m]}</th>`).join('')}<th>Reviews</th></tr></thead><tbody>${rows}</tbody></table></div>`;

  // Hardest levels by strict accuracy (kanji and vocabulary with a reading part).
  const levels = Array.from({ length: maxLevel }, (_, i) => i + 1)
    .map((L) => ({ L, g: groupAccuracy(rv.filter((i) => i.level === L), 'strict'), w: groupAccuracy(rv.filter((i) => i.level === L), 'wk') }))
    .filter((x) => x.g.items >= 5 && x.g.value != null)
    .sort((a, b) => a.g.value! - b.g.value!)
    .slice(0, 10);
  const hardest = levels.length
    ? levels
        .map(
          (x) => `<div class="hbar-row" data-tip="${esc(`<b>Level ${x.L}</b><div>Strict ${pctS(x.g.value)} · WaniKani ${pctS(x.w.value)}</div><div class="tip-sub">${num(x.g.items)} items · ${num(x.g.sessions)} reviews</div>`)}"><span>Level ${x.L}</span><div class="hbar"><i class="mb2" style="width:${(x.g.value! * 100).toFixed(1)}%"></i></div><b>${pctS(x.g.value)}</b></div>`,
        )
        .join('')
    : '<p class="hint">Needs at least 5 reviewed items per level.</p>';

  // Scatter: meaning vs reading first-try accuracy per kanji/vocab item.
  const W = 300;
  const pts = rv
    .filter((i) => i.type === 'kanji' || i.type === 'vocabulary')
    .map((i) => ({ i, a: itemAccuracy(i.stat!, i.type)! }))
    .filter((p) => p.a && p.a.readingFirstTry != null);
  const sx = (v: number) => 30 + v * (W - 40);
  const sy = (v: number) => 10 + (1 - v) * (W - 40);
  const jitter = (id: number, k: number) => (((id * k) % 17) / 16 - 0.5) * 0.012;
  const scatter = `<svg class="lc-svg scatter" viewBox="0 0 ${W} ${W}">
    ${[0, 0.25, 0.5, 0.75, 1].map((g) => `<line class="grid" x1="${sx(0)}" x2="${sx(1)}" y1="${sy(g)}" y2="${sy(g)}"/><line class="grid" x1="${sx(g)}" x2="${sx(g)}" y1="${sy(0)}" y2="${sy(1)}"/><text x="${sx(0) - 4}" y="${sy(g) + 3}" text-anchor="end">${g * 100}</text><text x="${sx(g)}" y="${sy(0) + 14}" text-anchor="middle">${g * 100}</text>`).join('')}
    <line class="diag" x1="${sx(0)}" y1="${sy(0)}" x2="${sx(1)}" y2="${sy(1)}"/>
    ${pts.map((p) => `<circle cx="${sx(Math.min(1, p.a.meaningFirstTry + jitter(p.i.id, 7))).toFixed(1)}" cy="${sy(Math.min(1, p.a.readingFirstTry! + jitter(p.i.id, 13))).toFixed(1)}" r="3" class="sc-${p.i.kind}" data-id="${p.i.id}"/>`).join('')}
    <text x="${W / 2}" y="${W - 2}" text-anchor="middle">meaning right first time (%)</text>
    <text x="10" y="${W / 2}" text-anchor="middle" transform="rotate(-90 10 ${W / 2})">reading (%)</text>
  </svg>`;

  // Trend from snapshots.
  const deltas = viewCtx ? snapshotDeltas(viewCtx.snapshots) : [];
  const trend = deltas.length
    ? `<div class="chips">${deltas.slice(-14).map((d) => `<span class="lvl-chip" data-tip="${esc(`<b>${d.from} → ${d.to}</b><div>${num(d.reviews)} reviews</div><div>${num(d.correct)} right · ${num(d.incorrect)} wrong</div>`)}">${d.to.slice(5)} <b>${pctS(d.accuracy, 0)}</b></span>`).join('')}</div>`
    : `<p class="hint">Accuracy over time needs daily snapshots from at least two days (${num(viewCtx?.snapshots.length ?? 0)} so far). See the History tab.</p>`;

  return `<div class="panel wide"><h3>Three ways to count accuracy</h3>
      <p class="hint">WaniKani's figure divides right answers by all answers, so a review where you miss the reading twice and then get it still adds a right answer. <b>Per review</b> counts each completed review once: the share of reviews where the meaning was right first time, times the share where the reading was. <b>Strict</b> counts a review only when both were right first time, assuming every miss fell in a different review (the worst case). Your true both-right rate lies between the last two.</p>
      ${table}</div>
    <div class="panel"><h3>Hardest levels</h3><p class="hint">Lowest strict accuracy, levels with 5+ reviewed items.</p>${hardest}</div>
    <div class="panel"><h3>Meaning vs reading</h3><p class="hint">Each dot is a kanji (pink) or vocabulary item (blue): first-try accuracy on meaning across, reading up. Below the diagonal, the reading is the weak part.</p>${scatter}</div>
    <div class="panel"><h3>Accuracy over time</h3><p class="hint">WaniKani-style accuracy of the answers given between daily snapshots.</p>${trend}</div>`;
}

// ---------- 3. Kanji frequency map ----------

function renderFrequency() {
  const corpus = FREQ_CORPORA.find((c) => c.id === ui.corpus) ?? FREQ_CORPORA[0];
  freq = freqAnalysis(corpus, items, knownStage, levelLimit());
  const f = freq;
  const range = Math.min(ui.freqRange, f.ranks.length);
  const rowLen = 50;

  const tileCls = (r: FreqAnalysis['ranks'][number]) =>
    !r.item ? 'nowk' : ui.freqColor === 'level' ? `lb${levelBand(r.item.level)}` : `st${stageIndex(r.item.stage)}`;
  const rowsHtml: string[] = [];
  for (let start = 0; start < range; start += rowLen) {
    const slice = f.ranks.slice(start, Math.min(range, start + rowLen));
    rowsHtml.push(
      `<span class="fm-lab">${start + 1}</span><div class="fm-row">${slice.map((r) => `<i class="t ${tileCls(r)}" data-r="${r.rank - 1}"></i>`).join('')}</div>`,
    );
  }
  const legend =
    ui.freqColor === 'level'
      ? BAND_LABEL.map((l, i) => `<span class="lg"><b class="sw lb${i}"></b>Levels ${l}</span>`).join('')
      : STAGE_LABELS.map((l, i) => `<span class="lg"><b class="sw st${i}"></b>${l}</span>`).join('');

  const known = f.ranks.filter((r) => (r.item?.stage ?? -1) >= knownStage).length;
  const mil = f.milestones
    .map(
      (m) => `<div class="mil" data-tip="${esc(`<b>Top ${num(m.top)} kanji in ${corpus.label}</b><div>You know ${m.known}</div><div>${wkName()} teach${levelLimit() < 60 ? '' : 'es'} ${m.inWk}</div>`)}">
      <span>Top ${num(m.top)}</span><div class="mil-bar"><i class="m-wk" style="width:${((m.inWk / m.top) * 100).toFixed(1)}%"></i><i class="m-known" style="width:${((m.known / m.top) * 100).toFixed(1)}%"></i></div><b>${m.known}/${m.top}</b></div>`,
    )
    .join('');

  root.querySelector('#fq')!.innerHTML = `
    <div class="ctl-row">
      <label>Corpus <select id="fq-corpus">${FREQ_CORPORA.map((c) => `<option value="${c.id}"${c.id === corpus.id ? ' selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>
      ${seg('freqRange', String(ui.freqRange) as string, [['1000', 'Top 1,000'], ['2500', 'Top 2,500'], ['6000', 'Top 6,000']])}
      ${seg('freqColor', ui.freqColor, [['stage', 'Color by SRS stage'], ['level', 'Color by WaniKani level']])}
    </div>
    <div class="stats">
      ${statTile('Running text you can read', pctS(f.knownCoverage), `kanji occurrences covered by your ${num(known)} known kanji`)}
      ${statTile('Including in-progress', pctS(f.startedCoverage), 'every kanji you have started')}
      ${statTile(`All of ${wkName()}`, pctS(f.wkCoverage), `once you finish level ${levelLimit()}`)}
      ${statTile('Median rank of known kanji', f.knownMedianRank == null ? '–' : `#${num(Math.round(f.knownMedianRank))}`, `in ${num(corpus.documents)} ${corpus.id === 'aozora' ? 'books' : 'articles'}`)}
    </div>
    <div class="fq-grid">
      <div class="panel wide"><h3>Frequency map</h3>
        <p class="hint">Every kanji in rank order, most frequent first, ${rowLen} per row. Hatched tiles are kanji not on ${wkName()}.</p>
        <div class="legend">${legend}<span class="lg"><b class="sw nowk"></b>Not on ${wkName()}</span></div>
        <div class="fm">${rowsHtml.join('')}</div></div>
      <div class="panel"><h3>Known kanji in the top N</h3><p class="hint">Dark: you know it. Light: it's on ${wkName()}.</p>${mil}</div>
      <div class="panel"><h3>Coverage by frequency rank</h3><p class="hint">Share of running text covered by the top N kanji (ceiling) and by the ones you know.</p><div id="fq-curve" class="lchart"></div></div>
      <div class="panel wide"><h3>Coverage by WaniKani level</h3><p class="hint">Share of running text you'd read if you knew every WaniKani kanji up to each level. Bars up to your level are filled.</p>
        ${levelCoverageChart(f)}</div>
      <div class="panel wide"><h3>Where each level's kanji rank</h3><p class="hint">Each dot is one kanji, by frequency rank (log scale, 1 at the top). The tick marks the level's median. Dots in the bottom band fall outside the top ${num(f.ranks.length)}.</p>
        ${rankStrip(f)}</div>
      <div class="panel wide"><h3>Most useful kanji you don't know yet</h3><p class="hint">The most frequent kanji you haven't reached ${STAGE_LABELS[knownStage + 1]} on, with their WaniKani level.</p>
        <div class="unknown">${f.nextUseful
          .slice(0, 48)
          .map(
            (r) => `<span class="uk ${r.item ? `k-${(r.item.stage ?? 0) >= 1 ? 'learning' : 'later'}` : 'k-outside'}" data-r="${r.rank - 1}">
            <b lang="ja">${esc(r.char)}</b><small>#${r.rank}</small><i>${r.item ? `L${r.item.level}` : notWkShort()}</i></span>`,
          )
          .join('')}</div></div>
    </div>
    <p class="hint credit">Frequency data: <a href="https://github.com/scriptin/kanji-frequency" target="_blank" rel="noopener">scriptin/kanji-frequency</a>, CC BY 4.0.</p>`;
  drawCurve(f);
}

function levelCoverageChart(f: FreqAnalysis): string {
  const max = Math.max(...f.levels.map((l) => l.cumulative), 0.01);
  const cols = f.levels
    .map((l) => {
      const tip = `<b>Level ${l.level}</b><div>${l.kanji} kanji, +${pctS(l.gain, 2)} of running text</div><div>${pctS(l.cumulative)} cumulative</div><div class="tip-sub">Median rank #${Number.isFinite(l.medianRank) ? num(Math.round(l.medianRank)) : '–'}</div>`;
      const cls = l.level <= userLevel ? 'past' : 'future';
      const prev = l.cumulative - l.gain;
      return `<div class="pcol lc ${cls}${l.level === userLevel ? ' cur' : ''}" data-tip="${esc(tip)}">
        <i class="lc-prev" style="height:${((prev / max) * 100).toFixed(2)}%"></i><i class="lc-gain" style="height:${((l.gain / max) * 100).toFixed(2)}%"></i></div>`;
    })
    .join('');
  const gl = [0.25, 0.5, 0.75, 1].filter((g) => g <= max + 1e-9);
  return `<div class="pchart tall">
    <div class="pgrid">${gl.map((g) => `<span style="bottom:${((g / max) * 100).toFixed(2)}%">${g * 100}%</span>`).join('')}</div>
    <div class="pcols stacked" style="--n:${f.levels.length}">${cols}</div>
    <div class="paxis" style="--n:${f.levels.length}">${f.levels.map((l) => `<span>${l.level % 5 === 0 || l.level === 1 || f.levels.length <= 10 ? l.level : ''}</span>`).join('')}</div>
  </div>
  <div class="lg-inline"><span class="lg"><b class="sw lc-prev-sw"></b>Covered by earlier levels</span><span class="lg"><b class="sw lc-gain-sw"></b>Added by this level</span></div>`;
}

function rankStrip(f: FreqAnalysis): string {
  const W = 960;
  const H = 260;
  const padL = 44;
  const padB = 22;
  const outBand = 18;
  const n = f.levels.length;
  const colW = (W - padL) / n;
  const maxRank = f.ranks.length;
  const y = (rank: number) => (Number.isFinite(rank) ? ((Math.log10(rank) / Math.log10(maxRank)) * (H - padB - outBand - 6)) + 4 : H - padB - outBand / 2);
  const ticks = [1, 10, 100, 1000, maxRank >= 5000 ? 5000 : 2500].filter((t) => t <= maxRank);
  const dots: string[] = [];
  for (const l of f.levels) {
    const cx = padL + (l.level - 0.5) * colW;
    l.ranks.forEach((r, i) => {
      const jitter = (((i * 7919) % 13) / 12 - 0.5) * colW * 0.6;
      dots.push(`<circle cx="${(cx + jitter).toFixed(1)}" cy="${y(r).toFixed(1)}" r="1.7" class="${l.level <= userLevel ? 'd-past' : 'd-future'}"/>`);
    });
    if (Number.isFinite(l.medianRank)) dots.push(`<line x1="${cx - colW * 0.42}" x2="${cx + colW * 0.42}" y1="${y(l.medianRank)}" y2="${y(l.medianRank)}" class="med"/>`);
  }
  const hits = f.levels
    .map((l) => {
      const tip = `<b>Level ${l.level}</b><div>${l.kanji} kanji · median rank #${Number.isFinite(l.medianRank) ? num(Math.round(l.medianRank)) : '–'}</div><div>${l.ranks.filter((r) => r <= 1000).length} in the top 1,000 · ${l.ranks.filter((r) => !Number.isFinite(r)).length} outside the top ${num(maxRank)}</div>`;
      return `<rect x="${padL + (l.level - 1) * colW}" y="0" width="${colW}" height="${H - padB}" class="hit" data-tip="${esc(tip)}"/>`;
    })
    .join('');
  return `<svg class="strip" viewBox="0 0 ${W} ${H}" role="img" aria-label="Frequency ranks of each level's kanji">
    ${ticks.map((t) => `<line x1="${padL}" x2="${W}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${padL - 6}" y="${y(t) + 4}" text-anchor="end">#${num(t)}</text>`).join('')}
    <rect x="${padL}" y="${H - padB - outBand}" width="${W - padL}" height="${outBand}" class="outband"/>
    <text x="${padL - 6}" y="${H - padB - outBand / 2 + 4}" text-anchor="end">out</text>
    ${dots.join('')}
    ${f.levels.filter((l) => l.level % 5 === 0 || l.level === 1 || n <= 10).map((l) => `<text x="${padL + (l.level - 0.5) * colW}" y="${H - 6}" text-anchor="middle">${l.level}</text>`).join('')}
    ${hits}
  </svg>`;
}

function drawCurve(f: FreqAnalysis) {
  const host = root.querySelector<HTMLElement>('#fq-curve')!;
  const W = 460;
  const H = 240;
  const padL = 40;
  const padR = 12;
  const padT = 10;
  const padB = 24;
  const maxRank = f.ranks.length;
  const x = (r: number) => padL + (Math.log10(r) / Math.log10(maxRank)) * (W - padL - padR);
  const y = (v: number) => padT + (1 - v) * (H - padT - padB);
  const path = (key: 'all' | 'known') => f.curve.map((p, i) => `${i ? 'L' : 'M'}${x(p.rank).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');
  const last = f.curve[f.curve.length - 1];
  const xt = [1, 10, 100, 1000, maxRank].filter((t, i, a) => a.indexOf(t) === i);
  host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative coverage by frequency rank">
    ${[0, 0.25, 0.5, 0.75, 1].map((g) => `<line x1="${padL}" x2="${W - padR}" y1="${y(g)}" y2="${y(g)}" class="grid"/><text x="${padL - 6}" y="${y(g) + 4}" text-anchor="end">${g * 100}%</text>`).join('')}
    ${xt.map((t) => `<text x="${x(t)}" y="${H - 6}" text-anchor="middle">${num(t)}</text>`).join('')}
    <path d="${path('all')}" class="ln-all"/>
    <path d="${path('known')}" class="ln-known"/>
    <text x="${x(last.rank) - 4}" y="${y(last.all) + 16}" text-anchor="end" class="dl">top N kanji</text>
    <text x="${x(last.rank) - 4}" y="${Math.min(y(last.known) - 6, H - padB - 4)}" text-anchor="end" class="dl">known ${pctS(last.known)}</text>
    <line class="xhair" x1="0" x2="0" y1="${padT}" y2="${H - padB}" visibility="hidden"/>
    <rect class="hit" x="${padL}" y="${padT}" width="${W - padL - padR}" height="${H - padT - padB}"/>
  </svg>`;
  const svg = host.querySelector('svg')!;
  const hair = svg.querySelector<SVGLineElement>('.xhair')!;
  const hit = svg.querySelector<SVGRectElement>('.hit')!;
  hit.addEventListener('pointermove', (e) => {
    const box = svg.getBoundingClientRect();
    const sx = ((e.clientX - box.left) / box.width) * W;
    const rank = Math.pow(10, ((sx - padL) / (W - padL - padR)) * Math.log10(maxRank));
    const p = f.curve.reduce((best, c) => (Math.abs(Math.log(c.rank / rank)) < Math.abs(Math.log(best.rank / rank)) ? c : best), f.curve[0]);
    hair.setAttribute('x1', String(x(p.rank)));
    hair.setAttribute('x2', String(x(p.rank)));
    hair.setAttribute('visibility', 'visible');
    showTipAt(`<b>Top ${num(p.rank)} kanji</b><div>cover ${pctS(p.all)} of running text</div><div>you know kanji covering ${pctS(p.known)}</div>`, e.clientX, e.clientY);
  });
  hit.addEventListener('pointerleave', () => {
    hair.setAttribute('visibility', 'hidden');
    hideTip();
  });
}

function freqTip(r: FreqAnalysis['ranks'][number]): string {
  const it = r.item;
  const meta = kanjiMeta().get(r.char);
  const dict = it ? null : kanjiMeaning(r.char);
  const head = it
    ? `<b>${esc(it.meaning)}</b><div class="tip-sub" lang="ja">${esc(it.reading)}</div>`
    : dict
      ? `<b>${esc(dict.replaceAll('; ', ', '))}</b><div class="tip-sub">Dictionary meaning (KANJIDIC2)</div>`
      : `<b>Not on ${wkName()}</b>`;
  return `<div class="tip-head"><span class="tip-char" lang="ja">${esc(r.char)}</span><div>${head}</div></div>
    <div class="tip-row">Rank #${num(r.rank)} · ${pctS(r.share, 3)} of kanji in ${esc(freq?.corpus.label ?? '')}</div>
    <div class="tip-row">${it ? `Level ${it.level} · ${STAGE_LABELS[stageIndex(it.stage)]}` : `Not taught on ${wkName()}`}</div>
    ${meta && kanjiFacts(meta) ? `<div class="tip-sub">${kanjiFacts(meta)}</div>` : ''}`;
}

// ---------- tooltip ----------

function onOver(e: PointerEvent) {
  const el = e.target as Element;
  const tile = el.closest<HTMLElement>('[data-id]');
  if (tile) {
    const it = itemById.get(Number(tile.dataset.id));
    if (it) return showTipFor(tile, itemTip(it));
  }
  const fr = el.closest<HTMLElement>('[data-r]');
  if (fr && freq) {
    const r = freq.ranks[Number(fr.dataset.r)];
    if (r) return showTipFor(fr, freqTip(r));
  }
  const t = el.closest<HTMLElement | SVGElement>('[data-tip]');
  if (t) return showTipFor(t, (t as HTMLElement).dataset.tip!);
}

// ---------- public ----------

let wired = false;
function wire() {
  if (wired) return;
  wired = true;
  root.addEventListener('pointerover', onOver);
  root.addEventListener('pointerout', (e) => {
    if ((e as PointerEvent).pointerType === 'mouse' && (e.target as Element).closest('[data-id], [data-r], [data-tip]')) hideTip();
  });
  root.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!btn) return;
    if (btn.dataset.sort) {
      ui.worstSort = btn.dataset.sort as WorstSort;
      saveUi();
      return renderAnalytics();
    }
    const group = btn.closest<HTMLElement>('[data-ctl]');
    if (!group || btn.dataset.v == null) return;
    const key = group.dataset.ctl as keyof ProgressUi;
    (ui as unknown as Record<string, string | number>)[key] = key === 'freqRange' ? Number(btn.dataset.v) : btn.dataset.v;
    saveUi();
    hideTip();
    if (['show', 'colorBy', 'levels', 'size'].includes(key)) renderHeatmap();
    else if (key === 'worstKind' || key === 'measure') renderAnalytics();
    else renderFrequency();
  });
  root.addEventListener('change', (e) => {
    const t = e.target as HTMLSelectElement;
    if (t.id === 'fq-corpus') {
      ui.corpus = t.value;
      saveUi();
      renderFrequency();
    }
  });
}

/** Build (or rebuild) the Progress tab from loaded WaniKani data. Shares the app's item list rather than building its own. */
export function renderProgress(el: HTMLElement, c: ViewCtx) {
  viewCtx = c;
  root = el;
  ({ items, itemById, userLevel, knownStage } = c);
  wire();
  renderHeatmap();
  renderAnalytics();
  renderFrequency();
  renderLeeches(root.querySelector<HTMLElement>('#lc')!, items, userLevel);
}
