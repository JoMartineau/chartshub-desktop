import type { AppState } from '../../core/state/AppState.js';
import { validateColoredTextSegments, type ColoredTextSegment } from '../../core/types/ColoredText.js';
import { validateLyricParts, type LyricPart } from '../../core/types/Lyrics.js';
import { MAX_WIDGET_LETTER_COLORS, type WidgetDestination, type WidgetEntranceAnimation } from '../../core/types/Widget.js';
import { resolveWidgetStyle, type ResolvedWidgetStyle } from '../../themes/ThemeResolver.js';
import { normalizeColor } from '../../themes/normalizeColor.js';
import type { LyricsConfig } from '../core/Gameplay/LyricsConfig.js';
import { WidgetErrorBoundary } from './WidgetErrorBoundary.js';
import type { WidgetErrorHandler } from './WidgetErrorBoundary.js';
import { WidgetRegistry } from './WidgetRegistry.js';
import { playWidgetEntrance, splitWidgetLetters } from './WidgetEntrance.js';
import { meaningfulText } from './WidgetSelectors.js';
import { isWidgetVisible } from './VisibilityResolver.js';

export interface WidgetRenderModel {
  id: string;
  type: string;
  text: string;
  artworkKey?: string;
  segments?: ColoredTextSegment[];
  preferSourceColors?: boolean;
  lines?: string[];
  lyrics?: { runs?: LyricRun[]; activeSyllable?: LyricRange; phraseId?: string; highlight: string; indicator: LyricsConfig['progressIndicator'] };
  position: { x: number; y: number };
  size: { width: number; height: number };
  style: ResolvedWidgetStyle;
}

type LyricRun = ColoredTextSegment & { state?: LyricPart['state'] };
type LyricRange = { start: number; end: number };
const DEFAULT_LYRIC_HIGHLIGHT = '#ff8c1a';
const LYRIC_FONT_FAMILY = '"Segoe UI", Arial, sans-serif';

interface LyricFit {
  key: string;
  currentSize: number;
  nextSize?: number;
}

interface LetterContent {
  line: string;
  phraseId?: string;
  element: HTMLElement;
  glyphs: Array<{ offset: number; element: HTMLElement }>;
  upcoming?: HTMLElement;
  upcomingText?: string;
  ball?: HTMLElement;
  ballTarget?: HTMLElement;
  ballSyllable?: LyricRange;
  ballAnimation?: Pick<Animation, 'cancel'>;
  signature?: string;
}

interface RenderedWidget {
  element: HTMLElement;
  mode: WidgetEntranceAnimation;
  loop: boolean;
  speed: number;
  letters?: LetterContent;
  text?: HTMLElement;
  textSignature?: string;
  lyricFit?: LyricFit;
  animation?: Pick<Animation, 'cancel'>;
}

function createLetterContent(document: Document, line: string, phraseId?: string, timedLyrics = false): LetterContent {
  const element = document.createElement('span');
  let offset = 0;
  const limit = timedLyrics ? line.length : MAX_WIDGET_LETTER_COLORS;
  const glyphs = splitWidgetLetters(line).slice(0, limit).map(letter => {
    const span = document.createElement('span');
    if (/\S/u.test(letter)) span.dataset.widgetLetter = '';
    span.textContent = letter;
    element.appendChild(span);
    const glyph = { offset, element: span };
    offset += letter.length;
    return glyph;
  });
  if (offset < line.length) {
    const remainder = document.createElement('span');
    remainder.textContent = line.slice(offset);
    element.appendChild(remainder);
  }
  return { element, glyphs, line, phraseId };
}

/** Intersect independently bounded syllable timings and authored colors. */
function combineLyricRuns(line: string, parts?: LyricPart[], segments?: ColoredTextSegment[]): LyricRun[] | undefined {
  if (!parts || !segments) return parts ?? segments;
  const runs: LyricRun[] = [];
  let partIndex = 0, segmentIndex = 0, offset = 0;
  let partEnd = parts[0]!.text.length, segmentEnd = segments[0]!.text.length;
  while (offset < line.length) {
    const end = Math.min(partEnd, segmentEnd);
    const { color } = segments[segmentIndex]!;
    runs.push({ text: line.slice(offset, end), state: parts[partIndex]!.state, ...(color ? { color } : {}) });
    offset = end;
    if (offset === partEnd) partEnd += parts[++partIndex]?.text.length ?? 0;
    if (offset === segmentEnd) segmentEnd += segments[++segmentIndex]?.text.length ?? 0;
  }
  return runs;
}

