import { api } from './api.mjs';
import { createVoiceCapture } from './voice-capture.mjs';
import {
  icon,
  esc,
  formatDay,
  formatShortDay,
  formatClock,
  formatExactDuration,
  renderTodayView,
  renderGoalsView,
  renderHistoryView,
  renderGoalModal,
  renderEntryModal,
  renderFocusNormModal,
  renderSettingsModal,
  renderStudyPassModal,
  renderVoiceButton,
  renderVoiceBanner,
} from './views.mjs';

const appEl = document.querySelector('#app');
const modalEl = document.querySelector('#modal');
const toastEl = document.querySelector('#toast');

const PAGES = ['today', 'goals', 'history'];
const COLLAPSE_KEY = 'lichnoe-delo.ui.collapsed.v1';
const THEME_KEY = 'lichnoe-delo.ui.theme.v1';

function loadTheme() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'paper' ? 'paper' : 'charcoal';
  } catch {
    return 'charcoal';
  }
}

function applyTheme(theme) {
  const next = theme === 'paper' ? 'paper' : 'charcoal';
  document.documentElement.dataset.theme = next;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = next === 'paper' ? '#f5f2e9' : '#1c1e1b';
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {}
}

let data = { state: null, view: null };
let online = true;
let toastTimer = null;

const activity = {
  reports: [],
  reportsByDay: new Map(),
  syncingDays: new Set(),
};

const screenState = {
  today: null,
  focusGate: null,
  rules: null,
  days: {},
  weekly: null,
};

