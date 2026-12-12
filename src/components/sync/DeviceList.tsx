import { useCallback, useEffect, useState } from 'react';
import { Laptop, Smartphone } from 'lucide-react';
import type { SessionInfo } from '../../../shared/api';
import { timeAgo } from '../../lib/dates';
import { errorMessage } from '../../lib/sync/api';
import { useSync } from '../../lib/sync/SyncProvider';
import { Spinner, useConfirm, useToast } from '../ui';

/** Devices signed in to the account, with "Sign out" for the others. */
export function DeviceList() {
  const { listSessions, revokeSession, authedApi } = useSync();
  const confirm = useConfirm();
  const toast = useToast();
  const [sessions, setSessions] = useState<SessionInfo[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setSessions(await listSessions());
      setFailed(null);
    } catch (e) {
      setFailed(errorMessage(e));
    }
  }, [listSessions]);

  useEffect(() => {
    if (authedApi) void load();
  }, [authedApi, load]);

  async function revoke(s: SessionInfo) {
    const ok = await confirm({
      title: `Sign out ${s.deviceName}?`,
      message: 'That device keeps its diary but stops syncing until someone signs in again with your password.',
      confirmLabel: 'Sign out',
      danger: true,
    });
    if (!ok) return;
    try {
      await revokeSession(s.id);
      toast('Device signed out');
      await load();
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    }
  }

  if (failed) return <p className="small muted acc-pad">{failed}</p>;
  if (!sessions) return <Spinner />;

  return (
    <div className="list" role="list" aria-label="Signed-in devices">
      {sessions.map((s) => {
        const phone = /android|iphone|ipad/i.test(s.deviceName);
        return (
          <div className="list-row" role="listitem" key={s.id}>
            <span className="list-icon" aria-hidden="true">
              {phone ? <Smartphone size={20} /> : <Laptop size={20} />}
            </span>
            <span className="grow">
              <span className="block acc-strong">
                {s.deviceName}
                {s.current && <span className="acc-this"> · This device</span>}
              </span>
              <span className="small muted">Active {timeAgo(s.lastUsedAt)}</span>
            </span>
            {!s.current && (
              <button type="button" className="btn btn-sm" onClick={() => void revoke(s)}>
                Sign out
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
