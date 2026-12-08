import { findIndexPy, sampleReport as r } from '../../content/samples';
import CodeLines from '../ui/CodeLines';

/**
 * The report, as the kit's app frame: the code and its run in one pane, the report in the other.
 * The section stands on the surface ground, and the dealt moment (line-carries-colour) carries a hairline up
 * through it as it scrolls in, the page ground above the line; with reduced motion or on a phone it simply stands on its ground.
 */
export default function ReportPreview() {
  return (
    <section
      className="section ground-surface"
      id="report"
      aria-labelledby="report-h"
      data-moment="line-carries-colour"
      data-moment-opts='{"from": "base"}'
    >
      <div className="wrap">
        <div className="grid cl-report-head">
          <h2 className="span-5" id="report-h">
            Every run ends in a report you can act on.
          </h2>
          <p className="span-6 start-7 cl-report-head__line">
            Here a linear search in Python is scored in four categories, with its bounds, three observations and the
            patterns worth learning next.
          </p>
        </div>
        <div
          className="ui app fill cl-app"
          data-visual
          role="img"
          aria-label={`A sample CodeLens report for find_index.py, a linear search in Python: ${r.overall} out of 10 overall, O(n) time in the worst case, O(1) auxiliary space, three observations and two patterns to learn`}
        >
          <div className="app__pane app__pane--list ui-code" aria-hidden="true">
            <div className="ui-code__tabs">
              <span className="ui-code__tab is-on">
                <i className="ui-code__lang">PY</i>
                {r.file}
              </span>
              <span className="ui-spacer" />
              <span className="ui-chip ui-chip--accent">Exit code 0</span>
            </div>
            <CodeLines lines={findIndexPy} />
            <div className="cl-io cl-io--pane">
              <div className="cl-io__block">
                <span className="cl-io__label">stdout</span>
                <pre>3</pre>
              </div>
              <div className="cl-io__block">
                <span className="cl-io__label">stderr</span>
                <pre className="cl-io__empty">empty</pre>
              </div>
            </div>
            <dl className="cl-rows cl-rows--pane">
              <div>
                <dt>Runtime</dt>
                <dd>Measured on each run</dd>
              </div>
              <div>
                <dt>Peak memory</dt>
                <dd>Measured on each run</dd>
              </div>
            </dl>
          </div>
          <div className="app__pane app__pane--open cl-report" aria-hidden="true">
            <div className="cl-report__bar">
              <span className="ui-chip ui-chip--plain cl-report__tag">Sample report</span>
              <span className="cl-report__file">
                {r.file} · {r.language}
              </span>
            </div>
            <div className="cl-report__top">
              <div className="cl-report__score">
                <b>{r.overall}</b>
                <span>/ 10 overall</span>
              </div>
              <dl className="cl-report__cats">
                {r.categories.map((c) => (
                  <div key={c.name}>
                    <dt>{c.name}</dt>
                    <dd>{c.score}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="cl-report__bounds">
              {r.complexity.map((c) => (
                <div key={c.label}>
                  <span className="cl-report__label">{c.label}</span>
                  <b className="cl-bigo">{c.value}</b>
                  <span className="cl-report__why">{c.why}</span>
                </div>
              ))}
            </div>
            <div className="cl-report__block">
              <span className="cl-report__label">Observations</span>
              <ol className="cl-report__list">
                {r.observations.map((o) => (
                  <li key={o}>{o}</li>
                ))}
              </ol>
            </div>
            <div className="cl-report__block">
              <span className="cl-report__label">Patterns and optimizations</span>
              <ul className="cl-report__patterns">
                {r.patterns.map((p) => (
                  <li key={p.name}>
                    <b>{p.name}</b>
                    <span>{p.when}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="cl-report__block">
              <span className="cl-report__label">Recommended next</span>
              <span className="cl-report__next">{r.next}</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
