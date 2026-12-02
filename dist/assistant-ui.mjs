import { QUESTIONS, SKILLS } from './state.mjs';
import { CHARACTER_SKILLS } from './character-catalog.mjs';
import { initialLife, lifeSphere, lifeInterests } from './life-core.mjs';
import { assessmentCompletedResults } from './assessment-core.mjs';
import { projectAttemptHistory } from './attempt-core.mjs';
import { escape, options, dateLabel } from './profile-ui.mjs';

const profileLabels = { interests: 'Что интересно', example: 'Удачный пример', obstacle: 'Что сейчас мешает' };
const sourceNames = { answer: 'Ответ досье', rating: 'Самооценка навыка', assessment: 'Внешний тест', test: 'Тестовое прохождение', journal: 'Запись журнала', profile: 'Короткий профиль', project: 'Выбранная цель', 'life-interest': 'Выбранный интерес', 'life-area': 'Выбранная сфера', request: 'Запрос', availability: 'Доступное время' };
const outcomeNames = { completed: 'Выполнено', partial: 'Частично', unsuccessful: 'Не получилось', deferred: 'Отложено' };

function exchangeSteps(current) {
  return `<ol class="assistant-exchange-steps" aria-label="Шаги обмена со своим ИИ">${['Выбрать данные', 'Скопировать запрос', 'Вставить ответ', 'Выбрать предложения'].map((label, index) => `<li${current === index + 1 ? ' aria-current="step"' : ''}>${label}</li>`).join('')}</ol>`;
}

export function assistantJournalChoices(state, projectId = state.selectedProjectId) {
  const entries = projectId ? projectAttemptHistory(state, projectId) : [];
  return `<p class="form-help" data-assistant-journal-total="${entries.length}">Выбрано <span data-assistant-journal-count>${Math.min(entries.length, 12)}</span> из ${entries.length} записей. По умолчанию отмечены последние 12; состав можно изменить.</p>${entries.map((view, index) => `<label class="assistant-choice"><input type="checkbox" name="journalIds" value="${escape(view.id)}"${index < 12 ? ' checked' : ''}><span><strong>${escape(view.title)}</strong><small>${escape(dateLabel(view.timestamp))} · ${view.cancelled ? 'Завершение отменено' : outcomeNames[view.outcome]} · ${escape(view.entry.note)}</small></span></label>`).join('') || '<p>У выбранной цели пока нет записей попыток.</p>'}`;
}

