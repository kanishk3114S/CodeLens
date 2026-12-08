import { twoSumCpp } from '../../content/samples';
import CodeLines from '../ui/CodeLines';
import { Arrow } from '../ui/Icons';

/**
 * The dealt collage hero (assets/layout/hero-collage.html): the words on span-5, and on span-6 a
 * sample analysis: the editor window cut by the frame's edges, and a still complexity card over it.
 * Nothing in the picture runs or counts up: it is a labelled sample, not a live analysis.
 */
export default function Hero() {
  return (
    <section className="hero hero--collage" data-enter aria-labelledby="hero-h">
      <div className="wrap">
        <div className="hero-text grid hero__grid">
          <div className="hero__text span-5">
            <h1 id="hero-h">Your code deserves a second read.</h1>
            <p className="hero__lead">
              CodeLens runs your solution, works out its time and space complexity, and reviews it for patterns you
              missed. Built for DSA practice, contest problems and interview prep.
            </p>
            <div className="btn-row">
              <a className="btn btn--primary" href="/workspace">
                Start analyzing
                <Arrow />
              </a>
              <a className="btn btn--secondary" href="#report">
                See a sample report
              </a>
            </div>
            <p className="hero__proof">For C++, Python, Java and JavaScript. Free account, your history stays private.</p>
          </div>
          <div
            className="hero__art span-6 start-7"
            role="img"
            aria-label="A sample analysis of a brute-force two sum in C++: two nested loops, O(n²) time in the worst case and O(1) auxiliary space"
          >
            <div className="ly-piece ly-piece--main ui ui-panel ui-code cl-win" aria-hidden="true">
              <div className="ui-code__tabs">
                <span className="ui-code__tab is-on">
                  <i className="ui-code__lang">C++</i>two_sum.cpp
                </span>
                <span className="ui-chip ui-chip--plain cl-win__tag">Sample analysis</span>
              </div>
              <CodeLines lines={twoSumCpp} />
              <div className="ui-code__hint">
                <span className="ui-dot" />
                <span>Line 6: a loop in a loop checks every pair.</span>
              </div>
            </div>
            <div className="ly-piece ly-piece--note ui ui-panel cl-note" aria-hidden="true">
              <div className="cl-note__head">
                <b>Complexity</b>
                <span className="ui-chip ui-chip--plain">Static analysis</span>
              </div>
              <dl className="cl-facts">
                <div>
                  <dt>Time, worst case</dt>
                  <dd className="cl-bigo">O(n²)</dd>
                </div>
                <div>
                  <dt>Auxiliary space</dt>
                  <dd className="cl-bigo">O(1)</dd>
                </div>
              </dl>
              <p className="cl-note__foot">
                <b>Pattern to try:</b> a hash map, one pass in O(n) time and O(n) space.
              </p>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
