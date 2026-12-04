import { languageCode, localizedPair } from './locale-text.js';

const ELEMENTS = {
  note: ['Notes', 'Notes'], fret: ['Boutons', 'Frets'], drum: ['Batterie', 'Drums'],
  highway: ['Highway', 'Highway'], hud: ['Score et jauges', 'Score and meters'],
  text: ['Textes', 'Text'], menu: ['Menus', 'Menus'], background: ['Arrière-plan', 'Background'],
  logo: ['Logo Clone Hero', 'Clone Hero logo'], section: ['En-têtes des sections', 'Section headings']
};
const FLAME_LANES = {
  green: ['Verte', 'Green'], red: ['Rouge', 'Red'], yellow: ['Jaune', 'Yellow'],
  blue: ['Bleue', 'Blue'], orange: ['Orange', 'Orange']
};
const SONG_PROGRESS_FILL_LABEL = ['Couleur du remplissage', 'Fill color'];
const LAYOUT_OPTIONS = {
  hudLayout: {
    category: 'hud', label: ['Élément du HUD', 'HUD element'],
    targets: [
      ['score', 'Score', 'Score'], ['combo', 'Combo', 'Combo'], ['stars', 'Étoiles', 'Stars'],
      ['starPowerMeter', 'Jauge Star Power', 'Star Power meter'], ['songProgress', 'Progression du morceau', 'Song progress']
    ],
    fields: [
      ['visible', 'Afficher cet élément', 'Show this element', true],
      ['x', 'Décalage horizontal', 'Horizontal offset', 0, -100, 100],
      ['y', 'Décalage vertical', 'Vertical offset', 0, -100, 100],
      ['scale', 'Taille', 'Size', 100, 50, 200],
      ['color', 'Couleur', 'Color', null],
      ['progressColor', 'Couleur de la progression des étoiles', 'Star progress color', null, null, null, 'stars'],
      ['numberColor', 'Couleur du chiffre dans l’étoile', 'Star number color', null, null, null, 'stars'],
      ['trackColor', 'Couleur du fond de la barre', 'Bar background color', null, null, null, 'songProgress'],
      ['markerColor', 'Couleur du repère', 'Marker color', null, null, null, 'songProgress']
    ]
  },
  highwayLines: {
    category: 'highway', label: ['Lignes du highway', 'Highway lines'],
    targets: [
      ['strike', 'Ligne de frappe', 'Strike line'], ['laneSeparators', 'Séparateurs de pistes', 'Lane dividers'],
      ['measureMarkers', 'Repères de mesure', 'Measure markers']
    ],
    fields: [
      ['thickness', 'Épaisseur', 'Thickness', 100, 25, 250], ['opacity', 'Opacité', 'Opacity', 100, 0, 100]
    ]
  }
};
const ACTIONS = {
  togglePanel: ['Ouvrir le panneau en jeu', 'Toggle in-game panel'], nextProfile: ['Profil suivant', 'Next profile'],
  apply: ['Appliquer les réglages', 'Apply settings'], restoreOriginal: ['Restaurer l’apparence d’origine', 'Restore original appearance'],
  undo: ['Annuler', 'Undo'], redo: ['Rétablir', 'Redo']
};
const supports = (capabilities, property) => capabilities.some(value => value === '*' || value === property
  || property.startsWith(value + '.') || value.endsWith('.*') && property.startsWith(value.slice(0, -1)));

export class GameEditorControls {
  constructor({ root, send, command }) {
    this.root = root;
    this.send = send || command;
    this.snapshot = null;
    this.editor = null;
    this.disposed = false;
    this.pending = 0;
    this.selected = 'highway';
    this.abort = new AbortController();
    this.fields = [];
    this.starPowerColors = [];
    this.capabilityFields = [];
    this.textNodes = [];
    this.elements = new Map();
    this.root.classList.add('game-editor');
    this.build();
    this.update(null);
  }

  tr(fr, en) { return localizedPair(languageCode(this.snapshot?.language), fr, en); }

  node(tag, parent, className = '') {
    const node = this.root.ownerDocument.createElement(tag);
    if (className) node.className = className;
    parent?.append(node);
    return node;
  }

  words(node, fr, en) {
    this.textNodes.push({ node, fr, en });
    node.textContent = this.tr(fr, en);
    return node;
  }

  text(tag, parent, fr, en, className) { return this.words(this.node(tag, parent, className), fr, en); }

  listen(node, event, callback) { node.addEventListener(event, callback, { signal: this.abort.signal }); }

  button(parent, fr, en, callback, className = 'button secondary', persistent = true) {
    const button = persistent ? this.text('button', parent, fr, en, className) : this.node('button', parent, className);
    if (!persistent) button.textContent = this.tr(fr, en);
    button.type = 'button';
    if (persistent) this.listen(button, 'click', callback);
    else button.addEventListener('click', callback);
    return button;
  }

  label(parent, fr, en, className = 'ge-field') {
    const label = this.node('label', parent, className);
    this.text('span', label, fr, en);
    return label;
  }

  select(parent, fr, en, choices, onChange, id) {
    const label = this.label(parent, fr, en);
    const select = this.node('select', label);
    if (id) select.id = id;
    for (const [value, french, english = french] of choices) {
      const option = this.text('option', select, french, english);
      option.value = value;
    }
    if (onChange) this.listen(select, 'change', () => onChange(select.value));
    return select;
  }

