import { api } from './api.mjs';
import {
  RYADOM_DEFAULTS,
  parseVideoId,
  cleanRyadomSettings,
  remainingMs,
  formatTimerClock,
} from './ryadom-model.mjs';

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const SYMBOLS = `<svg class="ryadom-symbols" aria-hidden="true"><defs>
  <symbol id="ry-small" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 12h6v5h-6z"/></symbol>
  <symbol id="ry-settings" viewBox="0 0 24 24"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="3"/><circle cx="16" cy="17" r="3"/></symbol>
  <symbol id="ry-minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>
  <symbol id="ry-close" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></symbol>
  <symbol id="ry-play" viewBox="0 0 24 24"><path d="m9 5 10 7-10 7z"/></symbol>
  <symbol id="ry-pause" viewBox="0 0 24 24"><path d="M9 5v14M15 5v14"/></symbol>
  <symbol id="ry-reset" viewBox="0 0 24 24"><path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/></symbol>
  <symbol id="ry-check" viewBox="0 0 24 24"><path d="m5 12 4.5 4.5L19 7"/></symbol>
  <symbol id="ry-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
  <symbol id="ry-volume" viewBox="0 0 24 24"><path d="m11 5-6 4H2v6h3l6 4V5ZM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14"/></symbol>
  <symbol id="ry-muted" viewBox="0 0 24 24"><path d="m11 5-6 4H2v6h3l6 4V5Zm5 4 6 6m0-6-6 6"/></symbol>
</defs></svg>`;

let ytApiPromise = null;

function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;
  ytApiPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = setTimeout(() => {
      script.remove();
      ytApiPromise = null;
      reject(new Error('YouTube долго не отвечает. Задача и таймер работают без видео.'));
    }, 18000);
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      if (typeof prev === 'function') prev();
      resolve();
    };
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => {
      clearTimeout(timeout);
      script.remove();
      ytApiPromise = null;
      reject(new Error('Не удалось подключиться к YouTube. Задача и таймер работают без видео.'));
    };
    document.head.append(script);
  });
  return ytApiPromise;
}

