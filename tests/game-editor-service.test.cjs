'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { createGameEditor } = require('../companion/game-editor-service.cjs');

async function fixture(t, options = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'chartshub-game-editor-'));
  const editor = createGameEditor({ dataDirectory: directory, ...options });
  await editor.load();
  t.after(async () => { await editor.dispose(); await fs.rm(directory, { recursive: true, force: true }); });
  const send = (action, payload) => editor.command('gameEditor.' + action, payload);
  return { directory, editor, send };
}

test('draft edits undo redo persist profiles and clone/import without losing unrelated elements', async t => {
  const { editor, send, directory } = await fixture(t);
  assert.equal((await send('edit', { element: 'note', property: 'scale', value: 1.5 })).ok, true);
  assert.equal(editor.snapshot().draft.elements.note.scale, 1.5);
  await send('undo');
  assert.equal(editor.snapshot().draft.elements.note.scale, 1);
  await send('redo');
  assert.equal(editor.snapshot().draft.elements.note.scale, 1.5);
  const saved = await send('saveProfile', { name: 'My theme' });
  assert.equal(saved.ok, true);
  await send('cloneProfile', { id: saved.profile, name: 'Copy' });
  const exported = await send('exportProfile');
  assert.equal(exported.document.name, 'Copy');
  const stale = await send('edit', { revision: 0, element: 'note', property: 'scale', value: 2 });
  assert.equal(stale.code, 'GAME_EDITOR_STALE');
  const second = createGameEditor({ dataDirectory: directory });
  await second.load();
  assert.equal(second.snapshot().profiles.length, 2);
  assert.equal(second.snapshot().draft.elements.note.scale, 1.5);
  await second.dispose();
});

test('stock themes are unavailable while resets on an imported profile retain its original base', async t => {
  const { editor, send, directory } = await fixture(t);
  const { createTheme } = require('../companion/game-editor-model.cjs');
  const preset = createTheme('neon-rgb');
  assert.equal(editor.snapshot().draft.name, 'Mon profil');
  assert.equal(Object.hasOwn(editor.snapshot(), 'presets'), false);
  assert.equal(editor.snapshot().commands.includes('gameEditor.selectPreset'), false);
  assert.equal((await send('selectPreset', { preset: preset.preset })).code, 'GAME_EDITOR_INVALID');
  const imported = await send('importProfile', { document: {
    format: 'chartshub.game-visual-profile', version: 1, name: 'Profil importé',
    theme: preset, assets: []
  } });
  assert.equal(imported.ok, true);
  assert.equal(imported.state.draft.preset, 'neon-rgb');
  assert.equal(imported.state.selectedProfile, imported.profile);
  await send('update', { patch: {
    elements: { fret: { scale: 1.4, colorMode: 'original', color: '#121212',
      laneColors: ['#111111', '#222222', '#333333', '#444444', '#555555', '#666666'] } },
    flameColors: { green: '#123456', red: '#221144' }, lightningColor: '#aaccee'
  } });
  const before = editor.snapshot();
  const result = await send('resetOption', { path: 'elements.fret.scale', revision: before.revision });
  const expected = structuredClone(before.draft);
  expected.elements.fret.scale = preset.elements.fret.scale;
  assert.deepEqual(result.state.draft, expected);
  assert.equal((await send('resetOption', { path: 'starPowerColor', revision: before.revision })).code, 'GAME_EDITOR_STALE');
  assert.deepEqual((await send('undo')).state.draft, before.draft);
  assert.deepEqual((await send('redo')).state.draft, expected);
  for (const target of ['elements.fret.color', 'elements.fret.laneColors.1', 'flameColors.green', 'lightningColor']) {
    assert.equal((await send('resetOption', { path: target })).ok, true, target);
  }
  expected.elements.fret.color = preset.elements.fret.color;
  expected.elements.fret.laneColors[1] = preset.elements.fret.laneColors[1];
  expected.flameColors.green = null;
  expected.lightningColor = null;
  const verification = createGameEditor({ dataDirectory: directory });
  await verification.load();
  assert.deepEqual(verification.snapshot().draft, expected);
  await verification.dispose();
});

