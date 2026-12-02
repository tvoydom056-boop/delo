import { SKILLS, ROUTES, skillXp, activeChapters, routeChapter, chapterProgress, tasksForDay, isCompleted } from './state.mjs';
import { escape, dateLabel, quietMode, renderPathContext } from './profile-ui.mjs';

const coverSubjects = { attention: 'focus', communication: 'explanation', craft: 'writing', body: 'movement' };
const nodeSubjects = ['remove-distraction', 'focus-timer', 'save-result'];
const stateLabels = { done: 'Есть результат', available: 'Доступно', locked: 'Впереди' };
const sprite = (family, subject) => `./assets/sprites/${family}__${subject}__v001.png`;

function taskNode(task, records, available, index = 0) {
  return {
    id: `task:${task.id}`, title: task.title, task, records,
    status: records.length ? 'done' : available ? 'available' : 'locked',
    image: sprite('node', nodeSubjects[index % nodeSubjects.length]),
    description: 'Выбери один результат для этой сессии. После практики сохрани выполненное действие и короткое наблюдение.',
  };
}

function renderNode(node, selected) {
  const selectedNode = node.id && node.id === selected?.id;
  return `<button type="button" class="dev-node" ${node.id ? `data-action="development-node" data-node="${escape(node.id)}" data-focus="development-${escape(node.id)}" aria-pressed="${!!selectedNode}"` : 'disabled'} data-state="${node.status}"><img src="${node.image}" alt="" width="1254" height="1254"><span class="dev-node-copy"><strong>${escape(node.title)}</strong><span class="dev-node-state"><span aria-hidden="true">${node.status === 'done' ? '✓' : node.status === 'available' ? '□' : '·'}</span>${stateLabels[node.status]}${selectedNode ? '<span class="dev-selected-label">Выбрано</span>' : ''}</span></span></button>`;
}

function renderTaskActions(state, node, route, todayIds) {
  const task = node.task, completedToday = isCompleted(state, task.id);
  const ownChapter = task.chapterId ? state.chapters.find(item => item.id === task.chapterId) : null;
  const availableToday = todayIds.has(task.id) && (!task.chapterId || ownChapter && !ownChapter.review && !ownChapter.archivedAt);
  const last = node.records.at(-1);
  return `${availableToday ? `<button class="button" type="button" data-action="development-practice" data-task="${escape(task.id)}" ${completedToday ? 'disabled' : ''}>${completedToday ? 'Сегодня выполнено' : node.records.length ? 'Повторить практику' : 'Начать практику'}</button><button class="dev-text-button" type="button" data-action="development-complete" data-task="${escape(task.id)}" ${completedToday ? 'disabled' : ''}>Записать выполненное</button>` : `<p class="dev-action-note">${last ? 'Это выполнение сохранено в истории главы.' : 'Практика откроется после исходной пробы активной главы.'}</p>`}${last ? `<button class="dev-text-button" type="button" data-action="practice-day" data-route="${escape(task.routeId || '')}" data-day="${escape(last.day)}">Результат за ${dateLabel(last.day)}</button>` : ''}`;
}

function renderStageAction(node, chapter, progress, route, state) {
  if (!chapter) return `<button class="button" type="button" data-action="start-chapter" data-route="${escape(route.id)}" ${activeChapters(state).length >= 2 ? 'disabled' : ''}>Начать главу</button>`;
  if (node.id === 'baseline') return `<button class="button" type="button" data-action="${progress.baseline ? 'view-attempt' : 'open-attempt'}" ${progress.baseline ? `data-attempt="${escape(progress.baseline.id)}"` : `data-chapter="${escape(chapter.id)}" data-stage="baseline"`}>${progress.baseline ? 'Открыть исходную работу' : 'Записать исходную работу'}</button>`;
  if (node.id === 'repeat') return `<button class="button" type="button" data-action="${progress.repeat ? 'view-attempt' : 'open-attempt'}" ${progress.repeat ? `data-attempt="${escape(progress.repeat.id)}"` : `data-chapter="${escape(chapter.id)}" data-stage="repeat" ${progress.nextStep !== 'repeat' ? 'disabled' : ''}`}>${progress.repeat ? 'Открыть повторную работу' : 'Записать повторную работу'}</button>`;
  return `<button class="button" type="button" data-action="${chapter.review ? 'view-review' : 'finish-chapter'}" data-chapter="${escape(chapter.id)}" ${!chapter.review && progress.nextStep !== 'review' ? 'disabled' : ''}>${chapter.review ? 'Читать разбор' : 'Разобрать главу'}</button>`;
}

