import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, validState, earnedXp } from '../dist/state.mjs';
import { assessmentInstrument } from '../dist/assessment-catalog.mjs';
import { assessmentResult, assessmentRun } from '../dist/assessment-core.mjs';
import { assistantContext, assistantPrompt, parseAssistantProposal, applyAssistantProposal } from '../dist/assistant-core.mjs';
import { assistantSetup, assistantPreview } from '../dist/assistant-ui.mjs';

const now = '2026-11-28T08:00:00Z';

function act(state, action) {
  const result = transition(state, action, now);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  return result.state;
}

function completedRun(state, instrumentId, runId, score = 3, selectedScale = null) {
  state = act(state, { type: 'assessment-start', instrumentId, runId });
  for (const item of assessmentInstrument(instrumentId).items.filter(item => selectedScale === null || item.scaleId === selectedScale)) {
    state = act(state, { type: 'assessment-answer', runId, itemId: item.id, value: item.reverse ? 6 - score : score });
  }
  return act(state, { type: 'assessment-finish', runId });
}

function testState() {
  let state = act(initialState(now), { type: 'character-rate', skillId: 'logic', value: 1, example: 'Прежняя ручная запись остаётся отдельно' });
  state = completedRun(state, 'mini-ipip', 'mini-completed');
  state = completedRun(state, 'game-skills', 'game-old', 2);
  state = completedRun(state, 'game-skills', 'game-current', 4);
  state = act(state, { type: 'assessment-start', instrumentId: 'mini-ipip', runId: 'mini-draft' });
  return act(state, { type: 'assessment-answer', runId: 'mini-draft', itemId: 'mini-ipip-01', value: 5 });
}

function proposal(state, source = { type: 'test', id: 'mini-completed' }) {
  return { format: 'lichnoe-delo.proposal', version: 1, proposalId: 'test-source-proposal', baseRevision: state.revision,
    items: [{ id: 'hypothesis-item', reason: 'Предположение требует проверки по работе.', action: { type: 'character-hypothesis', id: 'test-hypothesis', skillId: 'conceptualization', text: 'Этот результат можно обсудить как гипотезу и проверить на небольшом собственном черновике.', source } }] };
}

function assertNoRawAnswers(value) {
  if (!value || typeof value !== 'object') return;
  for (const [key, nested] of Object.entries(value)) {
    assert.equal(['answers', 'items', 'answer', 'scored', 'cursor'].includes(key), false, `Raw field ${key} must not be exported`);
    assertNoRawAnswers(nested);
  }
}

test('stored test runs and personality results stay out of assistant context by default', () => {
  const state = testState();
  const context = assistantContext(state, { projectId: null, includeJournal: false });
  assert.equal(Object.hasOwn(context, 'tests'), false);
  assert.equal(Object.hasOwn(context, 'character'), false);
  assert.equal(Object.hasOwn(context, 'characterCatalog'), false);
  const raw = JSON.stringify(context);
  for (const privateValue of ['mini-completed', 'game-current', 'mini-draft', 'neuroticism', 'Прежняя ручная']) assert.equal(raw.includes(privateValue), false, privateValue);
});

test('explicit test selection exports only chosen completed scores, source and coverage without raw answers', () => {
  const state = testState();
  const context = assistantContext(state, { projectId: null, testRunIds: ['mini-completed', 'mini-completed', 'mini-draft', 'missing'] });
  assert.deepEqual(context.tests.map(result => result.id), ['mini-completed']);
  const result = context.tests[0];
  assert.equal(result.instrumentId, 'mini-ipip');
  assert.equal(result.instrumentVersion, 1);
  assert.equal(result.kind, 'traits');
  assert.equal(result.completedAt, new Date(now).toISOString());
  assert.equal(result.answered, 20);
  assert.equal(result.total, 20);
  assert.equal(result.complete, true);
  assert.equal(result.sourceUrl, 'https://ipip.ori.org/MiniIPIPKey.htm');
  assert.match(result.translationNote, /не проходил отдельной психометрической валидации/u);
  assert.equal(result.scales.length, 5);
  assert.ok(result.scales.every(scale => scale.score === 3 && scale.sum === 12 && scale.answered === 4 && scale.expected === 4));
  assertNoRawAnswers(context.tests);
  assert.equal(JSON.stringify(context).includes('game-current'), false);
  assert.equal(Object.hasOwn(context, 'character'), false);
});

