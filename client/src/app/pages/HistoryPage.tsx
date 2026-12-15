import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../auth';
import type { ExecutionStatus, LanguageId, SessionSummary } from '../types';
import { dayRange } from './historyFilters';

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
const TITLE_MAX = 120; // the API's limit (PATCH /sessions/:id)

function titleError(title: string): string | null {
  const t = title.trim();
  if (!t) return 'Enter a title.';
  if (t.length > TITLE_MAX) return `Use ${TITLE_MAX} characters or fewer.`;
  return null;
}

/** A session's title, edited in place: Enter or Save keeps it, Escape or Cancel drops the change. */
function RenameForm({ session, onDone }: { session: SessionSummary; onDone: (title: string | null) => void }) {
  const [value, setValue] = useState(session.title);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = titleError(value);
    if (problem) return setError(problem);
    const title = value.trim();
    if (title === session.title) return onDone(null);
    setSaving(true);
    setError(null);
    try {
      const r = await api.renameSession(session.id, title);
      onDone(r.session.title);
    } catch (err) {
      setError((err as Error).message);
      setSaving(false);
    }
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && !saving) {
      e.preventDefault();
      onDone(null);
    }
  };

  return (
    <form className="history__rename" onSubmit={submit} noValidate>
      <div className="history__rename-row">
        <input
          ref={input}
          className="input"
          value={value}
          maxLength={TITLE_MAX}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={onKeyDown}
          disabled={saving}
          aria-label={`New title for ${session.title}`}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
        />
        <button className="btn btn--primary btn--sm" type="submit" disabled={saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button className="btn btn--secondary btn--sm" type="button" onClick={() => onDone(null)} disabled={saving}>
          Cancel
        </button>
      </div>
      {error && (
        <p className="small history__rename-error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

/**
 * Read-only sharing for one session. A new link is shown once (the server keeps only its hash), so
 * an existing link cannot be shown again: the owner can replace it or turn sharing off.
 */
function SharePanel({ session, link, onShared, onStopped, onClose }: {
  session: SessionSummary;
  link: string | null;
  onShared: (url: string, sharedAt: string) => void;
  onStopped: () => void;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState<'create' | 'stop' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [stopped, setStopped] = useState(false);
  const first = useRef<HTMLButtonElement>(null);
  const linkInput = useRef<HTMLInputElement>(null);
  const titleId = useId();

  useEffect(() => first.current?.focus(), []);
  useEffect(() => {
    if (link) linkInput.current?.select();
  }, [link]);

  const create = async () => {
    setBusy('create');
    setError(null);
    setStopped(false);
    try {
      const { share } = await api.shareSession(session.id);
      onShared(new URL(share.path, window.location.origin).toString(), share.sharedAt);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const stop = async () => {
    setBusy('stop');
    setError(null);
    try {
      await api.unshareSession(session.id);
      setStopped(true);
      onStopped();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const copy = async () => {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      linkInput.current?.select();
      setError('Copying was blocked by the browser. The link is selected: copy it with Ctrl+C.');
    }
  };

  return (
    <div
      className="history__share"
      role="group"
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !busy) {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <p className="history__share-title" id={titleId}>
        {link ? 'Read-only link created' : session.sharedAt ? 'Shared' : 'Share a read-only link'}
      </p>
      {link ? (
        <>
          <div className="history__share-link">
            <input ref={linkInput} className="input mono" value={link} readOnly aria-label={`Share link for ${session.title}`} onFocus={(e) => e.target.select()} />
            <button ref={first} className="btn btn--primary btn--sm" type="button" onClick={copy}>
              <span aria-live="polite">{copied ? 'Copied' : 'Copy link'}</span>
            </button>
          </div>
          <p className="small muted">
            Anyone with this link can see the code, its input and the saved results, without signing in. Copy it now: for your security it is not
            stored, so it cannot be shown again.
          </p>
        </>
      ) : session.sharedAt ? (
        <p className="small muted">
          Shared since {dateFormat.format(new Date(session.sharedAt))}. The link is not stored, so it cannot be shown again. A new link replaces it, and the
          old one stops working.
        </p>
      ) : stopped ? (
        <p className="small muted" role="status">
          Sharing is off. The old link no longer works.
        </p>
      ) : (
        <p className="small muted">
          Anyone with the link can see this session's code, input and saved results, read only and without signing in. You can turn it off at any time.
        </p>
      )}
      {error && (
        <p className="small history__rename-error" role="alert">
          {error}
        </p>
      )}
      <div className="history__share-actions">
        {!link && (
          <button ref={first} className="btn btn--primary btn--sm" type="button" onClick={create} disabled={busy !== null}>
            {busy === 'create' ? 'Creating…' : session.sharedAt ? 'Create a new link' : 'Create link'}
          </button>
        )}
        {(link || session.sharedAt) && (
          <button className="btn btn--secondary btn--sm btn--danger" type="button" onClick={stop} disabled={busy !== null}>
            {busy === 'stop' ? 'Turning off…' : 'Stop sharing'}
          </button>
        )}
        <button className="btn btn--ghost btn--sm" type="button" onClick={onClose} disabled={busy !== null}>
          Close
        </button>
      </div>
    </div>
  );
}

export default function HistoryPage() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [language, setLanguage] = useState<'' | LanguageId>('');
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'more'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  // links created on this visit, by session id: the only time a link can be shown
  const [links, setLinks] = useState<Record<string, string>>({});
  const [signingOut, setSigningOut] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // search: what is typed, and what is searched (300 ms after typing stops)
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const filterId = useId();
  const searchId = useId();
  const fromId = useId();
  const toId = useId();
  const { logoutAll } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    const t = window.setTimeout(() => setSearch(query.trim()), 300);
    return () => window.clearTimeout(t);
  }, [query]);

  // the dates are the user's local days; the API gets their exact start and end
  const range = useMemo(() => dayRange(from, to), [from, to]);
  const params = useMemo(
    () => ({ language: language || undefined, q: search || undefined, from: range.from, to: range.to }),
    [language, search, range.from, range.to],
  );
  const filtered = Boolean(language || search || from || to);
  // Each new first page starts a generation; a "Load more" from an older one is dropped.
  const generation = useRef(0);
  // The filters the list on screen was loaded for: while they differ from the current ones, the page
  // shows that it is loading instead of results for the old filters.
  const paramsKey = JSON.stringify(params);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const view = !range.error && loadedKey !== paramsKey ? 'loading' : state;

  // the first page, again whenever a filter changes; a stale response is dropped by the abort
  useEffect(() => {
    if (range.error) return;
    const controller = new AbortController();
    const mine = ++generation.current;
    const key = JSON.stringify(params);
    api
      .sessions(params, controller.signal)
      .then(({ sessions, nextCursor }) => {
        if (mine !== generation.current) return;
        setSessions(sessions);
        setCursor(nextCursor);
        setError(null);
        setState('ready');
        setLoadedKey(key);
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError') return;
        setError(err.message);
        setState('error');
        setLoadedKey(key);
      });
    return () => controller.abort();
  }, [params, range.error, attempt]);

  const loadMore = useCallback(async () => {
    if (!cursor) return;
    const mine = generation.current;
    setState('more');
    try {
      const page = await api.sessions({ ...params, cursor });
      if (mine !== generation.current) return;
      setSessions((s) => [...s, ...page.sessions.filter((n) => !s.some((o) => o.id === n.id))]);
      setCursor(page.nextCursor);
      setState('ready');
    } catch (err) {
      if (mine !== generation.current) return;
      setError((err as Error).message);
      setState('ready');
    }
  }, [cursor, params]);

  const clearFilters = () => {
    setQuery('');
    setSearch('');
    setFrom('');
    setTo('');
    setLanguage('');
  };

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

  // After a rename or share panel closes, focus goes back to the row's button that opened it (once it
  // is enabled again), so keyboard users keep their place.
  const returnFocusTo = useRef<string | null>(null);
  useEffect(() => {
    if (renaming !== null || sharing !== null || !returnFocusTo.current) return;
    document.getElementById(returnFocusTo.current)?.focus();
    returnFocusTo.current = null;
  }, [renaming, sharing]);

  const finishRename = (id: string, title: string | null) => {
    if (title !== null) setSessions((s) => s.map((x) => (x.id === id ? { ...x, title } : x)));
    returnFocusTo.current = `rename-${id}`;
    setRenaming(null);
  };

  const setSharedAt = (id: string, sharedAt: string | null) => setSessions((s) => s.map((x) => (x.id === id ? { ...x, sharedAt } : x)));
  const closeShare = (id: string) => {
    returnFocusTo.current = `share-${id}`;
    setSharing(null);
  };

  const signOutEverywhere = async () => {
    if (!window.confirm('Sign out of CodeLens on every device, including this one?')) return;
    setSigningOut(true);
    setError(null);
    try {
      await logoutAll();
      navigate('/login', { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setSigningOut(false);
    }
  };

  return (
    <main className="history" id="main">
      <div className="history__head">
        <div>
          <h1 className="page-title">History</h1>
          <p className="muted">Sessions you saved from the workspace. Only you can see them, unless you share one.</p>
        </div>
      </div>

      <form className="history__filters" role="search" aria-label="Filter sessions" onSubmit={(e) => {
          e.preventDefault();
          setSearch(query.trim());
        }}>
        <div className="history__field history__field--search">
          <label htmlFor={searchId} className="small muted">
            Search titles
          </label>
          <input id={searchId} className="input" type="search" value={query} maxLength={100} placeholder="e.g. two sum" onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="history__field">
          <label htmlFor={fromId} className="small muted">
            From
          </label>
          <input id={fromId} className="input" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)}
            aria-invalid={range.error ? true : undefined} aria-describedby={range.error ? `${fromId}-error` : undefined} />
        </div>
        <div className="history__field">
          <label htmlFor={toId} className="small muted">
            To
          </label>
          <input id={toId} className="input" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
        </div>
        <div className="history__field">
          <label htmlFor={filterId} className="small muted">
            Language
          </label>
          <select id={filterId} className="select" value={language} onChange={(e) => setLanguage(e.target.value as '' | LanguageId)}>
            <option value="">All languages</option>
            {(Object.keys(LANGUAGE_LABEL) as LanguageId[]).map((id) => (
              <option key={id} value={id}>
                {LANGUAGE_LABEL[id]}
              </option>
            ))}
          </select>
        </div>
        {filtered && (
          <button className="btn btn--ghost btn--sm history__clear" type="button" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </form>
      {range.error && (
        <p className="small history__rename-error" id={`${fromId}-error`} role="alert">
          {range.error}
        </p>
      )}

      {error && view !== 'error' && (
        <p className="notice notice--danger" role="alert">
          {error}
        </p>
      )}

      {view === 'loading' && (
        <div className="empty" role="status">
          <span className="spinner spinner--lg" aria-hidden="true" />
          <p className="empty__title">Loading your sessions…</p>
        </div>
      )}

      {view === 'error' && (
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

      {(view === 'ready' || view === 'more') && sessions.length === 0 && !range.error && (
        <div className="empty">
          {filtered ? (
            <>
              <p className="empty__title">No sessions match these filters.</p>
              <div className="empty__body">
                <p>Try other words or a wider date range.</p>
                <button className="btn btn--secondary btn--sm" type="button" onClick={clearFilters}>
                  Clear filters
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="empty__title">Nothing saved yet.</p>
              <div className="empty__body">
                <p>
                  Tick <b>Save to history</b> in the workspace before you run or analyze, and the session appears here.
                </p>
                <Link className="btn btn--primary btn--sm" to="/workspace">
                  Open the workspace
                </Link>
              </div>
            </>
          )}
        </div>
      )}

      {sessions.length > 0 && !range.error && view !== 'loading' && view !== 'error' && (
        <ul className="history__list">
          {sessions.map((s) => (
            <li key={s.id} className="history__item">
              <div className="history__main">
                {renaming === s.id ? (
                  <RenameForm session={s} onDone={(title) => finishRename(s.id, title)} />
                ) : (
                  <Link className="history__title" to={`/workspace?session=${encodeURIComponent(s.id)}`}>
                    {s.title}
                  </Link>
                )}
                <div className="history__meta">
                  <span className="chip chip--muted">{LANGUAGE_LABEL[s.language]}</span>
                  {s.sharedAt && (
                    <span className="chip chip--accent" title={`Shared read-only since ${dateFormat.format(new Date(s.sharedAt))}`}>
                      Shared
                    </span>
                  )}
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
                  id={`rename-${s.id}`}
                  className="btn btn--secondary btn--sm"
                  type="button"
                  onClick={() => setRenaming(s.id)}
                  disabled={renaming === s.id || deleting === s.id}
                  aria-label={`Rename ${s.title}`}
                >
                  Rename
                </button>
                <button
                  id={`share-${s.id}`}
                  className="btn btn--secondary btn--sm"
                  type="button"
                  onClick={() => setSharing(s.id)}
                  disabled={sharing === s.id || deleting === s.id}
                  aria-expanded={sharing === s.id}
                  aria-label={`Share ${s.title}`}
                >
                  Share
                </button>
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
              {sharing === s.id && (
                <SharePanel
                  session={s}
                  link={links[s.id] ?? null}
                  onShared={(url, sharedAt) => {
                    setLinks((l) => ({ ...l, [s.id]: url }));
                    setSharedAt(s.id, sharedAt);
                  }}
                  onStopped={() => {
                    setLinks((l) => Object.fromEntries(Object.entries(l).filter(([id]) => id !== s.id)));
                    setSharedAt(s.id, null);
                  }}
                  onClose={() => closeShare(s.id)}
                />
              )}
            </li>
          ))}
        </ul>
      )}

      {cursor && sessions.length > 0 && !range.error && (view === 'ready' || view === 'more') && (
        <div className="history__more">
          <button className="btn btn--secondary btn--sm" type="button" onClick={loadMore} disabled={view === 'more'}>
            {view === 'more' ? 'Loading…' : 'Load more'}
          </button>
        </div>
      )}

      {/* a div, not a section: the landing kit styles every main > section as a full-screen panel */}
      <div className="history__account" role="group" aria-labelledby="account-heading">
        <div>
          <h2 className="history__account-title" id="account-heading">
            Signed in somewhere else?
          </h2>
          <p className="small muted">Ends your session on every device and browser, this one included.</p>
        </div>
        <button className="btn btn--secondary btn--sm btn--danger" type="button" onClick={signOutEverywhere} disabled={signingOut}>
          {signingOut ? 'Signing out…' : 'Sign out of all devices'}
        </button>
      </div>
    </main>
  );
}
