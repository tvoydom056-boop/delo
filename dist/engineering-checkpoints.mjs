import { LEARNING_CASES, LEARNING_KEY, createLearningStore } from './learning-core.mjs';
import { escape } from './profile-ui.mjs';

const BAT_KEY = 'batschool-local-v1';
let summary = { available: false, total: 0, passed: 0, legacyPassed: 0, checkpoints: [], receipts: [], campaignXp: 0 };

export function frontSchoolUrl({ href = globalThis.location?.href, integrated = globalThis.BAT_RPG === true, lessonId, step } = {}) {
  const url = integrated && href ? new URL('../front/', href) : new URL('http://127.0.0.1:8769/site/front/');
  if (lessonId) url.searchParams.set('lesson', lessonId);
  if (step === 'practice' || step === 'report') url.hash = step;
  return url.href;
}

export function deriveEngineeringCheckpoints({ course, progress, core, learningState } = {}) {
  const available = !!(course?.courseId === 'frontend-zero-middle' && Array.isArray(course.assignments) && Array.isArray(course.lessons) && progress && typeof core?.reportPassed === 'function');
  const rewards = Object.values(learningState?.rewards || {});
  const checkpoints = available ? course.assignments.map(assignment => {
    const lesson = course.lessons.find(item => item.assignmentId === assignment.id);
    const report = progress.reports?.[assignment.id];
    let passed = false;
    try { passed = core.reportPassed(report, course.assignments, assignment.id) === true; } catch { /* An unavailable check is never a confirmed result. */ }
    return { assignmentId: assignment.id, revision: assignment.revision, title: assignment.title, lessonId: lesson?.id || null, passed,
      evidenceKind: passed ? report?.mode === 'student' ? 'student-report' : 'legacy-report' : 'none',
      generatedAt: passed ? report.generatedAt : null,
      historicalOnly: !passed && rewards.some(receipt => receipt.assignmentId === assignment.id) };
  }) : [];
  const receipts = LEARNING_CASES.map(item => {
    const checkpoint = checkpoints.find(entry => entry.assignmentId === item.assignmentId);
    const saved = rewards.filter(receipt => receipt.assignmentId === item.assignmentId);
    return { caseId: item.id, title: item.title, assignmentId: item.assignmentId, saved: saved.length,
      currentPassed: checkpoint?.passed === true, evidenceKind: checkpoint?.evidenceKind || 'none', historicalOnly: saved.length > 0 && !checkpoint?.passed };
  });
  return { available, total: checkpoints.length, passed: checkpoints.filter(item => item.passed).length, legacyPassed: checkpoints.filter(item => item.evidenceKind === 'legacy-report').length, checkpoints, receipts, campaignXp: rewards.length * 20 };
}

export function renderEngineeringCheckpoints(value = summary) {
  const recent = value.checkpoints.filter(item => item.passed).sort((a, b) => Date.parse(b.generatedAt) - Date.parse(a.generatedAt)).slice(0, 3);
  const next = value.checkpoints.find(item => !item.passed && item.lessonId);
  const receiptCount = value.receipts.reduce((count, item) => count + item.saved, 0);
  return `<section class="engineering-checkpoints panel" aria-labelledby="engineering-title"><div class="engineering-heading"><div><p class="eyebrow">Фронт · инженерная практика</p><h2 id="engineering-title">Проверенные работы</h2><p>Учись в школе. Возвращайся к результатам проверок в личном деле.</p></div>${value.available ? `<p class="engineering-count"><strong>${value.passed} <span>/ ${value.total}</span></strong><small>отчётов зачтено BAT</small></p>` : ''}</div>
    ${value.available ? recent.length ? `<ul class="engineering-results">${recent.map(item => `<li><span>${escape(item.title)}</span><small>${item.evidenceKind === 'legacy-report' ? 'Зачтено · режим старого отчёта не указан' : 'Отчёт прошёл проверку BAT'}</small>${item.lessonId ? `<a class="text-button" href="${escape(frontSchoolUrl({ lessonId: item.lessonId, step: 'report' }))}">Результат проверки ↗</a>` : ''}</li>`).join('')}</ul>` : '<p class="quiet-note">Подтверждённых отчётов пока нет. Прочитанный урок и отметка о попытке отдельно от зачёта лабораторной.</p>' : '<p class="quiet-note">Открой локальную школу, чтобы видеть результаты BAT на этом ПК. Сейчас прохождение не подтверждено.</p>'}
    <div class="engineering-actions"><a class="button" href="${escape(frontSchoolUrl())}">Открыть Фронт</a>${next ? `<a class="text-button" href="${escape(frontSchoolUrl({ lessonId: next.lessonId, step: 'practice' }))}">Следующая лабораторная: ${escape(next.title)}</a>` : ''}</div>
    ${value.legacyPassed ? `<p class="quiet-note">У ${value.legacyPassed} зачтённых отчётов не указан режим запуска. Самостоятельность из этих отметок не следует.</p>` : ''}
    ${receiptCount ? `<details class="engineering-receipts"><summary>Сохранённые награды прежних дел · ${receiptCount}</summary><ul>${value.receipts.filter(item => item.saved).map(item => `<li><span>${escape(item.title)}</span><small>${item.currentPassed ? item.evidenceKind === 'legacy-report' ? 'Текущий отчёт зачтён; режим не указан' : 'Текущий отчёт подтверждён BAT' : 'Прежняя награда; текущий зачёт не подтверждён'}</small></li>`).join('')}</ul><p class="quiet-note">${value.campaignXp} XP прежней учебной кампании учитываются отдельно от личной практики. Награда в копии не подтверждает текущий результат.</p></details>` : ''}
  </section>`;
}

export function setupEngineeringCheckpoints({ redraw, isVisible = () => true, view = globalThis.window } = {}) {
  if (!view?.BAT_RPG) return { sync: async () => {}, dispose() {} };
  const store = createLearningStore({ storage: { getItem: key => view.localStorage.getItem(key), setItem: (key, value) => view.localStorage.setItem(key, value) }, locks: view.navigator?.locks, eventTarget: view });
  let running = null, requested = false, disposed = false, fingerprint = '';
  const context = () => ({ course: view.BAT_FRONTEND, progress: view.BAT_FRONTEND_STORE?.read(), core: view.BAT_FRONTEND_CORE });
  function refresh(current) {
    const next = deriveEngineeringCheckpoints({ ...current, learningState: store.read().state });
    const key = JSON.stringify(next);
    if (key === fingerprint) return;
    summary = next; fingerprint = key;
    if (!disposed && isVisible()) redraw?.();
  }
  function sync() {
    requested = true;
    if (disposed) return Promise.resolve();
    if (running) return running;
    running = (async () => {
      try {
        while (requested && !disposed) {
          requested = false;
          await view.BAT_FRONTEND_STORE?.ready();
          if (disposed) break;
          const current = context();
          await store.syncBAT(current);
          refresh(current);
        }
      } catch { refresh({}); }
      finally { running = null; }
    })();
    return running;
  }
  const onChange = () => { sync(); };
  const onStorage = event => { if (event.key === BAT_KEY || event.key === LEARNING_KEY || event.key === null) onChange(); };
  view.document.addEventListener('bat-local-change', onChange);
  view.addEventListener('storage', onStorage);
  view.addEventListener('focus', onChange);
  view.addEventListener('pageshow', onChange);
  sync();
  return { sync, dispose() { disposed = true; store.dispose(); view.document.removeEventListener('bat-local-change', onChange); view.removeEventListener('storage', onStorage); view.removeEventListener('focus', onChange); view.removeEventListener('pageshow', onChange); } };
}
