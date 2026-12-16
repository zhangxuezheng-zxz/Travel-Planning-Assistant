import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import MobileNotices from './pwa/MobileNotices';
import { registerServiceWorker } from './pwa/register';
import { applyStoredTheme } from './lib/theme';
import './style.css';

applyStoredTheme();
registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <MobileNotices />
    <App />
  </React.StrictMode>,
);
