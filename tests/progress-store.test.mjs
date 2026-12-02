import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgressStore, PROGRESS_DATABASE, PROGRESS_RECORD, PROGRESS_STORE } from '../dist/progress-store.mjs';

function transactionalIndexedDB() {
  const databases = new Map(), faults = { failOpen: false, failRead: false, abortPut: false };
  const factory = {
    faults,
    corrupt(key, value, name = PROGRESS_DATABASE) { databases.get(name).records.set(key, structuredClone(value)); },
    open(name) {
      const request = {};
      queueMicrotask(() => {
        if (faults.failOpen) { request.error = new DOMException('Synthetic open error', 'UnknownError'); request.onerror?.({ target: request }); return; }
        const fresh = !databases.has(name);
        if (fresh) databases.set(name, { records: new Map(), hasStore: false, tail: Promise.resolve() });
        const data = databases.get(name);
        let closed = false;
        request.result = {
          objectStoreNames: { contains: store => data.hasStore && store === PROGRESS_STORE },
          createObjectStore(store) { assert.equal(store, PROGRESS_STORE); data.hasStore = true; },
          close() { closed = true; },
          transaction(store, mode) {
            assert.equal(closed, false); assert.equal(store, PROGRESS_STORE); assert.equal(data.hasStore, true);
            const waiting = data.tail, operations = [];
            let finish, active = false, ended = false, working, scheduled = false;
            data.tail = new Promise(resolve => { finish = resolve; });
            const transaction = {
              error: null,
              abort(error = new DOMException('Synthetic transaction abort', 'AbortError')) {
                if (ended) return;
                ended = true; transaction.error = error;
                queueMicrotask(() => { transaction.onabort?.({ target: transaction }); finish(); });
              },
              objectStore(requested) {
                assert.equal(requested, PROGRESS_STORE);
                return { get: key => enqueue('get', key), put: (value, key) => enqueue('put', key, value), add: (value, key) => enqueue('add', key, value) };
              },
            };
            function enqueue(kind, key, value) {
              const operation = { kind, key, value, request: {} };
              operations.push(operation); drain(); return operation.request;
            }
            function drain() {
              if (!active || ended || scheduled) return;
              scheduled = true;
              queueMicrotask(() => {
                scheduled = false;
                if (ended) return;
                const operation = operations.shift();
                if (!operation) {
                  ended = true;
                  if (mode === 'readwrite') data.records = working;
                  transaction.oncomplete?.({ target: transaction }); finish(); return;
                }
                const { kind, key, value, request } = operation;
                if (kind === 'get' && faults.failRead) {
                  request.error = new DOMException('Synthetic read failure', 'UnknownError');
                  transaction.onerror?.({ target: request }); transaction.abort(request.error); return;
                }
                if (kind === 'get') request.result = structuredClone(working.get(key));
                else {
                  assert.equal(mode, 'readwrite');
                  if (kind === 'add' && working.has(key)) {
                    request.error = new DOMException('Duplicate record', 'ConstraintError');
                    transaction.onerror?.({ target: request }); transaction.abort(request.error); return;
                  }
                  working.set(key, structuredClone(value)); request.result = key;
                }
                request.onsuccess?.({ target: request });
                if (kind === 'put' && faults.abortPut) { faults.abortPut = false; transaction.abort(); return; }
                drain();
              });
            }
            waiting.then(() => { if (ended) return; active = true; working = new Map([...data.records].map(([key, value]) => [key, structuredClone(value)])); drain(); });
            return transaction;
          },
        };
        if (fresh) request.onupgradeneeded?.({ target: request });
        request.onsuccess?.({ target: request });
      });
      return request;
    },
  };
  return factory;
}

function fixture(t, { raw = '  {"xp":120,"awards":[]}\n', indexedDB = transactionalIndexedDB() } = {}) {
  const values = new Map(raw === null ? [] : [['profile', raw], ['previous', 'older backup']]), changes = [], failedKeys = new Set();
  const storage = {
    getItem: key => values.get(key) ?? null,
    setItem(key, value) { if (failedKeys.has(key)) throw new DOMException('Synthetic storage quota', 'QuotaExceededError'); values.set(key, String(value)); changes.push({ key, value }); },
    removeItem(key) { values.delete(key); changes.push({ key, removed: true }); },
  };
  const validate = text => { try { const value = JSON.parse(text); return Number.isSafeInteger(value.xp) && value.xp >= 0 && Array.isArray(value.awards); } catch { return false; } };
  const create = extra => { const store = createProgressStore({ indexedDB, storage, storageKey: 'profile', backupKey: 'previous', validate, ...extra }); t.after(() => store.close()); return store; };
  const store = create();
  return { indexedDB, store, create, storage, values, changes, failedKeys, seed: JSON.stringify({ xp: 120, awards: [] }), legacy: raw };
}

