import { test, expect } from '@playwright/test';
import { initialState, STORAGE_KEY, validState } from '../dist/state.mjs';

async function seed(page, state = initialState()) {
  await page.addInitScript(({ key, state }) => {
    if (sessionStorage.getItem('ui-interactions-seeded')) return;
    localStorage.setItem(key, JSON.stringify(state));
    sessionStorage.setItem('ui-interactions-seeded', 'yes');
  }, { key: STORAGE_KEY, state });
}
const savedState = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);

for (const [skill, title] of [['body', 'Тело'], ['communication', 'Общение']]) {
  test('создание задания выбирает реальный навык ' + title + ' и новую практику', async ({ page }) => {
    await seed(page);
    await page.goto('/#path');
    await page.locator('.development-screen [data-action="add-task"]').first().click();
    await page.locator('#task-title').fill('Новая практика для ' + title);
    await page.locator('#task-skill').selectOption(skill);
    await page.locator('#task-minutes').fill('10');
    await page.locator('#task-form button[type="submit"]').click();
    await expect(page.locator('#dialog')).not.toBeVisible();
    const state = await savedState(page);
    const task = state.tasks.find(item => item.title === 'Новая практика для ' + title);
    expect(task.skillId).toBe(skill);
    expect(validState(state)).toBe(true);
    await expect(page.locator('[data-action="development-skill"][data-skill="' + skill + '"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-action="development-node"][data-node="task:' + task.id + '"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('.development-inspector h2')).toHaveText(task.title);
  });
}

test('отмена чтения копии не открывает подтверждение импорта заново', async ({ page }) => {
  await seed(page);
  await page.goto('/#profile');
  const before = await savedState(page);
  await page.evaluate(() => {
    const original = File.prototype.text;
    File.prototype.text = function () {
      const file = this;
      window.importReadStarted = true;
      return new Promise((resolve, reject) => {
        window.releaseImportRead = async () => {
          try { resolve(await original.call(file)); } catch (error) { reject(error); }
        };
      });
    };
  });
  await page.locator('[data-action="import-backup"]').click();
  await page.locator('#backup-file').setInputFiles({ name: 'safe-test.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(initialState())) });
  await page.locator('#import-form button[type="submit"]').click();
  await expect.poll(() => page.evaluate(() => window.importReadStarted)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('#dialog')).not.toBeVisible();
  await page.evaluate(() => window.releaseImportRead());
  await expect(page.locator('#dialog')).not.toBeVisible();
  expect(await savedState(page)).toEqual(before);
});

test('крестик закрывает modal первым нажатием после Baku-полуночи', async ({ page }) => {
  const before = new Date('2026-11-27T19:59:58Z');
  await seed(page, initialState(before));
  await page.clock.install({ time: before });
  await page.goto('/#home');
  await page.locator('[data-action="add-task"]').first().click();
  await expect(page.locator('#dialog')).toBeVisible();
  await page.clock.setSystemTime(new Date('2026-11-27T20:00:01Z'));
  await page.locator('[data-action="close-dialog"]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
});

test('фокус после сохранения возвращается к логическому контролу или содержимому', async ({ page }) => {
  await seed(page);
  await page.goto('/#home');
  await page.locator('[data-action="toggle-task"][data-task="project"]').click();
  await page.locator('#completion-note').fill('Сохранил результат для проверки клавиатурного фокуса.');
  await page.locator('#completion-form button[type="submit"]').click();
  await expect(page.locator('#dialog')).not.toBeVisible();
  await expect.poll(() => page.evaluate(() => ({
    tag: document.activeElement.tagName,
    logical: document.activeElement.dataset.focus || document.activeElement.id,
  }))).toMatchObject({ logical: expect.stringMatching(/^(complete-project|main)$/) });
});

test('замена таймера следующим modal сохраняет фокус внутри нового окна', async ({ page }) => {
  await seed(page);
  await page.goto('/#home');
  await page.locator('.inspector [data-action="practice"]').click();
  await page.locator('[data-action="finish-practice"]').click();
  await expect(page.locator('#completion-form')).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.querySelector('#dialog').contains(document.activeElement))).toBe(true);
  await expect(page.locator('#dialog')).toBeVisible();
});

test('позднее сохранение учебного черновика не пишет в удалённый экран и не показывает ложную ошибку', async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/ui-learning-test', route => route.fulfill({
    contentType: 'text/html',
    body: '<!doctype html><html lang="ru"><body><div id="app"></div><dialog id="dialog"></dialog><script>window.BAT_RPG=true;window.harnessNotices=[];location.hash="learning";</script><script type="module">import {setupLearning,renderLearningView} from "/learning-ui.mjs";let view="learning";function render(){document.querySelector("#app").innerHTML=view==="learning"?renderLearningView():"<main id=left-learning>Другой раздел</main>";}window.leaveLearning=()=>{view="home";history.replaceState(null,"","#home");render();};setupLearning({notify:(message,error)=>window.harnessNotices.push({message,error}),redraw:render});render();</script></body></html>',
  }));
  await page.goto('/ui-learning-test');
  await expect(page.locator('#learning-draft')).toBeVisible();
  await page.locator('#learning-draft').fill('Черновик сохранён настоящим store после перехода.');
  await page.evaluate(() => {
    window.holdingLearningLock = false;
    navigator.locks.request('lichnoe-delo.learning.v1', async () => {
      window.holdingLearningLock = true;
      await new Promise(resolve => { window.releaseLearningLock = resolve; });
    });
  });
  await expect.poll(() => page.evaluate(() => window.holdingLearningLock)).toBe(true);
  await page.locator('#learning-draft-form button[type="submit"]').click();
  await page.evaluate(() => window.leaveLearning());
  await expect(page.locator('#left-learning')).toBeVisible();
  await page.evaluate(() => window.releaseLearningLock());
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('lichnoe-delo.learning.v1'))?.cases['js-immutable-updates'].draft)).toBe('Черновик сохранён настоящим store после перехода.');
  expect(await page.evaluate(() => window.harnessNotices.filter(item => /Не удалось обработать учебную запись/.test(item.message)))).toEqual([]);
  expect(errors).toEqual([]);
});

test('выбранный день мобильного календаря виден без вертикального скачка', async ({ page }) => {
  await seed(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#journal');
  await expect(page.locator('.heat-cell.selected')).toBeVisible();
  const before = await page.evaluate(() => {
    const map = document.querySelector('.heatmap'), selected = map.querySelector('.selected');
    const a = map.getBoundingClientRect(), b = selected.getBoundingClientRect();
    return { scrollable: map.scrollWidth > map.clientWidth, visible: b.left >= a.left - 1 && b.right <= a.right + 1 };
  });
  expect(before.scrollable).toBe(true);
  expect(before.visible).toBe(true);
  const scrollY = await page.evaluate(() => {
    window.scrollTo(0, 100);
    const y = window.scrollY;
    document.querySelectorAll('.heat-cell')[35].click();
    return y;
  });
  expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  expect(await page.evaluate(() => {
    const map = document.querySelector('.heatmap'), selected = map.querySelector('.selected');
    const a = map.getBoundingClientRect(), b = selected.getBoundingClientRect();
    return b.left >= a.left - 1 && b.right <= a.right + 1;
  })).toBe(true);
});

