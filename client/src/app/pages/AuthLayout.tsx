import type { ReactNode } from 'react';

/** The frame of the login and register pages: the form in a card, one line of context beside it. */
export default function AuthLayout({ title, lead, children, footer }: { title: string; lead: string; children: ReactNode; footer: ReactNode }) {
  return (
    <main className="auth" id="main">
      <div className="auth__card">
        <div className="auth__head">
          <h1 className="auth__title">{title}</h1>
          <p className="muted">{lead}</p>
        </div>
        {children}
        <p className="auth__footer">{footer}</p>
      </div>
    </main>
  );
}
