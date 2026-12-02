import test from 'node:test';
import assert from 'node:assert/strict';
import { validActivityResult, validActivityAwards, activityXp, applyActivityResults, linkActivityResult } from '../dist/activity-rewards.mjs';

const now = '2026-11-29T09:00:00.000Z', later = '2026-11-29T10:00:00.000Z', tomorrow = '2026-11-30T09:00:00.000Z';
const hash = (value, length = 64) => Number(value).toString(16).padStart(length, '0');
const work = value => `codex-work:${hash(value)}`;
const event = value => `codex:${hash(value, 32)}`;
const alias = value => `event:${hash(value)}`;
const artifact = value => `artifact:${hash(value)}`;
const completion = { day: '2026-11-29', taskId: 'manual-step', xp: 20, skillId: 'craft', completedAt: now };
const manualKey = `${completion.day}:${completion.taskId}`;
function result(value = 1, changes = {}) {
  return { format: 'lichnoe-delo.activity-result', version: 1, sourceWorkId: work(value), sourceRevision: 1, date: '2026-11-29', title: `Готовый результат ${value}`, actor: 'agent', status: 'eligible', reason: 'local-artifact', completedAt: now, evidenceIds: [event(value)], aliases: [alias(value), `artifact-version:${hash(value)}`], proof: { kind: 'local-artifact', artifactIds: [artifact(value)], observedAt: now }, ...changes };
}
function state(changes = {}) {
  return { version: 2, revision: 7, createdAt: '2026-11-01T09:00:00.000Z', activityProfileId: 'activity-profile:test-v2', completions: [], tasks: [], perks: ['existing-perk'], character: { ratings: Object.fromEntries(Array.from({ length: 24 }, (_, index) => [`skill-${index}`, { value: 2, source: 'self' }])) }, assessments: { untouched: true }, learning: { developmentPoints: 4 }, ...changes };
}
function apply(current, results, time = now, options) {
  const before = JSON.stringify(current), outcome = applyActivityResults(current, results, time, options);
  assert.equal(outcome.ok, true, outcome.message);
  assert.equal(JSON.stringify(current), before, 'The pure reducer must never mutate its input');
  assert.equal(validActivityAwards(outcome.state.activityAwards, outcome.state.activityProfileId), true);
  assert.equal(outcome.state.revision, current.revision, 'The transaction owner increments revision');
  return outcome;
}
function rejected(current, results, options) {
  const before = JSON.stringify(current), outcome = applyActivityResults(current, results, now, options);
  assert.equal(outcome.ok, false);
  assert.equal(outcome.state, current);
  assert.equal(JSON.stringify(current), before);
  return outcome;
}

test('strict result validation accepts bounded grounded results and rejects arbitrary XP or missing proof', () => {
  for (const actor of ['agent', 'user', 'joint', 'unknown']) assert.equal(validActivityResult(result(1, { actor })), true);
  assert.equal(validActivityResult(result(1, { status: 'pending', proof: null, completedAt: null, evidenceIds: [], aliases: [] })), true);
  const invalid = [
    null, [], { ...result(), xp: 100 }, { ...result(), skillId: 'logic' }, { ...result(), profileId: 'other' },
    result(1, { version: 2 }), result(1, { sourceWorkId: 'title-based-work' }), result(1, { date: '2026-02-30' }),
    result(1, { completedAt: null }), result(1, { completedAt: '2026-11-29' }), result(1, { title: ' ' }), result(1, { title: 'x'.repeat(241) }),
    result(1, { reason: 'x'.repeat(101) }), result(1, { actor: 'model' }), result(1, { status: 'completed' }),
    result(1, { evidenceIds: [] }), result(1, { evidenceIds: ['not-a-canonical-event'] }), result(1, { evidenceIds: [event(1), event(1)] }),
    result(1, { aliases: ['https://private.invalid/path'] }), result(1, { proof: null }),
    result(1, { proof: { kind: 'model-claim', artifactIds: [artifact(1)], observedAt: now } }),
    result(1, { proof: { ...result().proof, filename: 'private-path' } }),
    result(1, { proof: { ...result().proof, artifactIds: [] } }),
    result(1, { proof: { ...result().proof, artifactIds: Array.from({ length: 17 }, (_, index) => artifact(index)) } }),
    result(1, { aliases: Array.from({ length: 129 }, (_, index) => alias(index)) }),
    result(1, { evidenceIds: Array.from({ length: 129 }, (_, index) => event(index)) }),
  ];
  for (const value of invalid) assert.equal(validActivityResult(value), false);
});

