import assert from 'node:assert/strict';
import test from 'node:test';
import { buildShareUrl, readShare } from '../src/share.mjs';
import { createWidget } from '../src/widget.mjs';

const page = 'https://katya.github.io/love-widget/?utm_source=example#old';

function sample() {
  const widget = createWidget();
  widget.start = Date.UTC(2023, 7, 23, 21);
  widget.zone = 'Europe/Moscow';
  widget.names = ['Катя', 'Дима 💜'];
  widget.note = 'Дом — это где ты.';
  widget.photos.first = 'data:image/jpeg;base64,/9j/2Q==';
  widget.photos.cover = 'data:image/webp;base64,UklGRg==';
  return widget;
}

test('a link contains the whole widget and uses the Pages repository path', () => {
  const widget = sample();
  const url = new URL(buildShareUrl(widget, page));
  assert.equal(url.origin, 'https://katya.github.io');
  assert.equal(url.pathname, '/love-widget/');
  assert.equal(url.search, '');
  assert.deepEqual(readShare(url.hash), widget);
});

test('an old link still opens the original layout after further edits', () => {
  const widget = sample();
  const old = new URL(buildShareUrl(widget, page));
  widget.names[0] = 'Екатерина';
  widget.photos.cover = '';
  const current = new URL(buildShareUrl(widget, page));
  assert.equal(readShare(old.hash).names[0], 'Катя');
  assert.equal(readShare(old.hash).photos.cover, 'data:image/webp;base64,UklGRg==');
  assert.equal(readShare(current.hash).names[0], 'Екатерина');
});

test('an ordinary URL opens the editor; broken and oversized snapshots are rejected', () => {
  assert.equal(readShare(''), null);
  const { hash } = new URL(buildShareUrl(sample(), page));
  for (const bad of [hash.slice(0, -1), hash.replace('#v1.', '#v0.'), '#v1.' + 'a'.repeat(5000)]) {
    assert.throws(() => readShare(bad));
  }
});

test('an unconfigured demo cannot be sent as a real relationship date', () => {
  assert.throws(() => buildShareUrl(createWidget(), page));
});
