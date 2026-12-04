'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createSongRequests } = require('../companion/song-requests.cjs');

class Element extends EventTarget {
  constructor(tag, document) {
    super();
    Object.assign(this, { tagName: tag, ownerDocument: document, children: [], textContent: '', dataset: {}, attributes: {} });
  }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(key, value) { this.attributes[key] = value; }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
}
async function fixture() {
  const document = { createElement: tag => new Element(tag, document) };
  const root = document.createElement('section');
  const statusRoot = document.createElement('div');
  const calls = [];
  const module = await import('../companion/ui/home-controls.js');
  const controls = new module.HomeControls({
    root,
    statusRoot,
    navigate: destination => calls.push([destination]),
    command: async (command, payload) => { calls.push([command, payload]); return { ok: true }; }
  });
  return { module, root, statusRoot, controls, calls };
}

const chartId = '00000000-0000-4000-8000-000000000001';
const snapshot = () => ({
  language: 'fr',
  state: { nowPlaying: { title: 'Signal fictif', artist: 'Projet exemple' }, gameplay: { state: 'playing' } },
  cloneHero: { mode: 'live', status: 'active' }, stream: { enabled: true },
  gameEditor: { native: { connected: true, panelAvailable: true }, lastConfirmedTheme: { name: 'Scène de test', active: true } },
  songRequests: { enabled: true, requests: [{ status: 'accepted', song: { title: 'Demande exemple', artist: 'Projet fictif' } }, { status: 'played', song: { title: 'Historique' } }] },
  downloads: { items: [
    { id: chartId, state: 'Completed', title: 'Ajout précédent', updatedAt: '2026-11-30T18:00:00.000Z' },
    { state: 'Downloading', title: 'Nouvel ajout', receivedBytes: 20, totalBytes: 100 }
  ] }
});
const descendants = root => [root, ...root.children.flatMap(descendants)];

test('Home does not take actions until a user opens a workspace, the F10 panel, or a completed chart folder', async () => {
  const f = await fixture();
  f.controls.update(snapshot());
  assert.deepEqual(f.calls, []);
  assert.equal(f.controls.nodes.sessionAction.textContent, 'Modifier dans le jeu (F10)');
  f.controls.nodes.sessionAction.click();
  f.controls.nodes.recentRows.children[0].children.at(-1).click();
  f.controls.nodes.downloadsLink.click();
  f.controls.nodes.requestsLink.click();
  f.controls.update({ ...snapshot(), gameEditor: { native: { connected: true, panelAvailable: false } } });
  await Promise.resolve();
  assert.equal(f.controls.nodes.sessionAction.textContent, 'Ouvrir l’éditeur du jeu');
  f.controls.nodes.sessionAction.click();
  assert.deepEqual(f.calls, [['gameEditor.togglePanel', {}], ['downloads.openFolder', { id: chartId }], ['downloads'], ['requests'], ['game-editor']]);
  f.controls.dispose();
  f.controls.nodes.sessionAction.click();
  assert.equal(f.calls.length, 5);
});

test('Home labels only a confirmed live session profile as active, independent of current selection', async () => {
  const f = await fixture(), value = snapshot();
  value.gameEditor.profiles = [{ id: 'draft', name: 'Le brouillon' }];
  value.gameEditor.selectedProfile = 'draft';
  f.controls.update(value);
  assert.equal(f.controls.nodes.profile.textContent, 'Scène de test');
  assert.equal(f.controls.nodes.profileLabel.textContent, 'Profil actif');
  value.gameEditor.lastConfirmedTheme.active = false;
  f.controls.update(value);
  assert.equal(f.controls.nodes.profileLabel.textContent, 'Dernier thème appliqué');
  delete value.gameEditor.lastConfirmedTheme;
  f.controls.update(value);
  assert.equal(f.controls.nodes.profile.textContent, 'Le brouillon');
  assert.equal(f.controls.nodes.profileLabel.textContent, 'Profil sélectionné');
  value.gameEditor.native = { connected: false, panelAvailable: true, panelVisible: true };
  f.controls.update(value);
  assert.equal(f.controls.nodes.sessionAction.textContent, 'Ouvrir l’éditeur du jeu');
});

test('Home can launch a configured game only after a user click outside demo mode', async () => {
  const f = await fixture();
  const gameEditor = { installation: { gameRoot: 'F:/Clone Hero' } };
  f.controls.update({ language: 'fr', cloneHero: { mode: 'mock' }, gameEditor });
  assert.equal(f.controls.nodes.sessionAction.textContent, 'Ouvrir l’éditeur du jeu');
  f.controls.update({ language: 'fr', cloneHero: { mode: 'live', status: 'idle' }, gameEditor });
  assert.equal(f.controls.nodes.sessionAction.textContent, 'Lancer Clone Hero');
  assert.deepEqual(f.calls, []);
  f.controls.nodes.sessionAction.click();
  assert.deepEqual(f.calls, [['gameEditor.launchGame', {}]]);
});

