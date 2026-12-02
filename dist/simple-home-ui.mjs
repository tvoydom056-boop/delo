import { journeyModel, journeyResultStrength, journeyStrength } from './journey-core.mjs';
import { escape, dateLabel, safeLink, helpNames, attemptOutcomeNames, executionModeNames } from './profile-ui.mjs';
import { projectAttemptView } from './attempt-core.mjs';

const helpedLabels = { yes: 'Да, помогла', partly: 'Отчасти', no: 'Пока не помогла', unknown: 'Пока не знаю' };
const continueLabels = { continue: 'Хочу продолжить', adjust: 'Нужно изменить подход', stop: 'Хочу остановиться', unknown: 'Пока не решено' };
const activeProjects = state => (state.projects || []).filter(project => project.status === 'active');
const projectStatus = project => ({ active: 'В работе', completed: 'Цель завершена', archived: 'Отложена' })[project?.status] || 'В работе';
const options = (entries, selected) => entries.map(([value, label]) => `<option value="${escape(value)}"${String(value) === String(selected ?? '') ? ' selected' : ''}>${escape(label)}</option>`).join('');
const preview = (value, limit = 280) => String(value || '').length > limit ? `${String(value).slice(0, limit).trimEnd()}…` : String(value || '');
const resultKey = entry => entry.key || `${entry.day}:${entry.taskId}`;
const resultData = result => ({ key: resultKey(result), ...(result.journal?.id ? { entry: result.journal.id } : {}) });

function button(label, action, data = {}, primary = false) {
  const identity = Object.values(data).join('-') || 'open';
  return `<button type="button" class="${primary ? 'button sh-primary' : 'text-button sh-link'}" data-action="${action}"${Object.entries(data).map(([key, value]) => ` data-${key}="${escape(value)}"`).join('')} data-focus="${escape(`sh-${action}-${identity}`)}">${escape(label)}</button>`;
}

function renderStrength(strength) {
  return `<div class="sh-strength"><span class="sh-eyebrow">На что опираюсь</span>${strength ? `<strong>${escape(strength.name)}</strong><small>${escape(strength.source)}</small>` : '<p>Опору можно выбрать позже. Для первого действия достаточно понятной цели.</p>'}</div>`;
}

function renderGoal(model) {
  const project = model.project;
  if (!project) return '';
  return `<section class="sh-goal" aria-labelledby="sh-goal-title"><div class="sh-goal-heading"><p class="sh-eyebrow">Цель${model.sphere?.name ? ` · ${escape(model.sphere.name)}` : ''}</p><span class="sh-status">${projectStatus(project)}</span></div><h2 id="sh-goal-title">${escape(project.title)}</h2>${model.strength ? `<p class="sh-goal-strength"><span>Опора:</span> <strong>${escape(model.strength.name)}</strong></p>` : ''}${project.status === 'active' && model.currentMilestone ? `<p class="sh-goal-milestone"><span>Текущая веха</span><strong>${escape(model.currentMilestone.title)}</strong></p>` : ''}<details class="ui-disclosure sh-goal-details"><summary>Критерий и опора</summary><div class="sh-goal-criterion"><span>Пойму, что готово, когда</span><p>${escape(project.doneCriteria)}</p></div>${model.strength ? renderStrength(model.strength) : ''}${model.currentMilestone?.criterion ? `<p class="small-copy">Веха: ${escape(model.currentMilestone.criterion)}</p>` : ''}</details><div class="sh-goal-tools">${button('Изменить цель', 'edit-project', { project: project.id })}${button('Другая цель', 'journey-choose-goal')}${button('Обсудить шаг с ИИ', 'open-assistant')}</div></section>`;
}

