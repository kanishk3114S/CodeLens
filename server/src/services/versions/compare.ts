import { diffLines, toHunks, type Hunk } from '../../utils/diff.js';
import { compareEstimates, type EstimateComparison } from '../complexity/classes.js';
import type { Estimate } from '../complexity/analyzer.js';
import { benchmarksComparable, type Benchmark, type BenchmarkPoint } from '../benchmark/benchmark.js';

/**
 * Version Intelligence: what changed between two saved versions, and which changes are regressions.
 * Every comparison says how sure it is. "definite" needs comparable evidence on both sides (the same
 * input and environment for measurements, medium or high confidence for estimates); anything weaker
 * is "possible", and measurements from different inputs or environments are not compared at all.
 */

interface ExecutionLike {
  status: string;
  timeMs: number | null;
  memoryKb: number | null;
  provider?: string;
  runtime?: string;
}
interface FindingSource {
  issues?: Array<{ title: string; category: string; severity?: string; generic?: boolean }>;
  optimizations?: Array<{ title: string; kind: string; priority?: string }>;
}
interface ScoreLike {
  overall: number | null;
  rubricVersion?: string;
  status?: string;
}

export interface VersionSnapshot {
  id: string;
  label: string;
  createdAt: string;
  language: string;
  sourceCode: string;
  stdin: string;
  staticAnalysis: { timeComplexity?: Estimate; spaceComplexity?: Estimate; observations?: Array<{ message: string }> } | null;
  execution: ExecutionLike | null;
  aiReview: FindingSource | null;
  score: ScoreLike | null;
}

export type BenchmarkSnapshot = Pick<Benchmark, 'contract' | 'profile' | 'seed' | 'sizes' | 'repetitions' | 'provider' | 'runtime' | 'comparable' | 'points'> & { id: string; measuredAt: string };

export interface Finding {
  source: 'analyzer' | 'ai_issue' | 'ai_optimization';
  category: string;
  title: string;
}

export interface Change {
  kind: 'time_complexity' | 'space_complexity' | 'compilation' | 'execution_status' | 'execution_time' | 'benchmark_time' | 'new_finding' | 'finding_returned' | 'finding_resolved' | 'score';
  direction: 'regression' | 'improvement';
  certainty: 'definite' | 'possible';
  detail: string;
}

export interface VersionComparison {
  base: { id: string; label: string; createdAt: string; language: string; sourceCode: string };
  target: { id: string; label: string; createdAt: string; language: string; sourceCode: string };
  chronological: boolean;
  diff: { added: number | null; removed: number | null; tooLarge: boolean; hunks: Hunk[] };
  complexity: { time: EstimateComparison; space: EstimateComparison; base: { time: string | null; space: string | null }; target: { time: string | null; space: string | null } };
  findings: { introduced: Finding[]; resolved: Finding[]; persisting: Finding[]; returned: Finding[]; available: boolean; note: string | null };
  execution: {
    base: ExecutionLike | null;
    target: ExecutionLike | null;
    comparable: boolean;
    reason: string;
    time: { change: 'faster' | 'slower' | 'within_noise' | 'not_compared'; certainty: 'possible' | 'none'; detail: string };
  };
  benchmark: {
    comparable: boolean;
    reason: string;
    baseId: string | null;
    targetId: string | null;
    points: Array<{ size: number; base: number | null; target: number | null; change: 'faster' | 'slower' | 'within_noise' | 'not_measured'; certainty: 'definite' | 'none' }>;
  };
  score: { comparable: boolean; reason: string; base: number | null; target: number | null; delta: number | null };
  regressions: Change[];
  improvements: Change[];
}

/* ---------------------------------------------------------------- findings */

const words = (s: string) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w.length > 2));

/** Two findings are the same when they share a category and most of their title words (wording varies between reviews). */
export function sameFinding(a: Finding, b: Finding): boolean {
  if (a.source !== b.source || a.category !== b.category) return false;
  const wa = words(a.title);
  const wb = words(b.title);
  if (!wa.size || !wb.size) return a.title.trim().toLowerCase() === b.title.trim().toLowerCase();
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared / (wa.size + wb.size - shared) >= 0.5;
}

