import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import Report, { Excerpt, type TabId } from '../report/Report';
import { savedToReport } from '../report/model';
import type { LanguageId, SharedSnapshot } from '../types';

const LANGUAGE_LABEL: Record<LanguageId, string> = { cpp: 'C++', python: 'Python', java: 'Java', javascript: 'JavaScript' };
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' });

/**
 * A saved session someone chose to share: read only, for anyone with the link, signed in or not.
 * It shows exactly what the owner saved (code, input and the stored results) and nothing about the owner.
 */
export default function SharePage() {
  const { token = '' } = useParams();
  const { status } = useAuth();
  const navigate = useNavigate();
  const [snapshot, setSnapshot] = useState<SharedSnapshot | null>(null);
  const [error, setError] = useState<{ missing: boolean; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState<TabId>('complexity');

  useEffect(() => {
    const controller = new AbortController();
    api
      .shared(token, controller.signal)
      .then(({ snapshot }) => {
        setError(null);
        setSnapshot(snapshot);
        setTab(snapshot.score?.overall != null ? 'score' : snapshot.execution ? 'execution' : snapshot.staticAnalysis ? 'complexity' : 'quality');
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError') return;
        setError({ missing: err instanceof ApiError && err.status === 404, message: err.message });
      });
    return () => controller.abort();
  }, [token, attempt]);

  // the page title names the session, and the link is never indexed (the API also says noindex)
  useEffect(() => {
    if (!snapshot) return;
    const before = document.title;
    document.title = `${snapshot.title} · Shared on CodeLens`;
    return () => {
      document.title = before;
    };
  }, [snapshot]);

  const openInWorkspace = () => {
    if (!snapshot) return;
    navigate('/workspace', {
      state: { sharedCode: { title: snapshot.title, language: snapshot.language, code: snapshot.sourceCode, stdin: snapshot.stdin } },
    });
  };

  if (error) {
    return (
      <main className="share" id="main">
        <div className={error.missing ? 'empty' : 'notice notice--danger'} role="alert">
          <p className={error.missing ? 'empty__title' : 'notice__title'}>{error.missing ? 'This shared link does not work' : 'Could not open this shared link'}</p>
          <p>{error.missing ? 'It may have been mistyped, replaced by a newer link, or turned off by the person who shared it.' : error.message}</p>
          {!error.missing && (
            <button className="btn btn--secondary btn--sm" type="button" onClick={() => {
                setError(null);
                setAttempt((n) => n + 1);
              }}>
              Try again
            </button>
          )}
        </div>
      </main>
    );
  }

  if (!snapshot) {
    return (
      <main className="share" id="main">
        <div className="empty" role="status">
          <span className="spinner spinner--lg" aria-hidden="true" />
          <p className="empty__title">Opening the shared session…</p>
        </div>
      </main>
    );
  }

  return (
    <main className="share" id="main">
      <div className="share__banner" role="note">
        <div>
          <p className="share__banner-title">Shared read-only snapshot</p>
          <p className="small muted">
            Someone shared this saved session with you. You can read it, but not change it. Results are what was saved; nothing here was run again.
          </p>
        </div>
        {status === 'signed-in' ? (
          <button className="btn btn--primary btn--sm" type="button" onClick={openInWorkspace}>
            Open in workspace
          </button>
        ) : (
          <Link className="btn btn--primary btn--sm" to={`/login?next=${encodeURIComponent(`/share/${token}`)}`}>
            Sign in to open it in your workspace
          </Link>
        )}
      </div>

      <header className="share__head">
        <h1 className="page-title">{snapshot.title}</h1>
        <div className="history__meta">
          <span className="chip chip--muted">{LANGUAGE_LABEL[snapshot.language]}</span>
          <span>
            Saved <time dateTime={snapshot.createdAt}>{dateFormat.format(new Date(snapshot.createdAt))}</time>
          </span>
          <span>
            Shared <time dateTime={snapshot.sharedAt}>{dateFormat.format(new Date(snapshot.sharedAt))}</time>
          </span>
        </div>
      </header>

      <div className="share__grid">
        <div className="share__source">
          <Excerpt code={snapshot.sourceCode} language={snapshot.language} caption="Source code" />
          {snapshot.stdin && (
            <figure className="excerpt">
              <figcaption className="excerpt__bar">
                <span>Input (stdin)</span>
              </figcaption>
              <pre className="excerpt__code">{snapshot.stdin}</pre>
            </figure>
          )}
        </div>
        <div className="share__report">
          <Report data={savedToReport(snapshot)} capabilities={null} language={snapshot.language} tab={tab} onTabChange={setTab} readOnly title={snapshot.title} />
        </div>
      </div>
    </main>
  );
}
