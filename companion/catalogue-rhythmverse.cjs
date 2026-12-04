'use strict';
const { canDownloadRhythmVerse } = require('../desktop/rhythmverse-download.cjs');
const { rhythmVerseArtworkUrl } = require('../desktop/rhythmverse-artwork.cjs');
const { normalizeMetadata } = require('./chart-matching.cjs');

const ID = /^rhythmverse:[a-z0-9_-]{1,80}$/i;
const PAGE_LIMIT = 250;
const RESULT_PAGE_SIZE = 20;
const instruments = { Guitare: 'Guitar', 'Guitare coop': 'Guitar Co-op', 'Guitare 6 touches': 'Guitar 6-fret', 'Guitare rythmique': 'Rhythm', Basse: 'Bass', 'Basse 6 touches': 'Bass 6-fret', Batterie: 'Drums', 'Batterie pro': 'Pro Drums', Clavier: 'Keys', Chant: 'Vocals', 'Guitare pro': 'Pro Guitar', 'Basse pro': 'Pro Bass', 'Clavier pro': 'Pro Keys' };
const levels = { Facile: 'Easy', Moyen: 'Medium', Difficile: 'Hard' };
const contains = (value, term) => !term || normalizeMetadata(value).includes(normalizeMetadata(term));
const abort = () => Object.assign(Error('La recherche a été remplacée.'), { name: 'AbortError' });

function pageUrl(item) {
  try {
    const url = new URL(item.pageUrl);
    if (url.origin === 'https://rhythmverse.co' && /^\/songfile\/[a-z0-9_-]{1,80}\/?$/i.test(url.pathname) && !url.username && !url.password && !url.search && !url.hash) return url.href;
  } catch { /* Fall back to the provider's canonical file route. */ }
  return `https://rhythmverse.co/songfile/${encodeURIComponent(item.id)}`;
}

function normalize(item, nativeArchiveSupport) {
  if (!item || typeof item.id !== 'string' || typeof item.title !== 'string' || typeof item.artist !== 'string') return null;
  const id = 'rhythmverse:' + item.id;
  if (!ID.test(id)) return null;
  const parts = Array.isArray(item.instruments) ? item.instruments : [];
  const name = part => Object.hasOwn(instruments, part.name) ? instruments[part.name] : part.name;
  const instrumentDifficulties = Object.fromEntries(parts.filter(part => typeof part?.name === 'string' && Array.isArray(part.available)).map(part => [name(part), part.available.map(level => Object.hasOwn(levels, level) ? levels[level] : level)]));
  const instrumentIntensities = Object.fromEntries(parts.filter(part => typeof part?.name === 'string' && Number.isSafeInteger(part.rank) && part.rank >= 0).map(part => [name(part), part.rank]));
  const downloadUrl = nativeArchiveSupport && canDownloadRhythmVerse(item.downloadUrl) ? item.downloadUrl : null;
  return {
    id, source: 'rhythmverse', title: item.title, artist: item.artist, charter: item.charter ?? '',
    album: item.album ?? '', genre: item.genre ?? '', year: item.year == null ? '' : String(item.year),
    duration: item.duration, game: ['Clone Hero'], verified: null, favorite: false,
    instruments: [...new Set([...Object.keys(instrumentDifficulties), ...Object.keys(instrumentIntensities)])],
    difficulties: [...new Set(Object.values(instrumentDifficulties).flat())], instrumentDifficulties, instrumentIntensities,
    coverUrl: rhythmVerseArtworkUrl(item.artworkUrl), downloadable: !!downloadUrl, downloadUrl,
    canOpenPage: true, pageUrl: pageUrl(item)
  };
}

function matches(item, filters) {
  if (!['artist', 'charter', 'genre'].every(key => contains(item[key], filters[key]))) return false;
  if (filters.year && normalizeMetadata(item.year) !== normalizeMetadata(filters.year)) return false;
  const instrument = item.instruments.find(value => normalizeMetadata(value) === normalizeMetadata(filters.instrument));
  if (filters.instrument && !instrument) return false;
  const available = instrument ? item.instrumentDifficulties[instrument] ?? [] : item.difficulties;
  return !filters.difficulty || available.some(level => normalizeMetadata(level) === normalizeMetadata(filters.difficulty));
}

