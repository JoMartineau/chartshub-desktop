export const MAX_LYRICS_SYNC_OFFSET_MS = 2000;

export interface LyricsConfig {
  showNextLine: boolean;
  progressIndicator: 'line' | 'ball' | 'none';
  syncOffsetMs?: number;
}

export function validateLyricsConfig(value: unknown): LyricsConfig {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => key !== 'showNextLine' && key !== 'progressIndicator' && key !== 'syncOffsetMs')
    || ('showNextLine' in value && typeof value.showNextLine !== 'boolean')) throw Error('Configuration des paroles invalide.');
  const progressIndicator = 'progressIndicator' in value ? value.progressIndicator : 'line';
  if (progressIndicator !== 'line' && progressIndicator !== 'ball' && progressIndicator !== 'none') {
    throw Error('Indicateur de progression des paroles invalide.');
  }
  const config: LyricsConfig = { showNextLine: 'showNextLine' in value && value.showNextLine === true, progressIndicator };
  if ('syncOffsetMs' in value) {
    const offset = value.syncOffsetMs;
    if (typeof offset !== 'number' || !Number.isInteger(offset) || Math.abs(offset) > MAX_LYRICS_SYNC_OFFSET_MS) {
      throw Error('Décalage des paroles invalide.');
    }
    config.syncOffsetMs = offset;
  }
  return config;
}
