import { SKILLS, dayKey, isCompleted, currentProjectMilestone, projectStepAvailable } from './state.mjs';
import { escape, dateLabel, safeLink, helpNames, attemptOutcomeNames, executionModeNames } from './profile-ui.mjs';
import { projectAttemptHistory } from './attempt-core.mjs';

const statusNames = { active: 'В работе', completed: 'Завершено', archived: 'Отложено' };
const projectList = state => Array.isArray(state.projects) ? state.projects : [];
const projectTasks = (state, projectId) => (state.tasks || []).filter(task => task.projectId === projectId);
const button = (label, action, attributes = '', secondary = false) => `<button type="button" class="${secondary ? 'text-button' : 'button'}" data-action="${action}" ${attributes}>${label}</button>`;
const options = (entries, selected) => entries.map(([id, label]) => `<option value="${escape(id)}"${id === selected ? ' selected' : ''}>${escape(label)}</option>`).join('');

function renderStep(state, task, primary = false) {
  const skill = SKILLS.find(item => item.id === task.skillId);
  const available = projectStepAvailable(state, task);
  const draft = state.projectStepDrafts?.[task.id];
  const project = projectList(state).find(item => item.id === task.projectId);
  const milestone = project?.milestones?.find(item => item.id === task.milestoneId);
  const label = draft ? 'Продолжить запись' : 'Записать результат';
  let milestoneHint = '';
  if (milestone) {
    const progress = milestone.completedAt ? 'Веха уже завершена. Можно перенести шаг в текущую веху.' : 'Доступно после предыдущей вехи.';
    milestoneHint = `<p class="project-step-milestone">${escape(milestone.title)}${available ? '' : ` · ${progress}`}</p>`;
  }
  return `<li class="project-step${available ? '' : ' is-locked'}">
    <div class="project-step-copy"><h4>${escape(task.title)}</h4><p>${escape(skill?.name || 'Практика')} · ${task.minutes} мин · ${task.kind === 'once' ? 'Один раз' : 'Каждый день'}${state.profile?.gameMode === 'quiet' ? '' : ` · ${task.xp} XP`}</p>${task.doneCriteria ? `<p class="project-step-criterion">Готово, когда: ${escape(task.doneCriteria)}</p>` : ''}${milestoneHint}${draft ? '<p class="project-draft-hint">Черновик сохранён</p>' : ''}</div>
    <div class="project-step-actions">${button(label, 'complete-project-step', `data-task="${escape(task.id)}"${available || draft ? '' : ' disabled'}`, !primary)}${button('Изменить', 'edit-project-step', `data-task="${escape(task.id)}"`, true)}</div>
  </li>`;
}

export function renderProjectDetails(state, project) {
  const strengths = project.strengths || [];
  const milestones = project.milestones || [];
  const current = currentProjectMilestone(state, project.id);
  const strengthsView = strengths.length ? `<section class="project-strengths" aria-label="Развиваю в этой цели"><h4>Развиваю в этой цели</h4><ul>${strengths.map(strength => `<li>${escape(strength)}</li>`).join('')}</ul></section>` : '';
  const milestonesView = milestones.length ? `<section class="project-milestones"><h4>Вехи цели</h4><ol>${milestones.map(milestone => {
    const done = !!milestone.completedAt;
    const active = milestone.id === current?.id;
    const status = done ? 'Есть результат' : active ? 'Сейчас' : 'Дальше';
    return `<li class="${done ? 'is-complete' : active ? 'is-current' : ''}"${active ? ' aria-current="step"' : ''}><div class="project-milestone-heading"><strong>${escape(milestone.title)}</strong><span>${status}</span></div><p>${escape(milestone.criterion)}</p>${done ? `<div class="project-milestone-result"><small>Результат</small><p>${escape(milestone.result)}</p></div>` : ''}</li>`;
  }).join('')}</ol></section>` : '';
  return strengthsView + milestonesView;
}

function milestoneFields(project) {
  return `<fieldset class="project-milestone-editor"><legend>Вехи цели</legend><p class="form-help">До трёх последовательных результатов. Для каждой вехи укажи название и признак готовности. Пустые вехи можно оставить на потом.</p>${Array.from({ length: 3 }, (_, index) => {
    const milestone = project?.milestones?.[index];
    const readonly = milestone?.completedAt ? ' readonly' : '';
    return `<fieldset class="project-milestone-fields"><legend>Веха ${index + 1}</legend><input type="hidden" name="milestoneId" value="${escape(milestone?.id || '')}"><label class="field"><span>Название вехи ${index + 1}</span><input name="milestoneTitle" maxlength="160" value="${escape(milestone?.title || '')}"${readonly}></label><label class="field"><span>Критерий вехи ${index + 1}</span><textarea name="milestoneCriterion" maxlength="1000" rows="2"${readonly}>${escape(milestone?.criterion || '')}</textarea></label>${milestone?.completedAt ? '<p class="form-help">Веха завершена. Её описание сохранено вместе с результатом.</p>' : ''}</fieldset>`;
  }).join('')}</fieldset>`;
}

