import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, ArrowLeft, Cloud, Download, KeyRound, Lock, NotebookPen, ShieldCheck, Smartphone, WifiOff } from 'lucide-react';
import { BiometricUnlockButton } from '../components/BiometricUnlock';
import { PinUnlock, usePinReady } from '../components/PinLock';
import { PasswordField, RecoveryKeyBox, recoveryKeyText } from '../components/PasswordField';
import { SignInForm } from '../components/sync/SignInForm';
import { Field, Spinner, useToast } from '../components/ui';
import { WrongKeyError, isValidRecoveryKey } from '../lib/crypto';
import { greeting } from '../lib/dates';
import { APP_NAME } from '../lib/defaults';
import { downloadBlob, pickFile } from '../lib/files';
import { APK_URL, offerApk } from '../lib/install';
import { CURRENCIES, guessCurrency } from '../lib/money';
import { useDiary } from '../lib/store';
import { BackupFormatError, Vault, parseBackup } from '../lib/vault';
import { errorMessage } from '../lib/sync/api';
import { recoverEverywhere, signInNewDevice } from '../lib/sync/account';
import '../styles/lock.css';

const MIN_PASSWORD = 8;

function LockLayout({ children, onBack }: { children: ReactNode; onBack?: () => void }) {
  return (
    <div className="lock-page">
      <div className="lock-card">
        {onBack && (
          <button type="button" className="icon-btn lock-back" onClick={onBack} aria-label="Back">
            <ArrowLeft size={22} />
          </button>
        )}
        {children}
      </div>
      <p className="lock-foot tiny faint">
        <Lock size={12} /> Encrypted on this device · No account needed · No tracking
      </p>
    </div>
  );
}

