import { QUESTIONNAIRE_VERSION, STARTER_IDS, QUESTIONS, QUESTION_BLOCKS, ROUTES } from './profile-catalog.mjs';
export { QUESTIONNAIRE_VERSION, STARTER_IDS, QUESTIONS, QUESTION_BLOCKS, ROUTES };

export const STORAGE_KEY = 'lichnoe-delo.progress.v2';
export const LEGACY_STORAGE_KEY = 'lichnoe-delo.progress.v1';
export const BACKUP_KEY = 'lichnoe-delo.backup.previous.v2';
export const SKILLS = [
  { id: 'attention', name: 'Внимание', baseXp: 120, art: 1, color: 'teal', practice: 'Глубокая работа', description: 'Выбрать одну задачу. Найти опору. Дойти до результата.', check: 'Один фрагмент' },
  { id: 'communication', name: 'Общение', baseXp: 60, art: 2, color: 'rust', practice: 'Объяснить идею', description: 'Найти слова, которые соединяют твою мысль с другим человеком.', check: 'Объясни за три минуты' },
  { id: 'craft', name: 'Мастерство', baseXp: 140, art: 3, color: 'ochre', practice: 'Маленькая готовая вещь', description: 'Превратить замысел в вещь, которую можно показать.', check: 'Можно показать' },
  { id: 'body', name: 'Тело', baseXp: 70, art: 4, color: 'rust', practice: 'Движение и перерывы', description: 'Выбрать доступное движение и заметить, как проходит практика.', check: 'В своём ритме' },
];
const originalPerks = [
  { id: 'return', name: 'Второе дыхание', title: 'Тот, кто вернулся', symbol: 'sun', description: 'Новый день — ещё одна возможность продолжить. Открывает титул «Тот, кто вернулся».' },
  { id: 'sight', name: 'Ясный взгляд', title: 'Наблюдатель', symbol: 'eye', description: 'Замечать маленькое, из которого складывается большое. Открывает титул «Наблюдатель».' },
  { id: 'voice', name: 'Свой голос', title: 'Собеседник', symbol: 'message', description: 'У твоей мысли есть форма и свой голос. Открывает титул «Собеседник».' },
  { id: 'maker', name: 'Рука мастера', title: 'Ремесленник', symbol: 'tool', description: 'Оставлять после себя что-то сделанное. Открывает титул «Ремесленник».' },
];
export const PERKS = [...originalPerks, ...ROUTES.map(route => route.perk)];
const skillIds = new Set(SKILLS.map(item => item.id));
const routeIds = new Set(ROUTES.map(item => item.id));
const questionIds = new Set(QUESTIONS.map(item => item.id));
const perkIds = new Set(PERKS.map(item => item.id));
const originalPerkIds = new Set(originalPerks.map(item => item.id));
const answerStatuses = ['answered', 'skipped', 'unknown', 'untried', 'unavailable'];
const ratings = ['done', 'partial', 'no', 'unknown'];
const helpKinds = ['none', 'references', 'ai', 'person'];
const difficulties = ['intro', 'standard', 'advanced'];
const allowedXp = [10, 15, 20];
const labels = ['Исходная проба', 'Три практики', 'Новая работа', 'Разбор результата'];
const stepIds = ['baseline', 'practice', 'repeat', 'review'];
const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
const isText = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.length <= max;
const isId = value => isText(value, 1, 100);
const isDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const optionalRoute = value => value === null || routeIds.has(value);
const unique = values => new Set(values).size === values.length;
const finiteMinutes = (value, max = 1440) => value === null || Number.isInteger(value) && value >= 0 && value <= max;

export function dayKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
  const value = type => parts.find(part => part.type === type).value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}
function isDay(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && isDate(`${value}T12:00:00Z`) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
}
function shiftDay(day, distance) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + distance);
  return date.toISOString().slice(0, 10);
}
export function timerSegmentSeconds(startedAt, deadline, now = Date.now()) {
  return Math.max(0, (Math.min(now, deadline) - startedAt) / 1000);
}
function clean(value) { return typeof value === 'string' ? value.trim() : ''; }
export function safeUrl(value) {
  if (typeof value !== 'string' || value.length > 2000) return false;
  if (!value) return true;
  try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; }
}
function durationValid(value) {
  return finiteMinutes(value.actualMinutes) && (value.actualMinutes === null ? value.durationSource === null : ['manual', 'timer'].includes(value.durationSource));
}
function emptyBase() { return Object.fromEntries(SKILLS.map(skill => [skill.id, 0])); }

