/* Crisp 16x16 pixel-craft SVG icons (shape-rendering="crispEdges") */
const ICONS = {
  today:
    '<path d="M5 1h6v2H5zM3 3h2v2H3zM11 3h2v2h-2zM1 5h2v6H1zM13 5h2v6h-2zM3 11h2v2H3zM11 11h2v2h-2zM5 13h6v2H5zM7 4h2v5H7zM9 8h3v2H9z"/>',
  goals:
    '<path d="M5 1h6v2H5zM3 3h2v2H3zM11 3h2v2h-2zM1 5h2v6H1zM13 5h2v6h-2zM3 11h2v2H3zM11 11h2v2h-2zM5 13h6v2H5zM6 5h4v1H6zM5 6h1v4H5zM10 6h1v4h-1zM6 10h4v1H6zM7 7h2v2H7z"/>',
  history:
    '<path d="M2 1h12v14H2V1zm2 2v10h8V3H4zm1 2h6v2H5V5zm0 3h6v1H5V8zm0 2h4v1H5v-1z"/>',
  plus:
    '<path d="M7 2h2v12H7zM2 7h12v2H2z"/>',
  check:
    '<path d="M13 3h2v2h-2zM11 5h2v2h-2zM9 7h2v2H9zM7 9h2v2H7zM5 11h2v2H5zM3 9h2v2H3zM1 7h2v2H1z"/>',
  play:
    '<path d="M4 2h2v12H4zM6 4h2v8H6zM8 5h2v6H8zM10 6h2v4h-2zM12 7h1v2h-1z"/>',
  pause:
    '<path d="M3 2h3v12H3zM10 2h3v12h-3z"/>',
  trash:
    '<path d="M5 1h6v2H5zM2 3h12v2H2zM3 5h2v10H3zM11 5h2v10h-2zM5 13h6v2H5zM6 6h1v6H6zM9 6h1v6H9z"/>',
  edit:
    '<path d="M11 1h2v2h-2zM9 3h2v2H9zM11 3h2v2h-2zM7 5h2v2H7zM9 5h2v2H9zM5 7h2v2H5zM7 7h2v2H7zM3 9h2v2H3zM5 9h2v2H5zM2 11h4v3H2zM2 14h12v1H2z"/>',
  arrowRight:
    '<path d="M2 7h10v2H2zM8 3h2v2H8zM10 5h2v2h-2zM12 7h2v2h-2zM10 9h2v2h-2zM8 11h2v2H8z"/>',
  close:
    '<path d="M3 3h2v2H3zM5 5h2v2H5zM7 7h2v2H7zM9 9h2v2H9zM11 11h2v2h-2zM11 3h2v2h-2zM9 5h2v2H9zM5 9h2v2H5zM3 11h2v2H3z"/>',
  refresh:
    '<path d="M5 2h6v2H5zM3 4h2v2H3zM11 4h2v2h-2zM2 6h2v4H2zM12 6h2v4h-2zM10 5h4v2h-4zM12 3h2v3h-2zM3 10h2v2H3zM5 12h6v2H5zM11 10h2v2h-2z"/>',
  mic:
    '<path d="M6 1h4v8H6zM3 6h2v4H3zM11 6h2v4h-2zM5 10h6v2H5zM7 12h2v2H7zM4 14h8v1H4z"/>',
  stop:
    '<path d="M3 3h10v10H3z"/>',
  sliders:
    '<path d="M1 4h4v2H1zM7 4h8v2H7zM5 2h2v6H5zM1 10h8v2H1zM11 10h4v2h-4zM9 8h2v6H9z"/>',
  lock:
    '<path d="M5 1h6v2H5zM4 3h2v4H4zM10 3h2v4h-2zM2 7h12v8H2V7zm5 2v4h2V9H7z" fill-rule="evenodd"/>',
  chevronDown:
    '<path d="M3 5h2v2H3zM5 7h2v2H5zM7 9h2v2H7zM9 7h2v2H9zM11 5h2v2h-2z"/>',
  chevronRight:
    '<path d="M5 3h2v2H5zM7 5h2v2H7zM9 7h2v2H9zM7 9h2v2H7zM5 11h2v2H5z"/>',
};

export const icon = (name, { small = false } = {}) =>
  `<svg class="px-icon${small ? ' px-icon-sm' : ''}" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true">${ICONS[name] || ''}</svg>`;

export function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatDay(day) {
  if (!day) return '';
  const d = new Date(`${day}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return day;
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'long',
    weekday: 'short',
  }).format(d);
}

export function formatShortDay(day) {
  if (!day) return '';
  const d = new Date(`${day}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return day;
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
  }).format(d);
}

export function formatMonthShort(day) {
  const d = new Date(`${day}T12:00:00Z`);
  if (!Number.isFinite(d.getTime())) return '';
  return new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', month: 'short' }).format(d);
}

export function formatDayCount(n) {
  if (n === 0) return 'Старт';
  return `${n}-й день`;
}

export function formatDaysTotal(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} день`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} дня`;
  return `${n} дней`;
}

