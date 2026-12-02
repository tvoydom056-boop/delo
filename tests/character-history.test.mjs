import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, validState, totalXp, dayKey, loadProgress, saveProgress, exportBackup, parseBackup, importProgress, STORAGE_KEY } from '../dist/state.mjs';
import { characterProgress, validCharacter } from '../dist/character-core.mjs';
import { characterLinkForm } from '../dist/character-ui.mjs';
import { journeyResultStrength } from '../dist/journey-core.mjs';

const firstDay = '2026-11-27T08:00:00Z';
const secondDay = '2026-11-28T08:00:00Z';
const thirdDay = '2026-11-29T08:00:00Z';
const taskId = 'daily-investigation';
const resultKey = time => `${dayKey(time)}:${taskId}`;
const memoryStorage = raw => {
  const values = new Map(raw === undefined ? [] : [[STORAGE_KEY, raw]]);
  return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};

function act(state, action, time = firstDay) {
  const before = structuredClone(state);
  const result = transition(state, action, time);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  assert.deepEqual(state, before, 'An action must not mutate the input profile');
  assert.equal(result.state.revision, state.revision + 1);
  return result.state;
}

function started(skillId = null) {
  let state = act(initialState(firstDay), { type: 'save-answer', questionId: 'Q01', answer: { text: 'Проверяю объяснения на собственных примерах' } });
  state = act(state, { type: 'add-task', id: taskId, title: 'Проверить одно объяснение', skillId: 'attention', minutes: 15, xp: 15, kind: 'daily' });
  return skillId ? relink(state, skillId) : state;
}

const relink = (state, skillId, time = firstDay) => act(state, { type: 'character-link-task', taskId, skillId }, time);
const complete = (state, time = firstDay) => act(state, { type: 'complete', taskId, note: 'Проверил объяснение на новом примере', actualMinutes: 12, durationSource: 'manual' }, time);
const linkResult = (state, time, skillId) => act(state, { type: 'character-link-result', completionKey: resultKey(time), skillId }, time);
const history = state => {
  const { character, revision, ...rest } = state;
  return rest;
};

test('relinking an existing template preserves its history and assigns the next day to the new skill', () => {
  let state = complete(complete(started('logic')), secondDay);
  const before = structuredClone(state);
  state = relink(state, 'empathy', thirdDay);
  assert.deepEqual(history(state), history(before), 'Answers, journal and completion snapshots must remain unchanged');
  assert.equal(state.character.resultLinks[resultKey(firstDay)], 'logic');
  assert.equal(state.character.resultLinks[resultKey(secondDay)], 'logic');
  assert.equal(characterProgress(state, 'logic').count, 2);
  assert.equal(characterProgress(state, 'empathy').count, 0);
  assert.equal(totalXp(state), 30);
  state = complete(state, thirdDay);
  assert.equal(characterProgress(state, 'logic').count, 2);
  assert.equal(characterProgress(state, 'empathy').count, 1);
  assert.equal(totalXp(state), 45);
  assert.deepEqual(state.completions.slice(0, 2), before.completions);
});

test('the first template link keeps old unlinked results unlinked in progress and displayed history', () => {
  let state = complete(started());
  const before = structuredClone(state);
  state = relink(state, 'logic', secondDay);
  assert.equal(Object.hasOwn(state.character.resultLinks, resultKey(firstDay)), true);
  assert.equal(state.character.resultLinks[resultKey(firstDay)], null);
  assert.deepEqual(history(state), history(before));
  assert.equal(characterProgress(state, 'logic').count, 0);
  assert.equal(journeyResultStrength(state, state.completions[0]), null);
  const options = characterLinkForm(state, 'logic').split('<select')[1].split('</select>')[0];
  assert.equal(options.includes('Логика'), false, 'The form must respect an explicitly unlinked historical result');
  state = complete(state, secondDay);
  assert.equal(characterProgress(state, 'logic').count, 1);
  assert.equal(characterProgress(state, 'logic').results[0].day, dayKey(secondDay));
  assert.equal(totalXp(state), 30);
});

test('multiple template changes preserve explicit result overrides and each previous skill', () => {
  let state = linkResult(complete(started('logic')), firstDay, 'conceptualization');
  state = relink(state, 'empathy', secondDay);
  state = complete(state, secondDay);
  state = relink(state, 'perception', secondDay);
  state = relink(state, 'rhetoric', thirdDay);
  state = complete(state, thirdDay);
  assert.equal(state.character.resultLinks[resultKey(firstDay)], 'conceptualization');
  assert.equal(state.character.resultLinks[resultKey(secondDay)], 'empathy');
  assert.deepEqual(['logic', 'conceptualization', 'empathy', 'perception', 'rhetoric'].map(skillId => characterProgress(state, skillId).count), [0, 1, 1, 0, 1]);
  const before = structuredClone(state);
  state = linkResult(state, firstDay, 'logic');
  assert.equal(characterProgress(state, 'logic').count, 1);
  assert.equal(characterProgress(state, 'conceptualization').count, 0);
  assert.equal(characterProgress(state, 'empathy').count, 1);
  assert.equal(characterProgress(state, 'rhetoric').count, 1);
  assert.deepEqual(history(state), history(before), 'An explicit historical correction must not rewrite the result or award XP');
  assert.equal(totalXp(state), 45);
});

