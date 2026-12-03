import {
  todayKey, addDays, weekStart, weekDays, daysInMonth,
  dayData, mainTask, taskResult, habitResult, scheduledHabits, tasksForDay,
  campaignProgress, periodStats, habitStats, analytics, isTaskDone,
} from './domain.mjs';
import { esc, icon, formatDate, money, number, emptyState, stat } from './ui.mjs';

const navigation = [
  ['today', 'Сегодня', 'sun'], ['plan', 'План', 'calendar'], ['trackers', 'Трекеры', 'chart'],
  ['goals', 'Цели', 'target'], ['workouts', 'Тренировки', 'dumbbell'], ['food', 'Питание', 'food'],
  ['money', 'Деньги', 'wallet'], ['journal', 'Дневник', 'book'], ['vision', 'Вижн-борд', 'image'],
  ['reviews', 'Разборы', 'flag'], ['analytics', 'Аналитика', 'grid'],
];
const phaseNames = ['Фундамент', 'Разгон', 'Рывок'];
const statusNames = { unknown: 'Без отметки', full: 'Выполнено', minimum: 'Минимум', skipped: 'Пропуск' };
const available = (state, route) => route === 'today' || state.settings.modules[route] !== false;
const pct = value => value == null ? '—' : `${number(value, 0)}%`;
const disabled = value => value ? ' disabled' : '';
const smallDay = day => new Date(`${day}T12:00:00Z`).toLocaleDateString('ru-RU', { weekday: 'short' });
const monthName = month => new Date(`${month}-01T12:00:00Z`).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
const monthDays = month => Array.from({ length: daysInMonth(month) }, (_, index) => `${month}-${String(index + 1).padStart(2, '0')}`);
const dateSpan = (first, last) => `${formatDate(first)} — ${formatDate(last)}`;

function navButton(route, label, name, current, extra = '') {
  return `<button type="button" class="nav-item ${current ? 'active' : ''} ${extra}" data-nav="${route}"${current ? ' aria-current="page"' : ''}>${icon(name)}<span>${label}</span></button>`;
}

export function renderShell(state, ui, content) {
  const moreActive = !['today', 'plan', 'trackers'].includes(ui.route);
  const firstName = state.settings.name.trim() || 'Ваш профиль';
  return `<div class="app-shell">
    <aside class="sidebar" aria-label="Основная навигация">
      <button class="brand" type="button" data-nav="today" aria-label="ARC — Сегодня">${icon('arc')}<span>ARC</span></button>
      <p class="brand-caption">Личное пространство</p>
      <nav class="sidebar-nav">
        ${navigation.slice(0, 3).filter(([route]) => available(state, route)).map(([route, label, name]) => navButton(route, label, name, ui.route === route)).join('')}
        <p class="nav-caption">Мои инструменты</p>
        ${navigation.slice(3, 9).filter(([route]) => available(state, route)).map(([route, label, name]) => navButton(route, label, name, ui.route === route)).join('')}
        <div class="nav-divider"></div>
        ${navigation.slice(9).filter(([route]) => available(state, route)).map(([route, label, name]) => navButton(route, label, name, ui.route === route)).join('')}
      </nav>
      <div class="sidebar-footer">
        ${navButton('settings', 'Настройки', 'settings', ui.route === 'settings')}
        <div class="profile-label"><span class="profile-avatar">${esc(firstName.slice(0, 1).toUpperCase())}</span><div><strong>${esc(firstName)}</strong><span>Данные на этом устройстве</span></div></div>
      </div>
    </aside>
    <div class="app-main">
      <header class="topbar"><span class="topbar-context">${esc(firstName)} <span class="topbar-dot">·</span> <span class="muted">день за днём</span></span><div class="topbar-actions"><span class="local-label">${icon('leaf')} Локальный профиль</span><button class="button tonal" type="button" data-action="edit" data-kind="quick">${icon('plus')} Быстрый ввод</button></div></header>
      ${state.demo ? '<div class="demo-banner"><span><strong>Демо-профиль</strong> <span>· пример с вымышленными записями</span></span><button class="button ghost small" type="button" data-action="new-profile">Создать свой</button></div>' : ''}
      <main class="page-content" id="main" tabindex="-1">${content}</main>
      <button class="quick-add" type="button" data-action="edit" data-kind="quick" aria-label="Быстрый ввод">${icon('plus')}</button>
    </div>
    <nav class="bottom-nav" aria-label="Мобильная навигация">
      ${navButton('today', 'Сегодня', 'sun', ui.route === 'today')}
      ${available(state, 'plan') ? navButton('plan', 'План', 'calendar', ui.route === 'plan') : navButton('more', 'Модули', 'grid', false)}
      ${available(state, 'trackers') ? navButton('trackers', 'Трекеры', 'chart', ui.route === 'trackers') : navButton('settings', 'Настройки', 'settings', ui.route === 'settings')}
      ${navButton('more', 'Ещё', 'more', moreActive)}
    </nav>
  </div>`;
}

