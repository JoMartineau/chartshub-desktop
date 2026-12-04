const test = require('node:test'), assert = require('node:assert/strict'), path = require('node:path');
const { assetPath, trustedSender, trustedFiltersWidgetCommand, validCommand } = require('../companion/security.cjs');
const root = path.resolve(__dirname, '../companion');
// Host snapshots now include a live session clock. Preserve every other field
// in the old isolation assertions while checking that this one value is sane.
function assertStateApartFromSessionClock(actual, expected, message) {
  if (expected.performance == null) { assert.equal(actual.performance, expected.performance); assert.deepEqual(actual, expected, message); return; }
  const before = expected.performance.session.durationSeconds, after = actual.performance.session.durationSeconds;
  assert.ok(Number.isFinite(before) && before >= 0, 'initial session duration is finite and nonnegative');
  assert.ok(Number.isFinite(after) && after >= before, 'session duration is finite and monotonic');
  const comparable = structuredClone(actual);
  comparable.performance.session.durationSeconds = before;
  assert.deepEqual(comparable, expected, message);
}

test('history IPC accepts bounded pagination only and verification cancellation accepts no target', () => {
  for (const payload of [{}, { offset: 0, limit: 10 }, { offset: 200, limit: 50 }]) assert.equal(validCommand('library.cleanupHistory', payload, []), true);
  for (const payload of [{ rootPath: 'C:/Songs' }, { offset: -1 }, { offset: 201 }, { limit: 51 }, { limit: 0 }, { ids: [] }, { offset: 0.5 }, []]) assert.equal(validCommand('library.cleanupHistory', payload, []), false);
  for (const payload of [undefined, null, {}]) assert.equal(validCommand('library.cancelDuplicateVerification', payload, []), true);
  for (const payload of [{ ids: [] }, { rootPath: 'C:/Songs' }, []]) assert.equal(validCommand('library.cancelDuplicateVerification', payload, []), false);
});
test('companion assets remain in local UI/dist directories', () => {
  assert.equal(assetPath(root, 'https://app/ui/index.html'), null);
  assert.equal(assetPath(root, 'chartshub-companion://other/ui/index.html'), null);
  assert.equal(assetPath(root, 'chartshub-companion://app/ui/%2e%2e%2fpreload.cjs'), null);
  assert.equal(assetPath(root, 'chartshub-companion://app/ui/%2e%2e%5cpreload.cjs'), null);
  assert.equal(assetPath(root, 'chartshub-companion://app/../main.js'), null);
  assert.equal(assetPath(root, 'chartshub-companion://user@app/ui/index.html'), null);
  assert.equal(assetPath(root, 'chartshub-companion://app/ui/missing.js'), null);
  assert.equal(assetPath(root, 'chartshub-companion://app/ui/index.html'), path.join(root, 'ui/index.html'));
});

test('asset canonical paths cannot escape UI/dist through an internal directory link', async t => {
  const fs = require('node:fs/promises'), os = require('node:os');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'chartshub-assets-test-'));
  t.after(async () => {
    if (path.dirname(path.resolve(directory)) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('chartshub-assets-test-')) throw Error('Unexpected temporary test directory');
    await fs.rm(directory, { recursive: true, force: true });
  });
  await fs.mkdir(path.join(directory, 'ui'));
  await fs.mkdir(path.join(directory, 'private'));
  await fs.writeFile(path.join(directory, 'private', 'main-only.js'), 'private main-process asset');
  await fs.symlink(path.join(directory, 'private'), path.join(directory, 'ui', 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(assetPath(directory, 'chartshub-companion://app/ui/linked/main-only.js'), null);
});
test('companion IPC requires the known window and its local main frame', () => {
  const frame = { url: 'chartshub-companion://app/ui/index.html' }, web = { mainFrame: null }; web.mainFrame = frame;
  const win = { isDestroyed: () => false, webContents: web };
  assert.equal(trustedSender({ sender: web, senderFrame: frame }, win, 'index.html'), true);
  assert.equal(trustedSender({ sender: {}, senderFrame: frame }, win, 'index.html'), false);
  assert.equal(trustedSender({ sender: web, senderFrame: { ...frame } }, win, 'index.html'), false);
  frame.url = 'https://chartshub.ca/'; assert.equal(trustedSender({ sender: web, senderFrame: frame }, win, 'index.html'), false);
});
test('companion command validation rejects unknown widgets, states and writes', () => {
  assert.equal(validCommand('widget.enabled', { id: 'title', enabled: false }, ['title']), true);
  assert.equal(validCommand('widget.enabled', { id: 'other', enabled: true }, ['title']), false);
  assert.equal(validCommand('widget.enabled', { id: 'title', enabled: 1 }, ['title']), false);
  assert.equal(validCommand('mock.state', { state: 'playing' }, []), true);
  assert.equal(validCommand('mock.state', { state: 'bad' }, []), false);
  assert.equal(validCommand('write-file', { path: 'anything' }, []), false);
  assert.equal(validCommand('mock.next', { unexpected: true }, []), false);
});

test('optional game widgets accept independent explicit flags and a revision, never installation targets', () => {
  for (const accuracy of [true, false]) for (const lyrics of [true, false]) assert.equal(validCommand('gameWidgets.configure', { revision: 0, accuracy, lyrics }, []), true);
  for (const payload of [null, [], {}, { revision: 0, accuracy: true }, { revision: 0, accuracy: 1, lyrics: false }, { revision: -1, accuracy: true, lyrics: true }, { revision: 0, accuracy: true, lyrics: true, path: 'C:/Game' }]) assert.equal(validCommand('gameWidgets.configure', payload, []), false);
  assert.equal(validCommand('gameWidgets.check', { revision: 0 }, []), true);
  for (const payload of [{}, { revision: 1, root: 'C:/Game' }, { revision: 1.5 }, { revision: -1 }]) assert.equal(validCommand('gameWidgets.check', payload, []), false);
  for (const name of ['gameWidgets.openPackage', 'gameWidgets.prerequisites', 'quickImport.openPackage', 'quickImport.setup', 'quickImport.prerequisites', 'quickImport.release']) {
    assert.equal(validCommand(name, {}, []), true);
    assert.equal(validCommand(name, { path: 'C:/Game', url: 'https://other.test' }, []), false);
    assert.equal(validCommand(name, [], []), false);
    assert.equal(validCommand(name, { install: true }, []), false);
  }
  assert.equal(validCommand('gameWidgets.install', {}, []), false);
});

test('capture IPC accepts only named TikTok chroma colors, legacy flags and empty player actions', () => {
  for (const command of ['capture.player', 'capture.tiktok']) {
    for (const payload of [undefined, null, {}]) assert.equal(validCommand(command, payload, []), true);
    for (const payload of [[], false, { enabled: true }, { path: 'private.wav' }, { play: true }, { windowId: 1 }, { url: 'https://other.test' }]) assert.equal(validCommand(command, payload, []), false);
  }
  for (const chromaKey of [true, false]) assert.equal(validCommand('capture.tiktok', { chromaKey }, []), true);
  for (const chromaColor of ['green', 'blue', 'magenta']) assert.equal(validCommand('capture.tiktok', { chromaColor }, []), true);
  for (const payload of [{ chromaKey: 1 }, { chromaKey: 'green' }, { chromaKey: true, color: '#00ff00' },
    { chromaKey: true, chromaColor: 'blue' }, ...[null, 0, [], {}, '#00FF00', 'Blue', 'constructor', 'url(https://example.invalid/)'].map(chromaColor => ({ chromaColor }))]) {
    assert.equal(validCommand('capture.tiktok', payload, []), false);
  }
  assert.equal(validCommand('capture.player', { chromaKey: true }, []), false);
  assert.equal(validCommand('capture.player', { chromaColor: 'blue' }, []), false);
  const appearance = { backgroundColor: '#12345680', textColor: '#abcdef', fontFamily: 'consolas', fontSize: 18 };
  for (const panel of ['catalogue', 'filters', 'player']) assert.equal(validCommand('panels.appearance', { revision: 0, panel, appearance }, []), true);
  for (const payload of [{ revision: 0, panel: 'overlay', appearance }, { revision: -1, panel: 'player', appearance },
    { revision: 0, panel: 'player', appearance, path: 'private.json' }, { revision: 0, panel: 'player', appearance: { ...appearance, fontFamily: 'url(x)' } }]) {
    assert.equal(validCommand('panels.appearance', payload, []), false);
  }
});

test('filter IPC accepts bounded full settings and prohibits renderer filesystem targets', () => {
  const settings = { enabled: false, saturation: 1, contrast: 1, gamma: 1, exposure: 0, sharpness: 0, vignette: 0 };
  assert.equal(validCommand('filters.settings', { settings }, []), true);
  for (const patch of [{ enabled: 1 }, { saturation: Infinity }, { gamma: .49 }, { contrast: 2.01 }, { sharpness: -1 }, { exposure: 2.01 }, { vignette: '1' }, { path: 'arbitrary.ini' }]) assert.equal(validCommand('filters.settings', { settings: { ...settings, ...patch } }, []), false);
  assert.equal(validCommand('filters.settings', { settings: { enabled: true } }, []), false);
  assert.equal(validCommand('filters.settings', { settings, path: 'arbitrary.ini' }, []), false);
  for (const command of ['filters.chooseRoot', 'filters.install', 'filters.restore', 'filters.refresh', 'filters.openPanel']) {
    assert.equal(validCommand(command, undefined, []), true);
    assert.equal(validCommand(command, { path: 'arbitrary-game' }, []), false);
  }
  assert.equal(validCommand('filters.widget', { enabled: true }, []), true);
  assert.equal(validCommand('filters.widget', { enabled: true, width: 500 }, []), false);
});

test('filter mini widget is permitted only filter controls and opening the main panel', () => {
  const frame = { url: 'chartshub-companion://app/ui/filters-widget.html' };
  const webContents = { mainFrame: frame };
  const window = { webContents, isDestroyed: () => false };
  const event = { sender: webContents, senderFrame: frame };
  for (const command of ['filters.settings', 'filters.openPanel', 'reshade.command']) assert.equal(trustedFiltersWidgetCommand(event, window, command), true);
  for (const command of ['filters.chooseRoot', 'filters.install', 'filters.restore', 'filters.refresh', 'filters.widget', 'reshade.chooseRoot', 'reshade.install', 'reshade.refresh', 'reshade.setupPrepare', 'reshade.setupInstall', 'reshade.setupCancel', 'library.openFolder', 'library.compareDuplicates', 'library.chooseDuplicate', 'library.prepareCleanup', 'library.recycleDuplicates', 'library.forceRecycleDuplicate', 'profile.save', 'profile.apply', 'profile.delete', 'widget.locked', 'overlay.enabled']) assert.equal(trustedFiltersWidgetCommand(event, window, command), false);
  assert.equal(trustedFiltersWidgetCommand({ ...event, senderFrame: { ...frame } }, window, 'filters.settings'), false);
  frame.url = 'chartshub-companion://app/ui/overlay.html';
  assert.equal(trustedFiltersWidgetCommand(event, window, 'filters.settings'), false);
});

test('ReShade IPC accepts bounded control messages and denies filesystem/network payloads', () => {
  for (const payload of [{ action: 'enabled', enabled: true }, { action: 'technique', id: 't:abc123', enabled: false }, { action: 'selectEffect', effect: 'Bloom.fx' }, { action: 'uniform', id: 'u_42', values: [0, .25, true] }, { action: 'save' }]) assert.equal(validCommand('reshade.command', payload, []), true);
  for (const payload of [null, { action: 'install' }, { action: 'enabled', enabled: 1 }, { action: 'save', path: 'preset.ini' }, { action: 'technique', id: '../dll', enabled: true }, { action: 'selectEffect', effect: 'unsafe\nvalue' }, { action: 'uniform', id: 'u1', values: [] }, { action: 'uniform', id: 'u1', values: [NaN] }, { action: 'uniform', id: 'u1', values: ['.5'] }, { action: 'uniform', id: 'u1', values: new Array(17).fill(0) }, { action: 'uniform', id: 'u1', values: [1], path: 'shader.fx' }]) assert.equal(validCommand('reshade.command', payload, []), false);
  for (const name of ['reshade.chooseRoot', 'reshade.install', 'reshade.refresh']) {
    assert.equal(validCommand(name, undefined, []), true);
    assert.equal(validCommand(name, { path: 'other-game' }, []), false);
  }
});

test('ReShade setup IPC permits only the explicit optional-pack flag and no renderer target', () => {
  for (const includeStarterEffects of [true, false]) assert.equal(validCommand('reshade.setupPrepare', { includeStarterEffects }, []), true);
  for (const payload of [undefined, null, {}, { includeStarterEffects: 1 }, { includeStarterEffects: false, path: 'other-game' }, { includeStarterEffects: true, url: 'https://other.test/setup.exe' }]) assert.equal(validCommand('reshade.setupPrepare', payload, []), false);
  for (const name of ['reshade.setupInstall', 'reshade.setupCancel']) {
    assert.equal(validCommand(name, undefined, []), true);
    assert.equal(validCommand(name, { path: 'other-game' }, []), false);
  }
});

test('Clone Hero commands accept modes and native file selection only', () => {
  for (const mode of ['live', 'mock']) assert.equal(validCommand('clonehero.mode', { mode }, []), true);
  for (const payload of [{ mode: 'other' }, { mode: 'live', path: 'private.txt' }, null]) assert.equal(validCommand('clonehero.mode', payload, []), false);
  for (const name of ['clonehero.chooseFile', 'clonehero.detect']) {
    assert.equal(validCommand(name, undefined, []), true);
    assert.equal(validCommand(name, { path: 'private.txt' }, []), false);
  }
});

test('font size commands validate the widget, revision and finite bounds', () => {
  const command = payload => validCommand('widget.fontSize', payload, ['song-charter']);
  for (const fontSize of [8, 14, 32.5, 200]) assert.equal(command({ id: 'song-charter', revision: 0, fontSize }), true);
  for (const fontSize of [0, 7, 201, NaN, Infinity, '24', null]) assert.equal(command({ id: 'song-charter', revision: 0, fontSize }), false);
  assert.equal(command({ id: 'unknown', revision: 0, fontSize: 24 }), false);
  assert.equal(command({ id: 'song-charter', revision: -1, fontSize: 24 }), false);
  assert.equal(command({ id: 'song-charter', revision: 0, fontSize: 24, color: '#ffffff' }), false);
});

test('builder commands reject invalid coordinates, duplicate identities and unsupported visibility', () => {
  const item = { id: 'title', x: 20, y: 30, width: 300, height: 60 };
  const layout = items => ({ revision: 0, items });
  const valid = payload => validCommand('widget.layout', payload, ['title', 'artist']);
  assert.equal(valid(layout([item])), true);
  for (const patch of [{ x: -1 }, { y: Infinity }, { x: NaN }, { width: 23 }, { height: 15 }, { x: 1200 }, { y: 710 }, { id: 'unknown' }, { config: {} }]) {
    assert.equal(valid(layout([{ ...item, ...patch }])), false);
  }
  assert.equal(valid(layout([item, item])), false);
  assert.equal(valid(layout([])), false);
  assert.equal(valid({ revision: 0.5, items: [item] }), false);
  assert.equal(valid({ revision: -1, items: [item] }), false);
  assert.equal(validCommand('widget.visibility', { revision: 0, id: 'title', game: true, gameplayVisibility: [] }, ['title']), true);
  assert.equal(validCommand('widget.visibility', { revision: 0, id: 'title', game: true, stream: false }, ['title']), true);
  for (const gameplayVisibility of [undefined, null]) {
    assert.equal(validCommand('widget.visibility', { revision: 0, id: 'title', game: true, gameplayVisibility }, ['title']), false, 'Only absence preserves existing states');
  }
  for (const gameplayVisibility of [['menu'], ['playing', 'playing'], ['playing', 'paused', 'results'], 'playing']) {
    assert.equal(validCommand('widget.visibility', { revision: 0, id: 'title', game: true, gameplayVisibility }, ['title']), false);
  }
  assert.equal(validCommand('editor.undo', undefined, []), true);
  assert.equal(validCommand('editor.redo', { unexpected: true }, []), false);
});

test('theme command routing validates preset, token, widget and revision identities', () => {
  assert.equal(validCommand('theme.preset', { revision: 0, id: 'neon' }, []), true);
  assert.equal(validCommand('theme.preset', { revision: 0, id: 'unknown' }, []), false);
  assert.equal(validCommand('theme.color', { revision: 0, token: 'text', color: 'rgb(20 30 40 / 50%)' }, []), true);
  assert.equal(validCommand('theme.color', { revision: 0, token: 'backgroundImage', color: '#fff' }, []), false);
  assert.equal(validCommand('theme.color', { revision: -1, token: 'text', color: '#fff' }, []), false);
  assert.equal(validCommand('theme.color', { revision: 0, token: 'text', color: 'x'.repeat(129) }, []), false);
  assert.equal(validCommand('theme.effects', { revision: 0, effects: { css: 'anything' } }, []), false);
  assert.equal(validCommand('widget.appearance', { revision: 0, id: 'title', style: { colorMode: 'custom', color: '#f09' } }, ['title']), true);
  assert.equal(validCommand('widget.appearance', { revision: 0, id: 'title', style: { entranceAnimation: 'zoom-in' } }, ['title']), true);
  assert.equal(validCommand('widget.appearance', { revision: 0, id: 'title', style: { entranceAnimation: 'letter-wave', letterColors: ['#8e20C0', null, '#FF800040'] } }, ['title']), true);
  for (const [entranceAnimation, animationSpeed] of [['pulse', 0.5], ['sway', 1.25], ['bounce', 2]]) {
    assert.equal(validCommand('widget.appearance', { revision: 0, id: 'title', style: { entranceAnimation, animationLoop: true, animationSpeed } }, ['title']), true);
  }
  for (const style of [{ animationLoop: 'true' }, { animationLoop: null }, { animationSpeed: '1' }, { animationSpeed: Infinity }, { animationSpeed: 0.49 }, { animationSpeed: 2.01 }]) {
    assert.equal(validCommand('widget.appearance', { revision: 0, id: 'title', style }, ['title']), false);
  }
  for (const letterColors of [null, undefined, '#123456', Array(1), Array(513).fill(null), ['red;position:fixed']]) {
    assert.equal(validCommand('widget.appearance', { revision: 0, id: 'title', style: { letterColors } }, ['title']), false);
  }
  assert.equal(validCommand('widget.appearance', { revision: 0, id: 'title', style: { entranceAnimation: 'slide-up;position:fixed' } }, ['title']), false);
  assert.equal(validCommand('widget.appearance', { revision: 0, id: 'other', style: {} }, ['title']), false);
  assert.equal(validCommand('widget.appearance', { revision: 0, id: 'title', style: { backgroundImage: 'url(x)' } }, ['title']), false);
});
test('existing application menu can open Companion without removing catalogue commands', () => {
  const { applicationMenu } = require('../app-menu'); let calls = 0;
  const menu = applicationMenu({ language: 'fr', companion: () => calls++ });
  menu.find(item => item.label === 'Tableau de bord').click();
  assert.equal(calls, 1); assert.ok(menu.some(item => item.label === 'Catalogue'));
});

