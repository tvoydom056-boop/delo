import {
  addDays, campaignProgress, financeSummary, monthKey, nutritionSummary,
  todayKey, workoutStats,
} from './domain.mjs';
import { esc, icon, formatDate, money, number, emptyState, stat } from './ui.mjs';

const MODULES = [
  { id: 'today', title: 'Сегодня', icon: 'sun', text: 'Главное дело и ритм дня' },
  { id: 'plan', title: 'План', icon: 'calendar', text: 'Неделя, задачи и привычки' },
  { id: 'trackers', title: 'Трекеры', icon: 'grid', text: 'Привычки, сон и вес' },
  { id: 'goals', title: 'Цели', icon: 'target', text: 'Смысл, шаги и 90 дней' },
  { id: 'workouts', title: 'Тренировки', icon: 'dumbbell', text: 'Упражнения, подходы и рекорды' },
  { id: 'food', title: 'Питание', icon: 'food', text: 'Рацион, БЖУ и вода' },
  { id: 'money', title: 'Деньги', icon: 'wallet', text: 'Доходы, расходы и лимиты' },
  { id: 'journal', title: 'Дневник', icon: 'book', text: 'Мысли, настроение и заметки' },
  { id: 'vision', title: 'Вижн-борд', icon: 'image', text: 'Образы того, к чему идёте' },
  { id: 'reviews', title: 'Обзоры', icon: 'flag', text: 'Итоги недели и месяца' },
  { id: 'analytics', title: 'Аналитика', icon: 'chart', text: 'Наблюдения за своим ритмом' },
];

const MEALS = [
  ['breakfast', 'Завтрак'], ['lunch', 'Обед'], ['dinner', 'Ужин'], ['snack', 'Перекус'],
];
const MOODS = ['', 'Тяжело', 'Не очень', 'Ровно', 'Хорошо', 'Отлично'];

function attrs(values) {
  return Object.entries(values).filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => ` data-${key}="${esc(value)}"`).join('');
}

function button(label, values, symbol = '', variant = 'tonal') {
  return `<button type="button" class="button ${variant}"${attrs(values)}>${symbol ? icon(symbol) : ''}<span>${esc(label)}</span></button>`;
}

function iconButton(label, values, symbol, variant = '') {
  return `<button type="button" class="icon-button ${variant}" aria-label="${esc(label)}" title="${esc(label)}"${attrs(values)}>${icon(symbol)}</button>`;
}

function heading(title, description = '', control = '') {
  return `<header class="section-heading sec-heading"><div><h1>${esc(title)}</h1>${description ? `<p>${esc(description)}</p>` : ''}</div>${control}</header>`;
}

function editControl(kind, id, label = 'Редактировать', day = null) {
  return iconButton(label, { action: 'edit', kind, id, day }, 'edit');
}

function removeControl(kind, id, label) {
  return iconButton(label, { action: 'remove', kind, id }, 'trash', 'sec-remove');
}

function progress(percent, label, extraClass = '') {
  const value = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
  return `<div class="progress ${extraClass}" role="progressbar" aria-label="${esc(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(value)}"><span style="width:${value}%"></span></div>`;
}

function dateNavigation(day) {
  return `<div class="sec-period" aria-label="Выбор дня">${iconButton('Предыдущий день', { action: 'day-prev' }, 'chevronLeft')}<div><strong>${esc(formatDate(day, 'long'))}</strong>${day === todayKey() ? '<span>Сегодня</span>' : button('Сегодня', { action: 'day-today' }, '', 'ghost small')}</div>${iconButton('Следующий день', { action: 'day-next' }, 'chevronRight')}</div>`;
}

function monthLabel(month) {
  const parts = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .formatToParts(new Date(`${month}-01T12:00:00Z`));
  return parts.filter(part => part.type === 'month' || part.type === 'year').map(part => part.value).join(' ');
}

function monthNavigation(month) {
  return `<div class="sec-period finance-period" aria-label="Выбор месяца">${iconButton('Предыдущий месяц', { action: 'month-prev' }, 'chevronLeft')}<div><strong>${esc(monthLabel(month))}</strong>${month !== monthKey(todayKey()) ? button('Этот месяц', { action: 'month-today' }, '', 'ghost small') : ''}</div>${iconButton('Следующий месяц', { action: 'month-next' }, 'chevronRight')}</div>`;
}

