import type { GameplayState } from './GameplayState.js';

export type WidgetDestination = 'game' | 'stream';
export const WIDGET_ENTRANCE_ANIMATIONS = Object.freeze(['none', 'fade', 'slide-up', 'zoom-in', 'letter-wave', 'pulse', 'sway', 'bounce'] as const);
export type WidgetEntranceAnimation = (typeof WIDGET_ENTRANCE_ANIMATIONS)[number];
export function isWidgetEntranceAnimation(value: unknown): value is WidgetEntranceAnimation {
  return WIDGET_ENTRANCE_ANIMATIONS.some(animation => animation === value);
}

export function isWidgetAnimationSpeed(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 2;
}

export const MAX_WIDGET_LETTER_COLORS = 512;
const letterColor = /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i;

export function normalizeWidgetLetterColors(value: unknown): (string | null)[] | undefined {
  if (!Array.isArray(value) || value.length > MAX_WIDGET_LETTER_COLORS) return undefined;
  const colors: (string | null)[] = [];
  for (const entry of value) {
    if (entry === null) {
      colors.push(null);
      continue;
    }
    if (typeof entry !== 'string' || (entry.length !== 7 && entry.length !== 9) || !letterColor.test(entry)) return undefined;
    const hex = entry.toLowerCase();
    colors.push(hex.length === 9 && hex.endsWith('ff') ? hex.slice(0, 7) : hex);
  }
  return colors;
}

export type Capability = 'song.title' | 'song.artist' | 'song.charter' | 'song.instrument' | 'song.difficulty' | 'gameplay.timing' | 'gameplay.combo' | 'gameplay.fc' | 'gameplay.progress' | 'gameplay.comparison' | 'session.goal' | 'session.history';
export interface WidgetStyle {
  entranceAnimation?: WidgetEntranceAnimation;
  animationLoop?: boolean;
  animationSpeed?: number;
  colorMode?: 'theme' | 'custom';
  useSourceColors?: boolean;
  color?: string;
  letterColors?: (string | null)[];
  fontSize?: number;
  fontWeight?: number;
  backgroundColor?: string;
  borderColor?: string;
  glow?: { enabled: boolean; color: string; blur: number };
  gradient?: { enabled: boolean; from: string; to: string; angle: number };
}
export interface WidgetInstance {
  id: string;
  type: string;
  enabled: boolean;
  /** Shared by game and stream; only geometry editing is blocked. */
  locked?: boolean;
  position: { x: number; y: number };
  size: { width: number; height: number };
  visibility: { game: boolean; stream: boolean };
  gameplayVisibility?: GameplayState[];
  style: WidgetStyle;
  config: Record<string, unknown>;
}
export interface WidgetDefinition {
  type: string;
  version: number;
  displayName: string;
  category: 'song' | 'gameplay' | 'requests' | 'downloads' | 'stream' | 'system';
  defaultSize: { width: number; height: number };
  defaultConfig: Record<string, unknown>;
  requiredCapabilities?: Capability[];
}
export interface WidgetEngineState { instances: WidgetInstance[]; }
