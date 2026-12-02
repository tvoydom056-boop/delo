const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const MONTH = /^\d{4}-\d{2}$/u;
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/u;
const MODES = ['normal', 'minimum'];
const OUTCOMES = ['unknown', 'skipped', 'minimum', 'full'];
const PHASES = ['Фундамент', 'Разгон', 'Рывок'];
const object = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.length <= max;
const id = value => text(value, 1, 100);
const unique = values => new Set(values).size === values.length;
const fields = (value, required, optional = []) => object(value) && required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
const instant = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const nullableTime = value => value === null || typeof value === 'string' && TIME.test(value);
const nullableDay = value => value === null || validDay(value);
const taskPurpose = task => task?.purpose || 'practice';
const tasks = state => Array.isArray(state?.tasks) ? state.tasks : [];
const completions = state => Array.isArray(state?.completions) ? state.completions : [];
const loopOf = state => state?.dailyLoop || initialDailyLoop();
const completionFor = (state, taskId, day) => completions(state).find(item => item.taskId === taskId && item.day === day) || null;
const completionStatus = completion => completion ? completion.variant === 'minimum' ? 'minimum' : 'full' : null;

function timestampDay(value) {
  if (!instant(value)) return null;
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value));
  const part = type => parts.find(item => item.type === type).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function validDay(value) {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function shiftDay(day, distance) {
  if (!validDay(day) || !Number.isInteger(distance)) return null;
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + distance);
  if (!Number.isFinite(date.getTime())) return null;
  const result = date.toISOString().slice(0, 10);
  return validDay(result) ? result : null;
}

const weekday = day => new Date(`${day}T00:00:00.000Z`).getUTCDay() || 7;
const dayDistance = (first, last) => Math.round((Date.parse(`${last}T00:00:00.000Z`) - Date.parse(`${first}T00:00:00.000Z`)) / 86400000);

export function weekStart(day) {
  return validDay(day) ? shiftDay(day, 1 - weekday(day)) : null;
}

export function monthDays(month) {
  if (typeof month !== 'string' || !MONTH.test(month) || !validDay(`${month}-01`)) return [];
  const date = new Date(`${month}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  date.setUTCDate(0);
  return Array.from({ length: date.getUTCDate() }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`);
}

function rangeDays(startDay, endDay) {
  if (!validDay(startDay) || !validDay(endDay) || endDay < startDay) return [];
  const count = dayDistance(startDay, endDay) + 1;
  if (count > 36600) return [];
  return Array.from({ length: count }, (_, index) => shiftDay(startDay, index));
}

export function initialDailyLoop() {
  return { version: 1, plans: {}, skips: {}, weeks: {}, reviews: {}, campaigns: [], pinnedHabitIds: [] };
}

function validMinimum(value, minutes) {
  return value === null || fields(value, ['title', 'doneCriteria', 'minutes']) && text(value.title, 3, 90) && text(value.doneCriteria, 3, 1000) && Number.isInteger(value.minutes) && value.minutes >= 1 && value.minutes <= 180 && (!Number.isInteger(minutes) || value.minutes <= minutes);
}

const validWeekdays = value => Array.isArray(value) && value.length >= 1 && value.length <= 7 && value.every(item => Number.isInteger(item) && item >= 1 && item <= 7) && unique(value);