function renderMore(state) {
  const visible = MODULES.filter(module => !['today', 'plan', 'trackers'].includes(module.id) && state.settings.modules[module.id] !== false);
  return `<section class="sec-page">${heading('Ещё', 'Всё, что помогает держать свою жизнь в поле зрения.')}
    <div class="module-grid">${visible.map(module => `<button type="button" class="card module-card" data-nav="${module.id}"><span class="module-symbol">${icon(module.icon)}</span><span class="module-copy"><strong>${module.title}</strong><span>${module.text}</span></span>${icon('chevronRight')}</button>`).join('')}</div>
    ${visible.length ? '' : '<div class="card empty"><h2>Выберите свои разделы</h2><p>Включите нужные модули в настройках.</p></div>'}
    <button type="button" class="card module-card module-settings" data-nav="settings"><span class="module-symbol">${icon('settings')}</span><span class="module-copy"><strong>Настройки</strong><span>Профиль, модули и резервная копия</span></span>${icon('chevronRight')}</button>
    <p class="sec-footnote">Отдельный локальный ARC · данные этого профиля хранятся в вашем браузере.</p>
  </section>`;
}

function goalCard(goal) {
  const complete = goal.steps.filter(step => step.done).length;
  const percent = goal.steps.length ? complete / goal.steps.length * 100 : 0;
  return `<article class="card goal-card${goal.archived ? ' goal-archived' : ''}">
    <div class="sec-card-heading"><div><h2>${esc(goal.title)}</h2>${goal.targetDay ? `<p class="sec-muted">До ${esc(formatDate(goal.targetDay, 'long'))}</p>` : ''}</div><div class="sec-actions">${editControl('goal', goal.id, `Редактировать цель «${goal.title}»`)}${goal.archived ? '' : removeControl('goal', goal.id, `Убрать в архив цель «${goal.title}»`)}</div></div>
    ${goal.archived ? '<span class="badge">В архиве</span>' : ''}
    ${goal.reason ? `<p class="goal-reason">${esc(goal.reason)}</p>` : '<p class="sec-muted goal-reason">Добавьте, почему эта цель для вас важна.</p>'}
    <div class="goal-progress-label"><span>Шаги к цели</span><strong>${complete} / ${goal.steps.length}</strong></div>
    ${progress(percent, 'Выполненные шаги цели')}
    ${goal.steps.length ? `<ul class="goal-steps">${goal.steps.map(step => `<li><button type="button" class="goal-step${step.done ? ' is-done' : ''}" data-action="goal-step" data-id="${esc(goal.id)}" data-step="${esc(step.id)}" aria-pressed="${step.done}"><span class="goal-checkbox">${step.done ? icon('check') : ''}</span><span>${esc(step.title)}</span></button></li>`).join('')}</ul>` : '<p class="sec-muted sec-small">Разбейте цель на шаги в редакторе.</p>'}
  </article>`;
}