export function createRyadomController({
  dockEl,
  settingsDialogEl,
  onTrackerChanged,
  onStateChange,
  showToast,
}) {
  let ryadom = null;
  let trackerView = null;
  let player = null;
  let playerReady = false;
  let loadedVideo = null;
  let mounting = false;
  let settling = false;
  let prevTimerStatus = null;
  let mounted = false;

  const q = (sel) => dockEl.querySelector(sel);

  function buildSkeleton() {
    dockEl.innerHTML = `
      ${SYMBOLS}
      <div class="ryadom-card" data-ryadom-theme="charcoal">
        <header class="ryadom-header">
          <div class="ryadom-brand">
            <span class="ryadom-mark" aria-hidden="true"><i></i><i></i></span>
            <span>рядом</span>
          </div>
          <div class="ryadom-controls">
            <button type="button" class="ry-icon-btn" id="ry-compact-btn" title="Компактный вид" aria-label="Компактный вид" aria-pressed="false">
              <svg><use href="#ry-small"/></svg>
            </button>
            <button type="button" class="ry-icon-btn" id="ry-settings-btn" title="Настроить «Рядом»" aria-label="Настроить «Рядом»">
              <svg><use href="#ry-settings"/></svg>
            </button>
            <button type="button" class="ry-icon-btn" id="ry-hide-btn" title="Свернуть панель (видео и таймер продолжат идти)" aria-label="Свернуть панель">
              <svg><use href="#ry-minus"/></svg>
            </button>
          </div>
        </header>

        <div class="ryadom-scroll">
          <section class="ry-media" aria-label="Видео для совместной работы">
            <div class="ry-player-frame">
              <div id="ry-yt-player"></div>
              <div id="ry-video-placeholder" class="ry-video-placeholder">
                <span class="ry-loading-dot" aria-hidden="true"></span>
                <span>Открываем видео…</span>
              </div>
            </div>
            <div class="ry-media-bar">
              <a id="ry-source-link" class="ry-source-link" href="https://www.youtube.com/watch?v=${RYADOM_DEFAULTS.videoId}" target="_blank" rel="noopener noreferrer" title="Открыть ролик на YouTube">
                <span id="ry-source-label">Видео Study With Me</span> <small>/ YouTube</small>
              </a>
              <button type="button" class="ry-icon-btn ry-icon-sm" id="ry-sound-btn" title="Включить звук видео" aria-label="Включить звук видео" aria-pressed="false">
                <svg><use href="#ry-muted"/></svg>
              </button>
            </div>
            <div id="ry-video-error" class="ry-video-error" hidden>
              <p id="ry-video-error-text"></p>
              <button type="button" id="ry-retry-btn" class="ry-link-btn">Попробовать ещё раз</button>
            </div>
          </section>

          <section class="ry-focus-panel" aria-label="Текущая задача и таймер">
            <div class="ry-focus-head">
              <label class="ry-eyebrow" for="ry-task-input">Сейчас в фокусе</label>
              <button type="button" class="ry-link-btn" id="ry-pin-task-btn" title="Сохранить эту задачу в план на сегодня" hidden>+ в план</button>
            </div>
            <input id="ry-task-input" class="ry-task-input" type="text" maxlength="240" placeholder="Над чем поработаем?" autocomplete="off">

            <div class="ry-timer-header">
              <div class="ry-mode-switch" role="group" aria-label="Режим таймера">
                <button type="button" id="ry-work-btn" aria-pressed="true">Работа</button>
                <button type="button" id="ry-break-btn" aria-pressed="false">Перерыв</button>
              </div>
              <span id="ry-timer-status" class="ry-timer-status" role="status">Можно начать</span>
            </div>

            <div class="ry-timer-body">
              <div id="ry-clock" class="ry-clock" role="timer" aria-label="Осталось времени">25:00</div>
              <div id="ry-session-label" class="ry-session-label">время для<br>одного дела</div>
            </div>

            <div id="ry-progress" class="ry-progress" role="progressbar" aria-label="Прогресс сессии" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
              <div id="ry-progress-fill"></div>
            </div>

            <div class="ry-timer-actions">
              <button type="button" id="ry-start-btn" class="ry-primary-btn">
                <svg><use href="#ry-play"/></svg>
                <span>Начать работу</span>
              </button>
              <button type="button" id="ry-done-task-btn" class="ry-done-btn" title="Отметить текущую задачу выполненной" aria-label="Отметить задачу выполненной" hidden>
                <svg><use href="#ry-check"/></svg>
              </button>
              <button type="button" id="ry-reset-btn" class="ry-reset-btn" title="Сбросить таймер" aria-label="Сбросить таймер">
                <svg><use href="#ry-reset"/></svg>
              </button>
            </div>

            <p id="ry-personal-note" class="ry-personal-note"></p>
            <p id="ry-app-error" class="ry-app-error" role="alert" hidden></p>
          </section>

          <section class="ry-today-block" id="ry-today-block" aria-label="Цели и задачи на сегодня">
            <div class="ry-today-head">
              <span class="ry-eyebrow">Цели на сегодня</span>
              <span id="ry-today-counter" class="ry-today-counter">0 / 0</span>
            </div>
            <div id="ry-goals-strip" class="ry-goals-strip"></div>
            <div id="ry-tasks-list" class="ry-tasks-list"></div>
            <form id="ry-quick-add" class="ry-quick-add">
              <input id="ry-quick-input" name="title" type="text" maxlength="240" placeholder="Записать цель или шаг на сегодня…" autocomplete="off" required>
              <select id="ry-quick-kind" name="kind" aria-label="Что добавить">
                <option value="task">Шаг</option>
                <option value="goal">Цель</option>
              </select>
              <button type="submit" class="ry-add-btn" title="Добавить на сегодня" aria-label="Добавить на сегодня">
                <svg><use href="#ry-plus"/></svg>
              </button>
            </form>
          </section>
        </div>

        <footer class="ry-statusbar">
          <span id="ry-sync-status"><i aria-hidden="true"></i>Рядом · на диске</span>
          <span id="ry-session-count">Сессий: 0</span>
        </footer>
      </div>

      <button type="button" class="ryadom-fab" id="ry-reopen-btn" hidden title="Открыть «Рядом»">
        <span class="ryadom-mark" aria-hidden="true"><i></i><i></i></span>
        <span class="ry-fab-title">Рядом</span>
        <span class="ry-fab-clock" id="ry-fab-clock">25:00</span>
      </button>
    `;
  }

  function showError(err) {
    const el = q('#ry-app-error');
    if (!el) return;
    el.textContent = String(err?.message || err || 'Ошибка');
    el.hidden = false;
  }

  function clearError() {
    const el = q('#ry-app-error');
    if (el) el.hidden = true;
  }

  function showVideoError(message) {
    const ph = q('#ry-video-placeholder');
    const errBox = q('#ry-video-error');
    const errText = q('#ry-video-error-text');
    if (ph) ph.hidden = true;
    if (errText) errText.textContent = message;
    if (errBox) errBox.hidden = false;
  }

  function syncSound() {
    if (!ryadom) return;
    const muted = Boolean(ryadom.settings.muted);
    if (playerReady && player) {
      try {
        if (muted) player.mute();
        else player.unMute();
      } catch {}
    }
    const btn = q('#ry-sound-btn');
    if (!btn) return;
    btn.setAttribute('aria-pressed', String(!muted));
    btn.setAttribute('aria-label', muted ? 'Включить звук видео' : 'Выключить звук видео');
    btn.title = muted ? 'Включить звук видео' : 'Выключить звук видео';
    btn.querySelector('use')?.setAttribute('href', muted ? '#ry-muted' : '#ry-volume');
  }

  async function mountPlayer() {
    if (mounting) return;
    mounting = true;
    const errBox = q('#ry-video-error');
    const ph = q('#ry-video-placeholder');
    if (errBox) errBox.hidden = true;
    if (ph) ph.hidden = false;
    playerReady = false;
    try {
      await loadYouTubeApi();
      if (player) {
        try { player.destroy(); } catch {}
        player = null;
      }
      if (!q('#ry-yt-player')) {
        const el = document.createElement('div');
        el.id = 'ry-yt-player';
        q('.ry-player-frame')?.prepend(el);
      }
      loadedVideo = ryadom?.settings.videoId || RYADOM_DEFAULTS.videoId;
      player = new window.YT.Player('ry-yt-player', {
        host: 'https://www.youtube-nocookie.com',
        videoId: loadedVideo,
        playerVars: {
          origin: location.origin,
          playsinline: 1,
          rel: 0,
          fs: 0,
          controls: 1,
        },
        events: {
          onReady: () => {
            playerReady = true;
            if (q('#ry-video-placeholder')) q('#ry-video-placeholder').hidden = true;
            syncSound();
            if (ryadom && loadedVideo !== ryadom.settings.videoId) {
              loadedVideo = ryadom.settings.videoId;
              player.cueVideoById(loadedVideo);
            }
            if (ryadom?.timer.status === 'running') {
              try { player.playVideo(); } catch {}
            }
          },
          onStateChange: () => {
            if (q('#ry-video-placeholder')) q('#ry-video-placeholder').hidden = true;
          },
          onError: (event) => {
            showVideoError(
              event.data === 153
                ? 'YouTube не разрешил воспроизведение в этом окне. Можно открыть ролик в новой вкладке или выбрать другое видео.'
                : `Видео сейчас недоступно (YouTube ${event.data}). Задача и таймер продолжают работать.`
            );
          },
        },
      });
    } catch (err) {
      showVideoError(err?.message || 'Видео сейчас недоступно.');
    } finally {
      mounting = false;
    }
  }

  function updatePinButtonVisibility() {
    const input = q('#ry-task-input');
    const pinBtn = q('#ry-pin-task-btn');
    if (!input || !pinBtn || !ryadom) return;
    const text = input.value.trim();
    const alreadyInToday = Boolean(
      ryadom.settings.taskId &&
        trackerView?.todayTasks?.some((t) => t.id === ryadom.settings.taskId)
    );
    pinBtn.hidden = !text || alreadyInToday;
  }

  function renderTodayGoalsAndTasks() {
    const goalsEl = q('#ry-goals-strip');
    const tasksEl = q('#ry-tasks-list');
    const counterEl = q('#ry-today-counter');
    if (!goalsEl || !tasksEl || !counterEl) return;

    const activeGoals = (trackerView?.goals || []).filter((g) => g.status === 'active');
    const tasks = trackerView?.todayTasks || [];
    const doneCount = tasks.filter((t) => t.status === 'done').length;
    counterEl.textContent = `${doneCount} / ${tasks.length}`;

    if (activeGoals.length) {
      goalsEl.innerHTML = activeGoals
        .map(
          (g) => `<div class="ry-goal-chip" title="${esc(g.target || g.title)}">
            <span class="ry-goal-dot" aria-hidden="true"></span>
            <span class="ry-goal-name">${esc(g.title)}</span>
            <span class="ry-goal-day">${g.activeDays === 0 ? 'Старт' : `${g.activeDays}-й д.`}</span>
          </div>`
        )
        .join('');
    } else {
      goalsEl.innerHTML = '<div class="ry-empty-note">Активных целей пока нет — добавь ниже.</div>';
    }

    if (tasks.length) {
      const currentTaskId = ryadom?.settings?.taskId || null;
      tasksEl.innerHTML = tasks
        .map((t) => {
          const isDone = t.status === 'done';
          const isFocused = Boolean(currentTaskId && currentTaskId === t.id);
          return `<div class="ry-task-item${isDone ? ' done' : ''}${isFocused ? ' focused' : ''}">
            <button type="button" class="ry-task-check" data-ry-action="toggle-task" data-id="${esc(t.id)}" aria-label="${isDone ? 'Вернуть в работу' : 'Отметить выполненной'}">
              ${isDone ? '<svg><use href="#ry-check"/></svg>' : ''}
            </button>
            <button type="button" class="ry-task-pick" data-ry-action="pick-task" data-id="${esc(t.id)}" title="Поставить в фокус">
              <span class="ry-task-text">${esc(t.title)}</span>
              ${t.minutes ? `<span class="ry-task-min">${t.minutes}м</span>` : ''}
            </button>
          </div>`;
        })
        .join('');
    } else {
      tasksEl.innerHTML = '<div class="ry-empty-note">Задач на сегодня нет — напиши первый шаг ниже.</div>';
    }

    updateDoneTaskButton();
    updatePinButtonVisibility();
  }

  function updateDoneTaskButton() {
    const doneBtn = q('#ry-done-task-btn');
    if (!doneBtn || !ryadom) return;
    const linked = ryadom.settings.taskId
      ? trackerView?.todayTasks?.find((t) => t.id === ryadom.settings.taskId && t.status === 'open')
      : null;
    doneBtn.hidden = !linked;
  }

  function renderClock() {
    if (!ryadom) return;
    const timer = ryadom.timer;
    const left = remainingMs(timer);
    const clockText = formatTimerClock(left);
    const clockEl = q('#ry-clock');
    if (clockEl && clockEl.textContent !== clockText) {
      clockEl.textContent = clockText;
    }
    const fabClockEl = q('#ry-fab-clock');
    if (fabClockEl && fabClockEl.textContent !== clockText) {
      fabClockEl.textContent = clockText;
    }
    const sidebarClockEl = document.querySelector('#sidebar-ryadom-clock');
    if (sidebarClockEl) {
      sidebarClockEl.textContent = timer.status === 'running' || timer.status === 'paused' ? clockText : '';
    }
    const progress = timer.durationMs > 0 ? Math.round((1 - left / timer.durationMs) * 100) : 0;
    const progEl = q('#ry-progress');
    const fillEl = q('#ry-progress-fill');
    if (progEl) progEl.setAttribute('aria-valuenow', String(progress));
    if (fillEl) fillEl.style.width = `${progress}%`;

    if (timer.status === 'running' && left <= 0 && !settling) {
      settling = true;
      void api
        .getRyadom()
        .then((res) => applyRyadomState(res.ryadom))
        .catch(() => {})
        .finally(() => {
          settling = false;
        });
    }
  }

  function applyRyadomState(next) {
    if (!next) return;
    const oldSettings = ryadom?.settings;
    const oldVideo = oldSettings?.videoId;
    ryadom = next;
    const { settings, timer } = ryadom;

    const card = q('.ryadom-card');
    if (card) {
      card.dataset.ryadomTheme = settings.theme;
      card.dataset.compact = String(Boolean(settings.compact));
      card.classList.toggle('is-hidden', !settings.open);
      card.setAttribute('aria-hidden', String(!settings.open));
    }
    const fab = q('#ry-reopen-btn');
    if (fab) {
      fab.hidden = Boolean(settings.open);
      fab.classList.toggle('is-running', timer.status === 'running');
    }
    document.body.classList.toggle('ryadom-open', Boolean(settings.open));

    const input = q('#ry-task-input');
    if (input && document.activeElement !== input) {
      input.value = settings.task || '';
    }
    const noteEl = q('#ry-personal-note');
    if (noteEl) noteEl.textContent = settings.note || '';

    const compactBtn = q('#ry-compact-btn');
    if (compactBtn) {
      compactBtn.setAttribute('aria-pressed', String(Boolean(settings.compact)));
      compactBtn.title = settings.compact ? 'Развернуть виджет' : 'Компактный вид';
    }

    q('#ry-work-btn')?.setAttribute('aria-pressed', String(timer.mode === 'work'));
    q('#ry-break-btn')?.setAttribute('aria-pressed', String(timer.mode === 'break'));

    const statusMap = {
      idle: 'Можно начать',
      running: 'Ты на месте',
      paused: 'На паузе',
      complete: timer.mode === 'work' ? 'Готово. Передохни.' : 'Можно вернуться',
    };
    const statusEl = q('#ry-timer-status');
    if (statusEl) statusEl.textContent = statusMap[timer.status] || 'Можно начать';

    const labelEl = q('#ry-session-label');
    if (labelEl) {
      labelEl.innerHTML = timer.mode === 'work' ? 'время для<br>одного дела' : 'время<br>выдохнуть';
    }

    const btnLabel =
      timer.status === 'running'
        ? 'Пауза'
        : timer.status === 'paused'
          ? 'Продолжить'
          : timer.status === 'complete'
            ? 'Ещё одна сессия'
            : timer.mode === 'work'
              ? 'Начать работу'
              : 'Начать перерыв';
    const startBtn = q('#ry-start-btn');
    if (startBtn) {
      const span = startBtn.querySelector('span');
      if (span) span.textContent = btnLabel;
      startBtn.querySelector('use')?.setAttribute('href', timer.status === 'running' ? '#ry-pause' : '#ry-play');
    }

    const syncEl = q('#ry-sync-status');
    if (syncEl) {
      syncEl.classList.toggle('is-active', timer.status === 'running');
      syncEl.lastChild.textContent = timer.status === 'running' ? 'Фокус идёт' : 'Рядом · на диске';
    }

    const countEl = q('#ry-session-count');
    if (countEl) countEl.textContent = `Сессий: ${timer.completedWork}`;

    const srcLink = q('#ry-source-link');
    const srcLabel = q('#ry-source-label');
    if (srcLink) srcLink.href = `https://www.youtube.com/watch?v=${settings.videoId}`;
    if (srcLabel) {
      srcLabel.textContent = settings.videoId === RYADOM_DEFAULTS.videoId ? 'Видео Study With Me' : 'Твоё видео';
    }

    if (timer.status === 'complete' && prevTimerStatus === 'running') {
      if (playerReady && player) {
        try { player.pauseVideo(); } catch {}
      }
      showToast?.(timer.mode === 'work' ? 'Сессия в «Рядом» завершена. Передохни.' : 'Перерыв завершён — можно вернуться.');
    }
    prevTimerStatus = timer.status;

    renderClock();
    renderTodayGoalsAndTasks();

    if (oldVideo && oldVideo !== settings.videoId && playerReady && player) {
      loadedVideo = settings.videoId;
      try { player.cueVideoById(settings.videoId); } catch {}
      const errBox = q('#ry-video-error');
      if (errBox) errBox.hidden = true;
    }

    if (!oldSettings || oldSettings.muted !== settings.muted) {
      syncSound();
    }

    onStateChange?.(ryadom);
  }

  async function saveTaskFromInput() {
    const input = q('#ry-task-input');
    if (!input || !ryadom) return;
    const text = input.value.trim();
    if (text === (ryadom.settings.task || '')) return;
    const match = trackerView?.todayTasks?.find((t) => t.title.trim() === text);
    try {
      clearError();
      const res = await api.saveRyadomSettings({
        task: text,
        taskId: match ? match.id : null,
      });
      applyRyadomState(res.ryadom);
    } catch (err) {
      showError(err);
    }
  }

  function openSettingsModal() {
    if (!ryadom || !settingsDialogEl) return;
    const s = ryadom.settings;
    const currentInputVal = q('#ry-task-input')?.value ?? s.task;
    settingsDialogEl.innerHTML = `
      <form id="ry-settings-form" class="modal-form">
        <div class="modal-head">
          <div>
            <div class="eyebrow">Твоё пространство</div>
            <h2>Настроить «Рядом»</h2>
          </div>
          <button type="button" class="icon-btn" data-ry-close-settings aria-label="Закрыть настройки">
            <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>
          </button>
        </div>
        <div class="modal-body">
          <label class="field">
            <span>Текущая задача</span>
            <input class="input" name="task" maxlength="240" value="${esc(currentInputVal)}" placeholder="Например, закончить один компонент" autocomplete="off">
          </label>
          <label class="field">
            <span>Фраза для себя</span>
            <textarea class="textarea" name="note" maxlength="240" rows="2" placeholder="Что поможет тебе вернуться к делу?">${esc(s.note)}</textarea>
          </label>
          <label class="field">
            <span>Видео YouTube</span>
            <input class="input" name="videoId" type="text" required autocomplete="off" spellcheck="false" value="${esc(`https://www.youtube.com/watch?v=${s.videoId}`)}">
            <small class="ry-field-hint">Можно поставить любое видео study with me (ссылку или 11-символьный ID).</small>
          </label>
          <div class="field-row">
            <label class="field">
              <span>Работа, мин</span>
              <input class="input" name="workMinutes" type="number" min="1" max="120" required value="${s.workMinutes}">
            </label>
            <label class="field">
              <span>Перерыв, мин</span>
              <input class="input" name="breakMinutes" type="number" min="1" max="60" required value="${s.breakMinutes}">
            </label>
          </div>
          <fieldset class="ry-theme-field">
            <legend>Оформление панели «Рядом»</legend>
            <div class="ry-theme-options">
              <label>
                <input type="radio" name="theme" value="charcoal"${s.theme === 'charcoal' ? ' checked' : ''}>
                <span class="ry-theme-preview ry-charcoal-preview"><i></i><b></b></span>
                <span>Уголь</span>
              </label>
              <label>
                <input type="radio" name="theme" value="paper"${s.theme === 'paper' ? ' checked' : ''}>
                <span class="ry-theme-preview ry-paper-preview"><i></i><b></b></span>
                <span>Бумага</span>
              </label>
            </div>
          </fieldset>
          <p id="ry-settings-error" class="ry-app-error" role="alert" hidden></p>
        </div>
        <div class="modal-foot">
          <button type="button" class="btn-ghost" data-ry-close-settings>Отмена</button>
          <button type="submit" class="btn">Сохранить</button>
        </div>
      </form>
    `;
    if (!settingsDialogEl.open) settingsDialogEl.showModal();
  }

  function bindEvents() {
    dockEl.addEventListener('click', async (event) => {
      const btn = event.target.closest('button');
      if (!btn) return;
      clearError();

      try {
        if (btn.id === 'ry-compact-btn') {
          const res = await api.saveRyadomSettings({ compact: !ryadom.settings.compact });
          applyRyadomState(res.ryadom);
          return;
        }
        if (btn.id === 'ry-hide-btn') {
          const res = await api.saveRyadomSettings({ open: false });
          applyRyadomState(res.ryadom);
          return;
        }
        if (btn.id === 'ry-reopen-btn') {
          const res = await api.saveRyadomSettings({ open: true });
          applyRyadomState(res.ryadom);
          return;
        }
        if (btn.id === 'ry-settings-btn') {
          openSettingsModal();
          return;
        }
        if (btn.id === 'ry-sound-btn') {
          const res = await api.saveRyadomSettings({ muted: !ryadom.settings.muted });
          applyRyadomState(res.ryadom);
          return;
        }
        if (btn.id === 'ry-retry-btn') {
          await mountPlayer();
          return;
        }
        if (btn.id === 'ry-start-btn') {
          await saveTaskFromInput();
          const res = await api.ryadomTimerAction({ action: 'toggle' });
          applyRyadomState(res.ryadom);
          if (playerReady && player && res.ryadom.timer.status === 'running') {
            try { player.playVideo(); } catch {}
          }
          return;
        }
        if (btn.id === 'ry-reset-btn') {
          const res = await api.ryadomTimerAction({ action: 'reset' });
          applyRyadomState(res.ryadom);
          return;
        }
        if (btn.id === 'ry-work-btn') {
          const res = await api.ryadomTimerAction({ action: 'work' });
          applyRyadomState(res.ryadom);
          return;
        }
        if (btn.id === 'ry-break-btn') {
          const res = await api.ryadomTimerAction({ action: 'break' });
          applyRyadomState(res.ryadom);
          return;
        }
        if (btn.id === 'ry-pin-task-btn') {
          const title = q('#ry-task-input')?.value.trim();
          if (!title) return;
          const activeGoal = (trackerView?.goals || []).find((g) => g.status === 'active');
          const taskRes = await api.addTask({
            title,
            goalId: activeGoal?.id || null,
            plannedDay: 'today',
            minutes: ryadom.settings.workMinutes || 25,
          });
          onTrackerChanged?.(taskRes);
          const ryRes = await api.saveRyadomSettings({
            task: taskRes.task.title,
            taskId: taskRes.task.id,
          });
          applyRyadomState(ryRes.ryadom);
          showToast?.('Задача добавлена в план на сегодня');
          return;
        }
        if (btn.id === 'ry-done-task-btn') {
          const taskId = ryadom?.settings?.taskId;
          if (!taskId) return;
          const elapsedMs = Math.max(0, ryadom.timer.durationMs - remainingMs(ryadom.timer));
          const elapsedMin = elapsedMs >= 60000 ? Math.round(elapsedMs / 60000) : null;
          const patch = elapsedMin ? { status: 'done', minutes: elapsedMin } : { status: 'done' };
          const taskRes = await api.updateTask(taskId, patch);
          onTrackerChanged?.(taskRes);
          if (ryadom.timer.status === 'running') {
            const ryRes = await api.ryadomTimerAction({ action: 'pause' });
            applyRyadomState(ryRes.ryadom);
          }
          showToast?.(elapsedMin ? `Готово (${elapsedMin} мин записано)` : 'Задача отмечена выполненной');
          return;
        }

        const ryAction = btn.dataset.ryAction;
        if (ryAction === 'toggle-task') {
          const id = btn.dataset.id;
          const task = trackerView?.todayTasks?.find((t) => t.id === id);
          if (!task) return;
          const res = await api.updateTask(id, { status: task.status === 'done' ? 'open' : 'done' });
          onTrackerChanged?.(res);
          return;
        }
        if (ryAction === 'pick-task') {
          const id = btn.dataset.id;
          const task = trackerView?.todayTasks?.find((t) => t.id === id);
          if (!task) return;
          const patch = { task: task.title, taskId: task.id };
          if (task.minutes && task.minutes >= 1 && task.minutes <= 120 && ryadom.timer.status === 'idle') {
            patch.workMinutes = task.minutes;
          }
          const res = await api.saveRyadomSettings(patch);
          applyRyadomState(res.ryadom);
          return;
        }
      } catch (err) {
        showError(err);
      }
    });

    dockEl.addEventListener('input', (event) => {
      if (event.target?.id === 'ry-task-input') {
        updatePinButtonVisibility();
      }
    });

    dockEl.addEventListener('blur', (event) => {
      if (event.target?.id === 'ry-task-input') {
        void saveTaskFromInput();
      }
    }, true);

    dockEl.addEventListener('keydown', (event) => {
      if (event.target?.id === 'ry-task-input' && event.key === 'Enter') {
        event.preventDefault();
        event.target.blur();
      }
    });

    dockEl.addEventListener('submit', async (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || form.id !== 'ry-quick-add') return;
      event.preventDefault();
      clearError();
      const input = q('#ry-quick-input');
      const kindSelect = q('#ry-quick-kind');
      const title = String(input?.value || '').trim();
      const kind = kindSelect?.value || 'task';
      if (!title) return;

      try {
        if (kind === 'goal') {
          const res = await api.addGoal({ title, target: '' });
          onTrackerChanged?.(res);
          showToast?.(`Цель добавлена: ${title}`);
        } else {
          const activeGoal = (trackerView?.goals || []).find((g) => g.status === 'active');
          const res = await api.addTask({
            title,
            goalId: activeGoal?.id || null,
            plannedDay: 'today',
            minutes: ryadom?.settings?.workMinutes || 25,
          });
          onTrackerChanged?.(res);
          const ryRes = await api.saveRyadomSettings({
            task: res.task.title,
            taskId: res.task.id,
          });
          applyRyadomState(ryRes.ryadom);
          showToast?.('Добавлено на сегодня и поставлено в фокус');
        }
        if (input) input.value = '';
      } catch (err) {
        showError(err);
      }
    });

    settingsDialogEl?.addEventListener('click', (event) => {
      if (event.target.closest('[data-ry-close-settings]')) {
        settingsDialogEl.close();
      }
    });

    settingsDialogEl?.addEventListener('submit', async (event) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement) || form.id !== 'ry-settings-form') return;
      event.preventDefault();
      const errEl = settingsDialogEl.querySelector('#ry-settings-error');
      const submitBtn = form.querySelector('[type="submit"]');
      try {
        if (errEl) errEl.hidden = true;
        const patch = Object.fromEntries(new FormData(form));
        const vid = parseVideoId(patch.videoId);
        if (!vid) {
          form.elements.videoId.focus();
          throw new Error('Вставь обычную ссылку на ролик YouTube.');
        }
        patch.videoId = vid;
        const cleaned = cleanRyadomSettings(patch, ryadom.settings);
        if (submitBtn) submitBtn.disabled = true;
        const res = await api.saveRyadomSettings(cleaned);
        applyRyadomState(res.ryadom);
        settingsDialogEl.close();
        showToast?.('Настройки «Рядом» сохранены');
      } catch (err) {
        if (errEl) {
          errEl.textContent = err?.message || 'Ошибка сохранения';
          errEl.hidden = false;
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  async function init(initialView) {
    trackerView = initialView || null;
    if (!mounted) {
      buildSkeleton();
      bindEvents();
      setInterval(renderClock, 250);
      mounted = true;
    }
    try {
      const res = await api.getRyadom();
      applyRyadomState(res.ryadom);
      if (!ryadom.settings.task && trackerView?.todayTasks?.length) {
        const firstOpen = trackerView.todayTasks.find((t) => t.status === 'open');
        if (firstOpen) {
          const seeded = await api.saveRyadomSettings({
            task: firstOpen.title,
            taskId: firstOpen.id,
          });
          applyRyadomState(seeded.ryadom);
        }
      }
    } catch (err) {
      showError(err);
    }
    void mountPlayer();
  }

  function setTrackerView(view) {
    trackerView = view;
    if (mounted) renderTodayGoalsAndTasks();
  }

  async function startForTask({ task, taskId = null, minutes = null }) {
    try {
      clearError();
      const res = await api.ryadomTimerAction({
        action: 'start-task',
        task: task || 'Фокус-блок',
        taskId,
        minutes,
      });
      applyRyadomState(res.ryadom);
      if (playerReady && player) {
        try { player.playVideo(); } catch {}
      }
    } catch (err) {
      showError(err);
    }
  }

  async function toggleOpen() {
    if (!ryadom) return;
    try {
      const res = await api.saveRyadomSettings({ open: !ryadom.settings.open });
      applyRyadomState(res.ryadom);
    } catch (err) {
      showError(err);
    }
  }

  function getState() {
    return ryadom;
  }

  return {
    init,
    setTrackerView,
    startForTask,
    toggleOpen,
    getState,
  };
}
