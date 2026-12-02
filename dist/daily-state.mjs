import { initialDailyLoop, dailyTransition, taskVersionForDay, taskScheduled } from './daily-core.mjs';

const text = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.length <= max;
const dayValid = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const timeValid = value => value === null || typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
export const validMinimum = value => value === null || !!value && text(value.title, 3, 90) && text(value.doneCriteria, 3, 1000) && Number.isInteger(value.minutes) && value.minutes >= 1 && value.minutes <= 180;

function version(task, fromDay) {
  return { fromDay, projectId: task.projectId || null, kind: task.kind || 'daily', title: task.title, doneCriteria: task.doneCriteria || '', minutes: task.minutes, minimum: task.minimum || null, weekdays: task.weekdays || [1, 2, 3, 4, 5, 6, 7], day: task.schedule?.day || null, time: task.schedule?.time || null };
}

export function retainHistory(task, updated, day) {
  const history = task.scheduleHistory || [version(task, task.createdDay)];
  return { ...updated, scheduleHistory: [...history.filter(item => item.fromDay < day), version(updated, day)] };
}

function planMain(loop, day, taskId, state) {
  if (!taskId || loop.plans[day]?.mainTaskId) return loop;
  return { ...loop, plans: { ...loop.plans, [day]: { mainTaskId: taskId, mode: loop.plans[day]?.mode || 'normal', projectId: state.tasks.find(item => item.id === taskId)?.projectId || null } } };
}

function withoutSkip(loop, day, taskId) {
  const skips = { ...loop.skips };
  const remaining = (skips[day] || []).filter(id => id !== taskId);
  if (remaining.length) skips[day] = remaining; else delete skips[day];
  return { ...loop, skips };
}

