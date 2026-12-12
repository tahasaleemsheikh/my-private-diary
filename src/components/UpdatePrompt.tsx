import { useRegisterSW } from 'virtual:pwa-register/react';

/** Asks before switching to a new version, so nothing being typed is lost. */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Check for a new version every hour while the app is open.
      if (reg) setInterval(() => void reg.update(), 60 * 60 * 1000);
    },
  });
  if (!needRefresh) return null;
  return (
    <div className="toasts" style={{ zIndex: 210 }}>
      <div className="toast">
        <span>A new version is ready.</span>
        <button className="toast-action" onClick={() => void updateServiceWorker(true)}>
          Update
        </button>
        <button className="toast-action" style={{ color: '#ccc' }} onClick={() => setNeedRefresh(false)}>
          Later
        </button>
      </div>
    </div>
  );
}
