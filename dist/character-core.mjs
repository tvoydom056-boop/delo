import { CHARACTER_ATTRIBUTES, CHARACTER_SKILLS } from './character-catalog.mjs';
import { assessmentSkillRatings, assessmentRun } from './assessment-core.mjs';
import { discoveryStrength, validDiscoveryProfile } from './discovery-core.mjs';
import { projectAttemptView } from './attempt-core.mjs';

const skillIds = new Set(CHARACTER_SKILLS.map(skill => skill.id));
const sourceTypes = ['answer', 'rating', 'assessment', 'journal', 'test', 'profile'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.length <= max;
const id = value => text(value, 1, 100) && !['__proto__', 'constructor', 'prototype'].includes(value) && !/[\u0000-\u001f\u007f]/u.test(value);
const unique = values => new Set(values).size === values.length;
const keys = (value, allowed) => object(value) && Object.keys(value).every(key => allowed.includes(key));
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
const instant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/u.test(value) && date(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
const url = value => { if (value === '') return true; if (!text(value, 1, 2000)) return false; try { return ['http:', 'https:'].includes(new URL(value).protocol); } catch { return false; } };
const sourceValid = source => keys(source, ['type', 'id']) && sourceTypes.includes(source.type) && id(source.id) && (source.type !== 'rating' || skillIds.has(source.id)) && (source.type !== 'profile' || source.id === 'example');
const completionKey = entry => `${entry.day}:${entry.taskId}`;
const resultKey = value => typeof value === 'string' && value.length <= 220 && date(value.slice(0, 10)) && value[10] === ':' && id(value.slice(11));
const ratingValid = rating => keys(rating, ['value', 'example', 'updatedAt', 'origin']) && (rating.origin === undefined || rating.origin === 'conversation') && (rating.value === null || Number.isInteger(rating.value) && rating.value >= 1 && rating.value <= 5) && text(rating.example, 0, 1000) && instant(rating.updatedAt);
const assessmentValid = assessment => keys(assessment, ['id', 'title', 'date', 'result', 'url', 'skillIds']) && id(assessment.id) && text(assessment.title, 3, 160) && date(assessment.date) && text(assessment.result, 3, 6000) && url(assessment.url) && Array.isArray(assessment.skillIds) && assessment.skillIds.every(value => skillIds.has(value)) && unique(assessment.skillIds);
const hypothesisValid = hypothesis => keys(hypothesis, ['id', 'skillId', 'text', 'source', 'createdAt']) && id(hypothesis.id) && skillIds.has(hypothesis.skillId) && text(hypothesis.text, 3, 2000) && sourceValid(hypothesis.source) && instant(hypothesis.createdAt);

export function initialCharacter() {
  return { version: 1, ratings: {}, archetype: '', signatureSkill: null, focusSkill: null, assessments: [], hypotheses: [], trainingTasks: {}, resultLinks: {} };
}

export function characterModel(state) {
  const character = state.character === undefined ? initialCharacter() : state.character;
  const computed = assessmentSkillRatings(state);
  return Object.keys(computed).length ? { ...character, ratings: { ...character.ratings, ...computed } } : character;
}

export function validCharacter(character) {
  if (!keys(character, ['version', 'ratings', 'archetype', 'signatureSkill', 'focusSkill', 'assessments', 'hypotheses', 'trainingTasks', 'resultLinks']) || character.version !== 1 || !object(character.ratings) || !Object.entries(character.ratings).every(([skillId, rating]) => skillIds.has(skillId) && ratingValid(rating)) || !text(character.archetype, 0, 80) || character.signatureSkill !== null && !skillIds.has(character.signatureSkill) || character.focusSkill !== null && !skillIds.has(character.focusSkill)) return false;
  if (!Array.isArray(character.assessments) || !character.assessments.every(assessmentValid) || !unique(character.assessments.map(item => item.id)) || !Array.isArray(character.hypotheses) || !character.hypotheses.every(hypothesisValid) || !unique(character.hypotheses.map(item => item.id))) return false;
  return object(character.trainingTasks) && Object.entries(character.trainingTasks).every(([taskId, skillId]) => id(taskId) && skillIds.has(skillId)) && object(character.resultLinks) && Object.entries(character.resultLinks).every(([key, skillId]) => resultKey(key) && (skillId === null || skillIds.has(skillId)));
}

export function characterSourceExists(state, source) {
  if (!sourceValid(source)) return false;
  if (source.type === 'answer') return object(state.questionnaire?.answers) && Object.hasOwn(state.questionnaire.answers, source.id);
  if (source.type === 'rating') return Object.hasOwn(characterModel(state).ratings, source.id);
  if (source.type === 'test') return assessmentRun(state, source.id)?.completedAt != null;
  if (source.type === 'assessment') return Array.isArray(state.character?.assessments) && state.character.assessments.some(item => item.id === source.id);
  if (source.type === 'profile') return validDiscoveryProfile(state.discoveryProfile) && typeof state.discoveryProfile.answers.example?.text === 'string' && state.discoveryProfile.answers.example.text.trim().length > 0;
  return Array.isArray(state.journal) && state.journal.some(item => item.id === source.id);
}

export function characterTransition(state, action, now = new Date()) {
  const character = state.character === undefined ? initialCharacter() : state.character;
  const fail = message => ({ ok: false, character, message });
  if (!validCharacter(character) || !object(action)) return fail('Не удалось проверить данные персонажа. Прежнее состояние сохранено.');
  const timestamp = new Date(now);
  if (!Number.isFinite(timestamp.getTime())) return fail('Не удалось определить дату записи.');
  const recordedAt = timestamp.toISOString();
  const accept = (next, message) => validCharacter(next) ? { ok: true, character: next, message } : fail('Изменение персонажа не прошло проверку. Прежние данные сохранены.');
  switch (action.type) {
    case 'character-rate': {
      if (action.origin !== undefined && action.origin !== 'conversation') return fail('Неизвестный источник предварительной оценки.');
      if (!skillIds.has(action.skillId) || action.value !== null && (!Number.isInteger(action.value) || action.value < 1 || action.value > 5) || !text(action.example, 0, 1000)) return fail('Выбери самооценку от 1 до 5 или «пока не знаю» и пример до 1000 символов.');
      const rating = { value: action.value, example: action.example.trim(), updatedAt: recordedAt, ...(action.origin === 'conversation' ? { origin: 'conversation' } : {}) };
      return accept({ ...character, ratings: { ...character.ratings, [action.skillId]: rating } }, action.origin === 'conversation' ? 'Предварительная гипотеза по беседе сохранена.' : 'Самооценка сохранена. Она не начисляет XP.');
    }
    case 'character-profile': {
      const archetype = Object.hasOwn(action, 'archetype') ? action.archetype : character.archetype;
      const signatureSkill = Object.hasOwn(action, 'signatureSkill') ? action.signatureSkill : character.signatureSkill;
      const focusSkill = Object.hasOwn(action, 'focusSkill') ? action.focusSkill : character.focusSkill;
      if (!text(archetype, 0, 80) || signatureSkill !== null && !skillIds.has(signatureSkill) || focusSkill !== null && !skillIds.has(focusSkill)) return fail('Проверь название образа и выбранные навыки.');
      return accept({ ...character, archetype: archetype.trim(), signatureSkill, focusSkill }, 'Образ персонажа сохранён.');
    }
    case 'character-test': {
      const assessment = { id: action.id, title: typeof action.title === 'string' ? action.title.trim() : action.title, date: action.date, result: typeof action.result === 'string' ? action.result.trim() : action.result, url: typeof action.url === 'string' ? action.url.trim() : action.url, skillIds: Array.isArray(action.skillIds) ? [...action.skillIds] : action.skillIds };
      if (!assessmentValid(assessment)) return fail('Укажи название, дату, исходный результат, допустимую ссылку и связанные навыки.');
      const assessments = character.assessments.some(item => item.id === assessment.id) ? character.assessments.map(item => item.id === assessment.id ? assessment : item) : [...character.assessments, assessment];
      return accept({ ...character, assessments }, 'Исходный результат сохранён отдельно от игровых самооценок.');
    }
    case 'character-hypothesis': {
      const previous = character.hypotheses.find(item => item.id === action.id);
      const hypothesis = { id: action.id, skillId: action.skillId, text: typeof action.text === 'string' ? action.text.trim() : action.text, source: object(action.source) ? { ...action.source } : action.source, createdAt: previous?.createdAt || recordedAt };
      if (!hypothesisValid(hypothesis) || !characterSourceExists({ ...state, character }, hypothesis.source)) return fail('Для гипотезы нужен навык, текст и существующий ответ, самооценка, тест, запись журнала или конкретный удачный пример короткого профиля.');
      const hypotheses = previous ? character.hypotheses.map(item => item.id === hypothesis.id ? hypothesis : item) : [...character.hypotheses, hypothesis];
      return accept({ ...character, hypotheses }, 'Гипотеза сохранена с основанием. Её можно проверить практикой.');
    }
    case 'character-link-task': {
      if (!id(action.taskId) || !skillIds.has(action.skillId) || !state.tasks?.some(task => task.id === action.taskId)) return fail('Выбери существующее задание и навык.');
      const resultLinks = { ...character.resultLinks };
      for (const entry of state.completions || []) {
        if (entry.taskId !== action.taskId) continue;
        const key = completionKey(entry);
        if (!Object.hasOwn(resultLinks, key)) resultLinks[key] = character.trainingTasks[action.taskId] ?? null;
      }
      return accept({ ...character, resultLinks, trainingTasks: { ...character.trainingTasks, [action.taskId]: action.skillId } }, 'Будущая практика связана с навыком. Прошлые результаты сохранены.');
    }
    case 'character-link-result':
      if (!resultKey(action.completionKey) || !skillIds.has(action.skillId) || !state.completions?.some(entry => completionKey(entry) === action.completionKey)) return fail('Выбери существующее выполнение и навык.');
      return accept({ ...character, resultLinks: { ...character.resultLinks, [action.completionKey]: action.skillId } }, 'Сохранённый результат связан с навыком без повторного начисления XP.');
    default: return fail('Действие персонажа не найдено.');
  }
}

export function characterSummary(state) {
  const character = characterModel(state);
  const ratings = CHARACTER_SKILLS.filter(skill => Object.hasOwn(character.ratings, skill.id));
  const known = ratings.filter(skill => character.ratings[skill.id].value !== null);
  const testCount = known.filter(skill => character.ratings[skill.id].source === 'test').length;
  const conversationCount = known.filter(skill => character.ratings[skill.id].origin === 'conversation').length;
  const manualCount = known.length - testCount - conversationCount;
  const profileSource = conversationCount ? `по гипотезам из беседы${testCount ? ' и поведенческому опроснику' : ''}${manualCount ? ' и ручным самооценкам' : ''}` : testCount ? manualCount ? 'по поведенческому опроснику и ручным самооценкам' : 'по ответам поведенческого опросника' : 'по твоим самооценкам';
  const attributes = CHARACTER_ATTRIBUTES.map(attribute => {
    const members = known.filter(skill => skill.attributeId === attribute.id);
    const sources = new Set(members.map(skill => character.ratings[skill.id].source === 'test' ? 'test' : character.ratings[skill.id].origin === 'conversation' ? 'conversation' : 'manual'));
    return { id: attribute.id, name: attribute.name, score: members.length && sources.size === 1 ? Math.round(members.reduce((sum, skill) => sum + character.ratings[skill.id].value, 0) / members.length * 10) / 10 : null, known: members.length, total: 6 };
  });
  const strongSkills = known.filter(skill => character.ratings[skill.id].value >= 4).sort((a, b) => character.ratings[b.id].value - character.ratings[a.id].value).slice(0, 3).map(skill => ({ skillId: skill.id, value: character.ratings[skill.id].value, example: character.ratings[skill.id].example }));
  const suggestedArchetype = 'Образ уточняется';
  const archetypeReason = `Это предварительный рабочий образ, который выбираешь ты. Сейчас известно ${known.length} из 24 оценок ${profileSource}; они не назначают психологический тип. Образ и опору можно изменить.`;
  return { attributes, ratedCount: known.length, unknownCount: ratings.length - known.length, total: 24, strongSkills, suggestedArchetype, archetype: character.archetype || suggestedArchetype, archetypeReason };
}

export function characterProgress(state, skillId) {
  const character = state.character === undefined ? initialCharacter() : state.character;
  const seen = new Set();
  const results = skillIds.has(skillId) ? (state.completions || []).filter(entry => {
    if (entry.variant === 'minimum' || entry.purpose === 'habit') return false;
    const key = completionKey(entry);
    const linkedSkill = Object.hasOwn(character.resultLinks, key) ? character.resultLinks[key] : character.trainingTasks[entry.taskId];
    if (linkedSkill !== skillId || seen.has(key)) return false;
    seen.add(key); return true;
  }).map(entry => ({ ...entry, key: completionKey(entry), journal: (state.journal || []).find(note => note.completionKey === completionKey(entry)) || null })).sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt)) : [];
  const count = results.length;
  return { count, xp: results.reduce((sum, entry) => sum + entry.xp, 0), rank: 1 + Math.floor(count / 3), nextAt: (Math.floor(count / 3) + 1) * 3, results };
}

