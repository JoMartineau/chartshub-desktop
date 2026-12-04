import { languageCode, languageKey, wordsFor, localizedPair } from './locale-text.js';

const clean = (value, limit = 180) => typeof value === 'string' ? value.replace(/[\x00-\x1f\x7f]/g, ' ').slice(0, limit).trim() : '';
const jobs = value => Array.isArray(value) ? value.slice(0, 500) : [];
const activeDownload = state => ['Queued', 'Downloading', 'Paused'].includes(state);
const downloadId = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const date = value => typeof value === 'string' && value.length <= 50 ? Date.parse(value) || 0 : 0;
const downloadProgress = ({ state, totalBytes, receivedBytes }) => state === 'Downloading' && Number.isFinite(totalBytes) && totalBytes > 0
  && Number.isFinite(receivedBytes) ? Math.max(0, Math.min(100, Math.floor(receivedBytes / totalBytes * 100))) : null;

export function projectHomeSnapshot(snapshot = {}) {
  if (!snapshot || typeof snapshot !== 'object') snapshot = {};
  const requests = jobs(snapshot.songRequests?.requests).filter(item => ['pending', 'accepted'].includes(item?.status));
  const downloads = jobs(snapshot.downloads?.items);
  const activeDownloads = downloads.filter(item => activeDownload(item?.state));
  const editor = snapshot.gameEditor;
  const native = editor?.native;
  const theme = editor?.lastConfirmedTheme;
  const confirmed = clean(theme?.name);
  const demo = snapshot.cloneHero?.mode === 'mock' || snapshot.cloneHero?.mode === 'demo';
  const game = native?.connected === true || (snapshot.cloneHero?.mode === 'live' && ['active', 'connected', 'running'].includes(snapshot.cloneHero.status)) ? 'connected' : demo ? 'demo' : 'disconnected';
  const stream = snapshot.stream?.enabled === true ? 'ready' : snapshot.stream?.error ? 'error' : 'stopped';
  const selected = clean(jobs(editor?.profiles).find(profile => profile?.id && profile.id === editor?.selectedProfile)?.name);
  const currentSong = (game === 'connected' && ['playing', 'paused'].includes(snapshot.state?.gameplay?.state)) ? clean(snapshot.state?.nowPlaying?.title) : '';
  return {
    language: languageCode(snapshot.language, 'en'),
    connections: { game, stream },
    session: {
      profile: confirmed || selected,
      profileState: confirmed ? (theme.active === true ? 'active' : 'confirmed') : 'selected',
      panel: native?.connected === true && native.panelAvailable === true,
      panelVisible: native?.connected === true && native.panelVisible === true,
      launch: game === 'disconnected' && typeof editor?.installation?.gameRoot === 'string' && editor.installation.gameRoot.length > 0,
      busy: editor?.busy === true || editor?.installation?.busy === true,
      currentSong
    },
    recent: downloads.filter(item => item?.state === 'Completed' && clean(item.title))
      .sort((a, b) => date(b.updatedAt) - date(a.updatedAt) || date(b.createdAt) - date(a.createdAt))
      .slice(0, 3).map(item => ({ id: typeof item.id === 'string' && downloadId.test(item.id) ? item.id : null, title: clean(item.title), artist: clean(item.artist) })),
    requests: {
      total: requests.length,
      rows: requests.slice(0, 3).map(item => ({ title: clean(item.title ?? item.song?.title), artist: clean(item.artist ?? item.song?.artist) }))
    },
    downloads: {
      total: activeDownloads.length,
      rows: activeDownloads.sort((a, b) => Number(b.state === 'Downloading') - Number(a.state === 'Downloading'))
        .slice(0, 3).map(item => ({ title: clean(item.title), state: item.state, percent: downloadProgress(item) }))
    }
  };
}

