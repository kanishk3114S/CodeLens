import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { aiConfigured, aiModel, env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { log } from '../../utils/logger.js';

/**
 * The one way the server asks the model for anything: a single structured-output request whose reply
 * must match a zod schema, with one retry when the reply fails validation. Every AI feature (the
 * review, code explanations, test generation, alternatives, diff summaries) goes through here, so they
 * share the provider configuration, the error mapping and the limits.
 *
 * Two providers sit behind it (AI_PROVIDER): Anthropic through its SDK, and xAI (Grok) through its
 * Responses API with a JSON-schema response format. Either way the reply is validated against the
 * same zod schema here before anything uses it.
 */

type AiClient = Pick<Anthropic, 'beta'>;
type FetchLike = (url: string, init: RequestInit) => Promise<Response>;
type Backend = { provider: 'anthropic'; client: AiClient } | { provider: 'xai'; apiKey: string; fetch: FetchLike; retryDelayMs: number };

export const XAI_BASE_URL = 'https://api.x.ai/v1';

function fromEnv(): Backend | null {
  if (!aiConfigured) return null;
  if (env.AI_PROVIDER === 'xai') return { provider: 'xai', apiKey: env.AI_API_KEY!, fetch: (u, i) => fetch(u, i), retryDelayMs: 1000 };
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

/** Tests only: route AI requests to the xAI backend with a stand-in fetch. Never called by the app. */
export function setXaiFetchForTests(next: FetchLike | null): void {
  if (process.env.NODE_ENV !== 'test') throw new Error('setXaiFetchForTests is for tests only');
  backend = next ? { provider: 'xai', apiKey: 'test-key', fetch: next, retryDelayMs: 0 } : null;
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
  provider: 'anthropic' | 'xai';
}

export async function callStructured<S extends z.ZodTypeAny>(req: StructuredRequest<S>): Promise<StructuredResult<z.infer<S>>> {
  const b = backend;
  if (!b) throw notConfigured(req.feature);
  const invalid = () =>
    new AppError(503, 'ai_invalid_output', `${req.feature} came back in an unexpected format and was discarded.`);

  // One retry, and only for output that failed validation: provider errors are retried inside each call.
  for (let attempt = 1; ; attempt++) {
    const reply = b.provider === 'xai' ? await askXai(b, req) : await askAnthropic(b.client, req);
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

/* ---------------------------------------------------------------- xAI (Grok) */

/** The zod schema as the JSON Schema the xAI response format takes (draft 2020-12, without "$schema"). */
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

interface XaiResponse {
  model?: string;
  status?: string;
  incomplete_details?: { reason?: string } | null;
  output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string; refusal?: string }> }>;
}

const XAI_ATTEMPTS = 3;
const XAI_TIMEOUT_MS = 120_000;

async function askXai<S extends z.ZodTypeAny>(b: Extract<Backend, { provider: 'xai' }>, req: StructuredRequest<S>): Promise<Reply> {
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

  let res: Response | null = null;
  for (let attempt = 1; attempt <= XAI_ATTEMPTS; attempt++) {
    try {
      res = await b.fetch(`${XAI_BASE_URL}/responses`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${b.apiKey}` },
        body,
        signal: AbortSignal.timeout(XAI_TIMEOUT_MS),
      });
    } catch {
      res = null; // network failure or timeout
    }
    // Retry what can pass on its own: no answer, rate limits and server errors.
    const retryable = !res || res.status === 429 || res.status >= 500;
    if (!retryable || attempt === XAI_ATTEMPTS) break;
    await new Promise((r) => setTimeout(r, b.retryDelayMs * 2 ** (attempt - 1)));
  }

  if (!res) throw new AppError(503, 'ai_unavailable', 'The AI provider could not be reached. Please try again shortly.');
  if (!res.ok) {
    // The provider's message is read only to classify the failure; it is never passed to the user.
    const detail = (await res.text().catch(() => '')).toLowerCase();
    if (res.status === 429) throw new AppError(503, 'ai_rate_limited', 'The AI provider is rate-limiting requests. Please try again in a minute.');
    if (/credit|spending limit|billing|quota/.test(detail)) {
      log.error('AI provider error', { provider: 'xai', status: res.status, category: 'ai_quota' });
      throw new AppError(503, 'ai_quota', `${req.feature} is unavailable: the server's AI account has no credits left or reached its spending limit.`);
    }
    if (res.status === 401 || res.status === 403) {
      throw new AppError(502, 'ai_auth_failed', 'The AI provider rejected the configured credentials.');
    }
    log.error('AI provider error', { provider: 'xai', status: res.status, category: 'ai_unavailable' });
    throw new AppError(503, 'ai_unavailable', `${req.feature} is unavailable right now.`);
  }

  let json: XaiResponse;
  try {
    json = (await res.json()) as XaiResponse;
  } catch {
    return { kind: 'unparseable' };
  }
  if (json.status === 'incomplete') {
    return /max_output_tokens|length/.test(json.incomplete_details?.reason ?? '') ? { kind: 'truncated' } : { kind: 'unparseable' };
  }
  const parts = (json.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []);
  if (parts.some((p) => p.type === 'refusal')) return { kind: 'refusal' };
  const text = parts
    .filter((p) => p.type === 'output_text' && typeof p.text === 'string')
    .map((p) => p.text)
    .join('');
  if (!text) return { kind: 'unparseable' };
  try {
    return { kind: 'output', value: JSON.parse(text), model: json.model ?? aiModel };
  } catch {
    return { kind: 'unparseable' };
  }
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
