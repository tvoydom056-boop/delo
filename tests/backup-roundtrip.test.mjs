import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, validState, exportBackup, parseBackup, importProgress, loadProgress, STORAGE_KEY, BACKUP_KEY } from '../dist/state.mjs';

const now = '2026-11-29T08:00:00.000Z';

function largeHistory() {
  const result = transition(initialState(now), {
    type: 'save-journal', id: 'history-0', day: '2026-11-29', completionKey: null, routeId: null,
    note: 'я'.repeat(3000), url: '', actualMinutes: null, durationSource: null,
    help: 'unknown', difficulty: 'unknown', obstacle: '', nextStep: '', ifThen: '',
  }, now);
  assert.equal(result.ok, true, result.message);
  const state = { ...result.state, journal: Array.from({ length: 200 }, (_, index) => ({ ...result.state.journal[0], id: `history-${index}` })) };
  assert.equal(validState(state), true);
  return state;
}

function memoryStorage(entries = []) {
  const memory = new Map(entries), writes = [];
  return {
    memory, writes,
    getItem: key => memory.get(key) ?? null,
    setItem(key, value) { writes.push([key, value]); memory.set(key, value); },
  };
}

test('a valid Unicode history larger than 1 MiB survives its own backup round trip', () => {
  const state = largeHistory(), backup = exportBackup(state, now);
  assert.ok(Buffer.byteLength(backup, 'utf8') > 1024 * 1024);
  const restored = parseBackup(backup);
  assert.equal(restored.ok, true, restored.message);
  assert.deepEqual(restored.state, state);
});

test('a large backup imports and reloads every record while preserving the previous raw state', () => {
  const current = initialState(now), previousRaw = JSON.stringify(current, null, 3);
  const storage = memoryStorage([[STORAGE_KEY, previousRaw]]), replacement = largeHistory();
  const imported = importProgress(storage, current, exportBackup(replacement, now));
  assert.equal(imported.ok, true, imported.message);
  assert.deepEqual(imported.state, replacement);
  assert.equal(storage.memory.get(BACKUP_KEY), previousRaw);
  assert.deepEqual(storage.writes.map(([key]) => key), [BACKUP_KEY, STORAGE_KEY]);
  const reloaded = loadProgress(storage, now);
  assert.equal(reloaded.persistent, true, reloaded.error);
  assert.deepEqual(reloaded.state, replacement);
});

test('a large schema-invalid backup cannot write either the active state or its previous backup', () => {
  const current = initialState(now), previousRaw = JSON.stringify(current), oldBackup = 'preserved earlier backup';
  const storage = memoryStorage([[STORAGE_KEY, previousRaw], [BACKUP_KEY, oldBackup]]);
  const invalid = largeHistory();
  invalid.journal[0].note = 'я'.repeat(3001);
  const backup = exportBackup(invalid, now);
  assert.ok(Buffer.byteLength(backup, 'utf8') > 1024 * 1024);
  assert.equal(parseBackup(backup).ok, false);
  const imported = importProgress(storage, current, backup);
  assert.equal(imported.ok, false);
  assert.equal(imported.state, current);
  assert.deepEqual(storage.writes, []);
  assert.equal(storage.memory.get(STORAGE_KEY), previousRaw);
  assert.equal(storage.memory.get(BACKUP_KEY), oldBackup);
});

test('quota failure on the active-state write keeps the old state and the successfully saved backup', () => {
  const current = initialState(now), previousRaw = JSON.stringify(current, null, 3);
  const storage = memoryStorage([[STORAGE_KEY, previousRaw]]), write = storage.setItem.bind(storage), attemptedKeys = [];
  storage.setItem = (key, value) => {
    attemptedKeys.push(key);
    if (key === STORAGE_KEY) throw new DOMException('Storage quota exceeded', 'QuotaExceededError');
    write(key, value);
  };
  const imported = importProgress(storage, current, exportBackup(largeHistory(), now));
  assert.equal(imported.ok, false);
  assert.equal(imported.state, current);
  assert.deepEqual(attemptedKeys, [BACKUP_KEY, STORAGE_KEY]);
  assert.equal(storage.memory.get(STORAGE_KEY), previousRaw);
  assert.equal(storage.memory.get(BACKUP_KEY), previousRaw);
  assert.deepEqual(loadProgress(storage, now).state, current);
});
