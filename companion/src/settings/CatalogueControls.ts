import { localizedPair } from '../localization/locale-pair.js';
const catalogueProviders = { chartshub: 'ChartsHub', chorusencore: 'Chorus Encore', rhythmverse: 'RhythmVerse' } as const;
type CatalogueSource = keyof typeof catalogueProviders;
type CatalogueLayout = 'list' | 'compact' | 'grid';
const layoutStorage = 'chartshub:catalogue-layout-v1';
interface CatalogueItem {
  source?: CatalogueSource;
  favorite?: boolean;
  id: string; title: string; artist: string; charter: string; verified: boolean | null;
  album: string; year: string; genre: string; instruments: string[]; difficulties: string[];
  artworkUrl: string | null; viewUrl?: string; downloadable: boolean; canOpenPage?: boolean;
  installed?: { status: 'linked' | 'candidate' | 'none'; localIds: string[]; reason: string };
  matchKind?: string; reason?: string; ambiguous?: boolean;
}
interface CatalogueStatus {
  status: 'idle' | 'loading' | 'ready' | 'error'; error: string | null; warning: string | null;
  revision: number; availableCount: number; lastLoadedAt: string | null; demo: boolean;
}
interface Filters {
  source: 'all' | CatalogueSource;
  query: string; artist: string; charter: string; genre: string; year: string; instrument: string;
  difficulty: string; verified: 'all' | 'yes'; installed: 'all' | 'linked' | 'unlinked';
}
interface SearchResult {
  items: CatalogueItem[]; page: number; pageSize: number; total: number; hasMore: boolean;
  facets: { instruments: string[]; difficulties: string[] };
  external?: ExternalStatus;
  rhythmVerse?: ExternalStatus;
}
interface ExternalStatus { status: string; error?: string | null; retryAfterSeconds?: number | null; unsupported?: string[]; localFilters?: string[]; }
interface CandidateResult {
  local: { id: string; title: string; artist: string; charter: string }; contextId: string;
  items: CatalogueItem[]; linkedChartId: string | null; total: number;
}
interface Response { ok: boolean; result?: SearchResult | CandidateResult; error?: string; cancelled?: boolean; }
interface Options { root: HTMLElement; overview?: HTMLElement; command: (name: string, payload?: unknown) => Promise<unknown>; }
const emptyFilters = (): Filters => ({ source: 'all', query: '', artist: '', charter: '', genre: '', year: '', instrument: '', difficulty: '', verified: 'all', installed: 'all' });
const readable = (value: string, fallback = 'Non renseigné'): string => value?.trim() || fallback;
const locale = (): string => typeof document === 'undefined' ? 'fr-FR' : document.documentElement.lang || 'en-US';
const count = (value: number): string => Math.max(0, Math.trunc(value || 0)).toLocaleString(locale());
function catalogueSource(item: CatalogueItem): CatalogueSource {
  if (item.source === 'rhythmverse' || item.id.startsWith('rhythmverse:')) return 'rhythmverse';
  if (item.source === 'chorusencore' || item.id.startsWith('enchor:')) return 'chorusencore';
  return 'chartshub';
}
const tr = (fr: string, en: string, values?: Record<string, unknown>): string => localizedPair(locale(), fr, en, values);

/** Catalogue requests only follow an explicit search, comparison, paging or refresh action. */
export class CatalogueControls {
  private readonly abort = new AbortController();
  private status: CatalogueStatus | null = null;
  private external: ExternalStatus | null = null;
  private rhythmVerse: ExternalStatus | null = null;
  private snapshotSignature = '';
  private libraryRevision = -1;
  private resultRevision = -1;
  private resultCatalogueRevision = -1;
  private contextInvalidated = false;
  private items: CatalogueItem[] = [];
  private filters = emptyFilters();
  private page = 1;
  private total = 0;
  private hasMore = false;
  private context: CandidateResult | null = null;
  private localId: string | null = null;
  private requested = false;
  private loading = false;
  private changing = false;
  private error = false;
  private serial = 0;
  private disposed = false;
  private layout: CatalogueLayout = 'list';
  private overviewItems: CatalogueItem[] = [];
  private overviewLoading = false;
  private overviewFavorites = false;
  private overviewRequested = false;
  private overviewError = '';

