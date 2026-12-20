// 20.12 light theme (readers' request, owner agreed): derived palette, contrast,
// unchanged dark output, boot script, header switch, RU/HE documents.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { assembleStyles, buildAppCss } from '../scripts/build-styles.mjs';
import {
  contrast,
  parseHex,
  lightHex,
  mirror,
  LIGHT_ACCENTS,
  LIGHT_PAGE,
  DARK_PAGE,
  tokenizeColors,
  luminance,
} from '../scripts/theme-light.mjs';
import { rwThemeBoot, withThemeBoot, THEME_KEY } from '../scripts/theme-boot.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const rgb = h => parseHex(h).rgb;
const ratio = (a, b) => contrast(rgb(a), rgb(b));

// Theme tokens of «2077» (theme-2077.css).
const theme = read('src/styles/theme-2077.css');
const tok = name => theme.match(new RegExp('--rw7-' + name + ':(#[0-9a-f]{6})'))[1];
const SURFACES = ['bg', 'panel', 'panel-2', 'hover'].map(tok);
const TEXT = ['text', 'text-2', 'text-3', 'mint', 'urgent', 'important'].map(tok);

test('the mirror keeps every contrast ratio of the dark palette (within 8-bit rounding)', () => {
  const all = [
    ...SURFACES,
    ...TEXT,
    tok('line'),
    tok('line-strong'),
    tok('mint-dim'),
    '#000000',
    '#ffffff',
  ].filter(c => !LIGHT_ACCENTS[c]);
  for (const a of all)
    for (const b of all) {
      if (a === b) continue;
      const dark = ratio(a, b),
        light = ratio(lightHex(a), lightHex(b));
      assert.ok(
        Math.abs(light - dark) / dark < 0.06,
        `${a}/${b}: dark ${dark.toFixed(2)} light ${light.toFixed(2)}`,
      );
    }
});

test('light theme: all text tokens ≥ 4.5:1 on every surface, strong lines ≥ 3:1 on the page', () => {
  for (const s of SURFACES)
    for (const c of TEXT)
      assert.ok(ratio(lightHex(c), lightHex(s)) >= 4.5, `${c}→${lightHex(c)} on ${s}→${lightHex(s)}`);
  assert.ok(ratio(lightHex(tok('line-strong')), lightHex(tok('bg'))) >= 3);
  // Active tab / language: page colour on the accent.
  assert.ok(ratio(lightHex(tok('bg')), lightHex(tok('mint'))) >= 4.5);
  // The page is light and the text dark — it is a light theme, not a tint.
  assert.equal(LIGHT_PAGE, lightHex(DARK_PAGE));
  assert.ok(ratio(LIGHT_PAGE, '#000000') > 17);
});

test('hand-picked accents stay distinct from body text and keep their hue family', () => {
  for (const [dark, light] of Object.entries(LIGHT_ACCENTS)) {
    assert.deepEqual(mirror(rgb(dark)), rgb(light));
    assert.ok(ratio(light, lightHex(tok('text'))) > 2, light + ' vs text');
  }
});

// Every colour literal → canonical rgba, to compare outputs written differently.
const canon = css =>
  css.replace(
    /#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|rgba?\((?:[^()]|\([^()]*\))*\)|\b(?:white|black)\b/g,
    m => {
      if (m === 'white') return 'rgba(255,255,255,1)';
      if (m === 'black') return 'rgba(0,0,0,1)';
      if (m[0] === '#') {
        const c = parseHex(m);
        return 'rgba(' + c.rgb.join(',') + ',' + +c.a.toFixed(3) + ')';
      }
      const parts = m
        .slice(m.indexOf('(') + 1, -1)
        .split(',')
        .map(s => s.trim());
      if (parts.length > 4 || parts.slice(0, 3).some(p => !/^\d+$/.test(p))) return m.replace(/\s+/g, '');
      const a = parts[3] === undefined ? 1 : Number(parts[3]);
      return Number.isFinite(a)
        ? 'rgba(' + parts.slice(0, 3).join(',') + ',' + +a.toFixed(3) + ')'
        : m.replace(/\s+/g, '');
    },
  );