export function projectMilestoneOptions(state, projectId, selectedId) {
  const project = projectList(state).find(item => item.id === projectId);
  const selected = selectedId === undefined ? currentProjectMilestone(state, projectId)?.id || '' : selectedId;
  return options([['', 'Без вехи'], ...(project?.milestones || []).map(milestone => [milestone.id, `${milestone.title}${milestone.completedAt ? ' · есть результат' : ''}`])], selected);
}

function renderResults(state, project) {
  const results = projectAttemptHistory(state, project.id);
  if (!results.length) return '<p class="project-empty">Здесь появятся попытки и результаты: что получилось, условия и следующий шаг.</p>';
  return `<section class="project-results"><h4>Последние попытки и результаты</h4><ol>${results.slice(0, 5).map(result => {
    const entry = result.journal;
    const timestamp = result.completedAt || result.timestamp;
    const outcome = result.cancelled ? 'Завершение отменено' : attemptOutcomeNames[result.outcome];
    return `<li><div class="project-result-heading"><strong>${escape(result.title)}</strong><time datetime="${escape(timestamp)}">${dateLabel(timestamp)}</time></div><p class="project-attempt-outcome${result.cancelled ? ' is-cancelled' : ''}">${escape(outcome)}</p>${entry.note ? `<p>${escape(entry.note)}</p>` : !entry.url ? '<p class="project-empty">Попытка сохранена без описания.</p>' : ''}${entry.url ? `<p>${safeLink(entry.url)}</p>` : ''}${result.doneCriteria ? `<p class="project-attempt-criterion"><span>Критерий в момент попытки</span>${escape(result.doneCriteria)}</p>` : ''}<small>${entry.actualMinutes == null ? 'Время не указано' : `${entry.actualMinutes} мин по твоей записи`} · ${escape(helpNames[entry.help] || helpNames.unknown)} · ${escape(executionModeNames[result.executionMode] || executionModeNames.unknown)}</small><div class="project-result-actions">${button(entry.reflection ? 'Изменить разбор' : 'Коротко разобрать', 'journey-review', `data-entry="${escape(entry.id)}"${entry.completionKey ? ` data-key="${escape(entry.completionKey)}"` : ''}`, true)}${button('Открыть запись', 'edit-journal', `data-entry="${escape(entry.id)}"`, true)}</div></li>`;
  }).join('')}</ol>${results.length > 5 ? `<p class="project-empty">Показаны последние 5 из ${results.length} записей. Полная история сохранена в журнале.</p>` : ''}</section>`;
}

