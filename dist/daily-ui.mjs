import { dayKey, totalXp, projectStepAvailable } from './state.mjs';
import { characterProgress } from './character-core.mjs';
import { CHARACTER_SKILLS } from './character-catalog.mjs';
import { escape, dateLabel, quietMode } from './profile-ui.mjs';
import { journeyModel } from './journey-core.mjs';
import { renderSimpleHome } from './simple-home-ui.mjs';
import { dayModel, weekModel, monthModel, periodSummary, habitInsights, campaignProjection, planningAvailable, taskVersionForDay, taskScheduled, shiftDay, weekStart } from './daily-core.mjs';

const statusNames = { unknown: 'Не отмечено', skipped: 'Пропущено', minimum: 'Минимум', full: 'Полностью' };
const statusSymbols = { unknown: '·', skipped: '×', minimum: '◐', full: '✓' };
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const fieldError = '<p class="field-error" role="status"></p>';
const dayDate = day => new Date(`${day}T12:00:00Z`);
const shortDate = day => dayDate(day).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const monthLabel = month => dayDate(`${month}-01`).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthShift = (month, distance) => { const date = dayDate(`${month}-01`); date.setUTCMonth(date.getUTCMonth() + distance); return date.toISOString().slice(0, 7); };
const attrs = data => Object.entries(data).map(([key, value]) => ` data-${key}="${escape(value ?? '')}"`).join('');
const button = (label, action, data = {}, style = 'text-button') => `<button type="button" class="${style}" data-action="${action}"${attrs(data)}>${label}</button>`;
const navButton = (label, page) => button(label, 'navigate', { page }, 'daily-nav-button');
const taskBlocked = (state, task) => Boolean(task.projectId && !projectStepAvailable(state, task));
const blockedNote = (state, task) => taskBlocked(state, task) ? '<p class="daily-blocked">Откроется после текущей вехи. Дату можно выбрать заранее.</p>' : '';
const options = (items, selected) => items.map(([value, name]) => `<option value="${escape(value)}"${String(value) === String(selected ?? '') ? ' selected' : ''}>${escape(name)}</option>`).join('');
const activeHabits = state => (state.tasks || []).filter(task => task.purpose === 'habit' && !task.archivedDay);

export function dailyHomeModel(state, day = dayKey()) {
  return dayModel(state, day, { defaultMainTaskId: journeyModel(state).nextTask?.id || null });
}

function renderNavigation(active = 'home') {
  return `<nav class="daily-navigation" aria-label="Повседневный цикл">${[['home', 'Сегодня'], ['plan', 'План'], ['trackers', 'Трекеры'], ['review', 'Обзоры'], ['analytics', 'Аналитика']].map(([page, label]) => `<button type="button" class="daily-nav-button${active === page ? ' is-active' : ''}" data-action="navigate" data-page="${page}"${active === page ? ' aria-current="page"' : ''}>${label}</button>`).join('')}</nav>`;
}

function markButtons(row, { mainTaskId = '', compact = false, future = false, mode = 'normal' } = {}) {
  const data = { task: row.taskId, day: row.day, 'main-task': mainTaskId, 'daily-main': mainTaskId };
  const disabled = future || !mainTaskId && !row.scheduled && row.status === 'unknown';
  const fullAction = row.task?.projectId || row.task?.purpose !== 'habit' ? 'journey-complete' : 'daily-mark';
  const minimumFirst = mode === 'minimum' && row.minimum && !['minimum', 'full'].includes(row.status);
  const actionButton = (label, action, status, style) => `<button type="button" class="${style}" data-action="${action}"${attrs({ ...data, status })}${disabled ? ' disabled' : ''}>${label}</button>`;
  const primary = row.status === 'full'
    ? button('Открыть журнал', 'daily-open-journal', { day: row.day }, 'button secondary')
    : minimumFirst
      ? actionButton('Минимум выполнен', 'daily-mark', 'minimum', `button${compact ? ' secondary' : ''}`)
      : actionButton(row.status === 'minimum' ? 'Доделать полностью' : row.task?.purpose === 'habit' ? 'Выполнено' : 'Записать результат', fullAction, 'full', `button${compact ? ' secondary' : ''}`);
  const secondary = minimumFirst
    ? actionButton('Выполнить обычный вариант', fullAction, 'full', 'text-button')
    : row.minimum && row.status !== 'full' ? actionButton(row.status === 'minimum' ? 'Отменить минимум' : 'Минимум выполнен', 'daily-mark', row.status === 'minimum' ? 'unknown' : 'minimum', 'text-button') : '';
  return `<div class="daily-mark-actions">${primary}${secondary}<details class="daily-mark-menu"><summary>Другие отметки</summary><div>${['full', 'minimum', 'skipped', 'unknown'].map(status => `<button type="button" class="text-button" data-action="daily-mark"${attrs({ ...data, status })}${disabled || status === 'minimum' && !row.minimum ? ' disabled' : ''}>${status === 'unknown' ? 'Убрать отметку' : statusNames[status]}</button>`).join('')}</div></details></div>`;
}

