'use strict';
const { randomBytes } = require('node:crypto');
const { mediaResponse } = require('./library-media.cjs');
const { parseColoredText, validateColoredTextSegments } = require('./dist/core/types/ColoredText.js');
const secret = () => randomBytes(32).toString('hex');
const metadataFields = ['title', 'artist', 'charter'];
function text(value) {
  if (typeof value !== 'string' || value.length > 512 || /[\u0000-\u001f\u007f]/.test(value)) return '';
  const plain = value.includes('<') ? parseColoredText(value).text : value;
  return plain.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
}
const validId = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

/** Main process only: scanned file plans never leave this service. The browser
 * receives capabilities for one active chart, never paths or the song index. */
function createSongVisuals({ library, onChange, now = () => performance.now(), respond = mediaResponse } = {}) {
  let desired = false, metadataOnly = false, includeColors = false;
  let key = '', selectionKey = secret(), generation = 0, mediaKey = null, plan = null, task = null;
  let state = 'disabled', song = null, phase = 'idle', clock = null, clockAt = 0, clockSignature = '', candidates = [], selected = null;
  let lyricClockAt = null, lyricsOffsetMs = 0;
  let lookupIndex = null, lookup = new Map(), decoderErrors = { background: false, video: false };
  let lyricsTimer = null;
  const readers = new Set();
  const index = () => library.matchingSnapshot();
  function ready(document = index()) {
    if (!desired || !document.rootKey) return false;
    const { status, lastScanAt } = library.status();
    return status === 'ready' || !!lastScanAt && (status === 'scanning' || status === 'cancelled');
  }
  function current() {
    if (!plan || phase !== 'playing' && phase !== 'paused') return false;
    const document = index();
    return plan.rootKey === document.rootKey && plan.revision === document.revision && ready(document);
  }
  function changed() { try { onChange?.(); } catch {} }
  function revoke() { clearTimeout(lyricsTimer); lyricsTimer = null; for (const reader of readers) reader.abort(); readers.clear(); mediaKey = null; plan = null; decoderErrors = { background: false, video: false }; }
  function clear(next) { generation++; revoke(); task = null; state = next; candidates = []; selected = null; selectionKey = secret(); }
  function matching(metadata) {
    const document = index();
    if (lookupIndex !== document) {
      lookup = new Map(); lookupIndex = document;
      for (const row of document.items) {
        const group = JSON.stringify([text(row.title), text(row.artist)]);
        if (!lookup.has(group)) lookup.set(group, []);
        lookup.get(group).push(row);
      }
    }
    const rows = lookup.get(JSON.stringify([text(metadata.title), text(metadata.artist)])) || [];
    const charter = text(metadata.charter);
    return charter ? rows.filter(row => text(row.charter) === charter) : rows;
  }
  async function resolve(id) {
    const options = { metadataOnly, includeColors };
    const ticket = ++generation, document = index(); revoke(); selected = id; state = 'loading'; changed();
    const operation = Promise.resolve().then(async () => {
      try {
        if (ticket !== generation) return;
        const result = await library.resolveVisualSong(id, options);
        if (ticket !== generation || document !== index() || !ready(document) || result.rootKey !== document.rootKey || result.revision !== document.revision) return;
        plan = result; mediaKey = secret(); state = 'ready'; scheduleLyricChange(); changed();
      } catch (error) {
        if (ticket === generation) { state = error?.code === 'LIBRARY_MEDIA_UNSUPPORTED' ? 'unsupported' : 'unavailable'; changed(); }
      } finally { if (task === operation) task = null; }
    });
    task = operation; return operation;
  }
  function update(input) {
    const active = input?.live === true && ['playing', 'paused'].includes(input.phase);
    phase = active ? input.phase : 'idle';
    song = active && text(input.song?.title) && text(input.song?.artist) ? { title: input.song.title, artist: input.song.artist, charter: input.song.charter || '' } : null;
    const c = input?.clock;
    // Legacy clocks omit speed. They still support progress widgets, but cannot
    // safely drive video: the song may be running at a non-default game speed.
    clock = active && c && Number.isFinite(c.positionSeconds) && c.positionSeconds >= -60 && c.positionSeconds <= 86400
      && Number.isFinite(c.durationSeconds) && c.durationSeconds >= 0 && c.durationSeconds <= 86400
      && c.positionSeconds <= c.durationSeconds + 5 && Number.isFinite(c.speed) && c.speed >= .01 && c.speed <= 10
      ? { positionSeconds: c.positionSeconds, durationSeconds: c.durationSeconds, speed: c.speed } : null;
    const signature = JSON.stringify([phase, clock, song]);
    const clockChanged = signature !== clockSignature;
    if (clockChanged) { clockAt = now(); clockSignature = signature; }
    // An absent timestamp supports legacy providers. An explicit null means the
    // source invalidated its sample and is waiting for a fresh game clock.
    const sampledAt = input?.clockSampledAt;
    const nextLyricClockAt = sampledAt === undefined ? clockAt : sampledAt;
    const lyricClockChanged = nextLyricClockAt !== lyricClockAt;
    lyricClockAt = nextLyricClockAt;
    const offset = input?.lyricsOffsetMs ?? 0;
    const offsetChanged = offset !== lyricsOffsetMs;
    lyricsOffsetMs = offset;
    const document = index();
    if (lookupIndex && lookupIndex !== document) { lookupIndex = null; lookup.clear(); }
    const available = ready(document);
    const next = JSON.stringify([desired, metadataOnly, includeColors, available, document.rootKey, document.revision, song ? metadataFields.map(field => text(song[field])) : null]);
    if (next === key) {
      if (clockChanged || lyricClockChanged || offsetChanged) scheduleLyricChange();
      return task;
    }
    key = next; clear(!desired ? 'disabled' : !available ? 'library' : !song ? 'waiting' : 'searching');
    if (!available || !song) { changed(); return null; }
    const matches = matching(song);
    candidates = matches.slice(0, 20).map(row => ({ id: row.id, title: row.title, artist: row.artist, charter: row.charter }));
    if (matches.length === 1 && text(song.charter)) return resolve(matches[0].id);
    state = matches.length ? 'ambiguous' : 'missing'; changed(); return null;
  }
  function setEnabled(enabled, options = {}) {
    if (typeof enabled !== 'boolean') throw Error('Invalid visual state');
    if (!enabled) { if (desired) { stop(); changed(); } return; }
    desired = true;
    metadataOnly = options.metadataOnly === true;
    includeColors = options.includeColors === true;
  }
  function select(value) {
    if (!ready() || !song || value?.selectionKey !== selectionKey || !validId(value.id) || !candidates.some(row => row.id === value.id)) throw Error('Le morceau ou la bibliothèque a changé.');
    return resolve(value.id);
  }
  function snapshot() {
    const available = current();
    return { state, selectionKey, candidates: candidates.map(row => ({ ...row })), selected,
      title: song?.title || null, hasBackground: !!(available && plan.background), hasVideo: !!(available && plan.video),
      hasLyrics: !!(available && plan.lyrics?.lines?.length), lyricsReason: available ? plan.lyrics?.reason || null : null,
      backgroundReason: available ? decoderErrors.background ? 'decoder' : plan.backgroundUnavailable : null, videoReason: available ? decoderErrors.video ? 'decoder' : plan.videoUnavailable : null, clockReady: !!clock && lyricClockAt !== null && (phase === 'paused' || now() - lyricClockAt <= 2500) };
  }
  function artworkKey() {
    return current() && plan.artwork ? mediaKey : null;
  }
  function metadataColors(nowPlaying) {
    if (!includeColors || !nowPlaying || !song || !current() || !plan.metadataColors
      || metadataFields.some(field => text(song[field]) !== text(nowPlaying[field]))) return undefined;
    const result = {};
    for (const field of metadataFields) {
      const value = plan.metadataColors[field], key = field + 'Segments', label = nowPlaying[field];
      if (!value || value.text !== label || validateColoredTextSegments(nowPlaying[key], label)) continue;
      const segments = validateColoredTextSegments(value.segments, label);
      if (segments) result[key] = segments;
    }
    return Object.keys(result).length ? result : undefined;
  }
  function browserSnapshot() {
    const available = !metadataOnly && current(), timed = available && clock && (phase === 'paused' || now() - clockAt <= 2500);
    return { generation: available ? mediaKey : null, background: available && !!plan.background && !decoderErrors.background,
      video: !!(timed && plan.video && !decoderErrors.video), phase: available ? phase : 'idle',
      clock: timed ? { ...clock, positionSeconds: clock.positionSeconds + (phase === 'playing' ? Math.max(0, now() - clockAt) / 1000 * clock.speed : 0) } : null,
      videoStartTimeMs: available && Number.isSafeInteger(plan.videoStartTimeMs) ? plan.videoStartTimeMs : 0 };
  }
  function lyricPosition() {
    if (!current() || !clock || lyricClockAt === null || !plan.lyrics?.lines?.length) return null;
    const elapsed = phase === 'playing' ? Math.max(0, now() - lyricClockAt) : 0;
    if (elapsed > 2500) return null;
    const position = clock.positionSeconds + (elapsed - lyricsOffsetMs) / 1000 * clock.speed;
    const lines = plan.lyrics.lines;
    let low = 0, high = lines.length - 1, found = -1;
    while (low <= high) { const middle = (low + high) >>> 1; if (lines[middle].startSeconds <= position) { found = middle; low = middle + 1; } else high = middle - 1; }
    const candidate = lines[found];
    const line = candidate && position < candidate.endSeconds ? candidate : null;
    const active = line?.parts?.findLastIndex(part => part.startSeconds <= position) ?? -1;
    return { position, elapsed, found, line, active, next: lines[found + 1] };
  }
  function scheduleLyricChange() {
    clearTimeout(lyricsTimer);
    lyricsTimer = null;
    if (phase !== 'playing') return;
    const cue = lyricPosition();
    if (!cue) return;
    const { position, elapsed, found, line, active, next } = cue;
    const boundary = line ? Math.min(line.endSeconds, line.parts?.[active + 1]?.startSeconds ?? Infinity) : next?.startSeconds;
    if (boundary === undefined || !line && (boundary - position) / clock.speed * 1000 > 2501 - elapsed) return;
    const delay = Math.min((boundary - position) / clock.speed * 1000, 2501 - elapsed);
    lyricsTimer = setTimeout(() => {
      const latest = lyricPosition();
      scheduleLyricChange();
      if (latest?.line !== line || latest?.found !== found || latest?.active !== active) changed();
    }, Math.max(1, Math.ceil(delay)));
    lyricsTimer.unref?.();
  }
  // Full lyric text stays in main. Only the phrase at the actual chart clock
  // and its immediate successor cross into either widget destination.
  function lyricsSnapshot() {
    const cue = lyricPosition();
    if (!cue?.line || typeof cue.line.text !== 'string' || !cue.line.text) return null;
    const { found, line, active, next } = cue;
    const result = { current: line.text, next: next?.text || null, phraseId: `${generation}:${found}` };
    if (line.segments) result.currentSegments = line.segments;
    if (next?.segments) result.nextSegments = next.segments;
    if (line.parts?.length) {
      result.currentParts = line.parts.map((part, index) => ({
        text: part.text,
        state: index < active ? 'sung' : index === active ? 'active' : 'pending'
      }));
    }
    return result;
  }
  function reportError(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 3
      || Object.keys(value).some(key => !['kind','generation','code'].includes(key)) || !['background','video'].includes(value.kind)
      || value.code !== 'decode' || !validId(value.generation) || value.generation !== mediaKey || !current() || !plan[value.kind]) return false;
    decoderErrors[value.kind] = true; changed(); return true;
  }
  async function serve(kind, capability, request) {
    if (!['artwork', 'background', 'video'].includes(kind) || !validId(capability) || capability !== mediaKey || !current() || !plan[kind]) return new Response(null, { status: 404 });
    if (readers.size >= 8) return new Response(null, { status: 503 });
    const ticket = generation, controller = new AbortController(); readers.add(controller);
    return respond(plan[kind], request, { signal: controller.signal,
      isAllowed: () => generation === ticket && capability === mediaKey && current(), onClose: () => readers.delete(controller) });
  }
  function stop() {
    desired = false; metadataOnly = false; includeColors = false; key = ''; song = null; clock = null; clockSignature = ''; phase = 'idle';
    lookupIndex = null; lookup.clear();
    clear('disabled');
  }
  return { update, setEnabled, select, snapshot, artworkKey, metadataColors, browserSnapshot, lyricsSnapshot, serve, reportError, stop };
}
module.exports = { createSongVisuals };
