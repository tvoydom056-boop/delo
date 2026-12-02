import test from 'node:test';
import assert from 'node:assert/strict';
import { LIFE_SPHERES, LIFE_INTERESTS } from '../dist/life-catalog.mjs';
import { CHARACTER_SKILLS } from '../dist/character-catalog.mjs';
import { initialLife, validLife, lifeTransition, lifeSphere, lifeInterests, lifeGoal } from '../dist/life-core.mjs';

const now = '2026-11-28T08:00:00Z';
const later = '2026-11-29T08:00:00Z';
const sphereIds = ['work', 'relationships', 'friends', 'health', 'sport', 'hobbies', 'finances', 'growth'];
const state = () => ({ life: initialLife(), projects: [{ id: 'idea', title: 'Проверить идею', status: 'active' }, { id: 'sport', title: 'Подобрать удобный ритм', status: 'active' }], selectedProjectId: 'sport', tasks: [], completions: [], journal: [], character: { ratings: { logic: { value: 4, example: 'Проверил объяснение.' } } }, revision: 7 });
function act(current, action, time = now) {
  const before = structuredClone(current), result = lifeTransition(current, action, time);
  assert.equal(result.ok, true, result.message);
  assert.equal(validLife(result.life), true);
  assert.deepEqual(current, before, 'Life operations must not mutate the input state');
  return { ...current, life: result.life };
}
function rejected(current, action) {
  const before = structuredClone(current), result = lifeTransition(current, action, now);
  assert.equal(result.ok, false, result.message);
  assert.equal(result.life, current.life);
  assert.deepEqual(current, before);
}
const focus = { type: 'life-focus', sphereId: 'work', projectId: 'idea', reviewOn: '2026-12-05' };

test('the catalog has eight life spheres and six original interest directions with valid skill references', () => {
  assert.deepEqual(LIFE_SPHERES.map(sphere => sphere.id), sphereIds);
  assert.deepEqual(LIFE_INTERESTS.map(interest => interest.id), ['hands', 'research', 'creative', 'social', 'enterprise', 'organize']);
  assert.equal(new Set(LIFE_SPHERES.map(sphere => sphere.id)).size, 8);
  for (const sphere of LIFE_SPHERES) assert.ok(sphere.name && sphere.color && sphere.prompt);
  for (const interest of LIFE_INTERESTS) {
    assert.ok(interest.name && interest.description && interest.example);
    assert.ok(interest.skillIds.length > 0);
    assert.equal(new Set(interest.skillIds).size, interest.skillIds.length);
    assert.ok(interest.skillIds.every(id => CHARACTER_SKILLS.some(skill => skill.id === id)));
  }
});

test('initial and absent life branches are empty, independent, and do not invent scores or priorities', () => {
  const life = initialLife();
  assert.equal(validLife(life), true);
  assert.ok(Object.values(life.areas).every(area => area.score === null && area.target === null && area.importance === null && area.mode === 'unselected' && area.updatedAt === null));
  assert.ok(Object.values(life.interests).every(interest => interest.value === null && interest.updatedAt === null));
  assert.equal(life.focus, null);
  assert.deepEqual(life.projectAreas, {});
  assert.deepEqual(life.snapshots, []);
  life.areas.work.score = 0;
  life.interests.creative.note = 'Мой интерес';
  assert.equal(initialLife().areas.work.score, null);
  assert.equal(initialLife().interests.creative.note, '');
  assert.equal(lifeSphere({}, 'health').score, null);
  assert.equal(lifeInterests({}).length, 6);
  assert.equal(lifeSphere({}, 'missing'), null);
  assert.deepEqual(lifeGoal({}, 'work', now), { project: null, nextTask: null, completedCount: 0, taskCount: 0, latestResult: null });
});

test('zero, unknown, desired score and importance remain distinct and edits preserve omitted fields', () => {
  let current = state();
  const character = current.character, completions = current.completions;
  current = act(current, { type: 'life-rate', sphereId: 'work', score: 0, target: 7, importance: 5, note: 'Хочу проверить своё направление.', intent: 'Описать одну идею.', mode: 'support' });
  assert.equal(current.life.areas.work.score, 0);
  assert.equal(current.life.areas.work.target, 7);
  assert.equal(current.life.areas.work.updatedAt, new Date(now).toISOString());
  assert.equal(current.life.focus, null, 'A low score must not automatically assign focus');
  current = act(current, { type: 'life-rate', sphereId: 'work', name: ' Мои проекты ' }, later);
  assert.equal(lifeSphere(current, 'work').name, 'Мои проекты');
  assert.equal(lifeSphere(current, 'work').score, 0);
  assert.equal(lifeSphere(current, 'work').prompt, LIFE_SPHERES[0].prompt);
  assert.equal(current.life.areas.work.target, 7);
  current = act(current, { type: 'life-rate', sphereId: 'work', score: null, target: 0, importance: null, name: '' });
  assert.equal(current.life.areas.work.score, null);
  assert.equal(current.life.areas.work.target, 0);
  assert.equal(lifeSphere(current, 'work').name, 'Работа');
  assert.equal(current.character, character);
  assert.equal(current.completions, completions);
  assert.equal(current.revision, 7);
  for (const score of [-1, 11, 3.5, '3', undefined, NaN, Infinity]) rejected(current, { type: 'life-rate', sphereId: 'work', score });
  for (const importance of [0, 6, 2.5, '4']) rejected(current, { type: 'life-rate', sphereId: 'work', importance });
  for (const changes of [{ target: 11 }, { mode: 'focused' }, { name: 'x'.repeat(81) }, { note: 'x'.repeat(1001) }, { intent: 4 }, { sphereId: '__proto__' }]) rejected(current, { type: 'life-rate', sphereId: 'work', ...changes });
});

