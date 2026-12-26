import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as sync from '../src/sync.mjs';
import { createWidget } from '../src/widget.mjs';

test('independent edits combine names, text, block settings and photos without mutating either draft', () => {
  const base = createWidget();
  const local = structuredClone(base);
  const remote = structuredClone(base);
  local.names[1] = 'Даша';
  local.blocks.note = false;
  remote.names[0] = 'Миша';
  remote.photos.cover = 'https://example.com/c.jpg';
  remote.note = local.note = 'Рядом';
  const result = sync.mergeWidget(base, local, remote);
  assert.deepEqual(result.conflicts, []);
  assert.deepEqual(result.widget.names, ['Миша', 'Даша']);
  assert.equal(result.widget.blocks.note, false);
  assert.equal(result.widget.photos.cover, 'https://example.com/c.jpg');
  assert.equal(result.widget.note, 'Рядом');
  assert.equal(local.photos.cover, '');
  assert.equal(remote.blocks.note, true);
});

test('overlapping edits keep my draft and flag the date and timezone as one choice', () => {
  const base = createWidget();
  base.zone = 'UTC';
  const local = { ...base, start: 100, note: 'А' };
  const remote = { ...base, zone: 'Europe/Moscow', note: 'Б', title: 'Новый' };
  const result = sync.mergeWidget(base, local, remote);
  assert.deepEqual(result.conflicts.sort(), ['note', 'start']);
  assert.equal(result.widget.note, 'А');
  assert.equal(result.widget.zone, 'UTC');
  assert.equal(result.widget.start, 100);
  assert.equal(result.widget.title, 'Новый');
});

test('moments accept real calendar days, trim text, and refuse blank or oversized entries', async () => {
  const mod = await import('../src/moments.mjs').catch(() => null);
  assert.ok(mod?.momentFields, 'moment validation is available');
  const fields = { date: '2024-02-29', title: '  Прогулка ', note: '  У моря\n ' };
  assert.deepEqual(mod.momentFields(fields), {date:'2024-02-29', title:'Прогулка', note:'У моря'});
  for (const bad of [{date:'2025-02-29'}, {date:'2024-13-10'}, {title:'  '}, {title:'я'.repeat(81)}, {note:'я'.repeat(501)}]) {
    assert.throws(() => mod.momentFields({ ...fields, ...bad }), RangeError);
  }
});

test('timeline filters order plans by nearest day and memories by most recent day, including today', async () => {
  const mod = await import('../src/moments.mjs').catch(() => null);
  assert.ok(mod?.visibleMoments, 'timeline filters are available');
  const rows = ['2025-02-01','2026-02-01','2024-02-01','2025-02-02'].map((date, id) => ({date, id, partnerHeart: id === 2, ownerHeart: id === 1}));
  const ids = filter => mod.visibleMoments(rows, filter, '2025-02-01').map(v => v.id);
  assert.deepEqual(ids('memories'), [0, 2]);
  assert.deepEqual(ids('plans'), [3, 1]);
  assert.deepEqual(ids('hearts'), [1, 2]);
  assert.deepEqual(ids('all'), [3, 1, 0, 2]);
});

test('installed app launches inside the repository without an invitation and supplies square icons', () => {
  const base = new URL('https://example.github.io/love-widget/?i=private');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const link = html.match(/<link rel="manifest" href="([^"]+)"/)?.[1];
  assert.ok(link, 'web app manifest is linked');
  const manifest = JSON.parse(readFileSync(new URL('../' + link, import.meta.url), 'utf8'));
  for (const key of ['scope','start_url']) assert.equal(new URL(manifest[key], new URL(link,base)).href, 'https://example.github.io/love-widget/');
  assert.equal(manifest.display, 'standalone');
  for (const size of [192, 512]) {
    const icon = manifest.icons.find(item => item.sizes === `${size}x${size}`);
    const png = readFileSync(new URL(icon.src, new URL('../' + link, import.meta.url)));
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
});