export function validDailyTask(task) {
  if (!object(task) || task.purpose !== undefined && !['habit', 'practice'].includes(task.purpose)) return false;
  if (task.minimum !== undefined && !validMinimum(task.minimum, task.minutes)) return false;
  if (task.schedule !== undefined && task.schedule !== null && (!fields(task.schedule, ['day', 'time']) || !nullableDay(task.schedule.day) || !nullableTime(task.schedule.time))) return false;
  if (task.archivedDay !== undefined && task.archivedDay !== null && (!validDay(task.archivedDay) || validDay(task.createdDay) && task.archivedDay < task.createdDay)) return false;
  if (task.weekdays !== undefined && !validWeekdays(task.weekdays)) return false;
  if (taskPurpose(task) === 'habit' && task.kind !== 'daily') return false;
  if (task.scheduleHistory === undefined) return true;
  if (!Array.isArray(task.scheduleHistory)) return false;
  let previous = null;
  for (const version of task.scheduleHistory) {
    if (!fields(version, ['fromDay', 'title', 'doneCriteria', 'minutes', 'minimum', 'time', 'day'], ['weekdays', 'projectId', 'kind']) || !validDay(version.fromDay) || previous !== null && version.fromDay <= previous || validDay(task.createdDay) && version.fromDay < task.createdDay) return false;
    if (!text(version.title, 3, 90) || !text(version.doneCriteria, 0, 1000) || !Number.isInteger(version.minutes) || version.minutes < 1 || version.minutes > 180 || !validMinimum(version.minimum, version.minutes) || !nullableDay(version.day) || !nullableTime(version.time)) return false;
    if (version.projectId !== undefined && !(version.projectId === null || id(version.projectId)) || version.kind !== undefined && !['once', 'daily'].includes(version.kind)) return false;
    if (taskPurpose(task) === 'habit' && !validWeekdays(version.weekdays) || taskPurpose(task) !== 'habit' && version.weekdays !== undefined && !validWeekdays(version.weekdays)) return false;
    previous = version.fromDay;
  }
  return true;
}

export function taskVersionForDay(task, day) {
  if (!object(task) || !validDay(day) || validDay(task.createdDay) && day < task.createdDay || validDay(task.archivedDay) && day >= task.archivedDay) return null;
  const history = Array.isArray(task.scheduleHistory) ? task.scheduleHistory : [];
  const version = history.filter(item => item.fromDay <= day).at(-1);
  if (history.length && !version) return null;
  const schedule = version ? { day: version.day ?? null, time: version.time ?? null } : task.schedule || { day: null, time: null };
  return { ...task, purpose: taskPurpose(task), projectId: version && Object.hasOwn(version, 'projectId') ? version.projectId : task.projectId ?? null, kind: version?.kind || task.kind || 'daily', title: version?.title ?? task.title, doneCriteria: version?.doneCriteria ?? task.doneCriteria ?? '', minutes: version?.minutes ?? task.minutes, minimum: version ? version.minimum : task.minimum ?? null, weekdays: version?.weekdays || task.weekdays || [1, 2, 3, 4, 5, 6, 7], schedule: { ...schedule } };
}

export function taskScheduled(task, day) {
  const version = taskVersionForDay(task, day);
  if (!version) return false;
  return version.purpose === 'habit' ? version.weekdays.includes(weekday(day)) : version.schedule.day === day;
}

function canReferenceTask(state, taskId, day) {
  return tasks(state).some(task => task.id === taskId) || completions(state).some(entry => entry.taskId === taskId && (!day || entry.day === day));
}

function validReview(value, key) {
  if (!fields(value, ['kind', 'period', 'note', 'updatedAt'], ['focus', 'habitId']) || !['week', 'month'].includes(value.kind) || !text(value.note, 0, 3000) || !instant(value.updatedAt)) return false;
  const validPeriod = value.kind === 'week' ? validDay(value.period) && weekStart(value.period) === value.period : monthDays(value.period).length > 0;
  return validPeriod && key === `${value.kind}:${value.period}` && (value.focus === undefined || text(value.focus, 0, 500)) && (value.habitId === undefined || value.habitId === null || id(value.habitId));
}

function validCampaign(value) {
  return fields(value, ['id', 'projectId', 'startDay', 'status', 'finishedAt']) && id(value.id) && id(value.projectId) && validDay(value.startDay) && ['active', 'completed', 'stopped'].includes(value.status) && (value.status === 'active' ? value.finishedAt === null : instant(value.finishedAt));
}

