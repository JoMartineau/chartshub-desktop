import { createDefaultRegistry } from '../dist/widgets/core/index.js';
import { WidgetRenderer } from '../dist/widgets/engine/WidgetRenderer.js';
import { GameOverlay } from '../dist/overlay/game/GameOverlay.js';
import { WidgetSettings } from '../dist/settings/WidgetSettings.js';
import { WidgetBuilder } from '../dist/builder/WidgetBuilder.js';
import { ThemeControls } from '../dist/settings/ThemeControls.js';
import { StreamControls } from '../dist/settings/StreamControls.js';
import { StreamRenderer } from '../dist/overlay/stream/StreamRenderer.js';
import { LibraryControls } from '../dist/settings/LibraryControls.js';
import { BadSongsCleanupControls } from '../dist/settings/BadSongsCleanupControls.js';
import { CleanupHistoryControls } from '../dist/settings/CleanupHistoryControls.js';
import { FloatingPanelsControls } from './floating-panels-controls.js';
import { CatalogueControls } from '../dist/settings/CatalogueControls.js';
import { DownloadsControls } from '../dist/settings/DownloadsControls.js';
import { FiltersControls } from './filters-controls.js';
import { ReShadeControls } from './reshade-controls.js';
import { ReShadeSetupControls } from './reshade-setup-controls.js';
import { ProfileControls } from '../dist/settings/ProfileControls.js';
import { SongRequestControls } from '../dist/settings/SongRequestControls.js';
import { LocalMusicPlayerControls } from '../dist/settings/LocalMusicPlayerControls.js';

import { WorkspaceNavigation } from './workspace-navigation.js';
import { HomeControls } from './home-controls.js';
import { GameplayControls } from './gameplay-controls.js';
import { SongVisualControls } from './song-visuals-controls.js';
import { GameCaptureControls } from './game-capture-controls.js';
import { InputViewerControls } from './input-viewer-controls.js';
import { DrumVstControls } from './drum-vst-controls.js';
import { QuickImportControls } from './quick-import-controls.js';
import { CatalogueSyncControls } from './catalogue-sync-controls.js';
import { LibraryRemovalControls } from './library-removal-controls.js';
import { GameWidgetControls } from './game-widget-controls.js';
import { GameEditorControls } from './game-editor-controls.js';
import { RequestDiscoveryControls } from './request-discovery-controls.js';
import { UnifiedChatControls } from './unified-chat-controls.js';
import { SessionWidgetControls } from './session-widget-controls.js';
import { UpdatesControls } from '../dist/settings/UpdatesControls.js';
import { StatusControls } from '../dist/settings/StatusControls.js';
import { ConfigurationBackupControls } from '../dist/settings/ConfigurationBackupControls.js';
import { setCataloguePalette } from './catalogue-palette.js';
import { controlSnapshotSignature } from './panel-snapshot.js';
import { gameplayFeatureFlags, visibleWidgetSnapshot } from './gameplay-features.js';

