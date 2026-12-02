import * as domain from './domain.mjs';
import { createDemo } from './demo.mjs';
import { createStore } from './storage.mjs';
import { renderShell, renderWelcome, renderPrimary } from './views.mjs';
import { renderSecondary } from './sections.mjs';
import { buildForm, formAction, stepOptions } from './forms.mjs';
import { esc, icon, formatDate } from './ui.mjs';
import { parseQuick } from './quick.mjs';

const routes = ['today', 'plan', 'trackers', 'reviews', 'analytics', 'more', 'goals', 'workouts', 'food', 'money', 'journal', 'vision', 'settings'];
const primary = new Set(['today', 'plan', 'trackers', 'reviews', 'analytics']);
const store = createStore();
const app = document.querySelector('#app');
const dialog = document.querySelector('#app-dialog');
const toast = document.querySelector('#toast');
const backupFile = document.querySelector('#backup-file');
const today = domain.todayKey();
const ui = { route: routes.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'today', day: today, week: domain.weekStart(today), month: domain.monthKey(today), reviewKind: 'week', reviewPeriod: domain.weekStart(today), search: '' };
let state;
let context;
let busy = false;
let toastTimer;
let recognition;

function notify(message, error = false) {
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.toggle('is-error', error);
  toast.hidden = false;
  toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 7000 : 3500);
}

function render() {
  document.title = `ARC — ${ui.route === 'today' ? 'Сегодня' : ({ plan: 'План', trackers: 'Трекеры', reviews: 'Обзоры', analytics: 'Аналитика', more: 'Ещё', goals: 'Цели', workouts: 'Тренировки', food: 'Питание', money: 'Деньги', journal: 'Дневник', vision: 'Вижн-борд', settings: 'Настройки' }[ui.route] || 'Твой день')}`;
  app.innerHTML = state.onboarded ? renderShell(state, ui, primary.has(ui.route) ? renderPrimary(state, ui) : renderSecondary(state, ui)) : renderWelcome();
}

function showError(error) {
  if (dialog.open) {
    const target = dialog.querySelector('.form-error');
    if (target) { target.textContent = error.message; target.hidden = false; target.focus(); return; }
  }
  notify(error.message || 'Не удалось выполнить действие.', true);
}

function closeDialog() { recognition?.abort(); recognition = null; dialog.close(); context = null; }

function modal(title, body, submitLabel, modalContext) {
  if (dialog.open) closeDialog();
  context = { ...modalContext, revision: state.revision };
  const remove = ['habit', 'task'].includes(context.kind) && context.existingId ? `<button type="button" class="button ghost" data-action="remove" data-kind="${context.kind}" data-id="${esc(context.existingId)}">В архив</button>` : '';
  dialog.innerHTML = `<form id="editor-form" data-form="${esc(context.kind)}"><header class="dialog-header"><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="icon-button" data-action="close-dialog" aria-label="Закрыть">${icon('close')}</button></header><div class="dialog-body">${body}<p class="form-error" role="alert" tabindex="-1" hidden></p></div><footer class="dialog-actions">${remove}<button type="button" class="button secondary" data-action="close-dialog">Отмена</button><button type="submit" class="button primary">${esc(submitLabel)}</button></footer></form>`;
  dialog.showModal();
  dialog.querySelector('[autofocus]')?.focus();
}

function edit(kind, data = {}) {
  const formUi = { ...ui };
  const args = { state, ui: formUi, id: data.id, day: data.unscheduled === 'true' ? '' : data.day || ui.day, month: data.month || ui.month, category: data.category || '' };
  const form = buildForm(kind, args);
  modal(form.title, form.body, form.submitLabel, { kind, id: data.id || crypto.randomUUID(), existingId: data.id, day: args.day, ui: formUi });
  if (kind === 'quick' && !(window.SpeechRecognition || window.webkitSpeechRecognition)) {
    dialog.querySelector('[data-action="voice"]').disabled = true;
    dialog.querySelector('#voice-status').textContent = 'В этом браузере нет распознавания речи. Текстовый ввод работает полностью.';
  }
}

