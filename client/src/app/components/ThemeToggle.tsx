import { useEffect, useState } from 'react';
import { ThemeIcons } from '../../components/ui/Icons';
import { currentTheme, toggleTheme, type Theme } from '../../theme/theme';

/** The same button as the landing bar's: a toggle named "Dark theme", pressed while dark is on. */
export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  useEffect(() => {
    const sync = () => setTheme(currentTheme());
    window.addEventListener('codelens:theme', sync);
    return () => window.removeEventListener('codelens:theme', sync);
  }, []);
  return (
    <button
      className="theme-toggle"
      type="button"
      aria-label="Dark theme"
      aria-pressed={theme === 'dark'}
      title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={() => toggleTheme()}
    >
      <ThemeIcons />
    </button>
  );
}
