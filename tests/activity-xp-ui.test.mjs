import test from 'node:test';
import assert from 'node:assert/strict';
import { createActivityUI, validActivityReport } from '../dist/activity-ui.mjs';

const day = '2026-11-29';
const evidenceId = `codex:${'a'.repeat(32)}`;
const result = () => ({ format: 'lichnoe-delo.activity-result', version: 1, sourceRevision: 1, sourceWorkId: `codex-work:${'b'.repeat(64)}`, date: day, title: 'Готовый результат', actor: 'agent', status: 'eligible', reason: 'verified_artifact', completedAt: `${day}T12:00:00Z`, evidenceIds: [evidenceId], aliases: [`event:${'c'.repeat(64)}`], proof: { kind: 'local-artifact', artifactIds: [`artifact:${'d'.repeat(64)}`], observedAt: `${day}T12:10:00Z` } });
const report = (results = [result()]) => ({ format: 'lichnoe-delo.activity-report', version: 1, id: `activity:${day}`, date: day, timezone: 'Asia/Baku', revision: 1, generatedAt: `${day}T12:10:00Z`, observedThrough: `${day}T12:00:00Z`, status: 'partial', coverage: { complete: true, issues: [], threadCount: 1, promptCount: 1 }, metrics: { humanActiveSeconds: null, agentElapsedSeconds: 60 }, summary: 'Дневник с результатом', topics: [], outcomes: [], nextSteps: [], sources: [{ id: 'thread', title: 'Проект', projectLabel: 'Проект' }], prompts: [], evidence: [{ id: evidenceId, threadId: 'thread', threadTitle: 'Проект', kind: 'answer', at: `${day}T12:00:00Z`, text: 'Сделал и проверил результат.' }], results });
const response = value => ({ ok: true, headers: new Headers(), json: async () => ({ ok: true, report: value, sync: { running: false, lastSuccessAt: null, lastError: null } }) });

test('activity result contract rejects forged XP and duplicate work IDs before the reward consumer runs', async t => {
  assert.equal(validActivityReport(report(), day), true);
  assert.equal(validActivityReport(report([{ ...result(), xp: 500 }]), day), false);
  assert.equal(validActivityReport(report([result(), result()]), day), false);
  let consumed = 0;
  const ui = createActivityUI({ fetch: async () => response(report([{ ...result(), xp: 500 }])), onReport: async () => { consumed++; } });
  t.after(() => ui.dispose());
  await ui.load(day);
  assert.equal(consumed, 0);
  assert.match(ui.render(day), /Не удалось получить дневник/);
});

test('UI waits for committed rewards and does not claim XP while the consumer is pending', async t => {
  let complete;
  const committed = new Promise(resolve => { complete = resolve; });
  let awards = [];
  const ui = createActivityUI({ fetch: async () => response(report()), awards: () => awards, onReport: async () => { await committed; awards = [{ ...result(), xp: 10, status: 'active', linkedCompletionKey: null, mergedInto: null }]; return { ok: true }; } });
  t.after(() => ui.dispose());
  const loading = ui.load(day);
  await new Promise(resolve => setImmediate(resolve));
  assert.match(ui.render(day), /Ожидает сохранения/);
  assert.doesNotMatch(ui.render(day), /Начислено 10 XP/);
  complete(); await loading;
  assert.match(ui.render(day), /Начислено 10 XP/);
  assert.match(ui.render(day), /XP за результаты · 10/);
  assert.match(ui.render(day), /Сделал и проверил результат/);
});

test('a failed local reward commit retains the diary and retries through GET without launching another analysis', async t => {
  const methods = [];
  let attempts = 0;
  const ui = createActivityUI({ fetch: async (url, options) => { methods.push(options.method || 'GET'); return response(report()); }, onReport: async () => ({ ok: ++attempts > 1 }) });
  t.after(() => ui.dispose());
  await ui.load(day);
  assert.match(ui.render(day), /Дневник с результатом/);
  assert.match(ui.render(day), /Награды пока не сохранены/);
  await ui.refresh(day);
  assert.equal(attempts, 2);
  assert.deepEqual(methods, ['GET', 'GET']);
  assert.doesNotMatch(ui.render(day), /Награды пока не сохранены/);
});

