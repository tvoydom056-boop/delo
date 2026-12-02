import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, earnedXp, skillXp, validState, isCompleted, currentProjectMilestone, projectStepAvailable, exportBackup, parseBackup, loadProgress, STORAGE_KEY, dayKey } from '../dist/state.mjs';
import { characterProgress } from '../dist/character-core.mjs';
import { projectAttemptView } from '../dist/attempt-core.mjs';
import { projectResultForm } from '../dist/projects-ui.mjs';
import { dayModel, taskVersionForDay, taskScheduled, periodSummary } from '../dist/daily-core.mjs';

const now = '2026-11-30T12:00:00Z';
const next = '2026-12-01T12:00:00Z';
const later = '2026-12-02T12:00:00Z';
const day = '2026-11-30';
const habit = { type: 'habit-save', id: 'read', title: 'Читать двадцать минут', doneCriteria: 'Прочитана глава и записана одна мысль', minutes: 20, minimum: { title: 'Прочитать одну страницу', doneCriteria: 'Прочитана одна страница', minutes: 1 }, weekdays: [1, 2, 3, 4, 5, 6, 7], time: '21:00' };

function act(state, action, at = now) {
  const result = transition(state, action, at);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true, 'accepted state is valid');
  return result.state;
}
const startedHabit = () => act(initialState(now), habit);
const mark = (status, changes = {}) => ({ type: 'daily-mark', taskId: habit.id, day, status, ...changes });
const task = state => state.tasks.find(item => item.id === habit.id);
const reward = state => state.completions.find(item => item.taskId === habit.id && item.day === day);

function project() {
  let state = act(initialState(now), { type: 'save-project', id: 'idea', title: 'Проверить идею', doneCriteria: 'Принято решение по результатам разговора', milestones: [
    { id: 'questions', title: 'Подготовить разговор', criterion: 'Записаны три проверяемых вопроса' },
    { id: 'conversation', title: 'Провести разговор', criterion: 'Записаны ответы собеседника' },
  ] });
  state = act(state, { type: 'add-task', id: 'questions-task', title: 'Подготовить три вопроса', doneCriteria: 'Записаны три проверяемых вопроса', skillId: 'craft', minutes: 25, xp: 20, kind: 'once', projectId: 'idea', milestoneId: 'questions' });
  state = act(state, { type: 'task-minimum', taskId: 'questions-task', minimum: { title: 'Набросать один вопрос', doneCriteria: 'Записан один черновой вопрос', minutes: 3 } });
  return act(state, { type: 'character-link-task', taskId: 'questions-task', skillId: 'logic' });
}
const projectMark = (status, changes = {}) => ({ type: 'daily-mark', taskId: 'questions-task', day, status, mainTaskId: 'questions-task', ...changes });
const fullAttempt = (changes = {}) => ({ type: 'save-project-attempt', id: 'full-attempt', taskId: 'questions-task', outcome: 'completed', note: 'Записаны три вопроса и сверены с целью', closeMilestone: true, executionMode: 'own', help: 'none', mainTaskId: 'questions-task', ...changes });

test('habit setup and low-energy mode do not create a result or reward', () => {
  let state = startedHabit();
  assert.equal(task(state).purpose, 'habit');
  assert.equal(task(state).skillId, null);
  assert.equal(task(state).xp, 10);
  assert.deepEqual(state.dailyLoop.pinnedHabitIds, [habit.id]);
  state = act(state, { type: 'daily-set-mode', day, mode: 'minimum' });
  assert.equal(earnedXp(state), 0);
  assert.equal(state.completions.length, 0);
  assert.equal(state.journal.length, 0);
  assert.equal(dayModel(state, day).mode, 'minimum');
});

test('minimum then full is one occurrence and adds only the remaining five general XP', () => {
  let state = act(startedHabit(), mark('minimum', { mainTaskId: habit.id }));
  assert.equal(earnedXp(state), 5);
  assert.equal(reward(state).skillId, null);
  assert.equal(reward(state).variant, 'minimum');
  assert.equal(state.dailyLoop.plans[day].mainTaskId, habit.id);
  assert.equal(dayModel(state, day).mainStatus, 'minimum');
  state = act(state, mark('full', { mainTaskId: habit.id }));
  assert.equal(earnedXp(state), 10);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.length, 1);
  assert.equal(reward(state).variant, 'full');
  assert.equal(reward(state).plannedMinutes, 20);
  assert.equal(state.journal[0].completionKey, `${day}:${habit.id}`);
  assert.equal(skillXp(state, 'attention'), 0);
  assert.equal(skillXp(state, 'body'), 0);
  assert.equal(skillXp(state, 'communication'), 0);
  assert.equal(skillXp(state, 'craft'), 0);
});

