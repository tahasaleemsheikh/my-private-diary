import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  KeyRound,
  Lock,
  Plus,
  Printer,
  Repeat,
  ShieldCheck,
  Smartphone,
  Tags,
  Target,
  Trash2,
  Upload,
} from 'lucide-react';
import { Cloud, Crown, Landmark, PiggyBank } from 'lucide-react';
import { BiometricSettings } from '../components/BiometricUnlock';
import { PasswordField, RecoveryKeyBox, recoveryKeyText } from '../components/PasswordField';
import { EmptyState, Field, Modal, Segmented, Spinner, Switch, TopBar, useConfirm, useToast } from '../components/ui';
import { WrongKeyError } from '../lib/crypto';
import { todayStr } from '../lib/dates';
import { APP_NAME, APP_VERSION, DEFAULT_JOURNAL_ID, JOURNAL_COLORS, newId } from '../lib/defaults';
import { downloadBlob, entriesToMarkdown, expensesToCsv, pickFile, shareOrDownload } from '../lib/files';
import { useInstallPrompt } from '../lib/install';
import { CURRENCIES, formatMoney, parseAmount, toInputString } from '../lib/money';
import { navigate } from '../lib/router';
import { useDiary } from '../lib/store';
import { errorMessage, isApiError } from '../lib/sync/api';
import { useSync } from '../lib/sync/SyncProvider';
import type { Accent, Category, Journal, MoneyType, Settings as SettingsT } from '../lib/types';
import { BackupFormatError, parseBackup, type BackupFile } from '../lib/vault';
import '../styles/settings.css';

const MIN_PASSWORD = 8;

const ACCENTS: { value: Accent; label: string; color: string }[] = [
  { value: 'indigo', label: 'Indigo', color: '#4f46e5' },
  { value: 'teal', label: 'Teal', color: '#0f766e' },
  { value: 'rose', label: 'Rose', color: '#be123c' },
  { value: 'amber', label: 'Amber', color: '#b45309' },
  { value: 'violet', label: 'Violet', color: '#7c3aed' },
  { value: 'slate', label: 'Slate', color: '#334155' },
];

const AUTO_LOCK = [
  { value: 0, label: 'When I leave the app' },
  { value: 1, label: 'After 1 minute' },
  { value: 5, label: 'After 5 minutes' },
  { value: 15, label: 'After 15 minutes' },
  { value: 30, label: 'After 30 minutes' },
];

const EMOJI_PICKS = [
  '🍔', '☕', '🍕', '🛒', '🚗', '⛽', '🚌', '💡', '🏠', '📱', '🛍️', '👕', '💊', '🏋️', '📚', '🎬',
  '🎮', '👪', '👶', '🐾', '🎁', '✈️', '💇', '🔧', '🧾', '💳', '🏦', '💼', '💻', '💰', '📈', '📦',
];

// ---------------------------------------------------------------------------
// Small building blocks

function Section({ title, children, footer }: { title: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="set-section" aria-label={title}>
      <h2 className="section-title">{title}</h2>
      <div className="list">{children}</div>
      {footer && <p className="set-foot small faint">{footer}</p>}
    </section>
  );
}

function NavRow({
  icon,
  label,
  description,
  value,
  onClick,
  danger,
}: {
  icon: ReactNode;
  label: string;
  description?: ReactNode;
  value?: ReactNode;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button type="button" className={'list-row set-nav' + (danger ? ' set-danger' : '')} onClick={onClick}>
      <span className="list-icon">{icon}</span>
      <span className="grow">
        <span className="set-label">{label}</span>
        {description && <span className="small muted block">{description}</span>}
      </span>
      {value !== undefined && <span className="set-value muted small">{value}</span>}
      <ChevronRight size={18} className="faint" aria-hidden="true" />
    </button>
  );
}

function ControlRow({ label, description, children }: { label: string; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="list-row set-control">
      <span className="grow set-control-text">
        <span className="set-label">{label}</span>
        {description && <span className="small muted block">{description}</span>}
      </span>
      <div className="set-control-input">{children}</div>
    </div>
  );
}

