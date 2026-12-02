import test from 'node:test';
import assert from 'node:assert/strict';
import { CHARACTER_ATTRIBUTES, CHARACTER_SKILLS } from '../dist/character-catalog.mjs';
import { initialCharacter, validCharacter, characterSourceExists, characterTransition, characterSummary, characterProgress, characterRecommendations } from '../dist/character-core.mjs';

const now = '2026-11-28T08:00:00Z';
const later = '2026-11-29T08:00:00Z';
const skillIds = ['logic', 'encyclopedia', 'rhetoric', 'drama', 'conceptualization', 'visual-calculus', 'volition', 'inland-empire', 'empathy', 'authority', 'esprit-de-corps', 'suggestion', 'endurance', 'pain-threshold', 'physical-instrument', 'electrochemistry', 'shivers', 'half-light', 'hand-eye-coordination', 'perception', 'reaction-speed', 'savoir-faire', 'interfacing', 'composure'];
const state = () => ({ character: initialCharacter(), questionnaire: { answers: { Q09: { status: 'answered', text: 'Написал и проверил свою программу.' } } }, tasks: [{ id: 'task-a', skillId: 'craft' }], completions: [], journal: [{ id: 'note-a', note: 'Сохранил рабочий черновик.' }], revision: 5 });
const rating = (skillId, value = 4, example = '') => ({ type: 'character-rate', skillId, value, example });
const assessment = { type: 'character-test', id: 'test-a', title: 'Мой внешний отчёт', date: '2026-11-27', result: 'Исходная шкала: 7 из 12. Текст отчёта без конверсии.', url: '', skillIds: ['conceptualization'] };
function act(current, action, time = now) {
  const before = structuredClone(current);
  const result = characterTransition(current, action, time);
  assert.equal(result.ok, true, result.message);
  assert.equal(validCharacter(result.character), true);
  assert.deepEqual(current, before, 'The domain operation must not mutate the input state');
  return { ...current, character: result.character };
}
function rejected(current, action) {
  const before = structuredClone(current), result = characterTransition(current, action, now);
  assert.equal(result.ok, false, result.message);
  assert.equal(result.character, current.character);
  assert.deepEqual(current, before);
}
function completion(taskId, day, xp = 15) { return { taskId, day, xp, skillId: 'craft', completedAt: `${day}T08:00:00Z`, title: 'Сохранённый результат' }; }

test('catalog has the agreed 24 skills, six per attribute, and usable original practices', () => {
  assert.deepEqual(CHARACTER_ATTRIBUTES.map(item => item.id), ['intellect', 'psyche', 'physique', 'motorics']);
  assert.deepEqual(CHARACTER_SKILLS.map(item => item.id), skillIds);
  assert.equal(new Set(skillIds).size, 24);
  for (const attribute of CHARACTER_ATTRIBUTES) assert.equal(CHARACTER_SKILLS.filter(skill => skill.attributeId === attribute.id).length, 6);
  for (const skill of CHARACTER_SKILLS) {
    for (const key of ['name', 'english', 'description', 'strength', 'overdrive', 'voice', 'question', 'practice']) assert.ok(typeof skill[key] === 'string' && skill[key].trim(), `${skill.id}.${key}`);
    assert.ok(skill.practice.length <= 90, `${skill.id}: practice must fit an existing task title`);
    assert.ok(['attention', 'communication', 'craft', 'body'].includes(skill.areaId));
    assert.ok(Number.isInteger(skill.minutes) && skill.minutes >= 5 && skill.minutes <= 180);
  }
  assert.equal(CHARACTER_SKILLS.find(item => item.id === 'conceptualization').areaId, 'craft');
  assert.match(CHARACTER_SKILLS.find(item => item.id === 'pain-threshold').voice, /не нужно терпеть боль/iu);
});

test('new and legacy characters contain no invented assessments, ratings or competence', () => {
  const character = initialCharacter();
  assert.equal(validCharacter(character), true);
  character.ratings.logic = { value: null, example: '', updatedAt: new Date(now).toISOString() };
  assert.deepEqual(initialCharacter().ratings, {});
  const summary = characterSummary({});
  assert.equal(summary.ratedCount, 0);
  assert.equal(summary.unknownCount, 0);
  assert.equal(summary.suggestedArchetype, 'Образ уточняется');
  assert.equal(summary.strongSkills.length, 0);
  assert.ok(summary.attributes.every(attribute => attribute.score === null && attribute.known === 0));
  assert.equal(characterProgress({ completions: [completion('old', '2026-11-27')] }, 'logic').count, 0);
});

