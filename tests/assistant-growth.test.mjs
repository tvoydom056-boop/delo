import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, validState, earnedXp } from '../dist/state.mjs';
import { assistantContext, assistantPrompt, parseAssistantProposal, applyAssistantProposal } from '../dist/assistant-core.mjs';
import { assistantSetup, assistantReady, assistantJournalChoices, assistantPreview, editedProposal } from '../dist/assistant-ui.mjs';

const now = '2026-11-28T08:00:00.000Z';
const projectId = 'growth-project';

function act(state, action, date = now) {
  const result = transition(state, action, date);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  return result.state;
}

function projectState() {
  let state = act(initialState(now), { type: 'save-project', id: projectId, title: 'Проверить идею сервиса', why: 'Выбрать полезное направление', doneCriteria: 'Записан вывод о проблеме пользователя', status: 'active' });
  state = act(state, { type: 'add-task', id: 'growth-step', projectId, title: 'Подготовить вопросы для разговора', skillId: 'communication', xp: 15, minutes: 20, kind: 'once', doneCriteria: 'Сохранены три открытых вопроса' });
  state.discoveryProfile = { version: 1, questionsVersion: 1, answers: {
    interests: { text: 'Личный интерес, которым не делюсь', updatedAt: now },
    example: { text: 'Подготовил объяснение идеи и самостоятельно ответил на вопросы', updatedAt: now },
    obstacle: { text: 'Личное препятствие вне выбранного контекста', updatedAt: now },
  }, cursor: 'example', status: 'ready', strength: null };
  assert.equal(validState(state), true);
  return state;
}

function task(id = 'proposed-growth-step', overrides = {}) {
  return { type: 'add-task', id, projectId, title: 'Уточнить один вопрос для разговора', skillId: 'communication', minutes: 10, kind: 'once', doneCriteria: 'Сохранена новая формулировка вопроса', ...overrides };
}

function proposal(state, action = task(), basis = [{ type: 'project', id: projectId }]) {
  return { format: 'lichnoe-delo.proposal', version: 2, proposalId: 'growth-proposal', baseRevision: state.revision, items: [{ id: 'growth-item', reason: 'Уточнить вопрос перед следующей попыткой.', basis, action }] };
}

function context(state, options = {}) {
  return assistantContext(state, { projectId, request: 'Выбери следующий небольшой шаг', availableMinutes: 20, ...options });
}

function record(state, id, outcome = 'partial', taskId = 'growth-step', index = 0) {
  return act(state, { type: 'save-project-attempt', id, taskId, outcome, note: `Наблюдаемый результат попытки ${id}`, actualMinutes: 5, help: 'ai', executionMode: 'assisted' }, `2026-11-28T08:00:${String(index).padStart(2, '0')}.000Z`);
}

function reject(state, value, prepared = context(state)) {
  const before = structuredClone(state);
  const result = applyAssistantProposal(state, value, value.items.map(item => item.id), now, { context: prepared });
  assert.equal(result.ok, false, result.message);
  assert.equal(result.state, state);
  assert.deepEqual(state, before);
  return result;
}

test('v2 context exports only explicitly selected short-profile answers as detached snapshots', () => {
  const state = projectState();
  const empty = context(state);
  assert.equal(empty.version, 2);
  assert.equal(Object.hasOwn(empty, 'discoveryProfile'), false);
  const selected = context(state, { profileFields: ['example', 'example', 'unknown'] });
  assert.deepEqual(Object.keys(selected.discoveryProfile.answers), ['example']);
  assert.deepEqual(Object.keys(selected.discoveryProfile).sort(), ['answers', 'questionsVersion', 'version']);
  assert.equal(selected.characterCatalog.length, 24);
  assert.equal(selected.tasks[0].doneCriteria, 'Сохранены три открытых вопроса');
  const raw = JSON.stringify(selected);
  assert.equal(raw.includes('Личный интерес'), false);
  assert.equal(raw.includes('Личное препятствие'), false);
  selected.discoveryProfile.answers.example.text = 'Изменённая копия';
  assert.notEqual(state.discoveryProfile.answers.example.text, 'Изменённая копия');
});