test('repeating the same minimum/full command cannot add XP or another occurrence', () => {
  let state = act(startedHabit(), mark('minimum'));
  state = act(state, mark('minimum'));
  assert.equal(earnedXp(state), 5);
  state = act(state, mark('full'));
  state = act(state, mark('full'));
  assert.equal(earnedXp(state), 10);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.length, 1);
});

test('clear and repeat return exactly the occurrence reward without multiplying journal entries', () => {
  let state = act(startedHabit(), mark('full'));
  const originalId = state.journal[0].id;
  state = act(state, mark('unknown'));
  assert.equal(earnedXp(state), 0);
  assert.equal(dayModel(state, day).habits[0].status, 'unknown');
  state = act(state, mark('minimum'));
  assert.equal(earnedXp(state), 5);
  assert.equal(state.journal.length, 1);
  assert.equal(state.journal[0].id, originalId);
  state = act(state, mark('full'));
  assert.equal(earnedXp(state), 10);
  assert.equal(state.completions.length, 1);
});

test('explicit skip is distinct from missing data and owns no reward', () => {
  let state = startedHabit();
  assert.equal(dayModel(state, day).habits[0].status, 'unknown');
  state = act(state, mark('skipped', { mainTaskId: habit.id }));
  assert.equal(dayModel(state, day).mainStatus, 'skipped');
  assert.equal(dayModel(state, day).habits[0].status, 'skipped');
  assert.equal(earnedXp(state), 0);
  assert.deepEqual(state.dailyLoop.skips[day], [habit.id]);
  state = act(state, mark('skipped'));
  assert.deepEqual(state.dailyLoop.skips[day], [habit.id]);
  state = act(state, mark('minimum'));
  assert.equal(earnedXp(state), 5);
  assert.equal(state.dailyLoop.skips[day]?.includes(habit.id) || false, false);
});

test('one-tap habit cycle has0/10/5/0/0 XP and one shared occurrence', () => {
  let state = startedHabit();
  assert.equal(earnedXp(state), 0);
  state = act(state, mark('full', { actualMinutes: 12 }));
  assert.equal(earnedXp(state), 10);
  assert.equal(state.completions.length, 1);
  state = act(state, mark('minimum'));
  assert.equal(earnedXp(state), 5);
  assert.equal(state.completions.length, 1);
  assert.equal(reward(state).variant, 'minimum');
  assert.equal(reward(state).actualMinutes, 12);
  state = act(state, mark('minimum'));
  assert.equal(earnedXp(state), 5);
  state = act(state, mark('skipped'));
  assert.equal(earnedXp(state), 0);
  assert.equal(state.completions.length, 0);
  assert.equal(dayModel(state, day).habits[0].status, 'skipped');
  state = act(state, mark('unknown'));
  assert.equal(earnedXp(state), 0);
  assert.equal(dayModel(state, day).habits[0].status, 'unknown');
  assert.equal(state.journal.length, 1);
});

test('correcting full completion to an explicit skip removes its reward', () => {
  const state = act(act(startedHabit(), mark('full')), mark('skipped'));
  assert.equal(earnedXp(state), 0);
  assert.equal(state.completions.length, 0);
  assert.equal(dayModel(state, day).habits[0].status, 'skipped');
});

test('a project minimum keeps the full task and milestone open and does not increase a linked skill rank', () => {
  const state = act(project(), projectMark('minimum'));
  assert.equal(earnedXp(state), 5);
  assert.equal(isCompleted(state, 'questions-task', now), false);
  assert.equal(currentProjectMilestone(state, 'idea').id, 'questions');
  assert.equal(state.projects[0].milestones[0].completedAt, null);
  assert.equal(characterProgress(state, 'logic').count, 0);
  assert.equal(characterProgress(state, 'logic').rank, 1);
  const view = projectAttemptView(state, state.journal[0]);
  assert.equal(view.outcome, 'partial');
  assert.equal(view.minimumActive, true);
  assert.equal(view.completionActive, false);
  assert.equal(view.completionStatus, 'minimum');
  assert.equal(periodSummary(state, day, day).main.minimum, 1);
});

