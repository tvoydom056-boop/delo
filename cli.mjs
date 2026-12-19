#!/usr/bin/env node
import fs from 'node:fs';
import { createTrackerStore, shiftDay } from './server/tracker-store.mjs';

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        const key = arg.slice(2, eq);
        const val = arg.slice(eq + 1);
        pushFlag(flags, key, val);
      } else {
        const key = arg.slice(2);
        const next = argv[i + 1];
        if (next === undefined || next.startsWith('--')) {
          pushFlag(flags, key, true);
        } else {
          pushFlag(flags, key, next);
          i += 1;
        }
      }
    } else {
      positionals.push(arg);
    }
  }
  return { positionals, flags };
}

function pushFlag(flags, key, val) {
  if (flags[key] === undefined) flags[key] = val;
  else if (Array.isArray(flags[key])) flags[key].push(val);
  else flags[key] = [flags[key], val];
}

function asArray(val) {
  if (val === undefined || val === false) return [];
  return Array.isArray(val) ? val : [val];
}

function readStdinJson() {
  const raw = fs.readFileSync(0, 'utf8').trim();
  if (!raw) throw new Error('Ожидался JSON на стандартном вводе (--stdin-json).');
  return JSON.parse(raw);
}

function printHelp() {
  console.log(`Личное дело — CLI для прямой работы с целями, задачами и историей

Команды:
  status [--json]
      Показать сводку на сегодня: активные цели (день работы), задачи дня и последние записи.

  goal add --title "..." [--target "..."]
  goal status <id-или-название> active|paused|completed

  task add --title "..." [--goal "..."] [--day today|tomorrow|YYYY-MM-DD|none] [--minutes 25]
  task done <id-или-название>
  task reopen <id-или-название>

  log --title "..." [--body "..."] [--kind result|summary|note|decision]
      [--goal "..."] [--day today|yesterday|YYYY-MM-DD]
      [--decision "..."] [--next "..."] [--score 1..10] [--reason "..."] [--source ai|user]
  log --stdin-json
      Принять JSON-объект записи из stdin (удобно для длинных текстов из ИИ).

  rate --score 1..10 [--reason "..."] [--day today|yesterday|YYYY-MM-DD] [--source ai|user]
      Поставить оценку дня (1–10) с коротким пояснением.

  history [--days 7] [--goal "..."] [--kind "..."] [--json]

  diary [today|yesterday|YYYY-MM-DD]
      Считать локальные чаты за день и обновить автоитог дня (activity/run.mjs).
`);
}

function formatDayWord(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} день`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} дня`;
  return `${n} дней`;
}

