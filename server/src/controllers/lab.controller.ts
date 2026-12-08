import type { Request, Response } from 'express';
import { z } from 'zod';
import { authUserId } from '../middleware/auth.js';
import { runBenchmark, MAX_REPETITIONS as MAX_BENCH_REPS, MAX_SIZES } from '../services/benchmark/benchmark.js';
import { executionEnabled, getExecutionProvider, LANGUAGE_IDS, LIMITS } from '../services/execution/index.js';
import { explainCode, explainSelection } from '../services/intelligence/understanding.js';
import { compareVersions, MAX_REPETITIONS } from '../services/optimization/compare.js';
import { proposeAlternative } from '../services/optimization/propose.js';
import { basicProblems, inputContract, MAX_CASE_INPUT_BYTES } from '../services/testlab/contract.js';
import { generateCases, MAX_GENERATED_CASES } from '../services/testlab/generator.js';
import { MAX_RUN_CASES, runCases } from '../services/testlab/runner.js';
import { checkBenchmarkTarget, saveBenchmark } from '../services/versions/versions.service.js';
import { badRequest } from '../utils/errors.js';
import { log } from '../utils/logger.js';
import { validate } from '../utils/validate.js';

/**
 * Phase 4 lab endpoints: code understanding, the edge case lab, the optimization playground and
 * benchmarks. All behind requireAuth and per-user rate limits (routes/index.ts). Every payload is
 * validated here; every execution goes to the isolated provider; every AI reply is schema-checked
 * in its service.
 */

const bytes = (max: number, label: string) =>
  z.string().refine((s) => Buffer.byteLength(s, 'utf8') <= max, `${label} must be at most ${Math.round(max / 1024)} KB.`);
const language = z.enum(LANGUAGE_IDS, { message: `Language must be one of: ${LANGUAGE_IDS.join(', ')}.` });
const code = bytes(LIMITS.codeBytes, 'Code').refine((s) => s.trim().length > 0, 'Write or paste some code first.');
const line = z.number().int().min(1).max(100_000);

/* ---------------------------------------------------------------- understanding */

const understandBody = z.object({
  language,
  code,
  depth: z.enum(['standard', 'simple', 'technical']).default('standard'),
  focus: z
    .object({ lineStart: line, lineEnd: line, aspect: z.enum(['simple', 'technical', 'algorithm', 'data_structure']) })
    .optional(),
});

export async function understand(req: Request, res: Response) {
  const userId = authUserId(req);
  const input = validate(understandBody, req.body);
  const started = Date.now();
  if (input.focus) {
    const { explanation, cached } = await explainSelection(userId, input.language, input.code, { start: input.focus.lineStart, end: input.focus.lineEnd }, input.focus.aspect);
    log.info('understanding focus', { requestId: req.requestId, userId, stage: 'understand', durationMs: Date.now() - started, reused: cached });
    return res.json({ focus: explanation, cached });
  }
  const { explanation, cached } = await explainCode(userId, input.language, input.code, input.depth);
  log.info('understanding walkthrough', { requestId: req.requestId, userId, stage: 'understand', durationMs: Date.now() - started, reused: cached });
  res.json({ explanation, cached });
}

/* ---------------------------------------------------------------- edge case lab */

const generateBody = z.object({
  language,
  code,
  problem: z
    .object({
      statement: bytes(8 * 1024, 'Problem statement').optional(),
      inputFormat: bytes(2 * 1024, 'Input format').optional(),
      constraints: bytes(2 * 1024, 'Constraints').optional(),
    })
    .default({}),
  contract: inputContract.nullable().default(null),
  count: z.number().int().min(1).max(MAX_GENERATED_CASES).default(8),
  sampleStdin: bytes(LIMITS.stdinBytes, 'Input').default(''),
});

export async function generateTests(req: Request, res: Response) {
  const userId = authUserId(req);
  const input = validate(generateBody, req.body);
  const { suite, cached } = await generateCases(userId, input);
  res.json({ suite, cached });
}

const reference = z.object({ language, code: bytes(LIMITS.codeBytes, 'Reference code').refine((s) => s.trim().length > 0, 'The reference implementation is empty.') });

