const POLICY_VERSION = 1;
const REWARD_XP = 10;
const MAX_RESULTS = 256;
const MAX_AWARDS = 100000;
const MAX_REFERENCES = 128;
const workId = /^codex-work:[a-f0-9]{64}$/u;
const evidenceId = /^codex:[a-f0-9]{32}$/u;
const aliasId = /^(?:event|artifact-version):[a-f0-9]{64}$/u;
const artifactId = /^artifact:[a-f0-9]{64}$/u;
const actors = new Set(['agent', 'user', 'joint', 'unknown']);
const resultFields = ['format', 'version', 'sourceWorkId', 'sourceRevision', 'date', 'title', 'actor', 'status', 'reason', 'completedAt', 'evidenceIds', 'aliases', 'proof'];
const receiptFields = ['sourceWorkId', 'sourceRevision', 'sourceStatus', 'profileId', 'policyVersion', 'xp', 'title', 'actor', 'date', 'completedAt', 'grantedAt', 'status', 'evidenceIds', 'aliases', 'linkedCompletionKey'];
const revision = value => Number.isSafeInteger(value) && value >= 1;

function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}
function fields(value, required, optional = []) {
  return object(value) && required.every(key => Object.hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}
function text(value, min, max) {
  return typeof value === 'string' && value.length <= max && value.trim().length >= min && !/[\u0000-\u001f\u007f]/u.test(value);
}
function day(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}
function instant(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.test(value) && day(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
}
function list(value, max, valid, min = 0) {
  return Array.isArray(value) && value.length >= min && value.length <= max && value.every(valid) && new Set(value).size === value.length;
}
function profileId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9:._-]{0,199}$/u.test(value);
}
function completionKey(value) {
  return text(value, 12, 220) && value[10] === ':' && day(value.slice(0, 10)) && value.slice(11).trim().length > 0;
}
function proof(value) {
  return value === null || fields(value, ['kind', 'artifactIds', 'observedAt']) && value.kind === 'local-artifact' && list(value.artifactIds, 16, id => typeof id === 'string' && artifactId.test(id), 1) && instant(value.observedAt);
}
function rootId(receipt) {
  return receipt.mergedInto || receipt.sourceWorkId;
}
function copyProof(value) {
  return value ? { kind: value.kind, artifactIds: value.artifactIds.slice(), observedAt: value.observedAt } : null;
}

export function validActivityResult(value) {
  try {
    return fields(value, resultFields) && value.format === 'lichnoe-delo.activity-result' && value.version === 1 && typeof value.sourceWorkId === 'string' && workId.test(value.sourceWorkId) && revision(value.sourceRevision) && day(value.date) && text(value.title, 1, 240) && actors.has(value.actor) && ['eligible', 'pending', 'revoked'].includes(value.status) && text(value.reason, 0, 100) && (value.completedAt === null || instant(value.completedAt)) && list(value.evidenceIds, MAX_REFERENCES, id => typeof id === 'string' && evidenceId.test(id)) && list(value.aliases, MAX_REFERENCES, id => typeof id === 'string' && aliasId.test(id)) && proof(value.proof) && (value.status !== 'eligible' || value.completedAt !== null && value.proof !== null && value.evidenceIds.length > 0);
  } catch { return false; }
}

function validReceipt(value, expectedProfileId) {
  return fields(value, receiptFields, ['proof', 'reason', 'mergedInto']) && typeof value.sourceWorkId === 'string' && workId.test(value.sourceWorkId) && revision(value.sourceRevision) && ['eligible', 'pending', 'revoked'].includes(value.sourceStatus) && value.profileId === expectedProfileId && value.policyVersion === POLICY_VERSION && value.xp === REWARD_XP && text(value.title, 1, 240) && actors.has(value.actor) && day(value.date) && (value.completedAt === null || instant(value.completedAt)) && (value.grantedAt === null || instant(value.grantedAt)) && ['active', 'revoked'].includes(value.status) && list(value.evidenceIds, MAX_REFERENCES, id => typeof id === 'string' && evidenceId.test(id)) && list(value.aliases, MAX_REFERENCES, id => typeof id === 'string' && aliasId.test(id)) && (value.linkedCompletionKey === null || completionKey(value.linkedCompletionKey)) && (!Object.hasOwn(value, 'proof') || proof(value.proof)) && (!Object.hasOwn(value, 'reason') || text(value.reason, 0, 100)) && (!Object.hasOwn(value, 'mergedInto') || value.mergedInto === null || typeof value.mergedInto === 'string' && workId.test(value.mergedInto) && value.mergedInto !== value.sourceWorkId && value.status === 'revoked') && (value.status !== 'active' || value.grantedAt !== null && value.completedAt !== null && value.evidenceIds.length > 0 && value.sourceStatus !== 'revoked');
}

