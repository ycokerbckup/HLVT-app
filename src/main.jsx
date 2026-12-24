import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { AuthProvider } from './auth';
import App from './App';
import '@fontsource-variable/bricolage-grotesque/opsz.css';
import '@fontsource-variable/hanken-grotesk/wght.css';
import './styles.css';
import { applyTheme } from './theme';
import { initNative, isNative } from './native';
import { registerSW } from 'virtual:pwa-register';

applyTheme();
initNative();
// Home Screen apps are resumed, not reloaded, so ask for a new version every time the app comes to the front.
// Store apps update through the stores, so the service worker only runs in the browser / Home Screen app.
if (!isNative) registerSW({
  immediate: true,
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    const check = () => { if (!document.hidden) reg.update().catch(() => {}); };
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    setInterval(check, 15 * 60 * 1000);
  },
});
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme());

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>
);
