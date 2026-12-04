const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createDocument, tick } = require('./floating-panel-dom.cjs');

const modules = Promise.all([
  import('../companion/dist/overlay/stream/StreamConfig.js'),
  import('../companion/dist/widgets/engine/WidgetRenderer.js'),
  import('../companion/dist/widgets/core/registerCoreWidgets.js'),
  import('../companion/dist/themes/ThemeService.js'),
]).then(values => Object.assign({}, ...values));

function state(api) {
  const widgets = api.createDefaultWidgets();
  return {
    gameplay: { state: 'playing', isChartActive: true },
    nowPlaying: { title: 'Everlong', artist: 'Foo Fighters', charter: 'ExampleCharter', instrument: 'Guitar', difficulty: 'Expert' },
    serviceHealth: {}, widgets: { instances: widgets }, theme: api.createDefaultTheme(), stream: api.createDefaultStream(widgets),
  };
}

test('stream defaults clone all current widget positions with a complete 1280x720 logical layout', async () => {
  const api = await modules;
  const widgets = api.createDefaultWidgets();
  const stream = api.createDefaultStream(widgets);
  assert.equal(stream.port, 38473);
  assert.deepEqual(stream.canvas, { width: 1280, height: 720, fps: 60 });
  assert.deepEqual(stream.layout, widgets.map(widget => ({ id: widget.id, ...widget.position, ...widget.size })));
  stream.layout[0].x = 400;
  assert.equal(widgets[0].position.x, 48);
  widgets[1].position.x = 800;
  assert.equal(stream.layout[1].x, 48);
  assert.deepEqual(api.createDefaultStream([]).layout, []);
});

test('stream schema accepts supported resolution and frame-rate choices without rescaling layout', async () => {
  const api = await modules;
  const widgets = api.createDefaultWidgets();
  const original = api.createDefaultStream(widgets);
  for (const [width, height] of [[1280, 720], [1920, 1080], [2560, 1440], [3840, 2160], [1080, 1920], [320, 180], [7680, 4320]]) {
    for (const fps of [30, 60]) {
      const stream = api.validateStream({ ...original, canvas: { width, height, fps } }, widgets);
      assert.deepEqual(stream.canvas, { width, height, fps });
      assert.deepEqual(stream.layout, original.layout);
    }
  }
  for (const port of [1024, 65535]) assert.equal(api.validateStream({ ...original, port }, widgets).port, port);
});

test('stream schema rejects unknown fields, partial or duplicate layouts and unsupported values', async () => {
  const api = await modules;
  const widgets = api.createDefaultWidgets();
  const original = api.createDefaultStream(widgets);
  for (const mutate of [
    stream => { delete stream.port; },
    stream => { stream.port = 1023; }, stream => { stream.port = 65536; }, stream => { stream.port = 30000.5; }, stream => { stream.port = '38473'; },
    stream => { stream.host = '0.0.0.0'; }, stream => { stream.canvas.extra = true; },
    stream => { stream.canvas.width = 319; }, stream => { stream.canvas.width = 7681; }, stream => { stream.canvas.width = NaN; }, stream => { stream.canvas.width = 1280.5; },
    stream => { stream.canvas.height = 179; }, stream => { stream.canvas.height = 4321; }, stream => { stream.canvas.height = Infinity; },
    stream => { stream.canvas.fps = 0; }, stream => { stream.canvas.fps = 120; }, stream => { stream.canvas.fps = '60'; },
    stream => { delete stream.layout; }, stream => { stream.layout.pop(); }, stream => { stream.layout.push(stream.layout[0]); },
    stream => { stream.layout[1] = stream.layout[0]; }, stream => { stream.layout[0].id = 'unknown'; }, stream => { stream.layout[0].enabled = true; },
    stream => { stream.layout[0].x = -1; }, stream => { stream.layout[0].x = 1280; }, stream => { stream.layout[0].y = 720; },
    stream => { stream.layout[0].width = 23; }, stream => { stream.layout[0].width = 1281; }, stream => { stream.layout[0].height = 15; },
    stream => { stream.layout[0].x = NaN; }, stream => { stream.layout[0].height = Infinity; }, stream => { stream.layout[0].width = '200'; },
  ]) {
    const invalid = structuredClone(original); mutate(invalid);
    assert.throws(() => api.validateStream(invalid, widgets));
  }
  for (const value of [null, {}, [], false]) assert.throws(() => api.validateStream(value, widgets));
  assert.throws(() => api.validateStream(original, [...widgets, widgets[0]]));
});

