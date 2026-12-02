import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, earnedXp, validState, exportBackup, parseBackup } from '../dist/state.mjs';
import { projectAttemptView } from '../dist/attempt-core.mjs';

const now = new Date('2026-11-30T12:00:00Z');
function apply(state, action) { const result = transition(state, action, now); assert.equal(result.ok, true, result.message); return result.state; }
function fixture() {
  let state = initialState(now);
  state = apply(state, { type: 'save-project', id: 'goal', title: 'Проверить идею', doneCriteria: 'Записаны выводы разговора' });
  return apply(state, { type: 'add-task', id: 'step', title: 'Подготовить вопросы', skillId: 'craft', minutes: 15, xp: 10, kind: 'once', projectId: 'goal', doneCriteria: 'Три вопроса записаны' });
}
const attempt = (outcome, id = outcome) => ({ type: 'save-project-attempt', id, taskId: 'step', outcome, help: 'ai', executionMode: 'assisted', note: outcome === 'completed' ? 'Записаны три вопроса' : '' });

for (const outcome of ['partial', 'unsuccessful', 'deferred']) test(`${outcome}: наблюдение без completion и награды`, () => {
  const state = apply(fixture(), attempt(outcome));
  assert.equal(earnedXp(state), 0);
  assert.equal(state.completions.length, 0);
  assert.equal(state.journal.length, 1);
  assert.equal(state.journal[0].completionKey, null);
  assert.equal(state.journal[0].attempt.outcome, outcome);
  assert.equal(state.journal[0].help, 'ai');
  assert.equal(state.journal[0].attempt.executionMode, 'assisted');
  assert.equal(validState(state), true);
});

test('повтор сохранения одного ID обновляет запись без дубля', () => {
  let state = apply(fixture(), attempt('partial', 'one'));
  state = apply(state, { ...attempt('partial', 'one'), note: 'Пока записан один вопрос' });
  assert.equal(state.journal.length, 1);
  assert.equal(earnedXp(state), 0);
  assert.equal(transition(state, attempt('completed', 'one'), now).ok, false);
});

test('частичная попытка, затем завершение: история и однократная награда', () => {
  let state = apply(fixture(), attempt('partial'));
  state = apply(state, attempt('completed'));
  assert.equal(state.journal.length, 2);
  assert.equal(state.completions.length, 1);
  assert.equal(earnedXp(state), 10);
  assert.equal(state.journal.find(entry => entry.id === 'completed').attempt.doneCriteria, 'Три вопроса записаны');
  const repeated = transition(state, attempt('completed'), now);
  assert.equal(earnedXp(repeated.state), 10);
  assert.equal(repeated.state.completions.length, 1);
});

test('снимок критерия и null навык не меняются от позднего изменения задачи', () => {
  let state = apply(fixture(), attempt('partial'));
  state = apply(state, { type: 'update-task', taskId: 'step', title: 'Другие вопросы', skillId: 'craft', minutes: 20, xp: 10, doneCriteria: 'Теперь пять вопросов' });
  state.character.trainingTasks.step = 'logic';
  const view = projectAttemptView(state, state.journal[0]);
  assert.equal(view.doneCriteria, 'Три вопроса записаны');
  assert.equal(view.skillId, null);
});

test('редактирование журнала сохраняет связи, исход и критерий', () => {
  let state = apply(fixture(), attempt('partial'));
  const entry = state.journal[0];
  state = apply(state, { ...entry, type: 'save-journal', note: 'Добавлен второй вопрос', executionMode: 'own', help: 'none' });
  assert.equal(state.journal[0].attempt.outcome, 'partial');
  assert.equal(state.journal[0].attempt.executionMode, 'own');
  assert.equal(state.journal[0].attempt.doneCriteria, 'Три вопроса записаны');
  assert.equal(earnedXp(state), 0);
});

