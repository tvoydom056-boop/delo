import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { createServer } from '../serve.mjs';
import { initialState, transition, STORAGE_KEY, BACKUP_KEY, totalXp, parseBackup } from '../dist/state.mjs';
import { initialDiscoveryProfile } from '../dist/discovery-core.mjs';
import { shiftDay } from '../dist/daily-core.mjs';

const now = '2026-11-30T12:00:00Z';
const day = '2026-11-30';
const output = fileURLToPath(new URL('../../../research/arc-daily-loop-2026-12-01/ui-qa/', import.meta.url));
const service = { config: { timezone: 'Asia/Baku' }, report: () => null, status: () => ({ running: false, lastSuccessAt: null, lastError: null }), ensure() {}, async sync() {}, start() {}, async close() {} };
const server = createServer({ activityOptions: { service, auto: false }, voiceOptions: { availability: async () => false } });
const report = { syntheticData: true, simulatedClock: true, actualWeekElapsed: false, isolatedBrowserContexts: true, realActivityCollection: false, port: null, checks: [], screenshots: [], views: [], pageErrors: [], safety: {} };
const contexts = [];
let browser, page, base;

const stateOf = async page => {
  const mirror = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
  return mirror || JSON.parse((await authoritative(page)).raw);
};
const submit = (page, id) => page.locator(`#${id} button[type="submit"]`).click();
const modal = page => page.locator('#dialog[open]');
const waitClosed = page => page.locator('#dialog').waitFor({ state: 'hidden' });
const done = (name, data) => { report.checks.push({ name, ...(data || {}) }); console.log(`CHECK ${report.checks.length}: ${name}`); };

async function fresh(seed = null, at = now) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', acceptDownloads: true });
  contexts.push(context);
  const result = await context.newPage();
  result.on('pageerror', error => report.pageErrors.push(error.message));
  await result.clock.install({ time: new Date(at) });
  if (seed) await result.addInitScript(({ key, raw }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, raw); }, { key: STORAGE_KEY, raw: JSON.stringify(seed) });
  await result.goto(`${base}/#home`);
  await result.locator('#app main').waitFor();
  await expect.poll(async () => Boolean(await stateOf(result))).toBe(true);
  return result;
}

async function route(page, name) {
  await page.goto(`${base}/#${name}`);
  await page.locator('#app main').waitFor();
  if (name === 'home') await page.locator('.daily-home').waitFor();
  else if (['plan', 'trackers', 'review', 'analytics'].includes(name)) await page.locator('.daily-screen').waitFor();
}

async function capture(page, name) {
  await expect(page.locator('#notice')).not.toHaveClass(/\bvisible\b/u, { timeout: 6000 });
  await page.evaluate(() => window.scrollTo(0, 0));
  const sizes = await page.evaluate(() => ({ viewport: innerWidth, page: document.documentElement.scrollWidth, dialog: document.querySelector('#dialog[open]')?.clientWidth || null }));
  assert.ok(sizes.page <= sizes.viewport + 1, `${name}: horizontal overflow ${JSON.stringify(sizes)}`);
  if (sizes.dialog !== null) assert.ok(sizes.dialog <= sizes.viewport, `${name}: modal exceeds viewport`);
  const filename = `${name}.png`;
  await page.screenshot({ path: path.join(output, filename) });
  report.screenshots.push(filename);
  report.views.push({ name, ...sizes });
}