test('a draft cannot be exported or used as a test source', () => {
  const state = testState();
  const context = assistantContext(state, { projectId: null, testRunIds: ['mini-draft'] });
  assert.equal(Object.hasOwn(context, 'tests'), false);
  const before = structuredClone(state);
  const result = applyAssistantProposal(state, proposal(state, { type: 'test', id: 'mini-draft' }), ['hypothesis-item'], now, { context });
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  assert.deepEqual(state, before);
});

test('a completed partial result preserves null scales and precise response coverage', () => {
  const state = completedRun(initialState(now), 'mini-ipip', 'partial-mini', 5, 'extraversion');
  const context = assistantContext(state, { testRunIds: ['partial-mini'] });
  const result = context.tests[0];
  assert.equal(result.complete, false);
  assert.equal(result.answered, 4);
  assert.equal(result.processed, 4);
  assert.equal(result.total, 20);
  assert.equal(result.scales.find(scale => scale.id === 'extraversion').score, 5);
  assert.ok(result.scales.filter(scale => scale.id !== 'extraversion').every(scale => scale.score === null && scale.sum === null && scale.answered === 0 && scale.expected === 4));
  assertNoRawAnswers(result);
});

test('selected completed test is a valid hypothesis source without modifying its immutable answers or rewards', () => {
  const state = testState();
  const context = assistantContext(state, { testRunIds: ['mini-completed'] });
  const value = proposal(state);
  assert.equal(parseAssistantProposal(JSON.stringify(value)).ok, true);
  const before = structuredClone(state.assessments);
  const result = applyAssistantProposal(state, value, ['hypothesis-item'], now, { context });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(result.state.character.hypotheses[0].source, { type: 'test', id: 'mini-completed' });
  assert.deepEqual(result.state.assessments, before);
  assert.deepEqual(result.state.character.ratings, state.character.ratings);
  assert.equal(earnedXp(result.state), earnedXp(state));
  assert.deepEqual(result.state.completions, state.completions);
  const replay = applyAssistantProposal(result.state, value, ['hypothesis-item'], now, { context });
  assert.equal(replay.ok, true);
  assert.equal(replay.count, 0);
});

test('existing but unselected test source rejects the whole selected proposal batch', () => {
  const state = testState();
  const context = assistantContext(state, { testRunIds: ['game-current'] });
  const value = proposal(state);
  value.items.unshift({ id: 'project-item', reason: 'Дело не должно сохраниться отдельно от отклонённой гипотезы.', action: { type: 'save-project', id: 'uncommitted-project', title: 'Небольшая проверка идеи', why: 'Проверить свой интерес', doneCriteria: 'Есть черновик и наблюдение' } });
  const before = structuredClone(state);
  const result = applyAssistantProposal(state, value, ['project-item', 'hypothesis-item'], now, { context });
  assert.equal(result.ok, false);
  assert.match(result.message, /сначала подготовь запрос/u);
  assert.equal(result.state, state);
  assert.deepEqual(state, before);
});

test('character opt-in exports merged computed ratings with provenance but no unchecked personality test', () => {
  const state = testState();
  const context = assistantContext(state, { includeCharacter: true });
  assert.equal(context.character.ratings.logic.value, 4);
  assert.equal(context.character.ratings.logic.source, 'test');
  assert.equal(context.character.ratings.logic.runId, 'game-current');
  assert.equal(context.character.ratings.logic.answered, 2);
  assert.equal(context.character.ratings.logic.expected, 2);
  assert.equal(Object.hasOwn(context, 'tests'), false);
  assert.equal(JSON.stringify(context).includes('neuroticism'), false);
  assert.equal(JSON.stringify(context).includes('mini-completed'), false);
  assertNoRawAnswers(context.character);
  assert.equal(state.character.ratings.logic.value, 1);
  const result = applyAssistantProposal(state, proposal(state, { type: 'rating', id: 'logic' }), ['hypothesis-item'], now, { context });
  assert.equal(result.ok, true, result.message);
});

