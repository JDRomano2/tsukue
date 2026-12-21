// The History tab (idea 4): progress curves rebuilt from assignment dates, a calendar of lessons,
// passes and burns, a time machine that redraws every item as it stood on a past date, and trends
// from the local daily snapshots.
import type { ViewCtx } from './context';
import { HIST_LABEL, HIST_STATES, calendar, dailyHistory, stateAt, type DayPoint, type HistState } from './history';
import { levelSpans } from './planner';
import { levelRows, type ItemKind } from './progress';
import { snapshotDeltas } from './snapshots';
import { attachTips, esc, fmtDate, hideTip, lineChart, num, pctS, persisted, seg, stackedColumns, statTile } from './ui-common';

const { ui, save } = persisted('wk.historyUi', {
  kind: 'all' as 'all' | ItemKind,
  metric: 'lessons' as 'lessons' | 'passes' | 'burns' | 'unlocks',
  year: 'last' as string,
  tmKind: 'all' as 'all' | ItemKind,
});

let ctx: ViewCtx;
let root: HTMLElement;
let wired = false;
let days: DayPoint[] = [];
let allDays: DayPoint[] = [];
let tmIndex = -1;
let playTimer: ReturnType<typeof setInterval> | undefined;

export function renderHistory(el: HTMLElement, c: ViewCtx) {
  ctx = c;
  root = el;
  if (!el.querySelector('#hs-curves')) {
    el.innerHTML = `
      <nav class="jump" aria-label="Sections"><a href="#sec-hs-curves">Progress over time</a><a href="#sec-hs-cal">Calendar</a><a href="#sec-hs-tm">Time machine</a><a href="#sec-hs-snap">Daily snapshots</a></nav>
      <section id="sec-hs-curves"><h2 class="sec-h">Progress over time</h2><p class="hint">Rebuilt from each item's lesson, pass and burn dates. An item that dropped back below Guru still counts as passed here, because WaniKani keeps only the first pass date. A reset clears the dates of the items it covers, so this shows your current run.</p><div id="hs-curves"></div></section>
      <section id="sec-hs-cal"><h2 class="sec-h">Calendar</h2><div id="hs-cal"></div></section>
      <section id="sec-hs-tm"><h2 class="sec-h">Time machine</h2><p class="hint">Every item as it stood at the end of a past day. Drag the slider or press play.</p><div id="hs-tm"></div></section>
      <section id="sec-hs-snap"><h2 class="sec-h">Daily snapshots</h2><div id="hs-snap"></div></section>`;
  }
  if (!wired) {
    wired = true;
    attachTips(root, () => ctx.itemById);
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
  }
  const now = Date.now();
  allDays = dailyHistory(ctx.items, now);
  days = ui.kind === 'all' ? allDays : dailyHistory(ctx.items, now, ui.kind);
  tmIndex = -1;
  renderCurves();
  renderCalendar();
  renderTimeMachine();
  renderSnapshots();
}

function onClick(e: Event) {
  const btn = (e.target as Element).closest<HTMLButtonElement>('button');
  if (!btn) return;
  if (btn.id === 'tm-play') return togglePlay();
  const group = btn.closest<HTMLElement>('[data-ctl]');
  if (!group || btn.dataset.v == null) return;
  const key = group.dataset.ctl!;
  hideTip();
  (ui as Record<string, unknown>)[key] = btn.dataset.v;
  save();
  if (key === 'kind') {
    days = ui.kind === 'all' ? allDays : dailyHistory(ctx.items, Date.now(), ui.kind);
    renderCurves();
    renderCalendar();
  } else if (key === 'metric' || key === 'year') renderCalendar();
  else if (key === 'tmKind') renderTimeMachine();
}

function onInput(e: Event) {
  const t = e.target as HTMLInputElement;
  if (t.id === 'tm-slider') {
    tmIndex = Number(t.value);
    drawTimeMachine();
  }
}

// ---------- curves ----------

