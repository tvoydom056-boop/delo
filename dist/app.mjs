import { SKILLS, PERKS, CHECK_XP, STORAGE_KEY, initialState, dayKey, skillXp, totalXp, developmentPoints, tasksForDay, isCompleted, checkStatus, transition, loadProgress, saveProgress } from './state.mjs';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const notice = document.querySelector('#notice');
const storage = { getItem: key => window.localStorage.getItem(key), setItem: (key, value) => window.localStorage.setItem(key, value) };
const loaded = loadProgress(storage);
let state = loaded.state;
let persistent = loaded.persistent;
let safeToSave = loaded.persistent;
let storageError = loaded.error;
let selectedSkill = 'attention';
let selectedTask = 'project';
let page = ['home', 'profile', 'checks'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'home';
let displayedDay = dayKey();
let noticeTimeout;
let timerInterval;
let timerRemaining = 0;
let timerDeadline = 0;
let timerRunning = false;
let practiceTask = null;
let practiceDay = null;

const paths = {
  home: '<path d="m3 10 9-7 9 7v10H3Z"/><path d="M9 20v-7h6v7"/>',
  user: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  check: '<path d="M8 4H5v17h14V4h-3"/><path d="M9 2h6v4H9Z"/><path d="m8 13 3 3 5-6"/>',
  tick: '<path d="m4 12 5 5L20 6"/>',
  plus: '<path d="M12 4v16M4 12h16"/>',
  cross: '<path d="m6 6 12 12M6 18 18 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="1"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  message: '<path d="M21 11a8 8 0 0 1-8 8H7l-5 3 2-6a9 9 0 1 1 17-5Z"/>',
  tool: '<path d="m3 21 9-9M14 4l6 6M12 8l4-4 5 5-4 4M4 7l13 13M3 3l5 1-4 4Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  diamond: '<path d="m12 2 8 10-8 10-8-10Z"/>',
  play: '<path d="m8 4 12 8-12 8Z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
};

function icon(name) {
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.diamond}</svg>`;
}

function escape(value) {
  return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
}

function dateLabel(value = new Date(), time = false) {
  return new Intl.DateTimeFormat('ru-RU', { timeZone: 'Asia/Baku', day: 'numeric', month: 'long', ...(time ? { hour: '2-digit', minute: '2-digit' } : {}) }).format(new Date(value));
}

function title() {
  return PERKS.find(perk => perk.id === state.activeTitle)?.title || 'Исследователь';
}

function selectedPractice() {
  const tasks = tasksForDay(state).filter(task => task.skillId === selectedSkill);
  return tasks.find(task => task.id === selectedTask) || tasks.find(task => !isCompleted(state, task.id)) || tasks[0];
}

function notify(message, error = false) {
  clearTimeout(noticeTimeout);
  notice.textContent = message;
  notice.className = `notice visible${error ? ' error' : ''}`;
  noticeTimeout = setTimeout(() => { notice.className = 'notice'; }, 3800);
}

function dispatch(action) {
  const result = transition(state, action);
  if (!result.ok) {
    notify(result.message, true);
    return false;
  }
  state = result.state;
  if (safeToSave) {
    const saved = saveProgress(storage, state);
    persistent = saved.ok;
    storageError = saved.error;
  }
  render();
  notify(result.message);
  return true;
}

function navigate(next) {
  if (page === next) {
    render();
    document.querySelector('#main').focus();
    return;
  }
  location.hash = next;
}

function pips(xp) {
  return `<span class="pips" aria-hidden="true">${[0, 1, 2].map(index => `<i class="diamond${xp >= (index + 1) * 50 ? ' filled' : ''}"></i>`).join('')}</span>`;
}

function render() {
  const focusedKey = document.activeElement?.dataset?.focus;
  displayedDay = dayKey();
  const headings = { home: `Сегодня, ${dateLabel()}`, profile: 'Мой профиль', checks: 'Проверки навыков' };
  const points = developmentPoints(state);
  const xp = totalXp(state);
  app.innerHTML = `
    <aside class="sidebar" aria-label="Основная навигация">
      <a href="#home" class="brand">Личное<br> дело <small>Твой журнал практики</small></a>
      <nav class="navigation" aria-label="Разделы приложения">
        ${[['home', 'home', 'Главная'], ['profile', 'user', 'Мой профиль'], ['checks', 'check', 'Проверки']].map(([id, glyph, label]) => `<button type="button" class="nav-item${page === id ? ' active' : ''}" data-action="navigate" data-page="${id}" data-focus="nav-${id}" ${page === id ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span></button>`).join('')}
      </nav>
      <div class="sidebar-bottom">
        <div class="sidebar-portrait art" style="--art:0" role="img" aria-label="Живописный портрет персонажа"></div>
        <div class="sidebar-person"><strong>${escape(title())}</strong><span>Уровень ${1 + Math.floor(xp / 200)} · ${xp} XP практики</span></div>
      </div>
    </aside>
    <main class="workspace" id="main" tabindex="-1">
      <header class="topbar">
        <div><span class="demo-label">Тестовый профиль</span><h1>${headings[page]}</h1></div>
        <div class="wallet" aria-label="Твой прогресс">
          <div class="wallet-item"><div><small>Опыт практики</small><strong>${xp} XP</strong></div></div>
          <button type="button" class="wallet-item points" data-action="navigate" data-page="profile" aria-label="Очки развития: ${points}. Открыть перки">${icon('diamond')}<div><small>Очки развития</small><strong>${points}</strong></div></button>
        </div>
      </header>
      ${!persistent ? `<div class="storage-warning" role="alert">${escape(storageError)}</div>` : ''}
      ${page === 'home' ? renderHome() : page === 'profile' ? renderProfile() : renderChecks()}
    </main>`;
  if (focusedKey && !dialog.open) document.querySelector(`[data-focus="${CSS.escape(focusedKey)}"]`)?.focus({ preventScroll: true });
}

function renderHome() {
  const skill = SKILLS.find(item => item.id === selectedSkill);
  const xp = skillXp(state, skill.id);
  const status = checkStatus(state, skill.id);
  const task = selectedPractice();
  const tasks = tasksForDay(state);
  const completed = tasks.filter(item => isCompleted(state, item.id)).length;
  return `<div class="main-grid">
    <div class="main-column">
      <section class="skill-grid" aria-label="Твои навыки">
        ${SKILLS.map(item => {
          const currentXp = skillXp(state, item.id);
          const currentStatus = checkStatus(state, item.id);
          const label = currentStatus === 'passed' ? 'Самопроверка записана' : currentStatus === 'available' ? 'Проверка доступна' : `Ещё ${CHECK_XP - currentXp} XP до проверки`;
          return `<button type="button" class="skill-card${item.id === selectedSkill ? ' selected' : ''}" data-action="select-skill" data-skill="${item.id}" data-focus="skill-${item.id}" aria-pressed="${item.id === selectedSkill}">
            <span class="skill-art art" style="--art:${item.art}" aria-hidden="true"></span>
            <strong class="skill-name">${item.name}</strong>
            <span class="skill-bottom">${pips(currentXp)}<span>${currentXp} XP</span></span>
            <span class="skill-status ${currentStatus}">${label}</span>
          </button>`;
        }).join('')}
      </section>
      <section class="path-section" aria-labelledby="path-heading">
        <div class="section-heading"><h2 class="paper-label" id="path-heading">Ближайшие шаги</h2></div>
        <div class="stepper">
          <button class="step done" data-action="practice" type="button"><span class="step-symbol">${icon('play')}</span><strong>Практика</strong><small>Действие и опыт</small></button>
          <button class="step ${status === 'passed' ? 'done' : 'current'}" data-action="open-check" data-skill="${skill.id}" type="button"><span class="step-symbol">${icon(status === 'passed' ? 'tick' : 'check')}</span><strong>Самопроверка</strong><small>${status === 'passed' ? 'Результат записан' : status === 'available' ? 'Можно пройти' : `От ${CHECK_XP} XP`}</small></button>
          <button class="step ${state.perks.length ? 'done' : ''}" data-action="navigate" data-page="profile" type="button"><span class="step-symbol">${icon(state.perks.length ? 'tick' : 'diamond')}</span><strong>Новый перк</strong><small>За очко развития</small></button>
        </div>
      </section>
      <section aria-labelledby="today-heading">
        <div class="tasks-heading"><div><h2 class="paper-label" id="today-heading">Сегодня</h2> <small>${completed} / ${tasks.length} завершено</small></div><button class="text-button" type="button" data-action="add-task">${icon('plus')}Своё задание</button></div>
        <div class="quest-list">${tasks.map(renderQuest).join('')}</div>
        <div class="goal-strip"><small>Текущая цель</small><strong>${escape(state.goal)}</strong></div>
        <p class="quiet-note">У каждого шага свой темп. Пропуски не отнимают заработанный опыт.</p>
      </section>
    </div>
    <aside class="inspector" aria-label="Выбранная практика">
      <div class="inspector-art art" style="--art:${skill.art}" role="img" aria-label="Образ навыка ${skill.name}"></div>
      <p class="eyebrow">Выбранная практика · ${skill.name}</p>
      <h2>${task ? escape(task.title) : skill.practice}</h2>
      <p class="inspector-description">${skill.description}</p>
      <p class="inspector-meta">${task ? `${task.minutes} минут · +${task.xp} XP практики` : 'Добавь своё задание для этого навыка'}</p>
      <div class="inspector-section"><h3>Накопленная практика</h3><div class="xp-large">${xp} XP</div><div class="progress-track" role="progressbar" aria-label="Опыт для первой самопроверки" aria-valuenow="${Math.min(xp, CHECK_XP)}" aria-valuemin="0" aria-valuemax="${CHECK_XP}"><div class="progress-fill" style="width:${Math.min(xp / CHECK_XP * 100, 100)}%"></div></div><div class="progress-caption"><span>Порог проверки: ${CHECK_XP} XP</span><span>${status === 'passed' ? 'Записано' : xp >= CHECK_XP ? 'Достигнут' : `Ещё ${CHECK_XP - xp} XP`}</span></div></div>
      <div class="reward">${icon('diamond')}<span>${status === 'passed' ? 'Очко за проверку получено' : 'Самопроверка → 1 очко'}</span></div>
      <div class="action-stack">
        <button class="button" type="button" data-action="practice" ${task && isCompleted(state, task.id) ? 'disabled' : ''}>${task ? isCompleted(state, task.id) ? 'На сегодня выполнено' : 'Начать практику' : 'Добавить практику'}</button>
        <button class="button secondary" type="button" data-action="open-check" data-skill="${skill.id}" ${status === 'locked' ? 'disabled' : ''}>${status === 'passed' ? 'Смотреть результат' : 'Пройти проверку'}</button>
      </div>
      <p class="quiet-note">XP — опыт действий. Самопроверка — твоя запись о результате.</p>
    </aside>
  </div>`;
}

function renderQuest(task) {
  const done = isCompleted(state, task.id);
  const skill = SKILLS.find(item => item.id === task.skillId);
  return `<div class="quest-row${done ? ' completed' : ''}${task.id === selectedPractice()?.id ? ' selected' : ''}">
    <button type="button" class="complete-button" data-action="toggle-task" data-task="${escape(task.id)}" data-day="${displayedDay}" data-intent="${done ? 'undo' : 'complete'}" data-focus="complete-${escape(task.id)}" aria-label="${done ? 'Отменить выполнение' : 'Выполнить'}: ${escape(task.title)}" aria-pressed="${done}"><span class="checkbox-square">${done ? icon('tick') : ''}</span></button>
    <button type="button" class="quest-select" data-action="select-task" data-task="${escape(task.id)}"><span class="quest-title">${escape(task.title)}</span><span class="quest-meta">${skill.name} · ${task.minutes} минут${done ? ' · опыт начислен' : ''}</span></button>
    <span class="xp-badge">${done ? '✓' : '+'}${task.xp} XP</span>
    ${task.custom ? `<button class="delete-task" type="button" data-action="remove-task" data-task="${escape(task.id)}" aria-label="Убрать задание: ${escape(task.title)}">${icon('cross')}</button>` : ''}
  </div>`;
}

function renderProfile() {
  const points = developmentPoints(state);
  const history = [
    ...state.completions.map(entry => ({ title: entry.title, date: entry.completedAt, note: `${SKILLS.find(skill => skill.id === entry.skillId).name} · Самоотчёт`, reward: `+${entry.xp} XP` })),
    ...Object.entries(state.checks).map(([id, entry]) => ({ title: SKILLS.find(skill => skill.id === id).check, date: entry.passedAt, note: 'Самопроверка · результат записан тобой', reward: '+1 очко' })),
  ].sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 8);
  return `<div class="profile-layout">
    <div>
      <section class="character-paper" aria-label="Твой персонаж"><div class="character-portrait art" style="--art:0" role="img" aria-label="Твой демонстрационный персонаж"></div><div class="character-info"><h2>Исследователь</h2><p class="character-title">${escape(title())}</p><span class="demo-label">Начальная точка: демо</span></div></section>
      <p class="profile-explanation">Пока здесь тестовый профиль. Опросники для начальной точки добавим следующим этапом.</p>
    </div>
    <div>
      <div class="profile-stats"><div class="profile-stat"><strong>${totalXp(state)}</strong><span>XP практики</span></div><div class="profile-stat"><strong>${points}</strong><span>очков развития</span></div><div class="profile-stat"><strong>${Object.keys(state.checks).length} / 4</strong><span>самопроверок</span></div></div>
      <section aria-labelledby="perks-heading"><div class="section-heading"><h2 class="paper-label" id="perks-heading">Твои перки</h2></div><p class="quiet-note">Самопроверка даёт одно очко. Каждый перк открывает новый титул для персонажа.</p>
        <div class="perk-grid">${PERKS.map(perk => {
          const owned = state.perks.includes(perk.id);
          const active = state.activeTitle === perk.id;
          return `<article class="perk-card${owned ? ' owned' : ''}"><span class="perk-symbol">${icon(perk.symbol)}</span><h3>${perk.name}</h3><p>${perk.description}</p>${owned ? `<span class="perk-owned">${icon('tick')} Перк открыт</span><button class="button secondary" type="button" data-action="select-title" data-perk="${perk.id}" ${active ? 'disabled' : ''}>${active ? 'Титул выбран' : 'Выбрать титул'}</button>` : `<button class="button${points ? '' : ' secondary'}" type="button" data-action="buy-perk" data-perk="${perk.id}" ${points < 1 ? 'disabled' : ''}>${icon(points ? 'plus' : 'lock')}${points ? 'Открыть за 1 очко' : 'Нужно 1 очко'}</button>`}</article>`;
        }).join('')}</div>
      </section>
      <section class="section-top" aria-labelledby="history-heading"><div class="section-heading"><h2 class="paper-label" id="history-heading">Следы практики</h2></div>${history.length ? `<div class="history-list">${history.map(entry => `<div class="history-item"><div><p>${escape(entry.title)}</p><small>${dateLabel(entry.date, true)} · ${entry.note}</small></div><strong>${entry.reward}</strong></div>`).join('')}</div>` : '<p class="empty-note">Первые записи появятся после выполненного задания или самопроверки.</p>'}</section>
      <div class="reset-zone"><p>Начальные 390 XP — демонстрационная практика. Твои новые действия и открытые перки сохраняются в этом браузере.</p><button class="text-button" type="button" data-action="reset">Сбросить демо</button></div>
    </div>
  </div>`;
}

function renderChecks() {
  return `<div class="page-intro"><h2 class="paper-label">Проверить на деле</h2><p>Выполни небольшое задание, сверься с критериями и запиши результат. Это самопроверки: запись делает сам пользователь, без внешней оценки.</p></div>
    <div class="checks-grid">${SKILLS.map(skill => {
      const status = checkStatus(state, skill.id);
      const xp = skillXp(state, skill.id);
      return `<article class="check-card ${status}"><div class="check-card-header"><div class="check-portrait art" style="--art:${skill.art}" aria-hidden="true"></div><div><h2>${skill.name}</h2><small>${xp} XP практики</small></div></div><div class="check-card-body"><div class="check-balance"><span class="${status !== 'locked' ? 'available-label' : ''}">${status === 'passed' ? 'Самопроверка записана' : status === 'available' ? 'Доступна' : `Осталось ${CHECK_XP - xp} XP`}</span><span>Награда: 1 очко</span></div><h3>${skill.check}</h3><p>${skill.challenge}</p><button type="button" class="button ${status === 'locked' ? 'secondary' : ''}" data-action="${status === 'locked' ? 'go-practice' : 'open-check'}" data-skill="${skill.id}">${status === 'passed' ? 'Смотреть результат' : status === 'available' ? 'Пройти самопроверку' : 'К практике навыка'}</button></div></article>`;
    }).join('')}</div>`;
}

function dialogShell(heading, subtitle, body) {
  closeDialog();
  dialog.innerHTML = `<header class="dialog-head"><div><h2 id="dialog-title">${escape(heading)}</h2>${subtitle ? `<small>${escape(subtitle)}</small>` : ''}</div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Закрыть окно">${icon('cross')}</button></header><div class="dialog-body">${body}</div>`;
  dialog.showModal();
}

