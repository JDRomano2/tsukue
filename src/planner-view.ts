// The Planner tab: level-up critical path, level history and goal projections (idea 1), and the
// review forecast plus a lesson-pace simulator (idea 2).
import { levelLimit } from './subscription';
import type { ViewCtx } from './context';
import {
  FORECAST_GROUPS,
  fastestLevelDays,
  forecast,
  latestSpan,
  levelSpans,
  levelUpPlan,
  median,
  projections,
  simulate,
  srsSystems,
  type LevelPlan,
  type PlanNode,
  type SimParams,
} from './planner';
import { STAGE_LABELS, groupAccuracy, stageIndex, type ItemKind } from './progress';
import { attachTips, esc, fmtDate, fmtDateTime, fmtDuration, hideTip, itemFace, lineChart, num, pctS, persisted, seg, stackedColumns, statTile } from './ui-common';

const H = 3_600_000;
const DAY = 24 * H;

const { ui, save } = persisted('wk.plannerUi', {
  slack: 0,
  pace: 10,
  target: 60,
  fcUnit: 'hour' as 'hour' | 'day',
  fcSplit: 'stage' as 'stage' | 'kind',
  lessons: 15,
  accuracy: 0 as number, // 0 = use my accuracy
  sessions: '2',
  cap: 'none',
  appLimit: 'none',
  simDays: 180,
});

const SESSION_SETS: Record<string, number[]> = {
  '1': [9],
  '2': [8, 20],
  '3': [8, 13, 20],
  hourly: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22],
};

let ctx: ViewCtx;
let root: HTMLElement;
let wired = false;

export function renderPlanner(el: HTMLElement, c: ViewCtx) {
  ctx = c;
  root = el;
  if (!wired) {
    wired = true;
    attachTips(root, () => ctx.itemById);
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
  }
  renderLevelUp();
  renderHistoryAndGoals();
  renderForecast();
  renderSim();
}

function onClick(e: Event) {
  const btn = (e.target as Element).closest<HTMLButtonElement>('button');
  if (!btn) return;
  const group = btn.closest<HTMLElement>('[data-ctl]');
  if (!group || btn.dataset.v == null) return;
  const key = group.dataset.ctl!;
  const v = btn.dataset.v;
  hideTip();
  switch (key) {
    case 'slack':
      ui.slack = Number(v);
      save();
      renderLevelUp();
      renderHistoryAndGoals();
      return;
    case 'fcUnit':
    case 'fcSplit':
      (ui as Record<string, unknown>)[key] = v;
      save();
      return renderForecast();
    case 'sessions':
    case 'cap':
    case 'appLimit':
      (ui as Record<string, unknown>)[key] = v;
      save();
      return renderSim();
    case 'simDays':
      ui.simDays = Number(v);
      save();
      return renderSim();
  }
}

let simTimer: ReturnType<typeof setTimeout> | undefined;
function onInput(e: Event) {
  const t = e.target as HTMLInputElement | HTMLSelectElement;
  if (t.id === 'pl-pace') {
    ui.pace = Number(t.value);
    save();
    renderHistoryAndGoals();
  } else if (t.id === 'pl-target') {
    ui.target = Number(t.value);
    save();
    renderHistoryAndGoals();
  } else if (t.id === 'sim-lessons' || t.id === 'sim-acc') {
    if (t.id === 'sim-lessons') ui.lessons = Number(t.value);
    else ui.accuracy = Number(t.value);
    save();
    root.querySelector('#sim-lessons-out')!.textContent = String(ui.lessons);
    root.querySelector('#sim-acc-out')!.textContent = ui.accuracy ? `${ui.accuracy}%` : 'mine';
    clearTimeout(simTimer);
    simTimer = setTimeout(renderSim, 250);
  }
}

// ---------- 1. level-up planner ----------

let plan: LevelPlan;

