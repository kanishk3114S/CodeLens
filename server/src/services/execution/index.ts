import { env, executionConfigured } from '../../config/env.js';
import { AppError } from '../../utils/errors.js';
import { Judge0Provider } from './judge0.js';
import type { ExecutionProvider } from './types.js';

let provider: ExecutionProvider | null = null;
if (executionConfigured) provider = new Judge0Provider(env.JUDGE0_BASE_URL!, env.JUDGE0_API_KEY);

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
export * from './languages.js';
export type * from './types.js';