async function hostFixture(t, { catalogueClient, downloadWorker, filtersService, reshadeService, reshadeSetupService, prepareData, embedded = false, measurementOptions = {} } = {}) {
  const fs = require('node:fs/promises'), os = require('node:os');
  const { EventEmitter } = require('node:events');
  const Module = require('node:module');
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'chartshub-host-test-'));
  const windows = [], views = [], attached = [], handlers = new Map(), copied = [], opened = [], openedUrls = [], menus = [];
  const visibilityListeners = new Set();
  let embeddedVisible = false, emitLiveState;
  function setEmbeddedVisible(value) {
    if (embeddedVisible === value) return;
    embeddedVisible = value;
    for (const listener of visibilityListeners) listener(value);
  }
  let activations = 0;
  let localProtocol;
  const dialog = { showOpenDialog: async () => ({ canceled: true, filePaths: [] }), showMessageBox: async () => ({ response: 0 }) };
  class Window extends EventEmitter {
    constructor(options) {
      super(); this.options = options; this.destroyed = false; this.visible = false;
      this.webContents = new EventEmitter();
      Object.assign(this.webContents, {
        mainFrame: { url: '' }, isLoading: () => false, isDestroyed: () => this.destroyed, getURL() { return this.mainFrame.url; }, messages: [], send(channel, value) { this.messages.push({ channel, value: structuredClone(value) }); }, setWindowOpenHandler() {}
      });
      this.webContents.executeJavaScript = async source => { this.backgroundScript = source; };
      windows.push(this);
    }
    async loadURL(url) { this.webContents.mainFrame.url = url; }
    isDestroyed() { return this.destroyed; }
    destroy() { if (!this.destroyed) { this.destroyed = true; this.visible = false; this.emit('closed'); } }
    close() { this.destroy(); }
    show() { assert.equal(this.destroyed, false); this.visible = true; this.emit('show'); }
    showInactive() { this.inactiveShows = (this.inactiveShows ?? 0) + 1; this.show(); }
    hide() { this.visible = false; }
    isVisible() { return this.visible; }
    isMinimized() { return this.minimized === true; }
    minimize() { this.minimized = true; this.emit('minimize'); }
    restore() { this.minimized = false; this.emit('restore'); }
    getNormalBounds() { return this.normalBounds ?? { x: 40, y: 80, width: this.options.width, height: this.options.height }; }
    focus() { this.focusCalls = (this.focusCalls ?? 0) + 1; }
    setMenuBarVisibility() {}
    setIgnoreMouseEvents() {}
    setAlwaysOnTop(value, level) { this.alwaysOnTop = { value, level }; }
    setBackgroundColor(value) { this.backgroundColor = value; }
  }
  class ContentsView {
    constructor(options) {
      this.options = options; this.visible = true;
      const contents = this.webContents = new EventEmitter();
      let destroyed = false;
      Object.assign(contents, {
        mainFrame: { url: '' }, isLoading: () => false, isDestroyed: () => destroyed, getURL() { return this.mainFrame.url; }, send() {}, setWindowOpenHandler() {},
        async loadURL(url) { contents.mainFrame.url = url; },
        close() { if (!destroyed) { destroyed = true; contents.emit('destroyed'); } }
      });
      views.push(this);
    }
    setVisible(value) { this.visible = value; }
  }
  const owner = embedded ? new Window({ title: 'ChartsHub shell' }) : null;
  const app = new EventEmitter();
  app.getPath = () => directory; app.quit = () => {};
  const localSession = new EventEmitter();
  Object.assign(localSession, {
    setPermissionRequestHandler() {}, setPermissionCheckHandler() {},
    protocol: { async handle(_scheme, handler) { localProtocol = handler; }, unhandle() {} }
  });
  const captureSession = new EventEmitter();
  captureSession.setPermissionRequestHandler = handler => { captureSession.requestPermission = handler; };
  captureSession.setPermissionCheckHandler = handler => { captureSession.checkPermission = handler; };
  captureSession.webRequest = { onBeforeRequest(handler) { captureSession.beforeRequest = handler; } };
  const shell = { async openPath(value) { opened.push(value); return ''; }, async openExternal(value) { openedUrls.push(value); }, async trashItem() { throw Error('No native recycling in tests'); } };
  const electron = {
    app, BrowserWindow: Window, WebContentsView: ContentsView,
    clipboard: { writeText(value) { copied.push(value); } },
    dialog, shell, Menu: { buildFromTemplate(template) { return { popup(options) { menus.push({ template, options }); }, closePopup() {} }; } },
    ipcMain: { handle(name, handler) { handlers.set(name, handler); }, removeHandler(name) { handlers.delete(name); } },
    protocol: { registerSchemesAsPrivileged() {} },
    session: { fromPartition(name) { if (name === 'chartshub-tiktok-capture') return captureSession; assert.equal(name, 'companion-local'); return localSession; } },
    net: { fetch() { throw Error('Unexpected network access'); } },
    screen: { getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }) }
  };
  const hostPath = require.resolve('../companion/host.cjs');
  const previous = require.cache[hostPath], originalLoad = Module._load;
  let createCompanionHost;
  try {
    delete require.cache[hostPath];
    Module._load = function (request, ...args) {
      if (request === 'electron') return electron;
      const value = originalLoad.call(this, request, ...args);
      if (request !== './song-visuals.cjs' || args[0]?.filename !== hostPath) return value;
      return { createSongVisuals(options) { emitLiveState = options.onChange; return value.createSongVisuals(options); } };
    };
    ({ createCompanionHost } = require(hostPath));
  } finally {
    Module._load = originalLoad;
    if (previous) require.cache[hostPath] = previous; else delete require.cache[hostPath];
  }
  if (prepareData) await prepareData(directory);
  const host = await createCompanionHost({ dataDirectory: directory, catalogueClient, downloadWorker, cloneHeroCandidates: [], cloneHeroProcessProbe: async () => ({ running: null, sessions: [] }), filtersService, reshadeService, reshadeSetupService, ...measurementOptions,
    ...(embedded ? { embedded: { ownerWindow: owner, attachView: view => attached.push(view), activate: () => { activations++; setEmbeddedVisible(true); },
      isVisible: () => embeddedVisible, subscribeVisibility(listener) { visibilityListeners.add(listener); return () => visibilityListeners.delete(listener); } } } : {}) });
  t.after(async () => {
    await host.dispose();
    for (const window of windows) if (!window.isDestroyed()) window.destroy();
    await host.stop();
    if (path.dirname(path.resolve(directory)) !== path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('chartshub-host-test-')) throw Error('Unexpected temporary test directory');
    await fs.rm(directory, { recursive: true, force: true });
  });
  const eventFor = window => ({ sender: window.webContents, senderFrame: window.webContents.mainFrame });
  return { host, windows, views, owner, attached, activations: () => activations, app, handlers, eventFor, directory, copied, dialog, shell, opened, openedUrls, menus, captureSession, setEmbeddedVisible, emitLiveState, protocolRequest: (url, method = 'GET') => localProtocol({ url, method }) };
}

test('public Host leaves measurement files and profiles alone, rejects telemetry commands and preserves ordinary widget editing', async t => {
  const fs=require('node:fs/promises'),privateFiles=['clonehero-telemetry.json','clonehero-records.json','connector-setup/previous-receipt.json'];let serviceCalls=0;
  const unavailable=()=>{serviceCalls++;throw Error('Public Host must not access a private service');};
  const f=await hostFixture(t,{measurementOptions:{calibrationHardwareService:{snapshot:unavailable,refresh:unavailable},connectorSetupService:{snapshot:unavailable,choose:unavailable}},prepareData:async directory=>{
    for(const name of privateFiles){const file=path.join(directory,name);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,'existing private data preserved: '+name);}
  }});
  const panel=await f.host.open(),initial=structuredClone(f.host.snapshot()),invoke=(name,payload)=>f.handlers.get('companion:command')(f.eventFor(panel),name,payload);
  assert.deepEqual(initial.features,{gameplayMeasurements:false,calibrationBeta:false,gameWidgets:true});assert.equal(initial.telemetry,null);assert.equal(initial.state.performance,null);assert.equal(serviceCalls,0);
  const original=structuredClone(initial.state.widgets);
  for(const name of ['telemetry.enabled','telemetry.configure','telemetry.widgets','telemetry.sessionReset','telemetry.hardwareRefresh','telemetry.connectorChoose','telemetry.connectorPrepare','telemetry.connectorInstall','telemetry.connectorRollback','telemetry.connectorCancel','telemetry.calibrationStart','telemetry.calibrationFinish','telemetry.guide','telemetry.futureOperation']){
    const result=await invoke(name,{untrusted:'unused'});assert.equal(result.ok,false,name);assert.equal(result.code,'GAMEPLAY_MEASUREMENTS_UNAVAILABLE',name);
  }
  assert.deepEqual(f.host.snapshot().state.widgets,original);assert.equal(serviceCalls,0);assert.equal(f.openedUrls.length,0);
  const measured=new Set(['gameplay.accuracy','gameplay.combo','gameplay.fc','gameplay.progress','gameplay.comparison','session.goal','session.history']),ordinary=original.instances.filter(widget=>!measured.has(widget.type));assert.equal(ordinary.length,7);
  for(const widget of ordinary){const revision=f.host.snapshot().editor.revision;assert.equal((await invoke('widget.visibility',{revision,id:widget.id,game:!widget.visibility.game})).ok,true);assert.equal((await invoke('widget.visibility',{revision:f.host.snapshot().editor.revision,id:widget.id,game:widget.visibility.game})).ok,true);}
  assert.deepEqual(f.host.snapshot().state.widgets,original,'ordinary widgets remain editable without changing stored measurement widgets');
  // Even an old in-memory sample cannot reach either renderer projection.
  f.host.services.store.setState(state=>({...state,performance:{connected:true,phase:'playing',timing:{sampleCount:999}}}));
  assert.equal(f.host.snapshot().state.performance,null);await f.host.setOverlay(true);const overlay=f.host.getOverlay(),projection=f.handlers.get('companion:snapshot')(f.eventFor(overlay));assert.equal(projection.telemetry,null);assert.equal(projection.state.performance,null);
  for(const widget of original.instances.filter(widget=>measured.has(widget.type)))assert.equal(f.host.registry.get(widget.type).component(projection.state,widget),null,widget.type+' cannot render measurements or fallback session statistics');
  await f.host.flushPortableConfiguration();await f.host.stop();for(const name of privateFiles)assert.equal(await fs.readFile(path.join(f.directory,name),'utf8'),'existing private data preserved: '+name);assert.equal(serviceCalls,0);
});

test('an explicit private Host option preserves isolated measurement development without enabling it from truthy values',async t=>{
  const publicHost=await hostFixture(t,{measurementOptions:{gameplayMeasurements:'true',calibrationBeta:true}});const publicPanel=await publicHost.host.open();assert.equal(publicHost.host.snapshot().telemetry,null);assert.equal(publicPanel.options.webPreferences.additionalArguments.includes('--chartshub-gameplay-measurements'),false);assert.equal(publicPanel.options.webPreferences.additionalArguments.includes('--chartshub-calibration-beta'),false);await publicHost.host.dispose();
  const privateHost=await hostFixture(t,{measurementOptions:{gameplayMeasurements:true,calibrationBeta:true}});const privatePanel=await privateHost.host.open();assert.deepEqual(privateHost.host.snapshot().features,{gameplayMeasurements:true,calibrationBeta:true,gameWidgets:false});assert(privateHost.host.snapshot().telemetry);assert(privatePanel.options.webPreferences.additionalArguments.includes('--chartshub-gameplay-measurements'));assert(privatePanel.options.webPreferences.additionalArguments.includes('--chartshub-calibration-beta'));
});

test('right-click editing stays in the exact local Companion contents in tabbed and separate windows', async t => {
  for (const embedded of [false, true]) {
    const f = await hostFixture(t, { embedded }); await f.host.open();
    const contents = f.host.getPanelContents(), commands = [];
    contents.paste = () => commands.push('paste');
    contents.emit('context-menu', {}, { frame: contents.mainFrame, isEditable: true, menuSourceType: 'mouse', editFlags: { canPaste: true } });
    const menu = f.menus.at(-1); assert.ok(menu);
    assert.equal(menu.options.window, f.host.getPanel()); assert.equal(menu.options.frame, contents.mainFrame);
    menu.template.find(item => item.label === 'Coller').click(); assert.deepEqual(commands, ['paste']);
    contents.mainFrame.url = 'chartshub-companion://app/ui/overlay.html';
    menu.template.find(item => item.label === 'Coller').click(); assert.deepEqual(commands, ['paste']);
    contents.emit('context-menu', {}, { frame: contents.mainFrame, isEditable: true, editFlags: { canPaste: true } });
    assert.equal(f.menus.length, 1, 'another local page cannot reuse this view menu');
    await f.host.dispose(); assert.equal(contents.listenerCount('context-menu'), 0);
  }
});

test('OBS opens three isolated native targets and player appearance is restricted to its live frame and the main panel', async t => {
  const f = await hostFixture(t, { filtersService: fakeFiltersService() }), panel = await f.host.open();
  const invoke = (window, command, payload) => f.handlers.get('companion:command')(f.eventFor(window), command, payload);
  const initial = structuredClone(f.host.snapshot()), appearance = { backgroundColor: '#12345640', textColor: '#fedcba', fontFamily: 'georgia', fontSize: 19 };
  assert.deepEqual(Object.keys(initial.captureWindows).sort(), ['catalogue', 'filters', 'player', 'tiktok']);
  assert.ok(['catalogue', 'filters', 'player'].every(name => initial.captureWindows[name].canOpen));
  assert.equal(initial.captureWindows.tiktok.canOpen, true);
  assert.equal(initial.stream.enabled, false);
  assert.equal((await invoke(panel, 'catalogue.widget', { enabled: true })).ok, true);
  assert.equal((await invoke(panel, 'filters.widget', { enabled: true })).ok, true);
  assert.equal((await invoke(panel, 'capture.player')).ok, true);
  const player = f.host.getPlayerWidget(), catalogue = f.host.getCatalogueWidget(), filters = f.host.getFiltersWidget();
  assert.equal(new Set([player, catalogue, filters]).size, 3);
  for (const [name, window] of [['catalogue', catalogue], ['filters', filters], ['player', player]]) {
    assert.equal(window.visible, true); assert.equal(window.options.title, initial.captureWindows[name].title);
  }
  assert.equal(player.options.frame, false); assert.equal(player.options.transparent, true);
  assert.equal(player.options.backgroundColor, '#00000000'); assert.equal(player.options.focusable, true);
  assert.equal(player.options.movable, true); assert.equal(player.options.resizable, true);
  assert.deepEqual(player.alwaysOnTop, { value: true, level: 'screen-saver' });
  const playerSnapshot = f.handlers.get('companion:snapshot')(f.eventFor(player));
  assert.deepEqual(Object.keys(playerSnapshot).sort(), ['buttonMotion', 'floatingPanels', 'language', 'player']);
  assert.deepEqual(playerSnapshot.buttonMotion, { economy: false });
  f.host.setButtonMotion({ economy: false, hoverLift: 3 });
  assert.deepEqual(f.handlers.get('companion:snapshot')(f.eventFor(player)).buttonMotion, { economy: false, hoverLift: 3 });
  assert.deepEqual(Object.keys(playerSnapshot.floatingPanels.appearance), ['player']);
  assert.equal(JSON.stringify(playerSnapshot).includes(f.directory), false);
  assert.equal(playerSnapshot.player.selection, null); assert.equal(playerSnapshot.player.playing, false);
  assert.equal(player.webContents.messages.some(message => message.channel === 'companion:player-action'), false, 'opening for OBS never emits a play action');
  for (const window of [player, catalogue, filters]) assert.equal((await invoke(window, 'capture.player')).ok, false, 'capture action remains main-panel only');
  for (const name of ['catalogue', 'filters']) assert.equal((await invoke(player, 'panels.appearance', { revision: 0, panel: name, appearance })).ok, false);
  for (const window of [catalogue, filters]) assert.equal((await invoke(window, 'panels.appearance', { revision: 0, panel: 'player', appearance })).ok, false);
  await f.host.setOverlay(true);
  assert.equal((await invoke(f.host.getOverlay(), 'capture.player')).ok, false);
  assert.equal((await invoke(f.host.getOverlay(), 'panels.appearance', { revision: 0, panel: 'player', appearance })).ok, false);
  const saved = await invoke(player, 'panels.appearance', { revision: 0, panel: 'player', appearance });
  assert.equal(saved.ok, true, saved.error); assert.deepEqual(Object.keys(saved.result.appearance), ['player']);
  assert.deepEqual(saved.result.appearance.player, appearance);
  assert.deepEqual(player.webContents.messages.at(-1).value.floatingPanels, saved.result, 'live player receives only its committed appearance');
  const mainAppearance = { ...appearance, backgroundColor: '#abcdef00', fontFamily: 'consolas' };
  const mainSaved = await invoke(panel, 'panels.appearance', { revision: saved.result.revision, panel: 'player', appearance: mainAppearance });
  assert.equal(mainSaved.ok, true, mainSaved.error); assert.deepEqual(Object.keys(mainSaved.result.appearance).sort(), ['catalogue', 'filters', 'player']);
  assert.deepEqual(mainSaved.result.appearance.player, mainAppearance);
  assert.deepEqual(f.host.snapshot().player.appearance, initial.player.appearance, 'floating styling never changes the four player spectrum colors');
  for (const name of ['widgets', 'theme', 'stream']) assert.deepEqual(f.host.snapshot().state[name], initial.state[name]);
  assert.equal(f.host.snapshot().stream.enabled, false); assert.equal(f.host.snapshot().stream.url, null);
  assert.equal((await invoke(player, 'player.widget', { enabled: false })).ok, true); assert.equal(player.visible, false);
  assert.equal((await invoke(panel, 'capture.player', {})).ok, true); assert.equal(f.host.getPlayerWidget(), player);
  assert.equal(f.windows.filter(window => window.webContents.mainFrame.url.endsWith('/music-player.html')).length, 1);
  assert.equal(f.host.snapshot().player.selection, null); assert.equal(f.host.snapshot().player.playing, false);
  const titleUpdate = { prevented: false, preventDefault() { this.prevented = true; } }; player.emit('page-title-updated', titleUpdate); assert.equal(titleUpdate.prevented, true);
  player.destroy();
  assert.equal((await invoke(player, 'panels.appearance', { revision: mainSaved.result.revision, panel: 'player', appearance })).ok, false, 'destroyed player senders cannot persist appearance');
});

function fakeFiltersService() {
  const value = { rootPath: null, settings: { enabled: false, saturation: 1, contrast: 1, gamma: 1, exposure: 0, sharpness: 0, vignette: 0 }, supported: true, binaryAvailable: true, installed: false, reshadePresent: false, state: 'unconfigured', message: 'Choisissez le dossier du jeu.', error: null, running: false, busy: false, native: null };
  const calls = [];
  return { value, calls, async load() {}, status: () => structuredClone(value),
    async refresh() { calls.push('refresh'); }, async dispose() { calls.push('dispose'); },
    async selectRoot(rootPath) { value.rootPath = rootPath; value.state = 'not-installed'; calls.push('selectRoot'); },
    async setSettings(settings) { value.settings = structuredClone(settings); calls.push('setSettings'); },
    async install() { value.installed = true; calls.push('install'); },
    async restore() { value.installed = false; calls.push('restore'); }
  };
}

function fakeReShadeService() {
  const value = { rootPath: null, supported: true, binaryAvailable: true, installed: false, running: false, connected: true, busy: false, state: 'ready', message: 'ReShade connecté.', error: null, catalog: { enabled: true, preset: path.join('private', 'my-preset.ini'), selectedEffect: null, techniques: [{ id: 't1', name: 'Bloom', label: 'Bloom', effect: 'Bloom.fx', enabled: false }], uniforms: [] } };
  const calls = [];
  return { value, calls, async load() {}, status: () => structuredClone(value), async refresh() {}, async dispose() {},
    async selectRoot(rootPath) { value.rootPath = rootPath; calls.push('selectRoot'); },
    async install() { value.installed = true; calls.push('install'); },
    async command(payload) { calls.push(structuredClone(payload)); if (payload.action === 'enabled') value.catalog.enabled = payload.enabled; }
  };
}

function fakeReShadeSetupService(reshadeService) {
  const value = { state: 'idle', busy: false, rootPath: null, includeStarterEffects: false, version: '6.8.0', message: 'À préparer.', error: null, progress: null, files: [] };
  const calls = [];
  return { value, calls, async load() {}, status: () => structuredClone(value), async dispose() {},
    async prepare(options) { calls.push({ action: 'prepare', ...options }); Object.assign(value, { state: 'ready', rootPath: reshadeService.status().rootPath, includeStarterEffects: options.includeStarterEffects, files: ['dxgi.dll', 'ChartsHubReShade.addon64'] }); },
    async install() { calls.push({ action: 'install' }); value.state = 'complete'; },
    async cancel() { calls.push({ action: 'cancel' }); value.state = 'idle'; value.busy = false; value.files = []; }
  };
}

test('embedded Companion trusts only its exact local contents and publishes no state into the shell', async t => {
  const f = await hostFixture(t, { embedded: true });
  const beforeQuit = f.app.listenerCount('before-quit');
  const [first, second] = await Promise.all([f.host.open(), f.host.open()]);
  assert.equal(first, f.owner); assert.equal(second, f.owner);
  assert.equal(f.windows.length, 1, 'opening a tab must not create another BrowserWindow');
  assert.equal(f.views.length, 1); assert.deepEqual(f.attached, [f.host.getPanelView()]);
  const contents = f.host.getPanelContents(), panelEvent = { sender: contents, senderFrame: contents.mainFrame };
  assert.equal(contents, f.host.getPanelView().webContents);
  assert.notEqual(contents, f.owner.webContents);
  assert.equal(f.app.listenerCount('before-quit'), beforeQuit);
  assert.equal(beforeQuit, 0, 'the embedding application owns shutdown');
  let shellUpdates = 0, panelUpdates = 0;
  f.owner.webContents.send = () => { shellUpdates++; };
  contents.send = () => { panelUpdates++; };
  f.owner.webContents.mainFrame.url = contents.mainFrame.url;
  const snapshot = f.handlers.get('companion:snapshot'), command = f.handlers.get('companion:command');
  assert.ok(snapshot(panelEvent));
  assert.equal(snapshot(f.eventFor(f.owner)), null, 'a shared URL does not grant the shell native access');
  assert.equal((await command(f.eventFor(f.owner), 'mock.next')).ok, false);
  assert.equal((await command({ sender: contents, senderFrame: { ...contents.mainFrame } }, 'mock.next')).ok, false);
  assert.equal((await command(panelEvent, 'mock.next')).ok, true);
  assert.ok(panelUpdates > 0); assert.equal(shellUpdates, 0);
  await f.host.setFiltersWidget(true);
  const priorActivations = f.activations();
  assert.equal((await command(f.eventFor(f.host.getFiltersWidget()), 'filters.openPanel')).ok, true);
  assert.equal(f.activations(), priorActivations + 1); assert.equal(f.views.length, 1);
  assert.equal((await command(f.eventFor(f.host.getFiltersWidget()), 'reshade.setupPrepare', { includeStarterEffects: false })).ok, false);
  const dispose = f.host.dispose(); assert.equal(f.host.dispose(), dispose); await dispose;
  assert.equal(contents.isDestroyed(), true); assert.equal(f.owner.isDestroyed(), false);
  assert.equal(f.handlers.has('companion:command'), false);
});

test('inactive dashboard activity is reduced and only changed widgets repaint the overlay', async t => {
  for (const embedded of [false, true]) {
    const f = await hostFixture(t, { embedded, filtersService: fakeFiltersService(), reshadeService: fakeReShadeService() });
    const panel = await f.host.open();
    const contents = f.host.getPanelContents(), dashboardUpdates = [];
    assert.equal((embedded ? f.host.getPanelView() : panel).options.webPreferences.backgroundThrottling, true);
    contents.send = (channel, value) => { if (channel === 'companion:changed') dashboardUpdates.push(value); };
    await f.host.setOverlay(true);
    const overlay = f.host.getOverlay();
    f.host.integration.transition('playing');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(overlay.visible, true);
    assert.equal(overlay.options.webPreferences.backgroundThrottling, false);

    if (embedded) f.setEmbeddedVisible(false); else panel.minimize();
    dashboardUpdates.length = 0;
    f.host.integration.transition('paused');
    const hiddenUpdates = overlay.webContents.messages.length;
    for (let i = 0; i < 20; i++) f.emitLiveState();
    assert.equal(dashboardUpdates.length, 0);
    assert.equal(overlay.webContents.messages.length - hiddenUpdates, 0);
    assert.equal(overlay.webContents.messages.at(-1).value.state.gameplay.state, 'paused');
    assert.deepEqual(Object.keys(overlay.webContents.messages.at(-1).value).sort(), ['language', 'state', 'telemetry']);

    if (embedded) f.setEmbeddedVisible(true); else panel.restore();
    assert.equal(dashboardUpdates.length, 1);
    assert.equal(dashboardUpdates[0].state.gameplay.state, 'paused');
    dashboardUpdates.length = 0;
    const visibleUpdates = overlay.webContents.messages.length;
    for (let i = 0; i < 20; i++) f.emitLiveState();
    assert.equal(dashboardUpdates.length, 0);
    assert.equal(overlay.webContents.messages.length - visibleUpdates, 0);
    await new Promise(resolve => setTimeout(resolve, 120));
    assert.equal(dashboardUpdates.length, 1);

    panel.isFocused = () => false;
    f.host.integration.transition('playing');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(overlay.webContents.messages.at(-1).value.state.gameplay.state, 'playing');
    assert.equal(f.host.snapshot().state.gameplay.isChartActive, true);
    dashboardUpdates.length = 0;
    for (let i = 0; i < 20; i++) f.emitLiveState();
    await new Promise(resolve => setTimeout(resolve, 160));
    assert.equal(dashboardUpdates.length, 0, 'visible but unfocused dashboard uses the slower gameplay cadence');
    panel.isFocused = () => true;
    panel.emit('focus');
    assert.equal(dashboardUpdates.length, 1, 'refocusing delivers the current snapshot immediately');
    assert.equal(dashboardUpdates[0].state.gameplay.state, 'playing');
    await f.host.dispose();
  }
});

