import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { aiConfigured, aiModel, env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { log } from '../../utils/logger.js';
import { Gate } from '../execution/concurrency.js';

/**
 * The one way the server asks the model for anything: a single structured-output request whose reply
 * must match a zod schema, with one retry when the reply fails validation. Every AI feature (the
 * review, code explanations, test generation, alternatives, diff summaries) goes through here, so they
 * share the provider configuration, the error mapping and the limits.
 *
 * Three providers sit behind it (AI_PROVIDER): Anthropic through its SDK, xAI (Grok) through its
 * Responses API, and Groq through its OpenAI-compatible chat completions; the last two get the schema
 * as a strict JSON-schema response format. Whichever answers, the reply is validated against the same
 * zod schema here before anything uses it.
 */

type AiClient = Pick<Anthropic, 'beta'>;
type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
type HttpProvider = 'xai' | 'groq';
type HttpBackend = { provider: HttpProvider; apiKey: string; fetch: FetchLike; retryDelayMs: number };
type Backend = { provider: 'anthropic'; client: AiClient } | HttpBackend;

export const XAI_BASE_URL = 'https://api.x.ai/v1';
export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

function fromEnv(): Backend | null {
  if (!aiConfigured) return null;
  if (env.AI_PROVIDER === 'xai' || env.AI_PROVIDER === 'groq') {
    return { provider: env.AI_PROVIDER, apiKey: env.AI_API_KEY!, fetch: (u, i) => fetch(u, i), retryDelayMs: 1000 };
  }
  return { provider: 'anthropic', client: new Anthropic({ apiKey: env.AI_API_KEY, maxRetries: 2, timeout: 120_000 }) };
}

let backend: Backend | null = fromEnv();

export const aiEnabled = () => backend !== null;
/** Which provider answers AI requests, for the records and the logs. */
export const aiProviderName = () => backend?.provider ?? null;

/** Tests only: swap in a stand-in Anthropic client (or null for "not configured"). Never called by the app. */
export function setAiClientForTests(next: AiClient | null): void {
  if (process.env.NODE_ENV !== 'test') throw new Error('setAiClientForTests is for tests only');
  backend = next ? { provider: 'anthropic', client: next } : null;
}

/** Tests only: route AI requests to an HTTP backend (xAI by default) with a stand-in fetch. Never called by the app. */
export function setXaiFetchForTests(next: FetchLike | null, provider: HttpProvider = 'xai'): void {
  if (process.env.NODE_ENV !== 'test') throw new Error('setXaiFetchForTests is for tests only');
  backend = next ? { provider, apiKey: 'test-key', fetch: next, retryDelayMs: 0 } : null;
}

/** Untrusted blocks the prompts use. A literal closing tag inside untrusted text is defused (see defuse). */
const UNTRUSTED_TAGS = ['program', 'execution_output', 'problem', 'reference', 'diff', 'original', 'finding', 'input_format'];
const CLOSERS = new RegExp(`<(\\s*\\/\\s*)(${UNTRUSTED_TAGS.join('|')})`, 'gi');

/**
 * Untrusted text cannot close the block it sits in: a literal </program>, </problem>, </diff> (and the
 * other block names above) inside submitted code, problem statements or program output is defused, so
 * everything after it still reads as data.
 */
export const defuse = (text: string) => text.replace(CLOSERS, '&lt;$1$2');

/** The program with 1-based line numbers, defused, as every prompt shows it. */
export function numbered(code: string): string {
  return defuse(code)
    .split('\n')
    .map((line, i) => `${String(i + 1).padStart(4, ' ')} | ${line}`)
    .join('\n');
}

export interface StructuredRequest<S extends z.ZodTypeAny> {
  schema: S;
  system: string;
  user: string;
  maxTokens: number;
  effort: 'low' | 'medium' | 'high';
  /** How the feature is named in error messages, e.g. "The AI review". */
  feature: string;
}

export function notConfigured(feature: string): AppError {
  return new AppError(503, 'ai_unconfigured', `${feature} needs AI, which is not configured on this server. Set AI_PROVIDER and AI_API_KEY to enable it.`);
}

/** What one provider call produced, before validation. */
type Reply =
  | { kind: 'output'; value: unknown; model: string }
  | { kind: 'unparseable' }
  | { kind: 'refusal' }
  | { kind: 'truncated' };

export interface StructuredResult<T> {
  data: T;
  model: string;
  provider: Backend['provider'];
}

/**
 * AI requests in flight server-wide: provider limits (tokens per minute) are shared by every account,
 * so bursts queue briefly here instead of all failing at the provider. A full queue answers 503.
 */
const aiGate = new Gate(env.AI_MAX_CONCURRENCY, 20, 60_000, () =>
  new AppError(503, 'ai_busy', 'The AI service is busy with other requests. Please try again in a moment.'),
);

export async function callStructured<S extends z.ZodTypeAny>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>>> {
  if (!backend) throw notConfigured(req.feature);
  return aiGate.run(() => askStructured(req));
}

async function askStructured<S extends z.ZodTypeAny>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>>> {
  const b = backend;
  if (!b) throw notConfigured(req.feature);
  const invalid = () =>
    new AppError(503, 'ai_invalid_output', `${req.feature} came back in an unexpected format and was discarded.`);

  // One retry, and only for output that failed validation: provider errors are retried inside each call.
  for (let attempt = 1; ; attempt++) {
    const reply = b.provider === 'anthropic' ? await askAnthropic(b.client, req) : b.provider === 'xai' ? await askXai(b, req) : await askGroq(b, req);
    if (reply.kind === 'refusal') {
      throw new AppError(422, 'ai_declined', `The AI provider declined this request. ${req.feature} is not available for this code.`);
    }
    if (reply.kind === 'truncated') {
      throw new AppError(503, 'ai_incomplete', `${req.feature} was cut short. Please try again.`);
    }
    // Validate again ourselves: the output must match the schema exactly before anything is used.
    const checked = reply.kind === 'output' ? req.schema.safeParse(reply.value) : null;
    if (!checked?.success) {
      if (attempt < 2) continue;
      throw invalid();
    }
    return { data: checked.data, model: (reply as { model: string }).model, provider: b.provider };
  }
}

/* ---------------------------------------------------------------- Anthropic */

async function askAnthropic<S extends z.ZodTypeAny>(client: AiClient, req: StructuredRequest<S>): Promise<Reply> {
  let response;
  try {
    response = await client.beta.messages.parse({
      model: aiModel,
      max_tokens: req.maxTokens,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: req.system,
      messages: [{ role: 'user', content: req.user }],
      output_config: { effort: req.effort, format: betaZodOutputFormat(req.schema) },
    });
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      throw new AppError(502, 'ai_auth_failed', 'The AI provider rejected the configured credentials.');
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new AppError(503, 'ai_rate_limited', 'The AI provider is rate-limiting requests. Please try again in a minute.');
    }
    if (err instanceof Anthropic.APIConnectionError) {
      throw new AppError(503, 'ai_unavailable', 'The AI provider could not be reached. Please try again shortly.');
    }
    if (err instanceof Anthropic.APIError) {
      log.error('AI provider error', { provider: 'anthropic', status: err.status ?? 'unknown', category: 'ai_unavailable' });
      throw new AppError(503, 'ai_unavailable', `${req.feature} is unavailable right now.`);
    }
    // Anything else came from reading the reply (malformed JSON or a schema mismatch in the SDK's parser).
    return { kind: 'unparseable' };
  }
  if (response.stop_reason === 'refusal') return { kind: 'refusal' };
  if (response.stop_reason === 'max_tokens') return { kind: 'truncated' };
  return { kind: 'output', value: response.parsed_output, model: response.model };
}