function renderAction(state, model, pending) {
  if (pending) return `<section class="sh-action sh-action-review" aria-labelledby="sh-action-title"><p class="sh-eyebrow">${pending.outcome === 'completed' ? 'Выполнение сохранено' : pending.outcome === 'deferred' ? 'Запись сохранена' : 'Попытка сохранена'} · ${escape(attemptOutcomeNames[pending.outcome] || 'Результат записан')}</p><h3 id="sh-action-title">${pending.outcome === 'deferred' ? 'Как изменить ближайший шаг?' : 'Что помогло и хочется ли продолжать?'}</h3><p class="sh-action-result-title">${escape(pending.title)}</p>${pending.journal?.note ? `<p class="sh-action-copy">${escape(preview(pending.journal.note))}</p>` : ''}<p class="sh-action-hint">Можно ответить «пока не знаю» или вернуться к разбору позже.</p>${button('Коротко разобрать', 'journey-review', resultData(pending), true)}${button('Разобрать позже', 'journey-later', resultData(pending))}</section>`;
  const task = model.nextTask, project = model.project;
  if (task) {
    const draft = state.projectStepDrafts?.[task.id];
    return `<section class="sh-action" aria-labelledby="sh-action-title"><p class="sh-eyebrow">Одно действие сейчас</p><h3 id="sh-action-title">${escape(task.title)}</h3><p class="sh-action-meta">По плану около ${task.minutes} мин${task.kind === 'daily' ? ' · можно повторять каждый день' : ' · один небольшой шаг'}</p>${task.doneCriteria ? `<p class="sh-action-criterion"><span>Готово, когда</span>${escape(task.doneCriteria)}</p>` : ''}<p class="sh-action-copy">${draft ? 'Черновик твоей записи сохранён. Можно продолжить с того же места.' : 'Сделай этот шаг, затем сохрани короткий текст или ссылку на результат.'}</p>${button(draft ? 'Продолжить запись' : 'Записать результат', 'journey-complete', { task: task.id }, true)}${button('Изменить действие', 'journey-edit-step', { task: task.id })}</section>`;
  }
  if (project && project.status !== 'active') {
    const canChoose = activeProjects(state).length > 0;
    return `<section class="sh-action" aria-labelledby="sh-action-title"><p class="sh-eyebrow">${project.status === 'completed' ? 'Этот результат уже завершён' : 'Сейчас цель отложена'}</p><h3 id="sh-action-title">Какой будет следующая цель?</h3><p class="sh-action-copy">Шаги и результаты этой цели сохранены. Можно выбрать другое дело или создать новое.</p>${button(canChoose ? 'Выбрать следующую цель' : 'Создать следующую цель', canChoose ? 'journey-choose-goal' : 'journey-new-goal', {}, true)}</section>`;
  }
  if (project) return `<section class="sh-action" aria-labelledby="sh-action-title"><p class="sh-eyebrow">Один следующий ход</p><h3 id="sh-action-title">Что приблизит цель?</h3><p class="sh-action-copy">${model.taskCount && model.completedCount === model.taskCount ? 'У записанных действий уже есть результаты. Это ещё не означает, что вся цель завершена: выбери следующий шаг или уточни её готовность.' : model.currentMilestone ? 'Добавь посильное действие для текущей вехи. Остальные вехи остаются в деталях цели.' : 'Запиши небольшое действие, которое можно сделать за один подход.'}</p>${button('Добавить ближайший шаг', 'journey-add-step', { project: project.id }, true)}</section>`;
  return `<section class="sh-action" aria-labelledby="sh-action-title"><p class="sh-eyebrow">Первый ход</p><h3 id="sh-action-title">Одна цель. Одно понятное действие.</h3><p class="sh-action-copy">Не нужно сначала заполнять профиль. Начни с результата, который хочется получить.</p>${button('Создать цель', 'journey-new-goal', {}, true)}${activeProjects(state).length ? button('Выбрать существующую', 'journey-choose-goal') : ''}</section>`;
}

export function renderReflection(journalEntry) {
  const reflection = journalEntry?.reflection;
  if (!reflection || typeof reflection !== 'object' || Array.isArray(reflection)) return '';
  return `<div class="sh-reflection"><h4>Короткий разбор</h4>${reflection.strength ? `<p class="sh-reflection-strength"><span>Проверяли опору</span><strong>${escape(reflection.strength)}</strong></p>` : ''}<dl><div><dt>Помогла ли опора?</dt><dd>${helpedLabels[reflection.helped] || helpedLabels.unknown}</dd></div><div><dt>Хочется продолжать?</dt><dd>${continueLabels[reflection.continueIntent] || continueLabels.unknown}</dd></div></dl>${journalEntry.nextStep ? `<div class="sh-reflection-next"><span>Следующий маленький шаг</span><p>${escape(journalEntry.nextStep)}</p></div>` : ''}</div>`;
}

