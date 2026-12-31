// Leech and confusion analysis panel in the Progress tab (idea 8). Analysis only: no training mode.
import { navigate } from './context';
import { focusGraph } from './graph-view';
import { LEECH_BINS, isWeak, layoutComponent, leechHistogram, leechesByLevel, similarNetwork, weakness } from './leeches';
import { STAGE_LABELS, itemAccuracy, stageIndex, type Item } from './progress';
import { countColumns, esc, num, pctS, persisted, seg, stackedColumns, statTile } from './ui-common';

const { ui, save } = persisted('wk.leechUi', { scope: 'started' as 'started' | 'mine' | 'all', leech: 1, acc: 75 });

let host: HTMLElement;
let items: Item[] = [];
let userLevel = 1;
let wired = false;

export function renderLeeches(el: HTMLElement, list: Item[], level: number) {
  host = el;
  items = list;
  userLevel = level;
  if (!wired) {
    wired = true;
    host.addEventListener('click', (e) => {
      const t = e.target as Element;
      const btn = t.closest<HTMLButtonElement>('[data-ctl] button');
      if (btn?.dataset.v != null) {
        ui.scope = btn.dataset.v as typeof ui.scope;
        save();
        return draw();
      }
      const node = t.closest<HTMLElement | SVGElement>('[data-goto]');
      if (node) {
        navigate('kanji');
        focusGraph(Number((node as HTMLElement).dataset.goto));
      }
    });
    host.addEventListener('change', (e) => {
      const t = e.target as HTMLInputElement;
      if (t.id === 'lc-leech') ui.leech = Number(t.value) || 1;
      else if (t.id === 'lc-acc') ui.acc = Number(t.value) || 75;
      else return;
      save();
      draw();
    });
  }
  draw();
}

function draw() {
  const reviewedItems = items.filter((i) => i.stat && itemAccuracy(i.stat, i.type));
  const maxLevel = reviewedItems.reduce((m, i) => Math.max(m, i.level), Math.max(10, userLevel));
  const byLevel = leechesByLevel(items, maxLevel);
  const hist = leechHistogram(items);
  const weakFn = (it: Item) => isWeak(it, ui.leech, ui.acc / 100);
  const leeches = reviewedItems.filter((i) => weakness(i) >= 1);
  const weakCount = reviewedItems.filter(weakFn).length;

  const scope = items.filter((i) => i.kind === 'kanji' && (ui.scope === 'all' || (ui.scope === 'mine' ? i.level <= userLevel : (i.stage ?? 0) >= 1)));
  const net = similarNetwork(scope, weakFn);
  const hot = net.edges.filter((e) => e.hot).sort((a, b) => b.score - a.score);

  const levelCols = byLevel.map((r) => ({
    label: String(r.level),
    values: [r.leeches.radical, r.leeches.kanji, r.leeches.vocab, r.atRisk],
    tip: `<b>Level ${r.level}</b><div>${num(r.leeches.radical + r.leeches.kanji + r.leeches.vocab)} leeches of ${num(r.reviewed)} reviewed items</div><div><b class="sw fk-radical"></b>Radicals ${r.leeches.radical} · <b class="sw fk-kanji"></b>Kanji ${r.leeches.kanji} · <b class="sw fk-vocab"></b>Vocabulary ${r.leeches.vocab}</div><div><b class="sw lc-risk"></b>At risk (0.5–1): ${r.atRisk}</div>`,
  }));
  const histCols = countColumns(hist.map((c, i) => ({ label: LEECH_BINS[i], value: c, tip: `<b>Leech score ${LEECH_BINS[i]}</b><div>${num(c)} items</div>`, cls: i >= 4 ? 'c-meaning' : 'c-reading' })));

  host.innerHTML = `
    <div class="stats">
      ${statTile('Leeches', num(leeches.length), `leech score 1 or more, of ${num(reviewedItems.length)} reviewed`)}
      ${statTile('Weak items', num(weakCount), `leech ≥ ${ui.leech} or strict accuracy < ${ui.acc}%`)}
      ${statTile('Similar pairs', num(net.edges.length), `among ${num(net.nodes.length)} kanji in scope`)}
      ${statTile('Weak pairs', num(hot.length), 'both kanji of a look-alike pair are weak')}
    </div>
    <div class="ra-grid">
      <div class="panel wide"><h3>Leeches by level</h3><p class="hint">Stacked by type; the light part is items at risk (leech score 0.5–1).</p>
        <div class="lg-inline"><span class="lg"><b class="sw fk-radical"></b>Radicals</span><span class="lg"><b class="sw fk-kanji"></b>Kanji</span><span class="lg"><b class="sw fk-vocab"></b>Vocabulary</span><span class="lg"><b class="sw lc-risk"></b>At risk</span></div>
        ${stackedColumns(levelCols, ['fk-radical', 'fk-kanji', 'fk-vocab', 'lc-risk'], { axisEvery: maxLevel > 20 ? 5 : 1, max: Math.max(4, ...byLevel.map((r) => r.leeches.radical + r.leeches.kanji + r.leeches.vocab + r.atRisk)) })}</div>
      <div class="panel"><h3>Leech-score distribution</h3><p class="hint">Reviewed items by leech score (misses ÷ current streak<sup>1.5</sup>).</p>${histCols}</div>
      <div class="panel"><h3>Weakest look-alike pairs</h3><p class="hint">Visually similar kanji where both are weak, worst first. Click one to open it.</p>${
        hot.length
          ? `<div class="pairs">${hot
              .slice(0, 24)
              .map((e) => `<div class="pair">${pairTile(e.a)}<span>≈</span>${pairTile(e.b)}<small>${e.score.toFixed(1)}</small></div>`)
              .join('')}</div>`
          : '<p class="hint">No weak pairs. Nothing to untangle yet.</p>'
      }</div>
      <div class="panel wide"><div class="panel-head"><div><h3>Visually similar kanji network</h3>
        <p class="hint">WaniKani's visually similar kanji, linked. Red, thick links join two weak kanji (likely mix-ups). Rings show the SRS stage; the fill darkens with the leech score. Click a kanji to open it in the relationship explorer.</p></div>
        <div class="ctl-row">${seg('scope', ui.scope, [['started', 'Kanji I have started'], ['mine', 'Up to my level'], ['all', 'All WaniKani kanji']])}
        <label>Weak: leech ≥ <input id="lc-leech" type="number" min="0.25" step="0.25" value="${ui.leech}" class="num-in"></label>
        <label>or strict acc. &lt; <input id="lc-acc" type="number" min="0" max="100" step="5" value="${ui.acc}" class="num-in">%</label></div></div>
        ${networkSvg(net)}</div>
    </div>`;
}