test('stream schema normalizes layout order, preserves fractional geometry and isolates returned objects', async () => {
  const api = await modules;
  const widgets = api.createDefaultWidgets();
  const original = api.createDefaultStream(widgets);
  original.layout[0] = { id: widgets[0].id, x: 1255.5, y: 703.5, width: 24.5, height: 16.5 };
  original.layout.reverse();
  const validated = api.validateStream(original, widgets);
  assert.deepEqual(validated.layout.map(item => item.id), widgets.map(widget => widget.id));
  assert.deepEqual(validated.layout[0], { id: widgets[0].id, x: 1255.5, y: 703.5, width: 24.5, height: 16.5 });
  validated.layout[0].x = 100;
  validated.canvas.width = 1920;
  assert.equal(original.layout[4].x, 1255.5);
  assert.equal(original.canvas.width, 1280);
});

test('stream state projection replaces geometry only and cannot mutate game rectangles', async () => {
  const api = await modules;
  const original = state(api);
  original.widgets.instances[0].visibility = { game: false, stream: true };
  original.stream.layout[0] = { id: 'song-title', x: 400, y: 200, width: 500, height: 90 };
  const before = structuredClone(original);
  const projected = api.projectStreamState(original);
  assert.notEqual(projected, original);
  assert.deepEqual(projected.widgets.instances[0].position, { x: 400, y: 200 });
  assert.deepEqual(projected.widgets.instances[0].size, { width: 500, height: 90 });
  for (const key of ['id', 'type', 'enabled', 'visibility', 'gameplayVisibility', 'style', 'config']) {
    assert.deepEqual(projected.widgets.instances[0][key], original.widgets.instances[0][key]);
  }
  assert.equal(projected.theme, original.theme);
  assert.equal(projected.gameplay, original.gameplay);
  assert.equal(projected.nowPlaying, original.nowPlaying);
  assert.deepEqual(original, before);
  projected.widgets.instances[0].position.x = 0;
  projected.widgets.instances[0].size.width = 24;
  assert.deepEqual(original.widgets.instances[0].position, before.widgets.instances[0].position);
  assert.deepEqual(original.stream.layout[0], before.stream.layout[0]);
});

test('missing stream settings fall back to cloned game geometry for older in-memory snapshots', async () => {
  const api = await modules;
  const original = state(api);
  delete original.stream;
  const projected = api.projectStreamState(original);
  assert.deepEqual(projected.widgets.instances, original.widgets.instances);
  assert.notEqual(projected.widgets.instances[0], original.widgets.instances[0]);
  assert.notEqual(projected.widgets.instances[0].position, original.widgets.instances[0].position);
  assert.equal(original.stream, undefined);
});

test('projected stream preview uses stream visibility and independent layout while retaining gameplay rules', async () => {
  const api = await modules;
  const original = state(api);
  const renderer = new api.WidgetRenderer(api.createDefaultRegistry());
  original.widgets.instances[0].visibility = { game: false, stream: true };
  original.widgets.instances[1].visibility = { game: true, stream: false };
  original.widgets.instances[2].visibility = { game: true, stream: true };
  original.widgets.instances[3].visibility = { game: false, stream: true };
  original.widgets.instances[3].enabled = false;
  original.widgets.instances[4].visibility = { game: false, stream: false };
  original.stream.layout[0].x = 320;
  const game = renderer.renderWidgetModels(original, 'game');
  const stream = renderer.renderWidgetModels(api.projectStreamState(original), 'stream');
  assert.deepEqual(game.map(item => item.type), ['song.artist', 'song.charter']);
  assert.deepEqual(stream.map(item => item.type), ['song.title', 'song.charter']);
  assert.equal(stream[0].position.x, 320);
  assert.equal(original.widgets.instances[0].position.x, 48);
  for (const gameplay of ['idle', 'menu', 'loading', 'playing', 'paused', 'results']) {
    original.gameplay = { state: gameplay, isChartActive: gameplay === 'playing' || gameplay === 'paused' };
    assert.equal(renderer.renderWidgetModels(api.projectStreamState(original), 'stream').length, ['playing', 'paused'].includes(gameplay) ? 2 : 0, gameplay);
  }
  original.gameplay = { state: 'playing', isChartActive: true };
  original.nowPlaying.title = undefined;
  assert.deepEqual(renderer.renderWidgetModels(api.projectStreamState(original), 'stream').map(item => item.type), ['song.charter']);
});

