import { esc, formatDate, icon } from './ui.mjs';
import { todayKey, weekStart, monthKey } from './domain.mjs';
import { parseQuick } from './quick.mjs';

export const moduleLabels = { today: 'Сегодня', plan: 'План', trackers: 'Трекеры', goals: 'Цели', workouts: 'Тренировки', food: 'Питание', money: 'Деньги', journal: 'Дневник', vision: 'Вижн-борд', reviews: 'Обзоры', analytics: 'Аналитика' };
const mealLabels = { breakfast: 'Завтрак', lunch: 'Обед', dinner: 'Ужин', snack: 'Перекус' };
const field = (name, label, value = '', type = 'text', attrs = '') => `<label class="field"><span>${esc(label)}</span><input name="${name}" type="${type}" value="${esc(value)}" ${attrs}></label>`;
const area = (name, label, value = '', attrs = '') => `<label class="field"><span>${esc(label)}</span><textarea name="${name}" rows="4" ${attrs}>${esc(value)}</textarea></label>`;
const select = (name, label, options, value) => `<label class="field"><span>${esc(label)}</span><select name="${name}">${options.map(([key, text]) => `<option value="${esc(key)}" ${String(value ?? '') === String(key) ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select></label>`;
const dayField = (day, future = false) => field('day', 'Дата', day, 'date', `required ${future ? '' : `max="${todayKey()}"`}`);
const goals = state => [['', 'Без цели'], ...state.goals.filter(x => !x.archived).map(x => [x.id, x.title])];

export function stepOptions(state, goalId, selected = '') {
  return `<option value="">Без шага</option>${(state.goals.find(x => x.id === goalId)?.steps || []).map(x => `<option value="${esc(x.id)}" ${selected === x.id ? 'selected' : ''}>${esc(x.title)}</option>`).join('')}`;
}

export function buildForm(kind, { state, ui, id, day = ui.day, month = ui.month, category = '' }) {
  const record = (key, defaults = {}) => id ? (state[key].find(x => x.id === id) || (() => { throw new Error('Эта запись уже удалена. Закрой форму и обнови страницу.'); })()) : defaults;
  let title = ''; let body = ''; let submitLabel = 'Сохранить';
  if (kind === 'task') {
    const item = record('tasks', { day, priority: 'normal' });
    title = id ? 'Изменить задачу' : 'Новая задача';
    body = field('title', 'Что сделать?', item.title, 'text', 'required maxlength="180" autofocus') + area('minimum', 'Минимум на день без сил', item.minimum, 'maxlength="300" placeholder="Например, открыть документ и написать одну строку"') + `<div class="form-grid">${field('day', 'Дата — можно оставить без даты', item.day, 'date')}${field('time', 'Время — необязательно', item.time, 'time')}</div>` + select('priority', 'Важность', [['normal', 'Обычная'], ['high', 'Важная']], item.priority) + select('goalId', 'Связать с целью', goals(state), item.goalId) + `<label class="field"><span>Шаг цели</span><select name="stepId">${stepOptions(state, item.goalId, item.stepId)}</select></label>` + area('notes', 'Заметка', item.notes, 'maxlength="2000"');
  } else if (kind === 'habit') {
    const item = record('habits', { weekdays: [1, 2, 3, 4, 5, 6, 7], pinned: true });
    title = id ? 'Изменить привычку' : 'Новая привычка';
    body = field('title', 'Привычка и обычный результат', item.title, 'text', 'required maxlength="120" autofocus') + field('minimum', 'Минимальный результат', item.minimum, 'text', 'required maxlength="240" placeholder="Прочитать одну страницу"') + `<fieldset class="field"><legend>Дни повторения</legend><div class="weekday-options">${['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((name, i) => `<label><input type="checkbox" name="weekdays" value="${i + 1}" ${item.weekdays.includes(i + 1) ? 'checked' : ''}><span>${name}</span></label>`).join('')}</div></fieldset>` + field('time', 'Время — необязательно', item.time, 'time') + `<label class="check-field"><input name="pinned" type="checkbox" ${item.pinned ? 'checked' : ''}><span>Показывать на экране «Сегодня»</span></label>`;
  } else if (kind === 'body') {
    const item = state.days[day] || {};
    title = 'Сон и вес';
    body = dayField(day) + `<div class="form-grid">${field('sleepHours', 'Сон, часов', item.sleepHours, 'number', 'min="0" max="24" step="0.1" inputmode="decimal"')}${field('weightKg', 'Вес, кг', item.weightKg, 'number', 'min="1" max="600" step="0.1" inputmode="decimal"')}</div><p class="muted">Заполняй только то, что измерил. Пустое поле не считается нулём.</p>`;
  } else if (kind === 'goal') {
    const item = record('goals', { steps: [] });
    title = id ? 'Изменить цель' : 'Новая цель';
    body = field('title', 'Чего хочешь достичь?', item.title, 'text', 'required maxlength="180" autofocus') + area('reason', 'Зачем тебе это?', item.reason, 'maxlength="2000"') + field('targetDay', 'Срок — необязательно', item.targetDay, 'date') + area('stepsText', 'Шаги — каждый с новой строки', item.steps.map(x => x.title).join('\n'), 'maxlength="4000" placeholder="Выбрать направление\nСделать первый результат\nПоказать его другому человеку"');
  } else if (kind === 'campaign') {
    title = 'Твои следующие 90 дней'; submitLabel = 'Начать программу';
    body = `<p>Начало — ${esc(formatDate(todayKey(), 'long'))}. Три этапа по 30 дней: фундамент, разгон и рывок. Выпадение из ритма не удаляет прогресс.</p>` + field('title', 'Название программы', '', 'text', 'required maxlength="180" placeholder="Вернуться в форму"') + select('goalId', 'Цель программы', goals(state), '');
  } else if (kind === 'workout') {
    const item = record('workouts', { day, exercises: [] });
    title = id ? 'Изменить тренировку' : 'Новая тренировка';
    body = field('title', 'Название', item.title, 'text', 'required maxlength="160" autofocus placeholder="Верх тела"') + dayField(item.day) + area('exercisesText', 'Упражнения и подходы', item.exercises.map(x => `${x.name}; ${x.sets.map(s => `${s.weight}×${s.reps}`).join(', ')}`).join('\n'), 'required rows="6" maxlength="6000" placeholder="Приседания; 40×10, 40×10\nОтжимания; 0×15, 0×12"') + `<p class="field-hint">Одна строка — упражнение; после точки с запятой укажи вес × повторения. Для собственного веса укажи 0.</p>` + area('notes', 'Как прошла тренировка?', item.notes, 'maxlength="2000"');
  } else if (kind === 'food') {
    const item = record('food', { day, meal: 'breakfast' });
    title = id ? 'Изменить приём пищи' : 'Добавить еду';
    body = field('title', 'Что ты ел?', item.title, 'text', 'required maxlength="160" autofocus placeholder="Овсянка с ягодами"') + `<div class="form-grid">${dayField(item.day)}${select('meal', 'Приём пищи', Object.entries(mealLabels), item.meal)}</div><div class="form-grid">${field('calories', 'Калории, ккал', item.calories, 'number', 'required min="0" max="30000" step="0.1"')}${field('protein', 'Белки, г', item.protein ?? 0, 'number', 'required min="0" max="3000" step="0.1"')}${field('fat', 'Жиры, г', item.fat ?? 0, 'number', 'required min="0" max="3000" step="0.1"')}${field('carbs', 'Углеводы, г', item.carbs ?? 0, 'number', 'required min="0" max="3000" step="0.1"')}</div><p class="muted">Значения на всю порцию. Это журнал записей, а не автоматический расчёт состава блюда.</p>`;
  } else if (kind === 'finance') {
    const item = record('finance', { day, kind: 'expense' });
    title = id ? 'Изменить запись' : 'Запись о деньгах';
    body = select('kind', 'Тип записи', [['expense', 'Расход'], ['income', 'Доход']], item.kind) + field('amount', 'Сумма, ₽', item.amountCents == null ? '' : item.amountCents / 100, 'number', 'required min="0.01" max="1000000000" step="0.01" inputmode="decimal" autofocus') + field('category', 'Категория', item.category, 'text', 'required list="finance-categories" maxlength="80" placeholder="Продукты"') + `<datalist id="finance-categories">${[...new Set(['Продукты', 'Кафе', 'Транспорт', 'Дом', 'Здоровье', 'Развлечения', 'Зарплата', 'Другое', ...state.finance.map(x => x.category)])].map(x => `<option value="${esc(x)}"></option>`).join('')}</datalist>` + dayField(item.day) + field('note', 'Комментарий — необязательно', item.note, 'text', 'maxlength="1000"');
  } else if (kind === 'budget') {
    title = 'Лимит категории';
    body = field('month', 'Месяц', month, 'month', 'required') + field('category', 'Категория расходов', category, 'text', 'required maxlength="80" placeholder="Продукты"') + field('amount', 'Лимит на месяц, ₽', state.budgets[month]?.[category] == null ? '' : state.budgets[month][category] / 100, 'number', 'required min="0" max="1000000000" step="0.01"');
  } else if (kind === 'journal') {
    const item = record('journal', { day, tags: [] });
    title = id ? 'Изменить запись' : 'Запись в дневник';
    body = field('title', 'Заголовок', item.title, 'text', 'required maxlength="180" autofocus') + dayField(item.day) + area('body', 'Что хочется запомнить?', item.body, 'required rows="7" maxlength="12000"') + select('mood', 'Настроение — необязательно', [['', 'Не отмечено'], ['1', 'Тяжело'], ['2', 'Не очень'], ['3', 'Ровно'], ['4', 'Хорошо'], ['5', 'Отлично']], item.mood) + field('tags', 'Теги через запятую', item.tags.join(', '), 'text', 'maxlength="500" placeholder="работа, отдых"');
  } else if (kind === 'vision') {
    const item = record('vision');
    title = id ? 'Изменить карточку' : 'Добавить на вижн-борд';
    body = field('title', 'Что тебя вдохновляет?', item.title, 'text', 'required maxlength="160" autofocus') + field('category', 'Сфера', item.category, 'text', 'maxlength="80" placeholder="Путешествия"') + area('caption', 'Что в этом важно для тебя?', item.caption, 'maxlength="2000"') + select('goalId', 'Связать с целью', goals(state), item.goalId) + `<label class="field"><span>Изображение — PNG, JPG или WebP, до 1,5 МБ</span><input name="imageFile" type="file" accept="image/png,image/jpeg,image/webp"></label>${item.image ? `<img class="form-image-preview" src="${esc(item.image)}" alt="Текущее изображение"><label class="check-field"><input name="removeImage" type="checkbox"><span>Убрать изображение</span></label>` : ''}`;
  } else if (kind === 'review') {
    const period = ui.reviewPeriod || (ui.reviewKind === 'month' ? monthKey(day) : weekStart(day));
    const item = state.reviews[`${ui.reviewKind}:${period}`] || {};
    title = ui.reviewKind === 'month' ? 'Итоги месяца' : 'Разбор недели';
    body = `<p class="muted">${esc(ui.reviewKind === 'month' ? formatDate(period, 'month') : `${formatDate(period)} · неделя`)}</p>` + area('conclusion', 'Что помогло и что хочется изменить?', item.conclusion, 'required rows="6" maxlength="6000" autofocus') + (ui.reviewKind === 'week' ? field('focus', 'Один фокус на следующую неделю', item.focus, 'text', 'maxlength="300" placeholder="Открывать проект до соцсетей"') : '');
  } else if (kind === 'profile') {
    title = 'Твой профиль и ориентиры';
    body = field('name', 'Как тебя называть?', state.settings.name, 'text', 'maxlength="80" autofocus') + '<h3>Ориентиры питания</h3><p class="muted">Укажи собственные значения, с которыми хочешь сравнивать записи.</p><div class="form-grid">' + [['calories', 'Калории, ккал'], ['protein', 'Белки, г'], ['fat', 'Жиры, г'], ['carbs', 'Углеводы, г'], ['waterMl', 'Вода, мл']].map(([key, label]) => field(key, label, state.settings.nutritionGoals[key], 'number', 'required min="1" max="30000" step="0.1"')).join('') + '</div>';
  } else if (kind === 'quick') {
    title = 'Быстрая запись'; submitLabel = 'Подтвердить запись';
    body = area('quickText', 'Что записать?', '', 'required autofocus rows="4" maxlength="6000" placeholder="Расход 450 кафе\nили: задача прочитать главу"') + `<div class="quick-examples">Расход 450 кафе · сон 7,5 · вес 72 · вода 1500 · задача прочитать главу</div><div class="quick-preview" id="quick-preview">Здесь появится тип будущей записи.</div><button type="button" class="button secondary" data-action="voice">${icon('mic')}Продиктовать</button><p class="field-hint" id="voice-status">Микрофон включается по нажатию. Доступность распознавания зависит от браузера.</p>`;
  } else if (kind === 'onboard') {
    title = 'Начнём с твоего'; submitLabel = 'Создать мой ARC';
    body = '<p class="muted">Пять коротких вопросов. Всё можно изменить позже.</p>' + field('name', '1. Как тебя называть?', '', 'text', 'required maxlength="80" autofocus') + field('goalTitle', '2. Какой результат сейчас важнее?', '', 'text', 'required maxlength="180" placeholder="Сделать первый рабочий проект"') + field('minimum', '3. Какой маленький шаг сделаешь даже без сил?', '', 'text', 'required maxlength="240" placeholder="Открыть проект и поработать пять минут"') + area('habitTitles', '4. Какие привычки хочешь поддержать?', '', 'rows="3" maxlength="1000" placeholder="Читать\nГулять\nЛожиться вовремя"') + `<fieldset class="field"><legend>5. Какие разделы тебе нужны?</legend><div class="module-options">${Object.entries(moduleLabels).map(([key, label]) => `<label class="check-field"><input type="checkbox" name="modules" value="${key}" checked ${['today', 'plan', 'trackers'].includes(key) ? 'disabled' : ''}><span>${esc(label)}</span></label>`).join('')}</div></fieldset><p class="muted">Все записи останутся в этом браузере. Резервную копию можно скачать в настройках.${state.onboarded ? ' Текущий локальный профиль будет заменён новым пустым профилем.' : ''}</p>${state.onboarded ? '<button type="button" class="button secondary" data-action="export">Сначала скачать текущую копию</button>' : ''}`;
  } else if (kind === 'main') {
    title = 'Главное дело дня';
    const options = [['', 'Пока не выбирать'], ...state.tasks.filter(x => !x.archivedDay).map(x => [x.id, x.title])];
    body = `<p>Одно дело, после которого день уже имеет смысл.</p>` + select('taskId', 'Выбрать дело', options, state.days[day]?.mainTaskId || '') + `<button type="button" class="button secondary" data-action="edit" data-kind="task" data-day="${esc(day)}">${icon('plus')}Создать новую задачу</button>`;
  } else throw new Error('Эта форма недоступна.');
  return { title, body, submitLabel };
}

export function parseExercises(text) {
  return String(text).split('\n').map(x => x.trim()).filter(Boolean).map(line => {
    const split = line.indexOf(';');
    if (split < 1) throw new Error('Укажи упражнение, точку с запятой и подходы: Приседания; 40×10, 40×10.');
    const name = line.slice(0, split).trim();
    const sets = line.slice(split + 1).split(',').map(x => {
      const match = x.trim().match(/^(\d+(?:\.\d+)?)\s*[xх×*]\s*(\d+)$/i);
      if (!match) throw new Error(`Проверь подходы упражнения «${name}»: вес × повторения, десятичный вес через точку.`);
      return { weight: Number(match[1]), reps: Number(match[2]) };
    });
    return { name, sets };
  });
}

export function formAction(kind, data, { state, ui, id, day }) {
  const value = key => String(data.get(key) ?? '').trim();
  const num = key => value(key) === '' ? null : Number(value(key));
  const common = { id, day: value('day') || day };
  if (kind === 'task') return { type: 'TASK_UPSERT', payload: { id, title: value('title'), minimum: value('minimum'), day: value('day') || null, time: value('time'), priority: value('priority'), goalId: value('goalId') || null, stepId: value('stepId') || null, notes: value('notes') } };
  if (kind === 'habit') return { type: 'HABIT_UPSERT', payload: { id, title: value('title'), minimum: value('minimum'), weekdays: data.getAll('weekdays').map(Number), time: value('time'), pinned: data.has('pinned') } };
  if (kind === 'body') return { type: 'BODY_LOG', payload: { day: common.day, sleepHours: num('sleepHours'), weightKg: num('weightKg') } };
  if (kind === 'goal') {
    const old = state.goals.find(x => x.id === id);
    const consumed = new Set();
    const steps = value('stepsText').split('\n').map(x => x.trim()).filter(Boolean).map(title => {
      const previous = old?.steps.find(x => x.title === title && !consumed.has(x.id));
      if (previous) { consumed.add(previous.id); return previous; }
      return { id: crypto.randomUUID(), title, done: false };
    });
    return { type: 'GOAL_UPSERT', payload: { id, title: value('title'), reason: value('reason'), targetDay: value('targetDay') || null, steps } };
  }
  if (kind === 'campaign') return { type: 'CAMPAIGN_START', payload: { id, title: value('title'), goalId: value('goalId') || null, startDay: todayKey() } };
  if (kind === 'workout') return { type: 'WORKOUT_UPSERT', payload: { ...common, title: value('title'), notes: value('notes'), exercises: parseExercises(value('exercisesText')) } };
  if (kind === 'food') return { type: 'FOOD_UPSERT', payload: { ...common, title: value('title'), meal: value('meal'), calories: num('calories'), protein: num('protein'), fat: num('fat'), carbs: num('carbs') } };
  if (kind === 'finance') return { type: 'FINANCE_UPSERT', payload: { ...common, kind: value('kind'), category: value('category'), amountCents: Math.round(num('amount') * 100), note: value('note') } };
  if (kind === 'budget') return { type: 'BUDGET_SET', payload: { month: value('month'), category: value('category'), amountCents: Math.round(num('amount') * 100) } };
  if (kind === 'journal') return { type: 'JOURNAL_UPSERT', payload: { ...common, title: value('title'), body: value('body'), mood: num('mood'), tags: value('tags').split(',').map(x => x.trim()).filter(Boolean) } };
  if (kind === 'vision') return { type: 'VISION_UPSERT', payload: { id, title: value('title'), caption: value('caption'), category: value('category'), goalId: value('goalId') || null, image: data.has('removeImage') ? null : state.vision.find(x => x.id === id)?.image || null } };
  if (kind === 'review') return { type: 'REVIEW_SAVE', payload: { kind: ui.reviewKind, period: ui.reviewPeriod, conclusion: value('conclusion'), focus: value('focus') } };
  if (kind === 'profile') return { type: 'PROFILE_UPDATE', payload: { name: value('name'), nutritionGoals: Object.fromEntries(['calories', 'protein', 'fat', 'carbs', 'waterMl'].map(key => [key, num(key)])) } };
  if (kind === 'main') return { type: 'DAY_MAIN', payload: { day, taskId: value('taskId') || null } };
  if (kind === 'quick') return parseQuick(value('quickText'), { day, id }).action;
  if (kind === 'onboard') {
    const habitTitles = value('habitTitles').split('\n').map(x => x.trim()).filter(Boolean);
    return { type: 'ONBOARD', payload: { name: value('name'), goalTitle: value('goalTitle'), minimum: value('minimum'), habitTitles, modules: Object.fromEntries(Object.keys(moduleLabels).map(key => [key, ['today', 'plan', 'trackers', ...data.getAll('modules')].includes(key)])), ids: { goalId: crypto.randomUUID(), taskId: crypto.randomUUID(), habitIds: habitTitles.map(() => crypto.randomUUID()) } } };
  }
  throw new Error('Неизвестный тип записи.');
}
