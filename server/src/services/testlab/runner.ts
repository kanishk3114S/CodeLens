import { mapLimit } from '../../utils/mapLimit.js';
import type { LanguageId } from '../execution/languages.js';
import { runSafely, summarize, type ProviderFailure, type RunSummary } from '../execution/summary.js';
import type { ExecutionProvider } from '../execution/types.js';
import { validateInput, type InputCheck, type InputContract } from './contract.js';

/**
 * Runs test cases through the isolated execution provider (never in this process), a few at a time.
 * Running a case is not verifying it: without an oracle (the user's expected output, or a reference
 * implementation the user trusts) a case that ran cleanly is reported as "correctness not verified",
 * never as passed.
 */

export const MAX_RUN_CASES = 12;
export const RUN_CONCURRENCY = 2;

export type ComparisonMode = 'lines' | 'tokens' | 'exact';

export const COMPARISON_POLICY: Record<ComparisonMode, string> = {
  lines: 'Line endings are normalised and trailing spaces on each line and trailing blank lines are ignored; everything else must match exactly.',
  tokens: 'Outputs are compared as whitespace-separated tokens: any run of spaces, tabs or newlines counts as one separator.',
  exact: 'Outputs must be identical, apart from Windows line endings, which are normalised.',
};

export function normalizeOutput(text: string, mode: ComparisonMode): string {
  const t = text.replace(/\r\n?/g, '\n');
  if (mode === 'exact') return t;
  if (mode === 'tokens') return t.split(/\s+/).filter(Boolean).join(' ');
  return t
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n+$/, '');
}

export interface CaseToRun {
  id: string;
  input: string;
  /** The user's own expected output, when they supplied one. */
  expectedOutput: string | null;
}

export type Outcome = 'executed' | 'crashed' | 'timed_out' | 'memory_exceeded' | 'compile_error' | 'internal_error' | 'provider_error' | 'skipped';
export type Correctness =
  | 'not_verified'
  | 'matches_expected'
  | 'differs_from_expected'
  | 'matches_reference'
  | 'differs_from_reference'
  | 'inconclusive'
  | 'not_compared';

export interface CaseResult {
  id: string;
  validation: InputCheck;
  outcome: Outcome;
  candidate: RunSummary | null;
  candidateFailure: ProviderFailure | null;
  reference: RunSummary | null;
  referenceFailure: ProviderFailure | null;
  oracle: 'none' | 'expected' | 'reference';
  correctness: Correctness;
  note: string;
}

const OUTCOME: Record<RunSummary['status'], Outcome> = {
  success: 'executed',
  runtime_error: 'crashed',
  time_limit_exceeded: 'timed_out',
  memory_limit_exceeded: 'memory_exceeded',
  compilation_error: 'compile_error',
  internal_error: 'internal_error',
};

/** Decides what can honestly be said about one case's correctness. Pure, so every branch is testable. */
export function judge(
  candidate: RunSummary | null,
  oracle: CaseResult['oracle'],
  expected: string | null,
  reference: RunSummary | null,
  mode: ComparisonMode,
): { correctness: Correctness; note: string } {
  if (!candidate) return { correctness: 'not_compared', note: 'The program was not run on this input.' };
  if (oracle === 'none') {
    return {
      correctness: 'not_verified',
      note: candidate.status === 'success'
        ? 'The program ran and produced output, but there is no expected output or reference to check it against.'
        : 'The program did not finish normally. There is no expected output or reference to compare against.',
    };
  }
  if (candidate.status !== 'success') return { correctness: 'not_compared', note: 'The program did not finish normally, so its output was not compared.' };
  if (candidate.truncated) return { correctness: 'inconclusive', note: 'The output was cut at the size limit, so it cannot be compared reliably.' };
  if (oracle === 'expected') {
    const same = normalizeOutput(candidate.stdout, mode) === normalizeOutput(expected ?? '', mode);
    return same
      ? { correctness: 'matches_expected', note: 'The output matches the expected output you supplied.' }
      : { correctness: 'differs_from_expected', note: 'The output differs from the expected output you supplied.' };
  }
  if (!reference) return { correctness: 'inconclusive', note: 'The reference implementation was not run on this input.' };
  if (reference.status !== 'success') {
    return { correctness: 'inconclusive', note: 'The reference implementation did not finish normally on this input, so there is nothing trustworthy to compare against.' };
  }
  if (reference.truncated) return { correctness: 'inconclusive', note: 'The reference output was cut at the size limit, so it cannot be compared reliably.' };
  const same = normalizeOutput(candidate.stdout, mode) === normalizeOutput(reference.stdout, mode);
  return same
    ? { correctness: 'matches_reference', note: 'The output matches the reference implementation. This is only as reliable as the reference itself.' }
    : { correctness: 'differs_from_reference', note: 'The output differs from the reference implementation on this input.' };
}

export interface RunRequest {
  language: LanguageId;
  code: string;
  cases: CaseToRun[];
  reference: { language: LanguageId; code: string } | null;
  comparison: ComparisonMode;
  contract: InputContract | null;
}