function closeDialog() {
  clearInterval(timerInterval);
  timerRunning = false;
  if (dialog.open) dialog.close();
}

function openCheck(skillId) {
  const skill = SKILLS.find(item => item.id === skillId);
  if (!skill) return;
  const status = checkStatus(state, skillId);
  if (status === 'locked') {
    notify(`Для самопроверки «${skill.name}» нужно ещё ${CHECK_XP - skillXp(state, skillId)} XP.`, true);
    return;
  }
  if (status === 'passed') {
    const result = state.checks[skillId];
    dialogShell(skill.check, `${skill.name} · Самопроверка`, `<p>Результат записан ${dateLabel(result.passedAt, true)}.</p><div class="result-note">${escape(result.note)}</div><p class="result-label">${icon('tick')} Очко развития за эту проверку уже получено.</p><button class="button secondary" data-action="close-dialog" type="button">Вернуться в журнал</button>`);
    return;
  }
  dialogShell(skill.check, `${skill.name} · Самопроверка · +1 очко развития`, `<p>${skill.challenge}</p><form id="check-form" data-skill="${skillId}"><div class="criteria">${skill.criteria.map((criterion, index) => `<label class="criterion"><input type="checkbox" name="criterion-${index}"><span>${criterion}</span></label>`).join('')}</div><label class="field" for="check-note"><span>Что получилось?</span><textarea id="check-note" name="note" minlength="20" maxlength="1000" required placeholder="Опиши конкретный результат и следующий шаг" aria-describedby="check-help"></textarea><small class="field-hint" id="check-help">Не меньше 20 символов. Результат будет сохранён в профиле.</small></label><p class="field-error" id="check-error" role="status"></p><button class="button" id="check-submit" type="submit" disabled>Записать самопроверку</button><p class="form-help">Отметь три критерия и опиши результат. Одно очко выдаётся один раз.</p></form>`);
}

