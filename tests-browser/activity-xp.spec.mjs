import { test, expect } from '@playwright/test';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { createServer } from '../serve.mjs';
import { initialState, transition, earnedXp, upgradeState, STORAGE_KEY } from '../dist/state.mjs';
import { applyActivityResults } from '../dist/activity-rewards.mjs';

const day = '2026-11-29';
const evidenceId = `codex:${'b'.repeat(32)}`;
const candidate = value => ({ format: 'lichnoe-delo.activity-result', version: 1, sourceRevision: 1, sourceWorkId: `codex-work:${value.repeat(64)}`, date: day, title: `Готовый результат ${value}`, actor: 'agent', status: 'eligible', reason: 'verified_artifact', completedAt: `${day}T12:00:00Z`, evidenceIds: [evidenceId], aliases: [`event:${value.repeat(64)}`, `artifact-version:${value.repeat(64)}`], proof: { kind: 'local-artifact', artifactIds: [`artifact:${value.repeat(64)}`], observedAt: `${day}T12:10:00Z` } });
const fixture = () => ({ format: 'lichnoe-delo.activity-report', version: 1, id: `activity:${day}`, date: day, timezone: 'Asia/Baku', revision: 1, generatedAt: `${day}T12:10:00Z`, observedThrough: `${day}T12:00:00Z`, status: 'partial', coverage: { complete: true, issues: [], threadCount: 1, promptCount: 1 }, metrics: { humanActiveSeconds: null, agentElapsedSeconds: 60 }, summary: 'Готовый результат с проверенным основанием.', topics: [], outcomes: [], nextSteps: [], sources: [{ id: 'thread', title: 'Проект', projectLabel: 'Проект' }], prompts: [], evidence: [{ id: evidenceId, threadId: 'thread', threadTitle: 'Проект', kind: 'answer', at: `${day}T12:00:00Z`, text: 'Сделал и проверил готовый результат.' }], results: [candidate('a')] });
function syntheticProfile() {
  let state = initialState(new Date('2026-11-20T10:00:00Z'));
  for (let date = 24; date <= 29; date++) state = transition(state, { type: 'complete', taskId: 'project' }, new Date(`2026-11-${date}T10:00:00Z`)).state;
  delete state.activityAwards; delete state.activityProfileId;
  return state;
}
const actualProfile = process.env.ACTIVITY_XP_PROFILE_FILE ? JSON.parse(await readFile(process.env.ACTIVITY_XP_PROFILE_FILE, 'utf8')).state : syntheticProfile();
const actualReport = process.env.ACTIVITY_XP_REPORT_FILE ? JSON.parse(await readFile(process.env.ACTIVITY_XP_REPORT_FILE, 'utf8')) : fixture();
const raw = JSON.stringify(actualProfile);
let server, base, served;

