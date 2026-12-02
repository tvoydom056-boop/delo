import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { collectHistory, createCodexHistoryClient, historyDayRange, historyPromptText, isHumanHistoryThread } from '../activity/codex-history.mjs';

const DATE = '2026-11-29', BASE = Date.parse('2026-11-29T08:00:00Z');
const SCOPES = [{ id: 'work', label: 'Работа', cwd: 'C:\\work\\project' }];
const thread = (id = 't1', extra = {}) => ({ id, name: 'Рабочая задача', cwd: 'C:\\work\\project\\nested', source: 'vscode', sessionId: 'session-1', createdAt: BASE / 1000, ...extra });
const turn = (id = 'r1', extra = {}) => ({ id, startedAt: BASE / 1000, completedAt: (BASE + 60000) / 1000, status: 'completed', ...extra });
const prompt = (id = 'p1', text = 'Проверь кнопку', at = BASE) => ({ turnId: 'r1', startedAtMs: at, completedAtMs: at, item: { type: 'userMessage', id, clientId: `client-${id}`, content: [{ type: 'text', text }] } });
const answer = (id = 'a1', text = 'Кнопка проверена', at = BASE + 60000, phase = 'final_answer') => ({ turnId: 'r1', startedAtMs: at - 1000, completedAtMs: at, item: { type: 'agentMessage', id, text, phase } });

function fixture({ threads = [thread()], archived = [], turns = { t1: [turn()] }, items = { r1: [prompt(), answer()] }, fail } = {}) {
  const calls = [], closed = [];
  const factory = async () => {
    const client = {
      async request(method, params) {
        calls.push({ method, params });
        if (fail) await fail(method, params);
        const rows = method === 'thread/list' ? (params.archived ? archived : threads) : method === 'thread/turns/list' ? turns[params.threadId] ?? [] : items[`${params.threadId}/${params.turnId}`] ?? items[params.turnId] ?? [];
        const offset = Number(params.cursor ?? 0);
        let data = rows.slice(offset, offset + params.limit);
        if (method === 'thread/turns/list') data = data.map(turn => ({ ...turn, itemsView: params.itemsView, items: params.itemsView === 'summary' ? (items[`${params.threadId}/${turn.id}`] ?? items[turn.id] ?? []).map(entry => ({ ...entry.item, startedAtMs: entry.startedAtMs ?? entry.item?.startedAtMs, completedAtMs: entry.completedAtMs ?? entry.item?.completedAtMs })) : [] }));
        return structuredClone({ data, nextCursor: offset + data.length < rows.length ? String(offset + data.length) : null });
      },
      async close() { closed.push(true); }
    };
    return client;
  };
  return { calls, closed, collect: options => collectHistory({ scopes: SCOPES, date: DATE, now: BASE + 3600000, clientFactory: factory, ...options }) };
}

test('history dates follow the selected timezone including midnight and DST', () => {
  assert.deepEqual(historyDayRange(DATE, 'Asia/Baku'), { start: Date.parse('2026-11-28T20:00:00Z'), end: Date.parse('2026-11-29T20:00:00Z') });
  const dst = historyDayRange('2026-11-01', 'America/New_York');
  assert.equal(dst.end - dst.start, 25 * 3600000);
  assert.throws(() => historyDayRange('2026-02-30', 'Asia/Baku'));
  assert.throws(() => historyDayRange(DATE, 'invalid/timezone'));
});

test('nested allowlisted paths and archives are covered while sibling prefixes are never read', async () => {
  const current = fixture({ threads: [thread(), thread('outside', { cwd: 'C:\\work\\project-evil' }), thread('child', { parentThreadId: 't1' }), thread('own', { threadSource: 'activity-diary-analysis' })], archived: [thread('archive')], turns: { t1: [turn()], archive: [turn('r2')] }, items: { r1: [prompt()], r2: [prompt('p2')] } });
  const result = await current.collect();
  assert.equal(result.coverage.complete, true);
  assert.deepEqual(result.threads.map(item => item.id), ['t1', 'archive']);
  assert.equal(result.events.length, 2);
  assert.deepEqual(current.calls.filter(call => call.method === 'thread/turns/list' && call.params.itemsView === 'notLoaded').map(call => call.params.threadId), ['t1', 'archive']);
  const listCalls = current.calls.filter(call => call.method === 'thread/list');
  assert.deepEqual(listCalls.map(call => call.params.archived), [false, true]);
  assert.equal(listCalls.every(call => call.params.useStateDbOnly === true && !Object.hasOwn(call.params, 'cwd')), true);
  assert.deepEqual(listCalls[0].params.modelProviders, []);
  assert.equal(current.closed.length, 1);
});