export function renderWelcome() {
  return `<div class="welcome-shell">
    <header class="welcome-header"><span class="brand">${icon('arc')}<span>ARC</span></span><span class="local-label">${icon('leaf')} Ваши данные — на этом устройстве</span></header>
    <main class="welcome-main" id="main" tabindex="-1"><div class="welcome-card">
      <span class="welcome-mark">${icon('arc')}</span>
      <p class="eyebrow">Личное пространство</p>
      <h1>Соберите свой день.</h1>
      <p class="welcome-description">Одно главное дело, привычки и небольшой шаг к тому, что для вас важно.</p>
      <div class="welcome-features"><div>${icon('target')}<span>Выберите цель</span></div><div>${icon('check')}<span>Определите минимум</span></div><div>${icon('calendar')}<span>Начните с сегодня</span></div></div>
      <button class="button primary welcome-start" type="button" data-action="edit" data-kind="onboard">Настроить личный профиль ${icon('arrowRight')}</button>
      <button class="button tonal welcome-start" type="button" data-action="demo">Посмотреть демо-профиль</button>
      <p class="welcome-note">Личный профиль начинается с ваших записей. Демо содержит отдельный набор вымышленных данных.</p>
      <div class="welcome-import"><span>Уже есть резервная копия?</span><button class="button ghost small" type="button" data-action="import">${icon('upload')} Импортировать</button></div>
    </div><p class="welcome-footer">Самостоятельная локальная версия ARC · без подключения к аккаунтам оригинала</p></main>
  </div>`;
}

function periodControl(kind, label) {
  const names = { day: 'день', week: 'неделю', month: 'месяц', review: 'период' };
  return `<div class="period-control"><button type="button" class="icon-button" data-action="${kind}-prev" aria-label="Предыдущий ${names[kind]}">${icon('chevronLeft')}</button><span class="period-label">${esc(label)}</span><button type="button" class="icon-button" data-action="${kind}-next" aria-label="Следующий ${names[kind]}">${icon('chevronRight')}</button>${kind !== 'review' ? `<button type="button" class="button ghost small period-today" data-action="${kind}-today">${kind === 'day' ? 'Сегодня' : kind === 'week' ? 'Эта неделя' : 'Этот месяц'}</button>` : ''}</div>`;
}

function resultButton(kind, id, day, status, label, className = '') {
  return `<button type="button" class="button ${className}" data-action="${kind}-result" data-id="${esc(id)}" data-day="${day}" data-status="${status}"${disabled(day > todayKey())}>${label}</button>`;
}

function resultMenu(kind, item, day, status) {
  return `<details class="row-menu"><summary class="icon-button" aria-label="Действия: ${esc(item.title)}">${icon('more')}</summary><div class="row-menu-panel"><button type="button" class="button ghost" data-action="edit" data-kind="${kind}" data-id="${esc(item.id)}" data-day="${day}">${icon('edit')} Изменить${kind === 'task' ? ' / перенести' : ''}</button>${resultButton(kind, item.id, day, 'full', 'Выполнено полностью', 'ghost')}${item.minimum ? resultButton(kind, item.id, day, 'minimum', 'Выполнен минимум', 'ghost') : ''}${resultButton(kind, item.id, day, 'skipped', 'Пропуск', 'ghost')}${status !== 'unknown' ? resultButton(kind, item.id, day, 'unknown', 'Убрать отметку', 'ghost') : ''}${kind === 'habit' && !item.archivedDay ? `<button type="button" class="button danger" data-action="habit-archive" data-id="${esc(item.id)}">${icon('trash')} Архивировать</button>` : ''}</div></details>`;
}

function taskRow(state, task, day) {
  const status = taskResult(state, task.id, day);
  const goal = state.goals.find(item => item.id === task.goalId);
  const low = dayData(state, day).energy === 'low';
  const nextStatus = status === 'full' || status === 'minimum' ? 'unknown' : low ? 'minimum' : 'full';
  return `<div class="task-row ${status === 'full' ? 'is-complete' : ''} ${task.priority === 'high' ? 'is-priority' : ''}">
    <button type="button" class="result-check ${status}" data-action="task-result" data-id="${esc(task.id)}" data-day="${day}" data-status="${nextStatus}" aria-label="${nextStatus === 'unknown' ? 'Убрать выполнение' : nextStatus === 'minimum' ? 'Выполнить минимум' : 'Выполнить полностью'}: ${esc(task.title)}" aria-pressed="${status === 'full' || status === 'minimum'}"${disabled(day > todayKey())}>${status === 'full' ? icon('check') : status === 'minimum' ? '<span aria-hidden="true">−</span>' : status === 'skipped' ? '<span aria-hidden="true">×</span>' : ''}</button>
    <div class="task-info"><button type="button" class="task-name" data-action="edit" data-kind="task" data-id="${esc(task.id)}" data-day="${day}">${esc(task.title)}</button><div class="task-meta">${task.time ? `<span>${esc(task.time)}</span>` : ''}${task.priority === 'high' ? '<span class="priority-label">Важная</span>' : ''}${goal ? `<span>${esc(goal.title)}</span>` : ''}${status === 'minimum' ? '<span class="minimum-label">Сделан минимум</span>' : ''}${status === 'skipped' ? '<span>Пропуск</span>' : ''}</div>${task.minimum && status !== 'full' ? `<span class="task-minimum">Минимум: ${esc(task.minimum)}</span>` : ''}</div>
    ${resultMenu('task', task, day, status)}
  </div>`;
}