test('initialize stores exact legacy bytes and the upgraded 120 XP snapshot in one transaction without mirroring', async t => {
  const f = fixture(t);
  assert.deepEqual(await f.store.initialize(f.seed, { legacyRaw: f.legacy }), { raw: f.seed, revision: 0 });
  assert.equal(await f.store.readLegacy(), f.legacy);
  assert.equal(f.storage.getItem('profile'), f.legacy);
  assert.deepEqual(f.changes, []);
  assert.equal(JSON.parse((await f.store.read()).raw).xp, 120);
});

test('existing IDB wins over a corrupt mirror and repeated initialization cannot replace the migration backup', async t => {
  const f = fixture(t); await f.store.initialize(f.seed, { legacyRaw: f.legacy });
  f.values.set('profile', 'corrupt mirror');
  const other = f.create();
  assert.deepEqual(await other.initialize(null, { legacyRaw: 'different legacy' }), { raw: f.seed, revision: 0 });
  assert.equal(await other.readLegacy(), f.legacy);
  assert.equal(f.storage.getItem('profile'), 'corrupt mirror');
  assert.deepEqual(f.changes, []);
});

test('a null seed preserves corrupt legacy bytes without manufacturing a fresh profile', async t => {
  const f = fixture(t, { raw: 'damaged original profile' });
  assert.deepEqual(await f.store.initialize(null, { legacyRaw: f.legacy }), { raw: null, revision: -1 });
  assert.equal(await f.store.readLegacy(), f.legacy);
  assert.equal(f.storage.getItem('profile'), f.legacy); assert.deepEqual(f.changes, []);
});

test('an invalid initial seed aborts both the seed and immutable migration record', async t => {
  const f = fixture(t);
  await assert.rejects(f.store.initialize('invalid seed', { legacyRaw: f.legacy }), /проверку/);
  assert.deepEqual(await f.store.read(), { raw: null, revision: -1 });
  assert.equal(await f.store.readLegacy(), null);
  assert.equal(f.storage.getItem('profile'), f.legacy); assert.deepEqual(f.changes, []);
});

test('write before initialization fails closed before calling the mutation or touching LocalStorage', async t => {
  const f = fixture(t); let mutations = 0;
  await assert.rejects(f.store.write(() => { mutations++; return { raw: f.seed }; }), /инициализируй/);
  assert.equal(mutations, 0); assert.deepEqual(f.changes, []);
  assert.deepEqual(await f.store.read(), { raw: null, revision: -1 });
});

test('award receipt and XP commit together and a repeated receipt is a no-op without a new revision', async t => {
  const f = fixture(t); await f.store.initialize(f.seed, { legacyRaw: f.legacy });
  const award = raw => { const state = JSON.parse(raw); return state.awards.includes('result-a') ? { result: { awarded: false } } : { raw: JSON.stringify({ xp: state.xp + 20, awards: [...state.awards, 'result-a'] }), result: { awarded: true } }; };
  const first = await f.store.write(award), second = await f.store.write(award);
  assert.equal(first.result.awarded, true); assert.equal(second.result.awarded, false); assert.equal(second.changed, false);
  assert.deepEqual(second.snapshot, first.snapshot);
  assert.deepEqual(JSON.parse(first.snapshot.raw), { xp: 140, awards: ['result-a'] });
  assert.equal(await f.store.readLegacy(), f.legacy);
});

test('two independent connections serialize concurrent read-modify-write operations', async t => {
  const f = fixture(t); await f.store.initialize(f.seed, { legacyRaw: f.legacy });
  const other = f.create(); await other.initialize(null, { legacyRaw: null });
  await Promise.all(Array.from({ length: 100 }, (_, index) => (index % 2 ? other : f.store).write(raw => {
    const state = JSON.parse(raw); return { raw: JSON.stringify({ ...state, xp: state.xp + 1 }) };
  })));
  assert.deepEqual(await f.store.read(), { raw: JSON.stringify({ xp: 220, awards: [] }), revision: 100 });
  assert.deepEqual(await other.read(), await f.store.read());
  assert.equal(f.storage.getItem('profile'), (await f.store.read()).raw);
});