export function renderProjects(state) {
  const projects = projectList(state);
  const selected = projects.find(project => project.id === state.selectedProjectId && project.status === 'active');
  const next = selected ? projectTasks(state, selected.id).filter(task => !isCompleted(state, task.id)).sort((first, second) => Number(!projectStepAvailable(state, first)) - Number(!projectStepAvailable(state, second))) : [];
  return `<section class="projects-section" aria-labelledby="projects-heading"><div class="section-tools"><div class="section-heading"><h2 class="paper-label" id="projects-heading">Дела и прогресс</h2></div>${button('Новое дело', 'add-project', '', true)}</div>${selected ? `<article class="project-current"><div class="project-title-row"><div><p class="project-eyebrow">Твоё текущее дело</p><h3>${escape(selected.title)}</h3></div>${button('Изменить дело', 'edit-project', `data-project="${escape(selected.id)}"`, true)}</div>${selected.why ? `<p class="project-why">${escape(selected.why)}</p>` : ''}<div class="project-criterion"><strong>Пойму, что готово, когда</strong><p>${escape(selected.doneCriteria)}</p></div>${renderProjectDetails(state, selected)}<div class="project-next-heading"><h4>Ближайшие шаги</h4>${button('Добавить шаг', 'add-project-step', `data-project="${escape(selected.id)}"`, true)}</div>${next.length ? `<ol class="project-steps">${next.slice(0, 3).map((task, index) => renderStep(state, task, index === 0)).join('')}</ol>${next.length > 3 ? `<p class="project-empty">Ещё ${next.length - 3} в очереди. Следующие шаги появятся после завершения этих.</p>` : ''}` : `<p class="project-empty">Выбери одно действие, которое приблизит результат. Его можно добавить самому или обсудить со своим ИИ.</p>`}<div class="project-assistant">${button('Обсудить со своим ИИ', 'open-assistant', '', true)}<p>Передай помощнику контекст и выбери, какие предложения добавить в дело.</p></div>${renderResults(state, selected)}<div class="project-finish-actions">${button('Завершить дело', 'finish-project', `data-project="${escape(selected.id)}"`, true)}${button('Отложить', 'archive-project', `data-project="${escape(selected.id)}"`, true)}</div></article>` : `<div class="project-start"><p>Выбери реальное дело и опиши, какой результат хочешь получить. Затем добавь один ближайший шаг.</p><div class="inline-actions">${button('Создать дело', 'add-project')}${button('Обсудить со своим ИИ', 'open-assistant', '', true)}</div></div>`}${projects.length ? `<details class="project-list"><summary>Все дела · ${projects.length}</summary><ul>${projects.map(project => `<li><div class="project-list-copy"><strong>${escape(project.title)}</strong><small>${statusNames[project.status] || 'В работе'}${project.id === selected?.id ? ' · выбрано' : ''}</small></div><div class="project-list-actions">${project.status === 'active' && project.id !== selected?.id ? button('Выбрать', 'select-project', `data-project="${escape(project.id)}"`, true) : ''}${button('Изменить', 'edit-project', `data-project="${escape(project.id)}"`, true)}</div>${project.status !== 'active' ? renderProjectDetails(state, project) + renderResults(state, project) : ''}</li>`).join('')}</ul></details>` : ''}</section>`;
}

export function projectForm(state, projectId = null) {
  const project = projectList(state).find(item => item.id === projectId);
  return `<form id="project-form" class="project-form"><input type="hidden" name="projectId" value="${escape(project?.id || '')}"><label class="field"><span>Что хочешь сделать?</span><input name="title" required minlength="3" maxlength="160" value="${escape(project?.title || '')}" placeholder="Написать первую статью"></label><label class="field"><span>Пойму, что готово, когда…</span><textarea name="doneCriteria" required minlength="3" maxlength="1000" rows="3" placeholder="Один результат, который можно заметить или показать">${escape(project?.doneCriteria || '')}</textarea></label><label class="field"><span>Состояние дела</span><select name="status">${options(Object.entries(statusNames), project?.status || 'active')}</select></label><p class="form-help">Завершение дела сохраняет его шаги и результаты. Отложенное дело можно вернуть в работу.</p><details class="form-details"><summary>Смысл, сильные стороны и вехи</summary><label class="field"><span>Зачем это тебе?</span><textarea name="why" maxlength="1000" rows="3" placeholder="Почему хочется довести это дело до результата">${escape(project?.why || '')}</textarea></label><label class="field"><span>Развиваю в этой цели</span><textarea name="strengths" maxlength="485" rows="3" placeholder="Разработка идей&#10;Прототипирование&#10;Работа с обратной связью">${escape((project?.strengths || []).join("\n"))}</textarea><small class="field-hint">До шести сильных сторон, каждая с новой строки. Можно использовать свои формулировки.</small></label>${milestoneFields(project)}</details><p class="field-error" role="status"></p><button class="button" type="submit">${project ? 'Сохранить дело' : 'Создать дело'}</button></form>`;
}

