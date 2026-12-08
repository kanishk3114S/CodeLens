import type { RequestHandler } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

/**
 * Cookie-authenticated endpoints (refresh, logout) only accept browser requests from the app's own origin.
 * Requests with no Origin header are not browser cross-site requests, and SameSite=Strict covers the cookie.
 */
export const requireAppOrigin: RequestHandler = (req, _res, next) => {
  const origin = req.get('origin');
  if (origin && origin !== env.CLIENT_ORIGIN) {
    throw new AppError(403, 'forbidden_origin', 'This request is not allowed from this origin.');
  }
  next();
};
