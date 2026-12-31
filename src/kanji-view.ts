// The Kanji tab: JLPT / Joyo / frequency coverage grids (idea 3) and the relationship explorer (idea 7).
import type { ViewCtx } from './context';
import { groupStats, groupsFor, kanjiFacts, kanjiMeaning, kanjiMeta, type Scheme } from './kanji-grids';
import { STAGE_LABELS, stageIndex, type Item } from './progress';
import { attachTips, esc, hideTip, num, pctS, persisted, seg, statTile } from './ui-common';
import { levelLimit, levelTicks, wkName } from './subscription';
import { renderGraph, graphClick } from './graph-view';

const { ui, save } = persisted('wk.kanjiUi', {
  scheme: 'jlpt' as Scheme,
  colorBy: 'stage' as 'stage' | 'level',
  size: 'large' as 'large' | 'small',
  goals: { N5: 100, N4: 100, N3: 90, N2: 75, N1: 50 } as Record<string, number>,
});

let ctx: ViewCtx;
let root: HTMLElement;
let wired = false;
let kanjiByChar = new Map<string, Item>();

const levelBand = (level: number) => Math.min(5, Math.floor((level - 1) / 10));

export function renderKanji(el: HTMLElement, c: ViewCtx) {
  ctx = c;
  root = el;
  kanjiByChar = new Map(ctx.items.filter((i) => i.kind === 'kanji').map((i) => [i.chars, i]));
  if (!el.querySelector('#kj-grids')) {
    el.innerHTML = `
      <nav class="jump" aria-label="Sections"><a href="#sec-kj-grids">JLPT &amp; Joyo coverage</a><a href="#sec-kj-graph">Relationships</a></nav>
      <section id="sec-kj-grids"><h2 class="sec-h">JLPT, Joyo and frequency coverage</h2>
        <p class="hint">Every kanji of each JLPT level, school grade or newspaper-frequency band, colored by your SRS stage. Hatched tiles are kanji not on <span id="kj-scope"></span>. Click a WaniKani kanji to open it in the relationship explorer.</p>
        <div id="kj-grids"></div></section>
      <section id="sec-kj-graph"><h2 class="sec-h">Kanji relationships</h2>
        <p class="hint">How an item connects: radicals → kanji → vocabulary, which reading each word uses, visually similar kanji, and kanji that share a sound component (phonetic families, from Keisei).</p>
        <div id="kj-graph"></div></section>`;
  }
  if (!wired) {
    wired = true;
    attachTips(root, () => ctx.itemById, charTip);
    root.addEventListener('click', onClick);
    root.addEventListener('change', onChange);
  }
  root.querySelector('#kj-scope')!.textContent = wkName();
  renderGrids();
  renderGraph(root.querySelector<HTMLElement>('#kj-graph')!, ctx);
}

function charTip(el: Element): string | null {
  const x = el.closest<HTMLElement>('[data-x]');
  if (!x) return null;
  const ch = x.dataset.x!;
  const m = kanjiMeta().get(ch);
  const it = kanjiByChar.get(ch);
  const meta = m && kanjiFacts(m) ? `<div class="tip-sub">${kanjiFacts(m)}</div>` : '';
  if (it)
    return `<div class="tip-head"><span class="tip-char" lang="ja">${esc(ch)}</span><div><b>${esc(it.meaning)}</b><div class="tip-sub" lang="ja">${esc(it.reading)}</div></div></div><div class="tip-row">Level ${it.level} · ${STAGE_LABELS[stageIndex(it.stage)]}</div>${meta}<div class="tip-sub">Click to open in the relationship explorer</div>`;
  const dict = kanjiMeaning(ch);
  return `<div class="tip-head"><span class="tip-char" lang="ja">${esc(ch)}</span><div>${
    dict ? `<b>${esc(dict.replaceAll('; ', ', '))}</b><div class="tip-sub">Dictionary meaning (KANJIDIC2)</div>` : `<b>Not on ${wkName()}</b>`
  }</div></div><div class="tip-row">Not taught on ${wkName()}</div>${meta}`;
}