function renderHabitToday(row, mainTaskId, mode) {
  const minimum = mode === 'minimum' && row.minimum && row.status !== 'full';
  return `<article class="daily-habit-row"><div><span class="daily-state is-${row.status}">${statusSymbols[row.status]} ${statusNames[row.status]}</span><h3>${escape(minimum ? row.minimum.title : row.title)}</h3>${row.minimum ? `<p>${minimum ? escape(row.minimum.doneCriteria) : `Минимум: ${escape(row.minimum.doneCriteria || row.minimum.title)}`}</p>${minimum ? `<p>Обычный вариант: ${escape(row.title)}</p>` : ''}` : ''}</div>${markButtons(row, { mainTaskId, compact: true, mode })}</article>`;
}

function renderSkillProgress(state, row) {
  if (quietMode(state) || row.task?.purpose === 'habit') return '';
  const skillId = state.character?.trainingTasks?.[row.taskId];
  const skill = CHARACTER_SKILLS.find(item => item.id === skillId);
  if (!skill) return '';
  const progress = characterProgress(state, skillId);
  return `<div class="daily-skill-progress"><span>${escape(skill.name)} · ранг ${progress.rank}</span><progress max="${progress.nextAt}" value="${progress.count}" aria-label="Полные практики навыка ${escape(skill.name)}">${progress.count} из ${progress.nextAt}</progress><p>${progress.count} полных практик · следующая отметка ранга при ${progress.nextAt}. Минимум сохраняет ритм и общий XP.</p></div>`;
}

function renderMain(state, model) {
  const row = model.main;
  if (!row) return renderSimpleHome(state);
  const minimumMode = model.mode === 'minimum';
  const minimum = row.minimum;
  const displayMinimum = minimumMode && minimum && row.status !== 'full';
  const criterion = displayMinimum ? minimum.doneCriteria || minimum.title : row.doneCriteria;
  return `<section class="daily-main-action" aria-labelledby="daily-main-title"><div class="daily-main-label"><span class="sh-eyebrow">Главное сегодня</span><span class="daily-state is-${row.status}">${statusSymbols[row.status]} ${statusNames[row.status]}</span></div><h2 id="daily-main-title">${escape(displayMinimum ? minimum.title : row.title)}</h2>${criterion ? `<p class="daily-criterion">${escape(criterion)}</p>` : ''}<div class="daily-energy"><button type="button" class="daily-energy-switch" data-action="daily-mode" data-mode="${minimumMode ? 'normal' : 'minimum'}" data-day="${model.day}" data-main-task="${escape(model.mainTaskId)}" aria-pressed="${minimumMode}"><span class="daily-switch" aria-hidden="true"></span><span>Нет сил?</span></button><p>${minimumMode ? 'Выбран облегчённый день. Отметь результат, когда выполнишь минимум.' : 'Можно выбрать минимум и сохранить ритм.'}</p></div>${minimum ? `<p class="daily-minimum-copy">${minimumMode ? 'Обычный вариант' : 'Минимум'}: ${escape(minimumMode ? row.title : minimum.doneCriteria || minimum.title)}</p>` : `<p class="daily-minimum-copy">У этого действия пока нет минимального варианта. ${button('Задать минимум', 'daily-edit-minimum', { task: row.taskId })}</p>`}${markButtons(row, { mainTaskId: model.mainTaskId, mode: model.mode })}${renderSkillProgress(state, row)}<div class="daily-main-tools">${button('Выбрать другое главное', 'daily-choose-main', { day: model.day })}${row.task?.projectId ? button('Изменить действие', 'journey-edit-step', { task: row.taskId }) : row.task?.purpose === 'habit' ? button('Изменить привычку', 'daily-edit-habit', { task: row.taskId }) : ''}${row.minimum ? button('Изменить минимум', 'daily-edit-minimum', { task: row.taskId }) : ''}${button('Запланировать', 'daily-schedule', { task: row.taskId })}</div><p class="daily-status-note">${row.status === 'minimum' ? 'Ритм дня сохранён. Полный критерий цели и вехи остаётся в работе.' : row.status === 'full' ? 'Главное дело этого дня выполнено.' : row.status === 'skipped' ? 'Пропуск записан. Можно вернуться к действию или уточнить план.' : 'Выполнение отмечаешь ты. Плановое время не считается затраченным.'}</p></section>`;
}

function pendingReview(state, ui) {
  const pending = journeyModel(state).pendingResult;
  if (!pending || ui.reviewLater === (pending.journal?.attempt ? pending.id : pending.completionKey || pending.id)) return '';
  const key = pending.journal?.attempt ? pending.id : pending.completionKey || pending.id;
  return `<section class="daily-pending-review"><div><p class="sh-eyebrow">Результат сохранён</p><h3>${escape(pending.title)}</h3><p>Можно коротко разобрать, что помогло, или вернуться к этому позже.</p></div><div class="daily-inline-actions">${button('Коротко разобрать', 'journey-review', { key, entry: pending.id }, 'button secondary')}${button('Разобрать позже', 'journey-later', { key, entry: pending.id })}</div></section>`;
}

