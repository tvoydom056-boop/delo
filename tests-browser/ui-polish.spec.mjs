import { test, expect } from '@playwright/test';
import { initialState, transition, validState, STORAGE_KEY, ROUTES } from '../dist/state.mjs';

const widths = [320, 390, 768, 1440];
const sections = ['home', 'profile', 'path', 'checks', 'journal', 'learning'];

function act(state, action) {
  const result = transition(state, action);
  expect(result.ok, result.message).toBe(true);
  expect(validState(result.state)).toBe(true);
  return result.state;
}

function fixture() {
  let state = act(initialState(), { type: 'confirm-profile', profile: { goal: 'Собрать небольшой интерфейс и проверить результат', primaryRoute: 'organize', secondaryRoute: 'research', minimumMinutes: 10, weeklyMinutes: 90, gameMode: 'full' } });
  state = act(state, { type: 'start-chapter', id: 'ui-polish-chapter', routeId: 'organize', goal: 'Проверить читаемость сохранённой работы' });
  return act(state, { type: 'save-attempt', id: 'ui-polish-baseline', chapterId: 'ui-polish-chapter', stage: 'baseline', variant: 'Подготовить небольшой план страницы и выделить первый проверяемый результат.', note: 'Сохранил исходную работу и проверил каждый критерий по наблюдаемому результату.', url: '', difficulty: 'standard', help: 'none', criteria: ROUTES.find(route => route.id === 'organize').criteria.map(() => 'done') });
}

async function seed(page) {
  const state = fixture();
  await page.addInitScript(({ key, state }) => {
    if (sessionStorage.getItem('ui-polish-seeded')) return;
    localStorage.setItem(key, JSON.stringify(state));
    sessionStorage.setItem('ui-polish-seeded', 'yes');
  }, { key: STORAGE_KEY, state });
  await page.route('**/assets/character.glb', route => route.abort());
}

async function open(page, section) {
  await page.goto('/#' + section, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-page', section);
  await page.evaluate(() => document.fonts.ready);
}

async function expectNoPageOverflow(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow, 'Горизонтальная прокрутка должна оставаться внутри календаря, а не страницы').toBeLessThanOrEqual(1);
}

function contrast(foreground, background) {
  const luminance = color => {
    const values = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => value / 255).map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
    return values[0] * .2126 + values[1] * .7152 + values[2] * .0722;
  };
  const a = luminance(foreground), b = luminance(background);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}

for (const width of widths) {
  test(`ширина ${width}: шесть разделов не выходят за экран и не вызывают ошибок`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await seed(page);
    for (const section of sections) {
      await open(page, section);
      await expect(page.locator('#main > .topbar h1')).toBeVisible();
      await expectNoPageOverflow(page);
      if (section === 'profile') {
        const clipped = await page.locator('.character-area, .character-controls button').evaluateAll(controls => controls.flatMap(control => {
          const bounds = control.getBoundingClientRect();
          const style = getComputedStyle(control);
          if (!bounds.width || !bounds.height || style.visibility === 'hidden') return [];
          const walker = document.createTreeWalker(control, NodeFilter.SHOW_TEXT);
          const bad = [];
          while (walker.nextNode()) {
            const node = walker.currentNode;
            if (!node.textContent.trim()) continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            for (const box of range.getClientRects()) if (box.left < bounds.left - 1 || box.right > bounds.right + 1 || box.top < bounds.top - 1 || box.bottom > bounds.bottom + 1) bad.push(node.textContent.trim());
          }
          return bad;
        }));
        expect(clipped, 'Подписи областей персонажа и управления ракурсом должны помещаться в контролах').toEqual([]);
        const color = await page.locator('.profile-grid .character-paper').evaluate(element => getComputedStyle(element).color);
        expect(contrast(color, 'rgb(25, 29, 28)'), 'Тёмное досье должно иметь светлый читаемый текст').toBeGreaterThanOrEqual(4.5);
        const label = await page.locator('.profile-grid .character-paper .demo-label').evaluate(element => getComputedStyle(element).color);
        expect(contrast(label, 'rgb(25, 29, 28)')).toBeGreaterThanOrEqual(4.5);
        const dossier = await page.locator('.profile-grid .character-paper').evaluate(element => ({ paper: element.getBoundingClientRect().width, info: element.querySelector('.character-info').getBoundingClientRect().width }));
        expect(dossier.info, 'Досье использует всю ширину, без пустой колонки старого портрета').toBeGreaterThanOrEqual(dossier.paper - 1);
        const mode = page.locator('.profile-fact').filter({ has: page.locator('[data-action="profile-preview"]') });
        const separation = await mode.evaluate(element => {
          const value = element.querySelector('strong'), button = element.querySelector('.text-button');
          return { gap: button.getBoundingClientRect().top - value.getBoundingClientRect().bottom, display: getComputedStyle(button).display };
        });
        expect(separation.gap).toBeGreaterThanOrEqual(4);
        expect(separation.display).toBe('block');
        await page.screenshot({ path: testInfo.outputPath(`profile-${width}.png`), fullPage: true });
      }
      if (section === 'path') {
        const summaries = await page.locator('.development-screen summary').evaluateAll(elements => elements.map(element => element.getBoundingClientRect().height));
        expect(summaries.length).toBeGreaterThan(0);
        expect(summaries.every(height => height >= 44)).toBe(true);
      }
    }
    expect(errors).toEqual([]);
  });
}

