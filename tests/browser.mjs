import assert from 'node:assert/strict';
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, expect } from '@playwright/test';
import { createServer } from '../server.mjs';
import { todayKey, addDays, weekStart, monthKey } from '../src/domain.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = path.resolve(root, '../../research/arc-replica-2026-12-01/qa');
await mkdir(out, { recursive: true });
const day = todayKey();
const report = { syntheticOnly: true, isolatedContexts: true, realWeekElapsed: false, checks: [], views: [], pageErrors: [], externalRequests: [], safety: {} };
const server = createServer();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const contexts = [];
async function newContext(options = {}) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', acceptDownloads: true, serviceWorkers: 'block', ...options });
  context.on('page', page => { page.on('pageerror', error => report.pageErrors.push(error.message)); page.on('request', request => { if (/^https?:/.test(request.url()) && !request.url().startsWith(base)) report.externalRequests.push(request.url()); }); });
  contexts.push(context); return context;
}
const stateOf = page => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('arc-standalone-v1', 1);
  request.onerror = () => reject(request.error);
  request.onsuccess = () => { const db = request.result; const tx = db.transaction('profiles', 'readonly'); const get = tx.objectStore('profiles').get('current'); get.onsuccess = () => resolve(get.result); get.onerror = () => reject(get.error); tx.oncomplete = () => db.close(); };
}));
const navigate = async (page, route) => { await page.locator(`[data-nav="${route}"]`).first().click(); await expect(page.locator('#main')).toBeVisible(); };
const open = async (page, kind) => { await page.locator(`[data-action="edit"][data-kind="${kind}"]:not([data-id])`).first().click(); await expect(page.locator('#app-dialog')).toBeVisible(); };
const fill = async (page, name, value) => page.locator(`#editor-form [name="${name}"]`).fill(String(value));
const submit = async page => { await page.locator('#editor-form [type="submit"]').click(); await expect(page.locator('#app-dialog')).toBeHidden(); };
const changed = async (page, predicate) => expect.poll(async () => predicate(await stateOf(page))).toBe(true);
async function check(name, run) { await run(); report.checks.push(name); process.stdout.write(`OK ${name}\n`); }
const cleanRevision = value => { const copy = structuredClone(value); delete copy.revision; return copy; };
let page;
try {
  const context = await newContext(); page = await context.newPage(); await page.goto(base);
  await check('Personal onboarding creates intentions without fabricated records', async () => {
    await page.getByRole('button', { name: 'Настроить личный профиль' }).click();
    await fill(page, 'name', 'Проверка ARC'); await fill(page, 'goalTitle', 'Собрать прототип'); await fill(page, 'minimum', 'Открыть один файл'); await fill(page, 'habitTitles', 'Читать'); await submit(page);
    const state = await stateOf(page); assert.equal(state.onboarded, true); assert.equal(state.demo, false); assert.equal(state.finance.length, 0); assert.equal(Object.keys(state.days[day].taskResults).length, 0);
  });
  await check('Low energy mode is not completion; minimum upgrades one occurrence and survives reload', async () => {
    await page.getByRole('switch', { name: 'Облегчённый день' }).click();
    let state = await stateOf(page); const id = state.days[day].mainTaskId; assert.equal(state.days[day].taskResults[id], undefined);
    await page.locator('.main-check').click(); await changed(page, s => s.days[day].taskResults[id]?.status === 'minimum');
    await page.locator('.main-result-actions [data-status="full"]').click(); await changed(page, s => s.days[day].taskResults[id]?.status === 'full');
    await page.reload(); await expect(page.locator('.main-check')).toHaveAttribute('aria-pressed', 'true'); state = await stateOf(page); assert.equal(Object.keys(state.days[day].taskResults).length, 1);
  });
  await check('Week planning supports real unscheduled tasks and explicit future dates without results', async () => {
    await navigate(page, 'plan'); await page.locator('[data-action="edit"][data-kind="task"][data-unscheduled="true"]').click();
    await expect(page.locator('[name="day"]')).toHaveValue(''); await fill(page, 'title', 'Задача без даты'); await submit(page);
    assert.equal((await stateOf(page)).tasks.find(x => x.title === 'Задача без даты').day, null);
    await page.locator('[data-action="edit"][data-kind="task"][data-unscheduled="true"]').click(); await fill(page, 'title', 'Завтрашняя задача'); await fill(page, 'day', addDays(day, 1)); await fill(page, 'time', '10:30'); await submit(page);
    const planned = (await stateOf(page)).tasks.find(x => x.title === 'Завтрашняя задача'); assert.equal(planned.day, addDays(day, 1)); assert.equal((await stateOf(page)).days[planned.day]?.taskResults[planned.id], undefined);
    await page.locator('[data-action="plan-day"]').first().click(); await expect(page).toHaveURL(`${base}/#plan`); await expect(page.getByRole('heading', { name: 'План', exact: true })).toBeVisible();
  });
  await check('Monthly habit cycle, future block and archival preserve real history', async () => {
    await navigate(page, 'trackers'); await open(page, 'habit'); await fill(page, 'title', 'Вечерняя прогулка'); await fill(page, 'minimum', 'Выйти на пять минут'); await submit(page);
    const habit = (await stateOf(page)).habits.find(x => x.title === 'Вечерняя прогулка');
    const cell = page.locator(`[data-action="habit-cycle"][data-id="${habit.id}"][data-day="${day}"]`);
    for (const status of ['minimum', 'full', 'skipped', 'unknown', 'minimum']) { await cell.click(); await changed(page, s => (s.days[day].habitResults[habit.id]?.status || 'unknown') === status); }
    const tomorrow = page.locator(`[data-action="habit-cycle"][data-id="${habit.id}"][data-day="${addDays(day, 1)}"]`); if (await tomorrow.count()) await expect(tomorrow).toBeDisabled();
    await page.locator(`[data-action="edit"][data-kind="habit"][data-id="${habit.id}"]`).first().click(); await page.getByRole('button', { name: 'В архив', exact: true }).click(); await page.getByRole('button', { name: 'Убрать', exact: true }).click();
    await changed(page, s => s.habits.find(x => x.id === habit.id).archivedDay === day); assert.equal((await stateOf(page)).days[day].habitResults[habit.id].status, 'minimum');
  });
  await check('Actual task edit/main picker/archive and body form agree with the saved profile', async () => {
    await navigate(page, 'today'); await page.locator('.main-check').click();
    await page.locator('.main-task-name').click(); await fill(page, 'title', 'Обновлённое главное дело'); await fill(page, 'minimum', 'Изменённый минимум'); await submit(page);
    await expect(page.locator('.main-task-name')).toHaveText('Обновлённое главное дело'); await expect(page.locator('.main-subtitle')).toContainText('Изменённый минимум');
    await page.locator('[data-action="main-picker"]').click(); const task = (await stateOf(page)).tasks.find(x => x.title === 'Задача без даты'); await page.locator('[name="taskId"]').selectOption(task.id); await submit(page); assert.equal((await stateOf(page)).days[day].mainTaskId, task.id);
    await page.locator('.main-task-name').click(); await page.getByRole('button', { name: 'В архив', exact: true }).click(); await submit(page); await expect(page.locator('.main-task-name')).toHaveText('Выберите одно дело');
    await navigate(page, 'trackers'); await open(page, 'body'); await fill(page, 'sleepHours', '7.5'); await fill(page, 'weightKg', '72.4'); await submit(page); await page.reload(); const saved = await stateOf(page); assert.equal(saved.days[day].sleepHours, 7.5); assert.equal(saved.days[day].weightKg, 72.4);
  });
  await check('Finance forms preserve kopecks, income and a real category budget', async () => {
    await navigate(page, 'money'); await open(page, 'finance'); await fill(page, 'amount', '450.25'); await fill(page, 'category', 'Кафе'); await submit(page);
    await open(page, 'finance'); await page.locator('[name="kind"]').selectOption('income'); await fill(page, 'amount', '3000'); await fill(page, 'category', 'Работа'); await submit(page);
    await open(page, 'budget'); await fill(page, 'category', 'Кафе'); await fill(page, 'amount', '500'); await submit(page);
    const state = await stateOf(page); assert.equal(state.finance[0].amountCents, 45025); assert.equal(state.finance[1].amountCents, 300000); assert.equal(state.budgets[monthKey(day)]['Кафе'], 50000);
    await expect(page.getByText(/2[\s\u00a0]549,75/).first()).toBeVisible();
  });
  await check('Workout sets save, copy only after confirmation and keep separate identity', async () => {
    await navigate(page, 'workouts'); await open(page, 'workout'); await fill(page, 'title', 'Силовая'); await fill(page, 'exercisesText', 'Жим; 40×10, 40×8\nПодтягивания; 0×6'); await submit(page);
    let state = await stateOf(page); assert.equal(state.workouts[0].exercises[0].sets[1].reps, 8);
    await page.locator('[data-action="workout-copy"]').first().click(); assert.equal((await stateOf(page)).workouts.length, 1); await submit(page);
    state = await stateOf(page); assert.equal(state.workouts.length, 2); assert.notEqual(state.workouts[0].id, state.workouts[1].id); assert.deepEqual(state.workouts[0].exercises, state.workouts[1].exercises);
  });
  await check('Food, nutrients and water correction use one persisted day', async () => {
    await navigate(page, 'food'); await open(page, 'food'); for (const [name, value] of Object.entries({ title: 'Овсянка', calories: 300, protein: 10, fat: 10, carbs: 40 })) await fill(page, name, value); await submit(page);
    await page.locator('[data-action="water-add"][data-amount="250"]').click(); await changed(page, s => s.days[day].waterMl === 250);
    await page.locator('[data-action="water-add"][data-amount="-250"]').click(); await changed(page, s => s.days[day].waterMl === 0);
    assert.equal((await stateOf(page)).food[0].calories, 300);
  });
  await check('Goal steps can be created and explicitly completed', async () => {
    await navigate(page, 'goals'); await open(page, 'goal'); await fill(page, 'title', 'Прочитать книгу'); await fill(page, 'stepsText', 'Выбрать книгу\nПрочитать главу'); await submit(page);
    const goal = (await stateOf(page)).goals.find(x => x.title === 'Прочитать книгу'); await page.locator(`[data-action="goal-step"][data-id="${goal.id}"]`).first().click(); await changed(page, s => s.goals.find(x => x.id === goal.id).steps[0].done === true);
  });
  await check('Journal text remains text; search and explicit clear work', async () => {
    await navigate(page, 'journal'); await open(page, 'journal'); await fill(page, 'title', '<img src=x onerror=alert(1)>'); await fill(page, 'body', 'Я сохранил наблюдение'); await fill(page, 'tags', 'работа, отдых'); await page.locator('[name="mood"]').selectOption('4'); await submit(page);
    assert.equal(await page.locator('[onerror]').count(), 0); await page.locator('[data-search="journal"]').fill('совсем-другой-текст'); await expect(page.getByText('Я сохранил наблюдение', { exact: true })).toBeHidden();
    await page.locator('[data-action="journal-clear"]').click(); await expect(page.getByText('Я сохранил наблюдение', { exact: true })).toBeVisible();
  });
  await check('Vision upload is decoded, saved and survives reload', async () => {
    await navigate(page, 'vision'); await open(page, 'vision'); await fill(page, 'title', 'Проверенный образ'); await page.locator('[name="imageFile"]').setInputFiles(path.join(root, 'references/public/today.webp')); await submit(page);
    const state = await stateOf(page); assert.match(state.vision[0].image, /^data:image\/webp;base64,/); await page.reload(); await expect(page.locator('.vision-image img')).toBeVisible(); assert.equal(await page.locator('.vision-image img').evaluate(image => image.complete && image.naturalWidth > 0), true);
  });
  await check('Week and month reviews save a conclusion and next week focus', async () => {
    await navigate(page, 'reviews'); await open(page, 'review'); await fill(page, 'conclusion', 'Помог маленький шаг'); await fill(page, 'focus', 'Начинать с файла'); await submit(page);
    assert.equal((await stateOf(page)).weekFocus[addDays(weekStart(day), 7)], 'Начинать с файла');
    await page.locator('[data-action="review-kind"][data-kind="month"]').click(); await open(page, 'review'); await fill(page, 'conclusion', 'Месячный вывод'); await submit(page); assert.equal((await stateOf(page)).reviews[`month:${monthKey(day)}`].conclusion, 'Месячный вывод');
  });
  await check('Campaign can finish and restart today without losing the previous cycle', async () => {
    await navigate(page, 'goals'); await open(page, 'campaign'); await fill(page, 'title', 'Первый цикл'); await submit(page);
    await page.locator('[data-action="campaign-finish"]').click(); await changed(page, s => s.campaigns[0].finishedDay === day);
    await open(page, 'campaign'); await fill(page, 'title', 'Следующий цикл'); await submit(page); assert.equal((await stateOf(page)).campaigns.length, 2);
  });
  await check('Settings persist module choices and nutrition targets; quick capture requires confirmation', async () => {
    await navigate(page, 'settings'); await page.locator('label').filter({ has: page.locator('[data-module="money"]') }).click(); await changed(page, s => s.settings.modules.money === false); await page.locator('label').filter({ has: page.locator('[data-module="money"]') }).click(); await changed(page, s => s.settings.modules.money === true);
    await open(page, 'profile'); await fill(page, 'name', 'Проверенный профиль'); await fill(page, 'calories', '1800'); await submit(page); assert.equal((await stateOf(page)).settings.nutritionGoals.calories, 1800);
    const before = (await stateOf(page)).finance.length; await open(page, 'quick'); await fill(page, 'quickText', 'расход 123.45 кофе'); assert.equal((await stateOf(page)).finance.length, before); await submit(page); assert.equal((await stateOf(page)).finance.at(-1).amountCents, 12345);
    const saved = await stateOf(page); await page.locator('[data-action="demo"]').click(); await expect(page.getByRole('heading', { name: 'Заменить профиль на демо?' })).toBeVisible(); assert.deepEqual(await stateOf(page), saved); await page.getByRole('button', { name: 'Отмена', exact: true }).click(); assert.deepEqual(await stateOf(page), saved);
  });
  let exported;
  await check('Native download and file chooser round-trip all data including images; invalid import is unchanged', async () => {
    await navigate(page, 'settings'); const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="export"]:visible').click()]); const file = path.join(out, 'synthetic-roundtrip.json'); await download.saveAs(file); exported = JSON.parse(await readFile(file, 'utf8')).profile;
    await open(page, 'profile'); await fill(page, 'name', 'Временное изменение'); await submit(page);
    const [choose] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="import"]:visible').click()]); await choose.setFiles(file); await expect(page.locator('#app-dialog')).toBeVisible(); assert.equal((await stateOf(page)).settings.name, 'Временное изменение'); await submit(page);
    assert.deepEqual(cleanRevision(await stateOf(page)), cleanRevision(exported));
    const invalid = path.join(out, 'invalid-profile.json'); await writeFile(invalid, JSON.stringify({ ...exported, version: 999 })); const previous = await stateOf(page); const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="import"]:visible').click()]); await chooser.setFiles(invalid); await expect(page.locator('#toast')).toContainText('не импортирована'); assert.deepEqual(await stateOf(page), previous);
  });
  await check('Two tabs reject a stale form and preserve both typed text and the authoritative record', async () => {
    await open(page, 'profile'); await fill(page, 'name', 'Несохранённый текст'); const second = await context.newPage(); await second.goto(`${base}/#money`); await open(second, 'finance'); await fill(second, 'amount', '10'); await fill(second, 'category', 'Другая вкладка'); await submit(second);
    await page.locator('#editor-form [type="submit"]').click(); await expect(page.locator('.form-error')).toContainText('другой вкладке'); await expect(page.locator('[name="name"]')).toHaveValue('Несохранённый текст'); assert.notEqual((await stateOf(page)).settings.name, 'Несохранённый текст');
    report.safety.staleForm = true; await page.getByRole('button', { name: 'Закрыть', exact: true }).click(); await second.close();
  });
  await check('Actual IndexedDB abort preserves typed input and profile; retry commits exactly once', async () => {
    await navigate(page, 'journal'); await open(page, 'journal'); await fill(page, 'title', 'После отказа'); await fill(page, 'body', 'Этот текст должен сохраниться'); const previous = await stateOf(page);
    await page.evaluate(() => { const original = IDBObjectStore.prototype.put; let fail = true; IDBObjectStore.prototype.put = function (...args) { const result = original.apply(this, args); if (fail && this.name === 'profiles') { fail = false; this.transaction.abort(); } return result; }; });
    await page.locator('#editor-form [type="submit"]').click(); await expect(page.locator('.form-error')).toContainText('не смог сохранить'); await expect(page.locator('[name="body"]')).toHaveValue('Этот текст должен сохраниться'); assert.deepEqual(await stateOf(page), previous);
    await submit(page); assert.equal((await stateOf(page)).journal.filter(x => x.title === 'После отказа').length, 1); report.safety.nativeAbortAndRetry = true;
  });
  const visual = await newContext(); const preview = await visual.newPage(); await preview.goto(base); await preview.getByRole('button', { name: 'Посмотреть демо-профиль' }).click(); await expect(preview.locator('.demo-banner')).toBeVisible(); await expect(preview.locator('#toast')).toBeHidden({timeout:5000});
  await check('All13 populated screens fit320/390/768/1440 with reduced motion and labelled controls', async () => {
    for (const width of [1440, 768, 390, 320]) {
      await preview.setViewportSize({ width, height: width < 500 ? 844 : 1000 });
      for (const route of ['today', 'plan', 'trackers', 'reviews', 'analytics', 'more', 'goals', 'workouts', 'food', 'money', 'journal', 'vision', 'settings']) {
        await preview.goto(`${base}/#${route}`); await expect(preview.locator('#main')).toBeVisible(); await preview.evaluate(() => document.fonts.ready);
        const view = await preview.evaluate(() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth, unnamed: [...document.querySelectorAll('button')].filter(x => x.getBoundingClientRect().width && !(x.textContent.trim() || x.getAttribute('aria-label'))).length, shortControls: [...document.querySelectorAll('button')].filter(x => x.getBoundingClientRect().width && !x.disabled && x.getBoundingClientRect().height < 43).map(x => ({text:x.textContent.trim().slice(0,40),height:x.getBoundingClientRect().height})) }));
        assert.ok(view.document <= width + 1, `${route} overflows${width}: ${view.document}`); assert.equal(view.unnamed, 0, `${route} unnamed button`);
        assert.deepEqual(view.shortControls, [], `${route} short controls at${width}`);
        const filename = `${width}-${route}.png`; await preview.screenshot({ path: path.join(out, filename), fullPage: true }); report.views.push({ route, width, ...view, screenshot: filename });
      }
    }
  });
  await check('Cached app opens offline with its local profile', async () => {
    const offline = await newContext({ serviceWorkers: 'allow' }); const tab = await offline.newPage(); await tab.goto(base); await tab.getByRole('button', { name: 'Посмотреть демо-профиль' }).click(); await tab.evaluate(() => navigator.serviceWorker.ready); await tab.reload(); await expect(tab.locator('#main')).toBeVisible(); await offline.setOffline(true); await tab.reload(); await expect(tab.locator('.demo-banner')).toBeVisible(); await offline.setOffline(false); report.safety.offlineShell = true;
  });
  assert.deepEqual(report.pageErrors, []); assert.deepEqual(report.externalRequests, []);
  await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  process.stdout.write(`PASS ${report.checks.length} browser scenarios; ${report.views.length} views; no page errors or external requests\n`);
} catch (error) {
  report.failure = error.stack; await writeFile(path.join(out, 'report.json'), JSON.stringify(report, null, 2)); if (page) await page.screenshot({ path: path.join(out, 'failure.png'), fullPage: true }).catch(() => {}); throw error;
} finally {
  for (const context of contexts) await context.close(); await browser.close(); await new Promise(resolve => server.close(resolve));
}
