import { createHash } from 'node:crypto';
import * as nativeFs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactActivityText } from './analyze.mjs';
import { localDay } from './dates.mjs';

const MAX_REFS = 8, MAX_RESULTS = 256, MAX_ALIASES = 128, MAX_PROOFS = 16;
export const RESULT_METADATA_VERSION = 3;
const MAX_FILE_BYTES = 8 * 1024 * 1024, MAX_TOTAL_BYTES = 64 * 1024 * 1024, MAX_FILES = 64;
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const unique = values => [...new Set(values)];
const eventAlias = id => `event:${hash(id)}`;
const sourceAlias = (kind, id) => kind === 'user' ? `event:${hash(['user', id])}` : eventAlias(id);
const canonicalId = value => typeof value === 'string' && /^codex:[a-f0-9]{32}$/u.test(value);
const sensitiveSegment = /^(?:\.git|\.env(?:\..*)?|\.ssh|\.aws|\.azure|\.codex|node_modules|backups?|secrets?|credentials?|browser[-_]?profiles?|archived_sessions)$/iu;
const sensitiveFile = /^(?:auth(?:entication)?|credentials?|secrets?|cookies?|passwords?|tokens?|settings)(?:[._-]|$)|^(?:progress|state|profile)(?:[-_.].*)?\.json$|[-_.](?:before|backup|snapshot|export)\.json$|(?:\.bak|\.backup|\.sqlite(?:-wal|-shm)?|\.db|\.pem|\.key|\.pfx|\.p12|\.zip|\.7z|\.rar|\.tar|\.gz)$/iu;
const doneWord = /(?<![\p{L}\p{N}])(?:готов[аоы]?|сделал[аи]?|сделан[аоы]?|завершил[аи]?|заверш[её]н[аоы]?|создал[аи]?|создан[аоы]?|добавил[аи]?|добавлен[аоы]?|исправил[аи]?|исправлен[аоы]?|реализовал[аи]?|реализован[аоы]?|обновил[аи]?|обновл[её]н[аоы]?|собрал[аи]?|собран[аоы]?|настроил[аи]?|настроен[аоы]?|сохранил[аи]?|сохран[её]н[аоы]?|внедрил[аи]?|внедр[её]н[аоы]?|подготовил[аи]?|подготовлен[аоы]?|проверил[аи]?|проверен[аоы]?|оформил[аи]?|оформлен[аоы]?|написал[аи]?|написан[аоы]?|переписан[аоы]?|очищен[аоы]?|удал[её]н[аоы]?|пройден[аоы]?|протестирован[аоы]?|completed|finished|created|added|fixed|updated|saved|built|prepared|implemented|delivered|done|ready)(?![\p{L}\p{N}])/giu;
const future = /(?:планир|собираюсь|будет|будут|должен|должна|нужно|необходимо|предстоит|сделаю|создам|исправлю|если|когда|чтобы|will|plan to|going to|should|must|would|once|\bif\b)/iu;
const negativePrefix = /(?:^|[^\p{L}])(?:не|not|never|isn't|haven't|wasn't)\s+(?:[\p{L}-]+\s+){0,2}$/iu;
const action = /(?<![\p{L}])(?:сделай|сделать|добавь|исправь|реализуй|напиши|написать|создай|создать|собери|собрать|подготовь|подготовить|обнови|проверь|оформи|настрой|сохрани|внедри|удали|очисти|составь|отрендери|нарисуй|перепиши|протестируй|implement|create|build|fix|write|update|save|prepare|generate|render|test|export|refactor|add|remove)(?![\p{L}])/iu;
const recap = /(?:что (?:ты|мы|было).*(?:сделал|сделано|готов)|какой.*(?:прогресс|итог)|напомни|перескажи|расскажи.*(?:сдел|измен)|summari[sz]e|recap|what.*(?:done|changed|completed))/iu;

export function hasExplicitCompletion(text) {
  return (String(text ?? '').match(/[^\n.!?;,]+[\n.!?;,]?/gu) ?? []).some(sentence => {
    if (sentence.endsWith('?') || future.test(sentence) || /(?:ошибочно|ошибся|ошиблась|неверно сообщил|поспешил|неправда|ранее|раньше)/iu.test(sentence)) return false;
    return [...sentence.matchAll(doneWord)].some(match => !negativePrefix.test(sentence.slice(0, match.index)));
  });
}

function userBody(text) {
  const value = String(text ?? ''), marker = /(?:^|\r?\n)#{1,6}[ \t]*My request(?: for Codex)?[ \t]*:[ \t]*(?:\r?\n)?/iu.exec(value);
  return marker ? value.slice(marker.index + marker[0].length) : value;
}

function userEvidenceBody(text) {
  return userBody(text).replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/gu, '').replace(/^[ \t]*>[^\r\n]*/gmu, '').replace(/«[^»]*»|“[^”]*”|"[^"\r\n]*"|(?<!\p{L})'[^'\r\n]*'(?!\p{L})/gu, '');
}

