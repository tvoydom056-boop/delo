import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, dayKey, totalXp } from '../dist/state.mjs';
import { journeyModel, journeyStrength } from '../dist/journey-core.mjs';
import { projectResultForm, projectStepForm, projectAttemptFields, renderProjects } from '../dist/projects-ui.mjs';
import { renderSimpleHome, journeyStepForm, journeyReflectionForm, renderReflection } from '../dist/simple-home-ui.mjs';
import { renderJournalView } from '../dist/profile-ui.mjs';
import { initialDiscoveryProfile } from '../dist/discovery-core.mjs';

const now = new Date().toISOString();
const later = new Date(Date.parse(now) + 60000).toISOString();
const taskId = 'first-step';
const projectId = 'real-work';
const criterion = 'Сохранены три вопроса для разговора';
function act(state, action, timestamp = now) {
  const result = transition(state, action, timestamp);
  assert.equal(result.ok, true, result.message);
  return result.state;
}
function fixture() {
  const state = act(initialState(now), { type: 'save-project', id: projectId, title: 'Проверить идею сервиса', why: '', doneCriteria: 'Записаны выводы двух разговоров' });
  return act(state, { type: 'add-task', id: taskId, title: 'Подготовить вопросы', skillId: 'communication', minutes: 15, xp: 10, kind: 'once', projectId, doneCriteria: criterion });
}
const saveAttempt = (state, outcome, extra = {}) => act(state, { type: 'save-project-attempt', id: `${outcome}-entry`, taskId, outcome, note: outcome === 'completed' ? 'Три вопроса готовы' : '', url: '', actualMinutes: null, help: 'unknown', executionMode: 'unknown', ...extra });
const selected = (html, name) => html.match(new RegExp(`<select name="${name}"[^>]*>([\\s\\S]*?)<\\/select>`))?.[1].match(/<option value="([^"]*)" selected>/)?.[1];

test('result form distinguishes an unanswered outcome and restores a metadata-only draft', () => {
  let state = fixture();
  const empty = projectResultForm(state, taskId, { simple: true, attemptId: 'new-attempt' });
  assert.equal(selected(empty, 'outcome'), '');
  assert.match(empty, /name="outcome" required/u);
  assert.match(empty, /name="attemptId" value="new-attempt"/u);
  assert.match(empty, /name="help"/u);
  assert.match(empty, /name="executionMode"/u);
  assert.match(empty, /name="obstacle"/u);
  assert.doesNotMatch(empty, /name="note" required/u);
  assert.doesNotMatch(empty, /Сохранить результат · 10 XP/u);
  state = act(state, { type: 'save-project-step-draft', taskId, attemptId: 'partial-entry', outcome: 'partial', help: 'ai', executionMode: 'assisted', note: '', url: '', actualMinutes: '', closeMilestone: false });
  const restored = projectResultForm(JSON.parse(JSON.stringify(state)), taskId, { attemptId: 'replacement-id' });
  assert.equal(selected(restored, 'outcome'), 'partial');
  assert.equal(selected(restored, 'help'), 'ai');
  assert.equal(selected(restored, 'executionMode'), 'assisted');
  assert.match(restored, /name="attemptId" value="partial-entry"/u);
});

for (const [outcome, label] of [['partial', 'Сделано частично'], ['unsuccessful', 'Попробовал, не получилось'], ['deferred', 'Отложено']]) {
  test(`${outcome} stays visible across home, projects, journal and review by journal id`, () => {
    const state = saveAttempt(fixture(), outcome, { help: 'ai', executionMode: 'delegated', actualMinutes: 0 });
    const entry = state.journal.find(item => item.id === `${outcome}-entry`);
    assert.equal(totalXp(state), 0);
    assert.equal(journeyModel(state, now).pendingResult.journal.id, entry.id);
    const home = renderSimpleHome(state);
    const projects = renderProjects(state);
    const journal = renderJournalView(state, { journalDay: dayKey(now) }, renderReflection);
    for (const html of [home, projects, journal]) {
      assert.ok(html.includes(label), label);
      assert.match(html, new RegExp(`data-entry="${entry.id}"`, 'u'));
    }
    assert.equal((home.match(/class="button sh-primary"/gu) || []).length, 1);
    const review = journeyReflectionForm(state, null, { entryId: entry.id });
    assert.match(review, new RegExp(`name="journalId" value="${entry.id}"`, 'u'));
    assert.match(review, /name="completionKey" value=""/u);
    assert.match(review, /Подготовить вопросы/u);
    assert.match(review, /Сохранены три вопроса/u);
    const resumed = renderSimpleHome(state, { reviewLater: entry.id });
    assert.match(resumed, /Записать результат/u);
    assert.match(resumed, /Основную работу сделал помощник/u);
    assert.doesNotMatch(resumed, /Действие сделано/u);
  });
}

