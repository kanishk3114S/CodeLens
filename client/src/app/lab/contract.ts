/**
 * Client copies of the input-contract helpers the server uses (services/testlab/contract.ts). The server
 * validates everything again; these only drive the form. Pure, with type-only imports.
 */
import type { InputContract, Profile } from '../types';

export type ContractKind = InputContract['kind'];

export const CONTRACT_KINDS: Array<{ id: ContractKind; label: string }> = [
  { id: 'integer_array', label: 'Integer array' },
  { id: 'integer_array_with_target', label: 'Array and a target' },
  { id: 'integer', label: 'One integer' },
  { id: 'string', label: 'One string' },
  { id: 'custom', label: 'Other (describe it)' },
];

export function defaultContract(kind: ContractKind): InputContract {
  switch (kind) {
    case 'integer':
      return { kind, valueMin: 0, valueMax: 1_000_000 };
    case 'integer_array':
      return { kind, lengthLine: true, minLength: 1, maxLength: 100_000, valueMin: -1_000_000_000, valueMax: 1_000_000_000 };
    case 'integer_array_with_target':
      return { kind, minLength: 1, maxLength: 100_000, valueMin: -1_000_000_000, valueMax: 1_000_000_000, targetMin: -1_000_000_000, targetMax: 1_000_000_000 };
    case 'string':
      return { kind, minLength: 1, maxLength: 100_000, alphabet: 'lowercase' };
    case 'custom':
      return { kind, description: '' };
  }
}

export const PROFILE_LABEL: Record<Profile, string> = {
  random: 'Random values',
  sorted: 'Sorted',
  reversed: 'Reverse sorted',
  duplicates: 'Many duplicates',
  all_equal: 'All equal',
  value: 'The value itself',
};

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

/** What "size" means for the contract, and its range. */
export function sizeRange(c: InputContract): { min: number; max: number; meaning: string } | null {
  switch (c.kind) {
    case 'integer':
      return { min: Math.max(0, c.valueMin), max: c.valueMax, meaning: 'the input value' };
    case 'integer_array':
    case 'integer_array_with_target':
      return { min: c.minLength, max: c.maxLength, meaning: 'the array length' };
    case 'string':
      return { min: c.minLength, max: c.maxLength, meaning: 'the string length' };
    case 'custom':
      return null;
  }
}

/** Problems that make the contract unusable, keyed by field, before anything is sent. */
export function contractProblems(c: InputContract): Record<string, string> {
  const out: Record<string, string> = {};
  const whole = (key: string, v: number) => {
    if (!Number.isFinite(v) || !Number.isInteger(v)) out[key] = 'Enter a whole number.';
  };
  if ('valueMin' in c) {
    whole('valueMin', c.valueMin);
    whole('valueMax', c.valueMax);
    if (!out.valueMax && c.valueMin > c.valueMax) out.valueMax = 'Must not be below the smallest value.';
  }
  if ('minLength' in c) {
    whole('minLength', c.minLength);
    whole('maxLength', c.maxLength);
    if (c.minLength < 0) out.minLength = 'Must be 0 or more.';
    if (!out.maxLength && c.minLength > c.maxLength) out.maxLength = 'Must not be below the shortest length.';
    if (c.maxLength > 200_000) out.maxLength = 'At most 200000.';
  }
  if (c.kind === 'integer_array_with_target') {
    whole('targetMin', c.targetMin);
    whole('targetMax', c.targetMax);
    if (!out.targetMax && c.targetMin > c.targetMax) out.targetMax = 'Must not be below the smallest target.';
  }
  if (c.kind === 'custom' && !c.description.trim()) out.description = 'Describe the input format.';
  return out;
}
