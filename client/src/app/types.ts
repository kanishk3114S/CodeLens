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
  scoring: { status: 'unavailable'; reason: string };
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
}

export interface AiReview {
  summary: string;
  alreadyEfficient: boolean;
  efficiencyVerdict: string;
  codeQuality: Array<{
    category: 'readability' | 'maintainability' | 'implementation';
    title: string;
    detail: string;
    lineStart: number | null;
    lineEnd: number | null;
  }>;
  optimizations: Array<{
    title: string;
    priority: 'high' | 'medium' | 'low';
    evidence: string;
    recommendation: string;
    tradeoffs: string;
    lineStart: number | null;
    lineEnd: number | null;
    confidence: 'high' | 'medium' | 'low';
  }>;
  patterns: Array<{
    name: string;
    status: 'used' | 'could_apply';
    why: string;
    limitations: string;
    confidence: 'high' | 'medium' | 'low';
  }>;
  nextSteps: string[];
  limitations: string[];
  schemaVersion: string;
  provider: string;
  model: string;
  generatedAt: string;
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
  score: null;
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
  score: null;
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
