import test from 'node:test';
import assert from 'node:assert/strict';
import { translateTitles, translateIDF } from '../../backend/editor/src/translations/scheduled.mjs';

const NOW = Date.parse('2026-11-16T00:00:00Z');
const makeDb = handler => ({
  prepare(sql) {
    const statement = (args = []) => ({
      run: async () => handler('run', sql, args),
      first: async () => handler('first', sql, args),
      all: async () => handler('all', sql, args),
      bind(...next) {
        return statement(next);
      },
    });
    return statement();
  },
});

test('IDF translation rejects missing core database and keeps its independent daily cap', async () => {
  let reads = 0,
    ai = 0;
  const NEWS_DB = makeDb((method, sql) => {
    reads++;
    if (method === 'run' && sql.includes('INSERT OR IGNORE INTO official_translation_budget'))
      return { meta: { changes: 1 } };
    if (method === 'first' && sql.includes('FROM official_translation_budget'))
      return { batches: 24, estimated_neurons: 0 };
    throw Error('Unexpected IDF budget request: ' + sql);
  });
  const env = {
    NEWS_DB,
    AI: {
      run: async () => {
        ai++;
        return null;
      },
    },
  };
  assert.deepEqual(await translateIDF(env, NOW), { translated: 0, error: 'core database binding missing' });
  assert.equal(reads, 0);
  const withCore = {
    ...env,
    CORE_DB: makeDb(() => {
      throw Error('should not inspect source at budget cap');
    }),
  };
  assert.deepEqual(await translateIDF(withCore, NOW), { translated: 0, budget: 'limit' });
  assert.equal(ai, 0);
  assert.equal(reads, 2);
});

test('IDF schedules only canonical Telegram source and writes accepted translation once', async () => {
  const nowIso = new Date(NOW - 3600_000).toISOString(),
    writes = [];
  const CORE_DB = makeDb((method, sql) => {
    if (method === 'all' && sql.includes('FROM observations'))
      return {
        results: [
          {
            payload: JSON.stringify({
              url: 'https://fake.example/idf',
              title: 'Wrong source',
              excerpt: 'Long message and other facts about army operations and regional security',
              published_at: nowIso,
            }),
          },
          {
            payload: JSON.stringify({
              url: 'https://t.me/idfofficial/123',
              title: 'IDF security update',
              excerpt:
                'Military officials announced a security update and provided details for public information today.',
              published_at: nowIso,
            }),
          },
        ],
      };
    throw Error('Unexpected CORE query: ' + sql);
  });
  const NEWS_DB = makeDb((method, sql, args) => {
    if (method === 'first' && sql.includes('FROM official_translation_budget'))
      return { batches: 0, estimated_neurons: 0 };
    if (method === 'all' && sql.includes('FROM official_translations')) return { results: [] };
    if (method === 'run') {
      writes.push({ sql, args });
      return { meta: { changes: 1 } };
    }
    throw Error('Unexpected NEWS query: ' + sql);
  });
  let aiCalls = 0;
  const env = {
    CORE_DB,
    NEWS_DB,
    AI: {
      run: async (_model, prompt) => {
        aiCalls++;
        const payload = JSON.parse(prompt.messages[1].content);
        assert.equal(payload.length, 1);
        assert.equal(payload[0].url, 'https://t.me/idfofficial/123');
        return {
          response: JSON.stringify([
            {
              url: payload[0].url,
              title_ru: 'ЦАХАЛ сообщил об обновлении ситуации',
              excerpt_ru:
                'Военные представители опубликовали сообщение с подробностями для общественности сегодня.',
            },
          ]),
          usage: { neurons: 150 },
        };
      },
    },
  };
  assert.deepEqual(await translateIDF(env, NOW), { translated: 1 });
  assert.equal(aiCalls, 1);
  assert.equal(writes.filter(w => w.sql.includes('INSERT OR IGNORE INTO official_translations')).length, 1);
  assert.ok(writes.some(w => w.sql.includes('estimated_neurons=MAX(0,estimated_neurons+?)')));
});

