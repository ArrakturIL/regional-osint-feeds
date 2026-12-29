// Tension index (owner 21.11): hourly indicators from Monitor observations,
// a 14-day norm, a 1–5 level counted by independent families.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DAY,
  HOUR,
  firmsRegion,
  hourIndex,
  hourValues,
  textRegions,
  MIN_BASELINE_HOURS,
} from '../../backend/editor/src/tension/indicators.mjs';
import { tensionTick } from '../../backend/editor/src/tension/tick.mjs';
import { coreDb, newsDb } from './editor-d1-fixture.mjs';

const H = Date.parse('2026-11-21T18:00:00Z');
const row = (observed_at, payload) => ({ observed_at, payload: JSON.stringify(payload) });
const mil = (at, areas) => row(at, { areas });
const none = () => 'normal';

test('air: military aircraft are a union of ids over 6 h; tankers and airlift by type', () => {
  const data = {
    obs: {
      mil_lol: [
        mil(H - 5 * HOUR, { persian_gulf: { aircraft_ids: ['a', 'b'], types: { K35R: 1, B748: 1 } } }),
        mil(H - HOUR, { persian_gulf: { aircraft_ids: ['b', 'c'], types: { C17: 1, K35R: 1 } } }),
        mil(H - 7 * HOUR, { persian_gulf: { aircraft_ids: ['old'], types: { K35R: 9 } } }),
      ],
    },
    news: [],
  };
  const v = hourValues(H, data, none);
  assert.deepEqual(v.get('gulf:mil_aircraft'), { value: 3, has_data: 1 });
  assert.equal(v.get('gulf:mil_tanker_airlift').value, 2);
  assert.equal(v.get('red_sea:mil_aircraft').value, 0);
});

test('regions: FIRMS cells and free text map to regions in three languages', () => {
  assert.equal(firmsRegion(33, 44), 'iraq');
  assert.equal(firmsRegion(35, 51), 'iran');
  assert.equal(firmsRegion(26, 49), 'gulf');
  assert.equal(firmsRegion(24, 54), 'gulf');
  assert.deepEqual(textRegions('Airspace of the Persian Gulf and Gulf of Oman'), ['gulf']);
  assert.deepEqual(textRegions('Удар по Ирану'), ['iran']);
  assert.deepEqual(textRegions('תקיפה בתימן'), ['red_sea']);
});

test('official: the first import of a source is history; a later revision is a notice', () => {
  const first = H - 5 * DAY;
  const data = {
    obs: {
      fcdo: [
        row(first, { country: 'iran', title: 'Iran travel advice' }),
        row(H - 2 * HOUR, { country: 'israel', title: 'Israel travel advice' }),
      ],
    },
    news: [],
    firstSeen: { fcdo: first },
  };
  const v = hourValues(H, data, none);
  assert.equal(v.get('israel:official_notice').value, 1);
  assert.equal(v.get('iran:official_notice').value, 0);
  assert.deepEqual(v.get('israel:official_notice').refs, [
    { source: 'fcdo', at: H - 2 * HOUR, n: 1, places: ['israel'] },
  ]);
  assert.equal(v.get('iran:official_notice').refs, undefined);
});

test('official: EASA validity-index rows restate standing CZIBs and are never a new notice', () => {
  const first = H - 30 * DAY;
  const data = {
    obs: {
      easa: [
        row(first, { title: 'Airspace of Iran' }),
        row(H - 2 * HOUR, { title: 'Airspace of Iran', evidence: 'easa_official_index', status: 'active' }),
        row(H - HOUR, { title: 'Airspace of Israel', evidence: 'easa_official_index', status: 'active' }),
      ],
    },
    news: [],
    firstSeen: { easa: first },
  };
  const v = hourValues(H, data, none);
  assert.equal(v.get('iran:official_notice').value, 0);
  assert.equal(v.get('israel:official_notice').value, 0);
});

