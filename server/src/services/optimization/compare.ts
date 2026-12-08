import { diffLines } from '../../utils/diff.js';
import { compareEstimates, type EstimateComparison } from '../complexity/classes.js';
import { analyzeComplexity, type ComplexityResult } from '../complexity/analyzer.js';
import type { LanguageId } from '../execution/languages.js';
import { median, runSafely, summarize, type ProviderFailure, type RunSummary } from '../execution/summary.js';
import type { ExecutionProvider } from '../execution/types.js';
import { normalizeOutput } from '../testlab/runner.js';

/**
 * Optimization Playground, step two: both versions assessed independently on the same input, with
 * the same analyzer and the same execution provider. Every value in the comparison is a real backend
 * result or "unavailable". Verdicts are separate dimensions (complexity, space, runtime, memory,
 * output) and are only given when the evidence supports them: no percentage is computed from missing
 * or incomparable measurements, and runtime alone never decides a Big-O.
 */

export const MAX_REPETITIONS = 3;

export interface VersionAssessment {
  complexity: Pick<ComplexityResult, 'timeComplexity' | 'spaceComplexity' | 'analyzerVersion'>;
  execution: {
    runs: Array<Pick<RunSummary, 'status' | 'timeMs' | 'memoryKb'>>;
    first: RunSummary | null;
    failure: ProviderFailure | null;
    medianTimeMs: number | null;
    minTimeMs: number | null;
    maxTimeMs: number | null;
    medianMemoryKb: number | null;
    minMemoryKb: number | null;
    maxMemoryKb: number | null;
    /** All runs printed the same output (a program that does not is non-deterministic on this input). */
    stableOutput: boolean | null;
  } | null;
}

export type MeasureVerdict = 'lower' | 'higher' | 'equivalent' | 'inconclusive';

export interface Verdicts {
  timeComplexity: EstimateComparison;
  spaceComplexity: EstimateComparison;
  runtime: { verdict: MeasureVerdict; reason: string; changePercent: number | null };
  memory: { verdict: MeasureVerdict; reason: string; changePercent: number | null };
  output: { verdict: 'same' | 'different' | 'not_comparable'; reason: string };
  readability: { verdict: 'not_assessed'; reason: string };
  /** The supported claims, each about one dimension; "No demonstrated improvement" when there are none. */
  claims: string[];
}

export interface Comparison {
  original: VersionAssessment;
  candidate: VersionAssessment;
  verdicts: Verdicts;
  diff: { added: number | null; removed: number | null; tooLarge: boolean };
  environment: { provider: string | null; runtime: string | null; repetitions: number; sameInput: true; note: string } | null;
  executionAvailable: boolean;
  executionNote: string | null;
  comparedAt: string;
}

async function assess(provider: ExecutionProvider | null, language: LanguageId, code: string, stdin: string, repetitions: number): Promise<VersionAssessment> {
  const c = analyzeComplexity(language, code);
  const complexity = { timeComplexity: c.timeComplexity, spaceComplexity: c.spaceComplexity, analyzerVersion: c.analyzerVersion };
  if (!provider) return { complexity, execution: null };

  const runs: RunSummary[] = [];
  let failure: ProviderFailure | null = null;
  for (let i = 0; i < repetitions; i++) {
    const r = await runSafely(provider, { language, code, stdin });
    if ('failure' in r) {
      failure = r.failure;
      break;
    }
    runs.push(summarize(r.result));
    // a program that does not compile or does not finish is not run again
    if (r.result.status !== 'success') break;
  }
  const ok = runs.filter((r) => r.status === 'success');
  const times = ok.map((r) => r.timeMs).filter((t): t is number => t !== null);
  const mems = ok.map((r) => r.memoryKb).filter((m): m is number => m !== null);
  const outputs = new Set(ok.map((r) => normalizeOutput(r.stdout, 'lines')));
  return {
    complexity,
    execution: {
      runs: runs.map((r) => ({ status: r.status, timeMs: r.timeMs, memoryKb: r.memoryKb })),
      first: runs[0] ?? null,
      failure,
      // figures only from successful runs that all reported them; otherwise unavailable
      medianTimeMs: times.length && times.length === ok.length ? median(times) : null,
      minTimeMs: times.length && times.length === ok.length ? Math.min(...times) : null,
      maxTimeMs: times.length && times.length === ok.length ? Math.max(...times) : null,
      medianMemoryKb: mems.length && mems.length === ok.length ? median(mems) : null,
      minMemoryKb: mems.length && mems.length === ok.length ? Math.min(...mems) : null,
      maxMemoryKb: mems.length && mems.length === ok.length ? Math.max(...mems) : null,
      stableOutput: ok.length ? outputs.size === 1 : null,
    },
  };
}

/** Minimum separation for a measured difference to count, beyond the spread of the runs themselves. */
const TIME_FLOOR_MS = 5;
const TIME_RESOLUTION_MS = 10;
const MEMORY_FLOOR_KB = 512;

