import { CHARACTER_ATTRIBUTES, CHARACTER_SKILLS } from './character-catalog.mjs';
import { initialCharacter, characterModel, characterSummary, characterProgress, characterEvidence, characterRecommendations } from './character-core.mjs';
import { discoveryStrength } from './discovery-core.mjs';
import { escape, dateLabel, safeLink, quietMode } from './profile-ui.mjs';
import { dayKey } from './state.mjs';

const skillById = id => CHARACTER_SKILLS.find(skill => skill.id === id);
const characterOf = state => characterModel(state);
const skillName = id => skillById(id)?.name || 'Пока не выбран';
const attributeClass = skill => `cs-${skill.attributeId}`;
const scoreText = value => typeof value === 'number' ? String(value).replace('.', ',') : '—';
const conversationRating = rating => rating?.source !== 'test' && rating?.origin === 'conversation';
const ratingSource = rating => rating?.source === 'test' ? 'По анкете' : conversationRating(rating) ? 'Гипотеза по беседе' : 'Самооценка';
const action = (label, name, skillId = '', secondary = false, extra = '') => `<button type="button" class="button${secondary ? ' secondary' : ''}" data-action="${name}"${skillId ? ` data-character-skill="${escape(skillId)}"` : ''} ${extra}>${escape(label)}</button>`;
const nextUnrated = character => CHARACTER_SKILLS.find(skill => !Object.hasOwn(character.ratings, skill.id)) || CHARACTER_SKILLS[0];
const skillOptions = (selected, empty = 'Пока не выбираю') => `<option value="">${escape(empty)}</option>${CHARACTER_ATTRIBUTES.map(attribute => `<optgroup label="${escape(attribute.name)}">${CHARACTER_SKILLS.filter(skill => skill.attributeId === attribute.id).map(skill => `<option value="${skill.id}"${selected === skill.id ? ' selected' : ''}>${escape(skill.name)}</option>`).join('')}</optgroup>`).join('')}`;

const glyphs = {
  logic: '<path d="m4 17 5-10 6 10M6 13h7M17 5v14M14 8l3-3 3 3"/>',
  encyclopedia: '<path d="M3 5h7l2 3 2-3h7v15h-7l-2 2-2-2H3ZM12 8v14M6 9h3M6 12h3M15 9h3M15 12h3"/>',
  rhetoric: '<path d="M4 5h16v11h-7l-5 5v-5H4ZM8 9h8M8 12h5"/>',
  drama: '<path d="m3 4 9 2 9-2v7c0 5-4 9-9 11-5-2-9-6-9-11ZM6 10l3 1M15 11l3-1M8 15q4 4 8 0"/>',
  conceptualization: '<path d="M8 16c0-3-4-4-4-8a8 8 0 0 1 16 0c0 4-4 5-4 8M8 17h8M9 20h6M11 23h2M12 3v8M9 7l3 4 3-4"/>',
  'visual-calculus': '<path d="m3 17 9-13 9 13ZM3 17h18M12 4v16M5 10h14M8 21h8"/><circle cx="12" cy="12" r="3"/>',
  volition: '<path d="m12 2 8 4v7c0 4-4 7-8 9-4-2-8-5-8-9V6ZM8 12l3 3 5-6"/>',
  'inland-empire': '<path d="m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z"/><circle cx="12" cy="12" r="3"/>',
  empathy: '<path d="M12 21 3 12A6 6 0 0 1 12 4a6 6 0 0 1 9 8ZM6 11h3l2-4 2 8 2-4h3"/>',
  authority: '<path d="m3 7 5 4 4-8 4 8 5-4-2 12H5ZM5 22h14"/>',
  'esprit-de-corps': '<circle cx="7" cy="6" r="3"/><circle cx="17" cy="6" r="3"/><path d="M2 20v-5a5 5 0 0 1 10 0v5M12 20v-5a5 5 0 0 1 10 0v5M7 16h10"/>',
  suggestion: '<path d="M3 12c4-7 14-7 18 0-4 7-14 7-18 0ZM12 8v8M8 4l-2-2M16 4l2-2"/><circle cx="12" cy="12" r="2"/>',
  endurance: '<path d="M3 21h18M5 21V10h4v11M10 21V4h4v17M15 21V8h4v13M8 4l4-3 4 3"/>',
  'pain-threshold': '<path d="m12 2 9 10-9 10-9-10ZM8 12h8M12 8v8M7 3 4 6M20 18l-3 3"/>',
  'physical-instrument': '<path d="m4 15 4-4 3 2 3-6 4 2 3 8-6 5H7l-4-3ZM9 5l3-3 3 3M12 2v8"/>',
  electrochemistry: '<path d="M9 2h6M10 2v7L4 20q-1 2 2 2h12q3 0 2-2L14 9V2M7 16h10M10 12h4"/>',
  shivers: '<path d="m5 2 4 5-4 5 4 5-4 5M12 2l4 5-4 5 4 5-4 5M19 2l3 5-3 5 3 5-3 5"/>',
  'half-light': '<path d="M12 2v20M12 4a8 8 0 0 1 0 16M5 5 3 3M3 12H1M5 19l-2 2M15 10l3 2-3 2"/>',
  'hand-eye-coordination': '<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/><path d="M12 1v5M12 18v5M1 12h5M18 12h5"/>',
  perception: '<path d="M2 12c5-9 15-9 20 0-5 9-15 9-20 0ZM5 4l2 2M19 4l-2 2M12 1v3"/><circle cx="12" cy="12" r="4"/>',
  'reaction-speed': '<path d="m14 1-9 13h6l-1 9 9-13h-6ZM3 5h4M17 19h4"/>',
  'savoir-faire': '<path d="M2 20h20M5 17l7-7 7 7M12 10V6M7 8l5-2 5 2M9 20l3-10 3 10"/><circle cx="12" cy="3" r="2"/>',
  interfacing: '<path d="m3 21 9-9M14 3a6 6 0 0 0-3 8l2 2a6 6 0 0 0 8-3l-5 1-3-3ZM4 18l2 2"/>',
  composure: '<path d="M5 5h14v14H5ZM8 9h8M8 15h8M12 5V2M12 22v-3M2 12h3M19 12h3"/>',
};
const glyph = skill => `<svg class="cs-glyph" viewBox="0 0 24 24" aria-hidden="true">${glyphs[skill.id] || glyphs.logic}</svg>`;

