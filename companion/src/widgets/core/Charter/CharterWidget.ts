import type { WidgetDefinition } from '../../../core/types/Widget.js';
import type { WidgetComponent } from '../../engine/WidgetRegistry.js';
import { selectCharter, songTextContent } from '../../engine/WidgetSelectors.js';

export const charterDefinition: WidgetDefinition = {
  type: 'song.charter', version: 1, displayName: 'Charter', category: 'song',
  defaultSize: { width: 720, height: 28 }, defaultConfig: {}, requiredCapabilities: ['song.charter']
};

export const CharterWidget: WidgetComponent = state => songTextContent(state, 'charter', selectCharter(state));