function renderGoals(state) {
  const today = todayKey();
  const campaign = campaignProgress(state, today);
  const current = campaign && !campaign.campaign.finishedDay ? campaign : null;
  const activeGoals = state.goals.filter(goal => !goal.archived);
  const archivedGoals = state.goals.filter(goal => goal.archived);
  const history = state.campaigns.filter(campaign => campaign.finishedDay || addDays(campaign.startDay, 89) < today);
  const phaseNames = ['Фундамент', 'Разгон', 'Рывок'];
  return `<section class="sec-page">${heading('Цели', 'У каждой цели — свой смысл и следующий шаг.', button('Цель', { action: 'edit', kind: 'goal' }, 'plus'))}
    <article class="card goal-campaign-card">
      <div class="sec-card-heading"><div><span class="sec-overline">Программа на 90 дней</span><h2>${current ? esc(current.campaign.title) : 'Одна цель. Девяносто дней.'}</h2></div><span class="goal-campaign-mark">${icon('flag')}</span></div>
      ${current ? `<div class="goal-campaign-count"><strong>День ${current.dayNumber}</strong><span>из 90 · осталось ${current.remaining}</span></div>${progress(current.percent, 'Дней программы прошло')}<ol class="goal-campaign-phases">${phaseNames.map((name, index) => `<li class="${current.phase === index + 1 ? 'is-current' : current.phase > index + 1 ? 'is-past' : ''}"><span>${index + 1}</span>${name}</li>`).join('')}</ol><div class="sec-card-footer"><p class="sec-muted sec-small">${esc(formatDate(current.campaign.startDay))} — ${esc(formatDate(addDays(current.campaign.startDay, 89)))}</p>${button('Завершить программу', { action: 'campaign-finish', id: current.campaign.id }, '', 'ghost small')}</div>` : `<p class="sec-muted">Выберите цель и начните программу, когда будете готовы. Три фазы по 30 календарных дней помогут видеть пройденный путь.</p>${button('Начать 90 дней', { action: 'edit', kind: 'campaign' }, 'flag')}`}
    </article>
    ${activeGoals.length ? `<div class="goal-grid">${activeGoals.map(goalCard).join('')}</div>` : emptyState('Пока нет целей', 'Начните с того, что хотите изменить, и добавьте первый небольшой шаг.', 'goal', 'Добавить цель')}
    ${archivedGoals.length ? `<details class="card sec-details"><summary>Архив целей <span class="badge">${archivedGoals.length}</span></summary><div class="goal-grid">${archivedGoals.map(goalCard).join('')}</div></details>` : ''}
    ${history.length ? `<article class="card"><h2>История программ</h2><ul class="sec-history">${history.map(campaign => `<li><strong>${esc(campaign.title)}</strong><span>${esc(formatDate(campaign.startDay))} — ${esc(formatDate(campaign.finishedDay || addDays(campaign.startDay, 89)))}</span></li>`).join('')}</ul></article>` : ''}
  </section>`;
}

function workoutCard(workout) {
  const sets = workout.exercises.reduce((total, exercise) => total + exercise.sets.length, 0);
  return `<article class="workout-entry"><div class="workout-entry-head"><div><h3>${esc(workout.title)}</h3><p>${esc(formatDate(workout.day, 'long'))} · ${sets} подх. · ${esc(number(workout.volume, 0))} кг</p></div><div class="sec-actions">${iconButton(`Повторить тренировку «${workout.title}» сегодня`, { action: 'workout-copy', id: workout.id }, 'copy', 'workout-copy')}${editControl('workout', workout.id, `Редактировать тренировку «${workout.title}»`)}${removeControl('workout', workout.id, `Удалить тренировку «${workout.title}»`)}</div></div>
    <details class="workout-details"><summary>Упражнения <span>${workout.exercises.length}</span></summary><div class="workout-exercises">${workout.exercises.map(exercise => `<div><h4>${esc(exercise.name)}</h4><div class="workout-sets">${exercise.sets.map((set, index) => `<span><small>${index + 1}</small>${esc(number(set.weight, 1))} кг × ${esc(set.reps)}</span>`).join('')}</div></div>`).join('')}${workout.notes ? `<p class="sec-notes">${esc(workout.notes)}</p>` : ''}</div></details>
  </article>`;
}

function renderWorkouts(state) {
  const data = workoutStats(state, todayKey());
  const volume = data.monthlyVolume >= 1000 ? `${number(data.monthlyVolume / 1000, 1)} т` : `${number(data.monthlyVolume, 0)} кг`;
  return `<section class="sec-page">${heading('Тренировки', '', button('Тренировка', { action: 'edit', kind: 'workout', day: todayKey() }, 'plus'))}
    <div class="stats-grid workout-stats">${stat('За 7 дней', String(data.weeklyCount))}${stat('За 30 дней', String(data.monthlyCount))}${stat('Подходов за 30 дней', String(data.monthlySets))}${stat('Поднято за 30 дней', volume)}</div>
    ${data.history.length ? `<article class="card workout-history"><div class="sec-card-heading"><h2>Последние</h2><span class="sec-muted">${data.history.length}</span></div>${data.history.map(workoutCard).join('')}</article>` : emptyState('Первая тренировка — впереди', 'Запишите упражнения, вес и повторения. Здесь останется история вашего прогресса.', 'workout', 'Добавить тренировку')}
    ${data.records.length ? `<article class="card"><div class="sec-card-heading"><h2>Личные рекорды</h2><span class="badge blue">По вашим записям</span></div><div class="workout-records">${data.records.map(record => `<div><div><strong>${esc(record.name)}</strong><span>${esc(formatDate(record.day))}</span></div><p>${esc(number(record.maxWeight, 1))}<small> кг</small><span>до ${record.maxReps} повт.</span></p></div>`).join('')}</div></article>` : ''}
    <p class="sec-footnote">Объём — сумма веса × повторений всех подходов. Повтор тренировки создаёт новую запись на сегодня.</p>
  </section>`;
}