test('embedded tab visibility preserves active services and native pickers use the owner window', async t => {
  const reshadeService = fakeReShadeService(), reshadeSetupService = fakeReShadeSetupService(reshadeService);
  const f = await hostFixture(t, { embedded: true, reshadeService, reshadeSetupService });
  await f.host.open();
  const contents = f.host.getPanelContents(), event = { sender: contents, senderFrame: contents.mainFrame };
  const invoke = (name, payload) => f.handlers.get('companion:command')(event, name, payload);
  Object.assign(reshadeSetupService.value, { state: 'ready', files: ['dxgi.dll'] });
  await f.host.setOverlay(true); await f.host.setFiltersWidget(true);
  f.host.getPanelView().setVisible(false);
  assert.equal(f.host.snapshot().overlayEnabled, true); assert.equal(f.host.snapshot().filtersWidgetEnabled, true);
  assert.equal(reshadeSetupService.calls.some(call => call.action === 'cancel'), false);
  assert.equal((await invoke('mock.next')).ok, true, 'a hidden tab remains connected');
  let release;
  f.dialog.showOpenDialog = (owner) => { assert.equal(owner, f.owner); return new Promise(resolve => { release = resolve; }); };
  const picking = invoke('reshade.chooseRoot');
  assert.equal(typeof release, 'function');
  contents.close();
  release({ canceled: false, filePaths: [path.join(f.directory, 'late-game')] });
  assert.equal((await picking).ok, false, 'a closed contents invalidates its picker even while the owner lives');
  await f.host.stop();
  assert.equal(reshadeService.calls.includes('selectRoot'), false);
  assert.equal(f.owner.isDestroyed(), false);
  assert.equal(f.host.snapshot().overlayEnabled, false);
  assert.ok(reshadeSetupService.calls.some(call => call.action === 'cancel'));
});

test('recreating an embedded tab rejects the previous library picker even with the same owner', async t => {
  const f = await hostFixture(t, { embedded: true }); await f.host.open();
  let release;
  f.dialog.showOpenDialog = owner => { assert.equal(owner, f.owner); return new Promise(resolve => { release = resolve; }); };
  const contents = f.host.getPanelContents();
  const picking = f.handlers.get('companion:command')({ sender: contents, senderFrame: contents.mainFrame }, 'library.chooseRoot');
  contents.close(); await f.host.open();
  assert.equal(f.host.getPanel(), f.owner); assert.notEqual(f.host.getPanelContents(), contents);
  release({ canceled: false, filePaths: [f.directory] });
  assert.equal((await picking).ok, false);
  assert.equal(f.host.library.status().settings.rootPath, null);
});

test('ReShade setup stays main-only and installs only the reviewed target with the game closed', async t => {
  const reshadeService = fakeReShadeService(), reshadeSetupService = fakeReShadeSetupService(reshadeService);
  const { host, handlers, eventFor, dialog, directory } = await hostFixture(t, { reshadeService, reshadeSetupService });
  const panel = await host.open(); await host.setFiltersWidget(true); await host.setOverlay(true);
  const invoke = (window, name, payload) => handlers.get('companion:command')(eventFor(window), name, payload);
  for (const window of [host.getFiltersWidget(), host.getOverlay()]) {
    assert.equal((await invoke(window, 'reshade.setupPrepare', { includeStarterEffects: true })).ok, false);
    assert.equal((await invoke(window, 'reshade.setupInstall')).ok, false);
    assert.equal((await invoke(window, 'reshade.setupCancel')).ok, false);
  }
  assert.equal(handlers.get('companion:snapshot')(eventFor(host.getFiltersWidget())).reshadeSetup, undefined);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(directory, 'game')] });
  await invoke(panel, 'reshade.chooseRoot');
  reshadeService.value.running = true;
  assert.equal((await invoke(panel, 'reshade.setupPrepare', { includeStarterEffects: true })).ok, true, 'preparation is allowed while the game runs');
  assert.equal(host.snapshot().reshadeSetup.includeStarterEffects, true);
  assert.equal((await invoke(panel, 'reshade.setupInstall')).ok, false);
  reshadeService.value.running = null;
  assert.equal((await invoke(panel, 'reshade.setupInstall')).ok, false);
  reshadeService.value.running = false;
  reshadeService.value.rootPath = path.join(directory, 'other-game');
  assert.equal((await invoke(panel, 'reshade.setupInstall')).ok, false);
  reshadeService.value.rootPath = reshadeSetupService.value.rootPath;
  dialog.showMessageBox = async () => { throw Error('The reviewed install button must not open a second confirmation'); };
  assert.equal((await invoke(panel, 'reshade.setupInstall')).ok, true);
  assert.equal(reshadeSetupService.calls.filter(call => call.action === 'install').length, 1);
  reshadeSetupService.prepare = async () => { throw Object.assign(Error('Téléchargement officiel indisponible.'), { code: 'RESHADE_SETUP_SAFE' }); };
  assert.equal((await invoke(panel, 'reshade.setupPrepare', { includeStarterEffects: false })).error, 'Téléchargement officiel indisponible.');
});

test('closing the panel cancels preparation and invalidates pending setup installation', async t => {
  const reshadeService = fakeReShadeService(), reshadeSetupService = fakeReShadeSetupService(reshadeService);
  const { host, handlers, eventFor, directory } = await hostFixture(t, { reshadeService, reshadeSetupService });
  reshadeService.value.rootPath = path.join(directory, 'game');
  let panel = await host.open();
  const invoke = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  let finishPreparation;
  reshadeSetupService.prepare = () => { reshadeSetupService.value.state = 'preparing'; reshadeSetupService.value.busy = true; return new Promise(resolve => { finishPreparation = resolve; }); };
  const originalCancel = reshadeSetupService.cancel;
  reshadeSetupService.cancel = async () => { await originalCancel(); finishPreparation?.(); };
  const preparing = invoke('reshade.setupPrepare', { includeStarterEffects: false });
  assert.equal((await invoke('reshade.chooseRoot')).ok, false, 'the game target cannot move during preparation');
  panel.destroy(); await host.stop(); await preparing;
  assert.ok(reshadeSetupService.calls.some(call => call.action === 'cancel'));
  panel = await host.open(); await new Promise(resolve => setImmediate(resolve));
  Object.assign(reshadeSetupService.value, { state: 'ready', rootPath: reshadeService.value.rootPath, files: ['dxgi.dll'], busy: false });
  let releaseRefresh, entered;
  const refreshing = new Promise(resolve => { entered = resolve; });
  reshadeService.refresh = () => { entered(); return new Promise(resolve => { releaseRefresh = resolve; }); };
  const installing = invoke('reshade.setupInstall');
  await refreshing;
  panel.destroy(); releaseRefresh(); await host.stop();
  assert.equal((await installing).ok, false);
  assert.equal(reshadeSetupService.calls.some(call => call.action === 'install'), false);
});

test('closing the panel waits for an active ReShade installation without cancelling it', async t => {
  const reshadeService = fakeReShadeService(), reshadeSetupService = fakeReShadeSetupService(reshadeService);
  const { host, handlers, eventFor, directory } = await hostFixture(t, { reshadeService, reshadeSetupService });
  reshadeService.value.rootPath = path.join(directory, 'game');
  Object.assign(reshadeSetupService.value, { state: 'ready', rootPath: reshadeService.value.rootPath, files: ['dxgi.dll'] });
  let finishInstallation, startedInstallation;
  const started = new Promise(resolve => { startedInstallation = resolve; });
  const active = new Promise(resolve => { finishInstallation = resolve; });
  reshadeSetupService.install = async () => {
    reshadeSetupService.value.state = 'installing'; reshadeSetupService.value.busy = true;
    startedInstallation(); await active;
    reshadeSetupService.value.state = 'complete'; reshadeSetupService.value.busy = false;
  };
  reshadeSetupService.whenIdle = () => active;
  const panel = await host.open();
  const installing = handlers.get('companion:command')(eventFor(panel), 'reshade.setupInstall');
  await started;
  panel.destroy();
  let stopped = false;
  const stopping = host.stop().then(() => { stopped = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(stopped, false, 'shutdown must wait until installation commits or rolls back');
  assert.equal(reshadeSetupService.calls.some(call => call.action === 'cancel'), false);
  finishInstallation(); await stopping;
  assert.equal((await installing).ok, true);
});

test('ReShade widget controls reach the service while installation stays panel-only', async t => {
  const reshadeService = fakeReShadeService();
  const { host, handlers, eventFor } = await hostFixture(t, { reshadeService });
  const panel = await host.open();
  await host.setFiltersWidget(true); await host.setOverlay(true);
  const widget = host.getFiltersWidget();
  const invoke = (window, name, payload) => handlers.get('companion:command')(eventFor(window), name, payload);
  const snapshot = handlers.get('companion:snapshot')(eventFor(widget));
  assert.equal(snapshot.reshade.catalog.preset, 'my-preset.ini');
  assert.equal(snapshot.reshade.rootPath, undefined);
  assert.equal(snapshot.reshade.message, undefined);
  for (const name of ['reshade.chooseRoot', 'reshade.install', 'reshade.refresh']) assert.equal((await invoke(widget, name)).ok, false);
  assert.equal((await invoke(widget, 'reshade.command', { action: 'enabled', enabled: false })).ok, true);
  assert.equal(reshadeService.value.catalog.enabled, false);
  assert.equal((await invoke(widget, 'reshade.command', { action: 'technique', id: 't1', enabled: true })).ok, true);
  assert.equal((await invoke(host.getOverlay(), 'reshade.command', { action: 'save' })).ok, false);
  assert.equal((await invoke(panel, 'reshade.command', { action: 'save' })).ok, true);
  assert.ok(reshadeService.calls.some(call => call.action === 'save'));
});

test('ReShade installation confirms the addon target and discards late dialogs', async t => {
  const reshadeService = fakeReShadeService();
  const { host, handlers, eventFor, dialog, directory } = await hostFixture(t, { reshadeService });
  let panel = await host.open();
  const invoke = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(directory, 'game')] });
  assert.equal((await invoke('reshade.chooseRoot')).ok, true);
  let detail = '';
  dialog.showMessageBox = async (_owner, options) => { detail = options.detail; return { response: 0 }; };
  assert.equal((await invoke('reshade.install')).cancelled, true);
  assert.match(detail, /ChartsHubReShade\.addon64/);
  assert.ok(detail.includes(reshadeService.value.rootPath));
  assert.equal(reshadeService.calls.includes('install'), false);
  reshadeService.value.running = true;
  dialog.showMessageBox = async () => { throw Error('Should require closing the game'); };
  assert.equal((await invoke('reshade.install')).ok, false);
  reshadeService.value.running = false;
  dialog.showMessageBox = async () => ({ response: 1 });
  assert.equal((await invoke('reshade.install')).ok, true);
  assert.equal(reshadeService.calls.filter(call => call === 'install').length, 1);
  let release, entered;
  const opened = new Promise(resolve => { entered = resolve; });
  dialog.showMessageBox = () => { entered(); return new Promise(resolve => { release = resolve; }); };
  const pending = invoke('reshade.install');
  await opened;
  assert.equal((await invoke('filters.chooseRoot')).ok, false, 'native and ReShade setup dialogs cannot overlap');
  panel.destroy(); await host.stop(); panel = await host.open();
  release({ response: 1 });
  assert.equal((await pending).ok, false);
  assert.equal(reshadeService.calls.filter(call => call === 'install').length, 1);
});

test('unreadable filter settings are preserved without preventing Companion startup', async t => {
  const fs = require('node:fs/promises');
  const original = '{invalid filters settings';
  const { host, directory, handlers, eventFor } = await hostFixture(t, { prepareData: directory => fs.writeFile(path.join(directory, 'filters.json'), original) });
  const panel = await host.open();
  assert.ok(panel && !panel.isDestroyed());
  assert.equal(host.snapshot().filters.state, 'error');
  assert.equal(await fs.readFile(path.join(directory, 'filters.json'), 'utf8'), original);
  assert.equal((await handlers.get('companion:command')(eventFor(panel), 'mock.state', { state: 'playing' })).ok, true);
  assert.equal(host.snapshot().state.gameplay.state, 'playing');
});

test('filter widget has isolated reads and cannot install modules or control the click-through overlay', async t => {
  const filtersService = fakeFiltersService();
  const { host, handlers, eventFor } = await hostFixture(t, { filtersService });
  const panel = await host.open();
  const originalState = structuredClone(host.snapshot().state);
  await host.setOverlay(true);
  const invoke = (window, name, payload) => handlers.get('companion:command')(eventFor(window), name, payload);
  assert.equal((await invoke(panel, 'filters.widget', { enabled: true })).ok, true);
  const widget = host.getFiltersWidget();
  assert.notEqual(widget, host.getOverlay());
  assert.equal(widget.options.alwaysOnTop, true);
  assert.equal(host.getOverlay().options.focusable, false);
  const snapshot = handlers.get('companion:snapshot')(eventFor(widget));
  assert.deepEqual(Object.keys(snapshot).sort(), ['buttonMotion', 'filters', 'filtersWidgetEnabled', 'floatingPanels', 'language', 'reshade']);
  assert.deepEqual(snapshot.buttonMotion, { economy: false });
  assert.equal(snapshot.filters.rootPath, undefined);
  assert.equal(snapshot.filters.message, undefined);
  for (const name of ['filters.install', 'filters.restore', 'filters.chooseRoot', 'filters.refresh', 'downloads.chooseRoot']) assert.equal((await invoke(widget, name)).ok, false);
  assert.equal((await invoke(widget, 'overlay.enabled', { enabled: false })).ok, false);
  assert.equal((await invoke(host.getOverlay(), 'filters.settings', { settings: filtersService.value.settings })).ok, false);
  assert.equal((await invoke(widget, 'filters.settings', { settings: { ...filtersService.value.settings, enabled: true } })).ok, true);
  assert.equal(filtersService.value.settings.enabled, true);
  assert.equal((await invoke(widget, 'filters.openPanel')).ok, true);
  assert.equal(host.snapshot().filtersFocusRevision, 1);
  assertStateApartFromSessionClock(host.snapshot().state, originalState, 'game filters must not mutate overlay appearance or editor history');
  widget.destroy();
  assert.equal(host.snapshot().filtersWidgetEnabled, false);
  assert.equal((await invoke(widget, 'filters.settings', { settings: filtersService.value.settings })).ok, false);
});

test('filter mini widget restores its topmost level without taking focus on every show', async t => {
  const { host } = await hostFixture(t, { filtersService: fakeFiltersService() });
  await host.open(); await host.setFiltersWidget(true);
  const widget = host.getFiltersWidget();
  assert.deepEqual(widget.alwaysOnTop, { value: true, level: 'screen-saver' });
  assert.equal(widget.inactiveShows, 1); assert.equal(widget.focusCalls ?? 0, 0);
  assert.equal(widget.options.resizable, true); assert.equal(widget.options.movable, true);
  const actions = [], topmost = widget.setAlwaysOnTop.bind(widget), showInactive = widget.showInactive.bind(widget);
  widget.setAlwaysOnTop = (value, level) => { actions.push(['topmost', value, level]); topmost(value, level); };
  widget.showInactive = () => { actions.push(['showInactive']); showInactive(); };
  widget.focus = () => assert.fail('Showing the mini filter widget must not take focus from the game');
  await host.setFiltersWidget(false); assert.equal(widget.visible, false);
  topmost(false, 'normal');
  await host.setFiltersWidget(true);
  assert.equal(host.getFiltersWidget(), widget, 'A hidden widget is reused');
  assert.deepEqual(actions, [['topmost', true, 'screen-saver'], ['showInactive']]);
  assert.deepEqual(widget.alwaysOnTop, { value: true, level: 'screen-saver' });
  actions.length = 0;
  await host.setFiltersWidget(true);
  assert.deepEqual(actions, [['topmost', true, 'screen-saver'], ['showInactive']], 'An already visible widget reasserts the same level');
  widget.destroy();
  await host.setFiltersWidget(true);
  assert.notEqual(host.getFiltersWidget(), widget);
  assert.deepEqual(host.getFiltersWidget().alwaysOnTop, { value: true, level: 'screen-saver' });
  assert.equal(host.getFiltersWidget().focusCalls ?? 0, 0);
});

test('native filter installation confirms the selected target and rejects stale dialogs', async t => {
  const filtersService = fakeFiltersService();
  const { host, handlers, eventFor, dialog, directory } = await hostFixture(t, { filtersService });
  let panel = await host.open();
  const invoke = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(directory, 'game-fixture')] });
  assert.equal((await invoke('filters.chooseRoot')).ok, true);
  let confirmation;
  dialog.showMessageBox = async (_owner, options) => { confirmation = options; return { response: 0 }; };
  assert.equal((await invoke('filters.install')).cancelled, true);
  assert.match(confirmation.detail, /dxgi\.dll/);
  assert.ok(confirmation.detail.includes(filtersService.value.rootPath));
  assert.equal(filtersService.calls.includes('install'), false);
  dialog.showMessageBox = async () => ({ response: 1 });
  assert.equal((await invoke('filters.install')).ok, true);
  assert.equal(filtersService.calls.filter(call => call === 'install').length, 1);
  filtersService.value.running = true;
  assert.equal((await invoke('filters.restore')).ok, false);
  assert.equal(filtersService.calls.includes('restore'), false);
  filtersService.value.running = false;
  let release, opened;
  const waiting = new Promise(resolve => { opened = resolve; });
  dialog.showMessageBox = () => { opened(); return new Promise(resolve => { release = resolve; }); };
  const stale = invoke('filters.restore');
  await waiting;
  panel.destroy();
  await host.stop();
  panel = await host.open();
  release({ response: 1 });
  assert.equal((await stale).ok, false);
  assert.equal(filtersService.calls.includes('restore'), false);
  const selected = filtersService.value.rootPath;
  let releasePicker;
  dialog.showOpenDialog = () => new Promise(resolve => { releasePicker = resolve; });
  const picking = invoke('filters.chooseRoot');
  panel.destroy();
  await host.stop();
  releasePicker({ canceled: false, filePaths: [path.join(directory, 'other-game')] });
  assert.equal((await picking).ok, false);
  assert.equal(filtersService.value.rootPath, selected);
});

test('native Clone Hero export reaches widgets and clears them without changing the layout', async t => {
  const fs = require('node:fs/promises');
  const { WidgetRenderer } = await import('../companion/dist/widgets/engine/WidgetRenderer.js');
  const { createLocalOverlayServer } = require('../companion/stream-server.cjs');
  const { WebSocket } = require('ws');
  const { host, handlers, eventFor, directory, dialog } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const token = 'a'.repeat(64);
  const streamServer = createLocalOverlayServer({ root, token });
  const unbind = host.services.store.subscribe(() => streamServer.publish(host.snapshot().state));
  const streamFrames = [];
  let socket;
  t.after(async () => { unbind(); socket?.terminate(); await streamServer.stop(); });
  await streamServer.start(0);
  const streamUrl = new URL(streamServer.status().url);
  socket = new WebSocket(`ws://${streamUrl.host}/events?token=${token}`, { origin: streamUrl.origin });
  socket.on('message', bytes => { const message = JSON.parse(String(bytes)); if (message.type === 'snapshot') streamFrames.push(message.state); });
  await new Promise((resolve, reject) => { socket.once('open', resolve); socket.once('error', reject); });
  const gameDirectory = path.join(directory, 'test-game');
  await fs.mkdir(gameDirectory);
  const songFile = path.join(gameDirectory, 'currentsong.txt');
  await fs.writeFile(path.join(gameDirectory, 'settings.ini'), '[streamer]\nsong_export = 1\ncustom_song_export = %s%n%a%n%c\n');
  await fs.writeFile(path.join(gameDirectory, 'songs.json'), JSON.stringify([
    { Name: 'Premonitions', Artist: 'Synestia', Charter: '<color=#FF0000>Test</color> <color=#00FF88>Charter</color>' },
    { Name: 'Second song', Artist: 'Second artist', Charter: '<color=#0088FF>Another author</color>' }
  ]));
  await fs.writeFile(songFile, 'Stale song\nStale artist\nStale charter');
  const originalWidgets = structuredClone(host.snapshot().state.widgets);
  host.integration.transition('playing');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(host.snapshot().state.nowPlaying.title, 'Signal d’aurore');
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [songFile] });
  assert.equal((await command('clonehero.chooseFile')).ok, true);
  assert.equal(host.snapshot().cloneHero.mode, 'live');
  assert.equal(host.snapshot().state.nowPlaying, null, 'old demo and stale disk title both clear');
  assert.equal((await command('mock.state', { state: 'playing' })).ok, false);
  await host.setOverlay(true);
  assert.equal((await handlers.get('companion:command')(eventFor(host.getOverlay()), 'clonehero.mode', { mode: 'mock' })).ok, false);
  const waitFor = async predicate => {
    const deadline = Date.now() + 6000;
    while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
    assert.ok(predicate(), 'native export should propagate');
  };
  await fs.writeFile(songFile, 'Premonitions\nSynestia\nTest Charter');
  await waitFor(() => host.snapshot().state.nowPlaying?.title === 'Premonitions');
  const renderer = new WidgetRenderer(host.registry);
  assert.deepEqual(renderer.renderWidgetModels(host.snapshot().state, 'game').map(widget => widget.text), ['Premonitions', 'Synestia', 'Test Charter']);
  assert.equal(host.getOverlay().visible, true);
  assert.equal(host.snapshot().state.nowPlaying.instrument, undefined);
  assert.equal(host.snapshot().state.nowPlaying.difficulty, undefined);
  const firstColors = [{ text: 'Test', color: '#ff0000' }, { text: ' ' }, { text: 'Charter', color: '#00ff88' }];
  await waitFor(() => host.snapshot().state.nowPlaying?.charterSegments?.length === 3);
  assert.deepEqual(host.snapshot().state.nowPlaying.charterSegments, firstColors);
  assert.deepEqual(renderer.renderWidgetModels(host.snapshot().state, 'game').find(widget => widget.type === 'song.charter').segments, firstColors);
  await waitFor(() => streamFrames.at(-1)?.nowPlaying?.title === 'Premonitions' && streamFrames.at(-1)?.nowPlaying?.charterSegments?.length === 3);
  const obs = streamFrames.at(-1);
  assert.equal(obs.nowPlaying.title, 'Premonitions');
  assert.deepEqual(obs.nowPlaying.charterSegments, firstColors);
  assert.ok(!JSON.stringify(obs).includes(directory));
  await fs.writeFile(songFile, 'Second song\nSecond artist\nAnother author');
  await waitFor(() => host.snapshot().state.nowPlaying?.title === 'Second song');
  await waitFor(() => streamFrames.at(-1)?.nowPlaying?.title === 'Second song' && streamFrames.at(-1)?.nowPlaying?.charterSegments?.length === 1);
  assert.deepEqual(streamFrames.at(-1).nowPlaying.charterSegments, [{ text: 'Another author', color: '#0088ff' }]);
  assert.equal((await command('widget.appearance', { revision: host.snapshot().editor.revision, id: 'song-charter', style: { useSourceColors: false, colorMode: 'custom', color: '#abcdef' } })).ok, true);
  const customCharter = renderer.renderWidgetModels(host.snapshot().state, 'game').find(widget => widget.type === 'song.charter');
  assert.equal(customCharter.segments, undefined);
  assert.equal(customCharter.style.color, '#abcdef');
  await command('editor.undo');
  assert.deepEqual(host.snapshot().state.widgets, originalWidgets);
  await fs.writeFile(songFile, '');
  await waitFor(() => host.snapshot().state.nowPlaying === null);
  assert.equal(host.getOverlay().visible, false);
  await waitFor(() => streamFrames.at(-1)?.nowPlaying === null);
  assert.deepEqual(host.snapshot().state.widgets, originalWidgets);
  assert.equal((await command('clonehero.mode', { mode: 'mock' })).ok, true);
  assert.equal((await command('mock.state', { state: 'playing' })).ok, true);
  await waitFor(() => host.snapshot().state.nowPlaying?.title === 'Signal d’aurore');
});

