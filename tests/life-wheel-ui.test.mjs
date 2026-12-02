import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition } from '../dist/state.mjs';
import { LIFE_SPHERES } from '../dist/life-catalog.mjs';
import { renderLifeHome } from '../dist/life-ui.mjs';

const now = '2026-11-29T09:00:00Z';
const wheel = state => renderLifeHome(state).match(/<svg class="life-wheel-svg"[\s\S]*?<\/svg>/)[0];

test('sphere choices and goal come before the optional overview without duplicate controls', () => {
  const state = initialState(now), before = JSON.stringify(state), html = renderLifeHome(state);
  assert.ok(html.indexOf('class="life-sphere-choices"') < html.indexOf('id="life-selected-sphere"'));
  assert.ok(html.indexOf('id="life-current-goal"') < html.indexOf('class="life-area-score"'));
  assert.ok(html.indexOf('id="life-selected-sphere"') < html.indexOf('class="life-overview"'));
  assert.match(html, /<details class="life-overview" data-life-overview>/);
  assert.match(renderLifeHome(state, { lifeOverviewOpen: true }), /<details class="life-overview" data-life-overview open>/);
  assert.equal((html.match(/class="life-sphere-buttons"/g) || []).length, 1);
  assert.equal((html.match(/data-action="life-create-goal"/g) || []).length, 1);
  assert.ok(html.indexOf('class="life-history"') < html.indexOf('data-action="life-snapshot"'));
  assert.ok(html.includes('Сохранить оценки в истории'));
  assert.ok(!html.includes('<h2 id="life-title">Сферы жизни</h2>'));
  assert.ok(!html.includes('href="#life-current-goal"'), 'In-page anchors must not replace the SPA route');
  assert.equal(JSON.stringify(state), before);
});

test('wheel labels use bounded symmetric slots while keeping the original centered scale', () => {
  const state = initialState(now), before = structuredClone(state), html = wheel(state);
  const slots = [...html.matchAll(/<foreignObject class="life-wheel-label(?: life-wheel-label-pole)?" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(match => match.slice(1).map(Number));
  assert.equal(slots.length, 8);
  assert.deepEqual([...html.matchAll(/<span class="life-wheel-number">(\d)<\/span>/g)].map(match => Number(match[1])), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.deepEqual([...renderLifeHome(state).matchAll(/<span class="life-sphere-number" aria-hidden="true">(\d)<\/span>/g)].map(match => Number(match[1])), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.ok(slots[0][1] + slots[0][3] <= 80);
  assert.ok(slots[4][1] >= 560);
  for (const [x, y, width, height] of slots) {
    assert.ok(x >= 0 && y >= 0 && x + width <= 720 && y + height <= 640);
    assert.ok(slots.some(([otherX, otherY, otherWidth, otherHeight]) => otherX === 720 - x - width && otherY === y && otherWidth === width && otherHeight === height));
    assert.ok(slots.some(([otherX, otherY, otherWidth, otherHeight]) => otherX === x && otherY === 640 - y - height && otherWidth === width && otherHeight === height));
  }
  const rings = [...html.matchAll(/<circle cx="360" cy="320" r="([\d.]+)"/g)].map(match => Number(match[1]));
  assert.equal(rings.length, 10);
  assert.equal(rings.at(-1), 208);
  const scale = [...html.matchAll(/<text x="([\d.]+)" y="([\d.]+)" text-anchor="(middle|end)" dominant-baseline="central"[^>]*>(\d+)<\/text>/g)].map(match => [Number(match[4]), Number(match[1]), Number(match[2]), match[3]]);
  assert.deepEqual(scale, [[0, 360, 320, 'middle'], [5, 360, 216, 'middle'], [10, 360, 112, 'middle']]);
  assert.deepEqual(state, before);
});

test('long names remain intact and escaped in wheel labels and full sphere choices', () => {
  let state = initialState(now);
  const names = ['Ш'.repeat(80), '<img onerror="alert(1)"> & своё дело', 'Оченьдлинноеназвание без раннего пробела'];
  names.forEach((name, index) => {
    const result = transition(state, { type: 'life-rate', sphereId: LIFE_SPHERES[index].id, name, score: index === 0 ? 0 : null, target: 7, importance: null, note: '', intent: '', mode: 'unselected' }, now);
    assert.equal(result.ok, true, result.message);
    state = result.state;
  });
  const html = renderLifeHome(state), svg = wheel(state);
  assert.ok(svg.includes(`<span class="life-wheel-name">${names[0]}</span>`));
  assert.ok(html.includes(`aria-hidden="true">1</span>${names[0]}</strong>`));
  assert.ok(svg.includes('&lt;img onerror=&quot;alert(1)&quot;&gt; &amp; своё дело'));
  assert.ok(!svg.includes('<img'));
  assert.ok(svg.includes(`<span class="life-wheel-name">${names[2]}</span>`));
  assert.ok(html.includes('Оценка: 0 из 10'));
  assert.ok(html.includes('Оценка: не выбрана'));
});
