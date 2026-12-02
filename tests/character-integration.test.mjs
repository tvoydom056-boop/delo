import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, validState, upgradeState, totalXp, loadProgress, saveProgress, exportBackup, parseBackup, STORAGE_KEY, V2_STORAGE_KEY } from '../dist/state.mjs';
import { characterProgress } from '../dist/character-core.mjs';

const now = '2026-11-28T08:00:00Z';
const act = (state, action) => {
  const result = transition(state, action, now);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  return result.state;
};
const memory = entries => {
  const values = new Map(entries);
  return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};
const practice = { type: 'character-add-practice', id: 'creative-practice', skillId: 'conceptualization', title: 'Набросать три решения одного экрана', minutes: 15, projectId: null };

test('v2plus without character loads with the full existing profile intact and no storage write', () => {
  const old = structuredClone(initialState(now));
  delete old.character;
  old.goal = 'Сохранённая личная цель';
  const raw = JSON.stringify(old), store = memory([[STORAGE_KEY, raw]]);
  const loaded = loadProgress(store, now);
  assert.equal(loaded.safeToSave, true);
  assert.equal(store.getItem(STORAGE_KEY), raw);
  const { character, ...previous } = loaded.state;
  assert.deepEqual(previous, old);
  assert.equal(character.version, 1);
  assert.deepEqual(character.ratings, {});
});

test('old v2 fallback preserves its original key while extending only the active profile', () => {
  const old = structuredClone(initialState(now));
  delete old.character;
  const raw = JSON.stringify(old), store = memory([[V2_STORAGE_KEY, raw]]);
  const loaded = loadProgress(store, now);
  assert.equal(loaded.safeToSave, true);
  assert.equal(store.getItem(V2_STORAGE_KEY), raw);
  assert.equal(loaded.state.character.version, 1);
});

test('corrupt character is rejected without silently repairing or overwriting the original save', () => {
  const broken = { ...initialState(now), character: null };
  assert.equal(validState(broken), false);
  assert.equal(upgradeState(broken).character, null);
  const raw = JSON.stringify(broken), store = memory([[STORAGE_KEY, raw]]);
  assert.equal(loadProgress(store, now).safeToSave, false);
  assert.equal(store.getItem(STORAGE_KEY), raw);
  assert.equal(parseBackup(raw).ok, false);
});

test('self-assessment and identity survive backup without changing existing answers or XP', () => {
  let state = initialState(now);
  const original = structuredClone(state);
  state = act(state, { type: 'character-rate', skillId: 'conceptualization', value: 4, example: 'Придумал три разных сценария интерфейса' });
  state = act(state, { type: 'character-profile', archetype: 'Создатель', signatureSkill: 'conceptualization', focusSkill: 'inland-empire' });
  assert.equal(totalXp(state), 0);
  assert.deepEqual(state.questionnaire, original.questionnaire);
  assert.deepEqual(state.legacyBase, original.legacyBase);
  const parsed = parseBackup(exportBackup(state, now));
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.state, state);
});

test('a skill practice is created atomically as an existing task and gains progress from real completions', () => {
  let state = act(initialState(now), practice);
  assert.equal(state.character.trainingTasks[practice.id], 'conceptualization');
  assert.equal(characterProgress(state, 'conceptualization').count, 0);
  const task = state.tasks.find(task => task.id === practice.id);
  assert.equal(task.skillId, 'craft');
  const blank = transition(state, { type: 'complete', taskId: practice.id }, now);
  assert.equal(blank.ok, false);
  assert.equal(blank.state, state);
  state = act(state, { type: 'complete', taskId: practice.id, note: 'Три наброска готовы и сравнимы', actualMinutes: 12 });
  const key = `${state.completions[0].day}:${practice.id}`;
  assert.equal(characterProgress(state, 'conceptualization').count, 1);
  assert.equal(totalXp(state), task.xp);
  state = act(state, { type: 'character-link-result', skillId: 'conceptualization', completionKey: key });
  assert.equal(characterProgress(state, 'conceptualization').count, 1);
  assert.equal(totalXp(state), task.xp);
  state = act(state, { type: 'undo', taskId: practice.id, day: state.completions[0].day });
  assert.equal(characterProgress(state, 'conceptualization').count, 0);
  assert.equal(totalXp(state), 0);
});

test('invalid practice or inactive project creates neither a task nor a skill link', () => {
  const state = initialState(now);
  for (const changes of [{ skillId: 'invented' }, { minutes: 0 }, { title: 'x' }, { projectId: 'missing' }]) {
    const result = transition(state, { ...practice, ...changes }, now);
    assert.equal(result.ok, false);
    assert.equal(result.state, state);
  }
});

test('profile updates and raw external test results never award a skill or general XP', () => {
  let state = initialState(now);
  state = act(state, { type: 'character-test', id: 'my-result', title: 'Мой внешний опросник', date: '2026-11-27', result: 'Исходный результат: выраженный интерес к созданию', url: '', skillIds: ['conceptualization'] });
  assert.equal(state.character.assessments.length, 1);
  assert.deepEqual(state.character.ratings, {});
  assert.equal(characterProgress(state, 'conceptualization').count, 0);
  assert.equal(totalXp(state), 0);
  const store = memory([]);
  assert.equal(saveProgress(store, state).ok, true);
  assert.deepEqual(loadProgress(store, now).state, state);
});