export function characterTabs(active = 'sheet') {
  return `<nav class="cs-tabs" aria-label="Разделы персонажа"><button type="button" data-action="life-open-portrait" data-focus="portrait-tab" class="${active === 'portrait' ? 'active' : ''}" aria-pressed="${active === 'portrait'}">О себе</button><button type="button" data-action="assessment-open" data-focus="assessment-tab" class="${active === 'assessments' ? 'active' : ''}" aria-pressed="${active === 'assessments'}">Опросники</button><button type="button" data-action="character-sheet" class="${active === 'sheet' ? 'active' : ''}" aria-pressed="${active === 'sheet'}">Навыки</button><button type="button" data-action="character-old-dossier" class="${active === 'dossier' ? 'active' : ''}" aria-pressed="${active === 'dossier'}">Досье и награды</button></nav>`;
}

export function renderConversationProfile(state) {
  const ratings = Object.values(state.character?.ratings || {}), interests = Object.values(state.life?.interests || {});
  if (![...ratings, ...interests].some(item => item?.origin === 'conversation')) return '';
  return `<details class="notice-panel conversation-notice" aria-label="Предварительный профиль по беседе"><summary><strong>Предварительный профиль по беседе</strong><span>Гипотезы, не результаты тестов</span></summary><p>Это гипотезы по нашей беседе. Условные баллы нужны для проверки игры и не являются результатами тестов. Неизвестные навыки и интересы оставлены без оценки; опросники ещё можно пройти.</p><div class="inline-actions">${action('Убрать гипотезы', 'clear-conversation-profile', '', true, 'data-focus="clear-conversation-profile"')}</div></details>`;
}

function ratingLabel(rating) {
  if (!rating) return 'Ещё не исследован';
  return rating.value === null ? 'Пока не знаю' : `${ratingSource(rating)}: ${rating.value} из 5`;
}

