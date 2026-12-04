'use strict';

const { ELEMENT_KEYS, LIMITS, ID, createTheme, validateTheme, mergeTheme,
  validateProperty, validateAssets, name, plain, validResetOptionPath } = require('./game-editor-model.cjs');
const { canonicalize: canonicalizeLanguage } = require('../assets/locale-runtime.js');

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const MAX_ACTION_BYTES = 64 * 1024;
const MAX_AGE_MS = 30000;
const COMMAND_FIELDS = Object.freeze({
  updateElement: ['element', 'patch'], update: ['patch'], selectElement: ['element'],
  selectProfile: ['id'], saveProfile: ['id', 'name'], cloneProfile: ['id', 'name'], deleteProfile: ['id'],
  resetElement: ['element'], resetOption: ['path'], undo: [], redo: [], apply: [], restoreOriginal: []
});
const exactKeys = (value, allowed) => plain(value) && Object.keys(value).every(key => allowed.includes(key));
const revision = value => Number.isSafeInteger(value) && value >= 0;

function boundedJson(value) {
  let nodes = 0;
  function visit(item, depth) {
    if (++nodes > 4096 || depth > 12) return false;
    if (item === null || typeof item === 'boolean') return true;
    if (typeof item === 'string') return item.length <= 512 && !/[\p{Cc}\p{Cf}]/u.test(item);
    if (typeof item === 'number') return Number.isFinite(item);
    if (Array.isArray(item)) return item.length <= 64 && item.every(child => visit(child, depth + 1));
    return plain(item) && Object.entries(item).every(([key, child]) => !['__proto__', 'prototype', 'constructor'].includes(key) && visit(child, depth + 1));
  }
  return visit(value, 0) && Buffer.byteLength(JSON.stringify(value)) <= MAX_ACTION_BYTES;
}

function validPayload(command, payload) {
  if (typeof command !== 'string' || !command.startsWith('gameEditor.')) return false;
  const action = command.slice(11), fields = COMMAND_FIELDS[action];
  if (!fields || !exactKeys(payload, ['revision', ...fields]) || payload.revision !== undefined && !revision(payload.revision)) return false;
  if (['selectElement', 'updateElement'].includes(action) && !ELEMENT_KEYS.includes(payload.element)) return false;
  if (action === 'resetElement' && payload.element !== undefined && !ELEMENT_KEYS.includes(payload.element)) return false;
  if (action === 'resetOption' && !validResetOptionPath(payload.path)) return false;
  if (['selectProfile', 'cloneProfile', 'deleteProfile'].includes(action) && (typeof payload.id !== 'string' || !ID.test(payload.id))) return false;
  if (action === 'saveProfile' && payload.id !== undefined && (typeof payload.id !== 'string' || !ID.test(payload.id))) return false;
  if (['saveProfile', 'cloneProfile'].includes(action) && payload.name !== undefined) name(payload.name);
  if (action === 'updateElement') {
    if (!plain(payload.patch) || !Object.keys(payload.patch).length) return false;
    for (const [property, value] of Object.entries(payload.patch)) validateProperty(property, value);
  }
  if (action === 'update') {
    if (!plain(payload.patch) || !Object.keys(payload.patch).length) return false;
    mergeTheme(createTheme(), payload.patch);
  }
  return true;
}

/** Native panel commands can edit themes only. No paths, dialogs, installs or launch commands cross this boundary. */
function normalizePanelAction(value, { validateCommand } = {}) {
  try {
    if (!exactKeys(value, ['id', 'action', 'value']) || !UUID.test(value.id) || value.action !== 'command'
      || !exactKeys(value.value, ['command', 'payload', 'applyLive', 'sessionId', 'connectionId', 'issuedAt'])) return null;
    const action = value.value;
    if (typeof action.applyLive !== 'boolean' || typeof action.sessionId !== 'string' || !UUID.test(action.sessionId)
      || typeof action.connectionId !== 'string' || !UUID.test(action.connectionId)
      || !Number.isSafeInteger(action.issuedAt) || action.issuedAt <= 0 || !boundedJson(value)
      || !validPayload(action.command, action.payload)
      || validateCommand !== undefined && (typeof validateCommand !== 'function' || validateCommand(action.command, action.payload) !== true)) return null;
    return { id: value.id.toLowerCase(), action: 'command', command: action.command, payload: structuredClone(action.payload),
      applyLive: action.applyLive, sessionId: action.sessionId.toLowerCase(), connectionId: action.connectionId.toLowerCase(), issuedAt: action.issuedAt };
  } catch { return null; }
}

