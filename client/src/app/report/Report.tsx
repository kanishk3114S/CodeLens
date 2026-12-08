/**
 * The unified report. Every panel shows only what the API returned for this code: nothing here is
 * sample data, and a part that is not configured or failed says so instead of showing a placeholder.
 */
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import type { ApiError } from '../api';
import type { AiReview, Capabilities, ComplexityResult, Confidence, ExecutionResult, ExecutionStatus } from '../types';

export type Slot<T> =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'done'; data: T }
  | { state: 'error'; error: ApiError | Error };

export interface ReportData {
  execution: Slot<ExecutionResult>;
  complexity: Slot<ComplexityResult>;
  ai: Slot<AiReview>;
}

type TabId = 'execution' | 'complexity' | 'ai' | 'improvements';
const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'execution', label: 'Execution' },
  { id: 'complexity', label: 'Complexity' },
  { id: 'ai', label: 'AI Review' },
  { id: 'improvements', label: 'Improvements' },
];

const errorCode = (error: ApiError | Error) => ('code' in error ? error.code : 'error');

export default function Report({
  data,
  capabilities,
  tab,
  onTabChange,
}: {
  data: ReportData;
  capabilities: Capabilities | null;
  tab: TabId;
  onTabChange: (tab: TabId) => void;
}) {
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = TABS.length - 1;
    const next =
      event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : null;
    if (next === null) return;
    event.preventDefault();
    onTabChange(TABS[next].id);
    tabRefs.current[next]?.focus();
  };

  const busy = (id: TabId) =>
    (id === 'execution' && data.execution.state === 'loading') ||
    (id === 'complexity' && data.complexity.state === 'loading') ||
    (id === 'ai' && data.ai.state === 'loading');

  return (
    <section className="report" aria-label="Report">
      <div className="report__head">
        <div className="report__tabs" role="tablist" aria-label="Report sections">
          {TABS.map((t, i) => (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              id={`${baseId}-tab-${t.id}`}
              className="report__tab"
              role="tab"
              type="button"
              aria-selected={tab === t.id}
              aria-controls={`${baseId}-panel-${t.id}`}
              tabIndex={tab === t.id ? 0 : -1}
              onClick={() => onTabChange(t.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
            >
              {t.label}
              {busy(t.id) && <span className="spinner" aria-hidden="true" />}
            </button>
          ))}
        </div>
        <span className="chip chip--muted" title={capabilities?.scoring.reason ?? 'No scoring rubric is implemented yet.'}>
          Score unavailable
        </span>
      </div>
      {TABS.map((t) => (
        <div
          key={t.id}
          id={`${baseId}-panel-${t.id}`}
          className="report__panel"
          role="tabpanel"
          aria-labelledby={`${baseId}-tab-${t.id}`}
          hidden={tab !== t.id}
          tabIndex={0}
        >
          {tab === t.id && t.id === 'execution' && <ExecutionPanel slot={data.execution} capabilities={capabilities} />}
          {tab === t.id && t.id === 'complexity' && <ComplexityPanel slot={data.complexity} />}
          {tab === t.id && t.id === 'ai' && <AiPanel slot={data.ai} capabilities={capabilities} />}
          {tab === t.id && t.id === 'improvements' && <ImprovementsPanel data={data} />}
        </div>
      ))}
    </section>
  );
}

/* ---------------------------------------------------------------- shared pieces */

function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty__title">{title}</p>
      {children && <div className="empty__body">{children}</div>}
    </div>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div className="empty" role="status" aria-live="polite">
      <span className="spinner spinner--lg" aria-hidden="true" />
      <p className="empty__title">{label}</p>
    </div>
  );
}

function Failure({ error, title }: { error: ApiError | Error; title: string }) {
  return (
    <div className="notice notice--danger" role="alert">
      <p className="notice__title">{title}</p>
      <p>{error.message}</p>
    </div>
  );
}

