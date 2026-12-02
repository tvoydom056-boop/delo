import test from 'node:test';
import assert from 'node:assert/strict';
import { withLegacyPractices } from './helpers/legacy-practices.mjs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { latestDueDay, pendingDailySummaries, saveDailySummary, confirmedDailyXp } from '../activity/daily-summaries.mjs';
import { initialState, transition, exportBackup, earnedXp } from '../dist/state.mjs';
import { applyActivityResults } from '../dist/activity-rewards.mjs';

const now = new Date('2026-12-02T06:00:00Z'), timezone = 'Asia/Baku', scopeKey = 'a'.repeat(64), since = '2026-11-29';
const digest = value => createHash('sha256').update(value).digest('hex');
const result = (number = 1, changes = {}) => ({ format: 'lichnoe-delo.activity-result', version: 1, sourceWorkId: `codex-work:${number.toString(16).padStart(64, '0')}`, sourceRevision: 1,
  date: since, title: 'Сохранённый отчёт', actor: 'user', status: 'eligible', reason: 'ready', completedAt: `${since}T08:00:00Z`, evidenceIds: [`codex:${number.toString(16).padStart(32, '0')}`],
  aliases: [`event:${number.toString(16).padStart(64, '0')}`], proof: { kind: 'local-artifact', artifactIds: [`artifact:${number.toString(16).padStart(64, '0')}`], observedAt: `${since}T08:01:00Z` }, ...changes });
const report = (day = since, changes = {}) => ({ format: 'lichnoe-delo.activity-report', version: 1, id: `activity:${day}`, date: day, timezone, sourceScopeKey: scopeKey, revision: 1,
  generatedAt: '2026-12-02T05:00:00Z', observedThrough: '2026-12-02T05:00:00Z', status: 'final', coverage: { complete: true, issues: [], threadCount: 0, promptCount: 0 },
  metrics: { humanActiveSeconds: null, agentElapsedSeconds: null }, summary: 'В выбранных источниках за этот день нет диалогов.', topics: [], outcomes: [], nextSteps: [], results: [], analysisCoverage: { complete: true, issues: [] }, ...changes });

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(tmpdir(), 'rpg-daily-summary-')), directory = path.join(base, 'daily');
  const state = initialState(new Date('2026-11-20T08:00:00Z'));
  const options = { directory, timezone, now, scopeKey, profileId: state.activityProfileId };
  t.after(async () => { assert.equal(path.dirname(base), tmpdir()); await fs.rm(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); });
  return { base, directory, state, options, profileRaw: exportBackup(state, now) };
}
const save = (f, day = since, extra = {}) => saveDailySummary({ ...f.options, day, report: report(day), profileRaw: f.profileRaw, ...extra });
const pending = (f, extra = {}) => pendingDailySummaries({ ...f.options, since, ...extra });

test('the due boundary is exactly 23:00 Baku and a first launch has all three calendar gaps', async t => {
  const f = await fixture(t);
  assert.equal(latestDueDay('2026-11-29T18:59:59.999Z'), '2026-11-28');
  assert.equal(latestDueDay('2026-11-29T19:00:00.000Z'), since);
  assert.deepEqual((await pending(f, { now: new Date('2026-11-29T18:59:59Z') })).pending, []);
  assert.deepEqual((await pending(f)).pending, [since, '2026-11-30', '2026-12-01']);
  await assert.rejects(fs.stat(f.directory), { code: 'ENOENT' });
});

test('complete empty days produce durable JSON/MD pairs and are not silently skipped', async t => {
  const f = await fixture(t);
  for (const day of [since, '2026-11-30', '2026-12-01']) {
    const saved = await save(f, day); assert.equal(saved.complete, true);
    const json = JSON.parse(await fs.readFile(saved.jsonPath, 'utf8')), markdown = await fs.readFile(saved.markdownPath);
    assert.equal(json.date, day); assert.equal(json.coverage.promptCount, 0); assert.equal(json.xp.status, 'confirmed'); assert.equal(json.xp.earnedOnDay, 0);
    assert.equal(digest(markdown), json.markdownSha256); assert.match(markdown.toString(), /нет диалогов/);
  }
  assert.deepEqual((await pending(f)).pending, []);
});

test('missing Markdown, changed Markdown and corrupt JSON each return their day to the backlog', async t => {
  const f = await fixture(t);
  for (const day of [since, '2026-11-30', '2026-12-01']) await save(f, day);
  await fs.unlink(path.join(f.directory, `${since}.md`));
  await fs.appendFile(path.join(f.directory, '2026-11-30.md'), 'Mixed output.');
  await fs.writeFile(path.join(f.directory, '2026-12-01.json'), '{invalid');
  assert.deepEqual((await pending(f)).pending, [since, '2026-11-30', '2026-12-01']);
  for (const day of [since, '2026-11-30', '2026-12-01']) await save(f, day);
  assert.deepEqual((await pending(f)).pending, []);
});

