import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { GuideSearchPage } from './features/trip-create/GuideSearch';
import { guidePath } from './features/trip-create/guide-search';
import MobileNotices from './pwa/MobileNotices';
import { registerServiceWorker } from './pwa/register';
import { applyStoredTheme } from './lib/theme';
import './style.css';

applyStoredTheme();
registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {window.location.pathname === guidePath ? (
      <GuideSearchPage />
    ) : (
      <>
        <MobileNotices />
        <App />
      </>
    )}
  </React.StrictMode>,
);
