// 28.11 (GPT audit, owner): CENTCOM's monitored feed stopped publishing new releases while the
// tab showed its last items as if current. A stalled incident source now says
// since when nothing arrived; standing advisories are untouched.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/Official/OfficialGroup.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\n/gm, '')
  .replace(/^export /gm, '');
const text = n => (n == null ? '' : typeof n === 'string' ? n : (n.children || []).map(text).join(''));
const render = (he, props) => {
  const h = (tag, p, ...children) => ({ tag, props: p, children: children.flat(Infinity) });
  const ctx = {
    UI_HE: he,
    h,
    t: (tag, cls, ...c) => ({ tag, props: { className: cls }, children: c.flat() }),
    Card: 'Card',
    External: 'External',
    fmtTime: () => 'T',
    Intl,
    Date,
    Math,
    Number,
  };
  ctx.__p = props;
  vm.runInNewContext(src + '\nthis.out = OfficialGroup(this.__p); this.staleSince = staleSince;', ctx);
  return ctx;
};
const sept = [
  { title: 'CENTCOM public statement', url: 'https://dvidshub.net/news/1', published: '2026-09-09T00:00:00.000Z' },
];

test('a stalled incident source says since when, with the year, and links the live site', () => {
  const ru = text(
    render(false, {
      name: 'CENTCOM',
      items: sept,
      empty: '',
      stale: { days: 14, site: 'https://www.centcom.mil/', siteName: 'CENTCOM' },
    }).out,
  );
  assert.match(ru, /Новых сообщений в нашем источнике нет с 9 сентября 2026\./);
  assert.match(ru, /Актуальные — на сайте CENTCOM/);
  const he = text(render(true, { name: 'CENTCOM', items: sept, empty: '', stale: { days: 14 } }).out);
  assert.match(he, /אין הודעות חדשות במקור שלנו מאז/);
});

test('fresh items and standing advisories get no notice', () => {
  const fresh = [{ title: 'x', url: 'https://a', published: new Date().toISOString() }];
  assert.doesNotMatch(
    text(render(false, { name: 'CENTCOM', items: fresh, empty: '', stale: { days: 14 } }).out),
    /нет с/,
  );
  assert.doesNotMatch(text(render(false, { name: 'MARAD', items: sept, empty: '' }).out), /нет с/);
  const c = render(false, { name: 'x', items: [], empty: '' });
  assert.equal(c.staleSince([], 14), 0);
});
