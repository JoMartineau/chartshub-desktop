'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const { randomUUID, createHash } = require('node:crypto');
const { gzipSync } = require('node:zlib');
const { createGameEditorHost, validGameEditorHostCommand } = require('../companion/game-editor-host.cjs');
const { createGameEditorDriver, normalizeQuickAction, projectState } = require('../companion/game-editor-driver.cjs');
const { createGameEditorAssets } = require('../companion/game-editor-assets.cjs');
const { createTheme, mergeTheme } = require('../companion/game-editor-model.cjs');
const { validateImport } = require('../companion/game-editor-service.cjs');
const { readVisualInstallation } = require('../companion/game-editor-install.cjs');

async function temporary(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'chartshub-editor-host-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
function passthroughValidate(value) { validateImport(value); return value; }

test('trusted host commands have explicit argument shapes and no unknown service actions', () => {
  assert.equal(validGameEditorHostCommand('gameEditor.importDialog'), true);
  assert.equal(validGameEditorHostCommand('gameEditor.importAsset', { kind: 'font' }), true);
  assert.equal(validGameEditorHostCommand('gameEditor.exportDialog', {}), true);
  assert.equal(validGameEditorHostCommand('gameEditor.launchGame', {}), true);
  assert.equal(validGameEditorHostCommand('gameEditor.launchGame', { executable: 'C:\\other.exe' }), false);
  assert.equal(validGameEditorHostCommand('gameEditor.chooseRoot', { path: 'C:\\private' }), false);
  assert.equal(validGameEditorHostCommand('gameEditor.importAsset', { kind: 'image', path: 'C:\\private' }), false);
  assert.equal(validGameEditorHostCommand('gameEditor.edit', { element: 'note', property: 'scale', value: 1.2 }), true);
  assert.equal(validGameEditorHostCommand('gameEditor.edit', { element: 'note', script: 'bad' }), false);
  assert.equal(validGameEditorHostCommand('gameEditor.selectPreset', { preset: 'minimal' }), false);
});

test('game launch is an explicit host action with no renderer executable or automatic startup', async t => {
  const directory = await temporary(t);
  let calls = 0, disposed = false, active = true;
  const host = createGameEditorHost({ dataDirectory: directory, packageDirectory: directory, active: () => active,
    createLauncher: () => ({ launch: async () => { calls++; return { ok: true, alreadyRunning: true }; }, dispose: () => { disposed = true; } }),
    createDriver: () => ({ status: () => ({ connected: false, capabilities: [] }), configureControls: async () => {}, dispose: async () => {} }) });
  t.after(() => host.dispose());
  await host.load();
  assert.equal(calls, 0);
  assert.equal((await host.command('gameEditor.launchGame', { executable: 'C:\\other.exe' })).ok, false);
  assert.equal(calls, 0);
  assert.deepEqual(await host.command('gameEditor.launchGame', {}), { ok: true, alreadyRunning: true });
  assert.equal(calls, 1);
  active = false;
  assert.equal((await host.command('gameEditor.launchGame', {})).ok, false);
  assert.equal(calls, 1);
  await host.dispose();
  assert.equal(disposed, true);
});

test('host retains exact host song id when the native bridge provides only current labels', async t => {
  const directory = await temporary(t);
  const song = { id: 'b'.repeat(64), title: 'Track', artist: 'Artist', charter: 'Mapper' };
  const metadata = { title: song.title, artist: song.artist, charter: song.charter };
  let options, currentNative = { connected: true, capabilities: ['*'], runtime: { gameplay: { state: 'playing' }, nowPlaying: {} } };
  const applied = [], globals = new Map();
  const host = createGameEditorHost({
    dataDirectory: directory, packageDirectory: directory, getOwner: () => null,
    getGameState: () => ({ gameplay: { state: 'playing' }, nowPlaying: metadata }),
    getSelectedSongId: () => song.id,
    createDriver: callbacks => {
      options = callbacks;
      return { status: () => currentNative, setRoot: async () => {}, configureControls: async () => {},
        apply: async (theme, { revision }) => { applied.push(theme.name); return { applied: true, revision, capabilities: ['*'] }; },
        restore: async ({ revision }) => ({ restored: true, revision }), dispose: async () => {} };
    },
    globalShortcut: { register: (key, fn) => { globals.set(key, fn); return true; }, unregister: key => globals.delete(key) }
  });
  t.after(() => host.dispose());
  await host.load();
  const profile = (await host.command('gameEditor.saveProfile', { name: 'Chart theme' })).profile;
  await host.command('gameEditor.setAssignments', { assignments: [{ id: 'exact-chart', kind: 'chart', value: song.id, profileId: profile, enabled: true }] });
  currentNative = { ...currentNative, runtime: { gameplay: { state: 'menu' } } };
  options.onChange(currentNative);
  currentNative = { ...currentNative, runtime: { gameplay: { state: 'playing' }, nowPlaying: { title: song.title, artist: song.artist, charter: song.charter } } };
  options.onChange(currentNative);
  await host.flush();
  assert.deepEqual(applied, ['Chart theme']);
  assert.equal(host.snapshot().activeAssignment.id, 'exact-chart');
  const second = (await host.command('gameEditor.cloneProfile', { id: profile, name: 'Second' })).profile;
  await host.command('gameEditor.cloneProfile', { id: profile, name: 'Third' });
  await options.onAction('previousProfile');
  assert.equal(host.snapshot().selectedProfileId, second);
  await options.onAction({ id: randomUUID(), action: 'edit', element: 'note', property: 'scale', value: 1.6 });
  assert.equal(host.snapshot().draft.elements.note.scale, 1.6);
  assert.equal(host.snapshot().native.appliedRevision, host.snapshot().revision);
  await host.command('gameEditor.bindAction', { action: 'apply', shortcut: 'Ctrl+F8' });
  assert.ok(globals.has('Ctrl+F8'));
});

test('host resends the saved controller bindings once per native session', async t => {
  const directory = await temporary(t);
  let callbacks, native = { connected: false };
  const sent = [];
  const host = createGameEditorHost({ dataDirectory: directory, packageDirectory: directory,
    createDriver: value => {
      callbacks = value;
      return { status: () => native, dispose: async () => {},
        configureControls: async ({ controller }) => { sent.push({ sessionId: native.sessionId, controller }); } };
    } });
  t.after(() => host.dispose());
  await host.load();
  const controller = { enabled: true, bindings: [{ action: 'togglePanel', buttons: [4, 5] }] };
  assert.equal((await host.command('gameEditor.setController', controller)).ok, true);
  assert.deepEqual(sent, []);

  const firstSession = randomUUID(), secondSession = randomUUID();
  native = { connected: true, sessionId: firstSession };
  callbacks.onChange(native);
  callbacks.onChange(native);
  native = { connected: false };
  callbacks.onChange(native);
  native = { connected: true, sessionId: secondSession };
  callbacks.onChange(native);
  callbacks.onChange(native);
  assert.deepEqual(sent, [
    { sessionId: firstSession, controller },
    { sessionId: secondSession, controller }
  ]);
});

test('native edit messages validate object properties and panel visibility is projected', () => {
  const action = { id: randomUUID(), action: 'edit', element: 'note', property: 'scale', value: 1.2 };
  assert.deepEqual(normalizeQuickAction(action), action);
  assert.equal(normalizeQuickAction({ ...action, value: 20 }), null);
  assert.equal(normalizeQuickAction({ ...action, property: 'script', value: 'bad' }), null);
  assert.equal(normalizeQuickAction({ ...action, element: 'file' }), null);
  assert.equal(projectState({ panelVisible: true }).panelVisible, true);
  assert.equal(projectState({ visualActive: false }).visualActive, false);
  assert.equal(projectState({ error: 'native_apply_failed' }).error, 'GAME_EDITOR_NATIVE_APPLY_FAILED');
  assert.equal(projectState({ error: 'F:\\private\\sensitive-file' }).error, 'GAME_EDITOR_NATIVE_FAILURE');
});

test('installed module receipt survives app restart without loading the game assembly', async t => {
  const game = await temporary(t), data = path.join(game, 'data'), bridge = path.join(game, 'UserData', 'ChartsHubGameVisuals');
  await fs.mkdir(bridge, { recursive: true });
  await fs.mkdir(path.join(game, 'Mods'));
  const moduleBytes = Buffer.from('fixture module'), panel = Buffer.from('fixture panel');
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  await fs.writeFile(path.join(game, 'Mods', 'ChartsHub.CloneHero.Visuals.dll'), moduleBytes);
  await fs.writeFile(path.join(game, 'ChartsHubVisuals.addon64'), panel);
  await fs.writeFile(path.join(bridge, 'install-receipt.json'), JSON.stringify({ protocol: 1, version: '1.0.0', gameBuild: '6161', files: [
    { path: 'Mods/ChartsHub.CloneHero.Visuals.dll', sha256: digest(moduleBytes) },
    { path: 'ChartsHubVisuals.addon64', sha256: digest(panel) }
  ] }));
  const host = createGameEditorHost({ dataDirectory: data, packageDirectory: game, getGameRoot: () => game,
    createDriver: () => ({ status: () => ({ connected: false }), setRoot: async () => {}, dispose: async () => {} }) });
  t.after(() => host.dispose());
  await host.load();
  assert.equal(host.snapshot().installation.installed, true);
  assert.equal(host.snapshot().installation.panelInstalled, true);
  assert.equal(host.snapshot().installation.restartRequired, false);
  await fs.writeFile(path.join(game, 'Mods', 'ChartsHub.CloneHero.Visuals.dll'), 'changed externally');
  await assert.rejects(readVisualInstallation(game), error => error.code === 'GAME_EDITOR_INSTALLATION_CHANGED');
});

test('cancelling an installation folder dialog has no failure or install side effect', async t => {
  const directory = await temporary(t);
  let selected = false;
  const host = createGameEditorHost({ dataDirectory: directory, packageDirectory: directory,
    getOwner: () => ({ isDestroyed: () => false }), getGameRoot: () => null,
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    createDriver: () => ({ status: () => ({ connected: false }), setRoot: async () => { selected = true; }, dispose: async () => {} }) });
  t.after(() => host.dispose());
  await host.load();
  assert.deepEqual(await host.command('gameEditor.installModule'), { ok: true, cancelled: true });
  assert.equal(selected, false);
  assert.equal(host.snapshot().installation.busy, false);
});

test('portable theme packs round-trip verified bytes and reject damaged or missing resource contents', async t => {
  const directory = await temporary(t), importedDir = path.join(directory, 'imported');
  let assets = [];
  const first = createGameEditorAssets({ dataDirectory: directory, getAssets: () => assets });
  const file = path.join(directory, 'texture.png');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9Zl1QAAAAASUVORK5CYII=', 'base64');
  await fs.writeFile(file, png);
  const asset = await first.importFile(file, 'image');
  assets = [asset];
  const theme = mergeTheme(createTheme(), { elements: { highway: { assetId: asset.id } } });
  const doc = { format: 'chartshub.game-visual-profile', version: 1, name: 'Pack', theme, assets };
  const packed = path.join(directory, 'theme.chartshub-theme');
  await fs.writeFile(packed, await first.encodePack(doc));
  const second = createGameEditorAssets({ dataDirectory: importedDir, getAssets: () => assets });
  const imported = await second.decodePack(packed, passthroughValidate);
  assert.equal(imported.document.name, 'Pack');
  assert.deepEqual((await second.checkedAsset(asset.id)).bytes, png);
  const plain = path.join(directory, 'refs.json');
  await fs.writeFile(plain, JSON.stringify(doc));
  const missing = createGameEditorAssets({ dataDirectory: path.join(directory, 'missing') });
  await assert.rejects(missing.decodePack(plain, passthroughValidate));
  const bad = path.join(directory, 'bad.chartshub-theme');
  await fs.writeFile(bad, gzipSync(Buffer.from(JSON.stringify({ format: 'chartshub-game-theme-pack', version: 1, document: doc,
    files: [{ id: asset.id, data: Buffer.alloc(8).toString('base64') }] }))));
  await assert.rejects(second.decodePack(bad, passthroughValidate), /GAME_EDITOR_PACK_ASSETS/);
});

test('driver skips native action history on connect and drains new quick actions in order', async t => {
  const game = await temporary(t), bridge = path.join(game, 'UserData', 'ChartsHubGameVisuals');
  await fs.mkdir(bridge, { recursive: true });
  await fs.writeFile(path.join(game, 'Clone Hero.exe'), 'fixture');
  const quickActions = [
    { id: randomUUID(), action: 'edit', element: 'note', property: 'scale', value: 1.1 },
    { id: randomUUID(), action: 'edit', element: 'note', property: 'scale', value: 1.2 },
    { id: randomUUID(), action: 'apply' }
  ];
  const previousAction = { id: randomUUID(), action: 'restoreOriginal' };
  let state = { protocol: 1, processId: process.pid, sessionId: randomUUID(), writtenAt: Date.now(),
    quickActions: [previousAction], quickAction: previousAction };
  await fs.writeFile(path.join(bridge, 'state.json'), JSON.stringify(state));
  const received = [], createDriver = () => createGameEditorDriver({ processAlive: () => true, onAction: async action => {
    await new Promise(resolve => setTimeout(resolve, 15));
    received.push(typeof action === 'string' ? action : action.value);
  } });
  let driver = createDriver();
  t.after(() => driver.dispose());
  await driver.setRoot(game);
  assert.equal(driver.status().sessionId, state.sessionId);
  const history = [previousAction, ...quickActions];
  state = { ...state, writtenAt: Date.now(), quickActions: history, quickAction: quickActions[2] };
  await fs.writeFile(path.join(bridge, 'state.json'), JSON.stringify(state));
  await driver.poll();
  for (let attempt = 0; attempt < 50 && received.length < 3; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(received, [1.1, 1.2, 'apply']);

  await driver.dispose();
  driver = createDriver();
  await driver.setRoot(game);
  assert.equal(driver.status().sessionId, state.sessionId);
  state = { ...state, writtenAt: Date.now(), quickActions: [...history, { id: randomUUID(), action: 'undo' }] };
  await fs.writeFile(path.join(bridge, 'state.json'), JSON.stringify(state));
  await driver.poll();
  for (let attempt = 0; attempt < 50 && received.length < 4; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(received, [1.1, 1.2, 'apply', 'undo']);

  const newSession = randomUUID();
  state = { ...state, sessionId: newSession, writtenAt: Date.now(), quickActions: [previousAction], quickAction: previousAction };
  await fs.writeFile(path.join(bridge, 'state.json'), JSON.stringify(state));
  for (let attempt = 0; attempt < 50 && driver.status().sessionId !== newSession; attempt++) {
    await driver.poll();
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(driver.status().sessionId, newSession);
  state = { ...state, writtenAt: Date.now(), quickActions: [previousAction, { id: randomUUID(), action: 'redo' }] };
  await fs.writeFile(path.join(bridge, 'state.json'), JSON.stringify(state));
  await driver.poll();
  for (let attempt = 0; attempt < 50 && received.length < 5; attempt++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(received, [1.1, 1.2, 'apply', 'undo', 'redo']);
});

test('driver supplies native command revisions for controls and forwards bounded native errors', async t => {
  const game = await temporary(t), bridge = path.join(game, 'UserData', 'ChartsHubGameVisuals');
  await fs.mkdir(bridge, { recursive: true });
  await fs.writeFile(path.join(game, 'Clone Hero.exe'), 'fixture');
  const state = { protocol: 1, processId: process.pid, sessionId: randomUUID(), writtenAt: Date.now(), appliedRevision: 4 };
  await fs.writeFile(path.join(bridge, 'state.json'), JSON.stringify(state));
  const driver = createGameEditorDriver({ processAlive: () => true });
  t.after(() => driver.dispose());
  await driver.setRoot(game);
  const pending = driver.togglePanel();
  let command;
  for (let attempt = 0; attempt < 50; attempt++) {
    try { command = JSON.parse(await fs.readFile(path.join(bridge, 'command.json'), 'utf8')); break; }
    catch { await new Promise(resolve => setTimeout(resolve, 10)); }
  }
  assert.equal(command.action, 'togglePanel');
  assert.equal(command.revision, 4);
  await fs.writeFile(path.join(bridge, 'state.json'), JSON.stringify({ ...state, writtenAt: Date.now(), requestId: command.requestId, applied: false, error: 'native_apply_failed' }));
  await assert.rejects(pending, problem => problem.code === 'GAME_EDITOR_NATIVE_APPLY_FAILED');
});

test('driver requires a matching native revision as well as the request acknowledgement', async t => {
  const game = await temporary(t), bridge = path.join(game, 'UserData', 'ChartsHubGameVisuals');
  await fs.mkdir(bridge, { recursive: true });
  await fs.writeFile(path.join(game, 'Clone Hero.exe'), 'fixture');
  const state = { protocol: 1, processId: process.pid, sessionId: randomUUID(), writtenAt: Date.now(), capabilities: ['elements.note.scale'] };
  await fs.writeFile(path.join(bridge, 'state.json'), JSON.stringify(state));
  const driver = createGameEditorDriver({ processAlive: () => true });
  t.after(() => driver.dispose());
  await driver.setRoot(game);
  const pending = driver.apply(createTheme(), { revision: 17 });
  let command;
  for (let attempt = 0; attempt < 50; attempt++) {
    try { command = JSON.parse(await fs.readFile(path.join(bridge, 'command.json'), 'utf8')); break; }
    catch { await new Promise(resolve => setTimeout(resolve, 10)); }
  }
  assert.ok(command);
  await fs.writeFile(path.join(bridge, 'state.json'), JSON.stringify({ ...state, writtenAt: Date.now(), requestId: command.requestId, applied: true, appliedRevision: 16 }));
  await assert.rejects(pending, problem => problem.code === 'GAME_EDITOR_ACK_REVISION');
});

test('driver sends optional song progress colors only when the native module supports them', async t => {
  const game = await temporary(t), bridge = path.join(game, 'UserData', 'ChartsHubGameVisuals');
  await fs.mkdir(bridge, { recursive: true });
  await fs.writeFile(path.join(game, 'Clone Hero.exe'), 'fixture');
  const stateFile = path.join(bridge, 'state.json');
  const commandFile = path.join(bridge, 'command.json');
  const writeState = async state => {
    const temporaryState = stateFile + '.tmp';
    await fs.writeFile(temporaryState, JSON.stringify(state));
    await fs.rename(temporaryState, stateFile);
  };
  const sessionId = randomUUID();
  let lastRequest = null;
  const driver = createGameEditorDriver({ processAlive: () => true });
  t.after(() => driver.dispose());
  const theme = mergeTheme(createTheme(), { hudLayout: { songProgress: { trackColor: '#123456', markerColor: '#abcdef' } } });
  for (const capability of [null, 'trackColor', 'markerColor']) {
    const state = { protocol: 1, processId: process.pid, sessionId, writtenAt: Date.now(),
      capabilities: capability ? ['hudLayout.songProgress.' + capability] : ['hudLayout.songProgress.color'] };
    await writeState(state);
    if (!driver.status().connected) await driver.setRoot(game);
    const capabilityDeadline = Date.now() + 3000;
    while (Date.now() < capabilityDeadline) {
      await driver.poll();
      if (driver.status().capabilities.includes(state.capabilities[0])) break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.ok(driver.status().capabilities.includes(state.capabilities[0]));
    const revision = 17;
    const pending = driver.apply(theme, { revision });
    let command;
    const commandDeadline = Date.now() + 3000;
    while (Date.now() < commandDeadline) {
      const current = await fs.readFile(commandFile, 'utf8').then(JSON.parse).catch(() => null);
      if (current?.requestId && current.requestId !== lastRequest) { command = current; break; }
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.ok(command);
    lastRequest = command.requestId;
    const progress = command.theme.hudLayout.songProgress;
    assert.equal(Object.hasOwn(progress, 'trackColor'), capability === 'trackColor');
    assert.equal(Object.hasOwn(progress, 'markerColor'), capability === 'markerColor');
    if (capability) assert.equal(progress[capability], theme.hudLayout.songProgress[capability]);
    await writeState({ ...state, writtenAt: Date.now(), requestId: lastRequest, applied: true, appliedRevision: revision });
    assert.equal((await pending).applied, true);
  }
  assert.equal(theme.hudLayout.songProgress.trackColor, '#123456');
  assert.equal(theme.hudLayout.songProgress.markerColor, '#abcdef');
});
