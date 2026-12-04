import type { WidgetDefinition } from '../../../core/types/Widget.js';
import type { WidgetComponent } from '../../engine/WidgetRegistry.js';
import { selectLocalizedInstrument, songTextContent } from '../../engine/WidgetSelectors.js';

export const instrumentDefinition: WidgetDefinition = {
  type: 'song.instrument', version: 1, displayName: 'Instrument', category: 'song',
  defaultSize: { width: 110, height: 28 }, defaultConfig: {}, requiredCapabilities: ['song.instrument']
};

export const InstrumentWidget: WidgetComponent = state => songTextContent(state, 'instrument', selectLocalizedInstrument(state));