function renderLevelUp() {
  const now = Date.now();
  const systems = srsSystems(ctx.data);
  plan = levelUpPlan(ctx.items, ctx.userLevel, now, systems, ui.slack);
  const host = root.querySelector('#pl-levelup')!;
  const spans = levelSpans(ctx.data.levelProgressions ?? [], ctx.userLevel, now, ctx.data.resets ?? []);
  if (ctx.userLevel > levelLimit()) {
    host.innerHTML = `<p class="hint">You're on level ${ctx.userLevel}, but your WaniKani account currently includes levels 1–${levelLimit()}, so there is no plan for this level.</p>`;
    return;
  }
  const cur = latestSpan(spans, ctx.userLevel);
  const open = plan.kanji.filter((k) => !k.passed);
  const locked = open.filter((k) => k.unlockAt != null);
  const atLeast = plan.passed >= plan.needed;

  const tiles = `<div class="stats">
    ${statTile(`Level ${ctx.userLevel}`, cur ? fmtDuration(now - cur.start) : '–', cur ? `on this level since ${fmtDate(cur.start)}` : 'level start unknown')}
    ${statTile('Kanji passed', `${plan.passed}/${plan.total}`, `${plan.needed} needed (90%) · ${plan.spare} spare`)}
    ${statTile('Earliest level-up', atLeast ? 'Now' : fmtDuration(plan.levelUpAt - now), atLeast ? 'enough kanji have passed' : `${fmtDateTime(plan.levelUpAt)}, if every review is right${ui.slack ? ` and done within ${ui.slack} h` : ' and done on time'}`)}
    ${statTile('Bottleneck', plan.bottleneck ? `<span lang="ja">${esc(plan.bottleneck.item.chars)}</span>` : '–', plan.bottleneck ? `${esc(plan.bottleneck.item.meaning)} · ${plan.bottleneck.unlockAt != null ? `locked until ${plan.bottleneck.waitingOn.map((w) => w.meaning).join(', ') || 'its radicals'} pass` : STAGE_LABELS[stageIndex(plan.bottleneck.item.stage)]}` : 'nothing left to pass')}
    ${statTile('Still to pass', String(Math.max(0, plan.needed - plan.passed)), `${open.length} open kanji · ${locked.length} locked`)}
  </div>`;

  host.innerHTML = `
    <div class="ctl-row">
      <span class="hint">Assume each review is done</span>
      ${seg('slack', String(ui.slack), [['0', 'right when due'], ['1', 'within 1 h'], ['3', 'within 3 h'], ['8', 'within 8 h'], ['12', 'within 12 h']])}
    </div>
    ${tiles}
    <div class="panel"><h3>Critical path to level ${ctx.userLevel + 1}</h3>
      <p class="hint">Each row is one of this level's radicals or kanji that hasn't reached Guru, on a timeline from now. Colors show the SRS stage it would sit at between reviews if every answer is right; hatched means still locked; ◆ marks Guru. <b>Bold</b> kanji are needed for the level-up, the rest are spare. The vertical line is the earliest level-up.</p>
      ${gantt(plan, now)}
      ${passedChips(plan)}
    </div>`;
}