test('exec remains eligible and explicit automated or child sources are rejected', () => {
  assert.equal(isHumanHistoryThread(thread('exec', { source: 'exec' })), true);
  for (const extra of [{ source: { subAgent: {} } }, { source: 'subAgentReview' }, { threadSource: 'automation:daily' }, { threadSource: 'synthetic-fixture' }, { threadSource: 'personal_rpg_activity_diary' }, { source: { custom: 'heartbeat' } }, { parentThreadId: 'parent' }]) assert.equal(isHumanHistoryThread(thread('bad', extra)), false);
});

test('unclassified exec retains the prompt and exposes uncertain human provenance', async () => {
  const current = fixture({ threads: [thread('t1', { source: 'exec' })] });
  const result = await current.collect();
  assert.equal(result.events.length, 2);
  assert.deepEqual(result.coverage, { complete: false, issues: ['unclassified_exec_source'] });
});

test('only actual prompts and final answers enter the normalized result', async () => {
  const current = fixture({ items: { r1: [prompt(), answer('comment', 'COMMENTARY_PAYLOAD', BASE + 1000, 'commentary'), { item: { id: 'tool', type: 'commandExecution', aggregatedOutput: 'TOOL_SECRET', command: 'private command' } }, { item: { id: 'reason', type: 'reasoning', text: 'REASONING_SECRET' } }, answer()] } });
  const result = await current.collect({ limits: { pageSize: 2 } });
  assert.deepEqual(result.events.map(event => event.kind), ['prompt', 'answer']);
  assert.equal(result.events[1].phase, 'final');
  assert.equal(JSON.stringify(result).includes('TOOL_SECRET'), false);
  assert.equal(JSON.stringify(result).includes('REASONING_SECRET'), false);
  assert.equal(JSON.stringify(result).includes('COMMENTARY_PAYLOAD'), false);
  assert.equal(current.calls.filter(call => call.method === 'thread/items/list').length, 0);
  assert.deepEqual(current.calls.filter(call => call.method === 'thread/turns/list').map(call => call.params.itemsView), ['notLoaded', 'summary']);
});

test('goal contexts are excluded while human text outside the block is preserved', () => {
  const goal = '<codex_internal_context source="goal">\nContinue working toward the active thread goal.\nUse the current goal_objective context.\n</codex_internal_context>';
  assert.deepEqual(historyPromptText([{ type: 'text', text: goal }]), { text: '' });
  assert.deepEqual(historyPromptText([{ type: 'text', text: `${goal}\nПродолжи проверку кнопки` }]), { text: 'Продолжи проверку кнопки' });
  assert.deepEqual(historyPromptText([{ type: 'text', text: '<codex_internal_context source="user_goal">User set the goal: task</codex_internal_context>' }]), { text: '' });
  assert.equal(historyPromptText([{ type: 'text', text: 'Continue working toward the active thread goal. Use context.' }]).text, '');
  assert.equal(historyPromptText([{ type: 'text', text: '<codex_internal_context source="goal">unfinished' }]).issue, 'ambiguous_internal_prompt');
  const reply = '<send_user_message_question_reply>{"answer":"Да"}</send_user_message_question_reply>';
  assert.equal(historyPromptText([{ type: 'text', text: reply }]).text, reply);
});

test('day cutoff skips old completed turns and uses inclusive start and exclusive end', async () => {
  const { start, end } = historyDayRange(DATE, 'Asia/Baku');
  const current = fixture({ turns: { t1: [turn('new', { startedAt: (end + 1) / 1000, completedAt: (end + 1000) / 1000 }), turn('r1', { startedAt: (start - 1000) / 1000, completedAt: (end + 1000) / 1000 }), turn('old', { startedAt: (start - 10000) / 1000, completedAt: (start - 1000) / 1000 })] }, items: { r1: [prompt('before', 'Раньше', start - 1), prompt('start', 'Начало дня', start), answer('last', 'Конец дня', end - 1), answer('after', 'Следующий день', end)] } });
  const result = await current.collect({ now: end + 60000 });
  assert.deepEqual(result.events.map(event => event.itemId), ['start', 'last']);
  assert.deepEqual(result.turns.map(turn => turn.id), ['r1']);
  assert.equal(current.calls.filter(call => call.params.itemsView === 'summary').length, 1);
});