test('official: an EASA bulletin first seen after a gap counts only if EASA revised it in the last 24 h', () => {
  const first = H - 30 * DAY;
  const url = rev => 'https://www.easa.europa.eu/domains/air-operations/czibs/' + rev;
  const iso = ms => new Date(ms).toISOString();
  const data = {
    obs: {
      easa: [
        row(first, { title: 'Airspace of Iran' }),
        // Backlog: revised 12 days ago, seen now.
        row(H - HOUR, { title: 'Airspace of Jordan', url: url('czib-2026-08-r4') }),
        row(H - HOUR, {
          evidence: 'easa_official_index',
          url: url('czib-2026-08-r4'),
          revision_at: iso(H - 12 * DAY),
        }),
        // Fresh revision: revised yesterday.
        row(H - HOUR, { title: 'Airspace of Lebanon', url: url('czib-2026-06-r4') }),
        row(H - HOUR, {
          evidence: 'easa_official_index',
          url: url('czib-2026-06-r4'),
          revision_at: iso(H - DAY),
        }),
        // No index record and no own date: the RSS row is the notice.
        row(H - HOUR, { title: 'Airspace of Yemen', url: url('czib-2017-07r21') }),
        // 01.12: an Information Note (never in the index) published 16 days
        // ago and seen now is not news.
        row(H - HOUR, {
          title: 'Information Note on the threat and risk situation in the airspace of Israel',
          url: 'https://www.easa.europa.eu/information-note-israel',
          published: iso(H - 16 * DAY),
        }),
      ],
    },
    news: [],
    firstSeen: { easa: first },
  };
  const v = hourValues(H, data, none);
  // Jordan (backlog) and Lebanon (fresh) both map to lebanon_syria.
  assert.equal(v.get('lebanon_syria:official_notice').refs[0].n, 1, 'only the fresh revision');
  assert.equal(v.get('red_sea:official_notice').value, 1);
  assert.equal(v.get('israel:official_notice').value, 0, 'old Information Note');
});

test('cyber, ground and news: outage start, FIRMS by day, urgent headlines by region', () => {
  const day = new Date(H - 1).toISOString().slice(0, 10);
  const data = {
    obs: {
      ioda: [row(H - 3 * HOUR, { area: 'IR', start: (H - 4 * HOUR) / 1000, severity: 500 })],
      firms: [
        row(H - HOUR, {
          counts_by_day_and_degree: { [day + '/35/51']: 40, [day + '/33/44']: 7, '2020-01-01/35/51': 99 },
        }),
      ],
    },
    news: [
      { headline: 'Explosions reported in Tehran', published_ms: H - HOUR },
      { headline: 'Explosions in Tehran again', published_ms: H - 2 * HOUR },
      { headline: 'Weather in Haifa', published_ms: H - HOUR },
    ],
  };
  const v = hourValues(H, data, n => (/Explosions/.test(n.headline) ? 'urgent' : 'normal'));
  assert.equal(v.get('iran:internet_outage').value, 1);
  assert.equal(v.get('iraq:internet_outage').value, 0);
  assert.equal(v.get('iran:firms_hotspots').value, 40);
  assert.equal(v.get('iraq:firms_hotspots').value, 7);
  assert.equal(v.get('iran:urgent_news').value, 2);
  assert.equal(v.get('israel:urgent_news').value, 0);
});

test('index: a norm indicator flags only above its p95, its floor and 1.5× median, after 3 days', () => {
  const values = new Map([
    ['gulf:mil_aircraft', { value: 9, has_data: 1 }],
    ['gulf:urgent_news', { value: 2, has_data: 1 }],
  ]);
  const calm = Array.from({ length: MIN_BASELINE_HOURS }, (_, i) => i % 4); // 0..3
  const history = new Map([
    ['gulf:mil_aircraft', calm],
    ['gulf:urgent_news', calm],
  ]);
  const gulf = hourIndex(H, values, history, 10).regions.find(r => r.id === 'gulf');
  assert.deepEqual(
    gulf.flagged.map(f => f.indicator),
    ['mil_aircraft'],
    'news 2 is under its floor 3',
  );
  assert.equal(gulf.level, 2);
  const young = hourIndex(H, values, new Map([['gulf:mil_aircraft', calm.slice(0, 10)]]), 0);
  assert.equal(young.regions.find(r => r.id === 'gulf').level, 1, 'no flags while the norm is being learnt');
  assert.equal(young.calibrating, true);
});