export function initialState(now = new Date()) {
  return {
    version: 2, createdAt: new Date(now).toISOString(),
    tasks: [
      { id: 'project', title: '25 минут над проектом', skillId: 'attention', xp: 20, minutes: 25, custom: false, createdDay: dayKey(now), routeId: null, chapterId: null },
      { id: 'walk', title: 'Прогулка 20 минут', skillId: 'body', xp: 10, minutes: 20, custom: false, createdDay: dayKey(now), routeId: null, chapterId: null },
      { id: 'explain', title: 'Объяснить новую идею', skillId: 'communication', xp: 15, minutes: 10, custom: false, createdDay: dayKey(now), routeId: null, chapterId: null },
    ],
    completions: [], checks: {}, perks: [], activeTitle: null, goal: 'Закончить личный проект', legacyBase: emptyBase(),
    questionnaire: { version: QUESTIONNAIRE_VERSION, answers: {}, lastQuestion: 'Q01', mode: 'starter' },
    profile: null, chapters: [], attempts: [], journal: [],
  };
}
export function earnedXp(state, skillId = null) {
  return state.completions.filter(entry => !skillId || entry.skillId === skillId).reduce((sum, entry) => sum + entry.xp, 0);
}
export function skillXp(state, skillId) { return earnedXp(state, skillId); }
export function totalXp(state) { return earnedXp(state); }
export function demoXp(state) { return Object.values(state.legacyBase).reduce((sum, xp) => sum + xp, 0); }
export function developmentPoints(state) {
  return Object.keys(state.checks).length + new Set(state.chapters.filter(chapter => chapter.review).map(chapter => chapter.routeId)).size - state.perks.length;
}
export function activeChapters(state) { return state.chapters.filter(chapter => !chapter.archivedAt && !chapter.review); }
export function routeChapter(state, routeId) {
  const chapters = state.chapters.filter(chapter => chapter.routeId === routeId && !chapter.archivedAt).sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
  return chapters.findLast(chapter => !chapter.review) || chapters.at(-1) || null;
}
export function tasksForDay(state, now = new Date()) {
  const today = dayKey(now);
  return state.tasks.filter(task => {
    if (task.createdDay > today) return false;
    if (!task.chapterId) return true;
    const chapter = state.chapters.find(item => item.id === task.chapterId);
    if (chapter && (isCompleted(state, task.id, now) || chapter.review?.practiceSnapshots.some(entry => entry.taskId === task.id && entry.day === today))) return true;
    return chapter && !chapter.archivedAt && !chapter.review && state.attempts.some(attempt => attempt.chapterId === chapter.id && attempt.stage === 'baseline');
  });
}
export function isCompleted(state, taskId, now = new Date()) {
  return state.completions.some(entry => entry.taskId === taskId && entry.day === dayKey(now));
}
export function chapterProgress(state, chapterOrId) {
  const chapter = typeof chapterOrId === 'string' ? state.chapters.find(item => item.id === chapterOrId) : chapterOrId;
  if (!chapter) return null;
  const attempts = state.attempts.filter(attempt => attempt.chapterId === chapter.id).sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
  const baseline = attempts.find(attempt => attempt.stage === 'baseline') || null;
  const practices = (chapter.review ? chapter.review.practiceSnapshots.slice() : state.completions.filter(entry => entry.chapterId === chapter.id && baseline && Date.parse(entry.completedAt) >= Date.parse(baseline.recordedAt))).sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));
  const repeat = attempts.find(attempt => attempt.stage === 'repeat' && attempt.criteria.every(value => value === 'done') && practices.filter(entry => Date.parse(entry.completedAt) <= Date.parse(attempt.recordedAt)).length >= 3) || null;
  const done = [!!baseline, practices.length >= 3, !!repeat, !!chapter.review];
  const nextIndex = done.findIndex(value => !value);
  return { baseline, practices, repeat, practiceCount: practices.length, done, completedCount: done.filter(Boolean).length, complete: !!chapter.review,
    nextStep: nextIndex < 0 ? 'complete' : stepIds[nextIndex],
    steps: labels.map((label, index) => ({ id: stepIds[index], label, status: done[index] ? 'done' : index === nextIndex && !chapter.archivedAt ? 'available' : 'locked', description: [
      'Сохрани первую работу и отметь критерии. Это твоя исходная точка.',
      `${Math.min(practices.length, 3)} из 3 связанных практик после исходной пробы.`,
      'Новая задача по сохранённым критериям и в тех же условиях помощи.',
      'Запиши итог и следующий шаг. Первое завершение маршрута даёт одно очко.',
    ][index] })),
  };
}

export function recommendProfile(state) {
  const answers = state.questionnaire.answers;
  const answered = id => answers[id]?.status === 'answered' ? answers[id] : null;
  const reasons = [];
  for (const questionId of ['Q02', 'Q21', 'Q17']) {
    for (const routeId of answered(questionId)?.tags || []) if (!reasons.some(reason => reason.routeId === routeId)) reasons.push({ routeId, questionId });
  }
  const sections = [
    ['context', 'Мои занятия', ['Q01']], ['purpose', 'Цель и смысл', ['Q02', 'Q03', 'Q08']],
    ['experience', 'Заявленный опыт', ['Q09', 'Q10', 'Q11', 'Q12', 'Q13', 'Q14', 'Q15', 'Q16']],
    ['interests', 'Интересы', ['Q17', 'Q18', 'Q19', 'Q20', 'Q21', 'Q22', 'Q23', 'Q24']],
    ['values', 'Что важно', ['Q25', 'Q26', 'Q27', 'Q28', 'Q29', 'Q30', 'Q31', 'Q32']],
    ['work', 'Как мне удобнее действовать', ['Q33', 'Q34', 'Q35', 'Q36', 'Q37', 'Q38', 'Q39', 'Q40']],
    ['communication', 'Общение и поддержка', ['Q41', 'Q42', 'Q43', 'Q44', 'Q45', 'Q46', 'Q47', 'Q48']],
    ['rhythm', 'Ритм и условия', ['Q49', 'Q50', 'Q51', 'Q52', 'Q53', 'Q54', 'Q55', 'Q56']],
    ['game', 'Моя игра', ['Q57', 'Q58', 'Q59', 'Q60', 'Q61', 'Q62', 'Q63', 'Q64']],
  ].map(([key, label, ids]) => ({ key, label, text: ids.map(id => {
    const answer = answers[id];
    if (!answer) return '';
    return answer.status === 'answered' ? answer.text : `${id}: ${{ skipped: 'вопрос пропущен', unknown: 'пока не знаю', untried: 'не пробовал', unavailable: 'не было возможности' }[answer.status]}`;
  }).filter(Boolean).join('\n\n'), ids: ids.filter(id => answers[id]) }));
  const all = Object.values(answers);
  return { goal: answered('Q02')?.text.slice(0, 160) || state.goal, primaryRoute: reasons[0]?.routeId || null, secondaryRoute: reasons[1]?.routeId || null,
    minimumMinutes: answered('Q05')?.minimumMinutes ?? null, weeklyMinutes: answered('Q05')?.comfortableMinutes ?? null, reasons, sections,
    answered: all.filter(answer => answer.status === 'answered').length, processed: all.length,
    starterAnswered: STARTER_IDS.filter(id => answered(id)).length, starterProcessed: STARTER_IDS.filter(id => answers[id]).length };
}