export function projectStepForm(state, taskId = null, projectId = state.selectedProjectId) {
  const task = (state.tasks || []).find(item => item.id === taskId);
  const selectedId = task?.projectId || projectId || '';
  const projects = projectList(state).filter(project => project.status === 'active');
  const milestoneId = task ? task.milestoneId || '' : currentProjectMilestone(state, selectedId)?.id || '';
  return `<form id="project-step-form" class="project-form"><input type="hidden" name="taskId" value="${escape(task?.id || '')}"><label class="field"><span>Дело</span><select name="projectId" required>${options([['', 'Выбери дело'], ...projects.map(project => [project.id, project.title])], selectedId)}</select></label><label class="field"><span>Ближайший шаг</span><input name="title" required minlength="3" maxlength="90" value="${escape(task?.title || '')}" placeholder="Набросать три главные мысли"></label><label class="field"><span>Пойму, что шаг готов, когда… · необязательно</span><textarea name="doneCriteria" maxlength="1000" rows="2" placeholder="Что можно заметить, показать или проверить">${escape(task?.doneCriteria || '')}</textarea></label><div class="field-grid"><label class="field"><span>Как выполнять?</span><select name="kind">${options([['once', 'Один раз'], ['daily', 'Каждый день']], task ? task.kind || 'daily' : 'once')}</select></label></div><div class="field-grid"><label class="field"><span>План, минут</span><input name="minutes" type="number" required min="5" max="180" step="1" value="${task?.minutes ?? 15}"></label></div><details class="form-details"><summary>Веха, навык и награда</summary><label class="field"><span>Веха</span><select name="milestoneId">${projectMilestoneOptions(state, selectedId, milestoneId)}</select></label><label class="field"><span>Область практики</span><select name="skillId">${options(SKILLS.map(skill => [skill.id, skill.name]), task?.skillId || SKILLS[0].id)}</select></label><label class="field"><span>XP за действие</span><select name="xp">${options([[10, '10 XP'], [15, '15 XP'], [20, '20 XP']], task?.xp ?? 10)}</select></label></details><p class="form-help">Разовый шаг после завершения не возвращается завтра. Ежедневный можно повторять. XP отмечает практику; результат ты запишешь отдельно.</p><p class="field-error" role="status"></p><button class="button" type="submit">${task ? 'Сохранить шаг' : 'Добавить шаг'}</button></form>`;
}

export function projectAttemptFields(entry, { readOnlyOutcome = true } = {}) {
  const attempt = entry?.attempt;
  if (!attempt) return '';
  return `<fieldset class="project-attempt-fields"><legend>Условия сохранённой попытки</legend>${readOnlyOutcome ? `<p>Исход: <strong>${escape(attemptOutcomeNames[attempt.outcome])}</strong></p>` : `<label class="field"><span>Исход</span><select name="outcome">${options(Object.entries(attemptOutcomeNames), attempt.outcome)}</select></label>`}${attempt.doneCriteria ? `<p class="project-attempt-criterion"><span>Критерий в момент попытки</span>${escape(attempt.doneCriteria)}</p>` : '<p class="form-help">Критерий этого шага не был указан.</p>'}<label class="field"><span>Кто выполнял основную работу?</span><select name="executionMode">${options(Object.entries(executionModeNames), attempt.executionMode)}</select></label><p class="form-help">Исход и прежний критерий сохраняются вместе с историей шага.</p></fieldset>`;
}

