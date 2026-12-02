import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { initialState, upgradeState, validState, transition, dayKey, isCompleted, totalXp, developmentPoints, STORAGE_KEY, BACKUP_KEY } from '../dist/state.mjs';
import { journeyModel } from '../dist/journey-core.mjs';
import { renderSimpleHome, journeyGoalForm, journeyStepForm, journeyReflectionForm } from '../dist/simple-home-ui.mjs';
import { renderDailyHome, renderDailyPlan, renderDailyTrackers, renderDailyReview, renderDailyAnalytics, dailyHomeModel, dailyHabitForm, dailyMinimumForm, dailyScheduleForm, dailyMainForm, dailyFocusForm, dailyMarkForm, dailyCampaignForm } from '../dist/daily-ui.mjs';
import { projectResultForm } from '../dist/projects-ui.mjs';
import { escape, quietMode } from '../dist/profile-ui.mjs';
import { renderLifeHome, renderLifePortrait } from '../dist/life-ui.mjs';
import { projectAttemptView } from '../dist/attempt-core.mjs';
import { renderDiscovery, discoveryForm, discoveryStrengthForm } from '../dist/discovery-ui.mjs';
import { DISCOVERY_FIELDS } from '../dist/discovery-core.mjs';
import { CHARACTER_SKILLS } from '../dist/character-catalog.mjs';

