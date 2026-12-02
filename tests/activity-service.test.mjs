import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, access, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ActivityStore } from '../activity/store.mjs';
import { createActivityService } from '../activity/service.mjs';

const day = '2026-11-29', earlier = '2026-11-28';
const deferred = () => { let resolve, reject; const promise = new Promise((accept, fail) => { resolve = accept; reject = fail; }); return { promise, resolve, reject }; };
const thread = (id = 'dialog-a', projectId = 'selected') => ({ id, title: `Диалог ${id}`, projectId, projectLabel: 'Тестовый проект', source: 'cli', sessionId: id });
const prompt = (id = 'prompt-a', date = day, threadId = 'dialog-a') => ({ id, kind: 'prompt', threadId, turnId: `turn-${id}`, text: `Запрос ${id}`, at: `${date}T10:00:00Z` });
const history = (events = [prompt()], threads = [thread()], turns = []) => ({ events, threads, turns, coverage: { complete: true, issues: [] }, checkpoint: { version: 1, sequence: events.length } });
const analysis = (events = []) => ({ summary: 'Обсуждали проверяемый результат.', topics: [{ title: 'Работа над задачей', summary: 'Агент сообщил о выполнении.', evidenceIds: events.map(event => event.id) }], outcomes: [{ title: 'Сообщение о результате', status: 'reported', actor: 'agent', evidenceIds: events.map(event => event.id) }], nextSteps: [], coverage: { complete: true, issues: [] } });