const api = window.ChartsHubCompanion;
const locale = globalThis.ChartshubDesktopLocale;
const languageSelect = document.getElementById('desktop-language');
const languageStatus = document.getElementById('language-status');
if (locale && languageSelect) {
  for (const definition of locale.runtime.locales) {
    const option = document.createElement('option');
    option.value = option.lang = definition.code; option.dir = definition.dir; option.textContent = definition.label;
    option.translate = false; languageSelect.append(option);
  }
  languageSelect.value = locale.get(); languageSelect.disabled = !api;
  languageSelect.addEventListener('change', async () => {
    const language = locale.runtime.canonicalize(languageSelect.value);
    if (!api || !language) return;
    languageSelect.disabled = true; languageStatus.hidden = true;
    try {
      const result = await api.command('language.set', { language });
      if (!result?.ok) throw Error('Language update unavailable');
      window.ChartshubCompanionLanguage?.apply(result.language);
    } catch {
      const tr = (fr, en) => locale.pair(fr, en);
      languageStatus.textContent = tr('La langue n’a pas pu être changée. Réessayez.', 'The language could not be changed. Try again.');
      languageStatus.hidden = false;
    } finally { languageSelect.value = locale.get(); languageSelect.disabled = false; }
  });
}
const { gameplayMeasurements, calibrationBeta } = gameplayFeatureFlags(api?.features);
const query = selector => document.querySelector(selector);
const workspaceNavigation = new WorkspaceNavigation(query('#companion-app'), { language: document.documentElement.lang, gameplayMeasurements, calibrationBeta });
window.ChartshubWorkspaceNavigation = workspaceNavigation;
const homeControls = new HomeControls({
  root: query('#home-panel'),
  statusRoot: query('#home-top-status'),
  navigate: destination => destination === 'downloads' ? workspaceNavigation.reveal('#downloads-panel') : workspaceNavigation.select(destination, { scroll: true }),
  command: (name, payload) => command(name, payload)
});
const updates = window.ChartsHubMaintenance ? new UpdatesControls({root:query('#updates-controls'),bridge:window.ChartsHubMaintenance}) : null;
const statusControls = new StatusControls({root:query('#status-controls'),bridge:window.ChartsHubMaintenance,reveal(selector){
  if (!workspaceNavigation.reveal(selector)) return;
  const target = query(selector); if (target.tagName === 'DETAILS') target.open = true;
  target.scrollIntoView({block:'start',behavior:'instant'});
  target.querySelector('summary,button,input,select')?.focus({preventScroll:true});
}});
const configurationBackup = window.ChartsHubMaintenance ? new ConfigurationBackupControls({root:query('#config-backup-controls'),bridge:window.ChartsHubMaintenance}) : null;
const ui = value => window.ChartshubCompanionLanguage?.translate?.(value) ?? value;
const controls = {
  state: query('#gameplay-state'), next: query('#step-mock'), reset: query('#reset-mock'),
  overlay: query('#overlay-enabled'), feedback: query('#action-feedback'),
};
const names = { idle: 'Inactif', menu: 'Menu', loading: 'Chargement', playing: 'En jeu', paused: 'En pause', results: 'Résultats' };
let currentSnapshot;
let lastControlSnapshotSignature;
window.addEventListener('chartshub:locale-ready', () => {
  if (currentSnapshot) { lastControlSnapshotSignature = undefined; applySnapshot(currentSnapshot); }
});
let receivedSnapshot = false;
let unsubscribe = () => {};
let disposed = false;
let sourceBusy = false;