test('a project full result upgrades the minimum, closes only its criterion, and has one reward', () => {
  let state = act(project(), projectMark('minimum'));
  const oldJournalId = state.journal[0].id;
  const result = transition(state, fullAttempt(), now);
  assert.equal(result.ok, true, result.message);
  assert.match(result.message, /\+15 XP/u);
  state = result.state;
  assert.equal(validState(state), true);
  assert.equal(earnedXp(state), 20);
  assert.equal(state.completions.length, 1);
  assert.equal(state.completions[0].variant, 'full');
  assert.equal(state.completions[0].plannedMinutes, 25);
  assert.equal(state.journal.length, 1);
  assert.equal(state.journal[0].id, oldJournalId);
  assert.equal(state.journal[0].attempt.outcome, 'completed');
  assert.equal(state.journal[0].attempt.variant, 'full');
  assert.equal(state.journal[0].attempt.doneCriteria, 'Записаны три проверяемых вопроса');
  assert.equal(isCompleted(state, 'questions-task', next), true);
  assert.equal(currentProjectMilestone(state, 'idea').id, 'conversation');
  assert.equal(characterProgress(state, 'logic').count, 1);
  assert.equal(characterProgress(state, 'logic').rank, 1);
});

test('generic full project completion upgrades the minimum without leaving partial attempt metadata', () => {
  let state = act(project(), projectMark('minimum'));
  const journalId = state.journal[0].id;
  state = act(state, projectMark('full', { note: 'Сохранены три проверяемых вопроса', actualMinutes: 21 }));
  assert.equal(earnedXp(state), 20);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.length, 1);
  assert.equal(state.journal[0].id, journalId);
  assert.equal(state.journal[0].attempt.outcome, 'completed');
  assert.equal(state.journal[0].attempt.variant, 'full');
  assert.equal(state.journal[0].attempt.doneCriteria, 'Записаны три проверяемых вопроса');
  assert.equal(state.journal[0].attempt.skillId, 'logic');
  assert.equal(projectAttemptView(state, state.journal[0]).completionStatus, 'active');
  assert.equal(characterProgress(state, 'logic').count, 1);
});

test('a minimum result cannot be silently reused as evidence of full project completion', () => {
  const state = act(project(), projectMark('minimum'));
  const before = structuredClone(state);
  const result = transition(state, projectMark('full'), now);
  assert.equal(result.ok, false);
  assert.deepEqual(result.state, before);
  assert.equal(earnedXp(result.state), 5);
});

test('an arbitrary partial attempt still has no XP or completion', () => {
  const state = act(project(), { type: 'save-project-attempt', id: 'partial', taskId: 'questions-task', outcome: 'partial', note: 'Пока обдумывал тему разговора', help: 'none', executionMode: 'own' });
  assert.equal(earnedXp(state), 0);
  assert.equal(state.completions.length, 0);
  assert.equal(state.journal[0].completionKey, null);
  assert.equal(state.projects[0].milestones[0].completedAt, null);
});

test('minimum without a configured minimum rejects atomically', () => {
  const state = initialState(now);
  const result = transition(state, { type: 'daily-mark', taskId: 'project', day, status: 'minimum' }, now);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  assert.equal(earnedXp(state), 0);
});

test('minimum on separate days does not permanently close a once task', () => {
  let state = act(project(), projectMark('minimum'));
  state = act(state, projectMark('minimum', { day: '2026-12-01' }), next);
  assert.equal(earnedXp(state), 10);
  assert.equal(state.completions.length, 2);
  assert.equal(isCompleted(state, 'questions-task', next), false);
  assert.equal(characterProgress(state, 'logic').count, 0);
  state = act(state, fullAttempt(), next);
  assert.equal(earnedXp(state), 25);
  assert.equal(state.completions.length, 2);
  assert.equal(state.completions.filter(entry => entry.variant === 'full').length, 1);
});

test('once step cannot receive a second full reward on another day', () => {
  let state = act(project(), projectMark('minimum'));
  state = act(state, fullAttempt());
  const repeated = transition(state, projectMark('full', { day: '2026-12-01', note: 'Повторное описание того же результата' }), next);
  assert.equal(repeated.ok, false);
  assert.equal(earnedXp(repeated.state), 20);
  assert.equal(repeated.state.completions.length, 1);
});

test('project undo after a full upgrade reopens the milestone without reviving the minimum reward', () => {
  let state = act(act(project(), projectMark('minimum')), fullAttempt());
  state = act(state, projectMark('unknown'));
  assert.equal(earnedXp(state), 0);
  assert.equal(state.completions.length, 0);
  assert.equal(state.projects[0].milestones[0].completedAt, null);
  assert.equal(characterProgress(state, 'logic').count, 0);
  assert.equal(projectAttemptView(state, state.journal[0]).cancelled, true);
  state = act(state, projectMark('minimum'));
  assert.equal(earnedXp(state), 5);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.length, 1);
});

