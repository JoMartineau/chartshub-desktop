'use strict';
const http = require('node:http');
const fs = require('node:fs/promises');
const path = require('node:path');
const { timingSafeEqual } = require('node:crypto');
const { Readable } = require('node:stream');
const { WebSocket, WebSocketServer } = require('ws');
const { publicTelemetrySnapshot } = require('./clonehero-telemetry-view.cjs');
const { projectOutputSnapshot } = require('./input-viewer-output-state.cjs');
const { projectSessionFeed } = require('./session-widget-model.cjs');
const { localeAssetPath, contentType } = require('../desktop/locale-assets.cjs');
const { runtime: localeRuntime } = require('../desktop/language.cjs');
const { validateLyricParts } = require('./dist/core/types/Lyrics.js');
const { validateColoredTextSegments } = require('./dist/core/types/ColoredText.js');
const { SONG_TEXT_FIELDS } = require('./dist/core/types/NowPlaying.js');
const { isWidgetAnimationSpeed, isWidgetEntranceAnimation, normalizeWidgetLetterColors } = require('./dist/core/types/Widget.js');
const { TIKTOK_WIDGET_TYPES } = require('./tiktok-link.cjs');

const MAX_SNAPSHOT = 256 * 1024, MAX_COMBINED_CLIENTS = 8, MAX_WIDGET_CLIENTS = 16, MAX_BUFFERED = 1024 * 1024;
const MAX_INPUT_VIEWER_SNAPSHOT = 32 * 1024;
const INPUT_VIEWER_ASSETS = new Set(['/ui/input-viewer-output.js', '/ui/input-viewer-output.css', '/ui/input-viewer-model.js', '/ui/input-viewer-paint.js', '/ui/input-viewer-extra-styles.js', '/ui/input-viewer-trail-paint.js']);
const SESSION_FEED_ASSETS = new Set(['/ui/session-feed.js', '/ui/session-feed.css']);
const GAMEPLAY = ['idle', 'menu', 'loading', 'playing', 'paused', 'results'];
const TOKENS = ['primary', 'secondary', 'accent', 'text', 'mutedText', 'background', 'border', 'progress', 'glow', 'shadow'];
const PRESETS = ['chartshub', 'dark', 'light', 'neon', 'cyberpunk', 'retro', 'transparent', 'high-contrast'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const number = (value, fallback, min, max) => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const color = value => typeof value === 'string' && /^#[0-9a-f]{6}(?:[0-9a-f]{2})?$/i.test(value) ? value.toLowerCase() : undefined;
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9._-]{1,80}$/.test(value) ? value : null;
const isWidgetKind = kind => typeof kind === 'string' && Object.hasOwn(TIKTOK_WIDGET_TYPES, kind);
function widgetRoute(pathname, prefix) {
  if (!pathname?.startsWith(prefix)) return null;
  const kind = pathname.slice(prefix.length);
  return isWidgetKind(kind) ? kind : null;
}
function text(value) {
  if (typeof value !== 'string') return undefined;
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 512);
  return clean && !/^(?:undefined|null|n\/?a|unknown)$/i.test(clean) ? clean : undefined;
}
function lyricText(value) {
  if (typeof value !== 'string') return undefined;
  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 512) || undefined;
}
function gradient(value) {
  return object(value) && typeof value.enabled === 'boolean' && color(value.from) && color(value.to)
    ? { enabled: value.enabled, from: color(value.from), to: color(value.to), angle: number(value.angle, 90, 0, 360) } : undefined;
}
function style(value) {
  if (!object(value)) return {};
  const result = {};
  if (isWidgetEntranceAnimation(value.entranceAnimation)) result.entranceAnimation = value.entranceAnimation;
  if (typeof value.animationLoop === 'boolean') result.animationLoop = value.animationLoop;
  if (isWidgetAnimationSpeed(value.animationSpeed)) result.animationSpeed = value.animationSpeed;
  if (typeof value.useSourceColors === 'boolean') result.useSourceColors = value.useSourceColors;
  if (['theme', 'custom'].includes(value.colorMode)) result.colorMode = value.colorMode;
  for (const key of ['color', 'backgroundColor', 'borderColor']) if (color(value[key])) result[key] = color(value[key]);
  const letterColors = normalizeWidgetLetterColors(value.letterColors);
  if (letterColors) result.letterColors = letterColors;
  if (typeof value.fontSize === 'number') result.fontSize = number(value.fontSize, 20, 8, 200);
  if (typeof value.fontWeight === 'number') result.fontWeight = number(value.fontWeight, 500, 100, 900);
  if (object(value.glow) && typeof value.glow.enabled === 'boolean' && color(value.glow.color)) {
    result.glow = { enabled: value.glow.enabled, color: color(value.glow.color), blur: number(value.glow.blur, 0, 0, 40) };
  }
  const effect = gradient(value.gradient); if (effect) result.gradient = effect;
  return result;
}
function theme(value) {
  if (!object(value) || !PRESETS.includes(value.presetId) || !object(value.colors) || !object(value.effects)) return undefined;
  const colors = {};
  for (const token of TOKENS) { const clean = color(value.colors[token]); if (!clean) return undefined; colors[token] = clean; }
  const effect = gradient(value.effects.gradient);
  if (!effect || !object(value.effects.glow) || typeof value.effects.glow.enabled !== 'boolean') return undefined;
  return { presetId: value.presetId, colors, effects: { glow: { enabled: value.effects.glow.enabled, blur: number(value.effects.glow.blur, 0, 0, 40) }, gradient: effect } };
}
function widget(value) {
  if (!object(value) || !identifier(value.id) || !identifier(value.type)) return null;
  let config = {};
  if (value.type === 'gameplay.accuracy') {
    try { config = require('./dist/widgets/core/Gameplay/AccuracyConfig.js').validateAccuracyConfig(value.config ?? {}); } catch { return null; }
  }
  if (value.type === 'song.lyrics') {
    try { config = require('./dist/widgets/core/Gameplay/LyricsConfig.js').validateLyricsConfig(value.config ?? {}); } catch { return null; }
  }
  return {
    id: value.id, type: value.type, enabled: value.enabled === true,
    position: { x: number(value.position?.x, 0, 0, 8192), y: number(value.position?.y, 0, 0, 8192) },
    size: { width: number(value.size?.width, 200, 1, 8192), height: number(value.size?.height, 40, 1, 8192) },
    visibility: { game: value.visibility?.game === true, stream: value.visibility?.stream === true },
    ...(Array.isArray(value.gameplayVisibility) ? { gameplayVisibility: [...new Set(value.gameplayVisibility.filter(item => GAMEPLAY.includes(item)))] } : {}),
    style: style(value.style), config
  };
}
/** Explicit public projection: no private data; Accuracy exposes only its strict display choices. */
function publicState(input) {
  const source = object(input) ? input : {};
  const state = GAMEPLAY.includes(source.gameplay?.state) ? source.gameplay.state : 'idle';
  const isChartActive = source.gameplay?.isChartActive === true && (state === 'playing' || state === 'paused');
  let nowPlaying = null;
  if (isChartActive && object(source.nowPlaying)) {
    nowPlaying = {};
    for (const key of SONG_TEXT_FIELDS) {
      const clean = text(source.nowPlaying[key]);
      if (clean === undefined) continue;
      nowPlaying[key] = clean;
      const segments = validateColoredTextSegments(source.nowPlaying[key + 'Segments'], clean);
      if (segments) nowPlaying[key + 'Segments'] = segments;
    }
  }
  const ids = new Set();
  const instances = Array.isArray(source.widgets?.instances) ? source.widgets.instances.slice(0, 100).map(widget).filter(item => {
    if (!item || ids.has(item.id)) return false;
    ids.add(item.id); return true;
  }) : [];
  const suppliedLayout = new Map();
  if (Array.isArray(source.stream?.layout)) for (const item of source.stream.layout.slice(0, 100)) {
    if (object(item) && ids.has(item.id) && !suppliedLayout.has(item.id)) suppliedLayout.set(item.id, item);
  }
  const layout = instances.map(instance => {
    const item = suppliedLayout.get(instance.id) ?? { ...instance.position, ...instance.size };
    const width = number(item.width, 200, 24, 1280), height = number(item.height, 40, 16, 720);
    return { id: instance.id, x: number(item.x, 0, 0, 1280 - width), y: number(item.y, 0, 0, 720 - height), width, height };
  });
  const language = localeRuntime.canonicalize(source.language), resolvedTheme = theme(source.theme);
  const performance = publicTelemetrySnapshot(source.performance, source.performance?.language);
  const currentLyric = isChartActive ? lyricText(source.lyrics?.current) : undefined;
  const nextLyric = currentLyric ? lyricText(source.lyrics.next) : undefined;
  const phraseId = currentLyric && typeof source.lyrics.phraseId === 'string' && /^\d{1,16}:\d{1,6}$/.test(source.lyrics.phraseId)
    ? source.lyrics.phraseId : undefined;
  const currentParts = currentLyric ? validateLyricParts(source.lyrics?.currentParts, currentLyric) : undefined;
  const currentSegments = currentLyric ? validateColoredTextSegments(source.lyrics.currentSegments, currentLyric) : undefined;
  const nextSegments = nextLyric ? validateColoredTextSegments(source.lyrics.nextSegments, nextLyric) : undefined;
  return {
    gameplay: { state, isChartActive }, nowPlaying, serviceHealth: {}, widgets: { instances },
    ...(language ? { language } : {}),
    ...(isChartActive && typeof source.artworkKey === 'string' && /^[a-f0-9]{64}$/.test(source.artworkKey)
      && instances.some(item => item.type === 'song.artwork' && item.enabled)
      ? { artworkKey: source.artworkKey } : {}),
    lyrics: currentLyric ? {
      current: currentLyric,
      next: nextLyric || null,
      ...(phraseId ? { phraseId } : {}),
      ...(currentParts ? { currentParts } : {}),
      ...(currentSegments ? { currentSegments } : {}),
      ...(nextSegments ? { nextSegments } : {}),
    } : null,
    ...(resolvedTheme ? { theme: resolvedTheme } : {}),
    ...(performance ? { performance } : {}),
    stream: {
      port: Math.round(number(source.stream?.port, 38473, 1024, 65535)),
      canvas: {
        width: Math.round(number(source.stream?.canvas?.width, 1280, 320, 7680)),
        height: Math.round(number(source.stream?.canvas?.height, 720, 180, 4320)),
        fps: source.stream?.canvas?.fps === 30 ? 30 : 60
      }, layout
    }
  };
}

