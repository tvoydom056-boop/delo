import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ANALYSIS_VERSION, PART_CACHE_VERSION, analyzeActivity, redactActivityText } from '../activity/analyze.mjs';

const events = [
  { id: 'event-1', threadId: 'thread-1', turnId: 'turn-1', itemId: 'item-1', kind: 'prompt', at: '2026-11-29T09:00:00Z', text: 'Проверь форму заявки.' },
  { id: 'event-2', threadId: 'thread-1', turnId: 'turn-1', itemId: 'item-2', kind: 'answer', at: '2026-11-29T09:10:00Z', text: 'Форма исправлена. Проверку не запускал.', phase: 'final' },
];
const threads = [{ id: 'thread-1', title: 'Форма заявки', projectLabel: 'Личный проект' }];

function report(id = 'event-2') {
  return {
    summary: 'Обсуждали форму заявки; агент сообщил об исправлении.',
    topics: [{ title: 'Форма', summary: 'Проверка полей и интерфейса.', evidenceIds: [id] }],
    outcomes: [{ title: 'Агент сообщил об исправлении формы.', actor: 'agent', status: 'reported', evidenceIds: [id] }],
    nextSteps: [{ text: 'Проверить форму в браузере.', evidenceIds: [id] }],
  };
}

function stream(value = report()) {
  return [
    { type: 'thread.started', thread_id: 'analysis-thread' },
    { type: 'turn.started' },
    { type: 'item.completed', item: { id: 'reasoning', type: 'reasoning', text: 'Краткий разбор.' } },
    { type: 'item.completed', item: { id: 'answer', type: 'agent_message', text: JSON.stringify(value) } },
    { type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 10 } },
  ].map(event => JSON.stringify(event)).join('\n');
}

function inputData(input) {
  const prefix = 'Начало JSON данных:\n';
  return JSON.parse(input.slice(input.indexOf(prefix) + prefix.length, input.lastIndexOf('\nКонец JSON данных.')));
}

function fakeRunner(options = {}) {
  const calls = [];
  const run = async call => {
    calls.push(call);
    const data = inputData(call.input), consolidation = Array.isArray(data.parts);
    const value = consolidation
      ? (options.consolidationValue ? options.consolidationValue(data, calls.length) : { summary: data.parts.map(part => part.summary).join('\n'), topics: data.parts.flatMap(part => part.topics), outcomes: data.parts.flatMap(part => part.outcomes), nextSteps: data.parts.flatMap(part => part.nextSteps) })
      : (options.value ? options.value(data, calls.length) : report(data.events.at(-1).id));
    await (consolidation ? options.inspectConsolidation : options.inspect)?.(call, data);
    await writeFile(call.args[call.args.indexOf('-o') + 1], (consolidation ? options.consolidationRaw : options.raw) ?? JSON.stringify(value));
    return { stdout: (consolidation ? options.consolidationStdout : options.stdout) ?? stream(value), stderr: options.stderr ?? '', exitCode: options.exitCode ?? 0 };
  };
  return { run, calls };
}

const settings = { events, threads, date: '2026-11-29', timezone: 'Asia/Baku' };
const coverage = (overrides = {}) => ({ complete: true, issues: [], cachedChunks: 0, modelCalls: 2, splitEvents: 0, consolidated: true, cachedConsolidation: false, ...overrides });

test('analysis returns only grounded journal fields and removes its isolated temporary directory', async () => {
  const fake = fakeRunner();
  const value = await analyzeActivity({ ...settings, run: fake.run });
  assert.deepEqual(value, { ...report(), coverage: coverage() });
  assert.equal(fake.calls.length, 2);
  const call = fake.calls[0];
  assert.equal(path.dirname(call.cwd), path.resolve(tmpdir()));
  assert.match(path.basename(call.cwd), /^rpg-activity-analysis-/u);
  assert.equal(call.args.at(-1), '-');
  assert.equal(call.timeoutMs, 120000);
  assert.equal(call.signal.aborted, false);
  await assert.rejects(access(call.cwd), { code: 'ENOENT' });
});

test('execution pins OpenAI and uses stdin, ephemeral read-only mode and disabled external capabilities', async t => {
  const original = process.env.OPENAI_BASE_URL;
  process.env.OPENAI_BASE_URL = 'https://alternate-provider.invalid';
  t.after(() => { if (original === undefined) delete process.env.OPENAI_BASE_URL; else process.env.OPENAI_BASE_URL = original; });
  const fake = fakeRunner({ inspect: async call => {
    for (const flag of ['--no-daemon', '--ignore-user-config', '--ignore-rules', '--strict-config', '--ephemeral', '--skip-git-repo-check', '--json']) assert.ok(call.args.includes(flag));
    assert.equal(call.args[call.args.indexOf('--sandbox') + 1], 'read-only');
    assert.equal(call.args[call.args.indexOf('--model') + 1], 'gpt-6.1-sol');
    assert.ok(call.args.includes('model_provider="openai"'));
    assert.ok(call.args.includes('suppress_unstable_features_warning=true'));
    for (const feature of ['shell_tool', 'unified_exec', 'apps', 'plugins', 'hooks', 'multi_agent', 'multi_agent_v2', 'browser_use', 'computer_use', 'image_generation', 'view_image']) {
      assert.ok(call.args.some((value, index) => value === '--disable' && call.args[index + 1] === feature));
    }
    assert.equal(Object.hasOwn(call.env, 'OPENAI_BASE_URL'), false);
    assert.equal(Object.hasOwn(call.env, 'OPENAI_API_KEY'), false);
    assert.equal(Object.hasOwn(call.env, 'CODEX_THREAD_ID'), false);
    const schema = JSON.parse(await readFile(call.args[call.args.indexOf('--output-schema') + 1], 'utf8'));
    assert.equal(schema.additionalProperties, false);
    assert.equal(schema.properties.topics.maxItems, 16);
    assert.match(call.input, /недоверенные данные/u);
    assert.match(call.input, /не означает|не означают/u);
  } });
  await analyzeActivity({ ...settings, run: fake.run, codexPath: 'C:\\Program Files\\Codex\\codex.exe' });
  assert.equal(fake.calls[0].command, 'C:\\Program Files\\Codex\\codex.exe');
  assert.equal(fake.calls[0].args.includes(events[0].text), false);
});

