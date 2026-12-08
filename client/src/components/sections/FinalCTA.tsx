import { Arrow } from '../ui/Icons';

/**
 * The dealt close (close--type): the h2, one line and the big button across the container. It is
 * the first row of footer.closing, so the close and the footer share the last screen.
 */
export default function FinalCTA() {
  return (
    <div className="closing__cta close--type">
      <div className="section-head">
        <h2 id="close-h">Don't just solve the problem. Understand your solution.</h2>
        <p>Version 1 is being built for C++, Python, Java and JavaScript.</p>
      </div>
      <a className="btn btn--primary btn--xl btn--wide" href="#how">
        Start analyzing
        <Arrow />
      </a>
    </div>
  );
}