export function characterEvidence(state, skillId) {
  const raw = state.character === undefined ? initialCharacter() : state.character;
  const rating = raw.ratings[skillId] || null;
  const testRating = assessmentSkillRatings(state)[skillId] || null;
  const results = characterProgress(state, skillId).results;
  const linked = work => work.completionKey && Object.hasOwn(raw.resultLinks, work.completionKey) ? raw.resultLinks[work.completionKey] : work.skillId || (work.completionKey ? raw.trainingTasks[work.taskId] : null);
  const works = (state.journal || []).map(entry => projectAttemptView(state, entry)).filter(work => work && linked(work) === skillId);
  for (const result of results) {
    if (works.some(work => work.completionKey === result.key)) continue;
    works.push({ id: result.key, title: result.title, outcome: 'completed', completionKey: result.key, completionActive: true, cancelled: false, completionStatus: 'active', executionMode: 'unknown', doneCriteria: '', completedAt: result.completedAt, timestamp: result.completedAt, entry: result.journal || null });
  }
  works.sort((a, b) => Date.parse(b.timestamp || b.completedAt) - Date.parse(a.timestamp || a.completedAt));
  return { manual: rating && rating.origin !== 'conversation' ? rating : null, test: testRating, conversation: rating?.origin === 'conversation' ? rating : null, hypotheses: raw.hypotheses.filter(item => item.skillId === skillId), assessments: raw.assessments.filter(item => item.skillIds.includes(skillId)), works };
}

