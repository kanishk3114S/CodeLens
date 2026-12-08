import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// The landing page is static: React renders it to HTML at build time (scripts/prerender.mjs) and the
// design kit's own scripts (nav sheet, tabs, motion, moments) drive it in the browser. The client
// entry only renders the page during development, so the build drops it and ships no React runtime.
function staticPage(): Plugin {
  return {
    name: 'codelens-static-page',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replace(/\s*<script type="module" src="\/src\/main\.tsx"><\/script>/, ''),
    },
  };
}

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), tailwindcss(), staticPage()],
  build: {
    // the kit is served from /assets (public/assets, copied unedited by scripts/sync-kit.mjs),
    // so Vite's hashed output goes to /static
    assetsDir: 'static',
    // the only module scripts are the kit's own: no preload polyfill to ship
    modulePreload: { polyfill: false },
    // the server bundle only renders HTML at build time: it needs no copy of public/
    copyPublicDir: !isSsrBuild,
  },
}));
