// The theme contract, checked from the source files (no browser needed): the Graphite Metal tokens,
// no saturated accents in dark mode, the light theme intact, and no flash of the wrong theme.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const css = read('src/styles/theme.css');
const block = (selector) => {
  const start = css.indexOf(`${selector} {`);
  assert.ok(start >= 0, `${selector} block exists`);
  return css.slice(start, css.indexOf('\n}', start));
};
const tokens = (text) => Object.fromEntries([...text.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const dark = tokens(block('html[data-theme="dark"]'));
const light = tokens(block(':root'));

const GRAPHITE = {
  '--background': '#090A0C', '--surface': '#111316', '--surface-secondary': '#171A1E', '--surface-tertiary': '#202429', '--surface-elevated': '#252A30',
  '--text-primary': '#E8EAED', '--text-secondary': '#ADB3BA', '--text-muted': '#7E8791',
  '--accent': '#B8C0C9', '--accent-hover': '#E0E4E8', '--accent-soft': '#252A30',
  '--border': '#30353B', '--border-strong': '#444B54',
  '--success': '#9EB1A5', '--warning': '#C6AE83', '--danger': '#C58E94',
  '--editor-background': '#090C10', '--shadow-soft': 'rgba(0, 0, 0, 0.28)',
};

test('dark mode uses the exact Graphite Metal tokens', () => {
  for (const [name, value] of Object.entries(GRAPHITE)) assert.equal(dark[name]?.toUpperCase(), value.toUpperCase(), name);
});

const saturation = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  return max === min ? 0 : (max - min) / (1 - Math.abs(2 * l - 1));
};

test('dark mode has no cyan, purple or other saturated colour', () => {
  const hexes = Object.values(dark).flatMap((v) => v.match(/#[0-9a-fA-F]{6}\b/g) ?? []);
  assert.ok(hexes.length > 20);
  for (const hex of hexes) assert.ok(saturation(hex) <= 0.4, `${hex} is too saturated for Graphite Metal`);
  const editor = read('src/app/components/monaco.ts');
  const graphite = editor.slice(editor.indexOf("'codelens-graphite'"), editor.indexOf('export const MONACO_LANGUAGE'));
  const editorHexes = [...graphite.matchAll(/'#?([0-9a-fA-F]{6})(?:[0-9a-fA-F]{2})?'/g)].map((m) => m[1]);
  assert.ok(editorHexes.length > 10);
  for (const hex of editorHexes) assert.ok(saturation(`#${hex}`) <= 0.4, `editor colour ${hex}`);
});

test('every token the dark theme sets also exists in light mode', () => {
  for (const name of Object.keys(dark)) assert.ok(name in light, `${name} missing from :root`);
  assert.equal(light['--background'], '#f7f9fc');
  assert.equal(light['--accent'], '#3557d5');
});

test('the theme is applied before first paint on both pages, and the browser colour follows it', () => {
  for (const page of ['index.html', 'app.html']) {
    const html = read(page);
    const script = html.indexOf("localStorage.getItem('codelens-theme')");
    assert.ok(script > 0, `${page} has the inline theme script`);
    assert.ok(script < html.indexOf('rel="stylesheet"'), `${page}: theme script runs before the stylesheets`);
  }
  assert.match(read('src/theme/theme.ts'), /dark: '#090A0C'/);
});

test('theme transitions respect reduced motion', () => {
  assert.match(css, /@media \(prefers-reduced-motion: no-preference\)\s*{\s*html\.theme-switching/);
});
