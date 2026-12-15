// The xAI (Grok) backend of the AI layer against a stand-in fetch: the request it sends, how replies
// are read and validated, and how provider failures are reported. No real provider is called.
import './helpers/env.js';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { reviewCode } from '../src/services/ai/index.js';
import { GROQ_BASE_URL, setXaiFetchForTests, XAI_BASE_URL } from '../src/services/ai/structured.js';
import { analyzeComplexity } from '../src/services/complexity/analyzer.js';
import { AppError } from '../src/utils/errors.js';
import { reviewOutput } from './helpers/fakes.js';

afterEach(() => setXaiFetchForTests(null));

const CODE = `def total(xs):
    s = 0
    for x in xs:
        s += x
    return s

print(total([1, 2, 3]))`;
const ctx = () => ({ complexity: analyzeComplexity('python', CODE), execution: null });

interface Sent { url: string; headers: Record<string, string>; body: Record<string, unknown> }
type Answer = Response | (() => never);

/** A stand-in fetch: each call answers with the next response (or throws, like a network failure). */
function fakeFetch(answers: Answer[], provider: 'xai' | 'groq' = 'xai') {
  const sent: Sent[] = [];
  let i = 0;
  const fetch = async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(String(init.body)) });
    const a = answers[Math.min(i++, answers.length - 1)];
    if (typeof a === 'function') a();
    return (a as Response).clone();
  };
  setXaiFetchForTests(fetch, provider);
  return sent;
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const reply = (value: unknown, extra: Record<string, unknown> = {}) =>
  json(200, {
    model: 'grok-4.7',
    status: 'completed',
    output: [
      { type: 'reasoning', content: [] },
      { type: 'message', content: [{ type: 'output_text', text: typeof value === 'string' ? value : JSON.stringify(value) }] },
    ],
    ...extra,
  });

const rejectsWith = async (p: Promise<unknown>, code: string) => {
  await assert.rejects(p, (e: unknown) => e instanceof AppError && e.code === code);
};

test('xai: the request is a Responses API call with the schema as a strict JSON-schema format', async () => {
  const sent = fakeFetch([reply(reviewOutput())]);
  const r = await reviewCode('python', CODE, ctx());
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, `${XAI_BASE_URL}/responses`);
  assert.equal(sent[0].headers.authorization, 'Bearer test-key');
  const body = sent[0].body as { model: string; input: Array<{ role: string; content: string }>; store: boolean; text: { format: Record<string, unknown> } };
  assert.equal(body.store, false);
  assert.deepEqual(body.input.map((m) => m.role), ['system', 'user']);
  assert.match(body.input[1].content, /s \+= x/);
  assert.equal(body.text.format.type, 'json_schema');
  assert.equal(body.text.format.strict, true);
  const schema = body.text.format.schema as { type: string; properties: Record<string, unknown>; $schema?: string };
  assert.equal(schema.type, 'object');
  assert.ok(schema.properties.summary && schema.properties.optimizations);
  assert.equal(schema.$schema, undefined);
  // the reply is recorded with its real provider and model
  assert.equal(r.provider, 'xai');
  assert.equal(r.model, 'grok-4.7');
  assert.equal(r.summary, 'Sums the input.');
});

test('xai: output that fails the schema is retried once, then discarded', async () => {
  const sent = fakeFetch([reply({ summary: 42 }), reply('not json at all')]);
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_invalid_output');
  assert.equal(sent.length, 2);
});

test('xai: a bad reply followed by a good one succeeds', async () => {
  const sent = fakeFetch([reply('{"summary": "cut'), reply(reviewOutput())]);
  const r = await reviewCode('python', CODE, ctx());
  assert.equal(sent.length, 2);
  assert.equal(r.summary, 'Sums the input.');
});

test('xai: refusals and truncated replies are reported, never parsed', async () => {
  fakeFetch([json(200, { model: 'grok-4.7', status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] })]);
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_declined');
  fakeFetch([json(200, { model: 'grok-4.7', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] })]);
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_incomplete');
});

test('xai: an account out of credits is named as such, and the provider text is not passed on', async () => {
  fakeFetch([json(403, { code: 'permission-denied', error: 'Your team abc has either used all available credits or reached its monthly spending limit.' })]);
  await assert.rejects(reviewCode('python', CODE, ctx()), (e: unknown) => {
    assert.ok(e instanceof AppError);
    assert.equal(e.code, 'ai_quota');
    assert.doesNotMatch(e.message, /team abc/);
    return true;
  });
});

test('xai: a rejected key, rate limits and outages map to the usual errors', async () => {
  fakeFetch([json(401, { error: 'Incorrect API key provided' })]);
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_auth_failed');
  const limited = fakeFetch([json(429, { error: 'slow down' })]);
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_rate_limited');
  assert.equal(limited.length, 3, 'rate limits are retried before giving up');
  fakeFetch([json(500, { error: 'boom' })]);
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_unavailable');
  fakeFetch([() => { throw new TypeError('fetch failed'); }]);
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_unavailable');
});

