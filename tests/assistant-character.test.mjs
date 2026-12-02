import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, validState, earnedXp } from '../dist/state.mjs';
import { initialCharacter } from '../dist/character-core.mjs';
import { assistantContext, assistantPrompt, parseAssistantProposal, applyAssistantProposal } from '../dist/assistant-core.mjs';
import { assistantSetup, assistantPreview, editedProposal } from '../dist/assistant-ui.mjs';

const now = '2026-11-28T08:00:00Z';

function act(state, action) {
  const result = transition(state, action, now);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  return result.state;
}

function characterState() {
  let state = initialState(now);
  state = act(state, { type: 'save-project', id: 'project-a', title: 'Нарисовать свой экран', why: 'Проверить собственную идею', doneCriteria: 'Черновик можно открыть и показать', status: 'active' });
  state = act(state, { type: 'save-answer', questionId: 'Q01', answer: { text: 'Выбранный пример самостоятельной работы' } });
  state = act(state, { type: 'save-answer', questionId: 'Q09', answer: { text: 'Личный ответ, которым не делюсь' } });
  state = act(state, { type: 'add-task', id: 'done-step', projectId: 'project-a', title: 'Сделать черновик экрана', skillId: 'craft', xp: 15, minutes: 20, kind: 'once' });
  state = act(state, { type: 'complete-project-step', taskId: 'done-step', note: 'Готов первый черновик для обсуждения' });
  state.character = { ...initialCharacter(),
    ratings: { logic: { value: 4, example: 'Самостоятельно проверил причину ошибки', updatedAt: now }, conceptualization: { value: 5, example: 'Придумал три разных решения своей задачи', updatedAt: now } },
    archetype: 'Исследователь', signatureSkill: 'logic', focusSkill: 'conceptualization',
    assessments: [
      { id: 'selected-test', title: 'Выбранный внешний тест', date: '2026-11-27', result: 'Исходный результат выбранного теста', url: 'https://example.org/result', skillIds: ['logic'] },
      { id: 'private-test', title: 'Не выбранный личный тест', date: '2026-11-28', result: 'Личный результат, которым не делюсь', url: '', skillIds: ['empathy'] },
    ],
  };
  assert.equal(validState(state), true);
  return state;
}

function hypothesis(source = { type: 'rating', id: 'conceptualization' }, id = 'creative-hypothesis') {
  return { type: 'character-hypothesis', id, skillId: 'conceptualization', text: 'По этому примеру стоит проверить создание разных решений как сильную сторону.', source };
}

function proposal(state, actions = [hypothesis()], proposalId = 'character-proposal') {
  return { format: 'lichnoe-delo.proposal', version: 1, proposalId, baseRevision: state.revision,
    items: actions.map((action, index) => ({ id: `item-${index + 1}`, reason: 'Предположение связано с переданным примером.', action })) };
}

function rejected(state, value, context = null) {
  const before = structuredClone(state);
  const result = applyAssistantProposal(state, value, value.items.map(item => item.id), now, { context });
  assert.equal(result.ok, false, result.message);
  assert.equal(result.state, state);
  assert.deepEqual(state, before);
  return result;
}

test('character and external test results are omitted from context by default', () => {
  const state = characterState();
  const context = assistantContext(state, { answerIds: ['Q01'], includeJournal: false });
  assert.equal(Object.hasOwn(context, 'character'), false);
  assert.equal(Object.hasOwn(context, 'assessments'), false);
  assert.equal(Object.hasOwn(context, 'characterCatalog'), false);
  const raw = JSON.stringify(context);
  for (const secret of ['Самостоятельно проверил', 'Исходный результат', 'Личный результат', 'Личный ответ', 'Исследователь']) assert.equal(raw.includes(secret), false, secret);
});