test('wrong profile, source scope, timezone and a forged completion marker cannot make a pair ready', async t => {
  const f = await fixture(t), saved = await save(f), original = await fs.readFile(saved.jsonPath, 'utf8');
  assert.deepEqual((await pending(f, { profileId: 'profile:different' })).pending, [since, '2026-11-30', '2026-12-01']);
  for (const change of [{ sourceScopeKey: 'b'.repeat(64) }, { timezone: 'UTC' }, { profileId: 'profile:different' }, { complete: false }, { version: 2 }, { xp: { status: 'confirmed' } }]) {
    await fs.writeFile(saved.jsonPath, JSON.stringify({ ...JSON.parse(original), ...change }));
    assert.ok((await pending(f)).pending.includes(since));
  }
  const changedXp = JSON.parse(original); changedXp.xp.currentTotal = 20;
  await fs.writeFile(saved.jsonPath, JSON.stringify(changedXp));
  assert.ok((await pending(f)).pending.includes(since), 'A valid JSON edit must not leave the old Markdown marked ready');
  await fs.writeFile(saved.jsonPath, original);
  await assert.rejects(save(f, since, { report: report(since, { sourceScopeKey: 'b'.repeat(64) }) }), { code: 'DAILY_INVALID_INPUT' });
  assert.equal(await fs.readFile(saved.jsonPath, 'utf8'), original);
});

test('a partial day remains pending while later dates finish, and its successful retry closes the gap', async t => {
  const f = await fixture(t);
  const first = await save(f, since, { report: report(since, { coverage: { complete: false, issues: ['source_unavailable'], threadCount: 0, promptCount: 0 } }) });
  assert.equal(first.complete, false);
  for (const day of ['2026-11-30', '2026-12-01']) assert.equal((await save(f, day)).complete, true);
  assert.deepEqual((await pending(f)).pending, [since]);
  assert.equal((await save(f)).complete, true); assert.deepEqual((await pending(f)).pending, []);
});

test('a historical partial is not final; a complete current-day calendar partial is ready at 23 and needs finalization tomorrow', async t => {
  const f = await fixture(t);
  assert.equal((await save(f, since, { report: report(since, { status: 'partial' }) })).complete, false);
  const time = new Date('2026-11-29T19:00:00Z'), live = report(since, { status: 'partial', generatedAt: '2026-11-29T18:59:00Z', observedThrough: '2026-11-29T18:59:00Z' });
  const saved = await save(f, since, { now: time, report: live, profileRaw: exportBackup(f.state, time) });
  assert.equal(saved.complete, true); assert.deepEqual((await pending(f, { now: time })).pending, []);
  assert.deepEqual((await pending(f, { now: new Date('2026-11-30T06:00:00Z') })).pending, [since]);
});

test('missing, invalid, wrong, untimed, stale or not-yet-committed profiles show unknown XP rather than zero', async t => {
  const f = await fixture(t), fresh = report(since, { results: [result()] }), other = { ...f.state, activityProfileId: 'profile:other' };
  for (const [raw, reason, source] of [[undefined, 'profile_missing', report()], ['invalid', 'profile_invalid', report()], [exportBackup(other, now), 'profile_mismatch', report()],
    [JSON.stringify(f.state), 'profile_export_time_unknown', report()], [exportBackup(f.state, new Date('2026-12-01T05:00:00Z')), 'profile_export_stale', report()], [f.profileRaw, 'profile_unsettled', fresh]]) {
    const saved = await save(f, since, { report: source, profileRaw: raw });
    assert.equal(saved.complete, false); assert.equal(saved.xp.status, 'unknown'); assert.equal(saved.xp.reason, reason); assert.equal(saved.xp.earnedOnDay, null); assert.equal(saved.xp.currentTotal, null);
    assert.ok((await pending(f)).pending.includes(since));
    assert.match(await fs.readFile(saved.markdownPath, 'utf8'), /XP: неизвестно/);
  }
  assert.equal(earnedXp(f.state), 0); assert.deepEqual(f.state.activityAwards, []);
});

test('net-zero pending award and revocation cannot masquerade as a settled profile', async t => {
  const f = await fixture(t), first = applyActivityResults(f.state, [result()], now).state;
  const changes = [result(1, { sourceRevision: 2, status: 'revoked', proof: null }), result(2)];
  assert.equal(applyActivityResults(first, changes, now).xpDelta, 0);
  const xp = confirmedDailyXp({ report: report(since, { results: changes }), profileRaw: exportBackup(first, now), profileId: first.activityProfileId, now });
  assert.equal(xp.status, 'unknown'); assert.equal(xp.reason, 'profile_unsettled'); assert.equal(earnedXp(first), 10);
});

