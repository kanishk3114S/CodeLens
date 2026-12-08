import { currentTheme, initTheme, toggleTheme } from './theme/theme';

// Smooth scrolling for in-page links, and nothing else. The design kit keeps `scroll-behavior: auto`
// on purpose: a CSS-wide smooth scroll also slows the scroll that keyboard focus causes, so a focused
// control could still be off screen when it is drawn. Here only a click on a link to a section
// glides; keyboard focus, the browser's back button and reduced motion all stay instant.

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

function sectionFor(link: HTMLAnchorElement): HTMLElement | null {
  const hash = link.getAttribute('href');
  if (!hash || hash.length < 2 || !hash.startsWith('#')) return null;
  return document.getElementById(decodeURIComponent(hash.slice(1)));
}

document.addEventListener('click', (event) => {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (reducedMotion.matches) return;

  const link = (event.target as Element | null)?.closest?.('a[href^="#"]');
  if (!(link instanceof HTMLAnchorElement)) return;
  const target = sectionFor(link);
  if (!target) return;

  event.preventDefault();
  target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (location.hash !== link.hash) history.pushState(null, '', link.hash);

  // move keyboard focus with the view, as the browser does for a plain jump, without a second scroll
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
  target.focus({ preventScroll: true });
});

// ---------------------------------------------------------------- theme
// The <head> script already applied the theme; this wires the bar's button and keeps its state current.

initTheme();
const themeButtons = () => document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]');
const syncThemeButtons = () => themeButtons().forEach((button) => button.setAttribute('aria-pressed', String(currentTheme() === 'dark')));
syncThemeButtons();
window.addEventListener('codelens:theme', syncThemeButtons);
themeButtons().forEach((button) => button.addEventListener('click', () => toggleTheme()));
