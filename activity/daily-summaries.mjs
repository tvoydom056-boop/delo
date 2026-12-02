import { createHash, randomUUID } from 'node:crypto';
import { open, readFile, rename, unlink, mkdir, stat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { activityConfig } from './config.mjs';
import { localDay, shiftDay, validDay } from './dates.mjs';
import { parseBackup, earnedXp, dayKey } from '../dist/state.mjs';
import { activityXp, applyActivityResults, validActivityResult } from '../dist/activity-rewards.mjs';

export const DAILY_SUMMARY_FORMAT = 'lichnoe-delo.daily-summary';
export const DAILY_SUMMARY_VERSION = 1;
const MAX_BYTES = 8 * 1024 * 1024, MAX_DAYS = 3660, MAX_ITEMS = 256;
const digest = value => createHash('sha256').update(value).digest('hex');
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const integer = value => Number.isSafeInteger(value) && value >= 0;
const text = (value, max = 262144) => typeof value === 'string' && value.length <= max;
const instant = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/u.test(value) && Number.isFinite(Date.parse(value));
const identity = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9:._-]{0,199}$/u.test(value);
const list = (value, valid) => Array.isArray(value) && value.length <= MAX_ITEMS && value.every(valid);
const refs = value => Array.isArray(value) && value.length <= 1024 && value.every(id => text(id, 256));

function invalid(code, message) { return Object.assign(new Error(message), { code, dailySummary: true }); }
function requireValue(condition, message) { if (!condition) throw invalid('DAILY_INVALID_INPUT', message); }
function dateNow(value = new Date()) {
  requireValue(value instanceof Date || instant(value), 'Нужно корректное время ISO с часовым поясом.');
  const now = new Date(value);
  requireValue(Number.isFinite(now.getTime()), 'Некорректное время.');
  return now;
}
function optionsFor(options) {
  const config = !options.directory || !options.timezone ? activityConfig() : null;
  const timezone = options.timezone || config.timezone, directory = path.resolve(options.directory || path.join(config.directory, 'daily'));
  new Intl.DateTimeFormat('en', { timeZone: timezone }).format();
  requireValue(identity(options.profileId), 'Нужен ожидаемый идентификатор профиля.');
  requireValue(typeof options.scopeKey === 'string' && /^[a-f0-9]{64}$/iu.test(options.scopeKey), 'Нужен SHA выбранных источников.');
  return { ...options, directory, timezone, scopeKey: options.scopeKey.toLowerCase(), now: dateNow(options.now) };
}

export function latestDueDay(now = new Date(), timezone = 'Asia/Baku') {
  const time = dateNow(now), day = localDay(time, timezone);
  const hour = Number(new Intl.DateTimeFormat('en', { timeZone: timezone, hour: '2-digit', hourCycle: 'h23' }).format(time));
  return hour >= 23 ? day : shiftDay(day, -1);
}

function validCoverage(value) {
  return object(value) && typeof value.complete === 'boolean' && integer(value.threadCount) && integer(value.promptCount)
    && list(value.issues, issue => text(issue, 1000));
}
function validContent(value) {
  return text(value.summary) && list(value.topics, item => object(item) && text(item.title, 1000) && text(item.summary, 32768) && refs(item.evidenceIds))
    && list(value.outcomes, item => object(item) && text(item.title, 1000) && ['agent', 'user', 'joint', 'unknown'].includes(item.actor) && ['reported', 'observed', 'inferred'].includes(item.status) && refs(item.evidenceIds))
    && list(value.nextSteps, item => object(item) && text(item.text, 32768) && refs(item.evidenceIds));
}
function reportValid(report, options) {
  return object(report) && report.format === 'lichnoe-delo.activity-report' && report.version === 1
    && report.date === options.day && report.timezone === options.timezone && report.sourceScopeKey === options.scopeKey
    && text(report.id, 200) && integer(report.revision) && report.revision > 0 && instant(report.generatedAt)
    && Date.parse(report.generatedAt) <= options.now.getTime() && (report.observedThrough === null || instant(report.observedThrough))
    && ['partial', 'final'].includes(report.status) && validCoverage(report.coverage) && validContent(report)
    && object(report.metrics) && report.metrics.humanActiveSeconds === null
    && (report.metrics.agentElapsedSeconds === null || integer(report.metrics.agentElapsedSeconds))
    && list(report.results, validActivityResult) && new Set(report.results.map(result => result.sourceWorkId)).size === report.results.length
    && (!report.analysisCoverage || object(report.analysisCoverage) && typeof report.analysisCoverage.complete === 'boolean');
}

