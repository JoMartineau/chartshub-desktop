'use strict';
// Actual public Host/preload/renderer, accepted Windows pipe and OBS browser.
// Every chart, provider, descriptor and profile belongs to this fixture.
const { app, BrowserWindow, clipboard, desktopCapturer, dialog, nativeImage, shell } = require('electron');
const fs = require('node:fs/promises'), path = require('node:path'), net = require('node:net'), assert = require('node:assert/strict');
const { randomUUID, createHash } = require('node:crypto');
if (process.env.NODE_PATH) require('node:module').Module._initPaths();
const { registerFixtureMaintenance, revealWorkspace } = require('./workspace-input.cjs');
const disposeMaintenance = registerFixtureMaintenance();
const archiveArg = process.argv.find(value => value.startsWith('--fixture-asar='));
const productRoot = archiveArg ? path.resolve(archiveArg.slice('--fixture-asar='.length)) : path.resolve(__dirname, '..');
if (archiveArg && !productRoot.endsWith('.asar')) throw Error('Actual ASAR required');
const outputArg = process.argv.find(value => value.startsWith('--fixture-output='));
if (!outputArg) throw Error('Explicit disposable output required');
const output = path.resolve(outputArg.slice('--fixture-output='.length)), workspace = path.resolve(__dirname, '../../..');
const outputRoots = [path.join(workspace, 'outputs'), path.resolve(__dirname, '../outputs')];
if (process.env.CI === 'true' && process.env.GITHUB_ACTIONS === 'true' && typeof process.env.RUNNER_TEMP === 'string' && path.isAbsolute(process.env.RUNNER_TEMP) && path.resolve(process.env.RUNNER_TEMP) !== path.parse(process.env.RUNNER_TEMP).root) outputRoots.push(path.resolve(process.env.RUNNER_TEMP));
if (!outputRoots.some(root => { const relative = path.relative(root, output); return relative && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative); })) throw Error('Fresh workspace or CI temporary output required');
const directory = path.join(output, 'game-widgets-' + randomUUID().slice(0, 8)), dataDirectory = path.join(directory, 'synthetic-companion');
const songs = path.join(directory, 'Songs'), settingsFile = path.join(dataDirectory, 'settings.json');
app.setPath('userData', path.join(directory, 'profile')); app.setPath('sessionData', path.join(directory, 'session')); process.env.LOCALAPPDATA = path.join(directory, 'local-app-data');
app.disableHardwareAcceleration(); app.on('window-all-closed', () => {});
let suppressedDisplays = 0;
app.on('browser-window-created', (_event, window) => { window.showInactive = () => { suppressedDisplays++; }; });
const forbiddenCalls = { hardware: 0, setup: 0, capture: 0, external: 0, dialog: 0, download: 0 };
const forbiddenService = kind => new Proxy({}, { get() { forbiddenCalls[kind]++; throw Error('Retired ' + kind + ' must not be accessed'); } });
desktopCapturer.getSources = async () => { forbiddenCalls.capture++; throw Error('Desktop capture forbidden'); };
dialog.showOpenDialog = async () => { forbiddenCalls.dialog++; throw Error('File picker forbidden'); };
shell.openExternal = async () => { forbiddenCalls.external++; throw Error('External launch forbidden'); };
let copiedLink = null;
clipboard.writeText = value => { copiedLink = value; };
const { createCompanionHost, registerCompanionScheme } = require(path.join(productRoot, 'companion/host.cjs'));
const contract = require(path.join(productRoot, 'companion/clonehero-telemetry-contract.cjs'));
const { SUPPORTED_BUILDS } = require(path.join(productRoot, 'companion/clonehero-telemetry-source.cjs'));
registerCompanionScheme();
const provider = { id: 'chartshub.clonehero.il2cpp', version: '0.2.2' }, game = SUPPORTED_BUILDS[0];
const sessionId = 'owned-optional-widget-fixture', metadata = { title: '<color=#8822ff>Synthetic</color> chart', artist: 'Fixture group', charter: 'Fixture author', instrument: 'Guitar', difficulty: 'Expert' };
const caps = Object.fromEntries(contract.CAPABILITIES.map(key => [key, ['hitTiming', 'clock', 'songMetadata', 'attemptResults'].includes(key)]));
const checks = [], errors = [], externalRequests = [], peers = [], sourceHashes = {};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const sourceNames = ['companion/host.cjs', 'companion/preload.cjs', 'companion/gameplay-measurements.cjs', 'companion/clonehero-telemetry-source.cjs', 'companion/clonehero-telemetry-model.cjs', 'companion/clonehero-telemetry-view.cjs', 'companion/song-visuals.cjs', 'companion/song-lyrics-parser.cjs', 'companion/ui/panel.js', 'companion/ui/gameplay-features.js', 'companion/ui/song-visuals-controls.js'];
let host, owner, contents, view, obs, foreign, server, peer, heartbeat, descriptor, originalSettings, settingsDocument, finished = false, visibilityUnexpected = false, connections = 0, sequence = 0, attemptId = 'owned-first-attempt';
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function evaluate(code, target = contents) { let timer; try { return await Promise.race([target.executeJavaScript(code), new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Renderer evaluation timed out')), 10000); })]); } finally { clearTimeout(timer); } }
async function until(check, label, timeout = 10000) { const end = Date.now() + timeout; do { if (await check()) return; await delay(25); } while (Date.now() < end); throw Error('Timed out: ' + label); }
async function check(name, action) { await action(); checks.push(name); console.log('PASS ' + name); }
const flags = () => host.snapshot().gameWidgets;
const widgetIds = () => evaluate("[...document.querySelectorAll('#widget-settings input[data-widget-id]')].map(n=>n.dataset.widgetId)");
const lyricNode = "#game-preview [data-widget-id='song-lyrics'] .companion-widget-text";
const accuracyNode = "#game-preview [data-widget-id='gameplay-accuracy'] .companion-widget-text";
const obsLyric = "[data-widget-id='song-lyrics'] .companion-widget-text";
const progressSelect = "select[data-lyrics-progress-indicator='song-lyrics']";
const firstLyricWithNext = 'Synthetic marker one\nNext marker';
const longLyric = 'Across this longer synthetic phrase the words keep moving together until the short phrase comes back at its usual size';
const secondLyricWithNext = `Next marker\n${longLyric}`;
const lyricPaint = selector => `[...document.querySelector(${JSON.stringify(selector)})?.querySelectorAll('[data-lyric-state]') || []].flatMap(target => {
  if (!['Syn', 'thetic', 'marker'].includes(target.textContent.trim())) return [];
  const style = getComputedStyle(target);
  return [[target.textContent.trim(), target.dataset.lyricState, style.color, style.textDecorationLine]];
})`;
const expectedLyricPaint = [
  ['Syn', 'sung', 'rgb(225, 56, 33)', 'none'], ['thetic', 'sung', 'rgb(225, 56, 33)', 'none'],
  ['marker', 'active', 'rgb(32, 130, 245)', 'underline'],
];
const lyricLayout = selector => `(() => {
  const text = document.querySelector(${JSON.stringify(selector)});
  if (!text?.textContent) return null;
  const widget = text.closest('[data-widget-id="song-lyrics"]');
  const frame = widget.getBoundingClientRect();
  const walker = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
  const lines = [];
  let top = Infinity, bottom = -Infinity;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const font = parseFloat(getComputedStyle(node.parentElement).fontSize);
    for (const match of node.data.matchAll(/[^\\r\\n]+/g)) {
      const start = match.index + match[0].length - match[0].trimStart().length;
      const end = match.index + match[0].trimEnd().length;
      if (end <= start) continue;
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, end);
      for (const rect of range.getClientRects()) {
        if (!rect.width || !rect.height) continue;
        top = Math.min(top, rect.top);
        bottom = Math.max(bottom, rect.bottom);
        const current = lines.find(line => Math.abs(line.centerY - (rect.top + rect.height / 2)) < 1);
        if (current) {
          current.left = Math.min(current.left, rect.left);
          current.right = Math.max(current.right, rect.right);
        } else lines.push({ centerY: rect.top + rect.height / 2, left: rect.left, right: rect.right, font });
      }
    }
  }
  const center = frame.left + frame.width / 2;
  const tolerance = Math.max(2, frame.width * 0.008);
  const verticallyCentered = Math.abs((top + bottom) / 2 - (frame.top + frame.height / 2)) < Math.max(3, frame.height * 0.04);
  return { text: text.textContent, width: frame.width, verticallyCentered, lines: lines.sort((a, b) => a.centerY - b.centerY).map(line => ({
    font: line.font,
    centered: Math.abs((line.left + line.right) / 2 - center) < tolerance,
    fits: line.left >= frame.left - 1 && line.right <= frame.right + 1,
  })) };
})()`;
async function verifyLyricAutoFit(surfaces) {
  const configuredSize = settingsDocument.widgets.find(widget => widget.id === 'song-lyrics').style.fontSize;
  async function read(expected) {
    let layouts;
    await until(async () => {
      layouts = await Promise.all(surfaces.map(({ selector, target }) => evaluate(lyricLayout(selector), target)));
      return layouts.every(layout => layout?.text === expected && layout.lines.length > 0);
    }, `waiting for phrase in ${surfaces.map(({ name }) => name).join(', ')}`);
    for (const [index, layout] of layouts.entries()) {
      assert.ok(layout.width > 0 && layout.verticallyCentered && layout.lines.every(line => line.fits && line.centered), `${surfaces[index].name}: ${JSON.stringify(layout)}`);
    }
    return layouts;
  }
  const short = await read(firstLyricWithNext);
  for (const layout of short) assert.deepEqual(layout.lines.map(line => line.font), [configuredSize, configuredSize]);
  state('paused', 7);
  const upcoming = await read(secondLyricWithNext);
  for (const [index, layout] of upcoming.entries()) {
    assert.equal(layout.width, short[index].width, 'a long upcoming phrase does not resize the widget');
    assert.equal(layout.lines[0].font, configuredSize, 'the short current phrase keeps its configured size');
    assert.ok(layout.lines.length > 1 && layout.lines.slice(1).every(line => line.font < configuredSize), 'the long upcoming phrase uses a smaller font');
  }
  state('paused', 11);
  const current = await read(longLyric);
  for (const [index, layout] of current.entries()) {
    assert.equal(layout.width, short[index].width, 'a long current phrase does not resize the widget');
    assert.ok(layout.lines.every(line => line.font < configuredSize), 'the long current phrase uses a smaller font');
  }
  state('paused', 1);
  const restored = await read(firstLyricWithNext);
  assert.deepEqual(restored, short, 'short phrases recover their original size and centering on the same widget');
}
const albumLoaded = prefix => `document.querySelector(${JSON.stringify(prefix + "[data-widget-id='song-artwork'] img")})?.naturalWidth===1`;
const lyricsGuidance = () => evaluate("[...document.querySelectorAll('#song-visuals-controls > p[role=\"status\"]')][1]?.textContent || ''");
async function guidance(language, pattern) {
  host.setLanguage(language);
  await until(() => evaluate('document.documentElement.lang===' + JSON.stringify(language)), 'lyrics guidance language ' + language);
  await revealWorkspace({ webContents: contents }, '#song-visuals-controls');
  await until(async () => pattern.test(await lyricsGuidance()), 'actual localized lyrics guidance');
  const text = await lyricsGuidance();
  assert.doesNotMatch(text, /indisponible dans cette version|unavailable in this version/);
  assert.match(text, language === 'fr' ? /capture recadrée/ : /cropped game/);
  return text;
}
async function command(name, payload = {}, target = contents) { return evaluate(`window.ChartsHubCompanion.command(${JSON.stringify(name)},${JSON.stringify(payload)})`, target); }
async function configure(accuracy, lyrics) { const result = await command('gameWidgets.configure', { revision: flags().revision, accuracy, lyrics }); assert.equal(result.ok, true, JSON.stringify(result)); await until(() => flags().accuracy === accuracy && flags().lyrics === lyrics && flags().busy !== true, 'integration flags applied'); }
function send(type, data = {}) { assert(peer && !peer.destroyed); peer.write(JSON.stringify({ schema: contract.SCHEMA, provider, game, sessionId, attemptId, playerId: 0, sequence: sequence++, type, data }) + '\n'); }
function state(phase, position, speed = 1) { send('state', { phase, metadata, ...(position === undefined ? {} : { clock: { positionSeconds: position, durationSeconds: 12, ...(speed === null ? {} : { speed }) } }) }); }
async function noPublicRecords() { await assert.rejects(fs.readFile(path.join(dataDirectory, 'clonehero-records.json')), error => error.code === 'ENOENT', 'Optional widget sessions must not create legacy record history'); }
async function settingsUnchanged() { const state = host.snapshot().state; assert.equal(state.widgets.instances.length, 14); assert.deepEqual(state.widgets.instances, settingsDocument.widgets); assert.deepEqual(state.stream, settingsDocument.stream); assert((await fs.readFile(settingsFile)).equals(originalSettings), 'Optional session toggles must preserve historical widget settings bytes'); await noPublicRecords(); }
function projectedState(state, optionalIds) { const ids = [...settingsDocument.widgets.filter(widget => !widget.id.startsWith('gameplay-') && !widget.id.startsWith('session-') && widget.id !== 'song-lyrics').map(widget => widget.id), ...optionalIds]; assert.deepEqual(state.widgets.instances.map(widget => widget.id).sort(), ids.sort()); assert.equal(state.stream.layout.length, ids.length); assert(state.stream.layout.every(item => ids.includes(item.id))); }
async function obsState() { return evaluate("new Promise((resolve,reject)=>{const u=new URL('/events',location.href);u.protocol='ws:';u.search=location.search;const s=new WebSocket(u),t=setTimeout(()=>{s.close();reject(Error('Owned OBS snapshot unavailable'));},3000);s.onmessage=e=>{const v=JSON.parse(e.data);if(v.type==='snapshot'){clearTimeout(t);s.close();resolve(v.state);}};s.onerror=()=>{clearTimeout(t);s.close();reject(Error('Owned OBS snapshot rejected'));};})", obs.webContents); }
async function createHost() {
  host = await createCompanionHost({ dataDirectory, calibrationHardwareService: forbiddenService('hardware'), connectorSetupService: forbiddenService('setup'), cloneHeroCandidates: [], cloneHeroProcessProbe: async () => ({ running: false, sessions: [] }), isCatalogueAvailable: () => true, authorizeCatalogue: async () => true,
    catalogueClient: { async load() { return { items: [], revision: 'optional-widget-fixture', demo: false }; }, async artwork() { throw Error('Artwork forbidden'); } },
    downloadWorker: { async run() { forbiddenCalls.download++; throw Error('Download forbidden'); }, async discard() {}, async resolveCompleted() { return null; } },
    embedded: { ownerWindow: owner, attachView(value) { view = value; owner.contentView.addChildView(value); view.setBounds({ x: 0, y: 0, width: 1280, height: 950 }); contents = value.webContents;
      contents.on('console-message', (_event, detail) => { if (detail.level === 'error' || detail.level >= 3) errors.push(detail.message); });
      contents.on('render-process-gone', (_event, detail) => { if (!finished) errors.push(detail.reason); });
      contents.session.webRequest.onBeforeRequest((details, callback) => { const allowed = details.url.startsWith('chartshub-companion://') || details.url.startsWith('data:') || details.url === 'about:blank' || /^(?:http|ws):\/\/127\.0\.0\.1:\d+\//.test(details.url); if (!allowed) externalRequests.push(details.url); callback({ cancel: !allowed }); });
    }, activate() { view.setVisible(true); } }
  });
  await host.open(); await until(() => evaluate("!!document.querySelector('#game-widget-integrations')&&!!window.ChartshubWorkspaceNavigation"), 'optional integration renderer ready');
}
const deadline = setTimeout(() => void finish(Error('Optional game widget fixture exceeded 120 seconds')), 120000);
async function finish(error) {
  if (finished) return; finished = true; clearTimeout(deadline); clearInterval(heartbeat); if (error) console.error(error.stack || error);
  try { if (foreign && !foreign.isDestroyed()) foreign.destroy(); if (obs && !obs.isDestroyed()) obs.destroy(); await host?.dispose(); await noPublicRecords(); for (const socket of peers) socket.destroy(); if (server?.listening) await new Promise(resolve => server.close(resolve)); if (owner && !owner.isDestroyed()) owner.destroy(); disposeMaintenance(); assert.equal(BrowserWindow.getAllWindows().length, 0); if (originalSettings) assert((await fs.readFile(settingsFile)).equals(originalSettings), 'Historical widget settings changed during disposal'); } catch (failure) { error ||= failure; }
  const after = {}; for (const name of sourceNames) after[name] = hash(await fs.readFile(path.join(productRoot, name))); if (Object.keys(sourceHashes).length) try { assert.deepEqual(after, sourceHashes); } catch (failure) { error ||= failure; }
  await fs.mkdir(directory, { recursive: true });
  const report = { result: error ? 'failed' : 'passed', checks, error: error ? String(error.stack || error) : null, errors, externalRequests, forbiddenCalls,
    loadedFromAsar: !!archiveArg, productRoot, actualHostAndIpc: true, actualPreloadAndRenderer: true, actualTelemetrySourceAndModel: true, actualWindowsNamedPipe: true, actualLocalObsServerAndBrowser: true, actualSyntheticLibrary: true, syntheticGameFrames: true,
    sourceHashesBefore: sourceHashes, sourceHashesAfter: after, rendererSandboxDisabled: app.commandLine.hasSwitch('no-sandbox'), visibilityUnexpected, nativeFloatingDisplaysSuppressed: true, suppressedDisplays, connections,
    calibrationExposed: false, realGameRead: false, realGameLaunched: false, realProviderConnected: false, realHardwareRead: false, realInputRead: false, realAudioOpened: false, realProfileRead: false, realUserProfileRead: false, realDesktopCaptured: false, realDownload: false, realNetworkUsed: false, installationPerformed: false };
  await fs.writeFile(path.join(directory, 'report.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); console.log(JSON.stringify({ directory, result: report.result, checks: checks.length })); app.exit(error ? 1 : 0);
}
process.on('uncaughtException', error => void finish(error)); process.on('unhandledRejection', error => void finish(error));
app.whenReady().then(async () => {
  await fs.mkdir(dataDirectory, { recursive: true }); for (const name of sourceNames) sourceHashes[name] = hash(await fs.readFile(path.join(productRoot, name)));
  const folder = path.join(songs, 'Fixture'); await fs.mkdir(folder, { recursive: true });
  await fs.writeFile(path.join(folder, 'song.ini'), '[song]\nname=Synthetic chart\nartist=<color=#123abc>Fixture</color> group\ncharter=<color=#fe4012>Fixture</color> author\nsong_length=12000\n');
  await fs.writeFile(path.join(folder, 'album.png'), nativeImage.createFromBitmap(Buffer.from([68, 123, 210, 255]), { width: 1, height: 1 }).toPNG());
  await fs.writeFile(path.join(folder, 'notes.chart'), `[Song]
{
Resolution = 192
}
[SyncTrack]
{
0 = B 120000
}
[Events]
{
0 = E "phrase_start"
0 = E "lyric <color=#e13821>Syn-"
96 = E "lyric thetic</color>"
192 = E "lyric <color=#2082f5>marker</color>_one"
1536 = E "phrase_end"
1920 = E "lyric Outside_marker"
2304 = E "phrase_start"
2304 = E "lyric <#42a33a>Next</color>_marker"
3840 = E "phrase_end"
4032 = E "phrase_start"
4032 = E "lyric ${longLyric.replaceAll(' ', '_')}"
4416 = E "phrase_end"
}
[ExpertSingle]
{
0 = N 0 0
}
`);
  const { pathToFileURL } = require('node:url');
  const [core, themes, stream, storage] = await Promise.all(['widgets/core/index.js', 'themes/ThemeService.js', 'overlay/stream/StreamConfig.js', 'storage/SettingsRepository.js'].map(name => import(pathToFileURL(path.join(productRoot, 'companion/dist', name)).href)));
  const defaults = core.createDefaultWidgets(), document = core.ensureArtworkDocument(core.ensureGameplayDocument({ version: 3, widgets: defaults, theme: themes.createDefaultTheme(), stream: stream.createDefaultStream(defaults) }));
  const free = net.createServer(); await new Promise(resolve => free.listen(0, '127.0.0.1', resolve)); document.stream.port = free.address().port; await new Promise(resolve => free.close(resolve));
  for (const widget of document.widgets) {
    if (['gameplay.accuracy', 'song.lyrics', 'song.artwork', 'song.title', 'song.artist', 'song.charter'].includes(widget.type)) { widget.enabled = true; widget.visibility = { game: true, stream: true }; }
    if (widget.type === 'song.lyrics') widget.config = { showNextLine: true };
  }
  const validated = storage.validateSettings(document); assert.equal(validated.widgets.length, 14); settingsDocument = validated; originalSettings = Buffer.from(JSON.stringify(validated, null, 2) + '\n'); await fs.writeFile(settingsFile, originalSettings, { flag: 'wx' });
  const connection = path.join(process.env.LOCALAPPDATA, 'ChartsHub/Telemetry/v1'); await fs.mkdir(connection, { recursive: true });
  descriptor = { schema: contract.DESCRIPTOR_SCHEMA, provider, game, sessionId, pipeName: 'ChartsHub.CloneHero.Telemetry.' + randomUUID(), nonce: 'e'.repeat(64), pid: process.pid };
  server = net.createServer(socket => { peers.push(socket); socket.on('error', () => {}); let buffer = '', authenticated = false;
    socket.on('data', bytes => { if (authenticated) return; buffer += bytes.toString(); if (!buffer.includes('\n')) return; const hello = JSON.parse(buffer.slice(0, buffer.indexOf('\n'))); assert.equal(hello.nonce, descriptor.nonce); authenticated = true; connections++; peer = socket; send('hello', { capabilities: caps, coverage: 'from-attempt-start', state: { phase: 'paused', metadata, clock: { positionSeconds: 1, durationSeconds: 12, speed: 1 } } }); });
  }); await new Promise((resolve, reject) => { server.once('error', reject); server.listen('\\\\.\\pipe\\' + descriptor.pipeName, resolve); }); await fs.writeFile(path.join(connection, 'connection.json'), JSON.stringify(descriptor));
  heartbeat = setInterval(() => { if (peer && !peer.destroyed) send('heartbeat'); }, 700);
  owner = new BrowserWindow({ width: 1280, height: 950, show: false, frame: false, webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true } }); owner.on('show', () => { visibilityUnexpected = true; owner.hide(); });
  await createHost();
  await check('Public integrations are available but no provider is contacted and no optional widget is offered at startup', async () => {
    await delay(100); assert.equal(connections, 0); for (const key of ['accuracy', 'lyrics', 'enabled', 'connected']) assert.equal(flags()[key], false, key); assert.equal(host.snapshot().state.performance, null); assert.equal(host.snapshot().state.lyrics, null);
    assert.deepEqual(host.snapshot().features, { gameplayMeasurements: false, calibrationBeta: false, gameWidgets: true }); assert.equal((await widgetIds()).length, 6); assert.equal(contents.getLastWebPreferences().sandbox, true); assert.equal(owner.isVisible(), false);
  });
  await check('French and English group independent unchecked choices beside Quick Import without auto activation', async () => {
    for (const language of ['fr', 'en']) { host.setLanguage(language); await until(() => evaluate('document.documentElement.lang===' + JSON.stringify(language)), 'language ' + language); await revealWorkspace({ webContents: contents }, '#game-widget-integrations');
      assert.deepEqual(await evaluate("({accuracy:document.querySelector('#game-widgets-accuracy').checked,lyrics:document.querySelector('#game-widgets-lyrics').checked,group:document.querySelector('#game-widget-integrations').closest('#game-integrations-panel')!==null,quick:document.querySelector('#quick-import-panel').closest('#game-integrations-panel')!==null})"), { accuracy: false, lyrics: false, group: true, quick: true });
      await guidance(language, language === 'fr' ? /Catalogue → Intégrations Clone Hero/ : /Catalogue → Clone Hero integrations/);
    } assert.equal(connections, 0); await settingsUnchanged();
  });
  await check('Malformed and stale integration commands cannot connect or change either session option', async () => {
    for (const payload of [null, {}, { revision: flags().revision, accuracy: 'true', lyrics: false }, { revision: flags().revision, accuracy: true, lyrics: false, gamePath: 'PRIVATE' }, { revision: -1, accuracy: true, lyrics: false }, { revision: flags().revision + 100, accuracy: true, lyrics: false }]) assert.equal((await command('gameWidgets.configure', payload)).ok, false);
    assert.equal(connections, 0); assert.equal(flags().enabled, false); await settingsUnchanged();
  });
  await check('Accuracy opt-in uses actual accepted pipe frames and exact timing statistics without enabling lyrics', async () => {
    await configure(true, false); await until(() => flags().connected, 'owned provider connected'); assert.equal(connections, 1); state('playing', 1); [-10, 0, 10].forEach(offsetMs => send('hit', { offsetMs }));
    await until(() => host.snapshot().state.performance?.timing?.sampleCount === 3, 'three accepted judgments'); const value = host.snapshot().state.performance.timing;
    assert.equal(value.meanOffsetMs, 0); assert.equal(value.lastOffsetMs, 10); assert(Math.abs(value.meanAbsoluteOffsetMs - 20 / 3) < 1e-10); assert(Math.abs(value.standardDeviationMs - Math.sqrt(200 / 3)) < 1e-10); assert.equal(value.withinWindowPercent, 100); assert.equal(host.snapshot().state.lyrics, null);
    await until(async () => (await widgetIds()).length === 7, 'only Accuracy added'); assert(!(await widgetIds()).includes('gameplay-combo')); await settingsUnchanged();
  });
  await check('Opting out clears readings and disconnects immediately while retaining every historical widget setting', async () => {
    await configure(false, false); await until(() => peer.destroyed && !flags().connected, 'provider disconnected on opt-out'); assert.equal(host.snapshot().state.performance, null); assert.equal(host.snapshot().state.lyrics, null); await until(async () => (await widgetIds()).length === 6, 'ordinary song controls restored'); await settingsUnchanged();
  });
  await host.library.selectRoot(songs); await host.library.requestScan('full'); await until(() => host.library.status().status === 'ready', 'owned chart scan');
  await check('Lyrics-only opt-in resolves the owned chart and exposes the current phrase without Accuracy', async () => {
    await configure(false, true); await until(() => flags().connected, 'lyrics provider connected'); state('paused', 1); await until(() => host.snapshot().state.lyrics?.current === 'Synthetic marker one', 'synchronized chart words');
    const performance = host.snapshot().state.performance;
    assert.equal(performance.connected, true); assert.equal(performance.capabilities.hitTiming, false); assert.equal(performance.capabilities.clock, true); assert.equal(performance.hasChartIdentity, false); assert.deepEqual(performance.history, []);
    assert.deepEqual(performance.timing, { lastOffsetMs: null, meanOffsetMs: null, meanAbsoluteOffsetMs: null, standardDeviationMs: null, withinWindowPercent: null, windowMs: 20, sampleCount: 0, coverage: 'incomplete' });
    assert(Object.values(performance.active.stats).every(value => value === null)); assert(Object.values(performance.comparison).every(value => value === null)); assert(Object.values(performance.session).every(value => value === 0));
    assert.deepEqual(performance.active.metadata, metadata); assert.deepEqual(performance.active.clock, { positionSeconds: 1, durationSeconds: 12, speed: 1 });
    await until(async () => (await widgetIds()).includes('song-lyrics'), 'lyrics settings offered'); assert(!(await widgetIds()).includes('gameplay-accuracy')); await until(() => evaluate(`document.querySelector(${JSON.stringify(lyricNode)})?.textContent===${JSON.stringify(firstLyricWithNext)}`), 'actual game preview phrase'); await settingsUnchanged();
    for (const language of ['fr', 'en']) await guidance(language, language === 'fr' ? /disponibles dans le widget Paroles synchronisées/ : /available in the Synchronized lyrics widget/);
    send('attemptEnd', { completed: true, state: { phase: 'results', metadata } }); await until(() => host.snapshot().state.performance?.phase === 'results', 'accepted complete attempt in public lyrics session'); assert.deepEqual(host.snapshot().state.performance.history, []); await noPublicRecords(); attemptId = 'owned-second-attempt'; state('paused', 1); await until(() => host.snapshot().state.performance?.phase === 'paused' && host.snapshot().state.lyrics?.current === 'Synthetic marker one', 'new public attempt restores only current words');
  });
  await check('Lyrics follow pause, native speed, backwards seek and gaps and reject a speedless clock', async () => {
    state('paused', 7, .75); await until(() => host.snapshot().state.lyrics?.current === 'Next marker', 'forward seek'); state('paused', 1, 1.5); await until(() => host.snapshot().state.lyrics?.current === 'Synthetic marker one', 'backward seek');
    state('playing', 4.5, .75); await until(() => host.snapshot().state.lyrics === null, 'instrumental gap'); state('paused', 1, null); await until(() => host.snapshot().visuals.clockReady === false, 'missing native speed rejected'); assert.equal(host.snapshot().state.lyrics, null); state('paused', 1, 1); await until(() => host.snapshot().state.lyrics?.current === 'Synthetic marker one', 'known clock restored');
  });
  await check('Both independent choices share one active provider and only Accuracy and Lyrics join metadata controls', async () => {
    const before = connections; await configure(true, true); assert.equal(connections, before); state('playing', 1); send('hit', { offsetMs: 4 }); await until(() => host.snapshot().state.performance?.timing?.sampleCount > 0 && host.snapshot().state.lyrics?.current === 'Synthetic marker one', 'both feeds available'); await until(async () => (await widgetIds()).length === 8, 'two optional controls offered');
    assert.deepEqual((await widgetIds()).filter(id => id.startsWith('gameplay-') || id.startsWith('session-')), ['gameplay-accuracy']); await settingsUnchanged();
  });
  await check('Authenticated OBS and Game render authored lyrics; applying letter wave reaches the active Game overlay', async () => {
    state('paused', 1); assert.equal((await command('stream.enabled', { enabled: true })).ok, true);
    obs = new BrowserWindow({ show: false, width: 1280, height: 720, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } }); await obs.loadURL(host.snapshot().stream.url);
    await until(() => evaluate(`document.querySelector(${JSON.stringify(obsLyric)})?.textContent===${JSON.stringify(firstLyricWithNext)}`, obs.webContents), 'OBS synchronized phrase'); await until(() => evaluate("!!document.querySelector('[data-widget-id=\"gameplay-accuracy\"]')", obs.webContents), 'OBS actual timing widget');
    assert.deepEqual(await evaluate(lyricPaint(obsLyric), obs.webContents), expectedLyricPaint);
    assert.deepEqual(await evaluate(`(() => {
      const title = document.querySelector('[data-widget-id="song-title"] .companion-widget-text');
      return [title.textContent, getComputedStyle(title.querySelector('.companion-widget-segment')).color];
    })()`, obs.webContents), ['Synthetic chart', 'rgb(136, 34, 255)']);
    const metadataPaint = `['song-artist', 'song-charter'].map(id => {
      const widget = document.querySelector('[data-widget-id="' + id + '"] .companion-widget-segment');
      return widget ? [widget.textContent, getComputedStyle(widget).color] : null;
    })`;
    const localPaint = [['Fixture', 'rgb(18, 58, 188)'], ['Fixture', 'rgb(254, 64, 18)']];
    await until(async () => JSON.stringify(await evaluate(metadataPaint, obs.webContents)) === JSON.stringify(localPaint), 'OBS recovers original colors from scanned song.ini');
    await host.setOverlay(true);
    const actualOverlay = host.getOverlay().webContents;
    const overlayPaint = lyricPaint('#game-overlay ' + obsLyric);
    await until(async () => JSON.stringify(await evaluate(overlayPaint, actualOverlay)) === JSON.stringify(expectedLyricPaint), 'authored color and phase cue in game overlay');
    await verifyLyricAutoFit([
      { name: 'OBS', selector: obsLyric, target: obs.webContents },
      { name: 'Game overlay', selector: '#game-overlay ' + obsLyric, target: actualOverlay },
    ]);

    await evaluate(`(() => {
      const animate = Element.prototype.animate, matchMedia = window.matchMedia.bind(window);
      window.matchMedia = query => query === '(prefers-reduced-motion: reduce)' ? { matches: false } : matchMedia(query);
      window.fixtureLyricWaves = [];
      Element.prototype.animate = function(frames, options) {
        if (options?.id === 'widget-letter-wave' && this.closest('[data-widget-id="song-lyrics"]')) window.fixtureLyricWaves.push(this.textContent);
        return animate.call(this, frames, options);
      };
    })()`, actualOverlay);
    const lyricStyle = settingsDocument.widgets.find(widget => widget.id === 'song-lyrics').style;
    const waveStarts = () => evaluate("window.fixtureLyricWaves.join('')", actualOverlay);
    assert.equal((await command('widget.appearance', { revision: host.snapshot().editor.revision, id: 'song-lyrics', style: { ...lyricStyle, entranceAnimation: 'letter-wave' } })).ok, true);
    await until(async () => (await waveStarts()) === 'Syntheticmarkerone', 'applying letter wave animates the current game phrase');
    state('paused', .3);
    await until(() => evaluate(`Array.from(document.querySelectorAll('#game-overlay [data-widget-id="song-lyrics"] [data-lyric-state="active"]'), node => node.textContent).join('') === 'thetic'`, actualOverlay), 'game lyric switches syllable');
    assert.equal(await waveStarts(), 'Syntheticmarkerone', 'a syllable change preserves the game animation');
    state('paused', 7);
    await until(async () => (await waveStarts()) === 'SyntheticmarkeroneNextmarker', 'game overlay animates the next phrase');
    assert.equal((await command('editor.undo', null)).ok, true);
    state('paused', 1);
    await evaluate(`(() => {
      const matchMedia = window.matchMedia.bind(window);
      window.matchMedia = query => query === '(prefers-reduced-motion: reduce)' ? { matches: false } : matchMedia(query);
    })()`, obs.webContents);
    assert.equal((await command('widget.appearance', { revision: host.snapshot().editor.revision, id: 'song-lyrics', style: {
      ...lyricStyle, entranceAnimation: 'sway', animationLoop: true, animationSpeed: 2,
    } })).ok, true);
    const textLoop = `document.querySelector(${JSON.stringify(obsLyric)})?.getAnimations().find(effect => effect.id === 'widget-text-loop')`;
    const timedLoop = `(() => {
      const timing = (${textLoop})?.effect.getTiming();
      return timing?.duration === 750 && timing.iterations === Infinity;
    })()`;
    await until(() => evaluate(timedLoop, actualOverlay), 'Game overlay applies continuous motion at double speed');
    await until(() => evaluate(timedLoop, obs.webContents), 'OBS applies continuous motion at double speed');
    await evaluate(`window.fixtureTextLoop = ${textLoop}; true;`, obs.webContents);
    state('paused', .3);
    await until(() => evaluate(`document.querySelector(${JSON.stringify(obsLyric)}).querySelector('[data-lyric-state=active]')?.textContent === 'thetic'`, obs.webContents), 'OBS receives the next active syllable');
    assert.equal(await evaluate(`window.fixtureTextLoop === (${textLoop})`, obs.webContents), true);
    assert.equal((await command('editor.undo', null)).ok, true);
    state('paused', 1);
    await host.setOverlay(false);
    await until(() => evaluate(albumLoaded('#game-preview ')), 'game artwork from scanned chart');
    await until(() => evaluate(albumLoaded(''), obs.webContents), 'OBS authenticated artwork from scanned chart');
    const artworkStyle = settingsDocument.widgets.find(widget => widget.type === 'song.artwork').style;
    assert.equal((await command('widget.appearance', { revision: host.snapshot().editor.revision, id: 'song-artwork',
      style: { ...artworkStyle, backgroundColor: '#11223380', borderColor: '#fedcba40' },
    })).ok, true);
    await until(() => evaluate(`(() => {
      const artwork = document.querySelector('[data-widget-id="song-artwork"]');
      const frame = artwork && getComputedStyle(artwork);
      const rgba = (value, red, green, blue, alpha) => {
        if (!value.startsWith('rgba(')) return false;
        const [r,g,b,a] = value.slice(5,-1).split(',').map(Number);
        return r === red && g === green && b === blue && Math.abs(a - alpha) < 0.005;
      };
      return !!frame && rgba(frame.backgroundColor, 17, 34, 51, 0.5) && rgba(frame.outlineColor, 254, 220, 186, 0.25);
    })()`, obs.webContents), 'OBS renders artwork background and border with independent alpha');
    assert.equal((await command('editor.undo', null)).ok, true);
    await host.saveSettings();
    assert.equal(await evaluate('typeof window.ChartsHubCompanion', obs.webContents), 'undefined'); projectedState(await obsState(), ['gameplay-accuracy', 'song-lyrics']);
    await configure(true, false); await until(() => evaluate(`!document.querySelector(${JSON.stringify(obsLyric)})`, obs.webContents), 'OBS lyrics removed on opt-out'); assert(flags().accuracy && !flags().lyrics); assert.equal(host.snapshot().state.lyrics, null); projectedState(await obsState(), ['gameplay-accuracy']);
    await configure(false, false); projectedState(await obsState(), []); await configure(true, false); await until(() => flags().connected, 'Accuracy provider restored for sender checks'); await settingsUnchanged();
  });
  await check('The standalone TikTok copy action enables lyrics and the local server and renders synchronized syllables', async () => {
    assert.equal((await command('stream.enabled', { enabled: false })).ok, true);
    assert.equal(host.snapshot().stream.enabled, false);
    assert.equal(flags().lyrics, false);
    state('menu');
    await until(() => host.snapshot().state.gameplay.state === 'menu', 'no song playing before copying the link');
    const copyTikTokLink = async kind => {
      copiedLink = null;
      await evaluate(`(() => {
        const select = document.querySelector('#stream-tiktok-link-kind');
        select.value = ${JSON.stringify(kind)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
      })()`);
      await until(() => evaluate("!document.querySelector('#stream-copy-tiktok-link').disabled"), 'TikTok link available for ' + kind);
      await evaluate("document.querySelector('#stream-copy-tiktok-link').click()");
      await until(() => copiedLink !== null, 'actual TikTok button writes the URL for ' + kind);
      const destination = new URL(copiedLink);
      assert.equal(destination.hash, '#tiktok.studio');
      destination.searchParams.set('winName', 'fixture-window');
      return destination;
    };
    const link = await copyTikTokLink('lyrics');
    await until(() => host.snapshot().stream.enabled && flags().accuracy && flags().lyrics, 'copy started the stream and enabled lyrics alongside Accuracy');
    assert.equal(link.pathname, '/lyrics');
    const source = new BrowserWindow({ show: false, width: 800, height: 450, transparent: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
    source.webContents.on('console-message', (_event, detail) => { if (detail.level === 'error') errors.push(detail.message); });
    const browser = code => evaluate(code, source.webContents);
    const words = () => browser(`document.querySelector(${JSON.stringify(obsLyric)})?.textContent ?? null`);
    try {
      await source.loadURL(link.href);
      await until(() => browser("document.querySelector('#stream-overlay[data-source=lyrics] .stream-overlay-canvas') !== null"), 'standalone browser initialized');
      assert.equal(await words(), null);
      state('paused', 1);
      await until(async () => (await words()) === firstLyricWithNext, 'standalone current and next phrases');
      assert.deepEqual(await browser(lyricPaint(obsLyric)), expectedLyricPaint);
      const uncoloredSyllable = await browser(`[...document.querySelectorAll('[data-lyric-state=active]')]
        .find(node => node.textContent.trim() === 'one')?.style.color`);
      assert.equal(uncoloredSyllable, 'rgb(255, 140, 26)', 'a timed syllable without an authored color uses orange independently of the theme');
      const visible = await browser(`(() => {
        const nodes = [...document.querySelectorAll('[data-widget-id]')];
        const rect = nodes[0].getBoundingClientRect();
        const active = nodes[0].querySelector('[data-lyric-state=active]');
        return {
          ids: nodes.map(node => node.dataset.widgetId),
          transparent: getComputedStyle(document.body).backgroundColor === 'rgba(0, 0, 0, 0)',
          centered: Math.abs(rect.left + rect.width / 2 - innerWidth / 2) < 1,
          highlighted: !!active && !!active.style.color
        };
      })()`);
      assert.deepEqual(visible, { ids: ['song-lyrics'], transparent: true, centered: true, highlighted: true });
      state('paused', .1);
      const firstSyllable = [
        ['Syn', 'active', 'rgb(225, 56, 33)', 'underline'],
        ['thetic', 'pending', 'rgb(255, 255, 255)', 'none'],
        ['marker', 'pending', 'rgb(255, 255, 255)', 'none'],
      ];
      await until(async () => JSON.stringify(await browser(lyricPaint(obsLyric))) === JSON.stringify(firstSyllable), 'line starts under the first syllable within the word');
      state('paused', .3);
      const shifted = [
        expectedLyricPaint[0], ['thetic', 'active', 'rgb(225, 56, 33)', 'underline'],
        ['marker', 'pending', 'rgb(255, 255, 255)', 'none'],
      ];
      await until(async () => JSON.stringify(await browser(lyricPaint(obsLyric))) === JSON.stringify(shifted), 'standalone active cue advances within the same authored line');
      assert.equal(await words(), firstLyricWithNext);
      const syncOffset = value => evaluate(`(() => {
        const input = document.querySelector('input[data-lyrics-sync-offset="song-lyrics"]');
        input.value = String(${value});
        input.dispatchEvent(new Event('change', { bubbles: true }));
        return Number(input.value);
      })()`);
      const painted = (expected, selector = obsLyric, target = source.webContents) => async () =>
        JSON.stringify(await evaluate(lyricPaint(selector), target)) === JSON.stringify(expected);
      assert.equal(await syncOffset(200), 200);
      await until(painted(firstSyllable), 'positive offset delays the TikTok cue');
      await until(painted(firstSyllable, obsLyric, obs.webContents), 'combined OBS receives the delayed cue');
      await until(painted(firstSyllable, lyricNode, contents), 'game preview receives the delayed cue');
      await host.saveSettings();
      const persisted = JSON.parse(await fs.readFile(settingsFile, 'utf8'));
      assert.equal(persisted.widgets.find(widget => widget.type === 'song.lyrics').config.syncOffsetMs, 200);
      assert.equal(await syncOffset(-250), -250);
      await until(painted(expectedLyricPaint), 'negative offset advances the TikTok cue');
      for (let i = 0; i < 2; i++) assert.equal((await command('editor.undo', null)).ok, true);
      await until(painted(shifted), 'undo restores the original timing');
      const indicator = value => evaluate(`(() => {
        const select = document.querySelector(${JSON.stringify(progressSelect)});
        select.value = ${JSON.stringify(value)};
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return select.value;
      })()`);
      const ball = `!!document.querySelector('[data-widget-id="song-lyrics"] [data-lyric-progress-ball]')`;
      assert.equal(await indicator('ball'), 'ball');
      await until(() => browser(ball), 'standalone shows ball selected from lyrics settings');
      const ballAnchor = `document.querySelector('[data-lyric-progress-ball]')?.parentElement.textContent`;
      assert.equal(await browser(ballAnchor), 't', 'ball starts near the center of thetic');
      state('paused', .1);
      await until(async () => await browser(ballAnchor) === 'y', 'ball follows a backwards seek to Syn in the same word');
      state('paused', .3);
      await until(async () => await browser(ballAnchor) === 't', 'ball advances to thetic within the same word');
      await until(() => browser(`(() => {
        const ball = document.querySelector('[data-lyric-progress-ball]');
        if (!ball) return false;
        const marker = ball.getBoundingClientRect(), letter = ball.parentElement.getBoundingClientRect();
        return marker.width > 0 && marker.top + marker.height / 2 >= letter.bottom
          && Math.abs(marker.left + marker.width / 2 - letter.left - letter.width / 2) < 2;
      })()`), 'centered ball settles below the active syllable at a scaled browser size');
      await until(() => evaluate(ball, obs.webContents), 'combined OBS link receives ball setting');
      await until(() => evaluate(`document.querySelector('#game-preview [data-lyric-progress-ball]') !== null`), 'game preview receives ball setting');
      assert.equal(await browser(`document.querySelector(${JSON.stringify(obsLyric)}).textContent`), firstLyricWithNext);
      const stillColored = `[...document.querySelectorAll('[data-lyric-state=active]')].some(node =>
        getComputedStyle(node).color === 'rgb(225, 56, 33)' && getComputedStyle(node).textDecorationLine === 'none')`;
      assert.equal(await indicator('none'), 'none');
      await until(async () => !(await browser(ball)) && await browser(stillColored), 'no indicator retains active lyric color');
      assert.equal(host.snapshot().state.widgets.instances.find(widget => widget.type === 'song.lyrics').config.progressIndicator, 'none');
      for (let i = 0; i < 2; i++) assert.equal((await command('editor.undo', null)).ok, true);
      await host.saveSettings();
      state('paused', 7);
      await until(async () => (await words()) === secondLyricWithNext, 'standalone time seek');
      state('paused', 4.5);
      await until(async () => (await words()) === null, 'standalone instrumental gap');
      state('paused', 1);
      await until(async () => (await words()) === firstLyricWithNext, 'standalone current phrase restored');
      await verifyLyricAutoFit([{ name: 'TikTok browser source', selector: obsLyric, target: source.webContents }]);
      await configure(true, false);
      await until(async () => (await words()) === null, 'standalone opt-out');
      await configure(false, true);
      state('paused', 1);
      const ids = () => browser("[...document.querySelectorAll('[data-widget-id]')].map(node => node.dataset.widgetId)");
      const disabled = await command('widget.enabled', { revision: host.snapshot().editor.revision, id: 'song-instrument', enabled: false });
      assert.equal(disabled.ok, true);
      const visibility = async (kind, on) => assert.equal((await command('widget.visibility', {
        revision: host.snapshot().editor.revision, id: 'song-' + kind, game: on, stream: on,
      })).ok, true);
      for (const kind of ['charter', 'artwork']) await visibility(kind, false);
      for (const kind of ['title', 'artist', 'charter', 'instrument', 'difficulty', 'artwork', 'accuracy']) {
        const destination = await copyTikTokLink(kind);
        assert.equal(destination.pathname, '/widget/' + kind);
        await source.loadURL(destination.href);
        if (kind === 'accuracy') {
          assert.equal(flags().accuracy, true, 'copy activates the Accuracy connector');
          state('playing', 1);
          send('hit', { offsetMs: 5 });
        }
        const widgetId = kind === 'accuracy' ? 'gameplay-accuracy' : 'song-' + kind;
        await until(async () => (await ids()).join() === widgetId, 'individual source renders only ' + widgetId);
        assert.equal(await browser("getComputedStyle(document.body).backgroundColor"), 'rgba(0, 0, 0, 0)');
        if (kind === 'charter') assert.equal(await browser("getComputedStyle(document.querySelector('.companion-widget-segment')).color"), 'rgb(254, 64, 18)');
        if (kind === 'artwork') await until(() => browser(albumLoaded('')), 'TikTok standalone album image');
      }
      for (const kind of ['charter', 'artwork']) await visibility(kind, true);
      await configure(true, false);
      assert.equal(host.snapshot().state.widgets.instances.find(widget => widget.id === 'song-instrument').enabled, true);
      await host.saveSettings();
      await settingsUnchanged();
    } finally { source.destroy(); }
  });
  await check('Foreign and read-only overlay senders cannot activate or configure game integrations', async () => {
    const probe = path.join(directory, 'probe.cjs'); await fs.writeFile(probe, "const{contextBridge,ipcRenderer}=require('electron');contextBridge.exposeInMainWorld('FixtureProbe',{read:()=>ipcRenderer.invoke('companion:snapshot'),configure:p=>ipcRenderer.invoke('companion:command','gameWidgets.configure',p)});", { flag: 'wx' });
    foreign = new BrowserWindow({ show: false, webPreferences: { session: contents.session, preload: probe, contextIsolation: true, nodeIntegration: false, sandbox: true } }); await foreign.loadURL('about:blank'); const before = flags().revision;
    assert.equal(await evaluate('window.FixtureProbe.read()', foreign.webContents), null); assert.equal((await evaluate(`window.FixtureProbe.configure(${JSON.stringify({ revision: before, accuracy: false, lyrics: true })})`, foreign.webContents)).ok, false); assert.equal(flags().revision, before); foreign.destroy(); foreign = null;
    await host.setOverlay(true); const overlay = host.getOverlay(); assert(overlay); assert.equal(overlay.isVisible(), false); const readOnly = await evaluate('window.ChartsHubCompanion.getSnapshot()', overlay.webContents); assert.equal(readOnly.gameWidgets, undefined); assert.equal(readOnly.gameModPreflight, undefined); projectedState(readOnly.state, ['gameplay-accuracy']); assert.equal((await command('gameWidgets.configure', { revision: before, accuracy: false, lyrics: true }, overlay.webContents)).ok, false); assert.equal(flags().revision, before); await host.setOverlay(false);
  });
  await check('Menu, provider loss and an unvalidated build cannot expose measurements or calibration and installation capabilities', async () => {
    state('menu'); await until(() => host.snapshot().state.performance?.phase === 'menu', 'native menu phase'); await until(() => evaluate("!document.querySelector('[data-widget-id=\"gameplay-accuracy\"]')", obs.webContents), 'OBS timing hidden outside chart');
    peer.destroy(); await until(() => !flags().connected && !host.snapshot().state.performance?.connected && (host.snapshot().state.performance?.timing?.sampleCount ?? 0) === 0, 'provider loss revokes timing');
    await configure(false, false); await fs.writeFile(path.join(connection, 'connection.json'), JSON.stringify({ ...descriptor, game: { ...game, gameAssemblySha256: 'f'.repeat(64) } })); const before = connections;
    await configure(true, false); await until(() => flags().status === 'unsupported', 'unvalidated fingerprint rejected'); assert.equal(flags().reason, 'UNVALIDATED_GAME_BUILD'); assert.equal(connections, before, 'No transport may open for an unvalidated game fingerprint'); assert.equal(host.snapshot().state.performance?.timing?.sampleCount ?? 0, 0);
    for (const [name, payload] of [['telemetry.hardwareRefresh', {}], ['telemetry.connectorChoose', {}], ['telemetry.connectorPrepare', { hideConsole: true }], ['telemetry.connectorInstall', { planId: randomUUID(), confirmation: true }], ['telemetry.calibrationStart', { stage: 'audio', settingMs: 0, source: 'gameplay' }], ['telemetry.calibrationFinish', {}], ['telemetry.guide', {}]]) assert.equal((await command(name, payload)).ok, false, name);
    assert.equal(await evaluate("document.querySelector('#calibration-panel').hidden&&document.querySelector('#calibration-controls').childElementCount===0"), true); await settingsUnchanged();
  });
  await check('A fresh Host restores the explicitly saved choices and link, and unchecking survives the next restart', async () => {
    await configure(true, true);
    assert.equal((await command('overlay.enabled', { enabled: true })).ok, true);
    const previousLyricsUrl = host.snapshot().stream.lyricsUrl;
    assert(previousLyricsUrl);
    host.setMaintenanceLocked(true); for (const key of ['accuracy', 'lyrics', 'enabled', 'connected']) assert.equal(flags()[key], false, key); assert.equal((await command('gameWidgets.configure', { revision: flags().revision, accuracy: true, lyrics: true })).ok, false); host.setMaintenanceLocked(false);
    if (obs && !obs.isDestroyed()) { obs.destroy(); obs = null; }
    await host.dispose();
    await fs.writeFile(path.join(connection, 'connection.json'), JSON.stringify(descriptor));
    await createHost();
    await until(() => flags().accuracy && flags().lyrics && flags().connected && host.snapshot().overlayEnabled && host.snapshot().stream.enabled, 'saved checkboxes restored on reopen');
    assert.equal(host.snapshot().stream.lyricsUrl, previousLyricsUrl);
    state('paused', 1);
    await until(() => host.snapshot().state.lyrics?.current === 'Synthetic marker one', 'lyrics available after reopening');
    await configure(false, false);
    assert.equal((await command('stream.enabled', { enabled: false })).ok, true);
    assert.equal((await command('overlay.enabled', { enabled: false })).ok, true);
    await host.dispose();
    const before = connections;
    await createHost();
    await delay(100);
    assert.equal(connections, before);
    for (const key of ['accuracy', 'lyrics', 'enabled', 'connected']) assert.equal(flags()[key], false, key);
    assert.equal(host.snapshot().stream.enabled, false);
    assert.equal(host.snapshot().overlayEnabled, false);
    assert.equal(host.snapshot().state.performance, null); assert.equal(host.snapshot().state.lyrics, null);
    assert.deepEqual(errors, []); assert.deepEqual(externalRequests, []); assert.deepEqual(forbiddenCalls, { hardware: 0, setup: 0, capture: 0, external: 0, dialog: 0, download: 0 }); await settingsUnchanged();
  });
  assert.equal(checks.length, 13); await finish();
}).catch(error => void finish(error));
