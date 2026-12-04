'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ELEMENT_KEYS, createTheme, validateTheme, mergeTheme, validateAssets, validateAssetReferences,
  checkReadability, simulateColor, changedPaths, resetThemeOption, supports } = require('../companion/game-editor-model.cjs');
const { validateImport, validateController, validateGameEditorCommand } = require('../companion/game-editor-service.cjs');

test('stored theme bases retain complete typed element values and independent transparency', () => {
  for (const preset of ['classic-3d', 'neon-rgb', 'minimal']) assert.deepEqual(validateTheme(createTheme(preset)), createTheme(preset));
  assert.equal(createTheme().elements.highway.color, '#191f29');
  const draft = mergeTheme(createTheme(), { elements: { text: { opacity: .9, contentOpacity: 1, backgroundOpacity: .3 } } });
  assert.equal(draft.elements.text.opacity, .9);
  assert.equal(draft.elements.text.contentOpacity, 1);
  assert.equal(draft.elements.text.backgroundOpacity, .3);
  for (const value of [-1, 4, NaN, Infinity, '0.5']) assert.throws(() => mergeTheme(draft, { elements: { note: { opacity: value } } }));
  assert.throws(() => mergeTheme(draft, { elements: { invented: {} } }));
});

test('imported animation and model selections return to native defaults while manual appearance is retained', () => {
  const neutral = createTheme();
  const modelId = 'a'.repeat(64), imageId = 'b'.repeat(64);
  const legacy = {
    ...createTheme('neon-rgb'), preset: 'slate-stage', flameAnimation: 'wave', sparkAnimation: 'ribbon',
    sustainAnimation: 'shimmer', flameShape: 'particle', sparkShape: 'diamond', flameModel: 'plasma',
    sparkModel: 'bolts', sustainModel: 'chain', noteModel: 'tile', visualModels: { highway: 'slate', fret: 'ring', lightning: 'shockwave' },
    animationSpeed: 135, animationTuning: { flame: { speed: 124, intensity: 62 } }, animationSizes: { lightning: 200 },
    effects: { bloom: 1, particles: 0, shake: 1, trail: 1, beatPulse: 1 },
    events: { starPower: { enabled: true, effect: 'pulse', durationMs: 700, intensity: .6, color: '#00dfff' } },
    starPowerMeterColor: '#44ffaa', lightningColor: '#3344ee', accessibility: { colorVision: 'protanopia', reduceMotion: true }
  };
  Object.assign(legacy.elements.note, { shape: 'round', depth: .9, roundness: 1, scale: 1.3, assetId: modelId });
  legacy.elements.highway.assetId = imageId;
  const assets = [{ id: modelId, name: 'Old shape', kind: 'model', size: 300, extension: '.obj' },
    { id: imageId, name: 'Highway', kind: 'image', size: 500, extension: '.png' }];
  const { theme } = validateImport({ format: 'chartshub.game-visual-profile', version: 1, name: 'Imported profile', theme: legacy, assets });
  assert.equal(theme.preset, 'classic-3d');
  for (const key of ['flameAnimation', 'sparkAnimation', 'sustainAnimation', 'flameModel', 'sparkModel', 'sustainModel', 'noteModel', 'visualModels',
    'effects', 'events', 'animationSpeed', 'animationTuning', 'animationSizes']) assert.deepEqual(theme[key], neutral[key], key);
  for (const key of ['shape', 'depth', 'roundness']) assert.equal(theme.elements.note[key], neutral.elements.note[key], key);
  assert.equal(theme.elements.note.assetId, null);
  assert.equal(theme.elements.highway.assetId, imageId);
  assert.equal(theme.elements.note.scale, 1.3);
  assert.deepEqual(theme.elements.note.laneColors, legacy.elements.note.laneColors);
  assert.equal(theme.starPowerMeterColor, '#44ffaa');
  assert.equal(theme.lightningColor, '#3344ee');
  assert.deepEqual(theme.accessibility, { colorVision: 'protanopia', reduceMotion: false });
  assert.equal(legacy.noteModel, 'tile');
  assert.equal(legacy.elements.note.assetId, modelId, 'reading leaves the original profile intact');
});