const source = (await readFile(new URL('../dist/app.mjs', import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
const now = new Date().toISOString();
const completionKey = `${dayKey(now)}:first-step`;
function actualFunction(name) {
  const start = source.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm')), end = source.indexOf('\n}\n', start);
  assert.ok(start >= 0 && end > start, `Actual app function ${name} must remain available`);
  return source.slice(start, end + 2);
}
function actualListener(type, async = false) {
  const registration = `document.addEventListener('${type}', ${async ? 'async ' : ''}event => {`;
  const start = type === 'submit' ? source.lastIndexOf(registration, source.indexOf('const form = event.target, formId =')) : source.indexOf(registration);
  const end = source.indexOf('\n});', start);
  assert.ok(start >= 0 && end > start, `Actual ${type} listener must remain available`);
  return source.slice(start, end + 4);
}
const helpers = ['hasDirtyForms', 'adoptProgress', 'syncStoredState', 'storageIsCurrent', 'withProgressWrite', 'commitState', 'dispatch', 'queueFormSave', 'saveProjectDraft', 'saveDiscoveryDraft', 'closeDialog', 'dialogShell', 'openCompletedResult', 'openJourneyReview', 'navigate', 'currentDayIsVisible', 'renderNavigation', 'render', 'renderHome'].map(actualFunction).join('\n');
const decode = text => String(text || '').replaceAll('&#10;', '\n').replaceAll('&#39;', "'").replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
const attr = (text, name) => decode(text.match(new RegExp(`(?:^|\\s)${name}="([^"]*)"`))?.[1] || '');

function fixture(completed = false) {
  let state = initialState(now);
  for (const action of [
    { type: 'journey-create-project', project: { id: 'idea', title: 'Проверить одну идею', why: '', doneCriteria: 'Есть первый отклик', strengths: ['Разработка идей'] }, sphereId: 'growth' },
    { type: 'add-task', id: 'first-step', title: 'Показать три варианта другу', skillId: 'communication', minutes: 15, xp: 15, kind: 'once', projectId: 'idea' },
    ...(completed ? [{ type: 'complete-project-step', taskId: 'first-step', note: 'Друг выбрал один вариант', actualMinutes: 12 }] : [{ type: 'save-project-step-draft', taskId: 'first-step', note: 'Друг выбрал один вариант', url: '', actualMinutes: '12', closeMilestone: false }]),
  ]) {
    const result = transition(state, action, now);
    assert.equal(result.ok, true, result.message); state = result.state;
  }
  return state;
}

function portraitGoalButton(state, sphereId = 'sport') {
  const html = renderLifePortrait(state, { lifeSphere: sphereId });
  const button = [...html.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].find(match => attr(match[1], 'data-action') === 'journey-new-goal');
  assert.ok(button, 'The actual strengths view must provide its short goal entry point');
  assert.equal(decode(button[2]), 'Создать цель');
  const dataset = Object.fromEntries([...button[1].matchAll(/data-([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), decode(value)]));
  assert.equal(dataset.sphere, sphereId);
  return dataset;
}

function harness(state = fixture(), initialForm = 'result') {
  const effects = [], writes = [], notices = [], listeners = new Map(), values = new Map([[STORAGE_KEY, JSON.stringify(state)]]);
  let form, html = '', storageFails = false;
  let authoritativeRaw = JSON.stringify(state), storedRevision = 0, writeQueue = Promise.resolve();
  let generatedIds = 0;
  const app = { innerHTML: '' }, main = { focus() { effects.push('focus'); } };
  const dialog = {
    open: false,
    get innerHTML() { return html; },
    set innerHTML(value) {
      html = value;
      const match = value.match(/<form\b([^>]*)>([\s\S]*?)<\/form>/);
      if (!match) { form = null; return; }
      const id = attr(match[1], 'id'), body = match[2], elements = {};
      for (const field of body.matchAll(/<input\b([^>]*)>/g)) {
        const name = attr(field[1], 'name');
        if (name) elements[name] = { value: attr(field[1], 'value'), ...(attr(field[1], 'type') === 'checkbox' ? { checked: /\bchecked\b/.test(field[1]) } : {}) };
      }
      for (const field of body.matchAll(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/g)) elements[attr(field[1], 'name')] = { value: decode(field[2]) };
      for (const field of body.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
        const options = [...field[2].matchAll(/<option\b([^>]*)>/g)], chosen = options.find(option => /\bselected\b/.test(option[1])) || options[0];
        elements[attr(field[1], 'name')] = { value: chosen ? attr(chosen[1], 'value') : '' };
      }
      const error = { textContent: '' };
      form = { id, elements, error, dataset: {}, isConnected: true, getAttribute: name => name === 'id' ? id : null, closest: selector => selector === '#dialog' ? dialog : null, querySelector: selector => selector === '.field-error' ? error : null };
    },
    querySelector(selector) { return form && (selector === `#${form.id}` || selector === 'form') ? form : null; },
    querySelectorAll: selector => selector === 'form' && form ? [form] : [],
    close() { this.open = false; effects.push('close'); },
    showModal() { this.open = true; effects.push('show'); },
  };
  const sandbox = {
    state, app, dialog, page: 'home', ui: {}, dialogRevision: state.revision, dialogOpener: null, dialogFocusKey: null,
    persistent: true, safeToSave: true, storageError: '', lastSavedRaw: JSON.stringify(state), pendingProposal: null, pendingAssistantContext: null,
    progressSnapshot: authoritativeRaw, progressRevision: 0, persistenceReady: true, pendingWrites: 0, progressChannel: null,
    dirtyForms: new Set(), formSaves: new WeakMap(), formRevisions: new WeakMap(), activityJournalVisible: false, activityJournalDay: null,
    timerInterval: 1, timerRunning: false, discoverySaveTimeout: null, selectedSkill: 'attention', focusPractice: false, displayedDay: dayKey(now),
    STORAGE_KEY, BACKUP_KEY, validState, upgradeState,
    transition: (value, action) => transition(value, action, now), dayKey: value => dayKey(value === undefined ? now : value),
    isCompleted: (value, id) => isCompleted(value, id, now), journeyModel: value => journeyModel(value, now), journeyGoalForm, journeyStepForm, journeyReflectionForm, projectResultForm, renderSimpleHome, renderDailyHome, renderDailyPlan, renderDailyTrackers, renderDailyReview, renderDailyAnalytics, dailyHomeModel, dailyHabitForm, dailyMinimumForm, dailyScheduleForm, dailyMainForm, dailyFocusForm, dailyMarkForm, dailyCampaignForm, renderLifeHome, renderDiscovery, discoveryForm, discoveryStrengthForm, DISCOVERY_FIELDS, CHARACTER_SKILLS, projectAttemptView, quietMode, totalXp, developmentPoints, escape,
    newId: prefix => `${prefix}-journey-test-${++generatedIds}`,
    numberOrNull: value => value === '' || value === null ? null : Number(value),
    storage: { getItem: name => values.get(name) ?? null, setItem(name, value) { if (storageFails) throw new Error('Test storage write failure'); writes.push(name); values.set(name, value); } },
    progressStore: {
      async read() { await writeQueue; return { raw: authoritativeRaw, revision: storedRevision }; },
      write(change, { backup = false } = {}) {
        const operation = writeQueue.then(() => {
          const update = change(authoritativeRaw);
          if (!Object.hasOwn(update, 'raw')) return { snapshot: { raw: authoritativeRaw, revision: storedRevision }, result: update.result, changed: false };
          if (storageFails) throw new Error('Test storage write failure');
          if (backup) values.set(BACKUP_KEY, authoritativeRaw);
          authoritativeRaw = update.raw; storedRevision++; values.set(STORAGE_KEY, authoritativeRaw); writes.push(STORAGE_KEY);
          return { snapshot: { raw: authoritativeRaw, revision: storedRevision }, result: update.result, changed: true };
        });
        writeQueue = operation.catch(() => {}); return operation;
      },
    },
    FormData: class {
      constructor(value) { this.elements = value.elements; }
      get(name) { const field = this.elements[name]; return !field || field.disabled || Object.hasOwn(field, 'checked') && !field.checked ? null : field.value; }
      has(name) { return this.get(name) !== null; }
    },
    document: {
      activeElement: null, documentElement: { dataset: {} },
      addEventListener(type, listener) { assert.equal(listeners.has(type), false); listeners.set(type, listener); },
      querySelector: selector => selector === '#main' ? main : null,
    },
    characterStage: { park() {}, sync() {} },
    selectedTitle: () => 'Исследователь', icon: () => '', frontSchoolUrl: () => 'http://127.0.0.1:4180/',
    renderPracticeHome: () => '<section id="practice-route-sentinel">Прежние практики</section>',
    renderAssessmentProfile: () => renderLifePortrait(sandbox.state, sandbox.ui),
    renderConversationProfile: () => '',
    cancelVoice() {}, attachVoice() {}, clearInterval() {}, clearTimeout() {},
    notify: message => notices.push(message), focusPage: () => effects.push('focus'), flushAnswer: () => true, flushAssessmentAnswer: () => true,
    location: { hash: '#home' },
  };
  vm.createContext(sandbox);
  vm.runInContext(`${helpers}\n${actualListener('click', true)}\n${actualListener('submit', true)}`, sandbox, { filename: 'actual-app-journey-handlers.js' });
  if (initialForm) {
    dialog.innerHTML = initialForm === 'result' ? projectResultForm(state, 'first-step', { simple: true, attemptId: 'attempt-journey-test' }) : journeyReflectionForm(state, completionKey);
    if (initialForm === 'result') form.elements.outcome.value = 'completed';
    dialog.open = true;
  }
  return {
    sandbox, dialog, app, effects, writes, notices, values, form: () => form,
    remote(value) { authoritativeRaw = JSON.stringify(value); storedRevision++; values.set(STORAGE_KEY, authoritativeRaw); },
    deleteCurrent() { authoritativeRaw = null; storedRevision++; },
    corruptCurrent(raw) { authoritativeRaw = raw; storedRevision++; },
    failStorage(value) { storageFails = value; },
    async submit() { assert.ok(form); await listeners.get('submit')({ target: form, preventDefault() {} }); },
    async click(dataset) {
      const button = { dataset, tagName: 'BUTTON', disabled: false };
      await listeners.get('click')({ target: { closest: selector => selector === '[data-action]' ? button : null }, preventDefault() {} });
    },
  };
}

test('the actual strengths CTA opens only the short goal fields with the selected sphere and profile provenance', async () => {
  const focused = transition(fixture(), { type: 'character-profile', focusSkill: 'conceptualization' }, now).state;
  const conversation = transition(fixture(), { type: 'character-rate', skillId: 'logic', value: 4, example: 'Предположение из беседы', origin: 'conversation' }, now).state;
  const cases = [
    { state: focused, name: 'Концептуализация', source: 'Выбранный фокус' },
    { state: conversation, name: 'Логика', source: 'Гипотеза по беседе' },
    { state: fixture(), name: '', source: '' },
    { state: initialState(now), name: '', source: '' },
  ];
  for (const { state, name, source } of cases) {
    const app = harness(state, null), before = JSON.stringify(state), dataset = portraitGoalButton(state);
    app.sandbox.page = 'profile'; app.sandbox.location.hash = '#profile'; app.sandbox.ui.lifeSphere = 'sport';
    if (name) {
      assert.equal(dataset.strength, name);
      assert.equal(dataset.strengthSource, source);
    } else assert.equal(Object.hasOwn(dataset, 'strength'), false, 'An empty character must not borrow the old goal strength');
    await app.click(dataset);
    const form = app.form();
    assert.equal(app.dialog.open, true);
    assert.equal(form.id, 'journey-goal-form');
    assert.deepEqual(Object.keys(form.elements).sort(), ['doneCriteria', 'sphereId', 'strength', 'title']);
    assert.equal(form.elements.sphereId.value, 'sport', 'The clicked sphere wins over the old growth focus');
    assert.equal(form.elements.strength.value, name);
    if (source) assert.ok(app.dialog.innerHTML.includes(source));
    assert.doesNotMatch(app.dialog.innerHTML, /name="(?:milestone[^"]*|status|why)"/u);
    assert.match(app.dialog.innerHTML, /Создать цель и перейти к действию/u);
    assert.equal(JSON.stringify(app.sandbox.state), before);
    assert.equal(app.writes.length, 0);
  }
});

test('successful short-goal submission atomically selects the new goal and immediately opens its first action form', async () => {
  const state = transition(fixture(), { type: 'character-profile', focusSkill: 'conceptualization' }, now).state;
  const app = harness(state, null), actions = [], dispatch = app.sandbox.dispatch;
  app.sandbox.dispatch = async (action, options) => { actions.push(action); return dispatch(action, options); };
  app.sandbox.page = 'profile'; app.sandbox.location.hash = '#profile'; app.sandbox.ui.lifeSphere = 'sport';
  await app.click(portraitGoalButton(state));
  app.form().elements.title.value = 'Собрать рабочий прототип';
  app.form().elements.doneCriteria.value = 'Один человек попробовал рабочий сценарий';
  await app.submit();
  const saved = app.sandbox.state, goalId = saved.selectedProjectId, form = app.form();
  assert.equal(actions.length, 1);
  assert.equal(actions[0].type, 'journey-create-project');
  assert.equal(actions[0].sphereId, 'sport');
  assert.equal(saved.revision, state.revision + 1);
  assert.equal(saved.projects.length, state.projects.length + 1);
  assert.ok(!state.projects.some(project => project.id === goalId));
  assert.equal(saved.life.focus.projectId, goalId);
  assert.equal(saved.life.focus.sphereId, 'sport');
  assert.equal(saved.life.projectAreas[goalId], 'sport');
  assert.deepEqual(Array.from(saved.projects.find(project => project.id === goalId).strengths), ['Концептуализация']);
  assert.equal(app.writes.length, 1);
  assert.equal(JSON.parse(app.values.get(STORAGE_KEY)).selectedProjectId, goalId);
  assert.equal(app.sandbox.location.hash, 'home');
  assert.equal(app.dialog.open, true);
  assert.equal(form.id, 'journey-step-form');
  assert.equal(form.elements.projectId.value, goalId);
  assert.equal(form.elements.taskId.value, '');
  assert.match(app.dialog.innerHTML, /Собрать рабочий прототип/u);
  assert.deepEqual(JSON.parse(JSON.stringify(saved.tasks)), state.tasks, 'Opening the first action must not create it automatically');
  assert.deepEqual(JSON.parse(JSON.stringify(saved.projectStepDrafts)), state.projectStepDrafts);
  assert.equal(totalXp(saved), totalXp(state));
});

test('failed short-goal storage keeps the same input and error without opening an action, and retry creates one goal', async () => {
  const state = fixture(), app = harness(state, null), before = JSON.stringify(state);
  app.sandbox.page = 'profile'; app.sandbox.location.hash = '#profile'; app.sandbox.ui.lifeSphere = 'sport';
  await app.click(portraitGoalButton(state));
  const form = app.form();
  form.elements.title.value = 'Проверить новый замысел';
  form.elements.doneCriteria.value = 'Получен один конкретный отклик';
  app.failStorage(true);
  await app.submit();
  assert.equal(app.dialog.open, true);
  assert.equal(app.form(), form);
  assert.equal(app.form().id, 'journey-goal-form');
  assert.equal(form.elements.title.value, 'Проверить новый замысел');
  assert.equal(form.elements.doneCriteria.value, 'Получен один конкретный отклик');
  assert.ok(form.error.textContent);
  assert.equal(JSON.stringify(app.sandbox.state), before);
  assert.equal(app.values.get(STORAGE_KEY), before);
  assert.equal(app.writes.length, 0);
  assert.equal(app.sandbox.location.hash, '#profile');
  assert.equal(app.effects.filter(effect => effect === 'show').length, 1);
  app.failStorage(false);
  await app.submit();
  assert.equal(app.form().id, 'journey-step-form');
  assert.equal(app.sandbox.state.projects.length, state.projects.length + 1);
  assert.equal(app.form().elements.projectId.value, app.sandbox.state.selectedProjectId);
  assert.equal(app.writes.length, 1);
});

test('actual completion handler opens a distinct review form after one persisted result and never recreates its draft', async () => {
  const app = harness(), beforeRevision = app.sandbox.state.revision;
  await app.submit();
  assert.equal(app.sandbox.state.revision, beforeRevision + 1);
  assert.equal(app.sandbox.dialogRevision, app.sandbox.state.revision);
  assert.equal(app.dialog.open, true);
  assert.equal(app.form().id, 'journey-reflection-form');
  assert.equal(app.form().elements.completionKey.value, completionKey);
  assert.equal(app.form().elements.strength.value, 'Разработка идей');
  assert.equal(app.sandbox.state.journal[0].reflection, null);
  assert.equal(totalXp(app.sandbox.state), 15);
  assert.deepEqual(Object.keys(app.sandbox.state.projectStepDrafts), []);
  assert.equal(app.writes.length, 1, 'Showing review is not a second domain/storage operation');
  assert.equal(JSON.parse(app.values.get(STORAGE_KEY)).completions.length, 1);
});

test('actual voice result edit saves help, execution mode and conditions while preserving criterion and XP', async () => {
  let state = fixture();
  const criterion = 'Записан конкретный выбор друга';
  state = transition(state, { type: 'update-task', taskId: 'first-step', title: 'Показать три варианта другу', doneCriteria: criterion, skillId: 'communication', minutes: 15, xp: 15, kind: 'once', projectId: 'idea' }, now).state;
  const completed = transition(state, { type: 'save-project-attempt', id: 'voice-attempt', taskId: 'first-step', outcome: 'completed', note: 'Друг выбрал один вариант', actualMinutes: 12, help: 'none', executionMode: 'own' }, now);
  assert.equal(completed.ok, true, completed.message);
  const app = harness(completed.state, null), beforeCompletions = JSON.stringify(completed.state.completions);
  await app.sandbox.openCompletedResult(app.sandbox.state.tasks.find(task => task.id === 'first-step'));
  const form = app.form();
  assert.equal(form.id, 'voice-edit-result-form');
  assert.equal(form.elements.executionMode.value, 'own');
  form.elements.note.value = 'Друг помог уточнить результат обсуждения';
  form.elements.help.value = 'person'; form.elements.executionMode.value = 'assisted'; form.elements.difficulty.value = 'hard';
  form.elements.obstacle.value = 'Вопрос оказался слишком широким';
  form.elements.nextStep.value = 'Уточнить один вопрос';
  form.elements.ifThen.value = 'Если открою запись, то исправлю один вопрос';
  await app.submit();
  assert.equal(app.dialog.open, false);
  const saved = app.sandbox.state.journal.find(entry => entry.id === 'voice-attempt');
  assert.equal(saved.help, 'person'); assert.equal(saved.attempt.executionMode, 'assisted');
  assert.equal(saved.difficulty, 'hard'); assert.equal(saved.obstacle, form.elements.obstacle.value);
  assert.equal(saved.nextStep, form.elements.nextStep.value); assert.equal(saved.ifThen, form.elements.ifThen.value);
  assert.equal(saved.attempt.doneCriteria, criterion); assert.equal(saved.attempt.outcome, 'completed');
  assert.equal(JSON.stringify(app.sandbox.state.completions), beforeCompletions);
  assert.equal(totalXp(app.sandbox.state), 15); assert.equal(app.writes.length, 1);
});

test('legacy completed result edit exposes no unsavable execution mode and keeps its original history', async () => {
  const state = fixture(true), app = harness(state, null), beforeCompletions = JSON.stringify(state.completions);
  await app.sandbox.openCompletedResult(app.sandbox.state.tasks.find(task => task.id === 'first-step'));
  const form = app.form();
  assert.equal(form.id, 'voice-edit-result-form');
  assert.equal(Object.hasOwn(form.elements, 'executionMode'), false);
  assert.match(app.dialog.innerHTML, /Участие в старой записи не указано/u);
  form.elements.note.value = 'Уточнение прежнего результата'; form.elements.help.value = 'references';
  await app.submit();
  const saved = app.sandbox.state.journal.find(entry => entry.completionKey === completionKey);
  assert.equal(saved.help, 'references'); assert.equal(Object.hasOwn(saved, 'attempt'), false);
  assert.equal(JSON.stringify(app.sandbox.state.completions), beforeCompletions);
  assert.equal(totalXp(app.sandbox.state), 15); assert.equal(app.writes.length, 1);
});

test('discovery finish commits its final answer and ready status atomically and retries a failed write', async () => {
  const viewed = transition(fixture(), { type: 'discovery-view', cursor: 'obstacle' }, now);
  assert.equal(viewed.ok, true, viewed.message);
  const app = harness(viewed.state, null);
  await app.click({ action: 'open-discovery' });
  const form = app.form();
  assert.equal(form.elements.field.value, 'obstacle');
  form.elements.text.value = 'Нужно уменьшить первый шаг';
  const before = JSON.stringify(app.sandbox.state);
  app.failStorage(true);
  await app.submit();
  assert.equal(app.dialog.open, true);
  assert.equal(app.form(), form);
  assert.equal(form.elements.text.value, 'Нужно уменьшить первый шаг');
  assert.equal(JSON.stringify(app.sandbox.state), before);
  assert.equal(app.writes.length, 0);
  assert.equal(app.sandbox.state.discoveryProfile.status, 'draft');
  app.failStorage(false);
  await app.submit();
  assert.equal(app.sandbox.state.discoveryProfile.status, 'ready');
  assert.equal(app.sandbox.state.discoveryProfile.answers.obstacle.text, form.elements.text.value);
  assert.equal(app.writes.length, 1);
  assert.equal(app.sandbox.state.revision, viewed.state.revision + 1);
  assert.equal(app.dialog.open, false);
  assert.equal(totalXp(app.sandbox.state), 0);
});

test('navigation and pagehide flush persist the current discovery answer before its debounce runs', async () => {
  const app = harness(fixture(), null);
  await app.click({ action: 'open-discovery' });
  const form = app.form();
  form.elements.text.value = 'Ответ, введённый перед перезагрузкой';
  vm.runInContext(actualFunction('flushAnswer'), app.sandbox);
  assert.equal(await app.sandbox.flushAnswer(), true);
  assert.equal(app.sandbox.state.discoveryProfile.answers.interests?.text, form.elements.text.value);
  assert.equal(app.writes.length, 1);
  assert.equal(totalXp(app.sandbox.state), 0);
});

test('actual review handler retains input on failed storage and a successful retry saves once without more XP', async () => {
  const app = harness(fixture(true), 'review'), form = app.form(), before = JSON.stringify(app.sandbox.state);
  form.elements.helped.value = 'partly'; form.elements.continueIntent.value = 'adjust'; form.elements.nextStep.value = 'Уточнить предложение после отклика';
  app.failStorage(true);
  await app.submit();
  assert.equal(JSON.stringify(app.sandbox.state), before);
  assert.equal(app.values.get(STORAGE_KEY), before);
  assert.equal(app.dialog.open, true);
  assert.equal(app.form(), form);
  assert.equal(form.elements.nextStep.value, 'Уточнить предложение после отклика');
  assert.ok(form.error.textContent);
  app.failStorage(false);
  await app.submit();
  assert.equal(app.dialog.open, false);
  assert.equal(app.sandbox.state.journal[0].reflection.continueIntent, 'adjust');
  assert.equal(app.sandbox.state.journal[0].nextStep, form.elements.nextStep.value);
  assert.equal(app.sandbox.state.completions.length, 1);
  assert.equal(totalXp(app.sandbox.state), 15);
  assert.equal(app.writes.length, 1);
  assert.ok(app.effects.includes('focus'));
  await app.sandbox.openJourneyReview(completionKey);
  await app.submit();
  assert.equal(totalXp(app.sandbox.state), 15, 'Editing a saved review cannot reward completion again');
  assert.equal(app.sandbox.state.completions.length, 1);
});

test('actual review submission keeps stale form input when a remote revision is found or the dialog revision differs', async () => {
  for (const remoteStorage of [false, true]) {
    const app = harness(fixture(true), 'review'), form = app.form();
    form.elements.nextStep.value = 'Локальный незаписанный замысел';
    const changed = transition(app.sandbox.state, { type: 'save-project', id: 'remote', title: 'Цель из другой вкладки', why: '', doneCriteria: 'Есть результат' }, now).state;
    if (remoteStorage) app.remote(changed); else app.sandbox.state = changed;
    await app.submit();
    assert.equal(app.dialog.open, true);
    assert.equal(app.form(), form);
    assert.equal(form.elements.nextStep.value, 'Локальный незаписанный замысел');
    assert.match(form.error.textContent, /изменились|обновились/u);
    assert.equal(app.sandbox.state.journal[0].reflection, null);
    assert.equal(app.writes.length, 0);
    assert.equal(totalXp(app.sandbox.state), 15);
  }
});

test('a replaced profile with the same domain revision is protected by the authoritative snapshot CAS', async () => {
  const app = harness(fixture(true), 'review'), form = app.form();
  form.elements.nextStep.value = 'Локальный текст остаётся доступным';
  const replacement = { ...app.sandbox.state, goal: 'Другая сохранённая цель при том же revision' };
  app.remote(replacement);
  await app.submit();
  assert.equal(app.writes.length, 0);
  assert.equal(app.sandbox.state.goal, replacement.goal);
  assert.equal(app.dialog.open, true); assert.equal(app.form(), form);
  assert.equal(form.elements.nextStep.value, 'Локальный текст остаётся доступным');
  assert.match(form.error.textContent, /изменились/u);
});

test('rebase never recreates a deleted authoritative snapshot from the stale in-memory profile', async () => {
  const app = harness(fixture(true), 'review'), before = JSON.stringify(app.sandbox.state), originalMirror = app.values.get(STORAGE_KEY);
  app.deleteCurrent();
  const result = await app.sandbox.dispatch({ type: 'save-journal', id: 'must-not-be-added', note: 'Новый результат', day: dayKey(now) }, { redraw: false, quiet: true, rebase: true });
  assert.equal(result.ok, false); assert.match(result.message, /сохранение отсутствует/u);
  assert.equal(JSON.stringify(app.sandbox.state), before); assert.equal(app.writes.length, 0);
  assert.equal(app.values.get(STORAGE_KEY), originalMirror);
});

test('recovery cannot overwrite a healthy profile created by another tab while this tab was offline', async () => {
  const local = initialState(now), app = harness(local, null);
  const foreign = { ...initialState('2026-11-25T10:00:00Z'), goal: 'Свежий профиль другой вкладки' };
  const replacement = { ...local, goal: 'Локальная попытка восстановления' };
  assert.equal(local.revision, foreign.revision);
  app.sandbox.persistenceReady = false; app.sandbox.persistent = false; app.sandbox.safeToSave = false;
  app.sandbox.progressSnapshot = null; app.sandbox.progressRevision = -1;
  app.remote(foreign);
  const before = app.values.get(STORAGE_KEY);
  const result = await app.sandbox.withProgressWrite(() => ({ ok: true, state: replacement }), { recover: true, backup: true });
  assert.equal(result.ok, false);
  assert.match(result.message, /изменились/u);
  assert.equal(app.values.get(STORAGE_KEY), before);
  assert.equal(app.writes.length, 0);
});

test('explicit recovery still replaces a genuinely corrupt current record and preserves its raw backup', async () => {
  const local = initialState(now), app = harness(local, null), corruptRaw = '{damaged IDB current';
  app.sandbox.persistenceReady = false; app.sandbox.persistent = false; app.sandbox.safeToSave = false;
  app.sandbox.progressSnapshot = null; app.sandbox.progressRevision = -1;
  app.corruptCurrent(corruptRaw);
  const replacement = { ...local, goal: 'Восстановленный проверенный профиль' };
  const result = await app.sandbox.withProgressWrite(() => ({ ok: true, state: replacement }), { recover: true, backup: true });
  assert.equal(result.ok, true);
  assert.equal(JSON.parse(app.values.get(STORAGE_KEY)).goal, replacement.goal);
  assert.equal(app.values.get(BACKUP_KEY), corruptRaw);
  assert.equal(app.writes.length, 1);
});

test('actual home render omits onboarding and wallet while real navigation keeps life and practice routes accessible', async () => {
  const app = harness(fixture(), null);
  app.sandbox.render();
  assert.match(app.app.innerHTML, /class="simple-home"/u);
  assert.doesNotMatch(app.app.innerHTML, /class="wallet|<form\b|question-start|skill-grid|XP личной практики/u);
  for (const route of ['life', 'practice']) {
    assert.match(app.app.innerHTML, new RegExp(`data-page="${route}"`));
    await app.click({ action: 'navigate', page: route });
    assert.equal(app.sandbox.location.hash, route);
    app.sandbox.page = route;
    app.sandbox.render();
    assert.doesNotMatch(app.app.innerHTML, /class="wallet/u);
    assert.doesNotMatch(app.app.innerHTML, /class="simple-home"/u);
    if (route === 'practice') assert.match(app.app.innerHTML, /practice-route-sentinel/u);
  }
  assert.match(app.sandbox.renderNavigation(), /<details class="nav-more">/u);
});

test('home and reflection render preserve conversation provenance, historical snapshots and escaped user text', () => {
  let state = fixture(true);
  state = transition(state, { type: 'save-project', id: 'idea', title: 'Проверить одну идею', why: '', doneCriteria: 'Есть первый отклик', strengths: [] }, now).state;
  state = transition(state, { type: 'character-rate', skillId: 'logic', value: 4, example: 'Из беседы', origin: 'conversation' }, now).state;
  const html = renderSimpleHome(state);
  assert.match(html, /Гипотеза по беседе/u);
  state = transition(state, { type: 'review-project-result', completionKey, reflection: { strength: '<script>old()</script>', helped: 'unknown', continueIntent: 'unknown' }, nextStep: '<b>Личный следующий шаг</b>' }, now).state;
  state = transition(state, { type: 'save-project', id: 'idea', title: 'Проверить одну идею', why: '', doneCriteria: 'Есть первый отклик', strengths: ['Новое имя опоры'] }, now).state;
  const reviewHtml = journeyReflectionForm(state, completionKey);
  assert.match(reviewHtml, /&lt;script&gt;old\(\)&lt;\/script&gt;/u);
  assert.doesNotMatch(reviewHtml, /<script>|Новое имя опоры/u);
  assert.match(renderSimpleHome(state), /&lt;b&gt;Личный следующий шаг&lt;\/b&gt;/u);
});

test('flushing an unchanged answer does not start another write during pagehide or navigation', async () => {
  const answer = { status: 'answered', text: 'Сохранённый ответ', tags: [], minimumMinutes: null, comfortableMinutes: null };
  const state = transition(fixture(), { type: 'save-answer', questionId: 'Q01', answer, mode: 'starter', nextQuestionId: 'Q01' }, now).state;
  const before = JSON.stringify(state), failure = { textContent: 'old warning' };
  const form = { dataset: { question: 'Q01' }, querySelector: () => failure };
  let writes = 0;
  const sandbox = { state, dirtyForms: new Set([form]), formSaves: new WeakMap(), formRevisions: new WeakMap(), answerTimeout: null, clearTimeout() {}, QUESTIONS: [{ id: 'Q01', type: 'text' }], answerAction: () => ({ type: 'save-answer', questionId: 'Q01', answer: { ...answer }, mode: 'starter', nextQuestionId: 'Q01' }), dispatch: async () => { writes++; throw new Error('Unchanged answer must not write'); } };
  vm.createContext(sandbox);
  vm.runInContext(`${actualFunction('queueFormSave')}\n${actualFunction('saveAnswerForm')}`, sandbox);
  assert.equal(await sandbox.saveAnswerForm(form, 'Q01'), true);
  assert.equal(writes, 0); assert.equal(JSON.stringify(sandbox.state), before);
  assert.equal(sandbox.dirtyForms.size, 0); assert.equal(failure.textContent, '');
});

test('a stale inline answer retains its text and only an explicit retry saves against the latest profile', async () => {
  const state = { ...fixture(), goal: 'Чужая свежая цель', revision: 20 }, answer = { status: 'answered', text: 'Мой несохранённый ответ', tags: [], minimumMinutes: null, comfortableMinutes: null };
  const failure = { textContent: '', retry: null, append(button) { this.retry = button; } }, form = { dataset: { question: 'Q01' }, querySelector: () => failure };
  let click, writes = 0;
  const sandbox = { state, dirtyForms: new Set([form]), formSaves: new WeakMap(), formRevisions: new WeakMap([[form, 19]]), answerTimeout: null, clearTimeout() {}, persistenceReady: true, storageError: '', QUESTIONS: [{ id: 'Q01', type: 'text' }],
    answerAction: () => ({ type: 'save-answer', questionId: 'Q01', answer: { ...answer }, mode: 'starter', nextQuestionId: 'Q01' }),
    syncStoredState: async () => false, persistent: true, notify() {},
    document: { createElement: () => ({ dataset: {} }), querySelector: () => form, addEventListener: (_type, listener) => { click = listener; } },
  };
  sandbox.dispatch = async (action, options) => {
    if (options.expectedRevision !== sandbox.state.revision) return { ok: false, stale: true, state: sandbox.state, message: 'Данные изменились. Текст остался в форме.' };
    const result = transition(sandbox.state, action, now); assert.equal(result.ok, true, result.message); sandbox.state = result.state; writes++; return result;
  };
  vm.createContext(sandbox);
  vm.runInContext(`${actualFunction('queueFormSave')}\n${actualFunction('saveAnswerForm')}\n${actualListener('click', true)}`, sandbox);
  assert.equal(await sandbox.saveAnswerForm(form, 'Q01'), false);
  assert.equal(writes, 0); assert.equal(answer.text, 'Мой несохранённый ответ');
  assert.equal(failure.retry.dataset.action, 'retry-question-answer');
  const button = { dataset: failure.retry.dataset, tagName: 'BUTTON', disabled: false };
  await click({ target: { closest: selector => selector === '[data-action]' ? button : null } });
  assert.equal(writes, 1); assert.equal(sandbox.state.goal, 'Чужая свежая цель');
  assert.equal(sandbox.state.questionnaire.answers.Q01.text, answer.text); assert.equal(sandbox.dirtyForms.size, 0);
});

test('beforeunload guards pending or dirty work synchronously and only starts a best-effort flush', () => {
  const start = source.indexOf("window.addEventListener('beforeunload'"), end = source.indexOf("\ndialog.addEventListener('close'", start);
  assert.ok(start >= 0 && end > start);
  let listener, flushes = 0;
  const sandbox = { pendingWrites: 1, dirty: false, hasDirtyForms: () => sandbox.dirty, flushAnswer: async () => { flushes++; }, window: { addEventListener: (_type, handler) => { listener = handler; } } };
  vm.runInNewContext(source.slice(start, end), sandbox);
  let prevented = 0;
  const event = { preventDefault() { prevented++; }, returnValue: undefined };
  listener(event); assert.equal(prevented, 1); assert.equal(flushes, 1); assert.equal(event.returnValue, '');
  sandbox.pendingWrites = 0; sandbox.dirty = false; listener(event); assert.equal(prevented, 1); assert.equal(flushes, 1);
  sandbox.dirty = true; listener(event); assert.equal(prevented, 2); assert.equal(flushes, 2);
});
