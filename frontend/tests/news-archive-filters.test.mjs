import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/NewsArchive/NewsArchive.js', import.meta.url), 'utf8')
  .replace(/^import\s+[^\n]+\n/gm, '')
  .replace(/^export\s+(?=(?:function|const)\s)/gm, '');
function helpers() {
  const ctx = { URLSearchParams, Date, RangeError, Error, Number, String, Array, Object, Set };
  return vm.runInNewContext(
    src + '\n({rwArchiveRequest,rwArchiveRange,rwArchiveValidatePayload,rwArchiveFiltersFromSearch})',
    ctx,
    {
      filename: 'NewsArchive.js',
    },
  );
}

test('locale handoff reads allowed filter values and does not pass unknown options to the API', () => {
  const { rwArchiveFiltersFromSearch } = helpers();
  const now = 1794873600000;
  const query =
    '?sort=priority&category=other&period=24h&verification=multi_outlet_reporting&source=Test+Outlet';
  const options = rwArchiveFiltersFromSearch(query, now);
  assert.deepEqual(
    [options.sort, options.category, options.period, options.verification, options.source, options.fromMs],
    ['priority', 'other', '24h', 'multi_outlet_reporting', 'Test Outlet', now - 86400000],
  );
  const fallback = rwArchiveFiltersFromSearch(
    '?sort=bad&category=bad&period=bad&verification=bad&source=%20',
    now,
  );
  assert.deepEqual(
    [
      fallback.sort,
      fallback.category,
      fallback.period,
      fallback.verification,
      fallback.source,
      fallback.fromMs,
    ],
    ['latest', '', 'all', '', '', null],
  );
});

test('C-06 actual archive request includes all applied filters and exact stable continuation hash', () => {
  const { rwArchiveRequest } = helpers();
  const q = rwArchiveRequest({
    language: 'he',
    page: 2,
    pageSize: 12,
    sort: 'priority',
    source: 'Times of Israel',
    category: 'military',
    verification: 'multi_outlet_reporting',
    minPriority: '7',
    fromMs: 1794873600000,
    toMs: 1794959999999,
    expectedHash: 'a'.repeat(64),
  });
  const url = new URL(q, 'https://rw.test');
  assert.equal(url.pathname, '/api/news');
  assert.deepEqual(
    [...url.searchParams.entries()],
    [
      ['lang', 'he'],
      ['limit', '12'],
      ['offset', '12'],
      ['sort', 'priority'],
      ['source', 'Times of Israel'],
      ['category', 'military'],
      ['verification', 'multi_outlet_reporting'],
      ['min_priority', '7'],
      ['from_ms', '1794873600000'],
      ['to_ms', '1794959999999'],
      ['expected_order_hash', 'a'.repeat(64)],
    ],
  );
});

test('C-06 first page omits stale hash; reset leaves no phantom filters', () => {
  const { rwArchiveRequest } = helpers();
  const q = rwArchiveRequest({
    language: 'ru',
    page: 1,
    pageSize: 12,
    sort: 'latest',
    expectedHash: 'b'.repeat(64),
  });
  const url = new URL(q, 'https://rw.test');
  assert.equal(url.searchParams.get('expected_order_hash'), null);
  assert.equal(url.searchParams.get('offset'), '0');
  assert.equal(url.searchParams.get('category'), null);
  assert.equal(url.searchParams.get('min_priority'), null);
  assert.equal(url.searchParams.get('sort'), 'latest');
});

test('C-06 stable relative ranges and inclusive UTC calendar dates', () => {
  const { rwArchiveRange } = helpers();
  const t = Date.parse('2026-11-17T12:00:00Z');
  assert.deepEqual(JSON.parse(JSON.stringify(rwArchiveRange({ period: '24h' }, t))), {
    fromMs: t - 86400000,
    toMs: null,
  });
  assert.deepEqual(
    JSON.parse(
      JSON.stringify(rwArchiveRange({ period: 'custom', fromDate: '2026-11-16', toDate: '2026-11-17' }, t)),
    ),
    { fromMs: Date.parse('2026-11-16T00:00:00Z'), toMs: Date.parse('2026-11-18T00:00:00Z') - 1 },
  );
  assert.deepEqual(JSON.parse(JSON.stringify(rwArchiveRange({ period: 'all' }, t))), {
    fromMs: null,
    toMs: null,
  });
  assert.throws(
    () => rwArchiveRange({ period: 'custom', fromDate: '2026-11-17', toDate: '2026-11-15' }, t),
    RangeError,
  );
});