function renderSkillGroup(state, attribute, selectedId) {
  const character = characterOf(state);
  return `<section class="cs-skill-group cs-${attribute.id}" aria-labelledby="cs-group-${attribute.id}"><header><span class="cs-group-line"></span><h3 id="cs-group-${attribute.id}">${escape(attribute.name)}</h3></header><div class="cs-skill-list">${CHARACTER_SKILLS.filter(skill => skill.attributeId === attribute.id).map(skill => {
    const rating = character.ratings[skill.id], progress = characterProgress(state, skill.id), signature = character.signatureSkill === skill.id, focus = character.focusSkill === skill.id;
    return `<button type="button" class="cs-skill${selectedId === skill.id ? ' selected' : ''}${signature ? ' signature' : ''}" data-action="character-select" data-character-skill="${skill.id}" aria-pressed="${selectedId === skill.id}" aria-label="${escape(skill.name)}. ${ratingLabel(rating)}.${signature ? ' Выбран как опора.' : ''}${focus ? ' Фокус развития.' : ''}"><span class="cs-skill-mark">${glyph(skill)}</span><span class="cs-skill-name">${escape(skill.name)}</span><strong class="cs-skill-score">${scoreText(rating?.value)}</strong><span class="cs-skill-bottom"><span>${rating ? rating.value === null ? 'Пока не знаю' : conversationRating(rating) ? 'Гипотеза' : ratingSource(rating) : 'Не оценён'}</span>${signature ? '<span>Опора</span>' : focus ? '<span>Развиваю</span>' : ''}${progress.count ? `<span>Практик: ${progress.count}</span>` : ''}</span></button>`;
  }).join('')}</div></section>`;
}

function sourceLabel(state, source) {
  const character = characterOf(state);
  if (source.type === 'answer') {
    const answer = state.questionnaire?.answers?.[source.id];
    return `Ответ ${source.id}${answer?.text ? `: ${answer.text.slice(0, 180)}` : ''}`;
  }
  if (source.type === 'rating') return `${ratingSource(character.ratings[source.id])}: ${skillName(source.id)}`;
  if (source.type === 'test') return `Завершённый тест: ${source.id}`;
  if (source.type === 'assessment') return `Внешний результат: ${character.assessments.find(test => test.id === source.id)?.title || source.id}`;
  if (source.type === 'profile') return `Удачный пример из короткого профиля${state.discoveryProfile?.answers?.example?.text ? `: ${state.discoveryProfile.answers.example.text.slice(0, 180)}` : ' · исходный ответ больше не записан'}`;
  return `Запись журнала${state.journal?.find(note => note.id === source.id)?.note ? `: ${state.journal.find(note => note.id === source.id).note.slice(0, 180)}` : ` ${source.id}`}`;
}

function renderSkillEvidence(state, skill) {
  const evidence = characterEvidence(state, skill.id);
  const ownRating = evidence.manual;
  const manual = ownRating ? `<section class="cs-evidence-source"><h3 class="cs-evidence-heading">Ручная самооценка</h3><p>${ownRating.value === null ? 'Пока не знаю' : `${scoreText(ownRating.value)} из 5`}</p>${ownRating.example ? `<p>${escape(ownRating.example)}</p>` : '<p class="cs-note">Пример пока не записан.</p>'}<small>${dateLabel(ownRating.updatedAt)} · твоё описание, без начисления опыта</small>${action('Изменить самооценку', 'character-assess', skill.id, true)}</section>` : '';
  const computed = evidence.test;
  const test = computed ? `<section class="cs-evidence-source"><h3 class="cs-evidence-heading">Игровой опросник</h3><p>${scoreText(computed.value)} из 5 · ${computed.answered} из ${computed.expected} ответов</p><small>${dateLabel(computed.updatedAt)} · авторская анкета о поведении, не измерение способности</small>${action('Посмотреть расчёт', 'assessment-results', '', true, `data-run="${escape(computed.runId)}"`)}</section>` : '';
  const conversation = evidence.conversation ? `<section class="cs-evidence-source"><h3 class="cs-evidence-heading">Гипотеза по беседе</h3><p>${escape(evidence.conversation.example || 'Предварительное предположение; его можно проверить конкретной работой.')}</p><small>${dateLabel(evidence.conversation.updatedAt)} · не результат теста</small></section>` : '';
  const hypotheses = evidence.hypotheses.map(item => `<section class="cs-evidence-source"><h3 class="cs-evidence-heading">Гипотеза ИИ</h3><p>${escape(item.text)}</p><small>${dateLabel(item.createdAt)} · ${escape(sourceLabel(state, item.source))}</small></section>`).join('');
  const external = evidence.assessments.map(item => `<section class="cs-evidence-source"><h3 class="cs-evidence-heading">${escape(item.title)}</h3><p>${escape(item.result)}</p><small>${dateLabel(item.date)} · связь с навыком указана тобой</small></section>`).join('');
  const outcomeNames = { completed: 'Выполнено', partial: 'Частично', unsuccessful: 'Не получилось', deferred: 'Отложено' };
  const helpNames = { none: 'без помощи', references: 'со справочниками', ai: 'с помощью ИИ', person: 'с помощью человека', unknown: 'помощь не указана' };
  const executionNames = { own: 'выполнено тобой', assisted: 'выполнено тобой с помощью', delegated: 'поручено другому', unknown: 'участие не указано' };
  const works = evidence.works.length ? `<details class="cs-evidence"><summary>Работы и попытки · ${evidence.works.length}</summary><ol>${evidence.works.map(work => `<li><strong>${escape(work.title)}</strong><span>${escape(work.cancelled ? 'Завершение отменено' : outcomeNames[work.outcome] || 'Исход не указан')} · ${dateLabel(work.timestamp || work.completedAt)}</span>${work.doneCriteria ? `<p>Критерий: ${escape(work.doneCriteria)}</p>` : '<p class="cs-note">Критерий этой работы не был записан.</p>'}${work.entry?.note ? `<p>${escape(work.entry.note)}</p>` : ''}${work.entry?.url ? safeLink(work.entry.url) : ''}<small>${escape(helpNames[work.entry?.help] || helpNames.unknown)} · ${escape(executionNames[work.executionMode] || executionNames.unknown)}</small></li>`).join('')}</ol><p class="cs-note">Это история конкретных работ. Число записей не означает, что навык освоен.</p></details>` : '<p class="cs-note">Связанных работ пока нет. Пробу можно начать без готовой оценки.</p>';
  return `${manual}${test}${conversation}${hypotheses}${external}${works}`;
}

