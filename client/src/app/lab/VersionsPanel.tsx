/**
 * Version Intelligence. Saving a version is always the user's own action. Two versions compare by
 * their real diff, the analyzer's estimates, the saved findings, execution and benchmark results and
 * the score; a regression is reported only where the two measurements can be compared, and with how
 * sure it is. The AI summary is optional and only describes lines that are in the diff.
 */
import { useCallback, useEffect, useId, useState } from 'react';
import { api } from '../api';
import { Chip, Empty, Failure, Skeleton } from '../report/Report';
import type { LabStatus, LanguageId, VersionChange, VersionCompareResponse, VersionDetail, VersionSummary } from '../types';
import { Section } from './common';
import { fmtDate, fmtMs, LANGUAGE_LABEL, toSlotError, useRequest } from './util';

interface Props {
  active: boolean;
  language: LanguageId;
  code: string;
  aiStatus: LabStatus | undefined;
  /** Whether the last finished analysis belongs to the code and input in the editor. */
  canLinkAnalysis: boolean;
  onSave: (label: string, note: string, linkAnalysis: boolean) => Promise<string | null>;
  onOpen: (version: VersionDetail) => void;
  /** Bumped by the workspace when a version is saved elsewhere (the playground), to refresh the list. */
  refreshToken: number;
}

const CHANGE_LABEL: Record<VersionChange['kind'], string> = {
  time_complexity: 'Time complexity',
  space_complexity: 'Space complexity',
  compilation: 'Compilation',
  execution_status: 'Execution',
  execution_time: 'Run time',
  benchmark_time: 'Benchmark',
  new_finding: 'New finding',
  finding_returned: 'Finding returned',
  finding_resolved: 'Finding resolved',
  score: 'Score',
};

