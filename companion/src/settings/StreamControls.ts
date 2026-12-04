import { localizedPair } from '../localization/locale-pair.js';
import type { AppState } from '../core/state/AppState.js';
import type { StreamSettings } from '../overlay/stream/StreamConfig.js';
import { createDefaultStream } from '../overlay/stream/StreamConfig.js';

const captureKinds = ['catalogue', 'filters', 'player', 'tiktok', 'requests'] as const;
type CaptureKind = typeof captureKinds[number];
const chromaColors = { green: '#00FF00', blue: '#0000FF', magenta: '#FF00FF' } as const;
type ChromaColor = keyof typeof chromaColors;
const tikTokLinkLabels = {
  overlay: ['Widgets du morceau (groupés)', 'Song widgets (combined)'],
  title: ['Titre du morceau', 'Song title'],
  artist: ['Artiste', 'Artist'],
  charter: ['Créateur de la chart', 'Chart creator'],
  instrument: ['Instrument', 'Instrument'],
  difficulty: ['Difficulté', 'Difficulty'],
  artwork: ['Pochette d’album', 'Album artwork'],
  accuracy: ['Accuracy · précision', 'Accuracy'],
  lyrics: ['Paroles synchronisées', 'Synchronized lyrics'],
  chat: ['Chat multistream', 'Multistream chat'],
  activity: ['Activité et événements', 'Activity and events'],
  requests: ['File de demandes', 'Song request queue'],
  'input-viewer': ['Input Viewer', 'Input Viewer'],
} as const;
type TikTokLinkKind = keyof typeof tikTokLinkLabels;
const tikTokWidgetTypes: Partial<Record<TikTokLinkKind, string>> = {
  title: 'song.title', artist: 'song.artist', charter: 'song.charter',
  instrument: 'song.instrument', difficulty: 'song.difficulty', artwork: 'song.artwork',
  accuracy: 'gameplay.accuracy', lyrics: 'song.lyrics',
};

interface StreamSnapshot {
  state: AppState;
  editor?: { revision: number; canUndo: boolean; canRedo: boolean };
  stream?: { enabled: boolean; url: string | null; clients: number; error: string | null };
  captureWindows?: Partial<Record<Exclude<CaptureKind, 'requests'>, { canOpen: boolean; title: string }>>;
  songRequests?: { enabled?: boolean; queueWindow?: { title: string }; bridge?: { enabled: boolean; overlayUrl: string | null } };
  sessionWidgets?: { settings?: { shareChat: boolean; shareActivity: boolean } };
  inputViewer?: { available: boolean };
  features?: { gameplayMeasurements?: boolean };
  gameWidgets?: { accuracy?: boolean; lyrics: boolean; connected: boolean; supported: boolean } | null;
  visuals?: { state: string; hasLyrics: boolean; clockReady: boolean };
}
interface StreamControlOptions {
  root: HTMLElement;
  command: (name: string, payload?: unknown) => Promise<unknown>;
}
const resolutions: Record<string, { width: number; height: number }> = {
  '720p': { width: 1280, height: 720 }, '1080p': { width: 1920, height: 1080 },
  '1440p': { width: 2560, height: 1440 }, '2160p': { width: 3840, height: 2160 },
};
const labels: Record<string, string> = {
  'gameplay.accuracy': 'Accuracy · précision', 'gameplay.combo': 'Combo et record', 'gameplay.fc': 'Suivi FC',
  'gameplay.progress': 'Progression du morceau', 'gameplay.comparison': 'Comparaison du record', 'session.goal': 'Objectif de session', 'session.history': 'Cinq derniers essais',
  'song.title': 'Titre du morceau', 'song.artist': 'Artiste', 'song.charter': 'Créateur de la chart',
  'song.instrument': 'Instrument', 'song.difficulty': 'Difficulté',
  'song.lyrics': 'Paroles synchronisées', 'song.artwork': 'Pochette d’album',
};

