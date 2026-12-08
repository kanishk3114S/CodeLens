import { AppError } from '../../utils/errors.js';
import type { LanguageId } from './languages.js';
import type { ExecutionProvider, ExecutionResult, ExecutionStatus } from './types.js';

/** One provider run, with output clipped so a response that carries many runs stays bounded. */
export interface RunSummary {
  status: ExecutionStatus;
  statusDescription: string;
  stdout: string;
  stderr: string;
  compileOutput: string;
  timeMs: number | null;
  memoryKb: number | null;
  /** The provider cut the output, or it was clipped here: comparisons on it are inconclusive. */
  truncated: boolean;
  provider: string;
  runtime: string;
}

const clipTo = (s: string, n: number) => (s.length > n ? { text: s.slice(0, n), cut: true } : { text: s, cut: false });

export function summarize(r: ExecutionResult, limits = { stdout: 8192, stderr: 4096 }): RunSummary {
  const out = clipTo(r.stdout, limits.stdout);
  const err = clipTo(r.stderr, limits.stderr);
  const comp = clipTo(r.compileOutput, limits.stderr);
  return {
    status: r.status,
    statusDescription: r.statusDescription,
    stdout: out.text,
    stderr: err.text,
    compileOutput: comp.text,
    timeMs: r.timeMs,
    memoryKb: r.memoryKb,
    truncated: r.truncated || out.cut,
    provider: r.provider,
    runtime: r.runtime,
  };
}

/** A run that could not happen because the execution service failed: not the code's fault. */
export interface ProviderFailure {
  code: string;
  message: string;
}

/** Runs once; a provider failure (unavailable, busy, unconfigured) is returned, not thrown. */
export async function runSafely(
  provider: ExecutionProvider,
  input: { language: LanguageId; code: string; stdin: string },
): Promise<{ result: ExecutionResult } | { failure: ProviderFailure }> {
  try {
    return { result: await provider.run(input) };
  } catch (err) {
    if (err instanceof AppError) return { failure: { code: err.code, message: err.message } };
    return { failure: { code: 'execution_failed', message: 'The execution service failed on this run.' } };
  }
}

export const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
