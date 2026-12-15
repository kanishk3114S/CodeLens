/**
 * The unified report. Every panel shows only what the API returned for this code: nothing here is
 * sample data, and a part that was not configured, was skipped or failed says so instead of showing a
 * placeholder. Suggested code is shown to copy, never applied to the editor.
 */
import { createContext, useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { colorize } from '../components/monaco';
import { useTheme } from '../lab/util';
import { safeHighlightHtml } from './safeHtml';
import type { ReportData, Slot, SlotError } from './model';
import type {
  AiReview,
  AnalysisStatus,
  Capabilities,
  ComplexityResult,
  Confidence,
  ExecutionResult,
  ExecutionStatus,
  LanguageId,
  ScoreReport,
} from '../types';

export type TabId = 'execution' | 'complexity' | 'quality' | 'patterns' | 'optimizations' | 'score';
const TABS: Array<{ id: TabId; label: string }> = [
  { id: 'execution', label: 'Execution' },
  { id: 'complexity', label: 'Complexity' },
  { id: 'quality', label: 'Code quality' },
  { id: 'patterns', label: 'Patterns' },
  { id: 'optimizations', label: 'Optimizations' },
  { id: 'score', label: 'Score' },
];

const LANGUAGE_LABEL: Record<LanguageId, string> = { cpp: 'C++', python: 'Python', java: 'Java', javascript: 'JavaScript' };

interface ReportContext {
  language: LanguageId;
  onLine?: (line: number) => void;
  readOnly?: boolean;
}
const Ctx = createContext<ReportContext>({ language: 'cpp' });

interface Props {
  data: ReportData;
  capabilities: Capabilities | null;
  language: LanguageId;
  tab: TabId;
  onTabChange: (tab: TabId) => void;
  /** Reveals a line in the editor. */
  onLine?: (line: number) => void;
  /** A saved snapshot someone shared: parts that were never run read "not in this snapshot", not as next steps. */
  readOnly?: boolean;
  /** The session's title, for the downloaded file's name and heading. */
  title?: string;
}

export default function Report({ data, capabilities, language, tab, onTabChange, onLine, readOnly, title }: Props) {
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  // Printing (or saving as PDF) shows every section, not only the open tab. flushSync renders them
  // before the browser lays out the printed page.
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const before = () => flushSync(() => setPrinting(true));
    const after = () => setPrinting(false);
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);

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

  // keep the selected tab in view when the tab row scrolls (narrow panes); only the row scrolls, never the page
  useEffect(() => {
    const el = tabRefs.current[TABS.findIndex((t) => t.id === tab)];
    const row = el?.parentElement;
    if (!el || !row) return;
    const left = el.offsetLeft;
    const right = left + el.offsetWidth;
    if (left < row.scrollLeft) row.scrollLeft = left;
    else if (right > row.scrollLeft + row.clientWidth) row.scrollLeft = right - row.clientWidth;
  }, [tab]);

  const loading = (s: Slot<unknown>) => s.state === 'loading';
  const busy: Record<TabId, boolean> = {
    execution: loading(data.execution),
    complexity: loading(data.complexity),
    quality: loading(data.ai),
    patterns: loading(data.ai),
    optimizations: loading(data.ai),
    score: loading(data.score),
  };
  const counts: Partial<Record<TabId, number>> =
    data.ai.state === 'done'
      ? { quality: data.ai.data.issues.length, patterns: data.ai.data.patterns.length, optimizations: data.ai.data.optimizations.length }
      : {};
  const hasContent = [data.execution, data.complexity, data.ai, data.score].some((s) => s.state === 'done');
  // In a shared snapshot, a part that was never run is simply absent, not something to do next.
  const absent: Record<TabId, boolean> = {
    execution: data.execution.state === 'idle',
    complexity: data.complexity.state === 'idle',
    quality: data.ai.state === 'idle',
    patterns: data.ai.state === 'idle',
    optimizations: data.ai.state === 'idle' && data.complexity.state === 'idle',
    score: data.score.state === 'idle',
  };
  const markdown = () => toMarkdown(data, language, title);

  return (
    <Ctx.Provider value={{ language, onLine, readOnly }}>
      <section className="report" aria-label="Report">
        <Overview data={data} language={language} />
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
                {busy[t.id] ? <span className="spinner" aria-hidden="true" /> : counts[t.id] ? <span className="tab-count">{counts[t.id]}</span> : null}
              </button>
            ))}
          </div>
          {hasContent && (
            <div className="report__actions">
              <CopyButton label="Copy report" text={markdown} />
              <button type="button" className="btn btn--ghost btn--xs" onClick={() => downloadText(markdown(), reportFileName(title, language), 'text/markdown')}>
                Download .md
              </button>
              <button type="button" className="btn btn--ghost btn--xs" onClick={() => window.print()} title="Print, or save as PDF from the print dialog">
                Print
              </button>
            </div>
          )}
        </div>
        {TABS.map((t) => {
          const shown = printing || tab === t.id;
          return (
            <div
              key={t.id}
              id={`${baseId}-panel-${t.id}`}
              className="report__panel"
              role="tabpanel"
              aria-labelledby={`${baseId}-tab-${t.id}`}
              hidden={!shown}
              tabIndex={0}
            >
              {printing && <h2 className="report__print-title">{t.label}</h2>}
              {shown && <SourceNote tab={t.id} />}
              {shown && readOnly && absent[t.id] ? (
                <Empty title="Not in this snapshot">
                  <p>This part of the analysis was not saved with the session.</p>
                </Empty>
              ) : (
                <>
                  {shown && t.id === 'execution' && <ExecutionPanel slot={data.execution} capabilities={capabilities} />}
                  {shown && t.id === 'complexity' && <ComplexityPanel slot={data.complexity} ai={data.ai.state === 'done' ? data.ai.data : null} />}
                  {shown && t.id === 'quality' && <QualityPanel slot={data.ai} capabilities={capabilities} />}
                  {shown && t.id === 'patterns' && <PatternsPanel slot={data.ai} complexity={data.complexity} capabilities={capabilities} />}
                  {shown && t.id === 'optimizations' && <OptimizationsPanel data={data} capabilities={capabilities} />}
                  {shown && t.id === 'score' && <ScorePanel slot={data.score} />}
                </>
              )}
            </div>
          );
        })}
      </section>
    </Ctx.Provider>
  );
}

