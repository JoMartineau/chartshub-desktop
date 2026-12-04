import type { AppState } from '../core/state/AppState.js';
import type { WidgetEntranceAnimation, WidgetInstance, WidgetStyle } from '../core/types/Widget.js';
import { isWidgetEntranceAnimation } from '../core/types/Widget.js';
import { validateColoredTextSegments } from '../core/types/ColoredText.js';
import type { ThemeColorToken, ThemeEffects, ThemeSettings } from '../themes/types.js';
import { THEME_COLOR_TOKENS } from '../themes/types.js';
import { themePresets } from '../themes/ThemePresets.js';
import { createDefaultTheme } from '../themes/ThemeService.js';
import { normalizeColor } from '../themes/normalizeColor.js';
import { resolveWidgetStyle } from '../themes/ThemeResolver.js';
import { createDefaultRegistry } from '../widgets/core/index.js';
import { playWidgetEntrance } from '../widgets/engine/WidgetEntrance.js';
import { widgetLabel } from '../widgets/engine/WidgetLabels.js';
import { ColorField } from './ColorField.js';
import { WidgetLetterColors } from './WidgetLetterColors.js';

interface ThemeSnapshot {
  state: AppState;
  editor?: { revision: number; canUndo: boolean; canRedo: boolean };
}
interface ThemeControlOptions {
  root: HTMLElement;
  command: (name: string, payload?: unknown) => Promise<unknown>;
}
type ClearDraft = 'none' | 'effects' | 'appearance' | 'all';
type FeedbackScope = 'theme' | 'appearance';
const artworkAnimations = new Set<WidgetEntranceAnimation>(['none', 'fade', 'slide-up', 'zoom-in']);
const tokenLabels: Record<ThemeColorToken, string> = {
  primary: 'Primaire', secondary: 'Secondaire', accent: 'Accent', text: 'Texte', mutedText: 'Texte secondaire',
  background: 'Fond', border: 'Bordure', progress: 'Progression · à venir', glow: 'Lueur', shadow: 'Ombre',
};
/** Overlay appearance controls; draft inputs never alter the live store until committed. */
export class ThemeControls {
  private readonly abort = new AbortController();
  private readonly colorInputs = new Map<ThemeColorToken, HTMLInputElement>();
  private readonly colorFields: ColorField[] = [];
  private readonly registry = createDefaultRegistry();
  private readonly letterEditor: WidgetLetterColors;
  private snapshot: ThemeSnapshot | null = null;
  private selectedWidget = '';
  private appearanceTarget: string | null = null;
  private appearanceSelectionRevision = 0;
  private renderedAppearanceWidget: string | undefined;
  private optionIds = '';
  private busy = false;
  private effectsDirty = false;
  private appearanceDirty = false;
  private appearanceStyleDirty = false;
  private readonly frameColorsDirty = new Set<'background' | 'border'>();
  private glowDirty = false;
  private gradientDirty = false;
  private entrancePreview?: Pick<Animation, 'cancel'>;

