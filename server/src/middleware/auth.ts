import type { Request, RequestHandler } from 'express';
import { User } from '../models/User.js';
import { verifyAccessToken } from '../services/auth.service.js';
import { unauthorized } from '../utils/errors.js';

declare module 'express-serve-static-core' {
  interface Request {
    userId?: string;
  }
}

/** Requires a valid, unexpired access token whose token version still matches the user's. */
export const requireAuth: RequestHandler = async (req, _res, next) => {
  const header = req.get('authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) throw unauthorized('Please log in to continue.');
  const { userId, tokenVersion } = verifyAccessToken(match[1]);
  const user = await User.findById(userId).select('tokenVersion').lean();
  if (!user || user.tokenVersion !== tokenVersion) throw unauthorized();
  req.userId = userId;
  next();
};

/** The authenticated user's id; only valid behind requireAuth. */
export function authUserId(req: Request): string {
  if (!req.userId) throw unauthorized();
  return req.userId;
}