test('pending, manually linked and quiet results are presented without duplicate XP or unescaped HTML', async t => {
  const value = result();
  const attack = '<img src=x onerror="alert(1)">';
  value.title = attack; value.status = 'pending'; value.reason = 'missing_artifact'; value.proof = null;
  const linked = { ...value, status: 'active', xp: 10, linkedCompletionKey: '2026-11-29:project', mergedInto: null };
  let quiet = false, selected = null;
  const ui = createActivityUI({ fetch: async () => response(report([value])), awards: () => [linked], quiet: () => quiet, onLink: work => { selected = work; } });
  t.after(() => ui.dispose());
  await ui.load(day);
  const html = ui.render(day);
  assert.match(html, /XP за результаты · 0/);
  assert.match(html, /Уже учтено в практике/);
  assert.ok(!html.includes('<img') && html.includes('&lt;img'));
  assert.equal(ui.handleAction('activity-link', 'unknown'), false);
  assert.equal(selected, null);
  quiet = true;
  assert.doesNotMatch(ui.render(day), /XP за результаты|Начислено 10 XP/);
});

test('a lower report revision cannot invoke the consumer after a newer withdrawal', async t => {
  let calls = 0;
  const seen = [];
  const newest = { ...report([{ ...result(), sourceRevision: 2, status: 'revoked', proof: null }]), revision: 2 };
  const older = report();
  const ui = createActivityUI({ fetch: async () => response(++calls === 1 ? newest : older), onReport: async value => { seen.push(value.revision); return { ok: true }; } });
  t.after(() => ui.dispose());
  await ui.load(day); await ui.load(day, { force: true });
  assert.deepEqual(seen, [2]);
});

test('old diary results after reset are explained as outside the new profile instead of pending forever', async t => {
  const ui = createActivityUI({ fetch: async () => response(report()), eligibleSince: () => `${day}T13:00:00Z`, onReport: async () => ({ ok: true }) });
  t.after(() => ui.dispose());
  await ui.load(day);
  assert.match(ui.render(day), /До начала этого дела: без новых XP/);
  assert.doesNotMatch(ui.render(day), /Ожидает сохранения/);
});

test('a visible merged work resolves its local canonical receipt and contributes once to the XP summary', async t => {
  const canonical = { ...result(), xp: 10, status: 'active', mergedInto: null, linkedCompletionKey: null };
  const visible = { ...result(), sourceWorkId: `codex-work:${'f'.repeat(64)}`, sourceRevision: 2 };
  const alias = { ...visible, xp: 10, status: 'revoked', mergedInto: canonical.sourceWorkId, linkedCompletionKey: null };
  let linked;
  const ui = createActivityUI({ fetch: async () => response(report([visible])), awards: () => [canonical, alias], onLink: work => { linked = work; } });
  t.after(() => ui.dispose());
  await ui.load(day);
  assert.match(ui.render(day), /XP за результаты · 10/);
  assert.match(ui.render(day), /Начислено 10 XP/);
  assert.equal(ui.handleAction('activity-link', visible.sourceWorkId), true);
  assert.equal(linked, visible.sourceWorkId);
});

test('a user result is labelled as a self-report instead of independent execution or an agent claim', async t => {
  const own = { ...result(), actor: 'user', title: 'Я закончил свой отчёт' };
  const value = report([own]);
  value.outcomes = [{ title: own.title, actor: 'user', status: 'reported', evidenceIds: [evidenceId] }];
  value.evidence[0].kind = 'prompt'; value.evidence[0].text = own.title;
  const ui = createActivityUI({ fetch: async () => response(value), awards: () => [{ ...own, xp: 10, status: 'active', mergedInto: null, linkedCompletionKey: null }] });
  t.after(() => ui.dispose());
  await ui.load(day);
  assert.match(ui.render(day), /Твой самоотчёт/);
  assert.doesNotMatch(ui.render(day), /По отчёту агента|Результат поручения ИИ/);
});
