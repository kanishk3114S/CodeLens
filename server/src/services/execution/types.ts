import type { LanguageId } from './languages.js';

export type ExecutionStatus =
  | 'success'
  | 'compilation_error'
  | 'runtime_error'
  | 'time_limit_exceeded'
  | 'memory_limit_exceeded'
  | 'internal_error';

export interface ExecutionResult {
  status: ExecutionStatus;
  statusDescription: string;
  stdout: string;
  stderr: string;
  compileOutput: string;
  /** CPU time the provider reports for this run, in milliseconds; null when it reports none. */
  timeMs: number | null;
  /** Peak memory the provider reports, in kilobytes; null when it reports none. */
  memoryKb: number | null;
  truncated: boolean;
  provider: string;
  runtime: string;
  limits: { cpuTimeSeconds: number; memoryKb: number };
  ranAt: string;
}

export interface ProviderLanguage {
  id: LanguageId;
  label: string;
  runtime: string;
  enabled: boolean;
}

export interface ExecutionProvider {
  readonly name: string;
  /** The allowlisted languages, each marked enabled only when the provider actually offers its runtime. */
  languages(): Promise<ProviderLanguage[]>;
  run(input: { language: LanguageId; code: string; stdin: string }): Promise<ExecutionResult>;
}
