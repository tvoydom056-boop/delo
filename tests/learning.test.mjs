import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { LEARNING_CASES, LEARNING_KEY, LEARNING_BACKUP_KEY, initialLearning, validLearning, learningTransition, deriveLearning, reconcileLearning, loadLearning, createLearningStore } from '../dist/learning-core.mjs';

const now = new Date('2026-11-28T12:00:00Z');
const course = { courseId: 'frontend-zero-middle', assignments: LEARNING_CASES.map((item, index) => ({ id: item.assignmentId, revision: index ? 2 : 1 })),
  lessons: LEARNING_CASES.flatMap(item => [{ id: item.lessonId }, { id: item.moduleLessonId, assignmentId: item.assignmentId }]) };
const core = {
  completed: (lesson, progress) => progress.lessons?.[lesson.id]?.completed === true,
  reportPassed: (report, assignments, id) => !!report && report.assignmentId === id && report.assignmentRevision === assignments.find(item => item.id === id)?.revision && report.mode !== 'reference' && report.passed === true,
};
const report = (id = 'js-data', revision = 1) => ({ assignmentId: id, assignmentRevision: revision, generatedAt: now.toISOString(), mode: 'student', passed: true });
const context = (progress = {}) => ({ progress, course, core, now });
const act = (state, action) => {
  const result = learningTransition(state, action, now);
  assert.equal(result.ok, true, result.message);
  return result.state;
};
function memoryStorage() {
  const map = new Map();
  return { map, getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value) };
}
function webLocks() {
  let queue = Promise.resolve();
  return { request(_name, operation) { const result = queue.then(operation); queue = result.catch(() => {}); return result; } };
}
const makeStore = (storage = memoryStorage(), options = {}) => createLearningStore({ storage, locks: webLocks(), now: () => now, ...options });

test('campaign starts with immutable and selection survives reordered BAT lessons by stable ID', () => {
  let state = initialLearning(now);
  assert.equal(validLearning(state), true);
  assert.equal(state.selectedCaseId, 'js-immutable-updates');
  state = act(state, { type: 'select-case', caseId: 'ts-unknown-boundary' });
  const view = deriveLearning({ state, ...context(), course: { ...course, lessons: [...course.lessons].reverse() } });
  assert.equal(view.selected.id, 'ts-unknown-boundary');
  assert.equal(view.selected.finaleLessonId, 'ts-migration');
  assert.equal(view.cases[0].evenings, 5);
  assert.equal(view.cases[0].pilotDays, 14);
});

test('step, literal draft and hint change no BAT evidence or earned reward', () => {
  let state = initialLearning(now);
  state = act(state, { type: 'set-step', caseId: state.selectedCaseId, step: 'practice' });
  state = act(state, { type: 'save-draft', caseId: state.selectedCaseId, draft: '<img src=x onerror=alert(1)>' });
  state = act(state, { type: 'use-hint', caseId: state.selectedCaseId });
  const view = deriveLearning({ state, ...context() });
  assert.equal(view.phase, 'practice');
  assert.equal(view.selected.draft, '<img src=x onerror=alert(1)>');
  assert.equal(view.selected.hinted, true);
  assert.equal(view.selected.currentReportPassed, false);
  assert.equal(view.rewardXp, 0);
  for (const action of [{ type: 'manual-report', caseId: state.selectedCaseId }, { type: 'set-step', caseId: state.selectedCaseId, step: 'passed' }, { type: 'select-case', caseId: '__proto__' }]) assert.equal(learningTransition(state, action, now).ok, false);
});

test('lesson completion without assignment does not become a passed module report', () => {
  const state = initialLearning(now), progress = { lessons: { 'js-immutable-updates': { completed: true } } };
  const view = deriveLearning({ state, ...context(progress) });
  assert.equal(view.selected.currentLessonCompleted, true);
  assert.equal(view.selected.currentModuleCompleted, false);
  assert.equal(view.selected.currentReportPassed, false);
  assert.equal(view.selected.recommendedStep, 'practice');
  assert.equal(reconcileLearning(state, context(progress)), state);
});

test('unavailable BAT never turns local steps into evidence', () => {
  const view = deriveLearning({ state: initialLearning(now) });
  assert.equal(view.available, false);
  assert.equal(view.selected.currentReportPassed, false);
  assert.equal(view.selected.assignmentRevision, null);
  assert.equal(view.selected.transfer.status, 'unavailable');
});