function renderCampaign(state, day) {
  const campaign = (state.dailyLoop?.campaigns || []).find(item => item.status === 'active');
  if (!campaign) return `<section class="daily-campaign-intro"><div><h3>Большая цель на 90 дней</h3><p>Недельный план работает сам по себе. Кампанию можно включить для одной цели.</p></div>${button('Начать кампанию', 'daily-campaign-open', {}, 'button secondary')}</section>`;
  const projection = campaignProjection(state, campaign, day);
  const title = state.projects?.find(item => item.id === campaign.projectId)?.title || 'Сохранённая цель';
  return `<section class="daily-campaign"><div class="daily-section-heading"><div><p class="sh-eyebrow">Кампания · ${escape(title)}</p><h3>${projection.needsReview ? '90 дней позади — время подвести итог' : `День ${projection.progressDay} из 90 · ${escape(projection.phase)}`}</h3></div>${button('Посмотреть кампанию', 'daily-campaign-open')}</div><progress max="90" value="${projection.progressDay}" aria-label="Дней кампании прошло">${projection.progressDay} из 90</progress><p>${projection.needsReview ? 'История сохранена. Можно завершить кампанию и выбрать следующий этап.' : `Осталось ${projection.daysRemaining} дней. Пропуски не обнуляют сделанное.`}</p></section>`;
}

export function renderDailyHome(state, ui = {}) {
  const model = dailyHomeModel(state);
  const habits = model.pinnedHabits || [];
  const hasMain = Boolean(model.main);
  return `<div class="daily-screen daily-home">${renderNavigation()}<div class="daily-day-heading"><p>${dateLabel(model.day)}</p>${quietMode(state) ? '' : `<button type="button" class="daily-xp" data-action="character-old-dossier"><strong>${totalXp(state)} XP</strong><span>Общий опыт</span></button>`}</div><div class="daily-home-grid"><div>${renderMain(state, model)}</div><aside class="daily-today-aside"><section class="daily-week-focus"><p class="sh-eyebrow">Фокус недели</p><h2>${escape(model.focus?.focus || 'Одно изменение на эту неделю')}</h2>${!model.focus?.focus ? '<p>Выбери то, что хочется удерживать рядом с главным делом.</p>' : ''}${button(model.focus?.focus ? 'Изменить фокус' : 'Выбрать фокус', 'daily-focus', { week: weekStart(model.day) })}</section><section class="daily-today-habits"><div class="daily-section-heading"><h2>Маленькие опоры</h2>${navButton('Все привычки', 'trackers')}</div>${habits.length ? habits.map(row => renderHabitToday(row, model.mainTaskId, model.mode)).join('') : `<p class="daily-empty">Закрепи до трёх привычек, которые хочешь видеть здесь.</p>${button('Добавить привычку', 'daily-add-habit', {}, 'button secondary')}`}</section></aside></div>${hasMain ? pendingReview(state, ui) + renderSimpleHome(state, { ...ui, hideAction: true }) : ''}${renderCampaign(state, model.day)}<div class="daily-bottom-links">${navButton('План недели', 'plan')}${navButton('Разбор недели', 'review')}${navButton('Что показывают отметки', 'analytics')}</div></div>`;
}

function renderPlanRow(state, row, model, today) {
  return `<article class="daily-plan-row"><div><span class="daily-plan-time">${escape(row.time || (row.task?.purpose === 'habit' ? 'Привычка' : 'Без времени'))}</span><h3>${escape(row.title)}</h3><p>${statusNames[row.status]}${model.mainTaskId === row.taskId ? ' · главное дело' : ''}</p>${blockedNote(state, row.task)}</div><div class="daily-plan-tools">${button('Главное', 'daily-set-main', { task: row.taskId, day: row.day }, 'daily-small-button')}${button('Перенести', 'daily-schedule', { task: row.taskId, day: row.day }, 'daily-small-button')}${row.day <= today ? row.status === 'unknown' ? button('Отметить', 'daily-mark-open', { task: row.taskId, day: row.day }, 'daily-small-button') : `<span class="daily-state is-${row.status}">${statusSymbols[row.status]}</span>` : ''}</div></article>`;
}

