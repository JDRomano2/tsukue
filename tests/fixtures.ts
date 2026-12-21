// Small builders for Item records used by the planner, history, explorer and kanji tests.
import type { Item, ItemKind } from '../src/progress';
import type { ReviewStat, SubjectType } from '../src/types';

let nextId = 1000;
export function item(p: Partial<Item> & { kind?: ItemKind; level?: number }): Item {
  const kind = p.kind ?? 'kanji';
  const type: SubjectType = p.type ?? (kind === 'radical' ? 'radical' : kind === 'kanji' ? 'kanji' : 'vocabulary');
  const id = p.id ?? nextId++;
  return {
    id,
    type,
    kind,
    level: p.level ?? 1,
    chars: p.chars ?? `c${id}`,
    meaning: p.meaning ?? `m${id}`,
    reading: p.reading ?? '',
    stage: p.stage === undefined ? null : p.stage,
    availableAt: p.availableAt ?? null,
    stat: p.stat ?? null,
    meanings: p.meanings ?? [p.meaning ?? `m${id}`],
    readings: p.readings ?? (p.reading ? [p.reading] : []),
    onyomi: p.onyomi ?? [],
    kunyomi: p.kunyomi ?? [],
    partsOfSpeech: p.partsOfSpeech ?? [],
    componentIds: p.componentIds ?? [],
    amalgamationIds: p.amalgamationIds ?? [],
    similarIds: p.similarIds ?? [],
    srsId: p.srsId ?? 1,
    lessonPosition: p.lessonPosition ?? 0,
    unlockedAt: p.unlockedAt ?? null,
    startedAt: p.startedAt ?? null,
    passedAt: p.passedAt ?? null,
    burnedAt: p.burnedAt ?? null,
  };
}

export const stat = (subjectId: number, type: SubjectType, mc: number, mi: number, rc: number, ri: number, ms = 1, rs = 1): ReviewStat => ({
  subjectId, subjectType: type, meaningCorrect: mc, meaningIncorrect: mi, readingCorrect: rc, readingIncorrect: ri,
  meaningStreak: ms, readingStreak: rs, meaningMaxStreak: ms, readingMaxStreak: rs, percentageCorrect: 0, updatedAt: '2026-12-01T09:00:00Z',
});