test('the first native Clone Hero song publishes its local album cover to Stream', async t => {
  const fs = require('node:fs/promises');
  const { once } = require('node:events');
  const { WebSocket } = require('ws');
  const { host, handlers, eventFor, directory, dialog } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const songs = path.join(directory, 'Songs');
  const chart = path.join(songs, 'Visual fixture');
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jLcoAAAAASUVORK5CYII=', 'base64');
  await fs.mkdir(chart, { recursive: true });
  await fs.writeFile(path.join(chart, 'song.ini'), '[song]\nname = Visual fixture\nartist = Test band\ncharter = Test author\n');
  await fs.writeFile(path.join(chart, 'notes.chart'), '[Song]\n{\n Resolution = 192\n}\n[ExpertSingle]\n{\n 0 = N 0 0\n}\n');
  await fs.writeFile(path.join(chart, 'album.png'), png);
  const waitFor = async (predicate, message) => {
    const deadline = Date.now() + 4000;
    while (!predicate() && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 15));
    assert.ok(predicate(), message);
  };
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [songs] });
  assert.equal((await command('library.chooseRoot')).ok, true);
  await waitFor(() => host.snapshot().library.status === 'ready', 'Songs scan should be ready');
  assert.equal(host.snapshot().library.count, 1);
  const id = 'song-artwork';
  assert.equal((await command('widget.enabled', { id, enabled: true })).ok, true);
  assert.equal((await command('widget.visibility', { id, revision: host.snapshot().editor.revision, game: false, stream: true })).ok, true);
  const allocation = await reservePort();
  await allocation.close();
  const settings = { ...host.snapshot().state.stream, port: allocation.port };
  assert.equal((await command('stream.settings', { revision: host.snapshot().editor.revision, settings })).ok, true);
  assert.equal((await command('stream.enabled', { enabled: true })).ok, true);
  const url = new URL(host.snapshot().stream.url);
  let latest;
  const socket = new WebSocket(`ws://${url.host}/events${url.search}`, { origin: url.origin });
  t.after(() => socket.terminate());
  socket.on('message', bytes => { latest = JSON.parse(String(bytes)).state; });
  await once(socket, 'open');

  const songFile = path.join(directory, 'currentsong.txt');
  await fs.writeFile(path.join(directory, 'settings.ini'), '[streamer]\nsong_export = 1\ncustom_song_export = %s%n%a%n%c\n');
  await fs.writeFile(songFile, '');
  dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [songFile] });
  assert.equal((await command('clonehero.chooseFile')).ok, true);
  await fs.writeFile(songFile, 'Visual fixture\nTest band\nTest author');
  await waitFor(() => latest?.nowPlaying?.title === 'Visual fixture', 'the native title should reach Stream');
  const firstActive = panel.webContents.messages.find(({ value }) => value.cloneHero?.status === 'active');
  assert.ok(['loading', 'ready'].includes(firstActive?.value.visuals.state), 'the active export should immediately start resolving artwork');
  await waitFor(() => latest?.artworkKey, 'the first song should publish artwork without another game event');
  assert.match(latest.artworkKey, /^[a-f0-9]{64}$/);
  const imageUrl = new URL(`/visual-media/artwork/${latest.artworkKey}${url.search}`, url);
  const response = await fetch(imageUrl);
  assert.equal(response.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), png);
});

test('closing a panel invalidates its pending Clone Hero file picker', async t => {
  const { host, handlers, eventFor, dialog } = await hostFixture(t);
  const panel = await host.open();
  let finish;
  dialog.showOpenDialog = () => new Promise(resolve => { finish = resolve; });
  const result = handlers.get('companion:command')(eventFor(panel), 'clonehero.chooseFile');
  panel.destroy();
  await host.open();
  finish({ canceled: false, filePaths: ['C:\\unselected\\currentsong.txt'] });
  assert.equal((await result).ok, false);
  assert.equal(host.snapshot().cloneHero.mode, 'mock');
});

test('font resizing preserves charter colors and layouts, rejects stale edits, undoes and persists', async t => {
  const fs = require('node:fs/promises');
  const { host, handlers, eventFor, directory } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const id = 'song-charter';
  const style = { ...host.snapshot().state.widgets.instances.find(widget => widget.id === id).style, useSourceColors: true, colorMode: 'custom', color: '#123456', glow: { enabled: true, color: '#abcdef', blur: 12 } };
  await command('widget.appearance', { revision: host.snapshot().editor.revision, id, style });
  const initial = structuredClone(host.snapshot().state);
  const revision = host.snapshot().editor.revision;
  assert.equal((await command('widget.fontSize', { revision, id, fontSize: 80 })).ok, true);
  const expected = structuredClone(initial.widgets);
  expected.instances.find(widget => widget.id === id).style.fontSize = 80;
  assert.deepEqual(host.snapshot().state.widgets, expected);
  assert.deepEqual(host.snapshot().state.stream, initial.stream);
  assert.equal((await command('widget.fontSize', { revision, id, fontSize: 8 })).code, 'STALE_REVISION');
  await host.setOverlay(true);
  assert.equal((await handlers.get('companion:command')(eventFor(host.getOverlay()), 'widget.fontSize', { revision: host.snapshot().editor.revision, id, fontSize: 8 })).ok, false);
  await command('editor.undo');
  assert.deepEqual(host.snapshot().state.widgets, initial.widgets);
  await command('editor.redo');
  assert.deepEqual(host.snapshot().state.widgets, expected);
  const nextRevision = host.snapshot().editor.revision;
  await command('widget.fontSize', { revision: nextRevision, id, fontSize: 80 });
  assert.equal(host.snapshot().editor.revision, nextRevision, 'unchanged size does not add history');
  await host.stop();
  const stored = JSON.parse(await fs.readFile(path.join(directory, 'settings.json'), 'utf8'));
  assert.deepEqual(stored.widgets, expected.instances);
});

test('builder group edits are atomic, undoable and reject stale revisions without changing gameplay', async t => {
  const { host, handlers, eventFor } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const initial = structuredClone(host.snapshot().state.widgets.instances);
  const items = initial.slice(0, 2).map(widget => ({ id: widget.id, x: widget.position.x + 80, y: widget.position.y - 40, ...widget.size }));
  assert.equal((await command('widget.layout', { revision: 0, items })).ok, true);
  assert.deepEqual(host.snapshot().editor, { revision: 1, canUndo: true, canRedo: false });
  const moved = structuredClone(host.snapshot().state.widgets.instances);
  assert.equal(moved[0].position.x, initial[0].position.x + 80);
  assert.equal(moved[1].position.x, initial[1].position.x + 80);
  assert.equal(host.snapshot().state.gameplay.state, 'menu');
  assert.equal(host.snapshot().state.nowPlaying, null);
  assert.equal((await command('widget.layout', { revision: 0, items })).code, 'STALE_REVISION');
  assert.deepEqual(host.snapshot().state.widgets.instances, moved);
  await command('widget.layout', { revision: 1, items });
  assert.equal(host.snapshot().editor.revision, 1, 'no-op does not create a new action');
  await command('editor.undo');
  assert.deepEqual(host.snapshot().state.widgets.instances, initial);
  assert.deepEqual(host.snapshot().editor, { revision: 2, canUndo: false, canRedo: true });
  await command('editor.redo');
  assert.deepEqual(host.snapshot().state.widgets.instances, moved);
  await command('editor.undo');
  await command('widget.enabled', { id: 'song-title', enabled: false });
  assert.equal(host.snapshot().editor.canRedo, false, 'new edit discards previous redo branch');
  const revision = host.snapshot().editor.revision;
  await command('editor.redo');
  assert.equal(host.snapshot().editor.revision, revision, 'empty redo is a no-op');
});

test('Accuracy options are revisioned, undoable, saved with profiles and restricted to the exact widget type',async t=>{
 const {host,handlers,eventFor,directory}=await hostFixture(t),panel=await host.open(),command=(name,payload)=>handlers.get('companion:command')(eventFor(panel),name,payload),revision=()=>host.snapshot().editor.revision;
 const id='gameplay-accuracy',config={fields:['lastOffsetMs','meanOffsetMs'],showTitle:false,showCoverage:false},initial=structuredClone(host.snapshot().state.widgets.instances);
 assert.equal((await command('widget.accuracy',{revision:revision(),id:'song-title',config})).ok,false);
 const before=revision();assert.equal((await command('widget.accuracy',{revision:before,id,config})).ok,true);assert.equal(revision(),before+1);assert.deepEqual(host.snapshot().state.widgets.instances.find(w=>w.id===id).config,config);
 assert.equal((await command('widget.accuracy',{revision:before,id,config:{}})).code,'STALE_REVISION');
 assert.deepEqual(host.snapshot().state.widgets.instances.filter(w=>w.id!==id),initial.filter(w=>w.id!==id));
 await command('editor.undo');assert.deepEqual(host.snapshot().state.widgets.instances,initial);await command('editor.redo');
 const saved=await command('profile.save',{revision:revision(),profilesRevision:host.snapshot().profiles.revision,name:'Accuracy compact'});assert.equal(saved.ok,true);
 await command('widget.accuracy',{revision:revision(),id,config:{}});assert.equal((await command('profile.apply',{revision:revision(),profilesRevision:host.snapshot().profiles.revision,id:saved.result.id})).ok,true);
 assert.deepEqual(host.snapshot().state.widgets.instances.find(w=>w.id===id).config,config);
 await host.saveSettings();const stored=JSON.parse(await require('node:fs/promises').readFile(path.join(directory,'settings.json'),'utf8'));assert.deepEqual(stored.widgets.find(w=>w.id===id).config,config);
});

test('OBS destination changes preserve existing gameplay states after results and survive a settings reload', async t => {
  const fs = require('node:fs/promises');
  const { host, handlers, eventFor, directory } = await hostFixture(t), panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const id = 'gameplay-combo', before = structuredClone(host.snapshot().state.widgets.instances.find(widget => widget.id === id));
  assert.deepEqual(before.gameplayVisibility, ['idle', 'menu', 'loading', 'playing', 'paused', 'results']);
  host.integration.transition('results');
  for (const stream of [true, false]) {
    assert.equal((await command('widget.visibility', { revision: host.snapshot().editor.revision, id, game: before.visibility.game, stream })).ok, true);
    const widget = host.snapshot().state.widgets.instances.find(widget => widget.id === id);
    assert.equal(widget.visibility.stream, stream);assert.deepEqual(widget.gameplayVisibility, before.gameplayVisibility);
  }
  const revision = host.snapshot().editor.revision;
  assert.equal((await command('widget.visibility', { revision, id, game: true, gameplayVisibility: ['results'] })).ok, false);
  assert.equal(host.snapshot().editor.revision, revision, 'Explicit unsupported phases still cannot alter settings');
  assert.equal((await command('widget.visibility', { revision, id, game: true, gameplayVisibility: ['paused'] })).ok, true);
  const expected = structuredClone(host.snapshot().state.widgets.instances.find(widget => widget.id === id));
  await host.saveSettings();
  const { SettingsRepository } = await import('../companion/dist/storage/SettingsRepository.js');
  const loaded = await new SettingsRepository(path.join(directory, 'settings.json'), []).load();
  assert.deepEqual(loaded.widgets.find(widget => widget.id === id), expected);
  assert.deepEqual(expected.gameplayVisibility, ['paused']);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(directory, 'settings.json'), 'utf8')).widgets.find(widget => widget.id === id), expected);
});

test('builder visibility updates native overlay and geometry survives a flushed settings reload', async t => {
  const fs = require('node:fs/promises');
  const { host, handlers, eventFor, directory } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  for (const widget of host.snapshot().state.widgets.instances.slice(1)) await command('widget.enabled', { id: widget.id, enabled: false });
  await host.setOverlay(true);
  host.integration.transition('playing');
  await new Promise(resolve => setImmediate(resolve));
  const overlay = host.getOverlay();
  assert.equal(overlay.visible, true);
  await command('widget.visibility', { revision: host.snapshot().editor.revision, id: 'song-title', game: true, gameplayVisibility: ['paused'] });
  assert.equal(overlay.visible, false, 'playing visibility obeys its checkbox');
  host.integration.transition('paused');
  assert.equal(overlay.visible, true);
  await command('widget.visibility', { revision: host.snapshot().editor.revision, id: 'song-title', game: false, gameplayVisibility: ['paused'] });
  assert.equal(overlay.visible, false, 'game destination can be hidden independently');
  const item = { id: 'song-title', x: 176, y: 96, width: 600, height: 72 };
  assert.equal((await handlers.get('companion:command')(eventFor(overlay), 'widget.layout', { revision: host.snapshot().editor.revision, items: [item] })).ok, false);
  await command('widget.layout', { revision: host.snapshot().editor.revision, items: [item] });
  await host.stop();
  const saved = JSON.parse(await fs.readFile(path.join(directory, 'settings.json'), 'utf8'));
  const { SettingsRepository } = await import('../companion/dist/storage/SettingsRepository.js');
  const loaded = await new SettingsRepository(path.join(directory, 'settings.json'), []).load();
  assert.deepEqual(saved, loaded);
  const title = loaded.widgets.find(widget => widget.id === 'song-title');
  assert.deepEqual(title.position, { x: 176, y: 96 });
  assert.deepEqual(title.size, { width: 600, height: 72 });
  assert.deepEqual(title.gameplayVisibility, ['paused']);
  assert.deepEqual(title.visibility, { game: false, stream: false });
});

test('themes and geometry share one chronological history while presets preserve widget overrides', async t => {
  const { host, handlers, eventFor } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload = {}) => handlers.get('companion:command')(eventFor(panel), name, { revision: host.snapshot().editor.revision, ...payload });
  const history = name => handlers.get('companion:command')(eventFor(panel), name);
  const original = structuredClone(host.snapshot().state);
  assert.equal((await command('theme.preset', { id: 'neon' })).ok, true);
  assert.equal(host.snapshot().state.theme.presetId, 'neon');
  assert.deepEqual(host.snapshot().state.widgets, original.widgets);
  const item = { id: 'song-title', x: 80, y: 120, width: 600, height: 60 };
  await command('widget.layout', { items: [item] });
  await history('editor.undo');
  assert.deepEqual(host.snapshot().state.widgets, original.widgets);
  assert.equal(host.snapshot().state.theme.presetId, 'neon');
  await history('editor.undo');
  assert.deepEqual(host.snapshot().state.theme, original.theme);
  await history('editor.redo');
  await history('editor.redo');
  assert.deepEqual(host.snapshot().state.widgets.instances[0].position, { x: 80, y: 120 });
  const before = host.snapshot().state.widgets.instances[0].style;
  assert.equal((await command('widget.appearance', { id: 'song-title', style: { ...before, entranceAnimation: 'letter-wave', colorMode: 'custom', color: 'rgba(255, 79, 216, 0.5)', letterColors: ['#AA00BB', null, '#112233FF'] } })).ok, true);
  const appearance = structuredClone(host.snapshot().state.widgets.instances[0].style);
  assert.equal(appearance.entranceAnimation, 'letter-wave');
  assert.deepEqual(appearance.letterColors, ['#aa00bb', null, '#112233']);
  await command('theme.preset', { id: 'light' });
  assert.deepEqual(host.snapshot().state.widgets.instances[0].style, appearance);
  assert.deepEqual(host.snapshot().state.widgets.instances[0].position, { x: 80, y: 120 });
  assert.equal(host.snapshot().state.gameplay.state, 'menu');
  assert.equal(host.snapshot().state.nowPlaying, null);
  assert.equal((await command('widget.appearance', { id: 'song-title', style: before })).ok, true);
  assert.equal(host.snapshot().state.widgets.instances[0].style.entranceAnimation, undefined);
  assert.equal(host.snapshot().state.widgets.instances[0].style.letterColors, undefined);
  await history('editor.undo');
  assert.deepEqual(host.snapshot().state.widgets.instances[0].style, appearance);
});

test('theme payloads reject stale or unsafe changes and persist canonical colors and effects', async t => {
  const fs = require('node:fs/promises');
  const { host, handlers, eventFor, directory } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload = {}) => handlers.get('companion:command')(eventFor(panel), name, { revision: host.snapshot().editor.revision, ...payload });
  const { normalizeColor } = await import('../companion/dist/themes/normalizeColor.js');
  await command('theme.color', { token: 'text', color: 'hsl(120 100% 50% / 50%)' });
  assert.equal(host.snapshot().state.theme.colors.text, normalizeColor('hsl(120 100% 50% / 50%)'));
  const expected = structuredClone(host.snapshot().state.theme);
  const revision = host.snapshot().editor.revision;
  assert.equal((await command('theme.color', { revision: 0, token: 'text', color: '#fff' })).code, 'STALE_REVISION');
  for (const [name, payload] of [
    ['theme.color', { token: 'text', color: 'url(https://invalid.test)' }],
    ['theme.effects', { effects: { glow: { enabled: true, blur: Infinity } } }],
    ['theme.effects', { effects: { gradient: { from: 'var(--unsafe)' } } }],
    ['widget.appearance', { id: 'song-title', style: { fontSize: 10000 } }],
    ['widget.appearance', { id: 'song-title', style: { glow: { enabled: true, blur: 8, color: 'expression(x)' } } }]
  ]) assert.equal((await command(name, payload)).ok, false);
  assert.equal(host.snapshot().editor.revision, revision);
  assert.deepEqual(host.snapshot().state.theme, expected);
  await command('theme.effects', { effects: { glow: { enabled: true, blur: 12 }, gradient: { enabled: true, from: '#00ffff', to: '#ff00ff', angle: 45 } } });
  await host.setOverlay(true);
  const overlay = host.getOverlay();
  assert.equal((await handlers.get('companion:command')(eventFor(overlay), 'theme.preset', { revision: host.snapshot().editor.revision, id: 'light' })).ok, false);
  await host.stop();
  const saved = JSON.parse(await fs.readFile(path.join(directory, 'settings.json'), 'utf8'));
  assert.equal(saved.version, 3);
  assert.deepEqual(saved.theme, host.snapshot().state.theme);
  assert.equal(saved.theme.effects.gradient.angle, 45);
  assert.equal(saved.theme.effects.glow.enabled, true);
});

test('host concurrent open requests share a single panel', async t => {
  const { host, windows } = await hostFixture(t);
  const [first, second] = await Promise.all([host.open(), host.open()]);
  assert.equal(first, second);
  assert.equal(windows.length, 1);
  assert.equal(first.visible, true);
});

test('host immediate panel close and reopen leaves services connected', async t => {
  const { host } = await hostFixture(t);
  const first = await host.open();
  first.destroy();
  const second = await host.open();
  assert.notEqual(second, first);
  assert.equal(second.visible, true);
  assert.equal(host.snapshot().state.serviceHealth.cloneHero.status, 'running');
  assert.equal((await host.integration.getGameplayState()).state, 'menu');
});

test('all host stop callers wait for the same pending disconnect', async t => {
  const { host } = await hostFixture(t);
  await host.open();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const originalDisconnect = host.integration.disconnect.bind(host.integration);
  host.integration.disconnect = async () => { await gate; await originalDisconnect(); };
  let firstFinished = false, secondFinished = false;
  const first = host.stop().then(() => { firstFinished = true; });
  const second = host.stop().then(() => { secondFinished = true; });
  await new Promise(resolve => setImmediate(resolve));
  const early = { firstFinished, secondFinished };
  release();
  await Promise.all([first, second]);
  assert.deepEqual(early, { firstFinished: false, secondFinished: false });
});