export function characterRecommendations(state, options = {}) {
  const character = characterModel(state);
  const project = state.projects?.find(item => item.id === (options.projectId || state.selectedProjectId) && item.status === 'active');
  const nextTask = state.tasks?.find(task => project && task.projectId === project.id && !(task.kind === 'once' && state.completions?.some(entry => entry.taskId === task.id)));
  const available = options.availableMinutes ?? nextTask?.minutes ?? 20;
  const minutes = Number.isInteger(available) && available >= 5 && available <= 180 ? available : 20;
  const strength = discoveryStrength(state), area = nextTask?.skillId || null;
  const preferred = [nextTask && character.trainingTasks[nextTask.id], strength?.skillId, character.focusSkill, character.signatureSkill].filter(id => skillIds.has(id));
  const eligible = CHARACTER_SKILLS.filter(skill => skill.minutes <= minutes && (!area || skill.areaId === area));
  const candidates = [...preferred.filter(id => eligible.some(skill => skill.id === id)), ...eligible.map(skill => skill.id)].filter((id, index, all) => all.indexOf(id) === index).slice(0, 4);
  return candidates.map(skillId => {
    const skill = CHARACTER_SKILLS.find(item => item.id === skillId);
    const reason = project ? `Вариант для пробы по делу «${project.title}» в доступные ${minutes} мин. Можно выбрать другой шаг.` : skillId === strength?.skillId ? 'Ты выбрал эту возможную опору в коротком профиле. Проверь её небольшим делом.' : skillId === character.focusSkill ? 'Ты выбрал этот навык фокусом развития. Проверь его на небольшом действии.' : 'Вариант для пробы из каталога. Это предложение, а не вывод о твоей способности.';
    return { skillId, title: skill.name, reason, practice: skill.practice, areaId: skill.areaId, minutes: skill.minutes };
  });
}
