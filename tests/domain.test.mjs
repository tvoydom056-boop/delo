import test from 'node:test';
import assert from 'node:assert/strict';
import { createState, validateState, applyAction, todayKey, addDays, weekStart, weekDays, monthKey, daysInMonth, shiftMonth, dayData, mainTask, taskResult, habitResult, tasksForDay, scheduledHabits, isTaskDone, campaignProgress, periodStats, financeSummary, nutritionSummary, workoutStats, habitStats, analytics } from '../src/domain.mjs';
import { createDemo } from '../src/demo.mjs';

const TODAY = todayKey();
const START = addDays(TODAY, -50);
const YESTERDAY = addDays(TODAY, -1);
const TOMORROW = addDays(TODAY, 1);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6fVQAAAAASUVORK5CYII=';
const act = (state, type, payload, today = TODAY) => applyAction(state, { type, payload }, { today });
const task = (id = 'task', extra = {}) => ({ id, title: 'Важное дело', minimum: 'Пять минут', day: TODAY, time: '', priority: 'normal', notes: '', goalId: null, stepId: null, createdDay: START, archivedDay: null, ...extra });
const habit = (id = 'habit', extra = {}) => ({ id, title: 'Прогулка', minimum: 'Выйти из дома', weekdays: [1, 2, 3, 4, 5, 6, 7], time: '', pinned: true, createdDay: START, archivedDay: null, ...extra });
const goal = (extra = {}) => ({ id: 'goal', title: 'Полезный проект', reason: 'Есть смысл', targetDay: addDays(TODAY, 60), steps: [{ id: 'step', title: 'Первый шаг', done: false }], archived: false, ...extra });
const baseTask = () => act(createState(), 'TASK_UPSERT', task());
const baseHabit = () => act(createState(), 'HABIT_UPSERT', habit());
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };

test('календарь использует Baku и строго проверяет реальные даты', () => {
  assert.equal(todayKey(new Date('2026-01-31T19:59:59Z')), '2026-01-31');
  assert.equal(todayKey(new Date('2026-01-31T20:00:00Z')), '2026-02-01');
  assert.equal(addDays('2024-02-28', 1), '2024-02-29');
  assert.equal(addDays('2024-02-29', 1), '2024-03-01');
  assert.equal(addDays('2026-01-01', -1), '2025-12-31');
  assert.throws(() => addDays('2026-02-29', 1));
  assert.throws(() => addDays('2026-13-01', 1));
  assert.throws(() => addDays('2026-01-01', 0.5));
  assert.throws(() => todayKey('ошибка'));
});

test('неделя начинается в понедельник, месяцы сдвигаются через год', () => {
  assert.equal(weekStart('2026-11-29'), '2026-11-23');
  assert.deepEqual(weekDays('2026-12-01'), ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 2), '2027-02');
  assert.equal(daysInMonth('2024-02'), 29);
  assert.equal(daysInMonth('2100-02'), 28);
  assert.throws(() => daysInMonth('2026-00'));
});

test('настоящий новый профиль пуст и не содержит выдуманных отметок', () => {
  const state = createState();
  assert.equal(state.onboarded, false); assert.equal(state.demo, false);
  for (const key of ['tasks', 'habits', 'goals', 'campaigns', 'food', 'finance', 'workouts', 'journal', 'vision']) assert.deepEqual(state[key], []);
  assert.deepEqual(state.days, {});
  assert.equal(taskResult(state, 'missing', TODAY), 'unknown');
  assert.equal(habitResult(state, 'missing', TODAY), 'unknown');
  assert.equal(periodStats(state, YESTERDAY, TODAY).completionRate, null);
  assert.equal(campaignProgress(state, TODAY), null);
});

test('валидатор и selectors возвращают независимые данные', () => {
  let state = baseTask(); state = act(state, 'DAY_MAIN', { day: TODAY, taskId: 'task' });
  const validated = validateState(state); validated.tasks[0].title = 'Изменено'; validated.days[TODAY].mainTaskSnapshot.title = 'Изменено';
  const data = dayData(state, TODAY); data.mainTaskSnapshot.title = 'Изменено';
  const main = mainTask(state, TODAY); main.title = 'Изменено';
  assert.equal(state.tasks[0].title, 'Важное дело'); assert.equal(mainTask(state, TODAY).title, 'Важное дело');
  const defaults = dayData(state, YESTERDAY); defaults.taskResults.bad = {}; assert.equal(state.days[YESTERDAY], undefined);
});

test('действия не мутируют замороженный вход и не увеличивают revision', () => {
  const state = baseTask(); state.revision = 8; const before = structuredClone(state); freeze(state);
  const next = act(state, 'TASK_RESULT', { id: 'task', day: TODAY, status: 'minimum', minutes: 5 });
  assert.deepEqual(state, before); assert.equal(next.revision, 8); assert.equal(taskResult(next, 'task', TODAY), 'minimum');
});

