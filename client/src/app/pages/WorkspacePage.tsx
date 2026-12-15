import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import CodeEditor from '../components/CodeEditor';
import type { EditorHandle } from '../components/monaco';
import EdgeLabPanel from '../lab/EdgeLabPanel';
import GrowthPanel from '../lab/GrowthPanel';
import PlaygroundPanel from '../lab/PlaygroundPanel';
import UnderstandPanel from '../lab/UnderstandPanel';
import VersionsPanel from '../lab/VersionsPanel';
import Report, { type TabId } from '../report/Report';
import { IDLE_REPORT, savedToReport, type ReportData, type Slot, type SlotError } from '../report/model';
import type { AnalysisJob, Capabilities, ExecutionResult, InputContract, LanguageId, LineRange, Stage, Submission, VersionDetail } from '../types';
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

/** A saved version's stored results as a report (what was saved, nothing recomputed). */
function versionToReport(v: VersionDetail): ReportData {
  return {
    execution: v.execution ? { state: 'done', data: v.execution } : { state: 'idle' },
    complexity: v.staticAnalysis ? { state: 'done', data: v.staticAnalysis } : { state: 'idle' },
    ai: v.aiReview ? { state: 'done', data: v.aiReview } : { state: 'idle' },
    score: v.score ? { state: 'done', data: v.score } : { state: 'idle' },
    analysis: null,
  };
}

type Mode = 'report' | 'understand' | 'edge' | 'improve' | 'growth' | 'versions';
const MODES: Array<{ id: Mode; label: string }> = [
  { id: 'report', label: 'Report' },
  { id: 'understand', label: 'Understand' },
  { id: 'edge', label: 'Edge cases' },
  { id: 'improve', label: 'Improve' },
  { id: 'growth', label: 'Growth' },
  { id: 'versions', label: 'Versions' },
];
const DEFAULT_LIMITS = { testCases: 12, caseInputBytes: 4096, benchmarkSizes: 5, benchmarkRepetitions: 3, comparisonRepetitions: 3 };

/** The code a shared page handed over (see SharePage), checked before it is used. */
function sharedCodeFrom(state: unknown): { title: string; language: LanguageId; code: string; stdin: string } | null {
  const s = (state as { sharedCode?: Record<string, unknown> } | null)?.sharedCode;
  if (!s || typeof s.language !== 'string' || !(s.language in STARTERS) || typeof s.code !== 'string' || bytes(s.code) > CODE_LIMIT) return null;
  return {
    title: typeof s.title === 'string' ? s.title.slice(0, 120) : 'a shared session',
    language: s.language as LanguageId,
    code: s.code,
    stdin: typeof s.stdin === 'string' ? s.stdin.slice(0, STDIN_LIMIT) : '',
  };
}

