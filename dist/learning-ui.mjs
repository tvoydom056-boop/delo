import { LEARNING_CASES, createLearningStore, deriveLearning } from './learning-core.mjs';
import { escape, dateLabel } from './profile-ui.mjs';

const integrated = window.BAT_RPG === true;
const steps = { lesson: 'Материал', practice: 'Практика', review: 'Проверка' };
const copy = {
  'js-immutable-updates': {
    number: '01', name: 'Следы в общем объекте', subject: 'JavaScript · состояние и ссылки',
    brief: 'После небольшого изменения интерфейс показывает старые данные. Разберись, где копия остаётся связанной с исходным объектом, и проверь поведение на небольшом примере.',
    result: 'Небольшая работа с обновлением данных, проверками и объяснением, почему исходное состояние сохранилось.',
    evenings: ['Зафиксировать исходную попытку', 'Разобраться в ссылках и копировании', 'Выполнить самостоятельную лабораторную', 'Проверить результат и границы решения', 'Решить новую задачу спустя паузу'],
  },
  'http-race-cancel': {
    number: '02', name: 'Ответ, который опоздал', subject: 'HTTP · асинхронность и отмена',
    brief: 'Два запроса возвращаются в неожиданном порядке. Исследуй, какой ответ получает право изменить экран, и как воспроизвести сбой до исправления.',
    result: 'Воспроизводимый сценарий гонки запросов и проверка поведения при отмене и ошибке.',
    evenings: ['Воспроизвести смену порядка ответов', 'Изучить запросы и отмену', 'Выполнить самостоятельную лабораторную', 'Проверить ошибки и повторные действия', 'Перенести приём в другой сценарий'],
  },
  'ts-unknown-boundary': {
    number: '03', name: 'Данные без удостоверения', subject: 'TypeScript · внешние данные',
    brief: 'Внешние данные выглядят знакомо, но их форма пока не подтверждена. Найди границу, на которой предположение должно стать проверкой.',
    result: 'Проверяемая граница внешних данных с понятным поведением для неверного входа.',
    evenings: ['Разобрать неизвестный вход', 'Изучить сужение типов', 'Выполнить самостоятельную лабораторную', 'Проверить допустимые и неверные данные', 'Применить подход в новой задаче'],
  },
};

let store, snapshot, loaded = false, notify = () => {}, redraw = () => {}, pendingRestore = null, importReadId = 0;
const inputDrafts = new Map();

function context() {
  return { progress: window.BAT_FRONTEND_STORE?.read(), course: window.BAT_FRONTEND, core: window.BAT_FRONTEND_CORE, studyCore: window.BAT_STUDY_CORE, studyPilot: window.BAT_STUDY_PILOT };
}

function refreshSnapshot() {
  if (!store) return;
  snapshot = deriveLearning({ state: store.read().state, ...context() });
}

function requestedCase() {
  const hashQuery = location.hash.includes('?') ? location.hash.slice(location.hash.indexOf('?') + 1) : '';
  const id = new URLSearchParams(location.search).get('case') || new URLSearchParams(hashQuery).get('case');
  return LEARNING_CASES.some(item => item.id === id) ? id : null;
}

