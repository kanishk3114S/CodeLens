import { z } from 'zod';

/**
 * The input contract: an explicit, user-chosen description of what a program reads from stdin. It is
 * what makes generated inputs checkable (Edge Case Lab) and benchmark inputs generatable (Complexity
 * Visualizer). "custom" means the format is described in words only: such inputs are run but marked
 * as not validated, and no benchmark input can be generated for them.
 */

const SAFE = 1e15;
const int = (min: number, max: number) => z.number().int().min(min).max(max);
const value = int(-SAFE, SAFE);

export const MAX_ARRAY_LENGTH = 200_000;
export const MAX_STRING_LENGTH = 200_000;

export const inputContract = z
  .discriminatedUnion('kind', [
    z.object({
      kind: z.literal('integer'),
      valueMin: value,
      valueMax: value,
    }),
    z.object({
      kind: z.literal('integer_array'),
      /** true: the first line holds the length n, the next line(s) the n values; false: values only. */
      lengthLine: z.boolean(),
      minLength: int(0, MAX_ARRAY_LENGTH),
      maxLength: int(0, MAX_ARRAY_LENGTH),
      valueMin: value,
      valueMax: value,
    }),
    z.object({
      kind: z.literal('integer_array_with_target'),
      /** Layout: n, then the n values, then one target integer. */
      minLength: int(0, MAX_ARRAY_LENGTH),
      maxLength: int(0, MAX_ARRAY_LENGTH),
      valueMin: value,
      valueMax: value,
      targetMin: value,
      targetMax: value,
    }),
    z.object({
      kind: z.literal('string'),
      minLength: int(0, MAX_STRING_LENGTH),
      maxLength: int(0, MAX_STRING_LENGTH),
      alphabet: z.enum(['lowercase', 'alphanumeric', 'binary', 'printable']),
    }),
    z.object({
      kind: z.literal('custom'),
      description: z.string().trim().min(1, 'Describe the input format.').max(2000),
    }),
  ])
  .superRefine((c, ctx) => {
    const bad = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if ('valueMin' in c && c.valueMin > c.valueMax) bad('valueMax', 'The largest value must not be below the smallest.');
    if ('minLength' in c && c.minLength > c.maxLength) bad('maxLength', 'The longest length must not be below the shortest.');
    if (c.kind === 'integer_array_with_target' && c.targetMin > c.targetMax) bad('targetMax', 'The largest target must not be below the smallest.');
  });

export type InputContract = z.infer<typeof inputContract>;

export function describeContract(c: InputContract): string {
  switch (c.kind) {
    case 'integer':
      return `One integer between ${c.valueMin} and ${c.valueMax}.`;
    case 'integer_array':
      return `${c.lengthLine ? 'A first line with n, then n' : 'Between ' + c.minLength + ' and ' + c.maxLength} integers${c.lengthLine ? ` (${c.minLength} ≤ n ≤ ${c.maxLength})` : ''}, each between ${c.valueMin} and ${c.valueMax}, separated by whitespace.`;
    case 'integer_array_with_target':
      return `A first line with n (${c.minLength} ≤ n ≤ ${c.maxLength}), then n integers between ${c.valueMin} and ${c.valueMax}, then one target between ${c.targetMin} and ${c.targetMax}.`;
    case 'string':
      return `One line: a ${c.alphabet} string of ${c.minLength} to ${c.maxLength} characters.`;
    case 'custom':
      return c.description;
  }
}

/* ---------------------------------------------------------------- validation */

export const MAX_CASE_INPUT_BYTES = 4096;
const MAX_CASE_LINES = 500;

export interface InputCheck {
  /** valid: matches the contract; invalid: breaks it (or a basic limit); unverified: no checkable contract. */
  status: 'valid' | 'invalid' | 'unverified';
  problems: string[];
}

/** Limits every test input must meet, with or without a contract. */
export function basicProblems(input: string): string[] {
  const problems: string[] = [];
  if (Buffer.byteLength(input, 'utf8') > MAX_CASE_INPUT_BYTES) problems.push(`The input is larger than ${MAX_CASE_INPUT_BYTES / 1024} KB.`);
  if (input.split('\n').length > MAX_CASE_LINES) problems.push(`The input has more than ${MAX_CASE_LINES} lines.`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(input)) problems.push('The input contains control characters.');
  return problems;
}

const INT = /^[+-]?\d+$/;
const ALPHABETS: Record<string, RegExp> = {
  lowercase: /^[a-z]*$/,
  alphanumeric: /^[A-Za-z0-9]*$/,
  binary: /^[01]*$/,
  printable: /^[\x20-\x7E]*$/,
};

function readInts(tokens: string[], what: string, min: number, max: number, problems: string[]): number[] | null {
  const out: number[] = [];
  for (const t of tokens) {
    if (!INT.test(t)) {
      problems.push(`${what}: "${t.slice(0, 20)}" is not an integer.`);
      return null;
    }
    const v = Number(t);
    if (!Number.isSafeInteger(v) || v < min || v > max) {
      problems.push(`${what}: ${t.slice(0, 20)} is outside ${min} to ${max}.`);
      return null;
    }
    out.push(v);
  }
  return out;
}