test('HUD and highway controls merge, reset and upgrade profiles independently', () => {
  const defaults = createTheme(), previous = structuredClone(defaults);
  delete previous.hudLayout;
  delete previous.highwayLines;
  assert.deepEqual(validateTheme(previous), defaults);
  assert.deepEqual(changedPaths(defaults, previous), []);
  const first = mergeTheme(previous, {
    hudLayout: { score: { x: -18, y: 14, scale: 130 }, stars: { visible: false } },
    highwayLines: { strike: { opacity: 0, thickness: 175 }, measureMarkers: { opacity: 70 } }
  });
  const second = mergeTheme(first, { hudLayout: { score: { x: 20 } }, highwayLines: { strike: { opacity: 55 } } });
  assert.deepEqual(second.hudLayout.score, { visible: true, x: 20, y: 14, scale: 130, color: null });
  assert.deepEqual(second.hudLayout.combo, defaults.hudLayout.combo);
  assert.equal(second.hudLayout.stars.visible, false);
  assert.deepEqual(second.highwayLines.strike, { thickness: 175, opacity: 55 });
  assert.deepEqual(changedPaths(second, defaults), ['hudLayout.score.x', 'hudLayout.score.y', 'hudLayout.score.scale',
    'hudLayout.stars.visible', 'highwayLines.strike.thickness', 'highwayLines.strike.opacity', 'highwayLines.measureMarkers.opacity']);
  assert.deepEqual(resetThemeOption(second, 'hudLayout.score.x').hudLayout.score, { visible: true, x: 0, y: 14, scale: 130, color: null });
  assert.equal(resetThemeOption(second, 'highwayLines.strike.opacity').highwayLines.strike.opacity, 100);
  const screenEdges = mergeTheme(second, { hudLayout: { score: { x: -100, y: 100 }, combo: { x: 100, y: -100 } } });
  assert.deepEqual(validateTheme(screenEdges).hudLayout.score, { visible: true, x: -100, y: 100, scale: 130, color: null });
  assert.deepEqual(validateTheme(screenEdges).hudLayout.combo, { visible: true, x: 100, y: -100, scale: 100, color: null });
  assert.equal(resetThemeOption(screenEdges, 'hudLayout.score.x').hudLayout.score.x, 0);
  for (const axis of ['x', 'y']) {
    for (const invalid of [-101, 101]) assert.throws(() => mergeTheme(second, { hudLayout: { score: { [axis]: invalid } } }));
  }
  assert.throws(() => mergeTheme(second, { hudLayout: { leader: { visible: false } } }));
  assert.throws(() => mergeTheme(second, { highwayLines: { strike: { thickness: 28.5 } } }));
  assert.throws(() => mergeTheme(second, { highwayLines: { strike: { opacity: -1 } } }));
});