export function renderDailyPlan(state, ui = {}) {
  const today = dayKey(), model = weekModel(state, ui.dailyWeek || today);
  const overdue = state.tasks.filter(task => task.kind === 'once' && planningAvailable(state, task) && task.schedule?.day && task.schedule.day < today && !state.completions.some(entry => entry.taskId === task.id && entry.variant !== 'minimum'));
  return `<div class="daily-screen">${renderNavigation('plan')}<div class="daily-period-heading"><div><p class="sh-eyebrow">Понедельник — воскресенье · Asia/Baku</p><h2>${shortDate(model.startDay)} — ${shortDate(model.endDay)}</h2></div><div class="daily-inline-actions">${button('← Предыдущая', 'daily-week', { day: shiftDay(model.startDay, -7) }, 'daily-small-button')}${button('Эта неделя', 'daily-week', { day: today }, 'daily-small-button')}${button('Следующая →', 'daily-week', { day: shiftDay(model.startDay, 7) }, 'daily-small-button')}</div></div><div class="daily-week-plan">${model.days.map((item, index) => {
    const current = item.day === today ? dailyHomeModel(state, today) : item;
    const rows = [...current.tasks, ...current.habits].filter((row, position, all) => all.findIndex(other => other.taskId === row.taskId) === position && row.scheduled);
    return `<section class="daily-plan-day${current.day === today ? ' is-today' : ''}"><header><div><span>${weekdays[index]}</span><h3>${shortDate(current.day)}</h3></div>${button('Выбрать главное', 'daily-choose-main', { day: current.day }, 'daily-small-button')}</header>${current.main ? `<p class="daily-plan-main">Главное: ${escape(current.main.title)}</p>` : '<p class="daily-plan-main is-empty">Главное дело не выбрано</p>'}${rows.length ? rows.map(row => renderPlanRow(state, row, current, today)).join('') : current.main ? '<p class="daily-empty">Дополнительных дел на этот день нет.</p>' : '<p class="daily-empty">Свободный день. Можно выбрать действие из списка без даты.</p>'}</section>`;
  }).join('')}</div><section class="daily-backlog"><div class="daily-section-heading"><div><p class="sh-eyebrow">Без автоматического переноса</p><h2>Дела без даты</h2></div>${button('Добавить действие', 'journey-add-step', {}, 'button secondary')}</div>${model.backlog.length ? model.backlog.map(task => `<article class="daily-backlog-row"><div><h3>${escape(task.title)}</h3><p>${task.doneCriteria ? escape(task.doneCriteria) : 'Выбери день для одного посильного действия.'}</p>${blockedNote(state, task)}</div><div class="daily-inline-actions">${button('Выбрать дату', 'daily-schedule', { task: task.id }, 'button secondary')}${button('Уменьшить шаг', 'daily-edit-minimum', { task: task.id })}</div></article>`).join('') : '<p class="daily-empty">Все разовые действия распределены или уже выполнены.</p>'}</section><section class="daily-backlog"><h2>Что осталось с прошлых дней</h2><p class="daily-empty">${overdue.length ? 'Задача остаётся на выбранной дате, пока ты сам не перенесёшь, уменьшишь или отложишь её.' : 'Незавершённых дел с прошедшей датой нет.'}</p>${overdue.map(task => `<article class="daily-backlog-row"><div><h3>${escape(task.title)}</h3><p>Было в плане: ${shortDate(task.schedule.day)}</p></div><div class="daily-inline-actions">${button('Перенести', 'daily-schedule', { task: task.id })}${button('Уменьшить', 'daily-edit-minimum', { task: task.id })}${button('Отложить', 'daily-defer', { task: task.id })}</div></article>`).join('')}</section></div>`;
}

function renderHabitCalendar(state, habit, month, today) {
  const firstDay = habit.days[0]?.day || `${month}-01`;
  const padding = (dayDate(firstDay).getUTCDay() + 6) % 7;
  return `<div class="daily-habit-calendar"><div class="daily-calendar-weekdays" aria-hidden="true">${weekdays.map(name => `<span>${name}</span>`).join('')}</div><div class="daily-calendar-days">${'<span class="daily-calendar-gap"></span>'.repeat(padding)}${habit.days.map(row => {
    const present = row.scheduled || row.status !== 'unknown';
    const minimumMode = state.dailyLoop?.plans?.[row.day]?.mode === 'minimum';
    const next = row.status === 'unknown' ? minimumMode && row.minimum ? 'minimum' : 'full' : row.status === 'full' ? row.minimum ? 'minimum' : 'skipped' : row.status === 'minimum' ? 'skipped' : 'unknown';
    const mainTaskId = state.dailyLoop?.plans?.[row.day]?.mainTaskId || (row.day === today ? dailyHomeModel(state, today).mainTaskId || '' : '');
    return `<button type="button" class="daily-calendar-cell is-${row.status}${row.day === today ? ' is-today' : ''}${present ? '' : ' is-unscheduled'}" data-action="daily-mark"${attrs({ task: row.taskId, day: row.day, status: next, 'main-task': mainTaskId, focus: `habit-${row.taskId}-${row.day}` })} aria-label="${escape(`${shortDate(row.day)}, ${habit.title}: ${present ? statusNames[row.status] : 'Не запланировано'}. Нажатие: ${statusNames[next]}.`)}"${row.day > today || !present ? ' disabled' : ''}><span>${Number(row.day.slice(-2))}<small class="daily-cell-weekday">${weekdays[(dayDate(row.day).getUTCDay() + 6) % 7]}</small></span><strong aria-hidden="true">${present ? statusSymbols[row.status] : '—'}</strong></button>`;
  }).join('')}</div></div>`;
}