/* ---------------------------------------------------------------- where each section's content comes from */

const SOURCE: Record<TabId, { label: string; note: string }> = {
  execution: { label: 'Execution evidence', note: 'Measured by the execution service on one run of your input. Nothing here is estimated.' },
  complexity: { label: 'Static analysis', note: 'Estimated by rules that read the code. Deterministic, not a measurement, and not changed by the AI.' },
  quality: { label: 'AI observations', note: 'Written by a model and checked against your code. It can be wrong.' },
  patterns: { label: 'AI observations', note: 'Patterns from the model and the analyzer, each with its evidence. Check before relying on them.' },
  optimizations: { label: 'AI observations', note: 'Suggestions from the model and the analyzer. Only grounded Big-O changes affect the score.' },
  score: { label: 'Scoring evidence', note: 'Fixed rules applied to the evidence above. The model never sets a number.' },
};

function SourceNote({ tab }: { tab: TabId }) {
  const s = SOURCE[tab];
  return (
    <p className="source-note">
      <span className="source-note__label">{s.label}</span>
      <span className="source-note__text">{s.note}</span>
    </p>
  );
}

/* ---------------------------------------------------------------- overview */

const ANALYSIS_LABEL: Record<AnalysisStatus, { label: string; tone: Tone }> = {
  queued: { label: 'Queued', tone: 'muted' },
  running: { label: 'Analyzing', tone: 'muted' },
  completed: { label: 'Complete', tone: 'success' },
  partial: { label: 'Partial', tone: 'warning' },
  failed: { label: 'Failed', tone: 'danger' },
};

function Overview({ data, language }: { data: ReportData; language: LanguageId }) {
  const ex = data.execution;
  const cx = data.complexity.state === 'done' ? data.complexity.data : null;
  const sc = data.score;
  const active = data.analysis && (data.analysis.status === 'queued' || data.analysis.status === 'running');

  const execution =
    ex.state === 'done' ? <Chip tone={STATUS[ex.data.status].tone}>{STATUS[ex.data.status].label}</Chip>
    : ex.state === 'loading' ? <span className="skeleton skeleton--chip" aria-label="Running" />
    : ex.state === 'skipped' ? <Chip tone="muted">Not run</Chip>
    : ex.state === 'error' ? <Chip tone="danger">Run failed</Chip>
    : <span className="muted">Not run yet</span>;

  return (
    <div className="overview" aria-label="Summary">
      <div className="overview__score">
        <p className="overview__label">Score</p>
        {sc.state === 'loading' ? (
          <span className="skeleton skeleton--score" aria-label="Scoring" />
        ) : sc.state === 'done' && sc.data.overall !== null ? (
          <>
            <p className="overview__number">
              {sc.data.overall.toFixed(1)}
              <span>/10</span>
            </p>
            {sc.data.status === 'provisional' && <Chip tone="warning">Provisional</Chip>}
          </>
        ) : (
          <p className="overview__none">{sc.state === 'idle' ? 'Analyze to score' : 'Score unavailable'}</p>
        )}
      </div>
      <dl className="overview__facts">
        <div>
          <dt>Language</dt>
          <dd>{LANGUAGE_LABEL[language]}</dd>
        </div>
        <div>
          <dt>Execution</dt>
          <dd>{execution}</dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>{cx ? <Bound est={cx.timeComplexity} /> : data.complexity.state === 'loading' ? <span className="skeleton skeleton--text" /> : '—'}</dd>
        </div>
        <div>
          <dt>Space</dt>
          <dd>{cx ? <Bound est={cx.spaceComplexity} /> : data.complexity.state === 'loading' ? <span className="skeleton skeleton--text" /> : '—'}</dd>
        </div>
        <div>
          <dt>Analysis</dt>
          <dd>{data.analysis ? <Chip tone={ANALYSIS_LABEL[data.analysis.status].tone}>{ANALYSIS_LABEL[data.analysis.status].label}</Chip> : <span className="muted">Not analyzed</span>}</dd>
        </div>
      </dl>
      {active && <Progress data={data} />}
      {data.analysis?.history?.status === 'failed' && data.analysis.history.error && (
        <p className="notice notice--warning overview__note" role="alert">
          {data.analysis.history.error}
        </p>
      )}
    </div>
  );
}

