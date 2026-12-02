import test from 'node:test';
import assert from 'node:assert/strict';
import { withLegacyPractices } from './helpers/legacy-practices.mjs';
import { initialState, transition, validState, totalXp, periodStats, dayKey, ROUTES } from '../dist/state.mjs';

const now = '2026-11-28T08:00:00Z';
const later = '2026-11-28T08:05:00Z';
const tomorrow = '2026-11-29T08:00:00Z';
function act(state, action, time = now) {
  const result = transition(state, action, time);
  assert.equal(result.ok, true, result.message);
  assert.equal(validState(result.state), true);
  return result.state;
}
const stats = state => periodStats(state, { startDay: dayKey(now), endDay: dayKey(now) });

test('daily voice completion saves its result, next step and actual minutes in one revision', () => {
  const before = withLegacyPractices(initialState(now));
  const state = act(before, { type: 'complete', taskId: 'walk', note: 'Прошёл новый маршрут', url: '', nextStep: 'Завтра пройти через парк', actualMinutes: 20, durationSource: 'manual' });
  assert.equal(state.revision, before.revision + 1);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.length, 1);
  const result = state.journal[0];
  assert.equal(result.completionKey, `${dayKey(now)}:walk`);
  assert.equal(result.note, 'Прошёл новый маршрут');
  assert.equal(result.nextStep, 'Завтра пройти через парк');
  assert.equal(result.actualMinutes, 20);
  assert.equal(state.completions[0].actualMinutes, 20);
  assert.equal(result.durationSource, 'manual');
  assert.equal(totalXp(state), 10);
  assert.equal(stats(state).minutes, 20);
  assert.equal(before.completions.length, 0);
  assert.equal(before.journal.length, 0);
});

test('invalid daily result, URL, next step or time rejects completion without XP or mutation', () => {
  const state = withLegacyPractices(initialState(now)), before = JSON.stringify(state);
  for (const changes of [
    { note: 'ab' }, { note: 'x'.repeat(3001) }, { note: null },
    { url: 'javascript:alert(1)' }, { url: 'not a URL' }, { url: 123 },
    { nextStep: 'x'.repeat(501) }, { nextStep: {} },
    { actualMinutes: -1 }, { actualMinutes: 1.5 }, { actualMinutes: 1441 }, { durationSource: 'voice' },
  ]) {
    const result = transition(state, { type: 'complete', taskId: 'walk', note: 'Прошёл маршрут', actualMinutes: 20, durationSource: 'manual', ...changes }, now);
    assert.equal(result.ok, false, JSON.stringify(changes));
    assert.equal(result.state, state);
    assert.equal(JSON.stringify(state), before);
    assert.equal(totalXp(result.state), 0);
  }
});

test('next-step-only completion creates a neutral result and preserves the task route', () => {
  const route = ROUTES[0];
  let state = act(initialState(now), { type: 'add-task', id: 'routed-daily', title: 'Следующая учебная практика', skillId: route.skillId, routeId: route.id, minutes: 15, xp: 10 });
  const revision = state.revision;
  state = act(state, { type: 'complete', taskId: 'routed-daily', note: '', url: '', nextStep: 'Продолжить со второго раздела' });
  assert.equal(state.revision, revision + 1);
  assert.equal(state.journal.length, 1);
  assert.ok(state.journal[0].note.includes('Следующая учебная практика'));
  assert.equal(state.journal[0].nextStep, 'Продолжить со второго раздела');
  assert.equal(state.journal[0].routeId, route.id);
  assert.equal(state.completions[0].routeId, route.id);
  assert.equal(state.journal[0].actualMinutes, null);
});

test('blank legacy completions retain their original behavior without a journal entry', () => {
  for (const fields of [{}, { note: '', url: '', nextStep: '', actualMinutes: 20, durationSource: 'manual' }]) {
    const state = act(withLegacyPractices(initialState(now)), { type: 'complete', taskId: 'walk', ...fields });
    assert.equal(state.journal.length, 0);
    assert.equal(state.completions.length, 1);
    assert.equal(state.revision, 1);
    assert.equal(totalXp(state), 10);
  }
});

test('undo and repeat reuse the daily journal, preserve its result and synchronize updated time', () => {
  let state = act(withLegacyPractices(initialState(now)), { type: 'complete', taskId: 'walk', note: 'Прошёл маршрут', url: 'https://example.com/walk', nextStep: 'Выбрать новый маршрут', actualMinutes: 20 });
  const first = state.journal[0];
  state = act(state, { type: 'undo', taskId: 'walk' });
  assert.equal(totalXp(state), 0);
  assert.equal(stats(state).minutes, 0);
  assert.equal(state.journal.length, 1);
  state = act(state, { type: 'complete', taskId: 'walk', actualMinutes: 25, durationSource: 'manual' }, later);
  assert.equal(state.revision, 3);
  assert.equal(state.journal.length, 1);
  assert.equal(state.journal[0].id, first.id);
  assert.equal(state.journal[0].createdAt, first.createdAt);
  assert.equal(state.journal[0].note, first.note);
  assert.equal(state.journal[0].url, first.url);
  assert.equal(state.journal[0].nextStep, first.nextStep);
  assert.equal(state.journal[0].actualMinutes, 25);
  assert.equal(state.completions[0].actualMinutes, 25);
  assert.equal(state.completions[0].durationSource, state.journal[0].durationSource);
  assert.equal(totalXp(state), 10);
  assert.equal(stats(state).minutes, 25);
});

test('a repeated completion cannot double XP or append another result', () => {
  const state = act(withLegacyPractices(initialState(now)), { type: 'complete', taskId: 'walk', note: 'Прогулка завершена', actualMinutes: 20 });
  const result = transition(state, { type: 'complete', taskId: 'walk', note: 'Ещё одна отметка', actualMinutes: 30 }, later);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  assert.equal(state.revision, 1);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.length, 1);
  assert.equal(totalXp(state), 10);
});

test('the next daily occurrence has its own result and completion', () => {
  let state = act(withLegacyPractices(initialState(now)), { type: 'complete', taskId: 'walk', note: 'Первый маршрут', actualMinutes: 20 });
  state = act(state, { type: 'complete', taskId: 'walk', note: '', url: 'https://example.com/second-route', actualMinutes: 15 }, tomorrow);
  assert.equal(state.journal.length, 2);
  assert.equal(state.completions.length, 2);
  assert.equal(new Set(state.journal.map(item => item.completionKey)).size, 2);
  assert.equal(state.journal[0].note, 'Первый маршрут');
  assert.equal(state.journal[1].url, 'https://example.com/second-route');
  assert.equal(totalXp(state), 20);
});

test('a project step still requires a result or URL even when it has a next step', () => {
  let state = act(initialState(now), { type: 'save-project', id: 'actual-project', title: 'Моё реальное дело', why: '', doneCriteria: 'Есть готовая работа' });
  state = act(state, { type: 'add-task', id: 'project-step', title: 'Создать первую работу', skillId: 'craft', minutes: 25, xp: 20, kind: 'once', projectId: 'actual-project' });
  const result = transition(state, { type: 'complete-project-step', taskId: 'project-step', note: '', url: '', nextStep: 'Проверить работу' }, now);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  assert.equal(state.journal.length, 0);
  assert.equal(totalXp(state), 0);
});
