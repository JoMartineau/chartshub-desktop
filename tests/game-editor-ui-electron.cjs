'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { createGameEditor } = require('../companion/game-editor-service.cjs');

const output = process.argv.find(value => value.startsWith('--fixture-output='))?.slice('--fixture-output='.length);
if (!output) throw Error('Explicit disposable output directory required');
const capturePages = !process.argv.includes('--fixture-no-captures');
const directory = path.join(path.resolve(output), 'game-editor-ui-' + randomUUID());
fs.mkdirSync(directory, { recursive: true });
app.setPath('userData', path.join(directory, 'profile'));
app.setPath('sessionData', path.join(directory, 'session'));
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});

const errors = [], panelToggles = [];
const native = { connected: false, capabilities: [] };
let appliedTheme;
const driver = {
  status: () => native,
  apply: async (theme, { revision }) => { appliedTheme = theme; native.visualActive = true; return { applied: true, revision, capabilities: native.capabilities }; },
  restore: async ({ revision }) => { native.visualActive = false; return { restored: true, revision }; },
  togglePanel: async () => { panelToggles.push(true); return { applied: true }; }
};
let window;
const snapshot = () => ({ language: 'fr', gameEditor: editor.snapshot() });
const editor = createGameEditor({
  dataDirectory: path.join(directory, 'editor'), driver,
  onChange() { if (window && !window.isDestroyed()) window.webContents.send('game-editor-fixture:update', snapshot()); }
});
const root = path.resolve(__dirname, '..');
const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<link rel="stylesheet" href="/companion/ui/companion.css"><link rel="stylesheet" href="/companion/ui/game-editor.css">
<style>body{margin:0;padding:18px;background:#0b1420}.game-editor{max-width:1500px;margin:auto}</style></head>
<body><main id="game-editor-panel" class="card"></main><script type="module">
import {GameEditorControls} from '/companion/ui/game-editor-controls.js';
window.fixtureFrames=0;const fixtureRaf=window.requestAnimationFrame.bind(window);
window.requestAnimationFrame=callback=>{window.fixtureFrames++;return fixtureRaf(callback)};
window.fixtureControls=new GameEditorControls({root:document.getElementById('game-editor-panel'),send:(command,payload)=>window.GameEditorFixture.send(command,payload)});
window.GameEditorFixture.subscribe(state=>window.fixtureControls.update(state));
window.fixtureControls.update(await window.GameEditorFixture.getState());
window.fixtureReady=true;
</script></body></html>`;
const server = http.createServer((request, response) => {
  if (request.url === '/') { response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end(html); return; }
  const url = new URL(request.url, 'http://127.0.0.1');
  if (!/^\/companion\/ui\/[a-z0-9.-]+\.(js|css)$/.test(url.pathname)) { response.writeHead(404).end(); return; }
  const filename = path.join(root, url.pathname.slice(1));
  try {
    response.setHeader('Content-Type', filename.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/css; charset=utf-8');
    response.end(fs.readFileSync(filename));
  } catch { response.writeHead(404).end(); }
});
ipcMain.handle('game-editor-fixture:state', () => snapshot());
ipcMain.handle('game-editor-fixture:command', (_event, name, payload) => editor.command(name, payload));
const timeout = setTimeout(() => { console.error('Game editor UI fixture timed out'); app.exit(1); }, 60000);
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

async function until(check, label) {
  for (let attempt = 0; attempt < 200; attempt++) { if (await check()) return; await delay(20); }
  throw Error('Timed out waiting for ' + label);
}

app.whenReady().then(async () => {
  let success = false;
  try {
    await editor.load();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    window = new BrowserWindow({ width: 1540, height: 1100, show: false,
      webPreferences: { preload: path.join(__dirname, 'game-editor-ui-preload.cjs'), contextIsolation: true, sandbox: true }
    });
    window.webContents.setBackgroundThrottling(false);
    window.webContents.on('console-message', (_event, details) => { if (details.level === 'error') errors.push(details.message); });
    await window.loadURL('http://127.0.0.1:' + port);
    window.setPosition(-20000, -20000);
    window.showInactive();
    const evaluate = script => window.webContents.executeJavaScript(script);
    const capture = async filename => {
      if (capturePages) fs.writeFileSync(path.join(directory, filename), (await window.webContents.capturePage()).toPNG());
    };
    await until(() => evaluate('window.fixtureReady === true'), 'editor startup');
    assert.equal(await evaluate('document.querySelector("#game-editor-panel canvas,#game-editor-panel video")'), null, 'the editor does not duplicate the game rendering');
    assert.equal(await evaluate('document.getElementById("game-editor-preview-mode")'), null, 'render mode controls are removed');
    assert.equal(await evaluate('document.getElementById("game-editor-preset")'), null, 'starting themes are unavailable');
    assert.equal(await evaluate('document.getElementById("game-editor-launch-game").disabled'), true, 'launch requires a selected game location');
    assert.equal(await evaluate('window.fixtureControls.elements.size'), 10, 'logo and section headings have their own categories');
    assert.equal(await evaluate('document.getElementById("game-editor-apply").disabled'), true);
    assert.equal(await evaluate('document.getElementById("game-editor-motion-preset")'), null, 'animation presets are removed');
    assert.equal(await evaluate('document.querySelector(".ge-event-grid,.ge-effect-sliders,[data-property=shape],[data-property=depth],[data-property=roundness]")'), null,
      'custom animation, effects, and shape controls are removed');
    assert.doesNotMatch(await evaluate('document.getElementById("game-editor-panel").textContent'), /Modèle des notes|Modèle visuel|Effet à la place de l’éclair/);
    await capture('editor-effects.png');
    native.connected = true;
    native.capabilities = ['elements.note.scale', 'elements.note.rotation', 'elements.hud.backgroundOpacity', 'elements.hud.opacity',
      'elements.hud.color', 'lightningColor',
      'starPowerColor', 'starPowerMeterColor', 'starPowerNoteColor', 'starPowerSustainColor', 'starPowerActiveColors',
      'hudLayout.score', 'hudLayout.combo.visible', 'hudLayout.stars.color', 'hudLayout.stars.progressColor',
      'hudLayout.starPowerMeter', 'hudLayout.songProgress',
      'highwayLines.strike', 'highwayLines.laneSeparators', 'highwayLines.measureMarkers.opacity'];
    const chooseLayoutTarget = (section, target) => evaluate(`(()=>{const target=document.getElementById('game-editor-${section}-target');target.value='${target}';target.dispatchEvent(new Event('change'))})()`);
    const layoutInput = key => `document.querySelector('[data-layout-path="${key}"]')`;
    const layoutReset = key => `document.querySelector('[data-layout-reset="${key}"]')`;
    const setLayout = async (key, value) => {
      const input = layoutInput(key);
      const property = typeof value === 'boolean' ? 'checked' : 'value';
      const parts = key.split('.');
      assert.equal(await evaluate(input + '.disabled'), false, key);
      await evaluate(input + '.' + property + '=' + JSON.stringify(value) + ';' + input + '.dispatchEvent(new Event("change"))');
      await until(() => editor.snapshot().draft[parts[0]][parts[1]][parts[2]] === value && evaluate('window.fixtureControls.pending === 0'), key + ' update');
    };
    await evaluate('window.GameEditorFixture.getState().then(state=>window.fixtureControls.update(state));window.fixtureControls.elements.get("hud").click()');
    await until(() => editor.snapshot().selectedElement === 'hud' && evaluate('window.fixtureControls.pending === 0'), 'HUD selection');
    assert.equal(await evaluate('document.querySelector("[data-layout-section=hudLayout]").hidden'), false);
    assert.equal(await evaluate('document.querySelector("[data-layout-section=highwayLines]").hidden'), true);
    assert.deepEqual(await evaluate('Array.from(document.getElementById("game-editor-hudLayout-target").options, option => option.value)'), ['score', 'combo', 'stars', 'starPowerMeter', 'songProgress']);
    for (const axis of ['x', 'y']) {
      const input = layoutInput('hudLayout.score.' + axis);
      assert.deepEqual(await evaluate('[' + input + '.min,' + input + '.max]'), ['-100', '100']);
    }
    await setLayout('hudLayout.score.x', -12);
    await setLayout('hudLayout.score.y', 100);
    await setLayout('hudLayout.score.scale', 130);
    const edgeButton = side => `document.querySelector('[data-hud-edge="${side}"]')`;
    for (const [side, label, offset] of [['left', 'Bord gauche', -100], ['right', 'Bord droit', 100]]) {
      const button = edgeButton(side);
      assert.equal(await evaluate(button + '.textContent'), label);
      assert.equal(await evaluate(button + '.disabled'), false);
      await evaluate(button + '.click()');
      await until(() => editor.snapshot().draft.hudLayout.score.x === offset && evaluate('window.fixtureControls.pending === 0'), side + ' HUD edge applied');
      assert.equal(await evaluate(layoutInput('hudLayout.score.x') + '.value'), String(offset));
      assert.deepEqual(editor.snapshot().draft.hudLayout.score, { visible: true, x: offset, y: 100, scale: 130, color: null });
    }
    await chooseLayoutTarget('hudLayout', 'combo');
    assert.equal(await evaluate(layoutInput('hudLayout.combo.scale') + '.disabled'), true, 'capability for one HUD property does not enable its siblings');
    assert.equal(await evaluate(layoutInput('hudLayout.combo.color') + '.disabled'), true, 'color depends on the selected role capability');
    for (const side of ['left', 'right']) assert.equal(await evaluate(edgeButton(side) + '.disabled'), true);
    await setLayout('hudLayout.combo.visible', false);
    assert.equal(editor.snapshot().draft.hudLayout.combo.x, 0);
    assert.equal(editor.snapshot().draft.hudLayout.score.visible, true);
    await chooseLayoutTarget('hudLayout', 'score');
    assert.equal(await evaluate(layoutInput('hudLayout.score.x') + '.value'), '100');
    await evaluate(layoutReset('hudLayout.score.x') + '.click()');
    await until(() => editor.snapshot().draft.hudLayout.score.x === 0 && evaluate('window.fixtureControls.pending === 0'), 'score offset reset');
    assert.equal(editor.snapshot().draft.hudLayout.score.y, 100);
    assert.equal(editor.snapshot().draft.hudLayout.score.scale, 130);
    await setLayout('hudLayout.score.color', '#88bb22');
    await chooseLayoutTarget('hudLayout', 'songProgress');
    assert.match(await evaluate('document.getElementById("game-editor-hudLayout-target").selectedOptions[0].textContent'), /^Progression du morceau$/);
    assert.equal(await evaluate(layoutInput('hudLayout.songProgress.color') + '.type'), 'color');
    await setLayout('hudLayout.songProgress.x', -26);
    await setLayout('hudLayout.songProgress.color', '#dd2277');
    await evaluate(layoutReset('hudLayout.songProgress.color') + '.click()');
    await until(() => editor.snapshot().draft.hudLayout.songProgress.color === null && evaluate('window.fixtureControls.pending === 0'), 'song progress color resets independently');
    assert.equal(editor.snapshot().draft.hudLayout.songProgress.x, -26);
    assert.equal(editor.snapshot().draft.hudLayout.score.color, '#88bb22');
    await setLayout('hudLayout.songProgress.color', '#6622dd');
    for (const field of ['progressColor', 'numberColor'])
      assert.equal(await evaluate(layoutInput('hudLayout.songProgress.' + field) + '.closest("[hidden]") !== null'), true);
    await chooseLayoutTarget('hudLayout', 'stars');
    assert.equal(await evaluate(layoutInput('hudLayout.stars.progressColor') + '.closest("[hidden]")'), null);
    assert.match(await evaluate(layoutInput('hudLayout.stars.progressColor') + '.parentElement.textContent'), /Couleur de la progression des étoiles/);
    assert.match(await evaluate(layoutInput('hudLayout.stars.numberColor') + '.parentElement.textContent'), /Couleur du chiffre dans l’étoile/);
    assert.equal(await evaluate(layoutInput('hudLayout.stars.numberColor') + '.disabled'), true);
    native.capabilities.push('hudLayout.stars.numberColor');
    await evaluate('window.GameEditorFixture.getState().then(state=>window.fixtureControls.update(state))');
    await setLayout('hudLayout.stars.color', '#ee5922');
    assert.equal(await evaluate(layoutInput('hudLayout.stars.progressColor') + '.value'), '#ee5922');
    await setLayout('hudLayout.stars.progressColor', '#55ee99');
    await setLayout('hudLayout.stars.numberColor', '#aa88ff');
    await evaluate(layoutReset('hudLayout.stars.progressColor') + '.click()');
    await until(() => editor.snapshot().draft.hudLayout.stars.progressColor === null && evaluate('window.fixtureControls.pending === 0'), 'star progress color resets independently');
    assert.equal(await evaluate(layoutInput('hudLayout.stars.progressColor') + '.value'), '#ee5922');
    assert.equal(editor.snapshot().draft.hudLayout.stars.numberColor, '#aa88ff');
    await setLayout('hudLayout.stars.progressColor', '#3388ee');
    await evaluate('window.fixtureControls.elements.get("highway").click()');
    await until(() => editor.snapshot().selectedElement === 'highway' && evaluate('window.fixtureControls.pending === 0'), 'Highway selection');
    assert.equal(await evaluate('document.querySelector("[data-layout-section=highwayLines]").hidden'), false);
    await setLayout('highwayLines.strike.thickness', 165);
    await chooseLayoutTarget('highwayLines', 'measureMarkers');
    assert.equal(await evaluate(layoutInput('highwayLines.measureMarkers.thickness') + '.disabled'), true);
    await setLayout('highwayLines.measureMarkers.opacity', 45);
    assert.equal(editor.snapshot().draft.highwayLines.laneSeparators.opacity, 100);
    assert.equal(editor.snapshot().draft.highwayLines.strike.thickness, 165);
    await evaluate(layoutReset('highwayLines.measureMarkers.opacity') + '.click()');
    await until(() => editor.snapshot().draft.highwayLines.measureMarkers.opacity === 100 && evaluate('window.fixtureControls.pending === 0'), 'measure opacity reset');
    await evaluate('window.fixtureControls.apply.click()');
    await until(() => appliedTheme?.highwayLines.strike.thickness === 165 && evaluate('window.fixtureControls.pending === 0'), 'updated highway reaches native apply');
    assert.equal(appliedTheme.hudLayout.combo.visible, false, 'independent HUD layout reaches native apply');
    assert.equal(appliedTheme.hudLayout.songProgress.color, '#6622dd');
    assert.equal(appliedTheme.hudLayout.score.color, '#88bb22');
    assert.deepEqual(appliedTheme.hudLayout.stars, {
      visible: true, x: 0, y: 0, scale: 100, color: '#ee5922', progressColor: '#3388ee', numberColor: '#aa88ff'
    });
    await evaluate('window.GameEditorFixture.getState().then(state=>window.fixtureControls.update(state));window.fixtureControls.elements.get("note").click()');
    await until(() => editor.snapshot().selectedElement === 'note', 'note selection');
    await until(() => evaluate('!document.querySelector("[data-property=scale]").disabled'), 'supported scale editable');
    const starPowerColors = [
      ['lightningColor', '#ff55aa', /Couleur des éclairs/],
      ['starPowerColor', '#88aaff', /Couleur de la lueur Star Power/],
      ['starPowerMeterColor', '#22bbcc', /Couleur de la jauge Star Power/],
      ['starPowerNoteColor', '#55cc77', /Contour des notes Star Power/],
      ['starPowerSustainColor', '#4488ff', /Couleur des traînées Star Power/]
    ];
    const starPowerField = key => 'window.fixtureControls.starPowerColors.find(field=>field.property===' + JSON.stringify(key) + ')';
    for (const [key, color, label] of starPowerColors) {
      const input = starPowerField(key) + '.input';
      assert.equal(await evaluate(input + '.disabled'), false, key);
      assert.match(await evaluate(input + '.parentElement.textContent'), label);
      await evaluate(input + '.value=' + JSON.stringify(color) + ';' + input + '.dispatchEvent(new Event("change"))');
      await until(() => editor.snapshot().draft[key] === color && evaluate('window.fixtureControls.pending === 0'), key + ' update');
    }
    for (const [key, color] of starPowerColors) assert.equal(editor.snapshot().draft[key], color);
    await evaluate(starPowerField('starPowerSustainColor') + '.reset.click()');
    await until(() => editor.snapshot().draft.starPowerSustainColor === null && evaluate('window.fixtureControls.pending === 0'), 'Star Power trail color reset');
    for (const [key, color] of starPowerColors) {
      if (key !== 'starPowerSustainColor') assert.equal(editor.snapshot().draft[key], color);
    }
    const trailColor = starPowerField('starPowerSustainColor') + '.input';
    await evaluate(trailColor + '.value="#4488ff";' + trailColor + '.dispatchEvent(new Event("change"))');
    await until(() => editor.snapshot().draft.starPowerSustainColor === '#4488ff' && evaluate('window.fixtureControls.pending === 0'), 'Star Power trail color restored');
    const activeColor = key => starPowerField('starPowerActiveColors.' + key);
    const setActiveColor = async (key, value) => {
      const picker = activeColor(key) + '.input';
      assert.equal(await evaluate(picker + '.disabled'), false, key);
      await evaluate(picker + '.value=' + JSON.stringify(value) + ';' + picker + '.dispatchEvent(new Event("change"))');
      await until(() => editor.snapshot().draft.starPowerActiveColors[key] === value && evaluate('window.fixtureControls.pending === 0'), key + ' active Star Power color');
    };
    assert.match(await evaluate(activeColor('all') + '.input.parentElement.textContent'), /Couleur commune/);
    assert.equal(await evaluate('window.fixtureControls.starPowerColors.filter(field=>field.property.startsWith("starPowerActiveColors.")).length'), 11);
    await setActiveColor('all', '#dd4477');
    await setActiveColor('flame', '#bbccff');
    await setActiveColor('all', '#dd6633');
    assert.equal(await evaluate(activeColor('flame') + '.input.value'), '#bbccff');
    assert.equal(await evaluate(activeColor('spark') + '.input.value'), '#dd6633');
    await evaluate(activeColor('flame') + '.reset.click()');
    await until(() => editor.snapshot().draft.starPowerActiveColors.flame === null && evaluate('window.fixtureControls.pending === 0'), 'active flame resets to the common color');
    assert.equal(await evaluate(activeColor('flame') + '.input.value'), '#dd6633');
    await setActiveColor('meter', '#225599');
    assert.equal(editor.snapshot().draft.starPowerSustainColor, '#4488ff');
    await evaluate('document.querySelector("[data-property=scale]").value="1.2";document.querySelector("[data-property=scale]").dispatchEvent(new Event("change"))');
    await until(() => editor.snapshot().draft.elements.note.scale === 1.2, 'scale input updates the profile through IPC');
    await evaluate('window.fixtureControls.reset.click()');
    await until(() => editor.snapshot().draft.elements.note.scale === 1, 'reset element restores its scale');
    assert.equal(await evaluate('document.querySelector("[data-property=fontSize]").disabled'), true, 'unsupported note font controls disabled');
    assert.equal(await evaluate('document.querySelectorAll("[data-flame-lane]:disabled").length'), 5, 'flame colors require the game capability');
    native.capabilities.push('flameColors.mode', 'flameColors.green', 'flameColors.red');
    await evaluate('window.GameEditorFixture.getState().then(state=>window.fixtureControls.update(state))');
    assert.deepEqual(await evaluate('Array.from(document.querySelectorAll("[data-flame-lane]:not(:disabled)"), input=>input.dataset.flameLane)'), ['green', 'red'], 'only available fret flames are editable');
    for (const [lane, color] of [['green', '#0066cc'], ['red', '#ffe066']]) {
      const selector = `document.querySelector('[data-flame-lane="${lane}"]')`;
      await evaluate(`${selector}.value="${color}";${selector}.dispatchEvent(new Event("change"))`);
      await until(() => editor.snapshot().draft.flameColors[lane] === color, lane + ' flame edit reaches the theme');
      await until(() => evaluate('window.fixtureControls.pending === 0'), lane + ' flame edit finished');
    }
    await evaluate('document.querySelector("[data-flame-reset=green]").click()');
    await until(() => editor.snapshot().draft.flameColors.green === null, 'green flame can be restored on its own');
    assert.equal(editor.snapshot().draft.flameColors.red, '#ffe066', 'restoring green preserves the red flame color');
    await until(() => evaluate('window.fixtureControls.pending === 0'), 'flame restore finished');
    assert.equal(editor.snapshot().draft.flameColors.red, '#ffe066');
    await evaluate('window.fixtureControls.elements.get("menu").click()');
    await until(() => editor.snapshot().selectedElement === 'menu', 'preview menu selection');
    assert.equal(await evaluate('document.querySelector("[data-property=x]").disabled'), true, 'unimplemented menu layout disabled');
    assert.equal(await evaluate('document.querySelector("[data-property=x]").parentElement.querySelector("small").textContent'), 'Pas encore disponible');
    await evaluate('window.fixtureControls.elements.get("hud").click()');
    await until(() => editor.snapshot().selectedElement === 'hud', 'element selection');
    await evaluate('document.querySelector("[data-property=backgroundOpacity]").value=".35";document.querySelector("[data-property=backgroundOpacity]").dispatchEvent(new Event("change"))');
    await until(() => editor.snapshot().draft.elements.hud.backgroundOpacity === .35, 'background opacity change');
    assert.equal(editor.snapshot().draft.elements.hud.opacity, 1);
    assert.equal(editor.snapshot().draft.elements.hud.contentOpacity, 1);
    await evaluate('window.fixtureControls.undo.click()');
    await until(() => editor.snapshot().draft.elements.hud.backgroundOpacity !== .35, 'undo');
    await delay(100);
    await capture('editor-undo.png');
    await evaluate('window.fixtureControls.redo.click()');
    await until(() => editor.snapshot().draft.elements.hud.backgroundOpacity === .35, 'redo');
    await evaluate('window.fixtureControls.apply.click()');
    await until(() => editor.snapshot().native.appliedRevision === editor.snapshot().revision
      && evaluate('window.fixtureControls.pending === 0'), 'manual visuals applied and recorded');
    assert.equal(appliedTheme.visualModels.lightning, 'original');
    assert.equal(appliedTheme.lightningColor, '#ff55aa');
    assert.equal(appliedTheme.starPowerSustainColor, '#4488ff');
    assert.equal(appliedTheme.starPowerActiveColors.all, '#dd6633');
    assert.equal(appliedTheme.starPowerActiveColors.meter, '#225599');
    await evaluate('window.fixtureControls.profileName.value="Scène LIVE";window.fixtureControls.save.click()');
    await until(() => editor.snapshot().profiles.length === 1 && evaluate('window.fixtureControls.pending === 0'), 'profile save');
    const savedProfileId = editor.snapshot().profiles[0].id;
    const lightningPicker = starPowerField('lightningColor') + '.input';
    await evaluate(lightningPicker + '.value="#112233";' + lightningPicker + '.dispatchEvent(new Event("change"))');
    await until(() => editor.snapshot().draft.lightningColor === '#112233' && evaluate('window.fixtureControls.pending === 0'), 'manual lightning color changed');
    await editor.command('gameEditor.selectProfile', { id: savedProfileId });
    await until(() => editor.snapshot().draft.lightningColor === '#ff55aa', 'profile retains the saved lightning color');
    assert.equal(editor.snapshot().draft.starPowerSustainColor, '#4488ff');
    assert.equal(editor.snapshot().draft.starPowerActiveColors.all, '#dd6633');
    await evaluate('window.fixtureControls.assignmentValue.value="MAPHRA";window.fixtureControls.assignmentProfile.value=window.fixtureControls.profiles.value;window.fixtureControls.assignmentAdd.click()');
    await until(() => editor.snapshot().assignments.length === 1, 'artist assignment');
    assert.equal(await evaluate('window.fixtureControls.vision.disabled'), true, 'unsupported color simulation is disabled without a duplicate renderer');
    const textCount = await evaluate('window.fixtureControls.textNodes.length');
    await evaluate('for(let i=0;i<100;i++){window.fixtureControls.update(window.fixtureControls.snapshot)}');
    assert.equal(await evaluate('window.fixtureControls.textNodes.length'), textCount, 'unchanged snapshots retain no detached labels');
    native.capabilities = ['elements.hud.opacity'];
    await evaluate('window.GameEditorFixture.getState().then(state=>window.fixtureControls.update(state))');
    await until(() => evaluate('window.fixtureControls.pending === 0'), 'previous UI edits finished');
    await until(() => evaluate('!document.getElementById("game-editor-apply").disabled'), 'native connection');
    await evaluate('window.fixtureControls.apply.click()');
    await until(() => editor.snapshot().native.appliedRevision === editor.snapshot().revision
      && evaluate('window.fixtureControls.pending === 0'), 'native apply acknowledgement recorded');
    assert.match(await evaluate('window.fixtureControls.nativeStatus.textContent'), /appliqué/);
    assert.match(await evaluate('window.fixtureControls.nativeStatus.textContent'), /partiellement/);
    assert.match(await evaluate('window.fixtureControls.nativeDetail.textContent'), /pas été appliqués/);
    assert.equal(await evaluate('window.fixtureControls.nativeUnsupported.hidden'), false);
    assert.ok(await evaluate('window.fixtureControls.nativeUnsupportedList.children.length') > 0);
    assert.equal(await evaluate('document.querySelector("[data-property=opacity]").parentElement.querySelector("small").textContent'), 'Jeu');
    assert.equal(await evaluate('document.getElementById("game-editor-launch-game").disabled'), true, 'connected game is not launched a second time');
    assert.equal(await evaluate('document.getElementById("game-editor-open-native-panel").disabled'), true, 'quick panel requires native panel availability');
    native.panelAvailable = true;
    await evaluate('window.GameEditorFixture.getState().then(state=>window.fixtureControls.update(state))');
    await evaluate('document.getElementById("game-editor-open-native-panel").click()');
    await until(() => panelToggles.length === 1, 'in-game edit button opens the native quick panel');
    await until(() => evaluate('window.fixtureControls.pending === 0'), 'native panel command finished');
    await evaluate('window.fixtureControls.restore.click()');
    await until(() => editor.snapshot().draft.enabled === false
      && evaluate('window.fixtureControls.pending === 0'), 'original theme restore recorded');
    assert.equal(editor.snapshot().native.appliedRevision, editor.snapshot().revision);
    await until(() => evaluate('window.fixtureControls.nativeStatus.textContent.includes("restauré")'), 'restore confirmed in the interface');
    await delay(100);
    await capture('editor-restored.png');
    await evaluate('window.fixtureControls.profiles.value=' + JSON.stringify(savedProfileId) + ';window.fixtureControls.profiles.dispatchEvent(new Event("change"))');
    await until(() => editor.snapshot().draft.lightningColor === '#ff55aa' && evaluate('window.fixtureControls.pending === 0'), 'saved manual profile is still selectable');
    await delay(150);
    await capture('editor-desktop.png');
    assert.equal(await evaluate('document.documentElement.scrollWidth > window.innerWidth'), false, 'desktop layout has no horizontal page overflow');
    window.setSize(790, 1040);
    await delay(150);
    assert.equal(await evaluate('document.documentElement.scrollWidth > window.innerWidth'), false, 'compact layout has no horizontal page overflow');
    await capture('editor-compact.png');
    assert.equal(await evaluate('window.fixtureFrames'), 0, 'controls-only editor schedules no animation frames');
    assert.deepEqual(errors, []);
    const report = { success: true, screenshots: capturePages ? ['editor-desktop.png', 'editor-compact.png', 'editor-effects.png', 'editor-undo.png', 'editor-restored.png'] : [],
      panelToggles: panelToggles.length, duplicateRenderer: false, pageCaptures: capturePages };
    fs.writeFileSync(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ ...report, directory }));
    success = true;
  } catch (error) { console.error(error.stack || error); }
  finally {
    clearTimeout(timeout);
    if (window && !window.isDestroyed()) window.destroy();
    await editor.dispose();
    server.close();
    app.exit(success ? 0 : 1);
  }
});