function standaloneState(projected, kind) {
  const { gameplay, language, theme, stream } = projected;
  const type = kind === 'lyrics' ? 'song.lyrics' : TIKTOK_WIDGET_TYPES[kind];
  const widget = projected.widgets.instances.find(instance => instance.type === type && instance.enabled);
  const visible = widget && (widget.gameplayVisibility ?? ['playing', 'paused']).includes(gameplay.state);
  const state = {
    gameplay, language, theme, lyrics: null, nowPlaying: null, serviceHealth: {},
    widgets: { instances: widget ? [{ ...widget, visibility: { game: false, stream: true } }] : [] },
    stream: { ...stream, layout: widget ? stream.layout.filter(item => item.id === widget.id) : [] }
  };
  if (!visible) return state;
  if (kind === 'lyrics' && projected.lyrics) {
    const { next, nextSegments, ...current } = projected.lyrics;
    state.lyrics = widget.config.showNextLine ? projected.lyrics : { ...current, next: null };
  } else if (kind === 'artwork' && projected.artworkKey) {
    state.artworkKey = projected.artworkKey;
  } else if (kind === 'accuracy' && projected.performance) {
    const { language, phase, connected, timing, capabilities } = projected.performance;
    if (connected && capabilities.hitTiming && timing.sampleCount > 0 && ['playing', 'paused', 'results'].includes(phase)) {
      state.performance = { language, phase, connected, timing, capabilities: { hitTiming: true } };
    }
  } else if (SONG_TEXT_FIELDS.includes(kind) && Object.hasOwn(projected.nowPlaying ?? {}, kind)) {
    const segments = kind + 'Segments';
    state.nowPlaying = { [kind]: projected.nowPlaying[kind], [segments]: projected.nowPlaying[segments] };
  }
  return state;
}

