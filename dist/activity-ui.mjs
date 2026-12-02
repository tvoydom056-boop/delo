import { escape } from './profile-ui.mjs';
import { validActivityResult } from './activity-rewards.mjs';

const pollDelay = 5000;
const maxPolls = 480;
const statuses = { reported: 'По отчёту агента', observed: 'Есть запись о результате', inferred: 'Предположение' };
const actors = { agent: 'Работа агента', user: 'Действие пользователя', joint: 'Совместная работа', unknown: 'Автор не определён' };
const rewardActors = { agent: 'Результат поручения ИИ', user: 'Твой самоотчёт', joint: 'Совместный результат с ИИ', unknown: 'Автор не определён' };
const strings = value => Array.isArray(value) && value.every(item => typeof item === 'string');
const count = value => Number.isSafeInteger(value) && value >= 0;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const clip = (value, length = 2000) => {
  const text = String(value ?? '');
  if (text.length <= length) return escape(text);
  const end = text.lastIndexOf(' ', length);
  return `${escape(text.slice(0, end > length / 2 ? end : length))}…`;
};
const isDay = day => typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(`${day}T12:00:00Z`)) && new Date(`${day}T12:00:00Z`).toISOString().slice(0, 10) === day;
const items = (value, valid) => Array.isArray(value) && value.length <= 5000 && value.every(item => record(item) && valid(item));

export function validActivityReport(value, day) {
  if (value === null) return true;
  return record(value) && value.format === 'lichnoe-delo.activity-report' && value.version === 1 && value.date === day && isDay(value.date) && typeof value.id === 'string' && typeof value.timezone === 'string' && count(value.revision) && typeof value.generatedAt === 'string' && (value.observedThrough === null || typeof value.observedThrough === 'string') && ['partial', 'final'].includes(value.status)
    && record(value.coverage) && typeof value.coverage.complete === 'boolean' && strings(value.coverage.issues) && count(value.coverage.threadCount) && count(value.coverage.promptCount)
    && record(value.metrics) && value.metrics.humanActiveSeconds === null && (value.metrics.agentElapsedSeconds === null || Number.isFinite(value.metrics.agentElapsedSeconds) && value.metrics.agentElapsedSeconds >= 0)
    && typeof value.summary === 'string'
    && items(value.topics, item => typeof item.title === 'string' && typeof item.summary === 'string' && strings(item.evidenceIds))
    && items(value.prompts, item => ['id', 'threadId', 'threadTitle', 'text', 'at'].every(key => typeof item[key] === 'string'))
    && items(value.outcomes, item => typeof item.title === 'string' && Object.hasOwn(statuses, item.status) && Object.hasOwn(actors, item.actor) && strings(item.evidenceIds))
    && items(value.nextSteps, item => typeof item.text === 'string' && strings(item.evidenceIds))
    && items(value.sources, item => ['id', 'title', 'projectLabel'].every(key => typeof item[key] === 'string'))
    && (!Object.hasOwn(value, 'results') || Array.isArray(value.results) && value.results.length <= 256 && value.results.every(validActivityResult) && new Set(value.results.map(item => item.sourceWorkId)).size === value.results.length)
    && (!Object.hasOwn(value, 'evidence') || items(value.evidence, item => ['id', 'threadId', 'threadTitle', 'text', 'at'].every(key => typeof item[key] === 'string') && ['prompt', 'answer'].includes(item.kind)));
}

function dateLabel(day) {
  return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
}

function timeLabel(value, timezone) {
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) return '';
  try { return new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: timezone }).format(new Date(value)); }
  catch { return ''; }
}

