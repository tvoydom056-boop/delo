import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createTrackerStore, buildView, localDay, DEFAULT_SETTINGS } from './server/tracker-store.mjs';
import { createRyadomStore } from './server/ryadom-store.mjs';
import { createScreenTracker } from './server/screen-tracker.mjs';
import { evaluateFocusGate } from './server/screen-classifier.mjs';
import { createActivityApi, estimateActiveTime } from './activity/api.mjs';
import { createVoiceApi } from './voice-server.mjs';
import { structureVoiceText, applyVoicePlan } from './server/voice-ai.mjs';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
};

const MAX_BODY_BYTES = 2 * 1024 * 1024;

function isOutside(root, file) {
  const rel = path.relative(root, file);
  return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
}

function sendJson(response, status, payload) {
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(payload));
}

async function readJsonBody(request) {
  let raw = '';
  for await (const chunk of request) {
    raw += chunk.toString('utf8');
    if (Buffer.byteLength(raw) > MAX_BODY_BYTES) {
      throw Object.assign(new Error('Слишком большой запрос.'), { status: 413 });
    }
  }
  if (!raw.trim()) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw Object.assign(new Error('Некорректный JSON в запросе.'), { status: 400 });
  }
}

function isLocalAllowed(request) {
  const host = request.headers.host || '';
  const port = request.socket.localPort;
  const okHost = host === `127.0.0.1:${port}` || host === `localhost:${port}`;
  const origin = request.headers.origin;
  const okOrigin = !origin || origin === `http://${host}`;
  const secFetch = request.headers['sec-fetch-site'];
  const okFetch = !secFetch || secFetch === 'same-origin' || secFetch === 'none';
  return okHost && okOrigin && okFetch;
}

