import mongoose from 'mongoose';
import { AnalysisHistory } from '../../models/AnalysisHistory.js';
import { BenchmarkRun } from '../../models/BenchmarkRun.js';
import { CodeVersion } from '../../models/CodeVersion.js';
import { AppError, notFound } from '../../utils/errors.js';
import { sha256 } from '../../utils/userCache.js';
import { upgradeStoredReview } from '../ai/legacy.js';
import { finishedResultsFor } from '../analysis/pipeline.js';
import type { Benchmark } from '../benchmark/benchmark.js';
import { analyzeComplexity } from '../complexity/analyzer.js';
import type { LanguageId } from '../execution/languages.js';
import { assertObjectId } from '../history.service.js';
import { compareSnapshots, extractFindings, type BenchmarkSnapshot, type VersionComparison, type VersionSnapshot } from './compare.js';
import { summarizeDiff, type DiffSummary } from './summary.js';

/**
 * Saved code versions. Every query is scoped to the authenticated user: another user's id answers
 * exactly like an id that does not exist (404). Deleting a version removes only that version and the
 * benchmarks saved to it, never history entries.
 */

export const MAX_VERSIONS_PER_USER = 200;
export const MAX_BENCHMARKS_PER_VERSION = 5;

export interface CreateVersionInput {
  label: string;
  note: string;
  language: LanguageId;
  code: string;
  stdin: string;
  origin: 'editor' | 'playground' | 'history';
  /** One of the user's saved analyses (history) with exactly this code. */
  analysisId?: string;
  /** One of the user's finished in-memory analyses with exactly this code and input. */
  analysisJobId?: string;
}

const summaryFields = 'label note language origin createdAt updatedAt analysisId staticAnalysis.timeComplexity staticAnalysis.spaceComplexity execution.status score.overall score.rubricVersion aiReview.generatedAt codeHash';

function toSummary(d: Record<string, unknown> & { _id: unknown }) {
  const sa = d.staticAnalysis as { timeComplexity?: { value?: string; confidence?: string }; spaceComplexity?: { value?: string } } | null;
  return {
    id: String(d._id),
    label: d.label as string,
    note: d.note as string,
    language: d.language as LanguageId,
    origin: d.origin as string,
    createdAt: d.createdAt as Date,
    updatedAt: d.updatedAt as Date,
    analysisId: d.analysisId ? String(d.analysisId) : null,
    timeComplexity: sa?.timeComplexity?.value ?? null,
    timeConfidence: sa?.timeComplexity?.confidence ?? null,
    spaceComplexity: sa?.spaceComplexity?.value ?? null,
    executionStatus: (d.execution as { status?: string } | null)?.status ?? null,
    score: typeof (d.score as { overall?: unknown } | null)?.overall === 'number' ? ((d.score as { overall: number }).overall) : null,
    hasAiReview: Boolean((d.aiReview as { generatedAt?: string } | null)?.generatedAt),
  };
}

export async function createVersion(userId: string, input: CreateVersionInput) {
  if (input.analysisId && input.analysisJobId) throw new AppError(400, 'invalid_request', 'Link either a saved analysis or a recent one, not both.');
  const count = await CodeVersion.countDocuments({ userId });
  if (count >= MAX_VERSIONS_PER_USER) {
    throw new AppError(409, 'version_limit', `You have ${MAX_VERSIONS_PER_USER} saved versions, the most there can be. Delete some to save new ones.`);
  }
  // results are only ever the server's own: analyzer now, plus an analysis of exactly this code when linked
  let linked: { execution: unknown; aiReview: unknown; score: unknown; analysisId: string | null } = { execution: null, aiReview: null, score: null, analysisId: null };
  if (input.analysisId) {
    assertObjectId(input.analysisId);
    const h = await AnalysisHistory.findOne({ _id: input.analysisId, userId }).select('language sourceCode stdin execution aiReview score').lean();
    if (!h) throw notFound('That saved analysis was not found.');
    if (h.language !== input.language || h.sourceCode !== input.code) {
      throw new AppError(422, 'analysis_mismatch', 'That saved analysis is for different code, so it cannot be attached to this version.');
    }
    linked = { execution: h.stdin === input.stdin ? h.execution : null, aiReview: h.aiReview ? upgradeStoredReview(h.aiReview) : null, score: h.score, analysisId: input.analysisId };
  } else if (input.analysisJobId) {
    const r = finishedResultsFor(userId, input.analysisJobId, input.language, input.code, input.stdin);
    if (!r) throw new AppError(422, 'analysis_mismatch', 'That analysis is not available for this exact code and input (analyses are kept for 30 minutes). Save the version without it, or analyze again.');
    linked = { execution: r.execution, aiReview: r.aiReview, score: r.score, analysisId: null };
  }
  const doc = await CodeVersion.create({
    userId,
    label: input.label,
    note: input.note,
    language: input.language,
    sourceCode: input.code,
    codeHash: sha256(input.code),
    stdin: input.stdin,
    origin: input.origin,
    analysisId: linked.analysisId,
    staticAnalysis: analyzeComplexity(input.language, input.code),
    execution: linked.execution,
    aiReview: linked.aiReview,
    score: linked.score,
  });
  return toSummary(doc.toObject() as never);
}