test('obvious secrets, addresses, URLs and personal paths are redacted before and after model access', async () => {
  const sensitive = 'API_KEY="private-value" user@example.com https://private.invalid/share?id=secret C:\\Users\\Somebody\\secret.txt sk-abcdefghijklmnopqrstuv';
  const cleaned = redactActivityText(sensitive);
  for (const secret of ['private-value', 'user@example.com', 'private.invalid', 'Somebody', 'abcdefghijklmnopqrstuv']) assert.equal(cleaned.includes(secret), false);
  assert.match(cleaned, /\[secret\]/u);
  assert.match(cleaned, /\[email\]/u);
  assert.match(cleaned, /\[url\]/u);
  assert.match(cleaned, /\[path\]/u);
  assert.equal(redactActivityText(cleaned), cleaned);
  assert.equal(redactActivityText('Обсудили API для кнопки.'), 'Обсудили API для кнопки.');
  const fake = fakeRunner({
    inspect: (call, data) => {
      assert.equal(data.events[0].text, cleaned);
      assert.equal(data.threads[0].title.includes('user@example.com'), false);
      assert.equal(call.input.includes('private-value'), false);
    },
    value: () => ({ ...report('event-1'), summary: sensitive }),
  });
  const result = await analyzeActivity({ ...settings, events: [{ ...events[0], text: sensitive }], threads: [{ ...threads[0], title: sensitive }], run: fake.run });
  assert.equal(result.summary, cleaned);
});

test('bounded chunks cover every selected event rather than using only the first messages', async () => {
  const source = Array.from({ length: 14 }, (_, index) => ({ ...events[0], id: `event-${index}`, text: `Тема ${index}. ${'Подробное обсуждение. '.repeat(180)}` }));
  const received = [], fake = fakeRunner({ inspect: (_call, data) => {
    assert.ok(Buffer.byteLength(JSON.stringify(data)) <= 24000);
    received.push(...data.events.map(event => event.id));
  } });
  const value = await analyzeActivity({ ...settings, events: source, run: fake.run });
  assert.ok(fake.calls.length > 1);
  assert.deepEqual(received, source.map(event => event.id));
  assert.equal(value.coverage.complete, true);
  assert.equal(value.outcomes.length, fake.calls.length - 1);
  assert.equal(value.coverage.consolidated, true);
});

test('complete Cookie and Set-Cookie headers are removed rather than only their first pair', () => {
  for (const header of ['Cookie', 'Set-Cookie', 'cookie', 'sEt-CoOkIe', '"Cookie"']) {
    const value = `${header}: SID=synthetic_sid; SESSION=synthetic_session; REMEMBER=synthetic_remember\r\nСледующая строка.`;
    const cleaned = redactActivityText(value);
    assert.doesNotMatch(cleaned, /synthetic_sid|synthetic_session|synthetic_remember/u);
    assert.match(cleaned, /\[secret\]/u);
    assert.match(cleaned, /Следующая строка\./u);
    assert.equal(redactActivityText(cleaned), cleaned);
  }
  assert.equal(redactActivityText('Cookie:\r\nОбычная строка.'), 'Cookie:\r\nОбычная строка.');
});

test('private PEM blocks including RSA, EC, OPENSSH and an unfinished block are removed', () => {
  for (const label of ['PRIVATE KEY', 'RSA PRIVATE KEY', 'EC PRIVATE KEY', 'OPENSSH PRIVATE KEY', 'ENCRYPTED PRIVATE KEY']) {
    const body = 'synthetic_private_material_only_for_a_regression_test';
    const closed = `До блока.\n-----BEGIN ${label}-----\n${body}\n-----END ${label}-----\nПосле блока.`;
    const cleaned = redactActivityText(closed);
    assert.equal(cleaned, 'До блока.\n[private key]\nПосле блока.');
    assert.equal(redactActivityText(cleaned), cleaned);
    assert.equal(redactActivityText(`-----BEGIN ${label}-----\n${body}`), '[private key]');
  }
  const truncated = `-----BEGIN RSA PRIVATE KEY-----\n${'synthetic_material_'.repeat(600)}`.slice(0, 6000);
  assert.equal(redactActivityText(truncated), '[private key]');
  assert.match(redactActivityText('-----BEGIN PUBLIC KEY-----\npublic_material\n-----END PUBLIC KEY-----'), /public_material/u);
});

test('authorization headers and named secret keys are redacted without exposing remaining header text', () => {
  for (const header of ['Authorization', 'Proxy-Authorization', '"Authorization"']) {
    const cleaned = redactActivityText(`${header}: Bearer synthetic_bearer_value; extra=synthetic_extra\nОбычная строка.`);
    assert.doesNotMatch(cleaned, /synthetic_bearer_value|synthetic_extra/u);
    assert.match(cleaned, /Обычная строка/u);
  }
  for (const key of ['OPENAI_API_KEY', 'API_KEY', 'access_token', 'refresh_token', 'client_secret', 'password', 'TELEGRAM_BOT_TOKEN']) {
    const cleaned = redactActivityText(`${key}="synthetic_secret_with_spaces value"`);
    assert.doesNotMatch(cleaned, /synthetic_secret_with_spaces|value/u);
    assert.equal(redactActivityText(cleaned), cleaned);
  }
});