const renderer = new WidgetRenderer(createDefaultRegistry(), () => {
  showError('Un widget n’a pas pu s’afficher. Les autres informations restent disponibles.');
});
const overlay = new GameOverlay(query('#game-preview'), renderer);
const streamPreview = new StreamRenderer(query('#stream-preview'), new WidgetRenderer(createDefaultRegistry(), () => {
  showError('Un widget Stream n’a pas pu s’afficher. Les autres informations restent disponibles.');
}));
const themePreview = new GameOverlay(query('#theme-preview'), new WidgetRenderer(createDefaultRegistry()));
const settings = new WidgetSettings(query('#widget-settings'), (id, enabled) => {
  void command('widget.enabled', { id, enabled });
}, payload => command('widget.fontSize', payload), payload => command('widget.accuracy', payload), payload => command('widget.lyrics', payload));
const themes = new ThemeControls({ root: query('#companion-app'), command: (name, payload) => command(name, payload) });
const appearanceEditor = query('#widget-appearance-editor');
const themeAppearance = appearanceEditor.parentElement;
const builderAppearance = query('#builder-appearance');
const builderAppearanceSlot = query('#builder-appearance-slot');
let layoutSelection = null;
let themeDialogOpen = false;
function placeAppearanceEditor() {
  builderAppearance.hidden = layoutSelection === null;
  const inline = !themeDialogOpen && workspaceNavigation.active === 'stream' && layoutSelection !== null && builderAppearance.open;
  const parent = inline ? builderAppearanceSlot : themeAppearance;
  if (appearanceEditor.parentElement !== parent) parent.append(appearanceEditor);
  themes.setAppearanceTarget(inline ? layoutSelection : null);
}
builderAppearance.addEventListener('toggle', placeAppearanceEditor);
window.addEventListener('companion:workspace-change', placeAppearanceEditor);
window.addEventListener('chartshub:appearance-dialog-opening', () => {
  themeDialogOpen = true;
  placeAppearanceEditor();
});
window.addEventListener('chartshub:appearance-dialog-closed', () => {
  themeDialogOpen = false;
  placeAppearanceEditor();
});
const builder = new WidgetBuilder({
  root: query('#companion-app'),
  surface: query('.preview-surface'),
  renderPreview: (state, destination) => {
    syncPreviewDestination(destination, state.stream?.canvas);
    if (destination === 'stream') streamPreview.render(state); else overlay.render(state);
    updatePreviewStatus();
  },
  command: (name, payload) => command(name, payload),
  onSelectionChange(id) { layoutSelection = id; placeAppearanceEditor(); },
});
query('#open-widget-animations').addEventListener('click', event => {
  const animation = query('#appearance-entrance-animation');
  if (themeAppearance.closest('#ch-bloom-dialog')) {
    window.ChartshubBloom.open({ opener: event.currentTarget });
  } else if (!workspaceNavigation.reveal(themeAppearance)) return;
  query('#theme-panel').open = true;
  animation.scrollIntoView({ block: 'center', behavior: 'instant' });
  animation.focus({ preventScroll: true });
});
const stream = new StreamControls({ root: query('#companion-app'), command: (name, payload) => command(name, payload) });
const gameplayControls = gameplayMeasurements ? new GameplayControls({ root: query('#performance-controls'), calibrationRoot: query('#calibration-controls'), gameplayMeasurements, calibrationBeta, command: (name, payload) => command(name, payload) }) : null;
const songVisualControls = new SongVisualControls({ root: query('#song-visuals-controls'), command: (name, payload) => command(name, payload) });
const gameCaptureControls = new GameCaptureControls({ root: query('#game-capture-controls'), command: (name, payload) => command(name, payload) });
const drumVstControls = new DrumVstControls({ root: query('#drum-vst-panel'), command: (name, payload) => command(name, payload) });
const quickImportControls = new QuickImportControls({ root: query('#quick-import-panel'), command: (name, payload) => command(name, payload) });
const catalogueSyncControls = new CatalogueSyncControls({ root: query('#catalogue-sync-controls'), command: (name, payload) => command(name, payload) });
const libraryRemovalControls = new LibraryRemovalControls({ root: query('#library-removal-controls'), command: (name, payload) => command(name, payload) });
const gameWidgetControls = new GameWidgetControls({ root: query('#game-widget-integrations'), command: (name, payload) => command(name, payload), navigate: () => { workspaceNavigation.select('stream', { scroll: true }); const target=query('#widget-settings'); target?.scrollIntoView({block:'start',behavior:'instant'}); } });
const inputViewerControls = new InputViewerControls({ root: query('#input-viewer-controls'), command: (name, payload) => command(name, payload) });
const library = new LibraryControls({ root: query('#companion-app'), command: (name, payload) => command(name, payload) });
const badSongs = new BadSongsCleanupControls({ root: query('#library-bad-songs'), command: (name, payload) => command(name, payload) });
const gameEditorControls = new GameEditorControls({ root: query('#game-editor-panel'), send: (name, payload) => command(name, payload) });
const songRequests = new SongRequestControls({ root: query('#song-requests-panel'), command: (name, payload) => command(name, payload) });
const requestDiscoveryControls = new RequestDiscoveryControls({ root: query('#request-discovery-panel'), command: (name, payload) => command(name, payload), onSearch: text => { workspaceNavigation.select('catalogue'); catalogue.searchForRequest(text); } });
const unifiedChatControls = new UnifiedChatControls({
  root: query('#unified-chat-panel'),
  command: (name, payload) => command(name, payload),
  onAccounts: () => { workspaceNavigation.select('requests'); const details=query('#song-requests-connections-details'); details.open=true; details.scrollIntoView({block:'start'}); },
  onWidgetSettings: () => { workspaceNavigation.select('stream'); query('#session-widgets-panel').scrollIntoView({block:'start'}); },
});
const sessionWidgetControls = new SessionWidgetControls({ root: query('#session-widgets-panel'), command: (name, payload) => command(name, payload) });
window.addEventListener('companion:library-focus', () => {
  window.ChartshubWorkspaceNavigation?.select('library');
  const panel = query('#library-panel'); panel?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  const target = currentSnapshot?.library?.settings?.rootPath ? query('#library-refresh') : query('#library-choose-root');
  if (target && !target.disabled) target.focus({ preventScroll: true });
  else if (panel) { panel.setAttribute('tabindex', '-1'); panel.focus({ preventScroll: true }); }
});
const musicPlayer = new LocalMusicPlayerControls({ root: query('#local-music-player-panel'), appearanceRoot: query('#theme-player-colors'), command: (name, payload) => command(name, payload) });
const unsubscribeSpectrum = api?.player?.subscribeSpectrum?.(state => musicPlayer.spectrum(state)) ?? (() => {});
const cleanupHistory = new CleanupHistoryControls({ root: query('#library-history-container'), command: (name, payload) => command(name, payload) });
const floatingPanels = [
  ['catalogue', '#floating-panels-settings', 'floating-panels'],
  ['filters', '#floating-filters-settings', 'floating-filters'],
  ['player', '#floating-player-settings', 'floating-player'],
].map(([panel, selector, idPrefix]) => new FloatingPanelsControls({ root: query(selector), panels: [panel], idPrefix, command: (name, payload) => command(name, payload) }));
const catalogue = new CatalogueControls({ root: query('#companion-app'), overview: query('#catalogue-home-overview'), command: (name, payload) => command(name, payload) });
if (api?.features?.cataloguePreview) query('#companion-app').dataset.cataloguePreview = 'enabled';
const homeQuery = query('#catalogue-home-query');
const catalogueQuery = query('#catalogue-query');
function showCatalogue() {
  workspaceNavigation.select('catalogue', { scroll: true });
}
query('#catalogue-home-form').addEventListener('submit', event => {
  event.preventDefault();
  showCatalogue();
  catalogue.searchFromOverview(homeQuery.value);
});
query('#catalogue-home-browse').addEventListener('click', () => {
  showCatalogue();
  catalogue.searchFromOverview('');
});
query('#catalogue-home-overview-open').addEventListener('click', showCatalogue);
query('#catalogue-home-library').addEventListener('click', () => workspaceNavigation.select('library', { scroll: true }));
query('#catalogue-home-downloads').addEventListener('click', () => workspaceNavigation.reveal('#downloads-panel'));
query('#catalogue-home-favorites').addEventListener('click', () => catalogue.toggleOverviewFavorites());
query('#catalogue-home-filters').addEventListener('click', () => {
  showCatalogue();
  query('#catalogue-filters').open = true;
  query('#catalogue-filters summary').focus();
});
window.addEventListener('companion:workspace-change', event => {
  if (event.detail?.workspace === 'home') homeQuery.value = catalogueQuery.value;
});
window.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.repeat || !((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'k')) return;
  if (document.querySelector('dialog[open]')) return;
  event.preventDefault();
  if (workspaceNavigation.active === 'home') homeQuery.focus();
  else { showCatalogue(); catalogueQuery.focus(); }
});
const downloads = new DownloadsControls({ root: query('#companion-app'), command: (name, payload) => command(name, payload) });
const filters = new FiltersControls({ root: query('#filters-classic-controls'), focusRoot: query('#game-filters'), command: (name, payload) => command(name, payload) });
const reshade = new ReShadeControls({ root: query('#reshade-controls'), command: (name, payload) => command(name, payload) });
const reshadeSetup = new ReShadeSetupControls({ root: query('#reshade-controls'), command: (name, payload) => command(name, payload) });
const profiles = new ProfileControls({ root: query('#companion-app'), command: (name, payload) => command(name, payload) });
query('#companion-app').addEventListener('companion:catalogue-candidates', event => {
  if (typeof event.detail?.localId === 'string') { workspaceNavigation.select('catalogue'); catalogue.showCandidates(event.detail.localId); }
});