test('ratings distinguish absent, unknown and known, preserve examples, and change no other state', () => {
  let current = state();
  const untouched = { questionnaire: current.questionnaire, tasks: current.tasks, journal: current.journal, revision: current.revision };
  current = act(current, rating('logic', null, 'Пока нет подходящего примера.'));
  assert.equal(current.character.ratings.logic.value, null);
  assert.equal(Object.hasOwn(current.character.ratings, 'empathy'), false);
  assert.equal(characterSummary(current).unknownCount, 1);
  assert.equal(characterSummary(current).attributes[0].score, null);
  current = act(current, rating('logic', 4, 'Нашёл причину и проверил на новом примере.'), later);
  assert.equal(current.character.ratings.logic.updatedAt, new Date(later).toISOString());
  assert.equal(characterSummary(current).unknownCount, 0);
  assert.equal(characterSummary(current).ratedCount, 1);
  for (const [key, value] of Object.entries(untouched)) assert.equal(current[key], value);
  assert.deepEqual(current.completions, []);
  for (const value of [undefined, '4', 0, 6, 2.5, Infinity, NaN]) rejected(current, { ...rating('logic'), value });
  rejected(current, rating('__proto__', 5));
  rejected(current, rating('unknown-skill', 5));
  rejected(current, rating('logic', 5, 'x'.repeat(1001)));
});

test('attribute summaries show coverage without assigning an archetype', () => {
  let current = state();
  current = act(current, rating('logic', 4));
  current = act(current, rating('encyclopedia', 3));
  current = act(current, rating('rhetoric', 4));
  current = act(current, rating('drama', null));
  let summary = characterSummary(current);
  assert.deepEqual(summary.attributes[0], { id: 'intellect', name: 'Интеллект', score: 3.7, known: 3, total: 6 });
  assert.equal(summary.suggestedArchetype, 'Образ уточняется');
  for (const skillId of ['conceptualization', 'visual-calculus', 'empathy']) current = act(current, rating(skillId, 4));
  summary = characterSummary(current);
  assert.equal(summary.ratedCount, 6);
  assert.equal(summary.suggestedArchetype, 'Образ уточняется');
  assert.match(summary.archetypeReason, /предварительн/iu);
  assert.match(summary.archetypeReason, /не назначают психологический тип/u);
  assert.equal(summary.strongSkills.length, 3);
  assert.ok(summary.strongSkills.every(item => item.value >= 4));
  let tied = state();
  for (const skillId of ['logic', 'encyclopedia', 'rhetoric', 'volition', 'empathy', 'authority']) tied = act(tied, rating(skillId, 4));
  assert.equal(characterSummary(tied).suggestedArchetype, 'Образ уточняется');
  for (const value of [1, 2, 3]) assert.equal(characterSummary(act(state(), rating('logic', value))).strongSkills.length, 0);
});

test('custom archetype, signature and development focus are independent and editable', () => {
  let current = act(state(), { type: 'character-profile', archetype: 'Создатель миров', signatureSkill: 'conceptualization', focusSkill: 'logic' });
  current = act(current, { type: 'character-profile', focusSkill: 'inland-empire' });
  assert.equal(current.character.signatureSkill, 'conceptualization');
  assert.equal(characterSummary(current).archetype, 'Создатель миров');
  assert.equal(current.character.focusSkill, 'inland-empire');
  assert.deepEqual(current.character.ratings, {});
  current = act(current, { type: 'character-profile', archetype: '', signatureSkill: null });
  assert.equal(characterSummary(current).archetype, 'Образ уточняется');
  assert.equal(current.character.signatureSkill, null);
  assert.equal(current.character.focusSkill, 'inland-empire');
  rejected(current, { type: 'character-profile', signatureSkill: 'constructor' });
  rejected(current, { type: 'character-profile', archetype: 'x'.repeat(81) });
  rejected(current, { type: 'character-profile', focusSkill: undefined });
});

