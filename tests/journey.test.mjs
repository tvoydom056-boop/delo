import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, validState, upgradeState, dayKey, totalXp, loadProgress, saveProgress, exportBackup, parseBackup, importProgress, STORAGE_KEY } from '../dist/state.mjs';
import { journeyModel, journeyResultStrength } from '../dist/journey-core.mjs';

const now = '2026-11-29T08:00:00Z';
const later = '2026-11-29T09:00:00Z';
const tomorrow = '2026-11-30T08:00:00Z';
const project = { id: 'ideas', title: 'Проверить свою идею', why: '', doneCriteria: 'Есть наблюдение и решение', strengths: ['Разработка идей'] };
const step = { type: 'add-task', id: 'first-step', title: 'Набросать три решения', skillId: 'craft', minutes: 25, xp: 20, kind: 'once', projectId: project.id };
const reflection = { strength: 'Разработка идей', helped: 'partly', continueIntent: 'adjust' };
const key = (taskId = step.id, time = now) => `${dayKey(time)}:${taskId}`;
function act(state, action, time = now) {
  const before = JSON.stringify(state), result = transition(state, action, time);
  assert.equal(result.ok, true, result.message);
  assert.equal(JSON.stringify(state), before, 'Transitions must not mutate their input');
  assert.equal(validState(result.state), true);
  assert.equal(result.state.revision, state.revision + 1, 'An outer action commits one revision');
  return result.state;
}
function rejected(state, action, time = now) {
  const before = JSON.stringify(state), result = transition(state, action, time);
  assert.equal(result.ok, false, JSON.stringify(action));
  assert.equal(result.state, state);
  assert.equal(JSON.stringify(state), before);
}
const started = (kind = 'once') => act(act(initialState(now), { type: 'journey-create-project', project, sphereId: 'growth' }), { ...step, kind });
const complete = (state, time = now, taskId = step.id) => act(state, { type: 'complete-project-step', taskId, note: 'Есть три решения для проверки', actualMinutes: 15 }, time);
const review = (state, changes = {}, time = later) => act(state, { type: 'review-project-result', completionKey: key(), reflection, ...changes }, time);
function storage(raw) {
  const values = new Map(raw === undefined ? [] : [[STORAGE_KEY, raw]]), writes = [];
  return { values, writes, getItem: name => values.get(name) ?? null, setItem: (name, value) => { writes.push(name); values.set(name, value); } };
}

test('legacy result bytes survive upgrade, load, backup and undo/redo without becoming pending', () => {
  const old = structuredClone(complete(started()));
  delete old.journal[0].reflection;
  delete old.projectStepDrafts;
  const journalBytes = JSON.stringify(old.journal), saved = storage(JSON.stringify(old));
  assert.equal(validState(old), true);
  assert.equal(JSON.stringify(upgradeState(old).journal), journalBytes);
  const loaded = loadProgress(saved, now);
  assert.equal(loaded.safeToSave, true);
  assert.deepEqual(saved.writes, []);
  assert.equal(JSON.stringify(loaded.state.journal), journalBytes);
  const parsed = parseBackup(exportBackup(loaded.state, later));
  assert.equal(parsed.ok, true);
  assert.equal(JSON.stringify(parsed.state.journal), journalBytes);
  assert.equal(journeyModel(parsed.state, now).pendingResult, null);
  const undone = act(parsed.state, { type: 'undo', taskId: step.id });
  const redone = act(undone, { type: 'complete-project-step', taskId: step.id }, later);
  assert.equal(Object.hasOwn(redone.journal[0], 'reflection'), false);
  assert.equal(journeyModel(redone, later).pendingResult, null);
});

