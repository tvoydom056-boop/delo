import { LIFE_SPHERES, LIFE_INTERESTS } from './life-catalog.mjs';
import { initialLife, lifeSphere, lifeInterests, lifeGoal } from './life-core.mjs';
import { CHARACTER_SKILLS } from './character-catalog.mjs';
import { initialCharacter, characterModel, characterSummary, characterProgress } from './character-core.mjs';
import { journeyStrength } from './journey-core.mjs';
import { assessmentActiveRun } from './assessment-core.mjs';
import { escape, dateLabel, safeLink } from './profile-ui.mjs';
import { renderProjectDetails } from './projects-ui.mjs';
import { dayKey } from './state.mjs';

const lifeOf = state => state.life || initialLife();
const characterOf = state => characterModel(state);
const conversationRating = rating => rating?.source !== 'test' && rating?.origin === 'conversation';
const ratingSource = rating => rating?.source === 'test' ? 'По анкете' : conversationRating(rating) ? 'Гипотеза по беседе' : 'Самооценка';
const modeNames = { unselected: 'Режим не выбран', focus: 'Фокус', support: 'Поддержка', later: 'Позже' };
const score = value => value === null || value === undefined ? '—' : String(value).replace('.', ',');
const skillName = id => CHARACTER_SKILLS.find(skill => skill.id === id)?.name || 'Навык';
const fieldOptions = (items, selected) => items.map(([value, label]) => `<option value="${escape(value)}"${String(value) === String(selected ?? '') ? ' selected' : ''}>${escape(label)}</option>`).join('');
const scaleOptions = (selected, empty = 'Пока не оцениваю', max = 10) => fieldOptions([['', empty], ...Array.from({ length: max + 1 }, (_, number) => [number, String(number)])], selected);
const interestOptions = selected => fieldOptions([['', 'Пока не знаю'], [1, '1 — не тянет'], [2, '2 — скорее неинтересно'], [3, '3 — интересно попробовать'], [4, '4 — заметно привлекает'], [5, '5 — хочется этим заниматься']], selected);
const importanceOptions = selected => fieldOptions([['', 'Пока не выбираю'], [1, '1 — небольшое значение сейчас'], [2, '2 — полезно учитывать'], [3, '3 — важно'], [4, '4 — очень важно'], [5, '5 — один из главных приоритетов']], selected);

function dataAttributes(data) {
  return Object.entries(data).map(([key, value]) => ` data-${key}="${escape(value)}"`).join('');
}

function button(label, action, data = {}, secondary = false, extra = '') {
  const identity = Object.values(data).filter(value => value !== '' && value !== null).join('-') || 'open';
  return `<button type="button" class="button${secondary ? ' secondary' : ''}" data-action="${action}"${dataAttributes(data)} data-focus="${escape(`${action}-${identity}`)}" ${extra}>${escape(label)}</button>`;
}

const spheres = state => LIFE_SPHERES.map(item => lifeSphere(state, item.id));
const selectedSphere = (state, ui) => spheres(state).find(item => item.id === ui?.lifeSphere) || spheres(state).find(item => item.id === lifeOf(state).focus?.sphereId) || lifeSphere(state, 'work');
const activeProjects = state => (state.projects || []).filter(project => project.status === 'active');

function point(radius, degrees) {
  const angle = degrees * Math.PI / 180;
  return [360 + Math.cos(angle) * radius, 320 + Math.sin(angle) * radius].map(value => Math.round(value * 100) / 100);
}

function wedge(radius, start, end) {
  if (radius <= 0) return '';
  const from = point(radius, start), to = point(radius, end);
  return `M360 320L${from[0]} ${from[1]}A${radius} ${radius} 0 0 1 ${to[0]} ${to[1]}Z`;
}

function arc(radius, start, end) {
  const from = point(radius, start), to = point(radius, end);
  return `M${from[0]} ${from[1]}A${radius} ${radius} 0 0 1 ${to[0]} ${to[1]}`;
}

