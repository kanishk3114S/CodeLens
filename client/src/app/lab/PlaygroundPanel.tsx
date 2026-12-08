/**
 * Optimization Playground. One real finding from the report becomes one proposed alternative, shown
 * as a diff. Nothing about it is taken on trust: "Run & compare" runs both versions on the same input
 * in the execution service and re-runs the deterministic analyzer on both, and every verdict in the
 * table comes from those results. The editor changes only when the user presses Apply and confirms,
 * and that can be undone.
 */
import { DiffEditor } from '@monaco-editor/react';
import { useMemo, useState } from 'react';
import { api } from '../api';
import { editorTheme, MONACO_LANGUAGE } from '../components/monaco';
import { Chip, Empty, Failure, Skeleton } from '../report/Report';
import type { AiReview, AlternativeComparison, ComplexityResult, EstimateComparison, Finding, LabStatus, LanguageId, MeasureVerdict, Proposal, VersionAssessment } from '../types';
import { LineButton, Section, ServiceNote } from './common';
import { codeKey, fmtKb, fmtMs, toSlotError, useRequest, useTheme } from './util';

interface Props {
  language: LanguageId;
  code: string;
  stdin: string;
  status: LabStatus | undefined;
  executionReady: boolean;
  maxRepetitions: number;
  /** The report's findings, only when the report belongs to the code in the editor. */
  ai: AiReview | null;
  complexity: ComplexityResult | null;
  reportFresh: boolean;
  onMark: (range: { start: number; end: number }) => void;
  onApply: (code: string, label: string) => void;
  onSaveVersion: (code: string, label: string) => Promise<string | null>;
}

interface FindingChoice {
  key: string;
  finding: Finding;
  sourceLabel: string;
  verified: boolean;
}

/** The findings worth proposing an alternative for: specific, tied to code, never generic advice. */
function collectFindings(ai: AiReview | null, complexity: ComplexityResult | null): FindingChoice[] {
  const out: FindingChoice[] = [];
  ai?.optimizations.forEach((o, i) =>
    out.push({
      key: `opt-${i}`,
      sourceLabel: 'AI optimization',
      verified: o.evidenceVerified,
      finding: { source: 'ai_optimization', title: o.title, detail: [o.issue, o.suggestion].filter(Boolean).join(' '), evidence: o.evidence || null, lineStart: o.lineStart, lineEnd: o.lineEnd },
    }),
  );
  ai?.issues
    .filter((x) => !x.generic)
    .forEach((x, i) =>
      out.push({
        key: `issue-${i}`,
        sourceLabel: 'AI review issue',
        verified: x.evidenceVerified,
        finding: { source: 'ai_issue', title: x.title, detail: [x.description, x.recommendation].filter(Boolean).join(' '), evidence: x.evidence || null, lineStart: x.lineStart, lineEnd: x.lineEnd },
      }),
    );
  complexity?.bottlenecks?.forEach((b, i) =>
    out.push({
      key: `bottleneck-${i}`,
      sourceLabel: 'Analyzer bottleneck',
      verified: true,
      finding: { source: 'analyzer', title: `Bottleneck: ${b.detail}`.slice(0, 200), detail: `Costs ${b.cost}.`, evidence: null, lineStart: b.line, lineEnd: b.line },
    }),
  );
  complexity?.observations.forEach((o, i) =>
    out.push({
      key: `obs-${i}`,
      sourceLabel: 'Analyzer observation',
      verified: true,
      finding: { source: 'analyzer', title: o.message.slice(0, 200), detail: '', evidence: null, lineStart: o.line, lineEnd: o.line },
    }),
  );
  return out;
}

const STATUS: Record<Proposal['status'], { label: string; tone: string }> = {
  proposed: { label: 'Alternative proposed', tone: 'success' },
  needs_clarification: { label: 'Needs clarification', tone: 'warning' },
  no_change_recommended: { label: 'No change recommended', tone: 'muted' },
  rejected: { label: 'Rejected by the checks', tone: 'danger' },
};

