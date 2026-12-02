import test from 'node:test';
import assert from 'node:assert/strict';
import { initialDiscoveryProfile, validDiscoveryProfile, discoveryTransition, discoverySummary, discoveryStrength } from '../dist/discovery-core.mjs';
import { renderWelcome, renderDiscovery, discoveryForm, discoveryStrengthForm } from '../dist/discovery-ui.mjs';

const now = '2026-11-30T09:00:00Z';
const later = '2026-11-30T10:00:00Z';
const initial = () => ({ character: { ratings: { logic: { value: 3 } } }, assessments: { runs: [{ id: 'old' }] }, completions: [{ taskId: 'old', xp: 15 }], journal: [{ id: 'old-note' }] });
function act(state, action, at = now) {
  const before = structuredClone(state), result = discoveryTransition(state, action, at);
  assert.equal(result.ok, true, result.message);
  assert.equal(validDiscoveryProfile(result.discoveryProfile), true);
  assert.deepEqual(state, before);
  return { ...state, discoveryProfile: result.discoveryProfile };
}

test('the first visit offers both existing entry actions without requiring a profile', () => {
  const html = renderWelcome();
  assert.equal((html.match(/data-action="open-discovery"/gu) || []).length, 1);
  assert.equal((html.match(/data-action="journey-new-goal"/gu) || []).length, 1);
  assert.doesNotMatch(html, /data-action="discovery-skip"/u);
  assert.match(html, /aria-labelledby="welcome-title"/u);
  assert.match(html, /Профиль можно заполнить позже/u);
});

test('a short profile starts unknown and skipping does not fabricate answers or change legacy progress', () => {
  const state = initial(), profile = initialDiscoveryProfile();
  assert.equal(validDiscoveryProfile(profile), true);
  assert.deepEqual(profile.answers, {});
  assert.equal(discoveryStrength(state), null);
  const skipped = act(state, { type: 'discovery-finish', skipped: true });
  assert.equal(skipped.discoveryProfile.status, 'skipped');
  assert.equal(discoverySummary(skipped).answeredCount, 0);
  for (const key of ['character', 'assessments', 'completions', 'journal']) assert.equal(skipped[key], state[key]);
  assert.match(renderDiscovery(skipped), /позже/u);
  assert.doesNotMatch(renderDiscovery(skipped), /Ответить на вопросы/u);
});

test('draft answers retain their own dates and cursor through a backup round-trip', () => {
  let state = act(initial(), { type: 'discovery-save-answer', field: 'interests', text: '  Объяснять идеи  ', cursor: 'example' });
  state = act(state, { type: 'discovery-save-answer', field: 'example', text: 'Показал коллеге прототип; он самостоятельно повторил шаг.' }, later);
  const restored = JSON.parse(JSON.stringify(state));
  assert.equal(validDiscoveryProfile(restored.discoveryProfile), true);
  assert.equal(restored.discoveryProfile.answers.interests.text, 'Объяснять идеи');
  assert.equal(restored.discoveryProfile.answers.interests.updatedAt, new Date(now).toISOString());
  assert.equal(restored.discoveryProfile.answers.example.updatedAt, new Date(later).toISOString());
  assert.equal(restored.discoveryProfile.cursor, 'example');
  assert.equal(restored.discoveryProfile.status, 'draft');
  assert.equal(Object.hasOwn(restored.discoveryProfile.answers, 'obstacle'), false);
  assert.equal(discoverySummary(restored).answeredCount, 2);
});

test('a chosen strength has a real selected source, and removing the answer removes that source', () => {
  let state = act(initial(), { type: 'discovery-save-answer', field: 'example', text: 'Написал понятную инструкцию и проверил её с другом.' });
  state = act(state, { type: 'discovery-select-strength', name: '', skillId: 'rhetoric', sourceId: 'example' }, later);
  assert.equal(state.discoveryProfile.strength.name, 'Риторика');
  assert.equal(state.discoveryProfile.status, 'ready');
  assert.equal(discoveryStrength(state).sourceId, 'example');
  assert.match(discoveryStrength(state).source, /удачный пример/u);
  state = act(state, { type: 'discovery-save-answer', field: 'example', text: '   ' });
  assert.deepEqual(state.discoveryProfile.answers, {});
  assert.equal(state.discoveryProfile.strength.name, 'Риторика');
  assert.equal(discoveryStrength(state).sourceId, null);
  assert.match(discoveryStrength(state).source, /основание пока не записано/u);
  const rejected = discoveryTransition(state, { type: 'discovery-select-strength', name: 'Опора', skillId: null, sourceId: 'example' }, now);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.discoveryProfile, state.discoveryProfile);
});

