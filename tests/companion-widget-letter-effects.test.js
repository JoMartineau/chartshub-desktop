'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const modules = Promise.all([
  import('../companion/dist/widgets/core/registerCoreWidgets.js'),
  import('../companion/dist/widgets/core/Gameplay/GameplayWidgets.js'),
  import('../companion/dist/widgets/engine/WidgetRenderer.js'),
  import('../companion/dist/widgets/engine/WidgetEntrance.js'),
  import('../companion/dist/themes/ThemeService.js')
]).then(values => Object.assign({}, ...values));

function createDOM(reducedMotion = false) {
  const animations = [];
  const document = {
    defaultView: { matchMedia: () => ({ matches: reducedMotion }) },
    createDocumentFragment: () => new Element(),
    createElement: () => new Element(),
  };
  class Element {
    ownerDocument = document;
    dataset = {};
    style = {};
    children = [];
    parentNode = null;
    value = '';
    get textContent() { return this.value + this.children.map(child => child.textContent).join(''); }
    set textContent(value) { this.value = value; this.replaceChildren(); }
    setAttribute(name, value) { this[name] = value; }
    appendChild(node) { node.remove(); node.parentNode = this; this.children.push(node); }
    remove() { if (this.parentNode) this.parentNode.children.splice(this.parentNode.children.indexOf(this), 1); this.parentNode = null; }
    replaceChildren(fragment) {
      for (const child of this.children) child.parentNode = null;
      this.children = [];
      for (const child of [...(fragment?.children ?? [])]) this.appendChild(child);
    }
    querySelectorAll(selector) {
      assert.equal(selector, '[data-widget-letter]');
      return this.children.flatMap(child => [...(Object.hasOwn(child.dataset, 'widgetLetter') ? [child] : []), ...child.querySelectorAll(selector)]);
    }
    animate(frames, options) {
      const animation = { target: this, frames, options, cancelled: false, cancel() { this.cancelled = true; } };
      animations.push(animation);
      return animation;
    }
  }
  return { animations, container: new Element() };
}

function widgetState(api, type) {
  const widget = [...api.createDefaultWidgets(), ...api.createGameplayWidgets()].find(value => value.type === type);
  widget.enabled = true;
  widget.visibility = { game: true, stream: true };
  const theme = new api.ThemeService().applyPreset('neon');
  return {
    widget,
    renderer: new api.WidgetRenderer(api.createDefaultRegistry()),
    state: { gameplay: { state: 'playing', isChartActive: true }, nowPlaying: {}, widgets: { instances: [widget] }, theme }
  };
}

test('letter slots keep spaces and combine accents, flags, and joined emoji into single graphemes', async () => {
  const { splitWidgetLetters } = await modules;
  assert.deepEqual(splitWidgetLetters('E\u0301 👩🏽‍🎤🇨🇦\nX'), ['E\u0301', ' ', '👩🏽‍🎤', '🇨🇦', '\n', 'X']);
});

