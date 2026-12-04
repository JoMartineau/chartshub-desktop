'use strict';

const { randomUUID } = require('node:crypto');
const { createGameEditorProfiles } = require('./game-editor-profiles.cjs');
const { normalizeNativeError } = require('./game-editor-driver.cjs');
const { VERSION, ELEMENT_KEYS, ACTIONS, LIMITS, ID, HASH, PROPERTY_DEFINITIONS,
  createTheme, validateTheme, mergeTheme, validateAssets, validateAssetReferences, validateAssignments, validateBindings,
  checkReadability, changedPaths, supports, name, plain, keys, failure, resetThemeOption, validResetOptionPath } = require('./game-editor-model.cjs');
const clone = value => structuredClone(value);
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const COMMANDS = Object.freeze(['selectElement', 'updateElement', 'edit', 'update', 'undo', 'redo', 'resetElement', 'resetOption',
  'restoreOriginal', 'saveProfile', 'selectProfile', 'cloneProfile', 'deleteProfile', 'importProfile', 'exportProfile',
  'registerAsset', 'registerAssets', 'setAssignments', 'assign', 'bindAction', 'setBindings', 'setController', 'apply',
  'hotkey', 'benchmark', 'togglePanel']);
const COMMAND_FIELDS = Object.freeze({
  selectElement: ['element'], updateElement: ['element', 'patch'], edit: ['element', 'property', 'value', 'patch'],
  update: ['patch'], undo: [], redo: [], resetElement: ['element'], resetOption: ['path'], restoreOriginal: [],
  saveProfile: ['id', 'name'], selectProfile: ['id'], cloneProfile: ['id', 'name'], deleteProfile: ['id'],
  importProfile: ['document', 'name'], exportProfile: ['id'], registerAsset: ['asset'], registerAssets: ['assets'],
  setAssignments: ['assignments'], assign: ['assignments'], bindAction: ['action', 'shortcut'], setBindings: ['bindings'],
  setController: ['enabled', 'bindings'], apply: [], hotkey: ['action'],
  benchmark: ['action'], togglePanel: []
});
const defaultController = () => ({ enabled: false, bindings: [] });
const withoutRetiredBindings = bindings => Array.isArray(bindings)
  ? bindings.filter(binding => binding?.action !== 'toggleEffects') : bindings;
const initialDocument = () => ({ version: VERSION, revision: 0, profiles: [], selectedProfile: null, selectedElement: 'note',
  draft: createTheme(), assets: [], assignments: [], bindings: [], controller: defaultController() });
const publicError = (message, code = 'GAME_EDITOR_INVALID') => Object.assign(new Error(message), { code });

