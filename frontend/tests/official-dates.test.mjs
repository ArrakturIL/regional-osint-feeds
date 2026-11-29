// 29.11 (GPT audit): every official item names the date it shows.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/Official/OfficialGroup.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\n/gm, '')
  .replace(/^export /gm, '');
const load = he => {
  const ctx = {
    UI_HE: he,
    h: () => null,
    t: () => null,
    Card: null,
    External: null,
    fmtTime: x => 'T' + x.slice(11, 16),
    Intl,
  };
  vm.runInNewContext(src + '\nthis.f = officialDates; this.c = checkedLine;', ctx);
  return ctx;
};

test('RU: published / updated / revised / valid until / no date', () => {
  const { f } = load(false);
  assert.deepEqual(
    [
      ...f({
        published: '2026-05-12T13:42:06Z',
        revised: '2026-11-16T07:43:00Z',
        valid_until: '2027-01-31T21:00:00Z',
        active: true,
        date_kind: 'published',
      }),
    ],
    ['Опубликовано 12 мая 2026', 'Пересмотрено 16 ноября 2026', 'Действует до 31 января 2027'],
  );
  assert.deepEqual(
    [...f({ published: '2026-11-18T16:36:20Z', date_kind: 'updated' })],
    ['Обновлено 18 ноября 2026'],
  );
  assert.deepEqual([...f({ published: null, active: true })], ['Дата выпуска не указана', 'Действует']);
  assert.deepEqual([...f({})], []);
});

test('HE labels, and the layer says when it was checked', () => {
  const { f, c } = load(true);
  assert.match(f({ published: '2026-11-18T16:36:20Z', date_kind: 'updated' })[0], /^עודכן /);
  assert.equal(
    c(
      [
        { id: 'marad_official', succeededAt: '2026-11-29T20:40:00.000Z' },
        { id: 'x', succeededAt: '2026-11-29T21:00:00.000Z' },
      ],
      ['marad_official'],
      true,
    ),
    'נבדק: T20:40',
  );
  assert.equal(c([], ['marad_official'], true), '');
});