function openAddTask() {
  dialogShell('Своё задание', 'Небольшой шаг, который можно повторять', `<form id="task-form"><label class="field" for="task-title"><span>Что сделаешь?</span><input id="task-title" name="title" required minlength="3" maxlength="90" placeholder="Например, собрать один компонент" autocomplete="off"></label><label class="field" for="task-skill"><span>Какой навык практикуешь?</span><select id="task-skill" name="skillId">${SKILLS.map(skill => `<option value="${skill.id}" ${skill.id === selectedSkill ? 'selected' : ''}>${skill.name}</option>`).join('')}</select></label><div class="field-grid"><label class="field" for="task-minutes"><span>Время, минут</span><input id="task-minutes" type="number" name="minutes" min="5" max="180" step="1" value="25" required></label><label class="field" for="task-xp"><span>Награда</span><select id="task-xp" name="xp"><option value="10">10 XP · небольшой шаг</option><option value="15">15 XP · обычная практика</option><option value="20" selected>20 XP · сложная задача</option></select></label></div><p class="form-help">Задание появится в ежедневном списке. Каждый новый день его можно выполнить снова.</p><p class="field-error" id="task-error" role="status"></p><button class="button" type="submit">Добавить задание</button></form>`);
  dialog.querySelector('#task-title').focus();
}