const words = {
  fr: {
    game: { connected: 'Clone Hero connecté', demo: 'Clone Hero · Mode démo', disconnected: 'Clone Hero hors ligne' },
    stream: { ready: 'OBS prêt', stopped: 'OBS arrêté', error: 'OBS à vérifier' },
    session: 'Reprendre ma session',
    profiles: { active: 'Profil actif', confirmed: 'Dernier thème appliqué', selected: 'Profil sélectionné' },
    noProfile: 'Aucun profil sélectionné',
    editInGame: 'Modifier dans le jeu (F10)',
    closePanel: 'Fermer le panneau (F10)',
    launchGame: 'Lancer Clone Hero',
    openEditor: 'Ouvrir l’éditeur du jeu',
    recent: 'Charts téléchargées récemment',
    emptyRecent: 'Aucune chart téléchargée récemment.',
    openFolder: 'Ouvrir le dossier',
    downloads: 'Téléchargements',
    emptyDownloads: 'Aucun téléchargement en cours.',
    downloadStates: { Queued: 'En attente', Downloading: 'En cours', Paused: 'En pause' },
    viewDownloads: 'Voir les téléchargements',
    requests: 'Demandes',
    emptyRequests: 'Aucune demande en attente.',
    viewRequests: 'Voir les demandes',
    actionError: 'L’action n’a pas pu être terminée.'
  },
  en: {
    game: { connected: 'Clone Hero connected', demo: 'Clone Hero · Demo mode', disconnected: 'Clone Hero offline' },
    stream: { ready: 'OBS ready', stopped: 'OBS stopped', error: 'OBS needs attention' },
    session: 'Resume my session',
    profiles: { active: 'Active profile', confirmed: 'Last applied theme', selected: 'Selected profile' },
    noProfile: 'No profile selected',
    editInGame: 'Edit in the game (F10)',
    closePanel: 'Close the panel (F10)',
    launchGame: 'Launch Clone Hero',
    openEditor: 'Open the game editor',
    recent: 'Recently downloaded charts',
    emptyRecent: 'No recently downloaded charts.',
    openFolder: 'Open folder',
    downloads: 'Downloads',
    emptyDownloads: 'No downloads in progress.',
    downloadStates: { Queued: 'Queued', Downloading: 'In progress', Paused: 'Paused' },
    viewDownloads: 'View downloads',
    requests: 'Requests',
    emptyRequests: 'No pending requests.',
    viewRequests: 'View requests',
    actionError: 'The action could not be completed.'
  }
};

export class HomeControls {
  constructor({ root, statusRoot, navigate = () => {}, command }) {
    this.root = root;
    this.document = root.ownerDocument;
    this.navigate = navigate;
    this.command = command;
    this.disposed = false;
    this.nodes = {};
    this.cards = {};
    this.signatures = new Map();
    this.pendingActions = new Set();
    this.listeners = [];
    this.statusRoot = statusRoot ?? this.node('div', 'home-top-status');
    if (!statusRoot) root.append(this.statusRoot);
    for (const kind of ['game', 'stream']) {
      const chip = this.node('span', 'home-status-chip');
      const dot = this.node('span', 'home-status-dot');
      dot.setAttribute('aria-hidden', 'true');
      this.nodes[kind + 'Chip'] = chip;
      this.nodes[kind + 'Label'] = this.node('span');
      chip.append(dot, this.nodes[kind + 'Label']);
      this.statusRoot.append(chip);
    }
    const dashboard = this.node('div', 'home-dashboard');
    const main = this.node('div', 'home-main');
    const activity = this.node('div', 'home-activity');
    dashboard.append(main, activity);
    root.append(dashboard);
    for (const kind of ['session', 'recent', 'downloads', 'requests']) {
      const card = this.node('article', 'home-card home-' + kind);
      const title = this.node('h2');
      const body = this.node('div', 'home-card-body' + (kind === 'session' ? ' home-session-content' : ''));
      title.id = 'home-' + kind + '-title';
      card.setAttribute('aria-labelledby', title.id);
      if (kind === 'session') {
        body.append(title);
        card.append(body);
      } else card.append(title, body);
      (kind === 'session' || kind === 'recent' ? main : activity).append(card);
      this.cards[kind] = { card, title, body };
    }

    const profile = this.node('p', 'home-session-profile');
    this.nodes.profileLabel = this.node('span', 'home-muted');
    this.nodes.profile = this.node('strong');
    this.nodes.profile.id = 'home-session-profile';
    profile.append(this.nodes.profileLabel, this.nodes.profile);
    this.nodes.currentSong = this.node('p', 'home-current-song');
    this.nodes.sessionAction = this.button('button primary', () => this.openSession());
    this.nodes.sessionAction.id = 'home-session-action';
    this.nodes.sessionFeedback = this.feedback();
    this.cards.session.body.append(profile, this.nodes.currentSong, this.nodes.sessionAction, this.nodes.sessionFeedback);

    this.nodes.recentRows = this.node('ul', 'home-rows home-recent-list');
    this.nodes.recentFeedback = this.feedback();
    this.cards.recent.body.append(this.nodes.recentRows, this.nodes.recentFeedback);
    for (const kind of ['requests', 'downloads']) {
      this.nodes[kind + 'Rows'] = this.node('ul', 'home-rows');
      this.nodes[kind + 'Link'] = this.button('button secondary home-card-link', () => this.navigate(kind));
      this.cards[kind].body.append(this.nodes[kind + 'Rows'], this.nodes[kind + 'Link']);
    }
    this.update({});
  }

