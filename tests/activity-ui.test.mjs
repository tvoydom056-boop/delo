import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { createActivityUI, validActivityReport } from '../dist/activity-ui.mjs';

const day = '2026-11-29', previousDay = '2026-11-28';
const report = (date = day, changes = {}) => ({ format: 'lichnoe-delo.activity-report', version: 1, id: `day-${date}`, date, timezone: 'Asia/Baku', revision: 1, generatedAt: `${date}T17:00:00Z`, observedThrough: `${date}T16:59:00Z`, status: 'partial', coverage: { complete: true, issues: [], threadCount: 2, promptCount: 1 }, metrics: { humanActiveSeconds: null, agentElapsedSeconds: 180 }, summary: `Итог ${date}`, topics: [{ title: 'Интерфейс', summary: 'Обсуждали журнал', evidenceIds: ['prompt-a'] }], prompts: [{ id: 'prompt-a', threadId: 'thread-a', threadTitle: 'Журнал', text: 'Собери итог дня', at: `${date}T16:00:00Z` }], outcomes: [{ title: 'Агент сообщил о проверке', status: 'reported', actor: 'agent', evidenceIds: ['prompt-a'] }], nextSteps: [{ text: 'Проверить результат', evidenceIds: ['prompt-a'] }], sources: [{ id: 'thread-a', title: 'Журнал', projectLabel: 'Личное дело' }], ...changes });
const response = (value, { running = false, token = 'session-token', lastError = null, status = 200 } = {}) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(token ? { 'X-Activity-Token': token } : {}), json: async () => ({ ok: true, report: value, sync: { running, lastSuccessAt: null, lastError } }) });
const deferred = () => { let resolve, reject; const promise = new Promise((accept, fail) => { resolve = accept; reject = fail; }); return { promise, resolve, reject }; };

test('returning to the journal explicitly reads a fresh revision while redraws keep the existing request cache', async t => {
  let calls = 0;
  const ui = createActivityUI({ fetch: async () => response(report(day, { revision: ++calls, summary: `Итог версии ${calls}` })) }); t.after(() => ui.dispose());
  await ui.load(day); await ui.load(day);
  assert.equal(calls, 1);
  await ui.load(day, { force: true });
  assert.equal(calls, 2);
  assert.ok(ui.render(day).includes('Итог версии 2'));
});

test('returning to a previously visited date rechecks its report without a manual refresh', async t => {
  const calls = [];
  const ui = createActivityUI({ fetch: async url => { const selected = new URL(url, 'http://localhost').searchParams.get('day'); calls.push(selected); return response(report(selected)); } }); t.after(() => ui.dispose());
  await ui.load(day); await ui.load(previousDay); await ui.load(day);
  assert.deepEqual(calls, [day, previousDay, day]);
});

test('report text is escaped, prompts are collapsed and actor claims do not imply human time or mastery', async t => {
  const attack = '<img src=x onerror="alert(1)"> & <script>alert(2)</script>';
  const value = report(day, { summary: attack, topics: [{ title: attack, summary: attack, evidenceIds: [] }], prompts: [{ ...report().prompts[0], text: attack, threadTitle: attack }], outcomes: [{ title: attack, status: 'reported', actor: 'agent', evidenceIds: [] }], nextSteps: [{ text: attack, evidenceIds: [] }] });
  const ui = createActivityUI({ fetch: async () => response(value, { lastError: attack }) }); t.after(() => ui.dispose());
  await ui.load(day);
  const html = ui.render(day);
  assert.ok(!html.includes('<img') && !html.includes('<script'));
  assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp;'));
  assert.match(html, /<details class="activity-prompts"[^>]*>/);
  assert.match(html, /По отчёту агента · Работа агента/);
  assert.match(html, /Твоё активное время: <strong>не измерено<\/strong>/);
  assert.match(html, /Время агента: 3 мин/);
  assert.ok(!html.includes('XP'));
});

test('late response from an earlier day cannot replace the selected day or session token', async t => {
  const old = deferred(), calls = [];
  const ui = createActivityUI({ fetch: async (url, options) => { calls.push({ url, options }); return url.includes(previousDay) ? old.promise : options.method === 'POST' ? { status: 202, json: async () => ({ ok: true, sync: { running: true } }) } : response(report(), { token: 'current-token' }); } }); t.after(() => ui.dispose());
  const initial = ui.load(previousDay);
  await ui.load(day);
  old.resolve(response(report(previousDay), { token: 'obsolete-token' })); await initial;
  assert.match(ui.render(day), /Итог 2026-11-29/);
  assert.ok(!ui.render(day).includes('Итог 2026-11-28'));
  await ui.refresh(day);
  assert.equal(calls.find(call => call.options.method === 'POST').options.headers['X-Activity-Token'], 'current-token');
});