export function formatClock(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function formatDuration(minutes) {
  const total = Math.round(Number(minutes) || 0);
  if (total <= 0) return '—';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `~${m} мин`;
  if (m === 0) return `~${h} ч`;
  return `~${h} ч ${m} мин`;
}

export function formatExactDuration(minutes) {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (total === 0) return '0 мин';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m} мин`;
  if (m === 0) return `${h} ч`;
  return `${h} ч ${m} мин`;
}

export function resolveDayMinutes(day, view, report) {
  const rec = view?.dayActiveMinutes?.[day];
  if (rec && rec.total > 0) return rec;
  if (report?.activeMinutes > 0) {
    return { total: report.activeMinutes, chatMinutes: report.activeMinutes, taskMinutes: 0, entryMinutes: 0 };
  }
  return null;
}

export const KIND_LABELS = {
  result: 'Результат',
  summary: 'Итог дня',
  note: 'Заметка / ИИ',
  decision: 'Решение',
};

export const STATUS_LABELS = {
  active: 'В работе',
  paused: 'На паузе',
  completed: 'Завершена',
};

function kindPillClass(kind) {
  if (kind === 'summary') return 'pill-teal';
  if (kind === 'decision') return 'pill-ochre';
  if (kind === 'note') return 'pill-rust';
  return '';
}

function scoreTone(score) {
  if (score >= 8) return 'score-high';
  if (score >= 5) return 'score-mid';
  return 'score-low';
}

export function resolveDayRating(day, view, report) {
  const explicit = view?.dayRatings?.[day];
  if (explicit && Number.isInteger(explicit.score)) {
    return {
      score: explicit.score,
      reason: explicit.reason || '',
      label: explicit.source === 'user' ? 'Твоя оценка дня' : 'Оценка дня от ИИ',
      estimated: false,
    };
  }
  if (report && Number.isInteger(report.dayScore)) {
    return {
      score: report.dayScore,
      reason: report.dayScoreReason || '',
      label: report.dayScoreEstimated ? 'Оценка дня от ИИ (авто)' : 'Оценка дня от ИИ',
      estimated: Boolean(report.dayScoreEstimated),
    };
  }
  return null;
}

function renderScoreBadge(rating) {
  if (!rating) return '';
  return `<span class="score-badge ${scoreTone(rating.score)}" title="${esc(rating.reason || rating.label)}">${rating.score} / 10</span>`;
}

function renderRhythmStrip(days, today) {
  return `<div class="rhythm-strip" title="Активность за последние 14 дней">${days
    .map((d) => {
      const lv = d.count >= 2 ? 'lv2' : d.count === 1 ? 'lv1' : '';
      const isToday = d.day === today ? ' today' : '';
      return `<span class="rhythm-cell ${lv}${isToday}" title="${esc(formatShortDay(d.day))}: ${d.count}"></span>`;
    })
    .join('')}</div>`;
}

function renderTaskRow(task, { showMoveToday = false, showPostpone = true } = {}) {
  const done = task.status === 'done';
  return `<div class="task-row${done ? ' done' : ''}" data-task-id="${esc(task.id)}">
    <button type="button" class="task-check" data-action="toggle-task" data-id="${esc(task.id)}" aria-label="${done ? 'Вернуть в работу' : 'Отметить выполненной'}">
      ${done ? icon('check', { small: true }) : ''}
    </button>
    <div class="task-body">
      <div class="task-title">${esc(task.title)}</div>
      <div class="task-meta">
        ${task.goalTitle ? `<span class="pill">${esc(task.goalTitle)}</span>` : ''}
        ${task.minutes ? `<span>${task.minutes} мин</span>` : ''}
        ${task.overdue ? `<span class="pill pill-rust">с ${esc(formatShortDay(task.plannedDay))}</span>` : ''}
        ${!task.plannedDay && !done ? '<span>без даты</span>' : ''}
      </div>
    </div>
    <div class="task-actions">
      ${!done ? `<button type="button" class="btn-ghost btn-sm task-focus-btn" title="Открыть в «Рядом» и запустить фокус-таймер" data-action="start-timer" data-id="${esc(task.id)}">${icon('play', { small: true })}<span>Фокус</span></button>` : ''}
      ${!done && showMoveToday ? `<button type="button" class="btn-subtle" data-action="task-to-today" data-id="${esc(task.id)}">На сегодня</button>` : ''}
      ${!done && showPostpone ? `<button type="button" class="btn-subtle" title="Перенести на завтра" data-action="postpone-task" data-id="${esc(task.id)}">Завтра</button>` : ''}
      <button type="button" class="icon-btn danger" title="Удалить задачу" aria-label="Удалить задачу" data-action="delete-task" data-id="${esc(task.id)}">${icon('trash', { small: true })}</button>
    </div>
  </div>`;
}

export function renderEntryCard(entry, { showDate = false } = {}) {
  const isSummary = entry.kind === 'summary';
  return `<article class="entry-card${isSummary ? ' summary' : ''}">
    <div class="entry-head">
      <div>
        <div class="entry-badges">
          <span class="pill ${kindPillClass(entry.kind)}">${esc(KIND_LABELS[entry.kind] || entry.kind)}</span>
          ${entry.score ? `<span class="score-badge ${scoreTone(entry.score)}">${entry.score} / 10</span>` : ''}
          ${entry.minutes ? `<span class="time-pill">${esc(formatDuration(entry.minutes))}</span>` : ''}
          ${entry.source === 'ai' ? '<span class="pill pill-teal">Записано ИИ</span>' : ''}
          ${entry.goalTitle ? `<span class="pill">${esc(entry.goalTitle)}</span>` : ''}
          ${showDate ? `<span class="pill">${esc(formatShortDay(entry.day))}</span>` : ''}
        </div>
        <h3 class="entry-title">${esc(entry.title)}</h3>
      </div>
      <div class="task-actions">
        <button type="button" class="icon-btn" title="Изменить" aria-label="Изменить" data-action="open-entry-modal" data-id="${esc(entry.id)}">${icon('edit', { small: true })}</button>
        <button type="button" class="icon-btn danger" title="Удалить" aria-label="Удалить" data-action="delete-entry" data-id="${esc(entry.id)}">${icon('trash', { small: true })}</button>
      </div>
    </div>
    ${entry.body ? `<p class="entry-body">${esc(entry.body)}</p>` : ''}
    ${entry.decisions?.length ? `<ul class="entry-decisions">${entry.decisions.map((d) => `<li><strong>Решение:</strong> ${esc(d)}</li>`).join('')}</ul>` : ''}
    ${entry.nextStep ? `<div class="entry-next"><span>Дальше</span>${esc(entry.nextStep)}</div>` : ''}
  </article>`;
}

function diaryOutcomeItems(report) {
  const outcomes = Array.isArray(report?.outcomes) ? report.outcomes : [];
  if (outcomes.length) {
    return outcomes.map((o) => o.text || o.title || '').filter(Boolean);
  }
  const results = Array.isArray(report?.results) ? report.results : [];
  return results.map((r) => r.title || '').filter(Boolean);
}

export function renderActivityDiaryCard(report, { day, view, ui, syncing = false, scope = 'history' } = {}) {
  if (!report) {
    return `<article class="diary-card">
      <div class="entry-head">
        <div>
          <div class="entry-badges">
            <span class="pill pill-teal">Автоитог из чатов ИИ</span>
            ${syncing ? '<span class="pill pill-ochre">Считываю чаты…</span>' : ''}
          </div>
          <h3 class="entry-title">Итог за ${esc(formatShortDay(day))} ещё не собран</h3>
        </div>
        <button type="button" class="btn-ghost btn-sm" data-action="sync-diary" data-day="${esc(day)}"${syncing ? ' disabled' : ''}>
          ${icon('refresh', { small: true })} ${syncing ? 'Обновляю…' : 'Считать чаты'}
        </button>
      </div>
      <p class="diary-summary" style="color:var(--muted)">Нажми «Считать чаты» или напиши нейронке «добавь историю за сегодня» — она соберёт темы, результаты, следующие шаги и поставит оценку дня 1–10.</p>
    </article>`;
  }

  const items = diaryOutcomeItems(report);
  const topics = Array.isArray(report.topics) ? report.topics : [];
  const nextSteps = Array.isArray(report.nextSteps) ? report.nextSteps : [];
  const sessions = Array.isArray(report.activeSessions) ? report.activeSessions : [];
  const rating = resolveDayRating(report.date, view, report);
  const dayTime = resolveDayMinutes(report.date, view, report);
  const statusLabel = syncing
    ? 'Обновляется…'
    : report.status === 'final' && report.complete !== false
      ? 'Собран'
      : 'Частично';
  const statusClass = syncing ? 'pill-ochre' : report.status === 'final' && report.complete !== false ? 'pill-teal' : '';

  const isOpen = (sec) => ui.openBlocks.has(`${scope}:${report.date}:${sec}`);

  return `<article class="diary-card">
    <div class="entry-head">
      <div>
        <div class="entry-badges">
          <span class="pill pill-teal">Из чатов ИИ</span>
          <span class="pill ${statusClass}">${esc(statusLabel)}</span>
          ${dayTime ? `<span class="time-pill" title="Оценка по рабочим сессиям (пауза > 20 мин делит сессии)">${esc(formatDuration(dayTime.total))}</span>` : ''}
          ${topics.length ? `<span class="pill">Тем: ${topics.length}</span>` : ''}
          ${items.length ? `<span class="pill">Результатов: ${items.length}</span>` : ''}
        </div>
        <h3 class="entry-title">Итог диалогов за ${esc(formatShortDay(report.date))}</h3>
      </div>
      <button type="button" class="btn-ghost btn-sm" data-action="sync-diary" data-day="${esc(report.date)}"${syncing ? ' disabled' : ''}>
        ${icon('refresh', { small: true })} ${syncing ? 'Обновляю…' : 'Обновить'}
      </button>
    </div>

    ${rating ? `<div class="score-box">
      <div class="score-box-num ${scoreTone(rating.score)}">${rating.score} / 10</div>
      <div class="score-box-text">
        <strong>${esc(rating.label)}</strong>
        <span>${esc(rating.reason || 'Оценка сформирована по итогам дня.')}</span>
      </div>
    </div>` : ''}

    ${report.summary ? `<p class="diary-summary">${esc(report.summary)}</p>` : ''}

    <div class="diary-sections">
      ${items.length ? `<details class="diary-section" data-block-key="${esc(`${scope}:${report.date}:results`)}"${isOpen('results') ? ' open' : ''}>
        <summary>Основные результаты (${items.length})</summary>
        <div class="diary-section-content">
          <ul class="diary-bullets">${items.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
        </div>
      </details>` : ''}

      ${topics.length ? `<details class="diary-section" data-block-key="${esc(`${scope}:${report.date}:topics`)}"${isOpen('topics') ? ' open' : ''}>
        <summary>Темы дня (${topics.length})</summary>
        <div class="diary-section-content">
          <div class="diary-topics">${topics.map((t) => `<div class="diary-topic"><strong>${esc(t.title)}</strong><span>${esc(t.summary || '')}</span></div>`).join('')}</div>
        </div>
      </details>` : ''}

      ${nextSteps.length ? `<details class="diary-section" data-block-key="${esc(`${scope}:${report.date}:next`)}"${isOpen('next') ? ' open' : ''}>
        <summary>Следующие шаги (${nextSteps.length})</summary>
        <div class="diary-section-content">
          <ul class="diary-bullets">${nextSteps.map((n) => `<li>${esc(n.text || n)}</li>`).join('')}</ul>
        </div>
      </details>` : ''}

      ${sessions.length ? `<details class="diary-section" data-block-key="${esc(`${scope}:${report.date}:sessions`)}"${isOpen('sessions') ? ' open' : ''}>
        <summary>Активное время: ${esc(formatDuration(dayTime?.total || report.activeMinutes))} · сессий: ${sessions.length}</summary>
        <div class="diary-section-content">
          <div style="font-size:12.5px;color:var(--muted)">Считается по реальным интервалам сообщений (пауза &gt; 20 мин начинает новую сессию, +5 мин на завершение) и завершённым задачам/таймеру.</div>
          <div class="session-chips">${sessions.map((s) => `<span class="session-chip">${esc(s.start)}–${esc(s.end)}<span>(${s.minutes} мин)</span></span>`).join('')}</div>
        </div>
      </details>` : ''}
    </div>

    <div class="diary-actions">
      <button type="button" class="btn-ghost btn-sm" data-action="pin-diary-entry" data-day="${esc(report.date)}">+ Сохранить в мои записи / привязать к цели</button>
    </div>
  </article>`;
}

export function renderVoiceButton(voice, { mode = 'goal', label = 'Голосом', small = false, iconOnly = false, title = 'Надиктовать голосом — ИИ оформит и добавит' } = {}) {
  const isThis = voice.phase !== 'idle' && voice.mode === mode;
  const isRecording = isThis && voice.phase === 'recording';
  const isBusy = isThis && (voice.phase === 'requesting' || voice.phase === 'transcribing' || voice.phase === 'structuring');
  const otherBusy = voice.phase !== 'idle' && !isThis;
  const cls = `btn-mic${small ? ' btn-sm' : ''}${iconOnly ? ' icon-only' : ''}${isRecording ? ' recording' : isBusy ? ' busy' : ''}`;
  const text = isRecording
    ? `Стоп (${formatClock(voice.elapsedSec)})`
    : isBusy
      ? voice.phase === 'structuring' ? 'ИИ оформляет…' : 'Распознаю…'
      : label;
  return `<button type="button" class="${cls}" data-action="voice-toggle" data-mode="${esc(mode)}" title="${esc(title)}" aria-label="${esc(title)}"${otherBusy || isBusy ? ' disabled' : ''}>
    ${isRecording ? icon('stop', { small }) : icon('mic', { small })}${iconOnly ? '' : `<span>${esc(text)}</span>`}
  </button>`;
}

export function renderVoiceBanner(voice) {
  if (voice.phase === 'idle') return '';
  const isRec = voice.phase === 'recording';
  const modeLabel = voice.mode === 'goal' ? 'Цель голосом' : voice.mode === 'task' ? 'Задача на сегодня голосом' : 'Голосовой ввод';
  const statusText =
    voice.phase === 'requesting'
      ? 'Запрашиваю доступ к микрофону…'
      : voice.phase === 'recording'
        ? `Идёт запись (${formatClock(voice.elapsedSec)}) — говори свободно, ИИ сама оформит и добавит`
        : voice.phase === 'transcribing'
          ? 'Распознаю речь локально (Whisper)…'
          : 'ИИ оформляет цель и шаги и добавляет в базу…';

  return `<div class="voice-banner${isRec ? '' : ' processing'}">
    <div class="voice-banner-left">
      <span class="voice-dot"></span>
      <div>
        <div class="eyebrow">${esc(modeLabel)}</div>
        <strong>${esc(statusText)}</strong>
        ${voice.transcript ? `<div class="voice-transcript">«${esc(voice.transcript)}»</div>` : ''}
      </div>
    </div>
    <div class="timer-actions">
      ${isRec ? '<button type="button" class="btn btn-sm" data-action="voice-stop">Готово</button>' : ''}
      <button type="button" class="btn-ghost btn-sm" data-action="voice-cancel">Отмена</button>
    </div>
  </div>`;
}

export function renderTimerBanner(timer) {
  if (!timer.active) return '';
  return `<div class="timer-banner">
    <div class="timer-info">
      <div class="timer-clock" id="timer-clock">${formatClock(timer.remainingSec)}</div>
      <div>
        <div class="eyebrow">Фокус-таймер</div>
        <strong>${esc(timer.label)}</strong>
      </div>
    </div>
    <div class="timer-actions">
      <button type="button" class="btn-ghost btn-sm" data-action="timer-toggle">${timer.running ? 'Пауза' : 'Продолжить'}</button>
      ${timer.taskId ? `<button type="button" class="btn btn-sm" data-action="timer-finish-task">Готово</button>` : ''}
      <button type="button" class="btn-subtle" data-action="timer-stop">Скрыть</button>
    </div>
  </div>`;
}

function collapseBtn(key, collapsed) {
  const label = collapsed ? 'Развернуть блок' : 'Свернуть блок';
  return `<button type="button" class="card-toggle-btn" data-action="toggle-card" data-card="${esc(key)}" title="${label}" aria-label="${label}" aria-expanded="${collapsed ? 'false' : 'true'}">${icon(collapsed ? 'chevronRight' : 'chevronDown', { small: true })}</button>`;
}

function formatSecShort(sec) {
  const total = Math.max(0, Math.round(Number(sec) || 0));
  if (total < 60) return total > 0 ? `${total} с` : '0 мин';
  const m = Math.round(total / 60);
  if (m < 60) return `${m} мин`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h} ч ${rem} мин` : `${h} ч`;
}