/* ---------------------------------------------------------------- HTTP providers (xAI, Groq) */

/** The zod schema as the JSON Schema a strict response format takes (without "$schema"). */
const jsonSchemaCache = new WeakMap<z.ZodTypeAny, Record<string, unknown>>();
export function toResponseSchema(schema: z.ZodTypeAny): Record<string, unknown> {
  let js = jsonSchemaCache.get(schema);
  if (!js) {
    const { $schema: _ignored, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
    js = rest;
    jsonSchemaCache.set(schema, js);
  }
  return js;
}

const HTTP_ATTEMPTS = 3;
const HTTP_TIMEOUT_MS = 120_000;
/** The longest wait a provider's Retry-After may ask for before the request gives up instead. */
const MAX_RETRY_AFTER_MS = 20_000;

/** Retry-After in milliseconds (seconds or an HTTP date); null when absent or unreadable. */
function retryAfterMs(res: Response): number | null {
  const v = res.headers.get('retry-after');
  if (!v) return null;
  const secs = Number(v);
  if (Number.isFinite(secs)) return Math.max(0, secs * 1000);
  const at = Date.parse(v);
  return Number.isFinite(at) ? Math.max(0, at - Date.now()) : null;
}

/**
 * One POST with retries for what can pass on its own (no answer, 429, 5xx), and the failure mapped to
 * the same error codes the Anthropic path uses. The provider's error text is read only to classify the
 * failure; it is never passed on to the user.
 */
/** A 429 or error body that means the account is out of credits: waiting will not help. */
const QUOTA_EXHAUSTED = /insufficient_quota|used all available credits|spending limit/;

async function postJson(b: HttpBackend, url: string, body: string, feature: string): Promise<unknown | null> {
  let res: Response | null = null;
  for (let attempt = 1; attempt <= HTTP_ATTEMPTS; attempt++) {
    try {
      res = await b.fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${b.apiKey}` },
        body,
        signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
      });
    } catch {
      res = null; // network failure or timeout
    }
    const retryable = !res || res.status === 429 || res.status >= 500;
    if (!retryable || attempt === HTTP_ATTEMPTS) break;
    // A 429 for an exhausted quota fails the same way every time: read a copy of the body (the
    // original stays unread for the error handling below) and stop instead of retrying.
    if (res?.status === 429 && QUOTA_EXHAUSTED.test((await res.clone().text().catch(() => '')).toLowerCase())) break;
    // A per-minute limit says how long to wait; waiting less only spends another request.
    const asked = res ? retryAfterMs(res) : null;
    if (asked !== null && asked > MAX_RETRY_AFTER_MS) break;
    await new Promise((r) => setTimeout(r, asked !== null ? Math.min(asked, MAX_RETRY_AFTER_MS) : b.retryDelayMs * 2 ** (attempt - 1)));
  }

  if (!res) throw new AppError(503, 'ai_unavailable', 'The AI provider could not be reached. Please try again shortly.');
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).toLowerCase();
    // Rate-limit messages often link to a billing page, so they are recognised by their code first.
    const rateLimited = res.status === 429 && !QUOTA_EXHAUSTED.test(detail);
    if (rateLimited) throw new AppError(503, 'ai_rate_limited', 'The AI provider is rate-limiting requests. Please try again in a minute.');
    if (/insufficient_quota|credits|spending limit|quota exceeded/.test(detail)) {
      log.error('AI provider error', { provider: b.provider, status: res.status, category: 'ai_quota' });
      throw new AppError(503, 'ai_quota', `${feature} is unavailable: the server's AI account has no credits left or reached its spending limit.`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new AppError(502, 'ai_auth_failed', 'The AI provider rejected the configured credentials.');
    }
    // 400 from a strict-schema provider can mean the model produced output it could not fit to the schema.
    if (res.status === 400 && /json_validate_failed|failed to generate json|schema/.test(detail)) return null;
    log.error('AI provider error', { provider: b.provider, status: res.status, category: 'ai_unavailable' });
    throw new AppError(503, 'ai_unavailable', `${feature} is unavailable right now.`);
  }
  try {
    return await res.json();
  } catch {
    return null;
  }
}

const parseText = (text: string, model: string): Reply => {
  if (!text) return { kind: 'unparseable' };
  try {
    return { kind: 'output', value: JSON.parse(text), model };
  } catch {
    return { kind: 'unparseable' };
  }
};

/* xAI (Grok): Responses API */

interface XaiResponse {
  model?: string;
  status?: string;
  incomplete_details?: { reason?: string } | null;
  output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string; refusal?: string }> }>;
}