/** The caller owns replay state and records an id only after accepting its current session. */
function isFreshPanelAction(action, { sessionId, connectionId, now = Date.now(), maxAgeMs = MAX_AGE_MS, seenIds } = {}) {
  return !!action && typeof action.id === 'string' && UUID.test(action.id) && typeof sessionId === 'string' && UUID.test(sessionId)
    && typeof action.sessionId === 'string' && action.sessionId.toLowerCase() === sessionId.toLowerCase()
    && (connectionId === undefined || typeof connectionId === 'string' && UUID.test(connectionId)
      && typeof action.connectionId === 'string' && UUID.test(action.connectionId) && action.connectionId.toLowerCase() === connectionId.toLowerCase())
    && Number.isSafeInteger(action.issuedAt) && action.issuedAt > 0 && Number.isFinite(now) && Number.isSafeInteger(maxAgeMs) && maxAgeMs >= 0 && maxAgeMs <= MAX_AGE_MS
    && Math.abs(now - action.issuedAt) <= maxAgeMs && (!seenIds || typeof seenIds.has === 'function' && !seenIds.has(action.id));
}

const paths = values => Array.isArray(values) ? [...new Set(values.filter(value => typeof value === 'string' && /^[a-z][a-z0-9_.]{0,119}$/i.test(value)))].slice(0, 256) : [];
/** This projection contains editable settings and opaque asset ids, never host paths or file contents. */
function sanitizePanelContext(snapshot) {
  try {
    if (!plain(snapshot) || !revision(snapshot.revision)) return null;
    const draft = validateTheme(snapshot.draft), profiles = [], ids = new Set();
    for (const profile of Array.isArray(snapshot.profiles) ? snapshot.profiles.slice(0, LIMITS.profiles) : []) {
      if (!plain(profile) || typeof profile.id !== 'string' || !ID.test(profile.id) || ids.has(profile.id)) continue;
      try {
        const clean = { id: profile.id, name: name(profile.name) };
        profiles.push(clean); ids.add(profile.id);
      } catch { /* A malformed optional metadata row cannot expose host data. */ }
    }
    const assets = validateAssets((Array.isArray(snapshot.assets) ? snapshot.assets : []).filter(asset => asset.kind !== 'model').map(asset => ({ id: asset.id, name: asset.name,
      kind: asset.kind, size: asset.size, extension: asset.extension })));
    const native = plain(snapshot.native) ? snapshot.native : {};
    const selected = snapshot.selectedProfileId ?? snapshot.selectedProfile;
    return { revision: snapshot.revision, draft, profiles, assets,
      language: canonicalizeLanguage(snapshot.language),
      selectedProfileId: ids.has(selected) ? selected : null,
      selectedElement: ELEMENT_KEYS.includes(snapshot.selectedElement) ? snapshot.selectedElement : 'note',
      native: { connected: native.connected === true, visualActive: native.visualActive === true,
        appliedRevision: revision(native.appliedRevision) ? native.appliedRevision : null,
        capabilities: paths(native.capabilities), unsupported: paths(native.unsupported), partial: native.partial === true,
        panelAvailable: native.panelAvailable === true, panelVisible: native.panelVisible === true,
        error: typeof native.error === 'string' && /^GAME_EDITOR_[A-Z0-9_]{1,100}$/.test(native.error) ? native.error : null } };
  } catch { return null; }
}

module.exports = { normalizePanelAction, isFreshPanelAction, sanitizePanelContext, MAX_ACTION_BYTES, MAX_AGE_MS };
