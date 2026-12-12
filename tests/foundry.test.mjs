import assert from 'node:assert/strict';
import test from 'node:test';
import { endpointFor, optimize, SetupError } from '../extension/foundry.mjs';

const origin = 'https://example.services.ai.azure.com';
const config = { endpoint: origin, deployment: 'my-model', auth: 'key', secret: 'example-only' };
const draft = 'Fasse das Meeting mit @Anna zu #Plan zusammen.';
const result =
  'Fasse die Entscheidungen aus dem Meeting mit @Anna zu #Plan in drei Punkten zusammen.';

test('normalizes resource, project, v1, Claude and legacy deployment URIs', () => {
  for (const suffix of [
    '',
    '/',
    '/openai/v1/',
    '/openai/v1/chat/completions',
    '/models/chat/completions?api-version=2024-05-01-preview',
    '/openai/deployments/my-model/chat/completions?api-version=2024-10-21',
  ]) {
    assert.equal(
      endpointFor(origin + suffix, config.deployment),
      origin + '/openai/v1/chat/completions'
    );
  }
  assert.equal(
    endpointFor(origin + '/api/projects/Team', 'model'),
    origin + '/api/projects/Team/openai/v1/chat/completions'
  );
  assert.equal(endpointFor(origin, 'claude-3'), origin + '/anthropic/v1/messages');
  assert.equal(endpointFor(origin + '/anthropic', 'renamed'), origin + '/anthropic/v1/messages');
  assert.equal(
    endpointFor('https://demo.openai.azure.com/', 'model'),
    'https://demo.openai.azure.com/openai/v1/chat/completions'
  );
});

test('rejects other destinations and conflicting settings before fetch', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', () => assert.fail());
  for (const endpoint of [
    'foo',
    'https://example.com',
    origin + '.example.com',
    'https://user:pass@example.services.ai.azure.com',
    origin + ':8080',
    origin.replace('https:', 'http:'),
    origin + '/other',
    origin + '?key=foo',
    origin + '/openai/deployments/different/chat/completions',
  ]) {
    await assert.rejects(optimize({ ...config, endpoint }, draft), SetupError);
  }
  for (const prompt of ['', ' ', null, 'x'.repeat(32001)]) {
    await assert.rejects(optimize(config, prompt), SetupError);
  }
  await assert.rejects(optimize({ ...config, secret: 'a\nb' }, draft), SetupError);
  assert.equal(request.mock.callCount(), 0);
});

test('only sends the rewrite rules and current draft, never follows redirects', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      choices: [{ finish_reason: 'stop', message: { content: '"' + result + '"' } }],
    })
  );
  assert.equal(await optimize(config, draft), result);
  const [url, options] = request.mock.calls[0].arguments;
  assert.equal(url, origin + '/openai/v1/chat/completions');
  assert.equal(options.headers['api-key'], config.secret);
  assert.equal(options.credentials, 'omit');
  assert.equal(options.redirect, 'error');
  assert.equal(options.cache, 'no-store');
  const body = JSON.parse(options.body);
  assert.equal(body.model, config.deployment);
  assert.equal(body.messages.length, 2);
  assert.equal(body.messages[0].role, 'system');
  assert.match(body.messages[0].content, /Never answer/);
  assert.match(body.messages[0].content, /Keep @mentions/);
  assert.deepEqual(body.messages[1], { role: 'user', content: draft });
});

test('supports Entra tokens and ignores reasoning in a Responses answer', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      status: 'completed',
      output: [
        { type: 'reasoning' },
        { type: 'message', content: [{ type: 'output_text', text: result }] },
      ],
    })
  );
  assert.equal(
    await optimize(
      {
        ...config,
        endpoint: origin + '/openai/v1/responses',
        auth: 'token',
        secret: 'Bearer example',
      },
      draft
    ),
    result
  );
  const [, options] = request.mock.calls[0].arguments;
  assert.equal(options.headers.Authorization, 'Bearer example');
  assert.equal(options.headers['api-key'], undefined);
  assert.equal(JSON.parse(options.body).store, false);
});

test('uses the Messages API for a custom Claude deployment', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: 'hidden' },
        { type: 'text', text: result },
      ],
    })
  );
  assert.equal(
    await optimize({ ...config, endpoint: origin + '/anthropic/v1/messages' }, draft),
    result
  );
  const [, options] = request.mock.calls[0].arguments;
  assert.equal(options.headers['x-api-key'], config.secret);
  assert.equal(options.headers['anthropic-version'], '2023-06-01');
  assert.equal(JSON.parse(options.body).messages[0].content, draft);
});

test('rejects truncation, refusal, empty, malformed and raw provider errors', async (t) => {
  let response;
  t.mock.method(globalThis, 'fetch', async () => response);
  for (const item of [
    Response.json({ choices: [{ finish_reason: 'length', message: { content: 'partial' } }] }),
    Response.json({
      choices: [{ finish_reason: 'stop', message: { refusal: 'no', content: 'sorry' } }],
    }),
    Response.json({ choices: [{ finish_reason: 'stop', message: { content: '   ' } }] }),
    Response.json({}),
    new Response('invalid json'),
    new Response(draft, { status: 401 }),
    new Response(config.secret, { status: 429 }),
  ]) {
    response = item;
    await assert.rejects(
      optimize(config, draft),
      (error) =>
        error instanceof SetupError &&
        !error.message.includes(config.secret) &&
        !error.message.includes(draft)
    );
  }
});
