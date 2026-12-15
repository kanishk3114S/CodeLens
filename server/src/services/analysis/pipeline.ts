import { createHash, randomUUID } from 'node:crypto';
import { aiEnabled, reviewCode, type AiReview } from '../ai/index.js';
import { analyzeComplexity, type ComplexityResult } from '../complexity/analyzer.js';
import { executionEnabled, getExecutionProvider, type ExecutionResult, type LanguageId } from '../execution/index.js';
import { saveAnalysis } from '../history.service.js';
import { computeScore, type ScoreReport } from '../scoring/rubric.js';
import { AppError } from '../../utils/errors.js';
import { log } from '../../utils/logger.js';

/**
 * The analysis pipeline behind "Analyze": execution and static analysis run concurrently, the AI
 * review then reads both, the scoring rubric combines them, and the report is saved to history only
 * when the user asked. Each stage succeeds or fails on its own, so a failure in one never hides the
 * results of the others.
 *
 * Jobs live in this process's memory, not in MongoDB: the client submits, gets an id back at once and
 * polls it. Source code is held only while the job runs and is dropped when it finishes; it reaches
 * the database only through an explicit "Save to history". Finished jobs are forgotten after
 * JOB_TTL_MS. Because the store is per-process, the API must run as a single instance (or with sticky
 * routing) for polling to find its job.
 */

export type StageStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
export type AnalysisStatus = 'queued' | 'running' | 'completed' | 'partial' | 'failed';

export interface Stage<T> {
  status: StageStatus;
  data: T | null;
  /** Why the stage failed or was skipped: a stable code and a message that is safe to show. */
  error: { code: string; message: string } | null;
}

export interface AnalysisInput {
  language: LanguageId;
  code: string;
  stdin: string;
  save: boolean;
  sessionId?: string;
}

interface Job {
  id: string;
  userId: string;
  /** The request that started the job, for correlating logs. */
  requestId: string | undefined;
  /** The client's Idempotency-Key, when it sent one. */
  idempotencyKey: string | null;
  fingerprint: string;
  /** sha256 of language, code and stdin only: lets a saved version prove it holds this job's exact code. */
  contentHash: string;
  status: AnalysisStatus;
  language: LanguageId;
  input: AnalysisInput | null;
  stages: { execution: Stage<ExecutionResult>; complexity: Stage<ComplexityResult>; ai: Stage<AiReview> };
  score: ScoreReport | null;
  history: { requested: boolean; status: 'not_requested' | 'pending' | 'saved' | 'failed'; sessionId: string | null; error: string | null };
  createdAt: number;
  updatedAt: number;
  finishedAt: number | null;
}

export type PublicAnalysis = ReturnType<typeof toPublic>;

export const JOB_TTL_MS = 30 * 60_000;
const MAX_JOBS = 1000;
const MAX_ACTIVE_PER_USER = 2;

const jobs = new Map<string, Job>();
const isActive = (j: Job) => j.status === 'queued' || j.status === 'running';
let draining = false;

/** How many analyses are queued or running in this process. */
export const activeAnalysisCount = (): number => [...jobs.values()].filter(isActive).length;

/**
 * Graceful shutdown: refuses new analyses from now on and resolves once every running one has
 * finished (and saved, when it was asked to), or once `timeoutMs` has passed. Resolves to the number
 * still running at that point, which the caller logs; it never rejects.
 */
export async function drainAnalyses(timeoutMs: number): Promise<number> {
  draining = true;
  const until = Date.now() + timeoutMs;
  for (;;) {
    const active = activeAnalysisCount();
    if (active === 0 || Date.now() >= until) return active;
    await new Promise((r) => setTimeout(r, 25));
  }
}

/** Tests only: accept analyses again after a drain. */
export function resumeAnalysesForTests(): void {
  draining = false;
}

function purge(now = Date.now()) {
  for (const [id, j] of jobs) if (j.finishedAt !== null && now - j.finishedAt > JOB_TTL_MS) jobs.delete(id);
  // still too many: drop the oldest finished ones
  if (jobs.size > MAX_JOBS) {
    const finished = [...jobs.values()].filter((j) => !isActive(j)).sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
    for (const j of finished.slice(0, jobs.size - MAX_JOBS)) jobs.delete(j.id);
  }
}
setInterval(purge, 60_000).unref();

const pending = <T>(): Stage<T> => ({ status: 'pending', data: null, error: null });

function fingerprint(userId: string, input: AnalysisInput): string {
  return createHash('sha256')
    .update(JSON.stringify([userId, input.language, input.save, input.sessionId ?? '', input.code, input.stdin]))
    .digest('hex');
}

/**
 * Starts an analysis, or returns the one already running for exactly the same submission (a double
 * click or a retried request), so the same code is never executed or reviewed twice at once.
 */
