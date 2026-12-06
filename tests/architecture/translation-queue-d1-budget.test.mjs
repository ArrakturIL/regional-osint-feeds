import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { settleManualJobs } from '../../backend/editor/src/translations/watch.mjs';

// 06.12 (D1 budget): three translation-queue queries read the whole table
// every 5 min (~1.34M rows/day). Indexes + the 72 h expiry every 6 h.
const src = p => readFileSync(new URL('../../backend/editor/src/' + p, import.meta.url), 'utf8');

test('queue and latency tables get indexes for their filters', () => {
  assert.match(
    src('translations/jobs.mjs'),
    /translation_jobs_state_updated ON translation_jobs\(state,updated_ms\)/,
  );
  assert.match(
    src('translations/jobs.mjs'),
    /translation_jobs_state_created ON translation_jobs\(state,created_ms\)/,
  );
  assert.match(
    src('news/sla.mjs'),
    /translation_latency_kind_discovered ON translation_latency\(kind,discovered_ms\)/,
  );
});

function fakeDb(log) {
  const stmt = sql => ({
    bind: () => stmt(sql),
    run: async () => (log.push(sql), { meta: { changes: 0 } }),
    all: async () => (log.push(sql), { results: [] }),
    first: async () => (log.push(sql), null),
  });
  return { prepare: stmt, batch: async list => list.map(() => ({ results: [] })) };
}

test('72 h expiry runs only on the first tick of every 6th hour', async () => {
  const H = 3600000;
  const at = async now => {
    const log = [];
    await settleManualJobs({ NEWS_DB: fakeDb(log) }, now);
    return log.some(sql => sql.includes("state='expired'"));
  };
  const base = Date.UTC(2026, 11, 6, 6, 0, 0);
  assert.equal(await at(base + 60000), true, '06:01 UTC');
  assert.equal(await at(base + 10 * 60000), false, '06:10 UTC');
  assert.equal(await at(base + 2 * H), false, '08:00 UTC');
  assert.equal(await at(base + 6 * H + 2 * 60000), true, '12:02 UTC');
});
