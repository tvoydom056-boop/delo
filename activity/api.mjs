import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createActivityService } from './service.mjs';
import { localDay, validDay } from './dates.mjs';

const SESSION_GAP_MS = 20 * 60 * 1000;
const SESSION_TAIL_MIN = 5;

function formatHm(ms, timeZone) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(ms));
  const h = parts.find((p) => p.type === 'hour')?.value || '00';
  const m = parts.find((p) => p.type === 'minute')?.value || '00';
  return `${h}:${m}`;
}

export function estimateActiveTime(report) {
  const day = report?.date;
  const tz = report?.timezone || 'Asia/Baku';
  if (!day) return { activeMinutes: 0, sessionCount: 0, sessions: [] };

  const stamps = [];
  const sources = [...(report.prompts || []), ...(report.evidence || [])];
  for (const item of sources) {
    if (!item?.at) continue;
    const ms = Date.parse(item.at);
    if (!Number.isFinite(ms)) continue;
    if (localDay(new Date(ms), tz) === day) stamps.push(ms);
  }
  stamps.sort((a, b) => a - b);

  if (!stamps.length) {
    const agentMin = Math.round(((report.metrics?.agentElapsedSeconds || 0) / 60));
    return { activeMinutes: agentMin > 0 ? agentMin : 0, sessionCount: agentMin > 0 ? 1 : 0, sessions: [] };
  }

  const rawSessions = [];
  for (const ms of stamps) {
    const last = rawSessions.at(-1);
    if (!last || ms - last.end > SESSION_GAP_MS) {
      rawSessions.push({ start: ms, end: ms, events: 1 });
    } else {
      last.end = ms;
      last.events += 1;
    }
  }

  let activeMinutes = 0;
  const sessions = rawSessions.map((s) => {
    const spanMin = (s.end - s.start) / 60000;
    const minutes = Math.max(SESSION_TAIL_MIN, Math.round(spanMin + SESSION_TAIL_MIN));
    activeMinutes += minutes;
    return {
      start: formatHm(s.start, tz),
      end: formatHm(s.end, tz),
      minutes,
    };
  });

  return { activeMinutes, sessionCount: sessions.length, sessions };
}

function estimateDayScore(report) {
  if (Number.isInteger(report?.dayScore) && report.dayScore >= 1 && report.dayScore <= 10) {
    return { score: report.dayScore, reason: report.dayScoreReason || '', estimated: false };
  }
  const outcomes = report?.outcomes || [];
  const results = report?.results || [];
  const topics = report?.topics || [];
  const nextSteps = report?.nextSteps || [];
  const totalOut = Math.max(outcomes.length, results.length);
  const userOut = outcomes.filter((o) => o.actor === 'user' || o.actor === 'joint').length;
  let score = 3;
  if (totalOut >= 1) score += 2;
  if (totalOut >= 4) score += 1;
  if (totalOut >= 10) score += 1;
  if (userOut >= 1) score += 1;
  if (topics.length >= 2 && topics.length <= 5) score += 1;
  if (report?.status === 'final' && report?.coverage?.complete !== false) score += 1;
  if (nextSteps.length > totalOut + 3) score -= 1;
  score = Math.max(1, Math.min(10, score));
  const reason = `Предварительная оценка по сохранённому отчёту (${totalOut} рез., ${topics.length} тем). Нажми «Обновить» для развёрнутой оценки ИИ.`;
  return { score, reason, estimated: true };
}

function json(response, status, data, token) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'same-origin', ...(token ? { 'X-Activity-Token': token } : {}) });
  response.end(JSON.stringify(data));
}

export function createActivityApi(options = {}) {
  let service = options.service || null;
  const token = randomBytes(32).toString('hex');
  const getService = () => service || (service = createActivityService(options));

  async function handle(request, response, pathname) {
    if (!pathname.startsWith('/api/activity/')) return false;
    const host = request.headers.host || '';
    const port = request.socket.localPort;
    const validHost = host === `127.0.0.1:${port}` || host === `localhost:${port}`;
    const origin = request.headers.origin;
    if (!validHost || (origin && origin !== `http://${host}`) || ['cross-site', 'same-site'].includes(request.headers['sec-fetch-site'])) { json(response, 403, { ok: false, message: 'Доступ к локальному дневнику запрещён.' }); return true; }
    if (pathname !== '/api/activity/report' && pathname !== '/api/activity/sync' && pathname !== '/api/activity/list') { json(response, 404, { ok: false }); return true; }
    const url = new URL(request.url, `http://${host}`);
    if (pathname === '/api/activity/list') {
      if (request.method !== 'GET') { json(response, 405, { ok: false }); return true; }
      try {
        const current = getService();
        const reports = current.listReports().map((r) => {
          const rating = estimateDayScore(r);
          const time = estimateActiveTime(r);
          return {
            date: r.date,
            status: r.status,
            summary: r.summary || '',
            topics: r.topics || [],
            outcomes: r.outcomes || [],
            results: r.results || [],
            nextSteps: r.nextSteps || [],
            dayScore: rating.score,
            dayScoreReason: rating.reason,
            dayScoreEstimated: rating.estimated,
            activeMinutes: time.activeMinutes,
            sessionCount: time.sessionCount,
            activeSessions: time.sessions,
            promptCount: r.coverage?.promptCount ?? r.prompts?.length ?? 0,
            threadCount: r.coverage?.threadCount ?? r.sources?.length ?? 0,
            complete: r.coverage?.complete !== false,
            generatedAt: r.generatedAt || null,
          };
        });
        json(response, 200, { ok: true, reports }, token);
      } catch { json(response, 503, { ok: false, message: 'Локальный дневник пока недоступен.' }); }
      return true;
    }
    let day = url.searchParams.get('day');
    if (pathname.endsWith('/report')) {
      if (request.method !== 'GET') { json(response, 405, { ok: false }); return true; }
      try {
        const current = getService();
        day ||= localDay(new Date(), current.config.timezone);
        if (!validDay(day)) { json(response, 400, { ok: false, message: 'Некорректная дата.' }); return true; }
        if (options.auto !== false) current.ensure(day);
        json(response, 200, { ok: true, report: current.report(day), sync: current.status(day) }, token);
      } catch { json(response, 503, { ok: false, message: 'Локальный дневник пока недоступен.' }); }
      return true;
    }
    if (request.method !== 'POST') { json(response, 405, { ok: false }); return true; }
    const supplied = request.headers['x-activity-token'];
    if (typeof supplied !== 'string' || !/^[0-9a-f]{64}$/.test(supplied) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(token))) { request.resume(); json(response, 403, { ok: false, message: 'Обнови страницу перед синхронизацией.' }); return true; }
    if (String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase() !== 'application/json') { request.resume(); json(response, 415, { ok: false }); return true; }
    let raw = '';
    try {
      for await (const chunk of request) { raw += chunk.toString('utf8'); if (Buffer.byteLength(raw) > 1024) { json(response, 413, { ok: false }); return true; } }
      const body = JSON.parse(raw);
      if (!body || Object.keys(body).some(key => key !== 'day') || !validDay(body.day)) { json(response, 400, { ok: false }); return true; }
      const current = getService();
      void current.sync(body.day).catch(() => {});
      json(response, 202, { ok: true, sync: current.status(body.day) });
    } catch { json(response, 400, { ok: false, message: 'Не удалось прочитать запрос.' }); }
    return true;
  }

  return {
    handle,
    listReports() {
      try { return getService().listReports(); } catch { return []; }
    },
    start() { getService().start(); },
    async close() { await service?.close(); },
  };
}
