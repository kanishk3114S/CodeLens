import { useCallback, useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import type { ExecutionStatus, LanguageId, SessionSummary } from '../types';

const LANGUAGE_LABEL: Record<LanguageId, string> = { cpp: 'C++', python: 'Python', java: 'Java', javascript: 'JavaScript' };
const STATUS_LABEL: Record<ExecutionStatus, string> = {
  success: 'Ran successfully',
  compilation_error: 'Compilation error',
  runtime_error: 'Runtime error',
  time_limit_exceeded: 'Time limit',
  memory_limit_exceeded: 'Memory limit',
  internal_error: 'Service error',
};
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export default function HistoryPage() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [language, setLanguage] = useState<'' | LanguageId>('');
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'more'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const filterId = useId();

  // the first page, again whenever the filter changes; a stale response is dropped by the abort
  useEffect(() => {
    const controller = new AbortController();
    api
      .sessions({ language: language || undefined }, controller.signal)
      .then(({ sessions, nextCursor }) => {
        setSessions(sessions);
        setCursor(nextCursor);
        setError(null);
        setState('ready');
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError') return;
        setError(err.message);
        setState('error');
      });
    return () => controller.abort();
  }, [language, attempt]);

  const loadMore = useCallback(async () => {
    if (!cursor) return;
    setState('more');
    try {
      const page = await api.sessions({ cursor, language: language || undefined });
      setSessions((s) => [...s, ...page.sessions.filter((n) => !s.some((o) => o.id === n.id))]);
      setCursor(page.nextCursor);
      setState('ready');
    } catch (err) {
      setError((err as Error).message);
      setState('ready');
    }
  }, [cursor, language]);

  const remove = async (session: SessionSummary) => {
    if (!window.confirm(`Delete “${session.title}”? This cannot be undone.`)) return;
    setDeleting(session.id);
    setError(null);
    try {
      await api.deleteSession(session.id);
      setSessions((s) => s.filter((x) => x.id !== session.id));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setDeleting(null);
    }
  };

  return (
    <main className="history" id="main">
      <div className="history__head">
        <div>
          <h1 className="page-title">History</h1>
          <p className="muted">Sessions you saved from the workspace. Only you can see them.</p>
        </div>
        <div className="history__filter">
          <label htmlFor={filterId} className="small muted">
            Language
          </label>
          <select id={filterId} className="select" value={language} onChange={(e) => {
              setState('loading');
              setLanguage(e.target.value as '' | LanguageId);
            }}>
            <option value="">All languages</option>
            {(Object.keys(LANGUAGE_LABEL) as LanguageId[]).map((id) => (
              <option key={id} value={id}>
                {LANGUAGE_LABEL[id]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && state !== 'error' && (
        <p className="notice notice--danger" role="alert">
          {error}
        </p>
      )}

      {state === 'loading' && (
        <div className="empty" role="status">
          <span className="spinner spinner--lg" aria-hidden="true" />
          <p className="empty__title">Loading your sessions…</p>
        </div>
      )}

      {state === 'error' && (
        <div className="notice notice--danger" role="alert">
          <p className="notice__title">Could not load your history.</p>
          <p>{error}</p>
          <button className="btn btn--secondary btn--sm" type="button" onClick={() => {
              setState('loading');
              setAttempt((n) => n + 1);
            }}>
            Try again
          </button>
        </div>
      )}

      {(state === 'ready' || state === 'more') && sessions.length === 0 && (
        <div className="empty">
          <p className="empty__title">{language ? `No saved ${LANGUAGE_LABEL[language]} sessions.` : 'Nothing saved yet.'}</p>
          <div className="empty__body">
            <p>
              Tick <b>Save to history</b> in the workspace before you run or analyze, and the session appears here.
            </p>
            <Link className="btn btn--primary btn--sm" to="/workspace">
              Open the workspace
            </Link>
          </div>
        </div>
      )}

      {sessions.length > 0 && state !== 'loading' && state !== 'error' && (
        <ul className="history__list">
          {sessions.map((s) => (
            <li key={s.id} className="history__item">
              <div className="history__main">
                <Link className="history__title" to={`/workspace?session=${encodeURIComponent(s.id)}`}>
                  {s.title}
                </Link>
                <div className="history__meta">
                  <span className="chip chip--muted">{LANGUAGE_LABEL[s.language]}</span>
                  <time dateTime={s.createdAt}>{dateFormat.format(new Date(s.createdAt))}</time>
                </div>
              </div>
              <dl className="history__facts">
                <div>
                  <dt>Run</dt>
                  <dd>{s.executionStatus ? STATUS_LABEL[s.executionStatus] : 'Not run'}</dd>
                </div>
                <div>
                  <dt>Time</dt>
                  <dd className="mono">{s.timeComplexity ?? 'Not analyzed'}</dd>
                </div>
                <div>
                  <dt>AI review</dt>
                  <dd>{s.hasAiReview ? 'Yes' : 'No'}</dd>
                </div>
                <div>
                  <dt>Score</dt>
                  <dd className="mono" title={s.score?.status === 'provisional' ? 'Provisional: some evidence, such as a real run, was missing' : undefined}>
                    {s.score?.overall != null ? `${s.score.overall.toFixed(1)}/10${s.score.status === 'provisional' ? '*' : ''}` : '—'}
                  </dd>
                </div>
                {s.analysisStatus && s.analysisStatus !== 'completed' && (
                  <div>
                    <dt>Analysis</dt>
                    <dd>{s.analysisStatus === 'partial' ? 'Partial' : 'Failed'}</dd>
                  </div>
                )}
              </dl>
              <div className="history__actions">
                <Link className="btn btn--secondary btn--sm" to={`/workspace?session=${encodeURIComponent(s.id)}`}>
                  Open
                </Link>
                <button
                  className="btn btn--secondary btn--sm btn--danger"
                  type="button"
                  onClick={() => remove(s)}
                  disabled={deleting === s.id}
                  aria-label={`Delete ${s.title}`}
                >
                  {deleting === s.id ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {cursor && sessions.length > 0 && (state === 'ready' || state === 'more') && (
        <div className="history__more">
          <button className="btn btn--secondary btn--sm" type="button" onClick={loadMore} disabled={state === 'more'}>
            {state === 'more' ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}
    </main>
  );
}
