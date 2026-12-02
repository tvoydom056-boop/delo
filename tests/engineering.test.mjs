import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { frontSchoolUrl, deriveEngineeringCheckpoints, renderEngineeringCheckpoints, setupEngineeringCheckpoints } from '../dist/engineering-checkpoints.mjs';
import { initialLearning, LEARNING_CASES, LEARNING_KEY } from '../dist/learning-core.mjs';
import { initialState, totalXp } from '../dist/state.mjs';

const now = '2026-11-28T08:00:00Z';
const course = { courseId: 'frontend-zero-middle', assignments: LEARNING_CASES.map((item, index) => ({ id: item.assignmentId, title: item.title, revision: index ? 2 : 1 })),
  lessons: LEARNING_CASES.flatMap(item => [{ id: item.lessonId }, { id: item.moduleLessonId, assignmentId: item.assignmentId }]) };
const core = { completed: () => false, reportPassed: report => report?.batAccepted === true };
const passed = (assignmentId = 'js-data', revision = 1) => ({ assignmentId, assignmentRevision: revision, generatedAt: now, mode: 'student', batAccepted: true });
const context = (progress = {}) => ({ course, core, progress });

test('school URLs retain the integrated origin and use the standalone school endpoint', () => {
  assert.equal(frontSchoolUrl({ href: 'http://localhost:8769/site/rpg/?case=old#learning', integrated: true }), 'http://localhost:8769/site/front/');
  assert.equal(frontSchoolUrl({ href: 'http://127.0.0.1:4173/#home', integrated: false }), 'http://127.0.0.1:8769/site/front/');
  const url = new URL(frontSchoolUrl({ href: 'https://example.test/archive/site/rpg/', integrated: true, lessonId: 'ts-unknown-boundary', step: 'report' }));
  assert.equal(url.pathname, '/archive/site/front/');
  assert.equal(url.searchParams.get('lesson'), 'ts-unknown-boundary');
  assert.equal(url.hash, '#report');
  assert.equal(url.searchParams.has('case'), false);
});

test('read markers and a local RPG task completion never count as verified frontend work', () => {
  const before = initialState(new Date(now)), learningState = initialLearning(now);
  const progress = { lessons: { 'js-immutable-updates': { read: true, attempted: true } } };
  const result = deriveEngineeringCheckpoints({ ...context(progress), learningState });
  assert.equal(result.total, course.assignments.length);
  assert.equal(result.passed, 0);
  assert.equal(result.campaignXp, 0);
  assert.equal(totalXp(before), 0);
  assert.equal(Object.keys(learningState.rewards).length, 0);
});

test('current student and legacy evidence remains separate from historical rewards', () => {
  const learningState = initialLearning(now);
  learningState.rewards['frontend-zero-middle:js-data:1'] = { courseId: course.courseId, assignmentId: 'js-data', revision: 1, generatedAt: now, awardedAt: now };
  const legacy = passed('async-http', 2); delete legacy.mode;
  const progress = { reports: { 'async-http': legacy } };
  const result = deriveEngineeringCheckpoints({ ...context(progress), learningState });
  assert.equal(result.passed, 1);
  assert.equal(result.legacyPassed, 1);
  assert.equal(result.campaignXp, 20);
  assert.equal(result.receipts[0].historicalOnly, true);
  assert.equal(result.checkpoints[0].passed, false);
  assert.equal(result.checkpoints[1].evidenceKind, 'legacy-report');
  assert.match(renderEngineeringCheckpoints(result), /Прежняя награда; текущий зачёт не подтверждён/);
  assert.match(renderEngineeringCheckpoints(result), /режим старого отчёта не указан/);
});

test('unavailable BAT and a failing adapter do not produce a fabricated pass', () => {
  assert.equal(deriveEngineeringCheckpoints().available, false);
  assert.equal(deriveEngineeringCheckpoints({ course, progress: {} }).total, 0);
  const result = deriveEngineeringCheckpoints({ ...context({ reports: { 'js-data': passed() } }), core: { reportPassed() { throw new Error('unavailable'); } } });
  assert.equal(result.passed, 0);
  assert.equal(result.checkpoints[0].evidenceKind, 'none');
  assert.match(renderEngineeringCheckpoints(deriveEngineeringCheckpoints()), /Сейчас прохождение не подтверждено/);
});