test('invalid reflection payloads reject actions and imports without replacing the saved profile', () => {
  const state = complete(started()), currentRaw = JSON.stringify(state);
  const invalid = [
    false, [], 'yes', { ...reflection, strength: '' }, { ...reflection, strength: 'x'.repeat(81) },
    { ...reflection, strength: 1 }, { ...reflection, helped: 'maybe' }, { ...reflection, continueIntent: 'pause' },
    { strength: null, helped: 'unknown' }, { ...reflection, xp: 99 },
    JSON.parse('{"strength":null,"helped":"unknown","continueIntent":"unknown","__proto__":{}}'),
  ];
  for (const bad of invalid) {
    rejected(state, { type: 'review-project-result', completionKey: key(), reflection: bad });
    const corrupt = { ...state, journal: state.journal.map(entry => ({ ...entry, reflection: bad })) };
    const raw = JSON.stringify(corrupt), memory = storage(raw);
    assert.equal(validState(corrupt), false);
    assert.equal(parseBackup(raw).ok, false);
    assert.equal(loadProgress(memory, now).safeToSave, false);
    assert.equal(memory.values.get(STORAGE_KEY), raw);
    const original = storage(currentRaw), imported = importProgress(original, state, raw);
    assert.equal(imported.ok, false);
    assert.equal(imported.state, state);
    assert.deepEqual(original.writes, []);
    assert.equal(original.values.get(STORAGE_KEY), currentRaw);
  }
  for (const changes of [{ reflection: null }, { nextStep: 'x'.repeat(501) }, { obstacle: [] }, { difficulty: 'impossible' }, { xp: 100 }]) {
    rejected(state, { type: 'review-project-result', completionKey: key(), reflection, ...changes });
  }
});

test('completion, review, journal edit and undo/redo preserve reflection without duplicate XP or ability changes', () => {
  let state = act(started(), { type: 'character-rate', skillId: 'logic', value: 4, example: 'Сравнил несколько решений' });
  const characterBefore = structuredClone(state.character), testsBefore = structuredClone(state.assessments);
  state = complete(state);
  assert.equal(state.journal[0].reflection, null);
  assert.equal(journeyModel(state, now).pendingResult.key, key());
  const completionBefore = structuredClone(state.completions), createdAt = state.journal[0].createdAt;
  state = review(state, { reflection: { ...reflection, strength: '  Разработка идей  ' }, nextStep: 'Показать варианты другу', obstacle: 'Сложно выбрать один', difficulty: 'hard' });
  assert.deepEqual(state.journal[0].reflection, reflection);
  assert.equal(state.journal[0].nextStep, 'Показать варианты другу');
  assert.equal(state.journal[0].createdAt, createdAt);
  assert.deepEqual(state.completions, completionBefore);
  assert.equal(journeyModel(state, later).pendingResult, null);
  state = act(state, { ...state.journal[0], type: 'save-journal', note: 'Уточнил результат после обсуждения', reflection: { strength: 'Подмена', helped: 'yes', continueIntent: 'stop' } }, later);
  assert.deepEqual(state.journal[0].reflection, reflection, 'General journal edits preserve the dedicated reflection');
  assert.equal(parseBackup(exportBackup(state, later)).state.journal[0].reflection.strength, reflection.strength);
  state = act(state, { type: 'undo', taskId: step.id }, later);
  assert.equal(totalXp(state), 0);
  assert.equal(journeyModel(state, later).latestResult, null);
  assert.deepEqual(state.journal[0].reflection, reflection);
  rejected(state, { type: 'review-project-result', completionKey: key(), reflection });
  state = act(state, { type: 'complete-project-step', taskId: step.id }, later);
  assert.equal(totalXp(state), 20);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.length, 1);
  assert.deepEqual(state.journal[0].reflection, reflection);
  state = review(state, { reflection: { strength: null, helped: 'unknown', continueIntent: 'unknown' } });
  assert.equal(totalXp(state), 20);
  assert.deepEqual(state.character, characterBefore);
  assert.deepEqual(state.assessments, testsBefore);
  rejected(state, { type: 'complete-project-step', taskId: step.id, note: 'Повторно получить опыт' });
});