async function main() {
  const { positionals, flags } = parseArgs(process.argv.slice(2));
  const [cmd, sub, ...rest] = positionals;

  if (!cmd || cmd === 'help' || flags.help) {
    printHelp();
    return;
  }

  const store = createTrackerStore(flags.file ? { filePath: String(flags.file) } : {});

  if (cmd === 'status') {
    const { view } = store.getSnapshot();
    if (flags.json) {
      console.log(JSON.stringify(view, null, 2));
      return;
    }
    console.log(`Сегодня: ${view.today} | Активных дней за неделю: ${view.summary.activeDaysThisWeek} | Серия: ${formatDayWord(view.summary.globalStreak)}`);
    console.log('');
    const activeGoals = view.goals.filter((g) => g.status === 'active');
    console.log(`Активные цели (${activeGoals.length}):`);
    if (!activeGoals.length) {
      console.log('  (пока нет активных целей)');
    } else {
      for (const g of activeGoals) {
        console.log(`  - [${g.id}] ${g.title} — ${formatDayWord(g.activeDays)} работы, записей: ${g.totalEntries}`);
        if (g.latestEntry) console.log(`    Последнее (${g.latestEntry.day}): ${g.latestEntry.title}`);
        if (g.nextStep) console.log(`    Следующий шаг: ${g.nextStep}`);
      }
    }
    console.log('');
    console.log(`Задачи на сегодня (${view.todayTasks.length}):`);
    if (!view.todayTasks.length) {
      console.log('  (задач на сегодня нет)');
    } else {
      for (const t of view.todayTasks) {
        const mark = t.status === 'done' ? '[x]' : '[ ]';
        const tag = t.overdue ? ' (просрочено)' : '';
        const goal = t.goalTitle ? ` · ${t.goalTitle}` : '';
        console.log(`  ${mark} [${t.id}] ${t.title}${goal}${tag}`);
      }
    }
    if (view.todayEntries.length) {
      console.log('');
      console.log(`Записи за сегодня (${view.todayEntries.length}):`);
      for (const e of view.todayEntries) {
        console.log(`  - (${e.kind}/${e.source}) ${e.title}`);
      }
    }
    return;
  }

  if (cmd === 'goal') {
    if (sub === 'add') {
      const payload = flags['stdin-json'] ? readStdinJson() : { title: flags.title, target: flags.target || '' };
      const { goal } = store.addGoal(payload);
      console.log(JSON.stringify({ ok: true, goal }, null, 2));
      return;
    }
    if (sub === 'status') {
      const [id, status] = rest;
      const { goal } = store.updateGoal(id, { status });
      console.log(JSON.stringify({ ok: true, goal }, null, 2));
      return;
    }
    throw new Error(`Неизвестная подкоманда goal: ${sub || '(пусто)'}`);
  }

  if (cmd === 'task') {
    if (sub === 'add') {
      const payload = flags['stdin-json']
        ? readStdinJson()
        : {
            title: flags.title,
            goalId: flags.goal || null,
            plannedDay: flags.day !== undefined ? String(flags.day) : 'today',
            minutes: flags.minutes ? Number(flags.minutes) : null,
          };
      const { task } = store.addTask(payload);
      console.log(JSON.stringify({ ok: true, task }, null, 2));
      return;
    }
    if (sub === 'done' || sub === 'reopen') {
      const target = rest.join(' ') || flags.id;
      const { task } = store.updateTask(target, { status: sub === 'done' ? 'done' : 'open' });
      console.log(JSON.stringify({ ok: true, task }, null, 2));
      return;
    }
    throw new Error(`Неизвестная подкоманда task: ${sub || '(пусто)'}`);
  }

  if (cmd === 'log') {
    const payload = flags['stdin-json']
      ? { source: 'ai', ...readStdinJson() }
      : {
          title: flags.title || '',
          body: flags.body || '',
          kind: flags.kind || 'result',
          source: flags.source || 'ai',
          goalId: flags.goal || null,
          taskId: flags.task || null,
          day: flags.day || 'today',
          decisions: asArray(flags.decision),
          nextStep: flags.next || '',
          score: flags.score !== undefined ? Number(flags.score) : null,
          scoreReason: flags.reason || '',
          minutes: flags.minutes !== undefined ? Number(flags.minutes) : null,
        };
    const { entry } = store.addEntry(payload);
    console.log(JSON.stringify({ ok: true, entry }, null, 2));
    return;
  }

  if (cmd === 'rate') {
    const payload = flags['stdin-json']
      ? { source: 'ai', ...readStdinJson() }
      : {
          day: flags.day || 'today',
          score: Number(flags.score),
          reason: flags.reason || '',
          source: flags.source || 'ai',
        };
    const { day, rating } = store.setDayRating(payload);
    console.log(JSON.stringify({ ok: true, day, rating }, null, 2));
    return;
  }

  if (cmd === 'history') {
    const { view } = store.getSnapshot();
    const days = Number(flags.days || 14);
    const minDay = shiftDay(view.today, -Math.max(0, days - 1));
    const goalFilter = flags.goal ? String(flags.goal).toLowerCase() : '';
    const kindFilter = flags.kind ? String(flags.kind) : '';

    const items = view.entries.filter((e) => {
      if (e.day < minDay) return false;
      if (kindFilter && e.kind !== kindFilter) return false;
      if (goalFilter && !(e.goalId === flags.goal || e.goalTitle.toLowerCase().includes(goalFilter))) return false;
      return true;
    });

    if (flags.json) {
      console.log(JSON.stringify(items, null, 2));
      return;
    }
    if (!items.length) {
      console.log('Записей за выбранный период нет.');
      return;
    }
    for (const e of items) {
      const goal = e.goalTitle ? ` · ${e.goalTitle}` : '';
      console.log(`[${e.day}] (${e.kind}/${e.source}) ${e.title}${goal}`);
      if (e.body) console.log(`  ${e.body}`);
      if (e.decisions?.length) console.log(`  Решения: ${e.decisions.join(' | ')}`);
      if (e.nextStep) console.log(`  Дальше: ${e.nextStep}`);
    }
    return;
  }

  if (cmd === 'diary') {
    const { createActivityService } = await import('./activity/service.mjs');
    const { localDay } = await import('./activity/dates.mjs');
    const service = createActivityService();
    try {
      const today = localDay(new Date(), service.config.timezone);
      const target = !sub || sub === 'today' ? today : sub === 'yesterday' ? shiftDay(today, -1) : sub;
      const report = await service.sync(target);
      console.log(JSON.stringify({
        ok: true,
        date: report.date,
        status: report.status,
        summary: report.summary,
        topics: report.topics?.length || 0,
        results: report.results?.length || 0,
        nextSteps: report.nextSteps?.length || 0,
      }, null, 2));
    } finally {
      await service.close();
    }
    return;
  }

  throw new Error(`Неизвестная команда: ${cmd}`);
}

main().catch((error) => {
  console.error(`Ошибка: ${error.message}`);
  process.exit(1);
});