test('refresh obtains token before POST, uses same-origin no-store requests and coalesces duplicate refresh', async t => {
  const post = deferred(), calls = [];
  const ui = createActivityUI({ fetch: async (url, options) => { calls.push({ url, options }); return options.method === 'POST' ? post.promise : response(report()); } }); t.after(() => ui.dispose());
  await ui.load(day);
  const first = ui.refresh(day), second = ui.refresh(day);
  await Promise.resolve();
  assert.equal(calls.filter(call => call.options.method === 'POST').length, 1);
  const request = calls.at(-1);
  assert.equal(request.url, '/api/activity/sync');
  assert.equal(request.options.headers['X-Activity-Token'], 'session-token');
  assert.equal(request.options.body, JSON.stringify({ day }));
  assert.equal(request.options.credentials, 'same-origin');
  assert.equal(calls[0].options.cache, 'no-store');
  post.resolve({ status: 202, json: async () => ({ ok: true, sync: { running: true } }) });
  await Promise.all([first, second]);
  assert.match(ui.render(day), /Дневник обновляется автоматически/);
});

test('missing token prevents POST and retains the last report', async t => {
  const calls = [];
  const ui = createActivityUI({ fetch: async (url, options) => { calls.push({ url, options }); return response(report(), { token: null }); } }); t.after(() => ui.dispose());
  await ui.load(day); await ui.refresh(day);
  assert.equal(calls.filter(call => call.options.method === 'POST').length, 0);
  assert.match(ui.render(day), /Итог 2026-11-29/);
  assert.match(ui.render(day), /role="alert"/);
});

test('failed refresh preserves report and public validation rejects a mismatched date or unsafe enum', async t => {
  let fail = false;
  const ui = createActivityUI({ fetch: async (_url, options) => { if (fail) throw new Error('private server details'); return response(report()); } }); t.after(() => ui.dispose());
  await ui.load(day); fail = true; await ui.refresh(day);
  assert.match(ui.render(day), /Итог 2026-11-29/);
  assert.match(ui.render(day), /Не удалось обновить дневник/);
  assert.ok(!ui.render(day).includes('private server details'));
  assert.equal(validActivityReport(report(previousDay), day), false);
  assert.equal(validActivityReport(report(day, { outcomes: [{ title: 'x', status: '__proto__', actor: 'agent', evidenceIds: [] }] }), day), false);
  assert.equal(validActivityReport(report(day, { metrics: { humanActiveSeconds: 300, agentElapsedSeconds: 100 } }), day), false);
});

test('loading and empty responses render honestly and repeated app redraws do not refetch or write localStorage', async t => {
  let calls = 0, writes = 0;
  const pending = deferred(), original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem() { throw new Error('Do not read RPG storage'); }, setItem() { writes++; throw new Error('Do not write RPG storage'); } } });
  t.after(() => { if (original) Object.defineProperty(globalThis, 'localStorage', original); else delete globalThis.localStorage; });
  const ui = createActivityUI({ fetch: async () => { calls++; return pending.promise; } }); t.after(() => ui.dispose());
  const first = ui.load(day), second = ui.load(day);
  assert.match(ui.render(day), /Загружаем дневник/);
  pending.resolve(response(null)); await Promise.all([first, second]);
  assert.match(ui.render(day), /За этот день отчёт пока не собран/);
  await ui.load(day);
  assert.equal(calls, 1); assert.equal(writes, 0);
  assert.equal(ui.handleAction('unrelated-action'), false);
});

test('focus reloads only the visible journal day and dispose removes listeners', async t => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window'), originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  const window = new EventTarget(), document = new EventTarget(); document.visibilityState = 'visible';
  Object.defineProperty(globalThis, 'window', { configurable: true, value: window }); Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
  t.after(() => { if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow); else delete globalThis.window; if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument); else delete globalThis.document; });
  let calls = 0, shown = true;
  const ui = createActivityUI({ fetch: async () => { calls++; return response(report()); }, isVisible: () => shown }); t.after(() => ui.dispose());
  await ui.load(day); shown = false; window.dispatchEvent(new Event('focus')); await Promise.resolve(); assert.equal(calls, 1);
  shown = true; window.dispatchEvent(new Event('focus')); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 2);
  ui.dispose(); window.dispatchEvent(new Event('focus')); assert.equal(calls, 2);
});

