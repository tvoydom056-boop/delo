import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { captureArtifactRefs, buildActivityResults, hasExplicitCompletion, hasExplicitSelfCompletion } from '../activity/results.mjs';
import { redactActivityText } from '../activity/analyze.mjs';
import { ActivityStore } from '../activity/store.mjs';
import { createActivityService } from '../activity/service.mjs';
import { validActivityResult, applyActivityResults, activityXp } from '../dist/activity-rewards.mjs';

const day = '2026-11-29', now = new Date(`${day}T10:00:00Z`);
const id = number => `codex:${number.toString(16).padStart(32, '0')}`;
const outcome = (ids = [id(2)], title = 'Агент сообщил о готовом отчёте.', extra = {}) => ({ title, actor: 'agent', status: 'reported', evidenceIds: ids, ...extra });

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(tmpdir(), 'rpg-activity-results-')), root = path.join(base, 'project');
  await fs.mkdir(root);
  const filename = path.join(root, 'REPORT.md'); await fs.writeFile(filename, 'Initial artifact.');
  const scopes = [{ id: 'selected', label: 'Тестовый проект', cwd: root }];
  const threads = [{ id: 'thread', title: 'Отчёт', source: 'vscode', projectId: 'selected', projectLabel: 'Тестовый проект', sessionId: 'session' }];
  const events = [
    { id: id(1), threadId: 'thread', turnId: 'turn', itemId: 'request', kind: 'prompt', at: `${day}T08:00:00Z`, text: 'Создай отчёт в документе.' },
    { id: id(2), threadId: 'thread', turnId: 'turn', itemId: 'answer', kind: 'answer', phase: 'final', at: `${day}T08:01:00Z`, text: `Готово. Создан отчёт [REPORT.md](<${filename}>).` }
  ];
  const turns = [{ id: 'turn', threadId: 'thread', startedAt: `${day}T08:00:00Z`, completedAt: `${day}T08:02:00Z`, status: 'completed' }];
  const snapshot = async (supplied = events, suppliedThreads = threads, suppliedTurns = turns) => ({ events: (await captureArtifactRefs({ events: supplied, threads: suppliedThreads, scopes })).map(event => ({ ...event, text: redactActivityText(event.text) })), threads: suppliedThreads, turns: suppliedTurns, coverage: { complete: true, issues: [] } });
  const build = async options => {
    const built = await buildActivityResults({ snapshot: await snapshot(), outcomes: [outcome()], date: day, scopes, now, ...options });
    assert.equal(built.results.every(validActivityResult), true);
    return built;
  };
  t.after(async () => { assert.equal(path.dirname(base), tmpdir()); await fs.rm(base, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }); });
  return { base, root, filename, scopes, threads, events, turns, snapshot, build };
}

test('raw final artifact links become private relative refs and an opaque grounded eligible result', async t => {
  const f = await fixture(t), snapshot = await f.snapshot();
  assert.equal(snapshot.events[1].resultArtifacts[0].relativePath, 'REPORT.md');
  assert.equal(JSON.stringify(snapshot.events[1].resultArtifacts).includes(f.root), false);
  assert.equal(snapshot.events[1].text.includes(f.root), false);
  const built = await f.build(), result = built.results[0];
  assert.equal(result.format, 'lichnoe-delo.activity-result'); assert.equal(result.version, 1);
  assert.match(result.sourceWorkId, /^codex-work:[a-f0-9]{64}$/u);
  assert.equal(result.status, 'eligible'); assert.equal(result.actor, 'agent');
  assert.equal(result.sourceRevision, 1);
  assert.equal(result.completedAt, f.turns[0].completedAt);
  assert.deepEqual(new Set(result.evidenceIds), new Set([id(1), id(2)]));
  assert.equal(result.proof.kind, 'local-artifact'); assert.equal(result.proof.observedAt, now.toISOString());
  assert.ok(result.aliases.some(alias => /^event:[a-f0-9]{64}$/u.test(alias)));
  assert.ok(result.aliases.some(alias => /^artifact-version:[a-f0-9]{64}$/u.test(alias)));
  assert.equal(JSON.stringify(result).includes(f.root), false);
  assert.equal(JSON.stringify(result).includes('REPORT.md'), false);
  assert.equal(Object.hasOwn(result, 'xp'), false);
  assert.equal(validActivityResult(result), true);
});

test('public labels prefer visible canonical finals and use a neutral fallback without a final source', async t => {
  const f = await fixture(t);
  const result = (await f.build({ outcomes: [outcome([id(2)], 'Отчёт\nподготовлен.')] })).results[0];
  assert.equal(validActivityResult(result), true); assert.equal(result.title, 'Готово. Создан отчёт.');
  const snapshot = await f.snapshot([f.events[0], { ...f.events[1], phase: 'commentary' }]);
  const fallback = (await f.build({ snapshot, outcomes: [outcome([id(2)], 'Отчёт\nподготовлен.')] })).results[0];
  assert.equal(validActivityResult(fallback), true); assert.equal(fallback.title, 'Результат работы');
});

test('one grouped outcome gives distinct canonical work labels and refreshes old cached labels without another award', async t => {
  const f = await fixture(t), otherFile = path.join(f.root, 'VARIATIONS.md'); await fs.writeFile(otherFile, 'Distinct synthetic variations.');
  const firstAnswer = { ...f.events[1], text: `Готово.\n\n**Сделал 10 самостоятельных макетов.** [Отчёт](<${f.filename}>)\n\n## Детали\nКаждый макет сохранён отдельно.\n\nЭтот третий содержательный абзац в название не входит.` };
  const request = { ...f.events[0], id: id(3), turnId: 'variations', at: `${day}T09:00:00Z`, text: 'Создай пять новых вариаций.' };
  const secondAnswer = { ...f.events[1], id: id(4), turnId: 'variations', at: `${day}T09:01:00Z`, text: `## Добавил и открыл пять вариаций 71-75.\n\nСохранил подборку [подборка](<${otherFile}>).` };
  const snapshot = await f.snapshot([f.events[0], firstAnswer, request, secondAnswer], f.threads, [...f.turns, { ...f.turns[0], id: 'variations', startedAt: request.at, completedAt: `${day}T09:02:00Z` }]);
  const grouped = 'Агент подготовил подборки макетов.', outcomes = [outcome([id(2), id(4)], grouped)];
  const first = await f.build({ snapshot, outcomes });
  assert.equal(first.results.length, 2); assert.equal(first.results.every(result => result.status === 'eligible'), true);
  assert.deepEqual(new Set(first.results.map(result => result.title)), new Set(['Сделал 10 самостоятельных макетов. Детали Каждый макет сохранён отдельно.', 'Добавил и открыл пять вариаций 71-75. Сохранил подборку.']));
  const cachedRecords = structuredClone(first.records), oldResults = first.results.map(result => ({ ...result, title: grouped }));
  for (const record of cachedRecords) record.result.title = grouped;
  const awarded = applyActivityResults({ activityProfileId: 'profile:synthetic-labels', activityAwards: [], completions: [], createdAt: `${day}T00:00:00Z` }, oldResults, now);
  assert.equal(awarded.ok, true); assert.equal(activityXp(awarded.state), 20);
  const refreshed = await f.build({ snapshot, outcomes: [], records: cachedRecords });
  assert.deepEqual(refreshed.results.map(result => [result.sourceWorkId, result.sourceRevision, result.title]), first.results.map(result => [result.sourceWorkId, result.sourceRevision, result.title]));
  assert.deepEqual(refreshed.records.map(record => record.result.title), first.records.map(record => record.result.title));
  const replay = applyActivityResults(awarded.state, refreshed.results, now);
  assert.equal(replay.ok, true); assert.equal(replay.addedXp, 0); assert.equal(replay.xpDelta, 0); assert.equal(activityXp(replay.state), 20);
});

