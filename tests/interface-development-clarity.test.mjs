import test from 'node:test';
import assert from 'node:assert/strict';
import { initialState, transition, ROUTES, chapterProgress } from '../dist/state.mjs';
import { renderDevelopmentView } from '../dist/development-ui.mjs';
import { renderChecksView } from '../dist/profile-ui.mjs';

const now = new Date();
const route = ROUTES[0];
const icon = () => '';
const act = (state, action, offset = 0) => {
  const result = transition(state, action, new Date(now.getTime() + offset));
  assert.equal(result.ok, true, result.message);
  return result.state;
};
const start = (state = initialState(now), routeId = route.id, id = 'clarity-chapter') => act(state, { type: 'start-chapter', id, routeId, goal: 'Проверить понятный следующий шаг' });
const saveAttempt = (state, stage, offset) => act(state, { type: 'save-attempt', id: `clarity-${stage}`, chapterId: 'clarity-chapter', stage, variant: stage === 'baseline' ? 'План исходной страницы по выбранным критериям' : 'План другой страницы настроек по тем же критериям', note: 'Сохранил конкретный результат и условия выполнения.', url: '', difficulty: 'standard', help: 'none', criteria: route.criteria.map(() => 'done') }, offset);
const render = (state, developmentNode = null, routeId = route.id) => renderDevelopmentView(state, { routeId, developmentNode }, icon);
const inspector = html => html.match(/<aside class="development-inspector[\s\S]*?<\/aside>/)[0];

test('выбранный этап и действие идут до закрытого дерева; история и управление остаются доступны', () => {
  const state = start();
  const before = JSON.stringify(state);
  const html = render(state);
  assert.ok(html.indexOf('class="development-inspector') < html.indexOf('class="dev-main"'));
  assert.match(inspector(html), /data-action="open-attempt"[^>]*data-stage="baseline"[^>]*>Записать исходную работу/);
  assert.ok(inspector(html).indexOf('dev-inspector-actions') < inspector(html).indexOf('dev-selection-details'));
  assert.match(html, /<details class="ui-disclosure dev-tree-disclosure"\s*><summary>Этапы главы и условия/);
  assert.match(html, /<details class="ui-disclosure dev-path-context"><summary>История, условия и управление главой/);
  assert.match(html, /data-action="archive-chapter"[^>]*data-chapter="clarity-chapter"/);
  assert.match(inspector(html), /data-action="chapter-note"/);
  assert.doesNotMatch(html, /dev-thought-shelf|dev-body-banner/);
  assert.equal(JSON.stringify(state), before);
});

test('можно выбрать закрытый этап, увидеть условия, но нельзя открыть его форму', () => {
  const state = start();
  for (const id of ['repeat', 'review', 'task:clarity-chapter:practice:1']) {
    const html = render(state, id);
    const selected = inspector(html);
    assert.match(html, /dev-tree-disclosure" open/);
    const node = html.match(new RegExp(`<button[^>]*data-node="${id}"[^>]*>`))[0];
    assert.match(node, /aria-pressed="true"[^>]*data-state="locked"/);
    assert.doesNotMatch(node, /disabled/);
    assert.doesNotMatch(selected, /<button[^>]*data-action="(?:open-attempt|finish-chapter|development-practice|development-complete)"(?:(?!disabled)[^>])*>/);
    assert.match(selected, /исходная работа|исходную работу/);
  }
});

test('лимит открытых глав объяснён до отключённого действия', () => {
  let state = start();
  state = start(state, ROUTES[1].id, 'second-clarity-chapter');
  const selected = inspector(render(state, null, ROUTES[2].id));
  assert.match(selected, /Уже открыты две главы/);
  assert.match(selected, /data-action="start-chapter"[^>]*disabled/);
});

test('проверки начинают с активной работы; незапущенные пути закрыты и вторичны', () => {
  const state = start();
  const html = renderChecksView(state);
  assert.ok(html.indexOf('Главы в работе') < html.indexOf('Другие пути'));
  assert.match(html, /data-stage="baseline"[^>]*>Записать исходную работу/);
  assert.match(html, /data-stage="repeat"[^>]*disabled/);
  const future = html.slice(html.indexOf('<details class="ui-disclosure"><summary>Другие пути'));
  assert.match(future, /class="button secondary"[^>]*data-action="go-route"/);
  assert.doesNotMatch(future, /class="button"/);
  assert.doesNotMatch(html, /Сохранённые работы/);
  const empty = renderChecksView(initialState(now));
  assert.match(empty, /data-action="navigate"[^>]*data-page="path"/);
  assert.match(empty, /<details class="ui-disclosure"><summary>Другие пути/);
});

test('исходная работа, три практики, повторная работа и разбор сохраняют свои действия и зависимости', () => {
  let state = saveAttempt(start(), 'baseline', 1000);
  let html = renderChecksView(state);
  assert.match(html, /data-action="go-route"[^>]*>Перейти к практикам/);
  assert.match(html, /data-stage="repeat"[^>]*disabled/);
  assert.match(html, /data-action="view-attempt"[^>]*data-attempt="clarity-baseline"/);
  const tasks = state.tasks.filter(task => task.chapterId === 'clarity-chapter');
  for (const [index, task] of tasks.entries()) state = act(state, { type: 'complete', taskId: task.id }, (index + 2) * 1000);
  assert.equal(chapterProgress(state, 'clarity-chapter').nextStep, 'repeat');
  html = renderChecksView(state);
  assert.match(html, /class="button"[^>]*data-action="open-attempt"[^>]*data-stage="repeat"\s*>Записать повторную работу/);
  assert.match(inspector(render(state)), /<h2>Повторная работа<\/h2>/);
  state = saveAttempt(state, 'repeat', 6000);
  html = renderChecksView(state);
  assert.match(html, /data-action="finish-chapter"[^>]*data-chapter="clarity-chapter"/);
  state = act(state, { type: 'finish-chapter', chapterId: 'clarity-chapter', note: 'Сравнил исходную и повторную работу по тем же критериям.', nextStep: 'Продолжить практику в другой задаче' }, 7000);
  const before = JSON.stringify(state);
  html = renderChecksView(state);
  assert.doesNotMatch(html, /Главы в работе/);
  assert.ok(html.indexOf('Сохранённые работы') < html.indexOf('Завершённые главы'));
  assert.match(html, /<details class="ui-disclosure"><summary>Завершённые главы · 1/);
  assert.match(html, /data-action="view-review"[^>]*data-chapter="clarity-chapter"/);
  assert.match(inspector(render(state)), /data-action="view-review"/);
  assert.equal(JSON.stringify(state), before);
});

test('личная практика без главы и пользовательский текст сохраняют безопасное представление', () => {
  let state = initialState(now);
  state = act(state, { type: 'add-task', id: 'clarity-body', skillId: 'body', title: 'Прогулка <у окна> & отдых', minutes: 10, xp: 10, kind: 'daily' });
  const before = JSON.stringify(state);
  const html = renderDevelopmentView(state, { routeId: null, developmentNode: 'task:clarity-body' }, icon, 'body');
  assert.match(inspector(html), /Прогулка &lt;у окна&gt; &amp; отдых/);
  assert.match(inspector(html), /data-action="development-practice"[^>]*data-task="clarity-body"/);
  assert.doesNotMatch(html, /dev-tree-disclosure|dev-path-context|data-action="start-chapter"/);
  assert.equal(JSON.stringify(state), before);
});