export function validDailyLoop(loop, state) {
  if (!fields(loop, ['version', 'plans', 'skips', 'weeks', 'reviews', 'campaigns', 'pinnedHabitIds']) || loop.version !== 1 || !['plans', 'skips', 'weeks', 'reviews'].every(key => object(loop[key]))) return false;
  const habitExists = taskId => taskId === null || (!state || tasks(state).some(task => task.id === taskId && taskPurpose(task) === 'habit'));
  for (const [day, plan] of Object.entries(loop.plans)) {
    if (!validDay(day) || !fields(plan, ['mainTaskId', 'mode'], ['projectId']) || !(plan.mainTaskId === null || id(plan.mainTaskId)) || !MODES.includes(plan.mode) || state && plan.mainTaskId !== null && !canReferenceTask(state, plan.mainTaskId, day)) return false;
    if (Object.hasOwn(plan, 'projectId') && !(plan.projectId === null || id(plan.projectId) && (!state || (state.projects || []).some(project => project.id === plan.projectId)))) return false;
  }
  for (const [day, ids] of Object.entries(loop.skips)) {
    if (!validDay(day) || !Array.isArray(ids) || !ids.every(id) || !unique(ids) || state && ids.some(taskId => !canReferenceTask(state, taskId, day) || completionFor(state, taskId, day))) return false;
  }
  for (const [start, focus] of Object.entries(loop.weeks)) {
    if (!validDay(start) || weekStart(start) !== start || !fields(focus, ['focus', 'habitId']) || !text(focus.focus, 0, 500) || !(focus.habitId === null || id(focus.habitId)) || !habitExists(focus.habitId)) return false;
  }
  if (!Object.entries(loop.reviews).every(([key, review]) => validReview(review, key) && (review.habitId === undefined || habitExists(review.habitId)))) return false;
  if (!Array.isArray(loop.campaigns) || !loop.campaigns.every(validCampaign) || !unique(loop.campaigns.map(item => item.id)) || loop.campaigns.filter(item => item.status === 'active').length > 1 || state && loop.campaigns.some(item => !(state.projects || []).some(project => project.id === item.projectId))) return false;
  return Array.isArray(loop.pinnedHabitIds) && loop.pinnedHabitIds.length <= 3 && loop.pinnedHabitIds.every(id) && unique(loop.pinnedHabitIds) && loop.pinnedHabitIds.every(habitExists);
}

function taskRow(state, task, day) {
  const taskId = task.id, completion = completionFor(state, taskId, day);
  const effective = taskVersionForDay(task, day);
  const status = completionStatus(completion) || (loopOf(state).skips[day]?.includes(taskId) ? 'skipped' : 'unknown');
  const attempt = completion && (state.journal || []).find(entry => entry.completionKey === `${day}:${taskId}`)?.attempt;
  const doneCriteria = completion ? Object.hasOwn(completion, 'doneCriteria') ? completion.doneCriteria : completion.variant === 'minimum' ? attempt?.fullCriteria ?? '' : attempt?.doneCriteria ?? '' : effective?.doneCriteria || '';
  const minimum = completion ? Object.hasOwn(completion, 'minimum') ? completion.minimum : null : effective?.minimum ?? null;
  return { task: effective || task, id: taskId, taskId, key: `${day}:${taskId}`, day, status, scheduled: taskScheduled(task, day), completion, title: completion?.title || effective?.title || task.title, doneCriteria, minimum, minutes: completion?.plannedMinutes ?? effective?.minutes ?? task.minutes, time: effective?.schedule.time || null };
}

function projectAvailable(state, task, day) {
  if (!task.projectId) return true;
  const project = (state.projects || []).find(item => item.id === task.projectId);
  if (!project) return false;
  if (!day) return project.status === 'active';
  if (!Array.isArray(project.statusHistory) || !project.statusHistory.length) return null;
  const status = project.statusHistory.filter(item => item.fromDay <= day).at(-1)?.status;
  return status === undefined ? null : status === 'active';
}