  node(tag, className = '', text = '') {
    const node = this.document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  }

  button(className, action) {
    const button = this.node('button', className);
    button.type = 'button';
    const listener = () => { if (!this.disposed) action(); };
    button.addEventListener('click', listener);
    this.listeners.push([button, listener]);
    return button;
  }

  feedback() {
    const node = this.node('p', 'home-action-feedback');
    node.setAttribute('role', 'status');
    node.hidden = true;
    return node;
  }

  async runAction(name, payload, button, feedback) {
    if (!this.command || button.disabled || this.pendingActions.has(button) || this.disposed) return;
    this.pendingActions.add(button);
    button.disabled = true;
    feedback.hidden = true;
    try {
      const result = await this.command(name, payload);
      if (!result?.ok) throw Error('Dashboard action unavailable');
    } catch {
      if (!this.disposed) {
        feedback.textContent = this.text.actionError;
        feedback.hidden = false;
      }
    } finally {
      this.pendingActions.delete(button);
      if (!this.disposed) button.disabled = button === this.nodes.sessionAction && this.sessionCommand() !== null && this.model.session.busy;
    }
  }

  sessionCommand() {
    if (!this.command) return null;
    if (this.model.session.panel) return 'gameEditor.togglePanel';
    return this.model.session.launch ? 'gameEditor.launchGame' : null;
  }

  openSession() {
    const action = this.sessionCommand();
    if (!action) {
      this.navigate('game-editor');
      return;
    }
    void this.runAction(action, {}, this.nodes.sessionAction, this.nodes.sessionFeedback);
  }

  recentRow(item, index) {
    const row = this.node('li', 'home-recent-row');
    const art = this.node('span', 'home-chart-art');
    art.dataset.coverSlot = String(index);
    art.setAttribute('aria-hidden', 'true');
    const info = this.node('div', 'home-recent-info');
    info.append(this.node('strong', '', item.title));
    if (item.artist) info.append(this.node('span', 'home-muted', item.artist));
    row.append(art, info);
    if (item.id && this.command) {
      const button = this.node('button', 'button secondary home-recent-action', this.text.openFolder);
      button.type = 'button';
      button.setAttribute('aria-label', this.text.openFolder + ' · ' + item.title);
      // These listeners belong to the current rows and go away when the rows are replaced.
      button.addEventListener('click', () => this.runAction('downloads.openFolder', { id: item.id }, button, this.nodes.recentFeedback));
      row.append(button);
    }
    return row;
  }