async function controlsFixture(t) {
  const api = await modules, { StreamControls } = await import('../companion/dist/settings/StreamControls.js');
  const document = createDocument(), root = document.createElement('main'), panel = document.createElement('section');
  panel.id = 'stream-panel'; root.append(panel);
  const html = readFileSync(require.resolve('../companion/ui/index.html'), 'utf8');
  for (const [, tag, id] of html.matchAll(/<(\w+)\b[^>]*\bid="(stream-[^"]+)"/g)) {
    if (id === panel.id) continue;
    const element = document.createElement(tag); element.id = id; panel.append(element);
  }
  const originalQueryAll = panel.querySelectorAll.bind(panel);
  panel.querySelectorAll = selector => selector.split(',').flatMap(part => originalQueryAll(part.trim()));
  const calls = [], controls = new StreamControls({ root, command: (name, payload) => new Promise(resolve => calls.push({ name, payload, resolve })) });
  t.after(() => controls.dispose());
  const snapshot = { state: state(api), editor: { revision: 9, canUndo: false, canRedo: false }, stream: { enabled: false, url: null, clients: 0, error: null },
    captureWindows: { catalogue: { canOpen: true, title: 'ChartsHub — Mini Catalogue' }, filters: { canOpen: true, title: 'ChartsHub — Filtres du jeu' }, player: { canOpen: true, title: 'ChartsHub — Lecteur Songs' } } };
  return { document, root, controls, calls, snapshot, html, get: selector => root.querySelector(selector) };
}

test('OBS checkbox changes only its destination and preserves all existing result/menu states', async t => {
  const ui = await controlsFixture(t), initial = structuredClone(ui.snapshot);
  const widget = ui.snapshot.state.widgets.instances[0];widget.gameplayVisibility = ['idle', 'menu', 'loading', 'playing', 'paused', 'results'];
  const phases = [...widget.gameplayVisibility];ui.snapshot.state.gameplay = { state: 'results', isChartActive: false };
  ui.controls.update(ui.snapshot);
  const checkbox = Array.from(ui.get('#stream-widget-visibility').children).map(label => label.children[0]).find(input => input.dataset.streamWidgetId === widget.id);checkbox.checked = !widget.visibility.stream;checkbox.dispatchEvent(new Event('change'));
  assert.equal(ui.calls.length, 1);assert.equal(ui.calls[0].name, 'widget.visibility');
  assert.deepEqual(ui.calls[0].payload, { revision: 9, id: widget.id, game: widget.visibility.game, stream: !widget.visibility.stream });
  assert.equal(Object.hasOwn(ui.calls[0].payload, 'gameplayVisibility'), false);
  assert.deepEqual(widget.gameplayVisibility, phases);assert.deepEqual(widget.position, initial.state.widgets.instances[0].position);
  ui.calls[0].resolve({ ok: true });await tick();assert.equal(checkbox.disabled, false);
});

test('OBS native window controls remain unavailable until each host permission is explicitly ready', async t => {
  const ui = await controlsFixture(t);
  const forceClick = name => ui.get('#stream-open-' + name).dispatchEvent(new Event('click'));
  for (const name of ['catalogue', 'filters', 'player']) { assert.equal(ui.get('#stream-open-' + name).disabled, true); forceClick(name); }
  assert.equal(ui.calls.length, 0);
  for (const captureWindows of [undefined, {}, { catalogue: { canOpen: false, title: 'Catalogue' }, filters: { canOpen: false, title: 'Filters' } }]) {
    ui.controls.update({ ...ui.snapshot, captureWindows });
    for (const name of ['catalogue', 'filters', 'player']) { assert.equal(ui.get('#stream-open-' + name).disabled, true); forceClick(name); }
  }
  ui.controls.update({ ...ui.snapshot, captureWindows: { catalogue: { canOpen: true, title: 'Catalogue' } } });
  assert.equal(ui.get('#stream-open-catalogue').disabled, false); assert.equal(ui.get('#stream-open-filters').disabled, true);
  forceClick('filters'); assert.equal(ui.calls.length, 0);
  ui.controls.update({ ...ui.snapshot, captureWindows: { filters: { canOpen: true, title: 'Filters' } } });
  assert.equal(ui.get('#stream-open-catalogue').disabled, true); assert.equal(ui.get('#stream-open-filters').disabled, false);
  forceClick('catalogue'); assert.equal(ui.calls.length, 0, 'rendering availability never opens a window or starts a stream');
  ui.controls.update({ ...ui.snapshot, captureWindows: { player: { canOpen: true, title: 'Player' } } });
  assert.equal(ui.get('#stream-open-player').disabled, false); assert.equal(ui.get('#stream-open-catalogue').disabled, true);
  forceClick('filters'); assert.equal(ui.calls.length, 0);
});