/** Money input that saves when you leave the field. Empty = no amount. */
function AmountInput({
  value,
  currency,
  onCommit,
  label,
  placeholder,
  className,
}: {
  value: number | null | undefined;
  currency: string;
  onCommit: (v: number | null) => void;
  label: string;
  placeholder: string;
  className?: string;
}) {
  const toast = useToast();
  const [text, setText] = useState(value ? toInputString(value, currency) : '');
  useEffect(() => setText(value ? toInputString(value, currency) : ''), [value, currency]);
  const commit = () => {
    const t = text.trim();
    if (!t) {
      if (value) onCommit(null);
      return;
    }
    const v = parseAmount(t, currency);
    if (v === null) {
      toast('Please enter a valid amount.', { tone: 'error' });
      setText(value ? toInputString(value, currency) : '');
      return;
    }
    if (v !== value) onCommit(v);
  };
  return (
    <input
      className={'input set-amount ' + (className ?? '')}
      inputMode="decimal"
      aria-label={label}
      placeholder={placeholder}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
    />
  );
}

// ---------------------------------------------------------------------------
// Modals

function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { vault } = useDiary();
  const sync = useSync();
  const toast = useToast();
  const [cur, setCur] = useState('');
  const [n1, setN1] = useState('');
  const [n2, setN2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = useCallback(() => {
    if (busy) return;
    setCur('');
    setN1('');
    setN2('');
    setError(null);
    onClose();
  }, [busy, onClose]);

  const tooShort = n1.length > 0 && n1.length < MIN_PASSWORD;
  const mismatch = n2.length > 0 && n1 !== n2;
  const valid = cur.length > 0 && n1.length >= MIN_PASSWORD && n1 === n2;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid || busy || !vault) return;
    setBusy(true);
    setError(null);
    try {
      await sync.changePassword(cur, n1);
      setBusy(false);
      setCur('');
      setN1('');
      setN2('');
      onClose();
      toast('Password changed');
    } catch (err) {
      setBusy(false);
      if (err instanceof WrongKeyError) setError('Current password is wrong.');
      else {
        console.error(err);
        setError(isApiError(err) ? errorMessage(err) : 'Could not change the password.');
      }
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Change password"
      footer={
        busy ? (
          <Spinner label="Encrypting…" />
        ) : (
          <>
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
            <button type="submit" form="change-pw-form" className="btn btn-primary" disabled={!valid}>
              Change password
            </button>
          </>
        )
      }
    >
      <form id="change-pw-form" className="stack" onSubmit={submit}>
        <PasswordField label="Current password" value={cur} onChange={setCur} autoComplete="current-password" />
        <PasswordField
          label="New password"
          value={n1}
          onChange={setN1}
          autoComplete="new-password"
          showStrength
          error={tooShort ? `Use at least ${MIN_PASSWORD} characters.` : null}
        />
        <PasswordField
          label="Confirm new password"
          value={n2}
          onChange={setN2}
          autoComplete="new-password"
          error={mismatch ? "Passwords don't match." : null}
        />
        {error && (
          <div className="field-error" role="alert">
            {error}
          </div>
        )}
        <p className="small muted">Your recovery key keeps working. Backups made before today still need the old password.</p>
      </form>
    </Modal>
  );
}

function RecoveryKeyModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { vault } = useDiary();
  const sync = useSync();
  const toast = useToast();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState('');

  const close = useCallback(() => {
    if (busy) return;
    setPw('');
    setKey('');
    setError(null);
    onClose();
  }, [busy, onClose]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!pw || busy || !vault) return;
    setBusy(true);
    setError(null);
    try {
      setKey(await sync.resetRecoveryKey(pw));
      setPw('');
    } catch (err) {
      if (err instanceof WrongKeyError) setError('Wrong password.');
      else {
        console.error(err);
        setError(isApiError(err) ? errorMessage(err) : 'Could not create a new recovery key.');
      }
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(key);
      toast('Recovery key copied');
    } catch {
      toast('Could not copy. Please write it down.', { tone: 'error' });
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="New recovery key"
      footer={
        key ? (
          <button type="button" className="btn btn-primary" onClick={close}>
            Done
          </button>
        ) : busy ? (
          <Spinner label="Working…" />
        ) : (
          <>
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
            <button type="submit" form="new-rk-form" className="btn btn-primary" disabled={!pw}>
              Create new key
            </button>
          </>
        )
      }
    >
      {key ? (
        <div className="stack">
          <p className="muted">Save this new key somewhere safe.</p>
          <RecoveryKeyBox
            recoveryKey={key}
            onCopy={() => void copy()}
            onDownload={() =>
              downloadBlob('my-diary-recovery-key.txt', new Blob([recoveryKeyText(key, APP_NAME)], { type: 'text/plain' }))
            }
          />
          <div className="banner">
            <AlertTriangle size={18} className="set-banner-icon" />
            <span>Your old recovery key no longer works.</span>
          </div>
        </div>
      ) : (
        <form id="new-rk-form" className="stack" onSubmit={submit}>
          <p className="muted">
            Lost your recovery key? Make a new one. The old key will stop working. Enter your password to continue.
          </p>
          <PasswordField label="Password" value={pw} onChange={setPw} autoComplete="current-password" error={error} />
        </form>
      )}
    </Modal>
  );
}