test('xai: a transient server error is retried and the call succeeds', async () => {
  const sent = fakeFetch([json(503, { error: 'busy' }), reply(reviewOutput())]);
  const r = await reviewCode('python', CODE, ctx());
  assert.equal(sent.length, 2);
  assert.equal(r.provider, 'xai');
});

/* ---------------------------------------------------------------- Groq (chat completions) */

const chat = (content: string, finish = 'stop', extra: Record<string, unknown> = {}) =>
  json(200, { model: 'openai/gpt-oss-120b', choices: [{ finish_reason: finish, message: { role: 'assistant', content, ...extra } }] });

test('groq: the request is a chat completion with a strict JSON-schema response format', async () => {
  const sent = fakeFetch([chat(JSON.stringify(reviewOutput()))], 'groq');
  const r = await reviewCode('python', CODE, ctx());
  assert.equal(sent[0].url, `${GROQ_BASE_URL}/chat/completions`);
  assert.equal(sent[0].headers.authorization, 'Bearer test-key');
  const body = sent[0].body as { messages: Array<{ role: string }>; response_format: { type: string; json_schema: { strict: boolean; schema: { type: string } } }; reasoning_effort: string; max_completion_tokens: number };
  assert.deepEqual(body.messages.map((m) => m.role), ['system', 'user']);
  assert.equal(body.response_format.type, 'json_schema');
  assert.equal(body.response_format.json_schema.strict, true);
  assert.equal(body.response_format.json_schema.schema.type, 'object');
  assert.equal(body.reasoning_effort, 'medium');
  assert.ok(body.max_completion_tokens > 16000, 'room for reasoning on top of the visible budget');
  assert.equal(r.provider, 'groq');
  assert.equal(r.model, 'openai/gpt-oss-120b');
});

test('groq: length cut-offs, refusals and schema failures are reported, never parsed', async () => {
  fakeFetch([chat('{"summary":', 'length')], 'groq');
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_incomplete');
  fakeFetch([chat('', 'stop', { refusal: 'I cannot help with that' })], 'groq');
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_declined');
  const sent = fakeFetch([json(400, { error: { code: 'json_validate_failed', message: 'Failed to generate JSON' } })], 'groq');
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_invalid_output');
  assert.equal(sent.length, 2, 'a schema failure is retried once like any invalid output');
});

test('groq: a rejected key and an exhausted quota map to the usual errors', async () => {
  fakeFetch([json(401, { error: { message: 'Invalid API Key', code: 'invalid_api_key' } })], 'groq');
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_auth_failed');
  fakeFetch([json(429, { error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } })], 'groq');
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_quota');
});

test('groq: a per-minute rate limit is not mistaken for an empty account, and Retry-After is honoured', async () => {
  const limited = () =>
    new Response(JSON.stringify({ error: { message: 'Rate limit reached for model on tokens per minute (TPM). Need more tokens? Upgrade at https://console.groq.com/settings/billing', code: 'rate_limit_exceeded' } }), {
      status: 429,
      headers: { 'content-type': 'application/json', 'retry-after': '0' },
    });
  const sent = fakeFetch([limited(), chat(JSON.stringify(reviewOutput()))], 'groq');
  const r = await reviewCode('python', CODE, ctx());
  assert.equal(sent.length, 2, 'retried after the wait the provider asked for');
  assert.equal(r.provider, 'groq');
  fakeFetch([limited()], 'groq');
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_rate_limited');
});

test('groq: a Retry-After longer than the server waits ends the request at once', async () => {
  const sent = fakeFetch([new Response('{"error":{"code":"rate_limit_exceeded","message":"requests per day"}}', { status: 429, headers: { 'retry-after': '3600' } })], 'groq');
  await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_rate_limited');
  assert.equal(sent.length, 1);
});

test('an exhausted quota on 429 fails at once with ai_quota, without retrying (groq and xai)', async () => {
  for (const [provider, message] of [
    ['groq', { error: { message: 'You exceeded your current quota', code: 'insufficient_quota' } }],
    ['xai', { code: 'Some resource has been exhausted', error: 'Your team has either used all available credits or reached its monthly spending limit.' }],
  ] as const) {
    const started = Date.now();
    const sent = fakeFetch([json(429, message), chat(JSON.stringify(reviewOutput()))], provider);
    await rejectsWith(reviewCode('python', CODE, ctx()), 'ai_quota');
    assert.equal(sent.length, 1, `${provider}: one request, no retries`);
    assert.ok(Date.now() - started < 1000, `${provider}: no backoff wait`);
  }
});
