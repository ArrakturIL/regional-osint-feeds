// 23.12 (owner): the «Политика» section — Israel's domestic politics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { analyze, sameEvent, reconcile } from '../../backend/editor/src/news/events.mjs';
import { newsTier } from '../../backend/editor/src/news/tier.mjs';
import { ingestNewsFeeds } from '../../backend/editor/src/news/ingestion.mjs';

const NOW = Date.parse('2026-12-23T02:00:00Z');
const item = (headline, source = 'Jerusalem Post / Israel', summary = '') => ({
  id: headline,
  source,
  headline,
  summary,
  url: 'https://example.org/a',
  published_ms: NOW - 3600000,
});
const verdict = (headline, source) => {
  const a = analyze(item(headline, source));
  return { topic: a.topic, policy: a.policy, score: a.score, tier: newsTier(item(headline, source)).tier };
};

test('neutrality: the same sentence gets the same verdict for every leader', () => {
  const same = (names, sentence, source) => {
    const all = names.map(name => verdict(sentence(name), source));
    for (const v of all) assert.deepEqual(v, all[0], sentence('X'));
    return all[0];
  };
  const EN = ['Netanyahu', 'Eisenkot', 'Lapid', 'Bennett', 'Liberman', 'Ben-Gvir', 'Smotrich', 'Deri'];
  const HE = ['נתניהו', 'איזנקוט', 'לפיד', 'ליברמן', 'בן גביר', 'סמוטריץ'];
  const RU = ['Нетаниягу', 'Айзенкот', 'Лапид', 'Либерман', 'Бен-Гвир', 'Смотрич'];
  const politics = { topic: 'politics', policy: 'candidate', score: 5, tier: 'normal' };
  assert.deepEqual(same(EN, n => `${n} says he will not back the budget`), politics);
  assert.deepEqual(same(EN, n => `${n} attacks judges over ruling, minister responds`), politics);
  assert.deepEqual(same(HE, n => `${n} הודיע על הצבעה בכנסת`, 'Maariv'), politics);
  assert.deepEqual(same(RU, n => `${n} высказался о бюджете`, 'NEWSru.co.il'), politics);
  assert.equal(same(EN, n => `${n} says talks will continue`).policy, 'candidate');
});

test('live headlines of 15-22.12: domestic politics is recognised in EN, HE and RU', () => {
  for (const [headline, source] of [
    ['Likud MKs seek to expel Nir Barkat after he called on Netanyahu to quit'],
    ['Gov’t appoints Rayten to Judicial Selection Committee after Levin law scrapped'],
    ['Israel faces early elections if Eisenkot government fails to pass 2027 budget by May'],
    ['Dozens injured at Israel’s biggest protest yet against new government', 'Al Jazeera'],
    ['Netanyahu escalates feud with Eisenkot, Liberman over alleged cancellation of Iran strike'],
    ['Knesset to probe claims of Iran strike', 'France 24'],
    ['המאבק של האופוזיציה השתלם: ההישג הגדול בחלוקת הוועדות', 'Maariv'],
    ['יו"ר יהדות התורה מודה: מנוף הלחץ החזק ביותר מול איזנקוט בדרך לקרוס', 'Maariv'],
    ['Финкомиссия Кнессета утвердила финансирование поездов, метро и дорог', 'NEWSru.co.il'],
  ])
    assert.deepEqual(
      verdict(headline, source),
      { topic: 'politics', policy: 'candidate', score: 5, tier: 'normal' },
      headline,
    );
});

test('war, diplomacy and other countries stay out of the section', () => {
  for (const headline of [
    'Israeli strikes in Gaza kill seven, health officials say, after Eisenkot meets Board of Peace',
    'Eisenkot, Liberman order strikes on Iran',
    'Rocket sirens sound in Jerusalem near the Knesset',
    'Eisenkot heads to US for Trump summit focused on Iran nuclear program',
    'Hezbollah supporters protest in Beirut amid stand-off with Lebanese government',
    'Iraqi militias protest government disarmament order',
    'Anti-Israel protest in London targets government',
    'Saudi-led coalition strikes Hodeidah port',
    'US House rejects defence budget for third time',
    'נזק לבית הכנסת בחיפה',
    'Выборы в Германии: израильские эксперты подводят итоги',
  ])
    assert.notEqual(analyze(item(headline)).topic, 'politics', headline);
  assert.equal(verdict('Israeli strikes in Gaza kill seven, officials say').tier, 'urgent');
  assert.equal(verdict('Eisenkot, Liberman order strikes on Iran').topic, 'strike');
});

test('figurative strikes and attacks are not urgent; real ones still are', () => {
  for (const headline of [
    'Israel Supreme Court strikes down judicial law',
    'Israeli unions strike over budget',
    'Israeli doctors announce nationwide strike over racism, violence against Arab doctors',
    'Israel and Greece strike a deal on gas exports',
    'Israeli Tata Electronics employee dies of heart attack during hike in India',
    'Netanyahu attacks attorney general over indictment',
  ])
    assert.equal(verdict(headline).tier, 'normal', headline);
  for (const headline of [
    'Israeli jets strike Hezbollah targets in Lebanon',
    'Iran strikes down an Israeli drone, one killed',
    'Hamas attacks Israeli troops in Gaza',
    'Israeli airstrike kills aid workers in Gaza',
  ])
    assert.equal(verdict(headline).tier, 'urgent', headline);
});

