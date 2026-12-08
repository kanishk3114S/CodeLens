import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import CodeEditor from '../components/CodeEditor';
import Report, { type ReportData, type Slot, type TabId } from '../report/Report';
import type { Capabilities, ExecutionResult, LanguageId, Submission } from '../types';
import { STARTERS } from './starters';

const CODE_LIMIT = 64 * 1024;
const STDIN_LIMIT = 16 * 1024;
const bytes = (s: string) => new TextEncoder().encode(s).length;
const IDLE: ReportData = { execution: { state: 'idle' }, complexity: { state: 'idle' }, ai: { state: 'idle' } };

type Drafts = Record<LanguageId, string>;

export default function WorkspacePage() {
  const [params, setParams] = useSearchParams();
  const openId = params.get('session');

  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [capError, setCapError] = useState<string | null>(null);
  const [capAttempt, setCapAttempt] = useState(0);

  const [language, setLanguage] = useState<LanguageId>('cpp');
  const [drafts, setDrafts] = useState<Drafts>({ ...STARTERS });
  const [stdin, setStdin] = useState('');
  const [save, setSave] = useState(false);
  const [report, setReport] = useState<ReportData>(IDLE);
  const [tab, setTab] = useState<TabId>('execution');
  const [notice, setNotice] = useState<string | null>(null);
  // the saved session last opened (or that failed to open); while it differs from ?session=, one is loading
  const [settledId, setSettledId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  // The code's version: every edit bumps it. A saved session belongs to one version of the code,
  // and a result that arrives for an older version is marked as out of date.
  const [version, setVersion] = useState(0);
  const [reportVersion, setReportVersion] = useState(0);
  const versionRef = useRef(0);
  const sessionRef = useRef<{ version: number; id: string | null; pending: Promise<string | null> | null }>({
    version: 0,
    id: null,
    pending: null,
  });

  const code = drafts[language];
  const loadingSession = openId !== null && settledId !== openId;
  const stdinId = useId();
  const saveId = useId();
  const languageId = useId();

  /* ---------------------------------------------------------------- capabilities */
  useEffect(() => {
    const controller = new AbortController();
    api
      .capabilities(controller.signal)
      .then((caps) => {
        setCapabilities(caps);
        setCapError(null);
      })
      .catch((err: Error) => {
        if (err.name !== 'AbortError') setCapError(err.message);
      });
    return () => controller.abort();
  }, [capAttempt]);

  const languageInfo = capabilities?.languages.find((l) => l.id === language);
  const canRun = Boolean(capabilities?.execution.status === 'ready' && languageInfo?.executable);
  const runBlockedReason = !capabilities
    ? null
    : capabilities.execution.status === 'unconfigured'
      ? 'Execution is not configured on this server.'
      : capabilities.execution.status === 'unavailable'
        ? 'The execution service is unreachable right now.'
        : languageInfo && !languageInfo.executable
          ? `${languageInfo.label} is not enabled on the execution service.`
          : null;

  /* ---------------------------------------------------------------- edits */
  const bump = useCallback(() => {
    versionRef.current += 1;
    setVersion(versionRef.current);
    sessionRef.current = { version: versionRef.current, id: null, pending: null };
    setSavedId(null);
  }, []);

  const onCode = useCallback(
    (next: string) => {
      setDrafts((d) => (d[language] === next ? d : { ...d, [language]: next }));
      bump();
    },
    [language, bump],
  );

  /* ---------------------------------------------------------------- open a saved session */
  useEffect(() => {
    if (!openId) return;
    const controller = new AbortController();
    api
      .session(openId, controller.signal)
      .then(({ session }) => {
        versionRef.current += 1;
        const v = versionRef.current;
        setVersion(v);
        setReportVersion(v);
        sessionRef.current = { version: v, id: session.id, pending: null };
        setSavedId(session.id);
        setLanguage(session.language);
        setDrafts((d) => ({ ...d, [session.language]: session.sourceCode }));
        setStdin(session.stdin);
        setSave(true);
        setReport({
          execution: session.execution ? { state: 'done', data: session.execution } : { state: 'idle' },
          complexity: session.staticAnalysis ? { state: 'done', data: session.staticAnalysis } : { state: 'idle' },
          ai: session.aiReview ? { state: 'done', data: session.aiReview } : { state: 'idle' },
        });
        setTab(session.execution ? 'execution' : session.staticAnalysis ? 'complexity' : 'ai');
        setNotice(`Opened “${session.title}”. New runs and analyses update this saved session until you edit the code.`);
      })
      .catch((err: Error) => {
        if (err.name === 'AbortError') return;
        setNotice(err instanceof ApiError && err.status === 404 ? 'That saved session was not found.' : err.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setSettledId(openId);
      });
    return () => controller.abort();
  }, [openId]);

  /* ---------------------------------------------------------------- requests */
  const validate = (): string | null => {
    if (!code.trim()) return 'Write or paste some code first.';
    if (bytes(code) > CODE_LIMIT) return 'The code is larger than 64 KB. Trim it and try again.';
    if (bytes(stdin) > STDIN_LIMIT) return 'The input is larger than 16 KB. Trim it and try again.';
    return null;
  };

  /**
   * Sends one request. With "Save to history" on, the first request of this code version creates the
   * session and the rest wait for it and add to the same one, so a run and an analysis never make two.
   */
  async function send<T extends { sessionId: string | null }>(call: (input: Submission) => Promise<T>): Promise<T> {
    const v = versionRef.current;
    const base: Submission = { language, code, stdin, save };
    if (!save) return call(base);
    const s = sessionRef.current;
    if (s.version === v && s.pending) await s.pending.catch(() => null);
    const known = sessionRef.current.version === v ? sessionRef.current.id : null;
    if (known) return call({ ...base, sessionId: known });
    const request = call(base);
    const pending = request.then((r) => r.sessionId);
    sessionRef.current = { version: v, id: null, pending };
    try {
      const result = await request;
      if (sessionRef.current.version === v) {
        sessionRef.current = { version: v, id: result.sessionId, pending: null };
        setSavedId(result.sessionId);
      }
      return result;
    } catch (err) {
      if (sessionRef.current.version === v) sessionRef.current = { version: v, id: null, pending: null };
      throw err;
    }
  }

  const run = async () => {
    const problem = validate();
    if (problem) return setNotice(problem);
    if (!canRun || report.execution.state === 'loading') return;
    setNotice(null);
    setTab('execution');
    setReportVersion(versionRef.current);
    setReport((r) => ({ ...r, execution: { state: 'loading' } }));
    let next: Slot<ExecutionResult>;
    try {
      const { execution } = await send(api.execute);
      next = { state: 'done', data: execution };
    } catch (err) {
      next = { state: 'error', error: err as Error };
    }
    setReport((r) => ({ ...r, execution: next }));
  };

  const analyzing = report.complexity.state === 'loading' || report.ai.state === 'loading';
  const analyze = async () => {
    const problem = validate();
    if (problem) return setNotice(problem);
    if (analyzing) return;
    setNotice(null);
    setTab('complexity');
    setReportVersion(versionRef.current);
    const aiReady = capabilities?.ai.status === 'ready';
    setReport((r) => ({ ...r, complexity: { state: 'loading' }, ai: aiReady ? { state: 'loading' } : { state: 'idle' } }));

    // the analyzer answers in milliseconds; the review starts at once alongside it (send() makes it
    // wait for the session the analyzer's request creates when saving)
    const complexity = send(api.complexity).then(
      ({ complexity }) => setReport((r) => ({ ...r, complexity: { state: 'done', data: complexity } })),
      (err: Error) => setReport((r) => ({ ...r, complexity: { state: 'error', error: err } })),
    );
    const ai = aiReady
      ? send(api.aiReview).then(
          ({ aiReview }) => setReport((r) => ({ ...r, ai: { state: 'done', data: aiReview } })),
          (err: Error) => setReport((r) => ({ ...r, ai: { state: 'error', error: err } })),
        )
      : Promise.resolve();
    await Promise.all([complexity, ai]);
  };

  const clear = () => {
    const changed = code !== STARTERS[language] || stdin || report !== IDLE;
    if (changed && !window.confirm('Clear the editor, the input and the report? Saved sessions are not affected.')) return;
    setDrafts((d) => ({ ...d, [language]: STARTERS[language] }));
    setStdin('');
    setReport(IDLE);
    setNotice(null);
    setTab('execution');
    bump();
    if (openId) setParams({}, { replace: true });
  };

  const changeLanguage = (next: LanguageId) => {
    if (next === language) return;
    setLanguage(next);
    bump();
  };

  const stale = version !== reportVersion && (report.execution.state === 'done' || report.complexity.state === 'done' || report.ai.state === 'done');
  const busyRun = report.execution.state === 'loading';

  return (
    <main className="workspace" id="main">
      <div className="workspace__editor">
        <div className="toolbar">
          <div className="toolbar__group">
            <label className="sr-only" htmlFor={languageId}>
              Language
            </label>
            <select
              id={languageId}
              className="select"
              value={language}
              onChange={(e) => changeLanguage(e.target.value as LanguageId)}
              disabled={!capabilities || loadingSession}
            >
              {(capabilities?.languages ?? []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                  {capabilities?.execution.status === 'ready' && !l.executable ? ' (analysis only)' : ''}
                </option>
              ))}
              {!capabilities && <option value={language}>Loading…</option>}
            </select>
            <label className="check" htmlFor={saveId}>
              <input id={saveId} type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} />
              Save to history
            </label>
          </div>
          <div className="toolbar__group">
            <button className="btn btn--secondary btn--sm" type="button" onClick={clear} disabled={busyRun || analyzing}>
              Clear
            </button>
            <button
              className="btn btn--secondary btn--sm"
              type="button"
              onClick={analyze}
              disabled={!capabilities || analyzing || loadingSession}
              aria-busy={analyzing}
            >
              {analyzing ? 'Analyzing…' : 'Analyze'}
            </button>
            <button
              className="btn btn--primary btn--sm"
              type="button"
              onClick={run}
              disabled={!canRun || busyRun || loadingSession}
              aria-busy={busyRun}
              title={runBlockedReason ?? 'Run (Ctrl+Enter)'}
            >
              {busyRun ? 'Running…' : 'Run'}
            </button>
          </div>
        </div>

        {capError && (
          <div className="notice notice--danger" role="alert">
            <p className="notice__title">Could not load the workspace settings.</p>
            <p>{capError}</p>
            <button className="btn btn--secondary btn--sm" type="button" onClick={() => setCapAttempt((n) => n + 1)}>
              Try again
            </button>
          </div>
        )}
        {runBlockedReason && <p className="toolbar__note">Run is unavailable: {runBlockedReason}</p>}

        <div className="editor-frame">
          {loadingSession ? (
            <div className="editor-loading">Opening the saved session…</div>
          ) : (
            <CodeEditor language={language} value={code} onChange={onCode} onRun={canRun ? run : undefined} label={`${languageInfo?.label ?? 'Code'} editor`} />
          )}
        </div>

        <div className="stdin">
          <label htmlFor={stdinId} className="stdin__label">
            Input (stdin)
          </label>
          <textarea
            id={stdinId}
            className="stdin__input"
            value={stdin}
            onChange={(e) => {
              setStdin(e.target.value);
              bump();
            }}
            spellCheck={false}
            placeholder="Text your program reads from standard input"
            rows={4}
          />
        </div>
      </div>

      <div className="workspace__report">
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        {stale && <p className="notice notice--warning">The code or input changed since this report. Run or Analyze again to update it.</p>}
        {save && savedId && !stale && (
          <p className="saved-line">
            Saved to <Link to="/history">history</Link>.
          </p>
        )}
        <Report data={report} capabilities={capabilities} tab={tab} onTabChange={setTab} />
      </div>
    </main>
  );
}
