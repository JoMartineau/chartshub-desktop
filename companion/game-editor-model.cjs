'use strict';

const VERSION = 1;
const ELEMENT_KEYS = Object.freeze(['note', 'fret', 'highway', 'drum', 'hud', 'text', 'menu', 'background', 'logo', 'section']);
const EVENT_KEYS = Object.freeze(['combo', 'miss', 'starPower']);
const STAR_POWER_COLOR_FIELDS = Object.freeze([
  'lightningColor', 'starPowerColor', 'starPowerMeterColor', 'starPowerNoteColor', 'starPowerSustainColor'
]);
const STAR_POWER_ACTIVE_COLOR_FIELDS = Object.freeze([
  'all', 'flame', 'spark', 'sustain', 'lightning', 'glow', 'meter', 'note', 'fret', 'highway', 'hud'
]);
const DEFAULT_STAR_POWER_ACTIVE_COLORS = Object.freeze(
  Object.fromEntries(STAR_POWER_ACTIVE_COLOR_FIELDS.map(field => [field, null]))
);
const FLAME_LANES = Object.freeze(['green', 'red', 'yellow', 'blue', 'orange']);
const FLAME_FIELDS = Object.freeze(['mode', ...FLAME_LANES]);
const MODEL_FIELDS = ['flameModel', 'sparkModel', 'noteModel', 'sustainModel'];
const ELEMENT_MODEL_FIELDS = ['fret', 'drum', 'highway', 'hud', 'text', 'menu', 'background', 'logo', 'section', 'lightning'];
const DEFAULT_ELEMENT_MODELS = Object.freeze(Object.fromEntries(ELEMENT_MODEL_FIELDS.map(field => [field, 'original'])));
const DEFAULT_ANIMATION_SPEED = 70;
const ANIMATION_TUNING_GROUPS = Object.freeze(['flame', 'spark', 'sustain']);
const ANIMATION_SIZE_GROUPS = Object.freeze(['flame', 'spark', 'sustain', 'lightning', 'reaction']);
const DEFAULT_ANIMATION_SIZES = Object.freeze(Object.fromEntries(ANIMATION_SIZE_GROUPS.map(group => [group, 100])));
const ORIGINAL_EFFECTS = Object.freeze({ bloom: 0, particles: 1, trail: 0, shake: 0, beatPulse: 0 });
const LEGACY_THEME_FIELDS = ['effects', 'flameAnimation', 'flameShape', 'sparkAnimation', 'sparkShape', 'sustainAnimation',
  ...MODEL_FIELDS, 'visualModels', 'animationSpeed', 'animationTuning', 'animationSizes', 'events'];