test('character selection includes only the documented self-report fields and a public skill catalog', () => {
  const state = characterState();
  const context = assistantContext(state, { includeCharacter: true, includeJournal: false });
  assert.deepEqual(Object.keys(context.character).sort(), ['archetype', 'focusSkill', 'ratings', 'signatureSkill']);
  assert.deepEqual(context.character.ratings.conceptualization, state.character.ratings.conceptualization);
  assert.equal(context.character.signatureSkill, 'logic');
  assert.equal(Object.hasOwn(context, 'assessments'), false);
  assert.equal(JSON.stringify(context).includes('Исходный результат'), false);
  assert.equal(context.characterCatalog.length, 24);
  assert.ok(context.characterCatalog.find(skill => skill.id === 'conceptualization').practice.includes('три решения'));
  assert.equal(Object.hasOwn(context.character, 'trainingTasks'), false);
  assert.equal(Object.hasOwn(context.character, 'hypotheses'), false);
});

test('external results require individual selection even when the character map is included', () => {
  const state = characterState();
  for (const includeCharacter of [false, true]) {
    const context = assistantContext(state, { includeCharacter, assessmentIds: ['selected-test', 'missing', 'selected-test'], includeJournal: false });
    assert.deepEqual(context.assessments.map(item => item.id), ['selected-test']);
    assert.equal(context.assessments[0].result, state.character.assessments[0].result);
    assert.equal(JSON.stringify(context).includes('Личный результат'), false);
    assert.equal(Object.hasOwn(context, 'character'), includeCharacter);
    context.assessments[0].skillIds.push('empathy');
    assert.deepEqual(state.character.assessments[0].skillIds, ['logic']);
  }
});

test('setup defaults and character entry preserve explicit test and answer selection', () => {
  const state = characterState();
  const normal = assistantSetup(state);
  const character = assistantSetup(state, { characterMode: true });
  assert.match(normal, /name="includeCharacter">/u);
  assert.match(character, /name="includeCharacter" checked/u);
  for (const html of [normal, character]) {
    assert.doesNotMatch(html, /name="assessmentIds"[^>]*checked/u);
    assert.doesNotMatch(html, /name="answerIds"[^>]*checked/u);
    assert.match(html, /Результаты внешних тестов выбираются отдельно/u);
    assert.equal(html.includes('Личный результат'), false);
  }
});

test('character prompt explains the source contract and provides a valid editable hypothesis example', () => {
  const state = characterState();
  const context = assistantContext(state, { includeCharacter: true, includeJournal: false });
  const prompt = assistantPrompt(context);
  assert.match(prompt, /гипотез/u);
  assert.match(prompt, /Не присваивай диагноз, IQ/u);
  assert.match(prompt, /Креативность/u);
  const parsed = parseAssistantProposal(prompt.split('ОБРАЗЕЦ:')[1].split('КОНТЕКСТ:')[0].trim());
  assert.equal(parsed.ok, true, parsed.message);
  const item = parsed.proposal.items.find(item => item.action.type === 'character-hypothesis');
  assert.ok(item);
  assert.equal(item.action.source.type, 'rating');
  const accepted = applyAssistantProposal(state, parsed.proposal, [item.id], now, { context });
  assert.equal(accepted.ok, true, accepted.message);
});

test('selected answer, rating, assessment and project journal are all valid hypothesis sources', () => {
  const state = characterState();
  const context = assistantContext(state, { includeCharacter: true, answerIds: ['Q01'], assessmentIds: ['selected-test'], includeJournal: true });
  for (const source of [{ type: 'answer', id: 'Q01' }, { type: 'rating', id: 'conceptualization' }, { type: 'assessment', id: 'selected-test' }, { type: 'journal', id: state.journal[0].id }]) {
    const accepted = applyAssistantProposal(state, proposal(state, [hypothesis(source)]), ['item-1'], now, { context });
    assert.equal(accepted.ok, true, `${source.type}: ${accepted.message}`);
    assert.deepEqual(accepted.state.character.hypotheses[0].source, source);
    assert.deepEqual(accepted.state.character.ratings, state.character.ratings);
    assert.deepEqual(accepted.state.character.assessments, state.character.assessments);
    assert.deepEqual(accepted.state.completions, state.completions);
    assert.equal(earnedXp(accepted.state), earnedXp(state));
  }
});