test('criterion editing changes the next step form while history keeps its saved criterion', () => {
  let state = saveAttempt(fixture(), 'partial', { help: 'references', executionMode: 'own' });
  const task = state.tasks.find(item => item.id === taskId);
  state = act(state, { type: 'update-task', taskId, title: task.title, skillId: task.skillId, minutes: task.minutes, xp: task.xp, doneCriteria: 'Есть один открытый вопрос' }, later);
  assert.match(projectStepForm(state, taskId), /Есть один открытый вопрос/u);
  assert.match(journeyStepForm(state, taskId), /Есть один открытый вопрос/u);
  const journal = renderJournalView(state, { journalDay: dayKey(now) });
  assert.ok(journal.includes(criterion));
  assert.doesNotMatch(journal, /Есть один открытый вопрос/u);
  const metadata = projectAttemptFields(state.journal[0]);
  assert.ok(metadata.includes(criterion));
  assert.equal(selected(metadata, 'executionMode'), 'own');
  assert.doesNotMatch(metadata, /<select name="outcome"/u);
});

test('undo marks a recorded completion as cancelled on every result surface', () => {
  let state = saveAttempt(fixture(), 'completed', { help: 'person', executionMode: 'assisted' });
  state = act(state, { type: 'undo', taskId }, later);
  const model = journeyModel(state, later);
  assert.equal(model.latestResult.cancelled, true);
  assert.equal(model.pendingResult, null);
  for (const html of [renderSimpleHome(state), renderProjects(state), renderJournalView(state, { journalDay: dayKey(now) })]) {
    assert.match(html, /Завершение отменено/u);
  }
  assert.match(renderSimpleHome(state), /Записать результат/u);
});

test('a repeated completion explains the former criterion after the current step is edited', () => {
  let state = saveAttempt(fixture(), 'completed');
  state = act(state, { type: 'undo', taskId }, later);
  const task = state.tasks.find(item => item.id === taskId);
  state = act(state, { type: 'update-task', taskId, title: task.title, skillId: task.skillId, minutes: task.minutes, xp: task.xp, doneCriteria: 'Есть один открытый вопрос' }, later);
  const form = projectResultForm(state, taskId);
  assert.match(form, /Повторная отметка выполнения сохранит критерий прежнего результата/u);
  assert.ok(form.includes(criterion));
  assert.match(form, /Есть один открытый вопрос/u);
  assert.match(form, /class="project-repeat-criterion" data-attempt-completed-only hidden/u);
});

test('legacy completion keeps its review key and does not acquire a present-day step criterion', () => {
  let state = act(fixture(), { type: 'complete-project-step', taskId, note: 'Готовы три вопроса' });
  state = structuredClone(state);
  delete state.journal[0].attempt;
  const model = journeyModel(state, now);
  assert.equal(model.latestResult.key, `${dayKey(now)}:${taskId}`);
  assert.equal(model.latestResult.executionMode, 'unknown');
  assert.equal(model.latestResult.doneCriteria, '');
  const review = journeyReflectionForm(state, model.latestResult.key);
  assert.match(review, /name="journalId" value=""/u);
  assert.doesNotMatch(review, /Критерий: Сохранены три вопроса/u);
});

test('chosen profile support takes priority over an automatically selected high rating', () => {
  const state = fixture();
  state.discoveryProfile = { ...initialDiscoveryProfile(), status: 'ready', strength: { name: 'Умею внимательно слушать', skillId: null, sourceId: null, updatedAt: now } };
  state.character.ratings.logic = { value: 6, source: 'manual', origin: 'self' };
  assert.equal(journeyStrength(state, null, null).name, 'Умею внимательно слушать');
});

test('a project with several steps presents one primary record action', () => {
  let state = fixture();
  for (const id of ['second-step', 'third-step']) state = act(state, { type: 'add-task', id, title: `Следующий шаг ${id}`, skillId: 'communication', minutes: 10, xp: 10, kind: 'once', projectId });
  assert.equal((renderProjects(state).match(/class="button" data-action="complete-project-step"/gu) || []).length, 1);
});

test('the selected goal exposes the existing AI dialog as a secondary home action', () => {
  const html = renderSimpleHome(fixture());
  assert.match(html, /class="text-button sh-link" data-action="open-assistant"[^>]*>Подготовить запрос для своего ИИ<\/button>/u);
  assert.equal((html.match(/class="button sh-primary"/gu) || []).length, 1);
});
