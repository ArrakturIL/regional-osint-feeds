// 29.12: links to the site had no picture in Telegram/WhatsApp, the tab had no
// icon. Checked on the built pages: every address in <head> must exist.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withHead } from '../scripts/site-head.mjs';

const ORIGIN = 'https://regional-watch.pages.dev';
const read = file => readFileSync(new URL('../static/' + file, import.meta.url));
const doc = (lang, page) =>
  withHead(readFileSync(new URL(`../documents/${lang}/${page}.html`, import.meta.url), 'utf8'), lang);
const meta = (html, name) =>
  (html.match(new RegExp('<meta (?:property|name)="' + name + '" content="([^"]*)"')) || [])[1];

for (const lang of ['ru', 'he'])
  for (const page of ['home', 'feed', 'events', 'data', 'analysts'])
    test(lang + '/' + page + ': link preview, icon and manifest', () => {
      const html = doc(lang, page);
      const canonical = html.match(/rel="canonical" href="([^"]+)"/)[1];
      assert.equal(meta(html, 'og:url'), canonical);
      assert.equal(meta(html, 'og:type'), 'website');
      assert.equal(meta(html, 'og:site_name'), 'REGIONAL WATCH');
      assert.equal(meta(html, 'og:locale'), lang === 'he' ? 'he_IL' : 'ru_RU');
      assert.equal(meta(html, 'twitter:card'), 'summary_large_image');
      const image = meta(html, 'og:image');
      assert.match(image, new RegExp('^' + ORIGIN + '/assets/og-' + lang + '\\.png\\?v=[0-9a-f]{12}$'));
      if (lang === 'he') assert.doesNotMatch(meta(html, 'og:image:alt'), /[а-яё]/i);
      const png = read('og-' + lang + '.png');
      assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [1200, 630]);
      for (const [, href] of html.matchAll(
        /<link rel="(?:icon|apple-touch-icon|manifest)"[^>]* href="([^"]+)"/g,
      ))
        assert.ok(read(href.replace('/assets/', '').replace(/\?.*/, '')).length > 100, href);
      assert.equal((html.match(/rel="manifest"/g) || []).length, 1);
    });

test('manifests open the page of their language and list existing icons', () => {
  for (const lang of ['ru', 'he']) {
    const m = JSON.parse(read('manifest-' + lang + '.webmanifest'));
    assert.equal(m.lang, lang);
    assert.equal(m.dir, lang === 'he' ? 'rtl' : 'ltr');
    assert.equal(m.start_url, lang === 'he' ? '/he' : '/');
    assert.ok(m.icons.some(i => i.sizes === '512x512'));
    for (const i of m.icons) assert.ok(read(i.src.replace('/assets/', '')).length > 100, i.src);
    if (lang === 'he') assert.doesNotMatch(JSON.stringify(m), /[а-яё]/i);
  }
});