async function authoritative(page) {
  return page.evaluate(async () => {
    const { PROGRESS_DATABASE, PROGRESS_STORE, PROGRESS_RECORD } = await import('/progress-store.mjs');
    const database = await new Promise((resolve, reject) => {
      const request = indexedDB.open(PROGRESS_DATABASE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const transaction = database.transaction(PROGRESS_STORE, 'readonly');
        const request = transaction.objectStore(PROGRESS_STORE).get(PROGRESS_RECORD);
        transaction.oncomplete = () => resolve(request.result);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally { database.close(); }
  });
}

async function expectXp(page, xp) {
  await expect.poll(async () => totalXp(await stateOf(page))).toBe(xp);
  const snapshot = await authoritative(page);
  assert.equal(totalXp(JSON.parse(snapshot.raw)), xp);
}

async function clickHabitCell(page, taskId, targetDay, status) {
  const cell = page.locator(`.daily-calendar-cell[data-task="${taskId}"][data-day="${targetDay}"]`);
  await expect(cell).toHaveAttribute('data-action', 'daily-mark');
  await expect(cell).toHaveAttribute('data-status', status);
  await cell.click();
  await expect.poll(async () => {
    const state = await stateOf(page), completion = state.completions.find(item => item.taskId === taskId && item.day === targetDay);
    return completion?.variant || (state.dailyLoop.skips[targetDay]?.includes(taskId) ? 'skipped' : 'unknown');
  }).toBe(status);
  await expect(modal(page)).toHaveCount(0);
  assert.ok((await stateOf(page)).completions.filter(item => item.taskId === taskId && item.day === targetDay).length <= 1);
}

async function finishReflection(page) {
  if (await page.locator('#journey-reflection-form').isVisible()) {
    await page.locator('#journey-reflection-form [data-action="journey-later"]').click();
    await waitClosed(page);
  }
}

async function openDossierBackups(page) {
  await page.goto(`${base}/#profile`);
  await page.locator('[data-action="character-old-dossier"]').first().click();
  const details = page.locator('details').filter({ has: page.locator('[data-action="export-backup"]') }).first();
  if (!await details.getAttribute('open')) await details.locator('summary').first().click();
  await page.locator('[data-action="export-backup"]').first().waitFor({ state: 'visible' });
}

function fixture() {
  let state = initialState(now);
  const apply = action => {
    const result = transition(state, action, now);
    assert.equal(result.ok, true, result.message);
    state = result.state;
  };
  apply({ type: 'save-project', id: 'qa-goal', title: 'Проверить сохранность награды', doneCriteria: 'Одна проверяемая запись сохранена ровно один раз' });
  apply({ type: 'add-task', id: 'qa-step', title: 'Записать проверяемый результат', doneCriteria: 'Записан один наблюдаемый результат', skillId: 'craft', minutes: 25, xp: 20, kind: 'once', projectId: 'qa-goal' });
  apply({ type: 'task-minimum', taskId: 'qa-step', minimum: { title: 'Набросать один пример', doneCriteria: 'Записан один черновой пример', minutes: 2 } });
  apply({ type: 'habit-save', id: 'qa-habit', title: 'Прочитать двадцать страниц', doneCriteria: 'Прочитаны двадцать страниц', minutes: 20, minimum: { title: 'Прочитать одну страницу', doneCriteria: 'Прочитана одна страница', minutes: 1 }, weekdays: [1, 2, 3, 4, 5, 6, 7], time: null });
  return { ...state, discoveryProfile: { ...initialDiscoveryProfile(), status: 'skipped' } };
}

function analyticsFixture() {
  let state = fixture();
  const apply = (action, at = now) => {
    const result = transition(state, action, at);
    assert.equal(result.ok, true, result.message);
    state = result.state;
  };
  apply({ type: 'task-minimum', taskId: 'project', minimum: { title: 'Небольшой шаг проекта', doneCriteria: 'Сделано одно небольшое изменение', minutes: 2 } });
  for (let index = 0; index < 14; index++) {
    const currentDay = shiftDay(day, index), at = `${currentDay}T12:00:00Z`;
    apply({ type: 'daily-set-plan', day: currentDay, taskId: 'project' }, at);
    apply({ type: 'daily-mark', taskId: 'qa-habit', day: currentDay, status: index < 7 ? 'full' : 'skipped' }, at);
    const status = index < 4 || index === 7 ? 'full' : index < 6 || index === 8 ? 'minimum' : 'skipped';
    apply({ type: 'daily-mark', taskId: 'project', day: currentDay, status, mainTaskId: 'project' }, at);
  }
  return state;
}

async function injectAbort(page) {
  await page.evaluate(async () => {
    const { PROGRESS_DATABASE, PROGRESS_STORE } = await import('/progress-store.mjs');
    const nativeTransaction = IDBDatabase.prototype.transaction, nativePut = IDBObjectStore.prototype.put;
    const injection = { aborts: 0, pending: 0, restore() { IDBDatabase.prototype.transaction = nativeTransaction; IDBObjectStore.prototype.put = nativePut; } };
    window.__arcStorageFailure = injection;
    IDBDatabase.prototype.transaction = function (...args) {
      const transaction = nativeTransaction.apply(this, args);
      if (this.name === PROGRESS_DATABASE && args[1] === 'readwrite') {
        injection.pending++;
        const settled = () => { injection.pending--; };
        transaction.addEventListener('complete', settled, { once: true });
        transaction.addEventListener('abort', settled, { once: true });
      }
      return transaction;
    };
    IDBObjectStore.prototype.put = function (...args) {
      const request = nativePut.apply(this, args);
      if (this.transaction.db.name === PROGRESS_DATABASE && this.name === PROGRESS_STORE) {
        const transaction = this.transaction;
        request.addEventListener('success', () => { injection.aborts++; transaction.abort(); }, { once: true });
      }
      return request;
    };
  });
}

try {
  await mkdir(output, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  report.port = server.address().port;
  assert.notEqual(report.port, 4173);
  base = `http://127.0.0.1:${report.port}`;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  page = await fresh();
  await page.locator('[data-action="discovery-skip"]').first().click();
  if (!await page.locator('#journey-goal-form').isVisible()) await page.locator('[data-action="journey-new-goal"]').first().click();
  await page.locator('#journey-goal-form [name="title"]').fill('Проверить идею небольшого сервиса');
  await page.locator('#journey-goal-form [name="doneCriteria"]').fill('Есть выводы первого разговора с пользователем');
  await submit(page, 'journey-goal-form');
  await page.locator('#journey-step-form [name="title"]').fill('Подготовить три открытых вопроса');
  await page.locator('#journey-step-form [name="doneCriteria"]').fill('Сохранены три открытых вопроса');
  await page.locator('#journey-step-form [name="minutes"]').fill('25');
  await submit(page, 'journey-step-form');
  await waitClosed(page);
  await page.locator('.daily-main-action').waitFor();
  let state = await stateOf(page);
  const projectId = state.selectedProjectId, stepId = state.tasks.find(item => item.projectId === projectId).id;
  assert.equal(state.version, 3);
  await expectXp(page, 0);
  done('New profile skips optional questions and creates a real goal and criterion-bearing step');

  await page.locator('.daily-main-action [data-action="daily-edit-minimum"]').first().click();
  await page.locator('#daily-minimum-form [name="title"]').fill('Набросать один открытый вопрос');
  await page.locator('#daily-minimum-form [name="doneCriteria"]').fill('Записан один черновой открытый вопрос');
  await page.locator('#daily-minimum-form [name="minutes"]').fill('3');
  await submit(page, 'daily-minimum-form');
  await waitClosed(page);
  await page.locator('.daily-main-action [data-action="daily-schedule"]').click();
  await page.locator('#daily-schedule-form [name="day"]').fill('2026-12-01');
  await page.locator('#daily-schedule-form [name="time"]').fill('10:30');
  await submit(page, 'daily-schedule-form');
  await waitClosed(page);
  await route(page, 'plan');
  await page.locator(`[data-action="daily-schedule"][data-task="${stepId}"]`).first().click();
  await page.locator('#daily-schedule-form [name="day"]').fill('2026-12-02');
  await page.locator('#daily-schedule-form [name="time"]').fill('11:00');
  await submit(page, 'daily-schedule-form');
  await waitClosed(page);
  state = await stateOf(page);
  assert.equal(state.tasks.find(item => item.id === stepId).schedule.day, '2026-12-02');
  await expectXp(page, 0);
  done('Week plan schedules and explicitly reschedules a step without rewarding planning');
  await page.locator(`[data-action="daily-schedule"][data-task="${stepId}"]`).first().click();
  await page.locator('#daily-schedule-form [name="day"]').fill(day);
  await submit(page, 'daily-schedule-form');
  await waitClosed(page);

  await route(page, 'home');
  await page.locator('.daily-main-action [data-action="daily-mode"]').click();
  await expect(page.locator('.daily-main-action h2')).toHaveText('Набросать один открытый вопрос');
  await expectXp(page, 0);
  const mainPrimary = page.locator('.daily-main-action .daily-mark-actions > .button').first();
  await expect(mainPrimary).toHaveAttribute('data-status', 'minimum');
  await mainPrimary.click();
  await expectXp(page, 5);
  state = await stateOf(page);
  assert.equal(state.completions.length, 1);
  assert.equal(state.completions[0].variant, 'minimum');
  assert.equal(state.dailyLoop.plans[day].mainTaskId, stepId);
  await page.reload();
  await page.locator('.daily-main-action').waitFor();
  await expect(page.locator('.daily-main-action .daily-state')).toContainText('Минимум');
  await page.locator('.daily-main-action [data-action="daily-mode"]').click();
  await page.locator('.daily-main-action [data-action="journey-complete"]').first().click();
  await page.locator('#project-result-form [name="outcome"]').selectOption('completed');
  await page.locator('#project-result-form [name="note"]').fill('Сохранены три открытых вопроса и сверены с целью разговора.');
  await submit(page, 'project-result-form');
  await page.locator('#journey-reflection-form').waitFor();
  await expectXp(page, 20);
  await finishReflection(page);
  state = await stateOf(page);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.filter(entry => entry.completionKey === `${day}:${stepId}`).length, 1);
  assert.equal(state.completions[0].day, day);
  assert.equal(state.completions[0].variant, 'full');
  done('Low-energy mode itself gives no reward; minimum→reload→full retains one occurrence and total20 XP');

  await page.locator('.daily-today-habits [data-action="daily-add-habit"]').click();
  await page.locator('#daily-habit-form [name="title"]').fill('Прочитать двадцать страниц');
  await page.locator('#daily-habit-form [name="doneCriteria"]').fill('Прочитаны двадцать страниц и записана мысль');
  await page.locator('#daily-habit-form [name="minimumTitle"]').fill('Прочитать одну страницу');
  await page.locator('#daily-habit-form [name="minimumCriteria"]').fill('Прочитана одна страница');
  await page.locator('#daily-habit-form [name="minimumMinutes"]').fill('1');
  await page.locator('#daily-habit-form [name="minutes"]').fill('20');
  await page.locator('#daily-habit-form [name="time"]').fill('21:00');
  for (let weekday = 1; weekday <= 7; weekday++) await page.locator(`#daily-habit-form [name="weekdays"][value="${weekday}"]`).check();
  await submit(page, 'daily-habit-form');
  await waitClosed(page);
  const habitId = (await stateOf(page)).tasks.find(item => item.purpose === 'habit').id;
  const habitRow = page.locator('.daily-habit-row').filter({ has: page.locator(`[data-task="${habitId}"]`) });
  await page.locator('.daily-main-action [data-action="daily-mode"]').click();
  await expect(habitRow.locator('h3')).toHaveText('Прочитать одну страницу');
  const habitPrimary = habitRow.locator('.daily-mark-actions > .button').first();
  await expect(habitPrimary).toHaveAttribute('data-status', 'minimum');
  await habitPrimary.click();
  await expectXp(page, 25);
  await page.locator('.daily-main-action [data-action="daily-mode"]').click();
  await expect(habitPrimary).toHaveAttribute('data-status', 'full');
  await habitPrimary.click();
  await expectXp(page, 30);
  await route(page, 'trackers');
  await clickHabitCell(page, habitId, day, 'minimum');
  await expectXp(page, 25);
  await clickHabitCell(page, habitId, day, 'skipped');
  await expectXp(page, 20);
  await clickHabitCell(page, habitId, day, 'unknown');
  await expectXp(page, 20);
  await clickHabitCell(page, habitId, day, 'full');
  await expectXp(page, 30);
  done('One-tap monthly habit cells cycle full→minimum→skipped→unknown→full with one occurrence and exact XP');

  await route(page, 'home');
  await page.locator('[data-action="daily-campaign-open"]').first().click();
  await page.locator('#daily-campaign-form [name="projectId"]').selectOption(projectId);
  await submit(page, 'daily-campaign-form');
  await waitClosed(page);
  await expectXp(page, 30);
  assert.equal((await stateOf(page)).dailyLoop.campaigns[0].startDay, day);
  done('Optional campaign starts explicitly and gives no XP');

  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    for (const name of ['home', 'plan', 'trackers', 'review', 'analytics']) {
      await route(page, name);
      await capture(page, `${name}-${width}`);
    }
  }
  await page.setViewportSize({ width: 390, height: 844 });
  done('All five daily-cycle screens fit320/390/1440 with reduced motion');

  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00Z'));
  await route(page, 'trackers');
  await expect(page.locator(`.daily-calendar-cell[data-task="${habitId}"][data-day="2026-12-02"]`)).toBeDisabled();
  await page.locator('[data-action="daily-month"][data-month="2026-11"]').first().click();
  await clickHabitCell(page, habitId, day, 'minimum');
  await expectXp(page, 25);
  state = await stateOf(page);
  assert.equal(state.completions.find(item => item.taskId === habitId).day, day);
  assert.equal(state.completions.find(item => item.taskId === habitId).recordedAt, '2026-12-01T12:00:00.000Z');
  done('Month paging allows explicit past-day corrections and blocks future marks');

  await page.clock.setFixedTime(new Date('2026-12-07T12:00:00Z'));
  await route(page, 'review');
  await expect(page.locator('#daily-review-form [name="period"]')).toHaveValue('2026-11-30');
  await page.locator('#daily-review-form [name="note"]').fill('Минимум помог сохранить ритм, затем задача была завершена.');
  await page.locator('#daily-review-form [name="focus"]').fill('Сначала одна страница, затем телефон');
  await page.locator('#daily-review-form [name="habitId"]').selectOption(habitId);
  await submit(page, 'daily-review-form');
  await expect.poll(async () => (await stateOf(page)).dailyLoop.reviews['week:2026-11-30']?.note).toBe('Минимум помог сохранить ритм, затем задача была завершена.');
  await expectXp(page, 25);
  await route(page, 'home');
  await expect(page.locator('.daily-week-focus')).toContainText('Сначала одна страница, затем телефон');
  await page.reload();
  await expect(page.locator('.daily-week-focus')).toContainText('Сначала одна страница, затем телефон');
  await route(page, 'review');
  await page.locator('[data-action="daily-review-kind"][data-kind="month"]').click();
  await expect(page.locator('#daily-review-form [name="period"]')).toHaveValue('2026-11');
  await page.locator('#daily-review-form [name="note"]').fill('Удерживать одно дело оказалось удобнее длинного списка.');
  await submit(page, 'daily-review-form');
  await expect.poll(async () => Boolean((await stateOf(page)).dailyLoop.reviews['month:2026-11'])).toBe(true);
  await expectXp(page, 25);
  await route(page, 'analytics');
  await expect(page.locator('.daily-screen')).toContainText(/14|недостаточно|наблюдений/u);
  done('Simulated completed week/month save their conclusions and next focus with no extra XP; sparse analytics stays descriptive');

  const campaignEnd = shiftDay(day, 90);
  await page.clock.setFixedTime(new Date(`${campaignEnd}T12:00:00Z`));
  await route(page, 'home');
  await expect(page.locator('.daily-campaign')).toContainText('90 дней позади');
  await page.locator('.daily-campaign [data-action="daily-campaign-open"]').click();
  await modal(page).locator('[data-action="daily-campaign-finish"]').click();
  await waitClosed(page);
  await expect.poll(async () => (await stateOf(page)).dailyLoop.campaigns[0].status).toBe('completed');
  await page.locator('[data-action="daily-campaign-open"]').first().click();
  await submit(page, 'daily-campaign-form');
  await waitClosed(page);
  state = await stateOf(page);
  assert.equal(state.dailyLoop.campaigns.length, 2);
  assert.equal(state.dailyLoop.campaigns[0].status, 'completed');
  assert.equal(state.dailyLoop.campaigns[1].status, 'active');
  await expectXp(page, 25);
  done('Clock simulation reaches campaign day91, preserves its history, and starts the next optional campaign');

  await openDossierBackups(page);
  const downloadWait = page.waitForEvent('download');
  await page.locator('[data-action="export-backup"]').first().click();
  const download = await downloadWait;
  const backupPath = path.join(output, 'synthetic-profile-roundtrip.json');
  await download.saveAs(backupPath);
  const exported = parseBackup(await readFile(backupPath, 'utf8'));
  assert.equal(exported.ok, true, exported.message);
  assert.equal(exported.state.version, 3);
  assert.equal(totalXp(exported.state), 25);
  page = await fresh(null, `${campaignEnd}T12:00:00Z`);
  await openDossierBackups(page);
  await page.locator('[data-action="import-backup"]').first().click();
  await page.locator('#backup-file').setInputFiles(backupPath);
  await submit(page, 'import-form');
  await page.locator('[data-action="confirm-import"]').click();
  await waitClosed(page);
  await expectXp(page, 25);
  const imported = await stateOf(page);
  assert.deepEqual({ ...imported, revision: 0 }, { ...exported.state, revision: 0 });
  done('Actual UI export/download/import/preview/confirmation round-trips the complete v3 synthetic profile');

  const migrated = structuredClone(exported.state);
  migrated.version = 2;
  delete migrated.dailyLoop;
  migrated.tasks = migrated.tasks.filter(item => item.purpose !== 'habit');
  migrated.completions = migrated.completions.filter(item => item.purpose !== 'habit');
  migrated.journal = migrated.journal.filter(item => !item.completionKey || migrated.completions.some(entry => `${entry.day}:${entry.taskId}` === item.completionKey));
  for (const entry of [...migrated.tasks, ...migrated.completions]) { delete entry.purpose; delete entry.variant; }
  page = await fresh(migrated);
  await page.locator('.daily-home').waitFor();
  await page.locator('[data-action="daily-focus"]').first().click();
  await page.locator('#daily-focus-form [name="focus"]').fill('Один следующий шаг после старого сохранения');
  await submit(page, 'daily-focus-form');
  await waitClosed(page);
  assert.equal((await stateOf(page)).version, 3);
  await expectXp(page, 20);
  done('A legacy-v2 browser snapshot migrates on a real write without recalculating the old full reward');

  page = await fresh(analyticsFixture(), '2026-12-14T12:00:00Z');
  await route(page, 'analytics');
  const insight = page.locator('.daily-insight').filter({ hasText: 'Прочитать двадцать страниц' });
  await expect(insight.locator('.daily-insight-groups')).toBeVisible();
  const groups = insight.locator('.daily-insight-groups > div');
  await expect(groups.nth(0)).toContainText('4/7 полностью · 57%');
  await expect(groups.nth(0)).toContainText('2/7 минимум · 29%');
  await expect(groups.nth(1)).toContainText('1/7 полностью · 14%');
  await expect(groups.nth(1)).toContainText('1/7 минимум · 14%');
  await capture(page, 'analytics-ready-390');
  done('Fourteen synthetic observed days render exact7+7 group denominators with separate full/minimum rates');

  page = await fresh(fixture());
  const second = await page.context().newPage();
  second.on('pageerror', error => report.pageErrors.push(error.message));
  await second.clock.install({ time: new Date(now) });
  await second.goto(`${base}/#home`);
  await second.locator('.daily-home').waitFor();
  await route(page, 'trackers');
  await page.locator('[data-action="daily-edit-habit"][data-task="qa-habit"]').click();
  await page.locator('#daily-habit-form [name="title"]').fill('Локальное уточнение привычки первой вкладки');
  await second.locator('.daily-habit-row [data-status="full"]').first().click();
  await expectXp(second, 10);
  const remote = await authoritative(second);
  await submit(page, 'daily-habit-form');
  await expect(page.locator('#daily-habit-form .field-error')).toContainText('Данные изменились');
  await expect(page.locator('#daily-habit-form [name="title"]')).toHaveValue('Локальное уточнение привычки первой вкладки');
  assert.deepEqual(await authoritative(page), remote);
  await expectXp(page, 10);
  await page.keyboard.press('Escape');
  await waitClosed(page);
  await page.reload();
  await route(page, 'home');
  await expectXp(page, 10);
  report.safety.twoTabs = { staleSubmitRejected: true, localTextPreserved: true, remoteSnapshotPreserved: true, reward: 10 };
  done('Two browser tabs preserve the authoritative reward and reject a stale habit edit while keeping typed text');

  page = await fresh(fixture());
  await page.locator('.daily-main-action [data-status="minimum"]').first().click();
  await expectXp(page, 5);
  await page.locator('.daily-main-action [data-action="journey-complete"]').first().click();
  await page.locator('#project-result-form [name="outcome"]').selectOption('completed');
  await page.locator('#project-result-form [name="note"]').fill('Результат должен пережить отказ записи и сохраниться при повторе.');
  await expect.poll(async () => (await stateOf(page)).projectStepDrafts['qa-step']?.note).toBe('Результат должен пережить отказ записи и сохраниться при повторе.');
  const before = await authoritative(page);
  const mirrorBefore = await page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [STORAGE_KEY, BACKUP_KEY]);
  await injectAbort(page);
  await submit(page, 'project-result-form');
  await expect(page.locator('#project-result-form .field-error').filter({ hasText: 'Транзакция сохранения отменена' }).first()).toBeVisible();
  await page.waitForFunction(() => window.__arcStorageFailure.aborts > 0 && window.__arcStorageFailure.pending === 0);
  await expect(page.locator('#project-result-form [name="note"]')).toHaveValue('Результат должен пережить отказ записи и сохраниться при повторе.');
  assert.deepEqual(await authoritative(page), before);
  assert.deepEqual(await page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [STORAGE_KEY, BACKUP_KEY]), mirrorBefore);
  await expectXp(page, 5);
  await capture(page, 'indexeddb-abort-390');
  const aborts = await page.evaluate(() => { const count = window.__arcStorageFailure.aborts; window.__arcStorageFailure.restore(); return count; });
  await submit(page, 'project-result-form');
  await page.locator('#journey-reflection-form').waitFor();
  await expectXp(page, 20);
  await finishReflection(page);
  const after = await authoritative(page);
  assert.equal(after.revision, before.revision + 1);
  state = await stateOf(page);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.length, 1);
  await page.reload();
  await page.locator('.daily-home').waitFor();
  await expectXp(page, 20);
  assert.deepEqual(await authoritative(page), after);
  report.safety.indexedDbAbort = { aborts, originalXp: 5, retryXp: 20, oneOccurrence: true, unchangedProfileAndMirrorsOnFailure: true, textPreserved: true };
  done('Real IndexedDB abort preserves the minimum and typed full result; one retry commits one upgrade and survives reload');

  assert.deepEqual(report.pageErrors, []);
  report.status = 'PASS';
  console.log(JSON.stringify({ status: report.status, port: report.port, checks: report.checks.length, screenshots: report.screenshots.length, safety: report.safety }, null, 2));
} catch (error) {
  report.status = 'FAIL';
  report.error = error.stack || String(error);
  if (page) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
  console.error(report.error);
  process.exitCode = 1;
} finally {
  await writeFile(path.join(output, 'arc-browser-report.json'), JSON.stringify(report, null, 2));
  for (const context of contexts) await context.close().catch(() => {});
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
