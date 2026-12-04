import type { WidgetDefinition, WidgetInstance } from '../../../core/types/Widget.js';
import type { SettingsDocument } from '../../../storage/SettingsRepository.js';
import { createDefaultStream } from '../../../overlay/stream/StreamConfig.js';
import type { WidgetComponent } from '../../engine/WidgetRegistry.js';

const id = 'song-artwork';
export const artworkDefinition: WidgetDefinition = {
  type: 'song.artwork',
  version: 1,
  displayName: 'Pochette d’album',
  category: 'song',
  defaultSize: { width: 112, height: 112 },
  defaultConfig: {},
  requiredCapabilities: [],
};

export const ArtworkWidget: WidgetComponent = state => state.artworkKey
  ? { text: '', artworkKey: state.artworkKey }
  : null;

export function ensureArtworkDocument(document: SettingsDocument): SettingsDocument {
  if (document.widgets.length >= 100 || document.widgets.some(widget => widget.id === id || widget.type === artworkDefinition.type)) return document;
  const widget: WidgetInstance = {
    id,
    type: artworkDefinition.type,
    enabled: false,
    position: { x: 1136, y: 576 },
    size: { ...artworkDefinition.defaultSize },
    visibility: { game: true, stream: false },
    gameplayVisibility: ['playing', 'paused'],
    style: {},
    config: {},
  };
  const [layout] = createDefaultStream([widget]).layout;
  return {
    ...document,
    widgets: [...document.widgets, widget],
    stream: { ...document.stream, layout: [...document.stream.layout, layout!] },
  };
}
