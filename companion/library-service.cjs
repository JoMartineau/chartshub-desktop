'use strict';
const fs = require('node:fs/promises');
const { watch, constants } = require('node:fs');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { createBadSongsCleanup } = require('./library-bad-songs.cjs');
const { createSelectedLibraryRemoval } = require('./library-selected-removal.cjs');
const { scanLibrary } = require('./library-scanner.cjs');
const { emptyScanProgress } = require('./library-scan-progress.cjs');
const { createLibraryQuery } = require('./library-query.cjs');
const { createLibraryDuplicates } = require('./library-duplicates.cjs');
const { createLibraryCleanup } = require('./library-cleanup.cjs');
const { createLibraryBulkCleanup } = require('./library-bulk-cleanup.cjs');
const { createLibraryCleanupHistory } = require('./library-cleanup-history.cjs');
const { resolveInstalledSong } = require('./song-request-library.cjs');
const { preparePlaybackMedia, prepareVisualMedia } = require('./library-media.cjs');
const { captureBundleSnapshot } = require('./chart-bundle.cjs');
const { INSTRUMENTS, DIFFICULTIES } = require('./song-requests.cjs');
const { MAX_SONGS, MAX_BYTES, shareError } = require('./song-request-share-contract.cjs');

const VERSION = 1;
const TEXT_FIELDS = ['title', 'artist', 'charter', 'album', 'year'];
const PUBLIC_FIELDS = ['id', 'relativePath', ...TEXT_FIELDS, 'format', 'audio'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const samePath = (a, b) => path.relative(a, b) === '';
const within = (root, filename) => { const rel = path.relative(root, filename); return rel === '' || (!path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)); };
const count = value => Number.isSafeInteger(value) && value >= 0;
const digest = value => createHash('sha256').update(value).digest('hex');
const safeError = message => new Error(message);
const duplicateIdentity = item => {
  const fields = ['title', 'artist', 'charter'].map(field => String(item?.[field] ?? '').normalize('NFC').toLowerCase().trim().replace(/\s+/gu, ' '));
  return fields.every(Boolean) ? JSON.stringify(fields) : null;
};
function relative(value, empty = false) {
  return typeof value === 'string' && value.length <= 32768 && ((empty && value === '') || (value.length > 0 && !/[\\:\u0000-\u001f\u007f]/.test(value) && !value.split('/').some(part => !part || part === '.' || part === '..')));
}
function settings(value) {
  if (!object(value) || Object.keys(value).some(key => !['rootPath', 'watch', 'refreshOnStart'].includes(key)) || !(value.rootPath === null || (typeof value.rootPath === 'string' && value.rootPath.length <= 32768 && !value.rootPath.includes('\0') && path.isAbsolute(value.rootPath))) || typeof value.watch !== 'boolean' || typeof value.refreshOnStart !== 'boolean') throw Error('Invalid library settings');
  return { rootPath: value.rootPath, watch: value.watch, refreshOnStart: value.refreshOnStart };
}
function validateItem(value) {
  if (!object(value) || !relative(value.relativePath) || value.id !== digest(value.relativePath) || !relative(value.folderRelativePath, true) || value.folderRelativePath !== (path.posix.dirname(value.relativePath) === '.' ? '' : path.posix.dirname(value.relativePath)) || !['chart', 'midi', 'sng'].includes(value.format) || !['present', 'missing', 'unknown'].includes(value.audio) || typeof value.signature !== 'string' || value.signature.length > 8192 || TEXT_FIELDS.some(key => typeof value[key] !== 'string' || value[key].length > 512)) throw Error('Invalid library item');
  if (!(value.cleanupSnapshot == null || (typeof value.cleanupSnapshot === 'string' && /^[a-f0-9]{64}$/.test(value.cleanupSnapshot)))) throw Error('Invalid library cleanup snapshot');
  if (!(value.genre === undefined || (typeof value.genre === 'string' && value.genre.length <= 512 && !/[\u0000-\u001f\u007f]/.test(value.genre)))) throw Error('Invalid library genre');
  if (!(value.musicMetadataVersion === undefined || value.musicMetadataVersion === 1)) throw Error('Invalid library music metadata');
  if (!(value.tracks === undefined || (Array.isArray(value.tracks) && value.tracks.length <= 48 && value.tracks.every(track => object(track)
      && Object.keys(track).length === 2 && Object.keys(track).every(key => ['instrument', 'difficulty'].includes(key))
      && track.instrument !== 'all' && INSTRUMENTS.includes(track.instrument) && track.difficulty !== 'all' && DIFFICULTIES.includes(track.difficulty))
      && new Set(value.tracks.map(track => JSON.stringify([track.instrument, track.difficulty]))).size === value.tracks.length))) throw Error('Invalid library tracks');
  return { ...Object.fromEntries([...PUBLIC_FIELDS, 'signature', 'folderRelativePath'].map(key => [key, value[key]])), cleanupSnapshot: value.cleanupSnapshot ?? null,
    ...(value.genre === undefined ? {} : { genre: value.genre }), ...(value.tracks === undefined ? {} : { tracks: value.tracks.map(track => ({ ...track })) }),
    ...(value.musicMetadataVersion === undefined ? {} : { musicMetadataVersion: value.musicMetadataVersion }) };
}
function validateDocument(value) {
  if (!object(value) || value.version !== VERSION || !Array.isArray(value.items) || !count(value.revision) || !(value.lastScanAt === null || (typeof value.lastScanAt === 'string' && value.lastScanAt.length < 50 && Number.isFinite(Date.parse(value.lastScanAt))))) throw Error('Invalid library index');
  const items = value.items.map(validateItem);
  if (new Set(items.map(item => item.id)).size !== items.length) throw Error('Duplicate library item');
  const cleanSettings = settings(value.settings);
  if (!cleanSettings.rootPath && items.length) throw Error('Library index has no root');
  return { version: VERSION, settings: cleanSettings, items, lastScanAt: value.lastScanAt, revision: value.revision,
    cleanupRefreshPending: value.cleanupRefreshPending === true,
    changes: object(value.changes) && ['added', 'removed', 'modified'].every(key => count(value.changes[key])) ? { added: value.changes.added, removed: value.changes.removed, modified: value.changes.modified } : { added: 0, removed: 0, modified: 0 },
    warningCount: count(value.warningCount) ? value.warningCount : 0, skippedCount: count(value.skippedCount) ? value.skippedCount : 0 };
}

