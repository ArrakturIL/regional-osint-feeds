import test from 'node:test';
import assert from 'node:assert/strict';
import { createAnalystQueue } from '../../backend/editor/src/analysts/queue-runner.mjs';
import { d1 } from './editor-d1-fixture.mjs';
import editor from '../../backend/editor/src/index.js';
import analystService, { testHooks } from '../../backend/editor/src/analysts/editor.mjs';

const EDITOR_VERSION = 'analyst-editor-v1.1.2-translation',
  HOUR = 3600000,
  DAY = 24 * HOUR;
const now = Date.parse('2026-11-16T03:15:00Z');
const plain = (text, max) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
const health = {
  state: 'ok',
  checked_at: new Date(now).toISOString(),
  sources: [{ source_id: 'src-one', state: 'ok' }],
};
const baseMirror = { schema_version: 1, checked_at: new Date(now).toISOString(), items: [] };
const enabled = [
  {
    id: 'src-one',
    analyst_id: 'analyst-one',
    type: 'telegram_public',
    canonical_prefix: 'https://t.me/source/',
    language: 'ru',
    display_name: 'Analyst',
    enabled: 1,
  },
];
const content = {
  id: 'src-one:10',
  analyst_id: 'analyst-one',
  source_id: 'src-one',
  body: 'Original content',
  content_hash: 'hash',
  text_status: 'full_text',
  published_at_ms: now - 10,
};
function fakeDb({ existingRun = false, sources = enabled, recent = [], pending = [], priorAi = null } = {}) {
  const statements = [],
    runs = [],
    selects = [];
  const db = {
    prepare(sql) {
      let args = [];
      const stmt = {
        bind(...xs) {
          args = xs;
          return stmt;
        },
        async run() {
          runs.push({ sql, args });
          return {
            meta: {
              changes:
                existingRun && /INSERT OR IGNORE INTO analyst_runs|SET started_at_ms/.test(sql) ? 0 : 1,
            },
          };
        },
        async all() {
          selects.push({ sql, args, method: 'all' });
          if (sql.includes('FROM analyst_sources s JOIN analysts a')) return { results: sources };
          if (sql.includes('FROM analyst_publications WHERE status')) return { results: recent };
          if (sql.includes('FROM analyst_items i JOIN analysts a')) return { results: pending };
          throw Error('unexpected D1 query ' + sql);
        },
        async first() {
          selects.push({ sql, args, method: 'first' });
          if (sql.includes('FROM analyst_ai_attempts')) return priorAi;
          if (sql.includes('FROM analyst_publications WHERE item_id'))
            return { headline: 'Предыдущая публикация', summary: 'Текст' };
          throw Error('unexpected D1 SELECT ' + sql);
        },
      };
      statements.push({ sql, stmt });
      return stmt;
    },
  };
  return {
    db,
    statements,
    runs,
    selects,
    finish() {
      const run = runs.find(x => x.sql.includes('UPDATE analyst_runs SET completed_at_ms=?'));
      return run ? { status: run.args[1], stats: JSON.parse(run.args[2]) } : null;
    },
  };
}
function queue(deps = {}) {
  const called = [];
  const api = createAnalystQueue({
    EDITOR_VERSION,
    HOUR,
    DAY,
    MAX_AI_PER_RUN: 3,
    REGION: /israel|iran|израил|иран/i,
    plain,
    readEditorCachedPair: async () => ({ status: health, data: baseMirror }),
    readMirror: async () => {
      throw Error('mirror should be cached');
    },
    sha256: async () => content.content_hash,
    validateInput: () => content,
    insertItem: async () => true,
    decide: async () => 'skip',
    ...deps,
  });
  return { ...api, called };
}

test('pending queue gives metadata-only records immediate handling and fairly rotates full-text authors', () => {
  const rows = [
    { id: 'a1', source_id: 'a', text_status: 'full_text' },
    { id: 'a2', source_id: 'a', text_status: 'full_text' },
    { id: 'b1', source_id: 'b', text_status: 'full_text' },
    { id: 'b2', source_id: 'b', text_status: 'full_text' },
    { id: 'meta', source_id: 'a', text_status: 'metadata_only' },
  ];
  assert.deepEqual(
    queue()
      .prioritizePending(rows)
      .map(r => r.id),
    ['meta', 'a1', 'b1', 'a2', 'b2'],
  );
});

test('scheduled run has one durable hourly idempotency gate before contacting providers', async () => {
  const f = fakeDb({ existingRun: true });
  const q = queue({
    readEditorCachedPair: async () => {
      throw Error('should not fetch on duplicate run');
    },
  });
  await q.runEditor({ DB: f.db }, now);
  assert.match(f.runs[0].sql, /INSERT OR IGNORE INTO analyst_runs/);
  assert.equal(f.runs[0].args[0], EDITOR_VERSION + ':' + Math.floor(now / HOUR));
  assert.equal(f.finish(), null);
});