function wheelLabel(name, index) {
  const slots = [[240, 0, 240, 80], [540, 64, 172, 128], [584, 256, 128, 128], [540, 448, 172, 128], [240, 560, 240, 80], [8, 448, 172, 128], [8, 256, 128, 128], [8, 64, 172, 128]];
  const [x, y, width, height] = slots[index];
  return `<foreignObject class="life-wheel-label${index % 4 === 0 ? ' life-wheel-label-pole' : ''}" x="${x}" y="${y}" width="${width}" height="${height}" pointer-events="none"><div xmlns="http://www.w3.org/1999/xhtml" title="${escape(name)}"><span class="life-wheel-number">${index + 1}</span><span class="life-wheel-name">${escape(name)}</span></div></foreignObject>`;
}

function renderWheel(state, selected) {
  const areas = spheres(state), life = lifeOf(state), radius = 208;
  const sectorShapes = areas.map((area, index) => {
    const middle = -90 + index * 45, start = middle - 22.5, end = middle + 22.5, isSelected = area.id === selected.id;
    const current = area.score !== null && area.score > 0 ? `<path class="life-wheel-value" d="${wedge(area.score / 10 * radius, start, end)}" fill="${area.color}" fill-opacity=".72"/>` : '';
    return `<g><path d="${wedge(radius, start, end)}" fill="${isSelected ? '#36413b' : '#242c28'}"/><path d="${wedge(radius, start, end)}" fill="${area.score === null ? 'url(#life-wheel-unknown)' : 'none'}"/>${current}${isSelected && area.score !== null && area.score > 0 ? `<path class="life-wheel-selection" d="${wedge(area.score * radius / 10, start, end)}" fill="none" stroke="#ede5d3" stroke-width="2"/>` : ''}${life.focus?.sphereId === area.id ? `<path d="${arc(radius + 12, start + 2, end - 2)}" fill="none" stroke="${area.color}" stroke-width="7"/>` : ''}${Array.from({ length: 10 }, (_, step) => {
      const value = 10 - step;
      return `<g class="life-wheel-band"><path class="life-wheel-hit" d="${wedge(value === 10 ? radius + 13 : (value + .5) * radius / 10, start, end)}" fill="transparent" data-action="life-wheel-rate" data-sphere="${area.id}" data-value="${value}"><title>${escape(area.name)} · ${value} из 10</title></path><path class="life-wheel-preview" d="${wedge(value * radius / 10, start, end)}" fill="${area.color}" fill-opacity=".35" stroke="${area.color}" stroke-width="2" pointer-events="none"/></g>`;
    }).join('')}${wheelLabel(area.name, index)}</g>`;
  }).join('');
  return `<div class="life-wheel-panel"><svg class="life-wheel-svg" viewBox="0 0 720 640" aria-hidden="true" focusable="false"><defs><pattern id="life-wheel-unknown" width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><path d="M0 0V11" stroke="#b8c0b4" stroke-width="2" opacity=".16"/></pattern></defs><g>${sectorShapes}</g><circle class="life-wheel-hit life-wheel-zero" cx="360" cy="320" r="10.4" fill="transparent" data-action="life-wheel-rate" data-sphere="${selected.id}" data-value="0"><title>${escape(selected.name)} · 0 из 10</title></circle><g class="life-wheel-rings" pointer-events="none">${Array.from({ length: 10 }, (_, index) => `<circle cx="360" cy="320" r="${(index + 1) * radius / 10}" class="${index === 4 || index === 9 ? 'major' : ''}"/>`).join('')}${areas.map((_, index) => { const [x, y] = point(radius, -112.5 + index * 45); return `<path d="M360 320L${x} ${y}"/>`; }).join('')}<path class="life-wheel-axis" d="M360 320V112"/></g><g class="life-wheel-scale" pointer-events="none">${[0, 5, 10].map(value => `<text x="360" y="${320 - radius * value / 10}" text-anchor="middle" dominant-baseline="central"${value === 0 ? ` class="life-wheel-zero-label" pointer-events="all" data-action="life-wheel-rate" data-sphere="${selected.id}" data-value="0"` : ''}>${value}</text>`).join('')}</g></svg><div class="life-wheel-key"><span><i class="life-key-current"></i> Оценка</span><span><i class="life-key-unknown"></i> Нет оценки</span></div><p class="life-wheel-caption">Нажми на сектор и деление — оценка сохранится сразу.</p><div class="life-sphere-buttons" aria-label="Выбрать сферу жизни">${areas.map((area, index) => `<button type="button" class="life-sphere-button${area.id === selected.id ? ' selected' : ''}" style="--life-area:${area.color}" data-action="life-select" data-sphere="${area.id}" data-focus="life-select-${area.id}" aria-pressed="${area.id === selected.id}" aria-label="${escape(area.name)}. Оценка: ${area.score === null ? 'не выбрана' : `${area.score} из 10`}.${life.focus?.sphereId === area.id ? ' В фокусе.' : ''}"><strong><span class="life-sphere-number" aria-hidden="true">${index + 1}</span>${escape(area.name)}</strong><span>${area.score === null ? 'Без оценки' : `${area.score} / 10`}</span>${life.focus?.sphereId === area.id ? '<small>В фокусе</small>' : ''}</button>`).join('')}</div></div>`;
}

