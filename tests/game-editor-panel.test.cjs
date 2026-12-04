'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { normalizePanelAction, isFreshPanelAction, sanitizePanelContext, MAX_ACTION_BYTES } = require('../companion/game-editor-panel.cjs');
const loadedByPanel = Object.keys(require.cache);
const { createTheme, ELEMENT_KEYS } = require('../companion/game-editor-model.cjs');
const { validateGameEditorCommand } = require('../companion/game-editor-service.cjs');

const sessionId = randomUUID(), connectionId = randomUUID(), issuedAt = 1800000000000;
const envelope = (command = 'gameEditor.updateElement', payload = { element: 'text', patch: { color: '#ff6600', colorMode: 'custom' } }, extra = {}) => ({
  id: randomUUID(), action: 'command', value: { command, payload, applyLive: true, sessionId, connectionId, issuedAt, ...extra }
});

test('native panel normalization is pure and accepts only bounded existing theme commands', () => {
  assert.equal(loadedByPanel.some(filename => /game-editor-(?:service|driver|host)\.cjs$/.test(filename)), false,
    'loading the panel boundary cannot create a driver/service import cycle');
  const allowed = [
    ['updateElement', { element: 'text', patch: { color: '#ffffff', colorMode: 'custom' } }],
    ['update', { patch: { enabled: true, elements: { note: { scale: 1.2 } } } }],
    ['update', { patch: { flameColors: { green: null, orange: '#ff9900' } } }],
    ['update', { patch: { starPowerMeterColor: '#ff55aa' } }], ['update', { patch: { starPowerNoteColor: '#88aaff' } }],
    ['update', { patch: { starPowerSustainColor: '#4488ff' } }],
    ['update', { patch: { starPowerActiveColors: { all: '#ff22aa', spark: null, hud: '#44eeff' } } }],
    ['selectElement', { element: 'menu' }],
    ['selectProfile', { id: 'profile-a' }],
    ['saveProfile', { name: 'My theme' }], ['cloneProfile', { id: 'profile-a', name: 'Copy' }], ['deleteProfile', { id: 'profile-a' }],
    ['resetElement', { element: 'hud' }], ['resetOption', { path: 'elements.hud.color', revision: 4 }],
    ['resetOption', { path: 'elements.fret.laneColors.5' }], ['resetOption', { path: 'lightningColor' }],
    ['resetOption', { path: 'starPowerMeterColor' }], ['resetOption', { path: 'starPowerNoteColor' }],
    ['resetOption', { path: 'starPowerSustainColor' }],
    ['resetOption', { path: 'starPowerActiveColors.note' }],
    ['undo', {}], ['redo', {}], ['apply', { revision: 4 }],
    ['restoreOriginal', {}]
  ];
  for (const [action, payload] of allowed) {
    const input = envelope('gameEditor.' + action, payload);
    const value = normalizePanelAction(input, { validateCommand: validateGameEditorCommand });
    assert.deepEqual(value, { id: input.id, action: 'command', command: input.value.command, payload,
      applyLive: true, sessionId, connectionId, issuedAt });
    assert.notEqual(value.payload, payload, 'the returned command owns an independent payload');
  }
  for (const element of ELEMENT_KEYS) {
    assert.ok(normalizePanelAction(envelope('gameEditor.updateElement', { element, patch: { color: '#ffffff', colorMode: 'custom' } })));
  }
  assert.equal(normalizePanelAction(envelope(), { validateCommand: () => false }), null);
  assert.equal(normalizePanelAction(envelope(), { validateCommand: () => { throw Error('validation failed'); } }), null);
});