function MergeModal({ file, onClose }: { file: BackupFile | null; onClose: () => void }) {
  const { mergeBackup } = useDiary();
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!file || !pw || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await mergeBackup(file, pw);
      setBusy(false);
      setPw('');
      onClose();
      toast(`Backup imported: ${r.added} added, ${r.updated} updated.`);
    } catch (err) {
      setBusy(false);
      if (err instanceof WrongKeyError) setError('Wrong password for this backup.');
      else {
        console.error(err);
        setError('Could not import this backup.');
      }
    }
  }

  const exported = file ? new Date(file.exportedAt).toLocaleString() : '';
  return (
    <Modal
      open={!!file}
      onClose={close}
      title="Import a backup"
      footer={
        busy ? (
          <Spinner label="Importing…" />
        ) : (
          <>
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
            <button type="submit" form="merge-form" className="btn btn-primary" disabled={!pw}>
              Import
            </button>
          </>
        )
      }
    >
      <form id="merge-form" className="stack" onSubmit={submit}>
        <p className="muted">
          Backup from <strong>{exported}</strong>. Items from the backup are added to your diary; when both have the same item,
          the newest version is kept. Nothing is lost.
        </p>
        <PasswordField
          label="Backup password"
          value={pw}
          onChange={setPw}
          autoComplete="off"
          hint="The password you used when this backup was made."
          error={error}
        />
      </form>
    </Modal>
  );
}

function DeleteAllModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { wipeEverything } = useDiary();
  const toast = useToast();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const close = useCallback(() => {
    if (busy) return;
    setText('');
    onClose();
  }, [busy, onClose]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (text !== 'DELETE' || busy) return;
    setBusy(true);
    try {
      await wipeEverything();
      toast('Everything was deleted from this device.');
    } catch (err) {
      console.error(err);
      setBusy(false);
      toast('Could not delete. Please try again.', { tone: 'error' });
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="Delete everything?"
      footer={
        busy ? (
          <Spinner label="Deleting…" />
        ) : (
          <>
            <button type="button" className="btn" onClick={close}>
              Cancel
            </button>
            <button type="submit" form="delete-all-form" className="btn btn-danger" disabled={text !== 'DELETE'}>
              Delete everything
            </button>
          </>
        )
      }
    >
      <form id="delete-all-form" className="stack" onSubmit={submit}>
        <div className="banner banner-danger">
          <AlertTriangle size={18} className="set-banner-icon" />
          <span>
            This permanently deletes your diary, expenses, notes and photos <strong>on this device</strong>. It cannot be
            undone. Make a backup first if you might want them later.
          </span>
        </div>
        <Field label="Type DELETE to confirm">
          <input
            className="input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
          />
        </Field>
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// Main settings page

function NameField() {
  const { settings, updateSettings } = useDiary();
  const [name, setName] = useState(settings.name);
  useEffect(() => setName(settings.name), [settings.name]);
  const commit = () => {
    const n = name.trim();
    if (n !== settings.name) void updateSettings({ name: n });
  };
  return (
    <div className="list-row set-field">
      <Field label="Your name">
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          maxLength={40}
          placeholder="Used to greet you on Home"
          autoComplete="given-name"
        />
      </Field>
    </div>
  );
}

function InstallRow() {
  const { canInstall, installed, install } = useInstallPrompt();
  const toast = useToast();
  if (installed) {
    return (
      <div className="list-row">
        <span className="list-icon set-ok">
          <Check size={20} />
        </span>
        <span className="grow">
          <span className="set-label">Installed</span>
          <span className="small muted block">You're using the installed app.</span>
        </span>
      </div>
    );
  }
  if (canInstall) {
    return (
      <NavRow
        icon={<Smartphone size={20} />}
        label="Install app"
        description="Add it to your home screen or Start menu. Works offline."
        onClick={() =>
          void install().then((ok) => ok && toast('Installed! Open it from your home screen.'))
        }
      />
    );
  }
  return (
    <div className="list-row set-install-help">
      <span className="list-icon">
        <Smartphone size={20} />
      </span>
      <span className="grow small">
        <span className="set-label">Install app</span>
        <span className="muted block">
          <strong>Android:</strong> open this page in Chrome, tap the ⋮ menu, then <em>Install app</em> or{' '}
          <em>Add to Home screen</em>.
        </span>
        <span className="muted block">
          <strong>PC:</strong> in Chrome or Edge, click the install icon at the right of the address bar.
        </span>
      </span>
    </div>
  );
}

function MainSettings() {
  const { settings, updateSettings, changeCurrency, journals, recurring, trash, entries, expenses, vault, lock } = useDiary();
  const toast = useToast();
  const [modal, setModal] = useState<'password' | 'recovery' | 'delete' | null>(null);
  const [mergeFile, setMergeFile] = useState<BackupFile | null>(null);
  const closeModal = useCallback(() => setModal(null), []);
  const closeMerge = useCallback(() => setMergeFile(null), []);
  const set = (patch: Partial<SettingsT>) => void updateSettings(patch);

  async function backupNow() {
    if (!vault) return;
    try {
      const backup = await vault.exportBackup();
      const blob = new Blob([JSON.stringify(backup)], { type: 'application/json' });
      const r = await shareOrDownload(`my-diary-backup-${todayStr()}.diary`, blob);
      if (r !== 'cancelled') toast('Backup saved. Keep it somewhere safe.');
    } catch (err) {
      console.error(err);
      toast('Could not make a backup.', { tone: 'error' });
    }
  }

  async function importBackup() {
    const [file] = await pickFile('.diary,application/json');
    if (!file) return;
    try {
      setMergeFile(parseBackup(await file.text()));
    } catch (err) {
      toast(err instanceof BackupFormatError ? 'That file is not a diary backup.' : 'Could not read that file.', {
        tone: 'error',
      });
    }
  }

  async function exportCsv() {
    if (!expenses.length) return toast('No expenses to export yet.');
    const csv = '﻿' + expensesToCsv(expenses, settings.categories, settings.currency);
    await shareOrDownload(`expenses-${todayStr()}.csv`, new Blob([csv], { type: 'text/csv' }));
  }

  async function exportMarkdown() {
    if (!entries.length) return toast('No diary entries to export yet.');
    const md = entriesToMarkdown(entries, journals);
    await shareOrDownload(`diary-${todayStr()}.md`, new Blob([md], { type: 'text/markdown' }));
  }

  return (
    <div className="screen">
      <TopBar title="Settings" back="/more" />
      <div className="content set-page">
        <Section title="Profile">
          <NameField />
        </Section>

        <Section title="Account & Premium">
          <NavRow
            icon={<Cloud size={20} />}
            label="Account & sync"
            description="Use your diary on phone and PC. End-to-end encrypted."
            onClick={() => navigate('/account')}
          />
          <NavRow icon={<Crown size={20} />} label="Premium" onClick={() => navigate('/premium')} />
        </Section>

        <Section title="Appearance">
          <ControlRow label="Theme">
            <Segmented
              ariaLabel="Theme"
              value={settings.theme}
              onChange={(theme) => set({ theme })}
              options={[
                { value: 'system', label: 'System' },
                { value: 'light', label: 'Light' },
                { value: 'dark', label: 'Dark' },
              ]}
            />
          </ControlRow>
          <ControlRow label="Accent colour">
            <div className="set-swatches" role="radiogroup" aria-label="Accent colour">
              {ACCENTS.map((a) => (
                <button
                  key={a.value}
                  type="button"
                  role="radio"
                  aria-checked={settings.accent === a.value}
                  aria-label={a.label}
                  title={a.label}
                  className={'set-swatch' + (settings.accent === a.value ? ' active' : '')}
                  style={{ background: a.color }}
                  onClick={() => set({ accent: a.value })}
                >
                  {settings.accent === a.value && <Check size={16} color="#fff" />}
                </button>
              ))}
            </div>
          </ControlRow>
          <ControlRow label="Diary font">
            <Segmented
              ariaLabel="Diary font"
              value={settings.diaryFont}
              onChange={(diaryFont) => set({ diaryFont })}
              options={[
                { value: 'serif', label: <span style={{ fontFamily: 'var(--font-diary)' }}>Serif</span> },
                { value: 'sans', label: 'Sans' },
              ]}
            />
          </ControlRow>
          <ControlRow label="Text size">
            <Segmented
              ariaLabel="Text size"
              value={settings.textSize}
              onChange={(textSize) => set({ textSize })}
              options={[
                { value: 'small', label: 'Small' },
                { value: 'normal', label: 'Normal' },
                { value: 'large', label: 'Large' },
              ]}
            />
          </ControlRow>
        </Section>

        <Section title="Security">
          <ControlRow label="Auto-lock" description="Lock the diary when you're not using it.">
            <select
              className="select set-select"
              aria-label="Auto-lock"
              value={settings.autoLockMinutes}
              onChange={(e) => set({ autoLockMinutes: Number(e.target.value) })}
            >
              {AUTO_LOCK.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </ControlRow>
          <BiometricSettings />
          <NavRow icon={<KeyRound size={20} />} label="Change password" onClick={() => setModal('password')} />
          <NavRow
            icon={<ShieldCheck size={20} />}
            label="New recovery key"
            description="Lost your recovery key? Make a new one."
            onClick={() => setModal('recovery')}
          />
          <NavRow icon={<Lock size={20} />} label="Lock now" onClick={() => void lock()} />
        </Section>

        <Section title="Diary">
          <ControlRow label="Default journal" description="New entries go here.">
            <select
              className="select set-select"
              aria-label="Default journal"
              value={settings.defaultJournalId}
              onChange={(e) => set({ defaultJournalId: e.target.value })}
            >
              {journals.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.name}
                </option>
              ))}
            </select>
          </ControlRow>
          <NavRow
            icon={<BookOpen size={20} />}
            label="Journals"
            description="Keep separate diaries, like Personal, Work or Travel."
            value={journals.length}
            onClick={() => navigate('/settings/journals')}
          />
          <ControlRow label="Week starts on">
            <Segmented
              ariaLabel="Week starts on"
              value={String(settings.weekStartsOn) as '0' | '1'}
              onChange={(v) => set({ weekStartsOn: v === '0' ? 0 : 1 })}
              options={[
                { value: '1', label: 'Monday' },
                { value: '0', label: 'Sunday' },
              ]}
            />
          </ControlRow>
        </Section>

        <Section title="Money">
          <ControlRow label="Currency" description="Amounts keep their numbers (no exchange-rate conversion).">
            <select
              className="select set-select"
              aria-label="Currency"
              value={settings.currency}
              onChange={(e) => void changeCurrency(e.target.value)}
            >
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} — {c.name}
                </option>
              ))}
            </select>
          </ControlRow>
          <ControlRow label="Monthly budget" description="Total you want to spend each month.">
            <AmountInput
              label="Monthly budget"
              placeholder="No budget"
              value={settings.monthlyBudget}
              currency={settings.currency}
              onCommit={(monthlyBudget) => set({ monthlyBudget })}
            />
          </ControlRow>
          <NavRow
            icon={<Tags size={20} />}
            label="Categories"
            value={settings.categories.length}
            onClick={() => navigate('/settings/categories')}
          />
          <NavRow
            icon={<Target size={20} />}
            label="Category budgets"
            value={Object.keys(settings.categoryBudgets).length || undefined}
            onClick={() => navigate('/settings/budgets')}
          />
          <NavRow
            icon={<Repeat size={20} />}
            label="Recurring payments"
            description="Rent, bills, salary — added automatically each month."
            value={recurring.length || undefined}
            onClick={() => navigate('/recurring')}
          />
          <NavRow
            icon={<Landmark size={20} />}
            label="Wallets & accounts"
            description="Cash, bank, JazzCash… with balances and transfers."
            onClick={() => navigate('/wallets')}
          />
          <NavRow icon={<PiggyBank size={20} />} label="Savings goals" onClick={() => navigate('/goals')} />
          <div className="list-row set-switch">
            <Switch
              label="Hide amounts on Home"
              description="Shows ••••• instead of numbers, in case someone is looking."
              checked={settings.hideAmounts}
              onChange={(hideAmounts) => set({ hideAmounts })}
            />
          </div>
        </Section>

        <Section
          title="Data & backup"
          footer="Backups stay encrypted with your password. CSV and Markdown exports are not encrypted, so keep them private."
        >
          <NavRow
            icon={<Download size={20} />}
            label="Back up now"
            description="Save an encrypted copy of everything. Keep it on Google Drive or your PC."
            onClick={() => void backupNow()}
          />
          <NavRow
            icon={<Upload size={20} />}
            label="Import / merge a backup"
            description="Bring in entries from a backup, for example from your other device."
            onClick={() => void importBackup()}
          />
          <NavRow icon={<FileSpreadsheet size={20} />} label="Export expenses (CSV)" description="Open in Excel or Google Sheets." onClick={() => void exportCsv()} />
          <NavRow icon={<FileText size={20} />} label="Export diary (Markdown)" description="Plain text copy of all your entries." onClick={() => void exportMarkdown()} />
          <NavRow icon={<Printer size={20} />} label="Print / save diary as PDF" onClick={() => navigate('/print')} />
          <NavRow icon={<Trash2 size={20} />} label="Trash" value={trash.length || undefined} onClick={() => navigate('/trash')} />
        </Section>

        <Section title="App">
          <InstallRow />
        </Section>

        <Section title="Danger zone">
          <NavRow
            icon={<AlertTriangle size={20} />}
            label="Delete everything on this device"
            danger
            onClick={() => setModal('delete')}
          />
        </Section>

        <section className="set-about card" aria-label="About">
          <div className="row">
            <span className="list-icon">
              <Info size={20} />
            </span>
            <div className="grow">
              <strong>{APP_NAME}</strong>
              <div className="small muted">Version {APP_VERSION}</div>
            </div>
          </div>
          <p className="small muted set-about-text">
            Your data never leaves this device. There are no ads and no tracking. Everything is encrypted with AES-256 using
            your password.
          </p>
        </section>
      </div>

      <ChangePasswordModal open={modal === 'password'} onClose={closeModal} />
      <RecoveryKeyModal open={modal === 'recovery'} onClose={closeModal} />
      <DeleteAllModal open={modal === 'delete'} onClose={closeModal} />
      <MergeModal file={mergeFile} onClose={closeMerge} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Journals

