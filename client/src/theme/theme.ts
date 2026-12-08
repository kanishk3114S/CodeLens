/**
 * The light/dark theme, shared by the landing page (src/client.ts) and the app (src/app).
 *
 * The inline script in the <head> of index.html and app.html applies the theme before first paint
 * (the same rules as below, kept small enough to inline). This module only changes it afterwards:
 * a visitor's own choice is remembered in localStorage; until they choose, the OS preference is
 * followed, live. Nothing secret is stored here.
 */
export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'codelens-theme';
const THEME_COLOURS: Record<Theme, string> = { light: '#f7f9fc', dark: '#090A0C' };
const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)');

function storedTheme(): Theme | null {
  try {
    const value = localStorage.getItem(THEME_STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null; // storage blocked (private mode, policy): follow the OS
  }
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function apply(theme: Theme, animate: boolean) {
  const html = document.documentElement;
  if (animate) {
    html.classList.add('theme-switching');
    window.setTimeout(() => html.classList.remove('theme-switching'), 260);
  }
  html.dataset.theme = theme;
  // the design kit reads data-tone for its dark-page rules (system.js sets it once at load)
  html.dataset.tone = theme;
  html.style.colorScheme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOURS[theme]);
  window.dispatchEvent(new CustomEvent<Theme>('codelens:theme', { detail: theme }));
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    /* not remembered, still applied */
  }
  apply(theme, true);
}

export function toggleTheme(): Theme {
  const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
  setTheme(next);
  return next;
}

/** Re-applies the theme (fixing anything the kit set at load) and follows OS changes until the visitor picks one. */
export function initTheme() {
  apply(storedTheme() ?? (systemDark().matches ? 'dark' : 'light'), false);
  systemDark().addEventListener('change', (event) => {
    if (!storedTheme()) apply(event.matches ? 'dark' : 'light', true);
  });
  // another tab changed the choice
  window.addEventListener('storage', (event) => {
    if (event.key === THEME_STORAGE_KEY) apply(storedTheme() ?? (systemDark().matches ? 'dark' : 'light'), true);
  });
}
