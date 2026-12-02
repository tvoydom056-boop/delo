import test from 'node:test';
import assert from 'node:assert/strict';
import { validDay, shiftDay, weekStart, monthDays, initialDailyLoop, validDailyLoop, validDailyTask, taskVersionForDay, taskScheduled, planningAvailable, dayModel, weekModel, monthModel, periodSummary, habitInsights, campaignProjection, dailyTransition } from '../dist/daily-core.mjs';

const today = '2026-12-01', timestamp = '2026-12-01T10:00:00.000Z';
const minimum = { title: 'Прочитать страницу', doneCriteria: 'Одна страница прочитана', minutes: 2 };
const practice = (overrides = {}) => ({ id: 'step', title: 'Прочитать главу', doneCriteria: 'Глава прочитана', minutes: 20, minimum, kind: 'once', purpose: 'practice', createdDay: today, projectId: 'goal', schedule: { day: today, time: '10:00' }, ...overrides });
const habit = (overrides = {}) => ({ id: 'reading', title: 'Читать книгу', doneCriteria: 'Прочитано 20 минут', minutes: 20, minimum, kind: 'daily', purpose: 'habit', createdDay: today, schedule: { day: null, time: '09:00' }, scheduleHistory: [{ fromDay: today, title: 'Читать книгу', doneCriteria: 'Прочитано 20 минут', minutes: 20, minimum, weekdays: [1, 2, 3, 4, 5], day: null, time: '09:00' }], ...overrides });
const fixture = () => ({ tasks: [practice(), habit()], projects: [{ id: 'goal', status: 'active' }], completions: [], journal: [], dailyLoop: initialDailyLoop() });
function apply(state, action, day = today) {
  const result = dailyTransition(state, action, day, `${day}T10:00:00.000Z`);
  assert.equal(result.ok, true, result.message);
  return { ...state, dailyLoop: result.dailyLoop };
}
const completed = (taskId, day, variant = 'full', overrides = {}) => ({ taskId, day, variant, purpose: taskId === 'reading' ? 'habit' : 'practice', title: taskId, plannedMinutes: variant === 'minimum' ? 2 : 20, actualMinutes: null, xp: variant === 'minimum' ? 5 : 10, ...overrides });
const deepFreeze = value => { if (value && typeof value === 'object') { Object.freeze(value); Object.values(value).forEach(deepFreeze); } return value; };