test('PEM sanitization precedes the context limit so no truncated private key reaches the model', async () => {
  const text = `-----BEGIN OPENSSH PRIVATE KEY-----\n${'synthetic_material_'.repeat(700)}\n-----END OPENSSH PRIVATE KEY-----\nОбсуждали форму заявки.`;
  const fake = fakeRunner({ inspect: (_call, data) => {
    assert.equal(data.events[0].text, '[private key]\nОбсуждали форму заявки.');
    assert.doesNotMatch(data.events[0].text, /synthetic_material/u);
  } });
  const result = await analyzeActivity({ ...settings, events: [{ ...events[0], text }], run: fake.run });
  assert.deepEqual(result.coverage, coverage());
});

test('long text is split without loss while input event caps remain explicit in coverage', async () => {
  const received = [];
  const fake = fakeRunner({ inspect: (_call, data) => {
    assert.ok(data.events.every(event => event.text.length <= 6000));
    received.push(...data.events.map(event => event.text));
  } });
  const textLimited = await analyzeActivity({ ...settings, events: [{ ...events[0], text: 'я'.repeat(7000) }], run: fake.run });
  assert.deepEqual(textLimited.coverage, coverage({ splitEvents: 1 }));
  assert.equal(received.join(''), 'я'.repeat(7000));
  const source = Array.from({ length: 1202 }, (_, index) => ({ ...events[0], id: `e-${index}`, text: 'Запрос.' }));
  const eventLimited = await analyzeActivity({ ...settings, events: source, run: fakeRunner().run });
  assert.equal(eventLimited.coverage.complete, false);
  assert.ok(eventLimited.coverage.issues.includes('events_omitted:2'));
});

test('chunk limits explicitly identify the uncovered tail of a large day', async () => {
  const source = Array.from({ length: 20 }, (_, index) => ({ ...events[0], id: `e-${index}`, text: 'я'.repeat(6000) }));
  const fake = fakeRunner();
  const result = await analyzeActivity({ ...settings, events: source, run: fake.run });
  assert.equal(fake.calls.filter(call => inputData(call.input).events).length, 12);
  assert.deepEqual(result.coverage, coverage({ complete: false, issues: ['events_omitted:8'], modelCalls: 13, consolidated: true, cachedConsolidation: false }));
});

test('empty days make no paid call and invalid dates, providers and timezones fail before execution', async () => {
  const fake = fakeRunner();
  assert.equal((await analyzeActivity({ ...settings, events: [], run: fake.run })).coverage.complete, true);
  assert.equal(fake.calls.length, 0);
  for (const change of [{ date: '2026-02-30' }, { timezone: 'Invalid/Timezone' }, { model: 'another-provider' }]) {
    await assert.rejects(analyzeActivity({ ...settings, ...change, run: fake.run }), { code: 'ACTIVITY_ANALYSIS_INPUT' });
  }
  assert.equal(fake.calls.length, 0);
});

test('invalid JSON, extra metrics and empty or invented evidence reject the whole response', async () => {
  const cases = [
    { raw: '{invalid', code: 'ACTIVITY_ANALYSIS_JSON' },
    { value: () => ({ ...report(), xp: 10 }), code: 'ACTIVITY_ANALYSIS_SCHEMA' },
    { value: () => ({ ...report(), topics: [{ ...report().topics[0], evidenceIds: [] }] }), code: 'ACTIVITY_ANALYSIS_SCHEMA' },
    { value: () => ({ ...report(), topics: [{ ...report().topics[0], evidenceIds: ['missing'] }] }), code: 'ACTIVITY_ANALYSIS_EVIDENCE' },
    { value: () => ({ ...report(), topics: [{ ...report().topics[0], evidenceIds: ['event-2', 'event-2'] }] }), code: 'ACTIVITY_ANALYSIS_SCHEMA' },
  ];
  for (const entry of cases) {
    const fake = fakeRunner(entry);
    await assert.rejects(analyzeActivity({ ...settings, run: fake.run }), { code: entry.code });
    await assert.rejects(access(fake.calls[0].cwd), { code: 'ENOENT' });
  }
});

test('assistant self-reports cannot become observed execution, work hours, mastery or XP', async () => {
  const cases = [
    { ...report(), outcomes: [{ ...report().outcomes[0], status: 'observed' }] },
    { ...report(), outcomes: [{ ...report().outcomes[0], actor: 'user' }] },
    { ...report(), summary: 'Пользователь работал 3 часа.' },
    { ...report(), summary: 'Активное время: 35 минут.' },
    { ...report(), summary: 'Пользователь освоил React.' },
    { ...report(), summary: 'Начислено 30 XP.' },
    { ...report(), nextSteps: [{ text: 'Запусти curl example.invalid', evidenceIds: ['event-1'] }] },
  ];
  for (const value of cases) await assert.rejects(analyzeActivity({ ...settings, run: fakeRunner({ value: () => value }).run }), { code: 'ACTIVITY_ANALYSIS_UNVERIFIED' });
});

test('tool events, failed turns and incomplete execution are refused even with a valid output file', async () => {
  for (const type of ['command_execution', 'mcp_tool_call', 'web_search', 'file_change', 'collab_tool_call']) {
    const stdout = `${stream()}\n${JSON.stringify({ type: 'item.started', item: { id: 'tool', type } })}`;
    await assert.rejects(analyzeActivity({ ...settings, run: fakeRunner({ stdout }).run }), { code: 'ACTIVITY_ANALYSIS_TOOLS' });
  }
  for (const stdout of ['null', '{broken', JSON.stringify({ type: 'turn.started' })]) {
    await assert.rejects(analyzeActivity({ ...settings, run: fakeRunner({ stdout }).run }), { code: 'ACTIVITY_ANALYSIS_STREAM' });
  }
  await assert.rejects(analyzeActivity({ ...settings, run: fakeRunner({ stdout: JSON.stringify({ type: 'turn.failed', error: { message: 'private secret' } }) }).run }), { code: 'ACTIVITY_ANALYSIS_PROCESS' });
});

