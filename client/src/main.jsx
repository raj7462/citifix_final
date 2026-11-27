import React from 'react';
import ReactDOM from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App';
import './styles/theme.css';

// Register the service worker; new releases activate automatically.
registerSW({
  immediate: true,
  onRegisteredSW(_url, registration) {
    if (registration) setInterval(() => navigator.onLine && registration.update(), 60 * 60 * 1000);
  },
});

// The previous version cached signed-in API responses; remove that cache.
globalThis.caches?.delete('cityfix-api-cache');

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