export function planningAvailable(state, task, day) {
  const effective = day ? taskVersionForDay(task, day) : task;
  if (!effective) return false;
  const projectStatus = projectAvailable(state, effective, day);
  if (projectStatus === false || projectStatus === null && !taskScheduled(task, day)) return false;
  if (!effective.chapterId) return true;
  const chapter = (state.chapters || []).find(item => item.id === effective.chapterId);
  if (!chapter) return false;
  if (!day) return Boolean(!chapter.archivedAt && !chapter.review && (state.attempts || []).some(item => item.chapterId === chapter.id && item.stage === 'baseline'));
  const startedDay = timestampDay(chapter.startedAt), archivedDay = timestampDay(chapter.archivedAt), finishedDay = timestampDay(chapter.review?.completedAt);
  if (startedDay && day < startedDay || archivedDay && day >= archivedDay || finishedDay && day >= finishedDay || chapter.archivedAt && !archivedDay || chapter.review && !finishedDay) return false;
  return (state.attempts || []).some(item => {
    if (item.chapterId !== chapter.id || item.stage !== 'baseline') return false;
    const baselineDay = timestampDay(item.recordedAt) || (validDay(item.day) ? item.day : null);
    return baselineDay !== null && baselineDay <= day;
  });
}

function onceFinishedBefore(state, task, day) {
  return taskVersionForDay(task, day)?.kind === 'once' && completions(state).some(item => item.taskId === task.id && item.day < day && completionStatus(item) === 'full');
}

export function dayModel(state, day, { defaultMainTaskId = null } = {}) {
  const loop = loopOf(state), plan = loop.plans[day];
  const mainTaskId = plan?.mainTaskId || defaultMainTaskId;
  const source = tasks(state).find(task => task.id === mainTaskId);
  const historical = !source && completionFor(state, mainTaskId, day);
  const main = source ? taskRow(state, source, day) : historical ? taskRow(state, { id: historical.taskId, ...historical, purpose: historical.purpose || 'practice' }, day) : null;
  const habitRows = tasks(state).filter(task => taskPurpose(task) === 'habit' && (taskScheduled(task, day) || completionFor(state, task.id, day) || loop.skips[day]?.includes(task.id))).map(task => taskRow(state, task, day));
  const scheduledTasks = tasks(state).filter(task => taskPurpose(task) !== 'habit' && taskScheduled(task, day) && !onceFinishedBefore(state, task, day) && (planningAvailable(state, task, day) || completionFor(state, task.id, day))).map(task => taskRow(state, task, day));
  const backlog = tasks(state).filter(task => taskPurpose(task) !== 'habit' && taskVersionForDay(task, day)?.kind === 'once' && !taskVersionForDay(task, day).schedule.day && planningAvailable(state, task) && !completions(state).some(entry => entry.taskId === task.id && completionStatus(entry) === 'full')).map(task => taskVersionForDay(task, day));
  return { day, mainTask: main?.task || null, mainTaskId: mainTaskId || null, mainStatus: main?.status || 'unknown', main, mode: plan?.mode || 'normal', focus: loop.weeks[weekStart(day)] || null, habits: habitRows, pinnedHabits: loop.pinnedHabitIds.map(taskId => habitRows.find(row => row.taskId === taskId)).filter(Boolean), tasks: scheduledTasks, backlog };
}

const emptyCounts = () => ({ full: 0, minimum: 0, skipped: 0, unknown: 0, total: 0, recorded: 0 });
function countRow(counts, status) {
  if (!OUTCOMES.includes(status)) return;
  counts[status]++; counts.total++;
  if (status !== 'unknown') counts.recorded++;
}
function countsForRows(rows) {
  const counts = emptyCounts();
  for (const row of rows) if (row.scheduled || row.status !== 'unknown') countRow(counts, row.status);
  return counts;
}

