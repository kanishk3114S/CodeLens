import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import type { Request, RequestHandler, Response } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

const limited = (message: string) => ({ error: { code: 'rate_limited', message } });

const base = { standardHeaders: 'draft-8' as const, legacyHeaders: false };

/**
 * Every API request, per IP: a ceiling well above normal use (status polling included) that stops
 * floods and scraping of the endpoints that have no limit of their own.
 */
export const globalIpLimiter = rateLimit({
  ...base,
  windowMs: 5 * 60 * 1000,
  limit: 600,
  message: limited('Too many requests from this network. Please slow down.'),
});

/** Register and login, per IP. */
export const authIpLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 30,
  message: limited('Too many attempts from this network. Please wait a few minutes and try again.'),
});

/** Login, per account (normalised email), to slow credential stuffing against one user. */
export const loginAccountLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 10,
  keyGenerator: (req: Request) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    return email ? `acct:${email}` : `ip:${ipKeyGenerator(req.ip ?? '')}`;
  },
  message: limited('Too many sign-in attempts for this account. Please wait a few minutes and try again.'),
});

export const refreshLimiter = rateLimit({
  ...base,
  windowMs: 15 * 60 * 1000,
  limit: 120,
  message: limited('Too many session refreshes. Please wait a moment.'),
});

const perUser = (req: Request) => (req.userId ? `user:${req.userId}` : `ip:${ipKeyGenerator(req.ip ?? '')}`);

export const executionLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: 15,
  keyGenerator: perUser,
  message: limited('You are running code too often. Please wait a minute.'),
});

export const analysisLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: 30,
  keyGenerator: perUser,
  message: limited('Too many analysis requests. Please wait a minute.'),
});

// The AI limits pass an AppError on instead of answering themselves (the response is the same 429 in
// the usual error shape), so consumeAiAllowance can also apply them in the middle of a request.
const aiLimitHandler = (message: string): RequestHandler => (_req, _res, next) => next(new AppError(429, 'rate_limited', message));

export const aiLimiter = rateLimit({
  ...base,
  windowMs: 60 * 60 * 1000,
  limit: 30,
  keyGenerator: perUser,
  handler: aiLimitHandler('You have reached the AI review limit for this hour.'),
});

/** AI requests per account per day (AI_DAILY_LIMIT_PER_USER), so one account cannot use up the provider quota. */
export const aiDailyLimiter = rateLimit({
  ...base,
  windowMs: 24 * 60 * 60 * 1000,
  limit: env.AI_DAILY_LIMIT_PER_USER,
  keyGenerator: perUser,
  handler: aiLimitHandler('You have reached the daily AI limit for your account. It resets within 24 hours.'),
});

/** Both AI limits, hourly then daily. */
export const aiLimits: RequestHandler[] = [aiLimiter, aiDailyLimiter];

/**
 * Counts one AI request against both AI limits from inside a handler, for requests that call the AI
 * only sometimes (a version comparison with a summary): rejects with the 429 AppError when either
 * limit is reached. Nothing is counted for requests that never get this far.
 */
export const consumeAiAllowance = (req: Request, res: Response): Promise<void> =>
  new Promise((resolve, reject) => {
    void aiLimiter(req, res, (err?: unknown) => {
      if (err) return reject(err);
      void aiDailyLimiter(req, res, (err2?: unknown) => (err2 ? reject(err2) : resolve()));
    });
  });

/** Opening shared links, per IP (the endpoint needs no account). Tokens are 256-bit, so this is about load, not guessing. */
export const sharedLinkLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: 60,
  message: limited('Too many shared links opened from this network. Please wait a minute.'),
});

/** Status polling for a running analysis: cheap reads, but still bounded per user. */
export const pollLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: 240,
  keyGenerator: perUser,
  message: limited('Checking analysis status too often. Please wait a moment.'),
});

/** Test-case runs and alternative comparisons: each request can mean many executions. */
export const labRunLimiter = rateLimit({
  ...base,
  windowMs: 60 * 1000,
  limit: 6,
  keyGenerator: perUser,
  message: limited('Too many test runs or comparisons. Please wait a minute.'),
});

/** Benchmarks run up to 15 executions each, so they are limited per hour. */
export const benchmarkLimiter = rateLimit({
  ...base,
  windowMs: 60 * 60 * 1000,
  limit: 6,
  keyGenerator: perUser,
  message: limited('You have reached the benchmark limit for this hour.'),
});
