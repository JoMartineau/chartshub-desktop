'use strict';

const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomBytes, createHash } = require('node:crypto');
const { LIMITS } = require('./game-editor-model.cjs');
const digest = value => createHash('sha256').update(value).digest('hex');
const identity = stat => `${stat.dev}:${stat.ino}:${stat.nlink}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
const folderId = stat => `${stat.dev}:${stat.ino}`;
const safe = message => Object.assign(new Error(message), { code: 'GAME_EDITOR_STORAGE' });
const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

/** Local themes and opaque asset references. Actual asset bytes are imported by the host. */
function createGameEditorProfiles({ dataDirectory, validateDocument, initialDocument }) {
  if (typeof dataDirectory !== 'string' || !path.isAbsolute(dataDirectory) || dataDirectory.includes('\0')
    || typeof validateDocument !== 'function') throw safe('Emplacement des profils invalide.');
  const directory = path.resolve(dataDirectory), filename = path.join(directory, 'game-editor.json');
  const lockPath = path.join(directory, '.game-editor.lock');
  let document = validateDocument(structuredClone(initialDocument));
  let loaded = false, loadTask = null, protectedFile = false, error = null, fingerprint = null, currentIdentity = null, directoryId = null;
  let pending = Promise.resolve();

  async function checkDirectory(create = false) {
    const root = path.parse(directory).root;
    let current = root;
    for (const part of directory.slice(root.length).split(path.sep).filter(Boolean)) {
      current = path.join(current, part);
      if (/[. ]$/.test(part)) throw safe('Le dossier des profils est indisponible.');
      if (create) await fs.mkdir(current).catch(problem => { if (problem.code !== 'EEXIST') throw problem; });
      const stat = await fs.lstat(current, { bigint: true });
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw safe('Le dossier des profils est indisponible.');
    }
    if (!samePath(await fs.realpath(directory), directory)) throw safe('Le dossier des profils a changé.');
    return folderId(await fs.lstat(directory, { bigint: true }));
  }
  async function read() {
    let info;
    try { info = await fs.lstat(filename, { bigint: true }); }
    catch (problem) { if (problem.code === 'ENOENT') return null; throw problem; }
    if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1n || info.size > BigInt(LIMITS.bytes)) throw safe('Le fichier des thèmes est illisible ou trop volumineux.');
    const handle = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      if (identity(await handle.stat({ bigint: true })) !== identity(info)) throw safe('Le fichier des thèmes a changé.');
      const bytes = Buffer.alloc(Number(info.size) + 1);
      let position = 0;
      while (position < bytes.length) {
        const block = await handle.read(bytes, position, bytes.length - position, position);
        if (!block.bytesRead) break;
        position += block.bytesRead;
      }
      const after = await fs.lstat(filename, { bigint: true });
      if (position !== Number(info.size) || identity(after) !== identity(info) || after.isSymbolicLink()
        || identity(await handle.stat({ bigint: true })) !== identity(info)) throw safe('Le fichier des thèmes a changé.');
      const content = bytes.subarray(0, position);
      return { text: new TextDecoder('utf-8', { fatal: true }).decode(content), fingerprint: digest(content), identity: identity(info) };
    } finally { await handle.close(); }
  }
  function status() { return { loaded, error, canWrite: !protectedFile }; }
  async function load() {
    if (loaded) return structuredClone(document);
    if (loadTask) return loadTask;
    loadTask = (async () => {
      try {
        try { directoryId = await checkDirectory(); } catch (problem) { if (problem.code !== 'ENOENT') throw problem; }
        const source = directoryId === null ? null : await read();
        if (source) {
          const parsed = JSON.parse(source.text.replace(/^\uFEFF/, ''));
          if (parsed?.version > 1) throw safe('Ce fichier de thèmes provient d’une version plus récente.');
          document = validateDocument(parsed);
          fingerprint = source.fingerprint; currentIdentity = source.identity;
        }
      } catch (problem) {
        protectedFile = true;
        error = problem.code === 'GAME_EDITOR_STORAGE' ? problem.message : 'Le fichier des thèmes est invalide. Le fichier original est conservé.';
      }
      loaded = true;
      return structuredClone(document);
    })();
    try { return await loadTask; } finally { loadTask = null; }
  }
  async function persist(next) {
    if (protectedFile) throw safe(error);
    const bytes = Buffer.from(JSON.stringify(next) + '\n');
    if (bytes.length > LIMITS.bytes) throw safe('Les thèmes dépassent la taille permise.');
    let lock = null, lockId = null, temp = null, tempId = null;
    try {
      const actualDirectory = await checkDirectory(true);
      if (directoryId !== null && actualDirectory !== directoryId) throw safe('Le dossier des thèmes a changé.');
      lock = await fs.open(lockPath, 'wx', 0o600);
      lockId = identity(await lock.stat({ bigint: true }));
      const source = await read();
      if ((source?.fingerprint ?? null) !== fingerprint || (source?.identity ?? null) !== currentIdentity) {
        protectedFile = true;
        throw safe('Les thèmes ont été modifiés par une autre session. Rouvrez l’éditeur.');
      }
      temp = path.join(directory, `.game-editor-${randomBytes(16).toString('hex')}.tmp`);
      const writer = await fs.open(temp, 'wx', 0o600);
      try { await writer.writeFile(bytes); await writer.sync(); tempId = identity(await writer.stat({ bigint: true })); }
      finally { await writer.close(); }
      const prior = await read();
      const heldLock = await fs.lstat(lockPath, { bigint: true });
      const candidate = await fs.lstat(temp, { bigint: true });
      if ((prior?.identity ?? null) !== currentIdentity || (prior?.fingerprint ?? null) !== fingerprint
        || await checkDirectory() !== actualDirectory || identity(heldLock) !== lockId || heldLock.isSymbolicLink()
        || identity(await lock.stat({ bigint: true })) !== lockId || identity(candidate) !== tempId || candidate.isSymbolicLink()) throw safe('Les thèmes ont changé pendant leur enregistrement.');
      await fs.rename(temp, filename);
      temp = null;
      // The rename commits the new document. Keep its state even if a later metadata read fails.
      document = next; fingerprint = digest(bytes); directoryId = actualDirectory;
      currentIdentity = await fs.lstat(filename, { bigint: true }).then(identity, () => null);
      error = null;
    } catch (problem) {
      error = problem.code === 'GAME_EDITOR_STORAGE' ? problem.message : problem.code === 'EEXIST'
        ? 'Une autre session enregistre déjà les thèmes.' : 'Impossible d’enregistrer les thèmes.';
      throw safe(error);
    } finally {
      if (temp && tempId) {
        try { if (identity(await fs.lstat(temp, { bigint: true })) === tempId) await fs.unlink(temp); } catch { /* Keep files no longer owned by this write. */ }
      }
      if (lock) {
        try { if (identity(await fs.lstat(lockPath, { bigint: true })) === lockId) await fs.unlink(lockPath); } catch { /* Keep another writer's lock. */ }
        await lock.close().catch(() => {});
      }
    }
  }
  function save(value) {
    let next;
    try { next = validateDocument(structuredClone(value)); } catch (problem) { return Promise.reject(problem); }
    const task = pending.then(async () => { await load(); await persist(next); return structuredClone(document); });
    pending = task.catch(() => {});
    return task;
  }
  async function flush() { await pending; if (loadTask) await loadTask; return status(); }
  return { load, save, status, flush };
}

module.exports = { createGameEditorProfiles };
