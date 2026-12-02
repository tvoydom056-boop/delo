import { test, expect } from '@playwright/test';

const catalog = '/site/pages/catalog/index.html';
const databases = '/site/pages/r/10-databases/index.html';
const courseEntry = (page, id) => page.locator('[data-catalog-entry]').filter({ has: page.locator(`[data-save-course="${id}"]`) });

test('каталог показывает все 45 курсов и честную полноту локальных материалов', async ({ page }) => {
  await page.goto(catalog);
  await expect(page.locator('[data-catalog-entry]')).toHaveCount(45);
  await expect(courseEntry(page, '18-workshops')).toBeVisible();
  await expect(courseEntry(page, '24-microservices')).toBeVisible();
  await expect(courseEntry(page, '10-databases')).toHaveAttribute('data-access', 'full');
  await expect(courseEntry(page, '45-python-backend')).toHaveAttribute('data-access', 'preview');
  await expect(courseEntry(page, '10-databases').locator('.catalog-access')).not.toContainText('После регистрации');
  await expect(courseEntry(page, '45-python-backend').locator('.catalog-access')).not.toContainText('₽');
  await page.screenshot({ path: 'artifacts/design-catalog-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'artifacts/design-catalog-mobile.png' });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('поиск, дополнительные фильтры и сброс работают на добавленных курсах', async ({ page }) => {
  await page.goto(catalog);
  await page.locator('[data-catalog-form] [name="q"]').fill('Микросервисы');
  await expect(courseEntry(page, '24-microservices')).toBeVisible();
  await page.locator('[data-catalog-form] [name="q"]').fill('');
  const access = page.locator('[data-catalog-form] [name="access"]');
  if (!await access.isVisible()) await page.locator('.front-catalog-advanced > summary').click();
  await access.selectOption('preview');
  await expect(courseEntry(page, '45-python-backend')).toBeVisible();
  await expect(courseEntry(page, '10-databases')).toBeHidden();
  await access.selectOption('');
  await page.locator('[data-catalog-form] [name="q"]').fill('zz-no-such-course-91827');
  await expect(page.locator('[data-catalog-empty]')).toBeVisible();
  await page.locator('[data-catalog-reset]:visible').first().click();
  await expect(page.locator('[data-catalog-entry]:visible')).toHaveCount(45);
});

test('фильтры частей БД меняют видимые группы и возвращают полную программу', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(databases);
  const sections = page.locator('.section-cluster[data-clusters]');
  await expect(sections).toHaveCount(26);
  await page.locator('[data-cluster]').nth(1).click();
  await expect(page.locator('[data-cluster]').nth(1)).toHaveAttribute('aria-pressed', 'true');
  const filtered = await page.locator('.section-cluster[data-clusters]:visible').count();
  expect(filtered).toBeGreaterThan(0);
  expect(filtered).toBeLessThan(26);
  await page.locator('[data-cluster]').first().click();
  await expect(page.locator('.section-cluster[data-clusters]:visible')).toHaveCount(26);
  await expect(page.locator('[data-clusters][hidden]')).toHaveCount(0);
  await page.screenshot({ path: 'artifacts/design-databases-desktop.png' });
  for (const width of [1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: 'artifacts/design-databases-mobile.png' });
  expect(errors).toEqual([]);
});

test('сохранение курса и его состояние переживают новый интерфейс и reload', async ({ page }) => {
  await page.goto(catalog);
  const save = courseEntry(page, '18-workshops').locator('[data-save-course]');
  await save.click();
  await expect(save).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(courseEntry(page, '18-workshops').locator('[data-save-course]')).toHaveAttribute('aria-pressed', 'true');
  await courseEntry(page, '18-workshops').locator('.catalog-row').click();
  await expect(page.locator('[data-save-course="18-workshops"]')).toHaveAttribute('aria-pressed', 'true');
});

test('ключевые подписи, статусы и выбранные фильтры имеют читаемый контраст', async ({ page }, testInfo) => {
  const measurements = [];
  for (const [path, selectors] of [
    [catalog, ['.catalog-title', '.catalog-access', '.catalog-direction input:checked + span', '.front-archive-link[aria-current]']],
    [databases, ['.level-chip', '.section-filter button[aria-pressed="true"]', '.front-course-overview']],
  ]) {
    await page.goto(path);
    for (const selector of selectors) {
      const readings = await page.locator(selector).evaluateAll(elements => {
        const rgb = color => (color.match(/[\d.]+/g) || []).map(Number);
        const over = (fg, bg) => {
          const alpha = fg.length > 3 ? fg[3] : 1;
          return fg.slice(0, 3).map((value, index) => value * alpha + bg[index] * (1 - alpha));
        };
        const luminance = color => color.map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4).reduce((sum, value, index) => sum + value * [.2126, .7152, .0722][index], 0);
        return elements.filter(element => element.getClientRects().length).map(element => {
          const ancestors = [];
          for (let parent = element; parent; parent = parent.parentElement) ancestors.push(parent);
          const background = ancestors.reverse().reduce((color, parent) => over(rgb(getComputedStyle(parent).backgroundColor), color), [255, 255, 255]);
          const foreground = over(rgb(getComputedStyle(element).color), background);
          const levels = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
          return { text: element.textContent.trim().slice(0, 80), ratio: (levels[0] + .05) / (levels[1] + .05) };
        });
      });
      expect(readings.length, selector).toBeGreaterThan(0);
      for (const reading of readings) expect(reading.ratio, `${selector}: ${reading.text}`).toBeGreaterThanOrEqual(4.5);
      measurements.push({ path, selector, minimum: Math.min(...readings.map(reading => reading.ratio)) });
    }
  }
  await testInfo.attach('text-contrast', { body: JSON.stringify(measurements, null, 2), contentType: 'application/json' });
});