test('Russian words are matched whole: «государство» is neither a strike nor a court', () => {
  for (const headline of ['Израильское государство выделит средства', 'Израиль обсудил судоходство'])
    assert.equal(analyze(item(headline, 'NEWSru.co.il')).topic, 'other', headline);
  assert.ok(!analyze(item('Команда Израиля публикация романа', 'NEWSru.co.il')).region.has('oman'));
  assert.equal(analyze(item('Израиль нанес удар по Газе', 'NEWSru.co.il')).topic, 'strike');
});

test('different leaders are different political stories', () => {
  const a = analyze(item('Lapid rejects Israel budget plan before coalition vote'));
  const b = analyze(item('Smotrich rejects Israel budget plan before coalition vote'));
  assert.equal(sameEvent(a, b).ok, false);
});

function newsDb() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(`
    CREATE TABLE news_items (id TEXT PRIMARY KEY, source TEXT NOT NULL, headline TEXT NOT NULL, headline_ru TEXT, summary TEXT, url TEXT NOT NULL, published_ms INTEGER NOT NULL, discovered_ms INTEGER NOT NULL, priority INTEGER NOT NULL DEFAULT 0, comment TEXT, comment_model TEXT, comment_at_ms INTEGER, summary_ru TEXT);
    CREATE TABLE feed_status(name TEXT PRIMARY KEY,checked_ms INTEGER,status TEXT,http_status INTEGER,items_count INTEGER,error TEXT);
    CREATE TABLE source_controls(source TEXT PRIMARY KEY,disabled INTEGER,reason TEXT,until_ms INTEGER,updated_ms INTEGER);
    CREATE TABLE editor_state(key TEXT PRIMARY KEY,value TEXT,updated_ms INTEGER);
    CREATE TABLE regional_i18n(kind TEXT,item_id TEXT,language TEXT,title TEXT,quality_score INTEGER);
    CREATE TABLE news_event_members(article_id TEXT PRIMARY KEY,event_id TEXT NOT NULL,updated_ms INTEGER NOT NULL);
    CREATE TABLE news_event_groups(event_id TEXT PRIMARY KEY,representative_id TEXT NOT NULL,topic TEXT NOT NULL,priority INTEGER NOT NULL,last_seen_ms INTEGER NOT NULL,member_count INTEGER NOT NULL,source_count INTEGER NOT NULL,origin_count INTEGER NOT NULL,verification_status TEXT NOT NULL,reason_codes TEXT NOT NULL,sources_json TEXT NOT NULL,signature TEXT NOT NULL,updated_ms INTEGER NOT NULL);`);
  const prepare = sql => {
    const make = args => ({
      bind: (...next) => make(next),
      all: async () => ({ results: raw.prepare(sql).all(...args) }),
      first: async () => raw.prepare(sql).get(...args) ?? null,
      run: async () => ({ meta: { changes: Number(raw.prepare(sql).run(...args).changes) } }),
    });
    return make([]);
  };
  return { raw, db: { prepare, batch: async list => Promise.all(list.map(s => s.run())) } };
}

test('NEWSru feeds only politics and keeps its Russian text; an old event moves to the section', async () => {
  const { raw, db } = newsDb();
  const xml = titles =>
    '<rss version="2.0"><channel>' +
    titles
      .map(
        (t, i) =>
          `<item><title><![CDATA[${t}]]></title><link>https://www.newsru.co.il/israel/${i}.html</link><description>Подробности на сайте</description><pubDate>${new Date(NOW - 3600000).toUTCString()}</pubDate></item>`,
      )
      .join('') +
    '</channel></rss>';
  const old = globalThis.fetch;
  globalThis.fetch = async url =>
    new Response(
      String(url).includes('newsru.co.il')
        ? xml(['Кнессет утвердил бюджет в первом чтении', 'Израиль нанес удар по целям в Газе', 'Умер актер'])
        : xml([]),
    );
  try {
    await ingestNewsFeeds({ NEWS_DB: db }, NOW);
  } finally {
    globalThis.fetch = old;
  }
  const rows = raw.prepare('SELECT * FROM news_items').all();
  assert.deepEqual(
    rows.map(r => [r.source, r.headline, r.headline_ru, r.summary_ru]),
    [
      [
        'NEWSru.co.il',
        'Кнессет утвердил бюджет в первом чтении',
        'Кнессет утвердил бюджет в первом чтении',
        'Подробности на сайте',
      ],
    ],
  );
  await reconcile(db, NOW);
  raw.exec("UPDATE news_event_groups SET topic='election'"); // stored before the section existed
  await reconcile(db, NOW + 1200000);
  assert.deepEqual(raw.prepare('SELECT DISTINCT topic FROM news_event_groups').all().map(r => r.topic), [
    'politics',
  ]);
});