/** Main-process index. Queries and status never expose signatures or absolute song paths. */
function createInstalledLibraryService({ dataDirectory, onChange, recycle } = {}) {
  if (typeof dataDirectory !== 'string' || !path.isAbsolute(dataDirectory)) throw safeError('Dossier de données de bibliothèque invalide.');
  const filename = path.join(dataDirectory, 'library.json');
  let document = { version: VERSION, settings: { rootPath: null, watch: false, refreshOnStart: true }, items: [], lastScanAt: null, revision: 0, changes: { added: 0, removed: 0, modified: 0 }, warningCount: 0, skippedCount: 0 };
  let phase = 'idle', mode = null, progress = emptyScanProgress(), error = null;
  let loaded = false, loadTask, blocked = null, active = false, epoch = 0, rootTicket = 0;
  let run = null, queuedMode = null, serial = Promise.resolve(), startTask = null, stopTask = null;
  let watcher = null, watcherState = 'off', debounce = null;
  const downloadBatches = new Map(); let downloadBatchDirty = false;
  let duplicateVerification = null, verifiedDuplicateGroups = null;
  let matchingCache = null, matchingRoot = null;
  let requestItemsSource = null, requestItemsById = null, sharingPreparation = null;
  const duplicates = createLibraryDuplicates({ dataDirectory, getDocument: () => document });
  const queryIndex = createLibraryQuery({ textFields: TEXT_FIELDS, publicFields: PUBLIC_FIELDS,
    isGroupKept: duplicates.isKeptGroup, preferenceToken: duplicates.preferenceToken });
  const history = createLibraryCleanupHistory({ directory: dataDirectory });
  let deferredCleanupScan = false;
  const cleanup = createLibraryCleanup({ getDocument: () => document,
    getContext: options => duplicates.cleanupContext(options), recycle: recycle ?? (async () => { throw Error('Corbeille indisponible.'); }),
    onCompleted: event => history.append(event),
    onCleaned: commitCleanup });
  const bulkCleanup = createLibraryBulkCleanup({ getDocument: () => document, duplicates,
    recycle: recycle ?? (async () => { throw Error('Corbeille indisponible.'); }), onChange: notify,
    onCompleted: event => history.append(event), onCleaned: commitCleanup });
  const badSongs = createBadSongsCleanup({ getDocument: () => document, protectedDirectory: dataDirectory,
    recycle: recycle ?? (async () => { throw Error('Corbeille indisponible.'); }), onCleaned: commitBadSongsCleanup });
  const selectedRemoval = createSelectedLibraryRemoval({ getDocument: () => document, protectedDirectory: dataDirectory,
    recycle: recycle ?? (async () => { throw Error('Corbeille indisponible.'); }), onCleaned: commitBadSongsCleanup, onChange: notify });
  async function commitBadSongsCleanup(event) {
    return enqueue(async () => {
      if (document.settings.rootPath !== event.rootPath || document.revision !== event.revision || document.items !== event.items) throw safeError('La bibliothèque a changé pendant le nettoyage.');
      const canonical = value => process.platform === 'win32' ? value.toLowerCase() : value;
      const targets = new Set(event.recycledTargets.map(canonical));
      const items = document.items.filter(item => {
        let relative = canonical(item.relativePath);
        while (relative) {
          if (targets.has(relative)) return false;
          const slash = relative.lastIndexOf('/'); if (slash < 0) break;
          relative = relative.slice(0, slash);
        }
        return true;
      });
      const removed = document.items.length - items.length;
      const next = { ...document, items, revision: document.revision + 1, cleanupRefreshPending: true, changes: { added: 0, removed, modified: 0 } };
      document = next; duplicates.invalidate(); verifiedDuplicateGroups = null; deferredCleanupScan = false;
      if (debounce) clearTimeout(debounce); debounce = null;
      try { await write(next); } catch { error = 'Les fichiers supprimés ont été retirés de la liste. Actualisez la bibliothèque à la fin du nettoyage.'; }
      notify();
    });
  }
  function requireCleanupIdle() {
    if (cleanup.busy() || bulkCleanup.busy() || badSongs.busy() || selectedRemoval.busy() || duplicateVerification) throw Object.assign(Error('Attendez la fin de la vérification ou du nettoyage des copies.'), { code: 'LIBRARY_CLEANUP_SAFE' });
  }
  function status() {
    return { settings: { ...document.settings }, status: phase, mode, progress: { ...progress }, count: document.items.length,
      lastScanAt: document.lastScanAt, changes: { ...document.changes }, warningCount: document.warningCount, skippedCount: document.skippedCount,
      error, watcher: watcherState, revision: document.revision, cleanupRefreshPending: document.cleanupRefreshPending === true, downloadBatchActive: downloadBatches.size > 0,
      sharingPreparation: sharingPreparation ? { ...sharingPreparation.progress } : null,
      badSongsBusy: badSongs.busy(), selectedRemoval: selectedRemoval.status(), bulkCleanup: bulkCleanup.status(),
      duplicateVerification: duplicateVerification ? { running: true, stopping: duplicateVerification.controller.signal.aborted, processed: duplicateVerification.processed, total: duplicateVerification.total } : null };
  }
  function notify() { try { onChange?.(status()); } catch { console.warn('La notification de bibliothèque a échoué.'); } }
  function enqueue(action) { const task = serial.then(action); serial = task.catch(() => {}); return task; }
  function ensureMutable() {
    if (!loaded) throw safeError('La bibliothèque n’est pas encore chargée.');
    if (blocked === 'future') throw safeError('Cet index provient d’une version plus récente et reste protégé.');
    if (blocked) throw safeError('L’index est illisible. Sélectionnez à nouveau le dossier pour le reconstruire.');
  }
  async function commitCleanup(event) {
    return enqueue(async () => {
      if (document.settings.rootPath !== event.rootPath || document.revision !== event.revision || document.items !== event.items) throw safeError('La bibliothèque a changé pendant le nettoyage.');
      const removed = new Set(event.recycledIds);
      const keeperIds = event.keeperIds ?? [event.keepId];
      if (!Array.isArray(keeperIds) || !keeperIds.length || keeperIds.some(id => removed.has(id) || !document.items.some(item => item.id === id))
        || [...removed].some(id => !document.items.some(item => item.id === id))) throw safeError('Résultat du nettoyage invalide.');
      const items = removed.size ? document.items.filter(item => !removed.has(item.id)) : document.items;
      const next = { ...document, items, revision: document.revision + (removed.size ? 1 : 0), cleanupRefreshPending: true,
        ...(removed.size ? { changes: { added: 0, removed: removed.size, modified: 0 } } : {}) };
      // The OS result is authoritative even when saving the index fails. Only
      // confirmed recycled IDs disappear; unchecked/failed copies stay visible.
      document = next; duplicates.invalidate(); verifiedDuplicateGroups = null;
      deferredCleanupScan = false;
      if (debounce) clearTimeout(debounce); debounce = null;
      try { await write(next); }
      catch { error = 'Les copies supprimées ont été retirées de la liste, mais l’index n’a pas pu être enregistré. Actualisez la bibliothèque à la fin du nettoyage.'; }
      notify();
    });
  }
  async function write(next) {
    await fs.mkdir(dataDirectory, { recursive: true });
    const temporary = filename + '.' + randomUUID() + '.tmp'; let handle;
    try {
      handle = await fs.open(temporary, 'wx', 0o600);
      // Keep the existing JSON format while writing bounded batches. A large
      // library need not become one additional giant string in the main process.
      const { items, ...header } = next;
      await handle.writeFile(JSON.stringify(header).slice(0, -1) + ',"items":[', 'utf8');
      for (let offset = 0; offset < items.length; offset += 256) {
        const batch = JSON.stringify(items.slice(offset, offset + 256)).slice(1, -1);
        await handle.writeFile((offset ? ',' : '') + batch, 'utf8');
      }
      await handle.writeFile(']}\n', 'utf8'); await handle.sync(); await handle.close(); handle = null;
      try { await fs.copyFile(filename, filename + '.bak'); } catch (failure) { if (failure?.code !== 'ENOENT') throw failure; }
      await fs.rename(temporary, filename);
    } finally { await handle?.close().catch(() => {}); await fs.unlink(temporary).catch(failure => { if (failure?.code !== 'ENOENT') console.warn('Le fichier temporaire de bibliothèque n’a pas pu être nettoyé.'); }); }
  }
  async function load() {
    if (loaded) return status();
    if (loadTask) return loadTask;
    loadTask = (async () => {
      try {
        const stat = await fs.stat(filename);
        if (!stat.isFile()) throw Error('Invalid library index');
        const value = JSON.parse(await fs.readFile(filename, 'utf8'));
        if (object(value) && Number.isInteger(value.version) && value.version > VERSION) { blocked = 'future'; throw Error('Future version'); }
        document = validateDocument(value); duplicates.invalidate(); phase = document.lastScanAt ? 'ready' : 'idle';
      } catch (failure) {
        if (failure?.code !== 'ENOENT') { blocked ||= 'corrupt'; phase = 'error'; error = blocked === 'future' ? 'Cet index provient d’une version plus récente et reste protégé.' : 'L’index de bibliothèque est illisible. Le fichier original est conservé.'; }
      }
      await duplicates.load(); loaded = true; notify(); return status();
    })();
    return loadTask;
  }
  function closeWatcher() {
    if (debounce) clearTimeout(debounce); debounce = null;
    watcher?.close(); watcher = null; watcherState = 'off';
  }
  function batchActive() { return downloadBatches.size > 0; }
  function automaticScan() {
    if (batchActive()) { downloadBatchDirty = true; return; }
    if (cleanup.busy() || bulkCleanup.busy() || badSongs.busy() || selectedRemoval.busy() || document.cleanupRefreshPending) { deferredCleanupScan = true; return; }
    requestScan('quick');
  }
  async function beginDownloadBatch(rootPath) {
    const requestedEpoch = epoch; await load();
    if (!active || requestedEpoch !== epoch || !document.settings.rootPath || typeof rootPath !== 'string' || !path.isAbsolute(rootPath) || rootPath.includes('\0')) return null;
    ensureMutable();
    let root;
    try { root = await fs.realpath(rootPath); } catch { return null; }
    if (!active || requestedEpoch !== epoch || !document.settings.rootPath || !samePath(root, document.settings.rootPath)) return null;
    if (downloadBatches.size >= 64) throw safeError('Trop de synchronisations de bibliothèque sont déjà en cours.');
    const token = randomUUID(); downloadBatches.set(token, { root, epoch });
    // A pending watch refresh is folded into the one refresh at the end.
    // Keep the native watcher attached so unrelated edits are not lost.
    if (debounce) { clearTimeout(debounce); debounce = null; downloadBatchDirty = true; }
    notify(); return token;
  }
  function endDownloadBatch(token, options = {}) {
    if (!object(options) || Object.keys(options).some(key => key !== 'changed') || (options.changed !== undefined && typeof options.changed !== 'boolean')) throw safeError('Résultat de synchronisation de bibliothèque invalide.');
    const batch = downloadBatches.get(token);
    if (!batch) return status();
    downloadBatches.delete(token);
    if (batch.epoch !== epoch || !active || !document.settings.rootPath || !samePath(batch.root, document.settings.rootPath)) { if (!batchActive()) downloadBatchDirty = false; return status(); }
    downloadBatchDirty ||= options.changed === true;
    if (!batchActive()) {
      const refresh = downloadBatchDirty; downloadBatchDirty = false;
      if (refresh) automaticScan();
    }
    notify(); return status();
  }
  function updateWatcher() {
    closeWatcher();
    if (!active || blocked || !document.settings.watch || !document.settings.rootPath) return;
    const root = document.settings.rootPath;
    try {
      watcher = watch(root, { recursive: true }, (_event, name) => {
        if (!active || !watcher) return;
        if (name) {
          if (String(name).split(/[\\/]/).some(part => /^\.chartshub-companion-[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(part))) return;
          const changed = path.resolve(root, String(name));
          if (within(root, dataDirectory) && !samePath(root, dataDirectory) && within(dataDirectory, changed)) return;
          if (samePath(path.dirname(changed), dataDirectory) && /^library\.json(?:$|\.bak$|\.[a-f0-9-]+\.tmp$|\.corrupt-[a-f0-9-]+\.bak$)/i.test(path.basename(changed))) return;
        }
        if (batchActive()) { downloadBatchDirty = true; return; }
        if (document.cleanupRefreshPending) { deferredCleanupScan = true; return; }
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(() => {
          debounce = null;
          if (!active || blocked) return;
          try { automaticScan(); } catch { watcherState = 'unavailable'; notify(); }
        }, 750);
        debounce.unref?.();
      });
      watcher.on('error', () => { closeWatcher(); watcherState = 'unavailable'; notify(); });
      watcherState = 'watching';
    } catch { watcher = null; watcherState = 'unavailable'; }
  }
  function changes(items) {
    const old = new Map(document.items.map(item => [item.id, item])); let added = 0, modified = 0;
    for (const item of items) { const previous = old.get(item.id); if (!previous) added++; else if (previous.signature !== item.signature || PUBLIC_FIELDS.some(key => previous[key] !== item[key])
      || previous.genre !== item.genre || JSON.stringify(previous.tracks) !== JSON.stringify(item.tracks)) modified++; old.delete(item.id); }
    return { added, removed: old.size, modified };
  }
  function beginScan(nextMode) {
    cleanup.invalidate(); bulkCleanup.invalidate(); badSongs.invalidate(); selectedRemoval.invalidate(); duplicates.invalidate(); verifiedDuplicateGroups = null;
    const current = { controller: new AbortController(), epoch, root: document.settings.rootPath, committing: false, promise: null };
    run = current; phase = 'scanning'; mode = nextMode; error = null; progress = emptyScanProgress(); notify();
    current.promise = (async () => {
      try {
        const result = await scanLibrary({ rootPath: current.root, previousItems: document.items, mode: nextMode, signal: current.controller.signal,
          onProgress: value => { if (run === current && !current.controller.signal.aborted) { progress = { ...emptyScanProgress(), ...value }; notify(); } } });
        if (current.controller.signal.aborted || current.epoch !== epoch) return;
        await enqueue(async () => {
          if (current.controller.signal.aborted || current.epoch !== epoch || current.root !== document.settings.rootPath) return;
          current.committing = true;
          const items = result.items.map(validateItem);
          if (new Set(items.map(item => item.id)).size !== items.length) throw Error('Invalid scan output');
          const next = { ...document, items, revision: document.revision + 1, lastScanAt: new Date().toISOString(), cleanupRefreshPending: false, changes: changes(items), warningCount: result.warningCount, skippedCount: result.skippedCount };
          await write(next); document = next; deferredCleanupScan = false; duplicates.invalidate(); phase = 'ready'; error = null;
          progress = { ...progress, added: next.changes.added, skipped: next.skippedCount, warningCount: next.warningCount, estimatedRemainingMs: 0 };
        });
      } catch (failure) {
        if (current.controller.signal.aborted || failure?.name === 'AbortError') { phase = 'cancelled'; error = null; }
        else { phase = 'error'; error = 'Impossible de terminer l’analyse. L’index précédent est conservé.'; }
      } finally {
        if (run === current) {
          if (current.controller.signal.aborted && phase === 'scanning') phase = 'cancelled';
          run = null; notify();
          const next = queuedMode; queuedMode = null;
          // cancel() clears older requests. A request queued afterwards is an
          // explicit restart and must survive the aborted scan's cleanup.
          if (next && current.epoch === epoch) beginScan(next);
        }
      }
    })();
  }
  function requestScan(nextMode = 'quick') {
    requireCleanupIdle();
    ensureMutable();
    if (!['full', 'quick'].includes(nextMode)) throw safeError('Mode d’analyse invalide.');
    if (!document.settings.rootPath) throw safeError('Sélectionnez d’abord un dossier de chansons.');
    if (run) queuedMode = queuedMode === 'full' || nextMode === 'full' ? 'full' : 'quick';
    else beginScan(nextMode);
    return true;
  }
  function cancel() {
    queuedMode = null; if (debounce) clearTimeout(debounce); debounce = null;
    if (!run || run.committing) return false;
    run.controller.abort(); phase = 'cancelled'; error = null; notify(); return true;
  }
  async function start() {
    if (startTask) return startTask;
    startTask = (async () => {
      if (stopTask) await stopTask;
      if (active) return status();
      const requestedEpoch = epoch; await load();
      if (requestedEpoch !== epoch) return status();
      active = true; updateWatcher(); notify();
      if (!blocked && document.settings.rootPath && document.settings.refreshOnStart && !document.cleanupRefreshPending) requestScan('quick');
      return status();
    })();
    try { return await startTask; } finally { startTask = null; }
  }
  async function stop() {
    if (stopTask) return stopTask;
    // Reserve before child services notify, while still aborting synchronously.
    let resolveStop, rejectStop;
    const reserved = new Promise((resolve, reject) => { resolveStop = resolve; rejectStop = reject; });
    stopTask = reserved;
    try {
      active = false; epoch++; rootTicket++; closeWatcher(); cancel(); downloadBatches.clear(); downloadBatchDirty = false;
      const verification = duplicateVerification; verification?.controller.abort();
      deferredCleanupScan = false;
      const cleanupStopped = cleanup.stop();
      const bulkStopped = bulkCleanup.stop();
      const badSongsStopped = badSongs.stop();
      const selectedRemovalStopped = selectedRemoval.stop();
      const comparisonsStopped = duplicates.stop();
      void (async () => {
        if (run) await run.promise;
        await serial; await verification?.promise?.catch(() => {});
        await cleanupStopped; await bulkStopped; await badSongsStopped; await selectedRemovalStopped; await comparisonsStopped;
        notify(); return status();
      })().then(resolveStop, rejectStop);
    } catch (problem) { rejectStop(problem); }
    try { return await reserved; } finally { if (stopTask === reserved) stopTask = null; }
  }
  async function selectRoot(selected) {
    requireCleanupIdle();
    const requestedEpoch = epoch, ticket = ++rootTicket;
    await load();
    if (blocked === 'future') ensureMutable();
    if (typeof selected !== 'string' || !path.isAbsolute(selected) || selected.includes('\0')) throw safeError('Dossier de chansons invalide.');
    let root;
    try { root = await fs.realpath(selected); if (!(await fs.stat(root)).isDirectory()) throw Error(); }
    catch { throw safeError('Le dossier de chansons est introuvable ou inaccessible.'); }
    if (requestedEpoch !== epoch || ticket !== rootTicket) return status();
    requireCleanupIdle();
    cancel(); if (run) await run.promise;
    await enqueue(async () => {
      if (requestedEpoch !== epoch || ticket !== rootTicket) return;
      requireCleanupIdle(); cleanup.invalidate(); bulkCleanup.invalidate(); badSongs.invalidate(); selectedRemoval.invalidate();
      // Picking the same folder refreshes its last committed index.
      if (!blocked && document.settings.rootPath && samePath(document.settings.rootPath, root)) return;
      const next = { ...document, settings: { ...document.settings, rootPath: root }, items: [], lastScanAt: null, revision: document.revision + 1, changes: { added: 0, removed: 0, modified: 0 }, warningCount: 0, skippedCount: 0 };
      try {
        if (blocked === 'corrupt') {
          // Unlike the rotating atomic-write backup, this recovery copy must
          // survive the following scan commit and all subsequent edits.
          const backup = filename + '.corrupt-' + Date.now() + '-' + randomUUID() + '.bak';
          try { await fs.copyFile(filename, backup, constants.COPYFILE_EXCL); } catch (failure) { if (failure?.code !== 'ENOENT') throw failure; }
        }
        await write(next);
      } catch { throw safeError('Impossible d’enregistrer le dossier de bibliothèque.'); }
      document = next; duplicates.invalidate(); verifiedDuplicateGroups = null; blocked = null; phase = 'idle'; error = null; progress = emptyScanProgress(); mode = null;
      downloadBatches.clear(); downloadBatchDirty = false;
    });
    if (requestedEpoch === epoch && ticket === rootTicket) { updateWatcher(); requestScan('full'); }
    notify(); return status();
  }
  async function configure(options) {
    requireCleanupIdle();
    const requestedEpoch = epoch; await load(); ensureMutable();
    if (!object(options) || Object.keys(options).some(key => !['watch', 'refreshOnStart'].includes(key) || typeof options[key] !== 'boolean')) throw safeError('Options de bibliothèque invalides.');
    await enqueue(async () => {
      if (requestedEpoch !== epoch) return;
      requireCleanupIdle(); cleanup.invalidate(); bulkCleanup.invalidate(); badSongs.invalidate(); selectedRemoval.invalidate();
      const nextSettings = { ...document.settings, ...options };
      if (nextSettings.watch === document.settings.watch && nextSettings.refreshOnStart === document.settings.refreshOnStart) return;
      const next = { ...document, settings: nextSettings };
      try { await write(next); } catch { throw safeError('Impossible d’enregistrer les options de bibliothèque.'); }
      document = next;
    });
    if (requestedEpoch === epoch) updateWatcher(); notify(); return status();
  }
  function query(options = {}) {
    const result = queryIndex(document, options);
    if (!verifiedDuplicateGroups || verifiedDuplicateGroups.revision !== document.revision || verifiedDuplicateGroups.root !== document.settings.rootPath) return result;
    result.items = result.items.map(item => {
      const verification = verifiedDuplicateGroups.groups.get(duplicateIdentity(item));
      return verification ? { ...item, duplicateVerification: verification.status, verifiedEligibleCopies: verification.eligibleCopies } : item;
    });
    return result;
  }
  function requireComparisonReady() {
    ensureMutable();
    requireCleanupIdle();
    if (run || stopTask) throw Object.assign(Error('Attendez la fin de l’analyse puis relancez la comparaison.'), { code: 'LIBRARY_COMPARISON_SAFE' });
  }
  async function compareDuplicates(options) { requireComparisonReady(); cleanup.invalidate(); bulkCleanup.invalidate(); badSongs.invalidate(); selectedRemoval.invalidate(); return duplicates.compare(options); }
  async function chooseDuplicate(options) { requireComparisonReady(); cleanup.invalidate(); bulkCleanup.invalidate(); badSongs.invalidate(); selectedRemoval.invalidate(); verifiedDuplicateGroups = null; return duplicates.choose(options); }
  async function keepDuplicateVersions(options) {
    requireComparisonReady(); cleanup.invalidate(); bulkCleanup.invalidate(); badSongs.invalidate(); selectedRemoval.invalidate(); verifiedDuplicateGroups = null;
    const result = await duplicates.keepAll(options); notify(); return result;
  }
  async function cleanupOperation(method, options) {
    requireComparisonReady(); bulkCleanup.invalidate(); badSongs.invalidate(); selectedRemoval.invalidate();
    try { return await cleanup[method](options); }
    finally {
      if (deferredCleanupScan && !document.cleanupRefreshPending && !cleanup.busy() && !bulkCleanup.busy() && !badSongs.busy() && !selectedRemoval.busy() && !stopTask) {
        deferredCleanupScan = false; automaticScan();
      }
    }
  }
  async function badSongsOperation(method, options) {
    requireComparisonReady(); cleanup.invalidate(); bulkCleanup.invalidate(); selectedRemoval.invalidate();
    const operation = badSongs[method](options); notify();
    try { return await operation; } finally { notify(); }
  }
  async function bulkCleanupOperation(method, options) {
    requireComparisonReady(); cleanup.invalidate(); selectedRemoval.invalidate();
    try { return await bulkCleanup[method](options); }
    finally {
      if (deferredCleanupScan && !document.cleanupRefreshPending && !cleanup.busy() && !bulkCleanup.busy() && !badSongs.busy() && !selectedRemoval.busy() && !stopTask) {
        deferredCleanupScan = false; automaticScan();
      }
    }
  }
  async function selectedRemovalOperation(method, options) {
    requireComparisonReady(); cleanup.invalidate(); bulkCleanup.invalidate(); badSongs.invalidate();
    const operation = selectedRemoval[method](options); notify();
    try { return await operation; } finally {
      if (deferredCleanupScan && !document.cleanupRefreshPending && !cleanup.busy() && !bulkCleanup.busy() && !badSongs.busy() && !selectedRemoval.busy() && !stopTask) { deferredCleanupScan = false; automaticScan(); }
      notify();
    }
  }
  async function verifyAllDuplicates() {
    ensureMutable(); requireCleanupIdle();
    bulkCleanup.invalidate(); badSongs.invalidate(); selectedRemoval.invalidate();
    if (run || stopTask) throw Object.assign(Error('Attendez la fin de l’analyse puis relancez la vérification.'), { code: 'LIBRARY_COMPARISON_SAFE' });
    const rootPath = document.settings.rootPath, revision = document.revision, items = document.items;
    if (!rootPath) throw safeError('Sélectionnez d’abord un dossier de chansons.');
    const groupsByKey = new Map();
    for (const item of items) {
      const key = duplicateIdentity(item); if (!key) continue;
      const group = groupsByKey.get(key); if (group) group.push(item); else groupsByKey.set(key, [item]);
    }
    const groups = [...groupsByKey.entries()].filter(([, members]) => new Set(members.map(item => item.relativePath)).size > 1 && !duplicates.isKeptGroup(rootPath, members));
    const current = { controller: new AbortController(), cancelled: false, root: rootPath, revision, items, processed: 0, total: groups.length, promise: null };
    duplicateVerification = current; verifiedDuplicateGroups = null;
    const sameIndex = () => duplicateVerification === current && document.revision === revision && document.items === items && document.settings.rootPath === rootPath;
    const assertCurrent = () => {
      if (current.controller.signal.aborted || !sameIndex()) {
        throw Object.assign(Error('La bibliothèque a changé pendant la vérification. Relancez-la.'), { code: 'LIBRARY_COMPARISON_SAFE' });
      }
    };
    const result = { revision, totalGroups: groups.length, processedGroups: 0, cancelled: false, readyGroups: 0, needsKeeperGroups: 0, blockedGroups: 0, eligibleCopies: 0 };
    const cache = new Map();
    // Defer work until the promise is available: a cancel request can arrive
    // synchronously from the first progress notification.
    current.promise = Promise.resolve().then(async () => {
      try {
      for (const [key, members] of groups) {
        assertCurrent(); cleanup.invalidate();
        let status = 'blocked', eligibleCopies = 0;
        try {
          const comparison = await duplicates.compare({ id: members[0].id, revision }); assertCurrent();
          if (!comparison.preferredId) status = 'needs_keeper';
          else {
            try {
              const plan = await cleanup.prepare({ contextId: comparison.contextId, revision, keepId: comparison.preferredId }); assertCurrent();
              eligibleCopies = plan.candidates.filter(candidate => candidate.eligible).length;
              status = eligibleCopies > 0 ? 'ready' : 'blocked';
            } catch {
              assertCurrent(); status = 'blocked';
            } finally { cleanup.invalidate(); }
          }
        } catch {
          assertCurrent(); status = 'blocked';
        }
        cache.set(key, { status, eligibleCopies });
        if (status === 'ready') { result.readyGroups++; result.eligibleCopies += eligibleCopies; }
        else if (status === 'needs_keeper') result.needsKeeperGroups++;
        else result.blockedGroups++;
        result.processedGroups = ++current.processed; notify();
      }
      assertCurrent();
      } catch (failure) {
        if (!current.cancelled || !sameIndex()) throw failure;
        result.cancelled = true;
      }
      // Only completed groups reach the cache; a partially hashed group stays
      // unverified, while users can still see work completed before stopping.
      verifiedDuplicateGroups = { root: rootPath, revision, groups: cache };
      return result;
    }).finally(() => {
      cleanup.invalidate(); duplicates.invalidate();
      if (duplicateVerification === current) duplicateVerification = null;
      notify();
    });
    notify();
    return current.promise;
  }
  async function cancelDuplicateVerification() {
    const current = duplicateVerification;
    if (!current) return null;
    current.cancelled = true; current.controller.abort();
    // The comparison and preparation each own their hashing signal. Abort both
    // immediately rather than waiting for the current group to finish reading.
    cleanup.invalidate(); duplicates.invalidate(); notify();
    return current.promise;
  }
  async function resolveSongFolder(id) {
    if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw safeError('Chanson de bibliothèque invalide.');
    if (requestItemsSource !== document.items) { requestItemsSource = document.items; requestItemsById = new Map(document.items.map(item => [item.id, item])); }
    const item = requestItemsById.get(id), root = document.settings.rootPath;
    if (!item || !root) throw safeError('Cette chanson n’est plus disponible dans la bibliothèque.');
    try {
      if (!samePath(root, await fs.realpath(root)) || (await fs.lstat(root)).isSymbolicLink()) throw Error();
      let folder = root;
      for (const part of item.folderRelativePath.split('/').filter(Boolean)) {
        folder = path.join(folder, part); const stat = await fs.lstat(folder);
        if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error();
      }
      const canonical = await fs.realpath(folder);
      if (!within(root, canonical) || !samePath(folder, canonical) || !(await fs.stat(canonical)).isDirectory()) throw Error();
      return canonical;
    } catch { throw safeError('Le dossier de cette chanson est indisponible ou a changé.'); }
  }
  function matchingSnapshot() {
    const root = document.settings.rootPath;
    if (matchingCache && matchingCache.revision === document.revision && matchingRoot === root) return matchingCache;
    matchingRoot = root;
    matchingCache = Object.freeze({
      rootKey: root ? digest(process.platform === 'win32' ? root.toLowerCase() : root) : null,
      revision: document.revision,
      items: Object.freeze(document.items.map(item => Object.freeze({
        id: item.id, title: item.title, artist: item.artist, charter: item.charter,
        fingerprint: digest(JSON.stringify([item.relativePath, item.signature, item.title, item.artist, item.charter]))
      })))
    });
    return matchingCache;
  }
  async function resolveRequestSong(id, context) {
    const index = matchingSnapshot();
    if (!context || context.rootKey !== index.rootKey || context.revision !== index.revision) throw safeError('La bibliothèque a changé. Réessayez votre demande.');
    if (requestItemsSource !== document.items) {
      requestItemsSource = document.items;
      requestItemsById = new Map(document.items.map(item => [item.id, item]));
    }
    const item = requestItemsById.get(id), root = document.settings.rootPath;
    if (!item || !root || phase === 'scanning' || phase === 'error') throw safeError('Cette chanson n’est pas disponible dans la bibliothèque actuelle.');
    const options = { rootPath: root, relativePath: item.relativePath, format: item.format };
    if (!item.cleanupSnapshot || await captureBundleSnapshot(options) !== item.cleanupSnapshot) throw safeError('Cette chanson a changé depuis le scan. Actualisez la bibliothèque.');
    const result = await resolveInstalledSong(root, item);
    const current = matchingSnapshot();
    if (current.rootKey !== index.rootKey || current.revision !== index.revision || await captureBundleSnapshot(options) !== item.cleanupSnapshot) throw safeError('La bibliothèque a changé. Réessayez votre demande.');
    return result;
  }
  async function requestLibraryForSharing() {
    const index = matchingSnapshot(), requestedEpoch = epoch;
    if (index.items.length > MAX_SONGS) throw shareError('SHARE_LIBRARY_LIMIT');
    if (!index.rootKey || !index.items.length || run || stopTask || phase !== 'ready' || sharingPreparation) throw shareError('SHARE_LIBRARY_NOT_READY');
    const operation = { progress: { phase: 'preparing', processed: 0, total: index.items.length, available: 0, unavailable: 0 } };
    sharingPreparation = operation; notify();
    const songs = []; let unavailableCount = 0, bytes = 2, notifiedAt = Date.now();
    const current = () => !operation.cancelled && requestedEpoch === epoch && !run && !stopTask && phase === 'ready'
      && matchingSnapshot().rootKey === index.rootKey && matchingSnapshot().revision === index.revision;
    try {
      for (const item of index.items) {
        if (!current()) throw shareError('SHARE_LIBRARY_CHANGED');
        let song;
        try {
          song = await resolveRequestSong(item.id, index);
          // A title containing only invisible formatting cannot be published.
          // Keep this check here so otherwise valid audio remains playable.
          if (!song?.title) throw shareError('SHARE_METADATA_INVALID');
        } catch { unavailableCount++; song = null; }
        if (!current()) throw shareError('SHARE_LIBRARY_CHANGED');
        if (song) {
          bytes += Buffer.byteLength(JSON.stringify(song), 'utf8') + (songs.length ? 1 : 0);
          if (bytes > MAX_BYTES) throw shareError('SHARE_METADATA_LIMIT');
          songs.push(song);
        }
        operation.progress = { ...operation.progress, processed: operation.progress.processed + 1, available: songs.length, unavailable: unavailableCount };
        if (operation.progress.processed % 100 === 0 || Date.now() - notifiedAt >= 250 || operation.progress.processed === index.items.length) { notifiedAt = Date.now(); notify(); }
        // Even synthetic fast metadata must allow stop/root changes to run.
        if (operation.progress.processed % 100 === 0) await new Promise(resolve => setImmediate(resolve));
      }
      if (!current()) throw shareError('SHARE_LIBRARY_CHANGED');
      if (!songs.length) throw shareError('SHARE_LIBRARY_EMPTY');
      return { songs, unavailableCount, revision: index.revision, rootKey: index.rootKey };
    } finally {
      if (sharingPreparation === operation) { sharingPreparation = null; notify(); }
    }
  }
  async function resolvePlaybackSong(id) {
    const index = matchingSnapshot(), requestedEpoch = epoch;
    const item = typeof id === 'string' && /^[a-f0-9]{64}$/.test(id) ? document.items.find(value => value.id === id) : null;
    const root = document.settings.rootPath;
    const current = () => requestedEpoch === epoch && !run && !stopTask && phase === 'ready'
      && matchingSnapshot().rootKey === index.rootKey && matchingSnapshot().revision === index.revision;
    try {
      if (!item || !root || !current()) throw Error();
      const media = await preparePlaybackMedia({ root, item });
      const song = await resolveInstalledSong(root, item);
      if (!current() || await captureBundleSnapshot({ rootPath: root, relativePath: item.relativePath, format: item.format }) !== item.cleanupSnapshot || !current()) throw Error();
      // This plan crosses only the worker/main boundary. The host keeps paths
      // and identities private and gives the renderer opaque media URLs.
      return { ...song, album: item.album, year: item.year, ...media, ...(item.genre ? { genre: item.genre } : {}), rootKey: index.rootKey, revision: index.revision };
    } catch (error) {
      if (['LIBRARY_MEDIA_SAFE', 'LIBRARY_MEDIA_UNSUPPORTED'].includes(error?.code)) throw error;
      throw Object.assign(safeError('Cette chanson n’est plus disponible ou a changé. Actualisez la bibliothèque avant de la lire.'), { code: 'LIBRARY_MEDIA_SAFE' });
    }
  }
  function queryPlayback(options) {
    if (run || stopTask || phase !== 'ready' || !document.settings.rootPath) throw Object.assign(safeError('Actualisez la bibliothèque avant de rechercher un morceau.'), { code: 'LIBRARY_MEDIA_SAFE' });
    const { queryMusicLibrary } = require('./music-library-query.cjs');
    return queryMusicLibrary(document, options);
  }
  async function resolveVisualSong(id, { metadataOnly = false, includeColors = false } = {}) {
    const index = matchingSnapshot(), requestedEpoch = epoch;
    const item = typeof id === 'string' && /^[a-f0-9]{64}$/.test(id) ? document.items.find(value => value.id === id) : null;
    const root = document.settings.rootPath;
    // A refresh reads a separate index. Keep serving the committed bundle until
    // the new revision replaces it, with the same identity checks on every file.
    const current = () => requestedEpoch === epoch && !stopTask && !blocked && !!document.lastScanAt
      && (phase === 'ready' || phase === 'scanning' || phase === 'cancelled') && matchingSnapshot() === index;
    if (!item || !root || !current()) throw Object.assign(safeError('Actualisez la bibliothèque pour accéder aux médias.'), { code: 'LIBRARY_MEDIA_SAFE' });
    const media = await prepareVisualMedia({ root, item, metadataOnly, includeColors });
    if (!current() || await captureBundleSnapshot({ rootPath: root, relativePath: item.relativePath, format: item.format }) !== item.cleanupSnapshot || !current())
      throw Object.assign(safeError('Les médias ont changé. Actualisez la bibliothèque.'), { code: 'LIBRARY_MEDIA_SAFE' });
    return { ...media, rootKey: index.rootKey, revision: index.revision };
  }
  return { load, start, stop, status, selectRoot, requestScan, cancel, configure, beginDownloadBatch, endDownloadBatch, query, compareDuplicates, chooseDuplicate, keepDuplicateVersions, verifyAllDuplicates, cancelDuplicateVerification, resolveSongFolder, matchingSnapshot,
    resolveRequestSong,
    resolvePlaybackSong,
    resolveVisualSong,
    queryPlayback,
    requestLibraryForSharing,
    cancelLibrarySharing: () => { if (sharingPreparation) sharingPreparation.cancelled = true; },
    cleanupHistory: (options = {}) => history.list({ ...options, rootPath: document.settings.rootPath }),
    prepareBadSongs: filename => badSongsOperation('prepare', filename),
    badSongsReview: options => badSongsOperation('review', options),
    recycleBadSongs: options => badSongsOperation('execute', options),
    cancelBadSongs: () => { badSongs.invalidate(); return null; },
    selectedRemovalQuery: (options = {}) => { ensureMutable(); return selectedRemoval.query(options); },
    selectedRemovalIds: (options = {}) => { ensureMutable(); return selectedRemoval.ids(options); },
    prepareSelectedRemoval: options => selectedRemovalOperation('prepare', options),
    selectedRemovalReview: options => selectedRemovalOperation('review', options),
    recycleSelectedRemoval: options => selectedRemovalOperation('execute', options),
    cancelSelectedRemoval: async () => { await selectedRemoval.stop(); return selectedRemoval.status(); },
    prepareBulkCleanup: (options = {}) => bulkCleanupOperation('prepare', options),
    bulkCleanupReview: options => bulkCleanupOperation('review', options),
    recycleBulkDifferences: options => bulkCleanupOperation('execute', options),
    cancelBulkCleanup: (options = {}) => bulkCleanup.cancel(options),
    prepareCleanup: options => cleanupOperation('prepare', options), cleanupReview: options => cleanupOperation('review', options),
    cleanupForceReview: options => cleanupOperation('forceReview', options), recycleDuplicates: options => cleanupOperation('execute', options),
    forceRecycleDuplicate: options => cleanupOperation('forceExecute', options) };
}
module.exports = { createInstalledLibraryService };
