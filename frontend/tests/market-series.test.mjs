// STATUS #10: Polymarket series, localized titles and readable numbers (RU/HE).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rwMarketSeries,
  rwMarketTitle,
  rwMarketLabel,
  rwMarketPct,
  rwMarketChange,
  rwMarketMoney,
} from '../src/utils/marketSeries.js';

const mk = (id, question, yes, volume, end, extra = {}) => ({ id, question, yes, volume, end, ...extra });
const live = [
  mk('1', 'US x Iran Effective Ceasefire by November 30?', 0.455, 43855, '2026-11-30T20:00:00Z'),
  mk('2', 'US x Iran Effective Ceasefire by November 22?', 0.33, 110793, '2026-11-22T20:29:00Z'),
  mk('3', 'US x Iran Effective Ceasefire by December 31?', 0.715, 35067, '2026-12-31T20:00:00Z'),
  mk('4', 'Will Mojtaba Khamenei be head of state in Iran end of 2026?', 0.4, 9000, '2026-12-31T00:00:00Z'),
  mk('5', 'Will Reza Pahlavi be head of state in Iran end of 2026?', 0.1, 8000, '2026-12-31T00:00:00Z'),
  mk(
    '6',
    'Will Marco Rubio attend a US x Iran diplomatic meeting by November 30?',
    0.2,
    500,
    '2026-11-30T00:00:00Z',
  ),
  mk(
    '7',
    'Will J.D. Vance attend a US x Iran diplomatic meeting by November 30?',
    0.3,
    400,
    '2026-11-30T00:00:00Z',
  ),
  mk('8', 'Will Tehran host a world expo before 2027?', 0.075, 45873, '2026-12-31T00:00:00Z'),
  mk('9', 'Will Kuwait recognize Israel by December 31?', 0.05, 100, '2026-12-31T00:00:00Z'),
  mk('10', 'Will Kuwait recognize Israel by March 31?', 0.08, 50, '2027-03-31T00:00:00Z'),
];

test('deadline variants become one series ordered by deadline, with a localized title', () => {
  const s = rwMarketSeries(live).find(x => x.key.includes('ceasefire'));
  assert.equal(s.kind, 'deadline');
  assert.deepEqual(
    s.items.map(x => x.m.id),
    ['2', '1', '3'],
  );
  assert.deepEqual(rwMarketTitle(s, false), ['Прекращение огня США–Иран', false]);
  assert.deepEqual(rwMarketTitle(s, true), ['הפסקת אש בין ארה״ב לאיראן', false]);
});

test('person variants become one series ordered by estimate; names are row labels', () => {
  const series = rwMarketSeries(live);
  const head = series.find(x => x.kind === 'head');
  assert.deepEqual(
    head.items.map(x => x.label),
    ['Mojtaba Khamenei', 'Reza Pahlavi'],
  );
  assert.equal(rwMarketTitle(head, false)[0], 'Кто возглавит Иран к концу 2026');
  const attend = series.find(x => x.kind === 'attend');
  assert.deepEqual(
    attend.items.map(x => x.label),
    ['J.D. Vance', 'Marco Rubio'],
  );
  assert.match(rwMarketTitle(attend, false)[0], /^Кто придёт на встречу США–Иран до 30 нояб/);
});

test('unknown questions keep the original text and are marked as original', () => {
  const series = rwMarketSeries(live);
  const single = series.find(x => x.items[0].m.id === '8');
  assert.deepEqual(rwMarketTitle(single, false), ['Will Tehran host a world expo before 2027?', true]);
  const odd = rwMarketSeries([
    mk('a', 'Will Tehran host a world expo by June 30, 2027?', 0.1, 5, '2027-06-30T00:00:00Z'),
    mk('b', 'Will Tehran host a world expo by March 31, 2027?', 0.1, 5, '2027-03-31T00:00:00Z'),
  ])[0];
  assert.deepEqual(rwMarketTitle(odd, true), ['Will Tehran host a world expo …?', true]);
});

