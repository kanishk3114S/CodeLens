import { randomInt } from 'node:crypto';
import { AppError } from '../../utils/errors.js';
import { sha256 } from '../../utils/userCache.js';
import { LIMITS, type LanguageId } from '../execution/languages.js';
import { median, runSafely } from '../execution/summary.js';
import type { ExecutionProvider, ExecutionStatus } from '../execution/types.js';
import { generateInput, profilesFor, sizeRange, type InputContract, type Profile } from '../testlab/contract.js';

/**
 * Empirical benchmark: the program run on reproducible generated inputs of a few sizes, a few times
 * each, through the isolated provider. The result is a table of observed measurements with their
 * context. It is never fitted to a curve and never used to name a Big-O class; the theoretical
 * estimate stays separate.
 */

export const BENCHMARK_VERSION = 'bench-1.0';
export const MAX_SIZES = 5;
export const MAX_REPETITIONS = 3;
/** Generated benchmark stdin is capped (it is produced here, not uploaded). */
export const MAX_BENCHMARK_INPUT_BYTES = 256 * 1024;
const RESOLUTION_MS = 10;

export interface BenchmarkPoint {
  size: number;
  inputBytes: number;
  runs: Array<{ status: ExecutionStatus | 'provider_error'; timeMs: number | null; memoryKb: number | null }>;
  status: 'measured' | 'below_resolution' | 'failed' | 'skipped';
  medianTimeMs: number | null;
  minTimeMs: number | null;
  maxTimeMs: number | null;
  medianMemoryKb: number | null;
  /** Indexes of runs far slower than the median (likely noise from the shared environment). */
  outliers: number[];
  note: string | null;
}

export interface Benchmark {
  schemaVersion: string;
  language: LanguageId;
  codeHash: string;
  contract: InputContract;
  profile: Profile;
  seed: number;
  sizes: number[];
  repetitions: number;
  provider: string | null;
  runtime: string | null;
  limits: { cpuTimeSeconds: number; memoryKb: number };
  points: BenchmarkPoint[];
  /** Every point was measured: only then can this benchmark be compared with another. */
  comparable: boolean;
  reliabilityNotes: string[];
  measuredAt: string;
}

export interface BenchmarkRequest {
  language: LanguageId;
  code: string;
  contract: InputContract;
  profile: Profile;
  sizes: number[];
  repetitions: number;
  seed?: number;
}

/** Checks a request against the contract and the limits before anything runs. */
export function planBenchmark(req: BenchmarkRequest): { sizes: number[]; seed: number; inputs: string[] } {
  if (req.contract.kind === 'custom') {
    throw new AppError(422, 'benchmark_unsupported', 'Benchmarks need an input contract CodeLens can generate (not a custom format).');
  }
  if (!profilesFor(req.contract).includes(req.profile)) {
    throw new AppError(400, 'invalid_profile', `The ${req.profile} profile does not fit this input contract. Use one of: ${profilesFor(req.contract).join(', ')}.`);
  }
  const range = sizeRange(req.contract)!;
  const sizes = [...new Set(req.sizes)].sort((a, b) => a - b);
  if (!sizes.length || sizes.length > MAX_SIZES) throw new AppError(400, 'invalid_sizes', `Choose 1 to ${MAX_SIZES} input sizes.`);
  for (const s of sizes) {
    if (!Number.isInteger(s) || s < range.min || s > range.max) throw new AppError(400, 'invalid_sizes', `Every size must be a whole number from ${range.min} to ${range.max} (the contract's range).`);
  }
  const seed = req.seed ?? randomInt(1, 2 ** 31 - 1);
  const inputs = sizes.map((s) => generateInput(req.contract, req.profile, s, seed + s));
  const big = inputs.findIndex((i) => Buffer.byteLength(i) > MAX_BENCHMARK_INPUT_BYTES);
  if (big !== -1) {
    throw new AppError(400, 'benchmark_input_too_large', `The input for size ${sizes[big]} would be larger than ${MAX_BENCHMARK_INPUT_BYTES / 1024} KB. Choose smaller sizes.`);
  }
  return { sizes, seed, inputs };
}

export function summarizePoint(size: number, inputBytes: number, runs: BenchmarkPoint['runs']): BenchmarkPoint {
  const failedRun = runs.find((r) => r.status !== 'success');
  if (failedRun) {
    return { size, inputBytes, runs, status: 'failed', medianTimeMs: null, minTimeMs: null, maxTimeMs: null, medianMemoryKb: null, outliers: [], note: `A run ended with ${failedRun.status.replace(/_/g, ' ')}, so this size has no measurement.` };
  }
  const times = runs.map((r) => r.timeMs);
  if (times.some((t) => t === null)) {
    return { size, inputBytes, runs, status: 'failed', medianTimeMs: null, minTimeMs: null, maxTimeMs: null, medianMemoryKb: null, outliers: [], note: 'The provider reported no time for a run, so this size has no measurement.' };
  }
  const ts = times as number[];
  const med = median(ts)!;
  const mems = runs.map((r) => r.memoryKb).filter((m): m is number => m !== null);
  const outliers = ts.map((t, i) => (ts.length >= 3 && t > 2 * med && t - med > RESOLUTION_MS ? i : -1)).filter((i) => i >= 0);
  const below = med < RESOLUTION_MS;
  return {
    size,
    inputBytes,
    runs,
    status: below ? 'below_resolution' : 'measured',
    medianTimeMs: med,
    minTimeMs: Math.min(...ts),
    maxTimeMs: Math.max(...ts),
    medianMemoryKb: mems.length === runs.length ? median(mems) : null,
    outliers,
    note: below ? `Below ${RESOLUTION_MS} ms: the time is dominated by start-up and timer resolution, not by the algorithm.` : outliers.length ? 'One run was much slower than the others and is likely noise.' : null,
  };
}

