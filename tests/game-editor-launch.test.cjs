'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { createGameEditorLauncher } = require('../companion/game-editor-launch.cjs');
async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'chartshub-game-launch-'));
  t.after(async () => {
    assert.equal(path.dirname(path.resolve(root)), path.resolve(os.tmpdir()));
    await fs.rm(root, { recursive: true, force: true });
  });
  await fs.writeFile(path.join(root, 'Clone Hero.exe'), Buffer.from('MZfixture game'));
  const calls = [], children = []; let selected = root, enabled = true, probes = 0;
  const launcher = createGameEditorLauncher({ getGameRoot: () => selected, active: () => enabled, platform: 'win32',
    probeGame: async query => { assert.deepEqual(query, { fresh: true }); probes++; return { running: false, sessions: [] }; },
    spawn: (executable, args, config) => {
      calls.push({ executable, args, config });
      const child = Object.assign(new EventEmitter(), { exitCode: null, killed: false, unref() { this.unreferenced = true; } });
      children.push(child); setImmediate(() => child.emit('spawn')); return child;
    }, ...options });
  t.after(() => launcher.dispose());
  return { root, launcher, calls, children, selected: value => { selected = value; }, active: value => { enabled = value; }, probes: () => probes };
}

test('an already running Clone Hero is never launched again, including PID7364', async () => {
  let spawned = 0;
  const launcher = createGameEditorLauncher({ getGameRoot: () => null, platform: 'win32',
    probeGame: async () => ({ running: true, sessions: [{ pid: 7364, startedAtMs: 1 }] }), spawn: () => { spawned++; } });
  assert.deepEqual(await launcher.launch(), { ok: true, alreadyRunning: true });
  assert.equal(spawned, 0);
});
test('explicit launch uses only the selected plain executable, no shell or arguments, and coalesces concurrent clicks', async t => {
  const f = await fixture(t);
  assert.equal(f.calls.length, 0);
  const first = f.launcher.launch(), second = f.launcher.launch();
  assert.equal(first, second);
  assert.deepEqual(await first, { ok: true, launched: true, alreadyRunning: false });
  assert.equal(f.calls.length, 1); assert.equal(f.probes(), 2);
  assert.deepEqual(f.calls[0], { executable: path.join(f.root, 'Clone Hero.exe'), args: [],
    config: { cwd: f.root, shell: false, detached: true, stdio: 'ignore', windowsHide: false } });
  assert.equal(f.children[0].unreferenced, true);
  assert.deepEqual(await f.launcher.launch(), { ok: true, alreadyRunning: true }, 'New child is pinned before the OS probe can observe it');
  assert.equal(f.calls.length, 1);
});
test('unknown process state and inaccessible process probes refuse launch', async t => {
  for (const probeGame of [async () => ({ running: null, sessions: [] }), async () => null, async () => { throw Error('private OS failure'); }]) {
    const f = await fixture(t, { probeGame });
    await assert.rejects(f.launcher.launch(), error => error.code === 'GAME_EDITOR_PROCESS_UNKNOWN'); assert.equal(f.calls.length, 0);
  }
});
test('invalid or replaced executables cannot be launched', async t => {
  const f = await fixture(t);
  await fs.writeFile(path.join(f.root, 'Clone Hero.exe'), 'not a Windows executable');
  await assert.rejects(f.launcher.launch(), error => error.code === 'GAME_EDITOR_GAME_INVALID'); assert.equal(f.calls.length, 0);
  await fs.unlink(path.join(f.root, 'Clone Hero.exe'));
  await fs.mkdir(path.join(f.root, 'Clone Hero.exe'));
  await assert.rejects(f.launcher.launch(), error => error.code === 'GAME_EDITOR_GAME_INVALID');
});
test('junction roots and hard-linked executables are rejected before spawning', async t => {
  const f = await fixture(t);
  await fs.link(path.join(f.root, 'Clone Hero.exe'), path.join(f.root, 'linked.exe'));
  await assert.rejects(f.launcher.launch(), error => error.code === 'GAME_EDITOR_GAME_INVALID');
  assert.equal(f.calls.length, 0);
  await fs.unlink(path.join(f.root, 'linked.exe'));
  const actual = path.join(f.root, 'actual'), alias = path.join(f.root, 'alias');
  await fs.mkdir(actual); await fs.copyFile(path.join(f.root, 'Clone Hero.exe'), path.join(actual, 'Clone Hero.exe'));
  await fs.symlink(actual, alias, process.platform === 'win32' ? 'junction' : 'dir');
  f.selected(alias);
  await assert.rejects(f.launcher.launch(), error => error.code === 'GAME_EDITOR_GAME_PATH');
  assert.equal(f.calls.length, 0);
});

test('an executable changed during the last process check is preserved and not executed', async t => {
  let probes = 0, f;
  f = await fixture(t, { probeGame: async () => {
    if (++probes === 2) await fs.writeFile(path.join(f.root, 'Clone Hero.exe'), 'MZchanged game bytes');
    return { running: false, sessions: [] };
  } });
  await assert.rejects(f.launcher.launch(), error => error.code === 'GAME_EDITOR_GAME_CHANGED'); assert.equal(f.calls.length, 0);
});
test('a second copy appearing during preparation prevents spawning', async t => {
  let probes = 0;
  const f = await fixture(t, { probeGame: async () => ++probes === 1 ? { running: false, sessions: [] } : { running: true, sessions: [{ pid: 7364, startedAtMs: 1 }] } });
  assert.deepEqual(await f.launcher.launch(), { ok: true, alreadyRunning: true }); assert.equal(f.calls.length, 0);
});
test('leaving the editor or changing its selected game while checks run cancels launch', async t => {
  for (const change of [f => f.active(false), f => f.selected(path.join(f.root, 'other'))]) {
    let probes = 0, f;
    f = await fixture(t, { probeGame: async () => { if (++probes === 2) change(f); return { running: false, sessions: [] }; } });
    await assert.rejects(f.launcher.launch(), error => ['GAME_EDITOR_LAUNCH_CANCELLED', 'GAME_EDITOR_GAME_CHANGED'].includes(error.code));
    assert.equal(f.calls.length, 0);
  }
});
test('spawn failures expose only a stable error and never retry automatically', async t => {
  let calls = 0;
  const f = await fixture(t, { spawn: () => {
    calls++; const child = new EventEmitter(); setImmediate(() => child.emit('error', Error('private process path'))); return child;
  } });
  await assert.rejects(f.launcher.launch(), error => error.code === 'GAME_EDITOR_LAUNCH_FAILED' && !error.message.includes('private'));
  await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 1);
});
test('dispose never kills a running game and prevents further explicit launch requests', async t => {
  const f = await fixture(t); await f.launcher.launch(); f.launcher.dispose();
  await assert.rejects(f.launcher.launch(), error => error.code === 'GAME_EDITOR_LAUNCH_CANCELLED');
  assert.equal(f.children[0].killed, false); assert.equal(f.calls.length, 1);
});