test('unavailable or unacknowledged native drivers cannot report in-game application', async t => {
  const { editor, send } = await fixture(t);
  assert.equal((await send('apply')).code, 'GAME_EDITOR_NATIVE_UNAVAILABLE');
  assert.equal(editor.snapshot().native.appliedRevision, null);
  const unacknowledged = await fixture(t, { driver: { status: () => ({ connected: true, capabilities: ['*'] }), apply: async () => ({ applied: true, revision: -1 }) } });
  assert.equal((await unacknowledged.send('apply')).code, 'GAME_EDITOR_ACK_REQUIRED');
  assert.equal(unacknowledged.editor.snapshot().native.appliedRevision, null);
});

test('reopening resumes only acknowledged game settings and waits until the editor can connect', async t => {
  const calls = [];
  let authorized = true;
  let game = { connected: true, sessionId: 'game-one', capabilities: ['*'], visualActive: false, appliedRevision: null };
  const driver = {
    status: () => game,
    apply: async (theme, { revision, reason }) => {
      calls.push({ sound: theme.sounds.enabled, scale: theme.elements.note.scale, revision, reason });
      game = { ...game, visualActive: theme.enabled, appliedRevision: revision };
      return { applied: true, revision, capabilities: ['*'] };
    }
  };
  const { directory, editor, send } = await fixture(t, { driver, active: () => authorized });
  await editor.flush();
  assert.deepEqual(calls, [], 'a default draft has never been applied');
  await send('update', { patch: { sounds: { enabled: true }, elements: { note: { scale: 1.3 } } } });
  const applied = await send('apply');
  assert.equal(applied.applied, true);
  await send('update', { patch: { sounds: { enabled: false }, elements: { note: { scale: 1.8 } } } });
  await editor.dispose();

  const reopened = createGameEditor({ dataDirectory: directory, driver, active: () => authorized });
  t.after(() => reopened.dispose());
  await reopened.load();
  await reopened.flush();
  assert.equal(calls.length, 1, 'the same game still has the acknowledged theme');
  assert.equal(reopened.snapshot().native.appliedRevision, applied.revision);
  assert.equal(reopened.snapshot().draft.elements.note.scale, 1.8);
  assert.equal(reopened.snapshot().draft.sounds.enabled, false);

  authorized = false;
  game = { ...game, sessionId: 'game-two', visualActive: false, appliedRevision: null };
  reopened.updateRuntime({});
  await reopened.flush();
  assert.equal(calls.length, 1);
  authorized = true;
  reopened.updateRuntime({});
  reopened.updateRuntime({});
  await reopened.flush();
  assert.deepEqual(calls, [
    { sound: true, scale: 1.3, revision: applied.revision, reason: 'manual' },
    { sound: true, scale: 1.3, revision: applied.revision, reason: 'resume' }
  ]);
  reopened.updateRuntime({});
  await reopened.flush();
  assert.equal(calls.length, 2);
});

test('restore original persists even when Clone Hero is temporarily disconnected', async t => {
  const calls = [];
  let game = { connected: true, sessionId: 'game-one', capabilities: ['*'], visualActive: false };
  const driver = {
    status: () => game,
    apply: async (_theme, { revision }) => {
      calls.push('apply');
      game = { ...game, visualActive: true, appliedRevision: revision };
      return { applied: true, revision };
    },
    restore: async ({ revision }) => {
      calls.push('restore');
      game = { ...game, visualActive: false, appliedRevision: revision };
      return { restored: true, revision };
    }
  };
  const { directory, editor, send } = await fixture(t, { driver });
  const selected = await send('saveProfile', { name: 'Actif' });
  await send('apply');
  game = { ...game, connected: false };
  assert.equal((await send('restoreOriginal')).restored, false);
  await send('selectProfile', { id: selected.profile });
  await editor.dispose();

  game = { ...game, connected: true };
  const reopened = createGameEditor({ dataDirectory: directory, driver });
  t.after(() => reopened.dispose());
  await reopened.load();
  await reopened.flush();
  assert.deepEqual(calls, ['apply', 'restore'], 'reconnect restores the game without applying the selected draft');
  assert.equal(reopened.snapshot().draft.enabled, true);
  game = { ...game, sessionId: 'game-two', visualActive: false };
  reopened.updateRuntime({});
  await reopened.flush();
  assert.deepEqual(calls, ['apply', 'restore']);
});