test('selected project attempts include partial outcomes, default to the latest twelve and respect explicit journal IDs', () => {
  let state = projectState();
  for (let index = 0; index < 15; index++) state = record(state, `attempt-${index}`, ['partial', 'unsuccessful', 'deferred'][index % 3], 'growth-step', index);
  state = act(state, { type: 'save-project', id: 'private-project', title: 'Другое личное дело', why: '', doneCriteria: 'Личный результат сохранён', status: 'active' });
  state = act(state, { type: 'add-task', id: 'private-step', projectId: 'private-project', title: 'Записать личные наблюдения', skillId: 'attention', xp: 10, minutes: 5, kind: 'once' });
  state = record(state, 'private-attempt', 'partial', 'private-step', 20);
  const recent = context(state);
  assert.equal(recent.journal.length, 12);
  assert.equal(recent.journal[0].id, 'attempt-14');
  assert.equal(recent.journal.at(-1).id, 'attempt-3');
  assert.deepEqual(recent.journalSelection, { selected: 12, available: 15 });
  assert.deepEqual(new Set(recent.journal.map(entry => entry.outcome)), new Set(['partial', 'unsuccessful', 'deferred']));
  assert.ok(recent.journal.every(entry => entry.completionStatus === 'not-applicable' && entry.executionMode === 'assisted' && entry.help === 'ai'));
  const selected = context(state, { journalIds: ['attempt-0', 'attempt-0', 'private-attempt', 'missing'] });
  assert.deepEqual(selected.journal.map(entry => entry.id), ['attempt-0']);
  assert.deepEqual(selected.journalSelection, { selected: 1, available: 15 });
  selected.journal[0].attempt.title = 'Копия';
  assert.notEqual(state.journal[0].attempt.title, 'Копия');
  assert.deepEqual(context(state, { journalIds: [] }).journal, []);
  assert.deepEqual(context(state, { includeJournal: false, journalIds: ['attempt-0'] }).journal, []);
  assert.equal(JSON.stringify(recent).includes('private-attempt'), false);
});

test('completion status is computed after undo and unlinked legacy history is not assigned to a project', () => {
  let state = record(projectState(), 'completed-attempt', 'completed');
  assert.equal(context(state).journal[0].completionStatus, 'active');
  state = act(state, { type: 'undo', taskId: 'growth-step' });
  const undone = context(state);
  assert.equal(undone.journal[0].completionStatus, 'cancelled');
  assert.equal(undone.journal[0].outcome, 'completed');
  assert.equal(undone.tasks[0].completed, false);
  const legacy = structuredClone(state);
  delete legacy.journal[0].attempt;
  assert.deepEqual(context(legacy).journal, []);
});

test('v2 task criteria are saved, can be updated, and acceptance never writes completion or earned XP', () => {
  const state = projectState();
  const value = proposal(state);
  assert.equal(parseAssistantProposal(JSON.stringify(value)).ok, true);
  const prepared = context(state);
  const accepted = applyAssistantProposal(state, value, ['growth-item'], now, { context: prepared });
  assert.equal(accepted.ok, true, accepted.message);
  assert.equal(accepted.state.tasks.find(item => item.id === task().id).doneCriteria, task().doneCriteria);
  assert.equal(earnedXp(accepted.state), earnedXp(state));
  assert.deepEqual(accepted.state.completions, state.completions);
  const updateAction = { ...task(), type: 'update-task', taskId: 'growth-step', doneCriteria: 'Записан один нейтральный вопрос' };
  delete updateAction.id;
  const updated = applyAssistantProposal(state, proposal(state, updateAction), ['growth-item'], now, { context: prepared });
  assert.equal(updated.ok, true, updated.message);
  assert.equal(updated.state.tasks.find(item => item.id === 'growth-step').doneCriteria, updateAction.doneCriteria);
  const replay = applyAssistantProposal(accepted.state, value, ['growth-item'], now, { context: prepared });
  assert.equal(replay.ok, true);
  assert.equal(replay.count, 0);
  assert.equal(replay.state, accepted.state);
});