test('daily occurrences keep independent reflections and only the latest result becomes pending', () => {
  let state = review(complete(started('daily')));
  const first = structuredClone(state.journal[0]);
  state = complete(state, tomorrow);
  assert.deepEqual(state.journal[0], first);
  assert.equal(state.journal[1].reflection, null);
  assert.equal(journeyModel(state, tomorrow).pendingResult.key, key(step.id, tomorrow));
  state = review(state, { completionKey: key(step.id, tomorrow), reflection: { strength: null, helped: 'no', continueIntent: 'stop' } }, tomorrow);
  assert.deepEqual(state.journal[0], first);
  assert.equal(state.journal.length, 2);
  assert.equal(state.completions.length, 2);
  assert.equal(totalXp(state), 40);
  assert.equal(journeyModel(state, tomorrow).pendingResult, null);
  const legacyLatest = structuredClone(state);
  legacyLatest.journal[0].reflection = null;
  delete legacyLatest.journal[1].reflection;
  assert.equal(validState(legacyLatest), true);
  assert.equal(journeyModel(legacyLatest, tomorrow).pendingResult, null, 'Old pending entries do not become a backlog');
});

test('the most recently appended result wins when two completions have the same timestamp', () => {
  let state = act(started(), { ...step, id: 'second-step', title: 'Сохранить второй вариант' });
  state = complete(state);
  state = review(state, {}, now);
  state = complete(state, now, 'second-step');
  const model = journeyModel(state, now);
  assert.equal(state.completions[0].completedAt, state.completions[1].completedAt);
  assert.equal(model.latestResult.key, key('second-step'));
  assert.equal(model.pendingResult.key, key('second-step'));
});

test('historical results and strength snapshots survive moving/deleting a daily task and renaming the goal strength', () => {
  let state = review(complete(started('daily')));
  const historical = structuredClone(state.completions[0]);
  state = act(state, { type: 'save-project', ...project, strengths: ['Новая формулировка опоры'] }, tomorrow);
  state = act(state, { type: 'save-project', id: 'other', title: 'Другая цель', why: '', doneCriteria: 'Есть новый результат' }, tomorrow);
  state = act(state, { ...step, type: 'update-task', taskId: step.id, kind: 'daily', projectId: 'other' }, tomorrow);
  let model = journeyModel(state, tomorrow);
  assert.equal(model.project.id, project.id, 'The life focus remains on the original goal');
  assert.deepEqual(state.completions[0], historical);
  assert.equal(model.latestResult.key, key());
  assert.equal(model.latestResult.journal.reflection.strength, 'Разработка идей');
  assert.equal(model.nextTask, null);
  state = act(state, { type: 'remove-task', taskId: step.id }, tomorrow);
  model = journeyModel(state, tomorrow);
  assert.equal(model.latestResult.projectId, project.id);
  state = review(state, { reflection: { ...reflection, helped: 'yes' } }, tomorrow);
  assert.equal(state.journal[0].reflection.strength, 'Разработка идей');
  assert.equal(totalXp(state), 20);
});

test('selector respects focused and selected completed/archived goals instead of switching to another active goal', () => {
  let state = act(started(), { type: 'save-project', id: 'other', title: 'Другая цель', why: '', doneCriteria: 'Есть результат' });
  state = act(state, { type: 'select-project', projectId: 'other' });
  assert.equal(journeyModel(state, now).project.id, project.id);
  for (const status of ['completed', 'archived']) {
    state = act(state, { type: 'save-project', ...project, status });
    const model = journeyModel(state, now);
    assert.equal(model.project.id, project.id);
    assert.equal(model.project.status, status);
    assert.equal(model.nextTask, null);
  }
  state = act(state, { type: 'life-focus', sphereId: null });
  assert.equal(journeyModel(state, now).project.id, 'other');
  state = act(state, { type: 'select-project', projectId: project.id });
  assert.equal(journeyModel(state, now).project.status, 'archived');
  state = act(state, { type: 'select-project', projectId: null });
  assert.equal(journeyModel(state, now).project.id, 'other');
});