export function validActivityAwards(awards, expectedProfileId) {
  try {
    if (awards === undefined) return expectedProfileId === undefined || profileId(expectedProfileId);
    if (!Array.isArray(awards) || awards.length > MAX_AWARDS) return false;
    if (expectedProfileId === undefined) return awards.length === 0;
    if (!profileId(expectedProfileId) || !awards.every(receipt => validReceipt(receipt, expectedProfileId))) return false;
    const byId = new Map(awards.map(receipt => [receipt.sourceWorkId, receipt]));
    if (byId.size !== awards.length) return false;
    const aliases = new Map();
    for (const receipt of awards) {
      const parent = receipt.mergedInto ? byId.get(receipt.mergedInto) : null;
      if (receipt.mergedInto && (!parent || parent.mergedInto || parent.sourceRevision !== receipt.sourceRevision || parent.sourceStatus !== receipt.sourceStatus)) return false;
      for (const alias of receipt.aliases) {
        if (aliases.has(alias) && aliases.get(alias) !== rootId(receipt)) return false;
        aliases.set(alias, rootId(receipt));
      }
    }
    return true;
  } catch { return false; }
}

export function activityXp(state) {
  if (!validActivityAwards(state?.activityAwards, state?.activityProfileId)) return 0;
  return (state?.activityAwards || []).filter(receipt => receipt.status === 'active' && !receipt.mergedInto && receipt.linkedCompletionKey === null).length * REWARD_XP;
}

function fail(state, message) {
  return { ok: false, state, message };
}
function invalid(message) {
  return Object.assign(new Error(message), { activityReward: true });
}
function union(lists) {
  const result = [...new Set(lists.flat())];
  if (result.length > MAX_REFERENCES) throw invalid('Слишком много ссылок у одного результата. Награды не изменены.');
  return result;
}
function manualExists(state, key) {
  return (state.completions || []).some(entry => object(entry) && `${entry.day}:${entry.taskId}` === key);
}
function anchorFor(awards, sourceWorkId) {
  const receipt = awards.find(item => item.sourceWorkId === sourceWorkId);
  return receipt ? awards.find(item => item.sourceWorkId === rootId(receipt)) : null;
}
function initialReceipt(result, expectedProfileId) {
  return { sourceWorkId: result.sourceWorkId, sourceRevision: result.sourceRevision, sourceStatus: result.status, profileId: expectedProfileId, policyVersion: POLICY_VERSION, xp: REWARD_XP, title: result.title.trim(), actor: result.actor, date: result.date, completedAt: result.completedAt, grantedAt: null, status: 'revoked', evidenceIds: result.evidenceIds.slice().sort(), aliases: result.aliases.slice().sort(), linkedCompletionKey: null, proof: copyProof(result.proof), reason: result.reason, mergedInto: null };
}