test('acknowledged subset marks unsupported appearance settings as partial and original restore waits for native confirmation', async t => {
  const calls = [], driver = {
    status: () => ({ connected: true, capabilities: ['elements.note.scale'] }),
    apply: async (theme, { revision }) => { calls.push(theme); return { applied: true, revision, capabilities: ['elements.note.scale'] }; },
    restore: async ({ revision }) => ({ restored: true, revision })
  };
  const { editor, send } = await fixture(t, { driver });
  await send('update', { patch: { elements: { note: { scale: 1.3 }, highway: { opacity: .5 } } } });
  const applied = await send('apply');
  assert.equal(applied.applied, true);
  assert.equal(applied.partial, true);
  assert.deepEqual(applied.unsupported, ['elements.highway.opacity']);
  assert.equal(editor.snapshot().native.appliedRevision, editor.snapshot().revision);
  assert.equal(calls.length, 1);
  const restored = await send('restoreOriginal');
  assert.equal(restored.restored, true);
  assert.equal(editor.snapshot().draft.enabled, false);
  assert.equal(editor.snapshot().native.partial, false);
});

test('native unsupported defaults are ignored while requested unavailable fields stay visible', async t => {
  const capabilities = ['elements.note.scale'];
  const driver = { status: () => ({ connected: true, capabilities }),
    apply: async (_theme, { revision }) => ({ applied: true, revision, capabilities,
      unsupported: ['elements.note.shape', 'elements.text.fontAssetId', 'effects.bloom', 'elements.highway.opacity'] }) };
  const { editor, send } = await fixture(t, { driver });
  await send('update', { patch: { elements: { note: { scale: 1.3 } } } });
  const complete = await send('apply');
  assert.equal(complete.applied, true);
  assert.equal(complete.partial, false);
  assert.deepEqual(complete.unsupported, []);
  await send('update', { patch: { elements: { highway: { opacity: .4 } } } });
  const partial = await send('apply');
  assert.equal(partial.partial, true);
  assert.deepEqual(partial.unsupported, ['elements.highway.opacity']);
  assert.equal(editor.snapshot().native.appliedRevision, editor.snapshot().revision);
});

test('flame edits persist in profiles and report only the active lane missing from the game', async t => {
  const capabilities = ['flameColors.mode', 'flameColors.green'];
  const received = [];
  const { send } = await fixture(t, { driver: {
    status: () => ({ connected: true, capabilities }),
    apply: async (theme, { revision }) => { received.push(theme.flameColors); return { applied: true, revision, capabilities }; }
  } });
  await send('update', { patch: { flameColors: { green: '#7733dd', red: '#3abcee' } } });
  const tinted = await send('apply');
  assert.deepEqual(tinted.unsupported, ['flameColors.red']);
  assert.equal(received[0].green, '#7733dd');
  assert.equal(received[0].orange, null);
  await send('saveProfile', { name: 'Flames' });
  assert.deepEqual((await send('exportProfile')).document.theme.flameColors, received[0]);
  await send('update', { patch: { flameColors: { mode: 'original' } } });
  assert.deepEqual((await send('apply')).unsupported, []);
  assert.equal(received[1].red, '#3abcee', 'original mode keeps the custom colors available for later');
});

