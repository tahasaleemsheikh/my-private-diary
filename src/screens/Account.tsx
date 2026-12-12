import { useCallback, useState, type FormEvent } from 'react';
import { AlertTriangle, Cloud, Crown, HardDrive, LogOut, RefreshCw, ShieldCheck, Smartphone, Trash2 } from 'lucide-react';
import { PasswordField, RecoveryKeyBox, recoveryKeyText } from '../components/PasswordField';
import { DeviceList } from '../components/sync/DeviceList';
import { PlanBadge, formatBytes } from '../components/sync/PlanBadge';
import { ReminderSettings } from '../components/sync/ReminderSettings';
import { SignInForm } from '../components/sync/SignInForm';
import { SyncIcon, syncStatusText, useNow } from '../components/sync/SyncBadge';
import { Field, Modal, Segmented, Spinner, TopBar, useConfirm, useToast } from '../components/ui';
import { WrongKeyError } from '../lib/crypto';
import { timeAgo } from '../lib/dates';
import { APP_NAME } from '../lib/defaults';
import { downloadBlob } from '../lib/files';
import { navigate } from '../lib/router';
import { errorMessage } from '../lib/sync/api';
import { SignInCancelled, isValidEmail } from '../lib/sync/account';
import { useSync } from '../lib/sync/SyncProvider';
import '../styles/account.css';

// ---------------------------------------------------------------------------
// Signed out

function Benefits() {
  return (
    <section className="card acc-hero">
      <div className="acc-hero-icon">
        <Cloud size={28} />
      </div>
      <h2>Your diary on every device</h2>
      <ul className="acc-benefits">
        <li>
          <Smartphone size={18} aria-hidden="true" /> Write on your phone, read on your PC. Changes sync by themselves.
        </li>
        <li>
          <ShieldCheck size={18} aria-hidden="true" /> End-to-end encrypted. The server only stores scrambled data and can't
          read anything.
        </li>
        <li>
          <HardDrive size={18} aria-hidden="true" /> Encrypted cloud backup, so a lost phone doesn't mean a lost diary.
        </li>
      </ul>
      <p className="small muted">Free for 14 days, no card needed. Your diary keeps working on this device either way.</p>
    </section>
  );
}

function CreateAccount({ onCreated }: { onCreated: (recoveryKey: string) => void }) {
  const sync = useSync();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = isValidEmail(email) && pw.length > 0 && understood;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      onCreated(await sync.signUp(email, pw));
    } catch (err) {
      setError(err instanceof WrongKeyError ? 'That is not your diary password.' : errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <form className="stack" onSubmit={submit}>
      <Field label="Email" hint="Only used to sign in. We never send newsletters.">
        <input
          className="input"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="off"
          spellCheck={false}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          disabled={busy}
        />
      </Field>
      <PasswordField
        label="Diary password"
        value={pw}
        onChange={setPw}
        autoComplete="current-password"
        disabled={busy}
        hint="The password you unlock this diary with. It becomes your account password."
      />
      <label className="lock-check acc-check">
        <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} disabled={busy} />
        <span>I understand nobody can reset my password without my recovery key</span>
      </label>
      {error && (
        <div className="field-error" role="alert">
          {error}
        </div>
      )}
      {busy ? (
        <Spinner label="Encrypting and creating your account…" />
      ) : (
        <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!valid}>
          Create account
        </button>
      )}
    </form>
  );
}

function SignIn() {
  const sync = useSync();
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(email: string, password: string) {
    setBusy(true);
    setError(null);
    try {
      const { combined } = await sync.signIn(email, password, () =>
        confirm({
          title: "Combine this device's diary with your account?",
          message:
            'Everything on this device will be added to your account and synced to your other devices. From now on, unlock this device with your account password.',
          confirmLabel: 'Combine',
        }),
      );
      toast(combined ? 'Combined. Syncing your diary…' : 'Signed in. Syncing…');
    } catch (err) {
      setBusy(false);
      if (err instanceof SignInCancelled) return;
      setError(errorMessage(err));
    }
  }

  return (
    <SignInForm
      onSubmit={(e, p) => void submit(e, p)}
      busy={busy}
      error={error}
      footer={<p className="small muted">After signing in, this device unlocks with your account password.</p>}
    />
  );
}