function renderGoal(state, area) {
  const goal = lifeGoal(state, area.id), project = goal.project, task = goal.nextTask, latest = goal.latestResult;
  if (!project) return `<section class="life-goal" id="life-current-goal" tabindex="-1"><p class="life-eyebrow">От сферы к действию</p><h3>Какая цель важна сейчас?</h3><p>Выбери один результат в сфере «${escape(area.name)}». Можно связать уже существующее дело.</p>${button('Создать цель', 'life-create-goal', { sphere: area.id })}${button('Выбрать существующую', 'life-link-project', { sphere: area.id }, true)}</section>`;
  return `<section class="life-goal" id="life-current-goal" tabindex="-1"><div class="life-goal-heading"><p class="life-eyebrow">Цель в этой сфере</p><div class="inline-actions">${button('Изменить цель', 'edit-project', { project: project.id }, true)}${button('Сменить', 'life-link-project', { sphere: area.id }, true)}</div></div><h3>${escape(project.title)}</h3>${project.why ? `<p class="life-goal-why">${escape(project.why)}</p>` : ''}<div class="life-done-criterion"><span>Пойму, что готово, когда</span><p>${escape(project.doneCriteria)}</p></div>${renderProjectDetails(state, project)}${task ? `<div class="life-next-step"><p class="life-eyebrow">Один ближайший шаг</p><h4>${escape(task.title)}</h4><span>${task.minutes} мин по плану · ${task.kind === 'daily' ? 'Ежедневный' : 'Разовый'}</span>${button(state.projectStepDrafts?.[task.id] ? 'Продолжить запись' : 'Записать результат', 'complete-project-step', { task: task.id })}${button('Изменить шаг', 'edit-project-step', { task: task.id }, true)}</div>` : `<div class="life-next-step"><h4>${goal.taskCount ? 'Что сделаешь следующим?' : 'С чего начнёшь?'}</h4><p>${goal.taskCount ? 'Сохранённые шаги выполнены. Можно добавить следующий или проверить готовность всей цели.' : 'Выбери небольшое действие, которое можно сделать за один подход.'}</p>${button('Добавить ближайший шаг', 'add-project-step', { project: project.id })}</div>`}${latest ? `<details class="life-latest-result"><summary>Последний сохранённый результат</summary><strong>${escape(latest.title)}</strong><small>${dateLabel(latest.completedAt)}</small>${latest.journal?.note ? `<p>${escape(latest.journal.note)}</p>` : ''}${latest.journal?.url ? safeLink(latest.journal.url) : ''}</details>` : ''}<div class="life-goal-foot"><span>Выполнено шагов: ${goal.completedCount} из ${goal.taskCount}</span>${button('Обсудить с ИИ', 'life-assistant', { sphere: area.id }, true)}</div></section>`;
}

function renderAreaInspector(state, area) {
  const life = lifeOf(state), focus = life.focus?.sphereId === area.id;
  const choices = [...Array.from({ length: 11 }, (_, value) => [value, String(value)]), [null, '—']];
  return `<aside id="life-selected-sphere" class="life-area-inspector" style="--life-area:${area.color}" aria-label="Выбранная сфера" tabindex="-1"><div class="life-area-heading"><p class="life-eyebrow">${focus ? 'Сфера в фокусе' : 'Выбранная сфера'}</p><h2>${escape(area.name)}</h2></div><div class="life-area-score"><span>Оценка</span><strong>${score(area.score)}<small> / 10</small></strong><div class="life-quick-ratings" role="group" aria-label="Выбрать оценку для сферы «${escape(area.name)}»">${choices.map(([value, label]) => `<button type="button" data-action="life-wheel-rate" data-sphere="${area.id}" data-value="${value ?? ''}" data-focus="life-rating-${area.id}-${value ?? 'unknown'}" aria-pressed="${area.score === value}" aria-label="${value === null ? 'Убрать оценку' : `${value} из 10`}"${value === null ? ' title="Без оценки"' : ''}>${label}</button>`).join('')}</div></div><div class="life-area-actions">${button('Заметки и настройки', 'life-edit-sphere', { sphere: area.id }, true)}${button(focus ? 'Настроить фокус' : 'Выбрать фокусом', 'life-open-focus', { sphere: area.id }, true)}</div>${focus && life.focus.reviewOn ? `<p class="life-review-date">Обзор: ${dateLabel(life.focus.reviewOn)}</p>` : ''}${renderGoal(state, area)}</aside>`;
}