export function extractFindings(v: Pick<VersionSnapshot, 'staticAnalysis' | 'aiReview'>): Finding[] {
  const out: Finding[] = [];
  for (const o of v.staticAnalysis?.observations ?? []) out.push({ source: 'analyzer', category: 'observation', title: o.message });
  // generic advice is never counted, so it never shows up as a change either
  for (const i of v.aiReview?.issues ?? []) if (!i.generic) out.push({ source: 'ai_issue', category: i.category, title: i.title });
  for (const o of v.aiReview?.optimizations ?? []) out.push({ source: 'ai_optimization', category: o.kind, title: o.title });
  return out;
}

export function matchFindings(base: Finding[], target: Finding[]) {
  const introduced = target.filter((t) => !base.some((b) => sameFinding(b, t)));
  const resolved = base.filter((b) => !target.some((t) => sameFinding(b, t)));
  const persisting = target.filter((t) => base.some((b) => sameFinding(b, t)));
  return { introduced, resolved, persisting };
}

/* ---------------------------------------------------------------- execution */

/** One saved run per version: differences can be noise, so they are never "definite". */
export function compareExecution(base: VersionSnapshot, target: VersionSnapshot): VersionComparison['execution'] {
  const a = base.execution;
  const b = target.execution;
  const none = { change: 'not_compared' as const, certainty: 'none' as const };
  if (!a || !b) return { base: a, target: b, comparable: false, reason: 'One of the versions has no saved run.', time: { ...none, detail: 'No run to compare.' } };
  if (base.stdin !== target.stdin) return { base: a, target: b, comparable: false, reason: 'The two runs used different input, so their measurements are not compared.', time: { ...none, detail: 'Different input.' } };
  if ((a.runtime ?? '') !== (b.runtime ?? '') || (a.provider ?? '') !== (b.provider ?? '')) {
    return { base: a, target: b, comparable: false, reason: 'The two runs used different runtimes or providers, so their measurements are not compared.', time: { ...none, detail: 'Different environment.' } };
  }
  if (a.status !== 'success' || b.status !== 'success' || a.timeMs === null || b.timeMs === null) {
    return { base: a, target: b, comparable: true, reason: 'Same input and environment.', time: { ...none, detail: 'A run failed or reported no time.' } };
  }
  const diff = b.timeMs - a.timeMs;
  if (Math.abs(diff) < Math.max(20, 0.2 * Math.max(a.timeMs, b.timeMs))) {
    return { base: a, target: b, comparable: true, reason: 'Same input and environment.', time: { change: 'within_noise', certainty: 'none', detail: `${a.timeMs} ms → ${b.timeMs} ms is within the noise of single runs.` } };
  }
  return {
    base: a,
    target: b,
    comparable: true,
    reason: 'Same input and environment.',
    time: { change: diff < 0 ? 'faster' : 'slower', certainty: 'possible', detail: `${a.timeMs} ms → ${b.timeMs} ms on one run each; a benchmark is needed to confirm it.` },
  };
}

/* ---------------------------------------------------------------- benchmarks */

export function pickComparableBenchmarks(base: BenchmarkSnapshot[], target: BenchmarkSnapshot[]): { base: BenchmarkSnapshot; target: BenchmarkSnapshot } | { reason: string } {
  if (!base.length || !target.length) return { reason: 'Both versions need a saved benchmark to compare measurements.' };
  let lastReason = '';
  // newest first: the most recent comparable pair wins
  for (const t of target) {
    for (const b of base) {
      const c = benchmarksComparable(b, t);
      if (c.comparable) return { base: b, target: t };
      lastReason = c.reason;
    }
  }
  return { reason: `No pair of saved benchmarks is comparable: ${lastReason.charAt(0).toLowerCase()}${lastReason.slice(1)}` };
}

const measured = (p: BenchmarkPoint | undefined) => p && p.status === 'measured' && p.medianTimeMs !== null && p.minTimeMs !== null && p.maxTimeMs !== null;