export function assistantSetup(state, { lifeMode = false, characterMode = false } = {}) {
  const projects = (state.projects || []).filter(project => project.status === 'active');
  const selectedProjectId = projects.some(project => project.id === state.selectedProjectId) ? state.selectedProjectId : null;
  const request = lifeMode ? 'Помоги связать выбранные интересы с важными для меня сферами жизни и целями. Предложи осмысленную цель и до трёх посильных действий, объясни, зачем они мне и какой результат можно заметить.' : characterMode ? 'Помоги найти мои сильные стороны по выбранным ответам и примерам. Предложи направление развития и небольшую практику, объясни основания и что ещё нужно проверить.' : 'Предложи посильный следующий шаг и объясни, зачем он нужен.';
  const spheres = Object.keys(initialLife().areas).map(id => lifeSphere(state, id));
  const interests = lifeInterests(state);
  const completedTests = assessmentCompletedResults(state);
  const profileChoices = `<details class="assistant-answers"><summary>Выбрать ответы короткого профиля</summary><p class="form-help">Ответы включаются только по твоему выбору. Удачный пример может стать основанием гипотезы; интерес и препятствие остаются контекстом.</p>${Object.keys(profileLabels).filter(id => state.discoveryProfile?.answers?.[id]?.text?.trim()).map(id => `<label class="assistant-choice"><input type="checkbox" name="profileFields" value="${id}"><span><strong>${profileLabels[id]}</strong><small>${escape(state.discoveryProfile.answers[id].text)}</small></span></label>`).join('') || '<p>Короткий профиль пока не заполнен.</p>'}</details>`;
  const testChoices = `<details class="assistant-answers"><summary>Выбрать завершённые тесты</summary><p class="form-help">Ни одно прохождение не включено заранее. Передаются рассчитанные шкалы, полнота ответов и источник. Отдельные ответы на вопросы и черновики остаются здесь.</p>${completedTests.map(result => `<label class="assistant-choice"><input type="checkbox" name="testRunIds" value="${escape(result.runId)}"><span><strong>${escape(result.title)}</strong><small>${escape(dateLabel(result.completedAt))} · ответов ${result.answered}/${result.total}</small></span></label>`).join('') || '<p>Завершённых прохождений пока нет.</p>'}</details>`;
  const level = (value, maximum) => value === null ? 'не оценено' : `${value}/${maximum}`;
  const lifeChoices = `<details class="assistant-answers"${lifeMode ? ' open' : ''}><summary>Выбрать сферы жизни</summary><p class="form-help">Ничего не включено заранее. Передаются только отмеченные сферы: оценки, важность, заметка и желаемое изменение. История колеса остаётся здесь.</p>${spheres.map(area => `<label class="assistant-choice"><input type="checkbox" name="lifeSphereIds" value="${escape(area.id)}"><span><strong>${escape(area.name)}</strong><small>Сейчас: ${level(area.score, 10)} · хочу: ${level(area.target, 10)} · важность: ${level(area.importance, 5)}</small></span></label>`).join('')}</details><details class="assistant-answers"${lifeMode ? ' open' : ''}><summary>Выбрать интересы</summary><p class="form-help">«Мне нравится» не означает «я умею». Передаются только отмеченные направления и твои заметки к ним.</p>${interests.map(item => `<label class="assistant-choice"><input type="checkbox" name="lifeInterestIds" value="${escape(item.id)}"><span><strong>${escape(item.name)}</strong><small>Мне нравится: ${level(item.value, 5)}</small></span></label>`).join('')}</details>`;
  const introduction = lifeMode ? 'Выбери, какие сферы и интересы обсудить со своим помощником. Он сможет предложить цель и небольшие действия; ты решишь, что сохранить.' : characterMode ? 'Обсуди с помощником свои сильные стороны и направление развития. Гипотезы можно будет проверить и сохранить в карте навыков.' : 'Подготовь запрос своему помощнику. Запрос поможет обсудить цель и выбрать предложенные изменения.';
  return `<form id="assistant-context-form">${exchangeSteps(1)}<p>${introduction}</p><p class="form-help">Выбери, чем поделиться. Запрос появится для просмотра; в свой чат ты перенесёшь его сам.</p><label class="field"><span>Какую цель обсудим?</span><select name="projectId">${options([['', 'Пока выбираю новую цель'], ...projects.map(project => [project.id, project.title])], selectedProjectId || '')}</select></label><label class="field"><span>О чём попросить помощника?</span><textarea name="request" rows="3" required minlength="3" maxlength="2000">${escape(request)}</textarea></label><label class="field"><span>Сколько минут сейчас доступно?</span><input type="number" name="availableMinutes" min="5" max="180" required value="20"></label>${profileChoices}${lifeChoices}${testChoices}<label class="assistant-choice"><input type="checkbox" name="includeJournal" checked> Включить выбранные попытки этой цели</label><details class="assistant-answers"><summary>Выбрать записи журнала</summary><div id="assistant-journal-choices">${assistantJournalChoices(state, selectedProjectId)}</div></details><label class="assistant-choice"><input type="checkbox" name="includeCharacter"${characterMode ? ' checked' : ''}> Включить карту персонажа: оценки по анкете, личные оценки и гипотезы по беседе, примеры, рабочий образ и выбранные навыки</label><p class="form-help">Результаты внешних тестов выбираются отдельно. Гипотеза помощника не меняет оценки и не начисляет опыт.</p><details class="assistant-answers"><summary>Выбрать ответы из досье</summary><p class="form-help">По умолчанию ответы не включены. Отметь только то, чем хочешь поделиться.</p>${Object.keys(state.questionnaire.answers).map(id => `<label class="assistant-choice"><input type="checkbox" name="answerIds" value="${escape(id)}"><span><strong>${escape(id)}</strong> ${escape(QUESTIONS.find(question => question.id === id)?.prompt)}<small>${escape(state.questionnaire.answers[id].text)}</small></span></label>`).join('') || '<p>Ответов пока нет. Можно начать с выбранной цели.</p>'}</details><details class="assistant-answers"><summary>Выбрать результаты внешних тестов</summary><p class="form-help">Ни один результат не включён заранее. Каждый отмеченный тест передаст название, дату, записанный результат, ссылку и связанные навыки.</p>${(state.character?.assessments || []).map(item => `<label class="assistant-choice"><input type="checkbox" name="assessmentIds" value="${escape(item.id)}"><span><strong>${escape(item.title)}</strong>${item.date ? `<small>${escape(item.date)}</small>` : ''}</span></label>`).join('') || '<p>Внешние тесты пока не добавлены в карту персонажа.</p>'}</details><p class="field-error" role="status"></p><button type="submit" class="button">Подготовить запрос</button><button type="button" class="button secondary" data-action="paste-assistant">У меня уже есть ответ</button></form>`;
}