const active = state => (state.activityAwards || []).filter(receipt => receipt.status === 'active' && !receipt.mergedInto && receipt.linkedCompletionKey === null);
const contributionKeys = state => active(state).map(receipt => [receipt.sourceWorkId, receipt.date, receipt.grantedAt]).sort((a, b) => a[0].localeCompare(b[0]));
const activityFor = (state, receipts) => activityXp({ ...state, activityAwards: receipts });
function unknownXp(reason) {
  return { status: 'unknown', reason, profileExportedAt: null, profileRevision: null, manualEarnedOnDay: null, activityGrantedOnDay: null, earnedOnDay: null, activityForWorkDay: null, activityGrantedLaterForWorkDay: null, laterGrants: [], currentTotal: null, currentTotalAsOf: null };
}
export function confirmedDailyXp({ report, profileRaw, profileId, now = new Date() }) {
  const time = dateNow(now);
  if (profileRaw === undefined || profileRaw === null) return unknownXp('profile_missing');
  if (typeof profileRaw !== 'string' || Buffer.byteLength(profileRaw) > MAX_BYTES) return unknownXp('profile_invalid');
  const parsed = parseBackup(profileRaw);
  if (!parsed.ok) return unknownXp('profile_invalid');
  const state = parsed.state;
  if (state.activityProfileId !== profileId) return unknownXp('profile_mismatch');
  const envelope = JSON.parse(profileRaw), exportedAt = envelope.exportedAt;
  if (!instant(exportedAt) || Date.parse(exportedAt) > time.getTime()) return unknownXp('profile_export_time_unknown');
  const reportTime = Math.max(Date.parse(report.generatedAt), Date.parse(report.observedThrough || report.generatedAt));
  if (Date.parse(exportedAt) < reportTime) return unknownXp('profile_export_stale');
  const preview = applyActivityResults(structuredClone(state), report.results, time);
  if (!preview.ok || preview.xpDelta !== 0 || earnedXp(preview.state) !== earnedXp(state)
    || JSON.stringify(contributionKeys(preview.state)) !== JSON.stringify(contributionKeys(state))) return unknownXp('profile_unsettled');
  const day = report.date, receipts = active(state), work = receipts.filter(receipt => receipt.date === day);
  const manualEarnedOnDay = state.completions.filter(entry => entry.day === day).reduce((sum, entry) => sum + entry.xp, 0);
  const activityGrantedOnDay = activityFor(state, receipts.filter(receipt => dayKey(receipt.grantedAt) === day));
  const later = work.filter(receipt => dayKey(receipt.grantedAt) > day), groups = new Map();
  for (const receipt of later) { const grantedDay = dayKey(receipt.grantedAt); groups.set(grantedDay, (groups.get(grantedDay) || 0) + receipt.xp); }
  return { status: 'confirmed', reason: null, profileExportedAt: exportedAt, profileRevision: state.revision || 0,
    manualEarnedOnDay, activityGrantedOnDay, earnedOnDay: manualEarnedOnDay + activityGrantedOnDay,
    activityForWorkDay: activityFor(state, work), activityGrantedLaterForWorkDay: activityFor(state, later),
    laterGrants: [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([day, xp]) => ({ day, xp })),
    currentTotal: earnedXp(state), currentTotalAsOf: exportedAt };
}