export function renderDailyTrackers(state, ui = {}) {
  const today = dayKey(), model = monthModel(state, ui.dailyMonth || today.slice(0, 7));
  const pins = state.dailyLoop?.pinnedHabitIds || [];
  return `<div class="daily-screen">${renderNavigation('trackers')}<div class="daily-period-heading"><div><p class="sh-eyebrow">Привычки и их история</p><h2>${monthLabel(model.month)}</h2></div><div class="daily-inline-actions">${button('←', 'daily-month', { month: monthShift(model.month, -1) }, 'daily-small-button')}${button('Текущий месяц', 'daily-month', { month: today.slice(0, 7) }, 'daily-small-button')}${button('→', 'daily-month', { month: monthShift(model.month, 1) }, 'daily-small-button')}${button('Добавить привычку', 'daily-add-habit', {}, 'button secondary')}</div></div><div class="daily-legend" aria-label="Обозначения отметок">${Object.entries(statusNames).map(([status, name]) => `<span><b class="daily-state is-${status}">${statusSymbols[status]}</b>${name}</span>`).join('')}</div><p class="daily-explanation">Нажатие меняет отметку: полностью → минимум → пропуск → пусто. В облегчённый день первый шаг — минимум. Будущие дни недоступны; пустая отметка означает отсутствие данных.</p><div class="daily-tracker-grid">${model.habits.length ? model.habits.map(habit => `<article class="daily-tracker"><header><div><p class="sh-eyebrow">${habit.task.archivedDay ? 'В архиве' : pins.includes(habit.taskId) ? 'На главной' : 'Привычка'}</p><h2>${escape(habit.title)}</h2></div>${!habit.task.archivedDay ? button(pins.includes(habit.taskId) ? 'Убрать с главной' : 'На главную', 'daily-pin-habit', { task: habit.taskId }, 'daily-small-button') : ''}</header><p class="daily-habit-criterion">${escape(habit.task.doneCriteria || habit.title)}</p>${habit.task.minimum ? `<p class="daily-habit-minimum">Минимум: ${escape(habit.task.minimum.doneCriteria || habit.task.minimum.title)}</p>` : ''}${renderHabitCalendar(state, habit, model.month, today)}<p class="daily-habit-summary">Полностью: ${habit.summary.full} · минимум: ${habit.summary.minimum} · пропущено: ${habit.summary.skipped}</p><div class="daily-inline-actions">${!habit.task.archivedDay ? button('Изменить привычку', 'daily-edit-habit', { task: habit.taskId }) + button('В архив', 'daily-archive-habit', { task: habit.taskId }) : '<span class="daily-muted">Прошлые отметки сохранены.</span>'}</div></article>`).join('') : `<section class="daily-empty-state"><h2>Одна небольшая привычка</h2><p>Определи обычный результат, минимум на плохой день и дни повторения. Здесь будет видна их история.</p>${button('Создать привычку', 'daily-add-habit', {}, 'button')}</section>`}</div></div>`;
}

function summaryTiles(summary) {
  return `<dl class="daily-summary"><div class="daily-summary-all"><dt>Действия периода</dt><dd>${summary.total}<small>полностью: ${summary.full} · минимум: ${summary.minimum}<br>пропуски: ${summary.skipped} · без отметки: ${summary.unknown}</small></dd></div><div><dt>Главное полностью</dt><dd>${summary.main.full}<small>из ${summary.main.recorded} отмеченных дней</small></dd></div><div><dt>Главное минимум</dt><dd>${summary.main.minimum}<small>ритм сохранён</small></dd></div><div><dt>Привычки полностью</dt><dd>${summary.habits.full}<small>минимум: ${summary.habits.minimum}</small></dd></div><div><dt>Записанное время</dt><dd>${summary.actualMinutes}<small>мин · ${summary.knownMinutesCount} записей с временем</small></dd></div></dl>`;
}

export function renderDailyReview(state, ui = {}) {
  const today = dayKey(), kind = ui.dailyReviewKind || 'week';
  const period = ui.dailyReviewPeriod || (kind === 'week' ? shiftDay(weekStart(today), -7) : monthShift(today.slice(0, 7), -1));
  const model = kind === 'week' ? weekModel(state, period) : monthModel(state, period);
  const key = `${kind}:${kind === 'week' ? model.startDay : model.month}`;
  const saved = state.dailyLoop?.reviews?.[key], finished = model.endDay < today;
  const next = kind === 'week' ? shiftDay(model.startDay, 7) : monthShift(model.month, 1);
  const previous = kind === 'week' ? shiftDay(model.startDay, -7) : monthShift(model.month, -1);
  return `<div class="daily-screen">${renderNavigation('review')}<div class="daily-period-heading"><div><p class="sh-eyebrow">Подвести итог и выбрать следующий ход</p><h2>${kind === 'week' ? `${shortDate(model.startDay)} — ${shortDate(model.endDay)}` : monthLabel(model.month)}</h2></div><div class="daily-inline-actions">${button('Неделя', 'daily-review-kind', { kind: 'week' }, `daily-small-button${kind === 'week' ? ' is-active' : ''}`)}${button('Месяц', 'daily-review-kind', { kind: 'month' }, `daily-small-button${kind === 'month' ? ' is-active' : ''}`)}${button('← Предыдущий', 'daily-review-period', { kind, period: previous }, 'daily-small-button')}${button('Следующий →', 'daily-review-period', { kind, period: next }, 'daily-small-button')}</div></div>${summaryTiles(model.summary)}<p class="daily-explanation">Неотмеченных: ${model.summary.unknown}. Это отсутствие данных, а не неуспех. Фактическое время показано только там, где оно записано.</p>${!finished ? '<p class="daily-explanation">Период ещё не закончился. Сейчас можно посмотреть текущие цифры; сохранить разбор — после его завершения.</p>' : ''}<form id="daily-review-form" class="daily-review-form"><fieldset class="daily-review-fields"${finished ? '' : ' disabled'}><input type="hidden" name="kind" value="${kind}"><input type="hidden" name="period" value="${kind === 'week' ? model.startDay : model.month}"><label class="field"><span>Что помогло и что хочется изменить?</span><textarea name="note" maxlength="3000" rows="4" placeholder="Одна мысль о прошедшем периоде">${escape(saved?.note || '')}</textarea></label>${kind === 'week' ? `<label class="field"><span>Один фокус на следующую неделю</span><input name="focus" maxlength="500" value="${escape(state.dailyLoop?.weeks?.[next]?.focus || '')}" placeholder="Например, открывать проект до соцсетей"></label><label class="field"><span>Связать с привычкой · необязательно</span><select name="habitId">${options([['', 'Без связи'], ...activeHabits(state).map(task => [task.id, task.title])], state.dailyLoop?.weeks?.[next]?.habitId || '')}</select></label>` : ''}${fieldError}<div class="daily-inline-actions"><button type="submit" class="button">Сохранить ${kind === 'week' ? 'разбор и следующий фокус' : 'итог месяца'}</button>${saved ? '<span class="daily-muted">Предыдущий вывод можно уточнить.</span>' : ''}</div><p class="form-help">Обзор сохраняется в истории без дополнительного XP.</p></fieldset></form><section class="daily-history"><h2>История кампаний</h2>${(state.dailyLoop?.campaigns || []).length ? state.dailyLoop.campaigns.map(campaign => {
    const projection = campaignProjection(state, campaign, today);
    return `<article><h3>${escape(state.projects.find(project => project.id === campaign.projectId)?.title || 'Сохранённая цель')}</h3><p>${shortDate(campaign.startDay)} — ${shortDate(projection.endDay)} · ${campaign.status === 'active' ? 'Идёт' : campaign.status === 'completed' ? 'Завершена' : 'Остановлена'}</p></article>`;
  }).join('') : '<p class="daily-empty">Кампанию можно включить на главной для одной выбранной цели.</p>'}</section></div>`;
}