function gantt(p: LevelPlan, now: number): string {
  const rows: { node: PlanNode; kind: 'radical' | 'kanji' }[] = [
    ...p.radicals.filter((r) => !r.passed).map((node) => ({ node, kind: 'radical' as const })),
    ...p.kanji.filter((k) => !k.passed).map((node) => ({ node, kind: 'kanji' as const })),
  ];
  if (!rows.length) return '<p class="hint">Every radical and kanji on this level has passed.</p>';
  const end = Math.max(p.levelUpAt, ...rows.map((r) => r.node.guruAt)) + 6 * H;
  const span = end - now;
  const W = 960;
  const labelW = 150;
  const rowH = 18;
  const top = 26;
  const Ht = top + rows.length * rowH + 8;
  const x = (t: number) => labelW + ((Math.max(now, t) - now) / span) * (W - labelW - 10);
  // Day gridlines
  const ticks: string[] = [];
  const first = new Date(now);
  first.setHours(24, 0, 0, 0);
  const stepDays = span > 20 * DAY ? 7 : span > 8 * DAY ? 2 : 1;
  for (let t = first.getTime(); t < end; t += stepDays * DAY) {
    ticks.push(`<line x1="${x(t)}" x2="${x(t)}" y1="${top - 6}" y2="${Ht}" class="grid faint"/><text x="${x(t) + 3}" y="${top - 10}">${new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric' })}</text>`);
  }
  const bars = rows
    .map(({ node, kind }, i) => {
      const y = top + i * rowH;
      const it = node.item;
      const crit = p.critical.has(it.id);
      const segs: string[] = [];
      let t = now;
      let stage = it.stage ?? 0;
      if (node.unlockAt != null) {
        segs.push(`<rect x="${x(now)}" y="${y + 3}" width="${Math.max(1, x(node.unlockAt) - x(now))}" height="${rowH - 6}" class="g-lock"/>`);
        t = node.unlockAt;
        stage = 0;
      }
      for (const s of node.steps) {
        if (s.at > t) segs.push(`<rect x="${x(t)}" y="${y + 3}" width="${Math.max(1, x(s.at) - x(t))}" height="${rowH - 6}" class="gseg st${stageIndex(stage)}"/>`);
        segs.push(`<line x1="${x(s.at)}" x2="${x(s.at)}" y1="${y + 2}" y2="${y + rowH - 2}" class="g-rev"/>`);
        t = s.at;
        stage = s.stage;
      }
      const gx = x(node.guruAt);
      const tip = `<b>${esc(it.chars || it.meaning)} · ${esc(it.meaning)}</b><div>${kind === 'radical' ? 'Radical' : 'Kanji'} · now ${STAGE_LABELS[stageIndex(it.stage)]}</div>${node.unlockAt != null ? `<div>Unlocks ${fmtDateTime(node.unlockAt)} when ${node.waitingOn.map((w) => esc(w.meaning)).join(', ')} reach Guru</div>` : ''}<div>Earliest Guru: <b>${fmtDateTime(node.guruAt)}</b> (${fmtDuration(node.guruAt - now)})</div><div class="tip-sub">${node.steps.length} more ${node.steps.length === 1 ? 'step' : 'steps'}: ${node.steps.map((s) => fmtDateTime(s.at)).join(' → ')}</div>${kind === 'kanji' ? `<div>${crit ? 'Needed for the level-up' : 'Spare: the level-up does not wait for it'}</div>` : ''}`;
      return `<g class="g-row${crit ? ' crit' : ''}" data-tip="${esc(tip)}">
        <rect x="0" y="${y}" width="${W}" height="${rowH}" class="g-hit"/>
        <text x="4" y="${y + 13}" class="g-char${kind === 'radical' ? ' rad' : ''}">${esc(it.chars || '◇')}</text>
        <text x="30" y="${y + 13}" class="g-mean">${esc(it.meaning.slice(0, 18))}</text>
        ${segs.join('')}
        <path d="M${gx},${y + 3} l5,6 l-5,6 l-5,-6z" class="g-guru"/>
        <text x="${Math.min(W - 4, gx + 8)}" y="${y + 13}" class="g-when"${gx > W - 80 ? ' text-anchor="end"' : ''}>${fmtDuration(node.guruAt - now)}</text>
      </g>`;
    })
    .join('');
  const lx = x(p.levelUpAt);
  return `<div class="gantt-wrap"><svg class="gantt" viewBox="0 0 ${W} ${Ht}" role="img" aria-label="Critical path to the next level">
    ${ticks.join('')}
    ${rows.findIndex((r) => r.kind === 'kanji') > 0 ? `<line x1="0" x2="${W}" y1="${top + rows.findIndex((r) => r.kind === 'kanji') * rowH}" y2="${top + rows.findIndex((r) => r.kind === 'kanji') * rowH}" class="g-sep"/>` : ''}
    ${bars}
    <line x1="${lx}" x2="${lx}" y1="${top - 6}" y2="${Ht}" class="g-levelup"/>
    <text x="${lx + 4}" y="${Ht - 4}" class="dl">level-up ${fmtDateTime(p.levelUpAt)}</text>
  </svg></div>`;
}