test('the fifth HUD role and per-element colors migrate, edit and reset independently', () => {
  const original = mergeTheme(createTheme(), { hudLayout: { score: { x: -100, y: 22, scale: 125 }, stars: { visible: false } } });
  const legacy = structuredClone(original);
  delete legacy.hudLayout.songProgress;
  for (const group of Object.values(legacy.hudLayout)) delete group.color;
  assert.deepEqual(validateTheme(legacy), original);
  assert.deepEqual(changedPaths(original, legacy), []);
  assert.deepEqual(resetThemeOption(legacy, 'hudLayout.songProgress.color'), original);
  const colors = { score: '#E65926', combo: '#366DA8', stars: '#FFFEE0', starPowerMeter: '#4DDBA3', songProgress: '#B67FFC' };
  const tinted = mergeTheme(legacy, { hudLayout: Object.fromEntries(Object.entries(colors).map(([key, color]) => [key, { color }])) });
  for (const [key, color] of Object.entries(colors)) {
    assert.deepEqual(tinted.hudLayout[key], { ...original.hudLayout[key], color: color.toLowerCase() });
    assert.equal(resetThemeOption(tinted, 'hudLayout.' + key + '.color').hudLayout[key].color, null);
  }
  assert.deepEqual(changedPaths(tinted, legacy), Object.keys(colors).map(key => 'hudLayout.' + key + '.color'));
  const placed = mergeTheme(tinted, { hudLayout: { songProgress: { x: 100, y: -16, scale: 132, visible: false } } });
  assert.deepEqual(resetThemeOption(placed, 'hudLayout.songProgress.color').hudLayout.songProgress,
    { ...original.hudLayout.songProgress, visible: false, x: 100, y: -16, scale: 132, color: null });
  assert.deepEqual(placed.hudLayout.score, tinted.hudLayout.score);
  assert.throws(() => mergeTheme(placed, { hudLayout: { songProgress: { color: '#abc' } } }));
  assert.throws(() => mergeTheme(placed, { highwayLines: { strike: { color: '#123456' } } }));
});

test('progress and number colors override only their own parts of the stars', () => {
  const base = mergeTheme(createTheme(), { hudLayout: { stars: { color: '#123abc', x: -25 } } });
  const old = structuredClone(base);
  delete old.hudLayout.stars.progressColor;
  delete old.hudLayout.stars.numberColor;
  assert.deepEqual(validateTheme(old), base);
  assert.deepEqual(changedPaths(base, old), []);
  const custom = mergeTheme(old, { hudLayout: { stars: { progressColor: '#FA9934', numberColor: '#23BDE4' } } });
  assert.deepEqual(custom.hudLayout.stars, { ...base.hudLayout.stars, progressColor: '#fa9934', numberColor: '#23bde4' });
  assert.deepEqual(changedPaths(custom, old), ['hudLayout.stars.progressColor', 'hudLayout.stars.numberColor']);
  assert.deepEqual(resetThemeOption(custom, 'hudLayout.stars.progressColor').hudLayout.stars,
    { ...custom.hudLayout.stars, progressColor: null });
  assert.deepEqual(resetThemeOption(custom, 'hudLayout.stars.numberColor').hudLayout.stars,
    { ...custom.hudLayout.stars, numberColor: null });
  assert.throws(() => mergeTheme(custom, { hudLayout: { stars: { progressColor: '#abc' } } }));
  assert.throws(() => mergeTheme(custom, { hudLayout: { stars: { numberColor: 25 } } }));
  assert.throws(() => mergeTheme(custom, { hudLayout: { combo: { progressColor: '#abcdef' } } }));
  assert.throws(() => resetThemeOption(custom, 'hudLayout.songProgress.numberColor'));
});

test('retired animation and model fields cannot be edited or reset', () => {
  const theme = createTheme();
  for (const patch of [{ flameAnimation: 'wave' }, { sparkAnimation: 'pulse' }, { sustainAnimation: 'pulse' }, { noteModel: 'gem' },
    { visualModels: { lightning: 'arc' } }, { animationSpeed: 110 }, { animationTuning: { spark: { speed: 120 } } },
    { animationSizes: { flame: 140 } }, { effects: { shake: 1 } }, { events: { combo: { enabled: true } } },
    { elements: { note: { shape: 'round' } } }, { elements: { fret: { depth: .8 } } }, { accessibility: { reduceMotion: true } }])
    assert.throws(() => mergeTheme(theme, patch));
  for (const path of ['flameAnimation', 'noteModel', 'visualModels.lightning', 'animationSpeed', 'animationSizes.flame',
    'animationTuning.spark.speed', 'events.starPower.enabled', 'effects.particles', 'elements.note.roundness', 'accessibility.reduceMotion'])
    assert.throws(() => resetThemeOption(theme, path));
});

