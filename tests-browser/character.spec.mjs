import { test, expect } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import { initialState, transition, STORAGE_KEY } from '../dist/state.mjs';

// Geometry is only a browser-test fixture; the final asset has a separate acceptance test.
function fixtureModel() {
  const positions = new Float32Array([-.35, 0, -.18, .35, 0, -.18, .35, 2, -.18, -.35, 2, -.18, -.35, 0, .18, .35, 0, .18, .35, 2, .18, -.35, 2, .18]);
  const indices = new Uint16Array([0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5]);
  const binary = Buffer.concat([Buffer.from(positions.buffer), Buffer.from(indices.buffer)]);
  const json = Buffer.from(JSON.stringify({ asset: { version: '2.0', generator: 'Browser fixture only' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }], materials: [{ pbrMetallicRoughness: { baseColorFactor: [.45, .39, .23, 1], metallicFactor: 0, roughnessFactor: 1 } }], buffers: [{ byteLength: binary.length }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: positions.byteLength, target: 34962 }, { buffer: 0, byteOffset: positions.byteLength, byteLength: indices.byteLength, target: 34963 }], accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-.35, 0, -.18], max: [.35, 2, .18] }, { bufferView: 1, componentType: 5123, count: indices.length, type: 'SCALAR' }] }));
  const padded = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]);
  const header = Buffer.alloc(20); header.writeUInt32LE(0x46546c67); header.writeUInt32LE(2, 4); header.writeUInt32LE(28 + padded.length + binary.length, 8); header.writeUInt32LE(padded.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  const chunk = Buffer.alloc(8); chunk.writeUInt32LE(binary.length); chunk.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, padded, chunk, binary]);
}

async function useFixture(page) {
  await page.route('**/assets/character.glb', route => route.fulfill({ contentType: 'model/gltf-binary', body: fixtureModel() }));
}
async function openCharacter(page) {
  await page.goto('/#profile', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('[data-character-slot]')).toHaveAttribute('data-status', 'ready');
}

test('финальная GLB-модель присутствует и загружается с правильным MIME', async ({ page, request }) => {
  const path = new URL('../dist/assets/character.glb', import.meta.url);
  expect(existsSync(path), 'Нужна финальная модель из Meshy, тестовая геометрия её не заменяет').toBe(true);
  const bytes = readFileSync(path);
  expect(bytes.readUInt32LE(0)).toBe(0x46546c67);
  expect(bytes.length).toBeLessThanOrEqual(8 * 1024 * 1024);
  const document = JSON.parse(bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString('utf8'));
  expect(document.images?.length, 'Финальный персонаж должен иметь живописную текстуру').toBeGreaterThan(0);
  const triangles = document.meshes.flatMap(mesh => mesh.primitives).reduce((count, primitive) => count + document.accessors[primitive.indices ?? primitive.attributes.POSITION].count / 3, 0);
  expect(triangles).toBeLessThanOrEqual(100000);
  const asset = await request.get('/assets/character.glb');
  expect(asset.headers()['content-type']).toBe('model/gltf-binary');
  await openCharacter(page);
  const dimensions = await page.locator('model-viewer').evaluate(viewer => viewer.getDimensions());
  expect(dimensions.x).toBeGreaterThan(dimensions.y * .2);
  expect(dimensions.z).toBeGreaterThan(dimensions.y * .08);
});

test('вращение, приближение и сброс работают в настоящем просмотрщике', async ({ page }) => {
  await useFixture(page); await openCharacter(page);
  const initial = await page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit());
  await page.getByRole('button', { name: 'Вправо', exact: true }).click();
  await expect.poll(() => page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit().theta)).toBeGreaterThan(initial.theta + .4);
  await page.getByRole('button', { name: 'Приблизить', exact: true }).click();
  await expect.poll(() => page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit().radius)).toBeLessThan(initial.radius * .94);
  await page.getByRole('button', { name: 'Сбросить', exact: true }).click();
  await expect.poll(async () => Math.abs((await page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit().theta)) - initial.theta)).toBeLessThan(.02);
  await expect.poll(async () => Math.abs((await page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit().radius)) - initial.radius)).toBeLessThan(.03);
});