function passedChips(p: LevelPlan): string {
  const passed = [...p.radicals, ...p.kanji].filter((n) => n.passed);
  if (!passed.length) return '';
  return `<h4 class="sub-h">Already passed (${passed.length})</h4><div class="chips">${passed
    .map((n) => `<span class="t-inline st${stageIndex(n.item.stage)}" data-id="${n.item.id}" lang="ja">${itemFace(n.item)}</span>`)
    .join('')}</div>`;
}

// ---------- level history and goal projections ----------

function renderHistoryAndGoals() {
  const now = Date.now();
  const systems = srsSystems(ctx.data);
  const spans = levelSpans(ctx.data.levelProgressions ?? [], ctx.userLevel, now, ctx.data.resets ?? []);
  const lastRun = Math.max(0, ...spans.map((s) => s.run));
  const runSpans = spans.filter((s) => s.run === lastRun);
  const done = spans.filter((s) => s.end != null);
  const doneRun = done.filter((s) => s.run === lastRun);
  // Your pace on this run once there are a few levels; until then, every completed level.
  const medPool = doneRun.length >= 3 ? doneRun : done;
  const med = medPool.length ? median(medPool.map((s) => s.days)) : 10;
  const cur = spans.find((s) => s.current);
  const resets = (ctx.data.resets ?? []).filter((r) => r.confirmedAt);
  const host = root.querySelector('#pl-goals')!;
  const fastest3 = fastestLevelDays(3, systems);

  const cols = spans.map((s, i) => ({
    label: String(s.level),
    values: [s.days],
    cls: `${s.current ? 'inprog' : s.days <= fastestLevelDays(s.level, systems) * 1.15 ? 'fast' : ''}${s.run !== lastRun ? ' oldrun' : ''}${i && spans[i - 1].run !== s.run ? ' runstart' : ''}`,
    tip: `<b>Level ${s.level}</b><div>${s.days.toFixed(1)} days${s.current ? ' so far' : ''}</div><div class="tip-sub">${fmtDate(s.start)} → ${s.end ? fmtDate(s.end) : 'now'}</div>`,
  }));

  const projs = projections({
    currentLevel: ctx.userLevel,
    currentStart: cur?.start ?? now,
    earliestLevelUp: plan?.levelUpAt ?? now,
    now,
    medianDays: med,
    customDays: ui.pace,
    systems,
  });
  const target = Math.max(ctx.userLevel + 1, Math.min(60, ui.target));
  const at = (key: string, L: number) => projs.find((p) => p.key === key)!.points.find((pt) => pt.level === L)?.at;
  const milestones = [...new Set([ctx.userLevel + 1, 10, 20, 30, 40, 50, 60, target])].filter((L) => L > ctx.userLevel).sort((a, b) => a - b);

  host.innerHTML = `
    <div class="ra-grid">
      <div class="panel wide"><h3>Time per level</h3><p class="hint">Days from unlocking each level to passing it, oldest first. Green bars are within 15% of the fastest possible (${fastest3.toFixed(1)} days from level 3); the hatched bar is the level you're on.${resets.length ? ` Faded bars come before a reset (${resets.map((r) => `level ${r.originalLevel} → ${r.targetLevel} on ${fmtDate(r.confirmedAt!)}`).join('; ')}); a gap marks each reset.` : ''} The line is your median, ${med.toFixed(1)} days${medPool === doneRun ? ' on this run' : ' over every completed level'}.</p>
        ${spans.length ? stackedColumns(cols, ['c-days'], { tall: true, line: { value: med, label: 'median' } }) : '<p class="hint">No level history yet.</p>'}
      </div>
      <div class="panel wide"><div class="panel-head"><div><h3>Goal projections</h3><p class="hint">When you'd reach each level at three paces. The current level ends no earlier than its earliest level-up. The solid line is your actual history since your last reset.</p></div></div>
        <div class="ctl-row">
          <label>Your pace <input id="pl-pace" type="range" min="3" max="60" step="0.5" value="${ui.pace}" class="wide-range"> <output>${ui.pace} days/level</output></label>
          <label>Target level <select id="pl-target">${Array.from({ length: 60 - ctx.userLevel }, (_, i) => ctx.userLevel + 1 + i).map((L) => `<option${L === target ? ' selected' : ''}>${L}</option>`).join('')}</select></label>
        </div>
        <div id="pl-proj" class="lchart"></div>
        <div class="table-wrap"><table class="worst proj"><thead><tr><th>Level</th>${projs.map((p) => `<th>${esc(p.label)}</th>`).join('')}</tr></thead>
        <tbody>${milestones
          .map((L) => `<tr${L === target ? ' class="hl"' : ''}><td><b>${L}</b></td>${projs.map((p) => `<td>${at(p.key, L) ? `${fmtDate(at(p.key, L)!)}<div class="hint">${fmtDuration(at(p.key, L)! - now)}</div>` : '–'}</td>`).join('')}</tr>`)
          .join('')}</tbody></table></div>
      </div>
    </div>`;

  const actual = runSpans.map((s) => ({ x: s.start, y: s.level }));
  if (cur) actual.push({ x: now, y: ctx.userLevel });
  lineChart(
    host.querySelector<HTMLElement>('#pl-proj')!,
    [
      { label: 'Actual', cls: 'c-actual', points: actual },
      ...projs.map((p) => ({ label: p.label, cls: `c-${p.key}`, dashed: p.key !== 'custom', points: p.points.filter((pt) => pt.level <= target).map((pt) => ({ x: pt.at, y: pt.level })) })),
    ],
    { yMin: 0, yMax: target + 1, now, stepped: true, fmtY: (v) => `L${Math.round(v)}` },
  );
}