function habitRow(state, habit, day) {
  const status = habitResult(state, habit.id, day);
  return `<div class="habit-row"><span class="habit-row-icon">${icon('leaf')}</span><div class="habit-info"><button type="button" class="task-name" data-action="edit" data-kind="habit" data-id="${esc(habit.id)}">${esc(habit.title)}</button><span class="task-minimum">${habit.time ? `${esc(habit.time)}${habit.minimum ? ' · ' : ''}` : ''}${habit.minimum ? `Минимум: ${esc(habit.minimum)}` : ''}</span></div><button type="button" class="habit-mark ${status}" data-action="habit-cycle" data-id="${esc(habit.id)}" data-day="${day}" aria-label="${esc(habit.title)}: ${statusNames[status]}. Изменить отметку"${disabled(day > todayKey())}>${status === 'unknown' ? icon('plus') : status === 'full' ? icon('check') : status === 'minimum' ? '<span>мин.</span>' : '<span>—</span>'}</button>${resultMenu('habit', habit, day, status)}</div>`;
}

function campaignHeader(state, day) {
  const progress = campaignProgress(state, day);
  if (!progress) return `<div class="day-heading"><div><p class="eyebrow">Ваш день</p><h1>${day === todayKey() ? 'Сегодня' : 'План на день'}<span class="muted">. Начните с главного.</span></h1></div><button class="button tonal" type="button" data-action="edit" data-kind="campaign">${icon('flag')} Начать 90 дней</button></div>`;
  return `<div class="campaign-heading"><p class="eyebrow">${esc(progress.campaign.title)}</p><h1>День ${progress.dayNumber}. <span class="muted">${phaseNames[progress.phase - 1]},<br class="mobile-break"> впереди ещё ${progress.remaining} дн.</span></h1><div class="campaign-phases">${phaseNames.map((name, index) => `<div class="campaign-phase ${progress.phase === index + 1 ? 'current' : ''}"><div class="progress"><span style="width:${Math.max(0, Math.min(100, (progress.dayNumber - index * 30) / 30 * 100))}%"></span></div><span>${name}</span></div>`).join('')}</div></div>`;
}

