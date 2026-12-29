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

function mountAnalystList(he, first, next, { search = '', error = '' } = {}) {
  const source = readFileSync(new URL('../src/pages/Analysts/Analysts.js', import.meta.url), 'utf8')
    .replace(/^import[^\n]+\n/gm, '')
    .replace(/^export /gm, '');
  const state = [],
    offsets = [],
    asked = [];
  let slot = 0;
  const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat() });
  const AnalystShared = vm.runInNewContext(source + '\nAnalystShared;', {
    UI_HE: he,
    h,
    t: (tag, cls, ...children) => h(tag, { className: cls }, ...children),
    Intro() {},
    Head() {},
    External() {},
    HE_ITEMS: () => [],
    URLSearchParams,
    URL,
    location: { pathname: he ? '/he/analysts' : '/analysts', search },
    useState(init) {
      const i = slot++;
      if (!(i in state)) state[i] = typeof init === 'function' ? init() : init;
      return [state[i], value => (state[i] = typeof value === 'function' ? value(state[i]) : value)];
    },
    useEffect() {},
    useFeed: url => {
      if (!url.startsWith('/api/analyst-posts?')) return { value: null };
      asked.push(new URL(url, 'https://reader.test').searchParams.get('q'));
      return { value: first, error };
    },
    fetch: async url => {
      offsets.push(new URL(url, 'https://reader.test').searchParams.get('offset'));
      return next.shift();
    },
  });
  const tree = node => (node && typeof node === 'object' ? [node, ...node.children.flatMap(tree)] : []);
  const textOf = node => (typeof node === 'string' ? node : (node?.children || []).map(textOf).join(' '));
  return {
    offsets,
    asked,
    view() {
      slot = 0;
      const view = AnalystShared({ onRouteContext() {} });
      const nodes = tree(view);
      return {
        search: nodes.find(node => node.type === 'input'),
        more: nodes.find(node => node.props.className === 'rw-analyst-more'),
        empty: textOf(nodes.find(node => node.props.className === 'rw-analyst-empty')),
        alert: textOf(nodes.find(node => node.props.role === 'alert')),
        articles: nodes.filter(node => node.type === 'article').map(textOf),
      };
    },
  };
}

const analystPage = (posts, has_more, withheld_count = 0) => ({ posts, has_more, withheld_count });
const analystPost = (id, title, lang) => ({ id, title, content_language: lang });
const analystReply = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

for (const he of [false, true]) {
  test('analyst list keeps its articles and retries failed page in ' + (he ? 'HE' : 'RU'), async () => {
    const lang = he ? 'he' : 'ru',
      one = he ? 'דוגמה ראשונה' : 'Первый пример',
      two = he ? 'דוגמה שנייה' : 'Второй пример';
    const app = mountAnalystList(he, analystPage([analystPost('p1', one, lang)], true), [
      analystReply({ error: 'temporary' }, 503),
      analystReply({ error: 'invalid payload' }),
      analystReply(analystPage([analystPost('p2', two, lang)], false)),
    ]);

    for (let attempt = 0; attempt < 2; attempt++) {
      await app.view().more.props.onClick();
      const { more, alert, articles } = app.view();
      assert.ok(more, 'More remains available to retry the exact failed offset');
      assert.match(alert, he ? /לא ניתן לטעון/ : /Не удалось загрузить/);
      assert.ok(articles.some(article => article.includes(one)));
    }
    await app.view().more.props.onClick();
    const { more, alert, articles } = app.view();
    assert.equal(more, undefined);
    assert.equal(alert, '');
    assert.ok(articles.some(article => article.includes(one)));
    assert.ok(articles.some(article => article.includes(two)));
    assert.deepEqual(app.offsets, ['1', '1', '1']);
  });
}

// 29.12: Hebrew search looked only at the loaded page; the server now searches
// the translations and the Hebrew originals of the whole archive.
for (const he of [false, true]) {
  test('analyst search asks the server and shows its answer as is in ' + (he ? 'HE' : 'RU'), async () => {
    const q = he ? 'לבנון' : 'Ливану';
    const lang = he ? 'he' : 'ru';
    const app = mountAnalystList(
      he,
      analystPage([analystPost('p1', he ? 'בלבנון' : 'В Ливане', lang)], true, 2),
      [
        analystReply(analystPage([], true, 3)),
        analystReply(analystPage([analystPost('p7', he ? 'התאמה אחרת' : 'Другая', lang)], false)),
      ],
      { search: '?q=' + encodeURIComponent(q) },
    );
    assert.equal(app.view().articles.length, 1, 'no second filter in the browser');
    assert.equal(app.asked.at(-1), q);
    await app.view().more.props.onClick();
    assert.ok(app.view().more, 'a fully withheld page can still have a next raw offset');
    await app.view().more.props.onClick();
    assert.equal(app.view().articles.length, 2);
    assert.equal(app.view().more, undefined);
    assert.deepEqual(app.offsets, ['3', '6']);
  });

  test('a failed analyst list does not also say it is loading in ' + (he ? 'HE' : 'RU'), () => {
    const v = mountAnalystList(he, null, [], { error: 'HTTP 500' }).view();
    assert.match(v.alert, he ? /אינו זמין/ : /недоступна/);
    assert.equal(v.empty, '');
    assert.match(mountAnalystList(he, null, []).view().empty, he ? /נטענים/ : /Загружаем/);
  });
}
