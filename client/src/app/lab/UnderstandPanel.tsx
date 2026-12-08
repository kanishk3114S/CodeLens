/**
 * Code Understanding Studio. A static explanation written from reading the code: it is never shown as
 * a trace of a real run. Line references were checked against the file on the server; clicking one
 * marks those lines in the editor, and only while the code is the code that was explained.
 */
import { useId, useState } from 'react';
import { api } from '../api';
import { Chip, Empty, Failure, Skeleton } from '../report/Report';
import type { Aspect, Depth, FocusedExplanation, LabStatus, LanguageId, LineRange, Walkthrough } from '../types';
import { LineButton, Section, ServiceNote } from './common';
import { codeKey, useRequest } from './util';

interface Props {
  language: LanguageId;
  code: string;
  status: LabStatus | undefined;
  /** Marks lines in the editor; null when the editor is not ready. */
  onMark: (range: LineRange) => void;
  /** The lines selected in the editor, for "Explain selection". */
  selection: () => LineRange | null;
}

const DEPTHS: Array<{ id: Depth; label: string }> = [
  { id: 'standard', label: 'Standard' },
  { id: 'simple', label: 'Beginner' },
  { id: 'technical', label: 'Technical' },
];
const ASPECTS: Array<{ id: Aspect; label: string }> = [
  { id: 'simple', label: 'Simply' },
  { id: 'technical', label: 'Technically' },
  { id: 'algorithm', label: 'The algorithm' },
  { id: 'data_structure', label: 'The data structures' },
];
const NAV = [
  { id: 'overview', label: 'Overview' },
  { id: 'functions', label: 'Functions' },
  { id: 'walkthrough', label: 'Walkthrough' },
  { id: 'structures', label: 'Data structures' },
  { id: 'algorithms', label: 'Algorithms' },
  { id: 'example', label: 'Example' },
] as const;

type Explained = { explanation: Walkthrough; cached: boolean; key: string };
type Focused = { focus: FocusedExplanation; key: string };