function sourceComplete(summary, options) {
  return summary.coverage.complete && summary.analysisComplete && summary.observedThrough !== null
    && (summary.date === localDay(options.now, options.timezone) || summary.report.status === 'final');
}
function ready(summary, options) {
  return summary.complete === true && summary.date <= latestDueDay(options.now, options.timezone) && sourceComplete(summary, options) && summary.xp.status === 'confirmed';
}
function validXp(value) {
  const amounts = ['manualEarnedOnDay', 'activityGrantedOnDay', 'earnedOnDay', 'activityForWorkDay', 'activityGrantedLaterForWorkDay', 'currentTotal'];
  return object(value) && value.status === 'confirmed' && value.reason === null && instant(value.profileExportedAt)
    && value.currentTotalAsOf === value.profileExportedAt && integer(value.profileRevision) && amounts.every(key => integer(value[key]))
    && value.earnedOnDay === value.manualEarnedOnDay + value.activityGrantedOnDay
    && value.activityGrantedLaterForWorkDay <= value.activityForWorkDay && value.earnedOnDay <= value.currentTotal
    && list(value.laterGrants, item => object(item) && validDay(item.day) && integer(item.xp))
    && value.laterGrants.reduce((sum, item) => sum + item.xp, 0) === value.activityGrantedLaterForWorkDay;
}
function savedValid(summary, options) {
  return object(summary) && summary.format === DAILY_SUMMARY_FORMAT && summary.version === DAILY_SUMMARY_VERSION
    && summary.date === options.day && summary.timezone === options.timezone && summary.sourceScopeKey === options.scopeKey && summary.profileId === options.profileId
    && instant(summary.generatedAt) && Date.parse(summary.generatedAt) <= options.now.getTime()
    && (summary.observedThrough === null || instant(summary.observedThrough)) && validCoverage(summary.coverage)
    && typeof summary.analysisComplete === 'boolean' && object(summary.report) && text(summary.report.id, 200)
    && integer(summary.report.revision) && summary.report.revision > 0 && ['partial', 'final'].includes(summary.report.status)
    && instant(summary.report.generatedAt) && validContent(summary) && validXp(summary.xp)
    && typeof summary.markdownSha256 === 'string' && /^[a-f0-9]{64}$/u.test(summary.markdownSha256) && ready(summary, options);
}
async function boundedRead(filename) {
  const info = await stat(filename);
  if (!info.isFile() || info.size > MAX_BYTES) throw invalid('DAILY_FILE_LIMIT', 'Файл превышает допустимый размер.');
  const raw = await readFile(filename);
  if (raw.byteLength > MAX_BYTES) throw invalid('DAILY_FILE_LIMIT', 'Файл превышает допустимый размер.');
  return raw;
}

