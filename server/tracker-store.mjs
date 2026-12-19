import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
export const DEFAULT_DATA_FILE = path.join(ROOT_DIR, 'data', 'tracker.json');
export const DEFAULT_TIMEZONE = 'Asia/Baku';
export const GOAL_STATUSES = ['active', 'paused', 'completed'];
export const TASK_STATUSES = ['open', 'done'];
export const ENTRY_KINDS = ['result', 'summary', 'note', 'decision'];
export const ENTRY_SOURCES = ['user', 'ai'];

export const DEFAULT_SETTINGS = Object.freeze({
  dayCutoffHour: 4,
  screenTrackingEnabled: true,
  afkMinutes: 3,
  distractionNudgeMinutes: 2,
  focusGateEnabled: true,
  focusGateMinutes: 60,
  focusGateStartDay: '2026-12-09',
  focusGateUnlockedDay: null,
  focusGateStudyPassUntil: null,
  focusGateStudyTopic: '',
});

export function localDay(now = new Date(), timeZone = DEFAULT_TIMEZONE, cutoffHour = 0) {
  const cutoff = Number.isInteger(cutoffHour) && cutoffHour >= 0 && cutoffHour <= 12 ? cutoffHour : 0;
  const shifted = new Date(new Date(now).getTime() - cutoff * 3600000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(shifted);
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function isValidDay(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function shiftDay(day, delta) {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

export function startOfWeekDay(day) {
  const d = new Date(`${day}T12:00:00Z`);
  const weekday = (d.getUTCDay() + 6) % 7; // Mon=0 .. Sun=6
  d.setUTCDate(d.getUTCDate() - weekday);
  return d.toISOString().slice(0, 10);
}

function cleanText(value, maxLen = 4000) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function makeId(prefix) {
  return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
}

export function normalizeSettings(raw = {}, fallback = DEFAULT_SETTINGS) {
  const base = { ...DEFAULT_SETTINGS, ...(fallback || {}) };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const out = { ...base };
  if (raw.dayCutoffHour !== undefined) {
    const n = Number(raw.dayCutoffHour);
    if (Number.isInteger(n) && n >= 0 && n <= 6) out.dayCutoffHour = n;
  }
  if (raw.screenTrackingEnabled !== undefined) out.screenTrackingEnabled = Boolean(raw.screenTrackingEnabled);
  if (raw.afkMinutes !== undefined) {
    const n = Number(raw.afkMinutes);
    if (Number.isInteger(n) && n >= 1 && n <= 30) out.afkMinutes = n;
  }
  if (raw.distractionNudgeMinutes !== undefined) {
    const n = Number(raw.distractionNudgeMinutes);
    if (Number.isInteger(n) && n >= 0 && n <= 15) out.distractionNudgeMinutes = n;
  }
  if (raw.focusGateEnabled !== undefined) out.focusGateEnabled = Boolean(raw.focusGateEnabled);
  if (raw.focusGateMinutes !== undefined) {
    const n = Number(raw.focusGateMinutes);
    if (Number.isInteger(n) && n >= 15 && n <= 720) out.focusGateMinutes = n;
  }
  if (raw.focusGateStartDay !== undefined) {
    out.focusGateStartDay = isValidDay(raw.focusGateStartDay) ? raw.focusGateStartDay : null;
  }
  if (raw.focusGateUnlockedDay !== undefined) {
    out.focusGateUnlockedDay = isValidDay(raw.focusGateUnlockedDay) ? raw.focusGateUnlockedDay : null;
  }
  if (raw.focusGateStudyPassUntil !== undefined) {
    out.focusGateStudyPassUntil =
      typeof raw.focusGateStudyPassUntil === 'string' && Number.isFinite(Date.parse(raw.focusGateStudyPassUntil))
        ? raw.focusGateStudyPassUntil
        : null;
  }
  if (raw.focusGateStudyTopic !== undefined) {
    out.focusGateStudyTopic = cleanText(raw.focusGateStudyTopic, 200);
  }
  return out;
}

export function createEmptyState(now = new Date(), timeZone = DEFAULT_TIMEZONE) {
  const iso = new Date(now).toISOString();
  return {
    version: 1,
    revision: 0,
    timezone: timeZone,
    createdAt: iso,
    updatedAt: iso,
    settings: { ...DEFAULT_SETTINGS },
    goals: [],
    tasks: [],
    entries: [],
    dayRatings: {},
  };
}

export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Некорректный формат файла данных.');
  }
  const nowIso = new Date().toISOString();
  const timezone = typeof raw.timezone === 'string' && raw.timezone.trim() ? raw.timezone.trim() : DEFAULT_TIMEZONE;
  const goals = Array.isArray(raw.goals) ? raw.goals : [];
  const tasks = Array.isArray(raw.tasks) ? raw.tasks : [];
  const entries = Array.isArray(raw.entries) ? raw.entries : [];

  const cleanGoals = goals
    .filter((g) => g && typeof g === 'object' && cleanText(g.title, 200))
    .map((g) => ({
      id: cleanText(g.id, 100) || makeId('goal'),
      title: cleanText(g.title, 200),
      target: cleanText(g.target, 600),
      status: GOAL_STATUSES.includes(g.status) ? g.status : 'active',
      createdAt: typeof g.createdAt === 'string' ? g.createdAt : nowIso,
      updatedAt: typeof g.updatedAt === 'string' ? g.updatedAt : nowIso,
      completedAt: typeof g.completedAt === 'string' ? g.completedAt : null,
    }));

  const goalIds = new Set(cleanGoals.map((g) => g.id));

  const cleanTasks = tasks
    .filter((t) => t && typeof t === 'object' && cleanText(t.title, 240))
    .map((t) => {
      const status = TASK_STATUSES.includes(t.status) ? t.status : 'open';
      const minutes = Number.isInteger(t.minutes) && t.minutes > 0 && t.minutes <= 480 ? t.minutes : null;
      return {
        id: cleanText(t.id, 100) || makeId('task'),
        goalId: t.goalId && goalIds.has(t.goalId) ? t.goalId : null,
        title: cleanText(t.title, 240),
        plannedDay: isValidDay(t.plannedDay) ? t.plannedDay : null,
        minutes,
        status,
        completedDay: status === 'done' && isValidDay(t.completedDay) ? t.completedDay : null,
        completedAt: status === 'done' && typeof t.completedAt === 'string' ? t.completedAt : null,
        createdAt: typeof t.createdAt === 'string' ? t.createdAt : nowIso,
      };
    });

  const taskIds = new Set(cleanTasks.map((t) => t.id));

  const cleanEntries = entries
    .filter((e) => e && typeof e === 'object' && (cleanText(e.title, 240) || cleanText(e.body, 8000)))
    .map((e) => {
      const decisions = Array.isArray(e.decisions)
        ? e.decisions.map((d) => cleanText(d, 400)).filter(Boolean)
        : [];
      const day = isValidDay(e.day) ? e.day : localDay(e.createdAt || new Date(), timezone);
      return {
        id: cleanText(e.id, 100) || makeId('entry'),
        day,
        createdAt: typeof e.createdAt === 'string' ? e.createdAt : nowIso,
        updatedAt: typeof e.updatedAt === 'string' ? e.updatedAt : nowIso,
        goalId: e.goalId && goalIds.has(e.goalId) ? e.goalId : null,
        taskId: e.taskId && taskIds.has(e.taskId) ? e.taskId : null,
        kind: ENTRY_KINDS.includes(e.kind) ? e.kind : 'result',
        source: ENTRY_SOURCES.includes(e.source) ? e.source : 'user',
        title: cleanText(e.title, 240) || 'Запись',
        body: cleanText(e.body, 8000),
        decisions,
        nextStep: cleanText(e.nextStep, 400),
        score: Number.isInteger(e.score) && e.score >= 1 && e.score <= 10 ? e.score : null,
        minutes: Number.isInteger(e.minutes) && e.minutes > 0 && e.minutes <= 720 ? e.minutes : null,
      };
    });

  const cleanDayRatings = {};
  if (raw.dayRatings && typeof raw.dayRatings === 'object' && !Array.isArray(raw.dayRatings)) {
    for (const [day, val] of Object.entries(raw.dayRatings)) {
      if (!isValidDay(day) || !val || typeof val !== 'object') continue;
      const sc = Number(val.score);
      if (!Number.isInteger(sc) || sc < 1 || sc > 10) continue;
      cleanDayRatings[day] = {
        score: sc,
        reason: cleanText(val.reason, 400),
        source: ENTRY_SOURCES.includes(val.source) ? val.source : 'ai',
        updatedAt: typeof val.updatedAt === 'string' ? val.updatedAt : nowIso,
      };
    }
  }

  return {
    version: 1,
    revision: Number.isInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0,
    timezone,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : nowIso,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso,
    settings: normalizeSettings(raw.settings),
    goals: cleanGoals,
    tasks: cleanTasks,
    entries: cleanEntries,
    dayRatings: cleanDayRatings,
  };
}

export function resolveGoal(state, query) {
  if (!query) return null;
  const q = String(query).trim();
  if (!q) return null;
  const exact = state.goals.find((g) => g.id === q);
  if (exact) return exact;
  const lower = q.toLowerCase();
  const exactTitle = state.goals.find((g) => g.title.toLowerCase() === lower);
  if (exactTitle) return exactTitle;
  return state.goals.find((g) => g.title.toLowerCase().includes(lower)) || null;
}

export function resolveTask(state, query) {
  if (!query) return null;
  const q = String(query).trim();
  if (!q) return null;
  const exact = state.tasks.find((t) => t.id === q);
  if (exact) return exact;
  const lower = q.toLowerCase();
  return state.tasks.find((t) => t.title.toLowerCase().includes(lower)) || null;
}

function computeStreak(activeDaySet, today) {
  if (!activeDaySet.size) return 0;
  let cursor = activeDaySet.has(today) ? today : activeDaySet.has(shiftDay(today, -1)) ? shiftDay(today, -1) : null;
  if (!cursor) return 0;
  let streak = 0;
  while (activeDaySet.has(cursor)) {
    streak += 1;
    cursor = shiftDay(cursor, -1);
  }
  return streak;
}

export function buildView(state, now = new Date(), { activityCounts = {}, activityMinutes = {}, screenMinutes = {} } = {}) {
  const settings = normalizeSettings(state.settings);
  const today = localDay(now, state.timezone || DEFAULT_TIMEZONE, settings.dayCutoffHour);
  const weekStart = startOfWeekDay(today);

  const entriesSorted = [...state.entries].sort((a, b) => {
    if (a.day !== b.day) return b.day.localeCompare(a.day);
    return String(b.createdAt).localeCompare(String(a.createdAt));
  });

  const dayCounts = new Map();
  const taskMinutesByDay = new Map();
  const entryMinutesByDay = new Map();
  const bumpDay = (day, amount = 1) => {
    if (!isValidDay(day) || amount <= 0) return;
    dayCounts.set(day, (dayCounts.get(day) || 0) + amount);
  };
  for (const e of state.entries) {
    bumpDay(e.day);
    if (e.minutes) entryMinutesByDay.set(e.day, (entryMinutesByDay.get(e.day) || 0) + e.minutes);
  }
  for (const t of state.tasks) {
    if (t.status === 'done' && t.completedDay) {
      bumpDay(t.completedDay);
      if (t.minutes) taskMinutesByDay.set(t.completedDay, (taskMinutesByDay.get(t.completedDay) || 0) + t.minutes);
    }
  }
  for (const [day, count] of Object.entries(activityCounts || {})) {
    bumpDay(day, Number(count) || 0);
  }

  const allMinuteDays = new Set([
    ...taskMinutesByDay.keys(),
    ...entryMinutesByDay.keys(),
    ...Object.keys(activityMinutes || {}),
    ...Object.keys(screenMinutes || {}),
  ]);
  const dayActiveMinutes = {};
  for (const d of allMinuteDays) {
    if (!isValidDay(d)) continue;
    const chatMin = Number(activityMinutes?.[d]) || 0;
    const screenFocusMin = Number(screenMinutes?.[d]) || 0;
    const taskMin = taskMinutesByDay.get(d) || 0;
    const entryMin = entryMinutesByDay.get(d) || 0;
    const total = Math.max(chatMin, screenFocusMin, taskMin) + (screenFocusMin > 0 ? 0 : entryMin);
    if (total > 0) {
      dayActiveMinutes[d] = { total, chatMinutes: chatMin, screenFocusMinutes: screenFocusMin, taskMinutes: taskMin, entryMinutes: entryMin };
    }
  }

  const goalsById = new Map(state.goals.map((g) => [g.id, g]));

  const goalStats = state.goals.map((goal) => {
    const goalTasks = state.tasks.filter((t) => t.goalId === goal.id);
    const goalEntries = entriesSorted.filter((e) => e.goalId === goal.id);
    const activeDayCounts = new Map();

    for (const e of goalEntries) {
      activeDayCounts.set(e.day, (activeDayCounts.get(e.day) || 0) + 1);
    }
    for (const t of goalTasks) {
      if (t.status === 'done' && t.completedDay) {
        activeDayCounts.set(t.completedDay, (activeDayCounts.get(t.completedDay) || 0) + 1);
      }
    }

    const activeDaySet = new Set(activeDayCounts.keys());
    const last14Days = [];
    for (let i = 13; i >= 0; i -= 1) {
      const d = shiftDay(today, -i);
      last14Days.push({ day: d, count: activeDayCounts.get(d) || 0 });
    }

    const latestEntry = goalEntries[0] || null;
    const latestWithNext = goalEntries.find((e) => e.nextStep) || null;
    const nextOpenTask =
      goalTasks.find((t) => t.status === 'open' && t.plannedDay === today) ||
      goalTasks.find((t) => t.status === 'open' && t.plannedDay && t.plannedDay < today) ||
      goalTasks.find((t) => t.status === 'open') ||
      null;

    return {
      ...goal,
      activeDays: activeDaySet.size,
      streak: computeStreak(activeDaySet, today),
      totalEntries: goalEntries.length,
      doneTasks: goalTasks.filter((t) => t.status === 'done').length,
      openTasks: goalTasks.filter((t) => t.status === 'open').length,
      latestEntry,
      nextStep: latestWithNext?.nextStep || nextOpenTask?.title || '',
      last14Days,
    };
  });

  const todayTasks = state.tasks
    .filter((t) => {
      if (t.status === 'done') return t.completedDay === today;
      return t.plannedDay === today || (t.plannedDay && t.plannedDay < today);
    })
    .map((t) => ({
      ...t,
      overdue: t.status === 'open' && Boolean(t.plannedDay && t.plannedDay < today),
      goalTitle: t.goalId ? goalsById.get(t.goalId)?.title || '' : '',
    }))
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1;
      return String(a.createdAt).localeCompare(String(b.createdAt));
    });

  const todayEntries = entriesSorted
    .filter((e) => e.day === today)
    .map((e) => ({
      ...e,
      goalTitle: e.goalId ? goalsById.get(e.goalId)?.title || '' : '',
    }));

  const todaySummary = todayEntries.find((e) => e.kind === 'summary') || null;

  // 12 calendar weeks aligned Monday -> Sunday
  const gridStart = shiftDay(weekStart, -77);
  const heatmap84 = [];
  for (let i = 0; i < 84; i += 1) {
    const d = shiftDay(gridStart, i);
    heatmap84.push({ day: d, count: dayCounts.get(d) || 0, future: d > today });
  }

  let activeDaysThisWeek = 0;
  for (const [day, count] of dayCounts.entries()) {
    if (count > 0 && day >= weekStart && day <= today) activeDaysThisWeek += 1;
  }

  const globalActiveSet = new Set([...dayCounts.entries()].filter(([, c]) => c > 0).map(([d]) => d));

  return {
    today,
    weekStart,
    timezone: state.timezone,
    settings,
    revision: state.revision,
    updatedAt: state.updatedAt,
    summary: {
      todayOpenTasks: todayTasks.filter((t) => t.status === 'open').length,
      todayDoneTasks: todayTasks.filter((t) => t.status === 'done').length,
      todayEntriesCount: todayEntries.length,
      todayActiveMinutes: dayActiveMinutes[today]?.total || 0,
      activeGoalsCount: state.goals.filter((g) => g.status === 'active').length,
      activeDaysThisWeek,
      totalActiveDays: globalActiveSet.size,
      globalStreak: computeStreak(globalActiveSet, today),
    },
    todayTasks,
    todayEntries,
    todaySummary,
    goals: goalStats,
    entries: entriesSorted.map((e) => ({
      ...e,
      goalTitle: e.goalId ? goalsById.get(e.goalId)?.title || '' : '',
    })),
    dayRatings: state.dayRatings || {},
    dayActiveMinutes,
    heatmap84,
  };
}

