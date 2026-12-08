// Copies the parts of the design-taste-frontend kit this page loads into public/assets, byte for byte.
// The kit is never edited: the skill's finish gate compares every loaded kit file with the skill's own copy.
// Run again after updating the skill: npm run sync-kit
import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const kit = resolve(here, '../../.agents/skills/design-taste-frontend/assets');
const out = resolve(here, '../public/assets');

if (!existsSync(kit)) {
  console.error(`sync-kit: the skill's assets were not found at ${kit}`);
  process.exit(1);
}

// Only what the page links or what the kit's own modules import at runtime.
const parts = [
  'system.css',
  'system.js',
  'ui', // cards.css, base.css, ui.js and the fragments ui.js loads on demand
  'motion/motion.css',
  'motion/motion.js',
  'backgrounds/backgrounds.css',
  'backgrounds/backgrounds.js',
  'layout/layout.css',
  'layout/layout.js',
  'icons/icon.css',
  'moments/moments.js',
  'moments/lib.js',
  'moments/index.json',
  'moments/line-carries-colour/moment.js',
  'moments/line-carries-colour/moment.css',
  'moments/line-carries-colour/meta.json',
];

rmSync(out, { recursive: true, force: true });
for (const part of parts) {
  const from = join(kit, part);
  if (!existsSync(from)) {
    console.error(`sync-kit: missing kit file ${part}`);
    process.exit(1);
  }
  const to = join(out, part);
  mkdirSync(dirname(to), { recursive: true });
  cpSync(from, to, { recursive: true, filter: (src) => !/[\\/]_lab([\\/]|$)/.test(src) });
}
console.log(`sync-kit: copied ${parts.length} kit parts to public/assets`);