test('index: the level counts families, not indicators; one step per family, official included (16.12)', () => {
  const calm = Array.from({ length: 100 }, () => 0);
  const hist = new Map(
    ['mil_aircraft', 'mil_tanker_airlift', 'urgent_news', 'firms_hotspots', 'gdelt_conflict'].map(i => [
      'iran:' + i,
      calm,
    ]),
  );
  const v = pairs => new Map(pairs.map(([k, value]) => ['iran:' + k, { value, has_data: 1 }]));
  const level = pairs => hourIndex(H, v(pairs), hist, 20).regions.find(r => r.id === 'iran').level;
  assert.equal(
    level([
      ['mil_aircraft', 9],
      ['mil_tanker_airlift', 9],
    ]),
    2,
    'two air indicators are one family',
  );
  assert.equal(
    level([
      ['mil_aircraft', 9],
      ['urgent_news', 9],
    ]),
    3,
  );
  assert.equal(
    level([
      ['mil_aircraft', 9],
      ['urgent_news', 9],
      ['firms_hotspots', 90],
    ]),
    4,
  );
  assert.equal(
    level([
      ['mil_aircraft', 9],
      ['urgent_news', 9],
      ['official_notice', 1],
    ]),
    4,
    'official is one family like the others',
  );
  assert.equal(
    level([
      ['mil_aircraft', 9],
      ['urgent_news', 9],
      ['firms_hotspots', 90],
      ['official_notice', 1],
    ]),
    5,
  );
  const r = hourIndex(H, v([['mil_aircraft', 1]]), hist, 20).regions.find(x => x.id === 'iran');
  assert.ok(
    r.coverage.seen >= 1 && r.coverage.total > r.coverage.seen,
    'coverage counts indicators with data',
  );
});

test('tick: back-fills from the first observation a few hours per tick, then stays up to date', async () => {
  const core = coreDb();
  core.raw.exec(
    'CREATE TABLE observations(source TEXT NOT NULL,id TEXT NOT NULL,revision TEXT NOT NULL,observed_at INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(source,id,revision))',
  );
  const news = newsDb();
  const start = H - 3 * DAY;
  for (let t = start; t < H; t += HOUR)
    core.raw
      .prepare('INSERT INTO observations VALUES(?,?,?,?,?)')
      .run(
        'mil_lol',
        'x',
        String(t),
        t,
        JSON.stringify({ areas: { red_sea: { aircraft_ids: [String(t % 3)], types: {} } } }),
      );
  const env = { CORE_DB: core, NEWS_DB: news };
  const first = await tensionTick(env, H + 5 * 60000);
  assert.equal(first.computed, 12);
  assert.equal(core.one('SELECT min(hour_ms) h FROM tension_hours').h, start + DAY);
  let ticks = 1;
  while ((await tensionTick(env, H + 5 * 60000)).computed) ticks++;
  assert.equal(core.one('SELECT max(hour_ms) h FROM tension_hours').h, H);
  assert.equal(core.one('SELECT count(*) n FROM tension_hours').n, 49);
  assert.equal(ticks, 5);
  assert.equal((await tensionTick(env, H + 10 * 60000)).state, 'up_to_date');
  const last = JSON.parse(core.one('SELECT index_json j FROM tension_hours WHERE hour_ms=?', H).j);
  assert.equal(last.regions.length, 6);
  assert.equal(last.regions.find(r => r.id === 'red_sea').coverage.seen >= 1, true);
  assert.equal(last.calibrating, true);
});

test('regions (22.11): Israel apart from Lebanon and Syria', () => {
  assert.deepEqual(textRegions('IDF strikes in Gaza'), ['israel']);
  assert.deepEqual(textRegions('Hezbollah fires from Lebanon'), ['lebanon_syria']);
  assert.deepEqual(textRegions('Israel strikes Hezbollah in Beirut'), ['israel', 'lebanon_syria']);
});

test('retired MSCIO cannot produce official warning, MARAD maritime signal remains', () => {
  const first = H - 4 * DAY;
  const data = {
    obs: {
      mscio: [row(H - HOUR, { title: 'UKMTO Gulf of Aden warning', area: 'gulf of aden' })],
      marad_official: [
        row(first, { title: 'MARAD Gulf of Aden historical import', area: 'gulf of aden' }),
        row(H - 2 * HOUR, { title: 'MARAD Gulf of Aden maritime advisory', area: 'gulf of aden' }),
      ],
    },
    news: [],
    firstSeen: { mscio: first, marad_official: first },
  };
  const values = hourValues(H, data, none);
  assert.equal(values.get('red_sea:official_notice').value, 1);
  assert.deepEqual(
    values.get('red_sea:official_notice').refs.map(x => x.source),
    ['marad_official'],
  );
  const onlyRetired = hourValues(H, { ...data, obs: { mscio: data.obs.mscio } }, none);
  assert.equal(onlyRetired.get('red_sea:official_notice').value, 0);
});