function nutrient(label, value, goal, percent, unit = 'г') {
  return `<div class="nutrition-nutrient"><div><span>${label}</span><strong>${esc(number(value, 0))}<small> / ${esc(number(goal, 0))} ${unit}</small></strong></div>${progress(percent, label)}</div>`;
}

function foodRow(entry) {
  return `<article class="nutrition-entry"><div><h3>${esc(entry.title)}</h3><p>Б ${esc(number(entry.protein, 1))} · Ж ${esc(number(entry.fat, 1))} · У ${esc(number(entry.carbs, 1))}</p></div><div class="nutrition-entry-side"><strong>${esc(number(entry.calories, 0))}<small> ккал</small></strong><div class="sec-actions">${editControl('food', entry.id, `Редактировать приём пищи «${entry.title}»`, entry.day)}${removeControl('food', entry.id, `Удалить приём пищи «${entry.title}»`)}</div></div></article>`;
}

function renderFood(state, ui) {
  const data = nutritionSummary(state, ui.day);
  const future = ui.day > todayKey();
  return `<section class="sec-page">${heading('Питание', '', future ? '' : button('Приём пищи', { action: 'edit', kind: 'food', day: ui.day }, 'plus'))}${dateNavigation(ui.day)}
    ${future ? '<p class="sec-notice">Приёмы пищи и воду можно записать за сегодня или прошедший день.</p>' : ''}
    <div class="nutrition-overview"><article class="card nutrition-calories"><div class="sec-card-heading"><h2>Калории</h2>${icon('food')}</div><div class="nutrition-total"><strong>${esc(number(data.calories, 0))}</strong><span>/ ${esc(number(data.goals.calories, 0))} ккал</span></div>${progress(data.percent.calories, 'Дневная цель калорий')}<div class="nutrition-macros">${nutrient('Белки', data.protein, data.goals.protein, data.percent.protein)}${nutrient('Жиры', data.fat, data.goals.fat, data.percent.fat)}${nutrient('Углеводы', data.carbs, data.goals.carbs, data.percent.carbs)}</div>${button('Изменить цели питания', { action: 'edit', kind: 'profile' }, '', 'ghost small')}</article>
    <article class="card nutrition-water"><div class="sec-card-heading"><h2>Вода</h2><span class="nutrition-water-icon">${icon('droplet')}</span></div><div class="nutrition-total"><strong>${esc(number(data.waterMl / 1000, 2))}</strong><span>/ ${esc(number(data.goals.waterMl / 1000, 2))} л</span></div>${progress(data.percent.waterMl, 'Дневная цель воды')}${future ? '<p class="sec-muted sec-small">Отметки доступны до сегодняшнего дня.</p>' : `<div class="nutrition-water-actions">${button('+250 мл', { action: 'water-add', day: ui.day, amount: 250 }, 'plus')}${button('+500 мл', { action: 'water-add', day: ui.day, amount: 500 }, 'plus')}${data.waterMl > 0 ? button('−250 мл', { action: 'water-add', day: ui.day, amount: -250 }, '', 'ghost') : ''}</div>`}<p class="sec-muted sec-small">Сумма за выбранный день.</p></article></div>
    <article class="card nutrition-meals"><div class="sec-card-heading"><h2>Рацион</h2><span class="sec-muted">${data.entries.length} записей</span></div>${data.entries.length ? MEALS.map(([key, title]) => { const entries = data.entries.filter(entry => entry.meal === key); return entries.length ? `<section class="nutrition-meal"><h3 class="nutrition-meal-title">${title}</h3>${entries.map(foodRow).join('')}</section>` : ''; }).join('') : `<div class="empty"><span class="sec-empty-symbol">${icon('food')}</span><h3>Пока нет приёмов пищи</h3><p>${future ? 'Выберите сегодняшний или прошедший день.' : 'Добавьте завтрак, обед, ужин или перекус.'}</p>${future ? '' : button('Добавить приём пищи', { action: 'edit', kind: 'food', day: ui.day }, 'plus')}</div>`}</article>
  </section>`;
}

