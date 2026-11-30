// 30.11 (owner): live-blog labels are not part of a headline.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/api/normalizeNewsArticle.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?from\s+['"][^'"]+['"];?\n/gm, '')
  .replace(/^export /gm, '');
const ctx = {};
vm.runInNewContext(src + '\nthis.n = rwNormalizeNewsArticle;', ctx);

test('«Live:» and its translations are stripped; ordinary colons stay', () => {
  const ru = ctx.n({
    headline: 'Хроника событий: Израиль одобрил ввод сил',
    original_headline: 'Live: Israel to grant deployment',
  });
  assert.equal(ru.title, 'Израиль одобрил ввод сил');
  assert.equal(ru.live, true);
  const he = ctx.n({ headline: 'בשידור חי: ישראל אישרה', original_headline: 'LIVE - Israel approves' });
  assert.equal(he.title, 'ישראל אישרה');
  const plain = ctx.n({ headline: 'ЦАХАЛ: ударили по складу', original_headline: 'IDF: struck a depot' });
  assert.equal(plain.title, 'ЦАХАЛ: ударили по складу');
  assert.equal(plain.live, false);
});