function summaryForPeriod(state, startDay, endDay, includeScheduled) {
  const days = rangeDays(startDay, endDay), main = emptyCounts(), habits = emptyCounts();
  const occurrences = new Map();
  const byWeekday = Array.from({ length: 7 }, (_, index) => ({ weekday: index + 1, ...emptyCounts() }));
  for (const day of days) {
    const model = dayModel(state, day);
    if (model.mainTaskId) { countRow(main, model.mainStatus); countRow(byWeekday[weekday(day) - 1], model.mainStatus); occurrences.set(`${day}:${model.mainTaskId}`, model.mainStatus); }
    for (const row of model.habits) if (row.scheduled || row.status !== 'unknown') { countRow(habits, row.status); occurrences.set(row.key, row.status); }
    if (includeScheduled) for (const row of model.tasks) occurrences.set(row.key, row.status);
  }
  const entries = completions(state).filter(entry => entry.day >= startDay && entry.day <= endDay);
  const counts = emptyCounts();
  for (const entry of entries) occurrences.set(`${entry.day}:${entry.taskId}`, completionStatus(entry));
  for (const status of occurrences.values()) countRow(counts, status);
  const timed = entries.filter(entry => Number.isInteger(entry.actualMinutes) && entry.actualMinutes >= 0);
  const separateNotes = (state.journal || []).filter(entry => !entry.completionKey && entry.day >= startDay && entry.day <= endDay && Number.isInteger(entry.actualMinutes) && entry.actualMinutes >= 0);
  const actualMinutes = [...timed, ...separateNotes].reduce((sum, entry) => sum + entry.actualMinutes, 0);
  return { startDay, endDay, days: days.length, ...counts, main, habits, actualMinutes, knownMinutesCount: timed.length + separateNotes.length, knownMinutes: actualMinutes, minutes: actualMinutes, xp: entries.reduce((sum, entry) => sum + (Number.isFinite(entry.xp) ? entry.xp : 0), 0), activeDays: new Set(entries.map(entry => entry.day)).size, byWeekday };
}

export function periodSummary(state, startDay, endDay) {
  return summaryForPeriod(state, startDay, endDay, true);
}

export function weekModel(state, day) {
  const startDay = weekStart(day), endDay = shiftDay(startDay, 6);
  const days = rangeDays(startDay, endDay).map(value => dayModel(state, value));
  return { startDay, endDay, days, summary: periodSummary(state, startDay, endDay), focus: loopOf(state).weeks[startDay] || null, backlog: dayModel(state, day).backlog };
}

export function monthModel(state, month) {
  const dates = monthDays(month), startDay = dates[0] || null, endDay = dates.at(-1) || null;
  const habitRows = tasks(state).filter(task => taskPurpose(task) === 'habit' && dates.some(day => taskVersionForDay(task, day) || completionFor(state, task.id, day) || loopOf(state).skips[day]?.includes(task.id))).map(task => {
    const days = dates.map(day => taskRow(state, task, day));
    return { task, id: task.id, taskId: task.id, title: task.title, days, summary: countsForRows(days) };
  });
  return { month, startDay, endDay, days: dates.map(day => dayModel(state, day)), summary: periodSummary(state, startDay, endDay), habits: habitRows };
}

export function habitInsights(state, habitId, { startDay, endDay } = {}) {
  const group = () => ({ n: 0, full: 0, minimum: 0, skipped: 0, fullRate: null, minimumRate: null });
  const groups = { withHabit: group(), withoutHabit: group() };
  const habit = tasks(state).find(task => task.id === habitId && taskPurpose(task) === 'habit');
  for (const day of habit ? rangeDays(startDay, endDay) : []) {
    const model = dayModel(state, day), habitRow = taskRow(state, habit, day);
    if (!model.mainTaskId || model.mainTaskId === habitId || model.mainStatus === 'unknown' || habitRow.status === 'unknown') continue;
    const target = habitRow.status === 'skipped' ? groups.withoutHabit : groups.withHabit;
    target.n++; target[model.mainStatus]++;
  }
  for (const value of Object.values(groups)) if (value.n) { value.fullRate = value.full / value.n; value.minimumRate = value.minimum / value.n; }
  const jointlyObserved = groups.withHabit.n + groups.withoutHabit.n;
  return { habitId, startDay, endDay, groups, jointlyObserved, ready: jointlyObserved >= 14 && groups.withHabit.n >= 5 && groups.withoutHabit.n >= 5, threshold: { jointlyObserved: 14, eachGroup: 5 } };
}