test('canonical work labels are plain, redacted and at most 240 characters', async t => {
  const f = await fixture(t), answer = { ...f.events[1], text: `**Создал отчёт** для synthetic@example.test. token=synthetic-test-value. [Ссылка](https://example.test/private) ${'Подробный результат '.repeat(30)}\n\n[Отчёт](<${f.filename}>)` };
  const built = await f.build({ snapshot: await f.snapshot([f.events[0], answer]) });
  assert.ok(built.results[0].title.length <= 240); assert.equal(validActivityResult(built.results[0]), true);
  assert.doesNotMatch(built.results[0].title, /synthetic@example|synthetic-test-value|example\.test|REPORT\.md|\*\*|\]\(/u);
  assert.equal(built.results[0].title.includes(f.root), false);
});

test('only canonical source and terminal changes advance a work revision, not private metadata or clock replay', async t => {
  const f = await fixture(t), first = await f.build(), snapshot = await f.snapshot();
  snapshot.events[1].resultArtifacts.push({ ...snapshot.events[1].resultArtifacts[0], relativePath: 'optional-missing.md' });
  const refreshed = await f.build({ snapshot, records: first.records, now: new Date(`${day}T11:00:00Z`) });
  assert.equal(refreshed.results[0].sourceRevision, 1);
  snapshot.events[1].text += ' Проверка завершена.';
  const edited = await f.build({ snapshot, records: refreshed.records });
  assert.equal(edited.results[0].status, 'eligible'); assert.equal(edited.results[0].sourceRevision, 2);
  snapshot.turns = [{ ...f.turns[0], status: 'interrupted', completedAt: null }];
  const interrupted = await f.build({ snapshot, records: edited.records });
  assert.equal(interrupted.results[0].status, 'eligible'); assert.equal(interrupted.results[0].sourceRevision, 3);
  const replay = await f.build({ snapshot, records: interrupted.records, now: new Date(`${day}T12:00:00Z`) });
  assert.equal(replay.results[0].sourceRevision, 3);
});

test('rephrase, duplicate outcomes, regrouping and omitted summaries preserve one work identity', async t => {
  const f = await fixture(t), first = await f.build();
  const changed = await f.build({ outcomes: [outcome([id(2)], 'Отчёт подготовлен.'), outcome([id(1), id(2)], 'Готовый документ.')], records: first.records });
  assert.equal(changed.results.length, 1); assert.equal(changed.results[0].sourceWorkId, first.results[0].sourceWorkId);
  assert.equal(changed.results[0].sourceRevision, first.results[0].sourceRevision);
  const omitted = await f.build({ outcomes: [], records: changed.records });
  assert.equal(omitted.results.length, 1); assert.equal(omitted.results[0].status, 'eligible');
  assert.equal(omitted.results[0].sourceWorkId, first.results[0].sourceWorkId);
  assert.equal(omitted.results[0].sourceRevision, first.results[0].sourceRevision);
});

test('cross-chat retelling of the same artifact version aliases the original work and original completion day', async t => {
  const f = await fixture(t), originalSnapshot = await f.snapshot(), first = await f.build();
  const thread = { ...f.threads[0], id: 'retelling', sessionId: 'retelling-session' };
  const event = { ...f.events[1], id: id(3), threadId: thread.id, turnId: 'retelling-turn', at: '2026-11-30T08:00:00Z', text: `Напомню про вчерашний [отчёт](<${f.filename}>).` };
  const turn = { id: 'retelling-turn', threadId: thread.id, startedAt: event.at, completedAt: '2026-11-30T08:01:00Z', status: 'completed' };
  const snapshot = await f.snapshot([event], [thread], [turn]);
  const next = await f.build({ snapshot, outcomes: [outcome([id(3)])], date: '2026-11-30', now: new Date('2026-11-30T10:00:00Z'), records: first.records, lookupSources: () => originalSnapshot });
  assert.equal(next.results.length, 1); assert.equal(next.results[0].sourceWorkId, first.results[0].sourceWorkId);
  assert.equal(next.results[0].date, day); assert.equal(next.results[0].completedAt, first.results[0].completedAt);
  assert.equal(next.results[0].status, 'eligible'); assert.ok(next.results[0].aliases.length > first.results[0].aliases.length);
  assert.equal(next.results[0].sourceRevision, first.results[0].sourceRevision);
  assert.equal(next.results[0].title, 'Напомню про вчерашний.');
  assert.deepEqual(next.results[0].evidenceIds, [id(3)]);
  assert.deepEqual(next.evidence.map(event => event.id), [id(3)]);
});

test('visible original finals keep their specific label over a same-scope retelling', async t => {
  const f = await fixture(t), first = await f.build(), thread = { ...f.threads[0], id: 'retelling', sessionId: 'retelling-session' };
  const event = { ...f.events[1], id: id(3), threadId: thread.id, turnId: 'retelling-turn', at: `${day}T09:00:00Z`, text: `Напомню про [отчёт](<${f.filename}>).` };
  const snapshot = await f.snapshot([...f.events, event], [...f.threads, thread], [...f.turns, { ...f.turns[0], id: 'retelling-turn', threadId: thread.id, completedAt: `${day}T09:01:00Z` }]);
  const next = await f.build({ snapshot, outcomes: [outcome([id(3)])], records: first.records });
  assert.equal(next.results.length, 1); assert.equal(next.results[0].title, first.results[0].title);
  assert.equal(next.results[0].sourceRevision, first.results[0].sourceRevision);
});

