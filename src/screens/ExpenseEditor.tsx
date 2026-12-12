import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Camera, Repeat, Trash2 } from 'lucide-react';
import { WalletPicker } from '../components/money/WalletPicker';
import { Chip, EmptyState, Field, Modal, Photo, Segmented, Spinner, Switch, TopBar, useToast } from '../components/ui';
import { addDays, addMonths, monthOf, todayStr } from '../lib/dates';
import { PAY_METHODS, newId } from '../lib/defaults';
import { pickFile, processImage } from '../lib/files';
import { parseAmount, toInputString } from '../lib/money';
import { REASONS, reasonOf, toggleReason } from '../lib/reasons';
import { goBack, navigate } from '../lib/router';
import { useDiary } from '../lib/store';
import type { Expense, MoneyType, PayMethod, PhotoRef, Recurring, SpendReason } from '../lib/types';
import { lastUsedWalletId } from '../lib/wallets';
import '../styles/money.css';
import '../styles/wallets.css';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function currencySymbol(code: string): string {
  try {
    return (
      new Intl.NumberFormat(undefined, { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' })
        .formatToParts(0)
        .find((p) => p.type === 'currency')?.value ?? code
    );
  } catch {
    return code;
  }
}

export default function ExpenseEditor({ id, query }: { id: string | null; query: URLSearchParams }) {
  const { get, save, saveMany, moveToTrash, restoreFromTrash, settings, wallets, expenses, vault } = useDiary();
  const toast = useToast();
  const today = todayStr();

  const found = id ? get(id) : undefined;
  const existing = found?.kind === 'expense' && !found.deletedAt ? found : undefined;
  const activeWallets = useMemo(
    () => wallets.filter((w) => !w.archived || w.id === existing?.walletId),
    [wallets, existing?.walletId],
  );

  const [type, setType] = useState<MoneyType>(() =>
    existing ? existing.type : query.get('type') === 'income' ? 'income' : 'expense',
  );
  const [amountStr, setAmountStr] = useState(() => (existing ? toInputString(existing.amount, settings.currency) : ''));
  const [categoryId, setCategoryId] = useState<string | null>(() => existing?.categoryId ?? null);
  const [date, setDate] = useState(() => {
    if (existing) return existing.date;
    const q = query.get('date') ?? '';
    return DATE_RE.test(q) ? q : today;
  });
  const [note, setNote] = useState(existing?.note ?? '');
  const [method, setMethod] = useState<PayMethod | null>(existing?.method ?? null);
  const [reason, setReason] = useState<SpendReason | null>(() =>
    existing?.type === 'expense' ? (existing.reason ?? null) : null,
  );
  const [repeat, setRepeat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [walletId, setWalletId] = useState<string | null>(() => {
    if (existing) return existing.walletId ?? null;
    const usable = new Set(wallets.filter((w) => !w.archived).map((w) => w.id));
    if (settings.defaultWalletId && usable.has(settings.defaultWalletId)) return settings.defaultWalletId;
    return lastUsedWalletId(expenses, wallets);
  });
  const [photos, setPhotos] = useState<PhotoRef[]>(() => existing?.photos ?? []);
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const amountRef = useRef<HTMLInputElement>(null);

  // Receipts added in this visit are thrown away again if the transaction is not saved.
  const addedPhotos = useRef<string[]>([]);
  const saved = useRef(false);
  useEffect(() => {
    return () => {
      if (saved.current || !addedPhotos.current.length || !vault) return;
      void vault.deleteBlobs(addedPhotos.current.flatMap((p) => [p, 'th_' + p])).catch(() => {});
    };
  }, [vault]);

  const addReceipts = async () => {
    if (!vault) return;
    const files = await pickFile('image/*', true);
    if (!files.length) return;
    setAdding(true);
    try {
      const added: PhotoRef[] = [];
      for (const file of files) {
        const pid = newId('rc-');
        const full = await processImage(file, 1600);
        const thumb = await processImage(file, 360);
        await vault.putBlob(pid, full.bytes, full.mime);
        await vault.putBlob('th_' + pid, thumb.bytes, thumb.mime);
        addedPhotos.current.push(pid);
        added.push({ id: pid, w: full.w, h: full.h });
      }
      setPhotos((ps) => [...ps, ...added]);
    } catch (err) {
      console.error(err);
      toast('Could not add that picture.', { tone: 'error' });
    } finally {
      setAdding(false);
    }
  };

  const removeReceipt = (pid: string) => {
    setPhotos((ps) => ps.filter((p) => p.id !== pid));
    setViewing(null);
  };

  const categories = useMemo(() => settings.categories.filter((c) => c.type === type), [settings.categories, type]);
  const amount = parseAmount(amountStr, settings.currency);
  const valid = amount !== null && !!categoryId && DATE_RE.test(date);
  const symbol = currencySymbol(settings.currency);

  if (id && !existing) {
    return (
      <div className="screen">
        <TopBar title="Transaction" back="/money" />
        <div className="content">
          <EmptyState title="This transaction was not found" text="It may have been deleted." />
        </div>
      </div>
    );
  }

  const changeType = (t: MoneyType) => {
    setType(t);
    if (t === 'income') setReason(null);
    const cat = settings.categories.find((c) => c.id === categoryId);
    if (cat && cat.type !== t) setCategoryId(null);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!valid || busy || amount === null || !categoryId) {
      if (amount === null) amountRef.current?.focus();
      return;
    }
    setBusy(true);
    try {
      const now = Date.now();
      const extra = { walletId, photos, reason: type === 'expense' ? reason : null };
      if (existing) {
        await save({ ...existing, type, amount, categoryId, date, note: note.trim(), method, ...extra });
        // Receipts removed while editing are deleted only now that the change is saved.
        const keep = new Set(photos.map((p) => p.id));
        const removed = (existing.photos ?? []).filter((p) => !keep.has(p.id)).flatMap((p) => [p.id, 'th_' + p.id]);
        if (removed.length && vault) await vault.deleteBlobs(removed).catch(() => {});
      } else {
        const recs: (Expense | Recurring)[] = [];
        let recurringId: string | null = null;
        if (repeat) {
          recurringId = newId('r-');
          recs.push({
            id: recurringId,
            kind: 'recurring',
            type,
            amount,
            categoryId,
            note: note.trim(),
            method,
            day: Number(date.slice(8, 10)),
            startMonth: addMonths(monthOf(date), 1),
            lastMonth: monthOf(date),
            active: true,
            walletId,
            createdAt: now,
            updatedAt: now,
          });
        }
        recs.push({
          id: newId('x-'),
          kind: 'expense',
          type,
          amount,
          categoryId,
          date,
          note: note.trim(),
          method,
          recurringId,
          ...extra,
          createdAt: now,
          updatedAt: now,
        });
        await saveMany(recs);
      }
      saved.current = true;
      toast('Saved');
      goBack('/money');
    } catch (err) {
      console.error(err);
      toast('Could not save. Please try again.', { tone: 'error' });
      setBusy(false);
    }
  };

  const onDelete = async () => {
    if (!existing) return;
    await moveToTrash(existing.id);
    toast(type === 'income' ? 'Income moved to trash' : 'Expense moved to trash', {
      action: { label: 'Undo', onClick: () => void restoreFromTrash(existing.id) },
    });
    goBack('/money');
  };

  const title = existing ? (type === 'income' ? 'Edit income' : 'Edit expense') : type === 'income' ? 'Add income' : 'Add expense';

  return (
    <div className="screen">
      <TopBar
        title={title}
        back="/money"
        actions={
          existing && (
            <button className="icon-btn" aria-label="Delete" title="Delete" onClick={() => void onDelete()}>
              <Trash2 size={21} />
            </button>
          )
        }
      />
      <form className="content expense-form" onSubmit={(e) => void onSubmit(e)} noValidate>
        <div className="expense-type">
          <Segmented
            ariaLabel="Type"
            value={type}
            onChange={changeType}
            options={[
              { value: 'expense', label: 'Expense' },
              { value: 'income', label: 'Income' },
            ]}
          />
        </div>

        <label className={'amount-box' + (type === 'income' ? ' income' : '')}>
          <span className="amount-symbol" aria-hidden="true">
            {symbol}
          </span>
          <input
            ref={amountRef}
            className="amount-input num"
            aria-label="Amount"
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            autoFocus={!existing}
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value.replace(/[^\d.,]/g, ''))}
          />
        </label>

        <section aria-label="Category">
          <div className="section-title">Category</div>
          <div className="cat-grid">
            {categories.map((c) => (
              <button
                type="button"
                key={c.id}
                className={'cat-tile' + (categoryId === c.id ? ' active' : '')}
                aria-label={c.name}
                aria-pressed={categoryId === c.id}
                onClick={() => setCategoryId(c.id)}
              >
                <span className="cat-emoji" aria-hidden="true">
                  {c.emoji}
                </span>
                <span className="cat-name" aria-hidden="true">
                  {c.name}
                </span>
              </button>
            ))}
          </div>
          <a className="card-link small" href="#/settings/categories">
            Edit categories
          </a>
        </section>

        <div className="stack">
          <Field label="Date">
            <input className="input" type="date" value={date} max="9999-12-31" onChange={(e) => setDate(e.target.value)} />
          </Field>
          <div className="row-wrap">
            <Chip active={date === today} onClick={() => setDate(today)}>
              Today
            </Chip>
            <Chip active={date === addDays(today, -1)} onClick={() => setDate(addDays(today, -1))}>
              Yesterday
            </Chip>
          </div>

          {type === 'expense' && (
            <div>
              <div className="field-label" id="reason-label">
                Why? <span className="muted small">(optional)</span>
              </div>
              <div className="row-wrap reason-row" role="group" aria-labelledby="reason-label">
                {REASONS.map((r) => (
                  <Chip key={r.value} active={reason === r.value} onClick={() => setReason(toggleReason(reason, r.value))}>
                    <span aria-hidden="true">{r.emoji}</span> {r.label}
                  </Chip>
                ))}
              </div>
              {reason && <div className="small muted reason-hint">{reasonOf(reason)?.hint}</div>}
            </div>
          )}

          <Field label="Note">
            <input
              className="input"
              value={note}
              maxLength={200}
              placeholder={type === 'income' ? 'e.g. December salary' : 'e.g. Lunch with Ali'}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>

          {activeWallets.length > 0 ? (
            <div>
              <div className="row between">
                <div className="field-label" id="wallet-label">
                  {type === 'income' ? 'Received in' : 'Paid from'}
                </div>
                <a className="card-link small" href="#/wallets">
                  Manage wallets
                </a>
              </div>
              <WalletPicker wallets={activeWallets} value={walletId} onChange={setWalletId} labelId="wallet-label" />
            </div>
          ) : (
            <div>
              <div className="field-label" id="method-label">
                Paid with
              </div>
              <div className="row-wrap method-row" role="group" aria-labelledby="method-label">
                {PAY_METHODS.map((m) => (
                  <Chip key={m.value} active={method === m.value} onClick={() => setMethod(method === m.value ? null : m.value)}>
                    {m.label}
                  </Chip>
                ))}
              </div>
              <a className="card-link small wallet-hint" href="#/wallets">
                Track balances with wallets
              </a>
            </div>
          )}

          <div className="receipts" aria-labelledby="receipts-label">
            <div className="row between">
              <div className="field-label" id="receipts-label">
                Receipts
              </div>
              <button type="button" className="btn btn-sm" onClick={() => void addReceipts()} disabled={adding}>
                <Camera size={16} aria-hidden="true" /> Add receipt
              </button>
            </div>
            {adding && <Spinner label="Encrypting picture…" />}
            {photos.length > 0 && (
              <div className="receipt-grid">
                {photos.map((p, i) => (
                  <button
                    key={p.id}
                    type="button"
                    className="receipt-thumb"
                    aria-label={`View receipt ${i + 1}`}
                    onClick={() => setViewing(p.id)}
                  >
                    <Photo id={p.id} alt="" />
                  </button>
                ))}
              </div>
            )}
          </div>

          {!existing && (
            <Switch
              checked={repeat}
              onChange={setRepeat}
              label="Repeat every month"
              description={`Adds this automatically on day ${Number(date.slice(8, 10)) || 1} of each month`}
            />
          )}
          {existing?.recurringId && (
            <div className="banner banner-info">
              <Repeat size={18} aria-hidden="true" />
              <span className="grow">This is part of a monthly repeat.</span>
              <button type="button" className="card-link" onClick={() => navigate('/recurring')}>
                Manage
              </button>
            </div>
          )}
        </div>

        <div className="editor-actions">
          <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={!valid || busy}>
            Save
          </button>
        </div>
      </form>

      <Modal
        open={!!viewing}
        onClose={() => setViewing(null)}
        title="Receipt"
        wide
        footer={
          <>
            <button type="button" className="btn btn-ghost danger-text" onClick={() => viewing && removeReceipt(viewing)}>
              <Trash2 size={16} aria-hidden="true" /> Remove receipt
            </button>
            <span className="grow" />
            <button type="button" className="btn" onClick={() => setViewing(null)}>
              Close
            </button>
          </>
        }
      >
        {viewing && <Photo id={viewing} full alt="Receipt" className="receipt-full" />}
      </Modal>
    </div>
  );
}