function groupCell(group) {
  return `<strong>${group.full}/${group.n}</strong> полностью${group.n ? ` · ${Math.round(100 * group.full / group.n)}%` : ''}<br><span>${group.minimum}/${group.n} минимум${group.n ? ` · ${Math.round(100 * group.minimum / group.n)}%` : ''}</span>`;
}

export function renderDailyAnalytics(state) {
  const today = dayKey(), start = shiftDay(today, -89), summary = periodSummary(state, start, today);
  const byWeekday = weekdays.map((name, weekday) => {
    const rows = Array.from({ length: 90 }, (_, index) => shiftDay(start, index)).filter(day => (dayDate(day).getUTCDay() + 6) % 7 === weekday).map(day => dayModel(state, day));
    return { name, full: rows.filter(row => row.mainStatus === 'full').length, minimum: rows.filter(row => row.mainStatus === 'minimum').length, known: rows.filter(row => ['full', 'minimum', 'skipped'].includes(row.mainStatus)).length };
  });
  return `<div class="daily-screen">${renderNavigation('analytics')}<div class="daily-period-heading"><div><p class="sh-eyebrow">Последние 90 дней · ${shortDate(start)} — ${shortDate(today)}</p><h2>Что показывают твои отметки</h2></div></div>${summaryTiles(summary)}<section class="daily-analysis-section"><h2>План и подтверждённые результаты</h2><p class="daily-explanation">Учтено ${summary.total} действий: полностью — ${summary.full}, минимум — ${summary.minimum}, явный пропуск — ${summary.skipped}, без данных — ${summary.unknown}. Ритм главного дела сохранён в ${summary.main.full + summary.main.minimum} из ${summary.main.recorded} дней с отметкой. Дни без данных показаны отдельно.</p></section><section class="daily-analysis-section"><h2>Главное дело по дням недели</h2><div class="daily-weekday-bars">${byWeekday.map(item => `<div><span>${item.name}</span><div class="daily-bar-track" aria-hidden="true"><i style="--daily-value:${item.known ? 100 * item.full / item.known : 0}%"></i><b style="--daily-value:${item.known ? 100 * item.minimum / item.known : 0}%"></b></div><small>${item.full} полностью · ${item.minimum} минимум / ${item.known}</small></div>`).join('')}</div><p class="daily-explanation">Знаменатель — дни с явной отметкой главного дела. Дни без данных в процент не входят.</p></section><section class="daily-analysis-section"><h2>Привычки рядом с главным делом</h2><p class="daily-explanation">Сравнения появляются после 14 совместно отмеченных дней, когда в каждой группе есть хотя бы пять наблюдений. Это описание записей, а не доказательство причины.</p><div class="daily-insights">${activeHabits(state).length ? activeHabits(state).map(task => {
    const insight = habitInsights(state, task.id, { startDay: start, endDay: today });
    return `<article class="daily-insight"><h3>${escape(task.title)}</h3>${insight.ready ? `<div class="daily-insight-groups"><div><p>Привычка выполнена</p>${groupCell(insight.groups.withHabit)}</div><div><p>Привычка пропущена</p>${groupCell(insight.groups.withoutHabit)}</div></div>` : `<p class="daily-empty">Пока недостаточно данных: ${insight.jointlyObserved} совместных отметок; с привычкой — ${insight.groups.withHabit.n}, без неё — ${insight.groups.withoutHabit.n}.</p>`}</article>`;
  }).join('') : '<p class="daily-empty">Добавь привычку и отмечай её вместе с главным делом. Сравнение появится, когда накопятся данные.</p>'}</div></section></div>`;
}