test('missing mirror records partial but continues existing pending queue without inventing source data', async () => {
  const f = fakeDb({
    pending: [
      {
        id: 'pending-meta',
        source_id: 'src-one',
        text_status: 'metadata_only',
        body: '',
        state: 'pending',
        original_language: 'ru',
      },
    ],
  });
  const q = queue({
    readEditorCachedPair: async () => {
      throw Error('provider unavailable');
    },
    decide: async () => 'needs_data',
  });
  await q.runEditor({ DB: f.db }, now);
  const end = f.finish();
  assert.equal(end.status, 'partial');
  assert.equal(end.stats.partial_sources, 1);
  assert.equal(end.stats.pending_count, 1);
  assert.equal(end.stats.needs_data, 1);
  assert.equal(end.stats.processed, 1);
  assert.equal(end.stats.errors, 0);
  const err = f.runs.find(x => x.sql.includes('UPDATE analyst_runs SET error_message=?'));
  assert.match(err?.args[0] || '', /mirror_fetch_failed: provider unavailable/);
});

test('verified mirror ingress uses original body hash and does not accept mismatched revisions', async () => {
  const f = fakeDb();
  const input = { source_id: 'src-one', analyst_id: 'analyst-one', id: 'src-one:10' };
  let inserts = 0;
  const q = queue({
    readEditorCachedPair: async () => ({
      status: health,
      data: { ...baseMirror, items: [input, { ...input, id: 'src-one:bad' }] },
    }),
    validateInput: raw => (raw.id === 'src-one:10' ? content : { ...content, id: raw.id }),
    sha256: async original => (original === 'Original content' ? 'hash' : 'mismatch'),
    insertItem: async () => {
      inserts++;
      return true;
    },
  });
  await q.runEditor({ DB: f.db }, now);
  assert.equal(inserts, 2);
  assert.equal(f.finish().stats.discovered, 2);
  assert.equal(f.finish().stats.errors, 0);
  const fBad = fakeDb();
  let unsafeWrites = 0;
  const rejected = queue({
    readEditorCachedPair: async () => ({ status: health, data: { ...baseMirror, items: [input] } }),
    sha256: async () => 'incorrect',
    insertItem: async () => {
      unsafeWrites++;
      return true;
    },
  });
  await rejected.runEditor({ DB: fBad.db }, now);
  assert.equal(unsafeWrites, 0);
  assert.equal(fBad.finish().stats.errors, 1);
  assert.equal(fBad.finish().status, 'partial');
});

test('only three fresh AI-eligible pending posts are processed per invocation, without losing queue count', async () => {
  const pending = Array.from({ length: 5 }, (_, i) => ({
    id: 'i-' + i,
    source_id: 'source-' + i,
    text_status: 'full_text',
    original_language: 'ru',
    body: 'Israel regional security analysis '.repeat(12),
    state: 'pending',
  }));
  const f = fakeDb({ pending });
  const visited = [];
  const q = queue({
    decide: async (_db, _env, it) => {
      visited.push(it.id);
      return 'skip';
    },
  });
  await q.runEditor({ DB: f.db }, now);
  assert.deepEqual(visited, ['i-0', 'i-1', 'i-2']);
  const end = f.finish();
  assert.equal(end.status, 'ok');
  assert.equal(end.stats.processed, 3);
  assert.equal(end.stats.skipped, 3);
  assert.equal(end.stats.pending_count, 5);
  assert.equal(f.selects.filter(x => x.sql.includes('analyst_ai_attempts')).length, 5);
});

test('Russian posts on Israeli politics count towards the per-run AI allowance like security ones', async () => {
  const pending = Array.from({ length: 5 }, (_, i) => ({
    id: 'p-' + i,
    source_id: 'source-' + i,
    text_status: 'full_text',
    original_language: 'ru',
    body: 'Ликуд и Еш Атид спорят о комиссиях Кнессета. '.repeat(8),
    state: 'pending',
  }));
  const visited = [];
  const q = queue({
    decide: async (_db, _env, it) => {
      visited.push(it.id);
      return 'skip';
    },
  });
  await q.runEditor({ DB: fakeDb({ pending }).db }, now);
  assert.deepEqual(visited, ['p-0', 'p-1', 'p-2']);
});

