import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';
import { initialState, transition, STORAGE_KEY, BACKUP_KEY, PRACTICE_TEMPLATES, parseBackup, totalXp, dayKey } from '../dist/state.mjs';

const root = path.resolve(fileURLToPath(new URL('../dist/', import.meta.url)));
const output = process.env.UX_QA_DIR ? path.resolve(process.env.UX_QA_DIR) : fileURLToPath(new URL('../../../research/ux-clarity-2026-12-02/ui-qa/', import.meta.url));
const mime = { '.html': 'text/html', '.mjs': 'text/javascript', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.jpg': 'image/jpeg', '.png': 'image/png' };
const report = {
  startedAt: new Date().toISOString(), syntheticData: true, personalOriginUsed: false,
  status: 'running', checks: [], views: [], screenshots: [], keyboard: [], targets: [], contrast: [], reachability: [],
  applicationLinks: [],
  previousCoverageGap: 'The original 64-sample matrix covered closed desktop navigation and expanded mobile More, but did not exercise expanded desktop More. Its PASS did not establish that the desktop popup or long menu labels were usable. The added menu regression addresses that missing scenario.',
  pageErrors: [], resourceErrors: [], expectedActivity404: [], limitations: [
    'Static HTTP preview has no activity backend: expected /api/activity 404 responses are recorded separately; collection and server-side diary behavior are not tested.',
    '200% scaling uses CSS zoom on the document as a separate layout stress test. It is not native browser zoom and does not establish native zoom compliance.',
    'Synthetic automated journeys and sampled DOM measurements do not establish usability with real people or full WCAG conformance.',
  ],
};
const server = http.createServer(async (request, response) => {
  try {
    const pathname = new URL(request.url, 'http://localhost').pathname;
    const file = path.resolve(root, `.${pathname === '/' ? '/index.html' : pathname}`);
    if (file !== root && !file.startsWith(`${root}${path.sep}`)) { response.writeHead(403); response.end(); return; }
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
    response.end(body);
  } catch { response.writeHead(404); response.end(); }
});
const contexts = [];
let browser, activePage, stage = 'setup';
const saved = page => page.evaluate(key => JSON.parse(localStorage.getItem(key)), STORAGE_KEY);
const selector = action => `[data-action="${action}"]`;
const submit = (page, id) => page.locator(`#${id} button[type="submit"]`).first().click();

async function sourceHashes() {
  const files = ['app.mjs', 'state.mjs', 'journey-core.mjs', 'discovery-ui.mjs', 'discovery.css', 'projects-ui.mjs', 'profile-ui.mjs', 'simple-home-ui.mjs', 'character-ui.mjs', 'life-ui.mjs', 'life.css', 'assistant-ui.mjs', 'activity-ui.mjs', 'help-ui.mjs', 'styles.css', 'projects.css', 'ux.css'];
  return Object.fromEntries(await Promise.all(files.map(async file => [file, createHash('sha256').update(await readFile(path.join(root, file))).digest('hex')])));
}

async function open(state = initialState(), route = 'home', width = 1440, height = 900) {
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', acceptDownloads: true });
  contexts.push(context);
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror', error => report.pageErrors.push({ stage, message: error.message }));
  page.on('response', response => {
    if (response.status() < 400) return;
    const entry = { stage, status: response.status(), url: response.url() };
    if (response.status() === 404 && new URL(response.url()).pathname.startsWith('/api/activity')) report.expectedActivity404.push(entry);
    else report.resourceErrors.push(entry);
  });
  await page.addInitScript(({ key, raw }) => { if (!localStorage.getItem(key)) localStorage.setItem(key, raw); }, { key: STORAGE_KEY, raw: JSON.stringify(state) });
  await page.goto(`${report.origin}/#${route}`);
  await page.locator('#main h1').waitFor();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  activePage = page;
  return page;
}

async function route(page, name) {
  await page.goto(`${report.origin}/#${name}`);
  await expect(page.locator('html')).toHaveAttribute('data-page', name);
}

async function check(name, run) {
  stage = name;
  await run();
  report.checks.push(name);
  console.log(`PASS ${name}`);
}

async function snapshot(page, name) {
  const filename = `${name}.png`;
  await page.screenshot({ path: path.join(output, filename) });
  report.screenshots.push(filename);
}

async function createGoalAndStep(page, goalTitle, stepTitle) {
  await expect(page.locator('#journey-goal-form')).toBeVisible();
  await page.locator('#journey-goal-form [name="title"]').fill(goalTitle);
  await page.locator('#journey-goal-form [name="doneCriteria"]').fill('Сохранён один проверяемый результат');
  await submit(page, 'journey-goal-form');
  await expect(page.locator('#journey-step-form')).toBeVisible();
  await page.locator('#journey-step-form [name="title"]').fill(stepTitle);
  await page.locator('#journey-step-form [name="doneCriteria"]').fill('Записаны три открытых вопроса');
  await page.locator('#journey-step-form [name="minutes"]').fill('15');
  await submit(page, 'journey-step-form');
  await expect(page.locator('#dialog')).not.toBeVisible();
  await expect(page.locator('.sh-action')).toContainText(stepTitle);
}

function fixture() {
  let state = initialState();
  const apply = action => { const result = transition(state, action); assert.equal(result.ok, true, result.message); state = result.state; };
  for (const [id, title, status] of [['goal-a', 'Первая активная цель', 'active'], ['goal-b', 'Вторая активная цель', 'active'], ['goal-done', 'Завершённая цель', 'completed'], ['goal-later', 'Отложенная цель', 'archived']]) {
    apply({ type: 'save-project', id, title, why: '', doneCriteria: 'Проверяемый результат сохранён', status });
  }
  apply({ type: 'add-task', id: 'step-a', title: 'Три вопроса для первой цели', skillId: 'attention', xp: 15, minutes: 15, kind: 'once', projectId: 'goal-a', doneCriteria: 'Сохранены три вопроса' });
  apply({ type: 'add-task', id: 'step-b', title: 'Три вопроса для второй цели', skillId: 'communication', xp: 15, minutes: 15, kind: 'once', projectId: 'goal-b', doneCriteria: 'Сохранены три вопроса' });
  apply({ type: 'life-link-project', projectId: 'goal-a', sphereId: 'growth' });
  apply({ type: 'life-link-project', projectId: 'goal-b', sphereId: 'work' });
  apply({ type: 'journey-select-project', projectId: 'goal-a' });
  state.selectedProjectId = 'goal-b';
  return state;
}

function recordedGoalFixture() {
  let state = fixture();
  const apply = action => { const result = transition(state, action); assert.equal(result.ok, true, result.message); state = result.state; };
  for (const id of ['goal-done', 'goal-later']) {
    apply({ ...state.projects.find(project => project.id === id), type: 'save-project', status: 'active' });
    apply({ type: 'add-task', id: `step-${id}`, title: `Сохранённый шаг ${id}`, skillId: 'attention', xp: 15, minutes: 15, kind: 'once', projectId: id, doneCriteria: 'Проверяемая запись сохранена' });
  }
  for (const [taskId, id, outcome, note] of [
    ['step-a', 'record-active-done', 'completed', 'Полный результат активной цели'],
    ['step-goal-done', 'record-closed-done', 'completed', 'Полный результат завершённой цели'],
    ['step-goal-later', 'record-archived-partial', 'partial', 'Частичный результат отложенной цели'],
  ]) apply({ type: 'save-project-attempt', id, taskId, outcome, note, help: 'none', executionMode: 'own' });
  for (const [id, status] of [['goal-done', 'completed'], ['goal-later', 'archived']]) apply({ ...state.projects.find(project => project.id === id), type: 'save-project', status });
  return state;
}

async function assertCurrentGoalViews(page, id, title, sphereId) {
  const state = await saved(page);
  assert.equal(state.selectedProjectId, id);
  assert.equal(state.life.focus.projectId, id);
  assert.equal(state.life.focus.sphereId, sphereId);
  assert.equal(state.life.projectAreas[id], sphereId);
  await route(page, 'home');
  await expect(page.locator('.sh-goal')).toContainText(title);
  await route(page, 'goals');
  await expect(page.locator('.goal-card.is-current')).toContainText(title);
  await route(page, 'life');
  await expect(page.locator('.life-goal')).toContainText(title);
  await expect(page.locator('.life-sphere-choices [aria-pressed="true"]')).toHaveAttribute('data-sphere', sphereId);
  await route(page, 'practice');
  await page.getByText('Все цели и шаги', { exact: true }).click();
  await expect(page.locator('.project-current>.project-title-row h3')).toHaveText(title);
}

async function layout(page, name, targetSelector = '.welcome-screen button,.goals-view button,.settings-view button,.nav-primary button,.nav-more>summary,.nav-apps>summary,.nav-more-items .nav-item,.settings-shortcut button,.mobile-settings button,.life-sphere-choices button,.life-quick-ratings button,#dialog[open] button') {
  const measured = await page.evaluate(targetSelector => {
    const visible = element => {
      const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
      for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) if (ancestor.tagName === 'DETAILS' && !ancestor.open && !ancestor.querySelector(':scope>summary')?.contains(element)) return false;
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    const dialog = document.querySelector('#dialog[open]');
    const targets = [...document.querySelectorAll(targetSelector)].filter(visible).filter(element => !dialog || dialog.contains(element)).map(element => {
      const rect = element.getBoundingClientRect();
      return { label: (element.textContent || element.getAttribute('aria-label') || '').trim().slice(0, 90), width: rect.width, height: rect.height, action: element.dataset.action || 'summary' };
    });
    return { viewport: innerWidth, height: innerHeight, scrollWidth: document.documentElement.scrollWidth, bodyWidth: document.body.scrollWidth, dialogWidth: dialog?.clientWidth ?? null, dialogScrollWidth: dialog?.scrollWidth ?? null, targets };
  }, targetSelector);
  report.views.push({ name, ...measured, targets: undefined });
  report.targets.push({ name, targets: measured.targets });
  assert.ok(measured.scrollWidth <= measured.viewport + 1, `${name}: horizontal overflow ${JSON.stringify(measured)}`);
  if (measured.dialogWidth !== null) assert.ok(measured.dialogScrollWidth <= measured.dialogWidth + 1, `${name}: dialog horizontal overflow`);
  const undersized = measured.targets.filter(item => item.width < 43.9 || item.height < 43.9);
  assert.deepEqual(undersized, [], `${name}: targets below project 44px target`);
}

async function moreGeometry(page, name, applications = false) {
  await expect(page.locator('.nav-more')).toHaveAttribute('open', '');
  await expect(page.locator('.nav-more-items')).toBeVisible();
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const measured = await page.evaluate(() => {
    const menu = document.querySelector('.nav-more-items'), menuRect = menu.getBoundingClientRect();
    const visible = element => {
      const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
      for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) if (ancestor.tagName === 'DETAILS' && !ancestor.open && !ancestor.querySelector(':scope>summary')?.contains(element)) return false;
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    };
    const controls = [...menu.querySelectorAll('.nav-item,.nav-apps>summary')].filter(visible).map(element => {
      const rect = element.getBoundingClientRect(), label = element.querySelector('span') || element, labelRect = label.getBoundingClientRect();
      const range = document.createRange(); range.selectNodeContents(label);
      const lines = [...range.getClientRects()].filter(line => line.width > 0 && line.height > 0).map(line => ({ left: line.left, right: line.right, top: line.top, bottom: line.bottom }));
      const top = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return {
        label: element.textContent.trim(), page: element.dataset.page || null, href: element.getAttribute('href'),
        left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height,
        labelClientWidth: label.clientWidth || labelRect.width, labelScrollWidth: label.scrollWidth, lines,
        hit: !!top && (top === element || element.contains(top)),
      };
    });
    return { viewport: innerWidth, height: innerHeight, scrollY, position: getComputedStyle(menu).position, left: menuRect.left, right: menuRect.right, top: menuRect.top, bottom: menuRect.bottom, clientWidth: menu.clientWidth, scrollWidth: menu.scrollWidth, controls };
  });
  report.views.push({ name, ...measured });
  assert.ok(measured.left >= -1 && measured.right <= measured.viewport + 1 && measured.top >= -1 && measured.bottom <= measured.height + 1, `${name}: popup leaves viewport ${JSON.stringify(measured)}`);
  assert.ok(measured.scrollWidth <= measured.clientWidth + 1, `${name}: popup clips horizontally`);
  if (measured.viewport > 850) assert.equal(measured.position, 'fixed', `${name}: desktop popup must leave the sidebar flow`);
  for (const id of ['life', 'practice', 'path', 'checks']) assert.equal(measured.controls.filter(control => control.page === id).length, 1, `${name}: missing immediately visible section ${id}`);
  for (const control of measured.controls) {
    assert.ok(control.left >= measured.left - 1 && control.right <= measured.right + 1 && control.top >= measured.top - 1 && control.bottom <= measured.bottom + 1, `${name}: control clipped by popup ${JSON.stringify(control)}`);
    assert.ok(control.hit, `${name}: ancestor or overlay clips the clickable control ${JSON.stringify(control)}`);
    assert.ok(control.labelScrollWidth <= control.labelClientWidth + 1, `${name}: label scroll width exceeds its box ${JSON.stringify(control)}`);
    for (const line of control.lines) assert.ok(line.left >= control.left - 1 && line.right <= control.right + 1 && line.top >= control.top - 1 && line.bottom <= control.bottom + 1, `${name}: text line leaves its button ${JSON.stringify(control)}`);
  }
  const links = measured.controls.filter(control => control.href);
  assert.equal(links.length, applications ? 2 : 0, `${name}: external applications must be behind their own disclosure`);
  return measured;
}

