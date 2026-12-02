import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceCapture } from '../dist/voice-capture.mjs';

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function fakeStream() {
  const tracks = [0, 1].map(() => ({ stopped: 0, stop() { this.stopped++; } }));
  return { tracks, getTracks() { return tracks; } };
}

function harness(t, options = {}) {
  const stream = fakeStream(), states = [], results = [], errors = [], recorders = [], calls = [];
  const stopped = deferred(), finished = deferred();
  let mediaCalls = 0;
  const capture = createVoiceCapture({
    maxMilliseconds: options.maxMilliseconds ?? 90000,
    getUserMedia: constraints => {
      mediaCalls++;
      assert.deepEqual(constraints, { audio: true });
      return options.getUserMedia ? options.getUserMedia(constraints) : Promise.resolve(stream);
    },
    makeRecorder: incoming => {
      if (options.makeRecorder) return options.makeRecorder(incoming);
      const recorder = {
        state: 'inactive', mimeType: 'audio/webm', starts: 0, stops: 0,
        start() { this.starts++; if (options.startError) throw options.startError; this.state = 'recording'; },
        stop() {
          this.stops++;
          if (options.stopError) throw options.stopError;
          this.state = 'inactive';
          stopped.resolve();
          if (options.autoStop) queueMicrotask(() => void this.emitStop(new Blob(['recorded audio'])));
        },
        emitData(data) { this.ondataavailable?.({ data }); },
        emitStop(lastChunk) { if (lastChunk !== undefined) this.emitData(lastChunk); this.state = 'inactive'; return this.onstop?.(); },
        emitError(error) { this.onerror?.({ error }); },
      };
      recorders.push(recorder);
      return recorder;
    },
    transcribe: (blob, signal) => {
      calls.push({ blob, signal });
      return options.transcribe ? options.transcribe(blob, signal) : Promise.resolve({ text: '  Сохранил результат работы.  ' });
    },
    onState: value => states.push(value),
    onResult: value => { results.push(value); finished.resolve(value); },
    onError: error => { errors.push(error); finished.resolve(); },
  });
  t.after(() => capture.cancel());
  return { capture, stream, states, results, errors, recorders, calls, stopped, finished, get mediaCalls() { return mediaCalls; } };
}

function released(stream) {
  assert.deepEqual(stream.tracks.map(track => track.stopped), [1, 1]);
}

test('asynchronous recorder stop retains final audio, transcribes once and releases tracks', async t => {
  const h = harness(t);
  assert.equal(await h.capture.start(), true);
  assert.equal(h.capture.state, 'recording');
  const recorder = h.recorders[0];
  recorder.emitData(new Blob(['first chunk;']));
  h.capture.stop();
  assert.equal(h.capture.state, 'transcribing');
  released(h.stream);
  assert.equal(h.calls.length, 0, 'ASR waits for the asynchronous final data and stop events');
  await recorder.emitStop(new Blob(['final chunk']));
  assert.equal(await h.calls[0].blob.text(), 'first chunk;final chunk');
  assert.equal(h.calls[0].blob.type, 'audio/webm');
  assert.equal(h.calls[0].signal.aborted, false);
  assert.deepEqual(h.results, ['Сохранил результат работы.']);
  assert.deepEqual(h.errors, []);
  assert.equal(h.capture.state, 'idle');
  released(h.stream);
});

test('permission denial returns to idle without a recorder or ASR request', async t => {
  const denied = Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' });
  const h = harness(t, { getUserMedia: () => Promise.reject(denied) });
  assert.equal(await h.capture.start(), false);
  assert.equal(h.capture.state, 'idle');
  assert.deepEqual(h.states, ['requesting', 'idle']);
  assert.deepEqual(h.errors, [denied]);
  assert.deepEqual(h.recorders, []);
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.results, []);
});

test('cancel during pending permission closes a late stream and ignores late permission errors', async t => {
  for (const resolvePermission of [true, false]) {
    const permission = deferred();
    const h = harness(t, { getUserMedia: () => permission.promise });
    const started = h.capture.start();
    assert.equal(h.capture.state, 'requesting');
    h.capture.cancel();
    assert.equal(h.capture.state, 'idle');
    if (resolvePermission) permission.resolve(h.stream);
    else permission.reject(new Error('Late permission rejection'));
    assert.equal(await started, false);
    if (resolvePermission) released(h.stream);
    assert.deepEqual(h.recorders, []);
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.results, []);
    assert.deepEqual(h.errors, []);
  }
});

test('cancel while recording stops capture and discards later audio without transcribing', async t => {
  const h = harness(t);
  await h.capture.start();
  const recorder = h.recorders[0];
  recorder.emitData(new Blob(['private cancelled audio']));
  h.capture.cancel();
  assert.equal(recorder.stops, 1);
  assert.equal(h.capture.state, 'idle');
  released(h.stream);
  await recorder.emitStop(new Blob(['late chunk']));
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.results, []);
  assert.deepEqual(h.errors, []);
});

