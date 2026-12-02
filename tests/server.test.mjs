import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from '../server.mjs';
import { parseQuick } from '../src/quick.mjs';

test('local server serves application and rejects private paths and writes', async () => {
  const server = createServer();
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  try {
    const page = await fetch(url);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /src\/app\.mjs/);
    assert.equal((await fetch(`${url}/.git/config`)).status, 404);
    assert.equal((await fetch(`${url}/references/public/manifest.json`)).status, 404);
    assert.equal((await fetch(`${url}/src/%2e%2e%2f.git/config`)).status, 404);
    assert.equal((await fetch(url, { method: 'POST' })).status, 405);
    assert.match(page.headers.get('content-security-policy'), /connect-src 'self'/);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('quick input produces explicit confirmable records with integer cents', () => {
  const options = { day: '2026-12-01', id: 'q-1' };
  const expense = parseQuick('расход 150,25 кофе', options);
  assert.equal(expense.action.payload.amountCents, 15025);
  assert.equal(expense.action.payload.category, 'кофе');
  assert.equal(parseQuick('доход 30000 зарплата', options).action.payload.kind, 'income');
  assert.equal(parseQuick('сон 7,5 ч', options).action.payload.sleepHours, 7.5);
  assert.equal(parseQuick('вес 72.3 кг', options).action.payload.weightKg, 72.3);
  assert.equal(parseQuick('задача Прочитать главу', options).action.payload.title, 'Прочитать главу');
  assert.equal(parseQuick('Вечером стало спокойнее', options).action.type, 'JOURNAL_UPSERT');
  assert.throws(() => parseQuick(' ', options), /Введи/);
});
