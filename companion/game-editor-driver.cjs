'use strict';

const fs = require('node:fs/promises');
const { watch } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { ELEMENT_KEYS, validateProperty } = require('./game-editor-model.cjs');
const { normalizePanelAction, isFreshPanelAction, sanitizePanelContext, MAX_ACTION_BYTES } = require('./game-editor-panel.cjs');

const PROTOCOL = 1;
const MAX_STATE_BYTES = 256 * 1024;
const MAX_COMMAND_BYTES = 2 * 1024 * 1024;
const STALE_AFTER_MS = 4500;
const REQUEST_TIMEOUT_MS = 10000;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function failure(code) {
  return Object.assign(new Error(code), { code });
}

async function replaceBridgeFile(temporary, destination, isCurrent) {
  for (let attempt = 0; ; attempt++) {
    if (!isCurrent()) throw failure('GAME_EDITOR_CONNECTION_CHANGED');
    try { await fs.rename(temporary, destination); return; }
    catch (problem) {
      if (attempt >= 5 || !['EPERM', 'EBUSY', 'EACCES'].includes(problem.code)) throw problem;
      await new Promise(resolve => setTimeout(resolve, 10 * (attempt + 1)));
    }
  }
}

function normalizeNativeError(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^[a-z][a-z0-9_]{0,79}$/i.test(value)) return 'GAME_EDITOR_NATIVE_FAILURE';
  const code = value.toUpperCase();
  return code.startsWith('GAME_EDITOR_') ? code : 'GAME_EDITOR_' + code;
}

async function readState(filename, now) {
  let handle;
  try {
    const stat = await fs.lstat(filename);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > MAX_STATE_BYTES) return null;
    handle = await fs.open(filename, 'r');
    const bytes = Buffer.alloc(MAX_STATE_BYTES + 1);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
    if (bytesRead > MAX_STATE_BYTES) return null;
    const state = JSON.parse(bytes.subarray(0, bytesRead).toString('utf8'));
    if (state?.protocol !== PROTOCOL || !Number.isSafeInteger(state.processId) || state.processId < 1
      || typeof state.sessionId !== 'string' || !UUID.test(state.sessionId)
      || !Number.isFinite(state.writtenAt) || state.writtenAt > now + 1500
      || now - state.writtenAt > STALE_AFTER_MS) return null;
    return state;
  } catch (error) {
    if (['ENOENT', 'EBUSY', 'EACCES'].includes(error.code) || error instanceof SyntaxError) return null;
    throw error;
  } finally {
    await handle?.close();
  }
}

function projectState(state) {
  if (!state) return { connected: false, sessionId: null, capabilities: [], appliedRevision: null, visualActive: null, error: null, metrics: null };
  const capabilities = Array.isArray(state.capabilities)
    ? [...new Set(state.capabilities.filter(value => typeof value === 'string' && /^[a-z][a-z0-9_.]{0,100}$/i.test(value)))].slice(0, 256)
    : [];
  const unsupported = Array.isArray(state.unsupported)
    ? state.unsupported.filter(value => typeof value === 'string' && value.length <= 120).slice(0, 256) : [];
  const metrics = {};
  for (const name of ['fps', 'frameMs', 'cpuMs', 'gpuMs']) {
    const value = state.metrics?.[name];
    if (Number.isFinite(value) && value >= 0 && value <= 100000) metrics[name] = value;
  }
  metrics.timestampMs = state.writtenAt;
  const runtime = {};
  if (['idle', 'menu', 'loading', 'playing', 'paused', 'results'].includes(state.runtime?.gameplay?.state)) {
    runtime.gameplay = { state: state.runtime.gameplay.state };
  }
  if (state.runtime?.nowPlaying) {
    runtime.nowPlaying = {};
    for (const key of ['id', 'title', 'artist', 'charter']) {
      const value = state.runtime.nowPlaying[key];
      if (typeof value === 'string' && value.length <= 512) runtime.nowPlaying[key] = value;
    }
  }
  for (const key of ['combo', 'misses', 'starPower']) {
    const value = state.runtime?.[key];
    if (Number.isFinite(value) || typeof value === 'boolean') runtime[key] = value;
  }
  return {
    connected: true, capabilities, unsupported, metrics,
    sessionId: typeof state.sessionId === 'string' && UUID.test(state.sessionId) ? state.sessionId.toLowerCase() : null,
    gameVersion: typeof state.gameVersion === 'string' ? state.gameVersion.slice(0, 80) : null,
    appliedRevision: Number.isSafeInteger(state.appliedRevision) ? state.appliedRevision : null,
    visualActive: typeof state.visualActive === 'boolean' ? state.visualActive : null,
    error: normalizeNativeError(state.error),
    processId: state.processId,
    panelAvailable: state.panelAvailable === true,
    panelVisible: state.panelVisible === true,
    nativeEvents: Array.isArray(state.nativeEvents) ? [...new Set(state.nativeEvents.filter(value => ['hit', 'combo', 'miss', 'starPower'].includes(value)))] : [],
    runtime
  };
}

