import assert from 'node:assert/strict';
import test from 'node:test';
import { createWidget, loadWidget, normalizeWidget, saveWidget } from '../src/widget.mjs';

test('a saved draft preserves the entered date, names, colors and image', () => {
  const store = new Map();
  const storage = { setItem: (key, value) => store.set(key, value), getItem: (key) => store.get(key) };
  const widget = createWidget();
  widget.start = Date.UTC(2024, 0, 14, 17, 30);
  widget.zone = 'Europe/Moscow';
  widget.names = ['Аня', 'Илья'];
  widget.colors.accent = '#18a6a3';
  widget.photos.cover = 'https://images.example/our-photo.jpg';
  assert.equal(saveWidget(storage, widget), true);
  assert.deepEqual(loadWidget(storage), widget);
});

test('unavailable storage and damaged local data do not prevent editing', () => {
  const storage = {
    getItem() { throw Error('storage blocked'); },
    setItem() { throw Error('quota exceeded'); },
  };
  assert.equal(loadWidget(storage), null);
  assert.equal(loadWidget({ getItem: () => '{broken' }), null);
  assert.equal(saveWidget(storage, createWidget()), false);
});

test('widget inputs keep supported image URLs and bound untrusted style and text', () => {
  const input = normalizeWidget({
    names: ['💜'.repeat(80), 5],
    zone: 'Mars/Olympus',
    shape: 'made-up',
    colors: { accent: 'url(https://example.com/)', surface: '#123456' },
    photos: { first: 'javascript:alert(1)', second: 'data:image/svg+xml;base64,AAAA', cover: 'https://images.example/p.jpg' },
  });
  assert.equal(input.names[0], '💜'.repeat(36));
  assert.equal(input.names[1], '');
  assert.equal(input.zone, createWidget().zone);
  assert.equal(input.shape, createWidget().shape);
  assert.equal(input.colors.accent, createWidget().colors.accent);
  assert.equal(input.colors.surface, '#123456');
  assert.deepEqual(input.photos, { first: '', second: '', cover: 'https://images.example/p.jpg' });
});
