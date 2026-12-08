// Structured logs: only allowlisted fields are written, so code, tokens and passwords cannot leak.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatLog } from '../src/utils/logger.js';

test('a log line is one JSON object with time, level, message and the allowed fields', () => {
  const line = JSON.parse(formatLog('info', 'analysis stage', { requestId: 'r1', analysisId: 'a1', userId: 'u1', stage: 'ai', status: 'completed', durationMs: 12, category: 'ai_unavailable' }));
  assert.equal(line.level, 'info');
  assert.equal(line.msg, 'analysis stage');
  assert.ok(!Number.isNaN(Date.parse(line.time)));
  assert.deepEqual(
    { requestId: line.requestId, analysisId: line.analysisId, userId: line.userId, stage: line.stage, status: line.status, durationMs: line.durationMs, category: line.category },
    { requestId: 'r1', analysisId: 'a1', userId: 'u1', stage: 'ai', status: 'completed', durationMs: 12, category: 'ai_unavailable' },
  );
});

test('fields outside the allowlist (code, tokens, passwords, bodies) are never written', () => {
  const sneaky = { code: 'int main(){}', token: 'eyJhbGciOi', password: 'hunter2', authorization: 'Bearer x', body: { a: 1 }, stdin: '42', cookie: 'rt=1' };
  const line = formatLog('error', 'x', sneaky as never);
  for (const v of ['int main', 'eyJhbGciOi', 'hunter2', 'Bearer x', '"a":1', 'rt=1']) assert.ok(!line.includes(v), v);
  assert.deepEqual(Object.keys(JSON.parse(line)).sort(), ['level', 'msg', 'time']);
});

test('errors are written as a capped stack, not as an object dump', () => {
  const err = new Error('boom');
  const line = JSON.parse(formatLog('error', 'crash', { error: err }));
  assert.match(line.error, /^Error: boom/);
  assert.ok(line.error.length <= 2000);
  assert.ok(line.error.split('\n').length <= 8);
});
