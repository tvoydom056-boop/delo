import test from 'node:test';
import assert from 'node:assert/strict';
import { withLegacyPractices } from './helpers/legacy-practices.mjs';
import { initialState, transition, upgradeState, validState, projectList, projectTasks, tasksForDay, isCompleted, totalXp, periodStats, dayKey, loadProgress, saveProgress, exportBackup, parseBackup, importProgress, STORAGE_KEY, V2_STORAGE_KEY, BACKUP_KEY } from '../dist/state.mjs';

const now = '2026-11-28T08:00:00Z';
const tomorrow = '2026-11-29T08:00:00Z';
const later = '2026-11-30T08:00:00Z';
const project = { type: 'save-project', id: 'my-project', title: 'Собрать свой сайт', why: 'Проверить личную идею', doneCriteria: 'Есть один работающий пользовательский сценарий', status: 'active' };
const step = { type: 'add-task', id: 'my-step', title: 'Собрать первый экран', skillId: 'craft', minutes: 25, xp: 20, kind: 'once', projectId: project.id };
function act(state, action, time = now) {
  const result = transition(state, action, time);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  return result.state;
}
function started(kind = 'once') { return act(act(initialState(now), project), { ...step, kind }); }
function finish(state, changes = {}, time = now) { return act(state, { type: 'complete-project-step', taskId: step.id, note: 'Экран собран и проверен', actualMinutes: 18, ...changes }, time); }
function storage(entries = []) {
  const memory = new Map(entries), writes = [];
  return { memory, writes, getItem: key => memory.get(key) ?? null, setItem: (key, value) => { writes.push([key, value]); memory.set(key, value); } };
}
function oldV2(state = initialState(now)) {
  const old = structuredClone(state);
  for (const key of ['projects', 'selectedProjectId', 'profileNotes', 'assistantReceipts', 'revision']) delete old[key];
  for (const item of [...old.tasks, ...old.completions]) { delete item.kind; delete item.projectId; }
  return old;
}

test('a personal project has an explicit result, selection and lifecycle without rewarding setup', () => {
  let state = act(initialState(now), project);
  assert.equal(state.selectedProjectId, project.id);
  assert.equal(projectList(state, 'active').length, 1);
  assert.equal(totalXp(state), 0);
  state = act(state, step);
  assert.equal(projectTasks(state).length, 1);
  state = act(state, { ...project, status: 'archived' });
  assert.equal(tasksForDay(state, now).some(task => task.id === step.id), false);
  assert.equal(transition(state, { type: 'complete-project-step', taskId: step.id, note: 'Готов первый экран' }, now).state, state);
  assert.equal(transition(state, { type: 'select-project', projectId: 'missing' }, now).state, state);
  state = act(state, { ...project, status: 'active' }, tomorrow);
  assert.equal(state.projects[0].createdAt, new Date(now).toISOString());
  assert.equal(state.projects[0].updatedAt, new Date(tomorrow).toISOString());
  assert.equal(tasksForDay(state, tomorrow).some(task => task.id === step.id), true);
});

test('a once step with only a result URL stays completed tomorrow and never awards twice', () => {
  const state = finish(started(), { note: '', url: 'https://example.com/result' });
  assert.equal(totalXp(state), 20);
  assert.equal(state.completions[0].kind, 'once');
  assert.equal(state.completions[0].projectId, project.id);
  assert.equal(state.journal[0].url, 'https://example.com/result');
  assert.equal(state.journal[0].completionKey, `${dayKey(now)}:${step.id}`);
  assert.ok(state.journal[0].note.length >= 3);
  assert.equal(isCompleted(state, step.id, tomorrow), true);
  assert.equal(tasksForDay(state, tomorrow).some(task => task.id === step.id), false);
  assert.equal(transition(state, { type: 'complete-project-step', taskId: step.id, note: 'Новый результат' }, tomorrow).state, state);
  assert.equal(periodStats(state, { startDay: dayKey(now), endDay: dayKey(now) }).minutes, 18);
});

