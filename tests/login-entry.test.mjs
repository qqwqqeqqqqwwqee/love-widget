import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

test('the login and invitation fields leave normalization to the application', () => {
  const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of ['auth-login', 'invite-login']) {
    const field = page.match(new RegExp(`<input\\b[^>]*id="${id}"[^>]*>`))?.[0];
    assert.ok(field, `${id} is present`);
    assert.doesNotMatch(field, /\bmaxlength\s*=/i);
  }
});

test('a cached previous entry point reloads the page without losing invite context', () => {
  const bootstrap = readFileSync(new URL('../src/app.mjs', import.meta.url), 'utf8');
  const urls = [];
  const location = {
    href: 'https://example.github.io/widget/?i=invite#v1.data',
    replace: url => urls.push(String(url)),
  };
  runInNewContext(bootstrap, { URL, location });
  assert.deepEqual(urls, ['https://example.github.io/widget/?i=invite&v=login-1#v1.data']);
});
