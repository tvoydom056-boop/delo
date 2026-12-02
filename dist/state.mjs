import { QUESTIONNAIRE_VERSION, STARTER_IDS, QUESTIONS, QUESTION_BLOCKS, ROUTES } from './profile-catalog.mjs';
import { CHARACTER_SKILLS } from './character-catalog.mjs';
import { initialCharacter, validCharacter, characterTransition } from './character-core.mjs';
import { initialLife, validLife, lifeTransition } from './life-core.mjs';
import { initialAssessments, validAssessments, assessmentTransition } from './assessment-core.mjs';
import { validActivityAwards, activityXp, applyActivityResults, linkActivityResult } from './activity-rewards.mjs';
import { initialDiscoveryProfile, validDiscoveryProfile, discoveryTransition } from './discovery-core.mjs';
import { initialDailyLoop, validDailyLoop, validDailyTask, taskScheduled } from './daily-core.mjs';
import { dailyStateTransition, validMinimum, retainHistory } from './daily-state.mjs';
import { ATTEMPT_OUTCOMES, EXECUTION_MODES, validAttemptMetadata, projectAttemptView } from './attempt-core.mjs';
export { QUESTIONNAIRE_VERSION, STARTER_IDS, QUESTIONS, QUESTION_BLOCKS, ROUTES };