function renderSkillDetail(state, skill) {
  const character = characterOf(state), rating = character.ratings[skill.id], progress = characterProgress(state, skill.id);
  const reason = rating ? rating.value === null ? 'Ты пока не определился. Это открытый вопрос.' : conversationRating(rating) ? `${/^\s*Гипотеза по беседе\./iu.test(rating.example || '') ? '' : 'Гипотеза по беседе. '}${escape(rating.example || 'Условная оценка для проверки игры; её ещё предстоит уточнить.')}` : rating.example ? escape(rating.example) : 'Самооценка сохранена. Её можно дополнить примером.' : 'Можно оставить оценку неизвестной и начать с небольшой практики.';
  return `<aside id="cs-selected-skill" class="cs-detail ${attributeClass(skill)}" aria-label="Выбранный навык" tabindex="-1">
    <div class="cs-detail-heading">${glyph(skill)}<div><p class="cs-eyebrow">Выбранный навык</p><h2>${escape(skill.name)}</h2></div></div>
    <div class="cs-rating-status"><span>${rating ? ratingSource(rating) : 'Оценка пока неизвестна'}</span><strong>${scoreText(rating?.value)}<small> / 5</small></strong>${conversationRating(rating) ? '<p class="cs-note">Гипотеза по беседе, не результат теста.</p>' : rating?.value === null ? '<p class="cs-note">Пока не знаю</p>' : ''}${rating?.source === 'test' ? action('Посмотреть расчёт', 'assessment-results', '', true, `data-run="${escape(rating.runId)}"`) : ''}</div>
    <div class="cs-practice-block"><h3>Попробовать в деле</h3><p>${escape(skill.practice)}</p>${action('Добавить практику', 'character-practice', skill.id)}<p class="cs-note">Сохранено выполнений: ${progress.count}. Практика не меняет оценку способности.</p></div>
    <details class="ui-disclosure cs-skill-more"><summary>Описание и настройки навыка</summary><p class="cs-detail-description">${escape(skill.description)}</p><div class="cs-voice"><span>Голос навыка · ${escape(skill.english)}</span><p>«${escape(skill.voice)}»</p></div><dl class="cs-detail-parts"><div><dt>Что может помогать</dt><dd>${escape(skill.strength)}</dd></div><div><dt>Когда мешает</dt><dd>${escape(skill.overdrive)}</dd></div></dl><div class="cs-rating-reason"><p>${reason}</p>${rating?.source === 'test' ? '' : action('Открыть опросники', 'assessment-open', '', true) + action('Записать самооценку', 'character-assess', skill.id, true)}</div><div class="cs-specialization"><button type="button" class="cs-small-action${character.signatureSkill === skill.id ? ' chosen' : ''}" data-action="character-signature" data-character-skill="${skill.id}" data-focus="character-signature-${skill.id}" aria-pressed="${character.signatureSkill === skill.id}">${character.signatureSkill === skill.id ? 'Выбран как опора' : 'Выбрать как опору'}</button><button type="button" class="cs-small-action${character.focusSkill === skill.id ? ' chosen' : ''}" data-action="character-focus" data-character-skill="${skill.id}" data-focus="character-focus-${skill.id}" aria-pressed="${character.focusSkill === skill.id}">${character.focusSkill === skill.id ? 'В фокусе развития' : 'Выбрать для развития'}</button></div>${action('Связать готовый результат', 'character-link', skill.id, true)}${quietMode(state) ? '' : `<p class="cs-note">Игровой уровень практики: ${progress.rank}. Три связанных выполнения дают следующий уровень.</p>`}</details>
    ${renderSkillEvidence(state, skill)}</aside>`;
}