export default function WorkspacePage() {
  const [params, setParams] = useSearchParams();
  const openId = params.get('session');

  const [capabilities, setCapabilities] = useState<Capabilities | null>(null);
  const [capError, setCapError] = useState<string | null>(null);
  const [capAttempt, setCapAttempt] = useState(0);

  // Code opened from a shared link arrives in the navigation state and starts as an unsaved draft.
  const location = useLocation();
  const navigate = useNavigate();
  const [incoming] = useState(() => sharedCodeFrom(location.state));
  const [language, setLanguage] = useState<LanguageId>(incoming?.language ?? 'cpp');
  const [drafts, setDrafts] = useState<Drafts>(() => (incoming ? { ...STARTERS, [incoming.language]: incoming.code } : { ...STARTERS }));
  const [stdin, setStdin] = useState(incoming?.stdin ?? '');
  const [save, setSave] = useState(false);
  const [report, setReport] = useState<ReportData>(IDLE_REPORT);
  const [reportLanguage, setReportLanguage] = useState<LanguageId>(incoming?.language ?? 'cpp');
  const [tab, setTab] = useState<TabId>('execution');
  const [notice, setNotice] = useState<string | null>(
    incoming ? `Opened a copy of “${incoming.title}” from a shared link. It is a draft: nothing is saved to your history unless you save it.` : null,
  );
  // the hand-over is used once: drop it from the history entry so a reload starts fresh
  useEffect(() => {
    if (incoming) navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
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
  // Phase 4 lab
  const [mode, setMode] = useState<Mode>('report');
  // modes visited at least once stay mounted (hidden), so their results survive switching
  const [visited, setVisited] = useState<Set<Mode>>(() => new Set<Mode>(['report']));
  const [contract, setContract] = useState<InputContract | null>(null);
  // the last finished analysis, and the code version it belongs to (a version may link its results)
  const [lastJob, setLastJob] = useState<{ id: string; version: number } | null>(null);
  const [undo, setUndo] = useState<{ language: LanguageId; code: string; stdin: string; what: string } | null>(null);
  const [versionsToken, setVersionsToken] = useState(0);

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
    editorRef.current?.clearHighlight();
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
        const next = savedToReport(session);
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
        if (job.status === 'completed' || job.status === 'partial') setLastJob({ id: job.id, version: v });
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

  /* ---------------------------------------------------------------- lab */
  const reportFresh = version === reportVersion && reportLanguage === language;
  const lab = capabilities?.lab;
  const limits = lab?.limits ?? DEFAULT_LIMITS;
  const choose = (next: Mode) => {
    setMode(next);
    setVisited((prev) => (prev.has(next) ? prev : new Set(prev).add(next)));
  };
  const onMark = useCallback((range: LineRange) => editorRef.current?.highlight(range.start, range.end), []);
  const selection = useCallback(() => editorRef.current?.selectedLines() ?? null, []);

  /** Puts code in the editor on the user's explicit request, remembering what was there so it can be undone. */
  const replaceCode = (next: { language: LanguageId; code: string; stdin?: string }, what: string) => {
    setUndo({ language, code, stdin, what });
    setLanguage(next.language);
    setDrafts((d) => ({ ...d, [next.language]: next.code }));
    if (next.stdin !== undefined) setStdin(next.stdin);
    bump();
    if (openId) setParams({}, { replace: true });
  };

  const applyAlternative = (next: string, title: string) => replaceCode({ language, code: next }, `the alternative for “${title}”`);

  const openVersion = (v: VersionDetail) => {
    const changed = code !== STARTERS[language] || stdin;
    if (changed && !window.confirm(`Open “${v.label}”? It replaces the code and input in the editor. You can undo this.`)) return;
    pollRef.current?.abort();
    replaceCode({ language: v.language, code: v.sourceCode, stdin: v.stdin }, `version “${v.label}”. The report shows its saved results; Run or Analyze to refresh them`);
    // the version's own saved results become the report, for exactly this code
    setReport(versionToReport(v));
    setReportVersion(versionRef.current);
    setReportLanguage(v.language);
    setTab(v.score?.overall != null ? 'score' : v.staticAnalysis ? 'complexity' : 'execution');
    setNotice(null);
    choose('report');
  };

  const restore = () => {
    if (!undo) return;
    const u = undo;
    setUndo(null);
    setLanguage(u.language);
    setDrafts((d) => ({ ...d, [u.language]: u.code }));
    setStdin(u.stdin);
    bump();
    setNotice('Restored the previous code.');
  };

  const canLinkAnalysis = Boolean((lastJob && lastJob.version === version) || (savedId && reportFresh));
  const saveVersion = async (label: string, note: string, linkAnalysis: boolean) => {
    const linked = linkAnalysis
      ? lastJob && lastJob.version === version
        ? { analysisJobId: lastJob.id }
        : savedId
          ? { analysisId: savedId }
          : {}
      : {};
    const { version: saved } = await api.createVersion({ label, note, language, code, stdin, origin: 'analysisId' in linked ? 'history' : 'editor', ...linked });
    return saved.id;
  };
  const savePlayground = async (candidate: string, label: string) => {
    const { version: saved } = await api.createVersion({ label, note: '', language, code: candidate, stdin, origin: 'playground' });
    setVersionsToken((n) => n + 1);
    return saved.id;
  };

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
        <div className="modes" role="tablist" aria-label="Workspace tools">
          {MODES.map((m) => (
            <button
              key={m.id}
              id={`mode-${m.id}`}
              type="button"
              role="tab"
              className="modes__tab"
              aria-selected={mode === m.id}
              aria-controls={`mode-panel-${m.id}`}
              tabIndex={mode === m.id ? 0 : -1}
              onClick={() => choose(m.id)}
              onKeyDown={(e) => {
                const i = MODES.findIndex((x) => x.id === m.id);
                const j = e.key === 'ArrowRight' ? (i + 1) % MODES.length : e.key === 'ArrowLeft' ? (i - 1 + MODES.length) % MODES.length : -1;
                if (j < 0) return;
                e.preventDefault();
                choose(MODES[j].id);
                document.getElementById(`mode-${MODES[j].id}`)?.focus();
              }}
            >
              {m.label}
            </button>
          ))}
        </div>
        {notice && (
          <p className="notice" role="status">
            {notice}
          </p>
        )}
        {undo && (
          <div className="notice undo-bar" role="status">
            <p>Replaced the editor with {undo.what}.</p>
            <div className="undo-bar__actions">
              <button className="btn btn--secondary btn--sm" type="button" onClick={restore}>
                Undo
              </button>
              <button className="btn btn--ghost btn--sm" type="button" onClick={() => setUndo(null)}>
                Keep
              </button>
            </div>
          </div>
        )}
        <div id="mode-panel-report" role="tabpanel" aria-labelledby="mode-report" className="mode-panel mode-panel--report" hidden={mode !== 'report'}>
          {stale && <p className="notice notice--warning">The code or input changed since this report. Run or Analyze again to update it.</p>}
          {save && savedId && !stale && (
            <p className="saved-line">
              Saved to <Link to="/history">history</Link>.
            </p>
          )}
          <Report data={report} capabilities={capabilities} language={reportLanguage} tab={tab} onTabChange={setTab} onLine={onLine} />
        </div>
        {visited.has('understand') && (
          <div id="mode-panel-understand" role="tabpanel" aria-labelledby="mode-understand" className="mode-panel lab-pane" hidden={mode !== 'understand'}>
            <UnderstandPanel language={language} code={code} status={lab?.understanding} onMark={onMark} selection={selection} />
          </div>
        )}
        {visited.has('edge') && (
          <div id="mode-panel-edge" role="tabpanel" aria-labelledby="mode-edge" className="mode-panel lab-pane" hidden={mode !== 'edge'}>
            <EdgeLabPanel
              language={language}
              code={code}
              stdin={stdin}
              generation={lab?.testGeneration}
              runs={lab?.testRuns}
              maxCases={limits.testCases}
              maxInputBytes={limits.caseInputBytes}
              contract={contract}
              onContract={setContract}
              languages={(capabilities?.languages ?? []).map((l) => l.id)}
            />
          </div>
        )}
        {visited.has('improve') && (
          <div id="mode-panel-improve" role="tabpanel" aria-labelledby="mode-improve" className="mode-panel lab-pane" hidden={mode !== 'improve'}>
            <PlaygroundPanel
              language={language}
              code={code}
              stdin={stdin}
              status={lab?.optimization}
              executionReady={lab?.testRuns === 'ready'}
              maxRepetitions={limits.comparisonRepetitions}
              ai={report.ai.state === 'done' ? report.ai.data : null}
              complexity={report.complexity.state === 'done' ? report.complexity.data : null}
              reportFresh={reportFresh}
              onMark={onMark}
              onApply={applyAlternative}
              onSaveVersion={savePlayground}
            />
          </div>
        )}
        {visited.has('growth') && (
          <div id="mode-panel-growth" role="tabpanel" aria-labelledby="mode-growth" className="mode-panel lab-pane" hidden={mode !== 'growth'}>
            <GrowthPanel
              active={mode === 'growth'}
              language={language}
              code={code}
              complexity={report.complexity.state === 'done' ? report.complexity.data : null}
              reportFresh={reportFresh}
              status={lab?.benchmarks}
              maxSizes={limits.benchmarkSizes}
              maxRepetitions={limits.benchmarkRepetitions}
              contract={contract}
              onContract={setContract}
            />
          </div>
        )}
        {visited.has('versions') && (
          <div id="mode-panel-versions" role="tabpanel" aria-labelledby="mode-versions" className="mode-panel lab-pane" hidden={mode !== 'versions'}>
            <VersionsPanel
              active={mode === 'versions'}
              language={language}
              code={code}
              aiStatus={lab?.understanding}
              canLinkAnalysis={canLinkAnalysis}
              onSave={saveVersion}
              onOpen={openVersion}
              refreshToken={versionsToken}
            />
          </div>
        )}
      </div>
    </main>
  );
}
