import { localizedPair } from '../dist/localization/locale-pair.js';
// Same bounded name/color contract as ChartsHub chart-text.js. The profile
// accent color is intentionally unrelated to a chart's song.ini charter name.
export function catalogueItemSource(item) {
  const id = typeof item?.id === 'string' ? item.id : '';
  if (item?.source === 'rhythmverse' || id.startsWith('rhythmverse:')) return 'rhythmverse';
  if (item?.source === 'chorusencore' || id.startsWith('enchor:')) return 'chorusencore';
  return 'chartshub';
}
export const catalogueProviderNames = Object.freeze({ chartshub: 'ChartsHub', chorusencore: 'Chorus Encore', rhythmverse: 'RhythmVerse' });
export const isExternalCatalogueItem = item => catalogueItemSource(item) !== 'chartshub';
export const externalCatalogueId = item => catalogueItemSource(item) === 'rhythmverse' ? /^rhythmverse:[a-z\d_-]{1,80}$/i.test(item.id) : /^enchor:[a-f0-9]{32}$/.test(item.id);
export function rhythmVerseCatalogueStatus(status, source, locale) {
  if (!status || !['all', 'rhythmverse'].includes(source)) return '';
  if (status.status === 'loading') return localizedPair(locale, 'Recherche RhythmVerse en cours…', 'Searching RhythmVerse…');
  if (status.status === 'error') return localizedPair(locale, 'RhythmVerse est indisponible. Relancez la recherche pour réessayer.', 'RhythmVerse is unavailable. Search again to retry.');
  if (status.status === 'ready') return localizedPair(locale, 'Résultats RhythmVerse · source externe.', 'RhythmVerse results · external source.');
  return '';
}
export function externalCatalogueStatus(external, source, locale) {
  if (!external || !['all', 'chorusencore'].includes(source)) return '';
  const tr = (fr, en, values) => localizedPair(locale, fr, en, values);
  let message = '';
  if (external.status === 'idle') message = tr('Chorus Encore : saisissez un titre, un artiste ou un créateur, puis lancez Rechercher.', 'Chorus Encore: enter a title, artist or charter, then choose Search.');
  else if (external.status === 'loading') message = tr('Recherche Chorus Encore en cours…', 'Searching Chorus Encore…');
  else if (external.status === 'disabled') message = tr('Chorus Encore est désactivé. Les résultats ChartsHub restent disponibles.', 'Chorus Encore is disabled. ChartsHub results remain available.');
  else if (external.status === 'suspended') message = tr('Chorus Encore est temporairement suspendu. Relancez la recherche plus tard.', 'Chorus Encore is temporarily suspended. Search again later.');
  else if (external.status === 'maintenance') message = tr('ChartsHub est en maintenance. Les résultats déjà chargés restent disponibles. Vous pouvez continuer à écrire et relancer la recherche dès la réouverture.', 'ChartsHub is under maintenance. Loaded results remain available. You can keep typing and search again as soon as the site reopens.');
  else if (external.status === 'cooldown') {
    const seconds = Number.isFinite(external.retryAfterSeconds) ? Math.max(1, Math.ceil(external.retryAfterSeconds)) : null;
    message = seconds ? tr("Chorus Encore : réessayez dans {seconds} s en cliquant sur Rechercher.", "Chorus Encore: wait {seconds} s, then choose Search again.", { seconds }) : tr('Chorus Encore demande de patienter. Relancez la recherche plus tard.', 'Chorus Encore needs more time. Search again later.');
  } else if (external.status === 'error') message = tr('Chorus Encore est indisponible. Relancez la recherche pour réessayer.', 'Chorus Encore is unavailable. Search again to retry.');
  else if (external.status === 'ready') message = tr('Résultats Chorus Encore · source externe.', 'Chorus Encore results · external source.');
  if (['error', 'suspended', 'disabled'].includes(external.status) && typeof external.error === 'string' && external.error.trim()) message += ' ' + external.error.slice(0, 512);
  const names = { favorites: tr('favoris', 'favorites'), verified: tr('créateur vérifié', 'verified charter'), installed: tr('association locale', 'local association'), instrument: tr('instrument', 'instrument'), difficulty: tr('difficulté', 'difficulty'), Vocals: tr('chant', 'vocals'), vocals: tr('chant', 'vocals') };
  const unsupported = Array.isArray(external.unsupported) ? external.unsupported.filter(value => typeof value === 'string').slice(0, 10) : [];
  if (unsupported.length) message += ' ' + tr('Filtres non pris en charge par Chorus Encore : ', 'Filters not supported by Chorus Encore: ') + unsupported.map(key => names[key] || key.slice(0, 80)).join(', ') + '.';
  if (Array.isArray(external.localFilters) && external.localFilters.length) message += ' ' + tr('Les filtres supplémentaires s’appliquent aux résultats de la page Chorus Encore reçue.', 'Additional filters apply to the received Chorus Encore page.');
  return message;
}
export function safeCharterColor(value) {
  if (typeof value !== 'string' || value.length > 40) return undefined;
  const color = value.trim().replace(/^["']|["']$/g, '').toLowerCase();
  return /^(?:#[a-f0-9]{3}|#[a-f0-9]{4}|#[a-f0-9]{6}|#[a-f0-9]{8}|red|green|blue|yellow|white|black|orange|purple|violet|cyan|magenta|grey|gray|lime|pink|silver|gold|teal|navy|maroon|olive|aqua|fuchsia)$/.test(color) ? color : undefined;
}
export function charterSegments(text, input) {
  if (typeof text !== 'string' || text.length > 512 || !Array.isArray(input) || !input.length || input.length > 150) return undefined;
  if (!input.every(part => part && typeof part.text === 'string' && part.text.length <= 512 && !/[\u0000-\u001f\u007f]/.test(part.text)) || input.map(part => part.text).join('') !== text) return undefined;
  const segments = input.map(part => ({ text: part.text, ...(safeCharterColor(part.color) ? { color: safeCharterColor(part.color) } : {}) }));
  return segments.some(part => part.color) ? segments : undefined;
}
// Legacy/imported snapshots may still contain the original Unity color tags.
export function parseCharter(value) {
  const source = typeof value === 'string' ? value.slice(0, 4096) : '', segments = [], stack = [];
  let position = 0, length = 0;
  const add = value => {
    const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 150 - length); if (!text) return;
    length += text.length; const color = stack.at(-1), last = segments.at(-1);
    if (last && last.color === color) last.text += text; else segments.push({ text, ...(color ? { color } : {}) });
  };
  for (const match of source.matchAll(/<[^>]*>/g)) {
    add(source.slice(position, match.index)); position = match.index + match[0].length;
    const opening = match[0].match(/^<color\s*=\s*([^<>]+)>$/i);
    if (opening) stack.push(safeCharterColor(opening[1])); else if (/^<\/color\s*>$/i.test(match[0])) stack.pop();
  }
  add(source.slice(position));
  if (segments.length) { segments[0].text = segments[0].text.trimStart(); segments.at(-1).text = segments.at(-1).text.trimEnd(); }
  const parts = segments.filter(part => part.text), text = parts.map(part => part.text).join('');
  return { text, segments: charterSegments(text, parts) };
}
export const instrumentNames = Object.freeze({ Guitar: 'Guitare', Bass: 'Basse', Drums: 'Batterie', Vocals: 'Chant', Keys: 'Clavier', 'Guitar Co-op': 'Guitare coop', Rhythm: 'Guitare rythmique', 'Guitar 6-fret': 'Guitare 6 frettes', 'Guitar Co-op 6-fret': 'Guitare coop 6 frettes', 'Rhythm 6-fret': 'Rythmique 6 frettes', 'Bass 6-fret': 'Basse 6 frettes', 'Pro Drums': 'Batterie pro' });
export const difficultyNames = Object.freeze({ Easy: 'Facile', Medium: 'Moyen', Hard: 'Difficile', Expert: 'Expert' });
// Static paths from the main catalogue; no remote SVG/markup is accepted.
export const instrumentPaths = Object.freeze({ Guitar: 'M15 3l6 6m-5-5-6 6m2-1 3 3-2 2c1 4-2 7-5 7-4 0-7-3-5-7 1-2 3-3 5-2l2-2m6-5 3 3', Bass: 'M17 2l4 4m-3-3-8 9m3-2 2 2-3 3c1 3-1 6-4 6-4 0-6-3-5-6 1-3 3-4 6-3', Drums: 'M4 10c0-3 16-3 16 0s-16 3-16 0m0 0v8c0 3 16 3 16 0v-8M6 3l10 5M18 2l-5 6M7 12v8m10-8v8', Vocals: 'M9 4a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0V4m-3 6v1a6 6 0 0 0 12 0v-1m-6 7v5m-4 0h8', Keys: 'M3 4h18v16H3V4m6 0v16m6-16v16M7 4v8m6-8v8m6-8v8' });
