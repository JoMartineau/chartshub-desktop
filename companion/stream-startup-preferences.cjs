'use strict';

const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const defaults = Object.freeze({ accuracy: false, lyrics: false, streamEnabled: false, overlayEnabled: false });
const fields = Object.keys(defaults);
const maxBytes = 1024;
const invalid = () => Object.assign(Error('Les choix de démarrage de Stream et des widgets n’ont pas pu être enregistrés.'), { code: 'STREAM_STARTUP_PREFERENCES' });
const stamp = stat => `${stat.dev}:${stat.ino}:${stat.nlink}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;

function validate(patch) {
  if (!patch || Object.getPrototypeOf(patch) !== Object.prototype
    || Object.keys(patch).some(key => !fields.includes(key) || typeof patch[key] !== 'boolean')) throw invalid();
  return { ...patch };
}

async function createStreamStartupPreferences({ dataDirectory } = {}) {
  if (typeof dataDirectory !== 'string' || !path.isAbsolute(dataDirectory) || dataDirectory.includes('\0')) throw invalid();
  const directory = path.resolve(dataDirectory);
  const filename = path.join(directory, 'stream-startup.json');
  let value = { ...defaults }, revision = null, serial = Promise.resolve(), canWrite = true;

  async function checkedDirectory(create = false) {
    const root = path.parse(directory).root;
    let current = root;
    for (const part of directory.slice(root.length).split(path.sep).filter(Boolean)) {
      if (/[. ]$/.test(part)) throw invalid();
      current = path.join(current, part);
      let info;
      try { info = await fs.lstat(current, { bigint: true }); }
      catch (error) {
        if (error.code !== 'ENOENT') throw error;
        if (!create) return null;
        try { await fs.mkdir(current); } catch (failure) { if (failure.code !== 'EEXIST') throw failure; }
        info = await fs.lstat(current, { bigint: true });
      }
      if (!info.isDirectory() || info.isSymbolicLink()) throw invalid();
    }
    if (path.relative(directory, await fs.realpath(directory))) throw invalid();
    const info = await fs.lstat(directory, { bigint: true });
    return `${info.dev}:${info.ino}`;
  }

  async function read() {
    const folder = await checkedDirectory();
    if (!folder) return null;
    let before;
    try { before = await fs.lstat(filename, { bigint: true }); }
    catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    if (!before.isFile() || before.nlink !== 1n || before.size > BigInt(maxBytes)) throw invalid();
    const handle = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      if (stamp(await handle.stat({ bigint: true })) !== stamp(before)) throw invalid();
      const bytes = Buffer.alloc(Number(before.size) + 1);
      let count = 0;
      while (count < bytes.length) {
        const { bytesRead } = await handle.read(bytes, count, bytes.length - count, count);
        if (!bytesRead) break;
        count += bytesRead;
      }
      if (count !== Number(before.size) || stamp(await fs.lstat(filename, { bigint: true })) !== stamp(before)
        || stamp(await handle.stat({ bigint: true })) !== stamp(before) || await checkedDirectory() !== folder) throw invalid();
      const document = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, count)));
      if (document?.version !== 1) throw invalid();
      const { version, ...settings } = document;
      if (Object.keys(settings).length !== fields.length) throw invalid();
      return { value: validate(settings), revision: `${folder}:${stamp(before)}` };
    } finally { await handle.close(); }
  }

  try {
    const saved = await read();
    if (saved) ({ value, revision } = saved);
  } catch { canWrite = false; }

  const status = () => ({ ...value });
  async function save(patch) {
    const changes = validate(patch);
    const operation = serial.then(async () => {
      if (!canWrite) throw invalid();
      const next = { ...value, ...changes };
      if (fields.every(key => next[key] === value[key])) return status();
      const temporary = filename + '.' + randomUUID() + '.tmp';
      let staged = false;
      try {
        const folder = await checkedDirectory(true);
        const handle = await fs.open(temporary, 'wx', 0o600);
        staged = true;
        try {
          await handle.writeFile(JSON.stringify({ version: 1, ...next }) + '\n', 'utf8');
          await handle.sync();
        } finally { await handle.close(); }
        if (await checkedDirectory() !== folder || ((await read())?.revision ?? null) !== revision) throw invalid();
        await fs.rename(temporary, filename);
        staged = false;
        revision = `${folder}:${stamp(await fs.lstat(filename, { bigint: true }))}`;
        value = next;
        return status();
      } catch { throw invalid(); }
      finally { if (staged) await fs.unlink(temporary).catch(() => {}); }
    });
    serial = operation.catch(() => {});
    return operation;
  }
  return { status, save, flush: () => serial };
}

module.exports = { createStreamStartupPreferences };
