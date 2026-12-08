import type { ReactNode } from 'react';
import { findIndexPy, sampleReport } from '../../content/samples';
import CodeLines from '../ui/CodeLines';

// Where each card's fragment sits in its panel (assets/ui/cards.css): the editor at the corner, cut
// by the right and bottom edges under a fade (code is wider than a quarter of the page); the
// language list as a small control in the middle; the results at the right; the score rising.
type Place = 'corner' | 'center' | 'right' | 'rise';
type Step = { title: string; text: string; label: string; place: Place; visual: ReactNode };

const slot: Record<Place, { stage: string; piece: string }> = {
  corner: { stage: 'stage stage--fade-br', piece: 'at-corner' },
  center: { stage: 'stage', piece: 'at-center' },
  right: { stage: 'stage stage--fade-b', piece: 'at-right' },
  rise: { stage: 'stage', piece: 'at-rise fit' },
};

const languages = ['C++', 'Python', 'Java', 'JavaScript'];

const steps: readonly Step[] = [
  {
    title: 'Write or paste code',
    text: 'Type in the editor or paste a solution you already have.',
    label: 'An editor holding find_index.py, a linear search in Python',
    place: 'corner',
    visual: (
      <div className="ui ui-panel ui-code cl-mini" aria-hidden="true">
        <div className="ui-code__tabs">
          <span className="ui-code__tab is-on">
            <i className="ui-code__lang">PY</i>find_index.py
          </span>
        </div>
        <CodeLines lines={findIndexPy.slice(0, 5).map((l) => ({ ...l, mark: false }))} />
      </div>
    ),
  },
  {
    title: 'Select the language',
    text: 'Four languages in version 1, each on its own runtime.',
    label: 'A language list with Python selected among C++, Python, Java and JavaScript',
    place: 'center',
    visual: (
      <ul className="ui ui-panel cl-langs" aria-hidden="true">
        {languages.map((name) => (
          <li key={name} className={name === 'Python' ? 'is-on' : undefined}>
            <span>{name}</span>
            {name === 'Python' ? <span className="cl-langs__check">Selected</span> : null}
          </li>
        ))}
      </ul>
    ),
  },
  {
    title: 'Run and analyze',
    text: 'Execution and complexity analysis run side by side, kept apart.',
    label: 'Two results side by side: the run exited with code 0 and printed 3; the analysis found O(n) time and O(1) space',
    place: 'right',
    visual: (
      <div className="ui ui-panel cl-pair" aria-hidden="true">
        <div className="cl-pair__row">
          <span className="cl-pair__name">Execution</span>
          <span className="ui-chip ui-chip--accent">Exit code 0</span>
          <span className="cl-pair__detail">stdout 3</span>
        </div>
        <div className="cl-pair__row">
          <span className="cl-pair__name">Analysis</span>
          <span className="ui-chip ui-chip--plain">Static</span>
          <span className="cl-pair__detail">O(n) time · O(1) space</span>
        </div>
      </div>
    ),
  },
  {
    title: 'Understand the report',
    text: 'A score out of 10, the bounds, and what to change next.',
    label: `A report scoring the solution ${sampleReport.overall} out of 10 across four categories`,
    place: 'rise',
    visual: (
      <div className="ui ui-panel cl-score" aria-hidden="true">
        <p className="cl-score__total">
          <b>{sampleReport.overall}</b>
          <span>/ 10 overall</span>
        </p>
        <dl className="cl-rows">
          {sampleReport.categories.map((c) => (
            <div key={c.name}>
              <dt>{c.name}</dt>
              <dd>{c.score}</dd>
            </div>
          ))}
        </dl>
      </div>
    ),
  },
];

/** The kit's steps section, four cards: a numbered title, one line and the step's result. */
export default function HowItWorks() {
  return (
    <section className="section" id="how" aria-labelledby="how-h">
      <div className="wrap">
        <div className="section-head">
          <h2 id="how-h">From code to report in 4 steps.</h2>
          <p>The workspace opens with the first release. Until then, this is how a session will go.</p>
        </div>
        <div className="grid cl-steps">
          {steps.map((step, i) => (
            <article key={step.title} className="card card--row span-3">
              <span className="step-num">{i + 1}</span>
              <h3>{step.title}</h3>
              <p>{step.text}</p>
              <div className="panel panel--inset" role="img" aria-label={step.label}>
                <div className={slot[step.place].stage}>
                  <div className={slot[step.place].piece}>{step.visual}</div>
                </div>
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