test('panel commands cannot reach files, installs, launch, account, network or unlisted service actions', () => {
  for (const command of ['chooseRoot', 'installModule', 'launchGame', 'importDialog', 'exportDialog', 'importAsset', 'registerAsset',
    'importProfile', 'exportProfile', 'setAssignments', 'bindAction', 'setController', 'hotkey', 'previewEvent', 'benchmark', 'togglePanel', '__proto__']) {
    assert.equal(normalizePanelAction(envelope('gameEditor.' + command, {})), null, command);
  }
  for (const command of ['downloads.enqueue', 'catalogue.open', 'account.logout', 'shell.openExternal', 'fs.writeFile', 'gameEditor.apply ']) {
    assert.equal(normalizePanelAction(envelope(command, {})), null, command);
  }
  const unsafe = [
    envelope('gameEditor.updateElement', { element: 'text', patch: { path: 'F:\\anything' } }),
    envelope('gameEditor.updateElement', { element: 'text', patch: { assetId: 'https://example.invalid/file' } }),
    envelope('gameEditor.updateElement', { element: 'text', patch: { color: 'red' } }),
    envelope('gameEditor.updateElement', { element: 'text', patch: { colorMode: 'dynamic' } }),
    envelope('gameEditor.updateElement', { element: 'text', patch: { scale: 100 } }),
    envelope('gameEditor.updateElement', { element: 'not-game', patch: { color: '#ffffff' } }),
    envelope('gameEditor.updateElement', { element: 'text', patch: {} }),
    envelope('gameEditor.update', { patch: { gameRoot: 'F:\\other' } }),
    envelope('gameEditor.update', { patch: { effects: { bloom: 0.4 } } }),
    envelope('gameEditor.update', { patch: { flameColors: { green: '#11223344' } } }),
    envelope('gameEditor.update', { patch: { flameAnimation: 'wave' } }),
    envelope('gameEditor.update', { patch: { visualModels: { lightning: 'arc' } } }),
    envelope('gameEditor.update', { patch: { lightningColor: '#11223344' } }),
    envelope('gameEditor.update', { patch: { starPowerMeterColor: '#11223344' } }),
    envelope('gameEditor.update', { patch: { starPowerNoteColor: 'blue' } }),
    envelope('gameEditor.update', { patch: { starPowerSustainColor: '#11223344' } }),
    envelope('gameEditor.update', { patch: { starPowerActiveColors: { all: '#11223344' } } }),
    envelope('gameEditor.update', { patch: { starPowerActiveColors: { fake: '#ffffff' } } }),
    envelope('gameEditor.update', { patch: { animationSizes: { sustain: 201 } } }),
    envelope('gameEditor.update', { patch: { animationSizes: { highway: 100 } } }),
    envelope('gameEditor.update', { patch: { sounds: { enabled: 'yes' } } }),
    envelope('gameEditor.selectPreset', { preset: 'minimal' }),
    envelope('gameEditor.selectProfile', { id: '../other' }),
    envelope('gameEditor.saveProfile', { name: 'bad\nname' }),
    envelope('gameEditor.trigger', { event: 'starPower' }),
    envelope('gameEditor.resetOption', { path: 'animationSizes.lightning' }),
    envelope('gameEditor.resetOption', { path: 'elements.text.__proto__' }),
    envelope('gameEditor.resetOption', { path: 'elements.fret.laneColors.6' }),
    envelope('gameEditor.resetOption', { path: 'flameColors.constructor' }),
    envelope('gameEditor.resetOption', { path: 'effects.lightingColor' }),
    envelope('gameEditor.resetOption', { path: 'animationSizes.note' }),
    envelope('gameEditor.resetOption', { path: 'starPowerActiveColors.__proto__' }),
    envelope('gameEditor.resetOption', { path: 'events.starPower' }),
    envelope('gameEditor.resetOption', { path: 'version' }),
    envelope('gameEditor.resetOption', { path: 'events.starPower.color', value: '#ff00ff' }),
    envelope('gameEditor.apply', { revision: -1 }),
    envelope('gameEditor.apply', { executable: 'F:\\other.exe' })
  ];
  for (const value of unsafe) assert.equal(normalizePanelAction(value), null, JSON.stringify(value));
  const poisoned = envelope('gameEditor.updateElement', JSON.parse('{"element":"text","patch":{"__proto__":{"polluted":true}}}'));
  assert.equal(normalizePanelAction(poisoned), null);
  assert.equal({}.polluted, undefined);
});

test('panel envelope rejects extra routing metadata, missing identity, malformed timestamps and oversized/deep payloads', () => {
  for (const value of [null, [], {}, { ...envelope(), action: 'edit' }, { ...envelope(), id: 'id' },
    { ...envelope(), executable: 'F:\\other.exe' }, envelope(undefined, undefined, { sessionId: 'session' }),
    envelope(undefined, undefined, { connectionId: 'connection' }),
    envelope(undefined, undefined, { issuedAt: Infinity }), envelope(undefined, undefined, { issuedAt: -1 }),
    envelope(undefined, undefined, { applyLive: 'true' }), envelope(undefined, undefined, { signature: 'not a permission' })]) {
    assert.equal(normalizePanelAction(value), null);
  }
  const missing = envelope(); delete missing.value.applyLive;
  assert.equal(normalizePanelAction(missing), null);
  const disconnected = envelope(); delete disconnected.value.connectionId;
  assert.equal(normalizePanelAction(disconnected), null);
  const deep = envelope('gameEditor.update', { patch: {} }); let target = deep.value.payload.patch;
  for (let depth = 0; depth < 20; depth++) { target.value = {}; target = target.value; }
  assert.equal(normalizePanelAction(deep), null);
  const oversized = envelope('gameEditor.saveProfile', { name: 'x'.repeat(MAX_ACTION_BYTES + 1) });
  assert.equal(normalizePanelAction(oversized), null);
});