  constructor(private readonly options: ThemeControlOptions) {
    const document = options.root.ownerDocument;
    const signal = this.abort.signal;
    this.letterEditor = new WidgetLetterColors(options.root, this.element('#appearance-animation-sample'), () => {
      this.appearanceDirty = true;
      this.refreshAvailability();
    }, signal);
    const preset = this.element<HTMLSelectElement>('#theme-preset');
    for (const entry of themePresets) {
      const option = document.createElement('option'); option.value = entry.id; option.textContent = entry.name; preset.append(option);
    }
    preset.addEventListener('change', () => { void this.send('theme.preset', { revision: this.revision, id: preset.value }, 'effects'); }, { signal });
    this.element('#theme-preset-reset').addEventListener('click', () => { void this.send('theme.preset', { revision: this.revision, id: preset.value }, 'effects'); }, { signal });
    for (const token of THEME_COLOR_TOKENS) {
      const label = document.createElement('label'); label.className = 'theme-color-field';
      const title = document.createElement('span'); title.className = 'theme-color-label'; title.textContent = tokenLabels[token];
      const control = document.createElement('span'); control.className = 'theme-color-control';
      const input = document.createElement('input'); input.type = 'text'; input.id = `theme-color-${token}`;
      input.dataset.themeToken = token; input.spellcheck = false; input.autocomplete = 'off'; input.disabled = true;
      input.setAttribute('aria-describedby', 'theme-color-format');
      input.addEventListener('change', () => { void this.commitColor(token, input); }, { signal });
      label.htmlFor = input.id;
      control.append(input); label.append(title, control); this.element('#theme-colors').append(label);
      this.colorInputs.set(token, input);
      this.colorFields.push(new ColorField(input, tokenLabels[token]));
    }
    for (const id of ['#theme-glow-enabled', '#theme-glow-blur', '#theme-gradient-enabled', '#theme-gradient-from', '#theme-gradient-to', '#theme-gradient-angle']) {
      this.element(id).addEventListener('input', () => { this.effectsDirty = true; this.refreshAvailability(); }, { signal });
      this.element(id).addEventListener('change', () => { this.effectsDirty = true; this.refreshAvailability(); }, { signal });
    }
    this.element('#theme-effects-apply').addEventListener('click', () => { void this.commitEffects(); }, { signal });
    this.element('#theme-undo').addEventListener('click', () => { void this.send('editor.undo', undefined, 'all'); }, { signal });
    this.element('#theme-redo').addEventListener('click', () => { void this.send('editor.redo', undefined, 'all'); }, { signal });
    this.element<HTMLSelectElement>('#appearance-widget').addEventListener('change', event => {
      if (this.appearanceTarget === null && !this.busy) this.selectAppearanceWidget((event.target as HTMLSelectElement).value);
      this.render();
    }, { signal });
    const editAnimation = (event: Event): void => {
      const input = event.currentTarget as HTMLInputElement | HTMLSelectElement;
      if (input.disabled) return;
      this.stopEntrancePreview();
      input.removeAttribute('aria-invalid');
      this.appearanceDirty = true;
      this.refreshAvailability();
    };
    this.element('#appearance-entrance-animation').addEventListener('change', editAnimation, { signal });
    this.element('#appearance-animation-loop').addEventListener('change', editAnimation, { signal });
    this.element('#appearance-animation-speed').addEventListener('input', editAnimation, { signal });
    const themePanel = this.element<HTMLDetailsElement>('#theme-panel');
    themePanel.addEventListener('toggle', () => { if (!themePanel.open) this.stopEntrancePreview(); }, { signal });
    document.defaultView?.addEventListener('chartshub:appearance-dialog-closed', () => this.stopEntrancePreview(), { signal });
    this.element('#appearance-preview-animation').addEventListener('click', () => { this.previewEntrance(); }, { signal });
    const colorMode = this.element<HTMLSelectElement>('#appearance-color-mode');
    const textColor = this.element<HTMLInputElement>('#appearance-color');
    const sourceColors = this.element<HTMLInputElement>('#appearance-source-colors');
    colorMode.addEventListener('change', () => {
      const instance = this.widget;
      if (!instance || colorMode.disabled) return;
      if (colorMode.value === 'theme') textColor.value = this.textColor(instance, 'theme');
      this.markAppearanceStyleDirty();
    }, { signal });
    const editTextColor = (): void => {
      const instance = this.widget;
      if (!instance || textColor.disabled) return;
      const followingTheme = colorMode.value === 'theme';
      if ((followingTheme || !this.appearanceStyleDirty) && normalizeColor(textColor.value) === this.textColor(instance, followingTheme ? 'theme' : 'saved')) return;
      colorMode.value = 'custom';
      sourceColors.checked = false;
      this.markAppearanceStyleDirty();
    };
    textColor.addEventListener('input', editTextColor, { signal });
    textColor.addEventListener('change', editTextColor, { signal });
    sourceColors.addEventListener('change', () => {
      if (sourceColors.disabled) return;
      this.appearanceDirty = true;
      this.refreshAvailability();
    }, { signal });
    for (const field of ['background', 'border'] as const) {
      const input = this.element<HTMLInputElement>(`#appearance-${field}`);
      const mark = (): void => {
        if (input.disabled) return;
        this.frameColorsDirty.add(field);
        this.appearanceDirty = true;
        this.refreshAvailability();
      };
      input.addEventListener('input', mark, { signal });
      input.addEventListener('change', mark, { signal });
    }
    for (const id of ['glow-enabled', 'glow-color', 'glow-blur', 'gradient-enabled', 'gradient-from', 'gradient-to', 'gradient-angle']) {
      const mark = (): void => {
        if (id.startsWith('glow-')) this.glowDirty = true;
        if (id.startsWith('gradient-')) this.gradientDirty = true;
        this.markAppearanceStyleDirty();
      };
      this.element(`#appearance-${id}`).addEventListener('input', mark, { signal });
      this.element(`#appearance-${id}`).addEventListener('change', mark, { signal });
    }
    this.element('#appearance-apply').addEventListener('click', () => { void this.commitAppearance(); }, { signal });
    this.element('#appearance-reset').addEventListener('click', () => { void this.resetAppearance(); }, { signal });
    const effectColors: Record<string, string> = {
      'theme-gradient-from': 'Début du dégradé global', 'theme-gradient-to': 'Fin du dégradé global',
      'appearance-color': 'Texte du widget', 'appearance-background': 'Fond du widget', 'appearance-border': 'Bordure du widget',
      'appearance-glow-color': 'Lueur du widget', 'appearance-gradient-from': 'Début du dégradé du widget', 'appearance-gradient-to': 'Fin du dégradé du widget',
    };
    for (const [id, label] of Object.entries(effectColors)) {
      const input = this.element<HTMLInputElement>(`#${id}`);
      const parentLabel = input.closest('label');
      if (parentLabel) parentLabel.htmlFor = id;
      this.colorFields.push(new ColorField(input, label));
    }
    this.refreshAvailability();
  }

