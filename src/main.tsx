import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ConfirmProvider, ToastProvider } from './components/ui';
import { UpdatePrompt } from './components/UpdatePrompt';
import { captureInstallPrompt } from './lib/install';
import { DiaryProvider, applyStoredTheme } from './lib/store';
import './styles/base.css';

captureInstallPrompt();
applyStoredTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyStoredTheme);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DiaryProvider>
      <ToastProvider>
        <ConfirmProvider>
          <App />
          <UpdatePrompt />
        </ConfirmProvider>
      </ToastProvider>
    </DiaryProvider>
  </StrictMode>,
);
