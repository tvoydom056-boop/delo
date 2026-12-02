import http from 'node:http';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { initialState, transition, STORAGE_KEY, totalXp, validState } from '../dist/state.mjs';
import { initialDiscoveryProfile } from '../dist/discovery-core.mjs';

const distRoot = path.resolve(fileURLToPath(new URL('../dist/', import.meta.url)));
const output = process.env.UX_QA_DIR ? path.resolve(process.env.UX_QA_DIR) : fileURLToPath(new URL('../../../research/game-growth-implementation-2026-11-30/assistant-qa/', import.meta.url));
const mime = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
const report = { startedAt: new Date().toISOString(), syntheticData: true, port: null, checks: [], screenshots: [], views: [], focus: [], pageErrors: [], externalRequestsBlocked: [], activityRequestsBlocked: [] };
const server = http.createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const file = path.resolve(distRoot, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (!file.startsWith(`${distRoot}${path.sep}`) && file !== path.join(distRoot, 'index.html')) throw new Error('Outside static root');
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    response.end(body);
  } catch { response.writeHead(404); response.end(); }
});
let browser, context, page;
const saved = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);

function fixture() {
  const now = new Date().toISOString();
  let state = initialState(now);
  for (const action of [
    { type: 'save-project', id: 'qa-goal-a', title: 'Проверить идею сервиса', why: 'Выбрать полезный следующий шаг', doneCriteria: 'Есть вывод первого разговора' },
    { type: 'add-task', id: 'qa-step-a', projectId: 'qa-goal-a', title: 'Подготовить вопросы', doneCriteria: 'Сохранены три открытых вопроса', skillId: 'communication', minutes: 10, xp: 10, kind: 'once' },
    { type: 'save-project-attempt', id: 'partial-shared', taskId: 'qa-step-a', outcome: 'partial', note: 'Два вопроса готовы, третий пока наводящий', help: 'ai', executionMode: 'assisted' },
    { type: 'save-project-attempt', id: 'partial-private', taskId: 'qa-step-a', outcome: 'unsuccessful', note: 'Невыбранная запись этого дела QA', help: 'none', executionMode: 'own' },
    { type: 'save-project', id: 'qa-goal-b', title: 'Другое личное дело QA', why: 'Невыбранная цель', doneCriteria: 'Другой личный результат' },
    { type: 'add-task', id: 'qa-step-b', projectId: 'qa-goal-b', title: 'Отдельное действие', skillId: 'attention', minutes: 10, xp: 10, kind: 'once' },
    { type: 'save-project-attempt', id: 'other-project-private', taskId: 'qa-step-b', outcome: 'deferred', note: 'Частная запись другого дела QA' },
    { type: 'select-project', projectId: 'qa-goal-a' },
  ]) {
    const result = transition(state, action, now);
    assert.equal(result.ok, true, result.message);
    state = result.state;
  }
  state.discoveryProfile = { ...initialDiscoveryProfile(), status: 'ready', answers: {
    interests: { text: 'Невыбранный интерес короткого профиля QA', updatedAt: now },
    example: { text: 'Самостоятельно объяснил идею коллеге и проверил, как он её понял', updatedAt: now },
    obstacle: { text: 'Невыбранное препятствие короткого профиля QA', updatedAt: now },
  }, strength: { name: 'Понятно объяснять идеи', skillId: 'conceptualization', sourceId: 'example', updatedAt: now } };
  assert.equal(validState(state), true);
  return state;
}

async function keyboardFocus(name, target) {
  await target.focus();
  await page.keyboard.press('Tab');
  const focus = await page.evaluate(() => {
    const element = document.activeElement;
    const bounds = element?.getBoundingClientRect();
    const style = element ? getComputedStyle(element) : null;
    return { tag: element?.tagName, name: element?.getAttribute('name'), text: element?.textContent?.trim().slice(0, 80), visible: !!bounds && bounds.width > 0 && bounds.height > 0 && style.visibility !== 'hidden', focusVisible: element?.matches(':focus-visible'), outlineStyle: style?.outlineStyle, outlineWidth: style?.outlineWidth, boxShadow: style?.boxShadow };
  });
  assert.equal(focus.visible, true, `${name}: ${JSON.stringify(focus)}`);
  assert.notEqual(focus.tag, 'BODY');
  assert.equal(focus.focusVisible, true, `${name}: keyboard focus is not visible to CSS`);
  report.focus.push({ step: name, ...focus });
}