function activeLyricSyllable(parts?: LyricPart[]): LyricRange | undefined {
  let start = 0;
  for (const part of parts ?? []) {
    const end = start + part.text.length;
    if (part.state === 'active') return { start, end };
    start = end;
  }
}

function runColor(run: LyricRun | undefined, highlight?: string, override?: string | null): string | undefined {
  if (run?.state === 'pending') return '#ffffff';
  return override ?? run?.color ?? (run?.state ? highlight : undefined);
}

function applyLyricPhase(element: HTMLElement, run?: LyricRun, indicator?: LyricsConfig['progressIndicator']): void {
  element.style.opacity = run?.state === 'sung' ? '0.8' : '';
  element.style.textDecorationLine = indicator === 'line' && run?.state === 'active' ? 'underline' : '';
  if (run?.state) element.dataset.lyricState = run.state;
  else delete element.dataset.lyricState;
}

function appendColoredSegments(document: Document, element: HTMLElement, segments: ColoredTextSegment[]): void {
  for (const segment of segments) {
    const run = document.createElement('span');
    run.className = 'companion-widget-segment';
    run.textContent = segment.text;
    if (segment.color) {
      run.style.color = segment.color;
      run.style.webkitTextFillColor = 'currentColor';
    }
    element.appendChild(run);
  }
}

function createUpcoming(document: Document, fontSize?: number): HTMLElement {
  const element = document.createElement('span');
  element.style.opacity = '0.66';
  element.style.color = '#ffffff';
  element.style.webkitTextFillColor = 'currentColor';
  if (fontSize !== undefined) element.style.fontSize = `${fontSize}px`;
  return element;
}

