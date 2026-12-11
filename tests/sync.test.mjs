import assert from 'node:assert/strict';
import test from 'node:test';
import { backendSettings } from '../src/firebase-config.mjs';
import * as sync from '../src/sync.mjs';
import { decodeWidget, encodeWidget, inviteHref, newInviteCode, readInviteCode } from '../src/sync.mjs';
import { createWidget } from '../src/widget.mjs';

test('an invitation exposes only its random code and retains the repository path', () => {
  const code = newInviteCode();
  assert.match(code, /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(code, newInviteCode());
  const url = new URL(inviteHref('https://example.github.io/widget/?unused=1#v1.data', code));
  assert.equal(url.pathname, '/widget/');
  assert.deepEqual([...url.searchParams], [['i', code]]);
  assert.equal(url.hash, '');
  assert.equal(readInviteCode(url), code);
  assert.equal(readInviteCode(new URL('https://example.github.io/widget/?i=broken')), null);
});

test('a login uses one reserved Firebase identity regardless of surrounding spaces or case', () => {
  assert.equal(sync.loginAddress(' Test_User '), 'test_user@login.love-widget.invalid');
  assert.equal(sync.loginName('test_user@login.love-widget.invalid'), 'test_user');
  assert.equal(sync.loginName('name@login.love-widget.invalid.example'), null);
  assert.equal(sync.loginName('a@login.love-widget.invalid'), null);
  const maximum = `test${'0'.repeat(20)}`;
  assert.equal(sync.loginAddress(` ${maximum} `), `${maximum}@login.love-widget.invalid`);
  assert.throws(() => sync.loginAddress(`${maximum}0`), /Логин/);
  for (const bad of ['a', '-sasha', 'a b', 'sasha@example.com', 'name'.repeat(7)]) {
    assert.throws(() => sync.loginAddress(bad), /Логин/);
  }
});

test('sign-in keeps previous accounts while registration only accepts a login', () => {
  assert.equal(sync.signInAddress('  Person@Example.com '), 'person@example.com');
  assert.equal(sync.signInAddress(' SaSha-1 '), 'sasha-1@login.love-widget.invalid');
  assert.throws(() => sync.signInAddress('not @ valid'), /Логин/);
});

test('a backup retains calendar instant, photo and custom settings', () => {
  const configured = createWidget();
  configured.names = ['Саша', 'Женя 💚'];
  configured.start = Date.UTC(2021, 5, 1, 21);
  configured.zone = 'Europe/Moscow';
  configured.photos.first = 'data:image/webp;base64,UklGRg==';
  configured.photos.cover = '';
  configured.coverPosition = 'top';
  configured.colors.ink = '#423c38';
  assert.deepEqual(decodeWidget(encodeWidget(configured)), configured);
});

test('invalid and oversized backups are rejected before reaching the editor', () => {
  assert.throws(() => decodeWidget('not JSON'));
  assert.throws(() => decodeWidget('{"version":1,"widget":null}'));
  assert.throws(() => decodeWidget('x'.repeat(720_001)));
  const large = createWidget();
  for (const slot of ['first', 'second', 'cover']) large.photos[slot] = `data:image/webp;base64,${'A'.repeat(250_000)}`;
  assert.throws(() => encodeWidget(large));
});

test('a damaged backup cannot silently replace custom colors or photographs', () => {
  const valid = JSON.parse(encodeWidget(createWidget()));
  valid.widget.colors.accent = 'not-a-color';
  valid.widget.photos.cover = { bad: 'shape' };
  assert.throws(() => decodeWidget(JSON.stringify(valid)), /Не удалось прочитать/);
});

test('claiming an old browser draft keeps it recoverable by its selected account only', () => {
  let raw = JSON.stringify({ ...createWidget(), names: ['Наши', 'Имена'] });
  const storage = { getItem: () => raw, setItem: (_, value) => { raw = value; } };
  const original = sync.readBrowserDraft(storage, 'first');
  assert.equal(original.widget.names[0], 'Наши');
  sync.claimBrowserDraft(storage, 'first', original.raw);
  assert.equal(sync.readBrowserDraft(storage, 'second'), null);
  assert.equal(sync.readBrowserDraft(storage, 'first').widget.names[0], 'Наши');
  assert.throws(() => sync.claimBrowserDraft(storage, 'second', original.raw));
});

test('emulator selection only works on loopback; public sites use configured Firebase', () => {
  const empty = {};
  assert.equal(backendSettings(new URL('https://example.github.io/widget/?emulator=1'), empty), null);
  assert.equal(backendSettings(new URL('http://localhost:8136/widget/'), empty), null);
  const local = backendSettings(new URL('http://127.0.0.1:8136/widget/?emulator=1'), empty);
  assert.equal(local.emulator, true);
  assert.equal(local.config.projectId, 'demo-love-widget');
  const real = { apiKey: 'public-web-key', authDomain: 'example.firebaseapp.com', appId: 'web-id', projectId: 'example' };
  assert.deepEqual(backendSettings(new URL('https://example.github.io/widget/?emulator=1'), real), { config: real, emulator: false });
});
