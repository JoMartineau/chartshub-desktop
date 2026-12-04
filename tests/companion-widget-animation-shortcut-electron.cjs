'use strict';

const { app, BrowserWindow, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { registerFixtureMaintenance } = require('./workspace-input.cjs');

const options = name => process.argv.find(value => value.startsWith(name))?.slice(name.length);
const destination = options('--fixture-output=');
if (!destination) throw Error('Explicit disposable output required');
const directory = path.join(path.resolve(destination), 'animation-shortcut-' + randomUUID());
const archive = options('--fixture-asar=');
if (archive && !archive.endsWith('.asar')) throw Error('Actual ASAR required');
const root = archive ? path.resolve(archive) : path.resolve(__dirname, '..');
const { createCompanionHost, registerCompanionScheme } = require(path.join(root, 'companion/host.cjs'));
const { createUIBloomIpc } = require(path.join(root, 'desktop/ui-bloom.cjs'));

fs.mkdirSync(directory, { recursive: true });
app.setPath('userData', path.join(directory, 'profile'));
app.setPath('sessionData', path.join(directory, 'session'));
process.env.LOCALAPPDATA = path.join(directory, 'local-app-data');
app.disableHardwareAcceleration();
app.on('window-all-closed', () => {});
registerCompanionScheme();
const disposeMaintenance = registerFixtureMaintenance();
const externalRequests = [], rendererErrors = [];
app.on('session-created', value => value.webRequest.onBeforeRequest((request, accept) => {
  const external = /^(https?|wss?):/i.test(request.url);
  if (external) externalRequests.push(request.url);
  accept({ cancel: external });
}));

async function until(check, label) {
  const deadline = Date.now() + 10000;
  do {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  } while (Date.now() < deadline);
  throw Error('Timed out: ' + label);
}

const watchdog = setTimeout(() => {
  console.error('Animation shortcut fixture timed out');
  app.exit(1);
}, 35000);

app.whenReady().then(async () => {
  let host, owner, view, contents, bloom, exitCode = 1;
  try {
    owner = new BrowserWindow({ width: 960, height: 710, show: false });
    owner.webContents.setBackgroundThrottling(false);
    host = await createCompanionHost({
      dataDirectory: path.join(directory, 'companion'), cloneHeroCandidates: [],
      cloneHeroProcessProbe: async () => ({ running: false, sessions: [] }),
      catalogueClient: { async load() { return { items: [], revision: 'animation-shortcut', demo: false }; } },
      embedded: {
        ownerWindow: owner,
        attachView(embedded) {
          view = embedded;
          owner.contentView.addChildView(view);
          const [width, height] = owner.getContentSize();
          view.setBounds({ x: 0, y: 0, width, height });
          contents = view.webContents;
          contents.setBackgroundThrottling(false);
          contents.on('console-message', (_event, details) => {
            if (details.level === 'error') rendererErrors.push(details.message);
          });
        },
        activate() {}
      }
    });
    bloom = createUIBloomIpc({ ipcMain, getContents: () => contents, isAvailable: () => true, getDirectory: () => path.join(directory, 'appearance') });
    await host.open();
    // Chromium queues native dialog close at a frame boundary. Compose the
    // disposable window off-screen without activating it.
    owner.setPosition(-20000, -20000);
    owner.showInactive();
    bloom.notifyReady(contents);
    const evaluate = script => contents.executeJavaScript(script);
    await until(() => evaluate(`Boolean(window.ChartshubBloom
      && !document.getElementById('ch-bloom-open').disabled
      && !document.getElementById('appearance-entrance-animation').disabled)`), 'local appearance controls');

    assert.deepEqual(await evaluate(`(() => {
      const root = document.getElementById('companion-app');
      const shortcut = document.getElementById('open-widget-animations');
      const theme = document.getElementById('theme-panel');
      const dialog = document.getElementById('ch-bloom-dialog');
      document.querySelector('[data-companion-workspace="stream"]').click();
      theme.open = false;
      return { workspace: root.dataset.workspace, visible: shortcut.getBoundingClientRect().height > 0, modal: dialog.open, details: theme.open };
    })()`), { workspace: 'stream', visible: true, modal: false, details: false });

    assert.deepEqual(await evaluate(`(() => {
      const shortcut = document.getElementById('open-widget-animations');
      const dialog = document.getElementById('ch-bloom-dialog');
      const theme = document.getElementById('theme-panel');
      const animation = document.getElementById('appearance-entrance-animation');
      shortcut.focus();
      shortcut.click();
      const target = animation.getBoundingClientRect();
      const modal = dialog.getBoundingClientRect();
      const heading = dialog.firstElementChild.getBoundingClientRect();
      return {
        workspace: document.getElementById('companion-app').dataset.workspace,
        modal: dialog.matches(':modal'), details: theme.open, focus: document.activeElement.id,
        scrolledToAnimation: dialog.scrollTop > 0 && target.height > 0 && target.top >= heading.bottom && target.bottom <= modal.bottom
      };
    })()`), { workspace: 'stream', modal: true, details: true, focus: 'appearance-entrance-animation', scrolledToAnimation: true });

    await until(() => evaluate("document.querySelector('.ch-bloom-form').getAttribute('aria-busy') === 'false'"), 'appearance read finished');
    await evaluate(`window.addEventListener('close', event => {
      if (event.target.id === 'ch-bloom-dialog') window.fixtureClosedTheme = true;
    }, { capture: true });
    document.getElementById('ch-bloom-close').click()`);
    await until(() => evaluate("window.fixtureClosedTheme && !document.getElementById('ch-bloom-dialog').open && document.activeElement.id === 'open-widget-animations'"), 'focus restored to shortcut after native close');
    assert.equal(await evaluate("document.getElementById('companion-app').dataset.workspace"), 'stream');

    const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
    const setField = (id, value, eventType = 'change') => evaluate(`(() => {
      const control = document.getElementById(${JSON.stringify(id)});
      if (control.disabled) throw Error('Disabled appearance field: ' + control.id);
      control.value = ${JSON.stringify(value)};
      control.dispatchEvent(new Event(${JSON.stringify(eventType)}, { bubbles: true }));
    })()`);
    const geometry = () => {
      const { widgets, stream } = host.snapshot().state;
      return structuredClone({ game: widgets.instances.map(({ id, position, size }) => ({ id, position, size })), stream: stream.layout });
    };
    const styles = () => Object.fromEntries(host.snapshot().state.widgets.instances.map(widget => [widget.id, widget.style]));
    const dockState = () => evaluate(`(() => {
      const details = document.getElementById('builder-appearance');
      const editor = document.getElementById('widget-appearance-editor');
      const selector = document.getElementById('appearance-widget');
      return {
        shown: !details.hidden && details.getBoundingClientRect().height > 0,
        docked: details.contains(editor), current: selector.value,
        pickerVisible: selector.getBoundingClientRect().height > 0
      };
    })()`);
    await click('#builder-toggle');
    assert.equal((await dockState()).shown, false);
    await click('#builder-list [data-select-widget-id="song-title"]');
    await until(async () => (await dockState()).shown, 'appearance section offered for selected title');
    await evaluate("document.getElementById('builder-appearance').open = true");
    await until(async () => (await dockState()).docked, 'title selection docked');
    assert.deepEqual(await dockState(), { shown: true, docked: true, current: 'song-title', pickerVisible: false });
    assert.equal(await evaluate("document.getElementById('appearance-entrance-animation').getBoundingClientRect().height > 0"), true);

    assert.deepEqual(await evaluate(`(() => {
      document.querySelector('#builder-appearance > summary').scrollIntoView({ block: 'center', behavior: 'instant' });
      function operable(id) {
        const control = document.getElementById(id);
        const rect = control.getBoundingClientRect();
        const target = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
        return !control.disabled && rect.width > 0 && rect.height > 0 && control.contains(target);
      }
      return {
        mode: document.getElementById('appearance-color-mode').value,
        picker: operable('appearance-color-picker'),
        opacity: operable('appearance-color-opacity'),
      };
    })()`), { mode: 'theme', picker: true, opacity: true }, 'theme mode still offers reachable native text color and opacity controls');
    const sourceColorsChecked = () => evaluate("document.getElementById('appearance-source-colors').checked");
    assert.equal(await sourceColorsChecked(), true, 'a text widget follows available source colors by default');
    const initialPickerColor = await evaluate("document.getElementById('appearance-color-picker').value");
    await setField('appearance-color-picker', initialPickerColor, 'input');
    assert.equal(await sourceColorsChecked(), true, 'selecting the same color leaves source colors enabled');
    assert.equal(await evaluate("document.getElementById('appearance-apply').disabled"), true);

    const inheritedStyles = structuredClone(styles());
    const frameRevision = host.snapshot().editor.revision;
    await setField('appearance-background-picker', '#18324a', 'input');
    await setField('appearance-background-opacity', '50', 'input');
    await setField('appearance-border-picker', '#ed9146', 'input');
    await setField('appearance-border-opacity', '25', 'input');
    const frame = { backgroundColor: '#18324a80', borderColor: '#ed914640' };
    assert.deepEqual(await evaluate(`({
      mode: document.getElementById('appearance-color-mode').value,
      backgroundColor: document.getElementById('appearance-background').value,
      borderColor: document.getElementById('appearance-border').value,
    })`), { mode: 'theme', ...frame });
    assert.equal(await sourceColorsChecked(), true);
    assert.deepEqual(styles(), inheritedStyles, 'frame color and opacity are a draft before Apply');
    await click('#appearance-apply');
    await until(() => host.snapshot().editor.revision === frameRevision + 1, 'frame committed with theme color mode');
    await until(() => evaluate("document.getElementById('appearance-apply').disabled"), 'frame save finished');
    assert.deepEqual(styles(), { ...inheritedStyles, 'song-title': { ...inheritedStyles['song-title'], ...frame } });

    const renderedFrame = destination => evaluate(`(() => {
      const surface = document.getElementById(${JSON.stringify(destination + '-preview')});
      const widget = surface.querySelector('[data-widget-id="song-title"]');
      if (surface.hidden || !widget?.getBoundingClientRect().height) return false;
      const painted = getComputedStyle(widget);
      const expected = document.createElement('span');
      expected.style.backgroundColor = ${JSON.stringify(frame.backgroundColor)};
      expected.style.boxShadow = 'inset 0 0 0 1px ' + ${JSON.stringify(frame.borderColor)};
      return painted.backgroundColor === expected.style.backgroundColor && painted.boxShadow === expected.style.boxShadow;
    })()`);
    await until(() => renderedFrame('game'), 'custom frame colors and alpha on the Game preview');
    await click('#preview-stream-tab');
    await until(() => renderedFrame('stream'), 'custom frame colors and alpha on the Stream preview');
    await click('#preview-game-tab');

    const originalGeometry = geometry(), originalStyles = structuredClone(styles()), revision = host.snapshot().editor.revision;
    await setField('appearance-entrance-animation', 'fade');
    await setField('appearance-color-picker', '#295c9b', 'input');
    await setField('appearance-color-opacity', '50', 'input');
    assert.deepEqual(await evaluate(`({
      mode: document.getElementById('appearance-color-mode').value,
      color: document.getElementById('appearance-color').value,
      opacity: document.getElementById('appearance-color-opacity').getAttribute('aria-valuetext'),
      useSourceColors: document.getElementById('appearance-source-colors').checked,
    })`), { mode: 'custom', color: '#295c9b80', opacity: '50 %', useSourceColors: false }, 'a new picker color overrides source colors in the custom draft');
    assert.equal(await evaluate(`(() => {
      const preview = document.getElementById('appearance-preview-animation');
      if (preview.disabled) return false;
      preview.click();
      const sample = document.getElementById('appearance-animation-sample');
      return !sample.hidden && (window.matchMedia('(prefers-reduced-motion: reduce)').matches
        || sample.getAnimations().some(animation => animation.id === 'widget-entrance'));
    })()`), true, 'the selected widget previews its unsaved animation inline');
    assert.deepEqual(styles(), originalStyles, 'the draft remains local before Apply');
    await click('#appearance-apply');
    await until(() => host.snapshot().editor.revision === revision + 1, 'only one appearance commit');
    await until(() => evaluate("document.getElementById('appearance-apply').disabled"), 'appearance commit finished');
    const customized = styles();
    assert.deepEqual(Object.keys(customized).filter(id => JSON.stringify(customized[id]) !== JSON.stringify(originalStyles[id])), ['song-title']);
    assert.deepEqual(customized['song-title'], {
      ...originalStyles['song-title'], colorMode: 'custom', color: '#295c9b80', entranceAnimation: 'fade',
      useSourceColors: false,
    }, 'text and animation edits preserve the rest of the widget style');
    assert.deepEqual(geometry(), originalGeometry);

    const renderedTextColor = destination => evaluate(`(() => {
      const surface = document.getElementById(${JSON.stringify(destination + '-preview')});
      const text = surface.querySelector('[data-widget-id="song-title"] .companion-widget-text');
      if (surface.hidden || !text?.textContent || !text.getBoundingClientRect().height) return false;
      const painted = getComputedStyle(text);
      const expected = document.createElement('span');
      expected.style.color = '#295c9b80';
      return painted.color === expected.style.color && painted.webkitTextFillColor === expected.style.color;
    })()`);
    await until(() => renderedTextColor('game'), 'custom color and alpha on the actual Game preview glyphs');
    await click('#preview-stream-tab');
    await until(() => renderedTextColor('stream'), 'custom color and alpha on the actual Stream preview glyphs');
    await click('#preview-game-tab');
    await until(() => evaluate("!document.getElementById('appearance-source-colors').disabled"), 'text source control ready');
    await click('#appearance-source-colors');
    assert.equal(await sourceColorsChecked(), true);
    assert.deepEqual(styles(), customized, 'the source color choice is a draft until Apply');
    await click('#appearance-apply');
    await until(() => host.snapshot().editor.revision === revision + 2, 'source preference saved in one change');
    const changed = styles();
    assert.deepEqual(changed, {
      ...customized,
      'song-title': { ...customized['song-title'], useSourceColors: true },
    }, 'restoring source colors preserves the saved custom fallback and animation');
    await until(() => renderedTextColor('game'), 'the saved custom color still renders for song text without a source color');
    assert.deepEqual(geometry(), originalGeometry);

    await host.flushPortableConfiguration();
    const disk = JSON.parse(fs.readFileSync(path.join(directory, 'companion', 'settings.json'), 'utf8'));
    assert.deepEqual(disk.widgets.find(widget => widget.id === 'song-title').style, changed['song-title']);

    await setField('appearance-color-mode', 'theme');
    await click('#appearance-apply');
    await until(() => host.snapshot().editor.revision === revision + 3, 'text returned to theme');
    await until(() => evaluate("document.getElementById('appearance-apply').disabled"), 'theme text save finished');
    const themeTextStyles = styles();
    assert.equal(themeTextStyles['song-title'].colorMode, 'theme');
    assert.equal(themeTextStyles['song-title'].useSourceColors, true);
    assert.equal(themeTextStyles['song-title'].backgroundColor, frame.backgroundColor);
    assert.equal(themeTextStyles['song-title'].borderColor, frame.borderColor);
    assert.equal(themeTextStyles['song-title'].entranceAnimation, 'fade');

    const motionMode = 'appearance-entrance-animation';
    const motionLoop = 'appearance-animation-loop';
    const motionSpeed = 'appearance-animation-speed';
    const effects = () => evaluate(`Array.from(document.getElementById(${JSON.stringify(motionMode)}).options)
      .filter(option => !option.disabled && !option.hidden).map(option => option.value)`);
    assert.deepEqual((await effects()).slice(-3), ['pulse', 'sway', 'bounce']);
    await setField(motionMode, 'bounce');
    await click('#' + motionLoop);
    await setField(motionSpeed, '1.5', 'input');
    assert.deepEqual(styles(), themeTextStyles, 'motion choices remain a draft until Apply');
    await click('#appearance-preview-animation');
    const loopPreview = () => evaluate(`(() => {
      const sample = document.getElementById('appearance-animation-sample');
      const motion = sample.getAnimations().find(animation => animation.id === 'widget-text-loop');
      return matchMedia('(prefers-reduced-motion: reduce)').matches
        ? !motion : motion?.effect.getTiming().iterations === Infinity && motion?.effect.getTiming().duration === 1000;
    })()`);
    await until(loopPreview, 'animation preview repeats at 1.5× speed');
    await click('#appearance-apply');
    await until(() => host.snapshot().editor.revision === revision + 4, 'animation options saved in one change');
    await until(() => evaluate("document.getElementById('appearance-apply').disabled"), 'animation save finished');
    const motionStyles = styles();
    assert.deepEqual(motionStyles, {
      ...themeTextStyles,
      'song-title': { ...themeTextStyles['song-title'], entranceAnimation: 'bounce', animationLoop: true, animationSpeed: 1.5 },
    });
    await click('#appearance-preview-animation');
    await until(loopPreview, 'saved repeat and speed remain available in the appearance preview');
    await evaluate("document.getElementById('builder-appearance').open = false");
    await until(() => evaluate("!document.getElementById('appearance-animation-sample').getAnimations().length"), 'closing the inspector stops its continuous preview');

    await evaluate(`document.querySelector('#builder-list [data-select-widget-id="song-artist"]').dispatchEvent(
      new MouseEvent('click', { bubbles: true, ctrlKey: true }))`);
    assert.equal(await evaluate(`document.querySelectorAll('#builder-list [aria-selected="true"]').length`), 2);
    assert.equal((await dockState()).shown, false, 'group selection does not edit appearance');
    await click('#builder-select-none');
    const position = await evaluate(`(() => {
      const box = document.querySelector('#builder-canvas [data-builder-widget-id="song-artist"]');
      box.scrollIntoView({ block: 'center', behavior: 'instant' });
      const area = box.getBoundingClientRect();
      const point = { x: Math.round(area.left + area.width / 2), y: Math.round(area.top + area.height / 2) };
      if (!box.contains(document.elementFromPoint(point.x, point.y))) throw Error('The artist no longer has a clickable canvas target');
      return point;
    })()`);
    contents.focus();
    for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) {
      contents.sendInputEvent({ type, ...position, ...(type === 'mouseMove' ? {} : { button: 'left', clickCount: 1 }) });
    }
    await until(() => evaluate(`document.querySelector('#builder-list [data-select-widget-id="song-artist"]').getAttribute('aria-selected') === 'true'`), 'artist selected on canvas');
    await evaluate("document.getElementById('builder-appearance').open = true");
    await until(async () => {
      const state = await dockState();
      return state.current === 'song-artist' && state.docked;
    }, 'canvas selection docks the artist');
    assert.deepEqual(geometry(), originalGeometry);
    assert.deepEqual(styles(), motionStyles);

    await click('#open-widget-animations');
    await until(() => evaluate(`document.querySelector('#ch-bloom-dialog:modal')?.contains(document.getElementById('widget-appearance-editor'))
      && document.activeElement.id === 'appearance-entrance-animation'
      && document.getElementById('appearance-widget').getBoundingClientRect().height > 0
      && document.querySelector('.ch-bloom-form').getAttribute('aria-busy') === 'false'`), 'shared editor restored to the modal');
    await click('#ch-bloom-close');
    await until(async () => {
      const state = await dockState();
      return state.current === 'song-artist' && state.docked;
    }, 'same selection redocked after closing');
    await evaluate("document.getElementById('builder-appearance').open = true");

    await click('#builder-list [data-select-widget-id="song-artwork"]');
    await until(async () => (await dockState()).current === 'song-artwork', 'artwork appearance docked');
    assert.deepEqual(await effects(), ['none', 'fade', 'slide-up', 'zoom-in']);
    await setField(motionMode, 'fade');
    assert.equal(await evaluate(`document.getElementById(${JSON.stringify(motionLoop)}).disabled`), true, 'artwork offers single entrances');
    await setField(motionSpeed, '1.25', 'input');
    await setField('appearance-background', frame.backgroundColor, 'input');
    await setField('appearance-border', frame.borderColor, 'input');
    const artRevision = host.snapshot().editor.revision;
    await click('#appearance-apply');
    await until(() => host.snapshot().editor.revision === artRevision + 1, 'artwork frame and single entrance saved');
    await until(() => evaluate("!document.getElementById('appearance-reset').disabled"), 'artwork frame reset available');
    assert.deepEqual(styles()['song-artwork'], {
      ...motionStyles['song-artwork'], entranceAnimation: 'fade', animationSpeed: 1.25, ...frame,
    });
    await click('#appearance-reset');
    await until(() => host.snapshot().editor.revision === artRevision + 2, 'artwork frame returned to default');
    assert.equal(styles()['song-artwork'].backgroundColor, undefined);
    assert.equal(styles()['song-artwork'].borderColor, undefined);
    assert.equal(styles()['song-artwork'].entranceAnimation, 'fade');
    assert.equal(styles()['song-artwork'].animationSpeed, 1.25);

    view.setBounds({ x: 0, y: 0, width: 390, height: 720 });
    await until(() => evaluate('innerWidth === 390'), 'narrow layout');
    assert.equal(await evaluate(`(() => {
      const ids = Array.from(document.querySelectorAll('[id^="appearance-"], #widget-appearance-editor'), element => element.id);
      return ids.length === new Set(ids).size && document.documentElement.scrollWidth <= innerWidth + 1;
    })()`), true, 'the narrow editor fits its viewport and shares unique controls');

    assert.deepEqual(externalRequests, []);
    assert.deepEqual(rendererErrors, []);
    console.log(JSON.stringify({ result: 'WIDGET_ANIMATION_SHORTCUT_OK', inlineEditor: true, renderedTextColor: true, renderedFrame: true, motionOptions: true, artworkFrame: true, packed: Boolean(archive), directory }));
    exitCode = 0;
  } catch (error) {
    console.error(error.stack || error);
  } finally {
    clearTimeout(watchdog);
    try { await bloom?.dispose(); await host?.dispose(); } finally {
      if (owner && !owner.isDestroyed()) owner.destroy();
      disposeMaintenance();
      app.exit(exitCode);
    }
  }
});
