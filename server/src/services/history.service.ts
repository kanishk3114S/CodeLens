import { isValidObjectId } from 'mongoose';
import { AnalysisHistory } from '../models/AnalysisHistory.js';
import { LANGUAGES, type LanguageId } from './execution/languages.js';
import { AppError, badRequest, notFound } from '../utils/errors.js';

export type ResultField = 'execution' | 'staticAnalysis' | 'aiReview';

export function assertObjectId(id: string): void {
  if (!isValidObjectId(id)) throw new AppError(400, 'invalid_id', 'That identifier is not valid.');
}

const defaultTitle = (language: LanguageId) =>
  `${LANGUAGES[language].label} · ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/**
 * Stores a server-produced result in the user's history. With a sessionId, the user's own session is updated
 * (any other id answers 404); without one, a new session is created. Returns the session id.
 */
export async function recordResult(
  userId: string,
  sessionId: string | undefined,
  input: { language: LanguageId; code: string; stdin: string },
  field: ResultField,
  value: unknown,
): Promise<string> {
  // A single result (a plain Run, or one stage on its own) means the session no longer holds one
  // analysis's output, so the score and stage summary computed from the old evidence are cleared.
  const update = { language: input.language, sourceCode: input.code, stdin: input.stdin, [field]: value, score: null, analysisStatus: null, stageSummary: null };
  if (sessionId) {
    assertObjectId(sessionId);
    const doc = await AnalysisHistory.findOneAndUpdate({ _id: sessionId, userId }, { $set: update }, { returnDocument: 'after' }).select('_id');
    if (!doc) throw notFound('That saved session was not found.');
    return doc.id as string;
  }
  if (!input.code.trim()) throw badRequest('There is no code to save.');
  const doc = await AnalysisHistory.create({ userId, title: defaultTitle(input.language), ...update });
  return doc.id as string;
}

export interface AnalysisRecord {
  execution: unknown;
  staticAnalysis: unknown;
  aiReview: unknown;
  score: unknown;
  analysisStatus: 'completed' | 'partial' | 'failed';
  stageSummary: unknown;
}

/**
 * Stores a finished analysis (all stages at once). Same ownership rules as recordResult: a sessionId
 * must belong to the user (any other id answers 404); without one a new session is created.
 */
export async function saveAnalysis(
  userId: string,
  sessionId: string | undefined,
  input: { language: LanguageId; code: string; stdin: string },
  record: AnalysisRecord,
): Promise<string> {
  const update = { language: input.language, sourceCode: input.code, stdin: input.stdin, ...record };
  if (sessionId) {
    assertObjectId(sessionId);
    const doc = await AnalysisHistory.findOneAndUpdate({ _id: sessionId, userId }, { $set: update }, { returnDocument: 'after' }).select('_id');
    if (!doc) throw notFound('That saved session was not found.');
    return doc.id as string;
  }
  if (!input.code.trim()) throw badRequest('There is no code to save.');
  const doc = await AnalysisHistory.create({ userId, title: defaultTitle(input.language), ...update });
  return doc.id as string;
}
