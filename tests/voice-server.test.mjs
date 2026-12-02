import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createServer } from '../serve.mjs';
import { MAX_AUDIO_BYTES } from '../voice-server.mjs';

async function fixture(t, options = {}) {
  const base = await mkdtemp(path.join(tmpdir(), 'rpg-voice-tests-'));
  const directory = path.join(base, 'site'), tempDirectory = path.join(base, 'audio');
  await mkdir(directory); await mkdir(tempDirectory);
  await writeFile(path.join(directory, 'index.html'), '<h1>Локальная игра</h1>');
  await writeFile(path.join(directory, 'app.mjs'), 'export const local = true;');
  await writeFile(path.join(base, 'secret.txt'), 'outside the static root');
  const server = createServer({ directory, voiceOptions: { availability: async () => true, recognize: async () => ({ text: 'Готов результат', seconds: 4 }), tempDirectory, ...options } });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
    if (path.dirname(path.resolve(base)) !== path.resolve(tmpdir())) throw new Error('Unexpected fixture path');
    await rm(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, tempDirectory, server, post: (body = Buffer.from('fake audio'), headers = {}) => fetch(`${url}/api/voice/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/webm;codecs=opus', ...headers }, body }) };
}

test('voice status is local and accurately reports missing dependencies without starting recognition', async t => {
  let calls = 0, ready = false;
  const current = await fixture(t, { availability: async () => ready, recognize: async () => { calls++; } });
  const response = await fetch(`${current.url}/api/voice/status`);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { available: false, local: true, model: 'small', maxSeconds: 90 });
  ready = true;
  assert.deepEqual(await (await fetch(`${current.url}/api/voice/status`)).json(), { available: true, local: true, model: 'small', maxSeconds: 90 });
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(current.tempDirectory), []);
});

test('raw browser audio is passed through one temporary file and removed before success is returned', async t => {
  const bytes = Buffer.from('fake local audio');
  const current = await fixture(t, { recognize: async (filename, options) => {
    assert.equal(path.extname(filename), '.webm');
    assert.deepEqual(await readFile(filename), bytes);
    assert.equal(options.timeoutMs, 120000);
    assert.equal(options.signal.aborted, false);
    return { text: '  Я проверил кнопку. Потратил двадцать минут.  ', seconds: 5.25 };
  } });
  const response = await current.post(bytes, { Origin: current.url });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { text: 'Я проверил кнопку. Потратил двадцать минут.', seconds: 5.25 });
  assert.deepEqual(await readdir(current.tempDirectory), []);
});

test('each supported recorder media type is accepted while remote and opaque origins are refused', async t => {
  let calls = 0;
  const current = await fixture(t, { recognize: async () => { calls++; return { text: 'Готово', seconds: 1 }; } });
  for (const type of ['audio/webm', 'audio/ogg', 'audio/wav', 'audio/mp4']) {
    const response = await current.post(Buffer.from('audio'), { 'Content-Type': type, Origin: current.url });
    assert.equal(response.status, 200);
    await response.json();
  }
  for (const Origin of ['https://example.com', 'null', 'http://127.0.0.1:1', 'http://evil.example']) {
    const response = await current.post(Buffer.from('audio'), { Origin });
    assert.equal(response.status, 403);
    assert.equal(typeof (await response.json()).error, 'string');
  }
  assert.equal(calls, 4);
  assert.deepEqual(await readdir(current.tempDirectory), []);
});

test('empty, unsupported and oversized uploads never reach the recognizer', async t => {
  let calls = 0;
  const current = await fixture(t, { recognize: async () => { calls++; } });
  const empty = await current.post(Buffer.alloc(0));
  assert.equal(empty.status, 400); await empty.json();
  const unsupported = await current.post(Buffer.from('text'), { 'Content-Type': 'text/plain' });
  assert.equal(unsupported.status, 415); await unsupported.json();
  const oversized = await current.post(Buffer.alloc(MAX_AUDIO_BYTES + 1));
  assert.equal(oversized.status, 413); await oversized.json();
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(current.tempDirectory), []);
});

test('the body limit also rejects chunked uploads without a Content-Length header', async t => {
  let calls = 0;
  const current = await fixture(t, { recognize: async () => { calls++; } });
  const result = await new Promise((resolve, reject) => {
    const request = http.request(`${current.url}/api/voice/transcribe`, { method: 'POST', headers: { 'Content-Type': 'audio/ogg' } }, response => {
      let body = '';
      response.setEncoding('utf8'); response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(body) }));
    });
    request.on('error', reject);
    request.write(Buffer.alloc(MAX_AUDIO_BYTES)); request.end(Buffer.alloc(1));
  });
  assert.equal(result.status, 413);
  assert.match(result.body.error, /8/);
  assert.equal(calls, 0);
  assert.deepEqual(await readdir(current.tempDirectory), []);
});

test('simultaneous recognition returns 429 and releases the slot after completion', async t => {
  let enter, release;
  const entered = new Promise(resolve => { enter = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const current = await fixture(t, { recognize: async () => { enter(); await gate; return { text: 'Результат', seconds: 2 }; } });
  t.after(release);
  const pending = current.post();
  await entered;
  try {
    const busy = await current.post();
    assert.equal(busy.status, 429); await busy.json();
  } finally { release(); }
  const response = await pending;
  assert.equal(response.status, 200); await response.json();
  assert.deepEqual(await readdir(current.tempDirectory), []);
  const next = await current.post();
  assert.equal(next.status, 200); await next.json();
});

test('recognizer failures and empty or overlong results always delete audio and keep diagnostics private', async t => {
  let outcome = 'failure';
  const current = await fixture(t, { recognize: async () => {
    if (outcome === 'failure') throw new Error('secret: C:/private/model');
    if (outcome === 'unavailable') throw Object.assign(new Error('Локальная модель не найдена.'), { status: 503 });
    if (outcome === 'empty') return { text: ' ', seconds: 3 };
    return { text: 'Слишком длинная речь', seconds: 90.1 };
  } });
  for (const [value, status] of [['failure', 500], ['unavailable', 503], ['empty', 422], ['long', 413]]) {
    outcome = value;
    const response = await current.post();
    assert.equal(response.status, status);
    const body = await response.json();
    assert.equal(typeof body.error, 'string');
    assert.doesNotMatch(body.error, /secret|private|C:\//);
    assert.deepEqual(await readdir(current.tempDirectory), []);
  }
});

test('unknown voice routes and incorrect methods return JSON without invoking recognition', async t => {
  let calls = 0;
  const current = await fixture(t, { recognize: async () => { calls++; } });
  for (const [pathname, method, status] of [['/api/voice/missing', 'GET', 404], ['/api/voice/status', 'POST', 405], ['/api/voice/transcribe', 'GET', 405]]) {
    const response = await fetch(current.url + pathname, { method });
    assert.equal(response.status, status);
    assert.equal(typeof (await response.json()).error, 'string');
  }
  assert.equal(calls, 0);
});

test('the existing static app still loads and encoded traversal cannot expose neighboring files', async t => {
  const current = await fixture(t);
  const index = await fetch(current.url + '/');
  assert.equal(index.status, 200);
  assert.equal(await index.text(), '<h1>Локальная игра</h1>');
  const script = await fetch(current.url + '/app.mjs');
  assert.match(script.headers.get('content-type'), /javascript/);
  assert.equal(await script.text(), 'export const local = true;');
  const traversal = await fetch(current.url + '/%2e%2e%2fsecret.txt');
  assert.equal(traversal.status, 403);
  assert.doesNotMatch(await traversal.text(), /outside the static root/);
  const missing = await fetch(current.url + '/not-found');
  assert.equal(missing.status, 404);
});