for (const width of [320, 390, 1440]) {
  test(`метки модели при ширине ${width} выбирают область и отключаются с обратной стороны`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await useFixture(page); await openCharacter(page);
    await expect(page.locator('.character-hotspot[data-visible]')).toHaveCount(4);
    const overlaps = await page.locator('.character-hotspot').evaluateAll(buttons => {
      const collisions = [];
      for (let index = 0; index < buttons.length; index++) for (let other = index + 1; other < buttons.length; other++) {
        const a = buttons[index].getBoundingClientRect(), b = buttons[other].getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) collisions.push([buttons[index].dataset.skill, buttons[other].dataset.skill]);
      }
      return collisions;
    });
    expect(overlaps, 'Кликабельные метки не должны накрывать друг друга').toEqual([]);
    for (const [id, name] of [['attention', 'Внимание'], ['communication', 'Общение'], ['craft', 'Мастерство'], ['body', 'Тело']]) {
      await page.locator(`.character-hotspot[data-skill="${id}"]`).click();
      await expect(page.locator('.character-detail h3')).toHaveText(name);
      await expect(page).toHaveURL(/#profile$/);
    }
    await page.locator('model-viewer').evaluate(viewer => { viewer.cameraOrbit = '180deg 80deg 105%'; viewer.jumpCameraToGoal(); });
    await expect(page.locator('.character-hotspot[data-visible]')).toHaveCount(0);
    await expect.poll(() => page.locator('.character-hotspot').evaluateAll(buttons => buttons.every(button => button.tabIndex === -1 && button.getAttribute('aria-hidden') === 'true' && getComputedStyle(button).pointerEvents === 'none'))).toBe(true);
    await expect(page.locator('.character-area:enabled')).toHaveCount(4);
  });
}

for (const [id, name] of [['attention', 'Внимание'], ['communication', 'Общение'], ['craft', 'Мастерство'], ['body', 'Тело']]) {
  test(`область ${name} открывает свою практику без изменения прогресса`, async ({ page }) => {
    await useFixture(page); await openCharacter(page);
    const saved = await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY);
    await page.locator(`.character-areas [data-skill="${id}"]`).click();
    await expect(page).toHaveURL(/#profile$/);
    await expect(page.locator('.character-detail h3')).toHaveText(name);
    await expect(page.locator('.character-area[aria-pressed=true]')).toHaveCount(1);
    await page.getByRole('button', { name: 'Открыть практики', exact: true }).click();
    await expect(page).toHaveURL(/#home$/);
    await expect(page.locator('.inspector .eyebrow')).toContainText(name);
    await expect(page.locator('.inspector')).toBeFocused();
    expect(await page.evaluate(key => localStorage.getItem(key), STORAGE_KEY)).toBe(saved);
  });
}

test('двадцать переходов сохраняют экземпляр, камеру и одну загрузку модели', async ({ page }) => {
  let requests = 0;
  page.on('request', request => { if (request.url().endsWith('/assets/character.glb')) requests++; });
  await useFixture(page); await openCharacter(page);
  await page.locator('model-viewer').evaluate(viewer => { window.characterReference = viewer; });
  await page.getByRole('button', { name: 'Вправо', exact: true }).click();
  await expect.poll(() => page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit().theta)).toBeGreaterThan(.4);
  for (let index = 0; index < 20; index++) {
    await page.getByRole('button', { name: 'Главная', exact: true }).click();
    await expect(page.locator('[data-character-parking] model-viewer')).toHaveCount(1);
    await page.waitForTimeout(30);
    await page.getByRole('button', { name: 'Персонаж', exact: true }).click();
    await expect(page.locator('[data-character-slot]')).toHaveAttribute('data-status', 'ready');
  }
  expect(await page.locator('model-viewer').evaluate(viewer => viewer === window.characterReference && viewer.isConnected)).toBe(true);
  expect(await page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit().theta)).toBeGreaterThan(.4);
  expect(requests).toBe(1);
  await expect(page.locator('model-viewer')).toHaveCount(1);
});

