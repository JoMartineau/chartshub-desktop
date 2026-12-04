'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { createDocument } = require('./floating-panel-dom.cjs');

test('letter colors edit grapheme positions, inherit the source and keep a stable draft', async t => {
  const { WidgetLetterColors } = await import('../companion/dist/settings/WidgetLetterColors.js');
  const document = createDocument();
  document.createDocumentFragment = () => document.createElement('fragment');
  const root = document.createElement('main');
  const controls = new Map();
  for (const [id, tag] of Object.entries({
    'appearance-letter-colors': 'fieldset', 'appearance-letter-position': 'select', 'appearance-letter-color': 'input',
    'appearance-letter-inherit': 'button', 'appearance-letters-reset': 'button', 'appearance-animation-sample': 'span',
  })) {
    const element = document.createElement(tag);
    element.id = id;
    element.replaceChildren = (...nodes) => {
      element.textContent = '';
      element.append(...nodes.flatMap(node => node.tagName === 'fragment' ? node.children : [node]));
    };
    controls.set(id, element);
    root.append(element);
  }
  const sample = controls.get('appearance-animation-sample');
  const position = controls.get('appearance-letter-position');
  const picker = controls.get('appearance-letter-color');
  const restoreLetter = controls.get('appearance-letter-inherit');
  const restoreAll = controls.get('appearance-letters-reset');
  const section = controls.get('appearance-letter-colors');
  const abort = new AbortController();
  t.after(() => abort.abort());
  let edits = 0;
  const editor = new WidgetLetterColors(root, sample, () => { edits++; editor.refresh(false); }, abort.signal);
  const source = {
    id: 'song-charter', text: 'A e\u0301😀', editable: true, color: '#112233',
    segments: [{ text: 'A ', color: '#dd2233' }, { text: 'e\u0301😀', color: '#2244dd' }],
  };
  editor.update(source); editor.refresh(false);
  assert.equal(picker.value, '#dd2233');
  assert.deepEqual(position.children.map(option => option.textContent), ['1 · A', '2 · Espace', '3 · e\u0301', '4 · 😀']);
  assert.equal(Object.hasOwn(sample.children[1].dataset, 'widgetLetter'), false);
  assert.equal(Object.hasOwn(sample.children[2].dataset, 'widgetLetter'), true);
  position.value = '2'; position.dispatchEvent(new Event('change'));
  assert.equal(picker.value, '#2244dd');
  picker.value = '#d01a77'; picker.dispatchEvent(new Event('input'));
  assert.deepEqual(editor.pending, [null, null, '#d01a77']);
  assert.equal(sample.children[2].style.color, '#d01a77');
  editor.update({ ...source, text: 'Another song', segments: undefined }); editor.refresh(false);
  assert.equal(sample.textContent, source.text, 'pending edits keep the same title and positions');
  position.value = '3'; position.dispatchEvent(new Event('change'));
  picker.value = '#ffeeaa'; picker.dispatchEvent(new Event('change'));
  assert.deepEqual(editor.pending, [null, null, '#d01a77', '#ffeeaa']);
  restoreLetter.click();
  assert.deepEqual(editor.pending, [null, null, '#d01a77']);
  assert.equal(picker.value, '#2244dd');
  restoreAll.click();
  assert.deepEqual(editor.pending, []);
  assert.equal(sample.children[2].style.color, '#2244dd');
  assert.equal(restoreAll.disabled, true);
  assert.equal(edits, 4);

  editor.clearDraft();
  editor.update({ id: 'song-artwork', text: 'Album', editable: false, color: '#112233' });
  editor.refresh(false);
  assert.equal(sample.textContent, 'Album');
  assert.equal(section.hidden, true);
  assert.equal(position.disabled, true);
  assert.equal(picker.disabled, true);
});