async function askXai<S extends z.ZodTypeAny>(b: HttpBackend, req: StructuredRequest<S>): Promise<Reply> {
  const body = JSON.stringify({
    model: aiModel,
    input: [
      { role: 'system', content: req.system },
      { role: 'user', content: req.user },
    ],
    max_output_tokens: req.maxTokens,
    // The submitted code is not kept on xAI's side for later retrieval.
    store: false,
    text: { format: { type: 'json_schema', name: 'result', schema: toResponseSchema(req.schema), strict: true } },
  });
  const json = (await postJson(b, `${XAI_BASE_URL}/responses`, body, req.feature)) as XaiResponse | null;
  if (!json) return { kind: 'unparseable' };
  if (json.status === 'incomplete') {
    return /max_output_tokens|length/.test(json.incomplete_details?.reason ?? '') ? { kind: 'truncated' } : { kind: 'unparseable' };
  }
  const parts = (json.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []);
  if (parts.some((p) => p.type === 'refusal')) return { kind: 'refusal' };
  const text = parts
    .filter((p) => p.type === 'output_text' && typeof p.text === 'string')
    .map((p) => p.text)
    .join('');
  return parseText(text, json.model ?? aiModel);
}

/* Groq: OpenAI-compatible chat completions */

interface ChatResponse {
  model?: string;
  choices?: Array<{ finish_reason?: string; message?: { content?: string | null; refusal?: string | null } }>;
}