test('one unique work batch earns 10 general XP and leaves all other profile data untouched', () => {
  const current = state(), outcome = apply(current, [result()]);
  assert.equal(outcome.addedXp, 10);
  assert.equal(outcome.xpDelta, 10);
  assert.equal(activityXp(outcome.state), 10);
  assert.equal(outcome.state.activityAwards.length, 1);
  for (const key of Object.keys(current)) assert.equal(outcome.state[key], current[key], `Other state field changed: ${key}`);
  assert.equal(outcome.state.activityAwards[0].policyVersion, 1);
  assert.equal(outcome.state.activityAwards[0].xp, 10);
  assert.equal(outcome.state.activityAwards[0].actor, 'agent');
});

test('repeated identical metadata is a reference-preserving no-op even at a later run time', () => {
  const first = apply(state(), [result()]).state;
  const repeated = apply(first, [result()], later);
  assert.equal(repeated.changed, false);
  assert.equal(repeated.state, first);
  assert.equal(repeated.addedXp, 0);
  assert.equal(repeated.xpDelta, 0);
  assert.equal(repeated.state.activityAwards[0].grantedAt, now);
});

test('rephrased titles, new report dates and proof updates never create a second source identity or move its day', () => {
  const first = apply(state(), [result()]).state;
  const updated = apply(first, [result(1, { sourceRevision: 2, title: 'Уточнённый результат', date: '2026-11-30', completedAt: tomorrow, evidenceIds: [event(2)], aliases: [alias(2)], proof: { ...result().proof, observedAt: later } })], later);
  assert.equal(updated.changed, true);
  assert.equal(updated.addedXp, 0);
  assert.equal(updated.xpDelta, 0);
  const receipt = updated.state.activityAwards[0];
  assert.equal(receipt.date, '2026-11-29');
  assert.equal(receipt.completedAt, now);
  assert.equal(receipt.grantedAt, now);
  assert.equal(receipt.title, 'Уточнённый результат');
  assert.equal(receipt.proof.observedAt, later);
  assert.deepEqual(receipt.evidenceIds, [event(1), event(2)]);
  assert.equal(receipt.sourceWorkId, work(1));
  assert.equal(activityXp(updated.state), 10);
});

test('equal titles do not guess semantic identity while distinct opaque aliases do identify a duplicate', () => {
  const separate = apply(state(), [result(1, { title: 'Одинаковый заголовок' }), result(2, { title: 'Одинаковый заголовок' })]);
  assert.equal(activityXp(separate.state), 20);
  const duplicate = apply(state(), [result(), result(2, { aliases: [alias(2), `artifact-version:${hash(1)}`] })]);
  assert.equal(duplicate.addedXp, 10);
  assert.equal(activityXp(duplicate.state), 10);
  assert.equal(duplicate.state.activityAwards.length, 2);
  assert.equal(duplicate.state.activityAwards[1].status, 'revoked');
  assert.equal(duplicate.state.activityAwards[1].mergedInto, work(1));
  const replayWithoutOldAliases = apply(duplicate.state, [result(2, { aliases: [alias(100)] })], later);
  assert.equal(replayWithoutOldAliases.addedXp, 0);
  assert.equal(activityXp(replayWithoutOldAliases.state), 10);
});

test('an alias bridge merges previously awarded families and keeps flattened tombstones for every source ID', () => {
  const first = apply(state(), [result(1), result(2)]).state;
  const bridge = apply(first, [result(3, { aliases: [alias(1), alias(2)] })], later);
  assert.equal(bridge.addedXp, 0);
  assert.equal(bridge.xpDelta, -10);
  assert.equal(activityXp(bridge.state), 10);
  assert.equal(bridge.state.activityAwards[0].sourceWorkId, work(1));
  assert.ok(bridge.state.activityAwards.slice(1).every(receipt => receipt.status === 'revoked' && receipt.mergedInto === work(1)));
  const fourth = apply(bridge.state, [result(4, { aliases: [alias(2)] })], tomorrow);
  assert.equal(activityXp(fourth.state), 10);
  assert.equal(fourth.addedXp, 0);
  assert.ok(fourth.state.activityAwards.slice(1).every(receipt => receipt.mergedInto === work(1)));
});

