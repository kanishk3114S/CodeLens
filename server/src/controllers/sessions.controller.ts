import type { Request, Response } from 'express';
import { z } from 'zod';
import mongoose from 'mongoose';
import { authUserId } from '../middleware/auth.js';
import { AnalysisHistory } from '../models/AnalysisHistory.js';
import { LANGUAGE_IDS } from '../services/execution/index.js';
import { assertObjectId } from '../services/history.service.js';
import { notFound } from '../utils/errors.js';
import { upgradeStoredReview } from '../services/ai/legacy.js';
import { validate } from '../utils/validate.js';

const listQuery = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: z.string().optional(),
  language: z.enum(LANGUAGE_IDS).optional(),
});

/** The caller's sessions, newest first, summary fields only; `cursor` is the last id of the previous page. */
export async function list(req: Request, res: Response) {
  const userId = authUserId(req);
  const q = validate(listQuery, req.query);
  const filter: Record<string, unknown> = { userId };
  if (q.language) filter.language = q.language;
  if (q.cursor) {
    assertObjectId(q.cursor);
    const anchor = await AnalysisHistory.findOne({ _id: q.cursor, userId }).select('createdAt').lean();
    if (anchor) {
      // trusted: the operators are built here from the stored anchor, not taken from the request (sanitizeFilter is on)
      filter.$or = [{ createdAt: mongoose.trusted({ $lt: anchor.createdAt }) }, { createdAt: anchor.createdAt, _id: mongoose.trusted({ $lt: anchor._id }) }];
    }
  }
  const docs = await AnalysisHistory.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(q.limit + 1)
    .select('title language createdAt updatedAt analysisStatus execution.status staticAnalysis.timeComplexity.value aiReview.generatedAt score.overall score.status')
    .lean();
  const page = docs.slice(0, q.limit);
  res.json({
    sessions: page.map((d) => ({
      id: String(d._id),
      title: d.title,
      language: d.language,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
      executionStatus: (d.execution as { status?: string } | null)?.status ?? null,
      timeComplexity: (d.staticAnalysis as { timeComplexity?: { value?: string } } | null)?.timeComplexity?.value ?? null,
      hasAiReview: Boolean((d.aiReview as { generatedAt?: string } | null)?.generatedAt),
      analysisStatus: d.analysisStatus ?? null,
      score: scoreSummary(d.score),
    })),
    nextCursor: docs.length > q.limit ? String(page[page.length - 1]._id) : null,
  });
}

function scoreSummary(raw: unknown): { overall: number | null; status: string } | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as { overall?: unknown; status?: unknown };
  return { overall: typeof s.overall === 'number' ? s.overall : null, status: typeof s.status === 'string' ? s.status : 'unavailable' };
}

async function findOwned(req: Request) {
  const id = String(req.params.id);
  assertObjectId(id);
  // Another user's session answers exactly like a missing one (404), so ids reveal nothing.
  const doc = await AnalysisHistory.findOne({ _id: id, userId: authUserId(req) });
  if (!doc) throw notFound('That saved session was not found.');
  return doc;
}

export async function get(req: Request, res: Response) {
  const d = await findOwned(req);
  res.json({
    session: {
      id: d.id as string,
      title: d.title,
      language: d.language,
      sourceCode: d.sourceCode,
      stdin: d.stdin,
      execution: d.execution,
      staticAnalysis: d.staticAnalysis,
      aiReview: upgradeStoredReview(d.aiReview),
      score: d.score ?? null,
      analysisStatus: d.analysisStatus ?? null,
      stageSummary: d.stageSummary ?? null,
      createdAt: d.createdAt,
      updatedAt: d.updatedAt,
    },
  });
}

const renameBody = z.object({ title: z.string().trim().min(1, 'Enter a title.').max(120, 'Use 120 characters or fewer.') });

export async function rename(req: Request, res: Response) {
  const { title } = validate(renameBody, req.body);
  const d = await findOwned(req);
  d.title = title;
  await d.save();
  res.json({ session: { id: d.id as string, title: d.title } });
}

export async function remove(req: Request, res: Response) {
  const d = await findOwned(req);
  await d.deleteOne();
  res.status(204).end();
}
