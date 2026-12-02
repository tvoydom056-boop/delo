import test from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTER_SKILLS } from '../dist/character-catalog.mjs';
import { initialCharacter, characterSummary, characterTransition, characterSourceExists, characterEvidence, characterProgress, characterRecommendations } from '../dist/character-core.mjs';
import { initialAssessments, assessmentTransition } from '../dist/assessment-core.mjs';
import { initialDiscoveryProfile } from '../dist/discovery-core.mjs';
import { renderCharacterSheet, characterIdentityForm } from '../dist/character-ui.mjs';

const now = '2026-11-30T09:00:00Z';
const later = '2026-11-30T10:00:00Z';
const initial = () => ({ character: initialCharacter(), assessments: initialAssessments(), tasks: [], completions: [], journal: [] });
function rate(state, skillId, value, origin) {
  const result = characterTransition(state, { type: 'character-rate', skillId, value, example: 'Конкретный сохранённый пример', ...(origin ? { origin } : {}) }, now);
  assert.equal(result.ok, true, result.message);
  return { ...state, character: result.character };
}
function gameLogic(state) {
  for (const action of [
    { type: 'assessment-start', instrumentId: 'game-skills', runId: 'growth-game' },
    { type: 'assessment-answer', runId: 'growth-game', itemId: 'game-logic-p', value: 5 },
    { type: 'assessment-answer', runId: 'growth-game', itemId: 'game-logic-r', value: 1 },
    { type: 'assessment-finish', runId: 'growth-game' },
  ]) {
    const result = assessmentTransition(state, action, now);
    assert.equal(result.ok, true, result.message);
    state = { ...state, assessments: result.assessments };
  }
  return state;
}

test('a partial or mixed profile never assigns a character type and retains a chosen name', () => {
  let state = initial();
  for (const skill of CHARACTER_SKILLS.slice(0, 6)) state = rate(state, skill.id, 5);
  state = rate(state, 'empathy', 1);
  const before = JSON.stringify(state), summary = characterSummary(state);
  assert.equal(summary.archetype, 'Образ уточняется');
  assert.equal(summary.suggestedArchetype, 'Образ уточняется');
  assert.equal(summary.attributes[0].known, 6);
  assert.equal(summary.attributes[1].known, 1);
  assert.equal(JSON.stringify(state), before);
  const renamed = characterTransition(state, { type: 'character-profile', archetype: 'Собиратель идей' }, now);
  assert.equal(characterSummary({ ...state, character: renamed.character }).archetype, 'Собиратель идей');
});

test('manual and active-test evidence coexist without rewriting their original values', () => {
  const manual = rate(initial(), 'logic', 2), state = gameLogic(manual), before = JSON.stringify(state);
  const evidence = characterEvidence(state, 'logic');
  assert.equal(evidence.manual.value, 2);
  assert.equal(evidence.test.value, 5);
  assert.equal(evidence.conversation, null);
  assert.equal(state.character.ratings.logic.value, 2);
  assert.equal(state.character, manual.character);
  const mixed = rate(state, 'encyclopedia', 3);
  assert.equal(characterSummary(mixed).attributes[0].score, null, 'different evidence types must not be averaged together');
  const html = renderCharacterSheet(state, { characterSkill: 'logic' });
  assert.match(html, /Ручная самооценка/u);
  assert.match(html, /Игровой опросник/u);
  assert.ok(html.includes('2 из 5'));
  assert.ok(html.includes('5 из 5'));
  assert.equal(JSON.stringify(state), before);
});

test('only a concrete available profile example can support a skill hypothesis', () => {
  const state = { ...initial(), discoveryProfile: { ...initialDiscoveryProfile(), answers: { interests: { text: 'Придумывать', updatedAt: now }, example: { text: 'Собрал прототип и проверил его с человеком.', updatedAt: now }, obstacle: { text: 'Мало времени', updatedAt: now } } } };
  assert.equal(characterSourceExists(state, { type: 'profile', id: 'example' }), true);
  assert.equal(characterSourceExists(state, { type: 'profile', id: 'interests' }), false);
  assert.equal(characterSourceExists(state, { type: 'profile', id: 'obstacle' }), false);
  const action = { type: 'character-hypothesis', id: 'growth-hypothesis', skillId: 'conceptualization', text: 'Можно проверить эту опору следующей небольшой работой.', source: { type: 'profile', id: 'example' } };
  assert.equal(characterTransition(state, action, now).ok, true);
  assert.equal(characterTransition(state, { ...action, source: { type: 'profile', id: 'interests' } }, now).ok, false);
  assert.equal(characterTransition({ ...state, discoveryProfile: initialDiscoveryProfile() }, action, now).ok, false);
});

