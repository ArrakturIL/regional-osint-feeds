// 28.11: a merge dropped one «}» in pages.e.css; with CSS nesting the browser
// then read every later rule as nested inside `.rw-official-stale` and they
// silently stopped matching in production. Every stylesheet and the emitted
// bundle must have balanced braces.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { assembleStyles, buildAppCss } from '../scripts/build-styles.mjs';

const depthProblem = css => {
  let d = 0;
  for (const ch of css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""')) {
    if (ch === '{') d += 1;
    else if (ch === '}' && --d < 0) return 'extra }';
  }
  return d ? d + ' unclosed {' : '';
};
const walk = dir =>
  readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.css') ? [p] : [];
  });

test('every source stylesheet has balanced braces', () => {
  for (const f of walk(new URL('../src', import.meta.url).pathname))
    assert.equal(depthProblem(readFileSync(f, 'utf8')), '', f);
});

test('the emitted bundle has balanced braces', () => {
  assert.equal(depthProblem(assembleStyles()), '');
  assert.equal(depthProblem(buildAppCss()), '', 'published app.css with the light theme');
});

// 29.12: a literal «\\n» left by a script swallowed the rule after it, and
// «font: 13px inherit» is invalid, so three controls fell back to the system font.
test('no stylesheet has a literal backslash-n or an invalid font shorthand with inherit', () => {
  for (const f of walk(new URL('../src', import.meta.url).pathname)) {
    const css = readFileSync(f, 'utf8');
    assert.doesNotMatch(css, /[};]\s*\\n|^\\n/m, f);
    assert.doesNotMatch(css, /font:\s*[^;}]+\sinherit/, f);
  }
});
