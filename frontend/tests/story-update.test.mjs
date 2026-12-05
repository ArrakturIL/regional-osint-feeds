import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

// 05.12 (owner): GPT updated the Riyadh and Lebanon dossiers, but the cards
// looked the same as days before — the update must be visible.
const src = readFileSync(new URL('../src/utils/dossierMeta.js', import.meta.url), 'utf8')
  .replace(/^import .*$/gm, '')
  .replace(/^export /gm, '');
const ctx = { Intl, ruPlural: () => '' };
vm.runInNewContext(src + '\nthis.storyUpdate = storyUpdate;', ctx);

const lebanon = {
  event_date: '2026-12-01',
  last_material_change_at: '2026-12-04',
  timeline: [
    {
      at: '2026-12-01T18:35:34+02:00',
      description: 'Правительство Ливана передало дело о взрывчатке в Судебный совет.',
    },
    {
      at: '2026-12-04',
      description: 'Сторонники «Хезболлы» перекрыли дороги по всему Ливану; пострадали военные.',
    },
  ],
};

test('a story changed after its event day shows when and the newest step', () => {
  const u = ctx.storyUpdate(lebanon, false);
  assert.match(u.label, /^Обновлено 4 дек/);
  assert.match(u.text, /^Сторонники «Хезболлы»/);
});

test('no line when nothing changed after the event day', () => {
  assert.equal(
    ctx.storyUpdate({ ...lebanon, last_material_change_at: '2026-12-01T19:00:00+02:00' }, false),
    null,
  );
  assert.equal(ctx.storyUpdate({ event_date: '2026-12-01' }, false), null);
});

test('Hebrew page never shows a Russian timeline step', () => {
  const u = ctx.storyUpdate(lebanon, true);
  assert.match(u.label, /^עודכן/);
  assert.equal(u.text, '');
});