const pairTile = (it: Item) =>
  `<span class="t-inline st${stageIndex(it.stage)}" data-id="${it.id}" data-goto="${it.id}" lang="ja">${esc(it.chars)}</span>`;

function networkSvg(net: ReturnType<typeof similarNetwork>): string {
  if (!net.nodes.length) return '<p class="hint">No visually similar pairs in this scope yet.</p>';
  const W = 960;
  const idx = new Map(net.nodes.map((n, i) => [n.id, i]));
  // Shelf-pack components: big ones get more room.
  const pos: { x: number; y: number }[] = new Array(net.nodes.length);
  let x = 0;
  let y = 0;
  let rowH = 0;
  const pad = 14;
  for (const comp of net.components) {
    const size = Math.min(W - 2 * pad, Math.max(60, Math.sqrt(comp.length) * 58));
    if (x + size > W - pad) {
      x = 0;
      y += rowH + pad;
      rowH = 0;
    }
    const local = new Map(comp.map((g, i) => [g, i]));
    const links: [number, number][] = net.edges
      .filter((e) => local.has(idx.get(e.a.id)!) && local.has(idx.get(e.b.id)!))
      .map((e) => [local.get(idx.get(e.a.id)!)!, local.get(idx.get(e.b.id)!)!]);
    const lay = layoutComponent(comp.length, links);
    const inner = size - 24;
    comp.forEach((g, i) => (pos[g] = { x: pad + x + 12 + lay[i].x * inner, y: pad + y + 12 + lay[i].y * inner }));
    x += size + pad;
    rowH = Math.max(rowH, size);
  }
  const H = y + rowH + 2 * pad;
  const edges = net.edges
    .map((e) => {
      const a = pos[idx.get(e.a.id)!];
      const b = pos[idx.get(e.b.id)!];
      return `<line x1="${a.x.toFixed(1)}" y1="${a.y.toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${b.y.toFixed(1)}" class="se${e.hot ? ' hot' : ''}"/>`;
    })
    .join('');
  const nodes = net.nodes
    .map((n, i) => {
      const p = pos[i];
      const w = Math.min(1, weakness(n) / 2);
      const a = n.stat ? itemAccuracy(n.stat, n.type) : null;
      const tip = `<b lang="ja">${esc(n.chars)} · ${esc(n.meaning)}</b><div>Level ${n.level} · ${STAGE_LABELS[stageIndex(n.stage)]}</div><div>Leech ${weakness(n).toFixed(2)} · strict ${pctS(a?.strict ?? null, 0)}</div><div class="tip-sub">Similar: ${n.similarIds.length}</div>`;
      return `<g class="sn" data-tip="${esc(tip)}" data-goto="${n.id}" transform="translate(${p.x.toFixed(1)},${p.y.toFixed(1)})"><circle r="11" class="ring st${stageIndex(n.stage)}"/><circle r="8.5" class="core" style="--w:${w.toFixed(2)}"/><text y="4.5" text-anchor="middle" lang="ja">${esc(n.chars)}</text></g>`;
    })
    .join('');
  return `<div class="gwrap static"><svg class="gsvg simnet" viewBox="0 0 ${W} ${H}">${edges}${nodes}</svg></div><p class="hint">${num(net.components.length)} clusters; the largest has ${num(net.components[0].length)} kanji.</p>`;
}