test('Stream counter names only widget connections while independent media URLs are available',async t=>{
 const ui=await controlsFixture(t),snapshot={...ui.snapshot,stream:{...ui.snapshot.stream,clients:0,backgroundUrl:'http://127.0.0.1/background',videoUrl:'http://127.0.0.1/video'}};
 ui.controls.update(snapshot);assert.equal(ui.get('#stream-clients').textContent,'Connexions aux widgets : 0');
 ui.document.documentElement.lang='en';ui.controls.update(snapshot);assert.equal(ui.get('#stream-clients').textContent,'Widget connections: 0');
 ui.controls.update({...snapshot,stream:{...snapshot.stream,clients:2}});assert.equal(ui.get('#stream-clients').textContent,'Widget connections: 2');
});

test('OBS opens only the selected existing native window and preserves stream/game settings', async t => {
  const ui = await controlsFixture(t), before = structuredClone(ui.snapshot);
  ui.controls.update(ui.snapshot);
  assert.equal(ui.get('#stream-enabled').checked, false);
  assert.equal(ui.get('#stream-copy-url').disabled, true);
  ui.get('#stream-open-catalogue').click();
  assert.deepEqual(ui.calls.map(({ name, payload }) => ({ name, payload })), [{ name: 'catalogue.widget', payload: { enabled: true } }]);
  assert.equal(ui.get('#stream-open-catalogue').disabled, true); assert.equal(ui.get('#stream-open-filters').disabled, true);
  ui.get('#stream-open-filters').dispatchEvent(new Event('click')); assert.equal(ui.calls.length, 1, 'pending opening is not duplicated');
  ui.calls[0].resolve({ ok: false }); await tick();
  assert.equal(ui.get('#stream-feedback').attributes['is-error'], true);
  assert.equal(ui.get('#stream-open-filters').disabled, false);
  ui.get('#stream-open-filters').click();
  assert.deepEqual(ui.calls[1].payload, { enabled: true }); assert.equal(ui.calls[1].name, 'filters.widget');
  ui.calls[1].resolve({ ok: true }); await tick();
  assert.match(ui.get('#stream-feedback').textContent, /Fenêtre ouverte/);
  ui.get('#stream-open-player').click(); assert.equal(ui.calls[2].name, 'capture.player'); assert.deepEqual(ui.calls[2].payload, {});
  assert.equal(ui.get('#stream-open-player').disabled, true);
  ui.get('#stream-open-player').dispatchEvent(new Event('click')); assert.equal(ui.calls.length, 3);
  ui.calls[2].resolve({ ok: true }); await tick();
  assert.match(ui.get('#stream-feedback').textContent, /Fenêtre ouverte/);
  assert.deepEqual(ui.snapshot, before, 'opening windows cannot change song visibility, effects or stream activation');
  assert.equal(ui.get('#stream-enabled').checked, false);
});

test('OBS capture guidance changes language but retains exact native titles and never injects HTML', async t => {
  const ui = await controlsFixture(t); ui.controls.update(ui.snapshot);
  assert.equal(ui.get('#stream-open-catalogue').textContent, 'Ouvrir le Catalogue');
  assert.match(ui.get('#stream-browser-heading').textContent, /Widgets du morceau/);
  assert.match(ui.get('#stream-window-instructions').textContent, /Capture de fenêtre/);
  ui.document.documentElement.lang = 'en'; ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  assert.equal(ui.get('#stream-open-catalogue').textContent, 'Open Catalogue');
  assert.equal(ui.get('#stream-open-filters').textContent, 'Open Filters');
  assert.equal(ui.get('#stream-open-player').textContent, 'Open Player');
  assert.match(ui.get('#stream-browser-heading').textContent, /Browser Source/);
  assert.match(ui.get('#stream-window-instructions').textContent, /Window Capture/);
  assert.equal(ui.get('#stream-catalogue-window-title').textContent, 'ChartsHub — Mini Catalogue');
  assert.equal(ui.get('#stream-filters-window-title').textContent, 'ChartsHub — Filtres du jeu');
  assert.equal(ui.get('#stream-player-window-title').textContent, 'ChartsHub — Lecteur Songs');
  ui.controls.update({ ...ui.snapshot, captureWindows: { catalogue: { canOpen: false, title: '<img src=x onerror=unsafe()>' } } });
  assert.equal(ui.get('#stream-catalogue-window-title').textContent, '<img src=x onerror=unsafe()>');
  assert.match(ui.get('#stream-window-status').textContent, /Catalogue is currently unavailable/);
  assert.match(ui.get('#stream-window-status').textContent, /Filters are unavailable/);
  ui.document.documentElement.lang = 'fr'; ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  assert.match(ui.get('#stream-window-status').textContent, /Catalogue indisponible/);
  assert.equal(ui.calls.length, 0);
  assert.match(ui.html, /id="stream-open-catalogue"[^>]*aria-describedby="stream-catalogue-window-title"/);
  assert.match(ui.html, /id="stream-open-filters"[^>]*aria-describedby="stream-filters-window-title"/);
  assert.match(ui.html, /id="stream-open-player"[^>]*aria-describedby="stream-player-window-title"/);
});

