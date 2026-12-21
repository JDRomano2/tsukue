import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTER, applyFilter, buildRows, sortRows, toCsv, toJson } from '../src/explorer';
import { phoneticFamily, readingGroups, readingVariants } from '../src/graph';
import { item, stat } from './fixtures';

describe('explorer rows', () => {
  const now = Date.parse('2026-12-20T10:00:00Z');
  const items = [
    item({ id: 1, kind: 'kanji', chars: '一', meaning: 'One', readings: ['いち'], level: 1, stage: 6, stat: stat(1, 'kanji', 10, 0, 10, 0, 5, 5) }),
    item({ id: 2, kind: 'kanji', chars: '水', meaning: 'Water', readings: ['すい'], level: 3, stage: 2, availableAt: new Date(now + 3 * 3_600_000).toISOString(), stat: stat(2, 'kanji', 3, 4, 3, 2, 0, 1) }),
    item({ id: 3, kind: 'vocab', chars: '水曜日', meaning: 'Wednesday, "midweek"', readings: ['すいようび'], level: 5, stage: null, partsOfSpeech: ['noun'] }),
  ];
  const rows = buildRows(items);
  it('joins metadata and accuracy', () => {
    expect(rows[0]).toMatchObject({ jlpt: 5, grade: 1, strokes: 1, reviews: 10, misses: 0, stage: 'Guru II' });
    expect(rows[1].strictAcc).toBeCloseTo(0);
    expect(rows[2].jlpt).toBeNull();
  });
  it('filters by text, kind, stage, leech and due time', () => {
    const f = (p: object) => applyFilter(rows, { ...DEFAULT_FILTER, ...p }, now).map((r) => r.id);
    expect(f({ text: 'water' })).toEqual([2]);
    expect(f({ text: '水' })).toEqual([2, 3]);
    expect(f({ text: 'すい' })).toEqual([2, 3]);
    expect(f({ kinds: ['vocab'] })).toEqual([3]);
    expect(f({ stages: [0] })).toEqual([3]);
    expect(f({ minLeech: 1 })).toEqual([2]);
    expect(f({ dueWithinHours: 6 })).toEqual([2]);
    expect(f({ jlpt: [5] })).toEqual([1, 2]);
    expect(f({ maxAcc: 80 })).toEqual([2]);
    expect(f({ levelMin: 2, levelMax: 4 })).toEqual([2]);
  });
  it('sorts with missing values last', () => {
    expect(sortRows(rows, 'leech', -1).map((r) => r.id)).toEqual([2, 1, 3]);
    expect(sortRows(rows, 'leech', 1).map((r) => r.id)).toEqual([1, 2, 3]);
  });
  it('exports CSV with quoting and JSON', () => {
    const csv = toCsv(rows);
    expect(csv.split('\r\n')[0].startsWith('id,chars,type,level')).toBe(true);
    expect(csv).toContain('"Wednesday, ""midweek"""');
    const json = JSON.parse(toJson(rows));
    expect(json[1].nextReview).toBe('2026-12-20T13:00:00.000Z');
  });
});

describe('reading groups', () => {
  it('builds rendaku and small-tsu variants', () => {
    expect(readingVariants('かく').map((v) => v.text)).toEqual(['かく', 'がく', 'かっ', 'がっ']);
    expect(readingVariants('ほん').map((v) => v.text)).toEqual(['ほん', 'ぼん', 'ぽん']);
  });
  it('assigns words to readings and keeps exceptions', () => {
    const k = item({ kind: 'kanji', chars: '学', onyomi: ['がく'], kunyomi: ['まな'] });
    const v = (chars: string, r: string) => item({ kind: 'vocab', chars, readings: [r] });
    const words = [v('学生', 'がくせい'), v('学校', 'がっこう'), v('学ぶ', 'まなぶ'), v('大学', 'だいがく'), v('学問', 'ずもん')];
    const g = readingGroups(k, words);
    const on = g.groups.find((x) => x.reading === 'がく')!;
    expect(on.words.map((w) => [w.item.chars, w.change])).toEqual([['学生', 'none'], ['学校', 'gemination'], ['大学', 'none']]);
    expect(g.groups.find((x) => x.reading === 'まな')!.words.map((w) => w.item.chars)).toEqual(['学ぶ']);
    expect(g.exceptions.map((w) => w.chars)).toEqual(['学問']);
  });
  it('detects rendaku inside a word', () => {
    const k = item({ kind: 'kanji', chars: '本', onyomi: ['ほん'] });
    const g = readingGroups(k, [item({ kind: 'vocab', chars: '三本', readings: ['さんぼん'] }), item({ kind: 'vocab', chars: '一本', readings: ['いっぽん'] })]);
    expect(g.groups[0].words.map((w) => w.change)).toEqual(['rendaku', 'handakuten']);
  });
});

describe('phonetic families (Keisei)', () => {
  it('finds the sound component and its family', () => {
    const f = phoneticFamily('字')!;
    expect(f.mark).toBe('子');
    expect(f.role).toBe('phonetic');
    expect(f.members.length).toBeGreaterThan(0);
    const m = phoneticFamily('十')!;
    expect(m.role).toBe('mark');
    expect(m.members).toContain('汁');
    expect(m.outliers).toContain('計');
  });
  it('returns null for kanji without one', () => {
    expect(phoneticFamily('一')).toBeNull();
  });
});