export function createTrackerStore({ filePath = process.env.LICHNOE_TRACKER_FILE || DEFAULT_DATA_FILE, timeZone = DEFAULT_TIMEZONE } = {}) {
  const resolvedPath = path.resolve(filePath);
  const backupPath = `${resolvedPath.replace(/\.json$/i, '')}.backup.json`;

  function ensureDir() {
    fs.mkdirSync(path.dirname(resolvedPath), { recursive: true });
  }

  function readState() {
    if (!fs.existsSync(resolvedPath)) {
      return createEmptyState(new Date(), timeZone);
    }
    const raw = fs.readFileSync(resolvedPath, 'utf8');
    return normalizeState(JSON.parse(raw));
  }

  function writeState(nextState) {
    ensureDir();
    const normalized = normalizeState(nextState);
    normalized.revision = (normalized.revision || 0) + 1;
    normalized.updatedAt = new Date().toISOString();

    if (fs.existsSync(resolvedPath)) {
      try {
        fs.copyFileSync(resolvedPath, backupPath);
      } catch {
        // Backup failure must not corrupt primary write
      }
    }

    const tmpPath = `${resolvedPath}.tmp.${process.pid}.${Date.now()}`;
    const serialized = `${JSON.stringify(normalized, null, 2)}\n`;
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    try {
      fs.renameSync(tmpPath, resolvedPath);
    } catch {
      fs.writeFileSync(resolvedPath, serialized, 'utf8');
      try { fs.unlinkSync(tmpPath); } catch {}
    }
    return normalized;
  }

  function mutate(fn) {
    const current = readState();
    const out = fn(current);
    const saved = writeState(out.state || current);
    return { ...out, state: saved, view: buildView(saved) };
  }

  function addGoal({ title, target = '' }) {
    const cleanTitle = cleanText(title, 200);
    if (!cleanTitle) throw new Error('Укажи название цели.');
    return mutate((state) => {
      const nowIso = new Date().toISOString();
      const goal = {
        id: makeId('goal'),
        title: cleanTitle,
        target: cleanText(target, 600),
        status: 'active',
        createdAt: nowIso,
        updatedAt: nowIso,
        completedAt: null,
      };
      state.goals.unshift(goal);
      return { goal, state };
    });
  }

  function updateGoal(id, patch = {}) {
    return mutate((state) => {
      const goal = resolveGoal(state, id);
      if (!goal) throw new Error('Цель не найдена.');
      if (patch.title !== undefined) {
        const t = cleanText(patch.title, 200);
        if (!t) throw new Error('Название цели не может быть пустым.');
        goal.title = t;
      }
      if (patch.target !== undefined) goal.target = cleanText(patch.target, 600);
      if (patch.status !== undefined) {
        if (!GOAL_STATUSES.includes(patch.status)) throw new Error('Некорректный статус цели.');
        goal.status = patch.status;
        goal.completedAt = patch.status === 'completed' ? new Date().toISOString() : null;
      }
      goal.updatedAt = new Date().toISOString();
      return { goal, state };
    });
  }

  function deleteGoal(id) {
    return mutate((state) => {
      const goal = resolveGoal(state, id);
      if (!goal) throw new Error('Цель не найдена.');
      state.goals = state.goals.filter((g) => g.id !== goal.id);
      for (const t of state.tasks) {
        if (t.goalId === goal.id) t.goalId = null;
      }
      for (const e of state.entries) {
        if (e.goalId === goal.id) e.goalId = null;
      }
      return { deletedId: goal.id, state };
    });
  }

  function addTask({ title, goalId = null, plannedDay = undefined, minutes = null }) {
    const cleanTitle = cleanText(title, 240);
    if (!cleanTitle) throw new Error('Укажи название задачи.');
    return mutate((state) => {
      const today = localDay(new Date(), state.timezone, state.settings?.dayCutoffHour ?? DEFAULT_SETTINGS.dayCutoffHour);
      const goal = goalId ? resolveGoal(state, goalId) : null;
      if (goalId && !goal) throw new Error(`Цель «${goalId}» не найдена.`);

      let day = null;
      if (plannedDay === undefined || plannedDay === 'today') {
        day = today;
      } else if (plannedDay === 'tomorrow') {
        day = shiftDay(today, 1);
      } else if (plannedDay === null || plannedDay === '' || plannedDay === 'none') {
        day = null;
      } else if (isValidDay(plannedDay)) {
        day = plannedDay;
      } else {
        throw new Error('Некорректная дата задачи (ожидается YYYY-MM-DD, today, tomorrow или none).');
      }

      const parsedMin = minutes === null || minutes === '' || minutes === undefined ? null : Number(minutes);
      const validMin = Number.isInteger(parsedMin) && parsedMin > 0 && parsedMin <= 480 ? parsedMin : null;

      const task = {
        id: makeId('task'),
        goalId: goal ? goal.id : null,
        title: cleanTitle,
        plannedDay: day,
        minutes: validMin,
        status: 'open',
        completedDay: null,
        completedAt: null,
        createdAt: new Date().toISOString(),
      };
      state.tasks.push(task);
      return { task, state };
    });
  }

  function updateTask(id, patch = {}) {
    return mutate((state) => {
      const task = resolveTask(state, id);
      if (!task) throw new Error('Задача не найдена.');
      const today = localDay(new Date(), state.timezone, state.settings?.dayCutoffHour ?? DEFAULT_SETTINGS.dayCutoffHour);

      if (patch.title !== undefined) {
        const t = cleanText(patch.title, 240);
        if (!t) throw new Error('Название задачи не может быть пустым.');
        task.title = t;
      }
      if (patch.goalId !== undefined) {
        if (!patch.goalId) {
          task.goalId = null;
        } else {
          const g = resolveGoal(state, patch.goalId);
          if (!g) throw new Error('Указанная цель не найдена.');
          task.goalId = g.id;
        }
      }
      if (patch.plannedDay !== undefined) {
        if (patch.plannedDay === null || patch.plannedDay === '' || patch.plannedDay === 'none') {
          task.plannedDay = null;
        } else if (patch.plannedDay === 'today') {
          task.plannedDay = today;
        } else if (patch.plannedDay === 'tomorrow') {
          task.plannedDay = shiftDay(today, 1);
        } else if (isValidDay(patch.plannedDay)) {
          task.plannedDay = patch.plannedDay;
        } else {
          throw new Error('Некорректная дата задачи.');
        }
      }
      if (patch.minutes !== undefined) {
        const m = patch.minutes === null || patch.minutes === '' ? null : Number(patch.minutes);
        task.minutes = Number.isInteger(m) && m > 0 && m <= 480 ? m : null;
      }
      if (patch.status !== undefined) {
        if (!TASK_STATUSES.includes(patch.status)) throw new Error('Некорректный статус задачи.');
        task.status = patch.status;
        if (patch.status === 'done') {
          task.completedDay = isValidDay(patch.completedDay) ? patch.completedDay : today;
          task.completedAt = new Date().toISOString();
        } else {
          task.completedDay = null;
          task.completedAt = null;
        }
      }
      return { task, state };
    });
  }

  function deleteTask(id) {
    return mutate((state) => {
      const task = resolveTask(state, id);
      if (!task) throw new Error('Задача не найдена.');
      state.tasks = state.tasks.filter((t) => t.id !== task.id);
      return { deletedId: task.id, state };
    });
  }

  function addEntry({
    title = '',
    body = '',
    kind = 'result',
    source = 'user',
    goalId = null,
    taskId = null,
    day = undefined,
    decisions = [],
    nextStep = '',
    score = null,
    scoreReason = '',
    minutes = null,
  }) {
    const cleanTitle = cleanText(title, 240);
    const cleanBody = cleanText(body, 8000);
    if (!cleanTitle && !cleanBody) throw new Error('Укажи заголовок или текст записи.');
    if (!ENTRY_KINDS.includes(kind)) throw new Error('Некорректный тип записи.');
    if (!ENTRY_SOURCES.includes(source)) throw new Error('Некорректный источник записи.');

    return mutate((state) => {
      const today = localDay(new Date(), state.timezone, state.settings?.dayCutoffHour ?? DEFAULT_SETTINGS.dayCutoffHour);
      const entryDay = !day || day === 'today' ? today : day === 'yesterday' ? shiftDay(today, -1) : day;
      if (!isValidDay(entryDay)) throw new Error('Некорректная дата записи.');

      const goal = goalId ? resolveGoal(state, goalId) : null;
      if (goalId && !goal) throw new Error(`Цель «${goalId}» не найдена.`);

      const task = taskId ? resolveTask(state, taskId) : null;
      const nowIso = new Date().toISOString();
      const cleanDecisions = Array.isArray(decisions)
        ? decisions.map((d) => cleanText(d, 400)).filter(Boolean)
        : typeof decisions === 'string' && decisions.trim()
          ? [cleanText(decisions, 400)]
          : [];
      const parsedScore = score === null || score === '' || score === undefined ? null : Number(score);
      const validScore = Number.isInteger(parsedScore) && parsedScore >= 1 && parsedScore <= 10 ? parsedScore : null;
      const parsedMin = minutes === null || minutes === '' || minutes === undefined ? null : Number(minutes);
      const validMin = Number.isInteger(parsedMin) && parsedMin > 0 && parsedMin <= 720 ? parsedMin : null;

      const entry = {
        id: makeId('entry'),
        day: entryDay,
        createdAt: nowIso,
        updatedAt: nowIso,
        goalId: goal ? goal.id : task?.goalId || null,
        taskId: task ? task.id : null,
        kind,
        source,
        title: cleanTitle || (kind === 'summary' ? `Итог дня · ${entryDay}` : 'Запись'),
        body: cleanBody,
        decisions: cleanDecisions,
        nextStep: cleanText(nextStep, 400),
        score: validScore,
        minutes: validMin,
      };
      state.entries.unshift(entry);
      if (validScore !== null) {
        state.dayRatings = state.dayRatings || {};
        state.dayRatings[entryDay] = {
          score: validScore,
          reason: cleanText(scoreReason, 400) || cleanTitle,
          source,
          updatedAt: nowIso,
        };
      }
      return { entry, state };
    });
  }

  function setDayRating({ day = 'today', score, reason = '', source = 'ai' }) {
    const parsedScore = Number(score);
    if (!Number.isInteger(parsedScore) || parsedScore < 1 || parsedScore > 10) {
      throw new Error('Оценка дня должна быть целым числом от 1 до 10.');
    }
    if (!ENTRY_SOURCES.includes(source)) throw new Error('Некорректный источник оценки.');
    return mutate((state) => {
      const today = localDay(new Date(), state.timezone, state.settings?.dayCutoffHour ?? DEFAULT_SETTINGS.dayCutoffHour);
      const targetDay = !day || day === 'today' ? today : day === 'yesterday' ? shiftDay(today, -1) : day;
      if (!isValidDay(targetDay)) throw new Error('Некорректная дата.');
      state.dayRatings = state.dayRatings || {};
      const rating = {
        score: parsedScore,
        reason: cleanText(reason, 400),
        source,
        updatedAt: new Date().toISOString(),
      };
      state.dayRatings[targetDay] = rating;
      return { day: targetDay, rating, state };
    });
  }

  function updateEntry(id, patch = {}) {
    return mutate((state) => {
      const entry = state.entries.find((e) => e.id === id);
      if (!entry) throw new Error('Запись не найдена.');

      if (patch.title !== undefined) entry.title = cleanText(patch.title, 240) || entry.title;
      if (patch.body !== undefined) entry.body = cleanText(patch.body, 8000);
      if (patch.kind !== undefined) {
        if (!ENTRY_KINDS.includes(patch.kind)) throw new Error('Некорректный тип записи.');
        entry.kind = patch.kind;
      }
      if (patch.day !== undefined) {
        if (!isValidDay(patch.day)) throw new Error('Некорректная дата записи.');
        entry.day = patch.day;
      }
      if (patch.goalId !== undefined) {
        if (!patch.goalId) entry.goalId = null;
        else {
          const g = resolveGoal(state, patch.goalId);
          if (!g) throw new Error('Цель не найдена.');
          entry.goalId = g.id;
        }
      }
      if (patch.decisions !== undefined) {
        entry.decisions = Array.isArray(patch.decisions)
          ? patch.decisions.map((d) => cleanText(d, 400)).filter(Boolean)
          : [];
      }
      if (patch.nextStep !== undefined) entry.nextStep = cleanText(patch.nextStep, 400);
      if (patch.score !== undefined) {
        const sc = patch.score === null || patch.score === '' ? null : Number(patch.score);
        entry.score = Number.isInteger(sc) && sc >= 1 && sc <= 10 ? sc : null;
        if (entry.score !== null) {
          state.dayRatings = state.dayRatings || {};
          state.dayRatings[entry.day] = {
            score: entry.score,
            reason: cleanText(patch.scoreReason, 400) || entry.title,
            source: entry.source,
            updatedAt: new Date().toISOString(),
          };
        }
      }
      if (patch.minutes !== undefined) {
        const m = patch.minutes === null || patch.minutes === '' ? null : Number(patch.minutes);
        entry.minutes = Number.isInteger(m) && m > 0 && m <= 720 ? m : null;
      }
      entry.updatedAt = new Date().toISOString();
      return { entry, state };
    });
  }

  function deleteEntry(id) {
    return mutate((state) => {
      const exists = state.entries.some((e) => e.id === id);
      if (!exists) throw new Error('Запись не найдена.');
      state.entries = state.entries.filter((e) => e.id !== id);
      return { deletedId: id, state };
    });
  }

  function updateSettings(patch = {}) {
    return mutate((state) => {
      state.settings = normalizeSettings(patch, state.settings);
      return { settings: state.settings, state };
    });
  }

  function importData(payload) {
    const normalized = normalizeState(payload);
    const saved = writeState(normalized);
    return { state: saved, view: buildView(saved) };
  }

  function getSnapshot() {
    const state = readState();
    return { state, view: buildView(state) };
  }

  return {
    filePath: resolvedPath,
    backupPath,
    readState,
    writeState,
    getSnapshot,
    addGoal,
    updateGoal,
    deleteGoal,
    addTask,
    updateTask,
    deleteTask,
    addEntry,
    updateEntry,
    deleteEntry,
    setDayRating,
    updateSettings,
    importData,
  };
}