export default function VersionsPanel({ active, language, code, aiStatus, canLinkAnalysis, onSave, onOpen, refreshToken }: Props) {
  const [label, setLabel] = useState('');
  const [note, setNote] = useState('');
  const [link, setLink] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'current' | 'all'>('current');
  const [items, setItems] = useState<VersionSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [listState, setListState] = useState<'idle' | 'loading' | 'error' | 'done'>('idle');
  const [listError, setListError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [renaming, setRenaming] = useState<{ id: string; label: string } | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const cmp = useRequest<VersionCompareResponse>();
  const labelId = useId();
  const noteId = useId();

  const load = useCallback(
    // the first page is loaded by the effect below; this reloads it after a save, or adds the next page
    async (after: string | null, signal?: AbortSignal) => {
      try {
        const r = await api.versions({ cursor: after, language: filter === 'current' ? language : undefined }, signal);
        setItems((prev) => (after ? [...prev, ...r.versions] : r.versions));
        setCursor(r.nextCursor);
        setListState('done');
      } catch (err) {
        if ((err as Error).name === 'AbortError') return;
        setListError(toSlotError(err).message);
        setListState('error');
      }
    },
    [filter, language],
  );

  useEffect(() => {
    if (!active) return;
    const c = new AbortController();
    api
      .versions({ language: filter === 'current' ? language : undefined }, c.signal)
      .then((r) => {
        setItems(r.versions);
        setCursor(r.nextCursor);
        setListState('done');
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError') return;
        setListError(toSlotError(err).message);
        setListState('error');
      });
    return () => c.abort();
  }, [active, filter, language, refreshToken]);

  const save = async () => {
    if (!label.trim()) return setSaveError('Give the version a name.');
    if (!code.trim()) return setSaveError('There is no code to save.');
    setSaving(true);
    setSaveError(null);
    try {
      const id = await onSave(label.trim(), note.trim(), link && canLinkAnalysis);
      if (id) {
        setLabel('');
        setNote('');
        void load(null);
      }
    } catch (err) {
      setSaveError(toSlotError(err).message);
    } finally {
      setSaving(false);
    }
  };

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.length >= 2 ? [prev[1], id] : [...prev, id]));

  const open = async (v: VersionSummary) => {
    setRowError(null);
    setOpening(v.id);
    try {
      const { version } = await api.version(v.id);
      onOpen(version);
    } catch (err) {
      setRowError(toSlotError(err).message);
    } finally {
      setOpening(null);
    }
  };

  const rename = async () => {
    if (!renaming) return;
    if (!renaming.label.trim()) return setRowError('A version needs a name.');
    try {
      const { version } = await api.updateVersion(renaming.id, { label: renaming.label.trim() });
      setItems((prev) => prev.map((x) => (x.id === version.id ? { ...x, label: version.label } : x)));
      setRenaming(null);
      setRowError(null);
    } catch (err) {
      setRowError(toSlotError(err).message);
    }
  };

  const remove = async (v: VersionSummary) => {
    if (!window.confirm(`Delete “${v.label}” and its benchmarks? This cannot be undone. Your history is not affected.`)) return;
    try {
      await api.deleteVersion(v.id);
      setItems((prev) => prev.filter((x) => x.id !== v.id));
      setSelected((prev) => prev.filter((x) => x !== v.id));
      // a comparison that shows the deleted version no longer describes anything saved
      if (cmp.slot.state === 'done' && (cmp.slot.data.comparison.base.id === v.id || cmp.slot.data.comparison.target.id === v.id)) cmp.reset();
      setRowError(null);
    } catch (err) {
      setRowError(toSlotError(err).message);
    }
  };

  const compare = (summarize: boolean) => {
    if (selected.length !== 2) return;
    // the older one is the base, so "regression" means "got worse over time"
    const [a, b] = selected.map((id) => items.find((x) => x.id === id)!);
    const [base, target] = new Date(a.createdAt) <= new Date(b.createdAt) ? [a, b] : [b, a];
    void cmp.run((signal) => api.compareVersions({ baseId: base.id, targetId: target.id, summarize }, signal));
  };

  return (
    <div className="lab">
      <div className="lab__intro">
        <p className="lab__lead">Save snapshots of your code, then compare any two to see what changed and whether anything got worse.</p>
        <p className="fine">A version stores the code and, if you link it, the results of its last analysis. Nothing is saved unless you press Save.</p>
      </div>

      <Section title="Save the current code">
        <div className="lab-controls lab-controls--wrap">
          <label className="mini-field mini-field--grow" htmlFor={labelId}>
            <span className="mini-field__label">Name</span>
            <input id={labelId} className="input input--sm" maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="For example: hash map instead of nested loop" />
          </label>
          <label className="mini-field mini-field--grow" htmlFor={noteId}>
            <span className="mini-field__label">Note (optional)</span>
            <input id={noteId} className="input input--sm" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
        </div>
        <label className="check check--inline">
          <input type="checkbox" checked={link && canLinkAnalysis} disabled={!canLinkAnalysis} onChange={(e) => setLink(e.target.checked)} />
          Include the last analysis results
        </label>
        {!canLinkAnalysis && <p className="fine">No finished analysis matches the current code and input, so only the code is saved. Analyze first to include results.</p>}
        <div className="lab-controls">
          <button className="btn btn--primary btn--sm" type="button" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save version'}
          </button>
        </div>
        {saveError && (
          <p className="field__error" role="alert">
            {saveError}
          </p>
        )}
      </Section>

      <Section
        title="Saved versions"
        aside={
          <div className="seg" role="group" aria-label="Which versions">
            <button type="button" className="seg__btn" aria-pressed={filter === 'current'} onClick={() => setFilter('current')}>
              {LANGUAGE_LABEL[language]}
            </button>
            <button type="button" className="seg__btn" aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              All
            </button>
          </div>
        }
      >
        {rowError && (
          <p className="field__error" role="alert">
            {rowError}
          </p>
        )}
        {(listState === 'loading' || listState === 'idle') && items.length === 0 && <Skeleton label="Loading versions…" />}
        {listState === 'error' && <Failure error={{ code: 'list', message: listError ?? 'Could not load versions.' }} title="Versions could not be loaded" />}
        {listState === 'done' && items.length === 0 && (
          <Empty title="No saved versions yet">
            <p>Save the code above. Two saved versions can then be compared.</p>
          </Empty>
        )}
        {items.length > 0 && (
          <ul className="versions">
            {items.map((v) => (
              <li key={v.id} className={`version${selected.includes(v.id) ? ' version--on' : ''}`}>
                <label className="version__pick">
                  <input type="checkbox" checked={selected.includes(v.id)} onChange={() => toggle(v.id)} aria-label={`Select ${v.label} for comparison`} />
                </label>
                <div className="version__main">
                  {renaming?.id === v.id ? (
                    <form
                      className="version__rename"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void rename();
                      }}
                    >
                      <input className="input input--sm" aria-label="New name" maxLength={80} value={renaming.label} onChange={(e) => setRenaming({ id: v.id, label: e.target.value })} autoFocus />
                      <button className="btn btn--secondary btn--sm" type="submit">
                        Save
                      </button>
                      <button className="btn btn--ghost btn--sm" type="button" onClick={() => setRenaming(null)}>
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <p className="version__label">{v.label}</p>
                  )}
                  <p className="version__meta">
                    {fmtDate(v.createdAt)} · {LANGUAGE_LABEL[v.language]}
                    {v.origin === 'playground' && ' · from the playground'}
                    {v.timeComplexity && ` · ${v.timeComplexity}`}
                    {v.score !== null && ` · score ${v.score.toFixed(1)}`}
                    {v.executionStatus && ` · ${v.executionStatus.replace(/_/g, ' ')}`}
                    {!v.analysisId && !v.timeComplexity && ' · code only'}
                  </p>
                  {v.note && <p className="fine">{v.note}</p>}
                </div>
                <div className="version__actions">
                  <button className="btn btn--ghost btn--sm" type="button" onClick={() => open(v)} disabled={opening !== null}>
                    {opening === v.id ? 'Opening…' : 'Open'}
                  </button>
                  <button className="btn btn--ghost btn--sm" type="button" onClick={() => setRenaming({ id: v.id, label: v.label })}>
                    Rename
                  </button>
                  <button className="btn btn--ghost btn--sm btn--danger" type="button" onClick={() => remove(v)}>
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {cursor && (
          <div className="history__more">
            <button className="btn btn--secondary btn--sm" type="button" onClick={() => {
                setListState('loading');
                void load(cursor);
              }}
              disabled={listState === 'loading'}>
              {listState === 'loading' ? 'Loading…' : 'Load more'}
            </button>
          </div>
        )}
      </Section>

      <Section title="Compare" aside={<span className="fine">{selected.length} of 2 selected</span>}>
        <div className="lab-controls">
          <button className="btn btn--primary btn--sm" type="button" onClick={() => compare(false)} disabled={selected.length !== 2 || cmp.slot.state === 'loading'}>
            Compare
          </button>
          <button
            className="btn btn--secondary btn--sm"
            type="button"
            onClick={() => compare(true)}
            disabled={selected.length !== 2 || cmp.slot.state === 'loading' || aiStatus !== 'ready'}
            title={aiStatus === 'ready' ? 'Also ask the AI to summarise the diff' : 'AI is not configured on this server'}
          >
            Compare with AI summary
          </button>
        </div>
        {selected.length !== 2 && <p className="fine">Select two versions. The older one is the base.</p>}
        {cmp.slot.state === 'loading' && <Skeleton label="Comparing the versions…" />}
        {cmp.slot.state === 'error' && <Failure error={cmp.slot.error} title="The versions could not be compared" />}
        {cmp.slot.state === 'done' && <ComparisonView data={cmp.slot.data} />}
      </Section>
    </div>
  );
}

function ChangeList({ title, items, tone }: { title: string; items: VersionChange[]; tone: 'danger' | 'success' }) {
  return (
    <div className="block">
      <h4 className="block__title">
        {title} ({items.length})
      </h4>
      {items.length === 0 ? (
        <p className="fine">None detected.</p>
      ) : (
        <ul className="lab-list">
          {items.map((c, i) => (
            <li key={i} className="change">
              <Chip tone={tone}>{CHANGE_LABEL[c.kind]}</Chip>
              <Chip tone={c.certainty === 'definite' ? 'muted' : 'warning'}>{c.certainty === 'definite' ? 'Definite' : 'Possible'}</Chip>
              <span>{c.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ComparisonView({ data }: { data: VersionCompareResponse }) {
  const c = data.comparison;
  const s = data.summary;
  return (
    <div className="lab-result" aria-label="Version comparison">
      <p className="compare-head">
        <strong>{c.base.label}</strong> <span aria-hidden="true">→</span> <strong>{c.target.label}</strong>
        <span className="fine">
          {' '}
          {fmtDate(c.base.createdAt)} → {fmtDate(c.target.createdAt)}
        </span>
      </p>
      {!c.chronological && <p className="fine">The base is newer than the target.</p>}

      <ChangeList title="Regressions" items={c.regressions} tone="danger" />
      <ChangeList title="Improvements" items={c.improvements} tone="success" />

      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Measure</th>
              <th scope="col">{c.base.label}</th>
              <th scope="col">{c.target.label}</th>
              <th scope="col">Comparison</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Time complexity</th>
              <td className="mono">{c.complexity.base.time ?? 'Unavailable'}</td>
              <td className="mono">{c.complexity.target.time ?? 'Unavailable'}</td>
              <td className="fine">{c.complexity.time.reason}</td>
            </tr>
            <tr>
              <th scope="row">Space complexity</th>
              <td className="mono">{c.complexity.base.space ?? 'Unavailable'}</td>
              <td className="mono">{c.complexity.target.space ?? 'Unavailable'}</td>
              <td className="fine">{c.complexity.space.reason}</td>
            </tr>
            <tr>
              <th scope="row">Execution</th>
              <td className="mono">{c.execution.base ? `${c.execution.base.status.replace(/_/g, ' ')}, ${fmtMs(c.execution.base.timeMs)}` : 'Unavailable'}</td>
              <td className="mono">{c.execution.target ? `${c.execution.target.status.replace(/_/g, ' ')}, ${fmtMs(c.execution.target.timeMs)}` : 'Unavailable'}</td>
              <td className="fine">{c.execution.comparable ? c.execution.time.detail : c.execution.reason}</td>
            </tr>
            <tr>
              <th scope="row">Score</th>
              <td className="mono">{c.score.base?.toFixed(1) ?? 'Unavailable'}</td>
              <td className="mono">{c.score.target?.toFixed(1) ?? 'Unavailable'}</td>
              <td className="fine">{c.score.comparable && c.score.delta !== null ? `${c.score.delta > 0 ? '+' : ''}${c.score.delta.toFixed(1)}` : c.score.reason}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="block">
        <h4 className="block__title">Findings</h4>
        {!c.findings.available ? (
          <p className="fine">{c.findings.note ?? 'Findings can be compared only when both versions have an AI review.'}</p>
        ) : (
          <ul className="bullets">
            <li>Introduced: {c.findings.introduced.length ? c.findings.introduced.map((f) => f.title).join('; ') : 'none'}</li>
            <li>Resolved: {c.findings.resolved.length ? c.findings.resolved.map((f) => f.title).join('; ') : 'none'}</li>
            {c.findings.returned.length > 0 && <li>Returned from an earlier version: {c.findings.returned.map((f) => f.title).join('; ')}</li>}
            <li>Still present: {c.findings.persisting.length}</li>
          </ul>
        )}
      </div>

      <div className="block">
        <h4 className="block__title">Benchmark</h4>
        {!c.benchmark.comparable ? (
          <p className="fine">{c.benchmark.reason}</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Size</th>
                  <th scope="col">Base median</th>
                  <th scope="col">Target median</th>
                  <th scope="col">Change</th>
                </tr>
              </thead>
              <tbody>
                {c.benchmark.points.map((p) => (
                  <tr key={p.size}>
                    <th scope="row" className="mono">
                      {p.size.toLocaleString('en-US')}
                    </th>
                    <td className="mono">{fmtMs(p.base)}</td>
                    <td className="mono">{fmtMs(p.target)}</td>
                    <td>{p.change.replace('_', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="block">
        <h4 className="block__title">
          Diff{' '}
          <span className="fine">
            {c.diff.tooLarge ? 'too large to show' : `+${c.diff.added} −${c.diff.removed}`}
          </span>
        </h4>
        {c.diff.hunks.length === 0 && !c.diff.tooLarge && <p className="fine">The code is identical.</p>}
        {c.diff.hunks.length > 0 && (
          <div className="udiff" role="region" aria-label="Line changes" tabIndex={0}>
            {c.diff.hunks.map((h, i) => (
              <div key={i} className="udiff__hunk">
                <div className="udiff__head">
                  @@ −{h.oldStart},{h.oldLines} +{h.newStart},{h.newLines} @@
                </div>
                {h.lines.map((l, j) => (
                  <div key={j} className={`udiff__line udiff__line--${l.type}`}>
                    <span className="udiff__num">{l.oldLine ?? ''}</span>
                    <span className="udiff__num">{l.newLine ?? ''}</span>
                    <span className="udiff__mark" aria-hidden="true">
                      {l.type === 'add' ? '+' : l.type === 'del' ? '−' : ' '}
                    </span>
                    <span className="sr-only">{l.type === 'add' ? 'added' : l.type === 'del' ? 'removed' : ''}</span>
                    <span className="udiff__text">{l.text}</span>
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>

      {s.status !== 'not_requested' && (
        <div className="block">
          <h4 className="block__title">AI summary of the diff</h4>
          {s.status === 'failed' && <p className="notice notice--warning">{s.error?.message ?? 'The summary could not be produced.'} The comparison above does not depend on it.</p>}
          {s.status === 'completed' && s.data && (
            <>
              <p>{s.data.overall}</p>
              <ul className="lab-list">
                {s.data.changes.map((ch, i) => (
                  <li key={i} className="change">
                    <Chip tone="muted">{ch.kind.replace(/_/g, ' ')}</Chip>
                    <span>{ch.description}</span>
                    <code className="fine">
                      {ch.side === 'added' ? '+' : '−'} {ch.evidence}
                    </code>
                  </li>
                ))}
              </ul>
              {s.data.droppedUnverified > 0 && <p className="fine">{s.data.droppedUnverified} described change(s) quoted lines that are not in the diff and were removed.</p>}
              {s.data.limitations.length > 0 && <p className="fine">Limitations: {s.data.limitations.join(' ')}</p>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
