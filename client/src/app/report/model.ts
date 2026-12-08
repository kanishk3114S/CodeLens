// The report's data model: one slot per pipeline stage, shared by the workspace and the report.
import type { AiReview, AnalysisJob, AnalysisStatus, ComplexityResult, ExecutionResult, ScoreReport } from '../types';

export interface SlotError {
  code: string;
  message: string;
}

export type Slot<T> =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'done'; data: T }
  | { state: 'error'; error: SlotError }
  /** Not attempted: the service is not configured, or a stage it depends on failed. */
  | { state: 'skipped'; error: SlotError };

export interface ReportData {
  execution: Slot<ExecutionResult>;
  complexity: Slot<ComplexityResult>;
  ai: Slot<AiReview>;
  score: Slot<ScoreReport>;
  /** Set when the report came from one full analysis (live or saved). */
  analysis: { status: AnalysisStatus; history: AnalysisJob['history'] | null } | null;
}

export const IDLE_REPORT: ReportData = {
  execution: { state: 'idle' },
  complexity: { state: 'idle' },
  ai: { state: 'idle' },
  score: { state: 'idle' },
  analysis: null,
};