async function fixture(t) {
  const base = await mkdtemp(path.join(tmpdir(), 'rpg-activity-service-'));
  const firstRoot = path.join(base, 'first'), secondRoot = path.join(base, 'second');
  await mkdir(firstRoot); await mkdir(secondRoot);
  const store = new ActivityStore(path.join(base, 'data')), services = [];
  const scope = cwd => [{ id: 'selected', label: 'Тестовый проект', cwd }];
  const create = (options = {}) => {
    const service = createActivityService({ directory: path.join(base, 'data'), scopes: scope(firstRoot), store, clock: () => new Date(`${day}T10:01:00Z`), collect: async () => history(), analyze: async ({ events }) => analysis(events), ...options });
    services.push(service); return service;
  };
  t.after(async () => {
    for (const service of services) await service.close();
    store.close();
    if (path.dirname(path.resolve(base)) !== path.resolve(tmpdir())) throw new Error('Unexpected fixture path');
    await rm(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });
  return { base, store, scope, firstRoot, secondRoot, create };
}

async function until(ready) {
  const deadline = Date.now() + 3000;
  while (!ready()) {
    if (Date.now() > deadline) throw new Error('Synthetic activity job did not settle');
    await new Promise(resolve => setImmediate(resolve));
  }
}

async function seedCatchup(f, date) {
  const seed = f.create({ clock: () => new Date(`${date}T10:01:00Z`), collect: async () => history([prompt(`seed-${date}`, date)]) });
  seed.start();
  await until(() => seed.report(date) !== null && !seed.status(date).running);
  const cursorKey = `lastCatchUpDay:${seed.report(date).sourceScopeKey}`;
  await until(() => f.store.metadata(cursorKey) === date);
  await seed.close();
  return cursorKey;
}

test('service startup collects and analyzes without manual JSON or a user action', async t => {
  const f = await fixture(t); let collects = 0, analyses = 0;
  const service = f.create({ collect: async options => { collects++; assert.equal(options.date, day); assert.deepEqual(options.scopes, f.scope(f.firstRoot)); return history(); }, analyze: async ({ events }) => { analyses++; return analysis(events); } });
  assert.equal(service.report(day), null);
  service.start(); await until(() => service.report(day) !== null && !service.status(day).running);
  const result = service.report(day);
  assert.equal(collects, 1); assert.equal(analyses, 1);
  assert.equal(result.coverage.promptCount, 1);
  assert.equal(result.metrics.humanActiveSeconds, null);
  assert.equal(result.status, 'partial');
  assert.ok(!Object.hasOwn(result, 'xp'));
});

test('a new prompt changes the report once and replay does not duplicate prompts or call the model again', async t => {
  const f = await fixture(t); let stage = 0, analyses = 0;
  const service = f.create({ collect: async () => history(stage ? [prompt(), prompt('prompt-b')] : [prompt()]), analyze: async ({ events }) => { analyses++; return analysis(events); } });
  await service.sync(day); stage = 1; await service.sync(day); await service.sync(day);
  const result = service.report(day);
  assert.equal(result.coverage.promptCount, 2);
  assert.equal(result.prompts.length, 2);
  assert.equal(new Set(result.prompts.map(item => item.id)).size, 2);
  assert.equal(analyses, 2);
});

test('changed agent duration refreshes metrics while the analysis fingerprint reuses prior model output', async t => {
  const f = await fixture(t); let analyses = 0, now = new Date(`${day}T10:01:00Z`), completedAt = null;
  const service = f.create({ clock: () => now, collect: async () => history([prompt()], [thread()], [{ id: 'turn-a', threadId: 'dialog-a', startedAt: `${day}T10:00:00Z`, completedAt, status: completedAt ? 'completed' : 'inProgress' }]), analyze: async ({ events }) => { analyses++; return analysis(events); } });
  await service.sync(day); const first = service.report(day);
  assert.equal(first.metrics.agentElapsedSeconds, 60);
  completedAt = `${day}T10:02:00Z`; now = new Date(completedAt);
  await service.sync(day); const second = service.report(day);
  assert.equal(second.metrics.agentElapsedSeconds, 120);
  assert.equal(second.generatedAt, first.generatedAt);
  assert.notEqual(second.observedThrough, first.observedThrough);
  assert.equal(analyses, 1);
});

test('model failure preserves the exact previous valid report and retry analyzes saved new events', async t => {
  const f = await fixture(t); let stage = 0, fail = false, analyses = 0;
  const service = f.create({ collect: async () => history(stage ? [prompt('prompt-b')] : [prompt()]), analyze: async ({ events }) => { analyses++; if (fail) throw new Error('synthetic model failure'); return analysis(events); } });
  await service.sync(day); const before = structuredClone(service.report(day));
  stage = 1; fail = true;
  await assert.rejects(service.sync(day), /synthetic model failure/);
  assert.deepEqual(service.report(day), before);
  assert.equal(service.status(day).running, false);
  assert.ok(service.status(day).lastError);
  fail = false; await service.sync(day);
  assert.equal(service.report(day).coverage.promptCount, 2);
  assert.equal(service.status(day).lastError, null);
  assert.equal(analyses, 3);
});

test('active and queued days run serially, and requests for an active day share the same job', async t => {
  const f = await fixture(t), entered = deferred(), release = deferred(), collected = [];
  let active = 0, maximum = 0;
  const service = f.create({ collect: async ({ date }) => { collected.push(date); return history([prompt(`prompt-${date}`, date)]); }, analyze: async ({ date, events }) => { active++; maximum = Math.max(maximum, active); if (date === day) { entered.resolve(); await release.promise; } active--; return analysis(events); } });
  const current = service.sync(day), duplicate = service.sync(day), queued = service.sync(earlier);
  assert.equal(current, duplicate);
  await entered.promise;
  assert.deepEqual(collected, [day]);
  assert.equal(service.status(day).running, true); assert.equal(service.status(earlier).running, true);
  release.resolve(); await Promise.all([current, duplicate, queued]);
  assert.deepEqual(collected, [day, earlier]); assert.equal(maximum, 1);
  assert.equal(service.status(earlier).running, false);
});

test('close aborts the active collection and prevents a queued day from collecting or analyzing', async t => {
  const f = await fixture(t), entered = deferred(); let collects = 0, analyses = 0, aborted = false;
  const service = f.create({ collect: ({ signal }) => { collects++; entered.resolve(); return new Promise((_resolve, reject) => signal.addEventListener('abort', () => { aborted = true; reject(new DOMException('Synthetic cancellation', 'AbortError')); }, { once: true })); }, analyze: async () => { analyses++; return analysis(); } });
  const current = service.sync(day), queued = service.sync(earlier), settled = Promise.allSettled([current, queued]);
  await entered.promise; await service.close();
  const results = await settled;
  assert.equal(aborted, true); assert.equal(collects, 1); assert.equal(analyses, 0);
  assert.deepEqual(results.map(item => item.status), ['rejected', 'rejected']);
  assert.equal(service.report(day), null);
  await assert.rejects(access(path.join(f.base, 'data', 'sync.lock')));
});

test('changing a scope root with the same id never sends cached events from the old root to the model', async t => {
  const f = await fixture(t), old = f.create({ collect: async () => history([prompt('private-old', day, 'old-dialog')], [thread('old-dialog')]) });
  await old.sync(day); await old.close();
  const seen = [];
  const current = f.create({ scopes: f.scope(f.secondRoot), collect: async () => history([prompt('current-new', day, 'new-dialog')], [thread('new-dialog')]), analyze: async ({ events }) => { seen.push(...events.map(event => event.id)); return analysis(events); } });
  assert.equal(current.report(day), null);
  await current.sync(day);
  assert.deepEqual(seen, ['current-new']);
  assert.deepEqual(current.report(day).prompts.map(item => item.id), ['current-new']);
});

test('switching source scopes and switching back retains each namespace without disclosing the other', async t => {
  const f = await fixture(t), a = f.create({ collect: async () => history([prompt('only-a')]) });
  await a.sync(day); await a.close();
  const b = f.create({ scopes: f.scope(f.secondRoot), collect: async () => history([prompt('only-b', day, 'dialog-b')], [thread('dialog-b')]) });
  await b.sync(day); await b.close();
  const seen = [], back = f.create({ collect: async () => history([], []), analyze: async ({ events }) => { seen.push(...events.map(event => event.id)); return analysis(events); } });
  assert.equal(back.report(day), null); await back.sync(day);
  assert.deepEqual(seen, ['only-a']);
  assert.deepEqual(back.report(day).prompts.map(item => item.id), ['only-a']);
});

test('empty history creates an honest report without a model call', async t => {
  const f = await fixture(t); let analyses = 0;
  const service = f.create({ collect: async () => history([], []), analyze: async () => { analyses++; throw new Error('Should not call model'); } });
  await service.sync(earlier);
  assert.equal(analyses, 0); assert.equal(service.report(earlier).coverage.promptCount, 0);
  assert.equal(service.report(earlier).status, 'final');
  assert.equal(service.report(earlier).metrics.agentElapsedSeconds, null);
});

test('service with its own SQLite store supports repeated close calls', async t => {
  const f = await fixture(t);
  const service = createActivityService({ directory: path.join(f.base, 'owned-data'), scopes: f.scope(f.firstRoot), collect: async () => history([], []), analyze: async () => analysis() });
  await service.close();
  await assert.doesNotReject(service.close());
});

test('automatic first ensure imports a new scope even when the old scope was synced recently', async t => {
  const f = await fixture(t), old = f.create();
  await old.sync(day); await old.close();
  const current = f.create({ scopes: f.scope(f.secondRoot), collect: async () => history([prompt('new-scope', day, 'new-dialog')], [thread('new-dialog')]) });
  assert.equal(current.report(day), null);
  current.ensure(day);
  assert.equal(current.status(day).running, true);
  await until(() => current.report(day) !== null && !current.status(day).running);
  assert.deepEqual(current.report(day).prompts.map(item => item.id), ['new-scope']);
});

test('changing timezone cannot reuse an old daily cache or retain events outside the new day boundary', async t => {
  const f = await fixture(t), oldEvent = { ...prompt('old-boundary'), at: `${day}T00:30:00Z` };
  const old = f.create({ timezone: 'Asia/Baku', collect: async () => history([oldEvent]) });
  await old.sync(day); await old.close();
  const seen = [], current = f.create({ timezone: 'America/New_York', collect: async () => history([prompt('new-boundary')]), analyze: async ({ events }) => { seen.push(...events.map(item => item.id)); return analysis(events); } });
  assert.equal(current.report(day), null);
  await current.sync(day);
  assert.deepEqual(seen, ['new-boundary']);
  assert.equal(current.report(day).timezone, 'America/New_York');
});

test('a timezone change invalidates model output even if all messages still belong to the same calendar day', async t => {
  const f = await fixture(t); let analyses = 0;
  const analyze = async ({ timezone, events }) => { analyses++; return { ...analysis(events), summary: `Разбор в часовом поясе ${timezone}` }; };
  const first = f.create({ timezone: 'Asia/Baku', analyze }); await first.sync(day); await first.close();
  const second = f.create({ timezone: 'America/New_York', analyze }); await second.sync(day);
  assert.equal(analyses, 2);
  assert.equal(second.report(day).summary, 'Разбор в часовом поясе America/New_York');
});

test('startup catchup prioritizes today then finalizes every missed day before advancing its cursor', async t => {
  const f = await fixture(t), collected = [];
  const cursorKey = await seedCatchup(f, '2026-11-26');
  const service = f.create({ collect: async ({ date }) => { collected.push(date); return history([prompt(`prompt-${date}`, date)]); } });
  service.start();
  await until(() => f.store.metadata(cursorKey) === day && !service.status(earlier).running);
  assert.deepEqual(collected, [day, '2026-11-26', '2026-11-27', earlier]);
  for (const date of ['2026-11-26', '2026-11-27', earlier]) assert.equal(service.report(date).status, 'final');
});

test('failed catchup retains the cursor and the next startup retries the missing day', async t => {
  const f = await fixture(t), collected = []; let fail = true;
  const cursorKey = await seedCatchup(f, '2026-11-26');
  const options = { collect: async ({ date }) => { collected.push(date); return history([prompt(`prompt-${date}`, date)]); }, analyze: async ({ date, events }) => { if (fail && date === '2026-11-26') throw new Error('Synthetic catchup failure'); return analysis(events); } };
  const first = f.create(options); first.start();
  await until(() => first.status('2026-11-26').lastError && !first.status('2026-11-26').running);
  assert.equal(f.store.metadata(cursorKey), '2026-11-26');
  assert.deepEqual(collected, [day, '2026-11-26']);
  await first.close(); fail = false;
  const retry = f.create(options); retry.start();
  await until(() => f.store.metadata(cursorKey) === day);
  assert.deepEqual(collected, [day, '2026-11-26', day, '2026-11-26', '2026-11-27', earlier]);
  assert.equal(retry.report('2026-11-26').status, 'final');
});

test('a second service cannot collect while the directory lock is held, and can retry after release', async t => {
  const f = await fixture(t), entered = deferred(), release = deferred(); let secondCollects = 0;
  const first = f.create({ collect: async () => { entered.resolve(); await release.promise; return history(); } });
  const second = f.create({ collect: async ({ date }) => { secondCollects++; return history([prompt(`second-${date}`, date)]); } });
  const active = first.sync(day); await entered.promise;
  await assert.rejects(second.sync(earlier), error => error.code === 'ACTIVITY_BUSY');
  assert.equal(secondCollects, 0);
  release.resolve(); await active; await second.sync(earlier);
  assert.equal(secondCollects, 1);
  await assert.rejects(access(path.join(f.base, 'data', 'sync.lock')));
});

test('a lock left by an exited process is recovered before the next automatic sync', async t => {
  const f = await fixture(t);
  const child = spawn(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore', windowsHide: true });
  await once(child, 'exit');
  assert.ok(Number.isSafeInteger(child.pid));
  await writeFile(path.join(f.base, 'data', 'sync.lock'), JSON.stringify({ pid: child.pid, token: 'synthetic-stale-lock' }));
  const service = f.create(); await service.sync(day);
  assert.equal(service.report(day).coverage.promptCount, 1);
  await assert.rejects(access(path.join(f.base, 'data', 'sync.lock')));
});

test('interrupted and unknown turns without a completion timestamp do not extend agent elapsed time', async t => {
  const f = await fixture(t);
  const service = f.create({ collect: async () => history([prompt()], [thread()], [
    { id: 'interrupted', threadId: 'dialog-a', startedAt: `${day}T08:00:00Z`, completedAt: null, status: 'interrupted' },
    { id: 'unknown', threadId: 'dialog-a', startedAt: `${day}T09:00:00Z`, completedAt: null },
  ]) });
  await service.sync(day);
  assert.equal(service.report(day).metrics.agentElapsedSeconds, null);
});

test('an incomplete empty source import stays explicitly partial without claiming no dialogs or a fresh horizon', async t => {
  const f = await fixture(t); let analyses = 0;
  const service = f.create({ collect: async () => ({ ...history([], []), coverage: { complete: false, issues: ['source-unavailable'] } }), analyze: async () => { analyses++; throw new Error('No collected content to analyze'); } });
  await service.sync(earlier);
  const result = service.report(earlier), status = service.status(earlier);
  assert.equal(result.coverage.complete, false); assert.equal(result.status, 'partial');
  assert.equal(result.coverage.promptCount, 0); assert.equal(analyses, 0);
  assert.equal(result.observedThrough, null); assert.equal(result.metrics.agentElapsedSeconds, null);
  assert.equal(status.lastSuccessAt, null); assert.ok(status.lastError);
  assert.match(result.summary, /не удалось получить диалоги/);
  assert.ok(!result.summary.includes('пока нет диалогов'));
});

test('partial collection preserves the prior successful horizon and caps a newly completed turn at that horizon', async t => {
  const f = await fixture(t); let partial = false, now = new Date(`${day}T10:01:00Z`);
  const turn = () => ({ id: 'turn-a', threadId: 'dialog-a', startedAt: `${day}T10:00:00Z`, completedAt: partial ? `${day}T11:00:00Z` : null, status: partial ? 'completed' : 'inProgress' });
  const service = f.create({ clock: () => now, collect: async () => ({ ...history(partial ? [] : [prompt()], partial ? [] : [thread()], [turn()]), coverage: { complete: !partial, issues: partial ? ['collection-limit'] : [] } }) });
  await service.sync(day);
  const before = structuredClone(service.report(day)), successAt = service.status(day).lastSuccessAt;
  assert.equal(before.metrics.agentElapsedSeconds, 60);
  partial = true; now = new Date(`${day}T11:00:00Z`); await service.sync(day);
  const result = service.report(day), status = service.status(day);
  assert.equal(result.coverage.complete, false); assert.equal(result.status, 'partial');
  assert.equal(result.observedThrough, before.observedThrough);
  assert.equal(status.lastSuccessAt, successAt); assert.ok(status.lastError);
  assert.equal(result.metrics.agentElapsedSeconds, 60);
  assert.equal(result.prompts.length, 1);
});

test('the first partial source with some messages exposes only its actual observed message horizon', async t => {
  const f = await fixture(t);
  const event = prompt();
  const service = f.create({ clock: () => new Date(`${day}T11:00:00Z`), collect: async () => ({ ...history([event]), coverage: { complete: false, issues: ['source-limit'] } }) });
  await service.sync(day);
  assert.equal(service.report(day).observedThrough, event.at);
  assert.equal(service.status(day).lastSuccessAt, null);
  assert.equal(service.report(day).coverage.complete, false);
});

test('partial analysis retries with unchanged events instead of permanently reusing incomplete model output', async t => {
  const f = await fixture(t); let partial = true, analyses = 0;
  const service = f.create({ analyze: async ({ events }) => { analyses++; return { ...analysis(events), coverage: { complete: !partial, issues: partial ? ['analysis-limit'] : [] } }; } });
  await service.sync(earlier);
  assert.equal(service.report(earlier).coverage.complete, false);
  assert.equal(service.status(earlier).lastSuccessAt, null);
  partial = false; await service.sync(earlier);
  assert.equal(analyses, 2);
  assert.equal(service.report(earlier).coverage.complete, true);
  assert.equal(service.report(earlier).status, 'final');
  assert.equal(service.status(earlier).lastError, null);
});

test('partial missed-day catchup does not advance the cursor and retries before later days on restart', async t => {
  const f = await fixture(t), collected = []; let partial = true;
  const cursorKey = await seedCatchup(f, '2026-11-26');
  const options = { collect: async ({ date }) => {
    collected.push(date);
    if (partial && date === '2026-11-27') return { ...history([], []), coverage: { complete: false, issues: ['source-unavailable'] } };
    return history([prompt(`prompt-${date}`, date)]);
  } };
  const first = f.create(options); first.start();
  await until(() => first.report('2026-11-27') !== null && !first.status('2026-11-27').running);
  assert.equal(f.store.metadata(cursorKey), '2026-11-26');
  assert.equal(first.report('2026-11-27').coverage.complete, false);
  assert.equal(first.status('2026-11-27').lastSuccessAt, null);
  assert.deepEqual(collected, [day, '2026-11-26', '2026-11-27']);
  await first.close(); partial = false;
  const retry = f.create(options); retry.start();
  await until(() => f.store.metadata(cursorKey) === day);
  assert.deepEqual(collected, [day, '2026-11-26', '2026-11-27', day, '2026-11-26', '2026-11-27', earlier]);
  assert.equal(retry.report('2026-11-27').status, 'final');
});

test('a partial historical day is retried from persisted backlog even when the cursor is already newer', async t => {
  const f = await fixture(t), cursorKey = await seedCatchup(f, day), missed = '2026-11-27';
  const partial = f.create({ collect: async () => ({ ...history([], []), coverage: { complete: false, issues: ['source-unavailable'] } }) });
  await partial.sync(missed); await partial.close();
  assert.equal(f.store.metadata(cursorKey), day);
  const collected = [], retry = f.create({ collect: async ({ date }) => { collected.push(date); return history([prompt(`retry-${date}`, date)]); } });
  retry.start();
  await until(() => retry.report(missed)?.coverage.complete && !retry.status(missed).running);
  assert.deepEqual(collected, [day, missed]);
  assert.equal(retry.report(missed).status, 'final');
});

test('a partial current day cannot advance the catchup cursor after all missed days are complete', async t => {
  const f = await fixture(t), cursorKey = await seedCatchup(f, '2026-11-26');
  const service = f.create({ collect: async ({ date }) => date === day ? { ...history([], []), coverage: { complete: false, issues: ['source-unavailable'] } } : history([prompt(`prompt-${date}`, date)]) });
  service.start();
  await until(() => service.report(earlier)?.coverage.complete && !service.status(earlier).running);
  assert.equal(service.report(day).coverage.complete, false);
  assert.equal(service.status(day).lastSuccessAt, null);
  assert.equal(f.store.metadata(cursorKey), '2026-11-26');
});
