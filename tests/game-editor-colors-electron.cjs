'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { randomUUID, createHash } = require('node:crypto');
const archive = process.argv.find(value => value.startsWith('--fixture-asar='))?.slice('--fixture-asar='.length);
if (archive && (!path.isAbsolute(archive) || !archive.endsWith('.asar') || !require('original-fs').statSync(archive).isFile())) throw Error('Explicit installed ASAR archive required');
const applicationRoot = archive ? path.resolve(archive) : path.resolve(__dirname, '..');
const { createGameEditor } = require(path.join(applicationRoot, 'companion', 'game-editor-service.cjs'));

const output = process.argv.find(value => value.startsWith('--fixture-output='))?.slice('--fixture-output='.length);
const stateFile = process.env.CHARTSHUB_FIXTURE_NATIVE_STATE;
if (!output || !stateFile || !path.isAbsolute(stateFile)) throw Error('Explicit disposable output and read-only native state file required');
const bytes = fs.readFileSync(stateFile);
const recorded = JSON.parse(bytes);
if (!Array.isArray(recorded.capabilities) || !recorded.capabilities.every(value => typeof value === 'string')) throw Error('Invalid recorded native capabilities');
// Test the exact capabilities emitted by a real module, not a fabricated '*'.
const native = { connected: true, visualActive: false, capabilities: recorded.capabilities };
const mockedLogoContract = process.argv.includes('--fixture-logo-contract');
const mockedSectionContract = process.argv.includes('--fixture-section-contract');
if (mockedLogoContract) native.capabilities = [...new Set([...native.capabilities,
  'elements.logo.color', 'elements.logo.colorMode', 'elements.logo.opacity', 'elements.logo.contentOpacity',
  'elements.logo.visible', 'elements.logo.scale', 'elements.logo.rotation'])];
