import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { ASSESSMENT_INSTRUMENTS, GAME_SKILLS, assessmentInstrument } from '../dist/assessment-catalog.mjs';
import { ORVIS } from '../dist/assessment-orvis.mjs';
import { MINI_IPIP } from '../dist/assessment-personality.mjs';
import { CHARACTER_ATTRIBUTES, CHARACTER_SKILLS } from '../dist/character-catalog.mjs';
import { initialAssessments, validAssessments, assessmentTransition, assessmentResult, assessmentRun, assessmentDraft, assessmentActiveRun, assessmentProgress, assessmentSkillRatings, assessmentInterestProfile, assessmentCompletedResults } from '../dist/assessment-core.mjs';

const now = '2026-11-28T08:00:00Z';
const later = '2026-11-29T08:00:00Z';
const initial = () => ({ assessments: initialAssessments(), character: { ratings: { logic: { value: 2, example: 'Мой прежний пример.' } } }, life: { interests: { creative: { value: 4, note: 'Мой интерес.' } } }, completions: [{ taskId: 'saved-work', xp: 15 }], journal: [{ id: 'saved-note' }] });
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const idFor = number => `mini-ipip-${String(number).padStart(2, '0')}`;
const scores = result => Object.fromEntries(result.scales.map(scale => [scale.id, scale.score]));

// Fixed from official source files, not calculated from the runtime catalog:
// https://ipip.ori.org/MiniIPIPKey.htm and https://ipip.ori.org/newORVISKey.htm
const miniKeys = {
  extraversion: { positive: [1, 11], negative: [6, 16] },
  agreeableness: { positive: [2, 12], negative: [7, 17] },
  conscientiousness: { positive: [3, 13], negative: [8, 18] },
  neuroticism: { positive: [4, 14], negative: [9, 19] },
  imagination: { positive: [5], negative: [10, 15, 20] },
};
const orvisKeys = {
  leadership: [1, 9, 17, 25, 33, 41, 49, 57, 65, 73, 81, 86],
  organization: [2, 10, 18, 26, 34, 42, 50, 58, 66, 74, 82, 87, 90],
  altruism: [3, 11, 19, 27, 35, 43, 51, 59, 67, 75, 83, 88, 91],
  creativity: [4, 12, 20, 28, 36, 44, 52, 60, 68, 76, 84, 85, 89, 92],
  analysis: [5, 13, 21, 29, 37, 45, 53, 61, 69, 77],
  production: [6, 14, 22, 30, 38, 46, 54, 62, 70, 78],
  adventure: [7, 15, 23, 31, 39, 47, 55, 63, 71, 79],
  erudition: [8, 16, 24, 32, 40, 48, 56, 64, 72, 80],
};

function act(state, action, time = now) {
  const previous = structuredClone(state), result = assessmentTransition(state, action, time);
  assert.equal(result.ok, true, result.message);
  assert.equal(validAssessments(result.assessments), true);
  assert.deepEqual(state, previous, 'An assessment operation must not mutate the old state');
  return { ...state, assessments: result.assessments };
}
function rejected(state, action, time = now) {
  const previous = structuredClone(state), result = assessmentTransition(state, action, time);
  assert.equal(result.ok, false, result.message);
  assert.equal(result.assessments, state.assessments);
  assert.deepEqual(state, previous);
}
function start(instrumentId, runId = 'run-a', state = initial(), time = now) { return act(state, { type: 'assessment-start', instrumentId, runId }, time); }
function fill(state, runId, values, time = now) {
  const instrument = assessmentInstrument(assessmentRun(state, runId).instrumentId);
  for (const [index, item] of instrument.items.entries()) state = act(state, { type: 'assessment-answer', runId, itemId: item.id, value: Array.isArray(values) ? values[index] : values }, time);
  return state;
}
function resultOf(instrumentId, values) { const state = fill(start(instrumentId), 'run-a', values); return assessmentResult(state, 'run-a'); }
function completed(instrumentId = 'mini-ipip', value = 3, state = initial(), runId = 'run-a', time = now) { return act(fill(start(instrumentId, runId, state, time), runId, value, time), { type: 'assessment-finish', runId }, time); }