export async function listVersions(userId: string, q: { limit: number; cursor?: string; language?: LanguageId }) {
  const filter: Record<string, unknown> = { userId };
  if (q.language) filter.language = q.language;
  if (q.cursor) {
    assertObjectId(q.cursor);
    const anchor = await CodeVersion.findOne({ _id: q.cursor, userId }).select('createdAt').lean();
    // trusted: operators built here from the stored anchor (sanitizeFilter is on)
    if (anchor) filter.$or = [{ createdAt: mongoose.trusted({ $lt: anchor.createdAt }) }, { createdAt: anchor.createdAt, _id: mongoose.trusted({ $lt: anchor._id }) }];
  }
  const docs = await CodeVersion.find(filter).sort({ createdAt: -1, _id: -1 }).limit(q.limit + 1).select(summaryFields).lean();
  const page = docs.slice(0, q.limit);
  return { versions: page.map((d) => toSummary(d as never)), nextCursor: docs.length > q.limit ? String(page[page.length - 1]._id) : null };
}

async function owned(userId: string, id: string) {
  assertObjectId(id);
  const doc = await CodeVersion.findOne({ _id: id, userId }).lean();
  if (!doc) throw notFound('That version was not found.');
  return doc;
}

function toBenchmarkSnapshot(b: Record<string, unknown> & { _id: unknown; createdAt?: Date }): BenchmarkSnapshot {
  return {
    id: String(b._id),
    contract: b.contract as Benchmark['contract'],
    profile: b.profile as Benchmark['profile'],
    seed: b.seed as number,
    sizes: b.sizes as number[],
    repetitions: b.repetitions as number,
    provider: b.provider as string,
    runtime: b.runtime as string,
    comparable: b.comparable as boolean,
    points: b.points as Benchmark['points'],
    measuredAt: (b.createdAt ?? new Date()).toISOString(),
  };
}

async function benchmarksOf(userId: string, versionId: string) {
  const docs = await BenchmarkRun.find({ userId, versionId }).sort({ createdAt: -1 }).limit(MAX_BENCHMARKS_PER_VERSION).lean();
  return docs.map((d) => toBenchmarkSnapshot(d as never));
}

export async function getVersion(userId: string, id: string) {
  const d = await owned(userId, id);
  return {
    ...toSummary(d as never),
    sourceCode: d.sourceCode,
    stdin: d.stdin,
    staticAnalysis: d.staticAnalysis,
    execution: d.execution,
    aiReview: d.aiReview ? upgradeStoredReview(d.aiReview) : null,
    score: d.score,
    benchmarks: await benchmarksOf(userId, String(d._id)),
  };
}

export async function updateVersion(userId: string, id: string, patch: { label?: string; note?: string }) {
  assertObjectId(id);
  const doc = await CodeVersion.findOneAndUpdate({ _id: id, userId }, { $set: patch }, { returnDocument: 'after', runValidators: true }).select(summaryFields).lean();
  if (!doc) throw notFound('That version was not found.');
  return toSummary(doc as never);
}

export async function deleteVersion(userId: string, id: string): Promise<void> {
  assertObjectId(id);
  const res = await CodeVersion.deleteOne({ _id: id, userId });
  if (res.deletedCount !== 1) throw notFound('That version was not found.');
  // only the benchmarks saved to this version; history entries are untouched
  await BenchmarkRun.deleteMany({ userId, versionId: id });
}