function renderScreenTimeline(buckets, cutoffHour = 4) {
  const slots = [];
  for (let i = 0; i < 96; i += 1) {
    const hour = (cutoffHour + Math.floor(i / 4)) % 24;
    const min = (i % 4) * 15;
    const key = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
    const b = buckets?.[key];
    let cls = '';
    let tip = `${key}: нет активности`;
    if (b) {
      const f = b.focus || 0;
      const d = b.distraction || 0;
      const n = b.neutral || 0;
      const sum = f + d + n;
      if (sum > 0) {
        cls = f >= d && f >= n ? 'focus' : d >= f && d >= n ? 'distraction' : 'neutral';
        tip = `${key} · фокус ${Math.round(f / 60)}м · отвл ${Math.round(d / 60)}м`;
      }
    }
    slots.push(`<span class="tl-slot ${cls}" title="${esc(tip)}"></span>`);
  }
  const labels = [];
  for (let h = 0; h < 24; h += 6) {
    const hh = (cutoffHour + h) % 24;
    labels.push(`<span>${String(hh).padStart(2, '0')}:00</span>`);
  }
  return `
    <div class="screen-timeline" aria-label="Полоса активности за сутки">${slots.join('')}</div>
    <div class="screen-timeline-labels">${labels.join('')}</div>
  `;
}

function renderFocusGateCard(screenState, view) {
  const gate = screenState?.focusGate || null;
  const scr = screenState?.today || null;
  const settings = view?.settings || {};
  const cutoff = settings.dayCutoffHour ?? 4;
  const cutoffLabel = `${String(cutoff).padStart(2, '0')}:00`;

  const desktopWarnHtml = scr?.sensorNoDesktopAccess
    ? `<section class="card gate-card gate-locked">
        <div class="gate-head"><strong>Сенсор не видит окна рабочего стола</strong></div>
        <div class="gate-sub">Сервер запущен из изолированного терминала. Останови его и запусти ярлык <strong>«Начать день»</strong> на Рабочем столе — тогда считка приложений и Замок фокуса заработают вживую.</div>
      </section>`
    : '';

  if (!gate) return desktopWarnHtml;

  const focusMin = Number(gate.focusMinutes) || 0;
  const targetMin = Number(gate.targetMinutes) || Number(settings.focusGateMinutes) || 60;
  const remMin = Number(gate.remainingMinutes) || 0;
  const pct = Number(gate.percent) || 0;

  let gateCard = '';
  if (!gate.enabled) {
    gateCard = `<section class="card gate-card gate-off">
      <div class="gate-head">
        <strong>${icon('lock', { small: true })} Дневная норма: ${esc(formatExactDuration(targetMin))} · Замок выкл</strong>
        <div class="gate-head-right">
          <span class="pill">${focusMin} / ${targetMin} мин</span>
          <button type="button" class="btn-ghost btn-sm" data-action="open-focus-norm-modal">${icon('edit', { small: true })} Изменить</button>
        </div>
      </div>
      <div class="gate-bar"><div class="gate-bar-fill" style="width:${pct}%"></div></div>
      <div class="gate-actions">
        <button type="button" class="btn-ghost btn-sm" data-action="focus-gate-enable">Включить Замок фокуса</button>
        <button type="button" class="btn-subtle" data-action="focus-gate-add-more" data-delta="30">+30 мин</button>
        <button type="button" class="btn-subtle" data-action="focus-gate-add-more" data-delta="60">+1 ч</button>
      </div>
    </section>`;
  } else if (gate.scheduledForFuture) {
    gateCard = `<section class="card gate-card gate-scheduled">
      <div class="gate-head">
        <strong>${icon('lock', { small: true })} Замок фокуса · старт с ${esc(formatShortDay(gate.startDay))}</strong>
        <div class="gate-head-right">
          <button type="button" class="btn-ghost btn-sm" data-action="open-focus-norm-modal">${icon('edit', { small: true })} Норма</button>
          <button type="button" class="btn-ghost btn-sm" data-action="focus-gate-activate-today">Включить сегодня</button>
        </div>
      </div>
      <div class="gate-sub">Норма: <strong>${esc(formatExactDuration(targetMin))}</strong> реального фокуса, иначе YouTube / игры / соцсети сворачиваются и вызывают «Рядом».</div>
    </section>`;
  } else if (gate.locked) {
    gateCard = `<section class="card gate-card gate-locked">
      <div class="gate-head">
        <strong>${icon('lock', { small: true })} Замок фокуса · ${focusMin} / ${targetMin} мин</strong>
        <div class="gate-head-right">
          <span class="pill pill-rust">осталось ${esc(formatExactDuration(remMin))}</span>
          <button type="button" class="btn-ghost btn-sm" data-action="open-focus-norm-modal" title="Изменить норму фокуса или добавить время">${icon('edit', { small: true })} Изменить</button>
        </div>
      </div>
      <div class="gate-bar"><div class="gate-bar-fill" style="width:${pct}%"></div></div>
      <div class="gate-actions">
        <span class="gate-actions-label">К норме:</span>
        <button type="button" class="btn-ghost btn-sm" data-action="focus-gate-add-more" data-delta="15" title="Добавить ещё 15 мин к дневной норме фокуса">+15 мин</button>
        <button type="button" class="btn-ghost btn-sm" data-action="focus-gate-add-more" data-delta="30" title="Добавить ещё 30 мин к дневной норме фокуса">+30 мин</button>
        <span class="gate-actions-sep" aria-hidden="true"></span>
        <button type="button" class="btn-ghost btn-sm" data-action="focus-gate-study-pass">YouTube по учёбе (10м)</button>
        <button type="button" class="btn-subtle danger" data-action="focus-gate-unlock-today">Выходной…</button>
      </div>
    </section>`;
  } else if (gate.studyPassActive) {
    gateCard = `<section class="card gate-card gate-pass">
      <div class="gate-head">
        <strong>Учебный пропуск · ~${gate.studyPassRemainingMin} мин</strong>
        <div class="gate-head-right">
          <button type="button" class="btn-ghost btn-sm" data-action="open-focus-norm-modal">${icon('edit', { small: true })} Норма</button>
          <button type="button" class="btn-ghost btn-sm" data-action="focus-gate-relock">Вернуть замок</button>
        </div>
      </div>
      <div class="gate-sub">Набрано ${focusMin} / ${targetMin} мин (осталось ${esc(formatExactDuration(remMin))})${gate.studyTopic ? ` · Вопрос: ${esc(gate.studyTopic)}` : ''}</div>
    </section>`;
  } else if (gate.enabled && gate.goalMet) {
    gateCard = `<section class="card gate-card gate-done">
      <div class="gate-head">
        <strong>Норма ${esc(formatExactDuration(targetMin))} закрыта (${focusMin} / ${targetMin} мин)</strong>
        <span class="pill pill-teal">Свободен до ${cutoffLabel}</span>
      </div>
      <div class="gate-bar"><div class="gate-bar-fill" style="width:100%"></div></div>
      <div class="gate-actions">
        <span class="gate-actions-label">Поработать ещё:</span>
        <button type="button" class="btn-ghost btn-sm" data-action="focus-gate-add-more" data-delta="15" title="Поднять норму ещё на 15 мин от текущего времени">+15 мин</button>
        <button type="button" class="btn-ghost btn-sm" data-action="focus-gate-add-more" data-delta="30" title="Поднять норму ещё на 30 мин от текущего времени">+30 мин</button>
        <button type="button" class="btn-ghost btn-sm" data-action="focus-gate-add-more" data-delta="60" title="Поднять норму ещё на 1 час от текущего времени">+1 ч</button>
        <button type="button" class="btn-subtle" data-action="open-focus-norm-modal">${icon('edit', { small: true })} Задать своё</button>
      </div>
    </section>`;
  } else if (gate.enabled && gate.unlockedToday) {
    gateCard = `<section class="card gate-card gate-scheduled">
      <div class="gate-head">
        <strong>Замок снят на сегодня (выходной)</strong>
        <div class="gate-head-right">
          <button type="button" class="btn-ghost btn-sm" data-action="open-focus-norm-modal">${icon('edit', { small: true })} Норма</button>
          <button type="button" class="btn-ghost btn-sm" data-action="focus-gate-relock">Включить обратно</button>
        </div>
      </div>
      <div class="gate-sub">Фокус сегодня: ${focusMin} / ${targetMin} мин.</div>
    </section>`;
  }

  return `${desktopWarnHtml}${gateCard}`;
}