function applyResult(awards, result, expectedProfileId, profileStartedAt) {
  const incomingAliases = new Set(result.aliases);
  const matches = awards.filter(receipt => receipt.sourceWorkId === result.sourceWorkId || receipt.aliases.some(alias => incomingAliases.has(alias)));
  const roots = new Set(matches.map(rootId));
  const existingRoots = awards.filter(receipt => roots.has(receipt.sourceWorkId));
  const priority = { eligible: 0, pending: 1, revoked: 2 };
  const latest = existingRoots.reduce((current, receipt) => !current || receipt.sourceRevision > current.sourceRevision || receipt.sourceRevision === current.sourceRevision && priority[receipt.sourceStatus] > priority[current.sourceStatus] ? receipt : current, null);
  const authoritative = !latest || result.sourceRevision > latest.sourceRevision;
  const sourceRevision = authoritative ? result.sourceRevision : latest.sourceRevision;
  const sourceStatus = authoritative ? result.status : latest.sourceStatus;
  if (!awards.some(receipt => receipt.sourceWorkId === result.sourceWorkId)) {
    if (awards.length === MAX_AWARDS) throw invalid('Достигнут предел журнала наград. Награды не изменены.');
    awards.push(initialReceipt(result, expectedProfileId));
  }
  if (!roots.size) roots.add(result.sourceWorkId);
  const anchorIndex = awards.findIndex(receipt => roots.has(receipt.sourceWorkId));
  const family = awards.filter(receipt => roots.has(rootId(receipt)) || receipt.sourceWorkId === result.sourceWorkId);
  const anchor = awards[anchorIndex];
  const wasActive = existingRoots.some(receipt => receipt.status === 'active');
  const aliases = union([...family.map(receipt => receipt.aliases), result.aliases.slice().sort()]);
  const evidenceIds = union([...family.map(receipt => receipt.evidenceIds), result.evidenceIds.slice().sort()]);
  const origin = awards.find(receipt => receipt.sourceWorkId === result.sourceWorkId);
  const adoptOrigin = authoritative && origin !== anchor && family.every(receipt => receipt.grantedAt === null);
  if (adoptOrigin && origin.completedAt === null && result.completedAt !== null) { origin.completedAt = result.completedAt; origin.date = result.date; }
  const completedAt = adoptOrigin ? origin.completedAt : anchor.completedAt || existingRoots.find(receipt => receipt.completedAt)?.completedAt || (authoritative ? result.completedAt : latest.completedAt);
  const beforeProfile = Number.isFinite(profileStartedAt) && completedAt !== null && Date.parse(completedAt) < profileStartedAt;
  const knownProof = existingRoots.find(receipt => receipt.status === 'active' && receipt.proof)?.proof || anchor.proof || latest?.proof || null;
  awards[anchorIndex] = { ...anchor, sourceRevision, sourceStatus, title: result.title.trim(), actor: authoritative ? result.actor : latest.actor, date: adoptOrigin ? origin.date : anchor.date, completedAt, grantedAt: anchor.grantedAt || existingRoots.find(receipt => receipt.grantedAt)?.grantedAt || null, status: sourceStatus !== 'revoked' && wasActive ? 'active' : 'revoked', evidenceIds, aliases, linkedCompletionKey: anchor.linkedCompletionKey || family.find(receipt => receipt.linkedCompletionKey)?.linkedCompletionKey || null, proof: copyProof(sourceStatus === 'pending' && wasActive ? knownProof : authoritative ? result.proof : latest.proof), reason: beforeProfile && !wasActive ? 'before_profile' : authoritative ? result.reason : latest.reason || 'source_status_preserved', mergedInto: null };
  for (let index = 0; index < awards.length; index++) {
    if (index !== anchorIndex && family.includes(awards[index])) awards[index] = { ...awards[index], sourceRevision, sourceStatus, status: 'revoked', mergedInto: anchor.sourceWorkId, reason: 'merged-alias' };
  }
  return { anchorId: anchor.sourceWorkId, roots, eligibleAccepted: authoritative && sourceStatus === 'eligible', beforeProfile };
}