// 30.11 and 29.12 (live): a post the model never returns valid used to take
// every batch, then its neighbours in the batch were given up together with it.
function idfFixture(count, answer) {
  const iso = new Date(NOW - 3600_000).toISOString();
  const post = n => ({
    payload: JSON.stringify({
      url: 'https://t.me/idfofficial/' + n,
      title: 'IDF update ' + n,
      excerpt: 'Military officials announced a security update number ' + n + ' with details for the public.',
      published_at: iso,
    }),
  });
  const done = new Set(),
    state = {},
    asked = [];
  const NEWS_DB = makeDb((method, sql, args) => {
    if (method === 'first' && sql.includes('FROM official_translation_budget'))
      return { batches: 0, estimated_neurons: 0 };
    if (method === 'first' && sql.includes('FROM editor_state'))
      return state[args[0]] ? { value: state[args[0]] } : null;
    if (method === 'all' && sql.includes('FROM official_translations'))
      return { results: [...done].map(url => ({ url })) };
    if (sql.includes('INTO official_translations')) done.add(args[0]);
    const key = /VALUES\('(\w+)'/.exec(sql)?.[1];
    if (sql.includes('INSERT INTO editor_state')) state[key || args[0]] = key ? args[0] : args[1];
    return { meta: { changes: 1 } };
  });
  const env = {
    CORE_DB: makeDb(() => ({ results: Array.from({ length: count }, (_, i) => post(i + 1)) })),
    NEWS_DB,
    AI: {
      run: async (_model, { messages }) => {
        const items = JSON.parse(messages[1].content);
        asked.push(items.map(x => x.url.split('/').pop()).join(','));
        return { response: answer(items) };
      },
    },
  };
  return { env, done, state, asked };
}
const ru = x => ({
  url: x.url,
  title_ru: 'Обновление ЦАХАЛ ' + x.url.split('/').pop(),
  excerpt_ru: 'Военные сообщили об обновлении с подробностями для общественности.',
});

test('IDF: a post that always fails is retried alone, three times at most; the others get through', async () => {
  const f = idfFixture(4, items =>
    JSON.stringify(items.map(x => (x.url.endsWith('/1') ? { ...ru(x), title_ru: '', excerpt_ru: '' } : ru(x)))),
  );
  for (let i = 0; i < 5; i++) await translateIDF(f.env, NOW);
  assert.deepEqual(f.asked, ['1,2,3', '4', '1', '1']);
  assert.equal(f.done.size, 3);
  assert.match(f.state.last_idf_translation_error, /idfofficial\/1: title/, 'the reason is kept for diagnosis');
});

test('IDF: one unreadable answer to a batch does not give up its posts', async () => {
  const f = idfFixture(3, items =>
    items.some(x => x.url.endsWith('/2')) ? 'Извините, не могу помочь' : JSON.stringify(items.map(ru)),
  );
  for (let i = 0; i < 6; i++) await translateIDF(f.env, NOW);
  assert.deepEqual([...f.done].map(u => u.split('/').pop()).sort(), ['1', '3']);
});

test('IDF: a provider error is not a failure of the posts', async () => {
  const f = idfFixture(1, () => {
    throw Error('AiError: 3040 capacity exceeded');
  });
  for (let i = 0; i < 4; i++) await translateIDF(f.env, NOW);
  assert.equal(f.asked.length, 4);
  assert.match(f.state.last_idf_translation_error, /capacity/);
});

// 29.12 (live, after #416): the model translates the post but names the fields
// as in the request (title, excerpt); 30 posts were given up over the names.
test('IDF: a translation under the request field names is accepted, an echoed original is not', async () => {
  const f = idfFixture(3, items =>
    JSON.stringify(
      items.map(x => {
        if (x.url.endsWith('/3')) return x;
        const { url, title_ru: title, excerpt_ru: excerpt } = ru(x);
        return { url, title, excerpt };
      }),
    ),
  );
  assert.deepEqual(await translateIDF(f.env, NOW), { translated: 2 });
  assert.deepEqual([...f.done].map(u => u.split('/').pop()).sort(), ['1', '2']);
  assert.match(f.state.last_idf_translation_error, /idfofficial\/3: title/);
});

test('IDF: posts given up before the field names were accepted get their tries back', async () => {
  const f = idfFixture(1, items => JSON.stringify(items.map(ru)));
  f.state.idf_translation_failures = JSON.stringify({ 'https://t.me/idfofficial/1': 3 });
  assert.deepEqual(await translateIDF(f.env, NOW), { translated: 1 });
});

test('IDF: a single post is accepted as a bare object, an already parsed answer or with a miscopied link', async () => {
  for (const answer of [
    ([x]) => JSON.stringify(ru(x)),
    items => items.map(ru),
    ([x]) => JSON.stringify([{ ...ru(x), url: 'оригинальный URL' }]),
    ([x]) => JSON.stringify({ items: [ru(x)] }),
  ]) {
    const f = idfFixture(1, answer);
    assert.deepEqual(await translateIDF(f.env, NOW), { translated: 1 });
  }
  const two = idfFixture(2, items => JSON.stringify(items.map(x => ({ ...ru(x), url: 'оригинальный URL' }))));
  assert.deepEqual(await translateIDF(two.env, NOW), { translated: 0 }, 'two posts are never matched by guess');
});

// 01.12 (from GPT #339): the 14-day window replaces the 24 newest rows.
test('IDF selects every distinct post of the last 14 days, translated ones in one lookup', async () => {
  const src = (await import('node:fs')).readFileSync(
    new URL('../../backend/editor/src/translations/scheduled.mjs', import.meta.url),
    'utf8',
  );
  assert.match(src, /SELECT DISTINCT payload FROM observations WHERE source='idf_official'/);
  assert.doesNotMatch(src, /source='idf_official' ORDER BY[^`"]*LIMIT 24/);
  assert.match(src, /FROM official_translations WHERE url IN \(SELECT value FROM json_each/);
});
