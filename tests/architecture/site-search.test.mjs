import test from 'node:test';
import assert from 'node:assert/strict';
import { addNews, coreDb, newsDb } from './editor-d1-fixture.mjs';
import {
  newsEventIdsForQuery,
  searchQuery,
  searchWords,
  storyIdsForQuery,
} from '../../backend/editor/src/localization/search.mjs';

// 11.12 (owner): search in the feed and the dossiers — RU, HE and originals.
test('query is trimmed, 2–80 characters, empty means no search', () => {
  assert.deepEqual(searchQuery(null), { q: '' });
  assert.deepEqual(searchQuery('   '), { q: '' });
  assert.deepEqual(searchQuery('  Ливан   Хезболла '), { q: 'Ливан Хезболла' });
  assert.equal(searchQuery('а').error, 'invalid_query');
  assert.equal(searchQuery('x'.repeat(81)).error, 'invalid_query');
});

test('every word is searched on its own: Russian case forms, endings cut, Latin in lower case', () => {
  assert.deepEqual(searchWords('ливан'), [['ливан', 'Ливан']]);
  assert.deepEqual(searchWords('ХЕЗБОЛЛ'), [['ХЕЗБОЛЛ', 'хезболл', 'Хезболл']]);
  // declension: «Хезболла» finds «Хезболлы», «Израиль» — «Израиля»
  assert.deepEqual(searchWords('Хезболла'), [['Хезболл', 'хезболл']]);
  assert.deepEqual(searchWords('Израиль'), [['Израил', 'израил']]);
  assert.deepEqual(searchWords('удар по Ливану'), [
    ['удар', 'Удар'],
    ['Ливан', 'ливан'],
  ]);
  assert.deepEqual(searchWords('חיזבאללה'), [['חיזבאללה']]);
  assert.deepEqual(searchWords('Hezbollah, IDF'), [['hezbollah'], ['idf']]);
  assert.deepEqual(searchWords('50%_a'), [['50%_a']]);
  assert.deepEqual(searchWords('по'), [['по', 'По']], 'a lone preposition is still a query');
  assert.ok(searchWords('слово '.repeat(13)).length === 1);
  assert.ok(searchWords('аб вг де жз ик лм но пр ст').length <= 6, 'bounded number of parameters');
});

const news = () => {
  const db = newsDb();
  db.raw.exec(
    'CREATE TABLE IF NOT EXISTS news_event_members(article_id TEXT PRIMARY KEY,event_id TEXT NOT NULL)',
  );
  const add = (id, row, published_ms = 5000) => {
    addNews(db, { id, published_ms, headline: 'x', ...row });
    db.raw.prepare('INSERT INTO news_event_members(article_id,event_id) VALUES(?,?)').run(id, 'evt_' + id);
  };
  return { db, add };
};

test('feed search looks in the original, Russian and Hebrew text within the window', async () => {
  const { db, add } = news();
  add('ru', { headline_ru: 'Переговоры Израиля и Ливана в Накуре' });
  add('split', { headline_ru: 'Израиль ответил', summary_ru: 'Переговоры о границе с Ливаном отложены' });
  add('en', { headline: 'Hezbollah statement' });
  add('he', {});
  add('old', { headline_ru: 'Ливан' }, 500);
  db.raw
    .prepare("INSERT INTO regional_i18n VALUES('news','he','he','h',?,'','',95,'m',1)")
    .run('שיחות בין ישראל ללבנון');
  const ids = async q => [...(await newsEventIdsForQuery(db, q, 1000))].sort();
  assert.deepEqual(await ids('ливан'), ['evt_ru', 'evt_split'], 'the window cuts the old one');
  assert.deepEqual(await ids('HEZBOLLAH'), ['evt_en']);
  assert.deepEqual(await ids('לבנון'), ['evt_he']);
  assert.deepEqual(await ids('Ливан Катар'), [], 'all words are required');
  assert.deepEqual(await ids('100%'), [], 'no wildcards');
});

test('a long query works: D1 refuses LIKE patterns over 50 bytes', async () => {
  const { db, add } = news();
  add('ru', { headline_ru: 'Переговоры Израиля и Ливана в Накуре' });
  assert.deepEqual([...(await newsEventIdsForQuery(db, 'переговоры Израиля и Ливана', 1000))], ['evt_ru']);
  assert.deepEqual([...(await newsEventIdsForQuery(db, 'б'.repeat(80), 1000))], []);
  const core = coreDb();
  core.raw
    .prepare("INSERT INTO monitor_events VALUES('lebanon-1','x','',?,10)")
    .run(JSON.stringify({ title_ru: 'Переговоры Ливана и Израиля', source: 'Hezbollah TV' }));
  core.raw.prepare("INSERT INTO monitor_events VALUES('old','x','',?,1)").run('{"t":"Hezbollah"}');
  assert.deepEqual([...(await storyIdsForQuery(core, 'переговоры Израиля и Ливана', 5))], ['lebanon-1']);
  assert.deepEqual([...(await storyIdsForQuery(core, 'Hezbollah', 5))], ['lebanon-1']);
});