function Bound({ est }: { est: { value: string; confidence: Confidence } }) {
  return (
    <span className="bound-inline" title={CONFIDENCE_LABEL[est.confidence]}>
      <code>{boundText(est)}</code>
      <span className={`conf-dot conf-dot--${est.confidence}`} aria-label={CONFIDENCE_LABEL[est.confidence]} />
    </span>
  );
}

function Progress({ data }: { data: ReportData }) {
  const steps: Array<{ label: string; slot: Slot<unknown> }> = [
    { label: 'Execution', slot: data.execution },
    { label: 'Complexity', slot: data.complexity },
    { label: 'AI review', slot: data.ai },
    { label: 'Score', slot: data.score },
  ];
  // seconds since this analysis started showing progress (the component mounts when it starts)
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return (
    <ol className="progress" aria-label="Analysis progress" aria-live="polite">
      {steps.map(({ label, slot }) => (
        <li key={label} className={`progress__step progress__step--${slot.state}`}>
          <span className="progress__dot" aria-hidden="true" />
          {label}
          <span className="sr-only">
            {slot.state === 'done' ? ' done' : slot.state === 'loading' ? ' in progress' : slot.state === 'error' ? ' failed' : slot.state === 'skipped' ? ' skipped' : ''}
          </span>
        </li>
      ))}
      <li className="progress__elapsed" aria-hidden="true">
        {elapsed}s
      </li>
    </ol>
  );
}

/* ---------------------------------------------------------------- shared pieces */

type Tone = 'success' | 'warning' | 'danger' | 'muted';

export function Chip({ tone, children, title }: { tone: Tone | string; children: ReactNode; title?: string }) {
  return (
    <span className={`chip chip--${tone}`} title={title}>
      {children}
    </span>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <p className="empty__title">{title}</p>
      {children && <div className="empty__body">{children}</div>}
    </div>
  );
}

export function Skeleton({ label }: { label: string }) {
  return (
    <div className="skeleton-panel" role="status" aria-live="polite">
      <span className="sr-only">{label}</span>
      <p className="skeleton-panel__label">
        <span className="spinner" aria-hidden="true" /> {label}
      </p>
      <span className="skeleton skeleton--line" />
      <span className="skeleton skeleton--line skeleton--w80" />
      <span className="skeleton skeleton--line skeleton--w60" />
    </div>
  );
}

export function Failure({ error, title }: { error: SlotError; title: string }) {
  return (
    <div className="notice notice--danger" role="alert">
      <p className="notice__title">{title}</p>
      <p>{error.message}</p>
    </div>
  );
}

function LineRef({ start, end }: { start: number | null | undefined; end?: number | null }) {
  const { onLine } = useContext(Ctx);
  if (!start) return null;
  const text = end && end !== start ? `Lines ${start}–${end}` : `Line ${start}`;
  if (!onLine) return <span className="line-ref">{text}</span>;
  return (
    <button
      type="button"
      className="line-ref line-ref--button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onLine(start);
      }}
      title="Show in the editor"
    >
      {text}
    </button>
  );
}

function CopyButton({ text, label = 'Copy' }: { text: string | (() => string); label?: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const t = window.setTimeout(() => setState('idle'), 1800);
    return () => window.clearTimeout(t);
  }, [state]);
  return (
    <button
      type="button"
      className="btn btn--ghost btn--xs"
      onClick={async (e) => {
        e.stopPropagation();
        try {
          await navigator.clipboard.writeText(typeof text === 'function' ? text() : text);
          setState('copied');
        } catch {
          setState('failed');
        }
      }}
    >
      <span aria-live="polite">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Copy failed' : label}</span>
    </button>
  );
}

/** A code excerpt, syntax-highlighted by Monaco's own tokenizer (which escapes the text). */
export function Excerpt({ code, caption, copy = true, language: own }: { code: string; caption?: ReactNode; copy?: boolean; language?: LanguageId }) {
  const ctx = useContext(Ctx);
  const language = own ?? ctx.language;
  const theme = useTheme();
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    colorize(code, language, theme).then(
      // highlighted markup is used only when it is exactly escaped text in spans; otherwise plain text
      (out) => live && setHtml(safeHighlightHtml(out)),
      () => live && setHtml(null),
    );
    return () => {
      live = false;
    };
  }, [code, language, theme]);
  return (
    <figure className="excerpt">
      {(caption || copy) && (
        <figcaption className="excerpt__bar">
          <span>{caption}</span>
          {copy && <CopyButton text={code} />}
        </figcaption>
      )}
      {html !== null ? <pre className="excerpt__code" dangerouslySetInnerHTML={{ __html: html }} /> : <pre className="excerpt__code">{code}</pre>}
    </figure>
  );
}