export class StreamControls {
  private readonly abort = new AbortController();
  private readonly rows = new Map<string, { label: HTMLLabelElement; input: HTMLInputElement }>();
  private snapshot: StreamSnapshot | null = null;
  private busy = false;
  private dirty = false;
  private disposed = false;
  private captureOpened = false;

  constructor(private readonly options: StreamControlOptions) {
    const signal = this.abort.signal;
    this.element<HTMLInputElement>('#stream-enabled').addEventListener('change', event => {
      void this.send('stream.enabled', { enabled: (event.target as HTMLInputElement).checked }, false);
    }, { signal });
    this.element('#stream-copy-url').addEventListener('click', () => { void this.send('stream.copyUrl', {}, false); }, { signal });
    this.element<HTMLInputElement>('#stream-url').addEventListener('focus', event => (event.target as HTMLInputElement).select(), { signal });
    this.element<HTMLSelectElement>('#stream-resolution').addEventListener('change', event => {
      const resolution = resolutions[(event.target as HTMLSelectElement).value];
      if (resolution) {
        this.element<HTMLInputElement>('#stream-width').value = String(resolution.width);
        this.element<HTMLInputElement>('#stream-height').value = String(resolution.height);
      }
      this.dirty = true; this.refreshAvailability();
    }, { signal });
    for (const suffix of ['width', 'height', 'fps', 'port']) {
      const mark = (): void => { this.dirty = true; this.refreshAvailability(); };
      this.element(`#stream-${suffix}`).addEventListener('input', mark, { signal });
      this.element(`#stream-${suffix}`).addEventListener('change', mark, { signal });
    }
    this.element('#stream-settings-apply').addEventListener('click', () => { void this.commitSettings(); }, { signal });
    for (const name of captureKinds) {
      this.element(`#stream-open-${name}`).addEventListener('click', () => { void this.openWindow(name); }, { signal });
    }
    this.element('#stream-tiktok-link-kind').addEventListener('change', () => {
      this.feedback('', false, '#stream-tiktok-link-feedback');
      this.refreshTikTokLinkAvailability();
    }, { signal });
    this.element('#stream-copy-tiktok-link').addEventListener('click', () => {
      const kind = this.tikTokLinkKind;
      if (kind && !this.tikTokLinkIssue(kind)) void this.send('stream.copyTikTokUrl', { kind }, false);
    }, { signal });
    this.element('#stream-tiktok-chroma-color').addEventListener('change', () => { this.renderCaptureWindows(); }, { signal });
    this.options.root.ownerDocument.defaultView?.addEventListener('chartshub:languagechange', () => {
      this.renderCaptureWindows();
      this.renderTikTokLinkLabels();
      this.refreshTikTokLinkAvailability();
      if (this.captureOpened) this.showCaptureOpened();
    }, { signal });
    this.renderCaptureWindows();
    this.renderTikTokLinkLabels();
    this.refreshAvailability();
  }

  update(snapshot: StreamSnapshot): void { if (!this.disposed) { this.snapshot = snapshot; this.render(); } }
  dispose(): void { this.disposed = true; this.abort.abort(); this.rows.clear(); }

  private get settings(): StreamSettings { return this.snapshot?.state.stream ?? createDefaultStream(this.snapshot?.state.widgets.instances ?? []); }
  private get revision(): number { return this.snapshot?.editor?.revision ?? 0; }
  private tr(fr: string, en: string, values?: Record<string, unknown>): string { return localizedPair(this.options.root.ownerDocument.documentElement.lang, fr, en, values); }

  private canOpenWindow(name: CaptureKind): boolean {
    if (name === 'requests') return !!this.snapshot?.songRequests?.queueWindow;
    return this.snapshot?.captureWindows?.[name]?.canOpen === true;
  }

  private get chromaColor(): ChromaColor | null {
    const color = this.element<HTMLSelectElement>('#stream-tiktok-chroma-color').value;
    return Object.hasOwn(chromaColors, color) ? color as ChromaColor : null;
  }