function paintTimer() {
  if (timerRunning) timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
  const element = dialog.querySelector('#timer-value');
  if (!element) return;
  element.textContent = `${String(Math.floor(timerRemaining / 60)).padStart(2, '0')}:${String(timerRemaining % 60).padStart(2, '0')}`;
  if (timerRemaining === 0 && timerRunning) {
    timerRunning = false;
    clearInterval(timerInterval);
    dialog.querySelector('#timer-caption').textContent = 'Время сессии вышло. Запиши выполненную работу.';
    dialog.querySelector('[data-action="pause-timer"]').disabled = true;
  }
}

function openPractice() {
  const task = selectedPractice();
  if (!task) return openAddTask();
  if (isCompleted(state, task.id)) {
    notify('Это задание на сегодня уже выполнено. Можно выбрать следующее.');
    return;
  }
  const skill = SKILLS.find(item => item.id === task.skillId);
  dialogShell(task.title, `${skill.name} · +${task.xp} XP за выполненное задание`, `<p>Выбери один результат для этой сессии. Уведомления и остальные задачи могут немного подождать.</p><div class="timer" id="timer-value" aria-label="Оставшееся время">${String(task.minutes).padStart(2, '0')}:00</div><div class="timer-caption" id="timer-caption">Таймер практики. Выполнение отмечаешь ты.</div><div class="timer-buttons"><button class="button secondary" type="button" data-action="pause-timer">${icon('pause')}Пауза</button><button class="button" type="button" data-action="finish-practice">Отметить выполненным</button></div><p class="form-help">Можно закрыть окно и вернуться к списку. Закрытие таймера не начисляет XP.</p>`);
  practiceTask = task.id;
  practiceDay = dayKey();
  timerRemaining = task.minutes * 60;
  timerDeadline = Date.now() + timerRemaining * 1000;
  timerRunning = true;
  timerInterval = setInterval(paintTimer, 250);
  paintTimer();
}

