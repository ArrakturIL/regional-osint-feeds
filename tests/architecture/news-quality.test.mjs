import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import {
  group,
  analyze,
  reconcile as rebuildEvents,
  sameEvent,
} from '../../backend/editor/src/news/events.mjs';
import { readNewsEvents } from '../../backend/editor/src/news/api.mjs';
import { addNews, newsDb } from './editor-d1-fixture.mjs';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const when = Date.parse('2026-11-15T01:00:00Z');
const article = (id, source, headline, summary, minutes = 0) => ({
  id,
  source,
  headline,
  summary,
  url: 'https://example.org/articles/' + id,
  published_ms: when + minutes * 60000,
  priority: 8,
});
const rafah = [
  article(
    'r1',
    'Arutz Sheva',
    'Hamas Rafah Brigade commander killed',
    'Samir Abu Yunis, newly appointed commander of the Rafah Brigade in Hamas military wing, was killed in strikes west of Khan Yunis.',
    0,
  ),
  article(
    'r2',
    'Maariv',
    'צה״ל תקף בכיר בחמאס - בעזה מדווחים על חיסול מפקד חטיבת רפיח',
    'צה״ל ושב״כ הודיעו על תקיפת בכיר בחמאס. מפקד חטיבת רפיח סמיר אבו יונס חוסל בתקיפה ישראלית.',
    24,
  ),
  article(
    'r3',
    'Jerusalem Post / Israel',
    'Senior Hamas terrorist targeted in IDF, Shin Bet strike',
    'Minister Katz indicated the target had been killed, but the IDF had not yet confirmed his death.',
    125,
  ),
  article(
    'r4',
    'Al Jazeera',
    'Israeli air strike kills senior Hamas commander in Gaza',
    'Hamas says Rafah brigade commander Samir Abu Younis was killed in an attack on Khan Younis.',
    155,
  ),
  article(
    'r5',
    'Times of Israel',
    'IDF says senior terrorist in Hamas military wing targeted in Gaza strike',
    'Hamas sources say Rafah brigade commander Samir Abu Younis was killed. * Other unrelated transit news.',
    183,
  ),
];

test('five attributed articles reporting one commander strike form one incident, keeping every source', () => {
  const { groups, held } = group(rafah);
  assert.equal(held.length, 0);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].members.length, 5);
  assert.equal(new Set(groups[0].members.map(x => x.owner)).size, 5);
});

test('a different senior Hamas target in the same news cycle must not merge', () => {
  const different = article(
    'different',
    'BBC Middle East',
    'Israeli strike targets senior Hamas commander Khaled Abu Faris in Gaza',
    'Officials say a different Hamas brigade commander Khaled Abu Faris was targeted in Gaza.',
    170,
  );
  const x = group([...rafah, different]);
  assert.equal(x.groups.length, 2);
  assert.equal(
    x.groups.reduce((n, g) => n + g.members.length, 0),
    6,
  );
});

test('follow-up strikes six hours later must not be collapsed into the original', () => {
  const later = article(
    'followup',
    'BBC Middle East',
    'Another IDF strike targeted senior Hamas commander in Gaza',
    'A separate renewed strike hit a Hamas target in Khan Younis.',
    360,
  );
  const r = group([...rafah, later]);
  assert.equal(r.groups.length, 2);
});

test('reporting assertions remain attributed and contradictory claims visible', () => {
  const claims = rafah.map(x => analyze(x));
  assert.equal(claims[0].claim_about_death, 'reported_death');
  assert.equal(claims[2].claim_about_death, 'death_not_confirmed_by_idf');
  assert.equal(claims[3].claim_about_death, 'reported_death');
  assert.equal(claims[2].claimed_by, 'Jerusalem Post / Israel');
});

const events = [
  {
    event_id: 'old9',
    topic: 'strike',
    event_priority: 9,
    last_seen_ms: when - 4 * 86400000,
    member_count: 1,
    source_count: 1,
    origin_count: 1,
    verification_status: 'single_origin_reporting',
    sources_json: '[]',
    reason_codes: '[]',
  },
  {
    event_id: 'today8',
    topic: 'strike',
    event_priority: 8,
    last_seen_ms: when + 120 * 60000,
    member_count: 1,
    source_count: 1,
    origin_count: 1,
    verification_status: 'single_origin_reporting',
    sources_json: '[]',
    reason_codes: '[]',
  },
  {
    event_id: 'yesterday7',
    topic: 'military',
    event_priority: 7,
    last_seen_ms: when - 86400000,
    member_count: 1,
    source_count: 1,
    origin_count: 1,
    verification_status: 'single_origin_reporting',
    sources_json: '[]',
    reason_codes: '[]',
  },
].map(x => ({
  ...x,
  id: x.event_id,
  source: 'BBC Middle East',
  headline: 'Regional report ' + x.event_id,
  summary: 'news',
  comment: null,
  url: 'https://example.org/' + x.event_id,
  published_ms: x.last_seen_ms,
  priority: x.event_priority,
}));

class EventDB {
  prepare(sql) {
    return {
      bind(...params) {
        this.params = params;
        return this;
      },
      first: async () => ({ n: 3 }),
      all: async () => ({ results: events }),
    };
  }
}
const collect = async (lang, sort, offset = 0, limit = 3) => {
  const q =
    'https://regional.example/api/news?lang=' +
    lang +
    '&limit=' +
    limit +
    '&offset=' +
    offset +
    (sort ? '&sort=' + sort : '');
  const r = await readNewsEvents(new Request(q), { NEWS_DB: new EventDB() });
  return { status: r.status, payload: await r.json() };
};

test('Latest defaults to chronology even when older event has higher priority', async () => {
  const { status, payload } = await collect('ru');
  assert.equal(status, 200);
  assert.deepEqual(
    payload.articles.map(x => x.event_id),
    ['today8', 'yesterday7', 'old9'],
  );
  assert.equal(payload.sort, 'latest');
});

test('Priority ordering is explicit and does not silently leak into Latest', async () => {
  const { payload } = await collect('ru', 'priority');
  assert.deepEqual(
    payload.articles.map(x => x.event_id),
    ['old9', 'today8', 'yesterday7'],
  );
  assert.equal(payload.sort, 'priority');
});