  constructor(private readonly options: Options) {
    const signal = this.abort.signal;
    this.element('#catalogue-search-form').addEventListener('submit', event => {
      event.preventDefault(); if (this.changing) return;
      this.search();
    }, { signal });
    this.element('#catalogue-filters').addEventListener('keydown', event => {
      if ((event as KeyboardEvent).key === 'Enter' && event.target instanceof HTMLInputElement) {
        event.preventDefault(); this.element<HTMLFormElement>('#catalogue-search-form').requestSubmit();
      }
    }, { signal });
    this.element('#catalogue-clear').addEventListener('click', () => this.clear(), { signal });
    for (const event of ['input', 'change']) {
      options.root.addEventListener(event, () => this.renderClearControl(), { signal });
    }
    this.element('#catalogue-refresh').addEventListener('click', () => { void this.refresh(); }, { signal });
    this.element('#catalogue-leave-local').addEventListener('click', () => this.clear(), { signal });
    for (const selector of ['#catalogue-retry', '#catalogue-reload-results']) {
      this.element(selector).addEventListener('click', () => { void this.request(this.page); }, { signal });
    }
    this.element('#catalogue-prev').addEventListener('click', () => { if (this.page > 1) void this.request(this.page - 1); }, { signal });
    this.element('#catalogue-next').addEventListener('click', () => { if (this.hasMore) void this.request(this.page + 1); }, { signal });
    options.overview?.querySelector('#catalogue-home-load')?.addEventListener('click', () => { void this.loadOverview(); }, { signal });
    let storage: Storage | undefined;
    try { storage = this.options.root.ownerDocument.defaultView?.localStorage; const saved = storage?.getItem(layoutStorage); if (saved === 'list' || saved === 'compact' || saved === 'grid') this.layout = saved; } catch { /* Layout is an optional preference. */ }
    for (const button of Array.from(this.options.root.querySelectorAll<HTMLButtonElement>('[data-catalogue-layout]'))) {
      button.addEventListener('click', () => {
        const value = button.dataset.catalogueLayout;
        if (value !== 'list' && value !== 'compact' && value !== 'grid') return;
        this.layout = value;
        try { storage?.setItem(layoutStorage, value); } catch { /* Keep the current layout for this window. */ }
        this.renderLayout();
      }, { signal });
    }
    this.options.root.ownerDocument.defaultView?.addEventListener('chartshub:languagechange', () => { if (!this.disposed) { this.renderItems(); this.renderStatus(); } }, { signal });
    this.renderStatus();
  }

  searchFromOverview(query: string): void {
    this.element<HTMLInputElement>('#catalogue-query').value = query.trim().slice(0, 200);
    this.search();
  }

  async loadOverview(favorites = false): Promise<void> {
    if (!this.options.overview || !this.status || this.disposed || this.overviewLoading || this.changing) return;
    this.overviewLoading = true;
    this.overviewFavorites = favorites;
    this.overviewRequested = true;
    this.overviewError = '';
    this.overviewItems = [];
    this.feedback('', false, true);
    this.renderOverview();
    this.renderStatus();
    try {
      const payload = { ...emptyFilters(), source: 'chartshub', page: 1, externalSearch: false, favorites: favorites ? 'yes' : 'all' };
      const response = await this.options.command('catalogue.search', payload) as Response | undefined;
      if (this.disposed) return;
      if (!response?.ok || !Array.isArray(response.result?.items)) {
        this.overviewError = response?.error || tr('Aperçu indisponible. Réessayez.', 'Preview unavailable. Try again.');
      } else {
        this.overviewItems = response.result.items.filter(item => catalogueSource(item) === 'chartshub').slice(0, 5);
      }
    } catch {
      this.overviewError = tr('Aperçu indisponible. Réessayez.', 'Preview unavailable. Try again.');
    } finally {
      this.overviewLoading = false;
      if (!this.disposed) { this.renderOverview(); this.renderStatus(); }
    }
  }

  toggleOverviewFavorites(): void { void this.loadOverview(!this.overviewFavorites); }

  private search(): void {
    if (this.disposed || this.changing) return;
    this.filters = this.readFilters();
    this.localId = null;
    this.context = null;
    void this.request(1);
  }

  private renderLayout(): void {
    this.element('#catalogue-items').dataset.layout = this.layout;
    this.element('#catalogue-list-head').hidden = this.layout === 'grid' || !this.items.length;
    for (const button of Array.from(this.options.root.querySelectorAll<HTMLButtonElement>('[data-catalogue-layout]'))) {
      button.setAttribute('aria-pressed', String(button.dataset.catalogueLayout === this.layout));
    }
  }

  update(snapshot: { catalogue?: CatalogueStatus; library?: { revision: number } }): void {
    if (this.disposed) return;
    const signature = JSON.stringify([snapshot.catalogue, snapshot.library?.revision]);
    if (signature === this.snapshotSignature) return;
    this.snapshotSignature = signature;
    const previousDemo = this.status?.demo;
    const previousStale = this.stale;
    if (snapshot.catalogue?.status === 'loading' && this.resultRevision >= 0) this.contextInvalidated = true;
    if (snapshot.catalogue) this.status = snapshot.catalogue;
    if (snapshot.library) this.libraryRevision = snapshot.library.revision;
    if (previousDemo !== this.status?.demo || previousStale !== this.stale) this.renderItems();
    this.renderStatus();
  }

