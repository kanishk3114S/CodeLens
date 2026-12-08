import type { Request, Response } from 'express';
import { z } from 'zod';
import { authUserId } from '../middleware/auth.js';
import { executionEnabled, getExecutionProvider, LANGUAGE_IDS, LANGUAGES, LIMITS } from '../services/execution/index.js';
import { analyzeComplexity } from '../services/complexity/analyzer.js';
import { aiEnabled, reviewCode } from '../services/ai/index.js';
import { recordResult } from '../services/history.service.js';
import { validate } from '../utils/validate.js';
import { AppError } from '../utils/errors.js';

const bytes = (max: number, label: string) =>
  z.string().refine((s) => Buffer.byteLength(s, 'utf8') <= max, `${label} must be at most ${Math.round(max / 1024)} KB.`);

const submission = z.object({
  language: z.enum(LANGUAGE_IDS, { message: `Language must be one of: ${LANGUAGE_IDS.join(', ')}.` }),
  code: bytes(LIMITS.codeBytes, 'Code').refine((s) => s.trim().length > 0, 'Write or paste some code first.'),
  stdin: bytes(LIMITS.stdinBytes, 'Input').default(''),
  save: z.boolean().default(false),
  sessionId: z.string().optional(),
});

/** Public: which languages exist, and whether execution and AI review are configured. */
export async function capabilities(_req: Request, res: Response) {
  let languages = LANGUAGE_IDS.map((id) => ({ id, label: LANGUAGES[id].label, runtime: LANGUAGES[id].runtime, executable: false }));
  let executionStatus: 'ready' | 'unconfigured' | 'unavailable' = 'unconfigured';
  if (executionEnabled()) {
    try {
      const provided = await getExecutionProvider().languages();
      languages = languages.map((l) => ({ ...l, executable: provided.find((p) => p.id === l.id)?.enabled ?? false }));
      executionStatus = 'ready';
    } catch {
      executionStatus = 'unavailable';
    }
  }
  res.json({
    languages,
    execution: { status: executionStatus, limits: { cpuTimeSeconds: LIMITS.cpuTimeSeconds, memoryKb: LIMITS.memoryKb } },
    ai: { status: aiEnabled() ? 'ready' : 'unconfigured' },
    complexity: { status: 'ready' },
    scoring: { status: 'unavailable', reason: 'No scoring rubric is implemented yet, so no score is shown.' },
  });
}

export async function execute(req: Request, res: Response) {
  const input = validate(submission, req.body);
  const result = await getExecutionProvider().run(input);
  const sessionId = input.save ? await recordResult(authUserId(req), input.sessionId, input, 'execution', result) : null;
  res.json({ execution: result, sessionId });
}

export async function complexity(req: Request, res: Response) {
  const input = validate(submission, req.body);
  const result = analyzeComplexity(input.language, input.code);
  const sessionId = input.save ? await recordResult(authUserId(req), input.sessionId, input, 'staticAnalysis', result) : null;
  res.json({ complexity: result, sessionId });
}

export async function aiReview(req: Request, res: Response) {
  const input = validate(submission, req.body);
  if (!aiEnabled()) {
    throw new AppError(503, 'ai_unconfigured', 'AI review is not configured on this server. Set AI_PROVIDER and AI_API_KEY to enable it.');
  }
  // The AI receives the server's own complexity evidence, never figures supplied by the client.
  const evidence = analyzeComplexity(input.language, input.code);
  const review = await reviewCode(input.language, input.code, evidence);
  const sessionId = input.save ? await recordResult(authUserId(req), input.sessionId, input, 'aiReview', review) : null;
  res.json({ aiReview: review, sessionId });
}