function renderScreenActivityCard(screenState, view, ui) {
  const closed = ui.collapsedCards.has('today-screen');
  const scr = screenState?.today || null;
  const cutoff = view?.settings?.dayCutoffHour ?? 4;

  const focusSec = scr?.focusSec || 0;
  const distSec = scr?.distractionSec || 0;
  const neutralSec = scr?.neutralSec || 0;
  const totalSec = scr?.totalActiveSec || 0;
  const allApps = (scr?.apps || []).slice(0, 15);
  const visibleApps = ui.showAllApps ? allApps : allApps.slice(0, 5);
  const hiddenCount = Math.max(0, allApps.length - visibleApps.length);
  const sessions = Array.isArray(scr?.sessions) ? scr.sessions : [];
  const maxAppSec = allApps[0]?.sec || 1;
  const isBlockOpen = (k) => ui.openBlocks.has(k);

  return `<section class="card${closed ? ' is-collapsed' : ''}">
    <div class="card-head">
      <div>
        <h2>Куда ушло время сегодня</h2>
        ${!closed && scr?.live ? `<div class="eyebrow" style="margin-top:3px">Сейчас: ${esc(scr.live.app)}${scr.live.detail ? ` — ${esc(scr.live.detail)}` : ''} · новый день в ${String(cutoff).padStart(2, '0')}:00</div>` : ''}
      </div>
      <div class="topbar-actions">
        ${closed ? `<span class="pill pill-teal">Фокус: ${esc(formatSecShort(focusSec))}</span>` : '<button type="button" class="btn-subtle" data-action="open-settings-modal">Правила и день</button>'}
        ${collapseBtn('today-screen', closed)}
      </div>
    </div>
    ${closed ? '' : `
      <div class="screen-stats-row">
        <div class="screen-stat focus"><span>Фокус</span><strong>${esc(formatSecShort(focusSec))}</strong><small>${totalSec > 0 ? `${scr.focusPct}%` : '—'}</small></div>
        <div class="screen-stat distraction"><span>Отвлечения</span><strong>${esc(formatSecShort(distSec))}</strong><small>${totalSec > 0 ? `${Math.round((distSec / totalSec) * 100)}%` : '—'}</small></div>
        <div class="screen-stat neutral"><span>Прочее</span><strong>${esc(formatSecShort(neutralSec))}</strong><small>${scr?.afkSec >= 60 ? `AFK ${Math.round(scr.afkSec / 60)}м` : 'активен'}</small></div>
      </div>
      ${renderScreenTimeline(scr?.buckets, cutoff)}
      ${visibleApps.length ? `<div class="app-usage-list">
        ${visibleApps.map((a) => {
          const pct = Math.max(4, Math.round((a.sec / maxAppSec) * 100));
          const details = Array.isArray(a.details) ? a.details : [];
          const dKey = `today:app:${a.name}`;
          const detailsHtml = details.length
            ? `<details class="app-details" data-block-key="${esc(dKey)}"${isBlockOpen(dKey) ? ' open' : ''}>
                <summary>${esc(details[0].title)}${details.length > 1 ? ` <span class="app-details-more">+ ещё ${details.length - 1}</span>` : ''}</summary>
                <ul class="app-details-list">
                  ${details.map((d) => `<li><span class="app-detail-title">${esc(d.title)}</span><span class="app-detail-time">${esc(formatSecShort(d.sec))}</span></li>`).join('')}
                </ul>
              </details>`
            : '';
          return `<div class="app-usage-item">
            <div class="app-usage-row">
              <div class="app-usage-main">
                <div class="app-usage-top">
                  <span class="app-usage-name">${esc(a.name)}</span>
                  <span class="app-usage-time">${esc(formatSecShort(a.sec))}</span>
                </div>
                <div class="app-bar"><div class="app-bar-fill ${esc(a.category)}" style="width:${pct}%"></div></div>
              </div>
              <div class="app-cat-switch" role="group" aria-label="Категория ${esc(a.name)}">
                <button type="button" class="cat-chip${a.category === 'focus' ? ' active focus' : ''}" data-action="set-screen-rule" data-app="${esc(a.name)}" data-category="focus" title="Считать фокусом">Фокус</button>
                <button type="button" class="cat-chip${a.category === 'distraction' ? ' active distraction' : ''}" data-action="set-screen-rule" data-app="${esc(a.name)}" data-category="distraction" title="Считать отвлечением">Отвл.</button>
                <button type="button" class="cat-chip${a.category === 'neutral' ? ' active neutral' : ''}" data-action="set-screen-rule" data-app="${esc(a.name)}" data-category="neutral" title="Считать нейтральным">Прочее</button>
              </div>
            </div>
            ${detailsHtml}
          </div>`;
        }).join('')}
      </div>
      ${allApps.length > 5 ? `<button type="button" class="btn-ghost btn-sm show-more-apps-btn" data-action="toggle-all-apps">${ui.showAllApps ? 'Свернуть до топ-5 ▴' : `Показать ещё ${hiddenCount} прил. ▾`}</button>` : ''}` : `<div class="empty-state" style="margin-top:10px;padding:12px">Сенсор собирает активные окна каждые 5 сек. Поработай пару минут — здесь появится честный разбор по приложениям.</div>`}
      ${sessions.length ? `<details class="screen-log-box" data-block-key="today:screen-sessions"${isBlockOpen('today:screen-sessions') ? ' open' : ''}>
        <summary>Хронология дня · где сидел и во что играл (${sessions.length})</summary>
        <div class="screen-log-list">
          ${sessions.map((s) => `<div class="screen-log-row">
            <span class="screen-log-time">${esc(s.start === s.end ? s.start : `${s.start}–${s.end}`)}</span>
            <span class="screen-log-dot ${esc(s.category)}" aria-hidden="true"></span>
            <span class="screen-log-app">${esc(s.app)}</span>
            ${s.detail ? `<span class="screen-log-detail">${esc(s.detail)}</span>` : '<span class="screen-log-detail"></span>'}
            <span class="screen-log-dur">${esc(formatSecShort(s.sec))}</span>
          </div>`).join('')}
        </div>
      </details>` : ''}
    `}
  </section>`;
}