function measure(
  a: VersionAssessment['execution'],
  b: VersionAssessment['execution'],
  key: 'Time' | 'Memory',
): { verdict: MeasureVerdict; reason: string; changePercent: number | null } {
  const label = key === 'Time' ? 'runtime' : 'memory';
  if (!a || !b) return { verdict: 'inconclusive', reason: `No ${label} measurement: the code was not run.`, changePercent: null };
  const ma = key === 'Time' ? a.medianTimeMs : a.medianMemoryKb;
  const mb = key === 'Time' ? b.medianTimeMs : b.medianMemoryKb;
  if (ma === null || mb === null) return { verdict: 'inconclusive', reason: `The ${label} of one version is unavailable (it failed, or the provider reported none).`, changePercent: null };
  const okA = a.runs.filter((r) => r.status === 'success').length;
  const okB = b.runs.filter((r) => r.status === 'success').length;
  if (okA < 2 || okB < 2) return { verdict: 'inconclusive', reason: `A single run per version cannot separate a real ${label} difference from noise.`, changePercent: null };
  if (key === 'Time' && Math.max(ma, mb) < TIME_RESOLUTION_MS) {
    return { verdict: 'inconclusive', reason: `Both runtimes are below ${TIME_RESOLUTION_MS} ms, close to the timer's resolution and the provider's overhead.`, changePercent: null };
  }
  const [minA, maxA, minB, maxB] = key === 'Time' ? [a.minTimeMs!, a.maxTimeMs!, b.minTimeMs!, b.maxTimeMs!] : [a.minMemoryKb!, a.maxMemoryKb!, b.minMemoryKb!, b.maxMemoryKb!];
  const floor = key === 'Time' ? Math.max(TIME_FLOOR_MS, 0.1 * Math.max(ma, mb)) : Math.max(MEMORY_FLOOR_KB, 0.1 * Math.max(ma, mb));
  const separated = maxB < minA || maxA < minB;
  if (!separated || Math.abs(mb - ma) < floor) {
    return { verdict: 'equivalent', reason: `The ${label} ranges of the two versions overlap or differ by less than the noise floor, so there is no measurable difference on this input.`, changePercent: null };
  }
  const pct = Math.round(((mb - ma) / ma) * 1000) / 10;
  return mb < ma
    ? { verdict: 'lower', reason: `Every alternative run used less ${label} than every original run, on this input in this environment.`, changePercent: pct }
    : { verdict: 'higher', reason: `Every alternative run used more ${label} than every original run, on this input in this environment.`, changePercent: pct };
}

export function decideVerdicts(original: VersionAssessment, candidate: VersionAssessment): Verdicts {
  const timeComplexity = compareEstimates(original.complexity.timeComplexity, candidate.complexity.timeComplexity, 'time complexity');
  const spaceComplexity = compareEstimates(original.complexity.spaceComplexity, candidate.complexity.spaceComplexity, 'auxiliary space');
  const runtime = measure(original.execution, candidate.execution, 'Time');
  const memory = measure(original.execution, candidate.execution, 'Memory');

  let output: Verdicts['output'];
  const fa = original.execution?.first;
  const fb = candidate.execution?.first;
  if (!fa || !fb) output = { verdict: 'not_comparable', reason: 'One of the versions was not run.' };
  else if (fa.status !== 'success' || fb.status !== 'success') output = { verdict: 'not_comparable', reason: 'One of the versions did not finish normally.' };
  else if (fa.truncated || fb.truncated) output = { verdict: 'not_comparable', reason: 'An output was cut at the size limit.' };
  else if (normalizeOutput(fa.stdout, 'lines') === normalizeOutput(fb.stdout, 'lines')) output = { verdict: 'same', reason: 'Both printed the same output on this input. One input does not prove they agree on every input.' };
  else output = { verdict: 'different', reason: 'The two versions printed different output on this input, so the alternative changes behaviour.' };

  const claims: string[] = [];
  if (timeComplexity.change === 'better') claims.push(`Better asymptotic time complexity (${timeComplexity.reason.replace(/\.$/, '')}).`);
  if (spaceComplexity.change === 'better') claims.push('Lower auxiliary space complexity.');
  if (runtime.verdict === 'lower') claims.push('Lower measured runtime on this input, in this environment.');
  if (memory.verdict === 'lower') claims.push('Lower measured memory on this input, in this environment.');
  if (timeComplexity.change === 'same' && runtime.verdict === 'equivalent') claims.push('Equivalent performance: the same complexity and no measurable runtime difference.');
  if (!claims.length) claims.push('No demonstrated improvement.');
  if (output.verdict === 'different') claims.unshift('The alternative prints different output on this input, so it is not a drop-in replacement.');
  if (fb && fb.status === 'compilation_error') claims.unshift('The alternative does not compile.');

  return {
    timeComplexity,
    spaceComplexity,
    runtime,
    memory,
    output,
    readability: { verdict: 'not_assessed', reason: 'Readability is not measured, so no claim is made about it.' },
    claims,
  };
}

export async function compareVersions(
  provider: ExecutionProvider | null,
  input: { language: LanguageId; original: string; candidate: string; stdin: string; repetitions: number },
): Promise<Comparison> {
  const reps = Math.min(Math.max(1, input.repetitions), MAX_REPETITIONS);
  // one version after the other, so the two never compete for the same provider workers mid-measurement
  const original = await assess(provider, input.language, input.original, input.stdin, reps);
  const candidate = await assess(provider, input.language, input.candidate, input.stdin, reps);
  const d = diffLines(input.original, input.candidate);
  const first = original.execution?.first ?? candidate.execution?.first ?? null;
  return {
    original,
    candidate,
    verdicts: decideVerdicts(original, candidate),
    diff: { added: d.added, removed: d.removed, tooLarge: d.tooLarge },
    environment: provider
      ? {
          provider: first?.provider ?? null,
          runtime: first?.runtime ?? null,
          repetitions: reps,
          sameInput: true,
          note: 'Times are the CPU time the provider reports for the whole process, including start-up and reading input. They describe this input in this environment only.',
        }
      : null,
    executionAvailable: provider !== null,
    executionNote: provider ? null : 'Execution is not configured on this server, so only the static estimates are compared.',
    comparedAt: new Date().toISOString(),
  };
}