test('explicit apply reactivates a restored draft and sends every edited element color at the acknowledged revision', async t => {
  const colors = { note: '#112233', fret: '#223344', highway: '#334455', drum: '#445566',
    hud: '#556677', text: '#667788', menu: '#778899', background: '#8899aa', logo: '#99aabb', section: '#aabbcc' };
  const capabilities = Object.keys(colors).flatMap(element => ['elements.' + element + '.color', 'elements.' + element + '.colorMode']);
  const received = [], native = { connected: true, capabilities, visualActive: true };
  const driver = { status: () => native,
    restore: async ({ revision }) => { native.visualActive = false; return { restored: true, revision }; },
    apply: async (theme, { revision }) => {
      received.push({ theme, revision }); native.visualActive = theme.enabled;
      return { applied: true, revision, capabilities };
    } };
  const { editor, send } = await fixture(t, { driver });
  await send('restoreOriginal');
  assert.equal(editor.snapshot().draft.enabled, false, 'restoring keeps the original appearance active');
  for (const [element, color] of Object.entries(colors)) {
    assert.equal((await send('updateElement', { element, patch: { color } })).ok, true);
  }
  assert.equal(received.length, 0, 'editing a restored draft never applies it automatically');
  assert.equal(editor.snapshot().draft.enabled, false);
  const priorRevision = editor.snapshot().revision;
  const result = await send('apply');
  assert.equal(result.ok, true);
  assert.equal(received.length, 1);
  assert.equal(received[0].theme.enabled, true, 'an explicit apply enables the edited theme again');
  assert.equal(received[0].revision, priorRevision + 1);
  for (const [element, color] of Object.entries(colors)) {
    assert.equal(received[0].theme.elements[element].color, color);
    assert.equal(received[0].theme.elements[element].colorMode, 'custom');
  }
  assert.equal(result.partial, false);
  assert.equal(editor.snapshot().native.visualActive, true);
  assert.equal(editor.snapshot().native.appliedRevision, editor.snapshot().revision);
  await send('undo');
  assert.equal(editor.snapshot().draft.enabled, false, 'reactivation remains undoable');
  await send('restoreOriginal');
  assert.equal(editor.snapshot().draft.enabled, false);
  assert.equal(editor.snapshot().native.visualActive, false);
});