function createRhythmVerseCatalogue({ client, nativeArchiveSupport }) {
  const scopes = new Map();
  const enabled = typeof client.rhythmVerseSearch === 'function';
  function cancel(scope, clear = false) {
    const current = scopes.get(scope);
    if (!current) return;
    current.generation++;
    current.controller?.abort(); current.controller = null; current.pending = null;
    if (clear) scopes.delete(scope);
  }
  function prepare(selected, scope) {
    const key = JSON.stringify(Object.fromEntries(Object.entries(selected).filter(([key]) => !['page', 'externalSearch'].includes(key))));
    if (scopes.get(scope)?.key !== key) {
      cancel(scope, true);
      scopes.set(scope, { key, generation: 0, records: new Map(), windows: new Map(), page: 0, total: 0, hasMore: false, status: 'idle', error: null, pending: null, controller: null });
    }
    const current = scopes.get(scope);
    return { current, generation: current.generation };
  }
  const isCurrent = ({ current, generation }, scope) => scopes.get(scope) === current && current.generation === generation;
  async function search(selected, token, scope, wanted) {
    const current = token.current;
    const snapshot = () => ({ records: [...current.records.values()], windows: current.windows, status: {
      enabled, status: enabled ? current.status : 'disabled', total: current.page && !current.hasMore ? current.records.size : current.total, hasMore: current.hasMore,
      error: current.error
    } });
    if (!enabled || !['all', 'rhythmverse'].includes(selected.source) || !selected.externalSearch || selected.verified !== 'all' || selected.favorites !== 'all' || selected.installed === 'linked') return snapshot();
    const query = (selected.query || selected.artist || selected.charter).trim();
    if (query.length === 1 || query.length > 120) {
      current.status = 'error'; current.error = 'Saisissez 2 à 120 caractères pour rechercher dans RhythmVerse.';
      return snapshot();
    }
    if (current.page && (current.records.size >= wanted || !current.hasMore)) return snapshot();
    if (!isCurrent(token, scope)) throw abort();
    if (!current.pending) {
      const controller = new AbortController(); current.controller = controller;
      current.status = 'loading'; current.error = null;
      current.pending = (async () => {
        try {
          const page = current.page + 1;
          const result = await client.rhythmVerseSearch(query, { page, signal: controller.signal });
          if (!isCurrent(token, scope)) throw abort();
          if (!Array.isArray(result?.items) || !Number.isSafeInteger(result.total) || result.total < 0 || typeof result.hasMore !== 'boolean') throw Error('Invalid RhythmVerse result');
          for (const item of result.items.slice(0, 24)) {
            const record = normalize(item, nativeArchiveSupport);
            if (record && matches(record, selected) && !current.records.has(record.id)) current.records.set(record.id, record);
          }
          current.page = page; current.total = result.total; current.hasMore = page < PAGE_LIMIT && result.hasMore;
          current.status = 'ready'; current.error = null;
        } catch (problem) {
          if (!isCurrent(token, scope)) throw abort();
          current.status = 'error'; current.error = 'RhythmVerse est indisponible. Réessayez dans un instant.';
        } finally {
          if (current.controller === controller) { current.controller = null; current.pending = null; }
        }
      })();
    }
    await current.pending;
    return snapshot();
  }
  function lookup(id) {
    for (const current of scopes.values()) if (current.records.has(id)) return current.records.get(id);
    return null;
  }
  function artworkUrls() { return [...scopes.values()].flatMap(current => [...current.records.values()].map(record => record.coverUrl).filter(Boolean)); }
  function stop() { for (const scope of scopes.keys()) cancel(scope, true); }
  return { enabled, prepare, isCurrent, search, lookup, artworkUrls, cancel, stop };
}

function combinedPage(pools, page, windows) {
  const existing = windows.get(page);
  if (existing) return existing;
  const prior = windows.get(page - 1);
  const firstSource = pools.findIndex(items => items.length > 0);
  const start = prior ? prior.end : pools.map((_, index) => index === firstSource ? (page - 1) * RESULT_PAGE_SIZE : 0);
  const end = [...start], rows = [];
  let turn = prior?.turn ?? 0;
  while (rows.length < RESULT_PAGE_SIZE) {
    let used = false;
    for (let step = 0; step < pools.length; step++) {
      const source = (turn + step) % pools.length;
      if (end[source] >= pools[source].length) continue;
      rows.push({ source, index: end[source]++ });
      turn = (source + 1) % pools.length;
      used = true; break;
    }
    if (!used) break;
  }
  const result = { rows, end, turn };
  windows.set(page, result);
  return result;
}

module.exports = { createRhythmVerseCatalogue, combinedPage, RHYTHMVERSE_ID: ID };