test('cancel aborts pending ASR and ignores a late result', async t => {
  const transcript = deferred();
  const h = harness(t, { transcribe: () => transcript.promise });
  await h.capture.start();
  h.capture.stop();
  const processing = h.recorders[0].emitStop(new Blob(['audio']));
  assert.equal(h.calls.length, 1);
  h.capture.cancel();
  assert.equal(h.calls[0].signal.aborted, true);
  transcript.resolve({ text: 'Late transcript must not reach the form' });
  await processing;
  assert.deepEqual(h.results, []);
  assert.deepEqual(h.errors, []);
  assert.equal(h.capture.state, 'idle');
  released(h.stream);
});

test('a cancelled old ASR failure cannot reset or stop a new recording', async t => {
  const transcript = deferred(), streams = [fakeStream(), fakeStream()];
  let mediaIndex = 0;
  const h = harness(t, { getUserMedia: () => Promise.resolve(streams[mediaIndex++]), transcribe: () => transcript.promise });
  await h.capture.start();
  h.capture.stop();
  const oldProcessing = h.recorders[0].emitStop(new Blob(['old audio']));
  h.capture.cancel();
  assert.equal(await h.capture.start(), true);
  transcript.reject(Object.assign(new Error('Aborted old ASR'), { name: 'AbortError' }));
  await oldProcessing;
  assert.equal(h.capture.state, 'recording');
  assert.deepEqual(streams[1].tracks.map(track => track.stopped), [0, 0]);
  assert.deepEqual(h.errors, []);
  assert.deepEqual(h.results, []);
  h.capture.cancel();
  streams.forEach(released);
});

test('maximum recording duration automatically stops and processes the recorded audio', { timeout: 1000 }, async t => {
  const h = harness(t, { maxMilliseconds: 10, autoStop: true });
  await h.capture.start();
  await h.stopped.promise;
  await h.finished.promise;
  assert.equal(h.recorders[0].stops, 1);
  assert.equal(h.calls.length, 1);
  assert.equal(h.capture.state, 'idle');
  assert.deepEqual(h.results, ['Сохранил результат работы.']);
  released(h.stream);
});

test('empty and oversized recordings are rejected before ASR and release the stream', async t => {
  for (const blob of [new Blob([]), new Blob([new Uint8Array(8 * 1024 * 1024 + 1)])]) {
    const h = harness(t);
    await h.capture.start();
    h.capture.stop();
    await h.recorders[0].emitStop(blob);
    assert.equal(h.capture.state, 'idle');
    assert.equal(h.errors.length, 1);
    assert.match(h.errors[0].message, /пустая|слишком большая/u);
    assert.deepEqual(h.calls, []);
    assert.deepEqual(h.results, []);
    released(h.stream);
  }
});

test('recording errors release tracks and discard subsequent recorder events', async t => {
  const error = new Error('Recording failed');
  const h = harness(t);
  await h.capture.start();
  h.recorders[0].emitError(error);
  assert.equal(h.capture.state, 'idle');
  released(h.stream);
  await h.recorders[0].emitStop(new Blob(['late error audio']));
  assert.deepEqual(h.errors, [error]);
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.results, []);
});

test('recorder construction, start and stop errors release acquired tracks', async t => {
  const errors = [new Error('No supported recorder'), new Error('Start failed'), new Error('Stop failed')];
  const variants = [{ makeRecorder: () => { throw errors[0]; } }, { startError: errors[1] }, { stopError: errors[2] }];
  for (const [index, options] of variants.entries()) {
    const h = harness(t, options);
    const started = await h.capture.start();
    if (index === 2) { assert.equal(started, true); h.capture.stop(); }
    else assert.equal(started, false);
    assert.equal(h.capture.state, 'idle');
    assert.deepEqual(h.errors, [errors[index]]);
    assert.deepEqual(h.calls, []);
    released(h.stream);
  }
});

test('ASR rejection or an empty transcript returns to idle with an editable-input error', async t => {
  for (const outcome of [new Error('Local ASR unavailable'), { text: '  ' }, {}, null]) {
    const h = harness(t, { transcribe: () => outcome instanceof Error ? Promise.reject(outcome) : Promise.resolve(outcome) });
    await h.capture.start();
    h.capture.stop();
    await h.recorders[0].emitStop(new Blob(['audio']));
    assert.equal(h.capture.state, 'idle');
    assert.equal(h.errors.length, 1);
    assert.deepEqual(h.results, []);
    released(h.stream);
  }
});

test('busy capture rejects overlapping starts and repeated stops do not duplicate work', async t => {
  const transcript = deferred();
  const h = harness(t, { transcribe: () => transcript.promise });
  assert.equal(await h.capture.start(), true);
  assert.equal(await h.capture.start(), false);
  h.capture.stop();
  h.capture.stop();
  const processing = h.recorders[0].emitStop(new Blob(['audio']));
  assert.equal(await h.capture.start(), false);
  assert.equal(h.mediaCalls, 1);
  assert.equal(h.recorders[0].stops, 1);
  assert.equal(h.calls.length, 1);
  transcript.resolve({ text: 'One result' });
  await processing;
  assert.deepEqual(h.results, ['One result']);
  released(h.stream);
});