test('catalog originals and every Mini-IPIP and ORVIS key match the verified primary fixtures', () => {
  assert.deepEqual(ASSESSMENT_INSTRUMENTS.map(instrument => instrument.id), ['game-skills', 'orvis', 'mini-ipip']);
  assert.deepEqual(MINI_IPIP.items.map(item => item.order), Array.from({ length: 20 }, (_, index) => index + 1));
  for (const [scaleId, key] of Object.entries(miniKeys)) {
    assert.deepEqual(MINI_IPIP.items.filter(item => item.scaleId === scaleId && !item.reverse).map(item => item.order), key.positive);
    assert.deepEqual(MINI_IPIP.items.filter(item => item.scaleId === scaleId && item.reverse).map(item => item.order), key.negative);
  }
  // Canonical arrays [order, scaleId, reverse, original] and [order, original]
  // were independently extracted from the downloaded official HTML in research.
  assert.equal(hash(MINI_IPIP.items.map(item => [item.order, item.scaleId, item.reverse, item.original])), '4926a50dd366c35e8e654aab460b4f26341d1a6e94b3e07f6412686a5e3ef797');
  assert.equal(hash(ORVIS.items.map(item => [item.order, item.original])), 'e80e62ec54bfe0844b9a7e3cfc81e72dfb4ce5ffa29a915e0df6dca8bb780ba6');
  assert.equal(ORVIS.items.length, 92);
  assert.equal(new Set(ORVIS.items.map(item => item.id)).size, 92);
  for (const [scaleId, numbers] of Object.entries(orvisKeys)) assert.deepEqual(ORVIS.items.filter(item => item.scaleId === scaleId).map(item => item.order), numbers);
  assert.ok(ORVIS.items.every(item => item.reverse === false));
  assert.equal(GAME_SKILLS.items.length, 48);
  for (const skill of CHARACTER_SKILLS) {
    const pair = GAME_SKILLS.items.filter(item => item.scaleId === skill.id);
    assert.deepEqual(pair.map(item => [item.id, item.reverse]), [[`game-${skill.id}-p`, false], [`game-${skill.id}-r`, true]]);
  }
});

test('Mini-IPIP fixed response vectors retain the source polarity including the asymmetric imagination key', () => {
  assert.deepEqual(scores(resultOf('mini-ipip', 1)), { extraversion: 3, agreeableness: 3, conscientiousness: 3, neuroticism: 3, imagination: 4 });
  assert.deepEqual(scores(resultOf('mini-ipip', 5)), { extraversion: 3, agreeableness: 3, conscientiousness: 3, neuroticism: 3, imagination: 2 });
  assert.deepEqual(scores(resultOf('mini-ipip', 3)), { extraversion: 3, agreeableness: 3, conscientiousness: 3, neuroticism: 3, imagination: 3 });
  const keyedMaximum = [5, 5, 5, 5, 5, 1, 1, 1, 1, 1, 5, 5, 5, 5, 1, 1, 1, 1, 1, 1];
  assert.deepEqual(scores(resultOf('mini-ipip', keyedMaximum)), { extraversion: 5, agreeableness: 5, conscientiousness: 5, neuroticism: 5, imagination: 5 });
  const mixed = [5, 4, 1, 2, 5, 2, 3, 4, 1, 2, 4, 2, 5, 1, 3, 1, 2, 5, 4, 1];
  assert.deepEqual(scores(resultOf('mini-ipip', mixed)), { extraversion: 4.5, agreeableness: 3.25, conscientiousness: 2.25, neuroticism: 2.5, imagination: 4.25 });
});

