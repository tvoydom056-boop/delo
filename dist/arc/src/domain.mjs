const MODULES = ['today', 'plan', 'trackers', 'goals', 'workouts', 'food', 'money', 'journal', 'vision', 'reviews', 'analytics'];
const STATUSES = ['full', 'minimum', 'skipped'];
const DAY_MS = 86400000;
const own = (value, key) => Object.hasOwn(value, key);
const copy = value => structuredClone(value);
const fail = message => { throw new Error(`Некорректные данные: ${message}`); };
const round = value => Math.round((value + Number.EPSILON) * 10) / 10;
const percent = (part, total) => total ? round(part / total * 100) : null;

function object(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) fail(`${label}: ожидается объект`);
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || ['__proto__', 'prototype', 'constructor'].includes(key) || !Object.getOwnPropertyDescriptor(value, key)?.enumerable || !own(Object.getOwnPropertyDescriptor(value, key), 'value')) fail(`${label}: недопустимое поле`);
  }
  return value;
}

function fields(value, allowed, label, required = allowed) {
  object(value, label);
  for (const key of Object.keys(value)) if (!allowed.includes(key)) fail(`${label}: неизвестное поле ${key}`);
  for (const key of required) if (!own(value, key)) fail(`${label}: отсутствует ${key}`);
}

function text(value, label, max = 500, empty = true) {
  if (typeof value !== 'string' || value.length > max || (!empty && !value.trim())) fail(`${label}: ожидается ${empty ? '' : 'непустая '}строка до ${max} символов`);
}

function numeric(value, label, min = 0, max = 100000, integer = false) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || (integer && !Number.isSafeInteger(value))) fail(`${label}: недопустимое число`);
}

function bool(value, label) { if (typeof value !== 'boolean') fail(`${label}: ожидается да/нет`); }
function choice(value, options, label) { if (!options.includes(value)) fail(`${label}: недопустимое значение`); }
function list(value, label, max = 10000) { if (!Array.isArray(value) || value.length > max || Object.keys(value).length !== value.length) fail(`${label}: недопустимый список`); }
function id(value, label) { text(value, label, 100, false); if (['__proto__', 'prototype', 'constructor'].includes(value)) fail(`${label}: недопустимый id`); }
function nullableId(value, label) { if (value !== null) id(value, label); }
function optionalNumber(value, label, min, max) { if (value !== null) numeric(value, label, min, max); }

function dayMs(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) fail('дата должна иметь вид ГГГГ-ММ-ДД');
  const date = new Date(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day || day < '0001-01-01') fail(`несуществующая дата ${day}`);
  return date.getTime();
}

function validDay(day, label, nullable = false) { if (nullable && day === null) return; try { dayMs(day); } catch { fail(`${label}: несуществующая дата`); } }
function validMonth(month) { if (typeof month !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < '0001-01') fail('месяц должен иметь вид ГГГГ-ММ'); }
function notFuture(day, today, label) { validDay(day, label); if (day > today) fail(`${label}: нельзя записать результат в будущем`); }
function time(value, label) { if (typeof value !== 'string' || (value !== '' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value))) fail(`${label}: время должно иметь вид ЧЧ:ММ`); }
function reference(value, records, label, nullable = true) { if (nullable && value === null) return; id(value, label); if (!records.some(item => item.id === value)) fail(`${label}: запись не найдена`); }

export function todayKey(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(value.getTime())) fail('неверная текущая дата');
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(value);
  return ['year', 'month', 'day'].map(name => parts.find(part => part.type === name).value.padStart(name === 'year' ? 4 : 2, '0')).join('-');
}

export function addDays(day, n) {
  numeric(n, 'сдвиг дней', -3000000, 3000000, true);
  const date = new Date(dayMs(day) + n * DAY_MS);
  const result = date.toISOString().slice(0, 10);
  validDay(result, 'результат сдвига');
  return result;
}