function renderCurves() {
  const host = root.querySelector('#hs-curves')!;
  if (!days.length) {
    host.innerHTML = '<p class="hint">No lessons yet.</p>';
    return;
  }
  const last = days[days.length - 1];
  const spans = levelSpans(ctx.data.levelProgressions ?? [], ctx.userLevel, Date.now(), ctx.data.resets ?? []);
  const markers = spans.filter((s) => s.start >= days[0].t).map((s) => ({ x: s.start, label: `L${s.level}` }));
  const totalLessons = days.reduce((a, d) => a + d.lessons, 0);
  const activeDays = days.filter((d) => d.lessons).length;
  const weekly: { label: string; values: number[]; tip: string }[] = [];
  for (let i = 0; i < days.length; i += 7) {
    const w = days.slice(i, i + 7);
    const v = [w.reduce((a, d) => a + d.lessons, 0), w.reduce((a, d) => a + d.passes, 0), w.reduce((a, d) => a + d.burns, 0)];
    weekly.push({
      label: i % 28 === 0 ? fmtDate(w[0].t, false) : '',
      values: v,
      tip: `<b>Week of ${fmtDate(w[0].t)}</b><div><b class="sw h-lesson"></b>${num(v[0])} lessons</div><div><b class="sw h-pass"></b>${num(v[1])} passed</div><div><b class="sw h-burn"></b>${num(v[2])} burned</div>`,
    });
  }
  host.innerHTML = `
    <div class="ctl-row">${seg('kind', ui.kind, [['all', 'All types'], ['radical', 'Radicals'], ['kanji', 'Kanji'], ['vocab', 'Vocabulary']])}</div>
    <div class="stats">
      ${statTile('Lessons done', num(totalLessons), `since ${fmtDate(days[0].t)}`)}
      ${statTile('Apprentice now', num(last.apprentice), 'started, never passed')}
      ${statTile('Passed', num(last.guru + last.burned), `${num(last.burned)} burned`)}
      ${statTile('Lesson days', num(activeDays), `${pctS(activeDays / days.length, 0)} of ${num(days.length)} days`)}
    </div>
    <div class="panel"><h3>Items by state</h3><p class="hint">Stacked: Apprentice (started, not passed), passed (Guru or higher) and burned, at the end of each day. Dotted lines are level-ups.</p>
      <div class="lg-inline"><span class="lg"><b class="sw h-app"></b>Apprentice</span><span class="lg"><b class="sw h-guru"></b>Guru or higher</span><span class="lg"><b class="sw h-burned"></b>Burned</span></div>
      <div id="hs-area" class="lchart"></div></div>
    <div class="panel"><h3>Lessons, passes and burns per week</h3>
      <div class="lg-inline"><span class="lg"><b class="sw h-lesson"></b>Lessons</span><span class="lg"><b class="sw h-pass"></b>Passed</span><span class="lg"><b class="sw h-burn"></b>Burned</span></div>
      ${stackedColumns(weekly, ['h-lesson', 'h-pass', 'h-burn'], { tall: true })}</div>`;
  lineChart(
    host.querySelector<HTMLElement>('#hs-area')!,
    [
      { label: 'Started (all states)', cls: 'h-app', points: days.map((d) => ({ x: d.t, y: d.apprentice + d.guru + d.burned })) },
      { label: 'Passed (incl. burned)', cls: 'h-guru', points: days.map((d) => ({ x: d.t, y: d.guru + d.burned })) },
      { label: 'Burned', cls: 'h-burned', points: days.map((d) => ({ x: d.t, y: d.burned })) },
    ],
    { area: true, height: 280, markers },
  );
}

// ---------- calendar ----------