test('interests keep liking separate from ability, preserve unknown, and never assign a sphere or skill', () => {
  let current = state();
  const character = structuredClone(current.character);
  current = act(current, { type: 'life-interest', interestId: 'enterprise', value: 5, note: 'Мне интересно придумывать и прорабатывать идеи.' });
  const interest = lifeInterests(current).find(item => item.id === 'enterprise');
  assert.equal(interest.value, 5);
  assert.equal(interest.note, 'Мне интересно придумывать и прорабатывать идеи.');
  assert.equal(interest.example, LIFE_INTERESTS.find(item => item.id === 'enterprise').example);
  assert.equal(interest.updatedAt, new Date(now).toISOString());
  current = act(current, { type: 'life-interest', interestId: 'enterprise', value: null });
  assert.equal(current.life.interests.enterprise.value, null);
  assert.equal(current.life.interests.enterprise.note, interest.note);
  assert.deepEqual(current.character, character);
  assert.equal(current.life.focus, null);
  assert.deepEqual(current.life.projectAreas, {});
  assert.deepEqual(current.completions, []);
  for (const value of [0, 6, 1.5, '5', undefined]) rejected(current, { type: 'life-interest', interestId: 'enterprise', value });
  rejected(current, { type: 'life-interest', interestId: 'missing', value: 4 });
  rejected(current, { type: 'life-interest', interestId: 'creative', value: 4, note: 'x'.repeat(1001) });
});

test('focus explicitly links its active project atomically and is independent of the selected or newly created project', () => {
  let current = act(state(), focus);
  assert.deepEqual(current.life.focus, { sphereId: 'work', projectId: 'idea', reviewOn: '2026-12-05' });
  assert.equal(current.life.projectAreas.idea, 'work');
  assert.equal(current.selectedProjectId, 'sport');
  current = { ...current, projects: [...current.projects, { id: 'new', title: 'Новое дело', status: 'active' }], selectedProjectId: 'new' };
  assert.equal(lifeGoal(current, 'work', now).project.id, 'idea');
  assert.equal(current.life.focus.projectId, 'idea');
  const before = structuredClone(current.life);
  for (const changes of [{ projectId: 'missing' }, { sphereId: 'constructor' }, { reviewOn: '2026-02-30' }, { reviewOn: '2026-1-1' }, { projectId: '__proto__' }]) rejected(current, { ...focus, ...changes });
  assert.deepEqual(current.life, before);
  rejected({ ...current, projects: current.projects.map(project => project.id === 'idea' ? { ...project, status: 'completed' } : project) }, focus);
  current = act(current, { type: 'life-focus', sphereId: 'hobbies', projectId: null, reviewOn: null });
  assert.deepEqual(current.life.focus, { sphereId: 'hobbies', projectId: null, reviewOn: null });
  assert.equal(current.life.projectAreas.idea, 'work');
  current = act(current, { type: 'life-focus', sphereId: null });
  assert.equal(current.life.focus, null);
  assert.equal(current.life.projectAreas.idea, 'work');
});

test('reassigning or unlinking the focused project releases that project while preserving the chosen sphere and review date', () => {
  let current = act(state(), focus);
  current = act(current, { type: 'life-link-project', projectId: 'idea', sphereId: 'work' });
  assert.equal(current.life.focus.projectId, 'idea');
  current = act(current, { type: 'life-link-project', projectId: 'idea', sphereId: 'hobbies' });
  assert.deepEqual(current.life.focus, { sphereId: 'work', projectId: null, reviewOn: '2026-12-05' });
  assert.equal(current.life.projectAreas.idea, 'hobbies');
  current = act(current, focus);
  current = act(current, { type: 'life-link-project', projectId: 'idea', sphereId: null });
  assert.equal(Object.hasOwn(current.life.projectAreas, 'idea'), false);
  assert.equal(current.life.focus.projectId, null);
  assert.equal(current.life.focus.sphereId, 'work');
  assert.equal(current.projects[0].status, 'active');
  rejected(current, { type: 'life-link-project', projectId: 'missing', sphereId: 'work' });
  rejected(current, { type: 'life-link-project', projectId: 'idea', sphereId: 'missing' });
  for (const projectId of ['__proto__', 'constructor', 'prototype']) rejected({ ...current, projects: [...current.projects, { id: projectId, status: 'active' }] }, { type: 'life-link-project', projectId, sphereId: 'work' });
});