  build() {
    this.root.replaceChildren();
    const heading = this.node('div', this.root, 'ge-heading');
    this.nativeStatus = this.node('p', heading, 'ge-native-status');
    this.nativeStatus.setAttribute('role', 'status');
    const connection = this.node('div', this.root, 'ge-connection');
    this.nativeDetail = this.node('p', connection, 'helper-text');
    this.chooseRoot = this.button(connection, 'Choisir Clone Hero', 'Choose Clone Hero', () => this.run('chooseRoot'));
    this.install = this.button(connection, 'Installer le module visuel', 'Install visual module', () => this.run('installModule'));
    this.launch = this.button(connection, 'Lancer Clone Hero', 'Launch Clone Hero', () => this.run('launchGame'));
    this.launch.id = 'game-editor-launch-game';
    this.quickPanel = this.button(connection, 'Modifier dans le jeu (F10)', 'Edit in the game (F10)', () => this.run('togglePanel'));
    this.quickPanel.id = 'game-editor-open-native-panel';
    this.text('p', connection, 'Modifiez les réglages pris en charge ici ou dans le panneau rapide. Observez le résultat directement dans le jeu.',
      'Edit supported settings here or in the quick panel. See the result directly in the game.', 'ge-quick-panel-help');
    this.gameLocation = this.node('code', this.root, 'ge-game-location');
    this.nativeUnsupported = this.node('details', this.root, 'ge-native-unsupported');
    this.nativeUnsupportedSummary = this.node('summary', this.nativeUnsupported);
    this.nativeUnsupportedList = this.node('ul', this.nativeUnsupported);
    const toolbar = this.node('div', this.root, 'ge-toolbar');
    this.profiles = this.select(toolbar, 'Profil', 'Profile', [], id => id && this.run('selectProfile', { id }), 'game-editor-profile');
    this.undo = this.button(toolbar, 'Annuler', 'Undo', () => this.run('undo'));
    this.redo = this.button(toolbar, 'Rétablir', 'Redo', () => this.run('redo'));
    this.import = this.button(toolbar, 'Importer', 'Import', () => this.run('importDialog'));
    this.export = this.button(toolbar, 'Exporter', 'Export', () => this.run('exportDialog', { id: this.profileId() || undefined }));
    this.apply = this.button(toolbar, 'Appliquer dans Clone Hero', 'Apply in Clone Hero', () => this.run('apply'), 'button primary');
    this.apply.id = 'game-editor-apply';
    this.restore = this.button(toolbar, 'Restaurer l’apparence de Clone Hero', 'Restore Clone Hero appearance', () => this.run('restoreOriginal'));
    this.restore.id = 'game-editor-restore';
    this.feedback = this.node('p', this.root, 'ge-feedback');
    this.feedback.hidden = true;
    this.feedback.setAttribute('role', 'status');

    const workspace = this.node('div', this.root, 'ge-workspace');
    const navigation = this.node('aside', workspace, 'ge-navigation');
    this.text('h3', navigation, 'Éléments', 'Elements');
    for (const [key, labels] of Object.entries(ELEMENTS)) {
      const item = this.button(navigation, ...labels, () => this.selectElement(key), 'ge-element');
      item.dataset.element = key;
      item.setAttribute('aria-pressed', 'false');
      this.elements.set(key, item);
    }
    this.text('p', navigation, 'Les positions sont adaptées à la résolution du jeu.', 'Positions scale with the game resolution.', 'helper-text');
    this.inspector = this.node('aside', workspace, 'ge-inspector');
    this.inspectorTitle = this.node('h3', this.inspector);
    this.capability = this.node('p', this.inspector, 'ge-capability');
    this.elementHelp = this.node('p', this.inspector, 'ge-element-help');
    this.buildLayoutOptions();
    this.buildInspector();
    const save = this.node('div', this.root, 'ge-profile-actions');
    const nameLabel = this.label(save, 'Nom du profil', 'Profile name');
    this.profileName = this.node('input', nameLabel);
    this.profileName.id = 'game-editor-profile-name';
    this.profileName.type = 'text';
    this.profileName.maxLength = 60;
    this.save = this.button(save, 'Enregistrer le profil', 'Save profile', () => this.run('saveProfile', { name: this.profileName.value.trim(), ...(this.profileId() ? { id: this.profileId() } : {}) }), 'button primary');
    this.duplicate = this.button(save, 'Dupliquer', 'Duplicate', () => this.run('cloneProfile', { id: this.profileId(), name: this.profileName.value.trim() }));
    this.delete = this.button(save, 'Supprimer ce profil', 'Delete profile', () => this.run('deleteProfile', { id: this.profileId() }));
    this.buildAssets();
    this.buildGameplayColors();
    this.buildSounds();
    this.buildAssignments();
    this.buildReadability();
    this.buildPerformance();
    this.buildBindings();
  }

  details(fr, en, className = '') {
    const detail = this.node('details', this.root, 'ge-section ' + className);
    this.text('summary', detail, fr, en);
    return this.node('div', detail, 'ge-section-body');
  }

  supportBadge(parent, property, inputs = null) {
    const badge = this.node('small', parent, 'ge-field-support');
    this.capabilityFields.push({ badge, property, parent, inputs });
    return badge;
  }

  field(parent, property, fr, en, kind, options = {}) {
    const label = this.label(parent, fr, en);
    const input = this.node(kind === 'select' ? 'select' : 'input', label);
    input.dataset.property = property;
    if (kind !== 'select') input.type = kind;
    if (options.min !== undefined) input.min = String(options.min);
    if (options.max !== undefined) input.max = String(options.max);
    if (options.step !== undefined) input.step = String(options.step);
    for (const [value, french, english = french] of options.choices || []) {
      const option = this.text('option', input, french, english);
      option.value = value;
    }
    const output = kind === 'range' ? this.node('output', label, 'ge-field-value') : null;
    const support = this.node('small', label, 'ge-field-support');
    if (kind === 'range') this.listen(input, 'input', () => {
      if (output) output.value = this.formatValue(property, Number(input.value));
    });
    this.listen(input, 'change', () => {
      const value = kind === 'checkbox' ? input.checked : ['number', 'range'].includes(kind) ? Number(input.value) : input.value || null;
      this.run('updateElement', { element: this.selected, patch: { [property]: value } });
    });
    this.fields.push({ input, property, kind, output, support });
    return input;
  }

  buildLayoutOptions() {
    this.layoutOptions = Object.entries(LAYOUT_OPTIONS).map(([section, config]) => {
      const panel = this.node('div', this.inspector, 'ge-layout-options');
      panel.dataset.layoutSection = section;
      const target = this.select(panel, ...config.label, config.targets, () => {
        this.renderLayoutOptions();
        this.renderSupportBadges(this.editor?.native?.capabilities || []);
        this.availability();
      }, 'game-editor-' + section + '-target');
      const grid = this.node('div', panel, 'ge-field-grid');
      const fields = config.fields.map(([property, fr, en, fallback, minimum, maximum, onlyTarget]) => {
        const hasEdges = section === 'hudLayout' && property === 'x';
        const field = hasEdges || onlyTarget ? this.node('div', grid) : grid;
        const row = this.node('div', field, 'ge-layout-field');
        const label = this.label(row, fr, en);
        const input = this.node('input', label);
        input.type = typeof fallback === 'boolean' ? 'checkbox' : fallback === null ? 'color' : 'range';
        let output = null;
        if (input.type === 'range') {
          input.min = String(minimum);
          input.max = String(maximum);
          input.step = '1';
          output = this.node('output', label, 'ge-field-value');
          this.listen(input, 'input', () => { output.value = input.value + ' %'; });
        }
        const path = () => [section, target.value, property].join('.');
        this.supportBadge(label, path);
        const setValue = value => this.run('update', {
          patch: { [section]: { [target.value]: { [property]: value } } }
        });
        this.listen(input, 'change', () => setValue(input.type === 'checkbox' ? input.checked
          : input.type === 'color' ? input.value : Number(input.value)));
        const reset = this.button(row, 'Réinit.', 'Reset', () => this.run('resetOption', { path: path() }));
        const edges = [];
        if (hasEdges) {
          const actions = this.node('div', field, 'ge-actions');
          for (const [side, fr, en, value] of [['left', 'Bord gauche', 'Left edge', minimum], ['right', 'Bord droit', 'Right edge', maximum]]) {
            const button = this.button(actions, fr, en, () => setValue(value));
            button.dataset.hudEdge = side;
            edges.push({ button, value });
          }
        }
        return { property, label: [fr, en], fallback, input, output, reset, path, edges, field, onlyTarget };
      });
      return { section, category: config.category, panel, target, fields };
    });
  }