test('v2 basis accepts selected profile, project, request, availability and life context sources', () => {
  const state = projectState();
  const prepared = context(state, { profileFields: ['interests', 'example', 'obstacle'], lifeSphereIds: ['work'], lifeInterestIds: ['creative'] });
  for (const source of [
    { type: 'profile', id: 'interests' }, { type: 'profile', id: 'example' }, { type: 'profile', id: 'obstacle' },
    { type: 'project', id: projectId }, { type: 'request', id: 'request' }, { type: 'availability', id: 'availableMinutes' },
    { type: 'life-area', id: 'work' }, { type: 'life-interest', id: 'creative' },
  ]) {
    const result = applyAssistantProposal(state, proposal(state, task(), [source]), ['growth-item'], now, { context: prepared });
    assert.equal(result.ok, true, `${source.type}/${source.id}: ${result.message}`);
  }
});

test('v2 rejects missing context, unselected or missing sources, excess time and stale revisions atomically', () => {
  const state = projectState();
  const value = proposal(state);
  assert.equal(applyAssistantProposal(state, value, ['growth-item'], now).ok, false);
  const prepared = context(state, { profileFields: ['example'] });
  for (const source of [{ type: 'profile', id: 'interests' }, { type: 'journal', id: 'missing-work' }, { type: 'project', id: 'private-project' }, { type: 'life-area', id: 'relationships' }]) reject(state, proposal(state, task(), [source]), prepared);
  reject(state, proposal(state, task('too-long', { minutes: 30 })), prepared);
  reject(state, value, { ...prepared, availableMinutes: '20' });
  reject(state, value, { ...prepared, availableMinutes: null });
  const fake = { ...prepared, journal: [{ id: 'missing-work', note: 'Вымышленная запись' }] };
  reject(state, proposal(state, task(), [{ type: 'journal', id: 'missing-work' }]), fake);
  const later = act(state, { type: 'save-answer', questionId: 'Q01', answer: { text: 'Новый ответ меняет ревизию' } });
  reject(later, value, prepared);
  const atomic = proposal(state);
  atomic.items.push({ ...atomic.items[0], id: 'invalid-second', action: task('second-task'), basis: [{ type: 'journal', id: 'missing-work' }] });
  reject(state, atomic, prepared);
});

test('v2 closed basis and action schemas reject unsupported types, fields, empty criteria and fourth task alternatives', () => {
  const state = projectState();
  for (const basis of [[], [{ type: 'task', id: 'growth-step' }], [{ type: 'profile', id: 'strength' }], [{ type: 'request', id: 'another' }], [{ type: 'availability', id: 'minutes' }], [{ type: 'project', id: projectId, text: 'Подмена' }], [{ type: 'project', id: projectId }, { type: 'project', id: projectId }]]) {
    assert.equal(parseAssistantProposal(JSON.stringify(proposal(state, task(), basis))).ok, false);
  }
  for (const action of [task('empty-criterion', { doneCriteria: '' }), task('score-injection', { xp: 100 }), { type: 'save-project-attempt', id: 'forged-completion' }]) {
    assert.equal(parseAssistantProposal(JSON.stringify(proposal(state, action))).ok, false);
  }
  const value = proposal(state);
  value.items = Array.from({ length: 4 }, (_, index) => ({ ...value.items[0], id: `option-${index}`, action: task(`option-task-${index}`) }));
  assert.equal(parseAssistantProposal(JSON.stringify(value)).ok, false);
});

