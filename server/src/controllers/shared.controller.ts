import type { Request, Response } from 'express';
import { AnalysisHistory } from '../models/AnalysisHistory.js';
import { upgradeStoredReview } from '../services/ai/legacy.js';
import { hashShareToken, SHARE_TOKEN } from '../services/share.service.js';
import { notFound } from '../utils/errors.js';

/**
 * A shared session, for anyone with its link: a read-only snapshot of the code, its input and the
 * results the server stored. It never includes the owner, their email or any internal id. A malformed,
 * unknown or revoked token all answer the same 404.
 */
export async function get(req: Request, res: Response) {
  const token = String(req.params.token);
  const missing = () => notFound('This shared link does not exist or its owner turned it off.');
  if (!SHARE_TOKEN.test(token)) throw missing();
  const d = await AnalysisHistory.findOne({ shareTokenHash: hashShareToken(token) })
    .select('title language sourceCode stdin execution staticAnalysis aiReview score analysisStatus stageSummary createdAt sharedAt')
    .lean();
  if (!d) throw missing();
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex, nofollow');
  res.json({
    snapshot: {
      title: d.title,
      language: d.language,
      sourceCode: d.sourceCode,
      stdin: d.stdin,
      execution: d.execution ?? null,
      staticAnalysis: d.staticAnalysis ?? null,
      aiReview: upgradeStoredReview(d.aiReview),
      score: d.score ?? null,
      analysisStatus: d.analysisStatus ?? null,
      stageSummary: d.stageSummary ?? null,
      createdAt: d.createdAt,
      sharedAt: d.sharedAt,
    },
  });
}