test('calendar helpers validate actual dates, cross leap years and use Monday weeks independent of host timezone', () => {
  assert.equal(validDay('2024-02-29'), true);
  assert.equal(validDay('2026-02-29'), false);
  assert.equal(validDay('2026-2-01'), false);
  assert.equal(shiftDay('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftDay('2024-03-01', -1), '2024-02-29');
  assert.equal(weekStart('2027-01-03'), '2026-12-28');
  assert.equal(weekStart('2027-01-04'), '2027-01-04');
  assert.equal(monthDays('2024-02').length, 29);
  assert.equal(monthDays('2026-02').length, 28);
  assert.deepEqual(monthDays('2026-13'), []);
  assert.equal(shiftDay('invalid', 1), null);
});

test('initial loop is fresh, structurally valid and does not add rewards or scheduled work', () => {
  const first = initialDailyLoop(), second = initialDailyLoop();
  first.plans[today] = { mainTaskId: null, mode: 'normal' };
  assert.deepEqual(second.plans, {});
  assert.equal(validDailyLoop(second, fixture()), true);
  assert.deepEqual(Object.keys(second).sort(), ['campaigns', 'pinnedHabitIds', 'plans', 'reviews', 'skips', 'version', 'weeks']);
});

test('task additions reject invalid minimum, time, archive, weekdays and out-of-order historical versions', () => {
  assert.equal(validDailyTask(practice()), true);
  assert.equal(validDailyTask(habit()), true);
  assert.equal(validDailyTask({ createdDay: today, kind: 'daily', minutes: 10 }), true);
  const invalid = [practice({ minimum: { ...minimum, minutes: 21 } }), practice({ minimum: { ...minimum, doneCriteria: '' } }), practice({ schedule: { day: '2026-02-30', time: null } }), habit({ kind: 'once' }), habit({ weekdays: [2, 2] }), habit({ archivedDay: '2026-11-30' }), habit({ schedule: { day: null, time: '24:00' } })];
  for (const task of invalid) assert.equal(validDailyTask(task), false);
  const original = habit();
  const duplicate = { ...original, scheduleHistory: [...original.scheduleHistory, { ...original.scheduleHistory[0] }] };
  assert.equal(validDailyTask(duplicate), false);
});

test('habit changes preserve past expected days, criteria, minutes, minimum and time', () => {
  const task = habit();
  task.scheduleHistory.push({ fromDay: '2026-12-03', title: 'Новый ритм чтения', doneCriteria: 'Прочитано 30 минут', minutes: 30, minimum: { ...minimum, minutes: 3 }, weekdays: [6, 7], day: null, time: '18:30' });
  assert.equal(validDailyTask(task), true);
  const past = taskVersionForDay(task, '2026-12-02'), current = taskVersionForDay(task, '2026-12-03');
  assert.equal(past.title, 'Читать книгу');
  assert.equal(past.minutes, 20);
  assert.equal(past.minimum.minutes, 2);
  assert.equal(past.schedule.time, '09:00');
  assert.equal(current.title, 'Новый ритм чтения');
  assert.equal(current.minutes, 30);
  assert.equal(taskScheduled(task, '2026-12-02'), true);
  assert.equal(taskScheduled(task, '2026-12-03'), false);
  assert.equal(taskScheduled(task, '2026-12-05'), true);
  assert.equal(taskVersionForDay(task, '2026-11-30'), null);
});

test('rescheduling a once action today does not rewrite a past expected date', () => {
  const task = practice({ createdDay: '2026-11-29', schedule: { day: '2026-12-05', time: '14:00' }, scheduleHistory: [
    { fromDay: '2026-11-29', title: 'Прочитать главу', doneCriteria: 'Глава прочитана', minutes: 20, minimum, day: '2026-11-30', time: '10:00' },
    { fromDay: today, title: 'Прочитать главу', doneCriteria: 'Глава прочитана', minutes: 20, minimum, day: '2026-12-05', time: '14:00' },
  ] });
  assert.equal(validDailyTask(task), true);
  assert.equal(taskScheduled(task, '2026-11-30'), true);
  assert.equal(taskScheduled(task, today), false);
  assert.equal(taskScheduled(task, '2026-12-05'), true);
  assert.equal(taskVersionForDay(task, '2026-11-30').schedule.time, '10:00');
});

test('archiving stops future expectations while preserving prior history and explicit prior completions', () => {
  const state = fixture();
  state.tasks[1].archivedDay = '2026-12-03';
  state.completions.push(completed('reading', '2026-12-02'));
  assert.equal(taskScheduled(state.tasks[1], '2026-12-02'), true);
  assert.equal(taskScheduled(state.tasks[1], '2026-12-03'), false);
  const model = monthModel(state, '2026-12');
  assert.equal(model.habits[0].days[1].status, 'full');
  assert.equal(model.habits[0].days[2].scheduled, false);
});

test('a same-day archive keeps explicit full/minimum/skip history and the saved minimum snapshot visible', () => {
  for (const status of ['full', 'minimum', 'skipped']) {
    const state = fixture();
    state.tasks[1].archivedDay = today;
    if (status === 'skipped') state.dailyLoop.skips[today] = ['reading'];
    else state.completions.push(completed('reading', today, status, { minimum: { ...minimum, title: 'Исторический минимум' } }));
    const model = dayModel(state, today), month = monthModel(state, '2026-12');
    assert.equal(model.habits[0].status, status);
    assert.equal(month.habits[0].days[0].status, status);
    assert.equal(month.summary.habits[status], 1);
    assert.equal(model.habits[0].scheduled, false);
    if (status !== 'skipped') assert.equal(model.habits[0].minimum.title, 'Исторический минимум');
  }
});

test('day model shares canonical completion across main, tracker and pins without changing data', () => {
  let state = fixture();
  state = apply(state, { type: 'daily-set-plan', day: today, taskId: 'step' });
  state = apply(state, { type: 'daily-set-pins', ids: ['reading'] });
  state.completions.push(completed('step', today, 'minimum'), completed('reading', today));
  const before = JSON.stringify(state);
  deepFreeze(state);
  const model = dayModel(state, today);
  assert.equal(model.mainStatus, 'minimum');
  assert.equal(model.main.key, `${today}:step`);
  assert.equal(model.main.completion, state.completions[0]);
  assert.equal(model.habits[0], model.pinnedHabits[0]);
  assert.equal(model.habits[0].status, 'full');
  assert.equal(JSON.stringify(state), before);
});

test('fallback main is explicit and never retroactively appears in historical week or month models', () => {
  let state = fixture();
  assert.equal(dayModel(state, today).mainTaskId, null);
  assert.equal(dayModel(state, today, { defaultMainTaskId: 'step' }).mainTaskId, 'step');
  state = apply(state, { type: 'daily-set-mode', day: today, mode: 'minimum' });
  assert.equal(dayModel(state, today, { defaultMainTaskId: 'step' }).mainTaskId, 'step');
  assert.equal(weekModel(state, today).days.find(item => item.day === today).mainTaskId, null);
  assert.equal(monthModel(state, '2026-12').days[0].mainTaskId, null);
});

test('unknown, explicit skip and minimum remain distinct and an unrecorded day is never a failure', () => {
  const state = fixture();
  state.dailyLoop.plans[today] = { mainTaskId: 'step', mode: 'normal' };
  state.dailyLoop.skips[today] = ['reading'];
  const summary = periodSummary(state, today, today);
  assert.deepEqual(summary.main, { full: 0, minimum: 0, skipped: 0, unknown: 1, total: 1, recorded: 0 });
  assert.deepEqual(summary.habits, { full: 0, minimum: 0, skipped: 1, unknown: 0, total: 1, recorded: 1 });
  assert.equal(dayModel(state, today).habits[0].status, 'skipped');
  assert.equal(summary.full, 0);
});

test('actual time counts only known observations, includes zero, and does not invent planned time or duplicate linked notes', () => {
  const state = fixture();
  state.completions.push(completed('step', today, 'full', { actualMinutes: 0 }), completed('reading', today));
  state.journal.push({ id: 'linked', day: today, completionKey: `${today}:step`, actualMinutes: 99 }, { id: 'standalone', day: today, completionKey: null, actualMinutes: 7 }, { id: 'partial', day: today, completionKey: null, actualMinutes: 12, attempt: { outcome: 'partial' } });
  const summary = periodSummary(state, today, today);
  assert.equal(summary.actualMinutes, 19);
  assert.equal(summary.knownMinutesCount, 3);
  assert.equal(summary.xp, 20);
  assert.equal(summary.full, 2);
});

test('week and month models keep undated backlog separate and honour calendar boundaries', () => {
  const state = fixture();
  state.tasks.push(practice({ id: 'undated', schedule: { day: null, time: null } }));
  const week = weekModel(state, today), month = monthModel(state, '2026-12');
  assert.equal(week.startDay, '2026-11-30');
  assert.equal(week.endDay, '2026-12-06');
  assert.equal(week.days.length, 7);
  assert.deepEqual(week.backlog.map(task => task.id), ['undated']);
  assert.equal(month.days.length, 31);
  assert.equal(month.habits[0].days[4].scheduled, false);
  assert.equal(week.days.find(item => item.day === today).tasks[0].taskId, 'step');
});

test('planning excludes recurring legacy work, closed goals and unavailable chapters while preserving recorded history', () => {
  const state = fixture();
  state.projects.push({ id: 'closed-goal', status: 'completed' });
  state.chapters = [{ id: 'closed', archivedAt: null, review: { note: 'Готово' } }, { id: 'archived', archivedAt: timestamp, review: null }, { id: 'locked', archivedAt: null, review: null }, { id: 'open', archivedAt: null, review: null }];
  state.attempts = [{ chapterId: 'open', stage: 'baseline', recordedAt: timestamp }];
  state.tasks.push(practice({ id: 'ordinary-once', schedule: { day: null, time: null } }), practice({ id: 'legacy-daily', kind: 'daily', schedule: null }), practice({ id: 'closed-goal-step', projectId: 'closed-goal', schedule: null }));
  for (const chapterId of ['closed', 'archived', 'locked', 'open']) {
    state.tasks.push(practice({ id: `${chapterId}-undated`, projectId: null, chapterId, schedule: null }));
    state.tasks.push(practice({ id: `${chapterId}-scheduled`, projectId: null, chapterId }));
  }
  const model = dayModel(state, today);
  assert.deepEqual(model.backlog.map(task => task.id).sort(), ['open-undated', 'ordinary-once']);
  assert.deepEqual(model.tasks.map(row => row.taskId).sort(), ['open-scheduled', 'step']);
  state.completions.push(completed('closed-scheduled', today));
  assert.equal(dayModel(state, today).tasks.some(row => row.taskId === 'closed-scheduled' && row.status === 'full'), true);
});

test('project status intervals preserve past expectations and keep archive/reopen gaps unavailable', () => {
  const state = fixture();
  state.tasks = [state.tasks[0]];
  state.projects[0] = { id: 'goal', status: 'active', statusHistory: [{ fromDay: today, status: 'active' }, { fromDay: '2026-12-02', status: 'archived' }, { fromDay: '2026-12-05', status: 'active' }, { fromDay: '2026-12-08', status: 'completed' }, { fromDay: '2026-12-10', status: 'active' }] };
  const task = state.tasks[0];
  assert.equal(periodSummary(state, today, today).unknown, 1);
  for (const [day, expected] of [[today, true], ['2026-12-03', false], ['2026-12-05', true], ['2026-12-09', false], ['2026-12-10', true]]) assert.equal(planningAvailable(state, task, day), expected);
  state.projects[0].status = 'archived';
  assert.equal(planningAvailable(state, task), false);
  assert.equal(dayModel(state, today).tasks.length, 1);
  assert.equal(periodSummary(state, today, today).total, 1);
});

test('chapter availability uses its baseline, archive and review dates in Baku without erasing earlier planned days', () => {
  const state = fixture();
  state.tasks = [practice({ projectId: null, chapterId: 'chapter' })];
  state.chapters = [{ id: 'chapter', startedAt: '2026-11-30T20:30:00Z', archivedAt: '2026-12-03T20:30:00Z', review: null }];
  state.attempts = [{ chapterId: 'chapter', stage: 'baseline', recordedAt: '2026-12-01T20:30:00Z' }];
  const task = state.tasks[0];
  assert.equal(planningAvailable(state, task, '2026-12-01'), false);
  assert.equal(planningAvailable(state, task, '2026-12-02'), true);
  assert.equal(planningAvailable(state, task, '2026-12-03'), true);
  assert.equal(planningAvailable(state, task, '2026-12-04'), false);
  assert.equal(planningAvailable(state, task), false);
  state.tasks[0].schedule.day = '2026-12-02';
  assert.equal(periodSummary(state, '2026-12-02', '2026-12-02').unknown, 1);
  state.chapters[0].archivedAt = null;
  state.chapters[0].review = { completedAt: '2026-12-03T20:30:00Z' };
  assert.equal(periodSummary(state, '2026-12-02', '2026-12-02').unknown, 1);
  assert.equal(planningAvailable(state, task, '2026-12-04'), false);
});

test('historical task versions retain project and recurrence ownership across a later move', () => {
  const state = fixture();
  const original = practice();
  state.projects = [{ id: 'goal', status: 'archived', statusHistory: [{ fromDay: today, status: 'active' }, { fromDay: '2026-12-02', status: 'archived' }] }, { id: 'other', status: 'active', statusHistory: [{ fromDay: today, status: 'archived' }, { fromDay: '2026-12-02', status: 'active' }] }];
  const base = { fromDay: today, title: original.title, doneCriteria: original.doneCriteria, minutes: 20, minimum, day: today, time: '10:00', projectId: 'goal', kind: 'once' };
  const moved = { ...original, projectId: 'other', kind: 'daily', scheduleHistory: [base, { ...base, fromDay: '2026-12-02', title: 'Новый шаг', projectId: 'other', kind: 'daily', day: '2026-12-02' }] };
  assert.equal(validDailyTask(moved), true);
  assert.equal(taskVersionForDay(moved, today).projectId, 'goal');
  assert.equal(taskVersionForDay(moved, today).kind, 'once');
  assert.equal(taskVersionForDay(moved, '2026-12-02').projectId, 'other');
  assert.equal(taskVersionForDay(moved, '2026-12-02').kind, 'daily');
  assert.equal(planningAvailable(state, moved, today), true);
  assert.equal(planningAvailable(state, moved, '2026-12-02'), true);
  for (const change of [{ projectId: 7 }, { kind: 'weekly' }]) assert.equal(validDailyTask({ ...moved, scheduleHistory: [{ ...base, ...change }] }), false);
});

test('legacy read-only migration leaves status unknown until the first observed change, then archive/reopen preserves its intervals', async () => {
  const { initialState, transition, parseBackup } = await import('../dist/state.mjs');
  const created = '2026-11-30T10:00:00Z';
  let state = initialState(created);
  const act = (action, now) => { const result = transition(state, action, now); assert.equal(result.ok, true, result.message); state = result.state; };
  act({ type: 'save-project', id: 'legacy-goal', title: 'Исходная цель', doneCriteria: 'Готов результат' }, created);
  const legacy = structuredClone(state);
  legacy.version = 2; delete legacy.dailyLoop; delete legacy.projects[0].statusHistory;
  const parsed = parseBackup(JSON.stringify({ format: 'lichnoe-delo', state: legacy }));
  assert.equal(parsed.ok, true);
  assert.equal(parsed.state.projects[0].statusHistory, undefined);
  state = parsed.state;
  act({ type: 'add-task', id: 'old-plan', title: 'Запланированный шаг', skillId: 'craft', minutes: 15, xp: 15, kind: 'once', projectId: 'legacy-goal' }, timestamp);
  act({ type: 'task-schedule', taskId: 'old-plan', day: today, time: null }, timestamp);
  const before = periodSummary(state, today, today);
  assert.equal(state.projects[0].statusHistory[0].fromDay, today);
  act({ type: 'save-project', id: 'legacy-goal', title: 'Исходная цель', doneCriteria: 'Готов результат', status: 'archived' }, '2026-12-02T10:00:00Z');
  act({ type: 'save-project', id: 'legacy-goal', title: 'Исходная цель', doneCriteria: 'Готов результат', status: 'active' }, '2026-12-05T10:00:00Z');
  assert.equal(periodSummary(state, today, today).unknown, before.unknown);
  assert.equal(periodSummary(state, today, today).total, 1);
  const task = state.tasks.find(item => item.id === 'old-plan');
  assert.equal(planningAvailable(state, task, '2026-12-03'), false);
  assert.equal(planningAvailable(state, task, '2026-12-05'), true);
});

for (const firstWrite of ['archive', 'unrelated']) test(`legacy dated expectation survives its first ${firstWrite} write without inventing a past project status`, async () => {
  const { initialState, transition, parseBackup } = await import('../dist/state.mjs');
  const previous = '2026-11-30', previousTime = `${previous}T10:00:00Z`;
  let state = initialState(previousTime);
  const act = (action, now = previousTime) => { const result = transition(state, action, now); assert.equal(result.ok, true, result.message); state = result.state; };
  act({ type: 'save-project', id: 'legacy', title: 'Прежняя цель', doneCriteria: 'Готов результат' });
  act({ type: 'add-task', id: 'legacy-dated', title: 'Назначенный шаг', skillId: 'craft', minutes: 15, xp: 15, kind: 'once', projectId: 'legacy' });
  act({ type: 'task-schedule', taskId: 'legacy-dated', day: previous, time: null });
  const legacy = structuredClone(state);
  legacy.version = 2; delete legacy.dailyLoop; delete legacy.projects[0].statusHistory;
  const migrated = parseBackup(JSON.stringify({ format: 'lichnoe-delo', state: legacy }));
  assert.equal(migrated.ok, true);
  state = migrated.state;
  const before = periodSummary(state, previous, previous);
  assert.equal(before.unknown, 1);
  const action = firstWrite === 'archive' ? { type: 'save-project', id: 'legacy', title: 'Прежняя цель', doneCriteria: 'Готов результат', status: 'archived' } : { type: 'daily-set-mode', day: today, mode: 'minimum' };
  act(action, timestamp);
  const after = periodSummary(state, previous, previous);
  assert.equal(after.total, 1);
  assert.equal(after.unknown, before.unknown);
  assert.equal(dayModel(state, previous).tasks.length, 1);
  assert.equal(state.projects[0].statusHistory[0].fromDay, today);
  assert.equal(state.projects[0].statusHistory.some(item => item.fromDay < today), false);
  assert.equal(state.completions.length, 0);
  const task = state.tasks.find(item => item.id === 'legacy-dated');
  if (firstWrite === 'archive') {
    assert.equal(planningAvailable(state, task), false);
    assert.equal(dayModel(state, previous).backlog.length, 0);
    assert.equal(planningAvailable(state, task, today), false);
  }
});

test('editing a scheduled step updates the current effective version while preserving its prior title and project', async () => {
  const { initialState, transition } = await import('../dist/state.mjs');
  let state = initialState(timestamp);
  const act = (action, now = timestamp) => { const result = transition(state, action, now); assert.equal(result.ok, true, result.message); state = result.state; };
  act({ type: 'save-project', id: 'edit-goal', title: 'Рабочая цель', doneCriteria: 'Готов результат' });
  act({ type: 'add-task', id: 'edit-step', title: 'Первое название шага', skillId: 'craft', minutes: 15, xp: 15, kind: 'once', projectId: 'edit-goal' });
  act({ type: 'task-schedule', taskId: 'edit-step', day: today, time: '14:00' });
  act({ type: 'update-task', taskId: 'edit-step', title: 'Новое название шага', skillId: 'craft', minutes: 20, xp: 15, kind: 'once', projectId: 'edit-goal' }, '2026-12-02T10:00:00Z');
  const task = state.tasks.find(item => item.id === 'edit-step');
  assert.equal(task.title, 'Новое название шага');
  assert.equal(taskVersionForDay(task, today).title, 'Первое название шага');
  assert.equal(taskVersionForDay(task, '2026-12-02').title, 'Новое название шага');
  assert.equal(taskVersionForDay(task, today).projectId, 'edit-goal');
  assert.equal(taskVersionForDay(task, today).kind, 'once');
});

test('a full once completion removes subsequent expectations, while minimum keeps the full action available', () => {
  const state = fixture();
  state.tasks[0].schedule.day = '2026-12-02';
  state.completions.push(completed('step', today, 'minimum'));
  assert.equal(dayModel(state, '2026-12-02').tasks.length, 1);
  state.completions[0].variant = 'full';
  assert.equal(dayModel(state, '2026-12-02').tasks.length, 0);
});

function insightFixture(count = 14, withCount = 7) {
  const state = fixture();
  state.tasks[0].kind = 'daily';
  for (let index = 0; index < count; index++) {
    const day = shiftDay(today, index);
    state.dailyLoop.plans[day] = { mainTaskId: 'step', mode: 'normal' };
    if (index < withCount) state.completions.push(completed('reading', day, index % 2 ? 'minimum' : 'full'));
    else state.dailyLoop.skips[day] = ['reading'];
    if (index % 3 === 0) state.completions.push(completed('step', day, 'full'));
    else if (index % 3 === 1) state.completions.push(completed('step', day, 'minimum'));
    else state.dailyLoop.skips[day] = [...(state.dailyLoop.skips[day] || []), 'step'];
  }
  return state;
}

test('insight groups have reproducible n/N for full and minimum at exactly 14 jointly observed days', () => {
  const state = insightFixture();
  const result = habitInsights(state, 'reading', { startDay: today, endDay: '2026-12-14' });
  assert.equal(result.ready, true);
  assert.equal(result.jointlyObserved, 14);
  assert.deepEqual(result.groups.withHabit, { n: 7, full: 3, minimum: 2, skipped: 2, fullRate: 3 / 7, minimumRate: 2 / 7 });
  assert.deepEqual(result.groups.withoutHabit, { n: 7, full: 2, minimum: 3, skipped: 2, fullRate: 2 / 7, minimumRate: 3 / 7 });
});

test('insights suppress insufficient, imbalanced and missing data instead of treating blanks as negative', () => {
  assert.equal(habitInsights(insightFixture(13), 'reading', { startDay: today, endDay: '2026-12-14' }).ready, false);
  assert.equal(habitInsights(insightFixture(14, 10), 'reading', { startDay: today, endDay: '2026-12-14' }).ready, false);
  const state = insightFixture();
  delete state.dailyLoop.skips['2026-12-14'];
  const result = habitInsights(state, 'reading', { startDay: today, endDay: '2026-12-31' });
  assert.equal(result.jointlyObserved, 13);
  assert.equal(result.groups.withoutHabit.n, 6);
  assert.equal(result.ready, false);
  assert.equal(habitInsights(fixture(), 'reading', { startDay: today, endDay: '2026-12-31' }).groups.withoutHabit.fullRate, null);
});

test('plan, mode, focus and pins are pure changes that cannot create completions, XP or skill growth', () => {
  const state = deepFreeze(fixture());
  for (const action of [{ type: 'daily-set-plan', day: today, taskId: 'step' }, { type: 'daily-set-mode', day: today, mode: 'minimum' }, { type: 'daily-set-focus', week: '2026-11-30', focus: 'Прочитать одну главу', habitId: 'reading' }, { type: 'daily-set-pins', ids: ['reading'] }]) {
    const result = dailyTransition(state, action, today, timestamp);
    assert.equal(result.ok, true, result.message);
    assert.equal(Object.hasOwn(result, 'state'), false);
  }
  assert.equal(state.completions.length, 0);
  assert.deepEqual(state.dailyLoop, initialDailyLoop());
});

test('invalid plans, modes, references and more than three pinned habits are rejected unchanged', () => {
  const state = fixture();
  for (const action of [{ type: 'daily-set-plan', day: today, taskId: 'missing' }, { type: 'daily-set-plan', day: '2026-02-30', taskId: 'step' }, { type: 'daily-set-mode', day: today, mode: 'quiet' }, { type: 'daily-set-focus', week: today, focus: 'Фокус', habitId: null }, { type: 'daily-set-focus', week: '2026-11-30', focus: 'Фокус', habitId: 'step' }, { type: 'daily-set-pins', ids: ['reading', 'reading'] }, { type: 'daily-set-pins', ids: ['a', 'b', 'c', 'd'] }]) {
    const result = dailyTransition(state, action, today, timestamp);
    assert.equal(result.ok, false);
    assert.equal(result.dailyLoop, state.dailyLoop);
  }
});

test('a habit can be the explicit main task without duplicate occurrences or correlation with itself', () => {
  let state = fixture();
  state.tasks = state.tasks.filter(task => task.purpose === 'habit');
  state.tasks[0].scheduleHistory[0].weekdays = [1, 2, 3, 4, 5, 6, 7];
  for (let index = 0; index < 14; index++) {
    const day = shiftDay(today, index);
    state = apply(state, { type: 'daily-set-plan', day, taskId: 'reading' });
    if (index % 2) state.dailyLoop.skips[day] = ['reading'];
    else state.completions.push(completed('reading', day, index % 4 ? 'minimum' : 'full'));
  }
  const model = dayModel(state, today);
  assert.equal(model.mainTaskId, 'reading');
  assert.equal(model.main.key, model.habits[0].key);
  const insights = habitInsights(state, 'reading', { startDay: today, endDay: '2026-12-14' });
  assert.equal(insights.jointlyObserved, 0);
  assert.equal(insights.ready, false);
  const summary = periodSummary(state, today, '2026-12-14');
  assert.equal(summary.total, 14);
  assert.equal(summary.skipped, 7);
  assert.equal(summary.main.full, 4);
  assert.equal(summary.habits.full, 4);
});

test('habit main selection rejects an unrecorded off-day while preserving scheduled and explicitly recorded choices', () => {
  const state = fixture();
  state.tasks[1].scheduleHistory[0].weekdays = [2];
  const offDay = '2026-12-02', currentDay = '2026-12-03';
  const choose = day => dailyTransition(state, { type: 'daily-set-plan', day, taskId: 'reading' }, currentDay, `${currentDay}T10:00:00Z`);
  assert.equal(choose(today).ok, true);
  const rejected = choose(offDay);
  assert.equal(rejected.ok, false);
  assert.equal(rejected.dailyLoop, state.dailyLoop);
  assert.equal(taskScheduled(state.tasks[1], offDay), false);
  state.completions.push(completed('reading', offDay));
  assert.equal(choose(offDay).ok, true);
  assert.equal(taskScheduled(state.tasks[1], offDay), false);
  state.completions = [];
  state.dailyLoop.skips[offDay] = ['reading'];
  assert.equal(choose(offDay).ok, true);
  assert.equal(taskScheduled(state.tasks[1], offDay), false);
});

test('scheduled non-main actions count as unknown obligations and share one occurrence with main and completion views', () => {
  const state = fixture();
  state.tasks = [state.tasks[0]];
  let summary = periodSummary(state, today, today);
  assert.equal(dayModel(state, today).tasks.length, 1);
  assert.equal(summary.total, 1);
  assert.equal(summary.unknown, 1);
  assert.equal(summary.recorded, 0);
  state.dailyLoop.plans[today] = { mainTaskId: 'step', mode: 'normal', projectId: 'goal' };
  state.completions.push(completed('step', today, 'full', { projectId: 'goal' }));
  summary = periodSummary(state, today, today);
  assert.equal(summary.total, 1);
  assert.equal(summary.full, 1);
  assert.equal(summary.unknown, 0);
  assert.equal(summary.main.full, 1);
});

test('saved rows expose criterion snapshots and preserve an explicit null minimum after same-day template edits', () => {
  const state = fixture();
  state.completions.push(completed('reading', today, 'full', { title: 'Прежняя привычка', doneCriteria: 'Прежний критерий выполнен', minimum: null }));
  state.tasks[1].scheduleHistory[0].doneCriteria = 'Новый критерий';
  state.tasks[1].scheduleHistory[0].minimum = { ...minimum, title: 'Новый минимум' };
  const row = dayModel(state, today).habits[0];
  assert.equal(row.doneCriteria, 'Прежний критерий выполнен');
  assert.equal(row.minimum, null);
  assert.equal(row.task.doneCriteria, 'Новый критерий');
  assert.equal(row.title, 'Прежняя привычка');
});

test('legacy saved rows use linked historical criteria or remain unknown rather than copying the current template', () => {
  const state = fixture();
  state.completions.push(completed('step', today));
  assert.equal(dayModel(state, today, { defaultMainTaskId: 'step' }).main.doneCriteria, '');
  state.journal.push({ id: 'old', completionKey: `${today}:step`, attempt: { doneCriteria: 'Сохранённый полный критерий' } });
  assert.equal(dayModel(state, today, { defaultMainTaskId: 'step' }).main.doneCriteria, 'Сохранённый полный критерий');
  state.completions[0].variant = 'minimum';
  state.journal[0].attempt = { variant: 'minimum', doneCriteria: 'Одна страница прочитана', fullCriteria: 'Сохранённый полный критерий' };
  assert.equal(dayModel(state, today, { defaultMainTaskId: 'step' }).main.doneCriteria, 'Сохранённый полный критерий');
  state.completions[0].doneCriteria = '';
  assert.equal(dayModel(state, today, { defaultMainTaskId: 'step' }).main.doneCriteria, '');
});

test('plan and mode transitions retain project snapshots without attributing unknown historical plans to a current assignment', () => {
  let state = apply(fixture(), { type: 'daily-set-plan', day: today, taskId: 'step' });
  assert.equal(state.dailyLoop.plans[today].projectId, 'goal');
  state.projects.push({ id: 'other', status: 'active' });
  state.tasks[0].projectId = 'other';
  state = apply(state, { type: 'daily-set-mode', day: today, mode: 'minimum' });
  assert.equal(state.dailyLoop.plans[today].projectId, 'goal');
  state.dailyLoop.plans['2026-11-30'] = { mainTaskId: 'step', mode: 'normal' };
  state = apply(state, { type: 'daily-set-mode', day: '2026-11-30', mode: 'minimum' });
  assert.equal(state.dailyLoop.plans['2026-11-30'].projectId, null);
  state.dailyLoop.plans['2026-11-30'] = { mainTaskId: 'step', mode: 'normal' };
  state.completions.push(completed('step', '2026-11-30', 'full', { projectId: 'goal' }));
  state = apply(state, { type: 'daily-set-mode', day: '2026-11-30', mode: 'minimum' });
  assert.equal(state.dailyLoop.plans['2026-11-30'].projectId, 'goal');
  const invalid = structuredClone(state.dailyLoop);
  invalid.plans[today].projectId = 'missing';
  assert.equal(validDailyLoop(invalid, state), false);
});

test('closed weekly review persists its next focus atomically and monthly review does not change it', () => {
  let state = fixture();
  state = apply(state, { type: 'daily-save-review', kind: 'week', period: '2026-11-23', note: 'Помогал небольшой шаг', focus: 'Дочитать главу', habitId: 'reading' });
  assert.equal(state.dailyLoop.reviews['week:2026-11-23'].note, 'Помогал небольшой шаг');
  assert.deepEqual(state.dailyLoop.weeks['2026-11-30'], { focus: 'Дочитать главу', habitId: 'reading' });
  state = apply(state, { type: 'daily-save-review', kind: 'month', period: '2026-11', note: 'Нагрузка стала понятнее' });
  assert.equal(state.dailyLoop.reviews['month:2026-11'].period, '2026-11');
  assert.equal(state.dailyLoop.weeks['2026-11-30'].focus, 'Дочитать главу');
  assert.equal(state.completions.length, 0);
});

test('future/current period reviews, bad next focus and invalid review import are rejected', () => {
  const state = fixture();
  for (const action of [{ kind: 'week', period: '2026-11-30', note: 'Ещё идёт' }, { kind: 'month', period: '2026-12', note: 'Ещё идёт' }, { kind: 'week', period: '2026-11-23', note: 'Итог', focus: 'x'.repeat(501) }, { kind: 'week', period: '2026-11-23', note: 'Итог', habitId: 'missing' }]) assert.equal(dailyTransition(state, { type: 'daily-save-review', ...action }, today, timestamp).ok, false);
  state.dailyLoop.reviews['week:2026-11-23'] = { kind: 'week', period: '2026-11-30', note: '', updatedAt: timestamp };
  assert.equal(validDailyLoop(state.dailyLoop, state), false);
});

test('loop validation rejects conflicting skip/completion, orphan plans, bad focus and duplicate active campaigns', () => {
  const state = fixture();
  const cases = [
    { ...initialDailyLoop(), plans: { [today]: { mainTaskId: 'missing', mode: 'normal' } } },
    { ...initialDailyLoop(), skips: { [today]: ['reading', 'reading'] } },
    { ...initialDailyLoop(), weeks: { [today]: { focus: 'Фокус', habitId: null } } },
    { ...initialDailyLoop(), pinnedHabitIds: ['step'] },
    { ...initialDailyLoop(), version: 2 },
  ];
  for (const loop of cases) assert.equal(validDailyLoop(loop, state), false);
  state.completions.push(completed('reading', today));
  state.dailyLoop.skips[today] = ['reading'];
  assert.equal(validDailyLoop(state.dailyLoop, state), false);
});

test('campaign boundaries 0/1/30/31/60/61/90/91 produce calendar stages with no automatic workload or XP', () => {
  const state = apply(fixture(), { type: 'daily-start-campaign', id: 'campaign', projectId: 'goal' });
  const campaign = state.dailyLoop.campaigns[0];
  for (const [number, phase] of [[0, 'Не началась'], [1, 'Фундамент'], [30, 'Фундамент'], [31, 'Разгон'], [60, 'Разгон'], [61, 'Рывок'], [90, 'Рывок'], [91, 'Итог']]) {
    const model = campaignProjection(state, campaign, shiftDay(today, number - 1));
    assert.equal(model.dayNumber, number);
    assert.equal(model.phase, phase);
    assert.equal(model.needsReview, number > 90);
    assert.equal(model.endDay, '2027-02-28');
  }
  assert.equal(state.completions.length, 0);
  assert.equal(state.tasks[0].minutes, 20);
});

test('campaign summary is limited to its chosen project and waits for explicit finish before restarting', () => {
  let state = apply(fixture(), { type: 'daily-start-campaign', id: 'first', projectId: 'goal' });
  state.completions.push(completed('step', today, 'full', { projectId: 'goal', actualMinutes: 15 }), completed('reading', today, 'full', { actualMinutes: 20 }));
  assert.equal(campaignProjection(state, state.dailyLoop.campaigns[0], today).summary.actualMinutes, 15);
  assert.equal(campaignProjection(state, state.dailyLoop.campaigns[0], today).summary.full, 1);
  assert.equal(dailyTransition(state, { type: 'daily-finish-campaign', id: 'first' }, '2027-02-28', '2027-02-28T10:00:00Z').ok, false);
  assert.equal(dailyTransition(state, { type: 'daily-start-campaign', id: 'second', projectId: 'goal' }, '2027-03-01', '2027-03-01T10:00:00Z').ok, false);
  state = apply(state, { type: 'daily-finish-campaign', id: 'first' }, '2027-03-01');
  state = apply(state, { type: 'daily-start-campaign', id: 'second', projectId: 'goal' }, '2027-03-01');
  assert.equal(state.dailyLoop.campaigns.length, 2);
  assert.equal(state.dailyLoop.campaigns[0].status, 'completed');
  assert.equal(state.dailyLoop.campaigns[1].startDay, '2027-03-01');
});

test('moving a task from goal A to B cannot move historical results, minutes or known plans into campaign B', () => {
  const state = fixture();
  state.projects.push({ id: 'other', status: 'active' });
  state.tasks[0].kind = 'daily';
  state.completions.push(completed('step', today, 'full', { projectId: 'goal', actualMinutes: 17 }));
  state.dailyLoop.plans[today] = { mainTaskId: 'step', mode: 'normal', projectId: 'goal' };
  state.journal.push({ id: 'result-a', day: today, completionKey: `${today}:step`, actualMinutes: 17, attempt: { projectId: 'goal' } }, { id: 'partial-a', day: today, completionKey: null, actualMinutes: 4, attempt: { projectId: 'goal' } }, { id: 'partial-b', day: today, completionKey: null, actualMinutes: 3, attempt: { projectId: 'other' } });
  state.tasks[0].projectId = 'other';
  const campaign = { id: 'b', projectId: 'other', startDay: today, status: 'active', finishedAt: null };
  const summaryB = campaignProjection(state, campaign, today).summary;
  assert.equal(summaryB.full, 0);
  assert.equal(summaryB.main.total, 0);
  assert.equal(summaryB.total, 0);
  assert.equal(summaryB.xp, 0);
  assert.equal(summaryB.actualMinutes, 3);
  const summaryA = campaignProjection(state, { ...campaign, projectId: 'goal' }, today).summary;
  assert.equal(summaryA.full, 1);
  assert.equal(summaryA.main.full, 1);
  assert.equal(summaryA.actualMinutes, 21);
});

test('legacy campaign plans use only same-day completion ownership and do not guess an unknown past project', () => {
  const state = fixture();
  state.projects.push({ id: 'other', status: 'active' });
  state.tasks[0].kind = 'daily';
  state.tasks[0].projectId = 'other';
  state.completions.push(completed('step', today, 'full', { projectId: 'goal' }));
  state.dailyLoop.plans[today] = { mainTaskId: 'step', mode: 'normal' };
  state.dailyLoop.plans['2026-12-02'] = { mainTaskId: 'step', mode: 'normal' };
  const campaign = { id: 'b', projectId: 'other', startDay: today, status: 'active', finishedAt: null };
  assert.equal(campaignProjection(state, campaign, '2026-12-02').summary.main.total, 0);
  assert.equal(campaignProjection(state, campaign, '2026-12-02').summary.full, 0);
  const original = campaignProjection(state, { ...campaign, projectId: 'goal' }, '2026-12-02').summary;
  assert.equal(original.main.total, 1);
  assert.equal(original.main.full, 1);
  assert.equal(original.main.unknown, 0);
  state.dailyLoop.plans[today].projectId = null;
  assert.equal(campaignProjection(state, { ...campaign, projectId: 'goal' }, today).summary.main.total, 0);
});

test('campaign can be stopped explicitly without losing history or accepting a duplicate id', () => {
  let state = apply(fixture(), { type: 'daily-start-campaign', id: 'first', projectId: 'goal' });
  state = apply(state, { type: 'daily-stop-campaign', id: 'first' });
  assert.equal(state.dailyLoop.campaigns[0].status, 'stopped');
  assert.equal(dailyTransition(state, { type: 'daily-start-campaign', id: 'first', projectId: 'goal' }, today, timestamp).ok, false);
  assert.equal(validDailyLoop(state.dailyLoop, state), true);
});

test('stopped campaign totals freeze at the recorded Baku stop day instead of absorbing later work', () => {
  let state = apply(fixture(), { type: 'daily-start-campaign', id: 'first', projectId: 'goal' });
  state.completions.push(completed('step', today, 'minimum', { projectId: 'goal', actualMinutes: 2 }), completed('step', '2026-12-03', 'full', { projectId: 'goal', actualMinutes: 20 }));
  state = apply(state, { type: 'daily-stop-campaign', id: 'first' }, '2026-12-02');
  const model = campaignProjection(state, state.dailyLoop.campaigns[0], '2027-01-01');
  assert.equal(model.summary.actualMinutes, 2);
  assert.equal(model.summary.minimum, 1);
  assert.equal(model.summary.full, 0);
});

test('two active campaigns and malformed campaign references are rejected on import', () => {
  const state = fixture();
  const first = { id: 'first', projectId: 'goal', startDay: today, status: 'active', finishedAt: null };
  state.dailyLoop.campaigns = [first, { ...first, id: 'second' }];
  assert.equal(validDailyLoop(state.dailyLoop, state), false);
  state.dailyLoop.campaigns = [{ ...first, projectId: 'missing' }];
  assert.equal(validDailyLoop(state.dailyLoop, state), false);
});
