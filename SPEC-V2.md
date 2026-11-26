# Личное дело v2 — контракт реализации

Цель: добавить на существующий приватный сайт полный профиль из авторской анкеты, видимую карту развития, главы, журнал и наблюдаемую статистику. Сохраняем Disco, исходные иллюстрации, vanilla ES modules и локальное хранение. Анкета не является психометрическим тестом. Личностные баллы и общий процент развития человека не рассчитываются.

## Сценарий и интерфейс

Пять разделов: home Главная / profile Персонаж / path Путь развития / checks Проверки / journal Журнал.
64 исходных вопроса, 8 блоков; короткий вход STARTER_IDS (точные12). Сохранение каждого ответа и позиции; назад/далее/пропуск/не знаю/не пробовал/не было возможности. Q05 содержит минимальные и комфортные минуты в неделю; Q02/Q17/Q21 дополнительно явные теги маршрутов. Свободный текст не интерпретируется AI/эвристиками. Предварительное досье подтверждается с редактируемой целью, главным и дополнительным маршрутом, бюджетом. Описания из остальных ответов показываются с исходными Q IDs и кнопкой изменения. Рекомендация: тег цели Q02, затем теги Q21, затем Q17; выбор можно поменять.

Четыре полных маршрута: organize/research (attention), explain (communication), create (craft). Тело — личные практики движения/перерывов с количеством выполнений, временем и наблюдениями. По4этапа на маршрут: исходная проба →3завершённые практики→новая работа по той же рубрике→разбор. Все16узлов видимы и объясняют предпосылки. До двух одновременно открытых глав. Глава14дней рекомендована, жёстких сроков/штрафов нет; обзоры7/14дней.

Глава начинается вручную, создаёт3связанных ежедневных квеста. Они появляются после исходной пробы; после закрытия незавершённые скрываются, выполненные сегодня остаются до конца дня с undo/redo. Свои задания можно связать с открытой главой. Критерии проб берутся из catalog; done/partial/no/unknown, помощь и сложность фиксируются. Для повторной пробы нужны3завершения после исходной; помощь/сложность те же, новая формулировка задания. Другие условия требуют новой главы/серии; старое сохраняется. Первый проход маршрута даёт1очко; повторные главы — только новую страницу досье. Четыре новых косметических титула плюс4старых, цена1; новые титулы требуют завершения своего маршрута, старые доступны за любое заработанное очко. Анкета/дневник/повторные проверки XP не дают.

Главная:4области, текущая глава/следующий шаг, сегодня, итоги дня, инспектор. Персонаж:анкета/досье/источники/перки/резервные копии. Путь:4маршрута×4узла, выбор/начало/новая глава/архивация. Проверки:исходные/повторные пробы и сохранённые работы; старые чеки только архив. Журнал:календарь84дня, день/записи, недельный обзор, сравнения работ, новая запись/изменение записи.

Календарь:клетка=день, насыщенность0/1/2/3+завершений, фильтрмаршрута, подписи и детали, отсутствие записи не способность0. ДемоXP не участвуют. Время только actualMinutes; null не0. Итогдня действия/XP/новыеэтапы/известные минуты. Недельное сравнение7последних завершённых дней vs предыдущих7 после14полных дней наблюдения. Работа сравнивается только с такой же версией рубрики/сложностью/помощью, с исходными критериями и числом попыток. Unknown не считать нулём; полный итог только при известных оценках.

## Файлы и владение

Root:dist/state.mjs,tests,документы,проверки и публикация.
Catalog agent:только dist/profile-catalog.mjs.
UI agent:dist/app.mjs,dist/profile-ui.mjs/css при необходимости,dist/index.html.

## Каталог

profile-catalog.mjs exports QUESTIONNAIRE_VERSION=1,STARTER_IDS,QUESTION_BLOCKS[{id,title,description,ids}],QUESTIONS[{id,block,prompt,hint,type:'text'|'minutes'}],ROUTES[{id,skillId,name,description,outcome,minutes,challenge,criteria:[string],practiceTasks:[3string],perk:{id,name,title,symbol,description}}].

## Domain API (state.mjs)

Re-export каталог. Сохраняются SKILLS/PERKS (все8)/dayKey/tasksForDay/isCompleted/transition/loadProgress/saveProgress/initialState/validState. CHECK_XP/checkStatus больше не используются: старые пройденные проверки остаются в checks, новых legacy-проверок нет.

State v2:
- старые createdAt/tasks/completions/checks/perks/activeTitle/goal;
- legacyBase:{attention:number,communication:number,craft:number,body:number}; new0, migrated120/60/140/70;
- questionnaire:{version:1,answers:{Q01:Answer},lastQuestion:'Q01',mode:'starter'|'full'};
- profile:null|{confirmedAt,goal,primaryRoute,secondaryRoute:null|string,minimumMinutes:null|number,weeklyMinutes:null|number,gameMode?:'full'|'quiet'};
- chapters:[{id,routeId,goal,startedAt,archivedAt:null|ISO,review:null|{note,nextStep,completedAt,practiceSnapshots:[3completion],baselineId,repeatId}}];
- attempts:[{id,chapterId,routeId,stage:'baseline'|'repeat',protocolVersion:1,variant,criteria:[done|partial|no|unknown],criteriaLabels:[string],note,url,difficulty:'intro'|'standard'|'advanced',help:'none'|'references'|'ai'|'person',recordedAt,day,source:'self-report'}];
- journal:[{id,day,routeId:null|string,completionKey:null|string,note,url,actualMinutes:null|integer,durationSource:null|'manual'|'timer',help:'unknown'|'none'|'references'|'ai'|'person',difficulty:'unknown'|'easy'|'normal'|'hard',obstacle,nextStep,ifThen,createdAt,updatedAt}].