export function transition(state, action, now = new Date()) {
  const today = dayKey(now);
  const timestamp = new Date(now).toISOString();
  const reject = message => ({ state, ok: false, message });
  const accept = (next, message) => ({ state: next, ok: true, message });
  const chapterFor = id => state.chapters.find(item => item.id === id && !item.archivedAt && !item.review);
  switch (action.type) {
    case 'complete': {
      if (action.day && action.day !== today) return reject('Наступил новый день. Обнови список перед отметкой задания.');
      const task = tasksForDay(state, now).find(item => item.id === action.taskId);
      if (!task) return reject('Задание не найдено или его глава пока недоступна.');
      if (isCompleted(state, task.id, now)) return reject('Опыт за это задание сегодня уже начислен.');
      const linkedNote = state.journal.find(entry => entry.completionKey === `${today}:${task.id}`);
      const hasDuration = Object.hasOwn(action, 'actualMinutes');
      const actualMinutes = hasDuration ? action.actualMinutes ?? null : linkedNote?.actualMinutes ?? null;
      const durationSource = actualMinutes === null ? null : hasDuration ? action.durationSource ?? 'manual' : linkedNote?.durationSource ?? 'manual';
      if (!durationValid({ actualMinutes, durationSource })) return reject('Фактическое время: от 0 до 1440 минут или без отметки.');
      const entry = { taskId: task.id, day: today, skillId: task.skillId, xp: task.xp, title: task.title, completedAt: timestamp, routeId: task.routeId, chapterId: task.chapterId, plannedMinutes: task.minutes, actualMinutes, durationSource };
      const journal = linkedNote && hasDuration ? state.journal.map(note => note === linkedNote ? { ...note, actualMinutes, durationSource, updatedAt: timestamp } : note) : state.journal;
      return accept({ ...state, completions: [...state.completions, entry], journal }, `+${task.xp} XP · ${SKILLS.find(skill => skill.id === task.skillId).name}`);
    }
    case 'undo': {
      if (action.day && action.day !== today) return reject('Отменить отметку можно только в тот же день.');
      const entry = state.completions.find(item => item.taskId === action.taskId && item.day === today);
      if (!entry) return reject('Сегодня это задание ещё не завершено.');
      return accept({ ...state, completions: state.completions.filter(item => item !== entry) }, `Отметка отменена · ${entry.xp} XP возвращены`);
    }
    case 'add-task': {
      const title = clean(action.title);
      if (!isText(title, 3, 90)) return reject('Название задания: от 3 до 90 символов.');
      if (!skillIds.has(action.skillId) || !allowedXp.includes(action.xp) || !Number.isInteger(action.minutes) || action.minutes < 5 || action.minutes > 180) return reject('Проверь навык, время и награду задания.');
      if (!isId(action.id) || state.tasks.some(task => task.id === action.id)) return reject('Не удалось добавить задание.');
      const chapter = action.chapterId ? chapterFor(action.chapterId) : null;
      const routeId = chapter?.routeId || action.routeId || null;
      if (action.chapterId && !chapter || !optionalRoute(routeId) || routeId && ROUTES.find(route => route.id === routeId).skillId !== action.skillId || chapter && action.routeId && chapter.routeId !== action.routeId) return reject('Проверь маршрут и открытую главу задания.');
      const task = { id: action.id, title, skillId: action.skillId, xp: action.xp, minutes: action.minutes, custom: true, createdDay: today, routeId, chapterId: chapter?.id || null };
      return accept({ ...state, tasks: [...state.tasks, task] }, 'Задание добавлено в ежедневный список.');
    }
    case 'remove-task': {
      const task = state.tasks.find(item => item.id === action.taskId);
      if (!task?.custom) return reject('Это задание входит в основной список.');
      if (isCompleted(state, task.id, now)) return reject('Сначала отмени сегодняшнюю отметку.');
      return accept({ ...state, tasks: state.tasks.filter(item => item.id !== task.id) }, 'Задание убрано. Прошлый опыт сохранён.');
    }
    case 'buy-perk': {
      if (!perkIds.has(action.perkId)) return reject('Перк не найден.');
      if (state.perks.includes(action.perkId)) return reject('Этот перк уже открыт.');
      const route = ROUTES.find(item => item.perk.id === action.perkId);
      if (route && !state.chapters.some(chapter => chapter.routeId === route.id && chapter.review)) return reject(`Этот титул открывается после главы «${route.name}».`);
      if (developmentPoints(state) < 1) return reject('Нужно 1 очко развития. Его даёт первое завершение маршрута.');
      return accept({ ...state, perks: [...state.perks, action.perkId], activeTitle: state.activeTitle || action.perkId }, 'Перк открыт. Титул доступен у персонажа.');
    }
    case 'select-title':
      if (action.perkId !== null && !state.perks.includes(action.perkId)) return reject('Сначала открой этот перк.');
      return accept({ ...state, activeTitle: action.perkId }, 'Титул обновлён.');
    case 'save-answer': {
      if (!questionIds.has(action.questionId) || !isObject(action.answer)) return reject('Вопрос не найден.');
      const value = action.answer;
      const answer = { status: value.status || 'answered', text: clean(value.text), tags: value.tags || [], minimumMinutes: value.minimumMinutes ?? null, comfortableMinutes: value.comfortableMinutes ?? null };
      if (!validAnswer(answer) || answer.minimumMinutes !== null && answer.comfortableMinutes !== null && answer.minimumMinutes > answer.comfortableMinutes) return reject('Проверь ответ и бюджет времени: минимум не больше комфортного.');
      if (action.questionId !== 'Q05' && (answer.minimumMinutes !== null || answer.comfortableMinutes !== null)) return reject('Бюджет времени записывается в Q05.');
      if (!['Q02', 'Q17', 'Q21'].includes(action.questionId) && answer.tags.length) return reject('У этого вопроса нет тегов маршрута.');
      if (action.questionId === 'Q02' && answer.tags.length > 1 || action.questionId === 'Q21' && answer.tags.length > 2) return reject('Для цели выбери один маршрут, для проб — до двух.');
      const mode = action.mode ?? state.questionnaire.mode;
      const lastQuestion = action.nextQuestionId ?? action.questionId;
      if (!['starter', 'full'].includes(mode) || !questionIds.has(lastQuestion)) return reject('Вопрос не найден.');
      return accept({ ...state, questionnaire: { ...state.questionnaire, answers: { ...state.questionnaire.answers, [action.questionId]: answer }, mode, lastQuestion } }, 'Ответ сохранён.');
    }
    case 'set-questionnaire-view':
      if (!['starter', 'full'].includes(action.mode) || !questionIds.has(action.questionId)) return reject('Раздел анкеты не найден.');
      return accept({ ...state, questionnaire: { ...state.questionnaire, mode: action.mode, lastQuestion: action.questionId } }, 'Анкета открыта.');
    case 'confirm-profile': {
      const value = action.profile;
      if (!isObject(value)) return reject('Проверь досье персонажа.');
      const profile = { confirmedAt: timestamp, goal: clean(value.goal), primaryRoute: value.primaryRoute || null, secondaryRoute: value.secondaryRoute || null, minimumMinutes: value.minimumMinutes ?? null, weeklyMinutes: value.weeklyMinutes ?? null, gameMode: value.gameMode ?? state.profile?.gameMode ?? 'full' };
      if (!validProfile(profile)) return reject('Цель: 3–160 символов. Маршруты должны различаться; бюджет — от 0 до 10080 минут.');
      return accept({ ...state, profile, goal: profile.goal }, 'Досье подтверждено. Выбери главу на карте развития.');
    }
    case 'start-chapter': {
      const route = ROUTES.find(item => item.id === action.routeId);
      if (!route || !isId(action.id) || action.id.length > 70 || state.chapters.some(item => item.id === action.id)) return reject('Проверь маршрут новой главы.');
      if (activeChapters(state).length >= 2) return reject('Можно вести две главы. Заверши или отложи одну из открытых.');
      if (activeChapters(state).some(item => item.routeId === route.id)) return reject('У этого маршрута уже есть открытая глава.');
      const goal = clean(action.goal || state.goal);
      if (!isText(goal, 3, 160)) return reject('Название цели: от 3 до 160 символов.');
      const chapter = { id: action.id, routeId: route.id, goal, startedAt: timestamp, archivedAt: null, review: null };
      const budget = state.profile?.weeklyMinutes;
      const minutes = budget === null || budget === undefined ? route.minutes : Math.max(5, Math.min(route.minutes, Math.floor(budget / 3)));
      const tasks = route.practiceTasks.map((title, index) => ({ id: `${chapter.id}:practice:${index + 1}`, title: title.slice(0, 90), skillId: route.skillId, xp: minutes < 15 ? 10 : minutes < 25 ? 15 : 20, minutes, custom: true, createdDay: today, routeId: route.id, chapterId: chapter.id }));
      if (tasks.some(task => state.tasks.some(existing => existing.id === task.id))) return reject('Идентификатор главы уже использован.');
      return accept({ ...state, chapters: [...state.chapters, chapter], tasks: [...state.tasks, ...tasks] }, 'Глава открыта. Начни с исходной пробы.');
    }
    case 'archive-chapter': {
      const chapter = chapterFor(action.chapterId);
      if (!chapter) return reject('Открытая глава не найдена.');
      return accept({ ...state, chapters: state.chapters.map(item => item === chapter ? { ...item, archivedAt: timestamp } : item) }, 'Глава отложена. Записи и опыт сохранены.');
    }
    case 'save-attempt': {
      const chapter = chapterFor(action.chapterId);
      if (!chapter || !isId(action.id) || state.attempts.some(item => item.id === action.id) || !['baseline', 'repeat'].includes(action.stage)) return reject('Проверь открытую главу и вид пробы.');
      const route = ROUTES.find(item => item.id === chapter.routeId);
      const progress = chapterProgress(state, chapter);
      const variant = clean(action.variant), note = clean(action.note), url = clean(action.url);
      if (!isText(variant, 10, 1000) || !isText(note, 20, 3000) || !safeUrl(url)) return reject('Опиши задачу (10–1000 символов), результат (20–3000) и корректную ссылку.');
      if (!difficulties.includes(action.difficulty) || !helpKinds.includes(action.help) || !Array.isArray(action.criteria) || action.criteria.length !== route.criteria.length || !action.criteria.every(value => ratings.includes(value))) return reject('Отметь каждый критерий, сложность и использованную помощь.');
      if (action.stage === 'baseline' && progress.baseline) return reject('Исходная проба уже записана. Для других условий начни новую главу.');
      if (action.stage === 'repeat') {
        if (!progress.baseline || progress.practiceCount < 3) return reject('Сначала исходная проба и три связанные практики.');
        if (progress.baseline.variant === variant) return reject('Выбери новую сопоставимую задачу: повтор той же формулировки не подходит.');
        if (progress.baseline.difficulty !== action.difficulty || progress.baseline.help !== action.help) return reject('Условия отличаются от исходной пробы. Для них начни новую главу и серию.');
      }
      const attempt = { id: action.id, chapterId: chapter.id, routeId: route.id, stage: action.stage, protocolVersion: 1, variant, criteria: [...action.criteria], criteriaLabels: [...route.criteria], note, url, difficulty: action.difficulty, help: action.help, recordedAt: timestamp, day: today, source: 'self-report' };
      return accept({ ...state, attempts: [...state.attempts, attempt] }, action.stage === 'baseline' ? 'Исходная точка сохранена. Теперь доступны практики главы.' : 'Новая работа сохранена. Критерии и условия останутся в журнале.');
    }
    case 'finish-chapter': {
      const chapter = chapterFor(action.chapterId);
      if (!chapter) return reject('Эта глава уже завершена или отложена.');
      const progress = chapterProgress(state, chapter);
      if (!progress.done.slice(0, 3).every(Boolean)) return reject('Нужны исходная проба, три практики и новая работа со всеми выполненными критериями.');
      const note = clean(action.note), nextStep = clean(action.nextStep);
      if (!isText(note, 20, 3000) || !isText(nextStep, 3, 500)) return reject('Итог: 20–3000 символов. Следующий шаг: 3–500 символов.');
      const alreadyRewarded = state.chapters.some(item => item.routeId === chapter.routeId && item.review);
      const review = { note, nextStep, completedAt: timestamp, baselineId: progress.baseline.id, repeatId: progress.repeat.id, practiceSnapshots: progress.practices.filter(item => Date.parse(item.completedAt) <= Date.parse(progress.repeat.recordedAt)).slice(0, 3).map(item => ({ ...item })) };
      return accept({ ...state, chapters: state.chapters.map(item => item === chapter ? { ...item, review } : item) }, alreadyRewarded ? 'Новая страница личного дела сохранена. Очко за маршрут уже получено.' : 'Глава завершена · +1 очко развития');
    }
    case 'save-journal': {
      if (!isId(action.id)) return reject('Не удалось записать наблюдение.');
      const previous = state.journal.find(item => item.id === action.id);
      const entryDay = action.day || today;
      const completionKey = action.completionKey || null;
      if (previous && (previous.completionKey !== completionKey || previous.completionKey && previous.day !== entryDay)) return reject('Связь записи с заданием сохраняется. Для отдельного наблюдения создай новую запись.');
      const completion = completionKey ? state.completions.find(item => `${item.day}:${item.taskId}` === completionKey) : null;
      if (!isDay(entryDay) || entryDay > today || completionKey && !completion && previous?.completionKey !== completionKey) return reject('Проверь дату и связанную отметку задания.');
      if (completion && completion.day !== entryDay || completionKey && state.journal.some(item => item.id !== action.id && item.completionKey === completionKey)) return reject('У этой отметки уже есть запись или выбрана другая дата.');
      const actualMinutes = action.actualMinutes ?? null;
      const entry = { id: action.id, day: entryDay, routeId: action.routeId || completion?.routeId || null, completionKey, note: clean(action.note), url: clean(action.url), actualMinutes,
        durationSource: actualMinutes === null ? null : action.durationSource ?? 'manual', help: action.help || 'unknown', difficulty: action.difficulty || 'unknown', obstacle: clean(action.obstacle), nextStep: clean(action.nextStep), ifThen: clean(action.ifThen), createdAt: previous?.createdAt || timestamp, updatedAt: timestamp };
      if (!validJournal(entry) || completion && entry.routeId !== completion.routeId) return reject('Проверь запись, ссылку, направление и фактические минуты.');
      const journal = previous ? state.journal.map(item => item === previous ? entry : item) : [...state.journal, entry];
      const completions = completion ? state.completions.map(item => item === completion ? { ...item, actualMinutes: entry.actualMinutes, durationSource: entry.durationSource } : item) : state.completions;
      return accept({ ...state, journal, completions }, 'Запись сохранена. XP за неё не начисляется.');
    }
    default: return reject('Действие не найдено.');
  }
}