document.addEventListener('click', event => {
  if (event.target.closest('.skip-link')) {
    event.preventDefault();
    document.querySelector('#main').focus();
    return;
  }
  const button = event.target.closest('[data-action]');
  if (!button || button.disabled) return;
  if (!currentDayIsVisible()) return;
  const { action, skill, task, perk } = button.dataset;
  switch (action) {
    case 'navigate': navigate(button.dataset.page); break;
    case 'select-skill':
      selectedSkill = skill;
      selectedTask = tasksForDay(state).find(item => item.skillId === skill && !isCompleted(state, item.id))?.id || null;
      render();
      break;
    case 'select-task': {
      const current = state.tasks.find(item => item.id === task);
      selectedSkill = current.skillId;
      selectedTask = task;
      render();
      break;
    }
    case 'toggle-task': dispatch({ type: button.dataset.intent, taskId: task, day: button.dataset.day }); break;
    case 'remove-task': dispatch({ type: 'remove-task', taskId: task }); break;
    case 'add-task': openAddTask(); break;
    case 'open-check': openCheck(skill); break;
    case 'go-practice':
      selectedSkill = skill;
      selectedTask = null;
      navigate('home');
      break;
    case 'buy-perk': dispatch({ type: 'buy-perk', perkId: perk }); break;
    case 'select-title': dispatch({ type: 'select-title', perkId: perk }); break;
    case 'practice': openPractice(); break;
    case 'close-dialog': closeDialog(); break;
    case 'pause-timer':
      if (timerRunning) {
        paintTimer();
        timerRunning = false;
        button.innerHTML = `${icon('play')}Продолжить`;
        dialog.querySelector('#timer-caption').textContent = 'Сессия на паузе.';
      } else {
        timerDeadline = Date.now() + timerRemaining * 1000;
        timerRunning = true;
        button.innerHTML = `${icon('pause')}Пауза`;
        dialog.querySelector('#timer-caption').textContent = 'Таймер практики. Выполнение отмечаешь ты.';
      }
      break;
    case 'finish-practice':
      if (practiceDay !== dayKey()) {
        closeDialog();
        render();
        notify('Сессия началась в прошлый день. Отметь результат в сегодняшнем списке.', true);
        break;
      }
      if (dispatch({ type: 'complete', taskId: practiceTask, day: practiceDay })) closeDialog();
      break;
    case 'reset':
      dialogShell('Начать демо заново?', 'Это действие касается только этого браузера', `<p>${persistent ? 'Удалятся твои отметки заданий, самопроверки и открытые перки. Вернутся исходные тестовые данные.' : 'Прежнее сохранение не удалось загрузить или обновить. Сброс перезапишет его исходными тестовыми данными. Продолжай, только если прежние данные больше не нужны.'}</p><button class="button" type="button" data-action="confirm-reset">${persistent ? 'Да, сбросить прогресс' : 'Перезаписать и начать заново'}</button><button class="button secondary" type="button" data-action="close-dialog">Оставить как есть</button>`);
      break;
    case 'confirm-reset': {
      const fresh = initialState();
      const saved = saveProgress(storage, fresh);
      if (!saved.ok) {
        notify('Сброс не сохранён: хранилище браузера недоступно.', true);
        return;
      }
      state = fresh;
      persistent = true;
      safeToSave = true;
      storageError = '';
      selectedSkill = 'attention';
      selectedTask = 'project';
      closeDialog();
      render();
      notify('Демонстрационный профиль восстановлен.');
      break;
    }
  }
});