function showError(message) {
  controls.feedback.textContent = message;
  controls.feedback.hidden = false;
}

function liveSource(snapshot = currentSnapshot) {
  return snapshot?.cloneHero?.mode === 'live';
}

function exportedSong(snapshot = currentSnapshot) {
  return Boolean(snapshot?.state?.gameplay?.isChartActive && snapshot.state.nowPlaying);
}

function renderSource(snapshot) {
  const live = liveSource(snapshot), source = snapshot?.cloneHero;
  const measurements = snapshot?.gameWidgets?.connected === true || gameplayMeasurements && snapshot?.telemetry?.connected === true && snapshot.telemetry.status === 'connected';
  query('#clonehero-mode').value = live ? 'live' : 'mock';
  query('#clonehero-mode').disabled = sourceBusy || !source || !api;
  for (const id of ['#clonehero-choose-file', '#clonehero-detect']) query(id).disabled = sourceBusy || !source || !live || !api;
  query('#clonehero-live-controls').hidden = !live;
  query('#clonehero-capabilities').hidden = !live;
  const sourceLabel = measurements ? ['MESURES CLONE HERO', 'CLONE HERO DATA']
    : live ? ['DIRECT CLONE HERO', 'DIRECT CLONE HERO'] : ['MODE DÉMO', 'DEMO MODE'];
  query('#source-mode-label').textContent = globalThis.ChartshubCompanionLanguage?.t(...sourceLabel) ?? sourceLabel[0];
  query('#source-mode-badge').classList.toggle('is-live', live || measurements);
  document.body.dataset.cloneheroMode = live ? 'live' : 'mock';
  const path = query('#clonehero-file-path');
  path.textContent = source?.filePath || 'Aucun fichier sélectionné';
  path.title = source?.filePath || '';
  const sourceIssue = { unsupported: 'Format d’export non pris en charge', error: 'Lecture de l’export indisponible', missing: 'Fichier currentsong.txt introuvable' }[source?.status];
  query('#clonehero-status').textContent = live
    ? sourceIssue || (exportedSong(snapshot) ? 'Morceau exporté · lecture/pause indéterminée' : 'En attente d’un morceau')
    : 'Démonstration locale';
  query('.clonehero-diagnostic').dataset.status = source?.status || 'mock';
  query('#clonehero-message').textContent = typeof source?.message === 'string' && source.message
    ? source.message
    : live ? 'Sélectionnez currentsong.txt. Le morceau en cours sera repris si Clone Hero est détecté.' : 'Le scénario ci-dessous simule les étapes d’une chart.';
  query('#simulation-panel').hidden = live || measurements;
  for (const control of [controls.next, controls.reset, controls.state]) {
    control.hidden = live || measurements;
    control.disabled = live || measurements || sourceBusy || !api;
  }
  query('#behavior-visible').textContent = live ? 'Affichage du morceau exporté par Clone Hero.' : 'Visible en jeu et en pause.';
  query('#behavior-hidden').textContent = live ? 'La lecture, la pause et les menus ne sont pas détectés.' : 'Masqué au menu, au chargement et aux résultats.';
  query('#integration-note-title').textContent = live ? 'Export natif Clone Hero' : 'Source Clone Hero simulée';
  query('#integration-note-description').textContent = live
    ? 'Le titre, l’artiste et le créateur proviennent de currentsong.txt. L’instrument, la difficulté et l’état exact du jeu ne sont pas fournis.'
    : 'La démonstration utilise un scénario local. Choisissez Direct Clone Hero pour lire les informations exportées par le jeu.';
  query('#connection-status').textContent = live ? 'Source : export natif Clone Hero · lecture et pause indéterminées' : 'Source : Mock Clone Hero · Démonstration locale';
}