test('polling continues automatically past five minutes, pauses off the journal and stops after forty minutes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let calls = 0, shown = true, running = true;
  const ui = createActivityUI({ fetch: async () => { calls++; return response(report(), { running }); }, isVisible: () => shown }); t.after(() => ui.dispose());
  await ui.load(day);
  shown = false; t.mock.timers.tick(5000); await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 1);
  shown = true; await ui.refresh(day);
  for (let index = 0; index < 60; index++) { t.mock.timers.tick(5000); await new Promise(resolve => setImmediate(resolve)); }
  assert.equal(calls, 62);
  assert.match(ui.render(day), /Дневник обновляется автоматически/);
  assert.ok(!ui.render(day).includes('Сбор отчёта ещё идёт'));
  for (let index = 60; index < 480; index++) { t.mock.timers.tick(5000); await new Promise(resolve => setImmediate(resolve)); }
  assert.equal(calls, 482);
  assert.match(ui.render(day), /Сбор отчёта ещё идёт/);
  t.mock.timers.tick(10000); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 482);
  running = false; await ui.refresh(day);
  assert.ok(!ui.render(day).includes('Сбор отчёта ещё идёт'));
  t.mock.timers.tick(10000); await new Promise(resolve => setImmediate(resolve)); assert.equal(calls, 483);
});

test('refresh waiting for the first read does not POST a second job when that read already started syncing', async t => {
  const first = deferred(), calls = [];
  const ui = createActivityUI({ fetch: (url, options) => { calls.push({ url, options }); return first.promise; } }); t.after(() => ui.dispose());
  const load = ui.load(day), refresh = ui.refresh(day);
  first.resolve(response(report(), { running: true })); await Promise.all([load, refresh]);
  assert.equal(calls.length, 1);
  assert.equal(calls.filter(call => call.options.method === 'POST').length, 0);
});

test('synchronous fetch failure settles and redraw does not trigger a request loop', async t => {
  let calls = 0, redraws = 0, ui;
  ui = createActivityUI({ fetch: () => { calls++; throw new Error('synchronous transport failure'); }, redraw: () => { redraws++; ui.render(day); void ui.load(day); } }); t.after(() => ui.dispose());
  await ui.load(day);
  assert.equal(calls, 1);
  assert.match(ui.render(day), /Не удалось получить дневник/);
  await ui.refresh(day);
  assert.equal(calls, 2);
  assert.ok(redraws < 10);
});

test('partial report with unknown observation horizon is accepted and does not claim a successful full import', async t => {
  const value = report(day, { observedThrough: null, coverage: { complete: false, issues: ['source-unavailable'], threadCount: 0, promptCount: 0 }, metrics: { humanActiveSeconds: null, agentElapsedSeconds: null }, summary: 'Пока не удалось получить диалоги.', topics: [], prompts: [], outcomes: [], nextSteps: [], sources: [] });
  assert.equal(validActivityReport(value, day), true);
  const ui = createActivityUI({ fetch: async () => response(value, { lastError: 'Partial import' }) }); t.after(() => ui.dispose());
  await ui.load(day); const html = ui.render(day);
  assert.match(html, /Граница наблюдения пока неизвестна/);
  assert.match(html, /Пока не удалось получить диалоги/);
  assert.match(html, /Дневник собран частично/);
  assert.ok(!html.includes('По данным на') && !html.includes('Показан последний сохранённый отчёт'));
});

test('all topics, outcomes, next steps and prompts remain accessible and the full long summary can be read', async t => {
  const summary = `${'Проверенный фрагмент. '.repeat(400)}Полный итог завершён <script>alert(1)</script>`;
  const value = report(day, {
    summary,
    coverage: { complete: true, issues: [], threadCount: 12, promptCount: 80 },
    topics: Array.from({ length: 40 }, (_, index) => ({ title: `Тема ${index}`, summary: `Описание темы ${index}`, evidenceIds: [] })),
    outcomes: Array.from({ length: 61 }, (_, index) => ({ title: `Результат ${index}`, status: 'reported', actor: 'agent', evidenceIds: [] })),
    nextSteps: Array.from({ length: 30 }, (_, index) => ({ text: `Следующий шаг ${index}`, evidenceIds: [] })),
    prompts: Array.from({ length: 80 }, (_, index) => ({ id: `prompt-${index}`, threadId: 'thread-a', threadTitle: 'Журнал', text: `Запрос номер ${index}`, at: `${day}T16:00:00Z` })),
  });
  const ui = createActivityUI({ fetch: async () => response(value) }); t.after(() => ui.dispose());
  await ui.load(day); const html = ui.render(day);
  assert.equal((html.match(/class="activity-topic"/g) || []).length, 40);
  for (const text of ['Результат 60', 'Следующий шаг 29', 'Запрос номер 0', 'Запрос номер 79']) assert.ok(html.includes(text), text);
  assert.match(html, /class="activity-summary-full"><h3>Полный итог<\/h3>/);
  assert.match(html, /class="activity-details" data-activity-detail="day-details"><summary>Все результаты и подробности<\/summary>/);
  const preview = html.match(/<p class="activity-summary">([\s\S]*?)<\/p>/)[1];
  assert.ok(preview.length <= 261 && preview.endsWith('…'));
  assert.ok(html.indexOf('12 чатов · 80 запросов') > html.indexOf('data-activity-detail="day-details"'));
  assert.ok(html.indexOf('Твоё активное время:') > html.indexOf('data-activity-detail="day-details"'));
  assert.ok(html.includes('Полный итог завершён &lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<script>'));
});