document.addEventListener('input', event => {
  const form = event.target.closest('#check-form');
  if (!form) return;
  const criteria = [...form.querySelectorAll('input[type="checkbox"]')].every(input => input.checked);
  const length = form.elements.note.value.trim().length;
  form.querySelector('#check-submit').disabled = !criteria || length < 20 || length > 1000;
  form.querySelector('#check-error').textContent = '';
});

document.addEventListener('submit', event => {
  const form = event.target;
  if (form.id === 'check-form' || form.id === 'task-form') {
    event.preventDefault();
    if (!currentDayIsVisible()) return;
  }
  if (form.id === 'check-form') {
    event.preventDefault();
    const result = transition(state, { type: 'pass-check', skillId: form.dataset.skill, criteria: [0, 1, 2].map(index => form.elements[`criterion-${index}`].checked), note: form.elements.note.value });
    if (!result.ok) {
      form.querySelector('#check-error').textContent = result.message;
      return;
    }
    if (dispatch({ type: 'pass-check', skillId: form.dataset.skill, criteria: [true, true, true], note: form.elements.note.value })) closeDialog();
  }
  if (form.id === 'task-form') {
    event.preventDefault();
    const input = new FormData(form);
    const action = { type: 'add-task', id: `custom-${crypto.randomUUID()}`, title: input.get('title'), skillId: input.get('skillId'), minutes: Number(input.get('minutes')), xp: Number(input.get('xp')) };
    const result = transition(state, action);
    if (!result.ok) {
      form.querySelector('#task-error').textContent = result.message;
      return;
    }
    selectedSkill = action.skillId;
    selectedTask = action.id;
    if (dispatch(action)) closeDialog();
  }
});

dialog.addEventListener('close', () => {
  clearInterval(timerInterval);
  timerRunning = false;
});

window.addEventListener('hashchange', () => {
  const next = location.hash.slice(1);
  page = ['home', 'profile', 'checks'].includes(next) ? next : 'home';
  render();
  if (!dialog.open) document.querySelector('#main').focus({ preventScroll: true });
  window.scrollTo(0, 0);
});

function checkDay() {
  if (dayKey() !== displayedDay) render();
}

function currentDayIsVisible() {
  if (dayKey() === displayedDay) return true;
  render();
  notify('Наступил новый день. Список обновлён — повтори действие.');
  return false;
}

window.addEventListener('focus', checkDay);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
setInterval(checkDay, 30000);
render();