function onClick(e: Event) {
  const t = e.target as Element;
  if (graphClick(t)) return;
  const x = t.closest<HTMLElement>('.kg [data-x]');
  if (x) {
    const it = kanjiByChar.get(x.dataset.x!);
    if (it) {
      hideTip();
      renderGraph(root.querySelector<HTMLElement>('#kj-graph')!, ctx, it.id);
      root.querySelector('#sec-kj-graph')!.scrollIntoView({ behavior: 'smooth' });
    }
    return;
  }
  const btn = t.closest<HTMLButtonElement>('button');
  const group = btn?.closest<HTMLElement>('[data-ctl]');
  if (!btn || !group || btn.dataset.v == null) return;
  const key = group.dataset.ctl as 'scheme' | 'colorBy' | 'size';
  if (!['scheme', 'colorBy', 'size'].includes(key)) return;
  (ui as Record<string, unknown>)[key] = btn.dataset.v;
  save();
  hideTip();
  renderGrids();
}

function onChange(e: Event) {
  const t = e.target as HTMLInputElement;
  if (t.dataset.goal) {
    ui.goals[t.dataset.goal] = Math.max(0, Math.min(100, Number(t.value) || 0));
    save();
    renderGrids();
  }
}

function renderGrids() {
  const host = root.querySelector('#kj-grids')!;
  const groups = groupsFor(ui.scheme);
  const top = levelLimit();
  const stats = groups.map((g) => groupStats(g.chars, kanjiByChar, ctx.knownStage, top));
  const allChars = [...new Set(groups.flatMap((g) => g.chars))];
  const total = groupStats(allChars, kanjiByChar, ctx.knownStage);
  const knownLabel = STAGE_LABELS[ctx.knownStage + 1];

  const bars = groups
    .map((g, i) => {
      const s = stats[i];
      const w = (n: number) => ((n / (s.total || 1)) * 100).toFixed(2);
      const goal = ui.scheme === 'jlpt' ? ui.goals[g.key] ?? 100 : null;
      const reached = goal != null && (s.known / (s.total || 1)) * 100 >= goal;
      const tip = `<b>${esc(g.label)}</b><div>${num(s.total)} kanji · ${num(s.inWk)} on ${wkName()} (taught by level ${s.lastLevel || '–'})</div><div>Known: ${num(s.known)} (${pctS(s.known / (s.total || 1))})</div><div>In progress: ${num(s.learning)} · not started: ${num(s.notStarted)} · not on ${wkName()}: ${num(s.notInWk)}</div>${goal != null ? `<div>Goal ${goal}%: ${reached ? 'reached' : `${num(Math.max(0, Math.ceil((goal / 100) * s.total) - s.known))} more to go`}</div>` : ''}`;
      return `<div class="cov-row" data-tip="${esc(tip)}">
        <span class="cov-label">${esc(g.label)}</span>
        <div class="cov-bar">
          <i class="cv-known" style="width:${w(s.known)}%"></i><i class="cv-learning" style="width:${w(s.learning)}%"></i><i class="cv-later" style="width:${w(s.notStarted)}%"></i><i class="cv-out" style="width:${w(s.notInWk)}%"></i>
          ${goal != null ? `<b class="cov-goal${reached ? ' ok' : ''}" style="left:${goal}%"></b>` : ''}
        </div>
        <span class="cov-num"><b>${pctS(s.known / (s.total || 1), 0)}</b> ${num(s.known)}/${num(s.total)}</span>
        ${goal != null ? `<label class="goal-in">goal <input type="number" min="0" max="100" step="5" value="${goal}" data-goal="${g.key}" aria-label="Goal for ${esc(g.label)}">%</label>` : '<span></span>'}
      </div>`;
    })
    .join('');

  // When does WaniKani teach each group? Cumulative share by WaniKani level.
  const W = 960;
  const Hh = 220;
  const padL = 40;
  const padB = 22;
  const x = (L: number) => padL + ((L - 1) / (top - 1)) * (W - padL - 10);
  const y = (v: number) => 8 + (1 - v) * (Hh - padB - 8);
  const COLORS = ['gc0', 'gc1', 'gc2', 'gc3', 'gc4', 'gc5', 'gc6', 'gc7'];
  const lines = stats
    .map((s, i) => `<path class="ln ${COLORS[i]}" d="${s.byLevel.slice(1).map((v, L) => `${L ? 'L' : 'M'}${x(L + 1).toFixed(1)},${y(v).toFixed(1)}`).join('')}"/>`)
    .join('');
  const hits = Array.from({ length: top }, (_, i) => {
    const L = i + 1;
    const tip = `<b>By WaniKani level ${L}</b>${groups.map((g, gi) => `<div><b class="sw ${COLORS[gi]}"></b>${esc(g.label)}: ${pctS(stats[gi].byLevel[L], 0)}</div>`).join('')}`;
    return `<rect class="hit" x="${x(L) - (W - padL) / (2 * top)}" y="0" width="${(W - padL) / top}" height="${Hh - padB}" data-tip="${esc(tip)}"/>`;
  }).join('');
  const levelChart = `<svg class="lc-svg" viewBox="0 0 ${W} ${Hh}">
    ${[0, 0.25, 0.5, 0.75, 1].map((g) => `<line class="grid" x1="${padL}" x2="${W - 10}" y1="${y(g)}" y2="${y(g)}"/><text x="${padL - 6}" y="${y(g) + 4}" text-anchor="end">${g * 100}%</text>`).join('')}
    ${levelTicks().map((L) => `<text x="${x(L)}" y="${Hh - 6}" text-anchor="middle">${L}</text>`).join('')}
    <line class="nowline" x1="${x(Math.min(ctx.userLevel, top))}" x2="${x(Math.min(ctx.userLevel, top))}" y1="8" y2="${Hh - padB}"/>
    ${lines}${hits}
  </svg>`;

  const grids = groups
    .map((g, i) => {
      const s = stats[i];
      const tiles = g.chars
        .map((c) => {
          const it = kanjiByChar.get(c);
          const cls = !it ? 'nowk' : ui.colorBy === 'level' ? `lb${levelBand(it.level)}` : `st${stageIndex(it.stage)}`;
          return `<i class="t ${cls}" data-x="${esc(c)}">${ui.size === 'large' ? esc(c) : ''}</i>`;
        })
        .join('');
      return `<div class="kg-group"><h4>${esc(g.label)} <span class="hint">${num(s.known)} of ${num(s.total)} known · ${num(s.notInWk)} not on ${wkName()}</span></h4><div class="kg ${ui.size}" lang="ja">${tiles}</div></div>`;
    })
    .join('');

  const legend =
    ui.colorBy === 'level'
      ? ['1–10', '11–20', '21–30', '31–40', '41–50', '51–60'].map((l, i) => `<span class="lg"><b class="sw lb${i}"></b>Levels ${l}</span>`).join('')
      : STAGE_LABELS.map((l, i) => `<span class="lg"><b class="sw st${i}"></b>${l}</span>`).join('');

  host.innerHTML = `
    <div class="ctl-row">
      ${seg('scheme', ui.scheme, [['jlpt', 'JLPT'], ['grade', 'Joyo grade'], ['freq', 'Newspaper frequency']])}
      ${seg('colorBy', ui.colorBy, [['stage', 'Color by SRS stage'], ['level', 'Color by WaniKani level']])}
      ${seg('size', ui.size, [['large', 'Characters'], ['small', 'Dense']])}
    </div>
    <div class="stats">
      ${statTile('Known', num(total.known), `of ${num(total.total)} kanji in these groups (${pctS(total.known / (total.total || 1))})`)}
      ${statTile(`On ${wkName()}`, pctS(total.inWk / (total.total || 1)), `${num(total.notInWk)} are not`)}
      ${statTile('In progress', num(total.learning), `started, not yet ${knownLabel}`)}
    </div>
    <div class="ra-grid">
      <div class="panel wide"><h3>Coverage by group</h3><p class="hint">Dark: known (${knownLabel} or above). Light: in progress. Grey: on WaniKani, not started. Hatched: not on ${wkName()}.${ui.scheme === 'jlpt' ? ' The black tick is your goal for that level; set it on the right.' : ''}</p>${bars}</div>
      <div class="panel wide"><h3>When WaniKani teaches each group</h3><p class="hint">Share of each group's kanji taught by each WaniKani level (cumulative). The dashed line is your level. Groups never reach 100% when WaniKani skips some of their kanji.</p>
        <div class="lg-inline">${groups.map((g, i) => `<span class="lg"><b class="sw ${COLORS[i]}"></b>${esc(g.label)}</span>`).join('')}</div>${levelChart}</div>
    </div>
    <div class="panel"><div class="legend">${legend}<span class="lg"><b class="sw nowk"></b>Not on ${wkName()}</span></div>${grids}
      <p class="hint credit">Kanji metadata: <a href="https://github.com/davidluzgouveia/kanji-data" target="_blank" rel="noopener">davidluzgouveia/kanji-data</a> (MIT), from KANJIDIC2 and Jonathan Waller's JLPT lists. JLPT levels are unofficial estimates; the test has published no kanji list since 2010. Vocabulary JLPT coverage is left out because the source's licence is unclear.</p></div>`;
}
