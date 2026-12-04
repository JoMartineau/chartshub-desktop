'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { createHash, randomUUID } = require('node:crypto');
const { gzipSync, gunzipSync } = require('node:zlib');

const MAX_FILE_BYTES = 64 * 1024 * 1024;
const MAX_PACK_BYTES = 384 * 1024 * 1024;
const HASH = /^[a-f0-9]{64}$/;
const FORMATS = Object.freeze({
  '.png': ['image', 'image/png'], '.jpg': ['image', 'image/jpeg'], '.jpeg': ['image', 'image/jpeg'], '.webp': ['image', 'image/webp'],
  '.wav': ['audio', 'audio/wav'], '.ogg': ['audio', 'audio/ogg'], '.mp3': ['audio', 'audio/mpeg'],
  '.ttf': ['font', 'font/ttf'], '.otf': ['font', 'font/otf'], '.woff2': ['font', 'font/woff2']
});
const digest = data => createHash('sha256').update(data).digest('hex');

function validBytes(bytes, extension) {
  const ascii = (offset, value) => bytes.subarray(offset, offset + value.length).toString('latin1') === value;
  if (extension === '.png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (['.jpg', '.jpeg'].includes(extension)) return bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (extension === '.webp') return ascii(0, 'RIFF') && ascii(8, 'WEBP');
  if (extension === '.wav') return ascii(0, 'RIFF') && ascii(8, 'WAVE');
  if (extension === '.ogg') return ascii(0, 'OggS');
  if (extension === '.mp3') return ascii(0, 'ID3') || bytes[0] === 255 && (bytes[1] & 224) === 224;
  if (extension === '.ttf') return bytes.subarray(0, 4).equals(Buffer.from([0, 1, 0, 0])) || ascii(0, 'true');
  if (extension === '.otf') return ascii(0, 'OTTO');
  if (extension === '.woff2') return ascii(0, 'wOF2');
  return false;
}

async function readBounded(filename, limit) {
  const stat = await fs.lstat(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0 || stat.size > limit) throw Error('GAME_EDITOR_ASSET_FILE');
  const handle = await fs.open(filename, 'r');
  try {
    const bytes = Buffer.alloc(Number(stat.size) + 1);
    let length = 0;
    while (length < bytes.length) {
      const result = await handle.read(bytes, length, bytes.length - length, length);
      if (!result.bytesRead) break;
      length += result.bytesRead;
    }
    const after = await handle.stat();
    if (length !== stat.size || after.size !== stat.size || after.mtimeMs !== stat.mtimeMs) throw Error('GAME_EDITOR_ASSET_CHANGED');
    return bytes.subarray(0, length);
  } finally { await handle.close(); }
}

function createGameEditorAssets({ dataDirectory, getAssets = () => [] }) {
  const directory = path.join(dataDirectory, 'game-editor-assets');
  async function ensureDirectory() {
    await fs.mkdir(directory, { recursive: true });
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || (await fs.realpath(directory)).toLowerCase() !== path.resolve(directory).toLowerCase()) throw Error('GAME_EDITOR_ASSET_DIRECTORY');
  }
  async function save(record, bytes) {
    if (!HASH.test(record?.id) || !FORMATS[record.extension] || FORMATS[record.extension][0] !== record.kind
      || record.size !== bytes.length || record.size > MAX_FILE_BYTES || record.id !== digest(bytes)
      || !validBytes(bytes, record.extension)) throw Error('GAME_EDITOR_ASSET_INVALID');
    await ensureDirectory();
    const filename = path.join(directory, record.id + record.extension);
    try {
      const existing = await readBounded(filename, MAX_FILE_BYTES);
      if (digest(existing) !== record.id) throw Error('GAME_EDITOR_ASSET_CHANGED');
      return record;
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    const temporary = path.join(directory, '.' + randomUUID() + '.tmp');
    try {
      await fs.writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
      await fs.rename(temporary, filename);
    } finally { await fs.unlink(temporary).catch(() => {}); }
    return record;
  }
  async function importFile(filename, kind) {
    const extension = path.extname(filename).toLowerCase();
    if (!FORMATS[extension] || FORMATS[extension][0] !== kind) throw Error('GAME_EDITOR_ASSET_TYPE');
    const bytes = await readBounded(filename, MAX_FILE_BYTES);
    const record = { id: digest(bytes), name: path.basename(filename).normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 60),
      kind, size: bytes.length, extension };
    return save(record, bytes);
  }
  async function checkedAsset(id, records = getAssets()) {
    if (!HASH.test(id)) throw Error('GAME_EDITOR_ASSET_ID');
    const record = records.find(item => item.id === id);
    if (!record || !FORMATS[record.extension]) throw Error('GAME_EDITOR_ASSET_MISSING');
    const filename = path.join(directory, id + record.extension);
    const bytes = await readBounded(filename, MAX_FILE_BYTES);
    if (bytes.length !== record.size || digest(bytes) !== id || !validBytes(bytes, record.extension)) throw Error('GAME_EDITOR_ASSET_CHANGED');
    return { record, filename, bytes };
  }
  async function resolve(theme) {
    const ids = new Set();
    for (const element of Object.values(theme.elements || {})) {
      if (element.assetId) ids.add(element.assetId);
      if (element.fontAssetId) ids.add(element.fontAssetId);
    }
    for (const key of ['hit', 'miss', 'starPower']) if (theme.sounds?.[key]) ids.add(theme.sounds[key]);
    const result = {};
    for (const id of ids) result[id] = (await checkedAsset(id)).filename;
    return result;
  }
  async function serve(id, request) {
    if (request.method !== 'GET') return new Response(null, { status: 405 });
    try {
      const { bytes, record } = await checkedAsset(id);
      return new Response(bytes, { headers: { 'Content-Type': FORMATS[record.extension][1], 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin' } });
    } catch { return new Response(null, { status: 404 }); }
  }
  async function encodePack(document) {
    const files = [];
    for (const record of document.assets) {
      const asset = await checkedAsset(record.id, document.assets);
      files.push({ id: record.id, data: asset.bytes.toString('base64') });
    }
    const bytes = Buffer.from(JSON.stringify({ format: 'chartshub-game-theme-pack', version: 1, document, files }));
    if (bytes.length > MAX_PACK_BYTES) throw Error('GAME_EDITOR_PACK_SIZE');
    return gzipSync(bytes);
  }
  async function decodePack(filename, validateDocument) {
    const bytes = await readBounded(filename, MAX_PACK_BYTES);
    const text = bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes, { maxOutputLength: MAX_PACK_BYTES }) : bytes;
    const parsed = JSON.parse(text.toString('utf8'));
    if (parsed.format !== 'chartshub-game-theme-pack') {
      const document = validateDocument(parsed);
      for (const record of document.assets) await checkedAsset(record.id, document.assets);
      return { document, assets: document.assets };
    }
    if (parsed.version !== 1 || !Array.isArray(parsed.files) || parsed.files.length > 64) throw Error('GAME_EDITOR_PACK_INVALID');
    const document = validateDocument(parsed.document);
    if (parsed.files.length !== document.assets.length) throw Error('GAME_EDITOR_PACK_ASSETS');
    const records = new Map(document.assets.map(record => [record.id, record]));
    const seen = new Set();
    const decoded = parsed.files.map(file => {
      const record = records.get(file?.id);
      if (!record || seen.has(file.id) || typeof file.data !== 'string' || !/^[a-z0-9+/]*={0,2}$/i.test(file.data)
        || file.data.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) throw Error('GAME_EDITOR_PACK_ASSETS');
      seen.add(file.id);
      const data = Buffer.from(file.data, 'base64');
      if (data.length !== record.size || digest(data) !== record.id || !validBytes(data, record.extension)) throw Error('GAME_EDITOR_PACK_ASSETS');
      return { record, data };
    });
    for (const { record, data } of decoded) await save(record, data);
    return { document, assets: document.assets };
  }
  return { importFile, resolve, serve, encodePack, decodePack, checkedAsset };
}

module.exports = { createGameEditorAssets, validBytes, readBounded };