  private get tikTokLinkKind(): TikTokLinkKind | null {
    const value = this.element<HTMLSelectElement>('#stream-tiktok-link-kind').value;
    return Object.hasOwn(tikTokLinkLabels, value) ? value as TikTokLinkKind : null;
  }

  private tikTokWidgetNeedsActivation(kind: TikTokLinkKind): boolean {
    const snapshot = this.snapshot;
    const type = tikTokWidgetTypes[kind];
    if (!snapshot || !type) return false;
    const widget = snapshot.state.widgets.instances.find(instance => instance.type === type);
    if (kind === 'accuracy' || kind === 'lyrics') {
      if (snapshot.gameWidgets?.supported === false) return false;
      const integrationEnabled = snapshot.features?.gameplayMeasurements === true || snapshot.gameWidgets?.[kind] === true;
      return !integrationEnabled || widget?.enabled === false;
    }
    return widget?.enabled === false;
  }

  private tikTokLyricsHelp(): string {
    const snapshot = this.snapshot;
    if (!snapshot) return '';
    const { gameWidgets, state, visuals } = snapshot;
    if (gameWidgets?.supported === false) return this.tr('La synchronisation des paroles nécessite Clone Hero et le module Widgets sur Windows.', 'Lyrics synchronization requires Clone Hero and the Widgets module on Windows.');
    if (this.tikTokWidgetNeedsActivation('lyrics')) return this.tr('Ce bouton active les paroles synchronisées avant de copier le lien.', 'This button enables synchronized lyrics before copying the link.');
    if (gameWidgets && !gameWidgets.connected) return this.tr('En attente du module Widgets dans Clone Hero.', 'Waiting for the Widgets module in Clone Hero.');
    if (!state.gameplay.isChartActive) return this.tr('Lancez une chart avec des paroles dans Clone Hero.', 'Play a chart with lyrics in Clone Hero.');
    if (state.lyrics?.current) return '';
    if (visuals?.state === 'ambiguous') return this.tr('Choisissez la version locale du morceau dans cette page.', 'Choose the local song version on this page.');
    if (visuals?.state === 'ready' && !visuals.hasLyrics) return this.tr('Les paroles de cette chart ne sont pas disponibles pour la synchronisation.', 'Lyrics for this chart are unavailable for synchronization.');
    if (visuals?.hasLyrics && visuals.clockReady) return this.tr('En attente de la prochaine phrase.', 'Waiting for the next phrase.');
    return this.tr('En attente du morceau local et de son horloge.', 'Waiting for the local song and its clock.');
  }

  private tikTokLinkIssue(kind: TikTokLinkKind): string {
    if (kind === 'accuracy' && this.snapshot?.gameWidgets?.supported === false) {
      return this.tr('Accuracy nécessite le module Widgets de Clone Hero sur Windows.', 'Accuracy requires the Clone Hero Widgets module on Windows.');
    }
    if (kind === 'chat' || kind === 'activity') {
      if (!this.canOpenWindow('tiktok')) return this.tr('Cette source est indisponible pour le moment.', 'This source is currently unavailable.');
      const settings = this.snapshot?.sessionWidgets?.settings;
      if (kind === 'chat' && settings?.shareChat !== true) return this.tr('Activez le partage du chat dans Widgets de session.', 'Enable chat sharing in Session widgets.');
      if (kind === 'activity' && settings?.shareActivity !== true) return this.tr('Activez le partage de l’activité dans Widgets de session.', 'Enable activity sharing in Session widgets.');
    }
    if (kind === 'requests' && (this.snapshot?.songRequests?.enabled !== true || this.snapshot.songRequests.bridge?.enabled !== true)) {
      return this.tr('Activez la réception dans Demandes pour copier le lien de la file.', 'Enable reception in Song Requests to copy the queue link.');
    }
    if (kind === 'input-viewer' && this.snapshot?.inputViewer?.available !== true) {
      return this.tr('L’Input Viewer est indisponible pour le moment.', 'Input Viewer is currently unavailable.');
    }
    return '';
  }