function renderLastResult(model, pending, reviewLater) {
  const result = model.latestResult;
  if (!result || pending && resultKey(result) === resultKey(pending)) return '';
  const entry = result.journal, reviewed = !!entry?.reflection;
  const outcome = result.cancelled ? 'Завершение отменено' : attemptOutcomeNames[result.outcome] || 'Результат сохранён';
  return `<section class="sh-last-result" aria-labelledby="sh-last-result-title"><header><div><p class="sh-eyebrow">Последняя сохранённая запись</p><h3 id="sh-last-result-title">${escape(result.title)}</h3></div><time datetime="${escape(result.completedAt)}">${dateLabel(result.completedAt)}</time></header><p class="sh-result-outcome${result.cancelled ? ' is-cancelled' : ''}">${escape(outcome)}</p>${entry?.note ? `<p class="sh-last-note">${escape(preview(entry.note, 420))}</p>` : '<p class="sh-last-note">Запись сохранена. Описание можно дополнить в журнале.</p>'}${entry?.url ? safeLink(entry.url) : ''}${result.doneCriteria ? `<p class="sh-result-criterion"><span>Критерий в момент попытки</span>${escape(result.doneCriteria)}</p>` : ''}${entry ? `<p class="sh-result-conditions">Помощь: ${escape(helpNames[entry.help] || helpNames.unknown)} · Участие: ${escape(executionModeNames[result.executionMode] || executionModeNames.unknown)}</p>` : ''}${reviewed ? `<details class="ui-disclosure"><summary>Посмотреть разбор</summary>${renderReflection(entry)}</details>` : ''}<div class="sh-result-tools">${reviewed ? button('Уточнить разбор', 'journey-review', resultData(result)) : entry?.reflection === null && reviewLater === resultKey(result) ? button('Вернуться к разбору', 'journey-review', resultData(result)) : entry ? button('Коротко разобрать', 'journey-review', resultData(result)) : ''}${button('Открыть журнал', 'navigate', { page: 'journal' })}</div></section>`;
}

export function renderSimpleHome(state, ui = {}) {
  const model = journeyModel(state), pending = model.pendingResult && ui.reviewLater !== resultKey(model.pendingResult) ? model.pendingResult : null;
  return `<div class="simple-home"><div class="sh-main${model.project ? '' : ' sh-start'}">${ui.hideAction ? '' : renderAction(state, model, pending)}${renderGoal(model)}</div>${renderLastResult(model, pending, ui.reviewLater)}</div>`;
}

export function journeyGoalForm(state, strength = null, sphereId = state.life?.focus?.sphereId || 'growth') {
  const choice = strength === null ? journeyStrength(state) : typeof strength === 'string' ? { name: strength, source: '' } : strength;
  return `<form id="journey-goal-form" class="sh-form"><input type="hidden" name="sphereId" value="${escape(sphereId)}"><label class="field"><span>Какой результат хочешь получить?</span><input name="title" required minlength="3" maxlength="160" placeholder="Например, проверить одну идею для своего проекта"></label><label class="field"><span>Пойму, что готово, когда…</span><textarea name="doneCriteria" required minlength="3" maxlength="1000" rows="3" placeholder="Что можно будет заметить, показать или проверить"></textarea></label><label class="field"><span>Сильная сторона · необязательно</span><input name="strength" maxlength="80" value="${escape(choice?.name || '')}" placeholder="Можно оставить пустым"></label><p class="form-help">${choice?.source ? `Предложенная опора: ${escape(choice.source)}. ` : ''}Опору можно изменить или выбрать позже. Для начала достаточно понятного результата.</p><p class="field-error" role="status"></p><button type="submit" class="button">Создать цель и перейти к действию</button></form>`;
}

export function journeySelectForm(state) {
  const projects = activeProjects(state), current = journeyModel(state).project;
  return `<form id="journey-select-form" class="sh-form"><p>Какую цель хочешь продолжить сейчас? Шаги и история остальных останутся на месте.</p>${projects.length ? `<label class="field"><span>Цель в работе</span><select name="projectId" required><option value="">Выбери цель</option>${options(projects.map(project => [project.id, project.title]), current?.status === 'active' ? current.id : '')}</select></label>` : '<p class="sh-empty-form">Пока нет активных целей. Можно создать одну небольшую цель и начать с первого действия.</p>'}<p class="field-error" role="status"></p><div class="sh-form-actions"><button type="submit" class="button"${projects.length ? '' : ' disabled'}>Продолжить эту цель</button>${button('Создать новую цель', 'journey-new-goal')}</div></form>`;
}

