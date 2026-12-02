import { SKILLS, PERKS, ROUTES, QUESTIONS, STARTER_IDS, STORAGE_KEY, V2_STORAGE_KEY, LEGACY_STORAGE_KEY, BACKUP_KEY, initialState, upgradeState, validState, dayKey, skillXp, totalXp, earnedXp, demoXp, developmentPoints, tasksForDay, isCompleted, transition, loadProgress, activeChapters, routeChapter, chapterProgress, periodStats, timerSegmentSeconds, exportBackup, parseBackup } from './state.mjs';
import { escape, dateLabel, routeName, options, routeOptions, criterionNames, helpNames, difficultyNames, safeLink, quietMode, chapterDay, renderProfileView, renderChecksView, renderJournalView } from './profile-ui.mjs';
import { renderDevelopmentView } from './development-ui.mjs';
import { renderHelpButton, renderHelp } from './help-ui.mjs';
import { voiceButton, attachVoice, toggleVoice, stopVoiceDraft, cancelVoice } from './voice-ui.mjs';
import { renderProjects, projectForm, projectStepForm, projectResultForm, projectMilestoneOptions, projectAttemptFields } from './projects-ui.mjs';
import { assistantContext, assistantPrompt, parseAssistantProposal, applyAssistantProposal } from './assistant-core.mjs';
import { assistantSetup, assistantReady, assistantProposalForm, assistantPreview, editedProposal, profileNotesView, assistantJournalChoices } from './assistant-ui.mjs';
import { CHARACTER_SKILLS } from './character-catalog.mjs';
import { renderCharacterSheet, renderExternalResults, renderConversationProfile, characterAssessmentForm, characterIdentityForm, characterTestForm, characterLinkForm, characterPracticeForm, characterTabs } from './character-ui.mjs';
import { LIFE_SPHERES, LIFE_INTERESTS } from './life-catalog.mjs';
import { renderLifeHome, renderLifePortrait, lifeSphereForm, lifeFocusForm, lifeProjectLinkForm, lifeInterestForm } from './life-ui.mjs';
import { assessmentInstrument } from './assessment-catalog.mjs';
import { assessmentRun, assessmentDraft } from './assessment-core.mjs';
import { renderAssessmentHub, renderAssessmentRun, renderAssessmentResults, renderComputedProfile } from './assessment-ui.mjs';
import { renderDiscovery, discoveryForm, discoveryStrengthForm } from './discovery-ui.mjs';
import { DISCOVERY_FIELDS } from './discovery-core.mjs';
import { projectAttemptView } from './attempt-core.mjs';
import { journeyModel } from './journey-core.mjs';
import { renderDailyHome, renderDailyPlan, renderDailyTrackers, renderDailyReview, renderDailyAnalytics, dailyHomeModel, dailyHabitForm, dailyMinimumForm, dailyScheduleForm, dailyMainForm, dailyFocusForm, dailyMarkForm, dailyCampaignForm } from './daily-ui.mjs';
import { renderSimpleHome, journeyGoalForm, journeySelectForm, journeyStepForm, journeyReflectionForm, renderReflection } from './simple-home-ui.mjs';

import { characterStage } from './character-stage.mjs';
import { learningPage, renderLearningView, setupLearning } from './learning-ui.mjs';
import { frontSchoolUrl, renderEngineeringCheckpoints, setupEngineeringCheckpoints } from './engineering-checkpoints.mjs';
import { createActivityUI } from './activity-ui.mjs';
import { createProgressStore } from './progress-store.mjs';

const app = document.querySelector('#app');
const dialog = document.querySelector('#dialog');
const notice = document.querySelector('#notice');
const storage = { getItem: key => window.localStorage.getItem(key), setItem: (key, value) => window.localStorage.setItem(key, value), removeItem: key => window.localStorage.removeItem(key) };
const loaded = loadProgress({ getItem: storage.getItem, setItem() {} });
let state = loaded.state;
let persistent = loaded.persistent;
let safeToSave = loaded.safeToSave;
let storageError = loaded.error;
let lastSavedRaw = null, progressSnapshot = null, progressRevision = -1, persistenceReady = false, pendingWrites = 0;
let legacyRaw = null;
try { for (const key of [STORAGE_KEY, V2_STORAGE_KEY, LEGACY_STORAGE_KEY]) { const raw = storage.getItem(key); if (raw !== null) { legacyRaw = raw; break; } } } catch {}
const progressStore = createProgressStore({ storage, storageKey: STORAGE_KEY, backupKey: BACKUP_KEY, validate: raw => { try { return validState(JSON.parse(raw)); } catch { return false; } } });
try {
  const snapshot = await progressStore.initialize(safeToSave ? JSON.stringify(upgradeState(state)) : null, { legacyRaw });
  if (snapshot.raw !== null) {
    state = upgradeState(JSON.parse(snapshot.raw)); progressSnapshot = snapshot.raw; lastSavedRaw = snapshot.raw; progressRevision = snapshot.revision;
    persistenceReady = true; persistent = true; safeToSave = true; storageError = '';
  } else { persistent = false; storageError ||= 'Основное сохранение недоступно. Восстанови резервную копию перед изменениями.'; }
} catch (error) { persistent = false; storageError = error.message; }
const formSaves = new WeakMap(), formRevisions = new WeakMap(), dirtyForms = new Set();
let progressChannel = null;
try { if (typeof BroadcastChannel !== 'undefined') progressChannel = new BroadcastChannel(STORAGE_KEY); } catch {}
let pendingProposal = null;
let pendingAssistantContext = null;
const pages = ['home', 'life', 'practice', 'learning', 'profile', 'path', 'checks', 'journal', 'plan', 'trackers', 'review', 'analytics'];
const currentPage = () => { const next = learningPage(location.hash || '#home'); return pages.includes(next) ? next : 'home'; };
let page = currentPage();
let displayedDay = dayKey();
let selectedSkill = 'attention';
let selectedTask = null;
let focusPractice = false;
let migrationBackupAvailable = false;
try { migrationBackupAvailable = typeof await progressStore.readLegacy() === 'string'; } catch {}
const ui = { profileTab: 'portrait', characterSkill: state.character?.focusSkill || state.character?.signatureSkill || 'conceptualization', lifeSphere: state.life?.focus?.sphereId || 'work', routeId: state.profile?.primaryRoute || ROUTES[0].id, journalRoute: '', journalDay: dayKey(), migrationBackupAvailable };
const activityUI = createActivityUI({ redraw: () => { if (page === 'journal') render(); }, isVisible: () => page === 'journal' && !dialog.open, onReport: syncActivityReport, awards: () => state.activityAwards || [], quiet: () => quietMode(state), eligibleSince: () => state.createdAt, onLink: openActivityLink });
let activityJournalVisible = false;
let activityJournalDay = null;
let noticeTimeout, answerTimeout, timerInterval;
let timerRemaining = 0, timerDeadline = 0, timerElapsedSeconds = 0, timerSegmentStarted = 0;
let timerRunning = false, practiceTask = null, practiceDay = null, pendingImport = null;
let dialogOpener = null, dialogFocusKey = null, dialogRevision = null;

