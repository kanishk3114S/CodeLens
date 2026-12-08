import type { Request, Response, CookieOptions } from 'express';
import { z } from 'zod';
import { env, isProduction } from '../config/env.js';
import { User, publicUser, type UserDoc } from '../models/User.js';
import {
  hashPassword,
  issueRefreshToken,
  revokeAllForUser,
  revokeRefreshToken,
  rotateRefreshToken,
  signAccessToken,
  verifyPassword,
} from '../services/auth.service.js';
import { authUserId } from '../middleware/auth.js';
import { AppError, unauthorized } from '../utils/errors.js';
import { validate } from '../utils/validate.js';

export const REFRESH_COOKIE = 'cl_refresh';
const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: isProduction,
  sameSite: 'strict',
  path: '/api/v1/auth',
};

const email = z.string().trim().toLowerCase().max(254).email('Enter a valid email address.');
const registerSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name.').max(80, 'Use 80 characters or fewer.'),
  email,
  password: z
    .string()
    .min(8, 'Use at least 8 characters.')
    .max(128, 'Use 128 characters or fewer.')
    .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'Use at least one letter and one number.'),
});
const loginSchema = z.object({ email, password: z.string().min(1, 'Enter your password.').max(128) });

async function startSession(req: Request, res: Response, user: UserDoc, status: number) {
  const { raw } = await issueRefreshToken(user.id as string, req.get('user-agent'));
  res.cookie(REFRESH_COOKIE, raw, { ...cookieOptions, maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400_000 });
  res.status(status).json({ user: publicUser(user), accessToken: signAccessToken(user), expiresIn: env.ACCESS_TOKEN_TTL_SECONDS });
}

export async function register(req: Request, res: Response) {
  const input = validate(registerSchema, req.body);
  if (await User.exists({ email: input.email })) {
    throw new AppError(409, 'email_taken', 'An account with this email already exists.', { email: 'Already registered.' });
  }
  let user: UserDoc;
  try {
    user = await User.create({ name: input.name, email: input.email, passwordHash: await hashPassword(input.password) });
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      throw new AppError(409, 'email_taken', 'An account with this email already exists.', { email: 'Already registered.' });
    }
    throw err;
  }
  await startSession(req, res, user, 201);
}

export async function login(req: Request, res: Response) {
  const input = validate(loginSchema, req.body);
  const user = await User.findOne({ email: input.email }).select('+passwordHash');
  const ok = await verifyPassword(input.password, user?.passwordHash ?? null);
  if (!user || !ok) throw new AppError(401, 'invalid_credentials', 'Incorrect email or password.');
  await startSession(req, res, user, 200);
}

export async function refresh(req: Request, res: Response) {
  const raw = req.cookies?.[REFRESH_COOKIE];
  if (typeof raw !== 'string' || !raw) throw unauthorized('Please log in to continue.');
  try {
    const { user, raw: next } = await rotateRefreshToken(raw, req.get('user-agent'));
    res.cookie(REFRESH_COOKIE, next, { ...cookieOptions, maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400_000 });
    res.json({ user: publicUser(user), accessToken: signAccessToken(user), expiresIn: env.ACCESS_TOKEN_TTL_SECONDS });
  } catch (err) {
    res.clearCookie(REFRESH_COOKIE, cookieOptions);
    throw err;
  }
}

export async function logout(req: Request, res: Response) {
  const raw = req.cookies?.[REFRESH_COOKIE];
  if (typeof raw === 'string' && raw) await revokeRefreshToken(raw);
  res.clearCookie(REFRESH_COOKIE, cookieOptions);
  res.status(204).end();
}

export async function logoutAll(req: Request, res: Response) {
  await revokeAllForUser(authUserId(req));
  res.clearCookie(REFRESH_COOKIE, cookieOptions);
  res.status(204).end();
}

export async function me(req: Request, res: Response) {
  const user = await User.findById(authUserId(req));
  if (!user) throw unauthorized();
  res.json({ user: publicUser(user) });
}
