import test from 'node:test';
import assert from 'node:assert/strict';
import { withLegacyPractices } from './helpers/legacy-practices.mjs';
import { initialState, transition, validState, earnedXp } from '../dist/state.mjs';
import { assistantContext, assistantPrompt, parseAssistantProposal, applyAssistantProposal } from '../dist/assistant-core.mjs';

const now = '2026-11-28T08:00:00Z';

function act(state, action) {
  const result = transition(state, action, now);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  return result.state;
}

function projectState() {
  return act(initialState(now), { type: 'save-project', id: 'project-a', title: 'Собрать свой экран', why: 'Получить работающий результат', doneCriteria: 'Экран можно открыть и показать', status: 'active' });
}

function projectAction(id = 'project-b') {
  return { type: 'save-project', id, title: 'Подготовить новый материал', why: 'Проверить собственную идею', doneCriteria: 'Сохранён материал с понятным итогом' };
}

function taskAction(id = 'step-a', projectId = 'project-a', minutes = 20) {
  return { type: 'add-task', id, projectId, title: 'Собрать первый блок экрана', skillId: 'craft', minutes, kind: 'once' };
}

function proposal(state, actions = [taskAction()], proposalId = 'proposal-a') {
  return { format: 'lichnoe-delo.proposal', version: 1, proposalId, baseRevision: state.revision,
    items: actions.map((action, index) => ({ id: `item-${index + 1}`, reason: 'Посильный следующий шаг по выбранному делу.', action })) };
}

function rejected(state, value, ids = value.items?.map(item => item.id) || []) {
  const before = structuredClone(state);
  const result = applyAssistantProposal(state, value, ids, now);
  assert.equal(result.ok, false, result.message);
  assert.equal(result.state, state);
  assert.deepEqual(state, before);
  return result;
}

function promptExample(prompt) {
  const example = prompt.split('ОБРАЗЕЦ:')[1]?.split('КОНТЕКСТ:')[0]?.trim();
  assert.ok(example, 'The copyable prompt must contain a complete JSON example');
  const parsed = parseAssistantProposal(example);
  assert.equal(parsed.ok, true, parsed.message);
  return parsed.proposal;
}

test('assistant context exports only selected answers and the selected project history', () => {
  let state = projectState();
  state = act(state, projectAction());
  state = act(state, { type: 'save-answer', questionId: 'Q01', answer: { text: 'Выбранное описание моих занятий' } });
  state = act(state, { type: 'save-answer', questionId: 'Q09', answer: { text: 'Не выбранное личное описание опыта' } });
  state = act(state, { type: 'save-profile-note', id: 'selected-note', text: 'Подтверждённое уточнение по выбранному ответу', kind: 'fact', source: { type: 'answer', id: 'Q01' } });
  state = act(state, { type: 'save-profile-note', id: 'private-note', text: 'Уточнение по не передаваемому ответу', kind: 'fact', source: { type: 'answer', id: 'Q09' } });
  for (const [id, projectId, note] of [['step-a', 'project-a', 'Результат выбранного дела'], ['step-b', 'project-b', 'Частный результат другого дела']]) {
    state = act(state, { ...taskAction(id, projectId), xp: 15 });
    state = act(state, { type: 'complete-project-step', taskId: id, note });
  }
  state = act(state, { type: 'save-profile-note', id: 'work-note', text: 'Наблюдение по выбранной работе', kind: 'hypothesis', source: { type: 'journal', id: state.journal[0].id } });
  const context = assistantContext(state, { projectId: 'project-a', answerIds: ['Q01', 'Q99'], includeJournal: true, request: 'Помоги выбрать небольшой следующий результат', availableMinutes: 15 });
  assert.equal(context.project.id, 'project-a');
  assert.equal(context.request, 'Помоги выбрать небольшой следующий результат');
  assert.equal(context.availableMinutes, 15);
  assert.deepEqual(Object.keys(context.answers), ['Q01']);
  assert.equal(typeof context.answers.Q01.question, 'string');
  assert.ok(context.answers.Q01.question.trim().length > 0);
  assert.deepEqual(context.tasks.map(task => task.id), ['step-a']);
  assert.equal(context.journal.length, 1);
  assert.equal(context.journal[0].note, 'Результат выбранного дела');
  assert.deepEqual(context.profileNotes.map(note => note.id), ['selected-note', 'work-note']);
  const serialized = JSON.stringify(context);
  assert.equal(serialized.includes('Не выбранное личное'), false);
  assert.equal(serialized.includes('Частный результат'), false);
  assert.equal(serialized.includes('private-note'), false);
  const noJournal = assistantContext(state, { projectId: 'project-a', answerIds: ['Q01'], includeJournal: false });
  assert.equal(noJournal.journal.length, 0);
  assert.deepEqual(noJournal.profileNotes.map(note => note.id), ['selected-note']);
});

