// Renders the page to static HTML at build time, so it reads (and the design checks pass) without
// JavaScript; the client then hydrates the same markup (src/main.tsx).
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const htmlPath = resolve(root, 'dist/index.html');
const serverEntry = resolve(root, 'dist-ssr/entry-server.js');

const { render } = await import(pathToFileURL(serverEntry).href);
const template = readFileSync(htmlPath, 'utf8');
if (!template.includes('<!--app-->')) {
  console.error('prerender: dist/index.html has no <!--app--> marker');
  process.exit(1);
}
writeFileSync(htmlPath, template.replace('<!--app-->', render()));
rmSync(resolve(root, 'dist-ssr'), { recursive: true, force: true });
console.log('prerender: wrote dist/index.html');