function NewRecoveryKey({ recoveryKey, onDone }: { recoveryKey: string; onDone: () => void }) {
  const toast = useToast();
  const [saved, setSaved] = useState(false);
  return (
    <section className="card stack">
      <div className="acc-hero-icon">
        <ShieldCheck size={28} />
      </div>
      <h2>Save your new recovery key</h2>
      <p className="muted">
        This key now works for your account and every device. Your old recovery key no longer works. Without your password
        or this key, nobody — not even us — can open your diary.
      </p>
      <RecoveryKeyBox
        recoveryKey={recoveryKey}
        onCopy={() =>
          navigator.clipboard
            .writeText(recoveryKey)
            .then(() => toast('Recovery key copied'))
            .catch(() => toast('Could not copy. Please write it down.', { tone: 'error' }))
        }
        onDownload={() =>
          downloadBlob(
            'my-diary-recovery-key.txt',
            new Blob([recoveryKeyText(recoveryKey, APP_NAME)], { type: 'text/plain' }),
          )
        }
      />
      <label className="lock-check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <span>I have saved my new recovery key</span>
      </label>
      <button className="btn btn-primary btn-lg btn-block" disabled={!saved} onClick={onDone}>
        Done
      </button>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Signed in

function SyncCard() {
  const sync = useSync();
  const now = useNow();
  const toast = useToast();
  const busy = sync.status === 'syncing';

  async function syncNow() {
    const res = await sync.syncNow();
    if (res) toast(res.changed ? `Synced · ${res.changed} change${res.changed === 1 ? '' : 's'}` : 'Everything is up to date');
  }

  return (
    <section className="card stack acc-sync" aria-label="Sync">
      <div className="row">
        <span className={'acc-status-icon sync-' + sync.status}>
          <SyncIcon status={sync.status} size={22} />
        </span>
        <div className="grow">
          <div className="acc-strong">{syncStatusText(sync, now)}</div>
          <div className="small muted">
            {sync.lastSyncAt ? `Last synced ${timeAgo(sync.lastSyncAt, now)}` : 'Not synced yet'}
          </div>
        </div>
        <button type="button" className="btn" onClick={() => void syncNow()} disabled={busy}>
          <RefreshCw size={16} className={busy ? 'sync-spin' : ''} aria-hidden="true" /> Sync now
        </button>
      </div>
      {sync.error && sync.status !== 'needs-premium' && (
        <div className="banner banner-danger" role="alert">
          <AlertTriangle size={18} aria-hidden="true" />
          <span>{sync.error}</span>
        </div>
      )}
      {sync.status === 'needs-premium' && (
        <div className="banner">
          <Crown size={18} aria-hidden="true" />
          <span>
            Your free trial has ended, so changes stay on this device for now. Nothing is lost.{' '}
            <a href="#/premium">Get Premium</a> to keep syncing.
          </span>
        </div>
      )}
      {sync.blobError === 'too_large' && (
        <div className="banner">
          <HardDrive size={18} aria-hidden="true" />
          <span>Your cloud storage is full, so some photos are only on this device.</span>
        </div>
      )}
    </section>
  );
}

function StorageMeter() {
  const { user } = useSync();
  if (!user || !user.storageLimit) return null;
  const pct = Math.min(100, (user.storageUsed / user.storageLimit) * 100);
  const cls = pct >= 100 ? ' over' : pct >= 80 ? ' warn' : '';
  return (
    <div className="acc-storage">
      <div className="row between small">
        <span className="muted">Cloud storage</span>
        <span className="num">
          {formatBytes(user.storageUsed)} of {formatBytes(user.storageLimit)}
        </span>
      </div>
      <div
        className={'meter' + cls}
        role="meter"
        aria-label="Cloud storage used"
        aria-valuemin={0}
        aria-valuemax={user.storageLimit}
        aria-valuenow={user.storageUsed}
      >
        <span style={{ width: `${Math.max(pct, user.storageUsed ? 1 : 0)}%` }} />
      </div>
    </div>
  );
}

function DeleteAccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const sync = useSync();
  const toast = useToast();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = useCallback(() => {
    if (busy) return;
    setPw('');
    setError(null);
    onClose();
  }, [busy, onClose]);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!pw || busy) return;
    setBusy(true);
    setError(null);
    try {
      await sync.deleteAccount(pw);
      toast('Account deleted. Your diary is still on this device.');
      setBusy(false);
      setPw('');
      onClose();
    } catch (err) {
      setBusy(false);
      setError(err instanceof WrongKeyError ? 'Wrong password.' : errorMessage(err));
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Delete account?"
      footer={
        <>
          <button className="btn" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn-danger" onClick={() => void submit()} disabled={!pw || busy}>
            {busy ? 'Deleting…' : 'Delete account'}
          </button>
        </>
      }
    >
      <form className="stack" onSubmit={submit}>
        <p className="muted">
          This deletes your account and everything stored on the sync server, on all devices' accounts. The diary on this
          device is kept. This can't be undone.
        </p>
        <PasswordField label="Password" value={pw} onChange={setPw} autoComplete="current-password" disabled={busy} />
        {error && (
          <div className="field-error" role="alert">
            {error}
          </div>
        )}
      </form>
    </Modal>
  );
}