export function learningPage(hash = location.hash) {
  return hash.replace(/^#/, '').split('?')[0] || learningDefaultPage();
}

export function learningDefaultPage() { return integrated ? 'learning' : 'home'; }

function localUrl(path) { return new URL(`../${path}`, location.href); }

function launchUrl(item, step) {
  const lessonId = step === 'lesson' ? item.lessonId : item.finaleLessonId;
  const url = localUrl(`frontend/lessons/${encodeURIComponent(lessonId)}/index.html`);
  url.searchParams.set('rpgCase', item.id);
  if (step !== 'lesson') url.hash = step === 'practice' ? 'fe-practice' : 'fe-report';
  return url.href;
}

function studyUrl(item) {
  const url = localUrl('frontend/study/practice/index.html');
  url.searchParams.set('lesson', item.lessonId); url.searchParams.set('rpgCase', item.id);
  return url.href;
}

function draftFor(item) { return inputDrafts.has(item.id) ? inputDrafts.get(item.id) : item.draft || ''; }

function hintFor(item) {
  const lesson = window.BAT_FRONTEND?.lessons.find(entry => entry.id === item.lessonId);
  return `Я выполняю учебное дело «${item.title}».\n\nУсловие:\n${copy[item.id].brief}\nЦель урока: ${lesson?.goal || copy[item.id].result}\nРезультат: ${copy[item.id].result}\nЛаборатория: ${item.assignmentId}. Текущий шаг: ${steps[item.step]}.\n\nПомоги мне рассуждать. Сначала попроси мой прогноз и способ воспроизвести проблему. Затем давай по одной подсказке и предлагай проверку гипотезы. Запроси мой код или точную ошибку, когда их не хватает. Утверждение о корректности подкрепляй результатом запуска.\n\nМой прогноз, вопрос или попытка:\n${draftFor(item).trim() || 'Пока не записаны — сначала спроси, что я уже попробовал.'}\n\nВ конце предложи похожую новую задачу для самостоятельной проверки.`;
}

function launchLink(item, step, label, primary = false) {
  return `<a class="button${primary ? '' : ' secondary'}" href="${escape(launchUrl(item, step))}" data-learning-launch="${step}" ${primary ? 'data-learning-continue' : ''} data-case="${escape(item.id)}">${escape(label)}</a>`;
}

function status(item) {
  if (item.currentReportPassed) return item.evidenceKind === 'legacy-report' ? 'Отчёт зачтён BAT; режим старого отчёта не указан' : 'Отчёт прошёл проверку BAT';
  if (item.historicalOnly) return 'Есть прежняя награда · текущая проверка не подтверждена';
  if (item.currentLessonCompleted) return 'Материал отмечен в BAT';
  return 'Можно начать с исходной попытки';
}

export function renderLearningView() {
  if (!integrated) return `<section class="learning-entry panel"><p class="eyebrow">Инженерная кампания</p><h2>Продолжить в локальной библиотеке</h2><p>Материалы, лабораторные и проверки собраны в одной игровой оболочке. Открой её на этом ПК, чтобы работать с сохранениями BAT.</p><a class="button" href="http://127.0.0.1:8769/site/rpg/?case=js-immutable-updates#learning">Открыть кампанию</a><p class="quiet-note">Локальная библиотека должна быть запущена. Прежнее дело RPG остаётся в этом браузере.</p></section>`;
  if (!loaded || !snapshot?.selected) return `<section class="learning-entry panel" aria-live="polite"><p class="eyebrow">Инженерная кампания</p><h2>${loaded ? 'Учебные данные пока недоступны' : 'Открываем материалы дела'}</h2><p>${loaded ? 'Проверь запуск локальной библиотеки. Прежний профиль RPG доступен в соседних разделах.' : 'Подготавливаем сохранённый шаг и результаты BAT.'}</p>${loaded ? `<a class="button secondary" href="${escape(localUrl('frontend/index.html').href)}">Открыть библиотеку</a>` : ''}</section>`;
  const item = snapshot.selected, text = copy[item.id], read = store.read();
  const continueStep = item.step;
  const completed = snapshot.cases.filter(entry => entry.currentReportPassed).length;
  const transfer = item.transfer || {};
  return `<section class="learning-campaign" aria-labelledby="campaign-heading">
    <div class="learning-masthead"><div><p class="eyebrow">Кампания 01 · инженерная практика</p><h2 id="campaign-heading">Вечернее дело</h2><p>До 40 минут за подход. Продолжай с сохранённого шага.</p></div><div class="learning-ledger"><strong>${snapshot.rewardXp || 0} XP</strong><span>Учебная практика</span><small>${completed} из ${snapshot.cases.length} отчётов подтверждены BAT</small></div></div>
    ${!read.safeToSave || !read.persistent ? `<p class="storage-warning" role="alert">${escape(read.error || 'Учебное хранилище недоступно. Изменения не будут сохранены.')}</p>` : ''}${!snapshot.available ? '<p class="storage-warning" role="status">Результаты BAT сейчас недоступны. Прохождение и проверка не подтверждены.</p>' : ''}
    <div class="learning-layout"><div class="learning-main">
      <article class="learning-case" aria-labelledby="learning-case-title"><header class="learning-case-heading"><span class="learning-case-number">Дело ${text.number}</span><p class="eyebrow">${text.subject}</p><h2 id="learning-case-title">${text.name}</h2></header>
        <div class="learning-continue"><div><small>Сохранённый шаг</small><strong>${steps[continueStep]}</strong></div>${launchLink(item, continueStep, 'Продолжить дело', true)}</div>
        <div class="learning-case-brief"><p>${text.brief}</p></div><div class="learning-case-status" data-learning-evidence><span class="learning-status-dot${item.currentReportPassed ? ' passed' : ''}" aria-hidden="true"></span><span>${status(item)}</span></div>
        <ol class="learning-stages">${Object.entries(steps).map(([step, label], index) => `<li class="learning-stage${item.step === step ? ' current' : ''}"><div class="learning-stage-heading"><span>${String(index + 1).padStart(2, '0')}</span><h3>${label}</h3><small>${step === 'lesson' ? item.currentLessonCompleted ? 'Отмечен в BAT' : 'Теория и примеры' : step === 'practice' ? 'Самостоятельная работа' : item.currentReportPassed ? 'Проверка пройдена' : 'Результат и критерии'}</small></div><p>${step === 'lesson' ? 'Открой существующий урок. Сопоставь объяснение со своим прогнозом поведения кода.' : step === 'practice' ? 'Работай в лабораторной BAT. Исходную попытку и исправление выполняешь ты.' : 'Передай результат в штатную проверку BAT. Открытие этого экрана само по себе не закрывает дело.'}</p>${launchLink(item, step, step === 'lesson' ? 'Открыть материал' : step === 'practice' ? 'Открыть лабораторную' : 'Открыть проверку')}</li>`).join('')}</ol>
        <details class="learning-rhythm"><summary>Пять вечеров дела · без сроков и штрафов</summary><ol>${text.evenings.map((label, index) => `<li><span>${index + 1}</span>${escape(label)}</li>`).join('')}</ol><p>Ориентир — около 40 минут за подход. Можно остановиться на любом шаге и продолжить после паузы.</p></details>
      </article>
      <section class="learning-notebook" aria-labelledby="learning-notebook-title"><div class="section-heading"><h2 id="learning-notebook-title">Черновик разбора</h2><span class="learning-optional">Необязательно</span></div><p>Короткий прогноз, попытка или вопрос. Этот текст поможет вернуться к мысли и собрать запрос для ИИ.</p><form id="learning-draft-form" data-case="${escape(item.id)}"><label class="field" for="learning-draft"><span>Что я проверяю и что уже попробовал</span><textarea id="learning-draft" name="draft" maxlength="5000" rows="4">${escape(draftFor(item))}</textarea></label><div class="inline-actions"><button class="button secondary" type="submit">Сохранить черновик</button><button class="text-button" type="button" data-learning-action="copy-hint" data-case="${escape(item.id)}">Скопировать запрос для ИИ</button></div><p class="quiet-note">${item.hinted ? 'Использование подсказки отмечено. Это контекст попытки, без штрафа.' : 'Сначала попробуй сам. Помощь ИИ не считается независимой проверкой.'}</p><p id="learning-draft-status" class="learning-feedback" role="status"></p></form><details class="learning-hint"><summary>Посмотреть запрос перед копированием</summary><pre id="learning-hint-text">${escape(hintFor(item))}</pre></details></section>
      <section class="learning-next" aria-labelledby="learning-next-title"><h2 id="learning-next-title">Следующие дела</h2><div class="learning-case-list">${snapshot.cases.map(entry => `<button class="learning-case-choice${entry.id === item.id ? ' active' : ''}" type="button" data-learning-action="select-case" data-learning-case="${escape(entry.id)}" data-case="${escape(entry.id)}" aria-pressed="${entry.id === item.id}"><span>${copy[entry.id].number}</span><div><strong>${copy[entry.id].name}</strong><small>${copy[entry.id].subject}</small></div><span class="learning-choice-state">${entry.currentReportPassed ? 'Проверено' : entry.id === item.id ? 'В работе' : 'Открыть'}</span></button>`).join('')}</div></section>
    </div><aside class="learning-inspector" aria-label="Ориентиры инженерного дела"><div class="learning-portrait art" style="--art:3" role="img" aria-label="Мастер исследует устройство небольшого механизма"></div><p class="eyebrow">Результат вечера</p><h2>Оставить след в коде</h2><p>${text.result}</p><div class="learning-evidence"><h3>Проверить перенос</h3><p>После паузы реши новую похожую задачу. Сохрани условия помощи: самостоятельная работа и работа с подсказкой — разные попытки.</p><span class="tag">${escape(transfer.label || 'Новая задача — в самостоятельной практике BAT')}</span>${item.id === 'js-immutable-updates' ? `<a class="text-button learning-study-link" href="${escape(studyUrl(item))}" data-learning-launch="review" data-learning-study data-case="${escape(item.id)}">Карточки и проверка через неделю</a>` : ''}</div><details class="learning-horizon"><summary>После первого пилота</summary><ol><li><strong>Backend</strong><span>Небольшой API и SQLite: данные, контракт, проверка ошибок.</span></li><li><strong>DevOps</strong><span>Сборка, логи и безопасный откат: запустить изменение и восстановить прошлую версию.</span></li><li><strong>Продуктовая практика</strong><span>Необязательная ветка: найти неудобство во фронтенде и проверить небольшое улучшение.</span></li></ol></details><p class="quiet-note">Пропуски не отнимают опыт. XP фиксирует практику; качество решения проверяется отдельно.</p></aside></div>
    <section class="learning-storage" aria-labelledby="learning-storage-title"><div><p class="eyebrow">Сохранения на этом ПК</p><h2 id="learning-storage-title">Копии трёх частей дела</h2><p>У кампании, библиотеки BAT и прежнего профиля RPG свои данные. Сохраняй нужные части отдельно.</p></div><div class="learning-backup-actions"><button class="button secondary" type="button" data-learning-action="export">Скачать копию кампании</button><button class="button secondary" type="button" data-learning-action="import">Восстановить кампанию</button><a class="text-button" href="${escape(localUrl('pages/settings/index.html').href)}">Копия библиотеки BAT</a><button class="text-button" type="button" data-action="navigate" data-page="profile">Прежний профиль и копия RPG</button></div></section>
  </section>`;
}

function download(text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url; anchor.download = `lichnoe-delo-campaign-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function showImport() {
  pendingRestore = null; importReadId++;
  const dialog = document.querySelector('#dialog');
  if (dialog.open) dialog.close();
  dialog.innerHTML = `<header class="dialog-head"><div><h2 id="dialog-title">Восстановить кампанию</h2><small>Сначала проверим файл и покажем состав копии</small></div><button class="dialog-close" type="button" data-action="close-dialog" aria-label="Закрыть окно">×</button></header><div class="dialog-body"><form id="learning-import-form"><label class="field file-field" for="learning-backup-file"><span>Копия кампании · JSON, до 1 МБ</span><input type="file" id="learning-backup-file" name="file" accept=".json,application/json" required></label><p class="quiet-note">Это восстановит только учебную кампанию. Данные BAT и прежнего профиля RPG импортируются в своих разделах.</p><p id="learning-import-error" class="field-error" role="status"></p><button class="button" type="submit">Проверить копию</button></form><div id="learning-import-preview"></div></div>`;
  dialog.showModal();
}

async function selectRequested() {
  const caseId = requestedCase();
  if (caseId && store.read().state.selectedCaseId !== caseId) await store.update({ type: 'select-case', caseId });
  const step = new URLSearchParams(location.search).get('step');
  if (caseId && Object.hasOwn(steps, step) && store.read().state.cases[caseId].step !== step) await store.update({ type: 'set-step', caseId, step });
}

async function sync() {
  if (!store || !integrated) return;
  await selectRequested();
  await store.syncBAT(context());
  refreshSnapshot();
  if (learningPage() === 'learning' && document.activeElement?.id !== 'learning-draft') redraw();
}

async function saveDraft(caseId) {
  const item = snapshot.cases.find(entry => entry.id === caseId);
  if (!item) return { ok: false, message: 'Дело не найдено.' };
  const draft = draftFor(item);
  const result = await store.update({ type: 'save-draft', caseId, draft });
  if (result.ok && inputDrafts.get(caseId) === draft) inputDrafts.delete(caseId);
  refreshSnapshot();
  return result;
}

async function handleClick(event) {
  const link = event.target.closest('[data-learning-launch]');
  if (link && integrated && store) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const item = snapshot.cases.find(entry => entry.id === link.dataset.case);
    if (!item || !(link.dataset.learningLaunch in steps)) return;
    const result = await store.update({ type: 'set-step', caseId: item.id, step: link.dataset.learningLaunch });
    if (!result.ok) return notify(result.message, true);
    location.assign(link.hasAttribute('data-learning-study') ? studyUrl(item) : launchUrl(item, link.dataset.learningLaunch));
    return;
  }
  const button = event.target.closest('[data-learning-action]');
  if (!button || !store) return;
  const action = button.dataset.learningAction;
  if (action === 'select-case') {
    const caseId = button.dataset.case;
    if (!LEARNING_CASES.some(item => item.id === caseId)) return;
    const result = await store.update({ type: 'select-case', caseId });
    if (!result.ok) return notify(result.message, true);
    const url = new URL(location.href); url.searchParams.set('case', caseId); url.searchParams.delete('step'); url.hash = 'learning';
    history.replaceState(null, '', url); refreshSnapshot(); redraw();
    document.querySelector('#learning-case-title')?.scrollIntoView({ block: 'start' });
  } else if (action === 'copy-hint') {
    const item = snapshot.cases.find(entry => entry.id === button.dataset.case);
    if (!item) return;
    try {
      await navigator.clipboard.writeText(hintFor(item));
      const result = await store.update({ type: 'use-hint', caseId: item.id });
      refreshSnapshot();
      notify(result.ok ? 'Запрос скопирован. Начни со своего прогноза и попытки.' : `Запрос скопирован. ${result.message}`, !result.ok);
    } catch {
      const details = document.querySelector('.learning-hint');
      if (details) { details.open = true; details.querySelector('pre').textContent = hintFor(item); details.scrollIntoView({ block: 'center' }); }
      notify('Автоматическое копирование недоступно. Запрос раскрыт — скопируй текст вручную.', true);
    }
  } else if (action === 'export') {
    try { await store.ready(); download(store.exportBackup()); notify('Копия кампании подготовлена. BAT и прежний профиль сохраняются отдельно.'); }
    catch { notify('Не удалось подготовить копию кампании.', true); }
  } else if (action === 'import') showImport();
  else if (action === 'confirm-restore' && pendingRestore !== null) {
    button.disabled = true;
    const result = await store.restore(pendingRestore);
    if (result.ok) {
      pendingRestore = null; inputDrafts.clear();
      const url = new URL(location.href); url.searchParams.delete('case'); url.searchParams.delete('step'); url.hash = 'learning'; history.replaceState(null, '', url);
      refreshSnapshot(); document.querySelector('#dialog').close(); redraw(); notify('Кампания восстановлена. Текущий статус проверок сверится с BAT.'); await sync();
    } else { button.disabled = false; document.querySelector('#learning-import-error').textContent = result.message; }
  }
}

async function handleSubmit(event) {
  if (event.target.id === 'learning-draft-form') {
    event.preventDefault();
    const caseId = event.target.dataset.case;
    const result = await saveDraft(caseId);
    if (learningPage() !== 'learning') return;
    const form = document.querySelector('#learning-draft-form');
    if (form?.dataset.case === caseId) form.querySelector('#learning-draft-status').textContent = result.ok ? 'Черновик сохранён.' : result.message;
    return;
  }
  if (event.target.id !== 'learning-import-form') return;
  event.preventDefault(); pendingRestore = null;
  const readId = ++importReadId;
  const error = document.querySelector('#learning-import-error'), preview = document.querySelector('#learning-import-preview');
  preview.innerHTML = ''; error.textContent = '';
  const file = event.target.querySelector('input[type=file]').files[0];
  if (!file || file.size > 1024 * 1024) { error.textContent = 'Выбери JSON-копию размером до 1 МБ.'; return; }
  try {
    const text = await file.text(), result = store.previewRestore(text);
    if (readId !== importReadId || !preview.isConnected) return;
    if (!result.ok) { error.textContent = result.message; return; }
    pendingRestore = text;
    const selected = LEARNING_CASES.find(item => item.id === result.state.selectedCaseId);
    preview.innerHTML = `<div class="import-preview"><h3>Копия проверена</h3><p>Дел: ${Object.keys(result.state.cases).length}. Записанных наград: ${Object.keys(result.state.rewards).length}.</p><p>Текущее дело: ${escape(selected?.title || result.state.selectedCaseId)}.</p><p>Изменено: ${escape(dateLabel(result.state.updatedAt, true))}.</p><p>После подтверждения текущая кампания будет заменена. Предыдущая копия сохранится в браузере. Текущие проверки сверятся с данными BAT.</p><button class="button" type="button" data-learning-action="confirm-restore">Подтвердить восстановление</button></div>`;
  } catch { error.textContent = 'Не удалось прочитать копию. Выбери корректный JSON-файл кампании.'; }
}

export function setupLearning(callbacks) {
  notify = callbacks.notify; redraw = callbacks.redraw;
  if (!integrated) return;
  store = createLearningStore({ storage: { getItem: key => window.localStorage.getItem(key), setItem: (key, value) => window.localStorage.setItem(key, value) }, locks: navigator.locks, eventTarget: window });
  document.addEventListener('click', event => { handleClick(event).catch(() => notify('Не удалось сохранить учебный шаг. Данные не заменены.', true)); });
  document.addEventListener('submit', event => { handleSubmit(event).catch(() => notify('Не удалось обработать учебную запись.', true)); });
  document.addEventListener('input', event => {
    if (event.target.id !== 'learning-draft') return;
    const form = event.target.closest('form'); inputDrafts.set(form.dataset.case, event.target.value);
    const hint = document.querySelector('#learning-hint-text'), item = snapshot.cases.find(entry => entry.id === form.dataset.case);
    if (hint && item) hint.textContent = hintFor(item);
  });
  document.addEventListener('change', event => {
    if (event.target.id !== 'learning-backup-file') return;
    pendingRestore = null; importReadId++;
    document.querySelector('#learning-import-preview').innerHTML = '';
    document.querySelector('#learning-import-error').textContent = '';
  });
  store.subscribe(() => { refreshSnapshot(); if (loaded && learningPage() === 'learning' && document.activeElement?.id !== 'learning-draft') redraw(); });
  window.addEventListener('focus', () => { sync().catch(() => notify('Не удалось сверить результаты BAT.', true)); });
  window.addEventListener('hashchange', () => { if (learningPage() === 'learning') sync().catch(() => {}); });
  Promise.resolve().then(() => window.BAT_FRONTEND_STORE?.ready()).then(() => store.ready()).then(async () => { loaded = true; await sync(); }).catch(() => { loaded = true; refreshSnapshot(); redraw(); notify('Учебное хранилище недоступно. Прежние данные не изменены.', true); });
}