test('SQLite alias lookup never publishes an excluded origin or cached label after narrowing or reusing scope roots', async t => {
  const f = await fixture(t), otherRoot = path.join(f.base, 'excluded'), reusedRoot = path.join(f.base, 'replacement');
  await fs.mkdir(otherRoot); await fs.mkdir(reusedRoot);
  const oldScopes = [...f.scopes, { id: 'excluded', label: 'Excluded', cwd: otherRoot }];
  const excludedThread = { ...f.threads[0], id: 'excluded-thread', sessionId: 'excluded-session', projectId: 'excluded', projectLabel: 'Excluded' };
  const oldEvents = f.events.map(event => ({ ...event, threadId: excludedThread.id, ...(event.kind === 'answer' ? { text: `Готово.\n\nCANARY_EXCLUDED_ORIGIN: Создал локальный отчёт [файл](<${f.filename}>).` } : {}) }));
  const oldHistory = { events: oldEvents, threads: [excludedThread], turns: f.turns.map(turn => ({ ...turn, threadId: excludedThread.id })) };
  const currentThread = { ...f.threads[0], id: 'current-thread', sessionId: 'current-session', title: 'Current allowed chat' };
  const currentAnswer = { ...f.events[1], id: id(3), threadId: currentThread.id, turnId: 'current-turn', text: `Открыл готовый отчёт.\n\nЭто тот же локальный результат [файл](<${f.filename}>).` };
  const directory = path.join(f.base, 'scope-label-data'), store = new ActivityStore(directory);
  async function sync(scopes, history) {
    const service = createActivityService({ directory, store, scopes, clock: () => now,
      collect: async () => ({ ...history, checkpoint: {}, coverage: { complete: true, issues: [] } }),
      analyze: async ({ events }) => ({ summary: 'Synthetic current summary.', topics: [], outcomes: [outcome([events.find(event => event.kind === 'answer').id], 'CURRENT_MODEL_GROUP_TITLE')], nextSteps: [], coverage: { complete: true, issues: [] } }),
    });
    try { return await service.sync(day); } finally { await service.close(); }
  }
  try {
    const initial = await sync(oldScopes, oldHistory);
    assert.match(initial.results[0].title, /CANARY_?EXCLUDED_?ORIGIN/u);
    let client = applyActivityResults({ activityProfileId: 'profile:scope-labels', activityAwards: [], completions: [], createdAt: `${day}T00:00:00Z` }, initial.results, now);
    assert.equal(client.ok, true); assert.equal(activityXp(client.state), 10);
    for (const scopes of [f.scopes, [...f.scopes, { id: 'excluded', label: 'Replacement', cwd: reusedRoot }]]) {
      await sync(oldScopes, oldHistory);
      const report = await sync(scopes, { events: [currentAnswer], threads: [currentThread], turns: [{ ...f.turns[0], id: 'current-turn', threadId: currentThread.id }] });
      assert.equal(report.results[0].sourceWorkId, initial.results[0].sourceWorkId); assert.equal(report.results[0].sourceRevision, initial.results[0].sourceRevision);
      assert.equal(report.results[0].title, 'Открыл готовый отчёт. Это тот же локальный результат.');
      assert.doesNotMatch(JSON.stringify(report), /CANARY_?EXCLUDED_?ORIGIN/u);
      client = applyActivityResults(client.state, report.results, now);
      assert.equal(client.ok, true); assert.equal(client.addedXp, 0); assert.equal(activityXp(client.state), 10);
      const neutral = await sync(scopes, { events: [{ ...currentAnswer, text: `Готово.\n\n[файл](<${f.filename}>)` }], threads: [currentThread], turns: [{ ...f.turns[0], id: 'current-turn', threadId: currentThread.id }] });
      assert.equal(neutral.results[0].title, 'Результат работы');
      assert.doesNotMatch(JSON.stringify(neutral), /CANARY_?EXCLUDED_?ORIGIN/u);
      assert.doesNotMatch(JSON.stringify(neutral.results), /CURRENT_MODEL_GROUP_TITLE/u);
    }
  } finally { store.close(); }
});

test('a pending completed turn becomes eligible without any new outcome or model call', async t => {
  const f = await fixture(t), snapshot = await f.snapshot();
  snapshot.turns = [{ ...f.turns[0], status: 'inProgress', completedAt: null }];
  const first = await f.build({ snapshot }); assert.equal(first.results[0].status, 'pending'); assert.equal(first.results[0].reason, 'turn_incomplete');
  assert.equal(first.results[0].sourceRevision, 1);
  const done = await f.build({ outcomes: [], records: first.records });
  assert.equal(done.results[0].status, 'eligible'); assert.equal(done.results[0].sourceWorkId, first.results[0].sourceWorkId);
  assert.equal(done.results[0].sourceRevision, 2);
});

test('promises, negations, conditional readiness and non-action requests cannot qualify', async t => {
  const f = await fixture(t);
  for (const text of ['Сделаю отчёт.', 'Не готово. Отчёт не создан.', 'Если отчёт будет готов, пришлю файл.', 'Планирую создать файл.', 'Готово?', 'Не готово. Ранее написал «готово» ошибочно.']) {
    const snapshot = await f.snapshot([f.events[0], { ...f.events[1], text: `${text} [Файл](<${f.filename}>).` }]);
    const built = await f.build({ snapshot });
    assert.equal(built.results[0].status, 'pending', text);
    assert.equal(built.results[0].reason, 'completion_not_explicit', text);
  }
  const snapshot = await f.snapshot([{ ...f.events[0], text: 'Что ты сделал вчера?' }, f.events[1]]);
  const missing = await f.build({ snapshot }); assert.equal(missing.results[0].reason, 'request_missing');
  const learning = await f.snapshot([{ ...f.events[0], text: 'Как создать отчёт?' }, f.events[1]]);
  assert.equal((await f.build({ snapshot: learning })).results[0].reason, 'request_missing');
  assert.equal(hasExplicitCompletion('Готово. Нужна дальнейшая проверка.'), true);
});

test('inferred actors, missing final phase and unsupported source IDs stay unawardable', async t => {
  const f = await fixture(t);
  for (const extra of [{ actor: 'unknown' }, { actor: 'user' }, { status: 'inferred' }]) {
    const built = await f.build({ outcomes: [outcome([id(2)], 'Текст', extra)] }); assert.equal(built.results[0].status, 'pending');
  }
  const snapshot = await f.snapshot([f.events[0], { ...f.events[1], phase: 'commentary' }]);
  assert.equal((await f.build({ snapshot })).results[0].reason, 'source_not_final');
  assert.deepEqual((await f.build({ outcomes: [outcome(['not-a-canonical-id'])] })).results, []);
});