  private renderTikTokLinkLabels(): void {
    this.element('#stream-tiktok-link-instructions').textContent = this.tr(
      'Choisissez un widget et copiez son lien. Dans TikTok LIVE Studio → Ajouter une source → Lien, ajoutez chaque widget séparément. Laissez « Incrustation » désactivée pour conserver les couleurs et gardez ChartsHub ouvert pendant la diffusion.',
      'Choose a widget and copy its link. In TikTok LIVE Studio → Add a source → Link, add each widget separately. Keep chroma key off to preserve colors and keep ChartsHub open while streaming.',
    );
    this.element('#stream-tiktok-link-label').textContent = this.tr('Source TikTok', 'TikTok source');
    for (const [kind, [fr, en]] of Object.entries(tikTokLinkLabels)) {
      this.element(`#stream-tiktok-link-option-${kind}`).textContent = this.tr(fr, en);
    }
  }

  private refreshTikTokLinkAvailability(): void {
    const kind = this.tikTokLinkKind;
    const issue = kind && this.snapshot ? this.tikTokLinkIssue(kind) : '';
    const hint = this.element('#stream-tiktok-link-availability');
    if (hint.textContent !== issue) hint.textContent = issue;
    hint.hidden = !issue;
    const lyricsHelp = this.element('#stream-tiktok-link-lyrics-help');
    const lyricsHelpText = kind === 'lyrics' ? this.tikTokLyricsHelp() : '';
    if (lyricsHelp.textContent !== lyricsHelpText) lyricsHelp.textContent = lyricsHelpText;
    lyricsHelp.hidden = !lyricsHelpText;
    const button = this.element<HTMLButtonElement>('#stream-copy-tiktok-link');
    const activate = kind && this.tikTokWidgetNeedsActivation(kind);
    let buttonLabel = this.tr('Copier le lien TikTok', 'Copy TikTok link');
    if (activate) {
      if (kind === 'lyrics') buttonLabel = this.tr('Activer les paroles et copier le lien', 'Enable lyrics and copy link');
      else if (kind === 'accuracy') buttonLabel = this.tr('Activer Accuracy et copier le lien', 'Enable Accuracy and copy link');
      else buttonLabel = this.tr('Activer le widget et copier le lien', 'Enable widget and copy link');
    }
    if (button.textContent !== buttonLabel) button.textContent = buttonLabel;
    button.disabled = !this.snapshot || this.busy || !kind || !!issue;
  }

  private async openWindow(name: CaptureKind): Promise<void> {
    if (this.disposed || this.busy || !this.canOpenWindow(name)) return;
    if (name === 'requests') await this.send('songRequests.openQueueWindow', {}, false);
    else if (name === 'tiktok') {
      const chromaColor = this.chromaColor;
      await this.send('capture.tiktok', chromaColor ? { chromaColor } : {}, false);
    } else if (name === 'player') await this.send('capture.player', {}, false);
    else await this.send(`${name}.widget`, { enabled: true }, false);
  }