// 11.12 (owner): GDELT lit «news» at +3 % over the usual maximum; it now needs
// more than +15 %. 30 days: 50 of 278 GDELT flags were under that.
test('index: GDELT counts only above its usual maximum by more than 15 %', () => {
  const norm = Array.from({ length: 100 }, (_, i) => (i % 10 === 0 ? 1100 : 600)); // p95 1100, median 600
  const hist = new Map([['israel:gdelt_conflict', norm]]);
  const at = value =>
    hourIndex(H, new Map([['israel:gdelt_conflict', { value, has_data: 1 }]]), hist, 20).regions.find(
      r => r.id === 'israel',
    );
  assert.deepEqual(at(1143).flagged, [], '+4 % is not an anomaly');
  assert.deepEqual(at(1250).flagged, [], '+14 % is not either');
  assert.deepEqual(
    at(1300).flagged.map(f => f.indicator),
    ['gdelt_conflict'],
  );
});

test('official: a notice lights its region for 24 h, not 72 h (16.12)', () => {
  const first = H - 30 * DAY;
  const at = ms => ({
    obs: {
      fcdo: [
        row(first, { country: 'oman' }),
        row(ms, { country: 'lebanon', title: 'Lebanon travel advice' }),
      ],
    },
    news: [],
    firstSeen: { fcdo: first },
  });
  assert.equal(hourValues(H, at(H - 20 * HOUR), none).get('lebanon_syria:official_notice').value, 1);
  assert.equal(hourValues(H, at(H - 30 * HOUR), none).get('lebanon_syria:official_notice').value, 0);
});

test('air: an aircraft inside overlapping boxes counts in one region only, Israel first (16.12)', () => {
  const data = {
    obs: {
      mil_lol: [
        mil(H - HOUR, {
          israel_jordan: { aircraft_ids: ['il1', 'il2'] },
          eastern_mediterranean: { aircraft_ids: ['il1', 'il2', 'med'] },
          syria_iraq: { aircraft_ids: ['il2', 'iq'] },
        }),
      ],
    },
    news: [],
  };
  const v = hourValues(H, data, none);
  assert.equal(v.get('israel:mil_aircraft').value, 2);
  assert.equal(v.get('iraq:mil_aircraft').value, 1, 'il2 is already Israel');
  assert.equal(v.get('lebanon_syria:mil_aircraft').value, 1, 'only med is left');
});

test('index: 3 military aircraft over a norm of 2 is not an anomaly any more (16.12)', () => {
  const hist = new Map([['gulf:adsb_military', Array.from({ length: 100 }, (_, i) => (i % 10 ? 1 : 2))]]);
  const at = value =>
    hourIndex(H, new Map([['gulf:adsb_military', { value, has_data: 1 }]]), hist, 20).regions.find(
      r => r.id === 'gulf',
    ).level;
  assert.equal(at(3), 1);
  assert.equal(at(5), 2);
});

// 29.12: D1 16–29.12 showed the block lit 70 % of the time. Two causes were
// artefacts of the satellites' own rhythm, the third was press attention.
const sarRows = (days, count) =>
  Array.from({ length: days }, (_, i) =>
    row(H - (days - i) * DAY + HOUR, { unmatched_ais_detections: count(i) }),
  );

test('sea: the 3-day Sentinel-1 cycle is not a rise in dark vessels (29.12)', () => {
  // Same traffic; the two windows only meet the pass at different phases.
  const wave = [1500, 1050, 1200];
  const obs = {
    gfw_sar: sarRows(6, i => wave[i % 3]),
    gfw_sar_baseline: sarRows(6, i => wave[(i + 1) % 3]),
  };
  for (const h of [H, H + DAY, H + 2 * DAY].map(x => x - 3 * DAY)) {
    const v = hourValues(h, { obs, news: [] }, none).get('gulf:sar_dark_vessels');
    assert.deepEqual(v, { value: 1, has_data: 1 });
  }
  const doubled = { ...obs, gfw_sar: sarRows(6, i => 2 * wave[i % 3]) };
  assert.equal(hourValues(H, { obs: doubled, news: [] }, none).get('gulf:sar_dark_vessels').value, 2);
});