export function renderExternalResults(state) {
  const character = characterOf(state);
  return `<section class="cs-results-section" aria-labelledby="cs-assessments-title"><div class="cs-section-heading"><div><p class="cs-eyebrow">Твои основания</p><h2 id="cs-assessments-title">Мои результаты других тестов</h2></div>${action('Добавить результат теста', 'character-add-test', '', true)}</div><p class="cs-section-copy">Сохрани результаты уже пройденных методик в исходном виде. Выбери, с какими навыками их стоит обсудить; игровые баллы из них автоматически не выводятся.</p>${character.assessments.length ? `<div class="cs-assessment-list">${character.assessments.map(test => `<article><header><div><small>${dateLabel(test.date)}</small><h3>${escape(test.title)}</h3></div><button type="button" class="text-button" data-action="character-edit-test" data-test="${escape(test.id)}">Изменить</button></header><p>${escape(test.result)}</p>${test.skillIds.length ? `<div class="cs-tags">${test.skillIds.map(id => `<button type="button" data-action="character-select" data-character-skill="${id}">${escape(skillName(id))}</button>`).join('')}</div>` : ''}${test.url ? safeLink(test.url) : ''}</article>`).join('')}</div>` : '<div class="cs-empty">Можно перенести результат теста, который ты уже проходил. Ответы анкеты остаются в досье.</div>'}<details class="cs-method"><summary>Как выбирать и понимать методики</summary><p>BFI-2 описывает личностные черты; VIA работает с языком сильных сторон характера; O*NET Interest Profiler — с профессиональными интересами. Они не заменяют друг друга и не превращают человека в неизменный архетип.</p><p>Мы не воспроизводим защищённые опросники и не переводим их результаты в игровые баллы автоматически. При выборе методики проверяй версию, язык, условия использования и ограничения интерпретации.</p><div class="life-method-links"><a href="https://www.ocf.berkeley.edu/~johnlab/bfi" target="_blank" rel="noopener noreferrer">BFI-2 · авторская страница</a><a href="https://www.viacharacter.org/faq/permissions-and-guidelines-for-use-and-interpretation" target="_blank" rel="noopener noreferrer">VIA · правила использования</a><a href="https://www.onetcenter.org/license_tools.html" target="_blank" rel="noopener noreferrer">O*NET · лицензии инструментов</a></div></details></section>`;
}

function renderThoughts(state) {
  const character = characterOf(state);
  return `<section class="cs-thoughts" aria-labelledby="cs-thoughts-title"><div class="cs-section-heading"><div><p class="cs-eyebrow">Своё объяснение себя</p><h2 id="cs-thoughts-title">Кабинет мыслей</h2></div>${action('Подготовить запрос своему ИИ', 'character-assistant', '', true)}</div><p class="cs-section-copy">Помощник может заметить закономерность в твоих ответах и предложить направление. Здесь остаются только те гипотезы, которые ты решил сохранить.</p>${character.hypotheses.length ? `<div class="cs-thought-grid">${character.hypotheses.map(item => `<article><p class="cs-eyebrow">Гипотеза · ${escape(skillName(item.skillId))}</p><p>${escape(item.text)}</p><small>Основание: ${escape(sourceLabel(state, item.source))}</small><button type="button" class="text-button" data-action="character-select" data-character-skill="${item.skillId}">Открыть навык</button></article>`).join('')}</div>` : '<div class="cs-empty">Пока нет сохранённых гипотез. Можно начать с оценки навыков и примеров из своей жизни.</div>'}</section>`;
}