export default function UnderstandPanel({ language, code, status, onMark, selection }: Props) {
  const [depth, setDepth] = useState<Depth>('standard');
  const [aspect, setAspect] = useState<Aspect>('simple');
  const [focusError, setFocusError] = useState<string | null>(null);
  const walk = useRequest<Explained>();
  const focus = useRequest<Focused>();
  const baseId = useId();
  const key = codeKey(language, code);
  const ready = status === 'ready';

  const explain = () =>
    walk.run(async (signal) => {
      const { explanation, cached } = await api.understand({ language, code, depth }, signal);
      return { explanation, cached, key };
    });

  const explainSelection = () => {
    const sel = selection();
    if (!sel) return setFocusError('Select some lines in the editor first.');
    setFocusError(null);
    void focus.run(async (signal) => {
      const res = await api.explainSelection({ language, code, focus: { lineStart: sel.start, lineEnd: sel.end, aspect } }, signal);
      return { focus: res.focus, key };
    });
  };

  const jump = (id: string) => document.getElementById(`${baseId}-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  const w = walk.slot.state === 'done' ? walk.slot.data : null;
  const walkStale = Boolean(w && w.key !== key);
  const mark = walkStale ? undefined : onMark;

  return (
    <div className="lab">
      <div className="lab__intro">
        <p className="lab__lead">A guided reading of the code in the editor: what it does, function by function, with line references you can click.</p>
        <p className="fine">
          Written by the AI from the source alone. Nothing is executed, so this is an explanation of the code, not a trace of a real run.
        </p>
      </div>
      <ServiceNote status={status} what="the code explainer" env="AI_PROVIDER and AI_API_KEY" />

      <div className="lab-controls">
        <label className="mini-field">
          <span className="mini-field__label">Depth</span>
          <select className="select" value={depth} onChange={(e) => setDepth(e.target.value as Depth)} disabled={!ready}>
            {DEPTHS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn--primary btn--sm" type="button" onClick={explain} disabled={!ready || !code.trim() || walk.slot.state === 'loading'}>
          {walk.slot.state === 'loading' ? 'Explaining…' : w ? 'Explain again' : 'Explain code'}
        </button>
      </div>

      {walk.slot.state === 'idle' && ready && (
        <Empty title="Explain the code in the editor">
          <p>You get an overview, each function’s role, a step-by-step walkthrough, the data structures and the algorithms, with line references.</p>
        </Empty>
      )}
      {walk.slot.state === 'loading' && <Skeleton label="Reading the code…" />}
      {walk.slot.state === 'error' && <Failure error={walk.slot.error} title="The explanation could not be produced" />}

      {w && (
        <article className="lab-result" aria-label="Code explanation">
          {walkStale && <p className="notice notice--warning">The code changed since this explanation. Line references are disabled until you explain it again.</p>}
          <div className="lab-meta">
            <Chip tone="muted">Static explanation</Chip>
            <Chip tone={w.explanation.status === 'complete' ? 'success' : 'warning'}>{w.explanation.status === 'complete' ? 'Covers every function' : 'Partial'}</Chip>
            {w.cached && <Chip tone="muted">Reused for identical code</Chip>}
            <span className="fine">{w.explanation.basis}</span>
          </div>
          {w.explanation.missingFunctions.length > 0 && (
            <p className="notice notice--warning">
              Not explained: {w.explanation.missingFunctions.join(', ')}. The analyzer found {w.explanation.missingFunctions.length === 1 ? 'this function' : 'these functions'} in the code, but the explanation does not cover {w.explanation.missingFunctions.length === 1 ? 'it' : 'them'}.
            </p>
          )}

          <nav className="lab-nav" aria-label="Explanation sections">
            {NAV.map((n) => (
              <button key={n.id} type="button" className="lab-nav__item" onClick={() => jump(n.id)}>
                {n.label}
              </button>
            ))}
          </nav>

          <Section id={`${baseId}-overview`} title="Overview">
            <dl className="defs">
              <dt>Purpose</dt>
              <dd>{w.explanation.overview.purpose}</dd>
              <dt>Approach</dt>
              <dd>{w.explanation.overview.approach}</dd>
              <dt>Main algorithm</dt>
              <dd>{w.explanation.overview.mainAlgorithm ?? 'None identified'}</dd>
              <dt>Execution flow</dt>
              <dd>{w.explanation.overview.executionFlow}</dd>
            </dl>
          </Section>

          <Section id={`${baseId}-functions`} title="Functions" aside={<span className="fine">{w.explanation.functions.length}</span>}>
            {w.explanation.functions.length === 0 ? (
              <p className="fine">No functions were identified.</p>
            ) : (
              <ul className="lab-list">
                {w.explanation.functions.map((f) => (
                  <li key={f.name} className="lab-item">
                    <div className="lab-item__head">
                      <code className="lab-item__name">{f.name}</code>
                      {f.lineSource === 'model' && <Chip tone="muted" title="The range was given by the model and checked against the file">Range checked</Chip>}
                      <LineButton range={f.lines} onShow={mark} />
                    </div>
                    <p>{f.responsibility}</p>
                    {f.role && <p className="fine">{f.role}</p>}
                    {f.parameters.length > 0 && (
                      <dl className="defs defs--compact">
                        {f.parameters.map((p) => (
                          <div key={p.name} className="defs__row">
                            <dt>
                              <code>{p.name}</code>
                            </dt>
                            <dd>{p.meaning}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    {f.returns && <p className="fine">Returns: {f.returns}</p>}
                    {f.importantVariables.length > 0 && (
                      <p className="fine">
                        Key variables:{' '}
                        {f.importantVariables.map((v, i) => (
                          <span key={v.name}>
                            {i > 0 && '; '}
                            <code>{v.name}</code> — {v.role}
                          </span>
                        ))}
                      </p>
                    )}
                    {f.calls.length > 0 && <p className="fine">Calls: {f.calls.join(', ')}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section id={`${baseId}-walkthrough`} title="Walkthrough">
            {w.explanation.walkthrough.length === 0 ? (
              <p className="fine">No walkthrough steps were produced.</p>
            ) : (
              <ol className="steps">
                {w.explanation.walkthrough.map((s, i) => (
                  <li key={i} className="steps__item">
                    <div className="lab-item__head">
                      <span className="steps__title">{s.section}</span>
                      {s.functionName && <code className="fine">{s.functionName}</code>}
                      <LineButton range={s.lines} onShow={mark} />
                    </div>
                    <p>{s.explanation}</p>
                  </li>
                ))}
              </ol>
            )}
          </Section>

          <Section id={`${baseId}-structures`} title="Data structures">
            {w.explanation.dataStructures.length === 0 ? (
              <p className="fine">No data structures beyond plain variables were identified.</p>
            ) : (
              <ul className="lab-list">
                {w.explanation.dataStructures.map((d, i) => (
                  <li key={i} className="lab-item">
                    <div className="lab-item__head">
                      <code className="lab-item__name">{d.name}</code>
                      <Chip tone="muted">{d.kind.replace('_', ' ')}</Chip>
                      <LineButton range={d.lines} onShow={mark} />
                    </div>
                    <p>{d.purpose}</p>
                    {d.whyChosen && <p className="fine">Why: {d.whyChosen}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section id={`${baseId}-algorithms`} title="Algorithms">
            {w.explanation.algorithms.length === 0 ? (
              <p className="fine">No named algorithm was identified.</p>
            ) : (
              <ul className="lab-list">
                {w.explanation.algorithms.map((a, i) => (
                  <li key={i} className="lab-item">
                    <div className="lab-item__head">
                      <span className="lab-item__name">{a.name}</span>
                      <Chip tone={`conf-${a.confidence}`}>{a.confidence} confidence</Chip>
                      {!a.evidenceVerified && <Chip tone="warning" title="The quoted evidence was not found in the code">Evidence not found in code</Chip>}
                      <LineButton range={a.lines} onShow={mark} />
                    </div>
                    <p>{a.explanation}</p>
                    {a.evidence && <pre className="output__pre output__pre--small">{a.evidence}</pre>}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section id={`${baseId}-example`} title="Example">
            {w.explanation.example ? (
              <div className="hypo">
                <p className="hypo__label">Hypothetical example: the model’s reading of how the code would handle this input. It was not run.</p>
                <pre className="output__pre output__pre--small">{w.explanation.example.input}</pre>
                <ol className="bullets bullets--numbered">
                  {w.explanation.example.steps.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ol>
              </div>
            ) : (
              <p className="fine">No example was given.</p>
            )}
          </Section>

          {(w.explanation.limitations.length > 0 || w.explanation.lineRefs.dropped > 0 || w.explanation.removed.functions.length > 0) && (
            <Section title="Limitations">
              <ul className="bullets">
                {w.explanation.limitations.map((l, i) => (
                  <li key={i}>{l}</li>
                ))}
                {w.explanation.lineRefs.dropped > 0 && (
                  <li>
                    {w.explanation.lineRefs.dropped} of {w.explanation.lineRefs.given} line references pointed outside the file and were removed.
                  </li>
                )}
                {w.explanation.removed.functions.length > 0 && <li>Removed functions that are not in the code: {w.explanation.removed.functions.join(', ')}.</li>}
              </ul>
            </Section>
          )}
          <p className="fine">
            {w.explanation.model} · {new Date(w.explanation.generatedAt).toLocaleString()}
          </p>
        </article>
      )}

      <Section title="Explain a selection">
        <p className="fine">Select lines in the editor, then ask about just those lines.</p>
        <div className="lab-controls">
          <label className="mini-field">
            <span className="mini-field__label">Explain</span>
            <select className="select" value={aspect} onChange={(e) => setAspect(e.target.value as Aspect)} disabled={!ready}>
              {ASPECTS.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn--secondary btn--sm" type="button" onClick={explainSelection} disabled={!ready || !code.trim() || focus.slot.state === 'loading'}>
            {focus.slot.state === 'loading' ? 'Explaining…' : 'Explain selection'}
          </button>
        </div>
        {focusError && <p className="field__error">{focusError}</p>}
        {focus.slot.state === 'loading' && <Skeleton label="Reading the selected lines…" />}
        {focus.slot.state === 'error' && <Failure error={focus.slot.error} title="The selection could not be explained" />}
        {focus.slot.state === 'done' && (
          <div className="lab-item">
            {focus.slot.data.key !== key && <p className="notice notice--warning">The code changed since this explanation.</p>}
            <div className="lab-item__head">
              <span className="lab-item__name">{focus.slot.data.focus.title}</span>
              <LineButton range={focus.slot.data.focus.lines} onShow={focus.slot.data.key === key ? onMark : undefined} />
            </div>
            {focus.slot.data.focus.paragraphs.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
            {focus.slot.data.focus.keyPoints.length > 0 && (
              <ul className="bullets">
                {focus.slot.data.focus.keyPoints.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            )}
            {focus.slot.data.focus.limitations.length > 0 && <p className="fine">Limitations: {focus.slot.data.focus.limitations.join(' ')}</p>}
          </div>
        )}
      </Section>
    </div>
  );
}