test('уход во время импорта не монтирует модель в удалённый слот', async ({ page }) => {
  await useFixture(page);
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/vendor/model-viewer-4.4.0.min.js', async route => { await gate; await route.continue(); });
  await page.goto('/#profile', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Главная', exact: true }).click();
  release();
  await expect(page.locator('[data-character-slot]')).toHaveCount(0);
  await expect(page.locator('model-viewer')).toHaveCount(0);
  await page.getByRole('button', { name: 'Персонаж', exact: true }).click();
  await expect(page.locator('[data-character-slot]')).toHaveAttribute('data-status', 'ready');
  await expect(page.locator('model-viewer')).toHaveCount(1);
});

for (const failure of ['model', 'vendor']) {
  test(`ошибка ${failure} оставляет постер и доступные области`, async ({ page }) => {
    await page.route(failure === 'model' ? '**/assets/character.glb' : '**/vendor/model-viewer-4.4.0.min.js', route => route.abort());
    await page.goto('/#profile');
    await expect(page.locator('[data-character-slot]')).toHaveAttribute('data-status', 'error');
    await expect(page.locator('.character-poster')).toBeVisible();
    await expect(page.locator('.character-area')).toHaveCount(4);
    await page.locator('.character-area[data-skill="body"]').press('Enter');
    await expect(page.locator('.character-detail h3')).toHaveText('Тело');
    await expect(page.locator('[data-action="character-camera"]:enabled')).toHaveCount(0);
  });
}

test('спокойный режим и reduced motion сохраняют ручное управление', async ({ page }) => {
  const confirmed = transition(initialState(), { type: 'confirm-profile', profile: { goal: 'Проверка карты персонажа', primaryRoute: 'create', secondaryRoute: null, minimumMinutes: 10, weeklyMinutes: 60, gameMode: 'quiet' } });
  expect(confirmed.ok).toBe(true);
  await page.addInitScript(({ key, state }) => localStorage.setItem(key, JSON.stringify(state)), { key: STORAGE_KEY, state: confirmed.state });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await useFixture(page); await openCharacter(page);
  await expect(page.locator('.character-explorer')).not.toContainText('XP');
  expect(await page.locator('model-viewer').evaluate(viewer => viewer.autoRotate)).toBe(false);
  expect(await page.locator('model-viewer').evaluate(viewer => viewer.interpolationDecay)).toBe(0);
  await page.getByRole('button', { name: 'Вправо', exact: true }).press('Enter');
  await expect.poll(() => page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit().theta)).toBeGreaterThan(.4);
});

test('перетаскивание мышью вращает модель', async ({ page }) => {
  await useFixture(page); await openCharacter(page);
  const box = await page.locator('[data-character-slot]').boundingBox();
  const initial = await page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit().theta);
  await page.mouse.move(box.x + box.width * .2, box.y + box.height * .4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .65, box.y + box.height * .4, { steps: 12 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs((await page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit().theta)) - initial)).toBeGreaterThan(.2);
});

test('касания вращают модель по горизонтали и прокручивают страницу по вертикали', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  try {
    await useFixture(page);
    await page.goto('http://127.0.0.1:4173/#profile');
    await expect(page.locator('[data-character-slot]')).toHaveAttribute('data-status', 'ready');
    await page.locator('[data-character-slot]').scrollIntoViewIfNeeded();
    const box = await page.locator('[data-character-slot]').boundingBox();
    const session = await context.newCDPSession(page);
    const initial = await page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit().theta);
    const swipe = async (from, to) => {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from[0], y: from[1] }] });
      for (let step = 1; step <= 12; step++) await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from[0] + (to[0] - from[0]) * step / 12, y: from[1] + (to[1] - from[1]) * step / 12 }] });
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    await swipe([box.x + box.width * .2, box.y + box.height * .4], [box.x + box.width * .7, box.y + box.height * .4]);
    await expect.poll(async () => Math.abs((await page.locator('model-viewer').evaluate(viewer => viewer.getCameraOrbit().theta)) - initial)).toBeGreaterThan(.2);
    const scroll = await page.evaluate(() => scrollY);
    await swipe([box.x + box.width * .5, box.y + box.height * .75], [box.x + box.width * .5, box.y + box.height * .25]);
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(scroll + 20);
  } finally { await context.close(); }
});

test('отсутствие WebGL оставляет рабочую карту областей', async ({ page }) => {
  await page.addInitScript(() => {
    for (const prototype of [HTMLCanvasElement.prototype, globalThis.OffscreenCanvas?.prototype].filter(Boolean)) {
      const getContext = prototype.getContext;
      prototype.getContext = function(type, ...args) { return /webgl/i.test(type) ? null : getContext.call(this, type, ...args); };
    }
  });
  await useFixture(page);
  await page.goto('/#profile');
  await expect(page.locator('[data-character-slot]')).toHaveAttribute('data-status', 'error');
  await expect(page.locator('.character-poster')).toBeVisible();
  await page.locator('.character-area[data-skill="body"]').click();
  await page.getByRole('button', { name: 'Открыть практики', exact: true }).click();
  await expect(page.locator('.inspector .eyebrow')).toContainText('Тело');
});

for (const width of [320, 390, 1440]) {
  test(`ширина ${width}: нет горизонтальной прокрутки, кнопки доступны`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await useFixture(page); await openCharacter(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const targets = await page.locator('.character-area, .character-controls button').evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().height));
    expect(targets.every(height => height >= 44)).toBe(true);
    await page.screenshot({ path: `artifacts/character-fixture-${width}.png`, fullPage: true });
  });
}
