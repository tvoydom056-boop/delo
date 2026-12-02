import { SKILLS, PERKS, ROUTES, QUESTIONS, STARTER_IDS, BACKUP_KEY, initialState, dayKey, skillXp, totalXp, earnedXp, demoXp, developmentPoints, tasksForDay, isCompleted, transition, loadProgress, saveProgress, activeChapters, routeChapter, chapterProgress, periodStats, timerSegmentSeconds, exportBackup, parseBackup, importProgress } from './state.mjs';
import { escape, dateLabel, routeName, options, routeOptions, criterionNames, helpNames, difficultyNames, safeLink, quietMode, chapterDay, renderProfileView, renderPathView, renderChecksView, renderJournalView } from './profile-ui.mjs';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const notice = document.querySelector('#notice');
const storage = { getItem: key => window.localStorage.getItem(key), setItem: (key, value) => window.localStorage.setItem(key, value) };
const loaded = loadProgress(storage);
let state = loaded.state;
let persistent = loaded.persistent;
let safeToSave = loaded.safeToSave;
let storageError = loaded.error;
const pages = ['home', 'profile', 'path', 'checks', 'journal'];
let page = pages.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
let displayedDay = dayKey();
let selectedSkill = 'attention';
let selectedTask = null;
const ui = { profileTab: page === 'profile' && !state.profile && Object.keys(state.questionnaire.answers).length ? 'questionnaire' : 'dossier', routeId: state.profile?.primaryRoute || ROUTES[0].id, journalRoute: '', journalDay: dayKey() };
let noticeTimeout, answerTimeout, timerInterval;
let timerRemaining = 0, timerDeadline = 0, timerElapsedSeconds = 0, timerSegmentStarted = 0;
let timerRunning = false, practiceTask = null, practiceDay = null, pendingImport = null;

