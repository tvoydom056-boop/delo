import { LIFE_SPHERES, LIFE_INTERESTS } from './life-catalog.mjs';
import { assessmentInterestProfile } from './assessment-core.mjs';

const sphereIds = LIFE_SPHERES.map(sphere => sphere.id);
const interestIds = LIFE_INTERESTS.map(interest => interest.id);
const modes = ['unselected', 'support', 'later'];
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.length <= max;
const id = value => text(value, 1, 100) && !['__proto__', 'constructor', 'prototype'].includes(value) && !/[\u0000-\u001f\u007f]/u.test(value);
const exact = (value, names) => object(value) && Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
const unique = values => new Set(values).size === values.length;
const score = value => value === null || Number.isInteger(value) && value >= 0 && value <= 10;
const rating = value => value === null || Number.isInteger(value) && value >= 1 && value <= 5;
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value) && Number.isFinite(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value;
const instant = value => value === null || typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/u.test(value) && date(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
const keyOf = completion => `${completion.day}:${completion.taskId}`;
const lifeOf = state => state.life === undefined ? initialLife() : state.life;
const dayKey = now => {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Baku', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(now));
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type).value).join('-');
};
const areaValid = area => exact(area, ['name', 'score', 'target', 'importance', 'note', 'intent', 'mode', 'updatedAt']) && text(area.name, 0, 80) && score(area.score) && score(area.target) && rating(area.importance) && text(area.note, 0, 1000) && text(area.intent, 0, 1000) && modes.includes(area.mode) && instant(area.updatedAt);
const interestValid = interest => (exact(interest, ['value', 'note', 'updatedAt']) || exact(interest, ['value', 'note', 'updatedAt', 'origin']) && interest.origin === 'conversation') && rating(interest.value) && text(interest.note, 0, 1000) && instant(interest.updatedAt);
const snapshotValid = snapshot => exact(snapshot, ['id', 'day', 'scaleVersion', 'areas', 'focusSphere']) && id(snapshot.id) && date(snapshot.day) && snapshot.scaleVersion === 1 && (snapshot.focusSphere === null || sphereIds.includes(snapshot.focusSphere)) && Array.isArray(snapshot.areas) && snapshot.areas.length === sphereIds.length && unique(snapshot.areas.map(area => area?.id)) && snapshot.areas.every(area => exact(area, ['id', 'name', 'score', 'target']) && sphereIds.includes(area.id) && text(area.name, 1, 80) && score(area.score) && score(area.target));

export function initialLife() {
  return {
    version: 1,
    areas: Object.fromEntries(sphereIds.map(sphereId => [sphereId, { name: '', score: null, target: null, importance: null, note: '', intent: '', mode: 'unselected', updatedAt: null }])),
    interests: Object.fromEntries(interestIds.map(interestId => [interestId, { value: null, note: '', updatedAt: null }])),
    focus: null, projectAreas: {}, snapshots: [],
  };
}

export function validLife(life) {
  if (!exact(life, ['version', 'areas', 'interests', 'focus', 'projectAreas', 'snapshots']) || life.version !== 1 || !exact(life.areas, sphereIds) || !Object.values(life.areas).every(areaValid) || !exact(life.interests, interestIds) || !Object.values(life.interests).every(interestValid)) return false;
  if (life.focus !== null && (!exact(life.focus, ['sphereId', 'projectId', 'reviewOn']) || !sphereIds.includes(life.focus.sphereId) || life.focus.projectId !== null && !id(life.focus.projectId) || life.focus.reviewOn !== null && !date(life.focus.reviewOn))) return false;
  return object(life.projectAreas) && Object.entries(life.projectAreas).every(([projectId, sphereId]) => id(projectId) && sphereIds.includes(sphereId)) && Array.isArray(life.snapshots) && life.snapshots.length <= 200 && life.snapshots.every(snapshotValid) && unique(life.snapshots.map(snapshot => snapshot.id));
}

