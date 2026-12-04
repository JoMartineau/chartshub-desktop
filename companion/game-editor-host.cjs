'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile } = require('node:child_process');
const { createGameEditor, validateGameEditorCommand, validateImport } = require('./game-editor-service.cjs');
const { createGameEditorDriver } = require('./game-editor-driver.cjs');
const { createGameEditorAssets } = require('./game-editor-assets.cjs');
const { createGameEditorLauncher } = require('./game-editor-launch.cjs');
const { installVisualModule, readVisualInstallation } = require('./game-editor-install.cjs');

const execute = promisify(execFile);
const EMPTY_COMMANDS = new Set(['chooseRoot', 'installModule', 'importDialog', 'launchGame']);
function validGameEditorHostCommand(command, payload = {}) {
  if (typeof command !== 'string' || !command.startsWith('gameEditor.') || !payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const action = command.slice(11), fields = Object.keys(payload);
  if (EMPTY_COMMANDS.has(action)) return fields.length === 0;
  if (action === 'importAsset') return fields.length === 1 && ['image', 'audio', 'font'].includes(payload.kind);
  if (action === 'exportDialog') return fields.every(key => key === 'id') && (payload.id === undefined || typeof payload.id === 'string' && payload.id.length <= 80);
  return validateGameEditorCommand(command, payload);
}

function createGameEditorHost({ dataDirectory, packageDirectory, getOwner, getGameRoot, getGameState, getSelectedSongId, getLanguage,
  dialog, globalShortcut, active = () => true, onChange = () => {},
  createDriver = createGameEditorDriver, createAssets = createGameEditorAssets, createLauncher = createGameEditorLauncher }) {
  let service, driver, files, disposed = false, initialized = false, dialogOpen = false, installing = false;
  let selectedRoot = null, installation = null, setupError = null, sentControls = null;
  const registered = new Map(), failedShortcuts = [];
  const selectionFile = path.join(dataDirectory, 'game-editor-installation.json');
  const launcher = createLauncher({ getGameRoot: () => selectedRoot || getGameRoot?.(), active: () => active() && !disposed });
  const notify = () => { if (!disposed) { try { onChange(); } catch {} } };
  function runtime(native = driver?.status()) {
    const current = getGameState?.() || {};
    const nativeRuntime = native?.runtime || {};
    const nativeSong = nativeRuntime.nowPlaying;
    const nativeHasSong = typeof nativeSong?.title === 'string' && nativeSong.title.trim().length > 0;
    const sameSong = nativeHasSong && current.nowPlaying?.title === nativeSong.title
      && current.nowPlaying?.artist === nativeSong.artist && current.nowPlaying?.charter === nativeSong.charter;
    const song = nativeHasSong ? { ...(sameSong ? current.nowPlaying : {}), ...nativeSong } : current.nowPlaying;
    const selectedId = getSelectedSongId?.();
    const resolved = song && (!nativeHasSong || sameSong) && typeof selectedId === 'string' && /^[a-f0-9]{64}$/.test(selectedId)
      ? { ...song, id: selectedId } : song;
    const stats = current.performance?.active?.stats;
    return { ...nativeRuntime, gameplay: nativeRuntime.gameplay || current.gameplay,
      combo: Number.isFinite(nativeRuntime.combo) ? nativeRuntime.combo : stats?.combo,
      misses: Number.isFinite(nativeRuntime.misses) ? nativeRuntime.misses : stats?.misses,
      nowPlaying: resolved, native, metrics: native?.metrics };
  }
  function changed() {
    if (initialized) reconcileShortcuts();
    void driver?.publishEditor?.().catch(() => {});
    notify();
  }
  files = createAssets({ dataDirectory, getAssets: () => service?.snapshot().assets || [] });
  driver = createDriver({
    resolveAssets: theme => files.resolve(theme),
    getEditorSnapshot: () => {
      if (!service) return null;
      const editor = service.snapshot();
      return { ...editor, language: getLanguage?.(), native: { ...editor.native, connected: active() && !disposed && editor.native.connected === true } };
    },
    onChange: status => {
      service?.updateRuntime(runtime(status));
      if (initialized) reconcileController(status);
      notify();
    },
    onAction: async action => {
      if (!active() || disposed) return { ok: false, code: 'GAME_EDITOR_UNAVAILABLE' };
      if (action && typeof action === 'object' && action.action === 'command') {
        if (!validateGameEditorCommand(action.command, action.payload)) return { ok: false, code: 'GAME_EDITOR_PANEL_ACTION_INVALID' };
        const result = await service.command(action.command, action.payload);
        const automatic = new Set(['gameEditor.edit', 'gameEditor.updateElement', 'gameEditor.update',
          'gameEditor.selectProfile', 'gameEditor.resetElement', 'gameEditor.resetOption', 'gameEditor.undo', 'gameEditor.redo']);
        const canApply = action.command !== 'gameEditor.resetOption' || result.state?.draft.enabled === true;
        if (result.ok && action.applyLive && canApply && automatic.has(action.command) && active() && !disposed) {
          return service.command('gameEditor.apply', { revision: result.state.revision });
        }
        return result;
      }
      if (action && typeof action === 'object' && action.action === 'edit') {
        const result = await service.command('gameEditor.edit', { element: action.element, property: action.property, value: action.value });
        if (result.ok && active() && !disposed) return service.command('gameEditor.apply', { revision: result.state.revision });
        return result;
      }
      return service.command('gameEditor.hotkey', { action });
    }
  });
  service = createGameEditor({ dataDirectory, driver, onChange: changed, active: () => active() && !disposed });

  function reconcileShortcuts() {
    const bindings = service.snapshot().bindings;
    const desired = new Map(bindings.map(binding => [binding.action, binding.shortcut]));
    for (const [action, shortcut] of registered) {
      if (desired.get(action) !== shortcut) { globalShortcut?.unregister(shortcut); registered.delete(action); }
    }
    failedShortcuts.length = 0;
    for (const [action, shortcut] of desired) {
      if (registered.get(action) === shortcut) continue;
      try {
        if (globalShortcut?.register(shortcut, () => {
          if (active() && !disposed) void service.command('gameEditor.hotkey', { action }).catch(() => {});
        })) registered.set(action, shortcut);
        else failedShortcuts.push(action);
      } catch { failedShortcuts.push(action); }
    }
    reconcileController(driver.status());
  }

  function reconcileController(status) {
    if (!status.connected) return;
    const controller = service.snapshot().controller;
    const signature = JSON.stringify([status.sessionId, controller]);
    if (sentControls?.signature === signature) return;
    const attempt = { signature };
    sentControls = attempt;
    void driver.configureControls({ controller }).catch(() => {
      if (sentControls === attempt) sentControls = null;
    });
  }

  async function load() {
    await service.load();
    try {
      const saved = JSON.parse(await fs.readFile(selectionFile, 'utf8'));
      if (saved.version === 1 && typeof saved.gameRoot === 'string' && path.isAbsolute(saved.gameRoot)) selectedRoot = saved.gameRoot;
    } catch (problem) { if (problem.code !== 'ENOENT') setupError = 'GAME_EDITOR_SELECTION_UNREADABLE'; }
    selectedRoot ||= getGameRoot?.() || null;
    if (selectedRoot) {
      try { await driver.setRoot(selectedRoot); } catch { setupError = 'GAME_EDITOR_GAME_REQUIRED'; }
      try { installation = await readVisualInstallation(selectedRoot); } catch { setupError = 'GAME_EDITOR_INSTALLATION_UNVERIFIED'; }
    }
    initialized = true;
    reconcileShortcuts();
    return snapshot();
  }

  function snapshot() {
    const native = driver.status();
    return { ...service.snapshot(), installation: { gameRoot: selectedRoot, installed: installation?.installed === true || native.connected === true,
      restartRequired: installation?.restartRequired === true && !driver.status().connected,
      panelInstalled: installation?.panelInstalled === true || native.panelAvailable === true, busy: installing, error: setupError },
      shortcutStatus: { registered: [...registered.keys()], unavailable: [...failedShortcuts] } };
  }

  async function withDialog(operation) {
    const owner = getOwner?.();
    if (!owner || owner.isDestroyed() || disposed || !active() || dialogOpen) return { ok: true, cancelled: true };
    dialogOpen = true;
    try { return await operation(owner); } finally { dialogOpen = false; notify(); }
  }

  async function chooseRoot() {
    return withDialog(async owner => {
      const result = await dialog.showOpenDialog(owner, { title: 'Clone Hero', properties: ['openDirectory'] });
      if (result.canceled || result.filePaths.length !== 1 || !active()) return { ok: true, cancelled: true };
      const selected = result.filePaths[0];
      await driver.setRoot(selected);
      await fs.mkdir(dataDirectory, { recursive: true });
      const temporary = selectionFile + '.tmp';
      await fs.writeFile(temporary, JSON.stringify({ version: 1, gameRoot: selected }) + '\n');
      await fs.rename(temporary, selectionFile);
      selectedRoot = selected;
      installation = await readVisualInstallation(selected);
      setupError = null;
      return { ok: true };
    });
  }

  async function isGameRunning() {
    if (process.platform !== 'win32') return false;
    const { stdout } = await execute('tasklist.exe', ['/FI', 'IMAGENAME eq Clone Hero.exe', '/FO', 'CSV', '/NH'], { windowsHide: true, timeout: 5000 });
    return /^"Clone Hero\.exe"/im.test(stdout);
  }

  async function command(name, payload = {}) {
    if (!validGameEditorHostCommand(name, payload) || disposed || !active()) return { ok: false, error: 'GAME_EDITOR_UNAVAILABLE' };
    try {
      if (name === 'gameEditor.chooseRoot') return await chooseRoot();
      if (name === 'gameEditor.launchGame') {
        const result = await launcher.launch();
        setupError = null; notify();
        return result;
      }
      if (name === 'gameEditor.installModule') {
        if (installing) return { ok: false, error: 'GAME_EDITOR_INSTALL_BUSY' };
        selectedRoot ||= getGameRoot?.() || null;
        if (!selectedRoot) { const result = await chooseRoot(); if (!result.ok || result.cancelled) return result; }
        installing = true; notify();
        try {
          installation = await installVisualModule({ gameRoot: selectedRoot, packageDirectory, isGameRunning });
          await driver.setRoot(selectedRoot);
          setupError = null;
          return installation;
        } finally { installing = false; notify(); }
      }
      if (name === 'gameEditor.importAsset') return await withDialog(async owner => {
        const filters = { image: ['png', 'jpg', 'jpeg', 'webp'], audio: ['wav', 'ogg', 'mp3'], font: ['ttf', 'otf', 'woff2'] };
        const picked = await dialog.showOpenDialog(owner, { title: 'ChartsHub — Ressource du thème', properties: ['openFile'], filters: [{ name: payload.kind, extensions: filters[payload.kind] }] });
        if (picked.canceled || picked.filePaths.length !== 1 || !active()) return { ok: true, cancelled: true };
        const asset = await files.importFile(picked.filePaths[0], payload.kind);
        return service.command('gameEditor.registerAsset', { asset });
      });
      if (name === 'gameEditor.importDialog') return await withDialog(async owner => {
        const picked = await dialog.showOpenDialog(owner, { title: 'ChartsHub — Importer un thème', properties: ['openFile'], filters: [{ name: 'ChartsHub', extensions: ['chartshub-theme', 'json'] }] });
        if (picked.canceled || picked.filePaths.length !== 1 || !active()) return { ok: true, cancelled: true };
        const imported = await files.decodePack(picked.filePaths[0], document => { validateImport(document); return document; });
        return service.command('gameEditor.importProfile', { document: imported.document });
      });
      if (name === 'gameEditor.exportDialog') return await withDialog(async owner => {
        const result = await service.command('gameEditor.exportProfile', payload);
        if (!result.ok || !result.document) return result;
        const picked = await dialog.showSaveDialog(owner, { title: 'ChartsHub — Exporter le thème',
          defaultPath: result.document.name.replace(/[<>:"/\\|?*]/g, '_') + '.chartshub-theme', filters: [{ name: 'ChartsHub', extensions: ['chartshub-theme'] }] });
        if (picked.canceled || !picked.filePath || !active()) return { ok: true, cancelled: true };
        await fs.writeFile(picked.filePath, await files.encodePack(result.document));
        return { ok: true };
      });
      const result = await service.command(name, payload);
      reconcileShortcuts();
      return result;
    } catch (problem) {
      const code = typeof problem.code === 'string' && /^GAME_EDITOR_[A-Z_]+$/.test(problem.code)
        ? problem.code : /^GAME_EDITOR_[A-Z_]+$/.test(problem.message) ? problem.message : 'GAME_EDITOR_ACTION_FAILED';
      setupError = code; notify();
      return { ok: false, error: code };
    }
  }
  return {
    load, snapshot, command,
    refreshLanguage: () => driver.publishEditor?.(),
    updateRuntime(state) { service.updateRuntime({ ...state, ...runtime() }); },
    serveAsset: (id, request) => files.serve(id, request),
    async flush() { await service.flush(); },
    async dispose() {
      disposed = true;
      launcher.dispose();
      for (const shortcut of registered.values()) globalShortcut?.unregister(shortcut);
      registered.clear();
      await driver.dispose();
      await service.dispose();
    }
  };
}

module.exports = { createGameEditorHost, validGameEditorHostCommand };