test('ORVIS all-one and all-five vectors use all eight exact item counts without weighting longer scales more', () => {
  const low = resultOf('orvis', 1), high = resultOf('orvis', 5);
  const counts = { leadership: 12, organization: 13, altruism: 13, creativity: 14, analysis: 10, production: 10, adventure: 10, erudition: 10 };
  for (const scale of low.scales) {
    assert.equal(scale.expected, counts[scale.id]);
    assert.equal(scale.answered, counts[scale.id]);
    assert.equal(scale.sum, counts[scale.id]);
    assert.equal(scale.score, 1);
    const upper = high.scales.find(item => item.id === scale.id);
    assert.equal(upper.sum, counts[scale.id] * 5);
    assert.equal(upper.score, 5);
  }
  assert.equal(high.complete, true);
  assert.equal(high.answered, 92);
  assert.deepEqual(new Set(high.leaders), new Set(Object.keys(counts)));
  const oneLower = Array(92).fill(5); oneLower[0] = 1;
  const changed = resultOf('orvis', oneLower);
  assert.equal(changed.scales.find(scale => scale.id === 'leadership').score, 4.67);
  assert.equal(changed.scales.find(scale => scale.id === 'organization').score, 5);
});

test('balanced game frequency responses produce 24 tied values and four attribute means of three', () => {
  const state = completed('game-skills'), result = assessmentResult(state, 'run-a'), ratings = assessmentSkillRatings(state);
  assert.equal(result.scales.length, 24);
  assert.equal(result.leaders.length, 24);
  assert.equal(Object.keys(ratings).length, 24);
  assert.ok(result.scales.every(scale => scale.score === 3 && scale.sum === 6 && scale.answered === 2 && scale.expected === 2));
  for (const attribute of CHARACTER_ATTRIBUTES) {
    const group = CHARACTER_SKILLS.filter(skill => skill.attributeId === attribute.id);
    assert.equal(group.length, 6);
    assert.equal(group.reduce((sum, skill) => sum + ratings[skill.id].value, 0) / 6, 3);
  }
  assert.ok(Object.values(ratings).every(rating => rating.source === 'test' && rating.runId === 'run-a'));
});

test('a game pair explicitly reverses its second answer and leaves incomplete or skipped scales unknown', () => {
  let state = start('game-skills');
  state = act(state, { type: 'assessment-answer', runId: 'run-a', itemId: 'game-logic-p', value: 4 });
  state = act(state, { type: 'assessment-answer', runId: 'run-a', itemId: 'game-logic-r', value: 4 });
  state = act(state, { type: 'assessment-answer', runId: 'run-a', itemId: 'game-empathy-p', value: 5 });
  state = act(state, { type: 'assessment-answer', runId: 'run-a', itemId: 'game-empathy-r', value: null });
  const draft = assessmentResult(state, 'run-a');
  assert.equal(draft.scales.find(scale => scale.id === 'logic').score, 3);
  assert.equal(draft.scales.find(scale => scale.id === 'logic').items.find(item => item.reverse).scored, 2);
  assert.equal(draft.scales.find(scale => scale.id === 'empathy').score, null);
  assert.equal(draft.scales.find(scale => scale.id === 'empathy').sum, null);
  assert.deepEqual(assessmentSkillRatings(state), {}, 'A draft must not alter the active portrait');
  state = act(state, { type: 'assessment-finish', runId: 'run-a' });
  assert.equal(assessmentResult(state, 'run-a').complete, false);
  assert.deepEqual(Object.keys(assessmentSkillRatings(state)), ['logic']);
  assert.equal(assessmentSkillRatings(state).logic.value, 3);
});

test('explicit skips persist as null and cannot finish a run without any fully answered scale', () => {
  let state = start('game-skills');
  const before = structuredClone(state);
  assert.deepEqual(assessmentProgress(state, 'run-a'), { answered: 0, processed: 0, skipped: 0, total: 48, index: 0 });
  rejected(state, { type: 'assessment-finish', runId: 'run-a' });
  state = fill(state, 'run-a', null);
  assert.deepEqual(assessmentProgress(state, 'run-a'), { answered: 0, processed: 48, skipped: 48, total: 48, index: 0 });
  assert.ok(Object.values(assessmentRun(state, 'run-a').answers).every(value => value === null));
  rejected(state, { type: 'assessment-finish', runId: 'run-a' });
  assert.equal(assessmentRun(state, 'run-a').completedAt, null);
  assert.deepEqual(state.assessments.active, before.assessments.active);
});

