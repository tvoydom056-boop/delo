export const STORAGE_KEY = 'lichnoe-delo.progress.v1';
export const CHECK_XP = 100;
export const SKILLS = [
  { id: 'attention', name: 'Внимание', baseXp: 120, art: 1, color: 'teal', practice: 'Глубокая работа', description: 'Замедлиться. Выбрать одну задачу. Дойти до результата.', check: 'Один фрагмент', challenge: 'Выбери небольшой результат и поработай над ним 25 минут. В конце запиши, что получилось и где продолжишь.', criteria: ['Заранее выбрал один конкретный результат', 'Работал над одной задачей без переключений', 'Записал результат и следующий шаг'] },
  { id: 'communication', name: 'Общение', baseXp: 60, art: 2, color: 'rust', practice: 'Объяснить идею', description: 'Найти слова, которые соединяют твою мысль с другим человеком.', check: 'Объясни за три минуты', challenge: 'Объясни одну идею человеку или запиши короткое объяснение. Сделай её понятной без специальной подготовки.', criteria: ['Сформулировал главную мысль одним предложением', 'Привёл понятный пример', 'Проверил понимание вопросом или перечитал объяснение'] },
  { id: 'craft', name: 'Мастерство', baseXp: 140, art: 3, color: 'ochre', practice: 'Маленькая готовая вещь', description: 'Превратить замысел в вещь, которую можно показать.', check: 'Можно показать', challenge: 'Доведи небольшой фрагмент проекта до состояния «можно показать»: экран, текст, макет или другую законченную работу.', criteria: ['Определил критерий готовности до начала', 'Получил результат: файл, страницу или другую работу', 'Назвал одно улучшение на следующий раз'] },
  { id: 'body', name: 'Тело', baseXp: 70, art: 4, color: 'rust', practice: 'Выйти на прогулку', description: 'Вернуться из мыслей в движение и заметить мир вокруг.', check: 'В своём ритме', challenge: 'Выбери прогулку или привычное движение в комфортном для себя темпе. После запиши короткое наблюдение.', criteria: ['Выбрал подходящее для себя действие', 'Выполнил запланированную практику', 'Записал наблюдение о своём состоянии'] },
];

export const PERKS = [
  { id: 'return', name: 'Второе дыхание', title: 'Тот, кто вернулся', symbol: 'sun', description: 'Новый день — ещё одна возможность продолжить. Открывает титул «Тот, кто вернулся».' },
  { id: 'sight', name: 'Ясный взгляд', title: 'Наблюдатель', symbol: 'eye', description: 'Замечать маленькое, из которого складывается большое. Открывает титул «Наблюдатель».' },
  { id: 'voice', name: 'Свой голос', title: 'Собеседник', symbol: 'message', description: 'У твоей мысли есть форма и свой голос. Открывает титул «Собеседник».' },
  { id: 'maker', name: 'Рука мастера', title: 'Ремесленник', symbol: 'tool', description: 'Оставлять после себя что-то сделанное. Открывает титул «Ремесленник».' },
];

const skillIds = new Set(SKILLS.map(skill => skill.id));
const perkIds = new Set(PERKS.map(perk => perk.id));
const allowedXp = [10, 15, 20];