export function applyActivityResults(state, results, now = new Date(), options = {}) {
  if (!object(state) || !profileId(state.activityProfileId) || !validActivityAwards(state.activityAwards, state.activityProfileId) || state.completions !== undefined && !Array.isArray(state.completions)) return fail(state, 'Профиль или журнал наград не прошёл проверку.');
  if (!Array.isArray(results) || results.length > MAX_RESULTS || !results.every(validActivityResult) || new Set(results.map(result => result.sourceWorkId)).size !== results.length) return fail(state, 'Проверь основания результатов. Награды не изменены.');
  if (!fields(options, [], ['links']) || options.links !== undefined && (!object(options.links) || Object.keys(options.links).length > MAX_RESULTS)) return fail(state, 'Проверь явные связи результатов с ручными отметками.');
  const previous = state.activityAwards || [], links = options.links || {};
  for (const [sourceWorkId, key] of Object.entries(links)) {
    if (!workId.test(sourceWorkId) || !completionKey(key) || !results.some(result => result.sourceWorkId === sourceWorkId) && !previous.some(receipt => receipt.sourceWorkId === sourceWorkId)) return fail(state, 'Проверь явные связи результатов с ручными отметками.');
    if (!manualExists(state, key) && anchorFor(previous, sourceWorkId)?.linkedCompletionKey !== key) return fail(state, 'Для связи нужна существующая ручная отметка.');
  }
  let timestamp;
  try { timestamp = new Date(now).toISOString(); } catch { return fail(state, 'Проверь время сохранения награды.'); }
  const awards = previous.map(receipt => ({ ...receipt, evidenceIds: receipt.evidenceIds.slice(), aliases: receipt.aliases.slice(), ...(Object.hasOwn(receipt, 'proof') ? { proof: copyProof(receipt.proof) } : {}) }));
  try {
    const profileStartedAt = typeof state.createdAt === 'string' ? Date.parse(state.createdAt) : NaN;
    let skippedBeforeProfile = false;
    const grantCandidates = new Set();
    for (const result of results) {
      const applied = applyResult(awards, result, state.activityProfileId, profileStartedAt);
      const candidate = applied.eligibleAccepted || [...applied.roots].some(id => grantCandidates.has(id));
      for (const id of applied.roots) grantCandidates.delete(id);
      if (candidate) grantCandidates.add(applied.anchorId);
      skippedBeforeProfile ||= applied.beforeProfile;
    }
    const linkedAnchors = new Map();
    for (const [sourceWorkId, key] of Object.entries(links)) {
      const anchor = anchorFor(awards, sourceWorkId);
      if (!anchor || linkedAnchors.has(anchor.sourceWorkId) && linkedAnchors.get(anchor.sourceWorkId) !== key) throw invalid('У одного результата не может быть двух разных ручных связей в одном действии.');
      linkedAnchors.set(anchor.sourceWorkId, key);
      anchor.linkedCompletionKey = key;
    }
    for (const receipt of awards) {
      if (receipt.mergedInto || !grantCandidates.has(receipt.sourceWorkId) || receipt.sourceStatus !== 'eligible' || receipt.linkedCompletionKey !== null) continue;
      const beforeProfile = Number.isFinite(profileStartedAt) && receipt.completedAt !== null && Date.parse(receipt.completedAt) < profileStartedAt;
      if (beforeProfile && receipt.status !== 'active') continue;
      receipt.status = 'active';
      receipt.grantedAt ||= timestamp;
    }
    if (!validActivityAwards(awards, state.activityProfileId)) throw invalid('Журнал наград не прошёл проверку. Награды не изменены.');
    const changed = JSON.stringify(awards) !== JSON.stringify(previous), next = changed ? { ...state, activityAwards: awards } : state;
    const xpDelta = activityXp(next) - activityXp(state), addedXp = Math.max(0, xpDelta);
    return { ok: true, state: next, changed, addedXp, xpDelta, message: !changed ? skippedBeforeProfile ? 'Результаты до создания профиля не добавляют XP.' : 'Новых начислений нет.' : addedXp ? `+${addedXp} XP за результаты.` : xpDelta < 0 ? `Вклад наград изменён на ${xpDelta} XP.` : 'Основания наград обновлены.' };
  } catch (error) { return fail(state, error.activityReward ? error.message : 'Не удалось применить основания наград.'); }
}

export function linkActivityResult(state, sourceWorkId, key, now = new Date()) {
  if (typeof sourceWorkId !== 'string' || !workId.test(sourceWorkId)) return fail(state, 'Неизвестное основание результата.');
  return applyActivityResults(state, [], now, { links: { [sourceWorkId]: key } });
}
