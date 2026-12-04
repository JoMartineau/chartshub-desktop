'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { watch } = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const { performance } = require('node:perf_hooks');
const { createGameEditorHost } = require('../companion/game-editor-host.cjs');
const { createGameEditorDriver } = require('../companion/game-editor-driver.cjs');

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label, timeout = 2500) {
  const deadline = performance.now() + timeout;
  while (performance.now() < deadline) { const value = await check(); if (value) return value; await delay(5); }
  throw Error('Timed out waiting for ' + label);
}
async function json(filename) { try { return JSON.parse(await fs.readFile(filename, 'utf8')); } catch { return null; } }
async function atomic(filename, value) {
  const temporary = filename + '.' + randomUUID() + '.tmp';
  await fs.writeFile(temporary, JSON.stringify(value));
  // Match the native writer's retained pending command: a transient Windows
  // reader/antivirus share violation must not discard the fixture's write.
  for (let attempt = 0; ; attempt++) {
    try { await fs.rename(temporary, filename); return; }
    catch (problem) {
      if (attempt >= 16 || !['EPERM', 'EACCES', 'EBUSY'].includes(problem.code)) throw problem;
      await delay(Math.min((attempt + 1) * 10, 50));
    }
  }
}

async function fixture(t, { watchOnly = false } = {}) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'ch-panel-'));
  const game = path.join(directory, 'game'), bridge = path.join(game, 'UserData', 'ChartsHubGameVisuals');
  await fs.mkdir(bridge, { recursive: true });
  await fs.writeFile(path.join(game, 'Clone Hero.exe'), 'MZfixture-only-no-execution');
  let state = { protocol: 1, processId: 12345, sessionId: randomUUID(), writtenAt: Date.now(), appliedRevision: 0,
    visualActive: false, applied: true, panelVisible: true, panelAvailable: true,
    capabilities: ['elements.text.color', 'elements.text.colorMode', 'events.starPower'], runtime: { starPower: false } };
  const statePath = path.join(bridge, 'state.json'), commands = [], handled = new Set();
  await atomic(statePath, state);
  let nativeSerial = Promise.resolve(), nativeWatcher, host, driver;
  const deliveries = [], driverFailures = [];
  const nativeErrors = [];
  async function consume() {
    const command = await json(path.join(bridge, 'command.json'));
    if (!command || handled.has(command.requestId)) return;
    handled.add(command.requestId); commands.push(command);
    state = { ...state, writtenAt: Date.now(), requestId: command.requestId, applied: true, error: null };
    if (command.action === 'apply') { state.visualActive = command.theme.enabled === true; state.appliedRevision = command.revision; }
    if (command.action === 'restore') { state.visualActive = false; state.appliedRevision = command.revision; }
    await atomic(statePath, state);
  }
  const readNativeCommand = () => {
    nativeSerial = nativeSerial.then(consume).catch(problem => nativeErrors.push(problem));
  };
  nativeWatcher = watch(bridge, { persistent: false }, (_event, filename) => {
    if (String(filename) === 'command.json') readNativeCommand();
  });
  // The native bridge also reads command.json every 200 ms, even without a file event.
  const nativePoll = setInterval(readNativeCommand, 200);
  nativePoll.unref();
  const heartbeat = setInterval(() => {
    nativeSerial = nativeSerial.then(async () => { state = { ...state, writtenAt: Date.now() }; await atomic(statePath, state); })
      .catch(problem => nativeErrors.push(problem));
  }, 750);
  heartbeat.unref();
  t.after(async () => {
    clearInterval(heartbeat); clearInterval(nativePoll); nativeWatcher?.close(); await host?.dispose(); await nativeSerial;
    assert.deepEqual(nativeErrors, []);
    await fs.rm(directory, { recursive: true, force: true });
  });
  const makeHost = () => createGameEditorHost({ dataDirectory: path.join(directory, 'editor'), packageDirectory: directory,
    getGameRoot: () => game, active: () => true, getGameState: () => ({}), getOwner: () => null,
    createLauncher: () => ({ launch: async () => { throw Error('The test must never launch a process'); }, dispose() {} }),
    createDriver: options => {
      const configuration = { ...options, processAlive: pid => pid === 12345,
        onAction: action => { deliveries.push(action); return options.onAction(action); },
        getEditorSnapshot: () => ({ ...options.getEditorSnapshot(), token: 'private-token', installation: { gameRoot: 'F:\\private-game-root' },
          assets: [{ id: 'a'.repeat(64), name: 'Cover', kind: 'image', size: 16, extension: '.png', path: 'C:\\private-cover.png', bytes: 'private-bytes' }] }) };
      if (watchOnly) {
        // The independent fallback cannot deliver an action within the test deadline.
        // Keep the real file watcher, native heartbeat and command acknowledgement.
        const schedule = global.setInterval;
        const fallback = t.mock.method(global, 'setInterval', (callback, period, ...args) => schedule(callback, period === 1000 ? 30000 : period, ...args));
        try { driver = createGameEditorDriver(configuration); } finally { fallback.mock.restore(); }
      } else driver = createGameEditorDriver(configuration);
      const apply = driver.apply;
      driver.apply = (...args) => apply(...args).catch(problem => { driverFailures.push({ code: problem.code, stack: problem.stack }); throw problem; });
      return driver;
    }
  });
  host = makeHost();
  await host.load();
  let initialContext = await until(() => json(path.join(bridge, 'editor-state.json')), 'initial published panel context');
  await until(async () => {
    const controls = commands.find(command => command.action === 'configureControls');
    return controls && (await json(statePath))?.requestId === controls.requestId;
  }, 'initial native control acknowledgement', 5000);
  function action(command, payload = {}, applyLive = false, overrides = {}) {
    return { protocol: 1, id: randomUUID(), action: 'command', value: { command, payload, applyLive,
      sessionId: state.sessionId, connectionId: initialContext.connectionId, issuedAt: Date.now(), ...overrides } };
  }
  const post = value => atomic(path.join(bridge, 'ui-action.json'), value);
  const acknowledged = async id => {
    try {
      return await until(async () => {
        const context = await json(path.join(bridge, 'editor-state.json'));
        return context?.lastActionId === id.toLowerCase() ? context : null;
      }, 'panel action acknowledgement ' + id);
    } catch (problem) {
      const current = host.snapshot(), context = await json(path.join(bridge, 'editor-state.json'));
      problem.message += ' ' + JSON.stringify({ deliveries: deliveries.map(action => action.command || action.action),
        nativeCommands: commands.map(command => command.action), error: current.error,
        context: context && { revision: context.revision, actionError: context.actionError, lastActionId: context.lastActionId,
          connectionId: context.connectionId }, expectedConnection: initialContext.connectionId, nativeErrors: nativeErrors.map(error => error.message) });
      throw problem;
    }
  };
  return { get host() { return host; }, get driver() { return driver; }, commands, deliveries, driverFailures, bridge, action, post, acknowledged, state: () => state,
    async restart() {
      const previous = initialContext.connectionId;
      await host.dispose(); host = makeHost(); await host.load();
      initialContext = await until(async () => {
        const context = await json(path.join(bridge, 'editor-state.json'));
        return context?.connectionId && context.connectionId !== previous ? context : null;
      }, 'new app connection in the same native game session');
      return initialContext;
    } };
}