export function hasExplicitSelfCompletion(text) {
  const body = userEvidenceBody(text).replace(/[*_`]/gu, '').replace(/^[ \t]*[-+][ \t]+/gmu, '').replace(/\r?\n/gu, ' ');
  const ownPast = /^(?:(?:сегодня|вчера|только что|уже|самостоятельно|лично|сам|сама)\s+)*я\s+(?:(?:уже|сам|сама|лично|самостоятельно|успешно|сегодня|вчера)\s+)*(?:сделал[а]?|создал[а]?|завершил[а]?|закончил[а]?|добавил[а]?|исправил[а]?|реализовал[а]?|обновил[а]?|собрал[а]?|настроил[а]?|сохранил[а]?|внедрил[а]?|подготовил[а]?|проверил[а]?|оформил[а]?|написал[а]?|переписал[а]?|протестировал[а]?)(?!\p{L})|^I(?:\s+have|['’]ve)?\s+(?:(?:already|just|personally|successfully)\s+)*(?:completed|finished|created|built|wrote|written|implemented|fixed|updated|added|saved|prepared|delivered|made|done|tested|designed)\b/iu;
  return (body.match(/[^.!?;]+[.!?;]?/gu) ?? []).some(clause => !clause.trim().endsWith('?') && !future.test(clause) && !/(?<!\p{L})(?:бы|якобы|ли|не|not|never|incomplete|unfinished)(?!\p{L})|ошибочно|ошибся|ошиблась|неверно сообщил|поспешил|неправда/iu.test(clause) && ownPast.test(clause.trim()));
}

function isActionRequest(event) {
  return event?.kind === 'prompt' && action.test(event.text) && !recap.test(event.text) && !/^\s*(?:как|почему|что такое|можно(?: ли)?|расскажи|объясни|how|why|what|explain|tell me)(?=$|[\s,?:.!])/iu.test(event.text);
}

function inside(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}

function blocked(relative) {
  if (relative.includes(':') || /[\u0000-\u001f\u007f]/u.test(relative)) return true;
  const parts = relative.replaceAll('\\', '/').split('/');
  return parts.some(part => sensitiveSegment.test(part)) || sensitiveFile.test(parts.at(-1) ?? '');
}

async function rootsFor(scopes, filesystem) {
  const roots = [];
  for (const scope of scopes) {
    try {
      const root = await filesystem.realpath(scope.cwd);
      roots.push({ ...scope, root, rootId: hash([scope.id, process.platform === 'win32' ? root.toLowerCase() : root]) });
    } catch {}
  }
  return roots.sort((a, b) => b.root.length - a.root.length);
}

function targetsFrom(text) {
  const targets = [];
  for (const match of String(text).matchAll(/\[[^\]\r\n]{0,240}\]\((?:<([^>\r\n]{1,1600})>|([^\r\n)]{1,1600}))\)/gu)) targets.push(match[1] ?? match[2]);
  for (const match of String(text).matchAll(/`([^`\r\n]{1,1600})`/gu)) targets.push(match[1]);
  for (const match of String(text).matchAll(/\b[A-Za-z]:[\\/][^\s<>"'`]+/gu)) targets.push(match[0]);
  return unique(targets).slice(0, 32);
}

function targetPath(value) {
  let target = String(value).trim().replace(/:\d+(?::\d+)?$/u, '').replace(/#L\d+(?:-L\d+)?$/u, '').replace(/[.,;!?)]+$/u, '');
  if (/^(?:https?:|\\\\)/iu.test(target)) return null;
  try {
    if (/^file:/iu.test(target)) {
      const url = new URL(target);
      if (url.hostname && url.hostname !== 'localhost') return null;
      target = fileURLToPath(url);
    } else target = decodeURIComponent(target);
  } catch { return null; }
  if (/^\/[A-Za-z]:[\\/]/u.test(target)) target = target.slice(1);
  if (target.includes('\0') || (!path.extname(target) && !path.basename(target).startsWith('.env'))) return null;
  return target;
}

export async function captureArtifactRefs({ events, threads, scopes, signal, filesystem = nativeFs }) {
  signal?.throwIfAborted();
  const roots = await rootsFor(scopes, filesystem), threadMap = new Map(threads.map(thread => [thread.id, thread]));
  return events.map(event => {
    signal?.throwIfAborted();
    const refs = new Map(); let issue = null;
    if (event.kind === 'prompt' || event.kind === 'answer' && event.phase === 'final') for (const target of targetsFrom(event.kind === 'prompt' ? userEvidenceBody(event.text) : event.text)) {
      const parsed = targetPath(target);
      if (!parsed) continue;
      const selected = path.isAbsolute(parsed) ? roots.find(root => inside(root.root, path.resolve(parsed))) : roots.find(root => root.id === threadMap.get(event.threadId)?.projectId);
      if (!selected) { if (path.isAbsolute(parsed)) issue ??= 'artifact_outside_scope'; continue; }
      const absolute = path.resolve(selected.root, parsed);
      if (!inside(selected.root, absolute)) { issue ??= 'artifact_outside_scope'; continue; }
      const relativePath = path.relative(selected.root, absolute).replaceAll('\\', '/');
      if (!relativePath || blocked(relativePath)) { issue ??= 'artifact_sensitive'; continue; }
      refs.set(`${selected.id}:${relativePath}`, { projectId: selected.id, rootId: selected.rootId, relativePath });
      if (refs.size === MAX_REFS) break;
    }
    return { ...event, resultMetadataVersion: RESULT_METADATA_VERSION, resultArtifacts: [...refs.values()], ...(issue ? { resultArtifactIssue: issue } : {}) };
  });
}

async function inspectArtifact(ref, roots, filesystem, budget, observedAt, signal) {
  signal?.throwIfAborted();
  if (!ref || typeof ref.relativePath !== 'string' || !ref.relativePath || blocked(ref.relativePath)) return { reason: 'artifact_sensitive' };
  const root = roots.find(root => root.id === ref.projectId && root.rootId === ref.rootId);
  if (!root) return { reason: 'artifact_outside_scope' };
  const absolute = path.resolve(root.root, ref.relativePath);
  if (!inside(root.root, absolute)) return { reason: 'artifact_outside_scope' };
  let handle;
  try {
    const real = await filesystem.realpath(absolute);
    if (!inside(root.root, real) || blocked(path.relative(root.root, real))) return { reason: 'artifact_outside_scope' };
    handle = await filesystem.open(real, 'r');
    const before = await handle.stat();
    if (!before.isFile()) return { reason: 'artifact_missing' };
    if (before.size > MAX_FILE_BYTES) return { reason: 'artifact_too_large' };
    if (budget.files >= MAX_FILES || budget.bytes + before.size > MAX_TOTAL_BYTES) return { reason: 'artifact_limit' };
    budget.files++; budget.bytes += before.size;
    const digest = createHash('sha256'), buffer = Buffer.alloc(65536);
    let position = 0;
    while (position < before.size) {
      signal?.throwIfAborted();
      const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, before.size - position), position);
      signal?.throwIfAborted();
      if (!bytesRead) return { reason: 'artifact_changed' };
      digest.update(buffer.subarray(0, bytesRead)); position += bytesRead;
    }
    const after = await handle.stat();
    if (after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ino !== before.ino || after.dev !== before.dev) return { reason: 'artifact_changed' };
    const canonicalRelative = path.relative(root.root, real).replaceAll('\\', '/');
    const artifactId = `artifact:${hash([root.rootId, process.platform === 'win32' ? canonicalRelative.toLowerCase() : canonicalRelative])}`;
    const contentHash = digest.digest('hex');
    return { proof: { ref, artifactId, contentHash, versionAlias: `artifact-version:${hash([artifactId, contentHash])}`, observedAt } };
  } catch { signal?.throwIfAborted(); return { reason: 'artifact_missing' }; }
  finally { await handle?.close(); }
}

function publicResult(record, changes = {}) {
  const value = { ...record.result, ...changes };
  return { format: 'lichnoe-delo.activity-result', version: 1, sourceWorkId: record.sourceWorkId, sourceRevision: record.sourceRevision ?? 1, date: record.firstDate, title: redactActivityText(value.title || 'Результат работы').replace(/\s+/gu, ' ').trim().slice(0, 240), actor: value.actor, status: value.status, reason: value.reason, completedAt: value.completedAt, evidenceIds: unique(value.evidenceIds).slice(0, MAX_ALIASES), aliases: unique(value.aliases).slice(0, MAX_ALIASES), proof: value.proof };
}

function canonicalTitle(sources) {
  const paragraphs = sources.filter(event => event.kind === 'prompt' || event.kind === 'answer' && event.phase === 'final').sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)).flatMap(event => redactActivityText(event.kind === 'prompt' ? userBody(event.text) : event.text).replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/gu, '').split(/\r?\n[ \t]*\r?\n/u));
  const selected = [];
  for (const paragraph of paragraphs) {
    const text = paragraph.replace(/!?\[[^\]\r\n]*\]\(\s*<?\[(?:url|path)\]>?\)?/gu, '').replace(/!?\[[^\]\r\n]*\]\((?:<[^>\r\n]*>|[^)\r\n]*)\)/gu, '').replace(/!?\[[^\]\r\n]*\]\[[^\]\r\n]*\]/gu, '').replace(/^[ \t]{0,3}\[[^\]\r\n]+\]:[^\r\n]*/gmu, '').replace(/<[^>\r\n]*>/gu, '').replace(/^[ \t]{0,3}(?:#{1,6}[ \t]+|>[ \t]*|[-+*][ \t]+|\d+[.)][ \t]+)/gmu, '').replace(/[*_`~]/gu, '').replace(/\s+/gu, ' ').replace(/\s+([.,;:!?])/gu, '$1').trim();
    if (!/[\p{L}\p{N}]/u.test(text) || /^(?:готов[аоы]?|сделано|выполнено|результат|итог[и]?|done|ready|completed)[.!:;\s]*$/iu.test(text)) continue;
    selected.push(text);
    if (selected.length === 2) break;
  }
  const title = selected.join(' ');
  return title.length > 240 ? `${title.slice(0, 239).replace(/\s+\S*$/u, '').trimEnd()}…` : title;
}

