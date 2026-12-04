import type { GameplaySessionState } from '../types/GameplayState.js';
import type { NowPlayingState } from '../types/NowPlaying.js';
import type { ServiceHealth } from '../types/ServiceHealth.js';
import type { WidgetEngineState } from '../types/Widget.js';
import type { ThemeSettings } from '../../themes/types.js';
import type { StreamSettings } from '../../overlay/stream/StreamConfig.js';
import type { GameplayTelemetry } from '../types/GameplayTelemetry.js';
import type { LyricPart } from '../types/Lyrics.js';
import type { ColoredTextSegment } from '../types/ColoredText.js';

export interface AppState {
  language?: string;
  gameplay: GameplaySessionState;
  nowPlaying: NowPlayingState | null;
  serviceHealth: Record<string, ServiceHealth>;
  widgets: WidgetEngineState;
  theme?: ThemeSettings;
  stream?: StreamSettings;
  performance?: GameplayTelemetry;
  artworkKey?: string | null;
  lyrics?: {
    current: string;
    next: string | null;
    phraseId?: string;
    currentParts?: LyricPart[];
    currentSegments?: ColoredTextSegment[];
    nextSegments?: ColoredTextSegment[];
  } | null;
}
