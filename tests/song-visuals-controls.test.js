'use strict';
const test = require('node:test'), assert = require('node:assert/strict');

class Element extends EventTarget {
  constructor(tagName, ownerDocument) {
    super(); Object.assign(this, { tagName, ownerDocument, children: [], dataset: {}, textContent: '', hidden: false, disabled: false });
  }
  append(...nodes) { for (const node of nodes) { node.parentElement = this; this.children.push(node); } }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  setAttribute(name, value) { this[name] = value; }
}
async function fixture() {
  const calls = [], document = { createElement: name => new Element(name, document) }, root = document.createElement('section');
  const { SongVisualControls } = await import('../companion/ui/song-visuals-controls.js');
  const controls = new SongVisualControls({ root, command: (...args) => { calls.push(args); return { ok: true }; } });
  return { controls, calls, root };
}
const snapshot = (language, gameWidgets = {}, visuals = {}) => ({
  language, features: { gameplayMeasurements: false, gameWidgets: true },
  gameWidgets: { lyrics: false, accuracy: false, connected: false, ...gameWidgets },
  visuals: { state: 'ready', hasLyrics: true, clockReady: false, ...visuals }, stream: { enabled: false }
});

test('French and English guidance locates explicit optional lyrics activation without starting anything', async () => {
  const { controls, calls } = await fixture();
  for (const language of ['fr', 'en']) {
    // A retained media snapshot cannot claim synchronization while lyrics are off.
    controls.update(snapshot(language, { accuracy: true, connected: true }, { clockReady: true }));
    const text = controls.lyricsStatus.textContent;
    assert.match(text, language === 'fr' ? /Catalogue → Intégrations Clone Hero/ : /Catalogue → Clone Hero integrations/);
    assert.match(text, language === 'fr' ? /module Widgets optionnel/ : /optional Widgets module/);
    assert.match(text, language === 'fr' ? /capture recadrée/ : /cropped game/);
    assert.doesNotMatch(text, /indisponible dans cette version|unavailable in this version|disponibles dans le widget|available in the Synchronized lyrics widget/);
  }
  assert.deepEqual(calls, []); controls.dispose();
});

test('enabled lyrics wait for a current provider connection even if media retained a ready clock', async () => {
  const { controls, calls } = await fixture();
  for (const language of ['fr', 'en']) {
    controls.update(snapshot(language, { lyrics: true, connected: false }, { clockReady: true }));
    assert.match(controls.lyricsStatus.textContent, language === 'fr' ? /en attente de la connexion/ : /waiting for the optional Widgets module to connect/);
    assert.doesNotMatch(controls.lyricsStatus.textContent, /disponibles dans le widget|available in the Synchronized lyrics widget/);
  }
  assert.deepEqual(calls, []); controls.dispose();
});

test('a connected provider points to the global lyrics checkbox when the widget is disabled', async () => {
  const { controls, calls } = await fixture();
  for (const language of ['fr', 'en']) {
    controls.update({
      ...snapshot(language, { lyrics: true, connected: true }, { clockReady: true }),
      state: { widgets: { instances: [{ type: 'song.lyrics', enabled: false }] } },
    });
    assert.match(controls.lyricsStatus.textContent,
      language === 'fr' ? /Widgets affichés → Paroles synchronisées/ : /Displayed widgets → Synchronized lyrics/);
    assert.doesNotMatch(controls.lyricsStatus.textContent, /disponibles dans le widget|available in the Synchronized lyrics widget/);
  }
  assert.deepEqual(calls, []);
  controls.dispose();
});

test('a connected optional provider preserves actual clock, missing lyric and ambiguity status in both languages', async () => {
  const { controls } = await fixture();
  for (const language of ['fr', 'en']) {
    controls.update(snapshot(language, { lyrics: true, connected: true }));
    assert.match(controls.lyricsStatus.textContent, language === 'fr' ? /en attente de l’horloge/ : /waiting for the game clock/);
    controls.update(snapshot(language, { lyrics: true, connected: true }, { clockReady: true }));
    assert.match(controls.lyricsStatus.textContent, language === 'fr' ? /disponibles dans le widget Paroles synchronisées/ : /available in the Synchronized lyrics widget/);
    for (const reason of ['missing', 'ambiguous']) {
      controls.update(snapshot(language, { lyrics: true, connected: true }, { hasLyrics: false, clockReady: true, lyricsReason: reason }));
      assert.match(controls.lyricsStatus.textContent, reason === 'missing' ? language === 'fr' ? /ne contient pas de paroles/ : /contains no lyrics/ : language === 'fr' ? /ambiguës/ : /ambiguous/);
      assert.doesNotMatch(controls.lyricsStatus.textContent, /disponibles dans le widget|available in the Synchronized lyrics widget/);
    }
    controls.update(snapshot(language, { lyrics: true, connected: true }, { state: 'waiting', hasLyrics: false, clockReady: false }));
    assert.match(controls.lyricsStatus.textContent, language === 'fr' ? /en attente du morceau local/ : /waiting for the local song/);
  }
  controls.dispose();
});

test('legacy private timing remains accurate and absent optional support never promises local synchronization', async () => {
  const { controls, calls } = await fixture();
  for (const language of ['fr', 'en']) {
    controls.update({ ...snapshot(language, {}, { clockReady: true }), features: { gameplayMeasurements: true, gameWidgets: false } });
    assert.match(controls.lyricsStatus.textContent, language === 'fr' ? /disponibles dans le widget/ : /available in the Synchronized lyrics widget/);
    controls.update({ ...snapshot(language, {}, { clockReady: true }), features: { gameplayMeasurements: false, gameWidgets: false } });
    assert.match(controls.lyricsStatus.textContent, language === 'fr' ? /nécessite le module Widgets optionnel compatible/ : /requires the compatible optional Widgets module/);
    assert.doesNotMatch(controls.lyricsStatus.textContent, /disponibles dans le widget|available in the Synchronized lyrics widget/);
  }
  assert.deepEqual(calls, []); controls.dispose();
});

test('compact song diagnostics retain the local chart chooser and lyrics status', async () => {
  const { controls, calls, root } = await fixture();
  const candidate = { id: 'a'.repeat(64), title: 'Test song', artist: 'Test band', charter: 'Tester' };
  const selectionKey = 'b'.repeat(64);
  const choice = controls.choice;
  const statuses = root.children.filter(child => child.role === 'status');
  assert.equal(statuses[1], controls.lyricsStatus);
  assert.equal(root.children.some(child => child.tagName === 'h3' || child.className === 'song-visual-source-grid'), false);
  assert.equal(choice.parentElement.hidden, true);
  controls.update(snapshot('en', { lyrics: true, connected: true }, { state: 'ambiguous', selectionKey, candidates: [candidate] }));
  assert.equal(choice.parentElement.hidden, false);
  assert.match(controls.status.textContent, /choose the local version/i);
  assert.match(choice.children[1].textContent, /Test song/);
  choice.value = candidate.id;
  choice.dispatchEvent(new Event('change'));
  assert.deepEqual(calls, [['visuals.select', { id: candidate.id, selectionKey }]]);
  controls.update(snapshot('en', { lyrics: true, connected: true }, { clockReady: true }));
  assert.equal(choice.parentElement.hidden, true);
  assert.match(controls.lyricsStatus.textContent, /available in the Synchronized lyrics widget/);
  controls.dispose();
});