test('a first-person user completion is grounded in its prompt and artifact while the agent turn is active', async t => {
  const f = await fixture(t), ignored = path.join(f.root, 'IDE-CONTEXT.md'); await fs.writeFile(ignored, 'IDE metadata is not result proof.');
  const prompt = { ...f.events[0], id: id(3), text: `# Context from my IDE setup:\nActive file: ${ignored}\n\n## My request for Codex:\nЯ лично создал отчёт.\n\n[Отчёт](<${f.filename}>)` };
  const snapshot = await f.snapshot([prompt], f.threads, [{ ...f.turns[0], status: 'inProgress', completedAt: null }]);
  assert.deepEqual(snapshot.events[0].resultArtifacts.map(ref => ref.relativePath), ['REPORT.md']);
  const first = await f.build({ snapshot, outcomes: [outcome([id(3)], 'Модельный общий итог', { actor: 'user' })] });
  assert.equal(first.results[0].status, 'eligible'); assert.equal(first.results[0].actor, 'user'); assert.equal(first.results[0].completedAt, prompt.at);
  assert.equal(first.results[0].title, 'Я лично создал отчёт.'); assert.equal(first.records[0].origin.kind, 'user');
  const completed = await f.build({ snapshot: { ...snapshot, turns: f.turns }, outcomes: [], records: first.records });
  assert.equal(completed.results[0].sourceRevision, 1); assert.equal(completed.results[0].sourceWorkId, first.results[0].sourceWorkId);
  const awarded = applyActivityResults({ activityProfileId: 'profile:user-results', activityAwards: [], completions: [], createdAt: `${day}T00:00:00Z` }, first.results, now);
  const replay = applyActivityResults(awarded.state, completed.results, now);
  assert.equal(replay.ok, true); assert.equal(replay.addedXp, 0); assert.equal(activityXp(replay.state), 10);
});

test('user requests, plans, quotes, other people and negations cannot borrow an existing artifact award', async t => {
  const f = await fixture(t), agent = await f.build();
  for (const text of ['Создай отчёт.', 'Я создам отчёт.', 'Я планирую создать отчёт.', 'Если я создал отчёт, проверь его.', 'Я создал бы отчёт.', 'Я не создал отчёт.', 'Я создал отчёт, но он ещё не готов.', 'Я создал отчёт?', 'Друг создал отчёт.', 'Друг сказал: «Я создал отчёт».', 'Друг сказал:\nЯ создал отчёт.', '> Я создал отчёт.', '```text\nЯ создал отчёт.\n```', '"I created the report."', 'I will create the report.', 'I did not create the report.', 'I created the report but it is not finished.']) {
    assert.equal(hasExplicitSelfCompletion(text), false, text);
    const prompt = { ...f.events[0], id: id(3), text: `${text}\n\n[Файл](<${f.filename}>)` };
    const built = await f.build({ snapshot: await f.snapshot([prompt]), outcomes: [outcome([id(3)], 'Пользовательский итог', { actor: 'user' })], records: agent.records });
    assert.equal(built.results[0].status, 'pending', text); assert.equal(built.results[0].actor, 'user');
  }
  for (const text of ['Я сделал отчёт.', 'Сегодня я сам закончил отчёт.', 'Я написала отчёт.', 'I created the report.', "I've just built the report."]) assert.equal(hasExplicitSelfCompletion(text), true, text);
});

test('an own completion cannot borrow its only artifact link from quoted or fenced foreign text', async t => {
  const f = await fixture(t), link = `Я создал отчёт [Файл](<${f.filename}>).`;
  for (const foreign of [`Друг сказал:\n> ${link}`, `Друг прислал пример:\n\`\`\`text\n${link}\n\`\`\``, `Пример:\n~~~text\n${link}\n~~~`, `Друг сказал: «${link}»`, `Друг сказал: "${link}"`]) {
    const prompt = { ...f.events[0], id: id(3), text: `Я сделал заметку.\n\n${foreign}` }, snapshot = await f.snapshot([prompt]);
    assert.equal(hasExplicitSelfCompletion(prompt.text), true);
    assert.deepEqual(snapshot.events[0].resultArtifacts, []);
    const built = await f.build({ snapshot, outcomes: [outcome([id(3)], 'Собственный результат', { actor: 'user' })] });
    assert.equal(built.results[0].status, 'pending'); assert.equal(built.results[0].reason, 'artifact_missing');
    const award = applyActivityResults({ activityProfileId: 'profile:mixed-proof', activityAwards: [], completions: [], createdAt: `${day}T00:00:00Z` }, built.results, now);
    assert.equal(award.ok, true); assert.equal(activityXp(award.state), 0);
  }
  const own = { ...f.events[0], id: id(3), text: `Я создал отчёт. [Файл](<${f.filename}>)\n\nДруг сказал:\n> ${link}` };
  const allowed = await f.build({ snapshot: await f.snapshot([own]), outcomes: [outcome([id(3)], 'Собственный результат', { actor: 'user' })] });
  assert.equal(allowed.results[0].status, 'eligible');
});

test('user proof must exist and remain in the safe allowlist; source correction keeps one versioned identity', async t => {
  const f = await fixture(t), prompt = { ...f.events[0], id: id(3), text: `Я создал отчёт. [Файл](<${f.filename}>)` }, ownOutcome = outcome([id(3)], 'Свой отчёт', { actor: 'user' });
  await fs.rm(f.filename);
  const missing = await f.build({ snapshot: await f.snapshot([prompt]), outcomes: [ownOutcome] });
  assert.equal(missing.results[0].status, 'pending'); assert.equal(missing.results[0].reason, 'artifact_missing');
  await fs.writeFile(f.filename, 'User delivered artifact.');
  const ready = await f.build({ snapshot: await f.snapshot([prompt]), outcomes: [ownOutcome], records: missing.records });
  assert.equal(ready.results[0].status, 'eligible'); assert.equal(ready.results[0].sourceRevision, 2);
  const negative = { ...prompt, text: `Я не создал отчёт. [Файл](<${f.filename}>)` };
  const revoked = await f.build({ snapshot: await f.snapshot([negative]), outcomes: [ownOutcome], records: ready.records });
  assert.equal(revoked.results[0].status, 'revoked'); assert.equal(revoked.results[0].sourceRevision, 3);
  const restored = await f.build({ snapshot: await f.snapshot([prompt]), outcomes: [ownOutcome], records: revoked.records });
  assert.equal(restored.results[0].sourceWorkId, ready.results[0].sourceWorkId); assert.equal(restored.results[0].sourceRevision, 4);
  const secret = path.join(f.root, '.env'); await fs.writeFile(secret, 'SYNTHETIC_ONLY=fixture'); let opens = 0;
  const blocked = await f.build({ snapshot: await f.snapshot([{ ...prompt, text: `Я сохранил настройки. [Файл](<${secret}>)` }]), outcomes: [ownOutcome], filesystem: { ...fs, open: (...args) => { opens++; return fs.open(...args); } } });
  assert.equal(blocked.results[0].status, 'pending'); assert.equal(blocked.results[0].reason, 'artifact_sensitive'); assert.equal(opens, 0);
});