test('actual overlay visibility follows gameplay and its frame cannot issue control commands', async t => {
  const { host, handlers, eventFor } = await hostFixture(t);
  const panel = await host.open();
  await host.setOverlay(true);
  const overlay = host.getOverlay();
  const snapshot = handlers.get('companion:snapshot');
  const command = handlers.get('companion:command');
  assert.equal(overlay.visible, false, 'menu is hidden');
  host.integration.transition('playing');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(overlay.visible, true, 'playing is visible');
  host.integration.transition('paused');
  assert.equal(overlay.visible, true, 'paused stays visible');
  assert.ok(snapshot(eventFor(overlay)).state);
  assert.equal((await command(eventFor(overlay), 'mock.state', { state: 'menu' })).ok, false);
  assert.equal(host.snapshot().state.gameplay.state, 'paused');
  assert.equal((await command(eventFor(panel), 'mock.state', { state: 'results' })).ok, true);
  assert.equal(overlay.visible, false, 'results hides immediately');
  host.integration.transition('playing');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(overlay.visible, true);
  host.integration.transition('menu');
  assert.equal(overlay.visible, false, 'return to menu hides synchronously');
  assert.equal(snapshot({ sender: {}, senderFrame: panel.webContents.mainFrame }), null);
});

test('overlay becomes visible when Chromium finishes loading after loadURL resolves', async t => {
  const { host, windows } = await hostFixture(t);
  await host.open();
  host.integration.transition('paused');
  const prototype = Object.getPrototypeOf(windows[0]);
  const load = prototype.loadURL;
  prototype.loadURL = async function (url) { await load.call(this, url); if (url.endsWith('overlay.html')) this.webContents.isLoading = () => true; };
  await host.setOverlay(true);
  const overlay = host.getOverlay();
  assert.equal(overlay.visible, false);
  overlay.webContents.isLoading = () => false;
  overlay.webContents.emit('did-stop-loading');
  assert.equal(overlay.visible, true);
});

test('stream command routing only allows known destinations and bounded setting routes', () => {
  const ids = ['song-title'];
  const item = { id: ids[0], x: 0, y: 0, width: 100, height: 50 };
  assert.equal(validCommand('widget.layout', { revision: 0, destination: 'stream', items: [item] }, ids), true);
  assert.equal(validCommand('widget.layout', { revision: 0, destination: 'remote', items: [item] }, ids), false);
  assert.equal(validCommand('widget.visibility', { revision: 0, id: ids[0], game: false, stream: true, gameplayVisibility: ['playing'] }, ids), true);
  assert.equal(validCommand('widget.visibility', { revision: 0, id: ids[0], game: true, stream: 'yes', gameplayVisibility: [] }, ids), false);
  assert.equal(validCommand('stream.enabled', { enabled: true }, ids), true);
  assert.equal(validCommand('stream.enabled', { enabled: true, host: '0.0.0.0' }, ids), false);
  assert.equal(validCommand('stream.copyUrl', {}, ids), true);
  assert.equal(validCommand('stream.copyUrl', { url: 'https://unexpected.test/' }, ids), false);
  assert.equal(validCommand('stream.settings', { revision: 0, settings: { port: 40000, canvas: {}, layout: [] } }, ids), true);
  assert.equal(validCommand('stream.settings', { revision: 0, settings: { root: 'C:/' } }, ids), false);
  assert.equal(validCommand('stream.settings', { revision: -1, settings: {} }, ids), false);
});

test('stream layout and visibility remain independent, undo together, and persist in version 3', async t => {
  const { host, handlers, eventFor, directory } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const edit = (name, payload) => command(name, { revision: host.snapshot().editor.revision, ...payload });
  const initial = structuredClone(host.snapshot().state);
  const item = { id: 'song-title', x: 360, y: 100, width: 700, height: 80 };
  assert.equal((await edit('widget.layout', { destination: 'stream', items: [item] })).ok, true);
  assert.deepEqual(host.snapshot().state.widgets, initial.widgets);
  assert.deepEqual(host.snapshot().state.stream.layout[0], item);
  await edit('widget.visibility', { id: item.id, game: false, stream: true, gameplayVisibility: ['playing', 'paused'] });
  assert.deepEqual(host.snapshot().state.widgets.instances[0].visibility, { game: false, stream: true });
  const configured = structuredClone(host.snapshot().state);
  await command('editor.undo');
  assert.deepEqual(host.snapshot().state.widgets.instances[0].visibility, initial.widgets.instances[0].visibility);
  assert.deepEqual(host.snapshot().state.stream.layout[0], item);
  await command('editor.undo');
  assert.deepEqual(host.snapshot().state.stream, initial.stream);
  await command('editor.redo'); await command('editor.redo');
  assert.deepEqual(host.snapshot().state.stream, configured.stream);
  assert.deepEqual(host.snapshot().state.widgets, configured.widgets);
  const revision = host.snapshot().editor.revision;
  assert.equal((await command('stream.settings', { revision: 0, settings: configured.stream })).code, 'STALE_REVISION');
  assert.equal((await edit('stream.settings', { settings: { ...configured.stream, canvas: { width: 0, height: 1080, fps: 60 } } })).ok, false);
  assert.equal(host.snapshot().editor.revision, revision);
  const next = { ...configured.stream, canvas: { width: 1920, height: 1080, fps: 30 } };
  assert.equal((await edit('stream.settings', { settings: next })).ok, true);
  assert.deepEqual(host.snapshot().state.widgets, configured.widgets);
  await host.saveSettings();
  const saved = JSON.parse(await require('node:fs/promises').readFile(path.join(directory, 'settings.json'), 'utf8'));
  assert.equal(saved.version, 3); assert.deepEqual(saved.stream, next);
  assert.equal(host.snapshot().state.gameplay.state, 'menu');
});

async function reservePort() {
  const server = require('node:net').createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return { port: server.address().port, close: () => new Promise(resolve => server.close(resolve)) };
}

test('stream host preserves its local URL, restricts control IPC and stops on panel closure', async t => {
  const { host, handlers, eventFor, copied, directory } = await hostFixture(t);
  let panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const edit = (settings) => command('stream.settings', { revision: host.snapshot().editor.revision, settings });
  assert.deepEqual(host.snapshot().stream, { enabled: false, url: null, clients: 0, error: null });
  assert.equal((await command('stream.copyUrl')).ok, false);
  const allocation = await reservePort(); await allocation.close();
  await edit({ ...host.snapshot().state.stream, port: allocation.port });
  assert.equal((await command('stream.enabled', { enabled: true })).ok, true);
  const firstUrl = host.snapshot().stream.url;
  assert.equal(new URL(firstUrl).hostname, '127.0.0.1');
  assert.match(new URL(firstUrl).searchParams.get('token'), /^[a-f0-9]{64}$/);
  const key = (await require('node:fs/promises').readFile(path.join(directory, 'stream-access.key'), 'utf8')).trim();
  assert.equal(new URL(firstUrl).searchParams.get('token'), key);
  assert.equal((await command('stream.copyUrl', {})).ok, true); assert.equal(copied.at(-1), firstUrl);
  assert.equal((await fetch(firstUrl)).status, 200);
  await host.setOverlay(true);
  assert.equal((await handlers.get('companion:command')(eventFor(host.getOverlay()), 'stream.enabled', { enabled: false })).ok, false);
  const revision = host.snapshot().editor.revision;
  assert.equal((await edit({ ...host.snapshot().state.stream, port: allocation.port === 65535 ? 65534 : allocation.port + 1 })).ok, false);
  assert.equal((await command('editor.undo')).ok, false, 'undo cannot silently change the running server port');
  assert.equal(host.snapshot().editor.revision, revision);
  assert.equal(host.snapshot().editor.canUndo, true, 'rejected undo preserves history');
  await edit({ ...host.snapshot().state.stream, canvas: { width: 1920, height: 1080, fps: 30 } });
  assert.equal(host.snapshot().stream.url, firstUrl);
  await command('stream.enabled', { enabled: false });
  assert.equal(host.snapshot().stream.enabled, false);
  assert.equal((await command('stream.enabled', { enabled: true })).ok, true);
  assert.equal(host.snapshot().stream.url, firstUrl);
  panel.destroy(); await host.stop();
  assert.equal(host.snapshot().stream.enabled, false);
  panel = await host.open();
  assert.equal(host.snapshot().stream.enabled, false, 'opening the panel never starts broadcasting automatically');
  await command('stream.enabled', { enabled: true });
  assert.equal(host.snapshot().stream.url, firstUrl);
});

test('TikTok browser links use local read-only sources and keep sharing opt-ins', async t => {
  const fs = require('node:fs/promises');
  const { host, handlers, eventFor, copied, directory } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload, sender = panel) => handlers.get('companion:command')(eventFor(sender), name, payload);
  const copy = kind => command('stream.copyTikTokUrl', { kind });
  const expectLink = async (kind, url) => {
    assert.equal((await copy(kind)).ok, true, kind);
    assert.equal(copied.at(-1), url() + '#tiktok.studio', kind);
    const response = await fetch(copied.at(-1));
    assert.equal(response.status, 200, kind);
    assert.match(response.headers.get('content-type'), /text\/html/, kind);
    await response.body.cancel();
  };
  const [streamPort, queuePort] = await Promise.all([reservePort(), reservePort()]);
  await Promise.all([streamPort.close(), queuePort.close()]);
  assert.equal((await command('stream.settings', { revision: host.snapshot().editor.revision, settings: { ...host.snapshot().state.stream, port: streamPort.port } })).ok, true);
  for (const payload of [null, { kind: 'requests', url: 'https://other.example' }, { kind: 'other' }]) {
    assert.equal((await command('stream.copyTikTokUrl', payload)).ok, false);
  }
  for (const kind of ['chat', 'activity', 'requests', 'background', 'video']) assert.equal((await copy(kind)).ok, false, kind);
  assert.equal(host.snapshot().stream.enabled, false);
  assert.deepEqual(copied, []);
  if (process.platform === 'win32') {
    await expectLink('lyrics', () => host.snapshot().stream.lyricsUrl);
  } else {
    const lyrics = await copy('lyrics');
    assert.equal(lyrics.ok, false, 'synchronized lyrics require the Windows game provider');
    assert.match(lyrics.error, /Windows/);
    assert.equal(host.snapshot().stream.enabled, false);
    assert.deepEqual(copied, []);
  }
  for (const [kind, field] of [['overlay', 'url'], ['input-viewer', 'inputViewerUrl']]) {
    await expectLink(kind, () => host.snapshot().stream[field]);
  }
  assert.equal(new URL(host.snapshot().stream.lyricsUrl).pathname, '/lyrics');
  for (const field of ['lyricsUrl', 'backgroundUrl', 'videoUrl']) {
    const response = await fetch(host.snapshot().stream[field] + '#tiktok.studio');
    assert.equal(response.status, 200, field);
    await response.body.cancel();
  }
  assert.equal(host.snapshot().stream.enabled, true);
  const updateSharing = (shareChat, shareActivity) => {
    const widgets = host.snapshot().sessionWidgets;
    return command('sessionWidgets.configure', { revision: widgets.revision, settings: { ...widgets.settings, shareChat, shareActivity } });
  };
  assert.equal((await updateSharing(true, true)).ok, true);
  for (const [kind, field] of [['chat', 'chatUrl'], ['activity', 'activityUrl']]) await expectLink(kind, () => host.snapshot().stream[field]);
  assert.equal((await updateSharing(false, true)).ok, true);
  assert.equal((await copy('chat')).ok, false);

  const songs = path.join(directory, 'Songs');
  const chart = path.join(songs, 'Fixture');
  await fs.mkdir(chart, { recursive: true });
  await fs.writeFile(path.join(chart, 'song.ini'), '[song]\nname = Fixture\nartist = Band\ncharter = Author\n');
  await fs.writeFile(path.join(chart, 'notes.chart'), '[Song]\n{\n Resolution = 192\n}\n');
  await host.library.selectRoot(songs);
  const deadline = Date.now() + 4000;
  while (host.library.status().status !== 'ready' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(host.library.status().count, 1);
  const settings = { port: queuePort.port, rules: host.snapshot().songRequests.rules };
  assert.equal((await command('songRequests.configure', { enabled: true, ...settings })).ok, true);
  await expectLink('requests', () => host.snapshot().songRequests.bridge.overlayUrl);
  assert.equal(new URL(copied.at(-1)).port, String(queuePort.port));
  assert.equal((await command('songRequests.configure', { enabled: false, ...settings })).ok, true);
  assert.equal((await copy('requests')).ok, false);
  await host.setOverlay(true);
  assert.equal((await command('stream.copyTikTokUrl', { kind: 'overlay' }, host.getOverlay())).ok, false);
});

test('TikTok capture starts Stream on demand, reuses its restricted widget page and follows its lifetime', async t => {
  const f = await hostFixture(t), panel = await f.host.open();
  const command = (name, payload, sender = panel) => f.handlers.get('companion:command')(f.eventFor(sender), name, payload);
  const open = () => command('capture.tiktok', {});
  const capture = () => f.windows.findLast(window => window.options.title === 'ChartsHub — Stream Widgets');
  assert.equal(f.host.snapshot().stream.enabled, false);
  assert.equal(capture(), undefined);
  const allocation = await reservePort(); await allocation.close();
  const settings = { ...f.host.snapshot().state.stream, port: allocation.port, canvas: { width: 1080, height: 1920, fps: 30 } };
  assert.equal((await command('stream.settings', { revision: f.host.snapshot().editor.revision, settings })).ok, true);
  assert.equal(f.host.snapshot().captureWindows.tiktok.canOpen, true);
  assert.equal((await command('capture.tiktok', { url: 'https://other.test' })).ok, false);
  assert.equal(f.host.snapshot().stream.enabled, false);
  assert.equal((await open()).ok, true);
  assert.equal(f.host.snapshot().stream.enabled, true);
  const window = capture(), url = f.host.snapshot().stream.url;
  assert.equal(window.webContents.getURL(), url);
  assert.equal(window.inactiveShows, 1);
  assert.ok(window.options.height > window.options.width, 'portrait capture uses portrait viewport');
  assert.equal(window.options.minimizable, false);
  assert.equal(window.options.parent, undefined);
  assert.equal(window.options.backgroundColor, '#101827');
  assert.equal(window.backgroundColor, '#101827');
  assert.equal((await command('capture.tiktok', { chromaKey: true })).ok, true);
  assert.equal(capture(), window);
  assert.equal(window.backgroundColor, '#00FF00');
  assert.match(window.backgroundScript, /"background-color", "#00FF00", "important"/);
  for (const [chromaColor, hex] of [['blue', '#0000FF'], ['magenta', '#FF00FF'], ['green', '#00FF00']]) {
    assert.equal((await command('capture.tiktok', { chromaColor })).ok, true);
    assert.equal(capture(), window);
    assert.equal(window.webContents.getURL(), url);
    assert.equal(window.backgroundColor, hex);
    assert.ok(window.backgroundScript.includes(`"background-color", "${hex}", "important"`));
  }
  assert.equal((await command('capture.tiktok', { chromaKey: false })).ok, true);
  assert.equal(capture(), window);
  assert.equal(window.backgroundColor, '#101827');
  assert.equal((await open()).ok, true);
  assert.equal(capture(), window);
  assert.equal(window.backgroundColor, '#101827');
  panel.minimize();
  assert.equal(f.host.snapshot().stream.url, url);
  assert.equal(window.visible, true);
  assert.equal(capture(), window);
  assert.equal((await command('mock.state', { state: 'playing' })).ok, true);
  assert.equal(f.host.snapshot().state.gameplay.state, 'playing');
  assert.equal(window.options.webPreferences.preload, undefined);
  assert.equal(window.options.webPreferences.session, f.captureSession);
  assert.equal(f.handlers.get('companion:snapshot')(f.eventFor(window)), null);
  assert.equal((await command('capture.tiktok', {}, window)).ok, false);
  assert.equal(f.captureSession.checkPermission(), false);
  f.captureSession.requestPermission(window.webContents, 'media', permitted => assert.equal(permitted, false));
  const { origin, host } = new URL(url);
  function allows(requestUrl, resourceType) {
    let allowed;
    f.captureSession.beforeRequest({ url: requestUrl, resourceType }, result => { allowed = !result.cancel; });
    return allowed;
  }
  assert.equal(allows(url, 'mainFrame'), true);
  assert.equal(allows(`${origin}/video`, 'mainFrame'), false);
  assert.equal(allows(`${origin}/ui/stream.js`, 'script'), true);
  assert.equal(allows(`ws://${host}/events`, 'webSocket'), true);
  assert.equal(allows('https://other.test/ui/stream.js', 'script'), false);
  assert.equal(allows('file:///C:/example.txt', 'image'), false);
  for (const name of ['will-navigate', 'will-redirect', 'will-attach-webview']) {
    let prevented = false;
    window.webContents.emit(name, { preventDefault: () => { prevented = true; } });
    assert.equal(prevented, true);
  }
  let downloadPrevented = false;
  f.captureSession.emit('will-download', { preventDefault: () => { downloadPrevented = true; } });
  assert.equal(downloadPrevented, true);
  window.minimize();
  assert.equal((await open()).ok, true); assert.equal(window.isMinimized(), false); assert.equal(capture(), window);
  assert.equal((await command('stream.enabled', { enabled: false })).ok, true);
  assert.equal(window.isDestroyed(), true); assert.equal(f.captureSession.listenerCount('will-download'), 0);
  assert.equal((await open()).ok, true);
  const reopened = capture(); assert.notEqual(reopened, window);
  f.host.setCatalogueAvailable(false);
  assert.equal(reopened.isDestroyed(), true); assert.equal((await open()).ok, false);
  f.host.setCatalogueAvailable(true);
  assert.equal((await open()).ok, true);
  const unlocked = capture();
  f.host.setMaintenanceLocked(true);
  assert.equal(unlocked.isDestroyed(), true); assert.equal((await open()).ok, false);
});

test('Song Requests stays above the dashboard and preserves its position while changing transparency', async t => {
  const f = await hostFixture(t, { embedded: true });
  await f.host.open();
  const command = (name, payload) => f.handlers.get('companion:command')(f.eventFor(f.host.getPanelView()), name, payload);
  const queue = () => f.windows.findLast(window => window.options.title === 'ChartsHub — Song Request Queue' && !window.isDestroyed());
  const contents = window => f.handlers.get('companion:snapshot')(f.eventFor(window));
  assert.equal((await command('songRequests.openQueueWindow', {})).ok, true);
  const original = queue();
  assert.equal(original.visible, true); assert.equal(original.inactiveShows, 1);
  assert.deepEqual(original.alwaysOnTop, { value: true, level: 'screen-saver' });
  f.owner.minimize(); f.setEmbeddedVisible(false);
  assert.equal(original.visible, true);
  f.host.setLanguage('en'); assert.equal(contents(original).language, 'en');
  original.minimize(); original.hide();
  assert.equal((await command('songRequests.openQueueWindow', {})).ok, true);
  assert.equal(queue(), original); assert.equal(original.isMinimized(), false); assert.equal(original.visible, true);
  assert.equal(original.inactiveShows, 2, 'the restored widget is shown without grabbing focus');
  original.normalBounds = { x: 170, y: 210, width: 360, height: 500 };
  const before = contents(original);
  original.minimize(); original.hide();
  assert.equal((await command('songRequests.queueWindowTransparency', { enabled: true })).ok, true);
  assert.equal(original.isDestroyed(), true);
  const transparent = queue();
  assert.equal(transparent.visible, true);
  assert.deepEqual([transparent.options.x, transparent.options.y, transparent.options.width, transparent.options.height], [170, 210, 360, 500]);
  assert.deepEqual(contents(transparent).requests, before.requests);
  assert.equal(contents(transparent).backgroundColor, 'transparent');
  const key = (value, modifiers = {}) => {
    let prevented = false;
    transparent.webContents.emit('before-input-event', { preventDefault() { prevented = true; } }, { type: 'keyDown', key: value, ...modifiers });
    return prevented;
  };
  assert.equal(key('Escape'), false); assert.equal(transparent.isDestroyed(), false);
  const shortcut = process.platform === 'darwin' ? { meta: true } : { control: true };
  assert.equal(key('w', shortcut), true); assert.equal(transparent.isDestroyed(), true);
  assert.equal((await command('songRequests.queueWindowTransparency', { enabled: false })).ok, true);
  assert.equal(queue(), undefined, 'changing a closed queue preserves its closed state');
});

test('changing the Song Request window transparency during loading keeps the intended window open', async t => {
  const f = await hostFixture(t), panel = await f.host.open();
  const command = (name, payload) => f.handlers.get('companion:command')(f.eventFor(panel), name, payload);
  const prototype = panel.constructor.prototype, loadURL = prototype.loadURL;
  let release, didEnter;
  const blocked = new Promise(resolve => { release = resolve; });
  const entered = new Promise(resolve => { didEnter = resolve; });
  let blockedWindow;
  prototype.loadURL = async function (url) {
    await loadURL.call(this, url);
    if (!blockedWindow && url.endsWith('/song-requests.html')) { blockedWindow = this; didEnter(); await blocked; }
  };
  const opening = command('songRequests.openQueueWindow', {});
  await entered;
  assert.ok(blockedWindow);
  assert.equal(blockedWindow.visible, false);
  try {
    assert.equal((await command('songRequests.queueWindowTransparency', { enabled: true })).ok, true);
    assert.equal(blockedWindow.isDestroyed(), true);
    const window = f.windows.find(item => item.options.title === 'ChartsHub — Song Request Queue' && !item.isDestroyed());
    assert.equal(window.visible, true); assert.equal(window.options.transparent, true);
    assert.equal(window.inactiveShows, 1);
  } finally { release(); await opening; }
});

