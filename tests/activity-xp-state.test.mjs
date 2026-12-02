import test from 'node:test';
import assert from 'node:assert/strict';
import { withLegacyPractices } from './helpers/legacy-practices.mjs';
import { initialState, upgradeState, validState, transition, earnedXp, skillXp, developmentPoints, exportBackup, parseBackup, loadProgress, STORAGE_KEY } from '../dist/state.mjs';

const now = new Date('2026-11-29T13:00:00Z');
const work = value => `codex-work:${value.repeat(64)}`;
const result = (changes = {}) => ({ format: 'lichnoe-delo.activity-result', version: 1, sourceRevision: 1, sourceWorkId: work('a'), date: '2026-11-29', title: 'Готовый результат поручения', actor: 'agent', status: 'eligible', reason: 'verified_artifact', completedAt: '2026-11-29T12:00:00Z', evidenceIds: [`codex:${'b'.repeat(32)}`], aliases: [`event:${'c'.repeat(64)}`, `artifact-version:${'d'.repeat(64)}`], proof: { kind: 'local-artifact', artifactIds: [`artifact:${'e'.repeat(64)}`], observedAt: '2026-11-29T12:10:00Z' }, ...changes });
function originalProfile() {
  let state = withLegacyPractices(initialState(new Date('2026-11-20T10:00:00Z')));
  for (let day = 24; day <= 29; day++) {
    const saved = transition(state, { type: 'complete', taskId: 'project' }, new Date(`2026-11-${day}T10:00:00Z`));
    assert.equal(saved.ok, true); state = saved.state;
  }
  assert.equal(earnedXp(state), 120);
  return state;
}

test('legacy profile adds empty award fields without changing existing XP or completion snapshots', () => {
  const old = originalProfile(); delete old.activityAwards; delete old.activityProfileId;
  assert.equal(validState(old), true);
  const upgraded = upgradeState(old);
  assert.equal(validState(upgraded), true);
  assert.equal(earnedXp(upgraded), 120);
  assert.deepEqual(upgraded.completions, old.completions);
  assert.deepEqual(upgraded.activityAwards, []);
  assert.equal(upgradeState(old).activityProfileId, upgraded.activityProfileId);
});

test('a committed activity result adds general XP while manual practice, assessments and skill ratings stay unchanged', () => {
  const state = originalProfile();
  const saved = transition(state, { type: 'sync-activity-results', results: [result()] }, now);
  assert.equal(saved.ok, true); assert.equal(saved.addedXp, 10);
  assert.equal(earnedXp(saved.state), 130);
  assert.equal(skillXp(saved.state, 'attention'), 120);
  assert.equal(developmentPoints(saved.state), developmentPoints(state));
  for (const key of ['completions', 'journal', 'character', 'assessments', 'questionnaire', 'life', 'tasks', 'projects']) assert.deepEqual(saved.state[key], state[key], key);
  assert.equal(saved.state.activityAwards.length, 1);
  assert.equal(saved.state.revision, state.revision + 1);
});

test('replay, a new report title and the same artifact in another chat do not add experience', () => {
  const first = transition(originalProfile(), { type: 'sync-activity-results', results: [result()] }, now).state;
  const replay = transition(first, { type: 'sync-activity-results', results: [result()] }, now);
  assert.equal(replay.ok, true); assert.equal(replay.addedXp, 0);
  assert.equal(replay.state.revision, first.revision);
  const renamed = transition(replay.state, { type: 'sync-activity-results', results: [result({ title: 'Переформулированный итог' })] }, now);
  assert.equal(renamed.ok, true); assert.equal(earnedXp(renamed.state), 130);
  const retold = transition(renamed.state, { type: 'sync-activity-results', results: [result({ sourceWorkId: work('f'), aliases: [`event:${'f'.repeat(64)}`, `artifact-version:${'d'.repeat(64)}`] })] }, now);
  assert.equal(retold.ok, true); assert.equal(earnedXp(retold.state), 130); assert.equal(retold.addedXp, 0);
});