test('active turns are reread and return upserts while completed unchanged turns are cached', async () => {
  const liveTurn = turn('r1', { completedAt: null, status: 'inProgress' });
  const liveItems = [prompt()];
  const current = fixture({ turns: { t1: [liveTurn] }, items: { r1: liveItems } });
  const first = await current.collect();
  assert.equal(first.events.length, 1);
  assert.equal(first.turns[0].completedAt, null);
  liveItems.push(answer('a1', 'Первый ответ'));
  const second = await current.collect({ checkpoint: first.checkpoint });
  assert.deepEqual(second.events.map(event => event.kind), ['answer']);
  assert.equal(second.turns.length, 0);
  liveItems[1].item.text = 'Уточнённый ответ';
  liveTurn.completedAt = (BASE + 60000) / 1000; liveTurn.status = 'completed';
  const third = await current.collect({ checkpoint: second.checkpoint });
  assert.equal(third.events[0].id, second.events[0].id);
  assert.equal(third.events[0].text, 'Уточнённый ответ');
  assert.equal(third.turns[0].status, 'completed');
  const itemRequests = current.calls.filter(call => call.params.itemsView === 'summary').length;
  const fourth = await current.collect({ checkpoint: third.checkpoint });
  assert.deepEqual(fourth.events, []);
  assert.deepEqual(fourth.turns, []);
  assert.equal(current.calls.filter(call => call.params.itemsView === 'summary').length, itemRequests);
  assert.equal(JSON.stringify(fourth.checkpoint).includes('Проверь кнопку'), false);
});

test('fork inherited prefixes deduplicate by session tree while new continuation is retained', async () => {
  const current = fixture({ threads: [thread('fork', { forkedFromId: 'root', createdAt: (BASE + 5000) / 1000 }), thread('root')], turns: { root: [turn()], fork: [turn('continued'), turn()] }, items: { r1: [prompt()], continued: [prompt('new', 'Новая работа', BASE + 120000)] } });
  const first = await current.collect();
  assert.equal(first.events.length, 2);
  assert.equal(first.events.find(event => event.itemId === 'p1').threadId, 'root');
  assert.equal(first.events.find(event => event.itemId === 'new').threadId, 'fork');
  assert.equal(first.threads.length, 2);
  assert.equal(current.calls.filter(call => call.method === 'thread/items/list').length, 0);
  const onlyFork = fixture({ threads: [thread('fork', { forkedFromId: 'root' })], turns: { fork: [turn()] }, items: { r1: [prompt()] } });
  const inherited = await onlyFork.collect();
  assert.equal(inherited.events[0].id, first.events.find(event => event.itemId === 'p1').id);
});

test('unsupported history is partial and sanitized without falling back to raw logs', async () => {
  const current = fixture({ fail(method, params) { if (params.itemsView === 'summary') throw Object.assign(new Error('SECRET raw error'), { code: 'unsupported_store' }); } });
  const result = await current.collect();
  assert.equal(result.coverage.complete, false);
  assert.deepEqual(result.coverage.issues, ['unsupported_store']);
  assert.deepEqual(result.events, []);
  assert.equal(JSON.stringify(result).includes('SECRET'), false);
  assert.equal(current.closed.length, 1);
});

test('missing provenance or time cannot silently become a complete report on the next run', async () => {
  const missingTime = prompt(); delete missingTime.startedAtMs; delete missingTime.completedAtMs;
  const current = fixture({ items: { r1: [missingTime, answer('unknown-phase', 'Текст', BASE, undefined)] } });
  const first = await current.collect();
  assert.equal(first.coverage.complete, false);
  assert.equal(first.coverage.issues.includes('missing_item_time'), true);
  assert.deepEqual(first.checkpoint.completedTurns, {});
  const second = await current.collect({ checkpoint: first.checkpoint });
  assert.equal(second.coverage.complete, false);
});

test('resource bounds mark partial coverage and do not mark an incomplete turn cached', async () => {
  const current = fixture({ items: { r1: [prompt('p1'), prompt('p2'), prompt('p3')] } });
  const result = await current.collect({ limits: { maxEvents: 2, pageSize: 1 } });
  assert.equal(result.events.length, 2);
  assert.deepEqual(result.coverage, { complete: false, issues: ['event_limit'] });
  assert.deepEqual(result.checkpoint.completedTurns, {});
});