function normalizeQuickAction(value) {
  if (!value || typeof value !== 'object' || typeof value.id !== 'string' || !UUID.test(value.id)) return null;
  if (value.action === 'edit') {
    if (!ELEMENT_KEYS.includes(value.element) || typeof value.property !== 'string') return null;
    try { return { id: value.id, action: 'edit', element: value.element, property: value.property,
      value: validateProperty(value.property, value.value) }; } catch { return null; }
  }
  return ['undo', 'redo', 'apply', 'nextProfile', 'previousProfile', 'restoreOriginal', 'togglePanel'].includes(value.action)
    ? { id: value.id, action: value.action } : null;
}

function themeForNative(theme, capabilities) {
  const songProgress = theme.hudLayout?.songProgress;
  if (!songProgress) return theme;
  const { trackColor, markerColor, ...compatibleProgress } = songProgress;
  // The 0.1.23 module rejects unknown layout keys, even when their value is null.
  if (trackColor !== undefined && capabilities.includes('hudLayout.songProgress.trackColor')) compatibleProgress.trackColor = trackColor;
  if (markerColor !== undefined && capabilities.includes('hudLayout.songProgress.markerColor')) compatibleProgress.markerColor = markerColor;
  return { ...theme, hudLayout: { ...theme.hudLayout, songProgress: compatibleProgress } };
}

