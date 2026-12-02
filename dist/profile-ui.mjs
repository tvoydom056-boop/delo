import { SKILLS, PERKS, ROUTES, QUESTIONS, QUESTION_BLOCKS, STARTER_IDS, recommendProfile, activeChapters, routeChapter, chapterProgress, developmentPoints, earnedXp, demoXp, dayKey, calendarDays, periodStats, weeklyStats, attemptSeries } from './state.mjs';

import { renderCharacterView } from './character-stage.mjs';
import { activityXp } from './activity-rewards.mjs';
import { projectAttemptView } from './attempt-core.mjs';

export const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
export const routeName = id => ROUTES.find(route => route.id === id)?.name || 'Личная практика';
export const statusNames = { answered: 'Есть ответ', skipped: 'Пропускаю', unknown: 'Пока не знаю', untried: 'Не пробовал', unavailable: 'Не было возможности' };
export const criterionNames = { done: 'Выполнен', partial: 'Частично', no: 'Пока нет', unknown: 'Нельзя оценить' };
export const helpNames = { unknown: 'Не указано', none: 'Без помощи', references: 'Справочники и материалы', ai: 'С помощью ИИ', person: 'С помощью человека' };
export const attemptOutcomeNames = { completed: 'Выполнено', partial: 'Сделано частично', unsuccessful: 'Попробовал, не получилось', deferred: 'Отложено' };
export const executionModeNames = { unknown: 'Не указано', own: 'Основную работу сделал сам', assisted: 'Выполнял вместе с помощником', delegated: 'Основную работу сделал помощник' };
export const difficultyNames = { intro: 'Начальная', standard: 'Обычная', advanced: 'Повышенная' };
export const quietMode = state => state.profile?.gameMode === 'quiet';
export const chapterDay = (chapter, now = new Date()) => Math.max(1, Math.floor((Date.parse(`${dayKey(chapter.review?.completedAt || now)}T00:00:00Z`) - Date.parse(`${dayKey(chapter.startedAt)}T00:00:00Z`)) / 86400000) + 1);
export const dateLabel = (value = new Date(), time = false) => new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Baku', day: 'numeric', month: 'long', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(new Date(String(value).length === 10 ? `${value}T12:00:00Z` : value));
export const options = (entries, value) => entries.map(([id, label]) => `<option value="${escape(id)}" ${id === value ? 'selected' : ''}>${escape(label)}</option>`).join('');
export const routeOptions = (value, empty = 'Без маршрута') => options([['', empty], ...ROUTES.map(route => [route.id, route.name])], value || '');

