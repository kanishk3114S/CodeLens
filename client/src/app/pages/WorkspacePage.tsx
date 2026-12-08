import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import CodeEditor from '../components/CodeEditor';
import type { EditorHandle } from '../components/monaco';
import Report, { type TabId } from '../report/Report';
import { IDLE_REPORT, type ReportData, type Slot, type SlotError } from '../report/model';
import type { AnalysisJob, Capabilities, ExecutionResult, LanguageId, SessionDetail, Stage, Submission } from '../types';
import { STARTERS } from './starters';

const CODE_LIMIT = 64 * 1024;
const STDIN_LIMIT = 16 * 1024;
const bytes = (s: string) => new TextEncoder().encode(s).length;
/** How long the page keeps polling one analysis before it stops waiting. */
const POLL_LIMIT_MS = 3 * 60_000;

type Drafts = Record<LanguageId, string>;

const toSlotError = (err: unknown): SlotError =>
  err instanceof ApiError ? { code: err.code, message: err.message } : { code: 'error', message: err instanceof Error ? err.message : 'Something went wrong.' };

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = window.setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      window.clearTimeout(t);
      reject(new DOMException('Aborted', 'AbortError'));
    }, { once: true });
  });

/** One pipeline stage as a report slot. While the job is active, a stage not yet finished shows as loading. */
function stageSlot<T>(stage: Stage<T>, active: boolean): Slot<T> {
  if (stage.status === 'completed' && stage.data) return { state: 'done', data: stage.data };
  if (stage.status === 'failed') return { state: 'error', error: stage.error ?? { code: 'error', message: 'This part of the analysis failed.' } };
  if (stage.status === 'skipped') return { state: 'skipped', error: stage.error ?? { code: 'skipped', message: 'This part of the analysis was not run.' } };
  return active ? { state: 'loading' } : { state: 'error', error: { code: 'incomplete', message: 'This part of the analysis did not finish.' } };
}

function jobToReport(job: AnalysisJob): ReportData {
  const active = job.status === 'queued' || job.status === 'running';
  return {
    execution: stageSlot(job.stages.execution, active),
    complexity: stageSlot(job.stages.complexity, active),
    ai: stageSlot(job.stages.ai, active),
    score: job.score
      ? { state: 'done', data: job.score }
      : active
        ? { state: 'loading' }
        : { state: 'error', error: { code: 'score_failed', message: 'The score could not be computed for this analysis.' } },
    analysis: { status: job.status, history: job.history },
  };
}

