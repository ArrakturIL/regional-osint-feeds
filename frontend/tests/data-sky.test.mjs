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
  vm.runInNewContext(src + '\nthis.out={EasaCard,skyCountries};', ctx);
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
  const { EasaCard } = load(false);
  const out = EasaCard({ data });
  const s = text(out);
  assert.match(s, /Действующие предупреждения над: Иран, Бахрейн, Кувейт, Катар, Оман, ОАЭ/);
  assert.equal((s.match(/Иран/g) || []).length, 3, 'once in the lead line, twice in the list');
  assert.match(s, /Все бюллетени \(3\)/);
  assert.doesNotMatch(s, /Тегеран|В выборке|Медиана|Airspace of/);
});

test('HE: Hebrew country names, no Cyrillic or Latin country names', () => {
  const { EasaCard } = load(true);
  const s = text(EasaCard({ data }));
  assert.match(s, /איראן/);
  assert.match(s, /איחוד האמירויות/);
  assert.doesNotMatch(s, /[А-Яа-я]|Iran|Airspace/);
});

test('no active bulletins: one honest line; unverified EASA is said so', () => {
  const { EasaCard } = load(false);
  assert.match(
    text(EasaCard({ data: { signals: [] } })),
    /Действующих бюллетеней EASA по региону сейчас нет/,
  );
  assert.match(
    text(EasaCard({ data: { signals: [], sources: [{ id: 'easa', state: 'error' }] } })),
    /не удалось проверить/,
  );
});

// 30.11 (owner): «Небо» became the EASA card of «Предупреждения», next to
// the FCDO and State Department travel advice, each with what it is.
test('Warnings: three bodies with an explanation, country names and the State level in words', () => {
  const h = (tag, props, ...children) => ({ tag, props: props || {}, children: children.flat(Infinity) });
  const ctx = {
    UI_HE: false,
    h,
    t: (tag, cls, ...c) => h(tag, { className: cls }, ...c),
    External: 'a',
    Head: 'head',
    Intl,
  };
  vm.runInNewContext(src + '\nthis.out={Warnings,stateAdvice};', ctx);
  const { Warnings, stateAdvice } = ctx.out;
  assert.deepEqual(
    { ...stateAdvice({ title: 'United Arab Emirates - Level 3: Reconsider Travel' }) },
    { country: 'United Arab Emirates', level: 3 },
  );
  // Components render lazily (h(EasaCard,…)); expand function tags for text.
  const expand = n =>
    n && typeof n.tag === 'function'
      ? expand(n.tag(n.props))
      : n && n.children
        ? { ...n, children: n.children.map(expand) }
        : n;
  const out = expand(
    Warnings({
      aviation: data,
      advisories: {
        fcdo: [
          {
            title: 'Israel travel advice',
            url: 'https://www.gov.uk/foreign-travel-advice/israel',
            published: '2026-11-30T14:37:39Z',
            description: 'Updated information.',
          },
        ],
        state: [
          {
            title: 'United Arab Emirates - Level 3: Reconsider Travel',
            url: 'https://travel.state.gov/x',
            published: '2026-10-23T00:00:00Z',
          },
        ],
      },
    }),
  );
  const s = text(out);
  assert.equal(out.children[0].props.title, 'Предупреждения');
  assert.match(s, /не закрытие неба/);
  assert.match(s, /Израиль/);
  assert.match(s, /Что изменилось \(на английском\): Updated information\./);
  assert.match(s, /ОАЭ/);
  assert.match(s, /Уровень 3 из 4: пересмотрите поездку/);
  assert.equal(out.props.id, 'warnings');
});