  update(snapshot: ThemeSnapshot): void { this.snapshot = snapshot; this.render(); }

  setAppearanceTarget(id: string | null): void {
    if (id === this.appearanceTarget) return;
    this.stopEntrancePreview();
    this.appearanceTarget = id;
    if (id !== null) this.selectAppearanceWidget(id);
    this.render();
  }

  dispose(): void { this.abort.abort(); this.stopEntrancePreview(); this.colorFields.forEach(field => field.dispose()); }

  private get revision(): number { return this.snapshot?.editor?.revision ?? 0; }
  private get theme(): ThemeSettings { return this.snapshot?.state.theme ?? createDefaultTheme(); }
  private get widget(): WidgetInstance | undefined { return this.snapshot?.state.widgets.instances.find(instance => instance.id === this.selectedWidget); }
  private customColor(instance: WidgetInstance | undefined): boolean {
    return !!instance && (instance.style.colorMode === 'custom' || (instance.style.colorMode !== 'theme' && typeof instance.style.color === 'string' && normalizeColor(instance.style.color) !== null));
  }

  private textColor(instance: WidgetInstance, mode: 'theme' | 'saved'): string {
    const widget = mode === 'theme' ? { ...instance, style: { ...instance.style, colorMode: 'theme' as const } } : instance;
    return resolveWidgetStyle(widget, this.theme).color;
  }

  private markAppearanceStyleDirty(): void {
    this.appearanceDirty = true;
    this.appearanceStyleDirty = true;
    this.refreshAvailability();
  }

  private element<T extends HTMLElement = HTMLElement>(selector: string): T {
    const element = this.options.root.querySelector<T>(selector);
    if (!element) throw new Error(`Missing theme control: ${selector}`);
    return element;
  }

  private value(selector: string, value: string | number, force = false): void {
    const input = this.element<HTMLInputElement | HTMLSelectElement>(selector);
    if (force || input !== this.options.root.ownerDocument.activeElement) input.value = String(value);
  }

  private checked(selector: string, value: boolean): void { this.element<HTMLInputElement>(selector).checked = value; }

  private feedback(message: string, error = false, scope: FeedbackScope = 'theme'): void {
    const feedback = this.element(`#${scope}-feedback`); feedback.textContent = message; feedback.hidden = !message;
    feedback.classList.toggle('is-error', error);
  }

  private selectAppearanceWidget(id: string): void {
    if (id === this.selectedWidget) return;
    this.selectedWidget = id;
    this.appearanceSelectionRevision++;
    this.clearDraft('appearance');
    this.feedback('', false, 'appearance');
    this.element('#widget-appearance-editor').querySelectorAll('[aria-invalid]').forEach(control => control.removeAttribute('aria-invalid'));
  }

  private validateColor(input: HTMLInputElement, focus = true): string | null {
    const normalized = normalizeColor(input.value);
    input.setAttribute('aria-invalid', String(normalized === null));
    if (normalized === null) {
      const scope = input.id.startsWith('appearance-') ? 'appearance' : 'theme';
      this.feedback('Couleur invalide. Utilisez une valeur HEX, RGB ou HSL, avec un alpha facultatif.', true, scope);
      if (focus) input.focus({ preventScroll: true });
    }
    return normalized;
  }