function renderInspector(state, skill, route, chapter, progress, node, todayIds) {
  if (!node) return `<aside class="development-inspector dev-inspector" aria-label="Выбранная практика"><p class="dev-eyebrow">${escape(skill.name)} · личный ритм</p><h2>Начать с обычного дела</h2><p class="dev-description">Добавь движение, прогулку или перерыв в своём ритме.</p><button class="button" type="button" data-action="add-task" data-skill="${skill.id}">Добавить практику</button></aside>`;
  const last = node.records?.at(-1);
  const note = last ? state.journal.find(entry => entry.completionKey === `${last.day}:${last.taskId}`)?.note : '';
  const condition = !chapter && route && activeChapters(state).length >= 2 ? 'Уже открыты две главы. Заверши или архивируй одну из них, чтобы начать эту.' : node.status !== 'locked' || !chapter ? node.description : node.task ? 'Сначала сохрани исходную работу этой главы. После неё откроются связанные практики.' : node.id === 'repeat' ? `Для повторной работы нужны исходная работа и три связанных выполнения. Сейчас выполнений: ${progress.practiceCount} / 3.` : 'Для разбора нужны исходная работа, три связанных выполнения и повторная работа.';
  return `<aside class="development-inspector dev-inspector" aria-label="Выбранная практика"><p class="dev-eyebrow">${node.task ? 'Практика' : 'Этап главы'} · ${escape(skill.name)}</p><h2>${escape(node.title)}</h2><span class="dev-status" data-state="${node.status}">${stateLabels[node.status]}</span><p class="dev-description">${escape(condition)}</p><div class="dev-inspector-actions">${node.task ? renderTaskActions(state, node, route, todayIds) : renderStageAction(node, chapter, progress, route, state)}</div><details class="ui-disclosure dev-selection-details"><summary>Сведения и условия ${node.task ? 'практики' : 'этапа'}</summary><dl class="dev-facts">${node.task ? `<div><dt>План</dt><dd>${node.task.minutes} мин</dd></div><div><dt>${node.task.chapterId ? 'В главе' : 'Выполнений'}</dt><dd>${node.records.length} сохранённых выполнений</dd></div>${!quietMode(state) ? `<div data-game-counter><dt>За действие</dt><dd>+${node.task.xp} XP</dd></div>` : ''}` : `<div><dt>Маршрут</dt><dd>${escape(route.name)}</dd></div><div><dt>Результат</dt><dd>${escape(route.outcome)}</dd></div>${progress ? `<div><dt>Практики</dt><dd>${progress.practiceCount} / 3 выполнений после исходной работы</dd></div>` : ''}`}</dl>${note ? `<blockquote class="dev-result-note">${escape(note)}</blockquote>` : ''}<p class="dev-footnote">${node.task ? 'Время и результат записываешь ты. Открытие таймера не начисляет опыт.' : 'Сохраняются работа, условия помощи и твоя оценка результата.'}</p></details>${chapter ? `<button class="dev-text-button" type="button" data-action="chapter-note" data-chapter="${escape(chapter.id)}">Записать наблюдение о главе</button>` : ''}</aside>`;
}

function renderPersonalTasks(state, skill, tasks, graphIds, selected) {
  const personal = tasks.filter(task => !graphIds.has(task.id));
  const rows = personal.slice(0, 5).map(task => {
    const historical = task.chapterId && state.chapters.some(chapter => chapter.id === task.chapterId && (chapter.review || chapter.archivedAt));
    const completedToday = isCompleted(state, task.id);
    return `<button class="dev-personal-task" type="button" data-action="development-node" data-node="task:${escape(task.id)}" data-focus="development-task:${escape(task.id)}" aria-pressed="${selected?.id === `task:${task.id}`}"><span class="dev-personal-mark" aria-hidden="true">${historical || completedToday ? '✓' : '□'}</span><span><strong>${escape(task.title)}</strong><small>${task.minutes} мин · ${historical ? 'История главы · повторение недоступно' : completedToday ? 'Сегодня выполнено' : 'Доступно сегодня'}</small></span></button>`;
  }).join('');
  return `<section class="dev-personal" aria-labelledby="dev-personal-title"><div class="dev-subheading"><h3 id="dev-personal-title">${skill.id === 'body' ? 'Твои практики сегодня' : 'Другие задания сегодня'}</h3><button class="dev-text-button" type="button" data-action="add-task" data-skill="${skill.id}">Своё задание</button></div>${personal.length ? `<div class="dev-personal-list">${rows}</div>${personal.length > 5 ? `<button class="dev-text-button" type="button" data-action="navigate" data-page="home">Все задания сегодня: ${personal.length}</button>` : ''}` : `<p class="dev-empty-note">${skill.id === 'body' ? 'Пока нет личных практик. Добавь небольшой шаг в своём ритме.' : 'Отдельных заданий пока нет. Можно добавить своё действие к этому навыку.'}</p>`}</section>`;
}

