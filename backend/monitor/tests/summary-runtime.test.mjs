import test from 'node:test';
import assert from 'node:assert/strict';
import monitor from '../src/index.js';
import { activeEasaSignals, aviationMeasurements } from '../src/api/aviation.js';

// ARCH-06: migrate historical Worker summary/security contracts to the actual
// production Monitor entrypoint, not the archived worker/regional-osint-monitor.js.
// All database samples are isolated in-memory fixtures; never contact Cloudflare.
const AUTH = 'Bearer test-only-monitor-summary-secret';
const baseUrl = 'https://monitor.test';

function fakeSummaryDb({
  events = [],
  statuses = [],
  providers = [],
  aviation = [],
  corridors = [],
  quotas = [],
} = {}) {
  const traces = [];
  return {
    traces,
    prepare(sql) {
      return {
        sql,
        params: [],
        bind(...values) {
          this.params = values;
          return this;
        },
      };
    },
    async batch(statements) {
      traces.push(statements);
      assert.equal(statements.length, 6, 'summary uses six bounded database read queries');
      return [events, statuses, providers, aviation, corridors, quotas].map(results => ({ results }));
    },
  };
}
async function fetchSummary(db, path = '/summary?hours=1', options = {}) {
  const env = { DB: db, SUMMARY_TOKEN: 'test-only-monitor-summary-secret', ...options.env };
  const request = new Request(baseUrl + path, {
    method: options.method || 'GET',
    headers: options.headers === undefined ? { Authorization: AUTH } : options.headers,
  });
  const response = await monitor.fetch(request, env);
  const body = await response.json();
  return { response, body };
}
test('modern Monitor protects internal summary with an exact Bearer token before database access', async () => {
  const db = fakeSummaryDb();
  for (const headers of [
    {},
    { Authorization: 'Bearer wrong' },
    { Authorization: 'test-only-monitor-summary-secret' },
  ]) {
    const { response, body } = await fetchSummary(db, '/summary', { headers });
    assert.equal(response.status, 401);
    assert.equal(body.error, 'unauthorized');
  }
  const absentSecret = await fetchSummary(db, '/summary', { env: { SUMMARY_TOKEN: '' } });
  assert.equal(absentSecret.response.status, 401);
  assert.equal(db.traces.length, 0, 'no private D1 summary query on unauthorized requests');
});
test('unknown or non-GET summary routes do not reach private database', async () => {
  const db = fakeSummaryDb();
  assert.equal((await fetchSummary(db, '/not-found')).response.status, 404);
  assert.equal((await fetchSummary(db, '/summary', { method: 'POST' })).response.status, 404);
  assert.equal(db.traces.length, 0);
});
test('invalid summary time windows are rejected before database access', async () => {
  const db = fakeSummaryDb();
  for (const query of ['?hours=0', '?hours=25', '?hours=1.5', '?hours=NaN', '?hours=Infinity']) {
    const { response, body } = await fetchSummary(db, '/summary' + query);
    assert.equal(response.status, 400, query);
    assert.match(body.error, /hours/);
  }
  assert.equal(db.traces.length, 0);
});
test('modern summary preserves six bounded queries and source status without leaking private raw data', async () => {
  const db = fakeSummaryDb();
  const { response, body } = await fetchSummary(db);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(db.traces.length, 1);
  assert.equal(body.aviation_focus.length, 2);
  assert.equal(body.airbridge_context.regions.length, 6);
  assert.equal(body.airbridge_context.status, 'context_only_not_route_tracking');
  assert.equal(body.airbridge_context.planned_requests_per_day, 24);
  assert.equal(body.aviation_focus_comparison.confirmed_empty_airspace, false);
  assert.equal(body.sources.find(s => s.source === 'airbridge_context').interval_minutes, 60);
  assert.ok(body.sources.some(s => s.state === 'pending'));
  assert.ok(!JSON.stringify(body).includes('test-only-monitor-summary-secret'));
});
test('stale zero-count aircraft snapshot is never labeled as current empty airspace', async () => {
  const now = Date.now(),
    stale = now - 3 * 3600000;
  const db = fakeSummaryDb({
    statuses: [{ source: 'adsb_alt', state: 'partial', attempted_at: now, succeeded_at: stale }],
    aviation: [
      {
        source: 'adsb_alt',
        observed_at: stale,
        payload: JSON.stringify({ area: 'tehran', observed_aircraft: 0 }),
      },
    ],
  });
  const { body } = await fetchSummary(db);
  const sample = body.aviation_focus.find(s => s.source === 'adsb_alt');
  assert.equal(sample.status, 'no_recent_sample');
  assert.equal(sample.current_count, null);
  assert.equal(sample.last_sample_count, 0);
  assert.equal(body.aviation_focus_comparison.status, 'not_comparable');
});
test('failed ADS-B source is unavailable even if a previous aircraft sample is recent', async () => {
  const now = Date.now();
  const db = fakeSummaryDb({
    statuses: [{ source: 'adsb', state: 'error', attempted_at: now, succeeded_at: now - 60000 }],
    aviation: [
      {
        source: 'adsb',
        observed_at: now - 60000,
        payload: JSON.stringify({ area: 'tehran', observed_aircraft: 3 }),
      },
    ],
  });
  const { body } = await fetchSummary(db);
  const sample = body.aviation_focus.find(s => s.source === 'adsb');
  assert.equal(sample.status, 'source_unavailable');
  assert.equal(sample.current_count, null);
  assert.equal(sample.last_sample_count, 3);
});
test('near-simultaneous disagreeing provider counts remain unverified comparisons', async () => {
  const now = Date.now();
  const db = fakeSummaryDb({
    statuses: [
      { source: 'adsb', state: 'ok' },
      { source: 'adsb_alt', state: 'ok' },
    ],
    aviation: [
      {
        source: 'adsb',
        observed_at: now - 60000,
        payload: JSON.stringify({ area: 'tehran', observed_aircraft: 0 }),
      },
      {
        source: 'adsb_alt',
        observed_at: now - 3 * 60000,
        payload: JSON.stringify({ area: 'tehran', observed_aircraft: 4 }),
      },
    ],
  });
  const { body } = await fetchSummary(db);
  assert.equal(body.aviation_focus_comparison.status, 'source_disagreement');
  assert.equal(body.aviation_focus_comparison.confirmed_empty_airspace, false);
  assert.equal(body.aviation_focus_comparison.sample_gap_minutes, 2);
  assert.equal(body.aviation_focus.find(s => s.source === 'adsb').status, 'zero_in_sample');
  assert.equal(body.aviation_focus.find(s => s.source === 'adsb_alt').status, 'aircraft_observed');
});