test('mirror quota aborts XP and receipt changes and restores an already-written previous backup', async t => {
  const f = fixture(t); await f.store.initialize(f.seed, { legacyRaw: f.legacy }); f.failedKeys.add('profile');
  await assert.rejects(f.store.write(() => ({ raw: '{"xp":140,"awards":["result-a"]}' }), { backup: true }), /quota/);
  assert.deepEqual(await f.store.read(), { raw: f.seed, revision: 0 });
  assert.equal(f.storage.getItem('previous'), 'older backup'); assert.equal(f.storage.getItem('profile'), f.legacy);
  f.failedKeys.clear();
  assert.equal((await f.store.write(() => ({ raw: '{"xp":140,"awards":["result-a"]}' }))).snapshot.revision, 1);
});

test('a late IndexedDB abort rolls the mirror and backup back to their exact previous bytes', async t => {
  const f = fixture(t); await f.store.initialize(f.seed, { legacyRaw: f.legacy }); f.indexedDB.faults.abortPut = true;
  await assert.rejects(f.store.write(() => ({ raw: '{"xp":140,"awards":["result-a"]}' }), { backup: true }), /abort/);
  assert.deepEqual(await f.store.read(), { raw: f.seed, revision: 0 });
  assert.equal(f.storage.getItem('profile'), f.legacy); assert.equal(f.storage.getItem('previous'), 'older backup');
  assert.equal(await f.store.readLegacy(), f.legacy);
});

test('async mutation callbacks are rejected instead of being silently treated as no-ops', async t => {
  const f = fixture(t); await f.store.initialize(f.seed);
  await assert.rejects(f.store.write(async () => ({ raw: '{"xp":140,"awards":[]}' })), /синхронно/);
  assert.deepEqual(await f.store.read(), { raw: f.seed, revision: 0 }); assert.deepEqual(f.changes, []);
});

test('minimum revision remains monotonic and invalid revision input aborts before a mirror write', async t => {
  const f = fixture(t); await f.store.initialize(f.seed);
  assert.equal((await f.store.write(() => ({ raw: f.seed }), { minimumRevision: 50 })).snapshot.revision, 51);
  const changes = f.changes.length;
  await assert.rejects(f.store.write(() => ({ raw: f.seed }), { minimumRevision: 1.5 }), /Номер/);
  assert.equal((await f.store.read()).revision, 51); assert.equal(f.changes.length, changes);
});

test('immutable legacy can be exported even when the authoritative current record is corrupt', async t => {
  const f = fixture(t); await f.store.initialize(f.seed, { legacyRaw: f.legacy });
  f.indexedDB.corrupt(PROGRESS_RECORD, { raw: 'corrupt current', revision: 'invalid' });
  await assert.rejects(f.store.read(), /IndexedDB/);
  assert.equal(await f.store.readLegacy(), f.legacy);
  await assert.rejects(f.store.write(() => ({ raw: f.seed })), /IndexedDB/);
  assert.deepEqual(f.changes, []);
  const recovered = await f.store.write(() => ({ raw: f.seed }), { recover: true, backup: true, minimumRevision: 10 });
  assert.equal(recovered.snapshot.revision, 11); assert.equal(f.storage.getItem('previous'), 'corrupt current');
  assert.equal(await f.store.readLegacy(), f.legacy);
});

test('unavailable or failed IndexedDB never falls back to writing LocalStorage', async t => {
  const missing = fixture(t, { indexedDB: undefined });
  const unavailable = createProgressStore({ indexedDB: null, storage: missing.storage, storageKey: 'profile', backupKey: 'previous' });
  await assert.rejects(unavailable.initialize(missing.seed), /недоступна/);
  await assert.rejects(unavailable.write(() => ({ raw: missing.seed })), /недоступна/);
  assert.deepEqual(missing.changes, []);
  const failing = fixture(t); failing.indexedDB.faults.failOpen = true;
  await assert.rejects(failing.store.initialize(failing.seed), /open error/);
  assert.deepEqual(failing.changes, []);
});

test('read errors preserve the last committed state and never trigger a LocalStorage-based mutation', async t => {
  const f = fixture(t); await f.store.initialize(f.seed); f.indexedDB.faults.failRead = true;
  await assert.rejects(f.store.read(), /read failure/);
  await assert.rejects(f.store.write(() => ({ raw: '{"xp":140,"awards":[]}' })), /read failure/);
  assert.deepEqual(f.changes, []); f.indexedDB.faults.failRead = false;
  assert.deepEqual(await f.store.read(), { raw: f.seed, revision: 0 });
  assert.equal(await f.store.readLegacy(), f.seed);
});
