import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, earnedXp } from '../dist/state.mjs';
import { initialLife, lifeTransition, validLife } from '../dist/life-core.mjs';
import { assistantContext, assistantPrompt, parseAssistantProposal, applyAssistantProposal } from '../dist/assistant-core.mjs';
import { assistantSetup } from '../dist/assistant-ui.mjs';

const now = '2026-11-28T08:00:00Z';

function act(state, action) {
  const result = transition(state, action, now);
  assert.equal(result.ok, true, result.message);
  return result.state;
}

function lifeAct(state, action) {
  const result = lifeTransition(state, action, now);
  assert.equal(result.ok, true, result.message);
  assert.equal(validLife(result.life), true);
  return { ...state, life: result.life };
}

function lifeState() {
  let state = initialState(now);
  state = act(state, { type: 'save-project', id: 'project-work', title: 'Проверить свою идею', why: 'Найти подходящее дело', doneCriteria: 'Сохранён черновик и вывод о следующем шаге', status: 'active' });
  state = act(state, { type: 'save-project', id: 'private-project', title: 'Личная цель вне выбранного дела', why: 'Личное основание другого дела', doneCriteria: 'Личный критерий другого дела', status: 'active' });
  state.life = initialLife();
  state = lifeAct(state, { type: 'life-rate', sphereId: 'work', name: 'Мои проекты', score: 0, target: 7, importance: 5, intent: 'Попробовать работу над своей идеей', note: 'Выбранная заметка о текущей работе', mode: 'support' });
  state = lifeAct(state, { type: 'life-rate', sphereId: 'hobbies', score: null, target: null, note: 'Выбранная сфера без оценки' });
  state = lifeAct(state, { type: 'life-rate', sphereId: 'relationships', score: 2, target: 4, note: 'Невыбранная личная заметка отношений' });
  state = lifeAct(state, { type: 'life-interest', interestId: 'creative', value: 5, note: 'Хочу придумывать идеи своих продуктов' });
  state = lifeAct(state, { type: 'life-interest', interestId: 'enterprise', value: null, note: 'Пока не оценивал запуск проектов' });
  state = lifeAct(state, { type: 'life-interest', interestId: 'social', value: 4, note: 'Невыбранная личная заметка интереса' });
  state = lifeAct(state, { type: 'life-focus', sphereId: 'relationships', projectId: 'private-project', reviewOn: '2026-12-10' });
  state = lifeAct(state, { type: 'life-snapshot', id: 'private-snapshot' });
  return state;
}

function promptExample(context) {
  const raw = assistantPrompt(context).split('ОБРАЗЕЦ:')[1].split('КОНТЕКСТ:')[0].trim();
  const result = parseAssistantProposal(raw);
  assert.equal(result.ok, true, result.message);
  return result.proposal;
}

test('default and legacy contexts omit life data and all private sphere or interest notes', () => {
  for (const state of [initialState(now), lifeState()]) {
    const context = assistantContext(state, { projectId: null, includeJournal: false });
    assert.equal(Object.hasOwn(context, 'life'), false);
    assert.equal(Object.hasOwn(context, 'characterCatalog'), false);
    const raw = JSON.stringify(context);
    for (const privateText of ['Выбранная заметка', 'Невыбранная личная', 'Хочу придумывать', 'private-project', 'private-snapshot']) assert.equal(raw.includes(privateText), false, privateText);
  }
});

test('only selected merged spheres are exported with zero distinct from unknown', () => {
  const state = lifeState();
  const context = assistantContext(state, { projectId: null, lifeSphereIds: ['work', 'hobbies', 'work', 'constructor', 'missing'] });
  assert.deepEqual(context.life.areas.map(area => area.id), ['work', 'hobbies']);
  const [work, hobbies] = context.life.areas;
  assert.equal(work.name, 'Мои проекты');
  assert.equal(work.score, 0);
  assert.equal(work.target, 7);
  assert.equal(work.importance, 5);
  assert.equal(work.intent, 'Попробовать работу над своей идеей');
  assert.equal(work.mode, 'support');
  assert.equal(hobbies.score, null);
  assert.equal(hobbies.target, null);
  assert.equal(hobbies.importance, null);
  assert.deepEqual(context.life.interests, []);
  assert.equal(Object.hasOwn(context.life, 'focus'), false);
  const raw = JSON.stringify(context);
  for (const privateText of ['Невыбранная личная', 'private-project', 'private-snapshot', 'projectAreas', 'snapshots']) assert.equal(raw.includes(privateText), false, privateText);
});

test('interest export contains selected self-reports and only their public skill bindings', () => {
  const state = lifeState();
  const context = assistantContext(state, { projectId: null, lifeInterestIds: ['creative', 'creative', 'enterprise', 'missing'] });
  assert.deepEqual(context.life.areas, []);
  assert.deepEqual(context.life.interests.map(item => item.id), ['creative', 'enterprise']);
  assert.equal(context.life.interests[0].value, 5);
  assert.equal(context.life.interests[1].value, null);
  assert.equal(context.life.interests[0].note, 'Хочу придумывать идеи своих продуктов');
  assert.ok(context.life.interests[0].example.length > 0);
  const selectedIds = new Set(context.life.interests.flatMap(item => item.skillIds));
  assert.deepEqual(new Set(context.characterCatalog.map(item => item.id)), selectedIds);
  assert.equal(Object.hasOwn(context, 'character'), false);
  assert.equal(Object.hasOwn(context, 'assessments'), false);
  assert.equal(JSON.stringify(context).includes('Невыбранная личная'), false);
  context.life.interests[0].skillIds.push('logic');
  const again = assistantContext(state, { projectId: null, lifeInterestIds: ['creative'] });
  assert.equal(again.life.interests[0].skillIds.includes('logic'), false);
});