const paths = {
  home: '<path d="m3 10 9-7 9 7v10H3Z"/><path d="M9 20v-7h6v7"/>', user: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  check: '<path d="M8 4H5v17h14V4h-3"/><path d="M9 2h6v4H9Z"/><path d="m8 13 3 3 5-6"/>', tick: '<path d="m4 12 5 5L20 6"/>', plus: '<path d="M12 4v16M4 12h16"/>', cross: '<path d="m6 6 12 12M6 18 18 6"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="1"/><path d="M8 10V6a4 4 0 0 1 8 0v4M12 14v3"/>', eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>', message: '<path d="M21 11a8 8 0 0 1-8 8H7l-5 3 2-6a9 9 0 1 1 17-5Z"/>',
  tool: '<path d="m3 21 9-9M14 4l6 6M12 8l4-4 5 5-4 4M4 7l13 13M3 3l5 1-4 4Z"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 1v3M12 20v3M1 12h3M20 12h3M4 4l2 2M18 18l2 2M4 20l2-2M18 6l2-2"/>',
  diamond: '<path d="m12 2 8 10-8 10-8-10Z"/>', play: '<path d="m8 4 12 8-12 8Z"/>', pause: '<path d="M8 5v14M16 5v14"/>', path: '<circle cx="5" cy="19" r="2"/><circle cx="19" cy="5" r="2"/><path d="M5 17v-4a3 3 0 0 1 3-3h8a3 3 0 0 0 3-3"/>', journal: '<path d="M5 3h14v18H5zM9 7h6M9 11h6M9 15h4"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.diamond}</svg>`;
const newId = prefix => `${prefix}-${crypto.randomUUID()}`;
const numberOrNull = value => value === '' || value === null ? null : Number(value);

function notify(message, error = false) { clearTimeout(noticeTimeout); notice.textContent = message; notice.className = `notice visible${error ? ' error' : ''}`; noticeTimeout = setTimeout(() => { notice.className = 'notice'; }, 4500); }
function hasDirtyForms() {
  for (const form of dirtyForms) { if (form.isConnected === false) dirtyForms.delete(form); }
  return dirtyForms.size > 0;
}
function markFormDirty(form) {
  if (!form) return;
  dirtyForms.add(form);
  if (!formRevisions.has(form)) formRevisions.set(form, state.revision || 0);
}
function adoptProgress(snapshot) {
  if (snapshot.raw === null || snapshot.revision < progressRevision) return false;
  const next = upgradeState(JSON.parse(snapshot.raw));
  if (!validState(next)) throw new Error('Основное сохранение не прошло проверку. Восстанови резервную копию.');
  const changed = snapshot.raw !== progressSnapshot;
  state = next; progressSnapshot = snapshot.raw; lastSavedRaw = snapshot.raw; progressRevision = snapshot.revision;
  persistenceReady = true; persistent = true; safeToSave = true; storageError = '';
  return changed;
}
async function syncStoredState({ redraw = true, announce = false } = {}) {
  try {
    const snapshot = await progressStore.read();
    if (snapshot.raw === null) throw new Error('Основное сохранение отсутствует. Восстанови резервную копию.');
    const changed = adoptProgress(snapshot);
    if (changed) {
      pendingProposal = null; pendingAssistantContext = null;
      if (redraw && !dialog.open && !hasDirtyForms()) render();
      if (announce) notify('Данные изменились в другой вкладке. Введённый текст сохранён в форме; проверь обновлённое дело.', true);
    }
    return changed;
  } catch (error) {
    persistenceReady = false; persistent = false; storageError = error.message;
    if (redraw && !dialog.open && !hasDirtyForms()) render();
    return false;
  }
}
async function storageIsCurrent() {
  const revision = progressRevision;
  await syncStoredState({ redraw: false });
  if (!persistenceReady) return false;
  if (revision === progressRevision) return true;
  if (!dialog.open && !hasDirtyForms()) render();
  notify('Данные изменились в другой вкладке. Проверь обновлённое дело и повтори действие.', true);
  return false;
}
async function withProgressWrite(change, { backup = false, recover = false, rebase = false, expectedRevision = state.revision || 0, expectedSnapshot = progressSnapshot } = {}) {
  if (!persistenceReady && !recover) await syncStoredState({ redraw: false });
  if (!persistenceReady && !recover) return { ok: false, state, message: storageError || 'Основное хранилище недоступно. Изменения не сохранены.' };
  pendingWrites++;
  try {
    const saved = await progressStore.write(raw => {
      if (raw === null && !recover) throw new Error('Основное сохранение отсутствует. Восстанови резервную копию.');
      let current = state;
      let validatedStoredRaw = false;
      if (raw !== null) { try { current = upgradeState(JSON.parse(raw)); validatedStoredRaw = validState(current); } catch { if (!recover) throw new Error('Основное сохранение повреждено.'); } }
      if (!recover && !validState(current)) throw new Error('Основное сохранение не прошло проверку.');
      if (!rebase && ((validatedStoredRaw || !recover || persistenceReady) && raw !== expectedSnapshot || validatedStoredRaw && (current.revision || 0) !== expectedRevision)) return { result: { ok: false, state: current, stale: true, message: 'Данные изменились. Введённый текст остался в форме; открой актуальное действие и повтори сохранение.' } };
      const result = change(current);
      if (!result.ok) return { result };
      const nextRaw = JSON.stringify(upgradeState(result.state));
      return nextRaw === raw ? { result } : { raw: nextRaw, result };
    }, { backup, recover, minimumRevision: progressRevision });
    adoptProgress(saved.snapshot);
    if (saved.changed) { try { progressChannel?.postMessage({ revision: saved.snapshot.revision }); } catch {} }
    return saved.result;
  } catch (error) {
    persistent = false; storageError = error.message;
    return { ok: false, state, message: `${error.message || 'Не удалось сохранить.'} Введённый текст остаётся в форме. Повтори сохранение.` };
  } finally { pendingWrites--; }
}
async function commitState(next, backup = false) {
  const result = await withProgressWrite(() => ({ ok: true, state: next }), { backup });
  if (!result.ok) notify(result.message, true);
  return result.ok;
}
async function dispatch(action, { redraw = true, quiet = false, rebase = false, expectedRevision = state.revision || 0 } = {}) {
  const result = await withProgressWrite(current => { const beforeXp = totalXp(current), next = transition(current, action); return next.ok ? { ...next, xpDelta: totalXp(next.state) - beforeXp } : next; }, { rebase, expectedRevision });
  if (!result.ok) { if (!quiet) notify(result.message, true); return result; }
  if (redraw) render();
  if (!quiet) {
    const message = quietMode(state) && action.type === 'complete' ? 'Выполнение записано.' : quietMode(state) && action.type === 'finish-chapter' ? 'Глава сохранена в досье.' : result.message;
    notify(result.xpDelta ? quietMode(state) ? result.xpDelta > 0 ? 'Результат сохранён.' : 'Отметка изменена.' : `${result.xpDelta > 0 ? 'Результат сохранён.' : 'Отметка изменена.'} ${result.xpDelta > 0 ? '+' : ''}${result.xpDelta} XP · всего ${totalXp(state)} XP.` : message);
  }
  return result;
}
async function syncActivityReport(report) {
  const result = await dispatch({ type: 'sync-activity-results', results: report.results }, { redraw: false, quiet: true, rebase: true });
  if (result.ok && result.addedXp > 0) notify(quietMode(state) ? 'Результаты дневника сохранены в деле.' : `Дневник: +${result.addedXp} XP за готовые результаты.`);
  return result;
}
async function openActivityLink(sourceWorkId) {
  if (!await storageIsCurrent()) return;
  const receipt = state.activityAwards?.find(item => item.sourceWorkId === sourceWorkId);
  const award = receipt?.mergedInto ? state.activityAwards.find(item => item.sourceWorkId === receipt.mergedInto) : receipt;
  if (!award || award.status !== 'active') return;
  if (!state.completions.length) return notify('В обычной практике пока нет выполнений, с которыми можно связать результат.');
  const completions = [...state.completions].sort((left, right) => right.completedAt.localeCompare(left.completedAt));
  await dialogShell('Уже отмечено в практике', 'Один результат учитывается один раз', `<form id="activity-link-form" data-work="${escape(award.sourceWorkId)}"><p>${escape(award.title)}</p><p class="small-copy">Выбери сохранённое выполнение того же дела. Его XP останутся, а отдельная награда дневника перестанет учитываться.</p><label class="field" for="activity-completion"><span>Выполнение</span><select id="activity-completion" name="completionKey" required><option value="">Выбери выполнение</option>${completions.map(item => `<option value="${escape(`${item.day}:${item.taskId}`)}">${escape(`${dateLabel(item.day)} · ${item.title} · ${item.xp} XP`)}</option>`).join('')}</select></label>${errorParagraph('activity-link-error')}<button class="button" type="submit">Связать без второго XP</button></form>`);
}
async function queueFormSave(form, change) {
  const previous = formSaves.get(form) || Promise.resolve();
  const pending = previous.then(change, change);
  formSaves.set(form, pending);
  try { return await pending; } finally { if (formSaves.get(form) === pending) formSaves.delete(form); }
}
function selectedPractice() { const tasks = tasksForDay(state).filter(task => task.skillId === selectedSkill); return tasks.find(task => task.id === selectedTask) || tasks.find(task => !isCompleted(state, task.id)) || tasks[0]; }
function focusPage(scroll = false) {
  const practice = focusPractice && page === 'practice' ? document.querySelector('.inspector') : null;
  const target = practice || document.querySelector('#main');
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  if (practice) practice.scrollIntoView({ block: 'start', behavior: 'instant' });
  else if (scroll) window.scrollTo(0, 0);
  focusPractice = false;
}
async function navigate(next) { if (!(await flushAnswer())) return; if (page === next) { render(); focusPage(); return; } location.hash = next; }

function renderNavigation() {
  const item = ([id, glyph, label]) => id === 'front' ? `<a class="nav-item" href="${escape(frontSchoolUrl())}" data-focus="nav-front">${icon(glyph)}<span>${label}</span></a>` : `<button type="button" class="nav-item${page === id ? ' active' : ''}" data-action="navigate" data-page="${id}" data-focus="nav-${id}" ${page === id ? 'aria-current="page"' : ''}>${icon(glyph)}<span>${label}</span></button>`;
  const primary = [['home', 'home', 'Главная'], ['profile', 'user', 'Персонаж'], ['life', 'path', 'Сферы'], ['journal', 'journal', 'Журнал']];
  const secondary = [['plan', 'check', 'План недели'], ['trackers', 'check', 'Трекеры'], ['review', 'journal', 'Обзоры'], ['analytics', 'path', 'Аналитика'], ['practice', 'tool', 'Практики'], ['path', 'path', 'Развитие'], ['checks', 'check', 'Проверки'], ['front', 'tool', 'Фронт']];
  return primary.map(item).join('') + `<details class="nav-more"><summary>Ещё</summary><div class="nav-more-items">${secondary.map(item).join('')}</div></details>`;
}

function render() {
  const focusedKey = document.activeElement?.dataset?.focus;
  const enteringActivity = page === 'journal' && (!activityJournalVisible || activityJournalDay !== ui.journalDay);
  activityJournalVisible = page === 'journal';
  if (activityJournalVisible) activityJournalDay = ui.journalDay;
  characterStage.park();
  displayedDay = dayKey();
  document.documentElement.dataset.gameMode = quietMode(state) ? 'quiet' : 'full';
  document.documentElement.dataset.page = page;
  try { ui.previousBackupAvailable = storage.getItem(BACKUP_KEY) !== null; } catch { ui.previousBackupAvailable = false; }
  const headings = { plan: 'План недели', trackers: 'Привычки', review: 'Обзоры', analytics: 'Наблюдения по твоим дням', home: 'Сегодня', life: 'Сферы жизни', practice: 'Практики', learning: 'Кампания', profile: 'Твой персонаж', path: 'Развитие', checks: 'Проверки и работы', journal: 'Журнал практики' };
  app.innerHTML = `<aside class="sidebar" aria-label="Основная навигация"><a href="#home" class="brand">Личное<br> дело <small>Твой журнал практики</small></a><nav class="navigation" aria-label="Разделы приложения">${renderNavigation()}</nav></aside>
    <main class="workspace" id="main" tabindex="-1"><header class="topbar"><div><span class="demo-label">${page === 'home' ? 'Одна цель · одно действие' : page === 'learning' ? 'Учебное дело · BAT' : state.profile ? 'Личное досье' : 'Выбери свою начальную точку'}</span><h1>${headings[page]}</h1></div></header>
      ${!persistent ? `<div class="storage-warning" role="alert">${escape(storageError || 'Хранилище недоступно. Изменения пока остаются в этой вкладке.')}</div>` : ''}
      ${page === 'plan' ? renderDailyPlan(state, ui) : page === 'trackers' ? renderDailyTrackers(state, ui) : page === 'review' ? renderDailyReview(state, ui) : page === 'analytics' ? renderDailyAnalytics(state, ui) : page === 'learning' ? renderLearningView() : page === 'home' ? renderHome() : page === 'life' ? renderLifeHome(state, ui) : page === 'practice' ? renderPracticeHome() : page === 'profile' ? renderAssessmentProfile() : page === 'path' ? renderDevelopmentView(state, ui, icon, selectedSkill) : page === 'checks' ? renderChecksView(state) : renderJournalView(state, ui, renderReflection) + activityUI.render(ui.journalDay)}</main>`;
  characterStage.sync(app, { selectedSkill });
  if (page === 'journal') {
    void activityUI.load(ui.journalDay, { force: enteringActivity });
    const heatmap = document.querySelector('.heatmap'), selectedDay = heatmap?.querySelector('.heat-cell.selected');
    if (selectedDay && heatmap.scrollWidth > heatmap.clientWidth) heatmap.scrollLeft = selectedDay.offsetLeft - (heatmap.clientWidth - selectedDay.offsetWidth) / 2;
  }
  if (focusedKey && !dialog.open) document.querySelector(`[data-focus="${CSS.escape(focusedKey)}"]`)?.focus({ preventScroll: true });
}

function renderHome() {
  return !state.projects.length && state.discoveryProfile?.status !== 'skipped' ? renderDiscovery(state) : renderDailyHome(state, ui);
}
function renderPracticeHome() {
  const skill = SKILLS.find(item => item.id === selectedSkill) || SKILLS[0], task = selectedPractice(), tasks = tasksForDay(state).filter(item => item.purpose !== 'habit');
  const today = periodStats(state, { startDay: dayKey(), endDay: dayKey() }), chapters = activeChapters(state);
  const done = task && isCompleted(state, task.id);
  return `<div class="practice-screen"><div class="practice-skill-switch" aria-label="Область практики">${SKILLS.map(item => `<button type="button" data-action="select-skill" data-skill="${item.id}" data-focus="skill-${item.id}" aria-pressed="${item.id === selectedSkill}">${escape(item.name)}</button>`).join('')}</div><div class="main-grid"><aside class="inspector" aria-label="Выбранная практика"><p class="eyebrow">${escape(skill.name)}</p><h2>${escape(task?.title || 'Добавь своё задание')}</h2><p class="inspector-meta">${task ? `По плану ${task.minutes} мин${done ? ' · сегодня выполнено' : ''}` : 'Небольшое действие, которое можно повторять'}</p><div class="action-stack"><button class="button" type="button" data-action="${task && !done ? 'toggle-task' : 'add-task'}"${task && !done ? ` data-task="${escape(task.id)}" data-day="${displayedDay}" data-intent="complete"` : ''} data-focus="practice-result">${done ? 'Добавить другое задание' : task ? 'Записать выполнение' : 'Добавить задание'}</button>${task && !done ? '<button class="text-button" type="button" data-action="practice">Открыть таймер</button>' : ''}</div></aside><div class="main-column"><section aria-labelledby="today-heading"><div class="tasks-heading"><div><h2 class="paper-label" id="today-heading">Задания на сегодня</h2><small>${tasks.filter(item => isCompleted(state, item.id)).length} из ${tasks.length} выполнено</small></div><button class="text-button" type="button" data-action="add-task">${icon('plus')}Добавить задание</button></div><div class="quest-list">${tasks.length ? tasks.map(renderQuest).join('') : '<p class="empty-note">Заданий пока нет. Добавь своё или начни главу в разделе «Развитие».</p>'}</div></section></div></div>
  <details class="ui-disclosure"><summary>Главы и ближайшие этапы${chapters.length ? ` · ${chapters.length}` : ''}</summary>${chapters.length ? chapters.map(chapter => { const progress = chapterProgress(state, chapter), next = progress.steps.find(step => step.status === 'available'); return `<article class="home-route panel"><p class="eyebrow">${escape(routeName(chapter.routeId))} · ${progress.completedCount} из 4 этапов</p><h3>${escape(next?.label || 'Следующий шаг')}</h3><p>${escape(next?.description || chapter.goal)}</p><div class="inline-actions"><button class="button" type="button" data-action="next-chapter-step" data-chapter="${escape(chapter.id)}">Открыть следующий этап</button><button class="button secondary" type="button" data-action="go-route" data-route="${chapter.routeId}">План главы</button><button class="text-button" type="button" data-action="chapter-note" data-chapter="${escape(chapter.id)}">Записать наблюдение</button></div></article>`; }).join('') : '<p>В главе можно сравнить первую работу с новой после трёх практик.</p><button class="text-button" type="button" data-action="navigate" data-page="path">Выбрать главу в «Развитии»</button>'}</details>
  <details class="ui-disclosure"><summary>Все цели и шаги</summary>${renderProjects(state)}</details>
  <details class="ui-disclosure"><summary>Итоги дня · ${today.count} выполнено</summary><p>${today.count} заданий · ${today.stageCount} новых этапов${quietMode(state) ? '' : ` · ${today.xp} XP`}</p><p class="small-copy">${today.knownDuration ? `${today.minutes} мин · время известно для ${today.knownDuration} из ${today.totalSessions} записей` : 'Время пока не записано.'}</p><button class="text-button" type="button" data-action="navigate" data-page="journal">Открыть записи в журнале</button></details>
  <details class="ui-disclosure"><summary>Учебные отметки «Фронта»</summary>${renderEngineeringCheckpoints()}</details><div class="help-home">${renderHelpButton()}</div></div>`;
}

function renderQuest(task) {
  const done = isCompleted(state, task.id), skill = SKILLS.find(item => item.id === task.skillId);
  return `<div class="quest-row${done ? ' completed' : ''}${task.id === selectedPractice()?.id ? ' selected' : ''}"><button type="button" class="complete-button" data-action="toggle-task" data-task="${escape(task.id)}" data-day="${displayedDay}" data-intent="${done ? 'undo' : 'complete'}" data-focus="complete-${escape(task.id)}" aria-label="${done ? 'Отменить выполнение' : 'Выполнить'}: ${escape(task.title)}" aria-pressed="${done}"><span class="checkbox-square">${done ? icon('tick') : ''}</span></button><button type="button" class="quest-select" data-action="select-task" data-task="${escape(task.id)}"><span class="quest-title">${escape(task.title)}</span><span class="quest-meta">${escape(task.routeId ? routeName(task.routeId) : skill?.name || 'Повседневное действие')} · план ${task.minutes} мин${done ? ' · опыт начислен' : ''}</span></button><span class="quest-reward"><span class="xp-badge">${done ? '✓' : '+'}${task.xp} XP</span>${voiceButton(task, done)}</span>${task.custom ? `<button class="delete-task" type="button" data-action="remove-task" data-task="${escape(task.id)}" aria-label="Убрать задание: ${escape(task.title)}">${icon('cross')}</button>` : ''}</div>`;
}

async function saveProjectDraft(form = dialog.querySelector('#project-result-form')) {
  if (!form || !dialog.open || form.dataset.skipDraft) return true;
  dirtyForms.add(form);
  return queueFormSave(form, async () => {
    if (!dialog.open || form.dataset.skipDraft) { dirtyForms.delete(form); return true; }
    const data = new FormData(form);
    const previous = state.projectStepDrafts?.[data.get('taskId')];
    const values = { note: data.get('note') || '', url: data.get('url') || '', actualMinutes: data.get('actualMinutes') || '', closeMilestone: form.elements.closeMilestone ? data.has('closeMilestone') : previous?.closeMilestone || false };
    for (const key of ['attemptId', 'outcome', 'help', 'executionMode', 'difficulty', 'obstacle', 'nextStep', 'ifThen']) if (data.has(key)) values[key] = data.get(key);
    const meaningful = values.note || values.url || values.actualMinutes || values.closeMilestone || values.outcome || values.obstacle || values.nextStep || values.ifThen || values.help && values.help !== 'unknown' || values.executionMode && values.executionMode !== 'unknown' || values.difficulty && values.difficulty !== 'unknown';
    const unchanged = previous ? Object.entries(values).every(([key, value]) => previous[key] === value) : !meaningful;
    const status = form.querySelector('[data-project-draft-status]');
    const showError = message => {
      form.dataset.unsavedDraft = 'true';
      if (status) { status.textContent = message; status.classList.add('field-error'); }
      if (!form.querySelector('[data-discard-unsaved]')) {
        const discard = document.createElement('button');
        discard.type = 'button'; discard.className = 'text-button';
        discard.dataset.action = 'close-unsaved-project-draft'; discard.dataset.discardUnsaved = 'true';
        discard.textContent = 'Закрыть без сохранения введённого';
        form.append(discard);
      }
      return false;
    };
    if (isCompleted(state, data.get('taskId'))) return showError('Этот шаг завершён в другой вкладке. Скопируй введённый текст перед закрытием окна.');
    if (unchanged && !form.dataset.unsavedDraft) { dirtyForms.delete(form); return true; }
    if ((state.revision || 0) !== dialogRevision) return showError('Данные изменились в другой вкладке. Скопируй введённый текст перед повторным открытием шага.');
    const result = await dispatch({ type: 'save-project-step-draft', taskId: data.get('taskId'), ...values }, { redraw: false, quiet: true });
    if (result.ok) dialogRevision = result.state.revision || 0;
    if (!result.ok || !persistent || !safeToSave) return showError(result.message && !result.ok ? result.message : storageError || 'Черновик пока остаётся в этом окне. Повтори сохранение перед закрытием.');
    delete form.dataset.unsavedDraft;
    form.querySelector('[data-discard-unsaved]')?.remove();
    if (status) { status.textContent = state.projectStepDrafts?.[data.get('taskId')] ? 'Черновик сохранён' : 'Пустой черновик удалён'; status.classList.remove('field-error'); }
    const latest = new FormData(form);
    if (Object.keys(values).filter(key => key !== 'closeMilestone').every(key => (latest.get(key) || '') === values[key]) && (form.elements.closeMilestone ? latest.has('closeMilestone') : previous?.closeMilestone || false) === values.closeMilestone) dirtyForms.delete(form);
    return true;
  });
}

async function closeDialog() {
  if (!(await saveProjectDraft()) || !(await saveDiscoveryDraft())) return false;
  cancelVoice(); clearInterval(timerInterval); timerRunning = false;
  for (const form of dialog.querySelectorAll?.('form') || []) dirtyForms.delete(form);
  if (dialog.open) dialog.close();
  return true;
}
async function dialogShell(heading, subtitle, body) {
  if (!dialog.open) { dialogOpener = document.activeElement; dialogFocusKey = dialogOpener?.dataset?.focus || null; }
  if (!(await closeDialog())) return false;
  dialogRevision = state.revision || 0;
  dialog.innerHTML = `<header class="dialog-head"><div><h2 id="dialog-title">${escape(heading)}</h2>${subtitle ? `<small>${escape(subtitle)}</small>` : ''}</div><button type="button" class="dialog-close" data-action="close-dialog" aria-label="Закрыть окно">${icon('cross')}</button></header><div class="dialog-body">${body}</div>`; dialog.showModal();
  return true;
}
function errorParagraph(id) { return `<p class="field-error" id="${id}" role="status"></p>`; }

async function openAddTask(skillId = selectedSkill) {
  const chapters = activeChapters(state);
  if (!await dialogShell('Своё задание', 'Небольшой шаг, который можно повторять', `<form id="task-form"><label class="field" for="task-title"><span>Что сделаешь?</span><input id="task-title" name="title" required minlength="3" maxlength="90" placeholder="Например, собрать один компонент" autocomplete="off"></label><label class="field" for="task-skill"><span>Какую область практикуешь?</span><select id="task-skill" name="skillId">${options(SKILLS.map(skill => [skill.id, skill.name]), skillId)}</select></label><div class="field-grid"><label class="field" for="task-minutes"><span>План, минут</span><input id="task-minutes" type="number" name="minutes" min="5" max="180" step="1" value="25" required></label></div><details class="form-details"><summary>Глава, маршрут и награда</summary><label class="field" for="task-chapter"><span>Связать с открытой главой</span><select id="task-chapter" name="chapterId">${options([['', 'Личная практика без главы'], ...chapters.map(chapter => [chapter.id, `${routeName(chapter.routeId)} · ${chapter.goal}`])], '')}</select></label><label class="field" for="task-route"><span>Маршрут, если подходит</span><select id="task-route" name="routeId">${routeOptions(null)}</select></label><label class="field" for="task-xp" data-game-counter><span>Награда</span><select id="task-xp" name="xp"><option value="10">10 XP · небольшой шаг</option><option value="15" selected>15 XP · обычная практика</option><option value="20">20 XP · сложная задача</option></select></label></details><p class="form-help">Без главы задание повторяется ежедневно. Связанное с главой появится после исходной пробы. При закрытии незавершённые задания скроются, выполненные сегодня останутся до конца дня.</p>${errorParagraph('task-error')}<button class="button" type="submit">Добавить задание</button></form>`)) return;
  dialog.querySelector('#task-title').focus();
}

async function openCompletion(task, { minutes = null, source = 'manual', voice = false, simple = false } = {}) {
  if (!task || isCompleted(state, task.id)) return;
  if (task.projectId) { if (!await dialogShell('Результат шага', 'Сохрани, что получилось', projectResultForm(state, task.id, { simple, attemptId: state.projectStepDrafts?.[task.id]?.attemptId || newId('attempt') }))) return; if (minutes !== null && !state.projectStepDrafts?.[task.id]) dialog.querySelector('[name="actualMinutes"]').value = minutes; attachVoice(dialog.querySelector('#project-result-form'), { start: voice }); return; }
  const previous = state.journal.find(entry => entry.completionKey === `${dayKey()}:${task.id}`);
  if (source !== 'timer' && previous) { minutes = previous.actualMinutes; source = previous.durationSource || 'manual'; }
  if (!await dialogShell('Записать выполненное', task.title, `<form id="completion-form" data-task="${escape(task.id)}" data-day="${dayKey()}" data-duration-source="${source}" data-timer-minutes="${minutes ?? ''}"><p>${quietMode(state) ? 'Выполненное действие сохранится в журнале.' : `За выполненное действие: +${task.xp} XP.`} Фактическое время можно оставить неизвестным.</p><label class="field" for="completion-minutes"><span>Фактическое время, минут · необязательно</span><input id="completion-minutes" name="actualMinutes" type="number" min="0" max="1440" step="1" value="${minutes ?? ''}" placeholder="Не записано"></label><p class="form-help">${source === 'timer' ? 'Таймер предложил прошедшее активное время. Уточни, если практика заняла иначе.' : `План ${task.minutes} мин не подставляется в фактическое время.`}</p><label class="field" for="completion-note"><span>Что получилось? · необязательно</span><textarea id="completion-note" name="note" maxlength="3000" rows="3" placeholder="Результат сохранится в журнале">${escape(previous?.note)}</textarea></label><label class="field" for="completion-next"><span>Следующий маленький шаг · необязательно</span><input id="completion-next" name="nextStep" maxlength="500" value="${escape(previous?.nextStep)}"></label>${errorParagraph('completion-error')}<button class="button" type="submit">Записать выполнение</button></form>`)) return;
  if (state.character?.trainingTasks?.[task.id]) {
    const note = dialog.querySelector('#completion-note'); note.required = true; note.minLength = 3;
    dialog.querySelector('label[for="completion-note"] span').textContent = 'Что получилось? · обязательно';
  }
  attachVoice(dialog.querySelector('#completion-form'), { start: voice });
}

async function openCompletedResult(task, voice = false) {
  const completed = state.completions.find(entry => entry.taskId === task.id && entry.day === dayKey());
  if (!completed) return notify('Открой результат этого задания через журнал.', true);
  const previous = state.journal.find(entry => entry.completionKey === `${completed.day}:${task.id}`);
  const body = projectResultForm(state, task.id).replace('id="project-result-form"', 'id="voice-edit-result-form"').replace(/Сохранить результат[^<]*/, 'Сохранить уточнение');
  if (!await dialogShell('Дополнить результат', 'Текст и время выполненного действия', body)) return;
  const form = dialog.querySelector('#voice-edit-result-form');
  form.dataset.day = completed.day; form.dataset.entry = previous?.id || newId('journal');
  form.elements.note.value = previous?.note || ''; form.elements.url.value = previous?.url || ''; form.elements.actualMinutes.value = completed.actualMinutes ?? '';
  attachVoice(form, { start: voice });
}

function paintTimer() {
  if (timerRunning) timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
  const element = dialog.querySelector('#timer-value'); if (!element) return;
  element.textContent = `${String(Math.floor(timerRemaining / 60)).padStart(2, '0')}:${String(timerRemaining % 60).padStart(2, '0')}`;
  if (timerRemaining === 0 && timerRunning) { timerElapsedSeconds += timerSegmentSeconds(timerSegmentStarted, timerDeadline); timerRunning = false; clearInterval(timerInterval); dialog.querySelector('#timer-caption').textContent = 'Время сессии вышло. Запиши выполненную работу.'; dialog.querySelector('[data-action="pause-timer"]').disabled = true; }
}
async function openPractice() {
  const task = selectedPractice(); if (!task) return await openAddTask(); if (isCompleted(state, task.id)) return notify('Это задание на сегодня уже выполнено.');
  if (!await dialogShell(task.title, `${SKILLS.find(skill => skill.id === task.skillId).name}${quietMode(state) ? '' : ` · +${task.xp} XP за действие`}`, `<p>Выбери один результат для этой сессии. В конце можно сохранить время и наблюдение.</p><div class="timer" id="timer-value" aria-label="Оставшееся время">${String(task.minutes).padStart(2, '0')}:00</div><div class="timer-caption" id="timer-caption">Таймер практики. Выполнение отмечаешь ты.</div><div class="timer-buttons"><button class="button secondary" type="button" data-action="pause-timer">${icon('pause')}Пауза</button><button class="button" type="button" data-action="finish-practice">Завершить сессию</button></div><p class="form-help">Закрытие таймера не начисляет XP. Сессия не продолжается после перезагрузки.</p>`)) return;
  practiceTask = task.id; practiceDay = dayKey(); timerRemaining = task.minutes * 60; timerElapsedSeconds = 0; timerSegmentStarted = Date.now(); timerDeadline = Date.now() + timerRemaining * 1000; timerRunning = true; timerInterval = setInterval(paintTimer, 250); paintTimer();
}
async function openStartChapter(routeId) {
  const route = ROUTES.find(item => item.id === routeId);
  if (!await dialogShell(`Новая глава · ${route.name}`, 'Рекомендуемый ритм — 14 дней, без жёсткого срока', `<form id="chapter-form" data-route="${route.id}"><p>${escape(route.outcome)}</p><label class="field" for="chapter-goal"><span>Какой результат хочешь получить?</span><textarea id="chapter-goal" name="goal" minlength="3" maxlength="160" required rows="3">${escape(state.profile?.goal || state.goal)}</textarea></label><p class="form-help">Исходная проба → три квеста → новая работа → разбор. Одновременно открываются до двух глав.</p>${errorParagraph('chapter-error')}<button class="button" type="submit">Начать главу</button></form>`)) return;
}
async function openAttempt(chapterId, stage) {
  const chapter = state.chapters.find(item => item.id === chapterId); if (!chapter) return;
  const route = ROUTES.find(item => item.id === chapter.routeId), progress = chapterProgress(state, chapter), baseline = progress.baseline;
  if (stage === 'baseline' && baseline) return await viewAttempt(baseline.id);
  if (stage === 'repeat' && progress.nextStep !== 'repeat') return notify('Сначала запиши исходную работу и выполни три связанных практики.', true);
  if (!await dialogShell(`${stage === 'baseline' ? 'Исходная проба' : 'Новая работа'} · ${route.name}`, 'Запись результата по собственной оценке', `<form id="attempt-form" data-chapter="${escape(chapter.id)}" data-stage="${stage}"><p>${escape(route.challenge)}</p>${stage === 'repeat' ? `<div class="evidence-summary"><strong>Исходная задача</strong><p>${escape(baseline.variant)}</p><p>${escape(difficultyNames[baseline.difficulty])} · ${escape(helpNames[baseline.help])}</p></div><p class="form-help">Выбери другую сопоставимую задачу. Для других условий нужна новая глава.</p>` : ''}<label class="field" for="attempt-variant"><span>Конкретная задача этой работы</span><textarea id="attempt-variant" name="variant" minlength="10" maxlength="1000" required rows="3" placeholder="Что именно создашь, исследуешь, объяснишь или организуешь?"></textarea></label><div class="field-grid"><label class="field" for="attempt-difficulty"><span>Сложность задачи</span><select id="attempt-difficulty" name="difficulty" ${stage === 'repeat' ? 'disabled' : ''}>${options(Object.entries(difficultyNames), baseline?.difficulty || 'standard')}</select></label><label class="field" for="attempt-help"><span>Помощь и инструменты</span><select id="attempt-help" name="help" ${stage === 'repeat' ? 'disabled' : ''}>${options(Object.entries(helpNames).filter(([id]) => id !== 'unknown'), baseline?.help || 'none')}</select></label></div><fieldset><legend>Критерии результата</legend><div class="node-criteria">${route.criteria.map((criterion, index) => `<label class="node-criterion" for="attempt-criterion-${index}"><span>${escape(criterion)}</span><select id="attempt-criterion-${index}" name="criterion-${index}">${options(Object.entries(criterionNames), 'unknown')}</select></label>`).join('')}</div></fieldset><label class="field" for="attempt-note"><span>Что получилось и на чём основана оценка?</span><textarea id="attempt-note" name="note" minlength="20" maxlength="3000" required rows="4"></textarea></label><label class="field" for="attempt-url"><span>Ссылка на результат · необязательно</span><input id="attempt-url" name="url" type="url" maxlength="2000" placeholder="https://…"></label>${errorParagraph('attempt-error')}<button class="button" type="submit">Сохранить работу</button></form>`)) return;
}
async function viewAttempt(attemptId) {
  const attempt = state.attempts.find(item => item.id === attemptId); if (!attempt) return;
  if (!await dialogShell(`${routeName(attempt.routeId)} · ${attempt.stage === 'baseline' ? 'исходная проба' : 'новая работа'}`, `${dateLabel(attempt.recordedAt, true)} · самоотчёт`, `<p><strong>Задача</strong></p><div class="result-note">${escape(attempt.variant)}</div><p class="result-label">${escape(difficultyNames[attempt.difficulty])} · ${escape(helpNames[attempt.help])}</p><div class="rubric-table">${attempt.criteriaLabels.map((label, index) => `<div class="rubric-row"><span>${escape(label)}</span><strong>${escape(criterionNames[attempt.criteria[index]])}</strong></div>`).join('')}</div><div class="result-note">${escape(attempt.note)}</div>${attempt.url ? `<p class="section-top">${safeLink(attempt.url)}</p>` : ''}<p class="form-help">Запись фиксирует твою оценку по этим критериям и условиям.</p>`)) return;
}
async function openReview(chapterId) {
  const chapter = state.chapters.find(item => item.id === chapterId), progress = chapterProgress(state, chapter);
  if (chapter.review) return await viewReview(chapterId); if (progress.nextStep !== 'review') return notify('Сначала запиши новую сопоставимую работу по всем критериям.', true);
  const rewarded = state.chapters.some(item => item.routeId === chapter.routeId && item.review);
  if (!await dialogShell(`Разбор · ${routeName(chapter.routeId)}`, quietMode(state) ? 'Новая страница твоего досье' : rewarded ? 'Новая страница досье, без повторного очка' : 'Первый проход · +1 очко развития', `<form id="review-form" data-chapter="${escape(chapter.id)}"><div class="rubric-table">${progress.baseline.criteriaLabels.map((label, index) => `<div class="rubric-row"><span>${escape(label)}</span><strong>${escape(criterionNames[progress.baseline.criteria[index]])} → ${escape(criterionNames[progress.repeat.criteria[index]])}</strong></div>`).join('')}</div><label class="field" for="review-note"><span>Что изменилось? Что помогло, что пока неизвестно?</span><textarea id="review-note" name="note" required minlength="20" maxlength="3000" rows="5"></textarea></label><label class="field" for="review-next"><span>Следующий маленький шаг</span><input id="review-next" name="nextStep" required minlength="3" maxlength="500"></label><p class="form-help">Три практики и обе работы сохранятся в главе. Изменения критериев не доказывают общий рост способности.</p>${errorParagraph('review-error')}<button class="button" type="submit">Завершить главу</button></form>`)) return;
}
async function viewReview(chapterId) { const chapter = state.chapters.find(item => item.id === chapterId); if (!chapter?.review) return; if (!await dialogShell(`Разбор · ${routeName(chapter.routeId)}`, `Глава завершена ${dateLabel(chapter.review.completedAt)}`, `<p>${escape(chapter.goal)}</p><div class="result-note">${escape(chapter.review.note)}</div><p class="result-label">Следующий шаг</p><div class="result-note">${escape(chapter.review.nextStep)}</div><p class="form-help">Снимки трёх практик и обе работы сохранены в главе.</p>`)) return; }

async function openJournal(entryId = null, targetDay = dayKey(), context = {}) {
  const entry = state.journal.find(item => item.id === entryId);
  if (!await dialogShell(entry ? 'Изменить запись' : context.reviewHeading ? 'Обзор главы' : 'Новая запись', context.reviewHeading || dateLabel(entry?.day || targetDay), `<form id="journal-form" data-entry="${escape(entry?.id || newId('journal'))}" data-completion="${escape(entry?.completionKey || '')}" data-review-heading="${escape(context.reviewHeading || '')}"><label class="field" for="journal-note"><span>Что сделал или заметил?</span><textarea id="journal-note" name="note" required minlength="3" maxlength="${3000 - (context.reviewHeading ? context.reviewHeading.length + 1 : 0)}" rows="4" placeholder="${context.reviewHeading ? 'Что получилось? Что пока не получается? Какой следующий шаг?' : ''}">${escape(entry?.note)}</textarea></label><label class="field" for="journal-day"><span>День записи</span><input id="journal-day" name="day" type="date" max="${dayKey()}" value="${entry?.day || targetDay}" required ${entry?.completionKey ? 'readonly' : ''}></label>${entry?.completionKey ? '<p class="form-help">Запись связана с заданием. Время обновится и в его снимке.</p>' : ''}<details class="form-details"><summary>Ссылка, время и другие подробности</summary>${projectAttemptFields(entry)}<label class="field" for="journal-route-field"><span>Маршрут</span><select id="journal-route-field" name="routeId" ${entry?.completionKey ? 'disabled' : ''}>${routeOptions(entry?.routeId || context.routeId || ui.journalRoute)}</select></label><label class="field" for="journal-minutes"><span>Фактическое время, минут · необязательно</span><input id="journal-minutes" name="actualMinutes" type="number" min="0" max="1440" step="1" value="${entry?.actualMinutes ?? ''}" placeholder="Не записано"></label><div class="field-grid"><label class="field" for="journal-help"><span>Помощь</span><select id="journal-help" name="help">${options(Object.entries(helpNames), entry?.help || 'unknown')}</select></label><label class="field" for="journal-difficulty"><span>Как ощущалось?</span><select id="journal-difficulty" name="difficulty">${options([['unknown', 'Не указано'], ['easy', 'Легко'], ['normal', 'Умеренно трудно'], ['hard', 'Слишком трудно']], entry?.difficulty || 'unknown')}</select></label></div><label class="field" for="journal-obstacle"><span>Что мешало или помогло? · необязательно</span><input id="journal-obstacle" name="obstacle" maxlength="500" value="${escape(entry?.obstacle)}"></label><label class="field" for="journal-next"><span>Следующий маленький шаг</span><input id="journal-next" name="nextStep" maxlength="500" value="${escape(entry?.nextStep)}"></label><label class="field" for="journal-ifthen"><span>Если — то · необязательный план</span><input id="journal-ifthen" name="ifThen" maxlength="500" value="${escape(entry?.ifThen)}" placeholder="Если открою проект, то начну с одного шага"></label><label class="field" for="journal-url"><span>Ссылка на результат · необязательно</span><input id="journal-url" type="url" name="url" maxlength="2000" value="${escape(entry?.url)}" placeholder="https://…"></label></details>${errorParagraph('journal-error')}<button class="button" type="submit">Сохранить запись</button></form>`)) return;
}
async function openImport() {
  pendingImport = null;
  if (!await dialogShell('Загрузить резервную копию', 'Проверка файла и предварительный просмотр', `<form id="import-form"><p>JSON заменит текущее дело только после отдельного подтверждения. Перед заменой сохранится предыдущая копия в этом браузере.</p><label class="field file-field" for="backup-file"><span>Файл JSON</span><input id="backup-file" type="file" name="file" accept=".json,application/json" required></label>${errorParagraph('import-error')}<button class="button" type="submit">Проверить и посмотреть</button></form>`)) return;
}
function downloadJSON(text, filename) {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' }), url = URL.createObjectURL(blob), anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function exportCurrent() {
  const flushed = await flushAnswer();
  await syncStoredState({ redraw: false });
  if (!persistenceReady) {
    const raw = progressSnapshot ?? legacyRaw;
    if (raw === null) return notify('Нет доступной сохранённой копии. Введённый текст остаётся в форме.', true);
    downloadJSON(raw, `lichnoe-delo-last-known-${dayKey()}.json`);
    notify('Основное хранилище недоступно. Скачана последняя доступная копия; введённый текст остаётся в форме.', true);
    return;
  }
  downloadJSON(exportBackup(state), `lichnoe-delo-${dayKey()}.json`);
  notify(flushed ? 'Резервная копия подготовлена. Она содержит твои ответы и записи.' : 'Копия сохранённого прогресса скачана. Несохранённый текст остался в форме.');
}
function exportPrevious() {
  let raw;
  try { raw = storage.getItem(BACKUP_KEY); } catch { return notify('Не удалось прочитать предыдущую копию.', true); }
  if (raw === null) return notify('Предыдущая копия пока не сохранена.', true);
  downloadJSON(raw, `lichnoe-delo-previous-${dayKey()}.json`); notify('Предыдущая копия подготовлена. Активное дело не изменено.');
}

function questionIds(mode = state.questionnaire.mode) { return mode === 'full' ? QUESTIONS.map(question => question.id) : STARTER_IDS; }
function answerAction(form, nextQuestionId = form.dataset.question) { const data = new FormData(form); return { type: 'save-answer', questionId: form.dataset.question, mode: form.dataset.mode, nextQuestionId, answer: { status: data.get('status'), text: data.get('text') || '', tags: data.getAll('tags'), minimumMinutes: numberOrNull(data.get('minimumMinutes')), comfortableMinutes: numberOrNull(data.get('comfortableMinutes')) } }; }
async function saveAnswerForm(form, nextQuestionId, { quiet = true } = {}) {
  if (!form) return true;
  dirtyForms.add(form);
  return queueFormSave(form, async () => {
    clearTimeout(answerTimeout); answerTimeout = null; const action = answerAction(form, nextQuestionId), question = QUESTIONS.find(item => item.id === action.questionId);
    if (action.answer.status === 'answered' && !action.answer.text.trim() && !(question.type === 'minutes' && (action.answer.minimumMinutes !== null || action.answer.comfortableMinutes !== null))) { if (!quiet) form.querySelector('#answer-error').textContent = 'Запиши ответ или выбери «пропускаю», «не знаю» или другой статус.'; return false; }
    const previous = state.questionnaire.answers[action.questionId];
    if (previous && previous.status === action.answer.status && previous.text === action.answer.text.trim() && JSON.stringify(previous.tags) === JSON.stringify(action.answer.tags) && previous.minimumMinutes === action.answer.minimumMinutes && previous.comfortableMinutes === action.answer.comfortableMinutes && state.questionnaire.mode === action.mode && state.questionnaire.lastQuestion === action.nextQuestionId) {
      formRevisions.set(form, state.revision || 0); dirtyForms.delete(form);
      const error = form.querySelector('#answer-error'); if (error) error.textContent = '';
      return true;
    }
    const result = await dispatch(action, { redraw: false, quiet: true, expectedRevision: formRevisions.get(form) ?? (state.revision || 0) });
    const failure = form.querySelector('#answer-error'); if (failure) failure.textContent = result.ok ? (!persistent ? storageError : '') : result.message;
    if (result.stale && failure) {
      const retry = document.createElement('button'); retry.type = 'button'; retry.className = 'text-button';
      retry.dataset.action = 'retry-question-answer'; retry.textContent = 'Сохранить мой ответ повторно'; failure.append(retry);
    }
    if (result.ok) { formRevisions.set(form, result.state.revision || 0); if (JSON.stringify(answerAction(form, nextQuestionId).answer) === JSON.stringify(action.answer)) dirtyForms.delete(form); }
    return result.ok;
  });
}
async function saveAssessmentAnswer(form, value) {
  dirtyForms.add(form);
  return queueFormSave(form, async () => {
    const runId = form.elements.runId.value, itemId = form.elements.itemId.value, run = assessmentRun(state, runId);
    if (!run || run.completedAt !== null) return false;
    const failure = form.querySelector('.field-error'), status = form.querySelector('#assessment-save-status');
    if (Object.hasOwn(run.answers, itemId) && run.answers[itemId] === value) { dirtyForms.delete(form); return true; }
    const result = await dispatch({ type: 'assessment-answer', runId, itemId, value }, { redraw: false, quiet: true, expectedRevision: formRevisions.get(form) ?? (state.revision || 0) });
    if (failure) failure.textContent = result.ok ? '' : result.message;
    if (status) status.textContent = result.ok ? persistent && safeToSave ? 'Ответ сохранён в этом браузере.' : 'Ответ пока только в этой вкладке. Хранилище недоступно.' : 'Ответ не сохранён. Повтори действие или скачай резервную копию.';
    if (result.ok) { formRevisions.set(form, result.state.revision || 0); const selected = form.querySelector('input[name="value"]:checked'); if ((selected ? Number(selected.value) : null) === value) dirtyForms.delete(form); }
    return result.ok;
  });
}
async function flushAssessmentAnswer() {
  const form = document.querySelector('#assessment-answer-form'), selected = form?.querySelector('input[name="value"]:checked');
  return !selected || await saveAssessmentAnswer(form, Number(selected.value));
}
function focusAssessmentQuestion() {
  const heading = document.querySelector('#assessment-question-title');
  heading?.focus({ preventScroll: true }); heading?.scrollIntoView({ block: 'start', behavior: 'instant' });
}
async function openAssessmentRun(runId) {
  const run = assessmentRun(state, runId); if (!run) return;
  ui.assessmentRunId = run.id; ui.assessmentInstrumentId = run.instrumentId;
  ui.profileTab = run.completedAt === null ? 'assessment-run' : 'assessment-results';
  await navigate('profile'); if (page === 'profile' && run.completedAt === null) focusAssessmentQuestion();
}
function renderAssessmentProfile() {
  if (ui.profileTab === 'assessments') { const computed = renderComputedProfile(state, ui); return characterTabs('assessments') + renderAssessmentHub(state, ui) + (computed ? `<details class="ui-disclosure"><summary>Профиль по завершённым опросникам</summary>${computed}</details>` : '') + renderExternalResults(state); }
  if (ui.profileTab === 'assessment-run') return characterTabs('assessments') + renderAssessmentRun(state, ui);
  if (ui.profileTab === 'assessment-results') return characterTabs('assessments') + renderAssessmentResults(state, ui);
  if (ui.profileTab === 'portrait') return characterTabs('portrait') + renderDiscovery(state) + `<details class="ui-disclosure"><summary>Интересы и дополнительные основания</summary>${renderLifePortrait(state, ui)}</details>`;
  if (ui.profileTab === 'sheet') return characterTabs('sheet') + renderCharacterSheet(state, ui);
  return characterTabs('dossier') + renderProfileView(state, ui, icon, selectedSkill) + renderConversationProfile(state) + profileNotesView(state);
}
async function flushAnswer() { clearTimeout(discoverySaveTimeout); if (!(await saveProjectDraft()) || !(await saveDiscoveryDraft()) || !(await flushAssessmentAnswer())) return false; const form = document.querySelector('#question-form'); return form ? await saveAnswerForm(form, form.dataset.question) : true; }
async function showQuestion(mode, questionId) { if (!(await flushAnswer())) return; const ids = questionIds(mode); const result = await dispatch({ type: 'set-questionnaire-view', mode, questionId: ids.includes(questionId) ? questionId : ids[0] }, { redraw: false, quiet: true }); if (!result.ok) return; ui.profileTab = 'questionnaire'; if (page !== 'profile') await navigate('profile'); else render(); }
async function goToRoute(routeId) { ui.routeId = routeId; selectedSkill = ROUTES.find(route => route.id === routeId)?.skillId || selectedSkill; selectedTask = null; ui.developmentNode = null; await navigate('path'); }
async function goNextChapter(chapterId) { const chapter = state.chapters.find(item => item.id === chapterId), progress = chapterProgress(state, chapter); if (['baseline', 'repeat'].includes(progress.nextStep)) return await openAttempt(chapterId, progress.nextStep); if (progress.nextStep === 'review') return await openReview(chapterId); if (progress.nextStep === 'practice') { selectedSkill = ROUTES.find(route => route.id === chapter.routeId).skillId; selectedTask = tasksForDay(state).find(task => task.chapterId === chapterId && !isCompleted(state, task.id))?.id || null; await navigate('practice'); } else await goToRoute(chapter.routeId); }
async function currentDayIsVisible() { if (dayKey() === displayedDay) return true; if (!(await flushAnswer())) return false; render(); notify('Наступил новый день. Список обновлён — повтори действие.'); return false; }
async function openCharacterAssessment(skillId) {
  const skill = CHARACTER_SKILLS.find(item => item.id === skillId) || CHARACTER_SKILLS.find(item => !Object.hasOwn(state.character.ratings, item.id)) || CHARACTER_SKILLS[0];
  ui.characterSkill = skill.id;
  if (!await dialogShell(skill.name, `${CHARACTER_SKILLS.indexOf(skill) + 1} из 24 · твоя оценка и пример`, characterAssessmentForm(state, skill.id))) return;
}

async function openLifeSphere(sphereId) {
  const sphere = LIFE_SPHERES.find(item => item.id === sphereId); if (!sphere) return;
  const name = state.life?.areas[sphereId]?.name || sphere.name;
  if (!await dialogShell(name, 'Заметки и настройки сферы', lifeSphereForm(state, sphereId))) return;
  dialog.querySelector('[name="score"]:checked')?.focus({ preventScroll: true });
}

async function saveDiscoveryDraft(form = dialog.querySelector('#discovery-profile-form')) {
  if (!form || !dialog.open || form.dataset.skipDiscovery) return true;
  return queueFormSave(form, async () => {
    if (!form.isConnected || form.dataset.skipDiscovery) return true;
    const data = new FormData(form), field = data.get('field'), value = String(data.get('text') || '');
    if ((state.discoveryProfile?.answers[field]?.text || '') === value.trim()) { dirtyForms.delete(form); return true; }
    const result = await dispatch({ type: 'discovery-save-answer', field, text: value }, { redraw: false, quiet: true, expectedRevision: dialogRevision });
    if (!result.ok) { form.querySelector('.field-error').textContent = result.message; return false; }
    dialogRevision = result.state.revision || 0;
    if (String(new FormData(form).get('text') || '') === value) dirtyForms.delete(form);
    return true;
  });
}

async function openJourneyReview(key, entryId = null) {
  const entry = state.journal.find(item => entryId ? item.id === entryId : item.completionKey === key || item.id === key);
  const view = projectAttemptView(state, entry);
  if (!view?.projectId || view.cancelled) return notify('Эта попытка больше не найдена. Открой актуальную запись.', true);
  if (!await dialogShell('Короткий разбор', 'Что помогло и какой следующий ход', journeyReflectionForm(state, entry.completionKey || '', { entryId: entry.attempt ? entry.id : null }))) return;
}

document.addEventListener('click', async event => {
  if (event.target.closest('.skip-link')) { event.preventDefault(); document.querySelector('#main').focus(); return; }
  const button = event.target.closest('[data-action]'); if (!button || button.disabled || button.tagName === 'SELECT') return;
  if (button.dataset.action === 'activity-refresh' || button.dataset.action === 'activity-link') { activityUI.handleAction(button.dataset.action, button.dataset.work); return; }
  if (button.dataset.action === 'retry-question-answer') {
    const form = document.querySelector('#question-form'); if (!form) return;
    await syncStoredState({ redraw: false });
    if (!persistenceReady) return notify(storageError || 'Основное хранилище недоступно.', true);
    formRevisions.set(form, state.revision || 0);
    await saveAnswerForm(form, form.dataset.question, { quiet: false }); return;
  }
  if (button.dataset.action === 'close-dialog') { await closeDialog(); return; }
  if (button.dataset.action === 'close-unsaved-project-draft') {
    const form = dialog.querySelector('#project-result-form');
    if (form) form.dataset.skipDraft = 'true';
    await closeDialog(); return;
  }
  if (!(await flushAssessmentAnswer())) return;
  if (!(await currentDayIsVisible())) return;
  const { action, skill, task, perk, chapter, route, stage } = button.dataset;
  switch (action) {
    case 'daily-mark': {
      const current = state.tasks.find(item => item.id === task), day = button.dataset.day || dayKey();
      if (button.dataset.status === 'full' && current?.purpose !== 'habit') {
        if (day !== dayKey()) return notify('Прошлый проектный результат можно уточнить в Журнале.', true);
        await openCompletion(current, { simple: true });
        const resultForm = dialog.querySelector('#project-result-form, #completion-form');
        if (resultForm && button.dataset.mainTask) resultForm.dataset.dailyMain = button.dataset.mainTask;
        break;
      }
      const saved = await dispatch({ type: 'daily-mark', taskId: task, day, status: button.dataset.status, ...(button.dataset.mainTask ? { mainTaskId: button.dataset.mainTask } : {}) });
      if (saved.ok && button.closest('#dialog')) await closeDialog();
      break;
    }
    case 'daily-mode': {
      const current = state.tasks.find(item => item.id === button.dataset.mainTask);
      if (button.dataset.mode === 'minimum' && current && !current.minimum) {
        if (await dialogShell('Минимум на плохой день', 'Сначала выбери наблюдаемое небольшое действие', dailyMinimumForm(state, current.id))) {
          const form = dialog.querySelector('#daily-minimum-form'); form.dataset.afterMode = 'minimum'; form.dataset.modeDay = button.dataset.day || dayKey();
        }
      } else await dispatch({ type: 'daily-set-mode', day: button.dataset.day || dayKey(), mode: button.dataset.mode });
      break;
    }
    case 'daily-choose-main': await dialogShell('Одно главное дело', 'План можно уточнить под обычный день', dailyMainForm(state, button.dataset.day || dayKey())); break;
    case 'daily-set-main': await dispatch({ type: 'daily-set-plan', day: button.dataset.day || dayKey(), taskId: task }); break;
    case 'daily-add-habit': await dialogShell('Новая привычка', 'Обычный вариант и минимум на плохой день', dailyHabitForm(state)); break;
    case 'daily-edit-habit': await dialogShell('Изменить привычку', 'Прошлые дни сохранят свои критерии', dailyHabitForm(state, task)); break;
    case 'daily-archive-habit': await dispatch({ type: 'habit-archive', taskId: task }); break;
    case 'daily-pin-habit': { const pins = state.dailyLoop.pinnedHabitIds; await dispatch({ type: 'daily-set-pins', ids: pins.includes(task) ? pins.filter(id => id !== task) : [...pins, task] }); break; }
    case 'daily-edit-minimum': await dialogShell('Минимальный вариант', 'Маленькое действие с понятным результатом', dailyMinimumForm(state, task)); break;
    case 'daily-schedule': await dialogShell('Когда сделать', 'Плановое время и фактическая работа учитываются отдельно', dailyScheduleForm(state, task, button.dataset.day || '')); break;
    case 'daily-defer': await dispatch({ type: 'task-schedule', taskId: task, day: null, time: null }); break;
    case 'daily-habit-day':
    case 'daily-mark-open': await dialogShell('Отметка дня', 'Результат можно исправить без второй награды', dailyMarkForm(state, task, button.dataset.day || dayKey())); break;
    case 'daily-open-journal': ui.journalDay = button.dataset.day || dayKey(); if (dialog.open && !(await closeDialog())) break; await navigate('journal'); break;
    case 'daily-focus': await dialogShell('Фокус недели', 'Одно выбранное изменение', dailyFocusForm(state, button.dataset.week)); break;
    case 'daily-week': ui.dailyWeek = button.dataset.day; render(); focusPage(); break;
    case 'daily-month': ui.dailyMonth = button.dataset.month; render(); focusPage(); break;
    case 'daily-review-kind': ui.dailyReviewKind = button.dataset.kind; ui.dailyReviewPeriod = null; render(); focusPage(); break;
    case 'daily-review-period': ui.dailyReviewKind = button.dataset.kind; ui.dailyReviewPeriod = button.dataset.period; render(); focusPage(); break;
    case 'daily-campaign-open': await dialogShell('90 дней для одной цели', 'Кампания включается по желанию', dailyCampaignForm(state)); break;
    case 'daily-campaign-finish':
    case 'daily-campaign-stop': if ((await dispatch({ type: action === 'daily-campaign-finish' ? 'daily-finish-campaign' : 'daily-stop-campaign', id: button.dataset.campaign })).ok) await closeDialog(); break;
    case 'open-discovery': await dialogShell('Коротко о себе', 'Три необязательных вопроса', discoveryForm(state)); break;
    case 'open-discovery-strength': await dialogShell('Возможная опора', 'Рабочая гипотеза для следующего дела', discoveryStrengthForm(state)); break;
    case 'discovery-back':
      if (await saveDiscoveryDraft() && (await dispatch({ type: 'discovery-view', cursor: button.dataset.field }, { redraw: false })).ok) { dialog.querySelector('form').dataset.skipDiscovery = 'true'; await dialogShell('Коротко о себе', 'Любой ответ можно уточнить', discoveryForm(state)); }
      break;
    case 'discovery-skip-question': {
      const field = button.dataset.field, next = DISCOVERY_FIELDS[DISCOVERY_FIELDS.indexOf(field) + 1];
      if ((await dispatch({ type: 'discovery-save-answer', field, text: '', ...(next ? { cursor: next } : { finish: true }) }, { redraw: false })).ok) {
        dialog.querySelector('form').dataset.skipDiscovery = 'true';
        if (next) await dialogShell('Коротко о себе', 'Любой ответ можно уточнить', discoveryForm(state));
        else { await closeDialog(); render(); }
      }
      break;
    }
    case 'discovery-skip':
      if (await saveDiscoveryDraft() && (await dispatch({ type: 'discovery-finish', skipped: true }, { redraw: false })).ok) { const form = dialog.querySelector('#discovery-profile-form'); if (form) form.dataset.skipDiscovery = 'true'; await closeDialog(); await navigate('home'); }
      break;

    case 'journey-new-goal': {
      const strength = button.dataset.strength ? { name: button.dataset.strength, source: button.dataset.strengthSource || '' } : null;
      if (!await dialogShell('Одна цель', 'На какую опору хочешь опереться', journeyGoalForm(state, strength, button.dataset.sphere || state.life?.focus?.sphereId || 'growth'))) return;
      break;
    }
    case 'journey-choose-goal': if (!await dialogShell('Текущая цель', 'Остальные дела и результаты сохраняются', journeySelectForm(state))) return; break;
    case 'journey-add-step': if (!await dialogShell('Одно действие', 'Один посильный шаг для текущей цели', journeyStepForm(state))) return; break;
    case 'journey-edit-step': if (!await dialogShell('Изменить действие', 'Название и плановое время', journeyStepForm(state, task))) return; break;
    case 'journey-complete': {
      const current = state.tasks.find(item => item.id === task);
      if (current?.purpose === 'habit') {
        const result = await dispatch({ type: 'daily-mark', taskId: task, day: button.dataset.day || dayKey(), status: 'full', ...(button.dataset.dailyMain ? { mainTaskId: button.dataset.dailyMain } : {}) });
        if (result.ok && button.closest('#dialog')) await closeDialog();
      } else {
        await openCompletion(current, { simple: true });
        const resultForm = dialog.querySelector('#project-result-form, #completion-form');
        if (resultForm && button.dataset.dailyMain) resultForm.dataset.dailyMain = button.dataset.dailyMain;
      }
      break;
    }
    case 'journey-review': await openJourneyReview(button.dataset.key, button.dataset.entry); break;
    case 'journey-later':
      ui.reviewLater = button.dataset.entry || button.dataset.key;
      if (dialog.open && !(await closeDialog())) break;
      render(); focusPage(); break;
    case 'clear-conversation-profile': if ((await dispatch({ type: 'clear-conversation-profile' })).ok) focusPage(); break;
    case 'assessment-open': await flushAssessmentAnswer(); ui.profileTab = 'assessments'; await navigate('profile'); break;
    case 'assessment-start': {
      const instrument = assessmentInstrument(button.dataset.instrument); if (!instrument) break;
      const draft = assessmentDraft(state, instrument.id);
      if (draft) { await openAssessmentRun(draft.id); break; }
      const runId = newId('test');
      if ((await dispatch({ type: 'assessment-start', instrumentId: instrument.id, runId }, { redraw: false })).ok) await openAssessmentRun(runId);
      break;
    }
    case 'assessment-resume':
    case 'assessment-results': await flushAssessmentAnswer(); await openAssessmentRun(button.dataset.run); break;
    case 'assessment-jump':
      if (await flushAssessmentAnswer() && (await dispatch({ type: 'assessment-cursor', runId: button.dataset.run, index: Number(button.dataset.index) }, { quiet: true })).ok) focusAssessmentQuestion();
      break;
    case 'assessment-use': if ((await dispatch({ type: 'assessment-use', instrumentId: button.dataset.instrument, runId: button.dataset.run || null })).ok) focusPage(); break;
    case 'assessment-exit': await flushAssessmentAnswer(); ui.profileTab = 'assessments'; await navigate('profile'); break;
    case 'life-select':
      if (LIFE_SPHERES.some(item => item.id === button.dataset.sphere)) {
        ui.lifeSphere = button.dataset.sphere; render();
        const detail = document.querySelector('#life-selected-sphere');
        if (window.matchMedia('(max-width: 850px)').matches && detail) { detail.focus({ preventScroll: true }); detail.scrollIntoView({ block: 'start', behavior: 'instant' }); }
        else document.querySelector(`button[data-action="life-select"][data-sphere="${ui.lifeSphere}"]`)?.focus({ preventScroll: true });
      }
      break;
    case 'life-wheel-rate': {
      const value = button.dataset.value === '' ? null : Number(button.dataset.value), sphereId = button.dataset.sphere;
      const sphere = LIFE_SPHERES.find(item => item.id === sphereId);
      if (!sphere || value !== null && (!Number.isInteger(value) || value < 0 || value > 10)) break;
      ui.lifeSphere = sphereId;
      if (state.life?.areas[sphereId]?.score === value) { render(); break; }
      const saved = await dispatch({ type: 'life-rate', sphereId, score: value }, { quiet: true });
      if (!saved.ok) { render(); notify(saved.message, true); break; }
      notify(`${state.life?.areas[sphereId]?.name || sphere.name}: ${value === null ? 'без оценки' : `${value} / 10`}`);
      break;
    }
    case 'life-edit-sphere': await openLifeSphere(button.dataset.sphere || ui.lifeSphere); break;
    case 'life-open-focus': if (!await dialogShell('Фокус этого этапа', 'Выбираешь ты; самая низкая оценка не назначает приоритет', lifeFocusForm(state, button.dataset.sphere || ui.lifeSphere))) return; break;
    case 'life-link-project': if (!await dialogShell('Цель в выбранной сфере', 'Свяжи своё существующее дело', lifeProjectLinkForm(state, button.dataset.sphere || ui.lifeSphere))) return; break;
    case 'life-create-goal': {
      const sphereId = button.dataset.sphere || ui.lifeSphere;
      if (LIFE_SPHERES.some(item => item.id === sphereId)) if (!await dialogShell('Цель в этой сфере', 'Один наблюдаемый результат', projectForm(state).replace('<form id="project-form"', `<form id="project-form" data-life-sphere="${sphereId}"`))) return;
      break;
    }
    case 'life-snapshot': await dispatch({ type: 'life-snapshot', id: newId('wheel') }); break;
    case 'life-open-portrait': ui.profileTab = 'portrait'; await navigate('profile'); break;
    case 'life-edit-interest': if (LIFE_INTERESTS.some(item => item.id === button.dataset.interest)) if (!await dialogShell('Что мне интересно', 'Интерес и уровень навыка учитываются отдельно', lifeInterestForm(state, button.dataset.interest))) return; break;
    case 'life-assistant': pendingProposal = null; pendingAssistantContext = null; if (!await dialogShell('Сферы, интересы и ближайшая цель', 'Ты выбираешь данные для своего помощника', assistantSetup(state, { lifeMode: true }))) return; break;
    case 'character-sheet': ui.profileTab = 'sheet'; await navigate('profile'); break;
    case 'character-old-dossier': ui.profileTab = 'dossier'; await navigate('profile'); break;
    case 'character-select':
      if (CHARACTER_SKILLS.some(item => item.id === button.dataset.characterSkill)) {
        ui.characterSkill = button.dataset.characterSkill; ui.profileTab = 'sheet'; ui.characterSkillsOpen = true;
        if (page !== 'profile') await navigate('profile');
        else {
          render();
          if (window.matchMedia('(max-width: 1050px)').matches) { const detail = document.querySelector('#cs-selected-skill'); detail?.focus({ preventScroll: true }); detail?.scrollIntoView({ block: 'start', behavior: 'instant' }); }
          else document.querySelector(`[data-action="character-select"][data-character-skill="${ui.characterSkill}"]`)?.focus({ preventScroll: true });
        }
      }
      break;
    case 'character-assess': await openCharacterAssessment(button.dataset.characterSkill); break;
    case 'character-identity': if (!await dialogShell('Твой рабочий образ', 'Архетип, опора и направление развития', characterIdentityForm(state))) return; break;
    case 'character-add-test': if (!await dialogShell('Результат теста', 'Сохрани методику и исходный результат', characterTestForm(state))) return; break;
    case 'character-edit-test': if (!await dialogShell('Уточнить результат теста', '', characterTestForm(state, button.dataset.test))) return; break;
    case 'character-focus':
    case 'character-signature': await dispatch({ type: 'character-profile', [action === 'character-focus' ? 'focusSkill' : 'signatureSkill']: button.dataset.characterSkill }); break;
    case 'character-practice': if (!await dialogShell('Практика навыка', 'Один шаг с наблюдаемым результатом', characterPracticeForm(state, button.dataset.characterSkill || ui.characterSkill))) return; break;
    case 'character-link': if (!await dialogShell('Связать сохранённый результат', 'Без повторного начисления XP', characterLinkForm(state, button.dataset.characterSkill || ui.characterSkill))) return; break;
    case 'character-assistant': pendingProposal = null; pendingAssistantContext = null; if (!await dialogShell('Сильные стороны со своим ИИ', 'Ты выбираешь данные и принимаешь гипотезы', assistantSetup(state, { characterMode: true }))) return; break;
    case 'open-help': if (!await dialogShell('Как играть', 'Личное дело · короткая инструкция', renderHelp())) return; break;
    case 'voice-result': { const current = state.tasks.find(item => item.id === task); if (current && isCompleted(state, current.id)) await openCompletedResult(current, true); else await openCompletion(current, { voice: true }); break; }
    case 'toggle-voice': await toggleVoice(); break;
    case 'cancel-voice': stopVoiceDraft(); break;

    case 'add-project': if (!await dialogShell('Новое дело', 'Выбери наблюдаемый итог', projectForm(state))) return; break;
    case 'edit-project': if (!await dialogShell('Изменить дело', '', projectForm(state, button.dataset.project))) return; break;
    case 'select-project': await dispatch({ type: 'select-project', projectId: button.dataset.project }); break;
    case 'finish-project':
    case 'archive-project': {
      const project = state.projects.find(item => item.id === button.dataset.project); if (!project) break;
      if (!await dialogShell(action === 'finish-project' ? 'Завершить дело?' : 'Отложить дело?', project.title, `<p>${escape(project.doneCriteria)}</p><p class="form-help">Шаги и результаты сохранятся в истории.</p><button class="button" type="button" data-action="confirm-project-status" data-project="${escape(project.id)}" data-status="${action === 'finish-project' ? 'completed' : 'archived'}">${action === 'finish-project' ? 'Подтверждаю результат' : 'Отложить дело'}</button>`)) return; break;
    }
    case 'confirm-project-status': { const project = state.projects.find(item => item.id === button.dataset.project); if (project && (await dispatch({ ...project, type: 'save-project', status: button.dataset.status })).ok) await closeDialog(); break; }
    case 'add-project-step': if (!await dialogShell('Ближайший шаг', 'Одно посильное действие', projectStepForm(state, null, button.dataset.project))) return; break;
    case 'edit-project-step': if (!await dialogShell('Изменить шаг', '', projectStepForm(state, task))) return; break;
    case 'complete-project-step': await openCompletion(state.tasks.find(item => item.id === task)); break;
    case 'clear-project-step-draft': {
      if ((state.revision || 0) !== dialogRevision) return notify('Данные изменились. Открой шаг заново перед удалением черновика.', true);
      const result = await dispatch({ type: 'clear-project-step-draft', taskId: task });
      if (result.ok) {
        const form = dialog.querySelector('#project-result-form');
        if (form) form.dataset.skipDraft = 'true';
        await closeDialog();
      }
      break;
    }
    case 'open-assistant': pendingProposal = null; pendingAssistantContext = null; if (!await dialogShell('Обсудить со своим ИИ', 'Контекст выбираешь ты', assistantSetup(state))) return; break;
    case 'paste-assistant': pendingProposal = null; if (!await dialogShell('Ответ помощника', 'Сначала просмотр, затем выбранные изменения', assistantProposalForm())) return; break;
    case 'copy-assistant': { const field = dialog.querySelector('#assistant-prompt'); try { await navigator.clipboard.writeText(field.value); notify('Запрос скопирован. Вставь его своему помощнику.'); } catch { field.focus(); field.select(); notify('Выделил запрос. Скопируй его сочетанием Ctrl+C.'); } break; }

    case 'navigate': if (button.dataset.page === 'profile') ui.profileTab = 'portrait'; await navigate(button.dataset.page); break;
    case 'select-skill': if (SKILLS.some(item => item.id === skill)) { selectedSkill = skill; selectedTask = null; render(); } break;
    case 'open-character-skill': if (SKILLS.some(item => item.id === skill)) { selectedSkill = skill; selectedTask = null; focusPractice = true; await navigate('practice'); } break;
    case 'character-camera': characterStage.command(button.dataset.command); break;
    case 'select-task': { const current = state.tasks.find(item => item.id === task); if (current?.purpose === 'habit') { await navigate('trackers'); break; } if (current) { selectedSkill = current.skillId; selectedTask = current.id; render(); } break; }
    case 'toggle-task': if (button.dataset.day !== dayKey()) return notify('Список изменился. Повтори действие.', true); if (button.dataset.intent === 'undo') await dispatch({ type: 'undo', taskId: task, day: button.dataset.day }); else await openCompletion(state.tasks.find(item => item.id === task)); break;
    case 'add-task': await openAddTask(skill || selectedSkill); break;
    case 'remove-task': await dispatch({ type: 'remove-task', taskId: task }); break;
    case 'practice': await openPractice(); break;
    case 'pause-timer':
      if (timerRunning) { paintTimer(); if (!timerRunning) break; timerElapsedSeconds += timerSegmentSeconds(timerSegmentStarted, timerDeadline); timerRunning = false; button.innerHTML = `${icon('play')}Продолжить`; dialog.querySelector('#timer-caption').textContent = 'Сессия на паузе.'; }
      else { timerDeadline = Date.now() + timerRemaining * 1000; timerSegmentStarted = Date.now(); timerRunning = true; button.innerHTML = `${icon('pause')}Пауза`; dialog.querySelector('#timer-caption').textContent = 'Таймер практики. Выполнение отмечаешь ты.'; } break;
    case 'finish-practice': { if (practiceDay !== dayKey()) { await closeDialog(); render(); notify('Сессия началась в прошлый день. Отметь результат в сегодняшнем списке.', true); break; } const elapsed = timerElapsedSeconds + (timerRunning ? timerSegmentSeconds(timerSegmentStarted, timerDeadline) : 0); await openCompletion(state.tasks.find(item => item.id === practiceTask), { minutes: Math.min(1440, Math.floor(elapsed / 60)), source: 'timer' }); break; }
    case 'question-start': await showQuestion(button.dataset.mode, state.questionnaire.lastQuestion); break;
    case 'question-continue': await showQuestion(state.questionnaire.mode, state.questionnaire.lastQuestion); break;
    case 'question-mode': await showQuestion(button.dataset.mode, state.questionnaire.lastQuestion); break;
    case 'question-jump': await showQuestion(state.questionnaire.mode, button.dataset.question); break;
    case 'edit-answer': await showQuestion('full', button.dataset.question); break;
    case 'skip-question': { const form = document.querySelector('#question-form'), ids = questionIds(form.dataset.mode), index = ids.indexOf(form.dataset.question), answer = answerAction(form, ids[index + 1] || ids[index]); answer.answer.status = 'skipped'; const result = await dispatch(answer, { redraw: false, quiet: true }); if (result.ok) { ui.profileTab = index === ids.length - 1 ? 'preview' : 'questionnaire'; render(); } break; }
    case 'profile-preview': if (!(await flushAnswer())) return; ui.profileTab = 'preview'; if (page !== 'profile') await navigate('profile'); else render(); break;
    case 'profile-dossier': if (!(await flushAnswer())) return; ui.profileTab = 'dossier'; render(); break;
    case 'development-skill':
      if (SKILLS.some(item => item.id === skill)) { selectedSkill = skill; selectedTask = null; ui.developmentNode = null; if (!ROUTES.some(item => item.id === ui.routeId && item.skillId === skill)) ui.routeId = ROUTES.find(item => item.skillId === skill)?.id || null; render(); }
      break;
    case 'development-node': ui.developmentNode = button.dataset.node; render(); break;
    case 'development-practice':
    case 'development-complete': {
      const current = tasksForDay(state).find(item => item.id === task);
      const currentChapter = current?.chapterId ? state.chapters.find(item => item.id === current.chapterId) : null;
      if (!current || isCompleted(state, current.id) || current.chapterId && (!currentChapter || currentChapter.review || currentChapter.archivedAt)) { render(); notify('Практика уже записана сегодня или больше недоступна.', true); break; }
      selectedSkill = current.skillId; selectedTask = current.id; ui.developmentNode = 'task:' + current.id;
      if (action === 'development-practice') await openPractice(); else await openCompletion(current);
      break;
    }
    case 'select-route': ui.routeId = route; selectedSkill = ROUTES.find(item => item.id === route)?.skillId || selectedSkill; selectedTask = null; ui.developmentNode = null; render(); break;
    case 'go-route': await goToRoute(route); break;
    case 'mosaic-step': {
      const current = routeChapter(state, route), progress = current ? chapterProgress(state, current) : null;
      await goToRoute(route); window.scrollTo(0, 0);
      notify(progress?.steps[Number(button.dataset.step)]?.description || 'Начни главу: исходная проба откроет связанные практики, затем новую работу и разбор.');
      break;
    }
    case 'practice-day': ui.journalRoute = route; ui.journalDay = button.dataset.day; await navigate('journal'); break;
    case 'chapter-note': {
      const current = state.chapters.find(item => item.id === chapter);
      if (current) await openJournal(null, dayKey(), { routeId: current.routeId, reviewHeading: `Обзор главы «${current.goal}» · день ${chapterDay(current)}` });
      break;
    }
    case 'start-chapter': await openStartChapter(route); break;
    case 'archive-chapter': if (!await dialogShell('Архивировать главу?', 'Записи и работы сохранятся', `<p>Связанные задания исчезнут из списка. Незавершённая глава не даст очко; записи останутся в архиве.</p><button class="button" type="button" data-action="confirm-archive" data-chapter="${escape(chapter)}">Архивировать главу</button><button class="button secondary" type="button" data-action="close-dialog">Оставить открытой</button>`)) return; break;
    case 'confirm-archive': if ((await dispatch({ type: 'archive-chapter', chapterId: chapter })).ok) await closeDialog(); break;
    case 'next-chapter-step': await goNextChapter(chapter); break;
    case 'open-attempt': await openAttempt(chapter, stage); break;
    case 'view-attempt': await viewAttempt(button.dataset.attempt); break;
    case 'finish-chapter': await openReview(chapter); break;
    case 'view-review': await viewReview(chapter); break;
    case 'buy-perk': await dispatch({ type: 'buy-perk', perkId: perk }); break;
    case 'select-title': await dispatch({ type: 'select-title', perkId: perk }); break;
    case 'select-day': ui.journalDay = button.dataset.day; render(); break;
    case 'new-journal': await openJournal(null, button.dataset.day || (page === 'journal' ? ui.journalDay : dayKey())); break;
    case 'edit-journal': await openJournal(button.dataset.entry); break;
    case 'export-backup': await exportCurrent(); break;
    case 'export-migration-backup': {
      const original = await progressStore.readLegacy().catch(() => null);
      if (original === null) return notify('Исходная копия пока недоступна.', true);
      downloadJSON(original, `lichnoe-delo-before-diary-xp-${dayKey()}.json`);
      notify('Исходное сохранение подготовлено без изменений.'); break;
    }
    case 'export-previous': exportPrevious(); break;
    case 'import-backup': await openImport(); break;
    case 'confirm-import': {
      if (pendingImport === null || persistenceReady && !await storageIsCurrent()) return;
      if ((state.revision || 0) !== dialogRevision) return notify('Данные изменились. Проверь резервную копию заново.', true);
      const parsed = parseBackup(pendingImport); if (!parsed.ok) return notify(parsed.message, true);
      const result = await withProgressWrite(() => ({ ok: true, state: parsed.state }), { backup: true, recover: !persistenceReady || !safeToSave });
      if (!result.ok) return notify(result.message, true);
      pendingImport = null; pendingProposal = null; pendingAssistantContext = null; selectedTask = null;
      ui.profileTab = 'dossier'; ui.routeId = state.profile?.primaryRoute || ROUTES[0].id;
      await closeDialog(); render(); notify('Профиль восстановлен. Предыдущее сохранение оставлено в резервной копии.'); break;
    }
    case 'reset': if (!await dialogShell('Сбросить все данные?', 'Ответы и история в этом браузере будут заменены', `<p>Ответы, задания, цели, главы и записи исчезнут из активного дела. Сначала скачай копию, если хочешь их сохранить.${!persistent ? ' Прежнее сохранение сейчас недоступно; сброс перезапишет его.' : ''}</p><button class="button secondary" type="button" data-action="export-backup">Скачать текущую копию</button><button class="button" type="button" data-action="confirm-reset">Сбросить все данные</button><button class="button secondary" type="button" data-action="close-dialog">Оставить как есть</button>`)) return; break;
    case 'confirm-reset': {
      if (persistenceReady && !await storageIsCurrent()) return;
      if ((state.revision || 0) !== dialogRevision) return notify('Данные изменились. Открой подтверждение заново.', true);
      const result = await withProgressWrite(() => ({ ok: true, state: initialState() }), { backup: true, recover: !persistenceReady || !safeToSave });
      if (!result.ok) return notify(result.message, true);
      pendingProposal = null; pendingAssistantContext = null; selectedTask = null;
      ui.profileTab = 'dossier'; ui.routeId = ROUTES[0].id;
      await closeDialog(); render(); notify('Новое дело открыто.'); break;
    }
  }
});

document.addEventListener('input', async event => {
  markFormDirty(event.target.closest('form'));
  const resultForm = event.target.closest('#project-result-form');
  if (resultForm) { const completed = resultForm.elements.outcome?.value === 'completed'; resultForm.querySelectorAll('[data-attempt-completed-only]').forEach(block => { block.hidden = !completed; block.querySelectorAll('input, select, textarea').forEach(field => { field.disabled = !completed; }); }); await saveProjectDraft(resultForm); return; }
  const form = event.target.closest('#question-form'); if (!form) return;
  clearTimeout(answerTimeout); answerTimeout = setTimeout(async () => { if (form.isConnected) await saveAnswerForm(form, form.dataset.question); }, 400);
});
document.addEventListener('change', async event => {
  markFormDirty(event.target.closest('form'));
  const resultForm = event.target.closest('#project-result-form');
  if (resultForm) { await saveProjectDraft(resultForm); return; }
  const stepForm = event.target.closest('#project-step-form');
  if (stepForm && event.target.name === 'projectId') stepForm.elements.milestoneId.innerHTML = projectMilestoneOptions(state, event.target.value);
});
document.addEventListener('change', async event => {
  if (event.target.id === 'journal-route') { ui.journalRoute = event.target.value; render(); return; }
  if (event.target.id === 'journal-date' && event.target.value && event.target.validity.valid) { ui.journalDay = event.target.value; render(); return; }
  if (event.target.matches('input[name="items"]')) { const item = event.target.closest('.assistant-item'); item?.querySelectorAll('input:not([name="items"]), textarea, select').forEach(field => { field.disabled = !event.target.checked; }); return; }
  const form = event.target.closest('#question-form'); if (form) { await saveAnswerForm(form, form.dataset.question); return; }
  const assistantForm = event.target.closest('#assistant-context-form');
  if (assistantForm) {
    if (event.target.name === 'projectId') assistantForm.querySelector('#assistant-journal-choices').innerHTML = assistantJournalChoices(state, event.target.value);
    const counter = assistantForm.querySelector('[data-assistant-journal-count]');
    if (counter) counter.textContent = assistantForm.querySelector('[name="includeJournal"]')?.checked ? assistantForm.querySelectorAll('[name="journalIds"]:checked').length : 0;
    return;
  }
  const taskForm = event.target.closest('#task-form'); if (!taskForm) return;
  if (event.target.name === 'chapterId' && event.target.value) { const chapter = state.chapters.find(item => item.id === event.target.value); taskForm.elements.routeId.value = chapter.routeId; taskForm.elements.skillId.value = ROUTES.find(route => route.id === chapter.routeId).skillId; }
  if (event.target.name === 'routeId' && event.target.value) { taskForm.elements.chapterId.value = ''; taskForm.elements.skillId.value = ROUTES.find(route => route.id === event.target.value).skillId; }
  if (event.target.name === 'skillId') { taskForm.elements.chapterId.value = ''; taskForm.elements.routeId.value = ''; }
});

document.addEventListener('change', async event => {
  const form = event.target.closest('#assessment-answer-form');
  if (form && event.target.name === 'value' && event.target.checked && await currentDayIsVisible()) await saveAssessmentAnswer(form, Number(event.target.value));
});

document.addEventListener('submit', async event => {
  const form = event.target;
  if (form.getAttribute('id') !== 'assessment-answer-form') return;
  event.preventDefault();
  if (!(await currentDayIsVisible()) || !(await storageIsCurrent())) return;
  const runId = form.elements.runId.value, itemId = form.elements.itemId.value, run = assessmentRun(state, runId);
  if (!run || run.completedAt !== null) return;
  const instrument = assessmentInstrument(run.instrumentId), intent = event.submitter?.value || 'next', selected = form.querySelector('input[name="value"]:checked');
  const failure = message => { const field = form.querySelector('.field-error'); if (field) field.textContent = message; };
  if (intent === 'skip') { if (!(await saveAssessmentAnswer(form, null))) return; }
  else if (selected) { if (!(await saveAssessmentAnswer(form, Number(selected.value)))) return; }
  else if (intent === 'next' && !Object.hasOwn(run.answers, itemId)) return failure('Выбери ответ или нажми «Пропустить».');
  if (intent === 'finish') {
    const result = await dispatch({ type: 'assessment-finish', runId }, { redraw: false, quiet: true });
    if (!result.ok) return failure(result.message);
    ui.profileTab = 'assessment-results'; render(); focusPage(true); return;
  }
  const index = instrument.items.findIndex(item => item.id === itemId), next = intent === 'previous' ? Math.max(0, index - 1) : Math.min(instrument.items.length - 1, index + 1);
  if ((await dispatch({ type: 'assessment-cursor', runId, index: next }, { quiet: true })).ok) focusAssessmentQuestion();
});

document.addEventListener('submit', async event => {
  const form = event.target, formId = form.getAttribute('id'), handled = ['daily-habit-form', 'daily-minimum-form', 'daily-schedule-form', 'daily-main-form', 'daily-focus-form', 'daily-review-form', 'daily-campaign-form', 'discovery-profile-form', 'discovery-strength-form', 'question-form', 'profile-form', 'task-form', 'completion-form', 'chapter-form', 'attempt-form', 'review-form', 'journal-form', 'activity-link-form', 'import-form', 'project-form', 'project-step-form', 'project-result-form', 'assistant-context-form', 'assistant-proposal-form', 'assistant-apply-form', 'voice-edit-result-form', 'character-rating-form', 'character-identity-form', 'character-test-form', 'character-link-form', 'character-practice-form', 'life-sphere-form', 'life-focus-form', 'life-link-project-form', 'life-interest-form', 'journey-goal-form', 'journey-select-form', 'journey-step-form', 'journey-reflection-form']; if (!handled.includes(formId)) return;
  event.preventDefault(); if (!(await currentDayIsVisible())) return;
  const data = new FormData(form), fail = message => { const target = form.querySelector('.field-error'); if (target) target.textContent = message; };
  if (form.closest('#dialog') && (state.revision || 0) !== dialogRevision) return fail('Данные изменились. Закрой окно и открой его заново.');
  const apply = async action => { const result = transition(state, action); if (!result.ok) { fail(result.message); return false; } const saved = await dispatch(action, { expectedRevision: form.closest('#dialog') ? dialogRevision : formRevisions.get(form) ?? (state.revision || 0) }); if (!saved.ok) fail(saved.message); else { dirtyForms.delete(form); formRevisions.set(form, saved.state.revision || 0); } return saved.ok; };
  if (formId === 'daily-habit-form') {
    if (await apply({ type: 'habit-save', id: data.get('id') || newId('habit'), title: data.get('title'), doneCriteria: data.get('doneCriteria'), minimum: { title: data.get('minimumTitle'), doneCriteria: data.get('minimumCriteria'), minutes: Number(data.get('minimumMinutes')) }, minutes: Number(data.get('minutes')), weekdays: data.getAll('weekdays').map(Number), time: data.get('time') || null })) await closeDialog();
    return;
  }
  if (formId === 'daily-minimum-form') {
    if (await apply({ type: 'task-minimum', taskId: data.get('taskId'), minimum: { title: data.get('title'), doneCriteria: data.get('doneCriteria'), minutes: Number(data.get('minutes')) } })) {
      if (form.dataset.afterMode) await dispatch({ type: 'daily-set-mode', day: form.dataset.modeDay || dayKey(), mode: form.dataset.afterMode });
      await closeDialog();
    }
    return;
  }
  if (formId === 'daily-schedule-form') { if (await apply({ type: 'task-schedule', taskId: data.get('taskId'), day: data.get('day') || null, time: data.get('time') || null })) await closeDialog(); return; }
  if (formId === 'daily-main-form') { if (await apply({ type: 'daily-set-plan', day: data.get('day'), taskId: data.get('taskId') })) await closeDialog(); return; }
  if (formId === 'daily-focus-form') { if (await apply({ type: 'daily-set-focus', week: data.get('week'), focus: data.get('focus'), habitId: data.get('habitId') || null })) await closeDialog(); return; }
  if (formId === 'daily-review-form') { await apply({ type: 'daily-save-review', kind: data.get('kind'), period: data.get('period'), note: data.get('note') || '', ...(data.get('kind') === 'week' ? { focus: data.get('focus') || '', habitId: data.get('habitId') || null } : {}) }); return; }
  if (formId === 'daily-campaign-form') { if (await apply({ type: 'daily-start-campaign', id: newId('campaign'), projectId: data.get('projectId') })) await closeDialog(); return; }
  if (formId === 'discovery-profile-form') {
    const next = event.submitter?.value || 'summary';
    if (await apply({ type: 'discovery-save-answer', field: data.get('field'), text: data.get('text') || '', ...(next !== 'summary' ? { cursor: next } : { finish: true }) })) {
      form.dataset.skipDiscovery = 'true';
      if (next === 'summary') { await closeDialog(); render(); focusPage(); }
      else await dialogShell('Коротко о себе', 'Любой ответ можно уточнить', discoveryForm(state));
    }
    return;
  }
  if (formId === 'discovery-strength-form') {
    if (await apply({ type: 'discovery-select-strength', name: data.get('name') || '', skillId: data.get('skillId') || null, sourceId: data.get('sourceId') || null })) { await closeDialog(); render(); focusPage(); }
    return;
  }
  if (formId === 'journey-goal-form') {
    const strength = String(data.get('strength') || '').trim();
    const project = { id: newId('project'), title: data.get('title'), why: '', doneCriteria: data.get('doneCriteria'), strengths: strength ? [strength] : [], status: 'active' };
    if (await apply({ type: 'journey-create-project', project, sphereId: data.get('sphereId') || 'growth' })) {
      ui.reviewLater = null;
      if (!(await closeDialog())) return;
      await navigate('home');
      await dialogShell('Одно действие', 'Цель выбрана — начни с одного посильного шага', journeyStepForm(state));
    }
    return;
  }
  if (formId === 'journey-select-form') {
    if (await apply({ type: 'journey-select-project', projectId: data.get('projectId') })) { ui.reviewLater = null; await closeDialog(); await navigate('home'); }
    return;
  }
  if (formId === 'journey-step-form') {
    const taskId = data.get('taskId'), previous = taskId ? state.tasks.find(item => item.id === taskId) : null;
    if (taskId && !previous) return fail('Это действие больше не найдено. Открой текущий шаг заново.');
    const model = journeyModel(state), projectId = previous?.projectId || data.get('projectId'), project = state.projects.find(item => item.id === projectId);
    if (project?.status !== 'active') return fail('Выбери цель в работе.');
    const minutes = Number(data.get('minutes'));
    const action = previous ? { type: 'update-task', taskId, title: data.get('title'), minutes, skillId: previous.skillId, xp: previous.xp, kind: previous.kind || 'daily', projectId: previous.projectId, milestoneId: previous.milestoneId || null, routeId: previous.routeId, chapterId: previous.chapterId } : { type: 'add-task', id: newId('step'), title: data.get('title'), minutes, skillId: CHARACTER_SKILLS.find(skill => skill.id === model.strength?.skillId)?.areaId || 'attention', xp: minutes >= 25 ? 20 : minutes >= 10 ? 15 : 10, kind: 'once', projectId, milestoneId: project.milestones?.find(milestone => !milestone.completedAt)?.id || null, routeId: null, chapterId: null };
    action.doneCriteria = data.get('doneCriteria') || '';
    if (await apply(action)) {
      const linkId = previous?.id || action.id;
      if (!previous && model.strength?.skillId && CHARACTER_SKILLS.some(skill => skill.id === model.strength.skillId)) await dispatch({ type: 'character-link-task', taskId: linkId, skillId: model.strength.skillId }, { redraw: false, quiet: true });
      await closeDialog(); await navigate('home');
    }
    return;
  }
  if (formId === 'journey-reflection-form') {
    const completionKey = data.get('completionKey');
    if (await apply({ ...(data.get('journalId') ? { type: 'review-project-attempt', id: data.get('journalId') } : { type: 'review-project-result', completionKey }), reflection: { strength: String(data.get('strength') || '').trim() || null, helped: data.get('helped'), continueIntent: data.get('continueIntent') }, nextStep: data.get('nextStep') || '' })) {
      ui.reviewLater = null; await closeDialog(); render(); focusPage();
    }
    return;
  }
  if (formId === 'life-sphere-form') {
    const update = { type: 'life-rate', sphereId: data.get('sphereId') };
    for (const key of ['name', 'note', 'intent', 'mode']) if (data.has(key)) update[key] = data.get(key);
    for (const key of ['score', 'target', 'importance']) if (data.has(key)) update[key] = numberOrNull(data.get(key));
    if (await apply(update)) await closeDialog();
    return;
  }
  if (formId === 'life-focus-form') {
    if (await apply({ type: 'life-focus', sphereId: event.submitter?.name === 'clear' ? null : data.get('sphereId'), projectId: data.get('projectId') || null, reviewOn: data.get('reviewOn') || null })) await closeDialog();
    return;
  }
  if (formId === 'life-link-project-form') { if (await apply({ type: 'life-link-project', projectId: data.get('projectId'), sphereId: data.get('sphereId') || null })) await closeDialog(); return; }
  if (formId === 'life-interest-form') { if (await apply({ type: 'life-interest', interestId: data.get('interestId'), value: numberOrNull(data.get('value')), note: data.get('note') || '' })) await closeDialog(); return; }
  if (formId === 'character-rating-form') {
    if (await apply({ type: 'character-rate', skillId: data.get('skillId'), value: numberOrNull(data.get('value')), example: String(data.get('example') || '') })) {
      const next = event.submitter?.name === 'next' ? event.submitter.value : null;
      if (next) await openCharacterAssessment(next); else await closeDialog();
    }
    return;
  }
  if (formId === 'character-identity-form') { if (await apply({ type: 'character-profile', archetype: String(data.get('archetype') || '').trim(), signatureSkill: data.get('signatureSkill') || null, focusSkill: data.get('focusSkill') || null })) await closeDialog(); return; }
  if (formId === 'character-test-form') { if (await apply({ type: 'character-test', id: data.get('id') || newId('assessment'), title: data.get('title'), date: data.get('date'), result: data.get('result'), url: data.get('url') || '', skillIds: data.getAll('skillIds') })) await closeDialog(); return; }
  if (formId === 'character-link-form') { if (await apply({ type: 'character-link-result', skillId: data.get('skillId'), completionKey: data.get('completionKey') })) await closeDialog(); return; }
  if (formId === 'character-practice-form') {
    const id = newId('practice');
    if (await apply({ type: 'character-add-practice', id, skillId: data.get('skillId'), title: data.get('title'), minutes: Number(data.get('minutes')), projectId: data.get('projectId') || null })) {
      const current = state.tasks.find(item => item.id === id); selectedTask = id; selectedSkill = current.skillId; focusPractice = true; await closeDialog(); await navigate('practice');
    }
    return;
  }
  if (formId === 'voice-edit-result-form') {
    const taskId = data.get('taskId'), completed = state.completions.find(entry => entry.taskId === taskId && entry.day === form.dataset.day);
    if (!completed) return fail('Выполнение изменилось. Закрой окно и выбери актуальный результат.');
    const previous = state.journal.find(entry => entry.completionKey === `${completed.day}:${taskId}`);
    const note = String(data.get('note') || '').trim(), url = String(data.get('url') || '').trim(), minutes = numberOrNull(data.get('actualMinutes'));
    if (!note && !url) return fail('Добавь короткий результат или ссылку.');
    if (await apply({ type: 'save-journal', id: previous?.id || form.dataset.entry, day: completed.day, routeId: completed.routeId, completionKey: `${completed.day}:${taskId}`, note: note || `Результат задания: ${completed.title}`, url, actualMinutes: minutes, durationSource: minutes === null ? null : minutes === completed.actualMinutes ? completed.durationSource : 'manual', help: data.get('help') || previous?.help || 'unknown', difficulty: data.get('difficulty') || previous?.difficulty || 'unknown', obstacle: data.has('obstacle') ? data.get('obstacle') : previous?.obstacle || '', nextStep: data.has('nextStep') ? data.get('nextStep') : previous?.nextStep || '', ifThen: data.has('ifThen') ? data.get('ifThen') : previous?.ifThen || '', ...(previous?.attempt && data.has('executionMode') ? { executionMode: data.get('executionMode') } : {}) })) await closeDialog();
    return;
  }
  if (formId === 'project-form') {
    const titles = data.getAll('milestoneTitle'), criteria = data.getAll('milestoneCriterion'), ids = data.getAll('milestoneId');
    const milestones = titles.map((title, index) => ({ id: ids[index] || newId('milestone'), title, criterion: criteria[index] || '' })).filter((item, index) => ids[index] || item.title.trim() || item.criterion.trim());
    const strengths = String(data.get('strengths') || '').split(/\r?\n/).map(value => value.trim()).filter(Boolean);
    const project = { id: data.get('projectId') || newId('project'), title: data.get('title'), why: data.get('why'), doneCriteria: data.get('doneCriteria'), status: data.get('status'), strengths, milestones };
    if (await apply(form.dataset.lifeSphere ? { type: 'life-create-goal', sphereId: form.dataset.lifeSphere, project } : { type: 'save-project', ...project })) await closeDialog();
    return;
  }
  if (formId === 'project-step-form') { const id = data.get('taskId'); if (await apply({ type: id ? 'update-task' : 'add-task', ...(id ? { taskId: id } : { id: newId('step') }), title: data.get('title'), doneCriteria: data.get('doneCriteria') || '', skillId: data.get('skillId'), projectId: data.get('projectId'), milestoneId: data.get('milestoneId') || null, kind: data.get('kind'), minutes: Number(data.get('minutes')), xp: Number(data.get('xp')), routeId: null, chapterId: null })) await closeDialog(); return; }
  if (formId === 'project-result-form') {
    const id = data.get('attemptId') || newId('attempt'), outcome = data.get('outcome');
    if (await apply({ type: 'save-project-attempt', id, taskId: data.get('taskId'), ...(outcome === 'completed' && form.dataset.dailyMain ? { mainTaskId: form.dataset.dailyMain } : {}), outcome, note: data.get('note') || '', url: data.get('url') || '', actualMinutes: numberOrNull(data.get('actualMinutes')), closeMilestone: outcome === 'completed' && data.has('closeMilestone'), help: data.get('help') || 'unknown', executionMode: data.get('executionMode') || 'unknown', difficulty: data.get('difficulty') || 'unknown', obstacle: data.get('obstacle') || '', nextStep: data.get('nextStep') || '', ifThen: data.get('ifThen') || '' })) {
      form.dataset.skipDraft = 'true';
      await closeDialog();
      const entry = state.journal.find(item => item.id === id) || state.journal.find(item => item.completionKey === `${dayKey()}:${data.get('taskId')}`);
      if (entry) await openJourneyReview(entry.completionKey || entry.id, entry.id);
    }
    return;
  }
  if (formId === 'assistant-context-form') { const context = assistantContext(state, { projectId: data.get('projectId') || null, request: data.get('request'), availableMinutes: Number(data.get('availableMinutes')), answerIds: data.getAll('answerIds'), includeJournal: data.has('includeJournal'), profileFields: data.getAll('profileFields'), journalIds: data.getAll('journalIds'), includeCharacter: data.has('includeCharacter'), assessmentIds: data.getAll('assessmentIds'), lifeSphereIds: data.getAll('lifeSphereIds'), lifeInterestIds: data.getAll('lifeInterestIds'), testRunIds: data.getAll('testRunIds') }); pendingAssistantContext = context; if (!await dialogShell('Запрос помощнику', 'Просмотри данные перед копированием', assistantReady(assistantPrompt(context), context))) return; return; }
  if (formId === 'assistant-proposal-form') {
    let raw = String(data.get('proposal') || '').trim(); const file = form.elements.file.files[0];
    if (!raw && file) { if (file.size > 100000) return fail('Выбери JSON размером до 100 КБ.'); try { raw = await file.text(); } catch { return fail('Не удалось прочитать файл.'); } if (!form.isConnected) return; }
    const result = parseAssistantProposal(raw); if (!result.ok) return fail(result.message);
    pendingProposal = result.proposal; if (!await dialogShell('Выбрать предложения', 'Изменения ещё не применены', assistantPreview(state, pendingProposal, { context: pendingAssistantContext }))) return; return;
  }
  if (formId === 'assistant-apply-form') {
    if (!pendingProposal || !(await storageIsCurrent())) return fail('Данные обновились. Подготовь новый запрос помощнику.');
    const result = applyAssistantProposal(state, editedProposal(pendingProposal, data), data.getAll('items'), new Date(), { context: pendingAssistantContext });
    if (!result.ok) return fail(result.message);
    if (!(await commitState(result.state, true))) return fail(storageError || 'Изменения не сохранены.');
    pendingProposal = null; await closeDialog(); render(); notify(result.message); return;
  }
  if (formId === 'question-form') {
    const ids = questionIds(form.dataset.mode), index = ids.indexOf(form.dataset.question), backwards = event.submitter?.value === 'previous', next = ids[Math.max(0, Math.min(ids.length - 1, index + (backwards ? -1 : 1)))];
    const answer = answerAction(form).answer;
    const empty = answer.status === 'answered' && !answer.text.trim() && answer.minimumMinutes === null && answer.comfortableMinutes === null && !answer.tags.length;
    if (backwards && empty) await dispatch({ type: 'set-questionnaire-view', mode: form.dataset.mode, questionId: next }, { redraw: false, quiet: true });
    else if (!(await saveAnswerForm(form, next, { quiet: false }))) return;
    ui.profileTab = !backwards && index === ids.length - 1 ? 'preview' : 'questionnaire'; render(); return;
  }
  if (formId === 'profile-form') { const profile = { goal: data.get('goal'), primaryRoute: data.get('primaryRoute'), secondaryRoute: data.get('secondaryRoute') || null, minimumMinutes: numberOrNull(data.get('minimumMinutes')), weeklyMinutes: numberOrNull(data.get('weeklyMinutes')), gameMode: data.get('gameMode') || 'full' }; if (await apply({ type: 'confirm-profile', profile })) { ui.profileTab = 'dossier'; ui.routeId = profile.primaryRoute; render(); notify('Досье подтверждено. Можно выбрать первую главу.'); } return; }
  if (formId === 'task-form') { const action = { type: 'add-task', id: newId('custom'), title: data.get('title'), skillId: data.get('skillId'), minutes: Number(data.get('minutes')), xp: Number(data.get('xp')), routeId: data.get('routeId') || null, chapterId: data.get('chapterId') || null }; if (await apply(action)) { selectedSkill = action.skillId; selectedTask = action.id; if (page === 'path') { ui.routeId = action.routeId || (ROUTES.some(route => route.id === ui.routeId && route.skillId === action.skillId) ? ui.routeId : ROUTES.find(route => route.skillId === action.skillId)?.id || null); ui.developmentNode = 'task:' + action.id; } await closeDialog(); render(); } return; }
  if (formId === 'completion-form') {
    if (form.dataset.day !== dayKey()) return fail('Наступил новый день. Закрой окно и повтори отметку из сегодняшнего списка.');
    const note = String(data.get('note') || '').trim(), nextStep = String(data.get('nextStep') || '').trim(); if (note && note.length < 3) return fail('Для записи нужно хотя бы три символа. Можно оставить поле пустым.');
    const previous = state.journal.find(entry => entry.completionKey === `${form.dataset.day}:${form.dataset.task}`);
    const actualMinutes = numberOrNull(data.get('actualMinutes')), durationSource = actualMinutes === null ? null : form.dataset.durationSource === 'timer' && actualMinutes === Number(form.dataset.timerMinutes) ? 'timer' : 'manual', task = state.tasks.find(item => item.id === form.dataset.task);
    if (!(await apply({ type: 'complete', taskId: task.id, day: form.dataset.day, ...(form.dataset.dailyMain ? { mainTaskId: form.dataset.dailyMain } : {}), actualMinutes, durationSource, note, nextStep, url: previous?.url || '' }))) return;
    await closeDialog(); render(); return;
  }
  if (formId === 'chapter-form') { if (await apply({ type: 'start-chapter', id: newId('chapter'), routeId: form.dataset.route, goal: data.get('goal') })) await closeDialog(); return; }
  if (formId === 'attempt-form') { const chapter = state.chapters.find(item => item.id === form.dataset.chapter), route = ROUTES.find(item => item.id === chapter.routeId), baseline = chapterProgress(state, chapter).baseline; const action = { type: 'save-attempt', id: newId('attempt'), chapterId: chapter.id, stage: form.dataset.stage, variant: data.get('variant'), criteria: route.criteria.map((_, index) => data.get(`criterion-${index}`)), note: data.get('note'), url: data.get('url') || '', difficulty: form.dataset.stage === 'repeat' ? baseline.difficulty : data.get('difficulty'), help: form.dataset.stage === 'repeat' ? baseline.help : data.get('help') }; if (await apply(action)) await closeDialog(); return; }
  if (formId === 'review-form') { if (await apply({ type: 'finish-chapter', chapterId: form.dataset.chapter, note: data.get('note'), nextStep: data.get('nextStep') })) await closeDialog(); return; }
  if (formId === 'activity-link-form') { if (await apply({ type: 'link-activity-result', sourceWorkId: form.dataset.work, completionKey: data.get('completionKey') })) await closeDialog(); return; }
  if (formId === 'journal-form') { const old = state.journal.find(item => item.id === form.dataset.entry), actualMinutes = numberOrNull(data.get('actualMinutes')), durationSource = actualMinutes === null ? null : old && old.actualMinutes === actualMinutes ? old.durationSource || 'manual' : 'manual'; const action = { type: 'save-journal', ...(data.has('executionMode') ? { executionMode: data.get('executionMode') } : {}), id: form.dataset.entry, day: data.get('day'), routeId: old?.completionKey ? old.routeId : data.get('routeId') || null, completionKey: form.dataset.completion || null, note: form.dataset.reviewHeading ? `${form.dataset.reviewHeading}\n${data.get('note')}` : data.get('note'), url: data.get('url') || '', actualMinutes, durationSource, help: data.get('help'), difficulty: data.get('difficulty'), obstacle: data.get('obstacle') || '', nextStep: data.get('nextStep') || '', ifThen: data.get('ifThen') || '' }; if (await apply(action)) { ui.journalDay = action.day; await closeDialog(); render(); } return; }
  if (formId === 'import-form') {
    const file = form.elements.file.files[0]; if (!file) return fail('Выбери файл JSON «Личного дела».');
    let text; try { text = await file.text(); } catch { return fail('Не удалось прочитать файл. Выбери его заново.'); } if (!dialog.open || !form.isConnected) return;
    const parsed = parseBackup(text); if (!parsed.ok) return fail(parsed.message); pendingImport = text; const imported = parsed.state;
    if (!await dialogShell('Подтвердить импорт?', 'Текущее дело заменится после нажатия кнопки', `<div class="import-preview"><p><strong>${imported.profile ? escape(imported.profile.goal) : 'Профиль без подтверждённого досье'}</strong></p><p>Ответов: ${Object.keys(imported.questionnaire.answers).length} · заданий в истории: ${imported.completions.length}</p><p>Глав: ${imported.chapters.length} · работ: ${imported.attempts.length} · записей: ${imported.journal.length}</p><p>Дел: ${imported.projects?.length || 0} · шагов дела: ${imported.tasks.filter(task => task.projectId).length} · уточнений досье: ${imported.profileNotes?.length || 0}</p><p>Заработано: ${earnedXp(imported)} XP · очков: ${developmentPoints(imported)}</p>${demoXp(imported) ? `<p>Старая демо-база отдельно: ${demoXp(imported)} XP</p>` : ''}</div><p class="form-help">Текущее сохранение останется отдельной резервной копией. При ошибке записи активное дело останется прежним.</p><button class="button" type="button" data-action="confirm-import">Заменить дело этой копией</button><button class="button secondary" type="button" data-action="close-dialog">Отменить импорт</button>`)) return;
  }
});

document.addEventListener('invalid', event => {
  let details = event.target.closest('details');
  while (details) { details.open = true; details = details.parentElement?.closest('details'); }
}, true);
document.addEventListener('toggle', event => {
  if (event.target.id === 'journal-statistics') ui.journalStatisticsOpen = event.target.open;
}, true);
dialog.addEventListener('cancel', async event => { event.preventDefault(); await closeDialog(); });
window.addEventListener('beforeunload', event => {
  if (!pendingWrites && !hasDirtyForms()) return;
  void flushAnswer();
  event.preventDefault(); event.returnValue = '';
});
dialog.addEventListener('close', () => {
  if (dialog.open) return;
  if (page === 'journal') void activityUI.load(ui.journalDay, { force: true });
  if (dialog.querySelector('#project-result-form')) render();
  cancelVoice();
  clearInterval(timerInterval); timerRunning = false;
  const logicalOpener = dialogFocusKey ? document.querySelector(`[data-focus="${CSS.escape(dialogFocusKey)}"]`) : null;
  const target = logicalOpener || (dialogOpener?.isConnected && dialogOpener !== document.body ? dialogOpener : null) || document.querySelector('#main');
  dialogOpener = null; dialogFocusKey = null;
  const active = document.activeElement;
  if (active === document.body || active === dialog || dialog.contains(active)) (target?.disabled ? document.querySelector('#main') : target)?.focus({ preventScroll: true });
});
window.addEventListener('hashchange', async () => { if (!(await flushAnswer())) { history.replaceState(null, '', `#${page}`); return; } page = currentPage(); render(); if (!dialog.open) focusPage(true); });
async function checkDay() { if (dayKey() !== displayedDay && await flushAnswer()) render(); }
window.addEventListener('focus', async () => { await syncStoredState({ announce: hasDirtyForms() }); await checkDay(); });
window.addEventListener('pagehide', () => { void flushAnswer(); });
document.addEventListener('visibilitychange', async () => { if (document.hidden) { void flushAnswer(); } else { await syncStoredState({ announce: hasDirtyForms() }); await checkDay(); } });
setInterval(() => { void checkDay(); }, 30000);
setupLearning({ notify, redraw: render });
setupEngineeringCheckpoints({ redraw: render, isVisible: () => page === 'practice' });
render();
if (loaded.migrated) notify('Данные перенесены в новую локальную версию. Исходное сохранение, работы и XP сохранены.');
window.addEventListener('storage', event => { if (event.key === STORAGE_KEY) void syncStoredState({ announce: hasDirtyForms() }); });
if (progressChannel) progressChannel.onmessage = () => { void syncStoredState({ announce: hasDirtyForms() }); };

window.addEventListener('pagehide', cancelVoice);

let discoverySaveTimeout;
document.addEventListener('input', event => {
  const form = event.target.closest('#discovery-profile-form');
  if (!form) return;
  clearTimeout(discoverySaveTimeout);
  discoverySaveTimeout = setTimeout(() => { if (form.isConnected) void saveDiscoveryDraft(form); }, 400);
});
document.addEventListener('toggle', event => {
  if (event.target.matches?.('.cs-all-skills')) ui.characterSkillsOpen = event.target.open;
}, true);
