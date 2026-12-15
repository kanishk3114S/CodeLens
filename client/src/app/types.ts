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
  /** Phase 4 lab features; absent on an older server. */
  lab?: {
    understanding: LabStatus;
    testGeneration: LabStatus;
    testRuns: LabStatus;
    optimization: LabStatus;
    benchmarks: LabStatus;
    versions: LabStatus;
    limits: { testCases: number; caseInputBytes: number; benchmarkSizes: number; benchmarkRepetitions: number; comparisonRepetitions: number };
  };
}

export type LabStatus = 'ready' | 'unconfigured' | 'unavailable';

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
  /** When read-only sharing was turned on; null while the session is private. */
  sharedAt: string | null;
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
  sharedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What a share link shows: the saved session's code, input and stored results, never its owner. */
export type SharedSnapshot = Omit<SessionDetail, 'id' | 'updatedAt' | 'sharedAt'> & { sharedAt: string };

/** A newly created share link. Its token is shown only once: the server keeps a hash. */
export interface ShareLink {
  token: string;
  path: string;
  sharedAt: string;
}

export interface Submission {
  language: LanguageId;
  code: string;
  stdin: string;
  save: boolean;
  sessionId?: string;
}

/* ================================================================ Phase 4: lab */

export interface LineRange { start: number; end: number }

export type Depth = 'standard' | 'simple' | 'technical';
export type Aspect = 'simple' | 'technical' | 'algorithm' | 'data_structure';

export interface Walkthrough {
  kind: 'static_explanation';
  basis: string;
  depth: Depth;
  overview: { purpose: string; approach: string; mainAlgorithm: string | null; dataStructures: string[]; executionFlow: string };
  functions: Array<{
    name: string;
    lines: LineRange | null;
    lineSource: 'analyzer' | 'model' | 'none';
    responsibility: string;
    parameters: Array<{ name: string; meaning: string }>;
    returns: string;
    importantVariables: Array<{ name: string; role: string }>;
    calls: string[];
    role: string;
  }>;
  walkthrough: Array<{ section: string; kind: string; lines: LineRange | null; functionName: string | null; explanation: string }>;
  dataStructures: Array<{ name: string; kind: string; lines: LineRange | null; purpose: string; whyChosen: string }>;
  algorithms: Array<{ name: string; evidence: string; evidenceVerified: boolean; lines: LineRange | null; explanation: string; confidence: 'high' | 'medium' | 'low' }>;
  example: { hypothetical: true; input: string; steps: string[] } | null;
  limitations: string[];
  missingFunctions: string[];
  status: 'complete' | 'partial';
  lineRefs: { given: number; valid: number; dropped: number };
  removed: { functions: string[] };
  schemaVersion: string;
  model: string;
  generatedAt: string;
  coverage: { lines: number; bytes: number };
}

export interface FocusedExplanation {
  kind: 'static_explanation';
  aspect: Aspect;
  selection: LineRange;
  title: string;
  lines: LineRange;
  paragraphs: string[];
  keyPoints: string[];
  limitations: string[];
  model: string;
  generatedAt: string;
}

export type InputContract =
  | { kind: 'integer'; valueMin: number; valueMax: number }
  | { kind: 'integer_array'; lengthLine: boolean; minLength: number; maxLength: number; valueMin: number; valueMax: number }
  | { kind: 'integer_array_with_target'; minLength: number; maxLength: number; valueMin: number; valueMax: number; targetMin: number; targetMax: number }
  | { kind: 'string'; minLength: number; maxLength: number; alphabet: 'lowercase' | 'alphanumeric' | 'binary' | 'printable' }
  | { kind: 'custom'; description: string };

export type Profile = 'random' | 'sorted' | 'reversed' | 'duplicates' | 'all_equal' | 'value';

export interface InputCheck { status: 'valid' | 'invalid' | 'unverified'; problems: string[] }

export interface GeneratedCase {
  id: string;
  category: 'boundary' | 'structural' | 'algorithm_specific';
  title: string;
  input: string;
  description: string;
  reason: string;
  validation: InputCheck;
  origin: 'generated';
}

export interface GeneratedSuite {
  status: 'generated' | 'needs_input_format' | 'no_input';
  message: string | null;
  inputFormat: { source: string; description: string };
  contract: { description: string; checkable: boolean } | null;
  cases: GeneratedCase[];
  counts: { generated: number; valid: number; invalid: number; unverified: number; duplicatesRemoved: number };
  limitations: string[];
  schemaVersion: string;
  model: string;
  generatedAt: string;
}