test('ONBOARD заменяет демо личным профилем, создаёт только намерения', () => {
  const demo = createDemo(); demo.revision = 3;
  const state = act(demo, 'ONBOARD', { name: 'Ирина', goalTitle: 'Закончить проект', minimum: 'Открыть файл', habitTitles: ['Чтение'], modules: { money: false }, ids: { goalId: 'new-goal', taskId: 'new-task', habitIds: ['new-habit'] } });
  assert.equal(state.demo, false); assert.equal(state.onboarded, true); assert.equal(state.settings.name, 'Ирина'); assert.equal(state.settings.modules.money, false); assert.equal(state.revision, 3);
  assert.equal(state.tasks.length, 1); assert.equal(state.habits.length, 1); assert.equal(state.goals.length, 1); assert.equal(mainTask(state, TODAY).id, 'new-task');
  assert.deepEqual(state.days[TODAY].taskResults, {}); assert.deepEqual(state.days[TODAY].habitResults, {}); assert.deepEqual(state.finance, []);
  assert.throws(() => act(createState(), 'ONBOARD', { name: 'А', goalTitle: 'Цель', minimum: '', habitTitles: [], modules: {}, ids: { habitIds: [] } }), /id цели/);
});

test('настройки обновляются частично, неверные настройки не проглатываются', () => {
  const state = act(createState(), 'PROFILE_UPDATE', { name: 'Анна', modules: { food: false }, nutritionGoals: { protein: 130 } });
  assert.equal(state.settings.modules.today, true); assert.equal(state.settings.modules.food, false); assert.equal(state.settings.nutritionGoals.protein, 130); assert.equal(state.settings.nutritionGoals.waterMl, 2000);
  assert.throws(() => act(state, 'PROFILE_UPDATE', { modules: 5 }));
  assert.throws(() => act(state, 'PROFILE_UPDATE', { settings: {} }));
});

test('облегчённый день ничего не завершает, minimum не считается full', () => {
  let state = act(baseTask(), 'DAY_UPDATE', { day: TODAY, energy: 'low' });
  assert.equal(taskResult(state, 'task', TODAY), 'unknown');
  state = act(state, 'TASK_RESULT', { id: 'task', day: TODAY, status: 'minimum' });
  assert.equal(isTaskDone(state, 'task'), false); assert.equal(tasksForDay(state, TODAY).length, 1);
  state = act(state, 'TASK_RESULT', { id: 'task', day: TODAY, status: 'full', minutes: 30 });
  assert.equal(isTaskDone(state, 'task'), true); assert.equal(Object.keys(state.days[TODAY].taskResults).length, 1);
  assert.equal(periodStats(state, TODAY, TODAY).full, 1); assert.equal(periodStats(state, TODAY, TODAY).minimum, 0);
  state = act(state, 'TASK_RESULT', { id: 'task', day: TODAY, status: 'unknown' });
  assert.equal(taskResult(state, 'task', TODAY), 'unknown'); assert.equal(isTaskDone(state, 'task'), false);
});

test('полное выполнение имеет одну фактическую дату, минимум можно довыполнить позже', () => {
  let state = act(baseTask(), 'TASK_RESULT', { id: 'task', day: YESTERDAY, status: 'minimum' });
  state = act(state, 'TASK_RESULT', { id: 'task', day: TODAY, status: 'full' });
  assert.equal(taskResult(state, 'task', YESTERDAY), 'minimum'); assert.equal(taskResult(state, 'task', TODAY), 'full');
  assert.throws(() => act(state, 'TASK_RESULT', { id: 'task', day: YESTERDAY, status: 'full' }), /другой день/);
  assert.throws(() => act(state, 'DAY_MAIN', { day: TOMORROW, taskId: 'task' }), /будущ/);
  assert.equal(mainTask(act(state, 'DAY_MAIN', { day: TODAY, taskId: 'task' }), TODAY).id, 'task');
});

test('перенос и rename сохраняют снимки названия и цели фактического результата', () => {
  let state = act(createState(), 'GOAL_UPSERT', goal());
  state = act(state, 'TASK_UPSERT', task('task', { day: YESTERDAY, goalId: 'goal', stepId: 'step' }));
  state = act(state, 'TASK_RESULT', { id: 'task', day: YESTERDAY, status: 'minimum' });
  state = act(state, 'TASK_UPSERT', { id: 'task', title: 'Новое название', day: TODAY, goalId: null, stepId: null });
  assert.equal(tasksForDay(state, YESTERDAY)[0].title, 'Важное дело'); assert.equal(tasksForDay(state, YESTERDAY)[0].goalId, 'goal');
  assert.equal(tasksForDay(state, TODAY)[0].title, 'Новое название');
  assert.equal(state.days[YESTERDAY].taskResults.task.title, 'Важное дело');
});

test('просроченные дела сами не переносятся, выполненные остаются в истории', () => {
  let state = act(baseTask(), 'TASK_UPSERT', { id: 'task', day: YESTERDAY });
  assert.equal(tasksForDay(state, TODAY).length, 0); assert.equal(tasksForDay(state, YESTERDAY).length, 1);
  state = act(state, 'TASK_RESULT', { id: 'task', day: YESTERDAY, status: 'full' });
  state = act(state, 'TASK_UPSERT', { id: 'task', day: TOMORROW });
  assert.equal(tasksForDay(state, YESTERDAY).length, 1); assert.equal(tasksForDay(state, TOMORROW).length, 0);
});