test('next action favors an available draft and excludes future, closed and locked milestone steps', () => {
  const milestones = [{ id: 'first', title: 'Первый этап', criterion: 'Есть первый результат' }, { id: 'second', title: 'Второй этап', criterion: 'Есть повторная проверка' }];
  let state = act(initialState(now), { type: 'journey-create-project', project: { ...project, milestones }, sphereId: 'growth' });
  state = act(state, { ...step, id: 'locked', milestoneId: 'second' });
  state = act(state, { ...step, id: 'future', milestoneId: 'first' }, tomorrow);
  assert.equal(journeyModel(state, now).nextTask, null);
  state = act(state, { ...step, milestoneId: 'first' });
  state = act(state, { ...step, id: 'drafted', milestoneId: 'first' });
  state = act(state, { type: 'save-project-step-draft', taskId: 'drafted', note: '  Сырой черновик  ', url: 'https://example.', actualMinutes: '0', closeMilestone: false });
  assert.equal(journeyModel(state, now).nextTask.id, 'drafted');
  const draftBefore = structuredClone(state.projectStepDrafts);
  state = act(state, { type: 'complete-project-step', taskId: step.id, note: 'Первый результат сохранён', closeMilestone: true });
  const model = journeyModel(state, now);
  assert.equal(model.currentMilestone.id, 'second');
  assert.equal(model.nextTask.id, 'locked');
  assert.deepEqual(state.projectStepDrafts, draftBefore, 'A different, now locked draft is retained');
  rejected(state, { type: 'complete-project-step', taskId: 'drafted', note: 'Пропустить порядок' });
  const projectBefore = structuredClone(state.projects), completionsBefore = structuredClone(state.completions);
  state = review(state);
  assert.deepEqual(state.projects, projectBefore, 'Reflection cannot rewrite a closed milestone');
  assert.deepEqual(state.completions, completionsBefore);
  assert.deepEqual(state.projectStepDrafts, draftBefore, 'Post-result review does not extend or rewrite step drafts');
});

test('goal selection/create synchronize focus in one revision and roll back invalid nested operations', () => {
  let state = started();
  state = act(state, { type: 'save-project', id: 'other', title: 'Творческий проект', why: '', doneCriteria: 'Готов один набросок' });
  state = act(state, { type: 'life-link-project', projectId: 'other', sphereId: 'hobbies' });
  state = act(state, { type: 'life-focus', sphereId: 'growth', projectId: project.id, reviewOn: '2026-12-05' });
  state = act(state, { type: 'journey-select-project', projectId: 'other' });
  assert.equal(state.selectedProjectId, 'other');
  assert.deepEqual(state.life.focus, { sphereId: 'hobbies', projectId: 'other', reviewOn: '2026-12-05' });
  assert.equal(state.life.projectAreas[project.id], 'growth');
  for (const action of [
    { type: 'journey-select-project', projectId: 'missing' },
    { type: 'journey-select-project', projectId: project.id, xp: 20 },
    { type: 'journey-create-project', project: { ...project, id: 'bad-sphere' }, sphereId: 'missing' },
    { type: 'journey-create-project', project: { ...project, id: 'archived-new', status: 'archived' }, sphereId: 'work' },
    { type: 'journey-create-project', project: { ...project, id: 'corrupt-new', strengths: ['Дубль', 'Дубль'] }, sphereId: 'work' },
    { type: 'journey-create-project', project: { ...project, id: 'unexpected', xp: 90 }, sphereId: 'work' },
    { type: 'journey-create-project', project: { ...project, id: '__proto__' }, sphereId: 'work' },
    { type: 'journey-create-project', project: null, sphereId: 'work' },
  ]) rejected(state, action);
  state = act(state, { type: 'journey-create-project', project: { ...project, id: 'new-goal' }, sphereId: 'work' });
  assert.equal(state.life.focus.projectId, 'new-goal');
  assert.equal(state.life.focus.sphereId, 'work');
  assert.equal(state.life.focus.reviewOn, '2026-12-05');
  assert.equal(state.selectedProjectId, 'new-goal');
  assert.equal(totalXp(state), 0);
});