export function weekStart(day) { return addDays(day, -((new Date(dayMs(day)).getUTCDay() + 6) % 7)); }
export function weekDays(day) { const start = weekStart(day); return Array.from({ length: 7 }, (_, index) => addDays(start, index)); }
export function monthKey(day) { validDay(day, 'дата'); return day.slice(0, 7); }
export function shiftMonth(month, n) {
  validMonth(month); numeric(n, 'сдвиг месяца', -100000, 100000, true);
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 + n;
  const year = Math.floor(index / 12);
  if (year < 1 || year > 9999) fail('месяц выходит за календарь');
  return `${String(year).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`;
}
export function daysInMonth(month) {
  validMonth(month);
  const year = Number(month.slice(0, 4));
  const value = Number(month.slice(5));
  return [31, (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][value - 1];
}

function emptyDay() { return { mainTaskId: null, mainTaskSnapshot: null, energy: 'normal', taskResults: {}, habitResults: {}, sleepHours: null, weightKg: null, waterMl: 0, mood: null }; }

export function createState(today = todayKey()) {
  validDay(today, 'сегодня');
  return { version: 1, revision: 0, onboarded: false, demo: false, settings: { name: '', modules: Object.fromEntries(MODULES.map(name => [name, true])), nutritionGoals: { calories: 2200, protein: 120, fat: 70, carbs: 270, waterMl: 2000 } }, tasks: [], habits: [], goals: [], campaigns: [], days: {}, workouts: [], food: [], finance: [], budgets: {}, journal: [], vision: [], reviews: {}, weekFocus: {} };
}

function validateSettings(settings) {
  fields(settings, ['name', 'modules', 'nutritionGoals'], 'настройки'); text(settings.name, 'имя', 100);
  fields(settings.modules, MODULES, 'модули'); MODULES.forEach(name => bool(settings.modules[name], `модуль ${name}`));
  fields(settings.nutritionGoals, ['calories', 'protein', 'fat', 'carbs', 'waterMl'], 'цели питания');
  for (const key of ['calories', 'protein', 'fat', 'carbs', 'waterMl']) numeric(settings.nutritionGoals[key], `цель ${key}`, ['calories', 'waterMl'].includes(key) ? 1 : 0, 100000);
}

function validateTask(task, state, today) {
  fields(task, ['id', 'title', 'minimum', 'day', 'time', 'priority', 'notes', 'goalId', 'stepId', 'createdDay', 'archivedDay'], 'задача');
  id(task.id, 'задача.id'); text(task.title, 'название задачи', 300, false); text(task.minimum, 'минимум задачи', 500); validDay(task.day, 'дата задачи', true); time(task.time, 'время задачи'); choice(task.priority, ['normal', 'high'], 'приоритет'); text(task.notes, 'заметка задачи', 20000);
  notFuture(task.createdDay, today, 'дата создания задачи'); validDay(task.archivedDay, 'дата архива задачи', true);
  if (task.day && task.day < task.createdDay) fail('дата задачи раньше её создания');
  if (task.archivedDay && (task.archivedDay < task.createdDay || task.archivedDay > today)) fail('неверная дата архива задачи');
  reference(task.goalId, state.goals, 'цель задачи'); nullableId(task.stepId, 'шаг задачи');
  if (task.stepId && (!task.goalId || !state.goals.find(goal => goal.id === task.goalId)?.steps.some(step => step.id === task.stepId))) fail('шаг задачи не принадлежит её цели');
}

function validateHabit(habit, today) {
  fields(habit, ['id', 'title', 'minimum', 'weekdays', 'time', 'pinned', 'createdDay', 'archivedDay'], 'привычка');
  id(habit.id, 'привычка.id'); text(habit.title, 'название привычки', 300, false); text(habit.minimum, 'минимум привычки', 500); time(habit.time, 'время привычки'); bool(habit.pinned, 'закрепление привычки');
  list(habit.weekdays, 'дни привычки', 7); if (!habit.weekdays.length || new Set(habit.weekdays).size !== habit.weekdays.length) fail('выберите неповторяющиеся дни привычки'); habit.weekdays.forEach(day => numeric(day, 'день недели', 1, 7, true));
  notFuture(habit.createdDay, today, 'дата создания привычки'); validDay(habit.archivedDay, 'дата архива привычки', true);
  if (habit.archivedDay && (habit.archivedDay < habit.createdDay || habit.archivedDay > today)) fail('неверная дата архива привычки');
}

function validateImage(image) {
  if (image === null) return;
  if (typeof image !== 'string' || image.length > 2100000) fail('изображение больше 1,5 МБ');
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(image);
  if (!match || match[2].length % 4 !== 0) fail('изображение: разрешены только PNG, JPEG и WebP в base64');
  let bytes;
  try { bytes = Uint8Array.from(atob(match[2]), char => char.charCodeAt(0)); } catch { fail('повреждённое изображение'); }
  if (!bytes.length || bytes.length > 1572864) fail('изображение должно быть не больше 1,5 МБ');
  const is = (offset, values) => values.every((value, index) => bytes[offset + index] === value);
  const png = bytes.length >= 45 && is(0, [137, 80, 78, 71, 13, 10, 26, 10]) && is(12, [73, 72, 68, 82]) && is(bytes.length - 8, [73, 69, 78, 68, 174, 66, 96, 130]);
  const jpeg = bytes.length >= 4 && is(0, [255, 216, 255]) && is(bytes.length - 2, [255, 217]);
  const declared = bytes.length >= 12 ? new DataView(bytes.buffer).getUint32(4, true) : 0;
  const webp = bytes.length >= 20 && is(0, [82, 73, 70, 70]) && is(8, [87, 69, 66, 80]) && declared + 8 === bytes.length;
  if (!({ png, jpeg, webp })[match[1]]) fail('сигнатура изображения не соответствует PNG/JPEG/WebP');
}

function validateProfile(state, today) {
  validDay(today, 'сегодня');
  fields(state, ['version', 'revision', 'onboarded', 'demo', 'settings', 'tasks', 'habits', 'goals', 'campaigns', 'days', 'workouts', 'food', 'finance', 'budgets', 'journal', 'vision', 'reviews', 'weekFocus'], 'профиль');
  if (state.version !== 1) fail('версия профиля не поддерживается'); numeric(state.revision, 'ревизия', 0, Number.MAX_SAFE_INTEGER, true); bool(state.onboarded, 'настройка профиля'); bool(state.demo, 'демо'); validateSettings(state.settings);
  const ids = new Set();
  for (const name of ['tasks', 'habits', 'goals', 'campaigns', 'workouts', 'food', 'finance', 'journal', 'vision']) {
    list(state[name], name);
    for (const item of state[name]) { object(item, name); id(item.id, `${name}.id`); if (ids.has(item.id)) fail(`повторяющийся id ${item.id}`); ids.add(item.id); }
  }
  for (const goal of state.goals) {
    fields(goal, ['id', 'title', 'reason', 'targetDay', 'steps', 'archived'], 'цель'); text(goal.title, 'название цели', 300, false); text(goal.reason, 'смысл цели', 10000); validDay(goal.targetDay, 'срок цели', true); bool(goal.archived, 'архив цели'); list(goal.steps, 'шаги цели', 1000);
    for (const step of goal.steps) { fields(step, ['id', 'title', 'done'], 'шаг'); id(step.id, 'шаг.id'); if (ids.has(step.id)) fail(`повторяющийся id ${step.id}`); ids.add(step.id); text(step.title, 'название шага', 300, false); bool(step.done, 'завершение шага'); }
  }
  state.tasks.forEach(task => validateTask(task, state, today)); state.habits.forEach(habit => validateHabit(habit, today));
  const intervals = [];
  for (const campaign of state.campaigns) {
    fields(campaign, ['id', 'title', 'goalId', 'startDay', 'finishedDay'], 'программа'); text(campaign.title, 'название программы', 300, false); reference(campaign.goalId, state.goals, 'цель программы'); notFuture(campaign.startDay, today, 'начало программы'); validDay(campaign.finishedDay, 'конец программы', true);
    if (campaign.finishedDay && (campaign.finishedDay < campaign.startDay || campaign.finishedDay > today || campaign.finishedDay > addDays(campaign.startDay, 89))) fail('неверный конец программы');
    const end = campaign.finishedDay || addDays(campaign.startDay, 89);
    const overlaps = intervals.some(([other, finish]) => campaign.startDay <= finish && end >= other.startDay && other.finishedDay !== campaign.startDay && campaign.finishedDay !== other.startDay);
    if (overlaps) fail('90-дневные программы пересекаются'); intervals.push([campaign, end]);
  }
  object(state.days, 'дни'); if (Object.keys(state.days).length > 36600) fail('слишком много дней');
  const fullTasks = new Set();
  for (const [day, data] of Object.entries(state.days)) {
    validDay(day, 'день'); fields(data, Object.keys(emptyDay()), 'запись дня'); reference(data.mainTaskId, state.tasks, 'главное дело');
    if (data.mainTaskSnapshot !== null) { validateTask(data.mainTaskSnapshot, state, today); if (data.mainTaskSnapshot.id !== data.mainTaskId || data.mainTaskSnapshot.createdDay > day) fail('главное дело не соответствует снимку'); }
    if ((data.mainTaskId === null) !== (data.mainTaskSnapshot === null)) fail('у главного дела должен быть исторический снимок');
    choice(data.energy, ['normal', 'low'], 'энергия'); optionalNumber(data.sleepHours, 'сон', 0, 24); optionalNumber(data.weightKg, 'вес', 0.1, 1000); numeric(data.waterMl, 'вода', 0, 30000, true); if (data.mood !== null) numeric(data.mood, 'настроение', 1, 5, true);
    for (const [kind, records] of [['task', state.tasks], ['habit', state.habits]]) {
      object(data[`${kind}Results`], `${kind}: результаты`);
      for (const [key, result] of Object.entries(data[`${kind}Results`])) {
        reference(key, records, `${kind}: результат`, false); fields(result, ['status', 'title', 'minutes', 'note', 'goalId'], 'результат', ['status', 'title']); choice(result.status, STATUSES, 'статус'); text(result.title, 'название результата', 300, false);
        const entity = records.find(item => item.id === key); if (day < entity.createdDay) fail('результат раньше создания записи');
        if (entity.archivedDay && day > entity.archivedDay) fail('результат позже даты архива');
        if (own(result, 'minutes')) numeric(result.minutes, 'минуты', 0, 1440); if (own(result, 'note')) text(result.note, 'заметка результата', 10000); if (own(result, 'goalId')) reference(result.goalId, state.goals, 'цель результата');
        if (kind === 'task' && result.status === 'full') { if (fullTasks.has(key)) fail('задача полностью завершена более одного раза'); fullTasks.add(key); }
      }
    }
    if (day > today && (Object.keys(data.taskResults).length || Object.keys(data.habitResults).length || data.sleepHours !== null || data.weightKg !== null || data.waterMl !== 0 || data.mood !== null)) fail('нельзя импортировать результаты из будущего');
  }
  for (const workout of state.workouts) {
    fields(workout, ['id', 'title', 'day', 'notes', 'exercises'], 'тренировка'); text(workout.title, 'название тренировки', 300, false); notFuture(workout.day, today, 'дата тренировки'); text(workout.notes, 'заметка тренировки', 20000); list(workout.exercises, 'упражнения', 100); if (!workout.exercises.length) fail('добавьте упражнение');
    for (const exercise of workout.exercises) { fields(exercise, ['name', 'sets'], 'упражнение'); text(exercise.name, 'упражнение', 200, false); list(exercise.sets, 'подходы', 100); if (!exercise.sets.length) fail('добавьте подход'); for (const set of exercise.sets) { fields(set, ['weight', 'reps'], 'подход'); numeric(set.weight, 'вес снаряда', 0, 2000); numeric(set.reps, 'повторения', 1, 1000, true); } }
  }
  for (const food of state.food) {
    fields(food, ['id', 'day', 'title', 'meal', 'calories', 'protein', 'fat', 'carbs'], 'еда'); text(food.title, 'название еды', 300, false); notFuture(food.day, today, 'дата еды'); choice(food.meal, ['breakfast', 'lunch', 'dinner', 'snack'], 'приём пищи'); for (const key of ['calories', 'protein', 'fat', 'carbs']) numeric(food[key], `еда: ${key}`, 0, 100000);
  }
  for (const entry of state.finance) {
    fields(entry, ['id', 'day', 'kind', 'category', 'amountCents', 'note'], 'деньги'); notFuture(entry.day, today, 'дата операции'); choice(entry.kind, ['income', 'expense'], 'вид операции'); id(entry.category, 'категория'); text(entry.category, 'категория', 80, false); numeric(entry.amountCents, 'сумма в копейках', 1, Number.MAX_SAFE_INTEGER, true); text(entry.note, 'заметка операции', 10000);
  }
  object(state.budgets, 'лимиты'); for (const [month, categories] of Object.entries(state.budgets)) { validMonth(month); object(categories, 'категории лимитов'); for (const [category, amount] of Object.entries(categories)) { id(category, 'категория лимита'); text(category, 'категория лимита', 80, false); numeric(amount, 'лимит в копейках', 0, Number.MAX_SAFE_INTEGER, true); } }
  for (const entry of state.journal) { fields(entry, ['id', 'day', 'title', 'body', 'mood', 'tags'], 'дневник'); notFuture(entry.day, today, 'дата дневника'); text(entry.title, 'заголовок дневника', 300, false); text(entry.body, 'текст дневника', 100000); if (entry.mood !== null) numeric(entry.mood, 'настроение дневника', 1, 5, true); list(entry.tags, 'теги', 30); entry.tags.forEach(tag => text(tag, 'тег', 80, false)); if (new Set(entry.tags).size !== entry.tags.length) fail('теги повторяются'); }
  for (const entry of state.vision) { fields(entry, ['id', 'title', 'caption', 'category', 'image', 'goalId'], 'вижн-борд'); text(entry.title, 'название карточки', 300, false); text(entry.caption, 'подпись карточки', 10000); text(entry.category, 'категория карточки', 80); reference(entry.goalId, state.goals, 'цель карточки'); validateImage(entry.image); }
  object(state.reviews, 'обзоры'); object(state.weekFocus, 'фокусы недели');
  for (const [key, review] of Object.entries(state.reviews)) {
    fields(review, ['kind', 'period', 'conclusion', 'focus'], 'обзор'); choice(review.kind, ['week', 'month'], 'период обзора');
    if (review.kind === 'week') { validDay(review.period, 'неделя обзора'); if (weekStart(review.period) !== review.period) fail('неделя обзора начинается в понедельник'); if (review.period > today) fail('нельзя подвести будущую неделю'); if (state.weekFocus[addDays(review.period, 7)] !== review.focus) fail('фокус недели не соответствует обзору'); } else { validMonth(review.period); if (review.period > monthKey(today)) fail('нельзя подвести будущий месяц'); }
    if (key !== `${review.kind}:${review.period}`) fail('ключ обзора не соответствует периоду'); text(review.conclusion, 'вывод обзора', 20000); text(review.focus, 'фокус обзора', 1000);
  }
  for (const [day, focus] of Object.entries(state.weekFocus)) { validDay(day, 'неделя фокуса'); if (weekStart(day) !== day) fail('фокус должен относиться к понедельнику'); text(focus, 'фокус недели', 1000); if (state.reviews[`week:${addDays(day, -7)}`]?.focus !== focus) fail('у фокуса нет недельного обзора'); }
  // Integer money must remain exact after aggregation, not only inside each entry.
  for (const month of new Set(state.finance.map(entry => monthKey(entry.day)))) for (const kind of ['income', 'expense']) {
    const total = state.finance.filter(entry => monthKey(entry.day) === month && entry.kind === kind).reduce((sum, entry) => sum + BigInt(entry.amountCents), 0n);
    if (total > BigInt(Number.MAX_SAFE_INTEGER)) fail('месячная сумма денег слишком велика');
  }
  return state;
}

export function validateState(value) { validateProfile(value, todayKey()); return copy(value); }

function updateEntity(state, name, payload, defaults) {
  object(payload, name); id(payload.id, `${name}.id`);
  const index = state[name].findIndex(item => item.id === payload.id);
  const previous = index < 0 ? defaults : state[name][index];
  const entry = { ...previous, ...copy(payload) };
  if (index < 0) state[name].push(entry); else state[name][index] = entry;
  return entry;
}

function findEntity(state, name, key) { const entity = state[name].find(item => item.id === key); if (!entity) fail(`${name}: запись не найдена`); return entity; }
function ensureDay(state, day) { validDay(day, 'день'); return state.days[day] ||= emptyDay(); }
function deleteEntry(state, name, payload) { fields(payload, ['id'], 'удаление'); findEntity(state, name, payload.id); state[name] = state[name].filter(item => item.id !== payload.id); }

export function applyAction(state, action, { today = todayKey() } = {}) {
  validDay(today, 'сегодня'); fields(action, ['type', 'payload'], 'действие'); text(action.type, 'тип действия', 50, false); object(action.payload, 'параметры');
  const next = copy(state);
  const p = copy(action.payload);
  switch (action.type) {
    case 'PROFILE_UPDATE': {
      fields(p, ['name', 'modules', 'nutritionGoals'], 'настройки', []);
      if (own(p, 'modules')) object(p.modules, 'модули'); if (own(p, 'nutritionGoals')) object(p.nutritionGoals, 'цели питания');
      next.settings = { ...next.settings, ...p, modules: { ...next.settings.modules, ...(p.modules || {}) }, nutritionGoals: { ...next.settings.nutritionGoals, ...(p.nutritionGoals || {}) } }; break;
    }
    case 'ONBOARD': {
      fields(p, ['name', 'goalTitle', 'minimum', 'habitTitles', 'modules', 'ids'], 'первый запуск'); text(p.name, 'имя', 100, false); text(p.goalTitle, 'первая цель', 300); text(p.minimum, 'минимум', 500); list(p.habitTitles, 'первые привычки', 20); p.habitTitles.forEach(title => text(title, 'привычка', 300, false)); object(p.ids, 'id первого запуска'); fields(p.ids, ['goalId', 'taskId', 'habitIds'], 'id первого запуска', ['habitIds']); list(p.ids.habitIds, 'id привычек', 20);
      if (p.habitTitles.length !== p.ids.habitIds.length) fail('число id привычек не совпадает');
      object(p.modules, 'модули');
      const personal = createState(today); personal.revision = state.revision; personal.onboarded = true; personal.settings.name = p.name; personal.settings.modules = { ...personal.settings.modules, ...p.modules };
      if (p.goalTitle.trim()) {
        id(p.ids.goalId, 'id цели'); id(p.ids.taskId, 'id задачи');
        personal.goals.push({ id: p.ids.goalId, title: p.goalTitle.trim(), reason: '', targetDay: null, steps: [], archived: false });
        const task = { id: p.ids.taskId, title: p.goalTitle.trim(), minimum: p.minimum, day: today, time: '', priority: 'high', notes: '', goalId: p.ids.goalId, stepId: null, createdDay: today, archivedDay: null };
        personal.tasks.push(task); personal.days[today] = { ...emptyDay(), mainTaskId: task.id, mainTaskSnapshot: copy(task) };
      }
      p.habitTitles.forEach((title, index) => personal.habits.push({ id: p.ids.habitIds[index], title: title.trim(), minimum: '', weekdays: [1, 2, 3, 4, 5, 6, 7], time: '', pinned: true, createdDay: today, archivedDay: null }));
      validateProfile(personal, today); return personal;
    }
    case 'TASK_UPSERT': {
      const existing = next.tasks.find(item => item.id === p.id);
      if (existing && own(p, 'createdDay') && p.createdDay !== existing.createdDay) fail('нельзя менять дату создания задачи');
      const task = updateEntity(next, 'tasks', p, { title: '', minimum: '', day: null, time: '', priority: 'normal', notes: '', goalId: null, stepId: null, createdDay: p.day && p.day < today ? p.day : today, archivedDay: null });
      for (const [day, data] of Object.entries(next.days)) if (day >= today && data.mainTaskId === task.id && !data.taskResults[task.id]) data.mainTaskSnapshot = copy(task);
      break;
    }
    case 'TASK_DELETE': { fields(p, ['id'], 'архив задачи'); findEntity(next, 'tasks', p.id).archivedDay ||= today; break; }
    case 'TASK_RESULT':
    case 'HABIT_RESULT': {
      fields(p, ['id', 'day', 'status', 'minutes', 'note'], 'отметка', ['id', 'day', 'status']); notFuture(p.day, today, 'дата отметки'); choice(p.status, ['unknown', ...STATUSES], 'статус отметки');
      const task = action.type === 'TASK_RESULT'; const entity = findEntity(next, task ? 'tasks' : 'habits', p.id); const data = ensureDay(next, p.day); const records = data[task ? 'taskResults' : 'habitResults'];
      if (p.day < entity.createdDay) fail('нельзя отметить запись до её создания');
      if (p.status === 'unknown') { delete records[p.id]; break; }
      if (entity.archivedDay && p.day >= entity.archivedDay && !records[p.id]) fail('запись уже в архиве');
      if (!task && !entity.weekdays.includes((new Date(dayMs(p.day)).getUTCDay() + 6) % 7 + 1) && !records[p.id]) fail('привычка не запланирована на этот день');
      if (task && p.status === 'full' && Object.entries(next.days).some(([day, value]) => day !== p.day && value.taskResults[p.id]?.status === 'full')) fail('задача уже полностью завершена в другой день');
      const previous = records[p.id];
      records[p.id] = { status: p.status, title: previous?.title || entity.title, ...(task ? { goalId: previous && own(previous, 'goalId') ? previous.goalId : entity.goalId } : {}), ...(own(p, 'minutes') ? { minutes: p.minutes } : {}), ...(own(p, 'note') ? { note: p.note } : {}) }; break;
    }
    case 'DAY_MAIN': {
      fields(p, ['day', 'taskId'], 'главное дело'); const data = ensureDay(next, p.day);
      if (p.taskId === null) { data.mainTaskId = null; data.mainTaskSnapshot = null; break; }
      const task = findEntity(next, 'tasks', p.taskId); if (task.createdDay > p.day || (task.archivedDay && task.archivedDay <= p.day && !data.taskResults[task.id])) fail('задача недоступна на выбранную дату');
      if (p.day > today && isTaskDone(next, task.id)) fail('выполненное дело нельзя выбрать главным на будущую дату');
      data.mainTaskId = task.id; data.mainTaskSnapshot = copy(task); break;
    }
    case 'DAY_UPDATE': {
      fields(p, ['day', 'energy', 'waterMl', 'mood'], 'день', ['day']); if (own(p, 'waterMl') || own(p, 'mood')) notFuture(p.day, today, 'запись дня'); const data = ensureDay(next, p.day); for (const key of ['energy', 'waterMl', 'mood']) if (own(p, key)) data[key] = p[key]; break;
    }
    case 'HABIT_UPSERT': {
      const existing = next.habits.find(item => item.id === p.id); if (existing && own(p, 'createdDay') && p.createdDay !== existing.createdDay) fail('нельзя менять дату создания привычки');
      updateEntity(next, 'habits', p, { title: '', minimum: '', weekdays: [1, 2, 3, 4, 5, 6, 7], time: '', pinned: true, createdDay: today, archivedDay: null }); break;
    }
    case 'HABIT_ARCHIVE': { fields(p, ['id'], 'архив привычки'); findEntity(next, 'habits', p.id).archivedDay ||= today; break; }
    case 'BODY_LOG': { fields(p, ['day', 'sleepHours', 'weightKg'], 'сон и вес', ['day']); notFuture(p.day, today, 'дата измерения'); const data = ensureDay(next, p.day); for (const key of ['sleepHours', 'weightKg']) if (own(p, key)) data[key] = p[key]; break; }
    case 'GOAL_UPSERT': {
      const previous = next.goals.find(item => item.id === p.id);
      if (previous && own(p, 'steps')) {
        list(p.steps, 'шаги цели', 1000);
        for (const task of next.tasks.filter(item => item.goalId === p.id && item.stepId)) if (!p.steps.some(step => step?.id === task.stepId)) task.stepId = null;
        for (const data of Object.values(next.days)) if (data.mainTaskSnapshot?.goalId === p.id && data.mainTaskSnapshot.stepId && !p.steps.some(step => step?.id === data.mainTaskSnapshot.stepId)) data.mainTaskSnapshot.stepId = null;
      }
      updateEntity(next, 'goals', p, { title: '', reason: '', targetDay: null, steps: [], archived: false }); break;
    }
    case 'GOAL_STEP': { fields(p, ['goalId', 'stepId', 'done'], 'шаг цели'); const goal = findEntity(next, 'goals', p.goalId); const step = goal.steps.find(item => item.id === p.stepId); if (!step) fail('шаг цели не найден'); step.done = p.done; break; }
    case 'GOAL_DELETE': { fields(p, ['id'], 'архив цели'); findEntity(next, 'goals', p.id).archived = true; break; }
    case 'CAMPAIGN_START': if (next.campaigns.some(item => item.id === p.id)) fail('программа с таким id уже существует'); updateEntity(next, 'campaigns', p, { title: '90 дней', goalId: null, startDay: today, finishedDay: null }); break;
    case 'CAMPAIGN_FINISH': { fields(p, ['id'], 'завершение программы'); const campaign = findEntity(next, 'campaigns', p.id); campaign.finishedDay ||= today < addDays(campaign.startDay, 89) ? today : addDays(campaign.startDay, 89); break; }
    case 'WORKOUT_UPSERT': updateEntity(next, 'workouts', p, { title: '', day: today, notes: '', exercises: [] }); break;
    case 'WORKOUT_DELETE': deleteEntry(next, 'workouts', p); break;
    case 'FOOD_UPSERT': updateEntity(next, 'food', p, { day: today, title: '', meal: 'breakfast', calories: 0, protein: 0, fat: 0, carbs: 0 }); break;
    case 'FOOD_DELETE': deleteEntry(next, 'food', p); break;
    case 'FINANCE_UPSERT': updateEntity(next, 'finance', p, { day: today, kind: 'expense', category: '', amountCents: 0, note: '' }); break;
    case 'FINANCE_DELETE': deleteEntry(next, 'finance', p); break;
    case 'BUDGET_SET': { fields(p, ['month', 'category', 'amountCents'], 'лимит'); validMonth(p.month); id(p.category, 'категория'); (next.budgets[p.month] ||= {})[p.category] = p.amountCents; break; }
    case 'JOURNAL_UPSERT': updateEntity(next, 'journal', p, { day: today, title: '', body: '', mood: null, tags: [] }); break;
    case 'JOURNAL_DELETE': deleteEntry(next, 'journal', p); break;
    case 'VISION_UPSERT': updateEntity(next, 'vision', p, { title: '', caption: '', category: '', image: null, goalId: null }); break;
    case 'VISION_DELETE': deleteEntry(next, 'vision', p); break;
    case 'REVIEW_SAVE': { fields(p, ['kind', 'period', 'conclusion', 'focus'], 'обзор'); next.reviews[`${p.kind}:${p.period}`] = p; if (p.kind === 'week') next.weekFocus[addDays(p.period, 7)] = p.focus; break; }
    default: fail(`неизвестное действие ${action.type}`);
  }
  validateProfile(next, today);
  return next;
}

// Day is a detached complete day object, including nullable mainTaskSnapshot.
export function dayData(state, day) { validDay(day, 'день'); return copy(state.days[day] || emptyDay()); }
// Task|null, overlaid with the explicit historical main snapshot and result title/goalId.
export function mainTask(state, day) {
  const data = dayData(state, day); if (!data.mainTaskId) return null;
  const task = state.tasks.find(item => item.id === data.mainTaskId); if (!task) return null;
  const result = data.taskResults[task.id];
  if (!result && ((task.archivedDay && task.archivedDay <= day) || Object.entries(state.days).some(([resultDay, value]) => resultDay < day && value.taskResults[task.id]?.status === 'full'))) return null;
  return { ...copy(task), ...data.mainTaskSnapshot, ...(result ? { title: result.title, ...(own(result, 'goalId') ? { goalId: result.goalId } : {}) } : {}) };
}
// Result status is 'unknown'|'full'|'minimum'|'skipped'; absence is never a skipped result.
export function taskResult(state, id, day) { return state.days[day]?.taskResults[id]?.status || 'unknown'; }
export function habitResult(state, id, day) { return state.days[day]?.habitResults[id]?.status || 'unknown'; }
export function isTaskDone(state, id) { return Object.values(state.days).some(data => data.taskResults[id]?.status === 'full'); }
function activeOn(entity, day) { return entity.createdDay <= day && (!entity.archivedDay || entity.archivedDay > day); }
function scheduledOn(habit, day) { return activeOn(habit, day) && habit.weekdays.includes((new Date(dayMs(day)).getUTCDay() + 6) % 7 + 1); }
// Habit[] / Task[]. Recorded historical results remain on their actual dates after edits/archive.
export function scheduledHabits(state, day) {
  validDay(day, 'день'); return state.habits.filter(habit => scheduledOn(habit, day) || state.days[day]?.habitResults[habit.id]).map(habit => ({ ...copy(habit), ...(state.days[day]?.habitResults[habit.id] ? { title: state.days[day].habitResults[habit.id].title } : {}) })).sort((a, b) => a.time.localeCompare(b.time) || a.title.localeCompare(b.title, 'ru'));
}
export function tasksForDay(state, day) {
  validDay(day, 'день'); return state.tasks.filter(task => state.days[day]?.taskResults[task.id] || (task.day === day && activeOn(task, day) && !isTaskDone(state, task.id))).map(task => {
    const result = state.days[day]?.taskResults[task.id]; return { ...copy(task), ...(result ? { day, title: result.title, ...(own(result, 'goalId') ? { goalId: result.goalId } : {}) } : {}) };
  }).sort((a, b) => Number(b.priority === 'high') - Number(a.priority === 'high') || a.time.localeCompare(b.time) || a.title.localeCompare(b.title, 'ru'));
}
// {campaign:Campaign,dayNumber:1..90,phase:1..3,remaining:0..89,percent:0..100}|null.
export function campaignProgress(state, day) {
  validDay(day, 'день');
  const campaign = state.campaigns.filter(item => item.startDay <= day && day <= (item.finishedDay || addDays(item.startDay, 89))).reverse().sort((a, b) => b.startDay.localeCompare(a.startDay) || Number(a.finishedDay !== null) - Number(b.finishedDay !== null))[0];
  if (!campaign) return null;
  const dayNumber = Math.floor((dayMs(day) - dayMs(campaign.startDay)) / DAY_MS) + 1;
  return { campaign: copy(campaign), dayNumber, phase: Math.ceil(dayNumber / 30), remaining: 90 - dayNumber, percent: round(dayNumber / 90 * 100) };
}

function counts(results) {
  const result = { full: 0, minimum: 0, skipped: 0, completed: 0, total: 0, completionRate: null };
  for (const value of results) if (STATUSES.includes(value.status)) result[value.status]++;
  result.completed = result.full + result.minimum; result.total = result.completed + result.skipped; result.completionRate = percent(result.completed, result.total); return result;
}
function combineDays(days) { return counts(days.flatMap(data => [...Object.values(data.taskResults), ...Object.values(data.habitResults)])); }
function workoutVolume(workout) { return round(workout.exercises.reduce((total, exercise) => total + exercise.sets.reduce((sum, set) => sum + set.weight * set.reps, 0), 0)); }
// {start,end,calendarDays,observedDays,full,minimum,skipped,completed,total,completionRate,
// tasks:Counts,habits:Counts,sleep:{count,average},weight:{count,first,last,change},
// workoutCount,workoutVolume,incomeCents,expenseCents,foodDays,journalEntries,
// days:DayStats[]}. Rates are 0..100|null.
export function periodStats(state, start, end) {
  validDay(start, 'начало периода'); validDay(end, 'конец периода'); const calendarDays = Math.floor((dayMs(end) - dayMs(start)) / DAY_MS) + 1; if (calendarDays < 1 || calendarDays > 36600) fail('неверный период');
  const days = Array.from({ length: calendarDays }, (_, index) => {
    const day = addDays(start, index); const data = state.days[day] || emptyDay(); return { day, ...combineDays([data]), sleepHours: data.sleepHours, weightKg: data.weightKg, waterMl: data.waterMl, energy: data.energy };
  });
  const observed = Object.entries(state.days).filter(([day]) => day >= start && day <= end).map(([, data]) => data);
  const sleep = days.filter(day => day.sleepHours !== null).map(day => day.sleepHours); const weight = days.filter(day => day.weightKg !== null).map(day => day.weightKg);
  const workouts = state.workouts.filter(entry => entry.day >= start && entry.day <= end);
  const finance = state.finance.filter(entry => entry.day >= start && entry.day <= end);
  const sumMoney = kind => { const total = finance.filter(entry => entry.kind === kind).reduce((sum, entry) => sum + BigInt(entry.amountCents), 0n); if (total > BigInt(Number.MAX_SAFE_INTEGER)) fail('сумма денег за период слишком велика'); return Number(total); };
  return { start, end, calendarDays, observedDays: days.filter(day => day.total > 0).length, ...combineDays(observed), tasks: counts(observed.flatMap(data => Object.values(data.taskResults))), habits: counts(observed.flatMap(data => Object.values(data.habitResults))), sleep: { count: sleep.length, average: sleep.length ? round(sleep.reduce((sum, value) => sum + value, 0) / sleep.length) : null }, weight: { count: weight.length, first: weight[0] ?? null, last: weight.at(-1) ?? null, change: weight.length > 1 ? round(weight.at(-1) - weight[0]) : null }, workoutCount: workouts.length, workoutVolume: round(workouts.reduce((sum, workout) => sum + workoutVolume(workout), 0)), incomeCents: sumMoney('income'), expenseCents: sumMoney('expense'), foodDays: new Set(state.food.filter(entry => entry.day >= start && entry.day <= end).map(entry => entry.day)).size, journalEntries: state.journal.filter(entry => entry.day >= start && entry.day <= end).length, days };
}

// {month,incomeCents,expenseCents,balanceCents,forecastIncomeCents,forecastExpenseCents,
// forecastBalanceCents,dailyExpenseCents,elapsedDays,daysInMonth,entries:Finance[],categories:[{category,
// expenseCents,budgetCents,remainingCents,percent}]}. Future forecasts and missing budgets are null.
export function financeSummary(state, month, today = todayKey()) {
  validMonth(month); validDay(today, 'сегодня'); const entries = state.finance.filter(entry => monthKey(entry.day) === month).sort((a, b) => b.day.localeCompare(a.day)); const days = daysInMonth(month);
  const incomeCents = entries.filter(entry => entry.kind === 'income').reduce((sum, entry) => sum + entry.amountCents, 0); const expenseCents = entries.filter(entry => entry.kind === 'expense').reduce((sum, entry) => sum + entry.amountCents, 0);
  const elapsedDays = month < monthKey(today) ? days : month === monthKey(today) ? Number(today.slice(8)) : 0;
  const forecast = amount => { const projected = elapsedDays ? Math.round(amount / elapsedDays * days) : null; return Number.isSafeInteger(projected) ? projected : null; };
  const categories = [...new Set([...entries.filter(entry => entry.kind === 'expense').map(entry => entry.category), ...Object.keys(state.budgets[month] || {})])].map(category => {
    const spent = entries.filter(entry => entry.kind === 'expense' && entry.category === category).reduce((sum, entry) => sum + entry.amountCents, 0); const budget = state.budgets[month]?.[category] ?? null;
    return { category, expenseCents: spent, budgetCents: budget, remainingCents: budget === null ? null : budget - spent, percent: budget === null || budget === 0 ? null : percent(spent, budget) };
  }).sort((a, b) => b.expenseCents - a.expenseCents || a.category.localeCompare(b.category, 'ru'));
  const forecastIncomeCents = forecast(incomeCents); const forecastExpenseCents = forecast(expenseCents);
  return { month, incomeCents, expenseCents, balanceCents: incomeCents - expenseCents, forecastIncomeCents, forecastExpenseCents, forecastBalanceCents: forecastIncomeCents !== null && forecastExpenseCents !== null ? forecastIncomeCents - forecastExpenseCents : null, dailyExpenseCents: elapsedDays ? Math.round(expenseCents / elapsedDays) : null, elapsedDays, daysInMonth: days, entries: copy(entries), categories };
}

// {day,calories,protein,fat,carbs,waterMl,goals:{...},percent:{...},entries:Food[]}.
export function nutritionSummary(state, day) {
  validDay(day, 'день'); const entries = state.food.filter(entry => entry.day === day); const totals = { calories: 0, protein: 0, fat: 0, carbs: 0, waterMl: state.days[day]?.waterMl || 0 };
  for (const key of ['calories', 'protein', 'fat', 'carbs']) totals[key] = round(entries.reduce((sum, entry) => sum + entry[key], 0));
  const goals = copy(state.settings.nutritionGoals); return { day, ...totals, goals, percent: Object.fromEntries(Object.keys(totals).map(key => [key, percent(totals[key], goals[key])])), entries: copy(entries) };
}

// {count,totalVolume,weeklyCount,monthlyCount,monthlySets,monthlyVolume,
// records:[{name,maxWeight,maxReps,day,workoutId}],history:[Workout&{volume}]}.
// Weekly means trailing 7 inclusive dates, monthly means trailing 30; count is all history.
export function workoutStats(state, today = todayKey()) {
  validDay(today, 'сегодня'); const history = state.workouts.filter(entry => entry.day <= today).map(entry => ({ ...copy(entry), volume: workoutVolume(entry) })).sort((a, b) => b.day.localeCompare(a.day)); const monthly = history.filter(entry => entry.day >= addDays(today, -29)); const recordMap = new Map();
  for (const workout of history) for (const exercise of workout.exercises) {
    const key = exercise.name.trim().toLocaleLowerCase('ru'); const previous = recordMap.get(key); const best = exercise.sets.reduce((value, set) => set.weight > value.weight || (set.weight === value.weight && set.reps > value.reps) ? set : value, { weight: -1, reps: 0 });
    if (!previous || best.weight > previous.maxWeight || (best.weight === previous.maxWeight && best.reps > previous.maxReps)) recordMap.set(key, { name: exercise.name, maxWeight: best.weight, maxReps: best.reps, day: workout.day, workoutId: workout.id });
  }
  return { count: history.length, totalVolume: round(history.reduce((sum, entry) => sum + entry.volume, 0)), weeklyCount: history.filter(entry => entry.day >= addDays(today, -6)).length, monthlyCount: monthly.length, monthlySets: monthly.reduce((sum, entry) => sum + entry.exercises.reduce((total, exercise) => total + exercise.sets.length, 0), 0), monthlyVolume: round(monthly.reduce((sum, entry) => sum + entry.volume, 0)), records: [...recordMap.values()].sort((a, b) => a.name.localeCompare(b.name, 'ru')), history };
}

// {id,month,full,minimum,skipped,unknown,scheduled,observed,completed,rate,currentStreak,
// bestStreak,days:[{day,status,scheduled}]}. Unknown/future days never lower the observed rate.
export function habitStats(state, id, month) {
  validMonth(month); const habit = state.habits.find(item => item.id === id); if (!habit) fail('привычка не найдена'); const today = todayKey();
  const days = Array.from({ length: daysInMonth(month) }, (_, index) => { const day = `${month}-${String(index + 1).padStart(2, '0')}`; return { day, status: habitResult(state, id, day), scheduled: scheduledOn(habit, day) }; });
  const elapsed = days.filter(item => item.day <= today && (item.scheduled || item.status !== 'unknown')); const values = counts(elapsed.filter(item => item.status !== 'unknown').map(item => ({ status: item.status })));
  let currentStreak = 0; let bestStreak = 0; let streak = 0;
  for (const item of elapsed) { if (['full', 'minimum'].includes(item.status)) streak++; else streak = 0; bestStreak = Math.max(bestStreak, streak); }
  currentStreak = streak;
  return { id, month, full: values.full, minimum: values.minimum, skipped: values.skipped, unknown: elapsed.filter(item => item.status === 'unknown' && item.scheduled).length, scheduled: elapsed.filter(item => item.scheduled).length, observed: values.total, completed: values.completed, rate: values.completionRate, currentStreak, bestStreak, days };
}

// Last 30 dates: {start,end,observationDays,requiredObservations:14,hasEnoughData,full,
// minimum,skipped,completionRate,days:DayStats[],sleepComparison,energyComparison,message}.
// Each comparison needs 14 observed days AND 5 per group. Differences are percentage points.
export function analytics(state, today = todayKey()) {
  const start = addDays(today, -29); const summary = periodStats(state, start, today); const observed = summary.days.filter(day => day.total > 0); const hasEnoughData = observed.length >= 14;
  const rate = days => round(days.reduce((sum, day) => sum + day.completionRate, 0) / days.length);
  const sleepDays = observed.filter(day => day.sleepHours !== null); const high = sleepDays.filter(day => day.sleepHours >= 7); const low = sleepDays.filter(day => day.sleepHours < 7);
  const normal = observed.filter(day => day.energy === 'normal'); const light = observed.filter(day => day.energy === 'low'); const note = 'Наблюдаемое различие в ваших записях. Оно не доказывает причину; дни без отметок не учитываются.';
  const sleepComparison = sleepDays.length >= 14 && high.length >= 5 && low.length >= 5 ? { observations: sleepDays.length, highSleepDays: high.length, lowSleepDays: low.length, highSleepCompletionRate: rate(high), lowSleepCompletionRate: rate(low), difference: round(rate(high) - rate(low)), note } : null;
  const energyComparison = hasEnoughData && normal.length >= 5 && light.length >= 5 ? { normalDays: normal.length, lowDays: light.length, normalCompletionRate: rate(normal), lowCompletionRate: rate(light), difference: round(rate(normal) - rate(light)), note } : null;
  return { start, end: today, observationDays: observed.length, requiredObservations: 14, hasEnoughData, full: summary.full, minimum: summary.minimum, skipped: summary.skipped, completionRate: summary.completionRate, days: summary.days, sleepComparison, energyComparison, message: hasEnoughData ? (sleepComparison || energyComparison ? 'Есть достаточно сопоставимых записей для осторожного сравнения.' : 'Для сравнения нужно не меньше пяти отмеченных дней в каждой группе и 14 сопоставимых дней.') : `Для сравнения нужны 14 дней с отметками. Сейчас: ${observed.length}. Дни без записей не считаются неудачами.` };
}