export function campaignProjection(state, campaign, day) {
  if (!validCampaign(campaign) || !validDay(day)) return null;
  const endDay = shiftDay(campaign.startDay, 89), dayNumber = dayDistance(campaign.startDay, day) + 1;
  const active = campaign.status === 'active', phaseIndex = dayNumber < 1 ? -1 : dayNumber > 90 ? 3 : Math.floor((dayNumber - 1) / 30);
  let end = day < endDay ? day : endDay;
  if (campaign.finishedAt) {
    const finishedDay = timestampDay(campaign.finishedAt);
    if (finishedDay < end) end = finishedDay;
  }
  const entries = completions(state).filter(entry => entry.projectId === campaign.projectId);
  const completionKeys = new Set(entries.map(entry => `${entry.day}:${entry.taskId}`));
  const plans = Object.fromEntries(Object.entries(loopOf(state).plans).filter(([planDay, plan]) => (Object.hasOwn(plan, 'projectId') ? plan.projectId : entries.find(entry => entry.day === planDay && entry.taskId === plan.mainTaskId)?.projectId) === campaign.projectId));
  const campaignState = { ...state, tasks: tasks(state).filter(task => task.projectId === campaign.projectId), completions: entries, journal: (state.journal || []).filter(entry => entry.attempt?.projectId === campaign.projectId || completionKeys.has(entry.completionKey)), dailyLoop: { ...loopOf(state), plans } };
  return { ...campaign, dayNumber, progressDay: Math.max(0, Math.min(dayNumber, 90)), daysRemaining: Math.max(0, 90 - Math.max(dayNumber, 0)), phaseIndex, phase: phaseIndex < 0 ? 'Не началась' : PHASES[phaseIndex] || 'Итог', endDay, completed: campaign.status === 'completed', active, needsReview: active && day > endDay, summary: summaryForPeriod(campaignState, campaign.startDay, end, false) };
}