  downloadRow(item) {
    const row = this.node('li', 'home-download-row');
    const heading = this.node('div', 'home-row-heading');
    heading.append(this.node('strong', '', item.title || '—'), this.node('span', 'home-muted', this.text.downloadStates[item.state]));
    row.append(heading);
    if (item.state === 'Downloading') {
      const progress = this.node('progress', 'home-download-progress');
      progress.max = 100;
      if (item.percent !== null) progress.value = item.percent;
      progress.setAttribute('aria-label', item.title || this.text.downloadStates[item.state]);
      row.append(progress);
      if (item.percent !== null) heading.append(this.node('span', 'home-download-percent', item.percent.toLocaleString(this.model.language) + '%'));
    }
    return row;
  }

  update(snapshot) {
    if (this.disposed) return;
    const model = projectHomeSnapshot(snapshot);
    const text = wordsFor(words, model.language);
    const localeKey = languageKey(model.language);
    this.model = model;
    this.text = text;
    if (this.language !== localeKey) {
      this.language = localeKey;
      this.root.setAttribute('aria-label', localizedPair(model.language, 'Accueil', 'Overview'));
      this.statusRoot.setAttribute('aria-label', localizedPair(model.language, 'Connexions', 'Connections'));
    }
    for (const kind of ['connections', ...Object.keys(this.cards)]) {
      const value = model[kind];
      const signature = JSON.stringify([localeKey, value]);
      if (signature === this.signatures.get(kind)) continue;
      this.signatures.set(kind, signature);
      if (this.cards[kind]) this.cards[kind].title.textContent = text[kind];
      if (kind === 'connections') {
        this.nodes.gameChip.dataset.state = value.game === 'connected' ? 'ready' : value.game === 'demo' ? 'demo' : 'idle';
        this.nodes.streamChip.dataset.state = value.stream === 'ready' ? 'ready' : value.stream === 'error' ? 'warning' : 'idle';
        this.nodes.gameLabel.textContent = text.game[value.game];
        this.nodes.streamLabel.textContent = text.stream[value.stream];
      }
      if (kind === 'session') {
        this.nodes.profileLabel.textContent = value.profile ? text.profiles[value.profileState] : '';
        this.nodes.profileLabel.hidden = !value.profile;
        this.nodes.profile.textContent = value.profile || text.noProfile;
        this.nodes.currentSong.textContent = value.currentSong;
        this.nodes.currentSong.hidden = !value.currentSong;
        const action = this.sessionCommand();
        this.nodes.sessionAction.textContent = action === 'gameEditor.togglePanel'
          ? (value.panelVisible ? text.closePanel : text.editInGame)
          : action === 'gameEditor.launchGame' ? text.launchGame : text.openEditor;
        this.nodes.sessionAction.disabled = this.pendingActions.has(this.nodes.sessionAction) || (action !== null && value.busy);
      }
      if (kind === 'recent') {
        this.nodes.recentFeedback.hidden = true;
        this.nodes.recentRows.replaceChildren(...(value.length ? value.map((item, index) => this.recentRow(item, index)) : [this.node('li', 'home-muted', text.emptyRecent)]));
      }
      if (kind === 'requests') {
        this.nodes.requestsRows.replaceChildren(...(value.rows.length ? value.rows.map(item => this.node('li', '', [item.title, item.artist].filter(Boolean).join(' — ') || '—')) : [this.node('li', 'home-muted', text.emptyRequests)]));
        this.nodes.requestsLink.textContent = text.viewRequests + (value.total > value.rows.length ? ' (' + value.total.toLocaleString(model.language) + ')' : '');
      }
      if (kind === 'downloads') {
        this.nodes.downloadsRows.replaceChildren(...(value.rows.length ? value.rows.map(item => this.downloadRow(item)) : [this.node('li', 'home-muted', text.emptyDownloads)]));
        this.nodes.downloadsLink.textContent = text.viewDownloads + (value.total > value.rows.length ? ' (' + value.total.toLocaleString(model.language) + ')' : '');
      }
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const [button, listener] of this.listeners) button.removeEventListener('click', listener);
    this.listeners = [];
  }
}