export function renderCharacterSheet(state, ui = {}) {
  const character = characterOf(state), summary = characterSummary(state), chosen = discoveryStrength(state);
  const selected = skillById(ui.characterSkill) || skillById(chosen?.skillId) || skillById(character.signatureSkill) || skillById(character.focusSkill) || skillById('logic');
  const picked = chosen?.name || (character.signatureSkill ? skillName(character.signatureSkill) : 'Возможную сильную сторону можно выбрать позже');
  const source = chosen ? `${chosen.source} · ${dateLabel(chosen.updatedAt)}` : character.signatureSkill ? 'Этот навык выбран тобой как опора. Примеры и оценки доступны в его карточке.' : 'Можно начать с интереса, удачного примера или небольшой пробы.';
  const recommendations = characterRecommendations(state).slice(0, 3);
  return `<div class="character-sheet"><section class="cs-home cs-portrait-first" aria-label="Предварительный персонаж"><div class="cs-home-portrait art" style="--art:0" aria-hidden="true"></div><div class="cs-home-copy"><p class="cs-eyebrow">Рабочий образ · можно изменить</p><h2>${escape(summary.archetype)}</h2><p><strong>${escape(picked)}</strong></p><p>${escape(source)}</p></div><div class="cs-home-actions">${action('Изменить образ', 'character-identity', '', true)}${action(chosen ? 'Изменить опору' : 'Выбрать возможную опору', 'open-discovery-strength')}</div></section>
  <details class="ui-disclosure cs-all-skills"${ui.characterSkillsOpen ? ' open' : ''}><summary>Все 24 навыка: оценки и примеры</summary><div class="cs-board-heading"><div><p class="cs-eyebrow">Карточки навыков</p><h2>Выбери навык</h2></div><p>Самооценка, опросник, гипотеза и конкретная работа показываются отдельно.</p></div><div class="cs-workspace"><div class="cs-skill-board">${CHARACTER_ATTRIBUTES.map(attribute => renderSkillGroup(state, attribute, selected.id)).join('')}</div>${renderSkillDetail(state, selected)}</div></details>
  <details class="ui-disclosure cs-profile-details"><summary>Образ и сведения об оценках</summary><p>${escape(summary.archetypeReason)}</p><div class="cs-identity-facts"><div><span>Выбранная опора</span><strong>${escape(skillName(character.signatureSkill))}</strong></div><div><span>Развиваю сейчас</span><strong>${escape(skillName(character.focusSkill))}</strong></div></div>${action('Изменить образ и опоры', 'character-identity', '', true)}<section class="cs-attributes" aria-label="Четыре области персонажа">${summary.attributes.map(attribute => `<div class="cs-attribute cs-${attribute.id}"><div><span>${escape(attribute.name)}</span><strong>${attribute.known}<small> / ${attribute.total}</small></strong></div><p>навыков с доступной оценкой</p></div>`).join('')}</section><p class="cs-note">Это охват ответов, а не сравнение способностей. Неизвестные навыки можно оставить открытыми.</p></details>
  <details class="ui-disclosure cs-more-directions"><summary>Варианты для пробы и мои гипотезы</summary><section class="cs-directions" aria-labelledby="cs-directions-title"><div class="cs-section-heading"><div><p class="cs-eyebrow">Проверить на деле</p><h2 id="cs-directions-title">Небольшая следующая проба</h2></div>${action('Подготовить запрос своему ИИ', 'character-assistant', '', true)}</div>${recommendations.length ? `<div class="cs-recommendations">${recommendations.map(item => `<article class="${attributeClass(skillById(item.skillId) || selected)}"><span class="cs-recommendation-mark">${glyph(skillById(item.skillId) || selected)}</span><h3>${escape(item.title)}</h3><p>${escape(item.reason)}</p><p class="cs-recommendation-practice">${escape(item.practice)}</p><p class="cs-note">Около ${item.minutes} мин · результат можно записать</p>${action('Выбрать направление', 'character-focus', item.skillId, true)}</article>`).join('')}</div>` : '<p class="cs-section-copy">В выбранное время готовая практика каталога не помещается. Можно выбрать меньший шаг своей цели или обсудить его с помощником.</p>'}</section>${renderThoughts(state)}</details><details class="cs-method"><summary>Как читать этот портрет</summary><p>Это изменяемый игровой образ по мотивам Disco Elysium. Ручная самооценка, ответы игровой анкеты, гипотеза и работа имеют разные основания. Активный опросник используется в игровых карточках, а исходная ручная оценка остаётся доступной отдельно.</p><p>Архетип выбираешь ты; он не вычисляется как психологический тип из средних баллов. Игровой уровень отмечает связанные выполнения и не подтверждает самостоятельное освоение навыка.</p></details></div>`;
}
export function renderCharacterHome(state) {
  const character = characterOf(state), summary = characterSummary(state), focus = skillById(character.focusSkill), next = nextUnrated(character);
  return `<section class="cs-home" aria-label="Персонаж и направление развития"><div class="cs-home-portrait art" style="--art:0" aria-hidden="true"></div><div class="cs-home-copy"><p class="cs-eyebrow">Твой персонаж · ${summary.ratedCount} из 24 навыков оценено</p><h2>${escape(summary.archetype)}</h2><p>${focus ? `В фокусе — ${escape(focus.name)}. ${escape(focus.practice)}` : 'Исследуй свои сильные стороны и выбери навык, который хочешь развивать.'}</p></div><div class="cs-home-actions">${action('Открыть персонажа', 'character-sheet')}${focus ? action('Практика навыка', 'character-practice', focus.id, true) : action('Начать исследование', 'assessment-open', '', true)}</div></section>`;
}