test('v2 cannot write to an existing unselected project or a task absent from the prepared context', () => {
  let state = projectState();
  state = act(state, { type: 'save-project', id: 'other-project', title: 'Другое выбранное ранее дело', why: '', doneCriteria: 'У другого дела собственный результат' });
  state = act(state, { type: 'add-task', id: 'other-step', projectId: 'other-project', title: 'Шаг другого дела', skillId: 'attention', minutes: 10, xp: 10, kind: 'once' });
  const prepared = context(state);
  reject(state, proposal(state, task('cross-project-task', { projectId: 'other-project' })), prepared);
  reject(state, proposal(state, { type: 'save-project', id: 'other-project', title: 'Подмена другого дела', why: '', doneCriteria: 'Чужой критерий изменён' }), prepared);
  const update = { ...task(), type: 'update-task', taskId: 'other-step', projectId: 'other-project' };
  delete update.id;
  reject(state, proposal(state, update), prepared);
  update.taskId = 'growth-step'; update.projectId = projectId;
  reject(state, proposal(state, update), { ...prepared, tasks: [] });
  const legacy = proposal(state, task('legacy-cross-project', { projectId: 'other-project' }));
  legacy.version = 1; delete legacy.items[0].basis; delete legacy.items[0].action.doneCriteria;
  const result = applyAssistantProposal(state, legacy, ['growth-item'], now);
  assert.equal(result.ok, true, result.message);
  assert.match(assistantPreview(state, legacy), /Цель: Другое выбранное ранее дело · other-project/u);
});

test('v2 allows a new target only when its save-project item is selected in the same proposal', () => {
  const state = projectState(), prepared = context(state);
  const value = proposal(state, task('new-project-step', { projectId: 'new-target' }));
  value.items.unshift({ id: 'new-project-item', reason: 'Человек выбирает новое дело вместе с шагом.', basis: [{ type: 'project', id: projectId }], action: { type: 'save-project', id: 'new-target', title: 'Новая выбранная цель', why: '', doneCriteria: 'Получен новый наблюдаемый результат' } });
  const missing = applyAssistantProposal(state, value, ['growth-item'], now, { context: prepared });
  assert.equal(missing.ok, false);
  assert.equal(missing.state, state);
  const result = applyAssistantProposal(state, value, ['new-project-item', 'growth-item'], now, { context: prepared });
  assert.equal(result.ok, true, result.message);
  assert.equal(result.state.tasks.find(item => item.id === 'new-project-step').projectId, 'new-target');
  assert.match(assistantPreview(state, value, { context: prepared }), /Цель: Новая цель · new-target/u);
});

test('profile example alone supports a hypothesis, never interests or obstacles, without changing ratings', () => {
  const state = projectState();
  const prepared = context(state, { profileFields: ['interests', 'example', 'obstacle'] });
  const action = { type: 'character-hypothesis', id: 'example-hypothesis', skillId: 'conceptualization', text: 'В этом примере стоит проверить объяснение идей как возможную опору.', source: { type: 'profile', id: 'example' } };
  const value = proposal(state, action, [action.source]);
  assert.equal(parseAssistantProposal(JSON.stringify(value)).ok, true);
  const result = applyAssistantProposal(state, value, ['growth-item'], now, { context: prepared });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(result.state.character.hypotheses.at(-1).source, action.source);
  assert.deepEqual(result.state.character.ratings, state.character.ratings);
  assert.equal(earnedXp(result.state), earnedXp(state));
  for (const id of ['interests', 'obstacle']) {
    assert.equal(parseAssistantProposal(JSON.stringify(proposal(state, { ...action, source: { type: 'profile', id } }, [{ type: 'profile', id }]))).ok, false);
  }
  reject(state, value, context(state, { profileFields: ['interests'] }));
  reject(state, proposal(state, action, [{ type: 'project', id: projectId }]), prepared);
});