function renderToday(state, ui) {
  const day = ui.day;
  const data = dayData(state, day);
  const main = mainTask(state, day);
  const mainStatus = main ? taskResult(state, main.id, day) : 'unknown';
  const nextMainStatus = mainStatus === 'full' || mainStatus === 'minimum' ? 'unknown' : data.energy === 'low' ? 'minimum' : 'full';
  const tasks = tasksForDay(state, day);
  const habits = scheduledHabits(state, day).filter(habit => habit.pinned);
  const habitCompleted = habits.filter(habit => ['full', 'minimum'].includes(habitResult(state, habit.id, day))).length;
  const stats = periodStats(state, day, day);
  const focus = state.weekFocus[weekStart(day)];
  const future = day > todayKey();
  return `<div class="today-page">
    <div class="today-date-row">${periodControl('day', formatDate(day, 'long'))}${future ? '<span class="badge blue">План на будущее</span>' : ''}</div>
    ${campaignHeader(state, day)}
    <div class="today-top-grid">
      <section class="card main-task-card" aria-labelledby="main-task-label"><div class="main-task-top"><button class="main-check ${mainStatus} ${data.energy === 'low' ? 'minimum-mode' : ''}" type="button"${main ? ` data-action="task-result" data-id="${esc(main.id)}" data-day="${day}" data-status="${nextMainStatus}" aria-label="${nextMainStatus === 'unknown' ? 'Убрать выполнение главного дела' : nextMainStatus === 'minimum' ? 'Выполнить минимум главного дела' : 'Выполнить главное дело полностью'}" aria-pressed="${mainStatus === 'full' || mainStatus === 'minimum'}"${disabled(future)}` : ` data-action="main-picker" data-day="${day}" aria-label="Выбрать главное дело"`}>${mainStatus === 'full' ? icon('check') : mainStatus === 'minimum' ? '<span aria-hidden="true">−</span>' : main ? (data.energy === 'low' ? '<span class="minimum-check-label">мин.</span>' : '') : icon('plus')}</button><div><p class="card-label" id="main-task-label">Главное ${day === todayKey() ? 'сегодня' : 'на день'}${data.energy === 'low' ? ' · минимум' : ''}</p>${main ? `<button class="main-task-name" type="button" data-action="edit" data-kind="task" data-id="${esc(main.id)}" data-day="${day}">${esc(main.title)}</button><p class="main-subtitle ${data.energy === 'low' ? 'minimum-copy' : ''}">${mainStatus === 'unknown' ? (main.minimum ? `Минимум: ${esc(main.minimum)}` : data.energy === 'low' ? 'Задайте посильный минимум' : 'Одна задача, которой вы дадите внимание') : statusNames[mainStatus]}</p>` : `<button class="main-task-name muted" type="button" data-action="main-picker" data-day="${day}">Выберите одно дело</button><p class="main-subtitle">Что сегодня приблизит вас к цели?</p>`}</div></div>
        ${main ? `<div class="main-result-actions">${resultButton('task', main.id, day, mainStatus === 'full' ? 'unknown' : 'full', mainStatus === 'full' ? `${icon('check')} Выполнено полностью` : `${icon('check')} Полностью`, mainStatus === 'full' ? 'primary small' : 'tonal small')}${main.minimum ? resultButton('task', main.id, day, mainStatus === 'minimum' ? 'unknown' : 'minimum', 'Сделан минимум', mainStatus === 'minimum' ? 'tonal small selected' : 'ghost small') : ''}<button class="button ghost small" type="button" data-action="main-picker" data-day="${day}">Сменить дело</button></div>` : ''}
        <div class="energy-panel"><div><strong>Нет сил?</strong><p>${data.energy === 'low' ? 'Облегчённый день. Отметьте посильный минимум отдельно.' : 'Переведите день на минимум, если нужно меньше нагрузки.'}</p></div><button type="button" class="switch ${data.energy === 'low' ? 'on' : ''}" data-action="energy" data-day="${day}" role="switch" aria-checked="${data.energy === 'low'}" aria-label="Облегчённый день"${disabled(future)}><span></span></button></div>
      </section>
      <section class="card focus-card" aria-labelledby="focus-title"><div class="focus-heading"><p class="card-label">Фокус недели</p>${icon('flag')}</div><h2 id="focus-title">${focus ? esc(focus) : 'Одно изменение на эту неделю'}</h2><p>${focus ? 'Держите его в поле внимания. К результатам вернёмся в разборе недели.' : 'Выберите небольшой фокус в разборе недели — он появится здесь.'}</p><button class="button ghost focus-link" type="button" data-nav="reviews">${focus ? 'Открыть разбор недели' : 'Выбрать фокус'} ${icon('arrowRight')}</button></section>
    </div>
    <div class="today-bottom-grid">
      <section class="card tasks-card" aria-labelledby="today-tasks"><div class="card-heading"><h2 id="today-tasks">Задачи <span class="muted">· ${stats.tasks.completed}/${tasks.length}</span></h2><button class="button ghost small" type="button" data-action="edit" data-kind="task" data-day="${day}">${icon('plus')} Задача</button></div>${tasks.length ? `<div class="task-list">${tasks.map(task => taskRow(state, task, day)).join('')}</div>` : emptyState('Пока нет задач', 'Добавьте посильное дело на этот день.', 'task', 'Добавить задачу')}<button class="card-bottom-link" type="button" data-nav="plan">Открыть план ${icon('arrowRight')}</button></section>
      <section class="card habits-card" aria-labelledby="today-habits"><div class="card-heading"><h2 id="today-habits">Привычки <span class="muted">· ${habitCompleted}/${habits.length}</span></h2><button class="button ghost small" type="button" data-action="edit" data-kind="habit">${icon('plus')} Привычка</button></div>${habits.length ? `<div class="habit-list">${habits.map(habit => habitRow(state, habit, day)).join('')}</div><p class="helper-text">Нажмите на отметку, чтобы сменить результат. Полностью, минимум и пропуск сохраняются отдельно.</p>` : emptyState('Место для привычки', 'Добавьте привычку и дни, в которые хотите к ней возвращаться.', 'habit', 'Добавить привычку')}</section>
    </div>
  </div>`;
}