// 29.12: every question on /data that day, one per wording. 31 of 40 cards were in English.
const D = '2027-01-01T04:59:00Z';
const QUESTIONS = [
  'Will the U.S. invade Iran before 2027?',
  'Will the U.S. invade Iran by June 30, 2027?',
  'US x Iran effective ceasefire continues through January 31, 2027?',
  'Israel x Iran ceasefire continues through March 31, 2027?',
  'US-Iran Final Nuclear Deal by December 31, 2026?',
  'US-Iran Nuclear Deal by June 30, 2027?',
  ' Iran agrees to end enrichment of uranium by December 31?',
  'Iran agrees to surrender enriched uranium stockpile by December 31, 2026?',
  'Will the US officially declare war on Iran by December 31, 2026?',
  'Iran full airspace closure by December 31?',
  'Will Hezbollah target Israel by December 31, 2026?',
  'Will Reza Pahlavi visit Iran by June 30, 2027?',
  'Will Reza Pahlavi enter Iran by December 31?',
  'Will a 1+ Year Enrichment Moratorium be in a US-Iran deal in 2026?',
  'Will Dilution of Iranian Uranium be in a US-Iran deal in 2026?',
  'Will any Uranium Enrichment % Cap (1+ Year) be in a US-Iran deal in 2026?',
  'Will a ≤5% Uranium Enrichment Cap (1+ Year) be in a US-Iran deal in 2026?',
  'Will Iran Reconstruction Funding be in a US-Iran deal in 2026?',
  'Will a US-Iran deal in 2026 include Surrender of Iranian Enriched Uranium?',
  'Will Saudi Arabia recognize Israel by December 31, 2027?',
  'Will Afghanistan recognize Israel by December 31, 2027?',
  'Mohammed Ghalibaf out as Speaker of Iran Parliament by December 31, 2026?',
  'Will Israel pass a two-or-more-year national budget by May 9, 2027?',
  'Will Israel pass a one-year national budget by May 9, 2027?',
  'Will there be no Head of State in Iran end of 2026?',
  'Will Mojtaba Khamenei be head of state in Iran end of 2026?',
  'Next US-Iran senior diplomatic meeting by December 31, 2026?',
  'US-Iran Hormuz Agreement by March 31, 2027?',
  'Will Donald Trump attend a US x Iran diplomatic meeting by December 31, 2026?',
];
test('29.12: every live question is translated, alone and in a series, RU and HE', () => {
  const alone = QUESTIONS.map((q, i) => rwMarketSeries([mk(String(i), q, 0.1, 1, D)])[0]);
  const all = rwMarketSeries(QUESTIONS.map((q, i) => mk(String(i), q, 0.1, 1, D)));
  for (const s of [...alone, ...all])
    for (const he of [false, true]) {
      const [title, original] = rwMarketTitle(s, he);
      const texts = [title];
      if (s.items.length > 1 && s.items[0].label)
        for (const it of s.items) {
          const [text, raw] = rwMarketLabel(s, it.label, he);
          assert.equal(raw, false, it.label);
          texts.push(text);
        }
      assert.equal(original, false, s.items[0].m.question);
      for (const text of texts) {
        assert.doesNotMatch(text, he ? /[Ѐ-ӿ]/ : /[א-ת]/, text);
        assert.doesNotMatch(text, /[A-Za-z]/, text);
      }
    }
});

test('29.12: variants of one question share a card', () => {
  const all = rwMarketSeries(QUESTIONS.map((q, i) => mk(String(i), q, 0.1, 1, D)));
  const size = kind => all.find(x => x.kind === kind)?.items.length;
  assert.equal(size('terms'), 6);
  assert.equal(size('recognize'), 2);
  assert.equal(size('budget'), 2);
  assert.equal(size('head'), 2, '«no head of state» sits with the candidates');
  assert.equal(all.find(x => /invade/.test(x.key)).items.length, 2);
});