test('active result changes do not replace explicitly selected historic test results or mutate exported clones', () => {
  const state = testState();
  const oldRun = structuredClone(assessmentRun(state, 'game-old'));
  const context = assistantContext(state, { testRunIds: ['game-old'] });
  assert.ok(context.tests[0].scales.every(scale => scale.score === 2));
  context.tests[0].scales[0].score = 5;
  assert.equal(assessmentResult(state, 'game-old').scales[0].score, 2);
  assert.deepEqual(assessmentRun(state, 'game-old'), oldRun);
  const oldProposal = proposal(state, { type: 'test', id: 'game-old' });
  const changed = act(state, { type: 'assessment-use', instrumentId: 'game-skills', runId: 'game-old' });
  assert.equal(applyAssistantProposal(changed, oldProposal, ['hypothesis-item'], now, { context }).ok, false);
  const freshContext = assistantContext(changed, { testRunIds: ['game-current'] });
  assert.ok(freshContext.tests[0].scales.every(scale => scale.score === 4));
  const accepted = applyAssistantProposal(changed, proposal(changed, { type: 'test', id: 'game-current' }), ['hypothesis-item'], now, { context: freshContext });
  assert.equal(accepted.ok, true, accepted.message);
  assert.deepEqual(accepted.state.assessments, changed.assessments);
});

test('test choices are unchecked, list only completed runs and preserve read-only hypothesis source labels', () => {
  const state = testState();
  for (const options of [{}, { characterMode: true }, { lifeMode: true }]) {
    const html = assistantSetup(state, options);
    assert.equal((html.match(/name="testRunIds"/gu) || []).length, 3);
    assert.doesNotMatch(html, /name="testRunIds"[^>]*checked/u);
    assert.equal(html.includes('mini-draft'), false);
    assert.match(html, /Отдельные ответы на вопросы и черновики остаются здесь/u);
  }
  const preview = assistantPreview(state, proposal(state));
  assert.match(preview, /Тестовое прохождение/u);
  assert.match(preview, /mini-completed/u);
  assert.doesNotMatch(preview, /name="[^"]*source/u);
  const context = assistantContext(state, { testRunIds: ['mini-completed'] });
  const prompt = assistantPrompt(context);
  assert.match(prompt, /Результат теста остаётся самоотчётом/u);
  assert.match(prompt, /не измеряет IQ или физическую работоспособность/u);
  assert.match(prompt, /answer\/rating\/assessment\/test\/journal/u);
  const parsed = parseAssistantProposal(prompt.split('ОБРАЗЕЦ:')[1].split('КОНТЕКСТ:')[0].trim());
  assert.equal(parsed.ok, true, parsed.message);
  const item = parsed.proposal.items.find(item => item.action.type === 'character-hypothesis');
  assert.deepEqual(item.action.source, { type: 'test', id: 'mini-completed' });
  assert.equal(applyAssistantProposal(state, parsed.proposal, [item.id], now, { context }).ok, true);
});

test('test-backed hypotheses cannot write scores, answers, active runs or source extensions', () => {
  const state = testState();
  const base = proposal(state).items[0].action;
  for (const action of [
    { ...base, score: 5 }, { ...base, answers: {} },
    { ...base, source: { type: 'test', id: 'mini-completed', score: 5 } },
    { type: 'assessment-use', instrumentId: 'game-skills', runId: 'game-old' },
    { type: 'assessment-answer', runId: 'mini-draft', itemId: 'mini-ipip-01', value: 5 },
  ]) {
    const value = proposal(state);
    value.items[0].action = action;
    assert.equal(parseAssistantProposal(JSON.stringify(value)).ok, false);
  }
});
