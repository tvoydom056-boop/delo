import test from 'node:test';
import assert from 'node:assert/strict';
import * as domain from '../dist/state.mjs';

const now = '2026-11-27T08:00:00Z';
const today = '2026-11-27';
const note = 'Сохранил результат работы, проверил критерии и записал наблюдение.';
const profile = { goal: 'Собрать небольшой личный проект', primaryRoute: 'create', secondaryRoute: 'research', minimumMinutes: 30, weeklyMinutes: 90 };
const instant = minute => `2026-11-27T08:${String(minute).padStart(2, '0')}:00Z`;

function act(state, action, at = now) {
  const result = domain.transition(state, action, at);
  assert.equal(result.ok, true, result.message);
  return result.state;
}

function rejected(state, action, at = now) {
  const result = domain.transition(state, action, at);
  assert.equal(result.ok, false);
  assert.equal(result.state, state);
  return result;
}

function memoryStorage(entries = []) {
  const memory = new Map(entries);
  const writes = [];
  return {
    memory,
    writes,
    getItem: key => memory.get(key) ?? null,
    setItem(key, value) { writes.push([key, value]); memory.set(key, value); },
  };
}

function legacyState() {
  return {
    version: 1,
    createdAt: '2026-11-26T08:00:00Z',
    tasks: [{ id: 'project', title: '25 минут над проектом', skillId: 'attention', xp: 20, minutes: 25, custom: false, createdDay: '2026-11-26' }],
    completions: [{ taskId: 'project', day: '2026-11-26', skillId: 'attention', xp: 20, title: '25 минут над проектом', completedAt: '2026-11-26T09:00:00Z' }],
    checks: { attention: { note, criteria: [true, true, true], passedAt: '2026-11-26T10:00:00Z', source: 'self-report' } },
    perks: ['sight'], activeTitle: 'sight', goal: 'Сохранить мой прежний проект',
  };
}

function linkedPractice() {
  let state = act(domain.initialState(now), { type: 'complete', taskId: 'project', day: today });
  return act(state, { type: 'save-journal', id: 'linked-time', day: today, completionKey: `${today}:project`, note, actualMinutes: 17, durationSource: 'manual' });
}

function attempt(chapterId, stage, overrides = {}) {
  const route = domain.ROUTES.find(item => item.id === 'create');
  return {
    type: 'save-attempt', id: `${chapterId}-${stage}`, chapterId, stage,
    variant: stage === 'baseline' ? 'Собрать первый небольшой экран проекта' : 'Собрать другой небольшой экран проекта',
    criteria: route.criteria.map(() => stage === 'baseline' ? 'partial' : 'done'),
    note, url: '', difficulty: 'standard', help: 'references', ...overrides,
  };
}

function openChapter(id = 'chapter-1', state = domain.initialState(now), minuteOffset = 0) {
  return act(state, { type: 'start-chapter', id, routeId: 'create', goal: profile.goal }, instant(minuteOffset));
}

function practicedChapter(id = 'chapter-1', state = domain.initialState(now), minuteOffset = 0) {
  state = openChapter(id, state, minuteOffset);
  state = act(state, attempt(id, 'baseline'), instant(minuteOffset + 1));
  const tasks = domain.tasksForDay(state, now).filter(task => task.chapterId === id);
  assert.equal(tasks.length, 3);
  for (const [index, task] of tasks.entries()) state = act(state, { type: 'complete', taskId: task.id, day: today }, instant(minuteOffset + index + 2));
  return state;
}

function completedChapter(id = 'chapter-1', state = domain.initialState(now), minuteOffset = 0) {
  state = practicedChapter(id, state, minuteOffset);
  state = act(state, attempt(id, 'repeat'), instant(minuteOffset + 6));
  return act(state, { type: 'finish-chapter', chapterId: id, note, nextStep: 'Следующий небольшой экран' }, instant(minuteOffset + 7));
}

test('catalog retains all 64 original questions, eight blocks and exact short entry', () => {
  const ids = Array.from({ length: 64 }, (_, index) => `Q${String(index + 1).padStart(2, '0')}`);
  assert.equal(domain.QUESTIONNAIRE_VERSION, 1);
  assert.deepEqual(domain.QUESTIONS.map(question => question.id), ids);
  assert.equal(domain.QUESTION_BLOCKS.length, 8);
  assert.deepEqual(domain.QUESTION_BLOCKS.flatMap(block => block.ids), ids);
  assert.deepEqual(domain.STARTER_IDS, ['Q01', 'Q02', 'Q05', 'Q09', 'Q13', 'Q17', 'Q21', 'Q26', 'Q33', 'Q41', 'Q49', 'Q57']);
  assert.deepEqual(new Set(domain.ROUTES.map(route => route.id)), new Set(['organize', 'research', 'explain', 'create']));
  assert.equal(domain.PERKS.length, 8);
});

