import { test, expect } from '@playwright/test';

const school = '/site/front/';
const lessonPath = '/site/frontend/lessons/js-immutable-updates/index.html?front=1';

test('Фронт открывается из общей игры самостоятельным разделом', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/site/rpg/');
  await expect(page.locator('#engineering-title')).toHaveText('Проверенные работы');
  await page.getByRole('link', { name: 'Фронт', exact: true }).click();
  await expect(page).toHaveURL(/\/site\/front\/$/);
  await expect(page.getByRole('heading', { name: 'Твой учебный маршрут', exact: true })).toBeVisible();
  await expect(page.locator('[data-front-continue]')).toBeVisible();
  await page.screenshot({ path: 'artifacts/front-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'artifacts/front-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('библиотека находит урок и открывает подробный архив', async ({ page }) => {
  await page.goto(school + '#library');
  await page.getByLabel('Найти тему или материал').fill('мутации');
  await expect(page.locator('[data-front-lesson="js-immutable-updates"]')).toBeVisible();
  await page.locator('[data-front-lesson="js-immutable-updates"]').click();
  await expect(page.locator('[data-front-shell]')).toBeVisible();
  await expect(page.locator('h1')).toContainText('Изменение одной задачи');
  await page.locator('[data-front-work-return]').click();
  await expect(page).toHaveURL(/\/site\/front\/\?lesson=js-immutable-updates/);
  await page.goto(school + '#library');
  await page.getByRole('button', { name: 'Подробный архив', exact: true }).click();
  await page.getByLabel('Найти тему или материал').fill('замыкания');
  await expect(page.locator('.front-archive-row').first()).toBeVisible();
  await expect(page.locator('.front-archive-row').first()).toContainText(/Сохранён полный материал|Сохранено превью/);
});

test('учебный материал сохраняет действия и общий вид на desktop и mobile', async ({ page }) => {
  await page.goto(lessonPath);
  await expect(page.locator('html')).toHaveAttribute('data-engineering-school', '');
  await expect(page.locator('[data-front-shell]')).toBeVisible();
  await page.getByLabel('Прочитал и могу пересказать основную идею', { exact: true }).check();
  await page.reload();
  await expect(page.getByLabel('Прочитал и могу пересказать основную идею', { exact: true })).toBeChecked();
  await page.screenshot({ path: 'artifacts/front-lesson-desktop.png', fullPage: true });
  for (const width of [390, 320, 768, 1024]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-front-menu-toggle]').click();
  await expect(page.locator('[data-front-sidebar]')).toBeVisible();
  await page.screenshot({ path: 'artifacts/front-lesson-mobile.png', fullPage: true });
});

test('общая оболочка доступна в исходном архиве, каталоге, настройках и карточках', async ({ page }) => {
  const paths = ['pages/l/03-js/03-objects-arrays-prototypes/index.html', 'pages/catalog/index.html', 'pages/settings/index.html', 'pages/notes/index.html', 'pages/graph/index.html', 'frontend/study/practice/index.html', 'access-report.html'];
  for (const path of paths) {
    await page.goto('/site/' + path);
    await expect(page.locator('[data-front-shell]')).toBeVisible();
    await expect(page.locator('[data-front-game-return]')).toHaveAttribute('href', /\/site\/rpg\/#home/);
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(() => [...document.querySelectorAll('body *')].filter(element => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.right > innerWidth + 1;
    }).slice(0, 8).map(element => ({ tag: element.tagName, class: element.className, right: element.getBoundingClientRect().right })));
    await page.screenshot({ path: 'artifacts/front-archive-mobile.png', fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path + JSON.stringify(overflow)).toBe(true);
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  await page.goto('/site/pages/catalog/index.html');
  await page.screenshot({ path: 'artifacts/front-catalog.png', fullPage: true });
  await page.locator('[data-front-search]').click();
  await expect(page.locator('.local-search')).toBeVisible();
  await page.locator('.local-search-input').fill('замыкание');
  await expect(page.locator('#local-search-results')).not.toBeEmpty();
});

test('результат из школы появляется контрольной точкой общей игры', async ({ page }) => {
  await page.goto(school + '?lesson=js-this-prototypes#report');
  const course = await page.evaluate(() => window.BAT_FRONTEND);
  const assignment = course.assignments.find(item => item.id === 'js-data');
  const report = { schemaVersion: 1, courseId: course.courseId, assignmentId: assignment.id,
    assignmentRevision: assignment.revision, generatedAt: new Date().toISOString(), mode: 'student',
    checks: assignment.checks.map(check => ({ id: check.id, status: 'passed' })) };
  await page.locator('a[href*="js-this-prototypes"][href*="fe-report"]').first().click();
  await page.locator('[data-report-input]').setInputFiles({ name: 'student.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(report)) });
  await expect(page.locator('[data-report-message]')).not.toBeEmpty();
  await page.locator('[data-front-game-return]').click();
  await expect(page.locator('.engineering-count')).toContainText('1');
  await expect(page.locator('.engineering-results')).toContainText(assignment.title);
  await page.reload();
  await expect(page.locator('.engineering-results li')).toHaveCount(1);
});
