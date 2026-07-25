import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      retry: 1,
    },
  },
});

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
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
);