test('manual day and actual grant day differ from late work-day attribution; the snapshot balance is current', async t => {
  const f = await fixture(t), manual = transition(withLegacyPractices(f.state), { type: 'complete', taskId: 'project' }, new Date(`${since}T10:00:00Z`));
  assert.equal(manual.ok, true);
  const awarded = applyActivityResults(manual.state, [result()], new Date('2026-12-02T05:10:00Z'));
  assert.equal(awarded.ok, true); const raw = exportBackup(awarded.state, now), before = digest(raw);
  const saved = await save(f, since, { report: report(since, { results: [result()] }), profileRaw: raw });
  assert.equal(saved.complete, true); assert.equal(saved.xp.manualEarnedOnDay, 20); assert.equal(saved.xp.activityGrantedOnDay, 0); assert.equal(saved.xp.earnedOnDay, 20);
  assert.equal(saved.xp.activityForWorkDay, 10); assert.equal(saved.xp.activityGrantedLaterForWorkDay, 10); assert.deepEqual(saved.xp.laterGrants, [{ day: '2026-12-02', xp: 10 }]);
  assert.equal(saved.xp.currentTotal, 30); assert.equal(saved.xp.currentTotalAsOf, now.toISOString());
  const grantDay = confirmedDailyXp({ report: report('2026-12-02'), profileRaw: raw, profileId: f.state.activityProfileId, now });
  assert.equal(grantDay.activityGrantedOnDay, 10); assert.equal(grantDay.activityForWorkDay, 0);
  const repeated = await save(f, since, { report: report(since, { results: [result()] }), profileRaw: raw });
  assert.deepEqual(repeated.xp, saved.xp); assert.equal(digest(raw), before); assert.equal(earnedXp(awarded.state), 30);
  const json = JSON.parse(await fs.readFile(saved.jsonPath, 'utf8')); assert.equal(Object.hasOwn(json, 'state'), false); assert.equal(Object.hasOwn(json, 'activityAwards'), false);
  const md = await fs.readFile(saved.markdownPath, 'utf8'); assert.match(md, /Текущий сохранённый баланс на 2026-12-02T06:00:00.000Z: 30 XP/);
});

test('pending revalidation keeps a previously committed contribution and linked/merged receipts are not counted twice', async t => {
  const f = await fixture(t), manual = transition(withLegacyPractices(f.state), { type: 'complete', taskId: 'project' }, new Date(`${since}T10:00:00Z`)).state;
  let current = applyActivityResults(manual, [result()], new Date(`${since}T12:00:00Z`)).state;
  current = applyActivityResults(current, [result(1, { sourceRevision: 2, status: 'pending', proof: null })], now).state;
  const value = confirmedDailyXp({ report: report(since, { results: [result(1, { sourceRevision: 2, status: 'pending', proof: null })] }), profileRaw: exportBackup(current, now), profileId: current.activityProfileId, now });
  assert.equal(value.activityGrantedOnDay, 10); assert.equal(value.earnedOnDay, 30);
  const linked = transition(current, { type: 'link-activity-result', sourceWorkId: result().sourceWorkId, completionKey: `${since}:project` }, now);
  assert.equal(linked.ok, true);
  const linkedXp = confirmedDailyXp({ report: report(since, { results: [result(1, { sourceRevision: 2, status: 'pending', proof: null })] }), profileRaw: exportBackup(linked.state, now), profileId: current.activityProfileId, now });
  assert.equal(linkedXp.status, 'confirmed'); assert.equal(linkedXp.activityGrantedOnDay, 0); assert.equal(linkedXp.earnedOnDay, 20);
});

test('a failed JSON commit leaves the pair pending and a later save repairs it without orphan temporary files', async t => {
  const f = await fixture(t); await fs.mkdir(f.directory); const blocker = path.join(f.directory, `${since}.json`); await fs.mkdir(blocker);
  await assert.rejects(save(f)); assert.ok((await pending(f)).pending.includes(since));
  assert.equal((await fs.readdir(f.directory)).some(name => name.endsWith('.tmp')), false);
  await fs.rmdir(blocker); assert.equal((await save(f)).complete, true); assert.ok(!(await pending(f)).pending.includes(since));
});