test('partial, delegated and cancelled work remains evidence while rank counts only active completions', () => {
  const state = initial();
  state.character.trainingTasks.step = 'logic';
  state.tasks = [{ id: 'step', projectId: 'project-a' }];
  const entry = (id, outcome, completionKey = null, executionMode = 'assisted', at = now) => ({ id, day: '2026-11-30', completionKey, note: `${id} — фактическое наблюдение`, help: 'ai', updatedAt: at, createdAt: at, attempt: { taskId: 'step', projectId: 'project-a', title: id, outcome, doneCriteria: 'Записан один проверенный вывод', executionMode, skillId: 'logic' } });
  state.journal = [entry('partial-a', 'partial'), entry('completed-a', 'completed', '2026-11-30:step', 'delegated', later)];
  const cancelled = characterEvidence(state, 'logic');
  assert.equal(cancelled.works.length, 2);
  assert.equal(cancelled.works.find(work => work.id === 'completed-a').cancelled, true);
  assert.equal(characterProgress(state, 'logic').count, 0);
  state.completions = [{ taskId: 'step', day: '2026-11-30', completedAt: later, title: 'Результат шага', xp: 15 }];
  const active = characterEvidence(state, 'logic');
  assert.equal(active.works.length, 2);
  assert.equal(active.works.find(work => work.id === 'completed-a').completionActive, true);
  assert.equal(active.works.find(work => work.id === 'completed-a').executionMode, 'delegated');
  assert.equal(characterProgress(state, 'logic').count, 1);
  assert.equal(characterProgress(state, 'logic').rank, 1);
  const html = renderCharacterSheet(state, { characterSkill: 'logic' });
  assert.match(html, /Частично/u);
  assert.match(html, /поручено другому/u);
  assert.match(html, /с помощью ИИ/u);
  assert.match(html, /не означает, что навык освоен/u);
  state.character.resultLinks['2026-11-30:step'] = 'empathy';
  assert.equal(characterEvidence(state, 'logic').works.some(work => work.id === 'completed-a'), false);
  assert.equal(characterEvidence(state, 'empathy').works.some(work => work.id === 'completed-a'), true);
});

test('catalogue recommendations honour the current project area and available time before high ratings', () => {
  let state = rate(initial(), 'conceptualization', 5);
  state.character.focusSkill = 'conceptualization';
  state.projects = [{ id: 'goal-a', title: 'Объяснить один вопрос', status: 'active' }];
  state.selectedProjectId = 'goal-a';
  state.tasks = [{ id: 'step-a', projectId: 'goal-a', kind: 'once', skillId: 'communication', minutes: 15 }];
  const recommendations = characterRecommendations(state);
  assert.ok(recommendations.length > 0);
  assert.ok(recommendations.every(item => item.areaId === 'communication' && item.minutes <= 15));
  assert.ok(recommendations.every(item => /делу/u.test(item.reason)));
  assert.ok(!recommendations.some(item => item.skillId === 'conceptualization'));
  assert.deepEqual(characterRecommendations(state, { availableMinutes: 5 }), []);
});

test('the portrait precedes a collapsed24-skill collection and leaves its name editable', () => {
  const state = initial(), html = renderCharacterSheet(state), opened = renderCharacterSheet(state, { characterSkillsOpen: true }), form = characterIdentityForm(state);
  assert.ok(html.indexOf('cs-portrait-first') < html.indexOf('cs-all-skills'));
  assert.match(html, /<details class="ui-disclosure cs-all-skills"><summary>/u);
  assert.match(opened, /<details class="ui-disclosure cs-all-skills" open>/u);
  assert.equal([...html.matchAll(/class="cs-skill(?: [^"]*)?"[^>]*data-action="character-select"/gu)].length, 24);
  assert.match(form, /name="archetype" list="character-archetype-names"/u);
  assert.ok(!form.includes('предложение по оценкам'));
});