test('native panel watch edits a restored color without the fallback poll and acknowledges the current applied revision', async t => {
  const f = await fixture(t, { watchOnly: true });
  assert.equal((await f.host.command('gameEditor.restoreOriginal')).restored, true);
  assert.equal(f.host.snapshot().draft.enabled, false);
  const edit = f.action('gameEditor.updateElement', { element: 'text', patch: { color: '#ff6600' } }, true);
  await f.post(edit);
  const context = await f.acknowledged(edit.id);
  const applied = f.commands.filter(command => command.action === 'apply').at(-1);
  assert.ok(applied);
  assert.equal(applied.theme.enabled, true);
  assert.equal(applied.theme.elements.text.color, '#ff6600');
  assert.equal(applied.theme.elements.text.colorMode, 'custom');
  assert.equal(context.draft.elements.text.color, '#ff6600');
  assert.equal(context.revision, applied.revision);
  assert.equal(context.native.appliedRevision, applied.revision, JSON.stringify({ actionError: context.actionError,
    publishedRevision: context.revision, nativeRevision: context.native.appliedRevision, nativeError: context.native.error,
    host: { revision: f.host.snapshot().revision, error: f.host.snapshot().error, native: f.host.snapshot().native },
    driver: f.driver.status(), commands: f.commands.map(command => ({ action: command.action, requestId: command.requestId, revision: command.revision })),
    fakeNative: { requestId: f.state().requestId, appliedRevision: f.state().appliedRevision }, failures: f.driverFailures }));
  assert.equal(context.native.visualActive, true);
  assert.equal(context.actionError, null);
  assert.equal(context.sessionId, f.state().sessionId);
  assert.equal(context.processId, 12345);
  assert.equal(context.protocol, 1);
  assert.doesNotMatch(JSON.stringify(context), /private-token|private-game-root|private-cover|private-bytes/);
  assert.equal(Object.hasOwn(context.assets[0], 'path'), false);
});