test('user prompt units and the agent result in one turn keep distinct identities and canonical times', async t => {
  const f = await fixture(t), baseline = await f.build(), files = [path.join(f.root, 'OWN-ONE.md'), path.join(f.root, 'OWN-TWO.md')];
  await Promise.all(files.map((filename, index) => fs.writeFile(filename, `Own synthetic artifact ${index}.`)));
  const prompts = files.map((filename, index) => ({ ...f.events[0], id: id(index + 3), at: `${day}T08:01:${index + 10}Z`, text: `Я создал собственный отчёт ${index + 1}. [Файл](<${filename}>)` }));
  const built = await f.build({ snapshot: await f.snapshot([...f.events, ...prompts]), outcomes: [outcome(), outcome(prompts.map(prompt => prompt.id), 'Собственные отчёты', { actor: 'user' })] });
  assert.equal(built.results.length, 3); assert.equal(new Set(built.results.map(result => result.sourceWorkId)).size, 3);
  assert.equal(built.results.find(result => result.actor === 'agent').sourceWorkId, baseline.results[0].sourceWorkId);
  assert.deepEqual(new Set(built.results.filter(result => result.actor === 'user').map(result => result.completedAt)), new Set(prompts.map(prompt => prompt.at)));
  assert.equal(built.results.every(result => result.status === 'eligible'), true);
  const joint = await f.build({ outcomes: [outcome([id(2)], 'Совместная работа', { actor: 'joint' })] });
  assert.equal(joint.results[0].status, 'eligible'); assert.equal(joint.results[0].actor, 'joint');
});

test('cross-actor artifact retellings reuse one award while a new explicit user completion of a changed version is separate', async t => {
  const f = await fixture(t), original = await f.snapshot(), agent = await f.build();
  const prompt = { ...f.events[0], id: id(3), turnId: 'own-turn', at: `${day}T09:00:00Z`, text: `Я создал отчёт. [Файл](<${f.filename}>)` };
  const userSnapshot = await f.snapshot([prompt], f.threads, [{ ...f.turns[0], id: 'own-turn', status: 'inProgress', completedAt: null }]);
  const ownOutcome = outcome([id(3)], 'Свой отчёт', { actor: 'user' });
  const retold = await f.build({ snapshot: userSnapshot, outcomes: [ownOutcome], records: agent.records, lookupSources: () => original });
  assert.equal(retold.results[0].sourceWorkId, agent.results[0].sourceWorkId); assert.equal(retold.results[0].sourceRevision, 1);
  const profile = { activityProfileId: 'profile:cross-actor', activityAwards: [], completions: [], createdAt: `${day}T00:00:00Z` };
  const awarded = applyActivityResults(profile, agent.results, now), replay = applyActivityResults(awarded.state, retold.results, now);
  assert.equal(replay.ok, true); assert.equal(replay.addedXp, 0); assert.equal(activityXp(replay.state), 10);
  const own = await f.build({ snapshot: userSnapshot, outcomes: [ownOutcome] });
  const reverse = await f.build({ records: own.records, lookupSources: () => userSnapshot });
  assert.equal(reverse.results[0].sourceWorkId, own.results[0].sourceWorkId); assert.equal(reverse.results[0].sourceRevision, 1);
  await fs.writeFile(f.filename, 'A new explicitly completed user version.');
  const next = { ...prompt, id: id(4), at: `${day}T09:30:00Z`, text: `Я обновил отчёт и добавил новую главу. [Файл](<${f.filename}>)` };
  const changed = await f.build({ snapshot: await f.snapshot([prompt, next]), outcomes: [outcome([id(4)], 'Новая собственная работа', { actor: 'user' })], records: own.records });
  assert.equal(changed.results.length, 2); assert.equal(changed.results.every(result => result.status === 'eligible'), true);
  assert.notEqual(changed.results.find(result => result.sourceWorkId !== own.results[0].sourceWorkId).sourceWorkId, own.results[0].sourceWorkId);
  assert.equal(changed.results.find(result => result.sourceWorkId === own.results[0].sourceWorkId).sourceRevision, 1);
});

test('missing proof is pending, while a previously observed artifact remains historical after cleanup', async t => {
  const f = await fixture(t); await fs.rm(f.filename);
  const first = await f.build(); assert.equal(first.results[0].status, 'pending'); assert.equal(first.results[0].reason, 'artifact_missing');
  await fs.writeFile(f.filename, 'A delivered artifact.');
  const ready = await f.build({ outcomes: [], records: first.records }); assert.equal(ready.results[0].status, 'eligible');
  await fs.rm(f.filename);
  const cleaned = await f.build({ outcomes: [], records: ready.records, now: new Date(`${day}T12:00:00Z`) });
  assert.equal(cleaned.results[0].status, 'eligible'); assert.equal(cleaned.results[0].reason, 'historical_artifact');
  assert.deepEqual(cleaned.results[0].proof, ready.results[0].proof);
  assert.equal(cleaned.results[0].sourceRevision, ready.results[0].sourceRevision);
});

test('a corrected canonical completion revokes and restoration retains the same work identity', async t => {
  const f = await fixture(t), first = await f.build();
  assert.equal(first.results[0].sourceRevision, 1);
  const snapshot = await f.snapshot([f.events[0], { ...f.events[1], text: `Не готово. Отчёт не создан. [Файл](<${f.filename}>).` }]);
  const corrected = await f.build({ snapshot, outcomes: [], records: first.records });
  assert.equal(corrected.results[0].status, 'revoked'); assert.equal(corrected.results[0].reason, 'source_corrected');
  assert.equal(corrected.results[0].sourceRevision, 2);
  const restored = await f.build({ records: corrected.records });
  assert.equal(restored.results[0].status, 'eligible'); assert.equal(restored.results[0].sourceWorkId, first.results[0].sourceWorkId);
  assert.equal(restored.results[0].sourceRevision, 3);
});

test('new action plus changed artifact version can qualify separately without revoking the historical work', async t => {
  const f = await fixture(t), first = await f.build(); await fs.writeFile(f.filename, 'Updated artifact version.');
  const request = { ...f.events[0], id: id(3), turnId: 'new-turn', at: `${day}T09:00:00Z`, text: 'Обнови отчёт, добавь новую главу.' };
  const completion = { ...f.events[1], id: id(4), turnId: 'new-turn', at: `${day}T09:01:00Z`, text: `Готово. Отчёт обновлён [Файл](<${f.filename}>).` };
  const snapshot = await f.snapshot([...f.events, request, completion], f.threads, [...f.turns, { ...f.turns[0], id: 'new-turn', startedAt: request.at, completedAt: `${day}T09:02:00Z` }]);
  const built = await f.build({ snapshot, outcomes: [outcome([id(4)])], records: first.records });
  assert.equal(built.results.length, 2); assert.equal(new Set(built.results.map(result => result.sourceWorkId)).size, 2);
  assert.equal(built.results.every(result => result.status === 'eligible'), true);
  assert.equal(built.results.find(result => result.sourceWorkId === first.results[0].sourceWorkId).reason, 'historical_artifact');
});

