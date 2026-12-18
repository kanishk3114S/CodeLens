import type { Server } from 'node:http';

/**
 * Connection timeouts for the HTTP server.
 *
 * Behind a reverse proxy (TRUST_PROXY > 0, as on Render) the proxy keeps idle connections to this
 * server open and reuses them. If Node closes an idle connection first, a request the proxy sends on
 * it in that moment is lost, and the proxy answers the visitor with a 502 Bad Gateway that never
 * reaches this server's logs. So behind a proxy Node must keep idle connections longer than the
 * proxy does (its idle timeout is typically 60 s; 125 s leaves room), and the header timeout must be
 * longer still, or Node would drop a reused connection while waiting for its next request.
 *
 * Without a proxy, visitors connect directly, so the timeouts stay short: a slow or stalled client
 * cannot hold a connection open.
 */
export function serverTimeouts(behindProxy: boolean) {
  return behindProxy
    ? { keepAliveTimeout: 125_000, headersTimeout: 130_000, requestTimeout: 300_000 }
    : { keepAliveTimeout: 5_000, headersTimeout: 15_000, requestTimeout: 30_000 };
}

export function applyServerTimeouts(server: Server, behindProxy: boolean) {
  const t = serverTimeouts(behindProxy);
  server.keepAliveTimeout = t.keepAliveTimeout;
  server.headersTimeout = t.headersTimeout;
  // receiving a whole request; behind a proxy it must stay above the header timeout (Node's default,
  // 5 minutes). Request bodies are capped at 320 KB by the JSON parser either way.
  server.requestTimeout = t.requestTimeout;
  server.maxHeadersCount = 100;
}