test('RU/HE stable event order and pagination for both sort modes', async () => {
  for (const sort of ['latest', 'priority']) {
    for (const limit of [1, 3]) {
      const ru = (await collect('ru', sort, 0, limit)).payload;
      const he = (await collect('he', sort, 0, limit)).payload;
      assert.deepEqual(
        ru.articles.map(x => x.event_id),
        he.articles.map(x => x.event_id),
      );
      assert.equal(ru.feed_order_hash, he.feed_order_hash);
    }
  }
  const invalid = await collect('ru', 'ancient');
  assert.equal(invalid.status, 400);
});

test('Hebrew news pages localize only returned rows, not the entire candidate pool', async () => {
  const rows = Array.from({ length: 32 }, (_, i) => ({
    ...events[0],
    event_id: 'page-' + i,
    id: 'page-' + i,
    source: 'Publisher ' + (i % 4),
    headline: 'Update ' + i,
    last_seen_ms: when + i * 60_000,
    published_ms: when + i * 60_000,
    event_priority: 7,
    priority: 7,
    he_hash: null,
    he_title: null,
  }));
  let translations = 0;
  const db = {
    prepare(sql) {
      if (sql.includes('FROM news_event_groups e JOIN news_items n'))
        return {
          bind() {
            return this;
          },
          all: async () => ({ results: rows }),
        };
      if (sql.includes('FROM regional_i18n WHERE kind=?'))
        return {
          bind() {
            return this;
          },
          first: async () => {
            translations++;
            return null;
          },
        };
      throw Error('Unexpected SQL: ' + sql.slice(0, 90));
    },
  };
  const response = await readNewsEvents(
    new Request('https://rw.example/api/news?lang=he&sort=priority&limit=4&offset=8'),
    { NEWS_DB: db },
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.articles.length, 4);
  assert.equal(body.total_events, 32);
  assert.equal(body.articles[0].feed_rank, 8);
  assert.equal(translations, 4, 'i18n D1 reads should be bounded by page size, not 32 source rows');
  const ru = await readNewsEvents(
    new Request('https://rw.example/api/news?lang=ru&sort=priority&limit=4&offset=8'),
    { NEWS_DB: db },
  );
  const ruBody = await ru.json();
  assert.deepEqual(
    body.articles.map(x => x.event_id),
    ruBody.articles.map(x => x.event_id),
  );
  assert.equal(body.feed_order_hash, ruBody.feed_order_hash);
});

test('Hebrew native source alternatives are fetched only for selected news page', async () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({
    ...events[0],
    event_id: 'he-page-' + i,
    id: 'he-page-' + i,
    source: 'Publisher ' + i,
    headline: 'English report ' + i,
    last_seen_ms: when + i * 60_000,
    published_ms: when + i * 60_000,
    event_priority: 7,
    priority: 7,
    he_hash: null,
    he_title: null,
    sources_json: JSON.stringify([{ language: 'he', article_id: 'native-' + i }]),
  }));
  const selectedIds = [];
  const db = {
    prepare(sql) {
      if (sql.includes('FROM news_event_groups e JOIN news_items n'))
        return {
          bind() {
            return this;
          },
          all: async () => ({ results: rows }),
        };
      if (sql.startsWith('SELECT id,source,headline,headline_ru')) {
        return {
          bind(...ids) {
            selectedIds.push(...ids);
            const native = ids.map(id => ({
              id,
              source: 'Native Hebrew',
              headline: 'דיווח מקורי',
              summary: 'מידע מקורי',
              comment: null,
              headline_ru: null,
              summary_ru: null,
              url: 'https://example.org/' + id,
              published_ms: when,
              priority: 7,
            }));
            return { all: async () => ({ results: native }) };
          },
        };
      }
      if (sql.includes('FROM regional_i18n WHERE kind=?'))
        return {
          bind() {
            return this;
          },
          first: async () => null,
        };
      throw Error('Unexpected SQL: ' + sql.slice(0, 90));
    },
  };
  const response = await readNewsEvents(new Request('https://rw.example/api/news?lang=he&limit=3&offset=6'), {
    NEWS_DB: db,
  });
  const result = await response.json();
  assert.equal(response.status, 200);
  assert.equal(selectedIds.length, 3, 'native candidate lookups must not load all 20 events');
  assert.equal(result.articles.length, 3);
  assert.ok(result.articles.every(x => x.display_article_id.startsWith('native-')));
  assert.ok(result.articles.every(x => x.content_language === 'he'));
});

test('archive explicitly requests latest ordering and avoids duplicate homepage poll', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const root = resolve(import.meta.dirname, '../..');
  const archive = readFileSync(resolve(root, 'frontend/src/components/NewsArchive/NewsArchive.js'), 'utf8');
  const app = readFileSync(resolve(root, 'frontend/src/app/App.js'), 'utf8');
  const { default: vm } = await import('node:vm');
  const source = archive
    .replace(/^import\s+[^\n]+\n/gm, '')
    .replace(/^export\s+(?=(?:function|const)\s)/gm, '');
  const q = vm.runInNewContext(source + '\nrwArchiveRequest({language:"ru",page:1,sort:"latest"})', {
    URLSearchParams,
  });
  const u = new URL(q, 'https://rw.test');
  assert.equal(
    u.searchParams.get('sort'),
    'latest',
    'Archive must request chronological order through the server',
  );
  assert.equal(u.searchParams.get('offset'), '0');

  assert.ok(
    !app.includes('const pages=route==="/"||route==="/events"'),
    'Event page must not poll an unused home news feed',
  );
});

