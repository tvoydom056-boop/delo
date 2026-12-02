import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, validState, transition, loadProgress, exportBackup, parseBackup, totalXp, STORAGE_KEY } from '../dist/state.mjs';
import { lifeGoal } from '../dist/life-core.mjs';

const now = '2026-11-28T08:00:00Z';
const act = (state, action) => {
  const result = transition(state, action, now);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  return result.state;
};
const goal = { id: 'startup-idea', title: 'Проверить одну идею', why: 'Хочется попробовать собственный замысел', doneCriteria: 'Описана проблема и три варианта решения', status: 'active' };
const memory = raw => {
  const values = new Map([[STORAGE_KEY, raw]]);
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};

test('an existing character profile acquires an empty wheel without changing or writing previous data', () => {
  const old = structuredClone(initialState(now));
  delete old.life;
  const raw = JSON.stringify(old), store = memory(raw);
  const loaded = loadProgress(store, now);
  assert.equal(loaded.safeToSave, true);
  assert.equal(store.getItem(STORAGE_KEY), raw);
  const { life, ...previous } = loaded.state;
  assert.deepEqual(previous, old);
  assert.equal(life.version, 1);
  assert.ok(Object.values(life.areas).every(area => area.score === null));
  assert.ok(Object.values(life.interests).every(interest => interest.value === null));
});

test('older v2 without either optional branch still loads while corrupt life blocks overwrite', () => {
  const old = structuredClone(initialState(now));
  delete old.life; delete old.character;
  assert.equal(validState(old), true);
  assert.equal(loadProgress(memory(JSON.stringify(old)), now).state.character.version, 1);
  for (const life of [null, {}, { ...initialState(now).life, version: 2 }]) {
    const raw = JSON.stringify({ ...initialState(now), life }), store = memory(raw);
    assert.equal(loadProgress(store, now).safeToSave, false);
    assert.equal(store.getItem(STORAGE_KEY), raw);
    assert.equal(parseBackup(raw).ok, false);
  }
});

test('wheel ratings, interests and snapshots do not become character scores, health measurements or XP', () => {
  let state = initialState(now);
  const character = structuredClone(state.character), questionnaire = structuredClone(state.questionnaire);
  state = act(state, { type: 'life-rate', sphereId: 'health', score: 0, target: 7, importance: 5, note: 'Субъективная оценка ситуации', intent: 'Выбрать подходящий следующий шаг', mode: 'support' });
  state = act(state, { type: 'life-interest', interestId: 'creative', value: 5, note: 'Нравится придумывать продукты' });
  state = act(state, { type: 'life-snapshot', id: 'first-wheel' });
  assert.equal(state.life.areas.health.score, 0);
  assert.equal(state.life.areas.work.score, null);
  assert.deepEqual(state.character, character);
  assert.deepEqual(state.questionnaire, questionnaire);
  assert.equal(totalXp(state), 0);
  assert.deepEqual(state.completions, []);
});

test('a new sphere goal is atomic and records a single revision', () => {
  const initial = initialState(now);
  const bad = transition(initial, { type: 'life-create-goal', sphereId: 'invented', project: goal }, now);
  assert.equal(bad.ok, false);
  assert.equal(bad.state, initial);
  const state = act(initial, { type: 'life-create-goal', sphereId: 'work', project: goal });
  assert.equal(state.life.projectAreas[goal.id], 'work');
  assert.equal(state.revision, initial.revision + 1);
  assert.equal(state.projects.length, 1);
  assert.equal(totalXp(state), 0);
});

test('period focus survives creating and editing a different supporting goal', () => {
  let state = act(initialState(now), { type: 'life-create-goal', sphereId: 'work', project: goal });
  state = act(state, { type: 'life-focus', sphereId: 'work', projectId: goal.id, reviewOn: '2026-12-12' });
  const focus = structuredClone(state.life.focus);
  state = act(state, { type: 'save-project', ...goal, id: 'walk-plan', title: 'Моя спокойная прогулка' });
  assert.equal(state.selectedProjectId, 'walk-plan');
  assert.deepEqual(state.life.focus, focus);
  state = act(state, { type: 'save-project', ...goal, title: 'Уточнённая первая идея' });
  assert.equal(state.life.projectAreas[goal.id], 'work');
  assert.equal(lifeGoal(state, 'work', now).project.title, 'Уточнённая первая идея');
});

test('the sphere uses existing project results and undo without extra XP or duplicate journal records', () => {
  let state = act(initialState(now), { type: 'life-create-goal', sphereId: 'work', project: goal });
  state = act(state, { type: 'add-task', id: 'idea-step', title: 'Описать проблему одной страницы', projectId: goal.id, skillId: 'craft', minutes: 15, xp: 15, kind: 'once' });
  assert.equal(lifeGoal(state, 'work', now).nextTask.id, 'idea-step');
  state = act(state, { type: 'complete-project-step', taskId: 'idea-step', note: 'Есть проблема пользователя и три решения', actualMinutes: 12 });
  const summary = lifeGoal(state, 'work', now);
  assert.equal(summary.completedCount, 1);
  assert.equal(summary.nextTask, null);
  assert.equal(summary.latestResult.journal.note, 'Есть проблема пользователя и три решения');
  assert.equal(totalXp(state), 15);
  assert.equal(state.journal.length, 1);
  state = act(state, { type: 'undo', taskId: 'idea-step', day: state.completions[0].day });
  assert.equal(lifeGoal(state, 'work', now).completedCount, 0);
  assert.equal(totalXp(state), 0);
  assert.equal(state.journal.length, 1);
});

test('snapshots preserve original labels and every life field survives the existing backup protocol', () => {
  let state = act(initialState(now), { type: 'life-rate', sphereId: 'hobbies', name: 'Творчество', score: 4, target: 8 });
  state = act(state, { type: 'life-snapshot', id: 'before-rename' });
  state = act(state, { type: 'life-rate', sphereId: 'hobbies', name: 'Мои интересы', score: 6 });
  assert.equal(state.life.snapshots[0].areas.find(area => area.id === 'hobbies').name, 'Творчество');
  const restored = parseBackup(exportBackup(state, now));
  assert.equal(restored.ok, true);
  assert.deepEqual(restored.state, state);
});
