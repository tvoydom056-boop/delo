import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, skillXp, totalXp, developmentPoints, dayKey, isCompleted, checkStatus, loadProgress, saveProgress, validState, STORAGE_KEY } from '../dist/state.mjs';

const now = '2026-11-27T08:00:00Z';
const nextDay = '2026-11-28T08:00:00Z';
const evidence = { criteria: [true, true, true], note: 'Собрал один экран, проверил результат и записал следующий шаг.' };

test('completion awards only its skill once, undo restores exact XP', () => {
  const original = initialState(now);
  const done = transition(original, { type: 'complete', taskId: 'project' }, now).state;
  assert.equal(skillXp(done, 'attention'), 140);
  assert.equal(skillXp(done, 'body'), 70);
  assert.equal(totalXp(done), 410);
  assert.equal(totalXp(original), 390);
  assert.equal(transition(done, { type: 'complete', taskId: 'project' }, now).state, done);
  const undone = transition(done, { type: 'undo', taskId: 'project' }, now).state;
  assert.equal(totalXp(undone), 390);
  assert.equal(transition(undone, { type: 'complete', taskId: 'project' }, now).state.completions.length, 1);
});

test('Baku day boundary and next-day tasks preserve earned experience', () => {
  assert.equal(dayKey('2026-11-27T19:59:59Z'), '2026-11-27');
  assert.equal(dayKey('2026-11-27T20:00:00Z'), '2026-11-28');
  let state = transition(initialState(now), { type: 'complete', taskId: 'walk' }, now).state;
  assert.equal(isCompleted(state, 'walk', nextDay), false);
  assert.equal(transition(state, { type: 'undo', taskId: 'walk', day: '2026-11-27' }, nextDay).state, state);
  state = transition(state, { type: 'complete', taskId: 'walk' }, nextDay).state;
  assert.equal(skillXp(state, 'body'), 90);
  assert.equal(state.completions.length, 2);
});

test('a check requires practice, every criterion and meaningful evidence', () => {
  const state = initialState(now);
  for (const action of [
    { type: 'pass-check', skillId: 'body', ...evidence },
    { type: 'pass-check', skillId: 'attention', ...evidence, criteria: [true, false, true] },
    { type: 'pass-check', skillId: 'attention', ...evidence, criteria: [true, true, 'true'] },
    { type: 'pass-check', skillId: 'attention', ...evidence, note: 'готово' },
  ]) {
    assert.equal(transition(state, action, now).state, state);
  }
  assert.equal(developmentPoints(state), 0);
});

test('stale daily controls cannot award or revoke experience after midnight', () => {
  const firstDay = transition(initialState(now), { type: 'complete', taskId: 'walk', day: dayKey(now) }, now).state;
  assert.equal(transition(firstDay, { type: 'complete', taskId: 'walk', day: dayKey(now) }, nextDay).state, firstDay);
  const secondDay = transition(firstDay, { type: 'complete', taskId: 'walk', day: dayKey(nextDay) }, nextDay).state;
  assert.equal(transition(secondDay, { type: 'undo', taskId: 'walk', day: dayKey(now) }, nextDay).state, secondDay);
  assert.equal(skillXp(secondDay, 'body'), 90);
});

test('one check grants one point, buying one perk consumes it atomically', () => {
  const checked = transition(initialState(now), { type: 'pass-check', skillId: 'attention', ...evidence }, now).state;
  assert.equal(developmentPoints(checked), 1);
  assert.equal(transition(checked, { type: 'pass-check', skillId: 'attention', ...evidence }, now).state, checked);
  const bought = transition(checked, { type: 'buy-perk', perkId: 'sight' }, now).state;
  assert.equal(developmentPoints(bought), 0);
  assert.equal(bought.activeTitle, 'sight');
  assert.equal(transition(bought, { type: 'buy-perk', perkId: 'sight' }, now).state, bought);
  assert.equal(transition(bought, { type: 'buy-perk', perkId: 'voice' }, now).state, bought);
  assert.equal(transition(bought, { type: 'select-title', perkId: 'voice' }, now).state, bought);
  assert.equal(validState(bought), true);
});