  private number(selector: string, min: number, max: number): number | null {
    const input = this.element<HTMLInputElement>(selector);
    const value = input.valueAsNumber;
    const valid = Number.isFinite(value) && value >= min && value <= max;
    input.setAttribute('aria-invalid', String(!valid));
    if (!valid) {
      const scope = input.id.startsWith('appearance-') ? 'appearance' : 'theme';
      this.feedback(`Saisissez une valeur comprise entre ${min} et ${max}.`, true, scope);
      input.focus({ preventScroll: true });
    }
    return valid ? value : null;
  }

  private async commitColor(token: ThemeColorToken, input: HTMLInputElement): Promise<void> {
    if (!this.snapshot || this.busy) return;
    const color = this.validateColor(input, false);
    if (color === null) return;
    input.value = color;
    await this.send('theme.color', { revision: this.revision, token, color }, 'none');
  }

  private readEffects(): ThemeEffects | null {
    const blur = this.number('#theme-glow-blur', 0, 40); if (blur === null) return null;
    const from = this.validateColor(this.element('#theme-gradient-from')); if (from === null) return null;
    const to = this.validateColor(this.element('#theme-gradient-to')); if (to === null) return null;
    const angle = this.number('#theme-gradient-angle', 0, 360); if (angle === null) return null;
    return {
      glow: { enabled: this.element<HTMLInputElement>('#theme-glow-enabled').checked, blur },
      gradient: { enabled: this.element<HTMLInputElement>('#theme-gradient-enabled').checked, from, to, angle },
    };
  }

  private async commitEffects(): Promise<void> {
    if (!this.snapshot || this.busy) return;
    const effects = this.readEffects();
    if (effects) await this.send('theme.effects', { revision: this.revision, effects }, 'effects');
  }

  private baseStyle(instance: WidgetInstance): WidgetStyle {
    const style: WidgetStyle = { colorMode: 'theme' };
    if (instance.style.fontSize !== undefined) style.fontSize = instance.style.fontSize;
    if (instance.style.fontWeight !== undefined) style.fontWeight = instance.style.fontWeight;
    if (instance.style.entranceAnimation !== undefined) style.entranceAnimation = instance.style.entranceAnimation;
    if (instance.style.animationLoop !== undefined) style.animationLoop = instance.style.animationLoop;
    if (instance.style.animationSpeed !== undefined) style.animationSpeed = instance.style.animationSpeed;
    if (instance.style.letterColors !== undefined) style.letterColors = [...instance.style.letterColors];
    return style;
  }

  private animationAllowed(instance: WidgetInstance, mode: unknown): mode is WidgetEntranceAnimation {
    return isWidgetEntranceAnimation(mode) && (instance.type !== 'song.artwork' || artworkAnimations.has(mode));
  }

  private animationOptions(instance: WidgetInstance): { loop: boolean; speed: number } | null {
    const speed = this.number('#appearance-animation-speed', 0.5, 2);
    if (speed === null) return null;
    return { loop: instance.type !== 'song.artwork' && this.element<HTMLInputElement>('#appearance-animation-loop').checked, speed };
  }

  private stopEntrancePreview(): void {
    this.entrancePreview?.cancel();
    this.entrancePreview = undefined;
  }

  private previewEntrance(): void {
    const instance = this.widget;
    const mode = this.element<HTMLSelectElement>('#appearance-entrance-animation').value;
    if (this.busy || !instance || !this.animationAllowed(instance, mode) || mode === 'none') return;
    const animation = this.animationOptions(instance);
    if (!animation) return;
    this.stopEntrancePreview();
    this.entrancePreview = playWidgetEntrance(this.element('#appearance-animation-sample'), mode, animation);
  }