async function changeSource(name, payload) {
  if (sourceBusy || !api || disposed) return;
  sourceBusy = true;
  query('#clonehero-feedback').hidden = true;
  renderSource(currentSnapshot);
  try {
    const result = await command(name, payload);
    if (!result?.ok && !disposed) {
      query('#clonehero-feedback').textContent = result?.error || 'La source Clone Hero n’a pas pu être mise à jour. Réessayez.';
      query('#clonehero-feedback').hidden = false;
    }
  } finally {
    sourceBusy = false;
    if (!disposed) renderSource(currentSnapshot);
  }
}

function applySnapshot(snapshot) {
  gameEditorControls.update(snapshot);
  drumVstControls.update(snapshot);
  quickImportControls.update(snapshot);
  catalogueSyncControls.update(snapshot);
  libraryRemovalControls.update(snapshot);
  gameWidgetControls.update(snapshot);
  requestDiscoveryControls.update(snapshot);
  unifiedChatControls.update(snapshot);
  sessionWidgetControls.update(snapshot);
  if (disposed || !snapshot?.state) return;
  homeControls.update(snapshot);
  const completeStreamSettings = snapshot.state.stream;
  snapshot = visibleWidgetSnapshot(snapshot, gameplayMeasurements);
  const signature = controlSnapshotSignature(snapshot);
  const measurementsOnly = signature === lastControlSnapshotSignature;
  currentSnapshot = snapshot;
  receivedSnapshot = true;
  if (measurementsOnly) {
    builder.update(snapshot);
    gameplayControls?.update(snapshot);
    return;
  }
  setCataloguePalette(snapshot.uiPalette);
  if (locale?.runtime.canonicalize(snapshot.language) || ['fr', 'en'].includes(snapshot.language)) {
    window.ChartshubCompanionLanguage?.apply(snapshot.language);
    if (languageSelect && !languageSelect.disabled) languageSelect.value = snapshot.language;
    workspaceNavigation.update(snapshot.language); updates?.update({ language: snapshot.language }); configurationBackup?.update({ language: snapshot.language });
  }
  statusControls.update(snapshot);
  const { state } = snapshot;
  const gameplay = state.gameplay.state;
  controls.state.value = gameplay;
  controls.overlay.checked = snapshot.overlayEnabled;
  const badge = query('#gameplay-badge');
  badge.textContent = liveSource(snapshot) ? exportedSong(snapshot) ? 'Morceau exporté' : 'En attente' : names[gameplay] ?? 'Inactif';
  badge.dataset.state = gameplay;
  document.body.dataset.gameplayState = gameplay;
  renderSource(snapshot);
  query('#overlay-status').textContent = snapshot.overlayEnabled ? 'Fenêtre overlay activée' : 'Fenêtre overlay désactivée';
  for (const item of document.querySelectorAll('[data-scenario-state]')) {
    const active = item.dataset.scenarioState === gameplay;
    item.classList.toggle('is-current', active);
    if (active) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }
  settings.render(state.widgets.instances, snapshot.editor?.revision ?? 0);
  // The builder renders the selected destination, including outside edit mode.
  // Rendering both canvases first duplicates work and discards its draft preview.
  builder.update(snapshot);
  themes.update(snapshot);
  // Resolution/port saves must round-trip the complete stored layout, including
  // retired widgets. Their public visibility rows still use the filtered list.
  stream.update(completeStreamSettings ? { ...snapshot, state: { ...snapshot.state, stream: completeStreamSettings } } : snapshot);
  gameplayControls?.update(snapshot);
  songVisualControls.update(snapshot);
  gameCaptureControls.update(snapshot);
  inputViewerControls.update(snapshot);
  library.update(snapshot);
  badSongs.update(snapshot);
  cleanupHistory.update({ rootPath: snapshot.library?.settings?.rootPath ?? null, revision: snapshot.library?.revision ?? 0 });
  for (const panel of floatingPanels) panel.update(snapshot);
  query('#catalogue-widget-toggle').checked = Boolean(snapshot.catalogueWidgetEnabled);
  query('#catalogue-widget-toggle').disabled = !api;
  query('#catalogue-widget-shortcut').textContent = snapshot.catalogueShortcut?.registered
    ? 'Ctrl + Maj + K : ouvrir ou masquer le catalogue flottant.'
    : snapshot.catalogueShortcut?.error || 'Le catalogue flottant reste accessible avec le bouton ci-dessus.';
  catalogue.update(snapshot);
  downloads.update(snapshot);
  filters.update(snapshot);
  reshade.update(snapshot);
  reshadeSetup.update(snapshot);
  profiles.update(snapshot);
  songRequests.update(snapshot);
  musicPlayer.update(snapshot);
  themePreview.render({
    ...state,
    gameplay: { state: 'playing', isChartActive: true },
    nowPlaying: state.nowPlaying ?? { songId: 'theme-preview', title: 'Signal d’aurore', artist: 'Groupe Exemple', charter: 'Charter Démo', instrument: 'Guitar', difficulty: 'Expert' },
    widgets: { ...state.widgets, instances: state.widgets.instances.map(instance => ({ ...instance, enabled: true, visibility: { ...instance.visibility, game: true }, gameplayVisibility: ['playing', 'paused'] })) },
  });
  query('#persistence-feedback').hidden = !snapshot.persistenceError;
  query('#persistence-feedback').textContent = snapshot.persistenceError
    ? 'Les réglages n’ont pas pu être enregistrés. Vos changements restent actifs pendant cette session.' : '';
  query('#settings-status').textContent = snapshot.persistenceError ? 'Enregistrement indisponible' : 'Réglages enregistrés automatiquement';
  window.ChartshubCompanionLanguage?.refresh();
  lastControlSnapshotSignature = signature;
}

