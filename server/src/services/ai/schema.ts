import { z } from 'zod';

const confidence = z.enum(['high', 'medium', 'low']);
const finding = z.object({
  category: z.enum(['readability', 'maintainability', 'implementation']),
  title: z.string(),
  detail: z.string(),
  lineStart: z.number().int().nullable(),
  lineEnd: z.number().int().nullable(),
});

/** What the model must return (sent as the structured-output schema; kept free of length keywords). */
export const aiReviewOutput = z.object({
  summary: z.string(),
  alreadyEfficient: z.boolean(),
  efficiencyVerdict: z.string(),
  codeQuality: z.array(finding),
  optimizations: z.array(
    z.object({
      title: z.string(),
      priority: z.enum(['high', 'medium', 'low']),
      evidence: z.string(),
      recommendation: z.string(),
      tradeoffs: z.string(),
      lineStart: z.number().int().nullable(),
      lineEnd: z.number().int().nullable(),
      confidence,
    }),
  ),
  patterns: z.array(
    z.object({
      name: z.string(),
      status: z.enum(['used', 'could_apply']),
      why: z.string(),
      limitations: z.string(),
      confidence,
    }),
  ),
  nextSteps: z.array(z.string()),
  limitations: z.array(z.string()),
});

export type AiReviewOutput = z.infer<typeof aiReviewOutput>;
