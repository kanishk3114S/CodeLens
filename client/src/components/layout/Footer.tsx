import FinalCTA from '../sections/FinalCTA';

const columns = [
  {
    title: 'Product',
    links: [
      { label: 'Execution', href: '#product' },
      { label: 'Complexity', href: '#product' },
      { label: 'Code review', href: '#product' },
    ],
  },
  {
    title: 'Learn',
    links: [
      { label: 'How it works', href: '#how' },
      { label: 'The report', href: '#report' },
    ],
  },
];

/**
 * footer.closing, dealt footer-dark: the close (row 1) and the links (row 2) in one last screen on
 * the inverse ground. No social links, address or legal pages: none exist yet.
 */
export default function Footer() {
  return (
    <footer className="footer closing footer--dark ground-inverse" id="contact" aria-labelledby="close-h">
      <div className="wrap">
        <FinalCTA />
        <div className="closing__links">
          <div className="grid">
            <div className="span-4 stack-4" id="about">
              <a className="nav__logo" href="#top">
                CodeLens
              </a>
              <p className="footer__lede">Execution, complexity analysis and code review for people learning to solve problems well.</p>
            </div>
            {columns.map((col, i) => (
              <div key={col.title} className={i === 0 ? 'span-2 start-9 footer__col' : 'span-2 footer__col'}>
                <h3>{col.title}</h3>
                <ul>
                  {col.links.map((link) => (
                    <li key={link.label}>
                      <a href={link.href}>{link.label}</a>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          <div className="footer__legal">
            <span>&copy; 2026 CodeLens</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
