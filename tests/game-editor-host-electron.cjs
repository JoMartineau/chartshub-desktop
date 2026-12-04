'use strict';
const { app, BrowserWindow, dialog } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { registerFixtureMaintenance } = require('./workspace-input.cjs');
const archive = process.argv.find(value => value.startsWith('--fixture-asar='))?.slice('--fixture-asar='.length);
if (archive && (!path.isAbsolute(archive) || !archive.endsWith('.asar') || !require('original-fs').statSync(archive).isFile())) throw Error('Explicit installed ASAR archive required');
const applicationRoot = archive ? path.resolve(archive) : path.resolve(__dirname, '..');
const { createCompanionHost, registerCompanionScheme } = require(path.join(applicationRoot, 'companion', 'host.cjs'));
const applicationVersion = JSON.parse(fs.readFileSync(path.join(applicationRoot, 'package.json'), 'utf8')).version;
const capturePages = !process.argv.includes('--fixture-no-captures');

const output = process.argv.find(value => value.startsWith('--fixture-output='))?.slice('--fixture-output='.length);
if (!output) throw Error('Explicit disposable output required');
const directory = path.join(path.resolve(output), 'game-editor-host-' + randomUUID());
fs.mkdirSync(directory, { recursive: true });
app.setPath('userData', path.join(directory, 'profile'));
app.setPath('sessionData', path.join(directory, 'session'));
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
registerCompanionScheme();
const disposeMaintenance = registerFixtureMaintenance();
let dialogCount = 0;
dialog.showOpenDialog = async () => { dialogCount++; return { canceled: true, filePaths: [] }; };
const external = [], errors = [];
app.on('session-created', session => session.webRequest.onBeforeRequest((request, done) => {
  const blocked = /^(https?|wss?):/i.test(request.url);
  if (blocked) external.push(request.url);
  done({ cancel: blocked });
}));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
  for (let attempt = 0; attempt < 200; attempt++) { if (await check()) return; await wait(25); }
  throw Error('Timed out waiting for ' + label);
}
const watchdog = setTimeout(() => { console.error('Game editor host fixture timeout'); app.exit(1); }, 60000);