test('external results retain their original text and do not become skill scores or XP', () => {
  let current = act(state(), assessment);
  assert.equal(current.character.assessments[0].result, assessment.result);
  assert.deepEqual(current.character.ratings, {});
  assert.equal(characterSummary(current).ratedCount, 0);
  current = act(current, { ...assessment, result: 'Исправленный исходный результат: 8 из 12.', url: 'https://example.com/report', skillIds: ['inland-empire', 'conceptualization'] });
  assert.equal(current.character.assessments.length, 1);
  assert.equal(current.character.assessments[0].result, 'Исправленный исходный результат: 8 из 12.');
  assert.equal(characterProgress(current, 'conceptualization').xp, 0);
  for (const change of [{ date: '2026-02-30' }, { date: '2026-2-2' }, { result: '' }, { result: 123 }, { url: 'javascript:alert(1)' }, { skillIds: ['logic', 'logic'] }, { skillIds: ['missing'] }, { id: 'constructor' }]) rejected(current, { ...assessment, ...change });
});

test('hypotheses require concrete sources and retain their provenance on edits', () => {
  let current = act(act(state(), rating('logic', 3)), assessment);
  const sources = [{ type: 'answer', id: 'Q09' }, { type: 'rating', id: 'logic' }, { type: 'assessment', id: 'test-a' }, { type: 'journal', id: 'note-a' }];
  for (const [index, source] of sources.entries()) {
    assert.equal(characterSourceExists(current, source), true);
    current = act(current, { type: 'character-hypothesis', id: `idea-${index}`, skillId: 'conceptualization', text: 'Стоит проверить идею на небольшом творческом результате.', source });
  }
  assert.equal(current.character.hypotheses.length, 4);
  assert.equal(current.character.ratings.logic.value, 3);
  current = act(current, { type: 'character-hypothesis', id: 'idea-0', skillId: 'logic', text: 'Уточнённая гипотеза для следующей работы.', source: sources[0] }, later);
  assert.equal(current.character.hypotheses[0].createdAt, new Date(now).toISOString());
  assert.equal(current.character.hypotheses.length, 4);
  for (const source of [{ type: 'answer', id: 'Q10' }, { type: 'rating', id: 'empathy' }, { type: 'assessment', id: 'other' }, { type: 'journal', id: 'missing' }, { type: 'task', id: 'task-a' }, { type: 'answer', id: 'Q09', xp: 100 }]) {
    assert.equal(characterSourceExists(current, source), false);
    rejected(current, { type: 'character-hypothesis', id: 'invalid', skillId: 'logic', text: 'Недостаточное основание.', source });
  }
  const withoutSources = { ...current, questionnaire: { answers: {} }, journal: [], character: { ...current.character, ratings: {}, assessments: [] } };
  assert.equal(validCharacter(withoutSources.character), true, 'Historical source links remain structurally valid after source edits');
});

test('training and result links require live entities but their schema preserves historical references', () => {
  let current = state();
  current.completions = [completion('task-a', '2026-11-28')];
  current = act(current, { type: 'character-link-task', taskId: 'task-a', skillId: 'logic' });
  current = act(current, { type: 'character-link-result', completionKey: '2026-11-28:task-a', skillId: 'logic' });
  rejected(current, { type: 'character-link-task', taskId: 'missing', skillId: 'logic' });
  rejected(current, { type: 'character-link-task', taskId: '__proto__', skillId: 'logic' });
  rejected(current, { type: 'character-link-result', completionKey: '2026-11-27:task-a', skillId: 'logic' });
  rejected(current, { type: 'character-link-result', completionKey: '2026-11-28:task-a', skillId: 'unknown' });
  assert.equal(validCharacter({ ...current.character, trainingTasks: { old: 'logic' }, resultLinks: { '2020-01-01:old': 'logic' } }), true);
  assert.equal(characterProgress({ ...current, tasks: [] }, 'logic').count, 1);
  assert.equal(characterProgress({ ...current, completions: [] }, 'logic').count, 0);
});