function renderPlan(state, ui) {
  const days = weekDays(ui.week);
  const unscheduled = state.tasks.filter(task => !task.day && !task.archivedDay && !isTaskDone(state, task.id));
  return `<div class="plan-page"><div class="section-heading"><div><p class="eyebrow">Место для важных дел</p><h1>План</h1></div><button class="button tonal" type="button" data-action="edit" data-kind="task" data-day="${ui.day}">${icon('plus')} Задача</button></div>
    <div class="plan-period-row">${periodControl('week', dateSpan(days[0], days[6]))}<span class="helper-text">Неделя с понедельника</span></div>
    <nav class="week-strip" aria-label="Дни недели">${days.map(day => { const count = tasksForDay(state, day).length; return `<button type="button" class="week-day ${day === todayKey() ? 'is-today' : ''}" data-action="plan-day" data-day="${day}" aria-label="Перейти к ${esc(formatDate(day))}"><span>${esc(smallDay(day))}</span><strong>${Number(day.slice(8))}</strong><span class="week-day-count">${count ? `${count} ${count === 1 ? 'дело' : 'дел'}` : '—'}</span></button>`; }).join('')}</nav>
    <div class="plan-grid">${days.map(day => { const tasks = tasksForDay(state, day); const habits = scheduledHabits(state, day); return `<section class="card plan-day-card ${day === todayKey() ? 'is-today' : ''}" id="plan-${day}"><div class="card-heading"><h2><span class="plan-weekday">${esc(smallDay(day))}</span> ${formatDate(day)}${day === todayKey() ? '<span class="badge blue">Сегодня</span>' : ''}</h2><button class="icon-button" type="button" data-action="edit" data-kind="task" data-day="${day}" aria-label="Добавить задачу на ${esc(formatDate(day))}">${icon('plus')}</button></div>${tasks.length ? tasks.map(task => taskRow(state, task, day)).join('') : '<p class="plan-free">Задач пока нет. Можно оставить немного места.</p>'}${habits.length ? `<div class="plan-habits"><p class="eyebrow">По расписанию</p>${habits.map(habit => habitRow(state, habit, day)).join('')}</div>` : ''}</section>`; }).join('')}</div>
    <section class="card unscheduled-card"><div class="card-heading"><div><h2>Без даты</h2><p class="helper-text">Чтобы назначить или перенести задачу, откройте её и измените дату.</p></div><button class="button ghost small" type="button" data-action="edit" data-kind="task" data-unscheduled="true">${icon('plus')} Задача</button></div>${unscheduled.length ? unscheduled.map(task => `<div class="unscheduled-row"><span class="unscheduled-dot"></span><button class="task-name" type="button" data-action="edit" data-kind="task" data-id="${esc(task.id)}">${esc(task.title)}</button><button class="button ghost small" type="button" data-action="edit" data-kind="task" data-id="${esc(task.id)}">Назначить дату ${icon('arrowRight')}</button></div>`).join('') : '<p class="plan-free">Все задачи с датой. Новые идеи можно сохранить здесь на потом.</p>'}</section>
  </div>`;
}

function lineChart(days, field, title, unit, color = 'blue') {
  const observations = days.filter(item => Number.isFinite(item[field]));
  if (!observations.length) return `<div class="chart-empty">${icon(field === 'sleepHours' ? 'moon' : 'scale')}<span>Добавьте первую запись, чтобы увидеть график.</span></div>`;
  const width = 560; const height = 152; const padding = 12;
  const values = observations.map(item => item[field]);
  const low = Math.min(...values); const high = Math.max(...values);
  const spread = high - low || 1;
  const point = item => [padding + Math.max(0, days.findIndex(day => day.day === item.day)) / Math.max(1, days.length - 1) * (width - padding * 2), height - padding - (item[field] - low) / spread * (height - padding * 2)];
  let path = ''; let previousIndex = -2;
  observations.forEach(item => { const index = days.findIndex(day => day.day === item.day); const [x, y] = point(item); path += `${index === previousIndex + 1 ? ' L' : ' M'}${x.toFixed(1)},${y.toFixed(1)}`; previousIndex = index; });
  return `<div class="line-chart ${color}"><svg viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}: ${observations.length} записей, от ${number(low)} до ${number(high)} ${unit}"><line x1="0" y1="30" x2="${width}" y2="30" class="chart-grid"/><line x1="0" y1="80" x2="${width}" y2="80" class="chart-grid"/><line x1="0" y1="130" x2="${width}" y2="130" class="chart-grid"/><path d="${path}" fill="none" class="chart-line"/>${observations.map(item => { const [x, y] = point(item); return `<circle cx="${x}" cy="${y}" r="3.5" class="chart-point"><title>${esc(formatDate(item.day))}: ${number(item[field])} ${unit}</title></circle>`; }).join('')}</svg><div class="chart-axis"><span>1</span><span>${Math.ceil(days.length / 2)}</span><span>${days.length}</span></div></div>`;
}

