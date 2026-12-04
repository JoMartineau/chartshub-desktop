'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { canUseNativeRhythmVerseArchives, writeRhythmVerseZip } = require('../desktop/rhythmverse-archive.cjs');
const { downloadRhythmVerseDriveFolder } = require('../desktop/rhythmverse-download.cjs');
const { readRhythmVersePreview } = require('../desktop/rhythmverse-preview.cjs');

const archiveRecord = { downloadUrl: 'https://rhythmverse.co/download_file/Fictional-01' };
const folderRecord = { downloadUrl: 'https://drive.google.com/drive/folders/Fixture' };
const files = {
  'song.ini': '[song]\nname = Example Song\nartist = Example Band\n',
  'notes.chart': '[Song]\n{\n  Resolution = 192\n}\n[ExpertSingle]\n{\n  0 = N 0 0\n}\n[ExpertDrums]\n{\n  192 = N 1 0\n}\n',
  'song.ogg': 'synthetic audio',
  'album.png': 'synthetic art',
};

async function fixture(t) {
  const temporaryRoot = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'chartshub-preview-test-'));
  const controller = new AbortController();
  t.after(async () => fs.rmdir(temporaryRoot));
  return { temporaryRoot, signal: controller.signal, controller, record: archiveRecord };
}

async function writeFiles(directory, files) {
  for (const [name, value] of Object.entries(files)) await fs.writeFile(path.join(directory, name), value);
}

function decoded(loaded) {
  return Object.fromEntries(loaded.map(({ fileName, data }) => {
    assert.equal(data.constructor, Uint8Array);
    return [fileName, Buffer.from(data).toString('utf8')];
  }));
}

test('RhythmVerse archive preview returns only the needed bytes and deletes temporary files', async t => {
  const f = await fixture(t);
  const queue = [];
  const loaded = await readRhythmVersePreview({ ...f,
    download: async ({ url, filename, maxBytes }) => {
      assert.equal(url, archiveRecord.downloadUrl);
      assert.equal(maxBytes, 128_000_000);
      await fs.writeFile(filename, 'archive fixture');
      queue.push('download');
    },
    extract: async ({ directory, preview }) => {
      assert.equal(preview, true);
      await writeFiles(directory, { ...files, 'video.mp4': 'not returned', 'README.txt': 'not returned' });
      queue.push('extract');
      return directory;
    },
  });
  assert.deepEqual(queue, ['download', 'extract']);
  assert.deepEqual(decoded(loaded), { 'notes.chart': files['notes.chart'], 'song.ini': files['song.ini'], 'song.ogg': files['song.ogg'] });
  assert.deepEqual(await fs.readdir(f.temporaryRoot), []);
});

test('reads a real compatible ZIP archive with notes and no audio using the native extractor', { skip: !canUseNativeRhythmVerseArchives() }, async t => {
  const f = await fixture(t);
  const source = path.join(f.temporaryRoot, 'source-fixture');
  await fs.mkdir(source);
  try {
    await writeFiles(source, { 'song.ini': files['song.ini'], 'notes.chart': files['notes.chart'] });
    const loaded = await readRhythmVersePreview({ ...f, download: ({ filename, signal }) => writeRhythmVerseZip({ directory: source, filename, signal }) });
    assert.deepEqual(decoded(loaded), { 'notes.chart': files['notes.chart'], 'song.ini': files['song.ini'] });
    assert.deepEqual(await fs.readdir(f.temporaryRoot), ['source-fixture']);
  } finally {
    for (const name of await fs.readdir(source)) await fs.unlink(path.join(source, name));
    await fs.rmdir(source);
  }
});

test('RhythmVerse Drive preview fetches notes and supported audio without downloading the cover', async t => {
  const f = await fixture(t);
  const requests = [];
  const names = { Notes: 'notes.chart', Metadata: 'song.ini', Song: 'song.ogg', Cover: 'album.png' };
  const directory = `<div class="flip-entries">${Object.entries(names).map(([id, name]) => `<div class="flip-entry" id="entry-${id}"><a href="https://drive.google.com/file/d/${id}/view"><div class="flip-entry-title">${name}</div></a></div>`).join('')}</div>`;
  const loaded = await readRhythmVersePreview({ ...f, record: folderRecord,
    downloadFolder: options => downloadRhythmVerseDriveFolder({ ...options, fetchImpl: async (url, request) => {
      const { searchParams } = new URL(url);
      const id = searchParams.get('id');
      assert.equal(request.credentials, 'omit');
      requests.push(id);
      if (id === 'Fixture') return new Response(directory);
      return new Response(files[names[id]], { headers: { 'content-type': id === 'Song' ? 'audio/ogg' : 'text/plain' } });
    } }),
  });
  assert.deepEqual(requests, ['Fixture', 'Notes', 'Metadata', 'Song']);
  assert.deepEqual(decoded(loaded), { 'notes.chart': files['notes.chart'], 'song.ini': files['song.ini'], 'song.ogg': files['song.ogg'] });
  assert.deepEqual(await fs.readdir(f.temporaryRoot), []);
});

test('cleans staging on unavailable notes, excessive bytes and explicit cancellation', async t => {
  const f = await fixture(t);
  for (const [data, code] of [
    [{ 'song.ogg': files['song.ogg'] }, 'RV_PREVIEW_NO_NOTES'],
    [{ 'song.ini': Buffer.alloc(128 * 1024 + 1), 'notes.chart': files['notes.chart'] }, 'RV_PREVIEW_TOO_LARGE'],
  ]) {
    await assert.rejects(readRhythmVersePreview({ ...f, download: async () => {}, extract: async ({ directory }) => {
      await writeFiles(directory, data);
      return directory;
    } }), { code });
    assert.deepEqual(await fs.readdir(f.temporaryRoot), []);
  }

  const reason = Error('User cancelled the preview');
  await assert.rejects(readRhythmVersePreview({ ...f, download: async ({ filename, signal }) => {
    await fs.writeFile(filename, 'partial download');
    f.controller.abort(reason);
    signal.throwIfAborted();
  } }), reason);
  assert.deepEqual(await fs.readdir(f.temporaryRoot), []);
});
