import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const appSource = readFileSync(new URL('../src/app/App.js', import.meta.url), 'utf8')
  .replace(/^import\s+[^\n]+\n/gm, '')
  .replace(/^export /gm, '');

test('section metadata follows the route and retains the origin declared by the HTML shell', () => {
  const sync = vm.runInNewContext(appSource + '\n rwSyncRouteMetadata;', { URL });
  const origin = 'https://public.example';
  const links = new Map([
    ['link[rel="canonical"]', { href: origin + '/he/feed' }],
    ...['ru', 'he', 'x-default'].map(lang => [
      'link[rel="alternate"][hreflang="' + lang + '"]',
      { href: origin + '/feed' },
    ]),
  ]);
  const doc = { head: { querySelector: selector => links.get(selector) } };
  const hrefs = () => [...links.values()].map(link => link.href.slice(origin.length));
  sync(doc, '/analysts', true);
  assert.deepEqual(hrefs(), ['/he/analysts', '/analysts', '/he/analysts', '/analysts']);
  sync(doc, '/', true);
  assert.deepEqual(hrefs(), ['/he', '/', '/he', '/']);
  sync(doc, '/events', false);
  assert.deepEqual(hrefs(), ['/events', '/events', '/he/events', '/events']);
});

function invokeApp(pathname) {
  const calls = [];
  const locale = pathname === '/he/' || pathname.startsWith('/he/');
  const context = {
    UI_HE: locale,
    location: {
      pathname,
      search: '',
      hash: '',
      origin: 'https://regional-watch.pages.dev',
      href: 'https://regional-watch.pages.dev' + pathname,
    },
    useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    useRef: initial => ({ current: initial }),
    useEffect: () => {},
    useFeed: (url, interval, enabled) => {
      calls.push({ url, enabled });
      return { value: null, error: null };
    },
    h: (type, props, ...children) => ({ type, props, children }),
    HE_TEXT: { home: ['Home'], events: ['Events'], data: ['Data'], analysts: ['Analysts'] },
    GlobalHeader() {},
    HomeV2() {},
    CasesPageV2() {},
    DataRoomV2() {},
    AnalystShared() {},
    ErrorBoundary() {},
    rwNormalizeNewsArticle: article => article,
    window: { scrollY: 0, addEventListener() {} },
    history: { pushState() {} },
  };
  const view = vm.runInNewContext(appSource + '\nApp()', context, { filename: 'frontend/src/app/App.js' });
  return { view, calls };
}

for (const pathname of [
  '/',
  '/he/',
  '/events/',
  '/he/events/',
  '/data/',
  '/he/data/',
  '/analysts/',
  '/he/analysts/',
]) {
  test('React App renders without ReferenceError for ' + pathname, () => {
    const { view, calls } = invokeApp(pathname);
    assert.equal(view.type, 'div', 'root App must render a visible container');
    assert.equal(view.props.className, 'app-container');
    assert.ok(view.children.some(x => x.type === 'main'));
    const storyFeed = calls.find(x => x.url.startsWith('/api/stories?lang='));
    assert.ok(storyFeed, 'stories feed is registered');
    const home = pathname === '/' || pathname === '/he/';
    const events = pathname.includes('/events/');
    assert.equal(
      storyFeed.enabled,
      home || events,
      'stories are fetched for home and events, not other routes',
    );
  });
}

test('analyst labels use a Hebrew singular and describe the original publication timestamp', () => {
  const js = readFileSync(new URL('../src/pages/Analysts/Analysts.js', import.meta.url), 'utf8')
    .replace(/^import[^\n]+\n/gm, '')
    .replace(/^export /gm, '');
  const textOf = n => (typeof n === 'string' ? n : (n?.children || []).map(textOf).join(' '));
  const render = (he, posts) => {
    const h = (tag, p, ...children) => ({ tag, children: children.flat() });
    return textOf(
      vm.runInNewContext(js + '\nAnalystShared({});', {
        UI_HE: he,
        h,
        t: (tag, cls, ...children) => h(tag, cls, ...children),
        Intro() {},
        Head() {},
        External() {},
        fmtTime: () => '03.12, 17:33',
        HE_ITEMS: () => [],
        URLSearchParams,
        location: { pathname: he ? '/he/analysts' : '/analysts', search: '' },
        useState: v => [typeof v === 'function' ? v() : v, () => {}],
        useEffect() {},
        useFeed: () => ({ value: { posts } }),
      }),
    );
  };
  const row = {
    id: 'p1',
    title: 'T',
    summary: 'S',
    content_language: 'ru',
    original_published_at_ms: 1796311980000,
  };
  assert.match(render(true, [row]), /פרסום אחד ממתין לתרגום או לבדיקה/);
  assert.match(render(true, [row, { ...row, id: 'p2' }]), /2 פרסומים ממתינים לתרגום או לבדיקה/);
  assert.match(render(false, [row]), /Опубликовано у автора: 03.12, 17:33/);
});
