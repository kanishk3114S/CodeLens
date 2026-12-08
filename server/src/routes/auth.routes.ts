import { Router } from 'express';
import * as auth from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { requireAppOrigin } from '../middleware/origin.js';
import { authIpLimiter, loginAccountLimiter, refreshLimiter } from '../middleware/rateLimit.js';

export const authRouter = Router();
authRouter.post('/register', authIpLimiter, auth.register);
authRouter.post('/login', authIpLimiter, loginAccountLimiter, auth.login);
authRouter.post('/refresh', requireAppOrigin, refreshLimiter, auth.refresh);
authRouter.post('/logout', requireAppOrigin, auth.logout);
authRouter.post('/logout-all', requireAuth, auth.logoutAll);
authRouter.get('/me', requireAuth, auth.me);
