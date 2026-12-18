import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { applyServerTimeouts, serverTimeouts } from '../src/http.js';

test('behind a proxy, Node keeps idle connections longer than the proxy, or it answers 502', () => {
  const t = serverTimeouts(true);
  // longer than common proxy idle timeouts (60 s), and the header wait longer than keep-alive
  assert.ok(t.keepAliveTimeout > 60_000);
  assert.ok(t.headersTimeout > t.keepAliveTimeout);
  assert.ok(t.requestTimeout > t.headersTimeout);
});

test('without a proxy, slow clients cannot hold connections open', () => {
  const t = serverTimeouts(false);
  assert.ok(t.keepAliveTimeout <= 5_000);
  assert.ok(t.headersTimeout <= 15_000);
  assert.ok(t.requestTimeout <= 30_000);
});

test('the timeouts are applied to the server', () => {
  const server = createServer();
  applyServerTimeouts(server, true);
  assert.equal(server.keepAliveTimeout, 125_000);
  assert.equal(server.headersTimeout, 130_000);
  applyServerTimeouts(server, false);
  assert.equal(server.keepAliveTimeout, 5_000);
  assert.equal(server.maxHeadersCount, 100);
});
