import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ConfirmProvider, ToastProvider } from './components/ui';
import { UpdatePrompt } from './components/UpdatePrompt';
import { captureInstallPrompt } from './lib/install';
import { captureShare } from './lib/share';
import { DiaryProvider, applyStoredTheme } from './lib/store';
import { SyncProvider } from './lib/sync/SyncProvider';
import './styles/base.css';

captureShare();
captureInstallPrompt();
applyStoredTheme();
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyStoredTheme);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <DiaryProvider>
      <SyncProvider>
        <ToastProvider>
          <ConfirmProvider>
            <App />
            <UpdatePrompt />
          </ConfirmProvider>
        </ToastProvider>
      </SyncProvider>
    </DiaryProvider>
  </StrictMode>,
);