  renderLayoutOptions() {
    const draft = this.editor?.draft;
    for (const { section, category, panel, target, fields } of this.layoutOptions) {
      panel.hidden = category !== this.selected;
      const layout = draft?.[section]?.[target.value];
      for (const { property, label, fallback, input, output, reset, path, field, onlyTarget } of fields) {
        if (onlyTarget) field.hidden = target.value !== onlyTarget;
        const value = layout?.[property] ?? fallback;
        const setting = path();
        const targetChanged = input.dataset.layoutPath !== setting;
        input.dataset.layoutPath = setting;
        reset.dataset.layoutReset = setting;
        const title = this.tr(...(target.value === 'songProgress' && property === 'color' ? SONG_PROGRESS_FILL_LABEL : label));
        if (property === 'color') input.parentElement.firstElementChild.textContent = title;
        reset.setAttribute('aria-label', this.tr('Réinitialiser', 'Reset') + ' · ' + title);
        if (targetChanged || this.root.ownerDocument.activeElement !== input) {
          if (input.type === 'checkbox') input.checked = value;
          else input.value = String(value ?? (onlyTarget === 'stars' ? layout?.color : null) ?? '#ffffff');
        }
        if (output) output.value = input.value + ' %';
      }
    }
  }

  buildInspector() {
    this.visible = this.field(this.inspector, 'visible', 'Afficher cet élément', 'Show this element', 'checkbox');
    const geometry = this.node('div', this.inspector, 'ge-field-grid');
    for (const [key, fr, en, min, max, step] of [
      ['x', 'Position X', 'Position X', 0, 1, .005], ['y', 'Position Y', 'Position Y', 0, 1, .005],
      ['width', 'Largeur', 'Width', .01, 1, .005], ['height', 'Hauteur', 'Height', .01, 1, .005],
      ['scale', 'Échelle', 'Scale', .25, 3, .05], ['rotation', 'Rotation', 'Rotation', -180, 180, 1]
    ]) this.field(geometry, key, fr, en, 'number', { min, max, step });
    this.field(this.inspector, 'colorMode', 'Couleurs de cet élément', 'Element colors', 'select', { choices: [
      ['original', 'Couleurs originales', 'Original colors'], ['custom', 'Couleurs personnalisées', 'Custom colors']
    ] });
    const colors = this.node('div', this.inspector, 'ge-field-grid');
    this.field(colors, 'color', 'Couleur du contenu', 'Content color', 'color');
    this.field(colors, 'secondaryColor', 'Couleur du contour', 'Outline color', 'color');
    this.field(colors, 'backgroundColor', 'Couleur du fond', 'Background color', 'color');
    for (const [key, fr, en] of [['opacity', 'Opacité globale', 'Overall opacity'], ['contentOpacity', 'Opacité du contenu', 'Content opacity'], ['backgroundOpacity', 'Opacité du fond', 'Background opacity']]) {
      this.field(this.inspector, key, fr, en, 'range', { min: 0, max: 1, step: .01 });
    }
    this.laneColors = this.node('fieldset', this.inspector, 'ge-lane-colors');
    this.text('legend', this.laneColors, 'Couleurs des pistes', 'Lane colors');
    this.supportBadge(this.laneColors, () => 'elements.' + this.selected + '.laneColors', () => this.lanes);
    this.lanes = [];
    for (let index = 0; index < 6; index++) {
      const label = this.label(this.laneColors, String(index + 1), String(index + 1));
      const input = this.node('input', label);
      input.type = 'color';
      input.setAttribute('aria-label', this.tr('Couleur de piste ', 'Lane color ') + (index + 1));
      this.listen(input, 'change', () => {
        const laneColors = [...(this.editor?.draft?.elements?.[this.selected]?.laneColors || [])];
        laneColors[index] = input.value;
        this.run('updateElement', { element: this.selected, patch: { laneColors } });
      });
      this.lanes.push(input);
    }
    this.field(this.inspector, 'glow', 'Lueur', 'Glow', 'range', { min: 0, max: 2, step: .05 });
    this.field(this.inspector, 'fontSize', 'Taille du texte', 'Text size', 'number', { min: 8, max: 120, step: 1 });
    this.field(this.inspector, 'fontFamily', 'Police', 'Font', 'select', { choices: [
      ['original', 'Police du jeu', 'Game font'], ['sans-serif', 'Sans sérif', 'Sans serif'], ['monospace', 'Chasse fixe', 'Monospace']
    ] });
    this.texture = this.field(this.inspector, 'assetId', 'Texture importée', 'Imported texture', 'select');
    this.fontAsset = this.field(this.inspector, 'fontAssetId', 'Police importée', 'Imported font', 'select');
    this.reset = this.button(this.inspector, 'Réinitialiser cet élément', 'Reset this element', () => this.run('resetElement', { element: this.selected }));
    this.reset.id = 'game-editor-reset-element';
  }

  buildAssets() {
    const body = this.details('Bibliothèque de ressources', 'Asset library', 'ge-assets-section');
    this.text('p', body, 'Importez les images, polices et sons utilisés par vos profils.', 'Import images, fonts and sounds used by your profiles.', 'helper-text');
    const actions = this.node('div', body, 'ge-actions');
    for (const [kind, fr, en] of [['image', 'Ajouter une image', 'Add image'], ['font', 'Ajouter une police', 'Add font'], ['audio', 'Ajouter un son', 'Add sound']]) {
      this.button(actions, fr, en, () => this.run('importAsset', { kind }));
    }
    this.assetsList = this.node('ul', body, 'ge-assets-list');
  }

  buildFlameColors(body) {
    const group = this.node('fieldset', body, 'ge-flame-colors');
    this.text('legend', group, 'Flammes de frappe', 'Hit flames');
    this.flameMode = this.select(group, 'Couleurs des flammes', 'Flame colors', [
      ['original', 'Couleurs du jeu', 'Game colors'], ['custom', 'Palette personnalisée', 'Custom palette']
    ], mode => this.run('update', { patch: { flameColors: { mode } } }), 'game-editor-flame-mode');
    this.flameNotice = this.text('p', group, 'Lancez une partie à la guitare 5 frettes pour accéder aux flammes.',
      'Start a five-fret guitar song to access the flames.', 'helper-text');
    const lanes = this.node('div', group, 'ge-flame-lanes');
    this.flameFields = Object.entries(FLAME_LANES).map(([lane, label]) => {
      const row = this.node('div', lanes);
      const field = this.label(row, ...label);
      const input = this.node('input', field);
      input.type = 'color';
      input.dataset.flameLane = lane;
      const setColor = value => this.run('update', { patch: { flameColors: { [lane]: value } } });
      this.listen(input, 'change', () => setColor(input.value));
      const reset = this.button(row, 'Originale', 'Original', () => setColor(null));
      reset.dataset.flameReset = lane;
      return { lane, label, input, reset };
    });
  }