test('C-01/C-03/C-05: event update time, original publication and assertions are distinct and locale-stable', async () => {
  const old = when - 2 * 86400000,
    latest = when + 60000;
  const sourceClaims = [
    {
      article_id: 'o1',
      source: 'BBC Middle East',
      publisher: 'bbc',
      published_ms: old,
      source_assertion: 'death_not_confirmed_by_idf',
      claimed_by: 'BBC Middle East',
    },
    {
      article_id: 'o2',
      source: 'Times of Israel',
      publisher: 'toi',
      published_ms: latest,
      source_assertion: 'reported_death',
      claimed_by: 'Times of Israel',
    },
  ];
  const report = {
    ...events[0],
    event_id: 'chronology-claim',
    id: 'o1',
    source: 'BBC Middle East',
    published_ms: old,
    last_seen_ms: latest,
    verification_status: 'multi_outlet_reporting',
    source_count: 2,
    origin_count: 2,
    sources_json: JSON.stringify(sourceClaims),
  };
  const db = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        all: async () => ({
          results: sql.includes('FROM news_event_groups e JOIN news_items n') ? [report] : [],
        }),
        first: async () => null,
      };
    },
  };
  const data = [];
  for (const lang of ['ru', 'he']) {
    const response = await readNewsEvents(
      new Request('https://rw.example/api/news?lang=' + lang + '&sort=latest'),
      { NEWS_DB: db },
    );
    assert.equal(response.status, 200);
    data.push((await response.json()).articles[0]);
  }
  for (const row of data) {
    assert.equal(row.event_last_seen_ms, latest);
    assert.equal(row.event_first_seen_ms, old);
    assert.equal(row.representative_published_ms, old);
    assert.equal(row.published_ms, latest, 'existing event-card timestamp remains stable');
    assert.equal(row.sort_basis, 'event_last_seen_ms');
    assert.equal(row.independent_verification, 'not_established');
    assert.deepEqual(
      row.source_assertions,
      sourceClaims.map(s => ({
        article_id: s.article_id,
        source: s.source,
        claimed_by: s.claimed_by,
        source_assertion: s.source_assertion,
      })),
    );
  }
  assert.deepEqual(
    data.map(x => x.event_id),
    ['chronology-claim', 'chronology-claim'],
  );
});

test('B-03 preserves original headline/summary/hash and per-field translation state across RU and HE', async () => {
  const { createHash } = await import('node:crypto');
  const headline = 'Israel and Iran discuss regional security';
  const summary = 'Officials discussed regional security after new diplomatic statements.';
  const english = {
    ...events[0],
    event_id: 'provenance-original',
    id: 'source-en',
    source: 'BBC Middle East',
    headline,
    summary,
    headline_ru: 'Израиль и Иран обсуждают региональную безопасность',
    summary_ru: 'Официальные лица обсудили региональную безопасность после новых дипломатических заявлений.',
    sources_json: JSON.stringify([
      { article_id: 'source-en', language: 'en', source: 'BBC Middle East', published_ms: when },
    ]),
  };
  const db = {
    prepare() {
      return {
        bind() {
          return this;
        },
        all: async () => ({ results: [english] }),
        first: async () => null,
      };
    },
  };
  const originalHash = createHash('sha256')
    .update(JSON.stringify([headline, summary]))
    .digest('hex');
  const ru = await (
    await readNewsEvents(new Request('https://rw.example/api/news?lang=ru'), { NEWS_DB: db })
  ).json();
  const he = await (
    await readNewsEvents(new Request('https://rw.example/api/news?lang=he'), { NEWS_DB: db })
  ).json();
  for (const record of [ru.articles[0], he.articles[0]]) {
    assert.equal(record.original_language, 'en');
    assert.equal(record.original_headline, headline);
    assert.equal(record.original_summary, summary);
    assert.equal(
      record.source_hash,
      originalHash,
      'hash must describe the immutable original, never headline_ru',
    );
    assert.equal(record.event_id, 'provenance-original');
  }
  assert.equal(ru.articles[0].translation_state, 'translated');
  assert.equal(ru.articles[0].field_translation_status.headline, 'available');
  assert.equal(ru.articles[0].field_translation_status.summary, 'available');
  assert.equal(he.articles[0].field_translation_status.headline, 'pending');
  assert.equal(he.articles[0].field_translation_status.summary, 'pending');
});

test('C-02 live-source platform restriction must not become a military strike from a background church attack', () => {
  const docs = [
    article(
      'jo-aj',
      'Al Jazeera',
      'Jordan bans Telegram over national security concerns',
      "The measure comes amid a security crackdown after last month's deadly attack on a Greek Orthodox church.",
      0,
    ),
    article(
      'jo-toi',
      'Times of Israel',
      'Jordan blocks Telegram messaging app over ‘national security’ concerns',
      "Kingdom says move safeguards citizens against 'attempts to spread extremism and radicalization'; block comes just weeks after terror attack on Jordanian church killed 9",
      20,
    ),
  ];
  for (const doc of docs) {
    const parsed = analyze(doc);
    assert.equal(parsed.topic, 'governance', 'a policy ban is not a new attack: ' + doc.source);
    assert.equal(parsed.policy, 'candidate');
    assert.equal(
      parsed.claim_about_death,
      'not_reported',
      'prior church attack is historical context, not deaths from this ban',
    );
  }
  const g = group(docs);
  assert.equal(g.groups.length, 1, 'two publishers cover one regulatory event');
  assert.equal(g.groups[0].members.length, 2);
});

test('C-02 source-declared opinion and syndicated copies cannot inflate factual news grouping', () => {
  const originals = [
    {
      ...article(
        'op-jns',
        'JNS',
        'Why the negotiating table won’t work with the Iranian regime',
        'An agreement is only as reliable as the willingness of the parties to honor it.',
        0,
      ),
      url: 'https://www.jns.org/opinion/gerald-platt/why-the-negotiating-table-wont-work-with-the-iranian-regime',
    },
    article(
      'op-arutz',
      'Arutz Sheva',
      'Why the negotiating table won’t work with the Iranian regime',
      'An agreement is only as reliable as the willingness of the parties to honor it. Opinion.',
      50,
    ),
  ];
  const g = group(originals);
  assert.equal(g.groups.length, 0);
  assert.deepEqual(
    g.held.map(x => x.type),
    ['opinion', 'opinion'],
  );
});

test('C-02 distinct political actors deciding on Netanyahu unity government are different events', () => {
  const decisions = [
    article(
      'golan',
      'Jerusalem Post / Israel',
      'Golan rules out unity government with Netanyahu, warns of new Iran war by caretaker government',
      'The Democrats chairman said the opposition must form a government quickly, warning that history will judge us if it fails to prevent another war.',
      0,
    ),
    article(
      'liberman',
      'Jerusalem Post / Israel',
      "Liberman's party rules out Netanyahu unity government as Eisenkot faces growing coalition pressure",
      'Yisrael Beytenu MK Yulia Malinovsky ruled out joining a Netanyahu-led unity government as Eisenkot struggles to secure a majority amid negotiations with Likud and haredi parties.',
      360,
    ),
  ];
  const g = group(decisions);
  assert.equal(g.held.length, 0);
  assert.equal(g.groups.length, 2);
});