export function assistantReady(prompt, context = null) {
  const selection = context?.journalSelection;
  return `${exchangeSteps(2)}<p>В запрос включены только выбранные данные. Скопируй его в свой привычный ИИ-чат. Когда получишь ответ с предложениями в формате JSON, вернись сюда и нажми «Вставить ответ».</p>${selection ? `<p class="form-help">Записей журнала передано: ${selection.selected} из ${selection.available}. Полей короткого профиля: ${Object.keys(context.discoveryProfile?.answers || {}).length}.</p>` : ''}<label class="field"><span>Запрос для своего ИИ</span><textarea id="assistant-prompt" rows="10" readonly>${escape(prompt)}</textarea></label><div class="inline-actions"><button type="button" class="button" data-action="copy-assistant">Скопировать запрос</button><button type="button" class="button secondary" data-action="paste-assistant">Вставить ответ</button></div>`;
}

export function assistantProposalForm() {
  return `<form id="assistant-proposal-form">${exchangeSteps(3)}<p>Вставь ответ своего ИИ в формате JSON или выбери его файл. Затем ты увидишь предложения, сможешь их исправить и выбрать, что сохранить.</p><label class="field"><span>Ответ своего ИИ</span><textarea name="proposal" rows="9" maxlength="100000" spellcheck="false" placeholder="Ответ в формате JSON"></textarea></label><label class="field"><span>Или файл JSON · до 100 КБ</span><input type="file" name="file" accept=".json,application/json"></label><details class="assistant-answers"><summary>Формат ответа и источники</summary><p class="form-help">Для ответов v2 сначала подготовь запрос и выбери источники. Ответ на этот запрос можно вернуть сюда; ссылка на невыбранные данные не сохранится. Гипотезы о навыках требуют выбранного источника и в прежнем формате v1.</p></details><p class="field-error" role="status"></p><button class="button" type="submit">Посмотреть предложения</button><button type="button" class="button secondary" data-action="open-assistant">Подготовить запрос с источниками</button></form>`;
}