test('flame colors migrate and can be edited or restored one lane at a time', () => {
  const legacy = createTheme('neon-rgb');
  delete legacy.flameColors;
  const original = validateTheme(legacy);
  assert.deepEqual(original.flameColors, { mode: 'original', green: null, red: null, yellow: null, blue: null, orange: null });
  const green = mergeTheme(legacy, { flameColors: { green: '#FFFFFF' } });
  const two = mergeTheme(green, { flameColors: { red: '#cc1133' } });
  assert.deepEqual(two.flameColors, { ...original.flameColors, mode: 'custom', green: '#ffffff', red: '#cc1133' });
  assert.deepEqual(two.elements, legacy.elements, 'flame colors must not change notes or fret palettes');
  const resetGreen = mergeTheme(two, { flameColors: { green: null } });
  assert.deepEqual(changedPaths(resetGreen, original), ['flameColors.mode', 'flameColors.red']);
  const paused = mergeTheme(resetGreen, { flameColors: { mode: 'original' } });
  assert.deepEqual(changedPaths(paused, original), []);
  assert.equal(mergeTheme(paused, { flameColors: { mode: 'custom' } }).flameColors.red, '#cc1133');
  assert.throws(() => mergeTheme(two, { flameColors: { open: '#aabbcc' } }));
  assert.throws(() => mergeTheme(two, { flameColors: { green: '#00ff00ff' } }));
  assert.throws(() => validateTheme({ ...two, flameColors: { mode: 'custom', green: '#aabbcc' } }));
  assert.throws(() => validateTheme({ ...two, flameColors: null }));
});

test('the five Star Power colors migrate, export and reset independently', () => {
  const base = mergeTheme(createTheme(), { lightningColor: '#336699' });
  const edits = {
    starPowerColor: '#FF55AA', starPowerMeterColor: '#22BBCC', starPowerNoteColor: '#55CC77', starPowerSustainColor: '#4488FF'
  };
  const legacy = structuredClone(base);
  for (const field of Object.keys(edits)) delete legacy[field];
  assert.deepEqual(validateTheme(legacy), base);
  const existing = mergeTheme(legacy, { starPowerColor: edits.starPowerColor });
  delete existing.starPowerMeterColor;
  delete existing.starPowerNoteColor;
  delete existing.starPowerSustainColor;
  assert.deepEqual(validateTheme(existing), { ...base, starPowerColor: '#ff55aa' });
  const themed = mergeTheme(base, edits);
  assert.deepEqual(changedPaths(themed, base), Object.keys(edits));
  for (const [field, selection] of Object.entries(edits)) {
    assert.equal(base[field], null);
    assert.equal(themed[field], selection.toLowerCase());
    assert.deepEqual(resetThemeOption(themed, field), { ...themed, [field]: null });
    assert.equal(resetThemeOption(themed, 'lightningColor')[field], selection.toLowerCase());
    for (const invalid of ['#f5a', '#ff55aaff', 'red', 0]) assert.throws(() => mergeTheme(themed, { [field]: invalid }));
  }
  assert.deepEqual(resetThemeOption(themed, 'lightningColor'), { ...themed, lightningColor: null });
  const exported = { format: 'chartshub.game-visual-profile', version: 1, name: 'Star Power', theme: themed, assets: [] };
  assert.deepEqual(validateImport(JSON.stringify(exported)).theme, themed);
});