test('C-02 protect two independent outlets reporting the same attributed statement', () => {
  const pair = [
    article(
      'eu-1',
      'Arutz Sheva',
      "Netanyahu warns Europe: 'You are a target' as he Meets Czech PM in Jerusalem",
      'Netanyahu warned Europe about the Iranian threat during the Czech prime minister visit.',
      0,
    ),
    article(
      'eu-2',
      'Jerusalem Post / Israel',
      "'Europe is a target': Netanyahu warns of Iranian threat during Czech PM's Israel visit",
      'Prime Minister Netanyahu told his Czech counterpart Iran is a threat to Europe.',
      120,
    ),
  ];
  const g = group(pair);
  assert.equal(g.held.length, 0);
  assert.equal(g.groups.length, 1);
  assert.equal(g.groups[0].members.length, 2);
  assert.equal(new Set(g.groups[0].members.map(x => x.owner)).size, 2);
});

test('C-02 regulatory grouping requires the same restricted service, not only the same country and policy words', () => {
  const a = article(
    'reg-a',
    'BBC Middle East',
    'Jordan bans Telegram over national security concerns',
    'Government cites national security concerns for the service restriction.',
    0,
  );
  const b = article(
    'reg-b',
    'France 24',
    'Jordan blocks Signal over national security concerns',
    'Government cites national security concerns for the service restriction.',
    10,
  );
  const { groups, held } = group([a, b]);
  assert.equal(held.length, 0);
  assert.equal(groups.length, 2, 'two distinct applications are not one regulatory event');
});

test('C-05 reconcile preserves measured discovery timestamp per attributed source', async () => {
  const { reconcile } = await import('../../backend/editor/src/news/events.mjs');
  const discovered = when + 4500000,
    published = when;
  const source = {
    ...article(
      'clock-1',
      'BBC Middle East',
      'Israel and Iran hold regional security talks',
      'Diplomats in Israel and Iran held regional security talks.',
      0,
    ),
    discovered_ms: discovered,
  };
  const writes = [],
    reads = [];
  const db = {
    prepare(sql) {
      const stmt = {
        args: [],
        bind(...args) {
          this.args = args;
          return this;
        },
        async all() {
          reads.push(sql);
          if (sql.includes('FROM news_items n LEFT JOIN regional_i18n')) return { results: [source] };
          if (sql.includes('SELECT article_id,event_id FROM news_event_members')) return { results: [] };
          if (
            sql.startsWith(
              'SELECT event_id,representative_id,topic,priority,signature,sources_json FROM news_event_groups',
            )
          )
            return { results: [] };
          throw Error('unexpected SELECT ' + sql);
        },
        async run() {
          return { meta: { changes: 1 } };
        },
      };
      stmt.sql = sql;
      return stmt;
    },
    async batch(items) {
      writes.push(...items);
      return [];
    },
  };
  const result = await reconcile(db, when + 5000000);
  assert.equal(result.events, 1);
  assert.ok(
    reads.some(x => x.includes('n.discovered_ms')),
    'source-select must include actual D1 discovery time',
  );
  const upsert = writes.find(x => x.sql.startsWith('INSERT INTO news_event_groups('));
  assert.ok(upsert, 'materialized group must be written through the existing batch');
  const sources = JSON.parse(upsert.args[10]);
  assert.equal(sources.length, 1);
  assert.equal(sources[0].published_ms, published);
  assert.equal(
    sources[0].collected_ms,
    discovered,
    'original source discovery must never be inferred from publication',
  );
});

test('C-01/C-05 distinguish publishing, collecting and unknown event occurrence in RU/HE', async () => {
  const created = when - 2 * 3600000,
    latest = when + 30 * 60000;
  const firstCollected = created + 2 * 3600000,
    secondCollected = latest + 45 * 60000;
  const sources = [
    {
      article_id: 'clock-old',
      source: 'BBC Middle East',
      publisher: 'bbc',
      url: 'https://example.org/old',
      published_ms: created,
      collected_ms: firstCollected,
      source_assertion: 'not_reported',
    },
    {
      article_id: 'clock-new',
      source: 'Times of Israel',
      publisher: 'toi',
      url: 'https://example.org/new',
      published_ms: latest,
      collected_ms: secondCollected,
      source_assertion: 'not_reported',
    },
  ];
  const event = {
    ...events[0],
    event_id: 'clock-event',
    id: 'clock-old',
    published_ms: created,
    last_seen_ms: latest,
    sources_json: JSON.stringify(sources),
    source_count: 2,
    origin_count: 2,
  };
  const db = {
    prepare(sql) {
      return {
        bind() {
          return this;
        },
        all: async () => ({
          results: sql.includes('FROM news_event_groups e JOIN news_items n') ? [event] : [],
        }),
        first: async () => null,
      };
    },
  };
  const seen = [];
  for (const lang of ['ru', 'he']) {
    const res = await readNewsEvents(
      new Request('https://regional-watch.example/api/news?lang=' + lang + '&sort=latest'),
      { NEWS_DB: db },
    );
    assert.equal(res.status, 200);
    const item = (await res.json()).articles[0];
    seen.push(item);
    assert.equal(item.event_earliest_published_ms, created);
    assert.equal(item.event_latest_published_ms, latest);
    assert.equal(item.event_first_collected_ms, firstCollected);
    assert.equal(item.event_last_collected_ms, secondCollected);
    assert.equal(item.event_at_ms, null, 'RSS publication is not observed event occurrence');
    assert.equal(item.event_first_seen_ms, created, 'backward-compatible field remains publication-based');
    assert.equal(item.event_first_seen_basis, 'source_publication');
    assert.equal(item.published_ms, latest, 'legacy timestamp remains compatible');
    assert.deepEqual(
      item.sources.map(s => s.collected_ms),
      [firstCollected, secondCollected],
    );
  }
  assert.deepEqual(
    seen.map(x => x.event_first_collected_ms),
    [firstCollected, firstCollected],
  );
  const missing = {
    ...event,
    sources_json: JSON.stringify([
      { article_id: 'legacy', source: 'BBC Middle East', published_ms: created },
    ]),
  };
  const legacyDB = {
    prepare() {
      return {
        bind() {
          return this;
        },
        all: async () => ({ results: [missing] }),
        first: async () => null,
      };
    },
  };
  const old = await (
    await readNewsEvents(new Request('https://regional-watch.example/api/news?lang=ru'), {
      NEWS_DB: legacyDB,
    })
  ).json();
  assert.equal(
    old.articles[0].event_first_collected_ms,
    null,
    'old index has unknown discovery time, not fabricated 0',
  );
  assert.equal(old.articles[0].event_last_collected_ms, null);
});