function createGameEditorDriver({ onChange = () => {}, onAction = () => {}, resolveAssets = async () => ({}), getEditorSnapshot = () => null, now = Date.now, processAlive } = {}) {
  const alive = processAlive ?? (id => {
    try { process.kill(id, 0); return true; } catch { return false; }
  });
  let gameRoot = null, directory = null, state = null, disposed = false;
  let epoch = 0, polling = false, signature = '', pendingActions = 0;
  let serial = Promise.resolve(), actionSerial = Promise.resolve();
  const connectionId = randomUUID();
  let watcher = null, watchTimer = null, contextWriting = false, contextDirty = false;
  let contextCompletion = Promise.resolve();
  let contextSignature = '', contextWrittenAt = 0, lastPanelActionId = null, panelActionError = null;
  let observedSessionId = null;
  const seenActions = new Set();
  const notify = () => { try { onChange(status()); } catch {} };
  const status = () => projectState(state);

  async function publishEditor(force = false) {
    if (contextWriting) { contextDirty = true; return contextCompletion; }
    contextWriting = true;
    let complete;
    contextCompletion = new Promise(resolve => { complete = resolve; });
    try {
      do {
        contextDirty = false;
        if (!directory || !state || disposed) return;
        const editor = sanitizePanelContext(getEditorSnapshot());
        if (!editor) return;
        const content = { ...editor, lastActionId: lastPanelActionId, actionError: panelActionError, sessionId: state.sessionId, connectionId, processId: state.processId };
        const signature = JSON.stringify(content);
        if (!force && signature === contextSignature && !(state.panelVisible === true && now() - contextWrittenAt >= 1000)) return;
        await ensureDirectory();
        const ticket = epoch, target = directory;
        const temporary = path.join(target, '.editor-state-' + randomUUID() + '.tmp');
        const bytes = Buffer.from(JSON.stringify({ protocol: PROTOCOL, writtenAt: now(), ...content }));
        if (bytes.length > MAX_STATE_BYTES) return;
        try {
          await fs.writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
          if (disposed || ticket !== epoch || target !== directory) return;
          await replaceBridgeFile(temporary, path.join(target, 'editor-state.json'), () => !disposed && ticket === epoch && target === directory);
          contextSignature = signature; contextWrittenAt = now();
        } finally { await fs.unlink(temporary).catch(() => {}); }
        force = false;
      } while (contextDirty);
    } finally { contextWriting = false; complete(); }
  }

  function rememberAction(id) {
    seenActions.add(id);
    while (seenActions.size > 256) seenActions.delete(seenActions.values().next().value);
  }

  function dispatch(action, ticket) {
    if (seenActions.has(action.id) || pendingActions >= 128) return;
    rememberAction(action.id);
    const sessionId = state?.sessionId;
    const isCurrent = () => !disposed && ticket === epoch && state?.sessionId === sessionId;
    pendingActions++;
    actionSerial = actionSerial.then(async () => {
      if (!isCurrent()) return;
      let result;
      try { result = await onAction(['edit', 'command'].includes(action.action) ? action : action.action); }
      catch { result = { ok: false, code: 'GAME_EDITOR_PANEL_ACTION_FAILED' }; }
      if (action.action === 'command' && isCurrent()) {
        lastPanelActionId = action.id;
        const code = result?.code || result?.error;
        const failed = result?.ok === false || result?.restored === false || result?.applied === false;
        panelActionError = failed ? typeof code === 'string' && /^GAME_EDITOR_[A-Z_]+$/.test(code) ? code : 'GAME_EDITOR_PANEL_ACTION_FAILED' : null;
        await publishEditor(true).catch(() => {});
      }
    }).catch(() => {}).finally(() => { pendingActions--; });
  }

  async function readPanelAction() {
    const target = directory, ticket = epoch;
    if (!target || !state || disposed) return;
    let handle;
    try {
      const filename = path.join(target, 'ui-action.json');
      const stat = await fs.lstat(filename);
      if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 2 || stat.size > MAX_ACTION_BYTES) return;
      handle = await fs.open(filename, 'r');
      const bytes = Buffer.alloc(MAX_ACTION_BYTES + 1);
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
      if (bytesRead > MAX_ACTION_BYTES) return;
      const envelope = JSON.parse(bytes.subarray(0, bytesRead).toString('utf8'));
      if (envelope.protocol !== PROTOCOL || envelope.action !== 'command') return;
      const action = normalizePanelAction({ id: envelope.id, action: envelope.action, value: envelope.value });
      if (ticket !== epoch || disposed || !state || !isFreshPanelAction(action, { sessionId: state.sessionId, connectionId, now: now(), seenIds: seenActions })) return;
      dispatch(action, ticket);
    } catch { /* Atomic rename, an absent file, or invalid input cannot execute a panel action. */ }
    finally { await handle?.close(); }
  }

  function watchChannel() {
    if (watcher || !directory || disposed) return;
    try {
      const target = directory, ticket = epoch;
      const channelWatcher = watch(target, { persistent: false }, (_event, filename) => {
        if (ticket !== epoch || disposed || !['state.json', 'ui-action.json'].includes(String(filename))) return;
        clearTimeout(watchTimer);
        watchTimer = setTimeout(() => { watchTimer = null; void poll().catch(() => {}); void readPanelAction(); }, 8);
        watchTimer.unref?.();
      });
      watcher = channelWatcher;
      channelWatcher.on('error', () => { channelWatcher.close(); if (watcher === channelWatcher) watcher = null; });
    } catch { /* The normal bounded status poll remains the fallback. */ }
  }

  async function poll() {
    if (!directory || disposed || polling) return;
    polling = true;
    const ticket = epoch;
    try {
      const received = await readState(path.join(directory, 'state.json'), now());
      if (ticket !== epoch || disposed) return;
      state = received && alive(received.processId) ? received : null;
      const currentStatus = status();
      const firstObservation = currentStatus.sessionId !== null && currentStatus.sessionId !== observedSessionId;
      if (firstObservation) {
        observedSessionId = currentStatus.sessionId;
        lastPanelActionId = null;
        panelActionError = null;
        seenActions.clear();
      }
      const nextSignature = JSON.stringify(currentStatus);
      if (signature !== nextSignature) {
        signature = nextSignature;
        notify();
      }
      const recent = Array.isArray(state?.quickActions) ? state.quickActions.slice(-32) : [];
      if (state?.quickAction) recent.push(state.quickAction);
      for (const value of recent) {
        const action = normalizeQuickAction(value);
        if (!action) continue;
        // Clone Hero publishes a rolling history. Only entries observed after connecting are new commands.
        if (firstObservation) rememberAction(action.id);
        else dispatch(action, ticket);
      }
      watchChannel();
      await readPanelAction();
      // Editor metadata is separate from the native command acknowledgement.
      // A temporarily locked UI file must never turn an applied game change
      // into a failed Apply. The next status/heartbeat retries publication.
      void publishEditor().catch(() => {});
    } finally { polling = false; }
  }

  async function setRoot(value) {
    if (disposed) throw failure('GAME_EDITOR_DISPOSED');
    if (value === gameRoot) return status();
    epoch++;
    watcher?.close(); watcher = null; clearTimeout(watchTimer); watchTimer = null;
    contextSignature = ''; contextWrittenAt = 0; lastPanelActionId = null; panelActionError = null;
    state = null;
    signature = '';
    observedSessionId = null;
    seenActions.clear();
    if (value === null) { gameRoot = directory = null; notify(); return status(); }
    if (typeof value !== 'string' || !path.isAbsolute(value) || value.includes('\0')) throw failure('GAME_EDITOR_GAME_ROOT');
    const resolved = path.resolve(value);
    const real = await fs.realpath(resolved);
    if (real.toLowerCase() !== resolved.toLowerCase()) throw failure('GAME_EDITOR_GAME_ROOT');
    const exe = await fs.lstat(path.join(real, 'Clone Hero.exe'));
    if (!exe.isFile() || exe.isSymbolicLink()) throw failure('GAME_EDITOR_GAME_ROOT');
    gameRoot = real;
    directory = path.join(real, 'UserData', 'ChartsHubGameVisuals');
    await poll();
    notify();
    return status();
  }

  async function ensureDirectory() {
    if (!directory || !gameRoot) throw failure('GAME_EDITOR_GAME_REQUIRED');
    const segments = [path.join(gameRoot, 'UserData'), directory];
    for (const segment of segments) {
      const stat = await fs.lstat(segment);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw failure('GAME_EDITOR_BRIDGE_PATH');
    }
  }

  function send(action, payload = {}) {
    const task = serial.then(async () => {
      await poll();
      if (disposed || !state) throw failure('GAME_EDITOR_NOT_CONNECTED');
      await ensureDirectory();
      const sessionId = state.sessionId, processId = state.processId, ticket = epoch;
      const requestId = randomUUID();
      const request = { protocol: PROTOCOL, requestId, action,
        revision: Number.isSafeInteger(state.appliedRevision) && state.appliedRevision >= 0 ? state.appliedRevision : 0, ...payload };
      if (payload.theme) {
        request.theme = themeForNative(payload.theme, status().capabilities);
        request.assetFiles = await resolveAssets(payload.theme);
      }
      const bytes = Buffer.from(JSON.stringify(request));
      if (bytes.length > MAX_COMMAND_BYTES) throw failure('GAME_EDITOR_COMMAND_SIZE');
      const temporary = path.join(directory, '.command-' + requestId + '.tmp');
      const filename = path.join(directory, 'command.json');
      try {
        await fs.writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
        await replaceBridgeFile(temporary, filename, () => !disposed && ticket === epoch);
      } finally { await fs.unlink(temporary).catch(() => {}); }
      const started = now();
      while (now() - started < REQUEST_TIMEOUT_MS) {
        if (disposed || ticket !== epoch) throw failure('GAME_EDITOR_CONNECTION_CHANGED');
        await poll();
        if (state && (state.sessionId !== sessionId || state.processId !== processId)) throw failure('GAME_EDITOR_CONNECTION_CHANGED');
        if (state?.requestId === requestId) {
          if (state.error || state.applied !== true) throw failure(normalizeNativeError(state.error) || 'GAME_EDITOR_APPLICATION_FAILED');
          if (['apply', 'restore'].includes(action) && state.appliedRevision !== payload.revision) throw failure('GAME_EDITOR_ACK_REVISION');
          return { applied: true, restored: action === 'restore', revision: payload.revision,
            unsupported: status().unsupported, capabilities: status().capabilities };
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw failure('GAME_EDITOR_ACK_TIMEOUT');
    });
    serial = task.catch(() => {});
    return task;
  }

  const timer = setInterval(() => { void poll().catch(() => {}); }, 1000);
  timer.unref?.();
  return {
    status, setRoot, poll, publishEditor,
    selectedGameRoot: () => gameRoot,
    apply: (theme, options = {}) => send('apply', { theme, revision: options.revision, reason: options.reason }),
    restore: (options = {}) => send('restore', { revision: options.revision }),
    togglePanel: () => send('togglePanel'),
    configureControls: controls => send('configureControls', { controls }),
    async dispose() { disposed = true; epoch++; clearInterval(timer); clearTimeout(watchTimer); watcher?.close(); watcher = null; state = null; await serial; await actionSerial; await contextCompletion; }
  };
}

module.exports = { createGameEditorDriver, readState, projectState, normalizeQuickAction, normalizeNativeError };