export function dailyTransition(state, action, day, timestamp) {
  const dailyLoop = loopOf(state);
  const fail = message => ({ ok: false, dailyLoop, message });
  if (!validDailyLoop(dailyLoop, state) || !object(action) || !validDay(day) || !instant(timestamp)) return fail('Не удалось проверить повседневный план. Прежние данные сохранены.');
  const accept = (next, message) => validDailyLoop(next, state) ? { ok: true, dailyLoop: next, message } : fail('Изменение плана не прошло проверку.');
  const habitValid = habitId => habitId === null || tasks(state).some(task => task.id === habitId && taskPurpose(task) === 'habit' && taskVersionForDay(task, day));
  switch (action.type) {
    case 'daily-set-plan': {
      const task = tasks(state).find(item => item.id === action.taskId);
      const completion = completionFor(state, action.taskId, action.day);
      if (!validDay(action.day) || action.taskId !== null && (!task || !taskVersionForDay(task, action.day) || onceFinishedBefore(state, task, action.day))) return fail('Выбери доступное дело для этого дня.');
      if (taskPurpose(task) === 'habit' && !taskScheduled(task, action.day) && !completion && !dailyLoop.skips[action.day]?.includes(task.id)) return fail('Привычку можно выбрать главным делом в запланированный или уже отмеченный день.');
      const projectId = completion ? completion.projectId || null : action.day < day ? null : task?.projectId || null;
      return accept({ ...dailyLoop, plans: { ...dailyLoop.plans, [action.day]: { mainTaskId: action.taskId, mode: dailyLoop.plans[action.day]?.mode || 'normal', projectId } } }, 'Главное дело сохранено.');
    }
    case 'daily-set-mode': {
      if (!validDay(action.day) || !MODES.includes(action.mode)) return fail('Выбери обычный или минимальный режим.');
      const previous = dailyLoop.plans[action.day], mainTaskId = previous?.mainTaskId || null;
      const completion = completionFor(state, mainTaskId, action.day);
      const projectId = previous && Object.hasOwn(previous, 'projectId') ? previous.projectId : completion ? completion.projectId || null : action.day < day ? null : tasks(state).find(task => task.id === mainTaskId)?.projectId || null;
      return accept({ ...dailyLoop, plans: { ...dailyLoop.plans, [action.day]: { mainTaskId, mode: action.mode, projectId } } }, 'Режим дня сохранён. Отметки выполнения не менялись.');
    }
    case 'daily-set-focus': {
      if (!validDay(action.week) || weekStart(action.week) !== action.week || !text(action.focus, 0, 500) || !habitValid(action.habitId)) return fail('Укажи начало недели, один фокус и доступную привычку.');
      return accept({ ...dailyLoop, weeks: { ...dailyLoop.weeks, [action.week]: { focus: action.focus.trim(), habitId: action.habitId } } }, 'Фокус недели сохранён.');
    }
    case 'daily-set-pins': {
      if (!Array.isArray(action.ids) || action.ids.length > 3 || !action.ids.every(id) || !unique(action.ids) || !action.ids.every(habitValid)) return fail('Можно выбрать до трёх разных привычек.');
      return accept({ ...dailyLoop, pinnedHabitIds: [...action.ids] }, 'Привычки на главной сохранены.');
    }
    case 'daily-save-review': {
      const key = `${action.kind}:${action.period}`;
      const review = { kind: action.kind, period: action.period, note: typeof action.note === 'string' ? action.note.trim() : action.note, updatedAt: timestamp, ...(Object.hasOwn(action, 'focus') ? { focus: action.focus } : {}), ...(Object.hasOwn(action, 'habitId') ? { habitId: action.habitId } : {}) };
      if (!validReview(review, key) || review.habitId !== undefined && !habitValid(review.habitId)) return fail('Проверь период, вывод и фокус обзора.');
      const periodEnd = action.kind === 'week' ? shiftDay(action.period, 6) : monthDays(action.period).at(-1);
      if (periodEnd >= day) return fail('Обзор доступен после завершения выбранного периода.');
      let weeks = dailyLoop.weeks;
      if (action.kind === 'week' && (Object.hasOwn(action, 'focus') || Object.hasOwn(action, 'habitId'))) {
        const nextWeek = shiftDay(action.period, 7), previous = weeks[nextWeek];
        weeks = { ...weeks, [nextWeek]: { focus: action.focus === undefined ? previous?.focus || '' : action.focus.trim(), habitId: action.habitId === undefined ? previous?.habitId || null : action.habitId } };
      }
      return accept({ ...dailyLoop, weeks, reviews: { ...dailyLoop.reviews, [key]: review } }, 'Обзор сохранён.');
    }
    case 'daily-start-campaign': {
      if (!id(action.id) || dailyLoop.campaigns.some(item => item.id === action.id) || dailyLoop.campaigns.some(item => item.status === 'active') || !(state.projects || []).some(project => project.id === action.projectId && project.status === 'active')) return fail('Выбери действующую цель и заверши предыдущую кампанию.');
      const campaign = { id: action.id, projectId: action.projectId, startDay: day, status: 'active', finishedAt: null };
      return accept({ ...dailyLoop, campaigns: [...dailyLoop.campaigns, campaign] }, 'Кампания началась.');
    }
    case 'daily-finish-campaign':
    case 'daily-stop-campaign': {
      const campaign = dailyLoop.campaigns.find(item => item.id === action.id && item.status === 'active');
      if (!campaign || action.type === 'daily-finish-campaign' && day <= shiftDay(campaign.startDay, 89)) return fail('Завершить можно действующую кампанию после её 90-го дня.');
      const status = action.type === 'daily-finish-campaign' ? 'completed' : 'stopped';
      return accept({ ...dailyLoop, campaigns: dailyLoop.campaigns.map(item => item === campaign ? { ...item, status, finishedAt: timestamp } : item) }, status === 'completed' ? 'Кампания завершена. История сохранена.' : 'Кампания остановлена. История сохранена.');
    }
    default: return fail('Неизвестное изменение повседневного плана.');
  }
}
