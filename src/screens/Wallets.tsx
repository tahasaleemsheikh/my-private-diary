import { useMemo, useState, type FormEvent } from 'react';
import { Archive, ArchiveRestore, ArrowLeftRight, ArrowRight, Landmark, Pencil, Plus, Star, Trash2 } from 'lucide-react';
import { EmojiChoice, WALLET_EMOJIS, WALLET_SUGGESTIONS } from '../components/money/WalletPicker';
import { EmptyState, Field, Modal, TopBar, useConfirm, useMoney, useToast } from '../components/ui';
import { addDays, friendlyDate, todayStr } from '../lib/dates';
import { UNKNOWN_CATEGORY, newId } from '../lib/defaults';
import { parseAmount, toInputString } from '../lib/money';
import { goBack, navigate } from '../lib/router';
import { useDiary } from '../lib/store';
import type { Transfer, Wallet } from '../lib/types';
import { allBalances, netWorth, parseSignedAmount, walletActivity, type WalletActivity } from '../lib/wallets';
import '../styles/money.css';
import '../styles/wallets.css';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export default function Wallets({ parts }: { parts: string[] }) {
  return parts[0] ? <WalletDetail id={parts[0]} /> : <WalletList />;
}

/** Signed money: "−Rs 500" for negative numbers. */
function useSignedMoney() {
  const money = useMoney();
  return (minor: number) => (minor < 0 ? '−' + money(-minor) : money(minor));
}

// ---------------------------------------------------------------------------