test('a completed minimum leaves the next milestone blocked', () => {
  let state = project();
  state = act(state, { type: 'add-task', id: 'next-task', title: 'Провести разговор', doneCriteria: 'Записаны ответы собеседника', skillId: 'communication', minutes: 15, xp: 10, kind: 'once', projectId: 'idea', milestoneId: 'conversation' });
  state = act(state, projectMark('minimum'));
  assert.equal(projectStepAvailable(state, state.tasks.find(item => item.id === 'next-task')), false);
  assert.equal(transition(state, { type: 'complete-project-step', taskId: 'next-task', note: 'Разговор состоялся' }, now).ok, false);
});

test('habit edits apply prospectively while completion and criteria snapshots remain unchanged', () => {
  let state = act(startedHabit(), mark('full', { actualMinutes: 17 }));
  const completion = structuredClone(reward(state)), journal = structuredClone(state.journal);
  state = act(state, { ...habit, title: 'Читать полчаса', doneCriteria: 'Прочитаны две главы', minutes: 30, minimum: { title: 'Прочитать две страницы', doneCriteria: 'Прочитаны две страницы', minutes: 3 }, weekdays: [2, 4], time: '20:00' }, next);
  assert.deepEqual(reward(state), completion);
  assert.deepEqual(state.journal, journal);
  const old = taskVersionForDay(task(state), day);
  assert.equal(old.title, habit.title);
  assert.equal(old.doneCriteria, habit.doneCriteria);
  assert.equal(old.minutes, 20);
  assert.equal(old.schedule.time, '21:00');
  assert.equal(taskScheduled(task(state), day), true);
  assert.equal(taskVersionForDay(task(state), '2026-12-01').title, 'Читать полчаса');
  assert.equal(taskScheduled(task(state), '2026-12-02'), false);
});

test('retrospective habit minimum uses the historical minimum and records when it was entered', () => {
  let state = startedHabit();
  state = act(state, { ...habit, title: 'Читать полчаса', minutes: 30, minimum: { title: 'Прочитать две страницы', doneCriteria: 'Прочитаны две страницы', minutes: 3 } }, next);
  state = act(state, mark('minimum', { actualMinutes: 2 }), later);
  const entry = reward(state);
  assert.equal(entry.day, day);
  assert.equal(entry.title, habit.title);
  assert.equal(entry.minimum.doneCriteria, habit.minimum.doneCriteria);
  assert.equal(entry.plannedMinutes, 1);
  assert.equal(entry.actualMinutes, 2);
  assert.equal(entry.recordedAt, later.replace('Z', '.000Z'));
  assert.equal(earnedXp(state), 5);
  const restored = parseBackup(exportBackup(state, later));
  assert.equal(restored.ok, true, restored.message);
  assert.deepEqual(restored.state, state);
});

for (const invalidDay of ['2026-11-29', '2026-12-01', '2026-13-40', 'not-a-day']) test(`habit mark rejects unavailable day ${invalidDay}`, () => {
  const state = startedHabit();
  const result = transition(state, mark('full', { day: invalidDay }), now);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  assert.equal(earnedXp(state), 0);
});

test('retrospective habit marking rejects an unscheduled historical weekday', () => {
  const state = act(initialState(now), { ...habit, weekdays: [2] });
  const result = transition(state, mark('minimum'), next);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
});

test('archiving a habit preserves old results and prior expected days', () => {
  let state = act(startedHabit(), mark('full'));
  const completion = structuredClone(reward(state));
  state = act(state, { type: 'habit-archive', taskId: habit.id }, next);
  assert.equal(task(state).archivedDay, '2026-12-01');
  assert.deepEqual(reward(state), completion);
  assert.equal(taskScheduled(task(state), day), true);
  assert.equal(taskScheduled(task(state), '2026-12-01'), false);
  assert.deepEqual(state.dailyLoop.pinnedHabitIds, []);
  assert.equal(earnedXp(state), 10);
  assert.equal(transition(state, mark('full', { day: '2026-12-01' }), next).ok, false);
  state = act(state, mark('unknown'), later);
  assert.equal(earnedXp(state), 0);
});