function reportBody(report, opened, { awards, quiet, canLink, eligibleSince }) {
  if (!report) return '<p class="activity-empty muted">За этот день отчёт пока не собран.</p>';
  const { coverage, metrics } = report;
  const observed = timeLabel(report.observedThrough, report.timezone);
  const evidence = new Map(report.prompts.map(prompt => [prompt.id, { ...prompt, kind: 'prompt' }]));
  for (const item of report.evidence || []) evidence.set(item.id, item);
  const open = key => opened.has(key) ? ' open' : '';
  const reasons = (references, key) => {
    const ids = [...new Set(references)];
    if (!ids.length) return '';
    return `<details class="activity-evidence" data-activity-detail="${key}"${open(key)}><summary>Основания · ${ids.length}</summary>${ids.map(id => {
      const item = evidence.get(id);
      if (!item) return '<p class="activity-evidence-missing small-copy">Основание пока не загружено. Обнови дневник, чтобы получить источник.</p>';
      const at = timeLabel(item.at, report.timezone);
      const project = report.sources.find(source => source.id === item.threadId)?.projectLabel;
      return `<article class="activity-evidence-item"><h4>${escape(item.threadTitle || 'Диалог')}</h4><p class="small-copy">${item.kind === 'answer' ? 'Ответ агента' : 'Твой запрос'}${project ? ` · ${escape(project)}` : ''}${at ? ` · ${escape(at)}` : ''}</p><blockquote>${escape(item.text)}</blockquote></article>`;
    }).join('')}</details>`;
  };
  const byWork = new Map(awards.map(award => [award.sourceWorkId, award]));
  const resultAwards = (report.results || []).map(result => { const receipt = byWork.get(result.sourceWorkId); return { result, award: receipt?.mergedInto ? byWork.get(receipt.mergedInto) : receipt }; });
  const priority = ({ result, award }) => award?.status === 'active' ? result.status === 'eligible' ? 2 : 1 : 0;
  resultAwards.sort((left, right) => priority(right) - priority(left));
  const counted = new Set();
  for (const item of resultAwards) { item.duplicate = !!item.award && counted.has(item.award.sourceWorkId); if (item.award) counted.add(item.award.sourceWorkId); }
  const rewardTotal = resultAwards.filter(({ award, duplicate }) => !duplicate && award?.status === 'active' && !award.linkedCompletionKey).reduce((sum, { award }) => sum + award.xp, 0);
  const rewardStatus = (result, award, duplicate) => {
    if (duplicate) return 'Уже учтено в другом результате';
    if (award?.linkedCompletionKey) return 'Уже учтено в практике';
    if (award?.status === 'active') return award.sourceStatus === 'pending' ? 'Ранее начислено 10 XP, новая проверка не завершена' : 'Начислено 10 XP';
    if (award?.reason === 'before_profile' || result.status === 'eligible' && Date.parse(result.completedAt) < Date.parse(eligibleSince)) return 'До начала этого дела: без новых XP';
    if (award?.sourceStatus === 'pending') return 'Без автоматических XP: оснований недостаточно';
    if (award?.status === 'revoked') return award.grantedAt ? 'Награда отозвана после уточнения' : 'Результат пока не подтверждён';
    return result.status === 'eligible' ? 'Ожидает сохранения' : 'Без автоматических XP: оснований недостаточно';
  };
  const latest = report.outcomes.map((outcome, index) => ({ outcome, index, at: Math.max(0, ...outcome.evidenceIds.map(id => Date.parse(evidence.get(id)?.at) || 0)) }))
    .sort((left, right) => right.at - left.at || left.index - right.index).slice(0, 3);
  return `<div class="activity-report">
    ${!coverage.complete ? '<p class="activity-coverage small-copy">Сводка по доступным диалогам. Некоторые данные ещё не вошли в отчёт.</p>' : ''}
    <div class="activity-overview">
      <p class="activity-summary">${clip(report.summary, 260)}</p>
      ${latest.length ? `<section class="activity-overview-results" aria-label="Краткие результаты"><h3>Результаты</h3><ul>${latest.map(({ outcome }) => `<li>${clip(outcome.title, 180)}<small class="muted">${outcome.status === 'reported' && outcome.actor === 'user' ? 'Твой самоотчёт' : statuses[outcome.status]} · ${actors[outcome.actor]}</small></li>`).join('')}</ul></section>` : ''}
      ${!quiet && rewardTotal > 0 ? `<p class="activity-overview-xp">${rewardTotal} XP учтено за результаты</p>` : ''}
    </div>
    <details class="activity-details" data-activity-detail="day-details"${open('day-details')}><summary>Все результаты и подробности</summary>
    <p class="activity-meta small-copy">${coverage.threadCount} чатов · ${coverage.promptCount} запросов · ${observed ? `По данным на ${escape(observed)}` : 'Граница наблюдения пока неизвестна'}</p>
    <div class="activity-time"><p>Твоё активное время: <strong>не измерено</strong></p>${metrics.agentElapsedSeconds === null ? '' : `<p class="small-copy">Время агента: ${Math.round(metrics.agentElapsedSeconds / 60)} мин.</p>`}</div>
    ${!quiet && resultAwards.length ? `<details class="activity-rewards" data-activity-detail="rewards"${open('rewards')}><summary>XP за результаты · ${rewardTotal}</summary><p class="small-copy">10 общих XP за завершённый результат с доступным файлом. Повторное обновление не даёт опыт заново. Эти XP не меняют оценки навыков.</p><ul>${resultAwards.map(({ result, award, duplicate }) => `<li><p>${escape(result.title)}</p><strong class="activity-reward-status">${rewardStatus(result, award, duplicate)}</strong><small class="muted">${rewardActors[result.actor]}</small>${award?.proof ? `<small class="muted">Файл результата был доступен ${escape(timeLabel(award.proof.observedAt, report.timezone))}</small>` : ''}${canLink && !duplicate && award?.status === 'active' && !award.linkedCompletionKey ? `<button class="text-button" type="button" data-action="activity-link" data-work="${escape(result.sourceWorkId)}">Уже отмечено в практике</button>` : ''}${reasons(result.evidenceIds, `reward-${result.sourceWorkId}`)}</li>`).join('')}</ul></details>` : ''}
    <div class="activity-summary-full"><h3>Полный итог</h3><p>${escape(report.summary)}</p></div>
    ${report.topics.length ? `<section class="activity-topics" aria-label="Темы дня">${report.topics.map((topic, index) => `<article class="activity-topic"><h3>${escape(topic.title)}</h3><p>${escape(topic.summary)}</p>${reasons(topic.evidenceIds, `topic-${index}`)}</article>`).join('')}</section>` : ''}
    ${report.outcomes.length ? `<section class="activity-results"><h3>Что получилось</h3><p class="small-copy">Результаты диалогов и работы агента. Освоение навыков проверяется отдельной практикой.</p><ul>${report.outcomes.map((outcome, index) => `<li><p>${escape(outcome.title)}</p><small class="muted">${outcome.status === 'reported' && outcome.actor === 'user' ? 'Твой самоотчёт' : statuses[outcome.status]} · ${actors[outcome.actor]}</small>${reasons(outcome.evidenceIds, `outcome-${index}`)}</li>`).join('')}</ul></section>` : ''}
    ${report.nextSteps.length ? `<section class="activity-next"><h3>Следующие шаги</h3><ul>${report.nextSteps.map((step, index) => `<li><p>${escape(step.text)}</p>${reasons(step.evidenceIds, `next-${index}`)}</li>`).join('')}</ul></section>` : ''}
    ${report.prompts.length ? `<details class="activity-prompts" data-activity-detail="prompts"${open('prompts')}><summary>Промпты за день · ${coverage.promptCount}</summary><ol>${report.prompts.map(prompt => `<li><h4>${escape(prompt.threadTitle)}</h4><p>${escape(prompt.text)}</p></li>`).join('')}</ol></details>` : ''}
    </details>
  </div>`;
}

