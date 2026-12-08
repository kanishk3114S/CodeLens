import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';
import { log } from '../utils/logger.js';

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
  }
}

/** A caller-supplied id is kept only when it is a plain token, so it cannot inject into log lines. */
const SAFE_ID = /^[A-Za-z0-9_-]{8,64}$/;

/**
 * Gives every request an id (echoed as X-Request-Id, and included in error responses' logs) and
 * writes one access-log line when the response finishes. The line carries the route pattern, never
 * the query string or body.
 */
export const requestContext: RequestHandler = (req, res, next) => {
  const incoming = req.get('x-request-id');
  const id = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  req.requestId = id;
  res.setHeader('X-Request-Id', id);
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number((process.hrtime.bigint() - started) / 1_000_000n);
    const route = req.route?.path ? `${req.baseUrl}${String(req.route.path)}` : req.path.replace(/[0-9a-f]{24}|[0-9a-f-]{36}/gi, ':id');
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
    log[level]('request', { requestId: id, method: req.method, route, status: res.statusCode, durationMs, userId: req.userId });
  });
  next();
};