test('an archived habit cannot be reopened by editing and overwrite its historical break', () => {
  let state = act(startedHabit(), mark('full'));
  state = act(state, { type: 'habit-archive', taskId: habit.id }, next);
  const before = structuredClone(state);
  const reopened = transition(state, { ...habit, title: 'Вернуть старую привычку' }, later);
  assert.equal(reopened.ok, false);
  assert.deepEqual(reopened.state, before);
  assert.equal(taskScheduled(task(reopened.state), '2026-12-01'), false);
  const separate = act(state, { ...habit, id: 'read-again' }, later);
  assert.equal(separate.tasks.find(item => item.id === 'read-again').createdDay, '2026-12-02');
  assert.equal(task(separate).archivedDay, '2026-12-01');
  assert.equal(earnedXp(separate), 10);
});

test('rescheduling a once task retains the former scheduled day and does not create XP', () => {
  let state = project();
  state = act(state, { type: 'task-schedule', taskId: 'questions-task', day: '2026-12-01', time: '10:30' });
  state = act(state, { type: 'task-schedule', taskId: 'questions-task', day: '2026-12-03', time: '11:00' }, later);
  const current = state.tasks.find(item => item.id === 'questions-task');
  assert.equal(taskScheduled(current, '2026-12-01'), true);
  assert.equal(taskVersionForDay(current, '2026-12-01').schedule.time, '10:30');
  assert.equal(taskVersionForDay(current, '2026-12-02').schedule.day, '2026-12-03');
  assert.equal(earnedXp(state), 0);
});

test('choosing a once step as main also schedules it and clears only former future assignments', () => {
  let state = act(project(), { type: 'daily-set-plan', day, taskId: 'questions-task' });
  state = act(state, { type: 'daily-set-plan', day: '2026-12-02', taskId: 'questions-task' }, next);
  assert.equal(state.tasks.find(item => item.id === 'questions-task').schedule.day, '2026-12-02');
  assert.equal(state.dailyLoop.plans[day].mainTaskId, 'questions-task');
  state = act(state, { type: 'daily-set-plan', day: '2026-12-01', taskId: 'questions-task' }, next);
  assert.equal(state.tasks.find(item => item.id === 'questions-task').schedule.day, '2026-12-01');
  assert.equal(state.dailyLoop.plans['2026-12-02']?.mainTaskId || null, null);
  assert.equal(state.dailyLoop.plans[day].mainTaskId, 'questions-task');
  state = act(state, fullAttempt(), next);
  assert.equal(earnedXp(state), 20);
  assert.equal(state.completions[0].day, '2026-12-01');
  const repeatedPlan = transition(state, { type: 'daily-set-plan', day: '2026-12-02', taskId: 'questions-task' }, later);
  assert.equal(repeatedPlan.ok, false);
  assert.equal(earnedXp(repeatedPlan.state), 20);
});

test('moving an already recorded main minimum to a future day preserves today evidence', () => {
  let state = act(project(), projectMark('minimum'));
  const recorded = structuredClone(state.completions[0]);
  state = act(state, { type: 'daily-set-plan', day: '2026-12-02', taskId: 'questions-task' });
  assert.equal(state.tasks.find(item => item.id === 'questions-task').schedule.day, '2026-12-02');
  assert.equal(state.dailyLoop.plans[day].mainTaskId, 'questions-task');
  assert.equal(state.dailyLoop.plans['2026-12-02'].mainTaskId, 'questions-task');
  assert.equal(dayModel(state, day).mainStatus, 'minimum');
  assert.equal(periodSummary(state, day, day).main.minimum, 1);
  assert.deepEqual(state.completions[0], recorded);
  assert.equal(earnedXp(state), 5);
});

test('repeating archive later is a no-op and keeps the original archive date', () => {
  const archived = act(startedHabit(), { type: 'habit-archive', taskId: habit.id }, next);
  const result = transition(archived, { type: 'habit-archive', taskId: habit.id }, later);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.state, archived);
  assert.equal(task(result.state).archivedDay, '2026-12-01');
  assert.equal(taskScheduled(task(result.state), '2026-12-01'), false);
  assert.equal(earnedXp(result.state), 0);
});

test('a routine cannot contribute to a skill rank even if its ID was explicitly linked', () => {
  let state = startedHabit();
  const linked = transition(state, { type: 'character-link-task', taskId: habit.id, skillId: 'logic' }, now);
  if (linked.ok) state = linked.state;
  state = act(state, mark('full'));
  assert.equal(characterProgress(state, 'logic').count, 0);
  assert.equal(characterProgress(state, 'logic').rank, 1);
  assert.equal(characterProgress(state, 'logic').xp, 0);
});

