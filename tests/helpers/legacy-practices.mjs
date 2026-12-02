import { dayKey } from '../../dist/state.mjs';

export function withLegacyPractices(state) {
  const tasks = [
    { id: 'project', title: '25 минут над проектом', skillId: 'attention', xp: 20, minutes: 25 },
    { id: 'walk', title: 'Прогулка 20 минут', skillId: 'body', xp: 10, minutes: 20 },
    { id: 'explain', title: 'Объяснить новую идею', skillId: 'communication', xp: 15, minutes: 10 },
  ].map(task => ({ ...task, custom: false, createdDay: dayKey(state.createdAt), routeId: null, chapterId: null, kind: 'daily', projectId: null }));
  return { ...state, tasks: [...state.tasks, ...tasks] };
}