const ratingOptions = [
  ['1', 'С подробной помощью', 'Пока нужна пошаговая поддержка.'],
  ['2', 'С опорой на пример', 'Получается в знакомой задаче с подсказками.'],
  ['3', 'Самостоятельно', 'Обычно справляюсь в привычных условиях.'],
  ['4', 'Уверенно в разных задачах', 'Переношу опыт в новые ситуации.'],
  ['5', 'Могу объяснить другому', 'Разбираюсь в своих решениях и могу помочь.'],
  ['', 'Пока не знаю', 'Не пробовал или не хватает оснований.'],
];

export function characterAssessmentForm(state, skillId) {
  const character = state.character || initialCharacter(), skill = skillById(skillId) || nextUnrated(character), rating = character.ratings[skill.id], index = CHARACTER_SKILLS.indexOf(skill), next = CHARACTER_SKILLS[index + 1];
  const processed = Object.keys(character.ratings).length;
  return `<form id="character-rating-form" class="cs-form"><input type="hidden" name="skillId" value="${skill.id}"><p class="cs-form-progress">Навык ${index + 1} из 24 · сохранено ответов: ${processed}</p><h3>${escape(skill.name)}</h3><p class="cs-form-question">${escape(skill.question)}</p><p class="form-help">Вспомни недавние реальные ситуации. Это авторская самооценка самостоятельности, которую можно уточнять.</p>${conversationRating(rating) ? '<p class="form-help">Сейчас сохранена гипотеза по беседе. Сохранение этой формы заменит её твоей самооценкой.</p>' : ''}<fieldset class="cs-rating-choices"><legend>Как это получается у тебя?</legend>${ratingOptions.map(([value, label, hint]) => `<label><input type="radio" name="value" value="${value}" required${rating && (rating.value === null ? value === '' : String(rating.value) === value) ? ' checked' : ''}><span class="cs-choice-number">${value || '?'}</span><span><strong>${label}</strong><small>${hint}</small></span></label>`).join('')}</fieldset><label class="field"><span>Пример из твоей жизни</span><textarea name="example" rows="3" maxlength="1000" placeholder="Какая ситуация помогает тебе так оценить этот навык?">${escape(rating?.example || '')}</textarea></label><p class="form-help">Оценка и пример сохранятся вместе. Заполнение анкеты не начисляет XP.</p><p class="field-error" role="status"></p><div class="inline-actions"><button type="submit" class="button" name="next" value="${next?.id || ''}">${next ? 'Сохранить и дальше' : 'Сохранить и закрыть'}</button>${next ? '<button type="submit" class="button secondary" name="next" value="">Сохранить и закрыть</button>' : ''}</div></form>`;
}

export function characterIdentityForm(state) {
  const character = characterOf(state), summary = characterSummary(state);
  return `<form id="character-identity-form" class="cs-form"><p>Рабочий образ можно назвать своими словами. Выбранная опора — навык, который ты хочешь использовать; для развития можно выбрать другой навык.</p><label class="field"><span>Рабочий образ · необязательно</span><input name="archetype" list="character-archetype-names" maxlength="80" value="${escape(character.archetype)}" placeholder="${escape(summary.suggestedArchetype)}"><datalist id="character-archetype-names">${['Мыслитель', 'Чувствующий', 'Деятель', 'Мастер', 'Смешанный'].map(name => `<option value="${name}"></option>`).join('')}</datalist></label><p class="form-help">Выбери название или напиши своё. Пустое поле оставляет образ открытым: «Образ уточняется». ${escape(summary.archetypeReason)}</p><label class="field"><span>Выбранная опора</span><select name="signatureSkill">${skillOptions(character.signatureSkill)}</select></label><label class="field"><span>Что хочу развивать сейчас</span><select name="focusSkill">${skillOptions(character.focusSkill)}</select></label><p class="form-help">Выбор опоры не добавляет баллы к самооценке. Любой выбор можно поменять.</p><p class="field-error" role="status"></p><button type="submit" class="button">Сохранить образ</button></form>`;
}

