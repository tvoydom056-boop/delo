import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createActivityService } from '../activity/service.mjs';
import { createActivityUI } from '../dist/activity-ui.mjs';

test('long canonical prompts and answer evidence remain readable through the complete local report', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'rpg-activity-evidence-'));
  const day = '2026-11-29', prompt = `${'Вопрос. '.repeat(600)}PROMPT_TAIL`, answer = `${'Ответ. '.repeat(4000)}ANSWER_TAIL`;
  const events = [{ id: 'p', kind: 'prompt', threadId: 'thread', turnId: 'turn', itemId: 'p', at: `${day}T08:00:00Z`, text: prompt }, { id: 'a', kind: 'answer', threadId: 'thread', turnId: 'turn', itemId: 'a', at: `${day}T08:01:00Z`, text: answer }];
  const service = createActivityService({ directory, scopes: [{ id: 'selected', label: 'Проект', cwd: directory }], clock: () => new Date(`${day}T09:00:00Z`), collect: async () => ({ events, threads: [{ id: 'thread', projectId: 'selected', projectLabel: 'Проект', title: 'Настоящий источник' }], turns: [], checkpoint: {}, coverage: { complete: true, issues: [] } }), analyze: async () => ({ summary: 'Обсуждали задачу.', topics: [], outcomes: [{ title: 'Сообщение о результате', actor: 'agent', status: 'reported', evidenceIds: ['a'] }], nextSteps: [], coverage: { complete: true, issues: [] } }) });
  t.after(async () => { await service.close(); assert.equal(path.dirname(directory), tmpdir()); await rm(directory, { recursive: true, force: true }); });
  const report = await service.sync(day);
  assert.equal(report.prompts[0].text, prompt);
  assert.equal(report.evidence[0].text, answer);
  const ui = createActivityUI({ redraw: () => {}, fetch: async () => ({ ok: true, headers: { get: () => 'token' }, json: async () => ({ ok: true, report, sync: { running: false, lastSuccessAt: null, lastError: null } }) }) });
  try { await ui.load(day); const html = ui.render(day); assert.ok(html.includes('PROMPT_TAIL')); assert.ok(html.includes('ANSWER_TAIL')); }
  finally { ui.dispose(); }
});
