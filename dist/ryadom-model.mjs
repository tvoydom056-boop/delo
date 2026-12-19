export const RYADOM_DEFAULTS = Object.freeze({
  videoId: 'qk_c8PNXZXw',
  task: '',
  taskId: null,
  note: 'Побудь здесь. Сделай один шаг.',
  workMinutes: 25,
  breakMinutes: 5,
  theme: 'charcoal',
  compact: false,
  open: true,
  muted: true,
});

export function parseVideoId(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(text)) return text;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const host = url.hostname.toLowerCase();
    let id;
    if (host === 'youtu.be') {
      id = url.pathname.split('/')[1];
    } else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'www.youtube-nocookie.com'].includes(host)) {
      if (url.pathname === '/watch') id = url.searchParams.get('v');
      else if (/^\/(shorts|live|embed)\//.test(url.pathname)) id = url.pathname.split('/')[2];
    }
    return typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  } catch {
    return null;
  }
}

export function cleanRyadomSettings(input = {}, previous = RYADOM_DEFAULTS) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Некорректный формат настроек «Рядом».');
  }
  const result = { ...RYADOM_DEFAULTS, ...previous };

  if (Object.hasOwn(input, 'videoId')) {
    const id = parseVideoId(input.videoId);
    if (!id) throw new Error('Вставь ссылку на ролик YouTube.');
    result.videoId = id;
  }

  for (const [key, limit] of [
    ['task', 240],
    ['note', 240],
  ]) {
    if (Object.hasOwn(input, key)) {
      if (typeof input[key] !== 'string') throw new Error('В поле нужен текст.');
      result[key] = input[key].trim().slice(0, limit);
    }
  }

  if (Object.hasOwn(input, 'taskId')) {
    if (input.taskId === null || input.taskId === '') {
      result.taskId = null;
    } else if (typeof input.taskId === 'string') {
      result.taskId = input.taskId.trim().slice(0, 100) || null;
    } else {
      throw new Error('Некорректный идентификатор задачи.');
    }
  }

  for (const [key, min, max] of [
    ['workMinutes', 1, 120],
    ['breakMinutes', 1, 60],
  ]) {
    if (Object.hasOwn(input, key)) {
      const n = Number(input[key]);
      if (!Number.isInteger(n) || n < min || n > max) {
        throw new Error(`Допустимое значение: ${min}-${max}.`);
      }
      result[key] = n;
    }
  }

  if (Object.hasOwn(input, 'theme')) {
    if (!['charcoal', 'paper'].includes(input.theme)) {
      throw new Error('Выбери тему из списка.');
    }
    result.theme = input.theme;
  }

  for (const key of ['compact', 'open', 'muted']) {
    if (Object.hasOwn(input, key)) {
      if (typeof input[key] !== 'boolean') {
        throw new Error('Неверное значение настройки.');
      }
      result[key] = input[key];
    }
  }

  return result;
}

export function durationMsForMode(settings, mode) {
  return (mode === 'break' ? settings.breakMinutes : settings.workMinutes) * 60000;
}

export function freshTimer(settings, mode = 'work', completedWork = 0) {
  const durationMs = durationMsForMode(settings, mode);
  return {
    mode,
    status: 'idle',
    durationMs,
    remainingMs: durationMs,
    deadline: null,
    completedWork,
  };
}

export function restoreTimer(value, settings) {
  if (
    !value ||
    !['work', 'break'].includes(value.mode) ||
    !['idle', 'running', 'paused', 'complete'].includes(value.status)
  ) {
    return freshTimer(settings);
  }
  if (!Number.isFinite(value.durationMs) || value.durationMs < 60000 || value.durationMs > 7200000) {
    return freshTimer(settings);
  }
  if (!Number.isFinite(value.remainingMs) || value.remainingMs < 0 || value.remainingMs > value.durationMs) {
    return freshTimer(settings);
  }
  if (value.status === 'running' && !Number.isFinite(value.deadline)) {
    return freshTimer(settings);
  }
  return {
    mode: value.mode,
    status: value.status,
    durationMs: value.durationMs,
    remainingMs: value.remainingMs,
    deadline: value.status === 'running' ? value.deadline : null,
    completedWork: Number.isSafeInteger(value.completedWork) && value.completedWork >= 0 ? value.completedWork : 0,
  };
}

export function remainingMs(timer, now = Date.now()) {
  if (!timer) return 0;
  return timer.status === 'running'
    ? Math.min(timer.durationMs, Math.max(0, timer.deadline - now))
    : timer.remainingMs;
}

export function settleTimer(timer, now = Date.now()) {
  if (!timer || timer.status !== 'running' || timer.deadline > now) return timer;
  return {
    ...timer,
    status: 'complete',
    remainingMs: 0,
    deadline: null,
    completedWork: timer.completedWork + (timer.mode === 'work' ? 1 : 0),
  };
}

export function changeTimer(timer, action, settings, now = Date.now()) {
  const current = settleTimer(timer, now);
  if (action === 'reset') return freshTimer(settings, current.mode, current.completedWork);
  if (action === 'work' || action === 'break') {
    return action === current.mode ? current : freshTimer(settings, action, current.completedWork);
  }
  if (action === 'start') {
    const start = current.status === 'complete' ? freshTimer(settings, current.mode, current.completedWork) : current;
    if (start.status === 'running') return start;
    return { ...start, status: 'running', deadline: now + start.remainingMs };
  }
  if (action === 'pause') {
    if (current.status !== 'running') return current;
    return { ...current, status: 'paused', remainingMs: remainingMs(current, now), deadline: null };
  }
  if (action !== 'toggle') throw new Error('Неизвестное действие таймера.');
  if (current.status === 'running') {
    return { ...current, status: 'paused', remainingMs: remainingMs(current, now), deadline: null };
  }
  const start = current.status === 'complete' ? freshTimer(settings, current.mode, current.completedWork) : current;
  return { ...start, status: 'running', deadline: now + start.remainingMs };
}

export function formatTimerClock(ms) {
  const seconds = Math.ceil(Math.max(0, ms) / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
