const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { createDocument, tick } = require('./floating-panel-dom.cjs');
const appearance = () => ({ backgroundColor: '#151719e6', textColor: '#eef1f2', fontFamily: 'system', fontSize: 14 });
const snapshot = (extra = {}) => ({ language: 'fr', catalogue: { revision: 1, status: 'ready', demo: false }, downloads: { revision: 1, hasRoot: true, items: [], error: null }, floatingPanels: { revision: 0, appearance: { catalogue: appearance() }, canWrite: true, error: null }, catalogueShortcut: { registered: true }, ...extra });
const chart = (id, extra = {}) => ({ id, title: `Title ${id}`, artist: 'Artist', charter: 'Creator', downloadable: true, ...extra });
const externalChart = (md5 = 'a'.repeat(32), extra = {}) => chart('enchor:' + md5, { source: 'chorusencore', viewUrl: `https://enchor.us/chart/${md5}`, sourceUrl: `https://enchor.us/chart/${md5}`, ...extra });
const uuid = n => `${n.toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
const download = (n, state = 'Downloading', extra = {}) => ({ id: uuid(n), chartId: `chart-${n}`, title: `Download ${n}`, artist: 'Artist', state, receivedBytes: 25, totalBytes: 100, updatedAt: `2026-10-${String(Math.min(n + 1, 28)).padStart(2, '0')}T12:00:00.000Z`, ...extra });
const cardFor = (ui, id) => ui.get('#catalogue-widget-results').children.find(card => card.dataset.chartId === id);
function selectChart(ui, id, checked = true) {
  const checkbox = cardFor(ui, id).querySelector('.catalogue-selection-check'); checkbox.checked = checked; checkbox.dispatchEvent(new Event('change'));
}
async function setup(t) {
  const { CatalogueWidgetControls } = await import('../companion/ui/catalogue-widget.js');
  const document = createDocument(), root = document.createElement('main'), calls = [];
  const html = readFileSync(require.resolve('../companion/ui/catalogue-widget.html'), 'utf8');
  for (const [, tag, id] of html.matchAll(/<(\w+)\b[^>]*\bid="([^"]+)"/g)) { const element = document.createElement(tag); element.id = id; root.append(element); }
  const controls = new CatalogueWidgetControls({ root, command: (name, payload) => new Promise(resolve => calls.push({ name, payload, resolve })) });
  t.after(() => controls.dispose());
  const get = selector => root.querySelector(selector);
  const search = value => { get('#catalogue-widget-query').value = value; get('#catalogue-widget-search-form').dispatchEvent(new Event('submit', { cancelable: true })); };
  const respond = async (index, { items = [chart('chart-1')], page = calls[index].payload?.page ?? 1, total = items.length, hasMore = false, ...extra } = {}) => {
    calls[index].resolve({ ok: true, result: { items, page, total, hasMore, pageSize: 20, facets: { instruments: [], difficulties: [] }, ...extra } }); await tick();
  };
  return { document, root, controls, calls, get, search, respond, html };
}

test('the native local widget uses a restrictive CSP and waits for explicit searching and downloading', async t => {
  const ui = await setup(t); ui.controls.update(snapshot());
  assert.match(ui.html, /connect-src 'self';/); assert.match(ui.html, /script-src 'self'/); assert.match(ui.html, /frame-src 'none'/);
  assert.equal(ui.calls.length, 0); assert.equal(ui.get('#catalogue-widget-downloads-panel').hidden, true);
  ui.get('#catalogue-widget-artist').value = 'Artist'; ui.get('#catalogue-widget-charter').value = 'Creator'; ui.get('#catalogue-widget-instrument').value = 'guitar'; ui.get('#catalogue-widget-difficulty').value = 'expert';
  ui.search('Title');
  assert.deepEqual(ui.calls[0], { name: 'catalogue.search', payload: { query: 'Title', artist: 'Artist', charter: 'Creator', genre: '', year: '', instrument: 'guitar', difficulty: 'expert', verified: 'all', installed: 'all', source: 'all', externalSearch: true, page: 1 }, resolve: ui.calls[0].resolve });
  await ui.respond(0); assert.equal(ui.calls.length, 1);
});

test('source selection is explicit, defaults to all, and pagination retains the submitted source', async t => {
  const ui = await setup(t); ui.controls.update(snapshot());
  assert.match(ui.html, /<label\b[^>]*for="catalogue-widget-source"/);
  for (const value of ['all', 'chartshub', 'chorusencore', 'rhythmverse']) assert.match(ui.html, new RegExp('<option\\b[^>]*value="' + value + '"'));
  assert.equal(ui.calls.length, 0);
  ui.search('default source'); assert.equal(ui.calls[0].payload.source, 'all'); assert.equal(ui.calls[0].payload.externalSearch, true);
  await ui.respond(0);
  ui.get('#catalogue-widget-source').value = 'chartshub'; ui.search('native source');
  assert.equal(ui.calls[1].payload.source, 'chartshub'); assert.equal(ui.calls[1].payload.externalSearch, true); await ui.respond(1);
  ui.get('#catalogue-widget-source').value = 'chorusencore'; ui.search('external source');
  assert.equal(ui.calls[2].payload.source, 'chorusencore'); assert.equal(ui.calls[2].payload.externalSearch, true);
  await ui.respond(2, { items: [externalChart()], total: 50, hasMore: true });
  ui.get('#catalogue-widget-source').value = 'chartshub'; ui.get('#catalogue-widget-next').click();
  assert.equal(ui.calls[3].payload.source, 'chorusencore'); assert.equal(ui.calls[3].payload.page, 2); assert.equal(ui.calls[3].payload.externalSearch, true);
  await ui.respond(3, { items: [externalChart('b'.repeat(32))], total: 50 });
  ui.get('#catalogue-widget-source').value = 'invalid-source'; ui.search('fallback'); assert.equal(ui.calls[4].payload.source, 'all'); await ui.respond(4);
});

test('selecting RhythmVerse browses recent charts and exposes native or browser actions by result ID', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = await setup(t); ui.controls.update(snapshot());
  const source = ui.get('#catalogue-widget-source');
  source.value = 'rhythmverse'; source.dispatchEvent(new Event('change'));
  t.mock.timers.tick(450);
  assert.equal(ui.calls[0].name, 'catalogue.search');
  assert.equal(ui.calls[0].payload.source, 'rhythmverse');
  assert.equal(ui.calls[0].payload.query, '');
  assert.equal(ui.calls[0].payload.externalSearch, true);
  const native = chart('rhythmverse:A-1', { source: 'rhythmverse', canOpenPage: false, favorite: true, installed: { status: 'linked' } });
  const browser = chart('rhythmverse:B-2', { source: 'rhythmverse', canOpenPage: true, downloadable: false, viewUrl: 'https://private.invalid/open' });
  await ui.respond(0, { items: [native, browser], external: { status: 'error' }, rhythmVerse: { status: 'ready' }, total: 23, hasMore: true });
  const nativeCard = cardFor(ui, native.id), browserCard = cardFor(ui, browser.id);
  assert.equal(nativeCard.dataset.source, 'rhythmverse');
  assert.equal(nativeCard.querySelector('.catalogue-source-badge').textContent, 'RhythmVerse');
  assert.equal(nativeCard.querySelector('.catalogue-favorite'), null);
  assert.equal(nativeCard.querySelector('.catalogue-installed-badge'), null);
  assert.equal(nativeCard.querySelector('.catalogue-open-external'), null);
  assert.equal(browserCard.querySelector('.catalogue-download-single').disabled, true);
  assert.match(ui.get('#catalogue-widget-external-status').textContent, /Résultats RhythmVerse/);
  assert.doesNotMatch(ui.get('#catalogue-widget-external-status').textContent, /Chorus Encore/);
  browserCard.querySelector('.catalogue-open-external').click();
  assert.equal(ui.calls[1].name, 'catalogue.open'); assert.deepEqual(ui.calls[1].payload, { chartId: browser.id });
  ui.calls[1].resolve({ ok: true }); await tick();
  cardFor(ui, native.id).querySelector('.catalogue-download-single').click();
  assert.equal(ui.calls[2].name, 'downloads.enqueue'); assert.deepEqual(ui.calls[2].payload, { chartId: native.id });
  ui.calls[2].resolve({ ok: true, result: { id: uuid(1) } }); await tick();
  assert.doesNotMatch(ui.root.textContent, /private\.invalid/);
  ui.get('#catalogue-widget-next').click();
  assert.equal(ui.calls[3].payload.source, 'rhythmverse'); assert.equal(ui.calls[3].payload.page, 2);
  await ui.respond(3, { items: [], rhythmVerse: { status: 'error' }, external: { status: 'ready' }, total: 0 });
  assert.match(ui.get('#catalogue-widget-external-status').textContent, /RhythmVerse est indisponible/);
  assert.doesNotMatch(ui.get('#catalogue-widget-external-status').textContent, /Chorus Encore/);
});

test('external result cards identify Chorus Encore and suppress native claims and favorite actions', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('external presentation');
  const external = externalChart('c'.repeat(32), { title: '<img src=x onerror=neverRun()>', favorite: true, installed: { status: 'linked' }, verified: true, staffRole: 'administrator',
    charterIconUrl: 'chartshub-companion://app/catalogue-artwork/' + 'b'.repeat(64), charterSegments: [{ text: 'Creator', color: 'red' }] });
  await ui.respond(0, { items: [chart('native', { verified: true, favorite: true, installed: { status: 'linked' } }), external] });
  const card = cardFor(ui, external.id);
  assert.equal(card.querySelector('h3').textContent, external.title); assert.match(card.textContent, /Chorus Encore/);
  assert.equal(card.querySelector('.catalogue-favorite'), null); assert.equal(card.querySelector('.catalogue-installed-badge'), null);
  assert.equal(card.querySelectorAll('.catalogue-staff-badge').length, 0); assert.equal(card.querySelector('.catalogue-charter-avatar'), null);
  assert.equal(card.querySelectorAll('img').length, 0);
  assert.equal(cardFor(ui, 'native').querySelector('.catalogue-favorite').getAttribute('aria-pressed'), 'true');
  assert.equal(cardFor(ui, 'native').querySelector('.catalogue-installed-badge').dataset.status, 'linked');
  const count = ui.calls.length; await ui.controls.setFavorite(external.id); assert.equal(ui.calls.length, count);
  ui.document.documentElement.lang = 'en'; ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  assert.match(cardFor(ui, external.id).textContent, /Chorus Encore/); assert.equal(ui.calls.length, count);
  assert.equal(cardFor(ui, external.id).querySelector('.catalogue-download-single').textContent, 'Download'); assert.equal(cardFor(ui, 'native').querySelector('.catalogue-download-single').textContent, 'Download');
  assert.equal(cardFor(ui, external.id).querySelector('.catalogue-open-external').getAttribute('aria-label'), 'Open on Chorus Encore');
});

test('external open and single download actions pass only the result identifier to the host', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.get('#catalogue-widget-source').value = 'chorusencore'; ui.search('external actions');
  const external = externalChart('d'.repeat(32), { downloadEndpoint: 'https://private.invalid/archive.zip', destination: 'C:/outside', viewUrl: 'https://private.invalid/open' });
  await ui.respond(0, { items: [external] });
  const card = cardFor(ui, external.id), open = card.querySelector('.catalogue-open-external'); assert.ok(open, 'external cards expose an explicit browser action');
  assert.equal(open.textContent, 'Chorus Encore ↗'); assert.equal(open.getAttribute('aria-label'), 'Ouvrir sur Chorus Encore'); assert.equal(open.title, 'Ouvrir sur Chorus Encore');
  open.focus(); open.click(); assert.equal(ui.calls[1].name, 'catalogue.open'); assert.deepEqual(ui.calls[1].payload, { chartId: external.id });
  assert.equal(cardFor(ui, external.id), card); assert.equal(open.disabled, true); assert.equal(ui.document.activeElement, open);
  ui.calls[1].resolve({ ok: true }); await tick();
  assert.equal(cardFor(ui, external.id), card); assert.equal(open.disabled, false); assert.equal(ui.document.activeElement, open);
  cardFor(ui, external.id).querySelector('.catalogue-download-single').click();
  assert.equal(ui.calls[2].name, 'downloads.enqueue'); assert.deepEqual(ui.calls[2].payload, { chartId: external.id });
  ui.calls[2].resolve({ ok: true, result: { id: uuid(1) } }); await tick();
  assert.doesNotMatch(ui.root.textContent, /private\.invalid|C:\/outside/);
});

test('external charts join an explicit batch with native charts and stale provider searches cannot replace it', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.get('#catalogue-widget-source').value = 'chorusencore'; ui.search('old external');
  ui.get('#catalogue-widget-source').value = 'all'; ui.search('mixed');
  const external = externalChart('e'.repeat(32)); await ui.respond(1, { items: [chart('native'), external] }); await ui.respond(0, { items: [externalChart('f'.repeat(32))] });
  assert.deepEqual(ui.get('#catalogue-widget-results').children.map(card => card.dataset.chartId), ['native', external.id]);
  selectChart(ui, 'native'); selectChart(ui, external.id); ui.get('#catalogue-widget-download-selected').click();
  assert.equal(ui.calls[2].name, 'downloads.enqueue'); assert.deepEqual(ui.calls[2].payload, { chartId: 'native' });
  ui.calls[2].resolve({ ok: true, result: { id: uuid(1) } }); await tick();
  assert.equal(ui.calls[3].name, 'downloads.enqueue'); assert.deepEqual(ui.calls[3].payload, { chartId: external.id });
  ui.calls[3].resolve({ ok: true, result: { id: uuid(2) } }); await tick();
  assert.equal(ui.controls.selectedCharts.size, 0);
});

test('provider failures preserve native results and explain an explicit retry without polling or transfers', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = await setup(t); ui.controls.update(snapshot());
  const explanations = { disabled: /désactivé/, suspended: /suspendu/, cooldown: /réessayez dans 17 s/, error: /indisponible/ };
  for (const [status, expected] of Object.entries(explanations)) {
    const index = ui.calls.length; ui.search('native fallback');
    await ui.respond(index, { items: [chart('native-fallback')], source: 'all', nativeTotal: 1, externalTotal: 0,
      external: { status, enabled: status !== 'disabled', suspended: status === 'suspended', retryAfterSeconds: 17, unsupported: ['favorites', 'installed', 'Vocals'], localFilters: ['genre'], total: 0, hasMore: false } });
    assert.match(ui.get('#catalogue-widget-external-status').textContent, expected);
    assert.match(ui.get('#catalogue-widget-external-status').textContent, /Filtres non pris en charge par Chorus Encore : favoris, association locale, chant/);
    assert.match(ui.get('#catalogue-widget-external-status').textContent, /page Chorus Encore reçue/);
    assert.equal(ui.get('#catalogue-widget-external-status').hidden, false);
    assert.equal(cardFor(ui, 'native-fallback').querySelector('.catalogue-download-single').disabled, false);
    t.mock.timers.tick(120000); assert.equal(ui.calls.length, index + 1, 'waiting after a provider failure makes no automatic request');
  }
  ui.document.documentElement.lang = 'en'; ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  assert.match(ui.get('#catalogue-widget-external-status').textContent, /unavailable.*Search again to retry/);
  assert.match(ui.get('#catalogue-widget-external-status').textContent, /Filters not supported by Chorus Encore: favorites, local association, vocals/);
  const count = ui.calls.length; cardFor(ui, 'native-fallback').querySelector('.catalogue-download-single').click();
  assert.equal(ui.calls[count].name, 'downloads.enqueue'); assert.deepEqual(ui.calls[count].payload, { chartId: 'native-fallback' });
  ui.calls[count].resolve({ ok: true, result: { id: uuid(1) } }); await tick();
  ui.get('#catalogue-widget-source').value = 'chartshub'; ui.search('native only'); await ui.respond(count + 1, { external: { status: 'error' } });
  assert.equal(ui.get('#catalogue-widget-external-status').hidden, true);
});

test('the mini catalogue reflects centrally saved appearance without a duplicate editor or automatic write', async t => {
  const ui = await setup(t);
  const customized = { ...appearance(), backgroundColor: '#12345640', textColor: '#fedcba', fontFamily: 'verdana', fontSize: 20 };
  ui.controls.update(snapshot({ floatingPanels: { revision: 2, canWrite: true, appearance: { catalogue: customized }, error: null } }));
  assert.equal(ui.root.style.getPropertyValue('--floating-background'), '#12345640');
  assert.equal(ui.root.style.getPropertyValue('--floating-text'), '#fedcba');
  assert.equal(ui.root.style.getPropertyValue('--floating-font-size'), '20px');
  assert.equal(ui.get('#catalogue-widget-appearance-controls'), null);
  assert.equal(ui.get('#floating-panels-save'), null);
  assert.equal(ui.calls.length, 0);
});

test('mini maintenance is translated and never locks typing native actions or an immediate new search', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('native fallback'); await ui.respond(0, { items: [chart('native')], external: { status: 'maintenance', retryAfterSeconds: 0 } });
  const status = ui.get('#catalogue-widget-external-status'); assert.match(status.textContent, /ChartsHub est en maintenance/); assert.doesNotMatch(status.textContent, /\d+ s|réessayez dans/); assert.equal(ui.get('#catalogue-widget-query').disabled, false); assert.equal(ui.get('#catalogue-widget-search').disabled, false); assert.equal(cardFor(ui, 'native').querySelector('.catalogue-download-single').disabled, false);
  ui.document.documentElement.lang = 'en'; ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange')); assert.match(status.textContent, /ChartsHub is under maintenance/); assert.doesNotMatch(status.textContent, /wait \d+|choose Search again/);
  ui.search('site reopened'); assert.equal(ui.calls.length, 2); await ui.respond(1, { items: [externalChart()], external: { status: 'ready' } }); assert.equal(ui.get('#catalogue-widget-results').children.length, 1); assert.doesNotMatch(status.textContent, /maintenance/);
});

test('search results render hostile metadata as text and enqueue sends only the selected chart identifier', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('unsafe');
  const unsafe = '<img src=x onerror=neverRun()>', result = chart('chart-1', { title: unsafe, artist: unsafe, charter: unsafe, downloadEndpoint: 'https://private.invalid', destination: 'C:/outside' });
  await ui.respond(0, { items: [result] });
  const row = ui.get('#catalogue-widget-results').children[0]; assert.equal(row.querySelector('h3').textContent, unsafe);
  assert.equal(row.querySelectorAll('p')[0].textContent, unsafe); assert.ok(!ui.root.textContent.includes('private.invalid'));
  row.querySelector('.catalogue-download-single').click(); assert.deepEqual(ui.calls[1].payload, { chartId: 'chart-1' }); assert.equal(ui.calls[1].name, 'downloads.enqueue');
  assert.equal(ui.get('#catalogue-widget-results').querySelector('.catalogue-download-single').disabled, true);
  ui.calls[1].resolve({ ok: true, result: { id: uuid(1) } }); await tick(); assert.match(ui.get('#catalogue-widget-feedback').textContent, /ajoutée/);
});

test('floating cards match catalogue artwork, colored charter, verified role badges and actual instrument levels', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('JoMartineau');
  const artworkUrl = 'chartshub-companion://app/catalogue-artwork/' + 'a'.repeat(64), charterIconUrl = artworkUrl.replace(/a{64}$/, 'b'.repeat(64));
  await ui.respond(0, { items: [chart('rich', { title: 'Dying To Love', charter: 'JoMartineau', charterSegments: [{ text: 'Jo', color: '#f06' }, { text: 'Martineau', color: 'cyan' }],
    artworkUrl, charterIconUrl, staffRole: 'moderator', verified: true, game: ['Clone Hero'], album: 'Album', year: '2026', genre: 'Metal', duration: 245,
    instruments: ['Guitar', 'Drums'], instrumentIntensities: { Guitar: 2, Drums: 4 }, instrumentDifficulties: { Guitar: ['Expert'], Drums: ['Easy', 'Medium', 'Hard', 'Expert'] } })] });
  const card = ui.get('#catalogue-widget-results').children[0], art = card.querySelector('.catalogue-card-artwork'), name = card.querySelector('.catalogue-charter-name');
  assert.equal(art.querySelector('img').src, artworkUrl); assert.equal(card.querySelector('.catalogue-charter-avatar').querySelector('img').src, charterIconUrl);
  assert.equal(art.querySelector('img').referrerPolicy, 'no-referrer'); assert.equal(art.querySelector('img').alt, '');
  art.querySelector('img').dispatchEvent(new Event('load')); assert.equal(art.querySelector('span').hidden, true);
  assert.equal(name.textContent, 'JoMartineau'); assert.deepEqual(name.children.map(n => n.style.color), ['#f06', 'cyan']);
  assert.equal(card.querySelector('.catalogue-staff-moderator').textContent, 'Modérateur'); assert.equal(card.querySelector('.catalogue-staff-verified').textContent, 'Charter vérifié');
  assert.equal(card.querySelector('.catalogue-game-badge').textContent, 'Clone Hero');
  const instruments = card.querySelectorAll('.catalogue-instrument'); assert.deepEqual(instruments.map(n => n.dataset.instrument), ['Guitar', 'Drums']);
  assert.deepEqual(instruments.map(n => n.querySelector('.catalogue-instrument-intensity').textContent), ['2', '4']);
  assert.deepEqual(instruments[0].querySelector('.catalogue-instrument-levels').children.map(n => [n.textContent, n.className]), [['E', ''], ['M', ''], ['H', ''], ['X', 'available']]);
  assert.deepEqual(instruments[1].querySelector('.catalogue-instrument-levels').children.map(n => n.className), Array(4).fill('available'));
  assert.match(instruments[0].getAttribute('aria-label'), /Guitare · Intensité : 2 · Expert/);
  assert.deepEqual(card.querySelector('dl').querySelectorAll('dd').map(n => n.textContent), ['Album', '2026', 'Metal', '4:05']);
  const details = card.querySelector('details'); assert.equal(details.open, false); details.open = true; details.dispatchEvent(new Event('toggle'));
  ui.document.documentElement.lang = 'en'; ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  const translated = ui.get('#catalogue-widget-results').children[0]; assert.equal(translated.querySelector('details').open, true);
  assert.equal(translated.querySelector('summary').textContent, 'View details'); assert.equal(translated.querySelector('.catalogue-staff-moderator').textContent, 'Moderator');
  assert.equal(translated.querySelector('.catalogue-staff-verified').textContent, 'Verified Charter');
  assert.deepEqual(translated.querySelector('dl').querySelectorAll('dt').map(n => n.textContent), ['Album', 'Year', 'Genre', 'Length']);
  assert.equal(translated.querySelector('.catalogue-charter-name').textContent, 'JoMartineau'); assert.equal(ui.calls.length, 1);
  ui.controls.update(snapshot({ downloads: { revision: 2, hasRoot: true, items: [] } })); assert.equal(ui.get('#catalogue-widget-results').querySelector('details').open, true);
});

test('absent, failed and unsafe artwork has an inert fallback and never loads remote or filesystem URLs', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('art');
  const localUrl = 'chartshub-companion://app/catalogue-artwork/' + 'c'.repeat(64);
  const unsafe = ['https://chartshub.ca/cover', 'file:///Songs/album.png', 'data:image/svg+xml,<svg/>', '//evil.invalid/image', localUrl + '?token=private', localUrl + '/../private'];
  await ui.respond(0, { items: [chart('valid', { artworkUrl: localUrl, charterIconUrl: localUrl }), chart('missing'), ...unsafe.map((url, i) => chart('unsafe-' + i, { artworkUrl: url, charterIconUrl: url }))] });
  const cards = ui.get('#catalogue-widget-results').children;
  for (const card of cards.slice(1)) { assert.equal(card.querySelectorAll('img').length, 0); assert.equal(card.querySelector('.catalogue-card-artwork').textContent, '♪'); }
  for (const box of [cards[0].querySelector('.catalogue-card-artwork'), cards[0].querySelector('.catalogue-charter-avatar')]) {
    const image = box.querySelector('img'); image.dispatchEvent(new Event('error'));
    assert.equal(image.hidden, true); assert.equal(image.src, ''); assert.equal(box.querySelector('span').hidden, false);
  }
  assert.equal(ui.calls.length, 1); assert.doesNotMatch(ui.root.textContent, /private|Songs|svg/);
});

test('malformed presentation values cannot inject styles, HTML, role badges or fictitious instrument difficulties', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('hostile');
  const hostile = '<img src=x onerror=evil()>', item = chart('hostile', { charter: 'JoMartineau', charterSegments: [{ text: 'Jo', color: 'linear-gradient(red,blue)' }, { text: 'Martineau', color: 'red;background:url(https://evil.invalid)' }],
    staffRole: 'moderator unsafe', verified: 'true', game: ['Unknown game'], album: hostile, genre: hostile, duration: '245',
    instruments: ['Guitar', 'Unsafe'], instrumentIntensities: { Guitar: 1001 }, difficulties: ['Easy', 'Medium', 'Hard', 'Expert'], instrumentDifficulties: { Guitar: ['Expert'] } });
  await ui.respond(0, { items: [item] });
  const card = ui.get('#catalogue-widget-results').children[0]; assert.equal(card.querySelectorAll('img').length, 0);
  assert.equal(card.querySelector('.catalogue-charter-name').textContent, 'JoMartineau'); assert.equal(card.querySelector('.catalogue-charter-name').children.length, 0);
  assert.equal(card.querySelectorAll('.catalogue-staff-badge').length, 0); assert.equal(card.querySelectorAll('.catalogue-game-badge').length, 0);
  assert.equal(card.querySelector('.catalogue-instrument-intensity').textContent, '—'); assert.equal(card.querySelectorAll('.catalogue-instrument').length, 1);
  assert.deepEqual(card.querySelector('.catalogue-instrument-levels').children.filter(n => n.className === 'available').map(n => n.textContent), ['X']);
  assert.deepEqual(card.querySelector('dl').querySelectorAll('dd').map(n => n.textContent), [hostile, hostile]);
  item.staffRole = 'administrator'; item.verified = true;
  ui.controls.update(snapshot({ catalogue: { revision: 1, status: 'ready', demo: true } })); assert.equal(ui.get('#catalogue-widget-results').querySelectorAll('.catalogue-staff-badge').length, 0);
});

test('artwork retries are bounded, use only the original proxy and stop when the card is disposed', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('art');
  const artworkUrl = 'chartshub-companion://app/catalogue-artwork/' + 'd'.repeat(64);
  await ui.respond(0, { items: [chart('slow-art', { artworkUrl })] });
  const image = ui.get('#catalogue-widget-results').querySelector('img');
  image.dispatchEvent(new Event('error')); t.mock.timers.tick(64999); assert.equal(image.src, '');
  t.mock.timers.tick(1); assert.equal(image.src, artworkUrl);
  image.dispatchEvent(new Event('error')); t.mock.timers.tick(120000); assert.equal(image.src, artworkUrl);
  image.dispatchEvent(new Event('error')); t.mock.timers.tick(240000); assert.equal(image.src, ''); assert.equal(image.hidden, true);
  ui.controls.renderResults(); const replacement = ui.get('#catalogue-widget-results').querySelector('img');
  replacement.dispatchEvent(new Event('error')); ui.controls.dispose(); t.mock.timers.tick(240000);
  assert.equal(replacement.src, ''); assert.equal(ui.calls.length, 1);
});

test('download progress preserves card and image identity while queued chart changes update download actions', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('progress');
  const artworkUrl = 'chartshub-companion://app/catalogue-artwork/' + 'e'.repeat(64);
  await ui.respond(0, { items: [chart('chart-1', { artworkUrl, album: 'Album' })] });
  const first = ui.get('#catalogue-widget-results').children[0];
  ui.controls.update(snapshot({ downloads: { revision: 2, hasRoot: true, items: [download(1)] } }));
  const queued = ui.get('#catalogue-widget-results').children[0], image = queued.querySelector('img'), details = queued.querySelector('details');
  assert.notEqual(queued, first); assert.equal(queued.querySelector('.catalogue-download-single').disabled, true); assert.equal(queued.querySelector('.catalogue-download-single').textContent, 'Déjà dans la file');
  details.open = true; details.dispatchEvent(new Event('toggle')); queued.querySelector('summary').focus();
  for (const [revision, receivedBytes] of [[3, 40], [4, 80]]) {
    ui.controls.update(snapshot({ downloads: { revision, hasRoot: true, items: [download(1, 'Downloading', { receivedBytes })] } }));
    assert.equal(ui.get('#catalogue-widget-results').children[0], queued);
    assert.equal(queued.querySelector('img'), image); assert.equal(queued.querySelector('details'), details);
    assert.equal(ui.document.activeElement, queued.querySelector('summary')); assert.equal(details.open, true);
    assert.equal(ui.get('#catalogue-widget-downloads').querySelector('progress').value, receivedBytes);
  }
  ui.controls.update(snapshot({ downloads: { revision: 5, hasRoot: true, items: [download(1, 'Completed', { receivedBytes: 100 })] } }));
  const completed = ui.get('#catalogue-widget-results').children[0]; assert.notEqual(completed, queued);
  assert.equal(completed.querySelector('.catalogue-download-single').disabled, false); assert.equal(completed.querySelector('.catalogue-download-single').textContent, 'Télécharger'); assert.equal(completed.querySelector('details').open, true);
  assert.equal(ui.calls.length, 1);
});

test('installed labels distinguish confirmed links from candidates and filters preserve that distinction', async t => {
  const ui = await setup(t); ui.controls.update(snapshot());
  ui.get('#catalogue-widget-installed').value = 'unlinked'; ui.get('#catalogue-widget-favorites').value = 'yes'; ui.search('local');
  assert.equal(ui.calls[0].payload.installed, 'unlinked'); assert.equal(ui.calls[0].payload.favorites, 'yes');
  await ui.respond(0, { items: [chart('linked', { installed: { status: 'linked' } }), chart('candidate', { installed: { status: 'candidate' } }), chart('none', { installed: { status: 'none' }, installedTitle: 'Déjà installé' })] });
  assert.equal(cardFor(ui, 'linked').querySelector('.catalogue-installed-badge').textContent, 'Déjà installé');
  assert.equal(cardFor(ui, 'candidate').querySelector('.catalogue-installed-badge').textContent, 'À confirmer');
  assert.equal(cardFor(ui, 'candidate').querySelector('.catalogue-installed-badge').dataset.status, 'candidate');
  assert.equal(cardFor(ui, 'none').querySelector('.catalogue-installed-badge'), null);
  assert.equal(cardFor(ui, 'linked').querySelector('.catalogue-selection-check').disabled, false);
  ui.document.documentElement.lang = 'en'; ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  assert.equal(cardFor(ui, 'linked').querySelector('.catalogue-installed-badge').textContent, 'Already installed');
  assert.equal(cardFor(ui, 'candidate').querySelector('.catalogue-installed-badge').textContent, 'Needs confirmation');
  assert.equal(ui.get('#catalogue-widget-favorites-yes').textContent, 'My favorites');
  ui.get('#catalogue-widget-installed').value = 'linked'; ui.get('#catalogue-widget-favorites').value = 'all'; ui.search('local');
  assert.equal(ui.calls[1].payload.installed, 'linked'); assert.equal(ui.calls[1].payload.favorites, undefined); assert.equal(ui.calls.some(call => call.name === 'downloads.enqueue'), false);
});

test('favorites wait for a persisted acknowledgement, reload the current filter and reject rapid duplicate toggles', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('favorite'); await ui.respond(0, { items: [chart('favorite', { favorite: false })] });
  cardFor(ui, 'favorite').querySelector('.catalogue-favorite').click();
  assert.deepEqual(ui.calls[1].payload, { chartId: 'favorite', favorite: true }); assert.equal(ui.calls[1].name, 'catalogue.favorite');
  assert.equal(cardFor(ui, 'favorite').querySelector('.catalogue-favorite').getAttribute('aria-pressed'), 'false');
  cardFor(ui, 'favorite').querySelector('.catalogue-favorite').click(); ui.search('should-not-submit'); assert.equal(ui.calls.length, 2);
  ui.calls[1].resolve({ ok: true, result: { chartId: 'favorite', favorite: true } }); await tick();
  assert.equal(ui.calls[2].name, 'catalogue.search'); assert.equal(ui.calls[2].payload.query, 'favorite');
  assert.equal(ui.calls[2].payload.source, 'all'); assert.equal(ui.calls[2].payload.externalSearch, false, 'saving a native favorite does not make another external provider request');
  await ui.respond(2, { items: [chart('favorite', { favorite: true })] });
  assert.equal(cardFor(ui, 'favorite').querySelector('.catalogue-favorite').getAttribute('aria-pressed'), 'true');
  assert.equal(cardFor(ui, 'favorite').querySelector('.catalogue-favorite').textContent, '★');
  const reopened = await setup(t); reopened.controls.update(snapshot()); reopened.get('#catalogue-widget-favorites').value = 'yes'; reopened.search('favorite');
  await reopened.respond(0, { items: [chart('favorite', { favorite: true })] });
  assert.equal(cardFor(reopened, 'favorite').querySelector('.catalogue-favorite').getAttribute('aria-pressed'), 'true');
  cardFor(reopened, 'favorite').querySelector('.catalogue-favorite').click(); assert.deepEqual(reopened.calls[1].payload, { chartId: 'favorite', favorite: false });
  reopened.calls[1].resolve({ ok: true, result: { chartId: 'favorite', favorite: false } }); await tick();
  assert.equal(reopened.calls[2].payload.favorites, 'yes'); assert.equal(reopened.calls[2].payload.externalSearch, false); await reopened.respond(2, { items: [] }); assert.equal(reopened.get('#catalogue-widget-results').children.length, 0);
  assert.equal([...ui.calls, ...reopened.calls].some(call => call.name === 'downloads.enqueue'), false);
});

test('favorite failures and late acknowledgements after closing do not invent saved state or start a hidden search', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('favorite'); await ui.respond(0, { items: [chart('favorite', { favorite: false })] });
  cardFor(ui, 'favorite').querySelector('.catalogue-favorite').click(); ui.calls[1].resolve({ ok: false, error: 'private ignored' }); await tick();
  assert.equal(cardFor(ui, 'favorite').querySelector('.catalogue-favorite').getAttribute('aria-pressed'), 'false'); assert.equal(ui.calls.length, 2);
  assert.match(ui.get('#catalogue-widget-feedback').textContent, /pas pu être enregistré/); assert.doesNotMatch(ui.root.textContent, /private ignored/);
  cardFor(ui, 'favorite').querySelector('.catalogue-favorite').click(); ui.get('#catalogue-widget-close').click();
  assert.equal(ui.calls[3].name, 'catalogue.widget'); ui.calls[3].resolve({ ok: true }); await tick();
  ui.calls[2].resolve({ ok: true, result: { chartId: 'favorite', favorite: true } }); await tick();
  assert.equal(ui.calls.length, 4); assert.equal(cardFor(ui, 'favorite').querySelector('.catalogue-favorite').getAttribute('aria-pressed'), 'false');
});

test('selection is explicit, can be cleared without transfer, and downloads only chosen charts with partial retry', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('batch');
  await ui.respond(0, { items: [chart('a'), chart('b'), chart('c', { title: '<img src=x onerror=evil()>' })] });
  selectChart(ui, 'a'); selectChart(ui, 'c');
  assert.equal(ui.get('#catalogue-widget-selection-summary').textContent, 'Charts sélectionnées : 2');
  assert.equal(ui.get('#catalogue-widget-selection-items').children.length, 2); assert.equal(ui.get('#catalogue-widget-selection-items').querySelectorAll('img').length, 0); assert.equal(ui.calls.length, 1);
  ui.get('#catalogue-widget-clear-selection').click(); assert.equal(ui.get('#catalogue-widget-selection').hidden, true); assert.equal(ui.calls.length, 1);
  selectChart(ui, 'a'); selectChart(ui, 'c'); ui.get('#catalogue-widget-download-selected').click();
  assert.deepEqual(ui.calls[1].payload, { chartId: 'a' }); assert.equal(ui.calls[1].name, 'downloads.enqueue');
  ui.get('#catalogue-widget-download-selected').click(); ui.search('blocked'); ui.get('#catalogue-widget-refresh').click(); assert.equal(ui.calls.length, 2);
  assert.ok(ui.get('#catalogue-widget-results').querySelectorAll('.catalogue-selection-check').every(box => box.disabled));
  ui.calls[1].resolve({ ok: true, result: { id: uuid(1) } }); await tick(); assert.deepEqual(ui.calls[2].payload, { chartId: 'c' });
  ui.calls[2].resolve({ ok: false, error: 'synthetic failure' }); await tick();
  assert.equal(cardFor(ui, 'a').querySelector('.catalogue-selection-check').checked, false); assert.equal(cardFor(ui, 'b').querySelector('.catalogue-selection-check').checked, false); assert.equal(cardFor(ui, 'c').querySelector('.catalogue-selection-check').checked, true);
  assert.match(ui.get('#catalogue-widget-batch-status').textContent, /Ajouts à la file : 1.*Échecs : 1/);
  ui.get('#catalogue-widget-download-selected').click(); assert.deepEqual(ui.calls[3].payload, { chartId: 'c' }); ui.calls[3].resolve({ ok: true, result: { id: uuid(3) } }); await tick();
  assert.deepEqual(ui.calls.filter(call => call.name === 'downloads.enqueue').map(call => call.payload.chartId), ['a', 'c', 'c']);
  assert.equal(ui.controls.selectedCharts.size, 0);
});

test('batch cancellation stops future additions, retains remaining selection and localizes the result', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('batch'); await ui.respond(0, { items: [chart('a'), chart('b')] });
  selectChart(ui, 'a'); selectChart(ui, 'b'); ui.get('#catalogue-widget-download-selected').click();
  ui.get('#catalogue-widget-cancel-batch').click(); ui.calls[1].resolve({ ok: true, result: { id: uuid(1) } }); await tick();
  assert.equal(ui.calls.length, 2); assert.equal(cardFor(ui, 'b').querySelector('.catalogue-selection-check').checked, true);
  ui.document.documentElement.lang = 'en'; ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  assert.equal(ui.get('#catalogue-widget-selection-summary').textContent, 'Selected charts: 1'); assert.match(ui.get('#catalogue-widget-batch-status').textContent, /Remaining additions stopped/);
  assert.equal(cardFor(ui, 'b').querySelector('.catalogue-selection-check').checked, true); assert.equal(ui.calls.length, 2);
  ui.get('#catalogue-widget-download-selected').click(); ui.calls[2].resolve({ ok: true, cancelled: true }); await tick();
  assert.equal(cardFor(ui, 'b').querySelector('.catalogue-selection-check').checked, true); assert.equal(ui.calls.length, 3);
});

test('new searches clear selection and unavailable or newly queued charts cannot enter a batch', async t => {
  const ui = await setup(t); ui.controls.update(snapshot({ downloads: { revision: 1, hasRoot: true, items: [download(1)] } })); ui.search('batch');
  await ui.respond(0, { items: [chart('chart-1'), chart('not-downloadable', { downloadable: false }), chart('a'), chart('b')] });
  for (const id of ['chart-1', 'not-downloadable']) { assert.equal(cardFor(ui, id).querySelector('.catalogue-selection-check').disabled, true); selectChart(ui, id); }
  assert.equal(ui.controls.selectedCharts.size, 0); selectChart(ui, 'a'); selectChart(ui, 'b');
  ui.controls.update(snapshot({ downloads: { revision: 2, hasRoot: true, items: [download(1), download(2, 'Queued', { chartId: 'a' })] } }));
  assert.equal(ui.controls.selectedCharts.has('a'), false); ui.get('#catalogue-widget-download-selected').click(); assert.deepEqual(ui.calls[1].payload, { chartId: 'b' }); ui.calls[1].resolve({ ok: false }); await tick();
  ui.search('new'); assert.equal(ui.controls.selectedCharts.size, 0); await ui.respond(2, { items: [chart('new')] });
  ui.get('#catalogue-widget-download-selected').click(); assert.equal(ui.calls.length, 3);
  ui.controls.update(snapshot({ catalogue: { revision: 1, status: 'ready', demo: true } })); assert.equal(cardFor(ui, 'new').querySelector('.catalogue-selection-check').disabled, true);
});

test('closing during a batch prevents later chart IDs from being enqueued', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('batch'); await ui.respond(0, { items: [chart('a'), chart('b')] });
  selectChart(ui, 'a'); selectChart(ui, 'b'); ui.get('#catalogue-widget-download-selected').click(); ui.get('#catalogue-widget-close').click();
  assert.equal(ui.calls[2].name, 'catalogue.widget'); ui.calls[2].resolve({ ok: true }); await tick();
  ui.calls[1].resolve({ ok: true, result: { id: uuid(1) } }); await tick();
  assert.deepEqual(ui.calls.filter(call => call.name === 'downloads.enqueue').map(call => call.payload.chartId), ['a']);
  assert.equal(cardFor(ui, 'b').querySelector('.catalogue-selection-check').checked, true);
});

test('late searches and refresh responses cannot replace the current results or trigger an automatic transfer', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('old'); ui.search('new');
  await ui.respond(1, { items: [chart('new')] }); await ui.respond(0, { items: [chart('old')] });
  assert.equal(ui.get('#catalogue-widget-results').children[0].dataset.chartId, 'new');
  ui.search('in-flight'); ui.get('#catalogue-widget-refresh').click(); assert.equal(ui.calls[3].name, 'catalogue.refresh');
  await ui.respond(2, { items: [chart('stale')] }); assert.equal(ui.get('#catalogue-widget-results').children.length, 0);
  ui.calls[3].resolve({ ok: true }); await tick(); assert.equal(ui.calls.length, 4); assert.match(ui.get('#catalogue-widget-feedback').textContent, /Lancez une recherche/);
});

test('pagination retains filters and catalogue changes keep native downloads usable while external links await a new search', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('song'); await ui.respond(0, { total: 40, hasMore: true });
  ui.get('#catalogue-widget-next').click(); assert.equal(ui.calls[1].payload.query, 'song'); assert.equal(ui.calls[1].payload.page, 2);
  const external = externalChart('9'.repeat(32));
  await ui.respond(1, { page: 2, total: 40, items: [chart('second'), external] }); assert.equal(ui.get('#catalogue-widget-next').disabled, true);
  ui.controls.update(snapshot({ catalogue: { revision: 2, status: 'ready', demo: false } }));
  assert.equal(cardFor(ui, 'second').querySelector('.catalogue-download-single').disabled, false);
  assert.equal(cardFor(ui, external.id).querySelector('.catalogue-download-single').disabled, true);
  assert.equal(cardFor(ui, external.id).querySelector('.catalogue-open-external').disabled, true);
  assert.match(ui.get('#catalogue-widget-search-status').textContent, /catalogue a changé.*liens externes/);
  assert.equal(ui.calls.length, 2, 'a catalogue change never searches or transfers automatically');
  cardFor(ui, 'second').querySelector('.catalogue-download-single').click(); assert.equal(ui.calls[2].name, 'downloads.enqueue'); assert.deepEqual(ui.calls[2].payload, { chartId: 'second' }); ui.calls[2].resolve({ ok: true }); await tick();
  ui.document.documentElement.lang = 'en'; ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange')); assert.match(ui.get('#catalogue-widget-search-status').textContent, /Search again.*external links/);
  ui.search('song'); await ui.respond(3, { items: [external] }); assert.equal(cardFor(ui, external.id).querySelector('.catalogue-download-single').disabled, false);
});

test('a library update during a native batch does not silently skip the remaining selected downloads', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('batch'); await ui.respond(0, { items: [chart('a'), chart('b')] });
  selectChart(ui, 'a'); selectChart(ui, 'b'); ui.get('#catalogue-widget-download-selected').click();
  ui.controls.update(snapshot({ catalogue: { revision: 2, status: 'ready', demo: false } }));
  ui.calls[1].resolve({ ok: true }); await tick(); assert.equal(ui.calls[2].name, 'downloads.enqueue'); assert.deepEqual(ui.calls[2].payload, { chartId: 'b' });
  ui.calls[2].resolve({ ok: true }); await tick(); assert.match(ui.get('#catalogue-widget-batch-status').textContent, /Ajouts à la file : 2.*Échecs : 0.*Ignorées : 0/);
});

test('live search waits for a typing pause, searches only the latest draft and never runs on mount or snapshots', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = await setup(t); ui.controls.update(snapshot()); t.mock.timers.tick(5000); assert.equal(ui.calls.length, 0);
  const input = ui.get('#catalogue-widget-query'); input.value = 'Si'; input.dispatchEvent(new Event('input')); t.mock.timers.tick(200);
  input.value = 'Signal'; input.dispatchEvent(new Event('input')); t.mock.timers.tick(449); assert.equal(ui.calls.length, 0);
  t.mock.timers.tick(1); assert.equal(ui.calls.length, 1); assert.equal(ui.calls[0].name, 'catalogue.search'); assert.equal(ui.calls[0].payload.query, 'Signal'); assert.equal(ui.calls[0].payload.page, 1);
  await ui.respond(0); ui.controls.update(snapshot({ catalogue: { revision: 2, status: 'ready', demo: false } })); t.mock.timers.tick(120000); assert.equal(ui.calls.length, 1);
});

test('typing immediately supersedes an older response and Enter submits once without waiting for the debounce', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('old');
  const input = ui.get('#catalogue-widget-query'); input.value = 'new'; input.dispatchEvent(new Event('input'));
  await ui.respond(0, { items: [chart('old')] }); assert.equal(ui.get('#catalogue-widget-results').children.length, 0);
  ui.search('new'); assert.equal(ui.calls.length, 2); assert.equal(ui.calls[1].payload.query, 'new'); await ui.respond(1, { items: [chart('new')] });
  t.mock.timers.tick(2000); assert.equal(ui.calls.length, 2); assert.equal(ui.get('#catalogue-widget-results').children[0].dataset.chartId, 'new');
});

test('a typing burst preserves the disabled result card and artwork until its one delayed search starts', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('previous'); await ui.respond(0, { items: [chart('old', { artworkUrl: 'chartshub-companion://app/catalogue-artwork/' + 'b'.repeat(64) })] });
  const input = ui.get('#catalogue-widget-query'); input.value = 'Ne'; input.dispatchEvent(new Event('input'));
  const card = cardFor(ui, 'old'), image = card.querySelector('img'); assert.ok(image); assert.equal(card.querySelector('.catalogue-download-single').disabled, true);
  for (const value of ['New', 'Newest']) { input.value = value; input.dispatchEvent(new Event('input')); assert.equal(cardFor(ui, 'old'), card); assert.equal(cardFor(ui, 'old').querySelector('img'), image); }
  t.mock.timers.tick(450); assert.equal(ui.calls.length, 2); assert.equal(ui.calls[1].payload.query, 'Newest'); await ui.respond(1);
});

test('a newer live response cannot be replaced by the older response that finishes after it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('old');
  const input = ui.get('#catalogue-widget-query'); input.value = 'current'; input.dispatchEvent(new Event('input')); t.mock.timers.tick(450);
  await ui.respond(1, { items: [chart('current')] }); await ui.respond(0, { items: [chart('old')] });
  assert.equal(ui.get('#catalogue-widget-results').children[0].dataset.chartId, 'current'); assert.equal(ui.controls.loading, false);
});

test('composing an accented or IME draft cancels its old timer and waits until composition finishes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = await setup(t); ui.controls.update(snapshot()); const input = ui.get('#catalogue-widget-query');
  input.value = 'Ec'; input.dispatchEvent(new Event('input')); t.mock.timers.tick(200);
  input.value = 'Éc'; const composing = new Event('input'); Object.defineProperty(composing, 'isComposing', { value: true }); input.dispatchEvent(composing); t.mock.timers.tick(2000); assert.equal(ui.calls.length, 0);
  input.value = 'Écho'; input.dispatchEvent(new Event('compositionend')); t.mock.timers.tick(450); assert.equal(ui.calls.length, 1); assert.equal(ui.calls[0].payload.query, 'Écho'); await ui.respond(0);
});

test('short drafts do not query providers, clearing browses native charts and an empty external-only draft waits for criteria', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = await setup(t); ui.controls.update(snapshot()); const input = ui.get('#catalogue-widget-query');
  for (const value of ['a', '*']) { input.value = value; input.dispatchEvent(new Event('input')); t.mock.timers.tick(450); assert.equal(ui.calls.length, 0); assert.match(ui.get('#catalogue-widget-search-status').textContent, /deux caractères/); assert.equal(ui.controls.loading, false); }
  input.value = ''; input.dispatchEvent(new Event('input')); t.mock.timers.tick(450); assert.equal(ui.calls.length, 1); assert.equal(ui.calls[0].payload.query, ''); assert.equal(ui.calls[0].payload.externalSearch, false); await ui.respond(0);
  ui.get('#catalogue-widget-source').value = 'chorusencore'; ui.get('#catalogue-widget-source').dispatchEvent(new Event('change')); t.mock.timers.tick(450); assert.equal(ui.calls.length, 1);
  ui.get('#catalogue-widget-artist').value = 'Artiste Démo'; ui.get('#catalogue-widget-artist').dispatchEvent(new Event('input')); t.mock.timers.tick(450); assert.equal(ui.calls.length, 2); assert.equal(ui.calls[1].payload.source, 'chorusencore'); assert.equal(ui.calls[1].payload.externalSearch, true); await ui.respond(1);
});

test('refresh, close and disposal cancel pending live work and closing fences an already submitted answer', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const action of ['refresh', 'close', 'dispose']) {
    const ui = await setup(t); ui.controls.update(snapshot()); ui.get('#catalogue-widget-query').value = 'pending'; ui.get('#catalogue-widget-query').dispatchEvent(new Event('input'));
    if (action === 'dispose') ui.controls.dispose();
    else { ui.get(action === 'refresh' ? '#catalogue-widget-refresh' : '#catalogue-widget-close').click(); assert.equal(ui.calls.length, 1); ui.calls[0].resolve({ ok: true }); await tick(); }
    const count = ui.calls.length; t.mock.timers.tick(5000); assert.equal(ui.calls.length, count, action + ' prevents a hidden delayed search');
  }
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('in flight'); ui.get('#catalogue-widget-close').click(); ui.calls[1].resolve({ ok: true }); await tick(); await ui.respond(0, { items: [chart('late')] }); assert.equal(ui.get('#catalogue-widget-results').children.length, 0);
});

test('closing a pending live draft clears obsolete disabled cards and reopening an unchanged snapshot does not search', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('previous'); await ui.respond(0, { items: [chart('old')] }); selectChart(ui, 'old');
  const input = ui.get('#catalogue-widget-query'); input.value = 'new draft'; input.dispatchEvent(new Event('input')); assert.equal(cardFor(ui, 'old').querySelector('.catalogue-download-single').disabled, true);
  ui.get('#catalogue-widget-close').click(); assert.equal(ui.calls[1].name, 'catalogue.widget'); ui.calls[1].resolve({ ok: true }); await tick();
  ui.controls.update(snapshot()); t.mock.timers.tick(5000);
  assert.equal(ui.calls.length, 2); assert.equal(ui.get('#catalogue-widget-results').children.length, 0); assert.equal(ui.controls.selectedCharts.size, 0); assert.equal(ui.controls.loading, false); assert.equal(input.value, 'new draft'); assert.match(ui.get('#catalogue-widget-search-status').textContent, /Rechercher/);
  ui.search(input.value); await ui.respond(2, { items: [chart('new')] }); assert.equal(cardFor(ui, 'new').querySelector('.catalogue-download-single').disabled, false);
});

test('live drafts cannot replace an active batch or favorite mutation and a provider cooldown never retries on a timer', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('batch'); await ui.respond(0, { items: [chart('a')] }); selectChart(ui, 'a'); ui.get('#catalogue-widget-download-selected').click();
  const input = ui.get('#catalogue-widget-query'); assert.equal(input.disabled, true); input.value = 'blocked'; input.dispatchEvent(new Event('input')); t.mock.timers.tick(2000); assert.equal(ui.calls.length, 2);
  ui.calls[1].resolve({ ok: true }); await tick(); assert.equal(input.disabled, false);
  ui.search('favorite'); await ui.respond(2, { items: [chart('favorite')] }); cardFor(ui, 'favorite').querySelector('.catalogue-favorite').click(); assert.equal(input.disabled, true); input.value = 'blocked favorite'; input.dispatchEvent(new Event('input')); t.mock.timers.tick(2000); assert.equal(ui.calls.length, 4);
  ui.calls[3].resolve({ ok: true, result: { chartId: 'favorite', favorite: true } }); await tick(); assert.equal(ui.calls.length, 5); assert.equal(ui.calls[4].payload.query, 'favorite'); await ui.respond(4);
  input.value = 'cooldown'; input.dispatchEvent(new Event('input')); t.mock.timers.tick(450); await ui.respond(5, { external: { status: 'cooldown', retryAfterSeconds: 30 } });
  t.mock.timers.tick(120000); assert.equal(ui.calls.length, 6); assert.equal(input.disabled, false); assert.equal(cardFor(ui, 'chart-1').querySelector('.catalogue-download-single').disabled, false);
});

test('missing download root, demo entries and queued charts stay disabled, and choosing a folder is explicit', async t => {
  const ui = await setup(t); ui.controls.update(snapshot({ downloads: { revision: 1, hasRoot: false, items: [] } })); ui.search('song'); await ui.respond(0);
  ui.get('#catalogue-widget-results').querySelector('.catalogue-download-single').click(); assert.equal(ui.calls.length, 1);
  ui.get('#catalogue-widget-choose-root').click(); assert.equal(ui.calls[1].name, 'downloads.chooseRoot'); assert.equal(ui.calls[1].payload, undefined);
  ui.calls[1].resolve({ ok: true, cancelled: true }); await tick(); assert.equal(ui.calls.length, 2);
  ui.controls.update(snapshot({ catalogue: { revision: 1, status: 'ready', demo: true } })); assert.equal(ui.get('#catalogue-widget-results').querySelector('.catalogue-download-single').disabled, true);
  ui.controls.update(snapshot({ downloads: { revision: 2, hasRoot: true, items: [download(1)] } }));
  assert.equal(ui.get('#catalogue-widget-results').querySelector('.catalogue-download-single').disabled, true); assert.match(ui.get('#catalogue-widget-results').textContent, /Déjà dans la file/);
  ui.document.documentElement.lang = 'en'; ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange')); assert.equal(ui.get('#catalogue-widget-results').querySelector('.catalogue-download-single').textContent, 'Already queued');
});

test('download controls show real progress and send only allowed actions by queue id', async t => {
  const ui = await setup(t); ui.controls.update(snapshot({ downloads: { revision: 1, hasRoot: true, items: [download(1), download(2, 'Paused'), download(3, 'Failed')] } }));
  ui.get('#catalogue-widget-tab-downloads').click(); assert.equal(ui.get('#catalogue-widget-downloads-panel').hidden, false);
  const rows = ui.get('#catalogue-widget-downloads').children; assert.equal(rows[0].querySelector('progress').value, 25);
  const pause = rows[0].querySelectorAll('button').find(button => button.dataset.action === 'pause'); pause.click();
  assert.equal(ui.calls[0].name, 'downloads.pause'); assert.deepEqual(ui.calls[0].payload, { id: uuid(1) });
  assert.ok(ui.get('#catalogue-widget-downloads').children[0].querySelectorAll('button').every(button => button.disabled));
  ui.calls[0].resolve({ ok: true }); await tick();
  ui.get('#catalogue-widget-downloads').children[1].querySelectorAll('button').find(button => button.dataset.action === 'resume').click();
  assert.equal(ui.calls[1].name, 'downloads.resume'); assert.deepEqual(ui.calls[1].payload, { id: uuid(2) });
  ui.get('#catalogue-widget-downloads').children[2].querySelectorAll('button').find(button => button.dataset.action === 'retry').click(); assert.equal(ui.calls[2].name, 'downloads.retry');
});

test('recent tab contains only completed downloads, newest first, with a bounded count and localized dates', async t => {
  const ui = await setup(t), items = [download(99), ...Array.from({ length: 25 }, (_, index) => download(index + 1, 'Completed'))];
  ui.controls.update(snapshot({ downloads: { revision: 1, hasRoot: true, items } }));
  ui.get('#catalogue-widget-tab-recent').click(); const rows = ui.get('#catalogue-widget-recent').children;
  assert.equal(rows.length, 20); assert.equal(rows[0].dataset.downloadId, uuid(25)); assert.equal(rows[19].dataset.downloadId, uuid(6)); assert.equal(rows[0].querySelectorAll('button').length, 0);
  ui.document.documentElement.lang = 'en'; ui.document.defaultView.dispatchEvent(new Event('chartshub:languagechange'));
  assert.equal(ui.get('#catalogue-widget-recent').children[0].querySelector('time').textContent, new Date(items[25].updatedAt).toLocaleString('en-US'));
  assert.equal(ui.calls.length, 0);
});

test('keyboard tabs are accessible and Escape requests native hiding without a renderer close shortcut', async t => {
  const ui = await setup(t); ui.controls.update(snapshot());
  ui.get('#catalogue-widget-tab-search').dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'ArrowRight' }));
  assert.equal(ui.get('#catalogue-widget-tab-downloads').attributes['aria-selected'], 'true'); assert.equal(ui.document.activeElement, ui.get('#catalogue-widget-tab-downloads'));
  ui.document.defaultView.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' }));
  assert.deepEqual(ui.calls[0].payload, { enabled: false }); assert.equal(ui.calls[0].name, 'catalogue.widget');
});

test('invalid identifiers and failed searches show a retryable state without interpreting untrusted contents', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('bad'); await ui.respond(0, { items: [chart('../outside')] });
  assert.equal(ui.get('#catalogue-widget-results').children.length, 0); assert.match(ui.get('#catalogue-widget-search-status').textContent, /indisponible/);
  ui.search('recover'); await ui.respond(1); assert.equal(ui.get('#catalogue-widget-results').children.length, 1);
});

test('disposing cancels listeners and ignores all late search, download and appearance updates', async t => {
  const ui = await setup(t); ui.controls.update(snapshot()); ui.search('pending'); ui.controls.dispose(); const writes = ui.document.writes;
  await ui.respond(0); ui.controls.update(snapshot({ catalogue: { revision: 2 } })); ui.get('#catalogue-widget-close').click();
  assert.equal(ui.calls.length, 1); assert.equal(ui.document.writes, writes);
});