test('F-07 rejects malformed body or wrong locale instead of showing stale/mixed pages', () => {
  const { rwArchiveValidatePayload } = helpers();
  const hash = 'f'.repeat(64);
  const valid = {
    requested_language: 'ru',
    total_events: 3,
    articles: [{ event_id: 'evt_1', feed_rank: 0 }],
    feed_order_hash: hash,
    offset: 0,
    next_offset: 1,
  };
  assert.equal(rwArchiveValidatePayload(valid, 'ru', 0, 1).feed_order_hash, hash);
  assert.throws(
    () => rwArchiveValidatePayload({ ...valid, requested_language: 'he' }, 'ru', 0, 1),
    /Invalid/,
  );
  assert.throws(
    () => rwArchiveValidatePayload({ ...valid, articles: [{ event_id: 'evt_1', feed_rank: 5 }] }, 'ru', 0, 1),
    /Invalid/,
  );
  assert.throws(() => rwArchiveValidatePayload({ ...valid, feed_order_hash: '' }, 'ru', 0, 1), /Invalid/);
  assert.throws(() => rwArchiveValidatePayload({ ...valid, offset: 12 }, 'ru', 0, 1), /Invalid/);
});

// 29.11 (owner): one row (order + «Фильтры»), filters in a bottom sheet that
// changes the feed at once; no «importance 4/7/9», no free-text outlet name.
test('C-06 archive: one row of controls; the sheet holds chips, a toggle and an outlet list', () => {
  for (const he of [false, true])
    for (const open of [false, true]) {
      const h = (type, props, ...children) => ({
        type,
        props: props || {},
        children: children.flat(Infinity),
      });
      const runtime = {
        URLSearchParams,
        Date,
        RangeError,
        Error,
        Number,
        String,
        Array,
        Object,
        Set,
        UI_HE: he,
        D: { createPortal: x => x },
        document: { body: {} },
        h,
        t: (tag, cls, body) => h(tag, { className: cls }, body),
        useState: initial => [
          initial === false ? open : typeof initial === 'function' ? initial() : initial,
          () => {},
        ],
        useRef: initial => ({ current: initial }),
        useEffect: () => {},
        rwNormalizeNewsArticle: x => x,
        Loading() {},
        NewsMasonry() {},
        SearchBox() {},
        Head() {},
      };
      const root = vm.runInNewContext(src + '\nNewsArchive()', runtime, { filename: 'NewsArchive.js' });
      const nodes = [];
      const walk = x => {
        if (!x || typeof x !== 'object') return;
        nodes.push(x);
        for (const y of x.children || []) walk(y);
      };
      walk(root);
      const text = n => (typeof n === 'string' ? n : (n?.children || []).map(text).join(''));
      const sort = nodes.filter(
        n =>
          n.type === 'button' && ['Последние', 'Важные', 'החדשות ביותר', 'החשובות'].includes(n.children[0]),
      );
      assert.deepEqual(
        sort.map(x => x.props['aria-pressed']),
        [true, false],
      );
      const opener = nodes.find(n => n.props?.['aria-haspopup'] === 'dialog');
      assert.equal(text(opener), he ? 'מסננים' : 'Фильтры');
      const all = text(root);
      assert.doesNotMatch(all, /От 4|От 7|От 9|ומעלה|Точное название/);
      assert.equal(
        nodes.some(n => n.type === 'form'),
        false,
        'no Apply form',
      );
      const dialog = nodes.find(n => n.props?.role === 'dialog');
      if (!open) {
        assert.equal(dialog, undefined);
        continue;
      }
      assert.equal(dialog.props['aria-modal'], 'true');
      assert.equal(nodes.filter(n => n.type === 'input' && n.props.type === 'checkbox').length, 1);
      assert.equal(nodes.filter(n => n.type === 'select').length, 1, 'outlet list');
      assert.equal(nodes.filter(n => n.type === 'input' && n.props.type === 'search').length, 0);
      assert.match(all, he ? /תקיפה/ : /Удары/);
      assert.match(all, he ? /24 שעות/ : /24 часа/);
    }
});