test('явно созданное вчерашнее дело можно отметить вчера, будущее выполнение запрещено', () => {
  let state = act(createState(), 'TASK_UPSERT', { id: 'backfill', title: 'Вчерашнее дело', day: YESTERDAY });
  assert.equal(state.tasks[0].createdDay, YESTERDAY); assert.equal(tasksForDay(state, YESTERDAY)[0].id, 'backfill');
  state = act(state, 'TASK_RESULT', { id: 'backfill', day: YESTERDAY, status: 'full' });
  assert.equal(taskResult(state, 'backfill', YESTERDAY), 'full'); assert.equal(isTaskDone(state, 'backfill'), true);
  assert.throws(() => act(state, 'TASK_RESULT', { id: 'backfill', day: TOMORROW, status: 'full' }), /будущ/);
});

test('явно выбранное главное сохраняет название даже до выполнения', () => {
  let state = act(baseTask(), 'DAY_MAIN', { day: YESTERDAY, taskId: 'task' });
  state = act(state, 'TASK_UPSERT', { id: 'task', title: 'Переименованное дело' });
  assert.equal(mainTask(state, YESTERDAY).title, 'Важное дело');
  state = act(state, 'TASK_DELETE', { id: 'task' });
  assert.equal(mainTask(state, YESTERDAY).title, 'Важное дело'); assert.equal(state.tasks.length, 1); assert.equal(state.tasks[0].archivedDay, TODAY);
  state = act(state, 'DAY_MAIN', { day: YESTERDAY, taskId: null }); assert.equal(mainTask(state, YESTERDAY), null);
});

test('архив не оставляет активное главное дело без результата на сегодня', () => {
  let state = act(baseTask(), 'DAY_MAIN', { day: TODAY, taskId: 'task' });
  state = act(state, 'DAY_MAIN', { day: YESTERDAY, taskId: 'task' });
  state = act(state, 'TASK_DELETE', { id: 'task' });
  assert.equal(mainTask(state, TODAY), null); assert.equal(mainTask(state, YESTERDAY).title, 'Важное дело');
  assert.equal(dayData(state, TODAY).mainTaskSnapshot.title, 'Важное дело');
  assert.equal(tasksForDay(state, TODAY).length, 0);
});

test('архив сохраняет фактически отмеченное главное и возможность исправить его результат', () => {
  let state = act(baseTask(), 'DAY_MAIN', { day: TODAY, taskId: 'task' });
  state = act(state, 'TASK_RESULT', { id: 'task', day: TODAY, status: 'minimum' }); state = act(state, 'TASK_DELETE', { id: 'task' });
  assert.equal(mainTask(state, TODAY).title, 'Важное дело'); assert.equal(taskResult(state, 'task', TODAY), 'minimum');
  state = act(state, 'TASK_RESULT', { id: 'task', day: TODAY, status: 'full' }); assert.equal(taskResult(state, 'task', TODAY), 'full'); assert.equal(mainTask(state, TODAY).title, 'Важное дело');
});

test('выполненное сегодня дело исчезает из будущего главного, сохраняя прошлый снимок', () => {
  let state = act(baseTask(), 'DAY_MAIN', { day: YESTERDAY, taskId: 'task' }); state = act(state, 'DAY_MAIN', { day: TODAY, taskId: 'task' }); state = act(state, 'DAY_MAIN', { day: TOMORROW, taskId: 'task' });
  state = act(state, 'TASK_RESULT', { id: 'task', day: TODAY, status: 'full' });
  assert.equal(mainTask(state, TOMORROW), null); assert.equal(mainTask(state, TODAY).title, 'Важное дело'); assert.equal(mainTask(state, YESTERDAY).title, 'Важное дело');
  assert.equal(dayData(state, TOMORROW).mainTaskSnapshot.title, 'Важное дело');
});

test('редактирование обновляет сегодняшний и будущий снимок главного до первой отметки', () => {
  let state = act(baseTask(), 'DAY_MAIN', { day: YESTERDAY, taskId: 'task' }); state = act(state, 'DAY_MAIN', { day: TODAY, taskId: 'task' }); state = act(state, 'DAY_MAIN', { day: TOMORROW, taskId: 'task' });
  const before = structuredClone(state);
  state = act(state, 'TASK_UPSERT', { id: 'task', title: 'Уточнённое дело', minimum: 'Открыть файл и написать строку' });
  for (const day of [TODAY, TOMORROW]) { assert.equal(mainTask(state, day).title, 'Уточнённое дело'); assert.equal(mainTask(state, day).minimum, 'Открыть файл и написать строку'); }
  assert.equal(mainTask(state, YESTERDAY).title, 'Важное дело'); assert.equal(mainTask(state, YESTERDAY).minimum, 'Пять минут');
  assert.deepEqual(before.days[TODAY].mainTaskSnapshot.title, 'Важное дело');
});

