// #14: the editor's note shows what was checked (verified_note), only in the page language.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/Editorial/Editorial.js', import.meta.url), 'utf8')
  .replace(/^import\s[^;]*?from\s*['"][^'"]+['"];?\n/gm, '')
  .replace(/^export /gm, '');
function render(he, note, feed) {
  const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat() });
  const ctx = {
    UI_HE: he,
    h,
    t: (type, className, ...c) => h(type, { className }, ...c),
    fmtTime: () => '18.11',
    Card() {},
    External() {},
    UiIcon() {},
    FeedState: () => null,
    Loading: () => null,
  };
  vm.runInNewContext(
    src + '\nthis.view = Editorial(args);',
    Object.assign(ctx, { args: { notes: [note], feed } }),
  );
  const text = n =>
    typeof n === 'string'
      ? n
      : n && typeof n === 'object'
        ? (n.type === ctx.FeedState ? '[feed-error]' : n.type === ctx.Loading ? n.props.label : '') +
          (n.children || []).map(text).join('')
        : '';
  return text(ctx.view);
}
const base = { headline: 'H', text: 'T', time: '2026-11-18T10:00:00Z', content_language: 'ru' };
test('RU: verified note is shown as «Что проверено»', () => {
  const out = render(false, { ...base, verifiedNote: 'Reuters 18.11: доклад', verifiedLanguage: 'ru' });
  assert.match(out, /Что проверено: Reuters 18\.11: доклад/);
});
test('HE: a Russian-only verified note is not shown on the Hebrew page', () => {
  const out = render(true, {
    ...base,
    content_language: 'he',
    verifiedNote: 'Reuters 18.11: доклад',
    verifiedLanguage: 'ru',
  });
  assert.doesNotMatch(out, /[Ѐ-ӿ]/);
});
test('HE: a Hebrew verified note is shown as «מה נבדק»', () => {
  const out = render(true, {
    ...base,
    content_language: 'he',
    verifiedNote: 'רויטרס 18.11',
    verifiedLanguage: 'he',
  });
  assert.match(out, /מה נבדק: רויטרס 18\.11/);
});

test('editorial distinguishes waiting, unavailable, verified empty and stale content in RU/HE', () => {
  for (const he of [false, true]) {
    const empty = he ? /אין כרגע טור/ : /Пока нет опубликованной/;
    const waiting = he ? /טוענים/ : /Загружаем/;
    assert.match(render(he, null, { value: null }), waiting);
    assert.doesNotMatch(render(he, null, { value: null }), empty);
    const failure = { kind: 'server' };
    const missing = render(he, null, { value: null, failure });
    assert.match(missing, /\[feed-error\]/);
    assert.doesNotMatch(missing, empty);
    assert.match(render(he, null, { value: { notes: [] } }), empty);
    const stale = render(he, base, { value: { notes: [base] }, failure });
    assert.match(stale, /\[feed-error\]/);
    assert.match(stale, /H.*T/);
  }
});

test('RU/HE: the kicker is signed with the author of the note, not with a fixed name', () => {
  for (const he of [false, true]) {
    const title = he ? 'דבר העורך' : 'РЕПЛИКА РЕДАКТОРА';
    const note = { ...base, content_language: he ? 'he' : 'ru' };
    const claude = render(he, { ...note, author: 'Claude' });
    assert.ok(claude.startsWith(title + ' · Claude'), claude);
    assert.doesNotMatch(claude, /chatgpt/i);
    assert.ok(render(he, { ...note, author: 'ChatGPT' }).startsWith(title + ' · ChatGPT'));
  }
});
test('RU/HE: no author is claimed while loading or when the field is empty', () => {
  for (const he of [false, true]) {
    assert.doesNotMatch(render(he, null, { value: null }), /chatgpt|·/i);
    assert.doesNotMatch(render(he, { ...base, author: null }), /chatgpt|·|null/i);
  }
});
test('HE: a Russian author label is not shown on the Hebrew page', () => {
  const out = render(true, { ...base, content_language: 'he', author: 'Claude (резерв)' });
  assert.doesNotMatch(out, /[Ѐ-ӿ]/);
  assert.match(out, /דבר העורך · Claude/);
});

// 29.12 (live): service notes of the scheduled run reached the front page.
test('«Что проверено» shows sources only: no run ids, dossier ids or remarks to self', () => {
  const shown = verifiedNote => render(false, { ...base, verifiedNote, verifiedLanguage: 'ru' }).split('Что проверено: ')[1];
  for (const [note, want] of [
    [
      'Tabnak. Заявление КСИР 29.12 о трёх танкерах: проверено в прогоне duet-2026-12-29T10:22 (досье hormuz-qatar-lng-al-kharsaah-20261214).',
      'Tabnak. Заявление КСИР 29.12 о трёх танкерах.',
    ],
    ['Анализ AFP (Gulf News). Сверено с досье hormuz-qatar-lng-al-kharsaah-20261214.', 'Анализ AFP (Gulf News).'],
    ['16.12 (Xinhua) и 21.12 (The National) — по досье yemen-sanaa-coalition-strikes-20261205.', '16.12 (Xinhua) и 21.12 (The National).'],
    ['Проверено: слова Бессента по Gulf News (досье hormuz-qatar-lng-al-kharsaah-20261214).', 'Слова Бессента по Gulf News.'],
    ['Ордер Кахваджи: Reuters. Сарказм только в подаче.', 'Ордер Кахваджи: Reuters.'],
    ['Reuters, The National. Проверено 26.12 20:30.', 'Reuters, The National. Проверено 26.12 20:30.'],
  ])
    assert.equal(shown(note), want);
});