test('revocation and reactivation reuse the same receipt, original grant time and one 10 XP contribution', () => {
  const first = apply(state(), [result()]).state;
  const revoked = apply(first, [result(1, { sourceRevision: 2, status: 'revoked', reason: 'proof-revoked', proof: null })], later);
  assert.equal(revoked.addedXp, 0);
  assert.equal(revoked.xpDelta, -10);
  assert.equal(activityXp(revoked.state), 0);
  assert.equal(revoked.state.activityAwards.length, 1);
  const repeated = apply(revoked.state, [result(1, { sourceRevision: 2, status: 'revoked', reason: 'proof-revoked', proof: null })], tomorrow);
  assert.equal(repeated.changed, false);
  const restored = apply(revoked.state, [result(1, { sourceRevision: 3 })], tomorrow);
  assert.equal(restored.xpDelta, 10);
  assert.equal(activityXp(restored.state), 10);
  assert.equal(restored.state.activityAwards.length, 1);
  assert.equal(restored.state.activityAwards[0].grantedAt, now);
  assert.equal(restored.state.activityAwards[0].xp, 10);
});

test('pending results do not grant new XP and do not silently revoke an earlier eligible receipt', () => {
  const pending = result(1, { status: 'pending', reason: 'proof-missing', proof: null, completedAt: null });
  const first = apply(state(), [pending]);
  assert.equal(first.changed, true);
  assert.equal(first.addedXp, 0);
  assert.equal(first.state.activityAwards[0].grantedAt, null);
  assert.equal(first.state.activityAwards[0].sourceStatus, 'pending');
  const awarded = apply(state(), [result()]).state;
  const unclear = apply(awarded, [{ ...pending, sourceRevision: 2 }], later);
  assert.equal(activityXp(unclear.state), 10);
  assert.equal(unclear.state.activityAwards[0].proof.observedAt, now);
  assert.equal(unclear.state.activityAwards[0].sourceStatus, 'pending');
  assert.equal(unclear.state.activityAwards[0].grantedAt, now);
});

test('invalid batches, duplicate source IDs and malformed options reject atomically before any partial award', () => {
  const current = state();
  rejected(current, [result(), result(2, { title: 'x'.repeat(241) })]);
  rejected(current, [result(), result()]);
  rejected(current, Array.from({ length: 257 }, (_, index) => result(index)));
  rejected(current, [result()], { xp: 100 });
  rejected(current, [result()], { links: [] });
  rejected(current, [result()], { links: { [work(10)]: manualKey } });
  assert.equal(current.activityAwards, undefined);
});

test('alias union bounds fail atomically instead of dropping identities needed for later deduplication', () => {
  const first = result(1, { aliases: Array.from({ length: 128 }, (_, index) => alias(index)) });
  const second = result(2, { aliases: Array.from({ length: 128 }, (_, index) => alias(index + 128)) });
  const awarded = apply(state(), [first, second]).state;
  rejected(awarded, [result(3, { aliases: [alias(0), alias(128)] })]);
  assert.equal(activityXp(awarded), 20);
});

test('an explicit manual link after an award suppresses activity XP and survives undo without automatic reaward', () => {
  const awarded = apply(state({ completions: [completion] }), [result()]).state;
  const before = JSON.stringify(awarded), linked = linkActivityResult(awarded, work(1), manualKey, later);
  assert.equal(linked.ok, true, linked.message);
  assert.equal(JSON.stringify(awarded), before);
  assert.equal(linked.xpDelta, -10);
  assert.equal(linked.addedXp, 0);
  assert.equal(activityXp(linked.state), 0);
  const undone = { ...linked.state, completions: [] };
  const replay = apply(undone, [result()], tomorrow);
  assert.equal(activityXp(replay.state), 0);
  assert.equal(replay.state.activityAwards[0].linkedCompletionKey, manualKey);
  const repeatedLink = linkActivityResult(replay.state, work(1), manualKey, tomorrow);
  assert.equal(repeatedLink.ok, true);
  assert.equal(repeatedLink.changed, false);
});

