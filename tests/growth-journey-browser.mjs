import http from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { initialState, transition, STORAGE_KEY, BACKUP_KEY, totalXp } from '../dist/state.mjs';
import { initialDiscoveryProfile } from '../dist/discovery-core.mjs';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const output = process.env.UX_QA_DIR ? path.resolve(process.env.UX_QA_DIR) : fileURLToPath(new URL('../../../research/game-growth-implementation-2026-11-30/ui-qa/', import.meta.url));
const mime = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.jpg': 'image/jpeg', '.png': 'image/png' };
const server = http.createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    response.end(body);
  } catch { response.writeHead(404); response.end(); }
});
const saved = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
const submit = (page, id) => page.locator(`#${id} button[type="submit"]`).click();
const report = { syntheticData: true, failureInjected: false, port: null, checks: [], screenshots: [], views: [], pageErrors: [], safety: {} };
let browser, page;

async function capture(page, name) {
  const widths = await page.evaluate(() => {
    const form = document.querySelector('#dialog[open] form');
    return { viewport: innerWidth, height: innerHeight, page: document.documentElement.scrollWidth, form: form?.clientWidth ?? null, formScroll: form?.scrollWidth ?? null };
  });
  assert.ok(widths.page <= widths.viewport, `${name}: ${JSON.stringify(widths)}`);
  if (widths.form !== null) assert.ok(widths.formScroll <= widths.form + 1, `${name}: ${JSON.stringify(widths)}`);
  const file = `${name}.png`;
  await page.screenshot({ path: path.join(output, file) });
  report.screenshots.push(file);
  report.views.push({ file, ...widths });
}
async function fresh(state = initialState()) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  const next = await context.newPage();
  next.on('pageerror', error => report.pageErrors.push(error.message));
  await next.addInitScript(({ key, raw }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, raw); }, { key: STORAGE_KEY, raw: JSON.stringify(state) });
  await next.goto(`http://127.0.0.1:${report.port}/#home`);
  return next;
}
async function home(page) {
  await page.goto(`http://127.0.0.1:${report.port}/#home`);
  await page.locator('.simple-home').waitFor();
}
async function resultForm(page) {
  await page.locator('[data-action="journey-complete"]').click();
  await page.locator('#project-result-form').waitFor();
}
async function openResultConditions(page) {
  const details = page.locator('#project-result-form details.result-conditions');
  if (!(await details.evaluate(element => element.open))) await details.locator(':scope > summary').click();
}