  private renderCaptureWindows(): void {
    if (this.disposed) return;
    const chroma = this.chromaColor;
    const colorNames = { green: this.tr('Vert', 'Green'), blue: this.tr('Bleu', 'Blue'), magenta: this.tr('Magenta', 'Magenta') };
    const copy = {
      '#stream-description': this.tr('Widgets du morceau et fenêtres flottantes dans OBS, Streamlabs et TikTok LIVE Studio.', 'Song widgets and floating windows in OBS, Streamlabs, and TikTok LIVE Studio.'),
      '#stream-browser-heading': this.tr('Widgets du morceau — source Navigateur', 'Song widgets — Browser Source'),
      '#stream-windows-heading': this.tr('Catalogue, Filtres et Lecteur — Capture de fenêtre', 'Catalogue, Filters and Player — Window Capture'),
      '#stream-window-instructions': this.tr('Dans OBS ou TikTok LIVE Studio, ajoutez une source « Capture de fenêtre » pour chaque panneau et sélectionnez son titre ci-dessous. Gardez ces fenêtres ouvertes pendant la capture.', 'In OBS or TikTok LIVE Studio, add a Window Capture source for each panel and select its title below. Keep these windows open during capture.'),
      '#stream-open-catalogue': this.tr('Ouvrir le Catalogue', 'Open Catalogue'),
      '#stream-open-filters': this.tr('Ouvrir les Filtres', 'Open Filters'),
      '#stream-open-player': this.tr('Ouvrir le Lecteur', 'Open Player'),
      '#stream-open-tiktok': this.tr('Ouvrir la fenêtre TikTok', 'Open TikTok capture window'),
      '#stream-open-requests': this.tr('Ouvrir la file de demandes', 'Open the Song Request Queue'),
      '#stream-tiktok-capture-summary': this.tr('Capture de fenêtre et projecteur OBS', 'Window capture and OBS projector'),
      '#stream-tiktok-instructions': this.tr('Ouvrez la fenêtre TikTok ci-dessous. Dans TikTok LIVE Studio, ajoutez une source « Capture de fenêtre » et sélectionnez son titre. Cette fenêtre affiche les widgets ChartsHub sur un fond uni. Réduisez la fenêtre principale de ChartsHub et laissez la fenêtre de capture ouverte, même derrière le jeu.', 'Open the TikTok capture window below. In TikTok LIVE Studio, add a Window Capture source and select the window by title. It displays the ChartsHub widgets on a solid background. Minimize the main ChartsHub window and keep the capture window open, even behind the game.'),
      '#stream-tiktok-chroma-label': this.tr('Fond de capture', 'Capture background'),
      '#stream-tiktok-chroma-dark': this.tr('Fond sombre', 'Dark background'),
      '#stream-tiktok-chroma-green': `${colorNames.green} (${chromaColors.green})`,
      '#stream-tiktok-chroma-blue': `${colorNames.blue} (${chromaColors.blue})`,
      '#stream-tiktok-chroma-magenta': `${colorNames.magenta} (${chromaColors.magenta})`,
      '#stream-tiktok-chroma-help': chroma
        ? this.tr('Choisissez un fond différent de la couleur du texte. Ouvrez la fenêtre, puis dans TikTok LIVE Studio, faites un clic droit sur la source et choisissez Filtres avancés → Clé Chroma → {color} ({hex}).', 'Choose a background color different from your text. Open the window, then right-click the source in TikTok LIVE Studio and choose Advanced Filters → Chroma Key → {color} ({hex}).', { color: colorNames[chroma], hex: chromaColors[chroma] })
        : this.tr('Pour utiliser Clé Chroma, choisissez une couleur de fond différente de celle du texte.', 'For Chroma Key, choose a background color different from your text.'),
      '#stream-requests-instructions': this.tr('Ajoutez la file de demandes comme source distincte dans « Capture de fenêtre ».', 'Add the Song Request Queue as a separate Window Capture source.'),
      '#stream-requests-link-hint': this.tr('Pour ajouter la file comme source Navigateur dans OBS, ouvrez Demandes et cliquez sur « Copier le lien du widget OBS ».', 'To add the queue as a Browser Source in OBS, open Requests and select “Copy OBS widget link”.'),
      '#stream-tiktok-obs-summary': this.tr('Garder toutes les couleurs avec OBS', 'Keep all widget colors with OBS'),
      '#stream-tiktok-obs-instructions': this.tr('Dans OBS, ajoutez les widgets comme Source navigateur au-dessus des autres éléments de la scène. Le fond est transparent et toutes les couleurs sont conservées sans clé chroma. Ouvrez le projecteur fenêtré de la scène, puis sélectionnez cette fenêtre dans la Capture de fenêtre de TikTok LIVE Studio. Si OBS Virtual Camera figure parmi vos caméras TikTok, vous pouvez aussi envoyer la scène par cette caméra.', 'In OBS, add the widgets as a Browser Source above the other elements in the scene. The background is transparent and all colors are kept without a chroma key. Open the scene’s Windowed Projector, then select that window in TikTok LIVE Studio’s Window Capture. If OBS Virtual Camera appears in TikTok’s camera list, you can also send the scene through that camera.'),
    };
    for (const [selector, text] of Object.entries(copy)) this.element(selector).textContent = text;
    this.element('#stream-catalogue-window-title').textContent = this.snapshot?.captureWindows?.catalogue?.title ?? 'ChartsHub — Mini Catalogue';
    this.element('#stream-filters-window-title').textContent = this.snapshot?.captureWindows?.filters?.title ?? 'ChartsHub — Filtres du jeu';
    this.element('#stream-player-window-title').textContent = this.snapshot?.captureWindows?.player?.title ?? 'ChartsHub — Lecteur Songs';
    this.element('#stream-tiktok-window-title').textContent = this.snapshot?.captureWindows?.tiktok?.title ?? 'ChartsHub — Stream Widgets';
    this.element('#stream-requests-window-title').textContent = this.snapshot?.songRequests?.queueWindow?.title ?? 'ChartsHub — Song Request Queue';
    const requestBridge = this.snapshot?.songRequests?.bridge;
    this.element('#stream-requests-link-hint').hidden = requestBridge?.enabled !== true || !requestBridge.overlayUrl;
    const unavailable = [];
    if (this.snapshot?.captureWindows?.catalogue?.canOpen !== true) unavailable.push(this.tr('Catalogue indisponible pour le moment.', 'Catalogue is currently unavailable.'));
    if (this.snapshot?.captureWindows?.filters?.canOpen !== true) unavailable.push(this.tr('Filtres indisponibles sur cette installation.', 'Filters are unavailable on this installation.'));
    if (this.snapshot?.captureWindows?.player?.canOpen !== true) unavailable.push(this.tr('Lecteur indisponible pour le moment.', 'Player is currently unavailable.'));
    const status = this.element('#stream-window-status'); status.hidden = unavailable.length === 0; status.textContent = unavailable.join(' ');
  }