  showCandidates(localId: string): void {
    if (!localId || this.disposed || this.changing) return;
    this.localId = localId; this.context = null; this.page = 1;
    this.element<HTMLSelectElement>('#catalogue-source').value = 'chartshub';
    this.element('#catalogue-panel').scrollIntoView({ block: 'start', behavior: 'smooth' });
    void this.request(1, false);
  }

  searchForRequest(query: string): void {
    if (this.disposed || this.changing || typeof query !== 'string' || !query.trim() || query.length > 200) return;
    this.clear();
    this.filters.query = query.trim();
    this.element<HTMLInputElement>('#catalogue-query').value = this.filters.query;
    this.element('#catalogue-panel').scrollIntoView({ block: 'start', behavior: 'smooth' });
    void this.request(1, true);
  }

  dispose(): void { this.disposed = true; this.serial++; this.abort.abort(); }
  private get stale(): boolean {
    return this.requested && this.resultRevision >= 0 && (this.contextInvalidated || this.resultRevision !== this.libraryRevision || this.resultCatalogueRevision !== this.status?.revision);
  }
  private element<T extends HTMLElement = HTMLElement>(selector: string): T {
    const element = this.options.root.querySelector<T>(selector);
    if (!element) throw Error(`Missing catalogue control: ${selector}`);
    return element;
  }
  private feedback(message: string, error = false, overview = false): void {
    const element = this.element(overview ? '#catalogue-home-overview-feedback' : '#catalogue-feedback'); element.textContent = message; element.hidden = !message;
    element.classList.toggle('is-error', error);
  }
  private readFilters(): Filters {
    const filters = emptyFilters();
    const source = this.element<HTMLSelectElement>('#catalogue-source').value;
    if (source === 'chartshub' || source === 'chorusencore' || source === 'rhythmverse') filters.source = source;
    for (const key of ['query', 'artist', 'charter', 'genre', 'year', 'instrument', 'difficulty'] as const) filters[key] = this.element<HTMLInputElement>(`#catalogue-${key}`).value.trim();
    filters.verified = this.element<HTMLSelectElement>('#catalogue-verified').value === 'yes' ? 'yes' : 'all';
    const installed = this.element<HTMLSelectElement>('#catalogue-installed').value;
    filters.installed = installed === 'linked' || installed === 'unlinked' ? installed : 'all';
    return filters;
  }
  private clear(): void {
    if (this.changing) return;
    this.serial++; this.localId = null; this.context = null; this.requested = false;
    this.loading = false; this.error = false; this.items = []; this.external = null; this.rhythmVerse = null; this.total = 0; this.page = 1; this.hasMore = false;
    this.filters = emptyFilters(); this.resultRevision = -1; this.resultCatalogueRevision = -1; this.contextInvalidated = false;
    for (const [key, value] of Object.entries(this.filters)) this.element<HTMLInputElement>(`#catalogue-${key}`).value = value;
    this.feedback(''); this.renderItems(); this.renderStatus(); this.element('#catalogue-query').focus();
  }
  private renderClearControl(): void {
    const filters = this.readFilters();
    const defaults = emptyFilters();
    const hasFilters = (Object.keys(defaults) as Array<keyof Filters>).some(key => filters[key] !== defaults[key]);
    const hasQuery = Boolean(this.element<HTMLInputElement>('#catalogue-query').value);
    this.element('#catalogue-clear').hidden = !this.requested && !hasFilters && !hasQuery;
  }
  private async request(page: number, externalSearch = true): Promise<void> {
    if (this.disposed || !this.status || this.changing) return;
    const serial = ++this.serial, localId = this.localId, revision = this.libraryRevision;
    this.requested = true; this.loading = true; this.error = false; this.external = null; this.rhythmVerse = null; this.page = Math.max(1, page);
    this.feedback(''); this.renderStatus();
    try {
      const response = await this.options.command(localId ? 'catalogue.candidates' : 'catalogue.search', localId ? { localId } : { ...this.filters, page: this.page, externalSearch }) as Response | undefined;
      if (this.disposed || serial !== this.serial) return;
      if (!response?.ok || !response.result || !Array.isArray(response.result.items)) throw Error(response?.error || 'Le catalogue ne peut pas être chargé. Réessayez dans un instant.');
      const result = response.result;
      this.items = result.items; this.total = result.total; this.resultRevision = revision;
      this.resultCatalogueRevision = this.status.revision; this.contextInvalidated = false;
      if (localId) {
        this.context = result as CandidateResult; this.hasMore = false;
      } else {
        const search = result as SearchResult; this.context = null; this.page = search.page; this.hasMore = search.hasMore; this.external = search.external || null; this.rhythmVerse = search.rhythmVerse || null;
        if (this.options.overview && !this.overviewLoading && !this.overviewFavorites && search.items.length) {
          this.overviewItems = search.items.filter(item => catalogueSource(item) === 'chartshub').slice(0, 5);
          this.overviewError = '';
        }
        this.setFacet('#catalogue-instrument', search.facets?.instruments ?? [], 'Tous');
        this.setFacet('#catalogue-difficulty', search.facets?.difficulties ?? [], 'Toutes');
      }
    } catch (failure) {
      if (this.disposed || serial !== this.serial) return;
      this.error = true; this.items = []; this.total = 0; this.hasMore = false;
      this.feedback(failure instanceof Error ? failure.message : this.status?.error || 'Le catalogue ne peut pas être chargé. Réessayez dans un instant.', true);
    } finally {
      if (!this.disposed && serial === this.serial) { this.loading = false; this.renderItems(); this.renderStatus(); }
    }
  }
  private async refresh(): Promise<void> {
    if (this.loading || this.changing || !this.status) return;
    this.changing = true; this.contextInvalidated = true; this.feedback('Actualisation du catalogue…'); this.renderItems(); this.renderStatus();
    let success = false;
    try {
      const response = await this.options.command('catalogue.refresh', {}) as Response | undefined;
      if (this.disposed) return;
      if (!response?.ok) throw Error('Refresh unavailable');
      success = true;
    } catch { if (!this.disposed) this.feedback(this.status?.error || 'Le catalogue n’a pas pu être actualisé. Réessayez.', true); }
    finally { this.changing = false; if (!this.disposed) this.renderStatus(); }
    if (success && !this.disposed) {
      if (!this.requested) this.filters = this.readFilters();
      await this.request(this.page, false);
    }
  }
  private async action(action: 'open' | 'preview' | 'link' | 'unlink' | 'download' | 'favorite', item: CatalogueItem, overview: boolean): Promise<void> {
    if (this.changing || this.loading || this.disposed) return;
    const source = catalogueSource(item), provider = catalogueProviders[source];
    if (source !== 'chartshub' && (action === 'link' || action === 'unlink' || this.stale)) return;
    if (source === 'chorusencore' && !/^enchor:[a-f0-9]{32}$/.test(item.id)) return;
    if (source === 'rhythmverse' && (!/^rhythmverse:[a-z\d_-]{1,80}$/i.test(item.id) || action === 'open' && item.canOpenPage !== true)) return;
    if ((action === 'link' || action === 'unlink') && (!this.context || this.stale || this.status?.demo)) return;
    if (action === 'download' && (!item.downloadable || this.status?.demo)) return;
    if (action === 'favorite' && (!overview || source !== 'chartshub' || this.status?.demo)) return;
    const context = this.context;
    const itemAction = action === 'open' || action === 'preview' || action === 'download' || action === 'favorite';
    const payload = itemAction ? { chartId: item.id, ...(action === 'favorite' ? { favorite: !item.favorite } : {}) } : { localId: context!.local.id, contextId: context!.contextId, ...(action === 'link' ? { chartId: item.id } : {}) };
    const feedback = (message: string, error = false): void => this.feedback(message, error, overview);
    this.changing = true; feedback(''); this.renderStatus();
    let success = false;
    try {
      const response = await this.options.command(action === 'download' ? 'downloads.enqueue' : `catalogue.${action}`, payload) as Response | undefined;
      if (this.disposed) return;
      if (!response?.ok) {
        if (action === 'download' || action === 'preview' || action === 'favorite') {
          const unavailable = { download: 'Cette chart n’a pas pu être ajoutée à la file de téléchargements.', preview: tr('Aperçu indisponible.', 'Preview unavailable.'), favorite: tr('Le favori n’a pas été enregistré.', 'Could not save the favorite.') };
          feedback(response?.error || unavailable[action], true);
          return;
        }
        throw Error('Action unavailable');
      }
      if (action === 'download' && response.cancelled) { feedback('Aucun téléchargement ajouté.'); return; }
      if (action === 'favorite') {
        item.favorite = !item.favorite;
        if (this.overviewFavorites && !item.favorite) this.overviewItems = this.overviewItems.filter(chart => chart.id !== item.id);
        this.renderOverview();
        return;
      }
      success = true;
      feedback(action === 'preview' ? '' : action === 'download' ? (overview ? tr('Chart ajoutée à la file de téléchargements.', 'Chart added to the download queue.') : 'Cette chart figure dans la file de téléchargements ci-dessous.') : action === 'open' ? tr("La fiche {provider} a été ouverte dans votre navigateur.", "The {provider} page was opened in your browser.", { provider }) : action === 'link' ? 'Cette chart est maintenant liée à votre morceau local.' : 'Le lien a été retiré. Votre morceau local est conservé.');
    } catch { if (!this.disposed) feedback(action === 'favorite' ? tr('Le favori n’a pas été enregistré.', 'Could not save the favorite.') : action === 'preview' ? tr('Aperçu indisponible.', 'Preview unavailable.') : action === 'download' ? 'Cette chart n’a pas pu être ajoutée à la file de téléchargements.' : action === 'open' ? tr("La fiche {provider} n’a pas pu être ouverte.", "The {provider} page could not be opened.", { provider }) : 'Le lien n’a pas pu être modifié. Rechargez les résultats puis réessayez.', true); }
    finally { this.changing = false; if (!this.disposed) this.renderStatus(); }
    if (success && (action === 'link' || action === 'unlink') && !this.disposed) {
      await this.request(1);
      if (!this.error) this.feedback(action === 'link' ? 'Cette chart est maintenant liée à votre morceau local.' : 'Le lien a été retiré. Votre morceau local est conservé.');
    }
  }
  private setFacet(selector: string, values: string[], defaultLabel: string): void {
    const select = this.element<HTMLSelectElement>(selector), selected = select.value;
    const options = [...new Set(values.filter(value => typeof value === 'string' && value))];
    if (selected && !options.includes(selected)) options.push(selected);
    select.replaceChildren();
    const blank = this.options.root.ownerDocument.createElement('option'); blank.value = ''; blank.textContent = defaultLabel; select.append(blank);
    for (const value of options) { const option = this.options.root.ownerDocument.createElement('option'); option.value = value; option.textContent = value; select.append(option); }
    select.value = selected;
  }
  private renderItems(): void {
    this.renderCards(this.element('#catalogue-items'), this.items, false);
    this.renderLayout();
    this.renderOverview();
  }