test('all color edit routes preserve explicit modes and old persisted profiles migrate without losing their colors', async t => {
  const { editor, send, directory } = await fixture(t);
  await send('edit', { element: 'text', property: 'color', value: '#bd1234' });
  await send('updateElement', { element: 'hud', patch: { color: '#ffffff' } });
  await send('update', { patch: { elements: { menu: { color: '#ffffff' }, background: { color: '#123456', colorMode: 'original' } } } });
  for (const element of ['text', 'hud', 'menu']) assert.equal(editor.snapshot().draft.elements[element].colorMode, 'custom');
  assert.equal(editor.snapshot().draft.elements.background.colorMode, 'original');
  await send('updateElement', { element: 'text', patch: { colorMode: 'original' } });
  assert.equal(editor.snapshot().draft.elements.text.color, '#bd1234', 'original mode retains the chosen custom color for later use');
  assert.equal(editor.snapshot().draft.elements.text.colorMode, 'original');
  const legacyEffects = { flameAnimation: 'wave', sparkAnimation: 'explosion', animationSpeed: 105 };
  assert.equal((await send('update', { patch: { lightningColor: '#aaccee' } })).ok, true);
  await send('saveProfile', { name: 'Existing colors' });
  await editor.dispose();
  const filename = path.join(directory, 'game-editor.json');
  const legacy = JSON.parse(await fs.readFile(filename, 'utf8'));
  legacy.bindings.push({ action: 'toggleEffects', shortcut: 'Ctrl+B' }, { action: 'apply', shortcut: 'Ctrl+A' });
  legacy.controller = { enabled: true, bindings: [{ action: 'toggleEffects', buttons: [2] }, { action: 'undo', buttons: [3] }] };
  for (const theme of [legacy.draft, ...legacy.profiles.map(profile => profile.theme)]) {
    Object.assign(theme, legacyEffects);
    for (const element of Object.values(theme.elements)) delete element.colorMode;
    delete theme.elements.logo;
    delete theme.elements.section;
    theme.flameShape = 'heart';
    theme.sparkShape = 'bolt';
  }
  const legacyBytes = JSON.stringify(legacy) + '\n';
  await fs.writeFile(filename, legacyBytes);
  const migrated = createGameEditor({ dataDirectory: directory });
  t.after(() => migrated.dispose());
  await migrated.load();
  assert.equal(migrated.snapshot().canWrite, true);
  assert.equal(migrated.snapshot().revision, legacy.revision, 'normalization preserves the source document revision');
  assert.equal(await fs.readFile(filename, 'utf8'), legacyBytes, 'loading does not replace the old file');
  assert.deepEqual(migrated.snapshot().bindings, [{ action: 'apply', shortcut: 'Ctrl+A' }]);
  assert.deepEqual(migrated.snapshot().controller.bindings, [{ action: 'undo', buttons: [3] }]);
  assert.equal(migrated.snapshot().draft.elements.text.color, '#bd1234');
  assert.equal(migrated.snapshot().draft.elements.text.colorMode, 'custom');
  assert.equal(migrated.snapshot().draft.elements.hud.colorMode, 'original');
  assert.deepEqual(migrated.snapshot().draft.elements.logo, require('../companion/game-editor-model.cjs').createTheme().elements.logo);
  assert.equal(migrated.snapshot().draft.elements.section.color, '#ffffff');
  assert.equal(migrated.snapshot().draft.elements.section.colorMode, 'original');
  const exported = await migrated.command('gameEditor.exportProfile');
  assert.equal(exported.document.theme.elements.text.colorMode, 'custom');
  assert.equal(exported.document.theme.elements.hud.colorMode, 'original');
  assert.equal(exported.document.theme.elements.logo.colorMode, 'original');
  assert.equal(exported.document.theme.elements.logo.color, '#ffffff');
  assert.equal(exported.document.theme.elements.section.colorMode, 'original');
  const { createTheme } = require('../companion/game-editor-model.cjs');
  const neutral = createTheme();
  for (const theme of [migrated.snapshot().draft, exported.document.theme]) {
    for (const key of Object.keys(legacyEffects)) assert.equal(theme[key], neutral[key], key);
    assert.equal(theme.lightningColor, '#aaccee');
    for (const key of ['flameShape', 'sparkShape']) assert.equal(Object.hasOwn(theme, key), false, key);
  }
  await migrated.command('gameEditor.updateElement', { element: 'text', patch: { color: '#ffffff' } });
  assert.equal(migrated.snapshot().draft.elements.text.colorMode, 'custom', 'white selected after migration is still explicit');
  const persisted = JSON.parse(await fs.readFile(filename, 'utf8'));
  assert.equal(persisted.draft.elements.text.colorMode, 'custom');
  assert.equal(persisted.profiles[0].theme.elements.text.colorMode, 'custom');
  assert.equal(persisted.profiles[0].theme.elements.logo.colorMode, 'original');
  assert.equal(persisted.profiles[0].theme.elements.section.colorMode, 'original');
  for (const theme of [persisted.draft, persisted.profiles[0].theme]) {
    for (const key of Object.keys(legacyEffects)) assert.equal(theme[key], neutral[key], key);
    assert.equal(theme.lightningColor, '#aaccee');
    for (const key of ['flameShape', 'sparkShape']) assert.equal(Object.hasOwn(theme, key), false, key);
  }
  assert.equal(persisted.revision, legacy.revision + 1);
  await migrated.command('gameEditor.undo');
  assert.equal(migrated.snapshot().draft.elements.text.color, '#bd1234');
});