test('снимок уже отмеченного главного не переписывается при редактировании задачи', () => {
  let state = act(baseTask(), 'DAY_MAIN', { day: TODAY, taskId: 'task' }); state = act(state, 'DAY_MAIN', { day: TOMORROW, taskId: 'task' });
  state = act(state, 'TASK_RESULT', { id: 'task', day: TODAY, status: 'minimum' });
  state = act(state, 'TASK_UPSERT', { id: 'task', title: 'Обновлённое дело', minimum: 'Совсем новый минимум' });
  assert.equal(mainTask(state, TODAY).title, 'Важное дело'); assert.equal(mainTask(state, TODAY).minimum, 'Пять минут');
  assert.equal(mainTask(state, TOMORROW).title, 'Обновлённое дело'); assert.equal(mainTask(state, TOMORROW).minimum, 'Совсем новый минимум');
  assert.equal(dayData(state, TODAY).taskResults.task.title, 'Важное дело');
});

test('привычки следуют расписанию; архив и правки сохраняют отмеченную историю', () => {
  const monday = weekStart(YESTERDAY);
  let state = act(createState(), 'HABIT_UPSERT', habit('habit', { weekdays: [1] }));
  assert.equal(scheduledHabits(state, monday).length, 1); assert.equal(scheduledHabits(state, addDays(monday, 1)).length, 0);
  state = act(state, 'HABIT_RESULT', { id: 'habit', day: monday, status: 'minimum' });
  state = act(state, 'HABIT_UPSERT', { id: 'habit', title: 'Новая привычка', weekdays: [7] });
  state = act(state, 'HABIT_ARCHIVE', { id: 'habit' });
  assert.equal(scheduledHabits(state, monday)[0].title, 'Прогулка'); assert.equal(habitResult(state, 'habit', monday), 'minimum');
  assert.equal(scheduledHabits(state, TOMORROW).length, 0);
  assert.throws(() => act(state, 'HABIT_RESULT', { id: 'habit', day: TODAY, status: 'full' }), /архив/);
});

test('привычка не отмечается в незапланированный день', () => {
  const monday = weekStart(YESTERDAY); const tuesday = addDays(monday, 1);
  const state = act(createState(), 'HABIT_UPSERT', habit('habit', { weekdays: [1] }));
  assert.throws(() => act(state, 'HABIT_RESULT', { id: 'habit', day: tuesday, status: 'full' }), /не запланирована/);
});

test('будущие результаты запрещены во всех модулях, будущий план разрешён', () => {
  let state = act(baseTask(), 'HABIT_UPSERT', habit());
  const futureActions = [
    ['TASK_RESULT', { id: 'task', day: TOMORROW, status: 'full' }], ['HABIT_RESULT', { id: 'habit', day: TOMORROW, status: 'minimum' }],
    ['BODY_LOG', { day: TOMORROW, sleepHours: 8 }], ['DAY_UPDATE', { day: TOMORROW, waterMl: 100 }], ['DAY_UPDATE', { day: TOMORROW, mood: 4 }],
    ['FOOD_UPSERT', { id: 'f', day: TOMORROW, title: 'Обед', meal: 'lunch', calories: 500, protein: 20, fat: 10, carbs: 50 }],
    ['WORKOUT_UPSERT', { id: 'w', day: TOMORROW, title: 'Тренировка', notes: '', exercises: [{ name: 'Жим', sets: [{ weight: 20, reps: 10 }] }] }],
    ['FINANCE_UPSERT', { id: 'm', day: TOMORROW, kind: 'expense', category: 'Еда', amountCents: 5000, note: '' }],
    ['JOURNAL_UPSERT', { id: 'j', day: TOMORROW, title: 'День', body: 'Текст', mood: 4, tags: [] }],
  ];
  for (const [type, payload] of futureActions) assert.throws(() => act(state, type, payload), /будущ/, type);
  state = act(state, 'TASK_UPSERT', { id: 'task', day: TOMORROW }); state = act(state, 'DAY_UPDATE', { day: TOMORROW, energy: 'low' });
  assert.equal(tasksForDay(state, TOMORROW)[0].id, 'task'); assert.equal(dayData(state, TOMORROW).energy, 'low'); assert.equal(taskResult(state, 'task', TOMORROW), 'unknown');
});

test('сон и вес редактируются независимо, null явно очищает измерение', () => {
  let state = act(createState(), 'BODY_LOG', { day: TODAY, sleepHours: 7.5, weightKg: 78 });
  state = act(state, 'BODY_LOG', { day: TODAY, sleepHours: 8 }); assert.equal(dayData(state, TODAY).weightKg, 78);
  state = act(state, 'BODY_LOG', { day: TODAY, weightKg: 77.5 }); assert.equal(dayData(state, TODAY).sleepHours, 8);
  state = act(state, 'BODY_LOG', { day: TODAY, sleepHours: null, weightKg: null }); assert.equal(dayData(state, TODAY).sleepHours, null); assert.equal(dayData(state, TODAY).weightKg, null);
});

