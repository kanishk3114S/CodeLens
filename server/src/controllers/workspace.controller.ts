import type { Request, Response } from 'express';
import { z } from 'zod';
import { authUserId } from '../middleware/auth.js';
import { executionEnabled, getExecutionProvider, LANGUAGE_IDS, LANGUAGES, LIMITS } from '../services/execution/index.js';
import { analyzeComplexity } from '../services/complexity/analyzer.js';
import { aiEnabled, reviewCode } from '../services/ai/index.js';
import { recordResult } from '../services/history.service.js';
import { getAnalysis, startAnalysis } from '../services/analysis/pipeline.js';
import { RUBRIC_VERSION } from '../services/scoring/rubric.js';
import { MAX_RUN_CASES } from '../services/testlab/runner.js';
import { MAX_CASE_INPUT_BYTES } from '../services/testlab/contract.js';
import { MAX_REPETITIONS as MAX_BENCH_REPS, MAX_SIZES } from '../services/benchmark/benchmark.js';
import { MAX_REPETITIONS as MAX_COMPARE_REPS } from '../services/optimization/compare.js';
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
    scoring: {
      status: 'ready',
      rubricVersion: RUBRIC_VERSION,
      note: 'Scores come from a fixed rubric over the analysis evidence. Without the AI review the score is unavailable.',
    },
    // Phase 4 lab: each feature is ready only when the service it needs is configured
    lab: {
      understanding: aiEnabled() ? 'ready' : 'unconfigured',
      testGeneration: aiEnabled() ? 'ready' : 'unconfigured',
      testRuns: executionStatus === 'ready' ? 'ready' : executionStatus,
      optimization: aiEnabled() ? 'ready' : 'unconfigured',
      benchmarks: executionStatus === 'ready' ? 'ready' : executionStatus,
      versions: 'ready',
      limits: { testCases: MAX_RUN_CASES, caseInputBytes: MAX_CASE_INPUT_BYTES, benchmarkSizes: MAX_SIZES, benchmarkRepetitions: MAX_BENCH_REPS, comparisonRepetitions: MAX_COMPARE_REPS },
    },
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
  const review = await reviewCode(input.language, input.code, { complexity: evidence, execution: null });
  const sessionId = input.save ? await recordResult(authUserId(req), input.sessionId, input, 'aiReview', review) : null;
  res.json({ aiReview: review, sessionId });
}

/** Starts the full pipeline. 202 with the job; the client polls GET /analysis/:id until it finishes. */
export async function startFullAnalysis(req: Request, res: Response) {
  const input = validate(submission, req.body);
  if (input.sessionId !== undefined && !input.save) throw new AppError(400, 'invalid_request', 'A session can only be updated when saving is on.');
  if (input.sessionId !== undefined && !/^[a-f0-9]{24}$/i.test(input.sessionId)) throw new AppError(400, 'invalid_id', 'That identifier is not valid.');
  const key = req.get('idempotency-key');
  if (key !== undefined && !/^[A-Za-z0-9_-]{8,128}$/.test(key)) {
    throw new AppError(400, 'invalid_idempotency_key', 'Idempotency-Key must be 8 to 128 letters, digits, dashes or underscores.');
  }
  const { job, reused } = startAnalysis(authUserId(req), input, { requestId: req.requestId, idempotencyKey: key });
  res.status(reused ? 200 : 202).json({ analysis: job });
}

const JOB_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function getFullAnalysis(req: Request, res: Response) {
  const id = String(req.params.id);
  if (!JOB_ID.test(id)) throw new AppError(400, 'invalid_id', 'That identifier is not valid.');
  const job = getAnalysis(authUserId(req), id);
  if (!job) throw new AppError(404, 'not_found', 'That analysis was not found. Finished analyses are kept for 30 minutes.');
  res.set('Cache-Control', 'no-store').json({ analysis: job });
}
