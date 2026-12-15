import { createHash, randomBytes } from 'node:crypto';

/**
 * Read-only share links for saved sessions. A link carries a random 256-bit token (43 base64url
 * characters); the database keeps only its SHA-256, so a copy of the database holds no working link
 * and a link cannot be read back, only replaced or revoked.
 */
export const SHARE_TOKEN = /^[A-Za-z0-9_-]{43}$/;

export const newShareToken = (): string => randomBytes(32).toString('base64url');

export const hashShareToken = (token: string): string => createHash('sha256').update(token).digest('hex');

/** The client route that shows a shared session. */
export const sharePath = (token: string): string => `/share/${token}`;