test('dark output: resolving the tokens gives back the authored CSS colour for colour', () => {
  const source = assembleStyles();
  const { css, tokens } = tokenizeColors(source);
  const resolved = css
    .replace(/rgba\(var\((--rwc-[\w-]+)\),/g, (m, n) => 'rgba(' + tokens.get(n).dark + ',')
    .replace(/var\((--rwc-[\w-]+)\)/g, (m, n) => tokens.get(n).dark);
  assert.equal(canon(resolved), canon(source));
});

test('published app.css: tokens in :root and the light block, no colour literal left in rules', () => {
  const css = buildAppCss();
  const [rootBlock, lightBlock] = css.split('\n');
  assert.match(rootBlock, /^:root\{--rwc-/);
  assert.match(lightBlock, /^html\[data-theme="light"\]\{--rwc-/);
  const names = s => new Set([...s.matchAll(/(--rwc-[\w-]+):/g)].map(m => m[1]));
  assert.deepEqual(names(lightBlock), names(rootBlock));
  for (const n of new Set([...css.matchAll(/var\((--rwc-[\w-]+)\)/g)].map(m => m[1])))
    assert.ok(names(rootBlock).has(n), n + ' is defined');
  const body = assembleStyles()
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/url\((?:"[^"]*"|'[^']*'|[^)]*)\)/g, '');
  const tokenized = tokenizeColors(body).css;
  assert.deepEqual(
    tokenized.match(/#[0-9a-fA-F]{3,8}\b|rgba?\((?!var\()[^)]*\)/g),
    null,
    'every literal colour is tokenised',
  );
  // Light corrections come last; the form controls follow the theme.
  assert.ok(css.endsWith(read('src/styles/theme-light.css')));
  assert.match(css, /html\[data-theme="light"\]\{color-scheme:light\}/);
});

test('shadows stay dark and get lighter instead of turning into a white glow', () => {
  const { tokens } = tokenizeColors('a{box-shadow:0 8px 24px rgba(0,0,0,.5);color:#000}');
  assert.deepEqual(tokens.get('--rwc-sh-00000080'), { dark: 'rgba(0,0,0,.5)', light: 'rgba(0,0,0,.2)' });
  assert.ok(luminance(rgb(tokens.get('--rwc-000000').light)) > 0.97, 'plain black text turns white');
});

test('colours inside SVG data URIs have a light override', () => {
  const css = assembleStyles();
  const overrides = read('src/styles/theme-light.css');
  for (const uri of css.match(/url\("data:[^"]*"\)/g) || [])
    for (const [, hex] of uri.matchAll(/%23([0-9a-fA-F]{6})/g))
      assert.ok(overrides.includes('%23' + lightHex('#' + hex).slice(1)), '#' + hex + ' in a data URI');
});

// ---- boot script --------------------------------------------------------
function boot({ device = 'dark', stored = null, blocked = false } = {}) {
  const store = new Map(stored ? [[THEME_KEY, stored]] : []);
  const changes = [];
  const media = {
    matches: device === 'light',
    addEventListener: (e, fn) => changes.push(fn),
  };
  const meta = {
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
  };
  const html = {
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
  };
  const fail = () => {
    throw Error('blocked');
  };
  const win = {
    matchMedia: () => media,
    addEventListener() {},
    localStorage: blocked
      ? { getItem: fail, setItem: fail, removeItem: fail }
      : {
          getItem: k => (store.has(k) ? store.get(k) : null),
          setItem: (k, v) => store.set(k, v),
          removeItem: k => store.delete(k),
        },
  };
  const doc = { documentElement: html, querySelector: () => meta };
  vm.runInNewContext(
    '(' + rwThemeBoot.toString() + ')(win, doc, key, "#07110d", ' + JSON.stringify(LIGHT_PAGE) + ')',
    {
      win,
      doc,
      key: THEME_KEY,
    },
  );
  const flip = matches => {
    media.matches = matches;
    changes.forEach(fn => fn());
  };
  return { api: win.rwTheme, theme: () => html.attrs['data-theme'], meta, store, flip };
}

test('boot: no choice → the device theme, and it follows the device live', () => {
  const dark = boot({ device: 'dark' });
  assert.equal(dark.theme(), 'dark');
  assert.equal(dark.meta.attrs.content, '#07110d');
  const light = boot({ device: 'light' });
  assert.equal(light.theme(), 'light');
  assert.equal(light.meta.attrs.content, LIGHT_PAGE);
  light.flip(false);
  assert.equal(light.theme(), 'dark');
});

test('boot: a stored choice wins over the device and is not moved by it', () => {
  const s = boot({ device: 'dark', stored: 'light' });
  assert.equal(s.theme(), 'light');
  s.flip(false);
  assert.equal(s.theme(), 'light');
  assert.equal(boot({ device: 'light', stored: 'junk' }).theme(), 'light');
});

test('boot: the switch stores only a choice that differs from the device', () => {
  const s = boot({ device: 'dark' });
  const seen = [];
  s.api.subscribe(t => seen.push(t));
  s.api.set('light');
  assert.equal(s.theme(), 'light');
  assert.equal(s.store.get(THEME_KEY), 'light');
  s.api.set('dark');
  assert.equal(s.theme(), 'dark');
  assert.equal(s.store.has(THEME_KEY), false, 'back to following the device');
  assert.deepEqual(seen, ['light', 'dark']);
  s.api.set('purple');
  assert.equal(s.theme(), 'dark');
});

test('boot: blocked storage still switches the open page', () => {
  const s = boot({ device: 'dark', blocked: true });
  assert.equal(s.theme(), 'dark');
  s.api.set('light');
  assert.equal(s.theme(), 'light');
  s.flip(false);
  assert.equal(s.theme(), 'light');
});

test('documents: the boot script sits before the stylesheet on all RU/HE routes and 404, not on /ops', () => {
  for (const lang of ['ru', 'he'])
    for (const page of ['home', 'feed', 'events', 'data', 'analysts']) {
      const out = withThemeBoot(read('documents/' + lang + '/' + page + '.html'));
      const at = out.indexOf('function rwThemeBoot');
      assert.ok(at > 0 && at < out.indexOf('<link rel="stylesheet"'), lang + '/' + page);
      assert.equal(withThemeBoot(out), out, 'idempotent');
    }
  assert.ok(withThemeBoot(read('documents/404.html')).includes('function rwThemeBoot'));
  // /ops is the owner's own page with its own inline dark styles: unchanged.
  assert.match(
    read('scripts/build-site.mjs'),
    /'documents', 'ops\.html'\), 'utf8'\),\s*out = versionDocument\(html\);/,
  );
});

test('404 page: its own light palette is the mirror of its dark one', () => {
  const html = read('documents/404.html');
  const vars = s => Object.fromEntries([...s.matchAll(/--(\w+):(#[0-9a-f]{6})/g)].map(m => [m[1], m[2]]));
  const dark = vars(html.match(/:root\{[^}]*\}/)[0]);
  const light = vars(html.match(/html\[data-theme="light"\]\{[^}]*\}/)[0]);
  assert.deepEqual(Object.keys(light), Object.keys(dark));
  for (const k of Object.keys(dark)) assert.equal(light[k], lightHex(dark[k]), k);
});

// ---- header switch ------------------------------------------------------
const header = read('src/components/Header/Header.js')
  .replace(/^import\s+[^\n]+\n/gm, '')
  .replace(/^export /gm, '');
function toggle(he, api) {
  const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat() });
  const ctx = {
    h,
    UI_HE: he,
    useState: v => [v, () => {}],
    useEffect: () => {},
    UiIcon: 'UiIcon',
    window: { rwTheme: api },
  };
  vm.runInNewContext(header + '\nthis.view = ThemeToggle({ he: ' + he + ' });', ctx);
  return ctx.view;
}

for (const he of [false, true])
  test(`${he ? 'HE' : 'RU'}: the header switch names the theme a press turns on and flips it`, () => {
    for (const current of ['dark', 'light']) {
      const calls = [];
      const view = toggle(he, { get: () => current, set: t => calls.push(t), subscribe: () => () => {} });
      assert.equal(view.type, 'button');
      assert.equal(view.props.type, 'button');
      const label = view.props['aria-label'];
      assert.equal(label, view.props.title);
      if (he) assert.match(label, current === 'dark' ? /בהירה/ : /כהה/);
      else assert.equal(label, current === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему');
      assert.doesNotMatch(label, he ? /[А-я]/ : /[\u0590-\u05FF]/, 'no other language in the label');
      assert.equal(view.children[0].props.name, current === 'dark' ? 'sun' : 'moon');
      view.props.onClick();
      assert.deepEqual(calls, [current === 'dark' ? 'light' : 'dark']);
    }
    assert.equal(toggle(he, undefined), null, 'no boot script → no button');
  });

test('header switch: 44px target, before the language switch', () => {
  const css = read('src/components/Header/Header.css');
  assert.match(css, /\.rw-theme-toggle \{[^}]*width: 44px;[^}]*height: 44px;/);
  assert.match(header, /h\(ThemeToggle, \{ he \}\),\s*h\(\s*'div',\s*\{ className: 'rw-site-language'/);
});
