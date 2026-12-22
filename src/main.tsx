import {registerCatalogTools} from './lib/catalog-tools.ts';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { EmailActionPage } from './pages/EmailActionPage.tsx';
import { authActionPath } from './lib/auth-action-link.ts';
import './index.css';

window.addEventListener('vite:preloadError', event => {
  const error = (event as Event & { payload?: unknown }).payload;
  const message = error instanceof Error ? error.message : String(error);
  if (!/dynamically imported module|importing a module script|module script failed|unable to preload css/i.test(message)) return;
  if (navigator.onLine === false) return;
  // One refresh per minute per tab if a deployment replaces a browser's old route files.
  try {
    const key = 'thingly_route_reload_at';
    const now = Date.now();
    if (now - Number(sessionStorage.getItem(key) ?? 0) < 60000) return;
    sessionStorage.setItem(key, String(now));
    event.preventDefault();
    window.location.reload();
  } catch {
    // Let the error boundary offer a manual retry if storage is unavailable.
  }
});

const accountAction = window.location.pathname.replace(/\/+$/, '') === authActionPath;
if (!accountAction) registerCatalogTools();
createRoot(document.getElementById('root')!).render(accountAction ? <EmailActionPage /> : <App />);
