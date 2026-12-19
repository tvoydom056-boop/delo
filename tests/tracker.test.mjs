import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createTrackerStore, buildView, localDay } from '../server/tracker-store.mjs';
import { createRyadomStore } from '../server/ryadom-store.mjs';
import { classifyWindow, evaluateFocusGate } from '../server/screen-classifier.mjs';
import { createScreenTracker } from '../server/screen-tracker.mjs';
import { createServer } from '../serve.mjs';
import { estimateActiveTime } from '../activity/api.mjs';

const PROJECT_ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

function makeTempFile() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lichnoe-delo-test-'));
  return { dir, filePath: path.join(dir, 'tracker.json') };
}

test('tracker-store: goals, tasks, entries, activeDays and streak', () => {
  const { dir, filePath } = makeTempFile();
  try {
    const store = createTrackerStore({ filePath });
    const { goal } = store.addGoal({ title: 'React и TypeScript', target: 'Писать компоненты сам' });
    assert.ok(goal.id.startsWith('goal-'));

    store.addEntry({
      goalId: goal.id,
      kind: 'result',
      source: 'user',
      day: '2026-12-02',
      title: 'Вывел список через map',
      body: 'Разобрался с key и jsx',
      nextStep: 'Добавить поиск',
    });
    store.addEntry({
      goalId: goal.id,
      kind: 'summary',
      source: 'ai',
      day: '2026-12-03',
      title: 'Итог дня',
      body: 'Закрепил filter',
      decisions: ['Писать сам без готовых решений'],
      nextStep: 'Сделать практику товаров',
    });
    store.addEntry({
      goalId: goal.id,
      kind: 'note',
      source: 'ai',
      day: '2026-12-04',
      title: 'Разница => (...) и => { return }',
      body: 'Без return в фигурных скобках map возвращает void[]',
    });

    const { task } = store.addTask({
      title: 'Добавить поиск в ProductsPractice',
      goalId: goal.id,
      plannedDay: '2026-12-04',
      minutes: 25,
    });
    store.updateTask(task.id, { status: 'done', completedDay: '2026-12-04' });

    const state = store.readState();
    const view = buildView(state, new Date('2026-12-04T12:00:00+04:00'));

    assert.equal(view.today, '2026-12-04');
    assert.equal(view.goals.length, 1);
    assert.equal(view.goals[0].activeDays, 3);
    assert.equal(view.goals[0].streak, 3);
    assert.equal(view.goals[0].totalEntries, 3);
    assert.equal(view.goals[0].doneTasks, 1);
    assert.equal(view.goals[0].nextStep, 'Сделать практику товаров');
    assert.equal(view.summary.todayDoneTasks, 1);
    assert.ok(fs.existsSync(store.backupPath), 'backup file should exist after multiple writes');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HTTP API: CRUD goals/tasks/entries and export/import', async () => {
  const { dir, filePath } = makeTempFile();
  const store = createTrackerStore({ filePath });
  const server = createServer({ store, enableActivity: false, watchIntervalMs: 0 });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const gRes = await fetch(`${base}/api/goals`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Тестовая цель', target: 'Готово' }),
    });
    assert.equal(gRes.status, 201);
    const gJson = await gRes.json();
    const goalId = gJson.goal.id;

    const tRes = await fetch(`${base}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Сделать шаг', goalId, plannedDay: 'today', minutes: 20 }),
    });
    assert.equal(tRes.status, 201);
    const tJson = await tRes.json();

    const pRes = await fetch(`${base}/api/tasks/${tJson.task.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'done' }),
    });
    assert.equal(pRes.status, 200);

    const eRes = await fetch(`${base}/api/entries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        goalId,
        kind: 'summary',
        source: 'ai',
        title: 'Итог дня',
        body: 'Всё работает',
        decisions: ['Оставляем 3 экрана'],
      }),
    });
    assert.equal(eRes.status, 201);

    const stateRes = await fetch(`${base}/api/tracker`);
    const stateJson = await stateRes.json();
    assert.equal(stateJson.ok, true);
    assert.equal(stateJson.view.goals[0].activeDays, 1);
    assert.equal(stateJson.view.entries.length, 1);

    const expRes = await fetch(`${base}/api/export`);
    assert.equal(expRes.status, 200);
    const backup = await expRes.json();
    assert.equal(backup.goals.length, 1);

    const impRes = await fetch(`${base}/api/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(backup),
    });
    assert.equal(impRes.status, 200);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI: goal add, task add/done, log via stdin-json, and status', () => {
  const { dir, filePath } = makeTempFile();
  const cli = path.join(PROJECT_ROOT, 'cli.mjs');
  const env = { ...process.env, LICHNOE_TRACKER_FILE: filePath };

  try {
    execFileSync(process.execPath, [cli, 'goal', 'add', '--title', 'Изучить React', '--target', 'Проект через 3 недели'], { env });
    execFileSync(process.execPath, [cli, 'task', 'add', '--title', 'Написать filter', '--goal', 'React', '--day', 'today'], { env });
    execFileSync(process.execPath, [cli, 'task', 'done', 'filter'], { env });
    execFileSync(process.execPath, [cli, 'log', '--stdin-json'], {
      env,
      input: JSON.stringify({
        goalId: 'React',
        kind: 'summary',
        title: 'Итог дня через CLI',
        body: 'Отлично поработали с filter и map',
        decisions: ['Продолжаем практику без готового кода'],
        nextStep: 'Добавить чекбокс',
      }),
    });

    const out = execFileSync(process.execPath, [cli, 'status', '--json'], { env, encoding: 'utf8' });
    const parsed = JSON.parse(out);
    assert.equal(parsed.goals.length, 1);
    assert.equal(parsed.goals[0].activeDays, 1);
    assert.equal(parsed.entries.length, 1);
    assert.equal(parsed.entries[0].source, 'ai');
    assert.equal(parsed.todayTasks[0].status, 'done');

    execFileSync(process.execPath, [cli, 'rate', '--score', '8', '--reason', 'Хороший фокус и практика'], { env });
    const ratedOut = JSON.parse(execFileSync(process.execPath, [cli, 'status', '--json'], { env, encoding: 'utf8' }));
    assert.equal(ratedOut.dayRatings[ratedOut.today].score, 8);
    assert.equal(ratedOut.dayRatings[ratedOut.today].reason, 'Хороший фокус и практика');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('estimateActiveTime clusters prompts into active sessions with 20m idle gap', () => {
  const report = {
    date: '2026-12-04',
    timezone: 'Asia/Baku',
    prompts: [
      { at: '2026-12-04T06:00:00Z' }, // 10:00 Baku
      { at: '2026-12-04T06:10:00Z' }, // 10:10 Baku -> same session (10m + 5m = 15m)
      { at: '2026-12-04T07:00:00Z' }, // 11:00 Baku -> new session (50m gap > 20m)
      { at: '2026-12-04T07:15:00Z' }, // 11:15 Baku -> same session (15m + 5m = 20m)
    ],
    evidence: [],
  };
  const res = estimateActiveTime(report);
  assert.equal(res.sessionCount, 2);
  assert.equal(res.activeMinutes, 35);
  assert.equal(res.sessions[0].start, '10:00');
  assert.equal(res.sessions[0].end, '10:10');
});

test('HTTP API: /api/ai/voice-apply structures speech and auto-creates goals and steps', async () => {
  const { dir, filePath } = makeTempFile();
  const store = createTrackerStore({ filePath });
  const server = createServer({
    store,
    enableActivity: false,
    watchIntervalMs: 0,
    voiceAiOptions: {
      runner: async () => ({
        goals: [
          {
            title: 'Освоить React и TypeScript',
            target: 'Самостоятельно писать компоненты к новому проекту',
            steps: [
              { title: 'Дописать поиск в ProductsPractice', day: 'today', minutes: 25 },
            ],
          },
        ],
        tasks: [],
        entries: [],
        summary: 'Добавлена цель «Освоить React и TypeScript» и 1 шаг на сегодня.',
      }),
    },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const res = await fetch(`${base}/api/ai/voice-apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Ну хочу освоить реакт и тайпскрипт и сегодня дописать поиск на 25 минут', mode: 'goal' }),
    });
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.ok, true);
    assert.equal(json.usedAi, true);
    assert.equal(json.created.goals.length, 1);
    assert.equal(json.created.tasks.length, 1);
    assert.equal(json.view.goals[0].title, 'Освоить React и TypeScript');
    assert.equal(json.view.todayTasks[0].title, 'Дописать поиск в ProductsPractice');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HTTP API: /api/ryadom settings, video parsing, launch command, and timer persistence', async () => {
  const { dir, filePath } = makeTempFile();
  const ryadomFile = path.join(dir, 'ryadom.json');
  const store = createTrackerStore({ filePath });
  const ryadomStore = createRyadomStore({ filePath: ryadomFile });
  const launchedCalls = [];
  const server = createServer({
    store,
    ryadomStore,
    ryadomLauncher: async (payload) => launchedCalls.push(payload),
    enableActivity: false,
    watchIntervalMs: 0,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const initial = await (await fetch(`${base}/api/ryadom`)).json();
    assert.equal(initial.ok, true);
    assert.equal(initial.ryadom.settings.videoId, 'qk_c8PNXZXw');
    assert.equal(initial.ryadom.timer.status, 'idle');

    const saved = await (
      await fetch(`${base}/api/ryadom/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          task: 'Сделать чекбокс фильтра',
          videoId: 'https://youtu.be/dQw4w9WgXcQ',
          workMinutes: 30,
          theme: 'paper',
        }),
      })
    ).json();
    assert.equal(saved.ok, true);
    assert.equal(saved.ryadom.settings.videoId, 'dQw4w9WgXcQ');
    assert.equal(saved.ryadom.settings.workMinutes, 30);
    assert.equal(saved.ryadom.settings.theme, 'paper');
    assert.equal(saved.ryadom.timer.durationMs, 30 * 60000);

    const started = await (
      await fetch(`${base}/api/ryadom/timer`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start-task', task: 'Проверка задачи', taskId: 'task-1', minutes: 15 }),
      })
    ).json();
    assert.equal(started.ok, true);
    assert.equal(started.ryadom.timer.status, 'running');
    assert.equal(started.ryadom.settings.task, 'Проверка задачи');
    assert.equal(started.ryadom.settings.taskId, 'task-1');
    assert.equal(started.ryadom.timer.durationMs, 15 * 60000);
    assert.ok(fs.existsSync(ryadomFile), 'ryadom state file should be saved');

    const launched = await (
      await fetch(`${base}/api/ryadom/launch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task: 'Запустить отдельно', taskId: 'task-42', minutes: 20, startTimer: true }),
      })
    ).json();
    assert.equal(launched.ok, true);
    assert.equal(launched.launched, 'desktop');
    assert.equal(launchedCalls.length, 1);
    const cmdFile = path.join(dir, 'ryadom-command.json');
    assert.ok(fs.existsSync(cmdFile), 'ryadom-command.json should be written for desktop app sync');
    const cmd = JSON.parse(fs.readFileSync(cmdFile, 'utf8'));
    assert.equal(cmd.task, 'Запустить отдельно');
    assert.equal(cmd.taskId, 'task-42');
    assert.equal(cmd.action, 'start-task');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dayCutoffHour: night hours before cutoff belong to previous day', () => {
  const night = new Date('2026-12-09T01:30:00+04:00');
  assert.equal(localDay(night, 'Asia/Baku', 0), '2026-12-09');
  assert.equal(localDay(night, 'Asia/Baku', 4), '2026-12-08');
  const morning = new Date('2026-12-09T04:15:00+04:00');
  assert.equal(localDay(morning, 'Asia/Baku', 4), '2026-12-09');
});

test('screen-classifier: classifies apps, educational YouTube, overrides, and Focus Gate states', () => {
  assert.deepEqual(classifyWindow({ processName: 'Code.exe', title: 'app.mjs - VS Code' }), {
    app: 'VS Code',
    category: 'focus',
    process: 'Code',
  });
  assert.equal(classifyWindow({ processName: 'chrome.exe', title: 'Funny cats - YouTube' }).category, 'distraction');
  assert.equal(classifyWindow({ processName: 'chrome.exe', title: 'React TypeScript Tutorial - YouTube' }).app, 'YouTube · учёба');
  assert.equal(classifyWindow({ processName: 'chrome.exe', title: 'React TypeScript Tutorial - YouTube' }).category, 'focus');
  assert.equal(classifyWindow({ processName: 'chrome.exe', title: 'ChatGPT - OpenAI' }).category, 'focus');
  assert.equal(classifyWindow({ processName: 'Telegram.exe', title: 'Telegram' }).category, 'distraction');
  assert.deepEqual(classifyWindow({ processName: 'deadlock.exe', title: 'Deadlock' }), {
    app: 'Deadlock',
    category: 'distraction',
    process: 'deadlock',
  });
  assert.deepEqual(classifyWindow({ processName: 'ChatGPT.exe', title: 'ChatGPT' }), {
    app: 'ИИ-чат',
    category: 'focus',
    process: 'ChatGPT',
  });
  assert.equal(
    classifyWindow({ processName: 'Telegram.exe', title: 'Telegram' }, { overrides: { Telegram: 'focus' } }).category,
    'focus'
  );

  // Scheduled for tomorrow -> not locked yet today
  const fgFuture = evaluateFocusGate({
    settings: { focusGateEnabled: true, focusGateMinutes: 120, focusGateStartDay: '2026-12-09' },
    screenDay: { focusSec: 600 },
    today: '2026-12-08',
    now: new Date('2026-12-08T18:00:00+04:00'),
  });
  assert.equal(fgFuture.scheduledForFuture, true);
  assert.equal(fgFuture.locked, false);

  // Active day with <120m -> locked
  const fgLocked = evaluateFocusGate({
    settings: { focusGateEnabled: true, focusGateMinutes: 120, focusGateStartDay: '2026-12-09' },
    screenDay: { focusSec: 45 * 60 },
    today: '2026-12-09',
    now: new Date('2026-12-09T11:00:00+04:00'),
  });
  assert.equal(fgLocked.locked, true);
  assert.equal(fgLocked.remainingMinutes, 75);

  // Study pass active -> unlocked temporarily
  const fgPass = evaluateFocusGate({
    settings: {
      focusGateEnabled: true,
      focusGateMinutes: 120,
      focusGateStartDay: '2026-12-09',
      focusGateStudyPassUntil: '2026-12-09T11:10:00+04:00',
      focusGateStudyTopic: 'React hooks',
    },
    screenDay: { focusSec: 45 * 60 },
    today: '2026-12-09',
    now: new Date('2026-12-09T11:02:00+04:00'),
  });
  assert.equal(fgPass.studyPassActive, true);
  assert.equal(fgPass.locked, false);

  // Goal met (>=120m) -> unlocked
  const fgMet = evaluateFocusGate({
    settings: { focusGateEnabled: true, focusGateMinutes: 120, focusGateStartDay: '2026-12-09' },
    screenDay: { focusSec: 120 * 60 },
    today: '2026-12-09',
    now: new Date('2026-12-09T14:00:00+04:00'),
  });
  assert.equal(fgMet.goalMet, true);
  assert.equal(fgMet.locked, false);
});

test('HTTP API: /api/screen, /api/screen/rule, and /api/settings (Focus Gate + dayCutoffHour)', async () => {
  const { dir, filePath } = makeTempFile();
  const screenFile = path.join(dir, 'screen-activity.json');
  const store = createTrackerStore({ filePath });
  const gateEvents = [];
  const screenTracker = createScreenTracker({
    filePath: screenFile,
    getSettings: () => store.readState().settings,
    getTimeZone: () => store.readState().timezone,
    onGateBlocked: (ev) => gateEvents.push(ev),
  });
  const now = new Date('2026-12-09T12:00:00+04:00');
  screenTracker.recordSample({ processName: 'Code.exe', title: 'index.ts - VS Code', idleSec: 2, durationSec: 1800, now });
  const sample2 = screenTracker.recordSample({ processName: 'chrome.exe', title: 'Stream - YouTube - Google Chrome', idleSec: 1, durationSec: 600, now: new Date('2026-12-09T12:00:10+04:00') });
  assert.equal(sample2.gateBlocked, true);
  assert.equal(gateEvents.length, 1);
  assert.equal(gateEvents[0].app, 'YouTube');
  const sampleEmpty = screenTracker.recordSample({ processName: '', title: '', hwnd: '0', idleSec: 1, durationSec: 60, now: new Date('2026-12-09T12:00:20+04:00') });
  assert.equal(sampleEmpty.category, 'afk');

  const server = createServer({
    store,
    screenTracker,
    enableActivity: false,
    enableScreenTracker: false,
    watchIntervalMs: 0,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  try {
    const sRes = await (await fetch(`${base}/api/screen?day=2026-12-09`)).json();
    assert.equal(sRes.ok, true);
    assert.equal(sRes.screen.focusSec, 1800);
    assert.equal(sRes.screen.distractionSec, 600);
    assert.equal(sRes.screen.apps.length, 2);
    assert.equal(sRes.screen.apps[1].details[0].title, 'Stream');
    assert.equal(sRes.screen.sessions.length, 2);
    assert.equal(sRes.screen.sessions[0].app, 'VS Code');
    assert.equal(sRes.screen.sessions[1].app, 'YouTube');
    assert.equal(sRes.screen.sessions[1].detail, 'Stream');

    const rRes = await (
      await fetch(`${base}/api/screen/rule`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ app: 'YouTube', category: 'neutral' }),
      })
    ).json();
    assert.equal(rRes.ok, true);
    assert.equal(rRes.rules.overrides.YouTube, 'neutral');

    const cfgRes = await (
      await fetch(`${base}/api/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dayCutoffHour: 5, focusGateMinutes: 90, studyPassMinutes: 10, studyTopic: 'TS types' }),
      })
    ).json();
    assert.equal(cfgRes.ok, true);
    assert.equal(cfgRes.settings.dayCutoffHour, 5);
    assert.equal(cfgRes.settings.focusGateMinutes, 90);
    assert.equal(cfgRes.settings.focusGateStudyTopic, 'TS types');
    assert.ok(cfgRes.settings.focusGateStudyPassUntil);

    // YouTube whitelist rules & Honest Week summary (including raise suggestion after 5-day streak)
    const wlRes = await (
      await fetch(`${base}/api/screen/rules`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ focusOverrideTitles: 'react, next.js, алгоритм, React' }),
      })
    ).json();
    assert.equal(wlRes.ok, true);
    assert.deepEqual(wlRes.rules.focusOverrideTitles, ['react', 'next.js', 'алгоритм']);

    // Record 5 consecutive days of >= 60m focus to verify passStreak and suggestedNextTarget
    await fetch(`${base}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ focusGateMinutes: 60 }),
    });
    for (const d of ['2026-12-05', '2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09']) {
      screenTracker.recordSample({
        processName: 'Code.exe',
        title: 'work.ts - VS Code',
        idleSec: 1,
        durationSec: 4000,
        now: new Date(`${d}T12:00:00+04:00`),
      });
    }
    screenTracker.recordSample({
      processName: 'Telegram.exe',
      title: 'Telegram',
      idleSec: 1,
      durationSec: 900,
      now: new Date('2026-12-08T19:00:00+04:00'),
    });
    const wkRes = await (await fetch(`${base}/api/screen/weekly?day=2026-12-09`)).json();
    assert.equal(wkRes.ok, true);
    assert.equal(wkRes.weekly.days.length, 7);
    assert.equal(wkRes.weekly.passStreak, 5);
    assert.equal(wkRes.weekly.suggestedNextTarget, 75);
    assert.equal(wkRes.weekly.topDistractions[0].name, 'Telegram');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
