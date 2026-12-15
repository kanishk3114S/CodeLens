import type { RequestHandler } from 'express';
import { appOrigins } from '../config/env.js';
import { AppError } from '../utils/errors.js';

/**
 * Cookie-authenticated endpoints (refresh, logout) only accept browser requests from the app's own origin
 * (CLIENT_ORIGIN; in development also the local `vite preview` origin, see allowedAppOrigins).
 * Requests with no Origin header are not browser cross-site requests, and SameSite=Strict covers the cookie.
 * Browsers also label every request with Sec-Fetch-Site, which a page cannot forge: anything another
 * site started ("cross-site", or "same-site" from a sibling subdomain) is refused as well.
 */
export const requireAppOrigin: RequestHandler = (req, _res, next) => {
  const origin = req.get('origin');
  const site = req.get('sec-fetch-site');
  if ((origin && !appOrigins.has(origin)) || site === 'cross-site' || site === 'same-site') {
    throw new AppError(403, 'forbidden_origin', 'This request is not allowed from this origin.');
  }
  next();
};