test('sea: an incomplete cycle has no ratio rather than a wrong one (29.12)', () => {
  const obs = { gfw_sar: sarRows(2, () => 1500), gfw_sar_baseline: sarRows(6, () => 1000) };
  assert.equal(hourValues(H, { obs, news: [] }, none).get('gulf:sar_dark_vessels').has_data, 0);
});

test('ground: before the daytime pass the hotspots are yesterday’s, not zero (29.12)', () => {
  // The FIRMS reply holds only the current UTC day: it is empty until noon.
  const day = t => new Date(t).toISOString().slice(0, 10);
  const morning = Date.parse('2026-11-21T06:00:00Z');
  const yesterday = morning - 7 * HOUR;
  const firms = [
    row(yesterday, { counts_by_day_and_degree: { [day(yesterday) + '/35/51']: 90 } }),
    row(morning - HOUR, { counts_by_day_and_degree: {} }),
  ];
  const at = (h, rows) => hourValues(h, { obs: { firms: rows }, news: [] }, none).get('iran:firms_hotspots');
  assert.deepEqual(at(morning, firms), { value: 90, has_data: 1 });
  const noon = morning + 8 * HOUR;
  const pass = n => [...firms, row(noon - HOUR, { counts_by_day_and_degree: { [day(noon) + '/35/51']: n } })];
  assert.equal(at(noon, pass(140)).value, 140, 'a stronger day shows at once');
  assert.equal(at(noon, pass(20)).value, 90, 'the two days are compared, not added');
  assert.equal(at(morning, firms.slice(1)).has_data, 0, 'an empty morning without yesterday is no reading');
});

test('index: news alone does not raise the level, with another family it does (29.12)', () => {
  const calm = Array.from({ length: 100 }, () => 0);
  const hist = new Map(['mil_aircraft', 'urgent_news', 'gdelt_conflict'].map(i => ['iran:' + i, calm]));
  const at = ids =>
    hourIndex(H, new Map(ids.map(i => ['iran:' + i, { value: 20, has_data: 1 }])), hist, 20).regions.find(
      r => r.id === 'iran',
    );
  const news = at(['urgent_news', 'gdelt_conflict']);
  assert.equal(news.level, 1);
  assert.equal(news.flagged.length, 2, 'the signals stay visible');
  assert.equal(at(['mil_aircraft']).level, 2);
  assert.equal(at(['mil_aircraft', 'urgent_news']).level, 3);
});

test('tick: the last FIRMS row of the previous UTC day reaches the morning hours (29.12)', async () => {
  const core = coreDb();
  core.raw.exec(
    'CREATE TABLE observations(source TEXT NOT NULL,id TEXT NOT NULL,revision TEXT NOT NULL,observed_at INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(source,id,revision))',
  );
  const news = newsDb();
  const midnight = Date.parse('2026-11-21T00:00:00Z');
  const put = (t, counts) =>
    core.raw
      .prepare('INSERT INTO observations VALUES(?,?,?,?,?)')
      .run('firms', 'x', String(t), t, JSON.stringify({ counts_by_day_and_degree: counts }));
  for (let t = midnight - 30 * HOUR; t < midnight + 11 * HOUR; t += HOUR)
    put(t + 3 * 60000, t < midnight ? { [new Date(t).toISOString().slice(0, 10) + '/35/51']: 90 } : {});
  const env = { CORE_DB: core, NEWS_DB: news };
  // One hour per tick, as in production.
  for (let t = midnight - 6 * HOUR; t <= midnight + 11 * HOUR; t += HOUR)
    await tensionTick(env, t + 5 * 60000);
  const values = JSON.parse(
    core.one('SELECT values_json j FROM tension_hours WHERE hour_ms=?', midnight + 11 * HOUR).j,
  );
  assert.deepEqual(values['iran:firms_hotspots'], { value: 90, has_data: 1 });
});