/** Saves a benchmark to one of the user's versions, only when it measured exactly that version's code. */
export async function saveBenchmark(userId: string, versionId: string, b: Benchmark): Promise<string> {
  assertObjectId(versionId);
  const v = await CodeVersion.findOne({ _id: versionId, userId }).select('codeHash language').lean();
  if (!v) throw notFound('That version was not found.');
  if (v.codeHash !== b.codeHash || v.language !== b.language) {
    throw new AppError(422, 'benchmark_mismatch', 'This benchmark measured different code from that version, so it was not saved to it.');
  }
  if (!b.provider || !b.runtime) throw new AppError(422, 'benchmark_incomplete', 'This benchmark has no measurements to save.');
  const doc = await BenchmarkRun.create({
    userId,
    versionId,
    language: b.language,
    codeHash: b.codeHash,
    contract: b.contract,
    profile: b.profile,
    seed: b.seed,
    sizes: b.sizes,
    repetitions: b.repetitions,
    provider: b.provider,
    runtime: b.runtime,
    points: b.points,
    comparable: b.comparable,
  });
  // keep only the newest few per version
  const old = await BenchmarkRun.find({ userId, versionId }).sort({ createdAt: -1 }).skip(MAX_BENCHMARKS_PER_VERSION).select('_id').lean();
  if (old.length) await BenchmarkRun.deleteMany({ userId, _id: mongoose.trusted({ $in: old.map((o) => o._id) }) });
  return String(doc._id);
}

function snapshot(d: Record<string, unknown> & { _id: unknown }): VersionSnapshot {
  return {
    id: String(d._id),
    label: d.label as string,
    createdAt: (d.createdAt as Date).toISOString(),
    language: d.language as string,
    sourceCode: d.sourceCode as string,
    stdin: (d.stdin as string) ?? '',
    staticAnalysis: d.staticAnalysis as VersionSnapshot['staticAnalysis'],
    execution: d.execution as VersionSnapshot['execution'],
    aiReview: d.aiReview ? (upgradeStoredReview(d.aiReview) as VersionSnapshot['aiReview']) : null,
    score: d.score as VersionSnapshot['score'],
  };
}

export async function compareSavedVersions(
  userId: string,
  baseId: string,
  targetId: string,
  summarize: boolean,
  /** Called right before the AI summary's request (the AI rate limits); a rejection fails only the summary. */
  beforeSummary: () => Promise<void> = async () => {},
): Promise<{ comparison: VersionComparison; summary: { status: 'not_requested' | 'completed' | 'failed'; data: DiffSummary | null; error: { code: string; message: string } | null } }> {
  if (baseId === targetId) throw new AppError(400, 'invalid_request', 'Choose two different versions to compare.');
  const [a, b] = await Promise.all([owned(userId, baseId), owned(userId, targetId)]);
  if (a.language !== b.language) throw new AppError(422, 'language_mismatch', 'Only versions in the same language can be compared.');
  const base = snapshot(a as never);
  const target = snapshot(b as never);
  // earlier versions (older than the base, same language) let a finding that comes back be recognised
  const earlier = await CodeVersion.find({ userId, language: a.language, createdAt: mongoose.trusted({ $lt: a.createdAt }) })
    .sort({ createdAt: -1 })
    .limit(20)
    .select('staticAnalysis.observations aiReview.issues aiReview.optimizations')
    .lean();
  const [bb, tb] = await Promise.all([benchmarksOf(userId, String(a._id)), benchmarksOf(userId, String(b._id))]);
  const comparison = compareSnapshots(base, target, { base: bb, target: tb }, earlier.flatMap((e) => extractFindings(e as never)));

  if (!summarize) return { comparison, summary: { status: 'not_requested', data: null, error: null } };
  if (comparison.diff.tooLarge) {
    return { comparison, summary: { status: 'failed', data: null, error: { code: 'diff_too_large', message: 'The two versions differ too much to diff and summarise.' } } };
  }
  try {
    return { comparison, summary: { status: 'completed', data: await summarizeDiff(a.language as LanguageId, comparison.diff.hunks, beforeSummary), error: null } };
  } catch (err) {
    if (err instanceof AppError) return { comparison, summary: { status: 'failed', data: null, error: { code: err.code, message: err.message } } };
    throw err;
  }
}

/** Before a benchmark runs: the version must be the user's and hold exactly this code. */
export async function checkBenchmarkTarget(userId: string, versionId: string, language: LanguageId, code: string): Promise<void> {
  assertObjectId(versionId);
  const v = await CodeVersion.findOne({ _id: versionId, userId }).select('codeHash language').lean();
  if (!v) throw notFound('That version was not found.');
  if (v.codeHash !== sha256(code) || v.language !== language) {
    throw new AppError(422, 'benchmark_mismatch', 'The code in the editor is not the code saved in that version. Open the version first, or benchmark without saving.');
  }
}