test('TikTok direct links copy exactly the chosen source from one control', async t => {
  const ui = await controlsFixture(t);
  const select = ui.get('#stream-tiktok-link-kind');
  const button = ui.get('#stream-copy-tiktok-link');
  const lyricsHelp = ui.get('#stream-tiktok-link-lyrics-help');
  const choose = kind => { select.value = kind; select.dispatchEvent(new Event('change')); };
  const forceCopy = () => button.dispatchEvent(new Event('click'));
  choose('overlay'); forceCopy();
  assert.equal(button.disabled, true);
  assert.equal(ui.calls.length, 0);
  const snapshot = {
    ...ui.snapshot,
    captureWindows: { ...ui.snapshot.captureWindows, tiktok: { canOpen: true, title: 'Widget capture' } },
    songRequests: { enabled: true, bridge: { enabled: true, overlayUrl: null } },
    sessionWidgets: { settings: { shareChat: true, shareActivity: true } },
    inputViewer: { available: true },
    gameWidgets: { supported: true, accuracy: false, lyrics: false, connected: false },
  };
  snapshot.state.widgets.instances.find(widget => widget.type === 'song.instrument').enabled = false;
  ui.controls.update(snapshot);
  assert.match(ui.get('#stream-tiktok-link-instructions').textContent, /Ajouter une source → Lien/);
  assert.match(ui.get('#stream-tiktok-link-instructions').textContent, /ajoutez chaque widget séparément/);
  assert.equal(button.textContent, 'Copier le lien TikTok');
  assert.equal(ui.get('#stream-tiktok-link-option-lyrics').textContent, 'Paroles synchronisées');
  assert.doesNotMatch(ui.html, /id="stream-tiktok-link-option-(?:background|video)"/);
  assert.ok(ui.html.indexOf('id="stream-copy-tiktok-link"') < ui.html.indexOf('id="stream-open-tiktok"'));
  assert.equal(ui.get('#stream-enabled').checked, false);
  const sources = [
    'overlay', 'title', 'artist', 'charter', 'instrument', 'difficulty', 'artwork',
    'accuracy', 'lyrics', 'chat', 'activity', 'requests', 'input-viewer',
  ];
  const activationLabels = {
    accuracy: 'Activer Accuracy et copier le lien',
    lyrics: 'Activer les paroles et copier le lien',
    instrument: 'Activer le widget et copier le lien',
  };
  for (const [index, kind] of sources.entries()) {
    choose(kind);
    assert.equal(button.disabled, false, kind);
    assert.ok(ui.get('#stream-tiktok-link-option-' + kind).textContent, kind);
    assert.equal(lyricsHelp.hidden, kind !== 'lyrics', kind);
    assert.equal(button.textContent, activationLabels[kind] ?? 'Copier le lien TikTok');
    button.click();
    assert.equal(button.disabled, true);
    forceCopy();
    assert.equal(ui.calls.length, index + 1);
    const { name, payload, resolve } = ui.calls[index];
    assert.deepEqual({ name, payload }, { name: 'stream.copyTikTokUrl', payload: { kind } });
    resolve({ ok: true }); await tick();
    assert.match(ui.get('#stream-tiktok-link-feedback').textContent, /Lien copié/);
    assert.equal(ui.get('#stream-feedback').textContent, '');
  }
  for (const kind of ['constructor', 'background', 'video']) {
    choose(kind); forceCopy();
    assert.equal(button.disabled, true, kind);
    assert.equal(ui.calls.length, sources.length);
  }
  ui.document.documentElement.lang = 'en';
  ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  assert.equal(button.textContent, 'Copy TikTok link');
  assert.equal(ui.get('#stream-tiktok-link-option-lyrics').textContent, 'Synchronized lyrics');
  choose('lyrics');
  assert.equal(button.textContent, 'Enable lyrics and copy link');
  assert.match(lyricsHelp.textContent, /enables synchronized lyrics before copying/);
  assert.equal(ui.get('#stream-tiktok-link-option-chat').textContent, 'Multistream chat');
  assert.equal(ui.get('#stream-tiktok-link-option-artwork').textContent, 'Album artwork');
  choose('accuracy');
  assert.equal(button.textContent, 'Enable Accuracy and copy link');
  ui.controls.update({ ...snapshot, gameWidgets: { ...snapshot.gameWidgets, supported: false } });
  assert.equal(button.disabled, true);
  assert.match(ui.get('#stream-tiktok-link-availability').textContent, /Accuracy requires the Clone Hero Widgets module on Windows/);
  assert.match(ui.get('#stream-tiktok-link-instructions').textContent, /Add a source → Link/);
  const runtime = require('../assets/locale-runtime.js');
  const previousLocale = globalThis.ChartshubDesktopLocale;
  globalThis.ChartshubDesktopLocale = { runtime, pair: (fr, en, values, locale) => runtime.pair(locale, fr, en, values) };
  try {
    choose('artwork');
    for (const [locale, artwork, copyLabel] of [
      ['es-MX', 'Portada del álbum', 'Copiar enlace de TikTok'],
      ['ja', 'アルバムアート', 'TikTok 用のリンクをコピー'],
      ['zh-Hans', '专辑封面', '复制 TikTok 链接'],
    ]) {
      runtime.installPack(require('../assets/locale.' + locale + '.json'));
      ui.document.documentElement.lang = locale;
      ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
      assert.equal(ui.get('#stream-tiktok-link-option-artwork').textContent, artwork);
      assert.equal(button.textContent, copyLabel);
    }
  } finally {
    globalThis.ChartshubDesktopLocale = previousLocale;
  }
});

