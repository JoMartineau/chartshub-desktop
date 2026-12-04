'use strict';
(() => {
  const api = window.chartsHubShell;
  const tabs = [...document.querySelectorAll('[data-tab]')];
  const panel = document.getElementById('content-state'), title = document.getElementById('state-title');
  const detail = document.getElementById('state-detail'), retry = document.getElementById('retry');
  let activeTab = 'catalogue', received = 0, language = 'en', latestState = null;
  const locale = globalThis.ChartshubDesktopLocale;
  const tr = (fr, en, values) => locale.pair(fr, en, values, language);
  function render(state) {
    if (!state || !['catalogue', 'companion'].includes(state.activeTab) || !state.tabs) return;
    activeTab = state.activeTab; latestState = state;
    const version = document.getElementById('build-version');
    if (version && typeof state.version === 'string' && /^\d+\.\d+\.\d+(?:[-.+][a-z0-9.-]+)?$/i.test(state.version)) {
      version.textContent = 'v' + state.version;
      version.hidden = false;
    }
    language = locale.set(state.language);
    const current = state.tabs[activeTab], name = activeTab === 'catalogue' ? tr('Catalogue', 'Catalogue') : tr('Tableau de bord', 'Dashboard');
    document.querySelector('.tabs').setAttribute('aria-label', tr('Sections de ChartsHub', 'ChartsHub sections'));
    retry.textContent = tr('Réessayer', 'Retry');
    for (const tab of tabs) {
      const selected = tab.dataset.tab === activeTab;
      tab.querySelector('span:not(.tab-spinner)').textContent = tab.dataset.tab === 'catalogue' ? tr('Catalogue', 'Catalogue') : tr('Tableau de bord', 'Dashboard');
      tab.hidden = tab.dataset.tab === 'companion' && !state.companionAvailable;
      tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1;
      tab.setAttribute('aria-busy', String(Boolean(state.tabs[tab.dataset.tab]?.loading)));
      tab.querySelector('.tab-spinner').hidden = !state.tabs[tab.dataset.tab]?.loading;
    }
    panel.setAttribute('aria-labelledby', activeTab + '-tab');
    panel.setAttribute('aria-busy', String(Boolean(current.loading)));
    panel.hidden = Boolean(current.ready && !current.error);
    panel.classList.toggle('failed', Boolean(current.error));
    title.textContent = current.error ? tr("{name} indisponible", "{name} unavailable", { name }) : tr('Chargement de la section {name}…', 'Loading {name}…', { name });
    detail.textContent = current.error || (activeTab === 'catalogue' ? tr('Votre espace ChartsHub s’ouvre ici.', 'Your ChartsHub space opens here.') : tr('Vos widgets, filtres et réglages seront prêts dans un instant.', 'Your widgets, filters and settings will be ready shortly.'));
    retry.hidden = !current.error;
    if (state.theme && ['dark', 'light'].includes(state.theme.mode) && /^#[a-f0-9]{6}$/i.test(state.theme.accent)) {
      document.documentElement.dataset.theme = state.theme.mode;
      document.documentElement.style.setProperty('--accent', state.theme.accent);
    }
    const palette = state.uiPalette;
    if (palette && ['dark', 'light'].includes(palette.mode) && ['season', 'custom'].includes(palette.paletteMode)) {
      const tokens = { accent: '--accent', secondary: '--secondary', background: '--page', surface: '--nav', surfaceAlt: '--title', text: '--text', muted: '--muted', border: '--line' };
      if (Object.keys(tokens).every(key => /^#[a-f0-9]{6}$/i.test(palette.colors?.[key]))) {
        for (const [key, token] of Object.entries(tokens)) document.documentElement.style.setProperty(token, palette.colors[key]);
        document.documentElement.style.setProperty('--accent-ink', window.ChartshubPaletteContrast.readableAccent(palette.colors.accent, palette.colors.surface, palette.colors.secondary));
        document.documentElement.dataset.paletteMode = palette.paletteMode;
      }
    }
    document.body.classList.toggle('mac', state.platform === 'darwin');
    document.documentElement.dataset.chEconomy = state.buttonMotion?.economy === true ? 'on' : 'off';
    if ([1, 3, 5].includes(state.buttonMotion?.hoverLift)) document.documentElement.style.setProperty('--ch-motion-hover-lift', `${state.buttonMotion.hoverLift}px`);
    else document.documentElement.style.removeProperty('--ch-motion-hover-lift');
    document.querySelector('.shortcut').hidden = !state.companionAvailable;
  }
  function failed() {
    panel.hidden = false; panel.classList.add('failed'); panel.setAttribute('aria-busy', 'false');
    title.textContent = tr('Navigation indisponible', 'Navigation unavailable'); detail.textContent = tr('Fermez puis rouvrez ChartsHub pour retrouver vos onglets.', 'Close and reopen ChartsHub to restore your tabs.'); retry.hidden = true;
  }
  function select(name) { api.selectTab(name).catch(failed); }
  for (let index = 0; index < tabs.length; index++) {
    const tab = tabs[index];
    tab.addEventListener('click', () => select(tab.dataset.tab));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const available = tabs.filter(item => !item.hidden);
      const forward = event.key === (locale.direction() === 'rtl' ? 'ArrowLeft' : 'ArrowRight');
      const next = event.key === 'Home' ? available[0] : event.key === 'End' ? available.at(-1) : available[(available.indexOf(tab) + (forward ? 1 : available.length - 1)) % available.length];
      next.focus(); select(next.dataset.tab);
    });
  }
  window.addEventListener('chartshub:locale-ready', () => render(latestState));
  retry.addEventListener('click', () => select(activeTab));
  const unsubscribe = api.onState(state => { received++; render(state); });
  api.getState().then(state => { if (received === 0) render(state); }).catch(failed);
  window.addEventListener('unload', unsubscribe, { once: true });
})();