function LockBrand({ icon, title, subtitle }: { icon?: ReactNode; title: string; subtitle?: ReactNode }) {
  return (
    <div className="lock-brand">
      <div className="lock-mark">{icon ?? <NotebookPen size={30} />}</div>
      <h1>{title}</h1>
      {subtitle && <p className="muted">{subtitle}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Welcome + setup

type SetupStep = 'intro' | 'password' | 'recovery' | 'personal' | 'signin';

function Welcome() {
  const { createVault, finishSetup, restoreBackup, getDb, openVault } = useDiary();
  const toast = useToast();
  const [step, setStep] = useState<SetupStep>('intro');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [saved, setSaved] = useState(false);
  const [name, setName] = useState('');
  const [currency, setCurrency] = useState(() => guessCurrency());
  const [signInError, setSignInError] = useState<string | null>(null);

  const tooShort = pw.length > 0 && pw.length < MIN_PASSWORD;
  const mismatch = pw2.length > 0 && pw !== pw2;
  const pwValid = pw.length >= MIN_PASSWORD && pw === pw2;

  async function create(e: FormEvent) {
    e.preventDefault();
    if (!pwValid || busy) return;
    setBusy(true);
    try {
      const key = await createVault(pw);
      setRecoveryKey(key);
      setPw('');
      setPw2('');
      setStep('recovery');
    } catch (err) {
      console.error(err);
      toast('Could not create the diary. ' + ((err as Error).message ?? ''), { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(recoveryKey);
      toast('Recovery key copied');
    } catch {
      toast('Could not copy. Please write it down.', { tone: 'error' });
    }
  }

  function downloadKey() {
    downloadBlob('my-diary-recovery-key.txt', new Blob([recoveryKeyText(recoveryKey, APP_NAME)], { type: 'text/plain' }));
  }

  async function start(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await finishSetup({ name: name.trim(), currency });
    } catch (err) {
      console.error(err);
      toast('Something went wrong. Please try again.', { tone: 'error' });
      setBusy(false);
    }
  }

  async function restore() {
    const [file] = await pickFile('.diary,application/json');
    if (!file) return;
    try {
      const backup = parseBackup(await file.text());
      await restoreBackup(backup);
      toast('Backup restored. Enter the password you used for that backup.', { duration: 6000 });
    } catch (err) {
      console.error(err);
      toast(err instanceof BackupFormatError ? 'That file is not a diary backup.' : 'Could not restore this backup.', {
        tone: 'error',
      });
    }
  }

  async function signIn(email: string, password: string) {
    setBusy(true);
    setSignInError(null);
    try {
      const db = getDb();
      const vault = await signInNewDevice(db, email, password);
      await openVault(vault);
      toast('Signed in. Your diary is syncing.');
    } catch (err) {
      console.error(err);
      // A half-created diary would block a second try: remove it if sign-in did not finish.
      try {
        const db = getDb();
        if (await Vault.hasVault(db)) await Vault.wipe(db);
      } catch {
        /* ignore */
      }
      setSignInError(errorMessage(err));
      setBusy(false);
    }
  }

  if (step === 'signin') {
    return (
      <LockLayout onBack={busy ? undefined : () => setStep('intro')}>
        <LockBrand
          icon={<Cloud size={28} />}
          title="Sign in"
          subtitle="Use the email and password of your sync account. Your diary downloads and is decrypted on this device."
        />
        <SignInForm
          onSubmit={(e, p) => void signIn(e, p)}
          busy={busy}
          error={signInError}
          busyLabel="Signing in and downloading your diary…"
        />
      </LockLayout>
    );
  }

  if (step === 'intro') {
    return (
      <LockLayout>
        <LockBrand title={APP_NAME} subtitle="Your diary, money and notes — encrypted on this device" />
        <ul className="lock-benefits">
          <li>
            <span className="lock-benefit-icon">
              <ShieldCheck size={20} />
            </span>
            <span>
              <strong>Private by design.</strong> Everything is locked with your password. Nobody else can read it.
            </span>
          </li>
          <li>
            <span className="lock-benefit-icon">
              <WifiOff size={20} />
            </span>
            <span>
              <strong>Works offline.</strong> No account and no internet needed.
            </span>
          </li>
          <li>
            <span className="lock-benefit-icon">
              <Smartphone size={20} />
            </span>
            <span>
              <strong>Phone and PC.</strong> Install it like an app on Android, Windows and more.
            </span>
          </li>
        </ul>
        <button className="btn btn-primary btn-lg btn-block" onClick={() => setStep('password')}>
          Get started
        </button>
        <button className="btn btn-ghost btn-block" onClick={() => setStep('signin')}>
          I already have an account
        </button>
        <button className="btn btn-ghost btn-block" onClick={() => void restore()}>
          Restore from a backup
        </button>
        {offerApk() && (
          <a className="btn btn-ghost btn-block" href={APK_URL} download="my-private-diary.apk">
            <Download size={18} aria-hidden="true" /> Get the Android app (APK)
          </a>
        )}
      </LockLayout>
    );
  }

  if (step === 'password') {
    return (
      <LockLayout onBack={busy ? undefined : () => setStep('intro')}>
        <LockBrand icon={<KeyRound size={28} />} title="Create a password" subtitle="You'll use it every time you open your diary." />
        <form className="stack" onSubmit={create}>
          <PasswordField
            label="Password"
            value={pw}
            onChange={setPw}
            autoComplete="new-password"
            autoFocus
            showStrength
            error={tooShort ? `Use at least ${MIN_PASSWORD} characters.` : null}
            hint={`At least ${MIN_PASSWORD} characters. A short sentence is easy to remember and hard to guess.`}
          />
          <PasswordField
            label="Confirm password"
            value={pw2}
            onChange={setPw2}
            autoComplete="new-password"
            error={mismatch ? "Passwords don't match." : null}
          />
          <div className="banner">
            <AlertTriangle size={18} className="banner-icon" />
            <span>
              There is no "forgot password" email. If you forget it, only your <strong>recovery key</strong> (next step) can
              open your diary.
            </span>
          </div>
          {busy ? (
            <Spinner label="Encrypting…" />
          ) : (
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!pwValid}>
              Create diary
            </button>
          )}
        </form>
      </LockLayout>
    );
  }

  if (step === 'recovery') {
    return (
      <LockLayout>
        <LockBrand
          icon={<ShieldCheck size={28} />}
          title="Save your recovery key"
          subtitle="If you ever forget your password, this key is the only way back in. Write it down or save it somewhere safe."
        />
        <RecoveryKeyBox recoveryKey={recoveryKey} onCopy={() => void copyKey()} onDownload={downloadKey} />
        <label className="lock-check">
          <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
          <span>I have saved my recovery key</span>
        </label>
        <button className="btn btn-primary btn-lg btn-block" disabled={!saved} onClick={() => setStep('personal')}>
          Continue
        </button>
      </LockLayout>
    );
  }

  return (
    <LockLayout>
      <LockBrand title="Make it yours" subtitle="You can change these any time in Settings." />
      <form className="stack" onSubmit={start}>
        <Field label="Your name">
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="given-name"
            maxLength={40}
            placeholder="Optional — used to greet you"
          />
        </Field>
        <Field label="Currency">
          <select className="select" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            {CURRENCIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} — {c.name}
              </option>
            ))}
          </select>
        </Field>
        {busy ? (
          <Spinner label="Opening your diary…" />
        ) : (
          <button type="submit" className="btn btn-primary btn-lg btn-block">
            Start writing
          </button>
        )}
      </form>
    </LockLayout>
  );
}

// ---------------------------------------------------------------------------
// Unlock + recover