export function renderTodayView(view, state, timer, activity, ui, voice, screenState = null) {
  const activeGoals = view.goals.filter((g) => g.status === 'active');
  const openTasks = view.todayTasks.filter((t) => t.status === 'open');
  const doneTasks = view.todayTasks.filter((t) => t.status === 'done');
  const openToday = openTasks.length;
  const doneToday = doneTasks.length;
  const totalToday = openToday + doneToday;
  const taskPct = totalToday > 0 ? Math.round((doneToday / totalToday) * 100) : 0;

  const todayReport = activity.reportsByDay.get(view.today) || null;
  const todayRating = resolveDayRating(view.today, view, todayReport);
  const todayTime = resolveDayMinutes(view.today, view, todayReport);
  const gate = screenState?.focusGate || null;
  const screenFocusMin = gate ? Number(gate.focusMinutes || 0) : Math.floor((screenState?.today?.focusSec || 0) / 60);
  const chatMinutes = Number(todayTime?.chatMinutes || 0);
  const targetMinutes = gate?.targetMinutes || view?.settings?.focusGateMinutes || 60;
  const remainingMinutes = gate ? Number(gate.remainingMinutes || 0) : Math.max(0, targetMinutes - screenFocusMin);
  const focusPct = targetMinutes > 0 ? Math.min(100, Math.round((screenFocusMin / targetMinutes) * 100)) : 100;
  const focusDisplay = screenFocusMin > 0
    ? formatExactDuration(screenFocusMin)
    : (todayTime?.total > 0 ? formatDuration(todayTime.total) : '0 мин');
  const focusStatusSub = gate?.enabled && !gate?.scheduledForFuture
    ? gate.goalMet
      ? `✓ норма закрыта · + добавить`
      : gate.unlockedToday
        ? `выходной · изменить норму`
        : `осталось ${formatExactDuration(remainingMinutes)}${chatMinutes > 0 ? ` · чаты ${chatMinutes}м` : ''}`
    : `норма ${formatExactDuration(targetMinutes)} · замок выкл`;
  const syncingToday = activity.syncingDays.has(view.today);

  const planClosed = ui.collapsedCards.has('today-plan');
  const diaryClosed = ui.collapsedCards.has('today-diary');
  const goalsClosed = ui.collapsedCards.has('today-goals');

  return `
    ${renderTimerBanner(timer)}
    <div class="metrics-row">
      <div class="metric-box">
        <div class="metric-label">Задачи на сегодня</div>
        <div class="metric-value">${doneToday} / ${totalToday}</div>
        ${totalToday > 0 ? `<div class="kpi-bar"><div class="kpi-bar-fill" style="width:${taskPct}%"></div></div>` : '<div class="metric-sub">добавь 1–3 шага ниже</div>'}
      </div>
      <button type="button" class="metric-box metric-box-interactive" data-action="open-focus-norm-modal" title="Нажми, чтобы изменить норму фокуса или добавить ещё времени">
        <div class="metric-label-row">
          <span class="metric-label">Фокус сегодня</span>
          <span class="metric-edit-hint">${icon('edit', { small: true })} норма</span>
        </div>
        <div class="metric-value accent">
          <span>${esc(focusDisplay)}</span>
          <span class="metric-value-goal">/ ${esc(formatExactDuration(targetMinutes))}</span>
        </div>
        <div class="kpi-bar"><div class="kpi-bar-fill${gate?.locked ? ' is-locked' : ''}" style="width:${focusPct}%"></div></div>
        <div class="metric-sub">${esc(focusStatusSub)}</div>
      </button>
      <div class="metric-box">
        <div class="metric-label">Оценка дня от ИИ</div>
        <div class="metric-value ${todayRating ? scoreTone(todayRating.score) : ''}">${todayRating ? `${todayRating.score} / 10` : '—'}</div>
        <div class="metric-sub">${todayRating ? esc(todayRating.estimated ? 'авто по чатам' : 'зафиксирована') : 'соберётся из чатов'}</div>
      </div>
      <div class="metric-box">
        <div class="metric-label">Неделя · серия</div>
        <div class="metric-value">${view.summary.activeDaysThisWeek}/7 · ${formatDaysTotal(view.summary.globalStreak)}</div>
        <div class="metric-sub">активных дней всего: ${view.summary.totalActiveDays}</div>
      </div>
    </div>

    <div class="today-grid">
      <div>
        <section class="card${planClosed ? ' is-collapsed' : ''}">
          <div class="card-head">
            <div class="card-head-title">
              <h2>План на сегодня</h2>
              <span class="pill">${doneToday}/${totalToday}</span>
            </div>
            <div class="topbar-actions">
              ${!planClosed ? `<button type="button" class="btn-ghost btn-sm" data-action="start-quick-timer">${icon('play', { small: true })} Фокус 25 мин</button>` : ''}
              ${collapseBtn('today-plan', planClosed)}
            </div>
          </div>
          ${planClosed ? '' : `
            <form class="quick-add-stack" id="quick-task-form">
              <div class="quick-add-main">
                <input class="input" name="title" placeholder="Что сделать сегодня..." required maxlength="240" autocomplete="off">
                ${renderVoiceButton(voice, { mode: 'task', iconOnly: true, title: 'Надиктовать задачу на сегодня голосом' })}
                <button type="submit" class="btn">Добавить</button>
              </div>
              <div class="quick-add-meta">
                ${activeGoals.length ? `<label class="quick-meta-group">
                  <span class="quick-meta-label">Цель</span>
                  <select class="select" name="goalId" aria-label="Цель">
                    <option value="">Без цели</option>
                    ${activeGoals.map((g) => `<option value="${esc(g.id)}">${esc(g.title)}</option>`).join('')}
                  </select>
                </label>` : ''}
                <div class="quick-meta-group">
                  <span class="quick-meta-label">Время</span>
                  <div class="preset-chips">
                    <button type="button" class="preset-chip" data-action="set-quick-minutes" data-minutes="15">15м</button>
                    <button type="button" class="preset-chip" data-action="set-quick-minutes" data-minutes="25">25м</button>
                    <button type="button" class="preset-chip" data-action="set-quick-minutes" data-minutes="45">45м</button>
                  </div>
                  <input class="input input-min" name="minutes" type="number" min="5" max="240" step="5" placeholder="мин" aria-label="Минут на задачу">
                </div>
              </div>
            </form>
            ${view.todayTasks.length
              ? `<div class="task-list">
                  ${openTasks.map((t) => renderTaskRow(t, { showPostpone: true })).join('')}
                  ${doneTasks.length && openTasks.length ? `<div class="task-divider">Выполнено (${doneTasks.length})</div>` : ''}
                  ${doneTasks.map((t) => renderTaskRow(t, { showPostpone: false })).join('')}
                </div>`
              : `<div class="empty-state">На сегодня задач пока нет. Напиши 1–3 конкретных дела сверху или надиктуй голосом — и запускай фокус в «Рядом».</div>`}
          `}
        </section>

        <section class="card${diaryClosed ? ' is-collapsed' : ''}">
          <div class="card-head">
            <div class="card-head-title">
              <h2>Итог дня и записи за сегодня</h2>
              ${todayRating && diaryClosed ? renderScoreBadge(todayRating) : ''}
            </div>
            <div class="topbar-actions">
              ${!diaryClosed ? '<button type="button" class="btn-subtle" data-action="open-entry-modal" data-kind="summary">+ Своя запись</button>' : ''}
              ${collapseBtn('today-diary', diaryClosed)}
            </div>
          </div>
          ${diaryClosed ? '' : `
            ${renderActivityDiaryCard(todayReport, { day: view.today, view, ui, syncing: syncingToday, scope: 'today' })}
            ${view.todayEntries.length
              ? `<div class="entry-list" style="margin-top:12px">${view.todayEntries.map((e) => renderEntryCard(e)).join('')}</div>`
              : ''}
          `}
        </section>
      </div>

      <div>
        ${renderFocusGateCard(screenState, view)}

        <section class="card${goalsClosed ? ' is-collapsed' : ''}">
          <div class="card-head">
            <div class="card-head-title">
              <h2>Активные цели</h2>
              <span class="pill">${activeGoals.length}</span>
            </div>
            <div class="topbar-actions">
              ${!goalsClosed ? `${renderVoiceButton(voice, { mode: 'goal', label: 'Голосом', small: true, title: 'Надиктовать цель голосом — ИИ оформит и добавит' })}<button type="button" class="btn-subtle" data-action="open-goal-modal">+ Цель</button>` : ''}
              ${collapseBtn('today-goals', goalsClosed)}
            </div>
          </div>
          ${goalsClosed ? '' : activeGoals.length
            ? `<div class="goal-list">${activeGoals.map((g) => `
              <article class="goal-card">
                <div class="goal-top">
                  <div>
                    <div class="goal-title">${esc(g.title)}</div>
                    ${g.target ? `<div class="goal-target">${esc(g.target)}</div>` : ''}
                  </div>
                  <span class="pill pill-paper">${esc(formatDayCount(g.activeDays))}</span>
                </div>
                <div class="goal-stats">
                  <span class="pill pill-teal">Записей: ${g.totalEntries}</span>
                  <span class="pill">Шагов: ${g.doneTasks}/${g.doneTasks + g.openTasks}</span>
                  ${g.streak >= 2 ? `<span class="pill pill-ochre">Серия: ${formatDaysTotal(g.streak)}</span>` : ''}
                </div>
                ${renderRhythmStrip(g.last14Days, view.today)}
                <div class="goal-snippet">
                  ${g.latestEntry ? `<div><strong>Последнее (${esc(formatShortDay(g.latestEntry.day))}):</strong> ${esc(g.latestEntry.title)}</div>` : '<div>Пока без записей — сделай первый небольшой шаг.</div>'}
                  ${g.nextStep ? `<div><strong>Дальше:</strong> ${esc(g.nextStep)}</div>` : ''}
                </div>
                <div class="goal-actions">
                  <button type="button" class="btn btn-sm" data-action="open-entry-modal" data-goal-id="${esc(g.id)}" data-kind="result">+ Результат</button>
                  <button type="button" class="btn-subtle" data-action="open-goal-detail" data-id="${esc(g.id)}">Открыть цель ${icon('arrowRight', { small: true })}</button>
                </div>
              </article>`).join('')}</div>`
            : `<div class="empty-state">
                Пока нет активных целей. Создай вручную или надиктуй голосом — ИИ сама оформит цель и первые шаги.
                <div style="margin-top:12px;display:flex;justify-content:center;gap:8px;flex-wrap:wrap">
                  ${renderVoiceButton(voice, { mode: 'goal', label: 'Надиктовать цель', small: true })}
                  <button type="button" class="btn-ghost btn-sm" data-action="open-goal-modal">+ Новая цель</button>
                </div>
              </div>`}
        </section>

        ${renderScreenActivityCard(screenState, view, ui)}
      </div>
    </div>
  `;
}

export function renderGoalsView(view, state, ui, voice) {
  const counts = {
    active: view.goals.filter((g) => g.status === 'active').length,
    paused: view.goals.filter((g) => g.status === 'paused').length,
    completed: view.goals.filter((g) => g.status === 'completed').length,
    all: view.goals.length,
  };
  const filtered = view.goals.filter((g) => ui.goalFilter === 'all' || g.status === ui.goalFilter);
  const selected = filtered.find((g) => g.id === ui.selectedGoalId) || filtered[0] || null;
  const selectedTasks = selected
    ? state.tasks
        .filter((t) => t.goalId === selected.id)
        .map((t) => ({
          ...t,
          overdue: t.status === 'open' && Boolean(t.plannedDay && t.plannedDay < view.today),
          goalTitle: '',
        }))
        .sort((a, b) => (a.status === b.status ? String(b.createdAt).localeCompare(String(a.createdAt)) : a.status === 'open' ? -1 : 1))
    : [];
  const selectedEntries = selected ? view.entries.filter((e) => e.goalId === selected.id) : [];

  return `
    <div class="filter-row">
      <div class="seg-group" role="tablist" aria-label="Фильтр целей">
        ${[
          ['active', 'В работе'],
          ['paused', 'На паузе'],
          ['completed', 'Завершённые'],
          ['all', 'Все'],
        ]
          .map(
            ([val, label]) =>
              `<button type="button" class="seg-btn${ui.goalFilter === val ? ' active' : ''}" data-action="set-goal-filter" data-filter="${val}"><span>${label}</span><span class="seg-count">${counts[val]}</span></button>`
          )
          .join('')}
      </div>
    </div>

    ${filtered.length
      ? `<div class="goals-layout">
          <div class="goal-list">
            ${filtered.map((g) => `
              <button type="button" class="goal-card${selected?.id === g.id ? ' selected' : ''}" data-action="select-goal" data-id="${esc(g.id)}">
                <div class="goal-top">
                  <div class="goal-title">${esc(g.title)}</div>
                  <span class="pill pill-paper">${esc(formatDayCount(g.activeDays))}</span>
                </div>
                <div class="goal-stats">
                  <span class="pill">${esc(STATUS_LABELS[g.status])}</span>
                  <span class="pill pill-teal">Записей: ${g.totalEntries}</span>
                  <span class="pill">Шагов: ${g.doneTasks}/${g.doneTasks + g.openTasks}</span>
                </div>
                ${renderRhythmStrip(g.last14Days, view.today)}
              </button>
            `).join('')}
          </div>

          ${selected ? `<div class="card">
            <div class="card-head">
              <div>
                <div class="eyebrow">${esc(STATUS_LABELS[selected.status])} · ${esc(formatDaysTotal(selected.activeDays))} реальной работы</div>
                <h2>${esc(selected.title)}</h2>
                ${selected.target ? `<p class="goal-target">${esc(selected.target)}</p>` : ''}
              </div>
              <div class="topbar-actions">
                <button type="button" class="btn btn-sm" data-action="open-entry-modal" data-goal-id="${esc(selected.id)}" data-kind="result">+ Результат</button>
                <button type="button" class="btn-ghost btn-sm" data-action="open-goal-modal" data-id="${esc(selected.id)}">Изменить</button>
                <button type="button" class="icon-btn danger" title="Удалить цель" aria-label="Удалить цель" data-action="delete-goal" data-id="${esc(selected.id)}">${icon('trash', { small: true })}</button>
              </div>
            </div>

            <div class="status-row">
              <span class="status-row-label">Статус:</span>
              <div class="seg-group" role="group" aria-label="Статус цели">
                ${['active', 'paused', 'completed']
                  .map((st) => `<button type="button" class="seg-btn${selected.status === st ? ' active' : ''}" data-action="set-goal-status" data-id="${esc(selected.id)}" data-status="${st}">${STATUS_LABELS[st]}</button>`)
                  .join('')}
              </div>
            </div>

            <h3 style="margin-bottom:10px">Шаги по цели</h3>
            <form class="quick-add" id="goal-task-form" data-goal-id="${esc(selected.id)}">
              <input class="input" name="title" placeholder="Добавить шаг к этой цели..." required maxlength="240" autocomplete="off">
              <select class="select" name="plannedDay" aria-label="Когда сделать">
                <option value="today">На сегодня</option>
                <option value="tomorrow">На завтра</option>
                <option value="none">В очередь цели</option>
              </select>
              <button type="submit" class="btn btn-sm">Добавить</button>
            </form>
            ${selectedTasks.length
              ? `<div class="task-list" style="margin-bottom:22px">${selectedTasks.map((t) => renderTaskRow(t, { showMoveToday: t.plannedDay !== view.today, showPostpone: t.plannedDay === view.today })).join('')}</div>`
              : `<div class="empty-state" style="margin-bottom:22px">Шагов пока нет — добавь первый конкретный шаг сверху.</div>`}

            <h3 style="margin-bottom:10px">История по этой цели (${selectedEntries.length})</h3>
            ${selectedEntries.length
              ? `<div class="entry-list">${selectedEntries.map((e) => renderEntryCard(e, { showDate: true })).join('')}</div>`
              : `<div class="empty-state">Записей по этой цели ещё нет.<div style="margin-top:10px"><button type="button" class="btn-ghost btn-sm" data-action="open-entry-modal" data-goal-id="${esc(selected.id)}" data-kind="result">+ Записать первый результат</button></div></div>`}
          </div>` : ''}
        </div>`
      : `<div class="empty-state">
          В этой категории целей пока нет. Нажми «Новая цель» или надиктуй голосом — ИИ сама оформит и добавит.
          <div style="margin-top:12px;display:flex;justify-content:center;gap:8px;flex-wrap:wrap">
            ${renderVoiceButton(voice, { mode: 'goal', label: 'Надиктовать цель', small: true })}
            <button type="button" class="btn-ghost btn-sm" data-action="open-goal-modal">+ Новая цель</button>
          </div>
        </div>`}
  `;
}

