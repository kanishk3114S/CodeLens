/**
 * Complexity Visualizer. Two parts that are never mixed:
 *  1. Theoretical: the growth curve of the class the deterministic analyzer reported for this code.
 *  2. Empirical: a benchmark that runs the code on generated inputs of chosen sizes in the execution
 *     service, several times per size. The measurements are shown as they are; nothing is fitted.
 */
import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import { Chip, Empty, Failure, Skeleton } from '../report/Report';
import type { Benchmark, ComplexityResult, InputContract, LabStatus, LanguageId, Profile, VersionSummary } from '../types';
import { BenchmarkChart, GrowthChart } from './charts';
import { Section, ServiceNote } from './common';
import ContractEditor from './ContractEditor';
import { contractProblems, PROFILE_LABEL, profilesFor, sizeRange } from './contract';
import { parseClass, parseSizes } from './growth';
import { codeKey, LANGUAGE_LABEL, useRequest } from './util';

interface Props {
  active: boolean;
  language: LanguageId;
  code: string;
  complexity: ComplexityResult | null;
  reportFresh: boolean;
  status: LabStatus | undefined;
  maxSizes: number;
  maxRepetitions: number;
  contract: InputContract | null;
  onContract: (next: InputContract | null) => void;
}

export default function GrowthPanel(props: Props) {
  const { active, language, code, complexity, reportFresh, status, maxSizes, maxRepetitions, contract, onContract } = props;
  const [which, setWhich] = useState<'time' | 'space'>('time');
  const [profile, setProfile] = useState<Profile>('random');
  const [sizesText, setSizesText] = useState('100, 1000, 5000, 10000');
  const [repetitions, setRepetitions] = useState(Math.min(3, maxRepetitions));
  const [seedText, setSeedText] = useState('');
  const [versionId, setVersionId] = useState('');
  const [versions, setVersions] = useState<VersionSummary[] | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const bench = useRequest<{ benchmark: Benchmark; savedId: string | null; key: string }>();
  const ids = { sizes: useId(), seed: useId() };
  const key = codeKey(language, code);

  // the versions this benchmark could be saved to: loaded when the panel is shown, per language
  useEffect(() => {
    if (!active) return;
    const c = new AbortController();
    api
      .versions({ language }, c.signal)
      .then((r) => setVersions(r.versions))
      .catch(() => setVersions(null));
    return () => c.abort();
  }, [active, language]);

  const profiles = contract ? profilesFor(contract) : [];
  const range = contract ? sizeRange(contract) : null;
  const effectiveProfile = profiles.includes(profile) ? profile : profiles[0];

  const runIt = () => {
    if (!contract) return setFormError('Choose an input contract first: benchmark inputs are generated from it.');
    if (contract.kind === 'custom') return setFormError('A described format cannot be generated. Choose a structured contract.');
    if (Object.keys(contractProblems(contract)).length) return setFormError('Fix the input contract first.');
    const parsed = parseSizes(sizesText, maxSizes, range!);
    if (parsed.error) return setFormError(parsed.error);
    let seed: number | undefined;
    if (seedText.trim()) {
      seed = Number(seedText.trim());
      if (!Number.isInteger(seed) || seed < 1 || seed > 2 ** 31 - 1) return setFormError('The seed must be a whole number from 1 to 2147483647.');
    }
    setFormError(null);
    void bench.run(async (signal) => {
      const res = await api.benchmark({ language, code, contract, profile: effectiveProfile, sizes: parsed.sizes, repetitions, seed, versionId: versionId || undefined }, signal);
      return { ...res, key };
    });
  };

  const est = complexity ? (which === 'time' ? complexity.timeComplexity : complexity.spaceComplexity) : null;
  const cls = est && est.confidence !== 'inconclusive' ? parseClass(est.value) : null;
  const b = bench.slot.state === 'done' ? bench.slot.data : null;

  return (
    <div className="lab">
      <div className="lab__intro">
        <p className="lab__lead">See how the analyzer’s complexity class grows, then measure how the program actually behaves as the input grows.</p>
        <p className="fine">The two are kept apart: the curve is mathematics, the benchmark is measurement. Neither proves the other.</p>
      </div>

      <Section
        title="Theoretical growth"
        aside={
          <div className="seg" role="group" aria-label="Which bound">
            <button type="button" className="seg__btn" aria-pressed={which === 'time'} onClick={() => setWhich('time')}>
              Time
            </button>
            <button type="button" className="seg__btn" aria-pressed={which === 'space'} onClick={() => setWhich('space')}>
              Space
            </button>
          </div>
        }
      >
        {!reportFresh || !complexity ? (
          <Empty title="Analyze the current code first">
            <p>The curve is drawn for the class the deterministic analyzer reports. Run Analyze on the code in the editor.</p>
          </Empty>
        ) : !cls ? (
          <Empty title="No curve for this estimate">
            <p>
              The analyzer reported {est?.value ?? 'nothing'}
              {est?.confidence === 'inconclusive' ? ', which it could not determine statically' : ', which is not a class CodeLens can draw'}. Nothing is guessed in its place.
            </p>
          </Empty>
        ) : (
          <>
            <div className="lab-meta">
              <Chip tone={`conf-${est!.confidence}`}>{est!.confidence} confidence</Chip>
              <span className="fine">{est!.reason}</span>
            </div>
            <GrowthChart cls={cls} label={est!.value} />
          </>
        )}
      </Section>

      <Section title="Measured benchmark">
        <ServiceNote status={status} what="benchmarking" env="EXECUTION_PROVIDER and the Judge0 settings" />
        <ContractEditor value={contract} onChange={onContract} />
        <div className="lab-controls lab-controls--wrap">
          <label className="mini-field">
            <span className="mini-field__label">Input shape</span>
            <select className="select" value={effectiveProfile ?? ''} onChange={(e) => setProfile(e.target.value as Profile)} disabled={!profiles.length}>
              {profiles.length === 0 && <option value="">Needs a structured contract</option>}
              {profiles.map((p) => (
                <option key={p} value={p}>
                  {PROFILE_LABEL[p]}
                </option>
              ))}
            </select>
          </label>
          <label className="mini-field" htmlFor={ids.sizes}>
            <span className="mini-field__label">Sizes (up to {maxSizes})</span>
            <input id={ids.sizes} className="input input--sm" value={sizesText} onChange={(e) => setSizesText(e.target.value)} />
          </label>
          <label className="mini-field">
            <span className="mini-field__label">Runs per size</span>
            <select className="select" value={repetitions} onChange={(e) => setRepetitions(Number(e.target.value))}>
              {Array.from({ length: maxRepetitions }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <label className="mini-field" htmlFor={ids.seed}>
            <span className="mini-field__label">Seed (optional)</span>
            <input id={ids.seed} className="input input--sm" inputMode="numeric" value={seedText} onChange={(e) => setSeedText(e.target.value)} placeholder="Random" />
          </label>
          <label className="mini-field">
            <span className="mini-field__label">Save to version</span>
            <select className="select" value={versionId} onChange={(e) => setVersionId(e.target.value)}>
              <option value="">Don’t save</option>
              {(versions ?? []).map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {range && <p className="fine">Size means {range.meaning}, from {range.min.toLocaleString('en-US')} to {range.max.toLocaleString('en-US')}. Inputs are generated from the seed, so the same seed gives the same inputs.</p>}
        {versionId && <p className="fine">Only a version with exactly this code ({LANGUAGE_LABEL[language]}) can hold the benchmark; the server checks before anything runs.</p>}
        <div className="lab-controls">
          <button className="btn btn--primary btn--sm" type="button" onClick={runIt} disabled={status !== 'ready' || !code.trim() || bench.slot.state === 'loading'}>
            {bench.slot.state === 'loading' ? 'Measuring…' : 'Run benchmark'}
          </button>
        </div>
        {formError && (
          <p className="field__error" role="alert">
            {formError}
          </p>
        )}
        {bench.slot.state === 'loading' && <Skeleton label="Running the program at each size. This takes a while…" />}
        {bench.slot.state === 'error' && <Failure error={bench.slot.error} title="The benchmark could not run" />}
        {b && (
          <div className="lab-result">
            {b.key !== key && <p className="notice notice--warning">The code changed since this benchmark. It measures the earlier code.</p>}
            <div className="lab-meta">
              <Chip tone="muted">Measured</Chip>
              <Chip tone={b.benchmark.comparable ? 'success' : 'warning'}>{b.benchmark.comparable ? 'Every size measured' : 'Incomplete'}</Chip>
              {b.savedId && <Chip tone="success">Saved to the version</Chip>}
            </div>
            <BenchmarkChart points={b.benchmark.points} title={`Measured CPU time, ${PROFILE_LABEL[b.benchmark.profile].toLowerCase()} inputs`} />
            <p className="fine">
              {b.benchmark.runtime ?? 'Unknown runtime'} on {b.benchmark.provider ?? 'unknown provider'} · seed {b.benchmark.seed} · {b.benchmark.repetitions} run{b.benchmark.repetitions === 1 ? '' : 's'} per size · limit {b.benchmark.limits.cpuTimeSeconds}s CPU
            </p>
            <ul className="bullets">
              {b.benchmark.reliabilityNotes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </div>
        )}
      </Section>
    </div>
  );
}
