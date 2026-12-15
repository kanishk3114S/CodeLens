import 'dotenv/config';
import { z } from 'zod';

// Empty strings in a .env file mean "not set".
const optional = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), schema.optional());

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGODB_URI: z.string().min(1, 'is required (for example mongodb://127.0.0.1:27017/codelens)'),
  JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters (use a long random value)'),
  REFRESH_TOKEN_SECRET: z.string().min(32, 'must be at least 32 characters (use a long random value)'),
  // On Render, RENDER_EXTERNAL_URL (https://<service>.onrender.com) is the origin when this is not set.
  CLIENT_ORIGIN: z.string().url().default(process.env.RENDER_EXTERNAL_URL || 'http://localhost:5173'),
  // One-service deployment: this process also serves the built client (client/dist) on the same origin.
  SERVE_CLIENT: z.preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase() : v), z.enum(['true', 'false', '']).default('false')).transform((v) => v === 'true'),
  CLIENT_DIST: optional(z.string()),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  BCRYPT_COST: z.coerce.number().int().min(10).max(15).default(12),
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),

  EXECUTION_PROVIDER: optional(z.enum(['judge0'])),
  JUDGE0_BASE_URL: optional(z.string().url()),
  JUDGE0_API_KEY: optional(z.string()),
  EXECUTION_MAX_CONCURRENCY: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.coerce.number().int().min(1).max(64).default(4)),

  AI_PROVIDER: optional(z.enum(['anthropic', 'xai', 'groq'])),
  AI_API_KEY: optional(z.string()),
  // Defaults per provider (see aiModel below) when left empty.
  AI_MODEL: optional(z.string()),
  // AI requests one account may make per day, and AI requests in flight server-wide.
  AI_DAILY_LIMIT_PER_USER: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.coerce.number().int().min(1).max(10_000).default(50)),
  AI_MAX_CONCURRENCY: z.preprocess((v) => (typeof v === 'string' && v.trim() === '' ? undefined : v), z.coerce.number().int().min(1).max(32).default(3)),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Names and rules only: never print the values, which may be secrets.
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
  console.error(`CodeLens server: invalid environment configuration\n${lines.join('\n')}\nSee server/.env.example.`);
  process.exit(1);
}

export const env = parsed.data;
export const isProduction = env.NODE_ENV === 'production';

/** Port `vite preview` serves the built client on (client/package.json, .claude/launch.json). */
export const VITE_PREVIEW_PORT = 4173;

/**
 * Browser origins the API answers: CLIENT_ORIGIN, and in development only, the same local host on the
 * `vite preview` port, so the built site can be tried against a dev API without editing .env. A
 * production or test API never accepts anything but CLIENT_ORIGIN.
 */
export function allowedAppOrigins(nodeEnv: string, clientOrigin: string): ReadonlySet<string> {
  const origins = new Set([clientOrigin]);
  if (nodeEnv !== 'development') return origins;
  const url = new URL(clientOrigin);
  if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
    origins.add(`http://${url.hostname}:${VITE_PREVIEW_PORT}`);
  }
  return origins;
}
export const appOrigins = allowedAppOrigins(env.NODE_ENV, env.CLIENT_ORIGIN);

export const executionConfigured = Boolean(env.EXECUTION_PROVIDER === 'judge0' && env.JUDGE0_BASE_URL);
export const aiConfigured = Boolean(env.AI_PROVIDER && env.AI_API_KEY);
/** The model every AI request names: AI_MODEL, or the provider's default. */
const DEFAULT_MODELS = { anthropic: 'claude-opus-5-5', xai: 'grok-4.7', groq: 'openai/gpt-oss-120b' } as const;
export const aiModel = env.AI_MODEL ?? DEFAULT_MODELS[env.AI_PROVIDER ?? 'anthropic'];