if (mockedSectionContract) native.capabilities = [...new Set([...native.capabilities, 'elements.section.color', 'elements.section.colorMode'])];
const directory = path.join(path.resolve(output), 'game-editor-colors-' + randomUUID());
fs.mkdirSync(directory, { recursive: true });
app.setPath('userData', path.join(directory, 'profile'));
app.setPath('sessionData', path.join(directory, 'session'));
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
let window;
const errors = [], commands = [], applications = [], matrix = [], colorModes = [];
const snapshot = () => ({ language: 'fr', gameEditor: editor.snapshot() });
const editor = createGameEditor({ dataDirectory: path.join(directory, 'editor'),
  onChange() { if (window && !window.isDestroyed()) window.webContents.send('game-editor-fixture:update', snapshot()); },
  driver: {
    status: () => native,
    apply: async (theme, { revision }) => {
      applications.push(structuredClone(theme));
      native.visualActive = theme.enabled;
      return { applied: true, revision, capabilities: native.capabilities };
    },
    restore: async ({ revision }) => { native.visualActive = false; return { restored: true, revision }; }
  }
});
ipcMain.handle('game-editor-fixture:state', () => snapshot());
ipcMain.handle('game-editor-fixture:command', (_event, command, payload) => {
  commands.push({ command, payload: structuredClone(payload) });
  return editor.command(command, payload);
});
const sourceRoot = applicationRoot;
const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<link rel="stylesheet" href="/companion/ui/companion.css"><link rel="stylesheet" href="/companion/ui/game-editor.css">
<style>body{margin:0;padding:18px;background:#0b1420}</style></head><body><main id="game-editor-panel"></main>
<script type="module">
import {GameEditorControls} from '/companion/ui/game-editor-controls.js';
window.fixtureControls=new GameEditorControls({root:document.getElementById('game-editor-panel'),send:window.GameEditorFixture.send});
window.GameEditorFixture.subscribe(state=>window.fixtureControls.update(state));
window.fixtureControls.update(await window.GameEditorFixture.getState());window.fixtureReady=true;
</script></body></html>`;
const server = http.createServer((request, response) => {
  if (request.url === '/') { response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end(html); return; }
  const url = new URL(request.url, 'http://127.0.0.1');
  if (!/^\/companion\/ui\/[a-z0-9.-]+\.(js|css)$/.test(url.pathname)) return response.writeHead(404).end();
  response.setHeader('Content-Type', url.pathname.endsWith('.js') ? 'text/javascript' : 'text/css');
  response.end(fs.readFileSync(path.join(sourceRoot, url.pathname.slice(1))));
});
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, label) {
  for (let i = 0; i < 250; i++) { if (await check()) return; await delay(20); }
  throw Error('Timed out: ' + label);
}
const timeout = setTimeout(() => { console.error('Color UI fixture timeout'); app.exit(1); }, 60000);
app.whenReady().then(async () => {
  let success = false;
  try {
    await editor.load();
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    window = new BrowserWindow({ width: 1450, height: 1000, show: false,
      webPreferences: { preload: path.join(__dirname, 'game-editor-ui-preload.cjs'), sandbox: true, contextIsolation: true }
    });
    window.webContents.setBackgroundThrottling(false);
    window.webContents.on('console-message', event => { if (event.level === 'error') errors.push(event.message); });
    await window.loadURL('http://127.0.0.1:' + server.address().port);
    window.setPosition(-20000, -20000); window.showInactive();
    const evaluate = script => window.webContents.executeJavaScript(script);
    await until(() => evaluate('window.fixtureReady===true'), 'controls ready');
    assert.equal(await evaluate('document.querySelector("#game-editor-panel canvas,#game-editor-panel video")'), null);
    for (const property of ['color', 'colorMode', 'opacity', 'visible', 'scale', 'rotation']) {
      assert.ok(native.capabilities.includes('elements.logo.' + property), 'the logo feature requires its own native ' + property + ' capability (use --fixture-logo-contract only for an explicit simulated contract test)');
    }
    assert.deepEqual(native.capabilities.filter(value => value.startsWith('elements.section.')).sort(),
      ['elements.section.color', 'elements.section.colorMode'], 'section headings expose color and mode only');
    for (const [categoryIndex, category] of ['note', 'fret', 'highway', 'drum', 'hud', 'text', 'menu', 'background', 'logo', 'section'].entries()) {
      await evaluate('window.fixtureControls.elements.get(' + JSON.stringify(category) + ').click()');
      await until(() => editor.snapshot().selectedElement === category, category + ' selection through IPC');
      await until(() => evaluate('window.fixtureControls.pending===0'), category + ' selection finished');
      const modeAvailable = native.capabilities.includes('elements.' + category + '.colorMode');
      assert.equal(await evaluate('document.querySelector("[data-property=colorMode]").disabled'), !modeAvailable);
      const mode = { category, advertised: modeAvailable, originalRoundTrip: false, whiteCustom: false };
      const independentBefore = category === 'section'
        ? structuredClone({ text: editor.snapshot().draft.elements.text, menu: editor.snapshot().draft.elements.menu, logo: editor.snapshot().draft.elements.logo })
        : category === 'logo' ? structuredClone({ text: editor.snapshot().draft.elements.text, menu: editor.snapshot().draft.elements.menu }) : null;
      if (category === 'section') {
        assert.equal(await evaluate('window.fixtureControls.elementHelp.hidden'), false);
        assert.match(await evaluate('window.fixtureControls.elementHelp.textContent'), /liste des chansons/);
        for (const property of ['scale', 'rotation', 'opacity', 'visible', 'x', 'y', 'width', 'height', 'fontSize']) {
          assert.equal(await evaluate('document.querySelector("[data-property=' + property + ']").disabled'), true, 'section ' + property + ' remains disabled');
        }
      }
      for (const [propertyIndex, property] of ['color', 'secondaryColor', 'backgroundColor', 'laneColors'].entries()) {
        const capability = 'elements.' + category + '.' + property;
        // Current native capabilities are individual property paths. A broader
        // advertisement would need an explicitly reviewed matrix for this test.
        const advertised = native.capabilities.includes(capability);
        const lanes = property === 'laneColors';
        const selector = lanes ? 'window.fixtureControls.lanes[0]' : 'document.querySelector("[data-property=' + property + ']")';
        const disabled = await evaluate(selector + '.disabled');
        assert.equal(disabled, !advertised, capability + ' availability follows the actual module advertisement');
        const hidden = lanes && await evaluate('window.fixtureControls.laneColors.hidden');
        if (lanes) assert.equal(hidden, !['note', 'fret', 'drum'].includes(category));
        const row = { category, property, capability, advertised, enabled: !disabled, hidden: !!hidden, routed: false };
        if (advertised && !hidden) {
          const color = '#' + (0xa00000 + categoryIndex * 0x1040 + propertyIndex * 0x112 + 0x1537).toString(16).padStart(6, '0');
          const before = commands.length;
          await evaluate(selector + '.value=' + JSON.stringify(color) + ';' + selector + '.dispatchEvent(new Event("change"))');
          await until(() => (lanes ? editor.snapshot().draft.elements[category].laneColors[0] : editor.snapshot().draft.elements[category][property]) === color,
            capability + ' color reaches normalized draft');
          await until(() => evaluate('window.fixtureControls.pending===0'), capability + ' edit finished');
          const edit = commands.slice(before).find(item => item.command === 'gameEditor.updateElement');
          assert.equal(edit?.payload.element, category, capability + ' routes to the selected category');
          assert.deepEqual(Object.keys(edit.payload.patch), [property], capability + ' changes only the selected color property');
          assert.equal(lanes ? edit.payload.patch.laneColors[0] : edit.payload.patch[property], color);
          await evaluate('document.getElementById("game-editor-apply").click()');
          await until(() => editor.snapshot().native.appliedRevision === editor.snapshot().revision, capability + ' receives current revision ACK');
          await until(() => evaluate('window.fixtureControls.pending===0'), capability + ' apply finished');
          assert.equal(applications.at(-1).enabled, true, capability + ' reaches an enabled native theme');
          assert.equal(lanes ? applications.at(-1).elements[category].laneColors[0] : applications.at(-1).elements[category][property], color);
          assert.equal(applications.at(-1).elements[category].colorMode, 'custom', capability + ' picker selects custom mode');
          row.routed = true; row.value = color;
          if (property === 'color') {
            if (modeAvailable) {
              await evaluate('(()=>{const mode=document.querySelector("[data-property=colorMode]");mode.value="original";mode.dispatchEvent(new Event("change"))})()');
              await until(() => editor.snapshot().draft.elements[category].colorMode === 'original', category + ' switches to original colors');
              await until(() => evaluate('window.fixtureControls.pending===0'), 'original mode edit finished');
              await evaluate('window.fixtureControls.apply.click()');
              await until(() => editor.snapshot().native.appliedRevision === editor.snapshot().revision, 'original mode ACK');
              await until(() => evaluate('window.fixtureControls.pending===0'), 'original mode apply finished');
              assert.equal(applications.at(-1).elements[category].colorMode, 'original');
              assert.equal(applications.at(-1).elements[category].color, color, 'original mode retains the chosen custom color');
              mode.originalRoundTrip = true;
            }
            await evaluate(selector + '.value="#ffffff";' + selector + '.dispatchEvent(new Event("change"))');
            await until(() => editor.snapshot().draft.elements[category].color === '#ffffff', category + ' custom white reaches draft');
            await until(() => evaluate('window.fixtureControls.pending===0'), 'white edit finished');
            await evaluate('window.fixtureControls.apply.click()');
            await until(() => editor.snapshot().native.appliedRevision === editor.snapshot().revision, 'custom white ACK');
            await until(() => evaluate('window.fixtureControls.pending===0'), 'white apply finished');
            assert.equal(applications.at(-1).elements[category].color, '#ffffff');
            assert.equal(applications.at(-1).elements[category].colorMode, 'custom', 'custom white is distinct from original colors');
            mode.whiteCustom = true;
          }
        }
        matrix.push(row);
      }
      colorModes.push(mode);
      if (independentBefore) {
        for (const [other, settings] of Object.entries(independentBefore)) {
          assert.deepEqual(editor.snapshot().draft.elements[other], settings, category + ' editing does not change ' + other + ' settings');
        }
      }
    }
    // The reported user regression: restoring the original theme must not leave
    // a later explicit Apply disabled internally while displaying success.
    if (native.capabilities.includes('elements.text.color')) {
      await evaluate('window.fixtureControls.restore.click()');
      await until(() => editor.snapshot().draft.enabled === false, 'original theme restored');
      await until(() => evaluate('window.fixtureControls.pending===0'), 'restore finished');
      await evaluate('window.fixtureControls.elements.get("text").click()');
      await until(() => editor.snapshot().selectedElement === 'text', 'text selected after restore');
      await until(() => evaluate('window.fixtureControls.pending===0'), 'selection finished');
      await evaluate('const color=document.querySelector("[data-property=color]");color.value="#e31c57";color.dispatchEvent(new Event("change"))');
      await until(() => editor.snapshot().draft.elements.text.color === '#e31c57', 'text color edited after restore');
      await until(() => evaluate('window.fixtureControls.pending===0'), 'post-restore edit finished');
      await evaluate('window.fixtureControls.apply.click()');
      await until(() => editor.snapshot().native.appliedRevision === editor.snapshot().revision, 'post-restore apply acknowledged');
      assert.equal(applications.at(-1).enabled, true, 'post-restore Apply reactivates the visual theme');
      assert.equal(applications.at(-1).elements.text.color, '#e31c57');
    }
    assert.equal(matrix.length, 40);
    assert.deepEqual(errors, []);
    const report = { success: true, source: mockedLogoContract || mockedSectionContract
        ? 'Real DOM controls and IPC with recorded native capabilities plus explicitly simulated new-category capability contracts; isolated in-memory native apply adapter.'
        : 'Real DOM controls and IPC with actual recorded native capabilities; isolated in-memory native apply adapter.',
      mockedLogoContract, mockedSectionContract, logoIndependence: matrix.some(row => row.category === 'logo' && row.routed),
      sectionIndependence: matrix.some(row => row.category === 'section' && row.routed),
      nativeStateHash: createHash('sha256').update(bytes).digest('hex'), nativeModuleVersion: recorded.version || recorded.moduleVersion || null,
      applicationRoot, applicationVersion: JSON.parse(fs.readFileSync(path.join(applicationRoot, 'package.json'), 'utf8')).version,
      sourceHashes: Object.fromEntries(['game-editor-controls.js', 'game-editor.css'].map(file => [file,
        createHash('sha256').update(fs.readFileSync(path.join(applicationRoot, 'companion', 'ui', file))).digest('hex')])),
      categories: 10, colorProperties: 4, matrix, colorModes, applications: applications.length, postRestoreReactivation: true, actualGamePixelsVerified: false };
    fs.writeFileSync(path.join(directory, 'report.json'), JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ success: true, directory, entries: matrix.length, routed: matrix.filter(row => row.routed).length,
      disabled: matrix.filter(row => !row.enabled).length, mockedLogoContract, mockedSectionContract, actualGamePixelsVerified: false }));
    success = true;
  } catch (error) { console.error(error.stack || error); console.error(JSON.stringify({ errors, matrix, colorModes })); }
  finally {
    clearTimeout(timeout); if (window && !window.isDestroyed()) window.destroy();
    await editor.dispose(); server.close(); app.exit(success ? 0 : 1);
  }
});
