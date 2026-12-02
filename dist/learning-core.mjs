export const LEARNING_KEY = 'lichnoe-delo.learning.v1';
export const LEARNING_BACKUP_KEY = 'lichnoe-delo.learning.previous.v1';
export const LEARNING_CASES = [
  { id: 'js-immutable-updates', lessonId: 'js-immutable-updates', title: 'Дело о перепутанных задачах', finaleLessonId: 'js-this-prototypes', moduleLessonId: 'js-this-prototypes', assignmentId: 'js-data', minutes: 40, evenings: 5, pilotDays: 14 },
  { id: 'http-race-cancel', lessonId: 'http-race-cancel', title: 'Дело о запоздавшем ответе', finaleLessonId: 'http-crud-contract', moduleLessonId: 'http-crud-contract', assignmentId: 'async-http', minutes: 40, evenings: 5, pilotDays: 14 },
  { id: 'ts-unknown-boundary', lessonId: 'ts-unknown-boundary', title: 'Дело о чужих данных', finaleLessonId: 'ts-migration', moduleLessonId: 'ts-migration', assignmentId: 'typescript', minutes: 40, evenings: 5, pilotDays: 14 },
];

const COURSE_ID = 'frontend-zero-middle';
const steps = ['lesson', 'practice', 'review'];
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const knownCase = id => LEARNING_CASES.some(item => item.id === id);
const stamp = now => new Date(now).toISOString();
const rewardKey = (assignmentId, revision) => `${COURSE_ID}:${assignmentId}:${revision}`;
const rewardXp = state => Object.keys(state.rewards).length * 20;

export function initialLearning(now = new Date()) {
  const updatedAt = stamp(now);
  return { version: 1, selectedCaseId: 'js-immutable-updates', updatedAt,
    cases: Object.fromEntries(LEARNING_CASES.map(item => [item.id, { step: 'lesson', draft: '', hinted: false, updatedAt }])), rewards: {} };
}

export function validLearning(value) {
  if (!object(value) || value.version !== 1 || !knownCase(value.selectedCaseId) || !date(value.updatedAt) || !object(value.cases) || !object(value.rewards)) return false;
  if (Object.keys(value.cases).length !== LEARNING_CASES.length || !LEARNING_CASES.every(item => {
    const entry = value.cases[item.id];
    return object(entry) && steps.includes(entry.step) && typeof entry.draft === 'string' && entry.draft.length <= 5000 && typeof entry.hinted === 'boolean' && date(entry.updatedAt);
  })) return false;
  return Object.keys(value.rewards).length <= 100 && Object.entries(value.rewards).every(([key, receipt]) => object(receipt) && receipt.courseId === COURSE_ID && LEARNING_CASES.some(item => item.assignmentId === receipt.assignmentId) && Number.isSafeInteger(receipt.revision) && receipt.revision > 0 && key === rewardKey(receipt.assignmentId, receipt.revision) && date(receipt.generatedAt) && date(receipt.awardedAt));
}

export function learningTransition(state, action, now = new Date()) {
  const reject = message => ({ ok: false, state, message });
  if (!validLearning(state) || !object(action) || !knownCase(action.caseId)) return reject('Учебное дело не найдено.');
  const updatedAt = stamp(now), previous = state.cases[action.caseId];
  let entry = previous, selectedCaseId = state.selectedCaseId;
  if (action.type === 'select-case') selectedCaseId = action.caseId;
  else if (action.type === 'set-step' && steps.includes(action.step)) entry = { ...previous, step: action.step, updatedAt };
  else if (action.type === 'save-draft' && typeof action.draft === 'string' && action.draft.length <= 5000) entry = { ...previous, draft: action.draft, updatedAt };
  else if (action.type === 'use-hint') entry = { ...previous, hinted: true, updatedAt };
  else return reject('Проверь шаг и черновик учебного дела.');
  return { ok: true, state: { ...state, selectedCaseId, updatedAt, cases: { ...state.cases, [action.caseId]: entry } }, message: 'Учебное дело сохранено.' };
}