function sessionToReport(s: SessionDetail): ReportData {
  const summary = s.stageSummary;
  const slot = <T,>(data: T | null, key: 'execution' | 'complexity' | 'ai'): Slot<T> => {
    if (data) return { state: 'done', data };
    const st = summary?.[key];
    if (st?.status === 'failed') return { state: 'error', error: st.error ?? { code: 'error', message: 'This part of the analysis failed.' } };
    if (st?.status === 'skipped') return { state: 'skipped', error: st.error ?? { code: 'skipped', message: 'This part of the analysis was not run.' } };
    return { state: 'idle' };
  };
  return {
    execution: slot(s.execution, 'execution'),
    complexity: slot(s.staticAnalysis, 'complexity'),
    ai: slot(s.aiReview, 'ai'),
    score: s.score ? { state: 'done', data: s.score } : { state: 'idle' },
    analysis: s.analysisStatus ? { status: s.analysisStatus, history: null } : null,
  };
}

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
  const [report, setReport] = useState<ReportData>(IDLE_REPORT);
  const [reportLanguage, setReportLanguage] = useState<LanguageId>('cpp');
  const [tab, setTab] = useState<TabId>('execution');
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<'run' | 'analyze' | null>(null);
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
  const busyRef = useRef(false);
  const pollRef = useRef<AbortController | null>(null);
  const editorRef = useRef<EditorHandle | null>(null);

  const code = drafts[language];
  const loadingSession = openId !== null && settledId !== openId;
  const stdinId = useId();
  const saveId = useId();
  const languageId = useId();

  // stop polling when the page goes away
  useEffect(() => () => pollRef.current?.abort(), []);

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
        pollRef.current?.abort();
        versionRef.current += 1;
        const v = versionRef.current;
        setVersion(v);
        setReportVersion(v);
        sessionRef.current = { version: v, id: session.id, pending: null };
        setSavedId(session.id);
        setLanguage(session.language);
        setReportLanguage(session.language);
        setDrafts((d) => ({ ...d, [session.language]: session.sourceCode }));
        setStdin(session.stdin);
        setSave(true);
        const next = sessionToReport(session);
        setReport(next);
        setTab(next.score.state === 'done' && next.score.data.overall !== null ? 'score' : session.execution ? 'execution' : session.staticAnalysis ? 'complexity' : 'quality');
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

  /** Claims the single in-flight slot (a ref, so a double click in one frame cannot start two). */
  const claim = (kind: 'run' | 'analyze') => {
    if (busyRef.current) return false;
    busyRef.current = true;
    setBusy(kind);
    return true;
  };
  const release = () => {
    busyRef.current = false;
    setBusy(null);
  };

  /** The saved session for this code version, waiting for one that is being created. */
  async function knownSession(v: number): Promise<string | undefined> {
    const s = sessionRef.current;
    if (s.version === v && s.pending) await s.pending.catch(() => null);
    return sessionRef.current.version === v ? (sessionRef.current.id ?? undefined) : undefined;
  }

  /** Records the session a request saved into, unless the code changed meanwhile. */
  function remember(v: number, id: string | null) {
    if (sessionRef.current.version !== v) return;
    sessionRef.current = { version: v, id, pending: null };
    setSavedId(id);
  }

  const run = async () => {
    const problem = validate();
    if (problem) return setNotice(problem);
    if (!canRun || !claim('run')) return;
    setNotice(null);
    setTab('execution');
    const v = versionRef.current;
    setReportVersion(v);
    setReportLanguage(language);
    // a plain run is not part of an analysis: drop the score and status so they never mix with this run
    setReport((r) => ({ ...r, execution: { state: 'loading' }, score: { state: 'idle' }, analysis: null }));
    let next: Slot<ExecutionResult>;
    try {
      const input: Submission = { language, code, stdin, save };
      if (save) input.sessionId = await knownSession(v);
      const { execution, sessionId } = await api.execute(input);
      if (save) remember(v, sessionId);
      next = { state: 'done', data: execution };
    } catch (err) {
      next = { state: 'error', error: toSlotError(err) };
    } finally {
      release();
    }
    setReport((r) => ({ ...r, execution: next }));
  };

  const analyze = async () => {
    const problem = validate();
    if (problem) return setNotice(problem);
    if (!capabilities || !claim('analyze')) return;
    setNotice(null);
    setTab('complexity');
    const v = versionRef.current;
    setReportVersion(v);
    setReportLanguage(language);
    setReport({ execution: { state: 'loading' }, complexity: { state: 'loading' }, ai: { state: 'loading' }, score: { state: 'loading' }, analysis: { status: 'queued', history: null } });

    pollRef.current?.abort();
    const controller = new AbortController();
    pollRef.current = controller;

    // while saving, a Run started meanwhile waits for the session this analysis creates
    let settle: (id: string | null) => void = () => {};
    const savedSession = new Promise<string | null>((resolve) => (settle = resolve));
    try {
      const input: Submission = { language, code, stdin, save };
      if (save) {
        input.sessionId = await knownSession(v);
        if (!input.sessionId && sessionRef.current.version === v) sessionRef.current = { version: v, id: null, pending: savedSession };
      }
      let { analysis: job } = await api.startAnalysis(input, controller.signal);
      setReport(jobToReport(job));
      const started = Date.now();
      while (job.status === 'queued' || job.status === 'running') {
        if (Date.now() - started > POLL_LIMIT_MS) {
          setNotice('The analysis is taking longer than expected, so the page stopped waiting. Analyze again to retry.');
          setReport((r) => ({ ...r, analysis: r.analysis && { ...r.analysis, status: 'failed' } }));
          break;
        }
        await sleep(Date.now() - started < 10_000 ? 1000 : 2000, controller.signal);
        ({ analysis: job } = await api.analysis(job.id, controller.signal));
        setReport(jobToReport(job));
      }
      if (job.status !== 'queued' && job.status !== 'running') {
        // land on the score when there is one; otherwise stay with the complexity estimate
        if (job.score?.overall != null) setTab('score');
        if (save) settle(job.history.status === 'saved' ? job.history.sessionId : null);
        if (save && job.history.status === 'saved') remember(v, job.history.sessionId);
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      const e = toSlotError(err);
      setReport((r) => {
        const fail = <T,>(s: Slot<T>): Slot<T> => (s.state === 'loading' ? { state: 'error', error: e } : s);
        return { execution: fail(r.execution), complexity: fail(r.complexity), ai: fail(r.ai), score: fail(r.score), analysis: r.analysis && { ...r.analysis, status: 'failed' } };
      });
      setNotice(e.message);
    } finally {
      settle(null);
      if (sessionRef.current.version === v && sessionRef.current.pending === savedSession && sessionRef.current.id === null) {
        sessionRef.current = { version: v, id: null, pending: null };
      }
      if (pollRef.current === controller) {
        pollRef.current = null;
        release();
      }
    }
  };

  const clear = () => {
    const changed = code !== STARTERS[language] || stdin || report !== IDLE_REPORT;
    if (changed && !window.confirm('Clear the editor, the input and the report? Saved sessions are not affected.')) return;
    setDrafts((d) => ({ ...d, [language]: STARTERS[language] }));
    setStdin('');
    setReport(IDLE_REPORT);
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

  const stale = version !== reportVersion && [report.execution, report.complexity, report.ai].some((s) => s.state === 'done');
  const onReady = useCallback((handle: EditorHandle | null) => {
    editorRef.current = handle;
  }, []);
  // line references belong to the code the report was made from; once it changes they may point elsewhere
  const onLine = stale || reportLanguage !== language ? undefined : (line: number) => editorRef.current?.revealLine(line);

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
              disabled={!capabilities || loadingSession || busy !== null}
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
              <input id={saveId} type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} disabled={busy !== null} />
              Save to history
            </label>
          </div>
          <div className="toolbar__group">
            <button className="btn btn--secondary btn--sm" type="button" onClick={clear} disabled={busy !== null}>
              Clear
            </button>
            <button
              className="btn btn--secondary btn--sm"
              type="button"
              onClick={analyze}
              disabled={!capabilities || busy !== null || loadingSession}
              aria-busy={busy === 'analyze'}
              title="Run, analyze complexity, review and score"
            >
              {busy === 'analyze' ? 'Analyzing…' : 'Analyze'}
            </button>
            <button
              className="btn btn--primary btn--sm"
              type="button"
              onClick={run}
              disabled={!canRun || busy !== null || loadingSession}
              aria-busy={busy === 'run'}
              title={runBlockedReason ?? 'Run only, no review (Ctrl+Enter)'}
            >
              {busy === 'run' ? 'Running…' : 'Run'}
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
        {runBlockedReason && <p className="toolbar__note">Run is unavailable: {runBlockedReason} Analyze still estimates complexity.</p>}

        <div className="editor-frame">
          {loadingSession ? (
            <div className="editor-loading">Opening the saved session…</div>
          ) : (
            <CodeEditor
              language={language}
              value={code}
              onChange={onCode}
              onRun={canRun ? run : undefined}
              onReady={onReady}
              label={`${languageInfo?.label ?? 'Code'} editor`}
            />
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
        <Report data={report} capabilities={capabilities} language={reportLanguage} tab={tab} onTabChange={setTab} onLine={onLine} />
      </div>
    </main>
  );
}