test('isolated source failure updates per-item attempts and marks partial without global run crash', async () => {
  const pending = [
    {
      id: 'bad-ai',
      source_id: 'src-one',
      text_status: 'full_text',
      original_language: 'ru',
      body: 'Israel regional security '.repeat(12),
      state: 'pending',
    },
  ];
  const f = fakeDb({ pending });
  const q = queue({
    decide: async () => {
      throw Error('upstream_ai_failure');
    },
  });
  await q.runEditor({ DB: f.db }, now);
  assert.equal(f.finish().status, 'partial');
  assert.equal(f.finish().stats.errors, 1);
  const fail = f.runs.find(x => x.sql.includes('UPDATE analyst_items SET last_error=?'));
  assert.equal(fail.args[0], 'upstream_ai_failure');
  assert.equal(fail.args[2], 'bad-ai');
  assert.equal(f.finish().stats.processed, 0);
});

// 24.12: Workers Free kills a tick that spends too much CPU. The hourly run then
// stayed 'running' forever and its hour was lost (2–6 runs a day).
function runsDb(rows = []) {
  const db = d1();
  db.raw.exec(
    `CREATE TABLE analyst_runs(id TEXT PRIMARY KEY,started_at_ms INTEGER NOT NULL,completed_at_ms INTEGER,status TEXT NOT NULL,stats_json TEXT,error_message TEXT);
CREATE TABLE analysts(id TEXT PRIMARY KEY,display_name TEXT,enabled INTEGER);
CREATE TABLE analyst_sources(id TEXT PRIMARY KEY,analyst_id TEXT,type TEXT,canonical_prefix TEXT,language TEXT,enabled INTEGER);
CREATE TABLE analyst_publications(item_id TEXT,headline TEXT,summary TEXT,status TEXT,published_at_ms INTEGER);
CREATE TABLE analyst_items(id TEXT PRIMARY KEY,analyst_id TEXT,source_id TEXT,state TEXT,source_published_at_ms INTEGER,processed_at_ms INTEGER,last_error TEXT);`,
  );
  for (const r of rows)
    db.raw
      .prepare('INSERT INTO analyst_runs(id,started_at_ms,status) VALUES(?,?,?)')
      .run(r.id, r.started, r.status);
  return db;
}
const at = minute => Date.UTC(2026, 11, 23, 13, minute, 42);
const runId = EDITOR_VERSION + ':' + Math.floor(at(30) / HOUR);

test('an interrupted hourly run is taken over by a later tick of the same hour', async () => {
  const db = runsDb([{ id: runId, started: at(30), status: 'running' }]);
  const checked_at = new Date(at(17)).toISOString();
  await queue({
    readEditorCachedPair: async () => ({
      status: { ...health, checked_at },
      data: { ...baseMirror, checked_at },
    }),
  }).runEditor({ DB: db }, at(40));
  const run = db.one('SELECT * FROM analyst_runs WHERE id=?', runId);
  assert.equal(run.status, 'ok');
  assert.equal(run.started_at_ms, at(40));
  assert.equal(run.error_message, 'resumed_after_interrupted_run');
});

test('a finished or still fresh run is never repeated, and only one tick can take over', async () => {
  for (const seed of [
    { id: runId, started: at(30), status: 'ok' },
    { id: runId, started: at(30), status: 'partial' },
    { id: runId, started: at(30), status: 'error' },
    { id: runId, started: at(35), status: 'running' },
  ]) {
    const db = runsDb([seed]);
    await queue({
      readEditorCachedPair: async () => {
        throw Error('must not run');
      },
    }).runEditor({ DB: db }, at(40));
    const run = db.one('SELECT status,started_at_ms FROM analyst_runs');
    assert.deepEqual(run, { status: seed.status, started_at_ms: seed.started });
  }
  const db = runsDb([{ id: runId, started: at(30), status: 'running' }]);
  let reads = 0;
  const q = queue({
    readEditorCachedPair: async () => {
      reads++;
      return { status: health, data: baseMirror };
    },
  });
  await Promise.all([q.runEditor({ DB: db }, at(40)), q.runEditor({ DB: db }, at(40))]);
  assert.equal(reads, 1);
});

test('the Editor entrypoint retries analysts at :40 and :50 and at no other tick after :30', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 404 });
  try {
    const ran = [];
    for (let minute = 0; minute < 60; minute += 5) {
      const core = runsDb();
      const jobs = [];
      await editor.scheduled(
        { scheduledTime: at(minute) },
        { CORE_DB: core, NEWS_DB: d1(), AI: { run: async () => ({}) } },
        { waitUntil: p => jobs.push(p) },
      );
      await Promise.allSettled(jobs);
      if (core.rows('SELECT id FROM analyst_runs').length) ran.push(minute);
    }
    assert.deepEqual(ran, [30, 40, 50]);
  } finally {
    globalThis.fetch = realFetch;
  }
});