test('recommendations use explicit goal, trial and interest tags in that order', () => {
  let state = domain.initialState(now);
  state = act(state, { type: 'save-answer', questionId: 'Q17', answer: { status: 'answered', text: 'Люблю исследовать и собирать вещи', tags: ['research', 'create'] } });
  state = act(state, { type: 'save-answer', questionId: 'Q21', answer: { status: 'answered', text: 'Попробую объяснять', tags: ['explain', 'research'] } });
  state = act(state, { type: 'save-answer', questionId: 'Q02', answer: { status: 'answered', text: 'Хочу разобраться с планом недели', tags: ['organize'] } });
  state = act(state, { type: 'save-answer', questionId: 'Q05', answer: { status: 'answered', minimumMinutes: 20, comfortableMinutes: 60 } });
  const recommendation = domain.recommendProfile(state);
  assert.equal(recommendation.primaryRoute, 'organize');
  assert.equal(recommendation.secondaryRoute, 'explain');
  assert.equal(recommendation.goal, 'Хочу разобраться с планом недели');
  assert.equal(recommendation.minimumMinutes, 20);
  assert.equal(recommendation.weeklyMinutes, 60);
  assert.equal(recommendation.reasons.find(reason => reason.routeId === 'organize').questionId, 'Q02');
  assert.equal(recommendation.reasons.find(reason => reason.routeId === 'explain').questionId, 'Q21');
  assert.equal(domain.totalXp(state), 0);
  assert.equal(domain.developmentPoints(state), 0);
});

test('free text and skipped, unknown or untried answers do not invent skill scores', () => {
  let state = domain.initialState(now);
  const before = domain.recommendProfile(state);
  for (const [questionId, status] of [['Q02', 'skipped'], ['Q17', 'unknown'], ['Q21', 'untried'], ['Q09', 'unavailable']]) {
    state = act(state, { type: 'save-answer', questionId, answer: { status } });
  }
  state = act(state, { type: 'save-answer', questionId: 'Q01', answer: { status: 'answered', text: 'Я отличный программист, спортсмен и исследователь' }, nextQuestionId: 'Q02', mode: 'full' });
  const recommendation = domain.recommendProfile(state);
  assert.equal(recommendation.answered, 1);
  assert.equal(recommendation.processed, 5);
  assert.equal(recommendation.primaryRoute, before.primaryRoute);
  assert.deepEqual(recommendation.reasons, []);
  assert.equal(state.questionnaire.mode, 'full');
  assert.equal(state.questionnaire.lastQuestion, 'Q02');
  assert.equal(domain.totalXp(state), 0);
  assert.equal(domain.developmentPoints(state), 0);
  assert.equal(state.chapters.length, 0);
  assert.equal(state.attempts.length, 0);
  rejected(state, { type: 'save-answer', questionId: 'Q99', answer: { status: 'answered', text: note } });
});

test('confirmed dossier is editable and earns neither XP nor completed stages', () => {
  let state = domain.initialState(now);
  state = act(state, { type: 'confirm-profile', profile });
  assert.equal(state.profile.primaryRoute, 'create');
  assert.equal(state.profile.secondaryRoute, 'research');
  assert.equal(state.profile.confirmedAt, new Date(now).toISOString());
  assert.equal(state.goal, profile.goal);
  state = act(state, { type: 'confirm-profile', profile: { ...profile, primaryRoute: 'explain', secondaryRoute: null } });
  assert.equal(state.profile.primaryRoute, 'explain');
  assert.equal(domain.totalXp(state), 0);
  assert.equal(domain.developmentPoints(state), 0);
  assert.equal(state.chapters.length, 0);
  assert.equal(domain.validState(state), true);
});

test('game display mode defaults to full, persists quiet and accepts older profiles without it', () => {
  let state = act(domain.initialState(now), { type: 'confirm-profile', profile });
  assert.equal(state.profile.gameMode, 'full');
  state = act(state, { type: 'confirm-profile', profile: { ...profile, gameMode: 'quiet' } });
  assert.equal(state.profile.gameMode, 'quiet');
  const storage = memoryStorage();
  assert.equal(domain.saveProgress(storage, state).ok, true);
  assert.equal(domain.loadProgress(storage, now).state.profile.gameMode, 'quiet');
  rejected(state, { type: 'confirm-profile', profile: { ...profile, gameMode: 'unsupported' } });
  const older = structuredClone(state);
  delete older.profile.gameMode;
  assert.equal(domain.validState(older), true);
  assert.equal(domain.parseBackup(JSON.stringify(older)).ok, true);
  assert.equal(domain.totalXp(state), 0);
  assert.equal(domain.developmentPoints(state), 0);
});

test('an unknown response remains visible in its dossier section with its source question', () => {
  const state = act(domain.initialState(now), { type: 'save-answer', questionId: 'Q41', answer: { status: 'unknown' } });
  const dossier = domain.recommendProfile(state);
  const section = dossier.sections.find(item => item.key === 'communication');
  assert.deepEqual(section.ids, ['Q41']);
  assert.match(section.text, /Q41/);
  assert.match(section.text, /пока не знаю/);
  assert.equal(dossier.answered, 0);
  assert.equal(dossier.processed, 1);
  assert.deepEqual(dossier.reasons, []);
});

