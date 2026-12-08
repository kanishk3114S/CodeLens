import { Schema, model } from 'mongoose';

/**
 * One saved code session: the source the user chose to save and the results the server produced for it.
 * Results are only ever written by the server (from its own execution and analysis), never taken from a client.
 */
const analysisHistorySchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    language: { type: String, required: true, enum: ['cpp', 'python', 'java', 'javascript'] },
    sourceCode: { type: String, required: true, maxlength: 65_536 },
    stdin: { type: String, default: '', maxlength: 16_384 },
    execution: { type: Schema.Types.Mixed, default: null },
    staticAnalysis: { type: Schema.Types.Mixed, default: null },
    aiReview: { type: Schema.Types.Mixed, default: null },
    // The rubric's explainable score report (services/scoring/rubric.ts), with its rubricVersion.
    score: { type: Schema.Types.Mixed, default: null },
    // Overall outcome of a full analysis (completed / partial / failed) and why each stage ended as it did.
    analysisStatus: { type: String, enum: ['completed', 'partial', 'failed', null], default: null },
    stageSummary: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true, minimize: false },
);

analysisHistorySchema.index({ userId: 1, createdAt: -1 });
analysisHistorySchema.index({ userId: 1, language: 1, createdAt: -1 });

export const AnalysisHistory = model('AnalysisHistory', analysisHistorySchema, 'codeSessions');