test('week review atomically saves the next focus and never rewards a review', () => {
  let state = startedHabit();
  state = act(state, { type: 'daily-save-review', kind: 'week', period: '2026-11-23', note: 'Утром было легче начать', focus: 'Прочитать страницу перед телефоном', habitId: habit.id });
  assert.equal(state.dailyLoop.reviews['week:2026-11-23'].note, 'Утром было легче начать');
  assert.equal(state.dailyLoop.weeks['2026-11-30'].focus, 'Прочитать страницу перед телефоном');
  assert.equal(dayModel(state, day).focus.habitId, habit.id);
  assert.equal(earnedXp(state), 0);
  const restored = parseBackup(exportBackup(state, now));
  assert.equal(restored.ok, true, restored.message);
  assert.deepEqual(restored.state.dailyLoop, state.dailyLoop);
});

test('v2 migration preserves XP and canonical completion keys and its source object', () => {
  let state = act(initialState(now), { type: 'complete', taskId: 'project' });
  const old = structuredClone(state);
  old.version = 2;
  delete old.dailyLoop;
  for (const entry of [...old.tasks, ...old.completions]) { delete entry.purpose; delete entry.variant; }
  const raw = JSON.stringify({ format: 'lichnoe-delo', state: old });
  const before = structuredClone(old), originalXp = earnedXp(old);
  const restored = parseBackup(raw);
  assert.equal(restored.ok, true, restored.message);
  assert.equal(restored.state.version, 3);
  assert.equal(earnedXp(restored.state), originalXp);
  assert.equal(restored.state.completions[0].variant, 'full');
  assert.equal(`${restored.state.completions[0].day}:${restored.state.completions[0].taskId}`, `${day}:project`);
  assert.deepEqual(old, before);
  assert.deepEqual(parseBackup(exportBackup(restored.state, now)).state, restored.state);
  const memory = new Map([[STORAGE_KEY, JSON.stringify(old)]]);
  const loaded = loadProgress({ getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) }, now);
  assert.equal(loaded.safeToSave, true);
  assert.equal(loaded.state.version, 3);
  assert.equal(earnedXp(loaded.state), originalXp);
});

for (const corrupt of [
  state => { state.dailyLoop.plans[day] = { mainTaskId: 'missing', mode: 'normal' }; },
  state => { state.dailyLoop.pinnedHabitIds = ['missing']; },
  state => { state.dailyLoop.weeks[day] = { focus: 'Утренний фокус', habitId: 'missing' }; },
  state => { state.dailyLoop.skips[day] = [habit.id]; },
]) test('backup rejects dangling or conflicting daily references', () => {
  const state = act(startedHabit(), mark('full'));
  const broken = structuredClone(state);
  corrupt(broken);
  assert.equal(validState(broken), false);
  assert.equal(parseBackup(JSON.stringify({ format: 'lichnoe-delo', state: broken })).ok, false);
  assert.equal(earnedXp(state), 10);
});

test('import cannot turn a habit into a larger fixed reward', () => {
  const state = act(startedHabit(), mark('full'));
  const broken = structuredClone(state);
  broken.completions[0].xp = 15;
  assert.equal(validState(broken), false);
  assert.equal(parseBackup(JSON.stringify({ format: 'lichnoe-delo', state: broken })).ok, false);
});

test('import cannot raise a minimum reward or its habit full-upgrade ceiling', () => {
  const state = act(startedHabit(), mark('minimum'));
  const brokenReward = structuredClone(state);
  brokenReward.completions[0].xp = 10;
  assert.equal(validState(brokenReward), false);
  const brokenCeiling = structuredClone(state);
  brokenCeiling.completions[0].fullXp = 20;
  assert.equal(validState(brokenCeiling), false);
});

test('import rejects an unknown completion purpose for full and minimum rewards', () => {
  for (const status of ['full', 'minimum']) {
    const state = act(startedHabit(), mark(status));
    const broken = structuredClone(state);
    broken.completions[0].purpose = 'unrecognized-purpose';
    assert.equal(validState(broken), false);
    assert.equal(parseBackup(JSON.stringify({ format: 'lichnoe-delo', state: broken })).ok, false);
  }
});

