import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { initialState, transition, isCompleted, totalXp } from '../dist/state.mjs';

const source = await readFile(new URL('../dist/app.mjs', import.meta.url), 'utf8');
const now = '2026-11-29T08:00:00Z';
function actualFunction(name) {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm')), next = /^(?:async )?function /gm;
  assert.ok(start >= 0, `Actual app function ${name} must exist`);
  next.lastIndex = start + 1;
  const end = next.exec(source)?.index;
  assert.ok(end > start, `Cannot isolate actual app function ${name}`);
  return source.slice(start, end);
}
const inputStart = source.indexOf("document.addEventListener('input', async event => {");
const inputEnd = source.indexOf("document.addEventListener('change', async event => {", inputStart);
assert.ok(inputStart >= 0 && inputEnd > inputStart, 'Actual input listener must exist');
const inputRegistration = source.slice(inputStart, inputEnd);

function harness() {
  let state = initialState(now);
  for (const action of [
    { type: 'save-project', id: 'game', title: 'Проверить игру', why: '', doneCriteria: 'Есть наблюдения', milestones: [{ id: 'invite', title: 'Пригласить друга', criterion: 'Друг согласился' }] },
    { type: 'add-task', id: 'invite-task', title: 'Написать другу', skillId: 'communication', minutes: 15, xp: 10, kind: 'once', projectId: 'game', milestoneId: 'invite' },
  ]) {
    const result = transition(state, action, now);
    assert.equal(result.ok, true, result.message); state = result.state;
  }
  let input, discard, savedRaw = JSON.stringify(state);
  const attempts = [], effects = [], classes = new Set();
  const status = { textContent: '', classList: { add: value => classes.add(value), remove: value => classes.delete(value) } };
  const form = {
    dataset: {},
    elements: { taskId: { value: 'invite-task' }, attemptId: { value: 'attempt-draft-test' }, outcome: { value: 'completed' }, help: { value: 'unknown' }, executionMode: { value: 'unknown' }, difficulty: { value: 'unknown' }, obstacle: { value: '' }, nextStep: { value: '' }, ifThen: { value: '' }, note: { value: '  Приглашение готово\n' }, url: { value: 'https://example.com/work' }, actualMinutes: { value: '0' }, closeMilestone: { checked: true, value: 'on' } },
    querySelector: selector => selector === '[data-project-draft-status]' ? status : selector === '[data-discard-unsaved]' ? discard || null : null,
    querySelectorAll: selector => selector === '[data-attempt-completed-only]' ? [{ hidden: false, querySelectorAll: () => [form.elements.closeMilestone] }] : [],
    append: element => { discard = element; },
  };
  const dialog = { open: true, querySelector: selector => selector === '#project-result-form' ? form : null, close() { this.open = false; effects.push('close'); } };
  const sandbox = {
    state, dialog, dialogRevision: state.revision, persistent: true, safeToSave: true, storageError: '', storageFails: false,
    timerInterval: 1, timerRunning: true,
    dirtyForms: new Set(), formSaves: new WeakMap(), formRevisions: new WeakMap(),
    isCompleted: (value, taskId) => isCompleted(value, taskId, now),
    FormData: class {
      constructor(value) { this.elements = value.elements; }
      get(name) { const field = this.elements[name]; return !field || field.disabled || Object.hasOwn(field, 'checked') && !field.checked ? null : field.value; }
      has(name) { return this.get(name) !== null; }
    },
    document: {
      addEventListener(type, listener) { assert.equal(type, 'input'); input = listener; },
      createElement(tag) { assert.equal(tag, 'button'); return { dataset: {}, remove() { discard = null; } }; },
    },
    cancelVoice: () => effects.push('voice-stop'), clearInterval: () => effects.push('timer-stop'),
  };
  // Models dispatch's storage-failure contract without simulating browser quota.
  sandbox.dispatch = async (action, options) => {
    attempts.push({ action, options });
    if (sandbox.storageFails) { sandbox.persistent = false; return { ok: false, state: sandbox.state, message: 'Запись отклонена тестовым хранилищем.' }; }
    const result = transition(sandbox.state, action, now);
    assert.equal(result.ok, true, result.message);
    sandbox.state = result.state; sandbox.persistent = true; savedRaw = JSON.stringify(result.state);
    return result;
  };
  vm.createContext(sandbox);
  vm.runInContext(`${actualFunction('queueFormSave')}\n${actualFunction('markFormDirty')}\n${actualFunction('saveProjectDraft')}\n${actualFunction('saveDiscoveryDraft')}\n${actualFunction('closeDialog')}\n${inputRegistration}`, sandbox, { filename: 'actual-project-draft-handlers.js' });
  return { sandbox, form, status, classes, attempts, effects, savedRaw: () => savedRaw, discard: () => discard, input: () => input({ target: { closest: selector => selector === '#project-result-form' ? form : null } }) };
}