function updatePreviewStatus() {
  if (!currentSnapshot) return;
  const gameplay = currentSnapshot.state.gameplay.state;
  const live = liveSource();
  const destination = builder.destination;
  const visible = query(`#${destination}-preview`).querySelector('.companion-widget') !== null;
  const streamWidgets = currentSnapshot.state.widgets.instances.some(instance => instance.enabled && instance.visibility.stream && (instance.gameplayVisibility ?? ['playing', 'paused']).length > 0);
  const visibility = query('#visibility-status');
  visibility.textContent = builder.enabled ? 'Édition' : visible ? 'Visible' : 'Masqué';
  visibility.classList.toggle('is-visible', visible);
  query('#preview-empty').hidden = builder.enabled || visible;
  const active = live ? exportedSong() : gameplay === 'playing' || gameplay === 'paused';
  query('#preview-empty strong').textContent = destination === 'stream' && !streamWidgets ? 'Aucun widget activé pour le Stream' : active ? 'Aucun widget à afficher' : live ? 'En attente d’un morceau' : 'Now Playing est masqué';
  query('#preview-empty-description').textContent = destination === 'stream' && !streamWidgets
    ? 'Activez des éléments dans la section Stream / OBS ci-dessous.'
    : live
      ? active ? 'Activez le titre, l’artiste ou le créateur. L’export ne fournit pas l’instrument ni la difficulté.' : 'Consultez le diagnostic de la source ci-dessus pour connecter Clone Hero ou recevoir un nouvel export.'
    : active
    ? 'Activez un widget dont les informations sont disponibles.'
    : gameplay === 'results'
      ? 'La chart est terminée. Les informations du morceau sont masquées.'
      : 'Le morceau apparaîtra en jeu et restera visible en pause.';
  query('#preview-context').textContent = builder.enabled
    ? live
      ? `Disposition ${destination === 'stream' ? 'Stream' : 'Jeu'} · Édition locale ; données de démonstration en l’absence de morceau exporté.`
      : `Disposition ${destination === 'stream' ? 'Stream' : 'Jeu'} · Aperçu local de démonstration hors chart. Les cadres ne changent pas la police.`
    : live
    ? active ? 'Morceau exporté · lecture/pause indéterminée' : 'En attente d’un morceau · consultez le diagnostic de la source.'
    : gameplay === 'paused'
    ? 'La chart est en pause. Les informations restent visibles.'
    : gameplay === 'playing'
      ? 'Une chart est active. Les widgets suivent vos réglages.'
      : 'L’overlay apparaît pendant une chart et reste visible en pause.';
  query('#overlay-status').textContent = destination === 'stream'
    ? currentSnapshot.stream?.enabled ? 'Serveur Stream actif' : 'Serveur Stream arrêté'
    : currentSnapshot.overlayEnabled ? 'Fenêtre overlay activée' : 'Fenêtre overlay désactivée';
}