test('snapshots retain null versus zero, original labels, focus, scale version and the Baku calendar day', () => {
  let current = act(state(), { type: 'life-rate', sphereId: 'work', name: 'Мои идеи', score: 0, target: 8 });
  current = act(current, focus);
  current = act(current, { type: 'life-snapshot', id: 'snapshot-a' }, '2026-11-28T21:10:00Z');
  const original = structuredClone(current.life.snapshots[0]);
  assert.equal(original.day, '2026-11-29');
  assert.equal(original.scaleVersion, 1);
  assert.equal(original.focusSphere, 'work');
  assert.equal(original.areas.length, 8);
  assert.deepEqual(original.areas[0], { id: 'work', name: 'Мои идеи', score: 0, target: 8 });
  assert.deepEqual(original.areas.find(area => area.id === 'health'), { id: 'health', name: 'Здоровье', score: null, target: null });
  current = act(current, { type: 'life-rate', sphereId: 'work', name: 'Работа по найму', score: 6, target: null });
  current = act(current, { type: 'life-snapshot', id: 'snapshot-b' }, later);
  assert.deepEqual(current.life.snapshots[0], original);
  assert.equal(current.life.snapshots[1].areas[0].name, 'Работа по найму');
  assert.equal(current.life.snapshots[1].areas[0].score, 6);
  assert.equal(current.life.snapshots[1].areas[0].target, null);
  rejected(current, { type: 'life-snapshot', id: 'snapshot-a' });
  rejected(current, { type: 'life-snapshot', id: 'constructor' });
});

test('the snapshot bound rejects an additional snapshot without silently deleting history', () => {
  let current = act(state(), { type: 'life-snapshot', id: 'first' });
  const model = current.life.snapshots[0];
  current = { ...current, life: { ...current.life, snapshots: Array.from({ length: 200 }, (_, index) => ({ ...structuredClone(model), id: `snapshot-${index}` })) } };
  assert.equal(validLife(current.life), true);
  rejected(current, { type: 'life-snapshot', id: 'snapshot-200' });
  assert.equal(current.life.snapshots[0].id, 'snapshot-0');
  assert.equal(current.life.snapshots.length, 200);
  assert.equal(validLife({ ...current.life, snapshots: [...current.life.snapshots, { ...model, id: 'extra' }] }), false);
});

test('goal selection keeps a completed or archived focus visible for review and uses selected then active goals otherwise', () => {
  let current = act(state(), focus);
  current = act(current, { type: 'life-link-project', projectId: 'sport', sphereId: 'work' });
  current = { ...current, projects: current.projects.map(project => project.id === 'idea' ? { ...project, status: 'completed' } : project) };
  assert.equal(lifeGoal(current, 'work', now).project.id, 'idea');
  assert.equal(lifeGoal(current, 'work', now).project.status, 'completed');
  assert.equal(lifeGoal(current, 'work', now).nextTask, null);
  assert.equal(validLife(current.life), true);
  current = { ...current, projects: current.projects.map(project => project.id === 'idea' ? { ...project, status: 'archived' } : project) };
  assert.equal(lifeGoal(current, 'work', now).project.status, 'archived');
  current = act(current, { type: 'life-focus', sphereId: null });
  assert.equal(lifeGoal(current, 'work', now).project.id, 'sport');
  assert.equal(lifeGoal({ ...current, selectedProjectId: null }, 'work', now).project.id, 'sport');
  assert.equal(lifeGoal(current, 'hobbies', now).project, null);
  assert.equal(lifeGoal(current, '__proto__', now).project, null);
});

