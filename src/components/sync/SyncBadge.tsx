import { useEffect, useState } from 'react';
import { AlertTriangle, Cloud, CloudOff, Crown, RefreshCw } from 'lucide-react';
import { timeAgo } from '../../lib/dates';
import { useSync, type SyncContextValue } from '../../lib/sync/SyncProvider';
import '../../styles/account.css';

/** One short line describing sync, e.g. "Synced 2 min ago". */
export function syncStatusText(s: Pick<SyncContextValue, 'status' | 'lastSyncAt'>, now = Date.now()): string {
  switch (s.status) {
    case 'signed-out':
      return 'Sync is off';
    case 'syncing':
      return 'Syncing…';
    case 'offline':
      return 'Offline';
    case 'error':
      return 'Sync problem';
    case 'needs-premium':
      return 'Sync paused';
    case 'idle':
      return s.lastSyncAt ? `Synced ${timeAgo(s.lastSyncAt, now)}` : 'Signed in';
  }
}

/** Re-renders every 30 s so "x min ago" stays fresh. */
export function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function SyncIcon({ status, size = 18 }: { status: SyncContextValue['status']; size?: number }) {
  if (status === 'syncing') return <RefreshCw size={size} className="sync-spin" aria-hidden="true" />;
  if (status === 'signed-out' || status === 'offline') return <CloudOff size={size} aria-hidden="true" />;
  if (status === 'error') return <AlertTriangle size={size} aria-hidden="true" />;
  if (status === 'needs-premium') return <Crown size={size} aria-hidden="true" />;
  return <Cloud size={size} aria-hidden="true" />;
}

/** Small sync status indicator (sidebar on desktop, More screen on phones). */
export function SyncBadge() {
  const sync = useSync();
  const now = useNow();
  const text = syncStatusText(sync, now);
  return (
    <a
      href="#/account"
      className={'nav-link sync-badge sync-' + sync.status}
      title={sync.error ?? text}
      aria-label={'Account & sync: ' + text}
    >
      <SyncIcon status={sync.status} size={20} />
      <span className="truncate">{text}</span>
    </a>
  );
}