  buildStarPowerColor(group, property, fr, en) {
    const [setting, key] = property.split('.');
    const inheritsCommon = key && key !== 'all';
    const row = this.node('div', group, 'ge-flame-lane');
    const label = this.label(row, fr, en);
    const input = this.node('input', label);
    input.type = 'color';
    this.listen(input, 'change', () => this.run('update', { patch: { [setting]: key ? { [key]: input.value } : input.value } }));
    this.supportBadge(label, property);
    const reset = this.button(row, inheritsCommon ? 'Commune' : 'Originale', inheritsCommon ? 'Use common' : 'Original',
      () => this.run('resetOption', { path: property }));
    this.starPowerColors.push({ property, input, reset, key,
      value: draft => key ? draft?.[setting]?.[key] : draft?.[setting] });
  }

  buildActiveStarPowerColors(parent) {
    const group = this.node('fieldset', parent, 'ge-flame-colors');
    this.text('legend', group, 'Couleurs en Star Power actif', 'Active Star Power colors');
    this.text('p', group, 'Les éléments sans couleur individuelle utilisent la couleur commune.',
      'Elements without their own color use the common color.', 'helper-text');
    this.buildStarPowerColor(group, 'starPowerActiveColors.all', 'Couleur commune', 'Common color');
    const elements = this.node('div', group, 'ge-flame-lanes');
    for (const [key, fr, en] of [
      ['flame', 'Flammes', 'Flames'], ['spark', 'Étincelles', 'Sparks'], ['sustain', 'Traînées', 'Sustain trails'],
      ['lightning', 'Éclairs', 'Lightning'], ['glow', 'Lueur', 'Glow'], ['meter', 'Jauge', 'Meter'],
      ['note', 'Notes', 'Notes'], ['fret', 'Frettes', 'Frets'], ['highway', 'Autoroute', 'Highway'], ['hud', 'Affichage', 'HUD']
    ]) this.buildStarPowerColor(elements, 'starPowerActiveColors.' + key, fr, en);
  }

  buildGameplayColors() {
    const body = this.details('Couleurs en jeu', 'Gameplay colors');
    this.buildFlameColors(body);
    const starPower = this.node('fieldset', body, 'ge-flame-colors');
    this.text('legend', starPower, 'Star Power', 'Star Power');
    this.buildStarPowerColor(starPower, 'lightningColor', 'Couleur des éclairs', 'Lightning color');
    this.buildStarPowerColor(starPower, 'starPowerColor', 'Couleur de la lueur Star Power', 'Star Power glow color');
    this.buildStarPowerColor(starPower, 'starPowerMeterColor', 'Couleur de la jauge Star Power', 'Star Power meter color');
    this.buildStarPowerColor(starPower, 'starPowerNoteColor', 'Contour des notes Star Power', 'Star Power note outline');
    this.buildStarPowerColor(starPower, 'starPowerSustainColor', 'Couleur des traînées Star Power', 'Star Power sustain trail color');
    this.buildActiveStarPowerColors(body);
  }

  buildSounds() {
    const sounds = this.details('Sons', 'Sounds');
    const soundLabel = this.label(sounds, 'Activer les sons personnalisés', 'Enable custom sounds', 'ge-check');
    this.soundsEnabled = this.node('input', soundLabel); this.soundsEnabled.type = 'checkbox';
    this.supportBadge(soundLabel, 'sounds.enabled');
    this.listen(this.soundsEnabled, 'change', () => this.run('update', { patch: { sounds: { enabled: this.soundsEnabled.checked } } }));
    this.soundFields = [];
    for (const [key, fr, en] of [['hit', 'Note réussie', 'Hit'], ['miss', 'Note manquée', 'Miss'], ['starPower', 'Star Power', 'Star Power']]) {
      const input = this.select(sounds, fr, en, [], value => this.run('update', { patch: { sounds: { [key]: value || null } } }));
      this.supportBadge(input.parentElement, 'sounds.' + key);
      this.soundFields.push({ key, input });
    }
    const volumeLabel = this.label(sounds, 'Volume des sons personnalisés', 'Custom sound volume');
    this.soundVolume = this.node('input', volumeLabel); this.soundVolume.type = 'range'; this.soundVolume.min = '0'; this.soundVolume.max = '1'; this.soundVolume.step = '.01';
    this.supportBadge(volumeLabel, 'sounds.volume');
    this.listen(this.soundVolume, 'change', () => this.run('update', { patch: { sounds: { volume: Number(this.soundVolume.value) } } }));
  }

  buildAssignments() {
    const body = this.details('Profils automatiques', 'Automatic profiles');
    this.text('p', body, 'Le profil choisi se charge au début du morceau correspondant.', 'The assigned profile loads when the matching song starts.', 'helper-text');
    const form = this.node('form', body, 'ge-assignment-form');
    this.assignmentKind = this.select(form, 'Correspondance', 'Match', [['artist', 'Artiste', 'Artist'], ['chart', 'Chart précise', 'Exact chart']]);
    const valueLabel = this.label(form, 'Artiste ou identifiant de chart', 'Artist or chart ID');
    this.assignmentValue = this.node('input', valueLabel); this.assignmentValue.type = 'text'; this.assignmentValue.maxLength = 256;
    this.assignmentProfile = this.select(form, 'Profil à appliquer', 'Profile to apply', []);
    this.assignmentAdd = this.button(form, 'Ajouter une association', 'Add assignment', () => this.addAssignment());
    this.listen(form, 'submit', event => { event.preventDefault(); this.addAssignment(); });
    this.assignmentsList = this.node('ul', body, 'ge-assignments');
  }

  buildReadability() {
    const body = this.details('Lisibilité', 'Readability');
    const options = this.node('div', body, 'ge-readability-options');
    this.vision = this.select(options, 'Simulation de perception des couleurs', 'Color vision simulation', [
      ['none', 'Vision habituelle', 'Typical vision'], ['protanopia', 'Protanopie', 'Protanopia'],
      ['deuteranopia', 'Deutéranopie', 'Deuteranopia'], ['tritanopia', 'Tritanopie', 'Tritanopia']
    ], colorVision => this.run('update', { patch: { accessibility: { colorVision } } }));
    this.supportBadge(this.vision.parentElement, 'accessibility.colorVision');
    this.readabilityList = this.node('ul', body, 'ge-readability-list');
  }

