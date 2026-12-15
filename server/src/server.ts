import { env, executionConfigured, aiConfigured, aiModel } from './config/env.js';
import { connectDb, disconnectDb } from './config/db.js';
import { createApp, siteFromEnv } from './app.js';
import type { SiteFiles } from './site.js';
import { drainAnalyses } from './services/analysis/pipeline.js';
import { gracefulShutdown } from './shutdown.js';

async function main() {
  // check the built client before anything else, so a broken deploy fails at once and says why
  let site: SiteFiles | null;
  try {
    site = siteFromEnv();
  } catch (err) {
    console.error(`Client: ${err instanceof Error ? err.message : 'could not be loaded'}`);
    process.exit(1);
  }
  try {
    await connectDb();
  } catch (err) {
    console.error(`MongoDB: could not connect (${err instanceof Error ? err.message : 'unknown error'}). Check MONGODB_URI.`);
    process.exit(1);
  }
  const server = createApp(site).listen(env.PORT, () => {
    console.info(`CodeLens API listening on http://localhost:${env.PORT}/api/v1`);
    console.info(`  web client: ${site ? `served from ${site.dir} (${site.appRoutes.length} app routes)` : 'not served here (SERVE_CLIENT is off)'}`);
    console.info(`  allowed origin: ${env.CLIENT_ORIGIN}`);
    console.info(`  execution: ${executionConfigured ? 'judge0' : 'not configured (runs answer 503)'}`);
    console.info(`  AI review: ${aiConfigured ? `${env.AI_PROVIDER}, ${aiModel}` : 'not configured (reviews answer 503)'}`);
  });
  // Slow or stalled clients cannot hold connections open: headers within 15 s, the whole request
  // within 30 s (bodies are at most 320 KB). Responses may take longer (AI, benchmarks); that is not limited here.
  server.headersTimeout = 15_000;
  server.requestTimeout = 30_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 100;
  let stopping = false;
  const shutdown = (signal: string) => {
    // a second signal while draining means "stop now"
    if (stopping) process.exit(1);
    stopping = true;
    console.info(`${signal}: no new connections; waiting up to 10 s for requests and analyses in flight`);
    gracefulShutdown({ server, drain: drainAnalyses, disconnect: disconnectDb, timeoutMs: 10_000 })
      .catch((err) => console.error(`shutdown: ${err instanceof Error ? err.message : String(err)}`))
      .finally(() => process.exit(0));
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

void main();