test('panel resets only the selected setting and applies live only while a theme is active', async t => {
  const f = await fixture(t);
  const defaultColor = f.host.snapshot().draft.elements.text.color;
  const editColor = async applyLive => {
    const edit = f.action('gameEditor.updateElement', { element: 'text', patch: { color: '#ff6600' } }, applyLive);
    await f.post(edit);
    return f.acknowledged(edit.id);
  };
  const resetColor = async () => {
    const reset = f.action('gameEditor.resetOption', { path: 'elements.text.color' }, true);
    await f.post(reset);
    return f.acknowledged(reset.id);
  };

  await editColor(true);
  const liveReset = await resetColor();
  const applied = f.commands.filter(command => command.action === 'apply').at(-1);
  assert.equal(liveReset.actionError, null);
  assert.equal(applied.theme.elements.text.color, defaultColor);
  assert.equal(applied.theme.elements.text.colorMode, 'custom');
  assert.equal(liveReset.native.appliedRevision, applied.revision);

  assert.equal((await f.host.command('gameEditor.restoreOriginal')).restored, true);
  const disabledEdit = await editColor(false);
  assert.equal(disabledEdit.draft.enabled, false);
  assert.equal(disabledEdit.draft.elements.text.color, '#ff6600');
  const applyCount = f.commands.filter(command => command.action === 'apply').length;
  const disabledReset = await resetColor();
  assert.equal(disabledReset.actionError, null);
  assert.equal(disabledReset.draft.elements.text.color, defaultColor);
  assert.equal(disabledReset.draft.enabled, false);
  assert.equal(disabledReset.native.visualActive, false);
  assert.equal(f.commands.filter(command => command.action === 'apply').length, applyCount);
});

test('panel restore cannot be reapplied by applyLive and changing Star Power colors never activates it in the game', async t => {
  const f = await fixture(t);
  const color = f.action('gameEditor.update', { patch: { starPowerMeterColor: '#ffaa55' } }, true);
  await f.post(color);
  assert.equal((await f.acknowledged(color.id)).actionError, null, JSON.stringify(f.driverFailures));
  assert.equal(f.commands.at(-1).theme.starPowerMeterColor, '#ffaa55');
  assert.equal(f.commands.some(command => command.action === 'trigger'), false);
  assert.equal(f.state().runtime.starPower, false);
  const applyCount = f.commands.filter(command => command.action === 'apply').length;
  const restore = f.action('gameEditor.restoreOriginal', {}, true);
  await f.post(restore);
  const context = await f.acknowledged(restore.id);
  assert.equal(f.commands.at(-1).action, 'restore', JSON.stringify({ actionError: context.actionError, revision: context.revision,
    commands: f.commands.map(command => command.action), deliveries: f.deliveries.map(action => action.command || action.action) }));
  assert.equal(f.commands.filter(command => command.action === 'apply').length, applyCount);
  assert.equal(context.draft.enabled, false);
  assert.equal(context.native.visualActive, false);
  assert.equal(context.native.appliedRevision, context.revision);
});