test('an occupied stream port leaves gameplay usable and can recover on the same port', async t => {
  const { host, handlers, eventFor, windows } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const allocation = await reservePort();
  try {
    await command('stream.settings', { revision: host.snapshot().editor.revision, settings: { ...host.snapshot().state.stream, port: allocation.port } });
    assert.equal((await command('stream.enabled', { enabled: true })).ok, false);
    assert.equal((await command('capture.tiktok', {})).ok, false);
    assert.equal(windows.some(window => window.options.title === 'ChartsHub — Stream Widgets'), false);
    assert.equal(host.snapshot().stream.enabled, false);
    assert.ok(host.snapshot().stream.error);
    assert.equal((await command('mock.state', { state: 'playing' })).ok, true);
    assert.equal(host.snapshot().state.gameplay.state, 'playing');
  } finally { await allocation.close(); }
  assert.equal((await command('stream.enabled', { enabled: true })).ok, true);
  assert.equal(host.snapshot().stream.error, null);
});

test('library IPC accepts bounded queries and never accepts a renderer-selected filesystem path', () => {
  const valid = (command, payload) => validCommand(command, payload, []);
  assert.equal(valid('library.chooseRoot', {}), true);
  assert.equal(valid('library.chooseRoot', { path: 'C:\\Songs' }), false);
  assert.equal(valid('library.settings', { watch: true, refreshOnStart: false }), true);
  assert.equal(valid('library.settings', { watch: true, refreshOnStart: false, rootPath: 'C:\\' }), false);
  assert.equal(valid('library.scan', { mode: 'quick' }), true);
  assert.equal(valid('library.scan', { mode: 'other' }), false);
  assert.equal(valid('library.cancel', {}), true);
  const query = { query: 'étoile', sort: 'title', offset: 0, limit: 50 };
  assert.equal(valid('library.query', query), true);
  assert.equal(valid('library.query', { ...query, offset: 1_000_001 }), true);
  for (const audio of ['all', 'missing', 'present', 'unknown']) assert.equal(valid('library.query', { ...query, audio, duplicates: 'possible' }), true);
  for (const patch of [{ audio: 'invalid' }, { duplicates: 'invalid' }, { audio: true }, { duplicates: [] }]) assert.equal(valid('library.query', { ...query, ...patch }), false);
  for (const patch of [{ query: 'a'.repeat(201) }, { query: null }, { offset: -1 }, { offset: Infinity }, { offset: Number.MAX_SAFE_INTEGER + 1 }, { limit: 101 }, { limit: 0 }, { sort: 'path' }, { path: 'C:\\' }]) assert.equal(valid('library.query', { ...query, ...patch }), false);
  assert.equal(valid('library.openFolder', { id: 'a'.repeat(64) }), true);
  for (const payload of [{ id: '../outside' }, { id: 'a'.repeat(64), path: 'C:\\' }, { id: 'https://example.com/' }]) assert.equal(valid('library.openFolder', payload), false);
});

test('library host indexes only the native picker result, paginates IPC and opens only known song folders', async t => {
  const fs = require('node:fs/promises');
  const { host, handlers, eventFor, directory, dialog, opened } = await hostFixture(t);
  const songs = path.join(directory, 'Songs');
  const song = path.join(songs, 'Example');
  await fs.mkdir(song, { recursive: true });
  await fs.writeFile(path.join(song, 'notes.chart'), '[Song]\n{\n Name = "Fixture"\n Artist = "Band"\n}\n');
  await fs.writeFile(path.join(song, 'song.ini'), '[song]\nname = Fixture\nartist = Band\ncharter = Local\n');
  let panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const waitScan = async () => {
    const deadline = Date.now() + 5000;
    while (host.snapshot().library.status === 'scanning' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 15));
    assert.equal(host.snapshot().library.status, 'ready', JSON.stringify(host.snapshot().library));
  };
  assert.equal((await command('library.chooseRoot', {})).ok, true);
  assert.equal(host.snapshot().library.settings.rootPath, null, 'cancelled dialog leaves library untouched');
  dialog.showOpenDialog = async owner => { assert.equal(owner, panel); return { canceled: false, filePaths: [songs] }; };
  assert.equal((await command('library.chooseRoot', {})).ok, true);
  await waitScan();
  assert.equal(host.snapshot().library.count, 1);
  assert.equal(host.snapshot().library.items, undefined, 'full index is not broadcast in snapshots');
  const result = await command('library.query', { query: 'band', sort: 'title', offset: 0, limit: 50 });
  assert.equal(result.ok, true); assert.equal(result.result.total, 1);
  assert.equal(result.result.items[0].title, 'Fixture');
  assert.equal(result.result.items[0].audio, 'missing');
  assert.equal((await command('library.openFolder', { id: result.result.items[0].id })).ok, true);
  assert.equal(opened.at(-1), await fs.realpath(song));
  assert.equal((await command('library.openFolder', { id: '0'.repeat(64) })).ok, false);
  assert.equal(opened.length, 1);
  await host.setOverlay(true);
  assert.equal((await handlers.get('companion:command')(eventFor(host.getOverlay()), 'library.query', { query: '', sort: 'title', offset: 0, limit: 50 })).ok, false);
  assert.equal((await command('library.settings', { watch: false, refreshOnStart: false })).ok, true);
  panel.destroy(); await host.stop();
  panel = await host.open();
  assert.equal(host.snapshot().library.count, 1);
  assert.equal(host.snapshot().library.status, 'ready');
  assert.equal(host.snapshot().state.nowPlaying, null, 'a library scan never simulates a song playing');
});

test('closing the panel during the library picker rejects its late result', async t => {
  const { host, handlers, eventFor, dialog, directory } = await hostFixture(t);
  const panel = await host.open();
  let settle;
  dialog.showOpenDialog = () => new Promise(resolve => { settle = resolve; });
  const pending = handlers.get('companion:command')(eventFor(panel), 'library.chooseRoot', {});
  panel.destroy(); await host.stop();
  settle({ canceled: false, filePaths: [directory] });
  assert.equal((await pending).ok, false);
  assert.equal(host.snapshot().library.settings.rootPath, null);
});

test('stopping while the library starts cannot create a late panel', async t => {
  const { host, windows } = await hostFixture(t);
  let release, entered;
  const entry = new Promise(resolve => { entered = resolve; });
  const originalStart = host.library.start;
  host.library.start = async () => { entered(); await new Promise(resolve => { release = resolve; }); };
  const opening = host.open();
  await entry;
  await host.stop();
  release();
  assert.equal(await opening, null);
  assert.equal(windows.length, 0, 'the cancelled open creates no window');
  host.library.start = originalStart;
  assert.ok(await host.open(), 'a later user open still works');
});

const catalogueSearch = patch => ({ query: '', artist: '', charter: '', genre: '', year: '', instrument: '', difficulty: '', verified: 'all', installed: 'all', page: 1, ...patch });

test('download IPC rejects renderer paths, arbitrary endpoints and malformed job identities', () => {
  const id = '12345678-1234-4123-8123-123456789abc';
  assert.equal(validCommand('downloads.chooseRoot', undefined, []), true);
  assert.equal(validCommand('downloads.chooseRoot', { path: 'C:\\secret' }, []), false);
  assert.equal(validCommand('downloads.enqueue', { chartId: 'drive:root:song' }, []), true);
  for (const payload of [{ chartId: 'drive:root:song', endpoint: '/api/charts/anything' }, { chartId: 'https://other.test/' }, { chartId: '' }, { chartId: 'a'.repeat(513) }]) assert.equal(validCommand('downloads.enqueue', payload, []), false);
  for (const action of ['pause', 'resume', 'cancel', 'retry', 'remove', 'openFolder']) {
    assert.equal(validCommand(`downloads.${action}`, { id }, []), true);
    for (const payload of [{ id: '../song' }, { id, path: 'C:\\secret' }, { id: 'a'.repeat(32) }, {}]) assert.equal(validCommand(`downloads.${action}`, payload, []), false);
  }
});

test('download host chooses native folders, authorizes catalogue IDs and pauses on shutdown', async t => {
  const fs = require('node:fs/promises');
  const remote = { id: 'drive:rootFolder123:songFolder123', title: 'Download fixture', artist: 'Band', charter: 'Creator', downloadEndpoint: '/api/charts/12345678-1234-4123-8123-123456789abc/songFolder123/download-manifest', viewUrl: 'https://chartshub.ca/index.html?chart=drive%3ArootFolder123%3AsongFolder123&share=2' };
  let demo = false, transfers = 0, discarded = 0, calls = [];
  const transferStarted = [Promise.withResolvers(), Promise.withResolvers()];
  const worker = {
    run: async options => {
      transfers++; calls.push(options);
      transferStarted[transfers - 1]?.resolve();
      options.onProgress({ receivedBytes: 5, totalBytes: 10, completedFiles: 0, totalFiles: 1, currentFile: 'notes.chart' });
      await new Promise((_resolve, reject) => {
        const fail = () => reject(Object.assign(Error('Paused'), { name: 'AbortError' }));
        if (options.signal.aborted) fail(); else options.signal.addEventListener('abort', fail, { once: true });
      });
    },
    async discard() { discarded++; }, async resolveCompleted({ destination }) { return destination; }
  };
  const f = await hostFixture(t, { catalogueClient: { async load() { return { items: [remote], demo }; }, async artwork() { return null; } }, downloadWorker: worker });
  const folder = path.join(f.directory, 'Downloads'); await fs.mkdir(folder);
  const panel = await f.host.open();
  const command = (name, payload) => f.handlers.get('companion:command')(f.eventFor(panel), name, payload);
  assert.equal(transfers, 0);
  assert.equal((await command('downloads.enqueue', { chartId: remote.id })).ok, false);
  await command('catalogue.search', catalogueSearch());
  assert.deepEqual(await command('downloads.enqueue', { chartId: remote.id }), { ok: true, cancelled: true });
  assert.equal(f.host.snapshot().downloads.items.length, 0);
  f.dialog.showOpenDialog = async (_owner, options) => { assert.ok(options.properties.includes('openDirectory')); return { canceled: false, filePaths: [folder] }; };
  const added = await command('downloads.enqueue', { chartId: remote.id });
  assert.equal(added.ok, true); const id = added.result.id;
  await transferStarted[0].promise;
  assert.equal(transfers, 1); assert.equal(calls[0].endpoint, remote.downloadEndpoint); assert.equal(calls[0].rootPath, folder);
  assert.ok(!JSON.stringify(f.host.snapshot()).includes('download-manifest'), 'private endpoint never reaches renderer snapshots');
  assert.equal((await command('downloads.enqueue', { chartId: remote.id })).result.id, id);
  await command('downloads.pause', { id }); assert.equal(f.host.snapshot().downloads.items[0].state, 'Paused');
  await command('downloads.resume', { id });
  await transferStarted[1].promise;
  assert.equal(transfers, 2);
  await f.host.setOverlay(true);
  assert.equal((await f.handlers.get('companion:command')(f.eventFor(f.host.getOverlay()), 'downloads.cancel', { id })).ok, false);
  panel.destroy(); await f.host.stop();
  assert.equal(f.host.snapshot().downloads.items[0].state, 'Paused');
  const reopened = await f.host.open();
  const resumedCommand = (name, payload) => f.handlers.get('companion:command')(f.eventFor(reopened), name, payload);
  assert.equal(transfers, 2, 'reopening does not restart downloads');
  demo = true; await resumedCommand('catalogue.search', catalogueSearch());
  assert.equal((await resumedCommand('downloads.enqueue', { chartId: remote.id })).ok, false);
  await resumedCommand('downloads.cancel', { id });
  assert.equal(f.host.snapshot().downloads.items[0].state, 'Cancelled'); assert.equal(discarded, 1);
  await resumedCommand('downloads.remove', { id }); assert.equal(f.host.snapshot().downloads.items.length, 0);
});

test('closing the panel while a download folder dialog is pending discards its late result', async t => {
  const f = await hostFixture(t); const fs = require('node:fs/promises');
  const folder = path.join(f.directory, 'Downloads'); await fs.mkdir(folder);
  const panel = await f.host.open(); let finish;
  f.dialog.showOpenDialog = () => new Promise(resolve => { finish = resolve; });
  const selecting = f.handlers.get('companion:command')(f.eventFor(panel), 'downloads.chooseRoot');
  panel.destroy(); await f.host.stop();
  finish({ canceled: false, filePaths: [folder] });
  assert.equal((await selecting).ok, false);
  assert.equal(f.host.snapshot().downloads.rootPath, null);
});

test('real Companion worker and queue deliver verified files through catalogue commands without touching the library', async t => {
  const fs = require('node:fs/promises'), crypto = require('node:crypto');
  const { createDownloadWorker } = require('../companion/download-worker.cjs');
  const endpoint = '/api/charts/12345678-1234-4123-8123-123456789abc/songFolder123/download-manifest';
  const prefix = endpoint.replace('download-manifest', 'files/');
  const content = [Buffer.from('[Song]\n{ Name = "Queue fixture" }\n'), Buffer.from('synthetic audio bytes')];
  const manifest = { title: 'Queue fixture', artist: 'Fixture artist', files: content.map((bytes, index) => ({ parts: [index ? 'song.ogg' : 'notes.chart'], size: bytes.length, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), url: prefix + 'fixtureFile' + index })) };
  let requests = 0;
  const worker = createDownloadWorker({ fetcher: async (url, options) => {
    requests++; assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'error');
    if (url === 'https://chartshub.ca' + endpoint) return new Response(JSON.stringify(manifest), { headers: { 'content-type': 'application/json' } });
    const index = manifest.files.findIndex(file => url === 'https://chartshub.ca' + file.url); assert.ok(index >= 0);
    return new Response(content[index], { headers: { 'content-length': String(content[index].length) } });
  } });
  const remote = { id: 'drive:root:download', title: 'Queue fixture', artist: 'Fixture artist', charter: '', downloadEndpoint: endpoint, viewUrl: 'https://chartshub.ca/index.html?chart=drive%3Aroot%3Adownload&share=2' };
  const f = await hostFixture(t, { catalogueClient: { async load() { return { items: [remote], demo: false }; } }, downloadWorker: worker });
  const folder = path.join(f.directory, 'Downloads'); await fs.mkdir(folder);
  f.dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  const panel = await f.host.open(), initial = structuredClone(f.host.snapshot().state);
  const command = (name, payload) => f.handlers.get('companion:command')(f.eventFor(panel), name, payload);
  await command('catalogue.search', catalogueSearch());
  assert.equal(requests, 0);
  const added = await command('downloads.enqueue', { chartId: remote.id }); assert.equal(added.ok, true);
  for (let attempt = 0; attempt < 400 && !['Completed', 'Failed'].includes(f.host.snapshot().downloads.items[0]?.state); attempt++) await new Promise(resolve => setTimeout(resolve, 10));
  const completed = f.host.snapshot().downloads.items[0]; assert.equal(completed.state, 'Completed', completed.error);
  assert.equal(requests, 3);
  for (const [index, file] of manifest.files.entries()) assert.deepEqual(await fs.readFile(path.join(completed.destination, ...file.parts)), content[index]);
  assert.equal((await command('downloads.openFolder', { id: completed.id })).ok, true);
  assert.deepEqual(f.opened, [completed.destination]);
  assert.equal(f.host.snapshot().library.count, 0); assert.equal(f.host.snapshot().library.settings.rootPath, null);
  assertStateApartFromSessionClock(f.host.snapshot().state, initial);
  assert.equal((await command('downloads.remove', { id: completed.id })).ok, true);
  assert.equal(f.host.snapshot().downloads.items.length, 0);
  assert.equal((await fs.stat(completed.destination)).isDirectory(), true, 'removing history retains the completed chart');
});
test('catalogue IPC permits only bounded filters, known identifiers and explicit association contexts', () => {
  const valid = (name, payload) => validCommand(name, payload, []);
  assert.equal(valid('catalogue.search', catalogueSearch()), true);
  for (const patch of [{ query: 'a'.repeat(201) }, { query: 'a\nb' }, { page: 0 }, { page: Infinity }, { verified: true }, { installed: 'sure' }, { url: 'https://other.test/' }]) assert.equal(valid('catalogue.search', catalogueSearch(patch)), false);
  assert.equal(valid('catalogue.refresh', {}), true);
  assert.equal(valid('catalogue.refresh', { url: 'https://other.test/' }), false);
  assert.equal(valid('catalogue.candidates', { localId: 'a'.repeat(64) }), true);
  assert.equal(valid('catalogue.open', { chartId: 'drive:folder:chart' }), true);
  assert.equal(valid('catalogue.open', { chartId: 'https://other.test/' }), false);
  assert.equal(valid('catalogue.preview', { chartId: 'drive:folder:chart' }), true);
  assert.equal(valid('catalogue.preview', { chartId: 'https://other.test/' }), false);
  assert.equal(valid('catalogue.preview', { chartId: 'drive:folder:chart', origin: 'https://other.test/' }), false);
  const link = { localId: 'a'.repeat(64), chartId: 'drive:folder:chart', contextId: 'b'.repeat(32) };
  assert.equal(valid('catalogue.link', link), true);
  assert.equal(valid('catalogue.link', { ...link, contextId: '' }), false);
  assert.equal(valid('catalogue.link', { ...link, verified: true }), false);
  assert.equal(valid('catalogue.unlink', { localId: link.localId, contextId: link.contextId }), true);
});

test('catalogue host stays offline until requested, scopes artwork and links, and isolates gameplay', async t => {
  const fs = require('node:fs/promises');
  const remote = { id: 'drive:rootFolder123:chartFolder123', title: 'Fixture', artist: 'Band', charter: 'Local', verified: true, album: '', genre: 'Rock', year: '2020', instruments: ['Guitar'], difficulties: ['Expert'], instrumentDifficulties: { Guitar: ['Expert'] }, contentHash: null,
    artworkUrl: 'https://chartshub.ca/api/charts/12345678-1234-1234-1234-123456789abc/chartFolder123/cover', viewUrl: 'https://chartshub.ca/index.html?chart=drive%3ArootFolder123%3AchartFolder123&share=2' };
  let requests = 0, imageRequests = 0;
  const catalogueClient = {
    async load() { requests++; return { items: [remote], revision: null, demo: false }; },
    async artwork(url) { imageRequests++; assert.equal(url, remote.artworkUrl); return { bytes: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), contentType: 'image/png' }; }
  };
  const { host, handlers, eventFor, directory, openedUrls, protocolRequest } = await hostFixture(t, { catalogueClient });
  const songs = path.join(directory, 'Songs'), song = path.join(songs, 'Example');
  await fs.mkdir(song, { recursive: true });
  await fs.writeFile(path.join(song, 'notes.chart'), '[Song]\n{\nName="Fixture"\nArtist="Band"\nCharter="Local"\n}\n');
  const panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const initial = structuredClone(host.snapshot().state);
  assert.equal(requests, 0, 'opening Companion must not contact ChartsHub');
  await host.library.selectRoot(songs);
  for (let attempt = 0; attempt < 100 && host.library.status().status === 'scanning'; attempt++) await new Promise(resolve => setTimeout(resolve, 15));
  assert.equal(host.library.status().status, 'ready');
  const localId = (await host.library.query()).items[0].id;
  const page = await command('catalogue.search', catalogueSearch());
  assert.equal(page.ok, true); assert.equal(page.result.items.length, 1); assert.equal(requests, 1);
  assert.equal(page.result.items[0].installed.status, 'candidate');
  assert.equal(host.snapshot().catalogue.items, undefined, 'no full remote index in broadcasts');
  assert.match(page.result.items[0].artworkUrl, /^chartshub-companion:\/\/app\/catalogue-artwork\/[a-f0-9]{64}$/);
  const artwork = await protocolRequest(page.result.items[0].artworkUrl);
  assert.equal(artwork.status, 200); assert.equal(artwork.headers.get('content-type'), 'image/png');
  assert.equal((await protocolRequest('chartshub-companion://app/catalogue-artwork/' + '0'.repeat(64))).status, 404);
  assert.equal((await protocolRequest(page.result.items[0].artworkUrl + '?url=https://other.test/')).status, 404);
  assert.equal((await protocolRequest(page.result.items[0].artworkUrl, 'POST')).status, 404);
  assert.equal(imageRequests, 1, 'invalid proxy requests never reach the network');
  const candidates = await command('catalogue.candidates', { localId });
  assert.equal(candidates.ok, true);
  const contextId = candidates.result.contextId;
  assert.equal((await command('catalogue.link', { localId, chartId: remote.id, contextId })).ok, true);
  const linked = await command('catalogue.search', catalogueSearch({ installed: 'linked' }));
  assert.equal(linked.result.total, 1);
  assert.equal(linked.result.items[0].installed.status, 'linked');
  assert.equal((await command('catalogue.open', { chartId: remote.id })).ok, true);
  assert.deepEqual(openedUrls, [remote.viewUrl]);
  assert.equal((await command('catalogue.open', { chartId: 'unknown' })).ok, false);
  assert.equal((await command('catalogue.unlink', { localId, contextId })).ok, true);
  await host.setOverlay(true);
  assert.equal((await handlers.get('companion:command')(eventFor(host.getOverlay()), 'catalogue.search', catalogueSearch())).ok, false);
  assertStateApartFromSessionClock(host.snapshot().state, initial);
  panel.destroy(); await host.stop();
  await host.open(); assert.equal(requests, 1, 'reopening does not automatically reload the remote catalogue');
});

test('overlay profile and lock commands accept only named snapshots and known widget IDs', () => {
  const id = 'a1234567-1234-4123-8123-123456789abc';
  const common = { revision: 0, profilesRevision: 0 };
  assert.equal(validCommand('profile.save', { ...common, name: 'Jeu' }, []), true);
  assert.equal(validCommand('profile.save', { ...common, id, name: 'OBS' }, []), true);
  assert.equal(validCommand('profile.apply', { ...common, id }, []), true);
  assert.equal(validCommand('profile.delete', { profilesRevision: 0, id }, []), true);
  for (const payload of [{ ...common, name: '' }, { ...common, name: ' '.repeat(5) }, { ...common, name: 'x'.repeat(41) }, { ...common, name: 'bad\nname' }, { ...common, name: 'Jeu', document: {} }, { ...common, name: 'Jeu', id: '../profile' }, { ...common, name: 'Jeu', profilesRevision: -1 }]) assert.equal(validCommand('profile.save', payload, []), false);
  assert.equal(validCommand('profile.apply', { ...common, id, port: 45000 }, []), false);
  assert.equal(validCommand('profile.apply', { profilesRevision: 0, id }, []), false);
  assert.equal(validCommand('profile.delete', { profilesRevision: 0, id, filePath: 'anything' }, []), false);
  assert.equal(validCommand('widget.locked', { revision: 0, id: 'song-title', locked: true }, ['song-title']), true);
  for (const payload of [{ revision: 0, id: 'other', locked: true }, { revision: 0, id: 'song-title', locked: 1 }, { revision: -1, id: 'song-title', locked: false }, { revision: 0, id: 'song-title', locked: true, position: {} }]) assert.equal(validCommand('widget.locked', payload, ['song-title']), false);
});


