import { createDefaultRegistry } from '/dist/widgets/core/index.js';
import { WidgetRenderer } from '/dist/widgets/engine/WidgetRenderer.js';
import { StreamRenderer } from '/dist/overlay/stream/StreamRenderer.js';

const root = document.querySelector('#stream-overlay');
const token = new URL(location.href).searchParams.get('token');
const lyricsOnly = location.pathname === '/lyrics';
const widgetKind = /^\/widget\/([a-z-]+)$/.exec(location.pathname)?.[1];
const standaloneKind = lyricsOnly ? 'lyrics' : widgetKind;
const eventsPath = lyricsOnly ? '/lyrics-events' : widgetKind ? `/widget-events/${widgetKind}` : '/events';
if (standaloneKind) root.dataset.source = standaloneKind;
const renderer = new StreamRenderer(root, new WidgetRenderer(createDefaultRegistry(), undefined,
  key => `/visual-media/artwork/${key}?token=${encodeURIComponent(token)}`));
let socket = null, reconnect = null, delay = 1000, lastContact = 0, disposed = false;
let latestState = null;
const clear = () => { latestState = null; renderer.clear(); };

function render(state) {
  if (lyricsOnly) {
    const locale = globalThis.ChartshubDesktopLocale;
    const label = locale?.pair('Paroles synchronisées', 'Synchronized lyrics') ?? 'Paroles synchronisées';
    document.title = 'ChartsHub — ' + label;
    root.setAttribute('aria-label', label);
  }
  if (standaloneKind) {
    // The standalone source has its own placement in the streaming app.
    // Reframe its single widget without changing the saved Stream layout.
    const [item] = state.stream.layout;
    const [widget] = state.widgets.instances;
    if (item && widget) {
      const width = Math.min(StreamRenderer.width - 80, item.width);
      const lyricHeight = lyricsOnly ? Math.ceil((widget.style.fontSize ?? 20) * 1.25 * (widget.config.showNextLine ? 2 : 1)) : 0;
      const height = Math.min(StreamRenderer.height - 80, Math.max(item.height, lyricHeight));
      const layout = [{ ...item, x: (StreamRenderer.width - width) / 2, y: (StreamRenderer.height - height) / 2, width, height }];
      state = { ...state, stream: { ...state.stream, layout } };
    }
  }
  renderer.render(state);
}
window.addEventListener('chartshub:locale-ready', () => { if (latestState) render(latestState); });

function scheduleReconnect() {
  if (disposed || reconnect) return;
  reconnect = setTimeout(() => { reconnect = null; connect(); }, delay);
  delay = Math.min(delay * 2, 10000);
}
function connect() {
  if (disposed || !token || !/^[0-9a-f]{64}$/i.test(token)) { clear(); return; }
  clear();
  lastContact = Date.now();
  const connection = new WebSocket(`ws://${location.host}${eventsPath}?token=${encodeURIComponent(token)}`);
  socket = connection;
  connection.addEventListener('open', () => { if (socket === connection) lastContact = Date.now(); });
  connection.addEventListener('message', event => {
    if (disposed || socket !== connection || typeof event.data !== 'string' || event.data.length > 262144) return;
    try {
      const message = JSON.parse(event.data);
      if (message.type === 'heartbeat') { lastContact = Date.now(); return; }
      if (message.type !== 'snapshot' || !message.state || !Array.isArray(message.state.widgets?.instances)) return;
      globalThis.ChartshubDesktopLocale?.set(message.state.language);
      latestState = message.state; render(latestState);
      lastContact = Date.now(); delay = 1000;
    } catch { clear(); }
  });
  connection.addEventListener('close', () => {
    if (socket !== connection) return;
    socket = null; clear(); scheduleReconnect();
  });
  connection.addEventListener('error', () => {
    if (socket !== connection) return;
    clear(); connection.close();
  });
}
const watchdog = setInterval(() => {
  if (socket && lastContact && Date.now() - lastContact > 25000) {
    const expired = socket; socket = null; clear(); expired.close(); scheduleReconnect();
  }
}, 1000);
window.addEventListener('beforeunload', () => {
  disposed = true; clearTimeout(reconnect); clearInterval(watchdog);
  socket?.close(); socket = null; renderer.dispose();
}, { once: true });
connect();