test('live completions drive ranks once, explicit result links override task links, and undo removes progress', () => {
  let current = state();
  current.completions = [completion('task-a', '2026-11-26', 10), completion('task-a', '2026-11-27', 15), completion('task-a', '2026-11-28', 20), completion('unlinked', '2026-11-28', 20)];
  current.journal = [{ id: 'result', completionKey: '2026-11-28:task-a', note: 'Сохранён конкретный результат.' }];
  assert.deepEqual(characterProgress(current, 'logic'), { count: 0, xp: 0, rank: 1, nextAt: 3, results: [] });
  current = act(current, { type: 'character-link-task', taskId: 'task-a', skillId: 'logic' });
  assert.equal(characterProgress(current, 'logic').count, 0, 'A template link must not assign its previous unlinked results');
  for (const day of ['2026-11-26', '2026-11-27', '2026-11-28']) current = act(current, { type: 'character-link-result', completionKey: `${day}:task-a`, skillId: 'logic' });
  let progress = characterProgress(current, 'logic');
  assert.equal(progress.count, 3);
  assert.equal(progress.xp, 45);
  assert.equal(progress.rank, 2);
  assert.equal(progress.nextAt, 6);
  assert.equal(progress.results[0].key, '2026-11-28:task-a');
  assert.equal(progress.results[0].journal.note, 'Сохранён конкретный результат.');
  assert.equal(progress.results[1].journal, null);
  assert.equal(characterProgress({ ...current, completions: [...current.completions, current.completions[0]] }, 'logic').count, 3);
  current = act(current, { type: 'character-link-result', completionKey: '2026-11-28:task-a', skillId: 'conceptualization' });
  assert.equal(characterProgress(current, 'logic').count, 2);
  assert.equal(characterProgress(current, 'conceptualization').count, 1);
  assert.equal(characterProgress(current, 'logic').xp + characterProgress(current, 'conceptualization').xp, 45);
  current = { ...current, completions: current.completions.filter(entry => entry.day !== '2026-11-28') };
  assert.equal(characterProgress(current, 'conceptualization').count, 0);
  progress = characterProgress(current, 'logic');
  assert.equal(progress.rank, 1);
  assert.equal(progress.nextAt, 3);
  assert.equal(current.revision, 5, 'Character selectors and links must not mutate revision or completions');
});

test('recommendations respect the chosen focus and offer catalogue probes without ranking ratings', () => {
  const empty = characterRecommendations(state());
  assert.ok(empty.length > 0);
  assert.ok(empty.every(item => item.minutes <= 20 && /вариант для пробы/iu.test(item.reason)));
  let current = act(act(act(state(), rating('logic', 5)), rating('empathy', 4)), rating('inland-empire', null));
  current = act(current, { type: 'character-profile', focusSkill: 'interfacing' });
  const recommendations = characterRecommendations(current);
  assert.equal(recommendations[0].skillId, 'interfacing');
  assert.match(recommendations[0].reason, /выбрал/iu);
  assert.match(recommendations[1].reason, /вариант для пробы/iu);
  assert.equal(new Set(recommendations.map(item => item.skillId)).size, recommendations.length);
  assert.ok(recommendations.every(item => item.practice.length <= 90 && item.minutes >= 5));
});

test('validation rejects corrupt extensions and magic map keys without repairing or mutating them', () => {
  const original = state(), character = original.character;
  for (const change of [{ version: 2 }, { ratings: null }, { ratings: { unknown: { value: 4, example: '', updatedAt: now } } }, { archetype: 7 }, { signatureSkill: 'wrong' }, { focusSkill: 'wrong' }, { assessments: [null] }, { hypotheses: [null] }, { trainingTasks: { missing: 'wrong' } }, { resultLinks: { wrong: 'logic' } }, { xp: 100 }, { resultLinks: JSON.parse('{"2026-11-28:constructor":"logic"}') }, { trainingTasks: JSON.parse('{"__proto__":"logic"}') }]) {
    const broken = { ...character, ...change };
    assert.equal(validCharacter(broken), false, JSON.stringify(change));
    const result = characterTransition({ ...original, character: broken }, rating('logic', 4), now);
    assert.equal(result.ok, false);
    assert.equal(result.character, broken);
  }
  assert.equal(validCharacter(null), false);
  assert.equal(validCharacter(undefined), false);
  assert.equal(validCharacter([]), false);
  rejected(original, { type: 'constructor' });
  assert.deepEqual(original.character, initialCharacter());
});