function renderMethod() {
  return `<details class="life-method"><summary>Что показывает колесо</summary><p>Это твоя удовлетворённость текущей ситуацией. Важность сферы, способности и использованные навыки — отдельные вещи. «Здоровье» здесь тоже означает твою субъективную оценку, а не медицинское измерение.</p><p>Круг не обязан быть ровным, а оценки не обязаны стремиться к десяти. Можно выбрать одну сферу для внимания, другую поддерживать, к третьей вернуться позже. Неизвестное остаётся без оценки.</p><p>Снимок сохраняет оценки и названия на выбранную дату для личного сравнения. Он не начисляет XP и не даёт общего процента развития.</p><a href="https://capd.mit.edu/resources/career-toy-chest/" target="_blank" rel="noopener noreferrer">MIT CAPD · упражнение Wheel of Life</a></details>`;
}

export function renderLifeHome(state, ui = {}) {
  const life = lifeOf(state), area = selectedSphere(state, ui), focus = life.focus ? lifeSphere(state, life.focus.sphereId) : null;
  return `<section class="life-home" aria-labelledby="life-title"><header class="life-intro"><div><p class="life-eyebrow">Твоя жизнь · твой текущий этап</p><h2 id="life-title">Сферы жизни</h2><p>Что тебя устраивает сейчас, чего хочется и какой небольшой шаг имеет смысл сделать.</p></div><div class="life-intro-actions">${button('Мой портрет', 'life-open-portrait', {}, true)}${button('Сохранить снимок', 'life-snapshot', {}, true)}</div></header><div class="life-focus-strip"><div><span>${focus ? 'Сейчас в фокусе' : 'Фокус пока не выбран'}</span><strong>${focus ? escape(focus.name) : 'Начни с одной важной сферы'}</strong></div>${button(focus ? 'Изменить фокус' : 'Выбрать фокус', 'life-open-focus', { sphere: focus?.id || area.id }, true)}<a href="#life-current-goal" class="life-step-jump">К ближайшему шагу</a></div><div class="life-main-grid">${renderWheel(state, area)}${renderAreaInspector(state, area)}</div>${life.snapshots.length ? `<details class="life-snapshots"><summary>Мои снимки · ${life.snapshots.length}</summary><div>${[...life.snapshots].reverse().slice(0, 12).map(snapshot => `<article><strong>${dateLabel(snapshot.day)}</strong><p>${snapshot.areas.map(item => `${escape(item.name)}: ${score(item.score)}`).join(' · ')}</p>${snapshot.focusSphere ? `<span>Фокус: ${escape(snapshot.areas.find(item => item.id === snapshot.focusSphere)?.name || snapshot.focusSphere)}</span>` : ''}</article>`).join('')}</div></details>` : ''}${renderMethod()}</section>`;
}

const interestGlyphs = {
  hands: '<path d="m5 19 6-6M14 4a5 5 0 0 0-2 7l1 1a5 5 0 0 0 7-2l-4 1-3-3ZM3 21l3-3"/>',
  research: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6M10 7v6"/>',
  creative: '<path d="m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z"/>',
  social: '<circle cx="8" cy="7" r="3"/><circle cx="17" cy="7" r="3"/><path d="M2 21v-4a6 6 0 0 1 12 0v4M14 12a6 6 0 0 1 8 5v4"/>',
  enterprise: '<path d="M4 20V9l8-6 8 6v11ZM8 20v-7h8v7M3 9l9-7 9 7"/>',
  organize: '<path d="M5 3h14v19H5ZM9 7h6M9 12h6M9 17h6M2 7h3M2 12h3M2 17h3"/>',
};
const interestGlyph = id => `<svg viewBox="0 0 24 24" aria-hidden="true">${interestGlyphs[id] || interestGlyphs.creative}</svg>`;