test('unselected focus and linked goal stay private even when another sphere is exported', () => {
  const state = lifeState();
  const context = assistantContext(state, { projectId: 'project-work', lifeSphereIds: ['work'], lifeInterestIds: ['creative'] });
  assert.equal(Object.hasOwn(context.life, 'focus'), false);
  assert.equal(JSON.stringify(context).includes('private-project'), false);
  assert.equal(JSON.stringify(context).includes('Личная цель вне'), false);
  const selectedSphere = assistantContext(state, { projectId: 'project-work', lifeSphereIds: ['relationships'] });
  assert.deepEqual(selectedSphere.life.focus, { sphereId: 'relationships', reviewOn: '2026-12-10', projectId: null });
  assert.equal(JSON.stringify(selectedSphere).includes('private-project'), false);
  const selectedBoth = assistantContext(state, { projectId: 'private-project', lifeSphereIds: ['relationships'] });
  assert.deepEqual(selectedBoth.life.focus, state.life.focus);
  assert.equal(selectedBoth.project.title, 'Личная цель вне выбранного дела');
  assert.deepEqual(Object.keys(selectedBoth.life.focus).sort(), ['projectId', 'reviewOn', 'sphereId']);
});

test('unknown selected spheres remain unknown without drawing a focus or personal profile', () => {
  const state = initialState(now);
  const context = assistantContext(state, { lifeSphereIds: ['work'], lifeInterestIds: ['creative'] });
  assert.equal(context.life.areas[0].score, null);
  assert.equal(context.life.areas[0].target, null);
  assert.equal(context.life.interests[0].value, null);
  assert.equal(Object.hasOwn(context.life, 'focus'), false);
  assert.equal(Object.hasOwn(context, 'character'), false);
  assert.equal(Object.hasOwn(context, 'assessments'), false);
});

test('life mode explains selection and leaves every sphere and interest unchecked', () => {
  const state = lifeState();
  for (const options of [{}, { lifeMode: true }, { characterMode: true }]) {
    const html = assistantSetup(state, options);
    assert.equal((html.match(/name="lifeSphereIds"/gu) || []).length, 8);
    assert.equal((html.match(/name="lifeInterestIds"/gu) || []).length, 6);
    assert.doesNotMatch(html, /name="lifeSphereIds"[^>]*checked/u);
    assert.doesNotMatch(html, /name="lifeInterestIds"[^>]*checked/u);
    assert.match(html, /Сейчас: 0\/10/u);
    assert.match(html, /Сейчас: не оценено/u);
    assert.match(html, /История колеса остаётся здесь/u);
  }
  const html = assistantSetup(state, { lifeMode: true });
  assert.match(html, /сферами жизни и целями/u);
  assert.match(html, /до трёх посильных действий/u);
  assert.doesNotMatch(html, /name="includeCharacter" checked/u);
});

test('life prompt connects interests to goals without treating satisfaction as ability', () => {
  const context = assistantContext(lifeState(), { projectId: null, lifeSphereIds: ['work'], lifeInterestIds: ['creative'] });
  const prompt = assistantPrompt(context);
  assert.match(prompt, /связать мои выбранные интересы/u);
  assert.match(prompt, /В reason и why объясни/u);
  assert.match(prompt, /«мне нравится», а не «я умею»/u);
  assert.match(prompt, /не измеряет здоровье, IQ, способность/u);
  assert.match(prompt, /не назначай его автоматически по наименьшему баллу/u);
  assert.match(prompt, /не являются допустимыми источниками character-hypothesis/u);
  assert.equal(prompt.includes('Невыбранная личная'), false);
  const example = promptExample(context);
  assert.equal(example.items.some(item => item.action.type === 'character-hypothesis'), false);
});

test('life proposals use the existing project and task actions without writing focus, scores or rewards', () => {
  const state = lifeState();
  const context = assistantContext(state, { projectId: null, lifeSphereIds: ['work'], lifeInterestIds: ['creative'] });
  const example = promptExample(context);
  const result = applyAssistantProposal(state, example, example.items.map(item => item.id), now, { context });
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(result.state.life, state.life);
  assert.deepEqual(result.state.character, state.character);
  assert.equal(earnedXp(result.state), earnedXp(state));
  assert.deepEqual(result.state.completions, state.completions);
  assert.ok(result.state.projects.some(project => project.id === 'project-new'));
  for (const action of [
    { type: 'life-focus', sphereId: 'work', projectId: 'project-work' },
    { type: 'life-rate', sphereId: 'work', score: 10 },
    { type: 'life-interest', interestId: 'creative', value: 5 },
    { type: 'character-hypothesis', id: 'from-interest', skillId: 'conceptualization', text: 'Нельзя подменить интерес подтверждением способности', source: { type: 'interest', id: 'creative' } },
  ]) {
    const forged = { ...example, items: [{ id: 'forged', reason: 'Недопустимое изменение', action }] };
    assert.equal(parseAssistantProposal(JSON.stringify(forged)).ok, false);
  }
});

test('ordinary task prompt examples remain valid with and without the new life state', () => {
  for (const state of [initialState(now), lifeState()]) {
    const context = assistantContext(state, { projectId: null });
    const example = promptExample(context);
    const result = applyAssistantProposal(state, example, example.items.map(item => item.id), now, { context });
    assert.equal(result.ok, true, result.message);
  }
});