test('logo edits, profile export and reset stay independent of menu, text and background settings', async t => {
  const received = [], native = { connected: true, capabilities: ['elements.logo.color', 'elements.logo.colorMode', 'elements.logo.opacity',
    'elements.menu.color', 'elements.menu.colorMode', 'elements.text.color', 'elements.text.colorMode'], visualActive: false };
  const { editor, send } = await fixture(t, { driver: { status: () => native,
    apply: async (theme, { revision }) => { received.push(theme); native.visualActive = true; return { applied: true, revision, capabilities: native.capabilities }; } } });
  await send('updateElement', { element: 'menu', patch: { color: '#ff0000' } });
  await send('updateElement', { element: 'text', patch: { color: '#00ffff' } });
  const background = editor.snapshot().draft.elements.background;
  await send('selectElement', { element: 'logo' });
  assert.equal(editor.snapshot().selectedElement, 'logo');
  await send('edit', { element: 'logo', property: 'color', value: '#ffffff' });
  await send('updateElement', { element: 'logo', patch: { opacity: .7 } });
  const result = await send('apply');
  assert.equal(result.applied, true);
  assert.equal(result.partial, false);
  const theme = received.at(-1);
  assert.equal(theme.elements.logo.color, '#ffffff');
  assert.equal(theme.elements.logo.colorMode, 'custom', 'explicit white is independent from the original logo mode');
  assert.equal(theme.elements.logo.opacity, .7);
  assert.equal(theme.elements.menu.color, '#ff0000');
  assert.equal(theme.elements.text.color, '#00ffff');
  assert.deepEqual(theme.elements.background, background);
  await send('saveProfile', { name: 'Independent logo' });
  const exported = await send('exportProfile');
  assert.deepEqual(exported.document.theme.elements.logo, theme.elements.logo);
  await send('resetElement', { element: 'logo' });
  assert.equal(editor.snapshot().draft.elements.logo.colorMode, 'original');
  assert.equal(editor.snapshot().draft.elements.logo.opacity, 1);
  assert.equal(editor.snapshot().draft.elements.menu.color, '#ff0000');
  assert.equal(editor.snapshot().draft.elements.text.color, '#00ffff');
});

test('section header color targets stay independent and their unavailable layout changes are never claimed as applied', async t => {
  const received = [], categories = ['section', 'text', 'menu', 'logo'];
  const native = { connected: true, capabilities: categories.flatMap(category => ['elements.' + category + '.color', 'elements.' + category + '.colorMode']) };
  const { editor, send } = await fixture(t, { driver: { status: () => native,
    apply: async (theme, { revision }) => { received.push(theme); return { applied: true, revision, capabilities: native.capabilities }; } } });
  for (const [element, color] of [['text', '#112233'], ['menu', '#223344'], ['logo', '#334455']]) {
    await send('updateElement', { element, patch: { color } });
  }
  const before = editor.snapshot().draft;
  await send('selectElement', { element: 'section' });
  assert.equal(editor.snapshot().selectedElement, 'section');
  await send('edit', { element: 'section', property: 'color', value: '#ff8800' });
  const applied = await send('apply');
  assert.equal(applied.partial, false);
  const theme = received.at(-1);
  assert.equal(theme.elements.section.color, '#ff8800');
  assert.equal(theme.elements.section.colorMode, 'custom');
  for (const category of ['text', 'menu', 'logo', 'background']) assert.deepEqual(theme.elements[category], before.elements[category]);
  const exported = await send('exportProfile');
  assert.deepEqual(exported.document.theme.elements.section, theme.elements.section);
  await send('updateElement', { element: 'section', patch: { fontSize: 70, scale: 1.5 } });
  const partial = await send('apply');
  assert.equal(partial.partial, true);
  assert.deepEqual(new Set(partial.unsupported), new Set(['elements.section.fontSize', 'elements.section.scale']));
  await send('resetElement', { element: 'section' });
  assert.equal(editor.snapshot().draft.elements.section.colorMode, 'original');
  for (const category of ['text', 'menu', 'logo', 'background']) assert.deepEqual(editor.snapshot().draft.elements[category], before.elements[category]);
});

