import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, validState, loadProgress, parseBackup, exportBackup, totalXp, STORAGE_KEY } from '../dist/state.mjs';
import { assessmentInstrument } from '../dist/assessment-catalog.mjs';
import { assessmentResult } from '../dist/assessment-core.mjs';
import { characterModel, characterSummary } from '../dist/character-core.mjs';
import { lifeInterests } from '../dist/life-core.mjs';

const now = '2026-11-28T08:00:00Z';
const act = (state, action) => {
  const result = transition(state, action, now);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  return result.state;
};
function complete(state, instrumentId, runId, score = 3) {
  state = act(state, { type: 'assessment-start', instrumentId, runId });
  for (const item of assessmentInstrument(instrumentId).items) state = act(state, { type: 'assessment-answer', runId, itemId: item.id, value: item.reverse ? 6 - score : score });
  return act(state, { type: 'assessment-finish', runId });
}
const memory = raw => {
  const values = new Map([[STORAGE_KEY, raw]]);
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};

test('existing wheel/character save adds only an empty assessments branch without writing storage', () => {
  const old = structuredClone(initialState(now)); delete old.assessments;
  const raw = JSON.stringify(old), store = memory(raw), loaded = loadProgress(store, now);
  assert.equal(loaded.safeToSave, true);
  assert.equal(store.getItem(STORAGE_KEY), raw);
  const { assessments, ...previous } = loaded.state;
  assert.deepEqual(previous, old);
  assert.deepEqual(assessments.runs, []);
});

test('corrupt assessment state blocks fallback, import and overwrite', () => {
  for (const assessments of [null, {}, { ...initialState(now).assessments, active: { orvis: 'invented', 'mini-ipip': null, 'game-skills': null } }]) {
    const raw = JSON.stringify({ ...initialState(now), assessments }), store = memory(raw);
    assert.equal(loadProgress(store, now).safeToSave, false);
    assert.equal(store.getItem(STORAGE_KEY), raw);
    assert.equal(parseBackup(raw).ok, false);
  }
});

test('behavioral answers automatically calculate 24 skills and four attributes without rewriting manual ratings', () => {
  let state = act(initialState(now), { type: 'character-rate', skillId: 'conceptualization', value: 1, example: 'Прежняя ручная запись' });
  const manual = structuredClone(state.character), life = structuredClone(state.life);
  state = complete(state, 'game-skills', 'game-first', 4);
  const model = characterModel(state), summary = characterSummary(state);
  assert.equal(Object.keys(model.ratings).length, 24);
  assert.equal(model.ratings.conceptualization.value, 4);
  assert.equal(model.ratings.conceptualization.source, 'test');
  assert.ok(summary.attributes.every(attribute => attribute.score === 4 && attribute.known === 6));
  assert.deepEqual(state.character, manual);
  assert.deepEqual(state.life, life);
  assert.equal(totalXp(state), 0);
});

test('ORVIS automatically displays its eight original scales, keeping the old six manual interests untouched', () => {
  let state = act(initialState(now), { type: 'life-interest', interestId: 'creative', value: 1, note: 'Прежний интерес' });
  const oldLife = structuredClone(state.life), oldCharacter = structuredClone(state.character);
  state = complete(state, 'orvis', 'interests-first', 5);
  const profile = lifeInterests(state);
  assert.equal(profile.length, 8);
  assert.ok(profile.every(scale => scale.value === 5 && scale.source === 'ORVIS'));
  assert.deepEqual(state.life, oldLife);
  assert.deepEqual(state.character, oldCharacter);
  state = act(state, { type: 'assessment-use', instrumentId: 'orvis', runId: null });
  assert.equal(lifeInterests(state).length, 6);
  assert.equal(lifeInterests(state).find(interest => interest.id === 'creative').value, 1);
});

test('personality scores stay separate from intelligence, physical ratings and sphere satisfaction', () => {
  const before = initialState(now), summary = characterSummary(before);
  const state = complete(before, 'mini-ipip', 'traits-first', 5);
  assert.ok(assessmentResult(state, 'traits-first').scales.every(scale => scale.score === 5));
  assert.deepEqual(characterSummary(state), summary);
  assert.deepEqual(state.life, before.life);
  assert.deepEqual(state.character, before.character);
  assert.equal(totalXp(state), 0);
});

test('a retake draft leaves prior profile active until finish and deactivation recovers manual data', () => {
  let state = act(initialState(now), { type: 'character-rate', skillId: 'logic', value: 1, example: 'Ручная опора' });
  state = complete(state, 'game-skills', 'game-old', 4);
  state = act(state, { type: 'assessment-start', instrumentId: 'game-skills', runId: 'game-new' });
  state = act(state, { type: 'assessment-answer', runId: 'game-new', itemId: 'game-logic-p', value: 2 });
  assert.equal(characterModel(state).ratings.logic.value, 4);
  state = act(state, { type: 'assessment-answer', runId: 'game-new', itemId: 'game-logic-r', value: 4 });
  state = act(state, { type: 'assessment-finish', runId: 'game-new' });
  assert.equal(characterModel(state).ratings.logic.value, 2);
  assert.equal(assessmentResult(state, 'game-new').complete, false);
  assert.equal(assessmentResult(state, 'game-old').scales.find(scale => scale.id === 'logic').score, 4);
  state = act(state, { type: 'assessment-use', instrumentId: 'game-skills', runId: null });
  assert.equal(characterModel(state).ratings.logic.value, 1);
});

test('the existing backup protocol preserves all responses and prior project/profile state together', () => {
  let state = initialState(now);
  state = complete(state, 'mini-ipip', 'backup-traits', 3);
  state = act(state, { type: 'assessment-start', instrumentId: 'orvis', runId: 'backup-draft' });
  state = act(state, { type: 'assessment-answer', runId: 'backup-draft', itemId: 'orvis-01', value: null });
  const restored = parseBackup(exportBackup(state, now));
  assert.equal(restored.ok, true);
  assert.deepEqual(restored.state, state);
  const result = transition(state, { type: 'assessment-answer', runId: 'backup-traits', itemId: 'mini-ipip-01', value: 5 }, now);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
});
