import { createActivityService } from './service.mjs';
import { localDay, validDay } from './dates.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--day' || !validDay(args[1]))) {
  console.error('Использование: npm run diary:sync -- --day YYYY-MM-DD');
  process.exitCode = 1;
} else {
  const service = createActivityService();
  try {
    const day = args[1] || localDay(new Date(), service.config.timezone);
    const report = await service.sync(day);
    console.log(JSON.stringify({ ok: true, day: report.date, revision: report.revision, threads: report.coverage.threadCount, prompts: report.coverage.promptCount, complete: report.coverage.complete, issues: report.coverage.issues }, null, 2));
  } catch (error) {
    console.error(JSON.stringify({ ok: false, code: error.code || 'ACTIVITY_SYNC_FAILED', message: 'Дневник не обновлён. Предыдущий отчёт сохранён.' }));
    process.exitCode = 1;
  } finally { await service.close(); }
}