  private element<T extends HTMLElement = HTMLElement>(selector: string): T {
    const element = this.options.root.querySelector<T>(selector);
    if (!element) throw new Error(`Missing stream control: ${selector}`);
    return element;
  }

  private feedback(message: string, error = false, selector = '#stream-feedback'): void {
    if (selector === '#stream-feedback') this.captureOpened = false;
    const element = this.element(selector); element.textContent = message; element.hidden = !message;
    element.classList.toggle('is-error', error);
  }

  private showCaptureOpened(): void {
    this.feedback(this.tr('Fenêtre ouverte. Sélectionnez son titre dans la source « Capture de fenêtre ».', 'Window opened. Select its title in the Window Capture source.'));
    this.captureOpened = true;
  }

  private number(selector: string, min: number, max: number): number | null {
    const input = this.element<HTMLInputElement>(selector);
    const value = input.valueAsNumber;
    const valid = Number.isInteger(value) && value >= min && value <= max;
    input.setAttribute('aria-invalid', String(!valid));
    if (!valid) {
      this.feedback(`Saisissez un nombre entier entre ${min} et ${max}.`, true);
      input.focus({ preventScroll: true });
    }
    return valid ? value : null;
  }

  private async commitSettings(): Promise<void> {
    if (!this.snapshot || this.busy) return;
    const width = this.number('#stream-width', 320, 7680); if (width === null) return;
    const height = this.number('#stream-height', 180, 4320); if (height === null) return;
    const port = this.snapshot.stream?.enabled ? this.settings.port : this.number('#stream-port', 1024, 65535); if (port === null) return;
    const fps = Number(this.element<HTMLSelectElement>('#stream-fps').value);
    if (fps !== 30 && fps !== 60) { this.feedback('Choisissez 30 ou 60 images par seconde.', true); return; }
    const settings: StreamSettings = { ...this.settings, port, canvas: { width, height, fps } };
    await this.send('stream.settings', { revision: this.revision, settings }, true);
  }