export function dailyHabitForm(state, taskId = null) {
  const task = state.tasks.find(item => item.id === taskId);
  const schedule = task?.scheduleHistory?.at(-1);
  const days = schedule?.weekdays || [1, 2, 3, 4, 5, 6, 7];
  return `<form id="daily-habit-form" class="daily-form"><input type="hidden" name="id" value="${escape(taskId || '')}"><label class="field"><span>Название привычки</span><input name="title" required minlength="3" maxlength="90" value="${escape(task?.title || '')}" placeholder="Например, читать книгу"></label><label class="field"><span>Обычный результат</span><textarea name="doneCriteria" required minlength="3" maxlength="1000" rows="2" placeholder="Например, прочитать 20 страниц">${escape(task?.doneCriteria || '')}</textarea></label><div class="daily-form-minimum"><h3>Минимум на плохой день</h3><label class="field"><span>Одно небольшое действие</span><input name="minimumTitle" required minlength="3" maxlength="90" value="${escape(task?.minimum?.title || '')}" placeholder="Прочитать одну страницу"></label><label class="field"><span>Пойму, что минимум готов, когда</span><textarea name="minimumCriteria" required minlength="3" maxlength="1000" rows="2">${escape(task?.minimum?.doneCriteria || '')}</textarea></label></div><fieldset class="daily-weekday-fields"><legend>Дни повторения</legend>${weekdays.map((name, index) => `<label><input type="checkbox" name="weekdays" value="${index + 1}"${days.includes(index + 1) ? ' checked' : ''}><span>${name}</span></label>`).join('')}</fieldset><div class="field-grid"><label class="field"><span>Обычный вариант, минут по плану</span><input type="number" name="minutes" min="1" max="180" required value="${task?.minutes || 10}"></label><label class="field"><span>Минимум, минут по плану</span><input type="number" name="minimumMinutes" min="1" max="180" required value="${task?.minimum?.minutes || 1}"></label><label class="field"><span>Время начала · необязательно</span><input type="time" name="time" value="${escape(schedule?.time || '')}"></label></div><p class="form-help">Изменения действуют с сегодняшнего дня. История сохраняет прежние критерии и расписание.</p>${fieldError}<button type="submit" class="button">${task ? 'Сохранить привычку' : 'Добавить привычку'}</button></form>`;
}

export function dailyMinimumForm(state, taskId) {
  const task = state.tasks.find(item => item.id === taskId);
  if (!task) return '<p>Действие больше недоступно.</p>';
  return `<form id="daily-minimum-form" class="daily-form"><input type="hidden" name="taskId" value="${escape(taskId)}"><p class="daily-form-context">Обычный шаг: <strong>${escape(task.title)}</strong></p><label class="field"><span>Как выглядит минимальный вариант?</span><input name="title" required minlength="3" maxlength="90" value="${escape(task.minimum?.title || '')}" placeholder="Одно действие, которое сейчас по силам"></label><label class="field"><span>Что будет наблюдаемым результатом?</span><textarea name="doneCriteria" required minlength="3" maxlength="1000" rows="3">${escape(task.minimum?.doneCriteria || '')}</textarea></label><label class="field"><span>Примерно минут</span><input name="minutes" type="number" required min="1" max="180" value="${task.minimum?.minutes || 1}"></label><p class="form-help">Минимум сохраняет ритм и даёт 5 общего XP. Полный критерий проекта или вехи остаётся отдельным.</p>${fieldError}<button class="button" type="submit">Сохранить минимум</button></form>`;
}

export function dailyScheduleForm(state, taskId, suggestedDay = '') {
  const task = state.tasks.find(item => item.id === taskId);
  if (!task) return '<p>Действие больше недоступно.</p>';
  if (task.purpose === 'habit') return dailyHabitForm(state, taskId);
  return `<form id="daily-schedule-form" class="daily-form"><input type="hidden" name="taskId" value="${escape(taskId)}"><p class="daily-form-context">${escape(task.title)}</p><label class="field"><span>День · пустое поле оставит дело без даты</span><input type="date" name="day" value="${escape(task.schedule?.day || suggestedDay)}"></label><label class="field"><span>Время начала · необязательно</span><input type="time" name="time" value="${escape(task.schedule?.time || '')}"></label><p class="form-help">Перенос меняет только план. Записанные результаты остаются на фактической дате.</p>${fieldError}<button class="button" type="submit">Сохранить план</button></form>`;
}