function financeCategory(category, month) {
  const hasBudget = category.budgetCents !== null;
  const exceeded = hasBudget && category.expenseCents > category.budgetCents;
  return `<div class="finance-category"><div class="finance-category-head"><strong>${esc(category.category)}</strong><div><span>${esc(money(category.expenseCents))}${hasBudget ? `<small> / ${esc(money(category.budgetCents))}</small>` : ''}</span>${iconButton(`Изменить лимит категории «${category.category}»`, { action: 'edit', kind: 'budget', month, category: category.category }, 'edit')}</div></div>${hasBudget ? `${progress(exceeded && category.percent === null ? 100 : category.percent, `Лимит категории ${category.category}`, exceeded ? 'finance-over-budget' : '')}<p class="finance-limit-note${exceeded ? ' is-over' : ''}">${exceeded ? `Сверх лимита ${esc(money(-category.remainingCents))}` : `Осталось ${esc(money(category.remainingCents))}`}</p>` : ''}</div>`;
}

function financeEntry(entry) {
  return `<article class="finance-entry"><span class="finance-entry-symbol${entry.kind === 'income' ? ' is-income' : ''}">${icon(entry.kind === 'income' ? 'plus' : 'wallet')}</span><div class="finance-entry-copy"><h3>${esc(entry.category)}</h3><p>${esc(formatDate(entry.day))}${entry.note ? ` · ${esc(entry.note)}` : ''}</p></div><div class="finance-entry-side"><strong class="${entry.kind === 'income' ? 'finance-positive' : ''}">${entry.kind === 'income' ? '+' : '−'}${esc(money(entry.amountCents))}</strong><div class="sec-actions">${editControl('finance', entry.id, 'Редактировать денежную запись', entry.day)}${removeControl('finance', entry.id, 'Удалить денежную запись')}</div></div></article>`;
}

function renderMoney(state, ui) {
  const data = financeSummary(state, ui.month, todayKey());
  const largest = [...data.categories].sort((a, b) => b.expenseCents - a.expenseCents)[0];
  return `<section class="sec-page">${heading('Деньги', '', button('Запись', { action: 'edit', kind: 'finance', day: todayKey() }, 'plus'))}${monthNavigation(ui.month)}
    <div class="stats-grid finance-stats${data.balanceCents < 0 ? ' has-negative-balance' : ''}">${stat('Доходы', money(data.incomeCents))}${stat('Расходы', money(data.expenseCents))}${stat('Остаток', `${data.balanceCents > 0 ? '+' : ''}${money(data.balanceCents)}`)}</div>
    <div class="finance-forecast"><div><span>Прогноз трат</span><strong>${data.forecastExpenseCents === null ? '—' : `≈ ${esc(money(data.forecastExpenseCents))}`}</strong></div><div><span>В день</span><strong>${data.dailyExpenseCents === null ? '—' : esc(money(data.dailyExpenseCents))}</strong></div><div><span>Больше всего</span><strong>${largest && largest.expenseCents ? esc(largest.category) : 'Нет расходов'}</strong></div></div>
    <article class="card finance-categories"><div class="sec-card-heading"><h2>Расходы по категориям</h2>${button('Лимиты', { action: 'edit', kind: 'budget', month: ui.month }, '', 'ghost small')}</div>${data.categories.length ? data.categories.map(category => financeCategory(category, ui.month)).join('') : '<div class="empty"><h3>Расходов пока нет</h3><p>После первой записи здесь появятся категории. Лимиты можно задать заранее.</p></div>'}</article>
    <article class="card finance-history"><div class="sec-card-heading"><h2>Операции</h2><span class="sec-muted">${data.entries.length}</span></div>${data.entries.length ? data.entries.map(financeEntry).join('') : `<div class="empty"><span class="sec-empty-symbol">${icon('wallet')}</span><h3>Нет записей за этот месяц</h3><p>Добавьте доход или расход с датой и категорией.</p>${button('Добавить запись', { action: 'edit', kind: 'finance', day: todayKey() }, 'plus')}</div>`}</article>
    <p class="sec-footnote">Прогноз — средние расходы за прошедшие дни × число дней месяца. Это ориентир по вашим записям.</p>
  </section>`;
}