test('C-01 optional order-hash continuation detects changed feed before returning overlapping pages', async () => {
  let rows = [...events];
  let dbReads = 0;
  const db = {
    prepare(sql) {
      dbReads++;
      if (!sql.includes('FROM news_event_groups e JOIN news_items n'))
        throw Error('unexpected database query: ' + sql);
      return {
        bind() {
          return this;
        },
        all: async () => ({ results: rows }),
      };
    },
  };
  const ask = async query =>
    await readNewsEvents(
      new Request('https://regional-watch.example/api/news?lang=ru&sort=latest&' + query),
      { NEWS_DB: db },
    );
  const first = await (await ask('limit=1&offset=0')).json();
  assert.match(first.feed_order_hash, /^[a-f0-9]{64}$/);
  const next = await ask('limit=1&offset=1&expected_order_hash=' + first.feed_order_hash);
  assert.equal(next.status, 200);
  assert.equal((await next.json()).articles[0].event_id, 'yesterday7');
  rows = [
    {
      ...events[0],
      event_id: 'newest',
      id: 'newest',
      published_ms: when + 5 * 3600000,
      last_seen_ms: when + 5 * 3600000,
    },
    ...rows,
  ];
  const stale = await ask('limit=1&offset=1&expected_order_hash=' + first.feed_order_hash);
  assert.equal(stale.status, 409, 'old offset must not silently serve duplicate after newer insert');
  const mismatch = await stale.json();
  assert.equal(mismatch.error, 'feed_changed');
  assert.match(mismatch.feed_order_hash, /^[a-f0-9]{64}$/);
  assert.notEqual(mismatch.feed_order_hash, first.feed_order_hash);
  assert.equal(mismatch.restart_offset, 0);
  const before = dbReads;
  const invalid = await ask('limit=1&offset=1&expected_order_hash=not-a-sha');
  assert.equal(invalid.status, 400);
  assert.equal((await invalid.json()).error, 'invalid_order_hash');
  assert.equal(dbReads, before, 'invalid token must be rejected before D1 reads');
});

test('C-02 live Jordan court verdict stays a judicial event, not a military strike or a reported new death', () => {
  const headlines = [
    article(
      'court-aj',
      'Al Jazeera',
      'Jordan sentences three men to death by hanging after deadly church attack',
      'This is a breaking news story.',
      0,
    ),
    article(
      'court-f24',
      'France 24',
      'Three sentenced to death over Jordan church attack',
      'A Jordanian court sentenced gunmen responsible for an earlier attack that killed nine people.',
      20,
    ),
    article(
      'court-bbc',
      'BBC Middle East',
      'Three men sentenced to death in Jordan over fatal church mass shooting',
      'The attack killed nine and injured others last month.',
      40,
    ),
  ];
  for (const row of headlines) {
    const a = analyze(row);
    assert.equal(a.topic, 'governance', 'judicial sentencing must not inherit attack topic from background');
    assert.equal(
      a.claim_about_death,
      'not_reported',
      'a death sentence is not a claim that people died today',
    );
    assert.equal(a.policy, 'candidate');
  }
  const output = group(headlines);
  assert.equal(output.held.length, 0);
  assert.equal(output.groups.length, 1, 'three reports of a same court decision should still group');
  assert.equal(output.groups[0].members.length, 3);
});

test('C-03 judicial verdict and actual lethal strike remain distinct despite same country and fatalities vocabulary', () => {
  const verdict = article(
    'verdict',
    'BBC Middle East',
    'Jordan court sentences three suspects to death over church attack',
    'Nine people were killed in an attack last month.',
    0,
  );
  const violence = article(
    'attack',
    'Al Jazeera',
    'Jordan military strikes militant targets after church attack',
    'An airstrike hit armed targets in retaliation for the attack.',
    5,
  );
  const g = group([verdict, violence]);
  assert.equal(analyze(verdict).claim_about_death, 'not_reported');
  assert.equal(g.groups.length, 2);
});