export function compareBenchmarks(base: BenchmarkSnapshot[], target: BenchmarkSnapshot[]): VersionComparison['benchmark'] {
  const pair = pickComparableBenchmarks(base, target);
  if ('reason' in pair) return { comparable: false, reason: pair.reason, baseId: null, targetId: null, points: [] };
  const points = pair.target.sizes.map((size) => {
    const a = pair.base.points.find((p) => p.size === size);
    const b = pair.target.points.find((p) => p.size === size);
    if (!measured(a) || !measured(b)) {
      return { size, base: a?.medianTimeMs ?? null, target: b?.medianTimeMs ?? null, change: 'not_measured' as const, certainty: 'none' as const };
    }
    const separated = b!.maxTimeMs! < a!.minTimeMs! || a!.maxTimeMs! < b!.minTimeMs!;
    const big = Math.abs(b!.medianTimeMs! - a!.medianTimeMs!) >= Math.max(5, 0.1 * Math.max(a!.medianTimeMs!, b!.medianTimeMs!));
    if (!separated || !big) return { size, base: a!.medianTimeMs, target: b!.medianTimeMs, change: 'within_noise' as const, certainty: 'none' as const };
    return { size, base: a!.medianTimeMs, target: b!.medianTimeMs, change: b!.medianTimeMs! < a!.medianTimeMs! ? ('faster' as const) : ('slower' as const), certainty: 'definite' as const };
  });
  return { comparable: true, reason: 'Same generated inputs, sizes, repetitions and environment.', baseId: pair.base.id, targetId: pair.target.id, points };
}

/* ---------------------------------------------------------------- score */

export function compareScore(a: ScoreLike | null, b: ScoreLike | null): VersionComparison['score'] {
  const base = typeof a?.overall === 'number' ? a.overall : null;
  const target = typeof b?.overall === 'number' ? b.overall : null;
  if (base === null || target === null) return { comparable: false, reason: 'One of the versions has no score.', base, target, delta: null };
  if ((a?.rubricVersion ?? '') !== (b?.rubricVersion ?? '')) return { comparable: false, reason: 'The scores come from different rubric versions.', base, target, delta: null };
  return { comparable: true, reason: `Both scored with ${a?.rubricVersion}.`, base, target, delta: Math.round((target - base) * 10) / 10 };
}

/* ---------------------------------------------------------------- the comparison */