function hypothesisSource(state, source) {
  if (source.type === 'answer') return `Ответ ${source.id}`;
  if (source.type === 'rating') return `${ratingSource(characterOf(state).ratings[source.id])}: «${skillName(source.id)}»`;
  if (source.type === 'test') return `Завершённый тест: ${source.id}`;
  if (source.type === 'assessment') return `Внешний результат «${characterOf(state).assessments.find(item => item.id === source.id)?.title || source.id}»`;
  return `Запись журнала${state.journal?.find(item => item.id === source.id)?.note ? `: ${state.journal.find(item => item.id === source.id).note.slice(0, 160)}` : ''}`;
}

function renderStrongSides(state, summary) {
  const character = characterOf(state);
  const activeGameRun = assessmentActiveRun(state, 'game-skills');
  const gameRun = activeGameRun || [...(state.assessments?.runs || [])].reverse().find(run => run.instrumentId === 'game-skills' && run.completedAt);
  const emptyProfileCopy = activeGameRun ? 'Пока нет навыков с высокой игровой оценкой. Это не означает отсутствие способностей.' : gameRun ? 'Сохранён результат теста навыков. Можно открыть его или проверить себя на небольшом деле.' : 'Опоры можно заметить по своим оценкам и результатам практики. Тест — ещё один способ их поискать.';
  const practiced = CHARACTER_SKILLS.map(skill => ({ skill, progress: characterProgress(state, skill.id) })).filter(item => item.progress.count > 0).sort((a, b) => b.progress.count - a.progress.count).slice(0, 3);
  return `<section class="life-portrait-section" aria-labelledby="life-strengths-title"><div class="life-section-heading"><div><p class="life-eyebrow">Что получается</p><h2 id="life-strengths-title">Сильные стороны и основания</h2></div>${button('Разобрать с ИИ', 'life-assistant', {}, true)}</div><p class="life-section-copy">Оценки, реальные работы и гипотезы показывают разные основания. Источник указан у каждой записи.</p><div class="life-strength-grid"><article class="life-strength-kind"><span class="life-kind-label">По данным профиля</span><h3>Что выделяется в профиле</h3>${summary.strongSkills.length ? summary.strongSkills.map(item => `<div class="life-strength-entry"><strong>${escape(skillName(item.skillId))} · ${item.value}/5</strong><span>${ratingSource(character.ratings[item.skillId])}</span><details class="ui-disclosure life-strength-reason"><summary>Основание оценки</summary><p>${item.example ? escape(item.example) : 'Можно добавить пример из своей жизни.'}</p></details></div>`).join('') : `<p class="life-empty-copy">${emptyProfileCopy}</p>`}${button(gameRun ? 'Результат теста навыков' : 'Пройти тест навыков', gameRun ? 'assessment-results' : 'assessment-open', gameRun ? { run: gameRun.id } : {}, true)}</article><article class="life-strength-kind"><span class="life-kind-label">Практика</span><h3>Что уже записано</h3>${practiced.length ? practiced.map(({ skill, progress }) => `<div class="life-strength-entry"><strong>${escape(skill.name)}</strong><span>Связанных выполнений: ${progress.count}</span><p>${escape(progress.results[0].title)}</p>${progress.results[0].journal?.url ? safeLink(progress.results[0].journal.url) : ''}</div>`).join('') : '<p class="life-empty-copy">Связанных работ пока нет. После действия можно сохранить результат и указать, какой навык использовался.</p>'}<p class="life-note">Количество действий показывает практику. Само по себе оно не доказывает уровень способности.</p></article><article class="life-strength-kind"><span class="life-kind-label">Гипотеза ИИ</span><h3>Что стоит проверить</h3>${character.hypotheses.length ? character.hypotheses.slice(-3).reverse().map(item => `<div class="life-strength-entry"><strong>${escape(skillName(item.skillId))}</strong><p>${escape(item.text)}</p><small>Основание: ${escape(hypothesisSource(state, item.source))}</small></div>`).join('') : '<p class="life-empty-copy">Сохранённых гипотез пока нет.</p>'}</article></div></section>`;
}