test('a newly created active project replaces a completed selection and stays selected when another project is edited', () => {
  let state = act(initialState(now), project);
  state = act(state, { ...project, status: 'completed' });
  state = act(state, { ...project, id: 'new-active', title: 'Следующее настоящее дело' });
  assert.equal(state.selectedProjectId, 'new-active');
  state = act(state, { ...project, status: 'active' });
  assert.equal(state.selectedProjectId, 'new-active');
  state = act(state, { ...project, id: 'third-active', title: 'Выбранное новое дело' });
  assert.equal(state.selectedProjectId, 'third-active');
  state = act(state, { ...project, id: 'third-active', title: 'Выбранное новое дело', status: 'archived' });
  state = act(state, project);
  assert.equal(state.selectedProjectId, project.id);
});

test('invalid project results reject the entire operation without XP, journal or revision changes', () => {
  const state = withLegacyPractices(started()), before = JSON.stringify(state);
  for (const changes of [{ note: '' }, { note: 'ab' }, { note: '', url: 'javascript:alert(1)' }, { note: 'Работа готова', actualMinutes: -1 }, { note: 'Работа готова', actualMinutes: 2.5 }, { note: 'Работа готова', day: dayKey(tomorrow) }]) {
    const result = transition(state, { type: 'complete-project-step', taskId: step.id, ...changes }, now);
    assert.equal(result.ok, false);
    assert.equal(result.state, state);
    assert.equal(JSON.stringify(state), before);
  }
  assert.equal(transition(state, { type: 'complete', taskId: step.id }, now).state, state);
  assert.equal(transition(state, { type: 'complete-project-step', taskId: 'walk', note: 'Прошёл маршрут' }, now).state, state);
});

test('same-day undo retains the project result and redo reuses its journal entry', () => {
  let state = finish(started());
  const journalId = state.journal[0].id;
  state = act(state, { type: 'undo', taskId: step.id });
  assert.equal(totalXp(state), 0);
  assert.equal(isCompleted(state, step.id, tomorrow), false);
  assert.equal(state.journal.length, 1);
  assert.equal(periodStats(state, { startDay: dayKey(now), endDay: dayKey(now) }).minutes, 0);
  state = finish(state, { note: 'Доработал и перепроверил экран', actualMinutes: 22 });
  assert.equal(state.journal.length, 1);
  assert.equal(state.journal[0].id, journalId);
  assert.equal(state.journal[0].actualMinutes, 22);
  assert.equal(totalXp(state), 20);
  assert.equal(transition(state, { type: 'undo', taskId: step.id }, tomorrow).state, state);
});

test('daily project steps and legacy daily tasks still start a new occurrence tomorrow', () => {
  let state = finish(withLegacyPractices(started('daily')));
  assert.equal(isCompleted(state, step.id, tomorrow), false);
  assert.equal(tasksForDay(state, tomorrow).some(task => task.id === step.id), true);
  state = finish(state, { note: 'Следующая самостоятельная работа' }, tomorrow);
  state = act(state, { type: 'complete', taskId: 'walk' });
  state = act(state, { type: 'complete', taskId: 'walk' }, tomorrow);
  assert.equal(state.journal.length, 2);
  assert.equal(state.completions.length, 4);
  assert.equal(totalXp(state), 60);
});

test('editing a daily task changes future work while keeping its past project, XP and time snapshots', () => {
  let state = finish(started('daily'));
  const previous = structuredClone(state.completions[0]);
  state = act(state, { ...project, id: 'another-project', title: 'Новая работа' }, tomorrow);
  const update = { type: 'update-task', taskId: step.id, title: 'Объяснить собранный экран', skillId: 'communication', minutes: 10, xp: 10, kind: 'daily', projectId: 'another-project' };
  state = act(state, update, tomorrow);
  assert.deepEqual(state.completions[0], previous);
  state = finish(state, { note: 'Записал понятное объяснение', actualMinutes: 8 }, tomorrow);
  assert.equal(state.completions[1].projectId, 'another-project');
  assert.equal(state.completions[1].skillId, 'communication');
  assert.equal(state.completions[1].xp, 10);
  assert.equal(state.completions[1].plannedMinutes, 10);
  assert.equal(totalXp(state), 30);
  assert.equal(transition(state, { ...update, kind: 'once' }, later).state, state);
});

test('an unfinished once step is editable but a completed once step cannot rewrite its history', () => {
  let state = started();
  const update = { type: 'update-task', taskId: step.id, title: 'Собрать другой первый экран', skillId: 'craft', minutes: 30, xp: 15, kind: 'once', projectId: project.id };
  state = act(state, update);
  state = finish(state);
  assert.equal(transition(state, { ...update, title: 'Переписать историю' }, tomorrow).state, state);
  assert.equal(state.completions[0].title, update.title);
  assert.equal(state.completions[0].xp, 15);
});