test('TikTok lyrics explain why an active source is still blank and surface copy results', async t => {
  const ui = await controlsFixture(t);
  const { createGameplayWidgets } = await import('../companion/dist/widgets/core/Gameplay/GameplayWidgets.js');
  const select = ui.get('#stream-tiktok-link-kind');
  const button = ui.get('#stream-copy-tiktok-link');
  const hint = ui.get('#stream-tiktok-link-lyrics-help');
  const lyrics = createGameplayWidgets().find(widget => widget.type === 'song.lyrics');
  ui.snapshot.state.widgets.instances.push(lyrics);
  const gameWidgets = { supported: true, lyrics: true, connected: false };
  ui.controls.update({ ...ui.snapshot, gameWidgets });
  select.value = 'lyrics'; select.dispatchEvent(new Event('change'));
  lyrics.enabled = false;
  ui.controls.update({ ...ui.snapshot, gameWidgets });
  assert.equal(button.textContent, 'Activer les paroles et copier le lien');
  lyrics.enabled = true;
  lyrics.visibility.stream = false;
  ui.controls.update({ ...ui.snapshot, gameWidgets });
  assert.equal(button.textContent, 'Copier le lien TikTok');
  assert.match(hint.textContent, /En attente du module Widgets/);
  gameWidgets.connected = true;
  const visuals = { state: 'ready', hasLyrics: true, clockReady: true };
  ui.controls.update({ ...ui.snapshot, gameWidgets, visuals });
  assert.match(hint.textContent, /En attente de la prochaine phrase/);
  ui.snapshot.state.lyrics = { current: 'Everlong', next: null };
  ui.controls.update({ ...ui.snapshot, gameWidgets, visuals });
  assert.equal(hint.hidden, true);
  button.click();
  const error = 'Lien copié. ChartsHub n’a pas pu mémoriser les réglages.';
  ui.calls[0].resolve({ ok: false, error }); await tick();
  assert.equal(ui.get('#stream-tiktok-link-feedback').textContent, error);
});

test('TikTok chat, activity and requests keep their existing consent and availability requirements', async t => {
  const ui = await controlsFixture(t);
  const select = ui.get('#stream-tiktok-link-kind');
  const button = ui.get('#stream-copy-tiktok-link');
  const hint = ui.get('#stream-tiktok-link-availability');
  const snapshot = {
    ...ui.snapshot,
    captureWindows: { ...ui.snapshot.captureWindows, tiktok: { canOpen: true, title: 'Widget capture' } },
    songRequests: { enabled: true, bridge: { enabled: false, overlayUrl: null } },
    sessionWidgets: { settings: { shareChat: false, shareActivity: false } },
    inputViewer: { available: false },
  };
  ui.controls.update(snapshot);
  for (const [kind, reason] of [
    ['chat', /partage du chat/], ['activity', /partage de l’activité/],
    ['requests', /réception dans Demandes/], ['input-viewer', /Input Viewer est indisponible/],
  ]) {
    select.value = kind; select.dispatchEvent(new Event('change'));
    assert.equal(button.disabled, true);
    assert.equal(hint.hidden, false);
    assert.match(hint.textContent, reason);
    button.dispatchEvent(new Event('click'));
  }
  assert.equal(ui.calls.length, 0);
  select.value = 'chat'; select.dispatchEvent(new Event('change'));
  const chatEnabled = { ...snapshot, sessionWidgets: { settings: { shareChat: true, shareActivity: false } } };
  ui.controls.update(chatEnabled);
  assert.equal(button.disabled, false);
  assert.equal(hint.hidden, true);
  button.click();
  ui.controls.update({ ...chatEnabled, captureWindows: {} });
  ui.calls[0].resolve({ ok: false });
  await tick();
  assert.equal(button.disabled, true);
  assert.match(hint.textContent, /source est indisponible/);
  assert.match(ui.get('#stream-tiktok-link-feedback').textContent, /Impossible de copier/);
});