test('panel watch refuses stale sessions, old/future commands, replayed ids and filesystem/launch commands, then stops on dispose', async t => {
  const f = await fixture(t);
  const accepted = f.action('gameEditor.updateElement', { element: 'text', patch: { color: '#123456' } }, false);
  await f.post(accepted); await f.acknowledged(accepted.id);
  const revision = f.host.snapshot().revision, commandCount = f.commands.length;
  const rejected = [
    f.action('gameEditor.updateElement', { element: 'text', patch: { color: '#ff0000' } }, true, { sessionId: randomUUID() }),
    f.action('gameEditor.updateElement', { element: 'text', patch: { color: '#ff0000' } }, true, { connectionId: randomUUID() }),
    f.action('gameEditor.updateElement', { element: 'text', patch: { color: '#ff0000' } }, true, { issuedAt: Date.now() - 31000 }),
    f.action('gameEditor.updateElement', { element: 'text', patch: { color: '#ff0000' } }, true, { issuedAt: Date.now() + 31000 }),
    f.action('gameEditor.launchGame', {}, true), f.action('gameEditor.importAsset', { kind: 'image', path: 'F:\\outside.png' }, true),
    { ...accepted, id: accepted.id.toUpperCase(), value: { ...accepted.value, payload: { element: 'text', patch: { color: '#ff0000' } }, applyLive: true } }
  ];
  for (const action of rejected) { await f.post(action); await delay(45); }
  assert.equal(f.host.snapshot().revision, revision);
  assert.equal(f.host.snapshot().draft.elements.text.color, '#123456');
  assert.equal(f.commands.length, commandCount);
  const before = await fs.readFile(path.join(f.bridge, 'editor-state.json'), 'utf8');
  await f.host.dispose();
  await f.post(f.action('gameEditor.updateElement', { element: 'text', patch: { color: '#abcdef' } }, true));
  await delay(110);
  assert.equal(await fs.readFile(path.join(f.bridge, 'editor-state.json'), 'utf8'), before, 'a disposed driver never acknowledges or publishes later actions');
  assert.equal(f.commands.length, commandCount);
});

test('restarting the app in the same game session never replays the recent saved-profile action left on disk', async t => {
  const f = await fixture(t);
  const save = f.action('gameEditor.saveProfile', { name: 'Saved once' });
  await f.post(save); await f.acknowledged(save.id);
  assert.equal(f.host.snapshot().profiles.length, 1);
  const accepted = f.deliveries.length, revision = f.host.snapshot().revision;
  const restarted = await f.restart();
  assert.equal(restarted.sessionId, save.value.sessionId, 'the native game session has not restarted');
  assert.notEqual(restarted.connectionId, save.value.connectionId, 'the new desktop driver has an independent nonce');
  assert.equal(restarted.lastActionId, null);
  await f.post({ ...save, id: randomUUID() });
  await delay(120);
  assert.equal(f.deliveries.length, accepted, 'a fresh action id cannot revive an old connection command');
  assert.equal(f.host.snapshot().revision, revision);
  assert.equal(f.host.snapshot().profiles.length, 1);
  const next = f.action('gameEditor.updateElement', { element: 'text', patch: { color: '#abcdef' } });
  await f.post(next); await f.acknowledged(next.id);
  assert.equal(f.host.snapshot().draft.elements.text.color, '#abcdef', 'the current app connection still accepts new edits');
});

