import { useEffect, useRef, useState } from 'react';
import { Delete, KeyRound } from 'lucide-react';
import { Modal, Spinner, Switch, useToast } from './ui';
import {
  DEFAULT_PIN_PERIOD,
  PIN_LENGTH,
  PIN_PERIODS,
  PinError,
  disablePin,
  enablePin,
  getPinStatus,
  pinProblem,
  periodLabel,
  setPinPeriod,
  unlockWithPin,
  type PinPeriod,
} from '../lib/pin';
import { useDiary } from '../lib/store';
import '../styles/pin.css';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/**
 * Four dots and a number pad. The real input is a (visually small) numeric password field, so
 * phone keyboards, hardware keyboards, password managers and screen readers all work.
 */
export function PinPad({
  label,
  onComplete,
  busy = false,
  error,
  resetKey = 0,
}: {
  label: string;
  onComplete: (pin: string) => void;
  busy?: boolean;
  error?: string | null;
  /** Change it to clear the dots (after a wrong PIN). */
  resetKey?: number;
}) {
  const [pin, setPin] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPin('');
    // On touch screens the pad is the keyboard; don't also pop up the phone's own keyboard.
    const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    if (!touch) inputRef.current?.focus({ preventScroll: true });
  }, [resetKey]);

  function update(next: string) {
    const clean = next.replace(/\D/g, '').slice(0, PIN_LENGTH);
    setPin(clean);
    if (clean.length === PIN_LENGTH) onComplete(clean);
  }

  return (
    <div className={'pin' + (error ? ' pin-has-error' : '')}>
      <label className="pin-label" htmlFor="pin-input">
        {label}
      </label>
      <input
        id="pin-input"
        ref={inputRef}
        className="pin-input"
        type="password"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        maxLength={PIN_LENGTH}
        value={pin}
        disabled={busy}
        onChange={(e) => update(e.target.value)}
        aria-describedby={error ? 'pin-error' : undefined}
        aria-invalid={!!error}
      />
      <div className="pin-dots" aria-hidden="true" onClick={() => inputRef.current?.focus()}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <span key={i} className={'pin-dot' + (i < pin.length ? ' filled' : '')} />
        ))}
      </div>
      <div className="pin-error" id="pin-error" role="alert">
        {error ?? ''}
      </div>
      {busy ? (
        <Spinner label="Unlocking…" />
      ) : (
        <div className="pin-pad">
          {KEYS.map((k) => (
            <button key={k} type="button" className="pin-key" onClick={() => update(pin + k)} tabIndex={-1}>
              {k}
            </button>
          ))}
          <span />
          <button type="button" className="pin-key" onClick={() => update(pin + '0')} tabIndex={-1}>
            0
          </button>
          <button
            type="button"
            className="pin-key pin-key-del"
            onClick={() => update(pin.slice(0, -1))}
            aria-label="Delete last digit"
            tabIndex={-1}
            disabled={!pin}
          >
            <Delete size={22} />
          </button>
        </div>
      )}
    </div>
  );
}

/** Lock screen: is PIN unlock ready on this device? null while checking. */
export function usePinReady(): { ready: boolean | null; expiredMessage: string | null } {
  const { getDb, status } = useDiary();
  const [state, setState] = useState<{ ready: boolean | null; expiredMessage: string | null }>({
    ready: null,
    expiredMessage: null,
  });
  useEffect(() => {
    let alive = true;
    getPinStatus(getDb())
      .then((s) => {
        if (!alive) return;
        setState({
          ready: s.enabled && !s.expired,
          expiredMessage:
            s.enabled && s.expired ? `For your safety, enter your password once every ${periodLabel(s.days ?? 7)}.` : null,
        });
      })
      .catch(() => alive && setState({ ready: false, expiredMessage: null }));
    return () => {
      alive = false;
    };
  }, [getDb, status]);
  return state;
}

/** The PIN part of the lock screen. Calls onFallback(message) when the password is needed. */
export function PinUnlock({ onFallback }: { onFallback: (message: string | null) => void }) {
  const { getDb, openVault } = useDiary();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  async function tryPin(pin: string) {
    setBusy(true);
    setError(null);
    try {
      const vault = await unlockWithPin(getDb(), pin);
      await openVault(vault);
    } catch (e) {
      setBusy(false);
      if (e instanceof PinError && e.code === 'wrong') {
        setError(e.message);
        setAttempt((n) => n + 1);
        if (navigator.vibrate) navigator.vibrate(120);
      } else {
        onFallback(e instanceof Error ? e.message : 'Use your password.');
      }
    }
  }

  return (
    <div className="stack">
      <PinPad label="Enter your PIN" onComplete={(p) => void tryPin(p)} busy={busy} error={error} resetKey={attempt} />
      <button type="button" className="btn btn-ghost btn-block" onClick={() => onFallback(null)} disabled={busy}>
        Use password instead
      </button>
    </div>
  );
}