test('шаг цели завершается отдельно от задачи; удаление шага снимает только ссылку', () => {
  let state = act(createState(), 'GOAL_UPSERT', goal()); state = act(state, 'TASK_UPSERT', task('task', { goalId: 'goal', stepId: 'step' }));
  state = act(state, 'DAY_MAIN', { day: TODAY, taskId: 'task' }); state = act(state, 'TASK_RESULT', { id: 'task', day: TODAY, status: 'full' });
  assert.equal(state.goals[0].steps[0].done, false);
  state = act(state, 'GOAL_STEP', { goalId: 'goal', stepId: 'step', done: true }); assert.equal(state.goals[0].steps[0].done, true);
  state = act(state, 'GOAL_UPSERT', { id: 'goal', steps: [] }); assert.equal(state.tasks[0].stepId, null); assert.equal(mainTask(state, TODAY).stepId, null); assert.equal(state.days[TODAY].taskResults.task.goalId, 'goal');
  state = act(state, 'GOAL_DELETE', { id: 'goal' }); assert.equal(state.goals[0].archived, true); assert.equal(state.days[TODAY].taskResults.task.goalId, 'goal');
});

test('90 календарных дней: точные границы фаз и сохранённая история', () => {
  const start = addDays(TODAY, -100);
  let state = act(createState(), 'CAMPAIGN_START', { id: 'campaign', title: '90 дней', goalId: null, startDay: start, finishedDay: null });
  for (const [offset, phase] of [[0, 1], [29, 1], [30, 2], [59, 2], [60, 3], [89, 3]]) { const progress = campaignProgress(state, addDays(start, offset)); assert.equal(progress.dayNumber, offset + 1); assert.equal(progress.phase, phase); assert.equal(progress.remaining, 89 - offset); }
  assert.equal(campaignProgress(state, addDays(start, 89)).percent, 100); assert.equal(campaignProgress(state, addDays(start, 90)), null);
  state = act(state, 'CAMPAIGN_FINISH', { id: 'campaign' }); assert.equal(state.campaigns[0].finishedDay, addDays(start, 89));
  state = act(state, 'CAMPAIGN_START', { id: 'next', title: 'Следующий цикл', goalId: null, startDay: TODAY, finishedDay: null }); assert.equal(state.campaigns.length, 2); assert.equal(campaignProgress(state, TODAY).campaign.id, 'next');
  assert.throws(() => act(state, 'CAMPAIGN_START', { id: 'overlap', title: 'Ещё', goalId: null, startDay: TODAY, finishedDay: null }), /пересекаются/);
});

test('досрочное завершение программы прекращает прогресс, а история остаётся', () => {
  let state = act(createState(), 'CAMPAIGN_START', { id: 'campaign', title: '90 дней', goalId: null, startDay: YESTERDAY, finishedDay: null });
  state = act(state, 'CAMPAIGN_FINISH', { id: 'campaign' }); assert.equal(state.campaigns[0].finishedDay, TODAY); assert.equal(campaignProgress(state, TOMORROW), null); assert.equal(campaignProgress(state, YESTERDAY).dayNumber, 1);
});

test('завершение и новый старт в один день сохраняют историю и выбирают новый цикл', () => {
  let state = act(createState(), 'CAMPAIGN_START', { id: 'old', title: 'Первый цикл', goalId: null, startDay: YESTERDAY, finishedDay: null });
  state = act(state, 'CAMPAIGN_FINISH', { id: 'old' });
  state = act(state, 'CAMPAIGN_START', { id: 'new', title: 'Новый цикл', goalId: null, startDay: TODAY, finishedDay: null });
  const restored = validateState(JSON.parse(JSON.stringify(state)));
  assert.equal(restored.campaigns.length, 2); assert.equal(restored.campaigns[0].finishedDay, TODAY);
  assert.equal(campaignProgress(restored, TODAY).campaign.id, 'new'); assert.equal(campaignProgress(restored, TODAY).dayNumber, 1);
  assert.equal(campaignProgress(restored, YESTERDAY).campaign.id, 'old');
  restored.campaigns.reverse(); assert.equal(validateState(restored).campaigns.length, 2); assert.equal(campaignProgress(restored, TODAY).campaign.id, 'new');
  assert.throws(() => act(state, 'CAMPAIGN_START', { id: 'other', title: 'Второй активный', goalId: null, startDay: TODAY, finishedDay: null }), /пересекаются/);
  assert.throws(() => act(state, 'CAMPAIGN_START', { id: 'overlap', title: 'Реальное пересечение', goalId: null, startDay: addDays(YESTERDAY, -1), finishedDay: null }), /пересекаются/);
});

test('смена начатого сегодня цикла в тот же день не зависит от порядка импорта', () => {
  let state = act(createState(), 'CAMPAIGN_START', { id: 'old', title: 'Старый', goalId: null, startDay: TODAY, finishedDay: null });
  state = act(state, 'CAMPAIGN_FINISH', { id: 'old' }); state = act(state, 'CAMPAIGN_START', { id: 'new', title: 'Новый', goalId: null, startDay: TODAY, finishedDay: null });
  assert.equal(campaignProgress(state, TODAY).campaign.id, 'new');
  state.campaigns.reverse(); const restored = validateState(JSON.parse(JSON.stringify(state))); assert.equal(campaignProgress(restored, TODAY).campaign.id, 'new');
});