export function lifeTransition(state, action, now = new Date()) {
  const life = lifeOf(state);
  const fail = message => ({ ok: false, life, message });
  if (!validLife(life) || !object(action)) return fail('Не удалось проверить карту жизни. Прежние данные сохранены.');
  const recorded = new Date(now);
  if (!Number.isFinite(recorded.getTime())) return fail('Не удалось определить дату записи.');
  const timestamp = recorded.toISOString();
  const accept = (next, message) => validLife(next) ? { ok: true, life: next, message } : fail('Изменение карты жизни не прошло проверку. Прежние данные сохранены.');
  switch (action.type) {
    case 'life-rate': {
      if (!sphereIds.includes(action.sphereId)) return fail('Выбери одну из восьми сфер жизни.');
      const area = { ...life.areas[action.sphereId], updatedAt: timestamp };
      for (const field of ['name', 'score', 'target', 'importance', 'note', 'intent', 'mode']) if (Object.hasOwn(action, field)) area[field] = typeof action[field] === 'string' ? action[field].trim() : action[field];
      if (!areaValid(area)) return fail('Оценки и желаемое — от 0 до 10, важность — от 1 до 5, либо «пока не знаю». Проверь название и текст.');
      return accept({ ...life, areas: { ...life.areas, [action.sphereId]: area } }, 'Твоё впечатление о сфере сохранено. Это не оценка способностей.');
    }
    case 'life-interest': {
      if (action.origin !== undefined && action.origin !== 'conversation') return fail('Неизвестный источник предварительного интереса.');
      if (!interestIds.includes(action.interestId)) return fail('Выбери направление интереса.');
      const interest = { ...life.interests[action.interestId], updatedAt: timestamp }; delete interest.origin;
      if (action.origin === 'conversation') interest.origin = 'conversation';
      for (const field of ['value', 'note']) if (Object.hasOwn(action, field)) interest[field] = typeof action[field] === 'string' && field === 'note' ? action[field].trim() : action[field];
      if (!interestValid(interest)) return fail('Отметь интерес от 1 до 5 или оставь неизвестным. Заметка — до 1000 символов.');
      return accept({ ...life, interests: { ...life.interests, [action.interestId]: interest } }, 'Интерес сохранён отдельно от самооценки навыков.');
    }
    case 'life-focus': {
      if (action.sphereId === null) return accept({ ...life, focus: null }, 'Фокус снят. Твои цели и результаты сохранены.');
      const projectId = action.projectId === undefined ? null : action.projectId;
      const reviewOn = action.reviewOn === undefined ? null : action.reviewOn;
      if (!sphereIds.includes(action.sphereId) || projectId !== null && (!id(projectId) || !(state.projects || []).some(project => project.id === projectId && project.status === 'active')) || reviewOn !== null && !date(reviewOn)) return fail('Выбери сферу, действующее дело и дату пересмотра либо оставь дело и дату пустыми.');
      const focus = { sphereId: action.sphereId, projectId, reviewOn };
      const projectAreas = projectId === null ? life.projectAreas : { ...life.projectAreas, [projectId]: action.sphereId };
      return accept({ ...life, focus, projectAreas }, 'Фокус этапа сохранён. Дата пересмотра не является сроком со штрафом.');
    }
    case 'life-link-project': {
      if (!id(action.projectId) || !(state.projects || []).some(project => project.id === action.projectId) || action.sphereId !== null && !sphereIds.includes(action.sphereId)) return fail('Выбери существующее дело и сферу жизни.');
      const projectAreas = { ...life.projectAreas };
      if (action.sphereId === null) delete projectAreas[action.projectId]; else projectAreas[action.projectId] = action.sphereId;
      const focus = life.focus?.projectId === action.projectId && life.focus.sphereId !== action.sphereId ? { ...life.focus, projectId: null } : life.focus;
      return accept({ ...life, projectAreas, focus }, action.sphereId === null ? 'Связь дела со сферой убрана. История дела сохранена.' : 'Дело связано со сферой.');
    }
    case 'life-snapshot': {
      if (!id(action.id) || life.snapshots.some(snapshot => snapshot.id === action.id)) return fail('Для снимка нужен новый уникальный идентификатор.');
      if (life.snapshots.length >= 200) return fail('Уже сохранено 200 снимков. Скачай резервную копию; прежняя история не удалена.');
      const snapshot = { id: action.id, day: dayKey(recorded), scaleVersion: 1, areas: LIFE_SPHERES.map(sphere => { const area = life.areas[sphere.id]; return { id: sphere.id, name: area.name || sphere.name, score: area.score, target: area.target }; }), focusSphere: life.focus?.sphereId || null };
      return accept({ ...life, snapshots: [...life.snapshots, snapshot] }, 'Снимок колеса сохранён с текущими названиями и неизвестными значениями.');
    }
    default: return fail('Действие карты жизни не найдено.');
  }
}

export function lifeSphere(state, sphereId) {
  const sphere = LIFE_SPHERES.find(item => item.id === sphereId);
  if (!sphere) return null;
  const area = lifeOf(state).areas[sphereId];
  return { ...sphere, ...area, name: area.name || sphere.name };
}

export function lifeInterests(state) {
  const computed = assessmentInterestProfile(state);
  if (computed) return computed;
  const life = lifeOf(state);
  return LIFE_INTERESTS.map(interest => ({ ...interest, ...life.interests[interest.id] }));
}

export function lifeGoal(state, sphereId, now = new Date()) {
  const life = lifeOf(state), projects = state.projects || [];
  const focusProject = life.focus?.sphereId === sphereId ? projects.find(project => project.id === life.focus.projectId) : null;
  const selectedProject = projects.find(project => project.id === state.selectedProjectId && life.projectAreas[project.id] === sphereId);
  const project = sphereIds.includes(sphereId) ? focusProject || selectedProject || projects.find(project => project.status === 'active' && life.projectAreas[project.id] === sphereId) || null : null;
  if (!project) return { project: null, nextTask: null, completedCount: 0, taskCount: 0, latestResult: null };
  const tasks = (state.tasks || []).filter(task => task.projectId === project.id);
  const completions = state.completions || [], today = dayKey(now);
  const completed = task => {
    const once = task.kind === 'once' || completions.some(entry => entry.taskId === task.id && entry.kind === 'once');
    return completions.some(entry => entry.taskId === task.id && (once || entry.day === today));
  };
  const currentMilestone = project.milestones?.find(milestone => !milestone.completedAt);
  const availableTasks = project.status === 'active' ? tasks.filter(task => (!task.createdDay || task.createdDay <= today) && !completed(task) && (!task.milestoneId || task.milestoneId === currentMilestone?.id)) : [];
  const nextTask = availableTasks.find(task => state.projectStepDrafts?.[task.id]) || availableTasks[0] || null;
  const latest = completions.filter(entry => entry.projectId === project.id).slice().sort((a, b) => Date.parse(b.completedAt) - Date.parse(a.completedAt))[0];
  const latestResult = latest ? { ...latest, key: keyOf(latest), journal: (state.journal || []).find(entry => entry.completionKey === keyOf(latest)) || null } : null;
  return { project, nextTask, completedCount: tasks.filter(completed).length, taskCount: tasks.length, latestResult };
}