  private async commitAppearance(): Promise<void> {
    const instance = this.widget;
    if (!instance || this.busy) return;
    const mode = this.element<HTMLSelectElement>('#appearance-entrance-animation').value;
    if (!this.animationAllowed(instance, mode)) {
      this.feedback('Animation d’entrée invalide.', true, 'appearance'); return;
    }
    const changeColors = instance.type !== 'song.artwork' && this.appearanceStyleDirty;
    let style = { ...instance.style };
    if (changeColors && this.element<HTMLSelectElement>('#appearance-color-mode').value === 'custom') {
      const color = this.validateColor(this.element('#appearance-color')); if (color === null) return;
      style.colorMode = 'custom';
      style.color = color;
      if (this.glowDirty) {
        const glowColor = this.validateColor(this.element('#appearance-glow-color')); if (glowColor === null) return;
        const blur = this.number('#appearance-glow-blur', 0, 40); if (blur === null) return;
        style.glow = { enabled: this.element<HTMLInputElement>('#appearance-glow-enabled').checked, color: glowColor, blur };
      }
      if (this.gradientDirty) {
        const from = this.validateColor(this.element('#appearance-gradient-from')); if (from === null) return;
        const to = this.validateColor(this.element('#appearance-gradient-to')); if (to === null) return;
        const angle = this.number('#appearance-gradient-angle', 0, 360); if (angle === null) return;
        style.gradient = { enabled: this.element<HTMLInputElement>('#appearance-gradient-enabled').checked, from, to, angle };
      }
    } else if (changeColors) {
      style = this.baseStyle(instance);
      if (instance.style.backgroundColor !== undefined) style.backgroundColor = instance.style.backgroundColor;
      if (instance.style.borderColor !== undefined) style.borderColor = instance.style.borderColor;
    }
    for (const field of this.frameColorsDirty) {
      const value = this.validateColor(this.element(`#appearance-${field}`)); if (value === null) return;
      style[field === 'background' ? 'backgroundColor' : 'borderColor'] = value;
    }
    const useSourceColors = this.element<HTMLInputElement>('#appearance-source-colors').checked;
    if (instance.type !== 'song.artwork' && (instance.style.useSourceColors !== undefined || !useSourceColors)) style.useSourceColors = useSourceColors;
    const letterColors = this.letterEditor.pending;
    if (instance.type !== 'song.artwork' && letterColors !== null) {
      if (letterColors.length) style.letterColors = [...letterColors];
      else delete style.letterColors;
    }
    if (mode !== 'none' || style.entranceAnimation !== undefined) style.entranceAnimation = mode;
    if (mode !== 'none') {
      const animation = this.animationOptions(instance);
      if (!animation) return;
      if (style.animationLoop !== undefined || animation.loop) style.animationLoop = animation.loop;
      if (style.animationSpeed !== undefined || animation.speed !== 1) style.animationSpeed = animation.speed;
    }
    await this.send('widget.appearance', { revision: this.revision, id: instance.id, style }, 'appearance');
  }

  private async resetAppearance(): Promise<void> {
    const instance = this.widget;
    if (!instance || this.busy) return;
    await this.send('widget.appearance', { revision: this.revision, id: instance.id, style: this.baseStyle(instance) }, 'appearance');
  }

  private clearDraft(which: ClearDraft): void {
    if (which === 'effects' || which === 'all') this.effectsDirty = false;
    if (which === 'appearance' || which === 'all') {
      this.stopEntrancePreview();
      this.letterEditor.clearDraft();
      this.appearanceDirty = false; this.appearanceStyleDirty = false; this.glowDirty = false; this.gradientDirty = false;
      this.frameColorsDirty.clear();
    }
  }

  private async send(name: string, payload: unknown, clear: ClearDraft): Promise<void> {
    if (!this.snapshot || this.busy) return;
    const scope = clear === 'appearance' ? 'appearance' : 'theme';
    const selectionRevision = this.appearanceSelectionRevision;
    const sameTarget = (): boolean => scope === 'theme' || selectionRevision === this.appearanceSelectionRevision;
    this.busy = true; this.feedback('Enregistrement…', false, scope); this.refreshAvailability();
    try {
      const result = await this.options.command(name, payload);
      if (!sameTarget()) return;
      const ok = result && typeof result === 'object' && 'ok' in result && result.ok === true;
      if (ok) { this.clearDraft(clear); this.feedback('Apparence enregistrée.', false, scope); }
      else this.feedback('La modification n’a pas été appliquée. Vérifiez le réglage et réessayez.', true, scope);
    } catch { if (sameTarget()) this.feedback('L’apparence n’a pas pu être enregistrée. Réessayez dans un instant.', true, scope); }
    finally { this.busy = false; this.render(); }
  }