function JournalModal({ journal, onClose }: { journal: Journal | 'new' | null; onClose: () => void }) {
  const { save, moveToTrash, entries, settings } = useDiary();
  const toast = useToast();
  const confirm = useConfirm();
  const existing = journal && journal !== 'new' ? journal : null;
  const [name, setName] = useState('');
  const [color, setColor] = useState(JOURNAL_COLORS[0]);

  useEffect(() => {
    if (!journal) return;
    if (journal === 'new') {
      setName('');
      setColor(JOURNAL_COLORS[0]);
    } else {
      setName(journal.name);
      setColor(journal.color);
    }
  }, [journal]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    const now = Date.now();
    if (existing) await save({ ...existing, name: n, color });
    else await save({ id: newId('j-'), kind: 'journal', createdAt: now, updatedAt: now, name: n, color } satisfies Journal);
    toast(existing ? 'Journal saved' : 'Journal created');
    onClose();
  }

  async function remove() {
    if (!existing) return;
    if (existing.id === DEFAULT_JOURNAL_ID || existing.id === settings.defaultJournalId) {
      toast("Your default journal can't be deleted.", { tone: 'error' });
      return;
    }
    const count = entries.filter((e) => e.journalId === existing.id).length;
    if (count > 0) {
      toast(`This journal has ${count} ${count === 1 ? 'entry' : 'entries'}. Move or delete them first.`, { tone: 'error' });
      return;
    }
    const ok = await confirm({ title: `Delete "${existing.name}"?`, message: 'It will be moved to the trash.', confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    await moveToTrash(existing.id);
    toast('Journal moved to trash');
    onClose();
  }

  return (
    <Modal
      open={!!journal}
      onClose={onClose}
      title={existing ? 'Edit journal' : 'New journal'}
      footer={
        <>
          {existing && (
            <button type="button" className="btn btn-ghost danger-text set-foot-left" onClick={() => void remove()}>
              Delete
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="journal-form" className="btn btn-primary" disabled={!name.trim()}>
            Save
          </button>
        </>
      }
    >
      <form id="journal-form" className="stack" onSubmit={submit}>
        <Field label="Name">
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} placeholder="e.g. Work, Travel" />
        </Field>
        <div className="field">
          <span className="field-label">Colour</span>
          <div className="set-swatches" role="radiogroup" aria-label="Colour">
            {JOURNAL_COLORS.map((c, i) => (
              <button
                key={c}
                type="button"
                role="radio"
                aria-checked={color === c}
                aria-label={`Colour ${i + 1}`}
                className={'set-swatch' + (color === c ? ' active' : '')}
                style={{ background: c }}
                onClick={() => setColor(c)}
              >
                {color === c && <Check size={16} color="#fff" />}
              </button>
            ))}
          </div>
        </div>
      </form>
    </Modal>
  );
}

function JournalsPage() {
  const { journals, entries, settings } = useDiary();
  const [editing, setEditing] = useState<Journal | 'new' | null>(null);
  const close = useCallback(() => setEditing(null), []);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const e of entries) m.set(e.journalId, (m.get(e.journalId) ?? 0) + 1);
    return m;
  }, [entries]);

  return (
    <div className="screen">
      <TopBar
        title="Journals"
        back="/settings"
        actions={
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditing('new')}>
            <Plus size={16} /> New journal
          </button>
        }
      />
      <div className="content set-page">
        <p className="muted small set-intro">Keep separate diaries for different parts of your life.</p>
        <div className="list">
          {journals.map((j) => {
            const n = counts.get(j.id) ?? 0;
            return (
              <button key={j.id} type="button" className="list-row" onClick={() => setEditing(j)}>
                <span className="list-icon" style={{ background: j.color + '22', color: j.color }}>
                  <BookOpen size={20} />
                </span>
                <span className="grow">
                  <span className="set-label">{j.name}</span>
                  <span className="small muted block">
                    {n} {n === 1 ? 'entry' : 'entries'}
                    {j.id === settings.defaultJournalId && ' · Default'}
                  </span>
                </span>
                <ChevronRight size={18} className="faint" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
      <JournalModal journal={editing} onClose={close} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Categories

function CategoryModal({
  category,
  type,
  onClose,
}: {
  category: Category | 'new' | null;
  type: MoneyType;
  onClose: () => void;
}) {
  const { settings, updateSettings, expenses, trash, recurring } = useDiary();
  const toast = useToast();
  const confirm = useConfirm();
  const existing = category && category !== 'new' ? category : null;
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('📦');

  useEffect(() => {
    if (!category) return;
    if (category === 'new') {
      setName('');
      setEmoji(type === 'income' ? '💰' : '📦');
    } else {
      setName(category.name);
      setEmoji(category.emoji);
    }
  }, [category, type]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    const em = emoji.trim() || (type === 'income' ? '💰' : '📦');
    const categories = existing
      ? settings.categories.map((c) => (c.id === existing.id ? { ...c, name: n, emoji: em } : c))
      : [...settings.categories, { id: newId('cat-'), name: n, emoji: em, type }];
    await updateSettings({ categories });
    toast(existing ? 'Category saved' : 'Category added');
    onClose();
  }

  async function remove() {
    if (!existing) return;
    const used =
      expenses.filter((x) => x.categoryId === existing.id).length +
      trash.filter((r) => r.kind === 'expense' && r.categoryId === existing.id).length +
      recurring.filter((r) => r.categoryId === existing.id).length;
    if (used > 0) {
      toast(`Used by ${used} ${used === 1 ? 'item' : 'items'}, so it can't be deleted. You can rename it instead.`, {
        tone: 'error',
        duration: 5000,
      });
      return;
    }
    if (settings.categories.filter((c) => c.type === existing.type).length <= 1) {
      toast('You need at least one category.', { tone: 'error' });
      return;
    }
    const ok = await confirm({ title: `Delete "${existing.name}"?`, confirmLabel: 'Delete', danger: true });
    if (!ok) return;
    const categoryBudgets = { ...settings.categoryBudgets };
    delete categoryBudgets[existing.id];
    await updateSettings({ categories: settings.categories.filter((c) => c.id !== existing.id), categoryBudgets });
    toast('Category deleted');
    onClose();
  }

  return (
    <Modal
      open={!!category}
      onClose={onClose}
      title={existing ? 'Edit category' : 'New category'}
      footer={
        <>
          {existing && (
            <button type="button" className="btn btn-ghost danger-text set-foot-left" onClick={() => void remove()}>
              Delete
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="category-form" className="btn btn-primary" disabled={!name.trim()}>
            Save
          </button>
        </>
      }
    >
      <form id="category-form" className="stack" onSubmit={submit}>
        <div className="set-cat-head">
          <Field label="Emoji">
            <input className="input set-emoji-input" value={emoji} onChange={(e) => setEmoji(e.target.value)} maxLength={8} />
          </Field>
          <Field label="Name">
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="e.g. Coffee" />
          </Field>
        </div>
        <div className="set-emoji-grid" role="group" aria-label="Pick an emoji">
          {EMOJI_PICKS.map((em) => (
            <button
              key={em}
              type="button"
              className={'set-emoji' + (emoji === em ? ' active' : '')}
              onClick={() => setEmoji(em)}
              aria-label={em}
            >
              {em}
            </button>
          ))}
        </div>
      </form>
    </Modal>
  );
}

function CategoriesPage() {
  const { settings, expenses } = useDiary();
  const [type, setType] = useState<MoneyType>('expense');
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const close = useCallback(() => setEditing(null), []);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of expenses) m.set(x.categoryId, (m.get(x.categoryId) ?? 0) + 1);
    return m;
  }, [expenses]);
  const list = settings.categories.filter((c) => c.type === type);

  return (
    <div className="screen">
      <TopBar
        title="Categories"
        back="/settings"
        actions={
          <button type="button" className="btn btn-sm btn-primary" onClick={() => setEditing('new')}>
            <Plus size={16} /> New category
          </button>
        }
      />
      <div className="content set-page">
        <div className="set-tabs">
          <Segmented
            ariaLabel="Category type"
            value={type}
            onChange={setType}
            options={[
              { value: 'expense', label: 'Expenses' },
              { value: 'income', label: 'Income' },
            ]}
          />
        </div>
        <div className="list">
          {list.map((c) => {
            const n = counts.get(c.id) ?? 0;
            return (
              <button key={c.id} type="button" className="list-row" onClick={() => setEditing(c)}>
                <span className="list-icon">{c.emoji}</span>
                <span className="grow">
                  <span className="set-label">{c.name}</span>
                  <span className="small muted block">
                    {n} {n === 1 ? 'transaction' : 'transactions'}
                  </span>
                </span>
                <ChevronRight size={18} className="faint" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
      <CategoryModal category={editing} type={type} onClose={close} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Category budgets

function BudgetsPage() {
  const { settings, updateSettings } = useDiary();
  const cats = settings.categories.filter((c) => c.type === 'expense');
  const total = Object.entries(settings.categoryBudgets)
    .filter(([id]) => cats.some((c) => c.id === id))
    .reduce((s, [, v]) => s + v, 0);

  const setBudget = (id: string, v: number | null) => {
    const categoryBudgets = { ...settings.categoryBudgets };
    if (v === null) delete categoryBudgets[id];
    else categoryBudgets[id] = v;
    void updateSettings({ categoryBudgets });
  };

  return (
    <div className="screen">
      <TopBar title="Category budgets" back="/settings" />
      <div className="content set-page">
        <p className="muted small set-intro">
          Set a monthly limit for any category. The Money screen warns you when you get close. Leave empty for no limit.
        </p>
        {cats.length === 0 ? (
          <EmptyState title="No categories" text="Add expense categories first." />
        ) : (
          <div className="list">
            {cats.map((c) => (
              <div key={c.id} className="list-row">
                <span className="list-icon">{c.emoji}</span>
                <span className="grow set-label truncate">{c.name}</span>
                <AmountInput
                  label={`${c.name} budget`}
                  placeholder="No limit"
                  value={settings.categoryBudgets[c.id] ?? null}
                  currency={settings.currency}
                  onCommit={(v) => setBudget(c.id, v)}
                  className="set-amount-sm"
                />
              </div>
            ))}
          </div>
        )}
        {total > 0 && (
          <p className="small muted set-foot">
            Category budgets add up to <strong>{formatMoney(total, settings.currency)}</strong>
            {settings.monthlyBudget ? ` (monthly budget: ${formatMoney(settings.monthlyBudget, settings.currency)})` : ''}.
          </p>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

export default function Settings({ parts }: { parts: string[] }) {
  switch (parts[0]) {
    case 'journals':
      return <JournalsPage />;
    case 'categories':
      return <CategoriesPage />;
    case 'budgets':
      return <BudgetsPage />;
    default:
      return <MainSettings />;
  }
}
