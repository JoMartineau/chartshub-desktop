'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { spawn: nativeSpawn } = require('node:child_process');
const { createCloneHeroProcessProbe } = require('./clonehero-process.cjs');
const failure = code => Object.assign(Error(code), { code });
const samePath = (a, b) => typeof a === 'string' && typeof b === 'string' && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

async function checkedExecutable(selected) {
  if (typeof selected !== 'string' || selected.includes('\0') || !path.isAbsolute(selected)) throw failure('GAME_EDITOR_GAME_REQUIRED');
  const root = path.resolve(selected);
  let at = path.parse(root).root;
  for (const part of root.slice(at.length).split(path.sep).filter(Boolean)) {
    at = path.join(at, part);
    const directory = await fs.lstat(at);
    if (!directory.isDirectory() || directory.isSymbolicLink()) throw failure('GAME_EDITOR_GAME_PATH');
  }
  if (!samePath(await fs.realpath(root), root)) throw failure('GAME_EDITOR_GAME_PATH');
  const executable = path.join(root, 'Clone Hero.exe');
  const stat = await fs.lstat(executable);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size < 2 || stat.size > 128 * 1024 * 1024
    || !samePath(await fs.realpath(executable), executable)) throw failure('GAME_EDITOR_GAME_INVALID');
  const handle = await fs.open(executable, 'r');
  try {
    const opened = await handle.stat(), header = Buffer.alloc(2);
    if (opened.ino !== stat.ino || opened.dev !== stat.dev || opened.size !== stat.size || opened.mtimeMs !== stat.mtimeMs) throw failure('GAME_EDITOR_GAME_CHANGED');
    const read = await handle.read(header, 0, 2, 0);
    if (read.bytesRead !== 2 || header.toString('ascii') !== 'MZ') throw failure('GAME_EDITOR_GAME_INVALID');
  } finally { await handle.close(); }
  return { root, executable, stat };
}

/** Explicit launch only. Never terminates, elevates, installs, retries or restarts a game. */
function createGameEditorLauncher({ getGameRoot, active = () => true, probeGame = createCloneHeroProcessProbe(), spawn = nativeSpawn,
  platform = process.platform } = {}) {
  if (![getGameRoot, active, probeGame, spawn].every(value => typeof value === 'function')) throw TypeError('Invalid game launcher context');
  let pending = null, launched = null, disposed = false;
  function guard(root) {
    if (disposed || active() !== true) throw failure('GAME_EDITOR_LAUNCH_CANCELLED');
    if (root !== undefined && !samePath(getGameRoot(), root)) throw failure('GAME_EDITOR_GAME_CHANGED');
  }
  async function running(root) {
    let state;
    try { state = await probeGame({ fresh: true }); } catch { throw failure('GAME_EDITOR_PROCESS_UNKNOWN'); }
    guard(root);
    if (state?.running === true) return true;
    if (state?.running !== false || !Array.isArray(state.sessions) || state.sessions.length !== 0) throw failure('GAME_EDITOR_PROCESS_UNKNOWN');
    return false;
  }
  async function perform() {
    guard();
    if (platform !== 'win32') throw failure('GAME_EDITOR_LAUNCH_UNSUPPORTED');
    if (launched && launched.exitCode === null && launched.killed !== true) return { ok: true, alreadyRunning: true };
    // A running copy wins even before looking at a possibly stale selected folder.
    if (await running()) return { ok: true, alreadyRunning: true };
    const selected = getGameRoot();
    let game;
    try { game = await checkedExecutable(selected); }
    catch (problem) { if (problem.code?.startsWith('GAME_EDITOR_')) throw problem; throw failure('GAME_EDITOR_GAME_INVALID'); }
    guard(game.root);
    if (await running(game.root)) return { ok: true, alreadyRunning: true };
    const stat = await fs.lstat(game.executable);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.ino !== game.stat.ino || stat.dev !== game.stat.dev
      || stat.size !== game.stat.size || stat.mtimeMs !== game.stat.mtimeMs || !samePath(await fs.realpath(game.executable), game.executable)) throw failure('GAME_EDITOR_GAME_CHANGED');
    guard(game.root);
    return new Promise((resolve, reject) => {
      let child, settled = false;
      const timer = setTimeout(() => finish(failure('GAME_EDITOR_LAUNCH_TIMEOUT')), 10000); timer.unref?.();
      const finish = (problem, value) => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        problem ? reject(problem) : resolve(value);
      };
      try {
        child = spawn(game.executable, [], { cwd: game.root, shell: false, detached: true, stdio: 'ignore', windowsHide: false });
        child.once('error', () => { if (launched === child) launched = null; finish(failure('GAME_EDITOR_LAUNCH_FAILED')); });
        child.once('exit', () => { if (launched === child) launched = null; });
        child.once('spawn', () => {
          launched = child;
          child.unref?.();
          finish(null, { ok: true, launched: true, alreadyRunning: false });
        });
      } catch { finish(failure('GAME_EDITOR_LAUNCH_FAILED')); }
    });
  }
  function launch() {
    if (pending) return pending;
    const task = perform().catch(problem => {
      if (typeof problem?.code === 'string' && /^GAME_EDITOR_[A-Z_]+$/.test(problem.code)) throw problem;
      throw failure('GAME_EDITOR_LAUNCH_FAILED');
    });
    pending = task.finally(() => { if (pending === result) pending = null; });
    const result = pending;
    return result;
  }
  return { launch, dispose() { disposed = true; } };
}
module.exports = { createGameEditorLauncher, checkedExecutable };