// ---------- 2. forecast ----------

function renderForecast() {
  const now = Date.now();
  const host = root.querySelector('#pl-forecast')!;
  const hourly = forecast(ctx.items, now, 'hour', 48);
  const daily = forecast(ctx.items, now, 'day', 31);
  const dueNow = ctx.items.filter((i) => i.stage != null && i.stage >= 1 && i.stage <= 8 && i.availableAt && Date.parse(i.availableAt) <= now).length;
  const next24 = hourly.slice(0, 24).reduce((a, b) => a + b.total, 0);
  const week = daily.slice(0, 7).reduce((a, b) => a + b.total, 0);
  const busiest = daily.reduce((m, b) => (b.total > m.total ? b : m), daily[0]);
  const kinds: ItemKind[] = ['radical', 'kanji', 'vocab'];
  const series = ui.fcSplit === 'stage' ? ['fg0', 'fg1', 'fg2', 'fg3'] : ['fk-radical', 'fk-kanji', 'fk-vocab'];
  const names = ui.fcSplit === 'stage' ? [...FORECAST_GROUPS] : ['Radicals', 'Kanji', 'Vocabulary'];
  const buckets = ui.fcUnit === 'hour' ? hourly : daily;
  const cols = buckets.map((b, i) => {
    const values = ui.fcSplit === 'stage' ? b.byGroup : kinds.map((k) => b.byKind[k]);
    const when = ui.fcUnit === 'hour' ? (i === 0 ? 'Now (incl. overdue)' : new Date(b.start).toLocaleString(undefined, { weekday: 'short', hour: 'numeric' })) : i === 0 ? 'Today (incl. overdue)' : fmtDate(b.start, false);
    return {
      label: ui.fcUnit === 'hour' ? (new Date(b.start).getHours() % 6 === 0 ? new Date(b.start).toLocaleString(undefined, { hour: 'numeric' }) : '') : i % 5 === 0 ? fmtDate(b.start, false) : '',
      values,
      tip: `<b>${when}</b><div>${num(b.total)} reviews</div>${values.map((v, j) => (v ? `<div><b class="sw ${series[j]}"></b>${names[j]}: ${num(v)}</div>` : '')).join('')}<div class="tip-sub">${num(b.cumulative)} cumulative</div>`,
    };
  });
  host.innerHTML = `
    <div class="stats">
      ${statTile('Due now', num(dueNow), 'reviews waiting')}
      ${statTile('Next 24 hours', num(next24), 'including those due now')}
      ${statTile('Next 7 days', num(week), `about ${num(Math.round(week / 7))} a day`)}
      ${statTile('Busiest day', busiest ? num(busiest.total) : '–', busiest ? fmtDate(busiest.start) : '')}
    </div>
    <div class="panel">
      <div class="ctl-row">
        ${seg('fcUnit', ui.fcUnit, [['hour', 'Next 48 hours'], ['day', 'Next 31 days']])}
        ${seg('fcSplit', ui.fcSplit, [['stage', 'By SRS stage'], ['kind', 'By item type']])}
      </div>
      <div class="lg-inline">${names.map((n, j) => `<span class="lg"><b class="sw ${series[j]}"></b>${n}</span>`).join('')}</div>
      ${stackedColumns(cols, series, { tall: true })}
    </div>`;
}

