import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { initialState, transition, totalXp } from '../dist/state.mjs';
import { LIFE_SPHERES } from '../dist/life-catalog.mjs';
import { lifeSphereForm, renderLifeHome } from '../dist/life-ui.mjs';

const now = '2026-11-29T09:00:00Z';
const source = await readFile(new URL('../dist/app.mjs', import.meta.url), 'utf8');
const checkedScore = html => [...html.matchAll(/<input type="radio" name="score" value="([^"]*)"([^>]*)>/g)].filter(match => /\bchecked\b/.test(match[2])).map(match => match[1]);
const fixture = () => transition(initialState(now), { type: 'life-rate', sphereId: 'work', name: '', score: 3, target: 8, importance: 4, note: 'Прежняя заметка <с деталями>', intent: 'Сохранить удобный рабочий ритм', mode: 'later' }, now).state;

function actualFunction(name) {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm')), next = /^(?:async )?function /gm;
  assert.ok(start >= 0, `Actual ${name} helper exists`);
  next.lastIndex = start + 1;
  const end = next.exec(source)?.index;
  assert.ok(end > start, `Actual ${name} helper can be isolated`);
  return source.slice(start, end);
}

function actualListener(type, endMarker) {
  const registration = `document.addEventListener('${type}', async event => {`;
  const start = type === 'submit' ? source.lastIndexOf(registration, source.indexOf('const form = event.target, formId =')) : source.indexOf(registration);
  const end = source.indexOf(endMarker, start + 1);
  assert.ok(start >= 0 && end > start, `Actual ${type} listener can be isolated`);
  return source.slice(start, end);
}

function harness(state = fixture()) {
  const listeners = {}, effects = [], actions = [], notifications = [], renderedStates = [], errors = { textContent: '' };
  let savedRaw = JSON.stringify(state), opened;
  const dialog = { open: false, querySelector: selector => ({ focus: () => effects.push(`form-focus:${selector}`) }) };
  const sandbox = {
    state, ui: { lifeSphere: 'work' }, dialog, dialogRevision: state.revision,
    storageFails: false, LIFE_SPHERES, lifeSphereForm,
    dirtyForms: new Set(), formRevisions: new WeakMap(),
    currentDayIsVisible: () => true, flushAssessmentAnswer: () => true,
    transition: (value, action) => transition(value, action, now),
    render: () => { effects.push('render'); renderedStates.push(JSON.stringify(sandbox.state)); },
    notify: (message, error = false) => notifications.push({ message, error }),
    closeDialog: () => { dialog.open = false; effects.push('close'); },
    dialogShell: (title, subtitle, html) => { opened = { title, subtitle, html }; dialog.open = true; sandbox.dialogRevision = sandbox.state.revision; effects.push('open'); return true; },
    document: {
      addEventListener: (type, listener) => { assert.equal(listeners[type], undefined); listeners[type] = listener; },
      querySelector: selector => ({ focus: () => effects.push(`page-focus:${selector}`) }),
    },
    FormData: class {
      constructor(form) { this.fields = form.fields; }
      get(name) { return Object.hasOwn(this.fields, name) ? this.fields[name] : null; }
      has(name) { return Object.hasOwn(this.fields, name); }
    },
  };
  sandbox.dispatch = async (action, options = {}) => {
    actions.push(structuredClone(action));
    if (sandbox.storageFails) return { ok: false, state: sandbox.state, message: 'Тестовое хранилище отклонило запись.' };
    const result = transition(sandbox.state, action, now);
    assert.equal(result.ok, true, result.message);
    sandbox.state = result.state; savedRaw = JSON.stringify(result.state);
    effects.push('save');
    if (options.redraw !== false) sandbox.render();
    return result;
  };
  vm.createContext(sandbox);
  const numberHelper = source.match(/^const numberOrNull = .*;$/m)?.[0];
  assert.ok(numberHelper, 'Actual number conversion helper exists');
  vm.runInContext(`${numberHelper}\n${actualFunction('openLifeSphere')}\n${actualListener('click', "\ndocument.addEventListener('input',")}\n${actualListener('submit', "\ndialog.addEventListener('cancel',")}`, sandbox, { filename: 'actual-life-wheel-handlers.js' });
  return {
    sandbox, effects, actions, notifications, renderedStates, errors, dialog,
    savedRaw: () => savedRaw,
    opened: () => opened,
    async click(dataset, tagName = 'path') {
      const control = { dataset, tagName, disabled: false };
      await listeners.click({ target: { closest: selector => selector === '[data-action]' ? control : null }, preventDefault() {} });
    },
    async submit(fields) {
      dialog.open = true;
      const form = { fields, getAttribute: name => name === 'id' ? 'life-sphere-form' : null, closest: selector => selector === '#dialog' ? dialog : null, querySelector: selector => selector === '.field-error' ? errors : null };
      await listeners.submit({ target: form, preventDefault() {} });
      return form;
    },
  };
}