test('freshness requires the current native session, a recent timestamp and an unseen action id', () => {
  const action = normalizePanelAction(envelope());
  const seenIds = new Set();
  assert.equal(isFreshPanelAction(action, { sessionId, now: issuedAt, seenIds }), true);
  assert.equal(isFreshPanelAction(action, { sessionId: sessionId.toUpperCase(), now: issuedAt + 30000 }), true);
  assert.equal(isFreshPanelAction(action, { sessionId, now: issuedAt - 30000 }), true);
  assert.equal(isFreshPanelAction(action, { sessionId, now: issuedAt + 30001 }), false);
  assert.equal(isFreshPanelAction(action, { sessionId, now: issuedAt - 30001 }), false);
  assert.equal(isFreshPanelAction(action, { sessionId: randomUUID(), now: issuedAt }), false);
  assert.equal(isFreshPanelAction(action, { sessionId, now: issuedAt, maxAgeMs: 60000 }), false);
  assert.equal(isFreshPanelAction(action, { sessionId, connectionId, now: issuedAt }), true);
  assert.equal(isFreshPanelAction(action, { sessionId, connectionId: connectionId.toUpperCase(), now: issuedAt }), true);
  assert.equal(isFreshPanelAction(action, { sessionId, connectionId: randomUUID(), now: issuedAt }), false, 'a new app instance refuses an old command in the same game session');
  assert.equal(isFreshPanelAction({ ...action, connectionId: undefined }, { sessionId, connectionId, now: issuedAt }), false);
  assert.equal(isFreshPanelAction(action, { sessionId, connectionId: 'invalid', now: issuedAt }), false);
  assert.equal(seenIds.size, 0, 'freshness checks never mutate replay state');
  seenIds.add(action.id);
  assert.equal(isFreshPanelAction(action, { sessionId, now: issuedAt, seenIds }), false);
  const repeated = envelope(); repeated.id = action.id.toUpperCase(); repeated.value.sessionId = sessionId.toUpperCase();
  const canonical = normalizePanelAction(repeated);
  assert.equal(canonical.id, action.id);
  assert.equal(isFreshPanelAction(canonical, { sessionId, now: issuedAt, seenIds }), false, 'UUID casing cannot bypass replay tracking');
});

test('published panel context retains typed theme metadata and strips paths, credentials, contents and host-only fields', () => {
  const hash = 'a'.repeat(64);
  const snapshot = { revision: 9, selectedProfileId: 'profile-a', selectedElement: 'text', language: 'es-MX', draft: createTheme(),
    profiles: [{ id: 'profile-a', name: 'Theme', preset: 'classic-3d', gameRoot: 'F:\\private', theme: { secret: true } }],
    assets: [{ id: hash, name: 'Cover', kind: 'image', size: 100, extension: '.png', path: 'C:\\private\\cover.png', contents: 'secret' }],
    installation: { gameRoot: 'F:\\private' }, token: 'secret',
    motionPresets: [{ id: 'custom', nameFr: 'secret', patch: { gameRoot: 'F:\\private' } }],
    native: { connected: true, visualActive: true, appliedRevision: 9,
      capabilities: ['elements.text.color', 'elements.text.color', 'bad/path'], unsupported: ['elements.text.shape'],
      partial: true, processId: 5, gameRoot: 'F:\\private', sessionId, panelAvailable: true, panelVisible: true,
      runtime: { title: 'private' }, error: 'GAME_EDITOR_ACK_REQUIRED' } };
  const sanitized = sanitizePanelContext(snapshot);
  assert.deepEqual(sanitized.draft, snapshot.draft);
  assert.notEqual(sanitized.draft, snapshot.draft);
  assert.equal(Object.hasOwn(sanitized, 'presets'), false);
  assert.equal(Object.hasOwn(sanitized, 'motionPresets'), false);
  assert.deepEqual(sanitized.profiles, [{ id: 'profile-a', name: 'Theme' }]);
  assert.deepEqual(sanitized.assets, [{ id: hash, name: 'Cover', kind: 'image', size: 100, extension: '.png' }]);
  assert.deepEqual(sanitized.native.capabilities, ['elements.text.color']);
  assert.equal(sanitized.selectedElement, 'text');
  assert.equal(sanitized.language, 'es-MX');
  assert.equal(sanitizePanelContext({ ...snapshot, language: 'zh-TW' }).language, null);
  assert.equal(sanitized.native.panelVisible, true);
  assert.equal(sanitized.native.error, 'GAME_EDITOR_ACK_REQUIRED');
  assert.doesNotMatch(JSON.stringify(sanitized), /secret|private|processId|sessionId|gameRoot|contents|token/);
  assert.equal(sanitizePanelContext({ ...snapshot, revision: -1 }), null);
  assert.equal(sanitizePanelContext({ ...snapshot, draft: { version: 999 } }), null);
  assert.equal(sanitizePanelContext({ ...snapshot, assets: Array.from({ length: 65 }, () => snapshot.assets[0]) }), null);
});