test('locked widgets reject geometry through both layout routes, remain style-editable and persist', async t => {
  const fs = require('node:fs/promises');
  const { host, handlers, eventFor, directory } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const revision = () => host.snapshot().editor.revision;
  const id = 'song-title';
  assert.equal((await command('widget.locked', { revision: revision(), id, locked: true })).ok, true);
  const initial = structuredClone(host.snapshot().state);
  const widget = initial.widgets.instances.find(item => item.id === id);
  const gameItem = { id, x: widget.position.x, y: widget.position.y, width: widget.size.width - 1, height: widget.size.height };
  const streamItem = { ...initial.stream.layout.find(item => item.id === id) }; streamItem.width--;
  assert.equal((await command('widget.layout', { revision: revision(), destination: 'game', items: [gameItem] })).code, 'WIDGET_LOCKED');
  assert.equal((await command('widget.layout', { revision: revision(), destination: 'stream', items: [streamItem] })).code, 'WIDGET_LOCKED');
  const badStream = structuredClone(initial.stream); badStream.layout = badStream.layout.map(item => item.id === id ? streamItem : item);
  assert.equal((await command('stream.settings', { revision: revision(), settings: badStream })).code, 'WIDGET_LOCKED');
  assertStateApartFromSessionClock(host.snapshot().state, initial);
  assert.equal((await command('widget.fontSize', { revision: revision(), id, fontSize: 60 })).ok, true);
  assert.equal(host.snapshot().state.widgets.instances.find(item => item.id === id).locked, true);
  await command('editor.undo');
  assertStateApartFromSessionClock(host.snapshot().state, initial);
  await command('editor.undo');
  assert.equal(host.snapshot().state.widgets.instances.find(item => item.id === id).locked, undefined);
  await command('editor.redo');
  await host.stop();
  const stored = JSON.parse(await fs.readFile(path.join(directory, 'settings.json'), 'utf8'));
  assert.equal(stored.widgets.find(item => item.id === id).locked, true);
});


test('named overlay profiles restore a whole visual snapshot without restoring network settings or song data', async t => {
  const fs = require('node:fs/promises');
  const { host, handlers, eventFor, directory } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const rev = () => ({ revision: host.snapshot().editor.revision, profilesRevision: host.snapshot().profiles.revision });
  await command('mock.state', { state: 'playing' });
  host.services.store.setState(state => ({ ...state, nowPlaying: { ...state.nowPlaying, charter: 'Chosen', charterSegments: [{ text: 'Chosen', color: '#123456' }] } }));
  await command('widget.locked', { revision: rev().revision, id: 'song-charter', locked: true });
  const original = structuredClone(host.snapshot().state);
  const result = await command('profile.save', { ...rev(), name: 'Jeu' });
  assert.equal(result.ok, true); const id = result.result.id;
  assert.equal(host.snapshot().profiles.activeId, id);
  assert.equal(host.snapshot().editor.revision, 1, 'saving a named copy does not edit the current layout');
  assert.equal(host.snapshot().profiles.items[0].document, undefined, 'saved documents stay outside renderer summaries');
  await command('widget.fontSize', { revision: rev().revision, id: 'song-title', fontSize: 80 });
  assert.equal(host.snapshot().profiles.activeId, null);
  await command('theme.preset', { revision: rev().revision, id: 'neon' });
  const stream = structuredClone(host.snapshot().state.stream);
  stream.port = 49371; stream.canvas.width = 1920; stream.canvas.height = 1080;
  stream.layout.find(item => item.id === 'song-title').width--;
  assert.equal((await command('stream.settings', { revision: rev().revision, settings: stream })).ok, true);
  const beforeApply = structuredClone(host.snapshot().state), applyRevision = rev().revision;
  assert.equal((await command('profile.apply', { ...rev(), id })).ok, true);
  const applied = host.snapshot().state;
  assert.deepEqual(applied.widgets, original.widgets); assert.deepEqual(applied.theme, original.theme);
  assert.deepEqual(applied.stream, { ...original.stream, port: stream.port });
  assert.deepEqual(applied.nowPlaying, beforeApply.nowPlaying); assert.deepEqual(applied.gameplay, beforeApply.gameplay);
  assert.equal(host.snapshot().editor.revision, applyRevision + 1, 'applying is one history action');
  await command('editor.undo'); assertStateApartFromSessionClock(host.snapshot().state, beforeApply);
  await command('editor.redo'); assert.deepEqual(host.snapshot().state.widgets, original.widgets);
  assert.equal((await command('profile.apply', { ...rev(), revision: applyRevision, id })).code, 'STALE_REVISION');
  assert.equal((await command('profile.save', { ...rev(), id, name: 'Jeu personnel' })).ok, true);
  assert.equal(host.snapshot().profiles.items[0].name, 'Jeu personnel');
  assert.equal((await command('profile.delete', { profilesRevision: 0, id })).code, 'STALE_PROFILES');
  await host.setOverlay(true);
  assert.equal((await handlers.get('companion:command')(eventFor(host.getOverlay()), 'profile.apply', { ...rev(), id })).ok, false);
  const stored = await fs.readFile(path.join(directory, 'overlay-profiles.json'), 'utf8');
  assert.doesNotMatch(stored, /49371|38473|charterSegments|nowPlaying|filePath|stream-access|Chosen/);
  const stateBeforeDelete = structuredClone(host.snapshot().state);
  assert.equal((await command('profile.delete', { profilesRevision: rev().profilesRevision, id })).ok, true);
  assert.equal(host.snapshot().profiles.items.length, 0); assertStateApartFromSessionClock(host.snapshot().state, stateBeforeDelete);
});


test('a queued profile application cannot overwrite a newer edit or survive panel closure', async t => {
  const { host, handlers, eventFor } = await hostFixture(t);
  const panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  const rev = () => ({ revision: host.snapshot().editor.revision, profilesRevision: host.snapshot().profiles.revision });
  const saved = await command('profile.save', { ...rev(), name: 'Jeu' });
  const apply = command('profile.apply', { ...rev(), id: saved.result.id });
  await command('widget.fontSize', { revision: rev().revision, id: 'song-title', fontSize: 80 });
  assert.equal((await apply).code, 'STALE_REVISION');
  assert.equal(host.snapshot().state.widgets.instances.find(widget => widget.id === 'song-title').style.fontSize, 80);
  const late = command('profile.apply', { ...rev(), id: saved.result.id });
  panel.destroy();
  assert.equal((await late).ok, false);
  assert.equal(host.snapshot().state.widgets.instances.find(widget => widget.id === 'song-title').style.fontSize, 80);
});


test('stopping Companion waits for an already requested profile save', async t => {
  const fs = require('node:fs/promises');
  const { host, handlers, eventFor, directory } = await hostFixture(t);
  const panel = await host.open();
  const rename = fs.rename; let entered = false, release;
  const gate = new Promise(resolve => { release = resolve; });
  t.mock.method(fs, 'rename', async function (source, target) {
    if (target === path.join(directory, 'overlay-profiles.json')) { entered = true; await gate; }
    return rename.call(fs, source, target);
  });
  const saving = handlers.get('companion:command')(eventFor(panel), 'profile.save', { revision: 0, profilesRevision: 0, name: 'Jeu' });
  try {
    const started = Date.now();
    while (!entered && Date.now() - started < 2000) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(entered, true);
    let stopped = false;
    const stopping = host.stop().then(() => { stopped = true; });
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(stopped, false);
    release();
    assert.equal((await saving).ok, true); await stopping;
  } finally { release(); }
  const stored = JSON.parse(await fs.readFile(path.join(directory, 'overlay-profiles.json'), 'utf8'));
  assert.equal(stored.items[0].name, 'Jeu');
});


test('duplicate comparison IPC accepts only index identities and server comparison contexts', () => {
  const id = 'a'.repeat(64), contextId = 'b'.repeat(32);
  const valid = (name, payload) => validCommand(name, payload, []);
  assert.equal(valid('library.compareDuplicates', { id, revision: 1 }), true);
  for (const payload of [{ id }, { id, revision: -1 }, { id, revision: 1, path: 'C:\\private' }, { id: '../notes.chart', revision: 1 }, null]) assert.equal(valid('library.compareDuplicates', payload), false);
  for (const choice of [id, null]) assert.equal(valid('library.chooseDuplicate', { id: choice, contextId, revision: 1 }), true);
  for (const payload of [{ id, revision: 1 }, { id, contextId: 'unknown', revision: 1 }, { contextId, revision: 1 }, { id, contextId, revision: NaN }, { id, contextId, revision: 1, delete: true }, { id: '../notes.mid', contextId, revision: 1 }]) assert.equal(valid('library.chooseDuplicate', payload), false);
});


test('duplicate comparisons cross the worker and keep a durable preference without modifying Songs', async t => {
  const fs = require('node:fs/promises');
  const { host, handlers, eventFor, directory } = await hostFixture(t);
  const songs = path.join(directory, 'Songs'), original = new Map();
  for (const [name, content, extension] of [['A', '[Song]\n{}\n[ExpertSingle]\n{\n0 = N 0 0\n}', 'chart'], ['B', '[Song]\n{}\n[ExpertSingle]\n{\n0 = N 0 0\n}', 'chart'], ['C', '[Song]\n{}\n[ExpertSingle]\n{\n0 = N 1 0\n}', 'chart'], ['D', 'MThd', 'mid']]) {
    const folder = path.join(songs, name); await fs.mkdir(folder, { recursive: true });
    const filename = path.join(folder, 'notes.' + extension); await fs.writeFile(filename, content); original.set(filename, content);
    const ini = path.join(folder, 'song.ini'), metadata = '[song]\nname = Example\nartist = Band\ncharter = Creator\n';
    await fs.writeFile(ini, metadata); original.set(ini, metadata);
  }
  let panel = await host.open();
  const command = (name, payload) => handlers.get('companion:command')(eventFor(panel), name, payload);
  await host.library.selectRoot(songs);
  const deadline = Date.now() + 5000;
  while (host.library.status().status === 'scanning' && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(host.library.status().status, 'ready');
  await host.library.configure({ refreshOnStart: false });
  const revision = host.library.status().revision, rows = (await host.library.query({ duplicates: 'possible' })).items;
  const selected = rows.find(item => item.relativePath === 'A/notes.chart');
  const compared = await command('library.compareDuplicates', { id: selected.id, revision });
  assert.equal(compared.ok, true, compared.error);
  assert.deepEqual(compared.result.summary, { total: 4, readable: 4, noteGroups: 3, identicalGroups: 1, unverified: 0 });
  assert.equal(compared.result.preferredId, null); assert.equal(compared.result.variants.find(item => item.id === selected.id).identicalCount, 2);
  assert.ok(!JSON.stringify(compared.result).includes(directory));
  const chosen = await command('library.chooseDuplicate', { contextId: compared.result.contextId, revision, id: selected.id });
  assert.equal(chosen.ok, true, chosen.error); assert.equal(chosen.result.preferredId, selected.id);
  const invalid = await command('library.chooseDuplicate', { contextId: compared.result.contextId, revision, id: 'f'.repeat(64) });
  assert.equal(invalid.ok, false);
  await host.setOverlay(true);
  assert.equal((await handlers.get('companion:command')(eventFor(host.getOverlay()), 'library.compareDuplicates', { id: selected.id, revision })).ok, false);
  panel.destroy(); await host.stop(); panel = await host.open();
  const reopened = await command('library.compareDuplicates', { id: selected.id, revision });
  assert.equal(reopened.ok, true, reopened.error); assert.equal(reopened.result.preferredId, selected.id);
  assert.equal((await command('library.chooseDuplicate', { contextId: compared.result.contextId, revision, id: null })).ok, false, 'old worker contexts cannot change the preference');
  const cleared = await command('library.chooseDuplicate', { contextId: reopened.result.contextId, revision, id: null });
  assert.equal(cleared.ok, true, cleared.error); assert.equal(cleared.result.preferredId, null);
  assert.equal((await host.library.query({ duplicates: 'possible' })).total, 4, 'clearing a keeper does not suppress duplicate candidates');
  const kept = await command('library.keepDuplicateVersions', { contextId: reopened.result.contextId, revision });
  assert.equal(kept.ok, true, kept.error); assert.equal(kept.result.keptAll, true);
  assert.equal((await host.library.query({ duplicates: 'possible' })).total, 0);
  assert.equal((await host.library.query()).total, 4);
  assert.equal((await command('library.verifyAllDuplicates', {})).result.totalGroups, 0);
  panel.destroy(); await host.stop(); panel = await host.open();
  assert.equal((await host.library.query({ duplicates: 'possible' })).total, 0, 'kept groups survive a real worker reload');
  for (const [filename, bytes] of original) assert.equal(await fs.readFile(filename, 'utf8'), bytes);
  assert.deepEqual((await fs.readdir(songs)).sort(), ['A', 'B', 'C', 'D']);
  assert.equal(host.snapshot().state.nowPlaying, null);
});


test('cleanup IPC accepts only revision-bound plans and explicit force-delete chart IDs', () => {
  const planId = 'a'.repeat(32), contextId = 'b'.repeat(32), keepId = 'c'.repeat(64), id = 'd'.repeat(64);
  const prepare = { contextId, revision: 1, keepId }, execute = { planId, revision: 1, ids: [id] }, force = { planId, revision: 1, id };
  assert.equal(validCommand('library.prepareCleanup', prepare, []), true);
  assert.equal(validCommand('library.recycleDuplicates', execute, []), true);
  assert.equal(validCommand('library.forceRecycleDuplicate', force, []), true);
  for (const patch of [{ path: 'C:/private' }, { keepId: '../notes.chart' }, { revision: -1 }, { contextId: 'x' }]) assert.equal(validCommand('library.prepareCleanup', { ...prepare, ...patch }, []), false);
  for (const patch of [{ path: 'C:/private' }, { ids: [] }, { ids: [id, id] }, { ids: ['../notes.chart'] }, { revision: NaN }, { planId: 'x' }, { permanent: true }]) assert.equal(validCommand('library.recycleDuplicates', { ...execute, ...patch }, []), false);
  for (const patch of [{ path: 'C:/private' }, { id: '../notes.chart' }, { revision: NaN }, { planId: 'x' }, { permanent: true }, { ids: [id] }]) assert.equal(validCommand('library.forceRecycleDuplicate', { ...force, ...patch }, []), false);
  assert.equal(validCommand('library.cleanupReview', execute, []), false);
});

test('bulk differing-copy IPC accepts only server plans and unique selected IDs from the main panel', () => {
  const request = { planId: 'a'.repeat(32), revision: 1, ids: ['b'.repeat(64), 'c'.repeat(64)] };
  for (const command of ['library.prepareBulkCleanup', 'library.cancelBulkCleanup']) {
    for (const empty of [undefined, null, {}]) assert.equal(validCommand(command, empty, []), true);
    for (const extra of [[], { path: 'C:/Songs' }, { all: true }]) assert.equal(validCommand(command, extra, []), false);
  }
  assert.equal(validCommand('library.recycleBulkDifferences', request, []), true);
  for (const extra of [{ ids: [] }, { ids: [request.ids[0], request.ids[0]] }, { ids: ['../notes.chart'] },
    { revision: -1 }, { revision: NaN }, { planId: 'unknown' }, { path: 'C:/Songs' }, { permanent: true }, { keeperId: request.ids[0] }]) {
    assert.equal(validCommand('library.recycleBulkDifferences', { ...request, ...extra }, []), false);
  }
  assert.equal(validCommand('library.bulkCleanupReview', request, []), false);
});

async function cleanupHostFixture(t, { differentNotes = false, differentAudio = false, differentExtra = false } = {}) {
  const f = await hostFixture(t), fs = require('node:fs/promises'), songs = path.join(f.directory, 'Songs');
  for (const name of ['A', 'B', 'C']) {
    const folder = path.join(songs, name); await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'song.ini'), '[song]\nname = Example\nartist = Band\ncharter = Creator\n');
    await fs.writeFile(path.join(folder, 'notes.chart'), differentNotes && name === 'B' ? '[Song]\n{}\n[ExpertSingle]\n{\n0 = N 1 0\n}' : '[Song]\n{}\n[ExpertSingle]\n{\n0 = N 0 0\n}');
    await fs.writeFile(path.join(folder, 'song.ogg'), differentAudio && name === 'B' ? 'different-audio-bytes' : 'fixture-audio-bytes');
    if (differentExtra && name === 'B') await fs.writeFile(path.join(folder, 'extra-metadata.txt'), 'different verified extra file');
  }
  const panel = await f.host.open();
  const command = (name, payload) => f.handlers.get('companion:command')(f.eventFor(panel), name, payload);
  await f.host.library.selectRoot(songs);
  const until = Date.now() + 5000;
  while (f.host.library.status().status === 'scanning' && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.host.library.status().status, 'ready');
  const revision = f.host.library.status().revision, rows = (await f.host.library.query({ duplicates: 'possible' })).items;
  const keepId = rows.find(item => item.relativePath === 'A/notes.chart').id;
  const compared = await command('library.compareDuplicates', { id: keepId, revision }); assert.equal(compared.ok, true, compared.error);
  const contextId = compared.result.contextId;
  assert.equal((await command('library.chooseDuplicate', { contextId, revision, id: keepId })).ok, true);
  const prepared = await command('library.prepareCleanup', { contextId, revision, keepId }); assert.equal(prepared.ok, true, prepared.error);
  if (differentNotes || differentAudio || differentExtra) { assert.equal(prepared.result.candidates.filter(item => item.forceable).length, 1); assert.equal(prepared.result.candidates.filter(item => item.eligible).length, 1); }
  else assert.ok(prepared.result.candidates.every(item => item.eligible));
  const payload = { planId: prepared.result.planId, revision, ids: prepared.result.candidates.filter(item => item.eligible).map(item => item.id) };
  return { ...f, fs, songs, panel, command, plan: prepared.result, payload };
}


test('native cleanup defaults to cancel and recycles only the explicitly selected copy', async t => {
  const f = await cleanupHostFixture(t), recycled = [];
  f.shell.trashItem = async target => { recycled.push(target); await f.fs.rename(target, path.join(f.directory, 'fake-recycle-' + path.basename(target))); };
  let confirmations = 0;
  f.dialog.showMessageBox = async (owner, options) => {
    confirmations++; assert.equal(owner, f.panel); assert.equal(options.defaultId, 0); assert.equal(options.cancelId, 0);
    assert.ok(options.detail.includes('A')); assert.match(options.detail, /Dossier complet|Entire folder/); return { response: 0 };
  };
  const selection = { ...f.payload, ids: [f.payload.ids[0]] };
  assert.deepEqual(await f.command('library.recycleDuplicates', selection), { ok: true, cancelled: true });
  assert.equal(confirmations, 1); assert.deepEqual(recycled, []);
  await f.host.setOverlay(true);
  assert.equal((await f.handlers.get('companion:command')(f.eventFor(f.host.getOverlay()), 'library.recycleDuplicates', selection)).ok, false);
  assert.equal((await f.command('library.recycleDuplicates', { ...selection, ids: [f.plan.keepId] })).ok, false);
  assert.equal(confirmations, 1);
  f.dialog.showMessageBox = async () => ({ response: 1 });
  const result = await f.command('library.recycleDuplicates', selection);
  assert.equal(result.ok, true, result.error); assert.deepEqual(result.result.recycledIds, selection.ids); assert.deepEqual(result.result.failed, []); assert.equal(result.result.refreshRequested, false);
  assert.equal(recycled.length, 1);
  const remaining = await f.fs.readdir(f.songs); assert.equal(remaining.length, 2); assert.ok(remaining.includes('A'));
  const until = Date.now() + 5000;
  while (f.host.library.status().status === 'scanning' && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.host.library.status().count, 2);
  assert.equal((await f.command('library.recycleDuplicates', selection)).ok, false, 'a consumed plan cannot run again');
});


test('verified differences require reinforced native confirmation and only then reach the Recycle Bin', async t => {
  for (const options of [{ differentNotes: true }, { differentAudio: true }, { differentExtra: true }]) {
    const f = await cleanupHostFixture(t, options), recycled = [];
    const forced = f.plan.candidates.find(item => item.forceable);
    assert.ok(forced); assert.equal(forced.eligible, false);
    const request = { planId: f.plan.planId, revision: f.plan.revision, id: forced.id };
    const directReview = await f.host.library.cleanupForceReview(request); assert.deepEqual(directReview.candidates.map(item => item.id), [forced.id]);
    f.shell.trashItem = async target => { recycled.push(target); await f.fs.rename(target, path.join(f.directory, 'fake-force-recycle-' + path.basename(target))); };
    let optionsSeen;
    f.dialog.showMessageBox = async (owner, dialogOptions) => {
      assert.equal(owner, f.panel); optionsSeen = dialogOptions; return { response: 0 };
    };
    assert.deepEqual(await f.command('library.forceRecycleDuplicate', request), { ok: true, cancelled: true });
    assert.equal(recycled.length, 0); assert.equal(optionsSeen.defaultId, 0); assert.equal(optionsSeen.cancelId, 0);
    assert.match(optionsSeen.title, /Supprimer quand même|Delete this copy anyway/);
    assert.match(optionsSeen.message, /copie vérifiée diffère|verified copy differs/i);
    assert.match(optionsSeen.detail, /Version conservée|Kept version/);
    assert.match(optionsSeen.detail, /audio/i);
    assert.match(optionsSeen.detail, /fichiers non audio|non-audio files/i);
    assert.match(optionsSeen.detail, /notes/i);
    f.dialog.showMessageBox = async () => ({ response: 1 });
    const result = await f.command('library.forceRecycleDuplicate', request);
    assert.equal(result.ok, true, result.error); assert.deepEqual(result.result.recycledIds, [forced.id]); assert.deepEqual(result.result.failed, []);
    assert.equal(recycled.length, 1);
    const remaining = (await f.fs.readdir(f.songs)).sort(); assert.deepEqual(remaining, ['A', 'C']);
  }
});