export function dailyStateTransition(state, action, today, timestamp, { transition, projectStepAvailable }) {
  const reject = message => ({ ok: false, state, message });
  const accept = (next, message) => ({ ok: true, state: next, message });
  const loop = state.dailyLoop || initialDailyLoop();
  const task = state.tasks.find(item => item.id === action.taskId || action.type === 'habit-save' && item.id === action.id);
  if (action.type === 'habit-save') {
    if (task?.archivedDay) return reject('Эта привычка в архиве. Для возвращения создай новую — прошлая история сохранится.');
    const minimum = action.minimum;
    if (!text(action.id, 1, 100) || !text(action.title, 3, 90) || !text(action.doneCriteria, 3, 1000) || !minimum || !validMinimum(minimum) || !Number.isInteger(action.minutes) || action.minutes < 1 || action.minutes > 180 || !Array.isArray(action.weekdays) || !action.weekdays.length || new Set(action.weekdays).size !== action.weekdays.length || action.weekdays.some(day => !Number.isInteger(day) || day < 1 || day > 7) || !timeValid(action.time ?? null)) return reject('Укажи название, оба критерия, дни повторения и время.');
    if (task && task.purpose !== 'habit' || !task && state.completions.some(item => item.taskId === action.id)) return reject('Это имя уже используется другим заданием.');
    const updated = { ...(task || { id: action.id, custom: true, createdDay: today, kind: 'daily', projectId: null, routeId: null, chapterId: null, milestoneId: null }), purpose: 'habit', title: action.title.trim(), doneCriteria: action.doneCriteria.trim(), minimum: { ...minimum, title: minimum.title.trim(), doneCriteria: minimum.doneCriteria.trim() }, minutes: action.minutes, weekdays: [...action.weekdays].sort(), schedule: { day: null, time: action.time ?? null }, skillId: null, xp: 10, archivedDay: null };
    const saved = retainHistory(task || updated, updated, today);
    const tasks = task ? state.tasks.map(item => item === task ? saved : item) : [...state.tasks, saved];
    const pinnedHabitIds = !task && loop.pinnedHabitIds.length < 3 ? [...loop.pinnedHabitIds, saved.id] : loop.pinnedHabitIds;
    return accept({ ...state, tasks, dailyLoop: { ...loop, pinnedHabitIds } }, 'Привычка сохранена.');
  }
  if (action.type === 'habit-archive') {
    if (task?.purpose !== 'habit') return reject('Привычка не найдена.');
    if (task.archivedDay) return accept(state, 'Привычка уже в архиве. Прошлая дата сохранена.');
    return accept({ ...state, tasks: state.tasks.map(item => item === task ? { ...task, archivedDay: today } : item), dailyLoop: { ...loop, pinnedHabitIds: loop.pinnedHabitIds.filter(id => id !== task.id) } }, 'Привычка отложена. История сохранена.');
  }
  if (action.type === 'task-minimum' || action.type === 'task-schedule') {
    if (!task || task.archivedDay) return reject('Действие не найдено.');
    if (action.type === 'task-minimum' && !validMinimum(action.minimum)) return reject('Укажи понятный минимум и его критерий.');
    if (action.type === 'task-schedule' && (task.purpose === 'habit' || action.day !== null && !dayValid(action.day) || !timeValid(action.time ?? null))) return reject('Проверь дату и время разового действия.');
    const updated = action.type === 'task-minimum' ? { ...task, minimum: action.minimum } : { ...task, schedule: { day: action.day, time: action.time ?? null } };
    return accept({ ...state, tasks: state.tasks.map(item => item === task ? retainHistory(task, updated, today) : item) }, action.type === 'task-minimum' ? 'Минимальный вариант сохранён.' : 'План сохранён. История выполнения не менялась.');
  }
  if (action.type !== 'daily-mark') {
    if (!action.type?.startsWith('daily-')) return null;
    let planningState = state;
    if (action.type === 'daily-set-plan' && task?.kind === 'once') {
      if (state.completions.some(entry => entry.taskId === task.id && entry.variant !== 'minimum' && entry.day !== action.day)) return reject('Этот разовый шаг уже завершён в другой день.');
      if (dayValid(action.day) && action.day >= today) {
        const scheduled = retainHistory(task, { ...task, schedule: { day: action.day, time: task.schedule?.time || null } }, today);
        const plans = Object.fromEntries(Object.entries(loop.plans).map(([day, plan]) => {
          const recorded = state.completions.some(entry => entry.day === day && entry.taskId === task.id) || (loop.skips[day] || []).includes(task.id);
          return [day, day >= today && day !== action.day && plan.mainTaskId === task.id && !recorded ? { ...plan, mainTaskId: null, projectId: null } : plan];
        }));
        planningState = { ...state, tasks: state.tasks.map(item => item === task ? scheduled : item), dailyLoop: { ...loop, plans } };
      }
    }
    const changed = dailyTransition(planningState, action, today, timestamp);
    return changed.ok ? accept({ ...planningState, dailyLoop: changed.dailyLoop }, changed.message) : reject(changed.message);
  }
  const day = action.day || today, status = action.status;
  if (!task || !dayValid(day) || day > today || day < task.createdDay || !['unknown', 'skipped', 'minimum', 'full'].includes(status)) return reject('Выбери существующее действие и наступивший день.');
  if (task.purpose !== 'habit' && day !== today) return reject('Результат проектного действия сохраняется в текущий день.');
  if (['note', 'url'].some(key => action[key] !== undefined && typeof action[key] !== 'string')) return reject('Результат и ссылка должны быть текстом.');
  const key = `${day}:${task.id}`, previous = state.completions.find(item => `${item.day}:${item.taskId}` === key);
  const recorded = previous || (loop.skips[day] || []).includes(task.id);
  const effective = taskVersionForDay(task, day) || (recorded ? taskVersionForDay({ ...task, archivedDay: null }, day) : null);
  if (!effective || task.purpose === 'habit' && !taskScheduled(task, day) && !recorded) return reject('На этот день привычка не запланирована.');
  let next = state;
  if (status === 'unknown' || status === 'skipped') {
    if (previous?.projectId || previous?.chapterId) {
      const undone = transition(state, { type: 'undo', taskId: task.id, day }, timestamp);
      if (!undone.ok) return undone;
      next = undone.state;
    } else next = { ...state, completions: state.completions.filter(item => item !== previous) };
    let dailyLoop = withoutSkip(next.dailyLoop || loop, day, task.id);
    dailyLoop = planMain(dailyLoop, day, action.mainTaskId, state);
    if (status === 'skipped') dailyLoop = { ...dailyLoop, skips: { ...dailyLoop.skips, [day]: [...(dailyLoop.skips[day] || []), task.id] } };
    return accept({ ...next, dailyLoop }, `${status === 'skipped' ? 'Пропуск отмечен' : 'Отметка убрана'}${previous ? ` · −${previous.xp} XP` : ''}.`);
  }
  if (task.projectId && (!(state.projects || []).some(project => project.id === task.projectId && project.status === 'active') || !projectStepAvailable(state, task) && !previous)) return reject('Выбери доступный шаг активного дела.');
  if (task.kind === 'once' && state.completions.some(item => item.taskId === task.id && item.variant !== 'minimum' && item !== previous)) return reject('Этот разовый шаг уже завершён.');
  if (status === 'minimum' && !effective.minimum) return reject('Сначала задай минимальный вариант действия.');
  if (previous?.variant !== 'minimum' && previous && status === 'minimum' && task.purpose !== 'habit') return reject('Полное выполнение уже сохранено. Для исправления сначала убери отметку.');
  if (previous && (previous.variant || 'full') === status) return accept(state, 'Эта отметка уже сохранена.');
  if (status === 'full' && task.purpose !== 'habit') {
    const completed = transition(state, { type: 'complete-project-step', ...(task.projectId ? {} : { type: 'complete' }), taskId: task.id, ...Object.fromEntries(['note', 'url', 'actualMinutes', 'mainTaskId'].filter(key => action[key] !== undefined).map(key => [key, action[key]])) }, timestamp);
    return completed;
  }
  const actualMinutes = action.actualMinutes === undefined ? previous?.actualMinutes ?? null : action.actualMinutes;
  if (actualMinutes !== null && (!Number.isInteger(actualMinutes) || actualMinutes < 0 || actualMinutes > 1440)) return reject('Фактическое время — от 0 до 1440 минут.');
  const snapshot = previous || effective;
  const minimum = previous?.minimum || effective.minimum;
  const fullXp = previous?.fullXp ?? effective.xp;
  const xp = status === 'minimum' ? 5 : fullXp;
  const entry = { taskId: task.id, day, skillId: null, xp, title: snapshot.title, completedAt: timestamp, recordedAt: timestamp, routeId: null, chapterId: null, plannedMinutes: status === 'minimum' ? minimum.minutes : previous?.fullMinutes ?? effective.minutes, actualMinutes, durationSource: actualMinutes === null ? null : 'manual', kind: effective.kind || 'daily', projectId: effective.projectId || null, milestoneId: effective.milestoneId || null, variant: status, purpose: effective.purpose || 'practice', minimum, fullXp, fullMinutes: previous?.fullMinutes ?? effective.minutes, fullSkillId: previous?.fullSkillId ?? effective.skillId, doneCriteria: previous?.doneCriteria ?? effective.doneCriteria ?? '' };
  let journal = state.journal;
  const linked = journal.find(item => item.completionKey === key);
  const result = { ...(linked || {}), id: linked?.id || `daily:${key}`, day, routeId: null, completionKey: key, note: action.note?.trim() || (status === 'minimum' ? `Выполнен минимум: ${minimum.title}. Критерий: ${minimum.doneCriteria}` : `Выполнена привычка: ${entry.title}. Критерий: ${entry.doneCriteria}`), url: action.url || '', actualMinutes, durationSource: entry.durationSource, help: linked?.help || 'unknown', difficulty: linked?.difficulty || 'unknown', obstacle: linked?.obstacle || '', nextStep: linked?.nextStep || '', ifThen: linked?.ifThen || '', createdAt: linked?.createdAt || timestamp, updatedAt: timestamp };
  if (task.projectId) {
    result.attempt = { taskId: task.id, projectId: task.projectId, title: entry.title, outcome: 'partial', doneCriteria: minimum.doneCriteria, executionMode: 'own', skillId: null, variant: 'minimum', fullCriteria: entry.doneCriteria };
    result.reflection = linked?.reflection ?? null;
  }
  journal = linked ? journal.map(item => item === linked ? result : item) : [...journal, result];
  let dailyLoop = withoutSkip(loop, day, task.id);
  dailyLoop = planMain(dailyLoop, day, action.mainTaskId, state);
  return accept({ ...state, journal, completions: previous ? state.completions.map(item => item === previous ? entry : item) : [...state.completions, entry], dailyLoop }, `${xp - (previous?.xp || 0) >= 0 ? '+' : ''}${xp - (previous?.xp || 0)} XP · ${status === 'minimum' ? 'минимум выполнен' : 'привычка выполнена'}.`);
}