async function perform(action, options = {}) {
  if (busy) return false;
  busy = true;
  const submit = dialog.querySelector('[type="submit"]');
  if (submit) { submit.disabled = true; submit.setAttribute('aria-busy', 'true'); }
  try {
    state = options.profile ? await store.replace(options.profile, options.revision ?? state.revision) : await store.dispatch(action, options.revision ?? state.revision);
    if (options.close) closeDialog();
    render();
    notify(options.message || 'Сохранено');
    return true;
  } catch (error) { showError(error); return false; }
  finally { busy = false; if (submit?.isConnected) { submit.disabled = false; submit.removeAttribute('aria-busy'); } }
}

function navigate(route) {
  if (!routes.includes(route)) return;
  ui.route = route;
  if (location.hash !== `#${route}`) history.pushState(null, '', `#${route}`);
  render();
  window.scrollTo({ top: 0, behavior: 'instant' });
  document.querySelector('#main')?.focus({ preventScroll: true });
}

function exportProfile() {
  const clean = domain.validateState(state);
  const blob = new Blob([JSON.stringify({ app: 'arc-local', version: 1, exportedAt: new Date().toISOString(), profile: clean }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = `arc-backup-${domain.todayKey()}.json`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  notify('Резервная копия скачана');
}

function confirmRemove(kind, id) {
  const types = { task: 'TASK_DELETE', habit: 'HABIT_ARCHIVE', goal: 'GOAL_DELETE', workout: 'WORKOUT_DELETE', food: 'FOOD_DELETE', finance: 'FINANCE_DELETE', journal: 'JOURNAL_DELETE', vision: 'VISION_DELETE' };
  if (!types[kind]) throw new Error('Неизвестный тип записи.');
  const description = ['task', 'habit', 'goal'].includes(kind) ? 'Запись уйдёт в архив. Сохранённые результаты прошлых дней останутся в истории.' : 'Запись будет удалена из этого профиля. Ранее скачанная резервная копия останется доступна.';
  modal('Убрать запись?', `<p>${description}</p>`, 'Убрать', { kind: 'remove', action: { type: types[kind], payload: { id } } });
}

function voice() {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) return;
  if (recognition) { recognition.stop(); return; }
  recognition = new Speech(); recognition.lang = 'ru-RU'; recognition.interimResults = false;
  const status = dialog.querySelector('#voice-status');
  status.textContent = 'Слушаю. После распознавания проверь текст перед сохранением.';
  recognition.onresult = event => {
    const field = dialog.querySelector('[name="quickText"]');
    if (field) { field.value = `${field.value} ${event.results[0][0].transcript}`.trim(); quickPreview(); }
  };
  recognition.onerror = () => { if (status.isConnected) status.textContent = 'Не удалось распознать речь. Проверь разрешение микрофона или введи текст.'; };
  recognition.onend = () => { recognition = null; if (status.isConnected && status.textContent.startsWith('Слушаю')) status.textContent = 'Запись завершена. Проверь текст и подтверди сохранение.'; };
  recognition.start();
}

function quickPreview() {
  const preview = dialog.querySelector('#quick-preview');
  if (!preview) return;
  try { preview.textContent = parseQuick(dialog.querySelector('[name="quickText"]').value, { day: context.day, id: context.id }).label; }
  catch { preview.textContent = 'Введи фразу — запись появится только после подтверждения.'; }
}

document.addEventListener('click', async event => {
  const node = event.target.closest('[data-nav],[data-action]');
  if (!node || node.disabled || busy) return;
  try {
    if (node.dataset.nav) { navigate(node.dataset.nav); return; }
    const data = node.dataset; const day = data.day || ui.day;
    switch (data.action) {
      case 'edit': edit(data.kind, data); break;
      case 'close-dialog': closeDialog(); break;
      case 'demo':
        if (state.onboarded) modal('Заменить профиль на демо?', '<p>Текущие записи на этом устройстве будут заменены вымышленными примерами. Сначала скачай резервную копию, если хочешь сохранить свой профиль.</p><button type="button" class="button secondary" data-action="export">Скачать текущую копию</button>', 'Заменить на демо', { kind: 'demo', profile: createDemo() });
        else await perform(null, { profile: createDemo(), message: 'Открыт демо-профиль. Все записи в нём — примеры.' });
        break;
      case 'new-profile': edit('onboard'); break;
      case 'journal-clear': ui.search = ''; render(); document.querySelector('[data-search="journal"]')?.focus(); break;
      case 'export': exportProfile(); break;
      case 'import': backupFile.click(); break;
      case 'main-picker': edit('main', data); break;
      case 'energy': await perform({ type: 'DAY_UPDATE', payload: { day, energy: domain.dayData(state, day).energy === 'low' ? 'normal' : 'low' } }, { message: 'Режим дня изменён. Выполнения не добавлены.' }); break;
      case 'task-result': {
        const task = state.tasks.find(x => x.id === data.id);
        if (data.status === 'minimum' && !task?.minimum) { edit('task', { id: data.id, day }); break; }
        await perform({ type: 'TASK_RESULT', payload: { id: data.id, day, status: data.status } }); break;
      }
      case 'habit-result': await perform({ type: 'HABIT_RESULT', payload: { id: data.id, day, status: data.status } }); break;
      case 'habit-cycle': {
        const order = domain.dayData(state, day).energy === 'low' ? ['unknown', 'minimum', 'full', 'skipped'] : ['unknown', 'full', 'minimum', 'skipped'];
        const current = domain.habitResult(state, data.id, day);
        const status = order[(order.indexOf(current) + 1) % order.length];
        if (status === 'minimum' && !state.habits.find(x => x.id === data.id)?.minimum) { edit('habit', { id: data.id }); break; }
        await perform({ type: 'HABIT_RESULT', payload: { id: data.id, day, status } }); break;
      }
      case 'habit-archive': confirmRemove('habit', data.id); break;
      case 'remove': confirmRemove(data.kind, data.id); break;
      case 'day-prev': ui.day = domain.addDays(ui.day, -1); render(); break;
      case 'day-next': ui.day = domain.addDays(ui.day, 1); render(); break;
      case 'day-today': ui.day = domain.todayKey(); render(); break;
      case 'week-prev': ui.week = domain.addDays(ui.week, -7); render(); break;
      case 'week-next': ui.week = domain.addDays(ui.week, 7); render(); break;
      case 'week-today': ui.week = domain.weekStart(domain.todayKey()); render(); break;
      case 'plan-day': document.getElementById(`plan-${data.day}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }); break;
      case 'month-prev': ui.month = domain.shiftMonth(ui.month, -1); render(); break;
      case 'month-next': ui.month = domain.shiftMonth(ui.month, 1); render(); break;
      case 'month-today': ui.month = domain.monthKey(domain.todayKey()); render(); break;
      case 'review-kind': ui.reviewKind = data.kind; ui.reviewPeriod = data.kind === 'month' ? domain.monthKey(domain.todayKey()) : domain.weekStart(domain.todayKey()); render(); break;
      case 'review-prev': ui.reviewPeriod = ui.reviewKind === 'month' ? domain.shiftMonth(ui.reviewPeriod, -1) : domain.addDays(ui.reviewPeriod, -7); render(); break;
      case 'review-next': ui.reviewPeriod = ui.reviewKind === 'month' ? domain.shiftMonth(ui.reviewPeriod, 1) : domain.addDays(ui.reviewPeriod, 7); render(); break;
      case 'goal-step': {
        const step = state.goals.find(x => x.id === data.id)?.steps.find(x => x.id === data.step);
        if (!step) throw new Error('Шаг цели не найден.');
        await perform({ type: 'GOAL_STEP', payload: { goalId: data.id, stepId: data.step, done: !step.done } }); break;
      }
      case 'campaign-finish': await perform({ type: 'CAMPAIGN_FINISH', payload: { id: data.id } }); break;
      case 'workout-copy': {
        const item = state.workouts.find(x => x.id === data.id);
        if (!item) throw new Error('Тренировка не найдена.');
        const copy = { ...structuredClone(item), id: crypto.randomUUID(), day: domain.todayKey() };
        modal('Повторить тренировку?', `<p>«${esc(item.title)}» будет записана на ${esc(formatDate(copy.day))}. Если ещё не тренировался, нажми «Отмена».</p>`, 'Тренировка выполнена', { kind: 'repeat', action: { type: 'WORKOUT_UPSERT', payload: copy } }); break;
      }
      case 'water-add': await perform({ type: 'DAY_UPDATE', payload: { day, waterMl: Math.max(0, domain.dayData(state, day).waterMl + Number(data.amount || 250)) } }); break;
      case 'voice': voice(); break;
      default: throw new Error('Действие пока недоступно.');
    }
  } catch (error) { showError(error); }
});

document.addEventListener('submit', async event => {
  if (!event.target.matches('#editor-form')) return;
  event.preventDefault();
  if (!context || busy) return;
  try {
    const ctx = context;
    if (['import', 'demo'].includes(ctx.kind)) { await perform(null, { profile: ctx.profile, revision: ctx.revision, close: true, message: ctx.kind === 'import' ? 'Профиль восстановлен из резервной копии' : 'Открыт демо-профиль с вымышленными записями' }); return; }
    if (['remove', 'repeat'].includes(ctx.kind)) { await perform(ctx.action, { revision: ctx.revision, close: true }); return; }
    const data = new FormData(event.target);
    const action = formAction(ctx.kind, data, { state, ui: ctx.ui, id: ctx.id, day: ctx.day });
    if (ctx.kind === 'vision') {
      const file = data.get('imageFile');
      if (file?.size) action.payload.image = await readImage(file);
    }
    if (context !== ctx) return;
    await perform(action, { revision: ctx.revision, close: true });
  } catch (error) { showError(error); }
});

async function readImage(file) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 1.5 * 1024 * 1024) throw new Error('Выбери PNG, JPEG или WebP размером до 1,5 МБ.');
  const source = await new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = () => reject(new Error('Не удалось прочитать изображение.'));
    reader.readAsDataURL(file);
  });
  await checkImage(source);
  return source;
}

function checkImage(source) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => image.naturalWidth && image.naturalHeight ? resolve() : reject(new Error('У изображения нет размера.'));
    image.onerror = () => reject(new Error('Изображение повреждено или не поддерживается браузером.'));
    image.src = source;
  });
}

document.addEventListener('change', async event => {
  const target = event.target;
  try {
    if (target.matches('[data-module]')) await perform({ type: 'PROFILE_UPDATE', payload: { modules: { [target.dataset.module]: target.checked } } });
    if (target.matches('[name="goalId"]') && context?.kind === 'task') dialog.querySelector('[name="stepId"]').innerHTML = stepOptions(state, target.value);
  } catch (error) { showError(error); }
});
document.addEventListener('input', event => {
  if (event.target.matches('[name="quickText"]')) quickPreview();
  if (event.target.matches('[data-search="journal"]')) {
    const position = event.target.selectionStart; ui.search = event.target.value; render();
    const input = document.querySelector('[data-search="journal"]'); input?.focus(); input?.setSelectionRange(position, position);
  }
});
backupFile.addEventListener('change', async () => {
  const file = backupFile.files[0]; backupFile.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app && (data.app !== 'arc-local' || data.version !== 1)) throw new Error('Это резервная копия другого приложения или версии.');
    const profile = domain.validateState(data.profile || data);
    for (const card of profile.vision) if (card.image) await checkImage(card.image);
    modal('Восстановить профиль?', `<p>Имя: <strong>${esc(profile.settings.name || 'Не указано')}</strong></p><p>Задач: ${profile.tasks.length} · привычек: ${profile.habits.length} · записей в дневнике: ${profile.journal.length}.</p><p>Текущий локальный профиль будет заменён. До подтверждения ничего не изменится.</p>`, 'Восстановить', { kind: 'import', profile });
  } catch (error) { notify(`Копия не импортирована: ${error.message}`, true); }
});
dialog.addEventListener('cancel', () => { recognition?.abort(); recognition = null; context = null; });
window.addEventListener('popstate', () => { ui.route = routes.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'today'; render(); });
store.subscribe(async () => {
  try { const latest = await store.load(); if (latest.revision !== state.revision) { state = latest; render(); notify('Данные обновлены из другой вкладки'); } }
  catch (error) { showError(error); }
});

try { state = await store.load(); render(); }
catch (error) {
  app.innerHTML = `<main id="main" class="loading-screen"><h1>Не удалось открыть ARC</h1><p>${esc(error.message)}</p><p>Проверь доступ к локальному хранилищу браузера и обнови страницу.</p></main>`;
  console.error(error);
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/service-worker.js').catch(() => { /* Offline installation is optional; profile writes still use IndexedDB. */ });