test('temporary panel metadata rename failures cannot invalidate an acknowledged native apply', async t => {
  for (const failureCount of [1, 3, 6]) await t.test(failureCount + ' transient EPERM failures', async t => {
    const f = await fixture(t);
    await f.host.command('gameEditor.restoreOriginal');
    await f.host.command('gameEditor.updateElement', { element: 'text', patch: { color: '#ff9900' } });
    const rename = fs.rename, target = path.join(f.bridge, 'editor-state.json');
    let failuresLeft = failureCount, injected = 0;
    fs.rename = async (from, to) => {
      if (to === target && f.state().visualActive && failuresLeft > 0) {
        failuresLeft--; injected++;
        throw Object.assign(Error('Injected transient UI metadata share violation'), { code: 'EPERM' });
      }
      return rename(from, to);
    };
    try {
      const applied = await f.host.command('gameEditor.apply');
      assert.equal(applied.ok, true, JSON.stringify(applied));
      assert.equal(applied.applied, true);
      const context = await until(async () => {
        const published = await json(target);
        return published?.revision === applied.revision && published.native?.appliedRevision === applied.revision ? published : null;
      }, 'current acknowledged revision after metadata retry');
      assert.equal(injected, failureCount, 'the fault actually occurred after native application');
      assert.equal(context.draft.elements.text.color, '#ff9900');
      assert.equal(context.native.visualActive, true);
      assert.equal(context.native.error, null);
      assert.equal(context.actionError, null);
      assert.equal(f.host.snapshot().native.appliedRevision, applied.revision);
      assert.equal(f.host.snapshot().error, null);
      assert.equal(f.driverFailures.length, 0, 'UI publication errors never escape through the native apply promise');
    } finally { fs.rename = rename; }
  });
});

test('a failed native command-file rename still rejects apply and never claims an in-game acknowledgement', async t => {
  const f = await fixture(t);
  await f.host.command('gameEditor.restoreOriginal');
  const restoredRevision = f.host.snapshot().native.appliedRevision;
  await f.host.command('gameEditor.updateElement', { element: 'text', patch: { color: '#ff9900' } });
  const rename = fs.rename, target = path.join(f.bridge, 'command.json');
  fs.rename = async (from, to) => {
    if (to === target) throw Object.assign(Error('Injected command delivery failure'), { code: 'EPERM' });
    return rename(from, to);
  };
  try {
    const result = await f.host.command('gameEditor.apply');
    assert.equal(result.ok, false);
    assert.equal(f.host.snapshot().native.appliedRevision, restoredRevision);
    assert.equal(f.commands.some(command => command.action === 'apply'), false);
    assert.equal(f.state().visualActive, false);
    assert.equal(f.driverFailures.at(-1)?.code, 'EPERM', 'only panel metadata is best-effort; actual command delivery errors still escape');
  } finally { fs.rename = rename; }
});

test('temporary sharing violations retry the same native command and require its real acknowledgement', async t => {
  const f = await fixture(t);
  assert.equal((await f.host.command('gameEditor.restoreOriginal')).restored, true);
  await f.host.command('gameEditor.updateElement', { element: 'text', patch: { color: '#ff9900' } });
  const rename = fs.rename, target = path.join(f.bridge, 'command.json');
  const attempts = [];
  fs.rename = async (from, to) => {
    if (to === target) {
      attempts.push(from);
      if (attempts.length <= 2) throw Object.assign(Error('Injected temporary command share violation'), { code: 'EPERM' });
    }
    return rename(from, to);
  };
  try {
    const result = await f.host.command('gameEditor.apply');
    assert.equal(result.applied, true);
    assert.equal(attempts.length, 3);
    assert.equal(new Set(attempts).size, 1);
    assert.equal(f.commands.filter(command => command.action === 'apply').length, 1);
    assert.equal(f.state().appliedRevision, result.revision);
    assert.equal(f.host.snapshot().native.appliedRevision, result.revision);
  } finally { fs.rename = rename; }
});