test('chapter exposes four stages and enforces baseline, practice, repeat and review', () => {
  let state = openChapter();
  let progress = domain.chapterProgress(state, 'chapter-1');
  assert.equal(progress.steps.length, 4);
  assert.equal(progress.nextStep, 'baseline');
  assert.deepEqual(progress.done, [false, false, false, false]);
  assert.equal(domain.tasksForDay(state, now).filter(task => task.chapterId === 'chapter-1').length, 0);
  rejected(state, attempt('chapter-1', 'repeat'));
  rejected(state, { type: 'finish-chapter', chapterId: 'chapter-1', note, nextStep: 'Продолжить работу' });
  state = act(state, attempt('chapter-1', 'baseline', { criteria: ['unknown', 'no', 'partial', 'done'] }), instant(1));
  progress = domain.chapterProgress(state, 'chapter-1');
  assert.equal(progress.nextStep, 'practice');
  assert.deepEqual(progress.done, [true, false, false, false]);
  rejected(state, attempt('chapter-1', 'baseline', { id: 'another-baseline' }), instant(2));
  const tasks = domain.tasksForDay(state, now).filter(task => task.chapterId === 'chapter-1');
  assert.equal(tasks.length, 3);
  for (const [index, task] of tasks.entries()) state = act(state, { type: 'complete', taskId: task.id, day: today }, instant(index + 2));
  assert.equal(domain.chapterProgress(state, 'chapter-1').nextStep, 'repeat');
  const earned = domain.totalXp(state);
  state = act(state, attempt('chapter-1', 'repeat'), instant(6));
  assert.equal(domain.chapterProgress(state, 'chapter-1').nextStep, 'review');
  assert.equal(domain.developmentPoints(state), 0);
  state = act(state, { type: 'finish-chapter', chapterId: 'chapter-1', note, nextStep: 'Собрать следующий экран' }, instant(7));
  progress = domain.chapterProgress(state, 'chapter-1');
  assert.deepEqual(progress.done, [true, true, true, true]);
  assert.equal(progress.complete, true);
  assert.equal(progress.nextStep, 'complete');
  assert.equal(domain.developmentPoints(state), 1);
  assert.equal(domain.totalXp(state), earned);
  assert.equal(state.chapters[0].review.practiceSnapshots.length, 3);
  assert.equal(domain.tasksForDay(state, now).filter(task => task.chapterId === 'chapter-1').length, 3);
  assert.equal(domain.tasksForDay(state, '2026-11-28T08:00:00Z').some(task => task.chapterId === 'chapter-1'), false);
  const firstPractice = state.chapters[0].review.practiceSnapshots[0];
  state = act(state, { type: 'undo', taskId: firstPractice.taskId, day: today }, instant(8));
  assert.equal(domain.tasksForDay(state, now).some(task => task.id === firstPractice.taskId), true);
  assert.equal(domain.developmentPoints(state), 1);
  state = act(state, { type: 'complete', taskId: firstPractice.taskId, day: today }, instant(9));
  assert.equal(domain.totalXp(state), earned);
  assert.equal(domain.developmentPoints(state), 1);
  assert.equal(domain.chapterProgress(state, 'chapter-1').complete, true);
  rejected(state, { type: 'finish-chapter', chapterId: 'chapter-1', note, nextStep: 'Повторный запрос' });
  assert.equal(domain.validState(state), true);
});

test('empty, short or unsupported criterion ratings cannot create attempts or unlock practice', () => {
  const state = openChapter();
  for (const criteria of [[], ['done'], ['done', 'done', 'done', 'unsupported']]) {
    rejected(state, attempt('chapter-1', 'baseline', { criteria }));
  }
  rejected(state, attempt('chapter-1', 'baseline', { help: 'unknown' }));
  rejected(state, attempt('chapter-1', 'baseline', { difficulty: 'expert' }));
  assert.equal(state.attempts.length, 0);
  assert.equal(domain.chapterProgress(state, 'chapter-1').nextStep, 'baseline');
  assert.equal(domain.developmentPoints(state), 0);
});

test('repeat requires three practices, matching conditions, a new task and all criteria', () => {
  let state = openChapter();
  state = act(state, attempt('chapter-1', 'baseline'), instant(1));
  const tasks = domain.tasksForDay(state, now).filter(task => task.chapterId === 'chapter-1');
  state = act(state, { type: 'complete', taskId: tasks[0].id, day: today }, instant(2));
  state = act(state, { type: 'complete', taskId: tasks[1].id, day: today }, instant(3));
  rejected(state, attempt('chapter-1', 'repeat'), instant(4));
  state = act(state, { type: 'complete', taskId: tasks[2].id, day: today }, instant(4));
  rejected(state, attempt('chapter-1', 'repeat', { help: 'none' }), instant(5));
  rejected(state, attempt('chapter-1', 'repeat', { difficulty: 'advanced' }), instant(5));
  rejected(state, attempt('chapter-1', 'repeat', { variant: attempt('chapter-1', 'baseline').variant }), instant(5));
  state = act(state, attempt('chapter-1', 'repeat', { criteria: ['done', 'unknown', 'partial', 'done'] }), instant(6));
  rejected(state, { type: 'finish-chapter', chapterId: 'chapter-1', note, nextStep: 'Продолжить практику' }, instant(7));
  assert.equal(domain.developmentPoints(state), 0);
});

