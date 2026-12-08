/**
 * Structured logs: one JSON object per line, on stdout (info) or stderr (warn, error).
 *
 * Only an allowlist of fields is ever written: identifiers (request, analysis, user), the stage,
 * durations, status codes and stable failure categories. Source code, stdin, program output, request
 * bodies, tokens, cookies, passwords and keys have no field here, so they cannot end up in a log by
 * accident. Free-text messages are the caller's own constants; error stacks are written for
 * unexpected errors only and are length-capped.
 *
 * LOG_LEVEL (debug, info, warn, error, silent) sets the threshold; tests default to silent.
 */
export type Level = 'debug' | 'info' | 'warn' | 'error';

export interface LogFields {
  requestId?: string;
  analysisId?: string;
  userId?: string;
  stage?: string;
  method?: string;
  route?: string;
  status?: number | string;
  durationMs?: number;
  category?: string;
  provider?: string;
  language?: string;
  reused?: boolean;
  count?: number;
  /** For unexpected errors only: the error's name and first lines of its stack. */
  error?: unknown;
}

const RANK: Record<Level | 'silent', number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };
const ALLOWED = new Set<keyof LogFields>(['requestId', 'analysisId', 'userId', 'stage', 'method', 'route', 'status', 'durationMs', 'category', 'provider', 'language', 'reused', 'count', 'error']);

function threshold(): number {
  const raw = (process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info')).toLowerCase();
  return RANK[raw as Level] ?? RANK.info;
}

/** The error's name, message and the top of its stack, never more than 2 KB. */
function describeError(err: unknown): string {
  if (err instanceof Error) return (err.stack ?? `${err.name}: ${err.message}`).split('\n').slice(0, 8).join('\n').slice(0, 2000);
  return String(err).slice(0, 500);
}

/** Exposed for tests: the exact line that would be written. */
export function formatLog(level: Level, msg: string, fields: LogFields = {}): string {
  const out: Record<string, unknown> = { time: new Date().toISOString(), level, msg };
  for (const [k, v] of Object.entries(fields)) {
    if (!ALLOWED.has(k as keyof LogFields) || v === undefined) continue;
    out[k] = k === 'error' ? describeError(v) : v;
  }
  return JSON.stringify(out);
}

function write(level: Level, msg: string, fields?: LogFields) {
  if (RANK[level] < threshold()) return;
  const line = formatLog(level, msg, fields);
  if (level === 'warn' || level === 'error') process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

export const log = {
  debug: (msg: string, fields?: LogFields) => write('debug', msg, fields),
  info: (msg: string, fields?: LogFields) => write('info', msg, fields),
  warn: (msg: string, fields?: LogFields) => write('warn', msg, fields),
  error: (msg: string, fields?: LogFields) => write('error', msg, fields),
};
