import { AppError } from '../../utils/errors.js';
import type { ExecutionProvider } from './types.js';

/**
 * A server-wide cap on runs in flight at the execution provider. Per-user limits (rate limiter,
 * active-job cap) stop one account from flooding the provider; this stops many accounts together
 * from doing it. Runs beyond the cap wait in a bounded queue; when the queue is full, or a run has
 * waited too long, the request fails with 503 instead of piling up.
 */
export class Gate {
  private active = 0;
  private readonly waiting: Array<{ resolve: () => void; timer: NodeJS.Timeout }> = [];

  constructor(
    readonly maxActive: number,
    readonly maxQueued: number,
    readonly maxWaitMs: number,
    private readonly busy: () => AppError = executionBusy,
  ) {}

  get stats() {
    return { active: this.active, queued: this.waiting.length };
  }

  async run<T>(work: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await work();
    } finally {
      this.release();
    }
  }

  private acquire(): Promise<void> {
    if (this.active < this.maxActive) {
      this.active++;
      return Promise.resolve();
    }
    if (this.waiting.length >= this.maxQueued) {
      return Promise.reject(this.busy());
    }
    return new Promise((resolve, reject) => {
      const entry = {
        resolve: () => {
          clearTimeout(entry.timer);
          resolve();
        },
        timer: setTimeout(() => {
          const i = this.waiting.indexOf(entry);
          if (i !== -1) this.waiting.splice(i, 1);
          reject(this.busy());
        }, this.maxWaitMs),
      };
      this.waiting.push(entry);
    });
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next.resolve(); // the slot passes straight to the next run; active stays the same
    else this.active--;
  }
}

const executionBusy = () =>
  new AppError(503, 'execution_busy', 'The execution service is busy with other runs. Please try again in a moment.');

/** Wraps a provider so every run goes through the gate. Language listing is not gated. */
export function gated(provider: ExecutionProvider, gate: Gate): ExecutionProvider {
  return {
    name: provider.name,
    languages: () => provider.languages(),
    run: (input) => gate.run(() => provider.run(input)),
  };
}
