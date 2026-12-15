/**
 * The one way the app talks to the API.
 *
 * The access token lives only in this module's memory: never in localStorage or a readable cookie.
 * The refresh token is an HttpOnly cookie the browser sends to /api/v1/auth only. On a 401 the call
 * refreshes once and retries; concurrent refreshes share one request, because the server rotates the
 * refresh token and treats a second use of the old one as theft (it revokes the whole family).
 */
import type {
  AiReview,
  AlternativeComparison,
  Aspect,
  Benchmark,
  ComparisonMode,
  Depth,
  Finding,
  FocusedExplanation,
  GeneratedSuite,
  InputContract,
  LanguageId,
  Profile,
  Proposal,
  TestRun,
  VersionCompareResponse,
  VersionDetail,
  VersionSummary,
  Walkthrough,
  AnalysisJob,
  AuthResponse,
  Capabilities,
  ComplexityResult,
  ExecutionResult,
  SessionDetail,
  SessionSummary,
  ShareLink,
  SharedSnapshot,
  Submission,
  User,
} from './types';

const BASE = '/api/v1';

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, string>;
  constructor(status: number, code: string, message: string, details?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let accessToken: string | null = null;
let refreshing: Promise<AuthResponse | null> | null = null;
const listeners = new Set<(user: User | null) => void>();

/** AuthContext listens here, so a refresh that fails anywhere signs the app out. */
export function onSessionChange(listener: (user: User | null) => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
function setSession(auth: AuthResponse | null) {
  accessToken = auth?.accessToken ?? null;
  listeners.forEach((listener) => listener(auth?.user ?? null));
}

async function parse(res: Response): Promise<unknown> {
  if (res.status === 204) return null;
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function toError(res: Response, body: unknown): ApiError {
  const err = (body as { error?: { code?: string; message?: string; details?: Record<string, string> } } | null)?.error;
  if (err?.code && err.message) return new ApiError(res.status, err.code, err.message, err.details);
  // a 5xx without the API's error shape came from a proxy or gateway: the API itself is not answering
  if (res.status >= 500) {
    return new ApiError(res.status, 'api_unreachable', 'The CodeLens server is not reachable. Check that the API is running.');
  }
  return new ApiError(res.status, 'unexpected_response', `The server answered with an unexpected response (${res.status}).`);
}

async function send(path: string, init: RequestInit, auth: boolean): Promise<Response> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  if (auth && accessToken) headers.set('Authorization', `Bearer ${accessToken}`);
  try {
    return await fetch(`${BASE}${path}`, { ...init, headers, credentials: 'same-origin' });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause;
    throw new ApiError(0, 'network_error', 'Could not reach the server. Check your connection and try again.');
  }
}

/** Exchanges the refresh cookie for a new access token. Resolves to null when there is no valid session. */
export function refreshSession(): Promise<AuthResponse | null> {
  if (!refreshing) {
    refreshing = (async () => {
      const res = await send('/auth/refresh', { method: 'POST' }, false);
      const body = await parse(res);
      if (res.ok) {
        const auth = body as AuthResponse;
        setSession(auth);
        return auth;
      }
      if (res.status === 401 || res.status === 403) {
        setSession(null);
        return null;
      }
      throw toError(res, body);
    })().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

async function request<T>(path: string, init: RequestInit = {}, { auth = true, retry = true } = {}): Promise<T> {
  if (auth && !accessToken && retry && !(await refreshSession())) {
    throw new ApiError(401, 'unauthorized', 'Please log in to continue.');
  }
  const res = await send(path, init, auth);
  const body = await parse(res);
  if (res.status === 401 && auth && retry) {
    const renewed = await refreshSession();
    if (renewed) return request<T>(path, init, { auth, retry: false });
    throw new ApiError(401, 'unauthorized', 'Your session has ended. Please log in again.');
  }
  if (!res.ok) throw toError(res, body);
  return body as T;
}

const json = (body: unknown, signal?: AbortSignal): RequestInit => ({ method: 'POST', body: JSON.stringify(body), signal });

export const api = {
  async register(input: { name: string; email: string; password: string }) {
    const auth = await request<AuthResponse>('/auth/register', json(input), { auth: false });
    setSession(auth);
    return auth.user;
  },
  async login(input: { email: string; password: string }) {
    const auth = await request<AuthResponse>('/auth/login', json(input), { auth: false });
    setSession(auth);
    return auth.user;
  },
  async logout() {
    try {
      await request<null>('/auth/logout', { method: 'POST' }, { auth: false });
    } finally {
      setSession(null);
    }
  },
  /** Ends every session of this account, on every device (this one too). The session is kept if the request fails. */
  async logoutAll() {
    await request<null>('/auth/logout-all', { method: 'POST' });
    setSession(null);
  },
  capabilities: (signal?: AbortSignal) => request<Capabilities>('/capabilities', { signal }, { auth: false }),
  execute: (input: Submission, signal?: AbortSignal) =>
    request<{ execution: ExecutionResult; sessionId: string | null }>('/executions', json(input, signal)),
  complexity: (input: Submission, signal?: AbortSignal) =>
    request<{ complexity: ComplexityResult; sessionId: string | null }>('/analysis/complexity', json(input, signal)),
  aiReview: (input: Submission, signal?: AbortSignal) =>
    request<{ aiReview: AiReview; sessionId: string | null }>('/analysis/ai', json(input, signal)),
  /** Starts the full pipeline; poll analysis(id) until its status is no longer queued or running. */
  // One key per click: a retry of this same request (for example after a token refresh) gets the same job back.
  startAnalysis: (input: Submission, signal?: AbortSignal) => {
    const init = json(input, signal);
    init.headers = { ...(init.headers as Record<string, string> | undefined), 'Idempotency-Key': crypto.randomUUID() };
    return request<{ analysis: AnalysisJob }>('/analysis', init);
  },
  analysis: (id: string, signal?: AbortSignal) =>
    request<{ analysis: AnalysisJob }>(`/analysis/${encodeURIComponent(id)}`, { signal }),
  /** `q` searches titles as plain text; `from` / `to` are ISO date-times, both inclusive. */
  sessions: (params: { cursor?: string | null; language?: string; q?: string; from?: string; to?: string }, signal?: AbortSignal) => {
    const q = new URLSearchParams({ limit: '20' });
    if (params.cursor) q.set('cursor', params.cursor);
    if (params.language) q.set('language', params.language);
    if (params.q) q.set('q', params.q);
    if (params.from) q.set('from', params.from);
    if (params.to) q.set('to', params.to);
    return request<{ sessions: SessionSummary[]; nextCursor: string | null }>(`/sessions?${q}`, { signal });
  },
  session: (id: string, signal?: AbortSignal) =>
    request<{ session: SessionDetail }>(`/sessions/${encodeURIComponent(id)}`, { signal }),
  deleteSession: (id: string) => request<null>(`/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  renameSession: (id: string, title: string) =>
    request<{ session: { id: string; title: string } }>(`/sessions/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ title }) }),
  /** Turns read-only sharing on, or replaces the link (the previous one stops working). */
  shareSession: (id: string) => request<{ share: ShareLink }>(`/sessions/${encodeURIComponent(id)}/share`, { method: 'POST' }),
  unshareSession: (id: string) => request<null>(`/sessions/${encodeURIComponent(id)}/share`, { method: 'DELETE' }),
  /** A shared session, for anyone with the link: no account needed. */
  shared: (token: string, signal?: AbortSignal) =>
    request<{ snapshot: SharedSnapshot }>(`/shared/${encodeURIComponent(token)}`, { signal }, { auth: false }),

  /* ---------------------------------------------------------------- Phase 4 lab */
  understand: (input: { language: LanguageId; code: string; depth: Depth }, signal?: AbortSignal) =>
    request<{ explanation: Walkthrough; cached: boolean }>('/intelligence/understand', json(input, signal)),
  explainSelection: (input: { language: LanguageId; code: string; focus: { lineStart: number; lineEnd: number; aspect: Aspect } }, signal?: AbortSignal) =>
    request<{ focus: FocusedExplanation; cached: boolean }>('/intelligence/understand', json(input, signal)),
  generateTests: (
    input: { language: LanguageId; code: string; problem: { statement?: string; inputFormat?: string; constraints?: string }; contract: InputContract | null; count: number; sampleStdin: string },
    signal?: AbortSignal,
  ) => request<{ suite: GeneratedSuite; cached: boolean }>('/test-lab/generate', json(input, signal)),
  runTests: (
    input: {
      language: LanguageId;
      code: string;
      cases: Array<{ id: string; input: string; expectedOutput: string | null }>;
      reference: { language: LanguageId; code: string } | null;
      comparison: ComparisonMode;
      contract: InputContract | null;
    },
    signal?: AbortSignal,
  ) => request<{ run: TestRun }>('/test-lab/run', json(input, signal)),
  propose: (input: { language: LanguageId; code: string; finding: Finding }, signal?: AbortSignal) =>
    request<{ proposal: Proposal; cached: boolean }>('/optimization/propose', json(input, signal)),
  compareAlternative: (input: { language: LanguageId; original: string; candidate: string; stdin: string; repetitions: number }, signal?: AbortSignal) =>
    request<{ comparison: AlternativeComparison }>('/optimization/compare', json(input, signal)),
  benchmark: (
    input: { language: LanguageId; code: string; contract: InputContract; profile: Profile; sizes: number[]; repetitions: number; seed?: number; versionId?: string },
    signal?: AbortSignal,
  ) => request<{ benchmark: Benchmark; savedId: string | null }>('/benchmarks', json(input, signal)),
  versions: (params: { cursor?: string | null; language?: LanguageId }, signal?: AbortSignal) => {
    const q = new URLSearchParams({ limit: '20' });
    if (params.cursor) q.set('cursor', params.cursor);
    if (params.language) q.set('language', params.language);
    return request<{ versions: VersionSummary[]; nextCursor: string | null }>(`/versions?${q}`, { signal });
  },
  version: (id: string, signal?: AbortSignal) => request<{ version: VersionDetail }>(`/versions/${encodeURIComponent(id)}`, { signal }),
  createVersion: (input: {
    label: string;
    note: string;
    language: LanguageId;
    code: string;
    stdin: string;
    origin: 'editor' | 'playground' | 'history';
    analysisId?: string;
    analysisJobId?: string;
  }) => request<{ version: VersionSummary }>('/versions', json(input)),
  updateVersion: (id: string, patch: { label?: string; note?: string }) =>
    request<{ version: VersionSummary }>(`/versions/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  deleteVersion: (id: string) => request<null>(`/versions/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  compareVersions: (input: { baseId: string; targetId: string; summarize: boolean }, signal?: AbortSignal) =>
    request<VersionCompareResponse>('/versions/compare', json(input, signal)),
};
