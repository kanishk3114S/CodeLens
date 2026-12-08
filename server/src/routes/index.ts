import { Router } from 'express';
import { authRouter } from './auth.routes.js';
import * as ws from '../controllers/workspace.controller.js';
import * as sessions from '../controllers/sessions.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { aiLimiter, analysisLimiter, executionLimiter, pollLimiter } from '../middleware/rateLimit.js';
import { dbReady } from '../config/db.js';

export const api = Router();

api.get('/health', (_req, res) => {
  res.status(dbReady() ? 200 : 503).json({ status: dbReady() ? 'ok' : 'degraded', database: dbReady() ? 'connected' : 'disconnected' });
});

api.use('/auth', authRouter);

api.get('/capabilities', ws.capabilities);
api.post('/executions', requireAuth, executionLimiter, ws.execute);
api.post('/analysis/complexity', requireAuth, analysisLimiter, ws.complexity);
api.post('/analysis/ai', requireAuth, aiLimiter, ws.aiReview);
// The unified pipeline: execution + static analysis + AI review + score (+ optional save), polled by id.
api.post('/analysis', requireAuth, executionLimiter, aiLimiter, ws.startFullAnalysis);
api.get('/analysis/:id', requireAuth, pollLimiter, ws.getFullAnalysis);

api.get('/sessions', requireAuth, sessions.list);
api.get('/sessions/:id', requireAuth, sessions.get);
api.patch('/sessions/:id', requireAuth, sessions.rename);
api.delete('/sessions/:id', requireAuth, sessions.remove);