test('the brief view shows three recent result groups and keeps their source status without mutating the report', async t => {
  const value = report(day, {
    outcomes: Array.from({ length: 5 }, (_, index) => ({ title: `Результат ${index}`, status: index === 4 ? 'inferred' : 'reported', actor: index === 3 ? 'user' : 'agent', evidenceIds: [`answer-${index}`] })),
    evidence: Array.from({ length: 5 }, (_, index) => ({ id: `answer-${index}`, kind: 'answer', at: `${day}T1${index}:00:00Z`, threadId: 'thread-a', threadTitle: 'Журнал', text: `Основание ${index}` })),
  });
  const original = structuredClone(value);
  const ui = createActivityUI({ fetch: async () => response(value) }); t.after(() => ui.dispose());
  await ui.load(day); const html = ui.render(day);
  const brief = html.slice(html.indexOf('class="activity-overview"'), html.indexOf('<details class="activity-details"'));
  assert.equal((brief.match(/<li>/g) || []).length, 3);
  assert.ok(brief.indexOf('Результат 4') < brief.indexOf('Результат 3'));
  assert.ok(brief.includes('Результат 2') && !brief.includes('Результат 1'));
  assert.match(brief, /Предположение/); assert.match(brief, /Твой самоотчёт/);
  assert.ok(!brief.includes('Основание 4') && !brief.includes('Твоё активное время'));
  assert.deepEqual(value, original);
});

test('each topic, outcome and next-step reference exposes safe source excerpts with an honest missing-source fallback', async t => {
  const attack = '<img src=x onerror="alert(1)"> & <script>alert(2)</script>';
  const value = report(day, {
    topics: [{ title: 'Тема', summary: 'Обсуждение', evidenceIds: ['prompt-a'] }],
    outcomes: [{ title: 'Результат', status: 'reported', actor: 'agent', evidenceIds: ['answer-b'] }],
    nextSteps: [{ text: 'Продолжить', evidenceIds: ['prompt-a', 'answer-b', 'missing'] }],
    evidence: [{ ...report().prompts[0], kind: 'prompt' }, { id: 'answer-b', threadId: 'thread-a', threadTitle: attack, kind: 'answer', at: `${day}T16:01:00Z`, text: `${attack} Очищенная выдержка до конца.` }],
    sources: [{ id: 'thread-a', title: 'Журнал', projectLabel: attack }],
  });
  assert.equal(validActivityReport(value, day), true);
  const ui = createActivityUI({ fetch: async () => response(value) }); t.after(() => ui.dispose());
  await ui.load(day); const html = ui.render(day);
  assert.equal((html.match(/class="activity-evidence"/g) || []).length, 3);
  for (const key of ['topic-0', 'outcome-0', 'next-0']) assert.ok(html.includes(`data-activity-detail="${key}"`));
  assert.match(html, /Твой запрос/); assert.match(html, /Ответ агента/);
  assert.ok(html.includes('Очищенная выдержка до конца.'));
  assert.match(html, /Основание пока не загружено/);
  assert.ok(!html.includes('<img') && !html.includes('<script') && !html.includes('codex://'));
  assert.ok(html.includes('&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp;'));
  assert.equal(validActivityReport(report(day, { evidence: null }), day), false);
  assert.equal(validActivityReport(report(day, { evidence: [{ ...value.evidence[1], kind: 'tool' }] }), day), false);
  assert.equal(validActivityReport(report(day, { evidence: [{ ...value.evidence[1], text: null }] }), day), false);
});

