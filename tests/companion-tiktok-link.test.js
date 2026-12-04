const test = require('node:test');
const assert = require('node:assert/strict');
const { TIKTOK_WIDGET_TYPES, isTikTokLinkKind, toTikTokLink } = require('../companion/tiktok-link.cjs');

const readToken = 'abcd1234'.repeat(8);
const local = 'http://127.0.0.1:38473';
const valid = `${local}/overlay?token=${readToken}`;

test('TikTok copy preserves the authenticated Stream and Song Request browser URLs', () => {
  for (const path of ['overlay', 'lyrics', 'chat', 'activity', 'input-viewer', 'background', 'video']) {
    const url = `${local}/${path}?token=${readToken}`;
    assert.equal(toTikTokLink(url), `${url}#tiktok.studio`);
  }
  for (const kind of Object.keys(TIKTOK_WIDGET_TYPES)) {
    const url = `${local}/widget/${kind}?token=${readToken}`;
    assert.equal(toTikTokLink(url), `${url}#tiktok.studio`);
    assert.equal(isTikTokLinkKind(kind), true);
  }
  const queue = `http://127.0.0.1:38474/overlay?token=${'1234abcd'.repeat(8)}`;
  assert.equal(toTikTokLink(queue), `${queue}#tiktok.studio`);
  for (const port of [1024, 65535]) {
    const url = `http://127.0.0.1:${port}/overlay?token=${readToken}`;
    assert.equal(toTikTokLink(url), `${url}#tiktok.studio`);
  }
});

test('TikTok copy accepts only canonical HTTP loopback and an exact read capability', () => {
  for (const host of ['localhost', '127.1', '127.0.0.2', '[::1]', 'example.com', '127.0.0.1.example.com', 'name@127.0.0.1']) {
    assert.equal(toTikTokLink(`http://${host}:38473/overlay?token=${readToken}`), null);
  }
  for (const port of [0, 1023, 65536, '038473']) {
    assert.equal(toTikTokLink(`http://127.0.0.1:${port}/overlay?token=${readToken}`), null);
  }
  for (const path of ['song-requests', 'state', 'events', 'session-state', 'visual-state', 'input-viewer-state', 'visual-media/artwork', 'chat/', './chat', '%6fverlay', 'lyrics/', 'widget', 'widget/unknown', 'widget/title/extra', 'widget-events/title']) {
    assert.equal(toTikTokLink(`${local}/${path}?token=${readToken}`), null);
  }
  for (const kind of ['constructor', 'toString', 'background', 'video', ['title']]) assert.equal(isTikTokLinkKind(kind), false);
  for (const url of [null, new URL(valid), `https:${valid.slice(5)}`, `${local}/overlay`, `${local}/overlay?token=short`,
    `${local}/overlay?token=${readToken.toUpperCase()}`, `${valid}&token=${readToken}`, `${valid}&other=1`, `${valid}#tiktok.studio`, ` ${valid}`, `${valid}\n`]) {
    assert.equal(toTikTokLink(url), null);
  }
});
