import { ASSESSMENT_INSTRUMENTS, assessmentInstrument } from './assessment-catalog.mjs';

const instrumentIds = ASSESSMENT_INSTRUMENTS.map(instrument => instrument.id);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, fields) => object(value) && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
const id = value => typeof value === 'string' && value.trim().length > 0 && value.length <= 100 && !['__proto__', 'constructor', 'prototype'].includes(value) && !/[\u0000-\u001f\u007f]/u.test(value);
const instant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/u.test(value) && Number.isFinite(Date.parse(value)) && new Date(`${value.slice(0, 10)}T12:00:00Z`).toISOString().slice(0, 10) === value.slice(0, 10);
const answerValid = value => value === null || Number.isInteger(value) && value >= 1 && value <= 5;
const testsOf = state => state.assessments === undefined ? initialAssessments() : state.assessments;
const round = value => Math.round(value * 100) / 100;

export function initialAssessments() { return { version: 1, runs: [], active: Object.fromEntries(instrumentIds.map(instrumentId => [instrumentId, null])) }; }

export function validAssessments(value) {
  if (!exact(value, ['version', 'runs', 'active']) || value.version !== 1 || !Array.isArray(value.runs) || value.runs.length > 100 || !exact(value.active, instrumentIds)) return false;
  if (!value.runs.every(run => {
    if (!exact(run, ['id', 'instrumentId', 'instrumentVersion', 'answers', 'cursor', 'startedAt', 'updatedAt', 'completedAt']) || !id(run.id)) return false;
    const instrument = assessmentInstrument(run.instrumentId);
    return instrument && run.instrumentVersion === instrument.version && object(run.answers) && Object.entries(run.answers).every(([itemId, answer]) => instrument.items.some(item => item.id === itemId) && answerValid(answer)) && Number.isInteger(run.cursor) && run.cursor >= 0 && run.cursor < instrument.items.length && instant(run.startedAt) && instant(run.updatedAt) && Date.parse(run.updatedAt) >= Date.parse(run.startedAt) && (run.completedAt === null || instant(run.completedAt) && Date.parse(run.completedAt) >= Date.parse(run.startedAt) && Date.parse(run.completedAt) <= Date.parse(run.updatedAt));
  }) || new Set(value.runs.map(run => run.id)).size !== value.runs.length) return false;
  if (value.runs.some(run => run.completedAt !== null && !scoreRun(run).scales.some(scale => scale.score !== null))) return false;
  if (instrumentIds.some(instrumentId => value.runs.filter(run => run.instrumentId === instrumentId && run.completedAt === null).length > 1)) return false;
  return instrumentIds.every(instrumentId => value.active[instrumentId] === null || value.runs.some(run => run.id === value.active[instrumentId] && run.instrumentId === instrumentId && run.completedAt !== null && scoreRun(run).scales.some(scale => scale.score !== null)));
}

export function assessmentRun(state, runId) { return testsOf(state).runs.find(run => run.id === runId) || null; }
export function assessmentDraft(state, instrumentId) { return testsOf(state).runs.find(run => run.instrumentId === instrumentId && run.completedAt === null) || null; }
export function assessmentActiveRun(state, instrumentId) { return assessmentRun(state, testsOf(state).active[instrumentId]); }

function scoreRun(run) {
  const instrument = assessmentInstrument(run.instrumentId);
  const processed = Object.keys(run.answers).length, answered = Object.values(run.answers).filter(answer => answer !== null).length;
  const scales = instrument.scales.map(scale => {
    const items = instrument.items.filter(item => item.scaleId === scale.id).map(item => {
      const answer = run.answers[item.id] ?? null;
      return { ...item, answer, scored: answer === null ? null : item.reverse ? 6 - answer : answer };
    });
    const known = items.filter(item => item.scored !== null), full = known.length === items.length;
    const sum = full ? known.reduce((total, item) => total + item.scored, 0) : null;
    return { ...scale, score: full ? round(sum / items.length) : null, sum, answered: known.length, expected: items.length, items };
  });
  const known = scales.filter(scale => scale.score !== null), highest = known.length ? Math.max(...known.map(scale => scale.score)) : null;
  return { runId: run.id, instrumentId: instrument.id, title: instrument.title, kind: instrument.kind, completedAt: run.completedAt, answered, processed, skipped: processed - answered, total: instrument.items.length, complete: known.length === scales.length, scales, leaders: known.filter(scale => scale.score === highest).map(scale => scale.id) };
}

export function assessmentResult(state, runId) { const run = assessmentRun(state, runId); return run ? scoreRun(run) : null; }
export function assessmentProgress(state, runId) {
  const run = assessmentRun(state, runId), result = run ? scoreRun(run) : null;
  return result ? { answered: result.answered, processed: result.processed, skipped: result.skipped, total: result.total, index: run.cursor } : null;
}

