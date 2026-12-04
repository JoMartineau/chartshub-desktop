'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { canDownloadRhythmVerse } = require('./rhythmverse-download.cjs');
const { stageRhythmVerseChart, removeOwnedDirectory } = require('./rhythmverse-install.cjs');

// Keep the limits and filename set aligned with the hosted chart preview reader.
const MAX_BYTES = 128_000_000;
const MAX_FILES = 24;
const NOTES = /^notes\.(?:mid|chart)$/i;
const AUDIO = /^(?:song|guitar|bass|rhythm|keys|vocals(?:_\d+)?|drums(?:_\d+)?|song_\d+)\.(?:ogg|mp3|wav|opus)$/i;

const errorMessage = {
  RV_PREVIEW_UNAVAILABLE: 'Aperçu indisponible pour cette chart RhythmVerse. Vérifiez le lien de téléchargement.',
  RV_PREVIEW_NO_NOTES: 'Aucun fichier de notes compatible trouvé pour cette chart RhythmVerse.',
  RV_PREVIEW_TOO_LARGE: 'Cette chart RhythmVerse est trop volumineuse pour un aperçu.',
  RV_PREVIEW_TIMEOUT: 'Le chargement de l’aperçu RhythmVerse a expiré. Réessayez.',
};

function previewError(code) {
  if (!Object.hasOwn(errorMessage, code)) code = 'RV_PREVIEW_UNAVAILABLE';
  return Object.assign(Error(errorMessage[code]), { code });
}

function fileByteLimit(name) {
  if (/^song\.ini$/i.test(name)) return 128 * 1024;
  if (NOTES.test(name)) return 8 * 1024 * 1024;
  return AUDIO.test(name) ? MAX_BYTES : 0;
}

function plainFile(info) {
  return info.isFile() && !info.isSymbolicLink() && info.nlink === 1n;
}

async function readFile({ filename, info }, signal) {
  const file = await fs.open(filename, 'r');
  try {
    const current = await file.stat({ bigint: true });
    if (!plainFile(current) || current.dev !== info.dev || current.ino !== info.ino || current.size !== info.size) {
      throw previewError('RV_PREVIEW_UNAVAILABLE');
    }
    const data = new Uint8Array(Number(info.size));
    let offset = 0;
    while (offset < data.length) {
      signal.throwIfAborted();
      const { bytesRead } = await file.read(data, offset, Math.min(1024 * 1024, data.length - offset), offset);
      if (!bytesRead) throw previewError('RV_PREVIEW_UNAVAILABLE');
      offset += bytesRead;
    }
    return data;
  } finally {
    await file.close();
  }
}

async function readRhythmVersePreview({ record, signal, temporaryRoot = os.tmpdir(), download, extract, downloadFolder }) {
  if (!canDownloadRhythmVerse(record?.downloadUrl)) throw previewError('RV_PREVIEW_UNAVAILABLE');
  signal.throwIfAborted();
  const timeout = AbortSignal.timeout(120_000);
  const requestSignal = AbortSignal.any([signal, timeout]);
  const root = await fs.realpath(temporaryRoot);
  const staging = await fs.mkdtemp(path.join(root, 'chartshub-rhythmverse-preview-'));
  const identity = await fs.lstat(staging, { bigint: true });
  try {
    const folder = await stageRhythmVerseChart({ record, staging, signal: requestSignal, includeVideo: false,
      previewFileLimit: fileByteLimit, maxPreviewBytes: MAX_BYTES, download, extract, downloadFolder });
    const selected = new Map();
    let total = 0n;
    for (const name of await fs.readdir(folder)) {
      requestSignal.throwIfAborted();
      const limit = fileByteLimit(name);
      if (!limit) continue;
      const fileName = name.toLowerCase(), filename = path.join(folder, name);
      const info = await fs.lstat(filename, { bigint: true });
      if (!plainFile(info) || selected.has(fileName)) throw previewError('RV_PREVIEW_UNAVAILABLE');
      if (info.size === 0n) continue;
      total += info.size;
      if (info.size > BigInt(limit) || total > BigInt(MAX_BYTES) || selected.size >= MAX_FILES) {
        throw previewError('RV_PREVIEW_TOO_LARGE');
      }
      selected.set(fileName, { filename, info });
    }
    if (![...selected.keys()].some(name => NOTES.test(name))) throw previewError('RV_PREVIEW_NO_NOTES');
    const files = [];
    for (const [fileName, entry] of selected) files.push({ fileName, data: await readFile(entry, requestSignal) });
    requestSignal.throwIfAborted();
    return files;
  } catch (error) {
    signal.throwIfAborted();
    if (error?.code === 'RV_ARCHIVE_TIMEOUT' || timeout.aborted) throw previewError('RV_PREVIEW_TIMEOUT');
    if (error?.code === 'RV_ARCHIVE_SIZE') throw previewError('RV_PREVIEW_TOO_LARGE');
    throw previewError(error?.code);
  } finally {
    await removeOwnedDirectory(root, staging, identity);
  }
}

module.exports = { readRhythmVersePreview, previewError };
