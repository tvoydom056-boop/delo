import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, PRACTICE_TEMPLATES, transition, upgradeState, validState, totalXp, exportBackup, parseBackup } from '../dist/state.mjs';
import { withLegacyPractices } from './helpers/legacy-practices.mjs';

const now = '2026-12-02T08:00:00Z';

test('a new profile has no tasks or earned progress before an explicit choice', () => {
  const state = initialState(now);
  assert.deepEqual(state.tasks, []);
  assert.deepEqual(state.projects, []);
  assert.deepEqual(state.completions, []);
  assert.deepEqual(state.journal, []);
  assert.equal(totalXp(state), 0);
  assert.equal(validState(state), true);
  assert.deepEqual(upgradeState(state).tasks, []);
  const restored = parseBackup(exportBackup(state, now));
  assert.equal(restored.ok, true, restored.message);
  assert.deepEqual(restored.state.tasks, []);
});

test('choosing one practice template creates only that task and does not award XP', () => {
  const state = initialState(now), template = PRACTICE_TEMPLATES.find(item => item.id === 'walk');
  const added = transition(state, { ...template, type: 'add-task', id: 'chosen-walk', kind: 'daily' }, now);
  assert.equal(added.ok, true, added.message);
  assert.deepEqual(state.tasks, []);
  assert.deepEqual(added.state.tasks.map(task => task.id), ['chosen-walk']);
  assert.equal(added.state.tasks[0].title, template.title);
  assert.equal(added.state.tasks[0].xp, template.xp);
  assert.equal(totalXp(added.state), 0);
  assert.deepEqual(added.state.completions, []);
  const restored = parseBackup(exportBackup(added.state, now));
  assert.equal(restored.ok, true, restored.message);
  assert.deepEqual(restored.state.tasks, added.state.tasks);
});

test('upgrading and restoring a saved profile preserves all old starter tasks and their earned history', () => {
  const existing = withLegacyPractices(initialState(now));
  const done = transition(existing, { type: 'complete', taskId: 'project' }, now);
  assert.equal(done.ok, true, done.message);
  assert.equal(totalXp(done.state), 20);
  const tasks = structuredClone(done.state.tasks), completions = structuredClone(done.state.completions);
  assert.deepEqual(tasks.map(task => task.id), ['project', 'walk', 'explain']);
  const upgraded = upgradeState(done.state);
  assert.equal(validState(upgraded), true);
  assert.deepEqual(upgraded.tasks, tasks);
  assert.deepEqual(upgraded.completions, completions);
  const restored = parseBackup(exportBackup(upgraded, now));
  assert.equal(restored.ok, true, restored.message);
  assert.deepEqual(restored.state.tasks, tasks);
  assert.deepEqual(restored.state.completions, completions);
  assert.equal(totalXp(restored.state), 20);
});