function currentEvidence(item, { progress, course, core }) {
  const available = course?.courseId === COURSE_ID && Array.isArray(course.lessons) && Array.isArray(course.assignments) && typeof core?.completed === 'function' && typeof core?.reportPassed === 'function' && object(progress);
  const assignment = available ? course.assignments.find(entry => entry.id === item.assignmentId) : null;
  const lesson = available ? course.lessons.find(entry => entry.id === item.lessonId) : null;
  const moduleLesson = available ? course.lessons.find(entry => entry.id === item.moduleLessonId) : null;
  const report = progress?.reports?.[item.assignmentId];
  let currentReportPassed = false, currentLessonCompleted = false, currentModuleCompleted = false;
  if (available && assignment && lesson && moduleLesson) {
    try {
      currentReportPassed = core.reportPassed(report, course.assignments, item.assignmentId) === true;
      currentLessonCompleted = core.completed(lesson, progress, course.assignments) === true;
      currentModuleCompleted = core.completed(moduleLesson, progress, course.assignments) === true;
    } catch { /* An unavailable or malformed BAT snapshot is not a passed check. */ }
  }
  const reportMode = report ? report.mode ?? 'legacy' : null;
  return { available: !!(available && assignment && lesson && moduleLesson), assignmentRevision: assignment?.revision ?? null, currentReportPassed, currentLessonCompleted, currentModuleCompleted, reportMode,
    evidenceKind: currentReportPassed ? reportMode === 'student' ? 'student-report' : 'legacy-report' : 'none' };
}

function transferEvidence(item, { progress, studyCore, studyPilot, now = new Date() }) {
  const result = { status: 'unavailable', label: 'Для этой темы ещё нет отложенной проверки.', correct: null, hinted: false };
  if (item.id !== 'js-immutable-updates') return result;
  const topic = studyPilot?.topics?.find(entry => entry.lessonId === item.lessonId);
  if (!topic?.transfer || typeof studyCore?.transferStatus !== 'function') return { ...result, label: 'Проверка BAT сейчас недоступна.' };
  const record = progress?.study?.transfers?.[item.lessonId];
  if (!record) return { ...result, status: 'new', label: 'Отсчёт начнётся после первой законченной карточки BAT.' };
  if (!date(record.startedAt) || record.revision !== topic.transfer.revision) return { ...result, status: 'stale', label: 'Нужна проверка текущей версии карточки BAT.' };
  const labels = { new: 'Проверка ещё не начата.', waiting: 'Новый пример откроется через семь дней после первой карточки.', due: 'Пора решить новый пример.', missed: 'Проверка доступна; рекомендуемое окно уже прошло.' };
  const status = studyCore.transferStatus(record, new Date(now));
  if (status !== 'answered') return { ...result, status, label: labels[status] || 'Состояние проверки неизвестно.' };
  if (!date(record.answeredAt)) return { ...result, status: 'stale', label: 'Дата самостоятельной проверки не подтверждена.' };
  const elapsed = Date.parse(record.answeredAt) - Date.parse(record.startedAt);
  const outcome = elapsed < 7 * 86400000 ? 'early' : elapsed >= 14 * 86400000 ? 'late' : record.correct === null ? 'unverified' : record.correct !== true ? 'failed' : record.hinted ? 'helped' : 'independent';
  return { status: outcome, label: { early: 'Записано раньше отложенной проверки.', late: 'Новый пример выполнен позже рекомендуемого окна.', unverified: 'Ответ сохранён; правильность не проверена.', failed: 'Новый пример пока не решён верно.', helped: 'Новый пример решён с подсказкой.', independent: 'Новый пример решён без открытой подсказки BAT.' }[outcome], correct: typeof record.correct === 'boolean' ? record.correct : null, hinted: record.hinted === true };
}

export function deriveLearning({ state, ...context }) {
  const cases = LEARNING_CASES.map(item => {
    const evidence = currentEvidence(item, context);
    const key = evidence.assignmentRevision === null ? null : rewardKey(item.assignmentId, evidence.assignmentRevision);
    const rewarded = !!(key && Object.hasOwn(state.rewards, key));
    const historicalOnly = Object.values(state.rewards).some(receipt => receipt.assignmentId === item.assignmentId) && !evidence.currentReportPassed;
    return { ...item, ...state.cases[item.id], ...evidence, rewarded, historicalOnly,
      recommendedStep: evidence.currentReportPassed ? 'review' : evidence.currentLessonCompleted ? 'practice' : 'lesson', transfer: transferEvidence(item, context) };
  });
  const selected = cases.find(item => item.id === state.selectedCaseId);
  return { available: cases.every(item => item.available), cases, selected, phase: selected.step, rewardXp: rewardXp(state) };
}

export function reconcileLearning(state, context) {
  let rewards = state.rewards;
  for (const item of LEARNING_CASES) {
    const evidence = currentEvidence(item, context);
    if (!evidence.currentReportPassed) continue;
    const key = rewardKey(item.assignmentId, evidence.assignmentRevision);
    if (Object.hasOwn(rewards, key)) continue;
    const report = context.progress.reports[item.assignmentId];
    rewards = { ...rewards, [key]: { courseId: COURSE_ID, assignmentId: item.assignmentId, revision: evidence.assignmentRevision, generatedAt: report.generatedAt, awardedAt: stamp(context.now ?? new Date()) } };
  }
  return rewards === state.rewards ? state : { ...state, rewards, updatedAt: stamp(context.now ?? new Date()) };
}