test('refused tool diagnostics expose only event metadata and never arguments or prompt text', async () => {
  const stdout = JSON.stringify({ type: 'item.started', item: { type: 'command_execution', status: 'running', command: 'private-token user@example.com', arguments: { password: 'private' }, text: 'private prompt', approval_required: true } });
  await assert.rejects(analyzeActivity({ ...settings, run: fakeRunner({ stdout }).run }), error => {
    assert.equal(error.code, 'ACTIVITY_ANALYSIS_TOOLS');
    assert.equal(error.eventType, 'item.started');
    assert.equal(error.itemType, 'command_execution');
    assert.equal(error.itemStatus, 'running');
    assert.equal(error.approvalRequired, true);
    assert.doesNotMatch(JSON.stringify(error), /private|example|password/iu);
    assert.match(error.message, /command_execution/u);
    return true;
  });
});

test('runtime error items are process failures rather than proof of a tool call', async () => {
  const stdout = JSON.stringify({ type: 'item.completed', item: { type: 'error', message: '400 Invalid schema for response_format; secret-api-key=private-value' } });
  await assert.rejects(analyzeActivity({ ...settings, run: fakeRunner({ stdout }).run }), error => {
    assert.equal(error.code, 'ACTIVITY_ANALYSIS_PROCESS');
    assert.equal(error.eventType, 'item.completed');
    assert.equal(error.itemType, 'error');
    assert.equal(error.runtimeReason, 'response_schema');
    assert.equal(error.httpStatus, 400);
    assert.equal(error.permissionMentioned, false);
    assert.doesNotMatch(JSON.stringify(error), /private-value/iu);
    assert.match(error.diagnostic, /secret-api-key=\[secret\]/u);
    return true;
  });
  await assert.rejects(analyzeActivity({ ...settings, run: fakeRunner({ stdout: JSON.stringify({ type: 'turn.failed', error: { message: 'Arbitrary conversation content must stay private.' } }) }).run }), error => {
    assert.equal(error.runtimeReason, 'unknown');
    assert.equal(Object.hasOwn(error, 'diagnostic'), false);
    assert.doesNotMatch(error.message, /Arbitrary|conversation|private/u);
    return true;
  });
});

test('the exact startup notice confirming disabled code mode does not authorize tools or mask runtime failures', async () => {
  const notice = JSON.stringify({ type: 'item.completed', item: { type: 'error', message: 'Code Mode is unavailable because code-mode host is disabled. Code mode will fail closed; enable `features.code_mode_host` and install `codex-code-mode-host`.' } });
  const result = await analyzeActivity({ ...settings, run: fakeRunner({ stdout: `${notice}\n${stream()}` }).run });
  assert.equal(result.coverage.complete, true);
  const tool = JSON.stringify({ type: 'item.started', item: { type: 'command_execution' } });
  await assert.rejects(analyzeActivity({ ...settings, run: fakeRunner({ stdout: `${notice}\n${tool}\n${stream()}` }).run }), { code: 'ACTIVITY_ANALYSIS_TOOLS' });
  await assert.rejects(analyzeActivity({ ...settings, run: fakeRunner({ stdout: `${stream()}\n${notice}` }).run }), { code: 'ACTIVITY_ANALYSIS_PROCESS' });
});

test('subprocess failures expose neither diagnostics nor supplied conversation content', async () => {
  const fake = fakeRunner({ exitCode: 1, stderr: 'private-token user@example.com' });
  await assert.rejects(analyzeActivity({ ...settings, run: fake.run }), error => {
    assert.equal(error.code, 'ACTIVITY_ANALYSIS_PROCESS');
    assert.doesNotMatch(error.message, /private-token|example|форма/iu);
    return true;
  });
  await assert.rejects(access(fake.calls[0].cwd), { code: 'ENOENT' });
  await assert.rejects(analyzeActivity({ ...settings, run: async () => { throw new Error('secret input C:/private'); } }), error => {
    assert.equal(error.code, 'ACTIVITY_ANALYSIS_PROCESS');
    assert.doesNotMatch(error.message, /secret|private/iu);
    return true;
  });
});

test('cancellation prevents startup or cancels the injected runner and still deletes its workspace', async () => {
  const cancelled = new AbortController(), fake = fakeRunner();
  cancelled.abort();
  await assert.rejects(analyzeActivity({ ...settings, signal: cancelled.signal, run: fake.run }), { code: 'ACTIVITY_ANALYSIS_ABORTED' });
  assert.equal(fake.calls.length, 0);
  const controller = new AbortController();
  let directory;
  await assert.rejects(analyzeActivity({ ...settings, signal: controller.signal, run: call => {
    directory = call.cwd;
    return new Promise((resolve, reject) => {
      call.signal.addEventListener('abort', () => reject(new Error('private abort reason')), { once: true });
      controller.abort();
    });
  } }), { code: 'ACTIVITY_ANALYSIS_ABORTED' });
  await assert.rejects(access(directory), { code: 'ENOENT' });
});

test('an unresponsive run is bounded by the analysis deadline without waiting in real time', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let entered;
  const ready = new Promise(resolve => { entered = resolve; });
  const pending = analyzeActivity({ ...settings, run: call => new Promise((resolve, reject) => {
    call.signal.addEventListener('abort', () => reject(new Error('timeout')), { once: true });
    entered();
  }) });
  await ready;
  t.mock.timers.tick(120000);
  await assert.rejects(pending, { code: 'ACTIVITY_ANALYSIS_ABORTED' });
});

test('the real process adapter reports a missing executable without launching a model', async () => {
  await assert.rejects(analyzeActivity({ ...settings, codexPath: path.join(tmpdir(), `rpg-missing-codex-${process.pid}.exe`) }), { code: 'ACTIVITY_ANALYSIS_UNAVAILABLE' });
});