  private async toggleWidget(id: string, stream: boolean): Promise<void> {
    const widget = this.snapshot?.state.widgets.instances.find(instance => instance.id === id);
    if (!widget || this.busy) return;
    // Destination-only edits preserve existing results/menu visibility. Explicit
    // gameplay-state changes use the separately validated builder controls.
    await this.send('widget.visibility', {
      revision: this.revision, id, game: widget.visibility.game, stream,
    }, false);
  }

  private async send(command: string, payload: unknown, clearDraft: boolean): Promise<void> {
    if (!this.snapshot || this.busy || this.disposed) return;
    const tikTokLink = command === 'stream.copyTikTokUrl';
    const feedbackSelector = tikTokLink ? '#stream-tiktok-link-feedback' : '#stream-feedback';
    this.busy = true;
    const enableLyrics = tikTokLink && this.tikTokLinkKind === 'lyrics' && this.tikTokWidgetNeedsActivation('lyrics');
    const copyProgress = enableLyrics
      ? this.tr('Activation des paroles et copie du lien…', 'Enabling lyrics and copying the link…')
      : this.tr('Copie du lien…', 'Copying link…');
    this.feedback(tikTokLink ? copyProgress : 'Mise à jour…', false, feedbackSelector);
    this.refreshAvailability();
    try {
      const result = await this.options.command(command, payload);
      if (this.disposed) return;
      const ok = result && typeof result === 'object' && 'ok' in result && result.ok === true;
      const error = result && typeof result === 'object' && 'error' in result && typeof result.error === 'string' ? result.error : '';
      if (tikTokLink) {
        this.feedback(ok
          ? this.tr('Lien copié. Collez-le dans la source Lien de TikTok LIVE Studio.', 'Link copied. Paste it into the Link source in TikTok LIVE Studio.')
          : error || this.tr('Impossible de copier le lien. Vérifiez les réglages de cette source.', 'Could not copy the link. Check this source’s settings.'),
        !ok, feedbackSelector);
      } else if (ok) {
        if (clearDraft) this.dirty = false;
        if (command.endsWith('.widget') || command.startsWith('capture.') || command === 'songRequests.openQueueWindow') this.showCaptureOpened();
        else this.feedback(command === 'stream.copyUrl' ? 'URL copiée.' : command === 'stream.enabled' ? '' : 'Réglage enregistré.');
      } else this.feedback(command === 'stream.enabled' && error ? error : 'Cette action n’a pas pu être appliquée. Vérifiez les réglages et réessayez.', true);
    } catch {
      if (!this.disposed) this.feedback(
        this.tr('Le Stream ne répond pas à cette action. Réessayez dans un instant.', 'Stream did not respond. Try again in a moment.'),
        true, feedbackSelector,
      );
    }
    finally { this.busy = false; if (!this.disposed) this.render(); }
  }