export interface RunSummary {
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
}
export interface ProviderFailure { code: string; message: string }

export type ComparisonMode = 'lines' | 'tokens' | 'exact';
export type Outcome = 'executed' | 'crashed' | 'timed_out' | 'memory_exceeded' | 'compile_error' | 'internal_error' | 'provider_error' | 'skipped';
export type Correctness = 'not_verified' | 'matches_expected' | 'differs_from_expected' | 'matches_reference' | 'differs_from_reference' | 'inconclusive' | 'not_compared';

export interface CaseResult {
  id: string;
  validation: InputCheck;
  outcome: Outcome;
  candidate: RunSummary | null;
  candidateFailure: ProviderFailure | null;
  reference: RunSummary | null;
  referenceFailure: ProviderFailure | null;
  oracle: 'none' | 'expected' | 'reference';
  correctness: Correctness;
  note: string;
}

export interface TestRun {
  mode: 'code_only' | 'expected_output' | 'reference' | 'mixed';
  comparison: { mode: ComparisonMode; policy: string };
  results: CaseResult[];
  summary: {
    total: number; executed: number; finishedNormally: number; crashed: number; timedOut: number; memoryExceeded: number;
    compileErrors: number; providerErrors: number; skipped: number; verified: number; matched: number; mismatched: number;
    inconclusive: number; unverified: number;
  };
  ranAt: string;
}

export interface Finding {
  source: 'ai_optimization' | 'ai_issue' | 'analyzer';
  title: string;
  detail: string;
  evidence: string | null;
  lineStart: number | null;
  lineEnd: number | null;
}

export interface Proposal {
  status: 'proposed' | 'needs_clarification' | 'no_change_recommended' | 'rejected';
  finding: { title: string; lines: LineRange | null; evidenceVerified: boolean };
  explanation: string;
  code: string | null;
  changes: Array<{ description: string; lines: LineRange | null }>;
  behaviorChanges: string[];
  tradeoffs: string;
  expectedEffect: { kind: 'asymptotic' | 'constant_factor' | 'memory' | 'readability'; claim: string };
  assumptions: string[];
  clarificationNeeded: string | null;
  checks: { passed: boolean; problems: string[] };
  diff: { added: number | null; removed: number | null; tooLarge: boolean } | null;
  schemaVersion: string;
  model: string;
  generatedAt: string;
}

export interface Estimate { value: string; confidence: Confidence; reason: string }
export interface EstimateComparison { change: 'better' | 'worse' | 'same' | 'inconclusive'; certainty: 'definite' | 'possible' | 'none'; reason: string }
export type MeasureVerdict = 'lower' | 'higher' | 'equivalent' | 'inconclusive';

export interface VersionAssessment {
  complexity: { timeComplexity: Estimate; spaceComplexity: Estimate; analyzerVersion: string };
  execution: {
    runs: Array<{ status: ExecutionStatus; timeMs: number | null; memoryKb: number | null }>;
    first: RunSummary | null;
    failure: ProviderFailure | null;
    medianTimeMs: number | null;
    minTimeMs: number | null;
    maxTimeMs: number | null;
    medianMemoryKb: number | null;
    minMemoryKb: number | null;
    maxMemoryKb: number | null;
    stableOutput: boolean | null;
  } | null;
}

export interface AlternativeComparison {
  original: VersionAssessment;
  candidate: VersionAssessment;
  verdicts: {
    timeComplexity: EstimateComparison;
    spaceComplexity: EstimateComparison;
    runtime: { verdict: MeasureVerdict; reason: string; changePercent: number | null };
    memory: { verdict: MeasureVerdict; reason: string; changePercent: number | null };
    output: { verdict: 'same' | 'different' | 'not_comparable'; reason: string };
    readability: { verdict: 'not_assessed'; reason: string };
    claims: string[];
  };
  diff: { added: number | null; removed: number | null; tooLarge: boolean };
  environment: { provider: string | null; runtime: string | null; repetitions: number; sameInput: true; note: string } | null;
  executionAvailable: boolean;
  executionNote: string | null;
  comparedAt: string;
}