test('TikTok capture opens while the Stream server is off and offers three chroma key colors', async t => {
  const ui = await controlsFixture(t);
  const button = ui.get('#stream-open-tiktok'), chroma = ui.get('#stream-tiktok-chroma-color');
  ui.controls.update(ui.snapshot);
  assert.equal(button.disabled, true);
  assert.equal(chroma.disabled, true);
  button.dispatchEvent(new Event('click'));
  assert.equal(ui.calls.length, 0);
  const title = 'ChartsHub — Stream Widgets';
  ui.controls.update({ ...ui.snapshot, captureWindows: { tiktok: { canOpen: true, title } } });
  assert.equal(button.disabled, false);
  assert.equal(chroma.disabled, false);
  assert.match(ui.html, /id="stream-tiktok-chroma-color"[^>]*><option[^>]*value="dark"/);
  assert.equal(ui.get('#stream-enabled').checked, false);
  assert.equal(ui.get('#stream-copy-url').disabled, true);
  assert.equal(ui.get('#stream-tiktok-window-title').textContent, title);
  assert.match(ui.get('#stream-tiktok-instructions').textContent, /Capture de fenêtre.*widgets ChartsHub.*fond uni/);
  assert.match(ui.get('#stream-tiktok-instructions').textContent, /Réduisez la fenêtre principale de ChartsHub.*fenêtre de capture ouverte.*derrière le jeu/);
  assert.doesNotMatch(ui.get('#stream-tiktok-instructions').textContent, /URL|lien local|« Lien »/);
  assert.equal(ui.get('#stream-tiktok-chroma-label').textContent, 'Fond de capture');
  assert.match(ui.get('#stream-tiktok-chroma-help').textContent, /couleur de fond différente de celle du texte/);
  assert.match(ui.html, /id="stream-tiktok-chroma-color"[^>]*aria-describedby="stream-tiktok-chroma-help"/);
  assert.equal(ui.get('#stream-tiktok-obs-summary').textContent, 'Garder toutes les couleurs avec OBS');
  assert.match(ui.get('#stream-tiktok-obs-instructions').textContent, /Source navigateur.*fond est transparent.*sans clé chroma.*projecteur fenêtré.*Capture de fenêtre.*OBS Virtual Camera/);
  assert.match(ui.html, /id="stream-url"[^>]*readonly/);
  button.click();
  assert.equal(ui.calls.length, 1);
  assert.deepEqual({ name: ui.calls[0].name, payload: ui.calls[0].payload }, { name: 'capture.tiktok', payload: {} });
  ui.calls[0].resolve({ ok: true });
  await tick();
  assert.match(ui.get('#stream-feedback').textContent, /Capture de fenêtre/);
  for (const [color, label] of [['green', 'Vert (#00FF00)'], ['blue', 'Bleu (#0000FF)'], ['magenta', 'Magenta (#FF00FF)']]) {
    const callIndex = ui.calls.length;
    chroma.value = color;
    chroma.dispatchEvent(new Event('change'));
    assert.equal(ui.calls.length, callIndex, 'changing the color waits for the explicit capture action');
    assert.equal(ui.get('#stream-tiktok-chroma-' + color).textContent, label);
    assert.ok(ui.get('#stream-tiktok-chroma-help').textContent.endsWith('Filtres avancés → Clé Chroma → ' + label + '.'));
    button.click();
    assert.equal(chroma.disabled, true);
    assert.deepEqual({ name: ui.calls[callIndex].name, payload: ui.calls[callIndex].payload }, { name: 'capture.tiktok', payload: { chromaColor: color } });
    ui.calls[callIndex].resolve({ ok: true });
    await tick();
    assert.equal(chroma.value, color);
  }
  chroma.value = 'dark';
  button.click();
  assert.deepEqual({ name: ui.calls[4].name, payload: ui.calls[4].payload }, { name: 'capture.tiktok', payload: {} });
  ui.calls[4].resolve({ ok: true });
  await tick();
  chroma.value = 'blue';
  ui.document.documentElement.lang = 'en';
  ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  assert.match(ui.get('#stream-tiktok-instructions').textContent, /Window Capture.*ChartsHub widgets.*solid background/);
  assert.match(ui.get('#stream-tiktok-instructions').textContent, /Minimize the main ChartsHub window.*keep the capture window open.*behind the game/);
  assert.doesNotMatch(ui.get('#stream-tiktok-instructions').textContent, /URL|local link|Link source/i);
  assert.equal(ui.get('#stream-tiktok-chroma-label').textContent, 'Capture background');
  assert.equal(ui.get('#stream-tiktok-chroma-blue').textContent, 'Blue (#0000FF)');
  assert.match(ui.get('#stream-tiktok-chroma-help').textContent, /different from your text.*right-click.*Advanced Filters → Chroma Key → Blue \(#0000FF\)/);
  assert.equal(ui.get('#stream-tiktok-obs-summary').textContent, 'Keep all widget colors with OBS');
  assert.match(ui.get('#stream-tiktok-obs-instructions').textContent, /Browser Source.*background is transparent.*without a chroma key.*Windowed Projector.*Window Capture.*OBS Virtual Camera/);
});

test('the Stream panel reopens the Song Request Queue independently of the song widgets or request bridge', async t => {
  const ui = await controlsFixture(t);
  const button = ui.get('#stream-open-requests'), hint = ui.get('#stream-requests-link-hint');
  const title = 'ChartsHub — Song Request Queue';
  ui.controls.update(ui.snapshot);
  assert.equal(button.disabled, true);
  button.dispatchEvent(new Event('click'));
  assert.equal(ui.calls.length, 0);
  const snapshot = { ...ui.snapshot, songRequests: { queueWindow: { title }, bridge: { enabled: false, overlayUrl: null } } };
  ui.controls.update(snapshot);
  assert.equal(button.disabled, false);
  assert.equal(hint.hidden, true);
  assert.equal(ui.get('#stream-requests-window-title').textContent, title);
  assert.match(ui.get('#stream-requests-instructions').textContent, /source distincte/);

  button.click();
  button.dispatchEvent(new Event('click'));
  assert.equal(button.disabled, true);
  assert.deepEqual(ui.calls.map(({ name, payload }) => ({ name, payload })), [{ name: 'songRequests.openQueueWindow', payload: {} }]);
  ui.calls[0].resolve({ ok: true });
  await tick();
  assert.match(ui.get('#stream-feedback').textContent, /Capture de fenêtre/);
  assert.equal(ui.get('#stream-enabled').checked, false);

  const privateUrl = 'http://127.0.0.1:38474/overlay?token=fixture';
  ui.controls.update({ ...snapshot, songRequests: { ...snapshot.songRequests, bridge: { enabled: true, overlayUrl: privateUrl } } });
  assert.equal(hint.hidden, false);
  assert.match(hint.textContent, /source Navigateur dans OBS.*Copier le lien du widget OBS/);
  assert.equal(ui.root.textContent.includes(privateUrl), false);
  ui.document.documentElement.lang = 'en';
  ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  assert.equal(button.textContent, 'Open the Song Request Queue');
  assert.equal(ui.get('#stream-requests-window-title').textContent, title);
  assert.match(hint.textContent, /Browser Source in OBS.*Copy OBS widget link/);
  assert.doesNotMatch(hint.textContent, /TikTok|Link source/i);
  assert.match(ui.html, /id="stream-open-requests"[^>]*aria-describedby="stream-requests-window-title"/);
});

test('OBS window readiness revocation and disposal cannot re-enable or silently reopen native windows', async t => {
  const ui = await controlsFixture(t); ui.controls.update(ui.snapshot);
  ui.get('#stream-open-catalogue').click(); assert.equal(ui.calls.length, 1);
  ui.controls.update({ ...ui.snapshot, captureWindows: {} });
  ui.calls[0].resolve({ ok: false }); await tick();
  assert.equal(ui.get('#stream-open-catalogue').disabled, true);
  ui.controls.update(ui.snapshot); ui.get('#stream-open-filters').click(); assert.equal(ui.calls.length, 2);
  ui.controls.dispose(); const writes = ui.document.writes;
  ui.calls[1].resolve({ ok: true }); await tick();
  ui.controls.update(ui.snapshot); ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  ui.get('#stream-open-catalogue').dispatchEvent(new Event('click'));
  assert.equal(ui.document.writes, writes, 'late opening completion never writes into disposed controls');
  assert.equal(ui.calls.length, 2);
});