  buildPerformance() {
    const body = this.details('Mesurer les performances', 'Measure performance');
    this.text('p', body, 'Rejouez le même passage avant et après une modification pour comparer les mesures du jeu.', 'Replay the same section before and after a change to compare game measurements.', 'helper-text');
    this.performanceStatus = this.node('p', body, 'ge-performance-status');
    this.performanceStatus.setAttribute('role', 'status');
    const actions = this.node('div', body, 'ge-actions');
    this.measureBefore = this.button(actions, 'Mesurer avant', 'Measure before', () => this.run('benchmark', { action: 'before' }));
    this.measureAfter = this.button(actions, 'Mesurer après', 'Measure after', () => this.run('benchmark', { action: 'after' }));
    this.measureStop = this.button(actions, 'Terminer la mesure', 'Finish measurement', () => this.run('benchmark', { action: 'stop' }));
    this.performanceTable = this.node('table', body, 'ge-performance-table');
  }

  buildBindings() {
    const body = this.details('Raccourcis et contrôle du LIVE', 'Shortcuts and live controls');
    this.text('p', body, 'Associez une touche à une action. Un bouton Stream Deck peut envoyer ce même raccourci clavier.', 'Bind an action to a key. A Stream Deck button can send the same keyboard shortcut.', 'helper-text');
    const form = this.node('form', body, 'ge-binding-form');
    this.bindingAction = this.select(form, 'Action', 'Action', Object.entries(ACTIONS).map(([key, labels]) => [key, ...labels]));
    const keyLabel = this.label(form, 'Raccourci clavier', 'Keyboard shortcut');
    this.bindingShortcut = this.node('input', keyLabel); this.bindingShortcut.type = 'text'; this.bindingShortcut.maxLength = 80; this.bindingShortcut.placeholder = 'Ctrl+Alt+T';
    this.button(form, 'Associer', 'Bind', () => this.bindAction());
    this.listen(form, 'submit', event => { event.preventDefault(); this.bindAction(); });
    this.bindingsList = this.node('ul', body, 'ge-bindings');
    this.shortcutStatus = this.node('p', body, 'helper-text');
    const controller = this.node('div', body, 'ge-controller-controls');
    const controllerLabel = this.label(controller, 'Activer les raccourcis de manette', 'Enable controller shortcuts', 'ge-check');
    this.controllerEnabled = this.node('input', controllerLabel);
    this.controllerEnabled.type = 'checkbox';
    this.listen(this.controllerEnabled, 'change', () => this.run('setController', { enabled: this.controllerEnabled.checked, bindings: this.editor?.controller?.bindings || [] }));
    const controllerForm = this.node('form', controller, 'ge-binding-form');
    this.controllerAction = this.select(controllerForm, 'Action de manette', 'Controller action', Object.entries(ACTIONS).map(([key, labels]) => [key, ...labels]));
    const buttonsLabel = this.label(controllerForm, 'Numéros des boutons', 'Button numbers');
    this.controllerButtons = this.node('input', buttonsLabel);
    this.controllerButtons.type = 'text';
    this.controllerButtons.placeholder = '4, 5';
    this.controllerButtons.maxLength = 15;
    this.button(controllerForm, 'Associer les boutons', 'Bind buttons', () => this.bindController());
    this.listen(controllerForm, 'submit', event => { event.preventDefault(); this.bindController(); });
    this.controllerBindings = this.node('ul', controller, 'ge-bindings');
    this.controllerStatus = this.node('p', body, 'helper-text');
  }

  profileId() { return this.editor?.selectedProfileId || this.editor?.selectedProfile || null; }

  selectElement(element) {
    this.selected = element;
    this.renderInspector();
    void this.run('selectElement', { element });
  }

  async run(action, payload = {}) {
    if (this.disposed || !this.send) return null;
    this.pending++;
    this.feedback.hidden = true;
    this.availability();
    try {
      const result = await this.send('gameEditor.' + action, payload);
      if (this.disposed) return result;
      if (result?.cancelled || result?.canceled) return result;
      if (result?.ok === false) throw Object.assign(Error(result.error || result.message || result.code || this.tr('Cette action n’a pas pu être terminée.', 'This action could not be completed.')), { code: result.code });
      const returned = result?.snapshot || result?.gameEditor || (result?.state?.draft ? result.state : null);
      if (returned && (returned.revision ?? 0) >= (this.editor?.revision ?? 0)) this.update({ ...this.snapshot, gameEditor: returned });
      return result;
    } catch (error) {
      if (!this.disposed) {
        const messages = {
          GAME_EDITOR_GAME_REQUIRED: ['Choisissez le dossier de Clone Hero avant de lancer le jeu.', 'Choose the Clone Hero folder before launching the game.'],
          GAME_EDITOR_GAME_INVALID: ['Clone Hero.exe est introuvable ou invalide. Choisissez le dossier du jeu.', 'Clone Hero.exe is missing or invalid. Choose the game folder.'],
          GAME_EDITOR_GAME_PATH: ['Ce dossier de jeu ne peut pas être utilisé. Choisissez directement le dossier de Clone Hero.', 'This game folder cannot be used. Select the Clone Hero folder directly.'],
          GAME_EDITOR_GAME_CHANGED: ['Le dossier du jeu a changé. Choisissez-le de nouveau puis réessayez.', 'The game folder changed. Select it again and retry.'],
          GAME_EDITOR_PROCESS_UNKNOWN: ['Impossible de vérifier si Clone Hero est déjà ouvert. Actualisez son état puis réessayez.', 'Could not check whether Clone Hero is already open. Refresh its status and retry.'],
          GAME_EDITOR_LAUNCH_FAILED: ['Clone Hero n’a pas pu démarrer. Vérifiez le dossier du jeu puis réessayez.', 'Clone Hero could not start. Check the game folder and retry.'],
          GAME_EDITOR_LAUNCH_TIMEOUT: ['Le lancement prend trop de temps. Vérifiez si Clone Hero s’est ouvert avant de réessayer.', 'Launch is taking too long. Check whether Clone Hero opened before trying again.'],
          GAME_EDITOR_LAUNCH_UNSUPPORTED: ['Le lancement depuis cet éditeur est disponible sur Windows.', 'Launching from this editor is available on Windows.'],
          GAME_EDITOR_LAUNCH_CANCELLED: ['Lancement annulé.', 'Launch canceled.']
        };
        const translated = messages[error?.code || error?.message];
        this.feedback.textContent = translated ? this.tr(...translated)
          : typeof error?.message === 'string' ? error.message : this.tr('Action indisponible.', 'Action unavailable.');
        this.feedback.hidden = false;
      }
      return null;
    } finally {
      this.pending--;
      if (!this.disposed) this.availability();
    }
  }