test('bad dates, identities, duplicate CLI options and unbounded ranges reject without producing a summary', async t => {
  const f = await fixture(t);
  await assert.rejects(pending(f, { since: '2000-01-01' }), { code: 'DAILY_INVALID_INPUT' });
  await assert.rejects(pending(f, { since: '2026-02-30' }), { code: 'DAILY_INVALID_INPUT' });
  await assert.rejects(save(f, '../escape'), { code: 'DAILY_INVALID_INPUT' });
  await assert.rejects(save(f, since, { profileId: 'invalid id' }), { code: 'DAILY_INVALID_INPUT' });
  await assert.rejects(save(f, since, { report: report(since, { results: [{ ...result(), xp: 999 }] }) }), { code: 'DAILY_INVALID_INPUT' });
  const cli = spawnSync(process.execPath, [fileURLToPath(new URL('../activity/daily-summaries.mjs', import.meta.url)), 'pending', '--since', since, '--since', since], { encoding: 'utf8', timeout: 15000 });
  assert.equal(cli.status, 1); assert.equal(JSON.parse(cli.stderr).ok, false); assert.equal(cli.stdout, '');
});

test('actual CLI processes rescan three dates, continue after a partial save, repair a corrupt pair and never change the input profile', async t => {
  const f = await fixture(t), script = fileURLToPath(new URL('../activity/daily-summaries.mjs', import.meta.url)), profilePath = path.join(f.base, 'profile-export.json');
  await fs.writeFile(profilePath, f.profileRaw); const originalHash = digest(await fs.readFile(profilePath));
  const common = ['--profile-id', f.options.profileId, '--scope-key', scopeKey, '--directory', f.directory, '--now', now.toISOString()];
  function cli(command, args = []) {
    const child = spawnSync(process.execPath, [script, command, ...args, ...common], { encoding: 'utf8', timeout: 15000, maxBuffer: 1024 * 1024, env: { ...process.env, LICHNOE_ACTIVITY_DATA_DIR: path.join(f.base, 'config') } });
    assert.equal(child.status, 0, child.stderr); return JSON.parse(child.stdout);
  }
  const days = [since, '2026-11-30', '2026-12-01']; assert.deepEqual(cli('pending', ['--since', since]).pending, days);
  for (const day of days) {
    const source = path.join(f.base, `source-${day}.json`); await fs.writeFile(source, JSON.stringify(report(day)));
    const saved = cli('save', ['--day', day, '--report', source, ...(day === since ? [] : ['--profile', profilePath])]);
    assert.equal(saved.complete, day !== since);
  }
  assert.deepEqual(cli('pending', ['--since', since]).pending, [since]);
  cli('save', ['--day', since, '--report', path.join(f.base, `source-${since}.json`), '--profile', profilePath]);
  assert.deepEqual(cli('pending', ['--since', since]).pending, []);
  await fs.appendFile(path.join(f.directory, '2026-11-30.md'), '\nCorrupt footer.');
  assert.deepEqual(cli('pending', ['--since', since]).pending, ['2026-11-30']);
  const args = ['--day', '2026-11-30', '--report', path.join(f.base, 'source-2026-11-30.json'), '--profile', profilePath];
  assert.equal(cli('save', args).complete, true); assert.equal(cli('save', args).xp.currentTotal, 0);
  assert.deepEqual(cli('pending', ['--since', since]).pending, []); assert.equal(digest(await fs.readFile(profilePath)), originalHash);
});

test('CLI refuses report/profile output collisions and hard links before writing either output', async t => {
  const f = await fixture(t), script = fileURLToPath(new URL('../activity/daily-summaries.mjs', import.meta.url));
  await fs.mkdir(f.directory);
  const output = path.join(f.directory, `${since}.json`), markdown = path.join(f.directory, `${since}.md`);
  const source = path.join(f.base, 'report.json'), profile = path.join(f.base, 'profile.json');
  await fs.writeFile(source, JSON.stringify(report())); await fs.writeFile(profile, f.profileRaw);
  const common = ['--day', since, '--profile-id', f.options.profileId, '--scope-key', scopeKey, '--directory', f.directory, '--now', now.toISOString()];
  async function rejectCollision(reportPath, profilePath, protectedPath) {
    const before = digest(await fs.readFile(protectedPath));
    const child = spawnSync(process.execPath, [script, 'save', '--report', reportPath, '--profile', profilePath, ...common], {
      encoding: 'utf8', timeout: 15000, env: { ...process.env, LICHNOE_ACTIVITY_DATA_DIR: path.join(f.base, 'config') },
    });
    assert.equal(child.status, 1); assert.equal(JSON.parse(child.stderr).code, 'DAILY_INVALID_INPUT');
    assert.equal(digest(await fs.readFile(protectedPath)), before); await assert.rejects(fs.stat(markdown), { code: 'ENOENT' });
  }
  await fs.writeFile(output, f.profileRaw); await rejectCollision(source, output, output); await fs.unlink(output);
  await fs.writeFile(output, JSON.stringify(report())); await rejectCollision(output, profile, output); await fs.unlink(output);
  await fs.link(profile, output); await rejectCollision(source, profile, profile);
});
