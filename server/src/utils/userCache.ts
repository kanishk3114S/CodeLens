import { createHash } from 'node:crypto';

/**
 * A small in-memory cache for expensive per-user results (AI explanations, generated tests, proposals).
 * Every key starts with the user id, so one user's private source or AI output is never served to
 * another. Identical concurrent requests share one in-flight promise; a failure is not cached.
 */
export class UserCache<T> {
  private entries = new Map<string, { value: Promise<T>; expires: number }>();

  constructor(
    private readonly maxEntries: number,
    private readonly ttlMs: number,
  ) {}

  static key(userId: string, parts: unknown): string {
    return `${userId}:${createHash('sha256').update(JSON.stringify(parts)).digest('hex')}`;
  }

  /** The cached value for this user and these inputs, or the result of make() (stored on success). */
  async getOrCreate(userId: string, parts: unknown, make: () => Promise<T>): Promise<{ value: T; cached: boolean }> {
    const key = UserCache.key(userId, parts);
    const now = Date.now();
    const hit = this.entries.get(key);
    if (hit && hit.expires > now) {
      // refresh its position so the least recently used entry is evicted first
      this.entries.delete(key);
      this.entries.set(key, hit);
      return { value: await hit.value, cached: true };
    }
    const value = make();
    this.entries.set(key, { value, expires: now + this.ttlMs });
    while (this.entries.size > this.maxEntries) this.entries.delete(this.entries.keys().next().value as string);
    try {
      return { value: await value, cached: false };
    } catch (err) {
      if (this.entries.get(key)?.value === value) this.entries.delete(key);
      throw err;
    }
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

export const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
