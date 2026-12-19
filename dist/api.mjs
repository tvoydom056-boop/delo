let activityToken = '';

async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const token = res.headers.get('x-activity-token');
  if (token) activityToken = token;
  const data = await res.json().catch(() => ({ ok: false, error: 'Некорректный ответ сервера.' }));
  if (!res.ok || !data.ok) {
    throw new Error(data.error || data.message || `Ошибка ${res.status}`);
  }
  return data;
}

export const api = {
  getTracker: () => request('/api/tracker'),
  addGoal: (body) => request('/api/goals', { method: 'POST', body: JSON.stringify(body) }),
  updateGoal: (id, body) => request(`/api/goals/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteGoal: (id) => request(`/api/goals/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  addTask: (body) => request('/api/tasks', { method: 'POST', body: JSON.stringify(body) }),
  updateTask: (id, body) => request(`/api/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteTask: (id) => request(`/api/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  addEntry: (body) => request('/api/entries', { method: 'POST', body: JSON.stringify(body) }),
  updateEntry: (id, body) => request(`/api/entries/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteEntry: (id) => request(`/api/entries/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setDayRating: (body) => request('/api/day-rating', { method: 'POST', body: JSON.stringify(body) }),
  getRyadom: () => request('/api/ryadom'),
  saveRyadomSettings: (body) => request('/api/ryadom/settings', { method: 'PATCH', body: JSON.stringify(body) }),
  ryadomTimerAction: (body) => request('/api/ryadom/timer', { method: 'POST', body: JSON.stringify(body) }),
  launchRyadom: (body = {}) => request('/api/ryadom/launch', { method: 'POST', body: JSON.stringify(body) }),
  getScreen: (day = '') => request(day ? `/api/screen?day=${encodeURIComponent(day)}` : '/api/screen'),
  getScreenDays: () => request('/api/screen/days'),
  getScreenWeekly: (day = '') => request(day ? `/api/screen/weekly?day=${encodeURIComponent(day)}` : '/api/screen/weekly'),
  setScreenRule: (body) => request('/api/screen/rule', { method: 'PATCH', body: JSON.stringify(body) }),
  updateScreenRules: (focusOverrideTitles) =>
    request('/api/screen/rules', { method: 'PATCH', body: JSON.stringify({ focusOverrideTitles }) }),
  updateSettings: (body) => request('/api/settings', { method: 'PATCH', body: JSON.stringify(body) }),
  importBackup: (payload) => request('/api/import', { method: 'POST', body: JSON.stringify(payload) }),
  voiceStatus: async () => {
    const res = await fetch('/api/voice/status');
    return res.json().catch(() => ({ available: false }));
  },
  transcribeAudio: async (blob, signal) => {
    const res = await fetch('/api/voice/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': blob.type || 'audio/webm' },
      body: blob,
      signal,
    });
    const data = await res.json().catch(() => ({ error: 'Ошибка распознавания речи.' }));
    if (!res.ok || data.error) throw new Error(data.error || `Ошибка ${res.status}`);
    return data;
  },
  applyVoiceText: (body) => request('/api/ai/voice-apply', { method: 'POST', body: JSON.stringify(body) }),
  listActivity: () => request('/api/activity/list'),
  getActivityReport: (day) => request(`/api/activity/report?day=${encodeURIComponent(day)}`),
  syncActivity: async (day) => {
    if (!activityToken) {
      await request('/api/activity/list').catch(() => {});
    }
    return request('/api/activity/sync', {
      method: 'POST',
      headers: activityToken ? { 'X-Activity-Token': activityToken } : {},
      body: JSON.stringify({ day }),
    });
  },
};