function SignedIn() {
  const sync = useSync();
  const confirm = useConfirm();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const isPremium = sync.user?.plan === 'premium' && (sync.user.premiumUntil ?? 0) > Date.now();

  async function signOut() {
    const ok = await confirm({
      title: 'Sign out of this device?',
      message: 'Your diary stays on this device. It just stops syncing until you sign in again.',
      confirmLabel: 'Sign out',
    });
    if (!ok) return;
    try {
      await sync.signOut();
      toast('Signed out. Your diary is still here.');
    } catch (e) {
      toast(errorMessage(e), { tone: 'error' });
    }
  }

  return (
    <>
      <section className="card stack" aria-label="Account">
        <div className="row">
          <div className="grow">
            <div className="small muted">Signed in as</div>
            <div className="acc-strong acc-email truncate">{sync.email}</div>
          </div>
          <PlanBadge user={sync.user} />
        </div>
        <StorageMeter />
        {!isPremium && (
          <button type="button" className="btn btn-block" onClick={() => navigate('/premium')}>
            <Crown size={16} aria-hidden="true" /> {sync.user?.plan === 'trial' ? 'Keep Premium after the trial' : 'Get Premium'}
          </button>
        )}
      </section>

      <SyncCard />

      <section className="acc-section">
        <h2 className="section-title">Devices</h2>
        <DeviceList />
      </section>

      <section className="acc-section">
        <h2 className="section-title">Reminders</h2>
        <div className="list">
          <ReminderSettings />
        </div>
      </section>

      <section className="acc-section">
        <h2 className="section-title">Account</h2>
        <div className="list">
          <button type="button" className="list-row" onClick={() => void signOut()}>
            <span className="list-icon" aria-hidden="true">
              <LogOut size={20} />
            </span>
            <span className="grow acc-strong">Sign out of this device</span>
          </button>
          <button type="button" className="list-row acc-danger" onClick={() => setDeleting(true)}>
            <span className="list-icon" aria-hidden="true">
              <Trash2 size={20} />
            </span>
            <span className="grow acc-strong">Delete account</span>
          </button>
        </div>
      </section>

      <DeleteAccountModal open={deleting} onClose={() => setDeleting(false)} />
    </>
  );
}

// ---------------------------------------------------------------------------

export default function Account(_props: { parts: string[] }) {
  const sync = useSync();
  const [tab, setTab] = useState<'create' | 'signin'>('create');
  const [newKey, setNewKey] = useState<string | null>(null);
  const signedIn = sync.status !== 'signed-out';

  let body;
  if (!sync.ready) {
    body = <Spinner />;
  } else if (newKey) {
    body = <NewRecoveryKey recoveryKey={newKey} onDone={() => setNewKey(null)} />;
  } else if (signedIn) {
    body = <SignedIn />;
  } else {
    body = (
      <>
        <Benefits />
        {sync.error && (
          <div className="banner" role="alert">
            <AlertTriangle size={18} aria-hidden="true" />
            <span>{sync.error}</span>
          </div>
        )}
        <section className="card stack">
          <Segmented
            ariaLabel="Account"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'create', label: 'Create account' },
              { value: 'signin', label: 'Sign in' },
            ]}
          />
          {tab === 'create' ? <CreateAccount onCreated={setNewKey} /> : <SignIn />}
        </section>
      </>
    );
  }

  return (
    <div className="screen">
      <TopBar title="Account & sync" back="/settings" />
      <div className="content stack-lg acc-page">{body}</div>
    </div>
  );
}