test('project steps reject missing projects, chapter links, route links and invalid recurrence', () => {
  const state = act(initialState(now), project);
  assert.equal(transition(state, { ...project, status: null }, now).state, state);
  for (const changes of [{ projectId: 'missing' }, { chapterId: 'missing' }, { routeId: 'create' }, { kind: 'weekly' }, { kind: null }, { minutes: 0 }, { xp: 100 }]) {
    assert.equal(transition(state, { ...step, ...changes }, now).state, state);
  }
  const added = act(state, step);
  assert.equal(transition(added, { ...step, type: 'update-task', taskId: step.id, routeId: 'create' }, now).state, added);
  const broken = { ...added, tasks: added.tasks.map(task => task.id === step.id ? { ...task, projectId: 'missing' } : task) };
  assert.equal(validState(broken), false);
});

test('profile facts and hypotheses retain an existing answer or result as their source', () => {
  let state = act(started(), { type: 'save-answer', questionId: 'Q33', answer: { text: 'Мне помогает начать с одного маленького шага.' } });
  state = act(state, { type: 'save-profile-note', id: 'answer-note', text: 'Предпочитаю маленький первый шаг', kind: 'fact', source: { type: 'answer', id: 'Q33' } });
  state = finish(state);
  state = act(state, { type: 'save-profile-note', id: 'result-note', text: 'Возможно, мне помогает короткая сессия', kind: 'hypothesis', source: { type: 'journal', id: state.journal[0].id } });
  assert.equal(state.profileNotes.length, 2);
  assert.equal(totalXp(state), 20);
  for (const change of [{ kind: 'diagnosis' }, { source: { type: 'answer', id: 'Q01' } }, { source: { type: 'journal', id: 'missing' } }, { source: { type: 'model', id: 'opinion' } }]) {
    assert.equal(transition(state, { type: 'save-profile-note', id: 'bad', text: 'Неподтверждённое описание', kind: 'hypothesis', source: { type: 'answer', id: 'Q33' }, ...change }, now).state, state);
  }
  const changed = act(state, { type: 'save-profile-note', id: 'answer-note', text: 'Мне удобен конкретный первый шаг', kind: 'hypothesis', source: { type: 'answer', id: 'Q33' } }, tomorrow);
  assert.equal(changed.profileNotes.length, 2);
  assert.equal(changed.profileNotes[0].createdAt, new Date(now).toISOString());
});

test('assistant receipts reject repeats and invalid batches without partial receipt writes', () => {
  const state = act(started(), { type: 'record-assistant-items', ids: ['proposal-1:item-1'] });
  for (const ids of [[], ['proposal-1:item-1'], ['new', 'proposal-1:item-1'], ['new', 'new'], [''], [3]]) {
    assert.equal(transition(state, { type: 'record-assistant-items', ids }, now).state, state);
  }
  const accepted = act(state, { type: 'record-assistant-items', ids: ['proposal-1:item-2'] });
  assert.deepEqual(accepted.assistantReceipts, ['proposal-1:item-1', 'proposal-1:item-2']);
  assert.equal(totalXp(accepted), 0);
});

test('a valid original v2 migrates into a new namespace without writing its source or BAT keys', () => {
  const original = oldV2(act(act(withLegacyPractices(initialState(now)), { type: 'complete', taskId: 'walk' }), { type: 'save-answer', questionId: 'Q01', answer: { text: 'Работаю над личным проектом.' } }));
  const raw = JSON.stringify(original);
  const memory = storage([[V2_STORAGE_KEY, raw], ['batschool-local-v1', 'unchanged BAT'], ['lichnoe-delo.progress.v3', 'another game']]);
  const loaded = loadProgress(memory, tomorrow);
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.persistent, true);
  assert.equal(memory.memory.get(V2_STORAGE_KEY), raw);
  assert.equal(memory.memory.get('batschool-local-v1'), 'unchanged BAT');
  assert.equal(memory.memory.get('lichnoe-delo.progress.v3'), 'another game');
  assert.deepEqual(memory.writes.map(([key]) => key), [STORAGE_KEY]);
  assert.equal(loaded.state.revision, 0);
  assert.deepEqual(loaded.state.projects, []);
  assert.equal(loaded.state.completions[0].kind, 'daily');
  assert.equal(loaded.state.completions[0].projectId, null);
  assert.deepEqual(loaded.state.questionnaire, original.questionnaire);
  assert.equal(totalXp(loaded.state), 10);
  assert.deepEqual(loadProgress(memory, later).state, loaded.state);
  assert.equal(memory.writes.length, 1);
});