function renderCalendar() {
  const host = root.querySelector('#hs-cal')!;
  const values = new Map(days.map((d) => [d.date, d[ui.metric]]));
  const years = [...new Set(days.map((d) => d.date.slice(0, 4)))].reverse();
  const now = Date.now();
  const year = years.includes(ui.year) ? ui.year : 'last';
  const cells =
    year === 'last' ? calendar(values, now) : calendar(values, Math.min(now, new Date(Number(year), 11, 31).getTime())).filter((c) => c.date.startsWith(year));
  const firstWeek = Math.min(...cells.map((c) => c.week));
  cells.forEach((c) => (c.week -= firstWeek));
  const max = Math.max(1, ...cells.map((c) => c.value));
  const weeks = Math.max(...cells.map((c) => c.week)) + 1;
  const label = { lessons: 'lessons', passes: 'items passed', burns: 'items burned', unlocks: 'items unlocked' }[ui.metric];
  const total = cells.reduce((a, c) => a + c.value, 0);
  let best = 0;
  let cur = 0;
  for (const c of cells) {
    cur = c.value ? cur + 1 : 0;
    best = Math.max(best, cur);
  }
  const months = cells
    .filter((c) => new Date(c.t).getDate() === 1)
    .map((c) => `<span class="cal-m" style="grid-column:${c.week + 2};grid-row:1">${new Date(c.t).toLocaleDateString(undefined, { month: 'short' })}</span>`);
  host.innerHTML = `
    <div class="ctl-row">
      ${seg('metric', ui.metric, [['lessons', 'Lessons'], ['passes', 'Passed'], ['burns', 'Burned'], ['unlocks', 'Unlocked']])}
      ${seg('year', year, [['last', 'Last 12 months'], ...years.map((y) => [y, y] as [string, string])])}
    </div>
    <div class="panel"><p class="hint">${num(total)} ${label} on ${num(cells.filter((c) => c.value).length)} days; longest run of days in a row: ${best}. Darker = more.</p>
      <div class="cal" style="--w:${weeks}">
        ${months.join('')}
        ${['Sun', '', 'Tue', '', 'Thu', '', 'Sat'].map((d, i) => `<span class="cal-day" style="grid-column:1;grid-row:${i + 2}">${d}</span>`).join('')}
        ${cells
          .map(
            (c) =>
              `<i style="grid-column:${c.week + 2};grid-row:${c.day + 2};--a:${c.value ? (0.15 + 0.85 * Math.sqrt(c.value / max)).toFixed(3) : 0}" data-tip="${esc(`<b>${fmtDate(c.t)}</b><div>${num(c.value)} ${label}</div>`)}"></i>`,
          )
          .join('')}
      </div></div>`;
}

// ---------- time machine ----------

function renderTimeMachine() {
  const host = root.querySelector('#hs-tm')!;
  if (!allDays.length) {
    host.innerHTML = '<p class="hint">No lessons yet.</p>';
    return;
  }
  if (tmIndex < 0 || tmIndex >= allDays.length) tmIndex = allDays.length - 1;
  host.innerHTML = `
    <div class="ctl-row">
      <button id="tm-play" class="btn ghost" type="button">▶ Play</button>
      <input id="tm-slider" type="range" min="0" max="${allDays.length - 1}" value="${tmIndex}" class="wide-range" aria-label="Date">
      <output id="tm-date" class="tm-date"></output>
      ${seg('tmKind', ui.tmKind, [['all', 'All types'], ['radical', 'Radicals'], ['kanji', 'Kanji'], ['vocab', 'Vocabulary']])}
    </div>
    <div id="tm-stats" class="stats"></div>
    <div class="legend">${HIST_STATES.map((s) => `<span class="lg"><b class="sw hs-${s}"></b>${HIST_LABEL[s]}</span>`).join('')}</div>
    <div id="tm-grid" class="hm small"></div>`;
  drawTimeMachine();
}

function drawTimeMachine() {
  const day = allDays[Math.min(tmIndex, allDays.length - 1)];
  const t = day.t + 86_400_000 - 1;
  root.querySelector('#tm-date')!.textContent = fmtDate(day.t);
  const counts: Record<HistState, number> = { locked: 0, lesson: 0, apprentice: 0, guru: 0, burned: 0 };
  const states = new Map<number, HistState>();
  let n = 0;
  for (const it of ctx.items) {
    if (ui.tmKind !== 'all' && it.kind !== ui.tmKind) continue;
    const s = stateAt(it, t);
    states.set(it.id, s);
    counts[s]++;
    n++;
  }
  const spans = levelSpans(ctx.data.levelProgressions ?? [], ctx.userLevel, Date.now(), ctx.data.resets ?? []);
  const levelThen = spans.filter((s) => s.start <= t).at(-1)?.level ?? null;
  root.querySelector('#tm-stats')!.innerHTML = [
    statTile('Level', levelThen ? String(levelThen) : '–', 'on that day'),
    ...(['apprentice', 'guru', 'burned'] as HistState[]).map((s) => statTile(HIST_LABEL[s], num(counts[s]), `${pctS(counts[s] / (n || 1), 1)} of items shown`)),
    statTile('That day', `${num(day.lessons)} / ${num(day.passes)}`, 'lessons / items passed'),
  ].join('');
  const kinds: ItemKind[] = ui.tmKind === 'all' ? ['radical', 'kanji', 'vocab'] : [ui.tmKind];
  const FR: Record<ItemKind, string> = { radical: '0.7fr', kanji: '1fr', vocab: '2fr' };
  const cols = `54px ${kinds.map((k) => `minmax(0, ${FR[k]})`).join(' ')}`;
  root.querySelector('#tm-grid')!.innerHTML = levelRows(ctx.items)
    .map(
      (r) => `<div class="hm-row${levelThen === r.level ? ' cur' : ''}" style="grid-template-columns:${cols}"><div class="hm-label"><b>${r.level}</b></div>${kinds
        .map((k) => `<div class="hm-tiles">${r[k].map((it) => `<i class="t hs-${states.get(it.id)}" data-id="${it.id}"></i>`).join('')}</div>`)
        .join('')}</div>`,
    )
    .join('');
}

