import { spawn } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_AUDIO_BYTES = 8 * 1024 * 1024;
export const MAX_AUDIO_SECONDS = 90;
const worker = fileURLToPath(new URL('./voice_transcribe.py', import.meta.url));
const audioTypes = { 'audio/webm': '.webm', 'audio/ogg': '.ogg', 'audio/wav': '.wav', 'audio/mp4': '.mp4' };
const statusCodes = { unavailable: 503, audio: 400, duration: 413, empty: 422, processing: 500 };

function voiceError(status, message) { return Object.assign(new Error(message), { status }); }
function json(response, status, value) {
  if (response.destroyed) return;
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

function runWorker(args, { timeoutMs = 120000, signal } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.RPG_PYTHON || 'python', ['-X', 'utf8', worker, ...args], {
      shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, PYTHONUTF8: '1', HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1', CT2_VERBOSE: '0' },
    });
    let output = '', stopped = null;
    const stop = error => { if (!stopped) { stopped = error; child.kill(); } };
    const timer = setTimeout(() => stop(voiceError(504, 'Распознавание заняло слишком много времени. Попробуйте более короткую запись.')), timeoutMs);
    const abort = () => stop(voiceError(408, 'Запись отменена.'));
    if (signal?.aborted) abort(); else signal?.addEventListener('abort', abort, { once: true });
    const clear = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      output += chunk;
      if (output.length > 100000) stop(voiceError(500, 'Не удалось прочитать результат локального распознавания.'));
    });
    child.once('error', () => { clear(); reject(voiceError(503, 'Не удалось запустить локальный Python. Проверьте настройку RPG_PYTHON.')); });
    child.once('close', code => {
      clear();
      if (stopped) return reject(stopped);
      let value;
      try { value = JSON.parse(output); } catch { return reject(voiceError(500, 'Локальное распознавание не вернуло результат.')); }
      if (!value || typeof value !== 'object') return reject(voiceError(500, 'Локальное распознавание вернуло некорректный результат.'));
      if (typeof value.error === 'string') return reject(voiceError(statusCodes[value.code] || 500, value.error.slice(0, 500)));
      if (code !== 0) return reject(voiceError(500, 'Не удалось выполнить локальное распознавание.'));
      resolve(value);
    });
  });
}

function readAudio(request) {
  return new Promise((resolve, reject) => {
    let size = 0, chunks = [], settled = false;
    const timer = setTimeout(() => fail(voiceError(408, 'Запись не успела загрузиться. Попробуйте ещё раз.')), 30000);
    const cleanup = () => { clearTimeout(timer); request.off('data', data); request.off('end', end); request.off('error', error); request.off('aborted', aborted); };
    const fail = reason => { if (settled) return; settled = true; chunks = []; clearTimeout(timer); reject(reason); request.resume(); };
    const data = chunk => {
      if (settled) return;
      size += chunk.length;
      if (size > MAX_AUDIO_BYTES) return fail(voiceError(413, 'Размер записи должен быть не больше 8 МБ.'));
      chunks.push(chunk);
    };
    const end = () => { cleanup(); if (settled) return; settled = true; if (!size) reject(voiceError(400, 'Запись пустая. Запишите голос ещё раз.')); else resolve(Buffer.concat(chunks)); };
    const error = () => { fail(voiceError(400, 'Не удалось получить запись.')); cleanup(); };
    const aborted = () => { fail(voiceError(408, 'Загрузка записи отменена.')); cleanup(); };
    request.on('data', data); request.once('end', end); request.once('error', error); request.once('aborted', aborted);
  });
}

function localOrigin(request) {
  try {
    const expected = new URL(`http://${request.headers.host}`), port = request.socket.localPort;
    if (!['127.0.0.1', 'localhost'].includes(expected.hostname) || Number(expected.port || 80) !== port) return false;
    return !request.headers.origin || new URL(request.headers.origin).origin === expected.origin;
  } catch { return false; }
}

export function createVoiceApi({ recognize, availability, tempDirectory = tmpdir(), timeoutMs = 120000 } = {}) {
  let busy = false, probe = null, checkedAt = 0;
  const check = availability || (() => {
    if (!probe || Date.now() - checkedAt > 15000) {
      checkedAt = Date.now();
      probe = runWorker(['--check'], { timeoutMs: 10000 }).then(value => value.available === true).catch(() => false);
    }
    return probe;
  });
  const transcribe = recognize || ((audioPath, options) => runWorker(['--audio', audioPath], options));
  const tempRoot = path.resolve(tempDirectory);
  return async function handleVoice(request, response, pathname) {
    if (!pathname.startsWith('/api/voice/')) return false;
    if (pathname === '/api/voice/status' && request.method === 'GET') {
      let available = false;
      try { available = await check() === true; } catch { /* Local dependencies can be absent. */ }
      json(response, 200, { available, local: true, model: 'small', maxSeconds: MAX_AUDIO_SECONDS });
      return true;
    }
    if (pathname !== '/api/voice/transcribe') { request.resume(); json(response, pathname === '/api/voice/status' ? 405 : 404, { error: 'Неизвестный запрос к локальному распознаванию.' }); return true; }
    if (request.method !== 'POST') { request.resume(); json(response, 405, { error: 'Для распознавания нужно отправить голосовую запись.' }); return true; }
    if (!localOrigin(request)) { request.resume(); json(response, 403, { error: 'Голосовая запись принимается только с этой локальной страницы.' }); return true; }
    const type = String(request.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    if (!Object.hasOwn(audioTypes, type)) { request.resume(); json(response, 415, { error: 'Поддерживаются записи WebM, Ogg, WAV и MP4.' }); return true; }
    if (Number(request.headers['content-length'] || 0) > MAX_AUDIO_BYTES) { request.resume(); json(response, 413, { error: 'Размер записи должен быть не больше 8 МБ.' }); return true; }
    if (busy) { request.resume(); json(response, 429, { error: 'Предыдущая запись ещё распознаётся. Подождите её результата.' }); return true; }
    busy = true;
    let directory = null, status = 200, result;
    const controller = new AbortController(), closed = () => { if (!response.writableEnded) controller.abort(); };
    response.once('close', closed);
    try {
      const bytes = await readAudio(request);
      directory = await mkdtemp(path.join(tempRoot, 'lichnoe-delo-voice-'));
      const audioPath = path.join(directory, `audio${audioTypes[type]}`);
      await writeFile(audioPath, bytes, { mode: 0o600 });
      const recognized = await transcribe(audioPath, { timeoutMs, signal: controller.signal });
      if (typeof recognized?.text !== 'string' || !recognized.text.trim()) throw voiceError(422, 'Речь не распознана. Попробуйте записать ещё раз ближе к микрофону.');
      if (!Number.isFinite(recognized.seconds) || recognized.seconds <= 0) throw voiceError(500, 'Не удалось определить длительность записи.');
      if (recognized.seconds > MAX_AUDIO_SECONDS) throw voiceError(413, 'Запишите не больше 90 секунд за один раз.');
      result = { text: recognized.text.trim(), seconds: recognized.seconds };
    } catch (error) {
      status = Number.isInteger(error?.status) ? error.status : 500;
      result = { error: error?.status ? error.message : 'Не удалось распознать запись локально. Попробуйте ещё раз.' };
    } finally {
      response.off('close', closed);
      if (directory) {
        try {
          if (path.dirname(path.resolve(directory)) !== tempRoot) throw new Error('Unexpected temporary path');
          await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
        } catch { status = 500; result = { error: 'Не удалось удалить временную запись. Повторите попытку позже.' }; }
      }
      busy = false;
    }
    json(response, status, result);
    return true;
  };
}