test('светлый диалог показывает критерии с читаемым контрастом и сохраняет видимый клавиатурный фокус', async ({ page }) => {
  await seed(page);
  await open(page, 'path');
  await page.locator('[data-action="development-node"][data-node="baseline"]').click();
  await page.locator('.development-inspector [data-action="view-attempt"]').click();
  await expect(page.locator('#dialog')).toBeVisible();
  const palette = await page.locator('#dialog').evaluate(dialog => ({
    background: getComputedStyle(dialog).backgroundColor,
    labels: [...dialog.querySelectorAll('.rubric-row span')].map(element => getComputedStyle(element).color),
    values: [...dialog.querySelectorAll('.rubric-row strong')].map(element => getComputedStyle(element).color),
  }));
  expect(palette.labels.length).toBeGreaterThan(0);
  for (const color of [...palette.labels, ...palette.values]) expect(contrast(color, palette.background)).toBeGreaterThanOrEqual(4.5);
  await page.keyboard.press('Tab');
  await page.locator('.dialog-close').focus();
  const dialogFocus = await page.locator('.dialog-close').evaluate(element => ({ color: getComputedStyle(element).outlineColor, width: parseFloat(getComputedStyle(element).outlineWidth), visible: element.matches(':focus-visible') }));
  expect(dialogFocus.visible).toBe(true);
  expect(dialogFocus.width).toBeGreaterThanOrEqual(2);
  expect(contrast(dialogFocus.color, palette.background)).toBeGreaterThanOrEqual(4.5);
  await page.locator('.dialog-close').click();
  await open(page, 'home');
  for (const selector of ['.nav-item.active', '.inspector .button[data-action="practice"]']) {
    const control = page.locator(selector).first();
    await page.keyboard.press('Tab');
    await control.focus();
    const focus = await control.evaluate(element => ({ visible: element.matches(':focus-visible'), clip: getComputedStyle(element).clipPath, width: parseFloat(getComputedStyle(element).outlineWidth) }));
    expect(focus.visible).toBe(true);
    expect(focus.clip).toBe('none');
    expect(focus.width).toBeGreaterThanOrEqual(2);
  }
});

test.describe('мобильные дни журнала и этапы маршрутов', () => {
  test.use({ hasTouch: true, isMobile: true });
  for (const width of [320, 390]) {
    test(`ширина ${width}: касание дня сохраняет выбор видимым без изменения прогресса`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      await seed(page);
      await open(page, 'journal');
      await expect(page.locator('.heat-cell')).toHaveCount(84);
      const layout = await page.locator('.heatmap').evaluate(grid => {
        const cells = [...grid.children].map(cell => cell.getBoundingClientRect());
        const style = getComputedStyle(grid);
        return { columns: style.gridTemplateColumns.split(' ').length, rows: style.gridTemplateRows.split(' ').length, size: cells.map(box => [box.width, box.height]), clientWidth: grid.clientWidth, scrollWidth: grid.scrollWidth, overflow: style.overflowX };
      });
      expect(layout.columns).toBe(12);
      expect(layout.rows).toBe(7);
      expect(layout.size.every(([w, h]) => w >= 44 && h >= 44 && Math.abs(w - h) < 1)).toBe(true);
      expect(layout.scrollWidth).toBeGreaterThan(layout.clientWidth);
      expect(['auto', 'scroll']).toContain(layout.overflow);
      await expectNoPageOverflow(page);
      const before = await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY);
      for (const index of [0, 83, 7]) {
        const cell = page.locator('.heat-cell').nth(index);
        const day = await cell.getAttribute('data-day');
        await cell.tap();
        const selected = page.locator('.heat-cell.selected');
        await expect(selected).toHaveAttribute('data-day', day);
        await expect.poll(() => selected.evaluate(element => {
          const box = element.getBoundingClientRect(), grid = element.closest('.heatmap');
          const left = grid.getBoundingClientRect().left + grid.clientLeft;
          return box.left >= left - 1 && box.right <= left + grid.clientWidth + 1;
        })).toBe(true);
        expect(await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY)).toBe(before);
      }
      await page.screenshot({ path: testInfo.outputPath(`journal-${width}.png`), fullPage: true });
      await open(page, 'path');
      const districts = await page.locator('.district-tiles').evaluateAll(grids => grids.map(grid => ({ columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length, cells: [...grid.children].map(cell => { const box = cell.getBoundingClientRect(); return [box.width, box.height]; }) })));
      expect(districts.length).toBeGreaterThan(0);
      for (const district of districts) {
        expect(district.columns).toBe(2);
        expect(district.cells).toHaveLength(4);
        expect(district.cells.every(([w, h]) => w >= 44 && h >= 44 && Math.abs(w - h) < 1)).toBe(true);
      }
      await expectNoPageOverflow(page);
    });
  }
});
