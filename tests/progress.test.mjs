import test from 'node:test';
import assert from 'node:assert/strict';
import { withLegacyPractices } from './helpers/legacy-practices.mjs';
import { initialState, transition, skillXp, totalXp, demoXp, developmentPoints, dayKey, isCompleted, loadProgress, saveProgress, validState, STORAGE_KEY, LEGACY_STORAGE_KEY, migrateLegacy, safeUrl } from '../dist/state.mjs';

const now = '2026-11-27T08:00:00Z';
const nextDay = '2026-11-28T08:00:00Z';
const memoryStorage = () => {
  const memory = new Map();
  return { memory, getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
};
function previousState() {
  return { version: 1, createdAt: now, tasks: [{ id: 'project', title: '25 минут над проектом', skillId: 'attention', xp: 20, minutes: 25, custom: false, createdDay: dayKey(now) }],
    completions: [], checks: { attention: { note: 'Собрал один экран, проверил результат и записал следующий шаг.', criteria: [true, true, true], passedAt: now, source: 'self-report' } }, perks: ['sight'], activeTitle: 'sight', goal: 'Закончить личный проект' };
}

test('one completion awards its own skill once and undo restores earned XP', () => {
  const original = withLegacyPractices(initialState(now));
  const done = transition(original, { type: 'complete', taskId: 'project' }, now).state;
  assert.equal(skillXp(done, 'attention'), 20);
  assert.equal(skillXp(done, 'body'), 0);
  assert.equal(totalXp(original), 0);
  assert.equal(demoXp(original), 0);
  assert.equal(transition(done, { type: 'complete', taskId: 'project' }, now).state, done);
  const undone = transition(done, { type: 'undo', taskId: 'project' }, now).state;
  assert.equal(totalXp(undone), 0);
  assert.equal(transition(undone, { type: 'complete', taskId: 'project' }, now).state.completions.length, 1);
});

test('Baku midnight starts a new list without losing yesterday experience', () => {
  assert.equal(dayKey('2026-11-27T19:59:59Z'), '2026-11-27');
  assert.equal(dayKey('2026-11-27T20:00:00Z'), '2026-11-28');
  let state = transition(withLegacyPractices(initialState(now)), { type: 'complete', taskId: 'walk' }, now).state;
  assert.equal(isCompleted(state, 'walk', nextDay), false);
  state = transition(state, { type: 'complete', taskId: 'walk' }, nextDay).state;
  assert.equal(skillXp(state, 'body'), 20);
  assert.equal(state.completions.length, 2);
});

test('stale daily controls cannot award or revoke experience after midnight', () => {
  const first = transition(withLegacyPractices(initialState(now)), { type: 'complete', taskId: 'walk', day: dayKey(now) }, now).state;
  assert.equal(first.completions.length, 1);
  assert.equal(totalXp(first), 10);
  assert.equal(transition(first, { type: 'complete', taskId: 'walk', day: dayKey(now) }, nextDay).state, first);
  const second = transition(first, { type: 'complete', taskId: 'walk', day: dayKey(nextDay) }, nextDay).state;
  assert.equal(second.completions.length, 2);
  assert.equal(totalXp(second), 20);
  assert.equal(transition(second, { type: 'undo', taskId: 'walk', day: dayKey(now) }, nextDay).state, second);
});

test('removing a custom template preserves historical XP and time snapshots', () => {
  let state = transition(initialState(now), { type: 'add-task', id: 'new', title: 'Своя практика', skillId: 'craft', xp: 15, minutes: 15 }, now).state;
  state = transition(state, { type: 'complete', taskId: 'new', actualMinutes: 12, durationSource: 'manual' }, now).state;
  assert.equal(transition(state, { type: 'remove-task', taskId: 'new' }, now).state, state);
  state = transition(state, { type: 'remove-task', taskId: 'new' }, nextDay).state;
  assert.equal(state.tasks.some(task => task.id === 'new'), false);
  assert.equal(skillXp(state, 'craft'), 15);
  assert.equal(state.completions[0].plannedMinutes, 15);
  assert.equal(state.completions[0].actualMinutes, 12);
  assert.equal(validState(state), true);
});

test('custom tasks reject arbitrary rewards, time and duplicate IDs', () => {
  const input = { type: 'add-task', id: 'new', title: 'Своя практика', skillId: 'craft', xp: 20, minutes: 25 };
  const added = transition(initialState(now), { ...input, id: 'project' }, now);
  assert.equal(added.ok, true, added.message);
  const state = added.state;
  for (const change of [{ xp: 999 }, { skillId: 'unknown' }, { minutes: 0 }, { minutes: 7.5 }, { id: 'project' }, { title: 'a' }]) assert.equal(transition(state, { ...input, ...change }, now).state, state);
});

test('legacy self-check API cannot manufacture points in a new profile', () => {
  const state = initialState(now);
  assert.equal(transition(state, { type: 'pass-check', skillId: 'attention', criteria: [true, true, true], note: 'Я отметил старую проверку, но новая версия её не начисляет.' }, now).state, state);
  assert.equal(developmentPoints(state), 0);
  assert.equal(transition(state, { type: 'buy-perk', perkId: 'sight' }, now).state, state);
  assert.equal(transition(state, { type: 'select-title', perkId: 'sight' }, now).state, state);
});

test('save and reload preserve migrated checks, spent points and selected title', () => {
  const storage = memoryStorage();
  let state = migrateLegacy(previousState());
  state = transition(state, { type: 'complete', taskId: 'project' }, now).state;
  assert.equal(saveProgress(storage, state).ok, true);
  assert.deepEqual(loadProgress(storage, nextDay).state, state);
  assert.equal(totalXp(state), 20);
  assert.equal(demoXp(state), 390);
  assert.equal(developmentPoints(state), 0);
  assert.equal(state.activeTitle, 'sight');
});

test('corrupt or unknown versions are preserved instead of silently replaced', () => {
  for (const raw of ['not-json', JSON.stringify({ version: 99 }), JSON.stringify({ ...initialState(now), perks: ['sight'] })]) {
    const storage = memoryStorage();
    storage.memory.set(STORAGE_KEY, raw);
    storage.memory.set(LEGACY_STORAGE_KEY, JSON.stringify(previousState()));
    const loaded = loadProgress(storage, now);
    assert.equal(loaded.persistent, false);
    assert.equal(loaded.safeToSave, false);
    assert.equal(storage.memory.get(STORAGE_KEY), raw);
    assert.equal(totalXp(loaded.state), 0);
  }
});

test('empty, denied and temporarily full storage preserve active state', () => {
  const storage = memoryStorage();
  assert.equal(loadProgress(storage, now).persistent, true);
  assert.equal(loadProgress({ getItem: () => { throw new Error('denied'); } }, now).safeToSave, false);
  const state = initialState(now);
  assert.equal(saveProgress({ setItem: () => { throw new Error('quota'); } }, state).ok, false);
  assert.equal(saveProgress(storage, state).ok, true);
  assert.equal(STORAGE_KEY, 'lichnoe-delo.progress.v2plus');
});

test('text stays literal in the domain while unsafe artifact URLs are rejected', () => {
  let state = initialState(now);
  state = transition(state, { type: 'save-answer', questionId: 'Q02', answer: { text: '<em>Моя цель</em>', tags: ['create'] } }, now).state;
  assert.equal(state.questionnaire.answers.Q02.text, '<em>Моя цель</em>');
  for (const url of ['javascript:alert(1)', 'data:text/html,test', 'not a URL']) assert.equal(safeUrl(url), false);
  assert.equal(safeUrl('https://example.com/result'), true);
  assert.equal(safeUrl(''), true);
});

test('validation rejects duplicate completions and unearned title balances', () => {
  const state = transition(withLegacyPractices(initialState(now)), { type: 'complete', taskId: 'walk' }, now).state;
  assert.equal(validState(state), true);
  assert.equal(validState({ ...state, completions: [...state.completions, state.completions[0]] }), false);
  assert.equal(validState({ ...state, perks: ['sight'], activeTitle: 'sight' }), false);
  assert.equal(validState({ ...state, completions: [{ ...state.completions[0], actualMinutes: 20, durationSource: null }] }), false);
});
