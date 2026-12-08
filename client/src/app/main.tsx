import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { initTheme } from '../theme/theme';
import App from './App';
import { AuthProvider } from './auth';

initTheme();

const container = document.getElementById('app');
if (!container) throw new Error('CodeLens: #app is missing from app.html');

createRoot(container).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