export function loadLearning(storage, now = new Date()) {
  try {
    const raw = storage.getItem(LEARNING_KEY);
    const state = raw === null ? initialLearning(now) : parseJSON(raw);
    if (!validLearning(state)) throw new Error('Неподдерживаемое учебное сохранение.');
    return { state, persistent: true, safeToSave: true, error: '' };
  } catch {
    return { state: initialLearning(now), persistent: false, safeToSave: false, error: 'Учебное сохранение не удалось прочитать. Исходные данные не перезаписаны; восстанови учебную копию.' };
  }
}

function parseJSON(text) {
  if (typeof text !== 'string' || new TextEncoder().encode(text).length > 1024 * 1024) throw new Error('Копия больше 1 МБ.');
  return JSON.parse(text, (key, value) => {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) throw new Error('Недопустимый ключ.');
    return value;
  });
}

function previewRestore(text) {
  try {
    const backup = parseJSON(text);
    if (backup?.format !== 'lichnoe-delo-learning' || backup.version !== 1 || !date(backup.exportedAt) || !validLearning(backup.state)) throw new Error('Неверная учебная копия.');
    return { ok: true, state: backup.state, message: 'Учебная копия проверена. Она заменит только учебную кампанию; BAT и прежний RPG-профиль не изменятся.' };
  } catch {
    return { ok: false, state: null, message: 'Нужна учебная JSON-копия «Личного дела» версии 1, до 1 МБ.' };
  }
}

export function createLearningStore({ storage, locks, eventTarget, now = () => new Date() }) {
  let snapshot = loadLearning(storage, now()), queue = Promise.resolve();
  const listeners = new Set();
  const emit = () => { for (const listener of listeners) listener(structuredClone(snapshot)); };
  if (!locks?.request) snapshot = { ...snapshot, persistent: false, safeToSave: false, error: 'Браузер не поддерживает безопасную запись учебной кампании между вкладками. Доступны просмотр и экспорт.' };
  const rejected = message => ({ ok: false, state: structuredClone(snapshot.state), message });

  function write(change, preservePrevious = false) {
    const operation = async () => {
      if (!locks?.request) return rejected(snapshot.error);
      try {
        return await locks.request(LEARNING_KEY, () => {
          const latest = loadLearning(storage, now());
          if (!preservePrevious && !latest.safeToSave) {
            snapshot = { ...latest, state: snapshot.state }; emit();
            return rejected(latest.error);
          }
          const result = change(latest.safeToSave ? latest.state : snapshot.state);
          if (!result.ok) return result;
          if (!validLearning(result.state)) return rejected('Учебное состояние не прошло проверку.');
          if (result.state !== latest.state || preservePrevious) {
            if (preservePrevious) storage.setItem(LEARNING_BACKUP_KEY, storage.getItem(LEARNING_KEY) ?? JSON.stringify(snapshot.state));
            storage.setItem(LEARNING_KEY, JSON.stringify(result.state));
          }
          snapshot = { state: result.state, persistent: true, safeToSave: true, error: '' }; emit();
          return { ...result, state: structuredClone(result.state) };
        });
      } catch {
        snapshot = { ...snapshot, persistent: false, error: 'Учебная кампания не сохранена. Предыдущие данные оставлены; скачай копию или освободи место.' }; emit();
        return rejected(snapshot.error);
      }
    };
    const result = queue.then(operation);
    queue = result.then(() => undefined, () => undefined);
    return result;
  }

  function onStorage(event) {
    if (event.key !== LEARNING_KEY && event.key !== null) return;
    const latest = loadLearning(storage, now());
    snapshot = latest.safeToSave ? latest : { ...latest, state: snapshot.state };
    if (!locks?.request) snapshot = { ...snapshot, persistent: false, safeToSave: false, error: 'Безопасная запись недоступна; кампания открыта для чтения.' };
    emit();
  }
  eventTarget?.addEventListener('storage', onStorage);
  return {
    read: () => structuredClone(snapshot),
    ready: () => queue,
    update: action => write(state => learningTransition(state, action, now())),
    syncBAT: context => write(state => ({ ok: true, state: reconcileLearning(state, { ...context, now: context.now ?? now() }), message: 'Результаты BAT обновлены.' })),
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    exportBackup: () => JSON.stringify({ format: 'lichnoe-delo-learning', version: 1, exportedAt: stamp(now()), state: snapshot.state }, null, 2),
    previewRestore,
    restore(text) {
      const parsed = previewRestore(text);
      return parsed.ok ? write(() => parsed, true) : Promise.resolve(rejected(parsed.message));
    },
    dispose() { eventTarget?.removeEventListener('storage', onStorage); listeners.clear(); },
  };
}