test('manual settings keep unknown distinct from zero and hide target among optional fields', () => {
  const state = initialState(now), before = JSON.stringify(state);
  assert.deepEqual(checkedScore(lifeSphereForm(state, 'work')), ['']);
  const rated = transition(state, { type: 'life-rate', sphereId: 'work', score: 0, target: 10 }, now).state;
  const html = lifeSphereForm(rated, 'work'), advancedStart = html.indexOf('<details class="life-sphere-details">');
  assert.deepEqual(checkedScore(html), ['0']);
  assert.match(html.slice(advancedStart), /name="target"[\s\S]*?<option value="10" selected>10<\/option>/);
  assert.ok(!html.slice(0, advancedStart).includes('name="target"'));
  assert.equal((html.match(/type="radio" name="score"/g) || []).length, 12);
  assert.equal(JSON.stringify(state), before);
  assert.equal(totalXp(state), 0);
});

test('collapsed advanced section retains raw blank name and enabled optional controls', () => {
  const state = fixture(), before = JSON.stringify(state), html = lifeSphereForm(state, 'work');
  const advanced = html.match(/<details class="life-sphere-details">([\s\S]*?)<\/details>/)?.[1];
  assert.ok(advanced, 'Advanced fields are inside a closed native details element');
  assert.match(advanced, /name="name"[^>]*value=""[^>]*placeholder="Работа"/);
  for (const name of ['target', 'name', 'importance', 'note', 'intent', 'mode']) assert.match(advanced, new RegExp(`name="${name}"`));
  assert.ok(!/\bdisabled\b/.test(advanced), 'Closed advanced fields remain successful form controls');
  assert.match(advanced, /Прежняя заметка &lt;с деталями&gt;/);
  assert.match(advanced, /<option value="later" selected>/);
  assert.ok(!advanced.includes('value="focus"'));
  assert.equal(JSON.stringify(state), before);
});

test('native wheel hit layers select nearest integer bands and zero belongs to the selected sphere', () => {
  const state = fixture(), before = JSON.stringify(state);
  const html = renderLifeHome(state, { lifeSphere: 'health' });
  const hits = [...html.matchAll(/<path class="life-wheel-hit" d="([^"]+)" fill="transparent" data-action="life-wheel-rate" data-sphere="([^"]+)" data-value="(\d+)"/g)].map(match => ({ radius: Number(match[1].match(/A([\d.]+)/)?.[1]), sphere: match[2], value: Number(match[3]) }));
  assert.equal(hits.length, 80);
  for (const sphere of LIFE_SPHERES) {
    const layers = hits.filter(hit => hit.sphere === sphere.id);
    assert.deepEqual(layers.map(hit => hit.value), [10, 9, 8, 7, 6, 5, 4, 3, 2, 1]);
    for (let value = 1; value <= 10; value++) {
      const visibleHit = layers.filter(hit => hit.radius >= value * 20.8).at(-1);
      assert.equal(visibleHit?.value, value, `${sphere.id}: visual ring ${value} hits its own band`);
    }
    const boundary = 4.5 * 20.8;
    assert.equal(layers.filter(hit => hit.radius >= boundary - .01).at(-1).value, 4);
    assert.equal(layers.filter(hit => hit.radius >= boundary + .01).at(-1).value, 5);
    assert.equal(layers[0].radius, 221);
    assert.equal(layers.filter(hit => hit.radius >= 219).at(-1).value, 10);
  }
  assert.match(html, /<circle class="life-wheel-hit life-wheel-zero" cx="360" cy="320" r="10\.4"[^>]*data-sphere="health" data-value="0"/);
  assert.ok(html.indexOf('life-wheel-zero') > html.lastIndexOf('<path class="life-wheel-hit"'));
  const fill = html.match(/<path class="life-wheel-value" d="M360 320L([\d.-]+) ([\d.-]+)A([\d.]+) [\d.]+ 0 0 1 ([\d.-]+) ([\d.-]+)Z"/);
  assert.ok(fill, 'Saved rating has a visible sector');
  const rings = [...html.matchAll(/<circle cx="360" cy="320" r="([\d.]+)"/g)].map(match => Number(match[1]));
  assert.equal(Number(fill[3]), rings[state.life.areas.work.score - 1], 'Fill ends at the scored ring, not at the rounded hit boundary');
  const angle = (x, y) => Math.atan2(Number(y) - 320, Number(x) - 360) * 180 / Math.PI;
  assert.ok(Math.abs(angle(fill[4], fill[5]) - angle(fill[1], fill[2]) - 45) < .01, 'Fill occupies the complete 45-degree sector');
  const selected = renderLifeHome(state, { lifeSphere: 'work' });
  const savedPath = selected.match(/class="life-wheel-value" d="([^"]+)"/)[1];
  assert.equal(selected.match(/class="life-wheel-selection" d="([^"]+)"/)[1], savedPath, 'Selected contour follows the saved ring without an unfilled cap');
  assert.ok(!html.includes('class="life-wheel-selection"'), 'An unknown sphere has no misleading ten-point contour');
  const zero = transition(state, { type: 'life-rate', sphereId: 'work', score: 0 }, now).state;
  assert.ok(!renderLifeHome(zero, { lifeSphere: 'work' }).includes('class="life-wheel-selection"'), 'Zero has no filled contour');
  assert.equal(JSON.stringify(state), before);
});

