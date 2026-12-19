import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';

const RPC_METHODS = new Set(['initialize', 'thread/list', 'thread/turns/list', 'thread/items/list']);
const DEFAULT_LIMITS = { requestMs: 15000, processMs: 120000, responseBytes: 4 * 1024 * 1024, maxRpc: 400, maxPages: 100, maxThreads: 500, maxEvents: 10000, maxText: 120000, pageSize: 25, maxRestarts: 2 };
const SOURCE_KINDS = ['cli', 'vscode', 'exec', 'appServer', 'unknown'];
const OWN_SOURCE = /^(?:activity[-_:/.]?diary|personal[-_]?rpg[-_:/.]activity|rpg[-_:/.]diary|codex[-_:/.]diary|diary[-_:/.](?:import|analysis)|automation|scheduled|heartbeat|synthetic|goal|ci|test[-_:/.]fixture)(?:$|[-_:/.])/i;

function failure(code) {
  const error = new Error(`Codex history: ${code}`);
  error.code = code;
  return error;
}

function aborted(signal) {
  if (signal?.aborted) throw signal.reason instanceof Error ? signal.reason : new DOMException('History collection aborted', 'AbortError');
}

export async function createCodexHistoryClient({ codexPath = 'codex', signal, limits = {}, spawnProcess = spawn } = {}) {
  const bounds = { ...DEFAULT_LIMITS, ...limits };
  aborted(signal);
  const child = spawnProcess(codexPath, ['app-server', '--stdio'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, shell: false });
  const pending = new Map();
  let buffer = '', nextId = 0, requests = 0, stopped = false, closed = false, fatal = null;
  const fail = error => {
    fatal ??= error;
    for (const request of pending.values()) { clearTimeout(request.timer); request.reject(error); }
    pending.clear();
  };
  const stop = error => {
    fail(error);
    if (!stopped) { stopped = true; child.stdin.destroy(); child.kill(); }
  };
  const onAbort = () => stop(signal.reason instanceof Error ? signal.reason : new DOMException('History collection aborted', 'AbortError'));
  signal?.addEventListener('abort', onAbort, { once: true });
  const lifetime = setTimeout(() => stop(failure('process_timeout')), bounds.processMs);
  lifetime.unref?.();
  child.stderr.on('data', () => {});
  child.stdin.on('error', () => fail(failure('transport_closed')));
  child.on('error', () => { stopped = true; fail(failure('unavailable')); });
  child.on('close', () => { closed = true; stopped = true; fail(failure('transport_closed')); });
  child.stdout.setEncoding('utf8');
  child.stdout.on('error', () => stop(failure('transport_closed')));
  child.stdout.on('data', chunk => {
    if (fatal) return;
    buffer += chunk;
    let end;
    while ((end = buffer.indexOf('\n')) !== -1) {
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
      if (Buffer.byteLength(line) > bounds.responseBytes) { stop(failure('response_limit')); return; }
      if (!line.trim()) continue;
      let message;
      try { message = JSON.parse(line); } catch { stop(failure('invalid_response')); return; }
      if (message.method && message.id != null) { stop(failure('unexpected_server_request')); return; }
      const request = pending.get(message.id);
      if (!request) continue;
      pending.delete(message.id); clearTimeout(request.timer);
      if (message.error) request.reject(failure(message.error.code === -32601 || message.error.code === -32600 ? 'unsupported_store' : 'rpc_error'));
      else if (Object.hasOwn(message, 'result')) request.resolve(message.result);
      else request.reject(failure('invalid_response'));
    }
    if (Buffer.byteLength(buffer) > bounds.responseBytes) stop(failure('response_limit'));
  });

  const client = {
    async request(method, params) {
      aborted(signal);
      if (!RPC_METHODS.has(method)) throw failure('disallowed_method');
      if (fatal) throw fatal;
      if (stopped) throw failure('transport_closed');
      if (++requests > bounds.maxRpc) throw failure('rpc_limit');
      return new Promise((resolve, reject) => {
        const id = ++nextId;
        const timer = setTimeout(() => { pending.delete(id); stop(failure('request_timeout')); reject(failure('request_timeout')); }, bounds.requestMs);
        pending.set(id, { resolve, reject, timer });
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
    },
    async close() {
      clearTimeout(lifetime);
      signal?.removeEventListener('abort', onAbort);
      if (!closed && !child.stdin.destroyed) child.stdin.end();
      if (!closed) await new Promise(resolve => {
        const timer = setTimeout(() => { if (!closed) child.kill(); resolve(); }, 500);
        child.once('close', () => { clearTimeout(timer); resolve(); });
      });
      if (!closed) await new Promise(resolve => {
        const timer = setTimeout(() => { if (!closed) child.kill('SIGKILL'); resolve(); }, 500);
        child.once('close', () => { clearTimeout(timer); resolve(); });
      });
      fail(failure('transport_closed'));
    }
  };
  try {
    await client.request('initialize', { clientInfo: { name: 'personal_rpg_activity_diary', version: '1.0.0' }, capabilities: { experimentalApi: false, explicitGatewayOauth: true } });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'initialized' })}\n`);
    return client;
  } catch (error) { await client.close(); throw error; }
}

const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const milliseconds = value => typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
const iso = value => value == null || !Number.isFinite(value) ? null : new Date(value).toISOString();

export function historyDayRange(date, timezone) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) throw failure('invalid_date');
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const key = instant => {
    const parts = Object.fromEntries(formatter.formatToParts(instant).map(part => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const midnight = day => {
    const target = Date.parse(`${day}T00:00:00Z`);
    let lo = target - 36 * 3600000, hi = target + 36 * 3600000;
    while (hi - lo > 1) { const middle = Math.floor((lo + hi) / 2); if (key(middle) < day) lo = middle; else hi = middle; }
    if (key(hi) !== day) throw failure('invalid_date');
    return hi;
  };
  const nextDay = new Date(Date.parse(`${date}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
  return { start: midnight(date), end: midnight(nextDay) };
}

