import * as model from './ui-bloom-model.js';
import { applyButtonMotion } from './button-motion.js';
import { paintCataloguePalette } from './catalogue-palette.js';

// All preview changes stay in this renderer. Only Apply invokes the native store.
const bridge = window.ChartsHubUIBloom;
const host = document.querySelector('#companion-app > .app-header');
if (bridge && host && !document.getElementById('ch-bloom-dialog')) {
  let saved = model.normalize(), draft = { ...saved }, busy = false, loaded = false, message = 'loading';
  const labels = [], controls = {}, swatches = [];
  const messages = {
    loading: ['Loading saved appearance…', 'Chargement de l’apparence enregistrée…'],
    preview: ['Live preview. Apply saves; Cancel or Escape restores the saved appearance.', 'Aperçu immédiat. Appliquer enregistre ; Annuler ou Échap rétablit l’apparence enregistrée.'],
    saved: ['Saved on this computer, including after restarting the app.', 'Enregistré sur cet ordinateur, y compris après redémarrage de l’application.'],
    saving: ['Saving…', 'Enregistrement…'],
    invalid: ['Previous settings are invalid. Defaults are shown; the file is unchanged until you Apply.', 'Les anciens réglages sont invalides. Les valeurs par défaut sont affichées ; le fichier reste inchangé jusqu’à Appliquer.'],
    loadError: ['Settings could not be read. Close and reopen this panel to retry; nothing was overwritten.', 'Lecture des réglages impossible. Fermez puis rouvrez ce panneau pour réessayer ; rien n’a été écrasé.'],
    saveError: ['Not saved. Your preview is kept; retry Apply or Cancel to restore the saved appearance.', 'Non enregistré. Votre aperçu est conservé ; réessayez Appliquer ou Annuler pour rétablir l’apparence enregistrée.']
  };
  const fr = () => document.documentElement.lang.toLowerCase().startsWith('fr');
  const tr = (frText, enText) => globalThis.ChartshubDesktopLocale?.pair(frText, enText) ?? (fr() ? frText : enText);
  function node(tag, cls = '', en = '', french = en) {
    const el = document.createElement(tag); if (cls) el.className = cls;
    if (en) { labels.push({ el, en, fr: french }); el.textContent = tr(french, en); }
    return el;
  }
  function button(id, en, french) { const el = node('button', 'ch-bloom-button', en, french); el.id = 'ch-bloom-' + id; el.type = 'button'; return el; }
  const trigger = button('open', 'Theme and colors', 'Thème et couleurs');
  trigger.setAttribute('aria-haspopup', 'dialog'); trigger.setAttribute('aria-controls', 'ch-bloom-dialog'); trigger.setAttribute('translate', 'no');
  const app = host.parentElement;
  const homeAction = app.querySelector('#home-theme-action');
  function placeTrigger() {
    const target = app.dataset.workspace === 'home' && homeAction ? homeAction : host;
    if (trigger.parentElement !== target) target.append(trigger);
  }
  placeTrigger();
  window.addEventListener('companion:workspace-change', placeTrigger);
  const dialog = node('dialog', 'ch-bloom-dialog'); dialog.id = 'ch-bloom-dialog';
  dialog.setAttribute('aria-labelledby', 'ch-bloom-title'); dialog.setAttribute('aria-describedby', 'ch-bloom-info');
  const form = node('form', 'ch-bloom-form'); form.setAttribute('translate', 'no');
  const heading = node('div', 'ch-bloom-heading');
  const title = node('h2', '', 'Theme and colors', 'Thème et couleurs'); title.id = 'ch-bloom-title';
  const close = button('close', 'Close', 'Fermer'); heading.setAttribute('translate', 'no'); heading.append(title, close);
  const info = node('p', 'ch-bloom-muted', 'Follow Catalogue uses its holiday or custom interface colors. Personal colors keep your saved Dashboard bloom. This choice is saved on this computer. Game and stream widget colors stay unchanged.', 'Suivre le Catalogue reprend ses couleurs de fête ou personnalisées. Les couleurs personnelles conservent votre bloom du Tableau de bord. Ce choix est enregistré sur cet ordinateur. Les couleurs des widgets du jeu et du stream restent inchangées.');
  info.id = 'ch-bloom-info'; form.append(info);
  function field(name, type, en, french, parent = form) {
    const label = node('label', 'ch-bloom-field');
    const text = node('span', 'ch-bloom-label', en, french);
    const input = node('input'); input.id = 'ch-bloom-' + name; input.type = type;
    label.htmlFor = input.id; label.append(text, input); parent.append(label); controls[name] = input; return input;
  }
  function toggle(name, en, french) {
    const input = field(name, 'checkbox', en, french); input.parentElement.classList.add('ch-bloom-toggle');
    input.addEventListener('change', () => preview({ ...draft, [name]: input.checked })); return input;
  }
  const modeLabel = node('label', 'ch-bloom-field'); modeLabel.htmlFor = 'ch-bloom-palette-mode';
  modeLabel.append(node('span', 'ch-bloom-label', 'Interface colors', 'Couleurs de l’interface'));
  const mode = node('select'); mode.id = 'ch-bloom-palette-mode'; controls.paletteMode = mode;
  for (const [value, en, french] of [['catalogue', 'Follow Catalogue (holiday or personal colors)', 'Suivre le Catalogue (couleurs de fête ou personnelles)'], ['custom', 'My personal Dashboard colors', 'Mes couleurs personnalisées du Tableau de bord']]) {
    const option = node('option', '', en, french); option.value = value; mode.append(option);
  }
  modeLabel.append(mode); form.append(modeLabel);
  mode.addEventListener('change', () => { if (['catalogue', 'custom'].includes(mode.value)) { preview({ ...draft, followCatalogue: mode.value === 'catalogue' }); fill(); } });
  toggle('enabled', 'Enable interface bloom', 'Activer le bloom de l’interface');
  const sample = node('div', 'ch-bloom-sample');
  sample.append(node('strong', '', 'ChartsHub / Dashboard', 'ChartsHub / Tableau de bord'), node('span', '', 'Live preview · Text stays crisp', 'Aperçu immédiat · Le texte reste net')); form.append(sample);
  const colors = node('div', 'ch-bloom-color-row'); form.append(colors);
  const color = field('color', 'color', 'Bloom color', 'Couleur du bloom', colors);
  const hex = field('hex', 'text', 'HEX code', 'Code HEX', colors); hex.maxLength = 7; hex.required = true; hex.autocomplete = 'off'; hex.spellcheck = false;
  const rgb = node('div', 'ch-bloom-rgb'); form.append(rgb);
  for (const [i, key] of ['r', 'g', 'b'].entries()) {
    const input = field(key, 'number', ['Red (RGB)', 'Green (RGB)', 'Blue (RGB)'][i], ['Rouge (RVB)', 'Vert (RVB)', 'Bleu (RVB)'][i], rgb);
    input.min = '0'; input.max = '255'; input.step = '1'; input.required = true;
    input.addEventListener('input', () => {
      const values = ['r', 'g', 'b'].map(k => controls[k].valueAsNumber);
      ['r', 'g', 'b'].forEach((k, j) => valid(controls[k], Number.isInteger(values[j]) && values[j] >= 0 && values[j] <= 255));
      const value = model.fromRGB(values);
      if (value) { preview({ ...draft, color: value, followCatalogue: false }); syncColors(); }
    });
  }
  color.addEventListener('input', () => { preview({ ...draft, color: color.value, followCatalogue: false }); syncColors(); });
  hex.addEventListener('input', () => {
    const value = model.color(hex.value);
    if (valid(hex, Boolean(value))) { const typed = hex.value; preview({ ...draft, color: value, followCatalogue: false }); syncColors(); hex.value = typed; }
  });
  hex.addEventListener('change', () => { if (hex.validity.valid) syncColors(); });
  const palette = node('div', 'ch-bloom-palette'); palette.setAttribute('role', 'group'); form.append(palette);
  for (const [value, en, french] of [['#a855f7','Violet','Violet'], ['#00cfff','Cyan','Cyan'], ['#38d96b','Green','Vert'], ['#ffbf36','Gold','Or'], ['#ff783c','Orange','Orange'], ['#f546c0','Pink','Rose']]) {
    const b = button('swatch-' + en.toLowerCase(), en, french); b.classList.add('ch-bloom-swatch'); b.dataset.color = value; b.style.setProperty('--swatch', value);
    b.addEventListener('click', () => { preview({ ...draft, color: value, followCatalogue: false }); syncColors(); }); palette.append(b); swatches.push(b);
  }
  const names = { intensity: ['Intensity','Intensité'], radius: ['Spread radius','Rayon de diffusion'], blur: ['Blur','Flou'], opacity: ['Opacity','Opacité'] };
  for (const [key, [min, max, unit]] of Object.entries(model.RANGES)) {
    const input = field(key, 'range', ...names[key]); input.min = String(min); input.max = String(max); input.step = '1';
    const output = node('output', 'ch-bloom-value'); output.htmlFor = input.id; input.parentElement.append(output); controls[key + 'Value'] = output;
    input.addEventListener('input', () => { preview({ ...draft, [key]: input.valueAsNumber }); output.textContent = draft[key] + unit; });
  }
  toggle('economy', 'Economy mode (smaller, single halo)', 'Mode économique (halo unique et réduit)');
  const hoverLabel = node('label', 'ch-bloom-field'); hoverLabel.htmlFor = 'ch-bloom-hover';
  hoverLabel.append(node('span', 'ch-bloom-label', 'Button hover movement', 'Mouvement des boutons au survol'));
  const hover = node('select'); hover.id = 'ch-bloom-hover'; controls.hover = hover;
  for (const [value, en, french] of [['auto', 'Automatic', 'Automatique'], ['1', 'Light (1 px)', 'Léger (1 px)'], ['3', 'Medium (3 px)', 'Moyen (3 px)'], ['5', 'Strong (5 px)', 'Prononcé (5 px)']]) {
    const option = node('option', '', en, french); option.value = value; hover.append(option);
  }
  hoverLabel.append(hover); form.append(hoverLabel);
  hover.addEventListener('change', () => {
    if (!['auto', '1', '3', '5'].includes(hover.value)) return;
    const value = { ...draft }; delete value.hoverLift;
    if (hover.value !== 'auto') value.hoverLift = Number(hover.value);
    preview(value);
  });
  form.append(node('p', 'ch-bloom-muted', 'Saved hover movement applies to app buttons and floating windows. Economy mode and system accessibility settings keep controls still.', 'Le mouvement enregistré s’applique aux boutons de l’application et des fenêtres flottantes. Le mode économique et les réglages d’accessibilité du système gardent les contrôles immobiles.'));
  const status = node('p', 'ch-bloom-status'); status.id = 'ch-bloom-status'; status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite'); form.append(status);
  const actions = node('div', 'ch-bloom-actions');
  const reset = button('reset', 'Reset', 'Réinitialiser'), cancel = button('cancel', 'Cancel', 'Annuler'), apply = button('apply', 'Apply', 'Appliquer');
  apply.type = 'submit'; apply.classList.add('ch-bloom-primary'); actions.append(reset, cancel, apply); form.append(actions);
  const interfaceSection = node('details', 'ch-bloom-interface'); interfaceSection.id = 'theme-interface-appearance'; interfaceSection.open = true;
  const interfaceSummary = node('summary', '', 'Dashboard interface', 'Interface du Tableau de bord'); interfaceSummary.setAttribute('translate', 'no');
  interfaceSection.append(interfaceSummary, form); dialog.append(heading, interfaceSection);
  // Keep the real controls inside their existing controller root. Each section
  // keeps its own draft/save flow; no widget editor is nested in the bloom form.
  const sections = document.getElementById('theme-settings-sections');
  if (sections) {
    dialog.append(sections);
    for (const panel of sections.querySelectorAll('.workspace-inactive')) {
      panel.classList.remove('workspace-inactive');
      panel.removeAttribute('inert');
    }
  }
  app.append(dialog);
  function translate() {
    for (const item of labels) item.el.textContent = tr(item.fr, item.en);
    palette.setAttribute('aria-label', tr('Couleurs rapides du bloom', 'Quick bloom colors'));
    const pair = messages[message]; status.textContent = pair ? tr(pair[1], pair[0]) : '';
  }
  function say(key) { message = key; translate(); }
  function valid(input, ok) { input.setCustomValidity(ok ? '' : tr('Valeur invalide.', 'Invalid value.')); input.setAttribute('aria-invalid', String(!ok)); return ok; }
  function paint(value) {
    const p = model.normalize(value);
    const colors = paintCataloguePalette(p.followCatalogue), effective = colors ? { ...p, color: colors.bloom } : p;
    document.documentElement.style.setProperty('--ch-bloom-shadow', model.shadow(effective));
    document.documentElement.style.setProperty('--ch-bloom-color', effective.color);
    document.documentElement.dataset.chBloom = model.shadow(effective) === 'none' ? 'off' : 'on';
    applyButtonMotion(document.documentElement, p);
    return p;
  }
  function preview(value) { if (busy) return; draft = paint(value); say('preview'); }
  function syncColors() {
    controls.paletteMode.value = draft.followCatalogue ? 'catalogue' : 'custom';
    const current = paintCataloguePalette(draft.followCatalogue)?.bloom || draft.color;
    controls.color.value = current; controls.hex.value = current.toUpperCase(); valid(controls.hex, true);
    model.rgb(current).forEach((v, i) => { controls[['r','g','b'][i]].value = v; valid(controls[['r','g','b'][i]], true); });
    for (const key of ['color', 'hex', 'r', 'g', 'b']) controls[key].disabled = busy || draft.followCatalogue;
    for (const b of swatches) { b.setAttribute('aria-pressed', String(b.dataset.color === current)); b.disabled = busy || draft.followCatalogue; }
  }
  function fill() {
    controls.enabled.checked = draft.enabled; controls.economy.checked = draft.economy;
    controls.hover.value = String(draft.hoverLift ?? 'auto');
    for (const [key, [, , unit]] of Object.entries(model.RANGES)) { controls[key].value = draft[key]; controls[key + 'Value'].textContent = draft[key] + unit; }
    syncColors();
  }
  function setBusy(value) {
    busy = value; form.setAttribute('aria-busy', String(value));
    for (const el of form.querySelectorAll('input, button, select')) el.disabled = value;
    apply.disabled = value || !loaded; trigger.disabled = value;
    syncColors();
  }
  async function load() {
    setBusy(true); say('loading');
    try {
      const result = await bridge.read(), value = result?.ok && model.validate(result.settings);
      if (!value) throw Error('Unavailable');
      saved = value; draft = paint(saved); loaded = true; fill(); say(result.warning ? 'invalid' : 'preview');
    } catch { loaded = false; say('loadError'); }
    finally { setBusy(false); }
  }
  let returnFocus = trigger, opening = false;
  function open({ opener = trigger } = {}) {
    if (dialog.open) return;
    returnFocus = opener;
    if (!busy) { draft = paint(saved); fill(); }
    opening = true;
    window.dispatchEvent(new Event('chartshub:appearance-dialog-opening'));
    dialog.showModal();
    if (!busy) void load();
  }
  function restoreSaved() { draft = paint(saved); fill(); }
  function restoreAfterClose() {
    if (dialog.open || !opening) return;
    opening = false;
    restoreSaved();
    window.dispatchEvent(new Event('chartshub:appearance-dialog-closed'));
    returnFocus.focus({ preventScroll: true });
  }
  function closeDialog() {
    if (busy) return;
    dialog.close();
    restoreAfterClose();
  }
  trigger.addEventListener('click', () => open());
  for (const b of [close, cancel]) b.addEventListener('click', closeDialog);
  reset.addEventListener('click', () => { preview(model.normalize()); fill(); });
  dialog.addEventListener('cancel', event => { event.preventDefault(); closeDialog(); });
  // The layout editor underneath may still be active. Modal keys belong only
  // to these appearance controls; Escape retains the native dialog behavior.
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('close', restoreAfterClose);
  form.addEventListener('submit', async event => {
    event.preventDefault(); if (busy || !loaded || !form.reportValidity()) return;
    const candidate = model.validate(draft); if (!candidate) return;
    setBusy(true); say('saving');
    try {
      const result = await bridge.save(candidate), value = result?.ok && model.validate(result.settings);
      if (!value) throw Error('Not saved');
      saved = value; draft = paint(saved); fill(); say('saved');
    } catch { say('saveError'); }
    finally { setBusy(false); }
  });
  window.addEventListener('chartshub:languagechange', translate);
  window.addEventListener('chartshub:cataloguepalettechange', () => { paint(draft); syncColors(); });
  new MutationObserver(translate).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  window.ChartshubBloom = Object.freeze({ open, read: () => ({ ...saved }) });
  paint(saved); fill(); translate(); void load();
}