app.whenReady().then(async () => {
  let host, owner, contents, exitCode = 1;
  try {
    owner = new BrowserWindow({ width: 1500, height: 1080, show: false });
    host = await createCompanionHost({ dataDirectory: path.join(directory, 'companion'),
      cloneHeroCandidates: [], cloneHeroProcessProbe: async () => ({ running: false, sessions: [] }),
      catalogueClient: { async load() { return { items: [], revision: 'game-editor-fixture', demo: false }; } },
      embedded: { ownerWindow: owner,
        attachView(view) {
          owner.contentView.addChildView(view);
          contents = view.webContents;
          contents.setBackgroundThrottling(false);
          const size = owner.getContentSize();
          view.setBounds({ x: 0, y: 0, width: size[0], height: size[1] });
          contents.on('console-message', (_event, details) => { if (details.level === 'error') errors.push(details.message); });
          owner.on('resize', () => { const next = owner.getContentSize(); view.setBounds({ x: 0, y: 0, width: next[0], height: next[1] }); });
        }, activate() {}
      }
    });
    await host.open();
    owner.setPosition(-20000, -20000);
    owner.showInactive();
    const evaluate = code => contents.executeJavaScript(code);
    await until(() => evaluate('Boolean(document.querySelector("[data-companion-workspace=game-editor]") && document.getElementById("game-editor-profile"))'), 'real workspace editor mount');
    const sourceHashes = {};
    for (const asset of ['game-editor-controls.js', 'game-editor.css']) {
      const expected = fs.readFileSync(path.join(applicationRoot, 'companion', 'ui', asset), 'utf8');
      const received = await evaluate('fetch(' + JSON.stringify('./' + asset) + ').then(response=>{if(!response.ok)throw Error("Editor asset unavailable");return response.text()})');
      const hash = text => createHash('sha256').update(text).digest('hex');
      assert.equal(hash(received), hash(expected), 'workspace loaded the selected application asset: ' + asset);
      sourceHashes[asset] = hash(received);
    }
    await evaluate('document.querySelector("[data-companion-workspace=game-editor]").click()');
    await until(() => evaluate('document.getElementById("game-editor-panel").getBoundingClientRect().height>0'), 'real editor visible');
    assert.equal(await evaluate('document.getElementById("game-editor-apply").disabled'), true);
    assert.equal(await evaluate('document.querySelector("#game-editor-panel canvas,#game-editor-panel video")'), null, 'the editor has no duplicate game renderer');
    assert.equal(await evaluate('document.getElementById("game-editor-launch-game").disabled'), true, 'launch requires a selected game location');
    assert.equal(await evaluate('document.getElementById("game-editor-preset")'), null, 'the starting themes picker is removed');
    const editorIdle = () => evaluate('!document.getElementById("game-editor-profile").disabled');
    await evaluate('document.querySelector("#game-editor-panel [data-element=note]").click()');
    await until(() => host.snapshot().gameEditor?.selectedElement === 'note', 'real host selection');
    await until(editorIdle, 'note selection finished');
    assert.equal(await evaluate('document.querySelector("#game-editor-panel [data-property=fontSize]").disabled'), true, 'note fonts unavailable in preview or disconnected game');
    assert.equal(await evaluate('document.querySelector("#game-editor-panel [data-property=shape]")'), null, 'note shape control is removed');
    await evaluate('document.querySelector("#game-editor-panel [data-element=hud]").click()');
    await until(() => host.snapshot().gameEditor?.selectedElement === 'hud', 'real host HUD selection');
    await until(editorIdle, 'selection finished');
    assert.equal(await evaluate('document.querySelector("#game-editor-panel [data-property=color]").disabled'), true, 'disconnected game cannot claim live color support');
    await evaluate('document.querySelector("#game-editor-panel [data-element=logo]").click()');
    await until(() => host.snapshot().gameEditor?.selectedElement === 'logo', 'logo has its own host selection');
    await until(editorIdle, 'logo selection finished');
    assert.equal(await evaluate('document.querySelector("#game-editor-panel [data-property=color]").disabled'), true, 'logo color requires its own native capability');
    await evaluate('document.querySelector("#game-editor-panel [data-element=section]").click()');
    await until(() => host.snapshot().gameEditor?.selectedElement === 'section', 'section headings have their own host selection');
    await until(editorIdle, 'section selection finished');
    assert.equal(await evaluate('document.querySelector("#game-editor-panel [data-property=scale]").disabled'), true, 'section headings do not promise unsupported geometry');
    const edited = await evaluate(`window.ChartsHubCompanion.command('gameEditor.updateElement', {
      element: 'menu', patch: { color: '#13579b' }
    })`);
    assert.equal(edited.ok, true);
    await until(() => host.snapshot().gameEditor?.draft.elements.menu.color === '#13579b', 'manual menu color reaches the real host');
    await until(editorIdle, 'manual change finished');
    await evaluate('document.querySelectorAll("#game-editor-panel .ge-toolbar button")[0].click()');
    await until(() => host.snapshot().gameEditor?.draft.elements.menu.color === '#ffffff', 'undo manual change through the real host');
    await until(editorIdle, 'undo finished');
    await evaluate('document.querySelectorAll("#game-editor-panel .ge-toolbar button")[1].click()');
    await until(() => host.snapshot().gameEditor?.draft.elements.menu.color === '#13579b', 'redo manual change through the real host');
    await until(editorIdle, 'redo finished');
    await evaluate('document.getElementById("game-editor-profile-name").value="Fixture profile";document.querySelector("#game-editor-panel .ge-profile-actions .primary").click()');
    await until(() => host.snapshot().gameEditor?.profiles.length === 1, 'profile can be saved while the game is closed');
    await until(editorIdle, 'save finished');
    await evaluate('document.querySelectorAll("#game-editor-panel .ge-toolbar button")[2].click()');
    await until(() => dialogCount === 1, 'import opens the native dialog route');
    await wait(100);
    assert.equal(await evaluate('document.querySelector("#game-editor-panel .ge-feedback").hidden'), true, 'canceling import produces no error');
    assert.equal(await evaluate('Boolean(document.querySelector("[role=alert]:not([hidden])"))'), false, 'canceling import produces no global alert');
    if (capturePages) fs.writeFileSync(path.join(directory, 'editor-host-desktop.png'), (await contents.capturePage()).toPNG());
    assert.equal(await evaluate('document.documentElement.scrollWidth>window.innerWidth'), false);
    owner.setSize(820, 1050);
    await wait(150);
    if (capturePages) fs.writeFileSync(path.join(directory, 'editor-host-compact.png'), (await contents.capturePage()).toPNG());
    assert.equal(await evaluate('document.documentElement.scrollWidth>window.innerWidth'), false);
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    const report = { success: true, directory, checks: 20, dialogCount, applicationRoot, applicationVersion, sourceHashes,
      pageCaptures: capturePages, duplicateRenderer: false };
    fs.writeFileSync(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
    exitCode = 0;
  } catch (error) { console.error(error.stack || error); }
  finally {
    clearTimeout(watchdog);
    await host?.dispose();
    if (owner && !owner.isDestroyed()) owner.destroy();
    disposeMaintenance();
    app.exit(exitCode);
  }
});