test('completed chapter snapshots survive undo and a repeated route grants no extra point', () => {
  let state = completedChapter();
  const chapter = state.chapters.find(item => item.id === 'chapter-1');
  const snapshots = structuredClone(chapter.review.practiceSnapshots);
  state = act(state, { type: 'undo', taskId: snapshots[0].taskId, day: today }, instant(8));
  assert.deepEqual(state.chapters[0].review.practiceSnapshots, snapshots);
  assert.equal(domain.chapterProgress(state, 'chapter-1').complete, true);
  assert.equal(domain.developmentPoints(state), 1);
  state = completedChapter('chapter-2', state, 10);
  assert.equal(state.chapters.filter(item => item.review).length, 2);
  assert.equal(domain.developmentPoints(state), 1);
  assert.equal(domain.validState(state), true);
});

test('unrelated tasks do not satisfy practice gates and undo before review relocks repeat', () => {
  let state = openChapter();
  state = act(state, attempt('chapter-1', 'baseline'), instant(1));
  state = act(state, { type: 'complete', taskId: 'project', day: today }, instant(2));
  assert.equal(domain.chapterProgress(state, 'chapter-1').practiceCount, 0);
  const tasks = domain.tasksForDay(state, now).filter(task => task.chapterId === 'chapter-1');
  for (const [index, task] of tasks.entries()) state = act(state, { type: 'complete', taskId: task.id, day: today }, instant(index + 3));
  const filtered = domain.calendarDays(state, { routeId: 'create', endDay: today, days: 1 })[0];
  assert.equal(filtered.count, 3);
  assert.equal(domain.calendarDays(state, { routeId: 'research', endDay: today, days: 1 })[0].count, 0);
  assert.equal(domain.calendarDays(state, { endDay: today, days: 1 })[0].count, 4);
  state = act(state, { type: 'undo', taskId: tasks[0].id, day: today }, instant(6));
  assert.equal(domain.chapterProgress(state, 'chapter-1').practiceCount, 2);
  assert.equal(domain.chapterProgress(state, 'chapter-1').nextStep, 'practice');
  rejected(state, attempt('chapter-1', 'repeat'), instant(7));
});

test('replacing a practice after the recorded repeat requires a new repeat before review', () => {
  let state = practicedChapter();
  state = act(state, attempt('chapter-1', 'repeat'), instant(6));
  const taskId = domain.chapterProgress(state, 'chapter-1').practices[0].taskId;
  state = act(state, { type: 'undo', taskId, day: today }, instant(7));
  const nextDay = '2026-11-28';
  state = act(state, { type: 'complete', taskId, day: nextDay }, `${nextDay}T08:00:00Z`);
  assert.equal(domain.chapterProgress(state, 'chapter-1').practiceCount, 3);
  assert.equal(domain.chapterProgress(state, 'chapter-1').nextStep, 'repeat');
  rejected(state, { type: 'finish-chapter', chapterId: 'chapter-1', note, nextStep: 'Следующий экран' }, `${nextDay}T08:01:00Z`);
  state = act(state, attempt('chapter-1', 'repeat', { id: 'chapter-1-repeat-after-replacement', variant: 'Собрать ещё один новый небольшой экран проекта' }), `${nextDay}T08:02:00Z`);
  state = act(state, { type: 'finish-chapter', chapterId: 'chapter-1', note, nextStep: 'Следующий экран' }, `${nextDay}T08:03:00Z`);
  assert.equal(domain.chapterProgress(state, 'chapter-1').complete, true);
  assert.equal(state.chapters[0].review.repeatId, 'chapter-1-repeat-after-replacement');
  assert.equal(domain.developmentPoints(state), 1);
  assert.equal(domain.validState(state), true);
  assert.equal(domain.saveProgress(memoryStorage(), state).ok, true);
});

