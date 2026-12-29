// «Главное сейчас» (owner 28.11, GPT audit): events of the last 12 h, not
// reports or opinions; ≥2 outlets (grouped by headline words) or an official
// statement; at most three; nothing qualifies → one honest line.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { ruPlural } from '../src/utils/ruPlural.js';

const src = readFileSync(new URL('../src/components/TopNow/TopNow.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\n/gm, '')
  .replace(/^export /gm, '');
const ctx = { UI_HE: false, h: () => null, t: () => null, GoLink: () => null, fmtTime: () => '', ruPlural };
vm.runInNewContext(
  src +
    '\nthis.topEvents = topEvents; this.topAge = topAge; this.outletCount = outletCount; this.leadExcerpt = leadExcerpt; this.trimExcerpt = trimExcerpt; this.isCommentary = isCommentary;',
  ctx,
);
const now = Date.parse('2026-11-28T15:00:00Z');
const ago = h => new Date(now - h * 3600e3).toISOString();
let n = 0;
const s = (title, source, extra = {}) => ({
  id: 'n' + ++n,
  title,
  source,
  tier: 'urgent',
  time: ago(1),
  translation_state: 'translated',
  ...extra,
});
// Live-shaped sample of 28.11: one story per outlet, unmerged.
const live = () => [
  s('В результате удара по Газе погибли два сотрудника организации «Врачи без границ»', 'France 24'),
  s(
    'ЦАХАЛ заявляет, что в результате удара по Газе были ликвидированы два сотрудника «Врачей без границ»',
    'Times of Israel',
  ),
  s('Прямое попадание израильского снаряда по клинике «Врачей без границ» в Газе', 'Al Jazeera', {
    needs_corroboration: true,
  }),
  s('Маскированные поселенцы ранили 3 арабских израильских электриков на Западном берегу', 'Times of Israel'),
  s('В деревне на Западном берегу в масках экстремисты напали на трёх электриков', 'Jerusalem Post / Israel'),
  s(
    'ЦАХАЛ приведен в состояние повышенной готовности из-за возможной атаки Ирана',
    'Jerusalem Post / Israel',
  ),
  s(
    'Сообщение: в этом месяце американские военные отразили атаку дронов на британской базе',
    'Times of Israel',
    { tier: 'important' },
  ),
  s('Переговоры о правительстве единства зашли в тупик: что будет дальше?', 'Al Jazeera', {
    tier: 'important',
  }),
];

test('one story told by several outlets becomes one event; a lone outlet does not', () => {
  const ev = ctx.topEvents(live(), 'ru', now);
  assert.equal(ev.length, 3);
  assert.deepEqual([...ev[0].outlets], ['France 24', 'Times of Israel', 'Al Jazeera']);
  assert.deepEqual([...ev[1].outlets], ['Times of Israel', 'Jerusalem Post']);
  assert.equal(
    ev[0].lead.source,
    'France 24',
    'the lead is a plain report, not the one-sided outlet or the IDF claim',
  );
  assert.match(ev[2].lead.title, /^ЦАХАЛ/, 'an official IDF statement qualifies on its own');
  assert.equal(ev[2].official, true);
});

test('reports, opinions, questions and stale or normal items stay out', () => {
  assert.equal(ctx.isCommentary({ title: 'Сообщение: военные отразили атаку' }), true);
  assert.equal(ctx.isCommentary({ title: 'Что будет дальше с переговорами?' }), true);
  assert.equal(ctx.isCommentary({ title: 'Iran war live: army ready' }), true);
  assert.equal(ctx.isCommentary({ title: 'Удар по порту Ходейда' }), false);
  const old = [
    s('Удар по порту Ходейда разрушил причал', 'Reuters', { time: ago(13) }),
    s('Удар по порту Ходейда: разрушен причал', 'AP', { time: ago(13) }),
  ];
  assert.equal(ctx.topEvents(old, 'ru', now).length, 0, 'older than 12 h');
  const normal = [
    s('Удар по порту Ходейда разрушил причал', 'Reuters', { tier: 'normal' }),
    s('Удар по порту Ходейда: разрушен причал', 'AP', { tier: 'normal' }),
  ];
  assert.equal(ctx.topEvents(normal, 'ru', now).length, 0, 'only срочно/важно');
});

test('one-sided outlet alone never qualifies, even with an official-looking title; at most three', () => {
  assert.equal(
    ctx.topEvents(
      [s('ЦАХАЛ нанёс удар по Хан-Юнису', 'Al Jazeera', { needs_corroboration: true })],
      'ru',
      now,
    ).length,
    0,
  );
  const many = [];
  for (const place of ['Ходейда', 'Сана', 'Тайз', 'Мариб'])
    many.push(
      s('Удар по городу ' + place + ' разрушил склад', 'Reuters'),
      s('Удар по городу ' + place + ': разрушен склад', 'AP'),
    );
  assert.equal(ctx.topEvents(many, 'ru', now).length, 3);
  assert.equal(ctx.topEvents([], 'ru', now).length, 0);
});

test('top cards say how old the news is, in both languages', () => {
  const now = Date.parse('2026-11-21T17:00:00Z');
  const at = min => new Date(now - min * 60000).toISOString();
  assert.equal(ctx.topAge(at(0.5), now, false), 'только что');
  assert.equal(ctx.topAge(at(42), now, false), '42 мин назад');
  assert.equal(ctx.topAge(at(185), now, false), '3 ч назад');
  assert.equal(ctx.topAge(at(60 * 50), now, false), '2 дня назад');
  assert.equal(ctx.topAge(at(42), now, true), 'לפני 42 דק׳');
  assert.equal(ctx.topAge(at(-5), now, false), '');
  assert.equal(ctx.topAge('bad', now, false), '');
});

test('lead excerpt that only repeats the title is dropped', () => {
  const title = 'Бахрейн заявляет, что иранская атака попала в промышленное предприятие';
  assert.equal(ctx.leadExcerpt({ title, excerpt: title }), '');
  assert.equal(ctx.leadExcerpt({ title, excerpt: title + '.' }), '');
  assert.equal(ctx.leadExcerpt({ title, excerpt: 'Бахрейн заявляет' }), '');
  const real = 'Министерство внутренних дел сообщило о пожаре на заводе в Ситре, пострадавших нет.';
  assert.equal(ctx.leadExcerpt({ title, excerpt: real }), real);
  assert.equal(ctx.leadExcerpt({ title }), '');
});

test('lead excerpt ends on a whole sentence or a whole word, never mid-word (owner 23.11)', () => {
  const long =
    'Американские источники полагают, что Трамп не отдаст приказ об ударе по Ирану в ближайшую неделю, несмотря на израильское давление. Решение будет принято после консультаций с союзниками в регионе и в Европе, сообщают собеседники.';
  const a = ctx.trimExcerpt(long, 150);
  assert.ok(a.endsWith('давление.'), a);
  const noStop =
    'Американские источники полагают что Трамп не отдаст приказ об ударе по Ирану в ближайшую неделю несмотря на израильское давление и позицию союзников';
  const b = ctx.trimExcerpt(noStop, 100);
  assert.match(b, /\S…$/);
  assert.ok(noStop.startsWith(b.slice(0, -1)), 'whole words only: ' + b);
  assert.equal(ctx.trimExcerpt('Источники говорят о давлении израильско…'), 'Источники говорят о давлении…');
  assert.equal(ctx.trimExcerpt('Короткое описание.'), 'Короткое описание.');
});

// 29.11 (live): grouped by the translated title, Hebrew found 1 event where
// Russian found 3 (and Russian merged different events). Both pages group by
// the source headline, so they show the same events.
test('RU and HE pages group by the source headline and show the same events', () => {
  const pair = (en, ru, he, source) => [
    s(ru, source, { original_headline: en }),
    s(he, source, { original_headline: en }),
  ];
  const rows = [
    pair(
      'Eisenkot-Netanyahu unity talks said to collapse, no further meetings planned',
      'Сообщается о срыве переговоров о единстве между Айзенкотом и Нетаньяху',
      'דיווח: שיחות האיחוד בין אייזנקוט לנתניהו קרסו',
      'Times of Israel',
    ),
    pair(
      'Likud says Netanyahu and Eisenkot unity talks collapse',
      'Переговоры Нетаньяху и Айзенкота о единстве провалились, заявили в «Ликуде»',
      'השיחות בין נתניהו ואייזנקוט על אחדות קרסו, כך לפי הליכוד',
      'Jerusalem Post',
    ),
    pair(
      'IDF chief: settler attacks a breakdown in state governance',
      'Начальник генштаба ЦАХАЛа: нападения поселенцев — крах госуправления',
      'הרמטכ"ל: תקיפות המתנחלים הן קריסת המשילות',
      'Times of Israel',
    ),
    pair(
      'IDF Military Prosecution seeks death penalty for terrorist',
      'Военная прокуратура ЦАХАЛа требует смертной казни для террориста',
      'הפרקליטות הצבאית מבקשת עונש מוות למחבל',
      'Jerusalem Post',
    ),
  ];
  const ru = ctx.topEvents(
    rows.map(x => x[0]),
    'ru',
    now,
  );
  const he = ctx.topEvents(
    rows.map(x => x[1]),
    'he',
    now,
  );
  assert.equal(ru.length, 1, 'the settler and death-penalty stories are different events');
  assert.equal(he.length, 1);
  assert.deepEqual([...ru[0].outlets].sort(), [...he[0].outlets].sort());
});

// 30.11 (owner): «Хроника событий: …» led «Главное»; its live page had moved on.
test('a live blog loses its «Live:» label and does not lead when a regular article exists', () => {
  const live = s('Хроника событий: Израиль одобрил пилотный ввод сил стабилизации в Газе', 'France 24', {
    original_headline: "Live: Israel to grant 'initial pilot' deployment of Gaza stabilisation force",
    live: true,
  });
  const plain = s('Израиль одобрил пилотное развертывание сил стабилизации в Газе', 'Times of Israel', {
    original_headline: 'Israel authorises pilot deployment of Gaza stabilisation force',
  });
  const [e] = ctx.topEvents([live, plain], 'ru', now);
  assert.equal(e.lead.source, 'Times of Israel');
});

test('29.12: days and outlets agree with the number, RU and HE', () => {
  const at = h => new Date(now - h * 3600e3).toISOString();
  assert.equal(ctx.topAge(at(26), now, false), '1 день назад');
  assert.equal(ctx.topAge(at(24 * 5), now, false), '5 дней назад');
  assert.equal(ctx.topAge(at(26), now, true), 'לפני יום');
  assert.equal(ctx.topAge(at(50), now, true), 'לפני יומיים');
  assert.equal(ctx.topAge(at(24 * 3), now, true), 'לפני 3 ימים');
  assert.equal(ctx.outletCount(2), '2 издания');
  assert.equal(ctx.outletCount(5), '5 изданий');
});