test('changed file under the same original request is a path-only collision, not a second award', async t => {
  const f = await fixture(t), first = await f.build(); await fs.writeFile(f.filename, 'Another version without a new request.');
  const completion = { ...f.events[1], id: id(4), turnId: 'continued', at: `${day}T09:01:00Z` };
  const snapshot = await f.snapshot([...f.events, completion], f.threads, [...f.turns, { ...f.turns[0], id: 'continued', startedAt: `${day}T09:00:00Z`, completedAt: `${day}T09:02:00Z` }]);
  const built = await f.build({ snapshot, outcomes: [outcome([id(4)])], records: first.records });
  assert.equal(built.results.filter(result => result.status === 'eligible').length, 1);
  assert.ok(built.results.some(result => result.status === 'pending' && result.reason === 'artifact_path_collision'));
});

test('sensitive files and links escaping a scope are never opened for content', async t => {
  const f = await fixture(t), outside = path.join(f.base, 'outside.md'); await fs.writeFile(outside, 'Synthetic outside content.');
  const sensitive = path.join(f.root, '.env'); await fs.writeFile(sensitive, 'SYNTHETIC_ONLY=1');
  let opens = 0;
  const filesystem = { ...fs, open: async (...args) => { opens++; return fs.open(...args); } };
  for (const filename of [sensitive, outside]) {
    const events = await captureArtifactRefs({ events: [f.events[0], { ...f.events[1], text: `Готово. Создан файл [Файл](<${filename}>).` }], threads: f.threads, scopes: f.scopes, filesystem });
    const built = await f.build({ snapshot: { events, threads: f.threads, turns: f.turns }, filesystem });
    assert.equal(built.results[0].status, 'pending');
  }
  assert.equal(opens, 0);
});

