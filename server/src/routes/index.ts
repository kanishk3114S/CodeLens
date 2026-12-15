import { Router } from 'express';
import { authRouter } from './auth.routes.js';
import * as ws from '../controllers/workspace.controller.js';
import * as sessions from '../controllers/sessions.controller.js';
import * as lab from '../controllers/lab.controller.js';
import * as versions from '../controllers/versions.controller.js';
import * as shared from '../controllers/shared.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { aiLimits, analysisLimiter, benchmarkLimiter, executionLimiter, labRunLimiter, pollLimiter, sharedLinkLimiter } from '../middleware/rateLimit.js';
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
// Opt-in read-only sharing: the owner creates or revokes the link; anyone with it can read the snapshot.
api.post('/sessions/:id/share', requireAuth, analysisLimiter, sessions.share);
api.delete('/sessions/:id/share', requireAuth, analysisLimiter, sessions.unshare);
api.get('/shared/:token', sharedLinkLimiter, shared.get);

// Phase 4: code intelligence lab. Every route authenticates, validates and is rate-limited per user.
api.post('/intelligence/understand', requireAuth, ...aiLimits, lab.understand);
api.post('/test-lab/generate', requireAuth, ...aiLimits, lab.generateTests);
api.post('/test-lab/run', requireAuth, labRunLimiter, lab.runTests);
api.post('/optimization/propose', requireAuth, ...aiLimits, lab.propose);
api.post('/optimization/compare', requireAuth, labRunLimiter, lab.compareAlternative);
api.post('/benchmarks', requireAuth, benchmarkLimiter, lab.benchmark);

api.get('/versions', requireAuth, versions.list);
api.post('/versions', requireAuth, analysisLimiter, versions.create);
// The AI summary counts against the AI limits inside the handler, only once the request is valid,
// both versions are the user's and the diff is small enough to summarise.
api.post('/versions/compare', requireAuth, analysisLimiter, versions.compare);
api.get('/versions/:id', requireAuth, versions.get);
api.patch('/versions/:id', requireAuth, analysisLimiter, versions.update);
api.delete('/versions/:id', requireAuth, analysisLimiter, versions.remove);