test('the next goal step respects once versus daily completion and latest results retain historical project provenance', () => {
  let current = act(state(), focus);
  current.tasks = [
    { id: 'once', projectId: 'idea', kind: 'once', createdDay: '2026-11-26' },
    { id: 'daily', projectId: 'idea', kind: 'daily', createdDay: '2026-11-26' },
    { id: 'pending', projectId: 'idea', kind: 'once', createdDay: '2026-11-26' },
    { id: 'future', projectId: 'idea', kind: 'once', createdDay: '2026-12-01' },
  ];
  current.completions = [
    { taskId: 'once', projectId: 'idea', day: '2026-11-26', kind: 'once', completedAt: '2026-11-26T10:00:00Z', xp: 10 },
    { taskId: 'daily', projectId: 'idea', day: '2026-11-27', kind: 'daily', completedAt: '2026-11-27T11:00:00Z', xp: 15 },
    { taskId: 'other', projectId: 'sport', day: '2026-11-28', kind: 'once', completedAt: '2026-11-28T07:00:00Z', xp: 20 },
  ];
  current.journal = [{ id: 'note', completionKey: '2026-11-27:daily', note: 'Сохранён результат вчерашней практики.' }];
  const before = structuredClone(current);
  let goal = lifeGoal(current, 'work', now);
  assert.equal(goal.taskCount, 4);
  assert.equal(goal.completedCount, 1);
  assert.equal(goal.nextTask.id, 'daily');
  assert.equal(goal.latestResult.key, '2026-11-27:daily');
  assert.equal(goal.latestResult.journal.note, current.journal[0].note);
  assert.deepEqual(current, before);
  current.completions.push({ taskId: 'daily', projectId: 'idea', day: '2026-11-28', kind: 'daily', completedAt: '2026-11-28T08:00:00Z', xp: 15 });
  goal = lifeGoal(current, 'work', now);
  assert.equal(goal.completedCount, 2);
  assert.equal(goal.nextTask.id, 'pending');
  assert.equal(goal.latestResult.journal, null);
  current.tasks = current.tasks.filter(task => task.id !== 'daily');
  assert.equal(lifeGoal(current, 'work', now).latestResult.taskId, 'daily');
  current.completions = current.completions.filter(entry => !(entry.taskId === 'daily' && entry.day === '2026-11-28'));
  assert.equal(lifeGoal(current, 'work', now).latestResult.key, '2026-11-27:daily');
  const nearMidnight = { ...current, tasks: [{ id: 'local-day', projectId: 'idea', kind: 'daily' }], completions: [{ taskId: 'local-day', projectId: 'idea', day: '2026-11-29', completedAt: '2026-11-28T21:10:00Z', xp: 10 }] };
  assert.equal(lifeGoal(nearMidnight, 'work', '2026-11-28T21:20:00Z').completedCount, 1);
  const withOffsets = { ...current, completions: [{ taskId: 'earlier', projectId: 'idea', day: '2026-11-28', completedAt: '2026-11-28T12:00:00+04:00', xp: 10 }, { taskId: 'later', projectId: 'idea', day: '2026-11-28', completedAt: '2026-11-28T09:00:00Z', xp: 10 }] };
  assert.equal(lifeGoal(withOffsets, 'work', now).latestResult.taskId, 'later');
});

test('strict validation rejects incomplete, corrupt and injected schema while accepting structurally valid historical references', () => {
  const current = state(), base = current.life;
  assert.equal(validLife({ ...base, projectAreas: { 'old-project': 'work' }, focus: { sphereId: 'work', projectId: 'old-project', reviewOn: null } }), true);
  const missing = structuredClone(base); delete missing.areas.work;
  const missingInterest = structuredClone(base); delete missingInterest.interests.creative;
  const missingField = structuredClone(base); delete missingField.areas.health.score;
  const invalids = [null, undefined, [], {}, missing, missingInterest, missingField,
    { ...base, version: 2 }, { ...base, xp: 100 }, { ...base, areas: { ...base.areas, other: base.areas.work } },
    { ...base, areas: { ...base.areas, work: { ...base.areas.work, score: false } } },
    { ...base, areas: { ...base.areas, health: { ...base.areas.health, updatedAt: '2026-02-30T08:00:00Z' } } },
    { ...base, interests: { ...base.interests, creative: { ...base.interests.creative, value: 0 } } },
    { ...base, focus: { sphereId: 'work', projectId: null } },
    { ...base, focus: { sphereId: 'work', projectId: 'constructor', reviewOn: null } },
    { ...base, projectAreas: JSON.parse('{"__proto__":"work"}') },
    { ...base, projectAreas: { idea: 'missing' } }, { ...base, snapshots: [null] }];
  for (const life of invalids) {
    assert.equal(validLife(life), false);
    if (life === undefined) continue;
    const result = lifeTransition({ ...current, life }, { type: 'life-rate', sphereId: 'work', score: 4 }, now);
    assert.equal(result.ok, false);
    assert.equal(result.life, life);
  }
  const snapState = act(current, { type: 'life-snapshot', id: 'test' });
  const snapshot = snapState.life.snapshots[0];
  for (const changes of [{ scaleVersion: 2 }, { day: '2026-02-30' }, { focusSphere: 'other' }, { areas: snapshot.areas.slice(1) }, { areas: snapshot.areas.map(area => ({ ...area, score: undefined })) }]) assert.equal(validLife({ ...base, snapshots: [{ ...snapshot, ...changes }] }), false);
  rejected(current, { type: 'constructor' });
});