export function compareSnapshots(
  base: VersionSnapshot,
  target: VersionSnapshot,
  benchmarks: { base: BenchmarkSnapshot[]; target: BenchmarkSnapshot[] },
  earlierFindings: Finding[],
): VersionComparison {
  const d = diffLines(base.sourceCode, target.sourceCode);
  const time = compareEstimates(base.staticAnalysis?.timeComplexity, target.staticAnalysis?.timeComplexity, 'time complexity');
  const space = compareEstimates(base.staticAnalysis?.spaceComplexity, target.staticAnalysis?.spaceComplexity, 'auxiliary space');

  // AI findings are only compared when both sides were reviewed; otherwise every finding would look new or resolved
  const hasReviews = Boolean(base.aiReview && target.aiReview);
  const comparable = (f: Finding) => hasReviews || f.source === 'analyzer';
  const fa = extractFindings(base).filter(comparable);
  const fb = extractFindings(target).filter(comparable);
  const m = matchFindings(fa, fb);
  const returned = m.introduced.filter((f) => earlierFindings.filter(comparable).some((e) => sameFinding(e, f)));

  const execution = compareExecution(base, target);
  const benchmark = compareBenchmarks(benchmarks.base, benchmarks.target);
  const score = compareScore(base.score, target.score);

  const regressions: Change[] = [];
  const improvements: Change[] = [];
  const add = (c: Change) => (c.direction === 'regression' ? regressions : improvements).push(c);

  if (time.change === 'worse' || time.change === 'better') {
    add({ kind: 'time_complexity', direction: time.change === 'worse' ? 'regression' : 'improvement', certainty: time.certainty === 'definite' ? 'definite' : 'possible', detail: `Time complexity: ${time.reason}` });
  }
  if (space.change === 'worse' || space.change === 'better') {
    add({ kind: 'space_complexity', direction: space.change === 'worse' ? 'regression' : 'improvement', certainty: space.certainty === 'definite' ? 'definite' : 'possible', detail: `Auxiliary space: ${space.reason}` });
  }
  const sa = base.execution?.status;
  const sb = target.execution?.status;
  if (sa && sb && sa !== sb) {
    if (sb === 'compilation_error') add({ kind: 'compilation', direction: 'regression', certainty: 'definite', detail: 'The newer version no longer compiles.' });
    else if (sa === 'compilation_error' && sb === 'success') add({ kind: 'compilation', direction: 'improvement', certainty: 'definite', detail: 'The newer version compiles and runs.' });
    else if (sa === 'success' && sb !== 'success') {
      add({ kind: 'execution_status', direction: 'regression', certainty: base.stdin === target.stdin ? 'definite' : 'possible', detail: `The saved run went from success to ${sb.replace(/_/g, ' ')}${base.stdin === target.stdin ? ' on the same input' : ' (on a different input)'}.` });
    } else if (sb === 'success') {
      add({ kind: 'execution_status', direction: 'improvement', certainty: base.stdin === target.stdin ? 'definite' : 'possible', detail: `The saved run went from ${sa.replace(/_/g, ' ')} to success.` });
    }
  }
  if (execution.time.change === 'faster' || execution.time.change === 'slower') {
    add({ kind: 'execution_time', direction: execution.time.change === 'slower' ? 'regression' : 'improvement', certainty: 'possible', detail: execution.time.detail });
  }
  const slower = benchmark.points.filter((p) => p.change === 'slower');
  const faster = benchmark.points.filter((p) => p.change === 'faster');
  if (slower.length) add({ kind: 'benchmark_time', direction: 'regression', certainty: 'definite', detail: `Slower on the comparable benchmark at size${slower.length > 1 ? 's' : ''} ${slower.map((p) => p.size).join(', ')}.` });
  if (faster.length) add({ kind: 'benchmark_time', direction: 'improvement', certainty: 'definite', detail: `Faster on the comparable benchmark at size${faster.length > 1 ? 's' : ''} ${faster.map((p) => p.size).join(', ')}.` });
  for (const f of returned) add({ kind: 'finding_returned', direction: 'regression', certainty: 'possible', detail: `A finding resolved in an earlier version is back: “${f.title}”.` });
  for (const f of m.introduced.filter((x) => !returned.includes(x) && x.source === 'analyzer')) {
    add({ kind: 'new_finding', direction: 'regression', certainty: 'possible', detail: `New analyzer observation: “${f.title}”.` });
  }
  for (const f of m.resolved.filter((x) => x.source === 'analyzer')) add({ kind: 'finding_resolved', direction: 'improvement', certainty: 'possible', detail: `Analyzer observation no longer present: “${f.title}”.` });
  if (score.comparable && score.delta !== null && score.delta !== 0) {
    add({ kind: 'score', direction: score.delta < 0 ? 'regression' : 'improvement', certainty: 'possible', detail: `Score ${score.base} → ${score.target} (same rubric).` });
  }

  return {
    base: { id: base.id, label: base.label, createdAt: base.createdAt, language: base.language, sourceCode: base.sourceCode },
    target: { id: target.id, label: target.label, createdAt: target.createdAt, language: target.language, sourceCode: target.sourceCode },
    chronological: new Date(base.createdAt) <= new Date(target.createdAt),
    diff: { added: d.added, removed: d.removed, tooLarge: d.tooLarge, hunks: d.lines ? toHunks(d.lines).slice(0, 200) : [] },
    complexity: {
      time,
      space,
      base: { time: base.staticAnalysis?.timeComplexity?.value ?? null, space: base.staticAnalysis?.spaceComplexity?.value ?? null },
      target: { time: target.staticAnalysis?.timeComplexity?.value ?? null, space: target.staticAnalysis?.spaceComplexity?.value ?? null },
    },
    findings: {
      ...m,
      returned,
      available: hasReviews,
      note: hasReviews ? null : 'AI findings are compared only when both versions carry an AI review; analyzer observations are always compared.',
    },
    execution,
    benchmark,
    score,
    regressions,
    improvements,
  };
}
