'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createStreamStartupPreferences } = require('../companion/stream-startup-preferences.cjs');

const defaults = { accuracy: false, lyrics: false, streamEnabled: false, overlayEnabled: false };
const rejected = { code: 'STREAM_STARTUP_PREFERENCES' };

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'chartshub-stream-startup-'));
  t.after(async () => {
    assert.equal(path.dirname(path.resolve(base)), path.resolve(os.tmpdir()));
    assert.match(path.basename(base), /^chartshub-stream-startup-/);
    await fs.rm(base, { recursive: true, force: true });
  });
  const dataDirectory = path.join(base, 'companion');
  return { dataDirectory, file: path.join(dataDirectory, 'stream-startup.json'),
    open: () => createStreamStartupPreferences({ dataDirectory }) };
}

test('startup choices remain off by default and concurrent choices survive restart independently', async t => {
  const f = await fixture(t), prefs = await f.open();
  assert.deepEqual(prefs.status(), defaults);
  await assert.rejects(fs.stat(f.file), { code: 'ENOENT' });
  const first = prefs.save({ lyrics: true });
  const second = prefs.save({ streamEnabled: true });
  const third = prefs.save({ accuracy: true });
  const fourth = prefs.save({ overlayEnabled: true });
  assert.deepEqual(await first, { ...defaults, lyrics: true });
  assert.deepEqual(await second, { ...defaults, lyrics: true, streamEnabled: true });
  assert.deepEqual(await third, { ...defaults, accuracy: true, lyrics: true, streamEnabled: true });
  await prefs.flush();
  const restored = await f.open();
  assert.deepEqual(await fourth, { accuracy: true, lyrics: true, streamEnabled: true, overlayEnabled: true });
  assert.deepEqual(restored.status(), await fourth);
  const snapshot = restored.status();
  snapshot.accuracy = false;
  assert.equal(restored.status().accuracy, true);
  await restored.save({ lyrics: false });
  assert.deepEqual((await f.open()).status(), { accuracy: true, lyrics: false, streamEnabled: true, overlayEnabled: true });
  assert.deepEqual(await fs.readdir(f.dataDirectory), [path.basename(f.file)]);
});

test('writes accept only known booleans and preserve unreadable or future preferences', async t => {
  const f = await fixture(t), prefs = await f.open();
  for (const unsupported of [null, [], { lyrics: 'yes' }, { streamEnabled: true, token: 'ignored' }]) {
    await assert.rejects(prefs.save(unsupported), rejected);
  }
  assert.deepEqual(prefs.status(), defaults);
  await fs.mkdir(f.dataDirectory);
  for (const original of ['not JSON', JSON.stringify({ version: 2, ...defaults }), JSON.stringify({ version: 1, lyrics: true })]) {
    await fs.writeFile(f.file, original);
    const restored = await f.open();
    assert.deepEqual(restored.status(), defaults);
    await assert.rejects(restored.save({ lyrics: true }), rejected);
    assert.equal(await fs.readFile(f.file, 'utf8'), original);
  }
});

test('if the file changes on disk, a save protects the newer settings and last committed state', async t => {
  const f = await fixture(t), prefs = await f.open();
  await prefs.save({ lyrics: true });
  const external = JSON.stringify({ version: 1, ...defaults, accuracy: true });
  await fs.writeFile(f.file, external);
  await assert.rejects(prefs.save({ streamEnabled: true }), rejected);
  assert.deepEqual(prefs.status(), { ...defaults, lyrics: true });
  assert.equal(await fs.readFile(f.file, 'utf8'), external);
  assert.deepEqual((await f.open()).status(), { ...defaults, accuracy: true });
  assert.deepEqual(await fs.readdir(f.dataDirectory), [path.basename(f.file)]);
});