async function capture(name) {
  const widths = await page.evaluate(() => {
    const dialog = document.querySelector('#dialog[open]');
    const form = dialog?.querySelector('form');
    return { viewport: innerWidth, height: innerHeight, page: document.documentElement.scrollWidth, dialog: dialog?.clientWidth ?? null, dialogScroll: dialog?.scrollWidth ?? null, form: form?.clientWidth ?? null, formScroll: form?.scrollWidth ?? null };
  });
  assert.ok(widths.page <= widths.viewport, `${name}: page overflow ${JSON.stringify(widths)}`);
  if (widths.dialog !== null) assert.ok(widths.dialogScroll <= widths.dialog + 1, `${name}: dialog overflow ${JSON.stringify(widths)}`);
  if (widths.form !== null) assert.ok(widths.formScroll <= widths.form + 1, `${name}: form overflow ${JSON.stringify(widths)}`);
  const file = `${name}.png`;
  await page.screenshot({ path: path.join(output, file) });
  report.screenshots.push(file);
  report.views.push({ file, ...widths });
}

async function openSetup() {
  await page.goto(`http://127.0.0.1:${report.port}/#profile`);
  const disclosure = page.getByText('Интересы и дополнительные основания', { exact: true });
  if (!(await disclosure.evaluate(element => element.parentElement.open))) await disclosure.click();
  await page.locator('[data-action="life-assistant"]:visible').first().click();
  const form = page.locator('#assistant-context-form');
  await expect(form).toBeVisible();
  await form.locator('[name="projectId"]').selectOption('qa-goal-a');
  await form.locator('[name="request"]').fill('Помоги исправить один наводящий вопрос после частичной попытки');
  await form.locator('[name="availableMinutes"]').fill('20');
  await form.locator('details').filter({ has: page.locator('input[name="profileFields"][value="example"]') }).locator('summary').click();
  await form.locator('[name="profileFields"][value="example"]').check();
  await form.locator('details').filter({ has: page.locator('#assistant-journal-choices') }).locator('summary').click();
  await form.locator('[name="journalIds"][value="partial-private"]').uncheck();
  await form.locator('[name="journalIds"][value="partial-shared"]').check();
  await expect(form.locator('[data-assistant-journal-count]')).toHaveText('1');
  assert.equal(await form.locator('[name="journalIds"][value="other-project-private"]').count(), 0);
  return form;
}

async function prepare() {
  await page.locator('#assistant-context-form button[type="submit"]').click();
  await expect(page.locator('#assistant-prompt')).toBeVisible();
  const prompt = await page.locator('#assistant-prompt').inputValue();
  const prepared = JSON.parse(prompt.split('КОНТЕКСТ:')[1].trim());
  assert.equal(prepared.version, 2);
  assert.equal(prepared.project.id, 'qa-goal-a');
  assert.deepEqual(Object.keys(prepared.discoveryProfile.answers), ['example']);
  assert.deepEqual(prepared.journal.map(entry => entry.id), ['partial-shared']);
  assert.equal(prepared.journal[0].outcome, 'partial');
  assert.equal(prepared.journal[0].completionStatus, 'not-applicable');
  assert.equal(prepared.journal[0].executionMode, 'assisted');
  assert.deepEqual(prepared.journalSelection, { selected: 1, available: 2 });
  for (const privateText of ['Невыбранный интерес', 'Невыбранное препятствие', 'Невыбранная запись', 'Частная запись другого дела']) assert.equal(prompt.includes(privateText), false, privateText);
  return prepared;
}

