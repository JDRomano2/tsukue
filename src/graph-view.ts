// The relationship explorer (idea 7), inside the Kanji tab: a zoomable radicals → kanji →
// vocabulary graph around any item, a reading diagram (which reading each word uses), visually
// similar kanji and the Keisei phonetic family.
import { notWkShort } from './subscription';
import type { ViewCtx } from './context';
import { KEISEI_TYPE, phoneticFamily, readingGroups, toHiragana } from './graph';
import { kanjiFacts, kanjiMeta } from './kanji-grids';
import { STAGE_LABELS, stageIndex, type Item } from './progress';
import { esc, itemFace, num } from './ui-common';

let ctx: ViewCtx | null = null;
let host: HTMLElement | null = null;
let focusId: number | null = null;
const backStack: number[] = [];
let pending: number | null = null;
let view = { x: 0, y: 0, w: 960, h: 400 };
let baseView = { ...view };

const CHANGE_LABEL = { none: '', rendaku: 'rendaku', handakuten: 'p-sound', gemination: 'small っ', both: 'rendaku + っ' };

/** Ask the explorer to show an item the next time it draws (used by other tabs). */
export function focusGraph(id: number) {
  pending = id;
  if (host && ctx) {
    renderGraph(host, ctx, id);
    host.closest('section')?.scrollIntoView();
  }
}

export function renderGraph(el: HTMLElement, c: ViewCtx, focus?: number) {
  ctx = c;
  host = el;
  for (let i = backStack.length - 1; i >= 0; i--) if (!c.itemById.has(backStack[i])) backStack.splice(i, 1);
  const want = focus ?? pending ?? focusId;
  pending = null;
  if (want != null && c.itemById.has(want)) {
    if (focusId != null && focusId !== want) backStack.push(focusId);
    focusId = want;
  }
  if (focusId == null || !c.itemById.has(focusId)) {
    // Default: the first current-level kanji not yet passed, else any current-level kanji.
    const lv = c.items.filter((i) => i.kind === 'kanji' && i.level === c.userLevel);
    focusId = (lv.find((i) => (i.stage ?? 0) < 5) ?? lv[0] ?? c.items.find((i) => i.kind === 'kanji'))?.id ?? null;
  }
  if (focusId == null) {
    el.innerHTML = '<p class="hint">No items.</p>';
    return;
  }
  draw();
}

/** Clicks inside the Kanji tab that belong to the explorer. Returns true when handled. */
export function graphClick(t: Element): boolean {
  if (!host || !ctx || !host.contains(t)) return false;
  const node = t.closest<HTMLElement | SVGElement>('[data-gid]');
  if (node) {
    renderGraph(host, ctx, Number((node as HTMLElement).dataset.gid));
    return true;
  }
  const btn = t.closest<HTMLButtonElement>('button');
  if (btn?.id === 'gr-back' && backStack.length) {
    focusId = backStack.pop()!;
    draw();
    return true;
  }
  if (btn?.id === 'gr-reset') {
    view = { ...baseView };
    applyView();
    return true;
  }
  return false;
}

function search(q: string): Item[] {
  if (!ctx) return [];
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const hira = toHiragana(s);
  const score = (it: Item) =>
    it.chars === q.trim() ? 0 : it.chars.includes(q.trim()) ? 1 : it.meanings.some((m) => m.toLowerCase() === s) ? 2 : it.meanings.some((m) => m.toLowerCase().includes(s)) ? 3 : it.readings.some((r) => r === hira) ? 4 : it.readings.some((r) => r.includes(hira)) ? 5 : 9;
  return ctx.items
    .map((it) => [it, score(it)] as const)
    .filter(([, sc]) => sc < 9)
    .sort((a, b) => a[1] - b[1] || a[0].level - b[0].level)
    .slice(0, 16)
    .map(([it]) => it);
}

interface GNode {
  item: Item;
  x: number;
  y: number;
  focus?: boolean;
  small?: boolean;
}

