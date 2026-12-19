import { createHash } from 'node:crypto';
import { activityConfig } from './config.mjs';
import { ActivityStore } from './store.mjs';
import { collectHistory } from './codex-history.mjs';
import { analyzeActivity, redactActivityText, ANALYSIS_VERSION } from './analyze.mjs';
import { elapsedSeconds, localDay, shiftDay, validDay } from './dates.mjs';
import { acquireActivityLock } from './lock.mjs';
import { captureArtifactRefs, buildActivityResults, RESULT_METADATA_VERSION } from './results.mjs';

const fingerprint = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const blankAnalysis = { summary: 'В выбранных источниках за этот день пока нет диалогов.', topics: [], outcomes: [], nextSteps: [] };

export function createActivityService(options = {}) {
  const config = activityConfig(options);
  const store = options.store || new ActivityStore(config.directory);
  const collect = options.collect || collectHistory, analyze = options.analyze || analyzeActivity;
  const clock = options.clock || (() => new Date());
  const statuses = new Map();
  const jobs = new Map();
  const scopeKey = fingerprint({ scopes: config.scopes.map(({ id, cwd }) => ({ id, cwd })), timezone: config.timezone });
  let running = null, controller = null, timer = null, closed = false;
  let chain = Promise.resolve();
  let closing = null;

  function status(day) {
    return { ...(statuses.get(day) || store.metadata(`status:${scopeKey}:${day}`) || { lastSuccessAt: null, lastError: null }), running: jobs.has(day) };
  }

  function report(day) {
    const saved = store.report(day)?.report;
    return saved?.sourceScopeKey === scopeKey ? saved : null;
  }

  function listReports() {
    return store
      .allReports()
      .filter(item => item && ((item.results?.length || 0) > 0 || (item.topics?.length || 0) > 0 || (item.outcomes?.length || 0) > 0 || (item.prompts?.length || 0) > 0));
  }

  async function perform(day) {
    if (closed) throw new Error('Activity service closed');
    controller = new AbortController();
    running = day;
    const previousStatus = status(day), attempt = clock().toISOString();
    statuses.set(day, { ...previousStatus, lastAttemptAt: attempt, lastError: null });
    let release;
      try {
        release = acquireActivityLock(config.directory);
        const dataKey = `${scopeKey}:${day}`;
        const sourceCutoff = clock();
        const checkpoint = store.checkpoint(dataKey);
        const history = await collect({ codexPath: config.codexPath, scopes: config.scopes, date: day, timezone: config.timezone, checkpoint: checkpoint.resultMetadataVersion === RESULT_METADATA_VERSION ? checkpoint : {}, signal: controller.signal, now: sourceCutoff });
        history.events = await captureArtifactRefs({ events: history.events, threads: history.threads, scopes: config.scopes, signal: controller.signal });
        history.checkpoint = { ...history.checkpoint, resultMetadataVersion: RESULT_METADATA_VERSION };
        history.events = history.events.map(event => ({ ...event, text: redactActivityText(event.text) }));
        history.threads = history.threads.map(thread => ({ ...thread, title: redactActivityText(thread.title) }));
        store.applyHistory(dataKey, history);
        const snapshot = store.day(dataKey), previous = store.report(day);
        const cleanEvents = snapshot.events.map(event => ({ ...event, text: redactActivityText(event.text) }));
        const cleanThreads = snapshot.threads.map(thread => ({ ...thread, title: redactActivityText(thread.title) }));
        if (snapshot.events.some((event, index) => event.text !== cleanEvents[index].text) || snapshot.threads.some((thread, index) => thread.title !== cleanThreads[index].title)) {
          store.applyHistory(dataKey, { ...snapshot, events: cleanEvents, threads: cleanThreads, checkpoint: store.checkpoint(dataKey) });
        }
        snapshot.events = cleanEvents; snapshot.threads = cleanThreads;
        const allowed = new Set(config.scopes.map(scope => scope.id));
        snapshot.threads = snapshot.threads.filter(thread => allowed.has(thread.projectId));
        const threadIds = new Set(snapshot.threads.map(thread => thread.id));
        snapshot.events = snapshot.events.filter(event => threadIds.has(event.threadId));
        snapshot.turns = snapshot.turns.filter(turn => threadIds.has(turn.threadId));
        const analysisEvents = snapshot.events.map(({ resultArtifacts, resultArtifactIssue, resultMetadataVersion, ...event }) => event);
        const inputFingerprint = fingerprint({ events: analysisEvents, threads: snapshot.threads, model: config.model, timezone: config.timezone, date: day, scopeKey, analysisVersion: ANALYSIS_VERSION });
        const reusable = snapshot.events.length > 0 && previous?.report.sourceScopeKey === scopeKey && previous?.fingerprint === inputFingerprint && previous.report.analysisCoverage?.complete !== false;
        const analysis = reusable ? { summary: previous.report.summary, topics: previous.report.topics, outcomes: previous.report.outcomes, nextSteps: previous.report.nextSteps, dayScore: previous.report.dayScore ?? null, dayScoreReason: previous.report.dayScoreReason ?? '', coverage: previous.report.analysisCoverage } : snapshot.events.length ? await analyze({ events: analysisEvents, threads: snapshot.threads, date: day, timezone: config.timezone, codexPath: config.codexPath, model: config.model, signal: controller.signal, cache: { get: key => store.metadata(`analysis:${scopeKey}:${key}`), set: (key, value) => store.putMetadata(`analysis:${scopeKey}:${key}`, value) } }) : snapshot.coverage.complete ? blankAnalysis : { ...blankAnalysis, summary: 'Пока не удалось получить диалоги из выбранных источников. Итог дня ещё не собран.' };
        const finishedAt = clock().toISOString();
        const activityResults = await buildActivityResults({ snapshot, outcomes: analysis.outcomes, date: day, timezone: config.timezone, scopes: config.scopes, records: store.activityResults(), lookupSources: (ids, preferredScope) => store.activitySources(ids, preferredScope), now: clock(), scopeKey, signal: controller.signal });
        const issues = [...new Set([...(snapshot.coverage.issues || []), ...(analysis.coverage?.issues || [])])];
        const coverage = { complete: snapshot.coverage.complete && analysis.coverage?.complete !== false, issues, threadCount: snapshot.threads.length, promptCount: snapshot.events.filter(event => event.kind === 'prompt').length };
        const observedThrough = snapshot.coverage.complete ? sourceCutoff.toISOString() : previous?.report.sourceScopeKey === scopeKey ? previous.report.observedThrough : snapshot.events.at(-1)?.at || null;
        const references = new Set([...analysis.topics, ...analysis.outcomes, ...analysis.nextSteps].flatMap(item => item.evidenceIds));
        for (const value of activityResults.results) for (const id of value.evidenceIds) references.add(id);
        const evidenceEvents = new Map([...snapshot.events, ...activityResults.evidence].map(event => [event.id, event]));
        const evidenceThreads = new Map([...snapshot.threads, ...activityResults.threads].map(thread => [thread.id, thread]));
        const result = {
          format: 'lichnoe-delo.activity-report', version: 1, id: `activity:${day}`, date: day, timezone: config.timezone, sourceScopeKey: scopeKey,
          revision: (previous?.report.revision || 0) + 1, generatedAt: reusable ? previous.report.generatedAt : finishedAt, observedThrough,
          status: day < localDay(sourceCutoff, config.timezone) && coverage.complete ? 'final' : 'partial', coverage,
          metrics: { humanActiveSeconds: null, agentElapsedSeconds: observedThrough ? elapsedSeconds(snapshot.turns, day, config.timezone, observedThrough) : null },
          summary: analysis.summary, topics: analysis.topics, outcomes: analysis.outcomes, nextSteps: analysis.nextSteps,
          dayScore: Number.isInteger(analysis.dayScore) ? analysis.dayScore : null,
          dayScoreReason: typeof analysis.dayScoreReason === 'string' ? analysis.dayScoreReason : '',
          prompts: snapshot.events.filter(event => event.kind === 'prompt').map(event => ({ id: event.id, threadId: event.threadId, threadTitle: snapshot.threads.find(thread => thread.id === event.threadId)?.title || 'Диалог', text: event.text, at: event.at })),
          sources: snapshot.threads.map(thread => ({ id: thread.id, title: redactActivityText(thread.title), projectLabel: thread.projectLabel })),
          evidence: [...evidenceEvents.values()].filter(event => references.has(event.id)).map(event => ({ id: event.id, threadId: event.threadId, threadTitle: redactActivityText(evidenceThreads.get(event.threadId)?.title || 'Диалог'), kind: event.kind, at: event.at, text: redactActivityText(event.text) })),
          results: activityResults.results,
          analysisCoverage: analysis.coverage || { complete: true, issues: [] }, analysisVersion: ANALYSIS_VERSION,
        };
        controller.signal.throwIfAborted();
        store.saveActivityReport(day, inputFingerprint, result, activityResults.records, activityResults.retiredIds);
        const succeeded = { lastAttemptAt: attempt, lastSuccessAt: coverage.complete ? finishedAt : previousStatus.lastSuccessAt || null, lastError: coverage.complete ? null : 'Дневник собран частично. Часть источников или сообщений пока недоступна.' };
        statuses.set(day, succeeded); store.putMetadata(`status:${scopeKey}:${day}`, succeeded);
        return result;
      } catch (error) {
        const failed = { ...previousStatus, lastAttemptAt: attempt, lastError: error.name === 'AbortError' ? 'Обновление остановлено. Предыдущий отчёт сохранён.' : 'Не удалось обновить дневник. Предыдущий отчёт сохранён; можно повторить обновление.' };
        statuses.set(day, failed); store.putMetadata(`status:${scopeKey}:${day}`, failed);
        throw error;
      } finally { release?.(); running = null; controller = null; }
  }

  function sync(day = localDay(clock(), config.timezone)) {
    if (closed || !validDay(day)) return Promise.reject(new Error('Invalid activity request'));
    if (jobs.has(day)) return jobs.get(day);
    const promise = chain.then(() => perform(day)).finally(() => jobs.delete(day));
    jobs.set(day, promise);
    chain = promise.catch(() => {});
    return promise;
  }

  function ensure(day) {
    if (closed || jobs.has(day)) return;
    const last = status(day).lastAttemptAt;
    if (!last || clock().getTime() - Date.parse(last) >= config.intervalMs) sync(day).catch(() => {});
  }

  async function catchUp() {
    if (closed || running || jobs.size) return;
    const today = localDay(clock(), config.timezone);
    const priorDay = store.metadata(`lastCatchUpDay:${scopeKey}`);
    let current;
    try { current = await sync(today); } catch { return; }
    if (closed) return;
    const pending = new Set(store.pendingDays(scopeKey, today));
    if (validDay(priorDay) && priorDay < today) {
      for (let day = priorDay; day < today; day = shiftDay(day, 1)) pending.add(day);
    }
    for (const day of [...pending].sort()) {
      if (closed) return;
      try { if (!(await sync(day)).coverage.complete) return; } catch { return; }
    }
    if (!closed && current.coverage.complete) store.putMetadata(`lastCatchUpDay:${scopeKey}`, today);
  }

  return {
    config, report, listReports, status, sync, ensure,
    start() { if (timer || closed) return; void catchUp(); timer = setInterval(() => void catchUp(), config.intervalMs); timer.unref(); },
    close() {
      if (closing) return closing;
      closed = true; clearInterval(timer); controller?.abort();
      closing = chain.then(() => { if (!options.store) store.close(); });
      return closing;
    },
  };
}