const runBody = z.object({
  language,
  code,
  cases: z
    .array(
      z.object({
        id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/, 'Case ids are 1 to 40 letters, digits, dashes or underscores.'),
        input: z.string(),
        expectedOutput: bytes(MAX_CASE_INPUT_BYTES, 'Expected output').nullable().default(null),
      }),
    )
    .min(1, 'Choose at least one test case.')
    .max(MAX_RUN_CASES, `Run at most ${MAX_RUN_CASES} cases at a time.`),
  reference: reference.nullable().default(null),
  comparison: z.enum(['lines', 'tokens', 'exact']).default('lines'),
  contract: inputContract.nullable().default(null),
});

export async function runTests(req: Request, res: Response) {
  const input = validate(runBody, req.body);
  const details: Record<string, string> = {};
  const ids = new Set<string>();
  input.cases.forEach((c, i) => {
    const problems = basicProblems(c.input);
    if (problems.length) details[`cases.${i}.input`] = problems[0];
    if (ids.has(c.id)) details[`cases.${i}.id`] = 'Case ids must be unique.';
    ids.add(c.id);
  });
  if (Object.keys(details).length) throw badRequest('Some test cases are invalid.', details);
  const provider = getExecutionProvider();
  const started = Date.now();
  const run = await runCases({ ...input, cases: input.cases.map((c) => ({ id: c.id, input: c.input.replace(/\r\n?/g, '\n'), expectedOutput: c.expectedOutput })) }, provider);
  log.info('test run', { requestId: req.requestId, userId: authUserId(req), stage: 'test_lab', durationMs: Date.now() - started, count: run.summary.total });
  res.json({ run });
}

/* ---------------------------------------------------------------- optimization playground */

const proposeBody = z.object({
  language,
  code,
  finding: z.object({
    source: z.enum(['ai_optimization', 'ai_issue', 'analyzer']),
    title: z.string().trim().min(1, 'The finding needs a title.').max(200),
    detail: z.string().max(2000).default(''),
    evidence: z.string().max(600).nullable().default(null),
    lineStart: line.nullable().default(null),
    lineEnd: line.nullable().default(null),
  }),
});

export async function propose(req: Request, res: Response) {
  const userId = authUserId(req);
  const input = validate(proposeBody, req.body);
  const { proposal, cached } = await proposeAlternative(userId, input.language, input.code, input.finding);
  res.json({ proposal, cached });
}

const compareBody = z.object({
  language,
  original: code,
  candidate: code,
  stdin: bytes(LIMITS.stdinBytes, 'Input').default(''),
  repetitions: z.number().int().min(1).max(MAX_REPETITIONS).default(3),
});

export async function compareAlternative(req: Request, res: Response) {
  const input = validate(compareBody, req.body);
  // without execution the comparison is still useful: both static estimates, with execution marked unavailable
  const provider = executionEnabled() ? getExecutionProvider() : null;
  const started = Date.now();
  const comparison = await compareVersions(provider, input);
  log.info('alternative compared', { requestId: req.requestId, userId: authUserId(req), stage: 'optimization', durationMs: Date.now() - started });
  res.json({ comparison });
}

/* ---------------------------------------------------------------- benchmarks */

const benchmarkBody = z.object({
  language,
  code,
  contract: inputContract,
  profile: z.enum(['random', 'sorted', 'reversed', 'duplicates', 'all_equal', 'value']),
  sizes: z.array(z.number().int().min(0)).min(1).max(MAX_SIZES, `Choose at most ${MAX_SIZES} sizes.`),
  repetitions: z.number().int().min(1).max(MAX_BENCH_REPS).default(3),
  seed: z.number().int().min(1).max(2 ** 31 - 1).optional(),
  versionId: z.string().regex(/^[a-f0-9]{24}$/i, 'That identifier is not valid.').optional(),
});

export async function benchmark(req: Request, res: Response) {
  const userId = authUserId(req);
  const input = validate(benchmarkBody, req.body);
  // saving to a version is checked before anything runs, so a mismatch never wastes executions
  if (input.versionId) await checkBenchmarkTarget(userId, input.versionId, input.language, input.code);
  const provider = getExecutionProvider();
  const started = Date.now();
  const result = await runBenchmark(provider, input);
  const savedId = input.versionId ? await saveBenchmark(userId, input.versionId, result) : null;
  log.info('benchmark', { requestId: req.requestId, userId, stage: 'benchmark', durationMs: Date.now() - started, count: result.points.length });
  res.json({ benchmark: result, savedId });
}
