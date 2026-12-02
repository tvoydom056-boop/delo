import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ActivityStore } from '../activity/store.mjs';
import { dayBounds, elapsedSeconds, localDay, shiftDay, validDay } from '../activity/dates.mjs';

function fixture(t) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'rpg-activity-store-'));
  const store = new ActivityStore(directory);
  t.after(() => { store.close(); assert.equal(path.dirname(directory), os.tmpdir()); rmSync(directory, { recursive: true, force: true }); });
  return store;
}

const day = '2026-11-29';
const history = { events: [{ id: 'p1', kind: 'prompt', threadId: 't1', turnId: 'u1', itemId: 'i1', at: '2026-11-29T08:00:00Z', text: 'Проверь дневник' }], threads: [{ id: 't1', projectId: 'p', title: 'Диалог' }], turns: [{ id: 'u1', threadId: 't1', startedAt: '2026-11-29T08:00:00Z', completedAt: null }], coverage: { complete: true, issues: [] }, checkpoint: { cursor: 1 } };

test('activity: repeat and update preserve one canonical event and latest checkpoint', t => {
  const store = fixture(t);
  store.applyHistory(day, history);
  store.applyHistory(day, history);
  assert.equal(store.day(day).events.length, 1);
  store.applyHistory(day, { ...history, events: [{ ...history.events[0], text: 'Уточнённый запрос' }], checkpoint: { cursor: 2 } });
  assert.equal(store.day(day).events[0].text, 'Уточнённый запрос');
  assert.deepEqual(store.checkpoint(day), { cursor: 2 });
  assert.equal(store.day(day).threads.length, 1);
});

test('activity: failed batch rolls events and source cursor back together', t => {
  const store = fixture(t);
  store.applyHistory(day, history);
  assert.throws(() => store.applyHistory(day, { ...history, events: [{ ...history.events[0], id: 'new' }, { id: null }], checkpoint: { cursor: 3 } }));
  assert.equal(store.day(day).events.length, 1);
  assert.deepEqual(store.checkpoint(day), { cursor: 1 });
});

test('activity: report revision replaces one day and survives database reopening', t => {
  const store = fixture(t);
  store.saveReport(day, 'hash1', { revision: 1 });
  store.saveReport(day, 'hash2', { revision: 2 });
  assert.deepEqual(store.report(day), { fingerprint: 'hash2', report: { revision: 2 } });
  assert.equal(store.report('2026-11-28'), null);
  const other = new ActivityStore(path.dirname(store.db.location()));
  try { assert.equal(other.report(day).report.revision, 2); } finally { other.close(); }
});

test('activity: Baku date boundaries are independent of host timezone', () => {
  assert.equal(localDay('2026-11-28T20:01:00Z'), day);
  assert.deepEqual(dayBounds(day), { start: Date.parse('2026-11-28T20:00:00Z'), end: Date.parse('2026-11-29T20:00:00Z') });
  assert.equal(shiftDay('2026-12-01', -1), '2026-11-30');
  assert.equal(validDay('2026-02-30'), false);
});

test('activity: parallel agent turns count union, with clipping and incomplete turns', () => {
  const turns = [
    { startedAt: '2026-11-29T08:00:00Z', completedAt: '2026-11-29T08:10:00Z' },
    { startedAt: '2026-11-29T08:05:00Z', completedAt: '2026-11-29T08:15:00Z' },
    { startedAt: '2026-11-29T19:59:00Z', completedAt: null, status: 'inProgress' },
    { startedAt: '2026-11-29T10:00:00Z', completedAt: null, status: 'interrupted' },
    { startedAt: null, completedAt: null },
  ];
  assert.equal(elapsedSeconds(turns, day, 'Asia/Baku', '2026-11-29T20:02:00Z'), 960);
  assert.equal(elapsedSeconds([], day, 'Asia/Baku', '2026-11-29T20:02:00Z'), null);
  assert.equal(elapsedSeconds([{ startedAt: '2026-11-29T08:00:00Z', completedAt: '2026-11-29T09:00:00Z' }], day, 'Asia/Baku', '2026-11-29T08:30:00Z'), 1800);
});
