/**
 * Edge Case Lab. The AI proposes inputs (never outputs); the server checks each one against the input
 * contract and runs the chosen ones in the isolated execution service. Correctness is claimed only
 * where there is an oracle: the user's expected output or a reference implementation. Without one, a
 * case shows that the program ran, and says correctness was not verified.
 */
import { useId, useMemo, useState } from 'react';
import { api } from '../api';
import { Chip, Failure, Skeleton } from '../report/Report';
import type { CaseResult, ComparisonMode, Correctness, GeneratedSuite, InputCheck, InputContract, LabStatus, LanguageId, Outcome, TestRun } from '../types';
import { Section, ServiceNote } from './common';
import ContractEditor from './ContractEditor';
import { contractProblems } from './contract';
import { codeKey, fmtKb, fmtMs, LANGUAGE_LABEL, useRequest } from './util';

interface Props {
  language: LanguageId;
  code: string;
  stdin: string;
  generation: LabStatus | undefined;
  runs: LabStatus | undefined;
  maxCases: number;
  maxInputBytes: number;
  contract: InputContract | null;
  onContract: (next: InputContract | null) => void;
  languages: LanguageId[];
}

interface LabCase {
  id: string;
  title: string;
  category: 'boundary' | 'structural' | 'algorithm_specific' | 'custom';
  input: string;
  description: string;
  reason: string;
  validation: InputCheck | null;
  expected: string;
  useExpected: boolean;
  selected: boolean;
}

const CATEGORY: Record<LabCase['category'], string> = {
  boundary: 'Boundary',
  structural: 'Structural',
  algorithm_specific: 'Algorithm-specific',
  custom: 'Your cases',
};
const OUTCOME: Record<Outcome, { label: string; tone: string }> = {
  executed: { label: 'Finished', tone: 'muted' },
  crashed: { label: 'Crashed', tone: 'danger' },
  timed_out: { label: 'Time limit', tone: 'danger' },
  memory_exceeded: { label: 'Memory limit', tone: 'danger' },
  compile_error: { label: 'Compile error', tone: 'danger' },
  internal_error: { label: 'Execution error', tone: 'warning' },
  provider_error: { label: 'Service error', tone: 'warning' },
  skipped: { label: 'Skipped', tone: 'muted' },
};
const CORRECTNESS: Record<Correctness, { label: string; tone: string }> = {
  not_verified: { label: 'Correctness not verified', tone: 'muted' },
  matches_expected: { label: 'Matches expected', tone: 'success' },
  differs_from_expected: { label: 'Differs from expected', tone: 'danger' },
  matches_reference: { label: 'Matches reference', tone: 'success' },
  differs_from_reference: { label: 'Differs from reference', tone: 'danger' },
  inconclusive: { label: 'Inconclusive', tone: 'warning' },
  not_compared: { label: 'Not compared', tone: 'muted' },
};
const VALIDATION: Record<InputCheck['status'], { label: string; tone: string }> = {
  valid: { label: 'Fits the contract', tone: 'success' },
  invalid: { label: 'Breaks the contract', tone: 'danger' },
  unverified: { label: 'Not validated', tone: 'muted' },
};

const bytes = (s: string) => new TextEncoder().encode(s).length;
let customCounter = 0;

