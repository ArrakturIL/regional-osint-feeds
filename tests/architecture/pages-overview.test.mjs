import test from 'node:test';
import assert from 'node:assert/strict';
import { assembleOverview, overviewFromD1 } from '../../backend/pages/src/api/overview.js';
import * as indexReader from '../../backend/pages/src/api/tension.js';
import { d1 } from './editor-d1-fixture.mjs';
const timestamp = 1794689958000;
const fixtureEvents = [
  {
    event_id: 'first',
    updated_at_ms: timestamp,
    payload: JSON.stringify({ title_ru: 'Заявление', summary_ru: 'Независимого подтверждения нет' }),
  },
  { event_id: 'second', updated_at_ms: timestamp - 2000, payload: 'not-json' },
];
const fixtureSources = [
  {
    source: 'adsb',
    attempted_at: timestamp,
    succeeded_at: timestamp,
    state: 'partial',
    detail: 'Coverage is limited',
  },
  { source: 'ais', attempted_at: timestamp, succeeded_at: timestamp, state: 'ok', detail: null },
  { source: 'centcom', attempted_at: timestamp, succeeded_at: null, state: 'retired', detail: 'obsolete' },
  { source: 'ioda', attempted_at: timestamp, succeeded_at: null, state: 'empty', detail: null },
];
test('normal response preserves all API fields and does not call empty data risk-free', () => {
  const v = assembleOverview({
    latestRun: { outcome: 'no_alert', recorded_at_ms: timestamp },
    eventRows: fixtureEvents,
    statusRows: fixtureSources,
    nowMs: timestamp,
  });
  assert.deepEqual(Object.keys(v), [
    'generatedAt',
    'analysis',
    'events',
    'sources',
    'tension',
    'available',
    'total',
  ]);
  assert.equal(v.analysis.state, 'normal');
  assert.equal(v.analysis.badge, 'БЕЗ НОВЫХ ПРЕДУПРЕЖДЕНИЙ');
  assert.equal(v.events[0].description, 'Независимого подтверждения нет');
  assert.equal(v.events[1].title, 'Событие');
  assert.equal(v.events[1].description, '');
  assert.equal(v.total, 3);
  assert.equal(v.available, 2);
  assert.equal(v.sources.find(x => x.id === 'adsb').label, 'ADS-B');
  assert.equal(v.sources.find(x => x.id === 'ioda').state, 'empty');
  assert.equal(v.sources.find(x => x.id === 'ais').description, '');
  assert.equal(v.generatedAt, new Date(timestamp).toISOString());
});
test('alert state requires attention, not a false all-clear', () => {
  const v = assembleOverview({
    latestRun: { outcome: 'alert', recorded_at_ms: timestamp },
    eventRows: fixtureEvents,
  });
  assert.equal(v.analysis.state, 'attention');
  assert.equal(v.analysis.badge, 'ТРЕБУЕТ ВНИМАНИЯ');
  assert.ok(v.analysis.description.includes('Не все сведения подтверждены'));
});
test('missing monitoring outcome never produces false reassurance', () => {
  const v = assembleOverview({
    latestRun: null,
    statusRows: [{ source: 'test', state: 'unknown', attempted_at: null }],
  });
  assert.equal(v.analysis.state, 'unknown');
  assert.equal(v.analysis.time, null);
  assert.equal(v.available, 0);
});
test('D1 read-only aggregator uses three production tables plus the tension index', async () => {
  const seen = [],
    db = {
      prepare(sql) {
        seen.push(sql);
        return { sql };
      },
      async batch(queries) {
        return [
          { results: [{ outcome: 'alert', recorded_at_ms: timestamp }] },
          { results: fixtureEvents },
          { results: fixtureSources },
        ];
      },
    };
  const v = await overviewFromD1({ DB: db }, timestamp);
  assert.equal(seen.length, 4);
  assert.deepEqual(
    seen.map(x => x.split(' FROM ')[1].split(' ')[0]),
    ['monitor_runs', 'monitor_events', 'source_status', 'tension_hours'],
  );
  assert.equal(v.tension, null, 'the mock has no tension row: null, not an error');
  assert.equal(v.analysis.state, 'attention');
  assert.equal(v.total, 3);
});
test('21.11: ?lang=he carries the analysis time and state only, no Russian events or labels', () => {
  const v = assembleOverview({
    latestRun: { outcome: 'alert', recorded_at_ms: timestamp },
    eventRows: fixtureEvents,
    statusRows: [{ source: 'adsb', state: 'ok', attempted_at: null }],
    lang: 'he',
  });
  assert.deepEqual(Object.keys(v.analysis).sort(), ['state', 'time']);
  assert.equal(v.analysis.state, 'attention');
  assert.deepEqual(v.events, []);
  assert.doesNotMatch(JSON.stringify(v), /[Ѐ-ӿ]/u, 'no Cyrillic in the HE overview');
});
test('tension index (21.11): codes and numbers only; a missing table gives null, not an error', async () => {
  const index = {
    hour_ms: timestamp,
    level: 3,
    calibrating: true,
    baseline_days: 11,
    regions: [
      {
        id: 'gulf',
        level: 3,
        families: ['air', 'news'],
        flagged: [{ indicator: 'mil_aircraft', family: 'air', value: 9, p95: 4, median: 2 }],
        coverage: { seen: 7, total: 9 },
      },
    ],
  };
  const v = assembleOverview({ latestRun: null, tension: index, lang: 'he' });
  assert.deepEqual(v.tension.regions[0], {
    id: 'gulf',
    level: 3,
    families: ['air', 'news'],
    signals: ['mil_aircraft'],
    details: [{ indicator: 'mil_aircraft', value: 9, p95: 4, median: 2 }],
    coverage: { seen: 7, total: 9 },
  });
  assert.equal(v.tension.calibrating, true);
  assert.equal(assembleOverview({}).tension, null);
});