function validateController(value) {
  keys(value, ['enabled', 'bindings']);
  if (typeof value.enabled !== 'boolean' || !Array.isArray(value.bindings) || value.bindings.length > ACTIONS.length) throw failure('Les raccourcis de manette sont invalides.');
  const actions = new Set(), chords = new Set();
  return { enabled: value.enabled, bindings: value.bindings.map(binding => {
    keys(binding, ['action', 'buttons']);
    if (!ACTIONS.includes(binding.action) || actions.has(binding.action) || !Array.isArray(binding.buttons) || !binding.buttons.length || binding.buttons.length > 4
      || binding.buttons.some(button => !Number.isInteger(button) || button < 0 || button > 15) || new Set(binding.buttons).size !== binding.buttons.length) throw failure('Le raccourci de manette est invalide.');
    const buttons = [...binding.buttons].sort((a, b) => a - b), chord = buttons.join(',');
    if (chords.has(chord)) throw failure('Ce raccourci de manette désigne déjà une autre action.');
    actions.add(binding.action); chords.add(chord);
    return { action: binding.action, buttons };
  }) };
}
function readStoredTheme(value, assets) {
  const theme = validateTheme(value);
  const modelIds = new Set(assets.filter(asset => asset.kind === 'model').map(asset => asset.id));
  for (const element of Object.values(theme.elements)) if (modelIds.has(element.assetId)) element.assetId = null;
  validateAssetReferences(theme, assets);
  return theme;
}
function validateDocument(input) {
  keys(input, ['version', 'revision', 'profiles', 'selectedProfile', 'selectedElement', 'draft', 'assets', 'assignments', 'bindings', 'controller', 'lastApplied']);
  if (input.version !== VERSION || !Number.isSafeInteger(input.revision) || input.revision < 0
    || !Array.isArray(input.profiles) || input.profiles.length > LIMITS.profiles || !ELEMENT_KEYS.includes(input.selectedElement)) throw failure('Le document des thèmes est invalide.');
  const assets = validateAssets(input.assets), ids = new Set(), names = new Set();
  const profiles = input.profiles.map(profile => {
    keys(profile, ['id', 'name', 'updatedAt', 'theme']);
    if (!ID.test(profile.id) || ids.has(profile.id) || typeof profile.updatedAt !== 'string' || !Number.isFinite(Date.parse(profile.updatedAt))) throw failure();
    const title = name(profile.name), unique = title.toLocaleLowerCase('en-US');
    if (names.has(unique)) throw failure('Deux profils portent le même nom.');
    ids.add(profile.id); names.add(unique);
    const theme = readStoredTheme(profile.theme, assets);
    return { id: profile.id, name: title, updatedAt: profile.updatedAt, theme };
  });
  if (input.selectedProfile !== null && !ids.has(input.selectedProfile)) throw failure('Le profil sélectionné est introuvable.');
  const draft = readStoredTheme(input.draft, assets);
  const controller = input.controller ?? defaultController();
  let lastApplied = input.lastApplied;
  if (lastApplied !== undefined && lastApplied !== null) {
    keys(lastApplied, ['theme', 'revision', 'sessionId']);
    if (!Number.isSafeInteger(lastApplied.revision) || lastApplied.revision < 0 || lastApplied.revision > input.revision
      || (lastApplied.sessionId !== null && (typeof lastApplied.sessionId !== 'string' || !ID.test(lastApplied.sessionId)))) throw failure();
    const theme = readStoredTheme(lastApplied.theme, assets);
    if (!theme.enabled) throw failure();
    lastApplied = { theme, revision: lastApplied.revision, sessionId: lastApplied.sessionId };
  }
  return { version: VERSION, revision: input.revision, profiles, selectedProfile: input.selectedProfile,
    selectedElement: input.selectedElement, draft, assets, assignments: validateAssignments(input.assignments, ids),
    bindings: validateBindings(withoutRetiredBindings(input.bindings)),
    controller: validateController({ ...controller, bindings: withoutRetiredBindings(controller.bindings) }),
    ...(lastApplied === undefined ? {} : { lastApplied }) };
}
function validateImport(input) {
  if (typeof input === 'string') {
    if (Buffer.byteLength(input) > LIMITS.bytes) throw failure('Le thème importé est trop volumineux.');
    try { input = JSON.parse(input); } catch { throw failure('Le fichier importé ne contient pas un thème JSON valide.'); }
  }
  keys(input, ['format', 'version', 'name', 'theme', 'assets']);
  if (input.format !== 'chartshub.game-visual-profile' || input.version !== VERSION) throw failure('Ce format de thème est inconnu ou plus récent.');
  const assets = validateAssets(input.assets), theme = readStoredTheme(input.theme, assets);
  return { name: name(input.name), theme, assets };
}
function validateGameEditorCommand(command, payload = {}) {
  if (typeof command !== 'string' || !command.startsWith('gameEditor.') || !COMMANDS.includes(command.slice(11)) || !plain(payload)) return false;
  try {
    keys(payload, ['revision', ...COMMAND_FIELDS[command.slice(11)]]);
    const serialized = JSON.stringify(payload);
    if (!serialized || Buffer.byteLength(serialized) > LIMITS.bytes || /"(?:__proto__|constructor|prototype)"\s*:/.test(serialized)) return false;
    if (payload.revision !== undefined && (!Number.isSafeInteger(payload.revision) || payload.revision < 0)) return false;
    if (command === 'gameEditor.resetOption' && !validResetOptionPath(payload.path)) return false;
    return true;
  } catch { return false; }
}

