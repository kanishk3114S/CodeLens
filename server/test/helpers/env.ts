// Environment for tests that import modules reading config: a throwaway config, no providers.
import { randomBytes } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.MONGODB_URI ??= 'mongodb://127.0.0.1:1/codelens-test-unused';
process.env.JWT_ACCESS_SECRET ??= randomBytes(48).toString('base64url');
process.env.REFRESH_TOKEN_SECRET ??= randomBytes(48).toString('base64url');
process.env.CLIENT_ORIGIN ??= 'http://localhost:5173';
for (const name of ['EXECUTION_PROVIDER', 'JUDGE0_BASE_URL', 'JUDGE0_API_KEY', 'AI_PROVIDER', 'AI_API_KEY', 'AI_MODEL']) process.env[name] = '';