// ---------- 2b. simulator ----------

function myAccuracy(): Record<ItemKind, number> {
  const out = {} as Record<ItemKind, number>;
  for (const k of ['radical', 'kanji', 'vocab'] as ItemKind[]) {
    const g = groupAccuracy(
      ctx.items.filter((i) => i.kind === k),
      'review',
    );
    out[k] = g.value ?? 0.85;
  }
  return out;
}

function renderSim() {
  const host = root.querySelector('#pl-sim')!;
  const now = Date.now();
  const mine = myAccuracy();
  const accuracy: Record<ItemKind, number> = ui.accuracy
    ? { radical: ui.accuracy / 100, kanji: ui.accuracy / 100, vocab: ui.accuracy / 100 }
    : // A perfect record would never drop an item; keep a little noise so the simulation stays realistic.
      { radical: Math.min(0.99, mine.radical), kanji: Math.min(0.99, mine.kanji), vocab: Math.min(0.99, mine.vocab) };
  const params: SimParams = {
    days: ui.simDays,
    lessonsPerDay: ui.lessons,
    accuracy,
    sessionHours: SESSION_SETS[ui.sessions] ?? SESSION_SETS['2'],
    reviewCap: ui.cap === 'none' ? null : Number(ui.cap),
    apprenticeLimit: ui.appLimit === 'none' ? null : Number(ui.appLimit),
    maxLevel: Math.min(60, ctx.data.user.maxLevelGranted || 60),
    seed: 42,
    runs: 3,
  };
  const t0 = performance.now();
  const res = simulate(ctx.items, now, ctx.userLevel, srsSystems(ctx.data), params);
  const ms = performance.now() - t0;
  const days = res.days;
  const avgReviews = days.reduce((a, d) => a + d.reviews, 0) / Math.max(1, days.length);
  const peak = days.reduce((m, d) => (d.reviews > m.reviews ? d : m), days[0]);
  const last = days[days.length - 1];
  const reviewCols = days.map((d, i) => ({
    label: i % 30 === 0 ? fmtDate(d.date, false) : '',
    values: d.reviewsByGroup.map((v) => Math.round(v)),
    tip: `<b>${fmtDate(d.date)}</b><div>${num(Math.round(d.reviews))} reviews · ${num(Math.round(d.lessons))} lessons</div>${d.reviewsByGroup.map((v, j) => (v >= 0.5 ? `<div><b class="sw fg${j}"></b>${FORECAST_GROUPS[j]}: ${num(Math.round(v))}</div>` : '')).join('')}<div class="tip-sub">${num(Math.round(d.apprentice))} Apprentice · level ${d.level.toFixed(1)}${d.backlog >= 1 ? ` · ${num(Math.round(d.backlog))} waiting` : ''}</div>`,
  }));
  const accLabel = ui.accuracy ? `${ui.accuracy}%` : 'mine';
  host.innerHTML = `
    <div class="panel">
      <div class="sim-ctl">
        <label>Lessons per day <input id="sim-lessons" type="range" min="0" max="60" value="${ui.lessons}" class="wide-range"> <output id="sim-lessons-out">${ui.lessons}</output></label>
        <label>Accuracy <input id="sim-acc" type="range" min="0" max="100" value="${ui.accuracy}" class="wide-range"> <output id="sim-acc-out">${accLabel}</output></label>
        <span class="hint">Accuracy 0 = use yours (per review, meaning × reading): radicals ${pctS(mine.radical, 0)}, kanji ${pctS(mine.kanji, 0)}, vocabulary ${pctS(mine.vocab, 0)}.</span>
      </div>
      <div class="ctl-row">
        <span class="hint">Sessions</span>${seg('sessions', ui.sessions, [['1', 'Once a day (9:00)'], ['2', 'Twice (8, 20)'], ['3', 'Three times'], ['hourly', 'Every waking hour']])}
        <span class="hint">Daily cap</span>${seg('cap', ui.cap, [['none', 'None'], ['100', '100'], ['200', '200'], ['300', '300']])}
        <span class="hint">Pause lessons at</span>${seg('appLimit', ui.appLimit, [['none', 'Never'], ['100', '100 App.'], ['150', '150 App.'], ['200', '200 App.']])}
        ${seg('simDays', String(ui.simDays), [['90', '90 days'], ['180', '180 days'], ['365', '1 year'], ['730', '2 years']])}
      </div>
      <div class="stats">
        ${statTile('Reviews per day', num(Math.round(avgReviews)), `peak ${num(Math.round(peak?.reviews ?? 0))} on ${peak ? fmtDate(peak.date) : '–'}`)}
        ${statTile('Level at the end', String(res.finalLevel), `${res.levelUps.length} level-ups in ${ui.simDays} days`)}
        ${statTile('Apprentice at the end', num(Math.round(last?.apprentice ?? 0)), `${num(Math.round(last?.burned ?? 0))} burned`)}
        ${statTile('Average level time', res.levelUps.length > 1 ? `${((res.levelUps.at(-1)!.at - res.levelUps[0].at) / DAY / (res.levelUps.length - 1)).toFixed(1)} d` : '–', 'between simulated level-ups')}
      </div>
      <h4 class="sub-h">Reviews per day by stage</h4>
      <div class="lg-inline">${FORECAST_GROUPS.map((n, j) => `<span class="lg"><b class="sw fg${j}"></b>${n}</span>`).join('')}</div>
      ${stackedColumns(reviewCols, ['fg0', 'fg1', 'fg2', 'fg3'], { tall: true })}
      <h4 class="sub-h">Items by stage over time</h4>
      <div id="sim-stages" class="lchart"></div>
      <h4 class="sub-h">Projected level-ups</h4>
      <div class="chips">${res.levelUps.map((u) => `<span class="lvl-chip" data-tip="${esc(`<b>Level ${u.level}</b><div>${fmtDate(u.at)}</div><div class="tip-sub">${fmtDuration(u.at - now)} from now</div>`)}"><b>${u.level}</b> ${fmtDate(u.at, false)}</span>`).join('') || '<span class="hint">No level-ups in this window.</span>'}</div>
      <p class="hint">Average of 3 runs, simulated hour by hour in ${ms.toFixed(0)} ms. Lessons follow WaniKani's order and unlock rules; a wrong answer drops an item one stage (two from Guru up).</p>
    </div>`;
  lineChart(
    host.querySelector<HTMLElement>('#sim-stages')!,
    [
      { label: 'Apprentice', cls: 'c-app', points: days.map((d) => ({ x: d.date, y: d.apprentice })) },
      { label: 'Guru', cls: 'c-guru', points: days.map((d) => ({ x: d.date, y: d.guru })) },
      { label: 'Master', cls: 'c-master', points: days.map((d) => ({ x: d.date, y: d.master })) },
      { label: 'Enlightened', cls: 'c-enl', points: days.map((d) => ({ x: d.date, y: d.enlightened })) },
      { label: 'Burned', cls: 'c-burn', points: days.map((d) => ({ x: d.date, y: d.burned })) },
    ],
    { height: 220 },
  );
}
