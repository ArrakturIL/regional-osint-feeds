// 29.11 (owner): the device remembers the language chosen with the switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/app/mount.js', import.meta.url), 'utf8');
const fn = src.slice(
  src.indexOf('export function preferredLanguageTarget'),
  src.indexOf('let rwStoredLanguage'),
);
const ctx = { URL };
vm.runInNewContext(fn.replace('export ', '') + '\nthis.f = preferredLanguageTarget;', ctx);
const at = (path, search = '', hash = '') => ({
  origin: 'https://regional-watch.pages.dev',
  pathname: path,
  search,
  hash,
});

test('a fresh visit goes to the stored language, same page, query and anchor kept', () => {
  assert.equal(ctx.f(at('/'), 'he', ''), '/he');
  assert.equal(
    ctx.f(at('/events', '?story=x', '#a'), 'he', 'https://www.google.com/'),
    '/he/events?story=x#a',
  );
  assert.equal(ctx.f(at('/he/data'), 'ru', ''), '/data');
  assert.equal(ctx.f(at('/he'), 'ru', ''), '/');
});

test('no stored choice, the same language, a move inside the site or /ops: stay', () => {
  assert.equal(ctx.f(at('/'), null, ''), null);
  assert.equal(ctx.f(at('/he/feed'), 'he', ''), null);
  assert.equal(ctx.f(at('/feed'), 'he', 'https://regional-watch.pages.dev/he/feed'), null);
  assert.equal(ctx.f(at('/ops'), 'he', ''), null);
  assert.equal(ctx.f(at('/'), 'fr', ''), null);
});