export function assessmentTransition(state, action, now = new Date()) {
  const assessments = testsOf(state), fail = message => ({ ok: false, assessments, message });
  if (!validAssessments(assessments) || !object(action)) return fail('Не удалось проверить сохранённые тесты. Прежние данные сохранены.');
  const date = new Date(now); if (!Number.isFinite(date.getTime())) return fail('Не удалось определить дату ответа.');
  const timestamp = date.toISOString();
  const accept = (next, message) => validAssessments(next) ? { ok: true, assessments: next, message } : fail('Изменение теста не прошло проверку.');
  if (action.type === 'assessment-start') {
    const instrument = assessmentInstrument(action.instrumentId);
    if (!instrument || !id(action.runId) || assessments.runs.some(run => run.id === action.runId)) return fail('Выбери существующий тест и новый идентификатор прохождения.');
    if (assessmentDraft(state, instrument.id)) return fail('У этого теста уже есть черновик. Его можно продолжить.');
    if (assessments.runs.length >= 100) return fail('Сохранено 100 прохождений. Скачай резервную копию; история не удалена.');
    const run = { id: action.runId, instrumentId: instrument.id, instrumentVersion: instrument.version, answers: {}, cursor: 0, startedAt: timestamp, updatedAt: timestamp, completedAt: null };
    return accept({ ...assessments, runs: [...assessments.runs, run] }, 'Тест начат. Ответы сохраняются в этом браузере.');
  }
  if (action.type === 'assessment-use') {
    if (!instrumentIds.includes(action.instrumentId)) return fail('Тест не найден.');
    const run = action.runId === null ? null : assessmentRun(state, action.runId);
    if (action.runId !== null && (!run || run.instrumentId !== action.instrumentId || run.completedAt === null || !scoreRun(run).scales.some(scale => scale.score !== null))) return fail('Можно использовать только завершённый результат этого теста.');
    return accept({ ...assessments, active: { ...assessments.active, [action.instrumentId]: run?.id || null } }, run ? 'Результат используется в портрете.' : 'Применение результата отключено. Прежние ручные данные сохранены.');
  }
  const run = assessmentRun(state, action.runId);
  if (!run || run.completedAt !== null) return fail('Это прохождение не найдено или уже завершено. Для новых ответов начни повторный тест.');
  const instrument = assessmentInstrument(run.instrumentId);
  let next = { ...run, updatedAt: timestamp };
  if (action.type === 'assessment-answer') {
    if (!instrument.items.some(item => item.id === action.itemId) || !answerValid(action.value)) return fail('Выбери ответ от 1 до 5 или пропусти этот пункт.');
    next.answers = { ...run.answers, [action.itemId]: action.value };
  } else if (action.type === 'assessment-cursor') {
    if (!Number.isInteger(action.index) || action.index < 0 || action.index >= instrument.items.length) return fail('Такого вопроса нет.');
    next.cursor = action.index;
  } else if (action.type === 'assessment-finish') {
    if (!scoreRun(run).scales.some(scale => scale.score !== null)) return fail('Для расчёта нужна хотя бы одна шкала со всеми ответами. Пропущенные пункты можно дополнить.');
    next.completedAt = timestamp;
  } else return fail('Действие теста не найдено.');
  const updated = { ...assessments, runs: assessments.runs.map(item => item.id === run.id ? next : item) };
  if (next.completedAt !== null) updated.active = { ...assessments.active, [run.instrumentId]: run.id };
  return accept(updated, next.completedAt ? 'Результат рассчитан и автоматически используется в портрете.' : 'Ответ сохранён.');
}

export function assessmentSkillRatings(state) {
  const run = assessmentActiveRun(state, 'game-skills'); if (!run) return {};
  return Object.fromEntries(scoreRun(run).scales.filter(scale => scale.score !== null).map(scale => [scale.id, { value: scale.score, example: 'Расчёт по двум поведенческим ответам.', updatedAt: run.completedAt, source: 'test', runId: run.id, answered: scale.answered, expected: scale.expected }]));
}

export function assessmentInterestProfile(state) {
  const run = assessmentActiveRun(state, 'orvis'); if (!run) return null;
  return scoreRun(run).scales.map(scale => ({ id: `orvis-${scale.id}`, name: scale.name, description: scale.description, skillIds: scale.skillIds, example: scale.practice, value: scale.score, note: '', source: 'ORVIS', runId: run.id, answered: scale.answered, expected: scale.expected }));
}

export function assessmentCompletedResults(state) {
  return testsOf(state).runs.filter(run => run.completedAt !== null).map(run => scoreRun(run));
}