const CONFIDENCE_LABEL: Record<Confidence, string> = {
  high: 'High confidence',
  medium: 'Medium confidence',
  low: 'Low confidence',
  inconclusive: 'Unknown',
};

/** An inconclusive estimate has no Big-O: it reads "Unknown", which is not the same as a failed analysis. */
const boundText = (est: { value: string; confidence: Confidence }) => (est.confidence === 'inconclusive' ? 'Unknown' : est.value);

const SEVERITY_ORDER = { high: 0, medium: 1, low: 2 } as const;

function AiUnavailable({ slot, capabilities, idleTitle, idleBody }: { slot: Slot<AiReview>; capabilities: Capabilities | null; idleTitle: string; idleBody: string }) {
  if (slot.state === 'loading') return <Skeleton label="Reviewing your code… this can take up to a minute." />;
  if (slot.state === 'error') return <Failure error={slot.error} title="The AI review did not complete" />;
  const unconfigured = (slot.state === 'skipped' && slot.error.code === 'ai_unconfigured') || (slot.state === 'idle' && capabilities?.ai.status === 'unconfigured');
  if (unconfigured) {
    return (
      <Empty title="AI review is not configured on this server">
        <p>
          Set <code>AI_PROVIDER=anthropic</code> and <code>AI_API_KEY</code> on the API server to enable it. Execution and complexity analysis work
          without it.
        </p>
      </Empty>
    );
  }
  if (slot.state === 'skipped') {
    return (
      <Empty title="The AI review was not run">
        <p>{slot.error.message}</p>
      </Empty>
    );
  }
  return (
    <Empty title={idleTitle}>
      <p>{idleBody}</p>
    </Empty>
  );
}

/* ---------------------------------------------------------------- execution */

const STATUS: Record<ExecutionStatus, { label: string; tone: Tone }> = {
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
      <div className="output__bar">
        <p className="output__title">{title}</p>
        <CopyButton text={text} />
      </div>
      <pre className={tone === 'danger' ? 'output__pre output__pre--danger' : 'output__pre'}>{text}</pre>
    </div>
  );
}

function ExecutionUnconfigured({ unreachable }: { unreachable?: boolean }) {
  return (
    <Empty title={unreachable ? 'The execution service is unreachable' : 'Execution is not configured on this server'}>
      <p>
        Running code needs a sandboxed execution provider (Judge0). Set <code>EXECUTION_PROVIDER</code>, <code>JUDGE0_BASE_URL</code> and{' '}
        <code>JUDGE0_API_KEY</code> on the API server. Complexity analysis works without it.
      </p>
    </Empty>
  );
}