export function safeLink(url) {
  if (!/^https?:\/\//i.test(url || '')) return '';
  return `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">Открыть результат ↗</a>`;
}

function heading(label) { return `<div class="section-heading"><h2 class="paper-label">${label}</h2></div>`; }
function action(label, action, extra = '', secondary = false) { return `<button type="button" class="button${secondary ? ' secondary' : ''}" data-action="${action}" ${extra}>${label}</button>`; }

export function renderQuestionnaire(state) {
  const questionnaire = state.questionnaire;
  const ids = questionnaire.mode === 'full' ? QUESTIONS.map(question => question.id) : STARTER_IDS;
  const id = ids.includes(questionnaire.lastQuestion) ? questionnaire.lastQuestion : ids[0];
  const question = QUESTIONS.find(item => item.id === id);
  const answer = questionnaire.answers[id] || { status: 'answered', text: '', tags: [], minimumMinutes: null, comfortableMinutes: null };
  const index = ids.indexOf(id);
  const block = QUESTION_BLOCKS.find(item => item.id === question.block);
  const processed = ids.filter(item => questionnaire.answers[item]).length;
  const tagged = ['Q02', 'Q17', 'Q21'].includes(id);
  return `<section aria-labelledby="questionnaire-heading">
    <div class="section-tools"><div class="section-heading"><h2 class="paper-label" id="questionnaire-heading">Знакомство с персонажем</h2></div><button class="text-button" type="button" data-action="profile-dossier">К досье</button></div>
    <p class="small-copy">Это авторская анкета настройки, а не тест способностей. Ответы подсказывают маршрут и условия практики. Любой вопрос можно пропустить.</p>
    <div class="inline-actions section-top"><button class="button ${questionnaire.mode === 'starter' ? '' : 'secondary'}" type="button" data-action="question-mode" data-mode="starter">12 стартовых вопросов</button><button class="button ${questionnaire.mode === 'full' ? '' : 'secondary'}" type="button" data-action="question-mode" data-mode="full">Все 64 вопроса</button></div>
    <div class="answer-progress"><label for="question-progress">Обработано ${processed} из ${ids.length} вопросов · ответы сохраняются при вводе</label><progress id="question-progress" value="${processed}" max="${ids.length}"></progress></div>
    <div class="questionnaire-layout"><nav class="question-blocks" aria-label="Блоки анкеты">${QUESTION_BLOCKS.filter(item => item.ids.some(value => ids.includes(value))).map(item => {
      const blockIds = item.ids.filter(value => ids.includes(value));
      return `<button class="${item.id === block.id ? 'active' : ''}" type="button" data-action="question-jump" data-question="${blockIds[0]}"><strong>${item.id}.</strong> ${escape(item.title)}<small>${blockIds.filter(value => questionnaire.answers[value]).length} / ${blockIds.length} обработано</small></button>`;
    }).join('')}</nav>
    <div><form id="question-form" class="question-sheet" data-question="${id}" data-mode="${questionnaire.mode}">
      <p class="eyebrow">${id} · вопрос ${index + 1} из ${ids.length}</p><h3>${escape(question.prompt)}</h3>
      ${question.hint ? `<p class="small-copy">${escape(question.hint)}</p>` : ''}
      <label class="field question-status" for="answer-status"><span>Как ответишь?</span><select id="answer-status" name="status">${options(Object.entries(statusNames), answer.status)}</select></label>
      ${question.type === 'minutes' ? `<div class="field-grid"><label class="field" for="answer-minimum"><span>Минимум минут в неделю</span><input id="answer-minimum" type="number" name="minimumMinutes" min="0" max="10080" step="1" value="${answer.minimumMinutes ?? ''}" placeholder="Например, 30"></label><label class="field" for="answer-comfortable"><span>Комфортный объём, минут</span><input id="answer-comfortable" type="number" name="comfortableMinutes" min="0" max="10080" step="1" value="${answer.comfortableMinutes ?? ''}" placeholder="Например, 120"></label></div>` : ''}
      <label class="field" for="answer-text"><span>${question.type === 'minutes' ? 'Комментарий, если нужен' : 'Твой ответ'}</span><textarea id="answer-text" name="text" maxlength="4000" rows="5" placeholder="Своими словами. Можно коротко.">${escape(answer.text)}</textarea></label>
      ${tagged ? `<fieldset><legend>${id === 'Q02' ? 'С каким маршрутом связана цель?' : 'Какие маршруты хочешь попробовать?'}</legend><p class="field-hint">Выбери явно. Свободный текст не разбирается автоматически. ${id === 'Q21' ? 'Для пробы выбери до двух маршрутов.' : ''}</p><div class="choice-tags">${ROUTES.map(route => `<label class="choice-tag"><input type="${id === 'Q02' ? 'radio' : 'checkbox'}" name="tags" value="${route.id}" ${answer.tags.includes(route.id) ? 'checked' : ''}><span>${escape(route.name)}</span></label>`).join('')}</div></fieldset>` : ''}
      <p class="field-error" id="answer-error" role="status"></p>
      <div class="question-navigation"><button class="button secondary" type="submit" name="direction" value="previous" ${index === 0 ? 'disabled' : ''}>Назад</button><button class="button" type="submit" name="direction" value="next">${index === ids.length - 1 ? 'К предварительному досье' : 'Сохранить и дальше'}</button></div>
      <div class="inline-actions"><button class="button secondary" type="button" data-action="skip-question">Пропустить вопрос</button><button class="button secondary" type="button" data-action="profile-preview">Посмотреть досье</button></div>
    </form>
    <div class="question-jump" aria-label="Перейти к вопросу">${ids.map((value, number) => `<button type="button" data-action="question-jump" data-question="${value}" class="${value === id ? 'active ' : ''}${questionnaire.answers[value] ? 'answered' : ''}" aria-label="${value}, ${questionnaire.answers[value] ? statusNames[questionnaire.answers[value].status] : 'нет ответа'}">${number + 1}</button>`).join('')}</div><p class="question-count">${escape(block.description)}</p></div></div>
  </section>`;
}

export function renderProfilePreview(state) {
  const result = recommendProfile(state);
  const profile = state.profile || result;
  return `<section><div class="section-tools">${heading('Предварительное досье')}<button class="text-button" type="button" data-action="question-continue">Вернуться к ответам</button></div>
    <p class="small-copy">Ты выбрал цель и описал свой опыт. Проверь, верно ли это отражено ниже. Маршруты — предложение для практики; выбор можно изменить.</p>
    <div class="profile-grid section-top"><div class="character-paper"><div class="character-portrait art" style="--art:0" role="img" aria-label="Портрет персонажа"></div><div class="character-info"><h2>Исследователь</h2><p class="character-title">${result.answered} ответов в досье</p><span class="demo-label">Предварительный профиль</span></div></div>
    <div><form id="profile-form" class="question-sheet"><label class="field" for="profile-goal"><span>Твоя цель</span><textarea id="profile-goal" name="goal" required minlength="3" maxlength="160" rows="3">${escape(profile.goal || state.goal)}</textarea></label>
      <label class="field" for="profile-primary"><span>Главный маршрут</span><select id="profile-primary" name="primaryRoute">${options(ROUTES.map(route => [route.id, route.name]), profile.primaryRoute || result.primaryRoute || ROUTES[0].id)}</select></label>
      <label class="field" for="profile-secondary"><span>Дополнительный маршрут</span><select id="profile-secondary" name="secondaryRoute">${routeOptions(profile.secondaryRoute, 'Пока не выбираю')}</select></label>
      <div class="field-grid"><label class="field" for="profile-minimum"><span>Минимум минут в неделю</span><input id="profile-minimum" name="minimumMinutes" type="number" min="0" max="10080" value="${profile.minimumMinutes ?? result.minimumMinutes ?? ''}"></label><label class="field" for="profile-weekly"><span>Комфортный объём, минут</span><input id="profile-weekly" name="weeklyMinutes" type="number" min="0" max="10080" value="${profile.weeklyMinutes ?? result.weeklyMinutes ?? ''}"></label></div>
      <label class="field" for="profile-game-mode"><span>Как показывать развитие?</span><select id="profile-game-mode" name="gameMode">${options([['full', 'XP и перки'], ['quiet', 'Спокойный режим']], profile.gameMode || 'full')}</select></label><p class="form-help">В спокойном режиме скрыты игровые счётчики и магазин перков. Журнал, работы и аналитика остаются. Это твой явный выбор; вопросы блока H помогают описать игровые предпочтения.</p>
      <p class="form-help">Пустое время означает, что бюджет пока не выбран. Цель и маршруты можно пересмотреть.</p><p class="field-error" id="profile-error" role="status"></p><button class="button" type="submit">Подтвердить досье</button></form>
      <div class="recommendation"><h3>Почему предложен этот путь</h3>${result.reasons.length ? result.reasons.map(reason => `<p>${escape(routeName(reason.routeId))} · твой выбор в ${reason.questionId}</p>`).join('') : '<p>Явные направления пока не выбраны. Организация предложена как начальная проба; можно выбрать любой другой маршрут.</p>'}<p class="quiet-note">Нет вывода о врождённом таланте. Анкета не открывает освоенные этапы и не начисляет XP.</p></div>
      ${renderProfileSources(result)}
    </div></div></section>`;
}

function renderProfileSources(result) {
  return `<section class="section-top">${heading('Что ты рассказал')}<div class="review-list">${result.sections.length ? result.sections.map(section => `<article class="review-item"><strong>${escape(section.label)}</strong><p>${escape(section.text)}</p><div class="tag-list">${section.ids.map(id => `<button class="tag" type="button" data-action="edit-answer" data-question="${id}">Изменить ${id}</button>`).join('')}</div></article>`).join('') : '<p class="empty-note">Здесь появятся твои ответы с указанием исходных вопросов.</p>'}</div></section>`;
}

export function renderSettingsView(state, ui = {}) {
  return `<div class="settings-view"><p class="view-description">Профиль хранится в этом браузере. Облачной синхронизации нет. Для переноса данных скачай резервную копию.</p><div class="settings-card"><section class="storage-tools"><h2>Резервная копия</h2><p class="small-copy">Файл содержит цели, ответы, задания и историю. Его можно сохранить у себя и восстановить в другом браузере.</p><div class="inline-actions">${action('Скачать резервную копию', 'export-backup', '', true)}${action('Восстановить из копии', 'import-backup', '', true)}${ui.migrationBackupAvailable ? action('Скачать исходную копию', 'export-migration-backup', '', true) : ''}${ui.previousBackupAvailable ? action('Скачать предыдущую копию', 'export-previous', '', true) : ''}</div></section></div><section class="settings-card"><h2>Игровое оформление</h2><p>${quietMode(state) ? 'Включён спокойный режим: игровые счётчики скрыты.' : 'Включено игровое оформление с опытом и наградами.'}</p>${action(state.profile ? 'Настроить досье и режим' : 'Настроить досье', 'profile-preview', '', true)}<p class="small-copy">Режим сохраняется в настройках досье. Изменение оформления не удаляет прогресс.</p></section><details class="ui-disclosure"><summary>Сброс данных</summary><div class="reset-zone"><p>Полный сброс удалит ответы, цели и историю из активного дела в этом браузере.</p><button type="button" class="text-button" data-action="reset">Сбросить все данные</button></div></details></div>`;
}

export function renderProfileView(state, ui, icon, selectedSkill = 'attention') {
  if (ui.profileTab === 'questionnaire') return renderQuestionnaire(state);
  if (ui.profileTab === 'preview') return renderProfilePreview(state);
  const recommendation = recommendProfile(state);
  const points = developmentPoints(state);
  const quiet = quietMode(state);
  return `<div class="dossier-sections"><div class="profile-stats">${quiet ? '' : `<div class="profile-stat"><strong>${earnedXp(state)}</strong><span>заработанных XP</span></div><div class="profile-stat"><strong>${points}</strong><span>очков развития</span></div>`}<div class="profile-stat"><strong>${state.chapters.filter(chapter => chapter.review).length}</strong><span>завершённых глав</span></div></div>
    ${!quiet && activityXp(state) ? `<p class="small-copy">Из них ${activityXp(state)} XP за результаты из дневника, включая поручения ИИ. Они не меняют оценки навыков и очки развития.</p>` : ''}
    ${demoXp(state) && !quiet ? `<p class="legacy-note">Старая демо-база: ${demoXp(state)} XP. Сохранена отдельно, не входит в заработанное и статистику действий.</p>` : ''}${quiet ? '' : `<details class="ui-disclosure" data-dossier-section="perks"><summary>Перки · ${points} ${points === 1 ? 'очко' : 'очков'} развития</summary><section class="section-top">${heading('Твои перки')}<p class="small-copy">Первый завершённый проход каждого маршрута даёт одно очко. Титул маршрута открывается после его главы и стоит одно очко. Общие титулы доступны за любое заработанное очко.</p>
      <div class="perk-grid">${PERKS.map(perk => {
        const owned = state.perks.includes(perk.id);
        const selected = state.activeTitle === perk.id;
        const route = ROUTES.find(item => item.perk.id === perk.id);
        const routeReady = !route || state.chapters.some(chapter => chapter.routeId === route.id && chapter.review);
        const label = !routeReady ? `Заверши главу «${route.name}»` : points ? 'Открыть за 1 очко' : 'Нужно 1 очко';
        return `<article class="perk-card${owned ? ' owned' : ''}"><span class="perk-symbol">${icon(perk.symbol)}</span><h3>${escape(perk.name)}</h3><p>${escape(perk.description)}</p>${owned ? `<span class="perk-owned">${icon('tick')} Перк открыт</span>${action(selected ? 'Титул выбран' : 'Выбрать титул', 'select-title', `data-perk="${perk.id}" ${selected ? 'disabled' : ''}`, true)}` : action(escape(label), 'buy-perk', `data-perk="${perk.id}" ${points < 1 || !routeReady ? 'disabled' : ''}`, !points || !routeReady)}</article>`;
      }).join('')}</div>
    </section></details>`}<div class="profile-data-link"><p>Резервные копии и восстановление доступны в настройках.</p>${action('Настройки и данные', 'navigate', 'data-page="settings"', true)}</div><details class="ui-disclosure"><summary>Мои ответы и настройки</summary><div class="action-stack">${action(recommendation.processed ? 'Продолжить анкету' : 'Начать с 12 вопросов', 'question-start', 'data-mode="starter"')}${action('Все 64 вопроса', 'question-start', 'data-mode="full"', true)}${action(state.profile ? 'Изменить досье' : 'Настроить вручную', 'profile-preview', '', true)}</div><section class="section-top">${heading('Характеристики досье')}
      ${state.profile ? `<div class="profile-summary"><div class="profile-fact"><small>Выбранный результат</small><strong>${escape(state.profile.goal)}</strong></div><div class="profile-fact"><small>Направление практики</small><strong>${escape(routeName(state.profile.primaryRoute))}${state.profile.secondaryRoute ? ` + ${escape(routeName(state.profile.secondaryRoute))}` : ''}</strong></div><div class="profile-fact"><small>Реальный бюджет</small><strong>${state.profile.weeklyMinutes === null ? 'Пока не выбран' : `${state.profile.weeklyMinutes} мин в неделю`}</strong>${state.profile.minimumMinutes !== null ? `<p class="small-copy">Минимум: ${state.profile.minimumMinutes} мин</p>` : ''}</div><div class="profile-fact"><small>Основания профиля</small><strong>${recommendation.answered} ответов · ${state.attempts.length} практических работ</strong><p class="small-copy">Ответы и самоотчёты учитываются раздельно.</p></div></div>` : `<div class="notice-panel"><h3>Сначала выбери свою точку</h3><p>12 вопросов помогут выбрать цель, маршрут и ритм. Можно сразу выбрать путь вручную.</p><div class="inline-actions">${action('Пройти 12 вопросов', 'question-start', 'data-mode="starter"')}${action('Выбрать путь вручную', 'navigate', 'data-page="path"', true)}</div></div>`}
    </section>
    ${state.profile ? `<div class="profile-fact"><small>Режим интерфейса · предпочтения блока H</small><strong>${quiet ? 'Спокойный режим' : 'XP и перки'}</strong><button class="text-button" type="button" data-action="profile-preview">Изменить режим</button></div>` : ''}
    ${renderProfileSources(recommendation)}</details><details class="ui-disclosure"><summary>3D-персонаж</summary>${renderCharacterView(state, selectedSkill)}</details><details class="panel section-top"><summary>Как устроено досье</summary><p>Интересы, удобные условия и самоописание показываются отдельно от результатов работ. XP отмечает действия. Самопроверки сохраняют твою оценку без независимой проверки.</p><p>Работы сравниваются по одной рубрике, сложности и помощи. Изменения по критериям описывают эти работы; общего процента развития человека здесь нет.</p><p class="small-copy"><a href="https://pubmed.ncbi.nlm.nih.gov/26479070/" target="_blank" rel="noopener noreferrer">Исследование мониторинга прогресса</a> · <a href="https://research.aalto.fi/en/publications/towards-understanding-the-effects-of-individual-gamification-elem/" target="_blank" rel="noopener noreferrer">Исследование игровых очков</a></p></details></div>`;
}

function renderChapterRhythm(chapter) {
  const day = chapterDay(chapter);
  return `<section class="chapter-rhythm" aria-label="Ориентиры главы"><div class="section-tools"><div><p class="eyebrow">${chapter.review ? 'Глава завершена' : 'Текущий ритм'}</p><h3>День ${day} главы</h3></div><button type="button" class="text-button" data-action="chapter-note" data-chapter="${escape(chapter.id)}">Записать обзор</button></div><div class="rhythm-markers">${[[7, 'Обзор того, что получается'], [13, 'Новая сопоставимая работа'], [14, 'Разбор и следующий шаг']].map(([number, label]) => `<div class="rhythm-marker${day >= number ? ' reached' : ''}"><strong>День ${number}</strong><span>${label}</span></div>`).join('')}</div><p class="small-copy">Это ориентиры, а не сроки. Обзор доступен в любой день; этапы открываются по результатам практики.</p></section>`;
}

function renderDistrictTile(route, chapter, progress, index) {
  const label = ['Исходная проба', 'Три практики', 'Новая работа', 'Разбор главы'][index];
  const done = !!progress?.done[index];
  let attributes = `data-action="mosaic-step" data-route="${route.id}" data-step="${index}"`;
  let destination = 'посмотреть условия этапа';
  if (done && index === 0) { attributes = `data-action="view-attempt" data-attempt="${escape(progress.baseline.id)}"`; destination = 'открыть исходную работу'; }
  if (done && index === 1) { const day = progress.practices[2]?.day || dayKey(chapter.startedAt); attributes = `data-action="practice-day" data-route="${route.id}" data-day="${day}"`; destination = `открыть журнал за ${dateLabel(day)}`; }
  if (done && index === 2) { attributes = `data-action="view-attempt" data-attempt="${escape(progress.repeat.id)}"`; destination = 'открыть новую работу'; }
  if (done && index === 3) { attributes = `data-action="view-review" data-chapter="${escape(chapter.id)}"`; destination = 'открыть разбор'; }
  return `<button type="button" class="district-tile${done ? ' filled' : ''}" ${attributes} aria-label="${escape(`${route.name} · ${label}: ${destination}`)}" title="${escape(label)}">${done ? '✓' : index + 1}</button>`;
}

export function renderPathContext(state, ui, icon) {
  const route = ROUTES.find(item => item.id === ui.routeId) || ROUTES.find(item => item.id === state.profile?.primaryRoute) || ROUTES[0];
  const chapter = routeChapter(state, route.id);
  const progress = chapter ? chapterProgress(state, chapter) : null;
  const started = activeChapters(state);
  return `<section class="development-context" aria-label="Условия и история маршрута">
    ${chapter ? renderChapterRhythm(chapter) : ''}
    <div class="inline-actions section-top">${!chapter || progress.complete ? action(chapter ? 'Начать новую главу' : 'Начать главу', 'start-chapter', `data-route="${route.id}" ${started.length >= 2 ? 'disabled' : ''}`) : action('Архивировать главу', 'archive-chapter', `data-chapter="${escape(chapter.id)}"`, true)}${!state.profile ? action('Настроить персонажа', 'question-start', 'data-mode="starter"', true) : ''}</div>
    <p class="quiet-note">Открытых глав: ${started.length} / 2. Можно идти своим темпом. Повторная глава этого маршрута сохранит новые работы без повторного очка.</p>
    <details class="panel section-top"><summary>Что проверяется в этом маршруте</summary><ul>${route.criteria.map(criterion => `<li>${escape(criterion)}</li>`).join('')}</ul><p class="quiet-note">Каждый критерий отмечается отдельно. Сохраняются помощь, сложность и твоя запись результата.</p></details>
    <section class="section-top">${heading('Кварталы твоего дела')}<p class="small-copy">Одно окно — один этап последней главы. Нажми на заполненное окно, чтобы открыть работу, день практики или разбор. Пустое покажет условия следующего шага.</p><div class="districts">${ROUTES.map(item => {
      const latest = routeChapter(state, item.id);
      const value = latest ? chapterProgress(state, latest) : null;
      return `<article class="district"><h3>${escape(item.name)}</h3><div class="district-tiles" aria-label="${escape(item.name)}: ${value?.completedCount || 0} из 4 этапов">${[0, 1, 2, 3].map(index => renderDistrictTile(item, latest, value, index)).join('')}</div><p>${value?.complete ? 'Глава сохранена в досье' : latest ? 'Глава в работе' : 'Место для первой главы'}</p></article>`;
    }).join('')}</div></section>
    <section class="panel section-top"><h3>Тело и личный ритм</h3><p>Прогулки, движение и перерывы остаются личными практиками. Здесь видны выполненные действия, известное время и наблюдения. Медицинских оценок и рангов физической формы нет.</p>${action('Добавить личную практику', 'add-task', 'data-skill="body"', true)}</section>
    ${state.chapters.some(item => item.archivedAt) ? `<details class="panel section-top"><summary>Архив глав</summary><div class="review-list">${state.chapters.filter(item => item.archivedAt).map(item => `<article class="review-item"><strong>${escape(routeName(item.routeId))} · ${dateLabel(item.startedAt)}</strong><p>${escape(item.goal)}</p><small>Архивировано ${dateLabel(item.archivedAt)}</small></article>`).join('')}</div></details>` : ''}
  </section>`;
}
export function renderChecksView(state) {
  const routes = ROUTES.map(route => {
    const chapter = routeChapter(state, route.id);
    return { route, chapter, progress: chapter ? chapterProgress(state, chapter) : null };
  });
  const current = routes.filter(item => item.chapter && !item.progress.complete);
  const completed = routes.filter(item => item.progress?.complete);
  const unstarted = routes.filter(item => !item.chapter);
  const renderCard = ({ route, chapter, progress }) => {
    const skill = SKILLS.find(item => item.id === route.skillId);
    return `<article class="check-card ${progress?.complete ? 'passed' : chapter ? 'available' : ''}"><div class="check-card-header"><div class="check-portrait art" style="--art:${skill.art}" aria-hidden="true"></div><div><h3>${escape(route.name)}</h3><small>${progress ? `${progress.completedCount} / 4 этапа` : 'Глава ещё не начата'}</small></div></div><div class="check-card-body"><p>${escape(route.challenge)}</p>${chapter ? `${action(progress.baseline ? 'Смотреть исходную работу' : 'Записать исходную работу', progress.baseline ? 'view-attempt' : 'open-attempt', progress.baseline ? `data-attempt="${escape(progress.baseline.id)}"` : `data-chapter="${escape(chapter.id)}" data-stage="baseline"`, !!progress.baseline)}${progress.repeat ? action('Смотреть повторную работу', 'view-attempt', `data-attempt="${escape(progress.repeat.id)}"`, true) : action('Записать повторную работу', 'open-attempt', `data-chapter="${escape(chapter.id)}" data-stage="repeat" ${progress.nextStep !== 'repeat' ? 'disabled' : ''}`, progress.nextStep !== 'repeat')}${progress.nextStep === 'practice' ? action('Перейти к практикам', 'go-route', `data-route="${route.id}"`) : progress.nextStep === 'review' ? action('Разобрать главу', 'finish-chapter', `data-chapter="${escape(chapter.id)}"`) : progress.complete ? action('Читать разбор главы', 'view-review', `data-chapter="${escape(chapter.id)}"`, true) : ''}` : action('Посмотреть путь', 'go-route', `data-route="${route.id}"`, true)}${chapter && !progress.repeat ? `<small class="muted">${progress.baseline ? `Связанных выполнений после исходной работы: ${progress.practiceCount} / 3. Затем откроется повторная работа.` : 'Сначала исходная работа, затем три связанных выполнения и повторная работа по тем же критериям.'}</small>` : ''}</div></article>`;
  };
  return `<section class="checks-screen"><div class="page-intro"><h2 class="paper-label">Проверить на деле</h2><p>Сравни исходную работу с повторной после практики. Критерии, сложность и помощь сохраняются. Это самоотчёт, без независимой оценки.</p></div>
    ${current.length ? `<section aria-labelledby="current-checks-title"><div class="section-heading"><h2 class="paper-label" id="current-checks-title">Главы в работе</h2></div><div class="checks-grid">${current.map(renderCard).join('')}</div></section>` : `<p class="empty-note">Нет открытых глав. Выбери главу, чтобы сохранить исходную работу и начать практику.</p>${action('Выбрать главу в «Развитии»', 'navigate', 'data-page="path"')}`}
    ${state.attempts.length ? `<section class="section-top">${heading('Сохранённые работы')}<div class="history-list">${[...state.attempts].sort((a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt)).map(attempt => `<article class="history-item"><div><p>${escape(routeName(attempt.routeId))} · ${attempt.stage === 'baseline' ? 'исходная работа' : 'повторная работа'}</p><small>${dateLabel(attempt.recordedAt, true)} · ${escape(difficultyNames[attempt.difficulty])} · ${escape(helpNames[attempt.help])}</small><button class="text-button" type="button" data-action="view-attempt" data-attempt="${escape(attempt.id)}">Открыть работу</button></div><strong>${attempt.criteria.filter(value => value === 'done').length} / ${attempt.criteria.length}</strong></article>`).join('')}</div></section>` : ''}
    ${completed.length ? `<details class="ui-disclosure"><summary>Завершённые главы · ${completed.length}</summary><div class="checks-grid">${completed.map(renderCard).join('')}</div></details>` : ''}
    ${unstarted.length ? `<details class="ui-disclosure"><summary>Другие пути · ${unstarted.length}</summary><div class="checks-grid">${unstarted.map(renderCard).join('')}</div></details>` : ''}
    ${Object.keys(state.checks).length ? `<details class="ui-disclosure"><summary>Самопроверки старого прототипа · ${Object.keys(state.checks).length}</summary><div class="review-list">${Object.entries(state.checks).map(([id, check]) => `<article class="review-item"><strong>${escape(SKILLS.find(skill => skill.id === id).name)} · ${dateLabel(check.passedAt)}</strong><p>${escape(check.note)}</p><small>Самоотчёт из версии 1. Очко и титулы сохранены; этапы новых маршрутов не начислены.</small></article>`).join('')}</div></details>` : ''}
  </section>`;
}

function durationText(stats) {
  const known = stats.knownDuration || 0;
  return known ? `${stats.minutes} мин · время известно для ${known} из ${stats.totalSessions} записей` : 'Фактическое время пока не записано';
}

function renderJournalEntry(state, entry, reflectionView) {
  const attempt = projectAttemptView(state, entry);
  const project = attempt ? (state.projects || []).find(item => item.id === attempt.projectId) : null;
  const outcome = attempt?.cancelled ? 'Завершение отменено' : attemptOutcomeNames[attempt?.outcome];
  const review = attempt?.projectId ? `<button class="text-button" type="button" data-action="journey-review" data-entry="${escape(entry.id)}"${entry.completionKey ? ` data-key="${escape(entry.completionKey)}"` : ''}>${entry.reflection ? 'Изменить разбор' : 'Короткий разбор'}</button>` : '';
  return `<article class="journal-entry"><header><h3>${escape(attempt?.title || routeName(entry.routeId))}</h3><time datetime="${escape(entry.updatedAt)}">${dateLabel(entry.updatedAt, true)}</time></header>${attempt ? `<p class="journal-attempt-outcome${attempt.cancelled ? ' is-cancelled' : ''}">${escape(outcome)}${project ? ` · ${escape(project.title)}` : ''}</p>` : ''}<p>${escape(entry.note)}</p>${entry.url ? `<p>${safeLink(entry.url)}</p>` : ''}${attempt?.doneCriteria ? `<p class="journal-attempt-criterion"><span>Критерий в момент попытки</span>${escape(attempt.doneCriteria)}</p>` : ''}${entry.nextStep && !entry.reflection ? `<small>Следующий шаг: ${escape(entry.nextStep)}</small>` : ''}${entry.obstacle ? `<small>Что мешало или помогло: ${escape(entry.obstacle)}</small>` : ''}${entry.ifThen ? `<small>Если — то: ${escape(entry.ifThen)}</small>` : ''}<small>${entry.actualMinutes == null ? 'Время не указано' : `${entry.actualMinutes} мин`} · ${escape(helpNames[entry.help] || helpNames.unknown)}${attempt ? ` · ${escape(executionModeNames[attempt.executionMode] || executionModeNames.unknown)}` : entry.completionKey ? ' · запись к заданию' : ' · отдельное наблюдение'}</small>${reflectionView(entry)}<div class="journal-entry-actions">${review}<button class="text-button" type="button" data-action="edit-journal" data-entry="${escape(entry.id)}">Изменить запись</button></div></article>`;
}

export function renderJournalView(state, ui, reflectionView = () => '') {
  const routeId = ui.journalRoute || null;
  const days = calendarDays(state, { routeId, days: 84 });
  const chosenDay = ui.journalDay || dayKey();
  const dayStats = periodStats(state, { routeId, startDay: chosenDay, endDay: chosenDay });
  const weekly = weeklyStats(state, { routeId });
  const entries = state.journal.filter(entry => (!routeId || entry.routeId === routeId) && entry.day === chosenDay);
  const completions = state.completions.filter(entry => entry.day === chosenDay && (!routeId || entry.routeId === routeId));
  const series = attemptSeries(state, routeId);
  return `<section class="journal-screen"><div class="section-tools journal-actions"><p>Записи и результаты за выбранный день</p><button class="button" type="button" data-action="new-journal" data-day="${chosenDay}">Добавить запись</button></div><div class="journal-filters"><label for="journal-date">Дата<input id="journal-date" class="dark-select" type="date" max="${dayKey()}" value="${chosenDay}" data-focus="journal-date"></label><label for="journal-route">Маршрут<select id="journal-route" class="dark-select" data-action="filter-journal" data-focus="journal-route">${routeOptions(routeId, 'Все маршруты и личные практики')}</select></label></div><section><div class="section-tools">${heading(`Записи · ${dateLabel(chosenDay)}`)}</div>${entries.length ? entries.map(entry => renderJournalEntry(state, entry, reflectionView)).join('') : '<p class="journal-empty">Пока нет наблюдений за этот день. Можно сохранить результат, то, что помогло, и следующий маленький шаг.</p>'}</section><details class="ui-disclosure" id="journal-statistics"${ui.journalStatisticsOpen ? ' open' : ''}><summary>Календарь и сравнения</summary><div class="journal-layout"><div><section class="panel" aria-labelledby="calendar-heading"><h3 id="calendar-heading">84 дня, один след за другим</h3><p class="small-copy">Клетка — день. Насыщенность означает число завершённых заданий. Пустая клетка означает отсутствие записанных завершений.</p><div class="heatmap-wrap"><div class="heatmap" aria-label="Календарь выполненных заданий">${days.map(day => `<button class="heat-cell${day.day === dayKey() ? ' today' : ''}${day.day === chosenDay ? ' selected' : ''}" type="button" data-action="select-day" data-day="${day.day}" data-level="${Math.min(day.count, 3)}" aria-label="${dateLabel(day.day)}: ${day.count} завершений, ${day.xp} XP" title="${day.day} · ${day.count} завершений"></button>`).join('')}</div><div class="heatmap-caption"><span>${dateLabel(days[0].day)} — ${dateLabel(days[days.length - 1].day)}</span><span class="heatmap-legend">Задания <i></i>0 <i></i>1 <i></i>2 <i></i>3+</span></div></div>
        <div class="day-detail"><h3>${dateLabel(chosenDay)}</h3><p>${dayStats.count} заданий · ${dayStats.xp} XP · ${dayStats.stageCount} новых этапов</p><p>${durationText(dayStats)}</p>${completions.length ? `<ul>${completions.map(entry => `<li>${escape(entry.title)} · ${entry.actualMinutes === null ? 'время не записано' : `${entry.actualMinutes} мин`}</li>`).join('')}</ul>` : ''}</div>
      </section></div><aside class="journal-sidebar">
      <section class="panel"><h3>Неделя к неделе</h3><p class="small-copy">Сравниваются два периода по семь завершённых дней. Сегодняшний незаконченный день не включён.</p>${weekly.ready ? `<p class="quiet-note">${dateLabel(weekly.current.startDay)} — ${dateLabel(weekly.current.endDay)}</p><div class="metric-grid"><div class="metric"><strong>${weekly.current.count}</strong><span>заданий</span><strong class="metric-change">${weekly.current.count - weekly.previous.count >= 0 ? '+' : ''}${weekly.current.count - weekly.previous.count} к прошлой неделе</strong></div><div class="metric"><strong>${weekly.current.activeDays} / 7</strong><span>дней с действиями</span></div><div class="metric"><strong>${weekly.current.xp}</strong><span>XP практики</span></div></div><p class="small-copy">${durationText(weekly.current)}</p><p class="quiet-note">Предыдущая неделя: ${weekly.previous.count} заданий, ${weekly.previous.activeDays} активных дней. Изменение активности не является процентом роста способности.</p>` : '<div class="comparison-empty">Для двух полных недель нужны 14 завершённых дней наблюдения. Действия за сегодня уже видны в календаре.</div>'}</section>
      <section class="panel"><h3>Работы и критерии</h3><p class="small-copy">Сопоставляем одну рубрику, сложность и помощь. «Нельзя оценить» остаётся неизвестным.</p>${series.length ? series.map(item => renderSeries(item)).join('') : '<div class="comparison-empty">Появится после исходной пробы. Новая сопоставимая работа покажет изменения по конкретным критериям.</div>'}</section>
    </aside></div></details></section>`;
}

function renderSeries(series) {
  const first = series.baseline;
  const latest = series.latest;
  const ready = series.comparable && first && latest && first.id !== latest.id;
  return `<article class="measurement"><strong>${escape(series.label)}</strong><small>Попыток: ${series.attempts.length}</small>${ready ? `<div class="rubric-table">${series.criteria.map((label, index) => `<div class="rubric-row"><span>${escape(label)}</span><strong>${escape(criterionNames[first.criteria[index]])} → ${escape(criterionNames[latest.criteria[index]])}</strong></div>`).join('')}</div><p class="quiet-note">Сравнение твоих работ в сохранённых условиях. Не доказывает причину изменений.</p>` : '<p class="quiet-note">Пока нет двух сопоставимых работ для сравнения.</p>'}</article>`;
}