async function saved(page) {
  return page.evaluate(async () => {
    const { createProgressStore } = await import('/progress-store.mjs');
    const store = createProgressStore();
    try { const current = await store.read(); return JSON.parse(current.raw); }
    finally { await store.close(); }
  });
}
async function legacy(page) {
  return page.evaluate(async () => { const { createProgressStore } = await import('/progress-store.mjs'); const store = createProgressStore(); try { return await store.readLegacy(); } finally { await store.close(); } });
}
async function seed(context) {
  await context.addInitScript(({ key, raw }) => { if (localStorage.getItem(key) === null) localStorage.setItem(key, raw); }, { key: STORAGE_KEY, raw });
}
async function journal(page) {
  await page.goto(`${base}/#journal`);
  await page.locator('.activity-summary').waitFor();
}
async function openRewards(page) {
  if (await page.locator('.activity-details').getAttribute('open') === null) await page.locator('.activity-details>summary').click();
  await page.locator('.activity-rewards>summary').click();
}
async function exportViaUi(page) {
  await page.getByRole('button', { name: 'Персонаж', exact: true }).click();
  await page.getByText('Досье и перки', { exact: true }).click();
  await page.locator('summary').filter({ hasText: /^Резервные копии$/ }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать JSON', exact: true }).click();
  return JSON.parse(await readFile(await (await downloading).path(), 'utf8'));
}

test.beforeEach(async ({ context, page }) => {
  await page.clock.setFixedTime(new Date(`${day}T19:59:59.999Z`));
  served = structuredClone(actualReport);
  const service = { config: { timezone: 'Asia/Baku' }, report: () => served, status: () => ({ running: false, lastSuccessAt: null, lastError: null }), sync: async () => served, close: async () => {} };
  server = createServer({ activityOptions: { auto: false, service } });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
  await seed(context);
});
test.afterEach(async () => { await new Promise(resolve => server.close(resolve)); });

for (const width of [1440, 375]) test(`automatic real-report awards, migration and replay at ${width}`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const expected = applyActivityResults(upgradeState(actualProfile), actualReport.results || []);
  expect(expected.ok).toBe(true);
  await journal(page);
  await expect.poll(async () => earnedXp(await saved(page))).toBe(earnedXp(expected.state));
  const first = await saved(page);
  expect(first.completions).toEqual(actualProfile.completions);
  expect(first.character).toEqual(actualProfile.character);
  expect(await legacy(page)).toBe(raw);
  await page.getByRole('button', { name: 'Обновить дневник', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Обновить дневник', exact: true })).toBeEnabled();
  await page.reload(); await page.locator('.activity-summary').waitFor();
  expect(earnedXp(await saved(page))).toBe(earnedXp(first));
  expect((await saved(page)).activityAwards).toEqual(first.activityAwards);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.locator('.activity-details')).not.toHaveAttribute('open');
  await expect(page.locator('.activity-time')).not.toBeVisible();
  expect(await page.locator('.activity-overview-results li').count()).toBeLessThanOrEqual(3);
  if (process.env.ACTIVITY_XP_OUTPUT_DIR) {
    await mkdir(process.env.ACTIVITY_XP_OUTPUT_DIR, { recursive: true });
    await page.evaluate(() => document.fonts.ready);
    await page.locator('#activity-heading').evaluate(element => window.scrollTo({ top: window.scrollY + element.getBoundingClientRect().top - 16, left: 0, behavior: 'instant' }));
    await page.screenshot({ path: path.join(process.env.ACTIVITY_XP_OUTPUT_DIR, `journal-brief-${width}.png`) });
  }
  if (first.activityAwards.length) {
    await openRewards(page);
    await expect(page.locator('.activity-reward-status').first()).toBeVisible();
    await expect(page.locator('.activity-time')).toBeVisible();
    if (process.env.ACTIVITY_XP_OUTPUT_DIR) await page.screenshot({ path: path.join(process.env.ACTIVITY_XP_OUTPUT_DIR, `journal-details-${width}.png`) });
    await page.locator('.activity-details>summary').click();
    await expect(page.locator('.activity-reward-status').first()).not.toBeVisible();
    expect(await saved(page)).toEqual(first);
  }
  const exported = await exportViaUi(page);
  expect(exported.state).toEqual(await saved(page));
  const originalDownload = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать исходную копию', exact: true }).click();
  expect(await readFile(await (await originalDownload).path(), 'utf8')).toBe(raw);
  expect(errors).toEqual([]);
});

test('two native tabs deliver the same result once and retain a concurrent manual journal entry', async ({ context, page }) => {
  served.results = [];
  const other = await context.newPage();
  await other.clock.setFixedTime(new Date(`${day}T19:59:59.999Z`));
  await Promise.all([journal(page), journal(other)]);
  await page.getByRole('button', { name: 'Добавить запись', exact: true }).click();
  await page.locator('#journal-note').fill('Ручной результат рядом с автоматическим дневником');
  served.results = [candidate('a')];
  await Promise.all([page.getByRole('button', { name: 'Сохранить запись', exact: true }).click(), other.getByRole('button', { name: 'Обновить дневник', exact: true }).click()]);
  await expect.poll(async () => earnedXp(await saved(other))).toBe(earnedXp(actualProfile) + 10);
  if (await page.locator('#dialog[open]').count()) {
    await page.getByRole('button', { name: 'Закрыть окно', exact: true }).click();
    await page.getByRole('button', { name: 'Добавить запись', exact: true }).click();
    await page.locator('#journal-note').fill('Ручной результат рядом с автоматическим дневником');
    await page.getByRole('button', { name: 'Сохранить запись', exact: true }).click();
  }
  await expect.poll(async () => (await saved(page)).journal.some(entry => entry.note === 'Ручной результат рядом с автоматическим дневником')).toBe(true);
  await Promise.all([page.reload(), other.reload()]);
  await Promise.all([page.locator('.activity-summary').waitFor(), other.locator('.activity-summary').waitFor()]);
  const state = await saved(page);
  expect(state.activityAwards.filter(award => award.status === 'active' && !award.mergedInto)).toHaveLength(1);
  expect(earnedXp(state)).toBe(earnedXp(actualProfile) + 10);
  expect(await saved(other)).toEqual(state);
});

test('late native transaction abort leaves XP, receipts and mirrors unchanged; retry commits once', async ({ page }) => {
  await journal(page);
  const outcome = await page.evaluate(async incoming => {
    const { createProgressStore, PROGRESS_DATABASE, PROGRESS_STORE } = await import('/progress-store.mjs');
    const { transition, validState, STORAGE_KEY, BACKUP_KEY } = await import('/state.mjs');
    const storage = { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value), removeItem: key => localStorage.removeItem(key) };
    const validate = raw => { try { return validState(JSON.parse(raw)); } catch { return false; } };
    const reader = createProgressStore({ storage, storageKey: STORAGE_KEY, backupKey: BACKUP_KEY, validate });
    const before = await reader.read(); const beforeMirror = storage.getItem(STORAGE_KEY), beforeBackup = storage.getItem(BACKUP_KEY);
    const injected = { open: (...args) => {
      const request = indexedDB.open(...args);
      request.addEventListener('success', () => {
        const database = request.result, nativeTransaction = database.transaction.bind(database);
        database.transaction = (...arguments_) => {
          const tx = nativeTransaction(...arguments_), nativeTable = tx.objectStore.bind(tx);
          tx.objectStore = name => new Proxy(nativeTable(name), { get(table, key) {
            if (key === 'put') return (...values) => { const writing = table.put(...values); writing.addEventListener('success', () => tx.abort()); return writing; };
            const value = Reflect.get(table, key); return typeof value === 'function' ? value.bind(table) : value;
          } });
          return tx;
        };
      });
      return request;
    } };
    const failing = createProgressStore({ indexedDB: injected, storage, storageKey: STORAGE_KEY, backupKey: BACKUP_KEY, validate, databaseName: PROGRESS_DATABASE });
    await failing.initialize(null);
    const update = raw => { const result = transition(JSON.parse(raw), { type: 'sync-activity-results', results: [incoming] }); if (!result.ok) throw new Error(result.message); return { raw: JSON.stringify(result.state) }; };
    let rejected = false;
    try { await failing.write(update, { backup: true }); } catch { rejected = true; }
    const after = await reader.read();
    const mirrorSame = storage.getItem(STORAGE_KEY) === beforeMirror && storage.getItem(BACKUP_KEY) === beforeBackup;
    await reader.write(update, { backup: true }); const retried = await reader.read();
    await failing.close(); await reader.close();
    return { rejected, same: before.raw === after.raw, mirrorSame, before: JSON.parse(before.raw), retried: JSON.parse(retried.raw), store: PROGRESS_STORE };
  }, candidate('f'));
  expect(outcome.rejected).toBe(true); expect(outcome.same).toBe(true); expect(outcome.mirrorSame).toBe(true);
  expect(earnedXp(outcome.retried)).toBe(earnedXp(outcome.before) + 10);
  expect(outcome.retried.activityAwards.length).toBe(outcome.before.activityAwards.length + 1);
});