test('aviation baseline uses seven distinct local days, not the latest 200 raw snapshots', () => {
  const now = Date.parse('2026-11-28T12:00:00Z');
  const current = [{
    area: 'persian_gulf',
    observed_at: now - 60_000,
    n: 8,
    radius_nm: 195,
  }];
  const counts = [2, 3, 4, 4, 4, 5, 6];
  const history = counts.map((n, i) => ({
    area: 'persian_gulf',
    radius_nm: 195,
    samples: String(now - (i + 1) * 86_400_000 - 60_000) + ':' + n,
  }));
  history.push({
    area: 'persian_gulf',
    radius_nm: 100,
    samples: String(now - 86_400_000 - 60_000) + ':1000',
  });
  const result = aviationMeasurements(current, history, now);
  assert.equal(result.length, 1);
  assert.equal(result[0].baseline_days, 7);
  assert.equal(result[0].usual_count, 4);
  assert.equal(result[0].current_count, 8);
  assert.equal(result[0].ratio_to_usual, 2);
  assert.equal(result[0].receiver_coverage_verified, false);
});

test('aviation zero sample is not empty airspace; no norm is published with only three days', () => {
  const now = Date.parse('2026-11-28T12:00:00Z');
  const recent = [{ area: 'tehran', observed_at: now - 60_000, n: 0, radius_nm: 100 }];
  const history = [1, 2, 3].map(i => ({
    area: 'tehran',
    radius_nm: 100,
    samples: String(now - i * 86_400_000 - 60_000) + ':5',
  }));
  const [row] = aviationMeasurements(recent, history, now);
  assert.equal(row.current_count, 0);
  assert.equal(row.usual_count, null);
  assert.equal(row.ratio_to_usual, null);
  assert.equal(row.baseline_days, 3);
});

