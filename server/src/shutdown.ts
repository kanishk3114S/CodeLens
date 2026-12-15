import type { Server } from 'node:http';
import { log } from './utils/logger.js';

export interface ShutdownDeps {
  server: Pick<Server, 'close' | 'closeIdleConnections' | 'closeAllConnections'>;
  /** Stops new analyses and waits for running ones; resolves to how many were still running at the deadline. */
  drain: (timeoutMs: number) => Promise<number>;
  disconnect: () => Promise<void>;
  /** The most the whole shutdown waits for work in flight before closing anyway. */
  timeoutMs?: number;
}

/**
 * Graceful shutdown for SIGINT / SIGTERM (a rolling restart): stop accepting connections, let
 * in-flight requests and in-memory analysis jobs finish (bounded by timeoutMs, 10 s by default) so an
 * analysis is not dropped halfway or before it saves, then close MongoDB. Resolves when it is safe to exit.
 */
export async function gracefulShutdown({ server, drain, disconnect, timeoutMs = 10_000 }: ShutdownDeps): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  const closed = new Promise<void>((resolve) => server.close(() => resolve()));
  server.closeIdleConnections();
  const left = await drain(timeoutMs);
  if (left > 0) log.warn('shutdown: analyses still running at the deadline', { category: 'shutdown', count: left });
  // requests still open (a long benchmark, a slow client) get what is left of the deadline
  const timedOut = await Promise.race([closed.then(() => false), new Promise<boolean>((r) => setTimeout(() => r(true), Math.max(0, deadline - Date.now())).unref())]);
  if (timedOut) server.closeAllConnections();
  await disconnect();
}