test('archive filter sheet isolates keyboard focus and restores it on each dismissal', () => {
  for (const he of [false, true])
    for (const closeWith of ['Escape', 'Done', 'backdrop']) {
      let keydown,
        activeElement,
        dismissals = 0;
      function control() {
        const el = {
          tabIndex: 0,
          isConnected: true,
          matches: () => false,
          getClientRects: () => [{}],
          focus: () => {
            activeElement = el;
          },
        };
        return el;
      }
      const opener = control(),
        done = control(),
        last = control();
      const root = { inert: false };
      const panel = { focus: () => {}, querySelector: () => done, querySelectorAll: () => [done, last] };
      const h = (type, props, ...children) => ({
        type,
        props: props || {},
        children: children.flat(Infinity),
      });
      const effects = [];
      const runtime = {
        URLSearchParams,
        Date,
        RangeError,
        Error,
        Number,
        String,
        Array,
        Object,
        Set,
        UI_HE: he,
        D: { createPortal: x => x },
        document: {
          body: {},
          get activeElement() {
            return activeElement;
          },
          getElementById: id => (id === 'root' ? root : panel),
          addEventListener: (name, cb) => {
            assert.equal(name, 'keydown');
            keydown = cb;
          },
          removeEventListener: (name, cb) => {
            assert.equal(name, 'keydown');
            assert.equal(keydown, cb);
            keydown = null;
          },
        },
        h,
        t: (tag, cls, body) => h(tag, { className: cls }, body),
        useState: initial => [
          initial === false ? true : typeof initial === 'function' ? initial() : initial,
          update => {
            if (initial === false && update === false) dismissals++;
          },
        ],
        useRef: initial => ({ current: initial }),
        useEffect: (effect, deps) => {
          if (deps.length === 1 && deps[0] === true) effects.push(effect);
        },
        rwNormalizeNewsArticle: x => x,
        Loading() {},
        NewsMasonry() {},
        SearchBox() {},
        Head() {},
      };
      const rendered = vm.runInNewContext(src + '\nNewsArchive()', runtime, { filename: 'NewsArchive.js' });
      const nodes = [];
      const walk = n => {
        if (!n || typeof n !== 'object') return;
        nodes.push(n);
        for (const child of n.children || []) walk(child);
      };
      walk(rendered);
      const trigger = nodes.find(n => n.props['aria-haspopup'] === 'dialog');
      const dialog = nodes.find(n => n.props.role === 'dialog');
      const backdrop = nodes.find(n => n.props.className === 'rw-sheet-backdrop');
      const doneButton = dialog.children[0].children.find(n => n.type === 'button');
      if (trigger.props.ref) trigger.props.ref.current = opener;
      opener.focus();
      const cleanup = effects.at(-1)();
      assert.equal(activeElement, done, 'initial focus');
      assert.equal(root.inert, true, 'background cannot receive focus');

      function key(key, shiftKey = false) {
        let prevented = false;
        keydown({
          key,
          shiftKey,
          preventDefault: () => {
            prevented = true;
          },
        });
        return prevented;
      }
      assert.equal(key('Tab', true), true, 'wrap backwards');
      assert.equal(activeElement, last);
      assert.equal(key('Tab'), true, 'wrap forwards');
      assert.equal(activeElement, done);
      assert.equal(key('Tab'), false, 'ordinary traversal remains native');
      backdrop.props.onClick({ target: dialog, currentTarget: backdrop });
      assert.equal(dismissals, 0, 'inside click does not dismiss');
      if (closeWith === 'Escape') assert.equal(key('Escape'), true);
      else if (closeWith === 'Done') doneButton.props.onClick();
      else backdrop.props.onClick({ target: backdrop, currentTarget: backdrop });
      assert.equal(dismissals, 1);
      cleanup();
      assert.equal(root.inert, false);
      assert.equal(keydown, null);
      assert.equal(activeElement, opener, 'restore the filter trigger');
    }
});

// 11.12 (owner): the feed request carries the search query; the URL keeps it.
test('search query goes to the API and survives the locale handoff', () => {
  const { rwArchiveRequest, rwArchiveFiltersFromSearch } = helpers();
  const url = rwArchiveRequest({ language: 'ru', q: ' Ормуз ' });
  assert.equal(new URL(url, 'https://x').searchParams.get('q'), 'Ормуз');
  assert.equal(new URL(rwArchiveRequest({}), 'https://x').searchParams.get('q'), null);
  assert.equal(rwArchiveFiltersFromSearch('?q=%D0%9B%D0%B8%D0%B2%D0%B0%D0%BD', 1794873600000).q, 'Ливан');
});

test('23.12: the «Политика» section has its own address and reaches the API as a category', () => {
  const { rwArchiveFiltersFromSearch, rwArchiveRequest } = helpers();
  const options = rwArchiveFiltersFromSearch('?category=politics', 1797991200000);
  assert.equal(options.category, 'politics');
  assert.match(rwArchiveRequest({ language: 'he', page: 1, pageSize: 12, ...options }), /category=politics/);
});

test('the outlet list holds every outlet of the feed and the chosen one', () => {
  const { rwArchiveOutlets } = vm.runInNewContext(src + '\n({ rwArchiveOutlets })', { URLSearchParams });
  const body = { outlets: ['BBC Middle East', 'Maariv', '', 7] };
  assert.deepEqual([...rwArchiveOutlets(body, '')], ['BBC Middle East', 'Maariv']);
  assert.deepEqual([...rwArchiveOutlets(body, 'Maariv')], ['BBC Middle East', 'Maariv']);
  assert.deepEqual([...rwArchiveOutlets(null, 'NEWSru.co.il')], ['NEWSru.co.il'], 'before the first answer');
});
