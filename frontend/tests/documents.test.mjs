import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pages = ['home', 'events', 'data', 'analysts'];
for (const lang of ['ru', 'he'])
  for (const page of pages)
    test(lang + '/' + page + ' has preserved original HTML shell and stable React scripts', () => {
      const s = readFileSync(resolve(root, 'documents', lang, page + '.html'), 'utf8');
      assert.ok(s.startsWith('<!DOCTYPE html>'));
      assert.match(s, new RegExp('<html lang="' + lang + '"'));
      assert.equal(/<html\b[^>]*\bdir="rtl"/.test(s), lang === 'he');
      // 27.11 SEO: #root carries a crawlable static shell; React replaces it on mount.
      assert.ok(s.includes('<div id="root"><main class="rw-static-shell">'));
      for (const script of ['react.js', 'react-dom.js', 'app.js'])
        assert.ok(s.includes('/assets/' + script), lang + '/' + page + ': ' + script);
      assert.ok(s.includes('/assets/app.css'));
      assert.ok(s.includes('https://regional-watch.pages.dev/'));
      if (page !== 'home') assert.ok(s.includes(page));
    });

test('event sharing titles and descriptions do not promise that every claim is confirmed', () => {
  const ru = readFileSync(resolve(root, 'documents/ru/events.html'), 'utf8');
  const he = readFileSync(resolve(root, 'documents/he/events.html'), 'utf8');
  assert.match(ru, /<title>Хронология событий · REGIONAL WATCH<\/title>/);
  assert.match(he, /<title>תיקי אירועים · REGIONAL WATCH<\/title>/);
  assert.match(ru, /property="og:title" content="Хронология событий · REGIONAL WATCH"/);
  assert.match(he, /property="og:title" content="תיקי אירועים · REGIONAL WATCH"/);
  assert.doesNotMatch(ru, /Подтверждённые события в регионе/);
  assert.doesNotMatch(he, /אירועים ותיקים|אירועים מאומתים באזור/);
});