function Unlock() {
  const { unlock, getDb, openVault } = useDiary();
  const toast = useToast();
  const [mode, setMode] = useState<'unlock' | 'recover'>('unlock');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const pinState = usePinReady();
  const [usePassword, setUsePassword] = useState(false);

  const [rk, setRk] = useState('');
  const [npw, setNpw] = useState('');
  const [npw2, setNpw2] = useState('');

  useEffect(() => {
    setError(null);
  }, [mode]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pw || busy) return;
    setBusy(true);
    setError(null);
    try {
      await unlock(pw);
    } catch (err) {
      setBusy(false);
      if (err instanceof WrongKeyError) {
        setError('Wrong password. Try again.');
        setShake(true);
        setPw('');
        setTimeout(() => inputRef.current?.focus(), 0);
      } else {
        console.error(err);
        setError('Could not open the diary. ' + ((err as Error).message ?? ''));
      }
    }
  }

  const nTooShort = npw.length > 0 && npw.length < MIN_PASSWORD;
  const nMismatch = npw2.length > 0 && npw !== npw2;
  const canReset = rk.trim().length > 0 && npw.length >= MIN_PASSWORD && npw === npw2;

  async function submitRecover(e: FormEvent) {
    e.preventDefault();
    if (!canReset || busy) return;
    if (!isValidRecoveryKey(rk)) {
      setError('That recovery key is not correct.');
      setShake(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { vault, accountUpdated, accountError } = await recoverEverywhere(getDb(), rk, npw);
      await openVault(vault);
      if (accountError) {
        toast('Password reset on this device. Your sync account still has the old password: ' + errorMessage(accountError), {
          duration: 8000,
        });
      } else {
        toast(accountUpdated ? 'Password reset here and on your account. Welcome back!' : 'Password reset. Welcome back!');
      }
    } catch (err) {
      setBusy(false);
      if (!(err instanceof WrongKeyError)) console.error(err);
      setError('That recovery key is not correct.');
      setShake(true);
    }
  }

  if (mode === 'recover') {
    return (
      <LockLayout onBack={busy ? undefined : () => setMode('unlock')}>
        <LockBrand
          icon={<KeyRound size={28} />}
          title="Reset your password"
          subtitle="Enter the recovery key you saved when you created your diary, then choose a new password."
        />
        <form className={'stack' + (shake ? ' shake' : '')} onSubmit={submitRecover} onAnimationEnd={() => setShake(false)}>
          <Field label="Recovery key">
            <input
              className="input rk-input"
              value={rk}
              onChange={(e) => setRk(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
              autoFocus
            />
          </Field>
          <PasswordField
            label="New password"
            value={npw}
            onChange={setNpw}
            autoComplete="new-password"
            showStrength
            error={nTooShort ? `Use at least ${MIN_PASSWORD} characters.` : null}
          />
          <PasswordField
            label="Confirm new password"
            value={npw2}
            onChange={setNpw2}
            autoComplete="new-password"
            error={nMismatch ? "Passwords don't match." : null}
          />
          {error && (
            <div className="field-error lock-error" role="alert">
              {error}
            </div>
          )}
          {busy ? (
            <Spinner label="Checking…" />
          ) : (
            <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!canReset}>
              Reset password
            </button>
          )}
        </form>
      </LockLayout>
    );
  }

  if (!usePassword && pinState.ready !== false) {
    return (
      <LockLayout>
        <LockBrand icon={<Lock size={28} />} title={greeting()} subtitle="Your diary is locked." />
        {pinState.ready && (
          <>
            <PinUnlock
              onFallback={(message) => {
                setUsePassword(true);
                setError(message);
              }}
            />
            <BiometricUnlockButton onError={setError} />
          </>
        )}
      </LockLayout>
    );
  }

  return (
    <LockLayout>
      <LockBrand icon={<Lock size={28} />} title={greeting()} subtitle="Your diary is locked." />
      {pinState.expiredMessage && !error && (
        <div className="banner" role="status">
          <span>{pinState.expiredMessage}</span>
        </div>
      )}
      <form className={'stack' + (shake ? ' shake' : '')} onSubmit={submit} onAnimationEnd={() => setShake(false)}>
        <PasswordField
          label="Password"
          value={pw}
          onChange={(v) => {
            setPw(v);
            if (error) setError(null);
          }}
          autoComplete="current-password"
          autoFocus
          disabled={busy}
          inputRef={inputRef}
        />
        {error && (
          <div className="field-error lock-error" role="alert">
            {error}
          </div>
        )}
        {busy ? (
          <Spinner label="Unlocking…" />
        ) : (
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!pw}>
            Unlock
          </button>
        )}
        {!busy && <BiometricUnlockButton onError={setError} />}
        <button type="button" className="btn btn-ghost btn-block" onClick={() => setMode('recover')} disabled={busy}>
          Forgot password?
        </button>
      </form>
    </LockLayout>
  );
}

// ---------------------------------------------------------------------------

export default function LockScreen() {
  const { status, error } = useDiary();
  if (status === 'error') {
    return (
      <LockLayout>
        <LockBrand icon={<AlertTriangle size={28} />} title="Can't open the diary" />
        <div className="banner banner-danger" role="alert">
          <span>{error ?? 'Something went wrong.'}</span>
        </div>
        <button className="btn btn-block" onClick={() => location.reload()}>
          Try again
        </button>
      </LockLayout>
    );
  }
  if (status === 'welcome') return <Welcome />;
  return <Unlock />;
}