async function sidebarGeometry(page) {
  return page.evaluate(() => {
    const sidebar = document.querySelector('.sidebar'), settings = document.querySelector('.settings-shortcut'), primary = document.querySelector('.nav-primary'), more = document.querySelector('.nav-more');
    return { sidebarHeight: sidebar.getBoundingClientRect().height, sidebarScrollHeight: sidebar.scrollHeight, settingsY: settings.getBoundingClientRect().top, primaryBottom: primary.getBoundingClientRect().bottom, moreHeight: more.getBoundingClientRect().height };
  });
}

function stableSidebar(before, after, name) {
  for (const key of Object.keys(before)) assert.ok(Math.abs(before[key] - after[key]) <= 1, `${name}: opening More shifts sidebar ${key}: ${before[key]} -> ${after[key]}`);
}

async function reachable(page, target, name, scroll = true) {
  const element = page.locator(target).first();
  if (scroll) await element.scrollIntoViewIfNeeded();
  const measured = await element.evaluate(element => {
    const rect = element.getBoundingClientRect(), x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
    const top = document.elementFromPoint(x, y), panel = document.querySelector('.nav-primary'), panelRect = panel.getBoundingClientRect();
    const modal = element.closest('#dialog[open]');
    return { x, y, height: innerHeight, reachable: !!top && (top === element || element.contains(top)), bottom: rect.bottom, panelTop: getComputedStyle(panel).position === 'fixed' && !modal ? panelRect.top : null };
  });
  report.reachability.push({ name, method: scroll ? 'Playwright scrollIntoViewIfNeeded followed by DOM hit testing' : 'native keyboard or wheel followed by DOM hit testing', ...measured });
  assert.ok(measured.reachable && measured.y >= 0 && measured.y < measured.height, `${name}: CTA obscured ${JSON.stringify(measured)}`);
  if (measured.panelTop !== null) assert.ok(measured.bottom <= measured.panelTop + 1, `${name}: CTA overlaps mobile primary navigation ${JSON.stringify(measured)}`);
}

