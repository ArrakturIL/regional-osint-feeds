// Q4 (QA 19.11): the home page printed "Последнее сравнение выполнено" next to
// "Последний анализ недоступен": the line was unconditional, and the monitor's
// 'partial' outcome was unknown to /api/overview.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { sourceIssues } from '../src/utils/sourceHealth.js';
import { assembleOverview } from '../../backend/pages/src/api/overview.js';

globalThis.window = { React: {}, ReactDOM: { createRoot() {} } };
globalThis.location = { pathname: '/' };
const { corroborated } = await import('../src/components/TopNow/TopNow.js');

const src = readFileSync(new URL('../src/pages/Home/Home.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\n/gm, '')
  .replace('export function HomeV2', 'function HomeV2');

function texts(node, out = []) {
  if (node == null || node === false) return out;
  if (typeof node === 'string') {
    out.push(node);
    return out;
  }
  if (Array.isArray(node)) {
    node.forEach(n => texts(n, out));
    return out;
  }
  (node.children || []).forEach(n => texts(n, out));
  return out;
}
function render(he, cases, extra = {}) {
  const h = (type, props, ...children) => ({ type, props, children });
  const stub = () => null;
  const ctx = {
    UI_HE: he,
    h,
    t: (tag, cls, ...c) => h(tag, { className: cls }, ...c),
    fmtTime: () => '',
    simpleTime: () => '',
    useState: v => [v, () => {}],
    Digest: stub,
    Editorial: stub,
    HomeTop: stub,
    TopNow: stub,
    Tension: stub,
    CivilDefense: stub,
    Loading: stub,
    GoLink: stub,
    NewsMasonry: stub,
    Intro: stub,
    FeedState: stub,
    Head: stub,
    StoryTeaser: stub,
    UiIcon: stub,
    corroborated,
    sourceIssues,
    topEvents: () => [],
    topAge: () => '',
    outletOf: x => x.source,
  };
  const view = vm.runInNewContext(src + '\nHomeV2(props)', {
    ...ctx,
    props: {
      visible: true,
      overview: { analysis: { state: 'partial' } },
      news: null,
      cases,
      go() {},
      errors: {},
      feeds: {},
      ...extra,
    },
  });
  return texts(view).join(' | ');
}

test('/api/overview: monitor outcome partial is a known state, not "unavailable"', () => {
  const o = assembleOverview({ latestRun: { outcome: 'partial', recorded_at_ms: 1795000000000 } });
  assert.equal(o.analysis.state, 'partial');
  assert.equal(o.analysis.title, 'Последний анализ выполнен частично');
  assert.equal(assembleOverview({ latestRun: { outcome: 'garbage' } }).analysis.state, 'unknown');
});

test('29.12: the front page and «Данные» count sources the same way', () => {
  const sources = ['ok', 'ok', 'partial', 'error', 'empty'].map((state, i) => ({ id: 's' + i, state }));
  const overview = { sources, available: 4, total: 5 };
  assert.match(render(false, null, { overview }), /Источники: без перебоев 3 из 5/);
  assert.match(render(true, null, { overview }), /3 מתוך 5/);
  assert.equal(sourceIssues(sources).length, 2);
});

test('29.12: Al Jazeera alone does not reach «Свежие публикации»; a corroborated item does', () => {
  const row = (id, extra) => ({ id, title: 'T-' + id, url: 'https://x/' + id, source: 'S', time: null, ...extra });
  const news = {
    stories: [
      row('alone', { needs_corroboration: true, source_count: 1 }),
      row('two', { needs_corroboration: true, source_count: 2 }),
      row('plain', {}),
    ],
  };
  const out = render(false, null, { news });
  assert.doesNotMatch(out, /T-alone/);
  assert.match(out, /T-two.*T-plain/);
});
