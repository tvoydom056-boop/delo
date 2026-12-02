import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, validState, upgradeState, currentProjectMilestone, projectStepAvailable, tasksForDay, totalXp, exportBackup, parseBackup, saveProgress, loadProgress, STORAGE_KEY } from '../dist/state.mjs';

const now = '2026-11-29T08:00:00Z';
const tomorrow = '2026-11-30T08:00:00Z';
const project = { type: 'save-project', id: 'test-game', title: 'Проверить игру с другом', why: 'Проверить свою идею', doneCriteria: 'Записаны наблюдения и принято решение', status: 'active' };
const milestones = [
  { id: 'invite', title: 'Договориться о пробе', criterion: 'Друг согласился на пятнадцать минут' },
  { id: 'observe', title: 'Понаблюдать за пробой', criterion: 'Записан первый шаг и затруднения' },
  { id: 'follow-up', title: 'Узнать, что было дальше', criterion: 'Записано действие на следующий день' },
];
const step = { type: 'add-task', id: 'invite-task', title: 'Написать другу', skillId: 'communication', minutes: 15, xp: 10, kind: 'once', projectId: project.id, milestoneId: 'invite' };
const draft = { type: 'save-project-step-draft', taskId: step.id, note: '  Есть черновик приглашения\n', url: '', actualMinutes: '0', closeMilestone: true };
function act(state, action, time = now) {
  const result = transition(state, action, time);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  return result.state;
}
function started() { return act(act(initialState(now), { ...project, strengths: ['Разработка идей', 'Работа с обратной связью'], milestones }), step); }
function finish(state, changes = {}, time = now) { return act(state, { type: 'complete-project-step', taskId: step.id, note: 'Друг согласился на пробу', actualMinutes: 7, closeMilestone: true, ...changes }, time); }
function memoryStorage(raw) {
  const memory = new Map(raw === undefined ? [] : [[STORAGE_KEY, raw]]);
  return { memory, getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
}

test('old projects gain optional features without changing their answers, results or XP', () => {
  let state = act(initialState(now), project);
  state = act(state, { ...step, milestoneId: null });
  state = finish(state, { closeMilestone: false });
  const before = structuredClone(state);
  delete before.projectStepDrafts;
  const upgraded = upgradeState(before);
  assert.deepEqual(upgraded.projects, before.projects);
  assert.deepEqual(upgraded.completions, before.completions);
  assert.deepEqual(upgraded.journal, before.journal);
  assert.deepEqual(upgraded.questionnaire, before.questionnaire);
  assert.deepEqual(upgraded.projectStepDrafts, {});
  assert.equal(totalXp(upgraded), 10);
  const extended = act(upgraded, { ...project, strengths: ['Разработка идей'], milestones });
  assert.deepEqual(extended.completions, before.completions);
  assert.equal(extended.tasks.find(task => task.id === step.id).milestoneId, null);
});

test('project edits and lifecycle calls preserve omitted strengths and milestones', () => {
  const state = started();
  const archived = act(state, { ...project, status: 'archived' });
  assert.deepEqual(archived.projects[0].strengths, state.projects[0].strengths);
  assert.deepEqual(archived.projects[0].milestones, state.projects[0].milestones);
  const active = act(archived, { ...project, strengths: ['Прототипирование'] });
  assert.deepEqual(active.projects[0].milestones, state.projects[0].milestones);
  assert.deepEqual(active.projects[0].strengths, ['Прототипирование']);
  assert.equal(totalXp(active), 0);
});

test('future milestone steps stay pending until the preceding result closes its milestone', () => {
  let state = act(started(), { ...step, id: 'observe-task', milestoneId: 'observe', title: 'Посмотреть, как друг выбирает шаг' });
  assert.equal(currentProjectMilestone(state, project.id).id, 'invite');
  assert.equal(projectStepAvailable(state, state.tasks.find(task => task.id === 'observe-task')), false);
  assert.equal(tasksForDay(state, now).some(task => task.id === 'observe-task'), false);
  assert.equal(transition(state, { type: 'complete-project-step', taskId: 'observe-task', note: 'Попытка пропустить первую веху', closeMilestone: true }, now).state, state);
  state = finish(state);
  assert.equal(currentProjectMilestone(state, project.id).id, 'observe');
  assert.equal(tasksForDay(state, now).some(task => task.id === 'observe-task'), true);
  assert.equal(tasksForDay(state, now).some(task => task.id === step.id), true);
  assert.equal(tasksForDay(state, tomorrow).some(task => task.id === step.id), false);
  assert.equal(state.projects[0].milestones[0].completionKey, `${state.completions[0].day}:${step.id}`);
  assert.equal(state.completions[0].milestoneId, 'invite');
  assert.equal(state.projects[0].milestones[0].result, 'Друг согласился на пробу');
});

test('a saved step can leave a milestone open and a later step closes it exactly once', () => {
  let state = finish(started(), { closeMilestone: false });
  assert.equal(currentProjectMilestone(state, project.id).id, 'invite');
  state = act(state, { ...step, id: 'invite-again', title: 'Уточнить время пробы' });
  state = finish(state, { taskId: 'invite-again', note: 'Выбрано точное время' });
  assert.equal(currentProjectMilestone(state, project.id).id, 'observe');
  assert.equal(totalXp(state), 20);
  assert.equal(transition(state, { type: 'complete-project-step', taskId: 'invite-again', note: 'Повтор', closeMilestone: true }, now).state, state);
  assert.equal(totalXp(state), 20);
});

test('undo and redo keep milestone order, result history and rewards consistent', () => {
  let state = act(started(), { ...step, id: 'observe-task', milestoneId: 'observe', title: 'Записать наблюдения' });
  state = finish(state);
  state = finish(state, { taskId: 'observe-task', note: 'Друг выбрал первый шаг' });
  assert.equal(transition(state, { type: 'undo', taskId: step.id }, now).state, state);
  state = act(state, { type: 'undo', taskId: 'observe-task' });
  state = act(state, { type: 'undo', taskId: step.id });
  assert.equal(currentProjectMilestone(state, project.id).id, 'invite');
  assert.equal(state.projects[0].milestones[0].result, '');
  assert.equal(totalXp(state), 0);
  assert.equal(state.journal.length, 2);
  state = finish(state);
  assert.equal(totalXp(state), 10);
  assert.equal(state.journal.length, 2);
});

test('editing goals cannot remove referenced milestones or rewrite completed history', () => {
  const state = started();
  for (const changes of [{ milestones: milestones.slice(1) }, { milestones: [...milestones, milestones[0]] }, { milestones: [{ ...milestones[0], completedAt: now, result: 'Поддельное выполнение', completionKey: `2026-11-29:${step.id}` }] }]) {
    assert.equal(transition(state, { ...project, ...changes }, now).state, state);
  }
  const completed = finish(state);
  assert.equal(transition(completed, { ...project, milestones: [{ ...milestones[0], title: 'Переписать старую цель' }, ...milestones.slice(1)] }, now).state, completed);
  assert.equal(transition(completed, { ...project, milestones: [milestones[1], milestones[0], milestones[2]] }, now).state, completed);
  const edited = act(completed, { ...project, milestones: [milestones[0], { ...milestones[1], title: 'Понаблюдать за выбором шага' }, milestones[2]] });
  assert.deepEqual(edited.projects[0].milestones[0], completed.projects[0].milestones[0]);
});

test('drafts preserve unfinished raw fields independently and survive save, load and backup', () => {
  let state = act(started(), { ...step, id: 'another-invite', title: 'Набросать второе приглашение' });
  state = act(state, draft);
  state = act(state, { ...draft, taskId: 'another-invite', note: 'Другой текст', url: 'https://example.' });
  assert.equal(state.projectStepDrafts[step.id].note, draft.note);
  assert.equal(state.projectStepDrafts[step.id].actualMinutes, '0');
  assert.equal(state.projectStepDrafts['another-invite'].url, 'https://example.');
  assert.equal(totalXp(state), 0);
  const storage = memoryStorage();
  assert.equal(saveProgress(storage, state).ok, true);
  assert.deepEqual(loadProgress(storage, now).state, state);
  assert.deepEqual(parseBackup(exportBackup(state, now)).state, state);
  assert.equal(state.completions.length, 0);
  assert.equal(state.journal.length, 0);
});

test('invalid result submission keeps the draft and successful completion clears only its own draft', () => {
  let state = act(started(), { ...step, id: 'another-invite', title: 'Набросать второе приглашение' });
  state = act(state, { ...draft, url: 'javascript:' });
  state = act(state, { ...draft, taskId: 'another-invite', note: 'Второй черновик', closeMilestone: false });
  assert.equal(transition(state, { type: 'complete-project-step', taskId: step.id, note: draft.note, url: 'javascript:', closeMilestone: true }, now).state, state);
  state = finish(state);
  assert.equal(Object.hasOwn(state.projectStepDrafts, step.id), false);
  assert.equal(state.projectStepDrafts['another-invite'].note, 'Второй черновик');
  assert.equal(totalXp(state), 10);
});

test('draft deletion, step removal and archive restoration retain consistent ownership', () => {
  let state = act(started(), draft);
  const archive = act(state, { ...project, status: 'archived' });
  assert.deepEqual(archive.projectStepDrafts, state.projectStepDrafts);
  assert.equal(transition(archive, draft, now).state, archive);
  state = act(archive, project);
  assert.equal(transition(state, { ...step, type: 'update-task', taskId: step.id, milestoneId: 'observe' }, now).state, state);
  state = act(state, { type: 'clear-project-step-draft', taskId: step.id });
  state = act(state, { ...step, type: 'update-task', taskId: step.id, milestoneId: 'observe' });
  assert.equal(state.tasks.find(task => task.id === step.id).milestoneId, 'observe');
  state = act(state, { ...step, type: 'update-task', taskId: step.id, milestoneId: 'invite' });
  state = act(state, draft);
  state = act(state, { type: 'remove-task', taskId: step.id });
  assert.equal(Object.hasOwn(state.projectStepDrafts, step.id), false);
});

test('a draft from a closed milestone remains editable and removable without completing it', () => {
  let state = act(started(), { ...step, id: 'extra-invite', title: 'Подготовить запасное приглашение' });
  state = act(state, { ...draft, taskId: 'extra-invite', note: 'Старый черновик' });
  state = finish(state);
  assert.equal(projectStepAvailable(state, state.tasks.find(task => task.id === 'extra-invite')), false);
  state = act(state, { ...draft, taskId: 'extra-invite', note: 'Дополненный черновик закрытой вехи' });
  assert.equal(state.projectStepDrafts['extra-invite'].note, 'Дополненный черновик закрытой вехи');
  assert.equal(transition(state, { type: 'complete-project-step', taskId: 'extra-invite', note: 'Не перепрыгивать вехи', closeMilestone: true }, now).state, state);
  state = act(state, { type: 'clear-project-step-draft', taskId: 'extra-invite' });
  state = act(state, { ...step, type: 'update-task', taskId: 'extra-invite', milestoneId: 'observe' });
  assert.equal(projectStepAvailable(state, state.tasks.find(task => task.id === 'extra-invite')), true);
  assert.equal(totalXp(state), 10);
});

test('draft and milestone corruption rejects imports without overwriting the original save', () => {
  const state = act(started(), draft);
  const variants = [
    { projectStepDrafts: { missing: state.projectStepDrafts[step.id] } },
    { projectStepDrafts: { [step.id]: { ...state.projectStepDrafts[step.id], actualMinutes: 2 } } },
    { projects: [{ ...state.projects[0], strengths: ['Повтор', 'Повтор'] }] },
    { tasks: state.tasks.map(task => task.id === step.id ? { ...task, milestoneId: 'missing' } : task) },
  ];
  for (const changes of variants) {
    const bad = { ...state, ...changes }, raw = JSON.stringify(bad), storage = memoryStorage(raw);
    assert.equal(validState(bad), false);
    assert.equal(loadProgress(storage, now).safeToSave, false);
    assert.equal(storage.memory.get(STORAGE_KEY), raw);
    assert.equal(parseBackup(raw).ok, false);
  }
  for (const changes of [{ note: 1 }, { closeMilestone: 'yes' }, { actualMinutes: 3 }, { note: 'a'.repeat(3001) }]) {
    assert.equal(transition(state, { ...draft, ...changes }, now).state, state);
  }
});

test('a daily step keeps milestone snapshots when moved after its previous completion', () => {
  let state = act(act(initialState(now), { ...project, milestones }), { ...step, kind: 'daily' });
  state = finish(state, { closeMilestone: false });
  const previous = structuredClone(state.completions[0]);
  state = act(state, { ...project, id: 'next-project', title: 'Следующая идея' }, tomorrow);
  state = act(state, { ...step, type: 'update-task', taskId: step.id, kind: 'daily', projectId: 'next-project', milestoneId: null }, tomorrow);
  assert.deepEqual(state.completions[0], previous);
  assert.equal(state.completions[0].milestoneId, 'invite');
  assert.equal(state.tasks.find(task => task.id === step.id).projectId, 'next-project');
});