function notes(language: LanguageId, repetitions: number): string[] {
  const out = [
    'Times are the CPU time the provider reports for the whole process: start-up, reading the generated input and the algorithm together.',
    `Each size ran ${repetitions} time${repetitions === 1 ? '' : 's'}; the median is shown with the range of the runs.`,
    'Measurements describe these inputs in this environment. They are observations, not a proof of any Big-O class.',
  ];
  if (language === 'java' || language === 'javascript') out.push('This runtime compiles code just in time, so short runs include warm-up and can look slower than the algorithm is.');
  if (repetitions < 2) out.push('With one run per size, noise from the shared execution service cannot be separated from real differences.');
  return out;
}

export async function runBenchmark(provider: ExecutionProvider, req: BenchmarkRequest): Promise<Benchmark> {
  const { sizes, seed, inputs } = planBenchmark(req);
  const repetitions = Math.min(Math.max(1, req.repetitions), MAX_REPETITIONS);
  const points: BenchmarkPoint[] = [];
  let providerName: string | null = null;
  let runtime: string | null = null;
  let stop: string | null = null;

  for (let k = 0; k < sizes.length; k++) {
    const inputBytes = Buffer.byteLength(inputs[k]);
    if (stop) {
      points.push({ size: sizes[k], inputBytes, runs: [], status: 'skipped', medianTimeMs: null, minTimeMs: null, maxTimeMs: null, medianMemoryKb: null, outliers: [], note: stop });
      continue;
    }
    const runs: BenchmarkPoint['runs'] = [];
    // sequential: concurrent runs of the same benchmark would compete with each other and add noise
    for (let r = 0; r < repetitions; r++) {
      const ran = await runSafely(provider, { language: req.language, code: req.code, stdin: inputs[k] });
      if ('failure' in ran) {
        runs.push({ status: 'provider_error', timeMs: null, memoryKb: null });
        break;
      }
      providerName ??= ran.result.provider;
      runtime ??= ran.result.runtime;
      runs.push({ status: ran.result.status, timeMs: ran.result.timeMs, memoryKb: ran.result.memoryKb });
      if (ran.result.status !== 'success') break;
    }
    const point = summarizePoint(sizes[k], inputBytes, runs);
    points.push(point);
    // larger inputs would fail the same way: they are not run, to save the execution budget
    if (point.status === 'failed') stop = `Not run: a smaller size already failed (${runs[runs.length - 1]?.status.replace(/_/g, ' ') ?? 'error'}).`;
  }

  return {
    schemaVersion: BENCHMARK_VERSION,
    language: req.language,
    codeHash: sha256(req.code),
    contract: req.contract,
    profile: req.profile,
    seed,
    sizes,
    repetitions,
    provider: providerName,
    runtime,
    limits: { cpuTimeSeconds: LIMITS.cpuTimeSeconds, memoryKb: LIMITS.memoryKb },
    points,
    comparable: points.every((p) => p.status === 'measured' || p.status === 'below_resolution'),
    reliabilityNotes: notes(req.language, repetitions),
    measuredAt: new Date().toISOString(),
  };
}

/** Two benchmarks are comparable only with identical inputs and the same environment. */
export function benchmarksComparable(
  a: Pick<Benchmark, 'contract' | 'profile' | 'seed' | 'sizes' | 'repetitions' | 'provider' | 'runtime' | 'comparable'>,
  b: Pick<Benchmark, 'contract' | 'profile' | 'seed' | 'sizes' | 'repetitions' | 'provider' | 'runtime' | 'comparable'>,
): { comparable: boolean; reason: string } {
  if (!a.comparable || !b.comparable) return { comparable: false, reason: 'One of the benchmarks has sizes without a measurement.' };
  if (JSON.stringify(a.contract) !== JSON.stringify(b.contract)) return { comparable: false, reason: 'The benchmarks used different input contracts.' };
  if (a.profile !== b.profile || a.seed !== b.seed) return { comparable: false, reason: 'The benchmarks used different generated inputs (profile or seed).' };
  if (a.sizes.join(',') !== b.sizes.join(',')) return { comparable: false, reason: 'The benchmarks used different input sizes.' };
  if (a.repetitions !== b.repetitions) return { comparable: false, reason: 'The benchmarks used different repetition counts.' };
  if (a.provider !== b.provider || a.runtime !== b.runtime) return { comparable: false, reason: 'The benchmarks ran in different environments.' };
  return { comparable: true, reason: 'Same inputs, sizes, repetitions and environment.' };
}
