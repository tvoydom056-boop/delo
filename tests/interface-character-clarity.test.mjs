import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition } from '../dist/state.mjs';
import { CHARACTER_SKILLS } from '../dist/character-catalog.mjs';
import { renderCharacterSheet, renderExternalResults, characterTestForm } from '../dist/character-ui.mjs';
import { renderLifePortrait } from '../dist/life-ui.mjs';
import { renderAssessmentHub, renderComputedProfile } from '../dist/assessment-ui.mjs';

const now = '2026-11-29T09:00:00Z';
const act = (state, action) => {
  const result = transition(state, action, now);
  assert.equal(result.ok, true, result.message);
  return result.state;
};
function gameResult(state = initialState(now)) {
  for (const action of [
    { type: 'assessment-start', instrumentId: 'game-skills', runId: 'clarity-game' },
    { type: 'assessment-answer', runId: 'clarity-game', itemId: 'game-logic-p', value: 5 },
    { type: 'assessment-answer', runId: 'clarity-game', itemId: 'game-logic-r', value: 1 },
    { type: 'assessment-finish', runId: 'clarity-game' },
  ]) state = act(state, action);
  return state;
}

test('interests begin with interest choices while keeping unknown and conversation sources visible', () => {
  let state = initialState(now);
  state = act(state, { type: 'life-interest', interestId: 'enterprise', value: 4, note: 'Проверить идею', origin: 'conversation' });
  state = act(state, { type: 'character-rate', skillId: 'logic', value: 4, example: 'Предварительное основание', origin: 'conversation' });
  const before = JSON.stringify(state), html = renderLifePortrait(state);
  assert.ok(html.indexOf('id="life-interests-title"') < html.indexOf('id="life-strengths-title"'));
  assert.ok(!html.includes('life-attribute-grid'));
  assert.ok(!html.includes('life-test-grid'));
  assert.ok(!html.includes('character-add-test'));
  assert.match(html, /Гипотеза по беседе: 4 из 5<\/span>/);
  assert.match(html, /<span>Пока не оцениваем<\/span>/);
  assert.match(html, /<span>Гипотеза по беседе<\/span><details[^>]*><summary>Основание оценки<\/summary>/);
  assert.match(html, /<details class="ui-disclosure life-interest-details"><summary>Описание и пример<\/summary>/);
  assert.equal(JSON.stringify(state), before);
});

test('skill collection and selected action precede optional identity and preserve all24 choices', () => {
  const state = initialState(now), html = renderCharacterSheet(state, { characterSkill: 'logic' });
  const choices = [...html.matchAll(/class="cs-skill(?: [^"]*)?"[^>]*data-action="character-select" data-character-skill="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(new Set(choices), new Set(CHARACTER_SKILLS.map(skill => skill.id)));
  assert.equal(choices.length, 24);
  assert.ok(html.indexOf('class="cs-skill-board"') < html.indexOf('class="ui-disclosure cs-profile-details"'));
  const detail = html.slice(html.indexOf('<aside id="cs-selected-skill"'), html.indexOf('</aside>'));
  const advanced = detail.indexOf('<details class="ui-disclosure cs-skill-more">');
  assert.ok(detail.indexOf('Оценка пока неизвестна') < advanced);
  assert.ok(detail.indexOf('data-action="character-practice"') < advanced);
  assert.ok(detail.indexOf('Голос навыка') > advanced);
  assert.ok(detail.indexOf('data-action="character-link"') > advanced);
  assert.ok(!html.includes('cs-assessments-title'));
});

test('selected skill keeps manual, unknown, test and conversation provenance outside closed details', () => {
  const cases = [
    { state: act(initialState(now), { type: 'character-rate', skillId: 'logic', value: 3, example: 'Мой пример' }), label: 'Самооценка', score: '3' },
    { state: act(initialState(now), { type: 'character-rate', skillId: 'logic', value: null, example: '' }), label: 'Пока не знаю', score: '—' },
    { state: act(initialState(now), { type: 'character-rate', skillId: 'logic', value: 4, example: 'Гипотеза', origin: 'conversation' }), label: 'Гипотеза по беседе, не результат теста.', score: '4' },
    { state: gameResult(), label: 'По анкете', score: '5' },
  ];
  for (const item of cases) {
    const before = JSON.stringify(item.state), html = renderCharacterSheet(item.state, { characterSkill: 'logic' });
    const detail = html.slice(html.indexOf('<aside id="cs-selected-skill"'));
    const visible = detail.slice(0, detail.indexOf('<details'));
    assert.ok(visible.includes(item.label), item.label);
    assert.ok(visible.includes(`<strong>${item.score}<small> / 5</small></strong>`));
    assert.equal(JSON.stringify(item.state), before);
  }
});

test('external results are exported once with edit action, literal user text and enabled form values', () => {
  const state = act(initialState(now), { type: 'character-test', id: 'clarity-external', title: 'Внешний тест', date: '2026-11-28', result: '<h1>Мой исходный результат</h1>', url: 'https://example.com/report', skillIds: ['logic'] });
  const before = JSON.stringify(state), html = renderExternalResults(state), form = characterTestForm(state, 'clarity-external');
  assert.match(html, /data-action="character-edit-test" data-test="clarity-external"/);
  assert.ok(html.includes('&lt;h1&gt;Мой исходный результат&lt;/h1&gt;'));
  assert.ok(!html.includes('<h1>Мой исходный результат</h1>'));
  assert.match(form, /name="id" value="clarity-external"/);
  assert.match(form, /name="skillIds" value="logic" checked/);
  assert.ok(!/\bdisabled\b/.test(form));
  assert.ok(!renderLifePortrait(state).includes('data-test="clarity-external"'));
  assert.ok(!renderCharacterSheet(state).includes('data-action="character-edit-test"'));
  assert.equal(JSON.stringify(state), before);
});

test('test hub starts with available actions and puts method details after each action', () => {
  const state = initialState(now), before = JSON.stringify(state), html = renderAssessmentHub(state);
  assert.equal((html.match(/data-action="assessment-start"/g) || []).length, 3);
  assert.ok(html.indexOf('data-action="assessment-start"') < html.indexOf('Как сохраняются ответы'));
  const firstCard = html.slice(html.indexOf('<article class="assessment-instrument'), html.indexOf('</article>'));
  assert.ok(firstCard.indexOf('data-action="assessment-start"') < firstCard.indexOf('<details'));
  assert.ok(firstCard.includes('Авторский игровой профиль'));
  assert.ok(html.includes('не измерение IQ, здоровья или профессионального уровня'));
  assert.equal(renderComputedProfile(state), '');
  assert.equal(JSON.stringify(state), before);
});

test('active computed results exclude empty duplicates and retake keeps access to the previous run', () => {
  let state = gameResult();
  const computed = renderComputedProfile(state);
  assert.equal((computed.match(/class="assessment-computed-card /g) || []).length, 1);
  assert.ok(!computed.includes('Пока без расчёта'));
  state = act(state, { type: 'assessment-start', instrumentId: 'game-skills', runId: 'clarity-retake' });
  const before = JSON.stringify(state), html = renderAssessmentHub(state);
  assert.match(html, /data-action="assessment-resume" data-run="clarity-retake"/);
  assert.match(html, /data-action="assessment-results" data-run="clarity-game"/);
  assert.ok(html.includes('Новое прохождение не меняет прежний результат'));
  assert.equal(JSON.stringify(state), before);
});