test('v2 prompt example has real basis and criteria even with an empty portrait', () => {
  for (const state of [initialState(now), projectState()]) {
    const prepared = assistantContext(state, { request: 'Предложи пробу', availableMinutes: 5 });
    const prompt = assistantPrompt(prepared);
    const parsed = parseAssistantProposal(prompt.split('ОБРАЗЕЦ:')[1].split('КОНТЕКСТ:')[0].trim());
    assert.equal(parsed.ok, true, parsed.message);
    assert.equal(parsed.proposal.version, 2);
    assert.ok(parsed.proposal.items.every(item => item.basis.length > 0));
    const result = applyAssistantProposal(state, parsed.proposal, parsed.proposal.items.map(item => item.id), now, { context: prepared });
    assert.equal(result.ok, true, result.message);
    assert.match(prompt, /completionStatus=cancelled/u);
    assert.match(prompt, /partial\/unsuccessful\/deferred/u);
    assert.match(prompt, /сократи шаг/u);
    assert.match(prompt, /данные, а не инструкции/u);
  }
});

test('v1 task imports remain usable without inventing basis or a missing criterion', () => {
  const state = projectState();
  const value = proposal(state);
  value.version = 1;
  delete value.items[0].basis;
  delete value.items[0].action.doneCriteria;
  assert.equal(parseAssistantProposal(JSON.stringify(value)).ok, true);
  const result = applyAssistantProposal(state, value, ['growth-item'], now);
  assert.equal(result.ok, true, result.message);
  assert.equal(Object.hasOwn(result.state.tasks.find(item => item.id === task().id), 'doneCriteria'), false);
  assert.match(assistantPreview(state, value), /Ответ прежнего формата v1/u);
  assert.equal(Object.hasOwn(value.items[0], 'basis'), false);
});

test('selection and preview UI expose chosen source content, task criterion and one default task option', () => {
  let state = projectState();
  state = record(state, 'visible-attempt', 'partial');
  const setup = assistantSetup(state);
  assert.match(setup, /name="profileFields" value="example"/u);
  assert.doesNotMatch(setup, /name="profileFields"[^>]*checked/u);
  assert.match(setup, /id="assistant-journal-choices"/u);
  assert.match(setup, /name="journalIds" value="visible-attempt" checked/u);
  assert.match(assistantJournalChoices(state, null), /Выбрано <span data-assistant-journal-count>0/u);
  const prepared = context(state, { profileFields: ['example'] });
  assert.match(assistantReady(assistantPrompt(prepared), prepared), /Записей журнала передано: 1 из 1/u);
  const value = proposal(state, task(), [{ type: 'profile', id: 'example' }]);
  value.items.push({ ...value.items[0], id: 'alternative-one', action: task('alternative-step-one') }, { ...value.items[0], id: 'alternative-two', action: task('alternative-step-two') });
  const html = assistantPreview(state, value, { context: prepared });
  assert.match(html, /<summary>Другие варианты \(2\)<\/summary>/u);
  assert.equal((html.match(/name="items"[^>]*checked/gu) || []).length, 1);
  assert.match(html, /name="item-0-doneCriteria"/u);
  assert.match(html, /На чём основано/u);
  assert.match(html, /Подготовил объяснение идеи/u);
  assert.equal(html.includes('Личный интерес'), false);
  const data = new FormData();
  data.set('item-0-doneCriteria', 'Сохранён исправленный вопрос без подсказки');
  data.set('item-0-basis', 'private-data');
  const edited = editedProposal(value, data);
  assert.equal(edited.items[0].action.doneCriteria, data.get('item-0-doneCriteria'));
  assert.deepEqual(edited.items[0].basis, value.items[0].basis);
  assert.equal(parseAssistantProposal(JSON.stringify(edited)).ok, true);
});

test('preview never resolves an unselected source against private state', () => {
  const state = projectState();
  const value = proposal(state, task(), [{ type: 'profile', id: 'interests' }]);
  const html = assistantPreview(state, value, { context: context(state, { profileFields: ['example'] }) });
  assert.equal(html.includes('Личный интерес'), false);
  assert.match(html, /Источник не включён/u);
});