export async function buildActivityResults({ snapshot, outcomes, date, timezone = 'Asia/Baku', scopes, records = [], lookupSources, now = new Date(), scopeKey = '', signal, filesystem = nativeFs }) {
  signal?.throwIfAborted();
  const observedAt = new Date(now).toISOString(), roots = await rootsFor(scopes, filesystem), budget = { files: 0, bytes: 0 }, probes = new Map();
  const allRecords = new Map(records.map(record => [record.sourceWorkId, structuredClone(record)]));
  const persistedIds = new Set(allRecords.keys());
  const aliasMap = new Map();
  for (const record of allRecords.values()) for (const alias of record.result.aliases) aliasMap.set(alias, record.sourceWorkId);
  const eventMap = new Map(snapshot.events.map(event => [event.id, event]));
  const visibleIds = new Set(eventMap.keys());
  const turnMap = new Map(snapshot.turns.map(turn => [`${turn.threadId}:${turn.id}`, turn]));
  const threadMap = new Map(snapshot.threads.map(thread => [thread.id, thread]));
  const touched = new Map(), candidates = new Map(), retiredIds = new Set();
  const probe = ref => {
    const key = hash(ref);
    if (!probes.has(key)) probes.set(key, inspectArtifact(ref, roots, filesystem, budget, observedAt, signal));
    return probes.get(key);
  };
  for (const outcome of outcomes.slice(0, MAX_RESULTS)) {
    const linked = outcome.evidenceIds.filter(canonicalId).map(id => eventMap.get(id)).filter(Boolean);
    const kind = outcome.actor === 'user' ? 'user' : 'agent', preferred = linked.filter(event => event.kind === (kind === 'user' ? 'prompt' : 'answer'));
    for (const event of preferred.length ? preferred : linked.slice(0, 1)) {
      const thread = threadMap.get(event.threadId), key = `${kind}:${thread?.sessionId ?? event.threadId}:${kind === 'user' ? event.id : event.turnId ?? event.id}`;
      if (!candidates.has(key)) candidates.set(key, { kind, thread, turnId: event.turnId, sourceIds: new Set(), titles: [], actor: outcome.actor, claimStatus: outcome.status });
      const candidate = candidates.get(key); candidate.sourceIds.add(event.id); candidate.titles.push(outcome.title);
    }
  }
  async function loadSources(record) {
    const missing = unique([...record.origin.eventIds, record.origin.requestId].filter(Boolean)).filter(id => !eventMap.has(id));
    if (missing.length && lookupSources) {
      const extra = await lookupSources(missing, scopeKey || record.scopeKey);
      for (const event of extra.events ?? []) if (!eventMap.has(event.id)) eventMap.set(event.id, event);
      for (const turn of extra.turns ?? []) if (!turnMap.has(`${turn.threadId}:${turn.id}`)) turnMap.set(`${turn.threadId}:${turn.id}`, turn);
      for (const thread of extra.threads ?? []) if (!threadMap.has(thread.id)) threadMap.set(thread.id, thread);
    }
  }
  function requestFor(source, thread) {
    return [...eventMap.values()].filter(event => Date.parse(event.at) <= Date.parse(source.at) && isActionRequest(event) && (event.threadId === source.threadId || (thread?.sessionId && threadMap.get(event.threadId)?.sessionId === thread.sessionId))).sort((a, b) => Number(b.turnId === source.turnId) - Number(a.turnId === source.turnId) || b.at.localeCompare(a.at))[0];
  }
  function visibleTitle(record, candidate) {
    const fromIds = ids => canonicalTitle(ids.filter(id => visibleIds.has(id)).map(id => eventMap.get(id)).filter(Boolean));
    return fromIds(record.origin.eventIds) || fromIds(unique([...(candidate?.sourceIds ?? []), ...record.result.evidenceIds])) || 'Результат работы';
  }
  async function assess(record, candidate) {
    signal?.throwIfAborted();
    await loadSources(record);
    const sources = record.origin.eventIds.map(id => eventMap.get(id)).filter(Boolean);
    const title = visibleTitle(record, candidate);
    const base = { ...record.result, title, aliases: [...record.result.aliases], evidenceIds: unique([...record.result.evidenceIds, ...(candidate?.sourceIds ?? [])]) };
    const pending = (reason, revoke = false) => publicResult(record, { ...base, status: record.everEligible ? revoke ? 'revoked' : 'eligible' : 'pending', reason: record.everEligible && !revoke ? 'historical_artifact' : reason, proof: record.result.proof ?? null });
    if (sources.length !== record.origin.eventIds.length) return pending('source_missing', Boolean(lookupSources));
    const own = record.origin.kind === 'user';
    if (!(own ? base.actor === 'user' : ['agent', 'joint'].includes(base.actor)) || record.claimStatus !== 'reported') return pending('actor_unverified');
    const originThread = threadMap.get(record.origin.threadId);
    if (!originThread?.sessionId || !['cli', 'vscode', 'appServer'].includes(originThread.source)) return pending('source_unverified');
    if (own ? !sources.every(event => event.kind === 'prompt') : !sources.every(event => event.kind === 'answer' && event.phase === 'final')) return pending(own ? 'actor_unverified' : 'source_not_final', true);
    const turn = turnMap.get(`${record.origin.threadId}:${record.origin.turnId}`);
    const completedAt = own ? sources[0]?.at : turn?.completedAt;
    if (own ? !completedAt || !Number.isFinite(Date.parse(completedAt)) || Date.parse(completedAt) > Date.parse(observedAt) : !turn || turn.status !== 'completed' || !completedAt || Date.parse(completedAt) > Date.parse(observedAt)) return pending(own ? 'completion_time_unverified' : 'turn_incomplete');
    const explicit = sources.some(event => own ? hasExplicitSelfCompletion(event.text) : hasExplicitCompletion(event.text));
    const corrected = sources.some(event => record.sourceDigests?.[event.id] && record.sourceDigests[event.id] !== hash(event.text));
    if (own && !explicit) return pending(corrected ? 'source_corrected' : 'completion_not_explicit', corrected);
    const currentRefs = unique(sources.flatMap(event => (event.resultArtifacts ?? []).map(ref => JSON.stringify(ref)))).map(value => JSON.parse(value));
    if (own && !currentRefs.length) return pending(record.everEligible ? 'artifact_context_unverified' : sources.find(event => event.resultArtifactIssue)?.resultArtifactIssue ?? 'artifact_missing', record.everEligible);
    const checked = await Promise.all(currentRefs.slice(0, MAX_PROOFS).map(probe));
    const proofs = checked.flatMap(item => item.proof ? [item.proof] : []);
    if (!record.everEligible) {
      const shared = unique(proofs.map(proof => aliasMap.get(proof.versionAlias)).filter(id => id && id !== record.sourceWorkId));
      if (shared.length) return { existing: shared[0], ambiguous: shared.length > 1 };
    }
    if (!explicit) return pending(corrected ? 'source_corrected' : 'completion_not_explicit', corrected);
    const request = own ? sources[0] : eventMap.get(record.origin.requestId) ?? requestFor(sources[0], threadMap.get(sources[0].threadId));
    const validRequest = own ? request?.kind === 'prompt' && hasExplicitSelfCompletion(request.text) : isActionRequest(request);
    if (!validRequest) return pending('request_missing');
    record.origin.requestId = request.id;
    base.evidenceIds = unique([...base.evidenceIds, request.id]).slice(0, MAX_ALIASES);
    if (!proofs.length) {
      if (record.everEligible && record.artifactProofs.length) return publicResult(record, { ...base, status: 'eligible', reason: 'historical_artifact', proof: record.result.proof });
      return pending(checked[0]?.reason ?? sources.find(event => event.resultArtifactIssue)?.resultArtifactIssue ?? 'artifact_missing');
    }
    if (!record.everEligible) {
      const collision = [...allRecords.values()].find(other => other.sourceWorkId !== record.sourceWorkId && other.everEligible && other.artifactProofs.some(old => proofs.some(proof => proof.artifactId === old.artifactId)));
      if (collision && collision.origin.requestId === request.id) return pending('artifact_path_collision');
      if (collision && (!record.origin.requestId || !request.id || !validRequest)) return pending('artifact_path_collision');
      record.artifactProofs = proofs;
      record.everEligible = true;
      record.sourceDigests = Object.fromEntries(sources.map(event => [event.id, hash(event.text)]));
      record.firstDate = localDay(completedAt, timezone);
      base.completedAt = completedAt;
    }
    if (!proofs.some(proof => record.artifactProofs.some(old => old.versionAlias === proof.versionAlias))) return publicResult(record, { ...base, status: 'eligible', reason: 'historical_artifact', proof: record.result.proof });
    const aliases = unique([...base.aliases, ...record.artifactProofs.map(proof => proof.versionAlias)]).slice(0, MAX_ALIASES);
    return publicResult(record, { ...base, aliases, status: 'eligible', reason: 'ready', completedAt: record.result.completedAt ?? base.completedAt, proof: record.result.proof ?? { kind: 'local-artifact', artifactIds: unique(record.artifactProofs.map(proof => proof.artifactId)).slice(0, MAX_PROOFS), observedAt } });
  }
  async function settle(record, candidate) {
    let revisionFloor = 1;
    let assessed = await assess(record, candidate);
    if (assessed.existing) {
      const old = allRecords.get(assessed.existing);
      if (assessed.ambiguous || !old) assessed = publicResult(record, { title: visibleTitle(record, candidate), status: 'pending', reason: 'ambiguous_alias' });
      else {
        const merged = record;
        if (persistedIds.has(merged.sourceWorkId)) {
          const latestRevision = Math.max(old.sourceRevision ?? 1, merged.sourceRevision ?? 1);
          if (!Number.isSafeInteger(latestRevision) || latestRevision >= Number.MAX_SAFE_INTEGER) throw new Error('Activity result revision limit');
          revisionFloor = latestRevision + 1;
        }
        allRecords.delete(merged.sourceWorkId); touched.delete(merged.sourceWorkId); retiredIds.add(merged.sourceWorkId);
        record = old;
        record.result.aliases = unique([...record.result.aliases, ...merged.result.aliases, ...(candidate?.sourceIds ? [...candidate.sourceIds].map(id => sourceAlias(candidate.kind, id)) : [])]).slice(0, MAX_ALIASES);
        record.result.evidenceIds = unique([...record.result.evidenceIds, ...merged.result.evidenceIds]).slice(0, MAX_ALIASES);
        assessed = await assess(record, candidate);
      }
    }
    const terminal = record.origin.kind === 'user' ? null : turnMap.get(`${record.origin.threadId}:${record.origin.turnId}`);
    const sourceState = hash({
      sources: record.origin.eventIds.slice().sort().map(id => {
        const event = eventMap.get(id);
        return event ? { id, kind: event.kind, phase: event.phase ?? null, at: Date.parse(event.at), text: hash(event.text) } : { id, missing: true };
      }),
      terminal: terminal ? { status: terminal.status, completedAt: terminal.completedAt ? Date.parse(terminal.completedAt) : null } : null,
      eligibility: assessed.status,
    });
    record.sourceRevision = Number.isSafeInteger(record.sourceRevision) && record.sourceRevision >= 1 ? record.sourceRevision : 1;
    if (record.sourceState && record.sourceState !== sourceState) {
      if (record.sourceRevision === Number.MAX_SAFE_INTEGER) throw new Error('Activity result revision limit');
      record.sourceRevision++;
    }
    record.sourceRevision = Math.max(record.sourceRevision, revisionFloor);
    record.sourceState = sourceState;
    record.result = publicResult(record, assessed);
    touched.set(record.sourceWorkId, record);
    for (const alias of record.result.aliases) aliasMap.set(alias, record.sourceWorkId);
  }
  for (const candidate of candidates.values()) {
    signal?.throwIfAborted();
    if (touched.size >= MAX_RESULTS) break;
    const sourceIds = [...candidate.sourceIds], source = eventMap.get(sourceIds[0]);
    const existing = unique(sourceIds.map(id => aliasMap.get(sourceAlias(candidate.kind, id))).filter(Boolean));
    const proposed = `codex-work:${hash(candidate.kind === 'user' ? ['user', candidate.thread?.sessionId ?? source.threadId, source.id] : [candidate.thread?.sessionId ?? source.threadId, candidate.turnId ?? source.id])}`;
    let record = allRecords.get(existing[0] ?? proposed);
    if (!record) {
      record = { sourceWorkId: proposed, sourceRevision: 1, firstDate: date, scopeKey, everEligible: false, projectIds: candidate.thread?.projectId ? [candidate.thread.projectId] : [], origin: { kind: candidate.kind, threadId: source.threadId, sessionId: candidate.thread?.sessionId ?? null, turnId: candidate.turnId, eventIds: sourceIds, requestId: null }, artifactProofs: [], result: { title: candidate.titles[0], actor: candidate.actor, status: 'pending', reason: 'artifact_missing', completedAt: null, evidenceIds: sourceIds, aliases: sourceIds.map(id => sourceAlias(candidate.kind, id)), proof: null }, claimStatus: candidate.claimStatus };
      allRecords.set(record.sourceWorkId, record);
    } else if (candidate.kind === 'agent' && record.origin.kind !== 'user' && !record.everEligible && candidate.turnId === record.origin.turnId && source.kind === 'answer' && !record.origin.eventIds.some(id => eventMap.get(id)?.kind === 'answer' && eventMap.get(id)?.phase === 'final')) {
      record.origin.eventIds = sourceIds; record.result.actor = candidate.actor; record.claimStatus = candidate.claimStatus;
    }
    if (candidate.thread?.projectId) record.projectIds = unique([...record.projectIds, candidate.thread.projectId]);
    record.result.aliases = unique([...record.result.aliases, ...sourceIds.map(id => sourceAlias(candidate.kind, id))]).slice(0, MAX_ALIASES);
    await settle(record, candidate);
  }
  for (const record of records) {
    signal?.throwIfAborted();
    if (touched.size >= MAX_RESULTS) break;
    const inScope = record.origin.eventIds.some(id => visibleIds.has(id)) && (!record.artifactProofs.length || record.artifactProofs.some(proof => roots.some(root => root.rootId === proof.ref.rootId)));
    if (touched.has(record.sourceWorkId) || retiredIds.has(record.sourceWorkId) || record.firstDate !== date || !inScope) continue;
    const kept = allRecords.get(record.sourceWorkId);
    await settle(kept);
  }
  signal?.throwIfAborted();
  const results = [...touched.values()].map(record => publicResult(record, { evidenceIds: record.result.evidenceIds.filter(id => visibleIds.has(id)) })).filter(result => result.evidenceIds.length);
  return { results, records: [...touched.values()], retiredIds: [...retiredIds], evidence: snapshot.events, threads: snapshot.threads };
}