function journalCard(entry) {
  return `<article class="card journal-card"><div class="sec-card-heading"><div><span class="sec-overline">${esc(formatDate(entry.day, 'long'))}</span><h2>${esc(entry.title || 'Запись дневника')}</h2></div><div class="sec-actions">${editControl('journal', entry.id, 'Редактировать запись дневника', entry.day)}${removeControl('journal', entry.id, 'Удалить запись дневника')}</div></div>${entry.mood ? `<span class="journal-mood journal-mood-${entry.mood}"><span></span>${MOODS[entry.mood]}</span>` : ''}<p class="journal-body">${esc(entry.body)}</p>${entry.tags.length ? `<div class="journal-tags">${entry.tags.map(tag => `<span>${esc(tag)}</span>`).join('')}</div>` : ''}</article>`;
}

function renderJournal(state, ui) {
  const query = ui.search.trim().toLocaleLowerCase('ru');
  const entries = state.journal.filter(entry => !query || [entry.title, entry.body, ...entry.tags].join(' ').toLocaleLowerCase('ru').includes(query))
    .sort((a, b) => b.day.localeCompare(a.day));
  return `<section class="sec-page">${heading('Дневник', 'Место, где можно остановиться и услышать себя.', button('Запись', { action: 'edit', kind: 'journal', day: todayKey() }, 'plus'))}
    <div class="journal-search-wrap"><label for="journal-search-field">Поиск по дневнику</label><div class="journal-search"><span>${icon('search')}</span><input id="journal-search-field" type="search" data-search="journal" placeholder="Текст или теги" value="${esc(ui.search)}">${ui.search ? iconButton('Очистить поиск', { action: 'journal-clear' }, 'close') : ''}</div></div>
    ${query ? `<p class="sec-muted sec-small" role="status">Найдено записей: ${entries.length}</p>` : ''}
    ${entries.length ? `<div class="journal-list">${entries.map(journalCard).join('')}</div>` : query ? '<div class="card empty"><h2>Ничего не нашлось</h2><p>Попробуйте другое слово или тег.</p></div>' : emptyState('О чём вы думаете сегодня?', 'Сохраните мысль, настроение или событие, к которому захотите вернуться.', 'journal', 'Написать первую запись')}
  </section>`;
}

function renderVision(state) {
  return `<section class="sec-page">${heading('Вижн-борд', 'Образы и слова, которые напоминают о важном.', button('Образ', { action: 'edit', kind: 'vision' }, 'plus'))}
    ${state.vision.length ? `<div class="vision-grid">${state.vision.map(entry => { const goal = state.goals.find(item => item.id === entry.goalId); return `<article class="card vision-card">${entry.image ? `<div class="vision-image"><img src="${esc(entry.image)}" alt="${esc(entry.title)}" loading="lazy" decoding="async"></div>` : `<div class="vision-note-art">${icon('image')}<span>${esc(entry.category || 'Мой ориентир')}</span></div>`}<div class="vision-content"><div class="sec-card-heading"><h2>${esc(entry.title)}</h2><div class="sec-actions">${editControl('vision', entry.id, `Редактировать образ «${entry.title}»`)}${removeControl('vision', entry.id, `Удалить образ «${entry.title}»`)}</div></div>${entry.category ? `<span class="badge blue">${esc(entry.category)}</span>` : ''}${entry.caption ? `<p class="vision-caption">${esc(entry.caption)}</p>` : ''}${goal ? `<button type="button" class="button ghost small vision-goal" data-nav="goals">${icon('target')}<span>${esc(goal.title)}</span>${icon('arrowRight')}</button>` : ''}</div></article>`; }).join('')}</div>` : emptyState('Соберите свою картину будущего', 'Добавьте изображение, подпись или связь с целью. Фотографии сохраняются локально вместе с профилем.', 'vision', 'Добавить первый образ')}
    <p class="sec-footnote">Изображения PNG, JPEG или WebP до 1,5 МБ. Они входят в резервную копию профиля.</p>
  </section>`;
}

