'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const test = require('node:test');
const { createRhythmVerseCatalogue } = require('../desktop/rhythmverse-catalogue.cjs');

const downloadUrl = 'https://drive.google.com/file/d/Test_Chart-123/view';
const item = { id: 'chart-1', title: 'Fixture Chart', artist: 'Fixture Artist', downloadUrl };

function catalogue(t, nativeArchiveSupport, readPreview) {
  const contents = new EventEmitter();
  const handlers = new Map();
  const event = { senderFrame: { url: 'https://chartshub.ca/' } };
  const opened = [];
  const service = createRhythmVerseCatalogue({
    ipcMain: {
      handle: (channel, handler) => handlers.set(channel, handler),
      removeHandler: channel => handlers.delete(channel),
    },
    contents,
    allowedSender: candidate => candidate === event,
    nativeArchiveSupport,
    download: async () => assert.fail('Unexpected native download'),
    openExternal: async url => { opened.push(url); },
    search: async query => ({ items: query === 'Empty' ? [] : [item], total: 1, hasMore: false }),
    artwork: { clear() {} },
    readPreview,
  });
  t.after(() => service.dispose());
  return {
    service, event, contents, opened,
    search: (query = '') => handlers.get('chartshub-rhythmverse:search')(event, { query, page: 1 }),
    open: (kind, id = item.id) => handlers.get('chartshub-rhythmverse:open')(event, { kind, id }),
    preview: (payload, sender = event) => handlers.get('chartshub-rhythmverse:preview')(sender, payload),
    cancelPreview: (payload, sender = event) => handlers.get('chartshub-rhythmverse:cancel-preview')(sender, payload),
  };
}

test('RhythmVerse still searches and opens the host when native archive support is unavailable', async t => {
  const fixture = catalogue(t, false);
  const result = await fixture.search();
  assert.equal(result.nativeArchiveSupport, false);
  assert.equal(result.items[0].canDownload, false);
  assert.equal(result.items[0].canDownloadInBrowser, true);
  assert.equal(fixture.service.authorizeDownloads(fixture.event, [item.id]), null);
  assert.equal((await fixture.open('download')).ok, false);
  assert.deepEqual(await fixture.open('browser-download'), { ok: true });
  assert.deepEqual(fixture.opened, [downloadUrl]);
});

test('download authorization keeps a selected chart across searches until main-frame navigation', async t => {
  const fixture = catalogue(t, true);
  assert.equal((await fixture.search()).items[0].canDownload, true);
  assert.deepEqual((await fixture.search('Empty')).items, []);
  const authorized = fixture.service.authorizeDownloads(fixture.event, [item.id]);
  assert.equal(authorized.get(item.id).downloadUrl, downloadUrl);
  assert.equal(authorized.current(), true);
  assert.equal(fixture.service.authorizeDownloads({}, [item.id]), null);
  fixture.contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.equal(authorized.current(), false);
  assert.equal(fixture.service.authorizeDownloads(fixture.event, [item.id]), null);
});

test('previews only a current chart that offers a validated download, and exposes only safe errors', async t => {
  const files = [{ fileName: 'notes.chart', data: new Uint8Array([1, 2, 3]) }];
  let reads = 0;
  const fixture = catalogue(t, true, async ({ record, signal }) => {
    assert.equal(record.downloadUrl, downloadUrl);
    assert.equal(signal.aborted, false);
    if (++reads > 1) throw Error('Unexpected file path C:\\Users\\fixture');
    return files;
  });
  const request = { id: item.id, requestId: 'new-preview' };
  assert.equal((await fixture.preview(request)).code, 'RV_PREVIEW_UNAVAILABLE');
  await fixture.search();
  assert.equal((await fixture.preview(request, {})).ok, false);
  assert.equal((await fixture.preview({ ...request, downloadUrl })).ok, false);
  assert.equal((await fixture.preview({ ...request, requestId: '../invalid' })).ok, false);
  assert.equal((await fixture.preview({ ...request, id: 'unknown' })).ok, false);
  assert.deepEqual(await fixture.preview(request), { ok: true, files });
  const failure = await fixture.preview(request);
  assert.equal(failure.code, 'RV_PREVIEW_UNAVAILABLE');
  assert.doesNotMatch(failure.error, /C:\\Users/);
  assert.equal(reads, 2);
});

test('reuses the in-flight request, cancels matching requests, and serializes acquisition after cancellation', async t => {
  let signalA, releaseA, startedB = false;
  const fixture = catalogue(t, true, async ({ signal }) => {
    if (!signalA) {
      signalA = signal;
      return new Promise(resolve => { releaseA = resolve; });
    }
    startedB = true;
    return [];
  });
  await fixture.search();
  const requestA = { id: item.id, requestId: 'preview-a' }, requestB = { id: item.id, requestId: 'preview-b' };
  const first = fixture.preview(requestA);
  await Promise.resolve();
  assert.equal(fixture.preview(requestA), first);
  assert.equal(fixture.cancelPreview({ ...requestA, requestId: 'unrelated' }).ok, false);
  assert.equal(fixture.cancelPreview(requestA, {}).ok, false);
  assert.equal(signalA.aborted, false);
  assert.deepEqual(fixture.cancelPreview(requestA), { ok: true });
  assert.equal(signalA.aborted, true);
  const next = fixture.preview(requestB);
  await Promise.resolve();
  assert.equal(startedB, false);
  releaseA([]);
  assert.deepEqual(await first, { ok: false, cancelled: true });
  assert.deepEqual(await next, { ok: true, files: [] });
  assert.equal(startedB, true);
});

test('a new main-frame document cancels the preview and requires fresh catalogue authorization', async t => {
  let signal, finish;
  const fixture = catalogue(t, true, options => {
    signal = options.signal;
    return new Promise(resolve => { finish = resolve; });
  });
  await fixture.search();
  const payload = { id: item.id, requestId: 'preview-page' };
  const pending = fixture.preview(payload);
  await Promise.resolve();
  fixture.contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true });
  assert.equal(signal.aborted, false);
  fixture.contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false });
  assert.equal(signal.aborted, true);
  finish([]);
  assert.deepEqual(await pending, { ok: false, cancelled: true });
  assert.equal((await fixture.preview(payload)).code, 'RV_PREVIEW_UNAVAILABLE');
});