export function renderDevelopmentView(state, ui, icon, selectedSkill = 'attention') {
  const explicitBody = ui.routeId === null && selectedSkill === 'body';
  const route = explicitBody ? null : ROUTES.find(item => item.id === ui.routeId) || ROUTES.find(item => item.skillId === selectedSkill) || ROUTES[0];
  const skill = SKILLS.find(item => item.id === (route?.skillId || 'body'));
  const chapter = route ? routeChapter(state, route.id) : null;
  const progress = chapter ? chapterProgress(state, chapter) : null;
  const tasks = tasksForDay(state).filter(task => task.skillId === skill.id);
  const todayIds = new Set(tasks.map(task => task.id));
  const chapterTasks = chapter ? route.practiceTasks.map((title, index) => {
    const taskId = `${chapter.id}:practice:${index + 1}`;
    const task = state.tasks.find(item => item.id === taskId);
    const record = progress.practices.find(item => item.taskId === taskId);
    return task || record && { id: record.taskId, title: record.title, skillId: record.skillId, minutes: record.plannedMinutes, xp: record.xp, chapterId: record.chapterId, routeId: record.routeId };
  }).filter(Boolean) : [];
  const graphIds = new Set(chapterTasks.map(task => task.id));
  const stages = route ? [
    { label: 'Исходная точка', nodes: [{ id: 'baseline', title: 'Исходная работа', status: progress?.steps[0].status || 'locked', image: sprite('node', 'choose-one-task'), description: progress?.steps[0].description || 'Начни главу, чтобы сохранить первую работу и затем сравнить её с повторной.' }] },
    { label: 'Практики', nodes: route.practiceTasks.map((title, index) => {
      const task = chapterTasks.find(item => item.id === `${chapter?.id}:practice:${index + 1}`);
      return task ? taskNode(task, progress.practices.filter(entry => entry.taskId === task.id), todayIds.has(task.id), index) : { id: null, title, status: 'locked', image: sprite('node', nodeSubjects[index]), description: '' };
    }) },
    { label: 'Повторная работа', nodes: [
      { id: 'repeat', title: 'Повторная работа', status: progress?.steps[2].status || 'locked', image: sprite('node', 'save-result'), description: progress?.steps[2].description || 'Другая задача по тем же критериям. Откроется после трёх связанных выполнений.' },
    ] },
    { label: 'Разбор', nodes: [
      { id: 'review', title: 'Разбор главы', status: progress?.steps[3].status || 'locked', image: sprite('detail', 'city-window'), description: progress?.steps[3].description || 'Сопоставь работы, запиши вывод и следующий маленький шаг.' },
    ] },
  ] : [];
  const graphNodes = stages.flatMap(stage => stage.nodes);
  const extraNodes = tasks.filter(task => !graphIds.has(task.id)).map(task => taskNode(task, task.chapterId ? chapterProgress(state, task.chapterId).practices.filter(entry => entry.taskId === task.id) : state.completions.filter(entry => entry.taskId === task.id), true));
  const nodes = [...graphNodes, ...extraNodes];
  const selected = nodes.find(node => node.id && node.id === ui.developmentNode) || graphNodes.find(node => node.status === 'available' && node.id) || graphNodes.find(node => node.id === (progress?.complete ? 'review' : 'baseline')) || extraNodes[0] || null;
  const related = route ? ROUTES.filter(item => item.skillId === skill.id) : [];
  return `<section class="development-screen" aria-label="Развитие навыков"><div class="dev-skill-strip" aria-label="Выбрать навык">${SKILLS.map(item => `<button class="dev-skill-tab" type="button" data-action="development-skill" data-skill="${item.id}" data-focus="development-skill-${item.id}" aria-pressed="${item.id === skill.id}"><span class="dev-skill-image"><img src="${sprite('skill_cover', coverSubjects[item.id])}" alt="" width="2172" height="724"></span><span class="dev-skill-caption"><strong>${escape(item.name)}</strong><span data-game-counter>${skillXp(state, item.id)} XP</span></span></button>`).join('')}</div><div class="dev-workspace">${renderInspector(state, skill, route, chapter, progress, selected, todayIds)}<div class="dev-main"><header class="dev-section-head"><div><p class="dev-eyebrow">${route ? escape(route.name) : 'Личная практика'}</p><h2>${escape(skill.name)}</h2></div><div class="dev-progress">${progress ? `<strong>${progress.completedCount} / 4 этапа главы</strong><span>${progress.practiceCount} / 3 связанных выполнений</span>` : `<span>${route ? 'Место для первой главы' : 'Движение и перерывы'}</span>`}</div></header>${related.length > 1 ? `<div class="dev-route-switch" aria-label="Маршруты навыка">${related.map(item => `<button type="button" data-action="select-route" data-route="${item.id}" aria-pressed="${item.id === route.id}">${escape(item.name)}</button>`).join('')}</div>` : ''}${route ? `<details class="ui-disclosure dev-tree-disclosure" ${ui.developmentNode ? 'open' : ''}><summary>Этапы главы и условия</summary><div class="dev-tree"><div class="dev-tree-columns">${stages.map(stage => `<section class="dev-stage"><h3 class="dev-stage-label">${stage.label}</h3><div class="dev-stage-list">${stage.nodes.map(node => renderNode(node, selected)).join('')}</div></section>`).join('')}</div></div><p class="dev-tree-note">Исходная работа → три связанных выполнения → повторная работа → разбор. Одну практику можно повторять в разные дни. Выбери любой этап, чтобы посмотреть его условия.</p></details>` : ''}${renderPersonalTasks(state, skill, tasks, graphIds, selected)}</div></div>${route ? `<details class="ui-disclosure dev-path-context"><summary>История, условия и управление главой</summary>${renderPathContext(state, { ...ui, routeId: route.id }, icon)}</details>` : ''}</section>`;
}

