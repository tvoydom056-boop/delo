import { CHARACTER_SKILLS } from './character-catalog.mjs';

export const DISCOVERY_FIELDS = ['interests', 'example', 'obstacle'];
const fieldNames = { interests: 'Что интересно', example: 'Удачный пример', obstacle: 'Что мешает сейчас' };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => object(value) && Object.keys(value).every(key => allowed.includes(key));
const text = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.length <= max;
const instant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/u.test(value) && Number.isFinite(Date.parse(value)) && Number.isFinite(Date.parse(`${value.slice(0, 10)}T12:00:00Z`)) && new Date(`${value.slice(0, 10)}T12:00:00Z`).toISOString().slice(0, 10) === value.slice(0, 10);
const skillExists = id => id === null || CHARACTER_SKILLS.some(skill => skill.id === id);

export function initialDiscoveryProfile() {
  return { version: 1, questionsVersion: 1, answers: {}, cursor: 'interests', status: 'draft', strength: null };
}

export function validDiscoveryProfile(value) {
  if (!keys(value, ['version', 'questionsVersion', 'answers', 'cursor', 'status', 'strength']) || value.version !== 1 || value.questionsVersion !== 1 || !DISCOVERY_FIELDS.includes(value.cursor) || !['draft', 'ready', 'skipped'].includes(value.status) || !keys(value.answers, DISCOVERY_FIELDS)) return false;
  if (!Object.values(value.answers).every(answer => keys(answer, ['text', 'updatedAt']) && text(answer.text, 1, 2000) && instant(answer.updatedAt))) return false;
  const strength = value.strength;
  return strength === null || keys(strength, ['name', 'skillId', 'sourceId', 'updatedAt']) && text(strength.name, 1, 80) && skillExists(strength.skillId) && instant(strength.updatedAt) && (strength.sourceId === null || DISCOVERY_FIELDS.includes(strength.sourceId) && Object.hasOwn(value.answers, strength.sourceId));
}

export function discoveryTransition(state, action, now = new Date()) {
  const discoveryProfile = state.discoveryProfile === undefined ? initialDiscoveryProfile() : state.discoveryProfile;
  const fail = message => ({ ok: false, discoveryProfile, message });
  if (!validDiscoveryProfile(discoveryProfile) || !object(action)) return fail('Не удалось проверить короткий профиль. Прежние ответы сохранены.');
  const timestamp = new Date(now);
  if (!Number.isFinite(timestamp.getTime())) return fail('Не удалось определить дату записи.');
  const updatedAt = timestamp.toISOString();
  const accept = (next, message) => validDiscoveryProfile(next) ? { ok: true, discoveryProfile: next, message } : fail('Изменение профиля не прошло проверку. Прежние ответы сохранены.');
  switch (action.type) {
    case 'discovery-save-answer': {
      if (!keys(action, ['type', 'field', 'text', 'cursor', 'finish']) || !DISCOVERY_FIELDS.includes(action.field) || !text(action.text, 0, 2000) || action.cursor !== undefined && !DISCOVERY_FIELDS.includes(action.cursor) || action.finish !== undefined && typeof action.finish !== 'boolean') return fail('Проверь ответ: до 2000 символов или оставь поле пустым.');
      const answers = { ...discoveryProfile.answers }, answer = action.text.trim();
      if (answer) answers[action.field] = { text: answer, updatedAt };
      else delete answers[action.field];
      const strength = !answer && discoveryProfile.strength?.sourceId === action.field ? { ...discoveryProfile.strength, sourceId: null } : discoveryProfile.strength;
      return accept({ ...discoveryProfile, answers, strength, cursor: action.cursor || action.field, status: action.finish ? 'ready' : 'draft' }, action.finish ? 'Короткий профиль сохранён. Ответы можно изменить.' : answer ? 'Ответ сохранён.' : 'Вопрос оставлен открытым.');
    }
    case 'discovery-view':
      if (!keys(action, ['type', 'cursor']) || !DISCOVERY_FIELDS.includes(action.cursor)) return fail('Этот вопрос не найден.');
      return accept({ ...discoveryProfile, cursor: action.cursor }, 'Можно вернуться к ответу.');
    case 'discovery-finish':
      if (!keys(action, ['type', 'skipped']) || typeof action.skipped !== 'boolean') return fail('Проверь завершение короткого входа.');
      return accept({ ...discoveryProfile, status: action.skipped ? 'skipped' : 'ready' }, action.skipped ? 'Можно сразу выбрать дело. К профилю можно вернуться позже.' : 'Короткий профиль сохранён. Ответы можно изменить.');
    case 'discovery-select-strength': {
      if (!keys(action, ['type', 'name', 'skillId', 'sourceId']) || !text(action.name, 0, 80) || !skillExists(action.skillId) || action.sourceId !== null && (!DISCOVERY_FIELDS.includes(action.sourceId) || !Object.hasOwn(discoveryProfile.answers, action.sourceId))) return fail('Выбери опору и одно из сохранённых оснований либо оставь основание неизвестным.');
      const name = action.name.trim() || CHARACTER_SKILLS.find(skill => skill.id === action.skillId)?.name || '';
      const strength = name ? { name, skillId: action.skillId, sourceId: action.sourceId, updatedAt } : null;
      return accept({ ...discoveryProfile, strength, status: 'ready' }, strength ? 'Возможная опора выбрана. Её можно проверить небольшим делом.' : 'Опору можно выбрать позже.');
    }
    default: return fail('Действие короткого профиля не найдено.');
  }
}

export function discoveryStrength(state) {
  const profile = state.discoveryProfile;
  if (!validDiscoveryProfile(profile) || !profile.strength) return null;
  const strength = profile.strength;
  return { name: strength.name, skillId: strength.skillId, source: strength.sourceId ? `Короткий профиль · ${fieldNames[strength.sourceId].toLocaleLowerCase('ru')}` : 'Выбрано тобой · основание пока не записано', sourceId: strength.sourceId, updatedAt: strength.updatedAt };
}

export function discoverySummary(state) {
  const profile = validDiscoveryProfile(state.discoveryProfile) ? state.discoveryProfile : initialDiscoveryProfile();
  return { status: profile.status, cursor: profile.cursor, answeredCount: Object.keys(profile.answers).length, answers: DISCOVERY_FIELDS.filter(field => Object.hasOwn(profile.answers, field)).map(field => ({ field, label: fieldNames[field], ...profile.answers[field] })), strength: discoveryStrength({ discoveryProfile: profile }) };
}
