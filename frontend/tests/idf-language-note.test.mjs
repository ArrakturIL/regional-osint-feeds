import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/pages/Feed/Feed.js', import.meta.url), 'utf8')
  .replace(/^import .*?;$/gm, '')
  .replace(/^export /gm, '');

for (const [he, language, idf, expected] of [
  [false, 'ru', true, 'ЦАХАЛ · дата · Автоматический перевод'],
  [false, 'en', true, 'ЦАХАЛ · дата · Оригинал на английском · перевод ожидается'],
  [true, 'en', true, 'צה״ל · дата · המקור באנגלית'],
  [true, 'he', true, 'צה״ל · дата'],
  [false, 'en', false, 'CENTCOM · дата'],
]) {
  test(expected, () => {
    const meta = [];
    const ctx = {
      UI_HE: he,
      Intro: null,
      External: null,
      OfficialGroup: null,
      useState: () => ['official'],
      t: () => null,
      checkedLine: () => '',
      officialDates: () => ['дата'],
      h(tag, props, ...children) {
        if (props?.className === 'rw-official-compact-meta') meta.push(...children);
      },
    };
    const item = {
      published_at: new Date().toISOString(),
      content_language: language,
      url: idf ? 'https://t.me/idfofficial/42' : 'https://www.centcom.mil/news/',
    };
    vm.runInNewContext(src + '\nFeedPage(input)', {
      ...ctx,
      input: idf ? { officialPosts: { items: [item] } } : { data: { centcom: [item] } },
    });
    assert.deepEqual(meta, [expected]);
  });
}
