import { defineConfig, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { securityHeaders } from './scripts/security-headers.mjs';

// Two pages. index.html is the landing page: React renders it to HTML at build time
// (scripts/prerender.mjs) and the design kit's scripts drive it, so the build drops its React entry
// and ships no React runtime. app.html is the React app (sign in, workspace, history).
function staticLanding(): Plugin {
  return {
    name: 'codelens-static-landing',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      handler: (html, ctx) =>
        ctx.path === '/index.html' ? html.replace(/\s*<script type="module" src="\/src\/main\.tsx"><\/script>/, '') : html,
    },
  };
}

// The app's routes are served app.html by the dev and preview servers (a production host needs
// the same rewrite: see README). Everything else, the landing page included, is served as usual.
const APP_ROUTES = ['/login', '/register', '/workspace', '/history'];
const isAppRoute = (url = '') => {
  const path = url.split('?')[0].split('#')[0];
  return APP_ROUTES.some((route) => path === route || path.startsWith(`${route}/`));
};
const rewriteAppRoutes: Connect.NextHandleFunction = (req, _res, next) => {
  if ((req.method === 'GET' || req.method === 'HEAD') && isAppRoute(req.url)) {
    const query = req.url?.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
    req.url = `/app.html${query}`;
  }
  next();
};
function appRoutes(): Plugin {
  return {
    name: 'codelens-app-routes',
    configureServer: (server) => void server.middlewares.use(rewriteAppRoutes),
    configurePreviewServer: (server) => void server.middlewares.use(rewriteAppRoutes),
  };
}

// The API runs separately (server/, port 4000 by default); the browser only ever talks to this origin.
const apiProxy = { '/api': { target: process.env.CODELENS_API_ORIGIN ?? 'http://localhost:4000', changeOrigin: false } };

// `vite preview` serves the built site with the same security headers a production host gets
// (scripts/security-headers.mjs), minus the HTTPS-only ones, so the CSP is exercised before deploying.
function previewSecurityHeaders(): Plugin {
  return {
    name: 'codelens-preview-security-headers',
    configurePreviewServer: (server) => {
      const headers = securityHeaders(fileURLToPath(new URL('./dist/', import.meta.url)), { https: false });
      server.middlewares.use((req, res, next) => {
        // the proxied API sets its own headers
        if (!req.url?.startsWith('/api')) for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
        next();
      });
    },
  };
}

export default defineConfig(({ isSsrBuild }) => ({
  plugins: [react(), tailwindcss(), staticLanding(), appRoutes(), previewSecurityHeaders()],
  server: { proxy: apiProxy },
  preview: { proxy: apiProxy },
  worker: { format: 'es' },
  build: {
    // the kit is served from /assets (public/assets, copied unedited by scripts/sync-kit.mjs),
    // so Vite's hashed output goes to /static
    assetsDir: 'static',
    modulePreload: { polyfill: false },
    // Monaco's core (~2.8 MB, ~730 kB gzipped) is one chunk, loaded only with the workspace route
    chunkSizeWarningLimit: 3000,
    // the server bundle only renders the landing page's HTML at build time
    copyPublicDir: !isSsrBuild,
    rollupOptions: isSsrBuild ? undefined : { input: { main: 'index.html', app: 'app.html' } },
  },
}));