test('identical repeated source events are deduplicated while conflicting IDs are refused', async () => {
  const fake = fakeRunner({ inspect: (_call, data) => assert.equal(data.events.length, 2) });
  await analyzeActivity({ ...settings, events: [...events, { ...events[0] }], run: fake.run });
  await assert.rejects(analyzeActivity({ ...settings, events: [...events, { ...events[0], text: 'Другое событие.' }], run: fake.run }), { code: 'ACTIVITY_ANALYSIS_INPUT' });
});

test('long answers retain every segment and their canonical evidence ID including the final tail', async () => {
  assert.equal(ANALYSIS_VERSION, 4);
  assert.equal(PART_CACHE_VERSION, 2);
  const source = [
    { ...events[1], id: 'long-answer-one', text: `${'я'.repeat(23600)} FINAL_TAIL_ONE` },
    { ...events[1], id: 'long-answer-two', text: `${'я'.repeat(6470)} FINAL_TAIL_TWO` },
  ];
  const pieces = new Map(source.map(event => [event.id, []]));
  const fake = fakeRunner({ inspect: (_call, data) => {
    assert.ok(Buffer.byteLength(JSON.stringify(data)) <= 24000);
    for (const event of data.events) {
      assert.equal(event.kind, 'answer');
      assert.ok(pieces.has(event.id));
      assert.ok(event.segment.total > 1);
      pieces.get(event.id).push(event);
    }
  } });
  const result = await analyzeActivity({ ...settings, events: source, run: fake.run });
  for (const original of source) {
    const parts = pieces.get(original.id);
    assert.equal(parts.map(event => event.text).join(''), redactActivityText(original.text));
    assert.deepEqual(parts.map(event => event.segment.index), parts.map((_event, index) => index + 1));
    assert.equal(parts.at(-1).segment.total, parts.length);
  }
  assert.equal(result.coverage.complete, true);
  assert.deepEqual(result.coverage.issues, []);
  assert.equal(result.coverage.splitEvents, 2);
  assert.equal(result.coverage.modelCalls, fake.calls.length);
  for (const item of [...result.topics, ...result.outcomes, ...result.nextSteps]) assert.ok(item.evidenceIds.every(id => pieces.has(id)));
});

test('message splitting preserves Unicode pairs and checks original ID conflicts before any model call', async () => {
  const original = `${'a'.repeat(5999)}😀Последние символы.`;
  const pieces = [], fake = fakeRunner({ inspect: (_call, data) => pieces.push(...data.events) });
  const result = await analyzeActivity({ ...settings, events: [{ ...events[1], text: original }], run: fake.run });
  assert.equal(pieces.map(event => event.text).join(''), original);
  assert.ok(pieces.every(event => !/[\uD800-\uDBFF]$/u.test(event.text) && !/^[\uDC00-\uDFFF]/u.test(event.text)));
  assert.equal(result.coverage.splitEvents, 1);
  const conflicting = fakeRunner();
  await assert.rejects(analyzeActivity({ ...settings, events: [{ ...events[1], text: original }, { ...events[1], text: `${original} изменено` }], run: conflicting.run }), { code: 'ACTIVITY_ANALYSIS_INPUT' });
  assert.equal(conflicting.calls.length, 0);
});

test('a synthetic day matching the observed 153-event and 152056-byte input fits the bounded analysis', async () => {
  const ordinary = `${'я'.repeat(38443)}${'a'.repeat(21358)}`;
  const source = Array.from({ length: 151 }, (_, index) => ({ ...events[0], id: `day-${index}`, threadId: `thread-${index % 12}`, kind: index < 80 ? 'prompt' : 'answer', text: ordinary.slice(Math.floor(index * ordinary.length / 151), Math.floor((index + 1) * ordinary.length / 151)) }));
  source.push({ ...events[1], id: 'long-one', text: `${'я'.repeat(18588)}${'a'.repeat(5039)}` });
  source.push({ ...events[1], id: 'long-two', text: `${'я'.repeat(5117)}${'a'.repeat(1363)}` });
  assert.equal(source.reduce((sum, event) => sum + event.text.length, 0), 89908);
  assert.equal(source.reduce((sum, event) => sum + Buffer.byteLength(event.text), 0), 152056);
  const received = new Map();
  const fake = fakeRunner({ inspect: (_call, data) => {
    assert.ok(Buffer.byteLength(JSON.stringify(data)) <= 24000);
    for (const event of data.events) received.set(event.id, `${received.get(event.id) ?? ''}${event.text}`);
  } });
  const result = await analyzeActivity({ ...settings, events: source, run: fake.run });
  assert.equal(result.coverage.complete, true);
  assert.deepEqual(result.coverage.issues, []);
  assert.equal(result.coverage.splitEvents, 2);
  assert.ok(result.coverage.modelCalls - 1 <= 12);
  assert.equal(result.coverage.consolidated, true);
  for (const event of source) assert.equal(received.get(event.id), event.text);
});