async function bulkCleanupHostFixture(t) {
  const f = await cleanupHostFixture(t, { differentNotes: true });
  for (const name of ['D', 'E', 'F']) {
    const folder = path.join(f.songs, name); await f.fs.mkdir(folder);
    await f.fs.writeFile(path.join(folder, 'song.ini'), '[song]\nname = Second song\nartist = Band\ncharter = Creator\n');
    await f.fs.writeFile(path.join(folder, 'notes.chart'), '[Song]\n{}\n[ExpertSingle]\n{\n0 = N ' + (name === 'E' ? '1' : '0') + ' 0\n}');
    await f.fs.writeFile(path.join(folder, 'song.ogg'), 'fixture-audio-bytes');
  }
  assert.equal((await f.command('library.scan', { mode: 'full' })).ok, true);
  const until = Date.now() + 10000;
  while (f.host.library.status().status === 'scanning' && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(f.host.library.status().count, 6);
  const revision = f.host.library.status().revision, rows = (await f.host.library.query({ duplicates: 'possible' })).items;
  for (const name of ['A', 'D']) {
    const id = rows.find(row => row.relativePath === name + '/notes.chart').id;
    const comparison = await f.command('library.compareDuplicates', { id, revision }); assert.equal(comparison.ok, true);
    assert.equal((await f.command('library.chooseDuplicate', { contextId: comparison.result.contextId, revision, id })).ok, true);
  }
  const prepared = await f.command('library.prepareBulkCleanup', {}); assert.equal(prepared.ok, true, prepared.error);
  assert.deepEqual(prepared.result.candidates.map(candidate => candidate.targetRelativePath).sort(), ['B', 'E']);
  return { ...f, bulk: prepared.result, revision, lastScanAt: f.host.library.status().lastScanAt };
}

test('one bulk native confirmation binds each selected differing copy to its own keeper and preserves all others', async t => {
  const f = await bulkCleanupHostFixture(t), recycled = [];
  const request = { planId: f.bulk.planId, revision: f.revision, ids: f.bulk.candidates.map(candidate => candidate.id) };
  f.shell.trashItem = async target => { recycled.push(path.basename(target)); await f.fs.rename(target, path.join(f.directory, 'fake-bulk-' + path.basename(target))); };
  let confirmations = 0;
  f.dialog.showMessageBox = async (owner, options) => {
    confirmations++; assert.equal(owner, f.panel); assert.equal(options.defaultId, 0); assert.equal(options.cancelId, 0);
    assert.match(options.title, /versions différentes sélectionnées|selected different versions/);
    assert.match(options.detail, /notes/i); assert.match(options.detail, /A/); assert.match(options.detail, /D/);
    assert.match(options.detail, /B/); assert.match(options.detail, /E/); return { response: 0 };
  };
  assert.deepEqual(await f.command('library.recycleBulkDifferences', request), { ok: true, cancelled: true });
  assert.deepEqual(recycled, []); assert.equal(f.host.library.status().count, 6);
  confirmations = 0; f.dialog.showMessageBox = async () => { confirmations++; return { response: 1 }; };
  const result = await f.command('library.recycleBulkDifferences', request);
  assert.equal(result.ok, true, result.error); assert.equal(confirmations, 1);
  assert.deepEqual(result.result.recycledIds.sort(), [...request.ids].sort()); assert.deepEqual(result.result.failed, []);
  assert.equal(result.result.refreshRequested, false); assert.deepEqual(recycled, ['B', 'E']);
  assert.deepEqual((await f.fs.readdir(f.songs)).sort(), ['A', 'C', 'D', 'F']);
  assert.equal(f.host.library.status().count, 4); assert.equal(f.host.library.status().revision, f.revision + 1);
  assert.equal(f.host.library.status().lastScanAt, f.lastScanAt); assert.equal(f.host.library.status().cleanupRefreshPending, true);
  assert.equal((await f.command('library.recycleBulkDifferences', request)).ok, false);
  assert.equal(confirmations, 1, 'used plans cannot open another native confirmation');
});

test('changing the second selected bundle during bulk confirmation prevents every recycle', async t => {
  const f = await bulkCleanupHostFixture(t), recycled = [];
  f.shell.trashItem = async target => { recycled.push(target); };
  f.dialog.showMessageBox = async () => {
    await f.fs.writeFile(path.join(f.songs, 'E', 'notes.chart'), '[Song]\n{}\n[ExpertSingle]\n{\n0 = N 2 0\n}');
    return { response: 1 };
  };
  const result = await f.command('library.recycleBulkDifferences', { planId: f.bulk.planId, revision: f.revision, ids: f.bulk.candidates.map(candidate => candidate.id) });
  assert.ok(result.ok === false || result.result.recycledIds.length === 0);
  assert.deepEqual(recycled, []); assert.equal(f.host.library.status().count, 6);
  assert.deepEqual((await f.fs.readdir(f.songs)).sort(), ['A', 'B', 'C', 'D', 'E', 'F']);
});

test('cleanup refuses a copy whose audio changes while native confirmation is open', async t => {
  const f = await cleanupHostFixture(t); let recycled = 0;
  f.shell.trashItem = async () => { recycled++; };
  const selection = { ...f.payload, ids: [f.payload.ids[0]] };
  f.dialog.showMessageBox = async () => {
    const copy = f.plan.candidates.find(item => item.id === selection.ids[0]);
    await f.fs.writeFile(path.join(f.songs, copy.targetRelativePath, 'song.ogg'), 'edited audio');
    return { response: 1 };
  };
  const result = await f.command('library.recycleDuplicates', selection);
  assert.equal(result.ok, true, result.error); assert.deepEqual(result.result.recycledIds, []); assert.equal(result.result.failed.length, 1); assert.equal(recycled, 0);
  assert.deepEqual((await f.fs.readdir(f.songs)).sort(), ['A', 'B', 'C']);
});


test('native recycling reports partial results without a permanent-delete fallback', async t => {
  const f = await cleanupHostFixture(t); let calls = 0;
  f.dialog.showMessageBox = async () => ({ response: 1 });
  f.shell.trashItem = async target => {
    if (++calls === 2) throw Error('Recycle unavailable');
    await f.fs.rename(target, path.join(f.directory, 'fake-recycle-' + path.basename(target)));
  };
  const result = await f.command('library.recycleDuplicates', f.payload);
  assert.equal(result.ok, true, result.error); assert.equal(result.result.recycledIds.length, 1); assert.equal(result.result.failed.length, 1); assert.equal(calls, 2);
  const remaining = await f.fs.readdir(f.songs); assert.equal(remaining.length, 2); assert.ok(remaining.includes('A'));
});


test('closing the panel cancels a pending cleanup confirmation', async t => {
  const f = await cleanupHostFixture(t); let settle, calls = 0;
  f.shell.trashItem = async () => { calls++; };
  f.dialog.showMessageBox = () => new Promise(resolve => { settle = resolve; });
  const action = f.command('library.recycleDuplicates', f.payload);
  const until = Date.now() + 5000;
  while (!settle && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(settle);
  assert.equal((await f.command('library.scan', { mode: 'full' })).ok, false);
  f.panel.destroy(); await f.host.stop(); settle({ response: 1 });
  assert.deepEqual(await action, { ok: true, cancelled: true }); assert.equal(calls, 0);
});


test('host shutdown drains an in-flight recycle and prevents recycling the next copy', async t => {
  const f = await cleanupHostFixture(t); let settle, calls = 0, stopped = false;
  f.dialog.showMessageBox = async () => ({ response: 1 });
  f.shell.trashItem = () => { calls++; return new Promise(resolve => { settle = resolve; }); };
  const action = f.command('library.recycleDuplicates', f.payload);
  const until = Date.now() + 5000;
  while (!settle && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(settle);
  const shutdown = f.host.stop().then(() => { stopped = true; });
  await new Promise(resolve => setTimeout(resolve, 20)); assert.equal(stopped, false);
  settle(); const result = await action; await shutdown;
  assert.equal(result.ok, true, result.error); assert.equal(result.result.recycledIds.length, 1); assert.equal(result.result.cancelled, true); assert.equal(calls, 1);
});


async function badSongsHostFixture(t, hostOptions = {}) {
  const f = await hostFixture(t, hostOptions), fs = require('node:fs/promises'), os = require('node:os');
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'chartshub-bad-host-')), songs = path.join(base, 'Songs'), filename = path.join(base, 'badsongs.txt');
  await fs.mkdir(songs);
  for (const name of ['A','B']) { const folder = path.join(songs, name); await fs.mkdir(folder); await fs.writeFile(path.join(folder, 'notes.chart'), '[Song]\n{}\n[ExpertSingle]\n{\n0 = N 0 0\n}'); await fs.writeFile(path.join(folder, 'song.ini'), '[song]\nname=Example\nartist=Band\ncharter=Creator\n'); }
  await fs.writeFile(filename, 'ERROR: These folders have corrupt (or broken) notes.mid or notes.chart files!\n' + ['A','B'].map(name => path.join(songs,name)).join('\n') + '\n');
  // hostFixture's earlier after hook already drains and disposes the host before
  // removing its profile. Do not stop it again after that profile is deleted.
  t.after(async () => { assert.equal(path.dirname(base), await fs.realpath(os.tmpdir())); assert.match(path.basename(base), /^chartshub-bad-host-/); await fs.rm(base, {recursive:true,force:true}); });
  const panel = await f.host.open(), command = (name, payload) => f.handlers.get('companion:command')(f.eventFor(panel), name, payload);
  await f.host.library.selectRoot(songs);
  for (let attempt = 0; attempt < 300 && f.host.library.status().status === 'scanning'; attempt++) await new Promise(resolve => setTimeout(resolve,10));
  assert.equal(f.host.library.status().status, 'ready');
  f.dialog.showOpenDialog = async (owner, options) => { assert.equal(owner,panel); assert.match(options.title,/badsongs\.txt/); return {canceled:false,filePaths:[filename]}; };
  const prepared = await command('library.chooseBadSongs', {}); assert.equal(prepared.ok,true,prepared.error); assert.ok(prepared.result.entries.every(entry => entry.eligible));
  return { ...f, fs, base, songs, filename, panel, command, plan: prepared.result, payload: {planId:prepared.result.planId,revision:prepared.result.revision,ids:prepared.result.entries.map(entry=>entry.id)} };
}
test('bad songs cleanup IPC denies paths, warnings, duplicate IDs and non-panel requests', async t => {
  const f = await badSongsHostFixture(t);
  for (const payload of [{...f.payload,rootPath:f.songs}, {...f.payload,ids:[]}, {...f.payload,ids:[f.payload.ids[0],f.payload.ids[0]]}, {...f.payload,planId:'../badsongs.txt'}]) assert.equal(validCommand('library.recycleBadSongs',payload,[]),false);
  assert.equal(validCommand('library.prepareBadSongs',{filename:f.filename},[]),false); assert.equal(validCommand('library.badSongsReview',f.payload,[]),false);
  const forged={sender:{},senderFrame:{url:'chartshub-companion://app/ui/overlay.html'}};
  assert.equal((await f.handlers.get('companion:command')(forged,'library.recycleBadSongs',f.payload)).ok,false);
  assert.equal(trustedFiltersWidgetCommand(f.eventFor(f.panel),f.panel,'library.recycleBadSongs',f.payload),false);
  assert.equal(require('../companion/security.cjs').trustedCatalogueWidgetCommand(f.eventFor(f.panel),f.panel,'library.recycleBadSongs',f.payload),false);
});
test('bad songs native confirmation starts cancelled and recycles only the explicitly selected chart', async t => {
  const f = await badSongsHostFixture(t), recycled=[]; let accepted=false, confirmations=0;
  f.shell.trashItem=async target=>{recycled.push(target);await f.fs.rename(target,path.join(f.base,'fake-bin-'+path.basename(target)));};
  f.dialog.showMessageBox=async(owner,options)=>{confirmations++;assert.equal(owner,f.panel);assert.equal(options.defaultId,0);assert.equal(options.cancelId,0);assert.ok(options.detail.includes(f.songs));assert.ok(options.detail.includes(path.join(f.songs,'A')));assert.equal(options.detail.includes(path.join(f.songs,'B')),false);return{response:accepted?1:0};};
  const request={...f.payload,ids:[f.payload.ids[0]]};assert.deepEqual(await f.command('library.recycleBadSongs',request),{ok:true,cancelled:true});assert.deepEqual(recycled,[]);
  accepted=true;const response=await f.command('library.recycleBadSongs',request);assert.equal(response.ok,true,response.error);assert.equal(response.result.recycledIds.length,1);assert.deepEqual(recycled,[path.join(f.songs,'A')]);assert.ok(await f.fs.stat(path.join(f.songs,'B')));assert.equal(confirmations,2);assert.equal(f.host.library.status().cleanupRefreshPending,true);
});
test('bad songs report changed during native confirmation blocks every target', async t => {
  const f = await badSongsHostFixture(t), recycled=[];f.shell.trashItem=async target=>{recycled.push(target);};
  f.dialog.showMessageBox=async()=>{await f.fs.appendFile(f.filename,'\n');return{response:1};};
  const response=await f.command('library.recycleBadSongs',f.payload);assert.equal(response.ok,true,response.error);assert.equal(response.result.reportInvalidated,true);assert.equal(response.result.plan,undefined);assert.equal(response.result.recycledIds.length,0);assert.deepEqual(recycled,[]);
});
test('bad songs batch keeps a changed second chart and its current index row', async t => {
  const f = await badSongsHostFixture(t), recycled=[];const before=f.host.library.status().lastScanAt;
  f.dialog.showMessageBox=async()=>({response:1});f.shell.trashItem=async target=>{recycled.push(target);await f.fs.rename(target,path.join(f.base,'fake-bin-'+path.basename(target)));await f.fs.writeFile(path.join(f.songs,'B','notes.chart'),'edited after confirmation');};
  const response=await f.command('library.recycleBadSongs',f.payload);assert.equal(response.ok,true,response.error);assert.equal(response.result.recycledIds.length,1);assert.equal(response.result.failed.length,1);assert.deepEqual(recycled,[path.join(f.songs,'A')]);assert.equal(f.host.library.status().count,1);assert.equal(f.host.library.status().lastScanAt,before);assert.equal(f.host.library.status().cleanupRefreshPending,true);
});
test('a Recycle Bin refusal preserves that chart while the next approved folder is processed', async t => {
  const f = await badSongsHostFixture(t), attempts=[];
  f.dialog.showMessageBox=async()=>({response:1});
  f.shell.trashItem=async target=>{
    const name=path.basename(target); attempts.push(name);
    if(name==='A') throw Error('Native recycle failed');
    await f.fs.rename(target,path.join(f.base,'fake-bin-'+name));
  };
  const response=await f.command('library.recycleBadSongs',f.payload);
  assert.equal(response.ok,true,response.error); assert.deepEqual(attempts,['A','B']);
  assert.deepEqual(response.result.failed,[{id:f.payload.ids[0],reason:'trash-refused'}]);
  assert.deepEqual(response.result.recycledIds,[f.payload.ids[1]]);
  assert.equal(response.result.plan.entries[0].blocked,'trash-refused');
  assert.ok((await f.fs.lstat(path.join(f.songs,'A'))).isDirectory());
  assert.ok((await f.fs.lstat(path.join(f.base,'fake-bin-B'))).isDirectory());
  assert.equal(f.host.library.status().count,1);
});

async function selectedRemovalHostFixture(t, options) {
  const f = await badSongsHostFixture(t, options);
  const queried = await f.command('library.selectedRemovalQuery', { offset: 0, limit: 50 });
  assert.equal(queried.ok, true, queried.error); assert.equal(queried.result.total, 2);
  const first = queried.result.items.find(item => item.relativePath === 'A/notes.chart');
  const other = queried.result.items.find(item => item.relativePath === 'B/notes.chart');
  assert.ok(first); assert.ok(other);
  const selection = { rootKey: queried.result.rootKey, revision: queried.result.revision, ids: [first.id] };
  const prepared = await f.command('library.prepareSelectedRemoval', selection);
  assert.equal(prepared.ok, true, prepared.error); assert.equal(prepared.result.eligibleCount, 1); assert.equal(prepared.result.blockedCount, 0);
  const request = { planId: prepared.result.planId, rootKey: selection.rootKey, revision: selection.revision };
  return { ...f, selection, request, first, other };
}

test('selected chart removal defaults to native Cancel and only the exact approved IDs can reach trash', async t => {
  const f = await selectedRemovalHostFixture(t), recycled = []; let accepted = false, confirmations = 0;
  f.shell.trashItem = async target => { recycled.push(target); await f.fs.rename(target, path.join(f.base, 'fake-selected-bin-' + path.basename(target))); };
  f.dialog.showMessageBox = async (owner, options) => {
    confirmations++; assert.equal(owner, f.panel); assert.equal(options.defaultId, 0); assert.equal(options.cancelId, 0); assert.equal(options.noLink, true);
    assert.ok(options.detail.includes(f.songs)); assert.ok(options.detail.includes(path.join(f.songs, 'A'))); assert.equal(options.detail.includes(path.join(f.songs, 'B')), false);
    assert.match(options.buttons[0], /Annuler|Cancel/); return { response: accepted ? 1 : 0 };
  };
  assert.deepEqual(await f.command('library.recycleSelectedRemoval', f.request), { ok: true, cancelled: true }); assert.deepEqual(recycled, []);
  for (const request of [{ ...f.request, ids: [f.other.id] }, { ...f.request, target: path.join(f.songs, 'B') }, { ...f.request, rootPath: f.songs }]) assert.equal((await f.command('library.recycleSelectedRemoval', request)).ok, false);
  assert.equal((await f.command('library.prepareSelectedRemoval', { ...f.selection, ids: [f.first.id, f.first.id] })).ok, false);
  const forged = { sender: {}, senderFrame: { url: 'chartshub-companion://app/ui/overlay.html' } };
  assert.equal((await f.handlers.get('companion:command')(forged, 'library.recycleSelectedRemoval', f.request)).ok, false); assert.equal(confirmations, 1);
  accepted = true; const result = await f.command('library.recycleSelectedRemoval', f.request);
  assert.equal(result.ok, true, result.error); assert.deepEqual(result.result.recycledIds, [f.first.id]); assert.deepEqual(result.result.failed, []);
  assert.deepEqual(recycled, [path.join(f.songs, 'A')]); assert.ok(await f.fs.stat(path.join(f.songs, 'B'))); assert.equal(f.host.library.status().count, 1); assert.equal(confirmations, 2);
  assert.equal((await f.command('library.recycleSelectedRemoval', f.request)).ok, false, 'consumed approval cannot be replayed');
});

test('selected chart removal rechecks file identities after native confirmation before any trash operation', async t => {
  const f = await selectedRemovalHostFixture(t), recycled = [];
  f.shell.trashItem = async target => { recycled.push(target); };
  f.dialog.showMessageBox = async () => { await f.fs.writeFile(path.join(f.songs, 'A', 'notes.chart'), 'local edit while the native confirmation is open'); return { response: 1 }; };
  const result = await f.command('library.recycleSelectedRemoval', f.request);
  assert.equal(result.ok, true, result.error); assert.deepEqual(result.result.recycledIds, []); assert.equal(result.result.failed.length, 1); assert.deepEqual(recycled, []);
  assert.equal(f.host.library.status().count, 2); assert.equal(await f.fs.readFile(path.join(f.songs, 'A', 'notes.chart'), 'utf8'), 'local edit while the native confirmation is open'); assert.ok(await f.fs.stat(path.join(f.songs, 'B')));
});

test('selected chart removal rejects a replaced Songs root even when replacement names and bytes match', async t => {
  const f = await selectedRemovalHostFixture(t), recycled = [], originalRoot = path.join(f.base, 'OriginalSongs');
  f.shell.trashItem = async target => { recycled.push(target); };
  f.dialog.showMessageBox = async () => {
    await f.fs.rename(f.songs, originalRoot); await f.fs.cp(originalRoot, f.songs, { recursive: true, errorOnExist: true, force: false }); return { response: 1 };
  };
  const result = await f.command('library.recycleSelectedRemoval', f.request);
  assert.equal(result.ok, true, result.error); assert.deepEqual(result.result.recycledIds, []); assert.equal(result.result.failed.length, 1); assert.deepEqual(recycled, []);
  for (const root of [f.songs, originalRoot]) for (const name of ['A', 'B']) assert.ok(await f.fs.stat(path.join(root, name, 'notes.chart')));
  assert.equal(f.host.library.status().count, 2);
});

test('an in-flight catalogue synchronization blocks selected removal before native confirmation', async t => {
  let entered; const pageEntered = new Promise(resolve => { entered = resolve; });
  const f = await selectedRemovalHostFixture(t, { measurementOptions: { catalogueSyncClient: { page({ signal }) {
    entered(); return new Promise((resolve, reject) => { const abort = () => reject(Object.assign(Error('Synthetic paused inventory'), { name: 'AbortError', code: 'ABORT_ERR' })); if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true }); });
  } } } });
  const recycled = []; let confirmations = 0; f.shell.trashItem = async target => { recycled.push(target); };
  f.dialog.showMessageBox = async () => { confirmations++; return { response: 1 }; };
  await f.host.downloads.selectRoot(f.songs);
  try {
    const started = await f.command('catalogueSync.analyze', { mode: 'all', concurrency: 1, includeVideo: false }); assert.equal(started.ok, true, started.error); await pageEntered;
    assert.equal(f.host.snapshot().catalogueSync.phase, 'analyzing');
    const preparation = await f.command('library.prepareSelectedRemoval', f.selection); assert.equal(preparation.ok, false); assert.equal(preparation.code, 'SYNC_BUSY');
    const result = await f.command('library.recycleSelectedRemoval', f.request); assert.ok(result.ok === false || result.cancelled === true);
    assert.equal(confirmations, 0); assert.deepEqual(recycled, []); assert.equal(f.host.library.status().count, 2);
  } finally { assert.equal((await f.command('catalogueSync.pause', {})).ok, true); }
  assert.equal(f.host.snapshot().catalogueSync.phase, 'paused');
});
