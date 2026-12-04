import type { ColoredTextSegment } from './ColoredText.js';

export const SONG_TEXT_FIELDS = Object.freeze(['title', 'artist', 'charter', 'instrument', 'difficulty'] as const);
export type SongTextField = typeof SONG_TEXT_FIELDS[number];

export interface NowPlayingState {
  songId?: string;
  title?: string;
  titleSegments?: ColoredTextSegment[];
  artist?: string;
  artistSegments?: ColoredTextSegment[];
  album?: string;
  charter?: string;
  charterSegments?: ColoredTextSegment[];
  verifiedCharter?: boolean;
  instrument?: string;
  instrumentSegments?: ColoredTextSegment[];
  difficulty?: string;
  difficultySegments?: ColoredTextSegment[];
  bpm?: number;
  noteCount?: number;
  artworkUrl?: string;
  score?: number;
  accuracy?: number;
  combo?: number;
  maxCombo?: number;
  misses?: number;
  elapsedMs?: number;
  durationMs?: number;
}
