import { Link } from 'react-router-dom';

export default function NotFoundPage() {
  return (
    <main className="page-status" id="main">
      <h1 className="page-title">Page not found</h1>
      <p className="muted">There is nothing at this address.</p>
      <Link className="btn btn--primary btn--sm" to="/workspace">
        Go to the workspace
      </Link>
    </main>
  );
}