  private render(): void {
    if (!this.snapshot) { this.refreshAvailability(); return; }
    const theme = this.theme;
    this.value('#theme-preset', theme.presetId);
    for (const token of THEME_COLOR_TOKENS) {
      const input = this.colorInputs.get(token)!;
      const active = this.options.root.ownerDocument.activeElement;
      if (input !== active && !input.closest('.color-field')?.contains(active)) input.value = theme.colors[token];
    }
    if (!this.effectsDirty) {
      this.checked('#theme-glow-enabled', theme.effects.glow.enabled); this.value('#theme-glow-blur', theme.effects.glow.blur);
      this.checked('#theme-gradient-enabled', theme.effects.gradient.enabled);
      this.value('#theme-gradient-from', theme.effects.gradient.from); this.value('#theme-gradient-to', theme.effects.gradient.to);
      this.value('#theme-gradient-angle', theme.effects.gradient.angle);
    }
    const instances = this.snapshot.state.widgets.instances;
    const optionIds = instances.map(instance => instance.id).join('\u0000');
    const select = this.element<HTMLSelectElement>('#appearance-widget');
    if (optionIds !== this.optionIds) {
      this.optionIds = optionIds;
      const document = this.options.root.ownerDocument;
      const fragment = document.createDocumentFragment();
      for (const instance of instances) { const option = document.createElement('option'); option.value = instance.id; option.textContent = widgetLabel(instance.type); fragment.append(option); }
      select.replaceChildren(fragment);
    }
    if (this.appearanceTarget === null && !instances.some(instance => instance.id === this.selectedWidget)) this.selectAppearanceWidget(instances[0]?.id ?? '');
    select.value = this.selectedWidget;
    const instance = this.widget;
    const selectionChanged = this.renderedAppearanceWidget !== instance?.id;
    this.renderedAppearanceWidget = instance?.id;
    if (instance && !this.appearanceDirty) {
      const setValue = (selector: string, value: string | number): void => this.value(selector, value, selectionChanged);
      const resolved = resolveWidgetStyle(instance, theme);
      const mode = this.animationAllowed(instance, resolved.entranceAnimation) ? resolved.entranceAnimation : 'none';
      setValue('#appearance-entrance-animation', mode);
      this.checked('#appearance-animation-loop', instance.type !== 'song.artwork' && resolved.animationLoop);
      setValue('#appearance-animation-speed', resolved.animationSpeed);
      this.checked('#appearance-source-colors', resolved.useSourceColors);
      setValue('#appearance-color-mode', this.customColor(instance) ? 'custom' : 'theme');
      setValue('#appearance-color', resolved.color); setValue('#appearance-background', resolved.backgroundColor); setValue('#appearance-border', resolved.borderColor);
      this.checked('#appearance-glow-enabled', resolved.glow.enabled); setValue('#appearance-glow-color', resolved.glow.color); setValue('#appearance-glow-blur', resolved.glow.blur);
      this.checked('#appearance-gradient-enabled', resolved.gradient.enabled); setValue('#appearance-gradient-from', resolved.gradient.from);
      setValue('#appearance-gradient-to', resolved.gradient.to); setValue('#appearance-gradient-angle', resolved.gradient.angle);
    }
    this.refreshAvailability();
  }