export function startAnalysis(
  userId: string,
  input: AnalysisInput,
  opts: { requestId?: string; idempotencyKey?: string } = {},
): { job: PublicAnalysis; reused: boolean } {
  purge();
  if (draining) throw new AppError(503, 'shutting_down', 'The server is restarting. Please try again in a moment.');
  const { requestId } = opts;
  const idempotencyKey = opts.idempotencyKey ?? null;
  const fp = fingerprint(userId, input);
  // A retried request with the same Idempotency-Key gets the original job back, finished or not, for
  // as long as the job is remembered; the same key with a different submission is a client bug.
  if (idempotencyKey) {
    for (const j of jobs.values()) {
      if (j.userId !== userId || j.idempotencyKey !== idempotencyKey) continue;
      if (j.fingerprint !== fp) {
        throw new AppError(422, 'idempotency_key_reused', 'This Idempotency-Key was already used for a different submission.');
      }
      log.info('analysis reused', { requestId, analysisId: j.id, userId, reused: true });
      return { job: toPublic(j), reused: true };
    }
  }
  for (const j of jobs.values()) {
    if (j.userId === userId && j.fingerprint === fp && isActive(j)) {
      log.info('analysis reused', { requestId, analysisId: j.id, userId, reused: true });
      return { job: toPublic(j), reused: true };
    }
  }
  const active = [...jobs.values()].filter((j) => j.userId === userId && isActive(j)).length;
  if (active >= MAX_ACTIVE_PER_USER) {
    throw new AppError(429, 'analysis_busy', 'You already have analyses running. Wait for them to finish, then try again.');
  }
  if (jobs.size >= MAX_JOBS) throw new AppError(503, 'analysis_capacity', 'The server is busy with other analyses. Please try again in a minute.');

  const now = Date.now();
  const job: Job = {
    id: randomUUID(),
    userId,
    requestId,
    idempotencyKey,
    fingerprint: fp,
    contentHash: contentHash(input.language, input.code, input.stdin),
    status: 'queued',
    language: input.language,
    input,
    stages: { execution: pending(), complexity: pending(), ai: pending() },
    score: null,
    history: { requested: input.save, status: input.save ? 'pending' : 'not_requested', sessionId: null, error: null },
    createdAt: now,
    updatedAt: now,
    finishedAt: null,
  };
  jobs.set(job.id, job);
  log.info('analysis started', { requestId, analysisId: job.id, userId, language: input.language });
  void run(job);
  return { job: toPublic(job), reused: false };
}

/** The identity of a submission's content, independent of who sent it or whether it was saved. */
export function contentHash(language: string, code: string, stdin: string): string {
  return createHash('sha256').update(JSON.stringify([language, code, stdin])).digest('hex');
}

/**
 * A finished job's results, for the caller only, when it was run on exactly this content. Used to attach
 * an analysis to a saved version without trusting results sent by the client.
 */
export function finishedResultsFor(userId: string, id: string, language: string, code: string, stdin: string) {
  const j = jobs.get(id);
  if (!j || j.userId !== userId || isActive(j)) return null;
  if (j.contentHash !== contentHash(language, code, stdin)) return null;
  return {
    status: j.status,
    execution: j.stages.execution.data,
    staticAnalysis: j.stages.complexity.data,
    aiReview: j.stages.ai.data,
    score: j.score,
  };
}

/** The caller's own job; another user's id answers exactly like an unknown one. */
export function getAnalysis(userId: string, id: string): PublicAnalysis | null {
  const j = jobs.get(id);
  return j && j.userId === userId ? toPublic(j) : null;
}

/** Resolves when the job has finished (tests and graceful shutdown); never rejects. */
export async function waitForAnalysis(id: string, timeoutMs = 30_000): Promise<void> {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const j = jobs.get(id);
    if (!j || !isActive(j)) return;
    await new Promise((r) => setTimeout(r, 10));
  }
}

function toPublic(j: Job) {
  return {
    id: j.id,
    status: j.status,
    language: j.language,
    stages: j.stages,
    score: j.score,
    history: j.history,
    createdAt: new Date(j.createdAt).toISOString(),
    updatedAt: new Date(j.updatedAt).toISOString(),
    finishedAt: j.finishedAt ? new Date(j.finishedAt).toISOString() : null,
  };
}

const errorOf = (err: unknown, j?: Job, stage?: string): { code: string; message: string } => {
  if (err instanceof AppError) return { code: err.code, message: err.message };
  log.error('analysis stage crashed', { requestId: j?.requestId, analysisId: j?.id, userId: j?.userId, stage, category: 'internal_error', error: err });
  return { code: 'internal_error', message: 'This part of the analysis failed on our side. The rest of the report is unaffected.' };
};

function touch(j: Job) {
  j.updatedAt = Date.now();
}

/** One log line per finished stage: its outcome, how long it took, and the failure category if any. */
function logStage(j: Job, stage: string, s: Stage<unknown>, startedAt: number) {
  const fields = { requestId: j.requestId, analysisId: j.id, userId: j.userId, stage, status: s.status, durationMs: Date.now() - startedAt, category: s.error?.code };
  if (s.status === 'failed') log.warn('analysis stage', fields);
  else log.info('analysis stage', fields);
}