function renderPortraitInterests(state) {
  const interests = lifeInterests(state), computed = interests.some(interest => interest.source === 'ORVIS');
  const hasConversation = !computed && interests.some(interest => interest.origin === 'conversation');
  return `<section class="life-portrait-section" aria-labelledby="life-interests-title"><div class="life-section-heading"><div><p class="life-eyebrow">К чему тянет</p><h2 id="life-interests-title">Карта интересов</h2></div>${button(computed ? 'Все результаты теста' : 'Пройти тест интересов', computed ? 'assessment-results' : 'assessment-open', computed ? { run: interests[0].runId } : {}, true)}</div><p class="life-section-copy">${computed ? 'Восемь направлений ORVIS рассчитаны по ответам. Интерес описывает привлекательность занятия; он не означает измеренную способность.' : hasConversation ? 'Часть отметок — предварительные гипотезы по беседе. Опросник рассчитает отдельный профиль интересов по твоим ответам.' : 'Пройди опросник — направления интереса рассчитаются автоматически. Прежние личные отметки сохранены отдельно.'}</p><div class="life-interest-grid">${interests.map(interest => `<article><div class="life-interest-heading"><div><h3>${escape(interest.name)}</h3><span>${interest.value === null ? computed ? 'Недостаточно ответов' : 'Пока не оцениваем' : `${computed ? 'По ORVIS' : interest.origin === 'conversation' ? 'Гипотеза по беседе' : 'Личная отметка'}: ${score(interest.value)} из 5`}</span></div></div><details class="ui-disclosure life-interest-details"><summary>Описание и пример</summary><p>${escape(interest.description)}</p>${interest.note ? `<p class="life-interest-note">${escape(interest.note)}</p>` : ''}<div class="life-interest-example"><span>Можно попробовать</span><p>${escape(interest.example)}</p></div></details>${computed ? `<p class="life-note">Ответов для шкалы: ${interest.answered} из ${interest.expected}</p>` : ''}${button(computed ? 'Почему такой результат' : 'Изменить личную отметку', computed ? 'assessment-results' : 'life-edit-interest', computed ? { run: interest.runId } : { interest: interest.id }, true)}</article>`).join('')}</div><p class="life-note">${computed ? 'Баллы — средние значения ответов по исходным шкалам ORVIS, без сравнения с нормами населения.' : hasConversation ? 'Гипотезы по беседе не являются ответами на тест. ORVIS даст отдельный профиль из восьми исходных шкал.' : 'Эти шесть прежних отметок остаются ручными. Тест ORVIS даст отдельный профиль из восьми исходных шкал.'}</p></section>`;
}

export function renderLifePortrait(state, ui = {}) {
  const summary = characterSummary(state), area = selectedSphere(state, ui), strength = journeyStrength(state);
  return `<div class="life-portrait">${renderPortraitInterests(state)}${renderStrongSides(state, summary)}<section class="life-portrait-close"><div><p class="life-eyebrow">Следующий шаг</p><h2>Где хочется применить свои опоры?</h2><p>Выбранная сфера: ${escape(area.name)}. Создай небольшую цель и выбери первое действие.</p></div>${button('Создать цель', 'journey-new-goal', { sphere: area.id, ...(strength ? { strength: strength.name, 'strength-source': strength.source } : {}) })}</section></div>`;
}

export function lifeSphereForm(state, id) {
  const area = lifeSphere(state, id) || lifeSphere(state, 'work'), stored = lifeOf(state).areas[area.id];
  const current = area.score, target = area.target;
  const choices = [...Array.from({ length: 11 }, (_, value) => [value, String(value)]), ['', 'Не знаю']];
  return `<form id="life-sphere-form" class="life-form life-sphere-form"><input type="hidden" name="sphereId" value="${area.id}">
    <fieldset class="life-rating"><legend>Оценка</legend><div class="life-rating-options">${choices.map(([value, label]) => `<label class="life-rating-option${value === '' ? ' life-rating-unknown' : ''}"><input type="radio" name="score" value="${value}"${String(current ?? '') === String(value) ? ' checked' : ''}><span>${label}</span></label>`).join('')}</div><p class="form-help">0 — совсем не устраивает · 10 — полностью устраивает</p></fieldset>
    <details class="life-sphere-details"><summary>Дополнительно</summary><label class="field"><span>Желаемая оценка</span><select name="target">${scaleOptions(target, 'Пока не выбираю')}</select></label><label class="field"><span>Название сферы</span><input name="name" maxlength="80" value="${escape(stored.name)}" placeholder="${escape(area.name)}"></label><label class="field"><span>Заметка об оценке</span><textarea name="note" rows="2" maxlength="1000">${escape(area.note)}</textarea></label><label class="field"><span>Что хочется изменить или сохранить?</span><textarea name="intent" rows="2" maxlength="1000">${escape(area.intent)}</textarea></label><label class="field"><span>Важность сейчас</span><select name="importance">${importanceOptions(area.importance)}</select></label><label class="field"><span>Как относиться к сфере?</span><select name="mode">${fieldOptions(Object.entries(modeNames).filter(([value]) => value !== 'focus'), area.mode)}</select></label></details>
    <p class="field-error" role="status"></p><button type="submit" class="button">Сохранить оценку</button></form>`;
}

