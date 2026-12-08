import { StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import App from './App';

// Development entry only. The production build prerenders this markup (scripts/prerender.mjs)
// and drops this script (vite.config.ts). The page commits synchronously here so that the design
// kit's scripts, which index.html runs right after this module, find it in place.
const container = document.getElementById('root');
if (!container) throw new Error('CodeLens: #root is missing from index.html');

const root = createRoot(container);
flushSync(() => {
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});