test('a draft resumes cursor and changed answers without duplicate runs, counts or writes to other data', () => {
  let state = start('mini-ipip');
  const unrelated = { character: state.character, life: state.life, completions: state.completions, journal: state.journal };
  state = act(state, { type: 'assessment-answer', runId: 'run-a', itemId: idFor(1), value: null });
  state = act(state, { type: 'assessment-answer', runId: 'run-a', itemId: idFor(1), value: 5 });
  state = act(state, { type: 'assessment-cursor', runId: 'run-a', index: 7 }, later);
  const reloaded = JSON.parse(JSON.stringify(state));
  assert.equal(validAssessments(reloaded.assessments), true);
  assert.equal(assessmentDraft(reloaded, 'mini-ipip').id, 'run-a');
  assert.deepEqual(assessmentProgress(reloaded, 'run-a'), { answered: 1, processed: 1, skipped: 0, total: 20, index: 7 });
  assert.equal(assessmentRun(reloaded, 'run-a').answers[idFor(1)], 5);
  rejected(state, { type: 'assessment-start', instrumentId: 'mini-ipip', runId: 'another-draft' });
  for (const [key, value] of Object.entries(unrelated)) assert.equal(state[key], value);
});

test('completion freezes its answers, a retake preserves the old active result, and old results remain selectable', () => {
  let state = completed('mini-ipip');
  const oldRun = structuredClone(assessmentRun(state, 'run-a'));
  for (const action of [{ type: 'assessment-answer', runId: 'run-a', itemId: idFor(1), value: 5 }, { type: 'assessment-cursor', runId: 'run-a', index: 3 }, { type: 'assessment-finish', runId: 'run-a' }]) rejected(state, action, later);
  state = start('mini-ipip', 'retake', state, later);
  state = act(state, { type: 'assessment-answer', runId: 'retake', itemId: idFor(1), value: 5 }, later);
  assert.equal(assessmentActiveRun(state, 'mini-ipip').id, 'run-a');
  assert.deepEqual(assessmentRun(state, 'run-a'), oldRun);
  rejected(state, { type: 'assessment-use', instrumentId: 'mini-ipip', runId: 'retake' });
  state = fill(state, 'retake', 1, later);
  state = act(state, { type: 'assessment-finish', runId: 'retake' }, later);
  assert.equal(assessmentActiveRun(state, 'mini-ipip').id, 'retake');
  assert.equal(assessmentCompletedResults(state).length, 2);
  assert.deepEqual(assessmentRun(state, 'run-a'), oldRun);
  state = act(state, { type: 'assessment-use', instrumentId: 'mini-ipip', runId: 'run-a' });
  assert.equal(assessmentActiveRun(state, 'mini-ipip').id, 'run-a');
  state = act(state, { type: 'assessment-use', instrumentId: 'mini-ipip', runId: null });
  assert.equal(assessmentActiveRun(state, 'mini-ipip'), null);
  assert.equal(assessmentCompletedResults(state).length, 2);
});

test('an active ORVIS result exposes all eight interests with coverage without replacing manual life or skill ratings', () => {
  let state = initial();
  const oldCharacter = structuredClone(state.character), oldLife = structuredClone(state.life);
  assert.equal(assessmentInterestProfile(state), null);
  state = completed('orvis', 5, state);
  const interests = assessmentInterestProfile(state);
  assert.equal(interests.length, 8);
  assert.ok(interests.every(item => item.value === 5 && item.source === 'ORVIS' && item.answered === item.expected && item.runId === 'run-a'));
  assert.deepEqual(new Set(interests.map(item => item.id)), new Set(Object.keys(orvisKeys).map(id => `orvis-${id}`)));
  assert.deepEqual(assessmentSkillRatings(state), {});
  assert.deepEqual(state.character, oldCharacter);
  assert.deepEqual(state.life, oldLife);
  state = act(state, { type: 'assessment-use', instrumentId: 'orvis', runId: null });
  assert.equal(assessmentInterestProfile(state), null);
});