function renderHeatmap(view, ui) {
  const months = [];
  let prevMonth = '';
  for (let col = 0; col < 12; col += 1) {
    const firstCell = view.heatmap84[col * 7];
    const m = firstCell ? firstCell.day.slice(0, 7) : '';
    if (m && m !== prevMonth) {
      months.push(formatMonthShort(firstCell.day));
      prevMonth = m;
    } else {
      months.push('');
    }
  }

  return `<div class="heatmap-body">
    <div class="heatmap-wrap">
      <div class="heatmap-months">${months.map((m) => `<span>${esc(m)}</span>`).join('')}</div>
      <div class="heatmap-grid-row">
        <div class="heatmap-weekdays" aria-hidden="true">
          <span>Пн</span><span></span><span>Ср</span><span></span><span>Пт</span><span></span><span>Вс</span>
        </div>
        <div class="heatmap">
          ${view.heatmap84
            .map((cell) => {
              const lv = cell.future ? '' : cell.count >= 6 ? 'lv3' : cell.count >= 2 ? 'lv2' : cell.count >= 1 ? 'lv1' : '';
              const sel = ui.historyDay === cell.day ? ' selected' : '';
              const isToday = cell.day === view.today ? ' today' : '';
              const fut = cell.future ? ' future' : '';
              return `<button type="button" class="heat-cell ${lv}${isToday}${sel}${fut}"${cell.future ? ' disabled' : ''} data-action="select-history-day" data-day="${esc(cell.day)}" title="${esc(formatDay(cell.day))}: ${cell.count}"></button>`;
            })
            .join('')}
        </div>
      </div>
    </div>

    <div class="heatmap-side">
      <div>Учитываются записи, шаги, фокус за ПК и автоитоги из чатов с ИИ.</div>
      <div class="heatmap-legend">
        <span>Меньше</span>
        <span class="heat-cell"></span>
        <span class="heat-cell lv1"></span>
        <span class="heat-cell lv2"></span>
        <span class="heat-cell lv3"></span>
        <span>Больше</span>
      </div>
      ${ui.historyDay ? `<button type="button" class="btn-ghost btn-sm" data-action="sync-diary" data-day="${esc(ui.historyDay)}">${icon('refresh', { small: true })} Обновить из чатов за ${esc(formatShortDay(ui.historyDay))}</button>` : ''}
    </div>
  </div>`;
}