test('active Star Power palettes migrate with a common color and independently resettable overrides', () => {
  const groups = ['all', 'flame', 'spark', 'sustain', 'lightning', 'glow', 'meter', 'note', 'fret', 'highway', 'hud'];
  const base = mergeTheme(createTheme(), { starPowerSustainColor: '#4488ff' });
  const legacy = structuredClone(base);
  delete legacy.starPowerActiveColors;
  assert.deepEqual(validateTheme(legacy).starPowerActiveColors, Object.fromEntries(groups.map(group => [group, null])));
  assert.deepEqual(resetThemeOption(legacy, 'starPowerActiveColors.all'), base);
  assert.deepEqual(changedPaths(base, legacy), []);
  const colored = mergeTheme(legacy, { starPowerActiveColors: { all: '#FF22AA', flame: '#EE4433', sustain: '#22AA88' } });
  assert.deepEqual(changedPaths(colored, base), ['starPowerActiveColors.all', 'starPowerActiveColors.flame', 'starPowerActiveColors.sustain']);
  assert.equal(colored.starPowerActiveColors.all, '#ff22aa');
  assert.equal(colored.starPowerActiveColors.spark, null);
  const changed = mergeTheme(colored, { starPowerActiveColors: { glow: '#FFC144', note: '#eedd32', fret: '#4555cc', hud: '#44dd22' } });
  assert.equal(changed.starPowerActiveColors.flame, '#ee4433');
  assert.equal(changed.starPowerSustainColor, '#4488ff');
  assert.deepEqual(resetThemeOption(changed, 'starPowerActiveColors.all').starPowerActiveColors,
    { ...changed.starPowerActiveColors, all: null });
  assert.deepEqual(resetThemeOption(changed, 'starPowerActiveColors.flame').starPowerActiveColors,
    { ...changed.starPowerActiveColors, flame: null });
  const profile = { format: 'chartshub.game-visual-profile', version: 1, name: 'Active Star Power', theme: changed, assets: [] };
  assert.deepEqual(validateImport(JSON.stringify(profile)).theme, changed);
  for (const input of [null, [], { fake: '#445566' }, { all: '#aabbccdd' }, { hud: 3 }])
    assert.throws(() => mergeTheme(base, { starPowerActiveColors: input }));
  assert.throws(() => resetThemeOption(base, 'starPowerActiveColors.original'));
});

test('the main menu logo has independent original defaults and legacy themes gain only new categories', () => {
  assert.equal(ELEMENT_KEYS.length, 10);
  assert.ok(ELEMENT_KEYS.includes('logo'));
  for (const preset of ['classic-3d', 'neon-rgb', 'minimal']) {
    const original = createTheme(preset), legacy = structuredClone(original);
    const logo = original.elements.logo;
    assert.equal(logo.color, '#ffffff');
    assert.equal(logo.colorMode, 'original');
    assert.deepEqual([logo.x, logo.y, logo.width, logo.height], [.3, .15, .4, .4]);
    delete legacy.elements.logo;
    assert.deepEqual(validateTheme(legacy), original, 'missing only the new logo is a supported old document');
    assert.equal(Object.hasOwn(legacy.elements, 'logo'), false, 'migration does not mutate the source theme');
    const imported = validateImport({ format: 'chartshub.game-visual-profile', version: 1, name: 'Old theme', theme: legacy, assets: [] });
    assert.deepEqual(imported.theme.elements.logo, logo);
    const tinted = mergeTheme(original, { elements: { logo: { color: '#ff9900', opacity: .75 } } });
    assert.equal(tinted.elements.logo.colorMode, 'custom');
    for (const category of ['menu', 'text', 'background']) assert.deepEqual(tinted.elements[category], original.elements[category]);
    for (const category of ELEMENT_KEYS.filter(key => !['logo', 'section'].includes(key))) {
      const missing = structuredClone(legacy); delete missing.elements[category];
      assert.throws(() => validateTheme(missing), 'an existing category remains required: ' + category);
    }
    const malformed = structuredClone(original); malformed.elements.logo = null;
    assert.throws(() => validateTheme(malformed), 'an explicitly invalid logo is not treated as a missing legacy default');
  }
});