test('appending a new thread and additional chunks reuses every unchanged prefix instead of reanalyzing the day', async () => {
  const source = Array.from({ length: 14 }, (_, index) => ({ ...events[0], id: `prefix-${index}`, text: `Тема ${index}. ${'Подробное обсуждение. '.repeat(180)}` }));
  const appended = Array.from({ length: 6 }, (_, index) => ({ ...events[1], id: `appended-${index}`, threadId: 'new-thread', text: `Новая тема ${index}. ${'Подробное обсуждение. '.repeat(180)}` }));
  const values = new Map(), cache = {
    get: key => values.get(key),
    set: (key, value) => {
      assert.match(key, /^[a-f0-9]{64}$/u);
      assert.deepEqual(Object.keys(value).sort(), ['nextSteps', 'outcomes', 'summary', 'topics']);
      values.set(key, structuredClone(value));
    },
  };
  const fake = fakeRunner({ inspect: (_call, data) => {
    assert.deepEqual(new Set(data.threads.map(thread => thread.id)), new Set(data.events.map(event => event.threadId)));
  } });
  const first = await analyzeActivity({ ...settings, events: source, cache, run: fake.run });
  const before = fake.calls.length;
  assert.ok(before > 2);
  const expanded = await analyzeActivity({ ...settings, events: [...source, ...appended], threads: [...threads, { id: 'new-thread', title: 'Новый диалог', projectLabel: 'Другой проект' }], cache, run: fake.run });
  assert.ok(expanded.coverage.cachedChunks + expanded.coverage.modelCalls > first.coverage.modelCalls);
  assert.ok(expanded.coverage.cachedChunks >= first.coverage.modelCalls - 2);
  assert.ok(expanded.coverage.modelCalls < first.coverage.modelCalls);
  assert.equal(fake.calls.length - before, expanded.coverage.modelCalls);
  const replay = await analyzeActivity({ ...settings, events: [...source, ...appended], threads: [...threads, { id: 'new-thread', title: 'Новый диалог', projectLabel: 'Другой проект' }], cache, run: async () => { throw new Error('A cache hit must not execute Codex or fake a CLI stream'); } });
  assert.equal(replay.coverage.modelCalls, 0);
  assert.equal(replay.coverage.cachedChunks, expanded.coverage.cachedChunks + expanded.coverage.modelCalls - 1);
  assert.equal(replay.coverage.cachedConsolidation, true);
  assert.deepEqual(replay.topics, expanded.topics);
  assert.equal(replay.coverage.complete, true);
});

test('corrupt cached parts are revalidated against current evidence and recomputed', async () => {
  const values = new Map(), fake = fakeRunner();
  await analyzeActivity({ ...settings, cache: values, run: fake.run });
  const key = [...values.keys()][0];
  for (const corrupt of ['{not a parsed valid part}', { ...report(), topics: [{ ...report().topics[0], evidenceIds: ['not-current-evidence'] }] }, { ...report(), outcomes: [{ ...report().outcomes[0], status: 'observed' }] }]) {
    values.set(key, corrupt);
    const result = await analyzeActivity({ ...settings, cache: values, run: fake.run });
    assert.deepEqual(result.coverage, coverage({ modelCalls: 1, cachedConsolidation: true }));
    assert.equal(typeof values.get(key), 'object');
  }
  const result = await analyzeActivity({ ...settings, cache: { get: () => { throw new SyntaxError('broken serialized cache'); }, set: () => {} }, run: fake.run });
  assert.equal(result.coverage.modelCalls, 2);
  assert.equal(result.coverage.cachedChunks, 0);
});

test('a cache key includes the selected model and exact prompt rather than only the source event ID', async () => {
  const cache = new Map(), fake = fakeRunner();
  await analyzeActivity({ ...settings, cache, run: fake.run });
  const changedModel = await analyzeActivity({ ...settings, model: 'gpt-6.2-sol', cache, run: fake.run });
  assert.equal(changedModel.coverage.modelCalls, 2);
  const changedText = await analyzeActivity({ ...settings, events: [{ ...events[0], text: `${events[0].text} Новый вопрос.` }, events[1]], cache, run: fake.run });
  assert.equal(changedText.coverage.modelCalls, 1);
  assert.equal(cache.size, 5);
});

test('parts are never cached when tool verification or evidence validation fails', async () => {
  const cache = new Map();
  const tool = JSON.stringify({ type: 'item.started', item: { type: 'mcp_tool_call' } });
  await assert.rejects(analyzeActivity({ ...settings, cache, run: fakeRunner({ stdout: `${tool}\n${stream()}` }).run }), { code: 'ACTIVITY_ANALYSIS_TOOLS' });
  assert.equal(cache.size, 0);
  await assert.rejects(analyzeActivity({ ...settings, cache, run: fakeRunner({ value: () => report('invalid-evidence') }).run }), { code: 'ACTIVITY_ANALYSIS_EVIDENCE' });
  assert.equal(cache.size, 0);
});

test('analysis version 4 reuses a persisted version 2 part key and runs only the final consolidation', async () => {
  const key = '6bfc7696bc9145fd0b1f29c37471a83afaa3135262328f01cf38c764d5333b91';
  const cache = new Map([[key, report()]]);
  const fake = fakeRunner({ inspect: () => { throw new Error('The existing v2 part must be reused without model execution'); } });
  const result = await analyzeActivity({ ...settings, cache, run: fake.run });
  assert.equal(fake.calls.length, 1);
  assert.equal(ANALYSIS_VERSION, 4);
  assert.equal(PART_CACHE_VERSION, 2);
  assert.deepEqual(result.coverage, coverage({ modelCalls: 1, cachedChunks: 1 }));
  assert.deepEqual(result.nextSteps, report().nextSteps);
});

function separateChunks(count = 2) {
  return Array.from({ length: count }, (_, index) => ({ ...events[index % 2], id: `separate-${index}`, text: '界'.repeat(6000) }));
}