function togglePlay() {
  const btn = root.querySelector<HTMLButtonElement>('#tm-play')!;
  const slider = root.querySelector<HTMLInputElement>('#tm-slider')!;
  if (playTimer) {
    clearInterval(playTimer);
    playTimer = undefined;
    btn.textContent = '▶ Play';
    return;
  }
  const max = Number(slider.max);
  if (tmIndex >= max) tmIndex = 0;
  btn.textContent = '❚❚ Pause';
  const step = Math.max(1, Math.round(max / 120));
  playTimer = setInterval(() => {
    tmIndex = Math.min(max, tmIndex + step);
    slider.value = String(tmIndex);
    drawTimeMachine();
    if (tmIndex >= max) togglePlay();
  }, 150);
}

// ---------- snapshots ----------

function renderSnapshots() {
  const host = root.querySelector('#hs-snap')!;
  const snaps = ctx.snapshots;
  const first = snaps[0];
  const intro = `<p class="hint">WaniKani keeps no history of queue sizes or answers, so this dashboard saves one snapshot a day in this browser whenever it loads (${num(snaps.length)} so far${first ? `, since ${fmtDate(first.date + 'T12:00')}` : ''}). Reviews and accuracy per day are the differences between snapshots; the more days you open it, the finer they get. Snapshots survive "Clear cached data".</p>`;
  if (snaps.length < 2) {
    host.innerHTML = `${intro}<p class="hint">Trends appear once there are snapshots from two different days.</p>`;
    return;
  }
  const deltas = snapshotDeltas(snaps);
  const cols = deltas.map((d) => ({
    label: d.to.slice(5),
    values: [d.reviews / d.days],
    tip: `<b>${d.from} → ${d.to}</b><div>${num(d.reviews)} reviews (${(d.reviews / d.days).toFixed(1)} a day)</div><div>${num(d.correct)} right · ${num(d.incorrect)} wrong answers</div><div>Accuracy ${pctS(d.accuracy)}</div>`,
  }));
  host.innerHTML = `${intro}
    <div class="ra-grid">
      <div class="panel"><h3>Reviews per day</h3>${stackedColumns(cols, ['c-days'], { axisEvery: Math.ceil(cols.length / 12) })}</div>
      <div class="panel"><h3>Accuracy between snapshots</h3><div id="sn-acc" class="lchart"></div></div>
      <div class="panel wide"><h3>Queue and Apprentice</h3><div id="sn-queue" class="lchart"></div></div>
    </div>`;
  lineChart(
    host.querySelector<HTMLElement>('#sn-acc')!,
    [{ label: 'Accuracy', cls: 'c-custom', points: deltas.filter((d) => d.accuracy != null).map((d) => ({ x: Date.parse(d.to + 'T12:00'), y: d.accuracy! })) }],
    { yMin: Math.min(0.5, ...deltas.map((d) => d.accuracy ?? 1)), yMax: 1, fmtY: (v) => pctS(v, 0), height: 200 },
  );
  lineChart(
    host.querySelector<HTMLElement>('#sn-queue')!,
    [
      { label: 'Due at snapshot', cls: 'c-median', points: snaps.map((s) => ({ x: Date.parse(s.at), y: s.due })) },
      { label: 'Due within 24 h', cls: 'c-fastest', points: snaps.map((s) => ({ x: Date.parse(s.at), y: s.due24h })) },
      { label: 'Apprentice', cls: 'c-app', points: snaps.map((s) => ({ x: Date.parse(s.at), y: s.stages.slice(2, 6).reduce((a, b) => a + b, 0) })) },
      { label: 'Lessons waiting', cls: 'c-actual', points: snaps.map((s) => ({ x: Date.parse(s.at), y: s.lessons })) },
    ],
    { height: 220 },
  );
}