test('section header colors are independent and eight- or nine-category themes migrate without losing existing settings', () => {
  assert.ok(ELEMENT_KEYS.includes('section'));
  for (const preset of ['classic-3d', 'neon-rgb', 'minimal']) {
    const original = createTheme(preset);
    assert.equal(original.elements.section.color, '#ffffff');
    assert.equal(original.elements.section.colorMode, 'original');
    const header = mergeTheme(original, { elements: { section: { color: '#dd6600' } } });
    assert.equal(header.elements.section.colorMode, 'custom');
    for (const category of ['text', 'menu', 'logo', 'background']) assert.deepEqual(header.elements[category], original.elements[category]);
    const nine = structuredClone(header); delete nine.elements.section;
    nine.elements.logo.color = '#ffaa00'; nine.elements.logo.colorMode = 'custom';
    const migratedNine = validateTheme(nine);
    assert.deepEqual(migratedNine.elements.logo, nine.elements.logo);
    assert.deepEqual(migratedNine.elements.section, original.elements.section);
    const eight = structuredClone(nine); delete eight.elements.logo;
    const migratedEight = validateTheme(eight);
    assert.deepEqual(migratedEight.elements.logo, original.elements.logo);
    assert.deepEqual(migratedEight.elements.section, original.elements.section);
    for (const category of ELEMENT_KEYS.filter(key => !['logo', 'section'].includes(key))) assert.deepEqual(migratedEight.elements[category], eight.elements[category]);
    const malformed = structuredClone(original); malformed.elements.section = null;
    assert.throws(() => validateTheme(malformed), 'an explicitly malformed section cannot be silently replaced');
  }
});

test('saved theme bases retain their supported colors, size and transparency', () => {
  const classic = createTheme(), neon = createTheme('neon-rgb'), minimal = createTheme('minimal');
  for (const key of ['note', 'fret', 'drum']) {
    assert.deepEqual(neon.elements[key].laneColors, ['#4bff81', '#ff347a', '#ffff54', '#3edaff', '#ff8c2a', '#cc6bff']);
    assert.notDeepEqual(neon.elements[key].laneColors, classic.elements[key].laneColors);
    assert.equal(minimal.elements[key].scale, .88);
    assert.ok(minimal.elements[key].scale < classic.elements[key].scale);
  }
  assert.equal(neon.elements.fret.scale, 1.08);
  assert.equal(neon.elements.drum.scale, 1.08);
  assert.equal(minimal.elements.hud.scale, .9);
  assert.equal(minimal.elements.highway.opacity, .72);
  assert.equal(createTheme('neon-rgb').elements.note.laneColors === neon.elements.note.laneColors, false);
});