test('custom letter slots override only their grapheme, preserving charter and theme colors in both destinations', async () => {
  const api = await modules;
  const { state, widget, renderer } = widgetState(api, 'song.charter');
  state.nowPlaying = {
    charter: 'E\u0301 👩🏽‍🎤Z',
    charterSegments: [
      { text: 'E', color: '#ff0000' }, { text: '\u0301 👩🏽‍🎤', color: '#0000ff' }, { text: 'Z' }
    ],
  };
  widget.style.letterColors = ['#00ff00', null, null, null];
  for (const destination of ['game', 'stream']) {
    const { container } = createDOM();
    renderer.render(container, state, destination);
    const outer = container.children[0];
    const inner = outer.children[0];
    assert.equal(outer.textContent, state.nowPlaying.charter);
    assert.equal(outer.style.color, state.theme.colors.mutedText);
    assert.deepEqual(inner.children.map(glyph => [glyph.textContent, glyph.style.color]), [
      ['E\u0301', '#00ff00'], [' ', '#0000ff'], ['👩🏽‍🎤', '#0000ff'], ['Z', '']
    ]);
    assert.equal(inner.style.backgroundImage, undefined, 'source segments keep their existing precedence over gradient');
  }
  const { container: explicitSource } = createDOM();
  widget.style.useSourceColors = true;
  renderer.render(explicitSource, state, 'stream');
  assert.equal(explicitSource.children[0].children[0].children[0].style.color, '#ff0000', 'explicit source selection restores the original color');
  widget.style.useSourceColors = false;
  renderer.render(explicitSource, state, 'stream');
  assert.equal(explicitSource.children[0].children[0].children[0].style.color, '#00ff00', 'turning off original colors restores the letter override');
  const title = widgetState(api, 'song.title');
  title.state.nowPlaying.title = 'ABC';
  title.widget.style.letterColors = [null, '#123456'];
  const { container } = createDOM();
  title.renderer.render(container, title.state, 'stream');
  const inner = container.children[0].children[0];
  assert.match(inner.style.backgroundImage, /^linear-gradient\(/);
  assert.deepEqual(inner.children.map(letter => [letter.style.color, letter.style.webkitTextFillColor]), [['', ''], ['#123456', 'currentColor'], ['', '']]);
});

test('wave staggers visible graphemes in stream while retaining the same active targets on ordinary updates', async () => {
  const api = await modules;
  const { state, widget, renderer } = widgetState(api, 'song.title');
  const { animations, container } = createDOM();
  state.nowPlaying.title = 'Fi x';
  widget.style.entranceAnimation = 'letter-wave';
  renderer.render(container, state, 'stream');
  assert.deepEqual(animations.map(animation => [animation.target.textContent, animation.options.delay]), [['F', 0], ['i', 21], ['x', 42]]);
  assert.match(animations[0].frames[1].transform, /translateY\(-/);
  const targets = animations.map(animation => animation.target);
  state.nowPlaying.score = 10;
  renderer.render(container, state, 'stream');
  assert.deepEqual(container.querySelectorAll('[data-widget-letter]'), targets);
  assert.equal(animations.length, 3);
  assert.equal(animations.some(animation => animation.cancelled), false);
  state.nowPlaying.title = 'Another title';
  renderer.render(container, state, 'stream');
  assert.equal(animations.length, 3, 'updates to ordinary already visible text do not replay its entrance');
  assert.equal(animations.every(animation => animation.cancelled), true);
});

test('applying letter wave animates both destinations once and follows new lyric lines without replaying ordinary syllable changes', async () => {
  const api = await modules;
  for (const destination of ['game', 'stream']) {
    const { state, widget, renderer } = widgetState(api, 'song.lyrics');
    widget.style.letterColors = [null, '#00ff00'];
    widget.config = { showNextLine: true };
    const { animations, container } = createDOM();
    const first = { current: 'Sing it', next: 'Another', currentParts: [{ text: 'Sing', state: 'active' }, { text: ' it', state: 'pending' }] };
    state.lyrics = first;
    renderer.render(container, state, destination);
    assert.equal(animations.length, 0, 'lyrics without an effect are still');
    widget.style = { ...widget.style, entranceAnimation: 'letter-wave' };
    renderer.render(container, state, destination);
    const targets = container.querySelectorAll('[data-widget-letter]');
    assert.equal(animations.length, 6, 'the upcoming line is not animated');
    assert.equal(animations[1].target.style.color, '#00ff00');
    assert.equal(animations[4].target.style.color, '#ffffff');
    state.lyrics = { ...first, currentParts: [{ text: 'Sing', state: 'sung' }, { text: ' it', state: 'active' }] };
    renderer.render(container, state, destination);
    assert.deepEqual(container.querySelectorAll('[data-widget-letter]'), targets);
    assert.equal(animations.length, 6);
    assert.equal(animations[1].target.style.opacity, '0.8');
    assert.equal(animations[1].target.style.color, '#00ff00');
    assert.equal(animations[4].target.style.color, '#ff8c1a');
    state.lyrics = { current: 'Go', next: 'Next', currentParts: [{ text: 'Go', state: 'active' }] };
    renderer.render(container, state, destination);
    assert.equal(animations.length, 8);
    assert.equal(animations.slice(0, 6).every(animation => animation.cancelled), true);
    assert.deepEqual(animations.slice(-2).map(animation => animation.target.textContent), ['G', 'o']);
  }
});

test('lyrics retain authored colors across sung syllables and keep upcoming text white in every destination', async () => {
  const api = await modules;
  const { state, widget, renderer } = widgetState(api, 'song.lyrics');
  widget.config = { showNextLine: true };
  const lyrics = {
    current: 'Sing it', next: 'Next line',
    currentParts: [{ text: 'Sing', state: 'active' }, { text: ' it', state: 'pending' }],
    currentSegments: [{ text: 'Si', color: '#E13821' }, { text: 'ng i', color: '#2082f580' }, { text: 't' }],
    nextSegments: [{ text: 'Next', color: '#37be4b' }, { text: ' line' }],
  };
  const inner = container => container.children[0].children[0];
  for (const destination of ['game', 'stream']) {
    const { container } = createDOM();
    state.lyrics = lyrics;
    renderer.render(container, state, destination);
    const [si, ng, spaceAndI, t, next] = inner(container).children;
    assert.deepEqual([si, ng, spaceAndI, t].map(run => [run.textContent, run.dataset.lyricState, run.style.color, run.style.textDecorationLine]), [
      ['Si', 'active', '#e13821', 'underline'],
      ['ng', 'active', '#2082f580', 'underline'],
      [' i', 'pending', '#ffffff', ''],
      ['t', 'pending', '#ffffff', ''],
    ]);
    assert.equal(next.textContent, '\nNext line');
    assert.equal(next.style.opacity, '0.66');
    assert.equal(next.style.color, '#ffffff');
    assert.equal(inner(container).style.backgroundImage, undefined);

    state.lyrics = { ...lyrics, currentParts: undefined };
    renderer.render(container, state, destination);
    assert.deepEqual(inner(container).children.slice(0, 3).map(run => [run.textContent, run.style.color, run.dataset.lyricState]), [
      ['Si', '#e13821', undefined], ['ng i', '#2082f580', undefined], ['t', undefined, undefined],
    ]);

    state.lyrics = { ...lyrics, currentSegments: [{ text: lyrics.current, color: 'url(https://invalid.example)' }] };
    renderer.render(container, state, destination);
    assert.equal(inner(container).children[0].textContent, 'Sing');
    assert.equal(inner(container).children[0].style.color, '#ff8c1a');
    assert.equal(inner(container).children[0].style.textDecorationLine, 'underline');

    state.lyrics = lyrics;
    widget.style.useSourceColors = false;
    renderer.render(container, state, destination);
    assert.equal(inner(container).children[0].style.color, '#ff8c1a');
    assert.equal(inner(container).children[1].style.color, '#ffffff');
    assert.equal(inner(container).children[2].textContent, '\nNext line');
    assert.deepEqual(inner(container).children[2].children, []);
    widget.style.useSourceColors = true;
  }
});

test('authored colors take precedence over old letter overrides and the cue follows the same animated glyphs', async () => {
  const api = await modules;
  const { state, widget, renderer } = widgetState(api, 'song.lyrics');
  widget.style.entranceAnimation = 'letter-wave';
  widget.style.letterColors = [null, '#123456'];
  widget.config = { showNextLine: true };
  const { animations, container } = createDOM();
  const lyrics = {
    current: 'ABCD', next: 'Next',
    currentParts: [{ text: 'AB', state: 'active' }, { text: 'CD', state: 'pending' }],
    currentSegments: [{ text: 'A', color: '#ff7700' }, { text: 'B', color: '#ffff00' }, { text: 'C', color: '#32aacc' }, { text: 'D' }],
    nextSegments: [{ text: 'Next', color: '#aabbcc' }],
  };
  state.lyrics = lyrics;
  renderer.render(container, state, 'stream');
  const targets = container.querySelectorAll('[data-widget-letter]');
  assert.equal(targets.length, 4);
  assert.deepEqual(targets.map(glyph => [glyph.style.color, glyph.style.textDecorationLine]), [
    ['#ff7700', 'underline'], ['#ffff00', 'underline'], ['#ffffff', ''], ['#ffffff', ''],
  ]);
  const upcoming = container.children[0].children[0].children[4];
  assert.equal(upcoming.style.color, '#ffffff');
  state.lyrics = { ...lyrics, currentParts: [{ text: 'AB', state: 'sung' }, { text: 'CD', state: 'active' }],
    nextSegments: [{ text: 'Next', color: '#3150a0' }] };
  renderer.render(container, state, 'stream');
  assert.deepEqual(container.querySelectorAll('[data-widget-letter]'), targets);
  assert.equal(animations.length, 4);
  assert.equal(targets[0].style.color, '#ff7700');
  assert.equal(targets[0].style.opacity, '0.8');
  assert.equal(targets[0].style.textDecorationLine, '');
  assert.equal(targets[2].style.color, '#32aacc');
  assert.equal(targets[2].style.textDecorationLine, 'underline');
  assert.equal(targets[3].style.color, '#ff8c1a');
  assert.equal(upcoming.style.color, '#ffffff');
  widget.style.useSourceColors = false;
  renderer.render(container, state, 'stream');
  assert.equal(targets[1].style.color, '#123456');
});

test('the ball follows timed syllables within one word and none retains the synchronized text colors', async () => {
  const api = await modules;
  for (const reducedMotion of [false, true]) {
    const { state, widget, renderer } = widgetState(api, 'song.lyrics');
    const { container, animations } = createDOM(reducedMotion);
    widget.config = { progressIndicator: 'ball' };
    widget.style.colorMode = 'custom';
    widget.style.color = '#7425cd';
    const phrase = (states, phraseId = '1:0') => ({ current: 'Hello world', next: null, phraseId,
      currentParts: ['Hel', 'lo', ' world'].map((text, i) => ({ text, state: states[i] })) });
    const markers = () => container.querySelectorAll('[data-widget-letter]').flatMap(letter => letter.children.filter(node => node.dataset.lyricProgressBall !== undefined));
    const hops = () => animations.filter(animation => animation.options.id === 'widget-lyric-ball').length;
    state.lyrics = phrase(['active', 'pending', 'pending']);
    renderer.render(container, state, 'stream');
    const [ball] = markers();
    assert.equal(markers().length, 1);
    assert.equal(ball['aria-hidden'], 'true');
    assert.equal(ball.parentNode.textContent, 'e');
    assert.equal(hops(), reducedMotion ? 0 : 1);
    assert.equal(container.querySelectorAll('[data-widget-letter]')[0].style.color, '#7425cd');
    assert.equal(container.querySelectorAll('[data-widget-letter]')[3].style.color, '#ffffff');

    state.lyrics.currentSegments = [{ text: 'H', color: '#ff7700' }, { text: 'el', color: '#ffff00' }, { text: 'lo world' }];
    renderer.render(container, state, 'stream');
    assert.equal(ball.parentNode.textContent, 'e', 'authored colors can split a single timed syllable');
    assert.equal(ball.style.backgroundColor, '#ffff00');
    assert.equal(hops(), reducedMotion ? 0 : 1, 'changing colors does not start another hop');

    state.lyrics = phrase(['sung', 'active', 'pending']);
    renderer.render(container, state, 'stream');
    assert.equal(markers()[0], ball);
    assert.equal(ball.parentNode.textContent, 'o');
    assert.equal(hops(), reducedMotion ? 0 : 2);

    state.lyrics = phrase(['sung', 'sung', 'active']);
    renderer.render(container, state, 'stream');
    assert.equal(markers()[0], ball);
    assert.equal(ball.parentNode.textContent, 'r');
    assert.equal(hops(), reducedMotion ? 0 : 3);

    state.lyrics = phrase(['active', 'pending', 'pending'], '1:1');
    renderer.render(container, state, 'stream');
    assert.notEqual(markers()[0], ball);
    assert.equal(markers()[0].parentNode.textContent, 'e');
    assert.equal(hops(), reducedMotion ? 0 : 4);

    widget.config = { progressIndicator: 'none' };
    renderer.render(container, state, 'stream');
    assert.equal(markers().length, 0);
    const [active, pending] = container.children[0].children[0].children;
    assert.equal(active.style.textDecorationLine, '');
    assert.equal(active.style.color, '#7425cd');
    assert.equal(pending.style.color, '#ffffff');
  }
});

test('wave respects reduced motion and limits the number of animated glyphs in a long title', async () => {
  const api = await modules;
  const { state, widget, renderer } = widgetState(api, 'song.title');
  state.nowPlaying.title = 'A'.repeat(150);
  widget.style.entranceAnimation = 'letter-wave';
  for (const reduce of [false, true]) {
    const { animations, container } = createDOM(reduce);
    renderer.render(container, state, 'stream');
    assert.equal(container.textContent, state.nowPlaying.title);
    assert.equal(animations.length, reduce ? 0 : 48);
  }
});

test('a continuous text animation survives live snapshots and takes the updated speed on Apply', async () => {
  const api = await modules;
  const { state, widget, renderer } = widgetState(api, 'song.title');
  state.nowPlaying.title = 'Playing now';
  widget.style = { ...widget.style, entranceAnimation: 'pulse', animationLoop: true, animationSpeed: 1 };
  const { animations, container } = createDOM();
  renderer.render(container, state, 'game');
  const text = container.children[0].children[0];
  assert.equal(animations.length, 1);
  assert.equal(animations[0].target, text);
  assert.equal(animations[0].options.id, 'widget-text-loop');
  assert.equal(animations[0].options.iterations, Infinity);

  state.nowPlaying.title = 'Next text';
  renderer.render(container, state, 'game');
  assert.equal(container.children[0].children[0], text);
  assert.equal(text.textContent, 'Next text');
  assert.equal(animations.length, 1);
  assert.equal(animations[0].cancelled, false);

  widget.style.animationSpeed = 2;
  renderer.render(container, state, 'game');
  assert.equal(animations.length, 2);
  assert.equal(animations[0].cancelled, true);
  assert.equal(animations[1].options.duration, animations[0].options.duration / 2);
  renderer.clear(container);
  assert.equal(animations[1].cancelled, true);
});

test('continuous letter wave keeps phase within a lyric line and attaches once to the next line', async () => {
  const api = await modules;
  const { state, widget, renderer } = widgetState(api, 'song.lyrics');
  widget.style = { ...widget.style, entranceAnimation: 'letter-wave', animationLoop: true, animationSpeed: 1.5 };
  const { animations, container } = createDOM();
  state.lyrics = { current: 'Si ng', next: null, phraseId: '1:0',
    currentParts: [{ text: 'Si', state: 'active' }, { text: ' ng', state: 'pending' }] };
  renderer.render(container, state, 'stream');
  assert.equal(animations.length, 4);
  assert(animations.every(animation => animation.options.iterations === Infinity));

  state.lyrics.currentParts = [{ text: 'Si', state: 'sung' }, { text: ' ng', state: 'active' }];
  renderer.render(container, state, 'stream');
  assert.equal(animations.length, 4);
  assert(animations.every(animation => !animation.cancelled));

  state.lyrics.phraseId = '1:1';
  renderer.render(container, state, 'stream');
  assert.equal(animations.length, 8);
  assert(animations.slice(0, 4).every(animation => animation.cancelled));
  assert(animations.slice(4).every(animation => !animation.cancelled));
});
