import { env, executionConfigured, aiConfigured, aiModel } from './config/env.js';
import { connectDb, disconnectDb } from './config/db.js';
import { createApp } from './app.js';

async function main() {
  try {
    await connectDb();
  } catch (err) {
    console.error(`MongoDB: could not connect (${err instanceof Error ? err.message : 'unknown error'}). Check MONGODB_URI.`);
    process.exit(1);
  }
  const server = createApp().listen(env.PORT, () => {
    console.info(`CodeLens API listening on http://localhost:${env.PORT}/api/v1`);
    console.info(`  execution: ${executionConfigured ? 'judge0' : 'not configured (runs answer 503)'}`);
    console.info(`  AI review: ${aiConfigured ? `${env.AI_PROVIDER}, ${aiModel}` : 'not configured (reviews answer 503)'}`);
  });
  // Slow or stalled clients cannot hold connections open: headers within 15 s, the whole request
  // within 30 s (bodies are at most 320 KB). Responses may take longer (AI, benchmarks); that is not limited here.
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 100;
  const shutdown = () => {
    server.close(() => void disconnectDb().finally(() => process.exit(0)));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void main();
