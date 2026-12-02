import { test, expect } from '@playwright/test';
import { initialState, STORAGE_KEY, exportBackup, parseBackup } from '../dist/state.mjs';
import { LEARNING_KEY } from '../dist/learning-core.mjs';
import { readFile } from 'node:fs/promises';

const entry = '/site/rpg/';
const immutable = 'js-immutable-updates';

async function campaign(page, suffix = '') {
  await page.goto(entry + suffix + (suffix.includes('#') ? '' : '#learning'));
  await expect(page.getByRole('heading', { name: 'Кампания', exact: true })).toBeVisible();
}

test('единый вход, учебный материал, возврат и мобильный экран', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await campaign(page);
  await expect(page.locator('[data-learning-continue]')).toBeVisible();
  const lesson = page.locator(`a[href*="lessons/${immutable}/index.html"]`).first();
  await lesson.click();
  await expect(page.locator('html')).toHaveAttribute('data-rpg-context', /.+/);
  await expect(page.locator('h1')).toContainText('Изменение одной задачи');
  await page.screenshot({ path: 'artifacts/learning-lesson-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'artifacts/learning-lesson-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (!await page.locator('[data-front-game-return]').isVisible()) await page.locator('[data-front-menu-toggle]').click();
  await page.locator('[data-front-game-return]').click();
  await expect(page.locator('[data-learning-continue]')).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: 'artifacts/learning-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'artifacts/learning-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const width of [320, 768, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('выбор по ID, черновик и шаг сохраняются после reload и возврата', async ({ page }) => {
  await campaign(page);
  await page.locator('[data-learning-case="http-race-cancel"]').click();
  await page.locator('#learning-draft').fill('Сначала медленный первый ответ, затем быстрый второй.');
  await page.getByRole('button', { name: 'Сохранить черновик', exact: true }).click();
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key)).cases['http-race-cancel'].draft, LEARNING_KEY)).toContain('медленный');
  await page.reload();
  await expect(page.locator('#learning-draft')).toHaveValue('Сначала медленный первый ответ, затем быстрый второй.');
  await page.locator('[data-learning-launch="practice"]').click();
  await expect(page).toHaveURL(/http-crud-contract.*#fe-practice/);
  await page.locator('[data-front-game-return]').click();
  await expect(page.locator('[data-learning-continue]')).toHaveAttribute('href', /http-crud-contract.*#fe-practice/);
  await page.reload();
  await expect(page.locator('[data-learning-continue]')).toHaveAttribute('href', /http-crud-contract.*#fe-practice/);
  await page.locator('[data-learning-continue]').click();
  await page.getByRole('link', { name: 'Отчёт проверки', exact: true }).click();
  await page.locator('[data-front-game-return]').click();
  await expect(page.locator('[data-learning-continue]')).toHaveAttribute('href', /http-crud-contract.*#fe-report/);
});

test('карточки открывают нужную тему, запрос ИИ содержит условие и черновик', async ({ page }) => {
  await campaign(page);
  await page.locator('#learning-draft').fill('Проверяю, сохраняется ли исходный массив.');
  await page.getByText('Посмотреть запрос перед копированием', { exact: true }).click();
  await expect(page.locator('#learning-hint-text')).toContainText('Условие:');
  await expect(page.locator('#learning-hint-text')).toContainText('сохраняется ли исходный массив');
  await page.getByRole('link', { name: 'Карточки и проверка через неделю', exact: true }).click();
  await expect(page).toHaveURL(/study\/practice\/index.html\?lesson=js-immutable-updates/);
  await expect(page.locator('html')).toHaveAttribute('data-rpg-context', 'js-immutable-updates');
  await page.screenshot({ path: 'artifacts/learning-cards.png', fullPage: true });
  await page.locator('[data-front-game-return]').click();
  await expect(page.locator('[data-learning-continue]')).toHaveAttribute('href', /#fe-report/);
});

test('сохранённый черновик обновляется из другой вкладки', async ({ page, context }) => {
  await campaign(page);
  await page.locator('#learning-draft').fill('Первая гипотеза');
  await page.getByRole('button', { name: 'Сохранить черновик', exact: true }).click();
  await expect.poll(() => page.evaluate(key => JSON.parse(localStorage.getItem(key)).cases['js-immutable-updates'].draft, LEARNING_KEY)).toBe('Первая гипотеза');
  const second = await context.newPage();
  await campaign(second);
  await second.locator('#learning-draft').fill('Проверенная гипотеза из второй вкладки');
  await second.getByRole('button', { name: 'Сохранить черновик', exact: true }).click();
  await expect(page.locator('#learning-draft')).toHaveValue('Проверенная гипотеза из второй вкладки');
  await page.getByRole('button', { name: 'Сохранить черновик', exact: true }).click();
  await expect(second.locator('#learning-draft')).toHaveValue('Проверенная гипотеза из второй вкладки');
});

test('копия кампании проходит предпросмотр, восстановление и отказ ошибочного файла', async ({ page }) => {
  await campaign(page);
  await expect(page.locator('[data-learning-continue]')).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Скачать копию кампании', exact: true }).click();
  const download = await downloadPromise;
  const bytes = await readFile(await download.path());
  await page.locator('[data-learning-case="ts-unknown-boundary"]').click();
  await page.getByRole('button', { name: 'Восстановить кампанию', exact: true }).click();
  await page.locator('#learning-backup-file').setInputFiles({ name: 'campaign.json', mimeType: 'application/json', buffer: bytes });
  await page.getByRole('button', { name: 'Проверить копию', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Копия проверена', exact: true })).toBeVisible();
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)).selectedCaseId, LEARNING_KEY)).toBe('ts-unknown-boundary');
  await page.getByRole('button', { name: 'Подтвердить восстановление', exact: true }).click();
  await expect(page.locator('[data-learning-case="js-immutable-updates"]')).toHaveAttribute('aria-pressed', 'true');
  const before = await page.evaluate(key => localStorage.getItem(key), LEARNING_KEY);
  await page.getByRole('button', { name: 'Восстановить кампанию', exact: true }).click();
  await page.locator('#learning-backup-file').setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{"wrong":true}') });
  await page.getByRole('button', { name: 'Проверить копию', exact: true }).click();
  await expect(page.locator('#learning-import-error')).not.toBeEmpty();
  expect(await page.evaluate(key => localStorage.getItem(key), LEARNING_KEY)).toBe(before);
});

test('проверенный отчёт отражается в кампании один раз после возврата и двух вкладок', async ({ page, context }) => {
  await campaign(page);
  const course = await page.evaluate(() => window.BAT_FRONTEND);
  const assignment = course.assignments.find(item => item.id === 'js-data');
  const report = {
    schemaVersion: 1, courseId: course.courseId, assignmentId: assignment.id,
    assignmentRevision: assignment.revision, generatedAt: new Date().toISOString(), mode: 'student',
    checks: assignment.checks.map(check => ({ id: check.id, status: 'passed' })),
  };
  const reportPage = `/site/frontend/lessons/js-this-prototypes/index.html?rpgCase=${immutable}`;
  await page.goto(reportPage);
  await page.locator('[data-report-input]').setInputFiles({ name: 'js-data.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(report)) });
  await expect(page.locator('[data-report-message]')).not.toBeEmpty();
  await page.locator('[data-front-game-return]').click();
  await expect.poll(() => page.evaluate(key => Object.keys(JSON.parse(localStorage.getItem(key) || '{}').rewards || {}).length, LEARNING_KEY)).toBe(1);
  const second = await context.newPage();
  await campaign(second);
  await page.reload();
  await expect.poll(() => second.evaluate(key => Object.keys(JSON.parse(localStorage.getItem(key)).rewards).length, LEARNING_KEY)).toBe(1);
  await page.goto(reportPage);
  await page.locator('[data-report-input]').setInputFiles({ name: 'same.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(report)) });
  await page.locator('[data-front-game-return]').click();
  await expect.poll(() => page.evaluate(key => Object.keys(JSON.parse(localStorage.getItem(key)).rewards).length, LEARNING_KEY)).toBe(1);
});

test('эталон и устаревший отчёт оставляют дело без награды', async ({ page }) => {
  await campaign(page);
  const course = await page.evaluate(() => window.BAT_FRONTEND);
  const assignment = course.assignments.find(item => item.id === 'async-http');
  const report = {
    schemaVersion: 1, courseId: course.courseId, assignmentId: assignment.id,
    assignmentRevision: assignment.revision, generatedAt: new Date().toISOString(), mode: 'reference',
    checks: assignment.checks.map(check => ({ id: check.id, status: 'passed' })),
  };
  const path = '/site/frontend/lessons/http-crud-contract/index.html?rpgCase=http-race-cancel';
  await page.goto(path);
  await page.locator('[data-report-input]').setInputFiles({ name: 'reference.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(report)) });
  await page.locator('[data-front-game-return]').click();
  expect(await page.evaluate(key => Object.keys(JSON.parse(localStorage.getItem(key) || '{}').rewards || {}).length, LEARNING_KEY)).toBe(0);
  await page.goto(path);
  await page.locator('[data-report-input]').setInputFiles({ name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...report, mode: 'student', assignmentRevision: 1 })) });
  await expect(page.locator('[data-report-message]')).toContainText('Версия задания изменилась');
  await page.locator('[data-front-game-return]').click();
  expect(await page.evaluate(key => Object.keys(JSON.parse(localStorage.getItem(key) || '{}').rewards || {}).length, LEARNING_KEY)).toBe(0);
});

test('совместимость RPG-профиля и разделение origin сохранений', async ({ page }) => {
  const profile = initialState();
  const backup = exportBackup(profile);
  expect(parseBackup(backup).ok).toBe(true);
  await page.addInitScript(({ key, value }) => localStorage.setItem(key, value), { key: STORAGE_KEY, value: JSON.stringify(profile) });
  await campaign(page);
  await page.getByRole('button', { name: 'Персонаж', exact: true }).click();
  await expect(page.locator('h1')).toHaveText('Твой персонаж');
  expect(await page.evaluate(key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY)).toEqual(profile);
});