test('a valid backup with reordered completions still yields a valid chapter review', () => {
  let state = practicedChapter();
  state = act(state, attempt('chapter-1', 'repeat'), instant(6));
  const taskId = domain.chapterProgress(state, 'chapter-1').practices[0].taskId;
  state = act(state, { type: 'complete', taskId, day: '2026-11-28' }, '2026-11-28T08:00:00Z');
  const reordered = { ...state, completions: [state.completions.at(-1), ...state.completions.slice(0, -1)] };
  const parsed = domain.parseBackup(JSON.stringify(reordered));
  assert.equal(parsed.ok, true, parsed.message);
  state = act(parsed.state, { type: 'finish-chapter', chapterId: 'chapter-1', note, nextStep: 'Следующая небольшая работа' }, '2026-11-28T08:01:00Z');
  const review = state.chapters[0].review;
  const repeat = state.attempts.find(item => item.id === review.repeatId);
  assert.equal(review.practiceSnapshots.length, 3);
  assert.equal(review.practiceSnapshots.every(entry => Date.parse(entry.completedAt) <= Date.parse(repeat.recordedAt)), true);
  assert.equal(domain.validState(state), true);
  assert.equal(domain.saveProgress(memoryStorage(), state).ok, true);
});

test('only two chapters can be open and archiving frees a place', () => {
  let state = openChapter();
  state = act(state, { type: 'start-chapter', id: 'chapter-research', routeId: 'research' });
  rejected(state, { type: 'start-chapter', id: 'chapter-explain', routeId: 'explain' });
  assert.equal(domain.activeChapters(state).length, 2);
  state = act(state, { type: 'archive-chapter', chapterId: 'chapter-research' });
  state = act(state, { type: 'start-chapter', id: 'chapter-explain', routeId: 'explain' });
  assert.equal(domain.activeChapters(state).length, 2);
  assert.ok(state.chapters.find(chapter => chapter.id === 'chapter-research').archivedAt);
});

test('comparisons retain raw unknown criteria and split changed help into a new series', () => {
  let state = openChapter();
  state = act(state, attempt('chapter-1', 'baseline', { criteria: ['done', 'unknown', 'partial', 'done'] }), instant(1));
  state = act(state, { type: 'archive-chapter', chapterId: 'chapter-1' }, instant(2));
  state = openChapter('chapter-other', state, 3);
  state = act(state, attempt('chapter-other', 'baseline', { help: 'none' }), instant(4));
  const series = domain.attemptSeries(state, 'create');
  assert.equal(series.length, 2);
  assert.equal(series.every(item => item.attempts.length === 1), true);
  assert.ok(series.some(item => item.attempts[0].criteria.includes('unknown')));
  assert.equal(state.attempts[0].criteria[1], 'unknown');
  assert.equal(state.attempts[0].source, 'self-report');
  assert.equal(domain.totalXp(state), 0);
});

test('comparable baseline and repeat appear together without converting criteria to a score', () => {
  let state = practicedChapter();
  state = act(state, attempt('chapter-1', 'repeat'), instant(6));
  const series = domain.attemptSeries(state, 'create');
  assert.equal(series.length, 1);
  assert.equal(series[0].attempts.length, 2);
  assert.equal(series[0].baseline.id, 'chapter-1-baseline');
  assert.equal(series[0].latest.id, 'chapter-1-repeat');
  assert.equal(series[0].comparable, true);
  assert.deepEqual(series[0].criteria, domain.ROUTES.find(route => route.id === 'create').criteria);
});

test('new chapters keep separate comparison series even with the same route and conditions', () => {
  let state = openChapter();
  state = act(state, attempt('chapter-1', 'baseline'), instant(1));
  state = act(state, { type: 'archive-chapter', chapterId: 'chapter-1' }, instant(2));
  state = openChapter('chapter-new-context', state, 3);
  state = act(state, attempt('chapter-new-context', 'baseline'), instant(4));
  const series = domain.attemptSeries(state, 'create');
  assert.equal(series.length, 2);
  assert.notEqual(series[0].key, series[1].key);
  assert.equal(series.every(item => item.attempts.length === 1 && item.comparable === false), true);
  assert.deepEqual(new Set(series.map(item => item.baseline.chapterId)), new Set(['chapter-1', 'chapter-new-context']));
});

test('route titles require their own completed route while generic titles accept any earned point', () => {
  const state = completedChapter();
  const createPerk = domain.ROUTES.find(route => route.id === 'create').perk.id;
  const researchPerk = domain.ROUTES.find(route => route.id === 'research').perk.id;
  rejected(state, { type: 'buy-perk', perkId: researchPerk });
  const titled = act(state, { type: 'buy-perk', perkId: createPerk });
  assert.deepEqual(titled.perks, [createPerk]);
  assert.equal(domain.developmentPoints(titled), 0);
  assert.equal(domain.validState(titled), true);
  const generic = act(state, { type: 'buy-perk', perkId: 'sight' });
  assert.deepEqual(generic.perks, ['sight']);
  assert.equal(domain.developmentPoints(generic), 0);
  const unearnedRouteTitle = { ...state, perks: [researchPerk], activeTitle: researchPerk };
  assert.equal(domain.validState(unearnedRouteTitle), false);
});