test('деньги суммируются целыми копейками, лимиты и прогноз имеют явный период', () => {
  const day = `${shiftMonth(monthKey(TODAY), -1)}-10`; const month = monthKey(day);
  let state = createState();
  for (const item of [{ id: 'income', kind: 'income', amountCents: 100001 }, { id: 'expense1', kind: 'expense', amountCents: 1001 }, { id: 'expense2', kind: 'expense', amountCents: 2002 }]) state = act(state, 'FINANCE_UPSERT', { day, category: 'Еда', note: '', ...item });
  state = act(state, 'BUDGET_SET', { month, category: 'Еда', amountCents: 2500 }); const summary = financeSummary(state, month, TODAY);
  assert.equal(summary.incomeCents, 100001); assert.equal(summary.expenseCents, 3003); assert.equal(summary.balanceCents, 96998); assert.equal(summary.forecastExpenseCents, 3003); assert.equal(summary.categories[0].remainingCents, -503); assert.equal(summary.categories[0].percent, 120.1);
  assert.equal(summary.dailyExpenseCents, Math.round(3003 / daysInMonth(month))); assert.equal(financeSummary(state, shiftMonth(monthKey(TODAY), 1), TODAY).forecastExpenseCents, null);
  assert.equal(periodStats(state, `${month}-01`, `${month}-${daysInMonth(month)}`).expenseCents, 3003); assert.equal(periodStats(state, `${month}-01`, `${month}-${daysInMonth(month)}`).incomeCents, 100001);
  assert.throws(() => act(state, 'FINANCE_UPSERT', { id: 'bad', day, kind: 'expense', category: 'Еда', amountCents: 10.1, note: '' }), /копейках/);
  assert.throws(() => act(state, 'BUDGET_SET', { month, category: '__proto__', amountCents: 1 }));
});

test('текущий денежный прогноз экстраполирует только прошедшие календарные дни', () => {
  const day = `${shiftMonth(monthKey(TODAY), -1)}-10`; const month = monthKey(day);
  const state = act(createState(), 'FINANCE_UPSERT', { id: 'expense', day, kind: 'expense', category: 'Еда', amountCents: 10000, note: '' });
  const summary = financeSummary(state, month, day); assert.equal(summary.elapsedDays, 10); assert.equal(summary.forecastExpenseCents, Math.round(10000 / 10 * daysInMonth(month)));
  const next = act(state, 'FINANCE_DELETE', { id: 'expense' }); assert.equal(financeSummary(next, month).expenseCents, 0);
});

test('питание, БЖУ и вода используют единые настраиваемые цели', () => {
  let state = act(createState(), 'PROFILE_UPDATE', { nutritionGoals: { calories: 2000, protein: 100, waterMl: 2500 } });
  state = act(state, 'FOOD_UPSERT', { id: 'breakfast', day: TODAY, title: 'Завтрак', meal: 'breakfast', calories: 400, protein: 20, fat: 10.5, carbs: 50 });
  state = act(state, 'FOOD_UPSERT', { id: 'lunch', day: TODAY, title: 'Обед', meal: 'lunch', calories: 600, protein: 30, fat: 15.5, carbs: 60 });
  state = act(state, 'DAY_UPDATE', { day: TODAY, waterMl: 1250 }); const summary = nutritionSummary(state, TODAY);
  assert.equal(summary.calories, 1000); assert.equal(summary.protein, 50); assert.equal(summary.fat, 26); assert.equal(summary.percent.calories, 50); assert.equal(summary.percent.waterMl, 50);
  state = act(state, 'FOOD_DELETE', { id: 'breakfast' }); assert.equal(nutritionSummary(state, TODAY).calories, 600);
});

test('тренировки вычисляют объём и рекорды, повтор остаётся отдельной записью', () => {
  const workout = { id: 'w1', title: 'Силовая', day: addDays(TODAY, -10), notes: '', exercises: [{ name: 'Жим', sets: [{ weight: 40, reps: 10 }, { weight: 50, reps: 8 }] }] };
  let state = act(createState(), 'WORKOUT_UPSERT', workout);
  state = act(state, 'WORKOUT_UPSERT', { ...workout, id: 'w2', day: TODAY, exercises: [{ name: 'жим', sets: [{ weight: 50, reps: 10 }, { weight: 40, reps: 10 }] }] });
  const stats = workoutStats(state); assert.equal(stats.count, 2); assert.equal(stats.weeklyCount, 1); assert.equal(stats.monthlyCount, 2); assert.equal(stats.monthlySets, 4); assert.equal(stats.totalVolume, 1700); assert.equal(stats.history[0].volume, 900); assert.equal(stats.records.length, 1); assert.equal(stats.records[0].maxWeight, 50); assert.equal(stats.records[0].maxReps, 10);
  state = act(state, 'WORKOUT_DELETE', { id: 'w2' }); assert.equal(workoutStats(state).records[0].maxReps, 8);
});