test('old complete and new habit mark share the same occurrence and reward', () => {
  let state = act(startedHabit(), mark('minimum'));
  state = act(state, { type: 'complete', taskId: habit.id });
  assert.equal(earnedXp(state), 10);
  assert.equal(state.completions.length, 1);
  state = act(state, mark('full'));
  assert.equal(earnedXp(state), 10);
  assert.equal(state.completions.length, 1);
  state = act(state, mark('unknown'));
  state = act(state, { type: 'complete', taskId: habit.id });
  state = act(state, mark('full'));
  assert.equal(earnedXp(state), 10);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.length, 1);
});

test('a linked automatic diary result cannot create a second minimum/full reward', () => {
  const at = '2026-11-30T13:00:00Z';
  const sourceWorkId = `codex-work:${'a'.repeat(64)}`;
  const result = { format: 'lichnoe-delo.activity-result', version: 1, sourceRevision: 1, sourceWorkId, date: day, title: 'Вопросы для разговора подготовлены', actor: 'joint', status: 'eligible', reason: 'verified_artifact', completedAt: '2026-11-30T12:10:00Z', evidenceIds: [`codex:${'b'.repeat(32)}`], aliases: [`event:${'c'.repeat(64)}`, `artifact-version:${'d'.repeat(64)}`], proof: { kind: 'local-artifact', artifactIds: [`artifact:${'e'.repeat(64)}`], observedAt: '2026-11-30T12:11:00Z' } };
  let state = act(project(), projectMark('minimum'));
  state = act(state, { type: 'sync-activity-results', results: [result] }, at);
  assert.equal(earnedXp(state), 15);
  state = act(state, { type: 'link-activity-result', sourceWorkId, completionKey: `${day}:questions-task` }, at);
  assert.equal(earnedXp(state), 5);
  state = act(state, { type: 'sync-activity-results', results: [result] }, at);
  assert.equal(earnedXp(state), 5);
  state = act(state, fullAttempt(), at);
  assert.equal(earnedXp(state), 20);
  assert.equal(state.completions.length, 1);
  state = act(state, projectMark('unknown'), at);
  state = act(state, { type: 'sync-activity-results', results: [result] }, at);
  assert.equal(earnedXp(state), 0);
  assert.equal(state.activityAwards.length, 1);
});

test('a rejected fallback main reference does not leave a completion or XP behind', () => {
  const state = startedHabit();
  const result = transition(state, mark('minimum', { mainTaskId: 'missing' }), now);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  assert.equal(earnedXp(result.state), 0);
  assert.equal(result.state.journal.length, 0);
});

for (const changes of [{ note: 12 }, { url: 12 }, { actualMinutes: -1 }, { actualMinutes: 1.5 }, { actualMinutes: 1441 }]) test(`invalid minimum result rejects atomically: ${JSON.stringify(changes)}`, () => {
  const state = startedHabit();
  let result;
  assert.doesNotThrow(() => { result = transition(state, mark('minimum', changes), now); });
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  assert.equal(earnedXp(state), 0);
  assert.equal(state.completions.length, 0);
});

const moveProjectStep = { type: 'update-task', taskId: 'questions-task', title: 'Подготовить три вопроса', doneCriteria: 'Записаны три проверяемых вопроса', skillId: 'craft', minutes: 25, xp: 20, kind: 'once', projectId: 'other', milestoneId: null };
function projectWithMinimum() {
  return act(act(project(), { type: 'save-project', id: 'other', title: 'Проверить другую идею', doneCriteria: 'Проверена другая гипотеза' }), projectMark('minimum'));
}

test('moving an active minimum to another project rejects without reusing its occurrence', () => {
  const state = projectWithMinimum();
  const result = transition(state, moveProjectStep, now);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  assert.equal(earnedXp(result.state), 5);
  assert.equal(result.state.completions[0].projectId, 'idea');
  assert.equal(result.state.journal[0].attempt.projectId, 'idea');
});

test('undoing a minimum does not allow its retained journal identity to move to another project', () => {
  const state = act(projectWithMinimum(), projectMark('unknown'));
  assert.equal(earnedXp(state), 0);
  assert.equal(state.journal[0].attempt.variant, 'minimum');
  const result = transition(state, moveProjectStep, now);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  assert.equal(result.state.tasks.find(item => item.id === 'questions-task').projectId, 'idea');
});