export interface RunSummaryCounts {
  total: number;
  executed: number;
  finishedNormally: number;
  crashed: number;
  timedOut: number;
  memoryExceeded: number;
  compileErrors: number;
  providerErrors: number;
  skipped: number;
  /** Cases with an oracle (the user's expected output or a reference) whose comparison produced an answer. */
  verified: number;
  matched: number;
  mismatched: number;
  inconclusive: number;
  /** Cases that ran with no oracle at all: correctness not verified. */
  unverified: number;
}

export interface TestRun {
  mode: 'code_only' | 'expected_output' | 'reference' | 'mixed';
  comparison: { mode: ComparisonMode; policy: string };
  results: CaseResult[];
  summary: RunSummaryCounts;
  ranAt: string;
}

export async function runCases(req: RunRequest, provider: ExecutionProvider, concurrency = RUN_CONCURRENCY): Promise<TestRun> {
  const n = req.cases.length;
  const results = new Array<CaseResult>(n);
  let candidateCompileError = false;
  let referenceCompileError = false;

  const runOne = async (c: CaseToRun, i: number): Promise<CaseResult> => {
    const validation = validateInput(req.contract, c.input);
    const oracle: CaseResult['oracle'] = c.expectedOutput !== null ? 'expected' : req.reference ? 'reference' : 'none';
    let candidate: RunSummary | null = null;
    let candidateFailure: ProviderFailure | null = null;
    let reference: RunSummary | null = null;
    let referenceFailure: ProviderFailure | null = null;

    if (candidateCompileError && i > 0) {
      return { id: c.id, validation, outcome: 'skipped', candidate: null, candidateFailure: null, reference: null, referenceFailure: null, oracle, correctness: 'not_compared', note: 'Not run: the program does not compile (see the first case).' };
    }
    const ran = await runSafely(provider, { language: req.language, code: req.code, stdin: c.input });
    if ('result' in ran) candidate = summarize(ran.result);
    else candidateFailure = ran.failure;

    if (oracle === 'reference' && req.reference && candidate?.status === 'success' && !referenceCompileError) {
      const refRan = await runSafely(provider, { language: req.reference.language, code: req.reference.code, stdin: c.input });
      if ('result' in refRan) reference = summarize(refRan.result);
      else referenceFailure = refRan.failure;
    }

    const outcome: Outcome = candidate ? OUTCOME[candidate.status] : 'provider_error';
    let { correctness, note } = judge(candidate, oracle, c.expectedOutput, reference, req.comparison);
    if (candidateFailure) note = `The execution service failed on this case: ${candidateFailure.message}`;
    else if (oracle === 'reference' && referenceCompileError && candidate?.status === 'success') note = 'The reference implementation does not compile, so nothing could be compared.';
    else if (referenceFailure) note = `The reference could not be run: ${referenceFailure.message}`;
    return { id: c.id, validation, outcome, candidate, candidateFailure, reference, referenceFailure, oracle, correctness, note };
  };

  if (n > 0) {
    // the first case alone: a program (or reference) that does not compile is not run again for every case
    results[0] = await runOne(req.cases[0], 0);
    candidateCompileError = results[0].candidate?.status === 'compilation_error';
    referenceCompileError = results[0].reference?.status === 'compilation_error';
    const rest = await mapLimit(req.cases.slice(1), concurrency, (c, k) => runOne(c, k + 1));
    rest.forEach((r, k) => (results[k + 1] = r));
  }

  const count = (pred: (r: CaseResult) => boolean) => results.filter(pred).length;
  const oracles = new Set(results.map((r) => r.oracle));
  const mode = oracles.size > 1 ? 'mixed' : oracles.has('expected') ? 'expected_output' : oracles.has('reference') ? 'reference' : 'code_only';
  return {
    mode,
    comparison: { mode: req.comparison, policy: COMPARISON_POLICY[req.comparison] },
    results,
    summary: {
      total: n,
      executed: count((r) => r.candidate !== null),
      finishedNormally: count((r) => r.outcome === 'executed'),
      crashed: count((r) => r.outcome === 'crashed'),
      timedOut: count((r) => r.outcome === 'timed_out'),
      memoryExceeded: count((r) => r.outcome === 'memory_exceeded'),
      compileErrors: count((r) => r.outcome === 'compile_error'),
      providerErrors: count((r) => r.outcome === 'provider_error'),
      skipped: count((r) => r.outcome === 'skipped'),
      verified: count((r) => ['matches_expected', 'differs_from_expected', 'matches_reference', 'differs_from_reference'].includes(r.correctness)),
      matched: count((r) => r.correctness === 'matches_expected' || r.correctness === 'matches_reference'),
      mismatched: count((r) => r.correctness === 'differs_from_expected' || r.correctness === 'differs_from_reference'),
      inconclusive: count((r) => r.correctness === 'inconclusive'),
      unverified: count((r) => r.oracle === 'none' && r.candidate !== null),
    },
    ranAt: new Date().toISOString(),
  };
}