test('chart and artist assignments resolve only at the next chart start with exact chart precedence', async t => {
  const applied = [], driver = { status: () => ({ connected: true, capabilities: ['*'] }),
    apply: async (theme, { revision }) => { applied.push(theme.name); return { applied: true, revision }; } };
  const { editor, send } = await fixture(t, { driver });
  const artist = (await send('saveProfile', { name: 'Artist theme' })).profile;
  await send('edit', { element: 'note', property: 'scale', value: 1.4 });
  const chart = (await send('saveProfile', { name: 'Chart theme' })).profile;
  const songId = '1'.repeat(64), state = { gameplay: { state: 'playing' }, nowPlaying: { id: songId, title: 'Track', artist: 'Artist', charter: 'Mapper' } };
  editor.updateRuntime(state);
  await send('setAssignments', { assignments: [
    { id: 'artist', kind: 'artist', value: 'Artist', profileId: artist, enabled: true },
    { id: 'chart', kind: 'chart', value: songId, profileId: chart, enabled: true }
  ] });
  editor.updateRuntime(state);
  await editor.flush();
  assert.equal(applied.length, 0);
  editor.updateRuntime({ gameplay: { state: 'menu' } });
  editor.updateRuntime(state);
  await editor.flush();
  assert.deepEqual(applied, ['Chart theme']);
  assert.equal(editor.snapshot().activeAssignment.id, 'chart');
});

test('retired reactions cannot be previewed, edited, or triggered by host telemetry', async t => {
  let triggered = 0;
  const driver = { status: () => ({ connected: true, capabilities: ['events.combo'], nativeEvents: ['hit', 'combo', 'miss'] }),
    trigger: async () => { triggered++; } };
  const { editor, send } = await fixture(t, { driver });
  assert.equal((await send('update', { patch: { events: { combo: { enabled: true, effect: 'pulse' } } } })).code, 'GAME_EDITOR_INVALID');
  const state = { gameplay: { state: 'playing' }, nowPlaying: { title: 'Track' } };
  editor.updateRuntime({ ...state, combo: 49 });
  editor.updateRuntime({ ...state, combo: 50 });
  await editor.flush();
  assert.equal(triggered, 0);
  assert.equal(Object.hasOwn(editor.snapshot(), 'eventPreview'), false);
  assert.equal((await send('trigger', { event: 'combo' })).code, 'GAME_EDITOR_INVALID');
  assert.equal((await send('previewEvent', { event: 'combo' })).code, 'GAME_EDITOR_INVALID');
  assert.equal((await send('hotkey', { action: 'toggleEffects' })).code, 'GAME_EDITOR_INVALID');
  assert.equal(triggered, 0);
});

test('performance comparison consumes measured samples and leaves unreported GPU and FPS unavailable', async t => {
  let clock = 0;
  const { editor, send } = await fixture(t, { now: () => clock });
  await send('benchmark', { action: 'before' });
  editor.updateRuntime({ metrics: { source: 'native', timestampMs: 0, frameMs: 5, cpuMs: 4 } });
  clock = 200;
  editor.updateRuntime({ metrics: { source: 'native', timestampMs: 200, frameMs: 7, cpuMs: 6 } });
  await send('benchmark', { action: 'stop' });
  assert.equal(editor.snapshot().performance.before.frameMs, 6);
  assert.equal(editor.snapshot().performance.before.fps, null);
  assert.equal(editor.snapshot().performance.before.gpuMs, null);
  await send('benchmark', { action: 'after' });
  clock = 400;
  editor.updateRuntime({ metrics: { source: 'native', timestampMs: 400, frameMs: 8, cpuMs: 6 } });
  await send('benchmark', { action: 'stop' });
  assert.equal(editor.snapshot().performance.delta.frameMs, 2);
  assert.equal(editor.snapshot().performance.delta.fps, null);
});

test('corrupt and externally modified theme files are preserved', async t => {
  const { editor, send, directory } = await fixture(t);
  await send('saveProfile', { name: 'Saved' });
  const file = path.join(directory, 'game-editor.json');
  await fs.writeFile(file, 'newer outside edit');
  assert.equal((await send('edit', { element: 'note', property: 'scale', value: 1.1 })).code, 'GAME_EDITOR_STORAGE');
  assert.equal(await fs.readFile(file, 'utf8'), 'newer outside edit');
  assert.equal(editor.snapshot().draft.elements.note.scale, 1);
  const second = createGameEditor({ dataDirectory: directory });
  await second.load();
  assert.equal(second.snapshot().canWrite, false);
  await second.command('gameEditor.restoreOriginal', {});
  assert.equal(await fs.readFile(file, 'utf8'), 'newer outside edit');
  await second.dispose();
});