export function dayKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
  const value = type => parts.find(part => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

export function initialState(now = new Date()) {
  return {
    version: 1,
    createdAt: new Date(now).toISOString(),
    tasks: [
      { id: 'project', title: '25 минут над проектом', skillId: 'attention', xp: 20, minutes: 25, custom: false, createdDay: dayKey(now) },
      { id: 'walk', title: 'Прогулка 20 минут', skillId: 'body', xp: 10, minutes: 20, custom: false, createdDay: dayKey(now) },
      { id: 'explain', title: 'Объяснить новую идею', skillId: 'communication', xp: 15, minutes: 10, custom: false, createdDay: dayKey(now) },
    ],
    completions: [],
    checks: {},
    perks: [],
    activeTitle: null,
    goal: 'Закончить личный проект',
  };
}

export function skillXp(state, skillId) {
  return SKILLS.find(skill => skill.id === skillId).baseXp + state.completions.filter(entry => entry.skillId === skillId).reduce((sum, entry) => sum + entry.xp, 0);
}

export function totalXp(state) {
  return SKILLS.reduce((sum, skill) => sum + skillXp(state, skill.id), 0);
}

export function developmentPoints(state) {
  return Object.keys(state.checks).length - state.perks.length;
}

export function tasksForDay(state, now = new Date()) {
  const today = dayKey(now);
  return state.tasks.filter(task => task.createdDay <= today);
}

export function isCompleted(state, taskId, now = new Date()) {
  const today = dayKey(now);
  return state.completions.some(entry => entry.taskId === taskId && entry.day === today);
}

export function checkStatus(state, skillId) {
  if (state.checks[skillId]) return 'passed';
  return skillXp(state, skillId) >= CHECK_XP ? 'available' : 'locked';
}

export function transition(state, action, now = new Date()) {
  const today = dayKey(now);
  const timestamp = new Date(now).toISOString();
  const reject = message => ({ state, ok: false, message });
  const accept = (next, message) => ({ state: next, ok: true, message });
  switch (action.type) {
    case 'complete': {
      if (action.day && action.day !== today) return reject('Наступил новый день. Обнови список перед отметкой задания.');
      const task = tasksForDay(state, now).find(item => item.id === action.taskId);
      if (!task) return reject('Задание не найдено.');
      if (isCompleted(state, task.id, now)) return reject('Опыт за это задание сегодня уже начислен.');
      const entry = { taskId: task.id, day: today, skillId: task.skillId, xp: task.xp, title: task.title, completedAt: timestamp };
      return accept({ ...state, completions: [...state.completions, entry] }, `+${task.xp} XP · ${SKILLS.find(skill => skill.id === task.skillId).name}`);
    }
    case 'undo': {
      if (action.day && action.day !== today) return reject('Отменить отметку можно только в тот же день.');
      const entry = state.completions.find(item => item.taskId === action.taskId && item.day === today);
      if (!entry) return reject('Сегодня это задание ещё не завершено.');
      return accept({ ...state, completions: state.completions.filter(item => item !== entry) }, `Отметка отменена · ${entry.xp} XP возвращены`);
    }
    case 'add-task': {
      const title = typeof action.title === 'string' ? action.title.trim() : '';
      if (title.length < 3 || title.length > 90) return reject('Название задания: от 3 до 90 символов.');
      if (!skillIds.has(action.skillId) || !allowedXp.includes(action.xp) || !Number.isInteger(action.minutes) || action.minutes < 5 || action.minutes > 180) return reject('Проверь навык, время и награду задания.');
      if (typeof action.id !== 'string' || !action.id || action.id.length > 100 || state.tasks.some(task => task.id === action.id)) return reject('Не удалось добавить задание.');
      const task = { id: action.id, title, skillId: action.skillId, xp: action.xp, minutes: action.minutes, custom: true, createdDay: today };
      return accept({ ...state, tasks: [...state.tasks, task] }, 'Задание добавлено в ежедневный список.');
    }
    case 'remove-task': {
      const task = state.tasks.find(item => item.id === action.taskId);
      if (!task?.custom) return reject('Это задание входит в демонстрационный список.');
      if (isCompleted(state, task.id, now)) return reject('Сначала отмени сегодняшнюю отметку.');
      return accept({ ...state, tasks: state.tasks.filter(item => item.id !== task.id) }, 'Задание убрано. Прошлый опыт сохранён.');
    }
    case 'pass-check': {
      if (!skillIds.has(action.skillId)) return reject('Навык не найден.');
      if (checkStatus(state, action.skillId) === 'passed') return reject('Эта самопроверка уже записана.');
      if (checkStatus(state, action.skillId) === 'locked') return reject('Для самопроверки нужно 100 XP практики этого навыка.');
      const note = typeof action.note === 'string' ? action.note.trim() : '';
      if (!Array.isArray(action.criteria) || action.criteria.length !== 3 || !action.criteria.every(value => value === true)) return reject('Отметь все три критерия результата.');
      if (note.length < 20 || note.length > 1000) return reject('Опиши результат: от 20 до 1000 символов.');
      const check = { note, criteria: [true, true, true], passedAt: timestamp, source: 'self-report' };
      return accept({ ...state, checks: { ...state.checks, [action.skillId]: check } }, 'Самопроверка записана · +1 очко развития');
    }
    case 'buy-perk': {
      if (!perkIds.has(action.perkId)) return reject('Перк не найден.');
      if (state.perks.includes(action.perkId)) return reject('Этот перк уже открыт.');
      if (developmentPoints(state) < 1) return reject('Нужно 1 очко развития. Его даёт записанная самопроверка.');
      return accept({ ...state, perks: [...state.perks, action.perkId], activeTitle: state.activeTitle || action.perkId }, 'Перк открыт. Титул доступен в профиле.');
    }
    case 'select-title': {
      if (action.perkId !== null && !state.perks.includes(action.perkId)) return reject('Сначала открой этот перк.');
      return accept({ ...state, activeTitle: action.perkId }, 'Титул обновлён.');
    }
    default:
      return reject('Действие не найдено.');
  }
}

function isDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && isDate(`${value}T12:00:00Z`);
}