function itemEditor(state, item, index) {
  const action = item.action, prefix = `item-${index}-`;
  const input = (key, label, value, max = 160, required = true) => `<label class="field"><span>${label}</span><input name="${prefix}${key}" value="${escape(value)}" ${required ? 'required minlength="3"' : ''} maxlength="${max}"></label>`;
  if (action.type === 'save-project') {
    const previous = state.projects?.find(project => project.id === action.id);
    return `${previous ? `<p class="form-help">Сейчас: ${escape(previous.title)} · ${escape(previous.doneCriteria)}</p>` : '<p class="form-help">Новая цель</p>'}${input('title', 'Название цели', action.title)}${input('why', 'Зачем эта цель', action.why, 1000, false)}${input('doneCriteria', 'Как понять, что готово', action.doneCriteria, 1000)}`;
  }
  if (action.type === 'save-profile-note') return `<p class="form-help">Основание: ${action.source.type === 'answer' ? 'Ответ' : 'Запись журнала'} · ${escape(action.source.id)}</p>${input('text', 'Уточнение досье', action.text, 1000)}<label class="field"><span>Как сохранить?</span><select name="${prefix}kind">${options([['hypothesis', 'Предположение для проверки'], ['fact', 'Подтверждаю со своих слов']], action.kind)}</select></label>`;
  if (action.type === 'character-hypothesis') {
    return `<p class="form-help">Гипотеза о навыке · основание: ${sourceNames[action.source.type]} · ${escape(action.source.id)}</p><label class="field"><span>Навык персонажа</span><select name="${prefix}skillId">${options(CHARACTER_SKILLS.map(skill => [skill.id, skill.name]), action.skillId)}</select></label><label class="field"><span>Что стоит проверить?</span><textarea name="${prefix}text" rows="3" required minlength="3" maxlength="2000">${escape(action.text)}</textarea></label><p class="form-help">Источник останется прежним. Сохраняется гипотеза, которую можно проверить практикой; оценки навыков не меняются.</p>`;
  }
  const old = state.tasks.find(task => task.id === action.taskId);
  const project = state.projects.find(project => project.id === action.projectId);
  const target = `<p class="form-help">Цель: ${escape(project?.title || 'Новая цель')} · ${escape(action.projectId)}</p>`;
  return `${target}${old ? `<p class="form-help">Сейчас: ${escape(old.title)} · ${old.minutes} мин</p>` : '<p class="form-help">Новый шаг</p>'}${input('title', 'Что сделать', action.title, 90)}<div class="field-grid"><label class="field"><span>План, минут</span><input name="${prefix}minutes" type="number" required min="5" max="180" value="${action.minutes}"></label><label class="field"><span>Как выполнять?</span><select name="${prefix}kind">${options([['once', 'Один раз'], ['daily', 'Каждый день']], action.kind)}</select></label></div><label class="field"><span>Область практики</span><select name="${prefix}skillId">${options(SKILLS.map(skill => [skill.id, skill.name]), action.skillId)}</select></label>`;
}

function sourceText(context, source) {
  if (!context) return 'Подготовленный контекст отсутствует; содержимое источника не показано.';
  if (source.type === 'profile') return context.discoveryProfile?.answers?.[source.id]?.text;
  if (source.type === 'request' && source.id === 'request') return context.request;
  if (source.type === 'availability' && source.id === 'availableMinutes' && Number.isInteger(context.availableMinutes)) return `${context.availableMinutes} мин`;
  if (source.type === 'project' && context.project?.id === source.id) return `${context.project.title} · ${context.project.doneCriteria}`;
  if (source.type === 'answer') return context.answers?.[source.id]?.answer?.text;
  if (source.type === 'rating') {
    const rating = context.character?.ratings?.[source.id];
    return rating ? `${rating.value ?? 'Неизвестно'} · ${rating.example}` : null;
  }
  const collection = source.type === 'assessment' ? context.assessments : source.type === 'test' ? context.tests : source.type === 'journal' ? context.journal : source.type === 'life-interest' ? context.life?.interests : source.type === 'life-area' ? context.life?.areas : [];
  const item = collection?.find(item => item.id === source.id);
  if (!item) return null;
  if (source.type === 'journal') return `${item.completionStatus === 'cancelled' ? 'Завершение отменено' : outcomeNames[item.outcome] || 'Запись'} · ${item.note} · помощь: ${item.help || 'unknown'}`;
  if (source.type === 'test') return `${item.title} · ответов ${item.answered}/${item.total} · ${item.scales.map(scale => `${scale.name}: ${scale.score ?? 'неизвестно'}`).join('; ')}`;
  if (source.type === 'assessment') return `${item.title} · ${item.result}`;
  return `${item.name} · ${item.note || item.description || 'Без заметки'}`;
}