export function characterTestForm(state, id = null) {
  const character = characterOf(state), test = character.assessments.find(item => item.id === id);
  return `<form id="character-test-form" class="cs-form"><input type="hidden" name="id" value="${escape(test?.id || '')}"><p>Перенеси исходный результат пройденной методики. Здесь сохраняется твоя запись о нём, без автоматического перевода в игровые баллы.</p><label class="field"><span>Название методики или теста</span><input name="title" required minlength="3" maxlength="160" value="${escape(test?.title || '')}" placeholder="Название и версия методики"></label><label class="field"><span>Дата прохождения</span><input name="date" type="date" required max="${dayKey()}" value="${escape(test?.date || dayKey())}"></label><label class="field"><span>Исходный результат и важные условия</span><textarea name="result" rows="5" required minlength="3" maxlength="6000" placeholder="Баллы по шкалам, выводы отчёта, язык и условия прохождения">${escape(test?.result || '')}</textarea></label><label class="field"><span>Ссылка на отчёт или методику, если есть</span><input name="url" type="url" maxlength="2000" value="${escape(test?.url || '')}" placeholder="https://"></label><details class="cs-form-skills"${test?.skillIds.length ? ' open' : ''}><summary>С какими навыками обсудить этот результат?</summary><p class="form-help">Это твоя связь для дальнейшего разбора, а не установленное соответствие между тестом и игрой.</p><div class="cs-skill-checkboxes">${CHARACTER_SKILLS.map(skill => `<label><input type="checkbox" name="skillIds" value="${skill.id}"${test?.skillIds.includes(skill.id) ? ' checked' : ''}> ${escape(skill.name)}</label>`).join('')}</div></details><p class="field-error" role="status"></p><button type="submit" class="button">Сохранить результат теста</button></form>`;
}

export function characterLinkForm(state, skillId) {
  const skill = skillById(skillId) || CHARACTER_SKILLS[0], character = characterOf(state), completions = [...state.completions].sort((a, b) => String(b.completedAt).localeCompare(String(a.completedAt)));
  return `<form id="character-link-form" class="cs-form"><input type="hidden" name="skillId" value="${skill.id}"><p>Какой сохранённый результат связан с навыком «${escape(skill.name)}»?</p>${completions.length ? `<label class="field"><span>Выполненное действие</span><select name="completionKey" required><option value="">Выбери результат</option>${completions.map(result => {
    const key = `${result.day}:${result.taskId}`, linked = Object.hasOwn(character.resultLinks, key) ? character.resultLinks[key] : character.trainingTasks[result.taskId];
    return `<option value="${escape(key)}">${escape(dateLabel(result.completedAt))} · ${escape(result.title)}${linked ? ` · ${escape(skillName(linked))}` : ''}</option>`;
  }).join('')}</select></label><p class="form-help">Здесь меняется навык только выбранного прошлого результата. Привязка будущей практики не переносит старые результаты; XP повторно не начисляется.</p>` : '<p class="cs-empty-form">Пока нет выполненных действий. Сначала добавь практику и сохрани её результат.</p>'}<p class="field-error" role="status"></p><button type="submit" class="button"${completions.length ? '' : ' disabled'}>Связать результат</button></form>`;
}

export function characterPracticeForm(state, skillId) {
  const skill = skillById(skillId) || CHARACTER_SKILLS[0], projects = (state.projects || []).filter(project => project.status === 'active');
  return `<form id="character-practice-form" class="cs-form"><input type="hidden" name="skillId" value="${skill.id}"><p class="cs-form-question">Практика навыка «${escape(skill.name)}»</p><p>${escape(skill.strength)}</p><label class="field"><span>Одно небольшое действие</span><input name="title" required minlength="3" maxlength="90" value="${escape(skill.practice)}"></label><div class="field-grid"><label class="field"><span>План, минут</span><input type="number" name="minutes" required min="5" max="180" step="1" value="${skill.minutes}"></label><label class="field"><span>К какой цели относится?</span><select name="projectId"><option value="">Личная практика</option>${projects.map(project => `<option value="${escape(project.id)}"${state.selectedProjectId === project.id ? ' selected' : ''}>${escape(project.title)}</option>`).join('')}</select></label></div><p class="form-help">Разовый шаг появится на главной. После выполнения сохрани текст или ссылку на результат; практика свяжется с выбранным навыком. XP начисляются только за выполнение.</p><p class="field-error" role="status"></p><button type="submit" class="button">Добавить шаг практики</button></form>`;
}
