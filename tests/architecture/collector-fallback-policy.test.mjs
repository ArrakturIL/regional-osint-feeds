import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const workflows = {
  adsb: 'adsb.yml',
  adsb_mil: 'adsb-mil.yml',
  analysts: 'analysts.yml',
  centcom: 'centcom-test.yml',
  copernicus: 'copernicus-analytics.yml',
  gdelt: 'gdelt.yml',
  marad: 'marad.yml',
  news_translation: 'news-open-source-translation.yml',
  satellite: 'satellite.yml',
  unosat: 'unosat-analyses.yml',
};

function gate(body, id) {
  const block = body.split(/^      - /m).find(step => new RegExp('^        id: ' + id + '$', 'm').test(step));
  assert.ok(block, 'missing step ' + id);
  const condition = block.match(/^        if:\s*(.+)$/m);
  assert.ok(condition, 'missing condition for ' + id);
  return condition[1].replace(/^\$\{\{\s*|\s*\}\}$/g, '');
}

function runs(
  condition,
  source,
  {
    direct = 'true',
    outcome = 'success',
    branch = 'refs/heads/main',
    event = 'schedule',
    stopped = false,
    selected = true,
  } = {},
) {
  const context = {
    github: { ref: branch, event_name: event },
    steps: {
      collect: { outcome },
      collect_legacy: { outcome },
      route: { outputs: { direct } },
      rollout: { outputs: { enabled: selected ? 'true' : 'false' } },
      gate: { outputs: { enabled: 'true' } },
    },
    vars: { REGIONAL_NEON_PRIMARY_SOURCES: source, REGIONAL_NEON_D1_SOURCES: source },
    always: () => true,
    success: () => !stopped && outcome === 'success',
    cancelled: () => stopped,
    contains: (haystack, needle) => String(haystack ?? '').includes(String(needle)),
    format: (template, ...values) =>
      String(template).replace(/\{(\d+)\}/g, (_all, i) => String(values[Number(i)] ?? '')),
  };
  // Actions implicitly applies success() to conditions without a status
  // function. Account for that before testing the workflow's actual gate.
  if (!/\b(?:success|failure|always|cancelled)\(/.test(condition) && !context.success()) return false;
  return Boolean(runInNewContext(condition, context, { timeout: 100 }));
}

for (const [source, path] of Object.entries(workflows)) {
  test(source + ': one live writer, no Git JSON publication, no preview writes', () => {
    const body = readFileSync(new URL('../../.github/workflows/' + path, import.meta.url), 'utf8');
    assert.doesNotMatch(body, /git (push|add|commit)|contents: write/);
    const route = gate(body, 'route');
    const direct = gate(body, 'direct_d1');
    const legacy = gate(body, 'neon_d1');
    const expected = (opts, a, b) => {
      const context = runs(route, source, opts) ? opts : { ...opts, direct: '' };
      assert.equal(runs(direct, source, context), a, 'direct: ' + JSON.stringify(opts));
      assert.equal(runs(legacy, source, context), b, 'legacy: ' + JSON.stringify(opts));
    };
    expected({}, true, false);
    expected({ direct: 'false' }, false, true);
    expected({ direct: '' }, false, false);
    for (const mode of ['true', 'false']) {
      for (const event of ['push', 'pull_request']) expected({ direct: mode, event }, false, false);
      expected({ direct: mode, event: 'workflow_dispatch', branch: 'refs/heads/gpt/test' }, false, false);
      expected({ direct: mode, outcome: 'failure' }, false, false);
      expected({ direct: mode, outcome: 'cancelled', stopped: true }, false, false);
    }
  });
}
