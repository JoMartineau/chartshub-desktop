'use strict';
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

// Appearance only. No CSS, URLs, paths, widget settings or arbitrary properties
// cross this boundary from the remote Catalogue into local Companion pages.
const COLOR_KEYS = Object.freeze(['accent', 'secondary', 'background', 'surface', 'surfaceAlt', 'text', 'muted', 'border', 'bloom']);
function validateUIPalette(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).length !== 3 || !Object.keys(value).every(key => ['mode', 'paletteMode', 'colors'].includes(key))
    || !['dark', 'light'].includes(value.mode) || !['season', 'custom'].includes(value.paletteMode)) return null;
  const colors = value.colors;
  if (!colors || typeof colors !== 'object' || Array.isArray(colors) || Object.keys(colors).length !== COLOR_KEYS.length
    || !COLOR_KEYS.every(key => Object.hasOwn(colors, key) && typeof colors[key] === 'string' && /^#[a-f\d]{6}$/i.test(colors[key]))) return null;
  return { mode: value.mode, paletteMode: value.paletteMode, colors: Object.fromEntries(COLOR_KEYS.map(key => [key, colors[key].toLowerCase()])) };
}
function createUIPalettePreferences(filename) {
  if (typeof filename !== 'string' || !path.isAbsolute(filename)) throw TypeError('Invalid palette cache path');
  const maxBytes = 1024;
  let saved = '', revision = 0, pending = Promise.resolve();
  async function load() {
    const readRevision = revision;
    let handle;
    try {
      const stat = await fs.lstat(filename);
      if (!stat.isFile() || stat.size > maxBytes) return null;
      handle = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      if (!(await handle.stat()).isFile()) return null;
      const bytes = Buffer.alloc(maxBytes + 1);
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
      if (bytesRead > maxBytes) return null;
      const value = JSON.parse(bytes.subarray(0, bytesRead).toString('utf8'));
      const palette = value?.version === 1 && Object.keys(value).length === 2 ? validateUIPalette(value.palette) : null;
      if (palette && readRevision === revision) saved = JSON.stringify(palette);
      return palette;
    } catch { return null; }
    finally { await handle?.close().catch(() => {}); }
  }
  function save(value) {
    const palette = validateUIPalette(value);
    if (!palette) return;
    const signature = JSON.stringify(palette);
    pending = pending.then(async () => {
      if (signature === saved) return;
      const temporary = filename + '.' + randomUUID() + '.tmp';
      try {
        await fs.mkdir(path.dirname(filename), { recursive: true });
        await fs.writeFile(temporary, JSON.stringify({ version: 1, palette }) + '\n', { flag: 'wx', mode: 0o600 });
        await fs.rename(temporary, filename);
        saved = signature;
        revision++;
      } finally { await fs.unlink(temporary).catch(() => {}); }
    }).catch(() => { /* A cache failure does not change the live palette. */ });
  }
  return { load, save, flush: () => pending };
}
function createUIPaletteIpc({ ipcMain, allowedSender, onPalette }) {
  const channel = 'chartshub:ui-palette';
  ipcMain.handle(channel, (event, value) => {
    if (!allowedSender(event)) return null;
    const palette = validateUIPalette(value);
    return palette ? onPalette(palette) : null;
  });
  return { dispose: () => ipcMain.removeHandler(channel) };
}
module.exports = { COLOR_KEYS, validateUIPalette, createUIPaletteIpc, createUIPalettePreferences };