test('Home summaries project bounded metadata without exposing paths, history or secrets', async () => {
  const f = await fixture(), value = snapshot();
  value.library = { settings: { rootPath: 'C:/Private' } };
  value.downloads.items[0].destination = 'C:/Private/Charts';
  value.downloads.error = 'Private failure';
  value.songRequests.requests.unshift({ status: 'pending', song: { title: '<script>literal</script>' + 'a'.repeat(300), artist: 'Demo' } });
  value.state.nowPlaying = null;
  const projected = f.module.projectHomeSnapshot(value);
  assert.equal(projected.requests.total, 2);
  assert.equal(projected.requests.rows[0].title.length, 180);
  assert.doesNotMatch(JSON.stringify(projected), /Private|Historique/);
  f.controls.update(value);
  assert.equal(f.controls.nodes.currentSong.hidden, true);
  assert.match(f.controls.nodes.requestsRows.children[0].textContent, /^<script>literal<\/script>/);
  assert(descendants(f.root).every(node => node.innerHTML === undefined));
});

test('A thousand unrelated live ticks retain cards and write no DOM', async () => {
  const f = await fixture(), value = snapshot();
  f.controls.update(value);
  const oldRows = f.controls.nodes.requestsRows.children, button = f.controls.nodes.sessionAction;
  let writes = 0;
  for (const node of [...descendants(f.root), ...descendants(f.statusRoot)]) {
    let text = node.textContent;
    Object.defineProperty(node, 'textContent', { get: () => text, set: value => { writes++; text = value; } });
    const replace = node.replaceChildren.bind(node);
    node.replaceChildren = (...args) => { writes++; replace(...args); };
    const attribute = node.setAttribute.bind(node);
    node.setAttribute = (...args) => { writes++; attribute(...args); };
  }
  for (let i = 0; i < 1000; i++) f.controls.update({ ...value, editor: { revision: i }, logs: [String(i)], state: { ...value.state, performance: { timing: i } } });
  assert.equal(writes, 0);
  assert.equal(f.controls.nodes.requestsRows.children, oldRows);
  assert.equal(f.controls.nodes.sessionAction, button);
});

test('Download progress changes independently of completed charts and requests', async () => {
  const f = await fixture(), value = snapshot();
  f.controls.update(value);
  const requests = f.controls.nodes.requestsRows.children, recent = f.controls.nodes.recentRows.children;
  value.downloads.items[1].receivedBytes = 55;
  f.controls.update(value);
  const progress = f.controls.nodes.downloadsRows.children[0].children.find(node => node.tagName === 'progress');
  assert.equal(progress.value, 55);
  assert.equal(progress.attributes['aria-label'], 'Nouvel ajout');
  assert.equal(f.controls.nodes.requestsRows.children, requests);
  assert.equal(f.controls.nodes.recentRows.children, recent);
});

test('Connection chips, card titles and controls translate without changing literal chart or theme names', async () => {
  const f = await fixture(), value = snapshot();
  f.controls.update(value);
  assert.equal(f.controls.cards.session.title.textContent, 'Reprendre ma session');
  assert.equal(f.controls.nodes.gameLabel.textContent, 'Clone Hero connecté');
  assert.equal(f.controls.nodes.streamLabel.textContent, 'OBS prêt');
  f.controls.update({ ...value, language: 'en' });
  assert.equal(f.controls.cards.session.title.textContent, 'Resume my session');
  assert.equal(f.controls.cards.requests.title.textContent, 'Requests');
  assert.equal(f.controls.nodes.profile.textContent, 'Scène de test');
  assert.equal(f.controls.nodes.currentSong.textContent, value.state.nowPlaying.title);
  assert.equal(f.controls.nodes.recentRows.children[0].children[1].children[0].textContent, 'Ajout précédent');
});

test('Recent completed charts use completion dates; active and pending cards stay bounded', async () => {
  const f = await fixture(), value = snapshot();
  assert.doesNotThrow(() => f.controls.update({ language: 'fr' }));
  value.songRequests.requests = Array.from({ length: 40 }, (_, i) => ({ status: 'pending', song: { title: 'Request ' + i } }));
  value.downloads.items = Array.from({ length: 40 }, (_, i) => ({ title: 'Download ' + i, state: i % 2 === 0 ? 'Completed' : 'Queued', updatedAt: new Date(i * 1000).toISOString() }));
  f.controls.update(value);
  assert.equal(f.controls.nodes.requestsRows.children.length, 3);
  assert.equal(f.controls.nodes.downloadsRows.children.length, 3);
  assert.deepEqual(f.controls.nodes.recentRows.children.map(row => row.children[1].children[0].textContent), ['Download 38', 'Download 36', 'Download 34']);
  const rows = f.controls.nodes.downloadsRows.children;
  f.controls.dispose();
  f.controls.update({});
  assert.equal(f.controls.nodes.downloadsRows.children, rows);
});

test('Home displays flat titles and artists from the real SongRequests public snapshot', async () => {
  const f = await fixture(), song = { id: 'aa'.repeat(32), title: 'Signal fictif', artist: 'Projet démo' };
  const core = createSongRequests({ getLibrarySnapshot: () => ({ rootKey: 'bb'.repeat(32), revision: 1, items: [song] }), searchSongs: async () => ({ items: [song], total: 1, revision: 1 }), resolveSong: async () => song, now: () => 1000 });
  core.configure({ enabled: true });
  await core.receive({ platform: 'twitch', eventId: 'demo', viewerId: 'viewer', viewerName: 'Viewer', songId: song.id });
  const requests = core.snapshot();
  assert.equal(requests.requests[0].song, undefined);
  f.controls.update({ language: 'fr', songRequests: requests });
  assert.equal(f.controls.nodes.requestsRows.children[0].textContent, song.title + ' — ' + song.artist);
});