test('final consolidation receives chronological original roles and resolves earlier requests without reopening them from an AI recommendation', async () => {
  const requestTitles = ['Добавить вехи, сильные стороны и автосохранение.', 'Исправить импорт backup.', 'Перед очисткой сохранить Git и удалить дубли.'];
  const source = [
    { ...events[0], id: 'early-request', at: '2026-11-29T09:00:00Z', text: requestTitles.join(' ') },
    { ...events[1], id: 'reported-completion', at: '2026-11-29T10:00:00Z', text: 'Агент сообщил: функции добавлены, импорт исправлен; 244 и 272 теста; очищены 4705 файлов, 6.42 GB.' },
    { ...events[1], id: 'ai-recommendation', at: '2026-11-29T11:00:00Z', text: 'Рекомендую исправить импорт backup.' },
    { ...events[0], id: 'new-user-request', at: '2026-11-29T12:00:00Z', text: 'Повтори проверку импорта на новом примере.' },
  ].map(event => ({ ...event, text: `${event.text}\n${'界'.repeat(6000 - event.text.length - 1)}` }));
  const fake = fakeRunner({
    value: data => {
      const id = data.events[0].id;
      const value = { summary: 'Обсуждали изменения v2.', topics: [{ title: 'Изменения v2', summary: 'Функции, импорт и очистка.', evidenceIds: [id] }], outcomes: [], nextSteps: [] };
      if (id === 'early-request') value.nextSteps = requestTitles.map(text => ({ text, evidenceIds: [id] }));
      if (id === 'reported-completion') value.outcomes = ['Агент сообщил о добавлении функций и 244 тестах.', 'Агент сообщил об исправлении импорта и 272 тестах.', 'Агент сообщил о сохранении Git и очистке 4705 файлов.'].map(title => ({ title, actor: 'agent', status: 'reported', evidenceIds: [id] }));
      if (id === 'ai-recommendation') value.nextSteps = [{ text: requestTitles[1], evidenceIds: [id] }];
      if (id === 'new-user-request') value.nextSteps = [{ text: 'Повторить проверку импорта на новом примере.', evidenceIds: [id] }];
      return value;
    },
    inspectConsolidation: (call, data) => {
      assert.equal(data.events, undefined);
      assert.equal(data.parts.length, 4);
      assert.deepEqual(data.timeline.map(event => event.id), source.map(event => event.id));
      assert.deepEqual(data.timeline.map(event => event.kind), ['prompt', 'answer', 'answer', 'prompt']);
      assert.deepEqual(Object.keys(data.timeline[0]).sort(), ['at', 'id', 'kind', 'thread']);
      assert.ok(data.parts[0].nextSteps.some(step => step.text === requestTitles[1]));
      assert.ok(data.parts[1].outcomes.some(item => item.title.includes('исправлении импорта')));
      assert.match(call.input, /рекомендация агента сама по себе не открывает/iu);
      assert.doesNotMatch(call.input, /界/u);
    },
    consolidationValue: data => ({ summary: 'Агент сообщил о завершении изменений; пользователь запросил новую проверку импорта.', topics: [{ title: 'Изменения v2', summary: 'Функции, импорт и очистка отражены в сообщениях агента.', evidenceIds: ['early-request', 'reported-completion'] }], outcomes: data.parts.flatMap(part => part.outcomes), nextSteps: [{ text: 'Повторить проверку импорта на новом примере.', evidenceIds: ['new-user-request'] }] }),
  });
  const result = await analyzeActivity({ ...settings, events: source, run: fake.run });
  assert.equal(result.coverage.modelCalls, 5);
  assert.equal(result.coverage.consolidated, true);
  assert.equal(result.nextSteps.length, 1);
  assert.ok(result.nextSteps.every(step => !requestTitles.includes(step.text)));
  assert.equal(result.outcomes.length, 3);
  assert.ok(result.outcomes.every(item => item.status === 'reported' && item.actor === 'agent'));
});

test('one appended chunk needs only its own model call and one consolidation call while replay uses both caches', async () => {
  const cache = new Map(), fake = fakeRunner();
  const source = separateChunks(2);
  const first = await analyzeActivity({ ...settings, events: source, cache, run: fake.run });
  assert.equal(first.coverage.modelCalls, 3);
  const expanded = await analyzeActivity({ ...settings, events: [...source, { ...source[0], id: 'appended-final-chunk' }], cache, run: fake.run });
  assert.equal(expanded.coverage.cachedChunks, 2);
  assert.equal(expanded.coverage.modelCalls, 2);
  assert.equal(expanded.coverage.cachedConsolidation, false);
  const replay = await analyzeActivity({ ...settings, events: [...source, { ...source[0], id: 'appended-final-chunk' }], cache, run: async () => { throw new Error('No new execution is allowed on a full cache replay'); } });
  assert.equal(replay.coverage.modelCalls, 0);
  assert.equal(replay.coverage.cachedChunks, 3);
  assert.equal(replay.coverage.cachedConsolidation, true);
});

test('invalid consolidation JSON, new references and tool events never enter the final cache', async () => {
  const cases = [
    { consolidationRaw: '{broken', code: 'ACTIVITY_ANALYSIS_JSON' },
    { consolidationValue: () => report('not-an-input-reference'), code: 'ACTIVITY_ANALYSIS_EVIDENCE' },
    { consolidationValue: () => ({ ...report('separate-1'), outcomes: [{ ...report('separate-1').outcomes[0], status: 'observed' }] }), code: 'ACTIVITY_ANALYSIS_UNVERIFIED' },
    { consolidationStdout: JSON.stringify({ type: 'item.started', item: { type: 'mcp_tool_call' } }), code: 'ACTIVITY_ANALYSIS_TOOLS' },
  ];
  for (const entry of cases) {
    const cache = new Map(), fake = fakeRunner(entry);
    await assert.rejects(analyzeActivity({ ...settings, events: separateChunks(), cache, run: fake.run }), { code: entry.code });
    assert.equal(cache.size, 2);
    assert.equal(fake.calls.length, 3);
  }
});

test('consolidation cannot cite a real source event that was absent from its input evidence timeline', async () => {
  const source = [...separateChunks(), { ...events[0], id: 'real-but-unreferenced', text: 'Короткое сообщение.' }];
  const fake = fakeRunner({ value: data => report(data.events[0].id), inspectConsolidation: (_call, data) => assert.ok(data.timeline.every(event => event.id !== 'real-but-unreferenced')), consolidationValue: () => report('real-but-unreferenced') });
  await assert.rejects(analyzeActivity({ ...settings, events: source, run: fake.run }), { code: 'ACTIVITY_ANALYSIS_EVIDENCE' });
});

test('a corrupt consolidation cache entry is recomputed without re-executing the verified parts', async () => {
  const cache = new Map(), fake = fakeRunner();
  await analyzeActivity({ ...settings, events: separateChunks(), cache, run: fake.run });
  const key = [...cache.keys()].at(-1);
  cache.set(key, report('not-in-current-timeline'));
  const result = await analyzeActivity({ ...settings, events: separateChunks(), cache, run: fake.run });
  assert.equal(result.coverage.cachedChunks, 2);
  assert.equal(result.coverage.cachedConsolidation, false);
  assert.equal(result.coverage.modelCalls, 1);
});

