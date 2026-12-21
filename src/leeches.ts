// Leech and confusion analysis (no training): leeches by level and type, the leech-score
// distribution, and the network of WaniKani's visually similar kanji with weak pairs highlighted.
// Pure, unit tested.
import { itemAccuracy, leechScore, type Item, type ItemKind } from './progress';

/** How weak an item is: its leech score, or 0 when never missed / never reviewed. */
export const weakness = (it: Item) => (it.stat ? leechScore(it.stat, it.type) : 0);

/** An item counts as weak when its leech score is at least `leech` or its strict accuracy is below `acc`. */
export function isWeak(it: Item, leech = 1, acc = 0.75): boolean {
  if (!it.stat) return false;
  const a = itemAccuracy(it.stat, it.type);
  if (!a) return false;
  return leechScore(it.stat, it.type) >= leech || a.strict < acc;
}

export interface LevelLeeches {
  level: number;
  /** Leeches (score ≥ 1) by kind, and items at risk (0.5–1). */
  leeches: Record<ItemKind, number>;
  atRisk: number;
  reviewed: number;
}

export function leechesByLevel(items: Item[], maxLevel: number): LevelLeeches[] {
  const out: LevelLeeches[] = Array.from({ length: maxLevel }, (_, i) => ({ level: i + 1, leeches: { radical: 0, kanji: 0, vocab: 0 }, atRisk: 0, reviewed: 0 }));
  for (const it of items) {
    if (!it.stat || it.level > maxLevel) continue;
    const row = out[it.level - 1];
    if (!itemAccuracy(it.stat, it.type)) continue;
    row.reviewed++;
    const s = leechScore(it.stat, it.type);
    if (s >= 1) row.leeches[it.kind]++;
    else if (s >= 0.5) row.atRisk++;
  }
  return out;
}

/** Leech-score histogram on a log-ish scale. Bins: 0, (0,0.25), [0.25,0.5), [0.5,1), [1,2), [2,4), [4,8), 8+. */
export const LEECH_BINS = ['0', '<0.25', '0.25–0.5', '0.5–1', '1–2', '2–4', '4–8', '8+'];
export function leechHistogram(items: Item[]): number[] {
  const bins = new Array(LEECH_BINS.length).fill(0);
  for (const it of items) {
    if (!it.stat || !itemAccuracy(it.stat, it.type)) continue;
    const s = leechScore(it.stat, it.type);
    const i = s === 0 ? 0 : s < 0.25 ? 1 : s < 0.5 ? 2 : s < 1 ? 3 : s < 2 ? 4 : s < 4 ? 5 : s < 8 ? 6 : 7;
    bins[i]++;
  }
  return bins;
}

export interface SimEdge {
  a: Item;
  b: Item;
  /** Both ends weak. */
  hot: boolean;
  /** Combined weakness, for ranking confusion pairs. */
  score: number;
}

export interface SimNetwork {
  nodes: Item[];
  edges: SimEdge[];
  /** Connected components (indexes into nodes), largest first. */
  components: number[][];
}

/**
 * The visually-similar network among `scope` kanji: one undirected edge per similar pair where
 * both are in scope. Kanji without a similar partner in scope are left out.
 */
export function similarNetwork(scope: Item[], weak: (it: Item) => boolean = (it) => isWeak(it)): SimNetwork {
  const inScope = new Map(scope.filter((i) => i.kind === 'kanji').map((i) => [i.id, i]));
  const seen = new Set<string>();
  const edges: SimEdge[] = [];
  for (const a of inScope.values()) {
    for (const id of a.similarIds) {
      const b = inScope.get(id);
      if (!b || b.id === a.id) continue;
      const key = a.id < b.id ? `${a.id}-${b.id}` : `${b.id}-${a.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ a, b, hot: weak(a) && weak(b), score: weakness(a) + weakness(b) });
    }
  }
  const nodes = [...new Set(edges.flatMap((e) => [e.a, e.b]))];
  const idx = new Map(nodes.map((n, i) => [n.id, i]));
  const parent = nodes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const e of edges) parent[find(idx.get(e.a.id)!)] = find(idx.get(e.b.id)!);
  const groups = new Map<number, number[]>();
  nodes.forEach((_, i) => {
    const r = find(i);
    const g = groups.get(r) ?? [];
    g.push(i);
    groups.set(r, g);
  });
  const components = [...groups.values()].sort((x, y) => y.length - x.length || x[0] - y[0]);
  return { nodes, edges, components };
}

/** Deterministic force layout of one component in a unit box; returns positions in [0,1]². */
export function layoutComponent(n: number, links: [number, number][], iterations?: number): { x: number; y: number }[] {
  if (n === 1) return [{ x: 0.5, y: 0.5 }];
  const pos = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const r = 0.35 + 0.1 * ((i * 7919) % 5) / 5;
    return { x: 0.5 + r * Math.cos(a), y: 0.5 + r * Math.sin(a) };
  });
  const k = Math.sqrt(1 / n);
  const iters = iterations ?? Math.max(30, Math.min(200, Math.floor(4e7 / (n * n))));
  let temp = 0.1;
  for (let it = 0; it < iters; it++) {
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const dx = pos[i].x - pos[j].x;
        const dy = pos[i].y - pos[j].y;
        const d2 = Math.max(1e-6, dx * dx + dy * dy);
        const f = (k * k) / d2;
        disp[i].x += dx * f;
        disp[i].y += dy * f;
        disp[j].x -= dx * f;
        disp[j].y -= dy * f;
      }
    for (const [a, b] of links) {
      const dx = pos[a].x - pos[b].x;
      const dy = pos[a].y - pos[b].y;
      const d = Math.max(1e-3, Math.hypot(dx, dy));
      const f = d / k;
      disp[a].x -= dx * f;
      disp[a].y -= dy * f;
      disp[b].x += dx * f;
      disp[b].y += dy * f;
    }
    for (let i = 0; i < n; i++) {
      const d = Math.max(1e-6, Math.hypot(disp[i].x, disp[i].y));
      pos[i].x += (disp[i].x / d) * Math.min(d, temp);
      pos[i].y += (disp[i].y / d) * Math.min(d, temp);
    }
    temp = Math.max(0.005, temp * 0.97);
  }
  const xs = pos.map((p) => p.x);
  const ys = pos.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const s = Math.max(x1 - x0, y1 - y0, 1e-6);
  return pos.map((p) => ({ x: (p.x - x0) / s + (1 - (x1 - x0) / s) / 2, y: (p.y - y0) / s + (1 - (y1 - y0) / s) / 2 }));
}