test('EASA validity requires official index and rejects expired or suspended bulletins', () => {
  const now = Date.parse('2026-11-28T12:00:00Z');
  const base = {
    evidence: 'easa_official_index',
    nid: '143861',
    title: 'Airspace of Iran',
    url: 'https://www.easa.europa.eu/en/domains/air-operations/czibs/czib-2026-04-r3',
    status: 'active',
    valid_until: '2027-01-31T23:59:59.000Z',
  };
  const rows = [
    { payload: JSON.stringify(base) },
    { payload: JSON.stringify({ ...base, nid: '143862', valid_until: '2026-11-01T23:59:59.000Z' }) },
    { payload: JSON.stringify({ ...base, nid: '143863', status: 'suspended' }) },
    { payload: JSON.stringify({ ...base, nid: '143864', evidence: null }) },
  ];
  assert.deepEqual(activeEasaSignals(rows, now, false), []);
  assert.deepEqual(activeEasaSignals(rows, now).map(x => x.id), ['easa:143861']);
});

test('ADS-B baseline includes exactly seven prior Israel-local dates, never eighth partial UTC day', () => {
  const now = Date.parse('2026-11-28T19:30:00Z');
  const recent = [{ area: 'hormuz', observed_at: now - 60_000, n: 20, radius_nm: 85 }];
  const history = Array.from({ length: 8 }, (_, i) => ({
    area: 'hormuz',
    radius_nm: 85,
    observed_at: now - (i + 1) * 86400000 - 60_000,
    n: i === 7 ? 1000 : 10,
  }));
  const [row] = aviationMeasurements(recent, history, now);
  assert.equal(row.baseline_days, 7);
  assert.equal(row.usual_count, 10);
  assert.equal(row.ratio_to_usual, 2);
});

test('EASA collector: validity index rows carry status, validity, revision and a weekly check stamp', async () => {
  const { airBulletins } = await import('../src/collectors/official/easa.js');
  const rss =
    '<rss><channel><item><title>Airspace of Syria</title><link>https://www.easa.europa.eu/en/domains/air-operations/czibs/czib-2017-01r8</link><pubDate>Tue, 12 May 2026 13:42:06 +0000</pubDate></item></channel></rss>';
  const index = {
    conflict_zones: [
      {
        Nid: '20599',
        issued_date: '2017-03-31T00:00:00+0300',
        valid_until_date: '31/01/2027',
        name: 'Airspace of Syria',
        status: 'Active',
        country: 'Syria',
        updated: '2026-05-12T16:42:06+03:00',
      },
      { Nid: '1', name: 'Airspace of Mali', status: 'Active', country: 'Mali', valid_until_date: '31/01/2027' },
    ],
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = async url =>
    String(url).includes('export-json')
      ? new Response(JSON.stringify(index), { status: 200 })
      : new Response(rss, { status: 200 });
  try {
    const slot = Date.parse('2026-11-28T12:00:00Z');
    const { entries, missing } = await airBulletins({}, slot);
    assert.equal(missing, undefined);
    const row = entries.find(e => e.id === 'easa-index:20599').payload;
    assert.equal(row.status, 'active');
    assert.equal(row.valid_until, '2027-01-31T23:59:59.000Z');
    assert.equal(row.revision_at, '2026-05-12T16:42:06+03:00');
    assert.equal(row.url, 'https://www.easa.europa.eu/en/domains/air-operations/czibs/czib-2017-01r8');
    assert.ok(!entries.some(e => e.id === 'easa-index:1'), 'outside the region');
    const nextWeek = await airBulletins({}, slot + 7 * 86_400_000);
    assert.notEqual(
      JSON.stringify(nextWeek.entries.find(e => e.id === 'easa-index:20599').payload),
      JSON.stringify(row),
      'an unchanged bulletin is re-recorded weekly',
    );
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('29.12: ?lang=he keeps the EASA country codes, the page itself writes them in Hebrew', async () => {
  const { localizedAnalyticsResponse } = await import('../src/api/localization.js');
  const signal = {
    id: 'easa:1',
    category: 'official_aviation_advisory',
    title: 'EASA: Airspace of Iran',
    region: 'Iran',
  };
  const response = await localizedAnalyticsResponse(
    Response.json({ signals: [signal], measurements: [], sources: [] }),
    new Request('https://monitor.example/api/aviation?lang=he'),
    'aviation',
  );
  const [he] = (await response.json()).signals;
  assert.equal(he.region, 'Iran');
  assert.match(he.title, /עלון בטיחות/);
});
