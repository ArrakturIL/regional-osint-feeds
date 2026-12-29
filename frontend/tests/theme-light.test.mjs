// Light theme (20.12; hand palette 23.12) and text size (23.12): palette and
// contrast, unchanged dark output, font scaling, boot script, header panel,
// RU/HE documents.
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
  luminance,
  LIGHT_PALETTE,
  LIGHT_PAGE,
  DARK_PAGE,
  tokenizeColors,
} from '../scripts/theme-light.mjs';
import { scaleFontSizes, TEXT_SIZES } from '../scripts/text-scale.mjs';
import { rwThemeBoot, withThemeBoot, THEME_KEY, TEXT_KEY } from '../scripts/theme-boot.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const rgb = h => parseHex(h).rgb;
const ratio = (a, b) => contrast(rgb(a), rgb(b));

// Theme tokens of «2077» (theme-2077.css).
const theme = read('src/styles/theme-2077.css');
const tok = name => theme.match(new RegExp('--rw7-' + name + ':(#[0-9a-f]{6})'))[1];
const SURFACES = ['bg', 'panel', 'panel-2', 'hover'].map(tok);
const TEXT = ['text', 'text-2', 'text-3', 'mint', 'urgent', 'important'].map(tok);

test('hand palette: every «2077» token has a light value; text ≥ 4.5:1 on every surface, strong line ≥ 3:1', () => {
  for (const name of [
    'bg',
    'panel',
    'panel-2',
    'hover',
    'line',
    'line-strong',
    'text',
    'text-2',
    'text-3',
    'mint',
    'urgent',
    'important',
  ])
    assert.ok(LIGHT_PALETTE[tok(name)], name);
  for (const s of SURFACES)
    for (const c of TEXT)
      assert.ok(ratio(lightHex(c), lightHex(s)) >= 4.5, `${c}→${lightHex(c)} on ${s}→${lightHex(s)}`);
  for (const s of SURFACES)
    assert.ok(ratio(lightHex(tok('line-strong')), lightHex(s)) >= 3, 'line-strong on ' + s);
  // Active tab / language: page colour on the accent.
  assert.ok(ratio(lightHex(tok('bg')), lightHex(tok('mint'))) >= 4.5);
});

test('hand palette: soft paper, raised cards, accents apart from body text', () => {
  const Y = h => luminance(rgb(h));
  assert.equal(LIGHT_PAGE, lightHex(DARK_PAGE));
  assert.ok(Y(LIGHT_PAGE) > 0.7 && Y(LIGHT_PAGE) < 0.85, 'not glaring white: Y ' + Y(LIGHT_PAGE).toFixed(3));
  assert.ok(Y(lightHex(tok('panel'))) > Y(LIGHT_PAGE), 'cards lighter than the page');
  assert.ok(Y(lightHex(tok('text'))) > 0.01, 'text is deep green-black, not pure black');
  for (const name of ['mint', 'urgent', 'important'])
    assert.ok(ratio(lightHex(tok(name)), lightHex(tok('text'))) > 2, name + ' vs text');
  for (const [dark, light] of Object.entries(LIGHT_PALETTE)) assert.deepEqual(mirror(rgb(dark)), rgb(light));
});