test('context without a selected project does not disclose unrelated legacy tasks or journal', () => {
  let state = withLegacyPractices(initialState(now));
  state = act(state, { type: 'complete', taskId: 'project' });
  state = act(state, { type: 'save-journal', id: 'private-legacy', completionKey: '2026-11-28:project', note: 'Личная запись вне выбранного дела' });
  const context = assistantContext(state);
  assert.equal(context.project, null);
  assert.deepEqual(context.tasks, []);
  assert.deepEqual(context.journal, []);
  assert.deepEqual(context.answers, {});
});

test('context respects the historical project when a recurring task is moved to another project', () => {
  let state = projectState();
  state = act(state, projectAction());
  state = act(state, { ...taskAction('moved-daily'), xp: 15, kind: 'daily' });
  state = act(state, { type: 'complete-project-step', taskId: 'moved-daily', note: 'Сохранённый результат первого дела' });
  state = act(state, { type: 'update-task', taskId: 'moved-daily', projectId: 'project-b', title: 'Новый ежедневный шаг второго дела', skillId: 'craft', minutes: 20, xp: 15, kind: 'daily' });
  const first = assistantContext(state, { projectId: 'project-a' });
  const second = assistantContext(state, { projectId: 'project-b' });
  assert.equal(first.journal.length, 1);
  assert.deepEqual(second.tasks.map(task => task.id), ['moved-daily']);
  assert.deepEqual(second.journal, []);
});

test('the generated prompt example is a valid proposal for both new and existing projects', () => {
  for (const state of [initialState(now), projectState()]) {
    const context = assistantContext(state);
    const example = promptExample(assistantPrompt(context));
    assert.equal(example.baseRevision, state.revision);
    const result = applyAssistantProposal(state, example, example.items.map(item => item.id), now, { context });
    assert.equal(result.ok, true, result.message);
    assert.ok(result.state.projects.length > 0);
    assert.ok(result.state.tasks.some(task => task.projectId));
  }
});

test('proposal parser accepts the documented JSON and JSON code fences', () => {
  const value = proposal(projectState());
  for (const raw of [JSON.stringify(value), `\n\`\`\`json\n${JSON.stringify(value)}\n\`\`\`\n`]) {
    const parsed = parseAssistantProposal(raw);
    assert.equal(parsed.ok, true, parsed.message);
    assert.deepEqual(parsed.proposal, value);
  }
});

test('proposal parser rejects backup replacement, rewards, history and undocumented fields', () => {
  const state = projectState();
  const mutations = [
    value => { value.state = state; },
    value => { value.items[0].action.xp = 999; },
    value => { value.items[0].action.completions = []; },
    value => { value.items[0].action = { type: 'complete', taskId: 'project' }; },
    value => { value.items[0].action = { type: 'record-assistant-items', ids: ['forged'] }; },
    value => { value.items[0].action = { ...projectAction(), status: 'completed' }; },
    value => { value.items[0].selected = true; },
    value => { value.items[0].action.kind = 'unbounded'; },
    value => { value.items.push(structuredClone(value.items[0])); },
  ];
  for (const mutate of mutations) {
    const value = proposal(state);
    mutate(value);
    assert.equal(parseAssistantProposal(JSON.stringify(value)).ok, false);
    rejected(state, value);
  }
  for (const raw of ['broken', '', 'x'.repeat(100001), JSON.stringify({ format: 'lichnoe-delo', state })]) {
    assert.equal(parseAssistantProposal(raw).ok, false);
  }
});

test('unknown inherited action names are rejected without throwing or changing state', () => {
  const state = projectState();
  for (const type of ['constructor', '__proto__', 'toString']) {
    const value = proposal(state, [{ type }]);
    assert.equal(parseAssistantProposal(JSON.stringify(value)).ok, false);
    assert.doesNotThrow(() => rejected(state, value));
  }
});

test('partial selection applies only checked items and derives rewards locally', () => {
  const state = projectState();
  const before = structuredClone(state);
  const value = proposal(state, [taskAction('short-step', 'project-a', 5), taskAction('medium-step', 'project-a', 15), taskAction('long-step', 'project-a', 30)]);
  const result = applyAssistantProposal(state, value, ['item-1', 'item-3'], now);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.count, 2);
  assert.deepEqual(state, before);
  assert.deepEqual(result.state.tasks.filter(task => task.projectId).map(task => [task.id, task.xp]), [['short-step', 10], ['long-step', 20]]);
  assert.equal(result.state.tasks.some(task => task.id === 'medium-step'), false);
  assert.equal(earnedXp(result.state), earnedXp(state));
  assert.deepEqual(result.state.completions, state.completions);
  assert.deepEqual(result.state.journal, state.journal);
  assert.equal(result.state.assistantReceipts.length, 2);
});

