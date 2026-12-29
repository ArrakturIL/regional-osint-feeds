import { assemble } from '../scripts/build.mjs';
import { buildAppCss } from '../scripts/build-styles.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { withBeacon } from '../scripts/beacon.mjs';
import { withHead } from '../scripts/site-head.mjs';
import { withThemeBoot } from '../scripts/theme-boot.mjs';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  dest = resolve(root, 'dist');
const load = s => readFileSync(resolve(dest, s), 'utf8');
test('exact original vendor runtime scripts are retained', () => {
  const react = load('assets/react.js'),
    dom = load('assets/react-dom.js');
  assert.equal(react.length, 10751);
  assert.equal(dom.length, 131835);
  assert.match(react, /c\.version="18\.3\.1"/);
  assert.match(dom, /18\.3\.1-next-f1338f8080-20240426/);
});
test('all eight locale routes retain exact document HTML', () => {
  for (const lang of ['ru', 'he'])
    for (const page of ['home', 'events', 'data', 'analysts']) {
      const source = readFileSync(resolve(root, 'documents', lang, page + '.html'), 'utf8');
      const route = (lang === 'he' ? 'he/' : '') + (page === 'home' ? '' : page + '/') + 'index.html';
      assert.ok(existsSync(resolve(dest, route)));
      // F-06: only the asset version markers differ; each is the asset's own content hash.
      // 20.11: plus the Web Analytics beacon before </head>; 20.12: plus the
      // theme boot script before the stylesheet; 29.12: plus the link preview
      // and the icons. Nothing else.
      const out = load(route);
      assert.equal(
        out.replace(/\?v=[0-9a-f]{12}"/g, '?v=rw-editor-bottom-v16"'),
        withBeacon(withHead(withThemeBoot(source), lang)).replace(
          /\?v=[0-9a-f]{12}"/g,
          '?v=rw-editor-bottom-v16"',
        ),
        route + ' changed',
      );
      for (const name of ['react.js', 'react-dom.js', 'app.js', 'app.css'])
        assert.ok(
          out.includes(
            '/assets/' +
              name +
              '?v=' +
              createHash('sha256')
                .update(load('assets/' + name))
                .digest('hex')
                .slice(0, 12) +
              '"',
          ),
          route + ' ' + name + ' hash',
        );
    }
});
test('frontend CSS and JS exactly match their current modular assemblers', () => {
  assert.equal(load('assets/app.js'), assemble());
  assert.equal(load('assets/app.css'), buildAppCss());
});
test('2077 theme: every self-hosted font URL resolves to a built file with a matching content hash; reduced motion is honoured', () => {
  const css = load('assets/app.css');
  const urls = [...css.matchAll(/url\((\/assets\/fonts\/([a-z0-9-]+\.woff2)\?v=([0-9a-f]{12}))\)/g)];
  assert.equal(urls.length, 8, 'eight @font-face sources');
  for (const [, , file, hash] of urls) {
    const bytes = readFileSync(resolve(dest, 'assets/fonts', file));
    assert.equal(createHash('sha256').update(bytes).digest('hex').slice(0, 12), hash, file);
  }
  assert.doesNotMatch(css, /__FONT_/);
  assert.match(css, /@media \(prefers-reduced-motion:reduce\)\{[^]*\.page-intro::after\{display:none\}/);
  assert.ok(existsSync(resolve(root, 'vendor/fonts/LICENSE-rubik.txt')), 'OFL notices kept with the fonts');
});
test('Web Analytics beacon: on the 8 public pages, not on /ops', () => {
  const pages = ['index.html', 'events/index.html', 'data/index.html', 'analysts/index.html'].flatMap(p => [
    p,
    'he/' + p,
  ]);
  for (const p of pages)
    assert.match(
      load(p),
      /cloudflareinsights\.com\/beacon\.min\.js" data-cf-beacon='\{"token":"[0-9a-f]{32}"\}'/,
      p,
    );
  assert.doesNotMatch(load('ops/index.html'), /cloudflareinsights/);
});

// 27.11 SEO: Google lists the site but does not index it — every locale page needs
// its own title/description, a full hreflang set and crawlable text before JS runs.
test('locale pages ship unique SEO metadata, full hreflang and a static shell', () => {
  const seen = new Set();
  for (const lang of ['ru', 'he'])
    for (const page of ['home', 'feed', 'events', 'data', 'analysts']) {
      const html = readFileSync(resolve(root, 'documents', lang, page + '.html'), 'utf8');
      const description = html.match(/<meta name="description" content="([^"]*)">/)[1];
      const title = html.match(/<title>([^<]*)<\/title>/)[1];
      assert.ok(!seen.has(description) && !seen.has(title), lang + '/' + page + ' repeats metadata');
      seen.add(description).add(title);
      for (const code of ['ru', 'he', 'x-default'])
        assert.ok(html.includes('hreflang="' + code + '"'), lang + '/' + page + ' lacks hreflang ' + code);
      assert.match(html, /<div id="root"><main class="rw-static-shell"><h1>[^<]+<\/h1><p>[^<]+<\/p><nav>/);
    }
});

test('robots.txt allows crawling, hides /ops and names the sitemap', () => {
  const robots = load('robots.txt');
  assert.match(robots, /^User-agent: \*$/m);
  assert.match(robots, /^Disallow: \/ops$/m);
  // Rendering crawlers must reach every public endpoint the pages fetch (16.12).
  const src = readdirSync(resolve(root, 'src'), { recursive: true })
    .filter(f => f.endsWith('.js'))
    .map(f => readFileSync(resolve(root, 'src', f), 'utf8'))
    .join('\n');
  const allowed = [...robots.matchAll(/^Allow: (\/api\/\S+)$/gm)].map(m => m[1]);
  const used = new Set([...src.matchAll(/['"`](\/api\/[a-z][a-z0-9_/-]*)/g)].map(m => m[1]));
  assert.ok(used.size >= 8, 'found the API paths used by the frontend');
  for (const p of used)
    assert.ok(
      allowed.some(a => p.startsWith(a)),
      p + ' is closed to crawlers',
    );
  assert.ok(!allowed.some(a => '/api/ops'.startsWith(a)), '/api/ops must stay closed');
  assert.match(robots, /^Disallow: \/api\/$/m);
  assert.match(robots, /^Sitemap: https:\/\/regional-watch\.pages\.dev\/sitemap\.xml$/m);
  assert.match(load('sitemap.xml'), /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
});