test('actual input handler saves raw fields and updates the dialog revision without redrawing', async () => {
  const app = harness(), before = app.sandbox.dialogRevision;
  await app.input();
  const saved = JSON.parse(app.savedRaw()).projectStepDrafts['invite-task'];
  assert.equal(saved.note, app.form.elements.note.value);
  assert.equal(saved.url, app.form.elements.url.value);
  assert.equal(saved.actualMinutes, '0');
  assert.equal(saved.closeMilestone, true);
  assert.equal(app.sandbox.dialogRevision, before + 1);
  assert.equal(app.attempts[0].options.redraw, false);
  assert.equal(app.attempts[0].options.quiet, true);
  assert.equal(app.status.textContent, 'Черновик сохранён');
  assert.equal(totalXp(app.sandbox.state), 0);
  assert.equal(await app.sandbox.closeDialog(), true);
  assert.equal(app.attempts.length, 1, 'Closing an already saved draft must not write it again');
});

test('failed storage blocks actual close without losing input and successful retry resumes closing', async () => {
  const app = harness(), storedBefore = app.savedRaw(), text = app.form.elements.note.value;
  app.sandbox.storageFails = true;
  await app.input();
  assert.equal(await app.sandbox.closeDialog(), false);
  assert.equal(app.sandbox.dialog.open, true);
  assert.equal(app.sandbox.timerRunning, true);
  assert.deepEqual(app.effects, []);
  assert.equal(app.form.elements.note.value, text);
  assert.equal(app.savedRaw(), storedBefore);
  assert.equal(app.form.dataset.unsavedDraft, 'true');
  assert.equal(app.discard().dataset.action, 'close-unsaved-project-draft');
  assert.ok(app.classes.has('field-error'));
  app.sandbox.storageFails = false;
  assert.equal(await app.sandbox.closeDialog(), true);
  assert.equal(JSON.parse(app.savedRaw()).projectStepDrafts['invite-task'].note, text);
  assert.equal(app.sandbox.dialog.open, false);
  assert.equal(app.sandbox.dialogRevision, app.sandbox.state.revision);
  assert.equal(app.discard(), null);
  assert.equal(app.form.dataset.unsavedDraft, undefined);
  assert.equal(app.classes.has('field-error'), false);
});

test('external revision conflict leaves remote state and local form intact without dispatch', async () => {
  const app = harness();
  app.sandbox.state = { ...app.sandbox.state, revision: app.sandbox.state.revision + 1, projectStepDrafts: { 'invite-task': { note: 'Текст из другой вкладки', url: '', actualMinutes: '', closeMilestone: false, updatedAt: now } } };
  const remote = JSON.stringify(app.sandbox.state), local = app.form.elements.note.value;
  await app.input();
  assert.equal(await app.sandbox.closeDialog(), false);
  assert.equal(app.attempts.length, 0);
  assert.equal(JSON.stringify(app.sandbox.state), remote);
  assert.equal(app.form.elements.note.value, local);
  assert.equal(app.sandbox.dialog.open, true);
  assert.match(app.status.textContent, /другой вкладке/u);
  assert.equal(app.discard().dataset.action, 'close-unsaved-project-draft');
});

test('actual close after successful completion never recreates the atomically cleared draft', async () => {
  const app = harness();
  await app.input();
  const result = transition(app.sandbox.state, { type: 'complete-project-step', taskId: 'invite-task', note: 'Друг согласился', url: '', actualMinutes: 0, closeMilestone: true }, now);
  assert.equal(result.ok, true, result.message);
  app.sandbox.state = result.state;
  assert.equal(Object.hasOwn(app.sandbox.state.projectStepDrafts, 'invite-task'), false);
  app.form.dataset.skipDraft = 'true';
  const attempts = app.attempts.length;
  assert.equal(await app.sandbox.closeDialog(), true);
  assert.equal(app.attempts.length, attempts);
  assert.equal(Object.hasOwn(app.sandbox.state.projectStepDrafts, 'invite-task'), false);
  assert.equal(totalXp(app.sandbox.state), 10);
});

test('external completion preserves the local form and requires an explicit discard before closing', async () => {
  const app = harness();
  await app.input();
  const result = transition(app.sandbox.state, { type: 'complete-project-step', taskId: 'invite-task', note: 'Результат другой вкладки', url: '', actualMinutes: 5, closeMilestone: true }, now);
  assert.equal(result.ok, true, result.message);
  app.sandbox.state = result.state;
  const remote = JSON.stringify(result.state), local = app.form.elements.note.value, attempts = app.attempts.length;
  assert.equal(await app.sandbox.closeDialog(), false);
  assert.equal(app.sandbox.dialog.open, true);
  assert.equal(app.form.elements.note.value, local);
  assert.equal(JSON.stringify(app.sandbox.state), remote);
  assert.equal(app.attempts.length, attempts);
  assert.match(app.status.textContent, /завершён в другой вкладке/u);
  assert.equal(app.discard().dataset.action, 'close-unsaved-project-draft');
});

test('rapid draft inputs are serialized and close waits for the latest text instead of dropping it', async () => {
  const app = harness();
  const first = app.input();
  await Promise.resolve();
  app.form.elements.note.value = 'Последний полный текст черновика';
  const second = app.input();
  const closed = app.sandbox.closeDialog();
  await Promise.all([first, second]);
  assert.equal(await closed, true);
  assert.equal(JSON.parse(app.savedRaw()).projectStepDrafts['invite-task'].note, 'Последний полный текст черновика');
  assert.equal(app.sandbox.dialog.open, false);
  assert.equal(app.sandbox.dirtyForms.size, 0);
  assert.equal(totalXp(app.sandbox.state), 0);
});
