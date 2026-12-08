// Response shapes of the CodeLens API (server/src/controllers). Kept in step with the server by hand.

export type LanguageId = 'cpp' | 'python' | 'java' | 'javascript';

export interface User {
  id: string;
  name: string;
  email: string;
  createdAt: string;
}

export interface AuthResponse {
  user: User;
  accessToken: string;
  expiresIn: number;
}

export interface Capabilities {
  languages: Array<{ id: LanguageId; label: string; runtime: string; executable: boolean }>;
  execution: { status: 'ready' | 'unconfigured' | 'unavailable'; limits: { cpuTimeSeconds: number; memoryKb: number } };
  ai: { status: 'ready' | 'unconfigured' };
  complexity: { status: 'ready' };
  scoring: { status: 'ready' | 'unavailable'; rubricVersion?: string; note?: string; reason?: string };
}

export type ExecutionStatus =
  | 'success'
  | 'compilation_error'
  | 'runtime_error'
  | 'time_limit_exceeded'
  | 'memory_limit_exceeded'
  | 'internal_error';

export interface ExecutionResult {
  status: ExecutionStatus;
  statusDescription: string;
  stdout: string;
  stderr: string;
  compileOutput: string;
  timeMs: number | null;
  memoryKb: number | null;
  truncated: boolean;
  provider: string;
  runtime: string;
  limits: { cpuTimeSeconds: number; memoryKb: number };
  ranAt: string;
}

export type Confidence = 'high' | 'medium' | 'low' | 'inconclusive';

export interface ComplexityResult {
  analyzerVersion: string;
  language: string;
  isEstimate: true;
  timeComplexity: { value: string; confidence: Confidence; reason: string };
  spaceComplexity: { value: string; confidence: Confidence; reason: string };
  recursion: { detected: boolean; functions: string[]; stackDepth: string | null };
  patterns: Array<{ name: string; evidence: string; line: number }>;
  observations: Array<{ message: string; line: number }>;
  evidence: Array<{ line: number; detail: string }>;
  limitations: string[];
  /** Added in analyzer 0.2; absent on results saved earlier. */
  bottlenecks?: Array<{ line: number; detail: string; cost: string }>;
  spaceBreakdown?: { auxiliary: Array<{ line: number; detail: string; growth: string }>; recursionStack: string | null; inputNote: string };
  structure?: { functions: Array<{ name: string; line: number; lines: number }>; maxLoopNesting: number };
}

type Level = 'high' | 'medium' | 'low';

/** AI review, schema 2.x. Older saved reviews are upgraded to this shape by the server. */
export interface AiReview {
  summary: string;
  alreadyEfficient: boolean;
  efficiencyVerdict: string;
  strengths: string[];
  issues: Array<{
    category: 'readability' | 'maintainability' | 'implementation';
    severity: Level;
    title: string;
    description: string;
    evidence: string;
    /** Why it matters (schema 2.1; empty for older reviews). */
    impact?: string;
    recommendation: string;
    lineStart: number | null;
    lineEnd: number | null;
    evidenceVerified: boolean;
    /** Boilerplate advice not tied to verified code (schema 2.1): shown, never scored. */
    generic?: boolean;
  }>;
  patterns: Array<{
    name: string;
    status: 'used' | 'could_apply';
    evidence: string;
    explanation: string;
    /** The input or problem property the pattern relies on (schema 2.1). */
    supportingProperty?: string;
    /** Whether adopting it lowers the Big-O (schema 2.1). */
    improvesComplexity?: 'yes' | 'no' | 'not_applicable';
    whenApplicable: string;
    tradeoffs: string;
    lineStart: number | null;
    lineEnd: number | null;
    confidence: Level;
    evidenceVerified: boolean;
  }>;
  optimizations: Array<{
    title: string;
    kind: 'asymptotic' | 'constant_factor' | 'memory';
    priority: Level;
    issue: string;
    /** Verbatim excerpt showing the inefficiency (schema 2.1). */
    evidence?: string;
    whyItMatters: string;
    suggestion: string;
    tradeoffs: string;
    exampleCode: string | null;
    lineStart: number | null;
    lineEnd: number | null;
    confidence: Level;
    evidenceVerified: boolean;
  }>;
  complexityDisagreement: string | null;
  nextSteps: string[];
  limitations: string[];
  schemaVersion: string;
  provider: string;
  model: string;
  generatedAt: string;
  coverage: { lines: number; bytes: number; complete: boolean };
}

export type CategoryId = 'efficiency' | 'implementation' | 'readability' | 'maintainability';

export interface ScoreReport {
  rubricVersion: string;
  status: 'available' | 'provisional' | 'unavailable';
  overall: number | null;
  categories: Array<{
    id: CategoryId;
    label: string;
    weight: number;
    score: number | null;
    status: 'scored' | 'insufficient_evidence';
    reason: string;
    evidence: Array<{ impact: number; source: 'analyzer' | 'execution' | 'review' | 'metrics'; text: string; line: number | null }>;
  }>;
  reasons: string[];
  method: string;
}

export type StageStatus = 'pending' | 'running' | 'completed' | 'failed' | 'skipped';
export type AnalysisStatus = 'queued' | 'running' | 'completed' | 'partial' | 'failed';
export interface StageError { code: string; message: string }
export interface Stage<T> { status: StageStatus; data: T | null; error: StageError | null }

export interface AnalysisJob {
  id: string;
  status: AnalysisStatus;
  language: LanguageId;
  stages: { execution: Stage<ExecutionResult>; complexity: Stage<ComplexityResult>; ai: Stage<AiReview> };
  score: ScoreReport | null;
  history: { requested: boolean; status: 'not_requested' | 'pending' | 'saved' | 'failed'; sessionId: string | null; error: string | null };
  createdAt: string;
  updatedAt: string;
  finishedAt: string | null;
}

export interface SessionSummary {
  id: string;
  title: string;
  language: LanguageId;
  createdAt: string;
  updatedAt: string;
  executionStatus: ExecutionStatus | null;
  timeComplexity: string | null;
  hasAiReview: boolean;
  analysisStatus: 'completed' | 'partial' | 'failed' | null;
  score: { overall: number | null; status: ScoreReport['status'] } | null;
}

export interface SessionDetail {
  id: string;
  title: string;
  language: LanguageId;
  sourceCode: string;
  stdin: string;
  execution: ExecutionResult | null;
  staticAnalysis: ComplexityResult | null;
  aiReview: AiReview | null;
  score: ScoreReport | null;
  analysisStatus: 'completed' | 'partial' | 'failed' | null;
  stageSummary: Record<'execution' | 'complexity' | 'ai', { status: StageStatus; error: StageError | null }> | null;
  createdAt: string;
  updatedAt: string;
}

export interface Submission {
  language: LanguageId;
  code: string;
  stdin: string;
  save: boolean;
  sessionId?: string;
}
