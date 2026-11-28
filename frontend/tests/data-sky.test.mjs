// 29.11 (owner): /data «Небо» keeps only the verified EASA fact — where airlines
// are warned about airspace risk — in reader words, with the list behind a tap.
// Per-region civil ADS-B counts are gone (noise; military aircraft already
// feed «Необычная активность»).
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/Aviation/AviationExplained.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\n/gm, '')
  .replace(/^export /gm, '');
const text = n => (n == null ? '' : typeof n === 'string' ? n : (n.children || []).map(text).join(''));
const load = he => {
  const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity) });
  const ctx = {
    UI_HE: he,
    h,
    t: (tag, cls, ...c) => h(tag, { className: cls }, ...c),
    External: 'a',
    Head: 'head',
    Intl,
  };
  vm.runInNewContext(src + '\nthis.out={AviationExplainedV2,skyCountries};', ctx);
  return ctx.out;
};
const bulletin = (id, region) => ({
  id,
  category: 'official_aviation_advisory',
  title: 'EASA: Airspace of ' + region,
  region,
  valid_until: '2027-04-30T23:59:59.000Z',
  source: { url: 'https://www.easa.europa.eu/x' },
});
const data = {
  display_policy: 'show',
  measurements: [{ area: 'tehran', current_count: 0, usual_count: 0 }],
  signals: [
    bulletin('easa:1', 'Iran'),
    bulletin('easa:2', 'Bahrain, Kuwait, Qatar, Oman, United Arab Emirates'),
    bulletin('easa:3', 'Iran'),
  ],
};

test('RU: one line of countries in reader words, list behind a tap, no ADS-B counts', () => {
  const { AviationExplainedV2 } = load(false);
  const out = AviationExplainedV2({ data });
  const s = text(out);
  assert.match(s, /EASA предупреждает о рисках над: Иран, Бахрейн, Кувейт, Катар, Оман, ОАЭ/);
  assert.equal((s.match(/Иран/g) || []).length, 3, 'once in the lead line, twice in the list');
  assert.match(s, /Все бюллетени \(3\)/);
  assert.doesNotMatch(s, /Тегеран|В выборке|Медиана|Airspace of/);
});

test('HE: Hebrew country names, no Cyrillic or Latin country names', () => {
  const { AviationExplainedV2 } = load(true);
  const s = text(AviationExplainedV2({ data }));
  assert.match(s, /איראן/);
  assert.match(s, /איחוד האמירויות/);
  assert.doesNotMatch(s, /[А-Яа-я]|Iran|Airspace/);
});

test('no active bulletins: one honest line; unverified EASA is said so', () => {
  const { AviationExplainedV2 } = load(false);
  assert.match(
    text(AviationExplainedV2({ data: { signals: [] } })),
    /Действующих бюллетеней EASA по региону сейчас нет/,
  );
  assert.match(
    text(AviationExplainedV2({ data: { signals: [], sources: [{ id: 'easa', state: 'error' }] } })),
    /не удалось проверить/,
  );
});
