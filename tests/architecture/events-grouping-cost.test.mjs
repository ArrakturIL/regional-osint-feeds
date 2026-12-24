// 24.12: the Editor tick ran out of CPU (Workers Free) and 10–15% of ticks were
// killed. Most of it was event grouping: every pair of articles re-ran the same
// text rules on both texts. Each text must be read once, not once per pair.
import test from 'node:test';
import assert from 'node:assert/strict';
import { group } from '../../backend/editor/src/news/events.mjs';

const START = Date.UTC(2026, 11, 23, 0);
const PLACES = ['Gaza', 'Lebanon', 'Syria', 'Yemen', 'Iraq'];
const rows = count =>
  Array.from({ length: count }, (_, i) => ({
    id: 'a' + i,
    source: i % 2 ? 'BBC Middle East' : 'Jerusalem Post / Israel',
    headline: `Iran missiles ${PLACES[i % 5]} alpha${i} beta${i} gamma${i} delta${i}`,
    summary: `Report number${i} on the deployment.`,
    url: 'https://example.com/' + i,
    published_ms: START + i * 20 * 60000,
  }));
function ruleRuns(count) {
  const input = rows(count);
  const original = RegExp.prototype.test;
  let runs = 0;
  RegExp.prototype.test = function (text) {
    runs++;
    return original.call(this, text);
  };
  try {
    group(input);
  } finally {
    RegExp.prototype.test = original;
  }
  return runs;
}

test('text rules run per article, not per pair of articles', () => {
  const small = ruleRuns(60),
    large = ruleRuns(240);
  assert.ok(large / small < 6, `4x articles cost ${(large / small).toFixed(1)}x rule runs`);
});
