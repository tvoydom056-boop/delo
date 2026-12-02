import { tasksForDay, isCompleted, projectStepAvailable, currentProjectMilestone } from './state.mjs';
import { initialLife, lifeSphere } from './life-core.mjs';
import { characterModel } from './character-core.mjs';
import { CHARACTER_SKILLS } from './character-catalog.mjs';
import { discoveryStrength } from './discovery-core.mjs';
import { projectAttemptHistory } from './attempt-core.mjs';

export function journeyStrength(state, project, nextTask) {
  const character = characterModel(state);
  const linkedId = nextTask ? character.trainingTasks[nextTask.id] : null;
  const linked = CHARACTER_SKILLS.find(skill => skill.id === linkedId);
  if (linked) return { name: linked.name, source: 'Связано с действием', skillId: linked.id };
  if (project?.strengths?.length) return { name: project.strengths[0], source: 'Выбрано для цели', skillId: null };
  const selected = discoveryStrength(state);
  if (selected) return selected;
  for (const [id, source] of [[character.focusSkill, 'Выбранный фокус'], [character.signatureSkill, 'Коронный навык']]) {
    const skill = CHARACTER_SKILLS.find(item => item.id === id);
    if (skill) return { name: skill.name, source, skillId: skill.id };
  }
  const strongest = CHARACTER_SKILLS.filter(skill => Number.isFinite(character.ratings[skill.id]?.value) && character.ratings[skill.id].value >= 4).sort((a, b) => character.ratings[b.id].value - character.ratings[a.id].value)[0];
  if (!strongest) return null;
  const rating = character.ratings[strongest.id];
  return { name: strongest.name, source: rating.source === 'test' ? 'По анкете' : rating.origin === 'conversation' ? 'Гипотеза по беседе' : 'Самооценка', skillId: strongest.id };
}

export function journeyResultStrength(state, result) {
  if (!result) return null;
  const character = characterModel(state);
  const journal = result.journal || (state.journal || []).find(entry => entry.id === result.id || entry.completionKey === (result.completionKey || result.key));
  const key = result.completionKey || journal?.completionKey || result.key || `${result.day}:${result.taskId}`;
  const task = (state.tasks || []).find(item => item.id === result.taskId);
  const linkedId = Object.hasOwn(character.resultLinks, key) ? character.resultLinks[key] : journal?.attempt ? journal.attempt.skillId : !task || task.projectId === result.projectId ? character.trainingTasks[result.taskId] : null;
  const linked = CHARACTER_SKILLS.find(skill => skill.id === linkedId);
  if (journal?.reflection) return journal.reflection.strength === null ? null : { name: journal.reflection.strength, source: 'Опора в сохранённом разборе', skillId: linked?.id || null };
  if (linked) return { name: linked.name, source: 'Связано с результатом', skillId: linked.id };
  const project = (state.projects || []).find(item => item.id === result.projectId);
  return project?.strengths?.length ? { name: project.strengths[0], source: 'Выбрано для этой цели', skillId: null } : null;
}

export function journeyModel(state, now = new Date(), { projectId = null } = {}) {
  const life = state.life === undefined ? initialLife() : state.life;
  const projects = state.projects || [];
  const project = projectId === null ? projects.find(item => item.id === life.focus?.projectId) || projects.find(item => item.id === state.selectedProjectId) || projects.find(item => item.status === 'active') || null : projects.find(item => item.id === projectId) || null;
  const sphereId = project ? life.projectAreas[project.id] || (life.focus?.projectId === project.id ? life.focus.sphereId : null) : life.focus?.sphereId;
  const sphere = sphereId ? lifeSphere(state, sphereId) : null;
  const tasks = project ? (state.tasks || []).filter(task => task.projectId === project.id) : [];
  const available = project?.status === 'active' ? tasksForDay(state, now).filter(task => task.projectId === project.id && projectStepAvailable(state, task) && !isCompleted(state, task.id, now)) : [];
  const nextTask = available.find(task => state.projectStepDrafts?.[task.id]) || available[0] || null;
  const latest = project ? projectAttemptHistory(state, project.id)[0] : null;
  const latestResult = latest ? { ...latest, key: latest.journal.attempt ? latest.id : latest.completionKey || latest.id, completedAt: latest.completedAt || latest.timestamp } : null;
  const pendingResult = !latestResult?.cancelled && latestResult?.journal?.reflection === null ? latestResult : null;
  return { project, sphere, strength: journeyStrength(state, project, nextTask), nextTask,
    currentMilestone: project ? currentProjectMilestone(state, project.id) : null,
    pendingResult, latestResult, taskCount: tasks.length, completedCount: tasks.filter(task => isCompleted(state, task.id, now)).length };
}