test('report receipt is once per course, assignment and revision, not generatedAt or visit', () => {
  const progress = { reports: { 'js-data': report() } };
  const first = reconcileLearning(initialLearning(now), context(progress));
  assert.equal(deriveLearning({ state: first, ...context(progress) }).rewardXp, 20);
  assert.equal(reconcileLearning(first, context(progress)), first);
  progress.reports['js-data'].generatedAt = '2026-11-29T12:00:00Z';
  assert.equal(reconcileLearning(first, context(progress)), first);
  const newer = { ...context(progress), course: { ...course, assignments: course.assignments.map(item => item.id === 'js-data' ? { ...item, revision: 2 } : item) } };
  assert.equal(deriveLearning({ state: first, ...newer }).selected.currentReportPassed, false);
  progress.reports['js-data'] = report('js-data', 2);
  const second = reconcileLearning(first, newer);
  assert.equal(deriveLearning({ state: second, ...newer }).rewardXp, 40);
  assert.equal(Object.keys(second.rewards).length, 2);
});

test('legacy BAT reports remain accepted but explicitly distinct from student mode', () => {
  const legacy = report(); delete legacy.mode;
  const progress = { reports: { 'js-data': legacy } };
  const view = deriveLearning({ state: initialLearning(now), ...context(progress) });
  assert.equal(view.selected.currentReportPassed, true);
  assert.equal(view.selected.evidenceKind, 'legacy-report');
  assert.equal(view.selected.reportMode, 'legacy');
  legacy.mode = 'reference';
  assert.equal(Object.keys(reconcileLearning(initialLearning(now), context(progress)).rewards).length, 0);
});

test('BAT rollback keeps historical receipt without claiming a current pass', () => {
  const state = reconcileLearning(initialLearning(now), context({ reports: { 'js-data': report() } }));
  const view = deriveLearning({ state, ...context({ reports: {} }) });
  assert.equal(view.rewardXp, 20);
  assert.equal(view.selected.historicalOnly, true);
  assert.equal(view.selected.currentReportPassed, false);
  assert.equal(view.selected.evidenceKind, 'none');
});

test('only immutable reads its own delayed transfer and retains help and timing', () => {
  const state = initialLearning(now), studyPilot = { topics: [{ lessonId: 'js-immutable-updates', transfer: { revision: 1 } }] };
  const studyCore = { transferStatus: record => record.answeredAt ? 'answered' : 'waiting' };
  const progress = { study: { transfers: { 'js-immutable-updates': { revision: 1, startedAt: '2026-11-20T12:00:00Z', answeredAt: now.toISOString(), correct: true, hinted: false } } } };
  const view = () => deriveLearning({ state, ...context(progress), studyPilot, studyCore });
  assert.equal(view().selected.transfer.status, 'independent');
  assert.equal(view().cases[1].transfer.status, 'unavailable');
  progress.study.transfers['js-immutable-updates'].hinted = true;
  assert.equal(view().selected.transfer.status, 'helped');
  progress.study.transfers['js-immutable-updates'].correct = false;
  assert.equal(view().selected.transfer.status, 'failed');
  progress.study.transfers['js-immutable-updates'].correct = null;
  assert.equal(view().selected.transfer.status, 'unverified');
  assert.equal(view().selected.transfer.correct, null);
  progress.study.transfers['js-immutable-updates'].revision = 2;
  assert.equal(view().selected.transfer.status, 'stale');
  assert.equal(view().rewardXp, 0);
});

test('two stores use latest data under one lock, preserving independent edits and rewards', async () => {
  const storage = memoryStorage(), locks = webLocks();
  const first = makeStore(storage, { locks }), second = makeStore(storage, { locks });
  const results = await Promise.all([
    first.update({ type: 'save-draft', caseId: 'js-immutable-updates', draft: 'Моя гипотеза о соседней записи' }),
    second.update({ type: 'select-case', caseId: 'http-race-cancel' }),
    first.syncBAT(context({ reports: { 'js-data': report() } })),
    second.syncBAT(context({ reports: { 'async-http': report('async-http', 2) } })),
  ]);
  assert.equal(results.every(result => result.ok), true);
  const loaded = makeStore(storage).read().state;
  assert.equal(loaded.selectedCaseId, 'http-race-cancel');
  assert.match(loaded.cases['js-immutable-updates'].draft, /гипотеза/);
  assert.equal(Object.keys(loaded.rewards).length, 2);
  assert.equal(deriveLearning({ state: loaded, ...context() }).rewardXp, 40);
});

