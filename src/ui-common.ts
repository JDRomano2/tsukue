// Shared rendering helpers for every dashboard view: escaping and number formatting, small HTML/SVG
// charts, segmented controls, the item tooltip and one delegated tooltip handler per view root.
import { kanjiFacts, kanjiMeta } from './kanji-grids';
import { STAGE_LABELS, accuracy, hasReading, lastReviewCorrect, leechScore, stageIndex, type Acc, type Item } from './progress';

/** The element with this id (the page's static markup always has it). */
export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const pctS = (x: number | null, digits = 1) => (x == null ? '–' : `${(x * 100).toFixed(digits)}%`);
export const num = (n: number) => n.toLocaleString();
export const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Vertical bars 0–100%, one per entry; tip is trusted HTML built here. */
export function percentColumns(entries: { label: string; value: number | null; tip: string; cls?: string }[], opts: { axisEvery?: number } = {}): string {
  const every = opts.axisEvery ?? 1;
  return `<div class="pchart">
    <div class="pgrid"><span style="bottom:100%">100%</span><span style="bottom:75%">75%</span><span style="bottom:50%">50%</span><span style="bottom:25%">25%</span></div>
    <div class="pcols" style="--n:${entries.length}">
      ${entries
        .map(
          (e) =>
            `<div class="pcol ${e.cls ?? ''}" data-tip="${esc(e.tip)}">${e.value == null ? '<i class="pnone"></i>' : `<i style="height:${(e.value * 100).toFixed(2)}%"></i>`}</div>`,
        )
        .join('')}
    </div>
    <div class="paxis" style="--n:${entries.length}">${entries.map((e, i) => `<span>${i % every === 0 ? esc(e.label) : ''}</span>`).join('')}</div>
  </div>`;
}

export function countColumns(entries: { label: string; value: number; tip: string; cls?: string }[], opts: { axisEvery?: number } = {}): string {
  const max = Math.max(1, ...entries.map((e) => e.value));
  const every = opts.axisEvery ?? 1;
  return `<div class="pchart">
    <div class="pgrid"><span style="bottom:100%">${num(max)}</span><span style="bottom:50%">${num(Math.round(max / 2))}</span></div>
    <div class="pcols" style="--n:${entries.length}">
      ${entries.map((e) => `<div class="pcol ${e.cls ?? ''}" data-tip="${esc(e.tip)}"><i style="height:${((e.value / max) * 100).toFixed(2)}%"></i></div>`).join('')}
    </div>
    <div class="paxis" style="--n:${entries.length}">${entries.map((e, i) => `<span>${i % every === 0 ? esc(e.label) : ''}</span>`).join('')}</div>
  </div>`;
}

export const accTip = (title: string, a: Acc) =>
  `<b>${esc(title)}</b><div>${pctS(accuracy(a))} correct</div><div class="tip-sub">${num(a.correct)} right · ${num(a.incorrect)} wrong · ${num(a.items)} items</div>`;

export function statTile(label: string, value: string, detail: string) {
  return `<div class="stat"><div class="stat-label">${label}</div><div class="stat-num">${value}</div><div class="stat-delta">${detail}</div></div>`;
}