const LEGACY_ELEMENT_FIELDS = ['shape', 'depth', 'roundness'];
// Retain the base identifiers used by saved profiles and their individual resets.
const THEME_BASE_NAMES = Object.freeze({
  'classic-3d': 'Mon profil',
  'neon-rgb': 'Neon RGB',
  minimal: 'Minimal'
});
const LIMITS = Object.freeze({ profiles: 40, assets: 64, assignments: 200, history: 80, bytes: 2 * 1024 * 1024 });
const HASH = /^[a-f0-9]{64}$/;
const ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/;
const ACTIONS = Object.freeze(['togglePanel', 'toggleEditor', 'undo', 'redo', 'apply', 'restoreOriginal', 'nextProfile', 'previousProfile']);
const SOUND_FIELDS = Object.freeze(['enabled', 'volume', 'hit', 'miss', 'starPower']);
const ACCESSIBILITY_FIELDS = Object.freeze(['colorVision', 'reduceMotion']);
const LAYOUT_FIELDS = Object.freeze({
  hudLayout: {
    groups: ['score', 'combo', 'stars', 'starPowerMeter', 'songProgress'],
    defaults: { visible: true, x: 0, y: 0, scale: 100, color: null },
    groupDefaults: {
      stars: { progressColor: null, numberColor: null },
      songProgress: { trackColor: null, markerColor: null }
    },
    ranges: { x: [-100, 100], y: [-100, 100], scale: [50, 200] }
  },
  highwayLines: {
    groups: ['strike', 'laneSeparators', 'measureMarkers'],
    defaults: { thickness: 100, opacity: 100 },
    ranges: { thickness: [25, 250], opacity: [0, 100] }
  }
});
const LAYOUT_SECTIONS = Object.keys(LAYOUT_FIELDS);
const EXTENSIONS = Object.freeze({ image: ['.png', '.jpg', '.jpeg', '.webp'], audio: ['.wav', '.ogg', '.mp3'], font: ['.ttf', '.otf', '.woff2'], model: ['.obj', '.glb'] });
const PROPERTY_DEFINITIONS = Object.freeze({
  visible: { type: 'boolean' }, color: { type: 'color' }, colorMode: { type: 'enum', values: ['original', 'custom'] },
  secondaryColor: { type: 'color' }, backgroundColor: { type: 'color' },
  opacity: { type: 'number', min: 0, max: 1 }, contentOpacity: { type: 'number', min: 0, max: 1 }, backgroundOpacity: { type: 'number', min: 0, max: 1 },
  x: { type: 'number', min: 0, max: 1 }, y: { type: 'number', min: 0, max: 1 },
  width: { type: 'number', min: .01, max: 1 }, height: { type: 'number', min: .01, max: 1 },
  scale: { type: 'number', min: .25, max: 3 }, rotation: { type: 'number', min: -180, max: 180 },
  glow: { type: 'number', min: 0, max: 2 },
  fontSize: { type: 'number', min: 8, max: 120 }, fontFamily: { type: 'enum', values: ['original', 'sans-serif', 'monospace'] },
  assetId: { type: 'asset' }, fontAssetId: { type: 'asset' }, laneColors: { type: 'palette' }
});
const COLOR_VISION_MATRICES = Object.freeze({
  none: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protanopia: [.152286, 1.052583, -.204868, .114503, .786281, .099216, -.003882, -.048116, 1.051998],
  deuteranopia: [.367322, .860646, -.227968, .280085, .672501, .047413, -.011820, .042940, .968881],
  tritanopia: [1.255528, -.076749, -.178779, -.078411, .930809, .147602, .004733, .691367, .303900]
});
const clone = value => structuredClone(value);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const failure = (message = 'Les réglages de cet élément sont invalides.') => Object.assign(new Error(message), { code: 'GAME_EDITOR_INVALID' });
function keys(value, allowed) {
  if (!plain(value) || Object.keys(value).some(key => !allowed.includes(key))) throw failure();
}
function name(value) {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cf}]/u.test(value) || !value.trim() || value.trim().length > 60) throw failure('Le nom doit contenir entre 1 et 60 caractères.');
  return value.normalize('NFC').trim();
}
function numeric(value, low, high) {
  if (!Number.isFinite(value) || value < low || value > high) throw failure();
  return value;
}
function color(value) {
  if (typeof value !== 'string' || !/^#[a-f0-9]{6}$/i.test(value)) throw failure('Choisissez une couleur au format #RRGGBB.');
  return value.toLowerCase();
}
function assetId(value) {
  if (value !== null && (typeof value !== 'string' || !HASH.test(value))) throw failure('La ressource sélectionnée est invalide.');
  return value;
}
function validateProperty(property, value) {
  const rule = PROPERTY_DEFINITIONS[property];
  if (!rule) throw failure();
  if (rule.type === 'number') return numeric(value, rule.min, rule.max);
  if (rule.type === 'color') return color(value);
  if (rule.type === 'asset') return assetId(value);
  if (rule.type === 'boolean') { if (typeof value !== 'boolean') throw failure(); return value; }
  if (rule.type === 'enum') { if (!rule.values.includes(value)) throw failure(); return value; }
  if (!Array.isArray(value) || value.length !== 6) throw failure('La palette doit contenir six couleurs.');
  return value.map(color);
}
function flameColorDefaults() {
  return { mode: 'original', ...Object.fromEntries(FLAME_LANES.map(lane => [lane, null])) };
}
const layoutGroupDefaults = ({ defaults, groupDefaults }, group) => ({ ...defaults, ...groupDefaults?.[group] });
function mergeLayout(section, patch, base) {
  const layout = LAYOUT_FIELDS[section];
  keys(patch, layout.groups);
  return Object.fromEntries(layout.groups.map(group => {
    const defaults = layoutGroupDefaults(layout, group);
    const style = { ...defaults, ...base?.[group] };
    if (!Object.hasOwn(patch, group)) return [group, style];
    keys(patch[group], Object.keys(defaults));
    for (const [field, value] of Object.entries(patch[group])) {
      if (defaults[field] === null) {
        style[field] = value === null ? null : color(value);
        continue;
      }
      if (field === 'visible' ? typeof value !== 'boolean' : !Number.isInteger(value)) throw failure();
      style[field] = field === 'visible' ? value : numeric(value, ...layout.ranges[field]);
    }
    return [group, style];
  }));
}
function validateFlameColors(input) {
  keys(input, FLAME_FIELDS);
  if (input.mode !== 'original' && input.mode !== 'custom') throw failure();
  return { mode: input.mode, ...Object.fromEntries(FLAME_LANES.map(lane => [lane, input[lane] === null ? null : color(input[lane])])) };
}
function animationTuningDefaults() {
  return Object.fromEntries(ANIMATION_TUNING_GROUPS.map(group => [group, { speed: 0, intensity: 100 }]));
}
function elementDefaults(key) {
  const geometry = {
    note: [.37, .56, .06, .05], fret: [.35, .83, .3, .06], highway: [.32, .25, .36, .65],
    drum: [.35, .83, .3, .06], hud: [.78, .5, .18, .28], text: [.15, .05, .7, .08],
    menu: [.18, .16, .64, .68], background: [0, 0, 1, 1], logo: [.3, .15, .4, .4], section: [.15, .05, .7, .08]
  }[key];
  return {
    visible: true, color: ['hud', 'text', 'menu', 'logo', 'section'].includes(key) ? '#ffffff' : key === 'background' ? '#101827' : key === 'highway' ? '#191f29' : '#00d157', colorMode: 'original',
    secondaryColor: key === 'highway' ? '#cbd5e1' : '#ffffff', backgroundColor: '#0b1322', opacity: 1, contentOpacity: 1, backgroundOpacity: 0,
    x: geometry[0], y: geometry[1], width: geometry[2], height: geometry[3], scale: 1, rotation: 0,
    glow: 0, roundness: .4, shape: 'original', depth: .5, fontSize: key === 'text' ? 34 : 28,
    fontFamily: 'original', fontAssetId: null, assetId: null,
    laneColors: ['#00d157', '#ed3343', '#ffe350', '#428dff', '#ff9638', '#a970ff']
  };
}
function createTheme(preset = 'classic-3d', title) {
  if (typeof preset !== 'string' || !Object.hasOwn(THEME_BASE_NAMES, preset)) throw failure('Ce thème de départ est inconnu.');
  const result = {
    version: VERSION, name: title === undefined ? THEME_BASE_NAMES[preset] : name(title), preset, enabled: true,
    elements: Object.fromEntries(ELEMENT_KEYS.map(key => [key, elementDefaults(key)])),
    ...Object.fromEntries(LAYOUT_SECTIONS.map(section => [section, mergeLayout(section, {})])),
    effects: { ...ORIGINAL_EFFECTS },
    flameColors: flameColorDefaults(),
    flameAnimation: 'original',
    ...Object.fromEntries(STAR_POWER_COLOR_FIELDS.map(field => [field, null])),
    starPowerActiveColors: { ...DEFAULT_STAR_POWER_ACTIVE_COLORS },
    sparkAnimation: 'original',
    sustainAnimation: 'original',
    ...Object.fromEntries(MODEL_FIELDS.map(field => [field, 'original'])),
    visualModels: { ...DEFAULT_ELEMENT_MODELS },
    animationSpeed: DEFAULT_ANIMATION_SPEED,
    animationTuning: animationTuningDefaults(),
    animationSizes: { ...DEFAULT_ANIMATION_SIZES },
    sounds: { enabled: false, volume: .7, hit: null, miss: null, starPower: null },
    accessibility: { colorVision: 'none', reduceMotion: false },
    events: Object.fromEntries(EVENT_KEYS.map(key => [key, { enabled: false, effect: 'none', durationMs: 300, intensity: 1, color: '#ffffff' }]))
  };
  if (preset === 'neon-rgb') {
    for (const key of ['note', 'fret', 'drum']) Object.assign(result.elements[key], { glow: .65, colorMode: 'custom',
      laneColors: ['#4bff81', '#ff347a', '#ffff54', '#3edaff', '#ff8c2a', '#cc6bff'] });
    for (const key of ['fret', 'drum']) result.elements[key].scale = 1.08;
    result.elements.highway.color = '#173057';
    result.elements.background.color = '#070c1e';
    result.elements.highway.colorMode = result.elements.background.colorMode = 'custom';
  }
  if (preset === 'minimal') {
    for (const key of ['note', 'fret', 'drum']) result.elements[key].scale = .88;
    result.elements.hud.scale = .9;
    result.elements.highway.opacity = .72;
    result.elements.highway.color = '#18202b';
    result.elements.background.color = '#080c12';
    result.elements.highway.colorMode = result.elements.background.colorMode = 'custom';
  }
  return result;
}
function validateTheme(input) {
  // Retired animation and model settings are accepted on read but use native defaults.
  keys(input, ['version', 'name', 'preset', 'enabled', 'elements', 'flameColors', ...LAYOUT_SECTIONS,
    ...STAR_POWER_COLOR_FIELDS, 'starPowerActiveColors', 'sounds', 'accessibility', ...LEGACY_THEME_FIELDS]);
  const base = input.preset === 'slate-stage' ? 'classic-3d' : input.preset;
  if (input.version !== VERSION || typeof input.enabled !== 'boolean' || typeof base !== 'string'
    || !Object.hasOwn(THEME_BASE_NAMES, base)) throw failure('Version de thème non prise en charge.');
  const result = createTheme(base, name(input.name));
  result.enabled = input.enabled;
  keys(input.elements, ELEMENT_KEYS);
  for (const key of ELEMENT_KEYS) {
    if (['logo', 'section'].includes(key) && !Object.hasOwn(input.elements, key)) continue;
    const element = input.elements[key];
    const properties = Object.keys(PROPERTY_DEFINITIONS);
    keys(element, [...properties, ...LEGACY_ELEMENT_FIELDS]);
    const hasColorMode = Object.hasOwn(element, 'colorMode');
    const normalized = { ...element, colorMode: hasColorMode ? element.colorMode : color(element.color) === '#ffffff' ? 'original' : 'custom' };
    for (const property of properties) result.elements[key][property] = validateProperty(property, normalized[property]);
  }
  for (const section of LAYOUT_SECTIONS)
    if (Object.hasOwn(input, section)) result[section] = mergeLayout(section, input[section]);
  if (Object.hasOwn(input, 'flameColors')) result.flameColors = validateFlameColors(input.flameColors);
  for (const field of STAR_POWER_COLOR_FIELDS) {
    if (Object.hasOwn(input, field)) result[field] = input[field] === null ? null : color(input[field]);
  }
  if (Object.hasOwn(input, 'starPowerActiveColors')) {
    keys(input.starPowerActiveColors, STAR_POWER_ACTIVE_COLOR_FIELDS);
    for (const [field, value] of Object.entries(input.starPowerActiveColors))
      result.starPowerActiveColors[field] = value === null ? null : color(value);
  }
  keys(input.sounds, SOUND_FIELDS);
  if (typeof input.sounds.enabled !== 'boolean') throw failure();
  result.sounds = { enabled: input.sounds.enabled, volume: numeric(input.sounds.volume, 0, 1),
    ...Object.fromEntries(['hit', 'miss', 'starPower'].map(key => [key, assetId(input.sounds[key])])) };
  keys(input.accessibility, ACCESSIBILITY_FIELDS);
  if (typeof input.accessibility.colorVision !== 'string' || !Object.hasOwn(COLOR_VISION_MATRICES, input.accessibility.colorVision)) throw failure();
  result.accessibility.colorVision = input.accessibility.colorVision;
  return result;
}
function mergeTheme(theme, patch) {
  keys(patch, ['name', 'enabled', 'elements', 'flameColors', ...LAYOUT_SECTIONS, ...STAR_POWER_COLOR_FIELDS, 'starPowerActiveColors', 'sounds', 'accessibility']);
  const next = clone(theme);
  for (const [section, value] of Object.entries(patch)) {
    if (section === 'elements') {
      keys(value, ELEMENT_KEYS);
      for (const [key, part] of Object.entries(value)) {
        keys(part, Object.keys(PROPERTY_DEFINITIONS));
        const edits = !Object.hasOwn(part, 'colorMode') && (Object.hasOwn(part, 'color') || Object.hasOwn(part, 'laneColors'))
          ? { ...part, colorMode: 'custom' } : part;
        next[section][key] = { ...next[section][key], ...edits };
      }
    } else if (Object.hasOwn(LAYOUT_FIELDS, section)) {
      next[section] = mergeLayout(section, value, next[section]);
    } else if (section === 'flameColors') {
      keys(value, FLAME_FIELDS);
      const selectsCustomColor = !Object.hasOwn(value, 'mode') && FLAME_LANES.some(lane => typeof value[lane] === 'string');
      next.flameColors = { ...flameColorDefaults(), ...next.flameColors, ...value };
      if (selectsCustomColor) next.flameColors.mode = 'custom';
    } else if (section === 'accessibility') {
      keys(value, ['colorVision']);
      next.accessibility = { ...next.accessibility, ...value };
    } else if (['sounds', 'starPowerActiveColors'].includes(section)) {
      if (!plain(value)) throw failure();
      next[section] = { ...next[section], ...value };
    } else next[section] = value;
  }
  return validateTheme(next);
}

function resetOptionSegments(path) {
  if (typeof path !== 'string' || path.length > 80) return null;
  if (STAR_POWER_COLOR_FIELDS.includes(path)) return [path];
  const segments = path.split('.');
  const [category, key, field, index] = segments;
  if (category === 'elements' && ELEMENT_KEYS.includes(key) && Object.hasOwn(PROPERTY_DEFINITIONS, field)
    && (segments.length === 3 || (segments.length === 4 && field === 'laneColors' && /^[0-5]$/.test(index)))) return segments;
  if (segments.length === 3 && Object.hasOwn(LAYOUT_FIELDS, category)) {
    const layout = LAYOUT_FIELDS[category];
    return layout.groups.includes(key) && Object.hasOwn(layoutGroupDefaults(layout, key), field) ? segments : null;
  }
  if (segments.length !== 2) return null;
  const fields = { accessibility: ['colorVision'], flameColors: FLAME_FIELDS, sounds: SOUND_FIELDS,
    starPowerActiveColors: STAR_POWER_ACTIVE_COLOR_FIELDS };
  return Object.hasOwn(fields, category) && fields[category].includes(key) ? segments : null;
}
const validResetOptionPath = path => resetOptionSegments(path) !== null;

function resetThemeOption(theme, path) {
  const segments = resetOptionSegments(path);
  if (!segments) throw failure();
  const next = clone(theme), preset = createTheme(theme.preset);
  if (Object.hasOwn(LAYOUT_FIELDS, segments[0]))
    next[segments[0]] = mergeLayout(segments[0], {}, next[segments[0]]);
  if (segments[0] === 'starPowerActiveColors' && !Object.hasOwn(next, 'starPowerActiveColors'))
    next.starPowerActiveColors = { ...DEFAULT_STAR_POWER_ACTIVE_COLORS };
  const field = segments.pop();
  const parent = root => segments.reduce((value, key) => value[key], root);
  // Use the preset leaf directly so edit-time rules (such as selecting custom
  // color mode) cannot change anything outside the requested option.
  parent(next)[field] = parent(preset)[field];
  return validateTheme(next);
}
function validateAssets(input) {
  if (!Array.isArray(input) || input.length > LIMITS.assets) throw failure('La collection de ressources dépasse sa limite.');
  const seen = new Set();
  let total = 0;
  return input.map(asset => {
    keys(asset, ['id', 'name', 'kind', 'size', 'extension']);
    if (!HASH.test(asset.id) || seen.has(asset.id) || !Object.hasOwn(EXTENSIONS, asset.kind)
      || !EXTENSIONS[asset.kind].includes(asset.extension) || !Number.isSafeInteger(asset.size) || asset.size <= 0
      || asset.size > 64 * 1024 * 1024 || (total += asset.size) > 256 * 1024 * 1024) throw failure('Une ressource est invalide ou trop volumineuse.');
    seen.add(asset.id);
    return { id: asset.id, name: name(asset.name), kind: asset.kind, size: asset.size, extension: asset.extension };
  });
}
function validateAssetReferences(theme, assets) {
  const byId = new Map(assets.map(asset => [asset.id, asset]));
  for (const item of Object.values(theme.elements)) {
    if (item.assetId && !['image', 'model'].includes(byId.get(item.assetId)?.kind)) throw failure('La ressource visuelle manque dans ce profil.');
    if (item.fontAssetId && byId.get(item.fontAssetId)?.kind !== 'font') throw failure('La police manque dans ce profil.');
  }
  for (const key of ['hit', 'miss', 'starPower']) if (theme.sounds[key] && byId.get(theme.sounds[key])?.kind !== 'audio') throw failure('Un son manque dans ce profil.');
}
function validateAssignments(input, profileIds) {
  if (!Array.isArray(input) || input.length > LIMITS.assignments) throw failure('La liste des associations est invalide.');
  const ids = new Set(), scopes = new Set();
  return input.map((item, index) => {
    keys(item, ['id', 'kind', 'value', 'profileId', 'enabled']);
    const id = item.id ?? `assignment-${index + 1}`;
    if (!ID.test(id) || ids.has(id) || !profileIds.has(item.profileId) || !['chart', 'artist'].includes(item.kind) || typeof item.enabled !== 'boolean') throw failure();
    if (item.kind === 'artist' && (typeof item.value !== 'string' || !item.value.trim() || item.value.trim().length > 512 || /[\p{Cc}\p{Cf}]/u.test(item.value))) throw failure('Le nom de l’artiste est invalide.');
    const value = item.kind === 'chart' ? item.value : item.value.normalize('NFC').trim();
    if (item.kind === 'chart' && !HASH.test(value)) throw failure('Sélectionnez une chart de la bibliothèque.');
    const scope = item.kind + ':' + String(value).normalize('NFC').trim().toLocaleLowerCase('en-US');
    if (item.enabled && scopes.has(scope)) throw failure('Une seule association active est permise pour ce morceau ou artiste.');
    ids.add(id);
    if (item.enabled) scopes.add(scope);
    return { id, kind: item.kind, value, profileId: item.profileId, enabled: item.enabled };
  });
}
function validateBindings(input) {
  if (!Array.isArray(input) || input.length > ACTIONS.length) throw failure('Les raccourcis sont invalides.');
  const actions = new Set(), shortcuts = new Set();
  return input.map(binding => {
    keys(binding, ['action', 'shortcut']);
    if (typeof binding.shortcut === 'string' && binding.shortcut.split('+').at(-1) === 'F10') throw failure('F10 est réservé au panneau du jeu.');
    if (!ACTIONS.includes(binding.action) || actions.has(binding.action) || typeof binding.shortcut !== 'string'
      || !/^(?:(?:Ctrl|Alt|Shift|Meta)\+){0,4}(?:[A-Z0-9]|F(?:[1-9]|1[0-9]|2[0-4])|Space|Escape|Home|End|Delete|Insert|PageUp|PageDown|Up|Down|Left|Right)$/.test(binding.shortcut)
      || shortcuts.has(binding.shortcut)) throw failure('Chaque raccourci doit désigner une action différente.');
    const modifiers = binding.shortcut.split('+').slice(0, -1);
    if (new Set(modifiers).size !== modifiers.length) throw failure();
    actions.add(binding.action); shortcuts.add(binding.shortcut);
    return { action: binding.action, shortcut: binding.shortcut };
  });
}
const srgbToLinear = value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4;
const linearToSrgb = value => value <= .0031308 ? 12.92 * value : 1.055 * value ** (1 / 2.4) - .055;
function simulateColor(input, mode) {
  const value = color(input), matrix = COLOR_VISION_MATRICES[mode];
  if (!matrix) throw failure();
  const rgb = [1, 3, 5].map(index => srgbToLinear(parseInt(value.slice(index, index + 2), 16) / 255));
  const transformed = [0, 1, 2].map(row => Math.max(0, Math.min(1, matrix[row * 3] * rgb[0] + matrix[row * 3 + 1] * rgb[1] + matrix[row * 3 + 2] * rgb[2])));
  return '#' + transformed.map(channel => Math.round(linearToSrgb(channel) * 255).toString(16).padStart(2, '0')).join('');
}
function contrast(first, second) {
  const luminance = value => [1, 3, 5].map(index => srgbToLinear(parseInt(color(value).slice(index, index + 2), 16) / 255))
    .reduce((sum, channel, index) => sum + channel * [.2126, .7152, .0722][index], 0);
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}
function checkReadability(theme) {
  const warnings = [], items = theme.elements;
  for (const key of ['text', 'hud', 'menu']) {
    const element = items[key];
    if (!element.visible) continue;
    const background = element.backgroundOpacity >= .8 ? element.backgroundColor : items.background.color;
    const ratio = contrast(element.color, background);
    if (ratio < 4.5) warnings.push({ type: 'contrast', element: key, ratio: Math.round(ratio * 100) / 100, target: 4.5 });
    if (element.fontSize * element.scale < 18) warnings.push({ type: 'small-text', element: key });
  }
  for (const key of ELEMENT_KEYS) {
    const element = items[key];
    if (element.visible && (element.x + element.width * element.scale > 1.001 || element.y + element.height * element.scale > 1.001)) warnings.push({ type: 'outside-canvas', element: key });
  }
  const overlays = ['hud', 'text'].filter(key => items[key].visible);
  for (let i = 0; i < overlays.length; i++) for (let j = i + 1; j < overlays.length; j++) {
    const a = items[overlays[i]], b = items[overlays[j]];
    if (a.x < b.x + b.width * b.scale && b.x < a.x + a.width * a.scale && a.y < b.y + b.height * b.scale && b.y < a.y + a.height * a.scale) warnings.push({ type: 'overlap', elements: [overlays[i], overlays[j]] });
  }
  return { warnings, colorVision: theme.accessibility.colorVision,
    laneColors: items.note.laneColors.map(value => simulateColor(value, theme.accessibility.colorVision)),
    approximate: true };
}
function changedPaths(theme, baseline = createTheme()) {
  const result = [];
  const visit = (value, previous, prefix) => {
    if (plain(value)) { for (const [key, next] of Object.entries(value)) visit(next, previous?.[key], prefix ? prefix + '.' + key : key); }
    else if (JSON.stringify(value) !== JSON.stringify(previous)) result.push(prefix);
  };
  for (const section of ['elements', 'sounds', 'accessibility']) visit(theme[section], baseline[section], section);
  for (const section of LAYOUT_SECTIONS)
    visit(mergeLayout(section, {}, theme[section]), mergeLayout(section, {}, baseline[section]), section);
  if (theme.flameColors?.mode === 'custom') visit(theme.flameColors, baseline.flameColors, 'flameColors');
  for (const field of STAR_POWER_COLOR_FIELDS) visit(theme[field] ?? null, baseline[field] ?? null, field);
  visit({ ...DEFAULT_STAR_POWER_ACTIVE_COLORS, ...theme.starPowerActiveColors },
    { ...DEFAULT_STAR_POWER_ACTIVE_COLORS, ...baseline.starPowerActiveColors }, 'starPowerActiveColors');
  return result;
}
function supports(capabilities, property) {
  return capabilities.includes('*') || capabilities.includes(property)
    || capabilities.some(capability => property.startsWith(capability + '.')
      || capability.endsWith('.*') && property.startsWith(capability.slice(0, -1)));
}

module.exports = { VERSION, ELEMENT_KEYS, ACTIONS, LIMITS, HASH, ID, PROPERTY_DEFINITIONS,
  COLOR_VISION_MATRICES, createTheme, validateTheme, mergeTheme, validateProperty, validateAssets, validateAssetReferences,
  validateAssignments, validateBindings, checkReadability, simulateColor, contrast, changedPaths, supports, name, plain, keys, failure,
  resetThemeOption, validResetOptionPath };