export async function pendingDailySummaries(input) {
  const options = optionsFor(input), { since } = options;
  requireValue(validDay(since), 'Нужна корректная начальная дата.');
  const through = latestDueDay(options.now, options.timezone), pending = [], details = [];
  requireValue((Date.parse(`${through}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / 86400000 < MAX_DAYS, 'Слишком большой диапазон дат.');
  for (let day = since; day <= through; day = shiftDay(day, 1)) {
    let reason = null;
    try {
      const summary = JSON.parse((await boundedRead(path.join(options.directory, `${day}.json`))).toString('utf8'));
      if (!savedValid(summary, { ...options, day })) reason = 'incomplete_or_mismatched_summary';
      else if (digest(renderDailySummary(summary)) !== summary.markdownSha256 || digest(await boundedRead(path.join(options.directory, `${day}.md`))) !== summary.markdownSha256) reason = 'markdown_mismatch';
    } catch { reason = 'missing_or_invalid_pair'; }
    if (reason) { pending.push(day); details.push({ day, reason }); }
  }
  return { ok: true, since, through, timezone: options.timezone, profileId: options.profileId, sourceScopeKey: options.scopeKey, pending, details };
}

const plain = value => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/gu, '').replace(/[\\`*_{}[\]<>#|~]/gu, '\\$&');
const actors = { user: 'Самоотчёт пользователя', agent: 'Результат поручения ИИ', joint: 'Совместная работа', unknown: 'Исполнитель не уточнён' };
const xpReasons = { profile_missing: 'нужен экспорт сохранённого профиля', profile_invalid: 'экспорт не прошёл проверку', profile_mismatch: 'экспорт относится к другому профилю', profile_export_time_unknown: 'время экспорта не подтверждено', profile_export_stale: 'нужен экспорт после обновления дневника', profile_unsettled: 'результаты дневника ещё не сохранены в профиле' };
export function renderDailySummary(summary) {
  const lines = [`# Итог ${summary.date}`, '', summary.complete ? 'Итог подтверждён сохранёнными данными.' : 'Предварительный итог: часть данных ещё не подтверждена.', '', `Диалогов: ${summary.coverage.threadCount}. Запросов: ${summary.coverage.promptCount}.`, '', plain(summary.summary), '', '## XP', ''];
  const xp = summary.xp;
  if (xp.status !== 'confirmed') lines.push(`Фактически сохранённые XP: неизвестно (${xpReasons[xp.reason] || 'нужен проверенный экспорт профиля'}).`);
  else {
    lines.push(`Ручные выполнения этого дня: ${xp.manualEarnedOnDay} XP.`, `Начислено дневником в этот день: ${xp.activityGrantedOnDay} XP.`, `Всего за день по действующим сохранённым отметкам: ${xp.earnedOnDay} XP.`, '', `За результаты работы этого дня сохранено: ${xp.activityForWorkDay} XP.`, `Из них начислено позднее: ${xp.activityGrantedLaterForWorkDay} XP.`);
    if (xp.laterGrants.length) lines.push(...xp.laterGrants.map(item => `- ${item.day}: ${item.xp} XP за результаты этого дня.`));
    lines.push('', `Текущий сохранённый баланс на ${xp.currentTotalAsOf}: ${xp.currentTotal} XP.`, 'Это баланс снимка профиля на указанное время.');
  }
  lines.push('', '## Занятия и темы', '', ...summary.topics.map(item => `- ${plain(item.title)}: ${plain(item.summary)}`));
  if (!summary.topics.length) lines.push(summary.coverage.complete ? 'В выбранных источниках за этот день нет тем диалогов.' : 'Темы пока не подтверждены: часть источников недоступна.');
  lines.push('', '## Результаты', '', ...summary.outcomes.map(item => `- ${plain(item.title)} (${actors[item.actor]}${item.status === 'inferred' ? ', предположение' : item.status === 'reported' ? ', по сообщению' : ', есть запись'}).`));
  if (!summary.outcomes.length) lines.push('Отдельные результаты в дневнике не зафиксированы.');
  lines.push('', '## Следующие шаги', '', ...summary.nextSteps.map(item => `- ${plain(item.text)}`));
  if (!summary.nextSteps.length) lines.push('Следующие шаги не записаны.');
  lines.push('', 'Активное время человека по диалогам неизвестно. XP не меняет оценки освоения навыков.', '', `Сформировано: ${summary.generatedAt}. Данные просмотрены по: ${summary.observedThrough || 'неизвестно'}.`, '');
  return lines.join('\n');
}
async function replaceAtomically(filename, contents) {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  let handle;
  try {
    handle = await open(temporary, 'wx');
    await handle.writeFile(contents, 'utf8'); await handle.sync(); await handle.close(); handle = null;
    await rename(temporary, filename);
  } finally { await handle?.close(); await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}

export async function saveDailySummary(input) {
  const options = optionsFor(input), { day, report, profileId, scopeKey, directory, timezone, now } = options;
  requireValue(validDay(day) && day <= localDay(now, timezone), 'Нужен существующий день итога.');
  requireValue(reportValid(report, options), 'Отчёт не соответствует дню, источникам или формату.');
  const summary = { format: DAILY_SUMMARY_FORMAT, version: DAILY_SUMMARY_VERSION, date: day, timezone, sourceScopeKey: scopeKey, profileId,
    generatedAt: now.toISOString(), observedThrough: report.observedThrough,
    report: { id: report.id, revision: report.revision, generatedAt: report.generatedAt, status: report.status },
    coverage: structuredClone(report.coverage), analysisComplete: report.analysisCoverage?.complete !== false,
    metrics: structuredClone(report.metrics), summary: report.summary, topics: structuredClone(report.topics), outcomes: structuredClone(report.outcomes), nextSteps: structuredClone(report.nextSteps),
    xp: confirmedDailyXp({ report, profileRaw: options.profileRaw, profileId, now }), complete: false };
  summary.complete = day <= latestDueDay(now, timezone) && sourceComplete(summary, options) && summary.xp.status === 'confirmed';
  const markdown = renderDailySummary(summary); summary.markdownSha256 = digest(markdown);
  const json = `${JSON.stringify(summary, null, 2)}\n`;
  requireValue(Buffer.byteLength(markdown) <= MAX_BYTES && Buffer.byteLength(json) <= MAX_BYTES, 'Итог превышает допустимый размер.');
  await mkdir(directory, { recursive: true });
  const markdownPath = path.join(directory, `${day}.md`), jsonPath = path.join(directory, `${day}.json`);
  await replaceAtomically(markdownPath, markdown);
  await replaceAtomically(jsonPath, json);
  return { ok: true, day, complete: summary.complete, jsonPath, markdownPath, xp: summary.xp };
}

export async function runDailySummariesCli(args = process.argv.slice(2)) {
  const command = args[0], values = {}, allowed = command === 'pending' ? ['since', 'profile-id', 'scope-key', 'directory', 'now'] : command === 'save' ? ['day', 'report', 'profile', 'profile-id', 'scope-key', 'directory', 'now'] : [];
  requireValue(allowed.length && args.length <= 15 && args.length % 2 === 1, 'Нужна команда pending или save и пары --параметр значение.');
  for (let index = 1; index < args.length; index += 2) {
    const key = args[index].slice(2), value = args[index + 1];
    requireValue(args[index].startsWith('--') && allowed.includes(key) && !Object.hasOwn(values, key) && typeof value === 'string' && value.length > 0 && value.length <= 4096 && !value.startsWith('--'), 'Некорректные параметры команды.');
    values[key] = value;
  }
  const options = { directory: values.directory, now: values.now, profileId: values['profile-id'], scopeKey: values['scope-key'] };
  if (command === 'pending') {
    requireValue(values.since !== undefined, 'Нужен параметр --since.');
    return pendingDailySummaries({ ...options, since: values.since });
  }
  requireValue(values.day !== undefined && values.report !== undefined, 'Нужны параметры --day и --report.');
  requireValue(validDay(values.day), 'Нужен корректный день итога.');
  const resolved = optionsFor(options);
  const normalize = filename => process.platform === 'win32' ? path.resolve(filename).toLowerCase() : path.resolve(filename);
  async function fileIdentity(filename) {
    try {
      const [resolvedPath, info] = await Promise.all([realpath(filename), stat(filename)]);
      return { path: normalize(filename), real: normalize(resolvedPath), dev: info.dev, ino: info.ino };
    } catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
      return { path: normalize(filename), real: null, dev: null, ino: null };
    }
  }
  const inputs = await Promise.all([values.report, values.profile].filter(Boolean).map(fileIdentity));
  const outputs = await Promise.all(['json', 'md'].map(extension => fileIdentity(path.join(resolved.directory, `${values.day}.${extension}`))));
  requireValue(!inputs.some(input => outputs.some(output => input.path === output.path
    || input.real && input.real === output.real || input.ino && input.ino === output.ino && input.dev === output.dev)),
  'Входной отчёт и экспорт профиля должны быть отдельными от файлов итогов.');
  let report;
  try { report = JSON.parse((await boundedRead(values.report)).toString('utf8')); }
  catch { throw invalid('DAILY_REPORT_UNAVAILABLE', 'Не удалось прочитать проверяемый отчёт.'); }
  let profileRaw;
  if (values.profile) { try { profileRaw = (await boundedRead(values.profile)).toString('utf8'); } catch { profileRaw = ''; } }
  return saveDailySummary({ ...options, day: values.day, report, profileRaw });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { console.log(JSON.stringify(await runDailySummariesCli(), null, 2)); }
  catch (error) {
    console.error(JSON.stringify({ ok: false, code: error.dailySummary ? error.code : 'DAILY_SUMMARY_FAILED', message: error.dailySummary ? error.message : 'Не удалось подготовить итог. Предыдущая пара файлов может требовать повторной обработки.' }));
    process.exitCode = 1;
  }
}