export function seg<T extends string>(name: string, value: T, options: [T, string][]) {
  return `<div class="seg" role="group" data-ctl="${name}">${options
    .map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === value}">${esc(l)}</button>`)
    .join('')}</div>`;
}

export function itemTip(it: Item): string {
  const s = it.stat;
  const stage = STAGE_LABELS[stageIndex(it.stage)];
  const typeName = { radical: 'Radical', kanji: 'Kanji', vocabulary: 'Vocabulary', kana_vocabulary: 'Kana vocabulary' }[it.type];
  let lines = `<div class="tip-row">${typeName} · Level ${it.level} · ${stage}</div>`;
  const meta = it.kind === 'kanji' ? kanjiMeta().get(it.chars) : undefined;
  if (meta && kanjiFacts(meta)) lines += `<div class="tip-sub">${kanjiFacts(meta)}</div>`;
  if (s && s.meaningCorrect + s.meaningIncorrect > 0) {
    const m = s.meaningCorrect / Math.max(1, s.meaningCorrect + s.meaningIncorrect);
    const rd = hasReading(it.type) && s.readingCorrect + s.readingIncorrect ? s.readingCorrect / (s.readingCorrect + s.readingIncorrect) : null;
    lines += `<div class="tip-row">Meaning ${pctS(m, 0)} (${s.meaningCorrect}/${s.meaningCorrect + s.meaningIncorrect})${rd != null ? ` · Reading ${pctS(rd, 0)} (${s.readingCorrect}/${s.readingCorrect + s.readingIncorrect})` : ''}</div>
      <div class="tip-row">Streak ${s.meaningStreak}${rd != null ? `/${s.readingStreak}` : ''} · leech score ${leechScore(s, it.type).toFixed(2)}</div>
      <div class="tip-sub">Last review ${s.updatedAt ? new Date(s.updatedAt).toLocaleString() : '–'} (${lastReviewCorrect(s, it.type) ? 'correct' : 'missed'})</div>`;
  }
  if (it.availableAt) lines += `<div class="tip-sub">Next review ${new Date(it.availableAt).toLocaleString()}</div>`;
  const face = it.image ? `<img src="${esc(it.image)}" alt="">` : esc(it.chars);
  return `<div class="tip-head"><span class="tip-char" lang="ja">${face}</span>
    <div><b>${esc(it.meaning)}</b><div class="tip-sub" lang="ja">${esc(it.reading)}</div></div></div>${lines}`;
}

export function tipEl() {
  return document.getElementById('tip')!;
}
export function hideTip() {
  tipEl().hidden = true;
}
export function showTipAt(html: string, cx: number, cy: number) {
  const tip = tipEl();
  tip.innerHTML = html;
  tip.hidden = false;
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  const left = Math.min(Math.max(8, cx - tw / 2), window.innerWidth - tw - 8);
  const top = cy + 16 + th > window.innerHeight ? cy - th - 12 : cy + 16;
  tip.style.left = `${left + window.scrollX}px`;
  tip.style.top = `${top + window.scrollY}px`;
}
export function showTipFor(target: Element, html: string) {
  const r = target.getBoundingClientRect();
  showTipAt(html, r.left + r.width / 2, r.bottom - 8);
}


export const fmtDate = (t: number | string | Date, withYear = true) =>
  new Date(t).toLocaleDateString(undefined, withYear ? { year: 'numeric', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' });
export const fmtDateTime = (t: number | string | Date) =>
  new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** "3 d 4 h", "5 h", "40 min" */
export function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms)) return '–';
  const neg = ms < 0;
  ms = Math.abs(ms);
  const d = Math.floor(ms / 86_400_000);
  const h = Math.floor((ms % 86_400_000) / 3_600_000);
  const m = Math.round((ms % 3_600_000) / 60_000);
  const s = d ? `${d} d${h ? ` ${h} h` : ''}` : h ? `${h} h${m && h < 6 ? ` ${m} min` : ''}` : `${m} min`;
  return neg ? `−${s}` : s;
}

export const itemFace = (it: Item) => (it.image ? `<img src="${esc(it.image)}" alt="${esc(it.meaning)}" loading="lazy">` : esc(it.chars));

export const KIND_NAME: Record<string, string> = { radical: 'Radicals', kanji: 'Kanji', vocab: 'Vocabulary' };

/**
 * One delegated tooltip handler for a view root: [data-id] shows the item tooltip (looked up in
 * `items`), [data-tip] shows its trusted HTML, and `extra` can resolve anything else.
 */
export function attachTips(root: HTMLElement, items: () => Map<number, Item>, extra?: (el: Element) => string | null) {
  root.addEventListener('pointerover', (e) => {
    const el = e.target as Element;
    const ex = extra?.(el);
    if (ex) return showTipFor(el.closest('[data-x]') ?? el, ex);
    const tile = el.closest<HTMLElement | SVGElement>('[data-id]');
    if (tile) {
      const it = items().get(Number((tile as HTMLElement).dataset.id));
      if (it) return showTipFor(tile, itemTip(it));
    }
    const t = el.closest<HTMLElement | SVGElement>('[data-tip]');
    if (t) return showTipFor(t, (t as HTMLElement).dataset.tip!);
  });
  root.addEventListener('pointerout', (e) => {
    if ((e as PointerEvent).pointerType === 'mouse' && (e.target as Element).closest('[data-id], [data-tip], [data-x]')) hideTip();
  });
}

export interface Series {
  label: string;
  cls: string;
  points: { x: number; y: number }[];
  dashed?: boolean;
}

/**
 * A time-series line chart (x in epoch ms) with gridlines, an optional vertical "now" marker, and a
 * crosshair tooltip listing every series' value at the hovered date. `fmtY` formats y values.
 */
export function lineChart(
  host: HTMLElement,
  series: Series[],
  opts: { height?: number; yMin?: number; yMax?: number; fmtY?: (v: number) => string; now?: number; markers?: { x: number; label: string }[]; stepped?: boolean; area?: boolean } = {},
) {
  const W = 960;
  const H = opts.height ?? 260;
  const padL = 48;
  const padR = 14;
  const padT = 12;
  const padB = 26;
  const all = series.flatMap((s) => s.points);
  if (!all.length) {
    host.innerHTML = '<p class="hint">No data yet.</p>';
    return;
  }
  const xMin = Math.min(...all.map((p) => p.x));
  const xMax = Math.max(xMin + 1, ...all.map((p) => p.x));
  const yMin = opts.yMin ?? Math.min(0, ...all.map((p) => p.y));
  const yMax = opts.yMax ?? Math.max(yMin + 1, ...all.map((p) => p.y)) * 1.04;
  const fmtY = opts.fmtY ?? ((v: number) => num(Math.round(v)));
  const x = (v: number) => padL + ((v - xMin) / (xMax - xMin)) * (W - padL - padR);
  const y = (v: number) => padT + (1 - (v - yMin) / (yMax - yMin)) * (H - padT - padB);
  const path = (pts: { x: number; y: number }[]) =>
    pts
      .map((p, i) => {
        if (!i) return `M${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`;
        return opts.stepped ? `H${x(p.x).toFixed(1)}V${y(p.y).toFixed(1)}` : `L${x(p.x).toFixed(1)},${y(p.y).toFixed(1)}`;
      })
      .join('');
  const yTicks = niceTicks(yMin, yMax, 5);
  const xTicks = timeTicks(xMin, xMax, 7);
  host.innerHTML = `<svg class="lc-svg" viewBox="0 0 ${W} ${H}" role="img">
    ${yTicks.map((t) => `<line x1="${padL}" x2="${W - padR}" y1="${y(t)}" y2="${y(t)}" class="grid"/><text x="${padL - 6}" y="${y(t) + 4}" text-anchor="end">${fmtY(t)}</text>`).join('')}
    ${xTicks.map((t) => `<line x1="${x(t)}" x2="${x(t)}" y1="${padT}" y2="${H - padB}" class="grid faint"/><text x="${x(t)}" y="${H - 8}" text-anchor="middle">${fmtTick(t, xMax - xMin)}</text>`).join('')}
    ${opts.now != null && opts.now >= xMin && opts.now <= xMax ? `<line x1="${x(opts.now)}" x2="${x(opts.now)}" y1="${padT}" y2="${H - padB}" class="nowline"/><text x="${x(opts.now) + 4}" y="${padT + 10}" class="dl">today</text>` : ''}
    ${(opts.markers ?? []).map((m) => `<line x1="${x(m.x)}" x2="${x(m.x)}" y1="${padT}" y2="${H - padB}" class="marker"/><text x="${x(m.x) + 3}" y="${H - padB - 4}" class="mk">${esc(m.label)}</text>`).join('')}
    ${series
      .map((s) =>
        opts.area && s.points.length
          ? `<path d="${path(s.points)}V${y(yMin)}H${x(s.points[0].x)}Z" class="area ${s.cls}"/>`
          : `<path d="${path(s.points)}" class="ln ${s.cls}${s.dashed ? ' dashed' : ''}"/>`,
      )
      .join('')}
    <line class="xhair" x1="0" x2="0" y1="${padT}" y2="${H - padB}" visibility="hidden"/>
    <rect class="hit" x="${padL}" y="${padT}" width="${W - padL - padR}" height="${H - padT - padB}"/>
  </svg>`;
  const svg = host.querySelector('svg')!;
  const hair = svg.querySelector<SVGLineElement>('.xhair')!;
  const hit = svg.querySelector<SVGRectElement>('.hit')!;
  hit.addEventListener('pointermove', (e) => {
    const box = svg.getBoundingClientRect();
    const sx = ((e.clientX - box.left) / box.width) * W;
    const xv = xMin + ((sx - padL) / (W - padL - padR)) * (xMax - xMin);
    hair.setAttribute('x1', String(sx));
    hair.setAttribute('x2', String(sx));
    hair.setAttribute('visibility', 'visible');
    const rows = series
      .map((s) => {
        // The value at or before the cursor.
        let best: { x: number; y: number } | null = null;
        for (const p of s.points) if (p.x <= xv) best = p;
        return best ? `<div><b class="sw ${s.cls}"></b>${esc(s.label)}: <b>${fmtY(best.y)}</b></div>` : '';
      })
      .join('');
    showTipAt(`<b>${fmtDate(xv)}</b>${rows}`, e.clientX, e.clientY);
  });
  hit.addEventListener('pointerleave', () => {
    hair.setAttribute('visibility', 'hidden');
    hideTip();
  });
}

export function niceTicks(min: number, max: number, n: number): number[] {
  const span = max - min || 1;
  const raw = span / n;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) ?? 10 * mag;
  const out: number[] = [];
  for (let t = Math.ceil(min / step) * step; t <= max + 1e-9; t += step) out.push(Math.round(t * 1e6) / 1e6);
  return out;
}

function timeTicks(min: number, max: number, n: number): number[] {
  const DAY = 86_400_000;
  const span = max - min;
  const steps = [DAY / 4, DAY, 7 * DAY, 14 * DAY, 30.44 * DAY, 91.3 * DAY, 182.6 * DAY, 365.25 * DAY, 730.5 * DAY];
  const step = steps.find((s) => span / s <= n) ?? 1461 * DAY;
  const out: number[] = [];
  if (step >= 30 * DAY) {
    const d = new Date(min);
    const months = Math.round(step / (30.44 * DAY));
    let m = new Date(d.getFullYear(), Math.ceil((d.getMonth() + (d.getDate() > 1 ? 1 : 0)) / months) * months, 1);
    while (m.getTime() <= max) {
      out.push(m.getTime());
      m = new Date(m.getFullYear(), m.getMonth() + months, 1);
    }
  } else {
    const start = new Date(min);
    start.setHours(step < DAY ? Math.ceil(start.getHours() / 6) * 6 : 24, 0, 0, 0);
    for (let t = start.getTime(); t <= max; t += step) out.push(t);
  }
  return out;
}

function fmtTick(t: number, span: number): string {
  const d = new Date(t);
  if (span < 3 * 86_400_000) return d.toLocaleString(undefined, { weekday: 'short', hour: 'numeric' });
  if (span < 300 * 86_400_000) return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return d.toLocaleDateString(undefined, { month: 'short', year: 'numeric' });
}

/** A stacked column chart: one column per bucket, segments per series. */
export function stackedColumns(
  buckets: { label: string; values: number[]; tip: string; cls?: string }[],
  seriesCls: string[],
  opts: { axisEvery?: number; tall?: boolean; max?: number; line?: { value: number; label: string } } = {},
): string {
  const max = opts.max ?? Math.max(1, ...buckets.map((b) => b.values.reduce((a, v) => a + v, 0)));
  const every = opts.axisEvery ?? 1;
  return `<div class="pchart${opts.tall ? ' tall' : ''}">
    <div class="pgrid"><span style="bottom:100%">${num(Math.round(max))}</span><span style="bottom:50%">${num(Math.round(max / 2))}</span>${opts.line && opts.line.value <= max ? `<span class="pline" style="bottom:${((opts.line.value / max) * 100).toFixed(2)}%">${esc(opts.line.label)}</span>` : ''}</div>
    <div class="pcols stacked" style="--n:${buckets.length}">
      ${buckets
        .map(
          (b) =>
            `<div class="pcol scol ${b.cls ?? ''}" data-tip="${esc(b.tip)}">${b.values
              .map((v, i) => (v ? `<i class="${seriesCls[i]}" style="height:${((v / max) * 100).toFixed(3)}%"></i>` : ''))
              .reverse()
              .join('')}</div>`,
        )
        .join('')}
    </div>
    <div class="paxis" style="--n:${buckets.length}">${buckets.map((b, i) => `<span>${i % every === 0 ? esc(b.label) : ''}</span>`).join('')}</div>
  </div>`;
}

/** Load and save a view's UI state in localStorage, merged over defaults. */
export function persisted<T extends object>(key: string, defaults: T): { ui: T; save: () => void } {
  let saved: Partial<T> = {};
  try {
    saved = JSON.parse(localStorage.getItem(key) ?? '{}');
  } catch {
    /* ignore */
  }
  const ui = { ...defaults, ...saved };
  return {
    ui,
    save: () => {
      try {
        localStorage.setItem(key, JSON.stringify(ui));
      } catch {
        /* ignore */
      }
    },
  };
}

/** Trigger a file download of text content. */
export function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