Answer={status:'answered'|'skipped'|'unknown'|'untried'|'unavailable',text:string,tags:[routeIds],minimumMinutes:null|number,comfortableMinutes:null|number}. Text<=4000, tagsunique; Q05 minutes0..10080. UI может передать не все необязательные поля, переход нормализует. Заполнение не даёт XP/очков/освоенныхузлов.

Task получает routeId:null|string,chapterId:null|string. Completion получает routeId/chapterId,plannedMinutes:null|int,actualMinutes:null|int,durationSource:null|manual|timer. Старые записи получают null. completionKey=`day:taskId`. Пометка выполнения не подставляет плановое время в фактическое.

Selectors:
- earnedXp(state,skillId?) / skillXp(state,id) / totalXp(state): только заработанное; demoXp(state):суммаlegacyBase, показывать отдельно.
- developmentPoints:числоlegacychecks+числоразных завершённых routes−числоperks.
- recommendProfile(state):{goal,primaryRoute,secondaryRoute,minimumMinutes,weeklyMinutes,reasons:[{routeId,questionId}],sections:[{key,label,text,ids}],answered,processed,starterAnswered,starterProcessed}.
- activeChapters(state):открытые, неархивированные.
- routeChapter(state,routeId):последняя неархивированная (открытая предпочтительна).
- chapterProgress(state,chapterOrId):{baseline,practices,repeat,practiceCount,done:[4bool],completedCount,complete,nextStep:'baseline'|'practice'|'repeat'|'review'|'complete',steps:[{id,label,status:'done'|'available'|'locked',description}]}.
- calendarDays(state,{routeId=null,endDay=dayKey(),days=84}={}):[{day,count,xp,minutes,knownDuration,totalSessions,stageCount}].
- periodStats(state,{routeId=null,startDay,endDay}):{count,xp,minutes,knownDuration,totalSessions,stageCount,activeDays,journalCount}.
- weeklyStats(state,{routeId=null,now=new Date()}={}):{current,previous,ready}, каждая группа+startDay/endDay.
- attemptSeries(state,routeId=null):[{key,label,criteria,attempts,baseline,latest,comparable}], отдельная серия на каждую главу/протокол/сложность/помощь, разные цели автоматически не объединяются.

transition actions (возвращает старый {ok,state,message}):
- complete {taskId,day,actualMinutes?,durationSource?}; undo {taskId,day}; add-task {id,title,skillId,xp,minutes,routeId?,chapterId?}; remove-task {taskId}; buy-perk {perkId}; select-title {perkId|null};
- save-answer {questionId,answer,mode?,nextQuestionId?}; set-questionnaire-view {mode,questionId};
- confirm-profile {profile:{goal,primaryRoute,secondaryRoute,minimumMinutes,weeklyMinutes,gameMode?}};
- start-chapter {id,routeId,goal?}; archive-chapter {chapterId};
- save-attempt {id,chapterId,stage,variant,criteria,note,url?,difficulty,help};
- finish-chapter {chapterId,note,nextStep};
- save-journal {id,day,routeId?,completionKey?,note,url?,actualMinutes?,durationSource?,help?,difficulty?,obstacle?,nextStep?,ifThen?} (поid обновляет, поновомуidдобавляет).

Попытки:variant10..1000, note20..3000; URLпустойилиhttp(s), сложность/помощьобязательны. Только1baseline/глава, повторнеповторяетvariantbaseline. Finish:note20..3000,nextStep3..500. Journal:note3..3000;minutes0..1440|null;дань<=сегодня;linkedcompletionKeyдо1записиназавершение. Приlinkedзаписи сохраняется actualMinutesвcompletion тоже; приотменезавершения заметкаостаётся, осиротевшаясвязьнеучитываетсяво времени. Время standalonejournal сactual учитывается в известныхминутах, но не добавляет count/XP клетки. Закрытая глава хранит3practiceSnapshots и достижения не отзывает undo, как старые чеки.

Хранение:
- STORAGE_KEY='lichnoe-delo.progress.v2',LEGACY_STORAGE_KEY='lichnoe-delo.progress.v1'.
- loadProgress(storage,now):{state,persistent,safeToSave,error,migrated}. Валидныйv2приоритетен; еслиего нет,валидныйv1мигрирует. v1никогданепереписывается. Приошибкезаписи миграции migratedstateостаётсявпамяти,safeToSavetrue дляповтора; corruption/readerror safeToSavefalse.
- saveProgress(storage,state):{ok,error}.
- exportBackup(state,now):JSON string envelope {format:'lichnoe-delo',exportedAt,state}.
- parseBackup(text,now):{ok,state,message}, rawv1/rawv2/envelope,<=1MiB; беззаписей.
- importProgress(storage,currentState,text,now):{ok,state,message}, послеpreview/подтверждения UI; сначаласохраняетисходнуюстрокуv2в lichnoe-delo.backup.previous.v2, затемновую. Приошибкене меняетвкладку.

## Проверки / публикация

НужныmeaningfulNode tests анкеты/рекомендаций/гейтовглавы/once-per-route reward/undo/снимков/статистики/серий/миграции/резервныхкопий/corrupt/quota/Baku-midnight. Реальныйбраузер12→profile→chapter→baseline→3quests→repeat→review→perk→journal/heatmap/comparison→reload;64идоступны8блоков;320/390/1440безoverflow,клавиатура,нетconsoleerrors,HTMLвответахлитерален. Независимоеревьюсущественногоdiff, исправления,проверкафинальнойверсии. Обновитьтотже Site/private URL, сохранитьaudience. ClaudeOpusпока недоступен(3обрыва); повторконсультации ифинальногоревьюневыдаватьзауспехбезответа.