test('storage notifications refresh another tab and unsubscribe/dispose remove listeners', async () => {
  const storage = memoryStorage(), target = new EventTarget(), store = makeStore(storage, { eventTarget: target });
  let calls = 0;
  const unsubscribe = store.subscribe(() => calls++);
  const changed = act(initialLearning(now), { type: 'select-case', caseId: 'ts-unknown-boundary' });
  storage.setItem(LEARNING_KEY, JSON.stringify(changed));
  const event = new Event('storage'); Object.defineProperty(event, 'key', { value: LEARNING_KEY });
  target.dispatchEvent(event);
  assert.equal(store.read().state.selectedCaseId, 'ts-unknown-boundary');
  assert.equal(calls, 1);
  unsubscribe(); store.dispose(); target.dispatchEvent(event);
  assert.equal(calls, 1);
  await store.ready();
});

test('bad saved state is preserved until validated restore, without touching RPG or BAT', async () => {
  const storage = memoryStorage();
  storage.setItem(LEARNING_KEY, '{broken');
  storage.setItem('lichnoe-delo.progress.v2', 'rpg'); storage.setItem('batschool-local-v1', 'bat');
  const store = makeStore(storage);
  assert.equal(store.read().safeToSave, false);
  assert.equal((await store.update({ type: 'select-case', caseId: 'http-race-cancel' })).ok, false);
  assert.equal(storage.getItem(LEARNING_KEY), '{broken');
  const backup = makeStore().exportBackup();
  assert.equal(store.previewRestore(backup).ok, true);
  assert.equal((await store.restore(backup)).ok, true);
  assert.equal(storage.getItem(LEARNING_BACKUP_KEY), '{broken');
  assert.equal(storage.getItem('lichnoe-delo.progress.v2'), 'rpg');
  assert.equal(storage.getItem('batschool-local-v1'), 'bat');
});

test('quota failure preserves saved data and can retry after storage recovers', async () => {
  const storage = memoryStorage(), store = makeStore(storage);
  await store.update({ type: 'select-case', caseId: 'http-race-cancel' });
  const before = storage.getItem(LEARNING_KEY), setItem = storage.setItem;
  storage.setItem = () => { throw new Error('quota'); };
  assert.equal((await store.update({ type: 'use-hint', caseId: 'http-race-cancel' })).ok, false);
  assert.equal(storage.getItem(LEARNING_KEY), before);
  assert.equal(store.read().state.cases['http-race-cancel'].hinted, false);
  assert.equal((await store.restore(store.exportBackup())).ok, false);
  assert.equal(storage.getItem(LEARNING_KEY), before);
  storage.setItem = setItem;
  assert.equal((await store.update({ type: 'use-hint', caseId: 'http-race-cancel' })).ok, true);
});

test('own backup round trip restores selection, draft, step, help and receipts without double XP', async () => {
  const store = makeStore();
  await store.update({ type: 'select-case', caseId: 'http-race-cancel' });
  await store.update({ type: 'set-step', caseId: 'http-race-cancel', step: 'review' });
  await store.update({ type: 'save-draft', caseId: 'http-race-cancel', draft: 'Проверяю порядок ответов' });
  await store.update({ type: 'use-hint', caseId: 'http-race-cancel' });
  const bat = context({ reports: { 'js-data': report() } }); await store.syncBAT(bat);
  const backup = store.exportBackup(), restored = makeStore();
  assert.equal((await restored.restore(backup)).ok, true);
  await restored.syncBAT(bat); await restored.syncBAT(bat);
  assert.deepEqual(restored.read().state, store.read().state);
  assert.equal(deriveLearning({ state: restored.read().state, ...bat }).rewardXp, 20);
  for (const invalid of ['{}', '{"format":"lichnoe-delo","state":{}}', '{"format":"batschool-local-backup","version":1}', '{"__proto__":{}}', 'x'.repeat(1024 * 1024 + 1)]) assert.equal(restored.previewRestore(invalid).ok, false);
});