export function renderHistoryView(view, state, ui, activity, screenState = null) {
  const q = ui.search.trim().toLowerCase();
  const heatmapClosed = ui.collapsedCards.has('history-heatmap');

  const includeEntries = ui.historyKind !== 'diary';
  const includeDiary = (ui.historyKind === 'all' || ui.historyKind === 'diary') && !ui.historyGoal;

  const filteredEntries = includeEntries
    ? view.entries.filter((e) => {
        if (ui.historyDay && e.day !== ui.historyDay) return false;
        if (ui.historyKind !== 'all' && e.kind !== ui.historyKind) return false;
        if (ui.historyGoal && e.goalId !== ui.historyGoal) return false;
        if (q) {
          const hay = `${e.title} ${e.body} ${(e.decisions || []).join(' ')} ${e.nextStep} ${e.goalTitle}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
    : [];

  const filteredDiary = includeDiary
    ? activity.reports.filter((r) => {
        if (ui.historyDay && r.date !== ui.historyDay) return false;
        if (q) {
          const topicsText = (r.topics || []).map((t) => `${t.title} ${t.summary || ''}`).join(' ');
          const outText = diaryOutcomeItems(r).join(' ');
          const hay = `${r.summary || ''} ${topicsText} ${outText}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
    : [];

  const screenDays = screenState?.days || {};
  const daysSet = new Set();
  for (const e of filteredEntries) daysSet.add(e.day);
  for (const r of filteredDiary) daysSet.add(r.date);
  if (!ui.historyGoal && ui.historyKind === 'all' && !q) {
    for (const [d, s] of Object.entries(screenDays)) {
      if ((s.totalActiveSec || 0) >= 60 && (!ui.historyDay || ui.historyDay === d)) daysSet.add(d);
    }
  }
  const sortedDays = [...daysSet].sort((a, b) => b.localeCompare(a));

  const entriesByDay = new Map();
  for (const e of filteredEntries) {
    if (!entriesByDay.has(e.day)) entriesByDay.set(e.day, []);
    entriesByDay.get(e.day).push(e);
  }
  const diaryByDay = new Map(filteredDiary.map((r) => [r.date, r]));

  const weekly = screenState?.weekly || null;
  const weeklyClosed = ui.collapsedCards.has('history-weekly');
  const hasWeekly = Boolean(weekly && Array.isArray(weekly.days) && weekly.days.length);

  const renderWeeklyCard = () => {
    if (!hasWeekly) return '';
    const maxMin = Math.max(
      weekly.targetMinutes || 60,
      ...weekly.days.map((d) => (d.focusMin || 0) + (d.distractionMin || 0)),
      30
    );
    const targetPct = Math.min(100, Math.round(((weekly.targetMinutes || 60) / maxMin) * 100));
    const barsHtml = weekly.days
      .map((d) => {
        const fH = Math.round(((d.focusMin || 0) / maxMin) * 100);
        const distH = Math.round(((d.distractionMin || 0) / maxMin) * 100);
        const label = formatShortDay(d.day);
        return `<div class="weekly-col${d.gatePassed ? ' passed' : ''}" title="${esc(d.day)}: фокус ${d.focusMin} мин, отвлечения ${d.distractionMin} мин">
          <div class="weekly-bar-wrap">
            <div class="weekly-bar-dist" style="height:${distH}%"></div>
            <div class="weekly-bar-focus" style="height:${fH}%"></div>
          </div>
          <span class="weekly-day-label">${esc(label)}</span>
          <span class="weekly-day-min">${d.focusMin > 0 ? `${d.focusMin}м` : '—'}</span>
        </div>`;
      })
      .join('');

    return `
      <section class="card${weeklyClosed ? ' is-collapsed' : ''}">
        <div class="card-head">
          <div>
            <h2>Честная неделя · 7 дней</h2>
            <p class="eyebrow" style="margin-top:3px">Фокус: ${esc(formatDuration(weekly.totalFocusMin))} · Отвл: ${esc(formatDuration(weekly.totalDistractionMin))} · Серия: ${weekly.passStreak} дн.</p>
          </div>
          <div class="topbar-actions">
            ${weekly.passStreak > 0 ? `<span class="pill pill-teal">${weekly.passStreak} дн. подряд</span>` : ''}
            ${collapseBtn('history-weekly', weeklyClosed)}
          </div>
        </div>
        ${weeklyClosed ? '' : `
          <div class="weekly-chart">
            <div class="weekly-target-line" style="bottom:${targetPct}%" title="Дневная норма фокуса: ${weekly.targetMinutes} мин"><span>норма ${weekly.targetMinutes}м</span></div>
            <div class="weekly-bars">${barsHtml}</div>
          </div>
          ${weekly.topDistractions?.length ? `
            <div class="weekly-dist-row">
              <span class="eyebrow" style="margin:0">Отвлечения недели:</span>
              ${weekly.topDistractions.map((a) => `<span class="pill pill-rust">${esc(a.name)} · ${a.minutes}м</span>`).join('')}
            </div>
          ` : ''}
          ${weekly.suggestedNextTarget ? `
            <div class="weekly-upgrade-banner">
              <span>Ты держишь норму уже ${weekly.passStreak} дн. подряд — можно поднять планку до <strong>${weekly.suggestedNextTarget} мин</strong>.</span>
              <button type="button" class="btn btn-sm" data-action="focus-gate-raise-target" data-target="${weekly.suggestedNextTarget}">Поднять до ${weekly.suggestedNextTarget} мин</button>
            </div>
          ` : ''}
        `}
      </section>
    `;
  };

  const heatmapCard = `
    <section class="card${heatmapClosed ? ' is-collapsed' : ''}">
      <div class="card-head">
        <div>
          <h2>Ритм за 12 недель</h2>
          <p class="eyebrow" style="margin-top:3px">Активных дней: ${view.summary.totalActiveDays} · клик по клетке = фильтр по дате</p>
        </div>
        <div class="topbar-actions">
          ${ui.historyDay ? `<button type="button" class="btn-ghost btn-sm" data-action="clear-history-day">Сбросить (${esc(formatShortDay(ui.historyDay))}) ×</button>` : ''}
          ${collapseBtn('history-heatmap', heatmapClosed)}
        </div>
      </div>
      ${heatmapClosed ? '' : renderHeatmap(view, ui)}
    </section>
  `;

  return `
    ${hasWeekly ? `<div class="history-analytics-grid">${renderWeeklyCard()}${heatmapCard}</div>` : `<div style="margin-bottom:20px">${heatmapCard}</div>`}

    <section class="card">
      <div class="quick-add" style="margin-bottom:12px">
        <input class="input" id="history-search" placeholder="Поиск по записям, итогам чатов, темам и решениям..." value="${esc(ui.search)}">
        <select class="select" id="history-goal-filter" aria-label="Фильтр по цели">
          <option value="">Все цели</option>
          ${state.goals.map((g) => `<option value="${esc(g.id)}"${ui.historyGoal === g.id ? ' selected' : ''}>${esc(g.title)}</option>`).join('')}
        </select>
        ${ui.historyDay ? `<button type="button" class="btn-ghost btn-sm" data-action="clear-history-day">${esc(formatShortDay(ui.historyDay))} ×</button>` : ''}
      </div>
      <div class="filter-row">
        <div class="seg-group" role="tablist" aria-label="Тип записей">
          ${[
            ['all', 'Все'],
            ['diary', 'Из чатов ИИ'],
            ['result', 'Результаты'],
            ['summary', 'Итоги дня'],
            ['note', 'Заметки ИИ'],
            ['decision', 'Решения'],
          ]
            .map(([k, label]) => `<button type="button" class="seg-btn${ui.historyKind === k ? ' active' : ''}" data-action="set-history-kind" data-kind="${k}">${label}</button>`)
            .join('')}
        </div>
        ${sortedDays.length > 1 ? `<div class="topbar-actions" style="margin-left:auto">
          <button type="button" class="btn-subtle" data-action="expand-all-days">Развернуть все</button>
          <button type="button" class="btn-subtle" data-action="collapse-all-days">Свернуть все</button>
        </div>` : ''}
      </div>

      ${sortedDays.length
        ? sortedDays
            .map((day, index) => {
              const dRep = diaryByDay.get(day) || null;
              const sDay = screenDays[day] || null;
              const items = entriesByDay.get(day) || [];
              const rating = resolveDayRating(day, view, dRep);
              const dayTime = resolveDayMinutes(day, view, dRep);
              const dayOpen = ui.historyDay === day || (ui.openDaysInitialized ? ui.openDays.has(day) : index === 0);
              const previewText = dRep?.summary || items[0]?.title || (sDay?.topApps?.length ? `ПК: ${sDay.topApps.map((a) => `${a.name} (${a.minutes}м)`).join(', ')}` : '');
              return `<div class="day-accordion${dayOpen ? ' open' : ''}" data-day-group="${esc(day)}">
                <button type="button" class="day-accordion-head" data-action="toggle-day" data-day="${esc(day)}" aria-expanded="${dayOpen ? 'true' : 'false'}">
                  <div class="day-accordion-left">
                    <span class="day-chevron">▸</span>
                    <span class="day-accordion-date">${esc(formatDay(day))}</span>
                    ${renderScoreBadge(rating)}
                    ${dayTime ? `<span class="time-pill" title="Примерное активное время за день">${esc(formatDuration(dayTime.total))}</span>` : ''}
                    ${sDay && sDay.totalActiveSec >= 60 ? `<span class="pill pill-teal">ПК фокус: ${sDay.focusMinutes}м${sDay.distractionMinutes > 0 ? ` · отвл: ${sDay.distractionMinutes}м` : ''}</span>` : ''}
                    ${dRep ? `<span class="pill pill-teal">Из чатов: ${diaryOutcomeItems(dRep).length}</span>` : ''}
                    ${items.length ? `<span class="pill">Записей: ${items.length}</span>` : ''}
                  </div>
                  <span class="eyebrow" style="margin:0">${dayOpen ? 'Свернуть' : 'Открыть'}</span>
                </button>
                ${!dayOpen && previewText ? `<div class="day-accordion-preview">${esc(previewText)}</div>` : ''}
                ${dayOpen ? `<div class="day-accordion-body">
                  ${sDay && sDay.totalActiveSec >= 60 ? `<div class="history-screen-block">
                    <div class="history-screen-strip">
                      <strong>Время за ПК:</strong>
                      <span class="pill pill-teal">Фокус ${sDay.focusMinutes} мин (${sDay.focusPct}%)</span>
                      <span class="pill pill-rust">Отвлечения ${sDay.distractionMinutes} мин</span>
                      ${sDay.topApps.map((a) => `<span class="pill" title="${esc((a.details || []).map((d) => `${d.title} (${formatSecShort(d.sec)})`).join(' · '))}">${esc(a.name)} · ${a.minutes}м</span>`).join('')}
                    </div>
                    ${sDay.sessions?.length ? `<details class="screen-log-box compact" data-block-key="${esc(`history:${day}:sessions`)}"${ui.openBlocks.has(`history:${day}:sessions`) ? ' open' : ''}>
                      <summary>Подробная хронология за ПК (${sDay.sessions.length})</summary>
                      <div class="screen-log-list">
                        ${sDay.sessions.map((s) => `<div class="screen-log-row">
                          <span class="screen-log-time">${esc(s.start === s.end ? s.start : `${s.start}–${s.end}`)}</span>
                          <span class="screen-log-dot ${esc(s.category)}" aria-hidden="true"></span>
                          <span class="screen-log-app">${esc(s.app)}</span>
                          <span class="screen-log-detail">${esc(s.detail || '')}</span>
                          <span class="screen-log-dur">${esc(formatSecShort(s.sec))}</span>
                        </div>`).join('')}
                      </div>
                    </details>` : ''}
                  </div>` : ''}
                  ${dRep ? renderActivityDiaryCard(dRep, { day, view, ui, syncing: activity.syncingDays.has(day), scope: 'history' }) : ''}
                  ${items.length ? `<div class="entry-list">${items.map((e) => renderEntryCard(e)).join('')}</div>` : ''}
                </div>` : ''}
              </div>`;
            })
            .join('')
        : `<div class="empty-state">
            ${ui.historyDay
              ? `За ${esc(formatDay(ui.historyDay))} записей пока нет. <div style="margin-top:10px"><button type="button" class="btn-ghost btn-sm" data-action="sync-diary" data-day="${esc(ui.historyDay)}">${icon('refresh', { small: true })} Собрать итог из чатов за этот день</button></div>`
              : 'Подходящих записей нет.'}
          </div>`}
    </section>

    <section class="card backup-bar">
      <div>
        <strong>Резервная копия</strong>
        <p class="eyebrow" style="margin-top:3px">Цели и записи в data/tracker.json · автодневник чатов в локальной SQLite</p>
      </div>
      <div class="topbar-actions">
        <a class="btn-ghost btn-sm" href="/api/export" download="lichnoe-delo-backup.json">Скачать JSON</a>
        <label class="btn-ghost btn-sm" style="cursor:pointer">
          Импортировать JSON
          <input type="file" id="import-json-input" accept="application/json" hidden>
        </label>
      </div>
    </section>
  `;
}

export function renderGoalModal(goal = null) {
  return `
    <div class="modal-head">
      <h3>${goal ? 'Изменить цель' : 'Новая цель'}</h3>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Закрыть">${icon('close', { small: true })}</button>
    </div>
    <form class="modal-body" id="goal-modal-form" data-id="${esc(goal?.id || '')}">
      <label class="field">
        <span>Название цели</span>
        <input class="input" name="title" required maxlength="200" placeholder="Например: Уверенно писать на React и TS" value="${esc(goal?.title || '')}">
      </label>
      <label class="field">
        <span>К чему хочу прийти (необязательно)</span>
        <textarea class="textarea" name="target" maxlength="600" placeholder="Понятный ориентир готовности">${esc(goal?.target || '')}</textarea>
      </label>
      <div class="modal-actions">
        <button type="button" class="btn-ghost" data-action="close-modal">Отмена</button>
        <button type="submit" class="btn">${goal ? 'Сохранить' : 'Создать цель'}</button>
      </div>
    </form>
  `;
}

export function renderEntryModal({ entry = null, prefill = null, goals = [], defaultGoalId = '', defaultKind = 'result', today = '' }) {
  const src = entry || prefill || {};
  const kind = src.kind || defaultKind;
  const goalId = src.goalId || defaultGoalId || '';
  const day = src.day || today;
  const decisionsText = (src.decisions || []).join('\n');
  const scoreVal = src.score ?? '';
  const minutesVal = src.minutes ?? '';

  return `
    <div class="modal-head">
      <h3>${entry ? 'Редактировать запись' : 'Новая запись в историю'}</h3>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Закрыть">${icon('close', { small: true })}</button>
    </div>
    <form class="modal-body" id="entry-modal-form" data-id="${esc(entry?.id || '')}">
      <div class="field-row">
        <label class="field">
          <span>Тип записи</span>
          <select class="select" name="kind">
            ${Object.entries(KIND_LABELS)
              .map(([val, label]) => `<option value="${val}"${val === kind ? ' selected' : ''}>${label}</option>`)
              .join('')}
          </select>
        </label>
        <label class="field">
          <span>Дата</span>
          <input class="input" type="date" name="day" value="${esc(day)}" required>
        </label>
      </div>
      <label class="field">
        <span>Цель (необязательно)</span>
        <select class="select" name="goalId">
          <option value="">Без привязки к цели</option>
          ${goals.map((g) => `<option value="${esc(g.id)}"${g.id === goalId ? ' selected' : ''}>${esc(g.title)}</option>`).join('')}
        </select>
      </label>
      <div class="field-row">
        <label class="field">
          <span>Оценка дня 1–10 (необязательно)</span>
          <input class="input" type="number" name="score" min="1" max="10" step="1" placeholder="Например: 7" value="${esc(scoreVal)}">
        </label>
        <label class="field">
          <span>Время работы, мин (необязательно)</span>
          <input class="input" type="number" name="minutes" min="1" max="720" step="5" placeholder="Например: 45" value="${esc(minutesVal)}">
        </label>
      </div>
      <label class="field">
        <span>Заголовок</span>
        <input class="input" name="title" required maxlength="240" placeholder="Что сделал, понял или решил" value="${esc(src.title || '')}">
      </label>
      <label class="field">
        <span>Подробности / итог</span>
        <textarea class="textarea" name="body" maxlength="8000" placeholder="Коротко по делу: результат, мысли, выжимка">${esc(src.body || '')}</textarea>
      </label>
      <label class="field">
        <span>Ключевые решения (каждое с новой строки, необязательно)</span>
        <textarea class="textarea" name="decisions" style="min-height:66px" placeholder="Например: Убираю лишние вкладки">${esc(decisionsText)}</textarea>
      </label>
      <label class="field">
        <span>Следующий шаг (необязательно)</span>
        <input class="input" name="nextStep" maxlength="400" placeholder="С чего начать в следующий раз" value="${esc(src.nextStep || '')}">
      </label>
      <div class="modal-actions">
        <button type="button" class="btn-ghost" data-action="close-modal">Отмена</button>
        <button type="submit" class="btn">${entry ? 'Сохранить' : 'Записать'}</button>
      </div>
    </form>
  `;
}

export function renderStudyPassModal() {
  return `
    <div class="modal-head">
      <h3>Учебный пропуск на 10 мин</h3>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Закрыть">${icon('close', { small: true })}</button>
    </div>
    <form class="modal-body" id="study-pass-modal-form">
      <p style="margin:0 0 12px;color:var(--muted);font-size:13.5px;line-height:1.45">
        Временно приостанавливает Замок фокуса на 10 минут для конкретного учебного вопроса на YouTube.
      </p>
      <label class="field">
        <span>Какой учебный вопрос ищешь?</span>
        <input class="input" name="studyTopic" maxlength="160" placeholder="Например: разбор useEffect / документация" autocomplete="off">
      </label>
      <div class="modal-actions">
        <button type="button" class="btn-ghost" data-action="close-modal">Отмена</button>
        <button type="submit" class="btn">Открыть на 10 мин</button>
      </div>
    </form>
  `;
}

export function renderFocusNormModal(screenState = null, settings = {}) {
  const gate = screenState?.focusGate || null;
  const focusMin = gate ? Number(gate.focusMinutes || 0) : Math.floor((screenState?.today?.focusSec || 0) / 60);
  const targetMin = Number(gate?.targetMinutes || settings.focusGateMinutes || 60);
  const remMin = Math.max(0, targetMin - focusMin);
  const pct = targetMin > 0 ? Math.min(100, Math.round((focusMin / targetMin) * 100)) : 100;
  const gateEnabled = settings.focusGateEnabled !== false;
  const presets = [60, 90, 120, 180, 240];
  const addOptions = [
    { delta: 15, label: '+15 мин' },
    { delta: 30, label: '+30 мин' },
    { delta: 45, label: '+45 мин' },
    { delta: 60, label: '+1 ч' },
    { delta: 120, label: '+2 ч' },
  ];

  return `
    <div class="modal-head">
      <h3>Дневная норма фокуса</h3>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Закрыть">${icon('close', { small: true })}</button>
    </div>
    <form class="modal-body" id="focus-norm-modal-form" data-focus-min="${focusMin}">
      <div class="norm-summary-box">
        <div class="norm-summary-stats">
          <div class="norm-stat">
            <span>Уже в фокусе</span>
            <strong>${esc(formatExactDuration(focusMin))}</strong>
          </div>
          <div class="norm-stat">
            <span>Норма дня</span>
            <strong id="norm-preview-target">${esc(formatExactDuration(targetMin))}</strong>
          </div>
          <div class="norm-stat accent">
            <span>Осталось</span>
            <strong id="norm-preview-remaining">${remMin > 0 ? esc(formatExactDuration(remMin)) : '✓ закрыто'}</strong>
          </div>
        </div>
        <div class="gate-bar" style="margin-top:8px"><div class="gate-bar-fill" id="norm-preview-bar" style="width:${pct}%"></div></div>
      </div>

      <div class="norm-block">
        <div class="modal-section-title">Сколько ещё поработать от сейчас</div>
        <div class="norm-chips">
          ${addOptions.map((o) => `<button type="button" class="norm-chip${remMin > 0 && remMin === o.delta ? ' active' : ''}" data-action="norm-modal-add" data-delta="${o.delta}">${o.label}</button>`).join('')}
        </div>
        <label class="field norm-inline-field">
          <span>Или впиши, сколько ещё минут хочешь поработать сегодня</span>
          <div class="norm-input-row">
            <input class="input" type="number" id="norm-remaining-input" name="remainingMinutes" min="0" max="${Math.max(0, 720 - focusMin)}" step="1" value="${remMin}">
            <span class="norm-unit">мин ещё</span>
          </div>
        </label>
      </div>

      <div class="norm-block">
        <div class="modal-section-title">Или задай норму на весь день целиком</div>
        <div class="norm-chips">
          ${presets.map((m) => `<button type="button" class="norm-chip${targetMin === m ? ' active' : ''}" data-action="norm-modal-preset" data-minutes="${m}">${esc(formatExactDuration(m))}</button>`).join('')}
        </div>
        <label class="field norm-inline-field">
          <span>Итоговая норма за день (15–720 мин)</span>
          <div class="norm-input-row">
            <input class="input" type="number" id="norm-target-input" name="focusGateMinutes" min="15" max="720" step="1" value="${targetMin}" required>
            <span class="norm-unit" id="norm-target-human">${esc(formatExactDuration(targetMin))}</span>
          </div>
        </label>
      </div>

      <label class="check-row" style="margin-top:12px">
        <input type="checkbox" name="focusGateEnabled"${gateEnabled ? ' checked' : ''}>
        <span><strong>Замок фокуса</strong> — сворачивать YouTube / игры / соцсети и звать «Рядом», пока не набрана норма</span>
      </label>

      <div class="modal-actions modal-actions-split">
        <button type="button" class="btn-subtle" data-action="open-settings-modal">${icon('sliders', { small: true })} Все настройки дня</button>
        <div class="modal-actions-right">
          <button type="button" class="btn-ghost" data-action="close-modal">Отмена</button>
          <button type="submit" class="btn">Сохранить норму</button>
        </div>
      </div>
    </form>
  `;
}

export function renderSettingsModal(settings = {}, screenRules = null) {
  const cutoff = settings.dayCutoffHour ?? 4;
  const gateMin = settings.focusGateMinutes ?? 60;
  const startDay = settings.focusGateStartDay || '';
  const afk = settings.afkMinutes ?? 3;
  const nudge = settings.distractionNudgeMinutes ?? 2;
  const eduKeywords = Array.isArray(screenRules?.focusOverrideTitles)
    ? screenRules.focusOverrideTitles.join(', ')
    : '';

  return `
    <div class="modal-head">
      <h3>Настройки дня и Замка фокуса</h3>
      <button type="button" class="icon-btn" data-action="close-modal" aria-label="Закрыть">${icon('close', { small: true })}</button>
    </div>
    <form class="modal-body" id="settings-modal-form">
      <div class="modal-section-title">Режим дня и автотрекинг</div>
      <div class="field-row">
        <label class="field">
          <span>Начало нового дня (ночной порог)</span>
          <select class="select" name="dayCutoffHour">
            ${[0, 1, 2, 3, 4, 5, 6].map((h) => `<option value="${h}"${h === cutoff ? ' selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}
          </select>
        </label>
        <label class="field">
          <span>Пауза AFK (бездействия, мин)</span>
          <input class="input" type="number" name="afkMinutes" min="1" max="30" value="${afk}" required>
        </label>
      </div>
      <label class="check-row">
        <input type="checkbox" name="screenTrackingEnabled"${settings.screenTrackingEnabled !== false ? ' checked' : ''}>
        <span>Автотрекинг активных окон Windows (100% локально)</span>
      </label>
      <label class="field" style="margin-top:12px">
        <span>Реакция «Рядом 2D» при отвлечении во время таймера (мин, 0 = выкл)</span>
        <input class="input" type="number" name="distractionNudgeMinutes" min="0" max="15" value="${nudge}" required>
      </label>

      <hr class="modal-divider">
      <div class="modal-section-title">Замок фокуса</div>
      <label class="check-row">
        <input type="checkbox" name="focusGateEnabled"${settings.focusGateEnabled !== false ? ' checked' : ''}>
        <span><strong>Замок фокуса</strong> — сворачивать YouTube / игры / соцсети и вызывать «Рядом», пока не набрана норма учёбы</span>
      </label>
      <div class="field-row" style="margin-top:12px">
        <label class="field">
          <span>Норма фокуса в день (мин)</span>
          <input class="input" type="number" name="focusGateMinutes" min="15" max="720" step="1" value="${gateMin}" required>
        </label>
        <label class="field">
          <span>Действует начиная с даты</span>
          <input class="input" type="date" name="focusGateStartDay" value="${esc(startDay)}">
        </label>
      </div>
      <label class="field" style="margin-top:12px">
        <span>Белый список учебного YouTube (слова через запятую — такие ролики идут в «Фокус» и не блокируются)</span>
        <textarea class="textarea" name="focusOverrideTitles" rows="2" placeholder="react, typescript, tutorial, курс, урок, разбор кода">${esc(eduKeywords)}</textarea>
      </label>
      <div class="modal-actions">
        <button type="button" class="btn-ghost" data-action="close-modal">Отмена</button>
        <button type="submit" class="btn">Сохранить</button>
      </div>
    </form>
  `;
}
