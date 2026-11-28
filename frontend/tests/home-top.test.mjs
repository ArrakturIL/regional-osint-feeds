// 28.11 (owner, redesign step 2, map variant Б): the home top says who we are
// over a map of the region; the six «Необычная активность» regions are points
// that light up when their level is above «как обычно».
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { RW_MAP_REGIONS, RW_MAP_ISRAEL, RW_MAP_LAND } from '../src/components/HomeTop/regionMapData.js';

// Tension.js imports the browser runtime; its label table is read as text.
const tensionSrc = readFileSync(new URL('../src/components/Tension/Tension.js', import.meta.url), 'utf8');
const TENSION_L = vm.runInNewContext(
  '(' +
    tensionSrc.slice(
      tensionSrc.indexOf('{', tensionSrc.indexOf('export const TENSION_L')),
      tensionSrc.indexOf('\n};', tensionSrc.indexOf('export const TENSION_L')) + 2,
    ) +
    ')',
);
const src = readFileSync(new URL('../src/components/HomeTop/HomeTop.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\n/gm, '')
  .replace(/^export /gm, '');
const text = n => (n == null ? '' : typeof n === 'string' ? n : (n.children || []).map(text).join(''));
const all = (n, f, out = []) => {
  if (n && typeof n === 'object') {
    if (f(n)) out.push(n);
    (n.children || []).forEach(c => all(c, f, out));
  }
  return out;
};
const render = (he, tension) => {
  const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity) });
  const ctx = {
    UI_HE: he,
    h,
    t: (tag, cls, ...c) => h(tag, { className: cls }, ...c),
    fmtTime: () => '16:00',
    TENSION_L,
    tensionReason: d =>
      d.indicator === 'sar_dark_vessels'
        ? 'Судов с выключенным маячком — в 1,5 раза больше, чем неделю назад'
        : d.indicator,
    RW_MAP_W: 600,
    RW_MAP_H: 390,
    RW_MAP_LAND,
    RW_MAP_ISRAEL,
    RW_MAP_REGIONS,
    document: { getElementById: () => null },
  };
  ctx.__t = tension;
  vm.runInNewContext(src + '\nthis.out = HomeTop({ tension: this.__t });', ctx);
  return ctx.out;
};
const region = (id, level) => ({
  id,
  level,
  details: level > 1 ? [{ indicator: 'sar_dark_vessels', value: 1.5, rule: 1.3 }] : [],
});
const ids = ['israel', 'lebanon_syria', 'iran', 'gulf', 'red_sea', 'iraq'];

test('one line says who we are, in both languages', () => {
  assert.match(text(render(false, null)), /Израиль и Ближний Восток\.События и аналитика\./);
  assert.match(text(render(true, null)), /ישראל והמזרח התיכון\.אירועים וניתוחים\./);
});

test('a deviating region lights its point and is named; calm says so', () => {
  const hot = render(false, { as_of: 'x', regions: ids.map(id => region(id, id === 'gulf' ? 2 : 1)) });
  const lit = all(hot, n => /rw-home-map-point--hot/.test(n.props?.className || ''));
  assert.equal(lit.length, 1);
  assert.match(
    text(hot),
    /Необычная активность: Залив: судов с выключенным маячком — в 1,5 раза больше, чем неделю назад/,
  );
  const calm = render(false, { as_of: 'x', regions: ids.map(id => region(id, 1)) });
  assert.equal(all(calm, n => /--hot/.test(n.props?.className || '')).length, 0);
  assert.match(text(calm), /Во всех шести регионах — как обычно/);
  assert.match(text(render(true, { regions: ids.map(id => region(id, 1)) })), /בכל ששת האזורים — כרגיל/);
});

test("the map carries all six regions and Israel's outline", () => {
  assert.deepEqual(Object.keys(RW_MAP_REGIONS).sort(), [...ids].sort());
  assert.ok(RW_MAP_ISRAEL.startsWith('M') && RW_MAP_LAND.length > 1000);
  for (const [x, y] of Object.values(RW_MAP_REGIONS)) assert.ok(x > 0 && x < 600 && y > 0 && y < 390);
  const out = render(false, null);
  assert.equal(all(out, n => n.tag === 'circle').length, 12);
  assert.equal(
    all(out, n => /rw-home-top-status/.test(n.props?.className || '')).length,
    0,
    'no data, no status line',
  );
});