async function runExecution(j: Job, input: AnalysisInput) {
  const stage = j.stages.execution;
  const started = Date.now();
  if (!executionEnabled()) {
    Object.assign(stage, { status: 'skipped', error: { code: 'execution_unconfigured', message: 'Code execution is not configured on this server, so the code was not run.' } });
    logStage(j, 'execution', stage, started);
    return touch(j);
  }
  stage.status = 'running';
  touch(j);
  try {
    stage.data = await getExecutionProvider().run(input);
    stage.status = 'completed';
  } catch (err) {
    const e = errorOf(err, j, 'execution');
    stage.error = e;
    // a language the provider does not offer is not a failure of the run, just a run that cannot happen
    stage.status = e.code === 'language_unavailable' ? 'skipped' : 'failed';
  }
  logStage(j, 'execution', stage, started);
  touch(j);
}

function runComplexity(j: Job, input: AnalysisInput) {
  const stage = j.stages.complexity;
  const started = Date.now();
  stage.status = 'running';
  try {
    stage.data = analyzeComplexity(input.language, input.code);
    stage.status = 'completed';
  } catch (err) {
    stage.error = errorOf(err, j, 'complexity');
    stage.status = 'failed';
  }
  logStage(j, 'complexity', stage, started);
  touch(j);
}

async function runAi(j: Job, input: AnalysisInput) {
  const stage = j.stages.ai;
  const started = Date.now();
  if (!aiEnabled()) {
    Object.assign(stage, { status: 'skipped', error: { code: 'ai_unconfigured', message: 'AI review is not configured on this server.' } });
    logStage(j, 'ai', stage, started);
    return touch(j);
  }
  const complexity = j.stages.complexity.data;
  if (!complexity) {
    Object.assign(stage, { status: 'skipped', error: { code: 'ai_needs_analysis', message: 'The AI review needs the complexity analysis as evidence, and that failed.' } });
    logStage(j, 'ai', stage, started);
    return touch(j);
  }
  stage.status = 'running';
  touch(j);
  try {
    stage.data = await reviewCode(input.language, input.code, { complexity, execution: j.stages.execution.data });
    stage.status = 'completed';
  } catch (err) {
    stage.error = errorOf(err, j, 'ai');
    stage.status = 'failed';
  }
  logStage(j, 'ai', stage, started);
  touch(j);
}

export function overallStatus(stages: Job['stages']): 'completed' | 'partial' | 'failed' {
  const done = (s: Stage<unknown>) => s.status === 'completed';
  if (done(stages.execution) && done(stages.complexity) && done(stages.ai)) return 'completed';
  if (!done(stages.execution) && !done(stages.complexity) && !done(stages.ai)) return 'failed';
  return 'partial';
}

async function run(j: Job) {
  const input = j.input!;
  try {
    j.status = 'running';
    touch(j);
    // the analyzer is synchronous and fast; the run waits on the provider, so they overlap
    const execution = runExecution(j, input);
    runComplexity(j, input);
    await execution;
    await runAi(j, input);

    try {
      j.score = computeScore({
        language: input.language,
        code: input.code,
        complexity: j.stages.complexity.data,
        execution: j.stages.execution.data,
        ai: j.stages.ai.data,
      });
    } catch (err) {
      log.error('scoring crashed', { requestId: j.requestId, analysisId: j.id, userId: j.userId, stage: 'score', category: 'internal_error', error: err });
      j.score = null;
    }
    const outcome = overallStatus(j.stages);

    if (input.save) {
      try {
        j.history.sessionId = await saveAnalysis(j.userId, input.sessionId, input, {
          execution: j.stages.execution.data,
          staticAnalysis: j.stages.complexity.data,
          aiReview: j.stages.ai.data,
          score: j.score,
          analysisStatus: outcome,
          stageSummary: {
            execution: { status: j.stages.execution.status, error: j.stages.execution.error },
            complexity: { status: j.stages.complexity.status, error: j.stages.complexity.error },
            ai: { status: j.stages.ai.status, error: j.stages.ai.error },
          },
        });
        j.history.status = 'saved';
      } catch (err) {
        const e = errorOf(err, j, 'history');
        log.warn('analysis not saved', { requestId: j.requestId, analysisId: j.id, userId: j.userId, stage: 'history', category: e.code });
        j.history.status = 'failed';
        j.history.error =
          e.code === 'not_found'
            ? 'The analysis finished, but the saved session it should update no longer exists, so it was not saved.'
            : 'The analysis finished, but saving it to history failed. The report below is complete.';
      }
    }
    j.status = outcome;
  } catch (err) {
    // nothing above should throw, but a job must never be left running forever
    log.error('analysis pipeline crashed', { requestId: j.requestId, analysisId: j.id, userId: j.userId, category: 'internal_error', error: err });
    j.status = overallStatus(j.stages);
  } finally {
    j.input = null; // the source code is not kept once the job is done
    j.finishedAt = Date.now();
    touch(j);
    log.info('analysis finished', { requestId: j.requestId, analysisId: j.id, userId: j.userId, status: j.status, durationMs: j.finishedAt - j.createdAt });
  }
}