function matchingScope(cwd, scopes) {
  if (typeof cwd !== 'string') return null;
  const windows = /^[a-z]:[\\/]/i.test(cwd) || cwd.startsWith('\\\\');
  const paths = windows ? path.win32 : path.posix;
  const normalized = paths.resolve(cwd);
  return [...scopes].sort((a, b) => b.cwd.length - a.cwd.length).find(scope => {
    const relative = paths.relative(paths.resolve(scope.cwd), normalized);
    return relative === '' || (relative !== '..' && !relative.startsWith(`..${paths.sep}`) && !paths.isAbsolute(relative));
  }) ?? null;
}

export function isHumanHistoryThread(thread) {
  if (thread.parentThreadId || thread.source?.subAgent || /^subagent/i.test(String(thread.source))) return false;
  const source = typeof thread.source === 'string' ? thread.source : thread.source?.custom ?? '';
  return !OWN_SOURCE.test(source) && !OWN_SOURCE.test(thread.threadSource ?? '');
}

export function historyPromptText(content) {
  if (!Array.isArray(content)) return { text: '', issue: 'unsupported_prompt_content' };
  let text = content.filter(part => part?.type === 'text' && typeof part.text === 'string').map(part => part.text).join('\n');
  text = text.replace(/<codex_internal_context\b[^>]*>[\s\S]*?<\/codex_internal_context>/gi, '')
    .replace(/<environment_context\b[^>]*>[\s\S]*?<\/environment_context>/gi, '')
    .replace(/^\s*# AGENTS\.md instructions for[^\n]*\r?\n+\s*<INSTRUCTIONS>[\s\S]*?<\/INSTRUCTIONS>/i, '')
    .trim();
  if (/<\/?codex_internal_context\b/i.test(text)) return { text: '', issue: 'ambiguous_internal_prompt' };
  if (/^Continue working toward the active thread goal\./.test(text)) return { text: '' };
  if (/^User set the goal:/.test(text)) return { text: '', issue: 'ambiguous_goal_prompt' };
  if (!text && content.some(part => part?.type !== 'text')) return { text: '', issue: 'non_text_prompt' };
  return { text };
}

function records(value, limit) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).slice(0, limit).filter(([key, item]) => key.length < 200 && typeof item === 'string' && item.length < 200));
}

