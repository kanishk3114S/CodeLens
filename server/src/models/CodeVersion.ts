import { Schema, model } from 'mongoose';

/**
 * A code snapshot the user chose to keep. Created only by an explicit save (never per keystroke).
 * The analysis it carries is server-produced: the analyzer's estimate computed at save time and,
 * when the user links one of their saved analyses, a copy of that analysis's results, so the
 * snapshot stays stable if the history entry is later changed or deleted.
 */
const codeVersionSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    label: { type: String, required: true, trim: true, maxlength: 80 },
    note: { type: String, default: '', trim: true, maxlength: 500 },
    language: { type: String, required: true, enum: ['cpp', 'python', 'java', 'javascript'] },
    sourceCode: { type: String, required: true, maxlength: 65_536 },
    /** sha256 of the source: ties benchmarks to the exact code they measured. */
    codeHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    stdin: { type: String, default: '', maxlength: 16_384 },
    origin: { type: String, enum: ['editor', 'playground', 'history'], default: 'editor' },
    /** The saved analysis (codeSessions) this version was created from, when there is one. */
    analysisId: { type: Schema.Types.ObjectId, ref: 'AnalysisHistory', default: null },
    staticAnalysis: { type: Schema.Types.Mixed, default: null },
    execution: { type: Schema.Types.Mixed, default: null },
    aiReview: { type: Schema.Types.Mixed, default: null },
    score: { type: Schema.Types.Mixed, default: null },
  },
  { timestamps: true, minimize: false },
);

codeVersionSchema.index({ userId: 1, createdAt: -1 });
codeVersionSchema.index({ userId: 1, language: 1, createdAt: -1 });

export const CodeVersion = model('CodeVersion', codeVersionSchema, 'codeVersions');
