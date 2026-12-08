import { Chevron, MenuIcon, ThemeIcons } from '../ui/Icons';

const examine = [
  { label: 'Run the program', line: 'Output, errors and exit code', href: '#product' },
  { label: 'Estimate complexity', line: 'Worst-case time and auxiliary space', href: '#product' },
  { label: 'Review the code', line: 'Patterns, readability, edge cases', href: '#product' },
];

const learn = [
  { label: 'How it works', line: 'Four steps from code to report', href: '#how' },
  { label: 'The report', line: 'Scores, bounds and what to change', href: '#report' },
];

/**
 * The kit's fixed bar (system.css .nav, dealt nav-mega): hover and focus open the Product panel on a
 * desktop; system.js turns the menu button into the phone sheet with Escape and aria-expanded.
 */
export default function Navbar() {
  return (
    <header className="nav">
      <div className="wrap nav__bar">
        <a className="skip-link" href="#top">
          Skip to content
        </a>
        <a className="nav__logo" href="#top">
          CodeLens
        </a>
        <nav className="nav__links" aria-label="Main">
          <div className="nav__item">
            <a className="nav__link" href="#product">
              Product <Chevron />
            </a>
            <div className="nav__menu">
              <div className="wrap grid">
                <div className="menu-col span-3">
                  <p className="t-label">What it examines</p>
                  {examine.map((item) => (
                    <a key={item.label} href={item.href}>
                      {item.label}
                      <span>{item.line}</span>
                    </a>
                  ))}
                </div>
                <div className="menu-col span-3">
                  <p className="t-label">Learn</p>
                  {learn.map((item) => (
                    <a key={item.label} href={item.href}>
                      {item.label}
                      <span>{item.line}</span>
                    </a>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="nav__item">
            <a className="nav__link" href="#how">
              How it works
            </a>
          </div>
          <div className="nav__item">
            <a className="nav__link" href="#report">
              Analysis
            </a>
          </div>
          <div className="nav__item">
            <a className="nav__link" href="#about">
              About
            </a>
          </div>
        </nav>
        <div className="nav__actions">
          {/* src/client.ts wires it: aria-pressed follows the theme */}
          <button className="theme-toggle" type="button" data-theme-toggle aria-pressed="false" aria-label="Dark theme">
            <ThemeIcons />
          </button>
          <a className="nav__link" href="/login">
            Sign in
          </a>
          <a className="btn btn--primary" href="/workspace">
            Start analyzing
          </a>
        </div>
        <button className="nav__toggle" type="button" aria-expanded="false" aria-label="Menu">
          <MenuIcon />
        </button>
      </div>
    </header>
  );
}