function renderTrackers(state, ui) {
  const month = ui.month;
  const days = monthDays(month);
  const stats = periodStats(state, days[0], days[days.length - 1]);
  const habits = state.habits.filter(habit => habit.createdDay <= days[days.length - 1] && (!habit.archivedDay || habit.archivedDay >= days[0]));
  const habitSummaries = habits.map(habit => habitStats(state, habit.id, month));
  const best = habitSummaries.filter(item => item.observed > 0).sort((a, b) => b.rate - a.rate || b.observed - a.observed)[0];
  const bestHabit = best ? habits.find(habit => habit.id === best.id) : null;
  return `<div class="trackers-page"><div class="section-heading"><div><p class="eyebrow">Небольшие действия, видимые со временем</p><h1>Трекеры</h1></div><button class="button tonal" type="button" data-action="edit" data-kind="habit">${icon('plus')} Привычка</button></div>
    <div class="tracker-period">${periodControl('month', monthName(month))}</div>
    <section class="card habit-tracker-card" aria-labelledby="habit-grid-title"><div class="card-heading"><h2 class="card-label" id="habit-grid-title">Привычки</h2><div class="tracker-legend"><span><i class="legend-square full"></i> Да</span><span><i class="legend-square minimum"></i> Минимум</span><span><i class="legend-square skipped">—</i> Пропуск</span></div></div>
      ${habits.length ? `<div class="habit-table-scroll" tabindex="0" role="region" aria-label="Календарь привычек за ${esc(monthName(month))}. Прокрутите, чтобы увидеть все дни."><table class="habit-table"><thead><tr><th scope="col" class="habit-name-cell"><span class="sr-only">Привычка</span></th>${days.map(day => `<th scope="col" class="${day === todayKey() ? 'today-column' : ''}"><span>${esc(smallDay(day))}</span><strong>${Number(day.slice(8))}</strong></th>`).join('')}</tr></thead><tbody>${habits.map((habit, index) => { const summary = habitSummaries[index]; return `<tr><th scope="row" class="habit-name-cell"><button type="button" class="habit-title" data-action="edit" data-kind="habit" data-id="${esc(habit.id)}">${esc(habit.title)}</button><span class="habit-details">Серия ${summary.currentStreak} · ${summary.rate == null ? 'нет отметок' : pct(summary.rate)}${habit.archivedDay ? ' · архив' : ''}</span></th>${summary.days.map(item => { const future = item.day > todayKey(); return `<td><button class="habit-cell ${item.status} ${!item.scheduled ? 'not-scheduled' : ''} ${future ? 'future' : ''}" type="button" data-action="habit-cycle" data-id="${esc(habit.id)}" data-day="${item.day}" aria-label="${esc(habit.title)}, ${esc(formatDate(item.day))}: ${statusNames[item.status]}${!item.scheduled ? ', вне расписания' : ''}" title="${esc(formatDate(item.day))}: ${statusNames[item.status]}"${disabled(future || (!item.scheduled && item.status === 'unknown'))}>${item.status === 'full' ? icon('check') : item.status === 'minimum' ? '<span class="sr-only">Минимум</span>' : item.status === 'skipped' ? '<span aria-hidden="true">−</span>' : ''}</button></td>`; }).join('')}</tr>`; }).join('')}</tbody></table></div><p class="helper-text tracker-help">Нажмите на клетку, чтобы сменить результат: полностью, минимум, пропуск или без отметки. Название открывает настройки. Пустые дни не считаются неудачами.</p>` : emptyState('Первая привычка', 'Задайте понятное действие, небольшой минимум и дни недели.', 'habit', 'Добавить привычку')}
    </section>
    <div class="stats-grid tracker-stats">${stat('По отмеченным привычкам', pct(stats.habits.completionRate), `${stats.habits.full} полностью · ${stats.habits.minimum} минимум`)}${stat('Самая регулярная', bestHabit ? bestHabit.title : '—', best ? `${best.observed} отметок · ${pct(best.rate)}` : 'Появится после первых отметок')}${stat('Сон, среднее', stats.sleep.average == null ? '—' : `${number(stats.sleep.average)} ч`, `${stats.sleep.count} записей за месяц`)}${stat('Вес за месяц', stats.weight.change == null ? '—' : `${stats.weight.change > 0 ? '+' : ''}${number(stats.weight.change)} кг`, `${stats.weight.count} измерений`)}</div>
    <div class="body-chart-grid"><section class="card"><div class="card-heading"><div><p class="card-label">Сон, часов</p><h2 class="chart-value">${stats.sleep.average == null ? 'Нет записей' : `${number(stats.sleep.average)} <span>ч в среднем</span>`}</h2></div><button class="button ghost small" type="button" data-action="edit" data-kind="body" data-day="${ui.day}">${icon('plus')} Запись</button></div>${lineChart(stats.days, 'sleepHours', 'Сон', 'ч')}<p class="helper-text">${stats.sleep.count} наблюдений · разрывы означают отсутствие записи</p></section><section class="card"><div class="card-heading"><div><p class="card-label">Вес, кг</p><h2 class="chart-value">${stats.weight.last == null ? 'Нет записей' : `${number(stats.weight.last)} <span>кг, последнее</span>`}</h2></div><button class="button ghost small" type="button" data-action="edit" data-kind="body" data-day="${ui.day}">${icon('plus')} Запись</button></div>${lineChart(stats.days, 'weightKg', 'Вес', 'кг', 'green')}<p class="helper-text">${stats.weight.count} измерений · динамика по сохранённым данным</p></section></div>
    <details class="card body-history"><summary>История сна и веса ${icon('chevronRight')}</summary><div class="body-history-list">${stats.days.filter(item => item.sleepHours != null || item.weightKg != null).map(item => `<div><span>${formatDate(item.day)}</span><span>${item.sleepHours == null ? '—' : `${number(item.sleepHours)} ч`}</span><span>${item.weightKg == null ? '—' : `${number(item.weightKg)} кг`}</span><button class="icon-button" type="button" data-action="edit" data-kind="body" data-day="${item.day}" aria-label="Изменить измерения за ${esc(formatDate(item.day))}">${icon('edit')}</button></div>`).join('') || '<p class="helper-text">Измерений за этот месяц пока нет.</p>'}</div></details>
  </div>`;
}