function loadCollapsedCards() {
  try {
    const arr = JSON.parse(localStorage.getItem(COLLAPSE_KEY) || '[]');
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function saveCollapsedCards(set) {
  try {
    localStorage.setItem(COLLAPSE_KEY, JSON.stringify([...set]));
  } catch {}
}

const ui = {
  page: readPageFromHash(),
  theme: loadTheme(),
  goalFilter: 'active',
  selectedGoalId: null,
  historyKind: 'all',
  historyGoal: '',
  historyDay: '',
  search: '',
  showAllApps: false,
  collapsedCards: loadCollapsedCards(),
  openDays: new Set(),
  openDaysInitialized: false,
  openBlocks: new Set(),
};

applyTheme(ui.theme);

const timer = {
  active: false,
  running: false,
  taskId: null,
  label: '',
  initialSec: 25 * 60,
  remainingSec: 25 * 60,
  deadlineMs: 0,
  interval: null,
};

const voice = {
  phase: 'idle', // idle | requesting | recording | transcribing | structuring
  mode: 'goal',
  elapsedSec: 0,
  transcript: '',
  interval: null,
};

function stopVoiceTick() {
  if (voice.interval) {
    clearInterval(voice.interval);
    voice.interval = null;
  }
}

function makeAudioRecorder(stream) {
  const mime = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4']
    .find((t) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(t));
  return mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
}

const voiceCapture = createVoiceCapture({
  getUserMedia: (constraints) => {
    if (!navigator.mediaDevices?.getUserMedia) {
      return Promise.reject(new Error('Микрофон недоступен в этом браузере.'));
    }
    return navigator.mediaDevices.getUserMedia(constraints);
  },
  makeRecorder: makeAudioRecorder,
  transcribe: (blob, signal) => api.transcribeAudio(blob, signal),
  onState: (next) => {
    if (next === 'recording') {
      voice.phase = 'recording';
      voice.elapsedSec = 0;
      stopVoiceTick();
      voice.interval = setInterval(() => {
        voice.elapsedSec += 1;
        render();
      }, 1000);
    } else if (next === 'requesting') {
      voice.phase = 'requesting';
      voice.transcript = '';
    } else if (next === 'transcribing') {
      stopVoiceTick();
      voice.phase = 'transcribing';
    } else if (next === 'idle' && voice.phase !== 'structuring') {
      stopVoiceTick();
      voice.phase = 'idle';
    }
    render();
  },
  onResult: async (text) => {
    stopVoiceTick();
    voice.phase = 'structuring';
    voice.transcript = text;
    render();
    try {
      const res = await api.applyVoiceText({ text, mode: voice.mode });
      applySnapshot(res);
      if (res.created?.goals?.[0]?.id) {
        ui.selectedGoalId = res.created.goals[0].id;
      }
      const parts = [];
      if (res.created?.goals?.length) parts.push(`целей: ${res.created.goals.length}`);
      if (res.created?.tasks?.length) parts.push(`шагов: ${res.created.tasks.length}`);
      if (res.created?.entries?.length) parts.push(`записей: ${res.created.entries.length}`);
      showToast(res.summary || `Готово (${parts.join(', ')})`);
    } catch (err) {
      showToast(err.message || 'Не удалось оформить голосовой ввод', true);
    } finally {
      voice.phase = 'idle';
      voice.transcript = '';
      render();
    }
  },
  onError: (err) => {
    stopVoiceTick();
    voice.phase = 'idle';
    voice.transcript = '';
    const msg =
      err?.name === 'NotAllowedError'
        ? 'Нет доступа к микрофону. Разреши микрофон в браузере.'
        : err?.name === 'NotFoundError'
          ? 'Микрофон не найден.'
          : err?.message || 'Ошибка записи голоса.';
    showToast(msg, true);
    render();
  },
});

function readPageFromHash() {
  const raw = (location.hash || '#today').replace(/^#/, '');
  return PAGES.includes(raw) ? raw : 'today';
}

function showToast(msg, isError = false) {
  clearTimeout(toastTimer);
  toastEl.textContent = msg;
  toastEl.className = `toast visible${isError ? ' error' : ''}`;
  toastTimer = setTimeout(() => {
    toastEl.className = 'toast';
  }, 3400);
}

function stopTimerInterval() {
  if (timer.interval) {
    clearInterval(timer.interval);
    timer.interval = null;
  }
}

function tickTimer() {
  if (!timer.running) return;
  timer.remainingSec = Math.max(0, Math.ceil((timer.deadlineMs - Date.now()) / 1000));
  const clock = document.querySelector('#timer-clock');
  if (clock) clock.textContent = formatClock(timer.remainingSec);
  if (timer.remainingSec <= 0) {
    timer.running = false;
    stopTimerInterval();
    showToast(`Таймер завершён: ${timer.label}`);
    render();
  }
}

function startTimer({ label, minutes = 25, taskId = null }) {
  stopTimerInterval();
  timer.active = true;
  timer.running = true;
  timer.taskId = taskId;
  timer.label = label;
  timer.initialSec = Math.max(1, Number(minutes || 25)) * 60;
  timer.remainingSec = timer.initialSec;
  timer.deadlineMs = Date.now() + timer.remainingSec * 1000;
  timer.interval = setInterval(tickTimer, 500);
  render();
}

function toggleTimer() {
  if (!timer.active) return;
  if (timer.running) {
    timer.remainingSec = Math.max(0, Math.ceil((timer.deadlineMs - Date.now()) / 1000));
    timer.running = false;
    stopTimerInterval();
  } else {
    if (timer.remainingSec <= 0) timer.remainingSec = 25 * 60;
    timer.deadlineMs = Date.now() + timer.remainingSec * 1000;
    timer.running = true;
    timer.interval = setInterval(tickTimer, 500);
  }
  render();
}

function closeTimer() {
  stopTimerInterval();
  timer.active = false;
  timer.running = false;
  timer.taskId = null;
  render();
}

function applySnapshot(res) {
  data = { state: res.state, view: res.view };
  online = true;
  if (!ui.selectedGoalId || !data.state.goals.some((g) => g.id === ui.selectedGoalId)) {
    const firstActive = data.state.goals.find((g) => g.status === 'active') || data.state.goals[0];
    ui.selectedGoalId = firstActive?.id || null;
  }
}

function openRyadomPopupWindow() {
  const win = window.open(
    '/ryadom.html',
    'ryadom-focus-window',
    'popup=yes,width=408,height=740,resizable=yes,scrollbars=yes'
  );
  if (!win) {
    showToast('Браузер заблокировал всплывающее окно — открой /ryadom.html в новой вкладке.', true);
  }
}

async function launchStandaloneRyadom(opts = {}) {
  try {
    const res = await api.launchRyadom(opts);
    if (res.launched === 'desktop') {
      showToast(opts.task ? `Открыл в «Рядом»: ${opts.task}` : 'Открыл отдельное окно «Рядом»');
    } else {
      openRyadomPopupWindow();
    }
  } catch (err) {
    showToast(err.message || 'Не удалось открыть «Рядом»', true);
  }
}

function setActivityReports(list) {
  activity.reports = Array.isArray(list) ? list : [];
  activity.reportsByDay = new Map(activity.reports.map((r) => [r.date, r]));
  if (!ui.openDaysInitialized && activity.reports.length) {
    ui.openDays.add(activity.reports[0].date);
    ui.openDaysInitialized = true;
  }
}

async function loadActivityList() {
  try {
    const res = await api.listActivity();
    setActivityReports(res.reports || []);
  } catch {
    // Optional if activity service unavailable
  }
}

async function pollDiarySync(day) {
  activity.syncingDays.add(day);
  render();
  try {
    await api.syncActivity(day);
    showToast(`Считываю чаты за ${formatShortDay(day)}…`);
    for (let attempt = 0; attempt < 45; attempt += 1) {
      await new Promise((r) => setTimeout(r, 2000));
      const res = await api.getActivityReport(day);
      if (!res.sync?.running) {
        await Promise.all([loadActivityList(), loadData({ silent: true })]);
        showToast(res.sync?.lastError || `Итог из чатов за ${formatShortDay(day)} обновлён`);
        break;
      }
    }
  } catch (err) {
    showToast(err.message || 'Не удалось запустить сбор чатов', true);
  } finally {
    activity.syncingDays.delete(day);
    render();
  }
}

async function loadScreenState() {
  try {
    const [todayRes, daysRes, weeklyRes] = await Promise.all([
      api.getScreen(),
      api.getScreenDays(),
      api.getScreenWeekly(),
    ]);
    screenState.today = todayRes.screen || null;
    screenState.focusGate = todayRes.focusGate || null;
    screenState.rules = todayRes.rules || null;
    screenState.days = daysRes.days || {};
    screenState.weekly = weeklyRes.weekly || null;
  } catch {
    // Optional if screen tracker route unavailable
  }
}

async function loadData({ silent = false } = {}) {
  try {
    const prevRev = data.state?.revision;
    const [res] = await Promise.all([api.getTracker(), loadActivityList(), loadScreenState()]);
    applySnapshot(res);
    if (!modalEl.open) render();
    if (silent && prevRev !== undefined && prevRev !== res.state.revision) {
      showToast('Данные обновлены');
    }
  } catch (err) {
    online = false;
    if (!silent) showToast(err.message || 'Нет связи с локальным сервером', true);
    render();
  }
}

function allHistoryDays() {
  const set = new Set();
  for (const e of data.view?.entries || []) set.add(e.day);
  for (const r of activity.reports || []) set.add(r.date);
  return [...set];
}

function renderSidebarRyadomVignette() {
  const gate = screenState.focusGate;
  let statusClass = '';
  let statusText = 'готов · рядом';
  if (timer.active && timer.running) {
    statusClass = ' is-running';
    statusText = `${formatClock(timer.remainingSec)} · фокус`;
  } else if (gate?.locked) {
    statusClass = ' is-locked';
    statusText = `замок · ещё ${formatExactDuration(gate.remainingMinutes)}`;
  } else if (gate?.studyPassActive) {
    statusText = `пропуск · ${gate.studyPassRemainingMin}м`;
  } else if (gate?.enabled && gate?.goalMet) {
    statusText = `✓ ${gate.focusMinutes}/${gate.targetMinutes}м`;
  }

  return `<div class="sidebar-ryadom-box">
    <button type="button" class="sidebar-ryadom-card" data-action="launch-ryadom" title="Открыть «Рядом» отдельным окном поверх остальных приложений">
      <span class="ry-vignette-bg" aria-hidden="true"></span>
      <img class="ry-vignette-sprite" src="./assets/pixel/goggins-stand.png" alt="" aria-hidden="true">
      <span class="ry-vignette-shade" aria-hidden="true"></span>
      <span class="ry-vignette-content">
        <span class="ry-vignette-top">
          <span class="ry-vignette-title">
            <span class="ryadom-mark" aria-hidden="true"><i></i><i></i></span>
            <span>рядом</span>
          </span>
          <span class="ry-vignette-arrow" aria-hidden="true">↗</span>
        </span>
        <span class="ry-vignette-status${statusClass}"><i></i><span>${esc(statusText)}</span></span>
        <span class="ry-vignette-sub">компаньон поверх окон</span>
      </span>
    </button>
    <button type="button" class="ryadom-popout-link" data-action="open-ryadom-popup" title="Открыть «Рядом» мини-окном в браузере">или мини-окном в браузере</button>
  </div>`;
}

function render() {
  if (!data.view) {
    appEl.innerHTML = `<div style="padding:48px;text-align:center;color:var(--muted)">Загрузка…</div>`;
    return;
  }

  const pageMeta = {
    today: { eyebrow: formatDay(data.view.today), title: 'Сегодня' },
    goals: { eyebrow: 'Направления и прогресс', title: 'Цели' },
    history: { eyebrow: 'Результаты, оценки ИИ и решения', title: 'История' },
  }[ui.page];

  const openTasksCount = data.view.todayTasks.filter((t) => t.status === 'open').length;
  const activeGoalsCount = data.view.goals.filter((g) => g.status === 'active').length;
  const autostartOn = Boolean(screenState.today?.autostartInstalled);

  const activeInputId = document.activeElement?.id;
  const activeSelStart = document.activeElement?.selectionStart;

  const topbarPrimaryHtml =
    ui.page === 'goals'
      ? `<button type="button" class="btn" data-action="open-goal-modal">${icon('plus', { small: true })} Новая цель</button>`
      : `${ui.page === 'today' ? `<button type="button" class="btn-ghost" data-action="open-goal-modal">${icon('plus', { small: true })} Цель</button>` : ''}<button type="button" class="btn" data-action="open-entry-modal">${icon('plus', { small: true })} Запись</button>`;

  appEl.innerHTML = `<div class="layout">
    <aside class="sidebar">
      <a href="#today" class="brand">
        <span class="ryadom-mark" aria-hidden="true"><i></i><i></i></span>
        <span class="brand-text">
          <span class="brand-title">Личное дело</span>
          <span class="brand-sub">цели · день · рядом</span>
        </span>
      </a>
      <nav class="nav" aria-label="Разделы">
        <button type="button" class="nav-btn${ui.page === 'today' ? ' active' : ''}" data-action="nav" data-page="today">${icon('today')}<span>Сегодня</span>${openTasksCount > 0 ? `<span class="nav-count">${openTasksCount}</span>` : ''}</button>
        <button type="button" class="nav-btn${ui.page === 'goals' ? ' active' : ''}" data-action="nav" data-page="goals">${icon('goals')}<span>Цели</span>${activeGoalsCount > 0 ? `<span class="nav-count">${activeGoalsCount}</span>` : ''}</button>
        <button type="button" class="nav-btn${ui.page === 'history' ? ' active' : ''}" data-action="nav" data-page="history">${icon('history')}<span>История</span></button>
      </nav>

      ${renderSidebarRyadomVignette()}

      <div class="sidebar-bottom">
        <button type="button" class="sidebar-util-btn" data-action="open-settings-modal" title="Настройки дня, автотрекинга и Замка фокуса">
          ${icon('sliders')}<span>Настройки</span>
        </button>

        <div class="theme-switch" role="group" aria-label="Оформление">
          <button type="button" class="theme-switch-btn" data-action="set-theme" data-theme="charcoal" aria-pressed="${ui.theme === 'charcoal' ? 'true' : 'false'}">
            <span class="theme-swatch charcoal" aria-hidden="true"></span><span>Уголь</span>
          </button>
          <button type="button" class="theme-switch-btn" data-action="set-theme" data-theme="paper" aria-pressed="${ui.theme === 'paper' ? 'true' : 'false'}">
            <span class="theme-swatch paper" aria-hidden="true"></span><span>Бумага</span>
          </button>
        </div>

        <div class="sidebar-foot">
          <div class="sidebar-status-line">
            <span class="sync-dot${online ? '' : ' offline'}"></span>
            <span>${online ? 'Локально · live' : 'Нет связи с сервером'}</span>
          </div>
          ${autostartOn ? `<div class="sidebar-status-line" title="Трекер запускается сам при входе в Windows и работает весь день"><span class="sync-dot auto"></span><span>Автозапуск ПК: вкл</span></div>` : ''}
        </div>
      </div>
    </aside>

    <main class="workspace">
      <div class="workspace-inner">
        <header class="topbar">
          <div>
            <div class="eyebrow">${esc(pageMeta.eyebrow)}</div>
            <h1>${esc(pageMeta.title)}</h1>
          </div>
          <div class="topbar-actions">
            ${renderVoiceButton(voice, { mode: 'auto', label: 'Голосом', title: 'Сказать голосом — ИИ сама оформит цель, задачу или запись' })}
            <button type="button" class="btn-ghost mobile-only-settings" data-action="open-settings-modal" title="Настройки" aria-label="Настройки">${icon('sliders', { small: true })}</button>
            ${topbarPrimaryHtml}
          </div>
        </header>

        ${renderVoiceBanner(voice)}

        ${ui.page === 'today'
          ? renderTodayView(data.view, data.state, timer, activity, ui, voice, screenState)
          : ui.page === 'goals'
            ? renderGoalsView(data.view, data.state, ui, voice)
            : renderHistoryView(data.view, data.state, ui, activity, screenState)}
      </div>
    </main>
  </div>`;

  if (activeInputId === 'history-search') {
    const el = document.querySelector('#history-search');
    if (el) {
      el.focus();
      if (typeof activeSelStart === 'number') el.setSelectionRange(activeSelStart, activeSelStart);
    }
  }
}

modalEl.addEventListener('click', (event) => {
  if (event.target === modalEl) closeModal();
});

function syncFocusNormModalPreview(source = 'target') {
  const form = modalEl.querySelector('#focus-norm-modal-form');
  if (!form) return;
  const focusMin = Math.max(0, Number(form.dataset.focusMin) || 0);
  const remInput = form.querySelector('#norm-remaining-input');
  const targetInput = form.querySelector('#norm-target-input');
  if (!remInput || !targetInput) return;

  let targetMin = Number(targetInput.value);
  if (source === 'remaining') {
    const remVal = Math.max(0, Math.round(Number(remInput.value) || 0));
    targetMin = Math.max(15, Math.min(720, focusMin + remVal));
    targetInput.value = String(targetMin);
  } else {
    targetMin = Math.max(15, Math.min(720, Math.round(Number(targetInput.value) || 60)));
    const nextRem = Math.max(0, targetMin - focusMin);
    remInput.value = String(nextRem);
  }

  const remMin = Math.max(0, targetMin - focusMin);
  const pct = targetMin > 0 ? Math.min(100, Math.round((focusMin / targetMin) * 100)) : 100;
  const previewTarget = form.querySelector('#norm-preview-target');
  const previewRem = form.querySelector('#norm-preview-remaining');
  const previewBar = form.querySelector('#norm-preview-bar');
  const targetHuman = form.querySelector('#norm-target-human');
  if (previewTarget) previewTarget.textContent = formatExactDuration(targetMin);
  if (previewRem) previewRem.textContent = remMin > 0 ? formatExactDuration(remMin) : '✓ закрыто';
  if (previewBar) previewBar.style.width = `${pct}%`;
  if (targetHuman) targetHuman.textContent = formatExactDuration(targetMin);

  form.querySelectorAll('[data-action="norm-modal-preset"]').forEach((chip) => {
    chip.classList.toggle('active', Number(chip.dataset.minutes) === targetMin);
  });
  form.querySelectorAll('[data-action="norm-modal-add"]').forEach((chip) => {
    chip.classList.toggle('active', remMin > 0 && Number(chip.dataset.delta) === remMin);
  });
}

function openModal(html) {
  modalEl.innerHTML = html;
  if (!modalEl.open) modalEl.showModal();
  const firstInput = modalEl.querySelector('input:not([type="hidden"]), textarea');
  if (firstInput) firstInput.focus();
}

function closeModal() {
  if (modalEl.open) modalEl.close();
}

// Track open/close state of inner collapsible sections (<details>)
document.addEventListener(
  'toggle',
  (event) => {
    const el = event.target;
    if (!(el instanceof HTMLDetailsElement)) return;
    const key = el.dataset.blockKey;
    if (!key) return;
    if (el.open) ui.openBlocks.add(key);
    else ui.openBlocks.delete(key);
  },
  true
);

// Event delegation
document.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;

  try {
    if (action === 'nav') {
      ui.page = btn.dataset.page;
      location.hash = ui.page;
      render();
      return;
    }
    if (action === 'set-theme') {
      ui.theme = btn.dataset.theme === 'paper' ? 'paper' : 'charcoal';
      applyTheme(ui.theme);
      render();
      return;
    }
    if (action === 'toggle-all-apps') {
      ui.showAllApps = !ui.showAllApps;
      render();
      return;
    }
    if (action === 'set-quick-minutes') {
      const form = document.querySelector('#quick-task-form');
      const minInput = form?.querySelector('input[name="minutes"]');
      const mins = String(btn.dataset.minutes || '');
      if (minInput && mins) {
        minInput.value = minInput.value === mins ? '' : mins;
        form.querySelectorAll('.preset-chip').forEach((chip) => {
          chip.classList.toggle('active', chip.dataset.minutes === minInput.value);
        });
      }
      return;
    }
    if (action === 'launch-ryadom') {
      await launchStandaloneRyadom();
      return;
    }
    if (action === 'open-ryadom-popup') {
      openRyadomPopupWindow();
      return;
    }
    if (action === 'voice-toggle') {
      if (voice.phase === 'recording') {
        voiceCapture.stop();
        return;
      }
      if (voice.phase !== 'idle') return;
      voice.mode = btn.dataset.mode || 'goal';
      void voiceCapture.start();
      return;
    }
    if (action === 'voice-stop') {
      voiceCapture.stop();
      return;
    }
    if (action === 'voice-cancel') {
      stopVoiceTick();
      voiceCapture.cancel();
      voice.phase = 'idle';
      voice.transcript = '';
      render();
      return;
    }
    if (action === 'toggle-card') {
      const card = btn.dataset.card;
      if (ui.collapsedCards.has(card)) ui.collapsedCards.delete(card);
      else ui.collapsedCards.add(card);
      saveCollapsedCards(ui.collapsedCards);
      render();
      return;
    }
    if (action === 'toggle-day') {
      const day = btn.dataset.day;
      ui.openDaysInitialized = true;
      if (ui.openDays.has(day)) ui.openDays.delete(day);
      else ui.openDays.add(day);
      render();
      return;
    }
    if (action === 'expand-all-days') {
      ui.openDaysInitialized = true;
      for (const d of allHistoryDays()) ui.openDays.add(d);
      render();
      return;
    }
    if (action === 'collapse-all-days') {
      ui.openDaysInitialized = true;
      ui.openDays.clear();
      render();
      return;
    }
    if (action === 'close-modal') {
      closeModal();
      return;
    }
    if (action === 'open-focus-norm-modal') {
      openModal(renderFocusNormModal(screenState, data.view?.settings || data.state?.settings || {}));
      syncFocusNormModalPreview('target');
      return;
    }
    if (action === 'norm-modal-add') {
      const form = modalEl.querySelector('#focus-norm-modal-form');
      const remInput = form?.querySelector('#norm-remaining-input');
      const delta = Number(btn.dataset.delta);
      if (remInput && Number.isFinite(delta) && delta > 0) {
        const focusMin = Math.max(0, Number(form.dataset.focusMin) || 0);
        const curRem = Math.max(0, Number(remInput.value) || 0);
        // If already at 0 (norm met), clicking +30 sets remaining to 30; if clicking another chip, sets remaining to that chip cleanly
        const nextRem = curRem === delta ? Math.min(720 - focusMin, curRem + delta) : Math.min(720 - focusMin, delta);
        remInput.value = String(Math.max(0, nextRem));
        syncFocusNormModalPreview('remaining');
      }
      return;
    }
    if (action === 'norm-modal-preset') {
      const form = modalEl.querySelector('#focus-norm-modal-form');
      const targetInput = form?.querySelector('#norm-target-input');
      const mins = Number(btn.dataset.minutes);
      if (targetInput && Number.isInteger(mins) && mins >= 15 && mins <= 720) {
        targetInput.value = String(mins);
        syncFocusNormModalPreview('target');
      }
      return;
    }
    if (action === 'focus-gate-add-more') {
      const delta = Number(btn.dataset.delta);
      if (Number.isInteger(delta) && delta > 0) {
        const gate = screenState.focusGate;
        const focusMin = gate ? Number(gate.focusMinutes || 0) : Math.floor((screenState.today?.focusSec || 0) / 60);
        const curTarget = Number(gate?.targetMinutes || data.view?.settings?.focusGateMinutes || 60);
        const base = Math.max(focusMin, curTarget);
        const nextTarget = Math.min(720, Math.max(15, base + delta));
        const patch = { focusGateMinutes: nextTarget };
        if (gate?.unlockedToday || gate?.studyPassActive) patch.relockToday = true;
        const res = await api.updateSettings(patch);
        applySnapshot(res);
        screenState.today = res.screen;
        screenState.focusGate = res.focusGate;
        await loadScreenState();
        const rem = Math.max(0, nextTarget - focusMin);
        showToast(`Норма обновлена: ${formatExactDuration(nextTarget)} (осталось ${formatExactDuration(rem)})`);
        render();
      }
      return;
    }
    if (action === 'focus-gate-enable') {
      const res = await api.updateSettings({ focusGateEnabled: true, relockToday: true });
      applySnapshot(res);
      screenState.today = res.screen;
      screenState.focusGate = res.focusGate;
      await loadScreenState();
      showToast('Замок фокуса включён');
      render();
      return;
    }
    if (action === 'open-settings-modal') {
      openModal(renderSettingsModal(data.view?.settings || data.state?.settings || {}, screenState.rules));
      return;
    }
    if (action === 'focus-gate-raise-target') {
      const nextTarget = Number(btn.dataset.target);
      if (Number.isInteger(nextTarget) && nextTarget >= 15 && nextTarget <= 720) {
        const res = await api.updateSettings({ focusGateMinutes: nextTarget });
        applySnapshot(res);
        screenState.today = res.screen;
        screenState.focusGate = res.focusGate;
        await loadScreenState();
        showToast(`Новая дневная норма фокуса: ${formatExactDuration(nextTarget)}`);
        render();
      }
      return;
    }
    if (action === 'set-screen-rule') {
      const appName = btn.dataset.app;
      const category = btn.dataset.category;
      const res = await api.setScreenRule({ app: appName, category });
      screenState.today = res.screen;
      screenState.focusGate = res.focusGate;
      screenState.rules = res.rules;
      showToast(`${appName} → ${category === 'focus' ? 'Фокус' : category === 'distraction' ? 'Отвлечение' : 'Нейтрально'}`);
      render();
      return;
    }
    if (action === 'focus-gate-activate-today') {
      const res = await api.updateSettings({ focusGateEnabled: true, focusGateStartDay: data.view.today, relockToday: true });
      applySnapshot(res);
      screenState.today = res.screen;
      screenState.focusGate = res.focusGate;
      showToast('Замок фокуса включён на сегодня');
      render();
      return;
    }
    if (action === 'focus-gate-study-pass') {
      openModal(renderStudyPassModal());
      return;
    }
    if (action === 'focus-gate-unlock-today') {
      let left = 10;
      openModal(`
        <div class="modal-head">
          <h3>Снять Замок фокуса на сегодня?</h3>
          <button type="button" class="icon-btn" data-action="close-modal" aria-label="Закрыть">${icon('close', { small: true })}</button>
        </div>
        <div class="modal-body">
          <p style="margin:0 0 12px;color:var(--muted);font-size:13.5px;line-height:1.5">
            Чтобы решение не было импульсивным, подожди 10 секунд — или просто вернись к задаче.
          </p>
          <div class="unlock-progress"><div class="unlock-progress-fill" id="web-unlock-progress" style="width:0%"></div></div>
          <div class="modal-actions">
            <button type="button" class="btn-ghost btn-danger-outline" id="web-unlock-confirm-btn" disabled>Подожди 10 с…</button>
            <button type="button" class="btn" data-action="close-modal">Вернуться к делу</button>
          </div>
        </div>
      `);
      const confirmBtn = modalEl.querySelector('#web-unlock-confirm-btn');
      const progressFill = modalEl.querySelector('#web-unlock-progress');
      const tick = setInterval(() => {
        left -= 1;
        if (!modalEl.open || !confirmBtn) {
          clearInterval(tick);
          return;
        }
        if (progressFill) {
          progressFill.style.width = `${Math.min(100, Math.round(((10 - left) / 10) * 100))}%`;
        }
        if (left > 0) {
          confirmBtn.textContent = `Подожди ${left} с…`;
        } else {
          clearInterval(tick);
          confirmBtn.disabled = false;
          confirmBtn.textContent = 'Подтвердить: выходной';
        }
      }, 1000);
      modalEl.addEventListener('close', () => clearInterval(tick), { once: true });
      confirmBtn?.addEventListener('click', async () => {
        if (confirmBtn.disabled) return;
        const res = await api.updateSettings({ unlockToday: true });
        applySnapshot(res);
        screenState.today = res.screen;
        screenState.focusGate = res.focusGate;
        closeModal();
        showToast('Замок снят на сегодня');
        render();
      });
      return;
    }
    if (action === 'focus-gate-relock') {
      const res = await api.updateSettings({ relockToday: true });
      applySnapshot(res);
      screenState.today = res.screen;
      screenState.focusGate = res.focusGate;
      showToast('Замок фокуса снова активен');
      render();
      return;
    }
    if (action === 'open-goal-modal') {
      const existing = btn.dataset.id ? data.state.goals.find((g) => g.id === btn.dataset.id) : null;
      openModal(renderGoalModal(existing));
      return;
    }
    if (action === 'open-entry-modal') {
      const existing = btn.dataset.id ? data.state.entries.find((e) => e.id === btn.dataset.id) : null;
      openModal(
        renderEntryModal({
          entry: existing,
          goals: data.state.goals,
          defaultGoalId: btn.dataset.goalId || '',
          defaultKind: btn.dataset.kind || 'result',
          today: data.view.today,
        })
      );
      return;
    }
    if (action === 'pin-diary-entry') {
      const rep = activity.reportsByDay.get(btn.dataset.day);
      if (!rep) return;
      const lines = (rep.outcomes || []).map((o) => `• ${o.text || o.title}`).filter(Boolean);
      const bodyParts = [rep.summary || '', lines.length ? lines.slice(0, 6).join('\n') : ''].filter(Boolean);
      const nextStep = rep.nextSteps?.[0]?.text || '';
      openModal(
        renderEntryModal({
          prefill: {
            kind: 'summary',
            day: rep.date,
            title: `Итог дня · ${formatShortDay(rep.date)}`,
            body: bodyParts.join('\n\n'),
            nextStep,
            score: rep.dayScore || '',
          },
          goals: data.state.goals,
          today: data.view.today,
        })
      );
      return;
    }
    if (action === 'sync-diary') {
      const day = btn.dataset.day || data.view.today;
      void pollDiarySync(day);
      return;
    }
    if (action === 'open-goal-detail') {
      ui.selectedGoalId = btn.dataset.id;
      ui.goalFilter = 'all';
      ui.page = 'goals';
      location.hash = 'goals';
      render();
      return;
    }
    if (action === 'select-goal') {
      ui.selectedGoalId = btn.dataset.id;
      render();
      return;
    }
    if (action === 'set-goal-filter') {
      ui.goalFilter = btn.dataset.filter;
      render();
      return;
    }
    if (action === 'set-goal-status') {
      const res = await api.updateGoal(btn.dataset.id, { status: btn.dataset.status });
      applySnapshot(res);
      showToast('Статус цели обновлён');
      render();
      return;
    }
    if (action === 'delete-goal') {
      if (!confirm('Удалить цель? Записи и задачи останутся в истории без привязки.')) return;
      const res = await api.deleteGoal(btn.dataset.id);
      applySnapshot(res);
      showToast('Цель удалена');
      render();
      return;
    }
    if (action === 'toggle-task') {
      const task = data.state.tasks.find((t) => t.id === btn.dataset.id);
      if (!task) return;
      const nextStatus = task.status === 'done' ? 'open' : 'done';
      const res = await api.updateTask(task.id, { status: nextStatus });
      applySnapshot(res);
      render();
      return;
    }
    if (action === 'postpone-task') {
      const res = await api.updateTask(btn.dataset.id, { plannedDay: 'tomorrow' });
      applySnapshot(res);
      showToast('Перенесено на завтра');
      render();
      return;
    }
    if (action === 'task-to-today') {
      const res = await api.updateTask(btn.dataset.id, { plannedDay: 'today' });
      applySnapshot(res);
      showToast('Добавлено в план на сегодня');
      render();
      return;
    }
    if (action === 'delete-task') {
      const res = await api.deleteTask(btn.dataset.id);
      applySnapshot(res);
      render();
      return;
    }
    if (action === 'delete-entry') {
      if (!confirm('Удалить эту запись из истории?')) return;
      const res = await api.deleteEntry(btn.dataset.id);
      applySnapshot(res);
      showToast('Запись удалена');
      render();
      return;
    }
    if (action === 'start-timer') {
      const task = data.state.tasks.find((t) => t.id === btn.dataset.id);
      if (!task) return;
      await launchStandaloneRyadom({
        task: task.title,
        taskId: task.id,
        minutes: task.minutes || 25,
        startTimer: true,
      });
      return;
    }
    if (action === 'start-quick-timer') {
      await launchStandaloneRyadom({
        task: 'Фокус-блок',
        taskId: null,
        minutes: 25,
        startTimer: true,
      });
      return;
    }
    if (action === 'timer-toggle') {
      toggleTimer();
      return;
    }
    if (action === 'timer-stop') {
      closeTimer();
      return;
    }
    if (action === 'timer-finish-task') {
      const taskId = timer.taskId;
      const elapsedSec = Math.max(0, timer.initialSec - timer.remainingSec);
      const elapsedMin = elapsedSec >= 60 ? Math.round(elapsedSec / 60) : null;
      closeTimer();
      if (taskId) {
        const patch = elapsedMin ? { status: 'done', minutes: elapsedMin } : { status: 'done' };
        const res = await api.updateTask(taskId, patch);
        applySnapshot(res);
        showToast(elapsedMin ? `Готово (${elapsedMin} мин записано)` : 'Задача отмечена выполненной');
        render();
      }
      return;
    }
    if (action === 'set-history-kind') {
      ui.historyKind = btn.dataset.kind;
      render();
      return;
    }
    if (action === 'select-history-day') {
      ui.historyDay = ui.historyDay === btn.dataset.day ? '' : btn.dataset.day;
      if (ui.historyDay) ui.openDays.add(ui.historyDay);
      render();
      return;
    }
    if (action === 'clear-history-day') {
      ui.historyDay = '';
      render();
      return;
    }
  } catch (err) {
    showToast(err.message || 'Не удалось выполнить действие', true);
  }
});

document.addEventListener('submit', async (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  const fd = new FormData(form);

  try {
    if (form.id === 'quick-task-form') {
      const title = String(fd.get('title') || '').trim();
      if (!title) return;
      const goalId = String(fd.get('goalId') || '') || null;
      const minRaw = String(fd.get('minutes') || '').trim();
      const minutes = minRaw ? Number(minRaw) : null;
      const res = await api.addTask({ title, goalId, plannedDay: 'today', minutes });
      applySnapshot(res);
      render();
      return;
    }
    if (form.id === 'goal-task-form') {
      const title = String(fd.get('title') || '').trim();
      if (!title) return;
      const goalId = form.dataset.goalId || null;
      const plannedDay = String(fd.get('plannedDay') || 'today');
      const res = await api.addTask({ title, goalId, plannedDay });
      applySnapshot(res);
      render();
      return;
    }
    if (form.id === 'study-pass-modal-form') {
      const studyTopic = String(fd.get('studyTopic') || '').trim();
      const res = await api.updateSettings({ studyPassMinutes: 10, studyTopic });
      applySnapshot(res);
      screenState.today = res.screen;
      screenState.focusGate = res.focusGate;
      closeModal();
      showToast('Учебный пропуск открыт на 10 минут');
      render();
      return;
    }
    if (form.id === 'focus-norm-modal-form') {
      const targetMin = Math.max(15, Math.min(720, Math.round(Number(fd.get('focusGateMinutes')) || 60)));
      const enabled = Boolean(form.elements.focusGateEnabled?.checked);
      const patch = {
        focusGateMinutes: targetMin,
        focusGateEnabled: enabled,
      };
      if (enabled && screenState.focusGate?.unlockedToday) {
        patch.relockToday = true;
      }
      const res = await api.updateSettings(patch);
      applySnapshot(res);
      screenState.today = res.screen;
      screenState.focusGate = res.focusGate;
      await loadScreenState();
      closeModal();
      const focusMin = Number(screenState.focusGate?.focusMinutes || 0);
      const rem = Math.max(0, targetMin - focusMin);
      showToast(
        rem > 0
          ? `Норма: ${formatExactDuration(targetMin)} · осталось ${formatExactDuration(rem)}`
          : `Норма: ${formatExactDuration(targetMin)} (закрыта)`
      );
      render();
      return;
    }
    if (form.id === 'settings-modal-form') {
      const payload = {
        dayCutoffHour: Number(fd.get('dayCutoffHour')),
        afkMinutes: Number(fd.get('afkMinutes')),
        distractionNudgeMinutes: Number(fd.get('distractionNudgeMinutes')),
        screenTrackingEnabled: form.elements.screenTrackingEnabled.checked,
        focusGateEnabled: form.elements.focusGateEnabled.checked,
        focusGateMinutes: Number(fd.get('focusGateMinutes')),
        focusGateStartDay: String(fd.get('focusGateStartDay') || '').trim() || null,
      };
      const res = await api.updateSettings(payload);
      applySnapshot(res);
      screenState.today = res.screen;
      screenState.focusGate = res.focusGate;
      if (form.elements.focusOverrideTitles) {
        const rulesRes = await api.updateScreenRules(String(fd.get('focusOverrideTitles') || ''));
        if (rulesRes?.rules) screenState.rules = rulesRes.rules;
      }
      await loadScreenState();
      closeModal();
      showToast('Настройки дня сохранены');
      render();
      return;
    }
    if (form.id === 'goal-modal-form') {
      const id = form.dataset.id;
      const payload = {
        title: String(fd.get('title') || '').trim(),
        target: String(fd.get('target') || '').trim(),
      };
      const res = id ? await api.updateGoal(id, payload) : await api.addGoal(payload);
      applySnapshot(res);
      if (res.goal?.id) ui.selectedGoalId = res.goal.id;
      closeModal();
      showToast(id ? 'Цель обновлена' : 'Цель создана');
      render();
      return;
    }
    if (form.id === 'entry-modal-form') {
      const id = form.dataset.id;
      const decisions = String(fd.get('decisions') || '')
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      const scoreRaw = String(fd.get('score') || '').trim();
      const score = scoreRaw ? Number(scoreRaw) : null;
      const minRaw = String(fd.get('minutes') || '').trim();
      const minutes = minRaw ? Number(minRaw) : null;
      const payload = {
        kind: String(fd.get('kind') || 'result'),
        day: String(fd.get('day') || data.view.today),
        goalId: String(fd.get('goalId') || '') || null,
        title: String(fd.get('title') || '').trim(),
        body: String(fd.get('body') || '').trim(),
        decisions,
        nextStep: String(fd.get('nextStep') || '').trim(),
        score,
        minutes,
        source: 'user',
      };
      const res = id ? await api.updateEntry(id, payload) : await api.addEntry(payload);
      applySnapshot(res);
      closeModal();
      showToast(id ? 'Запись обновлена' : 'Сохранено в историю');
      render();
      return;
    }
  } catch (err) {
    showToast(err.message || 'Ошибка сохранения', true);
  }
});

document.addEventListener('input', (event) => {
  if (event.target?.id === 'history-search') {
    ui.search = event.target.value;
    render();
    return;
  }
  if (event.target?.id === 'norm-remaining-input') {
    syncFocusNormModalPreview('remaining');
    return;
  }
  if (event.target?.id === 'norm-target-input') {
    syncFocusNormModalPreview('target');
  }
});

document.addEventListener('change', async (event) => {
  if (event.target?.id === 'history-goal-filter') {
    ui.historyGoal = event.target.value;
    render();
    return;
  }
  if (event.target?.id === 'import-json-input') {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      const res = await api.importBackup(parsed);
      applySnapshot(res);
      showToast('Резервная копия восстановлена');
      render();
    } catch (err) {
      showToast(err.message || 'Не удалось импортировать JSON', true);
    } finally {
      event.target.value = '';
    }
  }
});

window.addEventListener('hashchange', () => {
  ui.page = readPageFromHash();
  render();
});

window.addEventListener('focus', () => {
  if (!modalEl.open) void loadData({ silent: true });
});

function connectEvents() {
  if (typeof EventSource === 'undefined') return;
  const es = new EventSource('/api/events');
  es.addEventListener('update', () => {
    if (!modalEl.open) void loadData({ silent: true });
  });
}

await loadData();
connectEvents();
setInterval(() => {
  if (!document.hidden && !modalEl.open) {
    void loadScreenState().then(() => render());
  }
}, 25000);
