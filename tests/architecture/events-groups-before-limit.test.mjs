// 28.11 (GPT audit): «События» filtered rubrics after a global LIMIT 40, so
// «Авиация» showed one story while two more sat at ranks 44 and 86. The reader
// now classifies the whole 45-day window first and returns honest counts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { readLocalizedStories } from '../../backend/editor/src/localization/stories-reader.mjs';
import { caseGroup } from '../../backend/editor/src/localization/case-group.mjs';
import { coreDb } from './editor-d1-fixture.mjs';
if (!globalThis.crypto) globalThis.crypto = webcrypto;

const cat = i => (i === 14 || i === 44 || i === 86 ? 'aviation_logistics' : 'security_incident');
const rows = Array.from({ length: 89 }, (_, i) => ({
  event_id: 'e' + i,
  cat: cat(i),
  category: cat(i),
  payload: JSON.stringify({ title_ru: 'Событие ' + i, summary_ru: 'Текст', category: cat(i) }),
  updated_at_ms: Date.now() - i * 1000,
}));
function env() {
  const queries = [];
  return {
    queries,
    env: {
      CORE_DB: {
        prepare(sql) {
          const q = { sql, args: [] };
          const api = {
            bind(...a) {
              q.args = a;
              return api;
            },
            async all() {
              queries.push(q);
              if (/json_valid/.test(sql))
                return {
                  results: rows.map(r => ({
                    event_id: r.event_id,
                    cat: r.cat,
                    updated_at_ms: r.updated_at_ms,
                  })),
                };
              const ids = new Set(q.args);
              return { results: rows.filter(r => ids.has(r.event_id)) };
            },
            async first() {
              return null;
            },
          };
          return api;
        },
      },
    },
  };
}

test('every aviation story of the window reaches the page, with honest counts', async () => {
  const f = env();
  const body = await (await readLocalizedStories(f.env, 'ru', 40)).json();
  const aviation = body.stories.filter(s => s.group === 'aviation').map(s => s.id);
  assert.deepEqual(aviation, ['e14', 'e44', 'e86']);
  assert.deepEqual({ ...body.group_counts }, { all: 89, security: 86, aviation: 3, maritime: 0, other: 0 });
  assert.equal(body.stories[0].id, 'e0', 'newest first');
  assert.ok(body.stories.length <= 40 + 10 * 4);
  assert.ok(f.queries[1].args.length <= 100, 'D1 bind limit');
});

