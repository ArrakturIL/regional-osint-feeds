// Tension index block (owner 21.11): every code the Editor can send has a RU
// and a HE label; no block without data; the demo note while calibrating.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { INDICATORS, REGIONS } from '../../backend/editor/src/tension/indicators.mjs';

const src = readFileSync(new URL('../src/components/Tension/Tension.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\n/gm, '')
  .replace(/^export /gm, '');
const render = he => {
  const ctx = {
    UI_HE: he,
    fmtTime: () => '21:00',
    h: (tag, props, ...children) => ({ tag, props, children: children.flat() }),
    t: (tag, cls, content) => ({ tag, props: { className: cls }, children: [content] }),
  };
  vm.runInNewContext(
    src +
      '\nthis.Tension = Tension; this.L = TENSION_L; this.tensionReason = tensionReason; this.tensionReasons = tensionReasons; this.TensionDetail = TensionDetail; this.noticeRows = noticeRows;',
    ctx,
  );
  return ctx;
};
const text = node =>
  node == null || node === false
    ? ''
    : typeof node !== 'object'
      ? String(node)
      : (node.children || []).map(text).join(' ');

test('labels exist in RU and HE for every region and signal code', () => {
  const { L } = render(false);
  for (const lang of ['ru', 'he']) {
    for (const r of REGIONS) assert.ok(L[lang].regions[r], lang + ' region ' + r);
    for (const i of INDICATORS) assert.ok(L[lang].signals[i.id], lang + ' signal ' + i.id);
    assert.equal(L[lang].level.length, 6);
    for (const i of INDICATORS) assert.ok(L[lang].families[i.family], lang + ' family ' + i.family);
  }
});

test('no tension, no block; calibrating shows the demo badge and the note with days', () => {
  assert.equal(render(false).Tension({ tension: null }), null);
  const tension = {
    as_of: '2026-11-21T19:00:00Z',
    level: 3,
    calibrating: true,
    baseline_days: 11,
    regions: [
      {
        id: 'gulf',
        level: 3,
        families: ['air', 'news'],
        signals: ['mil_aircraft', 'urgent_news'],
        details: [
          { indicator: 'mil_aircraft', value: 14, p95: 6, median: 3 },
          { indicator: 'urgent_news', value: 5, p95: 2.4, median: 1 },
        ],
        coverage: { seen: 9, total: 10 },
      },
      { id: 'iran', level: 1, families: [], signals: [], coverage: { seen: 9, total: 9 } },
    ],
  };
  const ru = text(render(false).Tension({ tension }));
  assert.match(ru, /демо/);
  assert.match(ru, /по 11 дн\. из 30/);
  assert.match(ru, /Необычная активность/);
  assert.match(ru, /два независимых отклонения/);
  assert.match(ru, /военные борта: 14 · обычно не больше 6/);
  assert.match(ru, /срочные новости: 5 · обычно не больше 2\.4/);
  // 28.11 (owner): calm regions are one line on the home page.
  assert.doesNotMatch(ru, /Иран/);
  assert.match(ru, /Остальной регион — как обычно\./);
  assert.match(ru, /нет данных по 1 сигн\./);
  const he = text(render(true).Tension({ tension }));
  assert.doesNotMatch(he, /[Ѐ-ӿ]/u, 'no Cyrillic on the HE page');
  assert.match(he, /הדגמה/);
  const calm = text(
    render(false).Tension({
      tension: {
        as_of: 'x',
        regions: [
          { id: 'iran', level: 1 },
          { id: 'gulf', level: 1 },
        ],
      },
    }),
  );
  assert.match(calm, /Во всех шести регионах — как обычно\./);
  assert.doesNotMatch(calm, /Каждый час считаем/);
});

test('rule signals show the count without a norm; lit families match the region', () => {
  const ctx = render(false);
  assert.equal(
    ctx.tensionReason({ indicator: 'official_notice', value: 3, rule: 1 }, ctx.L.ru),
    'официальные предупреждения: 3',
  );
  const tree = ctx.Tension({
    tension: {
      as_of: 'x',
      calibrating: false,
      regions: [
        {
          id: 'gulf',
          level: 2,
          families: ['official'],
          signals: ['official_notice'],
          details: [{ indicator: 'official_notice', value: 2, rule: 1 }],
        },
      ],
    },
  });
  const find = (n, cls) =>
    n && typeof n === 'object'
      ? n.props?.className === cls
        ? [n]
        : (n.children || []).flatMap(c => find(c, cls))
      : [];
  const card = find(tree, 'rw-tension-fam rw-tension-fam-sm')[0];
  assert.deepEqual(
    find(card, 'on')
      .map(text)
      .map(x => x.trim()),
    ['официальные'],
  );
  assert.deepEqual(
    ctx.tensionReasons(
      {
        indicator: 'official_notice',
        value: 2,
        rule: 1,
        refs: [{ source: 'fcdo', at: '2026-11-18T10:00:00Z' }],
      },
      ctx.L.ru,
    ),
    ['МИД Великобритании обновил рекомендации для поездок — 18.11'],
  );
  assert.deepEqual(
    ctx.tensionReasons(
      {
        indicator: 'official_notice',
        value: 4,
        rule: 1,
        refs: [
          { source: 'fcdo', at: '2026-11-18T10:00:00Z', n: 3 },
          { source: 'state_dept', at: '2026-11-17T10:00:00Z', n: 1 },
        ],
      },
      ctx.L.ru,
    ),
    [
      'МИД Великобритании обновил рекомендации для поездок (3 обновл.) — 18.11',
      'Госдеп США обновил предупреждение для поездок — 17.11',
    ],
  );
});

test('the Data page detail renders in RU and HE (22.11: a removed label crashed «Данные»)', () => {
  const tension = {
    as_of: 'x',
    calibrating: true,
    baseline_days: 9,
    regions: [
      {
        id: 'gulf',
        level: 2,
        families: ['official'],
        signals: ['official_notice'],
        details: [{ indicator: 'official_notice', value: 2, rule: 1 }],
        coverage: { seen: 9, total: 10 },
      },
      { id: 'iran', level: 1, families: [], signals: [], details: [], coverage: { seen: 9, total: 9 } },
    ],
  };
  for (const he of [false, true]) assert.ok(text(render(he).TensionDetail({ tension })).length > 50);
  assert.ok(render(false).TensionDetail({ tension: null }));
});

test('official notices name the countries (22.11)', () => {
  const ctx = render(false);
  assert.deepEqual(
    ctx.tensionReasons(
      {
        indicator: 'official_notice',
        value: 2,
        rule: 1,
        refs: [{ source: 'fcdo', at: '2026-11-19T01:00:00Z', n: 2, places: ['bahrain', 'qatar'] }],
      },
      ctx.L.ru,
    ),
    ['МИД Великобритании обновил рекомендации для поездок: Бахрейн, Катар — 19.11'],
  );
});

test('dark vessels read as a ratio to the week before (22.11)', () => {
  const ctx = render(false);
  assert.equal(
    ctx.tensionReason({ indicator: 'sar_dark_vessels', value: 1.6, rule: 1.3 }, ctx.L.ru),
    'Судов с выключенным маячком — в 1,6 раза больше, чем неделю назад',
  );
});

// 30.11 (owner): each official notice is its own row, linked to its card in
// «Предупреждения»; the home card itself links to its region on «Данные».
test('notices split into linked rows; home card is a link to its region', () => {
  const ctx = render(false);
  const rows = ctx.noticeRows(
    {
      indicator: 'official_notice',
      refs: [
        { source: 'fcdo', at: '2026-11-30T10:00:00Z', places: ['israel'] },
        { source: 'easa', at: '2026-11-29T10:00:00Z' },
      ],
    },
    ctx.L.ru,
  );
  assert.deepEqual(
    rows.map(x => x.anchor),
    ['#warn-fcdo', '#warn-easa'],
  );
  assert.match(rows[0].text, /^МИД Великобритании.*: Израиль — 30\.11$/);
});

// 01.12 (owner): «события GDELT: 1143 · обычно не больше 1107» told nothing.
test('GDELT reads as media reports, in percent above the usual maximum', () => {
  const ctx = render(false);
  assert.equal(
    ctx.tensionReason({ indicator: 'gdelt_conflict', value: 271, p95: 172 }, ctx.L.ru),
    'Сообщения СМИ о боях, ударах и угрозах — на 58% выше обычного максимума',
  );
  assert.match(
    ctx.tensionReason({ indicator: 'gdelt_conflict', value: 1110, p95: 1107 }, ctx.L.ru),
    /чуть выше/,
  );
  const he = render(true);
  assert.doesNotMatch(
    he.tensionReason({ indicator: 'gdelt_conflict', value: 271, p95: 172 }, he.L.he),
    /[А-Яа-я]/,
  );
});

test('weekly history renders only expandable detected days on Data in RU and HE', () => {
  for (const he of [false, true]) {
    const ui = render(he);
    const tension = { regions: [{ id: 'israel', level: 2, details: [], coverage: { seen: 3, total: 6 } }] };
    const history = {
      regions: {
        israel: [
          {
            day: '2026-12-03',
            partial: true,
            hours: 2,
            peak: {
              as_of: '2026-12-02T22:00:00.000Z',
              level: 2,
              families: ['news'],
              coverage: { seen: 3, total: 6 },
              details: [{ indicator: 'gdelt_conflict', value: 12, p95: 5, median: 3 }],
            },
          },
          { day: '2026-12-02', partial: false, hours: 0, peak: null },
          {
            day: '2026-11-28',
            partial: false,
            hours: 8,
            peak: {
              as_of: '2026-11-28T02:00:00.000Z',
              level: 1,
              families: [],
              details: [],
              coverage: { seen: 6, total: 6 },
            },
          },
          { day: '2026-11-27', partial: false, hours: 8, peak: null },
        ],
      },
    };
    const home = text(ui.Tension({ tension, history }));
    const tree = ui.TensionDetail({ tension, history });
    const data = text(tree);
    const nodes = (n, tag) =>
      !n || typeof n !== 'object'
        ? []
        : [...(n.tag === tag ? [n] : []), ...(n.children || []).flatMap(child => nodes(child, tag))];
    const historyBlock = nodes(tree, 'details').find(x => x.props?.className === 'rw-peak-history');
    const title = he ? /מעל לנורמה בשבעת הימים האחרונים/ : /Выше нормы за неделю/;
    assert.doesNotMatch(home, title);
    assert.match(data, title);
    assert.doesNotMatch(data, /[Пп]ик|שיא/);
    const rows = nodes(historyBlock, 'ol')[0].children;
    assert.deepEqual(
      rows.map(x => x.props.key),
      ['2026-12-03'],
    );
    assert.equal(rows[0].children[0].tag, 'details');
    assert.equal(rows[0].children[0].children[0].tag, 'summary');
    assert.match(data, he ? /היום טרם הסתיים/ : /день ещё не завершён/);
    assert.doesNotMatch(text(historyBlock), /27\.11|28\.11|Как обычно|כרגיל/);
    assert.match(data, /12/);
    assert.match(data, /3\/6/);
  }
});

test('empty weekly history distinguishes observed no exceedance from no readings', () => {
  for (const he of [false, true]) {
    const ui = render(he);
    const tension = { regions: [{ id: 'israel', level: 1, details: [], coverage: { seen: 1, total: 6 } }] };
    const history = hours => ({ regions: { israel: [{ day: '2026-11-28', hours, peak: null }] } });
    assert.match(
      text(ui.TensionDetail({ tension, history: history(24) })),
      he ? /לא נמדדו חריגות/ : /Превышений не было/,
    );
    assert.match(
      text(ui.TensionDetail({ tension, history: history(0) })),
      he ? /אין נתונים לתקופה הזאת/ : /Нет данных за этот период/,
    );
  }
});

test('a calm region with incomplete or zero coverage does not claim every signal is normal', () => {
  for (const he of [false, true]) {
    const ui = render(he);
    const rendered = seen =>
      text(
        ui.TensionDetail({
          tension: { regions: [{ id: 'israel', level: 1, details: [], coverage: { seen, total: 7 } }] },
        }),
      );
    assert.match(
      rendered(3),
      he ? /לא נמצאו חריגות באותות שנמדדו/ : /Среди доступных сигналов отклонений нет/,
    );
    assert.match(rendered(0), he ? /אין נתונים על האותות באזור הזה/ : /Нет данных о сигналах в этом регионе/);
    assert.doesNotMatch(rendered(3), /Все сигналы в пределах нормы|כל האותות בטווח הרגיל/);
  }
});