test('invalid IDs, answer values, cursors and dates leave the assessment branch unchanged', () => {
  const state = start('mini-ipip');
  for (const value of [undefined, 0, 6, 2.5, '3', NaN, Infinity, false, {}]) rejected(state, { type: 'assessment-answer', runId: 'run-a', itemId: idFor(1), value });
  for (const itemId of ['missing', '__proto__', 'constructor', 'prototype', 'orvis-01']) rejected(state, { type: 'assessment-answer', runId: 'run-a', itemId, value: 3 });
  for (const index of [-1, 20, 0.5, '1', NaN]) rejected(state, { type: 'assessment-cursor', runId: 'run-a', index });
  for (const instrumentId of ['missing', '__proto__', 'constructor']) rejected(state, { type: 'assessment-start', instrumentId, runId: 'other' });
  for (const runId of ['__proto__', 'constructor', 'prototype', '', 'x'.repeat(101)]) rejected(state, { type: 'assessment-start', instrumentId: 'orvis', runId });
  rejected(state, { type: 'assessment-answer', runId: 'run-a', itemId: idFor(1), value: 3 }, 'not-a-date');
  rejected(state, { type: 'assessment-use', instrumentId: 'orvis', runId: 'run-a' });
  rejected(state, { type: 'constructor', runId: 'run-a' });
  assert.equal(assessmentRun(state, 'missing'), null);
  assert.equal(assessmentProgress(state, 'missing'), null);
});

test('validation rejects corrupt schema, unknown versions, bad chronology and active draft or foreign runs', () => {
  const state = completed('mini-ipip'), base = state.assessments, run = base.runs[0];
  const invalids = [null, undefined, [], {}, { ...base, version: 2 }, { ...base, xp: 100 }, { ...base, active: {} }, { ...base, active: { ...base.active, extra: null } }, { ...base, runs: [null] }, { ...base, runs: [run, run] },
    ...[{ instrumentId: 'unknown' }, { instrumentVersion: 2 }, { answers: JSON.parse('{"__proto__":5}') }, { answers: { [idFor(1)]: NaN } }, { cursor: 20 }, { startedAt: '2026-02-30T08:00:00Z' }, { updatedAt: '2026-11-27T08:00:00Z' }, { completedAt: '2026-11-29T08:00:00Z' }, { completedAt: null }, { extra: 'field' }].map(change => ({ ...base, runs: [{ ...run, ...change }] })),
    { ...base, active: { ...base.active, orvis: 'run-a' } }, { ...base, active: { ...base.active, 'mini-ipip': 'missing' } }];
  for (const assessments of invalids) assert.equal(validAssessments(assessments), false, JSON.stringify(assessments));
  const draft = start('orvis').assessments.runs[0];
  const twoDrafts = { ...initialAssessments(), runs: [draft, { ...structuredClone(draft), id: 'second-draft' }] };
  assert.equal(validAssessments(twoDrafts), false);
  const corrupted = { ...base, runs: [{ ...run, answers: { unknown: 3 } }] };
  const result = assessmentTransition({ assessments: corrupted }, { type: 'assessment-start', instrumentId: 'orvis', runId: 'new' }, now);
  assert.equal(result.ok, false);
  assert.equal(result.assessments, corrupted);
});

test('a saved completed run must contain a calculable scale even when it is not currently active', () => {
  const state = start('mini-ipip'), run = state.assessments.runs[0];
  const broken = { ...state.assessments, runs: [{ ...run, completedAt: run.updatedAt }] };
  assert.equal(validAssessments(broken), false, 'An empty run cannot be marked completed through import when finish rejects it');
});