export function dailyMainForm(state, day) {
  const model = dayModel(state, day);
  const tasks = state.tasks.filter(task => taskVersionForDay(task, day) && planningAvailable(state, task) && (task.purpose !== 'habit' || taskScheduled(task, day) || state.completions.some(entry => entry.taskId === task.id && entry.day === day) || state.dailyLoop?.skips?.[day]?.includes(task.id)) && (!task.projectId || state.projects.some(project => project.id === task.projectId && project.status === 'active')) && !state.completions.some(entry => entry.taskId === task.id && entry.kind === 'once' && entry.variant !== 'minimum' && entry.day !== day));
  return `<form id="daily-main-form" class="daily-form"><input type="hidden" name="day" value="${escape(day)}"><p>Главное дело на ${shortDate(day)}. Это может быть шаг выбранной цели, другая практика или привычка.</p><label class="field"><span>Одно главное дело</span><select name="taskId" required><option value="">Выбери действие</option>${tasks.map(task => `<option value="${escape(task.id)}"${task.id === model.mainTaskId ? ' selected' : ''}${day <= dayKey() && taskBlocked(state, task) ? ' disabled' : ''}>${escape(task.title)}${taskBlocked(state, task) ? ' · после текущей вехи' : ''}</option>`).join('')}</select></label><p class="form-help">${day >= dayKey() ? 'Разовый шаг будет запланирован на этот день. Прежние результаты останутся на своих датах.' : 'Выбор для прошлой даты не переносит расписание и результаты.'}</p>${fieldError}<button class="button" type="submit">Выбрать главное</button></form>`;
}

export function dailyFocusForm(state, week) {
  const focus = state.dailyLoop?.weeks?.[week];
  return `<form id="daily-focus-form" class="daily-form"><input type="hidden" name="week" value="${escape(week)}"><p>Неделя ${shortDate(week)} — ${shortDate(shiftDay(week, 6))}</p><label class="field"><span>Одно изменение на эту неделю</span><input name="focus" maxlength="500" required value="${escape(focus?.focus || '')}" placeholder="Что поможет двигаться спокойнее?"></label><label class="field"><span>Связать с привычкой · необязательно</span><select name="habitId">${options([['', 'Без связи'], ...activeHabits(state).map(task => [task.id, task.title])], focus?.habitId || '')}</select></label>${fieldError}<button class="button" type="submit">Сохранить фокус</button></form>`;
}

export function dailyMarkForm(state, taskId, day) {
  const row = dayModel(state, day).tasks.concat(dayModel(state, day).habits).find(item => item.taskId === taskId);
  if (!row) return '<p>В этот день действие не запланировано.</p>';
  if (row.task.purpose !== 'habit' && day !== dayKey()) return `<div class="daily-mark-dialog"><p>${escape(row.title)} · ${shortDate(day)}</p><p>Проектные результаты сохраняются в день выполнения. Прошлую запись можно посмотреть и уточнить в журнале.</p>${button('Открыть журнал этого дня', 'daily-open-journal', { day }, 'button secondary')}</div>`;
  return `<div class="daily-mark-dialog"><p class="daily-form-context">${escape(row.title)} · ${shortDate(day)}</p><p>${row.doneCriteria ? escape(row.doneCriteria) : row.completion ? 'Критерий этой записи не указан.' : 'Отметь результат этого дня.'}</p>${row.minimum ? `<p>Минимум: ${escape(row.minimum.doneCriteria || row.minimum.title)}</p>` : ''}<p class="daily-state is-${row.status}">Сейчас: ${statusNames[row.status]}</p>${markButtons(row)}<p class="form-help">Пустая отметка убирает данные этого дня. Пропуск сохраняет явную запись о том, что действие не выполнено.</p></div>`;
}

export function dailyCampaignForm(state) {
  const active = (state.dailyLoop?.campaigns || []).find(item => item.status === 'active');
  if (active) {
    const projection = campaignProjection(state, active, dayKey());
    return `<div class="daily-campaign-dialog"><h3>${escape(state.projects.find(item => item.id === active.projectId)?.title || 'Сохранённая цель')}</h3><p>Начало: ${shortDate(active.startDay)} · итог: ${shortDate(projection.endDay)}</p><p>День ${projection.progressDay} из 90 · ${escape(projection.phase)}</p>${summaryTiles(projection.summary)}<p>Пропуски не обнуляют историю. Темп и сложность выбираешь ты.</p><div class="daily-inline-actions">${projection.needsReview ? button('Завершить и сохранить итог', 'daily-campaign-finish', { campaign: active.id }, 'button') : '<p class="form-help">Завершить кампанию с итогом можно после её 90-го дня.</p>'}${button('Остановить кампанию', 'daily-campaign-stop', { campaign: active.id }, 'text-button')}</div></div>`;
  }
  const projects = (state.projects || []).filter(project => project.status === 'active');
  return `<form id="daily-campaign-form" class="daily-form"><p>90 календарных дней: Фундамент, Разгон и Рывок — по 30 дней. Кампания начинается сегодня и не меняет нагрузку автоматически.</p><label class="field"><span>Выбранная цель</span><select name="projectId" required><option value="">Выбери цель</option>${options(projects.map(project => [project.id, project.title]), state.selectedProjectId)}</select></label>${projects.length ? '' : '<p class="form-help">Сначала создай одну цель на главной.</p>'}${fieldError}<button type="submit" class="button"${projects.length ? '' : ' disabled'}>Начать 90 дней</button></form>`;
}