export function assistantPreview(state, proposal, { context = null } = {}) {
  const taskItem = item => ['add-task', 'update-task'].includes(item.action.type);
  const main = proposal.items.findIndex(taskItem);
  const first = main < 0 ? 0 : main;
  const card = (item, index, checked = true) => `<fieldset class="assistant-item"><legend><label><input type="checkbox" name="items" value="${escape(item.id)}"${checked ? ' checked' : ''}> Предложение ${index + 1}</label></legend><p>${escape(item.reason)}</p>${item.basis?.length ? `<details class="assistant-answers"><summary>На чём основано</summary>${item.basis.map(source => `<p><strong>${escape(sourceNames[source.type])} · ${escape(source.id)}</strong><br>${escape(sourceText(context, source) || 'Источник не включён в подготовленный контекст.')}</p>`).join('')}</details>` : ''}${itemEditor(state, item, index)}${proposal.version === 2 && taskItem(item) ? `<label class="field"><span>Как понять, что шаг готов</span><textarea name="item-${index}-doneCriteria" rows="2" required minlength="1" maxlength="1000">${escape(item.action.doneCriteria)}</textarea></label>` : ''}</fieldset>`;
  const alternatives = proposal.items.map((item, index) => ({ item, index })).filter(({ item, index }) => index !== first && taskItem(item));
  const supporting = proposal.items.map((item, index) => ({ item, index })).filter(({ item, index }) => index !== first && !taskItem(item));
  return `<form id="assistant-apply-form">${exchangeSteps(4)}<p>Выбери нужный вариант. Формулировки, критерий и время можно исправить до сохранения.</p>${proposal.version === 1 ? '<details class="assistant-answers"><summary>О прежнем формате ответа</summary><p class="form-help">Ответ прежнего формата v1: проверяемые основания и критерий шага в нём не предусмотрены. Они не добавляются автоматически.</p></details>' : ''}${card(proposal.items[first], first)}${alternatives.length ? `<details class="assistant-answers"><summary>${proposal.version === 1 ? 'Другие пункты прежнего ответа' : 'Другие варианты'} (${alternatives.length})</summary>${alternatives.map(({ item, index }) => card(item, index, false)).join('')}</details>` : ''}${supporting.length ? `<details class="assistant-answers"><summary>Связанные изменения (${supporting.length})</summary>${supporting.map(({ item, index }) => card(item, index)).join('')}</details>` : ''}<p class="field-error" role="status"></p><button type="submit" class="button">Применить выбранное</button><button type="button" class="button secondary" data-action="paste-assistant">Вернуться к ответу</button></form>`;
}

export function editedProposal(proposal, data) {
  return { ...proposal, items: proposal.items.map((item, index) => {
    const action = { ...item.action };
    const editable = action.type === 'character-hypothesis' ? ['text', 'skillId'] : action.type === 'save-profile-note' ? ['text', 'kind'] : action.type === 'save-project' ? ['title', 'why', 'doneCriteria'] : ['title', 'kind', 'skillId', ...(proposal.version === 2 ? ['doneCriteria'] : [])];
    for (const field of editable) if (data.has(`item-${index}-${field}`)) action[field] = String(data.get(`item-${index}-${field}`)).trim();
    if (['add-task', 'update-task'].includes(action.type) && data.has(`item-${index}-minutes`)) action.minutes = Number(data.get(`item-${index}-minutes`));
    return { ...item, action };
  }) };
}

export function profileNotesView(state) {
  return state.profileNotes?.length ? `<section class="projects-section"><h2 class="paper-label">Мои наблюдения о себе</h2>${state.profileNotes.map(note => `<article class="assistant-item"><strong>${note.kind === 'hypothesis' ? 'Предположение для проверки' : 'Подтверждено со своих слов'}</strong><p>${escape(note.text)}</p><p class="form-help">Основание: ${note.source.type === 'answer' ? 'ответ' : 'запись'} ${escape(note.source.id)}</p></article>`).join('')}</section>` : '';
}