test('corrupt expanded state never falls back and a failed migration keeps its source recoverable', () => {
  const raw = JSON.stringify(oldV2());
  for (const broken of ['{broken', JSON.stringify({ ...initialState(now), projects: null }), JSON.stringify({ ...initialState(now), revision: -1 })]) {
    const memory = storage([[V2_STORAGE_KEY, raw], [STORAGE_KEY, broken]]);
    const loaded = loadProgress(memory, now);
    assert.equal(loaded.safeToSave, false);
    assert.equal(memory.memory.get(STORAGE_KEY), broken);
    assert.equal(memory.memory.get(V2_STORAGE_KEY), raw);
    assert.equal(memory.writes.length, 0);
  }
  const memory = storage([[V2_STORAGE_KEY, raw]]), write = memory.setItem;
  memory.setItem = () => { throw new Error('quota'); };
  const loaded = loadProgress(memory, now);
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.persistent, false);
  assert.equal(loaded.safeToSave, true);
  assert.equal(memory.memory.get(V2_STORAGE_KEY), raw);
  memory.setItem = write;
  assert.equal(saveProgress(memory, loaded.state).ok, true);
  assert.equal(memory.memory.get(V2_STORAGE_KEY), raw);
});

test('one backup round trip preserves projects, results, profile notes, receipts and selection together', () => {
  let state = finish(started());
  state = act(state, { type: 'save-profile-note', id: 'learned', text: 'Удалось завершить конкретный шаг', kind: 'fact', source: { type: 'journal', id: state.journal[0].id } });
  state = act(state, { type: 'record-assistant-items', ids: ['proposal:item'] });
  const exported = exportBackup(state, now), parsed = parseBackup(exported);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.state, state);
  assert.equal(parseBackup(JSON.stringify(oldV2())).ok, true);
  const originalRaw = JSON.stringify(oldV2()), memory = storage([[V2_STORAGE_KEY, originalRaw], [STORAGE_KEY, JSON.stringify(initialState(now))]]);
  const previous = memory.memory.get(STORAGE_KEY);
  const restored = importProgress(memory, initialState(now), exported);
  assert.equal(restored.ok, true);
  assert.deepEqual(restored.state, state);
  assert.equal(memory.memory.get(BACKUP_KEY), previous);
  assert.equal(memory.memory.get(V2_STORAGE_KEY), originalRaw);
});

test('validation catches extension corruption, orphan references, repeated once snapshots and missing results', () => {
  const state = finish(started());
  for (const changes of [{ selectedProjectId: 'missing' }, { revision: 0.5 }, { profileNotes: null }, { assistantReceipts: ['same', 'same'] }, { projects: [{ ...state.projects[0], status: 'unknown' }] }, { projects: [{ ...state.projects[0], updatedAt: '2020-01-01' }] }, { journal: [] }, { completions: [{ ...state.completions[0], projectId: 'missing' }] }, { completions: [...state.completions, { ...state.completions[0], day: dayKey(tomorrow), completedAt: tomorrow }] }]) {
    assert.equal(validState({ ...state, ...changes }), false);
  }
});

test('upgrading old fields is pure and every accepted domain operation increments revision once', () => {
  const old = oldV2(), raw = JSON.stringify(old), upgraded = upgradeState(old);
  assert.equal(JSON.stringify(old), raw);
  assert.equal(validState(upgraded), true);
  assert.equal(upgraded.revision, 0);
  let state = act(upgraded, project);
  assert.equal(state.revision, 1);
  state = act(state, step);
  assert.equal(state.revision, 2);
  state = finish(state);
  assert.equal(state.revision, 3);
  assert.equal(transition(state, { type: 'unknown-operation' }, now).state, state);
  assert.equal(state.revision, 3);
});