test('strength selection preserves provenance and does not infer canonical skills from free-form labels', () => {
  let state = initialState(now);
  assert.equal(journeyModel(state, now).strength, null);
  state = act(state, { type: 'character-rate', skillId: 'logic', value: null, example: '' });
  assert.equal(journeyModel(state, now).strength, null);
  state = act(state, { type: 'character-rate', skillId: 'logic', value: 4, example: 'Предположение из разговора', origin: 'conversation' });
  assert.equal(journeyModel(state, now).strength.skillId, 'logic');
  assert.match(journeyModel(state, now).strength.source, /беседе/u);
  state = act(state, { type: 'journey-create-project', project: { ...project, strengths: ['logic'] }, sphereId: 'growth' });
  assert.deepEqual(journeyModel(state, now).strength, { name: 'logic', source: 'Выбрано для цели', skillId: null });
  state = act(state, step);
  state = act(state, { type: 'character-link-task', taskId: step.id, skillId: 'conceptualization' });
  assert.equal(journeyModel(state, now).strength.skillId, 'conceptualization');
  state = complete(state);
  state = act(state, { type: 'character-link-result', completionKey: key(), skillId: 'empathy' });
  assert.deepEqual(journeyModel(state, now).strength, { name: 'logic', source: 'Выбрано для цели', skillId: null });
  const previousResult = journeyModel(state, now).latestResult;
  assert.equal(journeyResultStrength(state, previousResult).skillId, 'empathy');
  state = act(state, { ...step, id: 'next-linked' });
  state = act(state, { type: 'character-link-task', taskId: 'next-linked', skillId: 'perception' });
  assert.equal(journeyModel(state, now).strength.skillId, 'perception', 'The next action owns the current strength');
  assert.equal(journeyResultStrength(state, previousResult).skillId, 'empathy', 'Past explicit links remain historical');
  state = act(state, { type: 'remove-task', taskId: 'next-linked' });
  state = act(state, { ...step, id: 'next-unlinked' });
  assert.equal(journeyModel(state, now).strength.name, 'logic');
  assert.equal(journeyModel(state, now).strength.skillId, null, 'An unlinked action does not inherit an old result link');
  state = review(state, { reflection: { strength: 'Название в момент разбора', helped: 'yes', continueIntent: 'continue' } });
  assert.equal(journeyResultStrength(state, journeyModel(state, now).latestResult).name, 'Название в момент разбора');
  state = review(state, { reflection: { strength: null, helped: 'unknown', continueIntent: 'unknown' } });
  assert.equal(journeyResultStrength(state, journeyModel(state, now).latestResult), null, 'Explicitly unknown historical strength stays unknown');
  assert.equal(totalXp(state), 20);
});

test('a fresh profile can complete the whole goal/action/review/next-action cycle without questionnaires', () => {
  let state = initialState(now);
  assert.equal(journeyModel(state, now).project, null);
  state = act(state, { type: 'journey-create-project', project, sphereId: 'growth' });
  state = act(state, step);
  assert.equal(journeyModel(state, now).nextTask.id, step.id);
  state = complete(state);
  state = review(state);
  state = act(state, { ...step, id: 'next-step', title: 'Обсудить варианты с другом' }, later);
  const memory = storage();
  assert.equal(saveProgress(memory, state).ok, true);
  const loaded = loadProgress(memory, later).state, model = journeyModel(loaded, later);
  assert.equal(model.pendingResult, null);
  assert.equal(model.nextTask.id, 'next-step');
  assert.equal(model.latestResult.journal.reflection.continueIntent, 'adjust');
  assert.equal(totalXp(loaded), 20);
  assert.deepEqual(loaded.questionnaire.answers, {});
  assert.equal(loaded.profile, null);
  assert.deepEqual(loaded.assessments.runs, []);
  assert.deepEqual(loaded.character.ratings, {});
});
