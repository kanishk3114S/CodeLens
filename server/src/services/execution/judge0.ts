import { AppError } from '../../utils/errors.js';
import { LANGUAGES, LIMITS, type LanguageId } from './languages.js';
import type { ExecutionProvider, ExecutionResult, ExecutionStatus, ProviderLanguage } from './types.js';

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const unb64 = (s: unknown) => (typeof s === 'string' && s ? Buffer.from(s, 'base64').toString('utf8') : '');

interface Judge0Submission {
  token?: string;
  stdout?: string | null;
  stderr?: string | null;
  compile_output?: string | null;
  message?: string | null;
  time?: string | null;
  memory?: number | null;
  status?: { id: number; description: string };
}

const unavailable = (message = 'The code execution service is unavailable right now. Please try again shortly.') =>
  new AppError(503, 'execution_unavailable', message);

/**
 * Judge0 (self-hosted CE or the RapidAPI-hosted instance). User code runs on the provider, never in this
 * process; time and memory limits are sent with every submission and enforced by the provider's sandbox.
 */
export class Judge0Provider implements ExecutionProvider {
  readonly name = 'judge0';
  private readonly base: string;
  private languageCache: { at: number; ids: Set<number> } | null = null;

  private readonly pollIntervalMs: number;
  private readonly maxPolls: number;

  constructor(
    baseUrl: string,
    private readonly apiKey?: string,
    opts: { pollIntervalMs?: number; maxPolls?: number } = {},
  ) {
    this.base = baseUrl.replace(/\/+$/, '');
    this.pollIntervalMs = opts.pollIntervalMs ?? 1000;
    this.maxPolls = opts.maxPolls ?? 20;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json' };
    if (this.apiKey) {
      const host = new URL(this.base).host;
      if (host.endsWith('rapidapi.com')) {
        h['x-rapidapi-key'] = this.apiKey;
        h['x-rapidapi-host'] = host;
      } else {
        h['x-auth-token'] = this.apiKey;
      }
    }
    return h;
  }

  private async request(path: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(`${this.base}${path}`, { ...init, headers: this.headers(), signal: AbortSignal.timeout(timeoutMs) });
    } catch (err) {
      if (err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError')) {
        throw unavailable('The execution service did not respond in time. Please try again.');
      }
      throw unavailable();
    }
    if (res.status === 401 || res.status === 403) {
      throw new AppError(502, 'execution_auth_failed', 'The execution service rejected the configured credentials.');
    }
    if (res.status === 429) throw unavailable('The execution service is rate-limiting requests. Please wait and try again.');
    if (res.status === 422) {
      throw new AppError(502, 'execution_rejected', 'The execution service rejected this submission.');
    }
    if (!res.ok) throw unavailable();
    try {
      return await res.json();
    } catch {
      throw unavailable();
    }
  }

  async languages(): Promise<ProviderLanguage[]> {
    if (!this.languageCache || Date.now() - this.languageCache.at > 10 * 60_000) {
      const list = (await this.request('/languages', { method: 'GET' }, 10_000)) as Array<{ id: number }>;
      if (!Array.isArray(list)) throw unavailable();
      this.languageCache = { at: Date.now(), ids: new Set(list.map((l) => l.id)) };
    }
    const ids = this.languageCache.ids;
    return (Object.keys(LANGUAGES) as LanguageId[]).map((id) => ({
      id,
      label: LANGUAGES[id].label,
      runtime: LANGUAGES[id].runtime,
      enabled: ids.has(LANGUAGES[id].judge0Id),
    }));
  }

  async run({ language, code, stdin }: { language: LanguageId; code: string; stdin: string }): Promise<ExecutionResult> {
    const enabled = (await this.languages()).find((l) => l.id === language)?.enabled;
    if (!enabled) {
      throw new AppError(400, 'language_unavailable', `${LANGUAGES[language].label} is not available on the configured execution service.`);
    }
    const body = JSON.stringify({
      language_id: LANGUAGES[language].judge0Id,
      source_code: b64(code),
      stdin: b64(stdin),
      cpu_time_limit: LIMITS.cpuTimeSeconds,
      wall_time_limit: LIMITS.wallTimeSeconds,
      memory_limit: LIMITS.memoryKb,
      // no network for submitted programs (Judge0's default; stated so an instance's default cannot change it)
      enable_network: false,
    });
    let sub = (await this.request('/submissions?base64_encoded=true&wait=true', { method: 'POST', body }, 30_000)) as Judge0Submission;

    if (!sub || typeof sub !== 'object') throw unavailable();
    // Instances that do not allow wait=true answer with a token: poll it (about 20 s by default).
    for (let i = 0; (!sub.status || sub.status.id <= 2) && sub.token && i < this.maxPolls; i++) {
      await new Promise((r) => setTimeout(r, this.pollIntervalMs));
      sub = (await this.request(`/submissions/${encodeURIComponent(sub.token)}?base64_encoded=true`, { method: 'GET' })) as Judge0Submission;
    }
    if (!sub.status || sub.status.id <= 2) throw unavailable('The execution service did not finish this run in time.');
    return this.toResult(sub, language);
  }

  private toResult(sub: Judge0Submission, language: LanguageId): ExecutionResult {
    const id = sub.status!.id;
    const memoryKb = typeof sub.memory === 'number' ? sub.memory : null;
    let status: ExecutionStatus;
    if (id === 3 || id === 4) status = 'success';
    else if (id === 5) status = 'time_limit_exceeded';
    else if (id === 6) status = 'compilation_error';
    else if (id >= 7 && id <= 12) status = memoryKb !== null && memoryKb >= LIMITS.memoryKb * 0.98 ? 'memory_limit_exceeded' : 'runtime_error';
    else if (id === 14) status = 'runtime_error';
    else status = 'internal_error';

    let truncated = false;
    const cap = (s: string) => {
      if (Buffer.byteLength(s) <= LIMITS.outputBytes) return s;
      truncated = true;
      return Buffer.from(s).subarray(0, LIMITS.outputBytes).toString('utf8');
    };
    const message = unb64(sub.message);
    const time = sub.time != null ? Number.parseFloat(sub.time) : NaN;

    return {
      status,
      statusDescription: sub.status!.description,
      stdout: cap(unb64(sub.stdout)),
      stderr: cap([unb64(sub.stderr), status === 'internal_error' ? message : ''].filter(Boolean).join('\n')),
      compileOutput: cap(unb64(sub.compile_output)),
      timeMs: Number.isFinite(time) ? Math.round(time * 1000) : null,
      memoryKb,
      truncated,
      provider: this.name,
      runtime: LANGUAGES[language].runtime,
      limits: { cpuTimeSeconds: LIMITS.cpuTimeSeconds, memoryKb: LIMITS.memoryKb },
      ranAt: new Date().toISOString(),
    };
  }
}