/** Settings → Security: turn PIN unlock on/off, change it, and choose how often the password is asked. */
export function PinSettings() {
  const { vault, getDb } = useDiary();
  const toast = useToast();
  const [enabled, setEnabled] = useState(false);
  const [days, setDays] = useState<PinPeriod>(DEFAULT_PIN_PERIOD);
  const [setting, setSetting] = useState(false);

  useEffect(() => {
    let alive = true;
    void getPinStatus(getDb()).then((s) => {
      if (!alive) return;
      setEnabled(s.enabled);
      if (s.days) setDays(s.days);
    });
    return () => {
      alive = false;
    };
  }, [getDb]);

  async function turnOff() {
    await disablePin(getDb());
    setEnabled(false);
    toast('PIN unlock is off');
  }

  async function changePeriod(d: PinPeriod) {
    setDays(d);
    await setPinPeriod(getDb(), d);
    toast(`Password needed once every ${periodLabel(d)}`);
  }

  return (
    <>
      <div className="list-row set-switch">
        <Switch
          label="Unlock with PIN"
          description="A quick 4-digit PIN on this device. Your password is still needed now and then, and after 5 wrong PINs."
          checked={enabled}
          onChange={(on) => (on ? setSetting(true) : void turnOff())}
        />
      </div>
      {enabled && (
        <>
          <div className="list-row pin-row">
            <span className="grow">
              <span className="block">Ask for password every</span>
              <span className="block small muted">PIN is quicker; the password is stronger.</span>
            </span>
            <select
              className="select set-select"
              aria-label="Ask for password every"
              value={days}
              onChange={(e) => void changePeriod(Number(e.target.value) as PinPeriod)}
            >
              {PIN_PERIODS.map((d) => (
                <option key={d} value={d}>
                  {d === 1 ? 'Day' : d === 7 ? 'Week' : '30 days'}
                </option>
              ))}
            </select>
          </div>
          <button type="button" className="list-row" onClick={() => setSetting(true)}>
            <span className="list-icon" aria-hidden="true">
              <KeyRound size={20} />
            </span>
            <span className="grow">Change PIN</span>
          </button>
        </>
      )}
      <SetPinModal
        open={setting}
        onClose={() => setSetting(false)}
        onDone={() => {
          setSetting(false);
          setEnabled(true);
          toast(enabled ? 'PIN changed' : 'PIN unlock is on');
        }}
        days={days}
        vaultReady={!!vault}
      />
    </>
  );
}

function SetPinModal({
  open,
  onClose,
  onDone,
  days,
  vaultReady,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => void;
  days: PinPeriod;
  vaultReady: boolean;
}) {
  const { vault } = useDiary();
  const [first, setFirst] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!open) {
      setFirst(null);
      setError(null);
      setBusy(false);
    }
  }, [open]);

  async function complete(pin: string) {
    if (!first) {
      const problem = pinProblem(pin);
      if (problem) {
        setError(problem);
        setRound((n) => n + 1);
        return;
      }
      setError(null);
      setFirst(pin);
      setRound((n) => n + 1);
      return;
    }
    if (pin !== first) {
      setError("PINs don't match. Start again.");
      setFirst(null);
      setRound((n) => n + 1);
      return;
    }
    if (!vault || !vaultReady) return;
    setBusy(true);
    try {
      await enablePin(vault, pin, { days });
      onDone();
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Could not set the PIN.');
      setFirst(null);
      setRound((n) => n + 1);
    }
  }

  return (
    <Modal open={open} onClose={() => !busy && onClose()} title={first ? 'Confirm your PIN' : 'Choose a 4-digit PIN'}>
      <PinPad
        key={first ? 'confirm' : 'choose'}
        label={first ? 'Enter the same PIN again' : 'New PIN'}
        onComplete={(p) => void complete(p)}
        busy={busy}
        error={error}
        resetKey={round}
      />
      <p className="small muted pin-note">
        Avoid easy PINs like 1234 or your birth year. Only this device uses the PIN; other devices keep their own lock.
      </p>
    </Modal>
  );
}