export function createActivityUI({ fetch = globalThis.fetch, redraw = () => {}, isVisible = () => true, onReport = async () => ({ ok: true }), awards = () => [], quiet = () => false, eligibleSince = () => null, onLink = null } = {}) {
  const entries = new Map();
  let selectedDay = null, generation = 0, disposed = false, token = null, timer = null, controller = null, pendingRead = null, pendingSync = null;
  const visible = () => !disposed && isVisible() && globalThis.document?.visibilityState !== 'hidden';
  const entryFor = day => {
    if (!entries.has(day)) entries.set(day, { report: null, loaded: false, loading: false, syncing: false, running: false, error: '', rewardError: '', lastError: null, polls: 0, paused: false, opened: new Set() });
    return entries.get(day);
  };
  const clearPoll = () => { if (timer !== null) clearTimeout(timer); timer = null; };
  const notify = () => { if (visible()) redraw(); };

  function select(day) {
    if (!isDay(day)) return false;
    if (selectedDay !== day) {
      if (selectedDay) { const previous = entryFor(selectedDay); previous.loading = false; previous.syncing = false; }
      selectedDay = day;
      generation++;
      clearPoll();
      controller?.abort();
      controller = null; pendingRead = null; pendingSync = null;
    }
    return true;
  }

  function schedule(day) {
    clearPoll();
    const entry = entryFor(day);
    if (!entry.running || selectedDay !== day || !visible()) return;
    if (entry.polls >= maxPolls) { entry.paused = true; notify(); return; }
    timer = setTimeout(() => {
      timer = null;
      if (selectedDay !== day || !visible()) return;
      entry.polls++;
      void read(day, true);
    }, pollDelay);
  }

  async function read(day, force = false) {
    if (!visible() || !select(day)) return;
    if (pendingRead) return pendingRead;
    const entry = entryFor(day);
    if (entry.loaded && !force) return;
    const currentGeneration = generation;
    const currentController = new AbortController();
    controller = currentController;
    entry.loading = true;
    entry.error = '';
    const operation = Promise.resolve().then(async () => {
      try {
        const response = await fetch(`/api/activity/report?day=${encodeURIComponent(day)}`, { cache: 'no-store', credentials: 'same-origin', signal: currentController.signal });
        if (!response.ok) throw new Error('Unavailable report');
        const data = await response.json();
        if (!record(data) || data.ok !== true || !validActivityReport(data.report, day) || !record(data.sync) || typeof data.sync.running !== 'boolean' || !(data.sync.lastSuccessAt === null || typeof data.sync.lastSuccessAt === 'string') || !(data.sync.lastError === null || typeof data.sync.lastError === 'string')) throw new Error('Invalid report');
        if (disposed || generation !== currentGeneration || selectedDay !== day) return;
        const receivedToken = response.headers?.get('X-Activity-Token');
        if (receivedToken) token = receivedToken;
        const staleReport = entry.report && data.report && entry.report.id === data.report.id && entry.report.sourceScopeKey === data.report.sourceScopeKey && data.report.revision < entry.report.revision;
        if (!staleReport) entry.report = data.report;
        entry.running = data.sync.running;
        entry.lastError = data.sync.lastError;
        entry.loaded = true;
        if (!entry.running) { entry.polls = 0; entry.paused = false; }
        if (!staleReport) entry.rewardError = '';
        if (!staleReport && data.report?.results?.length) {
          try {
            const applied = await onReport(data.report);
            if (applied?.ok === false) throw new Error('Awards not saved');
          } catch { entry.rewardError = 'Награды пока не сохранены. Повторное обновление безопасно.'; }
        }
      } catch (error) {
        if (disposed || generation !== currentGeneration || selectedDay !== day || error?.name === 'AbortError') return;
        entry.loaded = true;
        entry.error = 'Не удалось получить дневник. Повтори обновление; прежний отчёт сохранён.';
        if (entry.running) entry.paused = true;
      } finally {
        if (!disposed && generation === currentGeneration && selectedDay === day) {
          entry.loading = false;
          if (pendingRead === operation) pendingRead = null;
          if (controller === currentController) controller = null;
          notify();
          if (!entry.error) schedule(day);
        }
      }
    });
    pendingRead = operation;
    notify();
    return operation;
  }

  function load(day, { force = false } = {}) {
    const changing = selectedDay !== day;
    if ((force || changing) && isDay(day)) { const entry = entryFor(day); entry.polls = 0; entry.paused = false; }
    return read(day, force || changing);
  }

  async function refresh(day = selectedDay) {
    if (!visible() || !select(day)) return;
    if (pendingSync) return pendingSync;
    const entry = entryFor(day);
    if (entry.rewardError) return read(day, true);
    if (entry.running) { entry.polls = 0; entry.paused = false; return read(day, true); }
    const currentGeneration = generation;
    entry.syncing = true;
    entry.error = '';
    clearPoll();
    const operation = Promise.resolve().then(async () => {
      try {
        if (pendingRead) await pendingRead;
        if (!token) await read(day, true);
        if (disposed || generation !== currentGeneration || selectedDay !== day) return;
        if (entry.running) return;
        if (!token) throw new Error('Missing session');
        const currentController = new AbortController();
        controller = currentController;
        const response = await fetch('/api/activity/sync', { method: 'POST', cache: 'no-store', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-Activity-Token': token }, body: JSON.stringify({ day }), signal: currentController.signal });
        if (response.status !== 202) throw new Error('Sync unavailable');
        const data = await response.json();
        if (!record(data) || data.ok !== true || !record(data.sync) || data.sync.running !== true) throw new Error('Invalid sync');
        if (disposed || generation !== currentGeneration || selectedDay !== day) return;
        entry.running = true; entry.lastError = null; entry.polls = 0; entry.paused = false;
      } catch (error) {
        if (disposed || generation !== currentGeneration || selectedDay !== day || error?.name === 'AbortError') return;
        entry.error = 'Не удалось обновить дневник. Прежний отчёт сохранён; попробуй ещё раз.';
      } finally {
        if (!disposed && generation === currentGeneration && selectedDay === day) {
          entry.syncing = false;
          if (pendingSync === operation) pendingSync = null;
          controller = null;
          notify();
          if (!entry.error) schedule(day);
        }
      }
    });
    pendingSync = operation;
    notify();
    return operation;
  }

  function render(day) {
    if (disposed || !select(day)) return '';
    const entry = entryFor(day);
    const busy = entry.syncing || entry.running && !entry.paused;
    const status = entry.syncing ? 'Запускаем обновление.' : entry.paused ? 'Сбор отчёта ещё идёт. Проверь обновление позже.' : entry.running ? 'Дневник обновляется автоматически. Можно продолжать работу.' : entry.loading ? 'Загружаем дневник.' : entry.report?.coverage.complete === false ? 'Дневник собран частично. Некоторые сообщения ещё не вошли в разбор.' : entry.report?.status === 'partial' ? 'Промежуточный итог дня. Новые диалоги появятся после обновления.' : entry.report ? 'Итог по сохранённым диалогам.' : 'Дневник собирается из твоих диалогов с ИИ.';
    const syncError = clip(entry.lastError, 500);
    return `<section class="activity-screen panel" aria-labelledby="activity-heading" aria-busy="${entry.loading || busy}"><header class="activity-header"><div><h2 id="activity-heading">Итог диалогов с ИИ</h2><p class="small-copy">${escape(dateLabel(day))} · По диалогам с ИИ</p></div><button class="text-button" type="button" data-action="activity-refresh"${busy || entry.loading ? ' disabled' : ''}>${entry.paused ? 'Проверить обновление' : 'Обновить дневник'}</button></header><p class="activity-status small-copy" role="status">${status}</p>${entry.error ? `<p class="activity-error" role="alert">${escape(entry.error)}</p>` : entry.lastError ? `<p class="activity-error" role="alert">${syncError}</p>` : ''}${entry.rewardError ? `<p class="activity-error" role="alert">${escape(entry.rewardError)}</p>` : ''}${entry.loading && !entry.report ? '' : reportBody(entry.report, entry.opened, { awards: awards(), quiet: quiet(), canLink: typeof onLink === 'function', eligibleSince: eligibleSince() })}</section>`;
  }

  const resume = () => {
    if (!selectedDay || !visible() || pendingSync) return;
    const entry = entryFor(selectedDay);
    entry.polls = 0; entry.paused = false;
    void read(selectedDay, true);
  };
  const onVisibility = () => { if (visible()) resume(); else clearPoll(); };
  const onToggle = event => {
    const target = event.target;
    if (!selectedDay || !target.isConnected || !target.matches?.('details[data-activity-detail]') || !target.closest('.activity-screen')) return;
    const opened = entryFor(selectedDay).opened;
    if (target.open) opened.add(target.dataset.activityDetail); else opened.delete(target.dataset.activityDetail);
  };
  globalThis.window?.addEventListener('focus', resume);
  globalThis.document?.addEventListener('visibilitychange', onVisibility);
  globalThis.document?.addEventListener('toggle', onToggle, true);

  return {
    render, load, refresh,
    handleAction(action, sourceWorkId) {
      if (action === 'activity-link' && typeof onLink === 'function' && entryFor(selectedDay).report?.results?.some(result => result.sourceWorkId === sourceWorkId)) { void onLink(sourceWorkId); return true; }
      if (action !== 'activity-refresh') return false;
      void refresh(); return true;
    },
    dispose() {
      disposed = true; generation++; clearPoll(); controller?.abort();
      globalThis.window?.removeEventListener('focus', resume);
      globalThis.document?.removeEventListener('visibilitychange', onVisibility);
      globalThis.document?.removeEventListener('toggle', onToggle, true);
      entries.clear(); token = null;
    },
  };
}