export function lifeFocusForm(state, sphereId) {
  const life = lifeOf(state), area = lifeSphere(state, sphereId || life.focus?.sphereId || 'work');
  return `<form id="life-focus-form" class="life-form"><p>Выбери одну сферу, которой хочешь уделить больше внимания на этом этапе. Остальные остаются доступными, без штрафов и обязательного баланса.</p><label class="field"><span>Сфера в фокусе</span><select name="sphereId" required>${fieldOptions(spheres(state).map(item => [item.id, item.name]), area.id)}</select></label><label class="field"><span>Связанная цель, если уже есть</span><select name="projectId">${fieldOptions([['', 'Пока без конкретной цели'], ...activeProjects(state).map(project => [project.id, project.title])], life.focus?.sphereId === area.id ? life.focus.projectId : '')}</select></label><label class="field"><span>Когда вернуться к обзору?</span><input type="date" name="reviewOn" value="${escape(life.focus?.reviewOn || '')}"></label><p class="form-help">Дата помогает вернуться к выбору. Её можно изменить или оставить пустой; просрочка не отнимает прогресс.</p><p class="field-error" role="status"></p><div class="inline-actions"><button type="submit" class="button">Сохранить фокус</button>${life.focus ? '<button type="submit" class="button secondary" name="clear" value="1">Пока без фокуса</button>' : ''}</div></form>`;
}

export function lifeProjectLinkForm(state, sphereId) {
  const area = lifeSphere(state, sphereId), goal = lifeGoal(state, sphereId), projects = activeProjects(state);
  return `<form id="life-link-project-form" class="life-form"><input type="hidden" name="sphereId" value="${area.id}"><p>Какую существующую цель связать со сферой «${escape(area.name)}»?</p>${projects.length ? `<label class="field"><span>Дело</span><select name="projectId" required><option value="">Выбери цель</option>${fieldOptions(projects.map(project => [project.id, project.title]), goal.project?.id)}</select></label><p class="form-help">Шаги и результаты останутся в прежнем деле. Меняется его связь со сферой жизни.</p>` : '<p class="life-empty-form">Пока нет активных дел. Сначала создай небольшую цель в выбранной сфере.</p>'}<p class="field-error" role="status"></p><button type="submit" class="button"${projects.length ? '' : ' disabled'}>Связать цель со сферой</button>${button('Создать новую цель', 'life-create-goal', { sphere: area.id }, true)}</form>`;
}

export function lifeInterestForm(state, interestId) {
  const interest = lifeInterests(state).find(item => item.id === interestId) || lifeInterests(state)[0];
  return `<form id="life-interest-form" class="life-form"><input type="hidden" name="interestId" value="${interest.id}"><h3>${escape(interest.name)}</h3><p>${escape(interest.description)}</p><label class="field"><span>Насколько тебя привлекают такие занятия?</span><select name="value">${interestOptions(interest.value)}</select></label><label class="field"><span>Что именно хочется попробовать или что уже нравилось?</span><textarea name="note" rows="4" maxlength="1000" placeholder="Конкретное занятие, ситуация или идея">${escape(interest.note)}</textarea></label><div class="life-interest-form-example"><strong>Пример небольшой пробы</strong><p>${escape(interest.example)}</p></div><p class="form-help">Интерес и способность — разные вещи. Этот ответ не присваивает профессию и не начисляет XP.</p><p class="field-error" role="status"></p><button type="submit" class="button">Сохранить интерес</button></form>`;
}
