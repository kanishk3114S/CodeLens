import type { AiReview } from '../ai/index.js';
import type { ComplexityResult } from '../complexity/analyzer.js';
import type { ExecutionResult } from '../execution/types.js';
import { measure } from './metrics.js';

/**
 * The CodeLens score (PRD section 11): four categories, weighted 35 / 25 / 20 / 20, each starting at
 * 10 and losing points only for concrete evidence. Every deduction names its source and, where there
 * is one, the line. The rules are fixed code, so the same evidence always gives the same score.
 *
 * Calibration (rubric-1.1):
 * 1. The model never produces a number, and an AI suggestion never lowers the score by itself
 *    existing. A review finding counts only when it is grounded: its quote is verified in the code or
 *    it points at real lines.
 * 2. Generic advice (add comments, use better names) costs nothing; it is listed as context.
 * 3. Harmless style costs nothing: low-severity readability and maintainability findings are context.
 * 4. Unknown complexity is not inefficiency: an inconclusive estimate leaves efficiency unscored.
 * 5. Only asymptotic optimizations, grounded and at medium or high confidence, cost efficiency
 *    points. Constant-factor and memory tweaks are listed but do not count.
 * 6. A problem found by both the analyzer and the review is counted once (the larger deduction).
 * 7. A clean run on one input is never treated as proof of correctness, and a missing run makes the
 *    score provisional, not lower.
 * 8. A failure of the execution service is not the code's fault and costs nothing.
 * - The deterministic analyzer and execution results are used where they apply; one problem found by
 *   both the analyzer and the review is counted once (the larger deduction applies).
 * - Naming and clarity cannot be judged deterministically, so without the AI review no category is
 *   scored and the overall score is unavailable, instead of a number built on half the evidence.
 * - Passing one input is never treated as proof of correctness.
 */

export const RUBRIC_VERSION = 'rubric-1.1';

export type CategoryId = 'efficiency' | 'implementation' | 'readability' | 'maintainability';
export const WEIGHTS: Record<CategoryId, number> = { efficiency: 0.35, implementation: 0.25, readability: 0.2, maintainability: 0.2 };
const LABELS: Record<CategoryId, string> = {
  efficiency: 'Algorithmic efficiency',
  implementation: 'Implementation quality',
  readability: 'Readability',
  maintainability: 'Maintainability',
};

export interface ScoreEvidence {
  /** Points removed (0 for evidence that supports the score without changing it). */
  impact: number;
  source: 'analyzer' | 'execution' | 'review' | 'metrics';
  text: string;
  line: number | null;
}

export interface CategoryScore {
  id: CategoryId;
  label: string;
  weight: number;
  score: number | null;
  status: 'scored' | 'insufficient_evidence';
  reason: string;
  evidence: ScoreEvidence[];
}

export interface ScoreReport {
  rubricVersion: string;
  /** provisional: a full score, but some evidence (usually a real run) was missing; see reasons. */
  status: 'available' | 'provisional' | 'unavailable';
  overall: number | null;
  categories: CategoryScore[];
  reasons: string[];
  method: string;
}

export interface ScoreInput {
  language: string;
  code: string;
  complexity: ComplexityResult | null;
  /** The run's outcome when execution completed; null when it was skipped or failed to run. */
  execution: ExecutionResult | null;
  ai: AiReview | null;
}

const SEVERITY = { high: 2.5, medium: 1.5, low: 0.5 } as const;
const OPTIMIZATION = {
  asymptotic: { high: 4, medium: 2.5, low: 1 },
  constant_factor: { high: 1, medium: 0.5, low: 0.25 },
  memory: { high: 1, medium: 0.5, low: 0.25 },
} as const;
const AI_CAP = 6;
const round1 = (n: number) => Math.round(n * 10) / 10;
const clampScore = (n: number) => round1(Math.min(10, Math.max(0, n)));

export const METHOD =
  'Each category starts at 10 and loses points only for evidence listed with it. Review findings count only when they point at your code (a quote found in it, or real line numbers); generic advice and low-severity style notes are listed but cost nothing. Efficiency loses points only for repeated work the analyzer found or a change that would lower the Big-O, not for constant-factor tweaks. When the analyzer and the review flag the same problem, only the larger deduction applies. The overall score is the weighted average (efficiency 35%, implementation 25%, readability 20%, maintainability 20%).';

/** One line per distinct reason, naming every category it applies to. */
function groupReasons(missing: CategoryScore[]): string[] {
  const byReason = new Map<string, string[]>();
  for (const c of missing) byReason.set(c.reason, [...(byReason.get(c.reason) ?? []), c.label]);
  return [...byReason].map(([reason, labels]) => `${labels.join(', ')}: ${reason}`);
}

