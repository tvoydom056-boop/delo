import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, rm, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from '../serve.mjs';
import { ActivityStore } from '../activity/store.mjs';

const day = '2026-11-29';
const deferred = () => { let resolve; const promise = new Promise(accept => { resolve = accept; }); return { promise, resolve }; };
const history = () => ({ events: [{ id: 'prompt-a', kind: 'prompt', threadId: 'dialog-a', turnId: 'turn-a', text: 'Проверить дневник', at: `${day}T10:00:00Z` }], threads: [{ id: 'dialog-a', title: 'Синтетический диалог', projectId: 'selected', projectLabel: 'Тест', source: 'cli' }], turns: [], coverage: { complete: true, issues: [] }, checkpoint: { version: 1 } });
const analysis = () => ({ summary: 'Итог синтетического диалога.', topics: [], outcomes: [], nextSteps: [], coverage: { complete: true, issues: [] } });

async function fixture(t, options = {}, { lazy = false } = {}) {
  const base = await mkdtemp(path.join(tmpdir(), 'rpg-activity-api-'));
  const directory = path.join(base, 'site'), dataDirectory = path.join(base, 'data');
  await mkdir(directory); await writeFile(path.join(directory, 'index.html'), '<h1>Локальная игра</h1>'); await writeFile(path.join(directory, 'app.mjs'), 'export const local = true;');
  const store = lazy ? null : new ActivityStore(dataDirectory);
  let collects = 0, analyses = 0;
  const server = createServer({ directory, activityOptions: { directory: dataDirectory, scopes: [{ id: 'selected', label: 'Тест', cwd: directory }], ...(store ? { store } : {}), clock: () => new Date(`${day}T10:01:00Z`), auto: false, collect: async () => { collects++; return history(); }, analyze: async () => { analyses++; return analysis(); }, ...options } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const port = server.address().port, url = `http://127.0.0.1:${port}`;
  t.after(async () => {
    await server.activity.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    store?.close();
    if (path.dirname(path.resolve(base)) !== path.resolve(tmpdir())) throw new Error('Unexpected fixture path');
    await rm(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });
  const request = (pathname = `/api/activity/report?day=${day}`, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const outgoing = http.request({ hostname: '127.0.0.1', port, path: pathname, method, headers }, incoming => {
      const chunks = []; incoming.on('data', chunk => chunks.push(chunk)); incoming.on('end', () => { const text = Buffer.concat(chunks).toString('utf8'); let json; try { json = JSON.parse(text); } catch {} resolve({ status: incoming.statusCode, headers: incoming.headers, text, json }); });
    });
    outgoing.on('error', reject); if (body !== undefined) outgoing.write(body); outgoing.end();
  });
  return { server, url, port, directory, dataDirectory, request, counts: () => ({ collects, analyses }) };
}

test('ordinary static requests keep activity lazy and never create a database or start analysis', async t => {
  const f = await fixture(t, {}, { lazy: true });
  assert.equal((await f.request('/')).status, 200);
  assert.equal((await f.request('/app.mjs')).status, 200);
  assert.deepEqual(f.counts(), { collects: 0, analyses: 0 });
  await assert.rejects(access(f.dataDirectory));
});

test('first report GET automatically starts collection and polling eventually returns the report without manual import', async t => {
  const gate = deferred(); let collects = 0;
  const f = await fixture(t, { auto: true, collect: async () => { collects++; await gate.promise; return history(); } });
  const first = await f.request();
  assert.equal(first.status, 200); assert.equal(first.json.report, null); assert.equal(first.json.sync.running, true);
  assert.equal(first.headers['cache-control'], 'no-store'); assert.equal(first.headers['x-content-type-options'], 'nosniff'); assert.equal(first.headers['cross-origin-resource-policy'], 'same-origin');
  assert.match(first.headers['x-activity-token'], /^[a-f0-9]{64}$/);
  assert.equal((await f.request()).json.sync.running, true); assert.equal(collects, 1);
  gate.resolve();
  let final;
  for (let attempt = 0; attempt < 30; attempt++) { final = await f.request(); if (!final.json.sync.running) break; await new Promise(resolve => setImmediate(resolve)); }
  assert.equal(final.json.sync.running, false); assert.equal(final.json.report.coverage.promptCount, 1);
  assert.equal(collects, 1); assert.equal(f.counts().analyses, 1);
});

test('loopback Host, Origin and Sec-Fetch guards deny other sites before model work', async t => {
  const f = await fixture(t);
  for (const headers of [
    { Host: `evil.example:${f.port}` }, { Host: `127.0.0.1:${f.port + 1}` },
    { Origin: 'https://evil.example' }, { Origin: 'null' }, { Origin: `https://127.0.0.1:${f.port}` },
    { 'Sec-Fetch-Site': 'cross-site' }, { 'Sec-Fetch-Site': 'same-site' },
  ]) assert.equal((await f.request(undefined, { headers })).status, 403);
  assert.equal((await f.request(undefined, { headers: { Host: `localhost:${f.port}`, Origin: `http://localhost:${f.port}`, 'Sec-Fetch-Site': 'same-origin' } })).status, 200);
  assert.deepEqual(f.counts(), { collects: 0, analyses: 0 });
});

test('paths and methods are bounded and invalid dates cannot request arbitrary files', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/api/activity/unknown')).status, 404);
  assert.equal((await f.request('/api/activity/sync')).status, 405);
  assert.equal((await f.request('/api/activity/report', { method: 'POST', body: '{}' })).status, 405);
  assert.equal((await f.request('/api/activity/report', { method: 'OPTIONS' })).status, 405);
  for (const value of ['2026-02-31', '../../secret.txt', '2026-11-29junk']) assert.equal((await f.request(`/api/activity/report?day=${encodeURIComponent(value)}`)).status, 400);
  assert.deepEqual(f.counts(), { collects: 0, analyses: 0 });
});

test('POST requires this server session token, including safe rejection of non-ASCII tokens', async t => {
  const f = await fixture(t), second = await fixture(t);
  const firstToken = (await f.request()).headers['x-activity-token'], secondToken = (await second.request()).headers['x-activity-token'];
  for (const token of [null, 'short', '0'.repeat(64), secondToken, '\u00e9'.repeat(64)]) {
    const headers = { 'Content-Type': 'application/json', ...(token ? { 'X-Activity-Token': token } : {}) };
    assert.equal((await f.request('/api/activity/sync', { method: 'POST', headers, body: JSON.stringify({ day }) })).status, 403);
  }
  assert.notEqual(firstToken, secondToken);
  assert.deepEqual(f.counts(), { collects: 0, analyses: 0 });
});

test('POST rejects wrong media, malformed/oversized JSON and extra fields before starting a job', async t => {
  const f = await fixture(t), token = (await f.request()).headers['x-activity-token'];
  const post = (body, contentType = 'application/json') => f.request('/api/activity/sync', { method: 'POST', headers: { 'Content-Type': contentType, 'X-Activity-Token': token }, body });
  assert.equal((await post(JSON.stringify({ day }), 'text/plain')).status, 415);
  assert.equal((await post(JSON.stringify({ day }), 'application/jsonp')).status, 415);
  for (const body of ['not-json', 'null', '[]', '{}', JSON.stringify({ day: '2026-02-31' }), JSON.stringify({ day, extra: true })]) assert.equal((await post(body)).status, 400);
  assert.equal((await post('x'.repeat(1025))).status, 413);
  assert.deepEqual(f.counts(), { collects: 0, analyses: 0 });
});

test('authorized POST returns 202 status and repeated same-day POST shares an active job', async t => {
  const gate = deferred(); let collects = 0;
  const f = await fixture(t, { collect: async () => { collects++; await gate.promise; return history(); } });
  const token = (await f.request()).headers['x-activity-token'];
  const options = { method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', 'X-Activity-Token': token, Origin: f.url }, body: JSON.stringify({ day }) };
  const first = await f.request('/api/activity/sync', options), second = await f.request('/api/activity/sync', options);
  assert.equal(first.status, 202); assert.equal(second.status, 202);
  assert.equal(first.json.sync.running, true); assert.equal(second.json.sync.running, true); assert.equal(collects, 1);
  assert.equal((await f.request()).json.sync.running, true);
  gate.resolve();
  let final;
  for (let attempt = 0; attempt < 30; attempt++) { final = await f.request(); if (!final.json.sync.running) break; await new Promise(resolve => setImmediate(resolve)); }
  assert.equal(final.json.sync.running, false); assert.equal(final.json.report.prompts.length, 1);
});