test('server and browser classify categories the same way', () => {
  const src = readFileSync(new URL('../../frontend/src/api/normalizeCase.js', import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\n/gm, '')
    .replace(/^export /gm, '');
  const ctx = { UI_HE: false, safeLink: () => true, HE_CATEGORY: {}, rwSourceLabel: () => '' };
  vm.runInNewContext(src + '\nthis.cg = caseGroup;', ctx);
  for (const c of [
    'aviation_logistics',
    'protective_relocation',
    'air_defense_modernization',
    'regional_air_campaign',
    'carrier_force_posture',
    'airport_security',
    'airspace_closure',
    'unverified_airstrike_report',
    'high_level_military_coordination',
    'aviation_security',
    'iaea_inspection',
    '',
  ])
    assert.equal(ctx.cg(c), caseGroup(c), c);
});

// 29.11 (owner): older stories of a rubric load page by page.
test('paging: next page of a rubric is older than the cursor, with has_more', async () => {
  const f = env();
  const first = await (await readLocalizedStories(f.env, 'ru', 40)).json();
  const shown = first.stories.filter(s => s.group === 'security');
  const before = Math.min(...shown.map(s => s.updated_at_ms));
  const page = await (await readLocalizedStories(f.env, 'ru', 20, { group: 'security', before })).json();
  assert.equal(page.stories.length, 20);
  assert.ok(page.stories.every(s => s.group === 'security' && s.updated_at_ms < before));
  assert.equal(page.has_more, true);
  assert.deepEqual({ ...page.group_counts }, { ...first.group_counts }, 'counts stay honest');
  const ids = new Set(shown.map(s => s.id));
  assert.ok(
    page.stories.every(s => !ids.has(s.id)),
    'no repeats',
  );
  const last = await (
    await readLocalizedStories(f.env, 'ru', 40, { group: 'aviation', before: rows[44].updated_at_ms })
  ).json();
  assert.deepEqual(
    last.stories.map(s => s.id),
    ['e86'],
  );
  assert.equal(last.has_more, false);
});

test('paging: a bad group or cursor falls back to the first page', async () => {
  const f = env();
  const body = await (await readLocalizedStories(f.env, 'ru', 40, { group: 'x', before: 5 })).json();
  assert.equal(body.stories[0].id, 'e0');
  assert.equal(body.has_more, undefined);
});

// 29.11 (owner): «Безопасность» splits by region — named by GPT, else from the
// title, then the summary; counts are honest and pages filter by region.
test('story regions: GPT field first, then title, then summary, else other', async () => {
  const { storyRegions } = await import('../../backend/editor/src/localization/stories-reader.mjs');
  assert.deepEqual(storyRegions({ region: 'iran', title: 'Удар по Газе' }), ['iran']);
  assert.deepEqual(storyRegions({ regions: ['gulf', 'red_sea', 'mars'] }), ['gulf', 'red_sea']);
  assert.deepEqual(storyRegions({ title: 'Хуситы атаковали судно у берегов Йемена' }), ['red_sea']);
  assert.deepEqual(storyRegions({ title: 'Удар по складу', summary: 'В Багдаде…' }), ['iraq']);
  assert.deepEqual(storyRegions({ title: 'Санкции против посредников' }), ['other']);
});

test('security pages by region: counts per region, region filter, other rubrics unaffected', async () => {
  const regionRows = Array.from({ length: 30 }, (_, i) => ({
    event_id: 'r' + i,
    cat: 'security_incident',
    region: null,
    regions: null,
    title:
      i % 3 === 0
        ? 'Удар по Газе ' + i
        : i % 3 === 1
          ? 'Атака хуситов в Йемене ' + i
          : 'Пуск ракет из Ливана ' + i,
    summary: '',
    payload: JSON.stringify({ title_ru: 'Событие ' + i, summary_ru: 'Текст', category: 'security_incident' }),
    updated_at_ms: Date.now() - i * 1000,
  }));
  const env = {
    CORE_DB: {
      prepare(sql) {
        let args = [];
        const api = {
          bind(...a) {
            args = a;
            return api;
          },
          async all() {
            if (/json_valid/.test(sql) && /LIMIT \?/.test(sql)) return { results: regionRows };
            const ids = new Set(args);
            return { results: regionRows.filter(r => ids.has(r.event_id)) };
          },
          async first() {
            return null;
          },
        };
        return api;
      },
    },
  };
  const first = await (await readLocalizedStories(env, 'ru', 40)).json();
  assert.deepEqual(
    { ...first.region_counts },
    { israel: 10, lebanon_syria: 10, iran: 0, gulf: 0, red_sea: 10, iraq: 0, other: 0 },
  );
  assert.ok(first.stories.every(s => Array.isArray(s.regions) && s.regions.length));
  const page = await (
    await readLocalizedStories(env, 'ru', 5, { group: 'security', region: 'red_sea', before: Date.now() + 1 })
  ).json();
  assert.equal(page.stories.length, 5);
  assert.ok(page.stories.every(s => s.regions.includes('red_sea')));
  assert.equal(page.has_more, true);
});

test('stories follow a material change, not a late technical write, and do not drop same-day ties', async t => {
  const db = coreDb();
  t.after(() => db.raw.close());
  const now = Math.floor(Date.now() / 1000) * 1000;
  const at = hours => new Date(now - hours * 3600000).toISOString();
  const eventDate = at(150).slice(0, 10);
  const material = at(19);
  const add = (id, payload, record) =>
    db.raw
      .prepare(
        'INSERT INTO monitor_events (event_id,category,first_seen,payload,updated_at_ms) VALUES (?,?,?,?,?)',
      )
      .run(
        id,
        'regional_security',
        payload.event_date ?? eventDate,
        JSON.stringify({ title_ru: id, summary_ru: 'Проверка', ...payload }),
        record,
      );
  // Like Jalud: old event, real later development, database write later still.
  add('jalud', { event_date: eventDate, last_material_change_at: material }, now);
  add('newer-fact', { event_date: at(14), last_material_change_at: at(14) }, now - 3 * 3600000);
  add('same-time', { event_date: eventDate, last_material_change_at: material }, now - 5 * 3600000);
  add('retranslated-only', { event_date: eventDate }, now - 5000);
  const first = await (await readLocalizedStories({ CORE_DB: db }, 'ru', 20)).json();
  assert.deepEqual(
    first.stories.map(r => r.id),
    ['newer-fact', 'jalud', 'same-time', 'retranslated-only'],
  );
  assert.equal(first.stories[1].event_date, eventDate);
  assert.equal(first.stories[1].updated_at_ms, now);
  assert.equal(first.stories[1].activity_at_ms, Date.parse(material));
  const more = await (
    await readLocalizedStories({ CORE_DB: db }, 'ru', 1, {
      group: 'security',
      before: Date.parse(material),
      beforeId: 'jalud',
    })
  ).json();
  assert.deepEqual(
    more.stories.map(r => r.id),
    ['same-time'],
  );
  assert.equal(more.has_more, true);
});

// 06.12 (owner): «Море»/«Небо» looked empty — free-form categories put port
// strikes into «Прочее»; the title/summary now decide when the category is silent.
test('text moves sea and air stories out of security/other; off-region other is hidden', async () => {
  const { caseGroup } = await import('../../backend/editor/src/localization/case-group.mjs');
  assert.equal(
    caseGroup('regional_escalation', 'Коалиция Саудовской Аравии ударила по порту Ходейда'),
    'maritime',
  );
  assert.equal(
    caseGroup('regional_escalation', 'Саудовская коалиция сообщила об ударе хуситов по порту Джизан'),
    'maritime',
  );
  assert.equal(
    caseGroup('regional_security', 'Иран закрыл воздушное пространство на западе страны'),
    'aviation',
  );
  assert.equal(
    caseGroup('regional_security', 'Израиль сообщил о гибели главы военного крыла ХАМАС при ударе в Газе'),
    'security',
  );
  assert.equal(
    caseGroup('regional_security', 'Ливан передал дело в Судебный совет', 'суда рассмотрят позже'),
    'security',
  );
  assert.equal(caseGroup('regional_diplomacy', 'Иран и Оман обсудили Hormuz и диалог'), 'maritime');
  // the summary does not move a story — it mentions Hormuz in passing too often
  assert.equal(
    caseGroup('diplomacy', 'Трамп отверг условия Ирана', 'посредники обсуждают Ормузский пролив'),
    'other',
  );
  assert.equal(
    caseGroup('regional_security', 'Сирия подтвердила гибель командующего ВМС в Саудовской Аравии'),
    'security',
  );
  assert.equal(caseGroup('maritime_security', ''), 'maritime');
});