test('mirrored colours keep the contrast of their dark pairs (within rounding)', () => {
  // Colours not in the hand palette, away from the clamp at pure black/white.
  const all = [tok('mint-dim'), '#1a3026', '#345443', '#86aa94', '#abc9b5', '#466b54', '#e7c287'];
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

test('dark output: resolving the colour tokens gives back the authored CSS colour for colour', () => {
  const source = assembleStyles();
  const { css, tokens } = tokenizeColors(source);
  const resolved = css
    .replace(/rgba\(var\((--rwc-[\w-]+)\),/g, (m, n) => 'rgba(' + tokens.get(n).dark + ',')
    .replace(/var\((--rwc-[\w-]+)\)/g, (m, n) => tokens.get(n).dark);
  assert.equal(canon(resolved), canon(source));
});

test('normal text size: resolving --rw-text to 1 gives back every authored font size', () => {
  const source = assembleStyles();
  const resolved = scaleFontSizes(source).replace(
    /calc\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\*var\(--rw-text,1\)\)/g,
    '$1',
  );
  assert.equal(resolved, source);
});

test('text size: px and rem sizes, shorthands and clamps scale; em, % and keywords stay', () => {
  const out = scaleFontSizes(
    'a{font-size:14px}b{font:600 12px/1.4 var(--m)}c{font-size:clamp(20px,2.2vw,26px)}' +
      'd{font-size:.95em}e{font-size:1.1rem!important}f{font:inherit}g{font-weight:600}/* font-size:9px */',
  );
  assert.equal(
    out,
    'a{font-size:calc(14px*var(--rw-text,1))}b{font:600 calc(12px*var(--rw-text,1))/1.4 var(--m)}' +
      'c{font-size:calc(clamp(20px,2.2vw,26px)*var(--rw-text,1))}d{font-size:.95em}' +
      'e{font-size:calc(1.1rem*var(--rw-text,1))!important}f{font:inherit}g{font-weight:600}/* font-size:9px */',
  );
  assert.deepEqual(
    TEXT_SIZES.map(s => s.scale),
    [1, 1.2, 1.4],
  );
});

test('published app.css: colour tokens, light block, scaled type, text-size steps', () => {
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
  assert.deepEqual(
    tokenizeColors(body).css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\((?!var\()[^)]*\)/g),
    null,
    'every literal colour is tokenised',
  );
  assert.ok(
    css.includes(read('src/styles/theme-light.css')),
    'hand corrections come after the tokenised CSS',
  );
  assert.match(css, /html\[data-theme="light"\]\{color-scheme:light\}/);
  assert.match(
    css,
    /html\[data-text-size="1"\]\{--rw-text-root:1\.2\}html\[data-text-size="2"\]\{--rw-text-root:1\.4\}:root\{--rw-text:var\(--rw-text-root,1\)\}/,
  );
  assert.deepEqual(css.match(/font-size:\s*-?\d*\.?\d+(px|rem)/g), null, 'no unscaled px/rem font size');
});

test('light corrections: heavier body text, readable header map', () => {
  const css = read('src/styles/theme-light.css');
  assert.match(css, /html\[data-theme="light"\] body\{font-weight:4[5-9]0/);
  assert.match(css, /-webkit-font-smoothing:auto/);
  assert.match(css, /html\[data-theme="light"\] \.page-title\{font-weight:400!important\}/);
  const land = css.match(/\.rw-home-map-land\{fill:(#[0-9a-f]{6});stroke:(#[0-9a-f]{6})/);
  assert.ok(land, 'land has a solid fill and a coast line');
  assert.ok(ratio(land[1], LIGHT_PAGE) > 1.1, 'land differs from the sea');
  assert.ok(ratio(land[2], land[1]) >= 3, 'coast line ≥ 3:1 on land (WCAG 1.4.11)');
  assert.match(css, /\.rw-home-map-israel\{fill:rgba\(10,102,64,\.\d+\);stroke:#0a6640/);
});

test('shadows stay dark and get lighter instead of turning into a white glow', () => {
  const { tokens } = tokenizeColors('a{box-shadow:0 8px 24px rgba(0,0,0,.5);color:#000}');
  assert.deepEqual(tokens.get('--rwc-sh-00000080'), { dark: 'rgba(0,0,0,.5)', light: 'rgba(0,0,0,.2)' });
  assert.ok(luminance(rgb(tokens.get('--rwc-000000').light)) > 0.75, 'plain black text turns light');
});

test('colours inside SVG data URIs have a light override', () => {
  const overrides = read('src/styles/theme-light.css');
  for (const uri of assembleStyles().match(/url\("data:[^"]*"\)/g) || [])
    for (const [, hex] of uri.matchAll(/%23([0-9a-fA-F]{6})/g))
      assert.ok(overrides.includes('%23' + lightHex('#' + hex).slice(1)), '#' + hex + ' in a data URI');
});

// ---- boot script --------------------------------------------------------
function boot({ device = 'dark', stored = {}, blocked = false } = {}) {
  const store = new Map(Object.entries(stored));
  const changes = [];
  const media = { matches: device === 'light', addEventListener: (e, fn) => changes.push(fn) };
  const el = () => ({
    attrs: {},
    setAttribute(k, v) {
      this.attrs[k] = v;
    },
    removeAttribute(k) {
      delete this.attrs[k];
    },
  });
  const meta = el(),
    html = el();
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
    '(' + rwThemeBoot.toString() + ')(win, doc, keys, "#07110d", ' + JSON.stringify(LIGHT_PAGE) + ')',
    { win, doc, keys: { theme: THEME_KEY, text: TEXT_KEY } },
  );
  const flip = matches => {
    media.matches = matches;
    changes.forEach(fn => fn());
  };
  return {
    api: win.rwTheme,
    theme: () => html.attrs['data-theme'],
    size: () => html.attrs['data-text-size'],
    meta,
    store,
    flip,
  };
}

test('boot: no choice → the device theme, following the device live; normal text', () => {
  const dark = boot({ device: 'dark' });
  assert.equal(dark.theme(), 'dark');
  assert.equal(dark.size(), undefined);
  assert.equal(dark.meta.attrs.content, '#07110d');
  assert.deepEqual({ ...dark.api.state() }, { theme: 'dark', choice: 'system', size: '0' });
  const light = boot({ device: 'light' });
  assert.equal(light.theme(), 'light');
  assert.equal(light.meta.attrs.content, LIGHT_PAGE);
  light.flip(false);
  assert.equal(light.theme(), 'dark');
});

test('boot: stored choices apply before paint and the device no longer moves the theme', () => {
  const s = boot({ device: 'dark', stored: { [THEME_KEY]: 'light', [TEXT_KEY]: '2' } });
  assert.equal(s.theme(), 'light');
  assert.equal(s.size(), '2');
  s.flip(false);
  assert.equal(s.theme(), 'light');
  const junk = boot({ device: 'light', stored: { [THEME_KEY]: 'junk', [TEXT_KEY]: '9' } });
  assert.deepEqual({ ...junk.api.state() }, { theme: 'light', choice: 'system', size: '0' });
});

test('boot: light, dark and «как на устройстве»; three text sizes; listeners hear each change', () => {
  const s = boot({ device: 'dark' });
  const seen = [];
  s.api.subscribe(x => seen.push(x.theme + '/' + x.choice + '/' + x.size));
  s.api.set('light');
  assert.equal(s.store.get(THEME_KEY), 'light');
  s.api.set('dark');
  assert.equal(s.store.get(THEME_KEY), 'dark', 'an explicit dark is kept even on a dark device');
  s.flip(true);
  assert.equal(s.theme(), 'dark');
  s.api.set('system');
  assert.equal(s.store.has(THEME_KEY), false);
  assert.equal(s.theme(), 'light', 'follows the device again');
  s.api.setSize('1');
  assert.equal(s.size(), '1');
  assert.equal(s.store.get(TEXT_KEY), '1');
  s.api.setSize('0');
  assert.equal(s.size(), undefined);
  assert.equal(s.store.has(TEXT_KEY), false);
  s.api.set('purple');
  s.api.setSize('7');
  assert.deepEqual(seen, [
    'light/light/0',
    'dark/dark/0',
    'light/system/0',
    'light/system/1',
    'light/system/0',
  ]);
});

test('boot: blocked storage still switches the open page', () => {
  const s = boot({ device: 'dark', blocked: true });
  s.api.set('light');
  s.api.setSize('2');
  assert.equal(s.theme(), 'light');
  assert.equal(s.size(), '2');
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
    /'documents', 'ops\.html'\), 'utf8'\),\s*out = withIcons\(versionDocument\(html\)\);/,
  );
});

test('404 page: its own light palette follows the site palette', () => {
  const html = read('documents/404.html');
  const vars = s => Object.fromEntries([...s.matchAll(/--(\w+):(#[0-9a-f]{6})/g)].map(m => [m[1], m[2]]));
  const dark = vars(html.match(/:root\{[^}]*\}/)[0]);
  const light = vars(html.match(/html\[data-theme="light"\]\{[^}]*\}/)[0]);
  assert.deepEqual(Object.keys(light), Object.keys(dark));
  for (const k of Object.keys(dark)) assert.equal(light[k], lightHex(dark[k]), k);
});

// ---- header panel -------------------------------------------------------
const header = read('src/components/Header/Header.js')
  .replace(/^import\s+[^\n]+\n/gm, '')
  .replace(/^export /gm, '');
function panel(he, api, open) {
  const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat() });
  let call = 0;
  const ctx = {
    h,
    UI_HE: he,
    // First useState is the settings state, the second the open flag.
    useState: v => [call++ === 1 ? open : v, () => {}],
    useRef: v => ({ current: v }),
    useEffect: () => {},
    UiIcon: 'UiIcon',
    window: { rwTheme: api },
  };
  vm.runInNewContext(header + '\nthis.view = DisplaySettings({ he: ' + he + ' });', ctx);
  return ctx.view;
}
const all = node => {
  const out = [];
  const walk = n => {
    if (n && typeof n === 'object') {
      out.push(n);
      (n.children || []).forEach(walk);
    }
  };
  walk(node);
  return out;
};
const textOf = n => (typeof n === 'string' ? n : (n.children || []).map(textOf).join(''));

for (const he of [false, true])
  test(`${he ? 'HE' : 'RU'}: the gear panel offers three themes and three text sizes, in the page language`, () => {
    const calls = [];
    const api = {
      state: () => ({ theme: 'dark', choice: 'system', size: '1' }),
      set: c => calls.push('theme:' + c),
      setSize: s => calls.push('size:' + s),
      subscribe: () => () => {},
    };
    const closed = panel(he, api, false);
    const toggle = all(closed).find(n => n.props.className === 'rw-view-toggle');
    assert.equal(toggle.type, 'button');
    assert.equal(toggle.props['aria-expanded'], 'false');
    assert.equal(toggle.props['aria-label'], toggle.props.title);
    assert.equal(toggle.children[0].props.name, 'settings', 'a gear, not «Aa» (owner 23.12)');
    assert.equal(
      all(closed).some(n => n.props.className === 'rw-view-panel'),
      false,
    );

    const view = panel(he, api, true);
    const box = all(view).find(n => n.props.className === 'rw-view-panel');
    assert.equal(box.props.dir, he ? 'rtl' : 'ltr');
    const text = textOf(box);
    assert.doesNotMatch(text, he ? /[А-яЁё]/ : /[\u0590-\u05FF]/, 'no other language in the panel');
    const options = all(box).filter(n => n.type === 'button');
    assert.equal(options.length, 6);
    assert.deepEqual(
      options.map(o => o.props['aria-pressed']),
      ['false', 'false', 'true', 'false', 'true', 'false'],
      'device theme and «large» are the current choices',
    );
    options.forEach(o => o.props.onClick());
    assert.deepEqual(calls, ['theme:light', 'theme:dark', 'theme:system', 'size:0', 'size:1', 'size:2']);
    for (const o of options.slice(3)) assert.ok(o.props['aria-label'], 'size buttons are named');
    assert.equal(panel(he, undefined, false), null, 'no boot script → no button');
  });

test('header panel: 44px button before the language switch, 48px options, header text capped at +15%', () => {
  const css = read('src/components/Header/Header.css');
  assert.match(css, /\.rw-view-toggle \{[^}]*width: 44px;[^}]*height: 44px;/);
  assert.match(css, /\.rw-view-option \{[^}]*min-height: 48px;/);
  assert.match(
    css,
    /\.rw-global-header,\n\.rw-tabbar \{\n  --rw-text: min\(var\(--rw-text-root, 1\), 1\.15\);/,
  );
  assert.match(header, /h\(DisplaySettings, \{ he \}\),\s*h\(\s*'div',\s*\{ className: 'rw-site-language'/);
});

test('large-text fixes apply only when a larger size is chosen and come last', () => {
  const fixes = read('src/styles/text-size.css');
  const rules = fixes.replace(/\/\*[\s\S]*?\*\//g, '').match(/[^{}]+(?=\{)/g);
  assert.ok(rules.length >= 4);
  for (const sel of rules.flatMap(r => r.split(/,(?![^()]*\))/)))
    assert.match(sel.trim(), /^html\[data-text-size\] /, sel);
  assert.ok(buildAppCss().endsWith(fixes));
});
