import { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import App from './App';

/** Renders the landing page to an HTML string; scripts/prerender.mjs writes it into dist/index.html. */
export function render(): string {
  return renderToString(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