export function calendarDays(state, { routeId = null, endDay = dayKey(), days = 84 } = {}) {
  return Array.from({ length: days }, (_, index) => {
    const day = shiftDay(endDay, index - days + 1);
    return { day, ...periodStats(state, { routeId, startDay: day, endDay: day }) };
  });
}
export function periodStats(state, { routeId = null, startDay, endDay }) {
  const within = item => item.day >= startDay && item.day <= endDay && (!routeId || item.routeId === routeId);
  const entries = state.completions.filter(within);
  const notes = state.journal.filter(within);
  const standalone = notes.filter(note => !note.completionKey && note.actualMinutes !== null);
  const known = entries.filter(entry => entry.actualMinutes !== null);
  const stageDates = state.chapters.filter(chapter => !routeId || chapter.routeId === routeId).flatMap(chapter => {
    const progress = chapterProgress(state, chapter);
    return [progress.baseline?.day, progress.practiceCount >= 3 ? progress.practices[2]?.day : null, progress.repeat?.day, chapter.review ? dayKey(chapter.review.completedAt) : null].filter(Boolean);
  });
  return { count: entries.length, xp: entries.reduce((sum, entry) => sum + entry.xp, 0), minutes: [...known, ...standalone].reduce((sum, entry) => sum + entry.actualMinutes, 0),
    knownDuration: known.length + standalone.length, totalSessions: entries.length + standalone.length, stageCount: stageDates.filter(day => day >= startDay && day <= endDay).length,
    activeDays: new Set(entries.map(entry => entry.day)).size, journalCount: notes.length };
}
export function weeklyStats(state, { routeId = null, now = new Date() } = {}) {
  const yesterday = shiftDay(dayKey(now), -1);
  const current = { startDay: shiftDay(yesterday, -6), endDay: yesterday };
  const previous = { startDay: shiftDay(yesterday, -13), endDay: shiftDay(yesterday, -7) };
  return { current: { ...current, ...periodStats(state, { routeId, ...current }) }, previous: { ...previous, ...periodStats(state, { routeId, ...previous }) }, ready: dayKey(state.createdAt) <= previous.startDay };
}
export function attemptSeries(state, routeId = null) {
  const groups = new Map();
  for (const attempt of state.attempts.filter(item => !routeId || item.routeId === routeId)) {
    const key = `${attempt.chapterId}:${attempt.routeId}:${attempt.protocolVersion}:${attempt.difficulty}:${attempt.help}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(attempt);
  }
  return [...groups].map(([key, attempts]) => {
    attempts.sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
    const baseline = attempts[0], latest = attempts.at(-1);
    const chapter = state.chapters.find(item => item.id === baseline.chapterId);
    const difficulty = { intro: 'начальная сложность', standard: 'обычная сложность', advanced: 'повышенная сложность' }[baseline.difficulty];
    const help = { none: 'без помощи', references: 'со справочниками', ai: 'с помощью ИИ', person: 'с помощью человека' }[baseline.help];
    return { key, label: `${ROUTES.find(route => route.id === baseline.routeId).name} · ${chapter.goal} · ${difficulty} · ${help}`, criteria: baseline.criteriaLabels, attempts, baseline, latest, comparable: attempts.length > 1 };
  });
}

function validAnswer(value) {
  return isObject(value) && answerStatuses.includes(value.status) && isText(value.text, 0, 4000) && Array.isArray(value.tags) && value.tags.length <= 4 && value.tags.every(id => routeIds.has(id)) && unique(value.tags) && finiteMinutes(value.minimumMinutes, 10080) && finiteMinutes(value.comfortableMinutes, 10080) && (value.minimumMinutes === null || value.comfortableMinutes === null || value.minimumMinutes <= value.comfortableMinutes);
}
function validProfile(value) {
  return isObject(value) && isDate(value.confirmedAt) && isText(value.goal, 3, 160) && optionalRoute(value.primaryRoute) && optionalRoute(value.secondaryRoute) && (!value.secondaryRoute || value.primaryRoute && value.primaryRoute !== value.secondaryRoute) && finiteMinutes(value.minimumMinutes, 10080) && finiteMinutes(value.weeklyMinutes, 10080) && (value.minimumMinutes === null || value.weeklyMinutes === null || value.minimumMinutes <= value.weeklyMinutes) && (value.gameMode === undefined || ['full', 'quiet'].includes(value.gameMode));
}
function validTask(task, legacy = false) {
  return isObject(task) && isId(task.id) && isText(task.title, 3, 90) && skillIds.has(task.skillId) && allowedXp.includes(task.xp) && Number.isInteger(task.minutes) && task.minutes >= 5 && task.minutes <= 180 && typeof task.custom === 'boolean' && isDay(task.createdDay) && (legacy || optionalRoute(task.routeId) && (task.chapterId === null || isId(task.chapterId)) && (!task.routeId || ROUTES.find(route => route.id === task.routeId).skillId === task.skillId));
}
function validCompletion(entry, legacy = false) {
  return isObject(entry) && isId(entry.taskId) && isDay(entry.day) && skillIds.has(entry.skillId) && allowedXp.includes(entry.xp) && isText(entry.title, 0, 90) && isDate(entry.completedAt) && dayKey(entry.completedAt) === entry.day && (legacy || optionalRoute(entry.routeId) && (entry.chapterId === null || isId(entry.chapterId)) && finiteMinutes(entry.plannedMinutes, 180) && durationValid(entry) && (!entry.routeId || ROUTES.find(route => route.id === entry.routeId).skillId === entry.skillId));
}
function validChecks(checks) {
  return isObject(checks) && Object.entries(checks).every(([id, check]) => skillIds.has(id) && isObject(check) && isText(check.note, 20, 1000) && Array.isArray(check.criteria) && check.criteria.length === 3 && check.criteria.every(value => value === true) && isDate(check.passedAt) && check.source === 'self-report');
}
function validJournal(entry) {
  return isObject(entry) && isId(entry.id) && isDay(entry.day) && optionalRoute(entry.routeId) && (entry.completionKey === null || isText(entry.completionKey, 12, 220) && entry.completionKey.startsWith(`${entry.day}:`)) && isText(entry.note, 3, 3000) && safeUrl(entry.url) && durationValid(entry) && ['unknown', ...helpKinds].includes(entry.help) && ['unknown', 'easy', 'normal', 'hard'].includes(entry.difficulty) && isText(entry.obstacle, 0, 1000) && isText(entry.nextStep, 0, 500) && isText(entry.ifThen, 0, 500) && isDate(entry.createdAt) && isDate(entry.updatedAt);
}
export function validLegacyState(value) {
  if (!isObject(value) || value.version !== 1 || !isDate(value.createdAt) || !isText(value.goal, 0, 160) || !Array.isArray(value.tasks) || !value.tasks.every(task => validTask(task, true)) || !unique(value.tasks.map(task => task.id)) || !Array.isArray(value.completions) || !value.completions.every(entry => validCompletion(entry, true)) || !unique(value.completions.map(entry => `${entry.day}:${entry.taskId}`)) || !validChecks(value.checks) || !Array.isArray(value.perks) || !value.perks.every(id => originalPerkIds.has(id)) || !unique(value.perks)) return false;
  return Object.keys(value.checks).length >= value.perks.length && (value.activeTitle === null || value.perks.includes(value.activeTitle));
}
export function migrateLegacy(value) {
  return { ...value, version: 2, legacyBase: Object.fromEntries(SKILLS.map(skill => [skill.id, skill.baseXp])),
    tasks: value.tasks.map(task => ({ ...task, routeId: null, chapterId: null })),
    completions: value.completions.map(entry => ({ ...entry, routeId: null, chapterId: null, plannedMinutes: null, actualMinutes: null, durationSource: null })),
    questionnaire: { version: QUESTIONNAIRE_VERSION, answers: {}, lastQuestion: 'Q01', mode: 'starter' }, profile: null, chapters: [], attempts: [], journal: [] };
}
export function validState(value) {
  if (!isObject(value) || value.version !== 2 || !isDate(value.createdAt) || !isText(value.goal, 0, 160) || !Array.isArray(value.tasks) || !value.tasks.every(task => validTask(task)) || !unique(value.tasks.map(task => task.id)) || !Array.isArray(value.completions) || !value.completions.every(entry => validCompletion(entry)) || !unique(value.completions.map(entry => `${entry.day}:${entry.taskId}`)) || !validChecks(value.checks) || !Array.isArray(value.perks) || !value.perks.every(id => perkIds.has(id)) || !unique(value.perks)) return false;
  if (!isObject(value.legacyBase) || Object.keys(value.legacyBase).length !== SKILLS.length || !SKILLS.every(skill => Number.isInteger(value.legacyBase[skill.id]) && value.legacyBase[skill.id] >= 0) || value.activeTitle !== null && !value.perks.includes(value.activeTitle)) return false;
  const questionnaire = value.questionnaire;
  if (!isObject(questionnaire) || questionnaire.version !== QUESTIONNAIRE_VERSION || !isObject(questionnaire.answers) || !questionIds.has(questionnaire.lastQuestion) || !['starter', 'full'].includes(questionnaire.mode) || !Object.entries(questionnaire.answers).every(([id, answer]) => questionIds.has(id) && validAnswer(answer) && (id === 'Q05' || answer.minimumMinutes === null && answer.comfortableMinutes === null) && (['Q02', 'Q17', 'Q21'].includes(id) || answer.tags.length === 0) && (id !== 'Q02' || answer.tags.length <= 1) && (id !== 'Q21' || answer.tags.length <= 2))) return false;
  if (value.profile !== null && !validProfile(value.profile) || !Array.isArray(value.chapters) || !Array.isArray(value.attempts) || !Array.isArray(value.journal)) return false;
  if (!value.chapters.every(chapter => isObject(chapter) && isId(chapter.id) && routeIds.has(chapter.routeId) && isText(chapter.goal, 3, 160) && isDate(chapter.startedAt) && (chapter.archivedAt === null || isDate(chapter.archivedAt)) && (chapter.review === null || isObject(chapter.review))) || !unique(value.chapters.map(chapter => chapter.id)) || activeChapters(value).length > 2 || !unique(activeChapters(value).map(chapter => chapter.routeId))) return false;
  if (!value.attempts.every(attempt => {
    if (!isObject(attempt)) return false;
    const chapter = value.chapters.find(item => item.id === attempt.chapterId), route = ROUTES.find(item => item.id === attempt.routeId);
    return chapter && route && chapter.routeId === route.id && isId(attempt.id) && ['baseline', 'repeat'].includes(attempt.stage) && attempt.protocolVersion === 1 && isText(attempt.variant, 10, 1000) && Array.isArray(attempt.criteria) && attempt.criteria.length === route.criteria.length && attempt.criteria.every(rating => ratings.includes(rating)) && Array.isArray(attempt.criteriaLabels) && attempt.criteriaLabels.length === route.criteria.length && attempt.criteriaLabels.every((label, index) => label === route.criteria[index]) && isText(attempt.note, 20, 3000) && safeUrl(attempt.url) && difficulties.includes(attempt.difficulty) && helpKinds.includes(attempt.help) && isDate(attempt.recordedAt) && isDay(attempt.day) && dayKey(attempt.recordedAt) === attempt.day && Date.parse(attempt.recordedAt) >= Date.parse(chapter.startedAt) && attempt.source === 'self-report';
  }) || !unique(value.attempts.map(attempt => attempt.id))) return false;
  for (const chapter of value.chapters) {
    const attempts = value.attempts.filter(attempt => attempt.chapterId === chapter.id);
    const baseline = attempts.find(attempt => attempt.stage === 'baseline');
    if (attempts.filter(attempt => attempt.stage === 'baseline').length > 1 || attempts.some(attempt => attempt.stage === 'repeat' && (!baseline || attempt.variant === baseline.variant || attempt.help !== baseline.help || attempt.difficulty !== baseline.difficulty || Date.parse(attempt.recordedAt) < Date.parse(baseline.recordedAt)))) return false;
    if (chapter.review) {
      const review = chapter.review, repeat = attempts.find(attempt => attempt.id === review.repeatId && attempt.stage === 'repeat' && attempt.criteria.every(rating => rating === 'done'));
      if (!baseline || review.baselineId !== baseline.id || !repeat || !isText(review.note, 20, 3000) || !isText(review.nextStep, 3, 500) || !isDate(review.completedAt) || Date.parse(review.completedAt) < Date.parse(repeat.recordedAt) || !Array.isArray(review.practiceSnapshots) || review.practiceSnapshots.length !== 3 || !unique(review.practiceSnapshots.map(entry => `${entry.day}:${entry.taskId}`)) || !review.practiceSnapshots.every(entry => validCompletion(entry) && entry.chapterId === chapter.id && entry.routeId === chapter.routeId && Date.parse(entry.completedAt) >= Date.parse(baseline.recordedAt) && Date.parse(entry.completedAt) <= Date.parse(repeat.recordedAt))) return false;
    }
  }
  if (!value.journal.every(validJournal) || !unique(value.journal.map(entry => entry.id)) || !unique(value.journal.filter(entry => entry.completionKey).map(entry => entry.completionKey))) return false;
  if (value.journal.some(note => {
    const completion = value.completions.find(entry => `${entry.day}:${entry.taskId}` === note.completionKey);
    return completion && (completion.actualMinutes !== note.actualMinutes || completion.durationSource !== note.durationSource || completion.routeId !== note.routeId);
  })) return false;
  const linkedItems = [...value.tasks, ...value.completions];
  if (linkedItems.some(item => item.chapterId && !value.chapters.some(chapter => chapter.id === item.chapterId && chapter.routeId === item.routeId))) return false;
  if (value.perks.some(id => {
    const route = ROUTES.find(item => item.perk.id === id);
    return route && !value.chapters.some(chapter => chapter.routeId === route.id && chapter.review);
  })) return false;
  return developmentPoints(value) >= 0;
}

export function loadProgress(storage, now = new Date()) {
  let state;
  try {
    const currentRaw = storage.getItem(STORAGE_KEY);
    if (currentRaw !== null) {
      state = JSON.parse(currentRaw);
      if (!validState(state)) throw new Error('Unsupported saved state');
      return { state, persistent: true, safeToSave: true, error: '', migrated: false };
    }
    const oldRaw = storage.getItem(LEGACY_STORAGE_KEY);
    if (oldRaw === null) return { state: initialState(now), persistent: true, safeToSave: true, error: '', migrated: false };
    const previous = JSON.parse(oldRaw);
    if (!validLegacyState(previous)) throw new Error('Unsupported legacy state');
    state = migrateLegacy(previous);
    if (!validState(state)) throw new Error('Migration rejected');
  } catch {
    return { state: initialState(now), persistent: false, safeToSave: false, error: 'Не удалось прочитать сохранение. Изменения останутся в открытой вкладке; прежние данные не перезаписаны. Можно восстановить резервную копию.', migrated: false };
  }
  const saved = saveProgress(storage, state);
  return { state, persistent: saved.ok, safeToSave: true, error: saved.error, migrated: true };
}
export function saveProgress(storage, state) {
  if (!validState(state)) return { ok: false, error: 'Сохранение не прошло проверку. Предыдущее состояние не изменено.' };
  try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); return { ok: true, error: '' }; }
  catch { return { ok: false, error: 'Не удалось сохранить прогресс. Пока не закрывай эту вкладку; можно скачать резервную копию.' }; }
}
export function exportBackup(state, now = new Date()) {
  return JSON.stringify({ format: 'lichnoe-delo', exportedAt: new Date(now).toISOString(), state }, null, 2);
}
export function parseBackup(text) {
  try {
    if (typeof text !== 'string' || new TextEncoder().encode(text).length > 1024 * 1024) throw new Error('File too large');
    const data = JSON.parse(text);
    const rawState = isObject(data) && data.format === 'lichnoe-delo' ? data.state : data;
    const state = validLegacyState(rawState) ? migrateLegacy(rawState) : rawState;
    if (!validState(state)) throw new Error('Unsupported backup');
    return { ok: true, state, message: 'Копия проверена. После восстановления она заменит текущий профиль.' };
  } catch { return { ok: false, state: null, message: 'Не удалось проверить копию. Нужен JSON «Личного дела» версии 1 или 2, до 1 МБ. Текущий профиль не изменён.' }; }
}
export function importProgress(storage, currentState, text) {
  const parsed = parseBackup(text);
  if (!parsed.ok) return { ...parsed, state: currentState };
  try {
    const previous = storage.getItem(STORAGE_KEY);
    storage.setItem(BACKUP_KEY, previous ?? JSON.stringify(currentState));
    storage.setItem(STORAGE_KEY, JSON.stringify(parsed.state));
    return { ok: true, state: parsed.state, message: 'Профиль восстановлен. Предыдущая версия сохранена отдельной резервной строкой в этом браузере.' };
  } catch { return { ok: false, state: currentState, message: 'Хранилище не приняло копию. Текущий профиль не изменён; освободи место или сохрани экспорт.' }; }
}