function Line({ n }: { n: number | null | undefined }) {
  if (!n) return null;
  return <span className="line-ref">Line {n}</span>;
}

function LineRange({ start, end }: { start: number | null; end: number | null }) {
  if (!start) return null;
  return <span className="line-ref">{end && end !== start ? `Lines ${start}–${end}` : `Line ${start}`}</span>;
}

const CONFIDENCE_LABEL: Record<Confidence, string> = {
  high: 'High confidence',
  medium: 'Medium confidence',
  low: 'Low confidence',
  inconclusive: 'Inconclusive',
};

/* ---------------------------------------------------------------- execution */

const STATUS: Record<ExecutionStatus, { label: string; tone: 'success' | 'warning' | 'danger' }> = {
  success: { label: 'Ran successfully', tone: 'success' },
  compilation_error: { label: 'Compilation error', tone: 'danger' },
  runtime_error: { label: 'Runtime error', tone: 'danger' },
  time_limit_exceeded: { label: 'Time limit exceeded', tone: 'warning' },
  memory_limit_exceeded: { label: 'Memory limit exceeded', tone: 'warning' },
  internal_error: { label: 'Execution service error', tone: 'danger' },
};

function Output({ title, text, tone }: { title: string; text: string; tone?: 'danger' }) {
  return (
    <div className="output">
      <p className="output__title">{title}</p>
      <pre className={tone === 'danger' ? 'output__pre output__pre--danger' : 'output__pre'}>{text}</pre>
    </div>
  );
}