test('manual-before-grant linkage is recorded in the same reduction without briefly adding activity XP', () => {
  const current = state({ completions: [completion] });
  const linked = apply(current, [result()], now, { links: { [work(1)]: manualKey } });
  assert.equal(linked.changed, true);
  assert.equal(linked.addedXp, 0);
  assert.equal(linked.xpDelta, 0);
  assert.equal(activityXp(linked.state), 0);
  assert.equal(linked.state.activityAwards[0].linkedCompletionKey, manualKey);
  assert.equal(linked.state.activityAwards[0].status, 'revoked');
  assert.equal(linked.state.activityAwards[0].grantedAt, null);
  assert.equal(linked.state.completions, current.completions);
  const pending = apply(current, [result(2, { status: 'pending', completedAt: null, proof: null })], now, { links: { [work(2)]: manualKey } });
  const laterEligible = apply({ ...pending.state, completions: [] }, [result(2, { sourceRevision: 2 })], later);
  assert.equal(activityXp(laterEligible.state), 0);
  assert.equal(laterEligible.state.activityAwards[0].sourceStatus, 'eligible');
  assert.equal(laterEligible.state.activityAwards[0].grantedAt, null);
});

test('manual titles never guess a link, and unknown or missing manual completions leave state untouched', () => {
  const current = state({ completions: [{ ...completion, title: result().title }] });
  const unlinked = apply(current, [result()]);
  assert.equal(activityXp(unlinked.state), 10);
  rejected(state(), [result()], { links: { [work(1)]: manualKey } });
  const unknown = linkActivityResult(current, work(1), manualKey, now);
  assert.equal(unknown.ok, false);
  assert.equal(unknown.state, current);
});

test('links follow merged work identities and incompatible links to one merged family reject atomically', () => {
  const other = { ...completion, taskId: 'other-manual' }, otherKey = `${other.day}:${other.taskId}`;
  const current = state({ completions: [completion, other] });
  const duplicate = apply(current, [result(), result(2, { aliases: [alias(1)] })]).state;
  const linked = linkActivityResult(duplicate, work(2), manualKey, later);
  assert.equal(linked.ok, true);
  assert.equal(activityXp(linked.state), 0);
  assert.equal(linked.state.activityAwards[0].linkedCompletionKey, manualKey);
  rejected(duplicate, [], { links: { [work(1)]: manualKey, [work(2)]: otherKey } });
});

test('backup ledger validation rejects changed profiles, forged prices, broken merge graphs and duplicate aliases', () => {
  const awarded = apply(state(), [result()]).state;
  const restored = JSON.parse(JSON.stringify(awarded));
  assert.equal(validActivityAwards(restored.activityAwards, restored.activityProfileId), true);
  assert.equal(activityXp(restored), 10);
  assert.equal(validActivityAwards(undefined, undefined), true);
  assert.equal(validActivityAwards([], undefined), true);
  assert.equal(validActivityAwards(awarded.activityAwards, 'activity-profile:other'), false);
  assert.equal(activityXp({ ...awarded, activityProfileId: 'activity-profile:other' }), 0);
  rejected({ ...awarded, activityProfileId: 'activity-profile:other' }, [result(2)]);
  for (const changes of [{ xp: 20 }, { policyVersion: 2 }, { grantedAt: 'not-a-date' }, { extra: true }, { mergedInto: work(3), status: 'revoked' }]) assert.equal(validActivityAwards([{ ...restored.activityAwards[0], ...changes }], restored.activityProfileId), false);
  const second = { ...restored.activityAwards[0], sourceWorkId: work(2) };
  assert.equal(validActivityAwards([...restored.activityAwards, second], restored.activityProfileId), false);
  const oldReceipt = { ...restored.activityAwards[0] };
  delete oldReceipt.proof; delete oldReceipt.reason; delete oldReceipt.mergedInto;
  assert.equal(validActivityAwards([oldReceipt], restored.activityProfileId), true);
  assert.equal(activityXp(state({ activityAwards: [] })), 0);
});