function reviewBounds(ui) {
  if (ui.reviewKind === 'month') { const month = ui.reviewPeriod.slice(0, 7); const days = monthDays(month); return { first: days[0], last: days[days.length - 1], key: `month:${month}`, label: monthName(month) }; }
  const first = weekStart(ui.reviewPeriod);
  return { first, last: addDays(first, 6), key: `week:${first}`, label: dateSpan(first, addDays(first, 6)) };
}

function renderReviews(state, ui) {
  const bounds = reviewBounds(ui);
  const stats = periodStats(state, bounds.first, bounds.last);
  const review = state.reviews[bounds.key];
  const spent = stats.expenseCents;
  return `<div class="reviews-page"><div class="section-heading"><div><p class="eyebrow">Остановиться и заметить</p><h1>Разбор ${ui.reviewKind === 'month' ? 'месяца' : 'недели'}</h1></div><div class="segmented" aria-label="Период разбора"><button type="button" class="${ui.reviewKind === 'week' ? 'active' : ''}" data-action="review-kind" data-kind="week" aria-pressed="${ui.reviewKind === 'week'}">Неделя</button><button type="button" class="${ui.reviewKind === 'month' ? 'active' : ''}" data-action="review-kind" data-kind="month" aria-pressed="${ui.reviewKind === 'month'}">Месяц</button></div></div>
    <div class="review-period">${periodControl('review', bounds.label)}<span class="helper-text">${stats.observedDays} дней с отметками из ${stats.calendarDays}</span></div>
    <div class="review-grid"><section class="card review-numbers"><p class="card-label">${ui.reviewKind === 'month' ? 'Месяц' : 'Неделя'} в цифрах · ${bounds.label}</p><div class="stats-grid review-stat-grid">${stat('Задачи', `${stats.tasks.completed}/${stats.tasks.total}`, `${stats.tasks.full} полностью · ${stats.tasks.minimum} минимум`)}${stat('Привычки', pct(stats.habits.completionRate), `${stats.habits.total} отмеченных действий`)}${stat('Тренировок', String(stats.workoutCount), 'Сохранённые тренировки')}${stat('Сон, среднее', stats.sleep.average == null ? '—' : `${number(stats.sleep.average)} ч`, `${stats.sleep.count} наблюдений`)}${stat('Потрачено', money(spent), 'По записанным расходам')}${stat('Записей в дневнике', String(stats.journalEntries), 'За выбранный период')}</div><p class="helper-text">Проценты рассчитаны по отмеченным действиям. Пустые дни не считаются пропусками.</p></section>
    <section class="card review-focus"><p class="card-label">${ui.reviewKind === 'week' ? 'Фокус на следующую неделю' : 'Вывод месяца'}</p>${ui.reviewKind === 'week' ? `<div class="focus-note"><h2>${review?.focus ? esc(review.focus) : 'Одно небольшое изменение'}</h2><p>Сохранённый фокус появится на экране «Сегодня» на следующей неделе.</p></div>` : ''}<h3>Что вы заметили?</h3>${review?.conclusion ? `<p class="review-conclusion">${esc(review.conclusion)}</p>` : '<p class="review-placeholder">Что получилось? Что отняло силы? Какой небольшой шаг поможет дальше?</p>'}<button class="button ${review ? 'tonal' : 'primary'}" type="button" data-action="edit" data-kind="review">${icon(review ? 'edit' : 'plus')} ${review ? 'Изменить разбор' : 'Записать разбор'}</button>${review ? '<p class="saved-note">Разбор сохранён в профиле</p>' : ''}</section></div>
  </div>`;
}

function comparisonBar(label, value, subdued = false) {
  return `<div class="comparison-row"><span>${label}</span><div class="progress ${subdued ? 'neutral' : ''}"><span style="width:${Math.max(0, Math.min(100, value ?? 0))}%"></span></div><strong>${pct(value)}</strong></div>`;
}