test('a free strength can remain tentative without filling any skill rating', () => {
  const state = initial();
  let next = act(state, { type: 'discovery-select-strength', name: 'Находить простой первый шаг', skillId: null, sourceId: null });
  assert.equal(discoveryStrength(next).name, 'Находить простой первый шаг');
  assert.equal(next.character, state.character);
  assert.equal(next.assessments, state.assessments);
  next = act(next, { type: 'discovery-select-strength', name: '', skillId: null, sourceId: null });
  assert.equal(next.discoveryProfile.strength, null);
});

test('invalid imported profiles and actions fail closed without resetting their old answers', () => {
  const state = act(initial(), { type: 'discovery-save-answer', field: 'interests', text: 'Читать и обсуждать' });
  for (const action of [
    { type: 'discovery-save-answer', field: '__proto__', text: 'x' },
    { type: 'discovery-save-answer', field: 'interests', text: 'x'.repeat(2001) },
    { type: 'discovery-save-answer', field: 'interests', text: 'x', cursor: 'wrong' },
    { type: 'discovery-select-strength', name: 'Опора', skillId: 'wrong', sourceId: null },
    { type: 'discovery-view', cursor: 'summary' },
    { type: 'discovery-finish', skipped: 'yes' },
  ]) {
    const before = structuredClone(state), result = discoveryTransition(state, action, now);
    assert.equal(result.ok, false);
    assert.equal(result.discoveryProfile, state.discoveryProfile);
    assert.deepEqual(state, before);
  }
  for (const profile of [
    { ...initialDiscoveryProfile(), version: 2 },
    { ...initialDiscoveryProfile(), questionsVersion: 2 },
    { ...initialDiscoveryProfile(), answers: { example: { text: '', updatedAt: now } } },
    { ...initialDiscoveryProfile(), answers: { example: { text: 'Пример', updatedAt: '2026-02-30T09:00:00Z' } } },
    { ...initialDiscoveryProfile(), answers: { example: { text: 'Пример', updatedAt: now, score: 5 } } },
    { ...initialDiscoveryProfile(), strength: { name: 'Опора', skillId: null, sourceId: 'example', updatedAt: now } },
  ]) {
    assert.equal(validDiscoveryProfile(profile), false);
    assert.equal(discoveryTransition({ ...state, discoveryProfile: profile }, { type: 'discovery-finish', skipped: false }, now).ok, false);
  }
});

test('profile forms escape user input and leave all three questions optional', () => {
  let state = act(initial(), { type: 'discovery-save-answer', field: 'example', text: '</textarea><script>sample</script>' });
  state = act(state, { type: 'discovery-select-strength', name: '<b>Моя опора</b>', skillId: null, sourceId: 'example' });
  const before = JSON.stringify(state), html = renderDiscovery(state), form = discoveryForm(state), strength = discoveryStrengthForm(state);
  assert.ok(html.includes('&lt;b&gt;Моя опора&lt;/b&gt;'));
  assert.ok(html.includes('&lt;script&gt;sample&lt;/script&gt;'));
  assert.ok(!html.includes('<script>sample</script>'));
  assert.match(form, /id="discovery-profile-form"/u);
  assert.match(form, /name="field" value="example"/u);
  assert.match(form, /name="text"/u);
  assert.doesNotMatch(form, /\brequired\b/u);
  assert.match(form, /data-action="discovery-skip"/u);
  assert.match(strength, /name="sourceId"/u);
  assert.match(strength, /value="example" selected/u);
  assert.equal(JSON.stringify(state), before);
});