function proposal(prepared, id, target = 'qa-goal-a', alternatives = false) {
  const basis = [{ type: 'project', id: 'qa-goal-a' }, { type: 'profile', id: 'example' }, { type: 'journal', id: 'partial-shared' }];
  const item = (suffix, title) => ({ id: `${id}-${suffix}`, reason: 'После частичной попытки уточнить один вопрос и проверить собственное объяснение.', basis, action: { type: 'add-task', id: `${id}-task-${suffix}`, projectId: target, title, skillId: 'communication', minutes: 10, kind: 'once', doneCriteria: 'Сохранена нейтральная формулировка одного вопроса' } });
  return { format: 'lichnoe-delo.proposal', version: 2, proposalId: id, baseRevision: prepared.baseRevision, items: [item('primary', 'Убрать подсказку из одного вопроса'), ...(alternatives ? [item('alternative', 'Попросить коллегу проверить один вопрос')] : [])] };
}

async function paste(value) {
  await page.locator('#dialog [data-action="paste-assistant"]').first().click();
  await page.locator('#assistant-proposal-form [name="proposal"]').fill(JSON.stringify(value, null, 2));
  await page.locator('#assistant-proposal-form button[type="submit"]').click();
  await expect(page.locator('#assistant-apply-form')).toBeVisible();
}