async function tabTo(page, target, max = 45) {
  for (let count = 0; count <= max; count += 1) {
    if (await page.locator(target).evaluateAll(elements => elements.includes(document.activeElement))) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`Native Tab did not reach ${target}`);
}

function ratio(first, second) {
  const luminance = value => {
    const rgb = value.trim().startsWith('#') ? value.trim().slice(1).match(/.{2}/g).map(item => parseInt(item, 16)) : value.match(/[\d.]+/g).slice(0, 3).map(Number);
    const channels = rgb.map(value => { const channel = value / 255; return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4; });
    return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722;
  };
  const a = luminance(first), b = luminance(second);
  return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}

try {
  await mkdir(output, { recursive: true });
  report.sourceHashes = await sourceHashes();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  report.origin = `http://127.0.0.1:${server.address().port}`;
  assert.notEqual(server.address().port, 4173);
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  let goalPage, goalState;

  await check('Expanded desktop More stays outside sidebar flow, fits labels and supports dismissal and navigation', async () => {
    for (const [width, height] of [[1440, 900], [1024, 900], [851, 900], [1440, 600], [1024, 600], [851, 600]]) {
      const page = await open(fixture(), 'goals', width, height);
      const more = page.locator('.nav-more'), summary = page.locator('.nav-more>summary'), apps = page.locator('.nav-apps');
      assert.equal(await more.evaluate(element => element.tagName), 'DETAILS');
      await expect(more).toHaveJSProperty('open', false);
      await expect(apps).toHaveJSProperty('open', false);
      const closed = await sidebarGeometry(page);
      await summary.click();
      await moreGeometry(page, `desktop-more-${width}-${height}`);
      stableSidebar(closed, await sidebarGeometry(page), `desktop-more-open-${width}-${height}`);
      await layout(page, `desktop-more-controls-${width}-${height}`);
      if (width === 1440 || width === 1024) await snapshot(page, height === 900 ? `desktop-more${width}` : `desktop-more${width}-short600`);

      await page.keyboard.press('Tab');
      await expect(page.locator('.nav-more-items [data-page="life"]')).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(more).toHaveJSProperty('open', false);
      await expect(summary).toBeFocused();
      stableSidebar(closed, await sidebarGeometry(page), `desktop-more-escape-${width}-${height}`);

      await summary.click();
      await expect(more).toHaveJSProperty('open', true);
      await page.mouse.click(width - 24, 24);
      await expect(more).toHaveJSProperty('open', false);
      stableSidebar(closed, await sidebarGeometry(page), `desktop-more-outside-${width}-${height}`);

      await summary.click();
      await apps.locator('summary').click();
      const expanded = await moreGeometry(page, `desktop-more-apps-${width}-${height}`, true);
      stableSidebar(closed, await sidebarGeometry(page), `desktop-more-apps-open-${width}-${height}`);
      const hrefs = expanded.controls.filter(control => control.href).map(control => control.href);
      assert.ok(hrefs.includes('http://127.0.0.1:4185/'));
      assert.ok(hrefs.includes('http://127.0.0.1:8769/site/front/'));
      assert.ok(page.url().startsWith(report.origin));
      report.applicationLinks.push({ name: `application-hrefs-not-navigated-${width}-${height}`, hrefs });
      await page.setViewportSize({ width: width + 17, height: height === 600 ? 560 : height - 120 });
      await moreGeometry(page, `desktop-more-resized-${width}-${height}`, true);
      await page.setViewportSize({ width, height });
      await apps.locator('summary').click();
      await moreGeometry(page, `desktop-more-apps-collapsed-${width}-${height}`);
      await page.keyboard.press('Escape');

      await page.locator('.goal-card details>summary').first().click();
      await summary.click();
      await page.mouse.move(width - 36, height / 2);
      await page.mouse.wheel(0, 400);
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
      await moreGeometry(page, `desktop-more-after-scroll-${width}-${height}`);
      await page.keyboard.press('Escape');
      await expect(summary).toBeFocused();
      await summary.click();
      await page.locator('.nav-more-items [data-page="path"]').click();
      await expect(page.locator('html')).toHaveAttribute('data-page', 'path');
      await expect(page.locator('#main h1')).toHaveText('Программы развития');
      await expect(page.locator('.nav-more')).toHaveJSProperty('open', false);
    }
  });

  await check('Direct entry cancellation, goal, step, reload, partial result and optional review', async () => {
    goalPage = await open();
    await expect(goalPage.locator('.welcome-path')).toHaveCount(2);
    assert.equal((await saved(goalPage)).tasks.length, 0);
    await snapshot(goalPage, 'welcome-desktop-1440');
    const start = goalPage.locator('.welcome-screen [data-action="journey-new-goal"]');
    await start.click();
    await expect(goalPage.locator('#journey-goal-form')).toBeVisible();
    await goalPage.keyboard.press('Escape');
    await expect(goalPage.locator('#dialog')).not.toBeVisible();
    await expect(start).toBeFocused();
    await expect(goalPage.locator('.welcome-screen')).toBeVisible();
    assert.equal((await saved(goalPage)).discoveryProfile.status, 'draft');
    await start.click();
    await createGoalAndStep(goalPage, 'Проверить понятность одной идеи', 'Подготовить три вопроса');
    await goalPage.reload();
    await expect(goalPage.locator('.sh-action')).toContainText('Подготовить три вопроса');
    await goalPage.locator(selector('journey-complete')).click();
    await goalPage.locator('#project-result-form [name="outcome"]').selectOption('partial');
    await goalPage.locator('#project-result-form [name="note"]').fill('Подготовлены два из трёх вопросов.');
    const conditions = goalPage.locator('#project-result-form details').filter({ has: goalPage.locator('[name="help"]') });
    if (await conditions.count()) await conditions.locator('summary').click();
    await goalPage.locator('#project-result-form [name="help"]').selectOption('ai');
    await goalPage.locator('#project-result-form [name="executionMode"]').selectOption('own');
    await submit(goalPage, 'project-result-form');
    await expect(goalPage.locator('#journey-reflection-form')).toContainText('Сделано частично');
    await goalPage.locator('#journey-reflection-form [data-action="journey-later"]').click();
    goalState = await saved(goalPage);
    assert.equal(goalState.completions.length, 0); assert.equal(totalXp(goalState), 0);
    assert.equal(goalState.journal[0].attempt.outcome, 'partial');
    assert.equal(goalState.journal[0].help, 'ai'); assert.equal(goalState.journal[0].attempt.executionMode, 'own');
    assert.equal(goalState.journal[0].reflection, null);
    assert.equal(goalState.discoveryProfile.status, 'draft');
    await goalPage.locator('.nav-primary [data-page="journal"]').click();
    await expect(goalPage.locator('.journal-screen')).toContainText('Подготовлены два из трёх вопросов.');
    await snapshot(goalPage, 'partial-journal-desktop-1440');
  });

  await check('Self entry autosave, reload, all skips, honest summary and first action', async () => {
    const page = await open(initialState(), 'home', 390);
    await page.locator('.welcome-screen [data-action="open-discovery"]').click();
    await page.locator('#discovery-profile-form [name="text"]').fill('Мне интересно объяснять сложные идеи.');
    await expect.poll(async () => (await saved(page)).discoveryProfile.answers.interests?.text).toBe('Мне интересно объяснять сложные идеи.');
    await page.reload();
    await page.locator(selector('open-discovery')).first().click();
    await expect(page.locator('#discovery-profile-form [name="text"]')).toHaveValue('Мне интересно объяснять сложные идеи.');
    for (let index = 0; index < 3; index += 1) {
      await expect(page.locator('.cs-form-progress')).toContainText(`Вопрос ${index + 1} из 3`);
      await page.locator(selector('discovery-skip-question')).click();
    }
    await expect(page.locator('#dialog')).not.toBeVisible();
    await expect(page.locator('#discovery-title')).toHaveText('Что ты рассказал о себе');
    await expect(page.locator('.discovery-card')).toContainText('Вопросы пока оставлены открытыми');
    const state = await saved(page);
    assert.equal(state.discoveryProfile.status, 'ready'); assert.deepEqual(state.discoveryProfile.answers, {});
    await page.locator('.discovery-card [data-action="open-discovery"]').click();
    await page.locator('#discovery-profile-form [name="text"]').fill('Нужно сократить первый шаг.');
    await expect(page.locator('#discovery-profile-form button[type="submit"]')).toHaveText('Сохранить ответы');
    await submit(page, 'discovery-profile-form');
    await expect(page.locator('#dialog')).not.toBeVisible();
    await expect(page.locator('.discovery-card')).toContainText('Нужно сократить первый шаг.');
    await page.locator('.discovery-card [data-action="journey-new-goal"]').click();
    await createGoalAndStep(page, 'Попробовать объяснить новую тему', 'Набросать один простой пример');
    await snapshot(page, 'self-path-action-mobile-390');
  });

  await check('Goal filters, coherent selection and editing', async () => {
    const additional = transition(fixture(), { type: 'add-task', id: 'step-a-draft', title: 'Второй шаг с сохранённым черновиком', skillId: 'attention', xp: 15, minutes: 15, kind: 'once', projectId: 'goal-a', doneCriteria: 'Черновик результата продолжен' });
    assert.equal(additional.ok, true, additional.message);
    const page = await open(additional.state, 'goals');
    await expect(page.locator('.goal-card')).toHaveCount(2);
    await expect(page.locator('.goal-card.is-current')).toContainText('Первая активная цель');
    await page.locator('.goal-card.is-current details>summary').first().click();
    await page.locator('[data-action="complete-project-step"][data-task="step-a-draft"]').click();
    await page.locator('#project-result-form [name="note"]').fill('Начатый результат второго шага');
    await expect.poll(async () => (await saved(page)).projectStepDrafts?.['step-a-draft']?.note).toBe('Начатый результат второго шага');
    await page.keyboard.press('Escape');
    await expect(page.locator('.goal-card.is-current .goal-card-next')).toContainText('Второй шаг с сохранённым черновиком');
    await route(page, 'home');
    await expect(page.locator('.sh-action')).toContainText('Второй шаг с сохранённым черновиком');
    await route(page, 'goals');
    await page.locator('[data-action="journey-select-project"][data-project="goal-b"]').click();
    await expect(page.locator('.goal-card.is-current')).toContainText('Вторая активная цель');
    const state = await saved(page);
    assert.equal(state.selectedProjectId, 'goal-b'); assert.equal(state.life.focus.projectId, 'goal-b');
    await page.locator('[data-action="filter-goals"][data-status="completed"]').click();
    await expect(page.locator('.goal-card')).toHaveCount(1);
    await expect(page.locator('.goal-card')).toContainText('Завершённая цель');
    await page.locator('[data-action="filter-goals"][data-status="archived"]').click();
    await expect(page.locator('.goal-card')).toHaveCount(1);
    await expect(page.locator('.goal-card')).toContainText('Отложенная цель');
    await page.locator('[data-action="filter-goals"][data-status="active"]').click();
    await page.locator('[data-action="edit-project"][data-project="goal-b"]').click();
    await page.locator('#project-form [name="title"]').fill('Вторая цель после уточнения');
    await submit(page, 'project-form');
    await page.locator('.nav-primary [data-page="home"]').click();
    await expect(page.locator('.sh-goal')).toContainText('Вторая цель после уточнения');
    await route(page, 'life');
    await expect(page.locator('.life-goal')).toContainText('Вторая цель после уточнения');
  });

  await check('Completed steps and inactive goals expose preserved records without inert step actions', async () => {
    const original = recordedGoalFixture();
    const page = await open(original, 'goals');
    const active = page.locator('.goal-card').filter({ has: page.getByRole('heading', { name: 'Первая активная цель', exact: true }) });
    await active.locator('details>summary').first().click();
    await expect(active.locator('.project-step-status')).toContainText('Шаг выполнен');
    await expect(active.locator('[data-action="complete-project-step"][data-task="step-a"]')).toHaveCount(0);
    await active.locator('[data-action="edit-journal"][data-entry="record-active-done"]').click();
    await expect(page.locator('#journal-form [name="note"]')).toHaveValue('Полный результат активной цели');
    await page.keyboard.press('Escape');
    for (const [status, title, note, entry] of [
      ['completed', 'Завершённая цель', 'Полный результат завершённой цели', 'record-closed-done'],
      ['archived', 'Отложенная цель', 'Частичный результат отложенной цели', 'record-archived-partial'],
    ]) {
      await page.locator(`[data-action="filter-goals"][data-status="${status}"]`).click();
      const card = page.locator('.goal-card').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
      await card.locator('details>summary').first().click();
      await expect(card.locator('.project-step-status')).toBeVisible();
      await expect(card.locator('[data-action="complete-project-step"],[data-action="edit-project-step"]')).toHaveCount(0);
      await expect(card.locator('.project-results')).toContainText(note);
      await card.locator(`[data-action="edit-journal"][data-entry="${entry}"]`).click();
      await expect(page.locator('#journal-form [name="note"]')).toHaveValue(note);
      await page.keyboard.press('Escape');
    }
    await page.reload();
    const after = await saved(page);
    for (const field of ['tasks', 'journal', 'completions']) assert.deepEqual(after[field], original[field]);
    assert.equal(totalXp(after), totalXp(original));
  });

  await check('Legacy and sphere creation keep one current goal while inactive creation preserves focus', async () => {
    const page = await open(fixture(), 'practice');
    await page.getByText('Все цели и шаги', { exact: true }).click();
    await expect(page.locator('.project-current>.project-title-row h3')).toHaveText('Первая активная цель');
    await page.locator('.projects-section [data-action="add-project"]').first().click();
    await page.locator('#project-form [name="title"]').fill('Новая цель из прежнего списка');
    await page.locator('#project-form [name="doneCriteria"]').fill('Сохранена цель из прежней формы');
    await submit(page, 'project-form');
    await expect(page.locator('#dialog')).not.toBeVisible();
    let state = await saved(page);
    const legacyGoal = state.projects.find(project => project.title === 'Новая цель из прежнего списка');
    assert.ok(legacyGoal);
    await assertCurrentGoalViews(page, legacyGoal.id, legacyGoal.title, 'growth');

    await route(page, 'life');
    await page.locator('.life-sphere-choices [data-action="life-select"][data-sphere="finances"]').click();
    await page.locator('.life-goal [data-action="life-create-goal"]').click();
    await expect(page.locator('#project-form')).toHaveAttribute('data-life-sphere', 'finances');
    await page.locator('#project-form [name="title"]').fill('Цель в выбранной сфере финансов');
    await page.locator('#project-form [name="doneCriteria"]').fill('Записаны категории одного месяца');
    await submit(page, 'project-form');
    await expect(page.locator('#dialog')).not.toBeVisible();
    state = await saved(page);
    const sphereGoal = state.projects.find(project => project.title === 'Цель в выбранной сфере финансов');
    assert.ok(sphereGoal);
    await assertCurrentGoalViews(page, sphereGoal.id, sphereGoal.title, 'finances');

    await page.locator('.projects-section [data-action="add-project"]').first().click();
    await page.locator('#project-form [name="title"]').fill('Новая сразу отложенная цель');
    await page.locator('#project-form [name="doneCriteria"]').fill('Пока только сохранена в списке');
    await page.locator('#project-form [name="status"]').selectOption('archived');
    await submit(page, 'project-form');
    await expect(page.locator('#dialog')).not.toBeVisible();
    state = await saved(page);
    assert.equal(state.projects.find(project => project.title === 'Новая сразу отложенная цель').status, 'archived');
    await assertCurrentGoalViews(page, sphereGoal.id, sphereGoal.title, 'finances');
    await page.reload();
    assert.equal((await saved(page)).life.focus.projectId, sphereGoal.id);
  });

  await check('Help opens through the UI and names the current navigation and manual AI exchange', async () => {
    const page = await open(initialState(), 'practice');
    await page.locator('.help-home [data-action="open-help"]').click();
    await expect(page.locator('#dialog-title')).toHaveText('Как пользоваться');
    const help = page.locator('.game-help');
    await expect(help).toBeVisible();
    for (const text of ['«Цели»', 'Персонаж → О себе', 'Ещё → Сферы жизни', 'Подготовить запрос для своего ИИ', 'облачной синхронизации нет']) await expect(help).toContainText(text);
    await help.locator('details>summary').first().click();
    for (const text of ['Персонаж → Опросники', 'Персонаж → Досье и награды', 'Ещё → Программы развития', 'Сравнение работ']) await expect(help).toContainText(text);
    await page.keyboard.press('Escape');
    await expect(page.locator('.help-home [data-action="open-help"]')).toBeFocused();
  });

  await check('Settings export and confirmed UI import preserve domain records', async () => {
    await route(goalPage, 'settings');
    await expect(goalPage.locator('.settings-view')).toContainText('Облачной синхронизации нет');
    const downloadPromise = goalPage.waitForEvent('download');
    await goalPage.locator('.settings-view [data-action="export-backup"]').click();
    const download = await downloadPromise;
    const backupPath = path.join(output, 'roundtrip-backup.json');
    await download.saveAs(backupPath);
    const parsed = parseBackup(await readFile(backupPath, 'utf8'));
    assert.equal(parsed.ok, true, parsed.message);
    assert.deepEqual(parsed.state.projects, goalState.projects); assert.deepEqual(parsed.state.journal, goalState.journal);
    const page = await open(initialState(), 'settings', 390);
    const previous = await saved(page);
    await page.locator('.settings-view [data-action="import-backup"]').click();
    await page.locator('#import-form [name="file"]').setInputFiles(backupPath);
    await submit(page, 'import-form');
    await expect(page.locator(selector('confirm-import'))).toBeVisible();
    assert.equal((await saved(page)).projects.length, 0);
    await page.locator(selector('confirm-import')).click();
    await expect(page.locator('#dialog')).not.toBeVisible();
    const imported = await saved(page);
    for (const field of ['projects', 'tasks', 'journal', 'discoveryProfile']) assert.deepEqual(imported[field], parsed.state[field]);
    const previousRaw = await page.evaluate(key => localStorage.getItem(key), BACKUP_KEY);
    assert.equal(JSON.parse(previousRaw).createdAt, previous.createdAt);
    await page.reload();
    assert.deepEqual((await saved(page)).journal, parsed.state.journal);
    await snapshot(page, 'settings-mobile-390');
  });

  await check('Explicit templates and legacy tasks survive reload', async () => {
    const page = await open(initialState(), 'practice');
    assert.equal((await saved(page)).tasks.length, 0);
    await page.getByText('Готовые идеи для практики', { exact: true }).click();
    assert.equal((await saved(page)).tasks.length, 0);
    await page.locator('[data-action="add-practice-template"][data-template="project"]').click();
    await expect.poll(async () => (await saved(page)).tasks.length).toBe(1);
    const first = (await saved(page)).tasks;
    assert.equal(first.length, 1); assert.equal(first[0].title, PRACTICE_TEMPLATES[0].title); assert.notEqual(first[0].id, 'project');
    await page.reload();
    assert.deepEqual((await saved(page)).tasks, first);
    const legacy = initialState();
    legacy.tasks = PRACTICE_TEMPLATES.map(template => ({ ...template, custom: false, createdDay: dayKey(), routeId: null, chapterId: null, kind: 'daily', projectId: null }));
    const oldPage = await open(legacy, 'practice');
    assert.deepEqual((await saved(oldPage)).tasks.map(task => task.id), ['project', 'walk', 'explain']);
    await oldPage.reload();
    assert.equal((await saved(oldPage)).tasks.length, 3);
  });

  await check('Sphere selection is read-only, explicit scale distinguishes zero and unknown, overview persists', async () => {
    const page = await open(initialState(), 'life', 390);
    const before = await saved(page);
    await page.locator('[data-life-overview]>summary').click();
    await expect(page.locator('[data-life-overview]')).toHaveAttribute('open', '');
    const sector = page.locator('svg [data-action="life-select"][data-sphere="growth"]').first();
    await sector.click();
    assert.deepEqual((await saved(page)).life, before.life);
    await expect(page.locator('[data-life-overview]')).toHaveAttribute('open', '');
    await expect(page.locator('.life-area-inspector')).toContainText('Не оценивал');
    await page.locator('.life-quick-ratings [data-value="0"]').click();
    await expect(page.locator('.life-area-score>strong')).toHaveText('0 / 10');
    assert.equal((await saved(page)).life.areas.growth.score, 0);
    await expect(page.locator('[data-life-overview]')).toHaveAttribute('open', '');
    await page.locator('.life-quick-ratings [data-value=""]').click();
    await expect(page.locator('.life-area-score>strong')).toHaveText('Не оценивал');
    assert.equal((await saved(page)).life.areas.growth.score, null);
    await expect(page.locator('[data-life-overview]')).toHaveAttribute('open', '');
    await page.reload();
    assert.equal((await saved(page)).life.areas.growth.score, null);
  });

  await check('Native Tab, Enter, Escape and modal focus restoration', async () => {
    const page = await open(initialState(), 'home', 390);
    const goal = '.welcome-screen [data-action="journey-new-goal"]';
    await tabTo(page, goal);
    const focus = await page.locator(goal).evaluate(element => { const style = getComputedStyle(element); return { visible: element.matches(':focus-visible'), outline: style.outlineStyle, width: style.outlineWidth }; });
    report.keyboard.push({ control: goal, ...focus });
    assert.ok(focus.visible && focus.outline !== 'none' && parseFloat(focus.width) > 0);
    await page.keyboard.press('Enter');
    await expect(page.locator('#journey-goal-form')).toBeVisible();
    await page.keyboard.press('Tab');
    assert.ok(await page.locator('#dialog').evaluate(element => element.contains(document.activeElement)));
    await page.keyboard.press('Escape');
    await expect(page.locator('#dialog')).not.toBeVisible();
    await expect(page.locator(goal)).toBeFocused();
    await tabTo(page, '.nav-more>summary');
    await page.keyboard.press('Enter');
    await expect(page.locator('.nav-more')).toHaveAttribute('open', '');
    await tabTo(page, '.mobile-settings [data-page="settings"]');
    await page.keyboard.press('Enter');
    await expect(page.locator('html')).toHaveAttribute('data-page', 'settings');
    await tabTo(page, '.settings-view [data-action="import-backup"]');
    await page.keyboard.press('Enter');
    await expect(page.locator('#import-form')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('.settings-view [data-action="import-backup"]')).toBeFocused();
    await page.keyboard.press('Tab');
    report.keyboard.push({ action: 'mobile-more, settings import and modal dismissal', result: 'native keyboard passed' });
  });

  await check('320px welcome CTA is reachable with native Tab, End and wheel', async () => {
    const page = await open(initialState(), 'home', 320);
    const target = '.welcome-screen [data-action="journey-new-goal"]';
    await tabTo(page, target);
    report.keyboard.push(await page.locator(target).evaluate(element => ({ control: '320px welcome goal', focused: element === document.activeElement, html: document.activeElement.outerHTML, scrollY })));
    await reachable(page, target, '320px native Tab goal CTA', false);
    await snapshot(page, 'native-tab-goal-320');
    await page.keyboard.press('End');
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await reachable(page, target, '320px native End goal CTA', false);
    await page.keyboard.press('Home');
    await page.mouse.move(160, 450);
    await page.mouse.wheel(0, 2000);
    await expect.poll(async () => page.locator(target).evaluate(element => element.getBoundingClientRect().bottom)).toBeLessThan(800);
    await reachable(page, target, '320px native wheel goal CTA', false);
  });

  await check('Viewport matrix, new controls and CTA reachability', async () => {
    for (const width of [1440, 1024, 768, 390, 320]) {
      const page = await open(fixture(), 'goals', width);
      for (const name of ['home', 'goals', 'profile', 'journal', 'settings', 'life', 'practice']) {
        await route(page, name);
        await layout(page, `${name}-${width}`);
        if (name === 'home') await reachable(page, selector('journey-complete'), `home CTA ${width}`);
        if (name === 'goals') {
          await reachable(page, '.goals-view>div.section-tools [data-action="journey-new-goal"]', `new goal CTA ${width}`);
          await page.locator('.goals-view>div.section-tools [data-action="journey-new-goal"]').click();
          await layout(page, `goal-form-${width}`);
          await reachable(page, '#journey-goal-form button[type="submit"]', `goal form submit ${width}`);
          await page.keyboard.press('Escape');
        }
        if (name === 'settings') {
          await reachable(page, '.settings-view [data-action="import-backup"]', `restore CTA ${width}`);
          await page.locator('.settings-view [data-action="import-backup"]').click();
          await layout(page, `import-form-${width}`);
          await reachable(page, '#import-form button[type="submit"]', `import form submit ${width}`);
          await page.keyboard.press('Escape');
        }
      }
      await route(page, 'home');
      await page.locator(selector('journey-complete')).click();
      await layout(page, `result-form-${width}`);
      await reachable(page, '#project-result-form button[type="submit"]', `result form submit ${width}`);
      if (width === 390 || width === 1440) await snapshot(page, `result-form-${width}`);
      await page.keyboard.press('Escape');
      if (width <= 768) {
        await page.locator('.nav-more>summary').click();
        await layout(page, `mobile-more-${width}`);
        const bounds = await page.evaluate(() => {
          const header = document.querySelector('.sidebar').getBoundingClientRect();
          const items = [...document.querySelectorAll('.nav-more-items,.nav-more-items .nav-item,.nav-more-items .nav-group-label')].map(element => {
            const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
            let disclosed = true;
            for (let ancestor = element.parentElement; ancestor; ancestor = ancestor.parentElement) if (ancestor.tagName === 'DETAILS' && !ancestor.open && !ancestor.querySelector(':scope>summary')?.contains(element)) disclosed = false;
            return { label: (element.textContent || '').trim().slice(0, 100), left: rect.left, right: rect.right, width: rect.width, height: rect.height, visible: disclosed && style.visibility !== 'hidden' && style.display !== 'none' && rect.width > 0 && rect.height > 0 };
          }).filter(item => item.visible);
          return { viewport: innerWidth, headerHeight: header.height, items };
        });
        report.views.push({ name: `mobile-more-bounds-${width}`, ...bounds });
        assert.ok(bounds.headerHeight <= 66, `Mobile header should remain approximately 64px: ${JSON.stringify(bounds)}`);
        for (const item of bounds.items) assert.ok(item.left >= -1 && item.right <= bounds.viewport + 1, `More item leaves viewport: ${JSON.stringify(item)}`);
        await expect(page.locator('.nav-apps')).toHaveJSProperty('open', false);
        await moreGeometry(page, `mobile-more-labels-${width}`);
        await reachable(page, '.mobile-settings [data-page="settings"]', `mobile settings menu ${width}`);
        await snapshot(page, `mobile-more-${width}`);
        if (width === 390) await snapshot(page, 'mobile-more390');
        await page.locator('.nav-apps>summary').click();
        await moreGeometry(page, `mobile-more-apps-${width}`, true);
        await page.keyboard.press('Escape');
        await expect(page.locator('.nav-more')).toHaveJSProperty('open', false);
        await expect(page.locator('.nav-more>summary')).toBeFocused();
        await page.locator('.nav-more>summary').click();
        await page.mouse.click(12, 180);
        await expect(page.locator('.nav-more')).toHaveJSProperty('open', false);
      }
      const welcome = await open(initialState(), 'home', width);
      if (width === 390) await snapshot(welcome, 'welcome-initial-mobile390');
      await layout(welcome, `welcome-${width}`);
      await reachable(welcome, '.welcome-screen [data-action="journey-new-goal"]', `welcome goal CTA ${width}`);
      if (width === 390 || width === 320) await snapshot(welcome, `welcome-mobile-${width}`);
    }
  });

  await check('200% CSS layout stress and palette contrast samples', async () => {
    const page = await open(fixture(), 'goals');
    const tokens = await page.evaluate(() => { const style = getComputedStyle(document.documentElement); return Object.fromEntries(['--text', '--muted', '--bg', '--surface', '--paper', '--paper-light', '--ink', '--teal'].map(name => [name, style.getPropertyValue(name).trim()])); });
    for (const [foreground, background] of [['--text', '--bg'], ['--muted', '--bg'], ['--text', '--surface'], ['--muted', '--surface'], ['--ink', '--paper'], ['--ink', '--paper-light']]) {
      const contrast = ratio(tokens[foreground], tokens[background]);
      report.contrast.push({ foreground, background, ratio: contrast });
      assert.ok(contrast >= 4.5, `Palette text contrast ${foreground}/${background}: ${contrast}`);
    }
    for (const name of ['home', 'goals', 'settings']) {
      await route(page, name);
      await page.evaluate(() => { document.documentElement.style.zoom = '2'; });
      await layout(page, `css-zoom-200-${name}`);
      await reachable(page, name === 'home' ? selector('journey-complete') : name === 'goals' ? '.goals-view>div.section-tools [data-action="journey-new-goal"]' : '.settings-view [data-action="import-backup"]', `CSS zoom 200 ${name}`);
      await snapshot(page, `css-zoom-200-${name}`);
    }
    await page.evaluate(() => { document.documentElement.style.zoom = ''; });
  });

  assert.deepEqual(report.pageErrors, [], 'Unexpected application JavaScript errors');
  assert.deepEqual(report.resourceErrors, [], 'Unexpected resource failures outside the documented activity backend');
  report.sourceHashesAfter = await sourceHashes();
  report.changedDuringRun = Object.keys(report.sourceHashes).filter(name => report.sourceHashes[name] !== report.sourceHashesAfter[name]);
  assert.deepEqual(report.changedDuringRun, [], 'Production sources changed during this browser run; rerun the current version');
  report.status = 'passed';
} catch (error) {
  report.status = 'failed'; report.failure = { stage, message: error.message, stack: error.stack };
  if (activePage && !activePage.isClosed()) {
    try { await snapshot(activePage, `failure-${Date.now()}`); report.failure.url = activePage.url(); report.failure.body = (await activePage.locator('body').innerText()).slice(0, 9000); } catch {}
  }
  console.error(error.stack || error.message);
  process.exitCode = 1;
} finally {
  report.finishedAt = new Date().toISOString();
  for (const context of contexts) await context.close().catch(() => {});
  if (browser) await browser.close().catch(() => {});
  await new Promise(resolve => server.close(resolve));
  await writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2));
  console.log(`${report.status.toUpperCase()}: ${report.checks.length} scenarios; ${report.views.length} layout samples; report ${path.join(output, 'report.json')}`);
}