export function validState(value) {
  if (!value || typeof value !== 'object' || value.version !== 1 || !isDate(value.createdAt)) return false;
  if (!Array.isArray(value.tasks) || !Array.isArray(value.completions) || !Array.isArray(value.perks) || !value.checks || typeof value.checks !== 'object' || Array.isArray(value.checks)) return false;
  if (typeof value.goal !== 'string' || value.goal.length > 160 || typeof value.activeTitle !== 'string' && value.activeTitle !== null) return false;
  const tasksValid = value.tasks.every(task => task && typeof task.id === 'string' && task.id.length > 0 && task.id.length <= 100 && typeof task.title === 'string' && task.title.trim().length >= 3 && task.title.length <= 90 && skillIds.has(task.skillId) && allowedXp.includes(task.xp) && Number.isInteger(task.minutes) && task.minutes >= 5 && task.minutes <= 180 && typeof task.custom === 'boolean' && isDay(task.createdDay));
  if (!tasksValid || new Set(value.tasks.map(task => task.id)).size !== value.tasks.length) return false;
  const entriesValid = value.completions.every(entry => entry && typeof entry.taskId === 'string' && isDay(entry.day) && skillIds.has(entry.skillId) && allowedXp.includes(entry.xp) && typeof entry.title === 'string' && entry.title.length <= 90 && isDate(entry.completedAt) && dayKey(entry.completedAt) === entry.day);
  if (!entriesValid || new Set(value.completions.map(entry => `${entry.day}:${entry.taskId}`)).size !== value.completions.length) return false;
  const checksValid = Object.entries(value.checks).every(([id, check]) => skillIds.has(id) && check && typeof check.note === 'string' && check.note.trim().length >= 20 && check.note.length <= 1000 && Array.isArray(check.criteria) && check.criteria.length === 3 && check.criteria.every(item => item === true) && isDate(check.passedAt) && check.source === 'self-report');
  if (!checksValid || !value.perks.every(id => perkIds.has(id)) || new Set(value.perks).size !== value.perks.length) return false;
  return developmentPoints(value) >= 0 && (value.activeTitle === null || value.perks.includes(value.activeTitle));
}

export function loadProgress(storage, now = new Date()) {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return { state: initialState(now), persistent: true, error: '' };
    const state = JSON.parse(raw);
    if (!validState(state)) throw new Error('Unsupported saved state');
    return { state, persistent: true, error: '' };
  } catch {
    return { state: initialState(now), persistent: false, error: 'Сохранение недоступно. Сейчас изменения останутся только в открытой вкладке. Прежние данные не изменены.' };
  }
}

export function saveProgress(storage, state) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    return { ok: true, error: '' };
  } catch {
    return { ok: false, error: 'Не удалось сохранить прогресс. Пока не закрывай эту вкладку.' };
  }
}
