import type { ReactNode } from 'react';
import { twoSumCpp } from '../../content/samples';
import CodeLines from '../ui/CodeLines';

type Read = {
  id: string;
  tab: string;
  text: string;
  link: { label: string; href: string };
  screenLabel: string;
  screen: ReactNode;
};

const RunScreen = (
  <div className="ui ui-panel cl-screen" aria-hidden="true">
    <div className="cl-screen__bar">
      <span className="ui-dots">
        <i />
        <i />
        <i />
      </span>
      <span>two_sum.cpp · run</span>
      <span className="ui-spacer" />
      <span className="ui-chip ui-chip--accent">Exit code 0</span>
    </div>
    <div className="cl-io">
      <div className="cl-io__block">
        <span className="cl-io__label">stdin</span>
        <pre>{'4\n2 7 11 15\n9'}</pre>
      </div>
      <div className="cl-io__block">
        <span className="cl-io__label">stdout</span>
        <pre>0 1</pre>
      </div>
      <div className="cl-io__block">
        <span className="cl-io__label">stderr</span>
        <pre className="cl-io__empty">empty</pre>
      </div>
    </div>
    <dl className="cl-rows">
      <div>
        <dt>Runtime</dt>
        <dd>Measured on each run</dd>
      </div>
      <div>
        <dt>Peak memory</dt>
        <dd>Measured on each run</dd>
      </div>
      <div>
        <dt>Compiler</dt>
        <dd>C++17</dd>
      </div>
    </dl>
  </div>
);

const ComplexityScreen = (
  <div className="ui ui-panel cl-screen" aria-hidden="true">
    <div className="cl-screen__bar">
      <span className="ui-dots">
        <i />
        <i />
        <i />
      </span>
      <span>two_sum.cpp · complexity</span>
      <span className="ui-spacer" />
      <span className="ui-chip ui-chip--plain">Deterministic</span>
    </div>
    <dl className="cl-bounds">
      <div>
        <dt>Time, worst case</dt>
        <dd className="cl-bigo">O(n²)</dd>
        <dd className="cl-bounds__why">Two nested loops over n elements: n(n−1)/2 pair checks.</dd>
      </div>
      <div>
        <dt>Auxiliary space</dt>
        <dd className="cl-bigo">O(1)</dd>
        <dd className="cl-bounds__why">Two loop indices; the answer is returned, not stored.</dd>
      </div>
      <div>
        <dt>Input</dt>
        <dd className="cl-bigo">O(n)</dd>
        <dd className="cl-bounds__why">nums itself, not counted as auxiliary space.</dd>
      </div>
    </dl>
    <p className="cl-screen__foot">Read from the code's loops and calls, not estimated by a language model.</p>
  </div>
);

const ReviewScreen = (
  <div className="ui ui-panel ui-code cl-screen" aria-hidden="true">
    <div className="ui-code__tabs">
      <span className="ui-code__tab is-on">
        <i className="ui-code__lang">C++</i>two_sum.cpp
      </span>
      <span className="ui-spacer" />
      <span className="ui-chip ui-chip--plain">3 notes</span>
    </div>
    <CodeLines lines={twoSumCpp.slice(4, 8)} />
    <ol className="cl-notes">
      <li>
        <b>Pattern</b>
        <span>A hash map from value to index finds the pair in one pass: O(n) average time, O(n) space.</span>
      </li>
      <li>
        <b>Edge case</b>
        <span>An empty vector comes back when no pair exists. Say so, or a caller may index into it.</span>
      </li>
      <li>
        <b>Good</b>
        <span>j starts at i + 1, so each pair is checked once and no index pairs with itself.</span>
      </li>
    </ol>
  </div>
);

const reads: readonly Read[] = [
  {
    id: 'run',
    tab: 'Run the program',
    text: 'Your code compiles and runs on the input you give it. You see stdout, stderr and the exit code; runtime and memory are measured on the run, never guessed.',
    link: { label: 'Follow a run step by step', href: '#how' },
    screenLabel: 'A run of two_sum.cpp: stdin 4, 2 7 11 15 and 9; stdout 0 1; exit code 0',
    screen: RunScreen,
  },
  {
    id: 'complexity',
    tab: 'Estimate complexity',
    text: 'Worst-case time and auxiliary space come from a deterministic reading of loops, recursion and data structures. A language model never decides the Big-O.',
    link: { label: 'Read the bounds in a report', href: '#report' },
    screenLabel: 'The complexity of two_sum.cpp: O(n²) time in the worst case, O(1) auxiliary space',
    screen: ComplexityScreen,
  },
  {
    id: 'review',
    tab: 'Review the code',
    text: 'The review points to patterns you could use, edge cases you left open and lines that read poorly, each tied to the code. What to change stays your call.',
    link: { label: 'Open the sample report', href: '#report' },
    screenLabel: 'Three review notes on two_sum.cpp: a hash map pattern, an edge case and one thing done well',
    screen: ReviewScreen,
  },
];

/**
 * What CodeLens examines, as the kit's tabs tour: one frame that stays still, a screen per tab.
 * system.js wires the tabs (click and arrow keys) and shows each tab's text and screen together.
 */
export default function ProductOverview() {
  return (
    <section className="section" id="product" aria-labelledby="product-h">
      <div className="wrap">
        <div className="grid cl-tour">
          <div className="span-5 cl-tour__text">
            <div className="section-head">
              <h2 id="product-h">
                Three reads of one solution. <span className="muted">Each answers a different question.</span>
              </h2>
            </div>
            <div className="tabs" role="tablist" aria-label="What CodeLens examines">
              {reads.map((read, i) => (
                <button
                  key={read.id}
                  className="tab"
                  type="button"
                  role="tab"
                  id={`tab-${read.id}`}
                  aria-selected={i === 0}
                  aria-controls={`panel-${read.id} screen-${read.id}`}
                  tabIndex={i === 0 ? 0 : -1}
                >
                  {read.tab}
                </button>
              ))}
            </div>
            <div className="cl-tour__panels">
              {reads.map((read, i) => (
                <div
                  key={read.id}
                  className="cl-tour__panel"
                  role="tabpanel"
                  id={`panel-${read.id}`}
                  aria-labelledby={`tab-${read.id}`}
                  hidden={i !== 0}
                >
                  <p>{read.text}</p>
                  <a className="link" href={read.link.href}>
                    {read.link.label}
                  </a>
                </div>
              ))}
            </div>
          </div>
          <div className="frame frame--split span-6 start-7">
            <div className="stage stage--fade-br">
              {reads.map((read, i) => (
                <div
                  key={read.id}
                  className="at-rise to-edge cl-slot"
                  id={`screen-${read.id}`}
                  role="img"
                  aria-label={read.screenLabel}
                  hidden={i !== 0}
                >
                  {read.screen}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