test('29.12: a lone market names its deadline or person in the title', () => {
  const title = (q, he) => rwMarketTitle(rwMarketSeries([mk('x', q, 0.1, 1, D)])[0], he)[0];
  assert.match(title('Will Hezbollah target Israel by December 31, 2027?', false), /^Удар Хезболлы по Израилю до 31 дек/);
  assert.match(
    title('Will Saudi Arabia recognize Israel by December 31, 2027?', false),
    /^Кто признает Израиль до 31 дек.*: Саудовская Аравия$/,
  );
  assert.equal(title('Will Reza Pahlavi be head of state in Iran end of 2026?', false), 'Кто возглавит Иран к концу 2026: Реза Пехлеви');
});

test('an unknown person or country stays in Latin script and is marked as original', () => {
  const s = rwMarketSeries([mk('x', 'Will John Doe be head of state in Iran end of 2027?', 0.1, 1, D)])[0];
  assert.deepEqual(rwMarketLabel(s, 'John Doe', true), ['John Doe', true]);
});

test('series are ordered by total trading volume; every market appears exactly once', () => {
  const series = rwMarketSeries(live);
  assert.equal(series[0].key.includes('ceasefire'), true);
  assert.equal(series.flatMap(s => s.items).length, live.length);
});

test('numbers: locale percent, compact money, change with direction and window; HE has no Cyrillic', () => {
  assert.equal(rwMarketPct(0.455, false), '45,5%');
  assert.equal(rwMarketPct(0.455, true), '45.5%');
  assert.equal(rwMarketPct(undefined, false), '—');
  assert.match(rwMarketMoney(110793, false), /^110,8\s?тыс\.\s?\$$/);
  const m = { changePoints: -3.5, asOf: '2026-11-18T18:13:00Z', comparisonFrom: '2026-11-18T12:13:00Z' };
  assert.deepEqual(rwMarketChange(m, false), { dir: -1, text: '▼ 3,5 п.п. за 6 ч' });
  assert.equal(rwMarketChange({ ...m, changePoints: 0.01 }, false).dir, 0);
  assert.equal(rwMarketChange({}, false), null);
  for (const text of [
    rwMarketChange(m, true).text,
    rwMarketMoney(110793, true),
    ...rwMarketSeries(live).map(s => rwMarketTitle(s, true)[0]),
  ])
    assert.doesNotMatch(text, /[Ѐ-ӿ]/, text);
});

test('deadline row label comes from the question, not from the close timestamp (Nov 30 ≠ Dec 1)', async () => {
  const { rwMarketDeadline } = await import('../src/utils/marketSeries.js');
  assert.equal(
    rwMarketDeadline('Iran full airspace closure by November 30?', '2026-11-30T23:59:00Z', false),
    'до 30 нояб.',
  );
  assert.equal(
    rwMarketDeadline('Iran leadership change by June 30, 2027?', '2027-06-30T23:00:00Z', false),
    'до 30 июн. 2027 г.',
  );
  assert.equal(
    rwMarketDeadline('Will the U.S. invade Iran before 2027?', '2026-12-31T00:00:00Z', false),
    'до 2027 г.',
  );
  assert.equal(
    rwMarketDeadline('Will the U.S. invade Iran before 2027?', '2026-12-31T00:00:00Z', true),
    'עד 2027',
  );
  assert.equal(
    rwMarketDeadline('Israel x Iran ceasefire continues through June 30, 2027?', '2027-07-01T03:59:00Z', false),
    'до 30 июн. 2027 г.',
  );
  // Live 29.12: no year in the question, the market closes after midnight on Jan 1.
  assert.equal(
    rwMarketDeadline('Iran full airspace closure by December 31?', '2029-01-01T04:59:00Z', false),
    'до 31 дек. 2028 г.',
  );
  assert.match(rwMarketDeadline('Odd wording?', '2026-11-22T20:29:00Z', false), /^до 22 нояб/);
});