export async function collectHistory({ codexPath, scopes, date, timezone = 'Asia/Baku', checkpoint = {}, signal, now = Date.now(), clientFactory = createCodexHistoryClient, limits = {} }) {
  const bounds = { ...DEFAULT_LIMITS, ...limits };
  if (!Array.isArray(scopes) || !scopes.length || scopes.some(scope => typeof scope?.id !== 'string' || !scope.id || typeof scope.label !== 'string' || !scope.label || typeof scope.cwd !== 'string' || !(path.win32.isAbsolute(scope.cwd) || path.posix.isAbsolute(scope.cwd)))) throw failure('invalid_scopes');
  const range = historyDayRange(date, timezone);
  const nowMs = now instanceof Date ? now.getTime() : typeof now === 'number' ? now : Date.parse(now);
  if (!Number.isFinite(nowMs)) throw failure('invalid_now');
  const until = Math.min(range.end, nowMs + 1);
  const key = hash({ date, timezone, scopes: scopes.map(({ id, cwd }) => ({ id, cwd })).sort((a, b) => String(a.id).localeCompare(String(b.id))) });
  const prior = checkpoint?.version === 1 && checkpoint.key === key ? checkpoint : {};
  const next = { version: 1, key, eventHashes: records(prior.eventHashes, bounds.maxEvents), turnHashes: records(prior.turnHashes, bounds.maxEvents), completedTurns: records(prior.completedTurns, bounds.maxEvents), scannedAt: iso(nowMs) };
  const issues = new Set(), threads = [], events = new Map(), turns = new Map(), seenTurns = new Set();
  const issue = code => issues.add(code);
  const deadline = Date.now() + bounds.processMs;
  let client, restarts = 0;
  const openClient = () => clientFactory({ codexPath, signal, limits: { ...bounds, processMs: Math.max(1, deadline - Date.now()) } });
  async function pages(method, params, visit) {
    let cursor;
    const seen = new Set();
    for (let count = 0; count < bounds.maxPages; count++) {
      aborted(signal);
      if (Date.now() >= deadline) throw failure('collection_timeout');
      const pageRequest = { ...params, limit: bounds.pageSize, ...(cursor ? { cursor } : {}) };
      const result = await client.request(method, pageRequest);
      if (!Array.isArray(result?.data)) throw failure('invalid_response');
      if (await visit(result.data, pageRequest) === false) return true;
      if (!result.nextCursor) return true;
      if (typeof result.nextCursor !== 'string' || seen.has(result.nextCursor)) throw failure('pagination_loop');
      cursor = result.nextCursor; seen.add(cursor);
    }
    issue('page_limit');
    return false;
  }
  try {
    aborted(signal);
    if (until <= range.start) issue('future_date');
    else {
      client = await openClient();
      const found = new Map();
      for (const archived of [false, true]) {
        await pages('thread/list', { modelProviders: [], sourceKinds: SOURCE_KINDS, archived, sortKey: 'updated_at', sortDirection: 'desc', useStateDbOnly: true }, rows => {
          for (const thread of rows) {
            const scope = matchingScope(thread.cwd, scopes);
            if (!scope || !isHumanHistoryThread(thread)) continue;
            if (typeof thread.id !== 'string' || !thread.id) { issue('missing_thread_id'); continue; }
            if (!found.has(thread.id) && found.size >= bounds.maxThreads) { issue('thread_limit'); return false; }
            found.set(thread.id, { thread, scope });
          }
        });
      }
      const ordered = [...found.values()].sort((a, b) => Number(Boolean(a.thread.forkedFromId)) - Number(Boolean(b.thread.forkedFromId)) || Number(a.thread.createdAt ?? 0) - Number(b.thread.createdAt ?? 0));
      for (const { thread, scope } of ordered) {
        aborted(signal);
        let relevant = false;
        const sessionId = typeof thread.sessionId === 'string' && thread.sessionId ? thread.sessionId : thread.id;
        if (!thread.sessionId) issue('missing_session_id');
        if (!['cli', 'vscode', 'exec', 'appServer'].includes(thread.source)) issue('unknown_thread_source');
        if (thread.source === 'exec' && !thread.threadSource) issue('unclassified_exec_source');
        try {
          await pages('thread/turns/list', { threadId: thread.id, itemsView: 'notLoaded', sortDirection: 'desc' }, async (rows, pageRequest) => {
            let summaries;
            for (const turn of rows) {
              if (typeof turn.id !== 'string' || !turn.id) { issue('missing_turn_id'); continue; }
              const started = milliseconds(turn.startedAt) == null ? null : turn.startedAt * 1000;
              const completed = milliseconds(turn.completedAt) == null ? null : turn.completedAt * 1000;
              if (started != null && started >= until) continue;
              if (started != null && started < range.start && completed != null && completed < range.start) return false;
              if (started == null) issue('missing_turn_time');
              relevant = true;
              const normalized = { id: turn.id, threadId: thread.id, startedAt: iso(started), completedAt: iso(completed), status: typeof turn.status === 'string' ? turn.status : 'unknown' };
              const turnKey = `${sessionId}:${turn.id}`;
              if (seenTurns.has(turnKey)) continue;
              seenTurns.add(turnKey);
              const turnHash = hash({ id: normalized.id, startedAt: normalized.startedAt, completedAt: normalized.completedAt, status: normalized.status });
              if (next.turnHashes[turnKey] !== turnHash) { turns.set(turnKey, normalized); next.turnHashes[turnKey] = turnHash; }
              if (completed != null && next.completedTurns[turnKey] === turnHash) continue;
              let itemsComplete = true;
              const itemIssue = code => { itemsComplete = false; issue(code); };
              if (!summaries) {
                const response = await client.request('thread/turns/list', { ...pageRequest, itemsView: 'summary' });
                if (!Array.isArray(response?.data)) throw failure('invalid_response');
                summaries = new Map(response.data.map(value => [value.id, value]));
              }
              const projected = summaries.get(turn.id);
              if (!projected || projected.itemsView !== 'summary' || !Array.isArray(projected.items)) { itemIssue('unsupported_summary'); continue; }
              for (const item of projected.items) {
                  if (!item || (item.type !== 'userMessage' && item.type !== 'agentMessage')) continue;
                  const kind = item.type === 'userMessage' ? 'prompt' : 'answer';
                  if (kind === 'answer' && item.phase !== 'final_answer' && item.phase !== 'final') { if (item.phase == null) itemIssue('missing_answer_phase'); continue; }
                  const prompt = kind === 'prompt' ? historyPromptText(item.content) : { text: typeof item.text === 'string' ? item.text.trim() : '' };
                  if (prompt.issue) itemIssue(prompt.issue);
                  if (!prompt.text) continue;
                  if (prompt.text.length > bounds.maxText) { itemIssue('message_limit'); continue; }
                  if (typeof item.id !== 'string' || !item.id) { itemIssue('missing_item_id'); continue; }
                  const atMs = kind === 'prompt' ? milliseconds(item.startedAtMs) : milliseconds(item.completedAtMs) ?? milliseconds(item.startedAtMs);
                  if (atMs == null) { itemIssue('missing_item_time'); continue; }
                  if (atMs < range.start || atMs >= until) continue;
                  const id = `codex:${hash([sessionId, turn.id, item.id]).slice(0, 32)}`;
                  const event = { id, threadId: thread.id, turnId: turn.id, itemId: item.id, kind, at: iso(atMs), text: prompt.text, ...(kind === 'answer' ? { phase: 'final' } : {}) };
                  const eventHash = hash({ kind: event.kind, at: event.at, text: event.text, phase: event.phase });
                  if (events.has(id)) continue;
                  if (next.eventHashes[id] === eventHash) continue;
                  if (events.size >= bounds.maxEvents) throw failure('event_limit');
                  events.set(id, event); next.eventHashes[id] = eventHash;
              }
              if (completed != null && completed < until && itemsComplete && projected.completedAt === turn.completedAt && projected.status === turn.status) next.completedTurns[turnKey] = turnHash;
            }
          });
        } catch (error) {
          aborted(signal);
          issue(error.code ?? 'history_read_failed');
          if (['response_limit', 'invalid_response', 'transport_closed', 'request_timeout', 'unavailable'].includes(error.code) && restarts++ < bounds.maxRestarts && Date.now() < deadline) { await client.close(); client = await openClient(); }
        }
        if (relevant) threads.push({ id: thread.id, title: typeof thread.name === 'string' ? thread.name : 'Диалог Codex', projectId: scope.id, projectLabel: scope.label, source: typeof thread.source === 'string' ? thread.source : thread.source?.custom ?? 'unknown', forkedFromId: thread.forkedFromId ?? null, parentThreadId: thread.parentThreadId ?? null, sessionId });
      }
    }
  } catch (error) {
    aborted(signal);
    issue(error.code ?? 'history_unavailable');
  } finally { await client?.close(); }
  return { threads, events: [...events.values()].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)), turns: [...turns.values()], coverage: { complete: issues.size === 0, issues: [...issues] }, checkpoint: next };
}