function ExecutionPanel({ slot, capabilities }: { slot: Slot<ExecutionResult>; capabilities: Capabilities | null }) {
  if (slot.state === 'loading') return <Loading label="Running your code…" />;
  if (slot.state === 'error') {
    const code = errorCode(slot.error);
    const title = code === 'execution_unconfigured' ? 'Execution is not configured' : 'The run did not complete';
    return <Failure error={slot.error} title={title} />;
  }
  if (slot.state === 'idle') {
    if (capabilities && capabilities.execution.status !== 'ready') {
      return (
        <Empty title={capabilities.execution.status === 'unconfigured' ? 'Execution is not configured on this server' : 'The execution service is unreachable'}>
          <p>
            Run needs a sandboxed execution provider (Judge0). Set <code>EXECUTION_PROVIDER</code>, <code>JUDGE0_BASE_URL</code> and{' '}
            <code>JUDGE0_API_KEY</code> on the API server. Complexity analysis still works without it.
          </p>
        </Empty>
      );
    }
    return (
      <Empty title="Run your code to see its output">
        <p>Output, errors, time and memory appear here. Ctrl+Enter in the editor runs it too.</p>
      </Empty>
    );
  }
  const r = slot.data;
  const status = STATUS[r.status];
  const noOutput = !r.stdout && !r.stderr && !r.compileOutput;
  return (
    <div className="stack-panel">
      <div className="result-head">
        <span className={`chip chip--${status.tone}`}>{status.label}</span>
        <dl className="meta">
          <div>
            <dt>Time</dt>
            <dd>{r.timeMs === null ? 'Not reported' : `${r.timeMs} ms`}</dd>
          </div>
          <div>
            <dt>Memory</dt>
            <dd>{r.memoryKb === null ? 'Not reported' : `${(r.memoryKb / 1024).toFixed(1)} MB`}</dd>
          </div>
          <div>
            <dt>Runtime</dt>
            <dd>{r.runtime}</dd>
          </div>
        </dl>
      </div>
      {r.status !== 'success' && r.statusDescription && <p className="muted small">{r.statusDescription}</p>}
      {r.compileOutput && <Output title="Compiler output" text={r.compileOutput} tone="danger" />}
      {r.stdout && <Output title="Standard output" text={r.stdout} />}
      {r.stderr && <Output title="Standard error" text={r.stderr} tone="danger" />}
      {noOutput && <p className="muted">The program finished without printing anything.</p>}
      {r.truncated && <p className="notice notice--warning">Output was longer than 64 KB and has been cut short.</p>}
      <p className="fine">
        Limits: {r.limits.cpuTimeSeconds}s CPU, {Math.round(r.limits.memoryKb / 1024)} MB memory. Ran by {r.provider} at{' '}
        {new Date(r.ranAt).toLocaleTimeString()}.
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------- complexity */

function ComplexityPanel({ slot }: { slot: Slot<ComplexityResult> }) {
  if (slot.state === 'loading') return <Loading label="Analysing complexity…" />;
  if (slot.state === 'error') return <Failure error={slot.error} title="Complexity analysis failed" />;
  if (slot.state === 'idle') {
    return (
      <Empty title="Analyze your code to estimate its complexity">
        <p>A rule-based analyzer reads loops, recursion and library calls. It runs on the server and never executes your code.</p>
      </Empty>
    );
  }
  const c = slot.data;
  return (
    <div className="stack-panel">
      <div className="bounds">
        {[
          { label: 'Time, worst case', est: c.timeComplexity },
          { label: 'Auxiliary space', est: c.spaceComplexity },
        ].map(({ label, est }) => (
          <div key={label} className="bound">
            <p className="bound__label">{label}</p>
            <p className="bound__value">{est.value}</p>
            <span className={`chip chip--conf-${est.confidence}`}>{CONFIDENCE_LABEL[est.confidence]}</span>
            <p className="bound__reason">{est.reason}</p>
          </div>
        ))}
      </div>
      <p className="fine">Static estimate from {c.analyzerVersion}. It reads the code's structure; it is not a proof.</p>

      {c.recursion.detected && (
        <div className="block">
          <h3 className="block__title">Recursion</h3>
          <p>
            {c.recursion.functions.join(', ')}
            {c.recursion.stackDepth && ` · call stack ${c.recursion.stackDepth}`}
          </p>
        </div>
      )}

      {c.patterns.length > 0 && (
        <div className="block">
          <h3 className="block__title">Patterns found</h3>
          <ul className="rows">
            {c.patterns.map((p) => (
              <li key={`${p.name}-${p.line}`}>
                <b>{p.name}</b>
                <span>{p.evidence}</span>
                <Line n={p.line} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {c.evidence.length > 0 && (
        <div className="block">
          <h3 className="block__title">Evidence</h3>
          <ul className="rows">
            {c.evidence.map((e, i) => (
              <li key={i}>
                <span>{e.detail}</span>
                <Line n={e.line} />
              </li>
            ))}
          </ul>
        </div>
      )}

      {c.limitations.length > 0 && (
        <div className="block">
          <h3 className="block__title">Limits of this estimate</h3>
          <ul className="bullets">
            {c.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------- AI review */

function AiUnconfigured() {
  return (
    <Empty title="AI review is not configured on this server">
      <p>
        Set <code>AI_PROVIDER=anthropic</code> and <code>AI_API_KEY</code> on the API server to enable it. Execution and complexity
        analysis work without it.
      </p>
    </Empty>
  );
}

function AiPanel({ slot, capabilities }: { slot: Slot<AiReview>; capabilities: Capabilities | null }) {
  if (slot.state === 'loading') return <Loading label="Reviewing your code… this can take up to a minute." />;
  if (slot.state === 'error') {
    if (errorCode(slot.error) === 'ai_unconfigured') return <AiUnconfigured />;
    return <Failure error={slot.error} title="The AI review did not complete" />;
  }
  if (slot.state === 'idle') {
    if (capabilities?.ai.status === 'unconfigured') return <AiUnconfigured />;
    return (
      <Empty title="Analyze your code to get a review">
        <p>A model reviews readability, structure and approach, using the complexity evidence above. It can be wrong; check what it says.</p>
      </Empty>
    );
  }
  const a = slot.data;
  return (
    <div className="stack-panel">
      <div className="block">
        <p className="lead-text">{a.summary}</p>
        <p className={a.alreadyEfficient ? 'verdict verdict--good' : 'verdict'}>
          <b>{a.alreadyEfficient ? 'Already efficient.' : 'Room to improve.'}</b> {a.efficiencyVerdict}
        </p>
      </div>

      {a.codeQuality.length > 0 && (
        <div className="block">
          <h3 className="block__title">Code quality</h3>
          <ul className="findings">
            {a.codeQuality.map((f, i) => (
              <li key={i}>
                <div className="finding__head">
                  <b>{f.title}</b>
                  <span className="chip chip--muted">{f.category}</span>
                  <LineRange start={f.lineStart} end={f.lineEnd} />
                </div>
                <p>{f.detail}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {a.patterns.length > 0 && (
        <div className="block">
          <h3 className="block__title">Patterns</h3>
          <ul className="findings">
            {a.patterns.map((p, i) => (
              <li key={i}>
                <div className="finding__head">
                  <b>{p.name}</b>
                  <span className="chip chip--muted">{p.status === 'used' ? 'Used' : 'Could apply'}</span>
                  <span className="chip chip--muted">{p.confidence} confidence</span>
                </div>
                <p>{p.why}</p>
                {p.limitations && <p className="muted small">Limits: {p.limitations}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}

      {a.limitations.length > 0 && (
        <div className="block">
          <h3 className="block__title">What this review could not judge</h3>
          <ul className="bullets">
            {a.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </div>
      )}
      <p className="fine">
        AI-generated by {a.model} at {new Date(a.generatedAt).toLocaleString()}. It can be wrong: verify before you rely on it.
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------- improvements */

function ImprovementsPanel({ data }: { data: ReportData }) {
  const ai = data.ai.state === 'done' ? data.ai.data : null;
  const complexity = data.complexity.state === 'done' ? data.complexity.data : null;
  const observations = complexity?.observations ?? [];
  const optimizations = ai?.optimizations ?? [];
  const nextSteps = ai?.nextSteps ?? [];

  if (data.ai.state === 'loading' || data.complexity.state === 'loading') return <Loading label="Gathering suggestions…" />;
  if (!observations.length && !optimizations.length && !nextSteps.length) {
    if (!complexity && !ai) {
      return (
        <Empty title="Analyze your code to see what to change">
          <p>Suggestions come from the complexity analyzer and, when configured, the AI review.</p>
        </Empty>
      );
    }
    return (
      <Empty title="No improvements to suggest">
        <p>
          {ai ? 'Neither the analyzer nor the review found anything to change.' : 'The analyzer found nothing to flag.'}
          {!ai && ' The AI review was not available for this run, so this covers structure only.'}
        </p>
      </Empty>
    );
  }
  return (
    <div className="stack-panel">
      {optimizations.length > 0 && (
        <div className="block">
          <h3 className="block__title">Suggested changes</h3>
          <ul className="findings">
            {optimizations.map((o, i) => (
              <li key={i}>
                <div className="finding__head">
                  <b>{o.title}</b>
                  <span className={`chip chip--prio-${o.priority}`}>{o.priority} priority</span>
                  <LineRange start={o.lineStart} end={o.lineEnd} />
                </div>
                <p>{o.recommendation}</p>
                <p className="muted small">Why: {o.evidence}</p>
                {o.tradeoffs && <p className="muted small">Trade-offs: {o.tradeoffs}</p>}
              </li>
            ))}
          </ul>
          <p className="fine">From the AI review; check each against your constraints.</p>
        </div>
      )}
      {observations.length > 0 && (
        <div className="block">
          <h3 className="block__title">Analyzer observations</h3>
          <ul className="rows">
            {observations.map((o, i) => (
              <li key={i}>
                <span>{o.message}</span>
                <Line n={o.line} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {nextSteps.length > 0 && (
        <div className="block">
          <h3 className="block__title">Next steps</h3>
          <ol className="bullets bullets--numbered">
            {nextSteps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

export type { TabId };
