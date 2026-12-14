import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { User, type UserDoc } from '../models/User.js';
import { RefreshToken } from '../models/RefreshToken.js';
import { unauthorized } from '../utils/errors.js';

const ALGORITHM = 'HS256' as const;
// Tokens name who issued them and who they are for, so a token signed for anything else never passes.
const ISSUER = 'codelens-api';
const AUDIENCE = 'codelens-app';

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, env.BCRYPT_COST);
}

// Compared against when the email is unknown, so both failures take the same time.
let dummyHash: string | null = null;
export async function verifyPassword(password: string, hash: string | null): Promise<boolean> {
  if (!hash) {
    dummyHash ??= await bcrypt.hash('codelens-timing-equaliser', env.BCRYPT_COST);
    await bcrypt.compare(password, dummyHash);
    return false;
  }
  return bcrypt.compare(password, hash);
}

/** A short-lived access token: only the user id, the token version, iat and exp. */
export function signAccessToken(user: UserDoc): string {
  return jwt.sign({ tv: user.tokenVersion }, env.JWT_ACCESS_SECRET, {
    algorithm: ALGORITHM,
    subject: user.id as string,
    issuer: ISSUER,
    audience: AUDIENCE,
    expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
  });
}

export function verifyAccessToken(token: string): { userId: string; tokenVersion: number } {
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: [ALGORITHM], issuer: ISSUER, audience: AUDIENCE });
    if (typeof payload === 'string' || typeof payload.sub !== 'string' || typeof payload.tv !== 'number') {
      throw unauthorized();
    }
    return { userId: payload.sub, tokenVersion: payload.tv };
  } catch {
    throw unauthorized();
  }
}

const hashRefreshToken = (raw: string) =>
  crypto.createHmac('sha256', env.REFRESH_TOKEN_SECRET).update(raw).digest('hex');

const refreshExpiry = () => new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

/** Creates a refresh token; only its HMAC is stored. Returns the raw value for the cookie. */
export async function issueRefreshToken(userId: string, userAgent: string | undefined, familyId: string = crypto.randomUUID()) {
  const raw = crypto.randomBytes(48).toString('base64url');
  const doc = await RefreshToken.create({
    userId,
    tokenHash: hashRefreshToken(raw),
    familyId,
    userAgent: userAgent?.slice(0, 300),
    expiresAt: refreshExpiry(),
  });
  return { raw, doc };
}

/**
 * Rotates a refresh token: the presented one is revoked and a new one in the same family is issued.
 * Presenting a token that was already rotated or revoked revokes its whole family (reuse detection).
 */
export async function rotateRefreshToken(raw: string, userAgent: string | undefined) {
  const tokenHash = hashRefreshToken(raw);
  const existing = await RefreshToken.findOne({ tokenHash });
  if (!existing) throw unauthorized();

  if (existing.revokedAt) {
    await RefreshToken.updateMany({ familyId: existing.familyId, revokedAt: null }, { revokedAt: new Date() });
    throw unauthorized('This session was signed out. Please log in again.');
  }
  if (existing.expiresAt.getTime() <= Date.now()) throw unauthorized();

  // Revoke atomically: of two concurrent refreshes with the same token, only one wins.
  const claimed = await RefreshToken.findOneAndUpdate(
    { _id: existing._id, revokedAt: null },
    { revokedAt: new Date() },
    { returnDocument: 'after' },
  );
  if (!claimed) {
    await RefreshToken.updateMany({ familyId: existing.familyId, revokedAt: null }, { revokedAt: new Date() });
    throw unauthorized('This session was signed out. Please log in again.');
  }

  const user = await User.findById(existing.userId);
  if (!user) throw unauthorized();

  const next = await issueRefreshToken(user.id as string, userAgent, existing.familyId);
  await RefreshToken.updateOne({ _id: existing._id }, { replacedBy: next.doc._id });
  return { user, raw: next.raw };
}

export async function revokeRefreshToken(raw: string): Promise<void> {
  await RefreshToken.updateOne({ tokenHash: hashRefreshToken(raw), revokedAt: null }, { revokedAt: new Date() });
}

export async function revokeAllForUser(userId: string): Promise<void> {
  await RefreshToken.updateMany({ userId, revokedAt: null }, { revokedAt: new Date() });
  await User.updateOne({ _id: userId }, { $inc: { tokenVersion: 1 } });
}