const paths = {
  home: '<path d="m3 10 9-7 9 7v10H3Z"/><path d="M9 20v-7h6v7"/>', user: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  check: '<path d="M8 4H5v17h14V4h-3"/><path d="M9 2h6v4H9Z"/><path d="m8 13 3 3 5-6"/>', tick: '<path d="m4 12 5 5L20 6"/>', plus: '<path d="M12 4v16M4 12h16"/>', cross: '<path d="m6 6 12 12M6 18 18 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="1"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>', message: '<path d="M21 11a8 8 0 0 1-8 8H7l-5 3 2-6a9 9 0 1 1 17-5Z"/>',
  tool: '<path d="m3 21 9-9M14 4l6 6M12 8l4-4 5 5-4 4M4 7l13 13M3 3l5 1-4 4Z"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2"/>',
  diamond: '<path d="m12 2 8 10-8 10-8-10Z"/>', play: '<path d="m8 4 12 8-12 8Z"/>', pause: '<path d="M8 5v14M16 5v14"/>', path: '<circle cx="5" cy="19" r="2"/><circle cx="19" cy="5" r="2"/><path d="M5 17v-4a3 3 0 0 1 3-3h8a3 3 0 0 0 3-3"/>', journal: '<path d="M5 3h14v18H5zM9 7h6M9 11h6M9 15h4"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.diamond}</svg>`;
const newId = prefix => `${prefix}-${crypto.randomUUID()}`;
const numberOrNull = value => value === '' || value === null ? null : Number(value);
const selectedTitle = () => PERKS.find(perk => perk.id === state.activeTitle)?.title || 'Исследователь';

function notify(message, error = false) { clearTimeout(noticeTimeout); notice.textContent = message; notice.className = `notice visible${error ? ' error' : ''}`; noticeTimeout = setTimeout(() => { notice.className = 'notice'; }, 4500); }
function persist() { if (!safeToSave) return; const saved = saveProgress(storage, state); persistent = saved.ok; storageError = saved.error; }
function dispatch(action, { redraw = true, quiet = false } = {}) {
  const result = transition(state, action);
  if (!result.ok) { if (!quiet) notify(result.message, true); return result; }
  state = result.state; persist(); if (redraw) render(); if (!quiet) notify(quietMode(state) && action.type === 'complete' ? 'Выполнение записано.' : quietMode(state) && action.type === 'finish-chapter' ? 'Глава сохранена в досье.' : result.message); return result;
}
function selectedPractice() { const tasks = tasksForDay(state).filter(task => task.skillId === selectedSkill); return tasks.find(task => task.id === selectedTask) || tasks.find(task => !isCompleted(state, task.id)) || tasks[0]; }
function navigate(next) { flushAnswer(); if (page === next) { render(); document.querySelector('#main').focus(); return; } location.hash = next; }

function render() {
  const focusedKey = document.activeElement?.dataset?.focus;
  displayedDay = dayKey();
  document.documentElement.dataset.gameMode = quietMode(state) ? 'quiet' : 'full';
  try { ui.previousBackupAvailable = storage.getItem(BACKUP_KEY) !== null; } catch { ui.previousBackupAvailable = false; }
  const headings = { home: `Сегодня, ${dateLabel()}`, profile: 'Твой персонаж', path: 'Путь развития', checks: 'Проверки и работы', journal: 'Журнал практики' };
  app.innerHTML = `<aside class="sidebar" aria-label="Основная навигация"><a href="#home" class="brand">Личное<br> дело <small>Твой журнал практики</small></a><nav class="navigation" aria-label="Разделы приложения">${[['home', 'home', 'Главная'], ['profile', 'user', 'Персонаж'], ['path', 'path', 'Путь'], ['checks', 'check', 'Проверки'], ['journal', 'journal', 'Журнал']].map(([id, glyph, label]) => `<button type="button" class="nav-item${page === id ? ' active' : ''}" data-action="navigate" data-page="${id}" data-focus="nav-${id}" ${page === id ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span></button>`).join('')}</nav><div class="sidebar-bottom"><div class="sidebar-portrait art" style="--art:0" role="img" aria-label="Живописный портрет персонажа"></div><div class="sidebar-person"><strong>${escape(selectedTitle())}</strong><span>${totalXp(state)} XP личной практики</span></div></div></aside>
    <main class="workspace" id="main" tabindex="-1"><header class="topbar"><div><span class="demo-label">${state.profile ? 'Личное досье' : 'Выбери свою начальную точку'}</span><h1>${headings[page]}</h1></div><div class="wallet" aria-label="Твой прогресс"><div class="wallet-item"><div><small>Заработано практикой</small><strong>${totalXp(state)} XP</strong></div></div><button type="button" class="wallet-item points" data-action="navigate" data-page="profile" aria-label="Очки развития: ${developmentPoints(state)}. Открыть перки">${icon('diamond')}<div><small>Очки развития</small><strong>${developmentPoints(state)}</strong></div></button></div></header>
      ${!persistent ? `<div class="storage-warning" role="alert">${escape(storageError || 'Хранилище недоступно. Изменения пока остаются в этой вкладке.')}</div>` : ''}
      ${page === 'home' ? renderHome() : page === 'profile' ? renderProfileView(state, ui, icon) : page === 'path' ? renderPathView(state, ui, icon) : page === 'checks' ? renderChecksView(state) : renderJournalView(state, ui)}</main>`;
  if (focusedKey && !dialog.open) document.querySelector(`[data-focus="${CSS.escape(focusedKey)}"]`)?.focus({ preventScroll: true });
}

function renderHome() {
  const skill = SKILLS.find(item => item.id === selectedSkill), task = selectedPractice(), tasks = tasksForDay(state);
  const today = periodStats(state, { startDay: dayKey(), endDay: dayKey() });
  const chapters = activeChapters(state);
  return `${!state.profile ? `<section class="notice-panel"><h2>Персонаж начинается с твоей истории</h2><p>12 вопросов помогут выбрать направление и ритм. Все ветки можно посмотреть и выбрать вручную.</p><div class="inline-actions"><button class="button" type="button" data-action="question-start" data-mode="starter">Начать с 12 вопросов</button><button class="button secondary" type="button" data-action="navigate" data-page="path">Выбрать путь вручную</button></div></section>` : ''}
  <div class="main-grid"><div class="main-column"><section class="skill-grid" aria-label="Твои области практики">${SKILLS.map(item => {
    const related = ROUTES.filter(route => route.skillId === item.id);
    const stages = related.reduce((sum, route) => { const chapter = routeChapter(state, route.id); return sum + (chapter ? chapterProgress(state, chapter).completedCount : 0); }, 0);
    return `<button type="button" class="skill-card${item.id === selectedSkill ? ' selected' : ''}" data-action="select-skill" data-skill="${item.id}" data-focus="skill-${item.id}" aria-pressed="${item.id === selectedSkill}"><span class="skill-art art" style="--art:${item.art}" aria-hidden="true"></span><strong class="skill-name">${escape(item.name)}</strong><span class="skill-bottom"><span class="pips" aria-hidden="true">${[0, 1, 2].map(index => `<i class="diamond${stages > index ? ' filled' : ''}"></i>`).join('')}</span><span>${skillXp(state, item.id)} XP</span></span><span class="skill-status">${related.length ? `${stages} этапов в текущих главах` : 'Движение и личный ритм'}</span></button>`;
  }).join('')}</section><section class="path-section"><div class="section-heading"><h2 class="paper-label">Ближайшие шаги</h2></div>${chapters.length ? chapters.map(chapter => {
    const progress = chapterProgress(state, chapter), next = progress.steps.find(step => step.status === 'available');
    return `<article class="home-route panel"><p class="eyebrow">${escape(routeName(chapter.routeId))} · ${progress.completedCount} / 4 этапа</p><h3>${escape(next?.label || 'Следующий шаг')}</h3><span class="chapter-day">День ${chapterDay(chapter)} · ритм главы можно менять</span><p>${escape(next?.description || chapter.goal)}</p><div class="inline-actions"><button class="button" type="button" data-action="next-chapter-step" data-chapter="${escape(chapter.id)}">Открыть следующий шаг</button><button class="button secondary" type="button" data-action="go-route" data-route="${chapter.routeId}">Вся ветка</button><button class="button secondary" type="button" data-action="chapter-note" data-chapter="${escape(chapter.id)}">Записать обзор</button></div></article>`;
  }).join('') : `<div class="home-route panel"><h3>Выбери одну главу</h3><p>Исходная проба → три практики → новая работа → разбор. Все этапы видны заранее.</p><div class="inline-actions"><button class="button" type="button" data-action="navigate" data-page="path">Посмотреть пути</button></div></div>`}</section>
    <section aria-labelledby="today-heading"><div class="tasks-heading"><div><h2 class="paper-label" id="today-heading">Сегодня</h2> <small>${tasks.filter(item => isCompleted(state, item.id)).length} / ${tasks.length} завершено</small></div><button class="text-button" type="button" data-action="add-task">${icon('plus')}Своё задание</button></div><div class="quest-list">${tasks.length ? tasks.map(renderQuest).join('') : '<p class="empty-note">Связанные квесты появятся после исходной пробы. Личную практику можно добавить сейчас.</p>'}</div><div class="goal-strip"><small>Текущая цель</small><strong>${escape(state.profile?.goal || state.goal)}</strong></div><p class="quiet-note">Пропуски не отнимают опыт. XP отражает действия; результаты работ сохраняются отдельно.</p></section>
    <section class="section-top"><div class="section-heading"><h2 class="paper-label">Итоги дня</h2></div><div class="metric-grid"><div class="metric"><strong>${today.count}</strong><span>завершённых заданий</span></div><div class="metric" data-game-counter><strong>+${today.xp}</strong><span>XP за сегодня</span></div><div class="metric"><strong>${today.stageCount}</strong><span>новых этапов</span></div></div><p class="small-copy">${today.knownDuration ? `${today.minutes} мин · время известно для ${today.knownDuration} из ${today.totalSessions} записей` : 'Фактическое время пока не записано.'}</p><div class="inline-actions section-top"><button class="button secondary" type="button" data-action="new-journal">Записать наблюдение</button><button class="button secondary" type="button" data-action="navigate" data-page="journal">Календарь и сравнения</button></div></section>
  </div><aside class="inspector" aria-label="Выбранная практика"><div class="inspector-art art" style="--art:${skill.art}" role="img" aria-label="Образ области ${escape(skill.name)}"></div><p class="eyebrow">Выбранная практика · ${escape(skill.name)}</p><h2>${task ? escape(task.title) : escape(skill.practice)}</h2><p class="inspector-description">${escape(skill.description)}</p><p class="inspector-meta">${task ? `План: ${task.minutes} мин${quietMode(state) ? '' : ` · +${task.xp} XP`}` : 'Добавь подходящее для себя действие'}</p><div class="inspector-section"><h3>Личная практика</h3><div class="xp-large">${skillXp(state, skill.id)} XP</div><p class="quiet-note">Без демо-базы и оценок способностей.</p></div><div class="action-stack"><button class="button" type="button" data-action="practice" ${task && isCompleted(state, task.id) ? 'disabled' : ''}>${task ? isCompleted(state, task.id) ? 'На сегодня выполнено' : 'Начать практику' : 'Добавить практику'}</button><button class="button secondary" type="button" data-action="navigate" data-page="path">Путь развития</button></div></aside></div>`;
}

function renderQuest(task) {
  const done = isCompleted(state, task.id), skill = SKILLS.find(item => item.id === task.skillId);
  return `<div class="quest-row${done ? ' completed' : ''}${task.id === selectedPractice()?.id ? ' selected' : ''}"><button type="button" class="complete-button" data-action="toggle-task" data-task="${escape(task.id)}" data-day="${displayedDay}" data-intent="${done ? 'undo' : 'complete'}" data-focus="complete-${escape(task.id)}" aria-label="${done ? 'Отменить выполнение' : 'Выполнить'}: ${escape(task.title)}" aria-pressed="${done}"><span class="checkbox-square">${done ? icon('tick') : ''}</span></button><button type="button" class="quest-select" data-action="select-task" data-task="${escape(task.id)}"><span class="quest-title">${escape(task.title)}</span><span class="quest-meta">${escape(task.routeId ? routeName(task.routeId) : skill.name)} · план ${task.minutes} мин${done ? ' · опыт начислен' : ''}</span></button><span class="xp-badge">${done ? '✓' : '+'}${task.xp} XP</span>${task.custom ? `<button class="delete-task" type="button" data-action="remove-task" data-task="${escape(task.id)}" aria-label="Убрать задание: ${escape(task.title)}">${icon('cross')}</button>` : ''}</div>`;
}

function closeDialog() { clearInterval(timerInterval); timerRunning = false; if (dialog.open) dialog.close(); }
function dialogShell(heading, subtitle, body) {
  closeDialog(); dialog.innerHTML = `<header class="dialog-head"><div><h2 id="dialog-title">${escape(heading)}</h2>${subtitle ? `<small>${escape(subtitle)}</small>` : ''}</div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Закрыть окно">${icon('cross')}</button></header><div class="dialog-body">${body}</div>`; dialog.showModal();
}
function errorParagraph(id) { return `<p class="field-error" id="${id}" role="status"></p>`; }

function openAddTask(skillId = selectedSkill) {
  const chapters = activeChapters(state);
  dialogShell('Своё задание', 'Небольшой шаг, который можно повторять', `<form id="task-form"><label class="field" for="task-title"><span>Что сделаешь?</span><input id="task-title" name="title" required minlength="3" maxlength="90" placeholder="Например, собрать один компонент" autocomplete="off"></label><label class="field" for="task-skill"><span>Какую область практикуешь?</span><select id="task-skill" name="skillId">${options(SKILLS.map(skill => [skill.id, skill.name]), skillId)}</select></label><label class="field" for="task-chapter"><span>Связать с открытой главой</span><select id="task-chapter" name="chapterId">${options([['', 'Личная практика без главы'], ...chapters.map(chapter => [chapter.id, `${routeName(chapter.routeId)} · ${chapter.goal}`])], '')}</select></label><label class="field" for="task-route"><span>Маршрут, если подходит</span><select id="task-route" name="routeId">${routeOptions(null)}</select></label><div class="field-grid"><label class="field" for="task-minutes"><span>План, минут</span><input id="task-minutes" type="number" name="minutes" min="5" max="180" step="1" value="25" required></label><label class="field" for="task-xp" data-game-counter><span>Награда</span><select id="task-xp" name="xp"><option value="10">10 XP · небольшой шаг</option><option value="15" selected>15 XP · обычная практика</option><option value="20">20 XP · сложная задача</option></select></label></div><p class="form-help">Без главы задание повторяется ежедневно. Связанное с главой появится после исходной пробы. При закрытии незавершённые задания скроются, выполненные сегодня останутся до конца дня.</p>${errorParagraph('task-error')}<button class="button" type="submit">Добавить задание</button></form>`);
  dialog.querySelector('#task-title').focus();
}

function openCompletion(task, { minutes = null, source = 'manual' } = {}) {
  if (!task || isCompleted(state, task.id)) return;
  const previous = state.journal.find(entry => entry.completionKey === `${dayKey()}:${task.id}`);
  if (source !== 'timer' && previous) { minutes = previous.actualMinutes; source = previous.durationSource || 'manual'; }
  dialogShell('Записать выполненное', task.title, `<form id="completion-form" data-task="${escape(task.id)}" data-day="${dayKey()}" data-duration-source="${source}" data-timer-minutes="${minutes ?? ''}"><p>${quietMode(state) ? 'Выполненное действие сохранится в журнале.' : `За выполненное действие: +${task.xp} XP.`} Фактическое время можно оставить неизвестным.</p><label class="field" for="completion-minutes"><span>Фактическое время, минут · необязательно</span><input id="completion-minutes" name="actualMinutes" type="number" min="0" max="1440" step="1" value="${minutes ?? ''}" placeholder="Не записано"></label><p class="form-help">${source === 'timer' ? 'Таймер предложил прошедшее активное время. Уточни, если практика заняла иначе.' : `План ${task.minutes} мин не подставляется в фактическое время.`}</p><label class="field" for="completion-note"><span>Что получилось? · необязательно</span><textarea id="completion-note" name="note" maxlength="3000" rows="3" placeholder="Результат сохранится в журнале">${escape(previous?.note)}</textarea></label><label class="field" for="completion-next"><span>Следующий маленький шаг · необязательно</span><input id="completion-next" name="nextStep" maxlength="500" value="${escape(previous?.nextStep)}"></label>${errorParagraph('completion-error')}<button class="button" type="submit">Записать выполнение</button></form>`);
}

function paintTimer() {
  if (timerRunning) timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
  const element = dialog.querySelector('#timer-value'); if (!element) return;
  element.textContent = `${String(Math.floor(timerRemaining / 60)).padStart(2, '0')}:${String(timerRemaining % 60).padStart(2, '0')}`;
  if (timerRemaining === 0 && timerRunning) { timerElapsedSeconds += timerSegmentSeconds(timerSegmentStarted, timerDeadline); timerRunning = false; clearInterval(timerInterval); dialog.querySelector('#timer-caption').textContent = 'Время сессии вышло. Запиши выполненную работу.'; dialog.querySelector('[data-action="pause-timer"]').disabled = true; }
}
function openPractice() {
  const task = selectedPractice(); if (!task) return openAddTask(); if (isCompleted(state, task.id)) return notify('Это задание на сегодня уже выполнено.');
  dialogShell(task.title, `${SKILLS.find(skill => skill.id === task.skillId).name}${quietMode(state) ? '' : ` · +${task.xp} XP за действие`}`, `<p>Выбери один результат для этой сессии. В конце можно сохранить время и наблюдение.</p><div class="timer" id="timer-value" aria-label="Оставшееся время">${String(task.minutes).padStart(2, '0')}:00</div><div class="timer-caption" id="timer-caption">Таймер практики. Выполнение отмечаешь ты.</div><div class="timer-buttons"><button class="button secondary" type="button" data-action="pause-timer">${icon('pause')}Пауза</button><button class="button" type="button" data-action="finish-practice">Завершить сессию</button></div><p class="form-help">Закрытие таймера не начисляет XP. Сессия не продолжается после перезагрузки.</p>`);
  practiceTask = task.id; practiceDay = dayKey(); timerRemaining = task.minutes * 60; timerElapsedSeconds = 0; timerSegmentStarted = Date.now(); timerDeadline = Date.now() + timerRemaining * 1000; timerRunning = true; timerInterval = setInterval(paintTimer, 250); paintTimer();
}
function openStartChapter(routeId) {
  const route = ROUTES.find(item => item.id === routeId);
  dialogShell(`Новая глава · ${route.name}`, 'Рекомендуемый ритм — 14 дней, без жёсткого срока', `<form id="chapter-form" data-route="${route.id}"><p>${escape(route.outcome)}</p><label class="field" for="chapter-goal"><span>Какой результат хочешь получить?</span><textarea id="chapter-goal" name="goal" minlength="3" maxlength="160" required rows="3">${escape(state.profile?.goal || state.goal)}</textarea></label><p class="form-help">Исходная проба → три квеста → новая работа → разбор. Одновременно открываются до двух глав.</p>${errorParagraph('chapter-error')}<button class="button" type="submit">Начать главу</button></form>`);
}
function openAttempt(chapterId, stage) {
  const chapter = state.chapters.find(item => item.id === chapterId); if (!chapter) return;
  const route = ROUTES.find(item => item.id === chapter.routeId), progress = chapterProgress(state, chapter), baseline = progress.baseline;
  if (stage === 'baseline' && baseline) return viewAttempt(baseline.id);
  if (stage === 'repeat' && progress.nextStep !== 'repeat') return notify('Сначала запиши исходную работу и выполни три связанных практики.', true);
  dialogShell(`${stage === 'baseline' ? 'Исходная проба' : 'Новая работа'} · ${route.name}`, 'Запись результата по собственной оценке', `<form id="attempt-form" data-chapter="${escape(chapter.id)}" data-stage="${stage}"><p>${escape(route.challenge)}</p>${stage === 'repeat' ? `<div class="evidence-summary"><strong>Исходная задача</strong><p>${escape(baseline.variant)}</p><p>${escape(difficultyNames[baseline.difficulty])} · ${escape(helpNames[baseline.help])}</p></div><p class="form-help">Выбери другую сопоставимую задачу. Для других условий нужна новая глава.</p>` : ''}<label class="field" for="attempt-variant"><span>Конкретная задача этой работы</span><textarea id="attempt-variant" name="variant" minlength="10" maxlength="1000" required rows="3" placeholder="Что именно создашь, исследуешь, объяснишь или организуешь?"></textarea></label><div class="field-grid"><label class="field" for="attempt-difficulty"><span>Сложность задачи</span><select id="attempt-difficulty" name="difficulty" ${stage === 'repeat' ? 'disabled' : ''}>${options(Object.entries(difficultyNames), baseline?.difficulty || 'standard')}</select></label><label class="field" for="attempt-help"><span>Помощь и инструменты</span><select id="attempt-help" name="help" ${stage === 'repeat' ? 'disabled' : ''}>${options(Object.entries(helpNames).filter(([id]) => id !== 'unknown'), baseline?.help || 'none')}</select></label></div><fieldset><legend>Критерии результата</legend><div class="node-criteria">${route.criteria.map((criterion, index) => `<label class="node-criterion" for="attempt-criterion-${index}"><span>${escape(criterion)}</span><select id="attempt-criterion-${index}" name="criterion-${index}">${options(Object.entries(criterionNames), 'unknown')}</select></label>`).join('')}</div></fieldset><label class="field" for="attempt-note"><span>Что получилось и на чём основана оценка?</span><textarea id="attempt-note" name="note" minlength="20" maxlength="3000" required rows="4"></textarea></label><label class="field" for="attempt-url"><span>Ссылка на результат · необязательно</span><input id="attempt-url" name="url" type="url" maxlength="2000" placeholder="https://…"></label>${errorParagraph('attempt-error')}<button class="button" type="submit">Сохранить работу</button></form>`);
}
function viewAttempt(attemptId) {
  const attempt = state.attempts.find(item => item.id === attemptId); if (!attempt) return;
  dialogShell(`${routeName(attempt.routeId)} · ${attempt.stage === 'baseline' ? 'исходная проба' : 'новая работа'}`, `${dateLabel(attempt.recordedAt, true)} · самоотчёт`, `<p><strong>Задача</strong></p><div class="result-note">${escape(attempt.variant)}</div><p class="result-label">${escape(difficultyNames[attempt.difficulty])} · ${escape(helpNames[attempt.help])}</p><div class="rubric-table">${attempt.criteriaLabels.map((label, index) => `<div class="rubric-row"><span>${escape(label)}</span><strong>${escape(criterionNames[attempt.criteria[index]])}</strong></div>`).join('')}</div><div class="result-note">${escape(attempt.note)}</div>${attempt.url ? `<p class="section-top">${safeLink(attempt.url)}</p>` : ''}<p class="form-help">Запись фиксирует твою оценку по этим критериям и условиям.</p>`);
}
function openReview(chapterId) {
  const chapter = state.chapters.find(item => item.id === chapterId), progress = chapterProgress(state, chapter);
  if (chapter.review) return viewReview(chapterId); if (progress.nextStep !== 'review') return notify('Сначала запиши новую сопоставимую работу по всем критериям.', true);
  const rewarded = state.chapters.some(item => item.routeId === chapter.routeId && item.review);
  dialogShell(`Разбор · ${routeName(chapter.routeId)}`, quietMode(state) ? 'Новая страница твоего досье' : rewarded ? 'Новая страница досье, без повторного очка' : 'Первый проход · +1 очко развития', `<form id="review-form" data-chapter="${escape(chapter.id)}"><div class="rubric-table">${progress.baseline.criteriaLabels.map((label, index) => `<div class="rubric-row"><span>${escape(label)}</span><strong>${escape(criterionNames[progress.baseline.criteria[index]])} → ${escape(criterionNames[progress.repeat.criteria[index]])}</strong></div>`).join('')}</div><label class="field" for="review-note"><span>Что изменилось? Что помогло, что пока неизвестно?</span><textarea id="review-note" name="note" required minlength="20" maxlength="3000" rows="5"></textarea></label><label class="field" for="review-next"><span>Следующий маленький шаг</span><input id="review-next" name="nextStep" required minlength="3" maxlength="500"></label><p class="form-help">Три практики и обе работы сохранятся в главе. Изменения критериев не доказывают общий рост способности.</p>${errorParagraph('review-error')}<button class="button" type="submit">Завершить главу</button></form>`);
}
function viewReview(chapterId) { const chapter = state.chapters.find(item => item.id === chapterId); if (!chapter?.review) return; dialogShell(`Разбор · ${routeName(chapter.routeId)}`, `Глава завершена ${dateLabel(chapter.review.completedAt)}`, `<p>${escape(chapter.goal)}</p><div class="result-note">${escape(chapter.review.note)}</div><p class="result-label">Следующий шаг</p><div class="result-note">${escape(chapter.review.nextStep)}</div><p class="form-help">Снимки трёх практик и обе работы сохранены в главе.</p>`); }

function openJournal(entryId = null, targetDay = dayKey(), context = {}) {
  const entry = state.journal.find(item => item.id === entryId);
  dialogShell(entry ? 'Изменить запись' : context.reviewHeading ? 'Обзор главы' : 'Новое наблюдение', context.reviewHeading || (quietMode(state) ? 'Наблюдения и следующий шаг' : 'Запись в журнале не начисляет XP'), `<form id="journal-form" data-entry="${escape(entry?.id || newId('journal'))}" data-completion="${escape(entry?.completionKey || '')}" data-review-heading="${escape(context.reviewHeading || '')}"><div class="field-grid"><label class="field" for="journal-day"><span>День записи</span><input id="journal-day" name="day" type="date" max="${dayKey()}" value="${entry?.day || targetDay}" required ${entry?.completionKey ? 'readonly' : ''}></label><label class="field" for="journal-route-field"><span>Маршрут</span><select id="journal-route-field" name="routeId" ${entry?.completionKey ? 'disabled' : ''}>${routeOptions(entry?.routeId || context.routeId || ui.journalRoute)}</select></label></div>${entry?.completionKey ? '<p class="form-help">Запись связана с заданием. Время обновится и в его снимке.</p>' : ''}<label class="field" for="journal-note"><span>Что сделал или заметил?</span><textarea id="journal-note" name="note" required minlength="3" maxlength="${3000 - (context.reviewHeading ? context.reviewHeading.length + 1 : 0)}" rows="4" placeholder="${context.reviewHeading ? 'Что получилось? Что пока не получается? Какой следующий шаг?' : ''}">${escape(entry?.note)}</textarea></label><label class="field" for="journal-minutes"><span>Фактическое время, минут · необязательно</span><input id="journal-minutes" name="actualMinutes" type="number" min="0" max="1440" step="1" value="${entry?.actualMinutes ?? ''}" placeholder="Не записано"></label><div class="field-grid"><label class="field" for="journal-help"><span>Помощь</span><select id="journal-help" name="help">${options(Object.entries(helpNames), entry?.help || 'unknown')}</select></label><label class="field" for="journal-difficulty"><span>Как ощущалось?</span><select id="journal-difficulty" name="difficulty">${options([['unknown', 'Не указано'], ['easy', 'Легко'], ['normal', 'Умеренно трудно'], ['hard', 'Слишком трудно']], entry?.difficulty || 'unknown')}</select></label></div><label class="field" for="journal-obstacle"><span>Что мешало или помогло? · необязательно</span><input id="journal-obstacle" name="obstacle" maxlength="500" value="${escape(entry?.obstacle)}"></label><label class="field" for="journal-next"><span>Следующий маленький шаг</span><input id="journal-next" name="nextStep" maxlength="500" value="${escape(entry?.nextStep)}"></label><label class="field" for="journal-ifthen"><span>Если — то · необязательный план</span><input id="journal-ifthen" name="ifThen" maxlength="500" value="${escape(entry?.ifThen)}" placeholder="Если открою проект, то начну с одного шага"></label><label class="field" for="journal-url"><span>Ссылка на результат · необязательно</span><input id="journal-url" type="url" name="url" maxlength="2000" value="${escape(entry?.url)}" placeholder="https://…"></label>${errorParagraph('journal-error')}<button class="button" type="submit">Сохранить запись</button></form>`);
}
function openImport() {
  pendingImport = null;
  dialogShell('Загрузить резервную копию', 'Проверка файла и предварительный просмотр', `<form id="import-form"><p>JSON заменит текущее дело только после отдельного подтверждения. Перед заменой сохранится предыдущая копия в этом браузере.</p><label class="field file-field" for="backup-file"><span>Файл JSON · до 1 МБ</span><input id="backup-file" type="file" name="file" accept=".json,application/json" required></label>${errorParagraph('import-error')}<button class="button" type="submit">Проверить и посмотреть</button></form>`);
}
function downloadJSON(text, filename) {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' }), url = URL.createObjectURL(blob), anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportCurrent() { flushAnswer(); downloadJSON(exportBackup(state), `lichnoe-delo-${dayKey()}.json`); notify('Резервная копия подготовлена. Она содержит твои ответы и записи.'); }
function exportPrevious() {
  let raw;
  try { raw = storage.getItem(BACKUP_KEY); } catch { return notify('Не удалось прочитать предыдущую копию.', true); }
  if (raw === null) return notify('Предыдущая копия пока не сохранена.', true);
  downloadJSON(raw, `lichnoe-delo-previous-${dayKey()}.json`); notify('Предыдущая копия подготовлена. Активное дело не изменено.');
}

function questionIds(mode = state.questionnaire.mode) { return mode === 'full' ? QUESTIONS.map(question => question.id) : STARTER_IDS; }
function answerAction(form, nextQuestionId = form.dataset.question) { const data = new FormData(form); return { type: 'save-answer', questionId: form.dataset.question, mode: form.dataset.mode, nextQuestionId, answer: { status: data.get('status'), text: data.get('text') || '', tags: data.getAll('tags'), minimumMinutes: numberOrNull(data.get('minimumMinutes')), comfortableMinutes: numberOrNull(data.get('comfortableMinutes')) } }; }
function saveAnswerForm(form, nextQuestionId, { quiet = true } = {}) {
  if (!form) return true; clearTimeout(answerTimeout); const action = answerAction(form, nextQuestionId), question = QUESTIONS.find(item => item.id === action.questionId);
  if (action.answer.status === 'answered' && !action.answer.text.trim() && !(question.type === 'minutes' && (action.answer.minimumMinutes !== null || action.answer.comfortableMinutes !== null))) { if (!quiet) form.querySelector('#answer-error').textContent = 'Запиши ответ или выбери «пропускаю», «не знаю» или другой статус.'; return false; }
  const result = dispatch(action, { redraw: false, quiet: true }); form.querySelector('#answer-error').textContent = result.ok ? (!persistent ? storageError : '') : result.message; return result.ok;
}
function flushAnswer() { const form = document.querySelector('#question-form'); if (form) saveAnswerForm(form, form.dataset.question); }
function showQuestion(mode, questionId) { flushAnswer(); const ids = questionIds(mode); dispatch({ type: 'set-questionnaire-view', mode, questionId: ids.includes(questionId) ? questionId : ids[0] }, { redraw: false, quiet: true }); ui.profileTab = 'questionnaire'; if (page !== 'profile') navigate('profile'); else render(); }
function goToRoute(routeId) { ui.routeId = routeId; navigate('path'); }
function goNextChapter(chapterId) { const chapter = state.chapters.find(item => item.id === chapterId), progress = chapterProgress(state, chapter); if (['baseline', 'repeat'].includes(progress.nextStep)) return openAttempt(chapterId, progress.nextStep); if (progress.nextStep === 'review') return openReview(chapterId); if (progress.nextStep === 'practice') { selectedSkill = ROUTES.find(route => route.id === chapter.routeId).skillId; selectedTask = tasksForDay(state).find(task => task.chapterId === chapterId && !isCompleted(state, task.id))?.id || null; navigate('home'); } else goToRoute(chapter.routeId); }
function currentDayIsVisible() { if (dayKey() === displayedDay) return true; flushAnswer(); render(); notify('Наступил новый день. Список обновлён — повтори действие.'); return false; }

document.addEventListener('click', event => {
  if (event.target.closest('.skip-link')) { event.preventDefault(); document.querySelector('#main').focus(); return; }
  const button = event.target.closest('[data-action]'); if (!button || button.disabled || button.tagName === 'SELECT' || !currentDayIsVisible()) return;
  const { action, skill, task, perk, chapter, route, stage } = button.dataset;
  switch (action) {
    case 'navigate': navigate(button.dataset.page); break;
    case 'select-skill': selectedSkill = skill; selectedTask = null; render(); break;
    case 'select-task': { const current = state.tasks.find(item => item.id === task); if (current) { selectedSkill = current.skillId; selectedTask = current.id; render(); } break; }
    case 'toggle-task': if (button.dataset.day !== dayKey()) return notify('Список изменился. Повтори действие.', true); if (button.dataset.intent === 'undo') dispatch({ type: 'undo', taskId: task, day: button.dataset.day }); else openCompletion(state.tasks.find(item => item.id === task)); break;
    case 'add-task': openAddTask(skill || selectedSkill); break;
    case 'remove-task': dispatch({ type: 'remove-task', taskId: task }); break;
    case 'practice': openPractice(); break;
    case 'pause-timer':
      if (timerRunning) { paintTimer(); if (!timerRunning) break; timerElapsedSeconds += timerSegmentSeconds(timerSegmentStarted, timerDeadline); timerRunning = false; button.innerHTML = `${icon('play')}Продолжить`; dialog.querySelector('#timer-caption').textContent = 'Сессия на паузе.'; }
      else { timerDeadline = Date.now() + timerRemaining * 1000; timerSegmentStarted = Date.now(); timerRunning = true; button.innerHTML = `${icon('pause')}Пауза`; dialog.querySelector('#timer-caption').textContent = 'Таймер практики. Выполнение отмечаешь ты.'; } break;
    case 'finish-practice': { if (practiceDay !== dayKey()) { closeDialog(); render(); notify('Сессия началась в прошлый день. Отметь результат в сегодняшнем списке.', true); break; } const elapsed = timerElapsedSeconds + (timerRunning ? timerSegmentSeconds(timerSegmentStarted, timerDeadline) : 0); openCompletion(state.tasks.find(item => item.id === practiceTask), { minutes: Math.min(1440, Math.floor(elapsed / 60)), source: 'timer' }); break; }
    case 'close-dialog': closeDialog(); break;
    case 'question-start': showQuestion(button.dataset.mode, state.questionnaire.lastQuestion); break;
    case 'question-continue': showQuestion(state.questionnaire.mode, state.questionnaire.lastQuestion); break;
    case 'question-mode': showQuestion(button.dataset.mode, state.questionnaire.lastQuestion); break;
    case 'question-jump': showQuestion(state.questionnaire.mode, button.dataset.question); break;
    case 'edit-answer': showQuestion('full', button.dataset.question); break;
    case 'skip-question': { const form = document.querySelector('#question-form'), ids = questionIds(form.dataset.mode), index = ids.indexOf(form.dataset.question), answer = answerAction(form, ids[index + 1] || ids[index]); answer.answer.status = 'skipped'; const result = dispatch(answer, { redraw: false, quiet: true }); if (result.ok) { ui.profileTab = index === ids.length - 1 ? 'preview' : 'questionnaire'; render(); } break; }
    case 'profile-preview': flushAnswer(); ui.profileTab = 'preview'; if (page !== 'profile') navigate('profile'); else render(); break;
    case 'profile-dossier': flushAnswer(); ui.profileTab = 'dossier'; render(); break;
    case 'select-route': ui.routeId = route; render(); break;
    case 'go-route': goToRoute(route); break;
    case 'mosaic-step': {
      const current = routeChapter(state, route), progress = current ? chapterProgress(state, current) : null;
      goToRoute(route); window.scrollTo(0, 0);
      notify(progress?.steps[Number(button.dataset.step)]?.description || 'Начни главу: исходная проба откроет связанные практики, затем новую работу и разбор.');
      break;
    }
    case 'practice-day': ui.journalRoute = route; ui.journalDay = button.dataset.day; navigate('journal'); break;
    case 'chapter-note': {
      const current = state.chapters.find(item => item.id === chapter);
      if (current) openJournal(null, dayKey(), { routeId: current.routeId, reviewHeading: `Обзор главы «${current.goal}» · день ${chapterDay(current)}` });
      break;
    }
    case 'start-chapter': openStartChapter(route); break;
    case 'archive-chapter': dialogShell('Архивировать главу?', 'Записи и работы сохранятся', `<p>Связанные задания исчезнут из списка. Незавершённая глава не даст очко; записи останутся в архиве.</p><button class="button" type="button" data-action="confirm-archive" data-chapter="${escape(chapter)}">Архивировать главу</button><button class="button secondary" type="button" data-action="close-dialog">Оставить открытой</button>`); break;
    case 'confirm-archive': if (dispatch({ type: 'archive-chapter', chapterId: chapter }).ok) closeDialog(); break;
    case 'next-chapter-step': goNextChapter(chapter); break;
    case 'open-attempt': openAttempt(chapter, stage); break;
    case 'view-attempt': viewAttempt(button.dataset.attempt); break;
    case 'finish-chapter': openReview(chapter); break;
    case 'view-review': viewReview(chapter); break;
    case 'buy-perk': dispatch({ type: 'buy-perk', perkId: perk }); break;
    case 'select-title': dispatch({ type: 'select-title', perkId: perk }); break;
    case 'select-day': ui.journalDay = button.dataset.day; render(); break;
    case 'new-journal': openJournal(null, button.dataset.day || (page === 'journal' ? ui.journalDay : dayKey())); break;
    case 'edit-journal': openJournal(button.dataset.entry); break;
    case 'export-backup': exportCurrent(); break;
    case 'export-previous': exportPrevious(); break;
    case 'import-backup': openImport(); break;
    case 'confirm-import': { if (pendingImport === null) return; const result = importProgress(storage, state, pendingImport); if (!result.ok) return notify(result.message, true); state = result.state; persistent = true; safeToSave = true; storageError = ''; pendingImport = null; selectedTask = null; ui.profileTab = 'dossier'; ui.routeId = state.profile?.primaryRoute || ROUTES[0].id; closeDialog(); render(); notify(result.message); break; }
    case 'reset': dialogShell('Начать новое дело?', 'Текущее дело будет заменено в этом браузере', `<p>Ответы, задания, главы и записи исчезнут из активного дела. Сначала скачай копию, если хочешь их сохранить.${!persistent ? ' Прежнее сохранение сейчас недоступно; сброс перезапишет его.' : ''}</p><button class="button secondary" type="button" data-action="export-backup">Скачать текущую копию</button><button class="button" type="button" data-action="confirm-reset">Да, начать с нуля</button><button class="button secondary" type="button" data-action="close-dialog">Оставить как есть</button>`); break;
    case 'confirm-reset': { const fresh = initialState(), saved = saveProgress(storage, fresh); if (!saved.ok) return notify('Новое дело не сохранено: хранилище недоступно.', true); state = fresh; persistent = true; safeToSave = true; storageError = ''; selectedTask = null; ui.profileTab = 'dossier'; ui.routeId = ROUTES[0].id; closeDialog(); render(); notify('Новое дело открыто.'); break; }
  }
});

document.addEventListener('input', event => { const form = event.target.closest('#question-form'); if (!form) return; clearTimeout(answerTimeout); answerTimeout = setTimeout(() => { if (form.isConnected) saveAnswerForm(form, form.dataset.question); }, 400); });
document.addEventListener('change', event => {
  if (event.target.id === 'journal-route') { ui.journalRoute = event.target.value; render(); return; }
  const form = event.target.closest('#question-form'); if (form) { saveAnswerForm(form, form.dataset.question); return; }
  const taskForm = event.target.closest('#task-form'); if (!taskForm) return;
  if (event.target.name === 'chapterId' && event.target.value) { const chapter = state.chapters.find(item => item.id === event.target.value); taskForm.elements.routeId.value = chapter.routeId; taskForm.elements.skillId.value = ROUTES.find(route => route.id === chapter.routeId).skillId; }
  if (event.target.name === 'routeId' && event.target.value) { taskForm.elements.chapterId.value = ''; taskForm.elements.skillId.value = ROUTES.find(route => route.id === event.target.value).skillId; }
  if (event.target.name === 'skillId') { taskForm.elements.chapterId.value = ''; taskForm.elements.routeId.value = ''; }
});

document.addEventListener('submit', async event => {
  const form = event.target, handled = ['question-form', 'profile-form', 'task-form', 'completion-form', 'chapter-form', 'attempt-form', 'review-form', 'journal-form', 'import-form']; if (!handled.includes(form.id)) return;
  event.preventDefault(); if (!currentDayIsVisible()) return;
  const data = new FormData(form), fail = message => { const target = form.querySelector('.field-error'); if (target) target.textContent = message; };
  const apply = action => { const result = transition(state, action); if (!result.ok) { fail(result.message); return false; } return dispatch(action).ok; };
  if (form.id === 'question-form') {
    const ids = questionIds(form.dataset.mode), index = ids.indexOf(form.dataset.question), backwards = event.submitter?.value === 'previous', next = ids[Math.max(0, Math.min(ids.length - 1, index + (backwards ? -1 : 1)))];
    const answer = answerAction(form).answer;
    const empty = answer.status === 'answered' && !answer.text.trim() && answer.minimumMinutes === null && answer.comfortableMinutes === null && !answer.tags.length;
    if (backwards && empty) dispatch({ type: 'set-questionnaire-view', mode: form.dataset.mode, questionId: next }, { redraw: false, quiet: true });
    else if (!saveAnswerForm(form, next, { quiet: false })) return;
    ui.profileTab = !backwards && index === ids.length - 1 ? 'preview' : 'questionnaire'; render(); return;
  }
  if (form.id === 'profile-form') { const profile = { goal: data.get('goal'), primaryRoute: data.get('primaryRoute'), secondaryRoute: data.get('secondaryRoute') || null, minimumMinutes: numberOrNull(data.get('minimumMinutes')), weeklyMinutes: numberOrNull(data.get('weeklyMinutes')), gameMode: data.get('gameMode') || 'full' }; if (apply({ type: 'confirm-profile', profile })) { ui.profileTab = 'dossier'; ui.routeId = profile.primaryRoute; render(); notify('Досье подтверждено. Можно выбрать первую главу.'); } return; }
  if (form.id === 'task-form') { const action = { type: 'add-task', id: newId('custom'), title: data.get('title'), skillId: data.get('skillId'), minutes: Number(data.get('minutes')), xp: Number(data.get('xp')), routeId: data.get('routeId') || null, chapterId: data.get('chapterId') || null }; if (apply(action)) { selectedSkill = action.skillId; selectedTask = action.id; closeDialog(); render(); } return; }
  if (form.id === 'completion-form') {
    if (form.dataset.day !== dayKey()) return fail('Наступил новый день. Закрой окно и повтори отметку из сегодняшнего списка.');
    const note = String(data.get('note') || '').trim(), nextStep = String(data.get('nextStep') || '').trim(); if (note && note.length < 3) return fail('Для записи нужно хотя бы три символа. Можно оставить поле пустым.');
    const previous = state.journal.find(entry => entry.completionKey === `${form.dataset.day}:${form.dataset.task}`);
    const actualMinutes = numberOrNull(data.get('actualMinutes')), durationSource = actualMinutes === null ? null : form.dataset.durationSource === 'timer' && actualMinutes === Number(form.dataset.timerMinutes) ? 'timer' : 'manual', task = state.tasks.find(item => item.id === form.dataset.task);
    if (!apply({ type: 'complete', taskId: task.id, day: form.dataset.day, actualMinutes, durationSource })) return;
    if (note || nextStep || previous) {
      const journal = dispatch({ type: 'save-journal', id: previous?.id || newId('journal'), day: form.dataset.day, routeId: task.routeId, completionKey: `${form.dataset.day}:${task.id}`, note: note || `Отмечено выполненным: ${task.title}`, actualMinutes, durationSource, nextStep, help: previous?.help || 'unknown', difficulty: previous?.difficulty || 'unknown', url: previous?.url || '', obstacle: previous?.obstacle || '', ifThen: previous?.ifThen || '' }, { quiet: true });
      if (!journal.ok) notify(`Задание отмечено. Запись не сохранена: ${journal.message}`, true);
    }
    closeDialog(); render(); return;
  }
  if (form.id === 'chapter-form') { if (apply({ type: 'start-chapter', id: newId('chapter'), routeId: form.dataset.route, goal: data.get('goal') })) closeDialog(); return; }
  if (form.id === 'attempt-form') { const chapter = state.chapters.find(item => item.id === form.dataset.chapter), route = ROUTES.find(item => item.id === chapter.routeId), baseline = chapterProgress(state, chapter).baseline; const action = { type: 'save-attempt', id: newId('attempt'), chapterId: chapter.id, stage: form.dataset.stage, variant: data.get('variant'), criteria: route.criteria.map((_, index) => data.get(`criterion-${index}`)), note: data.get('note'), url: data.get('url') || '', difficulty: form.dataset.stage === 'repeat' ? baseline.difficulty : data.get('difficulty'), help: form.dataset.stage === 'repeat' ? baseline.help : data.get('help') }; if (apply(action)) closeDialog(); return; }
  if (form.id === 'review-form') { if (apply({ type: 'finish-chapter', chapterId: form.dataset.chapter, note: data.get('note'), nextStep: data.get('nextStep') })) closeDialog(); return; }
  if (form.id === 'journal-form') { const old = state.journal.find(item => item.id === form.dataset.entry), actualMinutes = numberOrNull(data.get('actualMinutes')), durationSource = actualMinutes === null ? null : old && old.actualMinutes === actualMinutes ? old.durationSource || 'manual' : 'manual'; const action = { type: 'save-journal', id: form.dataset.entry, day: data.get('day'), routeId: old?.completionKey ? old.routeId : data.get('routeId') || null, completionKey: form.dataset.completion || null, note: form.dataset.reviewHeading ? `${form.dataset.reviewHeading}\n${data.get('note')}` : data.get('note'), url: data.get('url') || '', actualMinutes, durationSource, help: data.get('help'), difficulty: data.get('difficulty'), obstacle: data.get('obstacle') || '', nextStep: data.get('nextStep') || '', ifThen: data.get('ifThen') || '' }; if (apply(action)) { ui.journalDay = action.day; closeDialog(); render(); } return; }
  if (form.id === 'import-form') {
    const file = form.elements.file.files[0]; if (!file || file.size > 1024 * 1024) return fail('Выбери JSON размером не больше 1 МБ.');
    let text; try { text = await file.text(); } catch { return fail('Не удалось прочитать файл. Выбери его заново.'); } if (!form.isConnected) return;
    const parsed = parseBackup(text); if (!parsed.ok) return fail(parsed.message); pendingImport = text; const imported = parsed.state;
    dialogShell('Подтвердить импорт?', 'Текущее дело заменится после нажатия кнопки', `<div class="import-preview"><p><strong>${imported.profile ? escape(imported.profile.goal) : 'Профиль без подтверждённого досье'}</strong></p><p>Ответов: ${Object.keys(imported.questionnaire.answers).length} · заданий в истории: ${imported.completions.length}</p><p>Глав: ${imported.chapters.length} · работ: ${imported.attempts.length} · записей: ${imported.journal.length}</p><p>Заработано: ${earnedXp(imported)} XP · очков: ${developmentPoints(imported)}</p>${demoXp(imported) ? `<p>Старая демо-база отдельно: ${demoXp(imported)} XP</p>` : ''}</div><p class="form-help">Будет сохранена предыдущая строка версии 2. При ошибке записи активное дело останется прежним.</p><button class="button" type="button" data-action="confirm-import">Заменить дело этой копией</button><button class="button secondary" type="button" data-action="close-dialog">Отменить импорт</button>`);
  }
});

dialog.addEventListener('close', () => { clearInterval(timerInterval); timerRunning = false; });
window.addEventListener('hashchange', () => { flushAnswer(); const next = location.hash.slice(1); page = pages.includes(next) ? next : 'home'; render(); if (!dialog.open) document.querySelector('#main').focus({ preventScroll: true }); window.scrollTo(0, 0); });
function checkDay() { if (dayKey() !== displayedDay) { flushAnswer(); render(); } }
window.addEventListener('focus', checkDay); window.addEventListener('pagehide', flushAnswer); document.addEventListener('visibilitychange', () => { if (document.hidden) flushAnswer(); else checkDay(); }); setInterval(checkDay, 30000);
render();
if (loaded.migrated) notify('Прежнее дело перенесено. Демо-база сохранена отдельно, твои действия и титулы на месте.');