function syncPreviewDestination(destination, canvas) {
  const streaming = destination === 'stream';
  query('#game-preview').hidden = streaming;
  query('#stream-preview').hidden = !streaming;
  for (const target of ['game', 'stream']) {
    const selected = target === destination;
    const tab = query(`#preview-${target}-tab`);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  const surface = query('.preview-surface');
  const width = canvas?.width ?? 1920;
  const height = canvas?.height ?? 1080;
  const ratio = streaming ? width / height : 16 / 9;
  surface.style.aspectRatio = String(ratio);
  surface.style.width = streaming ? `min(100%, ${ratio * 480}px)` : '100%';
  surface.classList.toggle('is-stream-preview', streaming);
  query('#preview-screen-label').textContent = streaming ? 'CANVAS STREAM · FOND TRANSPARENT' : 'ÉCRAN DE JEU';
  query('#preview-canvas-caption').textContent = streaming
    ? `Stream · ${width.toLocaleString(document.documentElement.lang.startsWith('fr') ? 'fr-FR' : 'en-US')} × ${height.toLocaleString(document.documentElement.lang.startsWith('fr') ? 'fr-FR' : 'en-US')} · ${canvas?.fps ?? 60} i/s`
    : 'Jeu · 1 280 × 720';
  document.body.dataset.previewDestination = destination;
}

function selectPreview(destination) {
  builder.setDestination(destination);
  syncPreviewDestination(builder.destination, currentSnapshot?.state.stream?.canvas);
  updatePreviewStatus();
}

async function command(name, payload, control) {
  if (!api) return;
  const libraryQuery = name === 'library.query' || name === 'library.cleanupHistory';
  const catalogueCommand = name.startsWith('catalogue.');
  const downloadsCommand = name.startsWith('downloads.');
  const sourceCommand = name.startsWith('clonehero.');
  const profileCommand = name.startsWith('profile.');
  const songRequestCommand = name.startsWith('songRequests.');
  const playerCommand = name.startsWith('player.') || name.startsWith('drums.') || name.startsWith('quickImport.') || name.startsWith('chat.') || name.startsWith('sessionWidgets.');
  const filtersCommand = name.startsWith('filters.') || name.startsWith('reshade.');
  if (!libraryQuery && !catalogueCommand && !downloadsCommand && !sourceCommand && !filtersCommand && !profileCommand) controls.feedback.hidden = true;
  if (control) control.disabled = true;
  try {
    const result = await api.command(name, payload);
    if (catalogueCommand || downloadsCommand || sourceCommand || filtersCommand || profileCommand || songRequestCommand || playerCommand) {
      applySnapshot(result?.snapshot ?? await api.getSnapshot());
      return result;
    }
    if (libraryQuery) {
      if (result?.snapshot) applySnapshot(result.snapshot);
      else if (result?.ok && result.result?.revision > (currentSnapshot?.library?.revision ?? -1)) applySnapshot(await api.getSnapshot());
      return result;
    }
    if (!result?.ok) showError('Cette action n’a pas pu être appliquée. Réessayez.');
    applySnapshot(result?.snapshot ?? await api.getSnapshot());
    return result;
  } catch {
    if (libraryQuery || catalogueCommand || downloadsCommand || sourceCommand || filtersCommand || profileCommand || songRequestCommand) return { ok: false };
    showError('Le Tableau de bord ne répond pas à cette action. Réessayez dans un instant.');
    if (currentSnapshot) applySnapshot(currentSnapshot);
  } finally {
    if (control) control.disabled = [controls.next, controls.reset, controls.state].includes(control) && (liveSource() || sourceBusy);
  }
}

controls.next.addEventListener('click', () => { void command('mock.next', undefined, controls.next); });
controls.reset.addEventListener('click', () => { void command('mock.reset', undefined, controls.reset); });
controls.state.addEventListener('change', () => { void command('mock.state', { state: controls.state.value }, controls.state); });
controls.overlay.addEventListener('change', () => { void command('overlay.enabled', { enabled: controls.overlay.checked }, controls.overlay); });
query('#catalogue-widget-toggle').addEventListener('change', event => { void command('catalogue.widget', { enabled: event.target.checked }, event.target); });
query('#clonehero-mode').addEventListener('change', event => { void changeSource('clonehero.mode', { mode: event.target.value }); });
query('#clonehero-choose-file').addEventListener('click', () => { void changeSource('clonehero.chooseFile'); });
query('#clonehero-detect').addEventListener('click', () => { void changeSource('clonehero.detect'); });
for (const destination of ['game', 'stream']) {
  const tab = query(`#preview-${destination}-tab`);
  tab.addEventListener('click', () => selectPreview(destination));
  tab.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault(); event.stopPropagation();
    const target = event.key === 'Home' ? 'game' : event.key === 'End' ? 'stream' : destination === 'game' ? 'stream' : 'game';
    selectPreview(target);
    query(`#preview-${builder.destination}-tab`).focus({ preventScroll: true });
  });
}