export interface BenchmarkPoint {
  size: number;
  inputBytes: number;
  runs: Array<{ status: ExecutionStatus | 'provider_error'; timeMs: number | null; memoryKb: number | null }>;
  status: 'measured' | 'below_resolution' | 'failed' | 'skipped';
  medianTimeMs: number | null;
  minTimeMs: number | null;
  maxTimeMs: number | null;
  medianMemoryKb: number | null;
  outliers: number[];
  note: string | null;
}

export interface Benchmark {
  schemaVersion: string;
  language: LanguageId;
  codeHash: string;
  contract: InputContract;
  profile: Profile;
  seed: number;
  sizes: number[];
  repetitions: number;
  provider: string | null;
  runtime: string | null;
  limits: { cpuTimeSeconds: number; memoryKb: number };
  points: BenchmarkPoint[];
  comparable: boolean;
  reliabilityNotes: string[];
  measuredAt: string;
}

export interface SavedBenchmark {
  id: string;
  measuredAt: string;
  contract: InputContract;
  profile: Profile;
  seed: number;
  sizes: number[];
  repetitions: number;
  provider: string | null;
  runtime: string | null;
  comparable: boolean;
  points: BenchmarkPoint[];
}

export interface VersionSummary {
  id: string;
  label: string;
  note: string;
  language: LanguageId;
  origin: 'editor' | 'playground' | 'history';
  createdAt: string;
  updatedAt: string;
  analysisId: string | null;
  timeComplexity: string | null;
  timeConfidence: Confidence | null;
  spaceComplexity: string | null;
  executionStatus: string | null;
  score: number | null;
  hasAiReview: boolean;
}

/** The detail's score is the full report (the list carries only the number). */
export interface VersionDetail extends Omit<VersionSummary, 'score'> {
  sourceCode: string;
  stdin: string;
  staticAnalysis: ComplexityResult | null;
  execution: ExecutionResult | null;
  aiReview: AiReview | null;
  score: ScoreReport | null;
  benchmarks: SavedBenchmark[];
}

export interface DiffLine { type: 'same' | 'add' | 'del'; text: string; oldLine: number | null; newLine: number | null }
export interface Hunk { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: DiffLine[] }

export interface VersionChange {
  kind: 'time_complexity' | 'space_complexity' | 'compilation' | 'execution_status' | 'execution_time' | 'benchmark_time' | 'new_finding' | 'finding_returned' | 'finding_resolved' | 'score';
  direction: 'regression' | 'improvement';
  certainty: 'definite' | 'possible';
  detail: string;
}
export interface ComparedFinding { source: 'analyzer' | 'ai_issue' | 'ai_optimization'; category: string; title: string }
interface ExecutionLike { status: string; timeMs: number | null; memoryKb: number | null; provider?: string; runtime?: string }

export interface VersionComparison {
  base: { id: string; label: string; createdAt: string; language: string; sourceCode: string };
  target: { id: string; label: string; createdAt: string; language: string; sourceCode: string };
  chronological: boolean;
  diff: { added: number | null; removed: number | null; tooLarge: boolean; hunks: Hunk[] };
  complexity: { time: EstimateComparison; space: EstimateComparison; base: { time: string | null; space: string | null }; target: { time: string | null; space: string | null } };
  findings: { introduced: ComparedFinding[]; resolved: ComparedFinding[]; persisting: ComparedFinding[]; returned: ComparedFinding[]; available: boolean; note: string | null };
  execution: {
    base: ExecutionLike | null;
    target: ExecutionLike | null;
    comparable: boolean;
    reason: string;
    time: { change: 'faster' | 'slower' | 'within_noise' | 'not_compared'; certainty: 'possible' | 'none'; detail: string };
  };
  benchmark: {
    comparable: boolean;
    reason: string;
    baseId: string | null;
    targetId: string | null;
    points: Array<{ size: number; base: number | null; target: number | null; change: 'faster' | 'slower' | 'within_noise' | 'not_measured'; certainty: 'definite' | 'none' }>;
  };
  score: { comparable: boolean; reason: string; base: number | null; target: number | null; delta: number | null };
  regressions: VersionChange[];
  improvements: VersionChange[];
}

export interface DiffSummary {
  overall: string;
  changes: Array<{ kind: string; description: string; evidence: string; side: 'added' | 'removed' }>;
  droppedUnverified: number;
  limitations: string[];
  model: string;
  generatedAt: string;
}

export interface VersionCompareResponse {
  comparison: VersionComparison;
  summary: { status: 'not_requested' | 'completed' | 'failed'; data: DiffSummary | null; error: { code: string; message: string } | null };
}