function draw() {
  if (!host || !ctx || focusId == null) return;
  const c = ctx;
  const it = c.itemById.get(focusId)!;
  const get = (ids: number[]) => ids.map((id) => c.itemById.get(id)).filter((x): x is Item => !!x);

  // Columns: left = parts, middle = focus (+ similar kanji), right = what it builds.
  let left: Item[] = [];
  let right: Item[] = [];
  let farLeft: Item[] = [];
  if (it.kind === 'kanji') {
    left = get(it.componentIds);
    right = get(it.amalgamationIds);
  } else if (it.kind === 'radical') {
    right = get(it.amalgamationIds);
  } else {
    left = get(it.componentIds);
    farLeft = [...new Map(left.flatMap((k) => get(k.componentIds)).map((r) => [r.id, r])).values()];
  }
  const similar = it.kind === 'kanji' ? get(it.similarIds) : [];

  // Reading groups order the vocabulary column for a kanji.
  const rg = it.kind === 'kanji' ? readingGroups(it, right) : null;
  const rightOrdered: { label?: string; item?: Item; change?: string }[] = [];
  if (rg) {
    for (const g of rg.groups) {
      if (!g.words.length) continue;
      rightOrdered.push({ label: `${g.kind === 'onyomi' ? 'on' : 'kun'} ${g.reading}` });
      g.words.forEach((w) => rightOrdered.push({ item: w.item, change: CHANGE_LABEL[w.change] }));
    }
    if (rg.exceptions.length) {
      rightOrdered.push({ label: 'other readings' });
      rg.exceptions.forEach((w) => rightOrdered.push({ item: w }));
    }
  } else right.forEach((r) => rightOrdered.push({ item: r }));

  const ROW = 30;
  const W = 960;
  const cols = farLeft.length ? [90, 330, 600, 860] : [150, 480, 810];
  const midCol = farLeft.length ? 3 : 1;
  const rightCol = farLeft.length ? -1 : 2;
  const leftCol = farLeft.length ? 2 : 0;
  const colH = Math.max(rightOrdered.length, left.length, farLeft.length, similar.length + 3, 4) * ROW + 40;
  const H = colH;
  const nodes: GNode[] = [];
  const place = (list: Item[], col: number) => {
    const top = (H - list.length * ROW) / 2;
    list.forEach((item, i) => nodes.push({ item, x: cols[col], y: top + i * ROW + ROW / 2 }));
  };
  if (farLeft.length) {
    place(farLeft, 0);
    place(left, 1);
  } else place(left, leftCol);
  // focus in the middle, similar kanji below it
  const fy = Math.max(ROW, H / 2 - (similar.length * ROW) / 2);
  const focusNode: GNode = { item: it, x: cols[midCol === 3 ? 2 : 1], y: fy, focus: true };
  if (midCol === 3) focusNode.x = cols[2];
  nodes.push(focusNode);
  similar.forEach((s, i) => nodes.push({ item: s, x: focusNode.x, y: fy + 56 + i * ROW, small: true }));
  const labels: { text: string; y: number; x: number }[] = [];
  if (rightCol > 0) {
    const top = (H - rightOrdered.length * ROW) / 2;
    rightOrdered.forEach((r, i) => {
      const y = top + i * ROW + ROW / 2;
      if (r.label) labels.push({ text: r.label, y, x: cols[rightCol] });
      else nodes.push({ item: r.item!, x: cols[rightCol], y });
    });
  }

  const byId = new Map(nodes.map((n) => [n.item.id + (n.small ? 1e9 : 0), n]));
  const edges: string[] = [];
  const curve = (a: GNode, b: GNode, cls: string) => {
    const x1 = a.x + 60;
    const x2 = b.x - 60;
    const mx = (x1 + x2) / 2;
    edges.push(`<path class="ge ${cls}" d="M${x1},${a.y} C${mx},${a.y} ${mx},${b.y} ${x2},${b.y}"/>`);
  };
  for (const n of nodes) {
    if (n.focus || n.small) continue;
    if (n.x < focusNode.x) {
      // a part: link to the focus, or (vocab focus) radical → kanji
      if (farLeft.length && n.x === cols[0]) {
        for (const k of left) if (k.componentIds.includes(n.item.id)) curve(n, byId.get(k.id)!, 'ge-part');
      } else curve(n, focusNode, 'ge-part');
    } else curve(focusNode, n, 'ge-use');
  }
  for (const n of nodes) if (n.small) edges.push(`<path class="ge ge-sim" d="M${focusNode.x},${focusNode.y + 18} L${n.x},${n.y - 11}"/>`);

  const box = (n: GNode) => {
    const w = n.focus ? 140 : 120;
    const h = n.focus ? 44 : 24;
    const face = n.item.image ? '' : esc(n.item.chars);
    const cls = `st${stageIndex(n.item.stage)}`;
    // Cut the meaning to what fits beside the characters (about 6 px per letter).
    const room = Math.max(0, Math.floor((w - 16 - (n.item.image ? 18 : n.item.chars.length * (n.focus ? 26 : 15))) / 6));
    const name = n.item.meaning;
    const label = name.length <= room ? name : room >= 4 ? `${name.slice(0, room - 1).trimEnd()}…` : '';
    const rightLabel = rightCol > 0 && n.x === cols[rightCol] ? rightOrdered.find((r) => r.item?.id === n.item.id)?.change : '';
    return `<g class="gn${n.focus ? ' gfocus' : ''}${n.small ? ' gsim' : ''}" data-gid="${n.item.id}" data-id="${n.item.id}" transform="translate(${n.x - w / 2},${n.y - h / 2})">
      <rect width="${w}" height="${h}" rx="6" class="gbox ${cls}"/>
      ${n.item.image ? `<image href="${esc(n.item.image)}" x="4" y="${(h - 18) / 2}" width="18" height="18" class="gimg"/>` : `<text x="6" y="${h / 2 + (n.focus ? 8 : 5)}" class="gch ${cls}" lang="ja">${face}</text>`}
      <text x="${w - 6}" y="${h / 2 + 4}" text-anchor="end" class="gm ${cls}">${esc(label)}</text>
      ${rightLabel ? `<text x="${w + 4}" y="${h / 2 + 4}" class="gchg">${esc(rightLabel)}</text>` : ''}
    </g>`;
  };
  const colHead = (x: number, t: string) => `<text x="${x}" y="14" text-anchor="middle" class="ghead">${t}</text>`;
  const heads =
    it.kind === 'kanji'
      ? colHead(cols[0], 'Radicals') + colHead(cols[1], 'Kanji') + colHead(cols[2], 'Vocabulary, by reading')
      : it.kind === 'radical'
        ? colHead(cols[1], 'Radical') + colHead(cols[2], 'Kanji that use it')
        : farLeft.length
          ? colHead(cols[0], 'Radicals') + colHead(cols[1], 'Kanji') + colHead(cols[2], 'Vocabulary')
          : colHead(cols[0], 'Kanji') + colHead(cols[1], 'Vocabulary');

  baseView = { x: 0, y: 0, w: W, h: H + 10 };
  view = { ...baseView };

  const meta = it.kind === 'kanji' ? kanjiMeta().get(it.chars) : undefined;
  const fam = it.kind === 'kanji' ? phoneticFamily(it.chars) : null;
  const kanjiByChar = new Map(c.items.filter((i) => i.kind === 'kanji').map((i) => [i.chars, i]));
  const famTile = (ch: string, outlier = false) => {
    const k = kanjiByChar.get(ch);
    const kd = phoneticFamily(ch);
    const rd = k?.onyomi.join('、') || kd?.readings.join('、') || '';
    return `<span class="fam${outlier ? ' out' : ''}${ch === it.chars ? ' me' : ''}"${k ? ` data-gid="${k.id}" data-id="${k.id}"` : ''}><b class="t-inline ${k ? `st${stageIndex(k.stage)}` : 'nowk'}" lang="ja">${esc(ch)}</b><small lang="ja">${esc(rd)}</small>${k ? `<i>L${k.level}</i>` : `<i>${notWkShort()}</i>`}</span>`;
  };

  const info = `<div class="gi-head"><span class="t-inline big st${stageIndex(it.stage)}" lang="ja">${itemFace(it)}</span><div>
      <b>${esc(it.meanings.join(', '))}</b>
      <div class="hint">${{ radical: 'Radical', kanji: 'Kanji', vocabulary: 'Vocabulary', kana_vocabulary: 'Kana vocabulary' }[it.type]} · level ${it.level} · ${STAGE_LABELS[stageIndex(it.stage)]}</div>
      ${it.kind === 'kanji' ? `<div lang="ja">on: ${esc(it.onyomi.join('、') || '–')} · kun: ${esc(it.kunyomi.join('、') || '–')}</div>` : it.readings.length ? `<div lang="ja">${esc(it.readings.join('、'))}</div>` : ''}
      ${it.partsOfSpeech.length ? `<div class="hint">${esc(it.partsOfSpeech.join(', '))}</div>` : ''}
      ${meta && kanjiFacts(meta) ? `<div class="hint">${kanjiFacts(meta)}</div>` : ''}
      ${fam ? `<div class="hint">${esc(KEISEI_TYPE[fam.type] ?? fam.type)}${fam.semantic ? ` · meaning part ${esc(fam.semantic)}` : ''}${fam.role === 'phonetic' ? ` · sound part ${esc(fam.mark)}` : ''}</div>` : ''}
    </div></div>`;

  // Reading diagram: on'yomi left, kun'yomi right.
  const readingDiagram = rg
    ? (() => {
        const side = (kind: 'onyomi' | 'kunyomi') =>
          rg.groups
            .filter((g) => g.kind === kind)
            .map(
              (g) => `<div class="rd-group"><div class="rd-r" lang="ja">${esc(g.reading)} <span class="hint">${g.words.length}</span></div><div class="rd-words">${g.words
                .map((w) => `<span class="rd-w st${stageIndex(w.item.stage)}" data-gid="${w.item.id}" data-id="${w.item.id}" lang="ja">${esc(w.item.chars)}${w.change !== 'none' ? `<sup>${esc(CHANGE_LABEL[w.change])}</sup>` : ''}</span>`)
                .join('')}</div></div>`,
            )
            .join('') || '<p class="hint">None</p>';
        return `<div class="rd"><div><h4>On'yomi (音)</h4>${side('onyomi')}</div><div class="rd-mid" lang="ja">${esc(it.chars)}</div><div><h4>Kun'yomi (訓)</h4>${side('kunyomi')}</div></div>
          ${rg.exceptions.length ? `<h4 class="sub-h">Other readings (exceptions, jukujikun)</h4><div class="rd-words">${rg.exceptions.map((w) => `<span class="rd-w st${stageIndex(w.stage)}" data-gid="${w.id}" data-id="${w.id}" lang="ja">${esc(w.chars)} <small>${esc(w.reading)}</small></span>`).join('')}</div>` : ''}`;
      })()
    : '<p class="hint">Pick a kanji to see which reading each word uses.</p>';

  const famHtml = fam
    ? `<p class="hint">Sound component <b lang="ja" class="big-ch">${esc(fam.mark)}</b> read <b lang="ja">${esc(fam.readings.join('、') || '–')}</b>. Kanji that carry it and share the sound:</p>
       <div class="fams">${famTile(fam.mark)}${fam.members.filter((m) => m !== fam.mark).map((m) => famTile(m)).join('')}</div>
       ${fam.outliers.length ? `<p class="hint">Contain it but are read differently:</p><div class="fams">${fam.outliers.map((m) => famTile(m, true)).join('')}</div>` : ''}
       <p class="hint credit">Phonetic data: <a href="https://github.com/mwil/wanikani-userscripts" target="_blank" rel="noopener">Keisei by Mwil</a>, GPL v3.</p>`
    : `<p class="hint">${it.kind === 'kanji' ? 'Keisei lists no sound component for this kanji.' : 'Phonetic families apply to kanji.'}</p>`;

  const results = (q: string) =>
    search(q)
      .map((r) => `<button type="button" class="gr-res" data-gid="${r.id}"><span class="t-inline st${stageIndex(r.stage)}" lang="ja">${itemFace(r)}</span> ${esc(r.meaning)} <small>L${r.level}</small></button>`)
      .join('');

  host.innerHTML = `
    <div class="ctl-row">
      <input id="gr-q" type="text" placeholder="Find an item: 水, water, すい" aria-label="Find an item" autocomplete="off">
      <button id="gr-back" class="btn ghost small" type="button"${backStack.length ? '' : ' disabled'}>← Back</button>
      <button id="gr-reset" class="btn ghost small" type="button">Reset zoom</button>
      <span class="hint">Scroll to zoom, drag to pan, click any item to centre on it.</span>
    </div>
    <div id="gr-results" class="gr-results"></div>
    <div class="ra-grid">
      <div class="panel wide">${info}
        <div class="gwrap"><svg id="gr-svg" class="gsvg" viewBox="0 0 ${W} ${H + 10}" style="aspect-ratio:${W}/${Math.max(260, H + 10)}">${heads}${edges.join('')}${labels.map((l) => `<text x="${l.x - 60}" y="${l.y + 4}" class="glabel" lang="ja">${esc(l.text)}</text>`).join('')}${nodes.map(box).join('')}</svg></div>
        <p class="hint">${num(left.length)} parts · ${num(right.length)} ${it.kind === 'radical' ? 'kanji' : 'words'} built from it${similar.length ? ` · ${similar.length} visually similar kanji under it (dashed)` : ''}. Colors are SRS stages.</p>
      </div>
      <div class="panel wide"><h3>Reading diagram</h3><p class="hint">Which reading each word uses. Small labels mark sound changes inside a word: rendaku (voicing, か→が), p-sound (は→ぱ) and small っ (gemination).</p>${readingDiagram}</div>
      <div class="panel wide"><h3>Phonetic family</h3>${famHtml}</div>
    </div>`;
  const q = host.querySelector<HTMLInputElement>('#gr-q')!;
  q.addEventListener('input', () => {
    host!.querySelector('#gr-results')!.innerHTML = results(q.value);
  });
  wireZoom(host.querySelector<SVGSVGElement>('#gr-svg')!);
}