function renderSettings(state) {
  const goals = state.settings.nutritionGoals;
  return `<section class="sec-page">${heading('Настройки', 'Ваш профиль и привычный набор инструментов.')}
    <div class="settings-grid"><article class="card settings-profile"><div class="sec-card-heading"><h2>Профиль</h2>${editControl('profile', null, 'Изменить профиль')}</div><div class="settings-person"><span class="settings-avatar">${esc((state.settings.name || 'Я').trim().slice(0, 1).toLocaleUpperCase('ru'))}</span><div><h3>${esc(state.settings.name || 'Мой ARC')}</h3><span class="badge${state.demo ? ' amber' : ' blue'}">${state.demo ? 'Демонстрационный профиль' : 'Личный профиль'}</span></div></div><p class="sec-muted sec-small">Данные сохраняются в этом браузере. Резервная копия поможет перенести их на другое устройство.</p>${button('Изменить профиль', { action: 'edit', kind: 'profile' }, 'edit', 'ghost small')}</article>
    <article class="card settings-nutrition"><div class="sec-card-heading"><h2>Цели питания</h2>${editControl('profile', null, 'Изменить цели питания')}</div><dl><div><dt>Калории</dt><dd>${esc(number(goals.calories, 0))} ккал</dd></div><div><dt>Белки / жиры / углеводы</dt><dd>${esc(number(goals.protein, 0))} / ${esc(number(goals.fat, 0))} / ${esc(number(goals.carbs, 0))} г</dd></div><div><dt>Вода</dt><dd>${esc(number(goals.waterMl / 1000, 2))} л</dd></div></dl><p class="sec-muted sec-small">Личные ориентиры для сравнения с дневными записями.</p></article></div>
    <article class="card settings-modules"><div class="sec-card-heading"><div><h2>Видимые разделы</h2><p class="sec-muted sec-small">Оставьте под рукой то, чем пользуетесь.</p></div>${icon('grid')}</div><div class="settings-module-grid">${MODULES.map(module => `<label class="settings-module${module.id === 'today' ? ' is-fixed' : ''}"><span class="settings-module-symbol">${icon(module.icon)}</span><span><strong>${module.title}</strong><small>${module.id === 'today' ? 'Главный экран всегда доступен' : module.text}</small></span><input type="checkbox" data-module="${module.id}" ${module.id === 'today' || state.settings.modules[module.id] !== false ? 'checked' : ''} ${module.id === 'today' ? 'disabled' : ''}><span class="settings-switch" aria-hidden="true"></span></label>`).join('')}</div></article>
    <div class="settings-grid"><article class="card settings-backup"><div class="sec-card-heading"><h2>Резервная копия</h2>${icon('download')}</div><p class="sec-muted">Экспорт включает все записи и локальные изображения. Импорт принимает файл профиля ARC и проверяет его до замены данных.</p><div class="settings-backup-actions">${button('Экспорт JSON', { action: 'export' }, 'download')}${button('Импорт JSON', { action: 'import' }, 'upload', 'ghost')}</div></article>
    <article class="card settings-integrations"><h2>Подключения</h2><div><span>Облачная синхронизация</span><span class="badge">Не подключено</span></div><div><span>Telegram</span><span class="badge">Не подключено</span></div><div><span>Аккаунт myarc.ru</span><span class="badge">Не подключено</span></div><p class="sec-muted sec-small">Этот самостоятельный сайт работает локально и не подключён к сервисам оригинального ARC.</p></article></div>
    <article class="card settings-profile-actions"><div><h2>${state.demo ? 'Начать свой профиль' : 'Профили'}</h2><p class="sec-muted sec-small">Демо содержит только синтетические записи. Перед заменой своего профиля сохраните резервную копию.</p></div><div class="sec-actions">${button('Новый личный профиль', { action: 'new-profile' }, 'plus', 'ghost')}${button('Открыть демо', { action: 'demo' }, '', 'ghost')}</div></article>
  </section>`;
}

export function renderSecondary(state, ui) {
  switch (ui.route) {
    case 'goals': return renderGoals(state, ui);
    case 'workouts': return renderWorkouts(state, ui);
    case 'food': return renderFood(state, ui);
    case 'money': return renderMoney(state, ui);
    case 'journal': return renderJournal(state, ui);
    case 'vision': return renderVision(state, ui);
    case 'settings': return renderSettings(state, ui);
    default: return renderMore(state, ui);
  }
}