  update(snapshot) {
    if (this.disposed) return;
    this.snapshot = snapshot;
    this.editor = snapshot?.gameEditor || (snapshot?.draft ? snapshot : null);
    const key = JSON.stringify([languageCode(snapshot?.language), this.editor?.revision, this.editor?.loaded,
      this.editor?.native, this.editor?.canUndo, this.editor?.canRedo, this.editor?.error,
      this.editor?.performance, this.editor?.installation, this.editor?.shortcutStatus]);
    if (this.renderKey === key) return;
    this.renderKey = key;
    for (const { node, fr, en } of this.textNodes) node.textContent = this.tr(fr, en);
    if (this.editor?.selectedElement && ELEMENTS[this.editor.selectedElement]) this.selected = this.editor.selectedElement;
    this.renderProfiles();
    this.renderNativeStatus();
    this.renderInspector();
    this.renderAssets();
    this.renderGameplayColors();
    this.renderSounds();
    this.renderAssignments();
    this.renderReadability();
    this.renderPerformance();
    this.renderBindings();
    this.availability();
  }

  options(select, values, placeholder, value) {
    const signature = JSON.stringify([values, placeholder]);
    if (select.dataset.signature !== signature) {
      select.dataset.signature = signature;
      select.replaceChildren();
      if (placeholder !== null) { const empty = this.node('option', select); empty.value = ''; empty.textContent = placeholder; }
      for (const item of values) {
        const option = this.node('option', select); option.value = item.id; option.textContent = item.name;
      }
    }
    select.value = value || '';
  }

  renderProfiles() {
    const profiles = this.editor?.profiles || [];
    this.options(this.profiles, profiles, this.tr('Choisir un profil', 'Choose a profile'), this.profileId());
    this.options(this.assignmentProfile, profiles, this.tr('Choisir un profil', 'Choose a profile'), this.assignmentProfile.value || this.profileId());
    if (this.root.ownerDocument.activeElement !== this.profileName) this.profileName.value = this.editor?.draft?.name || '';
  }

  renderNativeStatus() {
    const native = this.editor?.native;
    const capabilities = Array.isArray(native?.capabilities) ? native.capabilities : [];
    const acknowledged = native?.appliedRevision === this.editor?.revision;
    const restored = acknowledged && this.editor?.draft?.enabled === false && native?.visualActive !== true;
    this.nativeStatus.dataset.state = native?.connected ? 'ready' : 'waiting';
    this.nativeStatus.textContent = !this.editor ? this.tr('Chargement de l’éditeur…', 'Loading editor…')
      : native?.connected ? restored ? this.tr('Apparence de Clone Hero restaurée', 'Clone Hero appearance restored')
        : acknowledged && native.visualActive !== false
        ? native.partial ? this.tr('Réglages partiellement appliqués dans Clone Hero', 'Settings partially applied in Clone Hero')
          : this.tr('Réglages appliqués dans Clone Hero', 'Settings applied in Clone Hero')
        : this.tr('Clone Hero connecté · modifications à appliquer', 'Clone Hero connected · changes ready to apply')
      : this.tr('Clone Hero non connecté', 'Clone Hero disconnected');
    const installation = this.editor?.installation;
    this.gameLocation.hidden = !installation?.gameRoot;
    this.gameLocation.textContent = installation?.gameRoot || '';
    this.nativeDetail.textContent = installation?.busy ? this.tr('Installation du module visuel…', 'Installing visual module…')
      : installation?.restartRequired ? this.tr('Module installé. Fermez puis relancez Clone Hero pour le connecter.', 'Module installed. Close and restart Clone Hero to connect it.')
      : native?.connected
      ? native.partial ? this.tr('Certains réglages n’ont pas été appliqués dans le jeu.', 'Some settings were not applied in the game.')
      : this.tr('Réglages disponibles en jeu', 'Available game settings') + ' · ' + capabilities.length
      : this.tr('Installez le module visuel dans votre copie de Clone Hero, puis redémarrez le jeu pour appliquer les réglages.', 'Install the visual module in your Clone Hero copy, then restart the game to apply settings.');
    const unsupported = Array.isArray(native?.unsupported) ? native.unsupported : [];
    this.nativeUnsupported.hidden = !native?.connected || unsupported.length === 0;
    this.nativeUnsupportedSummary.textContent = this.tr('Réglages non appliqués dans le jeu', 'Settings not applied in the game') + ' · ' + unsupported.length;
    this.nativeUnsupportedList.replaceChildren();
    for (const property of unsupported) {
      const row = this.node('li', this.nativeUnsupportedList);
      const label = this.node('span', row);
      const parts = property.split('.');
      const field = parts[0] === 'elements' && this.fields.find(field => field.property === parts[2]);
      const layout = LAYOUT_OPTIONS[parts[0]];
      const target = layout?.targets.find(target => target[0] === parts[1]);
      const layoutField = layout?.fields.find(field => field[0] === parts[2]);
      label.textContent = parts[0] === 'elements' && ELEMENTS[parts[1]]
        ? this.tr(...ELEMENTS[parts[1]]) + (field ? ' · ' + field.input.parentElement.querySelector('span').textContent : '')
        : parts[0] === 'flameColors' ? this.tr('Flammes de frappe', 'Hit flames')
          + (FLAME_LANES[parts[1]] ? ' · ' + this.tr(...FLAME_LANES[parts[1]]) : '')
        : target ? this.tr(target[1], target[2]) + (layoutField ? ' · ' + this.tr(layoutField[1], layoutField[2]) : '')
        : property;
      if (label.textContent !== property) this.node('code', row).textContent = property;
    }
  }

  formatValue(property, value) {
    if (['opacity', 'contentOpacity', 'backgroundOpacity'].includes(property)) return Math.round(value * 100) + ' %';
    return Number(value).toFixed(2);
  }

  renderInspector() {
    const item = this.editor?.draft?.elements?.[this.selected];
    const capabilities = this.editor?.native?.capabilities || [];
    this.inspectorTitle.textContent = this.tr(...(ELEMENTS[this.selected] || ELEMENTS.highway));
    this.elementHelp.hidden = !['section', 'logo'].includes(this.selected);
    this.elementHelp.textContent = this.selected === 'section'
      ? this.tr('En-têtes de la liste des chansons. Les autres textes, les menus et le logo conservent leurs propres réglages.', 'Song list headings. Other text, menus and the logo keep their own settings.')
      : this.selected === 'logo' ? this.tr('Image Clone Hero au centre du menu principal. Sa couleur est indépendante des textes et des menus.', 'The Clone Hero image in the main menu. Its color is independent of text and menus.') : '';
    const supported = this.fields.filter(field => supports(capabilities, 'elements.' + this.selected + '.' + field.property));
    this.capability.textContent = supported.length ? this.tr('Propriétés applicables dans le jeu', 'Properties available in the game') + ' · ' + supported.length
      : this.tr('Connectez le module du jeu pour voir les propriétés disponibles pour cet élément.', 'Connect the game module to see available properties for this element.');
    for (const field of this.fields) {
      const value = item?.[field.property];
      if (this.root.ownerDocument.activeElement !== field.input) {
        if (field.kind === 'checkbox') field.input.checked = value !== false;
        else field.input.value = value ?? (['opacity', 'contentOpacity', 'backgroundOpacity'].includes(field.property) ? 1 : '');
      }
      if (field.output) field.output.value = this.formatValue(field.property, Number(value ?? 1));
      const available = supports(capabilities, 'elements.' + this.selected + '.' + field.property);
      field.support.textContent = available ? this.tr('Jeu', 'Game') : this.tr('Pas encore disponible', 'Not available yet');
      field.support.dataset.available = String(available);
    }
    this.renderLayoutOptions();
    this.renderSupportBadges(capabilities);
    this.laneColors.hidden = !['note', 'fret', 'drum'].includes(this.selected);
    for (const [index, input] of this.lanes.entries()) input.value = item?.laneColors?.[index] || '#ffffff';
    for (const [element, button] of this.elements) button.setAttribute('aria-pressed', String(element === this.selected));
  }