function ExecutionPanel({ slot, capabilities }: { slot: Slot<ExecutionResult>; capabilities: Capabilities | null }) {
  if (slot.state === 'loading') return <Skeleton label="Running your code in the sandbox…" />;
  if (slot.state === 'error') {
    if (slot.error.code === 'execution_unconfigured') return <ExecutionUnconfigured />;
    const title = slot.error.code === 'execution_unavailable' ? 'The execution service is unavailable' : 'The run did not complete';
    return <Failure error={slot.error} title={title} />;
  }
  if (slot.state === 'skipped') {
    if (slot.error.code === 'execution_unconfigured') return <ExecutionUnconfigured />;
    return (
      <Empty title="The code was not run">
        <p>{slot.error.message}</p>
      </Empty>
    );
  }
  if (slot.state === 'idle') {
    if (capabilities && capabilities.execution.status !== 'ready') return <ExecutionUnconfigured unreachable={capabilities.execution.status === 'unavailable'} />;
    return (
      <Empty title="Run your code to see its output">
        <p>Output, errors, time and memory appear here. Ctrl+Enter in the editor runs it too. Analyze runs it as part of the full report.</p>
      </Empty>
    );
  }
  const r = slot.data;
  const status = STATUS[r.status];
  const noOutput = !r.stdout && !r.stderr && !r.compileOutput;
  return (
    <div className="stack-panel">
      <div className="result-head">
        <Chip tone={status.tone}>{status.label}</Chip>
        <dl className="meta">
          <div>
            <dt>CPU time</dt>
            <dd>{r.timeMs === null ? 'Unavailable' : `${r.timeMs} ms`}</dd>
          </div>
          <div>
            <dt>Memory</dt>
            <dd>{r.memoryKb === null ? 'Unavailable' : `${(r.memoryKb / 1024).toFixed(1)} MB`}</dd>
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
        One run on the input you gave. Limits: {r.limits.cpuTimeSeconds}s CPU, {Math.round(r.limits.memoryKb / 1024)} MB memory, no network. Measured
        by {r.provider} at {new Date(r.ranAt).toLocaleTimeString()}.
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------- complexity */

function ComplexityPanel({ slot, ai }: { slot: Slot<ComplexityResult>; ai: AiReview | null }) {
  if (slot.state === 'loading') return <Skeleton label="Analysing complexity…" />;
  if (slot.state === 'error' || slot.state === 'skipped') return <Failure error={slot.error} title="Complexity analysis failed" />;
  if (slot.state === 'idle') {
    return (
      <Empty title="Analyze your code to estimate its complexity">
        <p>A rule-based analyzer reads loops, recursion and data structures. It runs on the server and never executes your code.</p>
      </Empty>
    );
  }
  const c = slot.data;
  const space = c.spaceBreakdown;
  return (
    <div className="stack-panel">
      <div className="bounds">
        {[
          { label: 'Time, worst case', est: c.timeComplexity },
          { label: 'Auxiliary space', est: c.spaceComplexity },
        ].map(({ label, est }) => (
          <div key={label} className="bound">
            <p className="bound__label">{label}</p>
            <p className={`bound__value${est.confidence === 'inconclusive' ? ' bound__value--unknown' : ''}`}>{boundText(est)}</p>
            <Chip tone={`conf-${est.confidence}`}>{est.confidence === 'inconclusive' ? 'Not determinable statically' : CONFIDENCE_LABEL[est.confidence]}</Chip>
            <p className="bound__reason">{est.reason}</p>
          </div>
        ))}
      </div>
      <p className="fine">Static estimate from {c.analyzerVersion}. It reads the code's structure; it is not a proof. The AI review cannot change it.</p>

      {ai?.complexityDisagreement && (
        <div className="notice notice--warning">
          <p className="notice__title">The AI review questions this estimate</p>
          <p>{ai.complexityDisagreement}</p>
          <p className="fine">Shown for you to check. The estimate above is unchanged.</p>
        </div>
      )}

      {c.bottlenecks && c.bottlenecks.length > 0 && (
        <Block title="Where the time goes">
          <ul className="rows">
            {c.bottlenecks.map((b, i) => (
              <li key={i}>
                <code className="cost">{b.cost}</code>
                <span>{b.detail}</span>
                <LineRef start={b.line} />
              </li>
            ))}
          </ul>
        </Block>
      )}

      {space && (space.auxiliary.length > 0 || space.recursionStack) && (
        <Block title="Memory it allocates">
          <ul className="rows">
            {space.auxiliary.map((s, i) => (
              <li key={i}>
                <code className="cost">{s.growth}</code>
                <span>{s.detail}</span>
                <LineRef start={s.line} />
              </li>
            ))}
            {space.recursionStack && (
              <li>
                <code className="cost">{space.recursionStack}</code>
                <span>Recursion call stack</span>
              </li>
            )}
          </ul>
          <p className="fine">{space.inputNote}</p>
        </Block>
      )}

      {c.recursion.detected && (
        <Block title="Recursion">
          <p>
            {c.recursion.functions.join(', ')}
            {c.recursion.stackDepth && ` · call stack ${c.recursion.stackDepth}`}
          </p>
        </Block>
      )}

      {c.patterns.length > 0 && (
        <Block title="Structures found">
          <ul className="rows">
            {c.patterns.map((p) => (
              <li key={`${p.name}-${p.line}`}>
                <b>{p.name}</b>
                <span>{p.evidence}</span>
                <LineRef start={p.line} />
              </li>
            ))}
          </ul>
        </Block>
      )}

      {c.evidence.length > 0 && (
        <details className="finding">
          <summary className="finding__summary">
            <span className="finding__title">How the estimate was built</span>
            <span className="muted small">{c.evidence.length} steps</span>
          </summary>
          <ul className="rows finding__body">
            {c.evidence.map((e, i) => (
              <li key={i}>
                <span>{e.detail}</span>
                <LineRef start={e.line} />
              </li>
            ))}
          </ul>
        </details>
      )}

      {c.limitations.length > 0 && (
        <Block title="Limits of this estimate">
          <ul className="bullets">
            {c.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </Block>
      )}
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="block">
      <h3 className="block__title">{title}</h3>
      {children}
    </div>
  );
}

/* ---------------------------------------------------------------- code quality */

const CATEGORY_LABEL = { readability: 'Readability', maintainability: 'Maintainability', implementation: 'Implementation' } as const;

function EvidenceQuote({ evidence, verified }: { evidence: string; verified: boolean }) {
  if (!evidence) return null;
  return <Excerpt code={evidence} caption={verified ? 'From your code' : 'Quoted by the review (not found verbatim in your code)'} />;
}

function QualityPanel({ slot, capabilities }: { slot: Slot<AiReview>; capabilities: Capabilities | null }) {
  if (slot.state !== 'done') {
    return <AiUnavailable slot={slot} capabilities={capabilities} idleTitle="Analyze your code to review its quality" idleBody="A model reviews readability, maintainability and implementation risks, using the complexity and run evidence. It can be wrong; check what it says." />;
  }
  const a = slot.data;
  // generic advice sorts after specific findings of the same severity
  const issues = [...a.issues].sort((x, y) => SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity] || Number(Boolean(x.generic)) - Number(Boolean(y.generic)));
  return (
    <div className="stack-panel">
      <div className="block">
        <p className="lead-text">{a.summary}</p>
        <p className={a.alreadyEfficient ? 'verdict verdict--good' : 'verdict'}>
          <b>{a.alreadyEfficient ? 'Already efficient.' : 'Room to improve.'}</b> {a.efficiencyVerdict}
        </p>
      </div>
      {a.strengths.length > 0 && (
        <Block title="What works well">
          <ul className="bullets">
            {a.strengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </Block>
      )}
      {issues.length === 0 ? (
        <Empty title="No quality issues found">
          <p>The review found nothing to change in readability, maintainability or implementation.</p>
        </Empty>
      ) : (
        <Block title={`Issues (${issues.length})`}>
          <div className="findings">
            {issues.map((f, i) => (
              <details key={i} className="finding" open={i === 0 && f.severity === 'high'}>
                <summary className="finding__summary">
                  <Chip tone={`sev-${f.severity}`}>{f.severity}</Chip>
                  <span className="finding__title">{f.title}</span>
                  <span className="muted small">{CATEGORY_LABEL[f.category]}</span>
                  {f.generic && <Chip tone="muted">General advice</Chip>}
                  <LineRef start={f.lineStart} end={f.lineEnd} />
                </summary>
                <div className="finding__body">
                  <p>{f.description}</p>
                  {f.impact && (
                    <p>
                      <b>Why it matters.</b> {f.impact}
                    </p>
                  )}
                  <EvidenceQuote evidence={f.evidence} verified={f.evidenceVerified} />
                  {f.generic && <p className="fine">General advice that is not tied to a specific line of your code. It is shown for reference and does not affect the score.</p>}
                  {f.recommendation && (
                    <p>
                      <b>Recommendation.</b> {f.recommendation}
                    </p>
                  )}
                </div>
              </details>
            ))}
          </div>
        </Block>
      )}
      <AiFooter review={a} />
    </div>
  );
}

function AiFooter({ review }: { review: AiReview }) {
  return (
    <>
      {review.limitations.length > 0 && (
        <Block title="What this review could not judge">
          <ul className="bullets">
            {review.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </Block>
      )}
      <p className="fine">
        AI-generated by {review.model} at {new Date(review.generatedAt).toLocaleString()}
        {review.coverage.lines > 0 && `, from all ${review.coverage.lines} lines of the program`}. Line references and quotes are checked against your code.
        It can be wrong: verify before you rely on it.
      </p>
    </>
  );
}

/* ---------------------------------------------------------------- patterns */

function PatternsPanel({ slot, complexity, capabilities }: { slot: Slot<AiReview>; complexity: Slot<ComplexityResult>; capabilities: Capabilities | null }) {
  if (slot.state !== 'done') {
    const found = complexity.state === 'done' ? complexity.data.patterns : [];
    return (
      <div className="stack-panel">
        <AiUnavailable slot={slot} capabilities={capabilities} idleTitle="Analyze your code to find patterns" idleBody="The review names the techniques your code uses, and ones that could apply, with the evidence for each." />
        {found.length > 0 && (
          <Block title="Structures the analyzer found">
            <ul className="rows">
              {found.map((p) => (
                <li key={`${p.name}-${p.line}`}>
                  <b>{p.name}</b>
                  <span>{p.evidence}</span>
                  <LineRef start={p.line} />
                </li>
              ))}
            </ul>
          </Block>
        )}
      </div>
    );
  }
  const used = slot.data.patterns.filter((p) => p.status === 'used');
  const could = slot.data.patterns.filter((p) => p.status === 'could_apply');
  if (!used.length && !could.length) {
    return (
      <Empty title="No patterns identified">
        <p>The review did not identify a named technique in this code or one that clearly applies.</p>
      </Empty>
    );
  }
  const group = (title: string, items: AiReview['patterns']) =>
    items.length > 0 && (
      <Block title={title}>
        <div className="findings">
          {items.map((p, i) => (
            <details key={i} className="finding">
              <summary className="finding__summary">
                <span className="finding__title">{p.name}</span>
                <Chip tone="muted">{CONFIDENCE_LABEL[p.confidence]}</Chip>
                {p.status === 'could_apply' && p.improvesComplexity === 'yes' && <Chip tone="success">Lowers Big-O</Chip>}
                {p.status === 'could_apply' && p.improvesComplexity === 'no' && <Chip tone="muted">Same Big-O</Chip>}
                <LineRef start={p.lineStart} end={p.lineEnd} />
              </summary>
              <div className="finding__body">
                <p>
                  <b>Why it fits.</b> {p.explanation}
                </p>
                <EvidenceQuote evidence={p.evidence} verified={p.evidenceVerified} />
                {p.supportingProperty && (
                  <p>
                    <b>Relies on.</b> {p.supportingProperty}
                  </p>
                )}
                {p.whenApplicable && (
                  <p>
                    <b>{p.status === 'used' ? 'Valid when.' : 'Conditions.'}</b> {p.whenApplicable}
                  </p>
                )}
                {p.tradeoffs && (
                  <p className="muted">
                    <b>Trade-offs.</b> {p.tradeoffs}
                  </p>
                )}
              </div>
            </details>
          ))}
        </div>
      </Block>
    );
  return (
    <div className="stack-panel">
      {group('Used in this code', used)}
      {group('Could apply', could)}
      <AiFooter review={slot.data} />
    </div>
  );
}

/* ---------------------------------------------------------------- optimizations */

const KIND_LABEL = { asymptotic: 'Changes the Big-O', constant_factor: 'Constant factor', memory: 'Memory' } as const;

function OptimizationsPanel({ data, capabilities }: { data: ReportData; capabilities: Capabilities | null }) {
  const complexity = data.complexity.state === 'done' ? data.complexity.data : null;
  const observations = complexity?.observations ?? [];
  const analyzerBlock = observations.length > 0 && (
    <Block title="Analyzer observations">
      <ul className="rows">
        {observations.map((o, i) => (
          <li key={i}>
            <span>{o.message}</span>
            <LineRef start={o.line} />
          </li>
        ))}
      </ul>
    </Block>
  );

  if (data.ai.state !== 'done') {
    return (
      <div className="stack-panel">
        <AiUnavailable slot={data.ai} capabilities={capabilities} idleTitle="Analyze your code to see what to change" idleBody="Suggestions come from the complexity analyzer and the AI review, each with where, why and the trade-offs." />
        {analyzerBlock}
      </div>
    );
  }
  const a = data.ai.data;
  const opts = [...a.optimizations].sort((x, y) => SEVERITY_ORDER[x.priority] - SEVERITY_ORDER[y.priority]);
  return (
    <div className="stack-panel">
      {opts.length === 0 ? (
        <Empty title={a.alreadyEfficient ? 'No optimizations needed' : 'No specific optimizations suggested'}>
          <p>{a.efficiencyVerdict}</p>
        </Empty>
      ) : (
        <Block title={`Suggested changes (${opts.length})`}>
          <div className="findings">
            {opts.map((o, i) => (
              <details key={i} className="finding" open={i === 0}>
                <summary className="finding__summary">
                  <Chip tone={`sev-${o.priority}`}>{o.priority}</Chip>
                  <span className="finding__title">{o.title}</span>
                  <span className="muted small">{KIND_LABEL[o.kind]}</span>
                  <LineRef start={o.lineStart} end={o.lineEnd} />
                </summary>
                <div className="finding__body">
                  <dl className="facts">
                    <div>
                      <dt>What</dt>
                      <dd>{o.issue}</dd>
                    </div>
                    {o.whyItMatters && (
                      <div>
                        <dt>Why it matters</dt>
                        <dd>{o.whyItMatters}</dd>
                      </div>
                    )}
                    <div>
                      <dt>Change</dt>
                      <dd>{o.suggestion}</dd>
                    </div>
                    {o.tradeoffs && (
                      <div>
                        <dt>Trade-offs</dt>
                        <dd>{o.tradeoffs}</dd>
                      </div>
                    )}
                  </dl>
                  {o.evidence ? <EvidenceQuote evidence={o.evidence} verified={o.evidenceVerified} /> : null}
                  {o.exampleCode && <Excerpt code={o.exampleCode} caption="Sketch of the change. Not applied to your code." />}
                  <p className="fine">
                    {CONFIDENCE_LABEL[o.confidence]}.{' '}
                    {o.kind === 'asymptotic' && o.confidence !== 'low' && (o.evidenceVerified || o.lineStart !== null)
                      ? 'Counted in the efficiency score.'
                      : 'Shown for reference; it does not affect the score.'}
                  </p>
                </div>
              </details>
            ))}
          </div>
        </Block>
      )}
      {analyzerBlock}
      {a.nextSteps.length > 0 && (
        <Block title="Next steps">
          <ol className="bullets bullets--numbered">
            {a.nextSteps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </Block>
      )}
      <p className="fine">Suggestions from the AI review; check each against your constraints. Nothing is changed in the editor.</p>
    </div>
  );
}

/* ---------------------------------------------------------------- score */

const SOURCE_LABEL = { analyzer: 'Analyzer', execution: 'Run', review: 'Review', metrics: 'Measured' } as const;

function ScorePanel({ slot }: { slot: Slot<ScoreReport> }) {
  if (slot.state === 'loading') return <Skeleton label="Waiting for the evidence to score…" />;
  if (slot.state === 'error' || slot.state === 'skipped') return <Failure error={slot.error} title="The score could not be computed" />;
  if (slot.state === 'idle') {
    return (
      <Empty title="Analyze your code to score it">
        <p>The score comes from a fixed rubric over the analysis evidence: efficiency 35%, implementation 25%, readability 20%, maintainability 20%.</p>
      </Empty>
    );
  }
  const s = slot.data;
  return (
    <div className="stack-panel">
      <div className="score-head">
        {s.overall !== null ? (
          <p className="score-head__number">
            {s.overall.toFixed(1)}
            <span>/10</span>
          </p>
        ) : (
          <p className="score-head__none">Score unavailable</p>
        )}
        {s.status === 'provisional' && <Chip tone="warning">Provisional</Chip>}
        {s.status === 'available' && <Chip tone="success">Full evidence</Chip>}
      </div>
      {s.reasons.length > 0 && (
        <ul className="bullets">
          {s.reasons.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      )}
      <div className="categories">
        {s.categories.map((c) => (
          <details key={c.id} className="finding">
            <summary className="finding__summary">
              <span className="finding__title">{c.label}</span>
              <span className="muted small">{Math.round(c.weight * 100)}%</span>
              <span className="category__score">{c.score === null ? 'Not scored' : `${c.score.toFixed(1)} / 10`}</span>
              {c.score !== null && (
                <span className="meter" aria-hidden="true">
                  <span style={{ width: `${c.score * 10}%` }} />
                </span>
              )}
            </summary>
            <div className="finding__body">
              <p className="muted">{c.reason}</p>
              {c.evidence.length > 0 && (
                <ul className="rows">
                  {c.evidence.map((e, i) => (
                    <li key={i}>
                      <code className="cost">{e.impact > 0 ? `−${e.impact}` : '±0'}</code>
                      <span>
                        <span className="muted small">{SOURCE_LABEL[e.source]}:</span> {e.text}
                      </span>
                      <LineRef start={e.line} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </details>
        ))}
      </div>
      <p className="fine">
        {s.method} Rubric {s.rubricVersion}. The model never produces the number.
      </p>
    </div>
  );
}

/* ---------------------------------------------------------------- copy, download and print */

/** Saves text as a file through a temporary object URL (nothing leaves the browser). */
function downloadText(text: string, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// eslint-disable-next-line react-refresh/only-export-components
export function reportFileName(title: string | undefined, language: LanguageId): string {
  const slug = (title ?? '')
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '-')
    .slice(0, 60)
    .replace(/-+$/, '');
  return `codelens-${slug || language}-report.md`;
}

function toMarkdown(data: ReportData, language: LanguageId, title?: string): string {
  const out: string[] = [`# ${title ? `${title.replace(/[\r\n]+/g, ' ')} · ` : ''}CodeLens report (${LANGUAGE_LABEL[language]})`, ''];
  const s = data.score.state === 'done' ? data.score.data : null;
  out.push(`**Score:** ${s?.overall != null ? `${s.overall.toFixed(1)}/10${s.status === 'provisional' ? ' (provisional)' : ''}` : 'unavailable'}`);
  if (data.execution.state === 'done') {
    const r = data.execution.data;
    out.push(`**Execution:** ${STATUS[r.status].label}${r.timeMs !== null ? `, ${r.timeMs} ms CPU` : ''}${r.memoryKb !== null ? `, ${(r.memoryKb / 1024).toFixed(1)} MB` : ''}`);
  }
  if (data.complexity.state === 'done') {
    const c = data.complexity.data;
    out.push(`**Time:** ${boundText(c.timeComplexity)} (${c.timeComplexity.confidence === 'inconclusive' ? 'unknown' : `${c.timeComplexity.confidence} confidence`}) · **Space:** ${boundText(c.spaceComplexity)} (${c.spaceComplexity.confidence === 'inconclusive' ? 'unknown' : `${c.spaceComplexity.confidence} confidence`})`);
  }
  const lines = (a: number | null, b: number | null) => (a ? ` (line${b && b !== a ? `s ${a}–${b}` : ` ${a}`})` : '');
  if (data.ai.state === 'done') {
    const a = data.ai.data;
    out.push('', '## Summary', a.summary, '', a.efficiencyVerdict);
    if (a.issues.length) {
      out.push('', '## Code quality');
      for (const f of a.issues) out.push(`- **${f.title}** [${f.severity}, ${f.category}]${lines(f.lineStart, f.lineEnd)}: ${f.description}${f.recommendation ? ` ${f.recommendation}` : ''}`);
    }
    if (a.patterns.length) {
      out.push('', '## Patterns');
      for (const p of a.patterns) out.push(`- **${p.name}** (${p.status === 'used' ? 'used' : 'could apply'})${lines(p.lineStart, p.lineEnd)}: ${p.explanation}`);
    }
    if (a.optimizations.length) {
      out.push('', '## Optimizations');
      for (const o of a.optimizations) {
        out.push(`- **${o.title}** [${o.priority}, ${KIND_LABEL[o.kind]}]${lines(o.lineStart, o.lineEnd)}: ${o.issue} ${o.suggestion}${o.tradeoffs ? ` Trade-offs: ${o.tradeoffs}` : ''}`);
      }
    }
  }
  if (s) {
    out.push('', '## Score breakdown');
    for (const c of s.categories) out.push(`- ${c.label} (${Math.round(c.weight * 100)}%): ${c.score === null ? 'not scored' : `${c.score.toFixed(1)}/10`}`);
    out.push('', `_Rubric ${s.rubricVersion}. Complexity is a static estimate; AI findings can be wrong._`);
  }
  return out.join('\n');
}