export const STORAGE_KEY = 'lichnoe-delo.progress.v2plus';
export const V2_STORAGE_KEY = 'lichnoe-delo.progress.v2';
export const LEGACY_STORAGE_KEY = 'lichnoe-delo.progress.v1';
export const BACKUP_KEY = 'lichnoe-delo.backup.previous.v2plus';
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
const onlyFields = (value, fields) => isObject(value) && Object.keys(value).every(field => fields.includes(field));
const validReflection = value => onlyFields(value, ['strength', 'helped', 'continueIntent']) && Object.keys(value).length === 3 && (value.strength === null || isText(value.strength, 1, 80)) && ['yes', 'partly', 'no', 'unknown'].includes(value.helped) && ['continue', 'adjust', 'stop', 'unknown'].includes(value.continueIntent);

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
  return upgradeState({
    version: 3, createdAt: new Date(now).toISOString(),
    tasks: [
      { id: 'project', title: '25 минут над проектом', skillId: 'attention', xp: 20, minutes: 25, custom: false, createdDay: dayKey(now), routeId: null, chapterId: null },
      { id: 'walk', title: 'Прогулка 20 минут', skillId: 'body', xp: 10, minutes: 20, custom: false, createdDay: dayKey(now), routeId: null, chapterId: null },
      { id: 'explain', title: 'Объяснить новую идею', skillId: 'communication', xp: 15, minutes: 10, custom: false, createdDay: dayKey(now), routeId: null, chapterId: null },
    ],
    completions: [], checks: {}, perks: [], activeTitle: null, goal: 'Закончить личный проект', legacyBase: emptyBase(),
    questionnaire: { version: QUESTIONNAIRE_VERSION, answers: {}, lastQuestion: 'Q01', mode: 'starter' },
    profile: null, chapters: [], attempts: [], journal: [],
  });
}
export function upgradeState(state) {
  const taskDefaults = task => ({ ...task, purpose: task.purpose || 'practice', kind: task.kind === undefined ? 'daily' : task.kind, projectId: task.projectId === undefined ? null : task.projectId });
  return { ...state, version: 3, dailyLoop: state.dailyLoop === undefined ? initialDailyLoop() : state.dailyLoop, revision: state.revision === undefined ? 0 : state.revision,
    activityProfileId: state.activityProfileId === undefined ? `profile:${state.createdAt}` : state.activityProfileId,
    activityAwards: state.activityAwards === undefined ? [] : state.activityAwards,
    character: state.character === undefined ? initialCharacter() : state.character,
    life: state.life === undefined ? initialLife() : state.life,
    assessments: state.assessments === undefined ? initialAssessments() : state.assessments,
    discoveryProfile: state.discoveryProfile === undefined ? initialDiscoveryProfile() : state.discoveryProfile,
    projects: state.projects === undefined ? [] : state.projects, selectedProjectId: state.selectedProjectId === undefined ? null : state.selectedProjectId,
    projectStepDrafts: state.projectStepDrafts === undefined ? {} : state.projectStepDrafts,
    profileNotes: state.profileNotes === undefined ? [] : state.profileNotes, assistantReceipts: state.assistantReceipts === undefined ? [] : state.assistantReceipts,
    tasks: state.tasks.map(taskDefaults), completions: state.completions.map(entry => ({ ...taskDefaults(entry), variant: entry.variant || 'full' })),
    chapters: state.chapters.map(chapter => chapter.review ? { ...chapter, review: { ...chapter.review, practiceSnapshots: chapter.review.practiceSnapshots.map(taskDefaults) } } : chapter) };
}
export function projectList(state, status = null) { return (state.projects || []).filter(project => !status || project.status === status); }
export function projectTasks(state, projectId = state.selectedProjectId) { return state.tasks.filter(task => !!projectId && task.projectId === projectId); }
export function currentProjectMilestone(state, projectId) {
  return (state.projects || []).find(project => project.id === projectId)?.milestones?.find(milestone => !milestone.completedAt) || null;
}
export function projectStepAvailable(state, task) {
  return !task.milestoneId || currentProjectMilestone(state, task.projectId)?.id === task.milestoneId;
}
export function earnedXp(state, skillId = null) {
  return state.completions.filter(entry => !skillId || entry.skillId === skillId).reduce((sum, entry) => sum + entry.xp, 0) + (skillId ? 0 : activityXp(state));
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
    if (task.purpose !== 'habit' && task.schedule?.day && task.schedule.day !== today && !state.completions.some(entry => entry.taskId === task.id && entry.day === today)) return false;
    if (task.kind === 'once' && isCompleted(state, task.id, now) && !state.completions.some(entry => entry.taskId === task.id && entry.day === today)) return false;
    if (task.projectId && !(state.projects || []).some(project => project.id === task.projectId && project.status === 'active')) return state.completions.some(entry => entry.taskId === task.id && entry.day === today);
    if (!projectStepAvailable(state, task)) return state.completions.some(entry => entry.taskId === task.id && entry.day === today);
    if (task.archivedDay && task.archivedDay <= today) return false;
    if (task.purpose === 'habit' && !taskScheduled(task, today)) return false;
    if (!task.chapterId) return true;
    const chapter = state.chapters.find(item => item.id === task.chapterId);
    if (chapter && (isCompleted(state, task.id, now) || chapter.review?.practiceSnapshots.some(entry => entry.taskId === task.id && entry.day === today))) return true;
    return chapter && !chapter.archivedAt && !chapter.review && state.attempts.some(attempt => attempt.chapterId === chapter.id && attempt.stage === 'baseline');
  });
}
export function isCompleted(state, taskId, now = new Date()) {
  const once = state.tasks.find(task => task.id === taskId)?.kind === 'once' || state.completions.some(entry => entry.taskId === taskId && entry.kind === 'once');
  return state.completions.some(entry => entry.variant !== 'minimum' && entry.taskId === taskId && (once || entry.day === dayKey(now)));
}
export function chapterProgress(state, chapterOrId) {
  const chapter = typeof chapterOrId === 'string' ? state.chapters.find(item => item.id === chapterOrId) : chapterOrId;
  if (!chapter) return null;
  const attempts = state.attempts.filter(attempt => attempt.chapterId === chapter.id).sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));
  const baseline = attempts.find(attempt => attempt.stage === 'baseline') || null;
  const practices = (chapter.review ? chapter.review.practiceSnapshots.slice() : state.completions.filter(entry => entry.variant !== 'minimum' && entry.purpose !== 'habit' && entry.chapterId === chapter.id && baseline && Date.parse(entry.completedAt) >= Date.parse(baseline.recordedAt))).sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt));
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
  const accept = (next, message) => {
    const projects = (next.projects || []).map(project => project.statusHistory ? project : { ...project, statusHistory: [{ fromDay: today, status: project.status }] });
    const upgraded = upgradeState({ ...next, projects, revision: (state.revision || 0) + 1 });
    return validState(upgraded) ? { state: upgraded, ok: true, message } : reject('Изменение не прошло проверку. Прежние данные сохранены.');
  };
  const chapterFor = id => state.chapters.find(item => item.id === id && !item.archivedAt && !item.review);
  if (typeof action.type === 'string' && action.type.startsWith('discovery-')) {
    const result = discoveryTransition(state, action, now);
    return result.ok ? accept({ ...state, discoveryProfile: result.discoveryProfile }, result.message) : reject(result.message);
  }
  if (action.type === 'sync-activity-results' || action.type === 'link-activity-result') {
    if (!onlyFields(action, action.type === 'sync-activity-results' ? ['type', 'results'] : ['type', 'sourceWorkId', 'completionKey'])) return reject('Некорректная запись награды.');
    const result = action.type === 'sync-activity-results' ? applyActivityResults(upgradeState(state), action.results, now) : linkActivityResult(upgradeState(state), action.sourceWorkId, action.completionKey, now);
    if (!result.ok) return reject(result.message);
    if (!result.changed) return { ...result, state };
    return { ...accept(result.state, result.message), changed: true, addedXp: result.addedXp, xpDelta: result.xpDelta };
  }
  if (action.type === 'journey-select-project') {
    if (!onlyFields(action, ['type', 'projectId']) || !isId(action.projectId)) return reject('Выбери существующую цель.');
    const selected = transition(state, { type: 'select-project', projectId: action.projectId }, now);
    if (!selected.ok) return reject(selected.message);
    const life = selected.state.life;
    const sphereId = life.projectAreas[action.projectId] || life.focus?.sphereId || 'growth';
    const focused = lifeTransition(selected.state, { type: 'life-focus', sphereId, projectId: action.projectId, reviewOn: life.focus?.reviewOn ?? null }, now);
    return focused.ok ? accept({ ...selected.state, life: focused.life }, 'Цель выбрана для следующего действия.') : reject(focused.message);
  }
  if (action.type === 'journey-create-project') {
    if (!onlyFields(action, ['type', 'project', 'sphereId']) || !onlyFields(action.project, ['id', 'title', 'why', 'doneCriteria', 'status', 'strengths', 'milestones']) || !isId(action.project.id) || typeof action.sphereId !== 'string' || !Object.hasOwn(initialLife().areas, action.sphereId) || ['title', 'doneCriteria'].some(field => typeof action.project[field] !== 'string') || ['why', 'status'].some(field => Object.hasOwn(action.project, field) && typeof action.project[field] !== 'string')) return reject('Проверь название цели, результат и выбранную сферу.');
    const created = transition(state, { ...action.project, type: 'save-project' }, now);
    if (!created.ok) return reject(created.message);
    const linked = lifeTransition(created.state, { type: 'life-link-project', projectId: action.project.id, sphereId: action.sphereId }, now);
    if (!linked.ok) return reject(linked.message);
    const selected = transition({ ...created.state, life: linked.life }, { type: 'journey-select-project', projectId: action.project.id }, now);
    return selected.ok ? accept(selected.state, 'Цель сохранена. Выбери одно небольшое действие.') : reject(selected.message);
  }
  if (action.type === 'clear-conversation-profile') {
    const character = state.character === undefined ? initialCharacter() : state.character, life = state.life === undefined ? initialLife() : state.life;
    const ratings = Object.fromEntries(Object.entries(character.ratings).filter(([, rating]) => rating.origin !== 'conversation'));
    const interests = Object.fromEntries(Object.entries(life.interests).map(([id, interest]) => [id, interest.origin === 'conversation' ? initialLife().interests[id] : interest]));
    return accept({ ...state, character: { ...character, ratings }, life: { ...life, interests } }, 'Гипотезы по беседе убраны. Твои ответы, тесты и работы сохранены.');
  }
  if (typeof action.type === 'string' && action.type.startsWith('assessment-')) {
    const result = assessmentTransition(state, action, now);
    return result.ok ? accept({ ...state, assessments: result.assessments }, result.message) : reject(result.message);
  }
  if (action.type === 'life-create-goal') {
    const created = transition(state, { ...action.project, type: 'save-project' }, now);
    if (!created.ok) return reject(created.message);
    const linked = lifeTransition(created.state, { type: 'life-link-project', projectId: action.project?.id, sphereId: action.sphereId }, now);
    return linked.ok ? accept({ ...created.state, life: linked.life }, 'Цель добавлена в выбранную сферу.') : reject(linked.message);
  }
  if (typeof action.type === 'string' && action.type.startsWith('life-')) {
    const result = lifeTransition(state, action, now);
    return result.ok ? accept({ ...state, life: result.life }, result.message) : reject(result.message);
  }
  if (typeof action.type === 'string' && action.type.startsWith('character-') && action.type !== 'character-add-practice') {
    const result = characterTransition(state, action, now);
    return result.ok ? accept({ ...state, character: result.character }, result.message) : reject(result.message);
  }
  const daily = dailyStateTransition(state, action, today, timestamp, { transition, projectStepAvailable });
  if (daily) return daily.ok ? daily.state === state ? daily : accept(daily.state, daily.message) : reject(daily.message);
  switch (action.type) {
    case 'save-project-attempt': {
      const allowed = ['type', 'id', 'taskId', 'outcome', 'note', 'url', 'actualMinutes', 'help', 'executionMode', 'difficulty', 'obstacle', 'nextStep', 'ifThen', 'closeMilestone', 'mainTaskId'];
      if (!onlyFields(action, allowed) || !isId(action.id) || !ATTEMPT_OUTCOMES.includes(action.outcome)) return reject('Выбери исход попытки.');
      const task = state.tasks.find(item => item.id === action.taskId);
      const project = state.projects.find(item => item.id === task?.projectId && item.status === 'active');
      const previous = state.journal.find(item => item.id === action.id);
      const activeRetry = previous?.attempt?.outcome === 'completed' && previous.attempt.taskId === task?.id && state.completions.some(item => `${item.day}:${item.taskId}` === previous.completionKey);
      if (!task || !project || !projectStepAvailable(state, task) && !activeRetry) return reject('Выбери доступный шаг активного дела.');
      if (previous && (!previous.attempt || previous.attempt.taskId !== task.id || previous.attempt.projectId !== project.id || previous.attempt.outcome !== action.outcome)) return reject('Для нового исхода создай новую запись попытки.');
      const help = action.help ?? previous?.help ?? 'unknown';
      const executionMode = action.executionMode ?? previous?.attempt?.executionMode ?? 'unknown';
      const difficulty = action.difficulty ?? previous?.difficulty ?? 'unknown';
      if (!['unknown', ...helpKinds].includes(help) || !EXECUTION_MODES.includes(executionMode) || !['unknown', 'easy', 'normal', 'hard'].includes(difficulty)) return reject('Проверь помощь и условия попытки.');
      if (['note', 'url', 'obstacle', 'nextStep', 'ifThen'].some(key => Object.hasOwn(action, key) && typeof action[key] !== 'string')) return reject('Проверь текст результата.');
      const note = clean(action.note), url = clean(action.url);
      const obstacle = clean(action.obstacle), nextStep = clean(action.nextStep), ifThen = clean(action.ifThen);
      const actualMinutes = Object.hasOwn(action, 'actualMinutes') ? action.actualMinutes ?? null : previous?.actualMinutes ?? null, durationSource = actualMinutes === null ? null : 'manual';
      if (!durationValid({ actualMinutes, durationSource }) || !safeUrl(url) || !isText(note, 0, 3000) || note && !isText(note, 3, 3000) || !isText(obstacle, 0, 1000) || !isText(nextStep, 0, 500) || !isText(ifThen, 0, 500)) return reject('Проверь результат, ссылку и минуты.');
      if (action.closeMilestone !== undefined && typeof action.closeMilestone !== 'boolean') return reject('Проверь завершение вехи.');
      const existingCompletion = state.completions.find(item => item.taskId === task.id && item.day === today);
      if (isCompleted(state, task.id, now) && (!previous?.completionKey || previous.completionKey !== `${today}:${task.id}`)) return reject('Этот шаг уже завершён. Запись можно изменить в Журнале.');
      const startedMinimum = state.journal.find(item => item.completionKey === `${today}:${task.id}` && item.attempt?.variant === 'minimum');
      const completionKey = action.outcome === 'completed' ? `${today}:${task.id}` : null;
      const linked = completionKey ? state.journal.find(item => item.completionKey === completionKey) : null;
      const metadata = { ...(previous?.attempt || linked?.attempt || { taskId: task.id, projectId: project.id, title: startedMinimum?.attempt?.title || task.title, outcome: action.outcome, doneCriteria: startedMinimum ? (startedMinimum.attempt.fullCriteria ?? existingCompletion?.doneCriteria ?? '') : (task.doneCriteria || ''), skillId: state.character?.trainingTasks?.[task.id] || null }), executionMode, outcome: action.outcome, ...(action.outcome === 'completed' && linked?.attempt?.variant === 'minimum' ? { variant: 'full', doneCriteria: linked.attempt.fullCriteria ?? existingCompletion?.doneCriteria ?? '', skillId: state.character?.trainingTasks?.[task.id] || null } : {}) };
      let next = state, journalId = linked?.id || action.id;
      if (action.outcome === 'completed' && (!existingCompletion || existingCompletion.variant === 'minimum')) {
        const completed = transition(state, { type: 'complete-project-step', taskId: task.id, note, url, actualMinutes, closeMilestone: action.closeMilestone || false, mainTaskId: action.mainTaskId }, now);
        if (!completed.ok) return reject(completed.message);
        next = completed.state;
      }
      const oldResult = next.journal.find(item => completionKey && item.completionKey === completionKey) || previous;
      const label = { partial: 'Шаг выполнен частично', unsuccessful: 'Попытка не получилась', deferred: 'Шаг отложен' }[action.outcome];
      const entry = { ...(oldResult || {}), id: journalId, day: oldResult?.day || today, routeId: oldResult?.routeId || task.routeId || null, completionKey,
        note: note || (action.outcome === 'completed' ? oldResult?.note : label) || 'Результат шага', url, actualMinutes, durationSource,
        help, difficulty, obstacle, nextStep, ifThen, attempt: metadata, reflection: oldResult?.reflection ?? null,
        createdAt: oldResult?.createdAt || timestamp, updatedAt: timestamp };
      const journal = oldResult ? next.journal.map(item => item === oldResult ? entry : item) : [...next.journal, entry];
      const projectStepDrafts = { ...next.projectStepDrafts };
      delete projectStepDrafts[task.id];
      const completions = existingCompletion ? next.completions.map(item => item === existingCompletion ? { ...item, actualMinutes, durationSource } : item) : next.completions;
      return accept({ ...next, journal, completions, projectStepDrafts }, action.outcome === 'completed' ? `+${earnedXp({ ...next, completions }) - earnedXp(state)} XP · Результат сохранён. Можно разобрать, что помогло.` : 'Попытка сохранена. Шаг остаётся в работе.');
    }
    case 'character-add-practice': {
      const skill = CHARACTER_SKILLS.find(item => item.id === action.skillId);
      if (!skill) return reject('Выбери навык персонажа.');
      const minutes = action.minutes;
      const created = transition(state, { type: 'add-task', id: action.id, title: action.title, skillId: skill.areaId, minutes, xp: minutes >= 25 ? 20 : minutes >= 10 ? 15 : 10, kind: 'once', projectId: action.projectId || null, routeId: null, chapterId: null }, now);
      if (!created.ok) return reject(created.message);
      const linked = characterTransition(created.state, { type: 'character-link-task', taskId: action.id, skillId: skill.id }, now);
      return linked.ok ? accept({ ...created.state, character: linked.character }, 'Практика навыка добавлена. Рост появится после сохранения результата.') : reject(linked.message);
    }
    case 'complete':
    case 'complete-project-step': {
      if (action.day && action.day !== today) return reject('Наступил новый день. Обнови список перед отметкой задания.');
      const task = tasksForDay(state, now).find(item => item.id === action.taskId);
      if (!task) return reject('Задание не найдено или его глава пока недоступна.');
      if (action.type === 'complete-project-step' && !task.projectId) return reject('Выбери шаг своего дела.');
      if (task.projectId && !(state.projects || []).some(project => project.id === task.projectId && project.status === 'active')) return reject('Это дело завершено или отложено.');
      if (isCompleted(state, task.id, now)) return reject('Опыт за это задание сегодня уже начислен.');
      if (!projectStepAvailable(state, task)) return reject('Сначала заверши текущую веху дела.');
      if (action.closeMilestone !== undefined && typeof action.closeMilestone !== 'boolean') return reject('Проверь отметку завершения вехи.');
      const milestone = action.closeMilestone ? currentProjectMilestone(state, task.projectId) : null;
      if (action.closeMilestone && (!task.milestoneId || milestone?.id !== task.milestoneId)) return reject('Завершить можно текущую веху связанного шага.');
      const existingMinimum = state.completions.find(item => item.taskId === task.id && item.day === today && item.variant === 'minimum');
      const linkedNote = state.journal.find(entry => entry.completionKey === `${today}:${task.id}`);
      const hasDuration = Object.hasOwn(action, 'actualMinutes');
      const actualMinutes = hasDuration ? action.actualMinutes ?? null : linkedNote?.actualMinutes ?? null;
      const durationSource = actualMinutes === null ? null : hasDuration ? action.durationSource ?? 'manual' : linkedNote?.durationSource ?? 'manual';
      if (!durationValid({ actualMinutes, durationSource })) return reject('Фактическое время: от 0 до 1440 минут или без отметки.');
      const entry = { ...(existingMinimum || {}), taskId: task.id, day: today, skillId: existingMinimum?.fullSkillId ?? task.skillId, xp: existingMinimum?.fullXp ?? task.xp, title: existingMinimum?.title || task.title, variant: 'full', purpose: task.purpose || 'practice', doneCriteria: existingMinimum?.doneCriteria ?? task.doneCriteria ?? '', minimum: existingMinimum?.minimum ?? task.minimum ?? null, completedAt: timestamp, routeId: task.routeId, chapterId: task.chapterId, plannedMinutes: existingMinimum?.fullMinutes ?? task.minutes, actualMinutes, durationSource, kind: task.kind || 'daily', projectId: task.projectId || null, milestoneId: task.milestoneId || null };
      if (['note', 'url', 'nextStep'].some(key => Object.hasOwn(action, key) && typeof action[key] !== 'string')) return reject('Проверь текст результата, ссылку и следующий шаг.');
      const note = Object.hasOwn(action, 'note') ? clean(action.note) : linkedNote?.note || '';
      const url = Object.hasOwn(action, 'url') ? clean(action.url) : linkedNote?.url || '';
      const nextStep = Object.hasOwn(action, 'nextStep') ? clean(action.nextStep) : linkedNote?.nextStep || '';
      if (!isText(note, 0, 3000) || note && !isText(note, 3, 3000) || !safeUrl(url) || !isText(nextStep, 0, 500)) return reject('Проверь результат, ссылку и следующий шаг.');
      if (existingMinimum && (task.projectId || state.character?.trainingTasks?.[task.id]) && !clean(action.note) && !clean(action.url)) return reject('Для полного выполнения запиши результат полного шага.');
      if ((task.projectId || state.character?.trainingTasks?.[task.id]) && !note && !url) return reject('Запиши короткий итог от трёх символов или ссылку на результат.');
      let journal = state.journal;
      if (task.projectId || linkedNote || note || url || nextStep) {
        let id = linkedNote?.id || `project-result-${today}-${state.journal.length + 1}`;
        while (!linkedNote && state.journal.some(item => item.id === id)) id += '-1';
        const result = { id, day: today, routeId: task.routeId, completionKey: `${today}:${task.id}`, note: note || `Результат шага: ${task.title}`, url, actualMinutes, durationSource,
          ...(linkedNote?.attempt ? { attempt: { ...linkedNote.attempt, outcome: 'completed', ...(linkedNote.attempt.variant === 'minimum' ? { variant: 'full', doneCriteria: linkedNote.attempt.fullCriteria ?? existingMinimum?.doneCriteria ?? '', executionMode: 'unknown', skillId: state.character?.trainingTasks?.[task.id] || null } : {}) } } : {}),
          help: linkedNote?.help || 'unknown', difficulty: linkedNote?.difficulty || 'unknown', obstacle: linkedNote?.obstacle || '', nextStep, ifThen: linkedNote?.ifThen || '', createdAt: linkedNote?.createdAt || timestamp, updatedAt: timestamp,
          ...(linkedNote && Object.hasOwn(linkedNote, 'reflection') ? { reflection: linkedNote.reflection } : !linkedNote && task.projectId ? { reflection: null } : {}) };
        if (!validJournal(result)) return reject('Проверь результат и фактическое время.');
        journal = linkedNote ? journal.map(item => item.id === linkedNote.id ? result : item) : [...journal, result];
      }
      const projects = milestone ? state.projects.map(project => project.id === task.projectId ? { ...project, updatedAt: timestamp, milestones: project.milestones.map(item => item.id === milestone.id ? { ...item, completedAt: timestamp, result: note || url, completionKey: `${today}:${task.id}` } : item) } : project) : state.projects;
      const projectStepDrafts = { ...state.projectStepDrafts };
      delete projectStepDrafts[task.id];
      return accept({ ...state, projects, projectStepDrafts, completions: existingMinimum ? state.completions.map(item => item === existingMinimum ? entry : item) : [...state.completions, entry], journal, dailyLoop: { ...(state.dailyLoop || initialDailyLoop()), plans: { ...(state.dailyLoop?.plans || {}), ...(action.mainTaskId && !state.dailyLoop?.plans?.[today]?.mainTaskId ? { [today]: { mainTaskId: action.mainTaskId, mode: state.dailyLoop?.plans?.[today]?.mode || 'normal', projectId: state.tasks.find(item => item.id === action.mainTaskId)?.projectId || null } } : {}) }, skips: { ...(state.dailyLoop?.skips || {}), [today]: (state.dailyLoop?.skips?.[today] || []).filter(id => id !== task.id) } } }, `+${entry.xp - (existingMinimum?.xp || 0)} XP · ${SKILLS.find(skill => skill.id === entry.skillId)?.name || 'Общий опыт'}`);
    }
    case 'undo': {
      if (action.day && action.day !== today) return reject('Отменить отметку можно только в тот же день.');
      const entry = state.completions.find(item => item.taskId === action.taskId && item.day === today);
      if (!entry) return reject('Сегодня это задание ещё не завершено.');
      const project = (state.projects || []).find(item => item.id === entry.projectId);
      const milestoneIndex = project?.milestones?.findIndex(item => item.completionKey === `${today}:${entry.taskId}`) ?? -1;
      if (milestoneIndex >= 0 && project.milestones.slice(milestoneIndex + 1).some(item => item.completedAt)) return reject('Сначала отмени результаты последующих завершённых вех.');
      const projects = milestoneIndex < 0 ? state.projects : state.projects.map(item => item === project ? { ...item, updatedAt: timestamp, milestones: item.milestones.map((milestone, index) => index === milestoneIndex ? { ...milestone, completedAt: null, result: '', completionKey: null } : milestone) } : item);
      return accept({ ...state, projects, completions: state.completions.filter(item => item !== entry) }, `Отметка отменена · ${entry.xp} XP возвращены`);
    }
    case 'add-task': {
      const title = clean(action.title);
      if (Object.hasOwn(action, 'doneCriteria') && !isText(action.doneCriteria, 0, 1000)) return reject('Критерий результата — до 1000 символов.');
      if (!isText(title, 3, 90)) return reject('Название задания: от 3 до 90 символов.');
      if (!skillIds.has(action.skillId) || !allowedXp.includes(action.xp) || !Number.isInteger(action.minutes) || action.minutes < 5 || action.minutes > 180) return reject('Проверь навык, время и награду задания.');
      if (!isId(action.id) || state.tasks.some(task => task.id === action.id) || state.completions.some(entry => entry.taskId === action.id)) return reject('Не удалось добавить задание.');
      const kind = action.kind === undefined ? 'daily' : action.kind, projectId = action.projectId ?? null;
      const milestoneId = action.milestoneId ?? null;
      if (!['once', 'daily'].includes(kind) || projectId !== null && !(state.projects || []).some(project => project.id === projectId && project.status === 'active')) return reject('Проверь повторение и дело задания.');
      if (projectId && (action.chapterId || action.routeId)) return reject('Шаг дела не связывается с тренировочной главой или маршрутом.');
      if (milestoneId !== null && !(state.projects || []).some(project => project.id === projectId && project.milestones?.some(milestone => milestone.id === milestoneId && !milestone.completedAt))) return reject('Выбери незавершённую веху этого дела.');
      const chapter = action.chapterId ? chapterFor(action.chapterId) : null;
      const routeId = chapter?.routeId || action.routeId || null;
      if (action.chapterId && !chapter || !optionalRoute(routeId) || routeId && ROUTES.find(route => route.id === routeId).skillId !== action.skillId || chapter && action.routeId && chapter.routeId !== action.routeId) return reject('Проверь маршрут и открытую главу задания.');
      const task = { id: action.id, title, skillId: action.skillId, xp: action.xp, minutes: action.minutes, custom: true, createdDay: today, routeId, chapterId: chapter?.id || null, kind, projectId, milestoneId, ...(Object.hasOwn(action, 'doneCriteria') ? { doneCriteria: clean(action.doneCriteria) } : {}) };
      return accept({ ...state, tasks: [...state.tasks, task] }, 'Задание добавлено в ежедневный список.');
    }
    case 'update-task': {
      const task = state.tasks.find(item => item.id === action.taskId);
      if (task?.purpose === 'habit') return reject('Измени привычку в Трекерах.');
      if (!task?.custom || task.chapterId) return reject('Можно изменить своё задание вне тренировочной главы.');
      const history = state.completions.filter(entry => entry.taskId === task.id);
      if (task.kind === 'once' && history.some(entry => entry.variant !== 'minimum')) return reject('Завершённый разовый шаг остаётся в истории. Создай новый шаг.');
      const kind = action.kind === undefined ? task.kind || 'daily' : action.kind, projectId = action.projectId === undefined ? task.projectId || null : action.projectId;
      const milestoneId = action.milestoneId === undefined ? task.milestoneId || null : action.milestoneId;
      const startedMinimum = state.completions.some(entry => entry.taskId === task.id && entry.day === today && entry.variant === 'minimum') || state.journal.some(entry => entry.completionKey === `${today}:${task.id}` && entry.attempt?.variant === 'minimum');
      if (startedMinimum && (projectId !== task.projectId || milestoneId !== (task.milestoneId || null))) return reject('Сегодняшний минимум связан с прежней целью и вехой. Для другой цели создай отдельный шаг.');
      if (Object.hasOwn(state.projectStepDrafts || {}, task.id) && (projectId !== task.projectId || milestoneId !== (task.milestoneId || null))) return reject('Сначала сохрани результат или удали черновик перед переносом шага.');
      if (milestoneId !== null && !(state.projects || []).some(project => project.id === projectId && project.milestones?.some(milestone => milestone.id === milestoneId && (!milestone.completedAt || milestone.id === task.milestoneId && project.id === task.projectId)))) return reject('Выбери веху этого дела.');
      if (history.length && kind !== (task.kind || 'daily')) return reject('Повторение задания с историей сохраняется. Создай новое задание.');
      if (projectId && (action.routeId || action.chapterId)) return reject('Шаг дела не связывается с тренировочной главой или маршрутом.');
      const updated = { ...task, title: clean(action.title), skillId: action.skillId, minutes: action.minutes, xp: action.xp, kind, projectId, milestoneId, ...(Object.hasOwn(action, 'doneCriteria') ? { doneCriteria: action.doneCriteria } : {}) };
      if (!validTask(updated) || projectId !== null && !(state.projects || []).some(project => project.id === projectId && project.status === 'active') || projectId && (updated.routeId || updated.chapterId)) return reject('Проверь название, область, время, награду и дело задания.');
      return accept({ ...state, tasks: state.tasks.map(item => item === task ? retainHistory(task, updated, today) : item) }, 'Задание изменено. Прошлые результаты сохранены.');
    }
    case 'save-project': {
      const previous = (state.projects || []).find(project => project.id === action.id);
      const project = { id: action.id, title: clean(action.title), why: clean(action.why), doneCriteria: clean(action.doneCriteria), status: action.status === undefined ? previous?.status || 'active' : action.status, createdAt: previous?.createdAt || timestamp, updatedAt: timestamp };
      const statusHistory = previous?.statusHistory || [{ fromDay: today, status: previous?.status || project.status }];
      project.statusHistory = previous && previous.status !== project.status ? [...statusHistory.filter(item => item.fromDay < today), { fromDay: today, status: project.status }] : statusHistory;
      const strengths = action.strengths === undefined ? previous?.strengths : action.strengths;
      if (strengths !== undefined) project.strengths = Array.isArray(strengths) ? strengths.map(value => typeof value === 'string' ? value.trim() : value) : strengths;
      if (action.milestones === undefined) {
        if (previous?.milestones !== undefined) project.milestones = previous.milestones;
      } else {
        if (!Array.isArray(action.milestones) || action.milestones.length > 3 || !action.milestones.every(isObject)) return reject('В деле можно сохранить до трёх вех.');
        project.milestones = action.milestones.map(milestone => {
          const old = previous?.milestones?.find(item => item.id === milestone.id);
          return { id: milestone.id, title: clean(milestone.title), criterion: clean(milestone.criterion), completedAt: old?.completedAt || null, result: old?.result || '', completionKey: old?.completionKey || null };
        });
        if (action.milestones.some(milestone => {
          const old = previous?.milestones?.find(item => item.id === milestone.id);
          return Object.hasOwn(milestone, 'completedAt') && milestone.completedAt !== (old?.completedAt || null) || Object.hasOwn(milestone, 'result') && milestone.result !== (old?.result || '') || Object.hasOwn(milestone, 'completionKey') && milestone.completionKey !== (old?.completionKey || null);
        })) return reject('Результат вехи сохраняется через выполнение связанного шага.');
        if (previous?.milestones?.some((milestone, index) => {
          const next = project.milestones.find(item => item.id === milestone.id);
          if (milestone.completedAt) return !next || project.milestones[index]?.id !== milestone.id || next.title !== milestone.title || next.criterion !== milestone.criterion;
          return !next && [...state.tasks, ...state.completions].some(item => item.projectId === previous.id && item.milestoneId === milestone.id);
        })) return reject('Завершённые вехи и вехи со связанными шагами сохраняются в истории.');
      }
      if (!validProject(project)) return reject('Укажи название дела и признак готовности; проверь его статус.');
      const projects = previous ? state.projects.map(item => item === previous ? project : item) : [...(state.projects || []), project];
      const activeSelection = projects.some(item => item.id === state.selectedProjectId && item.status === 'active');
      const selectedProjectId = project.status === 'active' && (!previous || !activeSelection) ? project.id : state.selectedProjectId || null;
      return accept({ ...state, projects, selectedProjectId }, 'Дело сохранено.');
    }
    case 'save-project-step-draft': {
      const task = state.tasks.find(item => item.id === action.taskId);
      if (!task?.projectId || !(state.projects || []).some(project => project.id === task.projectId && project.status === 'active') || isCompleted(state, task.id, now)) return reject('Выбери незавершённый шаг активного дела.');
      const draft = { note: action.note, url: action.url, actualMinutes: action.actualMinutes, closeMilestone: action.closeMilestone, updatedAt: timestamp };
      for (const key of ['attemptId', 'outcome', 'help', 'executionMode', 'difficulty', 'obstacle', 'nextStep', 'ifThen']) if (Object.hasOwn(action, key)) draft[key] = action[key];
      if (!validProjectStepDraft(draft) || draft.closeMilestone && !task.milestoneId) return reject('Проверь поля черновика результата.');
      const projectStepDrafts = { ...state.projectStepDrafts };
      if (!draft.note && !draft.url && !draft.actualMinutes && !draft.closeMilestone && !draft.outcome && !draft.obstacle && !draft.nextStep && !draft.ifThen && (!draft.help || draft.help === 'unknown') && (!draft.executionMode || draft.executionMode === 'unknown') && (!draft.difficulty || draft.difficulty === 'unknown')) delete projectStepDrafts[task.id];
      else projectStepDrafts[task.id] = draft;
      return accept({ ...state, projectStepDrafts }, 'Черновик сохранён.');
    }
    case 'clear-project-step-draft': {
      if (!Object.hasOwn(state.projectStepDrafts || {}, action.taskId)) return reject('Сохранённого черновика этого шага нет.');
      const projectStepDrafts = { ...state.projectStepDrafts };
      delete projectStepDrafts[action.taskId];
      return accept({ ...state, projectStepDrafts }, 'Черновик удалён.');
    }
    case 'select-project':
      if (action.projectId !== null && !(state.projects || []).some(project => project.id === action.projectId)) return reject('Дело не найдено.');
      return accept({ ...state, selectedProjectId: action.projectId }, 'Дело выбрано.');
    case 'save-profile-note': {
      const previous = (state.profileNotes || []).find(note => note.id === action.id);
      const note = { id: action.id, text: clean(action.text), kind: action.kind, source: action.source && { type: action.source.type, id: action.source.id }, createdAt: previous?.createdAt || timestamp };
      if (!validProfileNote(note, state)) return reject('Укажи текст, факт или гипотезу и существующий ответ либо запись журнала.');
      const profileNotes = previous ? state.profileNotes.map(item => item === previous ? note : item) : [...(state.profileNotes || []), note];
      return accept({ ...state, profileNotes }, 'Уточнение досье сохранено.');
    }
    case 'record-assistant-items': {
      const ids = action.ids, previous = state.assistantReceipts || [];
      if (!Array.isArray(ids) || !ids.length || !ids.every(id => isText(id, 1, 200)) || !unique(ids) || ids.some(id => previous.includes(id))) return reject('Эти предложения уже приняты или их номера некорректны.');
      return accept({ ...state, assistantReceipts: [...previous, ...ids] }, 'Выбранные предложения отмечены как принятые.');
    }
    case 'remove-task': {
      const task = state.tasks.find(item => item.id === action.taskId);
      if (!task?.custom) return reject('Это задание входит в основной список.');
      if (isCompleted(state, task.id, now)) return reject('Сначала отмени сегодняшнюю отметку.');
      const projectStepDrafts = { ...state.projectStepDrafts };
      delete projectStepDrafts[task.id];
      return accept({ ...state, projectStepDrafts, tasks: state.tasks.filter(item => item.id !== task.id) }, 'Задание убрано. Прошлый опыт сохранён.');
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
    case 'review-project-attempt': {
      const previous = state.journal.find(item => item.id === action.id);
      if (!onlyFields(action, ['type', 'id', 'reflection', 'nextStep']) || !previous || !projectAttemptView(state, previous)?.projectId || !validReflection(action.reflection) || Object.hasOwn(action, 'nextStep') && !isText(action.nextStep, 0, 500)) return reject('Проверь выбранную попытку и ответы разбора.');
      const entry = { ...previous, reflection: { ...action.reflection, strength: action.reflection.strength?.trim() || null }, ...(Object.hasOwn(action, 'nextStep') ? { nextStep: action.nextStep.trim() } : {}), updatedAt: timestamp };
      return accept({ ...state, journal: state.journal.map(item => item === previous ? entry : item) }, 'Разбор попытки сохранён.');
    }
    case 'review-project-result': {
      if (!onlyFields(action, ['type', 'completionKey', 'reflection', 'nextStep', 'obstacle', 'difficulty']) || !isText(action.completionKey, 12, 220) || !validReflection(action.reflection) || Object.hasOwn(action, 'nextStep') && !isText(action.nextStep, 0, 500) || Object.hasOwn(action, 'obstacle') && !isText(action.obstacle, 0, 1000) || Object.hasOwn(action, 'difficulty') && !['unknown', 'easy', 'normal', 'hard'].includes(action.difficulty)) return reject('Проверь опору, ответы разбора и следующий шаг.');
      const completion = state.completions.find(item => `${item.day}:${item.taskId}` === action.completionKey);
      const previous = state.journal.find(item => item.completionKey === action.completionKey);
      if (!completion?.projectId || !previous) return reject('Для разбора нужен сохранённый результат шага дела.');
      const entry = { ...previous, reflection: { ...action.reflection, strength: action.reflection.strength === null ? null : action.reflection.strength.trim() },
        ...(Object.hasOwn(action, 'nextStep') ? { nextStep: action.nextStep.trim() } : {}),
        ...(Object.hasOwn(action, 'obstacle') ? { obstacle: action.obstacle.trim() } : {}),
        ...(Object.hasOwn(action, 'difficulty') ? { difficulty: action.difficulty } : {}), updatedAt: timestamp };
      if (!validJournal(entry)) return reject('Разбор не прошёл проверку. Прежняя запись сохранена.');
      return accept({ ...state, journal: state.journal.map(item => item === previous ? entry : item) }, 'Разбор сохранён. Можно выбрать следующий шаг.');
    }
    case 'save-journal': {
      if (Object.hasOwn(action, 'executionMode') && !EXECUTION_MODES.includes(action.executionMode)) return reject('Проверь участие в работе.');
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
        durationSource: actualMinutes === null ? null : action.durationSource ?? 'manual', help: action.help || 'unknown', difficulty: action.difficulty || 'unknown', obstacle: clean(action.obstacle), nextStep: clean(action.nextStep), ifThen: clean(action.ifThen), createdAt: previous?.createdAt || timestamp, updatedAt: timestamp,
        ...(previous && Object.hasOwn(previous, 'reflection') ? { reflection: previous.reflection } : {}),
        ...(previous?.attempt ? { attempt: { ...previous.attempt, ...(Object.hasOwn(action, 'executionMode') ? { executionMode: action.executionMode } : {}) } } : {}) };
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
  if (!isObject(task) || Object.hasOwn(task, 'doneCriteria') && !isText(task.doneCriteria, 0, 1000)) return false;
  const habit = !legacy && task.purpose === 'habit';
  return isId(task.id) && isText(task.title, 3, 90) && (habit ? task.skillId === null && task.xp === 10 : skillIds.has(task.skillId) && allowedXp.includes(task.xp)) && Number.isInteger(task.minutes) && task.minutes >= (habit ? 1 : 5) && task.minutes <= 180 && typeof task.custom === 'boolean' && isDay(task.createdDay) && (legacy || validDailyTask(task) && (!Object.hasOwn(task, 'minimum') || validMinimum(task.minimum)) && optionalRoute(task.routeId) && (task.chapterId === null || isId(task.chapterId)) && (!task.routeId || ROUTES.find(route => route.id === task.routeId).skillId === task.skillId) && (!Object.hasOwn(task, 'kind') || ['once', 'daily'].includes(task.kind)) && (!Object.hasOwn(task, 'projectId') || task.projectId === null || isId(task.projectId)) && (!Object.hasOwn(task, 'milestoneId') || task.milestoneId === null || isId(task.milestoneId)) && (!habit || task.kind === 'daily' && !task.projectId && !task.routeId && !task.chapterId && !task.milestoneId));
}
function validCompletion(entry, legacy = false) {
  if (!isObject(entry)) return false;
  const minimum = !legacy && entry.variant === 'minimum', habit = !legacy && entry.purpose === 'habit';
  if (!legacy && entry.purpose !== undefined && !['habit', 'practice'].includes(entry.purpose)) return false;
  if (!legacy && Object.hasOwn(entry, 'minimum') && !validMinimum(entry.minimum)) return false;
  if (!legacy && Object.hasOwn(entry, 'fullXp') && !allowedXp.includes(entry.fullXp)) return false;
  if (!legacy && Object.hasOwn(entry, 'doneCriteria') && !isText(entry.doneCriteria, 0, 1000)) return false;
  if (!legacy && Object.hasOwn(entry, 'variant') && !['minimum', 'full'].includes(entry.variant)) return false;
  if (minimum && (!entry.minimum || !validMinimum(entry.minimum) || !allowedXp.includes(entry.fullXp) || entry.chapterId || entry.routeId)) return false;
  if (!legacy && Object.hasOwn(entry, 'fullMinutes') && (!Number.isInteger(entry.fullMinutes) || entry.fullMinutes < 1 || entry.fullMinutes > 180)) return false;
  if (!legacy && Object.hasOwn(entry, 'fullSkillId') && entry.fullSkillId !== null && !skillIds.has(entry.fullSkillId)) return false;
  const recordedDay = isDate(entry.completedAt) ? dayKey(entry.completedAt) : null;
  return isId(entry.taskId) && isDay(entry.day) && (minimum || habit ? entry.skillId === null : skillIds.has(entry.skillId)) && (minimum ? entry.xp === 5 && (!habit || entry.fullXp === 10) : habit ? entry.xp === 10 : allowedXp.includes(entry.xp)) && isText(entry.title, 0, 90) && isDate(entry.completedAt) && (recordedDay === entry.day || habit && entry.recordedAt === entry.completedAt && entry.day <= recordedDay) && (legacy || optionalRoute(entry.routeId) && (entry.chapterId === null || isId(entry.chapterId)) && finiteMinutes(entry.plannedMinutes, 180) && durationValid(entry) && (!entry.routeId || ROUTES.find(route => route.id === entry.routeId).skillId === entry.skillId) && (!Object.hasOwn(entry, 'kind') || ['once', 'daily'].includes(entry.kind)) && (!Object.hasOwn(entry, 'projectId') || entry.projectId === null || isId(entry.projectId)) && (!Object.hasOwn(entry, 'milestoneId') || entry.milestoneId === null || isId(entry.milestoneId)));
}
function validChecks(checks) {
  return isObject(checks) && Object.entries(checks).every(([id, check]) => skillIds.has(id) && isObject(check) && isText(check.note, 20, 1000) && Array.isArray(check.criteria) && check.criteria.length === 3 && check.criteria.every(value => value === true) && isDate(check.passedAt) && check.source === 'self-report');
}
function validJournal(entry) {
  if (isObject(entry) && Object.hasOwn(entry, 'attempt') && (!validAttemptMetadata(entry.attempt) || (entry.attempt.outcome === 'completed' || entry.attempt.variant === 'minimum' ? !entry.completionKey : entry.completionKey !== null))) return false;
  if (isObject(entry) && Object.hasOwn(entry, 'reflection') && entry.reflection !== null && !validReflection(entry.reflection)) return false;
  return isObject(entry) && isId(entry.id) && isDay(entry.day) && optionalRoute(entry.routeId) && (entry.completionKey === null || isText(entry.completionKey, 12, 220) && entry.completionKey.startsWith(`${entry.day}:`)) && isText(entry.note, 3, 3000) && safeUrl(entry.url) && durationValid(entry) && ['unknown', ...helpKinds].includes(entry.help) && ['unknown', 'easy', 'normal', 'hard'].includes(entry.difficulty) && isText(entry.obstacle, 0, 1000) && isText(entry.nextStep, 0, 500) && isText(entry.ifThen, 0, 500) && isDate(entry.createdAt) && isDate(entry.updatedAt);
}
function validProject(project) {
  if (!isObject(project) || !isId(project.id) || !isText(project.title, 3, 160) || !isText(project.why, 0, 1000) || !isText(project.doneCriteria, 3, 1000) || !['active', 'completed', 'archived'].includes(project.status) || !isDate(project.createdAt) || !isDate(project.updatedAt) || Date.parse(project.updatedAt) < Date.parse(project.createdAt)) return false;
  if (project.statusHistory !== undefined) {
    if (!Array.isArray(project.statusHistory) || !project.statusHistory.length || !project.statusHistory.every((entry, index, all) => onlyFields(entry, ['fromDay', 'status']) && isDay(entry.fromDay) && entry.fromDay >= dayKey(project.createdAt) && ['active', 'completed', 'archived'].includes(entry.status) && (index === 0 || all[index - 1].fromDay < entry.fromDay)) || project.statusHistory.at(-1).status !== project.status) return false;
  }
  if (project.strengths !== undefined && (!Array.isArray(project.strengths) || project.strengths.length > 6 || !project.strengths.every(strength => isText(strength, 1, 80)) || !unique(project.strengths))) return false;
  if (project.milestones === undefined) return true;
  const milestones = project.milestones;
  if (!Array.isArray(milestones) || milestones.length > 3 || !unique(milestones.map(milestone => milestone?.id)) || !milestones.every(milestone => isObject(milestone) && isId(milestone.id) && isText(milestone.title, 3, 160) && isText(milestone.criterion, 3, 1000) && (milestone.completedAt === null ? milestone.result === '' && milestone.completionKey === null : isDate(milestone.completedAt) && isText(milestone.result, 3, 3000) && isText(milestone.completionKey, 12, 220)))) return false;
  return milestones.every((milestone, index) => !milestone.completedAt || milestones.slice(0, index).every(previous => previous.completedAt && Date.parse(previous.completedAt) <= Date.parse(milestone.completedAt)));
}
function validProjectStepDraft(draft) {
  if (isObject(draft) && (Object.hasOwn(draft, 'attemptId') && !isId(draft.attemptId) || Object.hasOwn(draft, 'outcome') && draft.outcome !== '' && !ATTEMPT_OUTCOMES.includes(draft.outcome) || Object.hasOwn(draft, 'help') && !['unknown', ...helpKinds].includes(draft.help) || Object.hasOwn(draft, 'executionMode') && !EXECUTION_MODES.includes(draft.executionMode) || Object.hasOwn(draft, 'difficulty') && !['unknown', 'easy', 'normal', 'hard'].includes(draft.difficulty) || ['obstacle', 'nextStep', 'ifThen'].some(key => Object.hasOwn(draft, key) && !isText(draft[key], 0, key === 'obstacle' ? 1000 : 500)))) return false;
  return isObject(draft) && isText(draft.note, 0, 3000) && isText(draft.url, 0, 2000) && isText(draft.actualMinutes, 0, 20) && typeof draft.closeMilestone === 'boolean' && isDate(draft.updatedAt);
}
function validProfileNote(note, state) {
  if (!isObject(note) || !isId(note.id) || !isText(note.text, 3, 2000) || !['fact', 'hypothesis'].includes(note.kind) || !isDate(note.createdAt) || !isObject(note.source) || !isId(note.source.id)) return false;
  return note.source.type === 'answer' ? Object.hasOwn(state.questionnaire.answers, note.source.id) : note.source.type === 'journal' && state.journal.some(entry => isObject(entry) && entry.id === note.source.id);
}
export function validLegacyState(value) {
  if (!isObject(value) || value.version !== 1 || !isDate(value.createdAt) || !isText(value.goal, 0, 160) || !Array.isArray(value.tasks) || !value.tasks.every(task => validTask(task, true)) || !unique(value.tasks.map(task => task.id)) || !Array.isArray(value.completions) || !value.completions.every(entry => validCompletion(entry, true)) || !unique(value.completions.map(entry => `${entry.day}:${entry.taskId}`)) || !validChecks(value.checks) || !Array.isArray(value.perks) || !value.perks.every(id => originalPerkIds.has(id)) || !unique(value.perks)) return false;
  return Object.keys(value.checks).length >= value.perks.length && (value.activeTitle === null || value.perks.includes(value.activeTitle));
}
export function migrateLegacy(value) {
  return upgradeState({ ...value, version: 2, legacyBase: Object.fromEntries(SKILLS.map(skill => [skill.id, skill.baseXp])),
    tasks: value.tasks.map(task => ({ ...task, routeId: null, chapterId: null, kind: 'daily', projectId: null })),
    completions: value.completions.map(entry => ({ ...entry, routeId: null, chapterId: null, plannedMinutes: null, actualMinutes: null, durationSource: null, kind: 'daily', projectId: null })),
    questionnaire: { version: QUESTIONNAIRE_VERSION, answers: {}, lastQuestion: 'Q01', mode: 'starter' }, profile: null, chapters: [], attempts: [], journal: [], projects: [], selectedProjectId: null, profileNotes: [], assistantReceipts: [], revision: 0 });
}
export function validState(value) {
  if (value?.version === 2 && value.dailyLoop !== undefined) return false;
  if (isObject(value) && value.discoveryProfile !== undefined && !validDiscoveryProfile(value.discoveryProfile)) return false;
  if (isObject(value) && value.assessments !== undefined && !validAssessments(value.assessments)) return false;
  if (isObject(value) && value.life !== undefined && !validLife(value.life)) return false;
  if (isObject(value) && value.character !== undefined && !validCharacter(value.character)) return false;
  if (!isObject(value) || ![2, 3].includes(value.version) || !isDate(value.createdAt) || !isText(value.goal, 0, 160) || !Array.isArray(value.tasks) || !value.tasks.every(task => validTask(task)) || !unique(value.tasks.map(task => task.id)) || !Array.isArray(value.completions) || !value.completions.every(entry => validCompletion(entry)) || !unique(value.completions.map(entry => `${entry.day}:${entry.taskId}`)) || !validChecks(value.checks) || !Array.isArray(value.perks) || !value.perks.every(id => perkIds.has(id)) || !unique(value.perks)) return false;
  if (!validActivityAwards(value.activityAwards === undefined ? [] : value.activityAwards, value.activityProfileId === undefined ? `profile:${value.createdAt}` : value.activityProfileId)) return false;
  if (!isObject(value.legacyBase) || Object.keys(value.legacyBase).length !== SKILLS.length || !SKILLS.every(skill => Number.isInteger(value.legacyBase[skill.id]) && value.legacyBase[skill.id] >= 0) || value.activeTitle !== null && !value.perks.includes(value.activeTitle)) return false;
  const questionnaire = value.questionnaire;
  if (!isObject(questionnaire) || questionnaire.version !== QUESTIONNAIRE_VERSION || !isObject(questionnaire.answers) || !questionIds.has(questionnaire.lastQuestion) || !['starter', 'full'].includes(questionnaire.mode) || !Object.entries(questionnaire.answers).every(([id, answer]) => questionIds.has(id) && validAnswer(answer) && (id === 'Q05' || answer.minimumMinutes === null && answer.comfortableMinutes === null) && (['Q02', 'Q17', 'Q21'].includes(id) || answer.tags.length === 0) && (id !== 'Q02' || answer.tags.length <= 1) && (id !== 'Q21' || answer.tags.length <= 2))) return false;
  if (value.profile !== null && !validProfile(value.profile) || !Array.isArray(value.chapters) || !Array.isArray(value.attempts) || !Array.isArray(value.journal)) return false;
  const projects = value.projects === undefined ? [] : value.projects;
  if (!Array.isArray(projects) || !projects.every(validProject) || !unique(projects.map(project => project.id))) return false;
  if (value.projectStepDrafts !== undefined && (!isObject(value.projectStepDrafts) || !Object.entries(value.projectStepDrafts).every(([taskId, draft]) => {
    const task = value.tasks.find(item => item.id === taskId);
    return task?.projectId && validProjectStepDraft(draft) && (!draft.closeMilestone || !!task.milestoneId) && !(task.kind === 'once' && value.completions.some(entry => entry.taskId === taskId && entry.variant !== 'minimum'));
  }))) return false;
  if (Object.hasOwn(value, 'revision') && (!Number.isInteger(value.revision) || value.revision < 0) || Object.hasOwn(value, 'selectedProjectId') && value.selectedProjectId !== null && !projects.some(project => project.id === value.selectedProjectId)) return false;
  if (Object.hasOwn(value, 'profileNotes') && (!Array.isArray(value.profileNotes) || !value.profileNotes.every(note => validProfileNote(note, value)) || !unique(value.profileNotes.map(note => note.id)))) return false;
  if (Object.hasOwn(value, 'assistantReceipts') && (!Array.isArray(value.assistantReceipts) || !value.assistantReceipts.every(id => isText(id, 1, 200)) || !unique(value.assistantReceipts))) return false;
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
  if (value.journal.some(entry => entry.attempt && (!projects.some(project => project.id === entry.attempt.projectId) || entry.completionKey && (entry.completionKey !== `${entry.day}:${entry.attempt.taskId}` || value.completions.some(completion => `${completion.day}:${completion.taskId}` === entry.completionKey && completion.projectId !== entry.attempt.projectId))))) return false;
  if (value.journal.some(note => {
    const completion = value.completions.find(entry => `${entry.day}:${entry.taskId}` === note.completionKey);
    if (completion?.projectId && (completion.variant === 'minimum') !== (note.attempt?.variant === 'minimum')) return true;
    return completion && (completion.actualMinutes !== note.actualMinutes || completion.durationSource !== note.durationSource || completion.routeId !== note.routeId);
  })) return false;
  if (value.tasks.some(task => task.scheduleHistory?.some(version => version.projectId && !projects.some(project => project.id === version.projectId)))) return false;
  const linkedItems = [...value.tasks, ...value.completions];
  if (linkedItems.some(item => item.chapterId && !value.chapters.some(chapter => chapter.id === item.chapterId && chapter.routeId === item.routeId))) return false;
  if (linkedItems.some(item => item.projectId && (item.routeId || item.chapterId || !projects.some(project => project.id === item.projectId)))) return false;
  if (linkedItems.some(item => item.milestoneId && !projects.some(project => project.id === item.projectId && project.milestones?.some(milestone => milestone.id === item.milestoneId)))) return false;
  if (projects.some(project => project.milestones?.some(milestone => milestone.completedAt && !value.completions.some(entry => entry.projectId === project.id && entry.milestoneId === milestone.id && `${entry.day}:${entry.taskId}` === milestone.completionKey && entry.completedAt === milestone.completedAt)))) return false;
  const onceIds = new Set(linkedItems.filter(item => item.kind === 'once').map(item => item.taskId || item.id));
  if ([...onceIds].some(id => value.completions.filter(entry => entry.taskId === id && entry.variant !== 'minimum').length > 1)) return false;
  if (value.completions.some(entry => entry.projectId && !value.journal.some(note => note.completionKey === `${entry.day}:${entry.taskId}`))) return false;
  if (value.perks.some(id => {
    const route = ROUTES.find(item => item.perk.id === id);
    return route && !value.chapters.some(chapter => chapter.routeId === route.id && chapter.review);
  })) return false;
  if (value.version === 3 && !validDailyLoop(value.dailyLoop, value)) return false;
  return developmentPoints(value) >= 0;
}

export function loadProgress(storage, now = new Date()) {
  let state;
  try {
    const currentRaw = storage.getItem(STORAGE_KEY);
    if (currentRaw !== null) {
      state = JSON.parse(currentRaw);
      if (!validState(state)) throw new Error('Unsupported saved state');
      return { state: upgradeState(state), persistent: true, safeToSave: true, error: '', migrated: false };
    }
    const v2Raw = storage.getItem(V2_STORAGE_KEY);
    if (v2Raw !== null) {
      const previous = JSON.parse(v2Raw);
      if (!validState(previous)) throw new Error('Unsupported v2 state');
      state = upgradeState(previous);
    } else {
      const oldRaw = storage.getItem(LEGACY_STORAGE_KEY);
      if (oldRaw === null) return { state: initialState(now), persistent: true, safeToSave: true, error: '', migrated: false };
      const previous = JSON.parse(oldRaw);
      if (!validLegacyState(previous)) throw new Error('Unsupported legacy state');
      state = migrateLegacy(previous);
    }
    if (!validState(state)) throw new Error('Migration rejected');
  } catch {
    return { state: initialState(now), persistent: false, safeToSave: false, error: 'Не удалось прочитать сохранение. Изменения останутся в открытой вкладке; прежние данные не перезаписаны. Можно восстановить резервную копию.', migrated: false };
  }
  const saved = saveProgress(storage, state);
  return { state, persistent: saved.ok, safeToSave: true, error: saved.error, migrated: true };
}
export function saveProgress(storage, state) {
  if (!validState(state)) return { ok: false, error: 'Сохранение не прошло проверку. Предыдущее состояние не изменено.' };
  try { storage.setItem(STORAGE_KEY, JSON.stringify(upgradeState(state))); return { ok: true, error: '' }; }
  catch { return { ok: false, error: 'Не удалось сохранить прогресс. Пока не закрывай эту вкладку; можно скачать резервную копию.' }; }
}
export function exportBackup(state, now = new Date()) {
  return JSON.stringify({ format: 'lichnoe-delo', exportedAt: new Date(now).toISOString(), state: upgradeState(state) }, null, 2);
}
export function parseBackup(text) {
  try {
    if (typeof text !== 'string') throw new Error('Invalid backup text');
    const data = JSON.parse(text);
    const rawState = isObject(data) && data.format === 'lichnoe-delo' ? data.state : data;
    const state = validLegacyState(rawState) ? migrateLegacy(rawState) : rawState;
    if (!validState(state)) throw new Error('Unsupported backup');
    return { ok: true, state: upgradeState(state), message: 'Копия проверена. После восстановления она заменит текущий профиль.' };
  } catch { return { ok: false, state: null, message: 'Не удалось проверить копию. Нужен корректный JSON «Личного дела» версии 1, 2 или 3. Текущий профиль не изменён.' }; }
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