  renderSupportBadges(capabilities) {
    for (const { badge, property } of this.capabilityFields) {
      const path = typeof property === 'function' ? property() : property;
      const available = supports(capabilities, path);
      badge.textContent = available ? this.tr('Jeu', 'Game') : this.tr('Pas encore disponible', 'Not available yet');
      badge.dataset.available = String(available);
    }
  }

  renderAssets() {
    const assets = this.editor?.assets || [];
    this.assetsList.replaceChildren();
    if (!assets.length) this.node('li', this.assetsList).textContent = this.tr('Aucune ressource importée.', 'No imported assets.');
    for (const asset of assets) {
      const row = this.node('li', this.assetsList);
      const name = this.node('strong', row); name.textContent = asset.name;
      const detail = this.node('span', row); detail.textContent = asset.kind + ' · ' + Math.ceil((asset.size || 0) / 1024) + ' KB';
    }
    const item = this.editor?.draft?.elements?.[this.selected];
    this.options(this.texture, assets.filter(asset => asset.kind === 'image'), this.tr('Texture du jeu', 'Game texture'), item?.assetId);
    this.options(this.fontAsset, assets.filter(asset => asset.kind === 'font'), this.tr('Police sélectionnée ci-dessus', 'Font selected above'), item?.fontAssetId);
    for (const field of this.soundFields) this.options(field.input, assets.filter(asset => asset.kind === 'audio'), this.tr('Aucun son', 'No sound'), this.editor?.draft?.sounds?.[field.key]);
  }

  renderGameplayColors() {
    const draft = this.editor?.draft;
    for (const { value, key, input } of this.starPowerColors) {
      const common = key ? draft?.starPowerActiveColors?.all : null;
      input.value = value(draft) ?? common ?? '#ffffff';
    }
    const colors = draft?.flameColors;
    if (this.root.ownerDocument.activeElement !== this.flameMode) this.flameMode.value = colors?.mode ?? 'original';
    for (const { lane, label, input, reset } of this.flameFields) {
      if (this.root.ownerDocument.activeElement !== input) input.value = colors?.[lane] ?? '#ffffff';
      reset.setAttribute('aria-label', this.tr('Rétablir la flamme d’origine', 'Restore original flame') + ' · ' + this.tr(...label));
    }
  }

  renderSounds() {
    const draft = this.editor?.draft;
    this.soundsEnabled.checked = draft?.sounds?.enabled === true;
    this.soundVolume.value = String(draft?.sounds?.volume ?? .7);
  }

  addAssignment() {
    const value = this.assignmentValue.value.trim(), profileId = this.assignmentProfile.value;
    if (!value || !profileId) return;
    const assignments = [...(this.editor?.assignments || []), { id: globalThis.crypto?.randomUUID?.() || 'assignment-' + Date.now(), kind: this.assignmentKind.value, value, profileId, enabled: true }];
    void this.run('setAssignments', { assignments });
  }

  renderAssignments() {
    this.assignmentsList.replaceChildren();
    const assignments = this.editor?.assignments || [];
    if (!assignments.length) this.node('li', this.assignmentsList).textContent = this.tr('Aucun profil automatique.', 'No automatic profiles.');
    for (const assignment of assignments) {
      const row = this.node('li', this.assignmentsList);
      const label = this.node('span', row);
      const profile = this.editor.profiles.find(item => item.id === assignment.profileId);
      label.textContent = assignment.value + ' → ' + (profile?.name || assignment.profileId);
      this.button(row, 'Retirer', 'Remove', () => this.run('setAssignments', { assignments: assignments.filter(item => item.id !== assignment.id) }), 'button secondary', false);
    }
  }

  renderReadability() {
    const draft = this.editor?.draft;
    this.vision.value = draft?.accessibility?.colorVision || 'none';
    this.readabilityList.replaceChildren();
    const report = this.editor?.readability || this.editor?.checks;
    const items = Array.isArray(report) ? report : report?.warnings || report?.issues || [];
    if (!items.length) this.node('li', this.readabilityList).textContent = this.tr('Aucun problème de lisibilité détecté dans le profil.', 'No readability issues detected in the profile.');
    for (const item of items) {
      const row = this.node('li', this.readabilityList);
      const label = item.element && ELEMENTS[item.element] ? this.tr(...ELEMENTS[item.element]) : '';
      const descriptions = {
        contrast: this.tr('Contraste faible', 'Low contrast') + (typeof item.ratio === 'number' ? ' · ' + item.ratio.toFixed(2) + ' / ' + item.target : ''),
        'small-text': this.tr('Texte de petite taille', 'Small text'),
        'outside-canvas': this.tr('Élément en dehors du cadre', 'Element outside the frame'),
        overlap: this.tr('Le score et les textes se chevauchent.', 'The score and text overlap.')
      };
      row.textContent = typeof item === 'string' ? item : item.message || item.label || (descriptions[item.type] ? (label ? label + ' · ' : '') + descriptions[item.type] : item.code || this.tr('Vérifier cet élément.', 'Review this element.'));
      if (item.element && ELEMENTS[item.element]) this.button(row, 'Voir l’élément', 'View element', () => this.selectElement(item.element), 'button secondary', false);
    }
  }

  renderPerformance() {
    const performance = this.editor?.performance;
    const available = performance?.available === true;
    this.performanceStatus.textContent = performance?.phase === 'before' || performance?.phase === 'after'
      ? this.tr('Mesure en cours', 'Measurement running') + ' · ' + this.tr(performance.phase === 'before' ? 'avant' : 'après', performance.phase)
      : this.editor?.native?.connected ? this.tr('Prêt à mesurer dans Clone Hero.', 'Ready to measure in Clone Hero.')
      : available ? this.tr('Mesures du dernier passage enregistré.', 'Measurements from the last recorded section.')
      : this.tr('Mesures du jeu en attente de la connexion du module.', 'Game measurements are waiting for the module connection.');
    this.performanceTable.replaceChildren();
    const head = this.node('tr', this.node('thead', this.performanceTable));
    for (const [fr, en] of [['Mesure', 'Measurement'], ['Avant', 'Before'], ['Après', 'After'], ['Écart', 'Difference']]) this.node('th', head).textContent = this.tr(fr, en);
    const body = this.node('tbody', this.performanceTable);
    for (const [key, fr, en, suffix] of [['fps', 'Images par seconde', 'Frames per second', ''], ['frameMs', 'Temps par image', 'Frame time', ' ms'], ['cpuMs', 'Temps CPU', 'CPU time', ' ms'], ['gpuMs', 'Temps GPU', 'GPU time', ' ms']]) {
      const row = this.node('tr', body); this.node('th', row).textContent = this.tr(fr, en);
      for (const sample of [performance?.before, performance?.after, performance?.delta]) {
        const cell = this.node('td', row);
        const value = sample?.[key];
        cell.textContent = typeof value === 'number' && Number.isFinite(value) ? value.toFixed(key === 'fps' ? 1 : 2) + suffix : '—';
      }
    }
  }