test('original colors are explicit, custom white is selectable and legacy colors migrate without changing their intent', () => {
  const original = createTheme();
  for (const element of Object.values(original.elements)) assert.equal(element.colorMode, 'original');
  const custom = mergeTheme(original, { elements: { text: { color: '#ffffff' } } });
  assert.equal(custom.elements.text.colorMode, 'custom', 'white selected explicitly overrides original rich colors');
  assert.ok(changedPaths(custom).includes('elements.text.colorMode'));
  const native = mergeTheme(custom, { elements: { text: { colorMode: 'original', color: '#ff0000' } } });
  assert.equal(native.elements.text.colorMode, 'original', 'an explicit original mode wins over a supplied fallback color');
  const palette = mergeTheme(original, { elements: { fret: { laneColors: ['#ffffff', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#00ffff'] } } });
  assert.equal(palette.elements.fret.colorMode, 'custom');
  const legacy = structuredClone(original);
  for (const element of Object.values(legacy.elements)) delete element.colorMode;
  legacy.elements.text.color = '#FF0000';
  const migrated = validateTheme(legacy);
  assert.equal(migrated.elements.text.colorMode, 'custom');
  assert.equal(migrated.elements.text.color, '#ff0000');
  assert.equal(migrated.elements.hud.colorMode, 'original');
  assert.equal(migrated.elements.highway.colorMode, 'custom');
  assert.equal(Object.hasOwn(legacy.elements.text, 'colorMode'), false, 'migration does not mutate the imported document');
  assert.throws(() => mergeTheme(original, { elements: { text: { colorMode: 'surprise' } } }));
  const incomplete = structuredClone(legacy); delete incomplete.elements.text.fontSize;
  assert.throws(() => validateTheme(incomplete), 'only the new mode is optional in legacy documents');
  const imported = validateImport({ format: 'chartshub.game-visual-profile', version: 1, name: 'Legacy', theme: legacy, assets: [] });
  assert.deepEqual(imported.theme, migrated);
});

test('imported themes accept bounded asset references without file paths, URLs or script fields', () => {
  const id = 'a'.repeat(64), asset = { id, name: 'Texture', kind: 'image', extension: '.png', size: 50 };
  const theme = mergeTheme(createTheme(), { elements: { highway: { assetId: id } } });
  const exported = { format: 'chartshub.game-visual-profile', version: 1, name: 'Test', theme, assets: [asset] };
  assert.equal(validateImport(JSON.stringify(exported)).assets[0].id, id);
  assert.throws(() => validateAssetReferences(theme, []));
  assert.throws(() => validateAssets([{ ...asset, path: 'C:\\private.png' }]));
  assert.throws(() => validateImport({ ...exported, version: 2 }));
  assert.throws(() => mergeTheme(theme, { elements: { note: { assetId: 'https://example.invalid/a.png' } } }));
  assert.throws(() => validateImport({ ...exported, execute: 'bad' }));
});

test('readability warnings detect actual overlaps and simulation has independent color transforms', () => {
  const theme = mergeTheme(createTheme(), { elements: { text: { x: .78, y: .5, color: '#111111', backgroundColor: '#111111', backgroundOpacity: 1, fontSize: 8 } } });
  const warnings = checkReadability(theme).warnings;
  assert.ok(warnings.some(item => item.type === 'contrast' && item.element === 'text'));
  assert.ok(warnings.some(item => item.type === 'overlap'));
  assert.ok(warnings.some(item => item.type === 'small-text'));
  assert.equal(simulateColor('#123456', 'none'), '#123456');
  assert.notEqual(simulateColor('#ff0000', 'protanopia'), '#ff0000');
  assert.notEqual(simulateColor('#ff0000', 'deuteranopia'), simulateColor('#ff0000', 'protanopia'));
});

test('native capability matching uses explicit bounded paths and command/controller input is checked', () => {
  const paths = changedPaths(mergeTheme(createTheme(), { elements: { note: { scale: 1.5 } } }));
  assert.deepEqual(paths, ['elements.note.scale']);
  assert.equal(supports(['elements.note.*'], paths[0]), true);
  assert.equal(supports(['elements.fret.scale'], paths[0]), false);
  assert.equal(supports(['events.combo'], 'events.combo.enabled'), true);
  assert.equal(supports(['events.combo'], 'events.combination.enabled'), false);
  assert.equal(validateGameEditorCommand('gameEditor.edit', { element: 'note', property: 'scale', value: 1.5 }), true);
  assert.equal(validateGameEditorCommand('gameEditor.runCode', {}), false);
  const { validateBindings } = require('../companion/game-editor-model.cjs');
  for (const shortcut of ['F10', 'Ctrl+F10']) assert.throws(() => validateBindings([{ action: 'togglePanel', shortcut }]), /F10 est réservé au panneau du jeu/);
  assert.deepEqual(validateController({ enabled: false, bindings: [] }), { enabled: false, bindings: [] });
  assert.throws(() => validateController({ enabled: true, bindings: [{ action: 'apply', buttons: [20] }] }));
  assert.throws(() => validateController({ enabled: true, bindings: [{ action: 'apply', buttons: [1, 2] }, { action: 'undo', buttons: [2, 1] }] }));
});