test('actual pointer and inline keyboard handlers immediately save only the current rating without a modal', async () => {
  for (const [value, tagName] of [['0', 'path'], ['5', 'path'], ['10', 'BUTTON'], ['', 'BUTTON']]) {
    const app = harness(), before = app.savedRaw();
    app.sandbox.ui.lifeComparison = 'target';
    await app.click({ action: 'life-wheel-rate', sphere: 'work', value }, tagName);
    const saved = app.sandbox.state, previous = JSON.parse(before), expected = value === '' ? null : Number(value);
    assert.equal(saved.life.areas.work.score, expected);
    assert.deepEqual(app.actions, [{ type: 'life-rate', sphereId: 'work', score: expected }]);
    assert.equal(saved.revision, previous.revision + 1);
    const normalized = structuredClone(saved);
    normalized.revision = previous.revision;
    normalized.life.areas.work.score = previous.life.areas.work.score;
    normalized.life.areas.work.updatedAt = previous.life.areas.work.updatedAt;
    assert.deepEqual(normalized, previous, 'Target, notes, modes, names, other areas and all unrelated profile fields stay exact');
    assert.equal(totalXp(saved), totalXp(previous));
    assert.equal(app.dialog.open, false);
    assert.equal(app.opened(), undefined);
    assert.deepEqual(app.effects, ['save', 'render']);
    assert.equal(app.notifications.length, 1);
    assert.equal(app.notifications[0].error, false);
  }
});

test('inline controls expose one current score and ignore the removed comparison mode', () => {
  const state = fixture(), html = renderLifeHome(state, { lifeSphere: 'work', lifeComparison: 'target' });
  assert.equal(html, renderLifeHome(state, { lifeSphere: 'work', lifeComparison: 'current' }));
  assert.ok(!html.includes('life-comparison'));
  const controls = html.match(/<div class="life-quick-ratings"[^>]*>([\s\S]*?)<\/div>/)?.[1];
  assert.ok(controls);
  const buttons = [...controls.matchAll(/<button type="button"[^>]*data-value="([^"]*)"[^>]*data-focus="([^"]+)"[^>]*aria-pressed="(true|false)"[^>]*aria-label="([^"]+)"/g)];
  assert.deepEqual(buttons.map(match => match[1]), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '']);
  assert.deepEqual(buttons.filter(match => match[3] === 'true').map(match => match[1]), ['3']);
  assert.equal(new Set(buttons.map(match => match[2])).size, 12);
  assert.equal(buttons.at(-1)[2], 'life-rating-work-unknown');
  assert.equal(buttons.at(-1)[4], 'Убрать оценку');
});

test('reselecting the same score is a no-op and invalid bands never open or save anything', async () => {
  const app = harness(), before = app.savedRaw();
  for (const [sphere, value] of [['work', '-1'], ['work', '11'], ['work', '2.5'], ['work', 'NaN'], ['missing', '5']]) await app.click({ action: 'life-wheel-rate', sphere, value });
  assert.equal(app.opened(), undefined);
  assert.deepEqual(app.effects, []);
  await app.click({ action: 'life-wheel-rate', sphere: 'work', value: '3' });
  assert.equal(app.savedRaw(), before);
  assert.equal(JSON.stringify(app.sandbox.state), before);
  assert.deepEqual(app.effects, ['render']);
  assert.equal(app.notifications.length, 0);
  assert.equal(app.actions.length, 0);
});

test('manual notes button still opens the optional editor without writing state', async () => {
  const app = harness(), before = app.savedRaw();
  await app.click({ action: 'life-edit-sphere', sphere: 'work' }, 'BUTTON');
  assert.deepEqual(checkedScore(app.opened().html), ['3']);
  assert.equal(app.savedRaw(), before);
  assert.equal(app.actions.length, 0);
});