test('seven-day observation window follows Israel time and chooses the first tied qualifying hour', async t => {
  const db = d1();
  t.after(() => db.raw.close());
  db.raw.exec('CREATE TABLE tension_hours(hour_ms INTEGER PRIMARY KEY, index_json TEXT)');
  const snapshot = (at, level, seen, family) => {
    db.raw.prepare('INSERT INTO tension_hours VALUES(?,?)').run(
      Date.parse(at),
      JSON.stringify({
        calibrating: true,
        regions: [
          {
            id: 'israel',
            level,
            coverage: { seen, total: 6 },
            families: family ? [family] : [],
            flagged: family
              ? [{ indicator: 'news_events', family, value: 12, p95: 5, median: 3, internal: 'not public' }]
              : [],
          },
        ],
      }),
    );
  };
  snapshot('2026-12-02T20:00:00Z', 1, 6);
  snapshot('2026-12-02T21:00:00Z', 2, 4, 'news');
  snapshot('2026-12-02T22:00:00Z', 3, 3, 'news'); // Midnight on 03.12 in Israel.
  snapshot('2026-12-02T23:00:00Z', 3, 6, 'news');
  snapshot('2026-12-03T00:00:00Z', 4, 0); // Explicitly no observations: not a peak.
  snapshot('2026-12-01T15:00:00Z', 1, 6); // Actually observed and calm.
  const result = await indexReader.readTensionHistory(db, Date.parse('2026-12-03T03:30:00Z'));
  const days = result.regions.israel;
  assert.equal(days.length, 7);
  assert.equal(days[0].day, '2026-12-03');
  assert.equal(days[0].partial, true);
  assert.equal(days[0].hours, 2);
  assert.equal(days[0].peak.as_of, '2026-12-02T22:00:00.000Z');
  assert.equal(days[0].peak.calibrating, true);
  assert.deepEqual(days[0].peak.coverage, { seen: 3, total: 6 });
  assert.deepEqual(days[0].peak.details, [{ indicator: 'news_events', value: 12, p95: 5, median: 3 }]);
  assert.equal(days[1].peak.level, 2);
  assert.equal(days[2].peak, null);
  assert.equal(days[2].hours, 1);
  assert.equal(days[3].peak, null);
  assert.equal(days[6].day, '2026-11-27');
});

test('27–30.11 Israel history ignores threshold equality and keeps the first real above-normal hour', async t => {
  const db = d1();
  t.after(() => db.raw.close());
  db.raw.exec('CREATE TABLE tension_hours(hour_ms INTEGER PRIMARY KEY, index_json TEXT)');
  const put = (at, level, flagged) =>
    db.raw.prepare('INSERT INTO tension_hours VALUES(?,?)').run(
      Date.parse(at),
      JSON.stringify({
        calibrating: true,
        regions: [
          {
            id: 'israel',
            level,
            coverage: { seen: 7, total: 7 },
            families: [...new Set(flagged.map(s => s.family))],
            flagged,
          },
        ],
      }),
    );
  const notice = value => ({ indicator: 'official_notice', family: 'official', rule: 1, value });
  put('2026-11-27T10:00:00Z', 1, []);
  put('2026-11-28T10:00:00Z', 1, []);
  put('2026-11-29T10:00:00Z', 2, [notice(1)]);
  // Two actual 30.11 observations from the screenshot investigation.
  put('2026-11-29T22:00:00Z', 2, [notice(1)]);
  put('2026-11-30T17:00:00Z', 2, [notice(2)]);
  put('2026-11-30T18:00:00Z', 2, [notice(2)]);
  // An equal-to-rule flag alongside an observed anomaly must not inflate the family count.
  put('2026-12-01T10:00:00Z', 3, [
    notice(1),
    { indicator: 'gdelt_conflict', family: 'news', value: 12, p95: 5, median: 3 },
  ]);
  const result = await indexReader.readTensionHistory(db, Date.parse('2026-12-03T03:30:00Z'));
  const days = Object.fromEntries(result.regions.israel.map(d => [d.day, d]));
  for (const day of ['2026-11-27', '2026-11-28', '2026-11-29']) assert.equal(days[day].peak, null);
  assert.equal(days['2026-11-30'].peak.as_of, '2026-11-30T17:00:00.000Z');
  assert.deepEqual(days['2026-11-30'].peak.details, [{ indicator: 'official_notice', rule: 1, value: 2 }]);
  assert.deepEqual(days['2026-12-01'].peak.families, ['news']);
  assert.deepEqual(
    days['2026-12-01'].peak.details.map(x => x.indicator),
    ['gdelt_conflict'],
  );
});