  private refreshAvailability(): void {
    const disabled = this.busy || !this.snapshot;
    const panel = this.element('#theme-panel');
    const editor = this.element('#widget-appearance-editor');
    panel.setAttribute('aria-busy', String(this.busy));
    editor.setAttribute('aria-busy', String(this.busy));
    for (const section of panel.contains(editor) ? [panel] : [panel, editor]) {
      section.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button').forEach(control => { control.disabled = disabled; });
    }
    this.element<HTMLButtonElement>('#theme-undo').disabled = disabled || !this.snapshot?.editor?.canUndo;
    this.element<HTMLButtonElement>('#theme-redo').disabled = disabled || !this.snapshot?.editor?.canRedo;
    this.element<HTMLButtonElement>('#theme-effects-apply').disabled = disabled || !this.effectsDirty;
    this.element('#theme-effects-status').textContent = this.effectsDirty ? 'Effets modifiés, à appliquer.' : 'Effets enregistrés.';
    const instance = this.widget;
    const colorsAvailable = !!instance && instance.type !== 'song.artwork';
    const custom = this.element<HTMLSelectElement>('#appearance-color-mode').value === 'custom';
    const sourceColors = this.element<HTMLInputElement>('#appearance-source-colors');
    this.element('#appearance-source-colors-field').hidden = !colorsAvailable;
    sourceColors.disabled = disabled || !colorsAvailable;
    const select = this.element<HTMLSelectElement>('#appearance-widget');
    const pinned = this.appearanceTarget !== null;
    const selectLabel = select.closest('label');
    if (selectLabel) selectLabel.hidden = pinned;
    select.disabled = disabled || !instance || pinned;
    const animation = this.element<HTMLSelectElement>('#appearance-entrance-animation');
    animation.disabled = disabled || !instance;
    for (const option of Array.from(animation.options)) {
      const unsupported = !!instance && !this.animationAllowed(instance, option.value);
      option.hidden = unsupported;
      option.disabled = unsupported;
    }
    const canAnimate = !!instance && !disabled && this.animationAllowed(instance, animation.value) && animation.value !== 'none';
    this.element<HTMLInputElement>('#appearance-animation-loop').disabled = !canAnimate || instance.type === 'song.artwork';
    this.element<HTMLInputElement>('#appearance-animation-speed').disabled = !canAnimate;
    this.element<HTMLButtonElement>('#appearance-preview-animation').disabled = !canAnimate;
    this.element('#appearance-text-color-field').hidden = !colorsAvailable;
    this.element<HTMLInputElement>('#appearance-color').disabled = disabled || !colorsAvailable;
    this.element('#appearance-color-controls').hidden = !colorsAvailable;
    this.element<HTMLSelectElement>('#appearance-color-mode').disabled = disabled || !colorsAvailable;
    this.element('#appearance-frame-controls').hidden = !instance;
    for (const id of ['background', 'border']) {
      this.element<HTMLInputElement>(`#appearance-${id}`).disabled = disabled || !instance;
    }
    for (const id of ['glow-enabled', 'glow-color', 'glow-blur', 'gradient-enabled', 'gradient-from', 'gradient-to', 'gradient-angle']) {
      this.element<HTMLInputElement>(`#appearance-${id}`).disabled = disabled || !colorsAvailable || !custom;
    }
    this.element<HTMLButtonElement>('#appearance-apply').disabled = disabled || !instance || !this.appearanceDirty;
    const reset = this.element<HTMLButtonElement>('#appearance-reset');
    const hasCustomFrame = instance?.style.backgroundColor !== undefined || instance?.style.borderColor !== undefined;
    const canReset = colorsAvailable || hasCustomFrame || this.frameColorsDirty.size > 0;
    reset.hidden = !canReset;
    reset.disabled = disabled || !canReset;
    this.element('#appearance-status').textContent = this.appearanceDirty ? 'Modifications à appliquer au widget.' : this.customColor(instance) ? 'Couleurs personnalisées enregistrées.'
      : instance?.style.letterColors?.some(Boolean) ? 'Couleurs par lettre enregistrées.' : hasCustomFrame ? 'Couleurs du cadre personnalisées.' : colorsAvailable ? 'Le widget suit le thème.' : '';
    this.element('#appearance-glow-source').textContent = this.glowDirty || !!instance?.style.glow ? 'Personnalisée' : 'Thème';
    this.element('#appearance-gradient-source').textContent = this.gradientDirty || !!instance?.style.gradient ? 'Personnalisé' : 'Thème';
    const sample = this.element('#appearance-animation-sample');
    sample.hidden = !instance;
    const sampleBackground = instance ? normalizeColor(this.element<HTMLInputElement>('#appearance-background').value) : null;
    const sampleBorder = instance ? normalizeColor(this.element<HTMLInputElement>('#appearance-border').value) : null;
    sample.style.backgroundColor = sampleBackground ?? '';
    sample.style.boxShadow = sampleBorder ? `inset 0 0 0 1px ${sampleBorder}` : '';
    if (instance && this.snapshot) {
      const content = this.registry.get(instance.type)?.component(this.snapshot.state, instance);
      const lyrics = instance.type === 'song.lyrics';
      const text = (lyrics ? content?.lines?.[0] : content?.lines?.join('\n')) || content?.text || widgetLabel(instance.type);
      const color = custom && colorsAvailable ? normalizeColor(this.element<HTMLInputElement>('#appearance-color').value) : null;
      this.letterEditor.update({ id: instance.id, editable: colorsAvailable, text,
        color: color ?? this.textColor(instance, custom ? 'saved' : 'theme'), letterColors: instance.style.letterColors,
        useSourceColors: sourceColors.checked,
        segments: validateColoredTextSegments(lyrics ? content?.currentLyricSegments : content?.segments, text) });
    } else this.letterEditor.update(null);
    this.letterEditor.refresh(disabled);
    this.colorFields.forEach(field => field.sync());
  }
}