test('replaying accepted items is idempotent even after a later revision', () => {
  const state = projectState();
  const value = proposal(state);
  const applied = applyAssistantProposal(state, value, ['item-1'], now);
  assert.equal(applied.ok, true, applied.message);
  const later = act(applied.state, { type: 'save-answer', questionId: 'Q01', answer: { text: 'Новое описание занятий' } });
  const replay = applyAssistantProposal(later, value, ['item-1'], now);
  assert.equal(replay.ok, true, replay.message);
  assert.equal(replay.count, 0);
  assert.equal(replay.state, later);
});

test('an unapplied stale proposal and invalid selections leave state unchanged', () => {
  const state = projectState();
  const value = proposal(state);
  const later = act(state, { type: 'save-answer', questionId: 'Q01', answer: { text: 'Изменившийся личный контекст' } });
  rejected(later, value);
  for (const ids of [[], ['missing'], ['item-1', 'item-1'], 'item-1']) rejected(state, value, ids);
});

test('a selected batch is atomic when a dependent task has no selected parent project', () => {
  const state = initialState(now);
  const value = proposal(state, [projectAction(), taskAction('step-b', 'project-b')]);
  rejected(state, value, ['item-2']);
  const valid = applyAssistantProposal(state, value, ['item-1', 'item-2'], now);
  assert.equal(valid.ok, true, valid.message);
  assert.equal(valid.state.projects[0].id, 'project-b');
  assert.equal(valid.state.tasks.find(task => task.id === 'step-b').projectId, 'project-b');
  const invalid = proposal(state, [projectAction(), taskAction('step-b', 'missing-project')]);
  rejected(state, invalid);
  assert.equal(state.projects.length, 0);
  assert.equal(state.assistantReceipts.length, 0);
});

test('profile suggestions require an existing source and preserve the original answer', () => {
  let state = projectState();
  state = act(state, { type: 'save-answer', questionId: 'Q01', answer: { text: 'Мне удобнее начинать с небольшого черновика' } });
  const original = structuredClone(state.questionnaire.answers.Q01);
  const value = proposal(state, [{ type: 'save-profile-note', id: 'draft-condition', text: 'Короткий черновик может облегчать начало', kind: 'hypothesis', source: { type: 'answer', id: 'Q01' } }]);
  const result = applyAssistantProposal(state, value, ['item-1'], now);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.state.profileNotes[0].kind, 'hypothesis');
  assert.deepEqual(result.state.profileNotes[0].source, { type: 'answer', id: 'Q01' });
  assert.deepEqual(result.state.questionnaire.answers.Q01, original);
  for (const source of [{ type: 'answer', id: 'Q09' }, { type: 'journal', id: 'fabricated-work' }]) {
    rejected(state, proposal(state, [{ ...value.items[0].action, source }]));
  }
});

test('assistant edits are limited to uncompleted steps of their own project', () => {
  let state = withLegacyPractices(projectState());
  state = act(state, projectAction());
  state = act(state, { ...taskAction(), xp: 15 });
  const update = { type: 'update-task', taskId: 'step-a', projectId: 'project-a', title: 'Уточнённый небольшой результат', skillId: 'craft', minutes: 10, kind: 'once' };
  const accepted = applyAssistantProposal(state, proposal(state, [update]), ['item-1'], now);
  assert.equal(accepted.ok, true, accepted.message);
  assert.equal(accepted.state.tasks.find(task => task.id === 'step-a').title, update.title);
  rejected(state, proposal(state, [{ ...update, projectId: 'project-b' }]));
  rejected(state, proposal(state, [{ ...update, taskId: 'project' }]));
  const completed = act(state, { type: 'complete-project-step', taskId: 'step-a', note: 'Первый блок собран и сохранён' });
  rejected(completed, proposal(completed, [update]));
});

test('proposal and item IDs cannot alias a different accepted receipt pair', () => {
  const state = projectState();
  const first = proposal(state, [taskAction('first-step')], 'p:a');
  first.items[0].id = 'b';
  const applied = applyAssistantProposal(state, first, ['b'], now);
  assert.equal(applied.ok, true, applied.message);
  const second = proposal(applied.state, [taskAction('second-step')], 'p');
  second.items[0].id = 'a:b';
  const result = applyAssistantProposal(applied.state, second, ['a:b'], now);
  assert.equal(result.ok, true, result.message);
  assert.equal(result.count, 1);
  assert.ok(result.state.tasks.some(task => task.id === 'second-step'));
});