function WalletList() {
  const { wallets, expenses, transfers, settings, moveToTrash, restoreFromTrash } = useDiary();
  const signed = useSignedMoney();
  const money = useMoney();
  const toast = useToast();
  const [editing, setEditing] = useState<{ wallet: Wallet | null; preset?: { name: string; emoji: string } } | null>(null);
  const [moving, setMoving] = useState(false);
  const [showArchived, setShowArchived] = useState(false);

  const balances = useMemo(() => allBalances(wallets, expenses, transfers), [wallets, expenses, transfers]);
  const total = useMemo(() => netWorth(wallets, expenses, transfers), [wallets, expenses, transfers]);
  const live = wallets.filter((w) => !w.archived);
  const archived = wallets.filter((w) => w.archived);
  const names = new Map(wallets.map((w) => [w.id, w]));
  const recent = transfers.slice(0, 8);
  const suggestions = WALLET_SUGGESTIONS.filter((s) => !wallets.some((w) => w.name.toLowerCase() === s.name.toLowerCase()));

  const deleteTransfer = async (t: Transfer) => {
    await moveToTrash(t.id);
    toast('Transfer moved to trash', { action: { label: 'Undo', onClick: () => void restoreFromTrash(t.id) } });
  };

  return (
    <div className="screen">
      <TopBar title="Wallets" back="/money" />
      <div className="content stack-lg">
        <section className="card networth-card" aria-label="Net worth">
          <span className="stat-label">Net worth</span>
          <span className={'money-hero' + (total < 0 ? ' danger-text' : '')}>{signed(total)}</span>
          <span className="small muted">
            {live.length
              ? `Across ${live.length} wallet${live.length === 1 ? '' : 's'}. Moving money between wallets doesn't change it.`
              : 'Add the places you keep money to see your total.'}
          </span>
          <div className="row-wrap">
            <button className="btn btn-primary" onClick={() => setEditing({ wallet: null })}>
              <Plus size={18} aria-hidden="true" /> Add wallet
            </button>
            {live.length >= 2 && (
              <button className="btn" onClick={() => setMoving(true)}>
                <ArrowLeftRight size={18} aria-hidden="true" /> Transfer
              </button>
            )}
          </div>
        </section>

        {live.length === 0 && (
          <section className="card" aria-labelledby="suggest-title">
            <div className="card-head">
              <h2 id="suggest-title">Quick start</h2>
            </div>
            <p className="small muted">Tap one to add it, then enter how much is in it right now.</p>
            <div className="suggest-grid">
              {suggestions.map((s) => (
                <button key={s.name} className="suggest-tile" aria-label={`Add ${s.name}`} onClick={() => setEditing({ wallet: null, preset: s })}>
                  <span className="suggest-emoji" aria-hidden="true">
                    {s.emoji}
                  </span>
                  <span aria-hidden="true">{s.name}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {live.length > 0 && (
          <section aria-labelledby="wallets-title" className="stack">
            <h2 id="wallets-title" className="section-title" style={{ margin: '0 4px' }}>
              Your wallets
            </h2>
            <div className="list">
              {live.map((w) => {
                const bal = balances.get(w.id) ?? 0;
                return (
                  <button key={w.id} className="list-row" onClick={() => navigate('/wallets/' + w.id)}>
                    <span className="list-icon" aria-hidden="true">
                      {w.emoji}
                    </span>
                    <span className="grow">
                      <span className="block truncate tx-title">{w.name}</span>
                      {settings.defaultWalletId === w.id && <span className="block small muted">Default for new expenses</span>}
                    </span>
                    <span className={'tx-amt num' + (bal < 0 ? ' danger-text' : '')}>{signed(bal)}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {archived.length > 0 && (
          <details className="archived" open={showArchived} onToggle={(e) => setShowArchived((e.target as HTMLDetailsElement).open)}>
            <summary className="section-title">Archived ({archived.length})</summary>
            <div className="list">
              {archived.map((w) => (
                <button key={w.id} className="list-row" onClick={() => navigate('/wallets/' + w.id)}>
                  <span className="list-icon" aria-hidden="true">
                    {w.emoji}
                  </span>
                  <span className="grow truncate">{w.name}</span>
                  <span className="tx-amt num muted">{signed(balances.get(w.id) ?? 0)}</span>
                </button>
              ))}
            </div>
          </details>
        )}

        {recent.length > 0 && (
          <section aria-labelledby="moves-title" className="stack">
            <h2 id="moves-title" className="section-title" style={{ margin: '0 4px' }}>
              Recent transfers
            </h2>
            <div className="list">
              {recent.map((t) => {
                const from = names.get(t.fromWalletId);
                const to = names.get(t.toWalletId);
                const label = `${from?.name ?? 'Deleted wallet'} to ${to?.name ?? 'Deleted wallet'}`;
                return (
                  <div key={t.id} className="list-row">
                    <span className="list-icon" aria-hidden="true">
                      <ArrowLeftRight size={18} />
                    </span>
                    <span className="grow">
                      <span className="block truncate tx-title">
                        {from?.emoji} {from?.name ?? 'Deleted wallet'} <ArrowRight size={13} aria-hidden="true" /> {to?.emoji}{' '}
                        {to?.name ?? 'Deleted wallet'}
                      </span>
                      <span className="block small muted truncate">
                        {friendlyDate(t.date)}
                        {t.note ? ` · ${t.note}` : ''}
                      </span>
                    </span>
                    <span className="tx-amt num">{money(t.amount)}</span>
                    <button className="icon-btn" aria-label={`Delete: ${label}, ${friendlyDate(t.date)}`} onClick={() => void deleteTransfer(t)}>
                      <Trash2 size={18} />
                    </button>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>

      {editing && <WalletModal wallet={editing.wallet} preset={editing.preset} onClose={() => setEditing(null)} />}
      {moving && <TransferModal onClose={() => setMoving(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function WalletDetail({ id }: { id: string }) {
  const { get, wallets, expenses, transfers, settings, save, updateSettings, moveToTrash, restoreFromTrash } = useDiary();
  const signed = useSignedMoney();
  const toast = useToast();
  const confirm = useConfirm();
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState(false);

  const found = get(id);
  const wallet = found?.kind === 'wallet' && !found.deletedAt ? found : undefined;
  const balances = useMemo(() => allBalances(wallets, expenses, transfers), [wallets, expenses, transfers]);
  const activity = useMemo(() => (wallet ? walletActivity(wallet.id, expenses, transfers) : []), [wallet, expenses, transfers]);

  const groups = useMemo(() => {
    const map = new Map<string, WalletActivity[]>();
    for (const a of activity) {
      const g = map.get(a.date);
      if (g) g.push(a);
      else map.set(a.date, [a]);
    }
    return [...map.entries()];
  }, [activity]);

  if (!wallet) {
    return (
      <div className="screen">
        <TopBar title="Wallet" back="/wallets" />
        <div className="content">
          <EmptyState icon={<Landmark size={30} />} title="This wallet was not found" text="It may have been deleted." />
        </div>
      </div>
    );
  }

  const bal = balances.get(wallet.id) ?? wallet.openingBalance;
  const isDefault = settings.defaultWalletId === wallet.id;
  const cats = new Map(settings.categories.map((c) => [c.id, c]));
  const names = new Map(wallets.map((w) => [w.id, w]));
  const others = wallets.filter((w) => !w.archived && w.id !== wallet.id);

  const toggleArchive = async () => {
    await save({ ...wallet, archived: !wallet.archived });
    if (!wallet.archived && isDefault) await updateSettings({ defaultWalletId: null });
    toast(wallet.archived ? 'Wallet restored' : 'Wallet archived');
  };

  const remove = async () => {
    const ok = await confirm({
      title: `Delete ${wallet.name}?`,
      message: activity.length
        ? 'Its transactions stay in your history but will no longer be linked to a wallet.'
        : 'You can restore it from the trash for 30 days.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    await moveToTrash(wallet.id);
    if (isDefault) await updateSettings({ defaultWalletId: null });
    toast('Wallet moved to trash', { action: { label: 'Undo', onClick: () => void restoreFromTrash(wallet.id) } });
    goBack('/wallets');
  };

  return (
    <div className="screen">
      <TopBar
        title={`${wallet.emoji} ${wallet.name}`}
        back="/wallets"
        actions={
          <button className="icon-btn" aria-label="Edit wallet" title="Edit wallet" onClick={() => setEditing(true)}>
            <Pencil size={20} />
          </button>
        }
      />
      <div className="content stack-lg">
        <section className="card networth-card" aria-label="Balance">
          <span className="stat-label">Balance{wallet.archived ? ' · Archived' : ''}</span>
          <span className={'money-hero' + (bal < 0 ? ' danger-text' : '')}>{signed(bal)}</span>
          <span className="small muted">Started with {signed(wallet.openingBalance)}</span>
          <div className="row-wrap">
            {!wallet.archived && others.length > 0 && (
              <button className="btn" onClick={() => setMoving(true)}>
                <ArrowLeftRight size={18} aria-hidden="true" /> Transfer
              </button>
            )}
            {!wallet.archived && (
              <button
                className={'btn' + (isDefault ? ' btn-ghost' : '')}
                aria-pressed={isDefault}
                onClick={() => void updateSettings({ defaultWalletId: isDefault ? null : wallet.id })}
              >
                <Star size={18} aria-hidden="true" fill={isDefault ? 'currentColor' : 'none'} />
                {isDefault ? 'Default wallet' : 'Make default'}
              </button>
            )}
          </div>
        </section>

        {groups.length === 0 ? (
          <EmptyState
            icon={<Landmark size={30} />}
            title="Nothing here yet"
            text="Choose this wallet when you add an expense or income, and it will show up here."
          />
        ) : (
          <section aria-labelledby="activity-title" className="stack">
            <h2 id="activity-title" className="section-title" style={{ margin: '0 4px' }}>
              Activity
            </h2>
            {groups.map(([date, items]) => (
              <div key={date} className="tx-day">
                <div className="tx-day-head">
                  <span>{friendlyDate(date)}</span>
                </div>
                <div className="list">
                  {items.map((a) => {
                    if (a.kind === 'expense') {
                      const x = a.item;
                      const cat = cats.get(x.categoryId) ?? UNKNOWN_CATEGORY;
                      return (
                        <button key={a.id} className="list-row" onClick={() => navigate('/expense/' + x.id)}>
                          <span className="list-icon" aria-hidden="true">
                            {cat.emoji}
                          </span>
                          <span className="grow">
                            <span className="block truncate tx-title">{x.note || cat.name}</span>
                            {x.note && <span className="block small muted truncate">{cat.name}</span>}
                          </span>
                          <span className={'tx-amt num' + (a.delta > 0 ? ' good' : '')}>{(a.delta > 0 ? '+' : '') + signed(a.delta)}</span>
                        </button>
                      );
                    }
                    const t = a.item;
                    const other = names.get(a.delta < 0 ? t.toWalletId : t.fromWalletId);
                    return (
                      <div key={a.id + a.delta} className="list-row">
                        <span className="list-icon" aria-hidden="true">
                          <ArrowLeftRight size={18} />
                        </span>
                        <span className="grow">
                          <span className="block truncate tx-title">
                            {a.delta < 0 ? 'To ' : 'From '}
                            {other ? `${other.emoji} ${other.name}` : 'a deleted wallet'}
                          </span>
                          {t.note && <span className="block small muted truncate">{t.note}</span>}
                        </span>
                        <span className={'tx-amt num' + (a.delta > 0 ? ' good' : '')}>{(a.delta > 0 ? '+' : '') + signed(a.delta)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </section>
        )}

        <div className="row-wrap">
          <button className="btn" onClick={() => void toggleArchive()}>
            {wallet.archived ? <ArchiveRestore size={18} aria-hidden="true" /> : <Archive size={18} aria-hidden="true" />}
            {wallet.archived ? 'Unarchive' : 'Archive'}
          </button>
          <button className="btn btn-ghost danger-text" onClick={() => void remove()}>
            <Trash2 size={18} aria-hidden="true" /> Delete wallet
          </button>
        </div>
      </div>

      {editing && <WalletModal wallet={wallet} onClose={() => setEditing(false)} />}
      {moving && <TransferModal fromId={wallet.id} onClose={() => setMoving(false)} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function WalletModal({
  wallet,
  preset,
  onClose,
}: {
  wallet: Wallet | null;
  preset?: { name: string; emoji: string };
  onClose: () => void;
}) {
  const { save, settings, wallets } = useDiary();
  const toast = useToast();
  const [name, setName] = useState(wallet?.name ?? preset?.name ?? '');
  const [emoji, setEmoji] = useState(wallet?.emoji ?? preset?.emoji ?? '💵');
  const [opening, setOpening] = useState(() =>
    wallet && wallet.openingBalance !== 0
      ? (wallet.openingBalance < 0 ? '-' : '') + toInputString(Math.abs(wallet.openingBalance), settings.currency)
      : '',
  );
  const [busy, setBusy] = useState(false);

  const openingValue = parseSignedAmount(opening, settings.currency);
  const trimmed = name.trim();
  const duplicate = wallets.some((w) => w.id !== wallet?.id && w.name.trim().toLowerCase() === trimmed.toLowerCase());
  const valid = !!trimmed && openingValue !== null && !duplicate;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || busy || openingValue === null) return;
    setBusy(true);
    const now = Date.now();
    const rec: Wallet = wallet
      ? { ...wallet, name: trimmed, emoji: emoji.trim() || '💵', openingBalance: openingValue }
      : {
          id: newId('w-'),
          kind: 'wallet',
          name: trimmed,
          emoji: emoji.trim() || '💵',
          openingBalance: openingValue,
          archived: false,
          createdAt: now,
          updatedAt: now,
        };
    try {
      await save(rec);
      toast(wallet ? 'Wallet saved' : `${trimmed} added`);
      onClose();
    } catch (err) {
      console.error(err);
      toast('Could not save. Please try again.', { tone: 'error' });
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={wallet ? 'Edit wallet' : 'New wallet'}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!valid || busy} onClick={() => void submit()}>
            Save wallet
          </button>
        </>
      }
    >
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <Field label="Name" hint={duplicate ? undefined : 'e.g. Cash, Meezan Bank, JazzCash'}>
          <input className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
        </Field>
        {duplicate && (
          <p className="field-error" role="alert">
            You already have a wallet with this name.
          </p>
        )}
        <EmojiChoice value={emoji} onChange={setEmoji} options={WALLET_EMOJIS} />
        <Field
          label="Opening balance"
          hint={wallet ? 'The balance before the first transaction you recorded.' : 'How much is in it right now. Use − for money you owe (e.g. a credit card).'}
        >
          <input
            className="input num"
            inputMode="decimal"
            placeholder="0"
            value={opening}
            onChange={(e) => setOpening(e.target.value.replace(/[^\d.,\-−]/g, ''))}
          />
        </Field>
        {openingValue === null && (
          <p className="field-error" role="alert">
            Enter a number, like 2500.
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

// ---------------------------------------------------------------------------

function TransferModal({ fromId, onClose }: { fromId?: string; onClose: () => void }) {
  const { wallets, expenses, transfers, settings, save } = useDiary();
  const money = useMoney();
  const toast = useToast();
  const today = todayStr();
  const live = wallets.filter((w) => !w.archived);
  const [from, setFrom] = useState(fromId ?? live[0]?.id ?? '');
  const [to, setTo] = useState(() => live.find((w) => w.id !== (fromId ?? live[0]?.id))?.id ?? '');
  const [amountStr, setAmountStr] = useState('');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const amount = parseAmount(amountStr, settings.currency);
  const same = !!from && from === to;
  const valid = !!from && !!to && !same && amount !== null && DATE_RE.test(date);
  const fromBalance = allBalances(live, expenses, transfers).get(from) ?? 0;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || busy || amount === null) return;
    setBusy(true);
    const now = Date.now();
    try {
      await save<Transfer>({
        id: newId('t-'),
        kind: 'transfer',
        fromWalletId: from,
        toWalletId: to,
        amount,
        date,
        note: note.trim(),
        createdAt: now,
        updatedAt: now,
      });
      toast('Money moved');
      onClose();
    } catch (err) {
      console.error(err);
      toast('Could not save. Please try again.', { tone: 'error' });
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Transfer between wallets"
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-primary" disabled={!valid || busy} onClick={() => void submit()}>
            Move money
          </button>
        </>
      }
    >
      <form className="stack" onSubmit={(e) => void submit(e)}>
        <div className="grid-2">
          <Field label="From">
            <select className="select" value={from} onChange={(e) => setFrom(e.target.value)}>
              {live.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.emoji} {w.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="To">
            <select className="select" value={to} onChange={(e) => setTo(e.target.value)}>
              {live.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.emoji} {w.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
        {same && (
          <p className="field-error" role="alert">
            Choose two different wallets.
          </p>
        )}
        <Field label="Amount" hint={from ? `Available: ${fromBalance < 0 ? '−' + money(-fromBalance) : money(fromBalance)}` : undefined}>
          <input
            className="input num"
            inputMode="decimal"
            placeholder="0"
            value={amountStr}
            onChange={(e) => setAmountStr(e.target.value.replace(/[^\d.,]/g, ''))}
          />
        </Field>
        <Field label="Date">
          <input className="input" type="date" value={date} max={addDays(today, 365)} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Note">
          <input className="input" value={note} maxLength={120} placeholder="e.g. ATM withdrawal" onChange={(e) => setNote(e.target.value)} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