test('opened evidence survives background redraws without storing state in the RPG profile', async t => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'document'), listeners = new Map();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { visibilityState: 'visible', addEventListener(name, listener) { listeners.set(name, listener); }, removeEventListener(name) { listeners.delete(name); } } });
  t.after(() => { if (original) Object.defineProperty(globalThis, 'document', original); else delete globalThis.document; });
  const ui = createActivityUI({ fetch: async () => response(report()) }); t.after(() => ui.dispose());
  await ui.load(day);
  listeners.get('toggle')({ target: { isConnected: true, open: true, dataset: { activityDetail: 'day-details' }, matches: () => true, closest: () => ({}) } });
  listeners.get('toggle')({ target: { isConnected: true, open: true, dataset: { activityDetail: 'topic-0' }, matches: () => true, closest: () => ({}) } });
  assert.match(ui.render(day), /data-activity-detail="day-details" open/);
  assert.match(ui.render(day), /data-activity-detail="topic-0" open/);
  await ui.refresh(day);
  assert.match(ui.render(day), /data-activity-detail="day-details" open/);
  assert.match(ui.render(day), /data-activity-detail="topic-0" open/);
  ui.dispose(); assert.equal(listeners.size, 0);
});

test('closing a journal dialog by cancel button or Escape resumes polling without focus, POST or profile writes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const source = (await readFile(new URL('../dist/app.mjs', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
  const closeStart = source.search(/^(?:async )?function closeDialog\(/m), closeEnd = source.search(/^(?:async )?function dialogShell\(/m);
  const listenersStart = source.indexOf("dialog.addEventListener('cancel'"), listenersEnd = source.indexOf("window.addEventListener('hashchange'", listenersStart);
  assert.ok(closeStart >= 0 && closeEnd > closeStart && listenersStart >= 0 && listenersEnd > listenersStart);
  for (const mode of ['cancel-button', 'escape']) {
    const listeners = new Map(), calls = [], originalProfile = '{"fixture":"unchanged RPG progress"}';
    let writes = 0, focusRestores = 0, prevented = 0;
    const dialog = { open: false, addEventListener(name, listener) { listeners.set(name, listener); }, querySelector() { return null; }, contains(value) { return value === this; }, close() { this.open = false; listeners.get('close')(); } };
    const sandbox = { dialog, page: 'journal', ui: { journalDay: day }, window: { addEventListener() {} }, document: { body: {}, activeElement: dialog, querySelector: () => ({ focus() { focusRestores++; } }) }, dialogFocusKey: null, dialogOpener: null, timerInterval: null, timerRunning: false, saveProjectDraft: () => true, saveDiscoveryDraft: () => true, cancelVoice() {}, clearInterval() {}, render() {}, localStorage: { getItem: () => originalProfile, setItem() { writes++; throw new Error('Unexpected RPG write'); } } };
    const activityUI = createActivityUI({ isVisible: () => sandbox.page === 'journal' && !dialog.open, fetch: async (url, options) => { calls.push({ url, options }); return response(report(day, { revision: calls.length, summary: `Свежий итог ${calls.length}` }), { running: true }); } });
    sandbox.activityUI = activityUI;
    try {
      vm.createContext(sandbox);
      vm.runInContext(source.slice(closeStart, closeEnd) + source.slice(listenersStart, listenersEnd), sandbox, { filename: 'actual-journal-dialog-handlers.js' });
      await activityUI.load(day);
      dialog.open = true; t.mock.timers.tick(5000); await new Promise(resolve => setImmediate(resolve));
      assert.equal(calls.length, 1, `${mode}: no polling while the modal is open`);
      if (mode === 'escape') listeners.get('cancel')({ key: 'Escape', preventDefault() { prevented++; } });
      else vm.runInContext('closeDialog()', sandbox);
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(dialog.open, false);
      assert.equal(calls.length, 2, `${mode}: close rechecks the report without a window focus event`);
      assert.ok(activityUI.render(day).includes('Свежий итог 2'));
      t.mock.timers.tick(5000); await new Promise(resolve => setImmediate(resolve));
      assert.equal(calls.length, 3, `${mode}: background polling resumes`);
      assert.ok(calls.every(call => call.url.startsWith('/api/activity/report?') && !call.options.method));
      assert.equal(prevented, mode === 'escape' ? 1 : 0);
      assert.equal(focusRestores, 1);
      assert.equal(writes, 0); assert.equal(sandbox.localStorage.getItem(), originalProfile);
    } finally { activityUI.dispose(); }
  }
});