export function createServer({
  directory = fileURLToPath(new URL('./dist/', import.meta.url)),
  store = createTrackerStore(),
  ryadomStore = createRyadomStore(),
  screenTracker = null,
  enableScreenTracker = false,
  ryadomExePath = process.env.RYADOM_EXE || 'C:\\Users\\daatva\\Desktop\\gogins\\release\\StudyWindow\\Рядом.exe',
  ryadomLauncher = null,
  activityOptions = {},
  voiceOptions = {},
  voiceAiOptions = {},
  enableActivity = true,
  watchIntervalMs = 1500,
} = {}) {
  const root = path.resolve(directory);
  const activity = enableActivity ? createActivityApi(activityOptions) : null;
  const voice = createVoiceApi(voiceOptions);
  const clients = new Set();
  let lastMtime = 0;

  function writeRyadomCommand(cmd) {
    const cmdPath = path.join(path.dirname(store.filePath), 'ryadom-command.json');
    fs.mkdirSync(path.dirname(cmdPath), { recursive: true });
    const tmp = `${cmdPath}.tmp.${process.pid}.${Date.now()}`;
    fs.writeFileSync(tmp, `${JSON.stringify(cmd, null, 2)}\n`, 'utf8');
    try { fs.renameSync(tmp, cmdPath); }
    catch { fs.writeFileSync(cmdPath, `${JSON.stringify(cmd, null, 2)}\n`, 'utf8'); try { fs.unlinkSync(tmp); } catch {} }
  }

  function spawnRyadomDesktop() {
    if (typeof ryadomLauncher === 'function') {
      void ryadomLauncher({ exePath: ryadomExePath, body: { focusGate: true } });
      return true;
    }
    if (ryadomExePath && fs.existsSync(ryadomExePath)) {
      const child = spawn(ryadomExePath, [], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
      return true;
    }
    return false;
  }

  const screen = screenTracker || createScreenTracker({
    getSettings: () => store.readState().settings,
    getTimeZone: () => store.readState().timezone,
    onGateBlocked: ({ app: blockedApp, gate, id }) => {
      writeRyadomCommand({
        id,
        action: 'focus-gate',
        blockedApp,
        focusMinutes: gate.focusMinutes,
        targetMinutes: gate.targetMinutes,
        remainingMinutes: gate.remainingMinutes,
        ts: Date.now(),
      });
      spawnRyadomDesktop();
    },
  });

  function activityDayMeta() {
    const screenMinutes = screen.getScreenFocusMinutesByDay();
    if (!activity) return { activityCounts: {}, activityMinutes: {}, screenMinutes };
    const activityCounts = {};
    const activityMinutes = {};
    for (const r of activity.listReports()) {
      const n = (r.results?.length || 0) + (r.topics?.length || 0);
      if (r.date && n > 0) activityCounts[r.date] = Math.max(1, n);
      const t = estimateActiveTime(r);
      if (r.date && t.activeMinutes > 0) activityMinutes[r.date] = t.activeMinutes;
    }
    return { activityCounts, activityMinutes, screenMinutes };
  }

  function currentFocusGate(state, day) {
    const targetDay = day || localDay(new Date(), state.timezone, state.settings?.dayCutoffHour ?? DEFAULT_SETTINGS.dayCutoffHour);
    const screenDay = screen.getDayReport(targetDay);
    return {
      screenDay,
      focusGate: evaluateFocusGate({
        settings: state.settings,
        screenDay,
        today: targetDay,
      }),
    };
  }

  function snapshotPayload() {
    const state = store.readState();
    return { state, view: buildView(state, new Date(), activityDayMeta()) };
  }

  function enrichResult(result) {
    return {
      ...result,
      view: buildView(result.state, new Date(), activityDayMeta()),
    };
  }

  function readMtime() {
    try {
      return fs.statSync(store.filePath).mtimeMs;
    } catch {
      return 0;
    }
  }

  function broadcastUpdate() {
    lastMtime = readMtime();
    const payload = `event: update\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`;
    for (const res of clients) {
      try {
        res.write(payload);
      } catch {
        clients.delete(res);
      }
    }
  }

  lastMtime = readMtime();
  const poller = watchIntervalMs > 0
    ? setInterval(() => {
        if (!clients.size) return;
        const nextMtime = readMtime();
        if (nextMtime !== lastMtime) {
          broadcastUpdate();
        }
      }, watchIntervalMs)
    : null;
  if (poller?.unref) poller.unref();

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      const pathname = decodeURIComponent(url.pathname);

      if (activity && (await activity.handle(request, response, pathname))) {
        return;
      }

      if (await voice(request, response, pathname)) {
        return;
      }

      if (pathname.startsWith('/api/')) {
        if (!isLocalAllowed(request)) {
          return sendJson(response, 403, { ok: false, error: 'Доступ разрешён только локально.' });
        }

        if (pathname === '/api/events' && request.method === 'GET') {
          response.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            Connection: 'keep-alive',
          });
          response.write('retry: 3000\n\n');
          clients.add(response);
          request.on('close', () => clients.delete(response));
          return;
        }

        if (pathname === '/api/tracker' && request.method === 'GET') {
          return sendJson(response, 200, { ok: true, ...snapshotPayload() });
        }

        if (pathname === '/api/export' && request.method === 'GET') {
          const { state } = store.getSnapshot();
          response.writeHead(200, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Disposition': 'attachment; filename="lichnoe-delo-backup.json"',
            'Cache-Control': 'no-store',
          });
          response.end(`${JSON.stringify(state, null, 2)}\n`);
          return;
        }

        if (pathname === '/api/import' && request.method === 'POST') {
          const body = await readJsonBody(request);
          const result = enrichResult(store.importData(body));
          broadcastUpdate();
          return sendJson(response, 200, { ok: true, ...result });
        }

        // Goals
        if (pathname === '/api/goals' && request.method === 'POST') {
          const body = await readJsonBody(request);
          const result = enrichResult(store.addGoal(body));
          broadcastUpdate();
          return sendJson(response, 201, { ok: true, ...result });
        }
        const goalMatch = pathname.match(/^\/api\/goals\/([^/]+)$/);
        if (goalMatch) {
          const id = decodeURIComponent(goalMatch[1]);
          if (request.method === 'PATCH') {
            const body = await readJsonBody(request);
            const result = enrichResult(store.updateGoal(id, body));
            broadcastUpdate();
            return sendJson(response, 200, { ok: true, ...result });
          }
          if (request.method === 'DELETE') {
            const result = enrichResult(store.deleteGoal(id));
            broadcastUpdate();
            return sendJson(response, 200, { ok: true, ...result });
          }
        }

        // Tasks
        if (pathname === '/api/tasks' && request.method === 'POST') {
          const body = await readJsonBody(request);
          const result = enrichResult(store.addTask(body));
          broadcastUpdate();
          return sendJson(response, 201, { ok: true, ...result });
        }
        const taskMatch = pathname.match(/^\/api\/tasks\/([^/]+)$/);
        if (taskMatch) {
          const id = decodeURIComponent(taskMatch[1]);
          if (request.method === 'PATCH') {
            const body = await readJsonBody(request);
            const result = enrichResult(store.updateTask(id, body));
            broadcastUpdate();
            return sendJson(response, 200, { ok: true, ...result });
          }
          if (request.method === 'DELETE') {
            const result = enrichResult(store.deleteTask(id));
            broadcastUpdate();
            return sendJson(response, 200, { ok: true, ...result });
          }
        }

        // Entries
        if (pathname === '/api/entries' && request.method === 'POST') {
          const body = await readJsonBody(request);
          const result = enrichResult(store.addEntry(body));
          broadcastUpdate();
          return sendJson(response, 201, { ok: true, ...result });
        }
        const entryMatch = pathname.match(/^\/api\/entries\/([^/]+)$/);
        if (entryMatch) {
          const id = decodeURIComponent(entryMatch[1]);
          if (request.method === 'PATCH') {
            const body = await readJsonBody(request);
            const result = enrichResult(store.updateEntry(id, body));
            broadcastUpdate();
            return sendJson(response, 200, { ok: true, ...result });
          }
          if (request.method === 'DELETE') {
            const result = enrichResult(store.deleteEntry(id));
            broadcastUpdate();
            return sendJson(response, 200, { ok: true, ...result });
          }
        }

        // Ryadom focus companion state & timer
        if (pathname === '/api/ryadom' && request.method === 'GET') {
          return sendJson(response, 200, { ok: true, ryadom: ryadomStore.getState() });
        }
        if (pathname === '/api/ryadom/settings' && request.method === 'PATCH') {
          const body = await readJsonBody(request);
          const ryadom = ryadomStore.saveSettings(body);
          return sendJson(response, 200, { ok: true, ryadom });
        }
        if (pathname === '/api/ryadom/timer' && request.method === 'POST') {
          const body = await readJsonBody(request);
          const ryadom = ryadomStore.timerAction(body.action, body);
          return sendJson(response, 200, { ok: true, ryadom });
        }
        if (pathname === '/api/ryadom/launch' && request.method === 'POST') {
          const body = await readJsonBody(request);
          let ryadom = ryadomStore.getState();
          if (body.startTimer) {
            ryadom = ryadomStore.timerAction('start-task', {
              task: body.task || 'Фокус-блок',
              taskId: body.taskId ?? null,
              minutes: body.minutes ?? null,
            });
          } else if (typeof body.task === 'string' && body.task.trim()) {
            ryadom = ryadomStore.saveSettings({
              task: body.task.trim(),
              taskId: body.taskId ?? null,
            });
          }
          if (body.startTimer || (typeof body.task === 'string' && body.task.trim())) {
            const cmdPath = path.join(path.dirname(store.filePath), 'ryadom-command.json');
            fs.mkdirSync(path.dirname(cmdPath), { recursive: true });
            const cmd = {
              id: crypto.randomUUID(),
              action: body.startTimer ? 'start-task' : 'focus',
              task: body.task || ryadom.settings.task || '',
              taskId: body.taskId ?? ryadom.settings.taskId ?? null,
              minutes: body.minutes ?? null,
              ts: Date.now(),
            };
            const tmp = `${cmdPath}.tmp.${process.pid}.${Date.now()}`;
            fs.writeFileSync(tmp, `${JSON.stringify(cmd, null, 2)}\n`, 'utf8');
            try { fs.renameSync(tmp, cmdPath); } catch { fs.writeFileSync(cmdPath, `${JSON.stringify(cmd, null, 2)}\n`, 'utf8'); try { fs.unlinkSync(tmp); } catch {} }
          }
          if (typeof ryadomLauncher === 'function') {
            await ryadomLauncher({ exePath: ryadomExePath, body });
            return sendJson(response, 200, { ok: true, launched: 'desktop', ryadom });
          }
          if (ryadomExePath && fs.existsSync(ryadomExePath)) {
            const child = spawn(ryadomExePath, [], {
              detached: true,
              stdio: 'ignore',
              windowsHide: false,
            });
            child.unref();
            return sendJson(response, 200, { ok: true, launched: 'desktop', ryadom });
          }
          return sendJson(response, 200, { ok: true, launched: 'web', url: '/ryadom.html', ryadom });
        }

        // Screen auto-tracking, category rules & Focus Gate
        if (pathname === '/api/screen' && request.method === 'GET') {
          const state = store.readState();
          const dayParam = url.searchParams.get('day') || null;
          const { screenDay, focusGate } = currentFocusGate(state, dayParam);
          return sendJson(response, 200, {
            ok: true,
            screen: screenDay,
            rules: screen.getRules(),
            focusGate,
          });
        }
        if (pathname === '/api/screen/days' && request.method === 'GET') {
          return sendJson(response, 200, { ok: true, days: screen.listDaysSummary() });
        }
        if (pathname === '/api/screen/weekly' && request.method === 'GET') {
          const dayParam = url.searchParams.get('day') || null;
          return sendJson(response, 200, { ok: true, weekly: screen.getWeeklySummary(dayParam) });
        }
        if (pathname === '/api/screen/rules' && request.method === 'PATCH') {
          const body = await readJsonBody(request);
          const updated = screen.setFocusOverrideTitles(body.focusOverrideTitles);
          broadcastUpdate();
          return sendJson(response, 200, { ok: true, ...updated });
        }
        if (pathname === '/api/screen/rule' && request.method === 'PATCH') {
          const body = await readJsonBody(request);
          const updated = screen.setRule(body.app, body.category);
          const state = store.readState();
          const { screenDay, focusGate } = currentFocusGate(state, body.day || null);
          broadcastUpdate();
          return sendJson(response, 200, {
            ok: true,
            ...updated,
            screen: screenDay,
            focusGate,
          });
        }
        if (pathname === '/api/settings' && request.method === 'PATCH') {
          const body = await readJsonBody(request);
          const stateBefore = store.readState();
          const today = localDay(
            new Date(),
            stateBefore.timezone,
            body.dayCutoffHour ?? stateBefore.settings?.dayCutoffHour ?? DEFAULT_SETTINGS.dayCutoffHour
          );
          const patch = { ...body };
          if (body.unlockToday === true) {
            patch.focusGateUnlockedDay = today;
          } else if (body.relockToday === true) {
            patch.focusGateUnlockedDay = null;
            patch.focusGateStudyPassUntil = null;
            patch.focusGateStudyTopic = '';
          }
          if (Number(body.studyPassMinutes) > 0) {
            const mins = Math.min(60, Math.max(1, Math.round(Number(body.studyPassMinutes))));
            patch.focusGateStudyPassUntil = new Date(Date.now() + mins * 60000).toISOString();
            if (typeof body.studyTopic === 'string') patch.focusGateStudyTopic = body.studyTopic;
          }
          const result = enrichResult(store.updateSettings(patch));
          const { screenDay, focusGate } = currentFocusGate(result.state, null);
          broadcastUpdate();
          return sendJson(response, 200, { ok: true, ...result, screen: screenDay, focusGate });
        }

        // Day rating (1-10)
        if (pathname === '/api/day-rating' && request.method === 'POST') {
          const body = await readJsonBody(request);
          const result = enrichResult(store.setDayRating(body));
          broadcastUpdate();
          return sendJson(response, 200, { ok: true, ...result });
        }

        // AI structuring & auto-creation from voice transcript
        if (pathname === '/api/ai/voice-apply' && request.method === 'POST') {
          const body = await readJsonBody(request);
          const text = String(body.text || '').trim();
          const mode = ['goal', 'task', 'auto'].includes(body.mode) ? body.mode : 'goal';
          if (!text) return sendJson(response, 400, { ok: false, error: 'Текст речи пустой.' });
          const current = snapshotPayload();
          const activeGoals = current.state.goals.filter((g) => g.status === 'active');
          const { plan, usedAi } = await structureVoiceText({
            text,
            mode,
            existingGoals: activeGoals,
            today: current.view.today,
            ...voiceAiOptions,
          });
          const created = applyVoicePlan(store, plan);
          broadcastUpdate();
          const next = snapshotPayload();
          return sendJson(response, 200, {
            ok: true,
            usedAi,
            transcript: text,
            summary: plan.summary || 'Голосовой ввод добавлен.',
            created,
            ...next,
          });
        }

        return sendJson(response, 404, { ok: false, error: 'Неизвестный маршрут API.' });
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        request.resume();
        response.writeHead(405).end();
        return;
      }

      const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
      if (isOutside(root, file) || isOutside(await realpath(root), await realpath(file))) {
        response.writeHead(403).end();
        return;
      }
      const content = await readFile(file);
      response.writeHead(200, {
        'Content-Type': MIME_TYPES[path.extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch (error) {
      if (error?.status) {
        return sendJson(response, error.status, { ok: false, error: error.message });
      }
      if (request.url?.startsWith('/api/')) {
        return sendJson(response, 400, { ok: false, error: error?.message || 'Ошибка обработки запроса.' });
      }
      response.writeHead(404).end('Not found');
    }
  });

  server.on('close', () => {
    if (poller) clearInterval(poller);
    for (const res of clients) {
      try { res.end(); } catch {}
    }
    clients.clear();
    screen.stop();
    if (activity) void activity.close();
  });

  if (enableScreenTracker) screen.start();
  server.store = store;
  server.ryadomStore = ryadomStore;
  server.screenTracker = screen;
  server.activity = activity;
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 4173);
  const server = createServer({ enableScreenTracker: true });
  server.listen(port, '127.0.0.1', () => {
    console.log(`Local: http://127.0.0.1:${port}`);
    console.log(`Data:  ${server.store.filePath}`);
    server.activity?.start();
  });
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      server.screenTracker?.stop();
      process.exit(0);
    });
  }
}
