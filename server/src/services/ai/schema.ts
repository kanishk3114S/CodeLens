import { z } from 'zod';

/**
 * What the model must return (sent as the structured-output schema). Kept free of length keywords,
 * which structured outputs do not accept; lengths are clamped after validation instead (index.ts).
 * There is deliberately no field for a score, a Big-O value, or execution output: the model cannot
 * produce or override those.
 */
const confidence = z.enum(['high', 'medium', 'low']);
const lines = { lineStart: z.number().int().nullable(), lineEnd: z.number().int().nullable() };

export const aiReviewOutput = z.object({
  summary: z.string(),
  alreadyEfficient: z.boolean(),
  efficiencyVerdict: z.string(),
  strengths: z.array(z.string()),
  issues: z.array(
    z.object({
      category: z.enum(['readability', 'maintainability', 'implementation']),
      severity: z.enum(['high', 'medium', 'low']),
      title: z.string(),
      description: z.string(),
      /** A short excerpt copied verbatim from the program, or an empty string for a general observation. */
      evidence: z.string(),
      recommendation: z.string(),
      ...lines,
    }),
  ),
  patterns: z.array(
    z.object({
      name: z.string(),
      status: z.enum(['used', 'could_apply']),
      evidence: z.string(),
      explanation: z.string(),
      whenApplicable: z.string(),
      tradeoffs: z.string(),
      ...lines,
      confidence,
    }),
  ),
  optimizations: z.array(
    z.object({
      title: z.string(),
      kind: z.enum(['asymptotic', 'constant_factor', 'memory']),
      priority: z.enum(['high', 'medium', 'low']),
      issue: z.string(),
      whyItMatters: z.string(),
      suggestion: z.string(),
      tradeoffs: z.string(),
      exampleCode: z.string().nullable(),
      ...lines,
      confidence,
    }),
  ),
  /** When the model believes the deterministic estimate is wrong: shown beside it, never replacing it. */
  complexityDisagreement: z.string().nullable(),
  nextSteps: z.array(z.string()),
  limitations: z.array(z.string()),
});

export type AiReviewOutput = z.infer<typeof aiReviewOutput>;
