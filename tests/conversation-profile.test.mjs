import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, validState, loadProgress, exportBackup, parseBackup, importProgress, totalXp, STORAGE_KEY } from '../dist/state.mjs';
import { characterModel } from '../dist/character-core.mjs';
import { lifeInterests } from '../dist/life-core.mjs';
import { assessmentInstrument } from '../dist/assessment-catalog.mjs';
import { assistantContext } from '../dist/assistant-core.mjs';

const now = '2026-11-29T08:00:00Z';
const later = '2026-11-30T08:00:00Z';
function act(state, action, time = now) {
  const previous = structuredClone(state), result = transition(state, action, time);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  assert.deepEqual(state, previous, 'The previous profile must not be mutated');
  return result.state;
}
function memory(raw) {
  const values = new Map([[STORAGE_KEY, raw]]), writes = [];
  return { values, writes, getItem: key => values.get(key) ?? null, setItem: (key, value) => { writes.push([key, value]); values.set(key, value); } };
}
function existingProfile() {
  let state = initialState(now);
  state = act(state, { type: 'save-project', id: 'existing-project', title: 'Моя прежняя работа', why: 'Сохранить реальный результат', doneCriteria: 'Есть готовый фрагмент и запись результата', status: 'active' });
  state = act(state, { type: 'add-task', id: 'existing-task', title: 'Сохранить прежний фрагмент', projectId: 'existing-project', skillId: 'craft', minutes: 15, xp: 15, kind: 'once' });
  state = act(state, { type: 'complete-project-step', taskId: 'existing-task', note: 'Прежний фрагмент выполнен и проверен', actualMinutes: 12 });
  state = act(state, { type: 'save-answer', questionId: 'Q02', answer: { status: 'answered', text: 'Моя сохранённая цель до временного профиля' } });
  state = act(state, { type: 'character-rate', skillId: 'logic', value: 3, example: 'Моя собственная ручная оценка с примером.' });
  state = act(state, { type: 'life-interest', interestId: 'research', value: 4, note: 'Моя прежняя ручная отметка интереса.' });
  state = act(state, { type: 'character-profile', archetype: 'Мой выбранный образ', signatureSkill: 'logic', focusSkill: 'conceptualization' });
  return state;
}
function provisional(state = existingProfile()) {
  state = act(state, { type: 'character-rate', skillId: 'conceptualization', value: 4, example: 'Гипотеза по беседе о создании собственных идей.', origin: 'conversation' });
  state = act(state, { type: 'character-rate', skillId: 'perception', value: null, example: 'По беседе пока недостаточно оснований.', origin: 'conversation' });
  state = act(state, { type: 'life-interest', interestId: 'creative', value: 5, note: 'Гипотеза по беседе: хочется придумывать свои продукты.', origin: 'conversation' });
  return act(state, { type: 'life-interest', interestId: 'enterprise', value: null, note: 'Невыбранная гипотеза о запуске проектов.', origin: 'conversation' });
}
function complete(state, instrumentId, runId, value = 3) {
  state = act(state, { type: 'assessment-start', instrumentId, runId });
  for (const item of assessmentInstrument(instrumentId).items) state = act(state, { type: 'assessment-answer', runId, itemId: item.id, value });
  return act(state, { type: 'assessment-finish', runId });
}

test('old unmarked profiles still load without a write and provisional origins survive the existing backup protocol', () => {
  const old = existingProfile(), raw = JSON.stringify(old), store = memory(raw);
  assert.equal(Object.hasOwn(old.character.ratings.logic, 'origin'), false);
  assert.equal(Object.hasOwn(old.life.interests.research, 'origin'), false);
  const loaded = loadProgress(store, now);
  assert.equal(loaded.safeToSave, true);
  assert.deepEqual(loaded.state, old);
  assert.deepEqual(store.writes, []);
  const temporary = provisional(loaded.state), backup = exportBackup(temporary, now), parsed = parseBackup(backup);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.state, temporary);
  const imported = importProgress(store, old, backup);
  assert.equal(imported.ok, true);
  assert.deepEqual(imported.state, temporary);
  assert.equal(imported.state.character.ratings.conceptualization.origin, 'conversation');
  assert.equal(imported.state.life.interests.creative.origin, 'conversation');
  assert.equal(totalXp(imported.state), 15);
  assert.deepEqual(imported.state.assessments.runs, []);
});