test('legacy-only checks keep their point but cannot unlock a route title or a new check', () => {
  const old = legacyState();
  old.perks = [];
  old.activeTitle = null;
  const state = domain.loadProgress(memoryStorage([[domain.LEGACY_STORAGE_KEY, JSON.stringify(old)]]), now).state;
  assert.equal(state.chapters.length, 0);
  assert.equal(domain.developmentPoints(state), 1);
  rejected(state, { type: 'buy-perk', perkId: domain.ROUTES.find(route => route.id === 'create').perk.id });
  rejected(state, { type: 'pass-check', skillId: 'body', criteria: [true, true, true], note });
  assert.equal(domain.developmentPoints(state), 1);
  assert.equal(domain.developmentPoints(act(state, { type: 'buy-perk', perkId: 'voice' })), 0);
});

test('journal records actual time once and never substitutes planned time or awards XP', () => {
  let state = act(domain.initialState(now), { type: 'complete', taskId: 'project', day: today });
  assert.equal(state.completions[0].plannedMinutes, 25);
  assert.equal(state.completions[0].actualMinutes, null);
  let stats = domain.periodStats(state, { startDay: today, endDay: today });
  assert.equal(stats.count, 1);
  assert.equal(stats.knownDuration, 0);
  const earned = domain.totalXp(state);
  state = act(state, { type: 'save-journal', id: 'note-1', day: today, completionKey: `${today}:project`, note, actualMinutes: 17, durationSource: 'manual' });
  assert.equal(state.completions[0].actualMinutes, 17);
  stats = domain.periodStats(state, { startDay: today, endDay: today });
  assert.equal(stats.minutes, 17);
  assert.equal(stats.count, 1);
  assert.equal(stats.xp, 20);
  assert.equal(stats.knownDuration, 1);
  assert.equal(domain.totalXp(state), earned);
  rejected(state, { type: 'save-journal', id: 'duplicate-note', day: today, completionKey: `${today}:project`, note, actualMinutes: 17 });
  state = act(state, { type: 'save-journal', id: 'note-1', day: today, completionKey: `${today}:project`, note: `${note} Исправил время.`, actualMinutes: 19, durationSource: 'manual' });
  assert.equal(state.journal.length, 1);
  assert.equal(domain.periodStats(state, { startDay: today, endDay: today }).minutes, 19);
});

test('editing a linked note cannot detach or move its duration and double the daily total', () => {
  const state = linkedPractice();
  const edit = { type: 'save-journal', id: 'linked-time', day: today, note, actualMinutes: 17, durationSource: 'manual' };
  rejected(state, { ...edit, completionKey: null });
  rejected(state, { ...edit, completionKey: `${today}:walk` });
  rejected(state, { ...edit, completionKey: `${today}:project`, day: '2026-11-26' });
  const stats = domain.periodStats(state, { startDay: today, endDay: today });
  assert.equal(stats.minutes, 17);
  assert.equal(stats.knownDuration, 1);
  assert.equal(stats.count, 1);
  assert.equal(domain.validState(state), true);
});

test('undo and complete again restore the linked actual duration without counting it twice', () => {
  let state = linkedPractice();
  state = act(state, { type: 'undo', taskId: 'project', day: today });
  assert.equal(domain.periodStats(state, { startDay: today, endDay: today }).minutes, 0);
  state = act(state, { type: 'complete', taskId: 'project', day: today });
  assert.equal(state.completions[0].actualMinutes, 17);
  assert.equal(state.completions[0].durationSource, 'manual');
  assert.equal(state.journal.length, 1);
  assert.equal(state.journal[0].actualMinutes, 17);
  const stats = domain.periodStats(state, { startDay: today, endDay: today });
  assert.equal(stats.minutes, 17);
  assert.equal(stats.knownDuration, 1);
  assert.equal(domain.validState(state), true);
});

test('an explicit duration on repeated completion synchronizes the existing linked note', () => {
  let state = linkedPractice();
  state = act(state, { type: 'undo', taskId: 'project', day: today });
  state = act(state, { type: 'complete', taskId: 'project', day: today, actualMinutes: 12, durationSource: 'timer' });
  assert.equal(state.completions[0].actualMinutes, 12);
  assert.equal(state.completions[0].durationSource, 'timer');
  assert.equal(state.journal[0].actualMinutes, 12);
  assert.equal(state.journal[0].durationSource, 'timer');
  assert.equal(domain.periodStats(state, { startDay: today, endDay: today }).minutes, 12);
  assert.equal(domain.validState(state), true);
  const mismatched = { ...state, journal: state.journal.map(entry => ({ ...entry, actualMinutes: 17 })) };
  assert.equal(domain.validState(mismatched), false);
  assert.equal(domain.parseBackup(JSON.stringify(mismatched)).ok, false);
});