function applyView() {
  const svg = host?.querySelector<SVGSVGElement>('#gr-svg');
  svg?.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`);
}

function wireZoom(svg: SVGSVGElement) {
  svg.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const box = svg.getBoundingClientRect();
      const px = view.x + ((e.clientX - box.left) / box.width) * view.w;
      const py = view.y + ((e.clientY - box.top) / box.height) * view.h;
      const k = Math.exp(Math.sign(e.deltaY) * 0.12);
      const w = Math.min(baseView.w * 3, Math.max(baseView.w / 6, view.w * k));
      const ratio = w / view.w;
      view = { x: px - (px - view.x) * ratio, y: py - (py - view.y) * ratio, w, h: view.h * ratio };
      applyView();
    },
    { passive: false },
  );
  let drag: { x: number; y: number; vx: number; vy: number } | null = null;
  let moved = false;
  svg.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
    moved = false;
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const box = svg.getBoundingClientRect();
    const dx = ((e.clientX - drag.x) / box.width) * view.w;
    const dy = ((e.clientY - drag.y) / box.height) * view.h;
    if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) moved = true;
    if (!moved) return;
    view.x = drag.vx - dx;
    view.y = drag.vy - dy;
    applyView();
  });
  const end = () => (drag = null);
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointerleave', end);
  // A drag shouldn't count as a click on a node.
  svg.addEventListener('click', (e) => {
    if (moved) {
      e.stopPropagation();
      moved = false;
    }
  }, true);
}
