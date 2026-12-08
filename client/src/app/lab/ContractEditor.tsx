/**
 * The input contract: what the program reads from stdin, chosen by the user. It makes generated test
 * inputs checkable and benchmark inputs generatable. Shared by the Edge Case Lab and the benchmark, so
 * it is described once.
 */
import { useId } from 'react';
import type { InputContract } from '../types';
import { CONTRACT_KINDS, contractProblems, defaultContract, type ContractKind } from './contract';

interface Props {
  value: InputContract | null;
  onChange: (next: InputContract | null) => void;
  /** Whether "not specified" is allowed (the Edge Case Lab can infer the format; a benchmark cannot). */
  optional?: boolean;
  disabled?: boolean;
}

function NumberField({ label, value, onChange, error, disabled }: { label: string; value: number; onChange: (v: number) => void; error?: string; disabled?: boolean }) {
  const id = useId();
  return (
    <div className="mini-field">
      <label htmlFor={id} className="mini-field__label">
        {label}
      </label>
      <input
        id={id}
        className="input input--sm"
        inputMode="numeric"
        value={Number.isFinite(value) ? String(value) : ''}
        onChange={(e) => onChange(e.target.value.trim() === '' || e.target.value.trim() === '-' ? NaN : Number(e.target.value))}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-err` : undefined}
        disabled={disabled}
      />
      {error && (
        <p className="field__error" id={`${id}-err`}>
          {error}
        </p>
      )}
    </div>
  );
}

export default function ContractEditor({ value, onChange, optional = false, disabled }: Props) {
  const kindId = useId();
  const descId = useId();
  const problems = value ? contractProblems(value) : {};
  const set = (patch: Partial<Record<string, unknown>>) => value && onChange({ ...value, ...patch } as InputContract);

  return (
    <fieldset className="contract" disabled={disabled}>
      <legend className="contract__legend">Input contract</legend>
      <p className="fine">What the program reads from standard input. Generated inputs are checked against it, and benchmark inputs are built from it.</p>
      <div className="mini-field">
        <label htmlFor={kindId} className="mini-field__label">
          Format
        </label>
        <select
          id={kindId}
          className="select"
          value={value?.kind ?? ''}
          onChange={(e) => onChange(e.target.value ? defaultContract(e.target.value as ContractKind) : null)}
        >
          {optional && <option value="">Not specified (infer from the code)</option>}
          {CONTRACT_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
      </div>

      {value?.kind === 'integer_array' && (
        <label className="check check--inline">
          <input type="checkbox" checked={value.lengthLine} onChange={(e) => set({ lengthLine: e.target.checked })} />
          The first line holds the length n
        </label>
      )}

      {value && 'minLength' in value && (
        <div className="contract__grid">
          <NumberField label="Shortest length" value={value.minLength} onChange={(v) => set({ minLength: v })} error={problems.minLength} />
          <NumberField label="Longest length" value={value.maxLength} onChange={(v) => set({ maxLength: v })} error={problems.maxLength} />
        </div>
      )}
      {value && 'valueMin' in value && (
        <div className="contract__grid">
          <NumberField label="Smallest value" value={value.valueMin} onChange={(v) => set({ valueMin: v })} error={problems.valueMin} />
          <NumberField label="Largest value" value={value.valueMax} onChange={(v) => set({ valueMax: v })} error={problems.valueMax} />
        </div>
      )}
      {value?.kind === 'integer_array_with_target' && (
        <div className="contract__grid">
          <NumberField label="Smallest target" value={value.targetMin} onChange={(v) => set({ targetMin: v })} error={problems.targetMin} />
          <NumberField label="Largest target" value={value.targetMax} onChange={(v) => set({ targetMax: v })} error={problems.targetMax} />
        </div>
      )}
      {value?.kind === 'string' && (
        <div className="mini-field">
          <label className="mini-field__label" htmlFor={`${kindId}-alpha`}>
            Characters
          </label>
          <select id={`${kindId}-alpha`} className="select" value={value.alphabet} onChange={(e) => set({ alphabet: e.target.value })}>
            <option value="lowercase">Lowercase letters</option>
            <option value="alphanumeric">Letters and digits</option>
            <option value="binary">0 and 1</option>
            <option value="printable">Printable ASCII</option>
          </select>
        </div>
      )}
      {value?.kind === 'custom' && (
        <div className="mini-field">
          <label className="mini-field__label" htmlFor={descId}>
            Describe the format
          </label>
          <textarea
            id={descId}
            className="textarea"
            rows={3}
            maxLength={2000}
            value={value.description}
            onChange={(e) => set({ description: e.target.value })}
            placeholder="For example: first line n m, then m lines u v describing edges"
          />
          <p className="fine">A described format is not machine-checkable: inputs are run but marked “not validated”, and benchmarks are not available.</p>
          {problems.description && <p className="field__error">{problems.description}</p>}
        </div>
      )}
    </fieldset>
  );
}
