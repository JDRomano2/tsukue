import { describe, expect, it } from 'vitest';
import { isWeak, layoutComponent, leechHistogram, leechesByLevel, similarNetwork } from '../src/leeches';
import { item, stat } from './fixtures';

const k = (id: number, sim: number[], st: ReturnType<typeof stat> | null, level = 1) => item({ id, kind: 'kanji', level, stage: 3, similarIds: sim, stat: st });

describe('leeches', () => {
  const bad = stat(1, 'kanji', 5, 6, 5, 1, 1, 1); // leech 6
  const ok = stat(2, 'kanji', 10, 0, 10, 0, 10, 10);
  const items = [k(1, [2, 3], bad), k(2, [1], ok), k(3, [1, 4], stat(3, 'kanji', 4, 3, 4, 0, 1, 1)), k(4, [3], null, 2), k(5, [99], ok)];
  it('decides weak items by leech score or strict accuracy', () => {
    expect(isWeak(items[0])).toBe(true);
    expect(isWeak(items[1])).toBe(false);
    expect(isWeak(items[3])).toBe(false);
    expect(isWeak(items[2], 100, 0.5)).toBe(true); // strict 1 - 3/4 = 0.25
  });
  it('counts leeches by level and bins scores', () => {
    const rows = leechesByLevel(items, 2);
    expect(rows[0].leeches.kanji).toBe(2);
    expect(rows[0].reviewed).toBe(4);
    expect(leechHistogram(items)).toEqual([2, 0, 0, 0, 0, 1, 1, 0]);
  });
  it('builds an undirected look-alike network with hot pairs and components', () => {
    const net = similarNetwork(items);
    expect(net.edges.length).toBe(3);
    expect(net.edges.filter((e) => e.hot).map((e) => [e.a.id, e.b.id])).toEqual([[1, 3]]);
    expect(net.components.map((c) => c.length)).toEqual([4]);
    expect(net.nodes.map((n) => n.id)).not.toContain(5);
  });
  it('lays a component out inside the unit box', () => {
    const p = layoutComponent(4, [[0, 1], [1, 2], [2, 3]]);
    for (const q of p) {
      expect(q.x).toBeGreaterThanOrEqual(-1e-9);
      expect(q.x).toBeLessThanOrEqual(1 + 1e-9);
      expect(q.y).toBeGreaterThanOrEqual(-1e-9);
      expect(q.y).toBeLessThanOrEqual(1 + 1e-9);
    }
    expect(layoutComponent(1, [])).toEqual([{ x: 0.5, y: 0.5 }]);
  });
});