try {
  await mkdir(output, { recursive: true });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  report.port = server.address().port;
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.hostname === '127.0.0.1' && Number(url.port) === report.port) {
      if (url.pathname.startsWith('/api/activity')) { report.activityRequestsBlocked.push(url.pathname); await route.fulfill({ status: 404, body: '' }); }
      else await route.continue();
    } else { report.externalRequestsBlocked.push(`${url.origin}${url.pathname}`); await route.abort(); }
  });
  const seed = fixture();
  await context.addInitScript(({ origin, key, raw }) => { if (location.origin === origin && !localStorage.getItem(key)) localStorage.setItem(key, raw); }, { origin: `http://127.0.0.1:${report.port}`, key: STORAGE_KEY, raw: JSON.stringify(seed) });
  page = await context.newPage();
  context.on('page', next => next.on('pageerror', error => report.pageErrors.push(error.message)));
  page.on('pageerror', error => report.pageErrors.push(error.message));
  page.setDefaultTimeout(10000);
  await page.goto(`http://127.0.0.1:${report.port}/#profile`);
  await keyboardFocus('profile', page.locator('[data-action="open-discovery"]').first());
  const setup = await openSetup();
  await keyboardFocus('assistant-setup', setup.locator('[name="projectId"]'));
  await expect(setup.locator('[name="request"]')).toBeFocused();
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await setup.locator('[name="request"]').scrollIntoViewIfNeeded();
    await capture(`assistant-setup-${width}`);
  }
  report.checks.push('Profile and assistant form accept visible Tab focus; selected profile and journal fields are explicit');
  const prepared = await prepare();
  await capture('assistant-ready-1440');
  report.checks.push('Ready context contains one selected profile answer and one partial journal entry; private fields and other-project history stay out');
  const value = proposal(prepared, 'browser-valid-v2', 'qa-goal-a', true);
  await paste(value);
  const preview = page.locator('#assistant-apply-form');
  await expect(preview.locator('[name="items"]:checked')).toHaveCount(1);
  await expect(preview.locator('[name="item-0-doneCriteria"]')).toHaveValue(value.items[0].action.doneCriteria);
  await expect(preview.locator('fieldset').first()).toContainText('Цель: Проверить идею сервиса · qa-goal-a');
  const alternatives = preview.locator('details').filter({ has: page.locator('summary', { hasText: 'Другие варианты (1)' }) }).last();
  assert.equal(await alternatives.evaluate(element => element.open), false);
  const basisDetails = preview.locator('fieldset').first().locator('details');
  await basisDetails.locator('summary').click();
  await expect(basisDetails).toContainText('Два вопроса готовы, третий пока наводящий');
  await expect(basisDetails).toContainText('Самостоятельно объяснил идею коллеге');
  const editedCriterion = 'Сохранён исправленный нейтральный вопрос и объяснено внесённое изменение';
  await preview.locator('[name="item-0-doneCriteria"]').fill(editedCriterion);
  await keyboardFocus('assistant-preview', preview.locator('[name="item-0-title"]'));
  for (const width of [390, 1440]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 844 });
    await preview.locator('[name="item-0-title"]').scrollIntoViewIfNeeded();
    await capture(`assistant-preview-${width}`);
  }
  await alternatives.locator(':scope > summary').click();
  await expect(preview.locator('[name="items"][value="browser-valid-v2-alternative"]')).toBeVisible();
  await expect(preview.locator('[name="items"][value="browser-valid-v2-alternative"]')).not.toBeChecked();
  await preview.locator('button[type="submit"]').click();
  await page.locator('#dialog').waitFor({ state: 'hidden' });
  let state = await saved(page);
  assert.equal(state.tasks.find(task => task.id === 'browser-valid-v2-task-primary').doneCriteria, editedCriterion);
  assert.equal(state.tasks.some(task => task.id === 'browser-valid-v2-task-alternative'), false);
  assert.equal(totalXp(state), 0); assert.equal(state.completions.length, 0);
  await page.reload();
  await page.locator('.discovery-card').waitFor();
  state = await saved(page);
  assert.equal(state.tasks.find(task => task.id === 'browser-valid-v2-task-primary').doneCriteria, editedCriterion);
  const stored = await page.evaluate(async () => {
    const { createProgressStore } = await import('/progress-store.mjs');
    const { STORAGE_KEY, BACKUP_KEY, validState } = await import('/state.mjs');
    const storage = { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value), removeItem: key => localStorage.removeItem(key) };
    const store = createProgressStore({ storage, storageKey: STORAGE_KEY, backupKey: BACKUP_KEY, validate: raw => validState(JSON.parse(raw)) });
    return JSON.parse((await store.read()).raw);
  });
  assert.equal(stored.tasks.find(task => task.id === 'browser-valid-v2-task-primary').doneCriteria, editedCriterion);
  assert.equal(totalXp(stored), 0); assert.equal(stored.completions.length, 0);
  report.checks.push('Valid v2 primary and alternative preview shows source excerpts and target; only selected primary is persisted with edited criterion in IndexedDB and after reload, without XP or completion');

  await openSetup();
  const targetContext = await prepare();
  const beforeWrongTarget = await saved(page);
  await paste(proposal(targetContext, 'browser-wrong-target', 'qa-goal-b'));
  await expect(page.locator('#assistant-apply-form')).toContainText('Другое личное дело QA · qa-goal-b');
  await page.locator('#assistant-apply-form button[type="submit"]').click();
  await expect(page.locator('#assistant-apply-form .field-error')).toContainText('выбранному делу');
  assert.deepEqual(await saved(page), beforeWrongTarget);
  await capture('assistant-wrong-target-1440');
  await page.keyboard.press('Escape');
  report.checks.push('A validly shaped v2 item targeting another existing project is shown honestly and rejected without any profile write');

  await openSetup();
  const staleContext = await prepare();
  const stale = proposal(staleContext, 'browser-stale-context');
  const other = await context.newPage();
  await other.goto(`http://127.0.0.1:${report.port}/#profile`);
  await other.locator('[data-action="open-discovery"]').first().click();
  await other.locator('#discovery-profile-form [name="text"]').fill('Интерес обновлён во второй изолированной вкладке QA');
  await expect.poll(async () => (await saved(other)).discoveryProfile.answers.interests?.text).toBe('Интерес обновлён во второй изолированной вкладке QA');
  await other.keyboard.press('Escape');
  await other.close();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect.poll(async () => (await saved(page)).revision).toBeGreaterThan(staleContext.baseRevision);
  const beforeStale = await saved(page);
  await paste(stale);
  await page.locator('#assistant-apply-form button[type="submit"]').click();
  await expect(page.locator('#assistant-apply-form .field-error')).toContainText('Данные изменились');
  assert.deepEqual(await saved(page), beforeStale);
  assert.equal(totalXp(beforeStale), 0); assert.equal(beforeStale.completions.length, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await capture('assistant-stale-context-390');
  report.checks.push('A second real tab changes the authoritative profile; stale-context v2 acceptance is rejected atomically');
  assert.deepEqual(report.pageErrors, []);
  report.status = 'PASS';
  console.log(JSON.stringify(report, null, 2));
} catch (error) {
  report.status = 'FAIL'; report.error = error.stack || String(error);
  if (page) await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {});
  console.error(report.error); process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  await writeFile(path.join(output, 'growth-assistant-qa.json'), JSON.stringify(report, null, 2));
  await context?.close(); await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