test('undo does not revoke a recorded self-check or its achievement', () => {
  let state = initialState(now);
  state = transition(state, { type: 'add-task', id: 'movement', title: 'Новая практика движения', skillId: 'body', xp: 20, minutes: 20 }, now).state;
  state = transition(state, { type: 'complete', taskId: 'walk' }, now).state;
  state = transition(state, { type: 'complete', taskId: 'movement' }, now).state;
  assert.equal(skillXp(state, 'body'), 100);
  state = transition(state, { type: 'pass-check', skillId: 'body', ...evidence }, now).state;
  state = transition(state, { type: 'undo', taskId: 'walk' }, now).state;
  assert.equal(skillXp(state, 'body'), 90);
  assert.equal(checkStatus(state, 'body'), 'passed');
  assert.equal(developmentPoints(state), 1);
});

test('removing a custom template preserves historical XP snapshots', () => {
  let state = transition(initialState(now), { type: 'add-task', id: 'new', title: 'Своя практика', skillId: 'craft', xp: 15, minutes: 15 }, now).state;
  state = transition(state, { type: 'complete', taskId: 'new' }, now).state;
  assert.equal(transition(state, { type: 'remove-task', taskId: 'new' }, now).state, state);
  state = transition(state, { type: 'remove-task', taskId: 'new' }, nextDay).state;
  assert.equal(state.tasks.some(task => task.id === 'new'), false);
  assert.equal(skillXp(state, 'craft'), 155);
  assert.equal(validState(state), true);
});

test('custom tasks reject arbitrary rewards and duplicate identifiers', () => {
  const state = initialState(now);
  const input = { type: 'add-task', id: 'new', title: 'Своя практика', skillId: 'craft', xp: 20, minutes: 25 };
  assert.equal(transition(state, { ...input, xp: 999 }, now).state, state);
  assert.equal(transition(state, { ...input, skillId: 'unknown' }, now).state, state);
  assert.equal(transition(state, { ...input, minutes: 0 }, now).state, state);
  assert.equal(transition(state, { ...input, id: 'project' }, now).state, state);
});

test('save and reload retain progress, checks, purchases and selected title', () => {
  const memory = new Map();
  const storage = { getItem: key => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) };
  let state = transition(initialState(now), { type: 'complete', taskId: 'project' }, now).state;
  state = transition(state, { type: 'pass-check', skillId: 'attention', ...evidence }, now).state;
  state = transition(state, { type: 'buy-perk', perkId: 'sight' }, now).state;
  assert.equal(saveProgress(storage, state).ok, true);
  assert.deepEqual(loadProgress(storage, nextDay).state, state);
});

test('corrupt or unknown-version data is preserved, never silently overwritten', () => {
  for (const raw of ['not-json', JSON.stringify({ version: 99 }), JSON.stringify({ ...initialState(now), perks: ['sight'] })]) {
    let writes = 0;
    const storage = { getItem: () => raw, setItem: () => { writes++; } };
    const loaded = loadProgress(storage, now);
    assert.equal(loaded.persistent, false);
    assert.equal(writes, 0);
    assert.equal(totalXp(loaded.state), 390);
  }
});

test('empty and blocked storage are handled without losing the active state', () => {
  assert.equal(loadProgress({ getItem: () => null }, now).persistent, true);
  assert.equal(loadProgress({ getItem: () => { throw new Error('denied'); } }, now).persistent, false);
  const state = initialState(now);
  assert.equal(saveProgress({ setItem: () => { throw new Error('quota'); } }, state).ok, false);
  assert.equal(validState(state), true);
  assert.equal(STORAGE_KEY, 'lichnoe-delo.progress.v1');
});