function safetyFixture() {
  const now = new Date().toISOString();
  let state = initialState(now);
  for (const action of [
    { type: 'save-project', id: 'safety-goal', title: 'Проверить сохранность результата', why: '', doneCriteria: 'Результат сохранён один раз' },
    { type: 'add-task', id: 'safety-step', title: 'Записать результат проверки', skillId: 'communication', minutes: 10, xp: 10, kind: 'once', projectId: 'safety-goal', doneCriteria: 'Сохранена одна проверяемая запись' },
  ]) {
    const result = transition(state, action, now);
    assert.equal(result.ok, true, result.message);
    state = result.state;
  }
  return { ...state, discoveryProfile: { ...initialDiscoveryProfile(), status: 'skipped' } };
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

async function formValues(page) {
  return page.locator('#project-result-form').evaluate(form => Object.fromEntries(new FormData(form)));
}

try {
  await mkdir(output, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  report.port = server.address().port;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  page = await fresh();
  await page.locator('[data-action="open-discovery"]').first().click();
  await page.locator('#discovery-profile-form [name="text"]').fill('Мне нравится объяснять идеи понятными словами.');
  await expect.poll(async () => (await saved(page)).discoveryProfile?.answers?.interests?.text).toBe('Мне нравится объяснять идеи понятными словами.');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.locator('[data-action="open-discovery"]').first().click();
  await expect(page.locator('#discovery-profile-form [name="text"]')).toHaveValue('Мне нравится объяснять идеи понятными словами.');
  await submit(page, 'discovery-profile-form');
  await expect(page.locator('#discovery-profile-form [name="field"]')).toHaveValue('example');
  await page.locator('#discovery-profile-form [name="text"]').fill('Я объяснил коллеге задачу на примере и помог ему проверить решение.');
  await submit(page, 'discovery-profile-form');
  await expect(page.locator('#discovery-profile-form [name="field"]')).toHaveValue('obstacle');
  await page.locator('[data-action="discovery-skip-question"]').click();
  await page.locator('#dialog').waitFor({ state: 'hidden' });
  await page.locator('[data-action="open-discovery-strength"]').click();
  await page.locator('#discovery-strength-form [name="name"]').fill('Понятно объяснять идеи');
  await page.getByText('Связать с навыком или примером', { exact: true }).click();
  await page.locator('#discovery-strength-form [name="sourceId"]').selectOption('example');
  await submit(page, 'discovery-strength-form');
  await page.locator('#dialog').waitFor({ state: 'hidden' });
  await capture(page, 'portrait-390');
  await page.locator('[data-action="journey-new-goal"]').click();
  await page.locator('#journey-goal-form [name="title"]').fill('Проверить идею небольшого сервиса');
  await page.locator('#journey-goal-form [name="doneCriteria"]').fill('Есть выводы первого разговора с пользователем');
  await submit(page, 'journey-goal-form');
  await page.locator('#journey-step-form [name="title"]').fill('Подготовить три открытых вопроса');
  await page.locator('#journey-step-form [name="doneCriteria"]').fill('Сохранены три открытых вопроса');
  await page.locator('#journey-step-form [name="minutes"]').fill('10');
  await submit(page, 'journey-step-form');
  await page.locator('#dialog').waitFor({ state: 'hidden' });
  report.checks.push('Clean onboarding, autosave/reload, skipped question, selected support, goal and step criterion');
  await expect(page.locator('.simple-home .sh-primary')).toHaveCount(1);
  await page.getByRole('button', { name: 'Подготовить запрос для своего ИИ', exact: true }).click();
  await page.locator('#assistant-context-form').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#dialog').waitFor({ state: 'hidden' });
  report.checks.push('Existing AI dialog opens from the secondary goal action while the home keeps one primary CTA');

  let state = await saved(page);
  const taskId = state.tasks.find(item => item.projectId === state.selectedProjectId).id;
  await resultForm(page);
  await expect(page.locator('#project-result-form [name="outcome"]')).toHaveValue('');
  await page.locator('#project-result-form [name="outcome"]').selectOption('partial');
  await openResultConditions(page);
  await page.locator('#project-result-form [name="help"]').selectOption('ai');
  await page.locator('#project-result-form [name="executionMode"]').selectOption('assisted');
  await expect.poll(async () => (await saved(page)).projectStepDrafts?.[taskId]?.executionMode).toBe('assisted');
  const draftId = (await saved(page)).projectStepDrafts[taskId].attemptId;
  await page.keyboard.press('Escape');
  await page.reload();
  await resultForm(page);
  await expect(page.locator('#project-result-form [name="outcome"]')).toHaveValue('partial');
  await openResultConditions(page);
  await expect(page.locator('#project-result-form [name="help"]')).toHaveValue('ai');
  await expect(page.locator('#project-result-form [name="attemptId"]')).toHaveValue(draftId);
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await page.locator('#project-result-form button[type="submit"]').scrollIntoViewIfNeeded();
    await capture(page, `attempt-form-${width}`);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await submit(page, 'project-result-form');
  await page.locator('#journey-reflection-form').waitFor();
  await expect(page.locator('#journey-reflection-form [name="journalId"]')).toHaveValue(draftId);
  await page.locator('#journey-reflection-form [name="helped"]').selectOption('partly');
  await page.locator('#journey-reflection-form [name="continueIntent"]').selectOption('adjust');
  await page.locator('#journey-reflection-form [name="nextStep"]').fill('Убрать наводящую формулировку из одного вопроса');
  await submit(page, 'journey-reflection-form');
  await page.locator('#dialog').waitFor({ state: 'hidden' });
  state = await saved(page);
  assert.equal(totalXp(state), 0);
  assert.equal(state.journal.find(entry => entry.id === draftId).reflection.helped, 'partly');
  await capture(page, 'partial-home-390');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await capture(page, 'partial-home-1440');
  report.checks.push('Metadata-only draft/reload and partial attempt with review by journal id without XP');

  await page.locator('[data-action="navigate"][data-page="journal"]').first().click();
  await page.locator(`.journal-entry [data-action="edit-journal"][data-entry="${draftId}"]`).click();
  await page.locator('#journal-note').fill('Два вопроса готовы, третий нужно переформулировать.');
  await page.locator('#journal-form summary').click();
  await expect(page.locator('#journal-form [name="executionMode"]')).toHaveValue('assisted');
  await submit(page, 'journal-form');
  await page.locator('#dialog').waitFor({ state: 'hidden' });
  await capture(page, 'journal-1440');
  assert.equal((await saved(page)).journal.find(entry => entry.id === draftId).attempt.doneCriteria, 'Сохранены три открытых вопроса');
  report.checks.push('Journal edit retains the outcome, association and criterion snapshot');

  await home(page);
  await resultForm(page);
  await page.locator('#project-result-form [name="outcome"]').selectOption('completed');
  await page.locator('#project-result-form [name="note"]').fill('Сохранены три открытых вопроса для разговора.');
  await openResultConditions(page);
  await page.locator('#project-result-form [name="help"]').selectOption('none');
  await page.locator('#project-result-form [name="executionMode"]').selectOption('own');
  await submit(page, 'project-result-form');
  await page.locator('#journey-reflection-form').waitFor();
  await page.locator('#journey-reflection-form [data-action="journey-later"]').click();
  await page.goto(`http://127.0.0.1:${report.port}/#practice`);
  await page.locator(`[data-action="toggle-task"][data-task="${taskId}"]`).click();
  await home(page);
  await expect(page.locator('.sh-result-outcome')).toHaveText('Завершение отменено');
  await page.locator('[data-action="journey-edit-step"]').click();
  await page.locator('#journey-step-form [name="doneCriteria"]').fill('Сохранён один исправленный вопрос');
  await submit(page, 'journey-step-form');
  await resultForm(page);
  await page.locator('#project-result-form [name="outcome"]').selectOption('completed');
  await expect(page.locator('.project-repeat-criterion')).toBeVisible();
  await expect(page.locator('.project-repeat-criterion')).toContainText('Сохранены три открытых вопроса');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('.project-repeat-criterion').scrollIntoViewIfNeeded();
  await capture(page, 'repeat-criterion-390');
  await page.locator('#project-result-form [name="note"]').fill('Выполнение снова отмечено по прежнему критерию.');
  await submit(page, 'project-result-form');
  await page.locator('#journey-reflection-form').waitFor();
  state = await saved(page);
  assert.equal(state.completions.length, 1);
  assert.equal(state.journal.filter(entry => entry.attempt?.outcome === 'partial').length, 1);
  assert.equal(state.journal.find(entry => entry.attempt?.outcome === 'completed').attempt.doneCriteria, 'Сохранены три открытых вопроса');
  report.checks.push('Undo, cancellation label, edited step and same-day repeat with former criterion and one completion');

  for (const outcome of ['unsuccessful', 'deferred']) {
    const now = new Date().toISOString();
    let fixture = initialState(now);
    for (const action of [
      { type: 'save-project', id: 'qa-goal', title: 'Проверить маленькую идею', why: '', doneCriteria: 'Есть наблюдение' },
      { type: 'add-task', id: 'qa-step', title: 'Составить один вопрос', skillId: 'communication', minutes: 10, xp: 10, kind: 'once', projectId: 'qa-goal' },
    ]) { const result = transition(fixture, action, now); assert.equal(result.ok, true, result.message); fixture = result.state; }
    fixture.discoveryProfile = { ...initialDiscoveryProfile(), status: 'skipped' };
    page = await fresh(fixture);
    await resultForm(page);
    await page.locator('#project-result-form [name="outcome"]').selectOption(outcome);
    await submit(page, 'project-result-form');
    await page.locator('#journey-reflection-form').waitFor();
    await page.locator('#journey-reflection-form [data-action="journey-later"]').click();
    const state = await saved(page);
    assert.equal(state.journal[0].attempt.outcome, outcome);
    assert.equal(totalXp(state), 0);
    await page.setViewportSize({ width: 320, height: 844 });
    await capture(page, `${outcome}-home-320`);
  }
  report.checks.push('Unsuccessful and deferred outcomes save without a mandatory explanation or XP');

  page = await fresh(safetyFixture());
  const conflictContext = page.context();
  const second = await conflictContext.newPage();
  second.on('pageerror', error => report.pageErrors.push(error.message));
  await second.goto(`http://127.0.0.1:${report.port}/#home`);
  await second.locator('.simple-home').waitFor();
  await resultForm(page);
  await page.locator('#project-result-form [name="outcome"]').selectOption('completed');
  await page.locator('#project-result-form [name="note"]').fill('Черновик первой вкладки до внешнего изменения.');
  await openResultConditions(page);
  await page.locator('#project-result-form [name="help"]').selectOption('ai');
  await page.locator('#project-result-form [name="executionMode"]').selectOption('assisted');
  await expect.poll(async () => (await saved(page)).projectStepDrafts?.['safety-step']?.executionMode).toBe('assisted');
  const localRevision = (await saved(page)).revision;
  await second.locator('[data-action="journey-edit-step"]').click();
  await second.locator('#journey-step-form [name="title"]').fill('Уточнённый шаг из второй вкладки');
  await submit(second, 'journey-step-form');
  await second.locator('#dialog').waitFor({ state: 'hidden' });
  const remoteSnapshot = await authoritative(second);
  const remoteRaw = await second.evaluate(key => localStorage.getItem(key), STORAGE_KEY);
  assert.ok(JSON.parse(remoteRaw).revision > localRevision);
  await page.bringToFront();
  await page.locator('#project-result-form [name="note"]').fill('Локальный несохранённый результат первой вкладки.');
  await openResultConditions(page);
  await page.locator('#project-result-form [name="help"]').selectOption('person');
  await page.locator('#project-result-form [name="executionMode"]').selectOption('delegated');
  await expect(page.locator('[data-project-draft-status]')).toContainText('другой вкладке');
  const staleValues = await formValues(page);
  await submit(page, 'project-result-form');
  await expect(page.locator('#project-result-form .field-error').filter({ hasText: 'Данные изменились' }).first()).toBeVisible();
  await expect(page.locator('#project-result-form')).toBeVisible();
  assert.deepEqual(await formValues(page), staleValues);
  assert.equal(staleValues.note, 'Локальный несохранённый результат первой вкладки.');
  assert.equal(staleValues.outcome, 'completed');
  assert.equal(staleValues.help, 'person');
  assert.equal(staleValues.executionMode, 'delegated');
  assert.deepEqual(await authoritative(page), remoteSnapshot);
  assert.equal(await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY), remoteRaw);
  assert.equal(totalXp(await saved(page)), 0);
  assert.equal((await saved(page)).completions.length, 0);
  await capture(page, 'stale-two-tabs-390');
  report.safety.twoTabs = { localRevision, remoteStateRevision: JSON.parse(remoteRaw).revision, authoritativeRevision: remoteSnapshot.revision, staleSubmitRejected: true, localTextAndMetadataPreserved: true, authoritativeProfileUnchanged: true, xp: 0 };
  report.checks.push('Two tabs reject a stale result while preserving local text/metadata, the remote revision and zero XP');
  await conflictContext.close();

  page = await fresh(safetyFixture());
  await resultForm(page);
  const storageBefore = await authoritative(page);
  const mirrorsBefore = await page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [STORAGE_KEY, BACKUP_KEY]);
  await page.evaluate(async () => {
    const { PROGRESS_DATABASE, PROGRESS_STORE } = await import('/progress-store.mjs');
    const nativeTransaction = IDBDatabase.prototype.transaction;
    const nativePut = IDBObjectStore.prototype.put;
    const injection = { aborts: 0, pending: 0, restore() { IDBDatabase.prototype.transaction = nativeTransaction; IDBObjectStore.prototype.put = nativePut; } };
    window.__growthStorageFailure = injection;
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
  report.failureInjected = true;
  await page.locator('#project-result-form [name="note"]').fill('Результат и условия должны пережить отказ записи.');
  await page.locator('#project-result-form [name="outcome"]').selectOption('completed');
  await openResultConditions(page);
  await page.locator('#project-result-form [name="help"]').selectOption('ai');
  await page.locator('#project-result-form [name="executionMode"]').selectOption('delegated');
  const failedValues = await formValues(page);
  await submit(page, 'project-result-form');
  await expect(page.locator('#project-result-form .field-error').filter({ hasText: 'Транзакция сохранения отменена' }).first()).toBeVisible();
  await page.waitForFunction(() => window.__growthStorageFailure.aborts > 0 && window.__growthStorageFailure.pending === 0);
  await expect(page.locator('#project-result-form')).toBeVisible();
  assert.deepEqual(await formValues(page), failedValues);
  assert.equal(failedValues.help, 'ai');
  assert.equal(failedValues.executionMode, 'delegated');
  assert.deepEqual(await authoritative(page), storageBefore);
  assert.deepEqual(await page.evaluate(keys => keys.map(key => localStorage.getItem(key)), [STORAGE_KEY, BACKUP_KEY]), mirrorsBefore);
  assert.equal((await saved(page)).journal.length, 0);
  assert.equal((await saved(page)).completions.length, 0);
  assert.equal(totalXp(await saved(page)), 0);
  await capture(page, 'injected-write-failure-390');
  const abortedWrites = await page.evaluate(() => { const count = window.__growthStorageFailure.aborts; window.__growthStorageFailure.restore(); return count; });
  await submit(page, 'project-result-form');
  await page.locator('#journey-reflection-form').waitFor();
  const storageAfter = await authoritative(page);
  const recovered = await saved(page);
  assert.equal(storageAfter.revision, storageBefore.revision + 1);
  assert.equal(recovered.completions.length, 1);
  assert.equal(recovered.journal.length, 1);
  assert.equal(recovered.journal[0].id, failedValues.attemptId);
  assert.equal(recovered.journal[0].note, failedValues.note);
  assert.equal(recovered.journal[0].help, 'ai');
  assert.equal(recovered.journal[0].attempt.executionMode, 'delegated');
  assert.equal(totalXp(recovered), 10);
  await page.reload();
  await page.locator('.simple-home').waitFor();
  assert.deepEqual(await authoritative(page), storageAfter);
  assert.equal((await saved(page)).completions.length, 1);
  assert.equal(totalXp(await saved(page)), 10);
  report.safety.indexedDbAbort = { failureInjected: true, mechanism: 'native transaction abort after put success, injected after initialization', abortedWrites, profileAndMirrorsUnchangedOnFailure: true, textAndMetadataPreserved: true, recoveredAuthoritativeRevision: storageAfter.revision, priorAuthoritativeRevision: storageBefore.revision, retryCompletions: 1, retryJournalEntries: 1, retryXp: 10 };
  report.checks.push('Injected IndexedDB write abort preserves form/profile/mirrors; restoring writes and one retry commits one result and one reward');
  assert.deepEqual(report.pageErrors, []);
  report.status = 'PASS';
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  report.status = 'FAIL';
  report.error = error.stack || String(error);
  if (page) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
  console.error(report.error);
  process.exitCode = 1;
} finally {
  await writeFile(path.join(output, 'growth-ui-qa.json'), JSON.stringify(report, null, 2));
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