  private render(): void {
    this.renderCaptureWindows();
    if (!this.snapshot) { this.refreshAvailability(); return; }
    const status = this.snapshot.stream;
    const enabled = !!status?.enabled;
    this.element<HTMLInputElement>('#stream-enabled').checked = enabled;
    this.element<HTMLInputElement>('#stream-url').value = status?.url ?? '';
    this.element('#stream-status').textContent = enabled ? 'Serveur actif' : 'Serveur arrêté';
    this.element('#stream-status').classList.toggle('is-visible', enabled);
    const clients = Math.max(0, status?.clients ?? 0);
    this.element('#stream-clients').textContent = this.tr('Connexions aux widgets : {count}', 'Widget connections: {count}', { count: clients });
    const error = this.element('#stream-error');
    error.hidden = !status?.error;
    error.textContent = status?.error ? 'Le serveur Stream est indisponible. Vérifiez que le port est libre, puis réactivez-le.' : '';
    if (!this.dirty) {
      const settings = this.settings;
      const resolution = Object.entries(resolutions).find(([, item]) => item.width === settings.canvas.width && item.height === settings.canvas.height)?.[0] ?? 'custom';
      this.setValue('#stream-resolution', resolution); this.setValue('#stream-width', settings.canvas.width);
      this.setValue('#stream-height', settings.canvas.height); this.setValue('#stream-fps', settings.canvas.fps);
      this.setValue('#stream-port', settings.port);
    } else if (enabled) this.setValue('#stream-port', this.settings.port);
    const instances = this.snapshot.state.widgets.instances;
    const ids = new Set(instances.map(instance => instance.id));
    for (const [id, row] of this.rows) if (!ids.has(id)) { row.label.remove(); this.rows.delete(id); }
    for (const instance of instances) {
      let row = this.rows.get(instance.id);
      if (!row) {
        const document = this.options.root.ownerDocument;
        const label = document.createElement('label'); const input = document.createElement('input');
        input.type = 'checkbox'; input.dataset.streamWidgetId = instance.id;
        input.addEventListener('change', () => { void this.toggleWidget(instance.id, input.checked); }, { signal: this.abort.signal });
        const text = document.createElement('span'); text.textContent = labels[instance.type] ?? instance.type;
        label.append(input, text); this.element('#stream-widget-visibility').append(label);
        row = { label, input }; this.rows.set(instance.id, row);
      }
      row.input.checked = instance.visibility.stream;
    }
    const anySelected = instances.some(instance => instance.visibility.stream);
    const anyVisible = instances.some(instance => instance.enabled && instance.visibility.stream && (instance.gameplayVisibility ?? ['playing', 'paused']).some(state => state === 'playing' || state === 'paused'));
    const warning = this.element('#stream-empty-warning'); warning.hidden = anyVisible;
    warning.textContent = anySelected ? 'Les widgets Stream sont désactivés ou masqués. Vérifiez aussi « Widgets affichés » et les états de visibilité.' : 'Aucun widget n’est activé pour le Stream. Cochez au moins un élément ci-dessus.';
    this.refreshAvailability();
  }

  private setValue(selector: string, value: string | number): void {
    const input = this.element<HTMLInputElement | HTMLSelectElement>(selector);
    if (input !== this.options.root.ownerDocument.activeElement) input.value = String(value);
  }

  private refreshAvailability(): void {
    const disabled = this.busy || !this.snapshot;
    const panel = this.element('#stream-panel'); panel.setAttribute('aria-busy', String(this.busy));
    panel.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLButtonElement>('input, select, button').forEach(control => { control.disabled = disabled; });
    this.element<HTMLInputElement>('#stream-url').disabled = false;
    this.element<HTMLButtonElement>('#stream-copy-url').disabled = disabled || !this.snapshot?.stream?.enabled || !this.snapshot.stream.url;
    this.refreshTikTokLinkAvailability();
    this.element<HTMLInputElement>('#stream-port').disabled = disabled || !!this.snapshot?.stream?.enabled;
    const custom = this.element<HTMLSelectElement>('#stream-resolution').value === 'custom';
    this.element<HTMLInputElement>('#stream-width').disabled = disabled || !custom;
    this.element<HTMLInputElement>('#stream-height').disabled = disabled || !custom;
    this.element<HTMLButtonElement>('#stream-settings-apply').disabled = disabled || !this.dirty;
    for (const name of captureKinds) this.element<HTMLButtonElement>(`#stream-open-${name}`).disabled = disabled || !this.canOpenWindow(name);
    this.element<HTMLSelectElement>('#stream-tiktok-chroma-color').disabled = disabled || !this.canOpenWindow('tiktok');
    this.element('#stream-settings-status').textContent = this.dirty ? 'Modifications à appliquer.' : 'Réglages enregistrés.';
  }
}