test('healthy authoritative profile survives corrupt LS and an imported awarded backup does not re-award', async ({ page }) => {
  await journal(page);
  const first = await saved(page);
  await page.evaluate(key => localStorage.setItem(key, '{broken'), STORAGE_KEY);
  await page.reload(); await page.locator('.activity-summary').waitFor();
  expect(await saved(page)).toEqual(first); expect(await legacy(page)).toBe(raw);
  const exported = await exportViaUi(page);
  await page.getByRole('button', { name: 'Загрузить копию', exact: true }).click();
  await page.locator('#backup-file').setInputFiles({ name: 'awarded-profile.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(exported)) });
  await page.getByRole('button', { name: 'Проверить и посмотреть', exact: true }).click();
  await page.getByRole('button', { name: 'Заменить дело этой копией', exact: true }).click();
  await page.getByRole('button', { name: 'Журнал', exact: true }).click();
  await page.locator('.activity-summary').waitFor();
  expect(earnedXp(await saved(page))).toBe(earnedXp(first));
  expect((await saved(page)).activityAwards).toEqual(first.activityAwards);
});

test('reset creates an empty new profile and does not import historical diary XP again', async ({ page }) => {
  await journal(page);
  const before = await saved(page);
  await page.getByRole('button', { name: 'Персонаж', exact: true }).click();
  await page.getByText('Досье и перки', { exact: true }).click();
  await page.locator('summary').filter({ hasText: /^Сброс данных$/ }).click();
  await page.getByRole('button', { name: 'Сбросить все данные', exact: true }).click();
  await page.locator('#dialog').getByRole('button', { name: 'Сбросить все данные', exact: true }).click();
  await expect.poll(async () => earnedXp(await saved(page))).toBe(0);
  await page.getByRole('button', { name: 'Журнал', exact: true }).click();
  await page.locator('.activity-summary').waitFor();
  const after = await saved(page);
  expect(after.activityProfileId).not.toBe(before.activityProfileId);
  expect(after.activityAwards.filter(award => award.status === 'active')).toEqual([]); expect(after.completions).toEqual([]);
  expect(earnedXp(after)).toBe(0); expect(await legacy(page)).toBe(raw);
});

test('an old eligible work cannot restore withdrawn XP through reload or another tab', async ({ context, page }) => {
  served = fixture();
  await journal(page);
  await expect.poll(async () => earnedXp(await saved(page))).toBe(earnedXp(actualProfile) + 10);
  served = { ...fixture(), revision: 2, results: [{ ...candidate('a'), sourceRevision: 2, status: 'revoked', reason: 'source_correction', proof: null }] };
  await page.reload(); await page.locator('.activity-summary').waitFor();
  await expect.poll(async () => earnedXp(await saved(page))).toBe(earnedXp(actualProfile));
  served = { ...fixture(), revision: 3 };
  await page.reload(); await page.locator('.activity-summary').waitFor();
  expect(earnedXp(await saved(page))).toBe(earnedXp(actualProfile));
  const other = await context.newPage();
  await other.clock.setFixedTime(new Date(`${day}T19:59:59.999Z`));
  await journal(other);
  expect(earnedXp(await saved(other))).toBe(earnedXp(actualProfile));
  served = { ...fixture(), revision: 4, results: [{ ...candidate('a'), sourceRevision: 3 }] };
  await other.reload(); await other.locator('.activity-summary').waitFor();
  await expect.poll(async () => earnedXp(await saved(other))).toBe(earnedXp(actualProfile) + 10);
  expect((await saved(other)).activityAwards.filter(award => award.status === 'active')).toHaveLength(1);
});

test('the actual manual-link form submits through the app and suppresses a second reward after reload', async ({ page }) => {
  served = fixture();
  await journal(page);
  await expect.poll(async () => earnedXp(await saved(page))).toBe(earnedXp(actualProfile) + 10);
  await openRewards(page);
  await page.getByRole('button', { name: 'Уже отмечено в практике', exact: true }).click();
  const completion = actualProfile.completions.at(-1);
  const key = `${completion.day}:${completion.taskId}`;
  await page.locator('#activity-completion').selectOption(key);
  await page.getByRole('button', { name: 'Связать без второго XP', exact: true }).click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  await expect.poll(async () => earnedXp(await saved(page))).toBe(earnedXp(actualProfile));
  expect(new URL(page.url()).search).toBe('');
  await page.reload(); await page.locator('.activity-summary').waitFor();
  const state = await saved(page);
  expect(earnedXp(state)).toBe(earnedXp(actualProfile));
  expect(state.activityAwards.find(award => award.sourceWorkId === candidate('a').sourceWorkId).linkedCompletionKey).toBe(key);
});

test('a merged visible work shows its canonical XP and links the canonical receipt through the real dialog', async ({ page }) => {
  served = { ...fixture(), results: [{ ...candidate('a'), status: 'pending', reason: 'missing_artifact', proof: null }] };
  await journal(page);
  await expect.poll(async () => (await saved(page)).activityAwards.length).toBe(1);
  expect(earnedXp(await saved(page))).toBe(earnedXp(actualProfile));
  const canonical = { ...candidate('f'), sourceRevision: 2, aliases: [...candidate('f').aliases, ...candidate('a').aliases] };
  served = { ...fixture(), revision: 2, results: [canonical] };
  await page.reload(); await page.locator('.activity-summary').waitFor();
  await expect.poll(async () => earnedXp(await saved(page))).toBe(earnedXp(actualProfile) + 10);
  await expect(page.locator('.activity-rewards>summary')).toHaveText('XP за результаты · 10');
  await openRewards(page);
  await page.getByRole('button', { name: 'Уже отмечено в практике', exact: true }).click();
  await expect(page.locator('#activity-link-form')).toBeVisible();
  const completion = actualProfile.completions.at(-1), key = `${completion.day}:${completion.taskId}`;
  await page.locator('#activity-completion').selectOption(key);
  await page.getByRole('button', { name: 'Связать без второго XP', exact: true }).click();
  await expect.poll(async () => earnedXp(await saved(page))).toBe(earnedXp(actualProfile));
  const state = await saved(page);
  expect(state.activityAwards.find(award => award.sourceWorkId === candidate('a').sourceWorkId).linkedCompletionKey).toBe(key);
});

test('a user result gives general XP with a self-report label and stays singular after reload', async ({ page }) => {
  const own = { ...candidate('a'), actor: 'user', title: 'Я закончил свой отчёт' };
  served = { ...fixture(), results: [own] };
  served.evidence[0].kind = 'prompt'; served.evidence[0].text = own.title;
  await journal(page);
  await expect.poll(async () => earnedXp(await saved(page))).toBe(earnedXp(actualProfile) + 10);
  await openRewards(page);
  await expect(page.locator('.activity-rewards')).toContainText('Твой самоотчёт');
  await page.reload(); await page.locator('.activity-summary').waitFor();
  expect(earnedXp(await saved(page))).toBe(earnedXp(actualProfile) + 10);
  expect((await saved(page)).activityAwards.filter(award => award.status === 'active')).toHaveLength(1);
});