test('одни метаданные сохраняются в черновике и копии', () => {
  let state = apply(fixture(), { type: 'save-project-step-draft', taskId: 'step', note: '', url: '', actualMinutes: '', closeMilestone: false, attemptId: 'draft', outcome: 'partial', help: 'ai', executionMode: 'assisted' });
  assert.equal(state.projectStepDrafts.step.outcome, 'partial');
  const restored = parseBackup(exportBackup(state));
  assert.equal(restored.ok, true, restored.message);
  assert.deepEqual(restored.state.projectStepDrafts, state.projectStepDrafts);
  state = apply(state, { ...attempt('partial', 'draft'), note: 'Первые наброски' });
  assert.equal(state.projectStepDrafts.step, undefined);
});

test('undo и повтор используют прежний критерий без лишнего XP', () => {
  let state = apply(fixture(), attempt('completed'));
  state = apply(state, { type: 'undo', taskId: 'step' });
  assert.equal(projectAttemptView(state, state.journal[0]).cancelled, true);
  assert.equal(earnedXp(state), 0);
  state = apply(state, attempt('completed', 'retry'));
  assert.equal(state.journal.length, 1);
  assert.equal(projectAttemptView(state, state.journal[0]).completionActive, true);
  assert.equal(earnedXp(state), 10);
});

test('разбор частичной попытки не завершает шаг и не даёт XP', () => {
  let state = apply(fixture(), attempt('partial'));
  state = apply(state, { type: 'review-project-attempt', id: 'partial', reflection: { strength: 'Объяснение', helped: 'partly', continueIntent: 'adjust' }, nextStep: 'Изменить один вопрос' });
  assert.equal(state.journal[0].reflection.helped, 'partly');
  assert.equal(state.completions.length, 0);
  assert.equal(earnedXp(state), 0);
});

test('повтор completed с тем же ID обновляет запись после закрытия вехи без новой награды', () => {
  let state = fixture();
  state = apply(state, { type: 'save-project', id: 'goal', title: 'Проверить идею', doneCriteria: 'Записаны выводы разговора', milestones: [{ id: 'phase', title: 'Первый этап', criterion: 'Зафиксирован результат этапа' }] });
  state = apply(state, { type: 'update-task', taskId: 'step', title: 'Подготовить вопросы', skillId: 'craft', minutes: 15, xp: 10, projectId: 'goal', milestoneId: 'phase', kind: 'once' });
  state = apply(state, { ...attempt('completed', 'milestone-attempt'), closeMilestone: true });
  state = apply(state, { ...attempt('completed', 'milestone-attempt'), note: 'Уточнён результат завершённого этапа', actualMinutes: 7, closeMilestone: true });
  assert.equal(state.journal.length, 1);
  assert.equal(state.journal[0].note, 'Уточнён результат завершённого этапа');
  assert.equal(state.completions.length, 1);
  assert.equal(state.completions[0].actualMinutes, 7);
  assert.equal(state.journal[0].actualMinutes, 7);
  assert.equal(earnedXp(state), 10);
});

test('противоречивые ссылки attempt отклоняются импортом, историческая связь после переноса сохраняется', () => {
  let state = apply(fixture(), attempt('completed'));
  for (const patch of [{ taskId: 'another-task' }, { projectId: 'missing-project' }]) {
    const corrupt = structuredClone(state);
    Object.assign(corrupt.journal[0].attempt, patch);
    assert.equal(validState(corrupt), false);
    assert.equal(parseBackup(exportBackup(corrupt)).ok, false);
  }
  state = apply(state, { type: 'save-project', id: 'other-goal', title: 'Другая цель', doneCriteria: 'Другой сохранённый результат' });
  const wrongExisting = structuredClone(state);
  wrongExisting.journal[0].attempt.projectId = 'other-goal';
  assert.equal(validState(wrongExisting), false);
  state = apply(state, { type: 'undo', taskId: 'step' });
  state = apply(state, { type: 'update-task', taskId: 'step', title: 'Перенесённый будущий шаг', skillId: 'craft', minutes: 15, xp: 10, projectId: 'other-goal', kind: 'once' });
  assert.equal(validState(state), true);
  assert.equal(state.journal[0].attempt.projectId, 'goal');
  assert.equal(projectAttemptView(state, state.journal[0]).cancelled, true);
});