/** The editor owns drafts and profiles. Only an acknowledged native driver owns in-game changes. */
function createGameEditor({ dataDirectory, onChange, driver, active = () => true, now = Date.now } = {}) {
  if (typeof now !== 'function') throw failure();
  let document = initialDocument(), loaded = false, disposed = false, error = null, busy = false;
  let undo = [], redo = [], serial = Promise.resolve(), loadTask = null;
  let activeSong = null, activeAssignment = null;
  let resumeSession = null;
  let benchmark = { phase: 'idle', source: null, before: null, after: null }, metricSamples = [], lastMetricAt = null, benchmarkStarted = null;
  let benchmarkConfiguration = null, readabilityRevision = -1, readabilityCache = null;
  let native = { connected: false, sessionId: null, capabilities: [], appliedRevision: null, unsupported: [], partial: false, error: null };
  const store = createGameEditorProfiles({ dataDirectory, initialDocument: document, validateDocument });
  const changed = () => { if (!disposed) { try { onChange?.(); } catch { /* UI failures cannot invalidate stored themes. */ } } };
  const timestamp = () => new Date(now()).toISOString();
  function selected() { return document.profiles.find(profile => profile.id === document.selectedProfile) || null; }
  function refreshNative() {
    let status;
    try { status = driver?.status?.(); } catch { status = null; }
    const connected = status?.connected === true;
    const sessionId = connected && typeof status.sessionId === 'string' && ID.test(status.sessionId) ? status.sessionId : null;
    const changedSession = !connected || sessionId !== native.sessionId;
    const appliedRevision = connected && Number.isSafeInteger(status.appliedRevision) && status.appliedRevision >= 0
      ? status.appliedRevision : changedSession ? null : native.appliedRevision;
    native = { ...native, connected, sessionId, appliedRevision, visualActive: typeof status?.visualActive === 'boolean' ? status.visualActive : null,
      panelAvailable: status?.panelAvailable === true, panelVisible: status?.panelVisible === true,
      capabilities: Array.isArray(status?.capabilities) ? [...new Set(status.capabilities.filter(value => typeof value === 'string' && value.length < 150))].slice(0, 512) : [],
      error: status?.error ? normalizeNativeError(status.error) : connected
        ? native.error === 'GAME_EDITOR_NATIVE_UNAVAILABLE' ? null : native.error : 'GAME_EDITOR_NATIVE_UNAVAILABLE',
      ...(changedSession ? { unsupported: [], partial: false } : {}) };
    return native;
  }
  function comparison() {
    if (!benchmark.before || !benchmark.after || benchmark.before.source !== benchmark.after.source) return null;
    const result = {};
    for (const key of ['fps', 'frameMs', 'cpuMs', 'gpuMs']) {
      result[key] = Number.isFinite(benchmark.before[key]) && Number.isFinite(benchmark.after[key])
        ? Math.round((benchmark.after[key] - benchmark.before[key]) * 100) / 100 : null;
    }
    return result;
  }
  function snapshot() {
    refreshNative();
    if (readabilityRevision !== document.revision) {
      readabilityCache = checkReadability(document.draft); readabilityRevision = document.revision;
    }
    const profile = selected(), checks = clone(readabilityCache), stored = store.status();
    const lastApplied = document.lastApplied;
    const baseline = profile?.theme ?? createTheme(undefined, document.draft.name === 'Classic 3D' ? document.draft.name : undefined);
    return {
      version: VERSION, loaded, revision: document.revision, draft: clone(document.draft),
      profiles: document.profiles.map(({ id, name, updatedAt }) => ({ id, name, updatedAt, builtin: false })),
      selectedProfile: document.selectedProfile, selectedProfileId: document.selectedProfile,
      selectedElement: document.selectedElement, dirty: !equal(baseline, document.draft),
      canUndo: undo.length > 0, canRedo: redo.length > 0, canWrite: stored.canWrite, busy, error: error || stored.error,
      native: clone(native),
      lastConfirmedTheme: lastApplied ? {
        name: lastApplied.theme.name,
        active: native.connected && native.visualActive === true && native.sessionId === lastApplied.sessionId
          && native.appliedRevision === lastApplied.revision
      } : null,
      assets: clone(document.assets.filter(asset => asset.kind !== 'model')),
      assignments: clone(document.assignments), activeAssignment: clone(activeAssignment),
      bindings: clone(document.bindings), hotkeys: clone(document.bindings), controller: clone(document.controller),
      checks, readability: clone(checks), propertyDefinitions: clone(PROPERTY_DEFINITIONS),
      performance: { available: benchmark.before !== null || benchmark.after !== null || metricSamples.length > 0,
        phase: benchmark.phase, samples: metricSamples.length, source: benchmark.source,
        before: clone(benchmark.before), after: clone(benchmark.after), delta: comparison() },
      commands: COMMANDS.map(value => 'gameEditor.' + value)
    };
  }
  async function load() {
    if (loaded) return snapshot();
    if (loadTask) return loadTask;
    loadTask = (async () => {
      document = await store.load(); loaded = true;
      resumeSavedTheme();
      changed();
      return snapshot();
    })();
    try { return await loadTask; } finally { loadTask = null; }
  }
  function checkRevision(payload, action) {
    if (payload.revision !== undefined && payload.revision !== document.revision) throw publicError('Les réglages ont changé. Rechargez l’éditeur.', 'GAME_EDITOR_STALE');
    const readOnlyActions = ['apply', 'restoreOriginal', 'exportProfile', 'benchmark', 'togglePanel'];
    if (!store.status().canWrite && !readOnlyActions.includes(action)) throw publicError(store.status().error || 'Les thèmes ne peuvent pas être enregistrés.', 'GAME_EDITOR_STORAGE');
  }
  async function commit(next, { history = false } = {}) {
    const priorDraft = document.draft;
    const normalized = validateDocument({ ...next, revision: document.revision + 1 });
    await store.save(normalized);
    document = normalized;
    if (history && !equal(priorDraft, normalized.draft)) {
      undo.push(clone(priorDraft));
      if (undo.length > LIMITS.history) undo.shift();
      redo = [];
    }
    error = null;
    changed();
  }
  function findProfile(id) {
    const profile = document.profiles.find(item => item.id === id);
    if (!profile) throw failure('Ce profil n’existe plus.');
    return profile;
  }
  function uniqueName(title, ignoredId) {
    const normalized = name(title);
    if (document.profiles.some(profile => profile.id !== ignoredId && profile.name.toLocaleLowerCase('en-US') === normalized.toLocaleLowerCase('en-US'))) throw failure('Un profil porte déjà ce nom.');
    return normalized;
  }
  async function apply(reason = 'manual') {
    refreshNative();
    validateAssetReferences(document.draft, document.assets);
    if (!native.connected || typeof driver?.apply !== 'function') throw publicError('Le module visuel du jeu est déconnecté. Vos réglages restent disponibles dans ChartsHub.', 'GAME_EDITOR_NATIVE_UNAVAILABLE');
    if (reason === 'manual' && document.draft.enabled === false) {
      await commit({ ...document, draft: mergeTheme(document.draft, { enabled: true }) }, { history: true });
    }
    return sendTheme(document.draft, document.revision, reason, native.sessionId);
  }
  async function rememberApplied(lastApplied) {
    if (store.status().canWrite && !equal(document.lastApplied, lastApplied)) {
      document = await store.save({ ...document, lastApplied });
    }
  }
  async function sendTheme(theme, revision, reason, sessionId) {
    busy = true; changed();
    try {
      const ack = await driver.apply(clone(theme), { revision, reason });
      if (ack?.applied !== true || ack.revision !== revision) throw publicError('Le jeu n’a pas confirmé cette version du thème.', 'GAME_EDITOR_ACK_REQUIRED');
      refreshNative();
      const requested = changedPaths(theme), actual = Array.isArray(ack.capabilities) ? ack.capabilities : native.capabilities;
      const unsupported = [...new Set([...(Array.isArray(ack.unsupported) ? ack.unsupported.filter(value => typeof value === 'string' && value.length < 150
        && requested.some(property => property === value || property.startsWith(value + '.') || value.startsWith(property + '.'))) : []),
        ...requested.filter(property => !supports(actual, property))])];
      native = { ...native, appliedRevision: revision, capabilities: actual.filter(value => typeof value === 'string').slice(0, 512), unsupported, partial: unsupported.length > 0, error: null };
      await rememberApplied(theme.enabled ? { theme, revision, sessionId } : null);
      return { applied: true, revision, partial: native.partial, unsupported: [...unsupported] };
    } finally { busy = false; changed(); }
  }
  async function sendRestore(revision) {
    const ack = await driver.restore({ revision });
    if (ack?.restored !== true || ack.revision !== revision) throw publicError('Le jeu n’a pas confirmé le retour à son apparence d’origine.', 'GAME_EDITOR_ACK_REQUIRED');
    native.appliedRevision = revision; native.error = null;
    return { restored: true, revision };
  }
  function canAdoptActiveDraft(state) {
    return state.visualActive === true && document.draft.enabled && document.revision > 0
      && state.appliedRevision === document.revision;
  }
  function resumeSavedTheme() {
    if (!loaded || disposed || !active()) return;
    const state = refreshNative();
    const session = state.sessionId;
    if (!session || resumeSession === session || (document.lastApplied === undefined && !canAdoptActiveDraft(state))) return;
    resumeSession = session;
    const task = serial.then(async () => {
      if (disposed) return;
      const current = refreshNative();
      if (!active() || current.sessionId !== session) {
        if (resumeSession === session) resumeSession = null;
        return;
      }
      const saved = document.lastApplied;
      if (saved === undefined) {
        if (canAdoptActiveDraft(current)) await rememberApplied({ theme: document.draft, revision: document.revision, sessionId: session });
      } else if (saved === null) {
        if (current.visualActive === true && typeof driver?.restore === 'function') await sendRestore(document.revision);
      } else if (typeof driver?.apply === 'function' && (current.visualActive !== true || current.appliedRevision !== saved.revision || saved.sessionId !== session)) {
        await sendTheme(saved.theme, saved.revision, 'resume', session);
      }
      changed();
    });
    serial = task.catch(problem => { native.error = problem?.code || 'GAME_EDITOR_FAILED'; changed(); });
  }
  function stopBenchmark() {
    if (benchmark.phase === 'idle') return;
    const result = { count: metricSamples.length, durationMs: Math.max(0, now() - benchmarkStarted), source: benchmark.source,
      configuration: benchmarkConfiguration, changedDuringCapture: benchmarkConfiguration?.revision !== document.revision,
      fps: null, frameMs: null, cpuMs: null, gpuMs: null };
    for (const key of ['fps', 'frameMs', 'cpuMs', 'gpuMs']) {
      const values = metricSamples.map(item => item[key]).filter(Number.isFinite);
      if (values.length) result[key] = Math.round(values.reduce((sum, value) => sum + value, 0) / values.length * 100) / 100;
    }
    benchmark[benchmark.phase] = metricSamples.length ? result : null;
    benchmark.phase = 'idle'; metricSamples = []; benchmarkStarted = null; lastMetricAt = null;
  }
  async function execute(action, payload) {
    checkRevision(payload, action);
    if (action === 'selectElement') {
      if (!ELEMENT_KEYS.includes(payload.element)) throw failure();
      await commit({ ...document, selectedElement: payload.element });
    } else if (action === 'updateElement' || action === 'edit') {
      const element = payload.element ?? document.selectedElement;
      if (!ELEMENT_KEYS.includes(element)) throw failure();
      const patch = action === 'edit' && typeof payload.property === 'string' ? { [payload.property]: payload.value } : payload.patch;
      await commit({ ...document, draft: mergeTheme(document.draft, { elements: { [element]: patch } }) }, { history: true });
    } else if (action === 'update') {
      await commit({ ...document, draft: mergeTheme(document.draft, payload.patch) }, { history: true });
    } else if (action === 'undo' || action === 'redo') {
      const source = action === 'undo' ? undo : redo, destination = action === 'undo' ? redo : undo;
      if (source.length) {
        const previous = clone(document.draft), next = source.at(-1);
        await commit({ ...document, draft: next });
        source.pop(); destination.push(previous); changed();
      }
    } else if (action === 'resetElement') {
      const element = payload.element ?? document.selectedElement;
      if (!ELEMENT_KEYS.includes(element)) throw failure();
      const draft = { ...document.draft, elements: { ...document.draft.elements, [element]: createTheme().elements[element] } };
      await commit({ ...document, draft }, { history: true });
    } else if (action === 'resetOption') {
      const draft = resetThemeOption(document.draft, payload.path);
      if (!equal(document.draft, draft)) await commit({ ...document, draft }, { history: true });
    } else if (action === 'restoreOriginal') {
      const draft = createTheme(); draft.enabled = false;
      if (store.status().canWrite) await commit({ ...document, selectedProfile: null, draft, lastApplied: null }, { history: true });
      else {
        undo.push(clone(document.draft)); redo = [];
        document = { ...document, selectedProfile: null, draft, lastApplied: null, revision: document.revision + 1 };
        changed();
      }
      native.unsupported = []; native.partial = false;
      if (!refreshNative().connected || typeof driver?.restore !== 'function') {
        resumeSession = null;
        return { restored: false, code: 'GAME_EDITOR_NATIVE_UNAVAILABLE' };
      }
      return sendRestore(document.revision);
    } else if (action === 'saveProfile' || action === 'cloneProfile') {
      const existing = action === 'saveProfile' && payload.id ? findProfile(payload.id) : null;
      if (!existing && document.profiles.length >= LIMITS.profiles) throw failure('La limite de profils est atteinte.');
      const source = action === 'cloneProfile' ? findProfile(payload.id).theme : document.draft;
      const title = uniqueName(payload.name ?? source.name, existing?.id);
      const profile = { id: existing?.id ?? randomUUID(), name: title, updatedAt: timestamp(), theme: { ...clone(source), name: title } };
      const profiles = existing ? document.profiles.map(item => item.id === existing.id ? profile : item) : [...document.profiles, profile];
      await commit({ ...document, profiles, selectedProfile: profile.id, draft: clone(profile.theme) }, { history: action === 'cloneProfile' });
      return { profile: profile.id };
    } else if (action === 'selectProfile') {
      const profile = findProfile(payload.id);
      await commit({ ...document, selectedProfile: profile.id, draft: clone(profile.theme) }, { history: true });
    } else if (action === 'deleteProfile') {
      findProfile(payload.id);
      await commit({ ...document, profiles: document.profiles.filter(profile => profile.id !== payload.id),
        assignments: document.assignments.filter(item => item.profileId !== payload.id),
        selectedProfile: document.selectedProfile === payload.id ? null : document.selectedProfile });
    } else if (action === 'importProfile') {
      const imported = validateImport(payload.document);
      if (document.profiles.length >= LIMITS.profiles) throw failure('La limite de profils est atteinte.');
      const title = uniqueName(payload.name ?? imported.name);
      const assets = validateAssets([...new Map([...document.assets, ...imported.assets].map(asset => [asset.id, asset])).values()]);
      const profile = { id: randomUUID(), name: title, updatedAt: timestamp(), theme: { ...imported.theme, name: title } };
      await commit({ ...document, assets, profiles: [...document.profiles, profile], selectedProfile: profile.id, draft: clone(profile.theme) }, { history: true });
      return { profile: profile.id };
    } else if (action === 'exportProfile') {
      const theme = payload.id ? findProfile(payload.id).theme : document.draft;
      const used = new Set(Object.values(theme.elements).flatMap(element => [element.assetId, element.fontAssetId]).concat(theme.sounds.hit, theme.sounds.miss, theme.sounds.starPower).filter(Boolean));
      return { document: { format: 'chartshub.game-visual-profile', version: VERSION, name: theme.name, theme: clone(theme), assets: clone(document.assets.filter(asset => used.has(asset.id))) } };
    } else if (action === 'registerAssets' || action === 'registerAsset') {
      const incoming = validateAssets(action === 'registerAsset' ? [payload.asset] : payload.assets);
      if (incoming.some(asset => asset.kind === 'model')) throw failure();
      const existing = new Map(document.assets.map(asset => [asset.id, asset]));
      for (const asset of incoming) {
        if (existing.has(asset.id) && !equal(existing.get(asset.id), asset)) throw failure('Une autre ressource utilise déjà cet identifiant.');
        existing.set(asset.id, asset);
      }
      await commit({ ...document, assets: validateAssets([...existing.values()]) });
    } else if (action === 'setAssignments' || action === 'assign') {
      await commit({ ...document, assignments: validateAssignments(payload.assignments, new Set(document.profiles.map(profile => profile.id))) });
    } else if (action === 'setBindings') {
      await commit({ ...document, bindings: validateBindings(payload.bindings) });
    } else if (action === 'bindAction') {
      if (!ACTIONS.includes(payload.action)) throw failure();
      const bindings = document.bindings.filter(item => item.action !== payload.action);
      if (payload.shortcut) bindings.push({ action: payload.action, shortcut: payload.shortcut });
      await commit({ ...document, bindings: validateBindings(bindings) });
    } else if (action === 'setController') {
      await commit({ ...document, controller: validateController({ enabled: payload.enabled, bindings: payload.bindings }) });
    } else if (action === 'apply') return apply();
    else if (action === 'benchmark') {
      if (!['before', 'after', 'stop'].includes(payload.action)) throw failure();
      stopBenchmark();
      if (payload.action !== 'stop') {
        benchmark.phase = payload.action; benchmark.source = null; benchmarkStarted = now();
        benchmarkConfiguration = { revision: document.revision };
      }
      changed();
    } else if (action === 'togglePanel') {
      if (!driver?.togglePanel || !refreshNative().connected) throw publicError('Le panneau dans le jeu est indisponible.', 'GAME_EDITOR_NATIVE_UNAVAILABLE');
      await driver.togglePanel();
    } else if (action === 'hotkey') return hotkey(payload.action);
    return {};
  }
  async function hotkey(action) {
    if (!ACTIONS.includes(action)) throw failure('Cette action de raccourci est inconnue.');
    if (action === 'toggleEditor' || action === 'togglePanel') return execute('togglePanel', {});
    if (action === 'nextProfile' || action === 'previousProfile') {
      if (!document.profiles.length) return {};
      const index = document.profiles.findIndex(profile => profile.id === document.selectedProfile);
      const step = action === 'previousProfile' ? -1 : 1;
      const next = document.profiles[(index + step + document.profiles.length) % document.profiles.length];
      await execute('selectProfile', { id: next.id });
      return apply();
    }
    return execute(action, {});
  }
  function command(commandName, payload = {}) {
    if (!validateGameEditorCommand(commandName, payload)) return Promise.resolve({ ok: false, code: 'GAME_EDITOR_INVALID', error: 'La commande de l’éditeur est invalide.' });
    let input;
    try { input = clone(payload); } catch { return Promise.resolve({ ok: false, code: 'GAME_EDITOR_INVALID' }); }
    const operation = serial.then(async () => {
      if (disposed) return { ok: false, code: 'GAME_EDITOR_CLOSED' };
      await load();
      try {
        const value = await execute(commandName.slice(11), input);
        error = null; changed();
        return { ok: true, ...value, state: snapshot() };
      } catch (problem) {
        error = problem?.code?.startsWith('GAME_EDITOR_') ? problem.message : 'L’action de l’éditeur n’a pas abouti.';
        if (/^GAME_EDITOR_(?:ACK|NATIVE|NOT_CONNECTED|APPLICATION|CONNECTION|GAME_REQUIRED)/.test(problem?.code || '')) native.error = problem.code;
        changed();
        return { ok: false, code: problem?.code?.startsWith('GAME_EDITOR_') ? problem.code : 'GAME_EDITOR_FAILED', error, state: snapshot() };
      }
    });
    serial = operation.catch(() => {});
    return operation;
  }
  function acceptMetrics(input) {
    if (benchmark.phase === 'idle' || !plain(input)) return;
    const sampledAt = Number.isFinite(input.timestampMs) ? input.timestampMs : now();
    if (lastMetricAt !== null && sampledAt - lastMetricAt < 100) return;
    const sample = {};
    for (const key of ['fps', 'frameMs', 'cpuMs', 'gpuMs']) {
      const maximum = key === 'fps' ? 10000 : 60000;
      if (Number.isFinite(input[key]) && input[key] >= 0 && input[key] <= maximum) sample[key] = input[key];
    }
    if (!Object.keys(sample).length || metricSamples.length >= 1200) return;
    const source = typeof input.source === 'string' && /^[\w .-]{1,60}$/.test(input.source) ? input.source : 'native';
    if (benchmark.source && benchmark.source !== source) return;
    benchmark.source = source; lastMetricAt = sampledAt; metricSamples.push(sample);
  }
  function updateRuntime(state) {
    if (disposed || !plain(state) || !active()) return;
    const beforeNative = JSON.stringify(native);
    refreshNative();
    resumeSavedTheme();
    let driverMetrics;
    try { driverMetrics = driver?.status?.()?.metrics; } catch { driverMetrics = null; }
    acceptMetrics(state.metrics ?? driverMetrics);
    const gameplay = state.gameplay ?? state;
    const song = state.nowPlaying ?? state.song;
    const playing = ['playing', 'paused'].includes(gameplay.state) || gameplay.isChartActive === true;
    const chartId = song?.id ?? song?.songId ?? state.songId;
    const songKey = playing && song && typeof song.title === 'string' ? JSON.stringify([typeof chartId === 'string' ? chartId : null, song.title, song.artist ?? '', song.charter ?? '']) : null;
    const entering = !!songKey && songKey !== activeSong;
    activeSong = songKey;
    if (!songKey) activeAssignment = null;
    if (entering && loaded) {
      const artist = typeof song.artist === 'string' ? song.artist.normalize('NFC').trim().toLocaleLowerCase('en-US') : '';
      const assignment = document.assignments.find(item => item.enabled && item.kind === 'chart' && item.value === chartId)
        ?? document.assignments.find(item => item.enabled && item.kind === 'artist' && item.value.normalize('NFC').trim().toLocaleLowerCase('en-US') === artist);
      if (assignment) {
        const scope = songKey;
        const task = serial.then(async () => {
          if (disposed || activeSong !== scope || !document.assignments.some(item => equal(item, assignment))) return;
          const profile = findProfile(assignment.profileId);
          await commit({ ...document, selectedProfile: profile.id, draft: clone(profile.theme) }, { history: true });
          activeAssignment = { id: assignment.id, profileId: profile.id, kind: assignment.kind };
          try { await apply('assignment'); } catch (problem) { native.error = problem?.code || 'GAME_EDITOR_FAILED'; changed(); }
        });
        serial = task.catch(() => { error = 'Le thème associé n’a pas pu être chargé.'; changed(); });
      }
    }
    if (beforeNative !== JSON.stringify(native) || entering) changed();
  }
  async function flush() { await serial; await store.flush(); return snapshot(); }
  async function dispose() { disposed = true; stopBenchmark(); await serial; await store.flush(); }
  return { load, snapshot, command, updateRuntime, flush, dispose, hotkey: action => command('gameEditor.hotkey', { action }) };
}

module.exports = { createGameEditor, validateGameEditorCommand, validateDocument, validateImport, validateController, COMMANDS, COMMAND_FIELDS };
