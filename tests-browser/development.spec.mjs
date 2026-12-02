import { test, expect } from '@playwright/test';
import { initialState, transition, validState, STORAGE_KEY, BACKUP_KEY, ROUTES, dayKey, skillXp, totalXp, developmentPoints, chapterProgress } from '../dist/state.mjs';

const now = new Date();
const note = 'Сохранил наблюдаемый результат и проверил его по выбранным критериям.';
const baseVariant = 'Подготовить план небольшого интерфейса с зависимостями и первым шагом.';
const repeatVariant = 'Подготовить новый план страницы настроек с ограничением времени.';
const screen = page => page.locator('.development-screen');
const inspector = page => page.locator('.development-inspector');
const nodeById = (page, id) => page.locator('[data-action="development-node"][data-node="' + id + '"]');
const stateFrom = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
const rawFrom = page => page.evaluate(key => localStorage.getItem(key), STORAGE_KEY);

function act(state, action, at = now) {
  const result = transition(state, action, at);
  expect(result.ok, result.message).toBe(true);
  expect(validState(result.state)).toBe(true);
  return result.state;
}
function attempt(id, chapterId, stage, routeId = 'organize') {
  return { type: 'save-attempt', id, chapterId, stage, variant: stage === 'baseline' ? baseVariant : repeatVariant, note, url: '', difficulty: 'standard', help: 'none', criteria: ROUTES.find(route => route.id === routeId).criteria.map(() => 'done') };
}
function chapterFixture(at = now) {
  return act(initialState(at), { type: 'start-chapter', id: 'development-chapter', routeId: 'organize', goal: 'Проверить реальный путь развития' }, at);
}
async function seed(page, state) {
  expect(validState(state)).toBe(true);
  await page.addInitScript(({ key, state }) => {
    if (sessionStorage.getItem('development-regression-seeded')) return;
    localStorage.setItem(key, JSON.stringify(state));
    sessionStorage.setItem('development-regression-seeded', 'yes');
  }, { key: STORAGE_KEY, state });
}
async function openDevelopment(page) {
  await page.goto('/#path', { waitUntil: 'domcontentloaded' });
  await expect(screen(page)).toBeVisible();
}
async function reveal(control) {
  for (const details of await control.locator('xpath=ancestor::details').all()) {
    if (!await details.evaluate(element => element.open)) await details.locator(':scope > summary').click();
  }
}
async function chooseNode(page, id) {
  const control = nodeById(page, id);
  await reveal(control);
  await control.click();
  await expect(nodeById(page, id)).toHaveAttribute('aria-pressed', 'true');
}
async function submitAttempt(page, variant) {
  await expect(page.locator('#attempt-form')).toBeVisible();
  await page.locator('#attempt-variant').fill(variant);
  for (const select of await page.locator('#attempt-form [name^="criterion-"]').all()) await select.selectOption('done');
  await page.locator('#attempt-note').fill(note);
  await page.locator('#attempt-form button[type="submit"]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
}
async function completeTask(page, taskId, { timer = false } = {}) {
  await chooseNode(page, 'task:' + taskId);
  if (timer) {
    const before = await rawFrom(page);
    await inspector(page).locator('[data-action="development-practice"]').click();
    await expect(page.locator('#timer-value')).toBeVisible();
    await page.locator('[data-action="pause-timer"]').click();
    expect(await rawFrom(page)).toBe(before);
    await page.locator('[data-action="finish-practice"]').click();
  } else await inspector(page).locator('[data-action="development-complete"]').click();
  await expect(page.locator('#completion-form')).toBeVisible();
  await expect(page.locator('#completion-form')).toHaveAttribute('data-task', taskId);
  await page.locator('#completion-minutes').fill('8');
  await page.locator('#completion-note').fill('Результат практики сохранён из экрана развития.');
  await page.locator('#completion-next').fill('Продолжить со следующего действия');
  await page.locator('#completion-form button[type="submit"]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
}
async function navigate(page, target) {
  const control = page.locator('[data-action="navigate"][data-page="' + target + '"]').first();
  await reveal(control);
  await control.click();
  await expect(page).toHaveURL(new RegExp('#' + target + '$'));
}

test('новое дело показывает настоящие нули; выбор навыка и навигация не изменяют сохранение', async ({ page }) => {
  await seed(page, initialState(now));
  await openDevelopment(page);
  const saved = await rawFrom(page);
  await expect(screen(page).locator('[data-action="development-skill"]')).toHaveCount(4);
  for (const [id, title] of [['attention', 'Внимание'], ['communication', 'Общение'], ['craft', 'Мастерство'], ['body', 'Тело']]) {
    const control = screen(page).locator('[data-action="development-skill"][data-skill="' + id + '"]');
    await expect(control).toContainText(title);
    await control.click();
    await expect(control).toHaveAttribute('aria-pressed', 'true');
    expect(await rawFrom(page)).toBe(saved);
  }
  expect(totalXp(await stateFrom(page))).toBe(0);
  expect(developmentPoints(await stateFrom(page))).toBe(0);
  await expect(screen(page)).toContainText('0 XP');
  await expect(screen(page)).not.toContainText('Уровень 2');
  await navigate(page, 'home');
  await navigate(page, 'path');
  expect(await rawFrom(page)).toBe(saved);
});

test('глава проходит исходную работу, три практики, новую работу и разбор через прежние формы', async ({ page }) => {
  await seed(page, initialState(now));
  await openDevelopment(page);
  await screen(page).locator('[data-action="start-chapter"][data-route="organize"]').first().click();
  await page.locator('#chapter-goal').fill('Собрать настоящую главу через экран развития');
  await page.locator('#chapter-form button[type="submit"]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  let state = await stateFrom(page);
  const chapter = state.chapters.find(item => item.routeId === 'organize');
  expect(chapterProgress(state, chapter).nextStep).toBe('baseline');
  expect(totalXp(state)).toBe(0);
  await chooseNode(page, 'baseline');
  await inspector(page).locator('[data-action="open-attempt"][data-stage="baseline"]').click();
  await submitAttempt(page, baseVariant);
  state = await stateFrom(page);
  expect(chapterProgress(state, chapter.id).nextStep).toBe('practice');
  expect(totalXp(state)).toBe(0);
  const tasks = state.tasks.filter(task => task.chapterId === chapter.id);
  expect(tasks).toHaveLength(3);
  for (const [index, task] of tasks.entries()) await completeTask(page, task.id, { timer: index === 0 });
  state = await stateFrom(page);
  const earned = tasks.reduce((sum, task) => sum + task.xp, 0);
  expect(totalXp(state)).toBe(earned);
  expect(skillXp(state, 'attention')).toBe(earned);
  expect(skillXp(state, 'body')).toBe(0);
  expect(state.completions.filter(entry => entry.chapterId === chapter.id)).toHaveLength(3);
  expect(state.journal.filter(entry => entry.completionKey)).toHaveLength(3);
  expect(chapterProgress(state, chapter.id).nextStep).toBe('repeat');
  await page.reload();
  await expect(screen(page)).toBeVisible();
  expect(totalXp(await stateFrom(page))).toBe(earned);
  await chooseNode(page, 'repeat');
  await inspector(page).locator('[data-action="open-attempt"][data-stage="repeat"]').click();
  await submitAttempt(page, repeatVariant);
  expect(chapterProgress(await stateFrom(page), chapter.id).nextStep).toBe('review');
  await chooseNode(page, 'review');
  await inspector(page).locator('[data-action="finish-chapter"]').click();
  await page.locator('#review-note').fill('Сравнил две работы, сохранил результат и увидел конкретный следующий шаг.');
  await page.locator('#review-next').fill('Собрать следующий небольшой экран');
  await page.locator('#review-form button[type="submit"]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  state = await stateFrom(page);
  expect(chapterProgress(state, chapter.id).complete).toBe(true);
  expect(developmentPoints(state)).toBe(1);
  expect(totalXp(state)).toBe(earned);
  await page.reload();
  await expect(screen(page)).toBeVisible();
  expect(developmentPoints(await stateFrom(page))).toBe(1);
  await chooseNode(page, 'baseline');
  await inspector(page).locator('[data-action="view-attempt"]').click();
  await expect(page.locator('#dialog')).toContainText(baseVariant);
  await page.locator('[data-action="close-dialog"]').click();
  await chooseNode(page, 'task:' + tasks[0].id);
  await inspector(page).locator('[data-action="practice-day"]').click();
  await expect(page).toHaveURL(/#journal$/);
  await expect(page.locator('#main')).toContainText('Результат практики сохранён из экрана развития.');
  await navigate(page, 'practice');
  await page.locator('[data-action="toggle-task"][data-task="' + tasks[0].id + '"][data-intent="undo"]').click();
  state = await stateFrom(page);
  expect(totalXp(state)).toBe(earned - tasks[0].xp);
  expect(developmentPoints(state)).toBe(1);
  expect(chapterProgress(state, chapter.id).complete).toBe(true);
  expect(chapterProgress(state, chapter.id).practices).toHaveLength(3);
  await navigate(page, 'path');
  await chooseNode(page, 'review');
  await inspector(page).locator('[data-action="view-review"]').click();
  await expect(page.locator('#dialog')).toContainText('Сравнил две работы');
  expect(validState(await stateFrom(page))).toBe(true);
});

test('заблокированные этапы не открывают формы и не меняют прогресс; undo до разбора закрывает новую работу', async ({ page }) => {
  const fixture = chapterFixture();
  await seed(page, fixture);
  await openDevelopment(page);
  const original = await rawFrom(page);
  for (const id of ['repeat', 'review', 'task:development-chapter:practice:1']) {
    await chooseNode(page, id);
    await expect(nodeById(page, id)).toHaveAttribute('data-state', 'locked');
    await expect(inspector(page).locator('[data-action="open-attempt"]:enabled, [data-action="finish-chapter"]:enabled, [data-action="development-complete"]:enabled, [data-action="development-practice"]:enabled')).toHaveCount(0);
    expect(await rawFrom(page)).toBe(original);
  }
  await chooseNode(page, 'baseline');
  await inspector(page).locator('[data-action="open-attempt"]').click();
  await submitAttempt(page, baseVariant);
  const tasks = (await stateFrom(page)).tasks.filter(task => task.chapterId === 'development-chapter');
  for (const task of tasks) await completeTask(page, task.id);
  await chooseNode(page, 'repeat');
  await expect(nodeById(page, 'repeat')).toHaveAttribute('data-state', 'available');
  await navigate(page, 'practice');
  await page.locator('[data-action="toggle-task"][data-task="' + tasks[0].id + '"][data-intent="undo"]').click();
  await navigate(page, 'path');
  await chooseNode(page, 'repeat');
  await expect(nodeById(page, 'repeat')).toHaveAttribute('data-state', 'locked');
  expect(chapterProgress(await stateFrom(page), 'development-chapter').nextStep).toBe('practice');
});

test('Тело использует настоящие личные задания без выдуманной главы', async ({ page }) => {
  await seed(page, initialState(now));
  await openDevelopment(page);
  await screen(page).locator('[data-action="development-skill"][data-skill="body"]').click();
  await expect(screen(page).locator('[data-action="start-chapter"]')).toHaveCount(0);
  await screen(page).locator('[data-action="add-task"]').first().click();
  await page.locator('#task-title').fill('Разминка у окна');
  await page.locator('#task-skill').selectOption('body');
  await page.locator('#task-minutes').fill('10');
  await reveal(page.locator('#task-xp'));
  await page.locator('#task-xp').selectOption('10');
  await page.locator('#task-form button[type="submit"]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  let state = await stateFrom(page);
  const task = state.tasks.find(task => task.title === 'Разминка у окна');
  expect(task.skillId).toBe('body');
  expect(task.routeId).toBeNull();
  expect(task.chapterId).toBeNull();
  expect(state.chapters).toHaveLength(0);
  await completeTask(page, task.id);
  state = await stateFrom(page);
  expect(skillXp(state, 'body')).toBe(10);
  expect(developmentPoints(state)).toBe(0);
  expect(state.chapters).toHaveLength(0);
  await page.reload();
  await screen(page).locator('[data-action="development-skill"][data-skill="body"]').click();
  await chooseNode(page, 'task:' + task.id);
  await expect(inspector(page).locator('.dev-status')).toHaveAttribute('data-state', 'done');
  await expect(inspector(page).locator('[data-action="development-practice"]')).toBeDisabled();
});

test('три завершения одной связанной задачи в разные дни открывают повторную работу', async ({ page }) => {
  const start = new Date(now.getTime() - 5 * 86400000);
  let state = chapterFixture(start);
  state = act(state, attempt('same-baseline', 'development-chapter', 'baseline'), new Date(start.getTime() + 60000));
  const task = state.tasks.find(task => task.chapterId === 'development-chapter');
  for (let day = 1; day <= 3; day++) state = act(state, { type: 'complete', taskId: task.id }, new Date(start.getTime() + day * 86400000));
  expect(chapterProgress(state, 'development-chapter').practiceCount).toBe(3);
  await seed(page, state);
  await openDevelopment(page);
  await chooseNode(page, 'repeat');
  await expect(nodeById(page, 'repeat')).toHaveAttribute('data-state', 'available');
  await expect(inspector(page).locator('[data-action="open-attempt"][data-stage="repeat"]')).toBeEnabled();
  expect(new Set((await stateFrom(page)).completions.map(entry => entry.taskId)).size).toBe(1);
});

test('импорт завершённой главы сохраняет историю снимков после undo и удаления шаблона задания', async ({ page }) => {
  const start = new Date(now.getTime() - 3 * 86400000);
  let completed = chapterFixture(start);
  completed = act(completed, attempt('history-baseline', 'development-chapter', 'baseline'), new Date(start.getTime() + 60000));
  const tasks = completed.tasks.filter(task => task.chapterId === 'development-chapter');
  for (const [index, task] of tasks.entries()) completed = act(completed, { type: 'complete', taskId: task.id }, new Date(start.getTime() + (index + 2) * 60000));
  completed = act(completed, attempt('history-repeat', 'development-chapter', 'repeat'), new Date(start.getTime() + 6 * 60000));
  completed = act(completed, { type: 'finish-chapter', chapterId: 'development-chapter', note, nextStep: 'Сохранить историю главы' }, new Date(start.getTime() + 7 * 60000));
  completed = act(completed, { type: 'undo', taskId: tasks[0].id }, new Date(start.getTime() + 8 * 60000));
  completed = act(completed, { type: 'remove-task', taskId: tasks[0].id }, new Date(start.getTime() + 86400000));
  const before = initialState(now);
  await seed(page, before);
  await openDevelopment(page);
  await navigate(page, 'profile');
  await page.locator('.cs-tabs [data-action="character-old-dossier"]').click();
  await reveal(page.locator('[data-action="import-backup"]').first());
  await page.locator('[data-action="import-backup"]').first().click();
  await page.locator('#backup-file').setInputFiles({ name: 'development-history.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'lichnoe-delo', state: completed })) });
  await page.locator('#import-form button[type="submit"]').click();
  await expect(page.locator('[data-action="confirm-import"]')).toBeVisible();
  expect(await stateFrom(page)).toEqual(before);
  await page.locator('[data-action="confirm-import"]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  expect(await stateFrom(page)).toEqual(completed);
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), BACKUP_KEY)).toEqual(before);
  await navigate(page, 'path');
  await chooseNode(page, 'task:' + tasks[0].id);
  await expect(nodeById(page, 'task:' + tasks[0].id)).toHaveAttribute('data-state', 'done');
  await expect(inspector(page)).toContainText(tasks[0].title);
  await expect(inspector(page).locator('[data-action="practice-day"]')).toHaveAttribute('data-day', dayKey(start));
  await chooseNode(page, 'baseline');
  await inspector(page).locator('[data-action="view-attempt"]').click();
  await expect(page.locator('#dialog')).toContainText(baseVariant);
  await page.locator('[data-action="close-dialog"]').click();
  await chooseNode(page, 'review');
  await inspector(page).locator('[data-action="view-review"]').click();
  await expect(page.locator('#dialog')).toContainText(note);
  expect(developmentPoints(await stateFrom(page))).toBe(1);
});

test('спокойный режим скрывает игровые счётчики и оставляет выбор практики доступным', async ({ page }) => {
  const state = act(initialState(now), { type: 'confirm-profile', profile: { goal: 'Спокойная личная практика', primaryRoute: 'organize', secondaryRoute: null, minimumMinutes: 10, weeklyMinutes: 60, gameMode: 'quiet' } });
  await seed(page, state);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openDevelopment(page);
  const saved = await rawFrom(page);
  expect(await screen(page).locator('[data-game-counter]').evaluateAll(elements => elements.every(el => !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden'))).toBe(true);
  await screen(page).locator('[data-action="development-skill"][data-skill="body"]').click();
  await chooseNode(page, 'task:walk');
  await expect(inspector(page).locator('[data-action="development-practice"]')).toBeEnabled();
  expect(await rawFrom(page)).toBe(saved);
});

for (const width of [320, 390, 768, 1440]) {
  test('изображения и дерево не выходят за экран шириной ' + width, async ({ page }) => {
    let state = chapterFixture();
    state = act(state, attempt('layout-baseline', 'development-chapter', 'baseline'));
    await seed(page, state);
    await page.setViewportSize({ width, height: width < 768 ? 844 : 1000 });
    await openDevelopment(page);
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => page.locator('.development-screen img').evaluateAll(images => images.length > 0 && images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    for (const skillId of ['attention', 'communication', 'craft', 'body']) {
      await screen(page).locator('[data-action="development-skill"][data-skill="' + skillId + '"]').click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
    expect(validState(await stateFrom(page))).toBe(true);
  });
}

test('навигация и выбор узлов не вызывают ошибок JavaScript или загрузки спрайтов', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  let state = chapterFixture();
  state = act(state, attempt('errors-baseline', 'development-chapter', 'baseline'));
  await seed(page, state);
  await openDevelopment(page);
  const saved = await rawFrom(page);
  for (const id of ['baseline', ...state.tasks.filter(task => task.chapterId === 'development-chapter').map(task => 'task:' + task.id), 'repeat', 'review']) await chooseNode(page, id);
  await navigate(page, 'home');
  await navigate(page, 'path');
  await expect.poll(() => screen(page).locator('img').evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0))).toBe(true);
  expect(await rawFrom(page)).toBe(saved);
  expect(errors).toEqual([]);
});

test('существующие разделы открываются и возвращаются к развитию без перезаписи личного дела', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await seed(page, initialState(now));
  await openDevelopment(page);
  const saved = await rawFrom(page);
  for (const target of ['home', 'profile', 'path', 'checks', 'journal']) {
    await navigate(page, target);
    await expect(page.locator('#main')).toBeVisible();
    expect(await rawFrom(page)).toBe(saved);
    await navigate(page, 'path');
    await expect(screen(page)).toBeVisible();
  }
  await expect(page.locator('.navigation a.nav-item').filter({ hasText: 'Фронт' })).toHaveAttribute('href', /\/front\//);
  await page.goto('/#learning', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#main')).toBeVisible();
  expect(await rawFrom(page)).toBe(saved);
  await page.goto('/#path', { waitUntil: 'domcontentloaded' });
  await expect(screen(page)).toBeVisible();
  expect(errors).toEqual([]);
});

