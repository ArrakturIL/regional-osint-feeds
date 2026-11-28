// 28.11 (owner, GPT audit variant Б): a story carries its timeline, confirmed,
// claimed and unknown parts to the page; Russian fields never reach Hebrew.
import test from 'node:test';
import assert from 'node:assert/strict';
import { storyDetails } from '../../backend/editor/src/localization/stories-reader.mjs';

const data = {
  title_ru: 'Удар',
  summary_ru: 'Текст',
  timeline: [
    { at: '2026-11-28T09:40+02:00', description: 'ЦАХАЛ сообщил об ударе по складу в Хан-Юнисе' },
    { at: '2026-11-28T11:05+02:00', description: 'Reuters подтвердил разрушение склада по снимкам' },
    { at: 'вчера', description: 'Без даты — не шаг' },
  ],
  confirmed: ['По данным ЦАХАЛ и Reuters, склад разрушен'],
  unconfirmed: [{ claim: 'ХАМАС: погибли мирные жители' }],
  unknowns: ['Сколько пострадавших', '', 'Кто владел складом'],
  last_material_change_at: '2026-11-28T11:05:00+02:00',
};

test('Russian page gets the structured parts; undated steps and empty lines are dropped', () => {
  const d = storyDetails(data, 'ru');
  assert.equal(d.timeline.length, 2);
  assert.deepEqual(d.confirmed, ['По данным ЦАХАЛ и Reuters, склад разрушен']);
  assert.deepEqual(d.unconfirmed, ['ХАМАС: погибли мирные жители']);
  assert.deepEqual(d.unknowns, ['Сколько пострадавших', 'Кто владел складом']);
  assert.equal(d.last_material_change_at, '2026-11-28T11:05:00+02:00');
});

test('an old story with one uncertainty string still shows it; Hebrew needs _he keys', () => {
  assert.deepEqual(storyDetails({ uncertainty: 'Число погибших не установлено' }, 'ru').unknowns, [
    'Число погибших не установлено',
  ]);
  const he = storyDetails(data, 'he');
  assert.equal(he.timeline.length + he.confirmed.length + he.unconfirmed.length + he.unknowns.length, 0);
  const heData = { ...data, confirmed_he: ['לפי צה״ל ורויטרס המחסן נהרס'] };
  assert.deepEqual(storyDetails(heData, 'he').confirmed, ['לפי צה״ל ורויטרס המחסן נהרס']);
  assert.equal(storyDetails({ last_material_change_at: 'soon' }, 'ru').last_material_change_at, null);
});
