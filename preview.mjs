import { createServer } from './serve.mjs';

const activity = {
  config: { timezone: 'Asia/Baku' },
  report: () => null,
  status: () => ({ running: false, lastSuccessAt: null, lastError: 'В отдельной копии сбор дневника не запущен. Основной дневник сохранён.' }),
  ensure() {},
  async sync() {},
  async close() {},
};
const server = createServer({ activityOptions: { auto: false, service: activity } });
server.listen(Number(process.env.PORT || 4184), '127.0.0.1', () => {
  console.log(`ARC branch preview: http://127.0.0.1:${server.address().port}/`);
});