export function projectResultForm(state, taskId, { simple = false, attemptId = null } = {}) {
  const task = (state.tasks || []).find(item => item.id === taskId);
  if (!task) return '<p>Этот шаг больше не найден. Закрой окно и выбери актуальный шаг дела.</p>';
  const draft = state.projectStepDrafts?.[task.id];
  const completed = isCompleted(state, task.id);
  const completion = completed ? (state.completions || []).filter(item => item.taskId === task.id).at(-1) : null;
  const saved = completion ? (state.journal || []).find(item => item.completionKey === `${completion.day}:${task.id}`) : null;
  const repeated = !completed ? (state.journal || []).find(item => item.completionKey === `${dayKey()}:${task.id}` && (item.attempt?.outcome === 'completed' || item.attempt?.variant === 'minimum')) : null;
  const values = draft || saved || {};
  const outcome = values.outcome || values.attempt?.outcome || (completed ? 'completed' : '');
  const criterion = completed ? saved?.attempt?.doneCriteria ?? completion?.doneCriteria ?? '' : repeated?.attempt?.variant === 'minimum' ? repeated.attempt.fullCriteria ?? '' : task.doneCriteria || '';
  const repeatedCriterion = repeated ? `<div class="project-repeat-criterion" data-attempt-completed-only${outcome === 'completed' ? '' : ' hidden'}><p>Повторная отметка выполнения сохранит критерий прежнего результата.</p><p class="project-attempt-criterion"><span>Прежний критерий</span>${escape((repeated.attempt.variant === 'minimum' ? repeated.attempt.fullCriteria : repeated.attempt.doneCriteria) || 'Критерий не был указан')}</p></div>` : '';
  const available = projectStepAvailable(state, task);
  const project = projectList(state).find(item => item.id === task.projectId);
  const milestone = project?.milestones?.find(item => item.id === task.milestoneId);
  const current = currentProjectMilestone(state, task.projectId);
  const canCloseMilestone = !completed && milestone && milestone.id === current?.id;
  const milestoneChoice = canCloseMilestone ? `<div class="project-result-milestone" data-attempt-completed-only${outcome === 'completed' ? '' : ' hidden'}><p><strong>${escape(milestone.title)}</strong></p><p>${escape(milestone.criterion)}</p><label class="project-milestone-choice"><input type="checkbox" name="closeMilestone"${draft?.closeMilestone ? ' checked' : ''}${outcome === 'completed' ? '' : ' disabled'}><span>Этот результат завершает веху</span></label></div>` : '';
  const draftStatus = completed ? '' : `<p class="project-draft-status" data-project-draft-status role="status">${draft ? 'Черновик сохранён' : 'Черновик сохраняется автоматически.'}</p>`;
  const clearDraft = draft && !completed ? button('Удалить черновик', 'clear-project-step-draft', `data-task="${escape(task.id)}"`, true) : '';
  const lockedHelp = !completed && !available ? '<p class="form-help">Этот шаг относится к другой вехе. Здесь можно прочитать или удалить черновик. Для переноса шага сначала сохрани нужный текст и удали черновик.</p>' : '';
  return `<form id="project-result-form" class="project-form">
    <input type="hidden" name="taskId" value="${escape(task.id)}">
    <input type="hidden" name="attemptId" value="${escape(draft?.attemptId || attemptId || saved?.id || '')}">
    <p class="project-result-prompt">${escape(saved?.attempt?.title || completion?.title || (repeated?.attempt?.variant === 'minimum' ? repeated.attempt.title : null) || task.title)}</p>
    ${criterion ? `<p class="project-attempt-criterion"><span>${completed ? 'Критерий сохранённого результата' : 'Критерий шага'}</span>${escape(criterion)}</p>` : `<p class="form-help">${completed ? 'Критерий сохранённого результата не был указан.' : 'Критерий шага пока не указан. Его можно уточнить при изменении действия.'}</p>`}
    ${completed ? '<input type="hidden" name="outcome" value="completed"><p class="form-help">Уточнение сохранённого выполнения</p>' : `<label class="field"><span>Какой итог у этого шага?</span><select name="outcome" required>${options([['', 'Выбери исход'], ...Object.entries(attemptOutcomeNames)], outcome)}</select></label>`}
    ${repeatedCriterion}
    <label class="field"><span>Что получилось?</span><textarea name="note" minlength="3" maxlength="3000" rows="4" placeholder="Что сделал или заметил после попытки">${escape(values.note || '')}</textarea></label>
    <div class="field-grid"><label class="field"><span>Чем пользовался?</span><select name="help">${options(Object.entries(helpNames), values.help || 'unknown')}</select></label>${!completed || saved?.attempt ? `<label class="field"><span>Кто выполнял основную работу?</span><select name="executionMode">${options(Object.entries(executionModeNames), values.executionMode || values.attempt?.executionMode || 'unknown')}</select></label>` : '<p class="form-help">Участие в старой записи не указано.</p>'}</div>
    <details class="form-details"><summary>Ссылка, время и условия</summary>
      <label class="field"><span>Ссылка на работу, если есть</span><input name="url" type="url" maxlength="2000" value="${escape(values.url || '')}" placeholder="https://"></label>
      <label class="field"><span>Сколько минут заняло, если помнишь</span><input name="actualMinutes" type="number" min="0" max="1440" step="1" value="${escape(values.actualMinutes ?? '')}" placeholder="${task.minutes}"></label>
      <label class="field"><span>Как ощущалось?</span><select name="difficulty">${options([['unknown', 'Не указано'], ['easy', 'Легко'], ['normal', 'Умеренно трудно'], ['hard', 'Слишком трудно']], values.difficulty || 'unknown')}</select></label>
      <label class="field"><span>Что мешало или помогло? · необязательно</span><input name="obstacle" maxlength="500" value="${escape(values.obstacle || '')}"></label>
      <label class="field"><span>Следующий маленький шаг · необязательно</span><input name="nextStep" maxlength="500" value="${escape(values.nextStep || '')}"></label>
      <label class="field"><span>Если — то · необязательный план</span><input name="ifThen" maxlength="500" value="${escape(values.ifThen || '')}" placeholder="Если открою проект, то начну с одного шага"></label>
    </details>
    ${milestoneChoice}${lockedHelp}
    <p class="form-help">Для выполненного шага нужна короткая запись или ссылка. Другие исходы можно сохранить без объяснения. Условия помогут понять результат при разборе.${simple ? '' : ' XP отмечает только сохранённое выполнение.'}</p>
    ${draftStatus}<p class="field-error" role="status"></p>
    <div class="inline-actions"><button class="button" type="submit"${!completed && !available ? ' disabled' : ''}>Сохранить результат</button>${clearDraft}</div>
  </form>`;
}
