import { env, executionConfigured } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { Gate, gated } from './concurrency.js';
import { Judge0Provider } from './judge0.js';
import type { ExecutionProvider } from './types.js';

/** At most this many runs are in flight at the provider; up to 50 more wait (for 30 s at most). */
export const executionGate = new Gate(env.EXECUTION_MAX_CONCURRENCY, 50, 30_000);

let provider: ExecutionProvider | null = null;
if (executionConfigured) provider = gated(new Judge0Provider(env.JUDGE0_BASE_URL!, env.JUDGE0_API_KEY), executionGate);

/** The configured provider. There is deliberately no local fallback: user code never runs in this process. */
export function getExecutionProvider(): ExecutionProvider {
  if (!provider) {
    throw new AppError(
      503,
      'execution_unconfigured',
      'Code execution is not configured on this server. Set EXECUTION_PROVIDER and JUDGE0_BASE_URL to enable it.',
    );
  }
  return provider;
}

export const executionEnabled = () => provider !== null;

/** Tests only: swap in a stand-in provider (or null for "not configured"). Never called by the app. */
export function setExecutionProviderForTests(next: ExecutionProvider | null): void {
  if (process.env.NODE_ENV !== 'test') throw new Error('setExecutionProviderForTests is for tests only');
  provider = next ? gated(next, executionGate) : null;
}
export * from './languages.js';
export type * from './types.js';