function renderAnalytics(state) {
  const data = analytics(state);
  const compare = data.sleepComparison;
  const energy = data.energyComparison;
  return `<div class="analytics-page"><div class="section-heading"><div><p class="eyebrow">Последние 30 дней · ${dateSpan(data.start, data.end)}</p><h1>Аналитика</h1></div><span class="badge blue">${data.observationDays} дней с наблюдениями</span></div>
    <div class="analytics-top-grid"><section class="card analytics-intro"><p class="card-label">Как у вас складывается день</p><div class="analytics-chain"><span>${icon('moon')} Сон</span>${icon('chevronRight')}<span>${icon('leaf')} Действия</span>${icon('chevronRight')}<span class="selected">${icon('check')} Результат</span></div><h2>${data.hasEnoughData ? 'Посмотрите на свои наблюдения' : 'Сначала немного наблюдений'}</h2><p>${esc(data.message)}</p><p class="helper-text">Для сравнения нужно не менее ${data.requiredObservations} дней с наблюдениями и по 5 сопоставимых дней в каждой группе. Это связь в ваших записях, а не доказанная причина.</p><button class="button ghost focus-link" type="button" data-nav="trackers">Открыть трекеры ${icon('arrowRight')}</button></section>
    <div class="stats-grid analytics-stat-grid">${stat('Полностью', String(data.full), 'Отмеченных действий')}${stat('Минимум', String(data.minimum), 'Посильный результат')}${stat('По отмеченным действиям', pct(data.completionRate), 'Полностью + минимум')}${stat('Пропуски', String(data.skipped), 'Только явные отметки')}</div></div>
    <div class="analytics-comparison-grid"><section class="card"><p class="card-label">Сон и отмеченные действия</p><h2 class="comparison-title">${compare ? 'Дни с разной продолжительностью сна' : 'Пока рано сравнивать'}</h2>${compare ? `<div class="comparison-bars">${comparisonBar(`Сон 7+ ч · ${compare.highSleepDays} дней`, compare.highSleepCompletionRate)}${comparisonBar(`Сон менее 7 ч · ${compare.lowSleepDays} дней`, compare.lowSleepCompletionRate, true)}</div><p class="comparison-note">${esc(compare.note)}</p><p class="helper-text">${compare.observations} сопоставимых наблюдений · разница ${number(compare.difference, 0)} п. п.</p>` : '<div class="comparison-empty"><span class="comparison-empty-icon">'+icon('moon')+'</span><p>Записывайте сон и отмечайте действия. Когда будет достаточно дней в обеих группах, здесь появится сравнение.</p></div>'}</section>
    <section class="card"><p class="card-label">Нагрузка и результат</p><h2 class="comparison-title">${energy ? 'Обычные и облегчённые дни' : 'Каждый день бывает разным'}</h2>${energy ? `<div class="comparison-bars">${comparisonBar(`Обычный день · ${energy.normalDays} дней`, energy.normalCompletionRate)}${comparisonBar(`Облегчённый · ${energy.lowDays} дней`, energy.lowCompletionRate, true)}</div><p class="comparison-note">${esc(energy.note)}</p><p class="helper-text">Разница ${number(energy.difference, 0)} п. п. · минимум учитывается отдельно от полного выполнения</p>` : `<div class="comparison-empty"><span class="comparison-empty-icon">${icon('sun')}</span><p>Отмечайте посильный результат в обычные и облегчённые дни. Режим «Нет сил?» сам ничего не выполняет.</p></div>`}</section></div>
    <section class="card activity-card"><div class="card-heading"><div><p class="card-label">Ритм последних 30 дней</p><h2>Ваши отметки</h2></div><div class="tracker-legend"><span><i class="legend-square full"></i> Полностью</span><span><i class="legend-square minimum"></i> Минимум</span></div></div><div class="activity-scroll"><div class="activity-chart">${data.days.map(item => { const max = Math.max(1, ...data.days.map(day => day.full + day.minimum)); return `<div class="activity-column"><div class="activity-bars" role="img" aria-label="${esc(formatDate(item.day))}: ${item.full} полностью, ${item.minimum} минимум"><span class="activity-full" style="height:${item.full / max * 100}%"></span><span class="activity-minimum" style="height:${item.minimum / max * 100}%"></span>${!item.total ? '<i class="activity-unknown"></i>' : ''}</div><span>${Number(item.day.slice(8))}</span></div>`; }).join('')}</div></div><p class="helper-text">Высота — число отмеченных действий. Точка означает отсутствие наблюдений.</p></section>
  </div>`;
}

export function renderPrimary(state, ui) {
  switch (ui.route) {
    case 'today': return renderToday(state, ui);
    case 'plan': return renderPlan(state, ui);
    case 'trackers': return renderTrackers(state, ui);
    case 'reviews': return renderReviews(state, ui);
    case 'analytics': return renderAnalytics(state, ui);
    default: return '';
  }
}
