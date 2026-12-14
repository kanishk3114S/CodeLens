import { Router } from 'express';
import { authRouter } from './auth.routes.js';
import * as ws from '../controllers/workspace.controller.js';
import * as sessions from '../controllers/sessions.controller.js';
import * as lab from '../controllers/lab.controller.js';
import * as versions from '../controllers/versions.controller.js';
import { requireAuth } from '../middleware/auth.js';
import type { RequestHandler } from 'express';
import { aiDailyLimiter, aiLimiter, aiLimits, analysisLimiter, benchmarkLimiter, executionLimiter, labRunLimiter, pollLimiter } from '../middleware/rateLimit.js';
import { dbReady } from '../config/db.js';

export const api = Router();

api.get('/health', (_req, res) => {
  res.status(dbReady() ? 200 : 503).json({ status: dbReady() ? 'ok' : 'degraded', database: dbReady() ? 'connected' : 'disconnected' });
});

api.use('/auth', authRouter);

api.get('/capabilities', ws.capabilities);
api.post('/executions', requireAuth, executionLimiter, ws.execute);
api.post('/analysis/complexity', requireAuth, analysisLimiter, ws.complexity);
api.post('/analysis/ai', requireAuth, ...aiLimits, ws.aiReview);
// The unified pipeline: execution + static analysis + AI review + score (+ optional save), polled by id.
api.post('/analysis', requireAuth, executionLimiter, ...aiLimits, ws.startFullAnalysis);
api.get('/analysis/:id', requireAuth, pollLimiter, ws.getFullAnalysis);

api.get('/sessions', requireAuth, sessions.list);
api.get('/sessions/:id', requireAuth, sessions.get);
api.patch('/sessions/:id', requireAuth, sessions.rename);
api.delete('/sessions/:id', requireAuth, sessions.remove);

// Phase 4: code intelligence lab. Every route authenticates, validates and is rate-limited per user.
api.post('/intelligence/understand', requireAuth, ...aiLimits, lab.understand);
api.post('/test-lab/generate', requireAuth, ...aiLimits, lab.generateTests);
api.post('/test-lab/run', requireAuth, labRunLimiter, lab.runTests);
api.post('/optimization/propose', requireAuth, ...aiLimits, lab.propose);
api.post('/optimization/compare', requireAuth, labRunLimiter, lab.compareAlternative);
api.post('/benchmarks', requireAuth, benchmarkLimiter, lab.benchmark);

// the AI change summary counts against the AI limit only when it is asked for
const aiWhenSummarizing: RequestHandler = (req, res, next) =>
  req.body?.summarize === true ? aiLimiter(req, res, (err?: unknown) => (err ? next(err) : aiDailyLimiter(req, res, next))) : next();

api.get('/versions', requireAuth, versions.list);
api.post('/versions', requireAuth, analysisLimiter, versions.create);
api.post('/versions/compare', requireAuth, analysisLimiter, aiWhenSummarizing, versions.compare);
api.get('/versions/:id', requireAuth, versions.get);
api.patch('/versions/:id', requireAuth, analysisLimiter, versions.update);
api.delete('/versions/:id', requireAuth, analysisLimiter, versions.remove);