  bindAction() {
    const shortcut = this.bindingShortcut.value.trim();
    if (shortcut) void this.run('bindAction', { action: this.bindingAction.value, shortcut });
  }

  bindController() {
    const value = this.controllerButtons.value.trim();
    if (!/^\d{1,2}(?:\s*,\s*\d{1,2}){0,3}$/.test(value)) return;
    const buttons = [...new Set(value.split(',').map(part => Number(part.trim())))];
    if (buttons.some(button => button < 0 || button > 15)) return;
    const action = this.controllerAction.value;
    const bindings = [...(this.editor?.controller?.bindings || []).filter(binding => binding.action !== action), { action, buttons }];
    void this.run('setController', { enabled: this.controllerEnabled.checked, bindings });
  }

  renderBindings() {
    this.bindingsList.replaceChildren();
    for (const binding of this.editor?.bindings || []) {
      const row = this.node('li', this.bindingsList);
      const action = this.node('span', row); action.textContent = ACTIONS[binding.action] ? this.tr(...ACTIONS[binding.action]) : binding.action;
      const shortcut = this.node('kbd', row); shortcut.textContent = binding.shortcut;
    }
    const unavailable = this.editor?.shortcutStatus?.unavailable || [];
    this.shortcutStatus.hidden = !unavailable.length;
    this.shortcutStatus.textContent = this.tr('Raccourcis à réattribuer', 'Shortcuts to reassign') + ' · ' + unavailable.map(action => ACTIONS[action] ? this.tr(...ACTIONS[action]) : action).join(', ');
    this.controllerEnabled.checked = this.editor?.controller?.enabled === true;
    this.controllerBindings.replaceChildren();
    for (const binding of this.editor?.controller?.bindings || []) {
      const row = this.node('li', this.controllerBindings);
      const action = this.node('span', row); action.textContent = ACTIONS[binding.action] ? this.tr(...ACTIONS[binding.action]) : binding.action;
      const buttons = this.node('kbd', row); buttons.textContent = binding.buttons.join(' + ');
    }
    this.controllerStatus.textContent = this.editor?.native?.capabilities?.includes('controllerBindings')
      ? this.tr('Le panneau du jeu permet aussi d’associer les boutons de la manette.', 'The game panel also supports controller button bindings.')
      : this.tr('Les associations de manette dépendent des commandes exposées par le module connecté.', 'Controller bindings depend on controls exposed by the connected module.');
  }

  availability() {
    const ready = !!this.editor?.draft;
    const busy = this.pending > 0;
    const native = this.editor?.native;
    this.apply.disabled = !ready || busy || native?.connected !== true || !native.capabilities?.length;
    this.undo.disabled = !ready || busy || !(this.editor?.canUndo || this.editor?.history?.canUndo);
    this.redo.disabled = !ready || busy || !(this.editor?.canRedo || this.editor?.history?.canRedo);
    this.save.disabled = !ready || busy;
    this.reset.disabled = !ready || busy;
    this.restore.disabled = !ready || busy;
    this.install.disabled = busy || this.editor?.installation?.busy === true;
    this.chooseRoot.disabled = this.install.disabled;
    this.launch.disabled = busy || native?.connected === true || !this.editor?.installation?.gameRoot || this.editor?.installation?.busy === true;
    this.launch.textContent = native?.connected === true ? this.tr('Jeu déjà ouvert', 'Game already open') : this.tr('Lancer Clone Hero', 'Launch Clone Hero');
    this.quickPanel.disabled = busy || native?.connected !== true || native.panelAvailable !== true;
    const profile = this.editor?.profiles?.find(item => item.id === this.profileId());
    this.delete.disabled = !profile || profile.builtin === true || busy;
    this.duplicate.disabled = !profile || busy;
    this.export.disabled = !ready || busy;
    this.profiles.disabled = !ready || busy;
    const capabilities = native?.capabilities || [];
    for (const { section, target, fields } of this.layoutOptions) {
      target.disabled = !ready || busy;
      for (const { property, fallback, path, reset, edges, onlyTarget } of fields) {
        const value = this.editor?.draft?.[section]?.[target.value]?.[property] ?? fallback;
        const unavailable = !ready || busy || (onlyTarget && target.value !== onlyTarget) || !supports(capabilities, path());
        reset.disabled = unavailable || value === fallback;
        for (const edge of edges) edge.button.disabled = unavailable || value === edge.value;
      }
    }
    for (const { property, value, reset } of this.starPowerColors) {
      reset.disabled = !ready || busy || !value(this.editor?.draft) || !supports(capabilities, property);
    }
    const canEditFlames = native?.connected === true && supports(capabilities, 'flameColors.mode');
    this.flameMode.disabled = !ready || busy || !canEditFlames;
    this.flameNotice.hidden = canEditFlames;
    for (const { lane, input, reset } of this.flameFields) {
      const supported = native?.connected === true && supports(capabilities, 'flameColors.' + lane);
      input.disabled = !ready || busy || !supported;
      reset.disabled = input.disabled || !this.editor?.draft?.flameColors?.[lane];
    }
    for (const { input, property } of this.fields) {
      const path = 'elements.' + this.selected + '.' + property;
      input.disabled = !ready || busy || !supports(capabilities, path);
    }
    for (const { parent, property, inputs } of this.capabilityFields) {
      const path = typeof property === 'function' ? property() : property;
      for (const input of typeof inputs === 'function' ? inputs() : inputs || parent.querySelectorAll('input,select')) {
        input.disabled = !ready || busy || !supports(capabilities, path);
      }
    }
    const measuring = ['before', 'after'].includes(this.editor?.performance?.phase);
    this.measureBefore.disabled = !ready || busy || native?.connected !== true || measuring;
    this.measureAfter.disabled = this.measureBefore.disabled || !this.editor?.performance?.before;
    this.measureStop.disabled = busy || !measuring;
    this.assignmentAdd.disabled = !ready || busy;
  }

  dispose() {
    this.disposed = true;
    this.abort.abort();
  }
}