async function connect() {
  if (!api) {
    showError('Ouvrez le Tableau de bord depuis ChartsHub pour utiliser la démonstration et l’overlay.');
    query('#connection-status').textContent = 'Connexion à ChartsHub indisponible';
    for (const control of [controls.next, controls.reset, controls.state, controls.overlay, query('#builder-toggle')]) control.disabled = true;
    return;
  }
  try {
    unsubscribe = api.subscribe(applySnapshot);
    const initial = await api.getSnapshot();
    if (!receivedSnapshot) applySnapshot(initial);
  } catch {
    showError('Le Tableau de bord n’a pas pu charger son état. Fermez puis rouvrez ce panneau.');
    query('#connection-status').textContent = 'Chargement du Tableau de bord indisponible';
  }
}

window.addEventListener('beforeunload', () => {
  disposed = true;
  workspaceNavigation.dispose();
  gameEditorControls.dispose();
  homeControls.dispose();
  catalogueSyncControls.dispose();
  libraryRemovalControls.dispose();
  statusControls.dispose();
  updates?.dispose(); configurationBackup?.dispose();
  unsubscribe();
  overlay.dispose();
  settings.dispose();
  builder.dispose();
  themes.dispose();
  themePreview.dispose();
  stream.dispose();
  gameplayControls?.dispose();
  songVisualControls.dispose();
  gameCaptureControls.dispose();
  inputViewerControls.dispose(); drumVstControls.dispose(); quickImportControls.dispose(); gameWidgetControls.dispose(); requestDiscoveryControls.dispose(); unifiedChatControls.dispose(); sessionWidgetControls.dispose();
  streamPreview.dispose();
  library.dispose();
  cleanupHistory.dispose();
  badSongs.dispose();
  for (const panel of floatingPanels) panel.dispose();
  catalogue.dispose();
  downloads.dispose();
  filters.dispose();
  reshade.dispose();
  reshadeSetup.dispose();
  profiles.dispose();
  songRequests.dispose();
  unsubscribeSpectrum(); musicPlayer.dispose();
}, { once: true });

void connect();