test('an existing personal source excluded from the prepared context is rejected atomically', () => {
  const state = characterState();
  const context = assistantContext(state, { includeCharacter: false, answerIds: ['Q01'], assessmentIds: ['selected-test'], includeJournal: false });
  for (const source of [{ type: 'answer', id: 'Q09' }, { type: 'rating', id: 'logic' }, { type: 'assessment', id: 'private-test' }, { type: 'journal', id: state.journal[0].id }]) {
    const task = { type: 'add-task', id: 'uncommitted-step', projectId: 'project-a', title: 'Проверить одну новую идею', skillId: 'craft', minutes: 15, kind: 'once' };
    const result = rejected(state, proposal(state, [task, hypothesis(source)]), context);
    assert.match(result.message, /сначала подготовь запрос/u);
    assert.equal(state.tasks.some(task => task.id === 'uncommitted-step'), false);
  }
});

test('character hypotheses require a prepared context and a live source', () => {
  const state = characterState();
  const value = proposal(state);
  assert.match(rejected(state, value).message, /сначала подготовь запрос/u);
  const context = assistantContext(state, { includeCharacter: true });
  for (const source of [{ type: 'rating', id: 'empathy' }, { type: 'assessment', id: 'fabricated' }]) rejected(state, proposal(state, [hypothesis(source)]), context);
  rejected(state, value, { ...context, baseRevision: context.baseRevision + 1 });
});

test('accepted character items are idempotent while unapplied stale items are rejected', () => {
  const state = characterState();
  const context = assistantContext(state, { includeCharacter: true });
  const value = proposal(state, [hypothesis(), hypothesis({ type: 'rating', id: 'logic' }, 'logic-hypothesis')]);
  const first = applyAssistantProposal(state, value, ['item-1'], now, { context });
  assert.equal(first.ok, true, first.message);
  const again = applyAssistantProposal(first.state, value, ['item-1'], now, { context });
  assert.equal(again.ok, true);
  assert.equal(again.count, 0);
  assert.equal(again.state.character.hypotheses.length, 1);
  const stale = applyAssistantProposal(first.state, value, ['item-2'], now, { context });
  assert.equal(stale.ok, false);
  assert.equal(stale.state, first.state);
});

test('character proposal whitelist rejects score writes, invalid skill domains and source extensions', () => {
  const state = characterState();
  const context = assistantContext(state, { includeCharacter: true });
  const invalid = [
    { ...hypothesis(), score: 5 }, { ...hypothesis(), xp: 999 }, { ...hypothesis(), ratings: { logic: 5 } },
    { ...hypothesis(), skillId: 'craft' }, { ...hypothesis(), skillId: 'constructor' },
    { ...hypothesis(), source: { type: 'rating', id: 'logic', private: true } },
    { ...hypothesis(), source: { type: 'state', id: 'all' } },
    { type: 'character-rate', skillId: 'logic', value: 5, example: 'Подмена самооценки' },
    { type: 'add-task', id: 'wrong-domain', projectId: 'project-a', title: 'Проверить свою идею', skillId: 'logic', minutes: 15, kind: 'once' },
  ];
  for (const action of invalid) {
    const value = proposal(state, [action]);
    assert.equal(parseAssistantProposal(JSON.stringify(value)).ok, false);
    rejected(state, value, context);
  }
});

test('hypothesis preview edits text and a canonical skill while keeping its selected source', () => {
  const state = characterState();
  const value = proposal(state);
  const html = assistantPreview(state, value);
  assert.match(html, /Навык персонажа/u);
  assert.match(html, /Самооценка навыка/u);
  assert.match(html, /Концептуализация/u);
  const data = new FormData();
  data.set('item-0-text', 'Новое предположение для проверки на небольшом черновике');
  data.set('item-0-skillId', 'logic');
  data.set('item-0-kind', 'fact');
  data.set('item-0-source', 'private-test');
  const edited = editedProposal(value, data);
  assert.equal(edited.items[0].action.skillId, 'logic');
  assert.equal(edited.items[0].action.text, data.get('item-0-text'));
  assert.deepEqual(edited.items[0].action.source, value.items[0].action.source);
  assert.equal(Object.hasOwn(edited.items[0].action, 'kind'), false);
  assert.equal(parseAssistantProposal(JSON.stringify(edited)).ok, true);
});