test('a manual completion link suppresses a second reward and undo cannot silently re-award it', () => {
  const first = transition(originalProfile(), { type: 'sync-activity-results', results: [result()] }, now).state;
  const linked = transition(first, { type: 'link-activity-result', sourceWorkId: work('a'), completionKey: '2026-11-29:project' }, now);
  assert.equal(linked.ok, true); assert.equal(earnedXp(linked.state), 120);
  const undone = transition(linked.state, { type: 'undo', taskId: 'project' }, now);
  assert.equal(undone.ok, true); assert.equal(earnedXp(undone.state), 100);
  const replay = transition(undone.state, { type: 'sync-activity-results', results: [result()] }, now);
  assert.equal(replay.ok, true); assert.equal(earnedXp(replay.state), 100);
});

test('ledger survives export/import and a withdrawn result updates its original receipt', () => {
  const first = transition(originalProfile(), { type: 'sync-activity-results', results: [result()] }, now).state;
  const restored = parseBackup(exportBackup(first, now));
  assert.equal(restored.ok, true); assert.deepEqual(restored.state, first); assert.equal(earnedXp(restored.state), 130);
  const revoked = transition(restored.state, { type: 'sync-activity-results', results: [result({ sourceRevision: 2, status: 'revoked', reason: 'source_correction', proof: null })] }, now);
  assert.equal(revoked.ok, true); assert.equal(earnedXp(revoked.state), 120);
  assert.equal(revoked.state.activityAwards.length, 1);
  const reactivated = transition(revoked.state, { type: 'sync-activity-results', results: [result({ sourceRevision: 3 })] }, now);
  assert.equal(reactivated.ok, true); assert.equal(earnedXp(reactivated.state), 130); assert.equal(reactivated.state.activityAwards.length, 1);
});

test('forged XP, mixed invalid results and receipts belonging to another profile reject atomically', () => {
  const state = originalProfile();
  const forged = transition(state, { type: 'sync-activity-results', results: [result(), result({ sourceWorkId: work('f'), xp: 1000 })] }, now);
  assert.equal(forged.ok, false); assert.strictEqual(forged.state, state); assert.equal(earnedXp(state), 120);
  const saved = transition(state, { type: 'sync-activity-results', results: [result()] }, now).state;
  const other = structuredClone(saved); other.activityProfileId = 'profile:other';
  assert.equal(validState(other), false); assert.equal(parseBackup(JSON.stringify(other)).ok, false);
});

test('invalid profile identity is refused even when an old backup has no award ledger', () => {
  const state = originalProfile(); delete state.activityAwards;
  state.activityProfileId = 'invalid with spaces';
  assert.equal(validState(state), false);
  assert.equal(parseBackup(JSON.stringify(state)).ok, false);
  const loaded = loadProgress({ getItem: key => key === STORAGE_KEY ? JSON.stringify(state) : null, setItem() { assert.fail('Invalid legacy data must not be overwritten'); } }, now);
  assert.equal(loaded.safeToSave, false);
  assert.equal(validState(loaded.state), true);
});

test('merging a recent pending retelling into an older canonical work keeps the profile cutoff', () => {
  const profile = initialState(new Date('2026-11-29T13:00:00Z'));
  const recent = result({ status: 'pending', proof: null, reason: 'missing_artifact', completedAt: '2026-11-29T14:00:00Z' });
  const first = transition(profile, { type: 'sync-activity-results', results: [recent] }, new Date('2026-11-29T15:00:00Z'));
  assert.equal(first.ok, true); assert.equal(earnedXp(first.state), 0);
  const older = result({ sourceWorkId: work('f'), sourceRevision: 2, completedAt: '2026-11-29T12:00:00Z' });
  const merged = transition(first.state, { type: 'sync-activity-results', results: [older] }, new Date('2026-11-29T15:00:00Z'));
  assert.equal(merged.ok, true); assert.equal(earnedXp(merged.state), 0);
});