test('an in-scope junction to an outside artifact is rejected before any content read', async t => {
  const f = await fixture(t), outside = path.join(f.base, 'outside'); await fs.mkdir(outside); await fs.writeFile(path.join(outside, 'REPORT.md'), 'Outside.');
  const link = path.join(f.root, 'link'); await fs.symlink(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
  let opens = 0; const filesystem = { ...fs, open: async (...args) => { opens++; return fs.open(...args); } };
  const events = await captureArtifactRefs({ events: [f.events[0], { ...f.events[1], text: `Готово. Создан файл [Файл](<${path.join(link, 'REPORT.md')}>).` }], threads: f.threads, scopes: f.scopes });
  const built = await f.build({ snapshot: { events, threads: f.threads, turns: f.turns }, filesystem });
  assert.equal(built.results[0].reason, 'artifact_outside_scope'); assert.equal(opens, 0);
});

test('two in-scope paths resolving to the same artifact share its version alias and revision', async t => {
  const f = await fixture(t), original = await f.snapshot(), first = await f.build();
  const link = path.join(f.root, 'alias'); await fs.symlink(f.root, link, process.platform === 'win32' ? 'junction' : 'dir');
  const thread = { ...f.threads[0], id: 'alias-thread', sessionId: 'alias-session' };
  const completion = { ...f.events[1], id: id(6), threadId: thread.id, turnId: 'alias-turn', text: `Готово. Создан файл [Файл](<${path.join(link, 'REPORT.md')}>).` };
  const snapshot = await f.snapshot([completion], [thread], [{ ...f.turns[0], id: 'alias-turn', threadId: thread.id }]);
  const aliased = await f.build({ snapshot, outcomes: [outcome([id(6)])], records: first.records, lookupSources: () => original });
  assert.equal(aliased.results[0].sourceWorkId, first.results[0].sourceWorkId);
  assert.equal(aliased.results[0].sourceRevision, first.results[0].sourceRevision);
});

test('oversized files are not hashed and reference capture is bounded', async t => {
  const f = await fixture(t); await fs.writeFile(f.filename, Buffer.alloc(8 * 1024 * 1024 + 1));
  const built = await f.build(); assert.equal(built.results[0].reason, 'artifact_too_large');
  const text = `Готово. Созданы файлы ${Array.from({ length: 20 }, (_, index) => `[file](<${path.join(f.root, `file-${index}.md`)}> )`).join(' ')}`;
  const captured = await captureArtifactRefs({ events: [{ ...f.events[1], text }], threads: f.threads, scopes: f.scopes });
  assert.ok(captured[0].resultArtifacts.length <= 8);
});

test('registry aliases and public report commit atomically, and survive reopening', async t => {
  const f = await fixture(t), built = await f.build(), directory = path.join(f.base, 'data'), store = new ActivityStore(directory);
  try {
    store.saveActivityReport(day, 'first', { revision: 1, results: built.results }, built.records);
    const conflict = structuredClone(built.records[0]); conflict.sourceWorkId = `codex-work:${'f'.repeat(64)}`; conflict.result.sourceWorkId = conflict.sourceWorkId;
    assert.throws(() => store.saveActivityReport(day, 'bad', { revision: 2 }, [conflict]), /alias conflict/u);
    assert.equal(store.report(day).report.revision, 1); assert.equal(store.activityResults().length, 1);
    const reopened = new ActivityStore(directory);
    try { assert.equal(reopened.activityResults()[0].sourceWorkId, built.results[0].sourceWorkId); assert.equal(reopened.activityResults()[0].sourceRevision, 1); } finally { reopened.close(); }
  } finally { store.close(); }
});

test('a persisted pending identity merges above both source revisions and grants once after registry reopening', async t => {
  const f = await fixture(t), original = await f.snapshot(), first = await f.build(), directory = path.join(f.base, 'alias-data');
  let store = new ActivityStore(directory);
  const thread = { ...f.threads[0], id: 'other-thread', sessionId: 'other-session' };
  const completion = { ...f.events[1], id: id(5), threadId: thread.id, turnId: 'other-turn' };
  const turn = { ...f.turns[0], id: 'other-turn', threadId: thread.id };
  try {
    store.saveActivityReport(day, 'first', { results: first.results }, first.records);
    await fs.rm(f.filename);
    const snapshot = await f.snapshot([completion], [thread], [turn]);
    const pending = await f.build({ snapshot, outcomes: [outcome([id(5)])], records: store.activityResults(), lookupSources: () => original });
    assert.equal(pending.results[0].status, 'pending');
    assert.equal(pending.results[0].sourceRevision, 1);
    let client = applyActivityResults({ activityProfileId: 'profile:synthetic-results', activityAwards: [], completions: [], createdAt: `${day}T00:00:00Z` }, pending.results, now);
    assert.equal(client.ok, true); assert.equal(activityXp(client.state), 0);
    store.saveActivityReport(day, 'pending', { results: pending.results }, pending.records, pending.retiredIds);
    assert.equal(store.activityResults().length, 2);
    await fs.writeFile(f.filename, 'Initial artifact.');
    const collapsed = await f.build({ snapshot, outcomes: [outcome([id(5)])], records: store.activityResults(), lookupSources: () => original });
    assert.equal(collapsed.results[0].sourceWorkId, first.results[0].sourceWorkId);
    assert.equal(collapsed.results[0].sourceRevision, Math.max(first.results[0].sourceRevision, pending.results[0].sourceRevision) + 1);
    assert.equal(collapsed.results[0].status, 'eligible'); assert.equal(collapsed.retiredIds.length, 1);
    client = applyActivityResults(client.state, collapsed.results, now);
    assert.equal(client.ok, true); assert.equal(client.addedXp, 10); assert.equal(activityXp(client.state), 10);
    store.saveActivityReport(day, 'collapsed', { results: collapsed.results }, collapsed.records, collapsed.retiredIds);
    assert.equal(store.activityResults().length, 1);
    assert.equal(store.report(day).report.results[0].sourceWorkId, first.results[0].sourceWorkId);
    store.close(); store = new ActivityStore(directory);
    const replay = await f.build({ snapshot, outcomes: [outcome([id(5)])], records: store.activityResults(), lookupSources: () => original });
    assert.equal(replay.results[0].sourceRevision, collapsed.results[0].sourceRevision);
    const repeated = applyActivityResults(JSON.parse(JSON.stringify(client.state)), replay.results, now);
    assert.equal(repeated.ok, true); assert.equal(repeated.addedXp, 0); assert.equal(activityXp(repeated.state), 10);
    assert.equal(repeated.state.activityAwards.filter(receipt => receipt.status === 'active' && !receipt.mergedInto).length, 1);
  } finally { store.close(); }
});

test('a persisted pending merge cannot overflow either work source revision or modify its saved registry', async t => {
  const f = await fixture(t), original = await f.snapshot(), first = await f.build(), directory = path.join(f.base, 'revision-limit-data'), store = new ActivityStore(directory);
  const thread = { ...f.threads[0], id: 'other-thread', sessionId: 'other-session' };
  const completion = { ...f.events[1], id: id(5), threadId: thread.id, turnId: 'other-turn' };
  const turn = { ...f.turns[0], id: 'other-turn', threadId: thread.id };
  try {
    store.saveActivityReport(day, 'first', { results: first.results }, first.records);
    await fs.rm(f.filename);
    const snapshot = await f.snapshot([completion], [thread], [turn]);
    const pending = await f.build({ snapshot, outcomes: [outcome([id(5)])], records: store.activityResults(), lookupSources: () => original });
    store.saveActivityReport(day, 'pending', { results: pending.results }, pending.records);
    await fs.writeFile(f.filename, 'Initial artifact.');
    const saved = store.activityResults();
    for (const target of saved) {
      const records = structuredClone(saved), atLimit = records.find(record => record.sourceWorkId === target.sourceWorkId);
      atLimit.sourceRevision = Number.MAX_SAFE_INTEGER; atLimit.result.sourceRevision = Number.MAX_SAFE_INTEGER;
      await assert.rejects(f.build({ snapshot, outcomes: [outcome([id(5)])], records, lookupSources: () => original }), /revision limit/u);
    }
    assert.deepEqual(store.activityResults(), saved); assert.equal(store.report(day).fingerprint, 'pending');
  } finally { store.close(); }
});

test('cancellation during bounded hashing closes the file and produces no result', async t => {
  const f = await fixture(t), controller = new AbortController(); let closed = 0;
  const filesystem = { ...fs, open: async (...args) => {
    const handle = await fs.open(...args);
    return { stat: () => handle.stat(), read: async (...readArgs) => { const value = await handle.read(...readArgs); controller.abort(); return value; }, close: async () => { closed++; await handle.close(); } };
  } };
  await assert.rejects(f.build({ filesystem, signal: controller.signal }), { name: 'AbortError' });
  assert.equal(closed, 1);
});

test('service refreshes raw metadata once and evaluates cached analysis on a turn-only completion update', async t => {
  const f = await fixture(t), directory = path.join(f.base, 'service'), store = new ActivityStore(directory);
  let stage = 0, analysisCalls = 0; const checkpoints = [];
  const service = createActivityService({ directory, store, scopes: f.scopes, clock: () => now, collect: async options => {
    checkpoints.push(options.checkpoint);
    return { events: stage ? [] : f.events, threads: f.threads, turns: stage ? f.turns : [{ ...f.turns[0], completedAt: null, status: 'inProgress' }], checkpoint: { version: 1, synthetic: true }, coverage: { complete: true, issues: [] } };
  }, analyze: async ({ events }) => { analysisCalls++; assert.equal(events.some(event => Object.hasOwn(event, 'resultArtifacts')), false); return { summary: 'Агент сообщил о готовом отчёте.', topics: [], outcomes: [outcome()], nextSteps: [], coverage: { complete: true, issues: [] } }; } });
  try {
    const first = await service.sync(day); assert.equal(first.results[0].status, 'pending'); stage = 1;
    const second = await service.sync(day); assert.equal(second.results[0].status, 'eligible'); assert.equal(analysisCalls, 1);
    assert.deepEqual(checkpoints[0], {}); assert.equal(checkpoints[1].resultMetadataVersion, 3);
    assert.ok(second.evidence.some(event => event.id === id(1))); assert.ok(second.evidence.some(event => event.id === id(2)));
    assert.equal(JSON.stringify(second.results).includes(f.root), false);
  } finally { await service.close(); store.close(); }
});

test('current metadata backfills user artifact refs once and reuses analysis through proof and agent-turn updates', async t => {
  const f = await fixture(t), directory = path.join(f.base, 'user-backfill'), store = new ActivityStore(directory);
  const prompt = { ...f.events[0], id: id(3), text: `Я создал отчёт. [Файл](<${f.filename}>)` };
  await fs.rm(f.filename);
  let stage = 0, modelCalls = 0; const checkpoints = [];
  const service = createActivityService({ directory, store, scopes: f.scopes, clock: () => now,
    collect: async options => {
      checkpoints.push(options.checkpoint);
      return { events: stage < 2 ? [prompt] : [], threads: f.threads, turns: stage < 2 ? [{ ...f.turns[0], status: 'inProgress', completedAt: null }] : f.turns, checkpoint: { version: 1 }, coverage: { complete: true, issues: [] } };
    },
    analyze: async ({ events }) => { modelCalls++; assert.equal(events.some(event => Object.hasOwn(event, 'resultArtifacts')), false); return { summary: 'Свой результат по самоотчёту.', topics: [], outcomes: [outcome([id(3)], 'Свой результат', { actor: 'user' })], nextSteps: [], coverage: { complete: true, issues: [] } }; },
  });
  try {
    const missing = await service.sync(day); assert.equal(missing.results[0].status, 'pending');
    const dataKey = `${missing.sourceScopeKey}:${day}`, old = store.day(dataKey);
    store.applyHistory(dataKey, { ...old, events: old.events.map(event => ({ ...event, resultArtifacts: [], resultMetadataVersion: 1 })), checkpoint: { version: 1, resultMetadataVersion: 1 } });
    await fs.writeFile(f.filename, 'User artifact after the metadata-version migration.'); stage = 1;
    const ready = await service.sync(day); assert.equal(ready.results[0].status, 'eligible'); assert.equal(ready.results[0].actor, 'user'); assert.equal(ready.results[0].sourceRevision, 2);
    assert.deepEqual(checkpoints[1], {}); assert.equal(store.checkpoint(dataKey).resultMetadataVersion, 3);
    stage = 2; const replay = await service.sync(day);
    assert.equal(checkpoints[2].resultMetadataVersion, 3); assert.equal(modelCalls, 1);
    assert.equal(replay.results[0].sourceWorkId, ready.results[0].sourceWorkId); assert.equal(replay.results[0].sourceRevision, 2);
    assert.equal(replay.results[0].completedAt, prompt.at);
  } finally { await service.close(); store.close(); }
});

test('warm metadata two is refreshed before a cached quoted artifact can keep an invalid user award', async t => {
  const f = await fixture(t), directory = path.join(f.base, 'quoted-proof-backfill'), store = new ActivityStore(directory);
  const prompt = { ...f.events[0], id: id(3), text: `Я сделал заметку.\n\nДруг сказал:\n> Я создал отчёт [Файл](<${f.filename}>).` }, ownOutcome = outcome([id(3)], 'Собственная заметка', { actor: 'user' });
  let modelCalls = 0; const checkpoints = [];
  const service = createActivityService({ directory, store, scopes: f.scopes, clock: () => now,
    collect: async options => { checkpoints.push(options.checkpoint); return { events: [prompt], threads: f.threads, turns: f.turns, checkpoint: {}, coverage: { complete: true, issues: [] } }; },
    analyze: async () => { modelCalls++; return { summary: 'Синтетический самоотчёт.', topics: [], outcomes: [ownOutcome], nextSteps: [], coverage: { complete: true, issues: [] } }; },
  });
  try {
    const first = await service.sync(day), dataKey = `${first.sourceScopeKey}:${day}`;
    assert.equal(first.results[0].status, 'pending');
    const legacy = store.day(dataKey), validRef = (await f.snapshot([{ ...prompt, text: `Я создал отчёт. [Файл](<${f.filename}>)` }])).events[0].resultArtifacts;
    legacy.events = legacy.events.map(event => ({ ...event, resultArtifacts: validRef, resultMetadataVersion: 2 }));
    const oldProjection = await f.build({ snapshot: legacy, outcomes: [ownOutcome], records: store.activityResults() });
    assert.equal(oldProjection.results[0].status, 'eligible'); assert.equal(oldProjection.results[0].sourceRevision, 2);
    store.applyHistory(dataKey, { ...legacy, checkpoint: { resultMetadataVersion: 2 } });
    store.saveActivityReport(day, store.report(day).fingerprint, { ...first, results: oldProjection.results }, oldProjection.records);
    const oldClient = applyActivityResults({ activityProfileId: 'profile:warm-quoted-proof', activityAwards: [], completions: [], createdAt: `${day}T00:00:00Z` }, oldProjection.results, now);
    assert.equal(activityXp(oldClient.state), 10);
    const fixed = await service.sync(day);
    assert.deepEqual(checkpoints[1], {}); assert.equal(store.checkpoint(dataKey).resultMetadataVersion, 3);
    assert.deepEqual(store.day(dataKey).events[0].resultArtifacts, []); assert.equal(modelCalls, 1);
    assert.equal(fixed.results[0].sourceWorkId, oldProjection.results[0].sourceWorkId); assert.equal(fixed.results[0].status, 'revoked'); assert.equal(fixed.results[0].sourceRevision, 3);
    const corrected = applyActivityResults(oldClient.state, fixed.results, now);
    assert.equal(corrected.ok, true); assert.equal(activityXp(corrected.state), 0);
  } finally { await service.close(); store.close(); }
});

test('result retention cannot disclose an old scope when its id is reused for another directory', async t => {
  const f = await fixture(t), built = await f.build(), other = path.join(f.base, 'other-project'); await fs.mkdir(other);
  const snapshot = { events: [], threads: [], turns: [], coverage: { complete: true, issues: [] } };
  let lookedUp = false;
  const hidden = await f.build({ snapshot, outcomes: [], scopes: [{ ...f.scopes[0], cwd: other }], records: built.records, lookupSources: () => { lookedUp = true; throw new Error('Old scope should not be read'); } });
  assert.deepEqual(hidden.results, []); assert.equal(lookedUp, false);
});

test('unclassified automated sources are not eligible even with an artifact', async t => {
  const f = await fixture(t);
  for (const source of ['exec', 'unknown']) {
    const snapshot = await f.snapshot(f.events, [{ ...f.threads[0], source }]);
    const built = await f.build({ snapshot }); assert.equal(built.results[0].reason, 'source_unverified'); assert.equal(built.results[0].status, 'pending');
  }
});

test('same roots in a different day namespace cannot disclose a registry result with no currently visible completion', async t => {
  const f = await fixture(t), built = await f.build(); let lookedUp = false;
  const hidden = await f.build({ snapshot: { events: [], threads: [], turns: [], coverage: { complete: true, issues: [] } }, outcomes: [], records: built.records, lookupSources: () => { lookedUp = true; throw new Error('Hidden source must not be loaded'); } });
  assert.deepEqual(hidden.results, []); assert.equal(lookedUp, false);
});

test('canonical source revisions survive reopening and SQLite rejects an older public state', async t => {
  const f = await fixture(t), initial = await f.build(), directory = path.join(f.base, 'revision-data');
  let store = new ActivityStore(directory);
  try {
    store.saveActivityReport(day, 'eligible-1', { results: initial.results }, initial.records);
    const snapshot = await f.snapshot([f.events[0], { ...f.events[1], text: `Не готово. Отчёт не создан. [Файл](<${f.filename}>).` }]);
    const revoked = await f.build({ snapshot, records: store.activityResults() });
    assert.equal(revoked.results[0].sourceRevision, 2);
    store.saveActivityReport(day, 'revoked-2', { results: revoked.results }, revoked.records);
    store.close(); store = new ActivityStore(directory);
    assert.equal(store.activityResults()[0].sourceRevision, 2);
    assert.throws(() => store.saveActivityReport(day, 'stale-1', { results: initial.results }, initial.records), /Stale activity result revision/u);
    assert.equal(store.report(day).fingerprint, 'revoked-2');
    const restored = await f.build({ records: store.activityResults() });
    assert.equal(restored.results[0].sourceRevision, 3);
    store.saveActivityReport(day, 'restored-3', { results: restored.results }, restored.records);
    store.close(); store = new ActivityStore(directory);
    const replay = await f.build({ records: store.activityResults(), now: new Date(`${day}T11:00:00Z`) });
    assert.equal(replay.results[0].sourceRevision, 3);
    assert.equal(replay.results[0].sourceWorkId, initial.results[0].sourceWorkId);
  } finally { store.close(); }
});
