// Q6 (QA 19.11): RU switch on "/he/analysts/" led to "/analysts/analysts".
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/components/Header/Header.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\n/gm, '')
  .replace(/^export function /gm, 'function ');
const { analystPostSuffix } = vm.runInNewContext(src + '\n({analystPostSuffix})', {});

test('locale switch keeps the analyst post id and nothing else', () => {
  assert.equal(analystPostSuffix('/he/analysts/'), '');
  assert.equal(analystPostSuffix('/he/analysts'), '');
  assert.equal(analystPostSuffix('/analysts/'), '');
  assert.equal(
    analystPostSuffix('/he/analysts/analyst-abuali-telegram-133630'),
    '/analyst-abuali-telegram-133630',
  );
  assert.equal(
    analystPostSuffix('/analysts/analyst-yigal-telegram-103572/'),
    '/analyst-yigal-telegram-103572',
  );
  assert.equal(analystPostSuffix('/he/events'), '');
});

test('analyst search and author survive detail navigation in both languages', () => {
  const src = readFileSync(new URL('../src/pages/Analysts/Analysts.js', import.meta.url), 'utf8')
    .replace(/^import .*\n/gm, '')
    .replace('export function AnalystShared', 'function AnalystShared');
  const h = (type, props, ...children) => ({ type, props: props ?? {}, children });
  const flat = x => (x && typeof x === 'object' ? [x, ...x.children.flatMap(flat)] : []);
  for (const he of [false, true]) {
    const base = he ? '/he/analysts' : '/analysts';
    const post = { id: 'sample-post', title: 'Тест מבחן', content_language: he ? 'he' : 'ru' };
    const href = '?author=sample-author&q=' + encodeURIComponent('Тест');
    const changes = [];
    const render = path => {
      const fn = vm.runInNewContext(src + '\nAnalystShared', {
        URLSearchParams,
        location: new URL(path, 'https://example.test'),
        UI_HE: he,
        h,
        t: (type, className, body) => h(type, { className }, body),
        useState: v => [typeof v === 'function' ? v() : v, () => {}],
        useEffect() {},
        useFeed: url => ({ value: url.startsWith('/api/analyst-posts/') ? post : { posts: [post] } }),
        External() {},
        Intro() {},
        Head() {},
        HE_ITEMS: () => [],
        fmtTime: () => '',
      });
      return flat(fn({ onRouteContext: state => changes.push(state.q) }));
    };
    const list = render(base + href + '&other=drop');
    const input = list.find(x => x.type === 'input');
    assert.equal(input.props.value, 'Тест');
    input.props.onChange({ target: { value: '  Изменённый запрос  ' } });
    assert.equal(changes[0], 'Изменённый запрос');
    assert.equal(list.filter(x => x.props.href === base + '/sample-post' + href).length, 2);
    const detail = render(base + '/sample-post?author=sample-author&q=absent&other=drop');
    assert.ok(detail.some(x => x.type === 'h3' && x.children.includes(post.title)));
    assert.ok(detail.some(x => x.props.href === base + '?author=sample-author&q=absent'));
  }
});