test('unsupported origins reject both rating and interest actions and imports without touching old data', () => {
  const state = provisional(), old = structuredClone(state);
  for (const origin of [null, 'manual', 'test', 'inferred', 'Conversation', '__proto__', 1, {}, []]) {
    for (const action of [
      { type: 'character-rate', skillId: 'logic', value: 5, example: 'Недопустимый источник', origin },
      { type: 'life-interest', interestId: 'creative', value: 1, note: 'Недопустимый источник', origin },
    ]) {
      const result = transition(state, action, now);
      assert.equal(result.ok, false);
      assert.equal(result.state, state);
    }
    for (const branch of ['rating', 'interest']) {
      const broken = structuredClone(state);
      if (branch === 'rating') broken.character.ratings.logic.origin = origin;
      else broken.life.interests.research.origin = origin;
      assert.equal(validState(broken), false);
      const invalid = JSON.stringify(broken), raw = JSON.stringify(state), store = memory(raw);
      assert.equal(parseBackup(invalid).ok, false);
      const imported = importProgress(store, state, invalid);
      assert.equal(imported.ok, false);
      assert.equal(imported.state, state);
      assert.equal(store.getItem(STORAGE_KEY), raw);
      assert.deepEqual(store.writes, []);
      const corruptStore = memory(invalid);
      assert.equal(loadProgress(corruptStore, now).safeToSave, false);
      assert.equal(corruptStore.getItem(STORAGE_KEY), invalid);
    }
  }
  assert.deepEqual(state, old);
});

test('normal manual edits replace the provisional origin while keeping other provisional entries identifiable', () => {
  let state = provisional();
  state = act(state, { type: 'character-rate', skillId: 'conceptualization', value: 2, example: 'Теперь это моя собственная оценка.' }, later);
  state = act(state, { type: 'life-interest', interestId: 'creative', value: 3, note: 'Мой собственный выбор после проверки.' }, later);
  assert.equal(Object.hasOwn(state.character.ratings.conceptualization, 'origin'), false);
  assert.equal(state.character.ratings.conceptualization.value, 2);
  assert.equal(state.character.ratings.conceptualization.updatedAt, new Date(later).toISOString());
  assert.equal(Object.hasOwn(state.life.interests.creative, 'origin'), false);
  assert.equal(state.life.interests.creative.value, 3);
  assert.equal(state.character.ratings.perception.origin, 'conversation');
  assert.equal(state.life.interests.enterprise.origin, 'conversation');
  assert.equal(totalXp(state), 15);
});

test('selective clearing removes only conversation ratings and resets only conversation interests', () => {
  let state = provisional();
  state = complete(state, 'mini-ipip', 'real-traits');
  const before = structuredClone(state);
  state = act(state, { type: 'clear-conversation-profile' }, later);
  assert.deepEqual(Object.keys(state.character.ratings), ['logic']);
  assert.deepEqual(state.character.ratings.logic, before.character.ratings.logic);
  assert.deepEqual(state.life.interests.creative, { value: null, note: '', updatedAt: null });
  assert.deepEqual(state.life.interests.enterprise, { value: null, note: '', updatedAt: null });
  assert.deepEqual(state.life.interests.research, before.life.interests.research);
  for (const field of ['questionnaire', 'profile', 'tasks', 'projects', 'completions', 'journal', 'assessments', 'legacyBase', 'perks', 'checks', 'selectedProjectId']) assert.deepEqual(state[field], before[field], field);
  for (const field of ['version', 'archetype', 'signatureSkill', 'focusSkill', 'assessments', 'hypotheses', 'trainingTasks', 'resultLinks']) assert.deepEqual(state.character[field], before.character[field], `character.${field}`);
  for (const field of ['version', 'areas', 'focus', 'projectAreas', 'snapshots']) assert.deepEqual(state.life[field], before.life[field], `life.${field}`);
  assert.equal(state.revision, before.revision + 1);
  assert.equal(totalXp(state), 15);
  const again = act(state, { type: 'clear-conversation-profile' }, later);
  assert.deepEqual(again.character, state.character);
  assert.deepEqual(again.life, state.life);
});

