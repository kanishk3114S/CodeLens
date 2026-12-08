import { Schema, model } from 'mongoose';

/**
 * Measurements of one benchmark, kept only when the user saves it to one of their versions. The
 * stored parameters (contract, profile, seed, sizes, repetitions, provider and runtime) are what
 * decide whether two benchmarks are comparable; at most a few are kept per version.
 */
const benchmarkRunSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    versionId: { type: Schema.Types.ObjectId, ref: 'CodeVersion', required: true },
    language: { type: String, required: true, enum: ['cpp', 'python', 'java', 'javascript'] },
    codeHash: { type: String, required: true, match: /^[a-f0-9]{64}$/ },
    contract: { type: Schema.Types.Mixed, required: true },
    profile: { type: String, required: true },
    seed: { type: Number, required: true },
    sizes: { type: [Number], required: true },
    repetitions: { type: Number, required: true, min: 1, max: 3 },
    provider: { type: String, required: true },
    runtime: { type: String, required: true },
    points: { type: Schema.Types.Mixed, required: true },
    comparable: { type: Boolean, required: true },
  },
  { timestamps: true, minimize: false },
);

benchmarkRunSchema.index({ userId: 1, versionId: 1, createdAt: -1 });

export const BenchmarkRun = model('BenchmarkRun', benchmarkRunSchema, 'benchmarkRuns');