function updateLyricBall(content: LetterContent, syllable?: LyricRange): void {
  const current = content.ballSyllable;
  if (syllable && current?.start === syllable.start && current.end === syllable.end) {
    if (content.ball && content.ballTarget) content.ball.style.backgroundColor = content.ballTarget.style.color || 'currentColor';
    return;
  }

  const previousTarget = content.ballTarget;
  content.ballAnimation?.cancel();
  content.ballAnimation = undefined;
  content.ball?.remove();
  if (content.ballTarget) content.ballTarget.style.position = '';
  content.ballTarget = undefined;
  content.ballSyllable = undefined;
  if (!syllable) return;

  const { start, end } = syllable;
  const letters = content.glyphs.filter(({ offset, element }) => offset >= start && offset < end && element.dataset.widgetLetter !== undefined);
  const target = letters[Math.floor(letters.length / 2)]?.element;
  if (!target) return;
  const ball = content.ball ?? target.ownerDocument.createElement('span');
  if (!content.ball) {
    ball.setAttribute('aria-hidden', 'true');
    ball.dataset.lyricProgressBall = '';
    Object.assign(ball.style, {
      position: 'absolute', left: '50%', top: 'calc(100% + .08em)', width: '.25em', height: '.25em',
      borderRadius: '50%', boxShadow: '0 1px 3px #000a',
      pointerEvents: 'none', transform: 'translate(-50%, -50%)',
    });
    content.ball = ball;
  }
  ball.style.backgroundColor = target.style.color || 'currentColor';
  target.style.position = 'relative';
  target.appendChild(ball);
  content.ballTarget = target;
  content.ballSyllable = syllable;
  if (typeof ball.animate === 'function' && !ball.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    const sameLayout = previousTarget?.offsetParent && previousTarget.offsetParent === target.offsetParent;
    const dx = sameLayout && previousTarget
      ? previousTarget.offsetLeft + previousTarget.offsetWidth / 2 - target.offsetLeft - target.offsetWidth / 2 : 0;
    const dy = sameLayout && previousTarget ? previousTarget.offsetTop - target.offsetTop : 0;
    content.ballAnimation = ball.animate([
      { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))` },
      { transform: `translate(calc(-50% + ${dx / 2}px), calc(-180% + ${dy / 2}px))`, offset: .5 },
      { transform: 'translate(-50%, -50%)' },
    ], { id: 'widget-lyric-ball', duration: 110, easing: 'ease-out' });
  }
}

function updateLetterContent(content: LetterContent, model: WidgetRenderModel, nextSize?: number): void {
  const next = model.type === 'song.lyrics' ? model.lines?.[1] : undefined;
  const signature = JSON.stringify([model.style.letterColors, model.segments, model.preferSourceColors, model.lyrics, next, nextSize]);
  if (content.signature === signature) return;
  content.signature = signature;
  const lyrics = model.lyrics;
  const runs: LyricRun[] = lyrics?.runs ?? model.segments ?? [];
  let runIndex = 0;
  let runEnd = runs[0]?.text.length ?? Infinity;
  content.glyphs.forEach(({ offset, element }, index) => {
    while (offset >= runEnd && runIndex < runs.length) runEnd += runs[++runIndex]?.text.length ?? Infinity;
    const run = runs[runIndex];
    const override = (lyrics || model.preferSourceColors) && run?.color ? run.color : model.style.letterColors[index];
    const color = runColor(run, lyrics?.highlight, override) ?? '';
    element.style.color = color;
    // An explicitly colored glyph must remain solid even over the widget's clipped gradient.
    element.style.webkitTextFillColor = color ? 'currentColor' : '';
    applyLyricPhase(element, run, lyrics?.indicator);
  });
  if (lyrics?.indicator === 'ball' || content.ballTarget) {
    updateLyricBall(content, lyrics?.indicator === 'ball' ? lyrics.activeSyllable : undefined);
  }
  if (!content.upcoming && next) {
    content.upcoming = createUpcoming(content.element.ownerDocument, nextSize);
    content.element.appendChild(content.upcoming);
  }
  if (content.upcoming && content.upcomingText !== next) {
    content.upcoming.textContent = next ? '\n' + next : '';
    content.upcomingText = next;
  }
  if (content.upcoming && nextSize !== undefined) content.upcoming.style.fontSize = `${nextSize}px`;
}

function renderBaseText(document: Document, text: HTMLElement, model: WidgetRenderModel, nextSize?: number): void {
  if (model.lyrics) {
    for (const part of model.lyrics.runs ?? [{ text: model.lines?.[0] ?? model.text }]) {
      const run = document.createElement('span');
      run.textContent = part.text;
      const color = runColor(part, model.lyrics.highlight);
      if (color) run.style.color = color;
      applyLyricPhase(run, part, model.lyrics.indicator);
      text.appendChild(run);
    }
    const next = model.lines?.[1];
    if (next) {
      const upcoming = createUpcoming(document, nextSize);
      upcoming.textContent = '\n' + next;
      text.appendChild(upcoming);
    }
  } else if (model.segments) {
    appendColoredSegments(document, text, model.segments);
  } else text.textContent = model.lines ? model.lines.join('\n') : model.text;
}

function boundedNumber(value: number | undefined, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
}

// Literal chart words may be metadata sentinels such as "Unknown" or "Na".
function lyricText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim() || null;
}

export class WidgetRenderer {
  private readonly boundary: WidgetErrorBoundary;
  private readonly artwork = new WeakMap<HTMLElement, Map<string, HTMLImageElement>>();
  private readonly renderedWidgets = new WeakMap<HTMLElement, Map<string, RenderedWidget>>();
  private readonly lyricMeasure = new WeakMap<Document, CanvasRenderingContext2D | null>();

  constructor(private readonly registry: WidgetRegistry, onError?: WidgetErrorHandler,
    private readonly artworkUrl: (key: string) => string = key => `/song-artwork/${key}`) {
    this.boundary = new WidgetErrorBoundary(onError);
  }

  private fitLyrics(document: Document, rendered: RenderedWidget, model: WidgetRenderModel): LyricFit {
    const { fontSize, fontWeight } = model.style;
    const [current = model.text, next] = model.lines ?? [];
    const key = JSON.stringify([current, next, model.size.width, fontSize, fontWeight]);
    if (rendered.lyricFit?.key === key) return rendered.lyricFit;

    if (!this.lyricMeasure.has(document)) {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext?.('2d') ?? null;
      if (context) context.fontKerning = 'none';
      this.lyricMeasure.set(document, context);
    }
    const context = this.lyricMeasure.get(document);
    if (context) context.font = `${fontWeight} ${fontSize}px ${LYRIC_FONT_FAMILY}`;
    const available = Math.max(1, model.size.width - 8);
    const floor = Math.min(12, fontSize);
    const fit = (line: string): number => {
      const width = context?.measureText(line).width ?? 0;
      return width > available ? Math.max(floor, Math.floor(fontSize * available / width * 10) / 10) : fontSize;
    };
    const result = { key, currentSize: fit(current), ...(next ? { nextSize: fit(next) } : {}) };
    rendered.lyricFit = result;
    return result;
  }

  /** DOM-independent rendering makes visibility and fault isolation testable. */
  renderWidgetModels(state: AppState, destination: WidgetDestination = 'game'): WidgetRenderModel[] {
    const models: WidgetRenderModel[] = [];
    for (const instance of state.widgets.instances) {
      const model = this.boundary.run(instance, () => {
        const registration = this.registry.get(instance.type);
        if (!registration || !isWidgetVisible(instance, registration.definition, state, destination)) return null;
        const content = registration.component(state, instance);
        const selectText = instance.type === 'song.lyrics' ? lyricText : meaningfulText;
        const artworkKey = instance.type === 'song.artwork' && typeof content?.artworkKey === 'string'
          && /^[a-f0-9]{64}$/.test(content.artworkKey) ? content.artworkKey : null;
        const text = artworkKey ? '' : selectText(content?.text);
        if (text === null) return null;
        const defaultSize = registration.definition.defaultSize;
        const style = resolveWidgetStyle(instance, state.theme);
        const segments = style.useSourceColors ? validateColoredTextSegments(content?.segments, text) : undefined;
        const lines = Array.isArray(content?.lines) && content.lines.length <= 8
          ? content.lines.map(selectText).filter((line): line is string => line !== null).map(line => line.slice(0,512)) : undefined;
        const lyricLine = instance.type === 'song.lyrics' ? lines?.[0] : undefined;
        const parts = lyricLine ? validateLyricParts(content?.currentLyricParts, lyricLine) : undefined;
        const runs = lyricLine ? combineLyricRuns(lyricLine, parts,
          style.useSourceColors ? validateColoredTextSegments(content?.currentLyricSegments, lyricLine) : undefined) : undefined;
        const customColor = instance.style?.colorMode === 'theme' || typeof instance.style?.color !== 'string' ? null : normalizeColor(instance.style.color);
        const indicator: LyricsConfig['progressIndicator'] = instance.config.progressIndicator === 'ball' || instance.config.progressIndicator === 'none' ? instance.config.progressIndicator : 'line';
        return {
          id: instance.id,
          type: instance.type,
          text,
          ...(artworkKey ? { artworkKey } : {}),
          ...(segments ? { segments } : {}),
          ...(instance.style?.useSourceColors === true ? { preferSourceColors: true } : {}),
          ...(lines?.length ? { lines } : {}),
          ...(lyricLine ? { lyrics: { runs, indicator, phraseId: state.lyrics?.phraseId,
            activeSyllable: indicator === 'ball' ? activeLyricSyllable(parts) : undefined,
            highlight: customColor ?? DEFAULT_LYRIC_HIGHLIGHT } } : {}),
          position: {
            x: boundedNumber(instance.position.x, 0, -100000, 100000),
            y: boundedNumber(instance.position.y, 0, -100000, 100000)
          },
          size: {
            width: boundedNumber(instance.size.width, boundedNumber(defaultSize.width, 200, 1, 100000), 1, 100000),
            height: boundedNumber(instance.size.height, boundedNumber(defaultSize.height, 40, 1, 100000), 1, 100000)
          },
          style
        };
      });
      if (model !== null) models.push(model);
    }
    return models;
  }

  render(container: HTMLElement, state: AppState, destination: WidgetDestination = 'game'): void {
    const document = container.ownerDocument;
    const fragment = document.createDocumentFragment();
    const artwork = new Map<string, HTMLImageElement>();
    const previousWidgets = this.renderedWidgets.get(container);
    let renderedWidgets: Map<string, RenderedWidget> | undefined;
    const entrances: Array<{ rendered: RenderedWidget; target: HTMLElement }> = [];
    for (const model of this.renderWidgetModels(state, destination)) {
      this.boundary.run(model, () => {
        const fixedGameplayLines = !!model.lines?.length && ['gameplay.accuracy','gameplay.combo','gameplay.fc','gameplay.progress','gameplay.comparison','session.goal','session.history'].includes(model.type);
        const configuredMode = model.style.entranceAnimation;
        const textEffect = configuredMode === 'pulse' || configuredMode === 'sway' || configuredMode === 'bounce';
        const mode = model.artworkKey && (textEffect || configuredMode === 'letter-wave') ? 'none' : configuredMode;
        const animates = mode !== 'none';
        const wave = animates && mode === 'letter-wave';
        const loop = animates && !model.artworkKey && model.style.animationLoop;
        const speed = model.style.animationSpeed;
        const animateText = loop || textEffect;
        const ball = model.lyrics?.indicator === 'ball' && model.lyrics.runs?.some(run => run.state !== undefined);
        const usesLetters = !model.artworkKey && (wave || ball || model.style.letterColors.some(color => color !== null));
        const track = animates || usesLetters || !!model.lyrics;
        const old = track ? previousWidgets?.get(model.id) : undefined;
        const previous = old?.mode === mode && old.loop === loop && old.speed === speed ? old : undefined;
        const rendered: RenderedWidget = previous ?? { element: document.createElement('span'), mode, loop, speed };
        const { element } = rendered;
        const line = usesLetters
          ? model.type === 'song.lyrics' ? model.lines?.[0] ?? model.text : model.lines?.join('\n') ?? model.text
          : null;
        const reusedLetters = line !== null && previous?.letters?.line === line && previous.letters.phraseId === model.lyrics?.phraseId;
        if (previous?.letters && !reusedLetters) {
          if (wave) previous.animation?.cancel();
          previous.letters.ballAnimation?.cancel();
        }
        if (track) {
          (renderedWidgets ??= new Map()).set(model.id, rendered);
        }
        element.className = 'companion-widget';
        element.dataset.widgetId = model.id;
        element.dataset.widgetType = model.type;
        if (model.artworkKey) {
          const id = `${model.id}:${model.artworkKey}`;
          let image = this.artwork.get(container)?.get(id);
          if (!image) {
            image = document.createElement('img');
            image.alt = '';
            Object.assign(image.style, { display: 'block', width: '100%', height: '100%', objectFit: 'contain' });
            image.addEventListener('error', () => { image!.style.visibility = 'hidden'; }, { once: true });
            const source = this.artworkUrl(model.artworkKey);
            if (source) image.src = source;
          }
          artwork.set(id, image);
          Object.assign(element.style, {
            position: 'absolute', left: `${model.position.x}px`, top: `${model.position.y}px`,
            width: `${model.size.width}px`, height: `${model.size.height}px`, pointerEvents: 'none',
            backgroundColor: model.style.backgroundColor, outline: `1px solid ${model.style.borderColor}`, outlineOffset: '-1px',
          });
          element.appendChild(image);
          fragment.appendChild(element);
          if (animates && !previous) entrances.push({ rendered, target: element });
          return;
        }
        const letters = line === null ? undefined : reusedLetters ? previous?.letters
          : createLetterContent(document, line, model.lyrics?.phraseId, !!model.lyrics);
        const lyricFit = model.lyrics ? this.fitLyrics(document, rendered, model) : undefined;
        const fontSize = lyricFit?.currentSize ?? model.style.fontSize;
        const previousText = previous?.text;
        const retainPlainText = animateText || !!lyricFit;
        const reusedPlainText = retainPlainText && !previous?.letters ? previousText : undefined;
        const text = letters?.element ?? reusedPlainText ?? document.createElement('span');
        rendered.letters = letters;
        rendered.text = text;
        text.className = 'companion-widget-text';
        if (letters) updateLetterContent(letters, model, lyricFit?.nextSize);
        else {
          const signature = retainPlainText ? JSON.stringify([model.text, model.segments, model.lines, model.lyrics, lyricFit?.nextSize]) : undefined;
          if (!reusedPlainText || rendered.textSignature !== signature) {
            if (reusedPlainText) text.textContent = '';
            renderBaseText(document, text, model, lyricFit?.nextSize);
          }
          rendered.textSignature = signature;
        }
        Object.assign(element.style, {
          position: 'absolute',
          left: `${model.position.x}px`,
          top: `${model.position.y}px`,
          width: `${model.size.width}px`,
          height: lyricFit ? 'auto' : `${model.size.height}px`,
          minHeight: lyricFit ? `${model.size.height}px` : '',
          display: lyricFit ? 'grid' : '',
          gridTemplateColumns: lyricFit ? 'minmax(0, 1fr)' : '',
          alignItems: lyricFit ? 'center' : '',
          color: model.style.color,
          backgroundColor: model.style.backgroundColor,
          boxShadow: `inset 0 0 0 1px ${model.style.borderColor}`,
          fontSize: `${fontSize}px`,
          fontFamily: lyricFit ? LYRIC_FONT_FAMILY : '',
          fontWeight: String(model.style.fontWeight),
          lineHeight: '1.25',
          whiteSpace: fixedGameplayLines ? 'pre' : model.lines ? 'pre-line' : 'nowrap',
          overflow: 'visible',
          pointerEvents: 'none'
        });
        const shadowColor = model.style.shadowColor ?? '#000000e6';
        const shadows = [`0 2px 6px ${shadowColor}`, `0 0 2px ${shadowColor}`];
        if (model.style.glow.enabled) shadows.push(`0 0 ${model.style.glow.blur}px ${model.style.glow.color}`);
        // Padding outside the unchanged widget rectangle gives shadows room while
        // preserving text ellipsis inside the original content width.
        const padding = Math.max(8, model.style.glow.enabled ? Math.ceil(model.style.glow.blur) : 0, ball ? Math.ceil(fontSize * .9) : 0);
        Object.assign(text.style, {
          display: 'block',
          boxSizing: 'border-box',
          width: `calc(100% + ${padding * 2}px)`,
          // Large fonts may extend below the fixed layout frame without clipping a line.
          height: lyricFit ? 'auto' : `${Math.max(model.size.height, fontSize * 1.25) + padding * 2}px`,
          padding: `${padding}px`,
          margin: `-${padding}px`,
          whiteSpace: fixedGameplayLines ? 'pre' : model.lines ? 'pre-line' : 'nowrap',
          overflow: 'hidden',
          textOverflow: lyricFit ? 'clip' : 'ellipsis',
          textAlign: lyricFit ? 'center' : '',
          overflowWrap: lyricFit ? 'anywhere' : '',
          textShadow: shadows.join(', '),
        });
        if (model.style.gradient.enabled && !model.segments && !model.lyrics?.runs) {
          // Text shadows paint above a clipped background and obscure its colors.
          // Filter the composed glyphs instead, keeping each shadow behind them.
          const filters = [`drop-shadow(0 2px 3px ${shadowColor})`, `drop-shadow(0 0 1px ${shadowColor})`];
          if (model.style.glow.enabled) filters.push(`drop-shadow(0 0 ${model.style.glow.blur / 2}px ${model.style.glow.color})`);
          Object.assign(text.style, {
            backgroundImage: `linear-gradient(${model.style.gradient.angle}deg, ${model.style.gradient.from}, ${model.style.gradient.to})`,
            backgroundOrigin: 'content-box',
            backgroundClip: 'text',
            webkitBackgroundClip: 'text',
            color: 'transparent',
            webkitTextFillColor: 'transparent',
            textShadow: 'none',
            filter: filters.join(' '),
          });
        } else if (text.style.backgroundImage) {
          Object.assign(text.style, { backgroundImage: '', backgroundOrigin: '', backgroundClip: '', webkitBackgroundClip: '', color: '', webkitTextFillColor: '', filter: '' });
        }
        if (text !== previousText) {
          if (previousText) element.replaceChildren();
          element.appendChild(text);
        }
        // Reuse ongoing animations across live updates. A new glyph set takes
        // its own wave and a loop moves to a replacement text element.
        if (animates && (!previous || (wave && model.type === 'song.lyrics' && !reusedLetters) || (loop && text !== previousText))) {
          if (!wave) previous?.animation?.cancel();
          entrances.push({ rendered, target: animateText ? text : element });
        }
        fragment.appendChild(element);
      });
    }
    container.replaceChildren(fragment);
    if (artwork.size) this.artwork.set(container, artwork);
    else this.artwork.delete(container);
    for (const [id, previous] of previousWidgets ?? []) {
      if (renderedWidgets?.get(id) !== previous) {
        previous.animation?.cancel();
        previous.letters?.ballAnimation?.cancel();
      }
    }
    if (renderedWidgets) this.renderedWidgets.set(container, renderedWidgets);
    else this.renderedWidgets.delete(container);
    for (const { rendered, target } of entrances) {
      rendered.animation = playWidgetEntrance(target, rendered.mode, { loop: rendered.loop, speed: rendered.speed });
    }
  }

  clear(container: HTMLElement): void {
    this.artwork.delete(container);
    for (const rendered of this.renderedWidgets.get(container)?.values() ?? []) {
      rendered.animation?.cancel();
      rendered.letters?.ballAnimation?.cancel();
    }
    this.renderedWidgets.delete(container);
    container.replaceChildren();
  }
}