  private renderOverview(): void {
    if (!this.options.overview) return;
    this.element('#catalogue-home-overview-title').textContent = this.overviewFavorites ? tr('Mes favoris', 'My favorites') : tr('Aperçu du catalogue', 'Catalogue preview');
    const favorites = this.element('#catalogue-home-favorites');
    favorites.textContent = this.overviewFavorites ? tr('Voir toutes les charts', 'View all charts') : tr('Mes favoris', 'My favorites');
    favorites.setAttribute('aria-pressed', String(this.overviewFavorites));
    this.element('#catalogue-home-overview-empty').hidden = this.overviewItems.length > 0;
    const status = this.element('#catalogue-home-overview-status');
    if (this.overviewLoading) status.textContent = tr('Chargement des charts…', 'Loading charts…');
    else if (this.overviewError) status.textContent = this.overviewError;
    else if (this.overviewRequested) status.textContent = this.overviewFavorites ? tr('Aucune chart dans tes favoris.', 'There are no charts in your favorites.') : tr('Aucune chart disponible.', 'No charts are available.');
    else status.textContent = tr('Afficher une sélection des charts disponibles sur ChartsHub.', 'Show a selection of charts available on ChartsHub.');
    this.renderCards(this.element('#catalogue-home-overview-items'), this.overviewItems, true);
  }