test('completed behavioral answers override provisional display without rewriting raw values and a retake draft keeps the real result active', () => {
  let state = provisional();
  const rawCharacter = structuredClone(state.character);
  state = act(state, { type: 'assessment-start', instrumentId: 'game-skills', runId: 'real-skills' });
  state = act(state, { type: 'assessment-answer', runId: 'real-skills', itemId: 'game-conceptualization-p', value: 1 });
  assert.equal(characterModel(state).ratings.conceptualization.value, 4);
  assert.equal(characterModel(state).ratings.conceptualization.origin, 'conversation');
  for (const item of assessmentInstrument('game-skills').items) state = act(state, { type: 'assessment-answer', runId: 'real-skills', itemId: item.id, value: 3 });
  state = act(state, { type: 'assessment-finish', runId: 'real-skills' });
  assert.equal(characterModel(state).ratings.conceptualization.value, 3);
  assert.equal(characterModel(state).ratings.conceptualization.source, 'test');
  assert.equal(Object.hasOwn(characterModel(state).ratings.conceptualization, 'origin'), false);
  assert.deepEqual(state.character, rawCharacter);
  state = act(state, { type: 'assessment-start', instrumentId: 'game-skills', runId: 'tomorrow-draft' }, later);
  state = act(state, { type: 'assessment-answer', runId: 'tomorrow-draft', itemId: 'game-conceptualization-p', value: 5 }, later);
  assert.equal(characterModel(state).ratings.conceptualization.runId, 'real-skills');
  assert.equal(characterModel(state).ratings.conceptualization.value, 3);
  state = act(state, { type: 'assessment-use', instrumentId: 'game-skills', runId: null }, later);
  assert.equal(characterModel(state).ratings.conceptualization.origin, 'conversation');
  assert.equal(characterModel(state).ratings.conceptualization.value, 4);
  assert.deepEqual(state.character, rawCharacter);
  assert.equal(totalXp(state), 15);
});

test('completed ORVIS results replace provisional interest display while leaving manual storage and a new draft intact', () => {
  let state = provisional();
  const rawLife = structuredClone(state.life);
  state = complete(state, 'orvis', 'real-interests', 1);
  assert.equal(lifeInterests(state).length, 8);
  assert.ok(lifeInterests(state).every(interest => interest.value === 1 && interest.source === 'ORVIS' && !Object.hasOwn(interest, 'origin')));
  assert.deepEqual(state.life, rawLife);
  state = act(state, { type: 'assessment-start', instrumentId: 'orvis', runId: 'interest-draft' }, later);
  state = act(state, { type: 'assessment-answer', runId: 'interest-draft', itemId: 'orvis-01', value: 5 }, later);
  assert.ok(lifeInterests(state).every(interest => interest.runId === 'real-interests' && interest.value === 1));
  state = act(state, { type: 'assessment-use', instrumentId: 'orvis', runId: null }, later);
  const restored = lifeInterests(state);
  assert.equal(restored.length, 6);
  assert.equal(restored.find(interest => interest.id === 'creative').origin, 'conversation');
  assert.equal(restored.find(interest => interest.id === 'creative').value, 5);
  assert.equal(restored.find(interest => interest.id === 'research').value, 4);
  assert.deepEqual(state.life, rawLife);
});

test('assistant exports selected conversation provenance without inventing completed test runs or disclosing unselected notes', () => {
  const state = provisional();
  const defaults = assistantContext(state, { projectId: null, includeJournal: false });
  assert.equal(Object.hasOwn(defaults, 'character'), false);
  assert.equal(Object.hasOwn(defaults, 'life'), false);
  assert.equal(Object.hasOwn(defaults, 'tests'), false);
  const context = assistantContext(state, { projectId: null, includeJournal: false, includeCharacter: true, lifeInterestIds: ['creative'], testRunIds: ['invented-run'] });
  assert.equal(context.character.ratings.conceptualization.origin, 'conversation');
  assert.equal(context.character.ratings.conceptualization.value, 4);
  assert.equal(Object.hasOwn(context.character.ratings.conceptualization, 'source'), false);
  assert.equal(Object.hasOwn(context.character.ratings.conceptualization, 'runId'), false);
  assert.equal(context.character.ratings.perception.value, null);
  assert.equal(context.life.interests.length, 1);
  assert.equal(context.life.interests[0].id, 'creative');
  assert.equal(context.life.interests[0].origin, 'conversation');
  assert.equal(Object.hasOwn(context, 'tests'), false);
  assert.equal(JSON.stringify(context).includes('Невыбранная гипотеза о запуске проектов.'), false);
  assert.deepEqual(state.assessments.runs, []);
  assert.ok(Object.values(state.assessments.active).every(runId => runId === null));
  assert.equal(totalXp(state), 15);
});
