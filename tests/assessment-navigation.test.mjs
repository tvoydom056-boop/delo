import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { initialAssessments, assessmentTransition, assessmentRun } from '../dist/assessment-core.mjs';

const appSource = await readFile(new URL('../dist/app.mjs', import.meta.url), 'utf8');
const now = '2026-11-29T08:00:00Z';

function actualFunction(name) {
  const start = appSource.search(new RegExp(`^(?:async )?function ${name}\\(`, 'm'));
  assert.ok(start >= 0, `The real app function ${name} must exist`);
  const nextDeclaration = /^(?:async )?function /gm;
  nextDeclaration.lastIndex = start + 1;
  const end = nextDeclaration.exec(appSource)?.index;
  assert.ok(end > start, `Cannot isolate app function ${name}`);
  return appSource.slice(start, end);
}

const listenerStart = appSource.indexOf("document.addEventListener('click', async event => {");
const nextListener = /\r?\ndocument\.addEventListener\(/g;
nextListener.lastIndex = listenerStart + 1;
const listenerEnd = nextListener.exec(appSource)?.index;
assert.ok(listenerStart >= 0 && listenerEnd > listenerStart, 'The actual app click listener must be available');
const actualClickRegistration = appSource.slice(listenerStart, listenerEnd);
const actualHelpers = ['queueFormSave', 'saveProjectDraft', 'saveAssessmentAnswer', 'flushAssessmentAnswer', 'flushAnswer', 'navigate', 'openAssessmentRun'].map(actualFunction).join('\n');

function fixture() {
  let state = { assessments: initialAssessments() };
  for (const action of [
    { type: 'assessment-start', instrumentId: 'game-skills', runId: 'completed-game' },
    { type: 'assessment-answer', runId: 'completed-game', itemId: 'game-logic-p', value: 3 },
    { type: 'assessment-answer', runId: 'completed-game', itemId: 'game-logic-r', value: 3 },
    { type: 'assessment-finish', runId: 'completed-game' },
    { type: 'assessment-start', instrumentId: 'mini-ipip', runId: 'draft' },
  ]) {
    const result = assessmentTransition(state, action, now);
    assert.equal(result.ok, true, result.message);
    state = { assessments: result.assessments };
  }
  return state;
}

function harness() {
  let formVisible = true, click, savedRaw;
  const effects = [], attempts = [];
  const radio = { value: '5', checked: true }, error = { textContent: '' }, status = { textContent: '' };
  const form = {
    elements: { runId: { value: 'draft' }, itemId: { value: 'mini-ipip-01' } },
    querySelector(selector) {
      if (selector === 'input[name="value"]:checked') return radio.checked ? radio : null;
      if (selector === '.field-error') return error;
      if (selector === '#assessment-save-status') return status;
      throw new Error(`Unexpected form selector: ${selector}`);
    },
  };
  const sandbox = {
    state: fixture(), page: 'profile', persistent: true, safeToSave: true, storageError: '', storageFails: true,
    ui: { profileTab: 'assessment-run', assessmentRunId: 'draft', assessmentInstrumentId: 'mini-ipip' },
    dirtyForms: new Set(), formSaves: new WeakMap(), formRevisions: new WeakMap(),
    assessmentRun, discoverySaveTimeout: null, clearTimeout() {}, saveDiscoveryDraft: async () => true,
    dialog: { open: false, querySelector: () => null },
    document: {
      querySelector(selector) {
        if (selector === '#assessment-answer-form') return formVisible ? form : null;
        if (selector === '#question-form') return null;
        throw new Error(`Unexpected document selector: ${selector}`);
      },
      addEventListener(type, listener) { assert.equal(type, 'click'); assert.equal(click, undefined); click = listener; },
    },
    currentDayIsVisible: () => true,
    render: () => { effects.push('render'); formVisible = false; },
    focusPage: () => effects.push('focus'),
    focusAssessmentQuestion: () => effects.push('question-focus'),
    location: {
      get hash() { return effects.find(effect => effect.startsWith('route:'))?.slice(6) || '#profile'; },
      set hash(value) { effects.push(`route:${value}`); formVisible = false; },
    },
  };
  savedRaw = JSON.stringify(sandbox.state);
  // Simulates the documented dispatch failure contract, not browser storage.
  sandbox.dispatch = async action => {
    attempts.push(action);
    if (sandbox.storageFails) {
      sandbox.persistent = false;
      return { ok: false, state: sandbox.state, message: 'Сохранение отклонено тестовым хранилищем.' };
    }
    const result = assessmentTransition(sandbox.state, action, now);
    assert.equal(result.ok, true, result.message);
    sandbox.state = { ...sandbox.state, assessments: result.assessments };
    sandbox.persistent = true;
    savedRaw = JSON.stringify(sandbox.state);
    return { ok: true, state: sandbox.state, message: result.message };
  };
  vm.createContext(sandbox);
  vm.runInContext(`${actualHelpers}\n${actualClickRegistration}`, sandbox, { filename: 'app-assessment-navigation-harness.js' });
  assert.equal(typeof click, 'function');
  return {
    sandbox, effects, attempts, radio, error, status,
    formVisible: () => formVisible,
    savedRaw: () => savedRaw,
    async click(dataset) {
      const button = { dataset, disabled: false, tagName: 'BUTTON', classList: { contains: () => false } };
      await click({ target: { closest: selector => selector === '[data-action]' ? button : null }, preventDefault() {} });
    },
  };
}

test('real app navigation keeps an unsaved assessment choice on failed dispatch and transitions only after a successful retry', async () => {
  const cases = [
    { name: 'save and exit', dataset: { action: 'assessment-exit', run: 'draft' }, tab: 'assessments', run: 'draft', route: '#profile' },
    { name: 'open completed results', dataset: { action: 'assessment-results', run: 'completed-game' }, tab: 'assessment-results', run: 'completed-game', route: '#profile' },
    { name: 'portrait tab', dataset: { action: 'life-open-portrait' }, tab: 'portrait', run: 'draft', route: '#profile' },
    { name: 'sidebar navigation', dataset: { action: 'navigate', page: 'journal' }, tab: 'assessment-run', run: 'draft', route: 'journal' },
  ];
  for (const scenario of cases) {
    const app = harness(), oldState = JSON.stringify(app.sandbox.state), oldUi = JSON.stringify(app.sandbox.ui);
    await app.click(scenario.dataset);
    assert.equal(JSON.stringify(app.sandbox.state), oldState, `${scenario.name}: failed save must not commit the answer`);
    assert.equal(JSON.stringify(app.sandbox.ui), oldUi, `${scenario.name}: failed save must not switch the visible tab or run`);
    assert.equal(app.savedRaw(), oldState, `${scenario.name}: failed save must preserve stored data`);
    assert.equal(app.formVisible(), true, `${scenario.name}: unsaved radio choice must stay in the form`);
    assert.equal(app.radio.checked, true);
    assert.equal(app.radio.value, '5');
    assert.deepEqual(app.effects, [], `${scenario.name}: no render, focus transfer or route change after failure`);
    assert.ok(app.error.textContent);
    assert.match(app.status.textContent, /не сохранён/iu);
    assert.equal(app.attempts.length, 1);

    app.sandbox.storageFails = false;
    await app.click(scenario.dataset);
    assert.equal(assessmentRun(app.sandbox.state, 'draft').answers['mini-ipip-01'], 5, `${scenario.name}: retry saves the pending answer`);
    assert.equal(JSON.parse(app.savedRaw()).assessments.runs.find(run => run.id === 'draft').answers['mini-ipip-01'], 5);
    assert.equal(app.sandbox.ui.profileTab, scenario.tab);
    assert.equal(app.sandbox.ui.assessmentRunId, scenario.run);
    assert.equal(app.sandbox.location.hash, scenario.route);
    assert.equal(app.formVisible(), false, `${scenario.name}: navigation can replace the form after saving`);
    assert.equal(app.attempts.length, 2, `${scenario.name}: repeated flushes must not write a saved answer twice`);
  }
});