test('standalone notes add known minutes, not heatmap completions; orphaned links add no time', () => {
  let state = act(domain.initialState(now), { type: 'save-journal', id: 'standalone', day: today, note, actualMinutes: 12, durationSource: 'manual' });
  let cell = domain.calendarDays(state, { endDay: today, days: 1 })[0];
  assert.equal(cell.count, 0);
  assert.equal(cell.xp, 0);
  assert.equal(cell.minutes, 12);
  state = act(state, { type: 'complete', taskId: 'project', day: today });
  state = act(state, { type: 'save-journal', id: 'linked', day: today, completionKey: `${today}:project`, note, actualMinutes: 17, durationSource: 'manual' });
  assert.equal(domain.calendarDays(state, { endDay: today, days: 1 })[0].minutes, 29);
  state = act(state, { type: 'undo', taskId: 'project', day: today });
  assert.equal(state.journal.length, 2);
  cell = domain.calendarDays(state, { endDay: today, days: 1 })[0];
  assert.equal(cell.count, 0);
  assert.equal(cell.xp, 0);
  assert.equal(cell.minutes, 12);
  rejected(state, { type: 'save-journal', id: 'future', day: '2026-11-28', note });
  rejected(state, { type: 'save-journal', id: 'unsafe-url', day: today, note, url: 'javascript:alert(1)' });
});

test('invalid journal help, difficulty, duration and duration source cannot change statistics', () => {
  const state = domain.initialState(now);
  const entry = { type: 'save-journal', id: 'invalid-note', day: today, note };
  for (const changes of [{ help: 'expert' }, { difficulty: 'advanced' }, { actualMinutes: -1 }, { actualMinutes: 1441 }, { actualMinutes: 1.5 }, { actualMinutes: 12, durationSource: 'estimated' }]) {
    rejected(state, { ...entry, ...changes });
  }
  assert.equal(state.journal.length, 0);
  assert.equal(domain.periodStats(state, { startDay: today, endDay: today }).minutes, 0);
  assert.equal(domain.totalXp(state), 0);
});

test('calendar counts completions and excludes demo XP from activity and totals', () => {
  const old = legacyState();
  const storage = memoryStorage([[domain.LEGACY_STORAGE_KEY, JSON.stringify(old)]]);
  const state = domain.loadProgress(storage, now).state;
  const days = domain.calendarDays(state, { endDay: today, days: 3 });
  assert.deepEqual(days.map(cell => cell.day), ['2026-11-25', '2026-11-26', today]);
  assert.equal(days[0].count, 0);
  assert.equal(days[1].count, 1);
  assert.equal(days[1].xp, 20);
  assert.equal(days[1].knownDuration, 0);
  assert.equal(days[2].count, 0);
  assert.equal(domain.totalXp(state), 20);
  assert.equal(domain.demoXp(state), 390);
  assert.equal(domain.earnedXp(state, 'attention'), 20);
  assert.equal(domain.earnedXp(state, 'body'), 0);
});

test('weekly comparison waits for fourteen completed observation days and uses equal windows', () => {
  let state = domain.initialState('2026-11-13T08:00:00Z');
  for (const day of ['2026-11-13', '2026-11-20', '2026-11-26']) {
    state = act(state, { type: 'complete', taskId: 'project', day }, `${day}T09:00:00Z`);
  }
  assert.equal(domain.weeklyStats(state, { now: '2026-11-26T08:00:00Z' }).ready, false);
  const weeks = domain.weeklyStats(state, { now });
  assert.equal(weeks.ready, true);
  assert.equal(weeks.current.startDay, '2026-11-20');
  assert.equal(weeks.current.endDay, '2026-11-26');
  assert.equal(weeks.previous.startDay, '2026-11-13');
  assert.equal(weeks.previous.endDay, '2026-11-19');
  assert.equal(weeks.current.count, 2);
  assert.equal(weeks.previous.count, 1);
  assert.equal(weeks.current.knownDuration, 0);
});

test('v1 migration preserves earned work, old check, perk, title, base and original raw data', () => {
  const old = legacyState();
  const raw = JSON.stringify(old);
  const storage = memoryStorage([[domain.LEGACY_STORAGE_KEY, raw]]);
  const loaded = domain.loadProgress(storage, now);
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.state.version, 3);
  assert.equal(loaded.safeToSave, true);
  assert.equal(domain.validState(loaded.state), true);
  assert.equal(domain.totalXp(loaded.state), 20);
  assert.equal(domain.demoXp(loaded.state), 390);
  assert.deepEqual(loaded.state.legacyBase, { attention: 120, communication: 60, craft: 140, body: 70 });
  assert.deepEqual(loaded.state.checks, old.checks);
  assert.deepEqual(loaded.state.perks, old.perks);
  assert.equal(loaded.state.activeTitle, 'sight');
  assert.equal(loaded.state.goal, old.goal);
  assert.equal(loaded.state.completions[0].actualMinutes, null);
  assert.equal(loaded.state.completions[0].plannedMinutes, null);
  assert.equal(loaded.state.completions[0].chapterId, null);
  assert.equal(domain.developmentPoints(loaded.state), 0);
  assert.equal(storage.memory.get(domain.LEGACY_STORAGE_KEY), raw);
  assert.equal(storage.writes.some(([key]) => key === domain.LEGACY_STORAGE_KEY), false);
});