test('the reducer supports frozen snapshots and changes neither original references nor revision', () => {
  const current = state();
  Object.freeze(current.completions); Object.freeze(current.perks); Object.freeze(current.character); Object.freeze(current);
  const outcome = apply(current, [result()]);
  assert.equal(outcome.state.character, current.character);
  assert.equal(outcome.state.assessments, current.assessments);
  assert.equal(outcome.state.learning, current.learning);
});

test('legacy readers tolerate missing award fields while writers require an initialized stable profile', () => {
  assert.equal(activityXp({ createdAt: now }), 0);
  const current = state({ activityProfileId: undefined });
  rejected(current, [result()]);
  const empty = state(), replay = apply(empty, []);
  assert.equal(replay.state, empty);
  assert.equal(replay.changed, false);
  assert.equal(Object.hasOwn(replay.state, 'activityAwards'), false);
});

test('merge tombstones cannot form cycles, point to missing identities or reactivate as a second receipt', () => {
  const combined = apply(state(), [result(), result(2, { aliases: [alias(1)] })]).state;
  const receipts = structuredClone(combined.activityAwards);
  receipts[0].mergedInto = work(2); receipts[0].status = 'revoked';
  assert.equal(validActivityAwards(receipts, combined.activityProfileId), false);
  const activeChild = structuredClone(combined.activityAwards);
  activeChild[1].status = 'active';
  assert.equal(validActivityAwards(activeChild, combined.activityProfileId), false);
  const replay = apply(combined, [result(2, { sourceRevision: 2, status: 'revoked', proof: null })], later);
  assert.equal(replay.xpDelta, -10);
  assert.equal(activityXp(replay.state), 0);
  const restored = apply(replay.state, [result(2, { sourceRevision: 3, aliases: [alias(100)] })], tomorrow);
  assert.equal(activityXp(restored.state), 10);
  assert.equal(restored.state.activityAwards[1].mergedInto, work(1));
  assert.equal(restored.state.activityAwards[1].status, 'revoked');
});

test('invalid save time and malformed manual records reject without exceptions or partial state changes', () => {
  const current = state();
  const badTime = applyActivityResults(current, [result()], 'not-a-date');
  assert.equal(badTime.ok, false);
  assert.equal(badTime.state, current);
  const malformed = state({ completions: [null] });
  const linked = applyActivityResults(malformed, [result()], now, { links: { [work(1)]: manualKey } });
  assert.equal(linked.ok, false);
  assert.equal(linked.state, malformed);
});

test('reordered incoming evidence and aliases do not change a receipt or its award price', () => {
  const input = result(1, { aliases: [alias(1), alias(2)], evidenceIds: [event(1), event(2)] });
  const awarded = apply(state(), [input]).state;
  const repeated = apply(awarded, [{ ...input, aliases: input.aliases.slice().reverse(), evidenceIds: input.evidenceIds.slice().reverse() }], later);
  assert.equal(repeated.changed, false);
  assert.equal(repeated.state, awarded);
  assert.equal(repeated.xpDelta, 0);
});

test('a reset profile does not refill XP from historical report results but can earn results at its creation boundary', () => {
  const reset = state({ createdAt: tomorrow, activityProfileId: 'activity-profile:reset', activityAwards: [] });
  const historical = apply(reset, [result()], tomorrow);
  assert.equal(historical.changed, true);
  assert.equal(historical.addedXp, 0);
  assert.equal(activityXp(historical.state), 0);
  assert.equal(historical.state.activityAwards[0].sourceStatus, 'eligible');
  assert.equal(historical.state.activityAwards[0].reason, 'before_profile');
  assert.equal(historical.state.activityAwards[0].grantedAt, null);
  const mixed = apply(reset, [result(), result(2, { date: '2026-11-30', completedAt: tomorrow, proof: { ...result(2).proof, observedAt: tomorrow } })], tomorrow);
  assert.equal(mixed.addedXp, 10);
  assert.equal(activityXp(mixed.state), 10);
  assert.deepEqual(mixed.state.activityAwards.filter(receipt => receipt.status === 'active').map(receipt => receipt.sourceWorkId), [work(2)]);
});

