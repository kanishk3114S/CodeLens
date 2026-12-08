import type { AiReviewOutput } from '../../src/services/ai/schema.js';
import type { ExecutionResult } from '../../src/services/execution/types.js';

/** A schema-valid model reply; override any part. Test fixture only, never shown to users. */
export function reviewOutput(over: Partial<AiReviewOutput> = {}): AiReviewOutput {
  return {
    summary: 'Sums the input.',
    alreadyEfficient: true,
    efficiencyVerdict: 'Linear, which is optimal here.',
    strengths: ['Clear loop'],
    issues: [],
    patterns: [],
    optimizations: [],
    complexityDisagreement: null,
    nextSteps: [],
    limitations: [],
    ...over,
  };
}

export interface FakeCall { system: string; user: string }

/** A stand-in for the Anthropic client: each call answers with the next reply (a value, or a function that throws). */
export function fakeAiClient(replies: Array<unknown | (() => never)>, opts: { stopReason?: string } = {}) {
  const calls: FakeCall[] = [];
  let i = 0;
  const client = {
    beta: {
      messages: {
        parse: async (args: { system: string; messages: Array<{ content: string }> }) => {
          calls.push({ system: args.system, user: args.messages[0].content });
          const r = replies[Math.min(i++, replies.length - 1)];
          if (typeof r === 'function') (r as () => never)();
          return { parsed_output: r, stop_reason: opts.stopReason ?? 'end_turn', model: 'fake-model' };
        },
      },
    },
  };
  return { client: client as never, calls };
}

export function executionResult(over: Partial<ExecutionResult> = {}): ExecutionResult {
  return {
    status: 'success',
    statusDescription: 'Accepted',
    stdout: '6\n',
    stderr: '',
    compileOutput: '',
    timeMs: 12,
    memoryKb: 3200,
    truncated: false,
    provider: 'judge0',
    runtime: 'Python 3.8',
    limits: { cpuTimeSeconds: 5, memoryKb: 256000 },
    ranAt: new Date().toISOString(),
    ...over,
  };
}

export interface FakeRun { language: string; code: string; stdin: string }

/**
 * A stand-in execution provider: answer(run) decides each result. Tracks every run and the most runs
 * in flight at once, so tests can check concurrency limits. Test fixture only.
 */
export function fakeProvider(answer: (run: FakeRun, index: number) => Partial<ExecutionResult> | Error, opts: { delayMs?: number } = {}) {
  const runs: FakeRun[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const provider = {
    name: 'fake',
    languages: async () => [],
    run: async (input: FakeRun) => {
      const index = runs.length;
      runs.push(input);
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        await new Promise((r) => setTimeout(r, opts.delayMs ?? 2));
        const a = answer(input, index);
        if (a instanceof Error) throw a;
        return executionResult(a);
      } finally {
        inFlight--;
      }
    },
  };
  return { provider, runs, maxInFlight: () => maxInFlight };
}
