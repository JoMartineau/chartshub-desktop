import type { ColoredTextSegment } from '../core/types/ColoredText.js';
import { MAX_WIDGET_LETTER_COLORS } from '../core/types/Widget.js';
import { localizedPair } from '../localization/locale-pair.js';
import { normalizeColor } from '../themes/normalizeColor.js';
import { splitWidgetLetters } from '../widgets/engine/WidgetEntrance.js';

interface LetterSource {
  id: string;
  text: string;
  editable: boolean;
  color: string;
  letterColors?: readonly (string | null)[];
  useSourceColors?: boolean;
  segments?: readonly ColoredTextSegment[];
}

/** Keep the edit target stable while a song or lyric line changes. */
export class WidgetLetterColors {
  private source: LetterSource | null = null;
  private draft: (string | null)[] | null = null;
  private letters: HTMLSpanElement[] = [];
  private inherited: string[] = [];
  private colorsKey = '';
  private sampleLanguage = '';
  private readonly section: HTMLElement;
  private readonly select: HTMLSelectElement;
  private readonly picker: HTMLInputElement;
  private readonly inherit: HTMLButtonElement;
  private readonly reset: HTMLButtonElement;

  constructor(root: HTMLElement, private readonly sample: HTMLElement, markDirty: () => void, signal: AbortSignal) {
    this.section = root.querySelector('#appearance-letter-colors')!;
    this.select = root.querySelector('#appearance-letter-position')!;
    this.picker = root.querySelector('#appearance-letter-color')!;
    this.inherit = root.querySelector('#appearance-letter-inherit')!;
    this.reset = root.querySelector('#appearance-letters-reset')!;
    this.select.addEventListener('change', () => this.refresh(this.select.disabled), { signal });
    const changeColor = (): void => {
      const color = normalizeColor(this.picker.value);
      if (this.picker.disabled || !color) return;
      this.setColor(color); markDirty();
    };
    this.picker.addEventListener('input', changeColor, { signal });
    this.picker.addEventListener('change', changeColor, { signal });
    this.inherit.addEventListener('click', () => {
      if (this.inherit.disabled) return;
      this.setColor(null); markDirty();
    }, { signal });
    this.reset.addEventListener('click', () => {
      if (this.reset.disabled) return;
      this.draft = []; markDirty();
    }, { signal });
  }

  get pending(): (string | null)[] | null { return this.draft; }

  clearDraft(): void { this.draft = null; }

  update(source: LetterSource | null): void {
    const previous = this.source;
    if (source && previous && source.id === previous.id && this.draft !== null && previous.text !== source.text) {
      source = { ...source, text: previous.text, segments: previous.segments };
    }
    this.source = source;
    const document = this.sample.ownerDocument;
    const { lang } = document.documentElement;
    if (previous?.id === source?.id && previous?.text === source?.text && previous?.editable === source?.editable
      && this.sampleLanguage === lang) return;
    this.sampleLanguage = lang;
    const position = previous?.id === source?.id ? Number(this.select.value) : 0;
    const fragment = document.createDocumentFragment();
    const choices = document.createDocumentFragment();
    this.letters = [];
    this.colorsKey = '';
    if (source?.editable) {
      const letters = splitWidgetLetters(source.text).slice(0, MAX_WIDGET_LETTER_COLORS);
      letters.forEach((character, index) => {
        const glyph = document.createElement('span');
        glyph.textContent = character;
        if (character.trim()) glyph.dataset.widgetLetter = '';
        this.letters.push(glyph);
        fragment.append(glyph);
        const option = document.createElement('option');
        option.value = String(index);
        const display = character.trim() ? character : character.includes('\n')
          ? localizedPair(lang, 'Saut de ligne', 'Line break') : localizedPair(lang, 'Espace', 'Space');
        option.textContent = `${index + 1} · ${display}`;
        choices.append(option);
      });
      this.sample.replaceChildren(fragment);
    } else this.sample.textContent = source?.text ?? '';
    this.select.replaceChildren(choices);
    if (this.letters.length) this.select.value = String(Math.min(position, this.letters.length - 1));
  }

  refresh(disabled: boolean): void {
    const source = this.source;
    const colors = this.colors;
    const position = this.position;
    const unavailable = disabled || !source?.editable || position < 0;
    this.section.hidden = !source?.editable;
    this.select.disabled = unavailable;
    this.picker.disabled = unavailable;
    this.inherit.disabled = unavailable || !colors[position];
    this.reset.disabled = unavailable || !colors.some(Boolean);
    if (!source?.editable) return;
    const segments = source.useSourceColors === false ? undefined : source.segments;
    const colorsKey = JSON.stringify([source.color, segments, colors]);
    if (colorsKey !== this.colorsKey) {
      this.colorsKey = colorsKey;
      let offset = 0, segmentIndex = 0, segmentEnd = segments?.[0]?.text.length ?? 0;
      this.inherited = this.letters.map((glyph, index) => {
        while (segmentIndex + 1 < (segments?.length ?? 0) && offset >= segmentEnd) {
          segmentIndex++;
          segmentEnd += segments?.[segmentIndex]?.text.length ?? 0;
        }
        const color = segments?.[segmentIndex]?.color ?? source.color;
        glyph.style.color = colors[index] ?? color;
        offset += glyph.textContent?.length ?? 0;
        return color;
      });
    }
    const displayedColor = colors[position] ?? this.inherited[position] ?? source.color;
    if (this.picker !== this.picker.ownerDocument.activeElement) this.picker.value = displayedColor.slice(0, 7);
  }

  private get colors(): readonly (string | null)[] { return this.draft ?? this.source?.letterColors ?? []; }
  private get position(): number {
    const position = Number(this.select.value);
    return Number.isInteger(position) && position >= 0 && position < this.letters.length ? position : -1;
  }

  private setColor(color: string | null): void {
    const position = this.position;
    if (position < 0) return;
    const colors = [...this.colors];
    while (colors.length <= position) colors.push(null);
    colors[position] = color;
    while (colors.at(-1) === null) colors.pop();
    this.draft = colors;
  }
}
