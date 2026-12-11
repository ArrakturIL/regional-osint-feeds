import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newsEventIdsForQuery,
  searchPatterns,
  searchQuery,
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

test('Russian is matched as typed, lower-case and capitalised; LIKE wildcards are escaped', () => {
  assert.deepEqual(searchPatterns('ливан'), ['%ливан%', '%Ливан%']);
  assert.deepEqual(searchPatterns('ХЕЗБОЛЛ'), ['%ХЕЗБОЛЛ%', '%хезболл%', '%Хезболл%']);
  // declension: «Хезболла» finds «Хезболлы», «Израиль» — «Израиля»
  assert.deepEqual(searchPatterns('Хезболла'), ['%Хезболл%', '%хезболл%']);
  assert.deepEqual(searchPatterns('Израиль'), ['%Израил%', '%израил%']);
  assert.deepEqual(searchPatterns('удар по Ливану'), [
    '%удар по Ливан%',
    '%удар по ливан%',
    '%Удар по ливан%',
  ]);
  assert.deepEqual(searchPatterns('Газа'), ['%Газ%', '%газ%']);
  assert.deepEqual(searchPatterns('חיזבאללה'), ['%חיזבאללה%']);
  assert.deepEqual(searchPatterns('50%_a'), ['%50\\%\\_a%']);
});

function fakeDb(rows) {
  const calls = [];
  return {
    calls,
    prepare(sql) {
      const call = { sql, args: [] };
      calls.push(call);
      const api = {
        bind: (...a) => ((call.args = a), api),
        all: async () => ({ results: rows }),
      };
      return api;
    },
  };
}

test('feed search looks in the original, Russian and Hebrew text within the window', async () => {
  const db = fakeDb([{ event_id: 'evt_1' }, { event_id: 'evt_1' }, { event_id: 'evt_2' }]);
  const ids = await newsEventIdsForQuery(db, 'Ливан', 1000);
  assert.deepEqual([...ids], ['evt_1', 'evt_2']);
  const { sql, args } = db.calls[0];
  for (const col of ['n.headline', 'n.summary', 'n.headline_ru', 'n.summary_ru', 't.title', 't.body'])
    assert.match(sql, new RegExp(col.replace('.', '\\.') + " LIKE \\? ESCAPE '\\\\'"));
  assert.match(sql, /n\.published_ms>=\?/);
  assert.match(sql, /LIMIT 400$/);
  assert.equal(args[0], 1000);
  assert.equal(args.length, 1 + 6 * 2);
});

test('dossier search reads the payload of the 45-day window', async () => {
  const db = fakeDb([{ event_id: 'lebanon-1' }]);
  const ids = await storyIdsForQuery(db, 'Hezbollah', 5);
  assert.deepEqual([...ids], ['lebanon-1']);
  assert.match(db.calls[0].sql, /FROM monitor_events WHERE updated_at_ms>=\? AND \(payload LIKE/);
  assert.equal(db.calls[0].args[0], 5);
});