async function askGroq<S extends z.ZodTypeAny>(b: HttpBackend, req: StructuredRequest<S>): Promise<Reply> {
  const body = JSON.stringify({
    model: aiModel,
    messages: [
      { role: 'system', content: req.system },
      { role: 'user', content: req.user },
    ],
    // Reasoning models spend part of this on thinking, so it is the visible budget plus headroom.
    max_completion_tokens: req.maxTokens + 8000,
    reasoning_effort: req.effort,
    response_format: { type: 'json_schema', json_schema: { name: 'result', strict: true, schema: toResponseSchema(req.schema) } },
  });
  const json = (await postJson(b, `${GROQ_BASE_URL}/chat/completions`, body, req.feature)) as ChatResponse | null;
  if (!json) return { kind: 'unparseable' };
  const choice = json.choices?.[0];
  if (!choice) return { kind: 'unparseable' };
  if (choice.message?.refusal) return { kind: 'refusal' };
  if (choice.finish_reason === 'length') return { kind: 'truncated' };
  return parseText(choice.message?.content ?? '', json.model ?? aiModel);
}

/* ---------------------------------------------------------------- source grounding helpers */

export const squash = (s: string) => s.replace(/\s+/g, ' ').trim();

/** True when a quote really occurs in the source (whitespace-insensitive, at least 3 characters). */
export function quoteIn(source: string, quote: string): boolean {
  const q = squash(quote);
  return q.length >= 3 && squash(source).includes(q);
}

/** A 1-based line range checked against a file of lineCount lines; null when either end is unusable. */
export function checkRange(start: number | null | undefined, end: number | null | undefined, lineCount: number): { start: number; end: number } | null {
  const ok = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= lineCount;
  if (!ok(start)) return null;
  const e = ok(end) && end >= start ? end : start;
  return { start, end: e };
}

/** Trim and clamp untrusted model text so stored and rendered strings stay bounded. */
export const clamp = (v: string | null | undefined, n = 600) => (v ?? '').trim().slice(0, n);