test('legacy implicit links load without writes and remain attributed after a template change', () => {
  const original = complete(started('logic'));
  assert.deepEqual(original.character.resultLinks, {});
  const raw = JSON.stringify(original), storage = memoryStorage(raw);
  const loaded = loadProgress(storage, secondDay);
  assert.equal(loaded.safeToSave, true);
  assert.equal(storage.getItem(STORAGE_KEY), raw);
  assert.deepEqual(loaded.state, original);
  assert.equal(characterProgress(loaded.state, 'logic').count, 1);
  const changed = relink(loaded.state, 'empathy', secondDay);
  assert.equal(characterProgress(changed, 'logic').count, 1);
  assert.equal(characterProgress(changed, 'empathy').count, 0);
  assert.deepEqual(history(changed), history(original));
});

test('an explicitly unlinked result survives save, reload, export and restore', () => {
  const state = relink(complete(started()), 'logic', secondDay);
  const storage = memoryStorage();
  assert.equal(saveProgress(storage, state).ok, true);
  const loaded = loadProgress(storage, secondDay);
  assert.deepEqual(loaded.state, state);
  const exported = exportBackup(state, secondDay), parsed = parseBackup(exported);
  assert.equal(parsed.ok, true, parsed.message);
  assert.deepEqual(parsed.state, state);
  const restored = importProgress(memoryStorage(), initialState(secondDay), exported);
  assert.equal(restored.ok, true, restored.message);
  assert.deepEqual(restored.state, state);
  assert.equal(characterProgress(restored.state, 'logic').count, 0);
  assert.equal(restored.state.character.resultLinks[resultKey(firstDay)], null);
  assert.equal(totalXp(restored.state), 15);
});

test('historical null is valid while malformed links cannot replace a saved profile', () => {
  const state = relink(complete(started()), 'logic', secondDay);
  assert.equal(validCharacter(state.character), true);
  for (const value of [undefined, 0, false, '', 'unknown-skill', {}, []]) {
    const character = { ...state.character, resultLinks: { ...state.character.resultLinks, [resultKey(firstDay)]: value } };
    assert.equal(validCharacter(character), false);
    const storage = memoryStorage(JSON.stringify(state)), previous = storage.getItem(STORAGE_KEY);
    assert.equal(saveProgress(storage, { ...state, character }).ok, false);
    assert.equal(storage.getItem(STORAGE_KEY), previous);
  }
  assert.equal(validCharacter({ ...state.character, trainingTasks: { [taskId]: null } }), false, 'Only historical links may explicitly be unlinked');
});

test('undo and redo retain the same historical result identity without duplicating XP', () => {
  for (const explicitSkill of [null, 'perception']) {
    let state = complete(started('logic'));
    if (explicitSkill) state = linkResult(state, firstDay, explicitSkill);
    state = relink(state, 'empathy');
    const expectedSkill = explicitSkill || 'logic', journal = structuredClone(state.journal);
    state = act(state, { type: 'undo', taskId, day: dayKey(firstDay) });
    assert.equal(characterProgress(state, expectedSkill).count, 0);
    assert.equal(characterProgress(state, 'empathy').count, 0);
    assert.equal(totalXp(state), 0);
    assert.deepEqual(state.journal, journal);
    state = complete(state);
    assert.equal(state.completions.length, 1);
    assert.equal(state.journal.length, 1);
    assert.equal(state.journal[0].id, journal[0].id);
    assert.equal(characterProgress(state, expectedSkill).count, 1);
    assert.equal(characterProgress(state, 'empathy').count, 0);
    assert.equal(totalXp(state), 15);
    const duplicate = transition(state, { type: 'complete', taskId, note: 'Повторная отметка того же результата' }, firstDay);
    assert.equal(duplicate.ok, false);
    assert.equal(duplicate.state, state);
  }
});

test('removing a template preserves frozen history and its ID cannot replace an existing result', () => {
  let state = relink(complete(started('logic')), 'empathy', secondDay);
  const before = structuredClone(state.completions), journal = structuredClone(state.journal);
  state = act(state, { type: 'remove-task', taskId }, secondDay);
  assert.equal(state.tasks.some(task => task.id === taskId), false);
  assert.deepEqual(state.completions, before);
  assert.deepEqual(state.journal, journal);
  assert.equal(characterProgress(state, 'logic').count, 1);
  assert.equal(characterProgress(state, 'empathy').count, 0);
  const reused = transition(state, { type: 'add-task', id: taskId, title: 'Другое действие с прежним ID', skillId: 'body', minutes: 10, xp: 10, kind: 'daily' }, secondDay);
  assert.equal(reused.ok, false);
  assert.equal(reused.state, state);
  const parsed = parseBackup(exportBackup(state, secondDay));
  assert.equal(parsed.ok, true, parsed.message);
  assert.equal(characterProgress(parsed.state, 'logic').count, 1);
  assert.equal(totalXp(parsed.state), 15);
});