export function validateInput(contract: InputContract | null, input: string): InputCheck {
  const problems = basicProblems(input);
  if (problems.length) return { status: 'invalid', problems };
  if (!contract || contract.kind === 'custom') return { status: 'unverified', problems: [] };

  const text = input.replace(/\r\n?/g, '\n');
  const tokens = text.split(/\s+/).filter(Boolean);
  switch (contract.kind) {
    case 'integer': {
      if (tokens.length !== 1) problems.push(`Expected exactly one integer, found ${tokens.length} tokens.`);
      else readInts(tokens, 'Value', contract.valueMin, contract.valueMax, problems);
      break;
    }
    case 'integer_array': {
      let values = tokens;
      if (contract.lengthLine) {
        if (!tokens.length) {
          problems.push('Expected the length n first, but the input is empty.');
          break;
        }
        const n = readInts([tokens[0]], 'Length n', contract.minLength, contract.maxLength, problems);
        if (!n) break;
        values = tokens.slice(1);
        if (values.length !== n[0]) problems.push(`n is ${n[0]} but ${values.length} values follow.`);
      } else if (values.length < contract.minLength || values.length > contract.maxLength) {
        problems.push(`Expected ${contract.minLength} to ${contract.maxLength} values, found ${values.length}.`);
      }
      if (!problems.length) readInts(values, 'Value', contract.valueMin, contract.valueMax, problems);
      break;
    }
    case 'integer_array_with_target': {
      if (!tokens.length) {
        problems.push('Expected the length n first, but the input is empty.');
        break;
      }
      const n = readInts([tokens[0]], 'Length n', contract.minLength, contract.maxLength, problems);
      if (!n) break;
      if (tokens.length !== n[0] + 2) {
        problems.push(`Expected n = ${n[0]} values and one target (${n[0] + 2} numbers in all), found ${tokens.length}.`);
        break;
      }
      if (readInts(tokens.slice(1, -1), 'Value', contract.valueMin, contract.valueMax, problems)) {
        readInts(tokens.slice(-1), 'Target', contract.targetMin, contract.targetMax, problems);
      }
      break;
    }
    case 'string': {
      const lines = text.replace(/\n+$/, '').split('\n');
      if (lines.length !== 1) problems.push(`Expected one line, found ${lines.length}.`);
      else {
        const s = lines[0];
        if (s.length < contract.minLength || s.length > contract.maxLength) problems.push(`Expected ${contract.minLength} to ${contract.maxLength} characters, found ${s.length}.`);
        if (!ALPHABETS[contract.alphabet].test(s)) problems.push(`The string has characters outside the ${contract.alphabet} alphabet.`);
      }
      break;
    }
  }
  return { status: problems.length ? 'invalid' : 'valid', problems };
}

/* ---------------------------------------------------------------- reproducible generation (benchmarks) */

export type Profile = 'random' | 'sorted' | 'reversed' | 'duplicates' | 'all_equal' | 'value';

/** Profiles that make sense for a contract. Custom contracts have none: their format cannot be generated. */
export function profilesFor(c: InputContract): Profile[] {
  switch (c.kind) {
    case 'integer':
      return ['value'];
    case 'integer_array':
    case 'integer_array_with_target':
      return ['random', 'sorted', 'reversed', 'duplicates', 'all_equal'];
    case 'string':
      return ['random', 'all_equal'];
    case 'custom':
      return [];
  }
}

/** The size range a benchmark may use: array or string length, or the value itself for a single integer. */
export function sizeRange(c: InputContract): { min: number; max: number } | null {
  switch (c.kind) {
    case 'integer':
      return { min: Math.max(0, c.valueMin), max: c.valueMax };
    case 'integer_array':
    case 'integer_array_with_target':
    case 'string':
      return { min: c.minLength, max: c.maxLength };
    case 'custom':
      return null;
  }
}

/** mulberry32: a small seeded PRNG, so the same seed always generates the same input. */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const CHARS: Record<string, string> = {
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  alphanumeric: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
  binary: '01',
  printable: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789 .,;:!?-_',
};

/** Generates one stdin for a contract, profile, size and seed. Deterministic: same arguments, same text. */
export function generateInput(c: InputContract, profile: Profile, size: number, seed: number): string {
  const rand = prng(seed);
  const between = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
  const ints = (n: number, lo: number, hi: number) => {
    let xs: number[];
    if (profile === 'all_equal') xs = new Array(n).fill(between(lo, hi));
    else if (profile === 'duplicates') {
      const pool = Array.from({ length: Math.max(1, Math.min(5, hi - lo + 1)) }, () => between(lo, hi));
      xs = Array.from({ length: n }, () => pool[Math.floor(rand() * pool.length)]);
    } else xs = Array.from({ length: n }, () => between(lo, hi));
    if (profile === 'sorted') xs.sort((x, y) => x - y);
    if (profile === 'reversed') xs.sort((x, y) => y - x);
    return xs;
  };
  switch (c.kind) {
    case 'integer':
      return `${size}\n`;
    case 'integer_array': {
      const xs = ints(size, c.valueMin, c.valueMax).join(' ');
      return c.lengthLine ? `${size}\n${xs}\n` : `${xs}\n`;
    }
    case 'integer_array_with_target':
      return `${size}\n${ints(size, c.valueMin, c.valueMax).join(' ')}\n${between(c.targetMin, c.targetMax)}\n`;
    case 'string': {
      const alphabet = CHARS[c.alphabet];
      if (profile === 'all_equal') return `${alphabet[between(0, alphabet.length - 1)].repeat(size)}\n`;
      let s = '';
      for (let i = 0; i < size; i++) s += alphabet[Math.floor(rand() * alphabet.length)];
      return `${s}\n`;
    }
    case 'custom':
      throw new Error('custom contracts cannot be generated');
  }
}
