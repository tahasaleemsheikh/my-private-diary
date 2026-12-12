import type { UserInfo } from '../../../shared/api';
import type { Vault } from '../vault';

/** Name of the encrypted value (beside the diary) that holds the sync session. */
export const SESSION_SECRET = 'sync';

export interface SyncSession {
  email: string;
  token: string;
  userId: string;
  /** Server sequence number of the last change pulled. */
  cursor: number;
  lastSyncAt: number | null;
  user: UserInfo | null;
}

export function loadSession(vault: Vault): Promise<SyncSession | null> {
  return vault.getSecret<SyncSession>(SESSION_SECRET);
}

export function saveSession(vault: Vault, s: SyncSession): Promise<void> {
  return vault.setSecret(SESSION_SECRET, s);
}

export function clearSession(vault: Vault): Promise<void> {
  return vault.deleteSecret(SESSION_SECRET);
}