test('дневник сохраняет текст, теги и настроение без преобразования в HTML', () => {
  const body = '<img src=x onerror=alert(1)> & текст';
  let state = act(createState(), 'JOURNAL_UPSERT', { id: 'journal', day: TODAY, title: 'Наблюдение', body, mood: 4, tags: ['работа', 'ритм'] });
  state = act(state, 'JOURNAL_UPSERT', { id: 'journal', title: 'Другое название' }); assert.equal(state.journal[0].body, body); assert.deepEqual(state.journal[0].tags, ['работа', 'ритм']);
  assert.throws(() => act(state, 'JOURNAL_UPSERT', { id: 'journal', mood: 6 }));
  state = act(state, 'JOURNAL_DELETE', { id: 'journal' }); assert.deepEqual(state.journal, []);
});

test('изображение переживает полный backup roundtrip, SVG и MIME spoof запрещены', () => {
  let state = act(createState(), 'VISION_UPSERT', { id: 'vision', title: 'Идея', caption: 'Локальная картинка', category: 'Проект', image: PNG, goalId: null });
  const restored = validateState(JSON.parse(JSON.stringify(state))); assert.equal(restored.vision[0].image, PNG);
  for (const image of ['data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', PNG.replace('image/png', 'image/jpeg'), 'data:image/png;base64,PGh0bWw+PC9odG1sPg==', 'data:image/png;base64,', 'https://example.com/image.png']) assert.throws(() => act(state, 'VISION_UPSERT', { id: 'vision', image }), /изображени|сигнатура/);
  const oversized = `data:image/png;base64,${Buffer.alloc(1572865).toString('base64')}`; assert.throws(() => act(state, 'VISION_UPSERT', { id: 'vision', image: oversized }), /1,5 МБ/);
  state = act(state, 'VISION_DELETE', { id: 'vision' }); assert.equal(state.vision.length, 0);
});

test('обзор сохраняет вывод и ровно один фокус следующей недели', () => {
  const period = weekStart(YESTERDAY); let state = act(createState(), 'REVIEW_SAVE', { kind: 'week', period, conclusion: 'Помог маленький шаг', focus: 'Беречь сон' });
  assert.equal(state.weekFocus[addDays(period, 7)], 'Беречь сон');
  state = act(state, 'REVIEW_SAVE', { kind: 'week', period, conclusion: 'Обновлённый вывод', focus: 'Один шаг к проекту' });
  assert.equal(Object.keys(state.reviews).length, 1); assert.equal(Object.keys(state.weekFocus).length, 1); assert.equal(state.weekFocus[addDays(period, 7)], 'Один шаг к проекту');
  assert.throws(() => act(state, 'REVIEW_SAVE', { kind: 'week', period: addDays(period, 1), conclusion: '', focus: '' }), /понедельник/);
});

test('период считает только наблюдения и различает полное, минимум и пропуск', () => {
  let state = act(baseTask(), 'HABIT_UPSERT', habit());
  state = act(state, 'TASK_RESULT', { id: 'task', day: YESTERDAY, status: 'minimum' }); state = act(state, 'HABIT_RESULT', { id: 'habit', day: YESTERDAY, status: 'full' }); state = act(state, 'HABIT_RESULT', { id: 'habit', day: TODAY, status: 'skipped' });
  state = act(state, 'BODY_LOG', { day: YESTERDAY, sleepHours: 7, weightKg: 80 }); state = act(state, 'BODY_LOG', { day: TODAY, sleepHours: 8, weightKg: 79.5 });
  const stats = periodStats(state, addDays(TODAY, -6), TODAY); assert.equal(stats.calendarDays, 7); assert.equal(stats.observedDays, 2); assert.equal(stats.total, 3); assert.equal(stats.full, 1); assert.equal(stats.minimum, 1); assert.equal(stats.skipped, 1); assert.equal(stats.completionRate, 66.7); assert.equal(stats.sleep.average, 7.5); assert.equal(stats.weight.change, -0.5); assert.equal(stats.days[0].completionRate, null);
});

test('месяц привычки не превращает отсутствующие отметки в провалы', () => {
  const month = shiftMonth(monthKey(TODAY), -1); const day = `${month}-01`;
  let state = act(createState(), 'HABIT_UPSERT', habit('habit', { createdDay: day })); state = act(state, 'HABIT_RESULT', { id: 'habit', day, status: 'full' });
  const stats = habitStats(state, 'habit', month); assert.equal(stats.full, 1); assert.equal(stats.skipped, 0); assert.equal(stats.unknown, daysInMonth(month) - 1); assert.equal(stats.observed, 1); assert.equal(stats.rate, 100); assert.equal(stats.bestStreak, 1);
  assert.equal(habitStats(state, 'habit', shiftMonth(monthKey(TODAY), 1)).scheduled, 0);
});

function observations(count, lowCount = Math.floor(count / 2), withSleep = true) {
  let state = baseHabit();
  for (let index = 0; index < count; index++) {
    const day = addDays(TODAY, -index); const low = index < lowCount;
    state = act(state, 'HABIT_RESULT', { id: 'habit', day, status: low ? 'minimum' : 'full' }); state = act(state, 'DAY_UPDATE', { day, energy: low ? 'low' : 'normal' }); if (withSleep) state = act(state, 'BODY_LOG', { day, sleepHours: low ? 6 : 8 });
  }
  return state;
}

