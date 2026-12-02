import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition } from '../dist/state.mjs';
import { renderGoalsView } from '../dist/projects-ui.mjs';
import { journeyModel } from '../dist/journey-core.mjs';

const now = '2026-12-02T10:00:00Z';
function apply(state, action) {
  const result = transition(state, action, now);
  assert.equal(result.ok, true, result.message);
  return result.state;
}
function fixture() {
  let state = apply(initialState(now), { type: 'journey-create-project', sphereId: 'growth', project: { id: 'goal-controls', title: 'Проверить понятность действий', doneCriteria: 'Действия соответствуют состоянию цели', status: 'active' } });
  state = apply(state, { type: 'add-task', id: 'step-controls', title: 'Записать наблюдение', skillId: 'attention', minutes: 10, xp: 10, kind: 'once', projectId: 'goal-controls' });
  return state;
}

test('active goal exposes a result action that its transition accepts', () => {
  const state = fixture();
  assert.match(renderGoalsView(state), /data-action="complete-project-step" data-task="step-controls"/);
  const result = transition(state, { type: 'complete-project-step', taskId: 'step-controls', outcome: 'completed', note: 'Наблюдение сохранено' }, now);
  assert.equal(result.ok, true, result.message);
});

test('completed step shows its saved status instead of an inert result button', () => {
  const state = apply(fixture(), { type: 'complete-project-step', taskId: 'step-controls', outcome: 'completed', note: 'Наблюдение сохранено' });
  const html = renderGoalsView(state);
  assert.doesNotMatch(html, /data-action="complete-project-step" data-task="step-controls"/);
  assert.match(html, /Шаг выполнен/);
  assert.match(html, /data-action="edit-journal"/);
});

for (const status of ['completed', 'archived']) {
  test(`${status} goal preserves its step but does not offer a rejected result action`, () => {
    let state = fixture();
    state = apply(state, { ...state.projects[0], type: 'save-project', status });
    const html = renderGoalsView(state, status);
    assert.match(html, /Записать наблюдение/);
    assert.doesNotMatch(html, /data-action="complete-project-step"/);
    assert.doesNotMatch(html, /data-action="edit-project-step"/);
    assert.match(html, /Верни её в работу/);
    assert.match(html, /data-action="edit-project"/);
    assert.equal(state.tasks.length, 1);
  });
}

test('goal cards and home use the same next step when a later step has a draft', () => {
  let state = fixture();
  state = apply(state, { type: 'add-task', id: 'step-draft', title: 'Вернуться к начатой записи', skillId: 'attention', minutes: 10, xp: 10, kind: 'once', projectId: 'goal-controls' });
  state = apply(state, { type: 'save-project-step-draft', taskId: 'step-draft', note: 'Результат уже начат', url: '', actualMinutes: '', closeMilestone: false });
  const model = journeyModel(state, now);
  assert.equal(model.nextTask.id, 'step-draft');
  assert.equal(journeyModel(state, now, { projectId: 'goal-controls' }).nextTask.id, model.nextTask.id);
  assert.match(renderGoalsView(state), /class="goal-card-next"><span>Ближайший шаг<\/span>Вернуться к начатой записи/);
});