export function computeScore(input: ScoreInput): ScoreReport {
  const { ai, complexity, execution } = input;
  const metrics = measure(input.language, input.code);
  const reasons: string[] = [];

  /**
   * Review findings for one category, weighted by severity and capped. Findings that are not tied to
   * the code, generic advice, and low-severity style notes are listed with no deduction.
   */
  const reviewDeductions = (category: 'readability' | 'maintainability' | 'implementation'): ScoreEvidence[] => {
    const counted: ScoreEvidence[] = [];
    const context: ScoreEvidence[] = [];
    let total = 0;
    for (const issue of ai?.issues.filter((i) => i.category === category) ?? []) {
      const grounded = issue.evidenceVerified || issue.lineStart !== null;
      const why = issue.generic
        ? 'generic advice, not counted'
        : !grounded
          ? 'not tied to the code, not counted'
          : issue.severity === 'low' && category !== 'implementation'
            ? 'minor style, not counted'
            : null;
      if (why) {
        context.push({ impact: 0, source: 'review', text: `${issue.title} (${issue.severity}, ${why})`, line: issue.lineStart });
        continue;
      }
      const impact = Math.min(SEVERITY[issue.severity], AI_CAP - total);
      if (impact <= 0) {
        context.push({ impact: 0, source: 'review', text: `${issue.title} (${issue.severity}, over the review's limit for this category)`, line: issue.lineStart });
        continue;
      }
      total += impact;
      counted.push({ impact: round1(impact), source: 'review', text: `${issue.title} (${issue.severity})`, line: issue.lineStart });
    }
    return [...counted, ...context];
  };

  const needsReview = (id: CategoryId, why: string): CategoryScore => ({
    id,
    label: LABELS[id],
    weight: WEIGHTS[id],
    score: null,
    status: 'insufficient_evidence',
    reason: why,
    evidence: [],
  });
  const scored = (id: CategoryId, evidence: ScoreEvidence[], reason: string, cap = 10): CategoryScore => {
    const lost = evidence.reduce((s, e) => s + e.impact, 0);
    return { id, label: LABELS[id], weight: WEIGHTS[id], score: clampScore(Math.min(cap, 10 - lost)), status: 'scored', reason, evidence };
  };
  const noReview = ai ? null : 'The AI review is not available for this analysis, and naming, clarity and approach cannot be judged from structure alone.';

  /* ---------------------------------------------------------------- efficiency */
  let efficiency: CategoryScore;
  if (!complexity || complexity.timeComplexity.confidence === 'inconclusive') {
    efficiency = needsReview('efficiency', 'The analyzer could not estimate the time complexity, so efficiency cannot be judged.');
  } else if (noReview) {
    efficiency = needsReview('efficiency', `${noReview} The analyzer alone cannot tell whether this approach is the best one for the problem.`);
  } else {
    const fromAnalyzer: ScoreEvidence[] = complexity.observations.slice(0, 2).map((o) => ({ impact: 1.5, source: 'analyzer', text: o.message, line: o.line }));
    const fromReview: ScoreEvidence[] = [];
    const reviewContext: ScoreEvidence[] = [];
    let reviewTotal = 0;
    for (const o of ai!.optimizations) {
      const label = `${o.title} (${o.kind.replace('_', ' ')}, ${o.priority} priority`;
      const grounded = o.evidenceVerified || o.lineStart !== null;
      const why =
        o.kind !== 'asymptotic' ? 'does not change the Big-O, not counted'
        : o.confidence === 'low' ? 'low confidence, not counted'
        : !grounded ? 'not tied to the code, not counted'
        : null;
      if (why) {
        reviewContext.push({ impact: 0, source: 'review', text: `${label}, ${why})`, line: o.lineStart });
        continue;
      }
      const impact = Math.min(OPTIMIZATION[o.kind][o.priority], 7 - reviewTotal);
      if (impact <= 0) continue;
      reviewTotal += impact;
      fromReview.push({ impact: round1(impact), source: 'review', text: `${label})`, line: o.lineStart });
    }
    const analyzerTotal = fromAnalyzer.reduce((s, e) => s + e.impact, 0);
    // the same problem is usually found by both: apply only the larger set, show the other as context
    const applied = reviewTotal >= analyzerTotal ? fromReview : fromAnalyzer;
    const context = (applied === fromReview ? fromAnalyzer : fromReview).map((e) => ({ ...e, impact: 0, text: `${e.text} (overlaps; not counted twice)` }));
    const evidence = [...applied, ...context, ...reviewContext];
    if (execution?.status === 'time_limit_exceeded') {
      evidence.push({ impact: 1, source: 'execution', text: 'The run hit the time limit on the provided input.', line: null });
    }
    evidence.push({ impact: 0, source: 'analyzer', text: `Estimated time ${complexity.timeComplexity.value} (${complexity.timeComplexity.confidence} confidence), auxiliary space ${complexity.spaceComplexity.value}.`, line: null });
    if (ai!.alreadyEfficient && !fromReview.length) evidence.push({ impact: 0, source: 'review', text: 'The review found the approach already efficient for the problem it solves.', line: null });
    efficiency = scored('efficiency', evidence, 'From the estimated complexity, repeated work the analyzer found, and optimizations the review identified.');
    if (complexity.timeComplexity.confidence === 'low') reasons.push('The time-complexity estimate has low confidence.');
  }

  /* ---------------------------------------------------------------- implementation */
  let implementation: CategoryScore;
  if (noReview) {
    implementation = needsReview('implementation', noReview);
  } else {
    const evidence = reviewDeductions('implementation');
    let cap = 10;
    if (execution?.status === 'compilation_error') {
      cap = 3;
      evidence.unshift({ impact: 0, source: 'execution', text: 'The program does not compile, so this category is capped at 3.', line: null });
    } else if (execution?.status === 'runtime_error') {
      evidence.unshift({ impact: 2, source: 'execution', text: 'The program failed with a runtime error on the provided input.', line: null });
    } else if (execution?.status === 'memory_limit_exceeded') {
      evidence.unshift({ impact: 1, source: 'execution', text: 'The program ran out of memory on the provided input.', line: null });
    } else if (execution?.status === 'success') {
      evidence.push({ impact: 0, source: 'execution', text: 'It ran without errors on the provided input (one input does not prove it correct).', line: null });
    }
    implementation = scored('implementation', evidence, 'From implementation risks the review found and how the real run went.', cap);
  }

  /* ---------------------------------------------------------------- readability */
  let readability: CategoryScore;
  if (noReview) {
    readability = needsReview('readability', noReview);
  } else {
    const evidence = reviewDeductions('readability');
    if (metrics.excessNesting >= 5) {
      evidence.push({ impact: metrics.excessNesting >= 7 ? 2.5 : 1.5, source: 'metrics', text: `Blocks nest ${metrics.excessNesting} levels deep inside a function.`, line: metrics.deepestLine });
    }
    if (metrics.longLines >= 3) evidence.push({ impact: 0.5, source: 'metrics', text: `${metrics.longLines} lines are longer than 120 characters.`, line: null });
    readability = scored('readability', evidence, 'From readability findings in the review and measured nesting and line length.');
  }

  /* ---------------------------------------------------------------- maintainability */
  let maintainability: CategoryScore;
  if (noReview) {
    maintainability = needsReview('maintainability', noReview);
  } else {
    const evidence = reviewDeductions('maintainability');
    const longest = (complexity?.structure.functions ?? []).reduce<{ name: string; line: number; lines: number } | null>((m, f) => (!m || f.lines > m.lines ? f : m), null);
    if (longest && longest.lines > 80) {
      evidence.push({ impact: longest.lines > 150 ? 2 : 1, source: 'metrics', text: `${longest.name} is ${longest.lines} lines long.`, line: longest.line });
    }
    if (metrics.duplicatedBlock) {
      evidence.push({ impact: 1, source: 'metrics', text: `A block of three or more lines starting on line ${metrics.duplicatedBlock.first} is repeated on line ${metrics.duplicatedBlock.second}.`, line: metrics.duplicatedBlock.second });
    }
    maintainability = scored('maintainability', evidence, 'From maintainability findings in the review, function length and repeated blocks.');
  }

  const categories = [efficiency, implementation, readability, maintainability];
  const missing = categories.filter((c) => c.status !== 'scored');
  if (missing.length) {
    return {
      rubricVersion: RUBRIC_VERSION,
      status: 'unavailable',
      overall: null,
      categories,
      reasons: groupReasons(missing),
      method: METHOD,
    };
  }

  if (!execution) reasons.push('The code was not run, so nothing about its behaviour on real input was observed.');
  else if (execution.status === 'internal_error') reasons.push('The execution service failed, so the run tells us nothing about the code.');
  const overall = round1(categories.reduce((s, c) => s + (c.score ?? 0) * c.weight, 0));
  return {
    rubricVersion: RUBRIC_VERSION,
    status: reasons.length ? 'provisional' : 'available',
    overall,
    categories,
    reasons,
    method: METHOD,
  };
}