export default function EdgeLabPanel(props: Props) {
  const { language, code, stdin, generation, runs, maxCases, maxInputBytes, contract, onContract, languages } = props;
  const [statement, setStatement] = useState('');
  const [inputFormat, setInputFormat] = useState('');
  const [constraints, setConstraints] = useState('');
  const [count, setCount] = useState(8);
  const [cases, setCases] = useState<LabCase[]>([]);
  const [newTitle, setNewTitle] = useState('');
  const [newInput, setNewInput] = useState('');
  const [newError, setNewError] = useState<string | null>(null);
  const [useReference, setUseReference] = useState(false);
  const [refLanguage, setRefLanguage] = useState<LanguageId>(language);
  const [refCode, setRefCode] = useState('');
  const [comparison, setComparison] = useState<ComparisonMode>('lines');
  const [formError, setFormError] = useState<string | null>(null);
  const gen = useRequest<{ suite: GeneratedSuite; cached: boolean }>();
  const run = useRequest<{ run: TestRun; key: string; titles: Record<string, string> }>();
  const ids = { statement: useId(), format: useId(), constraints: useId(), newInput: useId(), refCode: useId() };
  const key = codeKey(language, code);
  const contractBad = contract ? Object.keys(contractProblems(contract)).length > 0 : false;

  const generate = async () => {
    if (contractBad) return setFormError('Fix the input contract first.');
    setFormError(null);
    const res = await gen.run((signal) =>
      api.generateTests(
        {
          language,
          code,
          problem: { statement: statement.trim() || undefined, inputFormat: inputFormat.trim() || undefined, constraints: constraints.trim() || undefined },
          contract,
          count,
          sampleStdin: stdin,
        },
        signal,
      ),
    );
    if (!res) return;
    // a new suite replaces the generated cases; the user's own cases stay
    setCases((prev) => [
      ...prev.filter((c) => c.category === 'custom'),
      ...res.suite.cases.map<LabCase>((c) => ({
        id: c.id,
        title: c.title,
        category: c.category,
        input: c.input,
        description: c.description,
        reason: c.reason,
        validation: c.validation,
        expected: '',
        useExpected: false,
        selected: c.validation.status !== 'invalid',
      })),
    ]);
  };

  const addCustom = () => {
    if (!newInput.trim() && !window.confirm('Add a case with empty input?')) return;
    if (bytes(newInput) > maxInputBytes) return setNewError(`A test input can be at most ${maxInputBytes / 1024} KB.`);
    setNewError(null);
    customCounter += 1;
    const id = `custom-${Date.now().toString(36)}-${customCounter}`;
    setCases((prev) => [
      ...prev,
      { id, title: newTitle.trim() || `Custom case ${prev.filter((c) => c.category === 'custom').length + 1}`, category: 'custom', input: newInput, description: '', reason: '', validation: null, expected: '', useExpected: false, selected: true },
    ]);
    setNewTitle('');
    setNewInput('');
  };

  const update = (id: string, patch: Partial<LabCase>) => setCases((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  const remove = (id: string) => setCases((prev) => prev.filter((c) => c.id !== id));

  const execute = (which: LabCase[]) => {
    if (!which.length) return setFormError('Choose at least one case to run.');
    if (which.length > maxCases) return setFormError(`Run at most ${maxCases} cases at a time. Deselect ${which.length - maxCases}.`);
    if (useReference && !refCode.trim()) return setFormError('Paste the reference implementation, or turn the reference off.');
    if (contractBad) return setFormError('Fix the input contract first.');
    const tooBig = which.find((c) => bytes(c.expected) > maxInputBytes);
    if (tooBig) return setFormError(`The expected output of “${tooBig.title}” is larger than ${maxInputBytes / 1024} KB.`);
    setFormError(null);
    const titles = Object.fromEntries(which.map((c) => [c.id, c.title]));
    void run.run(async (signal) => {
      const res = await api.runTests(
        {
          language,
          code,
          cases: which.map((c) => ({ id: c.id, input: c.input, expectedOutput: c.useExpected ? c.expected : null })),
          reference: useReference ? { language: refLanguage, code: refCode } : null,
          comparison,
          contract,
        },
        signal,
      );
      return { run: res.run, key, titles };
    });
  };

  const grouped = useMemo(() => {
    const order: LabCase['category'][] = ['boundary', 'structural', 'algorithm_specific', 'custom'];
    return order.map((cat) => ({ cat, items: cases.filter((c) => c.category === cat) })).filter((g) => g.items.length);
  }, [cases]);
  const selected = cases.filter((c) => c.selected);
  const suite = gen.slot.state === 'done' ? gen.slot.data.suite : null;
  const result = run.slot.state === 'done' ? run.slot.data : null;
  const canRun = runs === 'ready';

  return (
    <div className="lab">
      <div className="lab__intro">
        <p className="lab__lead">Generate edge cases for the code in the editor, add your own, and run them in the isolated execution service.</p>
        <p className="fine">
          The AI proposes inputs only, never expected outputs. A case is checked for correctness only when you give an expected output or a reference implementation.
        </p>
      </div>

      <Section title="Problem">
        <details className="disclosure" open={Boolean(statement || inputFormat || constraints)}>
          <summary>Problem statement, input format and constraints (optional)</summary>
          <div className="disclosure__body">
            <label className="mini-field" htmlFor={ids.statement}>
              <span className="mini-field__label">Problem statement</span>
              <textarea id={ids.statement} className="textarea" rows={3} maxLength={8192} value={statement} onChange={(e) => setStatement(e.target.value)} />
            </label>
            <label className="mini-field" htmlFor={ids.format}>
              <span className="mini-field__label">Input format</span>
              <textarea id={ids.format} className="textarea" rows={2} maxLength={2048} value={inputFormat} onChange={(e) => setInputFormat(e.target.value)} />
            </label>
            <label className="mini-field" htmlFor={ids.constraints}>
              <span className="mini-field__label">Constraints</span>
              <textarea id={ids.constraints} className="textarea" rows={2} maxLength={2048} value={constraints} onChange={(e) => setConstraints(e.target.value)} />
            </label>
          </div>
        </details>
        <ContractEditor value={contract} onChange={onContract} optional />
      </Section>

      <Section title="Generate cases">
        <ServiceNote status={generation} what="test case generation" env="AI_PROVIDER and AI_API_KEY" />
        <div className="lab-controls">
          <label className="mini-field">
            <span className="mini-field__label">How many</span>
            <select className="select" value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={generation !== 'ready'}>
              {[4, 8, 12].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn--primary btn--sm" type="button" onClick={generate} disabled={generation !== 'ready' || !code.trim() || gen.slot.state === 'loading'}>
            {gen.slot.state === 'loading' ? 'Generating…' : 'Generate edge cases'}
          </button>
        </div>
        {gen.slot.state === 'loading' && <Skeleton label="Designing edge cases…" />}
        {gen.slot.state === 'error' && <Failure error={gen.slot.error} title="Cases could not be generated" />}
        {suite && suite.status !== 'generated' && (
          <div className="notice notice--warning">
            <p className="notice__title">{suite.status === 'no_input' ? 'The program does not seem to read input' : 'The input format is unclear'}</p>
            <p>{suite.message}</p>
          </div>
        )}
        {suite && suite.status === 'generated' && (
          <p className="fine">
            {suite.counts.generated} generated: {suite.counts.valid} fit the contract, {suite.counts.invalid} break it, {suite.counts.unverified} could not be validated
            {suite.counts.duplicatesRemoved ? `, ${suite.counts.duplicatesRemoved} duplicates removed` : ''}. Format: {suite.inputFormat.description} ({suite.inputFormat.source.replace(/_/g, ' ')}).
          </p>
        )}
      </Section>

      <Section title="Cases" aside={cases.length > 0 && <span className="fine">{selected.length} of {cases.length} selected</span>}>
        {cases.length === 0 && <p className="fine">No cases yet. Generate some, or add your own below.</p>}
        {grouped.map((g) => (
          <div key={g.cat} className="case-group">
            <h4 className="case-group__title">{CATEGORY[g.cat]}</h4>
            <ul className="lab-list">
              {g.items.map((c) => (
                <li key={c.id} className="case">
                  <div className="lab-item__head">
                    <label className="check check--inline">
                      <input type="checkbox" checked={c.selected} onChange={(e) => update(c.id, { selected: e.target.checked })} />
                      <span className="lab-item__name">{c.title}</span>
                    </label>
                    {c.validation ? <Chip tone={VALIDATION[c.validation.status].tone}>{VALIDATION[c.validation.status].label}</Chip> : <Chip tone="muted">Checked when run</Chip>}
                  </div>
                  {c.validation?.problems.length ? <p className="field__error">{c.validation.problems.join(' ')}</p> : null}
                  {c.description && <p>{c.description}</p>}
                  {c.reason && <p className="fine">Why: {c.reason}</p>}
                  <pre className="output__pre output__pre--small" aria-label="Input">
                    {c.input === '' ? '(empty input)' : c.input}
                  </pre>
                  <label className="check check--inline">
                    <input type="checkbox" checked={c.useExpected} onChange={(e) => update(c.id, { useExpected: e.target.checked })} />
                    I know the expected output
                  </label>
                  {c.useExpected && (
                    <textarea
                      className="textarea textarea--mono"
                      rows={2}
                      aria-label={`Expected output for ${c.title}`}
                      value={c.expected}
                      onChange={(e) => update(c.id, { expected: e.target.value })}
                      placeholder="Exactly what the program should print"
                    />
                  )}
                  <div className="case__actions">
                    <button className="btn btn--ghost btn--sm" type="button" onClick={() => execute([c])} disabled={!canRun || run.slot.state === 'loading'}>
                      Run this case
                    </button>
                    <button className="btn btn--ghost btn--sm btn--danger" type="button" onClick={() => remove(c.id)}>
                      Remove
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}

        <details className="disclosure">
          <summary>Add your own case</summary>
          <div className="disclosure__body">
            <label className="mini-field">
              <span className="mini-field__label">Name</span>
              <input className="input input--sm" value={newTitle} maxLength={80} onChange={(e) => setNewTitle(e.target.value)} placeholder="For example: single element" />
            </label>
            <label className="mini-field" htmlFor={ids.newInput}>
              <span className="mini-field__label">Input (stdin)</span>
              <textarea id={ids.newInput} className="textarea textarea--mono" rows={3} value={newInput} onChange={(e) => setNewInput(e.target.value)} />
            </label>
            {newError && <p className="field__error">{newError}</p>}
            <button className="btn btn--secondary btn--sm" type="button" onClick={addCustom}>
              Add case
            </button>
          </div>
        </details>
      </Section>

      <Section title="Run">
        <ServiceNote status={runs} what="code execution" env="EXECUTION_PROVIDER and the Judge0 settings" />
        <details className="disclosure" open={useReference}>
          <summary>Compare with a reference implementation (optional)</summary>
          <div className="disclosure__body">
            <label className="check check--inline">
              <input type="checkbox" checked={useReference} onChange={(e) => setUseReference(e.target.checked)} />
              Use a reference: each case’s output is compared with the reference’s output on the same input
            </label>
            {useReference && (
              <>
                <label className="mini-field">
                  <span className="mini-field__label">Reference language</span>
                  <select className="select" value={refLanguage} onChange={(e) => setRefLanguage(e.target.value as LanguageId)}>
                    {languages.map((l) => (
                      <option key={l} value={l}>
                        {LANGUAGE_LABEL[l]}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="mini-field" htmlFor={ids.refCode}>
                  <span className="mini-field__label">Reference code</span>
                  <textarea id={ids.refCode} className="textarea textarea--mono" rows={6} value={refCode} onChange={(e) => setRefCode(e.target.value)} spellCheck={false} />
                </label>
                <p className="fine">A reference is trusted as correct. If it is wrong, the comparison is wrong too.</p>
              </>
            )}
          </div>
        </details>
        <div className="lab-controls">
          <label className="mini-field">
            <span className="mini-field__label">Compare outputs</span>
            <select className="select" value={comparison} onChange={(e) => setComparison(e.target.value as ComparisonMode)}>
              <option value="lines">Line by line, ignoring trailing spaces</option>
              <option value="tokens">Token by token</option>
              <option value="exact">Exactly</option>
            </select>
          </label>
          <button className="btn btn--primary btn--sm" type="button" onClick={() => execute(selected)} disabled={!canRun || !code.trim() || !selected.length || run.slot.state === 'loading'}>
            {run.slot.state === 'loading' ? 'Running…' : `Run selected (${selected.length})`}
          </button>
        </div>
        {formError && (
          <p className="field__error" role="alert">
            {formError}
          </p>
        )}
        {run.slot.state === 'loading' && <Skeleton label="Running the cases in the execution service…" />}
        {run.slot.state === 'error' && <Failure error={run.slot.error} title="The cases could not be run" />}
        {result && <RunReport run={result.run} titles={result.titles} stale={result.key !== key} />}
      </Section>
    </div>
  );
}

function RunReport({ run, titles, stale }: { run: TestRun; titles: Record<string, string>; stale: boolean }) {
  const s = run.summary;
  const problems = s.crashed + s.timedOut + s.memoryExceeded + s.compileErrors;
  return (
    <div className="lab-result" aria-label="Test run results">
      {stale && <p className="notice notice--warning">The code changed since these cases ran. Run them again to test the current code.</p>}
      <div className={`verdict${s.mismatched || problems ? '' : s.verified ? ' verdict--good' : ''}`}>
        {s.verified > 0 ? (
          <p>
            <strong>
              {s.matched} of {s.verified} verified case{s.verified === 1 ? '' : 's'} matched
            </strong>
            {s.mismatched ? `, ${s.mismatched} did not` : ''}
            {s.inconclusive ? `, ${s.inconclusive} inconclusive` : ''}.
            {s.unverified > 0 && ` ${s.unverified} more ran without an expected output or reference: their correctness is not verified.`}
          </p>
        ) : (
          <p>
            <strong>Correctness not verified.</strong> No case had an expected output or a reference, so these results show only whether the program ran, crashed or timed out.
          </p>
        )}
      </div>
      <dl className="meta">
        <div>
          <dt>Ran</dt>
          <dd>
            {s.executed} of {s.total}
          </dd>
        </div>
        <div>
          <dt>Finished normally</dt>
          <dd>{s.finishedNormally}</dd>
        </div>
        <div>
          <dt>Crashed</dt>
          <dd>{s.crashed}</dd>
        </div>
        <div>
          <dt>Time limit</dt>
          <dd>{s.timedOut}</dd>
        </div>
        <div>
          <dt>Memory limit</dt>
          <dd>{s.memoryExceeded}</dd>
        </div>
        {s.compileErrors > 0 && (
          <div>
            <dt>Compile errors</dt>
            <dd>{s.compileErrors}</dd>
          </div>
        )}
        {s.providerErrors + s.skipped > 0 && (
          <div>
            <dt>Not run</dt>
            <dd>{s.providerErrors + s.skipped}</dd>
          </div>
        )}
      </dl>
      <p className="fine">Comparison: {run.comparison.policy}</p>
      <ul className="lab-list">
        {run.results.map((r) => (
          <CaseRow key={r.id} r={r} title={titles[r.id] ?? r.id} />
        ))}
      </ul>
    </div>
  );
}

function CaseRow({ r, title }: { r: CaseResult; title: string }) {
  const o = OUTCOME[r.outcome];
  const c = CORRECTNESS[r.correctness];
  const out = r.candidate;
  return (
    <li className="case">
      <div className="lab-item__head">
        <span className="lab-item__name">{title}</span>
        <Chip tone={o.tone}>{o.label}</Chip>
        <Chip tone={c.tone}>{c.label}</Chip>
        {r.validation.status === 'invalid' && <Chip tone="danger">Input breaks the contract</Chip>}
      </div>
      {r.note && <p className="fine">{r.note}</p>}
      {r.candidateFailure && <p className="field__error">{r.candidateFailure.message}</p>}
      {out && (
        <details className="disclosure">
          <summary>
            Output · {fmtMs(out.timeMs)} · {fmtKb(out.memoryKb)}
            {out.truncated ? ' · truncated' : ''}
          </summary>
          <div className="disclosure__body">
            {out.compileOutput && <pre className="output__pre output__pre--small output__pre--danger">{out.compileOutput}</pre>}
            <pre className="output__pre output__pre--small">{out.stdout || '(no output)'}</pre>
            {out.stderr && <pre className="output__pre output__pre--small output__pre--danger">{out.stderr}</pre>}
            {r.reference && (
              <>
                <p className="fine">Reference output</p>
                <pre className="output__pre output__pre--small">{r.reference.stdout || '(no output)'}</pre>
              </>
            )}
            {r.referenceFailure && <p className="field__error">Reference: {r.referenceFailure.message}</p>}
          </div>
        </details>
      )}
    </li>
  );
}