test('valid v2 wins over legacy while corrupt v2 never silently falls back or overwrites', () => {
  const current = act(domain.initialState(now), { type: 'confirm-profile', profile });
  const legacyRaw = JSON.stringify(legacyState());
  const storage = memoryStorage([[domain.STORAGE_KEY, JSON.stringify(current)], [domain.LEGACY_STORAGE_KEY, legacyRaw]]);
  assert.deepEqual(domain.loadProgress(storage, now).state, current);
  assert.equal(storage.writes.length, 0);
  storage.memory.set(domain.STORAGE_KEY, '{broken');
  const loaded = domain.loadProgress(storage, now);
  assert.equal(loaded.persistent, false);
  assert.equal(loaded.safeToSave, false);
  assert.notEqual(loaded.migrated, true);
  assert.equal(storage.memory.get(domain.STORAGE_KEY), '{broken');
  assert.equal(storage.memory.get(domain.LEGACY_STORAGE_KEY), legacyRaw);
  assert.equal(storage.writes.length, 0);
});

test('temporary migration quota failure keeps migrated progress and permits a later save', () => {
  const legacyRaw = JSON.stringify(legacyState());
  const storage = memoryStorage([[domain.LEGACY_STORAGE_KEY, legacyRaw]]);
  const write = storage.setItem.bind(storage);
  let blocked = true;
  storage.setItem = (key, value) => { if (blocked) throw new Error('quota'); write(key, value); };
  const loaded = domain.loadProgress(storage, now);
  assert.equal(loaded.state.version, 3);
  assert.equal(loaded.migrated, true);
  assert.equal(loaded.persistent, false);
  assert.equal(loaded.safeToSave, true);
  assert.equal(domain.totalXp(loaded.state), 20);
  assert.equal(storage.memory.get(domain.LEGACY_STORAGE_KEY), legacyRaw);
  blocked = false;
  assert.equal(domain.saveProgress(storage, loaded.state).ok, true);
  assert.deepEqual(domain.loadProgress(storage, now).state, loaded.state);
  assert.equal(storage.memory.get(domain.LEGACY_STORAGE_KEY), legacyRaw);
});

test('backup accepts v1, v2 and export envelope, preserving state through round trip', () => {
  const state = completedChapter();
  const exported = domain.exportBackup(state, now);
  const envelope = JSON.parse(exported);
  assert.equal(envelope.format, 'lichnoe-delo');
  assert.equal(envelope.exportedAt, new Date(now).toISOString());
  for (const raw of [JSON.stringify(state), exported]) {
    const parsed = domain.parseBackup(raw, now);
    assert.equal(parsed.ok, true, parsed.message);
    assert.deepEqual(parsed.state, state);
  }
  const importedLegacy = domain.parseBackup(JSON.stringify(legacyState()), now);
  assert.equal(importedLegacy.ok, true);
  assert.equal(importedLegacy.state.version, 3);
  assert.equal(domain.totalXp(importedLegacy.state), 20);
  assert.equal(domain.demoXp(importedLegacy.state), 390);
});

test('invalid imports do not write; a valid import saves the previous raw state first', () => {
  const current = domain.initialState(now);
  const raw = JSON.stringify(current);
  const storage = memoryStorage([[domain.STORAGE_KEY, raw]]);
  for (const text of ['not-json', JSON.stringify({ version: 99 }), 'x'.repeat(1024 * 1024 + 1)]) {
    const result = domain.importProgress(storage, current, text, now);
    assert.equal(result.ok, false);
    assert.equal(storage.memory.get(domain.STORAGE_KEY), raw);
    assert.equal(storage.writes.length, 0);
  }
  const replacement = act(current, { type: 'confirm-profile', profile });
  const result = domain.importProgress(storage, current, domain.exportBackup(replacement, now), now);
  assert.equal(result.ok, true, result.message);
  assert.deepEqual(result.state, replacement);
  assert.equal(storage.writes[0][0], 'lichnoe-delo.backup.previous.v2plus');
  assert.equal(storage.writes[0][1], raw);
  assert.equal(storage.writes[1][0], domain.STORAGE_KEY);
  assert.equal(storage.memory.get('lichnoe-delo.backup.previous.v2plus'), raw);
  assert.deepEqual(JSON.parse(storage.memory.get(domain.STORAGE_KEY)), replacement);
});

test('import failure to preserve the previous version leaves current state untouched', () => {
  const current = domain.initialState(now);
  const raw = JSON.stringify(current);
  const storage = memoryStorage([[domain.STORAGE_KEY, raw]]);
  storage.setItem = () => { throw new Error('quota'); };
  const replacement = act(current, { type: 'confirm-profile', profile });
  const result = domain.importProgress(storage, current, domain.exportBackup(replacement, now), now);
  assert.equal(result.ok, false);
  assert.equal(result.state, current);
  assert.equal(storage.memory.get(domain.STORAGE_KEY), raw);
});