function createLocalOverlayServer({ root, token, onStatus, visuals, inputViewer, sessionFeeds } = {}) {
  if (typeof root !== 'string' || typeof token !== 'string' || !/^[0-9a-f]{64}$/i.test(token)) throw Error('Invalid local overlay configuration.');
  if (inputViewer !== undefined && (!object(inputViewer) || typeof inputViewer.snapshot !== 'function')) throw Error('Invalid input viewer provider.');
  if (sessionFeeds !== undefined && (!object(sessionFeeds) || typeof sessionFeeds.snapshot !== 'function')) throw Error('Invalid session feed provider.');
  const directory = path.resolve(root), secret = Buffer.from(token, 'hex'), accessToken = token.toLowerCase();
  let current = null, desired = false, generation = 0, chain = Promise.resolve(), startTask = null, stopTask = null;
  const emptyState = publicState(null), emptyMessage = JSON.stringify({ type: 'snapshot', state: emptyState });
  let lastError = '', lastNotified = '';
  const latestWidgets = new Map();
  let projected = emptyState, pendingState = null, latestCombined = null;
  const widgetUrl = kind => isWidgetKind(kind) && current && !current.closing
    ? `${origin(current)}/widget/${kind}?token=${accessToken}` : null;
  const status = () => ({ enabled: !!current && !current.closing, url: current && !current.closing ? `${origin(current)}/overlay?token=${accessToken}` : null, clients: current && !current.closing ? current.ws.clients.size : 0, error: lastError || null,
    lyricsUrl: current && !current.closing ? `${origin(current)}/lyrics?token=${accessToken}` : null,
    ...(visuals ? { backgroundUrl: current && !current.closing ? `${origin(current)}/background?token=${accessToken}` : null, videoUrl: current && !current.closing ? `${origin(current)}/video?token=${accessToken}` : null } : {}),
    ...(inputViewer ? { inputViewerUrl: current && !current.closing ? `${origin(current)}/input-viewer?token=${accessToken}` : null } : {}),
    ...(sessionFeeds ? { chatUrl: current && !current.closing ? `${origin(current)}/chat?token=${accessToken}` : null, activityUrl: current && !current.closing ? `${origin(current)}/activity?token=${accessToken}` : null } : {}) });
  function notify() {
    const snapshot = status(), signature = JSON.stringify(snapshot);
    if (signature === lastNotified) return;
    lastNotified = signature;
    try { onStatus?.(snapshot); } catch { /* Optional status reporting never owns server lifetime. */ }
  }
  function origin(context) { return `http://127.0.0.1:${context.server.address()?.port ?? context.port}`; }
  function validToken(url) {
    const values = url.searchParams.getAll('token');
    return values.length === 1 && /^[0-9a-f]{64}$/i.test(values[0]) && timingSafeEqual(secret, Buffer.from(values[0], 'hex'));
  }
  const validStandaloneUrl = (url, page = false) => validToken(url) && !url.hash
    && [...url.searchParams.keys()].every(key => key === 'token' || page && key === 'winName')
    && url.searchParams.getAll('winName').length <= 1;
  function requestUrl(context, request) {
    const expectedHost = `127.0.0.1:${context.server.address()?.port ?? context.port}`;
    if (request.headers.host !== expectedHost || request.rawHeaders.filter((_, index) => index % 2 === 0).filter(name => name.toLowerCase() === 'host').length !== 1) return null;
    if (request.headers.origin !== undefined && request.headers.origin !== `http://${expectedHost}`) return null;
    const raw = request.url ?? '';
    if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || raw.split('?')[0].includes('%')) return null;
    if (raw.split('?')[0].split('/').some(part => part === '.' || part === '..')) return null;
    try { const url = new URL(raw, `http://${expectedHost}`); return url.origin === `http://${expectedHost}` ? url : null; } catch { return null; }
  }
  function headers(context, visual = false, viewer = false, artwork = false) {
    return {
      'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': `default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ${visual || viewer ? '' : `ws://127.0.0.1:${context.server.address()?.port ?? context.port}`}; img-src ${visual || artwork ? "'self'" : "'none'"}; media-src ${visual ? "'self'" : "'none'"}; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`
    };
  }
  async function asset(urlPath) {
    const localeFile = localeAssetPath(path.dirname(directory), urlPath);
    if (localeFile) {
      try { return { bytes: await fs.readFile(localeFile), type: contentType(localeFile) }; } catch { return null; }
    }
    let relative;
    if (['/overlay', '/lyrics'].includes(urlPath) || widgetRoute(urlPath, '/widget/')) relative = 'ui/stream.html';
    else if (sessionFeeds && ['/chat', '/activity'].includes(urlPath)) relative = 'ui/session-feed.html';
    else if (sessionFeeds && SESSION_FEED_ASSETS.has(urlPath)) relative = urlPath.slice(1);
    else if (inputViewer && urlPath === '/input-viewer') relative = 'ui/input-viewer-output.html';
    else if (inputViewer && INPUT_VIEWER_ASSETS.has(urlPath)) relative = urlPath.slice(1);
    else if (visuals && ['/background', '/video'].includes(urlPath)) relative = 'ui/song-visuals.html';
    else if (visuals && ['/ui/song-visuals.js', '/ui/song-visuals.css', '/ui/song-visuals-sync.js'].includes(urlPath)) relative = urlPath.slice(1);
    else if (['/ui/stream.js', '/ui/stream.css', '/ui/locale-context.js', '/dist/localization/locale-pair.js'].includes(urlPath)) relative = urlPath.slice(1);
    else if (/^\/dist\/(?:widgets\/(?:engine|core)\/[a-zA-Z0-9_/-]+|themes\/[a-zA-Z0-9_-]+|overlay\/stream\/[a-zA-Z0-9_-]+|core\/types\/[a-zA-Z0-9_-]+|layout\/WidgetLayoutEngine|overlay\/game\/GameOverlay)\.js$/.test(urlPath)) relative = urlPath.slice(1);
    else return null;
    try {
      const base = await fs.realpath(directory), allowed = await fs.realpath(path.join(directory, relative.startsWith('ui/') ? 'ui' : 'dist'));
      const resolved = await fs.realpath(path.join(directory, relative));
      if (!allowed.startsWith(base + path.sep) || !resolved.startsWith(allowed + path.sep)) return null;
      const info = await fs.stat(resolved);
      if (!info.isFile() || info.size > 1024 * 1024) return null;
      return { bytes: await fs.readFile(resolved), type: relative.endsWith('.html') ? 'text/html; charset=utf-8' : relative.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8' };
    } catch { return null; }
  }
  async function handleRequest(context, request, response) {
    const url = requestUrl(context, request), visualRoute = !!url && (['/background', '/video', '/visual-state', '/visual-error'].includes(url.pathname) || url.pathname.startsWith('/visual-media/'));
    const widgetKind = widgetRoute(url?.pathname, '/widget/');
    const viewerRoute = !!url && ['/input-viewer', '/input-viewer-state'].includes(url.pathname), viewerAsset = !!url && INPUT_VIEWER_ASSETS.has(url.pathname);
    const sessionRoute = !!url && ['/chat', '/activity', '/session-state'].includes(url.pathname), sessionAsset = !!url && SESSION_FEED_ASSETS.has(url.pathname);
    const securityHeaders = headers(context, visualRoute, viewerRoute || viewerAsset || sessionRoute || sessionAsset, !!visuals && (url?.pathname === '/overlay' || widgetKind === 'artwork'));
    const finish = (code, message) => { if (!response.destroyed) { response.writeHead(code, { ...securityHeaders, 'Content-Type': 'text/plain; charset=utf-8' }); response.end(message); } };
    if (!url || context.closing) return finish(403, 'Forbidden');
    if (sessionRoute || sessionAsset) {
      const isState = url.pathname === '/session-state';
      const keys = [...url.searchParams.keys()];
      const extraKey = isState ? 'kind' : 'winName';
      if (!sessionFeeds || url.hash || (sessionAsset ? url.search !== '' : !validToken(url) || keys.some(key => key !== 'token' && key !== extraKey)
          || url.searchParams.getAll(extraKey).length > 1 || isState && !['chat', 'activity'].includes(url.searchParams.get('kind')))) return finish(403, 'Forbidden');
      if (request.headers.referer) { try { if (new URL(request.headers.referer).origin !== origin(context)) return finish(403, 'Forbidden'); } catch { return finish(403, 'Forbidden'); } }
      if (!['GET', 'HEAD'].includes(request.method)) return finish(405, 'Method not allowed');
      if (isState) {
        const kind = url.searchParams.get('kind'); let value;
        try { value = projectSessionFeed(kind, sessionFeeds.snapshot(kind)); } catch { value = projectSessionFeed(kind, null); }
        const bytes = JSON.stringify(value);
        response.writeHead(200, { ...securityHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(bytes) });
        response.end(request.method === 'HEAD' ? undefined : bytes); return;
      }
      const content = await asset(url.pathname);
      if (!content || context.closing) return finish(404, 'Not found');
      if (!response.destroyed) { response.writeHead(200, { ...securityHeaders, 'Content-Type': content.type, 'Content-Length': content.bytes.length }); response.end(request.method === 'HEAD' ? undefined : content.bytes); }
      return;
    }
    if (viewerRoute || viewerAsset) {
      const isPage = url.pathname === '/input-viewer';
      if (!inputViewer || url.hash || (viewerRoute ? !validToken(url) ||
        [...url.searchParams.keys()].some(key => key !== 'token' && !(isPage && key === 'winName')) ||
        url.searchParams.getAll('winName').length > 1 : url.search !== '')) return finish(403, 'Forbidden');
      if (request.headers.referer) { try { if (new URL(request.headers.referer).origin !== origin(context)) return finish(403, 'Forbidden'); } catch { return finish(403, 'Forbidden'); } }
      if (!['GET', 'HEAD'].includes(request.method)) return finish(405, 'Method not allowed');
      if (url.pathname === '/input-viewer-state') {
        const empty = '{"version":1,"revision":0,"phase":"stopped","config":null,"pressed":{}}';
        let bytes = empty;
        try {
          // The broker owns input reads and canonical configuration validation.
          // This boundary exports only its bounded display projection, never
          // bindings, source selection, devices, paths or controller metadata.
          const value = projectOutputSnapshot(inputViewer.snapshot());
          if (value) { const encoded = JSON.stringify(value); if (Buffer.byteLength(encoded) <= MAX_INPUT_VIEWER_SNAPSHOT) bytes = encoded; }
        } catch { /* A stopped/failed viewer must not affect other OBS sources. */ }
        response.writeHead(200, { ...securityHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(bytes) });
        response.end(request.method === 'HEAD' ? undefined : bytes); return;
      }
      const content = await asset(url.pathname);
      if (!content || context.closing) return finish(404, 'Not found');
      if (!response.destroyed) { response.writeHead(200, { ...securityHeaders, 'Content-Type': content.type, 'Content-Length': content.bytes.length }); response.end(request.method === 'HEAD' ? undefined : content.bytes); }
      return;
    }
    if (visualRoute) {
      if (!visuals || !validToken(url) || [...url.searchParams.keys()].some(key => key !== 'token')) return finish(403, 'Forbidden');
      if (request.headers.referer) { try { if (new URL(request.headers.referer).origin !== origin(context)) return finish(403, 'Forbidden'); } catch { return finish(403, 'Forbidden'); } }
      // This bounded diagnostic cannot select files, control the game or change
      // any settings. All media and snapshot routes remain read-only.
      if (url.pathname === '/visual-error') {
        if (request.method !== 'POST') return finish(405, 'Method not allowed');
        if (request.headers.origin !== origin(context) || request.headers['content-type'] !== 'application/json') return finish(403, 'Forbidden');
        let bytes = 0, body = '';
        for await (const chunk of request) { bytes += chunk.length; if (bytes > 256) return finish(413, 'Too large'); body += chunk.toString('utf8'); }
        let value; try { value = JSON.parse(body); } catch { return finish(400, 'Invalid report'); }
        if (!visuals.reportError(value)) return finish(400, 'Invalid report');
        response.writeHead(204, securityHeaders); response.end(); return;
      }
      if (!['GET', 'HEAD'].includes(request.method)) return finish(405, 'Method not allowed');
      if (url.pathname === '/visual-state') {
        const bytes = JSON.stringify(visuals.browserSnapshot());
        response.writeHead(200, { ...securityHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(bytes) });
        response.end(request.method === 'HEAD' ? undefined : bytes); return;
      }
      const media = /^\/visual-media\/(artwork|background|video)\/([a-f0-9]{64})$/.exec(url.pathname);
      if (media) {
        const controller = new AbortController(), abort = () => controller.abort(); response.once('close', abort);
        try {
          const result = await visuals.serve(media[1], media[2], new Request(url, { method: request.method, headers: request.headers.range ? { range: request.headers.range } : {}, signal: controller.signal }));
          if (response.destroyed || context.closing) { await result.body?.cancel(); return; }
          response.writeHead(result.status, { ...securityHeaders, ...Object.fromEntries(result.headers) });
          if (!result.body || request.method === 'HEAD') { response.end(); return; }
          const body = Readable.fromWeb(result.body); body.on('error', () => response.destroy()); body.pipe(response);
          response.once('close', () => body.destroy());
        } catch { if (!response.headersSent) finish(404, 'Not found'); else response.destroy(); }
        return;
      }
      if (!['/background', '/video'].includes(url.pathname)) return finish(404, 'Not found');
    }
    // TikTok LIVE Studio appends the name of its browser window. The page
    // only uses the token and builds a canonical socket address from it.
    if ((widgetKind || url.pathname === '/lyrics') && !validStandaloneUrl(url, true)) return finish(403, 'Forbidden');
    if (request.method !== 'GET' && !(widgetKind && request.method === 'HEAD')) return finish(405, 'Method not allowed');
    if (url.pathname === '/overlay' && !validToken(url)) return finish(403, 'Forbidden');
    const content = await asset(url.pathname);
    if (!content || context.closing) return finish(404, 'Not found');
    if (!response.destroyed) {
      response.writeHead(200, { ...securityHeaders, 'Content-Type': content.type, 'Content-Length': content.bytes.length });
      response.end(request.method === 'HEAD' ? undefined : content.bytes);
    }
  }
  function send(context, client, message) {
    if (context.closing || client.readyState !== WebSocket.OPEN) return;
    if (client.bufferedAmount > MAX_BUFFERED) { client.terminate(); return; }
    client.send(message, { binary: false, compress: false }, error => { if (error) client.terminate(); });
  }
  function safeProjection(state) {
    try { return publicState(state); } catch { return emptyState; }
  }
  function encodeSnapshot(state) {
    const message = JSON.stringify({ type: 'snapshot', state });
    return Buffer.byteLength(message) <= MAX_SNAPSHOT ? message : emptyMessage;
  }
  function snapshotFor(kind) {
    if (projected === null) {
      projected = safeProjection(pendingState);
      pendingState = null;
    }
    if (kind) {
      let message = latestWidgets.get(kind);
      if (!message) {
        message = encodeSnapshot(standaloneState(projected, kind));
        latestWidgets.set(kind, message);
      }
      return message;
    }
    if (latestCombined === null) {
      const artworkVisible = projected.widgets.instances.some(item => item.type === 'song.artwork' && item.enabled && item.visibility.stream);
      const scene = projected.artworkKey && !artworkVisible ? { ...projected, artworkKey: undefined } : projected;
      latestCombined = encodeSnapshot(scene);
    }
    return latestCombined;
  }
  function sendSnapshot(context, client) {
    const message = snapshotFor(client.widgetKind);
    if (client.lastSnapshot === message) return;
    client.lastSnapshot = message;
    send(context, client, message);
  }
  function createContext(port) {
    const context = { port, requestedPort: port, server: null, ws: new WebSocketServer({ noServer: true, maxPayload: 1024, perMessageDeflate: false, closeTimeout: 1000 }), sockets: new Set(), closing: false, heartbeat: null, flush: null, lastFlush: 0, closeTask: null };
    context.server = http.createServer({ maxHeaderSize: 8192, requestTimeout: 5000, headersTimeout: 5000, keepAliveTimeout: 1000 }, (request, response) => {
      void handleRequest(context, request, response).catch(() => { if (!response.destroyed) { response.writeHead(500); response.end('Request failed'); } });
    });
    context.server.on('connection', socket => { context.sockets.add(socket); socket.on('close', () => context.sockets.delete(socket)); });
    context.server.on('clientError', (_error, socket) => socket.destroy());
    context.server.on('upgrade', (request, socket, head) => {
      socket.on('error', () => {});
      const url = requestUrl(context, request);
      const widgetKind = url?.pathname === '/lyrics-events' ? 'lyrics' : widgetRoute(url?.pathname, '/widget-events/');
      const allowed = widgetKind ? validStandaloneUrl(url) : url?.pathname === '/events' && validToken(url);
      let clients = 0;
      for (const client of context.ws.clients) {
        if (Boolean(client.widgetKind) === Boolean(widgetKind)) clients++;
      }
      const full = clients >= (widgetKind ? MAX_WIDGET_CLIENTS : MAX_COMBINED_CLIENTS);
      const code = context.closing || request.method !== 'GET' || !allowed ? 403 : full ? 503 : 0;
      if (code) {
        socket.end(`HTTP/1.1 ${code} ${code === 503 ? 'Service Unavailable' : 'Forbidden'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`); return;
      }
      try { context.ws.handleUpgrade(request, socket, head, client => context.ws.emit('connection', client, widgetKind)); } catch { socket.destroy(); }
    });
    context.ws.on('error', () => { /* Socket errors are isolated from the host and other clients. */ });
    context.ws.on('connection', (client, widgetKind) => {
      client.widgetKind = widgetKind;
      client.alive = true;
      client.on('pong', () => { client.alive = true; });
      client.on('error', () => client.terminate());
      client.on('message', () => client.close(1008, 'Read-only overlay'));
      client.on('close', () => { if (!context.closing && current === context) notify(); });
      sendSnapshot(context, client); notify();
    });
    return context;
  }
  function closeContext(context) {
    if (context.closeTask) return context.closeTask;
    context.closing = true;
    clearInterval(context.heartbeat); clearTimeout(context.flush);
    context.heartbeat = null; context.flush = null;
    context.closeTask = new Promise(resolve => {
      for (const client of context.ws.clients) client.terminate();
      context.ws.close(() => {});
      context.server.close(() => resolve());
      // Includes HTTP keep-alive and upgraded sockets; stop cannot hang on clients.
      for (const socket of context.sockets) socket.destroy();
    });
    return context.closeTask;
  }
  function start(port) {
    if (!Number.isInteger(port) || port < 0 || port > 65535) return Promise.reject(Error('Invalid stream port.'));
    if (desired && startTask?.port === port && startTask.generation === generation) return startTask.promise;
    if (desired && current && !current.closing && (current.port === port || current.requestedPort === port) && !stopTask) return Promise.resolve(status());
    desired = true; const ticket = ++generation;
    const promise = chain.then(async () => {
      if (!desired || ticket !== generation) return status();
      if (current) { const previous = current; current = null; await closeContext(previous); }
      if (!desired || ticket !== generation) return status();
      const context = createContext(port);
      try {
        await new Promise((resolve, reject) => {
          const failed = error => { context.server.removeListener('listening', ready); reject(error); };
          const ready = () => { context.server.removeListener('error', failed); resolve(); };
          context.server.once('error', failed); context.server.once('listening', ready);
          context.server.listen(port, '127.0.0.1');
        });
        if (!desired || ticket !== generation) { await closeContext(context); return status(); }
        context.port = context.server.address().port;
        context.server.on('error', () => { if (current === context) { lastError = 'Le serveur Stream est indisponible.'; notify(); void stop(); } });
        current = context; lastError = '';
        context.heartbeat = setInterval(() => {
          for (const client of context.ws.clients) {
            if (!client.alive) { client.terminate(); continue; }
            client.alive = false; client.ping(); send(context, client, '{"type":"heartbeat"}');
          }
        }, 10000);
        context.heartbeat.unref(); notify(); return status();
      } catch {
        await closeContext(context);
        if (ticket === generation) { desired = false; lastError = 'Le serveur Stream ne peut pas démarrer. Vérifiez le port.'; notify(); }
        throw Error('Le serveur Stream ne peut pas démarrer. Vérifiez le port.');
      }
    });
    startTask = { port, generation: ticket, promise };
    chain = promise.then(() => {}, () => {});
    void promise.then(() => { if (startTask?.promise === promise) startTask = null; }, () => { if (startTask?.promise === promise) startTask = null; });
    return promise;
  }
  function stop() {
    if (!desired && stopTask) return stopTask;
    desired = false; ++generation;
    const promise = chain.then(async () => {
      const context = current; current = null;
      if (context) await closeContext(context);
      notify();
    });
    stopTask = promise; chain = promise.then(() => {}, () => {});
    void promise.then(() => { if (stopTask === promise) stopTask = null; }, () => { if (stopTask === promise) stopTask = null; });
    return promise;
  }
  function publishCurrent() {
    latestCombined = null;
    latestWidgets.clear();
    const context = current;
    if (!context || context.closing) return;
    let canBatch = false;
    for (const client of context.ws.clients) {
      if (client.widgetKind === 'lyrics') sendSnapshot(context, client);
      else canBatch = true;
    }
    if (!canBatch || context.flush) return;
    const fps = (projected ?? pendingState)?.stream?.canvas?.fps === 30 ? 30 : 60;
    context.flush = setTimeout(() => {
      context.flush = null;
      if (context.closing || current !== context) return;
      context.lastFlush = Date.now();
      for (const client of context.ws.clients) {
        if (client.widgetKind !== 'lyrics') sendSnapshot(context, client);
      }
    }, Math.max(0, 1000 / fps - (Date.now() - context.lastFlush)));
    context.flush.unref();
  }
  function publish(state) {
    pendingState = null;
    projected = safeProjection(state);
    publishCurrent();
  }
  function publishSnapshot(state) {
    // The host replaces state and nested settings on changes. Borrow its
    // immutable snapshot until a browser needs the bounded public projection.
    pendingState = state;
    projected = null;
    publishCurrent();
  }
  return { start, status, widgetUrl, publish, publishSnapshot, stop };
}

module.exports = { createLocalOverlayServer };
