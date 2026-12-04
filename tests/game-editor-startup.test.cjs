'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { hasGameEditorStartupState } = require('../desktop/game-editor-startup.cjs');

test('background editor resumes acknowledged settings, a pending restore and configured controls', async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'charts-editor-startup-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const filename = path.join(directory, 'game-editor.json');
  const draftOnly = { version: 1, revision: 2, draft: { enabled: true }, bindings: [], controller: { enabled: false } };
  async function check(document, expected) {
    await fs.writeFile(filename, JSON.stringify(document));
    assert.equal(await hasGameEditorStartupState(directory), expected);
  }

  assert.equal(await hasGameEditorStartupState(directory), false);
  await check(draftOnly, false);
  await check({ ...draftOnly, lastApplied: { theme: { enabled: true }, revision: 1, sessionId: null } }, true);
  await check({ ...draftOnly, lastApplied: null }, true);
  await check({ ...draftOnly, bindings: [{ action: 'togglePanel', shortcut: 'Ctrl+Alt+K' }] }, true);
  await check({ ...draftOnly, controller: { enabled: true, bindings: [] } }, true);
  await check({ ...draftOnly, version: 99, lastApplied: null }, false);
  await fs.writeFile(filename, '{');
  assert.equal(await hasGameEditorStartupState(directory), false);
});