test('immediate storage failure redraws the old score and reports an error without false success', async () => {
  const app = harness(), before = app.savedRaw();
  app.sandbox.storageFails = true;
  await app.click({ action: 'life-wheel-rate', sphere: 'work', value: '0' });
  assert.equal(app.savedRaw(), before);
  assert.equal(JSON.stringify(app.sandbox.state), before);
  assert.deepEqual(app.renderedStates, [before]);
  assert.equal(app.opened(), undefined);
  assert.equal(app.dialog.open, false);
  assert.deepEqual(app.notifications, [{ message: 'Тестовое хранилище отклонило запись.', error: true }]);
  app.sandbox.storageFails = false;
  await app.click({ action: 'life-wheel-rate', sphere: 'work', value: '0' });
  assert.equal(app.sandbox.state.life.areas.work.score, 0);
  assert.equal(app.sandbox.state.life.areas.work.target, 8);
  assert.equal(app.sandbox.state.revision, JSON.parse(before).revision + 1);
  assert.equal(app.notifications.at(-1).error, false);
  assert.equal(app.actions.length, 2);
});

test('actual compact submit preserves omitted fields and distinguishes explicit zero from unknown', async () => {
  for (const [fields, expected] of [[{ score: '0' }, { score: 0, target: 8 }], [{ score: '' }, { score: null, target: 8 }], [{ target: '0' }, { score: 3, target: 0 }]]) {
    const app = harness(), before = structuredClone(app.sandbox.state);
    await app.submit({ sphereId: 'work', ...fields });
    const saved = app.sandbox.state.life.areas.work;
    for (const name of ['name', 'importance', 'note', 'intent', 'mode']) assert.equal(saved[name], before.life.areas.work[name]);
    assert.equal(saved.score, expected.score);
    assert.equal(saved.target, expected.target);
    assert.equal(app.actions.length, 1);
    assert.deepEqual(Object.keys(app.actions[0]).sort(), ['type', 'sphereId', ...Object.keys(fields)].sort());
    assert.equal(totalXp(app.sandbox.state), totalXp(before));
    assert.equal(app.dialog.open, false);
  }
});

test('actual submit includes enabled advanced values and permits explicit clearing', async () => {
  const app = harness();
  await app.submit({ sphereId: 'work', score: '6', target: '8', name: '', importance: '4', note: 'Прежняя заметка <с деталями>', intent: 'Сохранить удобный рабочий ритм', mode: 'later' });
  assert.equal(app.sandbox.state.life.areas.work.name, '');
  assert.equal(app.sandbox.state.life.areas.work.note, 'Прежняя заметка <с деталями>');
  assert.equal(app.sandbox.state.life.areas.work.importance, 4);
  app.sandbox.dialogRevision = app.sandbox.state.revision;
  await app.submit({ sphereId: 'work', note: '', intent: '', importance: '', mode: 'unselected' });
  assert.equal(app.sandbox.state.life.areas.work.score, 6);
  assert.equal(app.sandbox.state.life.areas.work.target, 8);
  assert.equal(app.sandbox.state.life.areas.work.note, '');
  assert.equal(app.sandbox.state.life.areas.work.intent, '');
  assert.equal(app.sandbox.state.life.areas.work.importance, null);
  assert.equal(app.sandbox.state.life.areas.work.mode, 'unselected');
});

test('actual save failure retains the form proposal and exact state until explicit retry', async () => {
  const app = harness(), before = app.savedRaw(), fields = { sphereId: 'work', score: '0', target: '9' };
  app.sandbox.storageFails = true;
  const form = await app.submit(fields);
  assert.equal(app.savedRaw(), before);
  assert.equal(JSON.stringify(app.sandbox.state), before);
  assert.deepEqual(form.fields, fields);
  assert.equal(app.dialog.open, true);
  assert.deepEqual(app.effects, []);
  assert.match(app.errors.textContent, /отклонило/);
  app.sandbox.storageFails = false;
  await app.submit(fields);
  assert.equal(app.sandbox.state.life.areas.work.score, 0);
  assert.equal(app.sandbox.state.life.areas.work.target, 9);
  assert.equal(app.sandbox.state.revision, JSON.parse(before).revision + 1);
  assert.deepEqual(app.effects, ['save', 'render', 'close']);
  assert.equal(app.actions.length, 2);
});

test('actual stale-dialog guard refuses a wheel proposal before dispatch', async () => {
  const app = harness(), before = app.savedRaw();
  app.sandbox.dialogRevision--;
  await app.submit({ sphereId: 'work', score: '10' });
  assert.equal(app.savedRaw(), before);
  assert.equal(app.actions.length, 0);
  assert.equal(app.dialog.open, true);
  assert.match(app.errors.textContent, /Данные изменились/);
});