export function journeyStepForm(state, taskId = null) {
  const model = journeyModel(state), task = taskId ? state.tasks.find(item => item.id === taskId) : null;
  if (taskId && !task) return '<p class="sh-empty-form">Этот шаг больше не найден. Закрой окно и выбери актуальное действие.</p>';
  const project = task ? (state.projects || []).find(item => item.id === task.projectId) : model.project, milestone = task ? project?.milestones?.find(item => item.id === task.milestoneId) : model.currentMilestone;
  const nextStep = task ? '' : String(model.latestResult?.journal?.nextStep || '').trim();
  const suggestedTitle = nextStep && nextStep.length <= 90 ? nextStep : '';
  return `<form id="journey-step-form" class="sh-form"><input type="hidden" name="taskId" value="${escape(task?.id || '')}"><input type="hidden" name="projectId" value="${escape(project?.id || '')}">${project ? `<p class="sh-form-context">Цель: <strong>${escape(project.title)}</strong></p>` : '<p class="sh-empty-form">Сначала создай или выбери цель.</p>'}<label class="field"><span>Одно ближайшее действие</span><input name="title" required minlength="3" maxlength="90" value="${escape(task ? task.title : suggestedTitle)}" placeholder="Например, набросать три варианта одной идеи"></label><label class="field"><span>Пойму, что шаг готов, когда… · необязательно</span><textarea name="doneCriteria" maxlength="1000" rows="2" placeholder="Что можно заметить, показать или проверить">${escape(task?.doneCriteria || '')}</textarea></label>${suggestedTitle ? '<p class="form-help">Из последнего разбора — можно изменить</p>' : ''}<label class="field"><span>Сколько минут планируешь?</span><input type="number" name="minutes" required min="5" max="180" step="1" value="${task?.minutes ?? 15}"></label>${milestone ? `<p class="form-help">Веха: ${escape(milestone.title)}${milestone.criterion ? `. ${escape(milestone.criterion)}` : ''}</p>` : ''}<p class="form-help">${task ? 'Название и время можно уточнить перед выполнением.' : 'Новый шаг будет разовым. Когда сделаешь его, сохрани короткий результат.'}</p><p class="field-error" role="status"></p><button type="submit" class="button"${project?.status === 'active' ? '' : ' disabled'}>${task ? 'Сохранить действие' : 'Добавить действие'}</button></form>`;
}

export function journeyReflectionForm(state, completionKey, { entryId = null } = {}) {
  const entry = (state.journal || []).find(item => entryId ? item.id === entryId : item.completionKey === completionKey || item.id === completionKey);
  const result = entry ? projectAttemptView(state, entry) : null;
  if (!result?.projectId || !entry.attempt && !result.completionActive) return '<p class="sh-empty-form">Этот результат больше не найден. Закрой окно и выбери сохранённую запись в журнале.</p>';
  const reflection = entry.reflection;
  const strength = journeyResultStrength(state, result)?.name || null;
  const journalId = entryId || entry.attempt ? entry.id : '';
  const outcome = result.cancelled ? 'Завершение отменено' : attemptOutcomeNames[result.outcome];
  return `<form id="journey-reflection-form" class="sh-form"><input type="hidden" name="completionKey" value="${escape(entry.completionKey || '')}"><input type="hidden" name="journalId" value="${escape(journalId)}"><input type="hidden" name="strength" value="${escape(strength || '')}"><div class="sh-review-result"><span>${escape(outcome)}</span><strong>${escape(result.title)}</strong>${entry.note ? `<p>${escape(preview(entry.note, 420))}</p>` : ''}${entry.url ? safeLink(entry.url) : ''}${result.doneCriteria ? `<p>Критерий: ${escape(result.doneCriteria)}</p>` : ''}</div>${strength ? `<p class="sh-review-strength"><span>Проверяем опору</span><strong>${escape(strength)}</strong></p>` : '<p class="form-help">Опора для этого действия не была выбрана. Можно оставить первый ответ «пока не знаю».</p>'}<label class="field"><span>1. Помогла ли эта опора?</span><select name="helped">${options([['unknown', helpedLabels.unknown], ['yes', helpedLabels.yes], ['partly', helpedLabels.partly], ['no', helpedLabels.no]], reflection?.helped || 'unknown')}</select></label><label class="field"><span>2. Хочется продолжать?</span><select name="continueIntent">${options([['unknown', continueLabels.unknown], ['continue', continueLabels.continue], ['adjust', continueLabels.adjust], ['stop', continueLabels.stop]], reflection?.continueIntent || 'unknown')}</select></label><label class="field"><span>3. Какой следующий маленький шаг?</span><textarea name="nextStep" rows="3" maxlength="500" placeholder="Можно написать одну мысль или пока оставить пустым">${escape(entry.nextStep || '')}</textarea></label><p class="form-help">Разбор сохранится вместе с этой попыткой. Он не меняет оценки навыков; «пока не знаю» — допустимый ответ.</p><p class="field-error" role="status"></p><div class="sh-form-actions"><button type="submit" class="button">Сохранить разбор</button>${button('Разобрать позже', 'journey-later', { key: entry.attempt ? entry.id : entry.completionKey, entry: entry.id })}</div></form>`;
}
