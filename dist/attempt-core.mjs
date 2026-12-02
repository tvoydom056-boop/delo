import { CHARACTER_SKILLS } from './character-catalog.mjs';

export const ATTEMPT_OUTCOMES = ['completed', 'partial', 'unsuccessful', 'deferred'];
export const EXECUTION_MODES = ['own', 'assisted', 'delegated', 'unknown'];
const skillIds = new Set(CHARACTER_SKILLS.map(skill => skill.id));
const text = (value, min, max) => typeof value === 'string' && value.trim().length >= min && value.length <= max;

export function validAttemptMetadata(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(key => ['taskId', 'projectId', 'title', 'outcome', 'doneCriteria', 'executionMode', 'skillId', 'variant', 'fullCriteria'].includes(key))
    && text(value.taskId, 1, 100) && text(value.projectId, 1, 100) && text(value.title, 3, 90)
    && ATTEMPT_OUTCOMES.includes(value.outcome) && text(value.doneCriteria, 0, 1000)
    && (value.variant === undefined || ['minimum', 'full'].includes(value.variant)) && (value.variant !== 'minimum' || value.outcome === 'partial') && (value.fullCriteria === undefined || text(value.fullCriteria, 0, 1000))
    && EXECUTION_MODES.includes(value.executionMode) && (value.skillId === null || skillIds.has(value.skillId));
}

export function projectAttemptView(state, entry) {
  if (!entry || !entry.attempt && !entry.completionKey) return null;
  const completion = entry.completionKey ? (state.completions || []).find(item => `${item.day}:${item.taskId}` === entry.completionKey) : null;
  const metadata = entry.attempt;
  const taskId = metadata?.taskId || completion?.taskId || entry.completionKey?.slice(11) || null;
  const character = state.character;
  const linkedSkill = entry.completionKey && Object.hasOwn(character?.resultLinks || {}, entry.completionKey)
    ? character.resultLinks[entry.completionKey] : character?.trainingTasks?.[taskId];
  const outcome = metadata?.outcome || 'completed';
  const minimumActive = completion?.variant === 'minimum';
  const completionActive = Boolean(completion) && !minimumActive;
  const cancelled = (outcome === 'completed' || metadata?.variant === 'minimum') && Boolean(entry.completionKey) && !completion;
  return {
    id: entry.id, key: entry.id, entry, journal: entry, taskId,
    projectId: metadata?.projectId || completion?.projectId || null,
    title: metadata?.title || completion?.title || 'Запись о шаге', outcome,
    doneCriteria: metadata?.doneCriteria || '', executionMode: metadata?.executionMode || 'unknown',
    skillId: metadata ? metadata.skillId : skillIds.has(linkedSkill) ? linkedSkill : null,
    completionKey: entry.completionKey || null, completionActive, minimumActive, cancelled,
    completionStatus: cancelled ? 'cancelled' : minimumActive ? 'minimum' : completionActive ? 'active' : 'not-applicable',
    timestamp: entry.updatedAt || entry.createdAt, completedAt: completion?.completedAt || null,
  };
}

export function projectAttemptHistory(state, projectId) {
  return (state.journal || []).slice().reverse().map(entry => projectAttemptView(state, entry))
    .filter(entry => entry && entry.projectId === projectId)
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
}