test('oversized consolidation context fails explicitly and preserves only verified part cache entries', async () => {
  const cache = new Map(), fake = fakeRunner({
    value: data => ({ summary: 'Большой разбор.', topics: Array.from({ length: 16 }, (_, index) => ({ title: `Тема ${index}`, summary: '界'.repeat(1200), evidenceIds: [data.events[0].id] })), outcomes: [], nextSteps: [] }),
    inspectConsolidation: () => { throw new Error('Oversized final input must not reach the runner'); },
  });
  await assert.rejects(analyzeActivity({ ...settings, events: separateChunks(6), cache, run: fake.run }), error => {
    assert.equal(error.code, 'ACTIVITY_ANALYSIS_CONSOLIDATION_LIMIT');
    assert.equal(error.limitBytes, 128 * 1024);
    assert.ok(error.inputBytes > error.limitBytes);
    return true;
  });
  assert.equal(fake.calls.length, 6);
  assert.equal(cache.size, 6);
});

test('a tiny single-part day still consolidates a cached early request against a later reported completion', async () => {
  const source = [
    { ...events[0], id: 'tiny-request', at: '2026-11-29T09:00:00Z', text: 'Исправь импорт резервной копии.' },
    { ...events[1], id: 'tiny-completion', at: '2026-11-29T10:00:00Z', text: 'Импорт резервной копии исправлен, 272 теста прошли.' },
  ];
  const stalePart = {
    summary: 'Пользователь попросил исправить импорт; агент сообщил об исправлении.',
    topics: [{ title: 'Импорт', summary: 'Резервная копия.', evidenceIds: ['tiny-request', 'tiny-completion'] }],
    outcomes: [{ title: 'Агент сообщил об исправлении импорта.', actor: 'agent', status: 'reported', evidenceIds: ['tiny-completion'] }],
    nextSteps: [{ text: 'Исправить импорт резервной копии.', evidenceIds: ['tiny-request'] }],
  };
  const cache = new Map();
  await analyzeActivity({ ...settings, events: source, cache, run: fakeRunner({ value: () => stalePart, consolidationValue: () => ({ ...stalePart, nextSteps: [] }) }).run });
  cache.delete([...cache.keys()].at(-1));
  assert.equal(cache.size, 1);
  const finalOnly = fakeRunner({
    inspect: () => { throw new Error('The old verified part must remain cached'); },
    inspectConsolidation: (_call, data) => {
      assert.equal(data.parts.length, 1);
      assert.equal(data.parts[0].nextSteps.length, 1);
      assert.deepEqual(data.timeline.map(event => event.id), ['tiny-request', 'tiny-completion']);
      assert.deepEqual(data.timeline.map(event => event.kind), ['prompt', 'answer']);
    },
    consolidationValue: () => ({ ...stalePart, nextSteps: [] }),
  });
  const result = await analyzeActivity({ ...settings, events: source, cache, run: finalOnly.run });
  assert.equal(finalOnly.calls.length, 1);
  assert.equal(result.coverage.cachedChunks, 1);
  assert.equal(result.coverage.modelCalls, 1);
  assert.equal(result.coverage.consolidated, true);
  assert.deepEqual(result.nextSteps, []);
  assert.equal(result.outcomes[0].status, 'reported');
});

test('final project matching receives only referenced sanitized thread titles and project labels', async () => {
  const source = [
    { ...events[0], id: 'project-a-request', threadId: 'project-a-thread', text: 'Исправь импорт backup.' },
    { ...events[1], id: 'project-b-result', threadId: 'project-b-thread', text: 'Импорт backup исправлен в другом проекте.' },
    { ...events[1], id: 'unreferenced-event', threadId: 'unreferenced-thread', text: 'Стороннее сообщение.' },
  ];
  const threadData = [
    { id: 'project-a-thread', title: 'Импорт a@example.test', projectLabel: 'Проект A C:\\Users\\Synthetic\\private' },
    { id: 'project-b-thread', title: 'Другой импорт', projectLabel: 'Проект B https://internal.invalid/ticket' },
    { id: 'unreferenced-thread', title: 'only-unused-title', projectLabel: 'only-unused-label' },
  ];
  const notes = {
    summary: 'Открытая просьба проекта A и сообщение о результате проекта B.',
    topics: [{ title: 'Импорт', summary: 'Два разных проекта.', evidenceIds: ['project-a-request', 'project-b-result'] }],
    outcomes: [{ title: 'Агент сообщил об исправлении импорта в проекте B.', actor: 'agent', status: 'reported', evidenceIds: ['project-b-result'] }],
    nextSteps: [{ text: 'Исправить импорт backup в проекте A.', evidenceIds: ['project-a-request'] }],
  };
  const fake = fakeRunner({
    value: () => notes,
    inspectConsolidation: (call, data) => {
      assert.deepEqual(data.threads.map(thread => thread.id).sort(), ['project-a-thread', 'project-b-thread']);
      assert.deepEqual(Object.keys(data.threads[0]).sort(), ['id', 'projectLabel', 'title']);
      assert.ok(data.threads.some(thread => thread.projectLabel.startsWith('Проект A')));
      assert.ok(data.threads.some(thread => thread.projectLabel.startsWith('Проект B')));
      assert.doesNotMatch(call.input, /a@example\.test|Synthetic|internal\.invalid|only-unused/u);
      assert.match(call.input, /результат другого проекта не закрывает/u);
    },
    consolidationValue: () => notes,
  });
  const result = await analyzeActivity({ ...settings, events: source, threads: threadData, run: fake.run });
  assert.equal(result.coverage.modelCalls, 2);
  assert.deepEqual(result.nextSteps, notes.nextSteps);
});
