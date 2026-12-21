// Minimal shapes of the WaniKani API v2 resources this dashboard uses.
// Reference: https://docs.api.wanikani.com/20170710/

export type SubjectType = 'radical' | 'kanji' | 'vocabulary' | 'kana_vocabulary';

export interface Meaning {
  meaning: string;
  primary: boolean;
  accepted_answer: boolean;
}

export interface Reading {
  reading: string;
  primary: boolean;
  type?: 'onyomi' | 'kunyomi' | 'nanori';
}

/** A subject reduced to the fields we keep in the cache. */
export interface Subject {
  id: number;
  type: SubjectType;
  level: number;
  characters: string | null;
  meanings: string[];
  readings: string[];
  hidden: boolean;
  /** Image URL for radicals that have no Unicode character. */
  image?: string;
  /** Kanji: the radicals it is built from. Vocabulary: its kanji. */
  componentIds?: number[];
  /** Radicals: kanji that use them. Kanji: vocabulary that uses them. */
  amalgamationIds?: number[];
  /** Kanji only: WaniKani's visually similar kanji. */
  similarIds?: number[];
  /** Kanji only: readings split by type (primary first). */
  onyomi?: string[];
  kunyomi?: string[];
  /** Vocabulary only: parts of speech. */
  partsOfSpeech?: string[];
  /** Spaced repetition system id (1 = default, 2 = accelerated for levels 1–2). */
  srsId?: number;
  lessonPosition?: number;
}

export interface Assignment {
  subjectId: number;
  subjectType: SubjectType;
  srsStage: number; // 0 = lesson queue, 1-4 apprentice, 5-6 guru, 7 master, 8 enlightened, 9 burned
  startedAt: string | null;
  passedAt: string | null;
  burnedAt: string | null;
  /** When the item is next due for review (null when burned or not started). */
  availableAt?: string | null;
  unlockedAt?: string | null;
  resurrectedAt?: string | null;
}

/** One pass through a level, from /level_progressions. */
export interface LevelProgression {
  level: number;
  unlockedAt: string | null;
  startedAt: string | null;
  passedAt: string | null;
  completedAt: string | null;
  abandonedAt: string | null;
}

export interface Reset {
  originalLevel: number;
  targetLevel: number;
  confirmedAt: string | null;
}

/** A spaced repetition system: interval in ms after reaching each stage (index = stage position). */
export interface SrsSystem {
  id: number;
  name: string;
  intervals: number[];
  passingStage: number;
  burningStage: number;
}

/** Per-subject answer totals from /review_statistics. */
export interface ReviewStat {
  subjectId: number;
  subjectType: SubjectType;
  meaningCorrect: number;
  meaningIncorrect: number;
  readingCorrect: number;
  readingIncorrect: number;
  meaningStreak: number;
  readingStreak: number;
  meaningMaxStreak: number;
  readingMaxStreak: number;
  percentageCorrect: number;
  /** Last time the record changed, which is the time of the latest review of the subject. */
  updatedAt: string;
}

export interface User {
  username: string;
  level: number;
  maxLevelGranted: number;
}

export interface WkData {
  user: User;
  subjects: Subject[];
  assignments: Assignment[];
  /** Missing in data loaded by older code paths and tests. */
  reviewStats?: ReviewStat[];
  levelProgressions?: LevelProgression[];
  resets?: Reset[];
  srsSystems?: SrsSystem[];
  fetchedAt: string;
}

/** Which SRS stage counts as "known". */
export type KnownThreshold = 'apprentice' | 'guru' | 'master' | 'enlightened' | 'burned';

export const THRESHOLD_STAGE: Record<KnownThreshold, number> = {
  apprentice: 1,
  guru: 5,
  master: 7,
  enlightened: 8,
  burned: 9,
};

export const SRS_NAMES = [
  'Lesson',
  'Apprentice I',
  'Apprentice II',
  'Apprentice III',
  'Apprentice IV',
  'Guru I',
  'Guru II',
  'Master',
  'Enlightened',
  'Burned',
];