test('C-06 filters whole event pool before sort, pagination, i18n and includes all member sources', async () => {
  const sourceEvents = [
    {
      ...events[0],
      event_id: 'older',
      id: 'older',
      source: 'BBC Middle East',
      topic: 'strike',
      event_priority: 10,
      last_seen_ms: when - 4 * 86400000,
      sources_json: JSON.stringify([
        { source: 'BBC Middle East', publisher: 'bbc', published_ms: when - 4 * 86400000 },
      ]),
    },
    {
      ...events[1],
      event_id: 'matching',
      id: 'matching',
      source: 'Times of Israel',
      topic: 'military',
      event_priority: 8,
      verification_status: 'multi_outlet_reporting',
      last_seen_ms: when + 120000,
      sources_json: JSON.stringify([
        { source: 'BBC Middle East', publisher: 'bbc', published_ms: when + 120000 },
        { source: 'Times of Israel', publisher: 'toi', published_ms: when + 120000 },
      ]),
    },
    {
      ...events[2],
      event_id: 'other',
      id: 'other',
      source: 'Jerusalem Post / Israel',
      topic: 'military',
      event_priority: 9,
      verification_status: 'single_origin_reporting',
      last_seen_ms: when - 86400000,
      sources_json: JSON.stringify([
        { source: 'Jerusalem Post / Israel', publisher: 'jpost', published_ms: when - 86400000 },
      ]),
    },
  ];
  const db = {
    prepare(sql) {
      if (sql.includes('FROM regional_i18n WHERE kind=?'))
        return {
          bind() {
            return this;
          },
          first: async () => null,
        };
      if (!sql.includes('FROM news_event_groups e JOIN news_items n'))
        throw Error('Unexpected database query');
      return {
        bind() {
          return this;
        },
        all: async () => ({ results: sourceEvents }),
      };
    },
  };
  const query =
    'source=Times%20of%20Israel&category=military&verification=multi_outlet_reporting&min_priority=8&from_ms=' +
    when +
    '&to_ms=' +
    (when + 3600000) +
    '&sort=latest&limit=1';
  const results = [];
  for (const lang of ['ru', 'he']) {
    const res = await readNewsEvents(new Request('https://rw.example/api/news?lang=' + lang + '&' + query), {
      NEWS_DB: db,
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    results.push(body);
    assert.deepEqual(
      body.articles.map(x => x.event_id),
      ['matching'],
    );
    assert.equal(body.total_events, 1);
    assert.equal(body.next_offset, null);
    assert.deepEqual(body.applied_filters, {
      sources: ['Times of Israel'],
      categories: ['military'],
      verifications: ['multi_outlet_reporting'],
      min_priority: 8,
      from_ms: when,
      to_ms: when + 3600000,
    });
  }
  assert.equal(results[0].feed_order_hash, results[1].feed_order_hash);
  // 29.12: the outlet filter offered only outlets of the newest 40 items, so a
  // rare one could not be chosen. The answer names every outlet of the feed.
  const everyOutlet = [...new Set(sourceEvents.map(x => x.source))].sort((a, b) => a.localeCompare(b));
  assert.ok(everyOutlet.length > 1);
  for (const body of results) assert.deepEqual(body.outlets, everyOutlet);
});

test('C-06 multiselect filtering returns deterministic page ranks and 409 on changed filter continuation', async () => {
  const rows = events.map((event, i) => ({
    ...event,
    topic: i === 2 ? 'military' : 'strike',
    source_count: 1,
    sources_json: JSON.stringify([
      {
        source: i === 2 ? 'Jerusalem Post / Israel' : 'BBC Middle East',
        publisher: 'other',
        published_ms: event.last_seen_ms,
      },
    ]),
  }));
  const db = {
    prepare() {
      return {
        bind() {
          return this;
        },
        all: async () => ({ results: rows }),
      };
    },
  };
  const base =
    'https://rw.example/api/news?lang=ru&source=BBC%20Middle%20East&source=Jerusalem%20Post%20%2F%20Israel&category=strike&category=military&limit=1&sort=latest';
  const p1 = await (await readNewsEvents(new Request(base + '&offset=0'), { NEWS_DB: db })).json();
  assert.equal(p1.total_events, 3);
  assert.equal(p1.articles[0].feed_rank, 0);
  const p2 = await readNewsEvents(new Request(base + '&offset=1&expected_order_hash=' + p1.feed_order_hash), {
    NEWS_DB: db,
  });
  assert.equal(p2.status, 200);
  assert.equal((await p2.json()).articles[0].feed_rank, 1);
  const changed = await readNewsEvents(
    new Request(
      base + '&offset=1&to_ms=' + (when - 2 * 86400000) + '&expected_order_hash=' + p1.feed_order_hash,
    ),
    { NEWS_DB: db },
  );
  assert.equal(changed.status, 409);
  assert.equal((await changed.json()).error, 'feed_changed');
});

test('C-06 rejects invalid ranges and filter values before touching D1', async () => {
  const db = {
    prepare() {
      throw Error('Rejected filter must not query DB');
    },
  };
  const invalid = [
    'from_ms=yesterday',
    'from_ms=2000000000000&to_ms=1000000000000',
    'min_priority=11',
    'category=%20',
    'verification=not%20a%20slug',
    'source=',
    'source=' + 'a'.repeat(150),
  ];
  for (const query of invalid) {
    const res = await readNewsEvents(new Request('https://rw.example/api/news?' + query), { NEWS_DB: db });
    assert.equal(res.status, 400, 'Should reject ' + query);
    assert.equal((await res.json()).error, 'invalid_filters');
  }
});

test('C-02 weekly and daily multi-incident briefings stay out of the factual incident index', () => {
  const roundup = article(
    'brief',
    'BBC Middle East',
    'Middle East weekly briefing: Israel and Iran military developments',
    'A weekly briefing with separate news from Gaza, Israel and Iran.',
    0,
  );
  const result = group([roundup]);
  assert.equal(result.groups.length, 0, 'a roundup is not a single incident');
  assert.equal(result.held.length, 1, 'original remains available for review; do not delete raw news');
  assert.equal(result.held[0].type, 'roundup');
});

test('C-03 current fatalities are not erased by unrelated historical context in a later sentence', () => {
  const current = article(
    'casualty',
    'BBC Middle East',
    'Israeli strike hits Gaza neighbourhood',
    'Two people were killed in the attack today. Last week, another unrelated attack was reported.',
    0,
  );
  const background = article(
    'policy',
    'Times of Israel',
    'Jordan blocks messaging platform over national security concerns',
    "The restriction follows last month's attack on a church that killed nine people.",
    0,
  );
  assert.equal(analyze(current).claim_about_death, 'reported_death');
  assert.equal(
    analyze(background).claim_about_death,
    'not_reported',
    'historical death is context, not current policy casualties',
  );
});

// D1 budget (19.11): reconcile ran ~730 no-op upserts + a full DELETE scan every 5 minutes.
// A second pass over an unchanged pool must send no writes; a real change writes only that group.
function reconcileDb(pool, state) {
  const writes = [],
    runs = [];
  const db = {
    prepare(sql) {
      const stmt = {
        sql,
        args: [],
        bind(...a) {
          this.args = a;
          return this;
        },
        async all() {
          if (sql.includes('FROM news_items n LEFT JOIN regional_i18n')) return { results: pool };
          if (sql.startsWith('SELECT article_id,event_id FROM news_event_members'))
            return {
              results: [...state.members].map(([article_id, event_id]) => ({ article_id, event_id })),
            };
          if (
            sql.startsWith(
              'SELECT event_id,representative_id,topic,priority,signature,sources_json FROM news_event_groups',
            )
          )
            return { results: [...state.groups.values()] };
          throw Error('unexpected SELECT ' + sql);
        },
        async run() {
          runs.push(sql);
          return { meta: { changes: 0 } };
        },
      };
      return stmt;
    },
    async batch(items) {
      for (const w of items) {
        writes.push(w);
        if (w.sql.startsWith('INSERT INTO news_event_groups(')) {
          const [event_id, representative_id, topic, priority, , , , , , , sources_json, signature] = w.args;
          state.groups.set(event_id, { event_id, representative_id, topic, priority, signature, sources_json });
        } else if (w.sql.startsWith('INSERT INTO news_event_members('))
          state.members.set(w.args[0], w.args[1]);
      }
      return [];
    },
  };
  return { db, writes, runs };
}
test('D1 budget: reconcile over an unchanged pool sends no writes and skips the orphan scan', async () => {
  const { reconcile } = await import('../../backend/editor/src/news/events.mjs');
  const pool = [
    article(
      'd1-a',
      'BBC Middle East',
      'Israel and Iran hold regional security talks',
      'Diplomats held talks.',
      0,
    ),
    article('d1-b', 'Reuters', 'Lebanon border shelling reported overnight', 'Shelling near the border.', 10),
  ];
  const state = { members: new Map(), groups: new Map() };
  const offHour = when + 20 * 60000; // not in the first 5 minutes of an hour
  const first = reconcileDb(pool, state);
  await reconcile(first.db, offHour);
  assert.ok(first.writes.length >= 4, 'first pass materializes groups and members');
  const second = reconcileDb(pool, state);
  await reconcile(second.db, offHour + 300000);
  assert.equal(second.writes.length, 0, 'unchanged pool: no group/member upserts');
  assert.ok(!second.runs.some(s => s.includes('NOT EXISTS')), 'no orphan DELETE scan when nothing changed');
});
test('D1 budget: a changed group is rewritten alone; hourly safety pass still runs the orphan scan', async () => {
  const { reconcile } = await import('../../backend/editor/src/news/events.mjs');
  const a = article(
    'd1-c',
    'BBC Middle East',
    'Israel and Iran hold regional security talks',
    'Diplomats held talks.',
    0,
  );
  const b = article(
    'd1-d',
    'Reuters',
    'Lebanon border shelling reported overnight',
    'Shelling near the border.',
    10,
  );
  const state = { members: new Map(), groups: new Map() };
  const t = when + 20 * 60000;
  await reconcile(reconcileDb([a, b], state).db, t);
  const later = article(
    'd1-e',
    'Reuters',
    'Lebanon border shelling reported overnight',
    'Shelling near the border, again.',
    20,
  );
  const third = reconcileDb([a, b, later], state);
  await reconcile(third.db, t + 300000);
  const groupWrites = third.writes.filter(w => w.sql.startsWith('INSERT INTO news_event_groups('));
  const memberWrites = third.writes.filter(w => w.sql.startsWith('INSERT INTO news_event_members('));
  assert.ok(groupWrites.length >= 1, 'the changed group is written');
  assert.ok(
    !memberWrites.some(w => w.args[0] === 'd1-c'),
    'untouched member of another group is not rewritten',
  );
  assert.ok(
    memberWrites.some(w => w.args[0] === 'd1-e'),
    'the new member is written',
  );
  const hourly = reconcileDb([a, b, later], state);
  const topOfHour = Math.floor((t + 3600000) / 3600000) * 3600000 + 60000;
  await reconcile(hourly.db, topOfHour);
  assert.ok(
    hourly.runs.some(s => s.includes('NOT EXISTS')),
    'hourly safety pass keeps orphan cleanup',
  );
});

test('21.11: one Gaza strike told by two outlets merges by struck object and death toll; a different toll does not', async () => {
  const { analyze: an, sameEvent: same } = await import('../../backend/editor/src/news/events.mjs');
  const aj = an({
    id: 'aj',
    source: 'Al Jazeera',
    headline: 'Israeli strike hits food aid vehicle in Gaza, killing three',
    summary: 'Three Palestinians were killed in an Israeli air attack on a vehicle carrying food.',
    published_ms: 1795283659000,
  });
  const toi = an({
    id: 'toi',
    source: 'Times of Israel',
    headline: 'Israeli strike in Gaza City kills 3; IDF says it hit terrorists masquerading as aid workers',
    summary:
      'Army says unmarked vehicle it struck was ferrying Islamic Jihad operatives, one of whom was fired by aid group for terror ties, as they were bringing food and supplies to comrades',
    published_ms: 1795285971000,
  });
  assert.deepEqual(same(aj, toi), { ok: true, why: 'same_struck_object' });
  const other = an({
    id: 'other',
    source: 'Times of Israel',
    headline: 'Israeli strike on vehicle in Gaza kills 5',
    summary: 'Five people were killed when a car was hit in Khan Younis.',
    published_ms: 1795285971000,
  });
  assert.equal(same(aj, other).ok, false, 'a different death toll is a different strike');
  const late = an({ ...toi, id: 'late', published_ms: 1795283659000 + 8 * 3600000 });
  assert.equal(same(aj, late).ok, false, 'beyond 6 h the rule does not apply');
});

test('29.11 Pakistan troop dispatch stays separate from coalition strikes after mixed follow-ups', () => {
  // The two end rows are the observed news items; the intervening headlines
  // model a summary combining both topics, not two additional source reports.
  const coal = {
    ...article(
      'coalition',
      'Al Jazeera',
      'Saudi-led coalition strikes Houthi targets in Yemen',
      'Saudi-led coalition released video showing strikes in Yemen targeting ‘vital resources’ of Houthi missile production.',
    ),
    published_ms: 1795943149000,
  };
  const mixed = {
    ...article(
      'mixed',
      'BBC Middle East',
      'Saudi-led coalition strikes Houthi targets in Yemen as Pakistan sends troops to Saudi Arabia',
      '',
    ),
    published_ms: coal.published_ms + 2 * 3600000,
  };
  const continued = {
    ...article(
      'continued',
      'France 24',
      'Saudi coalition strikes Houthi targets in Yemen; Pakistan to send troops to Saudi Arabia to strengthen defenses after Houthi attacks',
      '',
    ),
    published_ms: coal.published_ms + 4 * 3600000,
  };
  const troops = {
    ...article(
      'pakistan',
      'Times of Israel',
      'Pakistan to send troops to Saudi Arabia to strengthen defenses after Houthi attacks',
      "Islamabad's first known deployment under trilateral defense pact comes two days after member states reaffirmed support for Riyadh; no details disclosed on troop numbers or timing",
    ),
    published_ms: 1795968093000,
  };
  assert.equal(sameEvent(analyze(coal), analyze(mixed)).ok, true);
  assert.equal(sameEvent(analyze(mixed), analyze(continued)).ok, true);
  assert.equal(sameEvent(analyze(continued), analyze(troops)).ok, true);
  assert.equal(sameEvent(analyze(coal), analyze(troops)).ok, false);
  const { groups } = group([coal, mixed, continued, troops]);
  assert.deepEqual(
    groups.map(g => g.members.map(n => n.id)),
    [['coalition', 'mixed', 'continued'], ['pakistan']],
  );
});

test('a casualty update and confirmation do not split one strike', () => {
  const rows = [
    article(
      'initial',
      'BBC Middle East',
      'Reported Israeli strike at Nasser Hospital in Gaza',
      'The hospital confirmed that its surgery ward was hit.',
      0,
    ),
    article(
      'update',
      'Times of Israel',
      'Israeli strike at Nasser Hospital in Gaza wounds more patients',
      'An update from the surgery ward revises the toll after the hospital strike.',
      45,
    ),
    article(
      'confirmation',
      'France 24',
      'Nasser Hospital confirms casualties after the strike in Gaza',
      'The surgery ward head confirms the same incident and clarifies the numbers.',
      240,
    ),
  ];
  assert.deepEqual(
    group(rows).groups.map(g => g.members.map(x => x.id)),
    [['initial', 'update', 'confirmation']],
  );
});

const kuwaitInvestigation = [
  {
    ...article(
      'a937f9ff960103ddc31f555b',
      'Times of Israel',
      'US Army probe finds Iranian drone that killed 6 soldiers in Kuwait eluded defenses',
      'Troops say there were insufficient medical resources to respond to strike; investigation does not recommend disciplinary action',
    ),
    headline_ru:
      'Расследование армии США показало, что иранский беспилотник, убивший 6 солдат в Кувейте, обошел средства обороны',
    summary_ru:
      'Военнослужащие заявляют о нехватке медицинских ресурсов для ликвидации последствий удара; расследование не рекомендует принимать дисциплинарные меры.',
    published_ms: 1796192967000,
  },
  {
    ...article(
      '422c7ea6641ae21fabc50250',
      'Maariv',
      'הכטב"ם האיראני שאיש לא זיהה: שישה חיילים נהרגו - המחדל שנחשף בצבא האמריקני',
      'תחקיר צבאי חושף כי הכטב"ם האיראני שהרג שישה חיילים אמריקנים בכווית חמק ממערכות הגילוי.',
    ),
    headline_ru: 'Иранский беспилотник, ударивший по американской базе: его никто не заметил',
    // Opening clause of the saved translation; unrelated technical details omitted.
    summary_ru:
      'Военное расследование показало, что иранский беспилотник, убивший шестерых американских военнослужащих в Кувейте',
    published_ms: 1796192752000,
  },
];

test('02.12 Kuwait ToI and Maariv articles merge on the next rebuild after both existing translations arrive', async t => {
  const db = newsDb();
  t.after(() => db.raw.close());
  db.raw.exec(
    'CREATE TABLE news_event_members (article_id TEXT PRIMARY KEY, event_id TEXT NOT NULL, updated_ms INTEGER NOT NULL)',
  );
  for (const row of kuwaitInvestigation) addNews(db, { ...row, headline_ru: null, summary_ru: null });
  const now = 1796194000000;
  const groups = () =>
    db.rows('SELECT member_count FROM news_event_groups ORDER BY member_count').map(r => r.member_count);
  await rebuildEvents(db, now);
  assert.deepEqual(groups(), [1, 1]);
  await db
    .prepare('UPDATE news_items SET headline_ru=? WHERE id=?')
    .bind(kuwaitInvestigation[0].headline_ru, kuwaitInvestigation[0].id)
    .run();
  await rebuildEvents(db, now + 60_000);
  assert.deepEqual(groups(), [1, 1]);
  await db
    .prepare('UPDATE news_items SET headline_ru=? WHERE id=?')
    .bind(kuwaitInvestigation[1].headline_ru, kuwaitInvestigation[1].id)
    .run();
  await rebuildEvents(db, now + 120_000);
  assert.deepEqual(groups(), [1, 1], 'the reviewed headlines alone miss the match');
  await db
    .prepare('UPDATE news_items SET summary_ru=? WHERE id=?')
    .bind(kuwaitInvestigation[1].summary_ru, kuwaitInvestigation[1].id)
    .run();
  await rebuildEvents(db, now + 180_000);
  assert.deepEqual(groups(), [2]);
  assert.equal(new Set(db.rows('SELECT event_id FROM news_event_members').map(r => r.event_id)).size, 1);
});

test('cross-language translated leads can match without matching headlines or article-specific rules', () => {
  const en = article(
    'en-drill',
    'Times of Israel',
    'Joint military drill begins in Jordan',
    'Regional troops are training in Jordan.',
  );
  const he = article(
    'he-drill',
    'Maariv',
    'תרגיל צבאי משותף החל בירדן',
    'כוחות אזוריים משתתפים בתרגיל בירדן.',
  );
  const lead =
    'Совместные военные учения сухопутных подразделений начались в Иордании под руководством местного командования.';
  assert.equal(
    sameEvent(analyze({ ...en, summary_ru: lead }), analyze({ ...he, summary_ru: lead })).why,
    'stored_ru_identity',
  );
});

test('cross-language translated leads do not merge conflicting locations, tolls or later background', () => {
  const [en, he] = kuwaitInvestigation;
  const same = alt => sameEvent(analyze(en), analyze({ ...he, ...alt })).ok;
  assert.equal(same({ summary_ru: he.summary_ru.replace('Кувейте', 'Бахрейне') }), false);
  assert.equal(same({ summary_ru: he.summary_ru.replace('шестерых', 'семерых') }), false);
  assert.equal(
    same({ summary_ru: 'Другой беспилотник попал по складу в Кувейте. ' + he.summary_ru }),
    false,
    'a matching background sentence is not the reported incident',
  );
});

test('the D1 snapshot of the ToI and Maariv pair still matches with the alternate stored headline', () => {
  const [en, he] = kuwaitInvestigation;
  const current = {
    ...he,
    headline_ru:
      'Неидентифицированный иранский беспилотник унес жизни шестерых военнослужащих: в армии США вскрылся крупный провал',
  };
  assert.equal(group([en, current]).groups.length, 1);
});

test('a shared translated lead cannot override conflicting main strike actions', () => {
  const summary_ru = 'Коалиция нанесла удары по объектам хуситов в Йемене, сообщило командование.';
  const attack = {
    ...article(
      'core-attack',
      'Times of Israel',
      'Saudi-led coalition strikes Houthi targets in Yemen',
      'Backed by Saudi Arabia.',
    ),
    summary_ru,
  };
  const deployment = {
    ...article(
      'core-deployment',
      'Maariv',
      'Pakistan sends troops to Saudi Arabia after Houthi attacks',
      'The background is fighting in Yemen.',
      30,
    ),
    summary_ru,
  };
  const a = analyze(attack);
  const b = analyze(deployment);
  assert.equal(a.topic, 'strike');
  assert.equal(b.topic, 'strike');
  assert.equal(sameEvent(a, b).ok, false);
  assert.equal(group([attack, deployment]).groups.length, 2);
});