test('profile cutoff preserves imported existing awards and does not reactivate an old revoked award', () => {
  const earned = apply(state(), [result()]).state;
  const imported = { ...earned, createdAt: tomorrow };
  const replay = apply(imported, [result()], tomorrow);
  assert.equal(activityXp(replay.state), 10);
  assert.equal(replay.xpDelta, 0);
  assert.equal(replay.changed, false);
  const revoked = apply(earned, [result(1, { sourceRevision: 2, status: 'revoked', proof: null })], later).state;
  const inactiveImport = { ...revoked, createdAt: tomorrow };
  const oldAgain = apply(inactiveImport, [result(1, { sourceRevision: 3 })], tomorrow);
  assert.equal(activityXp(oldAgain.state), 0);
  assert.equal(oldAgain.addedXp, 0);
  assert.equal(oldAgain.state.activityAwards[0].status, 'revoked');
  const shiftedRetelling = apply(inactiveImport, [result(1, { sourceRevision: 4, completedAt: tomorrow, date: '2026-11-30' })], tomorrow);
  assert.equal(shiftedRetelling.addedXp, 0);
  assert.equal(activityXp(shiftedRetelling.state), 0);
  assert.equal(shiftedRetelling.state.activityAwards[0].completedAt, now);
});

test('generic snapshots without createdAt remain usable without an implicit time cutoff', () => {
  const current = state();
  delete current.createdAt;
  const outcome = apply(current, [result()], later);
  assert.equal(outcome.addedXp, 10);
  assert.equal(activityXp(outcome.state), 10);
});

test('durable per-work revisions prevent cross-day stale reactivation and allow a genuinely newer restoration', () => {
  const earned = apply(state(), [result()]).state;
  const revoked = apply(earned, [result(1, { sourceRevision: 2, status: 'revoked', reason: 'source-correction', proof: null })], later).state;
  const reloaded = JSON.parse(JSON.stringify(revoked));
  const stale = apply(reloaded, [result(1, { date: '2026-11-30', title: 'Новый пересказ старого результата', evidenceIds: [event(2)] })], tomorrow);
  assert.equal(stale.xpDelta, 0);
  assert.equal(activityXp(stale.state), 0);
  assert.equal(stale.state.activityAwards[0].sourceRevision, 2);
  assert.equal(stale.state.activityAwards[0].sourceStatus, 'revoked');
  assert.equal(stale.state.activityAwards[0].proof, null);
  assert.equal(stale.state.activityAwards[0].title, 'Новый пересказ старого результата');
  assert.ok(stale.state.activityAwards[0].evidenceIds.includes(event(2)));
  const conflicting = apply(stale.state, [result(1, { sourceRevision: 2 })], tomorrow);
  assert.equal(activityXp(conflicting.state), 0);
  assert.equal(conflicting.state.activityAwards[0].sourceStatus, 'revoked');
  const restored = apply(conflicting.state, [result(1, { sourceRevision: 3, proof: { ...result().proof, observedAt: tomorrow } })], tomorrow);
  assert.equal(restored.xpDelta, 10);
  assert.equal(activityXp(restored.state), 10);
  assert.equal(restored.state.activityAwards.length, 1);
  assert.equal(restored.state.activityAwards[0].grantedAt, now);
  const lateRevocation = apply(restored.state, [result(1, { sourceRevision: 2, status: 'revoked', proof: null })], tomorrow);
  assert.equal(activityXp(lateRevocation.state), 10);
  assert.equal(lateRevocation.state.activityAwards[0].sourceRevision, 3);
  assert.equal(lateRevocation.state.activityAwards[0].proof.observedAt, tomorrow);
});

test('a pending watermark survives reload and blocks lower or conflicting equal eligibility without inventing a grant time', () => {
  const pending = result(1, { sourceRevision: 2, status: 'pending', completedAt: null, proof: null });
  const observed = apply(state(), [pending]).state;
  assert.equal(observed.activityAwards[0].grantedAt, null);
  const reloaded = JSON.parse(JSON.stringify(observed));
  for (const sourceRevision of [1, 2]) {
    const ignored = apply(reloaded, [result(1, { sourceRevision })], later);
    assert.equal(ignored.addedXp, 0);
    assert.equal(activityXp(ignored.state), 0);
    assert.equal(ignored.state.activityAwards[0].sourceRevision, 2);
    assert.equal(ignored.state.activityAwards[0].sourceStatus, 'pending');
    assert.equal(ignored.state.activityAwards[0].grantedAt, null);
  }
  const earned = apply(reloaded, [result(1, { sourceRevision: 3 })], later);
  assert.equal(earned.addedXp, 10);
  assert.equal(earned.state.activityAwards[0].grantedAt, later);
  assert.equal(earned.state.activityAwards[0].sourceStatus, 'eligible');
});