test('checkpoint titles render as text and deep links point to the actual final lesson', () => {
  const altered = { ...course, assignments: course.assignments.map((item, index) => index ? item : { ...item, title: '<img src=x onerror=alert(1)>' }) };
  const result = deriveEngineeringCheckpoints({ course: altered, core, progress: { reports: { 'js-data': passed() } } });
  const html = renderEngineeringCheckpoints(result);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.doesNotMatch(html, /<img src=x/);
  assert.match(html, /lesson=js-this-prototypes#report/);
  assert.equal(result.checkpoints[0].lessonId, 'js-this-prototypes');
});

function fakeView() {
  const view = new EventTarget(), values = new Map([['lichnoe-delo.progress.v2', 'original RPG'], ['batschool-local-v1', 'original BAT']]);
  let queue = Promise.resolve(), progress = {};
  Object.assign(view, { document: new EventTarget(), BAT_RPG: true, BAT_FRONTEND: course, BAT_FRONTEND_CORE: core,
    BAT_FRONTEND_STORE: { ready: () => Promise.resolve(), read: () => structuredClone(progress) },
    navigator: { locks: { request(_name, change) { const operation = queue.then(change); queue = operation.catch(() => {}); return operation; } } },
    localStorage: { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) },
  });
  return { view, values, change: value => { progress = value; } };
}

test('BAT changes refresh all checkpoints once, while unchanged syncs never cause a redraw loop', async () => {
  const { view, values, change } = fakeView(); let renders = 0;
  const bridge = setupEngineeringCheckpoints({ view, redraw: () => renders++ });
  await bridge.sync();
  const before = renders;
  for (let index = 0; index < 5; index++) await bridge.sync();
  assert.equal(renders, before);
  change({ reports: { 'js-data': passed() } });
  view.document.dispatchEvent(new Event('bat-local-change'));
  await bridge.sync();
  assert.equal(renders, before + 1);
  assert.equal(Object.keys(JSON.parse(values.get(LEARNING_KEY)).rewards).length, 1);
  change({ reports: {} });
  const event = new Event('storage'); Object.defineProperty(event, 'key', { value: 'batschool-local-v1' }); view.dispatchEvent(event);
  await bridge.sync();
  assert.match(renderEngineeringCheckpoints(), /Прежняя награда; текущий зачёт не подтверждён/);
  assert.equal(values.get('lichnoe-delo.progress.v2'), 'original RPG');
  assert.equal(values.get('batschool-local-v1'), 'original BAT');
  bridge.dispose();
});

const batRoot = new URL('../../../../vasya/bat-archive/', import.meta.url);
const batCore = new URL('ui/frontend-core.js', batRoot), batData = new URL('site/frontend/course-data.js', batRoot);
test('real BAT catalog covers all assignments and rejects failed, stale and reference reports', { skip: !existsSync(batCore) || !existsSync(batData) }, () => {
  const module = { exports: {} }; runInNewContext(readFileSync(batCore, 'utf8'), { module, TextEncoder });
  const raw = readFileSync(batData, 'utf8'), actual = JSON.parse(raw.slice(raw.indexOf('=') + 1).trim().replace(/;$/, ''));
  const reports = Object.fromEntries(actual.assignments.map(item => [item.id, { schemaVersion: 1, courseId: actual.courseId, assignmentId: item.id, assignmentRevision: item.revision, generatedAt: now, mode: 'student', checks: item.checks.map(check => ({ id: check.id, status: 'passed' })), ...(item.requiresTestDesign || item.id.startsWith('ai-') ? { testDesign: { failsOnBuggy: true, passesOnReference: true } } : {}) }]));
  const derive = () => deriveEngineeringCheckpoints({ course: actual, core: module.exports, progress: { reports } });
  assert.equal(derive().total, actual.assignments.length);
  assert.equal(derive().passed, actual.assignments.length);
  reports['js-data'].checks[0].status = 'failed';
  reports['async-http'].assignmentRevision--;
  reports['typescript'].mode = 'reference';
  delete reports['ai-read-code'].mode;
  assert.equal(derive().passed, actual.assignments.length - 3);
  assert.equal(derive().legacyPassed, 1);
  assert.equal(derive().checkpoints.find(item => item.assignmentId === 'ai-read-code').evidenceKind, 'legacy-report');
});
