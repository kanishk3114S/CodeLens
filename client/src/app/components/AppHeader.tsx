import { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth';
import ThemeToggle from './ThemeToggle';

export default function AppHeader() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);

  const signOut = async () => {
    setLeaving(true);
    try {
      await logout();
    } catch {
      /* the local session is cleared either way (api.logout) */
    }
    navigate('/login', { replace: true });
  };

  return (
    <header className="app-header">
      <div className="app-header__bar">
        <a className="app-header__logo" href="/">
          CodeLens
        </a>
        {user && (
          <nav className="app-header__nav" aria-label="App">
            <NavLink to="/workspace" className="app-header__link">
              Workspace
            </NavLink>
            <NavLink to="/history" className="app-header__link">
              History
            </NavLink>
          </nav>
        )}
        <div className="app-header__actions">
          <ThemeToggle />
          {user ? (
            <>
              <span className="app-header__user" title={user.email}>
                {user.name}
              </span>
              <button className="btn btn--secondary btn--sm" type="button" onClick={signOut} disabled={leaving}>
                {leaving ? 'Signing out…' : 'Sign out'}
              </button>
            </>
          ) : (
            <Link className="btn btn--secondary btn--sm" to="/login">
              Sign in
            </Link>
          )}
        </div>
      </div>
    </header>
  );
}