test('one atomic batch does not pretend an earlier eligible candidate was committed before a newer pending alias', () => {
  const eligible = result(1), pending = result(2, { sourceRevision: 2, status: 'pending', completedAt: null, proof: null, aliases: [alias(1)] });
  for (const values of [[eligible, pending], [pending, eligible]]) {
    const outcome = apply(state(), values);
    assert.equal(outcome.addedXp, 0);
    assert.equal(activityXp(outcome.state), 0);
    assert.ok(outcome.state.activityAwards.every(receipt => receipt.grantedAt === null));
    assert.ok(outcome.state.activityAwards.every(receipt => receipt.sourceRevision === 2 && receipt.sourceStatus === 'pending'));
  }
});

test('merged aliases inherit the latest work watermark rather than resurrecting an older family grant', () => {
  const first = apply(state(), [result(1), result(2, { sourceRevision: 3, status: 'revoked', proof: null })]).state;
  assert.equal(activityXp(first), 10);
  const merged = apply(first, [result(3, { sourceRevision: 2, aliases: [alias(1), alias(2)] })], later);
  assert.equal(merged.xpDelta, -10);
  assert.equal(activityXp(merged.state), 0);
  assert.ok(merged.state.activityAwards.every(receipt => receipt.sourceRevision === 3 && receipt.sourceStatus === 'revoked'));
  const restored = apply(merged.state, [result(2, { sourceRevision: 4 })], tomorrow);
  assert.equal(activityXp(restored.state), 10);
  assert.ok(restored.state.activityAwards.every(receipt => receipt.sourceRevision === 4 && receipt.sourceStatus === 'eligible'));
});

test('pending keeps previously committed XP and proof while a newer explicit revocation alone removes it', () => {
  const first = apply(state(), [result()]).state;
  const pending = apply(first, [result(1, { sourceRevision: 2, status: 'pending', proof: null })], later).state;
  assert.equal(activityXp(pending), 10);
  assert.equal(pending.activityAwards[0].status, 'active');
  assert.equal(pending.activityAwards[0].sourceStatus, 'pending');
  assert.equal(pending.activityAwards[0].grantedAt, now);
  assert.deepEqual(pending.activityAwards[0].proof, first.activityAwards[0].proof);
  const stale = apply(pending, [result(1, { sourceRevision: 1, status: 'revoked', proof: null })], tomorrow);
  assert.equal(activityXp(stale.state), 10);
  const revoked = apply(stale.state, [result(1, { sourceRevision: 3, status: 'revoked', proof: null })], tomorrow);
  assert.equal(activityXp(revoked.state), 0);
  assert.equal(revoked.state.activityAwards[0].grantedAt, now);
});