test('unavailable localStorage or Web Locks leaves readable, exportable state without unsafe writes', async () => {
  const storage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(loadLearning(storage, now).safeToSave, false);
  const store = makeStore(memoryStorage(), { locks: null });
  assert.equal(store.read().safeToSave, false);
  assert.equal((await store.update({ type: 'use-hint', caseId: 'js-immutable-updates' })).ok, false);
  assert.equal(store.previewRestore(store.exportBackup()).ok, true);
});

const batRoot = new URL('../../../../vasya/bat-archive/', import.meta.url);
const batCorePath = new URL('ui/frontend-core.js', batRoot), batCoursePath = new URL('site/frontend/course-data.js', batRoot);
test('real BAT contract: module-only assignment, exact checks/revision, reference and legacy mode', { skip: !existsSync(batCorePath) || !existsSync(batCoursePath) }, () => {
  const module = { exports: {} }; runInNewContext(readFileSync(batCorePath, 'utf8'), { module, TextEncoder });
  const actualCore = module.exports;
  const source = readFileSync(batCoursePath, 'utf8');
  const actualCourse = JSON.parse(source.slice(source.indexOf('=') + 1).trim().replace(/;$/, ''));
  const assignment = actualCourse.assignments.find(item => item.id === 'js-data');
  const lesson = actualCourse.lessons.find(item => item.id === 'js-immutable-updates');
  assert.equal(lesson.assignmentId, undefined);
  const progress = { lessons: { [lesson.id]: { read: true, attempted: true, answers: Object.fromEntries(lesson.quiz.map(question => [question.id, question.answer])), selfChecks: Object.fromEntries(lesson.selfChecks.map((_, index) => [String(index), true])) } }, reports: {} };
  const ctx = { course: actualCourse, core: actualCore, progress, now };
  assert.equal(deriveLearning({ state: initialLearning(now), ...ctx }).selected.currentLessonCompleted, true);
  assert.equal(deriveLearning({ state: initialLearning(now), ...ctx }).selected.currentModuleCompleted, false);
  const current = { schemaVersion: 1, courseId: actualCourse.courseId, assignmentId: assignment.id, assignmentRevision: assignment.revision, generatedAt: now.toISOString(), mode: 'student', checks: assignment.checks.map(check => ({ id: check.id, status: 'passed' })) };
  progress.reports['js-data'] = current;
  assert.equal(deriveLearning({ state: initialLearning(now), ...ctx }).selected.currentReportPassed, true);
  current.checks.find(check => check.id === 'js-data.filter').status = 'failed';
  assert.equal(deriveLearning({ state: initialLearning(now), ...ctx }).selected.currentReportPassed, false);
  current.checks.forEach(check => { check.status = 'passed'; }); current.mode = 'reference';
  assert.equal(deriveLearning({ state: initialLearning(now), ...ctx }).selected.currentReportPassed, false);
  delete current.mode;
  assert.equal(deriveLearning({ state: initialLearning(now), ...ctx }).selected.evidenceKind, 'legacy-report');
  current.assignmentRevision++;
  assert.equal(deriveLearning({ state: initialLearning(now), ...ctx }).selected.currentReportPassed, false);
});

test('real BAT study clock: transfer opens at seven days and a late answer stays late', { skip: !existsSync(new URL('ui/study-core.js', batRoot)) }, () => {
  const module = { exports: {} }; runInNewContext(readFileSync(new URL('ui/study-core.js', batRoot), 'utf8'), { module });
  const studyCore = module.exports;
  const studyPilot = { topics: [{ lessonId: 'js-immutable-updates', transfer: { revision: 1 } }] };
  const record = { revision: 1, startedAt: '2026-11-20T12:00:00Z', answeredAt: null, hinted: false, correct: null };
  const progress = { study: { transfers: { 'js-immutable-updates': record } } };
  const status = at => deriveLearning({ state: initialLearning(now), ...context(progress), studyCore, studyPilot, now: at }).selected.transfer.status;
  assert.equal(status('2026-11-27T11:59:59Z'), 'waiting');
  assert.equal(status('2026-11-27T12:00:00Z'), 'due');
  assert.equal(status('2026-12-04T12:00:00Z'), 'missed');
  Object.assign(record, { answeredAt: '2026-12-04T12:00:00Z', correct: true });
  assert.equal(status('2026-12-05T12:00:00Z'), 'late');
});