export default function PlaygroundPanel(props: Props) {
  const { language, code, stdin, status, executionReady, maxRepetitions, ai, complexity, reportFresh, onMark, onApply, onSaveVersion } = props;
  const theme = useTheme();
  const findings = useMemo(() => (reportFresh ? collectFindings(ai, complexity) : []), [reportFresh, ai, complexity]);
  const [chosen, setChosen] = useState<string | null>(null);
  const [repetitions, setRepetitions] = useState(Math.min(3, maxRepetitions));
  const [saved, setSaved] = useState<string | null>(null);
  const prop = useRequest<{ proposal: Proposal; cached: boolean; original: string; key: string }>();
  const cmp = useRequest<{ comparison: AlternativeComparison; candidate: string; stdin: string }>();
  const key = codeKey(language, code);
  const ready = status === 'ready';
  const pick = findings.find((f) => f.key === chosen) ?? null;

  const proposeIt = () => {
    if (!pick) return;
    cmp.reset();
    setSaved(null);
    void prop.run(async (signal) => {
      const res = await api.propose({ language, code, finding: pick.finding }, signal);
      return { ...res, original: code, key };
    });
  };

  const p = prop.slot.state === 'done' ? prop.slot.data : null;
  const candidate = p?.proposal.status === 'proposed' ? p.proposal.code : null;
  const stale = Boolean(p && p.key !== key);

  const compare = () => {
    if (!p || !candidate) return;
    void cmp.run(async (signal) => {
      const res = await api.compareAlternative({ language, original: p.original, candidate, stdin, repetitions }, signal);
      return { comparison: res.comparison, candidate, stdin };
    });
  };

  const apply = () => {
    if (!candidate || stale) return;
    if (!window.confirm('Replace the code in the editor with this alternative? You can undo it from the notice that appears.')) return;
    onApply(candidate, p!.proposal.finding.title);
  };

  const save = async () => {
    if (!candidate || !p) return;
    try {
      const id = await onSaveVersion(candidate, `Alternative: ${p.proposal.finding.title}`.slice(0, 80));
      if (id) setSaved('Saved as a version. Find it under Versions.');
    } catch (err) {
      setSaved(`Not saved: ${toSlotError(err).message}`);
    }
  };

  return (
    <div className="lab">
      <div className="lab__intro">
        <p className="lab__lead">Pick a finding from the report and get one alternative that addresses it. Then run both versions and compare real results.</p>
        <p className="fine">The proposal is a claim until it is measured. Your editor changes only if you press Apply.</p>
      </div>
      <ServiceNote status={status} what="the optimization assistant" env="AI_PROVIDER and AI_API_KEY" />

      <Section title="Choose a finding">
        {!reportFresh ? (
          <Empty title="Analyze the current code first">
            <p>Findings come from the report: the AI review’s optimizations and issues, and the analyzer’s bottlenecks. Run Analyze on the code in the editor to get them.</p>
          </Empty>
        ) : findings.length === 0 ? (
          <Empty title="No specific findings to work on">
            <p>The analysis found nothing specific enough to propose a change for. Generic advice is not offered here.</p>
          </Empty>
        ) : (
          <fieldset className="pick-list">
            <legend className="sr-only">Findings</legend>
            {findings.map((f) => (
              <label key={f.key} className={`pick${chosen === f.key ? ' pick--on' : ''}`}>
                <input type="radio" name="finding" checked={chosen === f.key} onChange={() => setChosen(f.key)} />
                <span className="pick__body">
                  <span className="pick__title">{f.finding.title}</span>
                  <span className="pick__meta">
                    {f.sourceLabel}
                    {!f.verified && ' · evidence not found in code'}
                    {f.finding.lineStart && ` · line ${f.finding.lineStart}${f.finding.lineEnd && f.finding.lineEnd !== f.finding.lineStart ? `–${f.finding.lineEnd}` : ''}`}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <div className="lab-controls">
          <button className="btn btn--primary btn--sm" type="button" onClick={proposeIt} disabled={!ready || !pick || prop.slot.state === 'loading'}>
            {prop.slot.state === 'loading' ? 'Proposing…' : 'Propose an alternative'}
          </button>
        </div>
      </Section>

      {prop.slot.state === 'loading' && <Skeleton label="Writing an alternative…" />}
      {prop.slot.state === 'error' && <Failure error={prop.slot.error} title="No alternative could be proposed" />}

      {p && (
        <Section title="Proposal" aside={<Chip tone={STATUS[p.proposal.status].tone}>{STATUS[p.proposal.status].label}</Chip>}>
          {stale && <p className="notice notice--warning">The editor changed since this proposal. Apply is disabled so your newer edits are not overwritten; propose again for the current code.</p>}
          <div className="lab-item__head">
            <span className="fine">For: {p.proposal.finding.title}</span>
            <LineButton range={p.proposal.finding.lines} onShow={stale ? undefined : onMark} />
            {!p.proposal.finding.evidenceVerified && <Chip tone="warning">Finding’s evidence not found in code</Chip>}
          </div>
          <p>{p.proposal.explanation}</p>
          {p.proposal.status === 'needs_clarification' && p.proposal.clarificationNeeded && <p className="notice notice--warning">{p.proposal.clarificationNeeded}</p>}
          {p.proposal.status === 'rejected' && (
            <div className="notice notice--danger">
              <p className="notice__title">The alternative failed the safety and sanity checks, so it is not offered.</p>
              <ul className="bullets">
                {p.proposal.checks.problems.map((x, i) => (
                  <li key={i}>{x}</li>
                ))}
              </ul>
            </div>
          )}
          {candidate && (
            <>
              <p className="claim">
                <span className="claim__label">Expected, not measured</span> {p.proposal.expectedEffect.claim}
              </p>
              {p.proposal.changes.length > 0 && (
                <ul className="bullets">
                  {p.proposal.changes.map((c, i) => (
                    <li key={i}>{c.description}</li>
                  ))}
                </ul>
              )}
              {p.proposal.behaviorChanges.length > 0 && (
                <div className="notice notice--warning">
                  <p className="notice__title">Behaviour changes</p>
                  <ul className="bullets">
                    {p.proposal.behaviorChanges.map((c, i) => (
                      <li key={i}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}
              {p.proposal.tradeoffs && <p className="fine">Trade-offs: {p.proposal.tradeoffs}</p>}
              {p.proposal.assumptions.length > 0 && <p className="fine">Assumes: {p.proposal.assumptions.join(' ')}</p>}
              <div className="diff-frame" aria-label="Original on the left, alternative on the right">
                <DiffEditor
                  height="100%"
                  language={MONACO_LANGUAGE[language]}
                  original={p.original}
                  modified={candidate}
                  theme={editorTheme(theme)}
                  loading={<div className="editor-loading">Loading the diff…</div>}
                  options={{
                    readOnly: true,
                    originalEditable: false,
                    renderSideBySide: true,
                    useInlineViewWhenSpaceIsLimited: true,
                    minimap: { enabled: false },
                    scrollBeyondLastLine: false,
                    automaticLayout: true,
                    fontFamily: '"IBM Plex Mono", ui-monospace, Menlo, Consolas, monospace',
                    fontSize: 13,
                    renderOverviewRuler: false,
                  }}
                />
              </div>
              <p className="fine">
                {p.proposal.diff ? (p.proposal.diff.tooLarge ? 'The diff is too large to count.' : `${p.proposal.diff.added} lines added, ${p.proposal.diff.removed} removed.`) : ''} {p.cached ? 'Reused for identical code.' : ''}
              </p>
              <div className="lab-controls">
                <label className="mini-field">
                  <span className="mini-field__label">Runs each</span>
                  <select className="select" value={repetitions} onChange={(e) => setRepetitions(Number(e.target.value))}>
                    {Array.from({ length: maxRepetitions }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="btn btn--primary btn--sm" type="button" onClick={compare} disabled={cmp.slot.state === 'loading'}>
                  {cmp.slot.state === 'loading' ? 'Comparing…' : executionReady ? 'Run & compare' : 'Compare statically'}
                </button>
                <button className="btn btn--secondary btn--sm" type="button" onClick={save}>
                  Save as version
                </button>
                <button className="btn btn--secondary btn--sm" type="button" onClick={apply} disabled={stale}>
                  Apply to editor
                </button>
              </div>
              {saved && <p className="saved-line">{saved}</p>}
              {!executionReady && <p className="fine">Execution is not available on this server, so only the static estimates can be compared.</p>}
              <p className="fine">Both versions read the workspace input (stdin){stdin ? '' : ', which is empty'}.</p>
            </>
          )}
        </Section>
      )}

      {cmp.slot.state === 'loading' && <Skeleton label="Running both versions…" />}
      {cmp.slot.state === 'error' && <Failure error={cmp.slot.error} title="The comparison failed" />}
      {cmp.slot.state === 'done' && candidate === cmp.slot.data.candidate && <ComparisonTable c={cmp.slot.data.comparison} />}
    </div>
  );
}

const COMPLEXITY_VERDICT: Record<EstimateComparison['change'], { label: string; tone: string }> = {
  better: { label: 'Lower', tone: 'success' },
  worse: { label: 'Higher', tone: 'danger' },
  same: { label: 'Same', tone: 'muted' },
  inconclusive: { label: 'Inconclusive', tone: 'warning' },
};
const MEASURE: Record<MeasureVerdict, { label: string; tone: string }> = {
  lower: { label: 'Lower', tone: 'success' },
  higher: { label: 'Higher', tone: 'danger' },
  equivalent: { label: 'Equivalent', tone: 'muted' },
  inconclusive: { label: 'Inconclusive', tone: 'warning' },
};

function range(med: number | null, min: number | null, max: number | null, fmt: (v: number | null) => string) {
  if (med === null) return 'Unavailable';
  return min !== null && max !== null && min !== max ? `${fmt(med)} (${fmt(min)}–${fmt(max)})` : fmt(med);
}

function execCell(a: VersionAssessment, what: 'time' | 'memory') {
  const e = a.execution;
  if (!e) return 'Unavailable';
  if (e.failure) return `Unavailable: ${e.failure.message}`;
  const first = e.first;
  if (first && first.status !== 'success') return `Unavailable (${first.statusDescription || first.status.replace(/_/g, ' ')})`;
  return what === 'time' ? range(e.medianTimeMs, e.minTimeMs, e.maxTimeMs, fmtMs) : range(e.medianMemoryKb, e.minMemoryKb, e.maxMemoryKb, fmtKb);
}

function outputCell(a: VersionAssessment) {
  const f = a.execution?.first;
  if (!f) return 'Unavailable';
  const text = f.stdout.length > 60 ? `${f.stdout.slice(0, 60)}…` : f.stdout;
  return text ? text.replace(/\n/g, '⏎') : '(no output)';
}

function ComparisonTable({ c }: { c: AlternativeComparison }) {
  const v = c.verdicts;
  const pct = (x: number | null) => (x === null ? '' : ` (${x > 0 ? '+' : ''}${x}%)`);
  const rows = [
    { label: 'Time complexity', o: c.original.complexity.timeComplexity.value, n: c.candidate.complexity.timeComplexity.value, chip: COMPLEXITY_VERDICT[v.timeComplexity.change], certainty: v.timeComplexity.certainty, reason: v.timeComplexity.reason },
    { label: 'Auxiliary space', o: c.original.complexity.spaceComplexity.value, n: c.candidate.complexity.spaceComplexity.value, chip: COMPLEXITY_VERDICT[v.spaceComplexity.change], certainty: v.spaceComplexity.certainty, reason: v.spaceComplexity.reason },
    { label: 'Runtime (median)', o: execCell(c.original, 'time'), n: execCell(c.candidate, 'time'), chip: MEASURE[v.runtime.verdict], certainty: null, reason: v.runtime.reason + pct(v.runtime.changePercent) },
    { label: 'Memory (median)', o: execCell(c.original, 'memory'), n: execCell(c.candidate, 'memory'), chip: MEASURE[v.memory.verdict], certainty: null, reason: v.memory.reason + pct(v.memory.changePercent) },
    {
      label: 'Output',
      o: outputCell(c.original),
      n: outputCell(c.candidate),
      chip: v.output.verdict === 'same' ? { label: 'Same', tone: 'success' } : v.output.verdict === 'different' ? { label: 'Different', tone: 'danger' } : { label: 'Not comparable', tone: 'warning' },
      certainty: null,
      reason: v.output.reason,
    },
    { label: 'Readability', o: '—', n: '—', chip: { label: 'Not assessed', tone: 'muted' }, certainty: null, reason: v.readability.reason },
  ];
  return (
    <Section title="Comparison" aside={<span className="fine">{new Date(c.comparedAt).toLocaleTimeString()}</span>}>
      <div className="verdict">
        <ul className="bullets">
          {v.claims.map((x, i) => (
            <li key={i}>{x}</li>
          ))}
        </ul>
      </div>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">Original</th>
              <th scope="col">Alternative</th>
              <th scope="col">Alternative is</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th scope="row">{r.label}</th>
                <td className="mono">{r.o}</td>
                <td className="mono">{r.n}</td>
                <td>
                  <Chip tone={r.chip.tone} title={r.reason}>
                    {r.chip.label}
                    {r.certainty === 'possible' ? ' (possible)' : ''}
                  </Chip>
                  <p className="fine">{r.reason}</p>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {c.environment && (
        <p className="fine">
          {c.environment.runtime ?? 'Unknown runtime'} on {c.environment.provider ?? 'unknown provider'}, {c.environment.repetitions} run{c.environment.repetitions === 1 ? '' : 's'} each, same input. {c.environment.note}
        </p>
      )}
      {c.executionNote && <p className="fine">{c.executionNote}</p>}
    </Section>
  );
}