test('malformed or absent source revisions reject a whole batch and cannot enter a backup ledger', () => {
  for (const sourceRevision of [undefined, null, 0, -1, 1.5, Infinity, NaN, '2', Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(validActivityResult(result(1, { sourceRevision })), false);
    rejected(state(), [result(2), result(1, { sourceRevision })]);
  }
  const missing = result(); delete missing.sourceRevision;
  assert.equal(validActivityResult(missing), false);
  const earned = apply(state(), [result()]).state;
  const invalid = structuredClone(earned.activityAwards); delete invalid[0].sourceRevision;
  assert.equal(validActivityAwards(invalid, earned.activityProfileId), false);
  const invalidTime = structuredClone(earned.activityAwards); invalidTime[0].grantedAt = null;
  assert.equal(validActivityAwards(invalidTime, earned.activityProfileId), false);
});

test('a cutoff watermark keeps its canonical old completion date despite a newer bumped retelling', () => {
  const reset = state({ createdAt: tomorrow, activityProfileId: 'activity-profile:reset' });
  const marker = apply(reset, [result()], tomorrow).state;
  assert.equal(marker.activityAwards[0].grantedAt, null);
  assert.equal(marker.activityAwards[0].reason, 'before_profile');
  const laterStory = apply(JSON.parse(JSON.stringify(marker)), [result(1, { sourceRevision: 2, completedAt: tomorrow, date: '2026-11-30' })], tomorrow);
  assert.equal(activityXp(laterStory.state), 0);
  assert.equal(laterStory.state.activityAwards[0].sourceRevision, 2);
  assert.equal(laterStory.state.activityAwards[0].completedAt, now);
  assert.equal(laterStory.state.activityAwards[0].grantedAt, null);
  assert.equal(laterStory.state.activityAwards[0].reason, 'before_profile');
});

test('before the first grant an authoritative canonical origin replaces a later pending retelling time', () => {
  const createdAt = '2026-11-29T13:00:00.000Z';
  const retelling = result(1, { completedAt: '2026-11-30T14:00:00.000Z', date: '2026-11-30', status: 'pending', proof: null });
  const pending = apply(state({ createdAt }), [retelling], tomorrow).state;
  const canonical = result(2, { sourceRevision: 2, completedAt: now, aliases: [alias(1)] });
  const merged = apply(pending, [canonical], tomorrow);
  assert.equal(activityXp(merged.state), 0);
  assert.equal(merged.state.activityAwards[0].completedAt, now);
  assert.equal(merged.state.activityAwards[0].date, '2026-11-29');
  assert.equal(merged.state.activityAwards[0].reason, 'before_profile');
  assert.equal(merged.state.activityAwards[0].grantedAt, null);
  const replay = apply(JSON.parse(JSON.stringify(merged.state)), [result(2, { sourceRevision: 3, completedAt: tomorrow, date: '2026-11-30', aliases: [alias(1)] })], tomorrow);
  assert.equal(activityXp(replay.state), 0);
  assert.equal(replay.state.activityAwards[0].completedAt, now);
  assert.equal(replay.state.activityAwards[1].completedAt, now);
});

test('an early pending promise does not block a genuinely later canonical completion after profile creation', () => {
  const createdAt = '2026-11-29T13:00:00.000Z';
  const pending = apply(state({ createdAt }), [result(1, { status: 'pending', completedAt: now, proof: null })], later).state;
  const canonical = result(2, { sourceRevision: 2, completedAt: tomorrow, date: '2026-11-30', aliases: [alias(1)] });
  const merged = apply(pending, [canonical], tomorrow);
  assert.equal(merged.addedXp, 10);
  assert.equal(activityXp(merged.state), 10);
  assert.equal(merged.state.activityAwards[0].completedAt, tomorrow);
  assert.equal(merged.state.activityAwards[0].date, '2026-11-30');
  const replay = apply(merged.state, [result(2, { sourceRevision: 3, completedAt: now, date: '2026-11-29', aliases: [alias(1)] })], tomorrow);
  assert.equal(replay.addedXp, 0);
  assert.equal(activityXp(replay.state), 10);
  assert.equal(replay.state.activityAwards[0].completedAt, tomorrow);
  assert.equal(replay.state.activityAwards[0].grantedAt, tomorrow);
});

test('a named canonical receipt with unknown completion pins its first authoritative completion before a grant', () => {
  const createdAt = '2026-11-29T13:00:00.000Z';
  const pending = apply(state({ createdAt }), [result(1, { status: 'pending', completedAt: tomorrow, proof: null }), result(2, { sourceRevision: 2, status: 'pending', completedAt: null, proof: null, aliases: [alias(1)] })], tomorrow).state;
  const canonical = apply(pending, [result(2, { sourceRevision: 3, completedAt: now, aliases: [alias(1)] })], tomorrow);
  assert.equal(activityXp(canonical.state), 0);
  assert.equal(canonical.state.activityAwards[0].completedAt, now);
  assert.equal(canonical.state.activityAwards[1].completedAt, now);
  const replay = apply(canonical.state, [result(2, { sourceRevision: 4, completedAt: tomorrow, aliases: [alias(1)] })], tomorrow);
  assert.equal(activityXp(replay.state), 0);
  assert.equal(replay.state.activityAwards[0].completedAt, now);
});
