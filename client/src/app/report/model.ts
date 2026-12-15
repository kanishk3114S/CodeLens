// The report's data model: one slot per pipeline stage, shared by the workspace and the report.
import type { AiReview, AnalysisJob, AnalysisStatus, ComplexityResult, ExecutionResult, ScoreReport, SessionDetail } from '../types';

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

/** A saved session's (or a shared snapshot's) stored results as a report: what was saved, nothing recomputed. */
export function savedToReport(s: Pick<SessionDetail, 'execution' | 'staticAnalysis' | 'aiReview' | 'score' | 'analysisStatus' | 'stageSummary'>): ReportData {
  const summary = s.stageSummary;
  const slot = <T,>(data: T | null, key: 'execution' | 'complexity' | 'ai'): Slot<T> => {
    if (data) return { state: 'done', data };
    const st = summary?.[key];
    if (st?.status === 'failed') return { state: 'error', error: st.error ?? { code: 'error', message: 'This part of the analysis failed.' } };
    if (st?.status === 'skipped') return { state: 'skipped', error: st.error ?? { code: 'skipped', message: 'This part of the analysis was not run.' } };
    return { state: 'idle' };
  };
  return {
    execution: slot(s.execution, 'execution'),
    complexity: slot(s.staticAnalysis, 'complexity'),
    ai: slot(s.aiReview, 'ai'),
    score: s.score ? { state: 'done', data: s.score } : { state: 'idle' },
    analysis: s.analysisStatus ? { status: s.analysisStatus, history: null } : null,
  };
}

export const IDLE_REPORT: ReportData = {
  execution: { state: 'idle' },
  complexity: { state: 'idle' },
  ai: { state: 'idle' },
  score: { state: 'idle' },
  analysis: null,
};
