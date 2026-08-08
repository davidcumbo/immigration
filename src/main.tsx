import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

// Note: no QueryClientProvider here. App.tsx wraps its entire tree in
// <QueryProvider> (src/components/QueryProvider.tsx), which is the actual
// client used everywhere (persisted to localStorage, 10min staleTime — see
// src/lib/queryClient.ts). A second, differently-configured QueryClient used
// to be created and provided here too, but since it wrapped <App/> from the
// outside, QueryProvider's inner one always shadowed it for every component
// in the tree — it was created on every load and never actually used by
// anything. Removed rather than left as dead weight.

// Set the theme attribute before the first paint to avoid a flash of the wrong theme.
document.documentElement.dataset.theme = localStorage.getItem('theme') || 'dark';

// English is the principal language — ensure it's set before render
const storedLanguage = localStorage.getItem('language');
if (!storedLanguage || !['en', 'pt', 'fr', 'es'].includes(storedLanguage)) {
  localStorage.setItem('language', 'en');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
);