test('a separate task for the new project can complete while the old minimum remains attributed', () => {
  let state = projectWithMinimum();
  state = act(state, { type: 'add-task', id: 'other-step', title: 'Подготовить другие вопросы', doneCriteria: 'Записаны вопросы другой гипотезы', skillId: 'craft', minutes: 25, xp: 20, kind: 'once', projectId: 'other' });
  state = act(state, { type: 'save-project-attempt', id: 'other-result', taskId: 'other-step', outcome: 'completed', note: 'Вопросы для другой гипотезы записаны' });
  assert.equal(earnedXp(state), 25);
  assert.equal(state.completions.length, 2);
  assert.equal(state.completions.find(item => item.taskId === 'questions-task').projectId, 'idea');
  assert.equal(state.completions.find(item => item.taskId === 'other-step').projectId, 'other');
});

test('same-project template edits preserve the minimum full criterion in the form and completed result', () => {
  const at = new Date().toISOString(), today = dayKey(at);
  let state = initialState(at);
  state = act(state, { type: 'save-project', id: 'criteria', title: 'Проверить критерий', doneCriteria: 'Подготовлен наблюдаемый результат' }, at);
  state = act(state, { type: 'add-task', id: 'criteria-step', title: 'Подготовить три вопроса', doneCriteria: 'Прежний критерий: записаны три вопроса', skillId: 'craft', minutes: 25, xp: 20, kind: 'once', projectId: 'criteria' }, at);
  state = act(state, { type: 'task-minimum', taskId: 'criteria-step', minimum: { title: 'Набросать один вопрос', doneCriteria: 'Записан один черновой вопрос', minutes: 2 } }, at);
  state = act(state, { type: 'daily-mark', taskId: 'criteria-step', day: today, status: 'minimum' }, at);
  state = act(state, { type: 'update-task', taskId: 'criteria-step', title: 'Подготовить пять вопросов', doneCriteria: 'Новый критерий: записаны пять вопросов', skillId: 'craft', minutes: 25, xp: 20, kind: 'once', projectId: 'criteria' }, at);
  assert.equal(state.tasks.find(item => item.id === 'criteria-step').doneCriteria, 'Новый критерий: записаны пять вопросов');
  const form = projectResultForm(state, 'criteria-step');
  assert.match(form, /Прежний критерий: записаны три вопроса/u);
  assert.doesNotMatch(form, /Новый критерий: записаны пять вопросов/u);
  assert.match(form, /Подготовить три вопроса/u);
  state = act(state, { type: 'save-project-attempt', id: 'criteria-full', taskId: 'criteria-step', outcome: 'completed', note: 'Три вопроса записаны и проверены' }, at);
  assert.equal(earnedXp(state), 20);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.length, 1);
  assert.equal(state.completions[0].doneCriteria, 'Прежний критерий: записаны три вопроса');
  assert.equal(state.journal[0].attempt.doneCriteria, 'Прежний критерий: записаны три вопроса');
});

test('an explicitly unknown full criterion remains unknown after minimum and same-day template edit', () => {
  const at = new Date().toISOString(), today = dayKey(at);
  let state = initialState(at);
  state = act(state, { type: 'save-project', id: 'legacy-criteria', title: 'Проверить прежнюю цель', doneCriteria: 'Сохранён наблюдаемый результат' }, at);
  state = act(state, { type: 'add-task', id: 'legacy-criteria-step', title: 'Прежний шаг без критерия', doneCriteria: '', skillId: 'craft', minutes: 25, xp: 20, kind: 'once', projectId: 'legacy-criteria' }, at);
  state = act(state, { type: 'task-minimum', taskId: 'legacy-criteria-step', minimum: { title: 'Набросать один вопрос', doneCriteria: 'Записан один черновой вопрос', minutes: 2 } }, at);
  state = act(state, { type: 'daily-mark', taskId: 'legacy-criteria-step', day: today, status: 'minimum' }, at);
  state = act(state, { type: 'update-task', taskId: 'legacy-criteria-step', title: 'Прежний шаг без критерия', doneCriteria: 'Новый критерий: записаны три вопроса', skillId: 'craft', minutes: 25, xp: 20, kind: 'once', projectId: 'legacy-criteria' }, at);
  assert.doesNotMatch(projectResultForm(state, 'legacy-criteria-step'), /Новый критерий: записаны три вопроса/u);
  state = act(state, { type: 'save-project-attempt', id: 'legacy-criteria-full', taskId: 'legacy-criteria-step', outcome: 'completed', note: 'Результат сохранён по начатому варианту' }, at);
  assert.equal(earnedXp(state), 20);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.length, 1);
  assert.equal(state.completions[0].doneCriteria, '');
  assert.equal(state.journal[0].attempt.doneCriteria, '');
  assert.doesNotMatch(projectResultForm(state, 'legacy-criteria-step'), /Новый критерий: записаны три вопроса/u);
});
