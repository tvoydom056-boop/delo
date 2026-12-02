import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createActivityService } from './service.mjs';
import { localDay, validDay } from './dates.mjs';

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
    if (pathname !== '/api/activity/report' && pathname !== '/api/activity/sync') { json(response, 404, { ok: false }); return true; }
    const url = new URL(request.url, `http://${host}`);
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

  return { handle, start() { getService().start(); }, async close() { await service?.close(); } };
}