test('thread and turn pagination retain all day messages and use the matching summary page', async () => {
  const current = fixture({ threads: [thread('t1'), thread('t2'), thread('t3')], turns: { t1: [turn('r3'), turn('r2'), turn('r1')] }, items: { r1: [prompt('p1')], r2: [prompt('p2')], r3: [prompt('p3')] } });
  const first = await current.collect({ limits: { pageSize: 1 } });
  assert.equal(first.events.length, 3);
  assert.equal(first.coverage.complete, true);
  assert.equal(current.calls.filter(call => call.method === 'thread/list' && !call.params.archived).length, 3);
  assert.deepEqual(current.calls.filter(call => call.params.threadId === 't1' && call.params.itemsView === 'summary').map(call => call.params.cursor ?? null), [null, '1', '2']);
  const priorRequests = current.calls.filter(call => call.params.itemsView === 'summary').length;
  const second = await current.collect({ checkpoint: first.checkpoint, limits: { pageSize: 1 } });
  assert.equal(second.events.length, 0);
  assert.equal(current.calls.filter(call => call.params.itemsView === 'summary').length, priorRequests);
});

test('a fatal response in one thread restarts the read client and preserves other threads', async () => {
  const current = fixture({ threads: [thread('bad'), thread('good', { sessionId: 'session-2' })], turns: { bad: [turn('bad-turn')], good: [turn('good-turn')] }, items: { 'good-turn': [prompt('good-prompt')] }, fail(method, params) { if (params.threadId === 'bad' && params.itemsView === 'summary') throw Object.assign(new Error('raw private tool output'), { code: 'response_limit' }); } });
  const result = await current.collect();
  assert.deepEqual(result.coverage, { complete: false, issues: ['response_limit'] });
  assert.equal(result.events.length, 1);
  assert.equal(result.events[0].threadId, 'good');
  assert.equal(current.closed.length, 2);
});

function transportFixture(reply) {
  const child = new EventEmitter();
  child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  const calls = [], kills = [];
  let input = '', finished = false;
  const finish = () => { if (!finished) { finished = true; child.emit('close', 0); } };
  child.kill = signal => { kills.push(signal); finish(); return true; };
  child.stdin.on('finish', finish);
  child.stdin.on('data', chunk => {
    input += chunk.toString();
    let index;
    while ((index = input.indexOf('\n')) !== -1) {
      const request = JSON.parse(input.slice(0, index)); input = input.slice(index + 1); calls.push(request.method);
      if (!request.id) continue;
      queueMicrotask(() => { if (request.method === 'initialize') child.stdout.write(`${JSON.stringify({ id: request.id, result: {} })}\n`); else reply(request, child); });
    }
  });
  return { child, calls, kills, spawnProcess(executable, args, options) { assert.equal(executable, 'test-codex'); assert.deepEqual(args, ['app-server', '--stdio']); assert.equal(options.shell, false); assert.equal(options.windowsHide, true); return child; } };
}

test('transport permits only read RPC and closes its own child', async () => {
  const fixture = transportFixture((request, child) => child.stdout.write(`${JSON.stringify({ id: request.id, result: { data: [] } })}\n`));
  const client = await createCodexHistoryClient({ codexPath: 'test-codex', spawnProcess: fixture.spawnProcess });
  assert.deepEqual(await client.request('thread/list', {}), { data: [] });
  await assert.rejects(client.request('turn/start', {}), { code: 'disallowed_method' });
  await client.close();
  assert.equal(fixture.calls.includes('turn/start'), false);
  assert.equal(fixture.child.stdin.writableFinished, true);
  assert.deepEqual(fixture.kills, []);
});

test('oversized or invalid transport responses fail without leaking content', async () => {
  for (const payload of ['not-json SECRET\n', `${JSON.stringify({ id: 2, result: 'SECRET'.repeat(100) })}\n`]) {
    const fixture = transportFixture((request, child) => child.stdout.write(payload));
    const client = await createCodexHistoryClient({ codexPath: 'test-codex', spawnProcess: fixture.spawnProcess, limits: { responseBytes: 200 } });
    await assert.rejects(client.request('thread/list', {}), error => ['invalid_response', 'response_limit'].includes(error.code) && !error.message.includes('SECRET'));
    await client.close();
    assert.equal(fixture.kills.length, 1);
  }
});

test('abort and request timeout terminate only the current client subprocess', async () => {
  const controller = new AbortController(), first = transportFixture(() => {});
  const client = await createCodexHistoryClient({ codexPath: 'test-codex', spawnProcess: first.spawnProcess, signal: controller.signal });
  const pending = client.request('thread/list', {}); controller.abort();
  await assert.rejects(pending, { name: 'AbortError' }); await client.close();
  assert.equal(first.kills.length, 1);
  const second = transportFixture(() => {});
  const timed = await createCodexHistoryClient({ codexPath: 'test-codex', spawnProcess: second.spawnProcess, limits: { requestMs: 10 } });
  await assert.rejects(timed.request('thread/list', {}), { code: 'request_timeout' }); await timed.close();
  assert.equal(second.kills.length, 1);
});