  private renderCards(container: HTMLElement, items: CatalogueItem[], overview: boolean): void {
    const document = this.options.root.ownerDocument;
    const active = document.activeElement as HTMLElement | null;
    const preservesFocus = !this.options.overview || !!active && container.contains(active);
    const focusAction = preservesFocus ? active?.dataset.catalogueAction : null;
    const chartAttribute = overview ? 'data-overview-chart-id' : 'data-catalogue-id';
    const focusCard = preservesFocus ? active?.closest<HTMLElement>(`[${chartAttribute}]`) : null;
    const focusId = focusCard ? (overview ? focusCard.dataset.overviewChartId : focusCard.dataset.catalogueId) : null;
    const nodes: HTMLElement[] = [];
    for (const item of items) {
      const kind = catalogueSource(item), external = kind !== 'chartshub';
      const card = document.createElement('article'); card.className = 'catalogue-item';
      if (overview) card.dataset.overviewChartId = item.id;
      else card.dataset.catalogueId = item.id;
      card.setAttribute('role', 'listitem');
      card.dataset.source = kind;
      const art = document.createElement('div'); art.className = 'catalogue-artwork'; art.setAttribute('aria-hidden', 'true');
      const placeholder = document.createElement('span'); placeholder.textContent = '♪'; art.append(placeholder);
      if (item.artworkUrl && /^chartshub-companion:\/\/app\/catalogue-artwork\/[a-f0-9]{64}$/.test(item.artworkUrl)) {
        const image = document.createElement('img'); image.alt = ''; image.loading = 'lazy'; image.decoding = 'async'; image.referrerPolicy = 'no-referrer';
        image.addEventListener('error', () => { image.hidden = true; image.removeAttribute('src'); }, { once: true });
        image.src = item.artworkUrl; art.append(image);
      }
      const body = document.createElement('div'); body.className = 'catalogue-item-body';
      const title = document.createElement('h3'); title.textContent = readable(item.title, 'Titre non renseigné');
      const artist = document.createElement('p'); artist.className = 'catalogue-item-artist'; artist.textContent = readable(item.artist, 'Artiste non renseigné');
      const creator = document.createElement('div'); creator.className = 'catalogue-item-creator';
      const name = document.createElement('span'); name.textContent = readable(item.charter); name.title = name.textContent; creator.append(name);
      const source = document.createElement('span'); source.className = 'catalogue-source-badge'; source.title = catalogueProviders[kind];
      source.dataset.source = kind;
      source.textContent = catalogueProviders[kind];
      if (!external && item.verified === true && !this.status?.demo) { const badge = document.createElement('span'); badge.className = 'catalogue-verified'; badge.dataset.catalogueVerified = 'true'; badge.textContent = 'Créateur vérifié'; creator.append(badge); }
      const details = document.createElement('p'); details.className = 'catalogue-item-details'; details.textContent = [item.album, item.year, item.genre].filter(Boolean).join(' · '); details.hidden = !details.textContent;
      const playable = document.createElement('p'); playable.className = 'catalogue-item-playable';
      playable.textContent = item.instruments?.join(', ') || '—'; playable.title = playable.textContent;
      const difficulties = document.createElement('div'); difficulties.className = 'neon-catalogue-difficulties';
      const knownDifficulties: Record<string, string> = { easy: 'E', medium: 'M', hard: 'H', expert: 'X' };
      for (const raw of item.difficulties ?? []) {
        const value = raw.toLowerCase(), label = knownDifficulties[value];
        const chip = document.createElement('span'); chip.textContent = label || raw; chip.title = raw; chip.setAttribute('aria-label', raw);
        if (label) chip.dataset.difficulty = value;
        difficulties.append(chip);
      }
      if (!difficulties.children.length) difficulties.textContent = '—';
      const relation = document.createElement('p'); relation.className = 'catalogue-relation';
      const linked = this.context ? this.context.linkedChartId === item.id : item.installed?.status === 'linked';
      const possible = !!this.context || item.installed?.status === 'candidate';
      relation.dataset.catalogueRelation = this.stale ? 'stale' : linked ? 'linked' : possible ? 'candidate' : 'none';
      relation.textContent = this.stale ? 'Liens à actualiser' : linked ? 'Liée à votre bibliothèque' : possible ? 'Correspondance possible' : 'Aucun lien confirmé';
      const reason = document.createElement('p'); reason.className = 'catalogue-match-reason'; reason.textContent = item.reason || item.installed?.reason || ''; reason.hidden = !reason.textContent || this.stale;
      title.title = title.textContent; artist.title = artist.textContent;
      body.append(title, artist, details); if (!external) body.append(relation, reason);
      const actions = document.createElement('div'); actions.className = 'catalogue-item-actions';
      const button = (action: 'open' | 'preview' | 'link' | 'unlink' | 'download' | 'favorite', label: string): void => {
        const node = document.createElement('button'); node.type = 'button'; node.className = `button ${action === 'link' || action === 'download' ? 'primary' : 'secondary'}`; node.textContent = label; node.dataset.catalogueAction = action;
        // Keep the hit target still when the pointer is near an action's edge.
        node.dataset.buttonMotion = 'off';
        node.dataset.external = String(external);
        if (action === 'preview' || action === 'download' || action === 'open' || action === 'favorite') {
          node.textContent = { preview: '▶', download: '↓', open: '↗', favorite: item.favorite ? '★' : '☆' }[action];
          node.title = label;
          node.setAttribute('aria-label', label);
        }
        if (action === 'favorite') node.setAttribute('aria-pressed', String(item.favorite === true));
        if (action === 'download') { node.dataset.downloadable = String(item.downloadable === true); node.title = item.downloadable ? 'Ajouter cette chart à la file de téléchargements' : 'Cette chart ne propose pas de téléchargement disponible.'; }
        node.addEventListener('click', () => { void this.action(action, item, overview); }, { signal: this.abort.signal }); actions.append(node);
      };
      if (overview) button('favorite', item.favorite ? tr('Retirer des favoris', 'Remove from favorites') : tr('Ajouter aux favoris', 'Add to favorites'));
      if (!external && this.options.root.dataset.cataloguePreview === 'enabled') button('preview', tr('Aperçu de la chart', 'Preview chart'));
      button('download', 'Ajouter à la file');
      if (kind === 'rhythmverse') {
        if (item.canOpenPage === true) button('open', tr('Ouvrir sur RhythmVerse', 'Open on RhythmVerse'));
      } else button('open', external ? tr('Ouvrir sur Chorus Encore', 'Open on Chorus Encore') : 'Ouvrir sur ChartsHub');
      if (!overview && !external && this.context) button(linked ? 'unlink' : 'link', linked ? 'Retirer le lien' : this.context.linkedChartId ? 'Remplacer le lien' : 'Lier cette chart');
      card.append(art, body, creator, playable, difficulties, source, actions); nodes.push(card);
    }
    container.replaceChildren(...nodes);
    if (focusAction && focusId) {
      const card = nodes.find(node => (overview ? node.dataset.overviewChartId : node.dataset.catalogueId) === focusId);
      card?.querySelector<HTMLButtonElement>(`[data-catalogue-action="${focusAction}"]`)?.focus({ preventScroll: true });
    }
  }
  private renderStatus(): void {
    const busy = this.loading || this.changing, available = !!this.status;
    if (this.options.overview) {
      const overviewBusy = busy || this.overviewLoading;
      this.element<HTMLButtonElement>('#catalogue-home-load').disabled = !available || overviewBusy;
      this.element<HTMLButtonElement>('#catalogue-home-favorites').disabled = !available || overviewBusy || this.status?.demo === true;
      this.options.overview.setAttribute('aria-busy', String(overviewBusy));
    }
    this.renderLayout();
    this.element('#catalogue-visible-count').textContent = this.requested && !busy && !this.error
      ? tr('{count} charts affichées', '{count} charts displayed', { count: count(this.items.length) }) : '';
    this.element('#catalogue-source-all').textContent = tr('Toutes les sources', 'All sources');
    this.element<HTMLSelectElement>('#catalogue-source').disabled = !!this.localId || this.changing;
    const provider = this.element('#catalogue-external-status'), external = this.external;
    let providerMessage = '';
    if (external && (this.filters.source === 'all' || this.filters.source === 'chorusencore') && !this.localId) {
      if (external.status === 'idle') providerMessage = tr('Chorus Encore : saisissez un titre, un artiste ou un créateur, puis lancez Rechercher.', 'Chorus Encore: enter a title, artist or charter, then choose Search.');
      else if (external.status === 'loading') providerMessage = tr('Recherche Chorus Encore en cours…', 'Searching Chorus Encore…');
      else if (external.status === 'disabled') providerMessage = tr('Chorus Encore est désactivé. Les résultats ChartsHub restent disponibles.', 'Chorus Encore is disabled. ChartsHub results remain available.');
      else if (external.status === 'suspended') providerMessage = tr('Chorus Encore est temporairement suspendu. Relancez la recherche plus tard.', 'Chorus Encore is temporarily suspended. Search again later.');
      else if (external.status === 'maintenance') providerMessage = tr('ChartsHub est en maintenance. Les résultats déjà chargés restent disponibles. Vous pouvez continuer à écrire et relancer la recherche dès la réouverture.', 'ChartsHub is under maintenance. Loaded results remain available. You can keep typing and search again as soon as the site reopens.');
      else if (external.status === 'cooldown') {
        const seconds = typeof external.retryAfterSeconds === 'number' && Number.isFinite(external.retryAfterSeconds) ? Math.max(1, Math.ceil(external.retryAfterSeconds)) : null;
        providerMessage = seconds ? tr("Chorus Encore : réessayez dans {seconds} s en cliquant sur Rechercher.", "Chorus Encore: wait {seconds} s, then choose Search again.", { seconds }) : tr('Chorus Encore demande de patienter. Relancez la recherche plus tard.', 'Chorus Encore needs more time. Search again later.');
      } else if (external.status === 'error') providerMessage = tr('Chorus Encore est indisponible. Relancez la recherche pour réessayer.', 'Chorus Encore is unavailable. Search again to retry.');
      else if (external.status === 'ready') providerMessage = tr('Résultats Chorus Encore · source externe.', 'Chorus Encore results · external source.');
      if (['error', 'suspended', 'disabled'].includes(external.status) && external.error) providerMessage += ' ' + external.error.slice(0, 512);
      const names: Record<string, string> = { favorites: tr('favoris', 'favorites'), verified: tr('créateur vérifié', 'verified charter'), installed: tr('association locale', 'local association'), instrument: tr('instrument', 'instrument'), difficulty: tr('difficulté', 'difficulty'), Vocals: tr('chant', 'vocals'), vocals: tr('chant', 'vocals') };
      if (external.unsupported?.length) providerMessage += ' ' + tr('Filtres non pris en charge par Chorus Encore : ', 'Filters not supported by Chorus Encore: ') + external.unsupported.slice(0, 10).map(key => names[key] || key.slice(0, 80)).join(', ') + '.';
      if (external.localFilters?.length) providerMessage += ' ' + tr('Les filtres supplémentaires s’appliquent aux résultats de la page Chorus Encore reçue.', 'Additional filters apply to the received Chorus Encore page.');
    }
    let rhythmVerseMessage = '';
    if (this.rhythmVerse && (this.filters.source === 'all' || this.filters.source === 'rhythmverse') && !this.localId) {
      if (this.rhythmVerse.status === 'loading') rhythmVerseMessage = tr('Recherche RhythmVerse en cours…', 'Searching RhythmVerse…');
      else if (this.rhythmVerse.status === 'error') rhythmVerseMessage = tr('RhythmVerse est indisponible. Relancez la recherche pour réessayer.', 'RhythmVerse is unavailable. Search again to retry.');
      else if (this.rhythmVerse.status === 'ready') rhythmVerseMessage = tr('Résultats RhythmVerse · source externe.', 'RhythmVerse results · external source.');
    }
    provider.textContent = [providerMessage, rhythmVerseMessage].filter(Boolean).join(' '); provider.hidden = !provider.textContent;
    this.element('#catalogue-results').setAttribute('aria-busy', String(busy));
    this.element('#catalogue-demo').hidden = !this.status?.demo;
    const loadedAt = this.status?.lastLoadedAt ? new Date(this.status.lastLoadedAt) : null;
    this.element('#catalogue-last-loaded').textContent = loadedAt && !Number.isNaN(loadedAt.getTime()) ? `Catalogue chargé le ${loadedAt.toLocaleString(locale(), { dateStyle: 'short', timeStyle: 'short' })}` : 'Le catalogue sera chargé à votre demande.';
    const warning = this.element('#catalogue-warning'); warning.textContent = this.status?.warning ?? ''; warning.hidden = !warning.textContent;
    this.element('#catalogue-status').textContent = this.loading || this.status?.status === 'loading' ? 'Chargement…' : this.status?.demo ? 'Démonstration' : this.status?.status === 'ready' ? tr("{count} charts ChartsHub chargées", "{count} ChartsHub charts loaded", { count: count(this.status.availableCount) }) : this.status?.status === 'error' ? 'Indisponible' : 'À la demande';
    this.element('#catalogue-local-context').hidden = !this.localId;
    this.element('#catalogue-local-title').textContent = this.context ? `${readable(this.context.local.title)} · ${readable(this.context.local.artist)}` : 'Chargement du morceau local…';
    this.element('#catalogue-local-description').textContent = this.context ? `Créateur local : ${readable(this.context.local.charter)}. Comparez les versions avant de confirmer une association.` : 'Recherche de versions à partir du titre et de l’artiste.';
    this.element('#catalogue-stale').hidden = !this.stale || this.loading;
    this.element('#catalogue-empty').hidden = this.items.length > 0;
    let title = tr('Explorez le catalogue', 'Explore the catalogue'), description = 'Lancez une recherche ou comparez un morceau de votre bibliothèque. Aucune recherche ne démarre automatiquement.';
    if (this.loading) { title = 'Chargement des charts…'; description = 'Le catalogue est chargé à votre demande.'; }
    else if (this.error) { title = 'Catalogue indisponible'; description = 'Vérifiez votre connexion puis réessayez.'; }
    else if (this.requested) { title = this.localId ? 'Aucune version proposée' : 'Aucune chart trouvée'; description = this.localId ? 'Aucune correspondance n’est proposée pour ce morceau local. Vous pouvez effectuer une recherche dans le catalogue.' : 'Essayez une autre recherche ou élargissez vos filtres.'; }
    this.element('#catalogue-empty-title').textContent = title; this.element('#catalogue-empty-description').textContent = description;
    this.element('#catalogue-retry').hidden = !this.error;
    this.element('#catalogue-page-status').textContent = busy ? 'Chargement des résultats…' : !this.requested ? 'Aucune recherche lancée' : this.error ? 'Résultats indisponibles' : this.localId ? `${count(this.items.length)} version${this.items.length > 1 ? 's' : ''} proposée${this.items.length > 1 ? 's' : ''}${this.total > this.items.length ? ` sur ${count(this.total)}` : ''}` : `${count(this.total)} résultat${this.total > 1 ? 's' : ''} · page ${count(this.page)}`;
    this.element<HTMLButtonElement>('#catalogue-search').disabled = !available || this.changing;
    for (const selector of ['#catalogue-refresh', '#catalogue-prev', '#catalogue-next', '#catalogue-retry', '#catalogue-reload-results']) this.element<HTMLButtonElement>(selector).disabled = !available || busy;
    this.element<HTMLButtonElement>('#catalogue-prev').disabled ||= !!this.localId || this.page <= 1;
    this.element<HTMLButtonElement>('#catalogue-next').disabled ||= !!this.localId || !this.hasMore;
    for (const selector of ['#catalogue-clear', '#catalogue-leave-local']) this.element<HTMLButtonElement>(selector).disabled = this.changing;
    this.renderClearControl();
    this.options.root.querySelectorAll<HTMLButtonElement>('[data-catalogue-action]').forEach(node => {
      const action = node.dataset.catalogueAction;
      node.disabled = busy || (node.dataset.external === 'true' && this.stale) || ((action === 'link' || action === 'unlink') && (this.stale || !!this.status?.demo)) || (action === 'download' && (node.dataset.downloadable !== 'true' || !!this.status?.demo)) || (action === 'favorite' && !!this.status?.demo);
    });
  }
}
