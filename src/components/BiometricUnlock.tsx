import { useEffect, useState } from 'react';
import { Fingerprint } from 'lucide-react';
import { Switch, useToast } from './ui';
import {
  bioErrorMessage,
  disableBiometric,
  enableBiometric,
  getBioSlot,
  isBiometricSupported,
  unlockWithBiometric,
} from '../lib/biometric';
import { renewPin } from '../lib/pin';
import { useDiary } from '../lib/store';
import '../styles/biometric.css';

/** Shown on the lock screen when fingerprint unlock is set up on this device. */
export function BiometricUnlockButton({ onError }: { onError?: (message: string) => void }) {
  const { status, getDb, openVault } = useDiary();
  const [available, setAvailable] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status !== 'locked') {
      setAvailable(false);
      return;
    }
    let alive = true;
    try {
      getBioSlot(getDb())
        .then((slot) => alive && setAvailable(!!slot))
        .catch(() => alive && setAvailable(false));
    } catch {
      setAvailable(false);
    }
    return () => {
      alive = false;
    };
  }, [status, getDb]);

  if (!available) return null;

  async function unlock() {
    setBusy(true);
    try {
      const vault = await unlockWithBiometric(getDb());
      await openVault(vault);
      await renewPin(getDb()).catch(() => {});
    } catch (e) {
      console.error(e);
      onError?.(bioErrorMessage(e));
      setBusy(false);
    }
  }

  return (
    <button type="button" className="btn btn-lg btn-block bio-btn" onClick={() => void unlock()} disabled={busy}>
      <Fingerprint size={22} aria-hidden="true" />
      {busy ? 'Checking…' : 'Unlock with fingerprint'}
    </button>
  );
}

/** A row for Settings → Security to turn fingerprint unlock on or off. */
export function BiometricSettings() {
  const { vault, getDb, settings } = useDiary();
  const toast = useToast();
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    void isBiometricSupported().then((s) => alive && setSupported(s));
    try {
      void getBioSlot(getDb()).then((slot) => alive && setEnabled(!!slot));
    } catch {
      /* database not ready */
    }
    return () => {
      alive = false;
    };
  }, [getDb]);

  // Hidden when this device can't do it, unless it is already on (so it can be turned off).
  if (!supported && !enabled) return null;

  async function toggle(on: boolean) {
    if (busy || !vault) return;
    setBusy(true);
    try {
      if (on) {
        await enableBiometric(vault, getDb(), { userName: settings.name });
        setEnabled(true);
        toast('Fingerprint unlock is on');
      } else {
        await disableBiometric(getDb());
        setEnabled(false);
        toast('Fingerprint unlock is off');
      }
    } catch (e) {
      console.error(e);
      toast(bioErrorMessage(e), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="list-row set-switch bio-row" aria-busy={busy}>
      <Switch
        label="Unlock with fingerprint"
        description="Use your fingerprint or face instead of typing your password on this device. Your password always works too."
        checked={enabled}
        onChange={(v) => void toggle(v)}
      />
    </div>
  );
}
