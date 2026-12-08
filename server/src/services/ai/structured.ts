import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';
import { aiConfigured, env } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { log } from '../../utils/logger.js';

/**
 * The one way the server asks the model for anything: a single structured-output request whose reply
 * must match a zod schema, with one retry when the reply fails validation. Every AI feature (the
 * review, code explanations, test generation, alternatives, diff summaries) goes through here, so they
 * share the provider configuration, the error mapping and the limits.
 */

type AiClient = Pick<Anthropic, 'beta'>;
let client: AiClient | null = aiConfigured ? new Anthropic({ apiKey: env.AI_API_KEY, maxRetries: 2, timeout: 120_000 }) : null;

export const aiEnabled = () => client !== null;

/** Tests only: swap in a stand-in client (or null for "not configured"). Never called by the app. */
export function setAiClientForTests(next: AiClient | null): void {
  if (process.env.NODE_ENV !== 'test') throw new Error('setAiClientForTests is for tests only');
  client = next;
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

export async function callStructured<S extends z.ZodTypeAny>(req: StructuredRequest<S>): Promise<{ data: z.infer<S>; model: string }> {
  if (!client) throw notConfigured(req.feature);
  const invalid = () =>
    new AppError(503, 'ai_invalid_output', `${req.feature} came back in an unexpected format and was discarded.`);

  // One retry, and only for output that failed validation: provider errors are already retried by the SDK.
  for (let attempt = 1; ; attempt++) {
    let response;
    try {
      response = await client.beta.messages.parse({
        model: env.AI_MODEL,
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
      if (attempt < 2) continue;
      throw invalid();
    }

    if (response.stop_reason === 'refusal') {
      throw new AppError(422, 'ai_declined', `The AI provider declined this request. ${req.feature} is not available for this code.`);
    }
    if (response.stop_reason === 'max_tokens') {
      throw new AppError(503, 'ai_incomplete', `${req.feature} was cut short. Please try again.`);
    }
    // Validate again ourselves: the parsed output must match the schema exactly before anything is used.
    const checked = req.schema.safeParse(response.parsed_output);
    if (!checked.success) {
      if (attempt < 2) continue;
      throw invalid();
    }
    return { data: checked.data, model: response.model };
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