test('аналитика ждёт 14 наблюдаемых дней и хотя бы пять в каждой группе', () => {
  const thirteen = analytics(observations(13)); assert.equal(thirteen.hasEnoughData, false); assert.equal(thirteen.sleepComparison, null); assert.equal(thirteen.energyComparison, null);
  const uneven = analytics(observations(14, 4)); assert.equal(uneven.hasEnoughData, true); assert.equal(uneven.sleepComparison, null); assert.equal(uneven.energyComparison, null);
  const enough = analytics(observations(14, 5)); assert.equal(enough.observationDays, 14); assert.equal(enough.days.length, 30); assert.equal(enough.sleepComparison.lowSleepDays, 5); assert.equal(enough.energyComparison.normalDays, 9); assert.equal(enough.completionRate, 100); assert.match(enough.sleepComparison.note, /не доказывает причину/);
});

test('14 дней отметок не заменяют 14 сопоставимых дней с измерением сна', () => {
  const state = observations(14, 7, false); const stats = analytics(state); assert.equal(stats.sleepComparison, null); assert.notEqual(stats.energyComparison, null);
  assert.equal(stats.days.filter(day => day.total === 0).length, 16); assert.equal(stats.completionRate, 100);
});

test('import проверяет полный профиль, дубликаты, ссылки и числовые границы', () => {
  const valid = baseTask();
  const invalid = [
    value => { delete value.settings; }, value => { value.version = 2; }, value => { value.fake = true; },
    value => { value.tasks[0].goalId = 'missing'; }, value => { value.tasks.push(structuredClone(value.tasks[0])); },
    value => { value.tasks[0].day = '2026-02-30'; }, value => { value.revision = -1; }, value => { value.tasks[0].priority = 'urgent'; },
    value => { value.settings.nutritionGoals.calories = NaN; }, value => { value.settings.modules.today = 'true'; },
    value => { value.days[TODAY] = { ...dayData(value, TODAY), mainTaskId: 'missing' }; },
    value => { value.days[TODAY] = { ...dayData(value, TODAY), taskResults: { unknown: { status: 'full', title: 'Запись' } } }; },
  ];
  for (const corrupt of invalid) { const state = structuredClone(valid); corrupt(state); assert.throws(() => validateState(state), /Некорректные данные/); }
  const polluted = JSON.parse(JSON.stringify(valid)); polluted.days = JSON.parse('{"__proto__":{}}'); assert.throws(() => validateState(polluted), /недопустимое поле/);
  assert.equal(valid.tasks[0].goalId, null);
});

test('import не принимает будущие результаты и потерянные main snapshots', () => {
  let state = baseTask(); state.days[TOMORROW] = { ...dayData(state, TOMORROW), taskResults: { task: { status: 'full', title: 'Запись', goalId: null } } };
  assert.throws(() => validateState(state), /будущ/);
  state = baseTask(); state.days[TODAY] = { ...dayData(state, TODAY), mainTaskId: 'task' }; assert.throws(() => validateState(state), /снимок/);
});

test('import отклоняет результат после архива; повторный архив не переписывает дату', () => {
  let state = act(baseTask(), 'TASK_RESULT', { id: 'task', day: TODAY, status: 'full' });
  const invalid = structuredClone(state); invalid.tasks[0].archivedDay = YESTERDAY; assert.throws(() => validateState(invalid), /позже даты архива/);
  state = act(state, 'TASK_DELETE', { id: 'task' }); state = act(state, 'TASK_DELETE', { id: 'task' }, TOMORROW); assert.equal(state.tasks[0].archivedDay, TODAY);
  assert.equal(taskResult(state, 'task', TODAY), 'full');
});

test('безопасные отдельные суммы не дают переполнить общий месячный итог', () => {
  let state = act(createState(), 'FINANCE_UPSERT', { id: 'a', day: TODAY, kind: 'income', category: 'Доход', amountCents: Number.MAX_SAFE_INTEGER, note: '' });
  assert.throws(() => act(state, 'FINANCE_UPSERT', { id: 'b', day: TODAY, kind: 'income', category: 'Доход', amountCents: 1, note: '' }), /слишком велика/);
  assert.equal(state.finance.length, 1);
});

test('демо содержит отдельный синтетический профиль и все модули за несколько недель', () => {
  const state = createDemo(); assert.equal(state.demo, true); assert.equal(state.onboarded, true); assert.equal(Object.keys(state.days).length, 28);
  for (const name of ['tasks', 'habits', 'goals', 'campaigns', 'food', 'finance', 'workouts', 'journal', 'vision']) assert.ok(state[name].length > 0, name);
  assert.ok(Object.keys(state.reviews).length > 0); assert.ok(Object.keys(state.weekFocus).length > 0); assert.equal(analytics(state).observationDays, 28);
  assert.deepEqual(validateState(JSON.parse(JSON.stringify(state))), state);
  const empty = createState(); assert.equal(empty.demo, false); assert.equal(empty.tasks.length, 0);
});
